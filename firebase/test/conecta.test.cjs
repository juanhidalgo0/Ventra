// Pruebas de functions/conecta (Ventra Conecta, etapa 0: motor + canal Instagram) contra el emulador de Firestore.
// Instagram y la IA son simulados: nada sale a internet. Desde firebase/:
//   firebase emulators:exec --only firestore --project demo-conecta "node test/conecta.test.cjs"
// Si el emulador ya está corriendo (puerto 8095, quizás de otra sesión), con PowerShell:
//   $env:FIRESTORE_EMULATOR_HOST="localhost:8095"; node test/conecta.test.cjs
// Usa su propio projectId (demo-conecta): no toca los datos de otras sesiones.
const crypto = require("crypto");
const FN = require("path").join(__dirname, "../functions");
const admin = require(FN + "/node_modules/firebase-admin");
admin.initializeApp({ projectId: "demo-conecta" });
const db = admin.firestore();
const ig = require(FN + "/instagram.js");
const cn = require(FN + "/conecta");
// En producción son 8 s; acá alcanza con que el emulador termine de guardar el mensaje que llega al mismo tiempo
cn.LIMITS.burstWaitMs = 1500;

const APP_SECRET = "meta-app-secret";
const VENTRA_IG = "17841400000000001";
const PAULOS_IG = "17841400000000777";
const OTRO_IG = "17841400000000888";
const UID = "uidPaulos";
const UID2 = "uidOtro";
const SID = "store_paulos";
const SID2 = "store_otro";
let passed = 0, failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (extra !== undefined ? "  → " + JSON.stringify(extra) : "")); }
};

// ─── Instagram y la IA simulados ───
const calls = [];
const state = { aiQueue: [], aiCalls: [], media: [], comments: {}, n: 0 };
const TOK = (p) => p + "x".repeat(60);
const TOKENS = { [TOK("PAULOSTOKEN")]: { user_id: PAULOS_IG, username: "kiosco_paulos" }, [TOK("OTROTOKEN")]: { user_id: OTRO_IG, username: "otro" }, [TOK("VENTRATOKEN")]: { user_id: VENTRA_IG, username: "ventra.ok" } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
global.fetch = async (input, opts = {}) => {
  const url = new URL(String(input));
  const method = opts.method || "GET";
  const body = opts.body ? JSON.parse(opts.body) : null;
  if (url.host === "api.anthropic.com") {
    const req = JSON.parse(opts.body);
    state.aiCalls.push(req);
    const next = state.aiQueue.shift() || { action: "reply", text: "Abrimos de 8 a 24 hs.", dm: "", topic: "horario", intent: "consulta" };
    return json({
      id: "msg_1", type: "message", role: "assistant", model: req.model,
      content: [{ type: "text", text: JSON.stringify(next) }], stop_reason: "end_turn", stop_sequence: null,
      usage: { input_tokens: 50, output_tokens: 80, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 },
    });
  }
  if (url.host !== "graph.instagram.com") throw new Error("Salida inesperada a " + url.host);
  const token = url.searchParams.get("access_token");
  const p = url.pathname.replace(/^\/v25\.0\//, "").replace(/^\//, "");
  calls.push({ method, p, body, params: Object.fromEntries(url.searchParams), token });
  const key = `${method} ${p}`;
  if (p === "refresh_access_token") return json({ access_token: TOK("PAULOSNEW"), expires_in: 5184000 });
  if (key === "GET me") return TOKENS[token] ? json({ ...TOKENS[token], account_type: "BUSINESS" }) : json({ error: { message: "Invalid token", code: 190 } }, 400);
  if (key === "POST me/subscribed_apps") return json({ success: true });
  if (key === "POST me/messages") return json({ recipient_id: body.recipient.id || "igsid_from_comment", message_id: "mid.bot." + (++state.n) });
  if (key === `GET ${PAULOS_IG}/media`) return json({ data: state.media });
  if (key === "GET cliente1") return json({ name: "Ana Gómez", username: "anita.g", profile_pic: "https://x/p.jpg" });
  if (method === "GET" && p.endsWith("/comments")) return json({ data: state.comments[p.split("/")[0]] || [] });
  if (method === "POST" && p.endsWith("/replies")) return json({ id: "reply" + (++state.n) });
  throw new Error("Llamada no simulada: " + key);
};

// ─── Ayudas ───
function fakeRes() {
  return { statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, send(b) { this.body = b; return this; }, end() { return this; } };
}
function signed(body) {
  const raw = Buffer.from(JSON.stringify(body));
  const sig = "sha256=" + crypto.createHmac("sha256", APP_SECRET).update(raw).digest("hex");
  return { method: "POST", query: {}, rawBody: raw, body, get: (h) => (h.toLowerCase() === "x-hub-signature-256" ? sig : undefined) };
}
const dmEvent = (account, from, mid, text, extra = {}) => ({ object: "instagram", entry: [{ id: account, time: Date.now(), messaging: [{ sender: { id: from }, recipient: { id: account }, timestamp: Date.now(), message: { mid, text, ...extra } }] }] });
const echoEvent = (account, to, mid, text) => ({ object: "instagram", entry: [{ id: account, time: Date.now(), messaging: [{ sender: { id: account }, recipient: { id: to }, timestamp: Date.now(), message: { mid, text, is_echo: true } }] }] });
const sha = (s) => crypto.createHash("sha1").update(s).digest("hex");
const inId = (mid) => "igm_" + sha(mid);
const ventraId = (mid) => "m_" + sha(mid);
async function deliver(event) {
  const res = fakeRes();
  await ig.hook(db, signed(event), res, { appSecret: APP_SECRET });
  return res;
}
const notified = [];
const notify = async (uid, msg) => { notified.push({ uid, ...msg }); };
async function processId(id) {
  const snap = await db.collection("ventra_conecta_inbox").doc(id).get();
  await cn.processInbox(db, snap, { apiKey: "sk-ant-test", notify });
  return (await db.collection("ventra_conecta_inbox").doc(id).get()).data();
}
const rootRef = (sid = SID) => db.collection("ventra_conecta").doc(sid);
const conv = async (peer, sid = SID) => (await rootRef(sid).collection("conversations").doc("ig_" + peer).get()).data() || {};
const msgs = async (peer, sid = SID) => (await rootRef(sid).collection("conversations").doc("ig_" + peer).collection("messages").orderBy("at").get()).docs.map((d) => d.data());
const cfgOf = async (sid = SID) => (await rootRef(sid).get()).data() || {};
const secretOf = async (sid = SID) => (((await db.collection("ventra_conecta_private").doc(sid).get()).data() || {}).channels || {}).ig || {};
const sentTo = (id) => calls.filter((c) => c.p === "me/messages" && c.body.recipient.id === id);
const adminUser = { email: "admin@test" };
const action = (body) => cn.adminAction(db, body, adminUser);
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

async function wipe(ref) {
  for (const c of await ref.listCollections()) for (const d of (await c.get()).docs) { await wipe(d.ref); await d.ref.delete(); }
}
async function clear() {
  for (const col of ["ventra_private", "ventra_ig_inbox", "ventra_ig_threads", "ventra_conecta", "ventra_conecta_private", "ventra_conecta_accounts", "ventra_conecta_inbox", "ventra_accounts", "ventra_stores"]) {
    for (const d of (await db.collection(col).get()).docs) { await wipe(d.ref); await d.ref.delete(); }
  }
  calls.length = 0; state.aiQueue.length = 0; state.aiCalls.length = 0; notified.length = 0; state.media = []; state.comments = {};
}

(async () => {
  await clear();
  await db.collection("ventra_private").doc("instagram").set({ token: TOK("VENTRATOKEN"), userId: VENTRA_IG, username: "ventra.ok", bots: { dm: false, comments: false } });
  await db.collection("ventra_accounts").doc(UID).set({ businessName: "Maxikiosco Paulos", plan: "full", extras: { conecta: { manual: "on" } } });
  await db.collection("ventra_accounts").doc(UID2).set({ businessName: "Otro", plan: "full", extras: { conecta: { manual: "on" } } });
  // Paulos tiene dos tiendas: una vacía (más nueva) y la configurada → Conecta va a la configurada
  await db.collection("ventra_stores").doc(SID).set({ ownerUid: UID, subdomain: "paulos", claimed: true, updatedAt: admin.firestore.Timestamp.fromMillis(Date.now() - 864e5) });
  await db.collection("ventra_stores").doc("store_paulos_vacia").set({ ownerUid: UID, claimed: true, updatedAt: admin.firestore.Timestamp.now() });
  await db.collection("ventra_stores").doc(SID2).set({ ownerUid: UID2, subdomain: "otro", claimed: true });

  console.log("Conectar un comercio");
  let e = await fails(() => action({ action: "storeConnect", uid: UID, token: "corto" }));
  ok(e && e.status === 400, "token corto: error");
  e = await fails(() => action({ action: "storeConnect", uid: "noexiste", token: TOK("PAULOSTOKEN") }));
  ok(e && e.status === 404, "comercio que no existe: 404");
  e = await fails(() => action({ action: "storeConnect", uid: UID, token: TOK("VENTRATOKEN") }));
  ok(e && /cuenta de Ventra/.test(e.message), "no deja conectar la cuenta de Ventra a un comercio");
  let r = await action({ action: "storeConnect", uid: UID, token: TOK("PAULOSTOKEN") });
  ok(r.username === "kiosco_paulos" && r.subscribed === "messages,comments" && r.storeId === SID, "conecta, suscribe el webhook y elige la tienda configurada", r);
  let cfg = await cfgOf();
  ok(cfg.ownerUid === UID && cfg.channels.ig.accountId === PAULOS_IG && cfg.channels.ig.connected && cfg.allowed === false && cfg.businessName === "Maxikiosco Paulos", "guarda la cuenta, sin habilitar", cfg);
  ok(!JSON.stringify(cfg).includes("PAULOSTOKEN"), "el token NO queda en la config que lee la app");
  ok((await secretOf()).token === TOK("PAULOSTOKEN"), "el token queda aparte (privado)");
  ok((await db.collection("ventra_conecta_accounts").doc("ig_" + PAULOS_IG).get()).data().storeId === SID, "la cuenta apunta al comercio");
  e = await fails(() => action({ action: "storeConnect", uid: UID2, token: TOK("PAULOSTOKEN") }));
  ok(e && e.status === 409, "la misma cuenta no se conecta a otro comercio");
  r = await action({ action: "storeList" });
  ok(r.stores.length === 1 && !JSON.stringify(r).includes("PAULOSTOKEN") && r.stores[0].username === "kiosco_paulos" && r.stores[0].uid === UID, "lista sin el token, con la cuenta del dueño", r.stores);

  console.log("Webhook: reparte por cuenta");
  await deliver(dmEvent(PAULOS_IG, "cliente1", "mid.1", "¿Hasta qué hora abren?"));
  let item = (await db.collection("ventra_conecta_inbox").doc(inId("mid.1")).get()).data();
  ok(item && item.storeId === SID && item.ch === "ig" && item.kind === "message" && item.peer === "cliente1", "mensaje a Paulos → bandeja de Conecta", item);
  ok(!(await db.collection("ventra_ig_inbox").doc(ventraId("mid.1")).get()).exists, "no entra a la bandeja de Ventra");
  await deliver(dmEvent(VENTRA_IG, "lead1", "mid.v1", "Hola, ¿cuánto sale?"));
  ok((await db.collection("ventra_ig_inbox").doc(ventraId("mid.v1")).get()).exists, "mensaje a Ventra → sigue yendo al bot de Ventra");
  ok(!(await db.collection("ventra_conecta_inbox").doc(inId("mid.v1")).get()).exists, "y no a Conecta");
  const res = await deliver(dmEvent(PAULOS_IG, "cliente1", "mid.1", "¿Hasta qué hora abren?"));
  ok(res.statusCode === 200, "Meta reenvía el mismo evento: responde ok sin duplicar");

  console.log("Sin habilitar no contesta");
  let out = await processId(inId("mid.1"));
  ok(out.status === "off" && sentTo("cliente1").length === 0, "allowed falso: no contesta", out);

  console.log("Habilitado: contesta con la info del comercio");
  await action({ action: "storeAllow", uid: UID, allowed: true });
  await action({ action: "storeBots", uid: UID, dm: true, comments: false });
  await action({ action: "storeInfo", uid: UID, info: "Horario: todos los días de 8 a 24 hs.\nDelivery por GO." });
  await deliver(dmEvent(PAULOS_IG, "cliente1", "mid.2", "¿Hasta qué hora abren hoy?"));
  out = await processId(inId("mid.2"));
  ok(out.status === "contestado", "contestado", out);
  const sys = state.aiCalls[state.aiCalls.length - 1].system[0].text;
  ok(/Maxikiosco Paulos/.test(sys) && /de 8 a 24 hs/.test(sys) && /Instagram/.test(sys) && /@kiosco_paulos/.test(sys) && !/Ventri/.test(sys), "la IA tiene la info de Paulos (no la de Ventra)");
  ok(sentTo("cliente1").length === 1 && sentTo("cliente1")[0].token === TOK("PAULOSTOKEN"), "manda con el token de Paulos");
  let c = await conv("cliente1");
  let m = await msgs("cliente1");
  ok(m.length === 2 && m[0].by === "user" && m[1].by === "bot" && c.repliesToday === 1 && c.last.by === "bot", "la charla queda con sus mensajes", m);
  ok(c.channel === "ig" && c.peer === "cliente1" && c.contactId === "ig_cliente1" && c.windowEndsAt && c.unread === 1, "la charla sabe su canal, contacto y ventana", c);
  ok(c.name === "Ana Gómez" && c.username === "anita.g" && c.pic, "busca el nombre y la foto del cliente la primera vez", c);
  const contact = (await rootRef().collection("contacts").doc("ig_cliente1").get()).data() || {};
  ok(contact.identities && contact.identities.ig === "cliente1" && contact.keys.includes("ig:cliente1") && contact.name === "Ana Gómez", "se crea el contacto con su identidad y nombre", contact);
  ok(calls.filter((x) => x.p === "cliente1").length === 1, "el perfil se pide una sola vez");
  const usage = (await rootRef().collection("usage").get()).docs[0].data();
  ok(usage.costUsd > 0 && usage.dmReplies === 1, "suma el gasto del comercio", usage);

  console.log("Varios mensajes seguidos: una sola respuesta");
  const before = sentTo("cliente2").length;
  await deliver(dmEvent(PAULOS_IG, "cliente2", "mid.3", "Hola"));
  await new Promise((res) => setTimeout(res, 5));
  await deliver(dmEvent(PAULOS_IG, "cliente2", "mid.4", "¿tienen coca de 2,25?"));
  const [o4, o3] = await Promise.all([processId(inId("mid.4")), processId(inId("mid.3"))]);
  ok(o3.status === "junto con el siguiente" && o4.status === "contestado" && sentTo("cliente2").length === before + 1, "contesta solo el último", [o3.status, o4.status]);
  const lastAi = state.aiCalls[state.aiCalls.length - 1].messages;
  ok(/Hola/.test(lastAi[lastAi.length - 1].content) && /coca/.test(lastAi[lastAi.length - 1].content), "la IA ve los dos mensajes juntos", lastAi);

  console.log("Eco del bot y respuesta a mano desde el celular");
  const botText = sentTo("cliente1")[0].body.message.text;
  await deliver(echoEvent(PAULOS_IG, "cliente1", "mid.bot.echo", botText));
  out = await processId(inId("mid.bot.echo"));
  ok(out.status === "bot-echo", "el eco del bot no pausa", out);
  await new Promise((res) => setTimeout(res, 50));
  await rootRef().collection("conversations").doc("ig_cliente1").set({ lastInboundAt: admin.firestore.Timestamp.fromMillis(Date.now() - 60e3) }, { merge: true });
  await deliver(echoEvent(PAULOS_IG, "cliente1", "mid.human.1", "Sí, hoy hasta las 24"));
  out = await processId(inId("mid.human.1"));
  ok(out.status === "human", "respuesta a mano del dueño", out);
  c = await conv("cliente1");
  ok(c.pausedUntil && c.pausedUntil.toMillis() > Date.now() && c.unread === 0, "el bot se pausa en esa charla y queda leída");
  ok((await msgs("cliente1")).some((x) => x.by === "human" && x.via === "celular"), "la respuesta del celular queda en la bandeja");
  await deliver(dmEvent(PAULOS_IG, "cliente1", "mid.5", "Gracias!"));
  out = await processId(inId("mid.5"));
  ok(out.status === "sin respuesta" && out.why === "en pausa", "en pausa no contesta", out);

  console.log("Pasa al dueño");
  state.aiQueue.push({ action: "handoff", text: "", dm: "", topic: "pedido", intent: "pedido" });
  await deliver(dmEvent(PAULOS_IG, "cliente3", "mid.6", "Quiero encargar 3 fernet para las 22"));
  out = await processId(inId("mid.6"));
  c = await conv("cliente3");
  ok(out.status === "derivado" && c.needsHuman && c.pausedUntil.toMillis() > Date.now(), "derivado y en pausa", out);
  ok(sentTo("cliente3")[0].body.message.text === cn.HANDOFF_NOTICE, "avisa que lo pasó (texto fijo si la IA no escribió)");
  ok(notified.length === 1 && notified[0].uid === UID && /pedido/.test(notified[0].title) && notified[0].convId === "ig_cliente3", "aviso al celular del dueño del comercio", notified);

  console.log("Adjuntos y menciones");
  await deliver(dmEvent(PAULOS_IG, "cliente4", "mid.7", "", { attachments: [{ type: "story_mention", payload: { url: "https://lookaside.fbsbx.com/x" } }] }));
  out = await processId(inId("mid.7"));
  ok(out.status === "agradecido" && sentTo("cliente4")[0].body.message.text === cn.MENTION_THANKS, "mención en historia: gracias sin IA", out);
  const aiBefore = state.aiCalls.length;
  await deliver(dmEvent(PAULOS_IG, "cliente5", "mid.8", "", { attachments: [{ type: "image", payload: { url: "https://lookaside.fbsbx.com/y" } }] }));
  out = await processId(inId("mid.8"));
  ok(out.status === "para el dueño" && (await conv("cliente5")).needsHuman && state.aiCalls.length === aiBefore, "foto sin texto: para el dueño, sin IA", out);

  console.log("Comentarios");
  await action({ action: "storeBots", uid: UID, dm: true, comments: true });
  cfg = await cfgOf();
  ok(cfg.channels.ig.commentsSince && cfg.channels.ig.commentCounts && Object.keys(cfg.channels.ig.commentCounts).length === 0, "al prender comentarios arranca desde ahora");
  const now = Date.now();
  state.media = [{ id: "post1", caption: "Promo 2x1 en alfajores", timestamp: new Date(now - 3600e3).toISOString(), comments_count: 3 }];
  state.comments.post1 = [
    { id: "c1", text: "🔥🔥", timestamp: new Date(now + 1000).toISOString(), username: "vecina", from: { id: "u1", username: "vecina" } },
    { id: "c2", text: "¿Hasta cuándo es la promo? ¿hacen envíos?", timestamp: new Date(now + 2000).toISOString(), username: "vecino", from: { id: "u2", username: "vecino" } },
    { id: "c3", text: "propio", timestamp: new Date(now + 3000).toISOString(), username: "kiosco_paulos", from: { id: PAULOS_IG, username: "kiosco_paulos" } },
    { id: "c0", text: "viejo", timestamp: new Date(now - 60e3).toISOString(), username: "x", from: { id: "u9", username: "x" } },
  ];
  r = await cn.tick(db);
  ok(r.ig && r.ig.kiosco_paulos && r.ig.kiosco_paulos.comments === "2 nuevos", "la vuelta trae los 2 comentarios nuevos (no el propio ni el viejo)", r);
  out = await processId(`igc_${SID}_c1`);
  ok(out.status === "agradecido" && calls.filter((x) => x.p === "c1/replies").length === 1, "emoji: gracias sin IA", out);
  state.aiQueue.push({ action: "reply", text: "¡Hasta el domingo! Te escribí por privado lo del envío 🙌", dm: "Hacemos envíos por GO. ¿Para qué zona?", topic: "promo", intent: "consulta" });
  out = await processId(`igc_${SID}_c2`);
  ok(out.status === "contestado" && calls.filter((x) => x.p === "c2/replies").length === 1, "comentario: respuesta pública", out);
  const priv = calls.filter((x) => x.p === "me/messages" && x.body.recipient.comment_id === "c2");
  ok(priv.length === 1 && /GO/.test(priv[0].body.message.text), "y respuesta privada");
  c = await conv("igsid_from_comment");
  m = await msgs("igsid_from_comment");
  ok(c.fromComment && c.username === "vecino" && m.length === 2 && m[0].by === "user" && m[1].by === "bot", "la charla privada queda con contexto", m);
  ok(/Promo 2x1/.test(state.aiCalls[state.aiCalls.length - 1].messages[0].content), "la IA ve el texto de la publicación");
  state.aiQueue.push({ action: "handoff", text: "Uy, perdón. Escribinos por privado así lo vemos 🙏", dm: "", topic: "queja", intent: "reclamo" });
  state.comments.post1.push({ id: "c4", text: "Me vendieron un alfajor vencido", timestamp: new Date(now + 4000).toISOString(), username: "enojado", from: { id: "u4", username: "enojado" } });
  state.media[0].comments_count = 4;
  r = await cn.tick(db);
  out = await processId(`igc_${SID}_c4`);
  const qc = (await rootRef().collection("conversations").doc("igc_c4").get()).data() || {};
  ok(out.status === "derivado" && qc.comment && qc.needsHuman, "queja en un comentario: queda para una persona", qc);
  r = await cn.tick(db);
  ok(r.ig.kiosco_paulos.comments === "0 nuevos", "la vuelta siguiente no repite");

  console.log("Tope de gasto de la IA");
  {
    const budget = require(FN + "/conecta/budget");
    const usageDoc = rootRef().collection("usage").doc(require(FN + "/conecta/db").monthKey());
    // Cada respuesta simulada cuesta ~US$ 0,000055: arranca justo debajo del 80% del tope (US$ 4 de 5)
    await usageDoc.set({ costUsd: 3.99997, warnedSoon: admin.firestore.FieldValue.delete(), warnedCap: admin.firestore.FieldValue.delete() }, { merge: true });
    let n0 = notified.length;
    await deliver(dmEvent(PAULOS_IG, "cliente8", "mid.b1", "¿Tenés coca?"));
    let o = await processId(inId("mid.b1"));
    ok(o.status === "contestado", "debajo del tope contesta", o);
    ok(notified.length === n0 + 1 && /casi todo el mes/.test(notified[n0].title) && notified[n0].uid === UID, "al 80%: aviso al dueño", notified.slice(n0));
    await deliver(dmEvent(PAULOS_IG, "cliente8", "mid.b2", "¿Y pepsi?"));
    await new Promise((res) => setTimeout(res, 20));
    o = await processId(inId("mid.b2"));
    ok(notified.length === n0 + 1, "el aviso del 80% sale una sola vez", notified.slice(n0));

    await usageDoc.set({ costUsd: 4.99997 }, { merge: true });
    n0 = notified.length;
    await deliver(dmEvent(PAULOS_IG, "cliente9", "mid.b3", "¿Abren mañana?"));
    o = await processId(inId("mid.b3"));
    ok(o.status === "contestado" && notified.length === n0 + 1 && /llegó al tope/.test(notified[n0].title), "al llegar al tope: contesta esa y avisa", notified.slice(n0));

    const aiBefore = state.aiCalls.length;
    n0 = notified.length;
    await deliver(dmEvent(PAULOS_IG, "cliente10", "mid.b4", "Hola, ¿precio del fernet?"));
    o = await processId(inId("mid.b4"));
    const cb = await conv("cliente10");
    ok(o.status === "para el dueño" && o.why === "tope de gasto del mes", "sin cupo: la charla pasa al dueño", o);
    ok(state.aiCalls.length === aiBefore, "sin cupo no llama a la IA");
    ok(sentTo("cliente10").length === 1 && sentTo("cliente10")[0].body.message.text === cn.HANDOFF_NOTICE, "el cliente recibe el aviso fijo (sin IA)");
    ok(cb.needsHuman && /tope/.test(cb.needsHumanWhy) && cb.pausedUntil.toMillis() > Date.now(), "queda para atender y el bot en pausa", cb);
    ok(notified.length === n0 + 1 && notified[n0].convId === "ig_cliente10" && /contestá vos/.test(notified[n0].title), "aviso al celular del dueño por esa charla", notified.slice(n0));
    await deliver(dmEvent(PAULOS_IG, "cliente10", "mid.b5", "¿Hola?"));
    o = await processId(inId("mid.b5"));
    ok(o.status === "sin respuesta" && sentTo("cliente10").length === 1, "no repite el aviso en la misma charla", o);

    console.log("Tope por comercio y cuentas del panel");
    let e2 = await fails(() => budget.setCap(db, SID, 500, "admin@test"));
    ok(e2 && e2.status === 400, "el tope no puede ser cualquier cosa");
    let rc = await budget.setCap(db, SID, 10, "admin@test");
    ok(rc.cap === 10 && rc.custom, "Ventra le sube el tope", rc);
    let u = (await usageDoc.get()).data();
    ok(!u.warnedCap, "con más cupo se le vuelve a avisar cuando llegue", u);
    await deliver(dmEvent(PAULOS_IG, "cliente11", "mid.b6", "¿Tenés hielo?"));
    o = await processId(inId("mid.b6"));
    ok(o.status === "contestado", "con el tope nuevo vuelve a contestar", o);
    await db.collection("ventra_accounts").doc(UID).set({ extras: { conecta: { manual: null, billing: { paidUntil: admin.firestore.Timestamp.fromMillis(Date.now() + 20 * 864e5) } } } }, { merge: true });
    const rep = await budget.report(db, { dollar: 1500 });
    const pa = rep.stores.find((x) => x.storeId === SID);
    ok(pa && pa.paying && pa.income === Math.round(pa.price * 0.92) && pa.cost === Math.round(pa.spentUsd * 1500) && pa.profit === pa.income - pa.cost, "ganancia = lo que paga sin Mercado Pago menos la IA al dólar", pa);
    ok(pa.capUsd === 10 && pa.customCap && pa.worstProfit === pa.income - 15000 && pa.pct === 50, "muestra el tope y la ganancia si gasta todo", pa);
    ok(rep.totals.income >= pa.income && rep.month && rep.dollar === 1500, "totales del mes", rep.totals);
    rc = await budget.setCap(db, SID, null, "admin@test");
    ok(rc.cap === budget.DEFAULT_CAP_USD && !rc.custom && !((await cfgOf()).ai || {}).monthlyBudgetUsd, "vacío: vuelve al tope de Ventra", rc);
    await usageDoc.set({ costUsd: 0.01, warnedSoon: admin.firestore.FieldValue.delete(), warnedCap: admin.firestore.FieldValue.delete() }, { merge: true });
    await db.collection("ventra_accounts").doc(UID).set({ extras: { conecta: { manual: "on" } } }, { merge: true });
  }

  console.log("Token");
  await db.collection("ventra_conecta_private").doc(SID).set({ channels: { ig: { expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + 5 * 864e5) } } }, { merge: true });
  r = await cn.tick(db);
  ok(r.ig.kiosco_paulos.token === "renovado" && (await secretOf()).token === TOK("PAULOSNEW"), "renueva el token cuando faltan pocos días", r);
  ok((await cfgOf()).channels.ig.expiresAt.toMillis() > Date.now() + 50 * 864e5, "la config muestra el vencimiento nuevo (sin el token)");

  console.log("CRM del panel");
  r = await action({ action: "storeList" });
  ok(r.stores[0].pending >= 3 && r.stores[0].active7 >= 5 && r.stores[0].month.dmReplies >= 2, "la lista trae para atender, charlas y uso", r.stores[0]);
  r = await action({ action: "storeThreads", uid: UID });
  ok(r.threads[0].needsHuman && r.threads.some((x) => x.id === "ig_cliente1" && x.channel === "ig"), "charlas: primero las que esperan a una persona", r.threads.map((x) => [x.id, x.needsHuman]));
  r = await action({ action: "storeThread", uid: UID, id: "ig_cliente3" });
  ok(r.needsHuman && r.messages.length >= 2 && r.messages[0].by === "user" && r.windowEndsAt, "abre una charla", r);
  await action({ action: "storeReply", uid: UID, id: "ig_cliente3", text: "Dale, te los guardamos 👍" });
  c = await conv("cliente3");
  m = await msgs("cliente3");
  ok(!c.needsHuman && m[m.length - 1].by === "human" && m[m.length - 1].who === "admin@test" && sentTo("cliente3").length === 2, "contestar a mano: sale, queda atendida y se sabe quién", m);
  await deliver(echoEvent(PAULOS_IG, "cliente3", "mid.panel.echo", "Dale, te los guardamos 👍"));
  out = await processId(inId("mid.panel.echo"));
  ok(out.status === "bot-echo", "el eco de la respuesta del panel no se cuenta dos veces", out);
  await rootRef().collection("conversations").doc("ig_cliente5").set({ lastInboundAt: admin.firestore.Timestamp.fromMillis(Date.now() - 2 * 864e5) }, { merge: true });
  e = await fails(() => action({ action: "storeReply", uid: UID, id: "ig_cliente5", text: "hola" }));
  ok(e && e.status === 409, "más de 24 h: avisa que Instagram no deja", e && e.message);
  e = await fails(() => action({ action: "storeReply", uid: UID, id: "igc_c4", text: "hola" }));
  ok(e && e.status === 400, "un comentario no se contesta como chat");
  await action({ action: "storeThreadState", uid: UID, id: "ig_cliente5", toBot: true });
  c = await conv("cliente5");
  ok(!c.needsHuman && !c.pausedUntil, "devolver al bot");

  console.log("Registro de actividad");
  r = await action({ action: "storeActivity", uid: UID });
  const acts = r.activity.map((a) => a.action);
  ok(["conectó Instagram", "habilitó Conecta", "cambió lo que sabe la IA", "contestó", "devolvió la charla a la IA", "pasó a una persona", "contestó desde el celular"].every((x) => acts.includes(x)), "queda registrado quién hizo qué (personas, celular e IA)", acts);
  ok(r.activity.find((a) => a.action === "contestó").by === "admin@test", "con el nombre de quien contestó");

  console.log("Desconectar");
  await action({ action: "storeDisconnect", uid: UID });
  cfg = await cfgOf();
  ok(!(await secretOf()).token && !cfg.channels.ig.connected && !(await db.collection("ventra_conecta_accounts").doc("ig_" + PAULOS_IG).get()).exists, "borra el token y la cuenta", cfg.channels.ig);
  await deliver(dmEvent(PAULOS_IG, "cliente1", "mid.9", "hola"));
  ok((await db.collection("ventra_ig_inbox").doc(ventraId("mid.9")).get()).exists, "desconectado: el webhook ya no lo manda a Conecta");

  console.log(`\n${passed} bien, ${failed} mal`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
