// ═══════════════════════════════════════════════════
// Conecta · lo que hace el comercio desde su app (función ventraConecta).
//
// La app lee en vivo su bandeja de Firestore (las reglas la dejan leer) y todo lo que cambia pasa por acá:
// así queda el registro de actividad, se respetan las ventanas de Meta y los tokens nunca salen de la nube.
//
// Quién: la sesión de la nube es la del dueño (todos los equipos del comercio entran con su cuenta); la app manda
// además quién está usando la caja (actor: id, nombre y rol de su usuario de Ventra). Eso decide los permisos de
// pantalla y queda en el registro. Lo que solo puede el dueño (conectar, ajustes, ensayo) pide rol ADMIN.
// ═══════════════════════════════════════════════════
const D = require("./db");
const { channel, CHANNELS } = require("./channels");
const engine = require("./engine");
const actions = require("./actions");
const ai = require("./ai");
const posts = require("./posts");
const premium = require("./premium");
const budget = require("./budget");
const studio = require("./studio");
const profile = require("./profile");

const { ms, TS, FV, bad } = D;
const str = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

/** Quién está usando la app (lo manda la caja). Pura. */
function actorOf(body) {
  const a = (body && body.actor) || {};
  const role = ["ADMIN", "SUPERVISOR", "CASHIER", "OWNER"].includes(a.role) ? a.role : "CASHIER";
  return { id: str(a.id, 60) || "dueño", name: str(a.name, 60) || "Alguien del comercio", role, owner: role === "ADMIN" || role === "OWNER" };
}

/** Respuestas rápidas: atajo (sin barra) y texto. Pura. */
function cleanQuick(q) {
  const shortcut = str(q.shortcut, 24).toLowerCase().replace(/^\//, "").replace(/[^a-z0-9ñáéíóúü_-]/g, "");
  const text = str(q.text, 1000);
  if (!shortcut || !text) throw bad("Poné un atajo y el texto");
  return { shortcut, text };
}

/** Palabras clave de comentarios: comentan la palabra → respuesta pública corta + mensaje privado. Pura. */
function cleanKeywords(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).map((k) => ({
    word: str(k.word, 30).replace(/\s+/g, " "),
    reply: str(k.reply, 300),
    dm: str(k.dm, 900),
    on: k.on !== false,
  })).filter((k) => k.word && k.dm);
}

/** "Enseñáselo a la IA": pregunta del cliente y lo que contestó el comercio. Pura. */
function cleanLesson(body) {
  const q = str(body.q, 300).replace(/\s+/g, " ");
  const a = str(body.a, 800);
  if (!q || !a) throw bad("Escribí la pregunta y la respuesta");
  return { q, a };
}
const MAX_LEARNED = 60;

/** Resumen de los últimos días para la app (stats/{día} que suma engine.stat). Pura salvo la lectura. */
async function weekStats(db, storeId, days = 7, nowMs = Date.now()) {
  const keys = Array.from({ length: days }, (_, i) => D.dayKey(nowMs - (days - 1 - i) * 864e5));
  const col = D.root(db, storeId).collection("stats");
  const snaps = await db.getAll(...keys.map((k) => col.doc(k)));
  const topics = {};
  let orders = 0;
  const list = snaps.map((d, i) => {
    const x = d.data() || {};
    for (const [t, n] of Object.entries(x.topics || {})) topics[t] = (topics[t] || 0) + (Number(n) || 0);
    orders += Number((x.intents || {}).pedido) || 0;
    return { day: keys[i], in: Number(x.in) || 0, ai: Number(x.ai) || 0, toYou: Number(x.toYou) || 0, byYou: Number(x.byYou) || 0 };
  });
  const sum = (k) => list.reduce((a, x) => a + x[k], 0);
  const total = { in: sum("in"), ai: sum("ai"), toYou: sum("toYou"), byYou: sum("byYou"), orders };
  return {
    days: list, total,
    // Cada respuesta de la IA le ahorra al comercio ~2 minutos de leer y contestar
    savedMin: total.ai * 2,
    topics: Object.entries(topics).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t, n]) => ({ t, n })),
  };
}

/** Lo que ve la app del comercio: estado de Conecta y de cada canal (sin tokens). */
function statusOf(storeId, cfg) {
  if (!cfg) return { exists: false, allowed: false, channels: {} };
  const v = actions.view(storeId, cfg);
  return {
    exists: true, allowed: v.allowed, businessName: v.businessName, info: v.info, channels: v.channels,
    ai: cfg.ai || {}, keywords: cfg.keywords || [], team: cfg.team || { seeAll: true },
    learned: (cfg.learned || []).map((x) => ({ q: x.q, a: x.a, at: ms(x.at) || null, by: x.by || null })),
    available: Object.fromEntries(Object.entries(CHANNELS).map(([id, ch]) => [id, { label: ch.label, comments: !!ch.comments, oneTap: !!ch.connectLink }])),
  };
}

/**
 * Acción de la app del comercio sobre su Conecta. auth = { uid } (ya verificado: dueño del storeId).
 * io = { apiKey } para la IA.
 */
async function ownerAction(db, storeId, body, io = {}) {
  const action = String((body || {}).action || "");
  const actor = actorOf(body);
  const by = actor.name;
  const ref = D.root(db, storeId);
  const ownerOnly = () => { if (!actor.owner) throw bad("Eso lo hace el dueño", 403); };
  const user = { email: by };

  if (action === "status") {
    const c = (await ref.get()).data();
    // aiMonth: cuánto usó la IA del cupo del mes (budget.js), para que el dueño sepa por qué le llegan los mensajes
    const b = c ? await budget.state(db, storeId, c) : null;
    return { ...statusOf(storeId, c), premium: c ? await premium.of(db, c) : null, aiMonth: b ? { pct: Math.min(100, Math.round(b.pct * 100)), full: b.left <= 0 } : null };
  }

  const cfg = (await ref.get()).data();
  if (!cfg) throw bad("Conecta todavía no está activado en tu comercio", 404);
  // Todo Conecta es premium (premium.js): sin la prueba, el pago o el regalo de Ventra solo se puede empezar la prueba
  if (action === "premiumTrial") {
    ownerOnly();
    const p = await premium.startTrial(db, cfg);
    await D.logActivity(db, storeId, { by, action: "empezó la prueba gratis de Ventra Conecta" });
    return { premium: p };
  }
  const prem = await premium.of(db, cfg);
  if (!prem.on) throw bad(premium.lockedMessage(prem), 402);
  if (action === "connectLink") {
    ownerOnly();
    return { url: await actions.connectLink(db, storeId, String(body.channel || "ig")) };
  }
  // La IA ya usó todo el cupo del mes (budget.js): ni ensayo ni sugerencias hasta el mes que viene
  const needsBudget = async () => {
    if (!(await budget.left(db, storeId, cfg))) throw bad("La IA ya usó todo lo de este mes. El mes que viene vuelve a andar.", 429);
  };
  const convRef = (id) => ref.collection("conversations").doc(str(id, 200) || "-");
  const getConv = async (id) => {
    const r = convRef(id);
    const c = (await r.get()).data();
    if (!c) throw bad("No está esa charla", 404);
    return { r, c };
  };

  // Estilo propio y publicaciones a mano (studio.js): solo el dueño
  if (studio.ACTIONS.includes(action)) {
    ownerOnly();
    return studio.ownerAction(db, storeId, cfg, action, body, by, { apiKey: io.apiKey, bucket: io.bucket || null, notify: io.notify || null, aiClient: io.aiClient || null });
  }
  // Publicaciones e historias automáticas (posts.js): solo el dueño
  if (posts.ACTIONS.includes(action)) {
    ownerOnly();
    return posts.ownerAction(db, storeId, cfg, action, body, by);
  }

  switch (action) {
    // Lo que la IA sabe sola del comercio (profile.js): se ve en Ajustes y el dueño lo puede actualizar
    case "profile":
      ownerOnly();
      return { profile: cfg.profile || null };
    case "profileRefresh": {
      ownerOnly();
      const p = await profile.refresh(db, storeId, cfg, { sql: io.sql ? io.sql() : null, listProducts: require("../promo-images").listProducts });
      return { profile: p.saved };
    }
    case "reply": {
      if (!cfg.allowed) throw bad("Conecta está pausado en tu comercio", 409);
      const r = await actions.storeAction(db, storeId, { action: "storeReply", id: body.id, text: body.text }, user);
      await engine.stat(db, storeId, "echo", "human").catch(() => {});
      return r;
    }
    // Resumen de la semana (lo ven todos los del comercio)
    case "stats":
      return weekStats(db, storeId, 7);
    // "Enseñáselo a la IA": lo que contestó el comercio, para que la IA lo conteste sola la próxima
    case "teach": {
      ownerOnly();
      const l = cleanLesson(body);
      const prev = (cfg.learned || []).filter((x) => String(x.q).toLowerCase() !== l.q.toLowerCase());
      const learned = [...prev, { ...l, at: TS().now(), by }].slice(-MAX_LEARNED);
      await ref.set({ learned, updatedAt: FV().serverTimestamp() }, { merge: true });
      await D.logActivity(db, storeId, { by, action: "le enseñó una respuesta a la IA", detail: l.q.slice(0, 80) });
      return { learned: learned.map((x) => ({ q: x.q, a: x.a, at: ms(x.at) || null, by: x.by || null })) };
    }
    case "learnedDelete": {
      ownerOnly();
      const at = Number(body.at) || 0;
      const q = str(body.q, 300);
      const learned = (cfg.learned || []).filter((x) => !((at && ms(x.at) === at) || (!at && q && x.q === q)));
      await ref.set({ learned }, { merge: true });
      return { learned: learned.map((x) => ({ q: x.q, a: x.a, at: ms(x.at) || null, by: x.by || null })) };
    }
    case "note": {
      const { r } = await getConv(body.id);
      const text = str(body.text, 2000);
      if (!text) throw bad("Escribí la nota");
      await r.collection("messages").add({ by: "note", who: by, whoId: actor.id, text, at: TS().now() });
      await r.set({ lastNoteAt: TS().now() }, { merge: true });
      await D.logActivity(db, storeId, { by, action: "dejó una nota", convId: r.id });
      return { ok: true };
    }
    case "assign": {
      const { r } = await getConv(body.id);
      const to = body.to && body.to.id ? { id: str(body.to.id, 60), name: str(body.to.name, 60) || "Alguien" } : null;
      await r.set({ assignee: to, assignedAt: TS().now(), updatedAt: FV().serverTimestamp() }, { merge: true });
      await D.logActivity(db, storeId, { by, action: to ? `le asignó la charla a ${to.name}` : "dejó la charla sin asignar", convId: r.id });
      return { assignee: to };
    }
    case "close":
    case "reopen": {
      const { r } = await getConv(body.id);
      const closed = action === "close";
      // Cerrada: sale de "sin contestar". Si el cliente vuelve a escribir, se abre sola (engine.onMessage)
      await r.set(closed ? { status: "closed", needsHuman: false, unread: 0, closedAt: TS().now() } : { status: "open", closedAt: null }, { merge: true });
      await D.logActivity(db, storeId, { by, action: closed ? "cerró la charla" : "volvió a abrir la charla", convId: r.id });
      return { status: closed ? "closed" : "open" };
    }
    case "read": {
      const { r } = await getConv(body.id);
      await r.set({ unread: 0 }, { merge: true });
      return { ok: true };
    }
    case "state":
      return actions.storeAction(db, storeId, { action: "storeThreadState", id: body.id, done: !!body.done, toBot: !!body.toBot, botOff: !!body.botOff }, user);
    case "quickSave": {
      ownerOnly();
      const q = cleanQuick(body);
      const col = ref.collection("quickReplies");
      const dup = await col.where("shortcut", "==", q.shortcut).limit(2).get();
      const id = str(body.id, 60);
      if (dup.docs.some((d) => d.id !== id)) throw bad(`Ya hay una respuesta con el atajo /${q.shortcut}`, 409);
      const doc = id ? col.doc(id) : col.doc();
      await doc.set({ ...q, updatedAt: TS().now(), by }, { merge: true });
      return { id: doc.id, ...q };
    }
    case "quickDelete":
      ownerOnly();
      await ref.collection("quickReplies").doc(str(body.id, 60) || "-").delete();
      return { ok: true };
    case "settings": {
      ownerOnly();
      const patch = { updatedAt: FV().serverTimestamp() };
      const what = [];
      if (body.info != null) { patch.info = str(body.info, 6000); patch.infoAt = TS().now(); what.push("lo que sabe la IA"); }
      if (body.ai) { patch.ai = { ...(cfg.ai || {}), name: str(body.ai.name, 30) }; what.push("el nombre de la asistente"); }
      if (body.keywords) {
        patch.keywords = cleanKeywords(body.keywords);
        // Recién cargadas: se contestan los comentarios desde ahora, no los de antes
        const had = (cfg.keywords || []).some((k) => k.on !== false);
        if (!had && patch.keywords.some((k) => k.on)) patch.keywordsSince = TS().now();
        what.push("las palabras clave");
      }
      if (body.team) { patch.team = { seeAll: body.team.seeAll !== false }; what.push("lo que ve el equipo"); }
      await ref.set(patch, { merge: true });
      if (body.bots) await actions.storeAction(db, storeId, { action: "storeBots", channel: body.channel || "ig", dm: !!body.bots.dm, comments: !!body.bots.comments }, user);
      if (what.length) await D.logActivity(db, storeId, { by, action: `cambió ${what.join(", ")}` });
      return statusOf(storeId, (await ref.get()).data());
    }
    // Chat de ensayo: el dueño le escribe como si fuera un cliente. No sale nada ni se guarda la charla.
    case "testChat": {
      ownerOnly();
      const chId = String(body.channel || "ig");
      const ch = channel(chId);
      const history = ai.historyFrom((Array.isArray(body.messages) ? body.messages : []).slice(-20).map((m) => ({ by: m.by === "user" ? "user" : "bot", text: str(m.text, 1000), at: Date.now() })));
      if (!history.length) throw bad("Escribí un mensaje de prueba");
      await needsBudget();
      const out = await ai.aiReply(io.apiKey, cfg, { label: ch.label, account: ch.handle(engine.chCfgOf(cfg, chId)), markdown: ch.markdown, comments: ch.comments }, "dm", history,
        { searchProducts: require("./catalog").searcher(db, storeId, cfg, { getSql: io.sql || null }) });
      await budget.charge(db, storeId, cfg, out.cost, "testReplies", { notify: io.notify || null });
      return { action: out.action, text: out.action === "handoff" && !out.text ? engine.HANDOFF_NOTICE : out.text, topic: out.topic, intent: out.intent };
    }
    case "suggest": {
      const { r, c } = await getConv(body.id);
      if (c.comment) throw bad("Los comentarios se contestan desde la publicación");
      const ch = channel(c.channel);
      const history = ai.historyFrom(await engine.recentMessages(r));
      if (!history.length) throw bad("Todavía no hay nada que contestar");
      await needsBudget();
      const out = await ai.suggest(io.apiKey, cfg, { label: ch.label, account: ch.handle(engine.chCfgOf(cfg, c.channel)), markdown: ch.markdown, comments: false }, history);
      await budget.charge(db, storeId, cfg, out.cost, "suggestions", { notify: io.notify || null });
      return { text: out.text };
    }
    case "disconnect":
      ownerOnly();
      return actions.storeAction(db, storeId, { action: "storeDisconnect", channel: body.channel || "ig" }, user);
    case "activity": {
      ownerOnly();
      return actions.storeAction(db, storeId, { action: "storeActivity", limit: body.limit }, user);
    }
    default:
      throw bad("Acción desconocida");
  }
}

module.exports = { ownerAction, actorOf, cleanKeywords, cleanQuick, cleanLesson, statusOf, weekStats };
