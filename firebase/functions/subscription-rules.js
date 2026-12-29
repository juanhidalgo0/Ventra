// Reglas de vencimiento de las suscripciones de Ventra.
//
// - La cuenta está paga hasta `paidUntil`.
// - Después hay GRACE_DAYS días de gracia en los que la app funciona normal.
// - Pasada la gracia, la app queda en solo lectura.
// - Al renovar dentro de la gracia, el mes nuevo se cuenta desde el vencimiento
//   original: los días de gracia usados se descuentan solos.
// - Al renovar ya en solo lectura, el mes arranca desde el pago (no se cobran
//   los días bloqueados).

const GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Suma meses de calendario; si el día no existe (31 -> febrero) usa el último del mes. */
function addMonths(date, months) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/**
 * Nueva fecha de vencimiento al acreditarse un pago de `months` meses. `graceDays`: los de la cuenta
 * (graceDaysFor); después de una prueba sin tarjeta es 0, así no se cobran los días que estuvo bloqueada.
 */
function nextPaidUntil(currentPaidUntil, paymentDate, months = 1, graceDays = GRACE_DAYS) {
  const paidAt = new Date(paymentDate);
  if (!currentPaidUntil) return addMonths(paidAt, months);
  const current = new Date(currentPaidUntil);
  const graceEnd = new Date(current.getTime() + graceDays * DAY_MS);
  // Todavía vigente o en gracia: se extiende desde el vencimiento original
  if (paidAt.getTime() <= graceEnd.getTime()) return addMonths(current, months);
  // Ya estaba en solo lectura: arranca desde el pago
  return addMonths(paidAt, months);
}

// ─── Prueba gratis ───
// Las cuentas nuevas usan Ventra TRIAL_DAYS días sin pagar. La suscripción de Mercado Pago se crea
// con la tarjeta cargada y el primer cobro en TRIAL_DAYS días (start_date): ese día empieza el primer
// mes pago, así los días de prueba no se descuentan del plan. Mientras dura, `paidUntil` es el fin
// de la prueba; el primer cobro lo extiende un mes desde ahí (nextPaidUntil).
// Una sola prueba por cuenta de Google y por cuenta de Mercado Pago que paga (colección
// ventra_trials: el correo, o "mp:<payer_id>" desde los planes de subscription-plans.js).
const TRIAL_DAYS = 7;

/** ¿Le corresponde la prueba a esta cuenta? `usedEmails`: si alguno de sus correos ya la usó. Pura. */
function trialEligible(account, usedEmails) {
  const a = account || {};
  if (a.paidUntil || a.trialStartedAt || a.trialUsed) return false;
  return !usedEmails;
}

/** Quien llega invitado por otro comercio (referrals.js) prueba un mes entero */
const REFERRAL_TRIAL_DAYS = 30;

/** Fechas que se le mandan a Mercado Pago: primer cobro en `days` días. Pura. */
function trialDates(nowMs, days = TRIAL_DAYS) {
  const start = new Date(nowMs + days * DAY_MS);
  // start_date solo lo toma junto con end_date: se pone lejos (hay que renovar la suscripción en 10 años)
  return { start_date: start.toISOString(), end_date: addMonths(new Date(nowMs), 120).toISOString() };
}

/**
 * Fin de la prueba al autorizar la tarjeta: el primer cobro que informa Mercado Pago, acotado
 * entre 1 y `days` + 1 días desde ahora (si no lo informa o es raro, `days` días). Pura.
 */
function trialEnd(sub, nowMs, days = TRIAL_DAYS) {
  const s = sub || {};
  const ar = s.auto_recurring || {};
  const t = Date.parse(s.next_payment_date || ar.start_date || "");
  if (Number.isFinite(t) && t >= nowMs + DAY_MS && t <= nowMs + (days + 1) * DAY_MS) return new Date(t);
  return new Date(nowMs + days * DAY_MS);
}

/** Clave de ventra_trials para un correo (sin guardar el correo a la vista). */
const trialKey = (email) => require("crypto").createHash("sha256").update(String(email || "").trim().toLowerCase()).digest("hex").slice(0, 40);

// ─── Prueba sin tarjeta (desde 2026-12-10) ───
// Entra con Google y usa su Ventra TRIAL_DAYS días sin cargar nada (startVentraTrial). En la cuenta:
//   trialNoCard: true      mientras no cargó la tarjeta (se borra cuando Mercado Pago la autoriza)
//   trialNoCardAt          cuándo empezó (queda para siempre: así se sabe de dónde vino)
//   trialEndsAt = paidUntil   fin de la prueba
// Sin tarjeta no hay gracia: al terminar la prueba queda en solo lectura. Si carga la tarjeta antes,
// la suscripción de Mercado Pago se arma con los días que le quedan (primer cobro al terminar).

const tsMs = (v) => (v == null ? null : typeof v === "number" ? v : v.toMillis ? v.toMillis() : v.toDate ? v.toDate().getTime() : Date.parse(v) || null);

/**
 * ¿Se dio de baja en la prueba, antes del primer cobro? Nunca pagó: paidUntil sigue siendo el fin de
 * la prueba (el primer cobro lo movería). Caso giaguolle23 (dic-2026): canceló y le quedaban 7 días
 * de gracia gratis. Pura.
 */
function cancelledBeforeFirstCharge(account) {
  const a = account || {};
  if (a.status !== "cancelled") return false;
  const until = tsMs(a.paidUntil), end = tsMs(a.trialEndsAt);
  return !!until && until === end;
}

/**
 * Días de gracia de una cuenta: 0 mientras está en la prueba sin tarjeta y si se dio de baja antes
 * del primer cobro (la gracia es para quien ya paga y le falló un cobro). Pura.
 */
function graceDaysFor(account) {
  if (account && account.trialNoCard) return 0;
  if (cancelledBeforeFirstCharge(account)) return 0;
  return GRACE_DAYS;
}

/**
 * Gracia para acreditar un cobro: 0 si es el primero después de una prueba sin tarjeta que ya había
 * terminado (cargó la tarjeta tarde y MP cobró en el acto: el mes arranca ese día). Pura.
 */
function paymentGraceDaysFor(account) {
  const a = account || {};
  if (a.trialNoCardAt && !a.trialCardAt && tsMs(a.trialEndsAt) && tsMs(a.trialEndsAt) === tsMs(a.paidUntil)) return 0;
  // Se había dado de baja en la prueba y vuelve a pagar: el mes arranca el día del pago
  if (cancelledBeforeFirstCharge(a)) return 0;
  return GRACE_DAYS;
}

/**
 * Días de prueba que le quedan a una cuenta sin tarjeta (para la suscripción de MP: el primer cobro
 * cae al terminar). 0 si no está en esa prueba o ya terminó. Pura.
 */
function noCardTrialDaysLeft(account, nowMs) {
  const a = account || {};
  const end = tsMs(a.trialEndsAt);
  if (!a.trialNoCard || !end || end <= nowMs) return 0;
  return Math.max(1, Math.ceil((end - nowMs) / DAY_MS));
}

/**
 * ¿Qué hacer cuando alguien toca "Empezá gratis"? Pura.
 *   "start"  → arranca la prueba sin tarjeta
 *   "open"   → ya tiene Ventra andando (prueba o pago): se lo abre
 *   "pay"    → ya usó la prueba (o pagó alguna vez y venció): tiene que suscribirse
 * account: ventra_accounts/{uid} (o null); usedEmail: el correo ya está en ventra_trials.
 */
function noCardTrialAction(account, usedEmail, nowMs) {
  const a = account || {};
  const until = tsMs(a.paidUntil);
  if (until && nowMs <= until + graceDaysFor(a) * DAY_MS) return "open";
  if (a.status === "active" && a.mpPreapprovalId) return "open"; // cobro en camino
  if (a.coveredBy) return "open"; // lo paga otra cuenta de su grupo
  return trialEligible(a, usedEmail || !!a.trialDenied) ? "start" : "pay";
}

/** Días después del fin de la prueba sin tarjeta (sin pagar) en que se borran los datos */
const PURGE_DAYS = 60;

/**
 * ¿Toca borrar los datos de esta cuenta? Solo pruebas sin tarjeta que nunca dejaron la tarjeta ni
 * pagaron, con el plan sin extender a mano (paidUntil sigue siendo el fin de la prueba), fuera de
 * un grupo de comercios y con PURGE_DAYS cumplidos desde que terminó.
 */
function noCardPurgeDue(account, nowMs) {
  const a = account || {};
  if (!a.trialNoCard || a.status === "purged" || a.status === "active" || a.trialCardAt || a.trialCardAddedAt || a.coveredBy || a.groupId) return false;
  const until = tsMs(a.paidUntil);
  if (!until || until !== tsMs(a.trialEndsAt)) return false;
  return nowMs >= until + PURGE_DAYS * DAY_MS;
}

module.exports = {
  GRACE_DAYS, DAY_MS, TRIAL_DAYS, REFERRAL_TRIAL_DAYS, PURGE_DAYS, addMonths, nextPaidUntil, trialEligible, trialDates, trialEnd, trialKey,
  graceDaysFor, paymentGraceDaysFor, cancelledBeforeFirstCharge, noCardTrialDaysLeft, noCardTrialAction, noCardPurgeDue,
};
