// ═══════════════════════════════════════════════════
// Conecta · canal Instagram (API de Instagram con inicio de sesión de Instagram, graph.instagram.com).
//
// Todos los canales tienen la misma forma (ver channels/index.js): el motor no sabe de qué canal viene nada.
// Usa la misma app de Meta y el mismo webhook que el bot de Ventra: instagram.js mira de qué cuenta es cada
// evento y, si es de un comercio conectado a Conecta, se lo pasa a route() de conecta/index.js.
// ═══════════════════════════════════════════════════
const crypto = require("crypto");
const { DAY, bad } = require("../db");
const { imageUrls } = require("../text");

const ig = () => require("../../instagram");

const IG_APP_ID = "4305581566252317";
const CONNECT_URL = "https://us-central1-ventra-9cba5.cloudfunctions.net/ventraIgConnect";
const SCOPES = "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments,instagram_business_content_publish";
const signState = (secret, payload) => crypto.createHmac("sha256", secret).update(payload).digest("hex").slice(0, 32);
const MEDIA = ["image", "video", "audio", "file", "story_mention", "share", "reel", "ig_reel"];

module.exports = {
  id: "ig",
  label: "Instagram",
  /** Instagram deja escribir hasta 24 h después del último mensaje del cliente */
  windowMs: DAY,
  markdown: false,
  comments: true,
  /** Cómo se muestra la cuenta del comercio */
  handle: (c) => (c && c.username ? `@${c.username}` : null),

  /** Entrada del webhook → eventos normalizados. Pura. */
  parseEntry(entry) {
    const me = String(entry.id || "");
    const events = [];
    for (const ev of entry.messaging || []) {
      const msg = ev.message;
      if (!msg || !msg.mid || msg.is_deleted) continue;
      const echo = !!msg.is_echo || String(ev.sender && ev.sender.id) === me;
      const peer = String(echo ? ev.recipient && ev.recipient.id : ev.sender && ev.sender.id);
      if (!peer || peer === me || peer === "undefined") continue;
      events.push({
        kind: echo ? "echo" : "message", peer, mid: String(msg.mid),
        text: String(msg.text || "").slice(0, 2000),
        attachments: Array.isArray(msg.attachments) ? msg.attachments.map((a) => a.type || "archivo").slice(0, 5) : [],
        // Fotos que mandó el cliente: la IA las mira y quedan en la charla (engine.js las baja al toque, el link vence)
        images: imageUrls(msg.attachments),
        storyReply: !!msg.reply_to && !!msg.reply_to.story,
        at: Number(ev.timestamp) || Date.now(),
      });
    }
    for (const chg of entry.changes || []) {
      const v = chg.value || {};
      if (chg.field !== "comments" || !v.id) continue;
      events.push(module.exports.commentEvent({ id: v.id, text: v.text, from: v.from, parentId: v.parent_id, mediaId: v.media && v.media.id, timestamp: Date.now() }));
    }
    return { account: me, events };
  },

  commentEvent: (c) => {
    const from = c.from || {};
    return {
      kind: "comment", commentId: String(c.id), replyTo: String(c.parentId || c.id),
      text: String(c.text || "").slice(0, 2000),
      username: String(from.username || ""), fromId: String(from.id || ""),
      mediaId: String(c.mediaId || ""), caption: c.caption != null ? String(c.caption).slice(0, 1200) : null,
      at: Number(c.timestamp) || Date.now(),
    };
  },

  /** ¿Es un comentario de la misma cuenta? */
  ownComment: (chCfg, ev) => (chCfg.accountId && ev.fromId === String(chCfg.accountId)) || (chCfg.username && ev.username === chCfg.username),

  /** Manda un mensaje privado. Devuelve { id } */
  async send(secret, peer, text) {
    const r = await ig().sendMessage(secret.token, { id: peer }, ig().clipBytes(text));
    return { id: r && r.message_id ? String(r.message_id) : null };
  },
  /** Respuesta privada a un comentario (Instagram deja una sola). Devuelve { peer, id } */
  async privateReply(secret, commentId, text) {
    const r = await ig().sendMessage(secret.token, { comment_id: commentId }, ig().clipBytes(text));
    return { peer: r && r.recipient_id ? String(r.recipient_id) : null, id: r && r.message_id ? String(r.message_id) : null };
  },
  /** Respuesta pública a un comentario */
  replyComment: (secret, replyTo, text) => ig().graph(secret.token, "POST", `${replyTo}/replies`, { message: ig().clipBytes(text, 2000) }),
  clip: (text) => ig().clipBytes(text),
  /** Nombre, usuario y foto del cliente (API de perfil de Instagram). */
  async profile(secret, peer) {
    const p = await ig().graph(secret.token, "GET", String(peer), { fields: "name,username,profile_pic" });
    return { name: p.name || null, username: p.username || null, pic: p.profile_pic || null };
  },

  // ─── Cuenta ───
  /** Datos de la cuenta del token. Tira 400 si Instagram no lo acepta. */
  async identify(token) {
    const me = await ig().graph(token, "GET", "me", { fields: "user_id,username,account_type" })
      .catch((err) => { throw bad(`Instagram no aceptó el token: ${err.message}`); });
    return { accountId: String(me.user_id || me.id), username: me.username || null, accountType: me.account_type || null };
  },
  /** No se puede conectar la cuenta de Instagram de Ventra a un comercio */
  async refuse(db, accountId) {
    const v = (await ig().config(db).get()).data() || {};
    return v.userId && String(v.userId) === String(accountId) ? "Esa es la cuenta de Ventra, no la de un comercio" : "";
  },
  /** Suscribe el webhook de la cuenta. Devuelve lo suscripto o "error: …" */
  async subscribe(token) {
    try {
      await ig().graph(token, "POST", "me/subscribed_apps", { subscribed_fields: "messages,comments" });
      return "messages,comments";
    } catch (err) {
      return `error: ${err.message}`;
    }
  },
  /** El token dura 60 días: se renueva cuando faltan menos de 20. Devuelve { token, expiresAt } */
  refreshBeforeMs: 20 * DAY,
  async refresh(secret) {
    const r = await ig().graph(secret.token, "GET", "https://graph.instagram.com/refresh_access_token", { grant_type: "ig_refresh_token" });
    if (!r.access_token) throw new Error("Instagram no devolvió el token nuevo");
    return { token: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) || 60 * 86400) * 1000 };
  },

  /**
   * Comentarios nuevos de las publicaciones recientes (solo donde cambió la cantidad).
   * Devuelve { comments: [evento], counts } — counts se guarda para la próxima vuelta.
   */
  async newComments(secret, chCfg, { sinceMs, mediaDays = 21 }) {
    const { graph } = ig();
    const list = await graph(secret.token, "GET", `${chCfg.accountId}/media`, { fields: "id,caption,timestamp,comments_count", limit: 12 });
    const prev = chCfg.commentCounts || {};
    const counts = {};
    const comments = [];
    for (const m of list.data || []) {
      if (Date.parse(m.timestamp) < Date.now() - mediaDays * DAY) continue;
      counts[m.id] = m.comments_count || 0;
      if (prev[m.id] === counts[m.id]) continue;
      const cs = await graph(secret.token, "GET", `${m.id}/comments`, { fields: "id,text,timestamp,username,from", limit: 50 });
      for (const c of cs.data || []) {
        const at = Date.parse(c.timestamp) || 0;
        if (at <= sinceMs) continue;
        comments.push(module.exports.commentEvent({ id: c.id, text: c.text, from: c.from || { username: c.username }, mediaId: m.id, caption: m.caption || "", timestamp: at }));
      }
    }
    return { comments, counts };
  },

  // ─── Inicio de sesión con Instagram (el dueño conecta su cuenta con un toque) ───
  // El secreto de la app está en ventra_private/instagram (appSecret). La dirección de vuelta tiene que estar cargada en
  // Meta: App → Instagram → Configuración de inicio de sesión de la empresa → URI de redireccionamiento de OAuth.
  CONNECT_URL,
  /** Link para entrar con Instagram. El "state" firmado dice de qué comercio es (vale 30 min). */
  async connectLink(db, storeId, nowMs = Date.now()) {
    const v = (await ig().config(db).get()).data() || {};
    if (!v.appSecret) throw bad("Todavía no se puede conectar Instagram desde acá. Escribinos y lo conectamos.", 503);
    const payload = `${storeId}.${nowMs + 30 * 60e3}`;
    const url = new URL("https://www.instagram.com/oauth/authorize");
    url.searchParams.set("enable_fb_login", "0");
    url.searchParams.set("force_authentication", "1");
    url.searchParams.set("client_id", v.igAppId || IG_APP_ID);
    url.searchParams.set("redirect_uri", CONNECT_URL);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", SCOPES);
    url.searchParams.set("state", `${payload}.${signState(v.appSecret, payload)}`);
    return url.toString();
  },
  /** Vuelta del inicio de sesión: valida el state y cambia el código por un token de 60 días. Devuelve { storeId, token, expiresIn } */
  async exchangeCode(db, { code, state }, nowMs = Date.now()) {
    const v = (await ig().config(db).get()).data() || {};
    const [storeId, exp, sig] = String(state || "").split(".");
    if (!storeId || !exp || !sig || !v.appSecret || signState(v.appSecret, `${storeId}.${exp}`) !== sig) throw bad("El link no es válido. Volvé a tocar Conectar desde Ventra.");
    if (Number(exp) < nowMs) throw bad("El link venció. Volvé a tocar Conectar desde Ventra.");
    if (!code) throw bad("Instagram no devolvió el permiso. Volvé a intentar y tocá Permitir.");
    const form = new URLSearchParams({ client_id: v.igAppId || IG_APP_ID, client_secret: v.appSecret, grant_type: "authorization_code", redirect_uri: CONNECT_URL, code: String(code).replace(/#_$/, "") });
    const r1 = await fetch("https://api.instagram.com/oauth/access_token", { method: "POST", body: form, signal: AbortSignal.timeout(30e3) });
    const d1 = await r1.json().catch(() => ({}));
    if (!r1.ok || !d1.access_token) throw bad(`Instagram no dio el permiso: ${d1.error_message || (d1.error && d1.error.message) || r1.status}`);
    const long = await ig().graph(d1.access_token, "GET", "https://graph.instagram.com/access_token", { grant_type: "ig_exchange_token", client_secret: v.appSecret });
    if (!long.access_token) throw bad("Instagram no dio el permiso largo. Probá de nuevo.");
    return { storeId, token: long.access_token, expiresIn: long.expires_in };
  },
  MEDIA,
};
