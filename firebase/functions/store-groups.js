// ═══════════════════════════════════════════════════════════════════
// Grupos de comercios (multi-sucursal): un dueño con varios comercios.
//
// Cada comercio sigue siendo una cuenta de Ventra aparte (sus productos, stock, caja y
// usuarios). El grupo los junta para dos cosas:
//
//  - Un solo pago: la cuenta que paga (payerUid) tiene la suscripción de Mercado Pago o los
//    pagos a mano, con el precio del grupo (price). Cada vez que se le extiende el plan, las
//    demás quedan pagas hasta la misma fecha (mirrorUntil). Las otras no se suscriben solas.
//  - Cambiar de comercio sin salir: desde la caja (web o PC) el administrador ve los otros
//    comercios del grupo y entra a cualquiera con un pase de un solo uso. switchFrom dice
//    desde qué cuentas se puede: "any" (cualquiera del grupo), "payer" (solo la principal) o
//    "none" (comparten solo el pago: por ejemplo socios que manejan cada uno su comercio).
//    Cada comercio puede pedir un PIN para entrar (pins[uid], guardado con scrypt).
//
// Firestore:
//   ventra_groups/{gid}            { name, payerUid, members[], labels{uid}, price, switchFrom, pins{uid:{salt,hash}} }
//   ventra_groups/{gid}/pin_fails/{uid}  { n, until }   (5 PIN mal seguidos → 15 min trabado)
//   ventra_group_tickets/{sha256}  { groupId, from, to, expiresAt, usedAt, setupAt }
//   ventra_accounts/{uid}          groupId (todos) y coveredBy = payerUid (los que no pagan)
// ═══════════════════════════════════════════════════════════════════
const crypto = require("crypto");

const GROUPS = "ventra_groups";
const TICKETS = "ventra_group_tickets";
const TICKET_MS = 2 * 60 * 1000;
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
const MAX_MEMBERS = 20;

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const ms = (t) => (!t ? 0 : typeof t.toMillis === "function" ? t.toMillis() : t instanceof Date ? t.getTime() : Number(t) || 0);

// ─── Reglas puras (con pruebas en firebase/test/store-groups.test.cjs) ───

/** PIN de 4 a 8 números. Pura. */
const validPin = (pin) => /^\d{4,8}$/.test(String(pin == null ? "" : pin));

/** Hash del PIN con su sal (scrypt). Pura. */
function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), Buffer.from(salt, "hex"), 32).toString("hex");
}
function makePin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  return { salt, hash: hashPin(pin, salt) };
}
function pinMatches(stored, pin) {
  if (!stored || !stored.salt || !stored.hash || !validPin(pin)) return false;
  const a = Buffer.from(hashPin(pin, stored.salt), "hex"), b = Buffer.from(stored.hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * ¿Puede entrar a `to` quien está en el grupo como `home` (la cuenta con la que entró: su Google
 * en la web, la PC vinculada en la app instalada)? Pura.
 */
function canSwitch(group, home, to) {
  if (!group || !Array.isArray(group.members)) return false;
  if (!group.members.includes(home) || !group.members.includes(to) || home === to) return false;
  if (group.switchFrom === "none") return false;
  return group.switchFrom === "any" || home === group.payerUid;
}

/** ¿Puede `home` usar el selector (ver los otros comercios)? Pura. */
function canSwitchFrom(group, home) {
  if (!group || !(group.members || []).includes(home) || group.switchFrom === "none") return false;
  return group.switchFrom === "any" || home === group.payerUid;
}

/** ¿Pide PIN para entrar a `to`? Volver a la propia cuenta nunca lo pide. Pura. */
const needsPin = (group, home, to) => home !== to && !!(group && group.pins && group.pins[to]);

/** Logo chico que manda la caja (lo achica ella a 96 px): solo imágenes en data URL y livianas. Pura. */
const LOGO_MAX = 60000;
const validLogo = (l) => typeof l === "string" && l.length <= LOGO_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(l);

/** Lo que ve la caja del grupo: sin PIN ni datos de pago. Pura. */
function storesView(group, { home, current }, logos = {}) {
  const labels = group.labels || {};
  return (group.members || []).map((uid) => ({
    uid,
    name: labels[uid] || "Comercio",
    current: uid === current,
    home: uid === home,
    payer: uid === group.payerUid,
    hasPin: !!(group.pins && group.pins[uid]) && uid !== home,
    logo: logos[uid] || null,
  }));
}

/** Fecha de pago de un comercio del grupo cuando se le extiende el plan a la principal. Pura. */
function mirrorUntil(payerUntilMs, memberUntilMs) {
  // Nunca le quita días que tenía pagos por su cuenta (por ejemplo, al sumarse al grupo)
  return Math.max(payerUntilMs || 0, memberUntilMs || 0) || null;
}

/**
 * ¿La cuenta que paga ya tiene el débito de Mercado Pago andando (o alguien está pagando hace
 * menos de 2 horas)? Entonces otra cuenta del grupo no puede suscribirse: cobraría dos veces. Pura.
 */
function payerBusy(payer, nowMs = Date.now()) {
  // Con el plan de cada cuenta (subscription-plans.js) la suscripción se conoce recién al pagar:
  // mientras tanto solo está el plan
  if (!payer || !(payer.mpPreapprovalId || payer.mpPlanId)) return false;
  if (payer.mpPreapprovalId && (payer.status === "active" || payer.status === "paused")) return true;
  return payer.status === "pending_payment" && nowMs - ms(payer.updatedAt) < 2 * 3600e3;
}

/** Monto mensual de la suscripción de la cuenta: el del grupo si es la que paga. Pura. */
function subscriptionAmount(planAmount, group, uid) {
  if (group && group.payerUid === uid && Number(group.price) > 0) return Number(group.price);
  return planAmount;
}

// ─── Firestore ───

async function groupOf(db, uid) {
  const acc = await db.collection("ventra_accounts").doc(String(uid)).get();
  const gid = acc.exists ? acc.data().groupId : null;
  if (!gid) return null;
  const g = await db.collection(GROUPS).doc(gid).get();
  if (!g.exists || !(g.data().members || []).includes(String(uid))) return null;
  return { id: g.id, ...g.data() };
}

/**
 * Logo de cada comercio del grupo: el que cargó en su caja (Configuración, el de las impresiones),
 * que la caja manda al abrir; si no, el de su tienda online.
 */
async function groupLogos(db, group) {
  const members = group.members || [];
  const out = {};
  if (!members.length) return out;
  const ref = db.collection(GROUPS).doc(group.id).collection("logos");
  const docs = await db.getAll(...members.map((m) => ref.doc(m))).catch(() => []);
  docs.forEach((d) => { if (d.exists && validLogo(d.data().logo)) out[d.id] = d.data().logo; });
  const missing = members.filter((m) => !out[m]);
  if (missing.length) {
    try {
      const snap = await db.collection("ventra_stores").where("ownerUid", "in", missing.slice(0, 30)).get();
      snap.forEach((doc) => {
        const x = doc.data();
        if (x.claimed && x.logoUrl && /^https:\/\//.test(x.logoUrl) && !out[x.ownerUid]) out[x.ownerUid] = x.logoUrl;
      });
    } catch { /* sin tienda online: va la inicial */ }
  }
  return out;
}

/** Guarda el logo que mandó la caja del comercio (solo si cambió). `null` lo borra. */
async function saveLogo(db, admin, group, uid, logo) {
  if (!group || !(group.members || []).includes(uid)) return;
  const ref = db.collection(GROUPS).doc(group.id).collection("logos").doc(uid);
  const cur = await ref.get();
  const had = cur.exists ? cur.data().logo : null;
  if (logo === null) { if (had) await ref.delete(); return; }
  if (!validLogo(logo) || had === logo) return;
  await ref.set({ logo, at: admin.firestore.FieldValue.serverTimestamp() });
}

/**
 * Lista para el selector de la caja. `home` puede no estar en el grupo (devuelve canSwitch=false).
 * `logo`: el de la caja que pregunta (undefined = no lo mandó, null = no tiene).
 */
async function listForSwitch(db, { home, current, logo }, admin) {
  const group = await groupOf(db, current);
  if (!group) return { ok: true, group: null, stores: [] };
  if (logo !== undefined && admin) await saveLogo(db, admin, group, current, logo).catch(() => {});
  const allowed = canSwitchFrom(group, home);
  return {
    ok: true,
    group: { id: group.id, name: group.name || "Mis comercios", switchFrom: group.switchFrom || "payer" },
    canSwitch: allowed,
    stores: allowed ? storesView(group, { home, current }, await groupLogos(db, group)) : [],
  };
}

const err = (status, message) => Object.assign(new Error(message), { status });

/**
 * Prueba el permiso y el PIN y entrega un pase de un solo uso (2 min) para entrar a `to`.
 * El anfitrión de cajas lo canjea con ventraCloudAccess { groupTicket }.
 */
async function issueTicket(db, admin, { home, current, to, pin }) {
  const group = await groupOf(db, current);
  if (!group || !group.members.includes(home)) throw err(403, "Este comercio no está en un grupo con otros.");
  if (!canSwitch(group, home, to)) {
    throw err(403, group.switchFrom === "none" ? "En este grupo no se cambia de comercio desde la caja: comparten solo el pago."
      : group.switchFrom === "payer" && home !== group.payerUid
      ? "En este grupo solo se cambia de comercio desde la cuenta principal."
      : "No podés entrar a ese comercio desde acá.");
  }
  if (needsPin(group, home, to)) {
    const failRef = db.collection(GROUPS).doc(group.id).collection("pin_fails").doc(to);
    const fail = (await failRef.get()).data() || {};
    if (ms(fail.until) > Date.now()) {
      const min = Math.ceil((ms(fail.until) - Date.now()) / 60000);
      throw err(429, `PIN incorrecto demasiadas veces. Probá de nuevo en ${min} minuto${min === 1 ? "" : "s"}.`);
    }
    if (!validPin(pin)) throw err(401, "Ese comercio pide PIN.");
    if (!pinMatches(group.pins[to], pin)) {
      const n = (ms(fail.until) ? 0 : Number(fail.n) || 0) + 1;
      const locked = n >= PIN_MAX_FAILS;
      await failRef.set({ n: locked ? 0 : n, until: locked ? admin.firestore.Timestamp.fromMillis(Date.now() + PIN_LOCK_MS) : null, at: admin.firestore.FieldValue.serverTimestamp() });
      if (locked) throw err(429, "PIN incorrecto 5 veces: ese comercio quedó trabado 15 minutos.");
      const left = PIN_MAX_FAILS - n;
      throw err(401, `PIN incorrecto. Te quedan ${left} intento${left === 1 ? "" : "s"}.`);
    }
    await failRef.delete().catch(() => {});
  }
  const ticket = crypto.randomBytes(32).toString("hex");
  await db.collection(TICKETS).doc(sha256(ticket)).set({
    groupId: group.id, from: home, to,
    expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + TICKET_MS),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return { ticket, to, name: (group.labels || {})[to] || "Comercio" };
}

/**
 * Canjea el pase (lo llama ventraCloudAccess). Como el de soporte: un uso, y un segundo enseguida
 * solo para dar de alta la caja en la nube de un comercio que nunca entró a la web.
 * Vuelve a revisar que el comercio siga en el grupo.
 */
async function consumeTicket(db, admin, ticket, needCredentials) {
  const ref = db.collection(TICKETS).doc(sha256(ticket));
  const t = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || ms(d.expiresAt) < Date.now()) return null;
    if (!d.usedAt) { tx.update(ref, { usedAt: admin.firestore.FieldValue.serverTimestamp() }); return d; }
    if (needCredentials && !d.setupAt && Date.now() - ms(d.usedAt) < 60 * 1000) { tx.update(ref, { setupAt: admin.firestore.FieldValue.serverTimestamp() }); return d; }
    return null;
  });
  if (!t) return null;
  const g = await db.collection(GROUPS).doc(t.groupId).get();
  if (!g.exists || !canSwitch(g.data(), t.from, t.to)) return null;
  return { uid: t.to, home: t.from, groupId: t.groupId };
}

/** Deja pagas a las demás cuentas del grupo hasta la fecha de la principal. */
async function mirrorPaidUntil(db, admin, payerUid, payerAccount, logger) {
  const gid = payerAccount && payerAccount.groupId;
  if (!gid) return 0;
  const g = await db.collection(GROUPS).doc(gid).get();
  if (!g.exists || g.data().payerUid !== payerUid) return 0;
  const until = ms(payerAccount.paidUntil);
  let n = 0;
  for (const uid of g.data().members || []) {
    if (uid === payerUid) continue;
    const ref = db.collection("ventra_accounts").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) continue;
    const cur = ms(snap.data().paidUntil);
    const next = mirrorUntil(until, cur);
    if (!next || next === cur) continue;
    await ref.set({ paidUntil: admin.firestore.Timestamp.fromMillis(next), coveredBy: payerUid, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    n++;
    if (logger) logger.info(`Ventra grupos: ${uid} paga hasta ${new Date(next).toISOString()} (lo cubre ${payerUid})`);
  }
  return n;
}

// ─── Armado del grupo (admin) ───

async function accountByUidOrEmail(db, admin, who) {
  const v = String(who || "").trim();
  if (!v) throw err(400, "Falta el comercio");
  if (v.includes("@")) {
    const snap = await db.collection("ventra_accounts").where("email", "==", v.toLowerCase()).limit(1).get();
    if (snap.empty) throw err(404, `No hay una cuenta de Ventra con ${v}`);
    return snap.docs[0];
  }
  const doc = await db.collection("ventra_accounts").doc(v).get();
  if (!doc.exists) throw err(404, "Ese comercio no existe");
  return doc;
}

const cleanLabel = (s, fallback) => String(s || "").trim().slice(0, 40) || fallback;
const cleanPrice = (p) => (p === null || p === "" || p === undefined ? null : Number(p) > 0 && Number(p) < 1e8 ? Math.round(Number(p)) : undefined);

/** Crea el grupo con `payerUid` como la cuenta que paga. */
async function createGroup(db, admin, { payerUid, name, price, label }) {
  const payer = await db.collection("ventra_accounts").doc(String(payerUid)).get();
  if (!payer.exists) throw err(404, "Cliente inexistente");
  if (payer.data().groupId) throw err(409, "Ese comercio ya está en un grupo");
  const p = cleanPrice(price);
  if (p === undefined) throw err(400, "Precio inválido");
  const ref = db.collection(GROUPS).doc();
  await ref.set({
    name: cleanLabel(name, "Mis comercios"), payerUid: payer.id, members: [payer.id],
    labels: { [payer.id]: cleanLabel(label, payer.data().email || "Comercio 1") },
    price: p, switchFrom: "any", pins: {},
    createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await payer.ref.set({ groupId: ref.id, coveredBy: admin.firestore.FieldValue.delete() }, { merge: true });
  return ref.id;
}

/** Suma un comercio al grupo: queda pago hasta la fecha de la principal (sin perder sus días). */
async function addMember(db, admin, { groupId, who, label }) {
  const gref = db.collection(GROUPS).doc(String(groupId));
  const g = await gref.get();
  if (!g.exists) throw err(404, "El grupo no existe");
  const acc = await accountByUidOrEmail(db, admin, who);
  const a = acc.data();
  if (a.groupId) throw err(409, a.groupId === g.id ? "Ya está en este grupo" : "Ese comercio ya está en otro grupo");
  if ((g.data().members || []).length >= MAX_MEMBERS) throw err(400, `Un grupo tiene hasta ${MAX_MEMBERS} comercios`);
  const payer = await db.collection("ventra_accounts").doc(g.data().payerUid).get();
  const until = mirrorUntil(ms(payer.exists && payer.data().paidUntil), ms(a.paidUntil));
  await gref.update({
    members: admin.firestore.FieldValue.arrayUnion(acc.id),
    [`labels.${acc.id}`]: cleanLabel(label, a.email || "Comercio"),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await acc.ref.set({
    groupId: g.id, coveredBy: g.data().payerUid,
    ...(until ? { paidUntil: admin.firestore.Timestamp.fromMillis(until) } : {}),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
  // Aviso para el admin: si tenía su propia suscripción, Mercado Pago le seguiría cobrando
  return { uid: acc.id, ownSubscription: !!(a.mpPreapprovalId && (a.status === "active" || a.status === "paused")) };
}

/** Saca un comercio del grupo: conserva la fecha que tenía y desde ahí paga por su cuenta. */
async function removeMember(db, admin, { groupId, uid }) {
  const gref = db.collection(GROUPS).doc(String(groupId));
  const g = await gref.get();
  if (!g.exists) throw err(404, "El grupo no existe");
  if (g.data().payerUid === uid) {
    if ((g.data().members || []).length > 1) throw err(400, "Primero sacá los otros comercios o elegí otra cuenta que pague");
    await gref.delete();
  } else {
    await gref.update({
      members: admin.firestore.FieldValue.arrayRemove(uid),
      [`labels.${uid}`]: admin.firestore.FieldValue.delete(),
      [`pins.${uid}`]: admin.firestore.FieldValue.delete(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
  await db.collection("ventra_accounts").doc(uid).set({ groupId: admin.firestore.FieldValue.delete(), coveredBy: admin.firestore.FieldValue.delete() }, { merge: true });
}

/** Cambios del grupo (admin o la cuenta principal desde Mi cuenta). */
async function updateGroup(db, admin, groupId, { name, price, switchFrom, labels, payerUid }, { allowPrice }) {
  const gref = db.collection(GROUPS).doc(String(groupId));
  const g = await gref.get();
  if (!g.exists) throw err(404, "El grupo no existe");
  const members = g.data().members || [];
  const upd = { updatedAt: admin.firestore.FieldValue.serverTimestamp() };
  if (name !== undefined) upd.name = cleanLabel(name, "Mis comercios");
  if (switchFrom !== undefined) {
    if (!["any", "payer", "none"].includes(switchFrom)) throw err(400, "Opción inválida");
    upd.switchFrom = switchFrom;
  }
  if (labels && typeof labels === "object") {
    for (const [uid, l] of Object.entries(labels)) if (members.includes(uid)) upd[`labels.${uid}`] = cleanLabel(l, "Comercio");
  }
  if (allowPrice && price !== undefined) {
    const p = cleanPrice(price);
    if (p === undefined) throw err(400, "Precio inválido");
    upd.price = p;
  }
  let newPayer = null;
  if (allowPrice && payerUid && payerUid !== g.data().payerUid) {
    if (!members.includes(payerUid)) throw err(400, "La cuenta que paga tiene que estar en el grupo");
    upd.payerUid = newPayer = payerUid;
  }
  await gref.update(upd);
  if (newPayer) {
    // La que paga ahora no está cubierta por nadie; las demás, por ella
    await Promise.all(members.map((uid) => db.collection("ventra_accounts").doc(uid).set(
      uid === newPayer ? { coveredBy: admin.firestore.FieldValue.delete() } : { coveredBy: newPayer }, { merge: true })));
  }
  return { ...g.data(), ...upd, id: g.id };
}

async function setPin(db, admin, groupId, uid, pin) {
  const gref = db.collection(GROUPS).doc(String(groupId));
  const g = await gref.get();
  if (!g.exists || !(g.data().members || []).includes(uid)) throw err(404, "Ese comercio no está en el grupo");
  if (pin === null || pin === "") {
    await gref.update({ [`pins.${uid}`]: admin.firestore.FieldValue.delete(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    return false;
  }
  if (!validPin(pin)) throw err(400, "El PIN tiene que tener de 4 a 8 números");
  await gref.update({ [`pins.${uid}`]: makePin(pin), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  await gref.collection("pin_fails").doc(uid).delete().catch(() => {});
  return true;
}

/** Lo que ve Mi cuenta (y el admin) del grupo: sin los PIN. */
function accountView(group, uid, emails = {}, logos = {}, payerCharging = false) {
  return {
    id: group.id, name: group.name || "Mis comercios", price: group.price || null,
    switchFrom: group.switchFrom || "payer", payerUid: group.payerUid,
    isPayer: uid === group.payerUid, payerCharging: !!payerCharging,
    stores: (group.members || []).map((m) => ({
      uid: m, name: (group.labels || {})[m] || "Comercio", email: emails[m] || null,
      payer: m === group.payerUid, hasPin: !!(group.pins && group.pins[m]), me: m === uid, logo: logos[m] || null,
    })),
  };
}

module.exports = {
  GROUPS, TICKET_MS, PIN_MAX_FAILS,
  validPin, hashPin, makePin, pinMatches, canSwitch, canSwitchFrom, needsPin, storesView, mirrorUntil, subscriptionAmount, validLogo, payerBusy,
  groupOf, listForSwitch, groupLogos, saveLogo, issueTicket, consumeTicket, mirrorPaidUntil,
  createGroup, addMember, removeMember, updateGroup, setPin, accountView,
};
