"use strict";
// Suscripción de Ventra con un "plan de suscripción" de Mercado Pago por comercio.
//
// Antes la suscripción se creaba a nombre de un correo (payer_email) y Mercado Pago rechazaba el
// pago si la persona entraba con otra cuenta: por eso /empezar pedía "tu correo de Mercado Pago".
// Con un plan, quien paga entra con la cuenta de MP que quiera y no se le pide nada.
//
// Lo que se vio con un pago real (05/12/2026):
//  - La suscripción que sale del plan NO trae external_reference ni el correo de quien pagó: trae
//    preapproval_plan_id. Por eso cada alta tiene su propio plan y ventra_mp_plans/{planId} dice
//    de qué cuenta es.
//  - Mercado Pago puede mostrar "Algo salió mal" al terminar aunque la suscripción quedó hecha.
//    Quien lo ve lo intenta de nuevo: el mismo link (o uno nuevo) crearía una segunda suscripción
//    que cobraría dos veces. Se reusa el link mientras está pendiente y una segunda suscripción
//    autorizada se da de baja sola (subscriptionAction).
//  - La prueba gratis de una sola vez se controlaba por el correo de MP: ahora también por la
//    cuenta de MP que paga (payer_id), que se conoce recién cuando autoriza la tarjeta.

const API = "https://api.mercadopago.com";
const PLANS_COLLECTION = "ventra_mp_plans";
// Un link de pago pendiente se reusa hasta 3 días (después se arma uno nuevo)
const REUSE_MS = 3 * 24 * 3600e3;

async function mpFetch(token, method, path, body, fetchImpl = fetch, extraHeaders) {
  const resp = await fetchImpl(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(extraHeaders || {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text().catch(() => "");
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { /* respuesta que no es JSON */ }
  if (!resp.ok) {
    const err = new Error(`MP ${method} ${path} → ${resp.status} ${text.slice(0, 300)}`);
    err.status = resp.status;
    throw err;
  }
  return data;
}

/** Cuerpo del plan de Mercado Pago de un alta. Pura. */
function planBody({ reason, amount, trialDays, uid, backUrl }) {
  return {
    reason,
    // El plan lo guarda (la suscripción no lo hereda): sirve para buscarlo a mano en Mercado Pago
    external_reference: uid,
    back_url: backUrl,
    auto_recurring: {
      frequency: 1,
      frequency_type: "months",
      transaction_amount: amount,
      currency_id: "ARS",
      ...(trialDays > 0 ? { free_trial: { frequency: trialDays, frequency_type: "days" } } : {}),
    },
  };
}

/** Lo que tiene que coincidir para reusar el link de pago pendiente. Pura. */
const offerOf = ({ plan, amount, trialDays }) => ({ plan, amount: Number(amount), trialDays: Number(trialDays) || 0 });

const ms = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : v ? new Date(v).getTime() || 0 : 0);

/** ¿Se puede mandar de nuevo el link del plan que ya tiene la cuenta? Pura. */
function reusablePlan(acc, offer, now = Date.now()) {
  const a = acc || {};
  if (!a.mpPlanId || !a.mpPlanInitPoint || a.status !== "pending_payment") return false;
  const o = a.mpPlanOffer || {};
  const want = offerOf(offer);
  if (o.plan !== want.plan || Number(o.amount) !== want.amount || (Number(o.trialDays) || 0) !== want.trialDays) return false;
  return now - ms(a.mpPlanAt) < REUSE_MS;
}

/** Crea el plan y devuelve { id, initPoint } (sin el `activation=true` que rompe el checkout). */
async function createPlan(token, body, fetchImpl) {
  const plan = await mpFetch(token, "POST", "/preapproval_plan", body, fetchImpl);
  if (!plan.id || !plan.init_point) throw new Error("Mercado Pago no devolvió el link del plan");
  return { id: String(plan.id), initPoint: cleanInitPoint(plan.init_point) };
}

/** MP agrega `activation=true` desde agosto de 2026 y con eso el checkout abre "Esta página no existe". Pura. */
function cleanInitPoint(url) {
  return String(url || "").replace(/([?&])activation=true&?/, "$1").replace(/[?&]$/, "");
}

/** Apaga un plan que ya no se usa (nadie más puede suscribirse con ese link). Nunca falla. */
async function cancelPlan(token, planId, fetchImpl) {
  if (!planId) return false;
  try {
    await mpFetch(token, "PUT", `/preapproval_plan/${encodeURIComponent(planId)}`, { status: "cancelled" }, fetchImpl);
    return true;
  } catch {
    return false;
  }
}

/** Suscripciones que salieron de un plan, la más nueva primero. */
async function subscriptionsOfPlan(token, planId, fetchImpl) {
  const data = await mpFetch(token, "GET", `/preapproval/search?preapproval_plan_id=${encodeURIComponent(planId)}`, null, fetchImpl);
  return (data.results || []).slice().sort((a, b) => ms(b.date_created) - ms(a.date_created));
}

/** La suscripción que cobra (autorizada o pausada) de un plan, o null. */
async function liveSubscriptionOfPlan(token, planId, fetchImpl) {
  const list = await subscriptionsOfPlan(token, planId, fetchImpl);
  return list.find((s) => s.status === "authorized" || s.status === "paused") || null;
}

/** Cuenta de Ventra de una suscripción: la de siempre (external_reference) o la del plan. */
async function uidOfSubscription(db, sub) {
  if (!sub) return null;
  if (sub.external_reference) return String(sub.external_reference);
  if (!sub.preapproval_plan_id) return null;
  const snap = await db.collection(PLANS_COLLECTION).doc(String(sub.preapproval_plan_id)).get();
  return snap.exists ? (snap.data().uid || null) : null;
}

/**
 * ¿Se puede ofrecer otra vez el link de un plan con prueba gratis? Mercado Pago la da una sola vez por
 * persona en cada plan y un intento con la tarjeta rechazada ya la gasta: el siguiente se cobra el
 * mismo día (caso de una clienta, 09/12/2026). Si el plan ya tuvo un intento, hace falta uno nuevo.
 */
async function trialStillFresh(token, planId, fetchImpl) {
  try {
    return (await subscriptionsOfPlan(token, planId, fetchImpl)).length === 0;
  } catch {
    return false; // sin saberlo, un plan nuevo es lo seguro
  }
}

/**
 * ¿Mercado Pago autorizó la suscripción SIN la prueba que se ofreció? Pasa cuando la persona reintenta
 * dentro de la página de Mercado Pago después de un rechazo: el primer cobro sale el mismo día. Pura.
 */
function trialMissing(sub, now = Date.now()) {
  const ar = (sub && sub.auto_recurring) || null;
  if (!ar || !sub.preapproval_plan_id || ar.free_trial || sub.first_invoice_offset) return false;
  const start = Date.parse(ar.start_date || "");
  return Number.isFinite(start) && start <= now + 12 * 3600e3;
}

/**
 * Qué hacer con un aviso de una suscripción para la cuenta. Pura.
 *  - "apply": es la suscripción de la cuenta (o la nueva que la reemplaza): se anota.
 *  - "ignore": es otra que no manda (pendiente, o una que ya se dio de baja sola).
 *  - "duplicate": es una segunda suscripción autorizada mientras la primera sigue cobrando.
 *    Una pausada no cobra: la nueva la reemplaza y la pausada se da de baja (applyPreapproval). Antes se
 *    daba de baja la nueva y quien tenía el débito pausado no podía volver a ponerlo.
 * `currentLiveStatus` es el estado real en MP de la que tiene la cuenta (solo hace falta si difiere).
 */
function subscriptionAction(acc, subId, subStatus, currentLiveStatus) {
  const a = acc || {};
  const id = String(subId);
  if ((a.mpIgnored || []).map(String).includes(id)) return "ignore";
  if (!a.mpPreapprovalId || String(a.mpPreapprovalId) === id) return "apply";
  if (subStatus !== "authorized") return "ignore";
  return currentLiveStatus === "authorized" ? "duplicate" : "apply";
}

/** Días que se busca en MP la tarjeta que dejó durante la prueba sin tarjeta, si el aviso no llegó */
const TRIAL_WAIT_MS = 10 * 24 * 3600e3;

/**
 * ¿Puede haberse suscripto sin que llegara el aviso de Mercado Pago? El link se reusa 3 días; en la
 * prueba sin tarjeta se busca unos días más, porque si no queda en solo lectura al terminar. Pura.
 */
function waitingSubscription(acc, now = Date.now()) {
  const a = acc || {};
  if (!a.mpPlanId || a.mpPreapprovalId) return false;
  const at = a.mpPlanAt && a.mpPlanAt.toMillis ? a.mpPlanAt.toMillis() : Number(a.mpPlanAt) || 0;
  if (a.status === "pending_payment") return now - at <= REUSE_MS;
  return a.status === "trial" && !!a.trialNoCard && now - at <= TRIAL_WAIT_MS;
}

/** ¿Este cobro es de una suscripción que la cuenta todavía no tiene anotada? Pura. */
function adoptOnPayment(acc, sub) {
  const a = acc || {};
  return !!(sub && sub.id && sub.status === "authorized" && !a.mpPreapprovalId && !(a.mpIgnored || []).map(String).includes(String(sub.id)));
}

/** ¿Este aviso es el de la suscripción que trae la prueba gratis ofrecida? Pura. */
function offerMatches(offer, subId, sub) {
  if (!offer) return false;
  if (offer.preapprovalId && offer.preapprovalId === String(subId)) return true;
  return !!(offer.planId && sub && sub.preapproval_plan_id && offer.planId === String(sub.preapproval_plan_id));
}

/** Clave de ventra_trials de la cuenta de Mercado Pago que paga (con trialKey de subscription-rules). Pura. */
const payerTrialId = (payerId) => (payerId ? `mp:${payerId}` : null);

/**
 * Monto nuevo de la suscripción (cambio de plan, precio de grupo). Si Mercado Pago no deja cambiar
 * una suscripción que salió de un plan, se cambia el plan, que es solo de esta cuenta.
 */
async function updateAmount(token, acc, amount, reason, fetchImpl) {
  const ar = { transaction_amount: amount, currency_id: "ARS" };
  try {
    await mpFetch(token, "PUT", `/preapproval/${encodeURIComponent(acc.mpPreapprovalId)}`, { ...(reason ? { reason } : {}), auto_recurring: ar }, fetchImpl);
    return "subscription";
  } catch (err) {
    if (!acc.mpPlanId) throw err;
    await mpFetch(token, "PUT", `/preapproval_plan/${encodeURIComponent(acc.mpPlanId)}`, { ...(reason ? { reason } : {}), auto_recurring: { frequency: 1, frequency_type: "months", ...ar } }, fetchImpl);
    return "plan";
  }
}

/**
 * Suscripción con la tarjeta cargada en /empezar (Card Payment Brick): sin salir de ventra.store ni
 * entrar a Mercado Pago, y sin la pantalla "Algo salió mal" del checkout de MP. Sale del plan de la
 * cuenta (misma prueba gratis y mismo monto) y queda autorizada en el momento.
 */
// deviceId: el identificador del navegador que arma el script de seguridad de Mercado Pago
// (MP_DEVICE_SESSION_ID). MP lo pide en el encabezado X-meli-session-id para no rechazar cobros
// por "riesgo alto" (cc_rejected_high_risk): pasó con sslaggiard y julisalsa en dic-2026.
async function subscribeWithCard(token, { planId, cardToken, email, uid, deviceId }, fetchImpl) {
  return mpFetch(token, "POST", "/preapproval", {
    preapproval_plan_id: planId,
    card_token_id: cardToken,
    payer_email: email,
    external_reference: uid,
    status: "authorized",
  }, fetchImpl, cleanDeviceId(deviceId) ? { "X-meli-session-id": cleanDeviceId(deviceId) } : undefined);
}

/** Identificador de dispositivo de MP válido o null (viene del navegador). Pura. */
function cleanDeviceId(v) {
  const s = String(v == null ? "" : v).trim();
  return /^[A-Za-z0-9:_.-]{8,200}$/.test(s) ? s : null;
}

/** Texto para el cliente cuando Mercado Pago no acepta la tarjeta. Pura. */
function cardErrorMessage(err) {
  const t = String((err && err.message) || "").toLowerCase();
  if (/insufficient|fondos/.test(t)) return "La tarjeta no tiene saldo suficiente. Probá con otra.";
  if (/expir|vencid/.test(t)) return "La tarjeta está vencida. Probá con otra.";
  if (/security_code|cvv|código de seguridad/.test(t)) return "El código de seguridad no es correcto. Revisalo y probá de nuevo.";
  if (/card_token|token/.test(t)) return "Se venció el tiempo para cargar la tarjeta. Cargala de nuevo.";
  if (/rejected|rechaz|cc_rejected|invalid card|not.*allowed/.test(t)) return "El banco rechazó la tarjeta. Probá con otra o pagá con tu cuenta de Mercado Pago.";
  return "No pudimos cobrar con esa tarjeta. Probá con otra o pagá con tu cuenta de Mercado Pago.";
}

module.exports = {
  trialStillFresh, trialMissing, subscribeWithCard, cleanDeviceId, cardErrorMessage,
  PLANS_COLLECTION, REUSE_MS, mpFetch, planBody, offerOf, reusablePlan, createPlan, cleanInitPoint, cancelPlan,
  waitingSubscription, adoptOnPayment, subscriptionsOfPlan, liveSubscriptionOfPlan, uidOfSubscription, subscriptionAction, offerMatches, payerTrialId, updateAmount,
};
