// ═══════════════════════════════════════════════════
// Conecta · conectar cuentas y acciones sobre un comercio.
// adminAction: la pestaña CRM del panel de Ventra (admin.html#crm), por ventraInstagram (acciones store*).
// storeAction: lo mismo sobre un comercio; con { admin: false } es lo que puede hacer el dueño (etapa 1).
// Todas las escrituras pasan por acá: así queda el registro de actividad y nadie se saltea las reglas de Meta.
// ═══════════════════════════════════════════════════
const D = require("./db");
const { channel, CHANNELS } = require("./channels");
const engine = require("./engine");

const { ms, TS, FV, DAY, bad } = D;

/**
 * Deja conectada la cuenta del token al comercio: guarda el token aparte, suscribe el webhook y anota de quién es
 * la cuenta. expiresIn: segundos que dura el token.
 */
async function connectToken(db, storeId, chId, token, { by = null, expiresIn = 59 * 86400 } = {}) {
  const ch = channel(chId);
  const store = await db.collection("ventra_stores").doc(String(storeId)).get();
  if (!store.exists) throw bad("No existe ese comercio en Ventra", 404);
  const ownerUid = store.data().ownerUid;
  if (!ownerUid) throw bad("Ese comercio todavía no tiene dueño en Ventra", 409);
  const me = await ch.identify(token);
  const why = await ch.refuse(db, me.accountId);
  if (why) throw bad(why);
  const mapped = await D.accountRef(db, chId, me.accountId).get();
  if (mapped.exists && mapped.data().storeId !== storeId) throw bad(`Esa cuenta de ${ch.label} ya está conectada a otro comercio de Ventra`, 409);
  const subscribed = await ch.subscribe(token);

  const ref = D.root(db, storeId);
  const cur = (await ref.get()).data() || {};
  const prev = engine.chCfgOf(cur, chId);
  // Si antes tenía otra cuenta en este canal, esa deja de apuntar a este comercio
  if (prev.accountId && prev.accountId !== me.accountId) { await D.accountRef(db, chId, prev.accountId).delete(); D.forgetAccount(chId, prev.accountId); }
  const acc = (await db.collection("ventra_accounts").doc(ownerUid).get()).data() || {};
  // Los tokens que no vencen (páginas de Facebook) no tienen vencimiento ni se renuevan
  const expiresAt = ch.refresh ? TS().fromMillis(Date.now() + (Number(expiresIn) || 59 * 86400) * 1000) : null;
  await ref.set({
    storeId, ownerUid,
    businessName: cur.businessName || acc.businessName || acc.storeName || store.data().businessName || null,
    allowed: !!cur.allowed,
    ...(cur.createdAt ? {} : { createdAt: FV().serverTimestamp() }),
    updatedAt: FV().serverTimestamp(),
  }, { merge: true });
  await ref.update({
    [`channels.${chId}`]: {
      connected: true, accountId: me.accountId, username: me.username, accountType: me.accountType || null,
      subscribed, lastError: null, expiresAt,
      // La primera vez arranca contestando mensajes; los comentarios los prende el dueño
      bots: prev.bots || { dm: true, comments: false },
      ...(prev.commentsSince ? { commentsSince: prev.commentsSince, commentCounts: prev.commentCounts || {} } : {}),
      connectedBy: by, connectedAt: TS().now(),
    },
  });
  await D.priv(db, storeId).set({ channels: { [chId]: { token, expiresAt, refreshTriedAt: null } } }, { merge: true });
  await D.accountRef(db, chId, me.accountId).set({ storeId, username: me.username, at: TS().now() });
  D.forgetAccount(chId, me.accountId);
  await D.logActivity(db, storeId, { by, action: `conectó ${ch.label}`, channel: chId, detail: ch.handle(me) });
  return { username: me.username, subscribed, storeId };
}

/** Link para que el dueño conecte su cuenta con un toque (inicio de sesión del canal). */
const connectLink = (db, storeId, chId) => channel(chId).connectLink(db, storeId);

/**
 * Vuelta del inicio de sesión del canal: conecta la cuenta. Devuelve { username } o tira error.
 * Facebook: si el dueño tiene varias páginas devuelve { choose: [{ id, name }], state } para que elija una
 * (la lista queda guardada aparte 30 min y se vuelve con query.pick).
 */
async function connectCallback(db, chId, query) {
  const ch = channel(chId);
  if (chId === "fb") {
    if (query.pick) {
      const storeId = await ch.checkState(db, query.state);
      const pend = ((await D.priv(db, storeId).get()).data() || {}).pendingFb || {};
      if (!pend.pages || Date.now() - ms(pend.at) > 30 * 60e3) throw bad("Pasó mucho tiempo. Volvé a tocar Conectar desde Ventra.");
      const page = pend.pages.find((p) => p.id === String(query.pick));
      if (!page) throw bad("Esa página no está en la lista. Volvé a tocar Conectar desde Ventra.");
      await D.priv(db, storeId).set({ pendingFb: FV().delete() }, { merge: true });
      return connectToken(db, storeId, "fb", page.token, { by: "dueño" });
    }
    const r = await ch.exchangeCode(db, query);
    if (r.pages.length === 1) return connectToken(db, r.storeId, "fb", r.pages[0].token, { by: "dueño" });
    await D.priv(db, r.storeId).set({ pendingFb: { pages: r.pages, at: TS().now() } }, { merge: true });
    return { choose: r.pages.map((p) => ({ id: p.id, name: p.name })), state: String(query.state) };
  }
  const r = await ch.exchangeCode(db, query);
  return connectToken(db, r.storeId, chId, r.token, { by: "dueño", expiresIn: r.expiresIn });
}

/** Vista de un comercio para el panel (sin tokens). Trae Instagram suelto (como lo lee admin.html) y todos los canales. */
function view(storeId, cfg) {
  const igc = engine.chCfgOf(cfg, "ig");
  const channels = {};
  for (const id of Object.keys(CHANNELS)) {
    const c = engine.chCfgOf(cfg, id);
    channels[id] = { connected: !!c.connected, username: c.username || null, bots: c.bots || { dm: false, comments: false }, expiresAt: ms(c.expiresAt) || null, lastError: c.lastError || null };
  }
  return {
    storeId, uid: cfg.ownerUid || null, businessName: cfg.businessName || null, allowed: !!cfg.allowed, info: cfg.info || "",
    username: igc.username || null, connected: !!igc.connected, bots: igc.bots || { dm: false, comments: false },
    subscribed: igc.subscribed || null, expiresAt: ms(igc.expiresAt) || null, lastError: igc.lastError || null,
    channels,
  };
}

/** Acciones del panel de Ventra: storeList, y las de storeAction sobre el comercio de body.uid (o body.storeId). */
async function adminAction(db, body, user) {
  const { action } = body || {};
  if (action === "storeList") {
    const snap = await db.collection(D.ROOT).get();
    const week = TS().fromMillis(Date.now() - 7 * DAY);
    const stores = await Promise.all(snap.docs.map(async (d) => {
      const convs = d.ref.collection("conversations");
      const [pending, active7, usage] = await Promise.all([
        convs.where("needsHuman", "==", true).count().get().then((c) => c.data().count, () => 0),
        convs.where("updatedAt", ">=", week).count().get().then((c) => c.data().count, () => 0),
        D.usageRef(db, d.id).get().then((u) => u.data() || {}),
      ]);
      return { ...view(d.id, d.data()), pending, active7, month: { costUsd: usage.costUsd || 0, dmReplies: usage.dmReplies || 0, commentReplies: usage.commentReplies || 0 } };
    }));
    return { stores };
  }
  let storeId = String((body || {}).storeId || "").trim();
  if (!storeId) {
    const uid = String((body || {}).uid || "").trim();
    if (!uid) throw bad("Falta el comercio");
    storeId = await D.storeIdForUid(db, uid);
    if (!storeId) throw bad("Ese comercio todavía no tiene su espacio en Ventra (se crea al abrir la tienda online)", 404);
  }
  return storeAction(db, storeId, body, user, { admin: true });
}

const who = (user, opts) => (user && user.email) || (opts.admin ? "Ventra" : "dueño");

/** Lo que se hace sobre un comercio. admin: Ventra (puede conectar con token y habilitar); si no, el dueño o un empleado. */
async function storeAction(db, storeId, body, user, opts = {}) {
  const { action } = body || {};
  const ref = D.root(db, storeId);
  const chId = String((body || {}).channel || "ig");
  const by = who(user, opts);

  if (action === "storeConnect") {
    if (!opts.admin) throw bad("Conectá tu cuenta con el botón", 403);
    const token = String(body.token || "").trim();
    if (token.length < 50) throw bad("Pegá el token completo");
    return connectToken(db, storeId, chId, token, { by });
  }

  // Ventra lo habilita aunque el comercio todavía no haya conectado ninguna cuenta (así le aparece Mensajes)
  if (action === "storeAllow") {
    if (!opts.admin) throw bad("Eso lo habilita Ventra", 403);
    const store = (await db.collection("ventra_stores").doc(storeId).get()).data();
    if (!store || !store.ownerUid) throw bad("No existe ese comercio en la nube", 404);
    const acc = (await db.collection("ventra_accounts").doc(store.ownerUid).get()).data() || {};
    const cur = (await ref.get()).data() || {};
    await ref.set({
      storeId, ownerUid: store.ownerUid, businessName: cur.businessName || acc.businessName || store.businessName || null,
      allowed: !!body.allowed, allowedBy: by, allowedAt: TS().now(), ...(cur.channels ? {} : { channels: {} }),
    }, { merge: true });
    await D.logActivity(db, storeId, { by, action: body.allowed ? "habilitó Conecta" : "deshabilitó Conecta" });
    return { allowed: !!body.allowed };
  }

  const cfg = (await ref.get()).data();
  if (!cfg) throw bad("Ese comercio no tiene Conecta todavía", 404);

  if (action === "storeBots") {
    const ch = channel(chId);
    const cur = engine.chCfgOf(cfg, chId);
    if (!cur.connected && !cur.accountId) throw bad(`${ch.label} no está conectado`, 409);
    const bots = { dm: !!body.dm, comments: !!body.comments && !!ch.comments };
    await ref.update({
      [`channels.${chId}.bots`]: bots,
      // Al prender los comentarios no se contestan los viejos
      ...(bots.comments && !(cur.bots || {}).comments ? { [`channels.${chId}.commentsSince`]: TS().now(), [`channels.${chId}.commentCounts`]: {} } : {}),
    });
    await D.logActivity(db, storeId, { by, action: "cambió qué contesta la IA", channel: chId, detail: `mensajes ${bots.dm ? "sí" : "no"}, comentarios ${bots.comments ? "sí" : "no"}` });
    return { bots };
  }
  if (action === "storeInfo") {
    const info = String(body.info || "").slice(0, 6000);
    await ref.set({ info, infoAt: TS().now(), updatedAt: FV().serverTimestamp() }, { merge: true });
    await D.logActivity(db, storeId, { by, action: "cambió lo que sabe la IA" });
    return { info };
  }
  // Charlas del comercio: primero las que esperan a una persona, después las más nuevas
  if (action === "storeThreads") {
    const snap = await ref.collection("conversations").orderBy("updatedAt", "desc").limit(80).get();
    const list = snap.docs.map((d) => {
      const c = d.data();
      const last = c.last || {};
      return {
        id: d.id, channel: c.channel || null, comment: !!c.comment, name: c.name || null, username: c.username || null, needsHuman: !!c.needsHuman, why: c.needsHumanWhy || null,
        paused: ms(c.pausedUntil) > Date.now(), botOff: !!c.botOff, intent: c.lastIntent || null, unread: c.unread || 0,
        last: String(last.text || "").slice(0, 140), lastBy: last.by || null, at: ms(c.updatedAt) || ms(last.at) || null,
      };
    });
    list.sort((a, b) => (b.needsHuman - a.needsHuman) || ((b.at || 0) - (a.at || 0)));
    return { threads: list };
  }
  if (action === "storeThread") {
    const cRef = ref.collection("conversations").doc(String(body.id || ""));
    const c = (await cRef.get()).data();
    if (!c) throw bad("No está esa charla", 404);
    const msgs = await engine.recentMessages(cRef, 100);
    return {
      id: cRef.id, channel: c.channel || null, comment: !!c.comment, needsHuman: !!c.needsHuman, why: c.needsHumanWhy || null,
      paused: ms(c.pausedUntil) > Date.now(), botOff: !!c.botOff,
      messages: msgs.map((m) => ({ by: m.by, text: m.text, at: ms(m.at) || null, who: m.who || null })),
      lastInboundAt: ms(c.lastInboundAt) || null, windowEndsAt: ms(c.windowEndsAt) || null,
    };
  }
  // Contestar a mano (como el comercio). Cada canal deja escribir hasta cierto tiempo después del último mensaje del cliente.
  if (action === "storeReply") {
    const id = String(body.id || "");
    const text = String(body.text || "").trim();
    if (!text) throw bad("Escribí la respuesta");
    const cRef = ref.collection("conversations").doc(id);
    const c = (await cRef.get()).data();
    if (!c) throw bad("No está esa charla", 404);
    if (c.comment) throw bad("Esa charla no se puede contestar desde acá");
    const ch = channel(c.channel);
    const secret = engine.secretOf((await D.priv(db, storeId).get()).data(), c.channel);
    if (!secret.token) throw bad(`El comercio no tiene ${ch.label} conectado`);
    if (Date.now() - ms(c.lastInboundAt) > ch.windowMs) {
      throw bad(`Pasaron más de ${Math.round(ch.windowMs / 3600e3)} h desde su último mensaje: ${ch.label} no deja escribirle hasta que vuelva a escribir`, 409);
    }
    const msg = ch.clip(text);
    // Se anota como enviado desde Ventra para que el eco no pause dos veces; la pausa se pone acá
    await D.markSent(db, storeId, msg);
    const r = await ch.send(secret, c.peer, msg).catch((err) => { throw bad(`${ch.label} no lo mandó: ${err.message}`, 502); });
    const batch = db.batch();
    batch.set(cRef.collection("messages").doc(r.id ? `out_${D.hash(r.id)}` : `out_${Date.now()}`), { by: "human", who: by, text: msg, mid: r.id || null, at: TS().now() });
    batch.set(cRef, {
      last: { by: "human", text: msg.slice(0, 200), at: TS().now() },
      botMids: (c.botMids || []).concat(r.id ? [r.id] : []).slice(-20),
      needsHuman: false, unread: 0, pausedUntil: TS().fromMillis(Date.now() + engine.LIMITS.humanPauseMs),
      repliedBy: by, updatedAt: FV().serverTimestamp(),
    }, { merge: true });
    await batch.commit();
    await D.logActivity(db, storeId, { by, action: "contestó", convId: id, channel: c.channel });
    return { ok: true };
  }
  // Marcar como atendida (sin contestar), devolverle la charla al bot o apagar el bot en esa charla
  if (action === "storeThreadState") {
    const id = String(body.id || "");
    const cRef = ref.collection("conversations").doc(id);
    if (!(await cRef.get()).exists) throw bad("No está esa charla", 404);
    const patch = { updatedAt: FV().serverTimestamp() };
    if (body.done) Object.assign(patch, { needsHuman: false, unread: 0 });
    if (body.toBot) Object.assign(patch, { needsHuman: false, pausedUntil: null, botOff: false });
    if (body.botOff) Object.assign(patch, { botOff: true });
    await cRef.set(patch, { merge: true });
    await D.logActivity(db, storeId, { by, action: body.toBot ? "devolvió la charla a la IA" : body.botOff ? "apagó la IA en la charla" : "marcó atendida", convId: id });
    return { ok: true };
  }
  if (action === "storeActivity") {
    const snap = await ref.collection("activity").orderBy("at", "desc").limit(Math.min(200, Number(body.limit) || 50)).get();
    return { activity: snap.docs.map((d) => ({ ...d.data(), at: ms(d.data().at) })) };
  }
  if (action === "storeDisconnect") {
    const ch = channel(chId);
    const cur = engine.chCfgOf(cfg, chId);
    if (cur.accountId) { await D.accountRef(db, chId, cur.accountId).delete(); D.forgetAccount(chId, cur.accountId); }
    await D.priv(db, storeId).set({ channels: { [chId]: { token: FV().delete() } } }, { merge: true });
    await ref.update({ [`channels.${chId}.connected`]: false, [`channels.${chId}.bots`]: { dm: false, comments: false }, [`channels.${chId}.disconnectedAt`]: TS().now() });
    await D.logActivity(db, storeId, { by, action: `desconectó ${ch.label}`, channel: chId });
    return { connected: false };
  }
  throw bad("Acción desconocida");
}

module.exports = { connectToken, connectLink, connectCallback, view, adminAction, storeAction };
