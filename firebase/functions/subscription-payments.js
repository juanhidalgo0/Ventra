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

/** ¿Hay que preguntarle a Mercado Pago por los cobros de esta cuenta? Pura. */
function needsReconcile(acc, now = Date.now()) {
  if (!acc || !acc.mpPreapprovalId) return false;
  const until = toMs(acc.paidUntil);
  if (until == null) return false; // nunca pagó ni empezó prueba: el primer cobro llega por el webhook de alta
  return until <= now + AHEAD_DAYS * DAY_MS && until >= now - BEHIND_DAYS * DAY_MS;
}

/** Busca en Mercado Pago los cobros de una suscripción y acredita los aprobados (credit: id → Promise). */
async function creditApprovedForPreapproval(preapprovalId, accessToken, credit, { now = Date.now(), fetchImpl = fetch, log } = {}) {
  const url = `https://api.mercadopago.com/authorized_payments/search?preapproval_id=${encodeURIComponent(preapprovalId)}`;
  const resp = await fetchImpl(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) throw new Error(`MP authorized_payments/search ${resp.status} ${(await resp.text().catch(() => "")).slice(0, 300)}`);
  const data = await resp.json();
  if (log) log(summarize(data.results));
  const ids = creditableAuthorizedPayments(data.results, now);
  for (const id of ids) await credit(id);
  return ids;
}

/** Resumen corto de los cobros de una suscripción para los registros. Pura. */
function summarize(results) {
  const list = Array.isArray(results) ? results : [];
  if (!list.length) return "sin cobros";
  return list.slice(-6).map((ap) => `${ap.id}:${ap.status}/${(ap.payment && ap.payment.status) || "-"}@${String(ap.debit_date || ap.date_created || "").slice(0, 10)}`).join(" ");
}

module.exports = { summarize, subscriptionIdOfPayment, creditableAuthorizedPayments, needsReconcile, creditApprovedForPreapproval, RECENT_DAYS };
