// Pruebas de Conecta, etapa 1: lo que hace el comercio desde su app (conecta/owner.js), palabras clave en
// comentarios, el canal Facebook y "conectar con un toque". Meta y la IA son simulados: nada sale a internet.
// Desde firebase/ con el emulador de Firestore corriendo (proyecto propio demo-conecta-app):
//   $env:FIRESTORE_EMULATOR_HOST="localhost:8095"; node test/conecta-app.test.cjs
const crypto = require("crypto");
const FN = require("path").join(__dirname, "../functions");
const admin = require(FN + "/node_modules/firebase-admin");
admin.initializeApp({ projectId: "demo-conecta-app" });
const db = admin.firestore();
const ig = require(FN + "/instagram.js");
const cn = require(FN + "/conecta");
const owner = require(FN + "/conecta/owner");
const page = require(FN + "/conecta/connect-page");
cn.LIMITS.burstWaitMs = 100;

const APP_SECRET = "meta-app-secret";
const FB_APP_SECRET = "fb-app-secret";
const PAULOS_IG = "17841400000000777";
const PAULOS_PAGE = "1000000000777";
const UID = "uidPaulos";
const SID = "store_paulos";
let passed = 0, failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (extra !== undefined ? "  → " + JSON.stringify(extra).slice(0, 600) : "")); }
};
const TOK = (p) => p + "x".repeat(60);

// ─── Meta y la IA simulados ───
const calls = [];
const state = { aiQueue: [], aiCalls: [], n: 0, pages: [] };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
global.fetch = async (input, opts = {}) => {
  const url = new URL(String(input));
  const method = opts.method || "GET";
  const body = opts.body && typeof opts.body === "string" ? JSON.parse(opts.body) : null;
  if (url.host === "api.anthropic.com") {
    const req = JSON.parse(opts.body);
    state.aiCalls.push(req);
    const next = state.aiQueue.shift() || { action: "reply", text: "Abrimos de 8 a 24 hs.", dm: "", topic: "horario", intent: "consulta" };
    return json({ id: "m", type: "message", role: "assistant", model: req.model, content: [{ type: "text", text: JSON.stringify(next) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 50, output_tokens: 80 } });
  }
  const token = url.searchParams.get("access_token");
  const p = url.pathname.replace(/^\/v25\.0\//, "").replace(/^\//, "");
  calls.push({ host: url.host, method, p, body, token, params: Object.fromEntries(url.searchParams) });
  const key = `${method} ${p}`;
  if (url.host === "graph.instagram.com") {
    if (key === "GET me") return json({ user_id: PAULOS_IG, username: "kiosco_paulos", account_type: "BUSINESS" });
    if (key === "POST me/subscribed_apps") return json({ success: true });
    if (key === "POST me/messages") return json({ recipient_id: body.recipient.id || "ig_from_comment_" + body.recipient.comment_id, message_id: "mid.ig." + (++state.n) });
    if (method === "POST" && p.endsWith("/replies")) return json({ id: "r" + (++state.n) });
    if (p === "access_token") return json({ access_token: TOK("IGLONG"), expires_in: 5184000 });
  }
  if (url.host === "api.instagram.com" && p === "oauth/access_token") return json({ access_token: "IGSHORT", user_id: PAULOS_IG });
  if (url.host === "graph.facebook.com") {
    if (key === "GET me") return token && token.startsWith("PAGE") ? json({ id: token.startsWith("PAGE2") ? "2000" : PAULOS_PAGE, name: token.startsWith("PAGE2") ? "Otra página" : "Maxikiosco Paulos" }) : json({ error: { message: "bad", code: 190 } }, 400);
    if (key === "POST me/subscribed_apps") return json({ success: true });
    if (key === "POST me/messages") return json({ recipient_id: body.recipient.id || "psid_from_comment", message_id: "m_fb." + (++state.n) });
    if (method === "POST" && p.endsWith("/comments")) return json({ id: "fbr" + (++state.n) });
    if (key === "GET oauth/access_token") return json({ access_token: url.searchParams.get("grant_type") === "fb_exchange_token" ? "USERLONG" : "USERSHORT" });
    if (key === "GET me/accounts") return json({ data: state.pages });
  }
  throw new Error("Llamada no simulada: " + url.host + " " + key);
};

// ─── Ayudas ───
function fakeRes() { return { statusCode: 0, status(c) { this.statusCode = c; return this; }, send() { return this; }, end() { return this; } }; }
function signed(body, secret = APP_SECRET) {
  const raw = Buffer.from(JSON.stringify(body));
  const sig = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  return { method: "POST", query: {}, rawBody: raw, body, get: (h) => (h.toLowerCase() === "x-hub-signature-256" ? sig : undefined) };
}
async function deliver(event, secret) { const res = fakeRes(); await ig.hook(db, signed(event, secret), res, { appSecret: APP_SECRET }); return res; }
const sha = (s) => crypto.createHash("sha1").update(s).digest("hex");
const notified = [];
async function processId(id) {
  const snap = await db.collection("ventra_conecta_inbox").doc(id).get();
  if (!snap.exists) return { status: "NO ESTÁ" };
  await cn.processInbox(db, snap, { apiKey: "sk-ant-test", notify: async (uid, msg) => { notified.push({ uid, ...msg }); } });
  return (await db.collection("ventra_conecta_inbox").doc(id).get()).data();
}
const root = () => db.collection("ventra_conecta").doc(SID);
const conv = async (id) => (await root().collection("conversations").doc(id).get()).data() || {};
const msgs = async (id) => (await root().collection("conversations").doc(id).collection("messages").orderBy("at").get()).docs.map((d) => d.data());
const OWNER = { id: "u1", name: "Juan", role: "ADMIN" };
const CAJERA = { id: "u7", name: "Caro", role: "CASHIER" };
const act = (body, actor = OWNER) => owner.ownerAction(db, SID, { ...body, actor }, { apiKey: "sk-ant-test" });
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
const sent = (host, to) => calls.filter((c) => c.host === host && c.p === "me/messages" && (c.body.recipient.id === to || c.body.recipient.comment_id === to));
const igDm = (from, mid, text) => ({ object: "instagram", entry: [{ id: PAULOS_IG, time: Date.now(), messaging: [{ sender: { id: from }, recipient: { id: PAULOS_IG }, timestamp: Date.now(), message: { mid, text } }] }] });
const igComment = (id, text, from = "u2") => ({ object: "instagram", entry: [{ id: PAULOS_IG, time: Date.now(), changes: [{ field: "comments", value: { id, text, from: { id: from, username: "vecino" }, media: { id: "post1" } } }] }] });
const fbDm = (from, mid, text, echo = false) => ({ object: "page", entry: [{ id: PAULOS_PAGE, time: Date.now(), messaging: [{ sender: { id: echo ? PAULOS_PAGE : from }, recipient: { id: echo ? from : PAULOS_PAGE }, timestamp: Date.now(), message: { mid, text, ...(echo ? { is_echo: true } : {}) } }] }] });
const fbComment = (id, text, fromId = "fbuser1") => ({ object: "page", entry: [{ id: PAULOS_PAGE, time: Date.now(), changes: [{ field: "feed", value: { item: "comment", verb: "add", comment_id: id, post_id: "post_9", parent_id: "post_9", message: text, from: { id: fromId, name: "Ana Pérez" }, created_time: Math.floor(Date.now() / 1000) } }] }] });

async function wipe(ref) { for (const c of await ref.listCollections()) for (const d of (await c.get()).docs) { await wipe(d.ref); await d.ref.delete(); } }
async function clear() {
  for (const col of ["ventra_private", "ventra_ig_inbox", "ventra_conecta", "ventra_conecta_private", "ventra_conecta_accounts", "ventra_conecta_inbox", "ventra_accounts", "ventra_stores"]) {
    for (const d of (await db.collection(col).get()).docs) { await wipe(d.ref); await d.ref.delete(); }
  }
}

(async () => {
  await clear();
  await db.collection("ventra_private").doc("instagram").set({ token: TOK("VENTRATOKEN"), userId: "17841400000000001", appSecret: "ig-app-secret", bots: { dm: false, comments: false } });
  await db.collection("ventra_private").doc("conecta").set({ fbAppSecret: FB_APP_SECRET });
  await db.collection("ventra_accounts").doc(UID).set({ businessName: "Maxikiosco Paulos", plan: "full", extras: { conecta: { manual: "on" } } });
  await db.collection("ventra_stores").doc(SID).set({ ownerUid: UID, subdomain: "paulos", claimed: true });

  console.log("Antes de activar");
  let r = await act({ action: "status" });
  ok(r.exists === false, "sin nada todavía", r);
  // Ventra lo habilita antes de que el comercio conecte nada
  await cn.adminAction(db, { action: "storeAllow", uid: UID, allowed: false }, { email: "admin@test" });
  r = await act({ action: "status" });
  ok(r.exists === true && r.allowed === false && (await root().get()).data().ownerUid === UID, "Ventra puede habilitarlo sin cuentas conectadas (acá lo deja apagado)", r);
  ok(r.allowed === false, "status sin Conecta", r);
  let e = await fails(() => act({ action: "reply", id: "x", text: "hola" }));
  ok(e && [403, 404, 409].includes(e.status), "no deja hacer nada si no está activado", e && e.message);

  console.log("Conectar Instagram con un toque");
  r = await act({ action: "connectLink", channel: "ig" });
  const link = new URL(r.url);
  ok(link.host === "www.instagram.com" && link.searchParams.get("state").startsWith(SID + "."), "link de Instagram firmado con el comercio", r.url);
  e = await fails(() => act({ action: "connectLink", channel: "ig" }, CAJERA));
  ok(e && e.status === 403, "una cajera no conecta cuentas");
  r = await cn.connectCallback(db, "ig", { code: "abc#_", state: link.searchParams.get("state") });
  ok(r.username === "kiosco_paulos" && r.storeId === SID, "vuelve de Instagram y queda conectado", r);
  e = await fails(() => cn.connectCallback(db, "ig", { code: "abc", state: SID + ".1.mal" }));
  ok(e && e.status === 400, "state trucho: no conecta");
  ok(/kiosco_paulos/.test(page.result("Instagram", r)) && /Mensajes/.test(page.result("Instagram", r)), "página de listo");
  await cn.adminAction(db, { action: "storeAllow", uid: UID, allowed: true }, { email: "admin@test" });
  r = await act({ action: "status" });
  ok(r.allowed && r.channels.ig.connected && r.available.fb.oneTap && !JSON.stringify(r).includes("IGLONG"), "status con el canal conectado y sin tokens", r);

  console.log("Ajustes del dueño");
  r = await act({ action: "settings", info: "Abrimos de 8 a 24. Envíos por GO.", ai: { name: "Pauli" }, team: { seeAll: false }, keywords: [{ word: "PRECIO", reply: "¡Te escribí por privado! 🙌", dm: "La lista de precios: alfajor $900, coca $3.500." }, { word: "", dm: "x" }] });
  ok(r.info.startsWith("Abrimos") && r.ai.name === "Pauli" && r.team.seeAll === false && r.keywords.length === 1, "guarda info, nombre de la asistente, equipo y palabras clave (descarta las vacías)", r);
  ok((await root().get()).data().keywordsSince, "anota desde cuándo valen las palabras clave");
  e = await fails(() => act({ action: "settings", info: "x" }, CAJERA));
  ok(e && e.status === 403, "una cajera no cambia ajustes");

  console.log("Chat de ensayo");
  r = await act({ action: "testChat", messages: [{ by: "user", text: "¿hasta qué hora abren?" }] });
  const sys = state.aiCalls[state.aiCalls.length - 1].system[0].text;
  ok(r.action === "reply" && r.text && /Pauli/.test(sys) && /Abrimos de 8 a 24/.test(sys), "contesta con lo cargado y el nombre de la asistente", r);
  ok(calls.filter((c) => c.p === "me/messages").length === 0, "el ensayo no le manda nada a nadie");
  state.aiQueue.push({ action: "handoff", text: "", dm: "", topic: "pedido", intent: "pedido" });
  r = await act({ action: "testChat", messages: [{ by: "user", text: "quiero 3 fernet" }] });
  ok(r.action === "handoff" && r.text === cn.HANDOFF_NOTICE, "en el ensayo se ve cuándo pasaría a una persona", r);

  console.log("Una charla de Instagram, atendida desde la app");
  await deliver(igDm("cli1", "mid.1", "Hola, ¿tienen alfajores Havanna?"));
  state.aiQueue.push({ action: "handoff", text: "", dm: "", topic: "producto", intent: "consulta" });
  let out = await processId("igm_" + sha("mid.1"));
  ok(out.status === "derivado" && (await conv("ig_cli1")).needsHuman, "la IA no sabe y la pasa", out);
  r = await act({ action: "suggest", id: "ig_cli1" }, CAJERA);
  ok(typeof r.text === "string" && /persona del comercio/.test(state.aiCalls[state.aiCalls.length - 1].system[0].text), "sugerir respuesta (copiloto, también para la cajera)", r);
  ok(sent("graph.instagram.com", "cli1").length === 1, "sugerir no manda nada");
  await act({ action: "note", id: "ig_cli1", text: "Ojo: es el que siempre pide fiado" }, CAJERA);
  let m = await msgs("ig_cli1");
  ok(m.some((x) => x.by === "note" && x.who === "Caro"), "nota interna con quién la dejó");
  const aiBefore = state.aiCalls.length;
  await act({ action: "assign", id: "ig_cli1", to: { id: "u7", name: "Caro" } });
  ok((await conv("ig_cli1")).assignee.name === "Caro", "asignar a una persona");
  await act({ action: "reply", id: "ig_cli1", text: "¡Sí! Tenemos de chocolate y de dulce de leche." }, CAJERA);
  let c = await conv("ig_cli1");
  m = await msgs("ig_cli1");
  ok(!c.needsHuman && c.unread === 0 && m[m.length - 1].by === "human" && m[m.length - 1].who === "Caro" && sent("graph.instagram.com", "cli1").length === 2, "contestar desde la app", m[m.length - 1]);
  // La nota no va a la IA
  await root().collection("conversations").doc("ig_cli1").set({ pausedUntil: null }, { merge: true });
  await deliver(igDm("cli1", "mid.2", "genial, ¿hasta qué hora?"));
  out = await processId("igm_" + sha("mid.2"));
  const lastAi = state.aiCalls[state.aiCalls.length - 1];
  ok(state.aiCalls.length === aiBefore + 1 && !JSON.stringify(lastAi.messages).includes("fiado"), "la nota interna nunca llega a la IA (ni al cliente)");
  await act({ action: "close", id: "ig_cli1" }, CAJERA);
  ok((await conv("ig_cli1")).status === "closed", "cerrar la charla");
  await deliver(igDm("cli1", "mid.3", "una cosa más"));
  out = await processId("igm_" + sha("mid.3"));
  ok((await conv("ig_cli1")).status === "open", "si el cliente vuelve a escribir, se abre sola");
  await act({ action: "read", id: "ig_cli1" }, CAJERA);
  ok((await conv("ig_cli1")).unread === 0, "marcar leída");

  console.log("Respuestas rápidas");
  r = await act({ action: "quickSave", shortcut: "/Alias", text: "Nuestro alias es paulos.kiosco 🙌" });
  ok(r.shortcut === "alias" && r.id, "guarda la respuesta rápida", r);
  e = await fails(() => act({ action: "quickSave", shortcut: "alias", text: "otra" }));
  ok(e && e.status === 409, "no repite atajos");
  await act({ action: "quickSave", id: r.id, shortcut: "alias", text: "Alias: paulos.kiosco" });
  ok((await root().collection("quickReplies").doc(r.id).get()).data().text === "Alias: paulos.kiosco", "edita la misma");
  e = await fails(() => act({ action: "quickSave", shortcut: "x", text: "y" }, CAJERA));
  ok(e && e.status === 403, "la cajera las usa pero no las cambia");
  await act({ action: "quickDelete", id: r.id });
  ok(!(await root().collection("quickReplies").doc(r.id).get()).exists, "borra");

  console.log("Palabra clave en un comentario (sin IA)");
  const aiKw = state.aiCalls.length;
  await deliver(igComment("cm1", "Quiero saber el precio!!"));
  out = await processId(`igc_${SID}_cm1`);
  ok(out.status === "palabra clave" && state.aiCalls.length === aiKw, "responde la palabra clave sin IA y aunque los comentarios con IA estén apagados", out);
  ok(calls.some((x) => x.p === "cm1/replies" && /privado/.test(x.body.message)), "respuesta pública corta");
  const priv = sent("graph.instagram.com", "cm1");
  ok(priv.length === 1 && /alfajor \$900/.test(priv[0].body.message.text), "y el privado con lo cargado");
  c = await conv("ig_ig_from_comment_cm1");
  ok(c.fromComment && c.username === "vecino", "la charla privada queda en la bandeja", c);
  await deliver(igComment("cm2", "hermoso todo"));
  out = await processId(`igc_${SID}_cm2`);
  ok(out.status === "sin respuesta" && out.why === "comentarios apagados", "otro comentario sin palabra clave: nada (IA de comentarios apagada)", out);

  console.log("Facebook: conectar con un toque (varias páginas)");
  state.pages = [{ id: PAULOS_PAGE, name: "Maxikiosco Paulos", access_token: TOK("PAGE1") }, { id: "2000", name: "Otra página", access_token: TOK("PAGE2") }];
  r = await act({ action: "connectLink", channel: "fb" });
  const fbLink = new URL(r.url);
  ok(fbLink.host === "www.facebook.com" && /pages_messaging/.test(fbLink.searchParams.get("scope")), "link de Facebook con los permisos de páginas", r.url);
  r = await cn.connectCallback(db, "fb", { code: "fbcode", state: fbLink.searchParams.get("state") });
  ok(r.choose && r.choose.length === 2 && !JSON.stringify(r).includes("PAGE1"), "con varias páginas pide elegir (sin mostrar tokens)", r);
  ok(/Otra página/.test(page.result("Facebook", r)), "la página de elegir muestra las dos");
  r = await cn.connectCallback(db, "fb", { pick: PAULOS_PAGE, state: fbLink.searchParams.get("state") });
  ok(r.username === "Maxikiosco Paulos", "elige y conecta", r);
  const fbCfg = (await root().get()).data().channels.fb;
  const fbSecret = (await db.collection("ventra_conecta_private").doc(SID).get()).data().channels.fb;
  ok(fbCfg.connected && fbCfg.accountId === PAULOS_PAGE && fbCfg.expiresAt === null && fbSecret.token === TOK("PAGE1") && !fbSecret.pendingFb, "guarda la página, el token aparte y sin vencimiento", fbCfg);
  ok(!(await db.collection("ventra_conecta_private").doc(SID).get()).data().pendingFb, "borra la lista de páginas pendiente");

  console.log("Facebook: Messenger");
  let res = await deliver(fbDm("psid1", "m_1", "¿Hacen envíos?"), "otra-firma");
  ok(res.statusCode === 401, "webhook de página con firma inválida: rechazado");
  res = await deliver(fbDm("psid1", "m_1", "¿Hacen envíos?"), FB_APP_SECRET);
  ok(res.statusCode === 200, "firmado con el secreto de la app de Meta: entra");
  out = await processId("fbm_" + sha("m_1"));
  ok(out.status === "contestado" && sent("graph.facebook.com", "psid1").length === 1 && sent("graph.facebook.com", "psid1")[0].token === TOK("PAGE1"), "contesta por Messenger con el token de la página", out);
  ok(/Facebook/.test(state.aiCalls[state.aiCalls.length - 1].system[0].text), "la IA sabe que es Facebook");
  c = await conv("fb_psid1");
  ok(c.channel === "fb" && c.contactId === "fb_psid1", "la charla queda como de Facebook");
  await root().collection("conversations").doc("fb_psid1").set({ lastInboundAt: admin.firestore.Timestamp.fromMillis(Date.now() - 60e3) }, { merge: true });
  await deliver(fbDm("psid1", "m_echo_human", "Sí, por GO", true), FB_APP_SECRET);
  out = await processId("fbm_" + sha("m_echo_human"));
  ok(out.status === "human" && (await conv("fb_psid1")).pausedUntil, "si el dueño contesta desde la página, el bot se calla", out);
  r = await act({ action: "reply", id: "fb_psid1", text: "Te paso el link de GO" }, CAJERA);
  ok(sent("graph.facebook.com", "psid1").length === 2, "contestar desde la app sale por Messenger");

  console.log("Facebook: comentario con palabra clave y con IA");
  await deliver(fbComment("fbc_1", "PRECIO porfa"), FB_APP_SECRET);
  out = await processId(`fbc_${SID}_fbc_1`);
  ok(out.status === "palabra clave" && calls.some((x) => x.host === "graph.facebook.com" && x.p === "fbc_1/comments"), "palabra clave en Facebook: respuesta pública", out);
  ok(sent("graph.facebook.com", "fbc_1").length === 1 && (await conv("fb_psid_from_comment")).fromComment, "y privado por Messenger");
  await deliver(fbComment("fbc_own", "gracias a todos", PAULOS_PAGE), FB_APP_SECRET);
  ok(!(await db.collection("ventra_conecta_inbox").doc(`fbc_${SID}_fbc_own`).get()).exists, "los comentarios de la propia página no entran");
  await act({ action: "settings", channel: "fb", bots: { dm: true, comments: true } });
  state.aiQueue.push({ action: "reply", text: "¡Gracias Ana! 💚", dm: "", topic: "elogio", intent: "elogio" });
  await deliver(fbComment("fbc_2", "Excelente atención, siempre"), FB_APP_SECRET);
  out = await processId(`fbc_${SID}_fbc_2`);
  ok(out.status === "contestado" && calls.some((x) => x.p === "fbc_2/comments" && /Ana/.test(x.body.message)), "con la IA de comentarios prendida contesta", out);

  console.log("Registro de actividad");
  r = await act({ action: "activity" });
  const acts = r.activity.map((a) => `${a.by}: ${a.action}`);
  ok(acts.some((a) => a === "Caro: dejó una nota") && acts.some((a) => a === "Caro: contestó") && acts.some((a) => a === "Juan: le asignó la charla a Caro") && acts.some((a) => a === "dueño: conectó Facebook"), "quién hizo qué, con el nombre de cada uno", acts);
  e = await fails(() => act({ action: "activity" }, CAJERA));
  ok(e && e.status === 403, "el registro lo ve el dueño");

  console.log("Desconectar Facebook");
  await act({ action: "disconnect", channel: "fb" });
  ok(!(await db.collection("ventra_conecta_accounts").doc("fb_" + PAULOS_PAGE).get()).exists, "suelta la página");
  ok((await root().get()).data().channels.ig.connected, "Instagram sigue conectado");

  console.log(`\n${passed} bien, ${failed} mal`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
