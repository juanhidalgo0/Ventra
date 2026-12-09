/**
 * Gift cards y abonos de la agenda: ventra_stores/{id}/agenda_vouchers/{código}.
 *  - kind 'gift': vale por uno o más servicios ("Vale por 1 corte"). No maneja saldo en pesos.
 *  - kind 'member': abono por mes, con period (se renueva).
 * Los dos: { includes: [{ serviceId, qty, price }], credits: { [serviceId]: cuántos le quedan } } hasta validUntil.
 * Los vende el comercio desde la app (él cobra); el cliente pone su código al reservar. Cada uso queda en
 * uses[turno], así descontar y devolver no se repite aunque el aviso llegue dos veces.
 * En el turno: booking.credit = { code, kind, label, amount, status: 'used' | 'returned' }.
 * Misma cuenta en apps/frontend/src/services/agendaVouchers.ts (al usarlo desde la app).
 * Prueba: node firebase/test/agenda-vouchers.test.cjs
 */
const crypto = require("crypto");

const CODE_RE = /^[A-Z0-9]{8}$/;
const cleanCode = (v) => String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
const refOf = (db, storeId, code) => db.collection("ventra_stores").doc(storeId).collection("agenda_vouchers").doc(code);
const labelOf = (v) => (v.kind === "member" ? `Abono ${v.planName || ""}`.trim() : "Gift card");

/**
 * Cuánto cubre de un turno. o = { price, coverable (el servicio sin extras), sized (con tamaño de vehículo), serviceId, dateKey, today }.
 * Devuelve { error } o { amount }. Puede cubrir $0 (servicio sin precio) y gastar igual una visita.
 * Con tamaño cubre hasta el precio con el que se vendió: un vale de lavado no paga el de una camioneta.
 */
function cover(v, o) {
  if (!v || v.active === false) return { error: "Ese código no existe o ya no está activo" };
  const member = v.kind === "member";
  if (v.validUntil && v.validUntil < o.today) return { error: member ? "El abono está vencido: hay que renovarlo" : "La gift card está vencida" };
  const inc = (v.includes || []).find((i) => i.serviceId === o.serviceId);
  if (!inc) return { error: member ? "El abono no incluye ese servicio" : "La gift card no es para ese servicio" };
  if (!(Number((v.credits || {})[o.serviceId]) > 0)) return { error: member ? "El abono no tiene visitas disponibles para ese servicio" : "La gift card ya se usó" };
  if (v.validUntil && o.dateKey > v.validUntil) return { error: member ? "El abono vence antes de ese día" : "La gift card vence antes de ese día" };
  const worth = Math.min(Math.max(0, Number(o.price) || 0), Math.max(0, Number(o.coverable) || 0));
  return { amount: o.sized && Number(inc.price) > 0 ? Math.min(worth, Number(inc.price)) : worth };
}

/** El voucher después de usarlo en un turno */
function takePatch(v, bookingId, { amount, serviceId, dateKey, name }) {
  return {
    credits: { ...v.credits, [serviceId]: Number(v.credits[serviceId]) - 1 },
    uses: { ...(v.uses || {}), [bookingId]: { amount, serviceId, dateKey, name: name || "", at: Date.now(), period: v.period || 1 } },
  };
}

/** El voucher con lo de ese turno devuelto; null si no lo había usado. De un mes ya renovado no se devuelve la visita. */
function backPatch(v, bookingId) {
  const use = (v.uses || {})[bookingId];
  if (!use) return null;
  const uses = { ...v.uses };
  delete uses[bookingId];
  const same = (use.period || 1) === (v.period || 1);
  return { uses, ...(same ? { credits: { ...v.credits, [use.serviceId]: (Number((v.credits || {})[use.serviceId]) || 0) + 1 } } : {}) };
}

/** Turno cancelado o borrado que había usado un voucher: vuelve la visita (lo llama ventraBookingWritten) */
async function onBookingWritten(db, storeId, bookingId, before, after) {
  const credit = (after && after.credit) || (!after && before && before.credit);
  if (!credit || credit.status !== "used" || (after && after.status !== "CANCELLED")) return false;
  const bookingRef = db.collection("ventra_stores").doc(storeId).collection("bookings").doc(bookingId);
  const vRef = refOf(db, storeId, credit.code);
  return db.runTransaction(async (tx) => {
    const [b, v] = [await tx.get(bookingRef), await tx.get(vRef)];
    const t = b.exists ? b.data() : null;
    if (t && (t.status !== "CANCELLED" || !t.credit || t.credit.status !== "used")) return false;
    const patch = v.exists ? backPatch(v.data(), bookingId) : null;
    if (patch) tx.update(vRef, patch);
    if (t) tx.update(bookingRef, { credit: { ...t.credit, status: "returned" } });
    return !!patch;
  });
}

/** Lo que ve el cliente con su código (sin teléfonos ni cobros) */
function publicView(code, v, today) {
  return {
    code, kind: v.kind, name: v.name || "", active: v.active !== false, expired: !!(v.validUntil && v.validUntil < today), validUntil: v.validUntil || null,
    items: (v.includes || []).map((i) => ({ serviceId: i.serviceId, name: i.serviceName || "", price: Number(i.price) || 0, qty: Number(i.qty) || 0, left: Math.max(0, Number((v.credits || {})[i.serviceId]) || 0) })),
    ...(v.kind === "member" ? { planName: v.planName || "" } : { title: v.title || "Gift card", from: v.from || "", message: v.message || "" }),
  };
}

/** POST { storeId, code } → la gift card o el abono. Hasta 60 consultas por hora por conexión. */
async function lookup(db, req, res, { clientIp, today }) {
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });
  const storeId = String((req.body || {}).storeId || "").slice(0, 80), code = cleanCode((req.body || {}).code);
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(storeId) || !CODE_RE.test(code)) return res.status(400).json({ error: "Revisá el código: son 8 letras y números" });
  const rate = db.collection("ventra_agenda_rate").doc("v_" + crypto.createHash("sha256").update(storeId + "|" + clientIp(req)).digest("hex").slice(0, 38));
  const hourAgo = Date.now() - 3600000;
  const recent = (((await rate.get()).data() || {}).at || []).filter((t) => t > hourAgo);
  if (recent.length >= 60) return res.status(429).json({ error: "Probaste muchas veces. Esperá un rato." });
  await rate.set({ at: recent.concat(Date.now()) });
  const snap = await refOf(db, storeId, code).get();
  if (!snap.exists || snap.data().active === false) return res.status(404).json({ error: "No encontramos ese código en este comercio" });
  return res.json(publicView(code, snap.data(), today));
}

module.exports = { CODE_RE, cleanCode, refOf, labelOf, cover, takePatch, backPatch, onBookingWritten, publicView, lookup };
