// ═══════════════════════════════════════════════════
// Conecta · canal Facebook: Messenger y comentarios de la página del comercio (graph.facebook.com).
//
// El webhook es el mismo que el de Instagram (ventraIgHook): Meta manda los eventos de las páginas con
// object "page". Se conecta con el inicio de sesión de Facebook (la app de Meta de Ventra): el dueño elige
// su página y se guarda el token de la página (no vence mientras el dueño no saque el permiso).
// Permisos: pages_show_list, pages_messaging, pages_manage_metadata, pages_read_engagement, pages_manage_engagement.
// La app de Meta (id y secreto) se carga en ventra_private/conecta { fbAppId, fbAppSecret }.
// ═══════════════════════════════════════════════════
const crypto = require("crypto");
const { DAY, bad } = require("../db");
const { imageUrls } = require("../text");

const GRAPH = "https://graph.facebook.com/v25.0";
const META_APP_ID = "2610346422745180";
const CONNECT_URL = "https://us-central1-ventra-9cba5.cloudfunctions.net/ventraFbConnect";
const SCOPES = "pages_show_list,pages_messaging,pages_manage_metadata,pages_read_engagement,pages_manage_engagement";
const signState = (secret, payload) => crypto.createHmac("sha256", secret).update(payload).digest("hex").slice(0, 32);
const appConfig = async (db) => (await db.collection("ventra_private").doc("conecta").get()).data() || {};

/** Llamada a la API de Facebook. */
async function graph(token, method, p, params = {}) {
  const url = new URL(p.startsWith("http") ? p : `${GRAPH}/${p}`);
  if (token) url.searchParams.set("access_token", token);
  const opts = { method, signal: AbortSignal.timeout(30e3) };
  if (method === "GET") {
    for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
  } else {
    opts.headers = { "Content-Type": "application/json" };
    opts.body = JSON.stringify(params);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data && data.error)) {
    const e = (data && data.error) || {};
    throw Object.assign(new Error(e.error_user_msg || e.message || `Facebook respondió ${res.status}`), { status: res.status, code: e.code });
  }
  return data;
}

/** Corta a 2000 caracteres (límite de Messenger). */
const clip = (text, max = 2000) => String(text || "").trim().slice(0, max);

const fb = {
  id: "fb",
  label: "Facebook",
  /** Messenger deja escribir hasta 24 h después del último mensaje del cliente */
  windowMs: DAY,
  markdown: false,
  comments: true,
  handle: (c) => (c && c.username ? c.username : null),
  MEDIA: ["image", "video", "audio", "file", "fallback", "sticker"],

  /** Entrada del webhook (object "page") → eventos normalizados. Pura. */
  parseEntry(entry) {
    const me = String(entry.id || "");
    const events = [];
    for (const ev of entry.messaging || []) {
      const msg = ev.message;
      if (!msg || !msg.mid) continue;
      const echo = !!msg.is_echo || String(ev.sender && ev.sender.id) === me;
      const peer = String(echo ? ev.recipient && ev.recipient.id : ev.sender && ev.sender.id);
      if (!peer || peer === me || peer === "undefined") continue;
      events.push({
        kind: echo ? "echo" : "message", peer, mid: String(msg.mid),
        text: String(msg.text || "").slice(0, 2000),
        attachments: Array.isArray(msg.attachments) ? msg.attachments.map((a) => a.type || "archivo").slice(0, 5) : [],
        // Fotos que mandó el cliente: la IA las mira y quedan en la charla (engine.js las baja al toque, el link vence)
        images: imageUrls(msg.attachments),
        ...(msg.sticker_id ? { attachments: ["sticker"] } : {}),
        storyReply: false,
        // Respuestas automáticas de Meta (saludo, respuestas guardadas) llegan como eco con app_id de Meta
        ...(echo && msg.app_id ? { appId: String(msg.app_id) } : {}),
        at: Number(ev.timestamp) || Date.now(),
      });
    }
    for (const chg of entry.changes || []) {
      const v = chg.value || {};
      if (chg.field !== "feed" || v.item !== "comment" || v.verb !== "add" || !v.comment_id) continue;
      const from = v.from || {};
      events.push({
        kind: "comment", commentId: String(v.comment_id),
        // Se contesta en el hilo del comentario (una respuesta a una respuesta va al comentario de arriba)
        replyTo: String(v.parent_id && v.parent_id !== v.post_id ? v.parent_id : v.comment_id),
        text: String(v.message || "").slice(0, 2000),
        username: String(from.name || ""), fromId: String(from.id || ""),
        mediaId: String(v.post_id || ""), caption: null,
        at: Number(v.created_time) ? Number(v.created_time) * 1000 : Date.now(),
      });
    }
    return { account: me, events };
  },

  ownComment: (chCfg, ev) => !!chCfg.accountId && ev.fromId === String(chCfg.accountId),

  async send(secret, peer, text) {
    const r = await graph(secret.token, "POST", "me/messages", { recipient: { id: peer }, messaging_type: "RESPONSE", message: { text: clip(text) } });
    return { id: r && r.message_id ? String(r.message_id) : null };
  },
  async privateReply(secret, commentId, text) {
    const r = await graph(secret.token, "POST", "me/messages", { recipient: { comment_id: commentId }, message: { text: clip(text) } });
    return { peer: r && r.recipient_id ? String(r.recipient_id) : null, id: r && r.message_id ? String(r.message_id) : null };
  },
  replyComment: (secret, replyTo, text) => graph(secret.token, "POST", `${replyTo}/comments`, { message: clip(text, 8000) }),
  clip,
  /** Nombre y foto del cliente de Messenger. */
  async profile(secret, peer) {
    const p = await graph(secret.token, "GET", String(peer), { fields: "first_name,last_name,profile_pic" });
    return { name: [p.first_name, p.last_name].filter(Boolean).join(" ") || null, username: null, pic: p.profile_pic || null };
  },

  // ─── Cuenta ───
  /** El token es de una página: devuelve sus datos. */
  async identify(token) {
    const me = await graph(token, "GET", "me", { fields: "id,name" }).catch((err) => { throw bad(`Facebook no aceptó el token: ${err.message}`); });
    if (!me.id) throw bad("Ese token no es de una página de Facebook");
    return { accountId: String(me.id), username: me.name || null, accountType: "PAGE" };
  },
  async refuse(db, accountId) {
    const v = (await db.collection("ventra_private").doc("facebook").get()).data() || {};
    return v.pageId && String(v.pageId) === String(accountId) ? "Esa es la página de Ventra, no la de un comercio" : "";
  },
  async subscribe(token) {
    try {
      await graph(token, "POST", "me/subscribed_apps", { subscribed_fields: "messages,message_echoes,feed" });
      return "messages,message_echoes,feed";
    } catch (err) {
      return `error: ${err.message}`;
    }
  },
  // El token de la página no vence (refresh no hace falta) y los comentarios llegan por el webhook (sin newComments)

  // ─── Inicio de sesión con Facebook ───
  CONNECT_URL,
  async connectLink(db, storeId, nowMs = Date.now()) {
    const v = await appConfig(db);
    if (!v.fbAppSecret) throw bad("Todavía no se puede conectar Facebook desde acá. Escribinos y lo conectamos.", 503);
    const payload = `${storeId}.${nowMs + 30 * 60e3}`;
    const url = new URL("https://www.facebook.com/v25.0/dialog/oauth");
    url.searchParams.set("client_id", v.fbAppId || META_APP_ID);
    url.searchParams.set("redirect_uri", CONNECT_URL);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", SCOPES);
    url.searchParams.set("state", `${payload}.${signState(v.fbAppSecret, payload)}`);
    return url.toString();
  },
  /** Valida el state firmado. Devuelve el storeId. */
  async checkState(db, state, nowMs = Date.now()) {
    const v = await appConfig(db);
    const [storeId, exp, sig] = String(state || "").split(".");
    if (!storeId || !exp || !sig || !v.fbAppSecret || signState(v.fbAppSecret, `${storeId}.${exp}`) !== sig) throw bad("El link no es válido. Volvé a tocar Conectar desde Ventra.");
    if (Number(exp) < nowMs) throw bad("El link venció. Volvé a tocar Conectar desde Ventra.");
    return storeId;
  },
  /**
   * Vuelta del inicio de sesión: código → token del dueño (largo) → sus páginas. Devuelve { storeId, pages: [{ id, name, token }] }.
   * Si tiene una sola página se conecta directo; si tiene varias, elige (ver ventraFbConnect).
   */
  async exchangeCode(db, { code, state }, nowMs = Date.now()) {
    const storeId = await fb.checkState(db, state, nowMs);
    if (!code) throw bad("Facebook no devolvió el permiso. Volvé a intentar y tocá Continuar.");
    const v = await appConfig(db);
    const appId = v.fbAppId || META_APP_ID;
    const short = await graph(null, "GET", "oauth/access_token", { client_id: appId, client_secret: v.fbAppSecret, redirect_uri: CONNECT_URL, code });
    const long = await graph(null, "GET", "oauth/access_token", { grant_type: "fb_exchange_token", client_id: appId, client_secret: v.fbAppSecret, fb_exchange_token: short.access_token });
    const list = await graph(long.access_token || short.access_token, "GET", "me/accounts", { fields: "id,name,access_token", limit: 50 });
    const pages = (list.data || []).filter((p) => p.id && p.access_token).map((p) => ({ id: String(p.id), name: p.name || "Página", token: p.access_token }));
    if (!pages.length) throw bad("No encontramos páginas de Facebook en tu cuenta (o no le diste permiso a ninguna). Volvé a intentar y elegí tu página.");
    return { storeId, pages };
  },
};

module.exports = fb;
