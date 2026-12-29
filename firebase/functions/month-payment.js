"use strict";
// "Pagar este mes ahora": pago suelto de un mes con Mercado Pago (Checkout Pro), para quien tiene
// la suscripción vencida o con un cobro rechazado. Ahí puede pagar con el dinero de su cuenta de
// Mercado Pago, otra tarjeta, etc. Caso real: sslaggiard (19/12/2026), MP rechazó su Visa por
// antifraude y tenía plata en la cuenta, pero la suscripción solo cobra la tarjeta.
//
//  - La preferencia lleva external_reference "vmonth:<uid>:<ms>" y avisa al webhook de Ventra.
//  - Al aprobarse, se acredita un mes como un cobro de la suscripción (payments/mp-<id>), con las
//    mismas reglas de gracia. Es idempotente por pago.
//  - Si la suscripción tenía un cobro rechazado que Mercado Pago sigue reintentando, ese cobro queda
//    "cubierto" (coveredCharges): si después entra, se devuelve solo (index.js) y no cobra dos veces.
//  - Por si el aviso no llega: la vuelta a Mi cuenta (?mes=ok&payment_id=…) y el control de cada hora
//    buscan el pago por su referencia.

const PREFIX = "vmonth:";
const DAY_MS = 24 * 60 * 60 * 1000;
// Un cobro rechazado de hace menos que esto se ofrece pagar aparte (y se cubre)
const ISSUE_DAYS = 20;
// El link sirve unos días; el control de cada hora busca el pago mientras tanto
const PENDING_DAYS = 3;

const toMs = (v) => {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.toDate === "function") return v.toDate().getTime();
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/** Referencia de un pago del mes. Pura. */
const refFor = (uid, nowMs) => `${PREFIX}${uid}:${nowMs}`;

/** uid de una referencia "vmonth:<uid>:<ms>", o null. Pura. */
function uidOfRef(ref) {
  const m = /^vmonth:([A-Za-z0-9_-]{6,128}):\d+$/.exec(String(ref || ""));
  return m ? m[1] : null;
}

/** ¿Tiene un cobro rechazado reciente (lastPaymentIssue)? Pura. */
function recentIssue(acc, nowMs = Date.now()) {
  const i = (acc && acc.lastPaymentIssue) || null;
  const at = i && toMs(i.at);
  return !!(i && at && nowMs - at <= ISSUE_DAYS * DAY_MS);
}

/**
 * ¿Puede pagar un mes suelto? { ok, reason }. Pura.
 * Sí: vencida (gracia o solo lectura), o con un cobro rechazado reciente aunque falten días.
 * No: lo paga otra cuenta del grupo, acceso gratis, borrada, prueba sin tarjeta (deja la tarjeta),
 * nunca tuvo plan, o al día y sin problemas de cobro.
 */
function eligibility(acc, nowMs = Date.now()) {
  const a = acc || {};
  if (a.coveredBy) return { ok: false, reason: "covered" };
  if (a.freeAccess) return { ok: false, reason: "free" };
  if (a.status === "purged") return { ok: false, reason: "purged" };
  if (a.trialNoCard) return { ok: false, reason: "no_card_trial" };
  const until = toMs(a.paidUntil);
  if (!until) return { ok: false, reason: "never_paid" };
  if (until < nowMs || recentIssue(a, nowMs)) return { ok: true, reason: until < nowMs ? "expired" : "issue" };
  return { ok: false, reason: "up_to_date" };
}

/**
 * Cobros de la suscripción que quedan cubiertos al pagar el mes aparte: los rechazados recientes que
 * Mercado Pago puede reintentar (payment_issues). issues: [{ id, at }]. Pura.
 */
function chargesToCover(issues, nowMs = Date.now()) {
  return (Array.isArray(issues) ? issues : [])
    // Los avisos de débito pausado ("paused-…") no son un cobro
    .filter((i) => i && i.id && !String(i.id).startsWith("paused-") && toMs(i.at) && nowMs - toMs(i.at) <= ISSUE_DAYS * DAY_MS)
    .map((i) => String(i.id));
}

/** ¿Puede reactivar el débito que Mercado Pago pausó? Con lo ya pago vigente: vencida, primero paga el mes. Pura. */
function canResume(acc, nowMs = Date.now()) {
  const a = acc || {};
  return !!a.mpPreapprovalId && a.status === "paused" && !a.coveredBy && !a.freeAccess && (toMs(a.paidUntil) || 0) > nowMs;
}

/** Cuerpo de la preferencia de Checkout Pro. Pura. */
function preferenceBody({ uid, email, amount, planName, notificationUrl, nowMs = Date.now() }) {
  const back = (s) => `https://ventra.store/cuenta.html?mes=${s}`;
  return {
    items: [{ id: "ventra-mes", title: `${planName || "Ventra"} · 1 mes`, quantity: 1, unit_price: Number(amount), currency_id: "ARS" }],
    payer: email ? { email } : undefined,
    external_reference: refFor(uid, nowMs),
    notification_url: notificationUrl,
    back_urls: { success: back("ok"), pending: back("pendiente"), failure: back("error") },
    auto_return: "approved",
    statement_descriptor: "VENTRA",
    // Un solo pago, sin cuotas
    payment_methods: { installments: 1 },
    expires: true,
    expiration_date_to: new Date(nowMs + PENDING_DAYS * DAY_MS).toISOString(),
    metadata: { ventra_month_uid: uid },
  };
}

/**
 * Por qué una cuenta vencida (gracia o solo lectura) no está al día, para el admin: { key, label }. Pura.
 * Con esto se ve de un vistazo a quién escribirle (tarjeta rechazada) y a quién no (canceló).
 */
function overdueReason(acc, nowMs = Date.now()) {
  const a = acc || {};
  if (a.coveredBy) return { key: "group", label: "Lo paga su grupo" };
  if (a.trialNoCard) return { key: "no_card", label: "Prueba sin tarjeta: no dejó la tarjeta" };
  const until = toMs(a.paidUntil), end = toMs(a.trialEndsAt);
  if (a.status === "cancelled") return until && until === end ? { key: "cancelled_trial", label: "Canceló en la prueba, antes del primer cobro" } : { key: "cancelled", label: "Se dio de baja" };
  if (recentIssue(a, nowMs)) {
    const d = String((a.lastPaymentIssue || {}).detail || "");
    if (/high_risk/.test(d)) return { key: "card_risk", label: "Tarjeta frenada por el antifraude de Mercado Pago" };
    if (/insufficient/.test(d)) return { key: "card_funds", label: "Tarjeta sin saldo" };
    return { key: "card_rejected", label: `Tarjeta rechazada${d && d !== "rejected" ? ` (${d.replace(/^cc_rejected_/, "").replace(/_/g, " ")})` : ""}` };
  }
  if (a.status === "paused") return { key: "paused", label: "Mercado Pago pausó la suscripción (varios rechazos)" };
  if (a.status === "pending_payment") return { key: "pending", label: "Eligió el plan y no terminó de pagar" };
  if (!a.mpPreapprovalId || a.status === "manual") return { key: "manual", label: "Paga por transferencia: venció" };
  if (a.status === "active") return { key: "waiting", label: "Débito activo: esperando el cobro de Mercado Pago" };
  return { key: "other", label: a.status ? `Estado en Mercado Pago: ${a.status}` : "Sin pago" };
}

/** ¿Este pago de MP es un mes suelto de Ventra aprobado? Devuelve el uid o null. Pura. */
function approvedMonthUid(p) {
  if (!p || p.status !== "approved") return null;
  return uidOfRef(p.external_reference);
}

/** Reintentos (uno por hora) de una devolución que falló antes de pedir que se haga a mano */
const REFUND_TRIES = 6;

module.exports = {
  canResume, REFUND_TRIES, overdueReason, PREFIX, ISSUE_DAYS, PENDING_DAYS, refFor, uidOfRef, recentIssue, eligibility, chargesToCover, preferenceBody, approvedMonthUid };
