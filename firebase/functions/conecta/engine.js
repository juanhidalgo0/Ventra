// ═══════════════════════════════════════════════════
// Conecta · motor: lo que entra de cualquier canal (mensajes, ecos, comentarios) y lo que contesta la IA.
// No sabe de qué canal viene nada: habla con el canal por su adaptador (channels/).
//
// Reglas que vienen del bot de Instagram por comercio (18/12):
//   - ráfagas: espera unos segundos y contesta el último mensaje, con todo junto;
//   - eco: lo que salió de la cuenta y no lo mandó Conecta lo escribió el dueño desde el celular → el bot se calla 12 h;
//   - respuestas automáticas del canal (saludo, respuestas guardadas) se reconocen porque salen pegadas al mensaje;
//   - pasar a una persona: aviso al celular del dueño (uno por charla por hora) y el bot se calla un día;
//   - tope de gasto de IA por comercio y por mes;
//   - fotos del cliente: se bajan al toque (el link de Meta vence), quedan en la charla y la IA las mira;
//   - números del día para el resumen de la semana (stats/{día}) y recordatorio de charlas que esperan.
// ═══════════════════════════════════════════════════
const logger = require("firebase-functions/logger");
const D = require("./db");
const { CHANNELS } = require("./channels");
const ai = require("./ai");
const premium = require("./premium");
const catalog = require("./catalog");
const budget = require("./budget");
const { onlyEmoji, onlyMentions } = require("./text");

const { ms, TS, FV, DAY } = D;

const LIMITS = {
  burstWaitMs: 8000,
  dmPerThreadDay: 20,
  commentsPerDay: 80,
  historyMessages: 20,
  /** Fotos del cliente que se guardan y mira la IA (por mensaje y por respuesta) */
  photos: 3,
  /** Una charla que espera a una persona hace tanto: recordatorio al dueño (una vez, en horario razonable) */
  remindAfterMs: 2 * 3600e3,
  /** Pasó a una persona: el bot no contesta esa charla por un día */
  handoffPauseMs: DAY,
  /** Alguien del comercio contestó: el bot se calla 12 h en esa charla */
  humanPauseMs: 12 * 3600e3,
  autoReplyMs: 10e3,
  commentMediaDays: 21,
  commentMaxAgeMs: 3 * DAY,
  /** Tope de gasto de IA por comercio y por mes (US$), si el comercio no tiene otro (budget.js) */
  monthlyBudgetUsd: budget.DEFAULT_CAP_USD,
};

const HANDOFF_NOTICE = "Ya se lo pasé a alguien del comercio y te contesta por este mismo chat 🙌";
const THANKS = ["¡Gracias! 💚", "🙌", "¡Gracias por estar! 💚", "¡Qué lindo! Gracias 🙌"];
const MENTION_THANKS = "¡Gracias por la mención! 💚";
const sleep = (n) => new Promise((r) => setTimeout(r, n));

const chCfgOf = (cfg, chId) => ((cfg && cfg.channels) || {})[chId] || {};
const secretOf = (secrets, chId) => ((secrets && secrets.channels) || {})[chId] || {};
/** ¿Atiende Conecta este canal del comercio? (habilitado por Ventra o pago, canal conectado y con token) */
const active = (cfg, chId, secret) => !!(cfg && cfg.allowed && chCfgOf(cfg, chId).connected && secret && secret.token);

// ─── Webhook ───

/** Evento normalizado de un canal → documento de la bandeja de entrada. create() falla si ya estaba: nada se procesa dos veces. */
function toInbox(db, storeId, chId, account, ev) {
  const id = ev.kind === "comment" ? `${chId}c_${storeId}_${ev.commentId}` : `${chId}m_${D.hash(ev.mid)}`;
  return db.collection(D.INBOX).doc(id).create({
    ...ev, storeId, ch: chId, account: String(account),
    at: TS().fromMillis(ev.at || Date.now()),
    createdAt: FV().serverTimestamp(),
  });
}

/**
 * Entrada de un webhook: si la cuenta es de un comercio conectado a Conecta, devuelve las escrituras a la
 * bandeja de entrada; si no, null (sigue como antes, por ejemplo al bot de Ventra).
 */
async function route(db, chId, entry) {
  const ch = CHANNELS[chId];
  if (!ch) return null;
  const storeId = await D.storeOfAccount(db, chId, String(entry.id || ""));
  if (!storeId) return null;
  const { account, events } = ch.parseEntry(entry);
  return events
    .filter((ev) => !(ev.kind === "comment" && ev.fromId === account))
    .map((ev) => toInbox(db, storeId, chId, account, ev));
}

// ─── Procesar lo que entró ───

/** Se ejecuta por cada documento nuevo de ventra_conecta_inbox. notify(ownerUid, { title, body, storeId }) avisa al dueño. */
async function processInbox(db, snap, { apiKey, notify = null, getSql = null, bucket = null }) {
  const item = snap.data();
  const done = async (status, extra = {}) => {
    await snap.ref.set({ status, ...extra, processedAt: FV().serverTimestamp() }, { merge: true });
    await stat(db, item.storeId, item.kind, status, extra).catch((err) => logger.warn("Conecta: números del día", err.message));
  };
  const ch = CHANNELS[item.ch];
  if (!ch) return done("ignorado", { why: "canal desconocido" });
  const [c, p] = await Promise.all([D.root(db, item.storeId).get(), D.priv(db, item.storeId).get()]);
  const cfg = c.data() || {};
  const secret = secretOf(p.data(), item.ch);
  if (!active(cfg, item.ch, secret)) return done("off", { why: !cfg.allowed ? "Conecta no habilitado" : `${ch.label} sin conectar` });
  if (!(await premium.of(db, cfg)).on) return done("off", { why: "sin la premium de Conecta" });
  // La IA busca en todos los productos del comercio (catalog.js)
  const searchProducts = catalog.searcher(db, item.storeId, cfg, { getSql });
  const ctx = { db, item, cfg, ch, chCfg: chCfgOf(cfg, item.ch), secret, storeId: item.storeId, apiKey, notify, done, searchProducts, bucket, pics: [] };
  if (item.kind === "echo") return onEcho(ctx);
  if (item.kind === "message") return onMessage(ctx);
  if (item.kind === "comment") return onComment(ctx);
  return done("ignorado");
}

/** Campos de la charla que se ponen al crearla (o si faltan). */
function convBase(item, c) {
  return {
    channel: item.ch, account: item.account, peer: item.peer,
    contactId: c.contactId || D.convIdOf(item.ch, item.peer),
    ...(c.createdAt ? {} : { createdAt: FV().serverTimestamp(), status: "open" }),
  };
}
/** El contacto de una charla: uno por identidad hasta que se unan (etapa 3). */
function contactPatch(item, exists) {
  return {
    identities: { [item.ch]: item.peer },
    keys: FV().arrayUnion(`${item.ch}:${item.peer}`),
    channels: FV().arrayUnion(item.ch),
    lastActivityAt: item.at,
    ...(exists ? {} : { createdAt: FV().serverTimestamp(), source: { channel: item.ch } }),
  };
}
const preview = (text) => String(text || "").slice(0, 200);

// ─── Números del día (resumen de la semana en la app) ───

/** Qué cuenta cada resultado. Pura. */
function statOf(kind, status) {
  if (kind === "echo") return status === "human" ? "byYou" : null;
  if (!["message", "comment"].includes(kind) || ["repetido", "off", "ignorado"].includes(status)) return null;
  if (["contestado", "agradecido", "palabra clave", "palabra clave sin privado"].includes(status)) return "ai";
  if (["derivado", "para el dueño"].includes(status)) return "toYou";
  return "in";
}
/** Suma al día: mensajes recibidos, los que contestó la IA, los que pasó, lo que querían y de qué hablaron. */
async function stat(db, storeId, kind, status, extra = {}) {
  const what = statOf(kind, status);
  if (!what || !storeId) return;
  const inc = FV().increment(1);
  const patch = what === "byYou" ? { byYou: inc } : { in: inc, ...(what !== "in" ? { [what]: inc } : {}) };
  if (extra.intent && what !== "byYou") patch.intents = { [String(extra.intent).slice(0, 20)]: inc };
  const topic = String(extra.topic || "").toLowerCase().trim().slice(0, 30);
  if (topic && what !== "byYou") patch.topics = { [topic]: inc };
  await D.root(db, storeId).collection("stats").doc(D.dayKey()).set(patch, { merge: true });
}

// ─── Fotos del cliente ───

/** Baja una foto del cliente y la achica (para guardarla y para la IA). null si no se pudo. */
async function fetchPhoto(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15e3) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 12 * 1024 * 1024) return null;
    const sharp = require("sharp");
    return await sharp(buf).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  } catch {
    return null;
  }
}
/** Las fotos del mensaje: se bajan ya y, si hay dónde, se guardan para verlas en la charla. [{ url, path }] y ctx.pics con los bytes. */
async function keepPhotos(ctx) {
  const { item, bucket, storeId } = ctx;
  const out = [];
  const urls = (item.images || []).slice(0, LIMITS.photos);
  for (let i = 0; i < urls.length; i++) {
    const jpg = await fetchPhoto(urls[i]);
    if (!jpg) continue;
    const path = `conecta/${storeId}/in/${D.hash(item.mid).slice(0, 16)}_${i}.jpg`;
    ctx.pics.push({ path, jpg });
    if (!bucket) { out.push({ url: null, path }); continue; }
    const url = await require("./studio").upload(bucket, path, jpg).catch(() => null);
    out.push({ url, path });
  }
  return out;
}
/** Fotos que mandó el cliente desde la última respuesta (las de los mensajes que se juntaron), para la IA. */
async function burstPhotos(ctx, recent) {
  const paths = [];
  for (let i = recent.length - 1; i >= 0 && recent[i].by === "user"; i--) {
    for (const im of recent[i].images || []) if (im && im.path) paths.unshift(im.path);
  }
  const out = [];
  for (const path of paths.slice(-LIMITS.photos)) {
    const mine = ctx.pics.find((p) => p.path === path);
    let jpg = mine ? mine.jpg : null;
    if (!jpg && ctx.bucket) jpg = await ctx.bucket.file(path).download().then((r) => r[0], () => null);
    if (jpg) out.push({ mediaType: "image/jpeg", data: jpg.toString("base64") });
  }
  return out;
}

/** Mensaje que salió de la cuenta: si no lo mandó Conecta, lo escribió el dueño desde el celular y el bot se calla. */
async function onEcho(ctx) {
  const { db, item, storeId, done } = ctx;
  if ((item.attachments || []).includes("template")) return done("bot-echo");
  if (await D.wasSent(db, storeId, item.text)) return done("bot-echo");
  const ref = D.convRef(db, storeId, D.convIdOf(item.ch, item.peer));
  const mRef = ref.collection("messages").doc(`out_${D.hash(item.mid)}`);
  const r = await db.runTransaction(async (tx) => {
    const c = (await tx.get(ref)).data() || {};
    if ((c.botMids || []).includes(item.mid)) return "bot-echo";
    // Respuesta automática del canal (saludo, respuestas guardadas): sale pegada al mensaje del cliente
    const auto = !!c.lastInboundAt && Math.abs(ms(item.at) - ms(c.lastInboundAt)) < LIMITS.autoReplyMs;
    const text = item.text || "(adjunto)";
    tx.set(mRef, { by: auto ? "auto" : "human", via: "celular", text, attachments: item.attachments || [], mid: item.mid, at: item.at });
    tx.set(ref, {
      ...convBase(item, c),
      last: { by: auto ? "auto" : "human", text: preview(text), at: item.at },
      ...(auto ? {} : { pausedUntil: TS().fromMillis(Date.now() + LIMITS.humanPauseMs), needsHuman: false, unread: 0 }),
      updatedAt: FV().serverTimestamp(),
    }, { merge: true });
    return auto ? "auto-reply" : "human";
  });
  if (r === "human") await D.logActivity(db, storeId, { by: "dueño (celular)", action: "contestó desde el celular", convId: ref.id, channel: item.ch });
  return done(r);
}

/** ¿Puede contestar el bot en esta charla? "" o el motivo. Pura. */
function botCan(chCfg, c, nowMs = Date.now()) {
  if (!(chCfg.bots || {}).dm) return "bot apagado";
  if (c.botOff) return "bot apagado en la charla";
  if (ms(c.pausedUntil) > nowMs) return "en pausa";
  if (c.day === D.dayKey(nowMs) && (c.repliesToday || 0) >= LIMITS.dmPerThreadDay) return "tope del día";
  return "";
}

/** Manda un mensaje del bot en la charla y lo anota. */
async function botSay(ctx, ref, peer, text, patch = {}) {
  const { db, ch, secret, storeId } = ctx;
  const body = ch.clip(text);
  await D.markSent(db, storeId, body);
  const r = await ch.send(secret, peer, body);
  await db.runTransaction(async (tx) => {
    const c = (await tx.get(ref)).data() || {};
    const today = D.dayKey();
    tx.set(ref.collection("messages").doc(r.id ? `bot_${D.hash(r.id)}` : `bot_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`), { by: "bot", text: body, mid: r.id || null, at: TS().now() });
    tx.set(ref, {
      last: { by: "bot", text: preview(body), at: TS().now() }, lastBotAt: TS().now(),
      botMids: (c.botMids || []).concat(r.id ? [r.id] : []).slice(-20),
      day: today, repliesToday: (c.day === today ? c.repliesToday || 0 : 0) + 1,
      ...patch,
      updatedAt: FV().serverTimestamp(),
    }, { merge: true });
  });
  return r;
}

const budgetLeft = (db, storeId, cfg) => budget.left(db, storeId, cfg);
/** Gasto de la IA: suma al mes y avisa al dueño al 80% y al tope (budget.js) */
const charge = (ctx, cost, field) => budget.charge(ctx.db, ctx.storeId, ctx.cfg, cost, field, { notify: ctx.notify });

/** Últimos mensajes de la charla (del más viejo al más nuevo) */
async function recentMessages(ref, n = LIMITS.historyMessages) {
  const snap = await ref.collection("messages").orderBy("at", "desc").limit(n).get();
  return snap.docs.map((d) => d.data()).reverse();
}

async function onMessage(ctx) {
  const { db, item, cfg, ch, chCfg, storeId, apiKey, done } = ctx;
  const ref = D.convRef(db, storeId, D.convIdOf(item.ch, item.peer));
  const cRef = D.contactRef(db, storeId, D.convIdOf(item.ch, item.peer));
  const media = (item.attachments || []).filter((a) => ch.MEDIA.includes(a));
  const photos = await keepPhotos(ctx);
  const text = item.text || (media.includes("story_mention") ? "(te mencionó en su historia)" : photos.length ? (photos.length > 1 ? "(mandó fotos)" : "(mandó una foto)") : media.length ? "(mandó un adjunto)" : "");
  const shown = (item.storyReply ? "(respondió una historia) " : "") + text;
  const fresh = await db.runTransaction(async (tx) => {
    const mRef = ref.collection("messages").doc(`in_${D.hash(item.mid)}`);
    const [cs, ms_, ks] = await tx.getAll(ref, mRef, cRef);
    if (ms_.exists) return false;
    const c = cs.data() || {};
    const newer = ms(item.at) >= ms(c.lastInboundAt);
    tx.set(mRef, { by: "user", text: shown, attachments: media, ...(photos.length ? { images: photos } : {}), mid: item.mid, at: item.at });
    tx.set(ref, {
      ...convBase(item, c),
      status: "open", unread: FV().increment(1),
      // Si se procesan desordenados, manda el más nuevo: ese es el que se contesta
      ...(newer ? {
        last: { by: "user", text: preview(shown), at: item.at },
        lastInboundAt: item.at, lastInboundMid: item.mid,
        windowEndsAt: TS().fromMillis(ms(item.at) + ch.windowMs),
      } : {}),
      updatedAt: FV().serverTimestamp(),
    }, { merge: true });
    tx.set(cRef, contactPatch(item, ks.exists), { merge: true });
    return true;
  });
  if (!fresh) return done("repetido");
  await fillProfile(ctx, ref, cRef);

  // Espera por si manda varios mensajes seguidos: contesta el último, con todo junto
  await sleep(LIMITS.burstWaitMs);
  let c = (await ref.get()).data() || {};
  if (c.lastInboundMid !== item.mid) return done("junto con el siguiente");
  const why = botCan(chCfg, c);
  if (why) return done("sin respuesta", { why });

  // Mención en una historia: se agradece sin IA
  if (!item.text && media.length === 1 && media[0] === "story_mention") {
    await botSay(ctx, ref, item.peer, MENTION_THANKS);
    return done("agradecido");
  }
  // Las fotos que mandó desde la última respuesta: la IA las mira
  const recent = await recentMessages(ref);
  const images = await burstPhotos(ctx, recent);
  // Audio, video o archivo sin texto (o una foto que no se pudo bajar): lo ve una persona
  if (!item.text && media.length && !images.length) {
    await ref.set({ needsHuman: true, needsHumanWhy: "Mandó un adjunto", needsHumanAt: TS().now() }, { merge: true });
    await alert(ctx, ref, c, `Te mandaron un adjunto por ${ch.label}`);
    return done("para el dueño", { why: "adjunto" });
  }
  // Sin cupo de IA este mes: la charla pasa al dueño (el cliente recibe un aviso fijo, sin IA)
  if (!(await budgetLeft(db, storeId, cfg))) {
    await botSay(ctx, ref, item.peer, HANDOFF_NOTICE, {
      needsHuman: true, needsHumanWhy: "La IA llegó al tope del mes", needsHumanAt: TS().now(),
      pausedUntil: TS().fromMillis(Date.now() + LIMITS.handoffPauseMs),
    });
    c = (await ref.get()).data() || {};
    await alert(ctx, ref, c, `Te escribieron por ${ch.label}: contestá vos (la IA llegó al tope del mes)`);
    return done("para el dueño", { why: "tope de gasto del mes" });
  }

  const history = ai.historyFrom(recent);
  if (!history.length) return done("sin respuesta", { why: "sin texto" });
  const channel = { label: ch.label, account: ch.handle(chCfg), markdown: ch.markdown, comments: ch.comments };
  const out = await ai.aiReply(apiKey, cfg, channel, "dm", history, { searchProducts: ctx.searchProducts, images });
  await charge(ctx, out.cost, out.action === "reply" ? "dmReplies" : null);
  if (out.action === "skip") return done("salteado", { topic: out.topic, intent: out.intent });
  if (out.action === "handoff") {
    await botSay(ctx, ref, item.peer, out.text || HANDOFF_NOTICE, {
      needsHuman: true, needsHumanWhy: out.topic || "Consulta", needsHumanAt: TS().now(),
      pausedUntil: TS().fromMillis(Date.now() + LIMITS.handoffPauseMs),
      lastIntent: out.intent,
    });
    c = (await ref.get()).data() || {};
    await alert(ctx, ref, c, out.intent === "pedido" ? `Quiere hacer un pedido por ${ch.label}` : out.intent === "reclamo" ? `Un reclamo por ${ch.label}` : `Una consulta por ${ch.label} para vos`);
    await D.logActivity(db, storeId, { by: "bot", action: "pasó a una persona", convId: ref.id, channel: item.ch, detail: out.topic || null });
    return done("derivado", { topic: out.topic, intent: out.intent });
  }
  await botSay(ctx, ref, item.peer, out.text, { lastIntent: out.intent, lastTopic: out.topic });
  return done("contestado", { topic: out.topic, intent: out.intent });
}

/** La primera vez que escribe: nombre, usuario y foto del cliente para la bandeja (una sola vez; si falla, sigue sin nombre). */
async function fillProfile(ctx, ref, cRef) {
  const { ch, secret } = ctx;
  if (!ch.profile) return;
  const c = (await ref.get()).data() || {};
  if (c.profileTried) return;
  await ref.set({ profileTried: true }, { merge: true });
  const p = await ch.profile(secret, ctx.item.peer).catch(() => null);
  if (!p || (!p.name && !p.username)) return;
  const who = { name: p.name || null, username: p.username || c.username || null, pic: p.pic || null };
  await Promise.all([ref.set(who, { merge: true }), cRef.set(who, { merge: true })]);
}

/** Aviso al celular del dueño del comercio (uno por charla cada hora). */
async function alert(ctx, ref, c, title) {
  const { notify, cfg, storeId } = ctx;
  if (!notify || !cfg.ownerUid) return;
  if (Date.now() - ms(c.alertedAt) < 3600e3) return;
  const last = c.last && c.last.by === "user" ? c.last.text : null;
  await notify(cfg.ownerUid, { title, body: last ? String(last).slice(0, 200) : "Entrá a ver el chat", storeId, convId: ref.id })
    .catch((err) => logger.warn("Conecta: aviso", err.message));
  await ref.set({ alertedAt: TS().now() }, { merge: true });
}

/** La charla privada que nace de un comentario: queda con el comentario y la respuesta del bot. */
async function saveCommentDm(ctx, r, dm) {
  const { db, item, storeId } = ctx;
  const peerItem = { ...item, peer: r.peer };
  const ref = D.convRef(db, storeId, D.convIdOf(item.ch, r.peer));
  const prev = (await ref.get()).data() || {};
  const batch = db.batch();
  // La respuesta va siempre después del comentario (aunque el reloj del canal ande adelantado)
  const botAt = TS().fromMillis(Math.max(Date.now(), ms(item.at) + 1));
  batch.set(ref.collection("messages").doc(`cm_${D.hash(item.commentId)}`), { by: "user", text: `(comentó en una publicación) ${item.text}`, at: item.at });
  batch.set(ref.collection("messages").doc(r.id ? `bot_${D.hash(r.id)}` : `bot_cm_${D.hash(item.commentId)}`), { by: "bot", text: dm, mid: r.id || null, at: botAt });
  batch.set(ref, {
    ...convBase(peerItem, prev), username: item.username || null, fromComment: true, status: "open",
    botMids: (prev.botMids || []).concat(r.id ? [r.id] : []).slice(-20),
    last: { by: "bot", text: preview(dm), at: botAt },
    updatedAt: FV().serverTimestamp(),
  }, { merge: true });
  batch.set(D.contactRef(db, storeId, D.convIdOf(item.ch, r.peer)), { ...contactPatch(peerItem, false), username: item.username || null }, { merge: true });
  await batch.commit();
}

/** Sin tildes ni mayúsculas, para comparar palabras. Pura. */
const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** La palabra clave que comentaron (la primera que aparezca como palabra suelta), o null. Pura. */
function keywordFor(keywords, text) {
  const t = ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return (keywords || []).find((k) => k && k.on !== false && k.word && k.dm && t.includes(` ${fold(k.word).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `)) || null;
}

/** Comentaron una palabra clave: respuesta pública corta + mensaje privado con lo que cargó el dueño. Sin IA. */
async function onKeyword(ctx, kw) {
  const { db, item, ch, secret, storeId, done } = ctx;
  const today = D.dayKey();
  const usage = D.usageRef(db, storeId);
  const used = ((await usage.get()).data() || {})[`c_${item.ch}_${today}`] || 0;
  if (used >= LIMITS.commentsPerDay) return done("sin respuesta", { why: "tope del día" });
  if (kw.reply) await ch.replyComment(secret, item.replyTo, kw.reply).catch((err) => logger.warn("Conecta: respuesta a la palabra clave", err.message));
  const dm = ch.clip(kw.dm);
  await D.markSent(db, storeId, dm);
  const r = await ch.privateReply(secret, item.commentId, dm).catch((err) => { logger.warn("Conecta: privado de la palabra clave", err.message); return null; });
  if (r && r.peer) await saveCommentDm(ctx, r, dm);
  await usage.set({ [`c_${item.ch}_${today}`]: FV().increment(1), keywordReplies: FV().increment(1) }, { merge: true });
  return done(r && r.peer ? "palabra clave" : "palabra clave sin privado", { word: kw.word });
}

async function onComment(ctx) {
  const { db, item, cfg, ch, chCfg, secret, storeId, apiKey, done } = ctx;
  // Palabra clave ("comentá PRECIO"): anda aunque la IA no conteste comentarios
  const kw = ch.comments ? keywordFor(cfg.keywords, item.text) : null;
  if (kw) return onKeyword(ctx, kw);
  if (!ch.comments || !(chCfg.bots || {}).comments) return done("sin respuesta", { why: "comentarios apagados" });
  if (onlyMentions(item.text)) return done("salteado", { why: "etiquetas" });
  const today = D.dayKey();
  const usage = D.usageRef(db, storeId);
  const used = ((await usage.get()).data() || {})[`c_${item.ch}_${today}`] || 0;
  if (used >= LIMITS.commentsPerDay) return done("sin respuesta", { why: "tope del día" });
  const count = () => usage.set({ [`c_${item.ch}_${today}`]: FV().increment(1) }, { merge: true });

  if (onlyEmoji(item.text)) {
    await ch.replyComment(secret, item.replyTo, THANKS[Math.floor(Math.random() * THANKS.length)]);
    await count();
    return done("agradecido");
  }
  if (!(await budgetLeft(db, storeId, cfg))) return done("sin respuesta", { why: "tope de gasto del mes" });
  const context = item.caption ? `[publicación: ${String(item.caption).slice(0, 600)}]\n` : "";
  const channel = { label: ch.label, account: ch.handle(chCfg), markdown: ch.markdown, comments: true };
  const out = await ai.aiReply(apiKey, cfg, channel, "comment", [{ role: "user", content: `${context}@${item.username || "alguien"} comentó: ${item.text}` }], { searchProducts: ctx.searchProducts });
  await charge(ctx, out.cost, out.action === "skip" ? null : "commentReplies");
  if (out.action === "skip" || !out.text) return done("salteado", { topic: out.topic, intent: out.intent });
  await ch.replyComment(secret, item.replyTo, out.text);
  await count();
  if (out.dm) {
    // Respuesta privada al comentario; la charla sigue por privado
    const dm = ch.clip(out.dm);
    await D.markSent(db, storeId, dm);
    const r = await ch.privateReply(secret, item.commentId, dm).catch((err) => { logger.warn("Conecta: no salió el privado", err.message); return null; });
    if (r && r.peer) await saveCommentDm(ctx, r, dm);
  }
  if (out.action === "handoff") {
    const ref = D.convRef(db, storeId, D.commentConvId(item.ch, item.commentId));
    await ref.set({
      channel: item.ch, comment: true, commentId: item.commentId, username: item.username || null,
      needsHuman: true, needsHumanWhy: out.topic || "Comentario", needsHumanAt: TS().now(), status: "open",
      last: { by: "user", text: preview(item.text), at: item.at }, createdAt: FV().serverTimestamp(), updatedAt: FV().serverTimestamp(),
    }, { merge: true });
    await ref.collection("messages").doc("comment").set({ by: "user", text: item.text, at: item.at });
  }
  return done(out.action === "handoff" ? "derivado" : "contestado", { topic: out.topic, intent: out.intent });
}

// ─── Cada 5 minutos: tokens y comentarios ───

async function refreshToken(db, storeId, chId, ch, secret) {
  if (!ch.refresh) return "no hace falta";
  const now = Date.now();
  if (ms(secret.expiresAt) - now > ch.refreshBeforeMs) return "vigente";
  if (now - ms(secret.refreshTriedAt) < DAY) return "esperando";
  await D.priv(db, storeId).set({ channels: { [chId]: { refreshTriedAt: TS().now() } } }, { merge: true });
  const r = await ch.refresh(secret);
  const expiresAt = TS().fromMillis(r.expiresAt);
  await D.priv(db, storeId).set({ channels: { [chId]: { token: r.token, expiresAt, refreshedAt: TS().now() } } }, { merge: true });
  await D.root(db, storeId).update({ [`channels.${chId}.expiresAt`]: expiresAt });
  return "renovado";
}

const activeKeywords = (cfg) => (cfg.keywords || []).some((k) => k && k.on !== false && k.word && k.dm);

async function pollComments(db, storeId, chId, ch, cfg, secret) {
  const chCfg = chCfgOf(cfg, chId);
  const ai = !!(chCfg.bots || {}).comments;
  if (!ch.newComments || !chCfg.accountId || (!ai && !activeKeywords(cfg))) return "apagado";
  // Desde que se prendió la IA de comentarios o se cargaron palabras clave: los comentarios viejos no se contestan
  const from = ai ? ms(chCfg.commentsSince) : ms(cfg.keywordsSince);
  const sinceMs = Math.max(from, Date.now() - LIMITS.commentMaxAgeMs);
  const { comments, counts } = await ch.newComments(secret, chCfg, { sinceMs, mediaDays: LIMITS.commentMediaDays });
  let found = 0;
  for (const ev of comments) {
    if (ch.ownComment(chCfg, ev)) continue;
    if (await toInbox(db, storeId, chId, chCfg.accountId, ev).then(() => true, () => false)) found++;
  }
  const prev = chCfg.commentCounts || {};
  const changed = JSON.stringify(Object.entries(counts).sort()) !== JSON.stringify(Object.entries(prev).sort());
  if (changed || Date.now() - ms(chCfg.commentsCheckedAt) > 3600e3) {
    await D.root(db, storeId).update({ [`channels.${chId}.commentCounts`]: counts, [`channels.${chId}.commentsCheckedAt`]: TS().now() });
  }
  return `${found} nuevos`;
}

/** Hora de Argentina (0-23). Pura. */
const hourAR = (nowMs = Date.now()) => Number(new Date(nowMs).toLocaleString("en-US", { timeZone: "America/Argentina/Buenos_Aires", hour: "numeric", hour12: false })) % 24;

/**
 * Charlas que esperan a una persona hace más de 2 horas: un recordatorio al celular del dueño (uno por charla y por
 * vez que la IA la pasó), solo de 9 a 22. Devuelve cuántas recordó.
 */
async function remindWaiting(db, storeId, cfg, notify, nowMs = Date.now()) {
  if (!notify || !cfg.ownerUid) return 0;
  const h = hourAR(nowMs);
  if (h < 9 || h >= 22) return 0;
  const snap = await D.root(db, storeId).collection("conversations").where("needsHuman", "==", true).limit(50).get();
  const due = snap.docs.filter((d) => {
    const c = d.data();
    const at = ms(c.needsHumanAt);
    return c.status !== "closed" && at && nowMs - at > LIMITS.remindAfterMs && ms(c.remindedAt) < at;
  });
  if (!due.length) return 0;
  const names = due.map((d) => { const c = d.data(); return c.name || (c.username ? `@${c.username}` : null); }).filter(Boolean);
  const n = due.length;
  await notify(cfg.ownerUid, {
    title: n === 1 ? "Una charla espera tu respuesta" : `${n} charlas esperan tu respuesta`,
    body: names.length ? `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` y ${names.length - 3} más` : ""}: la IA te las pasó hace más de 2 horas.` : "La IA te las pasó hace más de 2 horas.",
    storeId, convId: n === 1 ? due[0].id : "espera",
  });
  const batch = db.batch();
  for (const d of due) batch.set(d.ref, { remindedAt: TS().fromMillis(nowMs) }, { merge: true });
  await batch.commit();
  return n;
}

/** Vuelta de todos los comercios con canales conectados. Uno que falla no frena a los demás. Devuelve { canal: { cuenta: resultado } } */
async function tick(db, { notify = null } = {}) {
  const out = {};
  const reminded = new Set();
  for (const [chId, ch] of Object.entries(CHANNELS)) {
    const snap = await db.collection(D.ROOT).where(`channels.${chId}.connected`, "==", true).get();
    for (const d of snap.docs) {
      const cfg = d.data();
      if (!cfg.allowed) continue;
      if (!(await premium.of(db, cfg)).on) continue;
      let secret = secretOf((await D.priv(db, d.id).get()).data(), chId);
      if (!secret.token) continue;
      const chCfg = chCfgOf(cfg, chId);
      const errors = [];
      const fail = (what) => (err) => { errors.push(`${what}: ${err.message}`); return "error"; };
      const r = {};
      r.token = await refreshToken(db, d.id, chId, ch, secret).catch(fail("token"));
      if (r.token === "renovado") secret = secretOf((await D.priv(db, d.id).get()).data(), chId);
      r.comments = await pollComments(db, d.id, chId, ch, cfg, secret).catch(fail("comentarios"));
      // Una vez por comercio (aunque tenga varios canales)
      if (!reminded.has(d.id)) {
        reminded.add(d.id);
        const n = await remindWaiting(db, d.id, cfg, notify).catch((err) => { logger.warn("Conecta: recordatorio", err.message); return 0; });
        if (n) r.reminded = n;
      }
      const lastError = errors.join(" · ") || null;
      if ((chCfg.lastError || null) !== lastError) {
        await d.ref.update({ [`channels.${chId}.lastError`]: lastError, [`channels.${chId}.lastErrorAt`]: lastError ? TS().now() : null });
      }
      if (lastError) logger.warn(`Conecta ${chId} ${d.id}: ${lastError}`);
      (out[chId] = out[chId] || {})[chCfg.username || d.id] = r;
    }
  }
  return out;
}

module.exports = {
  LIMITS, HANDOFF_NOTICE, MENTION_THANKS, THANKS,
  route, toInbox, processInbox, botCan, keywordFor, active, chCfgOf, secretOf, tick, recentMessages,
  stat, statOf, remindWaiting, hourAR, fetchPhoto,
};
