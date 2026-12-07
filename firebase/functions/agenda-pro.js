/**
 * Agenda Pro (ver docs/plan-agenda-pro.md): lo que se suma a la agenda de turnos (agenda.js).
 *
 *  - Lista de espera: ventra_stores/{id}/agenda_waitlist/{id}. El cliente se anota desde la página (función
 *    agendaWaitlist) cuando no hay lugar; al liberarse un horario (ventraBookingWritten → onFreed) se le ofrece
 *    al primero que encaje. No se aparta: el primero que reserva se lo queda. Si en OFFER_MIN no lo tomó, se le
 *    ofrece al siguiente (tick, cada 5 minutos).
 *      { serviceId, serviceName, staffId ('ANY' = cualquiera), staffName, dateKey, part ('any'|'morning'|'afternoon'|'evening'),
 *        name, phone, phoneKey, status ('waiting'|'offered'|'booked'|'gone'), offer?: { dateKey, startMin, staffId, staffName, at, via },
 *        offered: ['<staffId>@<dateKey>@<startMin>'] (los horarios que ya se le ofrecieron), createdAt }
 *  - "Te toca": aviso automático a los clientes a los que les toca volver según su ritmo (agenda.comebackOf),
 *    solo con la plantilla de WhatsApp aprobada. A mano se hace desde la app (Clientes → Les toca volver).
 *
 * Los avisos automáticos usan plantillas de WhatsApp aprobadas por Meta. Cada una se prende en
 * ventra_desktop/whatsapp.templates.<nombre> = true; mientras no, el dueño avisa a mano desde la app.
 */
const crypto = require("crypto");
const admin = require("firebase-admin");
const logger = require("firebase-functions/logger");
const agenda = require("./agenda");
const rubro = require("./agenda-rubro");
const { publicUrl } = require("./store-slugs");

const OFFER_MIN = 30;
const WAIT_PER_PHONE = 3;
/** Franjas de la lista de espera: las mismas que agrupan los horarios en la página (Mañana / Tarde / Noche) */
const PARTS = { any: [0, 1440], morning: [0, 720], afternoon: [720, 1200], evening: [1200, 1440] };
const PART_TEXT = { any: "cualquier horario", morning: "a la mañana", afternoon: "a la tarde", evening: "a la noche" };
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || 0);
const slotKey = (staffId, dateKey, startMin) => `${staffId}@${dateKey}@${startMin}`;
const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

/** Link de la página que abre la reserva con servicio, profesional y (si se pasa) día y hora ya elegidos */
function bookLink(slug, { staffId, serviceId, dateKey, startMin } = {}) {
  const base = publicUrl(slug, "turnos");
  if (!base) return "";
  const q = [staffId && staffId !== "ANY" ? "con=" + encodeURIComponent(staffId) : "", serviceId ? "s=" + encodeURIComponent(serviceId) : "",
    dateKey ? "d=" + dateKey : "", startMin != null && dateKey ? "t=" + agenda.hhmm(startMin) : ""].filter(Boolean).join("&");
  if (!q) return base;
  const [u, hash] = base.split("#");
  return `${u}?${q}${hash ? "#" + hash : ""}`;
}

/**
 * Primer anotado de la lista que encaja en el horario liberado. Pura (se prueba sola).
 * freed: { dateKey, startMin, endMin, staffId ('ALL' = todo el local) }. dayBookings: los turnos de ese día (ya sin el cancelado).
 * Devuelve { entry, staff, service, startMin } o null. Encaja si: mismo día, su franja, un profesional que hace el servicio
 * (el que eligió o cualquiera) con un inicio libre que use parte del horario liberado, y ese horario no se le ofreció antes.
 */
function matchWaitlist(cfg, entries, dayBookings, freed, nowMs = Date.now()) {
  const minStart = agenda.minStartFor(cfg, freed.dateKey, nowMs);
  if (minStart === Infinity) return null;
  const busy = agenda.busyOf(dayBookings);
  const waiting = entries.filter((e) => e.status === "waiting" && e.dateKey === freed.dateKey).sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
  for (const e of waiting) {
    const service = (cfg.services || []).find((s) => s.id === e.serviceId && s.active !== false);
    if (!service) continue;
    const dur = Math.max(5, Number(service.durationMin) || 30);
    const [from, to] = PARTS[e.part] || PARTS.any;
    const staffList = (cfg.staff || []).filter((s) => s.active !== false && agenda.canDo(s, service)
      && (e.staffId === "ANY" || !e.staffId || s.id === e.staffId) && (freed.staffId === "ALL" || rubro.clashIds(cfg, freed.staffId).includes(s.id)));
    let best = null;
    for (const st of staffList) {
      for (const t of agenda.freeStarts(cfg, st, service, freed.dateKey, busy, minStart)) {
        if (t < from || t >= to) continue;
        if (!(t < freed.endMin && t + dur > freed.startMin)) continue;
        if ((e.offered || []).includes(slotKey(st.id, freed.dateKey, t))) continue;
        if (!best || t < best.startMin) best = { entry: e, staff: st, service, startMin: t };
        break;
      }
    }
    if (best) return best;
  }
  return null;
}

/** Texto del aviso de lugar libre (el mismo que arma la app para mandarlo a mano) */
function freedText(storeName, m, link, nowMs = Date.now(), kind = null) {
  const when = dayWord(m.entry.dateKey, nowMs);
  return `Hola ${firstName(m.entry.name)}! Se liberó un turno en ${storeName || "el local"}: ${when} a las ${agenda.hhmm(m.startMin)}${kind === "deportes" || kind === "lavadero" ? rubro.withWho(kind, m.staff.name) : ` con ${firstName(m.staff.name)}`} (${m.service.name}). ¿Lo tomás? Reservalo acá: ${link}`;
}
const firstName = (n) => String(n || "").trim().split(/\s+/)[0] || "";
function dayWord(dateKey, nowMs = Date.now()) {
  const today = agenda.localNow(nowMs).dateKey;
  if (dateKey === today) return "hoy";
  if (dateKey === agenda.addDays(today, 1)) return "mañana";
  return "el " + agenda.fmtDay(dateKey);
}

/**
 * Se liberó un horario (turno cancelado, borrado o cambiado de hora): se le ofrece al primero de la lista que encaje.
 * Devuelve { entryId, entry, staff, service, startMin, link, text } para que index.js avise (WhatsApp automático o push al dueño), o null.
 */
async function onFreed(db, storeId, freed, nowMs = Date.now()) {
  if (!freed || !freed.dateKey || freed.startMin == null) return null;
  if (agenda.startAtMs(freed.dateKey, freed.endMin) <= nowMs) return null;
  const storeRef = db.collection("ventra_stores").doc(storeId);
  const store = await storeRef.get();
  const cfg = store.exists ? store.data().agenda : null;
  if (!cfg || !cfg.enabled || (cfg.waitlist && cfg.waitlist.enabled === false)) return null;
  const list = await storeRef.collection("agenda_waitlist").where("dateKey", "==", freed.dateKey).get();
  if (!list.docs.length) return null;
  const day = await storeRef.collection("bookings").where("dateKey", "==", freed.dateKey).get();
  const entries = list.docs.map((d) => ({ id: d.id, ...d.data() }));
  const m = matchWaitlist(cfg, entries, day.docs, freed, nowMs);
  if (!m) return null;
  const ref = storeRef.collection("agenda_waitlist").doc(m.entry.id);
  const ok = await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (!cur.exists || cur.data().status !== "waiting") return false;
    tx.update(ref, {
      status: "offered",
      offer: { dateKey: freed.dateKey, startMin: m.startMin, staffId: m.staff.id, staffName: m.staff.name || "", at: admin.firestore.Timestamp.fromMillis(nowMs) },
      offered: admin.firestore.FieldValue.arrayUnion(slotKey(m.staff.id, freed.dateKey, m.startMin)),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return true;
  });
  if (!ok) return null;
  const link = bookLink(store.data().subdomain, { staffId: m.staff.id, serviceId: m.service.id, dateKey: freed.dateKey, startMin: m.startMin });
  return { ...m, entryId: m.entry.id, link, text: freedText(store.data().businessName, m, link, nowMs, cfg.kind), store: store.data() };
}

/** Qué horario libera un cambio de turno (o null): ocupaba y dejó de ocupar, o se movió */
function freedBy(before, after) {
  const occ = (b) => b && b.kind === "booking" && ["PENDING", "CONFIRMED"].includes(b.status);
  if (!occ(before)) return null;
  const slot = { dateKey: before.dateKey, startMin: before.startMin, endMin: before.endMin, staffId: before.staffId };
  if (!after || after.status === "CANCELLED" || after.kind !== "booking") return slot;
  if (!occ(after)) return null;
  if (after.dateKey !== before.dateKey || after.startMin !== before.startMin || after.staffId !== before.staffId) return slot;
  return null;
}

/** Reservó un turno: sus anotaciones de la lista de espera de ese día quedan como "reservó" */
async function onBooked(db, storeId, b) {
  const key = b && (b.customerPhoneKey || agenda.phoneKeyOf(b.customerPhone));
  if (!key || key.length < 6) return 0;
  const snap = await db.collection("ventra_stores").doc(storeId).collection("agenda_waitlist").where("phoneKey", "==", key).get();
  const mine = snap.docs.filter((d) => d.data().dateKey === b.dateKey && ["waiting", "offered"].includes(d.data().status));
  await Promise.all(mine.map((d) => d.ref.update({ status: "booked", bookedAt: admin.firestore.FieldValue.serverTimestamp() })));
  return mine.length;
}

/**
 * Cada 5 minutos: la oferta que no se tomó en OFFER_MIN vuelve a la lista (ese horario no se le ofrece de nuevo)
 * y el horario, si sigue libre, se le ofrece al siguiente. Las anotaciones de días que ya pasaron se cierran.
 * Devuelve las ofertas nuevas para que index.js avise.
 */
async function tick(db, nowMs = Date.now()) {
  const snap = await db.collectionGroup("agenda_waitlist").where("status", "in", ["waiting", "offered"]).get();
  const today = agenda.localNow(nowMs).dateKey;
  const out = [];
  for (const d of snap.docs) {
    const e = d.data();
    if (e.dateKey < today) { await d.ref.update({ status: "gone" }).catch(() => {}); continue; }
    if (e.status !== "offered" || !e.offer || nowMs - ms(e.offer.at) < OFFER_MIN * 60000) continue;
    await d.ref.update({ status: "waiting", lastOffer: e.offer, offer: admin.firestore.FieldValue.delete() }).catch(() => {});
    const storeId = d.ref.parent.parent.id;
    const o = e.offer;
    const store = await db.collection("ventra_stores").doc(storeId).get();
    const service = store.exists && ((store.data().agenda || {}).services || []).find((s) => s.id === e.serviceId);
    const dur = Math.max(5, Number(service && service.durationMin) || 30);
    const next = await onFreed(db, storeId, { dateKey: o.dateKey, startMin: o.startMin, endMin: o.startMin + dur, staffId: o.staffId }, nowMs).catch((err) => { logger.warn("Lista de espera: no se pudo ofrecer al siguiente", err.message); return null; });
    if (next) out.push({ storeId, ...next });
  }
  return out;
}

/**
 * POST { storeId, serviceId, staffId ('ANY'), date, part, name, phone } — anotarse en la lista de espera desde la página.
 */
async function join(db, req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });
  const b = req.body || {};
  const storeId = clean(b.storeId, 80), serviceId = clean(b.serviceId, 60), staffId = clean(b.staffId, 60) || "ANY";
  const dateKey = clean(b.date, 10), part = PARTS[clean(b.part, 12)] ? clean(b.part, 12) : "any";
  const name = clean(b.name, 80), phone = clean(b.phone, 40), digits = phone.replace(/\D/g, "");
  // Email opcional: si lo deja, el lugar libre también le llega por ahí (agenda-emails.js)
  const email = clean(b.email, 120).toLowerCase();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return res.status(400).json({ error: "Revisá tu email" });
  if (!/^store_[a-z0-9]{8,64}$|^[A-Za-z0-9_-]{6,80}$/.test(storeId)) return res.status(400).json({ error: "Tienda inválida" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return res.status(400).json({ error: "Fecha inválida" });
  if (name.length < 2) return res.status(400).json({ error: "Escribí tu nombre" });
  if (digits.length < 8 || digits.length > 15) return res.status(400).json({ error: "Escribí un WhatsApp válido" });
  const storeRef = db.collection("ventra_stores").doc(storeId);
  const store = await storeRef.get();
  const cfg = store.exists ? store.data() : null;
  const ag = cfg && cfg.agenda;
  if (!cfg || !cfg.claimed || !cfg.isPublished || !ag || !ag.enabled || (ag.waitlist && ag.waitlist.enabled === false)) return res.status(404).json({ error: "Este comercio no tiene lista de espera" });
  const service = (ag.services || []).find((s) => s.id === serviceId && s.active !== false);
  if (!service) return res.status(400).json({ error: "Ese servicio ya no está disponible" });
  const staff = staffId === "ANY" ? null : (ag.staff || []).find((s) => s.id === staffId && s.active !== false);
  if (staffId !== "ANY" && !staff) return res.status(400).json({ error: "Ese profesional ya no está disponible" });
  if (agenda.minStartFor(ag, dateKey) === Infinity) return res.status(400).json({ error: "Ese día ya no se puede reservar" });
  // Topes: 10 por hora por IP y 3 anotaciones activas por teléfono en el comercio
  const ip = agenda.clientIp(req);
  const rateRef = db.collection("ventra_agenda_rate").doc("wl_" + crypto.createHash("sha256").update(storeId + "|" + ip).digest("hex").slice(0, 37));
  const hourAgo = Date.now() - 3600000;
  const recent = ((await rateRef.get()).data() || {}).at || [];
  if (recent.filter((t) => t > hourAgo).length >= 10) return res.status(429).json({ error: "Demasiados intentos seguidos. Probá en un rato." });
  const phoneKey = agenda.phoneKeyOf(phone);
  const mine = await storeRef.collection("agenda_waitlist").where("phoneKey", "==", phoneKey).get();
  const active = mine.docs.filter((d) => ["waiting", "offered"].includes(d.data().status));
  const same = active.find((d) => d.data().dateKey === dateKey && d.data().serviceId === serviceId);
  if (same) return res.json({ ok: true, id: same.id, already: true });
  if (active.length >= WAIT_PER_PHONE) return res.status(429).json({ error: `Ya estás anotado en ${WAIT_PER_PHONE} listas de espera. Escribiles por WhatsApp.` });
  const ref = storeRef.collection("agenda_waitlist").doc();
  await ref.set({
    serviceId, serviceName: service.name || "", staffId, staffName: staff ? staff.name || "" : "", dateKey, part,
    name, phone, phoneKey, ...(email ? { email } : {}), status: "waiting", offered: [], createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await rateRef.set({ at: recent.filter((t) => t > hourAgo).concat(Date.now()).slice(-20) }).catch(() => {});
  return res.json({ ok: true, id: ref.id, part: PART_TEXT[part] });
}

// ─── Avisos automáticos por WhatsApp con plantillas nuevas ───

/** Plantillas de la agenda Pro (texto para pedir en Meta: docs/plantillas-whatsapp-agenda.md) */
const TEMPLATES = {
  freed: { name: "turno_lugar_libre", lang: "es_AR" },
  comeback: { name: "te_toca_turno", lang: "es_AR" },
};

/** Si la plantilla ya está aprobada y prendida (ventra_desktop/whatsapp.templates.<nombre>) */
async function templateOn(db, tpl) {
  const snap = await db.collection("ventra_desktop").doc("whatsapp").get().catch(() => null);
  return !!(snap && snap.exists && (snap.data().templates || {})[tpl.name]);
}

/**
 * Manda una plantilla al cliente si el comercio puede (plan con recordatorios al día y con cupo).
 * io = { whatsapp, quota, usage, GRACE_DAYS, DAY_MS }. Devuelve true si salió.
 */
async function sendTemplateFor(db, token, store, phone, tpl, params, io) {
  if (!io.whatsapp.configured(token) || !store.ownerUid || !(await templateOn(db, tpl))) return false;
  const to = io.whatsapp.waNumber(phone);
  if (!to) return false;
  const acc = await db.collection("ventra_accounts").doc(store.ownerUid).get().then((d) => (d.exists ? d.data() : null)).catch(() => null);
  const paidUntil = acc && acc.paidUntil && acc.paidUntil.toMillis ? acc.paidUntil.toMillis() : 0;
  if (!acc || !io.quota.includedFor(acc.plan) || paidUntil + io.GRACE_DAYS * io.DAY_MS < Date.now()) return false;
  const q = await io.quota.claim(db, store.ownerUid, acc.plan);
  if (!q.ok) return false;
  try {
    await io.whatsapp.sendTemplate(token, to, tpl, params);
    io.usage.track(store.ownerUid, { waReminders: 1 });
    return true;
  } catch (err) {
    await io.quota.refund(db, store.ownerUid, q.source, q.month).catch(() => {});
    logger.warn("Agenda Pro: no salió la plantilla", { tpl: tpl.name, error: err.message });
    return false;
  }
}

/** Aviso de lugar libre al anotado: automático si se puede; si no, queda para que el dueño lo mande a mano. */
async function notifyFreed(db, token, storeId, offer, io) {
  const params = [firstName(offer.entry.name) || "cliente", offer.store.businessName || "el local",
    `${dayWord(offer.entry.dateKey)} a las ${agenda.hhmm(offer.startMin)} con ${firstName(offer.staff.name)}`, offer.link];
  const sent = await sendTemplateFor(db, token, offer.store, offer.entry.phone, TEMPLATES.freed, params, io).catch(() => false);
  // Si dejó email, también le llega por ahí (gratis, sin plantilla)
  if (io.emailOffer) await io.emailOffer(offer).catch((err) => logger.warn("Lista de espera: no salió el email", err.message));
  await db.collection("ventra_stores").doc(storeId).collection("agenda_waitlist").doc(offer.entryId)
    .update({ "offer.via": sent ? "auto" : "owner" }).catch(() => {});
  return sent;
}

/**
 * Diario: a los clientes a los que les toca volver (vence hoy o venció hace hasta 7 días, sin turno, no avisados en este
 * ciclo) les sale "te toca" por WhatsApp. Solo comercios con agenda.comeback.auto y la plantilla aprobada.
 */
async function comebackRun(db, token, io, nowMs = Date.now()) {
  const waOn = await templateOn(db, TEMPLATES.comeback);
  if (!waOn && !io.emailComeback) return { sent: 0, skipped: "plantilla sin aprobar" };
  const today = agenda.localNow(nowMs).dateKey;
  const stores = await db.collection("ventra_stores").where("agenda.comeback.auto", "==", true).get();
  let sent = 0;
  for (const s of stores.docs) {
    const store = s.data();
    if (!store.agenda || !store.agenda.enabled) continue;
    const due = await s.ref.collection("agenda_clients").where("dueDate", ">=", agenda.addDays(today, -7)).where("dueDate", "<=", today).get();
    for (const d of due.docs) {
      const c = { key: d.id, ...d.data() };
      if (!comebackDue(c, today) || !(c.phone || c.email)) continue;
      const staff = ((store.agenda.staff || []).find((x) => x.id === c.lastStaffId && x.active !== false));
      const link = bookLink(store.subdomain, { staffId: staff ? staff.id : null, serviceId: c.lastServiceId });
      // WhatsApp con la plantilla aprobada; si no se puede, por email (si lo dejó y no se dio de baja)
      let via = waOn && c.phone && (await sendTemplateFor(db, token, store, c.phone, TEMPLATES.comeback,
        [firstName(c.name) || "cliente", store.businessName || "el local", staff ? firstName(staff.name) : "nosotros", link], io).catch(() => false)) ? "auto" : "";
      if (!via && io.emailComeback && (await io.emailComeback(s.id, store, c, link).catch(() => false))) via = "email";
      if (via) { sent++; await d.ref.update({ dueNotifiedFor: c.dueDate, dueNotifiedAt: admin.firestore.FieldValue.serverTimestamp(), dueNotifiedBy: via }).catch(() => {}); }
    }
  }
  return { sent };
}

/** Le toca volver: misma regla que comebackDue en apps/frontend/src/services/agendaCore.ts */
function comebackDue(c, today) {
  if (!c || !c.dueDate || !c.rhythmDays) return false;
  const next = (c.upcoming || (c.next ? [c.next] : [])).find((x) => x.dateKey >= today);
  if (next) return false;
  if (c.dueNotifiedFor === c.dueDate) return false;
  return c.dueDate <= agenda.addDays(today, 2) && c.dueDate >= agenda.addDays(today, -Math.max(14, c.rhythmDays));
}

module.exports = { PARTS, OFFER_MIN, TEMPLATES, bookLink, matchWaitlist, freedText, freedBy, onFreed, onBooked, tick, join, notifyFreed, comebackRun, comebackDue, sendTemplateFor, templateOn };
