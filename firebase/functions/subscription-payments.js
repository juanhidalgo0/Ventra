"use strict";
// Cobros de las suscripciones de Ventra que el webhook puede no acreditar.
//
// Caso real (Almacén Doña Juana, 22/11/2026): al terminar la prueba gratis Mercado Pago avisó el
// cobro autorizado cuando todavía estaba "scheduled" (no se acredita) y el cobro aprobado llegó
// como aviso de tipo "payment", que iba solo al control de cobros del Point. No hubo otro aviso:
// la cuenta quedó vencida con el mes cobrado. Por eso:
//  1. un aviso "payment" que es de una suscripción de Ventra acredita su cobro;
//  2. cada hora se le pregunta a Mercado Pago por los cobros aprobados de las suscripciones que
//     están por vencer o vencidas, sin depender de ningún aviso.
// La acreditación es siempre creditAuthorizedPayment (index.js): idempotente por cobro.

const DAY_MS = 24 * 60 * 60 * 1000;
// Solo se acreditan cobros recientes: uno viejo ya se acreditó o se arregló a mano.
const RECENT_DAYS = 20;
// Cuentas que se revisan: vencen dentro de 3 días o vencieron hace menos de 40.
const AHEAD_DAYS = 3;
const BEHIND_DAYS = 40;

/** Id de la suscripción (preapproval) de un pago de Mercado Pago, o null si no es de una suscripción. Pura. */
function subscriptionIdOfPayment(p) {
  if (!p || typeof p !== "object") return null;
  const poi = p.point_of_interaction || {};
  const td = poi.transaction_data || {};
  const meta = p.metadata || {};
  const id = meta.preapproval_id || meta.preapprovalId || td.subscription_id || null;
  if (id) return String(id);
  return null;
}

const toMs = (v) => {
  if (!v) return null;
  if (typeof v.toMillis === "function") return v.toMillis();
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
};

/** Cobros autorizados aprobados y recientes de una búsqueda de /authorized_payments. Pura. */
function creditableAuthorizedPayments(results, now = Date.now(), recentDays = RECENT_DAYS) {
  return (Array.isArray(results) ? results : []).filter((ap) => {
    if (!ap || !ap.id) return false;
    if (!ap.payment || ap.payment.status !== "approved") return false;
    const at = toMs(ap.debit_date) || toMs(ap.date_created) || toMs(ap.last_modified);
    return at != null && at >= now - recentDays * DAY_MS && at <= now + DAY_MS;
  }).map((ap) => String(ap.id));
}

/**
 * Cobros rechazados y recientes (para avisarle al cliente aunque el aviso de MP no haya llegado).
 * Caso real (sslaggiard, 19/12/2026): MP rechazó el cobro por antifraude y no llegó ningún aviso,
 * así que el cliente no se enteró. Pura.
 */
function rejectedAuthorizedPayments(results, now = Date.now(), recentDays = RECENT_DAYS) {
  return (Array.isArray(results) ? results : []).filter((ap) => {
    if (!ap || !ap.id || !ap.payment || ap.payment.status !== "rejected") return false;
    const at = toMs(ap.debit_date) || toMs(ap.date_created) || toMs(ap.last_modified);
    return at != null && at >= now - recentDays * DAY_MS && at <= now + DAY_MS;
  }).map((ap) => ({ id: String(ap.id), detail: ap.payment.status_detail || null, amount: ap.transaction_amount || null }));
}

/** ¿Hay que preguntarle a Mercado Pago por los cobros de esta cuenta? Pura. */
function needsReconcile(acc, now = Date.now()) {
  if (!acc || !acc.mpPreapprovalId) return false;
  const until = toMs(acc.paidUntil);
  // Se suscribió sin prueba y el primer cobro no se acreditó (el aviso se puede perder): hay que mirar
  if (until == null) return acc.status === "active";
  return until <= now + AHEAD_DAYS * DAY_MS && until >= now - BEHIND_DAYS * DAY_MS;
}

/**
 * Cobros que Mercado Pago todavía puede lograr (programados para hoy, en proceso o por reintentar). Si
 * el mes se paga por otro lado, quedan cubiertos: si entran, se devuelven. Los de más adelante no: son
 * del mes que viene. Pura.
 */
function openCharges(results, now = Date.now(), recentDays = RECENT_DAYS) {
  return (Array.isArray(results) ? results : []).filter((ap) => {
    if (!ap || !ap.id || ap.status === "cancelled") return false;
    const st = (ap.payment && ap.payment.status) || "pending";
    if (!["pending", "in_process", "authorized", "rejected"].includes(st)) return false;
    const at = toMs(ap.debit_date) || toMs(ap.date_created);
    return at != null && at >= now - recentDays * DAY_MS && at <= now + DAY_MS / 2;
  }).map((ap) => String(ap.id));
}

/** Cobros que se acreditaron y después volvieron atrás (devueltos o desconocidos por el titular). Pura. */
function reversedCharges(results) {
  return (Array.isArray(results) ? results : [])
    .filter((ap) => ap && ap.id && ap.payment && ["refunded", "charged_back"].includes(ap.payment.status))
    .map((ap) => ({ id: String(ap.id), status: ap.payment.status, amount: ap.transaction_amount || null, mpPaymentId: ap.payment.id || null }));
}

/** Todos los cobros de una suscripción en Mercado Pago. */
async function chargesOf(preapprovalId, accessToken, fetchImpl = fetch) {
  const resp = await fetchImpl(`https://api.mercadopago.com/authorized_payments/search?preapproval_id=${encodeURIComponent(preapprovalId)}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) throw new Error(`MP authorized_payments/search ${resp.status}`);
  return (await resp.json()).results || [];
}

/**
 * Estado de la cuenta después de un cobro aprobado: manda el de la suscripción que cobró, si es la de la
 * cuenta. Un cobro que entra tarde no vuelve a poner "activa" a quien ya se dio de baja. Pura.
 */
function statusAfterCharge(acc, sub) {
  const a = acc || {}, s = sub || {};
  if (a.mpPreapprovalId && String(a.mpPreapprovalId) !== String(s.id)) return a.status || "active";
  return s.status === "cancelled" || s.status === "paused" ? s.status : "active";
}

/** Busca en Mercado Pago los cobros de una suscripción y acredita los aprobados (credit: id → Promise). */
// onRejected (opcional): recibe cada cobro rechazado reciente { id, detail, amount } para anotarlo.
async function creditApprovedForPreapproval(preapprovalId, accessToken, credit, { now = Date.now(), fetchImpl = fetch, log, onRejected } = {}) {
  const url = `https://api.mercadopago.com/authorized_payments/search?preapproval_id=${encodeURIComponent(preapprovalId)}`;
  const resp = await fetchImpl(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) throw new Error(`MP authorized_payments/search ${resp.status} ${(await resp.text().catch(() => "")).slice(0, 300)}`);
  const data = await resp.json();
  if (log) log(summarize(data.results));
  const ids = creditableAuthorizedPayments(data.results, now);
  for (const id of ids) await credit(id);
  if (onRejected) for (const r of rejectedAuthorizedPayments(data.results, now)) await onRejected(r);
  return ids;
}

/** Resumen corto de los cobros de una suscripción para los registros. Pura. */
function summarize(results) {
  const list = Array.isArray(results) ? results : [];
  if (!list.length) return "sin cobros";
  return list.slice(-6).map((ap) => `${ap.id}:${ap.status}/${(ap.payment && ap.payment.status) || "-"}@${String(ap.debit_date || ap.date_created || "").slice(0, 10)}`).join(" ");
}

/** ¿El error es "eso no existe" en Mercado Pago (404)? Entonces reintentar no sirve. Pura. */
function notFoundInMp(err) {
  const e = err || {};
  return Number(e.status || e.statusCode) === 404 || /\b404\b|not[ _]found/i.test(String(e.message || ""));
}

module.exports = { openCharges, reversedCharges, chargesOf, statusAfterCharge, notFoundInMp, rejectedAuthorizedPayments, summarize, subscriptionIdOfPayment, creditableAuthorizedPayments, needsReconcile, creditApprovedForPreapproval, RECENT_DAYS };
