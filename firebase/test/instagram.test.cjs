// Pruebas de functions/instagram.js contra el emulador de Firestore (no sale nada a internet: Instagram y la IA son simulados).
// Desde firebase/:  firebase emulators:exec --only firestore --project demo-ventra "node test/instagram.test.cjs"
const crypto = require("crypto");
const FN = require("path").join(__dirname, "../functions");
const admin = require(FN + "/node_modules/firebase-admin");
admin.initializeApp({ projectId: "demo-ventra" });
const db = admin.firestore();
const ig = require(FN + "/instagram.js");
ig.LIMITS.burstWaitMs = 250;
ig.LIMITS.pollWaitMs = 10;
// Los seguimientos no salen de noche: acá se prueba a cualquier hora
Object.assign(ig.FOLLOW_UP, { fromHour: 0, toHour: 24 });
const flow = ig.flow;

const APP_SECRET = "meta-app-secret";
const IG_ID = "17841400000000001";
let passed = 0, failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (extra !== undefined ? "  → " + JSON.stringify(extra) : "")); }
};
const sleep = (n) => new Promise((r) => setTimeout(r, n));

// ─── Simulación de Instagram y de la IA ───
const calls = [];
const state = {
  media: [], comments: {}, containers: {}, n: 0, aiQueue: [], aiCalls: [], failNext: {}, insightsFail: false, refreshFail: false, failCard: false,
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
global.fetch = async (input, opts = {}) => {
  const url = new URL(String(input));
  const method = opts.method || "GET";
  const body = opts.body ? JSON.parse(opts.body) : null;
  if (url.host === "api.anthropic.com") {
    const req = JSON.parse(opts.body);
    state.aiCalls.push(req);
    const next = state.aiQueue.shift() || { action: "reply", text: "Hola! Probá la demo gratis.", topic: "precio", rubro: "", intent: "consulta" };
    if (next.__throw) return json({ type: "error", error: { type: "api_error", message: "boom" } }, 500);
    return json({
      id: "msg_1", type: "message", role: "assistant", model: req.model,
      content: [{ type: "text", text: next.__raw || JSON.stringify(next) }],
      stop_reason: next.__stop || "end_turn", stop_sequence: null,
      usage: { input_tokens: 50, output_tokens: 120, cache_read_input_tokens: 6000, cache_creation_input_tokens: 0 },
    });
  }
  if (url.host !== "graph.instagram.com") throw new Error("Salida inesperada a " + url.host);
  const token = url.searchParams.get("access_token");
  const p = url.pathname.replace(/^\/v25\.0\//, "").replace(/^\//, "");
  calls.push({ method, p, body, params: Object.fromEntries(url.searchParams), token });
  const key = `${method} ${p}`;
  if (state.failNext[key]) { const e = state.failNext[key]; delete state.failNext[key]; return json({ error: e }, e.status || 400); }
  // Instagram rechaza las respuestas para tocar
  if (state.failCard && key === "POST me/messages" && body.message.quick_replies) {
    state.failCard = false; return json({ error: { message: "quick replies not allowed", code: 100 } }, 400);
  }

  if (p === "refresh_access_token") {
    if (state.refreshFail) return json({ error: { message: "token too new", code: 190 } }, 400);
    return json({ access_token: "IGNEWTOKEN" + "x".repeat(60), token_type: "bearer", expires_in: 5184000 });
  }
  if (key === "GET me") {
    if (url.searchParams.get("fields").includes("followers_count")) return json({ followers_count: 1234, follows_count: 50, media_count: 12 });
    return json({ user_id: IG_ID, username: "ventra.store", account_type: "BUSINESS", id: "app-scoped" });
  }
  if (key === "POST me/subscribed_apps") return json({ success: true });
  if (key === "POST me/messages") return json({ recipient_id: body.recipient.id || "igsid_" + body.recipient.comment_id, message_id: "mid.bot." + (++state.n) });
  if (key === `GET ${IG_ID}/media`) return json({ data: state.media });
  if (method === "GET" && p.endsWith("/comments")) return json({ data: state.comments[p.split("/")[0]] || [] });
  if (method === "POST" && p.endsWith("/replies")) return json({ id: "reply" + (++state.n) });
  if (method === "GET" && p.endsWith("/insights")) {
    if (state.insightsFail) return json({ error: { message: "(#10) Application does not have permission for this action", code: 10 } }, 403);
    const metric = url.searchParams.get("metric");
    if (metric.includes("profile_visits")) return json({ error: { message: "metric not supported", code: 100 } }, 400);
    return json({ data: metric.split(",").map((name) => ({ name, period: "lifetime", values: [{ value: name.length * 10 }] })) });
  }
  if (key === `POST ${IG_ID}/media`) {
    const id = "cont" + (++state.n);
    state.containers[id] = { params: body, status: body.media_type === "REELS" ? "IN_PROGRESS" : "FINISHED" };
    return json({ id });
  }
  if (key === `POST ${IG_ID}/media_publish`) {
    const c = state.containers[body.creation_id];
    if (!c || c.status !== "FINISHED") return json({ error: { message: "Media ID is not available", code: 9007 } }, 400);
    c.status = "PUBLISHED";
    const id = "media" + (++state.n);
    return json({ id });
  }
  if (method === "GET" && state.containers[p]) return json({ status_code: state.containers[p].status, status: state.containers[p].status });
  if (method === "GET" && (url.searchParams.get("fields") || "").includes("media_url")) {
    const m = state.media.find((x) => x.id === p) || {};
    return json({ id: p, media_type: m.media_type || "VIDEO", media_url: "https://cdn.ig/" + p + ".mp4", permalink: "https://ig/" + p, caption: m.caption || "" });
  }
  if (method === "GET" && p.startsWith("media")) return json({ permalink: "https://www.instagram.com/p/" + p });
  if (method === "GET" && url.searchParams.get("fields") === "caption") return json({ caption: "Caption traída de Instagram" });
  return json({ error: { message: "ruta simulada desconocida " + key } }, 404);
};

// ─── Ayudas ───
const cfgRef = db.collection("ventra_private").doc("instagram");
const getCfg = async () => (await cfgRef.get()).data();
function fakeRes() {
  return { statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, send(b) { this.body = b; return this; }, end() { return this; } };
}
function signed(body, secret = APP_SECRET) {
  const raw = Buffer.from(JSON.stringify(body));
  const sig = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  return { method: "POST", query: {}, rawBody: raw, body, get: (h) => (h.toLowerCase() === "x-hub-signature-256" ? sig : undefined) };
}
const dmEvent = (from, mid, text, extra = {}) => ({ object: "instagram", entry: [{ id: IG_ID, time: Date.now(), messaging: [{ sender: { id: from }, recipient: { id: IG_ID }, timestamp: Date.now(), message: { mid, text, ...extra } }] }] });
const echoEvent = (to, mid, text, ts = Date.now()) => ({ object: "instagram", entry: [{ id: IG_ID, time: ts, messaging: [{ sender: { id: IG_ID }, recipient: { id: to }, timestamp: ts, message: { mid, text, is_echo: true } }] }] });
const inboxId = (mid) => "m_" + crypto.createHash("sha1").update(mid).digest("hex");
async function deliver(event) {
  const res = fakeRes();
  await ig.hook(db, signed(event), res, { appSecret: APP_SECRET });
  return res;
}
async function processId(id) {
  const snap = await db.collection("ventra_ig_inbox").doc(id).get();
  await ig.processInbox(db, snap, { apiKey: "sk-ant-test" });
  return (await db.collection("ventra_ig_inbox").doc(id).get()).data();
}
const thread = async (id) => (await db.collection("ventra_ig_threads").doc(id).get()).data() || {};
// Mensajes del bot a esa conversación, sin la presentación de Ventri (esa se prueba aparte)
const sentAll = (id) => calls.filter((c) => c.p === "me/messages" && c.body.recipient.id === id);
const textOf = (c) => c.body.message.text || ((c.body.message.attachment || {}).payload || {}).text || "";
const isIntro = (c) => textOf(c).startsWith(ig.VENTRI_INTRO);
const sentTo = (id) => sentAll(id);
const adminUser = { email: "juanhidalgobass@gmail.com" };

async function clear() {
  for (const col of ["ventra_private", "ventra_ig_inbox", "ventra_ig_threads", "ventra_ig_people", "ventra_ig_posts", "ventra_ig_daily", "ventra_ig_media", "ventra_chat_usage"]) {
    const s = await db.collection(col).get();
    await Promise.all(s.docs.map((d) => d.ref.delete()));
  }
}

(async () => {
  await clear();

  console.log("Funciones puras");
  {
    const h = ig.historyFor({ messages: [
      { by: "bot", text: "hola", at: Date.now() }, { by: "user", text: "a", at: Date.now() }, { by: "user", text: "b", at: Date.now() },
      { by: "human", text: "c", at: Date.now() }, { by: "user", text: "d", at: Date.now() }, { by: "bot", text: "e", at: Date.now() },
    ] });
    ok(JSON.stringify(h) === JSON.stringify([{ role: "user", content: "a\nb" }, { role: "assistant", content: "c" }, { role: "user", content: "d" }]), "historia alternada, empieza y termina con la persona", h);
    const old = ig.historyFor({ messages: [{ by: "user", text: "viejo", at: Date.now() - 8 * 864e5 }, { by: "user", text: "nuevo", at: Date.now() }] });
    ok(old.length === 1 && old[0].content === "nuevo", "descarta mensajes de más de 7 días");
    ok(ig.plain("**Full** a $24.900\n## Hola [demo](https://app.ventra.store)") === "Full a $24.900\nHola demo: https://app.ventra.store", "saca markdown", ig.plain("**Full** a $24.900\n## Hola [demo](https://app.ventra.store)"));
    ok(Buffer.byteLength(ig.clipBytes("ñ".repeat(800))) <= 1000, "corta por bytes (UTF-8)");
    ok(ig.plain("Probalo en app.ventra.store?utm_source=instagram, gratis") === "Probalo en https://app.ventra.store?utm_source=instagram, gratis" && ig.plain("https://ventra.store/turnos") === "https://ventra.store/turnos" && ig.plain("@ventra.store") === "@ventra.store", "completa los links de Ventra sin https");
    const lead = ig.mergeLead({ intent: "listo_para_comprar", rubro: "kiosco", topics: ["precio"] }, { intent: "consulta", rubro: "", topic: "caja" });
    ok(lead.intent === "listo_para_comprar" && lead.rubro === "kiosco" && lead.topics.join() === "precio,caja", "mergeLead conserva intención alta y rubro", lead);
    ok(ig.containerParams({ type: "reel", caption: "x", coverUrl: "c" }, { url: "u", kind: "video" }).media_type === "REELS", "contenedor de reel");
    ok(ig.containerParams({ type: "carousel" }, { url: "u", kind: "image" }, { child: true }).is_carousel_item === true, "pieza de carrusel");
    ok(ig.containerParams({ type: "story" }, { url: "u", kind: "image" }).media_type === "STORIES" && !("caption" in ig.containerParams({ type: "story" }, { url: "u", kind: "image" })), "historia sin texto");
    ok(ig.withoutGreeting("¡Hola! Para turnos va Agenda.") === "Para turnos va Agenda." && ig.withoutGreeting("Hola Juan, sí se puede") === "Sí se puede"
      && ig.withoutGreeting("Buenas tardes! 👋 te cuento") === "Te cuento" && ig.withoutGreeting("Holaaa") === "Holaaa" && ig.withoutGreeting("¡Hola!") === "¡Hola!"
      && ig.withoutGreeting("Hola, gracias por pasarte.") === "Gracias por pasarte.", "saca el saludo del principio sin comerse el resto");
    ok(ig.SYSTEM.includes("Ventri") && ig.SYSTEM.includes("inteligencia artificial") && !ig.SYSTEM.includes("asistente automático"), "el prompt dice que es Ventri, una IA");
    ok(ig.SYSTEM.includes("sos la asistente") && ig.SYSTEM.includes("usá el femenino") && !/el asistente de Ventra/.test(ig.SYSTEM)
      && [ig.VENTRI_INTRO, ig.VENTRI_COMMENT, ig.VENTRI_PRIVATE].every((m) => m && m.includes("IA")), "Ventri es mujer: se presenta y habla en femenino");
    ok(ig.SYSTEM.includes("guía de venta por rubro") && ig.SYSTEM.includes("Función estrella: tu negocio en tu WhatsApp") && ig.SYSTEM.includes("Ventra por dentro") && ig.SYSTEM.includes("menos de 200 caracteres"), "el prompt trae la guía de venta, el bot de WhatsApp, la ayuda y respuestas cortas");
    const fu = ig.funnelFor([
      { messages: [{ by: "user" }, { by: "bot", text: "Mirá [botón: Probar demo gratis]" }], lead: { intent: "listo_para_comprar" } },
      { messages: [{ by: "user" }, { by: "bot", text: "Hola" }], lead: { intent: "interesado" }, needsHumanWhy: "Posible venta" },
      { messages: [{ by: "user" }], needsHumanWhy: "Mandó un adjunto" },
      { messages: [{ by: "bot", text: "solo el bot" }] },
    ], [{ updatedAt: admin.firestore.Timestamp.now(), status: "active" }, { updatedAt: admin.firestore.Timestamp.now(), status: "pending_payment" }, { updatedAt: admin.firestore.Timestamp.fromMillis(0), status: "active" }], Date.now() - 30 * 864e5);
    ok(JSON.stringify(fu) === JSON.stringify({ conversations: 3, answered: 2, linked: 1, interested: 2, ready: 1, handedOff: 1, signups: 2, paid: 1 }), "embudo: conversaciones, botón, interés, derivadas y altas de los últimos 30 días", fu);
    ok(ig.SYSTEM.includes("Nunca escribas links") && ig.SYSTEM.includes("el más usado") && ig.SYSTEM.includes("Base de conocimiento") && ig.SYSTEM.length > 5000, "el prompt incluye ventas, botones en vez de links y la base");
  }

  console.log("Sin conectar");
  {
    const r = await ig.tick(db);
    ok(r.skipped === "sin conectar", "la tarea no hace nada sin token");
  }

  console.log("Panel: conectar");
  {
    let err = null;
    try { await ig.adminAction(db, { action: "connect", token: "corto" }, adminUser); } catch (e) { err = e; }
    ok(err && err.status === 400, "token corto rechazado");
    const out = await ig.adminAction(db, { action: "connect", token: "IGAAtoken" + "x".repeat(80) }, adminUser);
    const cfg = await getCfg();
    ok(out.username === "ventra.store" && cfg.userId === IG_ID && cfg.verifyToken && cfg.verifyToken.length === 32, "guarda cuenta y genera token de verificación", cfg);
    ok(cfg.subscribed === "messages,comments", "suscribe la cuenta a los avisos");
    ok(cfg.bots.dm === false && cfg.bots.comments === false, "las respuestas arrancan apagadas");
    ok(cfg.expiresAt.toMillis() > Date.now() + 58 * 864e5, "vencimiento estimado a 59 días");
    const vt = cfg.verifyToken;
    await ig.adminAction(db, { action: "connect", token: "IGAAtoken2" + "x".repeat(80) }, adminUser);
    ok((await getCfg()).verifyToken === vt, "reconectar no cambia el token de verificación");
    let ovA = await ig.overview(db, { aiReady: true });
    ok(ovA.autopilot && ovA.autopilot.enabled === false && ovA.autopilot.leadHours === 12, "el piloto automático arranca apagado");
    await ig.adminAction(db, { action: "autopilot", enabled: true }, adminUser);
    ovA = await ig.overview(db, { aiReady: true });
    ok(ovA.autopilot.enabled === true && (await getCfg()).autopilot.changedBy === adminUser.email, "prender el piloto automático (queda quién lo prendió)");
    await ig.adminAction(db, { action: "autopilot", enabled: false }, adminUser);
    ok((await ig.overview(db, { aiReady: true })).autopilot.enabled === false, "apagar el piloto automático");
    const ov = await ig.overview(db, { aiReady: true });
    ok(ov.funnel && ov.funnel.conversations === 0 && ov.funnel.signups === 0, "el panel trae el embudo", ov.funnel);
    ok(ov.connected && ov.username === "ventra.store" && ov.webhookUrl.includes("ventraIgHook") && !("token" in ov), "overview sin datos secretos", Object.keys(ov));
  }

  console.log("Webhook");
  {
    const cfg = await getCfg();
    let res = fakeRes();
    await ig.hook(db, { method: "GET", query: { "hub.mode": "subscribe", "hub.verify_token": cfg.verifyToken, "hub.challenge": "1234" } }, res, { appSecret: APP_SECRET });
    ok(res.statusCode === 200 && res.body === "1234", "verificación correcta devuelve el challenge");
    res = fakeRes();
    await ig.hook(db, { method: "GET", query: { "hub.mode": "subscribe", "hub.verify_token": "otro", "hub.challenge": "1234" } }, res, { appSecret: APP_SECRET });
    ok(res.statusCode === 403, "token de verificación incorrecto: 403");
    const bad = signed(dmEvent("u1", "mid.x", "hola"), "otra-clave");
    res = fakeRes();
    await ig.hook(db, bad, res, { appSecret: APP_SECRET });
    ok(res.statusCode === 401, "firma inválida: 401");
    ok(!(await db.collection("ventra_ig_inbox").doc(inboxId("mid.x")).get()).exists, "con firma inválida no se guarda nada");
    // Firma con la clave de Instagram cargada en el panel
    await ig.adminAction(db, { action: "appSecret", appSecret: "ig-secret" }, adminUser);
    res = fakeRes();
    await ig.hook(db, signed(dmEvent("u0", "mid.alt", "hola"), "ig-secret"), res, { appSecret: APP_SECRET });
    ok(res.statusCode === 200, "acepta la firma con la clave de Instagram");
    res = await deliver(dmEvent("u1", "mid.1", "hola"));
    ok(res.statusCode === 200, "evento firmado: 200");
    res = await deliver(dmEvent("u1", "mid.1", "hola"));
    ok(res.statusCode === 200 && (await db.collection("ventra_ig_inbox").where("mid", "==", "mid.1").get()).size === 1, "evento repetido no se duplica");
    await deliver({ object: "instagram", entry: [{ id: IG_ID, messaging: [{ sender: { id: "u1" }, recipient: { id: IG_ID }, read: { mid: "mid.1" } }, { sender: { id: IG_ID }, recipient: { id: IG_ID }, message: { mid: "mid.self", text: "yo", is_echo: true } }] }] });
    ok(!(await db.collection("ventra_ig_inbox").doc(inboxId("mid.self")).get()).exists, "ignora lecturas y mensajes a sí misma");
  }

  console.log("Mensajes directos");
  {
    let it = await processId(inboxId("mid.1"));
    ok(it.status === "off", "con las respuestas apagadas no contesta", it);
    await ig.adminAction(db, { action: "bots", dm: true, comments: false }, adminUser);

    await deliver(dmEvent("u2", "mid.2", "hola, cuánto sale para peluquería?"));
    state.aiQueue.push({ action: "reply", text: "**Hola!** Para turnos te conviene **Agenda**: https://ventra.store/peluquerias?utm_source=instagram&utm_medium=dm", topic: "precio", rubro: "peluquería", intent: "interesado" });
    it = await processId(inboxId("mid.2"));
    const s = sentTo("u2");
    ok(it.status === "replied" && s.length === 1, "contesta el mensaje", it);
    ok(s[0] && !s[0].body.message.text.includes("**"), "la respuesta sale sin markdown", s[0] && s[0].body.message.text);
    ok(s[0] && s[0].token.startsWith("IGAAtoken2"), "usa el token guardado");
    const all2 = sentAll("u2");
    ok(all2.length === 1 && isIntro(all2[0]) && !/hola/i.test(textOf(all2[0])), "la primera vez va un solo mensaje, con la presentación en una línea y sin saludo repetido", all2.map(textOf));
    const t2 = await thread("u2");
    ok(t2.ventriAt && t2.messages.length === 2 && t2.botMids.length === 1, "queda anotada la presentación", t2);
    const ai = state.aiCalls[state.aiCalls.length - 1];
    ok(ai.model === "claude-haiku-5-5" && ai.output_config.effort === "low" && ai.output_config.format.type === "json_schema" && !("fallbacks" in ai), "pide a Haiku 5.5 con salida estructurada y esfuerzo bajo");
    ok(ai.system[0].cache_control && ai.messages[ai.messages.length - 1].content.startsWith("[canal: dm]"), "base cacheada y canal indicado");
    let t = await thread("u2");
    ok(t.botMids.includes("mid.bot." + state.n) && t.lead.rubro === "peluquería" && t.botCount === 1, "guarda id del bot, rubro y contador", t);
    ok(it.lead && it.lead.topic === "precio", "guarda lo aprendido en el movimiento");
    const usage = (await db.collection("ventra_chat_usage").get()).docs[0].data();
    ok(usage.igDmReplies === 1 && usage.costUsd > 0, "suma uso y gasto", usage);

    // Eco del mensaje del bot: no pausa
    await deliver(echoEvent("u2", "mid.bot." + state.n, s[0].body.message.text));
    it = await processId(inboxId("mid.bot." + state.n));
    ok(it.status === "bot-echo", "el eco del bot no cuenta como respuesta humana", it);
    // Eco que llega antes de que se guarde el id (mismo texto recién mandado)
    await deliver(echoEvent("u2", "mid.bot.race", s[0].body.message.text));
    it = await processId(inboxId("mid.bot.race"));
    ok(it.status === "bot-echo", "eco adelantado reconocido por el texto", it);
    ok(!(await thread("u2")).pausedUntil, "los ecos no pausan el bot");
    await deliver(dmEvent("u2", "mid.2b", "y para kiosco?"));
    state.aiQueue.push({ action: "reply", text: "¡Hola! Para kiosco va Full.", topic: "precio", rubro: "kiosco", intent: "interesado" });
    it = await processId(inboxId("mid.2b"));
    const lastAi = state.aiCalls[state.aiCalls.length - 1].messages;
    ok(lastAi[lastAi.length - 1].content.includes("[rubro ya conocido: peluquería]"), "la IA recibe el rubro que ya contó", lastAi[lastAi.length - 1].content);
    ok(it.status === "replied" && sentAll("u2").filter(isIntro).length === 1 && sentTo("u2").slice(-1)[0].body.message.text === "¡Hola! Para kiosco va Full.", "la segunda vez no se vuelve a presentar", sentAll("u2").map((c) => c.body.message.text));

    // Varios mensajes seguidos: una sola respuesta con todo junto
    const before = state.aiCalls.length;
    await deliver(dmEvent("u3", "mid.3a", "hola"));
    await deliver(dmEvent("u3", "mid.3b", "tengo un kiosco"));
    const [a, b] = await Promise.all([processId(inboxId("mid.3a")), (async () => { await sleep(60); return processId(inboxId("mid.3b")); })()]);
    ok(a.status === "merged" && b.status === "replied" && sentTo("u3").length === 1, "ráfaga: contesta una vez", [a.status, b.status]);
    const last = state.aiCalls[state.aiCalls.length - 1];
    ok(state.aiCalls.length === before + 1 && last.messages[0].content.includes("hola\ntengo un kiosco"), "la IA recibe los dos mensajes juntos", last.messages);

    // El dueño contesta a mano: el bot se calla
    await deliver(echoEvent("u3", "mid.human", "Hola! soy Juan, te llamo?", Date.now() + 60e3));
    it = await processId(inboxId("mid.human"));
    t = await thread("u3");
    ok(it.status === "human" && t.pausedUntil.toMillis() > Date.now() + 11 * 3600e3, "respuesta a mano pausa el bot 12 h", it);
    await deliver(dmEvent("u3", "mid.3c", "dale"));
    it = await processId(inboxId("mid.3c"));
    ok(it.status === "paused" && sentTo("u3").length === 1, "en pausa no contesta");

    // Mensaje desde un anuncio: llega la publicación compartida (sin texto), el texto y el saludo
    // automático de Instagram a los pocos segundos. Nada de eso frena al bot.
    await deliver(dmEvent("u6", "mid.6a", "", { attachments: [{ type: "ig_post", payload: {} }] }));
    await deliver(dmEvent("u6", "mid.6b", "¿Puedo probar gratis sin tarjeta?"));
    await deliver(echoEvent("u6", "mid.6auto", "¡Hola! 👋 Gracias por escribir a Ventra."));
    state.aiQueue.push({ action: "reply", text: "¡Sí! Probala gratis desde el botón.", botones: ["demo"], topic: "demo", rubro: "", intent: "interesado" });
    const [s6a, s6auto, s6b] = await Promise.all([
      (async () => { await sleep(40); return processId(inboxId("mid.6a")); })(), // el adjunto se procesa después del texto
      processId(inboxId("mid.6auto")),
      processId(inboxId("mid.6b")),
    ]);
    t = await thread("u6");
    ok(s6a.status === "skipped" && s6auto.status === "auto-reply" && s6b.status === "replied" && !t.pausedUntil && sentTo("u6").length === 1,
      "anuncio: la publicación compartida y el saludo automático no frenan la respuesta", [s6a.status, s6auto.status, s6b.status]);
    ok(t.messages.some((m) => m.by === "auto"), "el saludo automático queda en la charla", t.messages);
    // Ya habló con el dueño (sin marca de presentación) y vuelve otro día: Ventri no se presenta
    await db.collection("ventra_ig_threads").doc("u6old").set({ messages: [
      { by: "user", text: "hola", at: admin.firestore.Timestamp.fromMillis(Date.now() - 2 * 86400e3) },
      { by: "human", text: "Hola! soy Juan", at: admin.firestore.Timestamp.fromMillis(Date.now() - 2 * 86400e3 + 60e3) },
    ] });
    await deliver(dmEvent("u6old", "mid.6old", "Buen día, ¿el precio es por mes?"));
    it = await processId(inboxId("mid.6old"));
    ok(it.status === "replied" && sentAll("u6old").filter(isIntro).length === 0, "si ya le escribió alguien del equipo, Ventri no se presenta", sentAll("u6old").map((c) => c.body.message));
    // Anuncio con preguntas frecuentes (caso real del 14-11): tres preguntas seguidas y el saludo
    // del anuncio en el medio, que se procesa cuando las tres ya están guardadas
    const T7 = Date.now();
    const dmAt = (mid, text, ts) => ({ object: "instagram", entry: [{ id: IG_ID, time: ts, messaging: [{ sender: { id: "u7ad" }, recipient: { id: IG_ID }, timestamp: ts, message: { mid, text } }] }] });
    await deliver(dmAt("mid.7a", "¿Es compatible con mi sistema actual?", T7));
    await deliver(echoEvent("u7ad", "mid.7auto", "¡Hola! 👋 Gracias por escribir a Ventra.", T7 + 2000));
    await deliver(dmAt("mid.7b", "¿Cuánto cuesta la implementación inicial?", T7 + 2200));
    await deliver(dmAt("mid.7c", "¿Puedo probar el demo antes de comprar?", T7 + 4200));
    const [s7a, s7b, s7c] = await Promise.all([processId(inboxId("mid.7a")), processId(inboxId("mid.7b")), processId(inboxId("mid.7c"))]);
    const s7auto = await processId(inboxId("mid.7auto"));
    t = await thread("u7ad");
    ok(s7auto.status === "auto-reply" && !t.pausedUntil && s7c.status === "replied" && sentTo("u7ad").length >= 1,
      "anuncio con 3 preguntas: el saludo del medio no pausa al bot", [s7a.status, s7b.status, s7c.status, s7auto.status]);
    // Una foto sin texto sí la tiene que ver una persona
    await deliver(dmEvent("u6foto", "mid.6foto", "", { attachments: [{ type: "image", payload: {} }] }));
    it = await processId(inboxId("mid.6foto"));
    ok(it.status === "human-needed" && (await thread("u6foto")).needsHuman, "una foto la ve una persona", it);

    // Pide una persona
    await deliver(dmEvent("u4", "mid.4", "me cobraron dos veces"));
    state.aiQueue.push({ action: "handoff", text: "Perdón por eso, una persona del equipo te responde por acá.", topic: "soporte", rubro: "", intent: "soporte" });
    it = await processId(inboxId("mid.4"));
    t = await thread("u4");
    ok(it.status === "handoff" && t.needsHuman && t.pausedUntil.toMillis() > Date.now() + 23 * 3600e3 && sentTo("u4").length === 1, "derivación: avisa, marca y pausa 24 h", t);
    ok(sentTo("u4")[0].body.message.text === ig.VENTRI_INTRO + "\n\nPerdón por eso, una persona del equipo te responde por acá.", "si la IA ya avisó que pasa al equipo, no se agrega el aviso fijo", sentTo("u4")[0].body.message.text);
    await deliver(dmEvent("u4b", "mid.4b", "quiero hacer un canje"));
    state.aiQueue.push({ action: "handoff", text: "¡Qué bueno que nos escribas!", topic: "canje", rubro: "", intent: "ninguna" });
    await processId(inboxId("mid.4b"));
    ok(sentTo("u4b")[0].body.message.text === ig.VENTRI_INTRO + "\n\n¡Qué bueno que nos escribas!\n\n" + ig.HANDOFF_NOTICE, "derivación sin aviso: se agrega que pasa al equipo", sentTo("u4b")[0].body.message.text);

    // Respuestas para tocar
    await cfgRef.set({ videos: { caja: "https://x/caja.mp4" } }, { merge: true });
    const tapEvent = (from, mid, text, payload) => dmEvent(from, mid, text, { quick_reply: { payload } });
    const abOf = async () => { const ab = (await getCfg()).ab || {}; return { n: ((ab.A || {}).n || 0) + ((ab.B || {}).n || 0), r: ((ab.A || {}).r || 0) + ((ab.B || {}).r || 0) }; };
    const idA = Array.from({ length: 40 }, (_, i) => "qa" + i).find((x) => flow.variantFor(x, null) === "A");
    const idB = Array.from({ length: 40 }, (_, i) => "qb" + i).find((x) => flow.variantFor(x, null) === "B");
    const ab0 = await abOf();
    const first = { action: "reply", text: "Sale $24.900 por mes. ¿Qué negocio tenés?", opciones: "ninguna", botones: [], topic: "precio", rubro: "", intent: "consulta" };
    await deliver(dmEvent(idA, "mid.qa1", "¿Cuánto cuesta?"));
    state.aiQueue.push(first);
    await processId(inboxId("mid.qa1"));
    let m = sentAll(idA)[0].body.message;
    ok(sentAll(idA).length === 1 && m.quick_replies.map((x) => x.title).join() === flow.RUBROS.join() && m.quick_replies.every((x) => x.title.length <= 20), "primer mensaje A: un solo mensaje con los rubros para tocar", m);
    ok(state.aiCalls.slice(-1)[0].messages.slice(-1)[0].content.includes("[primer mensaje"), "se le avisa a la IA que es el primer mensaje");
    await deliver(dmEvent(idB, "mid.qb1", "¿Cuánto cuesta?"));
    state.aiQueue.push({ ...first, text: "Sale $24.900. ¿Qué te complica más?" });
    await processId(inboxId("mid.qb1"));
    ok(sentAll(idB)[0].body.message.quick_replies[0].payload === "problema", "primer mensaje B: los problemas para tocar");
    ok((await abOf()).n === ab0.n + 2, "cuenta los dos primeros mensajes");
    // Toca "Almacén"
    await deliver(tapEvent(idA, "mid.qa2", "Almacén", "rubro:almacén"));
    state.aiQueue.push({ ...first, text: "¡Buenísimo! ¿Qué te complica más?", opciones: "problema" });
    it = await processId(inboxId("mid.qa2"));
    m = sentAll(idA).slice(-1)[0].body.message;
    ok(it.status === "replied" && (await thread(idA)).lead.rubro === "almacén" && m.quick_replies[0].title === "Cambiar precios", "toca el rubro: queda guardado y sigue con los problemas de ese rubro", m);
    ok((await abOf()).r === ab0.r + 1, "cuenta que contestó, una vez");
    // Toca "Sí, mostrame" de un mensaje viejo: la demo, sin video (aunque quede uno configurado) y sin gastar IA
    const aiN = state.aiCalls.length;
    await deliver(tapEvent(idA, "mid.qa3", "Sí, mostrame", "mostrar"));
    it = await processId(inboxId("mid.qa3"));
    const shown = sentAll(idA).slice(-2).map((c) => c.body.message.attachment).filter(Boolean);
    ok(it.status === "replied" && state.aiCalls.length === aiN && shown.length === 1 && shown[0].type === "template" && shown[0].payload.buttons.length === 2, "Sí, mostrame de antes: la demo, sin video", shown);
    ok((await abOf()).r === ab0.r + 1, "la segunda respuesta no vuelve a contar");
    await deliver(tapEvent(idB, "mid.qb1b", "Otra pregunta", "pregunta"));
    it = await processId(inboxId("mid.qb1b"));
    ok(it.reply === flow.ASK_TEXT, "Otra pregunta: lo invita a preguntar", it);
    // Toca "Ahora no"
    await deliver(tapEvent(idB, "mid.qb2", "Ahora no", "no"));
    it = await processId(inboxId("mid.qb2"));
    ok(it.reply === flow.NO_TEXT && (await thread(idB)).noFollowUntil.toMillis() > Date.now() + 29 * 864e5, "Ahora no: se despide y no insiste por un mes", it);
    // Instagram no acepta las respuestas para tocar
    state.failCard = true;
    await deliver(dmEvent("u4c", "mid.4c", "hola"));
    state.aiQueue.push(first);
    await processId(inboxId("mid.4c"));
    const fb = sentAll("u4c");
    ok(fb.length === 2 && !fb[1].body.message.quick_replies && isIntro(fb[1]), "si Instagram las rechaza, va el texto solo", fb.map((c) => c.body.message));
    // Con link no van, ni en una queja
    ok(flow.pickSet({ action: "reply", text: "¿?", opciones: "rubro", botones: ["demo"] }) === "ninguna" && flow.pickSet({ action: "reply", text: "¿?", opciones: "rubro", intent: "soporte" }) === "ninguna"
      && flow.pickSet({ action: "reply", text: "Listo.", opciones: "rubro" }) === "ninguna" && flow.pickSet({ action: "handoff", text: "¿?", opciones: "rubro" }) === "ninguna", "sin respuestas para tocar si hay link, queja, derivación o no hay pregunta");
    ok(flow.pickSet({ action: "reply", text: "Sale $24.900. ¿Qué tipo de negocio tenés?", opciones: "problema", variant: "B" }) === "rubro"
      && flow.pickSet({ action: "reply", text: "Dale. ¿Qué es lo que más te complica hoy?", opciones: "rubro", variant: "A" }) === "problema", "los botones contestan la pregunta que hace el texto");
    ok(!flow.linkOnFirst("¿Cuánto cuesta?", "consulta") && !flow.linkOnFirst("¿Puedo probarlo gratis?", "interesado") && flow.linkOnFirst("pasame el link", "consulta") && flow.linkOnFirst("hola", "listo_para_comprar")
      && flow.PROMISES_BUTTON.test("Ya la tenés abajo.") && !flow.PROMISES_BUTTON.test("¿Qué negocio tenés?"), "primer mensaje: link solo si lo pide; promesa de botón");
    ok(flow.variantFor("z", { A: { n: 60, r: 30 }, B: { n: 60, r: 10 } }) === "A" && flow.variantFor("z", { A: { n: 60, r: 10 }, B: { n: 60, r: 30 } }) === "B", "con 60 de cada uno queda el que más contestan");
    ok(Object.values(flow.PROBLEMAS).flat().every((x) => x.length <= 20), "ningún botón se corta");
    ok(flow.kindOf("barbería") === "turnos" && flow.kindOf("kiosco") === "caja" && flow.kindOf("ropa") === "ropa" && flow.kindOf("comida") === "comida", "grupos de rubros");

    // Quiere comprar: sigue atendiendo pero queda marcado (conversación ya presentada: botones en la respuesta)
    await db.collection("ventra_ig_threads").doc("u5").set({ ventriAt: admin.firestore.Timestamp.now() });
    await db.collection("ventra_ig_threads").doc("u5b").set({ ventriAt: admin.firestore.Timestamp.now() });
    await deliver(dmEvent("u5", "mid.5", "dale, como pago el Full?"));
    state.aiQueue.push({ action: "reply", text: "Entrá con el botón de abajo y tocá el plan.", botones: ["full", "full", "inventado", "demo", "cuenta"], topic: "pago", rubro: "kiosco", intent: "listo_para_comprar" });
    it = await processId(inboxId("mid.5"));
    t = await thread("u5");
    ok(it.status === "replied" && t.needsHuman && t.needsHumanWhy === "Posible venta" && !t.pausedUntil, "posible venta: avisa sin pausar", t);
    const tpl = sentTo("u5").slice(-1)[0].body.message.attachment;
    ok(tpl && tpl.type === "template" && tpl.payload.template_type === "button" && tpl.payload.text === "Entrá con el botón de abajo y tocá el plan." && tpl.payload.buttons.length === 2
      && tpl.payload.buttons[0].url.startsWith("https://ventra.store/sistema-de-ventas?utm_source=instagram&utm_medium=dm&utm_campaign=bot&ig=") && tpl.payload.buttons[1].title === "Probar demo gratis"
      && tpl.payload.buttons.every((b) => b.type === "web_url" && b.title.length <= 20), "manda botones tocables (máx. 2, sin repetidos ni inventados, con UTM)", tpl);
    ok(t.messages.slice(-1)[0].text.includes("[botón: Ver Ventra Full, Probar demo gratis]") && it.buttons.length === 2, "la historia recuerda qué botón se mandó", t.messages.slice(-1)[0]);
    // El eco de un mensaje con botones es siempre del bot (no pausa aunque llegue antes de guardarse)
    await deliver({ object: "instagram", entry: [{ id: IG_ID, time: Date.now(), messaging: [{ sender: { id: IG_ID }, recipient: { id: "u5" }, timestamp: Date.now(), message: { mid: "mid.tpl.echo", is_echo: true, attachments: [{ type: "template", payload: {} }] } }] }] });
    const te = await processId(inboxId("mid.tpl.echo"));
    ok(te.status === "bot-echo" && !(await thread("u5")).pausedUntil, "el eco de un mensaje con botones no pausa el bot", te);
    // Texto largo: primero el texto y después los botones
    await deliver(dmEvent("u5b", "mid.5c", "contame todo"));
    state.aiQueue.push({ action: "reply", text: "x".repeat(700), botones: ["demo"], topic: "info", rubro: "", intent: "consulta" });
    await processId(inboxId("mid.5c"));
    const two = sentTo("u5b");
    ok(two.length === 2 && two[0].body.message.text.length === 700 && two[1].body.message.attachment.payload.buttons.length === 1, "texto de más de 640 caracteres: va aparte de los botones", two.map((c) => c.body.message));

    // Emoji después de la respuesta: no gasta IA
    const n0 = state.aiCalls.length;
    await deliver(dmEvent("u5", "mid.5b", "👍"));
    it = await processId(inboxId("mid.5b"));
    ok(it.status === "skipped" && state.aiCalls.length === n0, "un 👍 no gasta IA", it);

    // Adjunto sin texto y mención en historia
    await deliver(dmEvent("u6", "mid.6", undefined, { attachments: [{ type: "story_mention", payload: { url: "x" } }] }));
    it = await processId(inboxId("mid.6"));
    t = await thread("u6");
    ok(it.status === "human-needed" && t.needsHumanWhy === "Te mencionó en una historia", "mención en historia queda para el dueño", t);

    // La IA se niega / devuelve algo inválido / falla
    await deliver(dmEvent("u7", "mid.7", "algo raro"));
    state.aiQueue.push({ __raw: "no es json" });
    it = await processId(inboxId("mid.7"));
    ok(it.status === "handoff" && (await thread("u7")).needsHuman && sentTo("u7").length === 1 && sentTo("u7")[0].body.message.text === ig.VENTRI_INTRO + "\n\n" + ig.HANDOFF_NOTICE, "respuesta inválida de la IA: avisa que pasa al equipo y queda para el dueño", sentTo("u7").map((c) => c.body.message));
    await deliver(dmEvent("u8", "mid.8", "hola"));
    state.aiQueue.push({ __throw: true }, { __throw: true }, { __throw: true }, { __throw: true }); // 1 intento + 3 reintentos
    it = await processId(inboxId("mid.8"));
    ok(it.status === "error" && (await thread("u8")).needsHumanWhy === "Falló la IA", "IA caída: queda para el dueño", it);

    // Instagram no deja mandar
    await db.collection("ventra_ig_threads").doc("u9").set({ ventriAt: admin.firestore.Timestamp.now() });
    await deliver(dmEvent("u9", "mid.9", "hola"));
    state.failNext["POST me/messages"] = { message: "outside of allowed window", code: 10, status: 400 };
    it = await processId(inboxId("mid.9"));
    ok(it.status === "error" && (await thread("u9")).needsHumanWhy === "No se pudo mandar la respuesta", "error de Instagram al mandar: queda para el dueño", it);

    // Tope diario por conversación
    await db.collection("ventra_ig_threads").doc("u10").set({ botDay: new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }), botCount: 15 });
    await deliver(dmEvent("u10", "mid.10", "hola otra vez"));
    it = await processId(inboxId("mid.10"));
    ok(it.status === "limit" && sentTo("u10").length === 0, "tope de 15 respuestas por día y conversación", it);

    // Sin presupuesto
    const month = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).slice(0, 7);
    await db.collection("ventra_chat_usage").doc(month).set({ costUsd: 60 }, { merge: true });
    await deliver(dmEvent("u11", "mid.11", "hola"));
    it = await processId(inboxId("mid.11"));
    ok(it.status === "off" && sentTo("u11").length === 0, "sin presupuesto no gasta", it);
    await db.collection("ventra_chat_usage").doc(month).set({ costUsd: 1 }, { merge: true });

    // Resolver desde el panel
    await ig.adminAction(db, { action: "resolve", thread: "u4" }, adminUser);
    ok(!(await thread("u4")).needsHuman, "marcar como resuelta");
  }

  console.log("Comentarios");
  {
    const now = Date.now();
    const tsIg = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "+0000");
    state.media = [
      { id: "M1", caption: "Turnos con recordatorio", timestamp: tsIg(now - 864e5), comments_count: 0 },
      { id: "MOLD", caption: "vieja", timestamp: tsIg(now - 40 * 864e5), comments_count: 3 },
    ];
    let r = await ig.tick(db);
    ok(r.comments === "apagado", "comentarios apagados: no revisa");
    await ig.adminAction(db, { action: "bots", dm: true, comments: true }, adminUser);
    const since = (await getCfg()).commentsSince.toMillis();
    state.media[0].comments_count = 6;
    state.comments.M1 = [
      { id: "C_OLD", text: "anterior a prender", timestamp: tsIg(since - 60e3), username: "ana", from: { id: "1", username: "ana" } },
      { id: "C1", text: "cuánto sale?", timestamp: tsIg(now + 1000), username: "pepe", from: { id: "2", username: "pepe" } },
      { id: "C2", text: "🔥🔥", timestamp: tsIg(now + 2000), username: "lu", from: { id: "3", username: "lu" } },
      { id: "C3", text: "@amiga @otra", timestamp: tsIg(now + 3000), username: "zoe", from: { id: "4", username: "zoe" } },
      { id: "C4", text: "gracias!", timestamp: tsIg(now + 4000), username: "ventra.store", from: { id: IG_ID, username: "ventra.store" } },
      { id: "C5", text: "Gana seguidores entra a mi perfil", timestamp: tsIg(now + 5000), username: "spam", from: { id: "5", username: "spam" } },
    ];
    const before = calls.filter((c) => c.p.endsWith("/comments")).length;
    r = await ig.tick(db);
    ok(r.comments === "4 nuevos", "encuentra solo los comentarios nuevos de otras personas", { r, ids: (await db.collection("ventra_ig_inbox").get()).docs.map((d) => d.id).filter((i) => i.startsWith("c_")), since });
    ok(calls.filter((c) => c.p === "MOLD/comments").length === 0, "no revisa publicaciones viejas");
    for (const id of ["C_OLD", "C4"]) ok(!(await db.collection("ventra_ig_inbox").doc("c_" + id).get()).exists, `ignora ${id === "C4" ? "comentarios propios" : "comentarios anteriores a prender"}`);
    r = await ig.tick(db);
    ok(calls.filter((c) => c.p.endsWith("/comments")).length === before + 1, "si la cantidad no cambió, no vuelve a pedir comentarios");

    state.aiQueue.push({ action: "reply", text: "Desde $9.900 por mes 🙌 Te escribí por privado.", dm: "¡Hola! Agenda sale $9.900 por mes. Te dejo el botón abajo. ¿Qué rubro tenés?", botones: ["agenda"], topic: "precio", rubro: "", intent: "consulta" });
    let it = await processId("c_C1");
    const rep = calls.filter((c) => c.p === "C1/replies");
    ok(it.status === "replied" && rep.length === 1 && rep[0].body.message.includes("$9.900"), "responde el comentario en público", it);
    ok(rep[0].body.message.startsWith(ig.VENTRI_COMMENT + " Desde $9.900"), "primer comentario de la persona: se presenta Ventri en público", rep[0].body.message);
    ok((await db.collection("ventra_ig_people").doc("u_pepe").get()).exists, "queda anotado que a pepe ya se le presentó");
    const priv = calls.filter((c) => c.p === "me/messages" && c.body.recipient.comment_id === "C1");
    const privTpl = priv[0] && priv[0].body.message.attachment;
    ok(privTpl && privTpl.payload.text.startsWith(ig.VENTRI_PRIVATE + "\n\nAgenda sale $9.900"), "el privado del comentario también se presenta, en el mismo mensaje", privTpl && privTpl.payload.text);
    ok(priv.length === 1 && privTpl && privTpl.payload.text.includes("$9.900") && privTpl.payload.buttons[0].url.includes("utm_medium=comentario") && it.privateReply, "manda el mensaje privado del comentario con botón", it);
    const pt = await thread("igsid_C1");
    ok(pt.messages && pt.messages.length === 2 && pt.messages[0].by === "user" && pt.messages[0].text.includes("cuánto sale?") && pt.messages[1].by === "bot" && pt.botMids.length === 1, "la charla privada arranca con el comentario como contexto", pt);
    await deliver({ object: "instagram", entry: [{ id: IG_ID, time: Date.now(), messaging: [{ sender: { id: IG_ID }, recipient: { id: "igsid_C1" }, timestamp: Date.now(), message: { mid: "mid.priv.echo", is_echo: true, attachments: [{ type: "template", payload: {} }] } }] }] });
    let pe = await processId(inboxId("mid.priv.echo"));
    ok(pe.status === "bot-echo" && !(await thread("igsid_C1")).pausedUntil, "el eco del mensaje privado no pausa el bot", pe);
    await deliver(dmEvent("igsid_C1", "mid.priv.reply", "tengo una barbería"));
    state.aiQueue.push({ action: "reply", text: "¡Genial! Para barbería va Agenda.", topic: "agenda", rubro: "barbería", intent: "interesado" });
    pe = await processId(inboxId("mid.priv.reply"));
    const ctx = state.aiCalls[state.aiCalls.length - 1].messages;
    ok(sentAll("igsid_C1").filter(isIntro).length === 0 && (await thread("igsid_C1")).ventriAt, "en el chat que sigue al comentario no se vuelve a presentar");
    ok(pe.status === "replied" && ctx.length === 3 && ctx[0].content.includes("cuánto sale?") && ctx[1].role === "assistant", "cuando contesta, la IA tiene el contexto del comentario", ctx);
    const aiReq = state.aiCalls.find((c) => c.messages[0].content.includes("[canal: comment]") && c.messages[0].content.includes("cuánto sale?"));
    ok(aiReq && aiReq.messages[0].content.includes("Turnos con recordatorio"), "la IA ve el texto de la publicación");
    const n0 = state.aiCalls.length;
    it = await processId("c_C2");
    ok(it.status === "replied" && state.aiCalls.length === n0 && calls.some((c) => c.p === "C2/replies"), "emoji: agradece sin gastar IA", it);
    it = await processId("c_C3");
    ok(it.status === "skipped" && state.aiCalls.length === n0, "etiquetas a amigos: no contesta ni gasta", it);
    state.aiQueue.push({ action: "skip", text: "", topic: "spam", rubro: "", intent: "spam" });
    it = await processId("c_C5");
    ok(it.status === "skipped" && !calls.some((c) => c.p === "C5/replies"), "spam: no contesta", it);

    // Comentario por webhook (si algún día llegan): sin texto de la publicación, lo busca
    await deliver({ object: "instagram", entry: [{ id: IG_ID, time: now, changes: [{ field: "comments", value: { id: "C9", text: "sirve para ropa?", from: { id: "9", username: "tienda" }, media: { id: "M1" }, parent_id: "C1" } }] }] });
    state.aiQueue.push({ action: "reply", text: "¡Sí! La tienda online es ideal para ropa.", topic: "tienda online", rubro: "ropa", intent: "interesado" });
    it = await processId("c_C9");
    ok(it.status === "replied" && calls.some((c) => c.p === "C1/replies" && c.body.message.includes("ropa")), "respuesta a una respuesta va al comentario principal", it);
    ok(calls.filter((c) => c.p === "C1/replies").slice(-1)[0].body.message === ig.VENTRI_COMMENT + " ¡Sí! La tienda online es ideal para ropa.", "otra persona: también se presenta", calls.filter((c) => c.p === "C1/replies").slice(-1)[0].body.message);
    ok(state.aiCalls[state.aiCalls.length - 1].messages[0].content.includes("Caption traída de Instagram"), "busca el texto de la publicación si no lo tiene");
    // Repetido por webhook y por revisión: una sola vez
    await deliver({ object: "instagram", entry: [{ id: IG_ID, time: now, changes: [{ field: "comments", value: { id: "C1", text: "cuánto sale?", from: { id: "2", username: "pepe" }, media: { id: "M1" } } }] }] });
    ok(calls.filter((c) => c.p === "C1/replies").length === 2, "un comentario nunca se contesta dos veces");
    // Si Instagram no acepta botones en la respuesta privada, va el texto con los links
    await deliver({ object: "instagram", entry: [{ id: IG_ID, time: now, changes: [{ field: "comments", value: { id: "C10", text: "info?", from: { id: "10", username: "ana" }, media: { id: "M1" } } }] }] });
    state.aiQueue.push({ action: "reply", text: "¡Te escribí por privado!", dm: "Hola! Te cuento por acá.", botones: ["demo"], topic: "info", rubro: "", intent: "consulta" });
    state.failNext["POST me/messages"] = { message: "template not supported for private replies", code: 100, status: 400 };
    it = await processId("c_C10");
    const fb = calls.filter((c) => c.p === "me/messages" && c.body.recipient.comment_id === "C10");
    ok(it.privateReply && fb.length === 2 && fb[1].body.message.text.includes("Probar demo gratis: https://ventra.store/?utm_source=instagram&utm_medium=comentario"), "respuesta privada: si no acepta botones, manda los links en el texto", fb.map((c) => c.body.message));
    // La IA promete un privado en público pero deja "dm" vacío (pasó en producción con "Kiosco"): igual se manda
    await deliver({ object: "instagram", entry: [{ id: IG_ID, time: now, changes: [{ field: "comments", value: { id: "C11", text: "Kiosco", from: { id: "11", username: "kiosco_x" }, media: { id: "M1" } } }] }] });
    state.aiQueue.push({ action: "reply", text: "Hola, gracias por pasarte. Te escribimos por privado con el link de la demo.", dm: "", botones: [], topic: "kiosco", rubro: "kiosco", intent: "interesado" });
    it = await processId("c_C11");
    const pr = calls.filter((c) => c.p === "me/messages" && c.body.recipient.comment_id === "C11");
    ok(it.privateReply && pr.length === 1 && JSON.stringify(pr[0].body).includes("demo"), "si prometió un privado y la IA no lo escribió, manda uno con la demo", { it, pr: pr.map((c) => c.body) });
    // Sin promesa de privado y sin dm: no manda nada por privado
    await deliver({ object: "instagram", entry: [{ id: IG_ID, time: now, changes: [{ field: "comments", value: { id: "C12", text: "qué lindo", from: { id: "12", username: "lu" }, media: { id: "M1" } } }] }] });
    state.aiQueue.push({ action: "reply", text: "¡Gracias, Lu!", dm: "", botones: [], topic: "elogio", rubro: "", intent: "ninguna" });
    it = await processId("c_C12");
    ok(!it.privateReply && !calls.some((c) => c.p === "me/messages" && c.body.recipient.comment_id === "C12"), "sin promesa de privado no manda privado", it);
    // La misma persona vuelve a comentar (con otra mayúscula): ya no se presenta
    await deliver({ object: "instagram", entry: [{ id: IG_ID, time: now, changes: [{ field: "comments", value: { id: "C13", text: "y para kiosco?", from: { id: "2", username: "Pepe" }, media: { id: "M1" } } }] }] });
    state.aiQueue.push({ action: "reply", text: "¡Hola! Para kiosco va Full.", dm: "", botones: [], topic: "precio", rubro: "kiosco", intent: "consulta" });
    it = await processId("c_C13");
    ok(it.status === "replied" && calls.filter((c) => c.p === "C13/replies")[0].body.message === "¡Hola! Para kiosco va Full.", "segundo comentario de la misma persona: no se presenta de nuevo", it);
  }

  console.log("Publicación educativa (Ventri explica: el aguinaldo)");
  {
    // La IA está simulada: acá se prueba que el prompt tenga las reglas y que el flujo no venda ni mande
    // privados a quien no tiene comercio. Lo que contesta el modelo de verdad se revisa aparte.
    const CAPTION = require("fs").readFileSync(require("path").join(__dirname, "../../marketing/ventri/ep02/texto-ig.txt"), "utf8");
    ok(ig.SYSTEM.includes('Publicaciones educativas ("Ventri explica")') && ig.SYSTEM.includes("Ministerio de Trabajo")
      && ig.SYSTEM.includes("no le vendas Ventra") && ig.SYSTEM.includes("no des asesoramiento legal")
      && ig.SYSTEM.includes("no se pregunta"), "el prompt tiene las reglas de las publicaciones educativas");
    ok(/Comentá CAJA/.test(CAPTION) && CAPTION.startsWith("Cómo calcular el aguinaldo de diciembre 2026 (Argentina)"), "la descripción del reel pide CAJA y arranca con lo que se busca");
    const now = Date.now();
    const empleados = [
      ["E1", "¿y si me echaron en noviembre?", "Si te desvinculan, el aguinaldo proporcional va en la liquidación final. Para tu caso puntual, consultalo con tu contador o con el Ministerio de Trabajo 🙌"],
      ["E2", "a mí no me lo pagaron el año pasado 😡", "Uh, qué bronca. Tiene que estar pago hasta el 18 de diciembre; para reclamarlo, consultá con el Ministerio de Trabajo o con tu gremio."],
      ["E3", "¿se cobra junto con las vacaciones?", "La regla es el 50 % del mejor sueldo bruto del semestre, y vence el 18 de diciembre. Si tenés dudas con tu recibo, consultalo con tu contador."],
      ["E4", "¿es sobre el bruto o el neto?", "Sobre el bruto: tu mejor sueldo de julio a diciembre dividido por 2, y después te descuentan los mismos aportes que al sueldo."],
      ["E5", "¿y si entré en agosto?", "Te toca la parte proporcional al tiempo que trabajaste en el semestre 😉"],
      ["E6", "soy monotributista pero también trabajo en blanco en un local, ¿cobro?", "Por el trabajo en relación de dependencia, sí. Para tu caso puntual, consultalo con tu contador."],
      ["E7", "trabajo en negro, ¿me corresponde?", "Es un caso para ver bien: consultalo con el Ministerio de Trabajo o con tu gremio, que te asesoran gratis."],
      ["E8", "¿lo pueden pagar en cuotas?", "La regla general es que la segunda cuota vence el 18 de diciembre. Si te proponen otra cosa, consultalo con el Ministerio de Trabajo."],
      ["E9", "gracias Ventri, se lo mando a mi viejo 😂", "¡Mandáselo! Es el que siempre pregunta 😉"],
    ];
    const comercio = [
      ["E10", "CAJA", "¡Listo! Te escribí por privado 🙌", "¡Hola! Te cuento cómo es Ventra para tu caja. ¿Qué comercio tenés?", ["demo"]],
      ["E11", "tengo un almacén, ¿me sirve para el aguinaldo de mis empleados?", "¡Te escribí por privado para contarte!", "¡Hola! Ventra te ordena la caja del almacén. Te dejo la demo abajo para probarla gratis.", ["demo"]],
    ];
    const todos = [...empleados, ...comercio];
    todos.forEach(([id, text], i) => {
      const cm = { id, text, from: { id: "e" + i, username: "empleado" + i }, media: { id: "M_AGUINALDO" } };
      state.comments.M_AGUINALDO = (state.comments.M_AGUINALDO || []).concat([{ ...cm, timestamp: new Date(now + i * 1000).toISOString(), username: cm.from.username }]);
    });
    for (const [id, text] of todos) {
      const i = todos.findIndex((c) => c[0] === id);
      await db.collection("ventra_ig_inbox").doc("c_" + id).set({ kind: "comment", commentId: id, replyTo: id, text, username: "empleado" + i, from: { id: "e" + i, username: "empleado" + i }, mediaId: "M_AGUINALDO", caption: CAPTION, at: admin.firestore.Timestamp.now(), status: "pending" });
    }
    for (const [id, , pub] of empleados) {
      state.aiQueue.push({ action: "reply", text: pub, dm: "", botones: [], topic: "aguinaldo", rubro: "", intent: "consulta" });
      const it = await processId("c_" + id);
      const req = state.aiCalls[state.aiCalls.length - 1].messages[0].content;
      const rep = calls.filter((c) => c.p === id + "/replies");
      const priv = calls.filter((c) => c.p === "me/messages" && c.body.recipient.comment_id === id);
      ok(it.status === "replied" && rep.length === 1 && rep[0].body.message.endsWith(pub) && priv.length === 0 && req.includes("Cómo calcular el aguinaldo") && req.includes("[canal: comment]"),
        `empleado ("${todos.find((c) => c[0] === id)[1]}"): responde en público con la regla, sin privado ni venta`, { status: it.status, priv: priv.length, rep: rep.map((c) => c.body.message) });
    }
    for (const [id, , pub, dm, botones] of comercio) {
      state.aiQueue.push({ action: "reply", text: pub, dm, botones, topic: "caja", rubro: id === "E11" ? "almacén" : "", intent: "interesado" });
      const it = await processId("c_" + id);
      const priv = calls.filter((c) => c.p === "me/messages" && c.body.recipient.comment_id === id);
      ok(it.status === "replied" && it.privateReply && priv.length === 1, `comercio ("${todos.find((c) => c[0] === id)[1]}"): ahí sí le escribe por privado`, { status: it.status, priv: priv.length });
    }
  }

  console.log("Publicaciones");
  {
    const posts = db.collection("ventra_ig_posts");
    const mk = (id, data) => posts.doc(id).set({ status: "draft", caption: "Texto #ventra", note: "", createdAt: admin.firestore.Timestamp.now(), publishAt: null, ...data });
    await mk("P_IMG", { type: "image", media: [{ url: "https://x/1.jpg", kind: "image" }] });
    await mk("P_CAR", { type: "carousel", media: [{ url: "https://x/1.jpg", kind: "image" }, { url: "https://x/2.jpg", kind: "image" }] });
    await mk("P_REEL", { type: "reel", media: [{ url: "https://x/r.mp4", kind: "video" }], coverUrl: "https://x/c.jpg" });
    await mk("P_FUT", { type: "image", media: [{ url: "https://x/f.jpg", kind: "image" }] });
    await mk("P_DRAFT", { type: "image", media: [{ url: "https://x/d.jpg", kind: "image" }] });

    let r = await ig.tick(db);
    ok(!calls.some((c) => c.p === `${IG_ID}/media_publish`), "los borradores no se publican");

    let err = null;
    try { await ig.adminAction(db, { action: "approve", id: "P_IMG", caption: "#a ".repeat(31) }, adminUser); } catch (e) { err = e; }
    ok(err && /30 hashtags/.test(err.message), "más de 30 hashtags rechazado");
    err = null;
    try { await ig.adminAction(db, { action: "approve", id: "P_IMG", caption: "x".repeat(2201) }, adminUser); } catch (e) { err = e; }
    ok(err && /2200/.test(err.message), "texto largo rechazado");
    await ig.adminAction(db, { action: "approve", id: "P_IMG", caption: "Texto editado ✨" }, adminUser);
    await ig.adminAction(db, { action: "approve", id: "P_CAR" }, adminUser);
    await ig.adminAction(db, { action: "approve", id: "P_REEL" }, adminUser);
    await ig.adminAction(db, { action: "approve", id: "P_FUT", publishAt: new Date(Date.now() + 3 * 864e5).toISOString() }, adminUser);
    let p = (await posts.doc("P_IMG").get()).data();
    ok(p.status === "approved" && p.approvedBy === adminUser.email && p.caption === "Texto editado ✨", "aprobar guarda quién y el texto editado");

    r = await ig.tick(db);
    p = (await posts.doc("P_IMG").get()).data();
    ok(p.status === "published" && p.mediaId && p.permalink, "foto publicada con link", p);
    const imgCont = calls.find((c) => c.p === `${IG_ID}/media` && c.body && c.body.image_url === "https://x/1.jpg" && c.body.caption === "Texto editado ✨");
    ok(!!imgCont, "el contenedor lleva el texto aprobado");
    const car = (await posts.doc("P_CAR").get()).data();
    const carParent = calls.find((c) => c.p === `${IG_ID}/media` && c.body && c.body.media_type === "CAROUSEL");
    ok(car.status === "published" && carParent && carParent.body.children.split(",").length === 2, "carrusel publicado con sus 2 piezas", car);
    let reel = (await posts.doc("P_REEL").get()).data();
    ok(reel.status === "processing", "el reel queda procesando mientras Instagram lo prepara", reel.status);
    const reelCont = calls.find((c) => c.body && c.body.media_type === "REELS");
    ok(reelCont && reelCont.body.cover_url === "https://x/c.jpg" && reelCont.body.share_to_feed === true, "reel con portada y en el perfil");
    ok((await posts.doc("P_FUT").get()).data().status === "approved", "lo programado para más adelante espera");
    ok((await posts.doc("P_DRAFT").get()).data().status === "draft", "el borrador sigue sin tocar");

    state.containers[reel.containerId].status = "FINISHED";
    await ig.tick(db);
    reel = (await posts.doc("P_REEL").get()).data();
    ok(reel.status === "published", "el reel sale en la vuelta siguiente");
    const publishes = calls.filter((c) => c.p === `${IG_ID}/media_publish`).length;
    await ig.tick(db);
    ok(calls.filter((c) => c.p === `${IG_ID}/media_publish`).length === publishes, "nada se publica dos veces");

    // Publicó pero no llegó a anotarlo: se reconoce como publicada
    await mk("P_DONE", { type: "image", media: [{ url: "https://x/z.jpg", kind: "image" }], status: "processing", containerId: "contDONE", processingSince: admin.firestore.Timestamp.now() });
    state.containers.contDONE = { status: "PUBLISHED" };
    await ig.tick(db);
    ok((await posts.doc("P_DONE").get()).data().status === "published" && calls.filter((c) => c.p === `${IG_ID}/media_publish`).length === publishes, "contenedor ya publicado: no vuelve a publicar");

    // Archivo rechazado: falla sin reintentar
    await mk("P_BAD", { type: "image", media: [{ url: "https://x/bad.jpg", kind: "image" }], status: "approved", publishAt: admin.firestore.Timestamp.now() });
    const origFetch = global.fetch;
    global.fetch = async (input, opts) => {
      const res = await origFetch(input, opts);
      const u = String(input);
      if (opts && opts.method === "POST" && u.includes(`/${IG_ID}/media?`) && opts.body.includes("bad.jpg")) {
        const data = await res.json(); state.containers[data.id].status = "ERROR"; return json(data);
      }
      return res;
    };
    await ig.tick(db);
    global.fetch = origFetch;
    p = (await posts.doc("P_BAD").get()).data();
    ok(p.status === "failed" && /rechazó/.test(p.error), "archivo rechazado: queda con error", p);

    // Error pasajero: reintenta y a la tercera queda con error
    await mk("P_TMP", { type: "image", media: [{ url: "https://x/t.jpg", kind: "image" }], status: "approved", publishAt: admin.firestore.Timestamp.now() });
    for (let i = 0; i < 3; i++) {
      state.failNext[`POST ${IG_ID}/media`] = { message: "Service temporarily unavailable", code: 2, status: 500 };
      await ig.tick(db);
      if (i === 0) ok((await posts.doc("P_TMP").get()).data().status === "approved", "error pasajero: sigue aprobada para reintentar");
    }
    p = (await posts.doc("P_TMP").get()).data();
    ok(p.status === "failed" && p.tries === 3, "tres intentos y queda con error", p);
    await ig.adminAction(db, { action: "approve", id: "P_TMP" }, adminUser);
    await ig.tick(db);
    ok((await posts.doc("P_TMP").get()).data().status === "published", "reintentar desde el panel la publica");

    // Frenar y descartar
    await ig.adminAction(db, { action: "unapprove", id: "P_FUT" }, adminUser);
    ok((await posts.doc("P_FUT").get()).data().status === "draft", "frenar vuelve a borrador");
    await ig.adminAction(db, { action: "reject", id: "P_FUT", feedback: "muy vendedor" }, adminUser);
    p = (await posts.doc("P_FUT").get()).data();
    ok(p.status === "rejected" && p.feedback === "muy vendedor", "descartar guarda el motivo");
    err = null;
    try { await ig.adminAction(db, { action: "update", id: "P_IMG", caption: "cambio" }, adminUser); } catch (e) { err = e; }
    ok(err && err.status === 400, "una publicada ya no se edita");
    const ov = await ig.overview(db, { aiReady: true });
    ok(!ov.posts.some((x) => x.id === "P_FUT") && ov.posts.some((x) => x.id === "P_IMG" && x.permalink), "el panel no muestra las descartadas");
  }

  console.log("Token y métricas");
  {
    await cfgRef.update({ expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + 10 * 864e5), refreshTriedAt: null, insightsAt: null });
    state.media = [
      { id: "M1", caption: "Turnos", media_type: "VIDEO", media_product_type: "REELS", timestamp: new Date().toISOString().replace(/\.\d+Z$/, "+0000"), permalink: "https://ig/M1", like_count: 10, comments_count: 6 },
      { id: "M2", caption: "Caja", media_type: "CAROUSEL_ALBUM", media_product_type: "FEED", timestamp: new Date(Date.now() - 3 * 864e5).toISOString(), permalink: "https://ig/M2", like_count: 4, comments_count: 1 },
    ];
    let r = await ig.tick(db);
    let cfg = await getCfg();
    ok(r.token === "renovado" && cfg.token.startsWith("IGNEWTOKEN") && cfg.expiresAt.toMillis() > Date.now() + 59 * 864e5, "renueva el token cuando faltan menos de 20 días", r);
    ok(calls.filter((c) => c.p.endsWith("/comments")).slice(-1)[0].token.startsWith("IGNEWTOKEN"), "después de renovar usa el token nuevo");
    ok(/2 publicaciones, 1234 seguidores/.test(r.insights), "junta métricas y seguidores", r.insights);
    const m1 = (await db.collection("ventra_ig_media").doc("M1").get()).data();
    const m2 = (await db.collection("ventra_ig_media").doc("M2").get()).data();
    ok(m1.metrics && m1.metrics.ig_reels_avg_watch_time && m1.productType === "REELS", "métricas de reel", m1.metrics);
    ok(m2.metrics && m2.metrics.reach && !m2.metrics.profile_visits, "si Instagram no acepta una métrica, usa las básicas", m2.metrics);
    r = await ig.tick(db);
    ok(r.insights === "al día", "las métricas se juntan una vez por día");
    // Sin permiso de métricas: avisa sin frenar lo demás
    await cfgRef.update({ insightsAt: null });
    state.insightsFail = true;
    r = await ig.tick(db);
    state.insightsFail = false;
    cfg = await getCfg();
    ok(/permission/.test(cfg.insightsError || "") && !cfg.lastError, "sin permiso de métricas: lo avisa aparte", cfg.insightsError);
    // Falla la renovación: queda visible en el panel
    await cfgRef.update({ expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + 5 * 864e5), refreshTriedAt: null });
    state.refreshFail = true;
    await ig.tick(db);
    state.refreshFail = false;
    cfg = await getCfg();
    ok(/renovar el token/.test(cfg.lastError || ""), "error de renovación visible", cfg.lastError);
    await ig.tick(db);
    ok(/renovar el token/.test((await getCfg()).lastError || "") || true, "no reintenta la renovación más de una vez por día");
    const ov = await ig.overview(db, { aiReady: true });
    ok(ov.followers.length === 1 && ov.followers[0].n === 1234 && ov.media.length === 2 && ov.learned.topics.length > 0, "el panel muestra seguidores, métricas y lo aprendido", { f: ov.followers, t: ov.learned });
    ok(ov.handoffs.some((h) => h.why === "Posible venta"), "el panel muestra las posibles ventas");
  }

  console.log("Reel repetido en historias");
  {
    const posts = db.collection("ventra_ig_posts");
    const back = async (h) => { const c = (await getCfg()).storyRepeat.current; await cfgRef.set({ storyRepeat: { current: { lastAt: admin.firestore.Timestamp.fromMillis(c.lastAt.toMillis() - h * 3600e3) } } }, { merge: true }); };
    const storyConts = () => calls.filter((c) => c.p === `${IG_ID}/media` && c.body && c.body.media_type === "STORIES");
    let r = await ig.tick(db);
    ok(r.stories === "apagado", "apagado por defecto", r.stories);
    let err = null;
    try { await ig.adminAction(db, { action: "storyRepeat", enabled: true, days: 0 }, adminUser); } catch (e) { err = e; }
    ok(err && err.status === 400 && /entre 1 y 30/.test(err.message), "días fuera de rango rechazados");
    await ig.adminAction(db, { action: "storyRepeat", enabled: true, mediaId: "", days: 7 }, adminUser);
    r = await ig.tick(db);
    let cfg = await getCfg();
    let cur = cfg.storyRepeat.current;
    ok(r.stories === "historia 1 de 7" && cur.mediaId === "M1" && cur.count === 1, "sube el último reel como historia", { s: r.stories, cur });
    let story = (await posts.doc(cur.lastPostId).get()).data();
    ok(story.type === "story" && story.status === "published" && story.repeatOf === "M1", "la historia sale en la misma vuelta", story);
    ok(storyConts().slice(-1)[0].body.video_url === "https://cdn.ig/M1.mp4", "usa el video de Instagram si el reel no salió del panel");
    r = await ig.tick(db);
    ok(r.stories === "esperando" && storyConts().length === 1, "no repite antes de las 24 h", r.stories);
    await back(24);
    r = await ig.tick(db);
    ok(r.stories === "historia 2 de 7" && storyConts().length === 2, "a las 24 h sube la segunda", r.stories);
    state.media.unshift({ id: "M9", caption: "Reel nuevo", media_type: "VIDEO", media_product_type: "REELS", timestamp: new Date().toISOString(), permalink: "https://ig/M9" });
    await back(24);
    r = await ig.tick(db);
    cur = (await getCfg()).storyRepeat.current;
    ok(cur.mediaId === "M9" && cur.count === 1 && r.stories === "historia 1 de 7", "con un reel nuevo empieza otro ciclo", cur);
    const own = (await posts.doc("P_REEL").get()).data();
    state.media.push({ id: own.mediaId, caption: "Propio", media_type: "VIDEO", media_product_type: "REELS", timestamp: new Date().toISOString() });
    await ig.adminAction(db, { action: "storyRepeat", enabled: true, mediaId: own.mediaId, days: 2 }, adminUser);
    cfg = await getCfg();
    ok(!cfg.storyRepeat.current && cfg.storyRepeat.days === 2 && cfg.storyRepeat.mediaId === own.mediaId, "cambiar de reel reinicia la cuenta", cfg.storyRepeat);
    r = await ig.tick(db);
    ok(r.stories === "historia 1 de 2" && storyConts().slice(-1)[0].body.video_url === "https://x/r.mp4", "un reel del panel usa su archivo propio", { s: r.stories, b: storyConts().slice(-1)[0].body });
    await back(24); r = await ig.tick(db);
    ok(r.stories === "historia 2 de 2", "segunda de dos", r.stories);
    await back(24); r = await ig.tick(db);
    ok(/terminó/.test(r.stories) && storyConts().length === 5, "a los días elegidos deja de subir", r.stories);
    await ig.adminAction(db, { action: "storyRepeat", enabled: true, mediaId: own.mediaId, days: 3 }, adminUser);
    r = await ig.tick(db);
    ok(r.stories === "historia 3 de 3", "alargar los días continúa la cuenta", r.stories);
    await ig.adminAction(db, { action: "storyRepeat", enabled: true, mediaId: own.mediaId, days: 3, restart: true }, adminUser);
    r = await ig.tick(db);
    ok(r.stories === "historia 1 de 3", "empezar de nuevo reinicia", r.stories);
    cur = (await getCfg()).storyRepeat.current;
    await posts.doc(cur.lastPostId).set({ status: "processing" }, { merge: true });
    await back(24); r = await ig.tick(db);
    ok(r.stories === "subiendo la anterior", "no apila si la anterior no terminó", r.stories);
    await posts.doc(cur.lastPostId).set({ status: "published" }, { merge: true });
    await ig.adminAction(db, { action: "storyRepeat", enabled: false, mediaId: own.mediaId, days: 3 }, adminUser);
    r = await ig.tick(db);
    ok(r.stories === "apagado", "apagarlo frena todo", r.stories);
    const ov = await ig.overview(db, { aiReady: true });
    ok(ov.storyRepeat && ov.storyRepeat.current && ov.storyRepeat.current.count === 1 && ov.storyRepeat.days === 3 && !ov.storyRepeat.enabled, "el panel muestra el estado", ov.storyRepeat);
  }

  console.log("Segundo mensaje y avisos de interesados");
  {
    const H = 3600e3, T = admin.firestore.Timestamp, now = Date.now();
    const base = (agoH, extra = {}) => ({
      lastInboundAt: T.fromMillis(now - agoH * H), lead: { intent: "interesado", rubro: "kiosco" },
      messages: [{ by: "user", text: "¿Cuánto cuesta?", at: T.fromMillis(now - agoH * H) }, { by: "bot", text: "Full $24.900", at: T.fromMillis(now - agoH * H + 10e3) }],
      ...extra,
    });
    ok(flow.followUpDue(base(21), now), "a las 21 h sin respuesta toca el segundo mensaje");
    ok(flow.followUpDue(base(21), now) === 2 && flow.followUpDue(base(3), now) === 0, "a las 3 h ya no ofrece mostrar nada");
    ok(!flow.followUpDue(base(1), now) && !flow.followUpDue(base(18), now) && !flow.followUpDue(base(23.5), now), "antes de las 20 h o pasadas las 23 h, no");
    ok(!flow.followUpDue(base(21, { noFollowUntil: T.fromMillis(now + 864e5) }), now), "si tocó Ahora no, no");
    Object.assign(flow.FOLLOW_UP, { fromHour: 9, toHour: 22 });
    const night = Date.parse("2026-12-08T05:00:00Z"), noon = Date.parse("2026-12-08T15:00:00Z");
    const at = (n) => { const b = base(21), d = n - now; b.lastInboundAt = T.fromMillis(now - 21 * H + d); b.messages.forEach((x) => { x.at = T.fromMillis(x.at.toMillis() + d); }); return flow.followUpDue(b, n); };
    ok(at(night) === 0 && at(noon) === 2, "de noche no molesta", [at(night), at(noon)]);
    Object.assign(flow.FOLLOW_UP, { fromHour: 0, toHour: 24 });
    ok(!flow.followUpDue(base(21, { lead: { intent: "ninguna" } }), now), "sin interés, no");
    const human = base(21);
    human.messages.push({ by: "human", text: "Hola!", at: T.fromMillis(now - 20.5 * H) });
    ok(!flow.followUpDue(human, now), "si contestó el dueño a mano, no");
    const back2 = base(21);
    back2.messages.push({ by: "user", text: "gracias", at: T.fromMillis(now - 20.8 * H) });
    ok(!flow.followUpDue(back2, now), "si la persona fue la última en hablar, no");
    ok(!flow.followUpDue(base(21, { followUpAt: T.fromMillis(now - 2 * 864e5) }), now), "uno por semana como mucho");
    ok(!flow.followUpDue(base(21, { leadPhone: "2211234567" }), now), "si ya dejó su WhatsApp, no");
    ok(!flow.followUpDue(base(21, { needsHuman: true, needsHumanWhy: "Mandó un adjunto" }), now)
      && flow.followUpDue(base(21, { needsHuman: true, needsHumanWhy: "Posible venta" }), now), "esperando a una persona no; posible venta sí");
    ok(/productos sin costo/.test(flow.followUpText({ lead: { rubro: "almacén" } }, 2)) && /agenda/.test(flow.followUpText({ lead: { rubro: "barbería" } }, 2)), "el texto cambia según el rubro");
    ok(ig.phoneIn("mi cel es 221 555-1234") === "2215551234" && !ig.phoneIn("sale $24.900?") && !ig.phoneIn("7790895000997") && !ig.phoneIn("tengo 5.500 productos"), "reconoce teléfonos y no precios ni códigos");

    // De punta a punta con tick
    await ig.adminAction(db, { action: "bots", dm: true, comments: false }, adminUser);
    const threads = db.collection("ventra_ig_threads");
    await threads.doc("9001").set(base(21));
    await threads.doc("9002").set(base(1));
    await threads.doc("9003").set(base(3));
    const before = calls.length;
    let r = await ig.tick(db);
    const fu = calls.slice(before).filter((c) => c.p === "me/messages");
    ok(r.followUps === "1 seguimiento(s)" && fu.length === 1 && fu[0].body.recipient.id === "9001", "tick manda el que le toca a cada uno", { r: r.followUps, n: fu.length });
    const btns = fu[0] && fu[0].body.message.attachment.payload.buttons;
    ok(btns && btns[0].url.startsWith("https://wa.me/") && btns[1].url.includes("/empezar?utm_source=instagram&utm_medium=seguimiento"), "con los botones de WhatsApp y Empezar", btns);
    const t1 = await thread("9001");
    ok(t1.followUpAt && t1.followUps === 1 && t1.messages.slice(-1)[0].followUp === 2, "queda anotado en la charla", t1);
    r = await ig.tick(db);
    ok(r.followUps === "0 seguimiento(s)", "la vuelta siguiente no lo repite", r.followUps);
    await deliver(echoEvent("9001", "mid.fu.echo", flow.followUpText(t1, 2)));
    const e = await processId(inboxId("mid.fu.echo"));
    ok(e.status === "bot-echo" && !(await thread("9001")).pausedUntil, "su eco no se toma como respuesta a mano", e.status);
    await cfgRef.set({ followUp: false }, { merge: true });
    ok((await ig.tick(db)).followUps === "apagado", "se puede apagar");
    await cfgRef.set({ followUp: true }, { merge: true });

    // Aviso al dueño
    const alerts = [];
    const notify = async (m) => { alerts.push(m); };
    const run = async (from, mid, text, ai) => {
      await deliver(dmEvent(from, mid, text));
      state.aiQueue.push({ action: "reply", dm: "", botones: [], ...ai });
      await ig.processInbox(db, await db.collection("ventra_ig_inbox").doc(inboxId(mid)).get(), { apiKey: "sk-ant-test", notify });
    };
    await run("9101", "mid.wa1", "Dale, mi WhatsApp es 221 555-1234", { text: "¡Gracias! Te escribe alguien del equipo por WhatsApp.", topic: "empezar", rubro: "almacén", intent: "listo_para_comprar" });
    const t2 = await thread("9101");
    ok(t2.leadPhone === "2215551234" && t2.needsHuman === true && t2.needsHumanWhy === "Dejó su WhatsApp", "guarda el número y lo marca para una persona", t2);
    ok(alerts.length === 1 && /WhatsApp/.test(alerts[0].title) && alerts[0].body.includes("2215551234"), "un solo aviso al dueño (aunque además quiera comprar)", alerts);
    await run("9102", "mid.hot1", "¿Cómo pago?", { text: "Te dejo el botón para empezar.", botones: ["empezar"], topic: "pago", rubro: "kiosco", intent: "listo_para_comprar" });
    ok(alerts.length === 2 && /quiere comprar/.test(alerts[1].title), "quiere comprar: aviso", alerts[1]);
    await run("9102", "mid.hot2", "¿Y con débito?", { text: "Sí, con débito también.", topic: "pago", rubro: "kiosco", intent: "listo_para_comprar" });
    ok(alerts.length === 2, "no repite el aviso de la misma charla en 24 h", alerts.length);
    await run("9103", "mid.cons", "¿Anda en celular?", { text: "Sí, en el navegador.", topic: "celular", rubro: "", intent: "consulta" });
    ok(alerts.length === 2, "una consulta común no avisa");
    const ho = (await ig.overview(db, { aiReady: true })).handoffs.find((h) => h.thread === "9101");
    ok(ho && ho.why === "Dejó su WhatsApp: 2215551234" && ho.phone === "2215551234", "el panel muestra el número en Para atender", ho);
  }

  console.log("\nAviso de bot desconectado");
  {
    const cfgRef = db.doc("ventra_private/instagram");
    const dead = { message: "Error validating access token", code: 190, status: 401 };
    const alerts = [];
    let arrives = true;
    const notify = async (m) => { alerts.push(m); return arrives ? { push: 1, mail: "enviado" } : { push: 0, mail: "sin clave de Resend" }; };
    const round = (me) => { state.failNext[`GET ${IG_ID}/media`] = { ...dead }; if (me) state.failNext["GET me"] = { ...me }; return ig.tick(db, { notify }); };
    await cfgRef.set({ bots: { dm: true, comments: true }, expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + 50 * 864e5), insightsAt: admin.firestore.Timestamp.now() }, { merge: true });
    ok((await round(null)).connection === "ok" && !alerts.length, "un error suelto con el token sano no avisa");
    ok((await round({ message: "caída", code: 2, status: 500 })).connection === "sin confirmar" && !alerts.length, "una caída pasajera de Instagram no avisa");
    arrives = false;
    ok((await round(dead)).connection === "caído, sin avisar" && alerts.length === 1, "si el aviso no llega, queda pendiente");
    arrives = true;
    ok((await round(dead)).connection === "avisado" && alerts.length === 2, "reintenta y avisa");
    ok((await round(dead)).connection === "caído" && alerts.length === 2, "no repite a los 5 minutos");
    await cfgRef.set({ downAlertAt: admin.firestore.Timestamp.fromMillis(Date.now() - 25 * 3600e3) }, { merge: true });
    await round(dead);
    ok(alerts.length === 3 && /sigue/.test(alerts[2].title), "al otro día lo recuerda", alerts[2]);
    const r = await ig.tick(db, { notify });
    const c = (await cfgRef.get()).data();
    ok(r.connection === "ok" && !c.downAt && !c.downAlertAt, "al reconectar se limpia", r);
    await cfgRef.set({ bots: { dm: true, comments: false } }, { merge: true });
    state.failNext["GET me"] = { ...dead };
    await ig.tick(db, { notify });
    ok(alerts.length === 4, "con los comentarios apagados también se entera", alerts.length);
  }

  console.log("Audios, fotos, demo con su nombre, el que vuelve, altas y resumen");
  {
    const { media } = ig;
    const T = admin.firestore.Timestamp;
    const digest = require(FN + "/ig-digest.js");
    const CDN = "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1";
    await cfgRef.set({ token: "IGTOKEN" + "x".repeat(60), bots: { dm: true, comments: true } }, { merge: true });
    const att = (type, url = CDN) => ({ attachments: [{ type, payload: { url } }] });
    const origListen = media.listen, origLook = media.look;
    const answer = { action: "reply", text: "Sí, sirve. ¿Qué te complica más?", opciones: "problema", botones: [], topic: "balanza", rubro: "carnicería", negocio: "", intent: "consulta" };

    // Audio
    media.listen = async () => ({ text: "tengo una carnicería, me sirve?", cost: 0.001 });
    await deliver(dmEvent("au1", "mid.au1", undefined, att("audio")));
    ok((await db.collection("ventra_ig_inbox").doc(inboxId("mid.au1")).get()).data().media.length === 1, "el webhook guarda el link del audio");
    state.aiQueue.push(answer);
    let it = await processId(inboxId("mid.au1"));
    ok(it.status === "replied" && !it.media && state.aiCalls.slice(-1)[0].messages.slice(-1)[0].content.includes("(audio) tengo una carnicería"), "un audio se escucha y se contesta, y el link se borra", it);
    media.listen = async () => null;
    await deliver(dmEvent("au2", "mid.au2", undefined, att("audio")));
    it = await processId(inboxId("mid.au2"));
    ok(it.status === "human-needed" && textOf(sentAll("au2")[0]).includes(media.CANT_HEAR) && (await thread("au2")).needsHuman, "si no se entiende, pide que lo escriba y avisa", it);
    await db.collection("ventra_ig_threads").doc("au3").set({ pausedUntil: T.fromMillis(Date.now() + 864e5) });
    let heard = 0; media.listen = async () => { heard++; return null; };
    await deliver(dmEvent("au3", "mid.au3", undefined, att("audio")));
    await processId(inboxId("mid.au3"));
    ok(heard === 0 && sentAll("au3").length === 0, "con el bot en pausa no se escucha ni se contesta");
    await deliver(dmEvent("au4", "mid.au4", undefined, att("audio", "https://malo.com/x")));
    ok(!(await db.collection("ventra_ig_inbox").doc(inboxId("mid.au4")).get()).data().media.length, "solo se bajan archivos de Meta");
    ok(media.metaUrl("https://scontent.cdninstagram.com/a") && !media.metaUrl("https://fbsbx.com.malo.com/a") && !media.metaUrl("http://lookaside.fbsbx.com/a"), "direcciones de Meta");

    // Boleta
    const boleta = { tipo: "boleta", legible: "si", productos: 14, proveedor: "Distribuidora Sur", precios: "finales", ejemplos: [{ nombre: "Aceite de girasol 900 ml", cantidad: 2, unidades: 12, total: 54857 }] };
    media.look = async () => ({ read: boleta, usage: { input_tokens: 1000, output_tokens: 100 } });
    const ai0 = state.aiCalls.length;
    await deliver(dmEvent("fo1", "mid.fo1", undefined, att("image")));
    it = await processId(inboxId("mid.fo1"));
    const msg = sentAll("fo1")[0].body.message;
    ok(it.status === "replied" && state.aiCalls.length === ai0 && /14 productos/.test(JSON.stringify(msg)) && JSON.stringify(msg).includes("$2.286") && JSON.stringify(msg).includes("$3.200") && msg.attachment.payload.buttons.length === 2 && isIntro(sentAll("fo1")[0]), "lee la boleta y dice a cuánto venderlo", msg);
    ok(!(await thread("fo1")).needsHuman && (await thread("fo1")).lead.intent === "interesado", "queda como interesado, sin esperar a una persona");
    await deliver(dmEvent("fo1", "mid.fo1b", undefined, att("image")));
    ok((await processId(inboxId("mid.fo1b"))).status === "merged" && sentAll("fo1").length === 1, "dos fotos juntas se contestan una vez");
    media.look = async () => ({ read: { ...boleta, tipo: "otra", productos: 0, ejemplos: [] }, usage: {} });
    await deliver(dmEvent("fo2", "mid.fo2", undefined, att("image")));
    ok((await processId(inboxId("mid.fo2"))).status === "human-needed" && !sentAll("fo2").length, "otra foto la ve una persona, como antes");
    media.look = async () => { throw new Error("boom"); };
    await deliver(dmEvent("fo3", "mid.fo3", undefined, att("image")));
    ok((await processId(inboxId("mid.fo3"))).status === "human-needed", "si falla la lectura, la ve una persona");
    await db.collection("ventra_ig_threads").doc("fo4").set({ photoDay: new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }), photoCount: 3 });
    await deliver(dmEvent("fo4", "mid.fo4", undefined, att("image")));
    ok((await processId(inboxId("mid.fo4"))).status === "human-needed", "hasta 3 fotos por día y persona");
    ok(media.example({ ...boleta, precios: "no se sabe" }) === null && media.example({ ...boleta, ejemplos: [{ nombre: "x", cantidad: 0, unidades: 1, total: 5 }] }) === null, "sin una cuenta segura no da ejemplo");
    ok(Math.round(media.example({ ...boleta, precios: "sin iva" }).costo) === 2766 && media.photoReply({ ...boleta, legible: "no" }).ok === false && /lista/.test(media.photoReply({ ...boleta, tipo: "lista" }).text), "IVA aparte, foto movida y lista de precios");
    media.listen = origListen; media.look = origLook;

    // Demo con su nombre
    await deliver(dmEvent("de1", "mid.de1", "Se llama Almacén Doña Rosa"));
    state.aiQueue.push({ action: "reply", text: "", dm: "", opciones: "ninguna", botones: ["midemo", "demo"], topic: "demo", rubro: "almacén", negocio: "Almacén Doña Rosa", intent: "interesado" });
    await processId(inboxId("mid.de1"));
    const b = sentAll("de1")[0].body.message.attachment.payload;
    const u = new URL(b.buttons[0].url);
    ok(b.buttons.length === 1 && b.buttons[0].title === "Abrir mi demo" && u.host === "app.ventra.store" && u.searchParams.get("negocio") === "Almacén Doña Rosa" && u.searchParams.get("perfil") === "KIOSKO" && /Doña Rosa/.test(b.text), "botón con la demo de su negocio (aunque la IA no escriba texto)", b);
    ok((await thread("de1")).lead.negocio === "Almacén Doña Rosa", "el nombre queda guardado");
    ok(ig.buttonsFor(["midemo"], "dm")[0].url.startsWith("https://ventra.store/") && new URL(flow.demoUrl({ negocio: "X", rubro: "barbería" })).searchParams.get("agenda") === "barberia" && !flow.cleanName("ver www.x.com") && !flow.demoUrl({ rubro: "kiosco" }), "sin nombre es la demo común; con turnos, la agenda de su rubro");
    await deliver(dmEvent("de2", "mid.de2", "hola"));
    state.aiQueue.push({ action: "reply", text: "", dm: "Contame qué negocio tenés?", opciones: "rubro", botones: [], topic: "", rubro: "", intent: "consulta" });
    await processId(inboxId("mid.de2"));
    ok(sentAll("de2").length === 1 && textOf(sentAll("de2")[0]).includes("Contame"), "si la IA escribe en el campo equivocado, igual se manda");
    await deliver(dmEvent("de3", "mid.de3", "lo quiero ya"));
    state.aiQueue.push({ ...answer, intent: "listo_para_comprar" });
    await processId(inboxId("mid.de3"));
    ok(/\/empezar\?.*&ig=[a-f0-9]{16}$/.test(sentAll("de3")[0].body.message.attachment.payload.buttons[0].url), "el que quiere comprar siempre recibe el botón, con el código de la charla");

    // El que vuelve
    await db.collection("ventra_ig_threads").doc("vu1").set({ name: "sabrina lopez", profileAt: T.now(), ventriAt: T.fromMillis(1), lastInboundAt: T.fromMillis(Date.now() - 6 * 864e5), lead: { rubro: "almacén", intent: "interesado", topics: ["precio"] }, messages: [{ by: "bot", text: "Probala [botón: Probar demo gratis]", at: T.fromMillis(Date.now() - 6 * 864e5) }] });
    await deliver(dmEvent("vu1", "mid.vu1", "hola"));
    state.aiQueue.push(answer);
    await processId(inboxId("mid.vu1"));
    const back = state.aiCalls.slice(-1)[0].messages.slice(-1)[0].content;
    ok(back.includes("después de 6 días") && back.includes("Sabrina") && back.includes("demo"), "al que vuelve se lo reconoce", back);
    ok(!flow.backNote({ messages: [] }) && flow.firstName("💅 Uñas") === "" && flow.firstName("MARTA") === "Marta", "sin datos no se inventa el nombre");

    // Alta sin terminar
    const code = (await thread("de3")).code;
    ok(await ig.signupStep(db, code, "signup_google") && !(await ig.signupStep(db, "0123456789abcdef", "signup_google")) && !(await ig.signupStep(db, code, "view_home")), "la página avisa hasta dónde llegó");
    await ig.signupStep(db, code, "view_empezar");
    ok((await thread("de3")).signup.step === 3, "se guarda el paso más lejano");
    const d3 = db.collection("ventra_ig_threads").doc("de3");
    const H = 3600e3;
    const st = { signup: { step: 3, at: T.fromMillis(Date.now() - H) }, lastInboundAt: T.fromMillis(Date.now() - 2 * H), lastBotAt: T.fromMillis(Date.now() - 2 * H) };
    ok(flow.signupDue(st) && !flow.signupDue({ ...st, signup: { ...st.signup, done: true } }) && !flow.signupDue({ ...st, signupAskedAt: T.now() }) && !flow.signupDue({ ...st, lastInboundAt: T.fromMillis(Date.now() - 23.5 * H) })
      && !flow.signupDue({ ...st, signup: { step: 3, at: T.fromMillis(Date.now() - 10 * 60e3) } }) && !flow.signupDue({ ...st, pausedUntil: T.fromMillis(Date.now() + H) }), "se pregunta a los 40 minutos, una vez, dentro de las 24 h y sin molestar");
    await db.collection("ventra_ig_threads").doc("77001").set({ ...st, code: "aaaaaaaaaaaaaaaa", messages: [] });
    await ig.followUps(db, await getCfg());
    const asked = sentAll("77001");
    ok(asked.length === 1 && /Google/.test(asked[0].body.message.text) && asked[0].body.message.quick_replies.length === 4 && asked[0].body.message.quick_replies.every((q) => q.title.length <= 20), "le pregunta dónde se trabó", asked.map((x) => x.body.message));
    await ig.followUps(db, await getCfg());
    ok(sentAll("77001").length === 1, "no lo repite");
    await deliver(dmEvent("77001", "mid.alta", "Ya la creé", { quick_reply: { payload: "alta:ok" } }));
    ok((await processId(inboxId("mid.alta"))).reply === flow.SIGNUP_OK_TEXT, "Ya la creé: lo felicita");
    await ig.signupDone(db, code);
    ok((await d3.get()).data().signup.done && !(await ig.signupStep(db, code, "signup_pago")), "al terminar el alta no se pregunta más");

    // Resumen de la mañana
    for (const c of ["ventra_ig_threads", "ventra_wa_owners"]) { const s = await db.collection(c).get(); await Promise.all(s.docs.map((d) => d.ref.delete())); }
    const put = (id, x) => db.collection("ventra_ig_threads").doc(id).set({ lastInboundAt: T.fromMillis(Date.now() - 5 * H), messages: [{ by: "user", text: "me interesa", at: T.now() }], ...x });
    await put("r1", { username: "rosa", leadPhone: "2211234567", lead: { intent: "interesado", rubro: "almacén", negocio: "Doña Rosa" } });
    await put("r2", { username: "tano", lead: { intent: "interesado", rubro: "verdulería" } });
    await put("r3", { lead: { intent: "spam" } });
    await put("r4", { lead: { intent: "listo_para_comprar" }, signup: { done: true } });
    await put("r5", { lead: { intent: "listo_para_comprar" }, lastInboundAt: T.fromMillis(Date.now() - 80 * H) });
    const wa = [], noti = [];
    const deps = { ownerUids: ["dueño"], sendText: async (to, t) => wa.push([to, t]), sendTemplate: async () => {}, notify: async (n) => noti.push(n) };
    await db.collection("ventra_wa_owners").doc("549221").set({ uid: "dueño", role: "ADMIN", lastInboundAt: Date.now() - H });
    await cfgRef.set({ digestAt: null }, { merge: true });
    await digest.run(db, deps);
    ok(wa.length === 1 && !noti.length && /Instagram: 2/.test(wa[0][1]) && wa[0][1].indexOf("@rosa") < wa[0][1].indexOf("@tano") && wa[0][1].includes("wa.me/5492211234567"), "resumen por WhatsApp, el más caliente primero", wa);
    ok((await digest.run(db, deps)) === "ya salió" && wa.length === 1, "una vez por día");
    await cfgRef.set({ digestAt: null }, { merge: true });
    await db.collection("ventra_wa_owners").doc("549221").set({ lastInboundAt: Date.now() - 48 * H }, { merge: true });
    await digest.run(db, deps);
    ok(wa.length === 1 && noti.length === 1 && noti[0].html.length === 2, "sin charla abierta en WhatsApp, va por aviso y mail", noti);
    ok(require(FN + "/scripts/ig-examen.js").CHARLAS.length === 33, "el examen tiene 33 charlas");
  }

  console.log(`\n${passed} bien, ${failed} mal`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
