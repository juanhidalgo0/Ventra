// Prueba gratis SIN tarjeta (2026-12-10): quien toca "Empezá gratis con Google" entra directo a su
// Ventra y usa TRIAL_DAYS días sin cargar nada. La tarjeta se pide adentro, los últimos días
// (app, mails); si no la deja, al terminar queda en solo lectura (sin días de gracia).
// Las reglas puras están en subscription-rules.js; esto escribe la cuenta.
//
// Una sola prueba por cuenta de Google y por correo (ventra_trials, igual que la prueba con tarjeta).
// Quien llega invitado por otro comercio (referrals.js) prueba REFERRAL_TRIAL_DAYS días.

const rules = require("./subscription-rules");
const { DAY_MS, TRIAL_DAYS, REFERRAL_TRIAL_DAYS, trialKey, noCardTrialAction } = rules;

/** Planes con los que se puede empezar sin tarjeta (no el oculto de prueba ni los viejos). */
const NO_CARD_PLANS = new Set(["full", "tienda", "agenda", "agenda_pro"]);

/**
 * Arranca la prueba (o dice qué hacer). deps: { db, admin, now?, attachReferral?(acc) → { referredBy, referredCode } | null }.
 * input: { uid, email, plan, planName, extra (campos de alta: signupRubro, signupUtm, signupMeta) }.
 * Devuelve { action: "start" | "open" | "pay", before, after?, trialEndsAt?, days? }.
 */
async function startNoCardTrial(deps, input) {
  const { db, admin } = deps;
  const now = deps.now || Date.now();
  const { uid, email, plan, planName } = input;
  if (!NO_CARD_PLANS.has(plan)) throw Object.assign(new Error("Plan inválido"), { status: 400 });
  const accRef = db.collection("ventra_accounts").doc(uid);
  const trialRef = db.collection("ventra_trials").doc(trialKey(email));

  const [accSnap, trialSnap] = await Promise.all([accRef.get(), trialRef.get()]);
  const before = accSnap.exists ? accSnap.data() : null;
  const first = noCardTrialAction(before, trialSnap.exists, now);
  if (first !== "start") return { action: first, before };

  // Invitado por otro comercio: se anota antes (lee otras cuentas) y le da más días
  let referral = null;
  if (deps.attachReferral) referral = await deps.attachReferral(before || {}).catch(() => null);
  const days = referral && referral.referredBy ? REFERRAL_TRIAL_DAYS : TRIAL_DAYS;
  const T = admin.firestore.Timestamp;
  const end = T.fromMillis(now + days * DAY_MS);
  const nowTs = T.fromMillis(now);

  let after = null;
  const action = await db.runTransaction(async (tx) => {
    after = null;
    const [acc, used] = await Promise.all([tx.get(accRef), tx.get(trialRef)]);
    const cur = acc.exists ? acc.data() : null;
    const again = noCardTrialAction(cur, used.exists, now);
    if (again !== "start") return again; // dos toques a la vez: el segundo ya la encuentra empezada
    const upd = {
      email,
      plan,
      planName,
      status: "trial",
      paidUntil: end,
      trialEndsAt: end,
      trialStartedAt: nowTs,
      trialNoCard: true,
      trialNoCardAt: nowTs,
      trialDays: days,
      trialUsed: true,
      trialOffer: admin.firestore.FieldValue.delete(),
      trialDenied: admin.firestore.FieldValue.delete(),
      ...(referral && referral.referredCode ? referral : {}),
      ...(input.extra || {}),
      ...(acc.exists ? {} : { createdAt: nowTs }),
      updatedAt: nowTs,
    };
    tx.set(accRef, upd, { merge: true });
    tx.set(trialRef, { uid, at: nowTs, noCard: true }, { merge: true });
    after = { ...(cur || {}), ...upd };
    delete after.trialOffer; delete after.trialDenied;
    return "start";
  });
  if (action !== "start") return { action, before };
  return { action, before, after, trialEndsAt: new Date(now + days * DAY_MS), days };
}

module.exports = { startNoCardTrial, NO_CARD_PLANS };
