// Pruebas de las mejoras de Conecta (19/12): la IA sabe la hora, mira las fotos del cliente, aprende lo que contesta
// el comercio ("Enseñáselo a la IA"), números del día para el resumen de la semana y recordatorio de charlas que esperan.
// Meta, la IA y Storage son simulados: nada sale a internet.
// Desde firebase/ con el emulador de Firestore corriendo:
//   $env:FIRESTORE_EMULATOR_HOST="localhost:8095"; node test/conecta-mejoras.test.cjs
const FN = require("path").join(__dirname, "../functions");
const admin = require(FN + "/node_modules/firebase-admin");
admin.initializeApp({ projectId: "demo-conecta-mejoras" });
const db = admin.firestore();
const sharp = require(FN + "/node_modules/sharp");
const cn = require(FN + "/conecta");
const engine = require(FN + "/conecta/engine");
const ai = require(FN + "/conecta/ai");
const owner = require(FN + "/conecta/owner");
cn.LIMITS.burstWaitMs = 50;

const IG = "17841400000000999";
const UID = "uidMejoras";
const SID = "store_mejoras";
let passed = 0, failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (extra !== undefined ? "  → " + JSON.stringify(extra).slice(0, 600) : "")); }
};

// ─── Meta, la IA y las fotos simulados ───
const state = { aiQueue: [], aiCalls: [], sent: [], n: 0, photo: null };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
global.fetch = async (input, opts = {}) => {
  const url = new URL(String(input));
  const method = opts.method || "GET";
  if (url.host === "api.anthropic.com") {
    const req = JSON.parse(opts.body);
    state.aiCalls.push(req);
    const next = state.aiQueue.shift() || { action: "reply", text: "¡Sí! Lo tenemos a $3.200.", dm: "", topic: "precio", intent: "consulta" };
    return json({ id: "m", type: "message", role: "assistant", model: req.model, content: [{ type: "text", text: JSON.stringify(next) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 900, output_tokens: 60 } });
  }
  if (url.host === "lookaside.fbsbx.com") {
    if (url.pathname.startsWith("/foto")) return new Response(state.photo, { status: 200, headers: { "content-type": "image/png" } });
    return new Response("no", { status: 404 });
  }
  if (url.host === "graph.instagram.com") {
    const p = url.pathname.replace(/^\/v25\.0\//, "").replace(/^\//, "");
    if (method === "POST" && p === "me/messages") { const body = JSON.parse(opts.body); state.sent.push(body); return json({ recipient_id: body.recipient.id, message_id: "mid.bot." + (++state.n) }); }
    if (method === "GET") return json({ name: "Clienta", username: "clienta" });
  }
  throw new Error("Llamada no simulada: " + url.host + url.pathname);
};
const stored = new Map();
const bucket = {
  name: "test-bucket",
  file: (path) => ({ save: async (buf) => { stored.set(path, buf); }, download: async () => { if (!stored.has(path)) throw new Error("no está"); return [stored.get(path)]; } }),
};
const notified = [];
const notify = async (uid, msg) => { notified.push({ uid, ...msg }); };

// ─── Ayudas ───
const root = () => db.collection("ventra_conecta").doc(SID);
const conv = async (id) => (await root().collection("conversations").doc(id).get()).data() || {};
const msgs = async (id) => (await root().collection("conversations").doc(id).collection("messages").orderBy("at").get()).docs.map((d) => d.data());
const dm = (from, mid, text, attachments) => ({ id: IG, time: Date.now(), messaging: [{ sender: { id: from }, recipient: { id: IG }, timestamp: Date.now(), message: { mid, text, ...(attachments ? { attachments } : {}) } }] });
async function deliver(entry) {
  const writes = await cn.route(db, "ig", entry);
  await Promise.all(writes || []);
}
async function runMid(mid, io = {}) {
  const snap = (await db.collection("ventra_conecta_inbox").where("mid", "==", mid).limit(1).get()).docs[0];
  if (!snap) return { status: "NO ESTÁ" };
  await cn.processInbox(db, snap, { apiKey: "sk-ant-test", notify, bucket, ...io });
  return (await snap.ref.get()).data();
}
const OWNER = { id: "u1", name: "Juan", role: "ADMIN" };
const CAJERA = { id: "u7", name: "Caro", role: "CASHIER" };
const act = (body, actor = OWNER) => owner.ownerAction(db, SID, { ...body, actor }, { apiKey: "sk-ant-test" });
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
const lastText = (req) => { const c = req.messages[req.messages.length - 1].content; return typeof c === "string" ? c : c.filter((b) => b.type === "text").map((b) => b.text).join(""); };

async function wipe(ref) { for (const c of await ref.listCollections()) for (const d of (await c.get()).docs) { await wipe(d.ref); await d.ref.delete(); } }
async function clear() {
  for (const col of ["ventra_conecta", "ventra_conecta_private", "ventra_conecta_accounts", "ventra_conecta_inbox", "ventra_accounts"]) {
    for (const d of (await db.collection(col).get()).docs) { await wipe(d.ref); await d.ref.delete(); }
  }
}

(async () => {
  await clear();
  state.photo = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#d62828" } }).png().toBuffer();
  await db.collection("ventra_accounts").doc(UID).set({ businessName: "Kiosco Mejoras", plan: "full", extras: { conecta: { manual: "on" } } });
  await root().set({
    allowed: true, ownerUid: UID, businessName: "Kiosco Mejoras", info: "Abrimos de 8 a 22.",
    channels: { ig: { connected: true, username: "kiosco_mejoras", accountId: IG, bots: { dm: true, comments: false } } },
  });
  await db.collection("ventra_conecta_private").doc(SID).set({ channels: { ig: { token: "IGTOKEN" + "x".repeat(60), expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + 50 * 864e5) } } });
  await db.collection("ventra_conecta_accounts").doc(`ig_${IG}`).set({ storeId: SID });

  console.log("La IA sabe el día y la hora");
  const at = Date.UTC(2026, 11, 19, 21, 40); // 18:40 en Argentina
  ok(/sábado.*19 de diciembre.*18:40/.test(ai.nowLine(at)), "día y hora de Argentina", ai.nowLine(at));
  const st = ai.stamp([{ role: "user", content: "¿están abiertos?" }], "dm", { nowMs: at });
  ok(typeof st[0].content === "string" && st[0].content.startsWith("[canal: dm · ahora: ") && st[0].content.endsWith("¿están abiertos?"), "va en el último mensaje (las instrucciones siguen cacheadas)", st);
  ok(/si el comercio está abierto/.test(ai.systemFor({ businessName: "X" }, { label: "Instagram" })), "las instrucciones le dicen para qué usarla");
  await deliver(dm("cli1", "mid.h1", "¿hasta qué hora abren hoy?"));
  let out = await runMid("mid.h1");
  ok(out.status === "contestado" && /\[canal: dm · ahora: \S+/.test(lastText(state.aiCalls[state.aiCalls.length - 1])), "la respuesta real lleva la hora", out);

  console.log("Fotos del cliente");
  const aiBefore = state.aiCalls.length;
  await deliver(dm("cli2", "mid.f1", "", [{ type: "image", payload: { url: "https://lookaside.fbsbx.com/foto1" } }]));
  await deliver(dm("cli2", "mid.f2", "¿tienen esto?"));
  // Llegan juntos y se procesan a la vez (como en la nube)
  let out2;
  [out, out2] = await Promise.all([runMid("mid.f1"), runMid("mid.f2")]);
  ok(out.status === "junto con el siguiente" && state.aiCalls.length === aiBefore + 1, "la foto sola espera la pregunta que viene atrás", out);
  let m = await msgs("ig_cli2");
  const pic = (m.find((x) => x.images) || {}).images || [];
  ok(pic.length === 1 && pic[0].path.startsWith(`conecta/${SID}/in/`) && /test-bucket/.test(pic[0].url) && m[0].text === "(mandó una foto)", "la foto queda guardada en la charla", m);
  const saved = stored.get(pic[0] && pic[0].path);
  const meta = saved ? await sharp(saved).metadata() : {};
  ok(meta.format === "jpeg" && meta.width === 1024, "se guarda achicada (1024 px, JPEG)", meta);
  out = out2;
  let req = state.aiCalls[state.aiCalls.length - 1];
  let last = req.messages[req.messages.length - 1].content;
  ok(out.status === "contestado" && Array.isArray(last) && last[0].type === "image" && last[0].source.type === "base64" && /tienen esto/.test(lastText(req)), "la IA ve la foto junto con la pregunta", out);
  ok(/Si el cliente manda una foto, mirala/.test(req.system[0].text), "y sabe qué hacer con una foto");

  await deliver(dm("cli3", "mid.f3", "", [{ type: "image", payload: { url: "https://lookaside.fbsbx.com/foto2" } }]));
  out = await runMid("mid.f3");
  req = state.aiCalls[state.aiCalls.length - 1];
  ok(out.status === "contestado" && Array.isArray(req.messages[req.messages.length - 1].content), "una foto sola también la mira la IA (ya no pasa siempre al dueño)", out);
  await deliver(dm("cli4", "mid.f4", "", [{ type: "image", payload: { url: "https://lookaside.fbsbx.com/vencida" } }]));
  const n4 = state.aiCalls.length;
  out = await runMid("mid.f4");
  ok(out.status === "para el dueño" && state.aiCalls.length === n4 && (await conv("ig_cli4")).needsHuman, "si la foto no se pudo bajar, la ve una persona", out);
  await deliver(dm("cli5", "mid.f5", "", [{ type: "audio", payload: { url: "https://lookaside.fbsbx.com/audio" } }]));
  out = await runMid("mid.f5");
  ok(out.status === "para el dueño", "un audio sigue yendo al dueño", out);
  await deliver(dm("cli6", "mid.f6", "", [{ type: "image", payload: { url: "https://lookaside.fbsbx.com/foto3" } }]));
  out = await runMid("mid.f6", { bucket: null });
  ok(out.status === "contestado" && Array.isArray(state.aiCalls[state.aiCalls.length - 1].messages.slice(-1)[0].content), "sin Storage la IA la mira igual", out);

  console.log("Enseñáselo a la IA");
  let e = await fails(() => act({ action: "teach", q: "¿Tienen cargador de iPhone?", a: "Sí, a $8.000" }, CAJERA));
  ok(e && e.status === 403, "lo enseña el dueño");
  e = await fails(() => act({ action: "teach", q: "", a: "x" }));
  ok(e && e.status === 400, "sin pregunta: error");
  let r = await act({ action: "teach", q: "¿Tienen cargador de iPhone?", a: "Sí, tipo C a $8.000. Pasá cuando quieras." });
  ok(r.learned.length === 1 && r.learned[0].by === "Juan" && r.learned[0].at, "queda guardado con quién y cuándo", r);
  r = await act({ action: "teach", q: "¿tienen cargador de iphone?", a: "Sí, tipo C a $8.500." });
  ok(r.learned.length === 1 && /8\.500/.test(r.learned[0].a), "la misma pregunta se reemplaza (no se repite)", r);
  await act({ action: "teach", q: "¿Aceptan tarjeta?", a: "Sí, débito y crédito." });
  r = await act({ action: "status" });
  ok(r.learned.length === 2, "la app ve lo aprendido", r.learned);
  await deliver(dm("cli7", "mid.t1", "¿tienen cargador?"));
  await runMid("mid.t1");
  const sys = state.aiCalls[state.aiCalls.length - 1].system[0].text;
  ok(/Respuestas que ya dio el comercio/.test(sys) && /tipo C a \$8\.500/.test(sys) && /Aceptan tarjeta/.test(sys), "la IA lo usa para contestar", sys.slice(-400));
  r = await act({ action: "learnedDelete", at: r.learned.find((x) => /tarjeta/.test(x.q)).at });
  ok(r.learned.length === 1 && !/tarjeta/.test(JSON.stringify(r.learned)), "se puede borrar", r);

  console.log("Resumen de la semana");
  await act({ action: "reply", id: "ig_cli4", text: "Hola! ¿Qué necesitabas?" }, CAJERA);
  r = await act({ action: "stats" }, CAJERA);
  ok(r.days.length === 7 && r.days[6].day === new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }), "los últimos 7 días, hoy al final", r.days.map((d) => d.day));
  ok(r.total.ai >= 5 && r.total.toYou === 2 && r.total.byYou === 1 && r.total.in >= r.total.ai + r.total.toYou, "cuenta lo que contestó la IA, lo que pasó y lo que contestó el comercio", r.total);
  ok(r.savedMin === r.total.ai * 2 && r.topics[0] && r.topics[0].t === "precio", "tiempo ahorrado y temas más consultados", r);
  ok(engine.statOf("message", "repetido") === null && engine.statOf("echo", "bot-echo") === null && engine.statOf("comment", "palabra clave") === "ai", "lo repetido y los ecos del bot no cuentan");

  console.log("Recordatorio de charlas que esperan");
  const cfg = (await root().get()).data();
  const noon = Date.UTC(2026, 11, 19, 15, 0); // 12:00 en Argentina
  await root().collection("conversations").doc("ig_cli4").set({ needsHuman: true, status: "open", name: "Marta", needsHumanAt: admin.firestore.Timestamp.fromMillis(noon - 3 * 3600e3) }, { merge: true });
  await root().collection("conversations").doc("ig_cli5").set({ needsHuman: true, status: "open", needsHumanAt: admin.firestore.Timestamp.fromMillis(noon - 30 * 60e3) }, { merge: true });
  notified.length = 0;
  let n = await engine.remindWaiting(db, SID, cfg, notify, noon);
  ok(n === 1 && notified.length === 1 && /Una charla espera/.test(notified[0].title) && /Marta/.test(notified[0].body) && notified[0].convId === "ig_cli4", "avisa la que espera hace más de 2 horas (la de hace 30 min no)", notified);
  n = await engine.remindWaiting(db, SID, cfg, notify, noon + 10 * 60e3);
  ok(n === 0 && notified.length === 1, "no vuelve a avisar la misma");
  await root().collection("conversations").doc("ig_cli4").set({ needsHumanAt: admin.firestore.Timestamp.fromMillis(noon + 5 * 60e3) }, { merge: true });
  n = await engine.remindWaiting(db, SID, cfg, notify, noon + 2.5 * 3600e3);
  ok(n === 2, "si la IA la vuelve a pasar, avisa de nuevo (y suma la otra que ya pasó las 2 horas)", n);
  n = await engine.remindWaiting(db, SID, cfg, notify, Date.UTC(2026, 11, 20, 4, 0)); // 1 de la mañana
  ok(n === 0, "de noche no molesta");

  console.log(`\n${passed} bien, ${failed} mal`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
