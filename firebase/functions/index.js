// ═══════════════════════════════════════════════════
// VENTRA — Cloud Functions (proyecto propio: ventra-9cba5)
//
// Deploy:   firebase deploy --only functions      (desde Kiosco/firebase)
// Secretos: firebase functions:secrets:set VENTRA_MP_ACCESS_TOKEN
//           firebase functions:secrets:set RELEASE_PUSH_SECRET
//           firebase functions:secrets:set VENTRA_LICENSE_PRIVATE_KEY < license-private.pem
//           firebase functions:secrets:set NEON_DATABASE_URL
//           firebase functions:secrets:set CLOUD_HOST_SECRET   (el mismo valor va en fly: fly secrets set CLOUD_HOST_SECRET=...)
// ═══════════════════════════════════════════════════
const { onRequest } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const crypto = require("crypto");
const zlib = require("zlib");
const gzipAsync = require("util").promisify(zlib.gzip);
// El SDK de Mercado Pago pesa: se carga recién en las funciones de suscripción, no al arrancar todas
const mpPreApproval = (accessToken) => { const { MercadoPagoConfig, PreApproval } = require("mercadopago"); return new PreApproval(new MercadoPagoConfig({ accessToken })); };
const { GRACE_DAYS, nextPaidUntil, TRIAL_DAYS, REFERRAL_TRIAL_DAYS, trialEligible, trialEnd, trialKey, graceDaysFor, paymentGraceDaysFor, noCardTrialDaysLeft } = require("./subscription-rules");
const subscriptionPayments = require("./subscription-payments");
const monthPayment = require("./month-payment");
const subscriptionPlans = require("./subscription-plans");
const extras = require("./extras");
const referrals = require("./referrals");
const cloudSync = require("./sync");
const syncArchive = require("./archive");
const dashboard = require("./dashboard");
const usage = require("./usage");
const syncHead = require("./sync-head");
const storeGroups = require("./store-groups");
const freeAccess = require("./free-access");

setGlobalOptions({ maxInstances: 20, memory: "512Mi", region: "us-central1" });

admin.initializeApp();
const db = admin.firestore();

const VENTRA_MP_ACCESS_TOKEN = defineSecret("VENTRA_MP_ACCESS_TOKEN");
// Mercado Pago de cada comercio (ver más abajo y mercadopago.js)
const VENTRA_MP_CLIENT_ID = defineSecret("VENTRA_MP_CLIENT_ID");
const VENTRA_MP_CLIENT_SECRET = defineSecret("VENTRA_MP_CLIENT_SECRET");
// Clave secreta de los webhooks de la app de Ventra (Mercado Pago → Webhooks)
const VENTRA_MP_WEBHOOK_SECRET = defineSecret("VENTRA_MP_WEBHOOK_SECRET");
// Token de la Conversions API de Meta (Administrador de eventos → píxel Ventra → Configuración)
const META_CAPI_TOKEN = defineSecret("META_CAPI_TOKEN");
const VENTRA_RESEND_KEY = defineSecret("VENTRA_RESEND_KEY");
const metaCapi = require("./meta-capi");
const RELEASE_PUSH_SECRET = defineSecret("RELEASE_PUSH_SECRET");
// Clave privada Ed25519 (PEM) con la que se firma el estado que recibe cada PC.
// La app solo tiene la clave pública: puede verificar, nunca falsificar.
const VENTRA_LICENSE_PRIVATE_KEY = defineSecret("VENTRA_LICENSE_PRIVATE_KEY");

const VENTRA_PLANS = {
  // Ya no se vende: la caja va con Full. Queda para las cuentas que lo tenían (legacy):
  // nadie se suscribe ni se pasa a este plan.
  caja: { name: "Ventra Caja", amount: 14900, legacy: true },
  full: { name: "Ventra Full", amount: 24900 },
  tienda: { name: "Ventra Tienda", amount: 9900 },
  // Solo turnos online (peluquerías, estética, consultorios): sin productos ni caja
  agenda: { name: "Ventra Agenda", amount: 9900 },
  // Agenda + recordatorios automáticos por WhatsApp (cupo en reminder-quota.js)
  agenda_pro: { name: "Ventra Agenda Pro", amount: 19900 },
  // Plan oculto para probar cobros reales de punta a punta: solo para administradores.
  prueba: { name: "Ventra Prueba", amount: 100, adminOnly: true },
};

// Cuentas de Google con acceso a lo administrativo (plan de prueba, panel).
const ADMIN_EMAILS = ["juanhidalgobass@gmail.com"];
const isAdmin = (user) => !!user && !!user.email && user.email_verified !== false && ADMIN_EMAILS.includes(user.email.toLowerCase());

// Verifica el token de Firebase Auth del usuario (Authorization: Bearer <idToken>).
// Nunca se confía en uid/email enviados en el body.
async function verifyUser(req) {
  const header = req.get("Authorization") || "";
  const match = header.match(/^Bearer (.+)$/);
  if (!match) return null;
  return verifyAccountToken(match[1]);
}

/**
 * Solo una entrada real con Google habla en nombre de la cuenta. Las sesiones que reparte
 * ventraStoreSession (custom token con el uid de la cuenta, para la tienda online) y las
 * anónimas sirven para Firestore, nada más: con una de esas, un cajero podía vincular su
 * propia PC a la cuenta del dueño o abrir la caja en la nube desde afuera.
 */
async function verifyAccountToken(idToken) {
  try {
    const user = await admin.auth().verifyIdToken(String(idToken || ""));
    const provider = user.firebase && user.firebase.sign_in_provider;
    if (provider === "custom" || provider === "anonymous") {
      logger.warn(`Ventra: sesión ${provider} rechazada para una operación de cuenta (${user.uid})`);
      return null;
    }
    return user;
  } catch (err) {
    logger.warn("Ventra: token inválido", err.message);
    return null;
  }
}

// Orígenes de Ventra para CORS: el dominio exacto o un subdominio (no "otroventra.store")
const VENTRA_ORIGINS = [/^https:\/\/([a-z0-9-]+\.)*ventra\.store$/, /^https:\/\/ventra-9cba5\.(web\.app|firebaseapp\.com)$/];

// Rubros que mandan las landings por rubro (/peluquerias…): plantillas de la agenda y perfiles de
// la caja. Se guarda en la cuenta y viaja en la licencia para que la app arranque con ese rubro.
const SIGNUP_RUBROS = new Set([
  "peluqueria", "barberia", "unas", "estetica", "salud", "clases", "profesionales", "mascotas", "taller", "deportes", "tatuajes", "lavadero",
  "kiosco", "ferreteria", "ropa", "gastronomia", "multirubro", "nutricion", "distribuidora", "imprenta",
]);
const cleanUtm = (utm) => {
  if (!utm || typeof utm !== "object") return null;
  const out = {};
  for (const k of ["source", "medium", "campaign", "ig"]) {
    const v = String(utm[k] || "").trim().slice(0, 60);
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
};

// La landing lo llama cuando el usuario (logueado con Google) elige un plan.
// Crea/actualiza su cuenta y un plan de suscripción de Mercado Pago solo para ella, y devuelve
// el link de pago. Con el plan, quien paga entra con la cuenta de MP que quiera: no se le pide
// el correo (ver subscription-plans.js). La suscripción se conoce cuando MP avisa (webhook).
exports.createVentraSubscription = onRequest(
  { cors: VENTRA_ORIGINS, secrets: [VENTRA_MP_ACCESS_TOKEN, VENTRA_RESEND_KEY] },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

    const user = await verifyUser(req);
    if (!user || !user.email) return res.status(401).json({ error: "Iniciá sesión para suscribirte" });

    // payerEmail ya no se usa (lo mandaban las páginas viejas que quedaron abiertas): se ignora
    const { plan, rubro, utm, meta, ref: refCode } = req.body || {};
    // Tarjeta cargada en /empezar (Card Payment Brick): se suscribe acá mismo, sin ir a Mercado Pago
    const cardToken = /^[A-Za-z0-9_-]{8,120}$/.test(String((req.body || {}).cardToken || "")) ? String(req.body.cardToken) : null;
    const deviceId = subscriptionPlans.cleanDeviceId((req.body || {}).deviceId);
    const planInfo = VENTRA_PLANS[plan];
    if (planInfo && planInfo.legacy) return res.status(400).json({ error: "Ventra Caja ya no está disponible: la caja viene con Ventra Full." });
    if (!planInfo || (planInfo.adminOnly && !isAdmin(user))) return res.status(400).json({ error: "Plan inválido" });

    const accessToken = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();
    const preapproval = mpPreApproval(accessToken);
    // Con una suscripción vigente, crear otra haría que Mercado Pago cobre las dos: el cambio de
    // plan va por Mi cuenta (changeVentraPlan). Se confirma con Mercado Pago, porque el aviso de
    // una baja puede no haber llegado: si la vieja ya no cobra, se sigue como siempre.
    const accountRef = db.collection("ventra_accounts").doc(user.uid);
    const prev = (await accountRef.get()).data() || {};
    // Grupo de comercios (store-groups.js): paga una sola cuenta, con el precio del grupo
    let group = prev.groupId ? await storeGroups.groupOf(db, user.uid).catch(() => null) : null;
    if (group && group.payerUid !== user.uid) {
      // Cualquier cuenta del grupo puede dejar el débito (por ejemplo, el otro socio): pasa a ser la
      // que paga. Si la que paga ya tiene el débito andando, no: Mercado Pago cobraría dos veces.
      const payer = (await db.collection("ventra_accounts").doc(group.payerUid).get()).data() || {};
      if (storeGroups.payerBusy(payer)) {
        if (payer.status === "paused") return res.status(409).json({ code: "COVERED_BY_GROUP", error: `El débito de tus comercios está pausado en Mercado Pago. Entrá a Mi cuenta con ${payer.email || "la cuenta que paga"} y tocá "Reactivar el débito", o dalo de baja ahí para dejarlo desde esta cuenta.` });
        return res.status(409).json({ code: "COVERED_BY_GROUP", error: `Tus comercios ya se pagan con débito automático desde ${(group.labels || {})[group.payerUid] || "otra cuenta de tu grupo"}: no hace falta que lo pagues aparte.` });
      }
      await storeGroups.updateGroup(db, admin, group.id, { payerUid: user.uid }, { allowPrice: true });
      logger.info(`Ventra grupos: ${user.uid} pasa a pagar el grupo ${group.id} (antes ${group.payerUid})`);
      group = { ...group, payerUid: user.uid };
    }
    const amount = storeGroups.subscriptionAmount(planInfo.amount, group, user.uid);
    const reasonName = group && amount !== planInfo.amount ? `${planInfo.name} · ${group.members.length} comercios` : planInfo.name;
    if (prev.mpPreapprovalId && prev.status === "active") {
      let live;
      try {
        live = await preapproval.get({ id: prev.mpPreapprovalId });
      } catch (err) {
        logger.warn(`Ventra: no se pudo consultar la suscripción ${prev.mpPreapprovalId} de ${user.uid}`, err.message);
        return res.status(503).json({ error: "No pudimos revisar tu suscripción actual. Probá de nuevo en un momento." });
      }
      // Pausada no: la nueva la reemplaza y applyPreapproval da de baja la pausada
      if (live.status === "authorized") {
        return res.status(409).json({
          code: "ALREADY_SUBSCRIBED",
          error: `Ya tenés ${prev.planName || "un plan de Ventra"} activo. Para cambiarlo entrá a Mi cuenta: así Mercado Pago no te cobra dos veces.`,
        });
      }
      await accountRef.set({ status: live.status || "cancelled", updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    }

    // Ya pagó con el link anterior y el aviso de Mercado Pago no llegó todavía (o MP le mostró
    // "Algo salió mal" aunque quedó suscripto y lo intenta de nuevo): se anota esa suscripción y
    // no se arma otra, que cobraría dos veces.
    if (prev.mpPlanId && (prev.status === "pending_payment" || prev.status === "trial")) {
      const live = await subscriptionPlans.liveSubscriptionOfPlan(accessToken, prev.mpPlanId).catch((err) => {
        logger.warn(`Ventra: no se pudo revisar el plan ${prev.mpPlanId} de ${user.uid}`, err.message);
        return null;
      });
      if (live) {
        await applyPreapproval(String(live.id), accessToken);
        return res.status(409).json({
          code: "ALREADY_SUBSCRIBED", subscribed: true,
          error: "¡Ya quedaste suscripto! Mercado Pago confirmó tu tarjeta: no hace falta que lo hagas de nuevo.",
        });
      }
    }

    // Prueba gratis (subscription-rules.js): la tarjeta queda cargada y el primer cobro es en TRIAL_DAYS
    // días. Una sola por cuenta de Google y por cuenta de Mercado Pago (esa se controla cuando MP
    // avisa quién pagó: applyPreapproval). El plan oculto de prueba siempre la tiene, para poder
    // probar el circuito completo.
    let trial = false;
    try {
      const used = !!prev.trialDenied || (await db.collection("ventra_trials").doc(trialKey(user.email)).get()).exists;
      trial = plan === "prueba" || trialEligible(prev, used);
    } catch (err) {
      logger.warn(`Ventra: no se pudo revisar la prueba gratis de ${user.uid}`, err.message);
    }

    // Invitado por otro comercio (referrals.js): prueba un mes entero. Si ya había quedado anotado
    // (volvió a intentar el pago), se respeta.
    let referral = prev.referredBy ? { referredBy: prev.referredBy } : null;
    if (!referral && refCode) {
      try {
        referral = await referrals.attachReferral(db, {
          rawCode: refCode, invitedUid: user.uid, invitedAcc: prev, invitedEmails: [user.email, prev.mpEmail].filter(Boolean), rubro: SIGNUP_RUBROS.has(rubro) ? rubro : null,
        });
      } catch (err) {
        logger.warn(`Ventra: no se pudo anotar la invitación de ${user.uid}`, err.message);
      }
    }
    let trialDays = trial && referral && plan !== "prueba" ? REFERRAL_TRIAL_DAYS : TRIAL_DAYS;
    // Está en la prueba sin tarjeta (trial-no-card.js) y deja la tarjeta antes de que termine: Mercado
    // Pago cobra recién al terminar (le quedan esos días). Si ya terminó, se cobra en el acto.
    // (si esa cuenta de MP ya usó una prueba en otro comercio, trialDenied: se cobra en el acto)
    const noCardLeft = plan !== "prueba" && !prev.trialDenied ? noCardTrialDaysLeft(prev, Date.now()) : 0;
    if (noCardLeft > 0) { trial = true; trialDays = noCardLeft; }

    try {
      const offer = subscriptionPlans.offerOf({ plan, amount, trialDays: trial ? trialDays : 0 });
      let planId, initPoint;
      // Con prueba gratis, un plan que ya tuvo un intento (tarjeta rechazada) no sirve: cobraría hoy
      const reuse = subscriptionPlans.reusablePlan(prev, offer)
        && (!offer.trialDays || await subscriptionPlans.trialStillFresh(accessToken, prev.mpPlanId));
      if (reuse) {
        // Mismo pedido que hace un rato: el mismo link (si paga dos veces, el segundo se da de baja solo)
        planId = prev.mpPlanId; initPoint = prev.mpPlanInitPoint;
      } else {
        const created = await subscriptionPlans.createPlan(accessToken, subscriptionPlans.planBody({
          reason: trial ? `${reasonName} (${trialDays} días gratis)` : reasonName,
          amount, trialDays: offer.trialDays, uid: user.uid,
          backUrl: "https://ventra.store/cuenta.html?pago=1",
        }));
        planId = created.id; initPoint = created.initPoint;
        await db.collection(subscriptionPlans.PLANS_COLLECTION).doc(planId).set({
          uid: user.uid, plan, amount, trialDays: offer.trialDays, createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        // El link anterior que quedó sin pagar se apaga: si lo abre después, no se suscribe dos veces
        if (prev.mpPlanId && prev.mpPlanId !== planId && (prev.status === "pending_payment" || prev.status === "trial_denied" || prev.status === "trial")) {
          await subscriptionPlans.cancelPlan(accessToken, prev.mpPlanId);
        }
      }

      await db.collection("ventra_accounts").doc(user.uid).set({
        email: user.email,
        plan,
        planName: planInfo.name,
        // En la prueba sin tarjeta sigue en prueba hasta que Mercado Pago confirme la tarjeta
        status: noCardLeft > 0 ? "trial" : "pending_payment",
        mpPlanId: planId,
        mpPlanInitPoint: initPoint,
        mpPlanOffer: offer,
        mpPlanAt: reuse ? prev.mpPlanAt : admin.firestore.FieldValue.serverTimestamp(),
        trialDenied: admin.firestore.FieldValue.delete(),
        // La prueba arranca cuando Mercado Pago autoriza la tarjeta (ver applyPreapproval)
        trialOffer: trial ? { planId, days: trialDays } : admin.firestore.FieldValue.delete(),
        ...(referral && referral.referredCode ? referral : {}),
        // Solo si vino de una landing por rubro: un cambio de plan desde la home no lo borra
        ...(SIGNUP_RUBROS.has(rubro) ? { signupRubro: rubro } : {}),
        ...(cleanUtm(utm) ? { signupUtm: cleanUtm(utm) } : {}),
        // Cookies del Píxel y navegador: con eso Meta reconoce a quien después paga (meta-capi.js)
        ...(metaCapi.cleanSignupMeta(meta, req) ? { signupMeta: metaCapi.cleanSignupMeta(meta, req) } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      if (cardToken) {
        let sub;
        try {
          sub = await subscriptionPlans.subscribeWithCard(accessToken, { planId, cardToken, email: user.email, uid: user.uid, deviceId });
        } catch (err) {
          logger.warn(`Ventra: Mercado Pago no aceptó la tarjeta de ${user.uid}`, err.message);
          return res.status(402).json({ code: "CARD_REJECTED", error: subscriptionPlans.cardErrorMessage(err) });
        }
        const r = await applyPreapproval(String(sub.id), accessToken);
        logger.info(`Ventra: ${user.uid} se suscribió con tarjeta en la web (${sub.id}, ${sub.status}, ${r && r.action}, dispositivo ${deviceId ? "sí" : "no"})`);
        if (r && r.action === "trial_denied") {
          return res.status(409).json({ code: "TRIAL_USED", error: "Esa tarjeta ya se usó para una prueba gratis en otro comercio. No se te cobró nada: podés suscribirte sin prueba." });
        }
        return res.status(200).json({ subscribed: true, status: sub.status, trialDays: trial ? trialDays : 0, amount });
      }
      res.status(200).json({ initPoint, trialDays: trial ? trialDays : 0, referred: !!referral, amount });
    } catch (err) {
      logger.error("Ventra: error creando la suscripción:", err);
      res.status(500).json({ error: "No se pudo iniciar la suscripción" });
    }
  },
);

// /empezar?ref=CODIGO pregunta si el código existe, para mostrar "te invitó un comercio: 30 días gratis"
exports.ventraReferralCheck = onRequest({ cors: VENTRA_ORIGINS, maxInstances: 5 }, async (req, res) => {
  try {
    const ok = await referrals.codeExists(db, req.query.code || (req.body && req.body.code));
    res.set("Cache-Control", "public, max-age=300");
    res.status(200).json({ ok, trialDays: ok ? REFERRAL_TRIAL_DAYS : TRIAL_DAYS });
  } catch (err) {
    logger.warn("Ventra: error revisando un código de invitación", err.message);
    res.status(200).json({ ok: false, trialDays: TRIAL_DAYS });
  }
});

// "Invitá un comercio" desde Mi cuenta (web): el mismo link y estado que ve la caja
exports.ventraReferralStats = onRequest({ cors: VENTRA_ORIGINS, maxInstances: 5 }, async (req, res) => {
  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: "Iniciá sesión" });
  const acc = await db.collection("ventra_accounts").doc(user.uid).get();
  if (!acc.exists) return res.status(404).json({ error: "Todavía no tenés una cuenta de Ventra" });
  try {
    res.status(200).json({ ok: true, ...(await referrals.stats(db, user.uid)) });
  } catch (err) {
    logger.error("Ventra: error armando la invitación", user.uid, err);
    res.status(500).json({ error: "No se pudo armar tu link" });
  }
});

// Cambio de plan desde Mi cuenta (ej. Agenda → Agenda Pro): se cambia el monto de la MISMA
// suscripción de Mercado Pago. Suscribirse de nuevo desde la landing crearía una segunda
// suscripción y Mercado Pago cobraría las dos. El plan nuevo rige desde ya; el monto nuevo,
// desde el próximo cobro.
exports.changeVentraPlan = onRequest({ cors: VENTRA_ORIGINS, secrets: [VENTRA_MP_ACCESS_TOKEN] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: "Iniciá sesión para cambiar de plan" });
  const { plan } = req.body || {};
  const planInfo = VENTRA_PLANS[plan];
  if (planInfo && planInfo.legacy) return res.status(400).json({ error: "Ventra Caja ya no está disponible: la caja viene con Ventra Full." });
  if (!planInfo || planInfo.adminOnly) return res.status(400).json({ error: "Plan inválido" });
  const ref = db.collection("ventra_accounts").doc(user.uid);
  const acc = (await ref.get()).data() || {};
  if (acc.plan === plan) return res.status(400).json({ error: "Ya tenés ese plan" });
  if (!acc.mpPreapprovalId || acc.status !== "active") {
    return res.status(409).json({ error: "Tu suscripción no está activa en Mercado Pago. Escribinos por WhatsApp y te cambiamos el plan." });
  }
  try {
    // Cuenta que paga un grupo de comercios: el monto sigue siendo el del grupo
    const group = acc.groupId ? await storeGroups.groupOf(db, user.uid).catch(() => null) : null;
    const amount = storeGroups.subscriptionAmount(planInfo.amount, group, user.uid);
    const where = await subscriptionPlans.updateAmount(String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim(), acc, amount,
      `Suscripción ${planInfo.name}${amount !== planInfo.amount && group ? ` · ${group.members.length} comercios` : ""}`);
    if (where === "plan") logger.warn(`Ventra: el monto de ${user.uid} se cambió en su plan de MP (la suscripción no lo aceptó)`);
    await ref.set({
      plan, planName: planInfo.name,
      planChanges: admin.firestore.FieldValue.arrayUnion({ from: acc.plan || null, to: plan, at: new Date().toISOString() }),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    logger.info(`Ventra: ${user.uid} cambió de plan ${acc.plan} → ${plan}`);
    res.status(200).json({ ok: true, plan, planName: planInfo.name, amount });
  } catch (err) {
    logger.error("Ventra: no se pudo cambiar el plan", user.uid, err);
    res.status(500).json({ error: "Mercado Pago no aceptó el cambio. Probá de nuevo o escribinos por WhatsApp." });
  }
});

// Baja desde Mi cuenta, tan fácil como el alta (botón de baja, Res. 316/2018). Mercado Pago deja de
// cobrar y Ventra sigue andando hasta lo que ya está pago (o hasta el fin de la prueba gratis).
exports.cancelVentraSubscription = onRequest({ cors: VENTRA_ORIGINS, secrets: [VENTRA_MP_ACCESS_TOKEN] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: "Iniciá sesión para darte de baja" });
  const ref = db.collection("ventra_accounts").doc(user.uid);
  const acc = (await ref.get()).data() || {};
  if (!acc.mpPreapprovalId) return res.status(409).json({ error: "No encontramos una suscripción de Mercado Pago en tu cuenta. Escribinos por WhatsApp y lo vemos." });
  const reason = String((req.body && req.body.reason) || "").trim().slice(0, 300);
  const preapproval = mpPreApproval(String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim());
  try {
    await preapproval.update({ id: acc.mpPreapprovalId, body: { status: "cancelled" } });
  } catch (err) {
    // Ya estaba dada de baja en Mercado Pago (por ejemplo desde su app): se anota igual
    const live = await preapproval.get({ id: acc.mpPreapprovalId }).catch(() => null);
    if (!live || live.status !== "cancelled") {
      logger.error("Ventra: no se pudo dar de baja", user.uid, err);
      return res.status(502).json({ error: "Mercado Pago no respondió. Probá de nuevo en un momento o escribinos por WhatsApp." });
    }
  }
  // Su plan de MP también: con ese link ya no se puede volver a suscribir (ni repetir la prueba gratis)
  if (acc.mpPlanId) await subscriptionPlans.cancelPlan(String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim(), acc.mpPlanId);
  await ref.set({
    status: "cancelled",
    cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
    cancelledFrom: "cuenta",
    ...(reason ? { cancelReason: reason } : {}),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
  logger.info(`Ventra: ${user.uid} se dio de baja desde Mi cuenta`);
  res.status(200).json({ ok: true, paidUntil: acc.paidUntil ? acc.paidUntil.toDate().toISOString() : null });
});

// Mercado Pago avisa cada cambio de una suscripción y cada cobro mensual.
// Siempre se consulta el dato real en la API (nunca se confía en el payload).
// Mercado Pago permite UNA sola URL de webhooks por app: llegan acá los avisos de las
// suscripciones de Ventra y también los cobros del Point de cada comercio (tema "order").
exports.ventraMercadopagoWebhook = onRequest({ secrets: [VENTRA_MP_ACCESS_TOKEN, VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET, VENTRA_MP_WEBHOOK_SECRET, META_CAPI_TOKEN, VENTRA_RESEND_KEY] }, async (req, res) => {
  const { query, body } = req;
  const type = query.type || query.topic || (body && (body.type || body.topic));
  // El cobro mensual de una suscripción de Ventra también llega como "payment" (y a veces es el
  // único aviso con el cobro ya aprobado): se acredita acá y no pasa al control del Point.
  if (type === "payment") {
    const paymentId = String(query["data.id"] || query.id || (body && body.data && body.data.id) || "").replace(/[^0-9]/g, "");
    try {
      // "Pagar este mes ahora" (month-payment.js): pago suelto de un mes
      if (paymentId && await handleMonthPayment(paymentId, String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim())) {
        return res.status(200).send("OK");
      }
      if (paymentId && await creditSubscriptionPayment(paymentId, String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim())) {
        return res.status(200).send("OK");
      }
    } catch (err) {
      // Es plata de Ventra (o no se pudo saber): con 500 Mercado Pago vuelve a avisar
      logger.error(`Ventra: error con el aviso del pago ${paymentId}, Mercado Pago lo reintenta:`, err);
      return res.status(500).send("retry");
    }
  }
  if (type === "order" || type === "payment") {
    try {
      return await mercadopago.webhook(req, res, { ...mpCreds(), webhookSecret: String(VENTRA_MP_WEBHOOK_SECRET.value() || "").trim(), onPayment: mpChecks.enqueue });
    } catch (err) {
      logger.error("Ventra MP: error en el webhook de cobros", err);
      return res.status(500).json({ error: "Error" });
    }
  }
  const id = query["data.id"] || query.id || (body && body.data && body.data.id);
  const accessToken = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();

  try {
    if (type === "subscription_preapproval" && id) {
      await applyPreapproval(String(id), accessToken, META_CAPI_TOKEN.value());
    } else if (type === "subscription_authorized_payment" && id) {
      await creditAuthorizedPayment(String(id), accessToken);
    }
  } catch (err) {
    // Con 500 Mercado Pago vuelve a avisar (repetir es seguro: todo es idempotente). Si el dato no
    // existe en Mercado Pago (avisos de prueba), reintentar no sirve... pero MP a veces avisa segundos
    // antes de que el dato se pueda consultar (Limpissimo, 09/12/2026: el mes cobrado no se acreditó):
    // recién se descarta si sigue sin existir un día después.
    const gone = subscriptionPayments.notFoundInMp(err) && await missingForADay(`${type}-${id}`);
    logger.error(`Ventra: error procesando webhook${gone ? " (no existe en Mercado Pago)" : ", Mercado Pago lo reintenta"}:`, err);
    if (!gone) return res.status(500).send("retry");
  }

  res.status(200).send("OK");
});

/** ¿Hace más de un día que Mercado Pago avisa de esto y no existe? La primera vez lo anota. */
async function missingForADay(key) {
  const ref = db.collection("ventra_mp_missing").doc(String(key).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120) || "vacio");
  try {
    const snap = await ref.get();
    if (!snap.exists) { await ref.set({ firstAt: admin.firestore.Timestamp.now() }); return false; }
    return Date.now() - snap.data().firstAt.toMillis() > 864e5;
  } catch { return false; }
}

/** Aviso a Ventra por un tema de plata para revisar a mano. Una sola vez por clave. */
async function moneyAlert(key, { title, body }) {
  const ref = db.collection("ventra_money_alerts").doc(String(key).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 200));
  try { await ref.create({ title, body, at: admin.firestore.FieldValue.serverTimestamp() }); } catch (err) {
    if (err.code === 6) return false; // ya se avisó
    throw err;
  }
  logger.warn(`Ventra plata: ${title}. ${body}`);
  await adminNotify({ title, body, tag: `plata-${key}` }).catch((err) => logger.error("Ventra: no se pudo mandar el aviso de plata", err));
  return true;
}

/**
 * Anota en la cuenta el estado real de una suscripción de Mercado Pago (aviso del webhook, el
 * control de cada hora o un segundo intento de pago). La cuenta sale del external_reference
 * (suscripciones viejas, con correo) o del plan de la cuenta (ver subscription-plans.js).
 *  - Una segunda suscripción autorizada mientras la primera cobra se da de baja sola.
 *  - La prueba gratis es una por cuenta de Mercado Pago: si esa cuenta ya la usó en otro comercio,
 *    la suscripción se da de baja y la cuenta queda para suscribirse sin prueba.
 * Devuelve { uid, action } o null si la suscripción no es de ninguna cuenta.
 */
async function applyPreapproval(id, accessToken, metaToken, attempt = 0) {
  const preapproval = mpPreApproval(accessToken);
  const sub = await preapproval.get({ id });
  // Funciones premium (extras.js): su suscripción es aparte de la de la cuenta
  const extraSub = await extras.applySub(db, sub, { cancel: (sid) => preapproval.update({ id: sid, body: { status: "cancelled" } }) });
  if (extraSub) { logger.info(`Premium ${extraSub.key}: suscripción ${id} (${sub.status}) de ${extraSub.uid}`); return null; }
  // Extra del bot de WhatsApp (bot-billing.js). Va antes que la cuenta: Mercado Pago puede mandar su uid
  // en external_reference y se confundiría con una segunda suscripción del plan
  const botStore = await botBilling.applySub(db, sub, { cancel: (sid) => preapproval.update({ id: sid, body: { status: "cancelled" } }) });
  if (botStore) { logger.info(`Bot de turnos: suscripción ${id} (${sub.status}) de ${botStore}`); return null; }
  const uid = await subscriptionPlans.uidOfSubscription(db, sub);
  if (!uid) {
    logger.info(`Ventra: suscripción ${id} (${sub.status}) sin cuenta de Ventra`);
    return null;
  }
  const ref = db.collection("ventra_accounts").doc(uid);
  const before = (await ref.get()).data() || {};
  // La que tiene la cuenta es otra: hace falta saber si sigue cobrando
  let currentLive = null;
  if (before.mpPreapprovalId && String(before.mpPreapprovalId) !== id && sub.status === "authorized") {
    // Si Mercado Pago no contesta no se adivina: se corta y se reintenta (antes la nueva reemplazaba a
    // la vieja sin darla de baja y cobraban las dos)
    const cur = await preapproval.get({ id: before.mpPreapprovalId }).catch((err) => { if (subscriptionPayments.notFoundInMp(err)) return null; throw err; });
    currentLive = cur ? cur.status : null;
  }
  const first = subscriptionPlans.subscriptionAction(before, id, sub.status, currentLive);
  if (first === "duplicate") {
    // Si no se puede dar de baja, falla y se reintenta: si se anotara igual, cobrarían las dos
    await preapproval.update({ id, body: { status: "cancelled" } });
    await ref.set({
      mpIgnored: admin.firestore.FieldValue.arrayUnion(id),
      duplicateSubscriptions: admin.firestore.FieldValue.arrayUnion({ id, at: new Date().toISOString() }),
    }, { merge: true });
    logger.warn(`Ventra: ${uid} se suscribió dos veces; la suscripción ${id} se dio de baja sola (sigue ${before.mpPreapprovalId})`);
    return { uid, action: "duplicate" };
  }
  if (first === "ignore") {
    logger.info(`Ventra: aviso de la suscripción ${id} (${sub.status}) de ${uid} ignorado: la cuenta usa ${before.mpPreapprovalId || "otra"}`);
    return { uid, action: "ignore" };
  }

  // Tenía el débito pausado y dejó otro medio de pago: la pausada se da de baja antes de cambiarla, así
  // no revive y cobra también. Primero se ignora, para que su aviso de baja no dé de baja la cuenta.
  if (first === "apply" && currentLive === "paused") {
    const old = String(before.mpPreapprovalId);
    await ref.set({ mpIgnored: admin.firestore.FieldValue.arrayUnion(old) }, { merge: true });
    await preapproval.update({ id: old, body: { status: "cancelled" } });
    logger.info(`Ventra: ${uid} reemplaza la suscripción pausada ${old} por ${id}`);
  }

  const payerKey = subscriptionPlans.payerTrialId(sub.payer_id);
  const payerTrialRef = payerKey ? db.collection("ventra_trials").doc(trialKey(payerKey)) : null;
  let trialStarted = null; // cuenta con la que arrancó la prueba, para avisarle a Meta
  let trialDenied = false;
  let trialLost = false; // MP autorizó sin la prueba ofrecida: cobra hoy
  let action = "apply";
  await db.runTransaction(async (tx) => {
    trialStarted = null; trialDenied = false; trialLost = false;
    const acc = (await tx.get(ref)).data() || {};
    const payerTrial = payerTrialRef ? await tx.get(payerTrialRef) : null;
    // Mientras tanto se anotó otra suscripción (dos pestañas, doble clic): se mira de nuevo con esa
    if (sub.status === "authorized" && acc.mpPreapprovalId && String(acc.mpPreapprovalId) !== id && String(acc.mpPreapprovalId) !== String(before.mpPreapprovalId || "")) { action = "changed"; return; }
    action = subscriptionPlans.subscriptionAction(acc, id, sub.status, currentLive);
    if (action !== "apply") return;
    const upd = {
      status: sub.status === "authorized" ? "active" : sub.status === "pending" ? "pending_payment" : sub.status,
      mpPreapprovalId: id,
      ...(sub.payer_id ? { mpPayerId: String(sub.payer_id) } : {}),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    // Tarjeta autorizada con prueba gratis: Ventra anda desde ya hasta el primer cobro
    const offer = acc.trialOffer;
    // Prueba sin tarjeta (trial-no-card.js): con la tarjeta autorizada deja de estarlo (vuelve la gracia
    // normal). Si la dejó durante la prueba, el primer cobro es al terminar (camino de abajo).
    const noCard = !!acc.trialNoCard;
    if (sub.status === "authorized" && noCard) {
      upd.trialNoCard = admin.firestore.FieldValue.delete();
      upd.trialCardAddedAt = admin.firestore.FieldValue.serverTimestamp();
    }
    if (sub.status === "authorized" && subscriptionPlans.offerMatches(offer, id, sub) && (!acc.trialStartedAt || noCard)) {
      // Esa cuenta de Mercado Pago ya usó la prueba en otro comercio (el plan oculto de prueba no cuenta)
      if (acc.plan !== "prueba" && payerTrial && payerTrial.exists && payerTrial.data().uid !== uid) {
        trialDenied = true;
        tx.set(ref, {
          status: "trial_denied", trialDenied: true, trialUsed: true,
          trialOffer: admin.firestore.FieldValue.delete(),
          mpIgnored: admin.firestore.FieldValue.arrayUnion(id),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        return;
      }
      const end = trialEnd(sub, Date.now(), Number(offer.days) || TRIAL_DAYS);
      const endTs = admin.firestore.Timestamp.fromDate(end);
      const cur = acc.paidUntil ? acc.paidUntil.toDate() : null;
      if (!cur || cur < end) upd.paidUntil = endTs;
      Object.assign(upd, { trialEndsAt: endTs, trialUsed: true, trialOffer: admin.firestore.FieldValue.delete() });
      // Sin tarjeta: la prueba ya había empezado (no se pisa); trialCardAt marca que el primer cobro es al terminar
      if (noCard) { upd.trialCardAt = admin.firestore.FieldValue.serverTimestamp(); upd.paidUntil = endTs; }
      else upd.trialStartedAt = admin.firestore.FieldValue.serverTimestamp();
      for (const e of new Set([acc.email, acc.mpEmail, sub.payer_email].filter(Boolean))) {
        tx.set(db.collection("ventra_trials").doc(trialKey(e)), { uid, at: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      }
      if (payerTrialRef && acc.plan !== "prueba") tx.set(payerTrialRef, { uid, at: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      trialLost = subscriptionPlans.trialMissing(sub);
      upd.trialNotInMp = trialLost ? true : admin.firestore.FieldValue.delete();
      logger.info(`Ventra: cuenta ${uid} empieza la prueba gratis hasta ${end.toISOString()}`);
      trialStarted = acc;
    }
    // Mercado Pago dejó de intentar el cobro y pausó el débito: si no se le avisa, el cliente cree que
    // se le va a cobrar solo (caso de una clienta, 19/12/2026). Sale el mail (ventraPaymentIssueEmail)
    if (sub.status === "paused" && acc.status === "active") {
      tx.set(ref.collection("payment_issues").doc(`paused-${id}-${String(sub.last_modified || new Date().toISOString()).slice(0, 10)}`), {
        status: "paused", detail: "paused", amount: (sub.auto_recurring && sub.auto_recurring.transaction_amount) || null,
        at: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    // Baja hecha desde Mercado Pago: queda anotada igual que la del botón de Mi cuenta
    if (sub.status === "cancelled" && acc.status !== "cancelled" && !acc.cancelledAt) {
      upd.cancelledAt = admin.firestore.FieldValue.serverTimestamp();
      upd.cancelledFrom = "mercadopago";
    }
    tx.set(ref, upd, { merge: true });
  });
  if (action === "changed") {
    if (attempt >= 3) throw new Error(`la cuenta ${uid} cambia de suscripción todo el tiempo`);
    return applyPreapproval(id, accessToken, metaToken, attempt + 1);
  }
  if (trialDenied) {
    await preapproval.update({ id, body: { status: "cancelled" } }).catch(async (err) => {
      logger.error(`Ventra: no se pudo dar de baja la suscripción ${id} sin prueba de ${uid}`, err);
      await moneyAlert(`baja-${id}`, { title: "Dá de baja una suscripción a mano", body: `Mercado Pago no dejó cancelar la suscripción ${id} (prueba gratis repetida, cuenta ${uid}). Si queda activa, le va a cobrar.` });
    });
    logger.warn(`Ventra: ${uid} pagó con una cuenta de MP que ya usó la prueba gratis: suscripción ${id} dada de baja`);
    return { uid, action: "trial_denied" };
  }
  logger.info(`Ventra: cuenta ${uid} -> ${sub.status} (${action})`);
  if (trialLost) {
    logger.warn(`Ventra: Mercado Pago autorizó la suscripción ${id} de ${uid} sin la prueba gratis: cobra hoy`);
    await adminNotify({
      title: `A ${(trialStarted && trialStarted.email) || uid} le cobran hoy, sin la prueba gratis`,
      body: "Tuvo un rechazo y reintentó en Mercado Pago, que da la prueba una sola vez. Los 7 días no los pierde: el mes se suma después.",
      tag: `trial-${id}`,
    }).catch((err) => logger.error("Ventra: no se pudo avisar la prueba perdida", err));
  }
  if (trialStarted && metaToken) {
    await metaCapi.send({ token: metaToken, eventName: "StartTrial", eventId: `trial-${id}`, uid, acc: trialStarted });
  }
  return { uid, action };
}

// Aviso "payment": si el pago es de una suscripción de Ventra (cobrado con la cuenta de Ventra),
// acredita los cobros aprobados de esa suscripción y devuelve true. Un pago de un comercio no se
// ve con el token de Ventra (404) y devuelve false.
// ─── Pagar este mes ahora (month-payment.js) ───
const MONTH_WEBHOOK_URL = "https://us-central1-ventra-9cba5.cloudfunctions.net/ventraMercadopagoWebhook";

async function mpPaymentGet(paymentId, accessToken) {
  const resp = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) throw Object.assign(new Error(`MP payments ${resp.status}`), { status: resp.status });
  return resp.json();
}

/** Aviso "payment" de un mes suelto: lo acredita si está aprobado. true si era un mes suelto. */
async function handleMonthPayment(paymentId, accessToken) {
  try {
    const p = await mpPaymentGet(paymentId, accessToken);
    if (!monthPayment.uidOfRef(p.external_reference)) return false;
    const r = await creditMonthPayment(p, accessToken);
    if (["refunded", "charged_back"].includes(p.status)) await alertReversed(monthPayment.uidOfRef(p.external_reference), `mp-${p.id}`, { status: p.status, amount: p.transaction_amount, mpPaymentId: p.id });
    logger.info(`Ventra: pago del mes ${paymentId} (${p.status}) de ${monthPayment.uidOfRef(p.external_reference)}${r && r.credited ? ", acreditado" : ""}`);
    return true;
  } catch (err) {
    // 4xx: el pago no es de la cuenta de Ventra (es de un comercio). Lo demás se reintenta.
    if (err.status >= 400 && err.status < 500 && err.status !== 429) return false;
    throw err;
  }
}

/** Un cobro ya acreditado se devolvió o el titular lo desconoció en el banco: lo decide Ventra. */
async function alertReversed(uid, paymentDocId, { status, amount, mpPaymentId }) {
  const accountRef = db.collection("ventra_accounts").doc(uid);
  const pay = await accountRef.collection("payments").doc(String(paymentDocId)).get();
  if (!pay.exists || pay.data().referralRefund) return; // no se acreditó, o es el mes gratis por invitar
  const acc = (await accountRef.get()).data() || {};
  await moneyAlert(`vuelta-${paymentDocId}`, {
    title: `${status === "charged_back" ? "Desconocieron" : "Se devolvió"} un cobro de ${acc.email || uid}`,
    body: `$${amount || "?"} (pago ${mpPaymentId || paymentDocId}). El mes ya estaba acreditado: si no corresponde, corregí el vencimiento desde el admin.`,
  });
}

/**
 * Cobros de la suscripción que quedan cubiertos al pagar el mes por otro lado: los rechazados recientes
 * y los que Mercado Pago tiene en curso (programados para hoy o en proceso).
 */
async function chargesToCoverFor(accountRef, preapprovalId, accessToken) {
  const snap = await accountRef.collection("payment_issues").get();
  const ids = monthPayment.chargesToCover(snap.docs.map((d) => ({ id: d.id, at: d.data().at })));
  if (!preapprovalId || !accessToken) return ids;
  const open = await subscriptionPayments.chargesOf(preapprovalId, accessToken).then((r) => subscriptionPayments.openCharges(r)).catch((err) => {
    logger.warn("Ventra: no se pudieron ver los cobros en curso", err.message);
    return [];
  });
  return [...new Set([...ids, ...open])];
}

/**
 * Antes de cobrar o anotar un mes por otro lado: ¿Mercado Pago ya había cobrado y no se acreditó?
 * Lo acredita y devuelve los ids nuevos (así nadie paga dos veces el mismo mes).
 */
async function creditPendingCharges(accountRef, acc, accessToken) {
  if (!acc || !acc.mpPreapprovalId || !accessToken) return [];
  try {
    const ids = await subscriptionPayments.creditApprovedForPreapproval(acc.mpPreapprovalId, accessToken, async () => {});
    const fresh = [];
    for (const id of ids) {
      const pay = accountRef.collection("payments").doc(id);
      if ((await pay.get()).exists) continue;
      await creditAuthorizedPayment(id, accessToken);
      if ((await pay.get()).exists) fresh.push(id);
    }
    return fresh;
  } catch (err) {
    logger.warn(`Ventra: no se pudieron revisar los cobros de ${accountRef.id} antes de pagar aparte`, err.message);
    return [];
  }
}

/**
 * Acredita un mes suelto aprobado (idempotente: payments/mp-<id>). Mismas reglas de gracia que un
 * cobro de la suscripción. Los cobros rechazados que MP sigue reintentando quedan cubiertos.
 */
async function creditMonthPayment(p, accessToken) {
  const uid = monthPayment.approvedMonthUid(p);
  if (!uid) return null;
  const accountRef = db.collection("ventra_accounts").doc(uid);
  const paymentRef = accountRef.collection("payments").doc(`mp-${p.id}`);
  if ((await accountRef.collection("payments").doc(`mp-${p.id}`).get()).exists) return { uid, credited: false, paidUntil: null };
  const cover = await chargesToCoverFor(accountRef, ((await accountRef.get()).data() || {}).mpPreapprovalId, accessToken);
  const paidAt = new Date(p.date_approved || p.date_created || Date.now());
  let credited = false, newUntil = null;
  await db.runTransaction(async (tx) => {
    credited = false;
    const [account, already] = await Promise.all([tx.get(accountRef), tx.get(paymentRef)]);
    if (already.exists || !account.exists) return;
    const acc = account.data();
    const current = acc.paidUntil ? acc.paidUntil.toDate() : null;
    newUntil = nextPaidUntil(current, paidAt, 1, paymentGraceDaysFor(acc));
    tx.set(paymentRef, {
      amount: p.transaction_amount || null,
      months: 1,
      source: "month",
      mpPaymentId: String(p.id),
      paymentType: p.payment_type_id || null,
      paidAt: admin.firestore.Timestamp.fromDate(paidAt),
      previousPaidUntil: current ? admin.firestore.Timestamp.fromDate(current) : null,
      newPaidUntil: admin.firestore.Timestamp.fromDate(newUntil),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.set(accountRef, {
      paidUntil: admin.firestore.Timestamp.fromDate(newUntil),
      lastPaymentIssue: admin.firestore.FieldValue.delete(),
      monthPay: admin.firestore.FieldValue.delete(),
      trialNotInMp: admin.firestore.FieldValue.delete(),
      ...(cover.length ? { coveredCharges: admin.firestore.FieldValue.arrayUnion(...cover) } : {}),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    credited = true;
  });
  if (credited) logger.info(`Ventra: ${uid} pagó el mes aparte (${p.id}), paga hasta ${newUntil.toISOString()}${cover.length ? `, cubre ${cover.join(", ")}` : ""}`);
  // Vino invitada y su primer pago fue por acá: quien la invitó gana su mes igual
  if (credited) await referrals.rewardReferrer(db, uid).catch((err) => logger.error(`Ventra: error premiando la invitación de ${uid}`, err));
  return { uid, credited, paidUntil: newUntil };
}

/** Busca en MP los pagos de los links de "pagar este mes" de los últimos días (por si el aviso no llegó). */
async function reconcileMonthPayments(accessToken) {
  const since = admin.firestore.Timestamp.fromMillis(Date.now() - monthPayment.PENDING_DAYS * 864e5);
  const snap = await db.collection("ventra_accounts").where("monthPay.at", ">", since).get();
  let credited = 0;
  for (const doc of snap.docs) {
    const ref = (doc.data().monthPay || {}).ref;
    if (!monthPayment.uidOfRef(ref)) continue;
    try {
      const resp = await fetch(`https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(ref)}`, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!resp.ok) throw new Error(`MP payments/search ${resp.status}`);
      for (const p of (await resp.json()).results || []) {
        const r = await creditMonthPayment(p, accessToken);
        if (r && r.credited) credited++;
      }
    } catch (err) {
      logger.warn(`Ventra: no se pudo revisar el pago del mes de ${doc.id}`, err.message);
    }
  }
  if (credited) logger.warn(`Ventra: ${credited} pago(s) del mes acreditados sin aviso de MP`);
}

/** Devuelve un cobro de la suscripción que entró después de que la cuenta pagó ese mes por otro lado. */
async function refundCoveredCharge(accountRef, authorizedPaymentId, mpPaymentId, accessToken) {
  const ref = accountRef.collection("refunded_charges").doc(String(authorizedPaymentId));
  try {
    if (!mpPaymentId) throw new Error("el cobro no trae el id del pago");
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${mpPaymentId}/refunds`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", "X-Idempotency-Key": `covered-${authorizedPaymentId}` },
      body: "{}",
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`MP refund ${r.status}: ${body.message || ""}`);
    await ref.set({ refund: { status: "done", refundId: body.id || null, at: admin.firestore.FieldValue.serverTimestamp() } }, { merge: true });
    logger.warn(`Ventra: cobro ${authorizedPaymentId} devuelto (el mes ya estaba pago aparte)`);
    return true;
  } catch (err) {
    await ref.set({ refund: { status: "failed", tries: admin.firestore.FieldValue.increment(1), error: String(err.message).slice(0, 200), at: admin.firestore.FieldValue.serverTimestamp() } }, { merge: true }).catch(() => {});
    logger.error(`Ventra: no se pudo devolver el cobro ${authorizedPaymentId} (el mes ya estaba pago aparte): lo reintenta el control de cada hora`, err);
    return false;
  }
}

/**
 * Devoluciones prometidas que no salieron (falló Mercado Pago o se cortó la función): se reintentan
 * cada hora, siempre con la misma clave de idempotencia, y si siguen fallando se le avisa a Ventra.
 */
async function retryCoveredRefunds(accessToken) {
  const snap = await db.collection("ventra_accounts").where("refundDueAt", ">", admin.firestore.Timestamp.fromMillis(0)).get();
  for (const doc of snap.docs) {
    const due = await doc.ref.collection("refunded_charges").where("refund.status", "in", ["pending", "failed"]).get();
    let left = 0;
    for (const c of due.docs) {
      const r = c.data().refund || {};
      if ((Number(r.tries) || 0) >= monthPayment.REFUND_TRIES) continue; // ya se avisó: queda a mano
      if (await refundCoveredCharge(doc.ref, c.id, c.data().mpPaymentId, accessToken)) continue;
      if ((Number(r.tries) || 0) + 1 < monthPayment.REFUND_TRIES) { left++; continue; }
      await adminNotify({
        title: `Devolvé a mano un cobro de ${doc.data().email || doc.id}`,
        body: `Pagó el mes aparte y después Mercado Pago le cobró la tarjeta${c.data().amount ? ` ($${c.data().amount})` : ""}. La devolución automática falló ${monthPayment.REFUND_TRIES} veces. Pago ${c.data().mpPaymentId || c.id}.`,
        tag: `refund-${c.id}`,
      }).catch((err) => logger.error("Ventra: no se pudo avisar la devolución pendiente", err));
    }
    if (!left) await doc.ref.set({ refundDueAt: admin.firestore.FieldValue.delete() }, { merge: true });
  }
}

async function creditSubscriptionPayment(paymentId, accessToken) {
  try {
    const p = await mpPaymentGet(paymentId, accessToken);
    const preapprovalId = subscriptionPayments.subscriptionIdOfPayment(p);
    if (!preapprovalId) return false;
    const ids = await subscriptionPayments.creditApprovedForPreapproval(preapprovalId, accessToken, (apId) => creditAuthorizedPayment(apId, accessToken));
    logger.info(`Ventra: pago ${paymentId} (${p.status}) de la suscripción ${preapprovalId}, cobros aprobados: ${ids.join(", ") || "ninguno todavía"}`);
    return true;
  } catch (err) {
    if (err.status >= 400 && err.status < 500 && err.status !== 429) return false; // no es de la cuenta de Ventra
    throw err;
  }
}

// Cada hora: cobros aprobados de las suscripciones por vencer o vencidas, aunque Mercado Pago no
// haya avisado (ver subscription-payments.js). Acreditar es idempotente por cobro.
exports.ventraSubscriptionReconcile = require("firebase-functions/v2/scheduler").onSchedule(
  { schedule: "15 * * * *", timeZone: "America/Argentina/Buenos_Aires", secrets: [VENTRA_MP_ACCESS_TOKEN, META_CAPI_TOKEN, VENTRA_RESEND_KEY], timeoutSeconds: 300 },
  async () => {
    const accessToken = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();
    const snap = await db.collection("ventra_accounts").where("mpPreapprovalId", "!=", null).get();
    // Cuentas para revisar igual aunque no estén por vencer (a mano, en ventra_config/subscriptionReconcile.uids)
    const cfgRef = db.collection("ventra_config").doc("subscriptionReconcile");
    const extra = new Set(((await cfgRef.get()).data() || {}).uids || []);
    let checked = 0; const credited = [];
    // Una vez por día se revisan todas, no solo las que están por vencer
    const lastFull = ((await cfgRef.get()).data() || {}).fullSweepAt;
    const full = !lastFull || Date.now() - lastFull.toMillis() > 23 * 3600e3;
    for (const doc of snap.docs) {
      const acc = doc.data();
      if (!full && !subscriptionPayments.needsReconcile(acc) && !extra.has(doc.id)) continue;
      checked++;
      try {
        const before = await doc.ref.collection("payments").get();
        const ids = await subscriptionPayments.creditApprovedForPreapproval(acc.mpPreapprovalId, accessToken, (apId) => creditAuthorizedPayment(apId, accessToken), {
          log: (s) => logger.info(`Ventra: cobros de ${doc.id} en MP: ${s}`),
          // Rechazo sin aviso de MP: se anota igual (una vez por cobro) y sale el mail de "no pudimos cobrar"
          onRejected: (r) => doc.ref.collection("payment_issues").doc(r.id).create({
            status: "rejected", detail: r.detail, amount: r.amount, source: "reconcile", at: admin.firestore.FieldValue.serverTimestamp(),
          }).then(() => logger.warn(`Ventra: cobro rechazado de ${doc.id} anotado por el control (${r.id}, ${r.detail})`)).catch(() => {}),
        });
        const fresh = ids.filter((id) => !before.docs.some((d) => d.id === id));
        if (fresh.length) credited.push(`${doc.id} (${acc.email || ""}): ${fresh.join(", ")}`);
      } catch (err) {
        logger.warn(`Ventra: no se pudieron revisar los cobros de ${doc.id}`, err.message);
      }
    }
    // Altas con el link del plan que pagaron y cuyo aviso de Mercado Pago no llegó: se buscan las
    // suscripciones de su plan. También las que dejaron la tarjeta durante la prueba sin tarjeta, que
    // siguen en "trial" hasta que Mercado Pago avisa (subscription-plans.js, waitingSubscription)
    const pending = await db.collection("ventra_accounts").where("status", "in", ["pending_payment", "trial"]).get();
    let adopted = 0;
    for (const doc of pending.docs) {
      const acc = doc.data();
      if (!subscriptionPlans.waitingSubscription(acc)) continue;
      try {
        const live = await subscriptionPlans.liveSubscriptionOfPlan(accessToken, acc.mpPlanId);
        if (live) {
          const r = await applyPreapproval(String(live.id), accessToken, META_CAPI_TOKEN.value());
          if (r && r.action === "apply") { adopted++; logger.warn(`Ventra: ${doc.id} se suscribió y el aviso de MP no había llegado (${live.id})`); }
        }
      } catch (err) {
        logger.warn(`Ventra: no se pudo revisar el plan de ${doc.id}`, err.message);
      }
    }
    if (adopted) logger.warn(`Ventra: ${adopted} alta(s) anotadas sin aviso de MP`);
    await reconcileMonthPayments(accessToken).catch((err) => logger.warn("Ventra: control de pagos del mes", err.message));
    await retryCoveredRefunds(accessToken).catch((err) => logger.warn("Ventra: control de devoluciones", err.message));
    await referrals.retryPending(db, { accessToken, logger }).catch((err) => logger.warn("Ventra: control de meses gratis", err.message));
    if (full) {
      await checkLiveSubscriptions(accessToken, snap.docs).catch((err) => logger.warn("Ventra: control de suscripciones", err.message));
      const old = await db.collection("ventra_mp_missing").where("firstAt", "<", admin.firestore.Timestamp.fromMillis(Date.now() - 7 * 864e5)).limit(300).get();
      await Promise.all(old.docs.map((d) => d.ref.delete()));
      await cfgRef.set({ fullSweepAt: admin.firestore.Timestamp.now() }, { merge: true });
    }
    if (extra.size) await cfgRef.set({ uids: [], lastManualRunAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    if (credited.length) logger.warn(`Ventra: cobros de suscripción acreditados sin aviso de MP: ${credited.join(" | ")}`);
    logger.info(`Ventra: control de cobros de suscripciones, ${checked} cuentas revisadas, ${credited.length} con cobros nuevos`);
  });

/**
 * Control de una vez por día, contra lo que dice Mercado Pago: suscripciones que cobran y no son la de
 * su cuenta (cobro doble), de cuentas que no deberían pagar, y cobros acreditados que se devolvieron.
 */
async function checkLiveSubscriptions(accessToken, accountDocs) {
  for (const doc of accountDocs) {
    try {
      for (const r of subscriptionPayments.reversedCharges(await subscriptionPayments.chargesOf(doc.data().mpPreapprovalId, accessToken))) await alertReversed(doc.id, r.id, r);
    } catch (err) { logger.warn(`Ventra: no se pudieron revisar las devoluciones de ${doc.id}`, err.message); }
  }
  for (let offset = 0; offset < 5000; offset += 100) {
    const resp = await fetch(`https://api.mercadopago.com/preapproval/search?status=authorized&limit=100&offset=${offset}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!resp.ok) throw new Error(`MP preapproval/search ${resp.status}`);
    const data = await resp.json();
    for (const sub of data.results || []) {
      if (sub.status !== "authorized" || await botBilling.planOfSub(db, sub) || await extras.planOfSub(db, sub)) continue;
      const uid = await subscriptionPlans.uidOfSubscription(db, sub);
      if (!uid || !/^[A-Za-z0-9_-]{6,128}$/.test(uid)) continue; // no es de una cuenta de Ventra
      const acc = (await db.collection("ventra_accounts").doc(uid).get()).data() || {};
      const why = acc.mpPreapprovalId && String(acc.mpPreapprovalId) !== String(sub.id) ? "la cuenta usa otra suscripción"
        : acc.coveredBy ? "la paga otra cuenta de su grupo" : acc.freeAccess ? "tiene acceso gratis" : acc.status === "cancelled" ? "la cuenta figura dada de baja" : "";
      if (why) {
        await moneyAlert(`demas-${sub.id}`, {
          title: `A ${acc.email || uid} le van a cobrar de más`,
          body: `La suscripción ${sub.id} sigue activa en Mercado Pago, pero ${why}. Dala de baja en Mercado Pago si no corresponde.`,
        });
      }
    }
    if (offset + 100 >= Number((data.paging || {}).total || 0)) break;
  }
}

// Un cobro mensual aprobado extiende `paidUntil` según las reglas de gracia.
// Es idempotente: cada cobro se acredita una sola vez aunque MP avise varias.
async function creditAuthorizedPayment(authorizedPaymentId, accessToken) {
  const resp = await fetch(`https://api.mercadopago.com/authorized_payments/${authorizedPaymentId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) throw new Error(`MP authorized_payments ${resp.status}`);
  const ap = await resp.json();
  const paymentStatus = ap.payment && ap.payment.status;
  if (paymentStatus !== "approved") {
    logger.info(`Ventra: cobro ${authorizedPaymentId} en estado ${paymentStatus || ap.status}, no se acredita`);
    // Rechazado: queda anotado para avisarle al cliente por mail (ventraPaymentIssueEmail), una vez por cobro
    if (paymentStatus === "rejected" && ap.preapproval_id) {
      const sub = await mpPreApproval(accessToken).get({ id: ap.preapproval_id }).catch(() => null);
      const issueUid = sub && !await botBilling.planOfSub(db, sub) && !await extras.planOfSub(db, sub) ? await subscriptionPlans.uidOfSubscription(db, sub).catch(() => null) : null;
      if (issueUid) {
        await db.collection("ventra_accounts").doc(issueUid).collection("payment_issues").doc(String(authorizedPaymentId)).create({
          status: paymentStatus, detail: (ap.payment && ap.payment.status_detail) || null, amount: ap.transaction_amount || null,
          at: admin.firestore.FieldValue.serverTimestamp(),
        }).catch(() => {}); // ya existía: MP avisa varias veces el mismo cobro
      }
    }
    return;
  }

  const preapproval = mpPreApproval(accessToken);
  const sub = await preapproval.get({ id: ap.preapproval_id });
  const extraPaid = await extras.creditPayment(db, ap, sub);
  if (extraPaid) { logger.info(`Premium ${extraPaid.key}: cobro ${authorizedPaymentId} de ${extraPaid.uid} ${extraPaid.credited ? "acreditado" : "ya estaba"}`); return; }
  // Suscripciones viejas: external_reference; las del plan de cada cuenta: ventra_mp_plans
  const botCredited = await botBilling.creditPayment(db, ap, sub); // antes que la cuenta, igual que en applyPreapproval
  if (botCredited !== null) { logger.info(`Bot de turnos: cobro ${authorizedPaymentId} ${botCredited ? "acreditado" : "ya estaba"}`); return; }
  const uid = await subscriptionPlans.uidOfSubscription(db, sub);
  if (!uid) return;

  const accountRef = db.collection("ventra_accounts").doc(uid);
  const paymentRef = accountRef.collection("payments").doc(authorizedPaymentId);
  const paidAt = new Date(ap.date_created || ap.debit_date || Date.now());

  let credited = null; // datos de la cuenta si este cobro se acreditó ahora (para Meta)
  let covered = false; // el mes ya se había pagado aparte: este cobro se devuelve
  let held = null; // después del cobro se anotó un pago a mano: puede ser este mismo, lo decide Ventra
  const heldRef = accountRef.collection("held_charges").doc(String(authorizedPaymentId));
  const coveredRef = accountRef.collection("refunded_charges").doc(String(authorizedPaymentId));
  await db.runTransaction(async (tx) => {
    credited = null; covered = false; held = null;
    const [account, already, wasCovered, wasHeld, later] = await Promise.all([
      tx.get(accountRef), tx.get(paymentRef), tx.get(coveredRef), tx.get(heldRef),
      tx.get(accountRef.collection("payments").where("paidAt", ">", admin.firestore.Timestamp.fromDate(paidAt))),
    ]);
    if (already.exists || wasCovered.exists || wasHeld.exists) return;
    const current = account.exists && account.data().paidUntil ? account.data().paidUntil.toDate() : null;
    // Pagó ese mes aparte ("Pagar este mes ahora" o transferencia) y después Mercado Pago logró el
    // reintento: no se suma otro mes, se devuelve (refundCoveredCharge)
    if (account.exists && (account.data().coveredCharges || []).map(String).includes(String(authorizedPaymentId))) {
      covered = true;
      tx.set(coveredRef, { amount: ap.transaction_amount || null, paidAt: admin.firestore.Timestamp.fromDate(paidAt), mpPaymentId: (ap.payment && ap.payment.id) || null, refund: { status: "pending" }, createdAt: admin.firestore.FieldValue.serverTimestamp() });
      tx.set(accountRef, { coveredCharges: admin.firestore.FieldValue.arrayRemove(String(authorizedPaymentId)), refundDueAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      return;
    }
    // El cobro no se había acreditado y Ventra anotó el pago a mano (Limpissimo, 09/12/2026): sumarlo
    // ahora regalaría un mes, y devolverlo puede ser quitar uno bien cobrado
    const manual = later.docs.find((d) => d.data().manual);
    if (manual) {
      held = { email: (account.data() || {}).email || uid, amount: ap.transaction_amount, manual: manual.data() };
      tx.set(heldRef, { amount: ap.transaction_amount || null, paidAt: admin.firestore.Timestamp.fromDate(paidAt), mpPaymentId: (ap.payment && ap.payment.id) || null, manualPayment: manual.id, createdAt: admin.firestore.FieldValue.serverTimestamp() });
      return;
    }
    credited = account.exists ? account.data() : {};
    // Después de una prueba sin tarjeta que ya había terminado, el mes arranca el día del cobro
    const paidUntil = nextPaidUntil(current, paidAt, 1, paymentGraceDaysFor(credited));
    tx.set(paymentRef, {
      amount: ap.transaction_amount || null,
      mpPaymentId: ap.payment && ap.payment.id ? String(ap.payment.id) : null,
      paidAt: admin.firestore.Timestamp.fromDate(paidAt),
      previousPaidUntil: current ? admin.firestore.Timestamp.fromDate(current) : null,
      newPaidUntil: admin.firestore.Timestamp.fromDate(paidUntil),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.set(accountRef, {
      paidUntil: admin.firestore.Timestamp.fromDate(paidUntil),
      status: subscriptionPayments.statusAfterCharge(credited, sub),
      lastPaymentIssue: admin.firestore.FieldValue.delete(),
      // Ya pagó: sale de la prueba. Si el aviso del alta llega después del cobro, no le vuelve a
      // poner los días de prueba encima del mes pago
      trialNoCard: admin.firestore.FieldValue.delete(),
      trialOffer: admin.firestore.FieldValue.delete(),
      trialNotInMp: admin.firestore.FieldValue.delete(),
      // Se perdió el aviso del alta: queda anotada la suscripción (para darse de baja y no suscribirse dos veces)
      ...(subscriptionPlans.adoptOnPayment(credited, sub) ? {
        mpPreapprovalId: String(sub.id),
        ...(sub.payer_id ? { mpPayerId: String(sub.payer_id) } : {}),
      } : {}),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    logger.info(`Ventra: cuenta ${uid} paga hasta ${paidUntil.toISOString()}`);
  });
  if (covered) { await refundCoveredCharge(accountRef, authorizedPaymentId, ap.payment && ap.payment.id, accessToken); return; }
  if (held) {
    const day = (d) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
    await moneyAlert(`doble-${authorizedPaymentId}`, {
      title: `Revisá un cobro de ${held.email}`,
      body: `Mercado Pago le cobró $${held.amount} (${day(paidAt)}, pago ${ap.payment.id}) y después anotaste a mano $${held.manual.amount}${held.manual.method ? ` por ${held.manual.method}` : ""} (${day(held.manual.paidAt.toDate())}). Si es la misma plata, no hagas nada. Si pagó dos veces, sumale un mes o devolvé uno: este cobro no se sumó.`,
    });
    return;
  }
  // Le cobró una suscripción que no es la suya, o la paga otro comercio, o la tiene gratis: el mes se
  // sumó (la plata entró), pero no debería estar cobrándole
  if (credited) {
    const other = credited.mpPreapprovalId && String(credited.mpPreapprovalId) !== String(sub.id);
    const why = other ? "tiene otra suscripción anotada" : credited.coveredBy ? "la paga otra cuenta de su grupo" : credited.freeAccess ? "tiene acceso gratis" : "";
    if (why) {
      await moneyAlert(`demas-${sub.id}`, {
        title: `Se le está cobrando de más a ${credited.email || uid}`,
        body: `Mercado Pago le cobró $${ap.transaction_amount} por la suscripción ${sub.id}, pero ${why}. Se le sumó el mes. Dá de baja esa suscripción en Mercado Pago para que no le cobre otra vez.`,
      }).catch((err) => logger.error("Ventra: no se pudo avisar un cobro de más", err));
    }
  }

  // Invitaciones (referrals.js): si la cuenta tiene meses ganados, este cobro se le devuelve; y si
  // vino invitada, su primer cobro le da un mes a quien la invitó
  if (credited) {
    try {
      await referrals.useCredit(db, {
        uid, authorizedPaymentId, mpPaymentId: ap.payment && ap.payment.id, amount: ap.transaction_amount, accessToken, logger,
      });
    } catch (err) {
      logger.error(`Ventra: error aplicando el mes gratis de ${uid}`, err);
    }
    try {
      const winner = await referrals.rewardReferrer(db, uid);
      if (winner) logger.info(`Ventra: ${winner} ganó un mes por invitar a ${uid}`);
    } catch (err) {
      logger.error(`Ventra: error premiando la invitación de ${uid}`, err);
    }
  }

  // Meta: el primer cobro de la cuenta es Subscribe, los siguientes Purchase (con el monto)
  if (credited) {
    const prevPays = await accountRef.collection("payments").limit(2).get().catch(() => null);
    const first = !prevPays || prevPays.size <= 1;
    await metaCapi.send({
      token: META_CAPI_TOKEN.value(), eventName: first ? "Subscribe" : "Purchase", eventId: `pay-${authorizedPaymentId}`,
      uid, acc: credited, value: ap.transaction_amount, eventTime: paidAt,
    });
  }
}

// ─── Vinculación de PCs (como un Smart TV) ──────────────────────────
// 1. La app pide un código (ventraLinkStart) y lo muestra.
// 2. El cliente, logueado con Google en ventra.store/cuenta.html, lo ingresa
//    (ventraLinkConfirm) y la PC queda asociada a su cuenta.
// 3. La app consulta su estado firmado (ventraDeviceStatus) con su secreto.

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I/L
const CODE_TTL_MS = 15 * 60 * 1000;

function randomCode() {
  const bytes = crypto.randomBytes(8);
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

const sha256 = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

exports.ventraLinkStart = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const deviceName = String((req.body && req.body.deviceName) || "PC").slice(0, 80);

  const deviceId = crypto.randomUUID();
  const deviceSecret = crypto.randomBytes(32).toString("hex");
  let code = randomCode();
  for (let i = 0; i < 5 && (await db.collection("ventra_link_codes").doc(code).get()).exists; i++) {
    code = randomCode();
  }

  await db.collection("ventra_link_codes").doc(code).set({
    deviceId,
    secretHash: sha256(deviceSecret),
    deviceName,
    expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + CODE_TTL_MS),
    usedBy: null,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  res.status(200).json({ code, deviceId, deviceSecret, expiresInSeconds: CODE_TTL_MS / 1000 });
});

exports.ventraLinkConfirm = onRequest(
  { cors: VENTRA_ORIGINS },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
    const user = await verifyUser(req);
    if (!user) return res.status(401).json({ error: "Iniciá sesión para vincular la PC" });

    const code = String((req.body && req.body.code) || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const formatted = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : "";
    if (!formatted) return res.status(400).json({ error: "El código tiene 8 caracteres, por ejemplo K7P4-QX9M" });

    const account = await db.collection("ventra_accounts").doc(user.uid).get();
    if (!account.exists) return res.status(403).json({ error: "Tu cuenta no tiene una suscripción. Elegí un plan primero." });

    const codeRef = db.collection("ventra_link_codes").doc(formatted);
    try {
      const deviceName = await db.runTransaction(async (tx) => {
        const snap = await tx.get(codeRef);
        if (!snap.exists) throw new Error("Código inexistente. Revisalo o generá uno nuevo en la app.");
        const data = snap.data();
        if (data.usedBy) throw new Error("Ese código ya se usó. Generá uno nuevo en la app.");
        if (data.expiresAt.toMillis() < Date.now()) throw new Error("El código venció. Generá uno nuevo en la app.");
        tx.update(codeRef, { usedBy: user.uid, usedAt: admin.firestore.FieldValue.serverTimestamp() });
        tx.set(db.collection("ventra_devices").doc(data.deviceId), {
          uid: user.uid,
          secretHash: data.secretHash,
          name: data.deviceName,
          linkedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        return data.deviceName;
      });
      res.status(200).json({ ok: true, deviceName });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  },
);

// Estado de la suscripción de una PC, firmado con Ed25519. La app guarda la
// última respuesta y aplica las fechas aunque después se quede sin internet.
exports.ventraDeviceStatus = onRequest({ cors: true, secrets: [VENTRA_LICENSE_PRIVATE_KEY] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret } = req.body || {};
  if (!deviceId || !deviceSecret) return res.status(400).json({ error: "Faltan datos del equipo" });

  const device = await db.collection("ventra_devices").doc(String(deviceId)).get();
  if (!device.exists) return res.status(200).json({ linked: false });
  if (device.data().secretHash !== sha256(deviceSecret)) return res.status(401).json({ error: "Equipo no autorizado" });

  const uid = device.data().uid;
  const account = await db.collection("ventra_accounts").doc(uid).get();
  const acc = account.exists ? account.data() : {};

  const license = JSON.stringify({
    v: 1,
    deviceId: String(deviceId),
    email: acc.email || null,
    plan: acc.plan || null,
    planName: acc.planName || null,
    rubro: acc.signupRubro || null,
    status: acc.status || null,
    paidUntil: acc.paidUntil ? acc.paidUntil.toDate().toISOString() : null,
    // Prueba sin tarjeta: 0 días de gracia (al terminar queda en solo lectura) y la app pide la tarjeta
    graceDays: graceDaysFor(acc),
    ...(acc.trialNoCard ? { trialNoCard: true, trialEndsAt: acc.trialEndsAt ? acc.trialEndsAt.toDate().toISOString() : null } : {}),
    issuedAt: new Date().toISOString(),
  });
  const privateKey = crypto.createPrivateKey(String(VENTRA_LICENSE_PRIVATE_KEY.value() || "").trim());
  const signature = crypto.sign(null, Buffer.from(license), privateKey).toString("base64");

  // Versión instalada (la manda la PC desde la 1.0.119): panel de versiones del admin
  const appVersion = /^\d+\.\d+\.\d+([-.][\w.]+)?$/.test(String((req.body || {}).appVersion || "")) ? String(req.body.appVersion) : null;
  await device.ref.set({ lastSeenAt: admin.firestore.FieldValue.serverTimestamp(), ...(appVersion ? { appVersion } : {}) }, { merge: true });
  res.status(200).json({ linked: true, license, signature });
});

// ─── Sesión de la tienda online ─────────────────────────────────────
// La tienda online pertenece a la CUENTA del comercio, no a un equipo: así se
// administra igual desde la PC, el celular o la caja en la nube. Un equipo
// vinculado pide acá una sesión de Firebase de su cuenta (custom token con el uid
// de la cuenta; las reglas comparan ownerUid con ese uid).
// Migración: las tiendas creadas antes tienen como dueño la sesión anónima de la
// PC. Si el equipo manda esa sesión (idToken) y el id de su tienda, se pasa a la
// cuenta, siempre que la cuenta todavía no tenga otra tienda.
exports.ventraStoreSession = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret, legacyStoreId, legacyIdToken, proStaffId, revokeProStaffId } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado" });

  // El dueño le sacó el acceso a un profesional de la agenda: su sesión deja de valer enseguida
  if (revokeProStaffId !== undefined) {
    try {
      await revokeAgendaPro(uid, String(revokeProStaffId));
      return res.status(200).json({ ok: true });
    } catch (err) {
      logger.error("Ventra: no se pudo sacar el acceso del profesional", err);
      return res.status(500).json({ error: "No se pudo sacar el acceso" });
    }
  }

  // El plan Caja no incluye la tienda online (Tienda y Full sí)
  const account = await db.collection("ventra_accounts").doc(uid).get();
  if (account.exists && account.data().plan === "caja") {
    return res.status(403).json({ error: "Tu plan Ventra Caja no incluye la tienda online. Pasate al plan Full en ventra.store para usarla.", code: "PLAN_NO_TIENDA" });
  }

  try {
    // Profesional de la agenda (lo decide la caja según el usuario que entró): sesión que solo ve sus turnos
    if (proStaffId !== undefined) return res.status(200).json(await agendaProSession(uid, String(proStaffId)));

    // Primero la sesión: si no se puede crear (permisos de la cuenta de servicio),
    // no se toca nada y el equipo sigue usando su sesión anónima con su tienda.
    const customToken = await admin.auth().createCustomToken(uid, { ventraStore: true });

    const stores = db.collection("ventra_stores");
    // Una tienda "configurada" tiene dirección web: es la que el comercio usa de verdad.
    const isSetUp = (data) => !!(data && data.subdomain);
    const ownedSnap = await stores.where("ownerUid", "==", uid).get();
    const updatedMs = (d) => { const t = d.data().updatedAt; return t && t.toMillis ? t.toMillis() : 0; };
    // Siempre la misma tienda para la cuenta: la configurada y, entre esas, la más reciente
    const ownedDocs = ownedSnap.docs.sort((a, b) => (Number(isSetUp(b.data())) - Number(isSetUp(a.data()))) || (updatedMs(b) - updatedMs(a)));
    let storeId = ownedDocs.length ? ownedDocs[0].id : null;
    const accountHasSetUpStore = ownedDocs.some((d) => isSetUp(d.data()));

    // Se pasa a la cuenta la tienda de este equipo si la cuenta todavía no tiene una
    // configurada. Una tienda vacía (sin dirección web) nunca desplaza a una configurada.
    if (!accountHasSetUpStore && legacyStoreId && legacyIdToken) {
      try {
        const anon = await admin.auth().verifyIdToken(String(legacyIdToken));
        const ref = stores.doc(String(legacyStoreId));
        const moved = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists || snap.data().ownerUid !== anon.uid) return false;
          if (storeId && !isSetUp(snap.data())) return false; // vacía y la cuenta ya tiene una: no hace falta
          tx.update(ref, { ownerUid: uid, claimed: true, previousOwnerUid: anon.uid, movedToAccountAt: admin.firestore.FieldValue.serverTimestamp() });
          return true;
        });
        if (moved) {
          logger.info(`Ventra: tienda ${legacyStoreId} pasada a la cuenta ${uid}`);
          storeId = String(legacyStoreId);
        }
      } catch (err) {
        logger.warn("Ventra: no se pudo migrar la tienda", err.message);
      }
    }

    res.status(200).json({ uid, customToken, storeId });
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message });
    logger.error("Ventra: error en la sesión de la tienda", err);
    res.status(500).json({ error: "No se pudo abrir la tienda online" });
  }
});

// ─── Profesionales de la agenda con usuario propio ──────────────────
// Un barbero o estilista entra a la caja con su usuario y ve solo sus turnos. Su sesión de Firebase
// es otra cuenta (pro_<dueño>_<profesional>) con los datos vStore/vStaff, y vale mientras exista
// ventra_stores/{tienda}/agenda_pros/{profesional} con ese uid (firestore.rules): al sacarle el
// acceso se borra ese registro y se cortan sus sesiones.
const AGENDA_STAFF_RE = /^[\w-]{1,40}$/;
const agendaProUid = (ownerUid, staffId) => `pro_${ownerUid}_${staffId}`.slice(0, 128);

/** La tienda de la cuenta (la configurada y más reciente): la misma que le toca al dueño */
async function accountStoreId(uid) {
  const snap = await db.collection("ventra_stores").where("ownerUid", "==", uid).get();
  const updatedMs = (d) => { const t = d.data().updatedAt; return t && t.toMillis ? t.toMillis() : 0; };
  const docs = snap.docs.sort((a, b) => (Number(!!b.data().subdomain) - Number(!!a.data().subdomain)) || (updatedMs(b) - updatedMs(a)));
  return docs.length ? docs[0] : null;
}

async function agendaProSession(ownerUid, staffId) {
  if (!AGENDA_STAFF_RE.test(staffId)) { const e = new Error("Profesional inválido"); e.status = 400; throw e; }
  const store = await accountStoreId(ownerUid);
  if (!store) { const e = new Error("El comercio todavía no tiene agenda"); e.status = 404; throw e; }
  // Recepción (desk-…): maneja la agenda de todos, no es un profesional de la lista
  const desk = staffId.startsWith("desk-");
  const staff = desk ? { name: "Recepción" } : ((store.data().agenda || {}).staff || []).find((x) => x && x.id === staffId && x.active !== false);
  if (!staff) { const e = new Error("Ese profesional ya no está en la agenda"); e.status = 404; throw e; }
  const proUid = agendaProUid(ownerUid, staffId);
  await store.ref.collection("agenda_pros").doc(staffId).set({
    uid: proUid, staffName: String(staff.name || "").slice(0, 60), activeAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
  const customToken = await admin.auth().createCustomToken(proUid, desk ? { vStore: store.id, vStaff: staffId, vDesk: true } : { vStore: store.id, vStaff: staffId });
  return { uid: proUid, customToken, storeId: store.id, staffId };
}

async function revokeAgendaPro(ownerUid, staffId) {
  if (!AGENDA_STAFF_RE.test(staffId)) return;
  const store = await accountStoreId(ownerUid);
  if (store) await store.ref.collection("agenda_pros").doc(staffId).delete();
  const proUid = agendaProUid(ownerUid, staffId);
  await admin.auth().revokeRefreshTokens(proUid).catch(() => {}); // si nunca entró, no existe
  await db.collection("ventra_push").doc(proUid).collection("tokens").get()
    .then((snap) => Promise.all(snap.docs.map((d) => d.ref.delete()))).catch(() => {});
}

/**
 * El profesional cambia su propio horario semanal desde su celular, si el dueño le dio ese permiso
 * (agenda_staff/{profesional}.perms.hours). La página de turnos es pública y la escribe solo el
 * dueño, por eso pasa por acá: se cambia solo el horario de ese profesional.
 */
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanHours(list) {
  if (!Array.isArray(list) || list.length !== 7) return null;
  const out = [];
  for (const h of list) {
    if (!h || typeof h !== "object") return null;
    const ranges = (Array.isArray(h.ranges) && h.ranges.length ? h.ranges : [{ from: h.from, to: h.to }]).slice(0, 3);
    if (!ranges.every((r) => r && HHMM_RE.test(String(r.from)) && HHMM_RE.test(String(r.to)))) return null;
    const rs = ranges.map((r) => ({ from: String(r.from), to: String(r.to) }));
    out.push({ open: !!h.open, from: rs[0].from, to: rs[0].to, ranges: rs });
  }
  return out;
}
exports.agendaProEdit = onRequest({ cors: true, maxInstances: 5 }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  try {
    const m = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
    if (!m) return res.status(401).json({ error: "Falta la sesión" });
    const tok = await admin.auth().verifyIdToken(m[1]);
    const storeId = tok.vStore, staffId = tok.vStaff;
    if (!storeId || !staffId || tok.vDesk || !AGENDA_STAFF_RE.test(String(staffId))) return res.status(403).json({ error: "Solo un profesional puede cambiar su horario" });
    const ref = db.collection("ventra_stores").doc(String(storeId));
    const [pro, priv] = await Promise.all([ref.collection("agenda_pros").doc(staffId).get(), ref.collection("agenda_staff").doc(staffId).get()]);
    if (!pro.exists || pro.data().uid !== tok.uid) return res.status(403).json({ error: "Ya no tenés acceso a esta agenda" });
    // Su meta del mes (Mis números): la pone cada uno
    const goal = (req.body || {}).goal;
    if (goal !== undefined) {
      if (typeof goal !== "number" || !(goal >= 0 && goal < 1e10)) return res.status(400).json({ error: "Escribí un monto" });
      await ref.collection("agenda_staff").doc(staffId).set({ goal: Math.round(goal) }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    const perms = (priv.exists && priv.data().perms) || {};
    if (perms.hours !== true) return res.status(403).json({ error: "El dueño no te habilitó a cambiar tu horario" });
    const hours = cleanHours((req.body || {}).hours);
    if (!hours) return res.status(400).json({ error: "Horario inválido" });
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const agenda = (snap.exists && snap.data().agenda) || {};
      const staff = Array.isArray(agenda.staff) ? agenda.staff : [];
      const i = staff.findIndex((x) => x && x.id === staffId);
      if (i < 0) { const e = new Error("Ya no estás en la agenda"); e.status = 404; throw e; }
      const next = staff.map((x, j) => (j === i ? { ...x, hours } : x));
      tx.update(ref, { "agenda.staff": next, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    });
    res.status(200).json({ ok: true });
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message });
    if (err && /id-token|auth\//.test(String(err.code || ""))) return res.status(401).json({ error: "Sesión vencida: volvé a entrar" });
    logger.error("Agenda: error al cambiar el horario del profesional", err);
    res.status(500).json({ error: "No se pudo guardar tu horario" });
  }
});

/** Aviso de un turno: al dueño y, si el turno es de un profesional con usuario propio, también a sus celulares */
async function sendBookingPush(ownerUid, storeId, booking, msg) {
  await notify.sendToAccount(db, ownerUid, "bookings", msg, { storeId });
  const staffId = booking && booking.staffId ? String(booking.staffId) : "";
  try {
    // El profesional del turno y la recepción (que maneja la agenda de todos)
    const pros = await db.collection("ventra_stores").doc(storeId).collection("agenda_pros").get();
    const uids = pros.docs.filter((d) => d.id.startsWith("desk-") || (staffId && staffId !== "ALL" && d.id === staffId))
      .map((d) => d.data().uid).filter(Boolean);
    for (const uid of new Set(uids)) await notify.sendToAccount(db, uid, "bookings", msg);
  } catch (err) {
    logger.warn("No se pudo avisar al profesional", { storeId, staffId, err: err.message });
  }
}

// ─── Réplica en la nube (Neon) ──────────────────────────────────────
// La PC vinculada sube sus cambios y, al recuperar, baja todo. Se autentica
// con la vinculación (deviceId + secreto); el comercio sale de ahí.
const NEON_DATABASE_URL = defineSecret("NEON_DATABASE_URL");
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;

// Las cajas consultan seguido: el equipo se recuerda 5 minutos por instancia en vez de
// leerlo de Firestore en cada llamada (un equipo desvinculado deja de andar en ese lapso).
// Si lo recordado no coincide (equipo recién vinculado o con secreto nuevo) se vuelve a leer.
const DEVICE_CACHE_MS = 5 * 60 * 1000;
const deviceCache = new Map();
const deviceKind = new Map(); // deviceId -> "pc" | "cloud", para medir el uso de la caja en la nube

async function deviceTenant(deviceId, deviceSecret) {
  if (!deviceId || !deviceSecret) return null;
  const id = String(deviceId);
  const hash = sha256(deviceSecret);
  const cached = deviceCache.get(id);
  if (cached && Date.now() - cached.at < DEVICE_CACHE_MS && cached.secretHash === hash) { deviceKind.set(id, cached.kind); return cached.uid; }
  const device = await db.collection("ventra_devices").doc(id).get();
  if (!device.exists || device.data().secretHash !== hash) {
    deviceCache.delete(id);
    return null;
  }
  if (deviceCache.size > 5000) { deviceCache.clear(); deviceKind.clear(); }
  deviceCache.set(id, { at: Date.now(), secretHash: hash, uid: device.data().uid, kind: device.data().kind || "pc" });
  deviceKind.set(id, device.data().kind || "pc");
  return device.data().uid;
}

const imagePath = (uid, productId) => `tenants/${uid}/products/${String(productId).replace(/[^A-Za-z0-9_-]/g, "_")}`;

exports.ventraSync = onRequest(
  // Firebase le da 1 CPU y 80 pedidos a la vez por instancia sin pedirlo (hasta 1.600 en total con 20): cada
  // instancia atiende muchos pedidos JUNTOS. Nada compartido entre pedidos se puede pisar (cachés por equipo y el
  // contador de uso) y lo pesado va asincrónico. Prueba: firebase/test/sync-concurrency.test.cjs.
  { cors: true, secrets: [NEON_DATABASE_URL], memory: "512MiB", timeoutSeconds: 120, maxInstances: 20 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
    const { deviceId, deviceSecret, action } = req.body || {};
    const uid = await deviceTenant(deviceId, deviceSecret);
    if (!uid) return res.status(401).json({ error: "Equipo no vinculado" });
    usage.track(uid, { syncCalls: 1, cloudSyncCalls: deviceKind.get(String(deviceId)) === "cloud" ? 1 : 0 });

        try {
      // Llave del comercio para cifrar la clave de su certificado de ARCA. Vive en Firestore, no en
      // Neon: la copia de la nube guarda la clave cifrada y sin esto no se puede abrir.
      if (action === "fiscalKey") {
        const ref = admin.firestore().collection("ventra_fiscal_keys").doc(uid);
        const key = await admin.firestore().runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (snap.exists && snap.get("key")) return snap.get("key");
          const fresh = require("crypto").randomBytes(32).toString("base64");
          tx.set(ref, { key: fresh, createdAt: admin.firestore.FieldValue.serverTimestamp() });
          return fresh;
        });
        await usage.flush();
        return res.status(200).json({ ok: true, key });
      }

      // "Invitá un comercio": el link propio y cómo le va
      if (action === "referral") {
        const data = await referrals.stats(admin.firestore(), uid);
        await usage.flush();
        return res.status(200).json({ ok: true, ...data });
      }

      if (action === "putImage" || action === "getImage") {
        const { productId, dataUrl } = req.body;
        if (!productId) return res.status(400).json({ error: "Falta el producto" });
        const file = admin.storage().bucket().file(imagePath(uid, productId));
        if (action === "getImage") {
          const [exists] = await file.exists();
          if (!exists) return res.status(404).json({ error: "Sin foto" });
          const [[buffer], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
          usage.track(uid, { imgDownBytes: buffer.length });
          await usage.flush();
          return res.status(200).json({ ok: true, dataUrl: `data:${meta.contentType || "image/jpeg"};base64,${buffer.toString("base64")}` });
        }
        const m = /^data:(image\/(?:jpeg|png|webp|gif|avif));base64,(.+)$/s.exec(String(dataUrl || ""));
        if (!m) return res.status(400).json({ error: "Foto inválida" });
        const buffer = Buffer.from(m[2], "base64");
        if (buffer.length > IMAGE_MAX_BYTES) return res.status(413).json({ error: "Foto demasiado grande" });
        await file.save(buffer, { contentType: m[1], resumable: false });
        usage.track(uid, { imgUpBytes: buffer.length });
        await usage.flush();
        return res.status(200).json({ ok: true });
      }

      // Caja al día preguntando por novedades: se responde sin despertar Neon
      if (action === "pull" && !req.body.all && !req.body.fresh) {
        const idle = await syncHead.idlePull(uid, req.body.after);
        if (idle) {
          usage.track(uid, { idlePulls: 1 });
          await usage.flush();
          return res.status(200).json(idle);
        }
      }

      const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
      await cloudSync.ensureSchema(sql);
      let result;
      if (action === "register") {
        result = await cloudSync.register(sql, uid, String(deviceId), String(req.body.kind || "pc").slice(0, 20), req.body.v);
      } else if (action === "report") {
        result = await cloudSync.report(sql, uid, String(deviceId), req.body.status);
      } else if (action === "claimLedger") {
        result = await cloudSync.claimLedger(sql, uid);
      } else if (action === "push") {
        if (!cloudSync.validRows(req.body.rows)) return res.status(400).json({ error: "Filas inválidas" });
        result = await cloudSync.push(sql, uid, String(deviceId), req.body.rows, req.body.gen);
      } else if (action === "pull") {
        result = await cloudSync.pull(sql, uid, String(deviceId), req.body.after, !!req.body.all, !!req.body.fresh, req.body.limit, req.body.part, req.body.cut, req.body.until);
      } else if (action === "fullStart") {
        result = await cloudSync.fullStart(sql, uid);
      } else if (action === "pullTable") {
        const b = req.body;
        result = await cloudSync.pullTable(sql, uid, { tbl: b.tbl, after: b.after, limit: b.limit, part: b.part, cut: b.cut, until: b.until, fresh: !!b.fresh });
        usage.track(uid, { pullRows: result.rows.length });
      } else if (action === "archives") {
        result = await syncArchive.list(sql, uid);
      } else if (action === "archive") {
        // Se manda comprimido tal cual está guardado: la caja lo descomprime
        const gz = await syncArchive.read(sql, admin.storage().bucket(), uid, req.body.id);
        if (!gz) return res.status(404).json({ error: "Archivo inexistente" });
        usage.track(uid, { neonCalls: 1 });
        await usage.flush();
        res.set("Content-Type", "application/json; charset=utf-8");
        res.set("Content-Encoding", "gzip");
        return res.status(200).send(gz);
      } else if (action === "archiveDeletes") {
        result = await syncArchive.deletes(sql, uid, req.body.after);
      } else if (action === "reset") {
        result = await cloudSync.reset(sql, uid);
        await syncArchive.drop(sql, admin.storage().bucket(), uid);
        logger.warn(`Ventra: reinicio de fábrica de la cuenta ${uid} (desde ${deviceId})`);
      } else if (action === "status") {
        result = await cloudSync.status(sql, uid);
      } else {
        return res.status(400).json({ error: "Acción desconocida (actualizá Ventra)" });
      }
      if (action === "push") {
        usage.track(uid, { pushRows: req.body.rows.length, neonCalls: 1 });
        if (result.maxSeq) await syncHead.afterWrite(uid, result.maxSeq, result.gen);
        delete result.maxSeq;
      } else if (action === "pull") {
        usage.track(uid, { pullRows: result.rows ? result.rows.length : 0, neonCalls: 1 });
        // Solo las consultas completas de novedades confirman el marcador
        if (!req.body.all && !req.body.fresh && !result.resync) await syncHead.raise(uid, result.head, result.gen, true);
      } else if (action === "reset") {
        await syncHead.afterWrite(uid, 0, result.gen);
      } else {
        usage.track(uid, { neonCalls: 1 });
      }
      await usage.flush();
      // Las tandas grandes viajan comprimidas: el JSON de filas se achica entre 5 y 10 veces
      const json = JSON.stringify(result);
      if (json.length > 64 * 1024 && /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""))) {
        res.set("Content-Type", "application/json; charset=utf-8");
        res.set("Content-Encoding", "gzip");
        // Sin bloquear a los otros pedidos que atiende la misma instancia
        return res.status(200).send(await gzipAsync(json, { level: 6 }));
      }
      return res.status(200).type("application/json").send(json);
    } catch (err) {
      logger.error(`Ventra sync: error en ${action} (${uid})`, err);
      return res.status(500).json({ error: "Error del servidor de sincronización" });
    }
  },
);

// ─── Panel web del comercio (ventra.store/panel) ────────────────────
// Solo lectura sobre la réplica en Neon. El comercio sale del login de Google;
// un administrador puede ver el de cualquier cliente (?tenant=uid) para soporte.
exports.ventraDashboard = onRequest(
  { cors: [...VENTRA_ORIGINS, /^http:\/\/localhost:\d+$/], secrets: [NEON_DATABASE_URL] },
  async (req, res) => {
    if (req.method !== "GET") return res.status(405).send("Method Not Allowed");
    const user = await verifyUser(req);
    if (!user) return res.status(401).json({ error: "Iniciá sesión" });

    let tenantId = user.uid;
    if (req.query.tenant && isAdmin(user)) tenantId = String(req.query.tenant);
    const account = await db.collection("ventra_accounts").doc(tenantId).get();
    if (!account.exists) return res.status(404).json({ error: "Tu cuenta no tiene un plan de Ventra" });

    try {
      const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
      await cloudSync.ensureSchema(sql);
      const view = String(req.query.view || "all");
      let result;
      if (view === "sale") {
        result = await dashboard.saleDetail(sql, tenantId, String(req.query.id || ""));
      } else if (view === "overview") {
        result = await dashboard.overview(sql, tenantId, req.query.from, req.query.to);
      } else {
        const [overview, cash, lowStock] = await Promise.all([
          dashboard.overview(sql, tenantId, req.query.from, req.query.to),
          dashboard.cash(sql, tenantId),
          dashboard.lowStock(sql, tenantId),
        ]);
        result = { overview, cash, lowStock };
      }
      const acc = account.data();
      if (tenantId === user.uid) { usage.track(tenantId, { panelCalls: 1 }); await usage.flush(); }
      return res.status(200).json({ ok: true, account: { email: acc.email, planName: acc.planName || null }, ...result });
    } catch (err) {
      logger.error(`Ventra panel: error (${tenantId})`, err);
      return res.status(500).json({ error: "No se pudieron cargar los datos" });
    }
  },
);

// ─── Caja en la nube (POS en el navegador) ──────────────────────────
// El anfitrión de cajas (servidor en fly.io) llama a esta función cuando alguien
// entra con Google: verifica la cuenta y, si hace falta, da de alta la "caja en
// la nube" de ese comercio (un equipo vinculado más, igual que una PC).
// Solo el anfitrión puede llamarla: comparte el secreto CLOUD_HOST_SECRET.
const CLOUD_HOST_SECRET = defineSecret("CLOUD_HOST_SECRET");
const CLOUD_APP_URL = "https://web.ventra.store";

exports.ventraCloudAccess = onRequest({ secrets: [CLOUD_HOST_SECRET] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const given = Buffer.from(String(req.get("x-cloud-secret") || "").trim());
  const expected = Buffer.from(String(CLOUD_HOST_SECRET.value() || "").trim());
  if (!expected.length || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(401).json({ error: "Anfitrión no autorizado" });
  }

  // El anfitrión pregunta cuáles de sus carpetas son de cuentas borradas (trial-purge.js) para borrarlas
  if (Array.isArray((req.body || {}).purgedCheck)) {
    const uids = [...new Set(req.body.purgedCheck.map(String).filter((u) => /^[A-Za-z0-9_-]{6,128}$/.test(u)))].slice(0, 300);
    const refs = uids.map((u) => db.collection("ventra_accounts").doc(u));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    return res.status(200).json({ purged: snaps.filter((d) => d.exists && d.get("status") === "purged").map((d) => d.id) });
  }

  const { idToken, supportTicket, needCredentials, botUid, hostUid, machine, staffTicket, staffDevice, staffLabel, staffLogin, groupTicket } = req.body || {};
  let user;
  let supportAdmin = null; let supportReadOnly = false;
  let staffDeviceId = null;
  let groupHome = null;
  if (groupTicket) {
    // Cambio de comercio dentro de un grupo (store-groups.js): pase de un solo uso que pidió la
    // caja del administrador, desde la web o desde la app instalada
    try {
      const t = await storeGroups.consumeTicket(db, admin, String(groupTicket), !!needCredentials);
      if (!t) return res.status(401).json({ error: "El pase para cambiar de comercio venció o ya se usó. Probá de nuevo." });
      groupHome = t.home;
      const account = await db.collection("ventra_accounts").doc(t.uid).get();
      user = { uid: t.uid, email: (account.exists && account.data().email) || null };
    } catch (err) {
      logger.error("Ventra: no se pudo validar el cambio de comercio", err);
      return res.status(500).json({ error: "No se pudo cambiar de comercio" });
    }
  } else if (staffLogin && typeof staffLogin === "object") {
    // Empleado que entra con el código del comercio + su usuario y clave (sin Google ni QR).
    // El anfitrión pregunta primero (check), prueba la clave contra la caja del comercio y, si
    // está bien, pide el alta del celular (register). Si se trabó por claves mal, avisa (locked).
    try {
      const code = normStaffStoreCode(staffLogin.code);
      const username = String(staffLogin.username || "").trim().toUpperCase().slice(0, 60);
      if (!code || !username) return res.status(400).json({ error: "Faltan el código del comercio o el usuario" });
      const link = await db.collection("ventra_store_codes").doc(code).get();
      if (!link.exists) return res.status(404).json({ error: "No existe un comercio con ese código. Revisalo con el dueño." });
      const uid = link.data().uid;
      const access = await db.collection("ventra_staff_access").doc(uid).get();
      const allowed = access.exists && access.data().code === code && Array.isArray(access.data().users) && access.data().users.includes(username);
      if (staffLogin.locked) {
        await notify.sendToAccount(db, uid, "staffLogin", {
          title: "Claves incorrectas desde un celular",
          body: `Probaron 5 veces entrar como ${username} desde afuera con la clave mal. Ese usuario quedó trabado 15 minutos.`,
          url: "/#/settings", tag: "staff-login-" + username,
        }).catch(() => {});
        return res.status(200).json({ ok: true });
      }
      if (!allowed) return res.status(403).json({ error: `${username} no tiene permiso para entrar desde el celular. Pedile al dueño que lo active en Configuración → Personal y cajeros.` });
      if (staffLogin.register) {
        const dev = db.collection("ventra_staff_devices").doc();
        await dev.set({
          uid, label: String(staffLabel || "").slice(0, 160), name: username, via: "login",
          createdAt: admin.firestore.FieldValue.serverTimestamp(), lastSeenAt: admin.firestore.FieldValue.serverTimestamp(), revoked: false,
        });
        staffDeviceId = dev.id;
      }
      user = { uid, email: null };
    } catch (err) {
      logger.error("Ventra: no se pudo validar la entrada del empleado", err);
      return res.status(500).json({ error: "No se pudo validar la entrada" });
    }
  } else if (staffTicket || staffDevice) {
    // Celular de un empleado (sin la cuenta de Google del dueño): canjea el código que generó
    // el dueño en Configuración → Personal, o vuelve a mostrar el celular ya habilitado
    try {
      if (staffTicket) {
        const ref = db.collection("ventra_staff_codes").doc(sha256(String(staffTicket)));
        const dev = db.collection("ventra_staff_devices").doc();
        const uid = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const t = snap.exists ? snap.data() : null;
          if (!t || t.usedAt || t.expiresAt.toMillis() < Date.now()) return null;
          // El QR y el código corto son el mismo pase: usado uno, el otro tampoco sirve
          const twin = t.twin ? db.collection("ventra_staff_codes").doc(t.twin) : null;
          const twinSnap = twin ? await tx.get(twin) : null;
          if (twinSnap && twinSnap.exists && twinSnap.data().usedAt) return null;
          tx.update(ref, { usedAt: admin.firestore.FieldValue.serverTimestamp(), deviceId: dev.id });
          if (twinSnap && twinSnap.exists) tx.update(twin, { usedAt: admin.firestore.FieldValue.serverTimestamp(), deviceId: dev.id });
          tx.set(dev, {
            uid: t.uid, label: String(staffLabel || "").slice(0, 160), name: t.name || null,
            createdAt: admin.firestore.FieldValue.serverTimestamp(), lastSeenAt: admin.firestore.FieldValue.serverTimestamp(), revoked: false,
          });
          return t.uid;
        });
        if (!uid) return res.status(401).json({ error: "El código venció o ya se usó. Pedile al dueño uno nuevo." });
        staffDeviceId = dev.id;
        user = { uid, email: null };
      } else {
        const ref = db.collection("ventra_staff_devices").doc(String(staffDevice).slice(0, 64));
        const snap = await ref.get();
        if (!snap.exists || snap.data().revoked) return res.status(403).json({ error: "Este celular fue dado de baja." });
        staffDeviceId = ref.id;
        user = { uid: snap.data().uid, email: null };
        const last = snap.data().lastSeenAt;
        if (!last || !last.toMillis || Date.now() - last.toMillis() > 6 * 3600e3) ref.update({ lastSeenAt: admin.firestore.FieldValue.serverTimestamp() }).catch(() => {});
      }
    } catch (err) {
      logger.error("Ventra: no se pudo validar el celular del empleado", err);
      return res.status(500).json({ error: "No se pudo validar el celular" });
    }
  } else if (hostUid) {
    // Caja web en varias máquinas (cloud-route.js): el comercio se mudó (o es nuevo) y su máquina de
    // casa arma la caja. Solo la máquina asignada puede: así nunca quedan dos cajas web activas.
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(String(hostUid))) return res.status(400).json({ error: "Comercio inválido" });
    const home = await db.collection("ventra_cloud_homes").doc(String(hostUid)).get();
    if (!home.exists || !machine || home.data().machine !== String(machine)) return res.status(409).json({ error: "Este comercio vive en otra máquina" });
    // "move": solo si ya tenía caja web (la entrada de empleados no da de alta una caja que el dueño nunca abrió)
    if (req.body.move) {
      const had = await db.collection("ventra_devices").where("uid", "==", String(hostUid)).where("kind", "==", "cloud").limit(1).get();
      if (had.empty) return res.status(404).json({ error: "Este comercio todavía no tiene caja web" });
    }
    user = { uid: String(hostUid), email: null };
  } else if (botUid) {
    // El bot de WhatsApp del dueño (wa-owner.js → ventra-api) usa la caja en la nube del comercio:
    // el anfitrión ya probó el secreto y el teléfono del dueño ya está vinculado a este comercio
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(String(botUid))) return res.status(400).json({ error: "Comercio inválido" });
    user = { uid: String(botUid), email: null };
  } else if (supportTicket) {
    // Entrada de soporte desde ventra.store/admin: pase de un solo uso y 2 minutos
    const ref = db.collection("ventra_support_tickets").doc(sha256(String(supportTicket)));
    try {
      const ticket = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const t = snap.exists ? snap.data() : null;
        if (!t || t.expiresAt.toMillis() < Date.now()) return null;
        if (!t.usedAt) {
          tx.update(ref, { usedAt: admin.firestore.FieldValue.serverTimestamp() });
          return t;
        }
        // Segundo y último uso, enseguida del primero: el anfitrión da de alta la caja en la
        // nube de un comercio que nunca entró a web.ventra.store
        if (needCredentials && !t.setupAt && t.usedAt.toMillis && Date.now() - t.usedAt.toMillis() < 60 * 1000) {
          tx.update(ref, { setupAt: admin.firestore.FieldValue.serverTimestamp() });
          return t;
        }
        return null;
      });
      if (!ticket) return res.status(401).json({ error: "El acceso de soporte venció o ya se usó. Generá otro desde el panel." });
      supportAdmin = ticket.admin;
      supportReadOnly = !!ticket.readOnly;
      const account = await db.collection("ventra_accounts").doc(ticket.uid).get();
      user = { uid: ticket.uid, email: (account.exists && account.data().email) || null };
    } catch (err) {
      logger.error("Ventra: no se pudo validar el acceso de soporte", err);
      return res.status(500).json({ error: "No se pudo validar el acceso de soporte" });
    }
  } else {
    user = await verifyAccountToken(idToken);
    if (!user) return res.status(401).json({ error: "Sesión de Google inválida" });
  }
  const account = await db.collection("ventra_accounts").doc(user.uid).get();
  if (!account.exists) return res.status(403).json({ error: "Esta cuenta no tiene un plan de Ventra" });

  const result = { ok: true, uid: user.uid, email: user.email || null, planName: account.data().planName || null, supportAdmin, ...(supportReadOnly ? { supportReadOnly: true } : {}), ...(staffDeviceId ? { staffDevice: staffDeviceId } : {}), ...(groupHome ? { groupHome } : {}) };
  if (needCredentials) {
    // Una sola caja en la nube por comercio: la anterior se reemplaza
    const old = await db.collection("ventra_devices").where("uid", "==", user.uid).where("kind", "==", "cloud").get();
    await Promise.all(old.docs.map((d) => d.ref.delete()));
    const deviceId = crypto.randomUUID();
    const deviceSecret = crypto.randomBytes(32).toString("hex");
    await db.collection("ventra_devices").doc(deviceId).set({
      uid: user.uid,
      secretHash: sha256(deviceSecret),
      name: "Caja en la nube",
      kind: "cloud",
      linkedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    Object.assign(result, { deviceId, deviceSecret });
    logger.info(`Ventra: caja en la nube para ${user.uid}`);
  }
  return res.status(200).json(result);
});

// ─── Caja web en varias máquinas (cloud-route.js) ───
// Cada anfitrión pregunta dónde vive un comercio (resolve, con caché) y manda su pulso cada minuto (beat).
exports.ventraCloudRoute = onRequest({ secrets: [CLOUD_HOST_SECRET], memory: "256MiB", concurrency: 40, cpu: 1, maxInstances: 5 }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const given = Buffer.from(String(req.get("x-cloud-secret") || "").trim());
  const expected = Buffer.from(String(CLOUD_HOST_SECRET.value() || "").trim());
  if (!expected.length || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(401).json({ error: "Anfitrión no autorizado" });
  }
  const cloudRoute = require("./cloud-route");
  const body = req.body || {};
  try {
    if (body.action === "resolve") {
      const r = await cloudRoute.resolve(db, admin, { uid: String(body.uid || ""), machine: String(body.machine || ""), local: !!body.local });
      if (r.movedFrom) logger.warn(`Caja web: ${body.uid} se muda de ${r.movedFrom} a ${r.machine}`);
      return res.status(200).json(r);
    }
    if (body.action === "beat") return res.status(200).json(await cloudRoute.beat(db, admin, body));
    return res.status(400).json({ error: "Acción desconocida" });
  } catch (err) {
    if (!err.status) logger.error("Caja web: ruteo", err);
    return res.status(err.status || 500).json({ error: err.message || "Error" });
  }
});

// ─── Celulares de empleados (caja web sin la cuenta de Google del dueño) ───
// Lo pide la caja del comercio (PC o caja en la nube, con sus credenciales de equipo), solo
// para el administrador: código de un solo uso y 15 minutos, la lista y la baja.
const STAFF_CODE_MS = 15 * 60 * 1000;
// Letras y números que no se confunden al dictarlos o escribirlos (sin 0/O, 1/I/L)
const STAFF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const randomStaffCode = (len) => Array.from(crypto.randomBytes(len), (b) => STAFF_ALPHABET[b % STAFF_ALPHABET.length]).join("");
/** Código del comercio para entrar con usuario y clave: 6 caracteres, sin guiones ni espacios */
function normStaffStoreCode(v) {
  const c = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z2-9]{6}$/.test(c) ? c : null;
}
/** Le da (o le cambia) al comercio su código para que los empleados entren con usuario y clave */
async function newStaffStoreCode(uid, old) {
  for (let i = 0; i < 8; i++) {
    const code = randomStaffCode(6);
    const ref = db.collection("ventra_store_codes").doc(code);
    const ok = await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) return false;
      tx.set(ref, { uid, createdAt: admin.firestore.FieldValue.serverTimestamp() });
      tx.set(db.collection("ventra_staff_access").doc(uid), { code, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      if (old) tx.delete(db.collection("ventra_store_codes").doc(old));
      return true;
    });
    if (ok) return code;
  }
  throw new Error("No se pudo generar el código del comercio");
}
exports.ventraStaffDevices = onRequest({ cors: false }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret, action, id, name, username, allowed } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado" });
  try {
    if (action === "pair") {
      const code = crypto.randomBytes(24).toString("hex");
      // Código corto (8 letras) para escribir a mano: sirve para el acceso directo del iPhone,
      // que no comparte la sesión con Safari y no puede abrir el QR
      const short = randomStaffCode(8);
      const base = {
        uid, name: name ? String(name).slice(0, 60) : null,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + STAFF_CODE_MS),
      };
      const batch = db.batch();
      batch.set(db.collection("ventra_staff_codes").doc(sha256(code)), { ...base, twin: sha256(short) });
      batch.set(db.collection("ventra_staff_codes").doc(sha256(short)), { ...base, twin: sha256(code) });
      await batch.commit();
      return res.status(200).json({ ok: true, code, short, expiresInSeconds: STAFF_CODE_MS / 1000 });
    }
    if (action === "access" || action === "newCode") {
      const ref = db.collection("ventra_staff_access").doc(uid);
      const snap = await ref.get();
      const cur = snap.exists ? snap.data() : {};
      const code = action === "newCode" || !cur.code ? await newStaffStoreCode(uid, cur.code || null) : cur.code;
      return res.status(200).json({ ok: true, code, users: Array.isArray(cur.users) ? cur.users : [] });
    }
    if (action === "setUser") {
      const u = String(username || "").trim().toUpperCase().slice(0, 60);
      if (!u) return res.status(400).json({ error: "Falta el usuario" });
      const ref = db.collection("ventra_staff_access").doc(uid);
      await ref.set({ users: allowed ? admin.firestore.FieldValue.arrayUnion(u) : admin.firestore.FieldValue.arrayRemove(u), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      if (!allowed) {
        // Sacarle el permiso también lo saca de los celulares donde entró con usuario y clave
        const devs = await db.collection("ventra_staff_devices").where("uid", "==", uid).get();
        await Promise.all(devs.docs.filter((d) => d.data().via === "login" && d.data().name === u && !d.data().revoked)
          .map((d) => d.ref.update({ revoked: true, revokedAt: admin.firestore.FieldValue.serverTimestamp() })));
      }
      const snap = await ref.get();
      let code = snap.data().code;
      if (!code) code = await newStaffStoreCode(uid, null);
      return res.status(200).json({ ok: true, code, users: Array.isArray(snap.data().users) ? snap.data().users : [] });
    }
    if (action === "list") {
      const snap = await db.collection("ventra_staff_devices").where("uid", "==", uid).get();
      const ms = (t) => (t && t.toMillis ? t.toMillis() : null);
      const devices = snap.docs.map((d) => ({ id: d.id, name: d.data().name || null, label: d.data().label || "", createdAt: ms(d.data().createdAt), lastSeenAt: ms(d.data().lastSeenAt), revoked: !!d.data().revoked }))
        .filter((d) => !d.revoked).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      return res.status(200).json({ ok: true, devices });
    }
    if (action === "revoke") {
      const ref = db.collection("ventra_staff_devices").doc(String(id || "").slice(0, 64));
      const snap = await ref.get();
      if (!snap.exists || snap.data().uid !== uid) return res.status(404).json({ error: "No encontramos ese celular" });
      await ref.update({ revoked: true, revokedAt: admin.firestore.FieldValue.serverTimestamp() });
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: "Acción desconocida" });
  } catch (err) {
    logger.error("Ventra: celulares de empleados", err);
    return res.status(500).json({ error: "No se pudo completar" });
  }
});

// ─── Grupos de comercios: cambiar de comercio desde la caja (store-groups.js) ───
// La pide la caja de la PC (con sus credenciales de equipo: el comercio es el de la PC) o el
// anfitrión de la caja web (con su secreto: dice el comercio en el que está y con qué cuenta
// entró). Que sea el administrador de la caja lo revisan ellos antes de llamar.
//   list   → los comercios del grupo a los que se puede ir desde acá
//   switch → { to, pin } prueba permiso y PIN y devuelve el link de entrada (pase de 2 min)
exports.ventraStoreGroup = onRequest({ cors: false, secrets: [CLOUD_HOST_SECRET], maxInstances: 10 }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const body = req.body || {};
  let home, current;
  if (req.get("x-cloud-secret")) {
    const given = Buffer.from(String(req.get("x-cloud-secret") || "").trim());
    const expected = Buffer.from(String(CLOUD_HOST_SECRET.value() || "").trim());
    if (!expected.length || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return res.status(401).json({ error: "Anfitrión no autorizado" });
    const ok = (v) => /^[A-Za-z0-9_-]{6,128}$/.test(String(v || ""));
    if (!ok(body.current) || !ok(body.home)) return res.status(400).json({ error: "Comercio inválido" });
    current = String(body.current); home = String(body.home);
  } else {
    current = home = await deviceTenant(body.deviceId, body.deviceSecret);
    if (!current) return res.status(401).json({ error: "Equipo no vinculado" });
  }
  try {
    if (body.action === "list") {
      const logo = body.logo === undefined ? undefined : body.logo === null ? null : String(body.logo);
      return res.status(200).json(await storeGroups.listForSwitch(db, { home, current, logo }, admin));
    }
    if (body.action === "switch") {
      const to = String(body.to || "");
      const t = await storeGroups.issueTicket(db, admin, { home, current, to, pin: body.pin == null ? null : String(body.pin) });
      logger.info(`Ventra grupos: ${home} (en ${current}) entra a ${to}`);
      return res.status(200).json({ ok: true, url: `${CLOUD_APP_URL}/_ventra/group?t=${t.ticket}`, ticket: t.ticket, name: t.name });
    }
    return res.status(400).json({ error: "Acción desconocida" });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("Ventra grupos: error", err);
    return res.status(500).json({ error: "No se pudo cambiar de comercio" });
  }
});

// Mi cuenta (ventra.store/cuenta): el grupo de la cuenta con la que entró. Solo la cuenta que paga
// cambia la configuración: desde qué cuentas se cambia de comercio, los nombres y los PIN.
exports.ventraGroupAccount = onRequest({ cors: VENTRA_ORIGINS, maxInstances: 5 }, async (req, res) => {
  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: "Iniciá sesión" });
  try {
    const group = await storeGroups.groupOf(db, user.uid);
    if (!group) return res.status(200).json({ ok: true, group: null });
    if (req.method === "POST") {
      if (user.uid !== group.payerUid) return res.status(403).json({ error: "La configuración del grupo la cambia la cuenta principal." });
      const b = req.body || {};
      if (b.action === "setPin") {
        await storeGroups.setPin(db, admin, group.id, String(b.uid || ""), b.pin == null || b.pin === "" ? null : String(b.pin));
      } else if (b.action === "update") {
        await storeGroups.updateGroup(db, admin, group.id, { switchFrom: b.switchFrom, labels: b.labels, name: b.name }, { allowPrice: false });
      } else {
        return res.status(400).json({ error: "Acción desconocida" });
      }
    } else if (req.method !== "GET") {
      return res.status(405).send("Method Not Allowed");
    }
    const fresh = await storeGroups.groupOf(db, user.uid);
    const accs = await db.getAll(...fresh.members.map((m) => db.collection("ventra_accounts").doc(m)));
    const emails = Object.fromEntries(accs.filter((d) => d.exists).map((d) => [d.id, d.data().email || null]));
    const logos = await storeGroups.groupLogos(db, fresh).catch(() => ({}));
    const payerDoc = accs.find((d) => d.id === fresh.payerUid);
    const charging = !!(payerDoc && payerDoc.exists && storeGroups.payerBusy(payerDoc.data()));
    return res.status(200).json({ ok: true, group: storeGroups.accountView(fresh, user.uid, fresh.payerUid === user.uid ? emails : {}, logos, charging) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("Ventra grupos: Mi cuenta", user.uid, err);
    return res.status(500).json({ error: "No se pudo cargar tu grupo" });
  }
});

// Un comercio del grupo que paga: cada vez que se le extiende el plan (Mercado Pago, pago a mano,
// días del admin, prueba), las demás cuentas del grupo quedan pagas hasta la misma fecha
exports.ventraGroupMirror = require("firebase-functions/v2/firestore").onDocumentUpdated({ document: "ventra_accounts/{uid}" }, async (event) => {
  const before = event.data.before.data() || {}, after = event.data.after.data() || {};
  if (!after.groupId) return;
  const b = before.paidUntil && before.paidUntil.toMillis ? before.paidUntil.toMillis() : 0;
  const a = after.paidUntil && after.paidUntil.toMillis ? after.paidUntil.toMillis() : 0;
  if (a === b && before.groupId === after.groupId) return;
  await storeGroups.mirrorPaidUntil(db, admin, event.params.uid, after, logger);
});

// ─── Panel de administración (ventra.store/admin) ───────────────────
// Una sola función: devuelve el resumen del negocio y aplica acciones sobre
// cuentas y PCs. Solo responde a las cuentas de ADMIN_EMAILS; cada acción
// queda registrada en ventra_admin_log.

const DAY = 24 * 60 * 60 * 1000;

function accountState(paidUntil, now, graceDays = GRACE_DAYS) {
  if (!paidUntil) return { state: "UNPAID", daysLeft: null };
  const until = paidUntil.getTime();
  const graceEnd = until + graceDays * DAY;
  if (now <= until) return { state: "ACTIVE", daysLeft: Math.ceil((until - now) / DAY) };
  if (now <= graceEnd) return { state: "GRACE", daysLeft: Math.ceil((graceEnd - now) / DAY) };
  return { state: "READ_ONLY", daysLeft: -Math.floor((now - graceEnd) / DAY) };
}

const tsToIso = (ts) => (ts && ts.toDate ? ts.toDate().toISOString() : null);

/**
 * La tienda online de cada cuenta (si armó una), con el mismo criterio que usa la app:
 * la que tiene dirección web y, entre esas, la más reciente.
 */
async function adminStoresByOwner() {
  const snap = await db.collection("ventra_stores").where("claimed", "==", true).get();
  const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);
  const best = {};
  snap.forEach((doc) => {
    const x = doc.data();
    if (!x.ownerUid) return;
    const cur = best[x.ownerUid];
    const score = (d) => [Number(!!d.data().subdomain), ms(d.data().updatedAt)];
    if (!cur) { best[x.ownerUid] = doc; return; }
    const [a1, a2] = score(doc), [b1, b2] = score(cur);
    if (a1 > b1 || (a1 === b1 && a2 > b2)) best[x.ownerUid] = doc;
  });
  const out = {};
  await Promise.all(Object.entries(best).map(async ([uid, doc]) => {
    const x = doc.data();
    const [products, orders] = await Promise.all([
      doc.ref.collection("products").count().get().then((r) => r.data().count).catch(() => null),
      doc.ref.collection("orders").count().get().then((r) => r.data().count).catch(() => null),
    ]);
    out[uid] = {
      id: doc.id,
      name: x.businessName || null,
      subdomain: x.subdomain || null,
      published: !!x.isPublished,
      url: x.subdomain ? storeSlugs.publicUrl(x.subdomain) : null,
      logoUrl: x.logoUrl || null,
      primaryColor: x.primaryColor || null,
      products,
      orders,
      updatedAt: tsToIso(x.updatedAt),
    };
  }));
  return out;
}

/** Usuarios de Firebase Auth con email (los anónimos de las tiendas y PCs no cuentan). */
async function listAuthUsersWithEmail() {
  const out = [];
  let pageToken;
  do {
    const page = await admin.auth().listUsers(1000, pageToken);
    page.users.forEach((u) => {
      if (!u.email || u.disabled) return;
      out.push({
        uid: u.uid,
        email: u.email.toLowerCase(),
        name: u.displayName || null,
        photoUrl: u.photoURL || null,
        createdAt: u.metadata.creationTime ? new Date(u.metadata.creationTime).toISOString() : null,
        lastSignInAt: u.metadata.lastSignInTime ? new Date(u.metadata.lastSignInTime).toISOString() : null,
      });
    });
    pageToken = page.pageToken;
  } while (pageToken && out.length < 20000);
  return out;
}

// ─── Estado del sistema y costos (admin) ───
// Lo que se carga a mano (costos del mes, vencimientos) vive en ventra_config/admin.
const ADMIN_CONFIG = () => db.collection("ventra_config").doc("admin");
const NEON_FREE_BYTES = 512 * 1024 * 1024;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("tiempo agotado")), ms))]);

async function systemHealth(config) {
  const check = async (fn) => {
    const t = Date.now();
    try { return { ok: true, ms: Date.now() - t, ...(await withTimeout(fn(), 8000)) }; } catch (err) { return { ok: false, error: err.message }; }
  };
  const [neon, cloudHost, backupInfo, firestore] = await Promise.all([
    check(async () => {
      const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
      const [{ bytes }] = await cloudSync.run(sql, `SELECT pg_database_size(current_database())::bigint AS bytes`, []);
      return { bytes: Number(bytes), limitBytes: Number(config.neonLimitMB) > 0 ? Number(config.neonLimitMB) * 1048576 : NEON_FREE_BYTES };
    }),
    check(async () => {
      const map = (d) => ({ openBoxes: d.cajas, maxBoxes: d.maxCajas || null, memory: d.memoria || null, disk: d.disco || null, refused: d.rechazadas || 0, evicted: d.apagadasPorMemoria || 0, since: d.desde || null });
      // Con varias máquinas, cada una manda su pulso (cloud-route.js); la dirección pública cae en cualquiera
      const machines = await require("./cloud-route").machines(db).catch(() => []);
      let pub = null, webError = null;
      try {
        const r = await fetch(`${CLOUD_APP_URL}/_ventra/health`);
        if (!r.ok) throw new Error(`respondió ${r.status}`);
        pub = await r.json();
      } catch (err) {
        if (!machines.length) throw err;
        webError = err.message;
      }
      if (!machines.length) return map(pub);
      return {
        ...(pub ? map(pub) : {}), webError,
        machines: machines.map((m) => ({ id: m.id, region: m.region, alive: m.alive, draining: m.draining, homes: m.homes, lastBeat: m.lastBeat, ...(m.health ? map(m.health) : {}) })),
      };
    }),
    check(async () => {
      // Sin "fields": con ese filtro la librería de Storage devuelve los archivos sin metadata
      // ("Cannot read properties of undefined (reading 'updated')" en el admin, 12/11/2026)
      const [files] = await admin.storage().bucket().getFiles({ prefix: backup.PREFIX, autoPaginate: false, maxResults: 100 });
      const last = files.filter((f) => /.ndjson.gz$/.test(f.name)).sort((a, b) => a.name.localeCompare(b.name)).pop();
      if (!last) throw new Error("no hay copias");
      const md = last.metadata || (await last.getMetadata())[0] || {};
      const at = md.updated || md.timeCreated;
      if (!at) throw new Error("no se pudo leer la fecha de la última copia");
      const ageH = (Date.now() - Date.parse(at)) / 3600000;
      if (ageH > 36) throw new Error(`la última es de hace ${Math.round(ageH / 24)} días`);
      return { file: last.name.slice(backup.PREFIX.length), bytes: Number(md.size || 0), at, count: files.length };
    }),
    check(async () => { await db.collection("ventra_config").limit(1).get(); return {}; }),
  ]);
  return { neon, cloudHost, backup: backupInfo, firestore };
}

function adminRenewals(config) {
  return Object.entries(config.renewals || {}).map(([key, r]) => ({
    key, label: r.label || key, date: r.date || null,
    daysLeft: r.date ? Math.ceil((Date.parse(r.date) - Date.now()) / DAY) : null,
  })).sort((a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
}

// Cuánto ocupa cada comercio en Neon y en fotos. Medirlo recorre toda la base y todas las fotos
// (segundos, y crece con cada cliente), así que se calcula de noche en ventraSyncMaintenance
// y el panel lee lo guardado. Solo se recalcula al abrir el panel si no hay medición reciente.
const ADMIN_SIZES = () => db.collection("ventra_config").doc("adminSizes");
const ADMIN_SIZES_MAX_AGE = 26 * 3600 * 1000;
// Actividad de ventas y uso de funciones de cada comercio, medida de noche (admin-insights.js)
const ADMIN_INSIGHTS = () => db.collection("ventra_config").doc("adminInsights");
const insights = require("./admin-insights");
// Aviso a todas las cajas (lo lee la caja: ventra_desktop es de lectura pública)
const BROADCAST = () => db.collection("ventra_desktop").doc("broadcast");
const CLIENT_ERRORS = "ventra_client_errors";

async function adminSizes({ force = false } = {}) {
  const snap = await ADMIN_SIZES().get().catch(() => null);
  const saved = snap && snap.exists ? snap.data() : {};
  const fresh = saved.at && saved.at.toMillis && Date.now() - saved.at.toMillis() < ADMIN_SIZES_MAX_AGE;
  if (fresh && !force) return { cloud: saved.cloud || {}, storage: saved.storage || {}, at: tsToIso(saved.at) };
  const [summary, storage] = await Promise.all([
    cloudSync.adminSummary(String(NEON_DATABASE_URL.value() || "").trim()).catch((err) => { logger.warn("Ventra admin: sin tamaños en la nube", err.message); return null; }),
    usage.storageBytesByTenant().catch((err) => { logger.warn("Ventra admin: sin tamaño de fotos", err.message); return null; }),
  ]);
  const cloud = summary ? Object.fromEntries(Object.entries(summary).map(([uid, c]) => [uid, { rows: c.rows, bytes: c.bytes }])) : null;
  // Si una parte falló se conserva la última medición buena de esa parte, y no se marca como al día
  const update = { ...(cloud ? { cloud } : {}), ...(storage ? { storage } : {}) };
  if (cloud && storage) update.at = admin.firestore.FieldValue.serverTimestamp();
  if (Object.keys(update).length) await ADMIN_SIZES().set(update, { merge: true });
  // Actividad de ventas y funciones usadas por comercio (admin-insights.js): misma pasada nocturna
  if (force) {
    try {
      const m = await insights.measure(cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim()), cloudSync.run);
      await ADMIN_INSIGHTS().set({ ...m, at: admin.firestore.FieldValue.serverTimestamp() });
    } catch (err) {
      logger.warn("Ventra admin: sin medición de actividad", err.message);
    }
  }
  return { cloud: cloud || saved.cloud || {}, storage: storage || saved.storage || {}, at: cloud && storage ? new Date().toISOString() : tsToIso(saved.at) };
}

// Costos para el panel: los de cada mes con su origen (automático, a mano o fijo recurrente).
// `months` trae el mes actual, el anterior y los que tienen algo cargado, para el modal.
function adminCostsView(config, month) {
  const keys = new Set([month, usage.prevMonthKey(month), ...Object.keys(config.costs || {}), ...Object.keys(config.autoCosts || {})]);
  const months = {};
  [...keys].filter((k) => /^\d{4}-\d{2}$/.test(k)).sort().slice(-13).forEach((m) => { months[m] = usage.monthCosts(config, m); });
  const current = months[month] || usage.monthCosts(config, month);
  return {
    month, entered: (config.costs && config.costs[month]) || {}, all: config.costs || {}, months, effective: current,
    recurring: config.recurring || {}, billingTable: config.billingTable || null,
    renewals: config.renewals || {}, neonLimitMB: config.neonLimitMB || null,
    // saved: lo cargado a mano (vacío = automático o por defecto), para llenar el formulario
    wa: { ...current.wa, saved: config.wa || {} },
  };
}

/** Cuentas, PCs y pagos: lo que el panel necesita para mostrarse (solo Firestore, rápido). */
async function adminAccountsData() {
  const [accountsSnap, devicesSnap, paymentsSnap] = await Promise.all([
    db.collection("ventra_accounts").get(),
    db.collection("ventra_devices").get(),
    db.collectionGroup("payments").get(),
  ]);
  const devicesByUid = {};
  devicesSnap.forEach((d) => {
    const data = d.data();
    (devicesByUid[data.uid] = devicesByUid[data.uid] || []).push({
      deviceId: d.id,
      name: data.name || "PC",
      kind: data.kind || "pc",
      linkedAt: tsToIso(data.linkedAt),
      lastSeenAt: tsToIso(data.lastSeenAt),
      appVersion: data.appVersion || null,
    });
  });
  return { accountsSnap, devicesSnap, paymentsSnap, devicesByUid };
}

// El panel se arma en dos pedidos para que abra enseguida:
//  1. buildAdminOverview: cuentas, cobros, tiendas, facturación y vencimientos (Firestore).
//  2. buildAdminStats (?part=stats): lo que depende de Neon, fly.io y Storage — estado de los
//     servicios, uso y costo por cliente, y los registrados sin plan. La página lo suma al llegar.
async function buildAdminOverview() {
  const now = Date.now();
  const month = usage.monthKey();
  const [configSnap, { accountsSnap, devicesSnap, paymentsSnap, devicesByUid }, storeByUid] = await Promise.all([
    ADMIN_CONFIG().get(),
    adminAccountsData(),
    adminStoresByOwner().catch((err) => {
      logger.warn("Ventra admin: sin tiendas online", err.message);
      return {};
    }),
  ]);
  const config = configSnap.exists ? configSnap.data() : {};
  // Grupos de comercios: la que paga muestra el precio del grupo y las demás, $0 (lo cubre ella)
  const groups = {};
  try { (await db.collection(storeGroups.GROUPS).get()).forEach((g) => { groups[g.id] = { id: g.id, ...g.data() }; }); } catch (err) { logger.warn("Ventra admin: sin grupos", err.message); }

  // Acceso gratis permanente (free-access.js): sus pagos (si los hay) no suman en lo cobrado
  const freeUids = new Set(accountsSnap.docs.filter((d) => freeAccess.isFree(d.data())).map((d) => d.id));
  const paymentsByUid = {};
  const monthly = {};
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  let totalRevenue = 0, monthRevenue = 0;
  paymentsSnap.forEach((p) => {
    const uid = p.ref.parent.parent && p.ref.parent.parent.id;
    if (!uid) return;
    const data = p.data();
    const amount = Number(data.amount) || 0;
    const paidAt = data.paidAt ? data.paidAt.toDate() : null;
    (paymentsByUid[uid] = paymentsByUid[uid] || []).push({ id: p.id, amount, paidAt: paidAt ? paidAt.toISOString() : null, method: data.manual ? (data.method || "manual") : "mercadopago", months: data.months || 1 });
    if (freeUids.has(uid)) return;
    totalRevenue += amount;
    if (paidAt) {
      const key = paidAt.toISOString().slice(0, 7);
      monthly[key] = (monthly[key] || 0) + amount;
      if (paidAt >= monthStart) monthRevenue += amount;
    }
  });

  let mrr = 0;
  const byPlan = {};
  const byState = { ACTIVE: 0, GRACE: 0, READ_ONLY: 0, UNPAID: 0, FREE: 0 };
  // Las pruebas sin tarjeta borradas a los 60 días (trial-purge.js) no se listan: solo se cuentan
  const purgedCount = accountsSnap.docs.filter((d) => d.get("status") === "purged").length;
  const accounts = accountsSnap.docs.filter((d) => d.get("status") !== "purged").map((doc) => {
    const a = doc.data();
    const paidUntil = a.paidUntil ? a.paidUntil.toDate() : null;
    const { state, daysLeft } = accountState(paidUntil, now, graceDaysFor(a));
    const payments = (paymentsByUid[doc.id] || []).sort((x, y) => String(y.paidAt).localeCompare(String(x.paidAt)));
    const planInfo = VENTRA_PLANS[a.plan];
    const free = freeAccess.view(a, tsToIso);
    const inTrial = !free && !!a.trialEndsAt && !payments.length && state === "ACTIVE";
    const renewing = !free && a.status === "active" && !inTrial && (state === "ACTIVE" || state === "GRACE");
    const group = a.groupId && groups[a.groupId] && (groups[a.groupId].members || []).includes(doc.id) ? groups[a.groupId] : null;
    const amount = group && group.payerUid !== doc.id ? 0 : storeGroups.subscriptionAmount(planInfo ? planInfo.amount : null, group, doc.id);
    if (renewing && amount) mrr += amount;
    // Las gratis se cuentan aparte: ni activas que pagan ni morosas
    const stateKey = free ? "FREE" : state;
    byState[stateKey] = (byState[stateKey] || 0) + 1;
    if (a.plan) byPlan[a.plan] = (byPlan[a.plan] || 0) + 1;
    return {
      uid: doc.id,
      email: a.email || null,
      plan: a.plan || null,
      planName: a.planName || (planInfo && planInfo.name) || a.plan || null,
      planAmount: free ? 0 : amount,
      free,
      group: group ? {
        id: group.id, name: group.name || "Mis comercios", payerUid: group.payerUid, price: group.price || null, switchFrom: group.switchFrom || "payer",
        role: group.payerUid === doc.id ? "payer" : "member",
        stores: (group.members || []).map((m) => ({ uid: m, name: (group.labels || {})[m] || "Comercio", hasPin: !!(group.pins && group.pins[m]) })),
      } : null,
      mpStatus: a.status || null,
      paidUntil: paidUntil ? paidUntil.toISOString() : null,
      trial: inTrial,
      // Terminó la prueba (con o sin tarjeta) y nunca pagó: va aparte de los clientes
      triedNoPay: !free && !!a.trialEndsAt && !payments.length && state !== "ACTIVE" && state !== "GRACE",
      noCard: !!a.trialNoCardAt,
      state,
      daysLeft,
      // Vencida: por qué (tarjeta rechazada, canceló, transferencia…) — month-payment.js
      overdue: !free && (state === "GRACE" || state === "READ_ONLY") ? monthPayment.overdueReason(a, now) : null,
      totalPaid: free ? 0 : payments.reduce((s, p) => s + p.amount, 0),
      monthPaid: free ? 0 : payments.filter((p) => p.paidAt && p.paidAt.slice(0, 7) === month).reduce((s, p) => s + p.amount, 0),
      payments: payments.slice(0, 24),
      devices: devicesByUid[doc.id] || [],
      store: storeByUid[doc.id] || null,
      createdAt: tsToIso(a.createdAt) || tsToIso(a.updatedAt),
      notes: a.adminNotes || "",
      // Seguimiento que te anotás para un día ("llamarlo el jueves"): aparece en Para atender y te avisa
      followUp: a.adminFollowUp && a.adminFollowUp.date ? { date: a.adminFollowUp.date, text: a.adminFollowUp.text || "" } : null,
      trialUsed: !!a.trialUsed,
      rubro: a.signupRubro || null,
      source: a.signupUtm ? (a.signupUtm.source || a.signupUtm.utm_source || null) : null,
    };
  });
  const staleDevices = accounts.filter((a) => a.state === "ACTIVE").reduce((n, a) => n + a.devices.filter((d) => d.kind !== "cloud" && d.lastSeenAt && now - Date.parse(d.lastSeenAt) > 3 * DAY).length, 0);

  // Facturación: comercios que delegaron en ARCA y esperan que Ventra acepte la delegación
  let fiscal = null;
  try {
    const cuits = db.collection("ventra_fiscal_cuits");
    const emailOf = new Map(accounts.map((a) => [a.uid, a.email]));
    const [snap, all, toApprove] = await Promise.all([
      cuits.where("delegationPendingSince", "!=", null).get(),
      cuits.count().get(),
      // CUIT que una cuenta quiere usar en producción: hay que confirmar que es del titular
      cuits.where("approved", "==", false).get(),
    ]);
    fiscal = {
      cuits: all.data().count,
      pending: snap.docs.map((d) => ({
        cuit: d.id,
        uid: d.data().uid,
        email: emailOf.get(d.data().uid) || null,
        since: d.data().delegationPendingSince && d.data().delegationPendingSince.toDate ? d.data().delegationPendingSince.toDate().toISOString() : null,
      })),
      approvals: toApprove.docs.map((d) => ({
        cuit: d.id,
        uid: d.data().uid,
        email: emailOf.get(d.data().uid) || null,
        since: tsToIso(d.data().approvalRequestedAt || d.data().boundAt),
      })),
    };
  } catch (err) {
    logger.warn("Ventra admin: no se pudo leer la facturación", err.message);
  }

  // Cobrado, altas pagas y bajas de cada mes (admin-insights.js)
  const revenueMonths = insights.revenueMonths({ accounts: accounts.filter((a) => !a.free), graceDays: GRACE_DAYS, months: 12, now });
  const latest = await db.collection("ventra_desktop").doc("latest_version").get().catch(() => null);
  const broadcast = await BROADCAST().get().catch(() => null);

  const stateOrder = { GRACE: 0, READ_ONLY: 1, UNPAID: 2, ACTIVE: 3 };
  accounts.sort((x, y) => (stateOrder[x.state] - stateOrder[y.state]) || String(x.email).localeCompare(String(y.email)));

  return {
    generatedAt: new Date(now).toISOString(),
    graceDays: GRACE_DAYS,
    plans: Object.fromEntries(Object.entries(VENTRA_PLANS).map(([k, v]) => [k, { name: v.name, amount: v.amount, legacy: !!v.legacy }])),
    metrics: {
      mrr, totalRevenue, monthRevenue,
      accounts: accounts.length, purged: purgedCount,
      devices: devicesSnap.size,
      byState, byPlan,
      monthly: Object.entries(monthly).sort(([a], [b]) => a.localeCompare(b)).slice(-12).map(([month, amount]) => ({ month, amount })),
      revenueMonths,
    },
    latestVersion: latest && latest.exists ? latest.data().version || null : null,
    broadcast: broadcast && broadcast.exists && broadcast.data().text ? { ...broadcast.data(), updatedAt: tsToIso(broadcast.data().updatedAt) } : null,
    accounts,
    system: { staleDevices, fiscal, renewals: adminRenewals(config) },
    costs: adminCostsView(config, month),
  };
}

async function buildAdminStats() {
  const now = Date.now();
  const month = usage.monthKey();
  await usage.flush(true);
  const configSnap = await ADMIN_CONFIG().get();
  const config = configSnap.exists ? configSnap.data() : {};
  const soft = (p, what, empty = {}) => p.catch((err) => { logger.warn(`Ventra admin: sin ${what}`, err.message); return empty; });
  const [system, usageByUid, sizes, syncTimes, { accountsSnap, devicesByUid }, storeByUid, authUsers, waQuota] = await Promise.all([
    soft(systemHealth(config), "estado del sistema"),
    soft(usage.monthUsage(month), "uso del mes"),
    soft(adminSizes(), "tamaños", { cloud: {}, storage: {}, at: null }),
    // Solo la última sincronización de cada comercio: es una tabla chica, se lee al momento
    soft(cloudSync.syncTimes(String(NEON_DATABASE_URL.value() || "").trim()), "últimas sincronizaciones"),
    adminAccountsData(),
    soft(adminStoresByOwner(), "tiendas online"),
    soft(listAuthUsersWithEmail(), "lista de usuarios", []),
    // Cupo de recordatorios por WhatsApp de cada cuenta (un documento por cuenta que los usó)
    soft(db.collection("ventra_wa_quota").get().then((snap) => Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]))), "cupos de WhatsApp"),
  ]);

  const accounts = accountsSnap.docs.map((doc) => {
    const a = doc.data();
    const { state } = accountState(a.paidUntil ? a.paidUntil.toDate() : null, now, graceDaysFor(a));
    const size = sizes.cloud[doc.id], times = syncTimes[doc.id];
    return {
      uid: doc.id,
      state,
      devices: devicesByUid[doc.id] || [],
      cloud: size || times ? { rows: size ? size.rows : 0, bytes: size ? size.bytes : 0, ...(times || {}) } : null,
      storageBytes: sizes.storage[doc.id] || 0,
    };
  });

  // Costo estimado de cada cliente este mes (según su uso) contra lo que paga.
  // Los costos de los servicios se cargan solos de noche (ventraAutoCosts) y los recordatorios
  // por WhatsApp se cuentan por comercio: lo cargado a mano solo corrige.
  const mc = usage.monthCosts(config, month);
  const wa = mc.wa;
  const alloc = usage.allocate(mc.numbers, accounts.map((a) => ({
    uid: a.uid,
    active: a.state === "ACTIVE" || a.state === "GRACE",
    cloudBytes: a.cloud ? a.cloud.bytes : 0,
    storageBytes: a.storageBytes,
    hasCloudBox: a.devices.some((d) => d.kind === "cloud"),
    usage: usageByUid[a.uid] || {},
    waMessages: usage.waMessages(usageByUid[a.uid], waQuota[a.uid], month),
  })), wa);
  const byUid = {};
  let waTotal = 0, waCount = 0;
  accounts.forEach((a) => {
    byUid[a.uid] = { cloud: a.cloud, usage: { ...(usageByUid[a.uid] || {}), storageBytes: a.storageBytes }, cost: alloc[a.uid] };
    waTotal += alloc[a.uid].whatsapp;
    waCount += alloc[a.uid].waMessages;
  });

  // Registrados (entraron con Google) que todavía no tienen cuenta: no eligieron plan
  const withAccount = new Set(accountsSnap.docs.map((d) => d.id));
  const registered = authUsers
    .filter((u) => !withAccount.has(u.uid))
    .map((u) => ({ ...u, store: storeByUid[u.uid] || null, devices: (devicesByUid[u.uid] || []).length }))
    .sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));

  let insightsView = null;
  try {
    insightsView = await adminInsightsView({ now, month, accountsSnap, devicesByUid, storeByUid, authUsers, syncTimes, registered });
  } catch (err) {
    logger.warn("Ventra admin: sin salud de clientes", err.message);
  }

  return { generatedAt: new Date(now).toISOString(), sizesAt: sizes.at, system, byUid, registered, insights: insightsView ? { ...insightsView, rows: undefined } : null, wa: { ...wa, messages: waCount, cost: waTotal, meta: mc.waMeta } };
}

/** Gasto de IA del mes por cuenta (ventra_ai_usage/{mes}_{uid}.costUsd, ver ai.js). */
async function aiUsdByUid(month) {
  const snap = await db.collection("ventra_ai_usage").where("month", "==", month).get();
  const out = {};
  snap.forEach((d) => { const x = d.data(); if (x.uid) out[x.uid] = Number(x.costUsd) || 0; });
  return out;
}

/**
 * Salud de cada cliente, funciones que usa, embudo y errores de las cajas (admin-insights.js).
 * Lo comparten el panel (buildAdminStats) y los avisos (ventraAdminWatch).
 */
async function adminInsightsView({ now, month, accountsSnap, devicesByUid, storeByUid, authUsers, syncTimes }) {
  const months = insights.lastMonths(6, now);
  const [measured, aiUsd, siteSnaps, errSnap] = await Promise.all([
    ADMIN_INSIGHTS().get().then((d) => (d.exists ? d.data() : {})).catch(() => ({})),
    aiUsdByUid(month).catch(() => ({})),
    Promise.all(months.map((m) => db.collection("ventra_site_stats").doc(m).get().catch(() => null))),
    db.collection(CLIENT_ERRORS).orderBy("lastAt", "desc").limit(200).get().catch(() => ({ docs: [] })),
  ]);
  const signIn = Object.fromEntries((authUsers || []).map((u) => [u.uid, u.lastSignInAt || null]));
  const activity = measured.activity || {}, tables = measured.tables || {};
  const byUid = {}, raw = [];
  accountsSnap.docs.forEach((doc) => {
    const a = doc.data();
    const paidUntil = a.paidUntil ? a.paidUntil.toDate() : null;
    const { state, daysLeft } = accountState(paidUntil, now, graceDaysFor(a));
    const trialEnd = a.trialEndsAt && a.trialEndsAt.toMillis ? a.trialEndsAt.toMillis() : null;
    const acc = {
      uid: doc.id, email: a.email || null, plan: a.plan || null, planName: a.planName || null,
      planAmount: VENTRA_PLANS[a.plan] ? VENTRA_PLANS[a.plan].amount : null, state, daysLeft,
      trial: !!trialEnd && trialEnd > now && state === "ACTIVE", mpStatus: a.status || null, free: freeAccess.isFree(a),
      paidUntil: paidUntil ? paidUntil.toISOString() : null, createdAt: tsToIso(a.createdAt) || tsToIso(a.updatedAt),
      devices: devicesByUid[doc.id] || [],
    };
    const feats = insights.features(tables[doc.id], { store: storeByUid[doc.id], aiThisMonth: aiUsd[doc.id] ? 1 : 0 });
    const ctx = { activity: activity[doc.id] || null, sync: (syncTimes || {})[doc.id] || null, feats, lastSignInAt: signIn[doc.id] !== undefined ? signIn[doc.id] : undefined, now };
    const h = insights.health(acc, ctx);
    byUid[doc.id] = { health: h, features: feats, activity: ctx.activity, aiUsd: aiUsd[doc.id] || 0 };
    raw.push({ a: acc, h, activity: ctx.activity, sync: ctx.sync, aiUsd: aiUsd[doc.id] || 0, followUp: a.adminFollowUp || null, payments: 0 });
  });
  const site = {};
  siteSnaps.forEach((d, i) => { if (d && d.exists) site[months[i]] = d.data(); });
  const funnelAccounts = accountsSnap.docs.filter((d) => !freeAccess.isFree(d.data())).map((d) => ({ createdAt: tsToIso(d.data().createdAt), trialUsed: !!d.data().trialUsed, payments: 0, uid: d.id }));
  // Pagos por cuenta (cuántos): primer y segundo pago del embudo
  const paySnap = await db.collectionGroup("payments").get().catch(() => ({ docs: [] }));
  const payCount = {};
  paySnap.docs.forEach((p) => { const uid = p.ref.parent.parent && p.ref.parent.parent.id; if (uid && Number(p.data().amount) > 0) payCount[uid] = (payCount[uid] || 0) + 1; });
  funnelAccounts.forEach((a) => { a.payments = payCount[a.uid] || 0; });
  const admins = new Set(ADMIN_EMAILS);
  const errors = errSnap.docs.map((d) => ({ id: d.id, ...d.data(), firstAt: tsToIso(d.data().firstAt), lastAt: tsToIso(d.data().lastAt), resolvedAt: tsToIso(d.data().resolvedAt) }));
  return {
    measuredAt: tsToIso(measured.at),
    byUid,
    rows: raw,
    funnel: insights.funnel({ site, authUsers: (authUsers || []).filter((u) => !admins.has(u.email)), accounts: funnelAccounts, months: 6, now }),
    errors,
  };
}

// Clave de Claude (la usan ventraAi, ventraChat, el admin y la revisión semanal): declarada antes del admin
const VENTRA_ANTHROPIC_KEY = defineSecret("VENTRA_ANTHROPIC_KEY");
// Mails (Resend): la usan los avisos del admin, los recordatorios de la agenda y los mails de cuenta
// VENTRA_RESEND_KEY se define arriba, con las demás claves
exports.ventraAdmin = onRequest(
  // El resumen recorre todas las cuentas, pagos y fotos: con 256 MiB se quedaba sin memoria
  { cors: VENTRA_ORIGINS, secrets: [NEON_DATABASE_URL, VENTRA_ANTHROPIC_KEY, VENTRA_RESEND_KEY, VENTRA_MP_ACCESS_TOKEN], memory: "1GiB", timeoutSeconds: 300 },
  async (req, res) => {
    const user = await verifyUser(req);
    if (!isAdmin(user)) return res.status(403).json({ error: "Sin acceso" });

    if (req.method === "GET") {
      try {
        return res.status(200).json(await (req.query.part === "stats" ? buildAdminStats() : buildAdminOverview()));
      } catch (err) {
        logger.error("Ventra admin: error armando el resumen", err);
        return res.status(500).json({ error: "No se pudo cargar el panel" });
      }
    }
    if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

    const { action, uid, days, date, deviceId, notes, plan, amount, months, email, method } = req.body || {};
    const log = (details) => db.collection("ventra_admin_log").add({
      admin: user.email, action, ...details, at: admin.firestore.FieldValue.serverTimestamp(),
    });

    try {
      // Uso del WhatsApp del dueño: teléfonos vinculados, mensajes del mes y lo que no supo contestar
      if (action === "waBot") return res.status(200).json(await require("./wa-owner-stats").report(db));
      // Bot de turnos por WhatsApp: comercios, precio del extra y cuentas del mes (bot-billing.js)
      if (action === "botBilling" || action === "botPrice") {
        const bb = require("./bot-billing");
        if (action === "botPrice") { const p = await bb.setPrice(db, req.body.price); await log({ price: p }); }
        const fx = await require("./usage").fetchDollar().catch(() => null);
        return res.status(200).json(await bb.report(db, { dollar: (fx && fx.tarjeta) || 2150 }));
      }
      // Revisión de lo que la IA no supo responder: propuestas para aprobar y lo ya aprobado (ai-review.js)
      if (action === "aiReview") return res.status(200).json(await require("./ai-review").list(db));
      if (action === "aiReviewDecide") return res.status(200).json(await require("./ai-review").decide(db, { id: String(req.body.id || ""), decision: String(req.body.decision || ""), texto: req.body.texto, by: user.email }));
      if (action === "aiReviewRun") return res.status(200).json(await runAiReview());
      // Boletas: avisos "Leyó mal" de los comercios y seguimiento del lector (invoice-admin.js)
      if (action === "boletas") return res.status(200).json(await require("./invoice-admin").report(db, { days: Math.min(180, Math.max(7, Number(days) || 30)) }));
      if (action === "boletasSeen") return res.status(200).json(await require("./invoice-admin").markSeen(db, req.body.id));
      // Lecciones de proveedores a prueba (lesson-trials.js): probarlas ahora, con tope de gasto
      if (action === "lessonsTrial") return res.status(200).json(await runLessonTrials({ budgetUsd: 0.6 }));
      // Mails automáticos (bienvenida, recordatorios y avisos de gracia): última pasada y envíos
      if (action === "emailBot") return res.status(200).json(await require("./signup-emails").report(db));
      // Un mail del registro, completo (asunto y HTML), para verlo tal cual le llegó
      if (action === "emailView") return res.status(200).json(await require("./signup-emails").viewEmail(db, admin, req.body.logId));

      // Aviso a todas las cajas (o a un plan, rubro o versión): lo muestran arriba hasta que lo cierren
      if (action === "setBroadcast") {
        const b = req.body || {};
        const text = String(b.text || "").trim().slice(0, 280);
        if (text.length < 3) return res.status(400).json({ error: "Escribí el aviso" });
        const list = (v, ok) => (Array.isArray(v) ? v.map(String).filter((x) => ok.test(x)).slice(0, 20) : []);
        const until = b.until && !isNaN(Date.parse(b.until)) ? new Date(b.until).toISOString() : null;
        const maxVersion = /^\d+\.\d+\.\d+$/.test(String(b.maxVersion || "")) ? String(b.maxVersion) : null;
        const link = /^https:\/\/[\w.-]+(\/[^\s]*)?$/.test(String(b.link || "")) ? String(b.link).slice(0, 200) : null;
        const doc = {
          id: `b${Date.now()}`, text, level: ["info", "warn", "bad"].includes(b.level) ? b.level : "info",
          plans: list(b.plans, /^[a-z_]{2,20}$/), rubros: list(b.rubros, /^[A-Z_]{2,30}$/), maxVersion, until, link,
          by: user.email, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        await BROADCAST().set(doc);
        await log({ text, plans: doc.plans, rubros: doc.rubros, maxVersion, until });
        return res.status(200).json({ ok: true, id: doc.id });
      }
      if (action === "clearBroadcast") {
        await BROADCAST().set({ text: "", id: null, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        await log({});
        return res.status(200).json({ ok: true });
      }
      // Errores de las cajas: marcar como arreglado (si vuelve a pasar, se reabre solo)
      if (action === "errorResolve") {
        const id = String((req.body && req.body.id) || "");
        if (!/^[a-f0-9]{16,64}$/.test(id)) return res.status(400).json({ error: "Error inválido" });
        const resolved = req.body.resolved !== false;
        await db.collection(CLIENT_ERRORS).doc(id).set({ resolved, resolvedAt: resolved ? admin.firestore.FieldValue.serverTimestamp() : null }, { merge: true });
        return res.status(200).json({ ok: true });
      }
      // Probar los avisos del admin (push + mail) o mandar el resumen del lunes ahora
      if (action === "adminWatchRun") return res.status(200).json(await adminWatch({ dryRun: !!req.body.dryRun, weeklyNow: !!req.body.weekly }));

      // Entrar al sistema del cliente en app.ventra.store como su administrador.
      // Se entrega un pase de un solo uso que vence en 2 minutos; lo canjea el
      // anfitrión de cajas por medio de ventraCloudAccess.
      if (action === "supportAccess") {
        if (!uid) return res.status(400).json({ error: "Falta el cliente" });
        const account = await db.collection("ventra_accounts").doc(String(uid)).get();
        if (!account.exists) return res.status(404).json({ error: "Cliente inexistente" });
        const ticket = crypto.randomBytes(32).toString("hex");
        await db.collection("ventra_support_tickets").doc(sha256(ticket)).set({
          uid: String(uid),
          admin: user.email,
          // Solo mirar: el anfitrión de cajas no deja guardar nada (ver apps/cloud-host)
          readOnly: !!(req.body && req.body.readOnly),
          expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + 2 * 60 * 1000),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        await log({ uid: String(uid), readOnly: !!(req.body && req.body.readOnly) });
        return res.status(200).json({ url: `${CLOUD_APP_URL}/_ventra/support?t=${ticket}` });
      }

      // Tienda online armada por Ventra para el comercio (planes Tienda y Full). Nace a nombre
      // de su cuenta: cuando el comercio entra a la app, la sesión la encuentra por ownerUid.
      if (action === "createStore") {
        if (!uid) return res.status(400).json({ error: "Falta el cliente" });
        const acc = await db.collection("ventra_accounts").doc(String(uid)).get();
        if (!acc.exists) return res.status(404).json({ error: "Cliente inexistente" });
        if (acc.data().plan === "caja") return res.status(400).json({ error: "Su plan (Ventra Caja) no incluye tienda online" });
        const name = String((req.body && req.body.name) || "").trim().slice(0, 80);
        const slug = String((req.body && req.body.subdomain) || "").trim().toLowerCase();
        const wa = String((req.body && req.body.whatsapp) || "").replace(/\D/g, "").slice(0, 20);
        if (name.length < 2) return res.status(400).json({ error: "Poné el nombre de la tienda" });
        if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) return res.status(400).json({ error: "Dirección web inválida: solo minúsculas, números y guiones (3 a 40)" });
        const stores = db.collection("ventra_stores");
        const owned = await stores.where("ownerUid", "==", String(uid)).get();
        if (owned.docs.some((d) => d.data().subdomain)) return res.status(409).json({ error: "Ya tiene una tienda con dirección web" });
        const taken = await stores.where("subdomain", "==", slug).limit(1).get();
        if (!taken.empty || storeSlugs.RESERVED.has(slug)) return res.status(409).json({ error: `La dirección ventra.store/${slug} ya está en uso` });
        // Si empezó a armarla (sin dirección) se completa esa; si no, una nueva
        const ref = owned.docs[0] ? owned.docs[0].ref : stores.doc(`store_${crypto.randomUUID().replace(/-/g, "")}`);
        const base = owned.docs[0] ? {} : {
          rubro: "OTRO", primaryColor: "#0E6E52", secondaryColor: "#1e293b", logoUrl: "", bannerUrl: "", address: "", instagram: "",
          description: "", announcement: "",
          hours: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: d !== 0, from: "09:00", to: "20:00" })),
          pickupEnabled: true, deliveryEnabled: false, goDeliveryEnabled: false, deliveryCost: 0, freeDeliveryFrom: 0, deliveryZone: "",
          minOrder: 0, paymentMethods: ["Efectivo", "Transferencia"], transferAlias: "", showOutOfStock: true, isPublished: false,
          createdAt: admin.firestore.FieldValue.serverTimestamp(), createdByAdmin: user.email,
        };
        await ref.set({
          ...base,
          businessName: name, subdomain: slug, ...(wa ? { whatsappNumber: wa } : {}),
          ownerUid: String(uid), claimed: true, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        await log({ uid: String(uid), storeId: ref.id, subdomain: slug });
        return res.status(200).json({ ok: true, storeId: ref.id, url: storeSlugs.publicUrl(slug) });
      }

      if (action === "setStorePublished") {
        if (!uid) return res.status(400).json({ error: "Falta el cliente" });
        const storeId = String((req.body && req.body.storeId) || "");
        const ref = db.collection("ventra_stores").doc(storeId);
        const snap = storeId ? await ref.get() : null;
        if (!snap || !snap.exists || snap.data().ownerUid !== String(uid)) return res.status(404).json({ error: "Tienda inexistente" });
        if (!snap.data().subdomain) return res.status(400).json({ error: "La tienda no tiene dirección web" });
        const published = !!(req.body && req.body.published);
        await ref.update({ isPublished: published, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        await log({ uid: String(uid), storeId, published });
        return res.status(200).json({ ok: true });
      }

      // Correcciones a mano de los costos del mes (vacío = el automático o el fijo), costos
      // fijos que se repiten y vencimientos importantes
      if (action === "setCosts") {
        const b = req.body || {};
        const m = String(b.month || "");
        if (!/^\d{4}-\d{2}$/.test(m)) return res.status(400).json({ error: "Mes inválido" });
        const num = (v) => Math.max(0, Math.min(1e9, Number(v) || 0));
        const opt = (v) => (v === "" || v == null || !(Number(v) > 0) ? null : num(v));
        const costs = { neon: opt(b.neon), firebase: opt(b.firebase), fly: opt(b.fly), other: opt(b.other) };
        const renewals = {};
        for (const [k, r] of Object.entries(b.renewals || {}).slice(0, 20)) {
          if (!/^[a-z0-9_]{1,30}$/.test(k)) continue;
          const date = r && r.date && !isNaN(Date.parse(r.date)) ? String(r.date).slice(0, 10) : null;
          renewals[k] = { label: String((r && r.label) || k).slice(0, 60), date };
        }
        const update = { [`costs.${m}`]: costs, renewals, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
        if (b.neonLimitMB !== undefined) update.neonLimitMB = num(b.neonLimitMB) || null;
        // Lo que cuesta cada recordatorio por WhatsApp: vale para todos los meses
        if (b.wa && typeof b.wa === "object") {
          // Vacío o inválido: queda el valor por defecto (ver usage.WA_DEFAULTS). Impuestos puede ser 0
          const range = (v, min, max) => (v === "" || v == null || !(Number(v) >= min) ? null : Math.min(max, Number(v)));
          const wa = { priceUsd: range(b.wa.priceUsd, 0.001, 1), fx: range(b.wa.fx, 1, 1e6), taxPct: range(b.wa.taxPct, 0, 200) };
          update.wa = Object.fromEntries(Object.entries(wa).filter(([, v]) => v !== null));
        }
        const ref = ADMIN_CONFIG();
        const current = await ref.get();
        // Costos fijos: el monto vale desde este mes hasta que se cambie (los meses anteriores no se tocan)
        if (Array.isArray(b.recurring)) {
          const items = b.recurring.slice(0, 20).map((r) => ({
            key: String((r && r.key) || ""), label: String((r && r.label) || "").trim().slice(0, 60),
            service: r && r.service === "fly" ? "fly" : "other", currency: r && r.currency === "USD" ? "USD" : "ARS", amount: num(r && r.amount),
          })).filter((r) => /^[a-z0-9_]{1,30}$/.test(r.key) && r.label && r.amount > 0);
          update.recurring = usage.applyRecurring(current.exists ? current.data().recurring : {}, m, items);
        }
        // Tabla de la exportación de facturación, si no está en el proyecto de Ventra
        if (b.billingTable !== undefined) {
          const t = String(b.billingTable || "").trim();
          if (t && !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(t)) return res.status(400).json({ error: "La tabla de BigQuery va como proyecto.dataset.tabla" });
          update.billingTable = t || null;
        }
        if (!current.exists) await ref.set({});
        await ref.update(update);
        await log({ month: m, costs });
        return res.status(200).json({ ok: true });
      }

      // Facturación: confirmar que la CUIT es de esa cuenta (después de verificar al titular),
      // o liberarla si la pidió alguien que no es el dueño
      if (action === "approveCuit" || action === "releaseCuit") {
        const cuit = String((req.body && req.body.cuit) || "").replace(/\D/g, "");
        if (cuit.length !== 11) return res.status(400).json({ error: "CUIT inválida" });
        const ref = db.collection("ventra_fiscal_cuits").doc(cuit);
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ error: "Esa CUIT no está pedida por ninguna cuenta" });
        if (action === "approveCuit") {
          await ref.update({ approved: true, approvedBy: user.email, approvedAt: admin.firestore.FieldValue.serverTimestamp() });
        } else {
          await ref.delete();
        }
        await log({ uid: snap.data().uid, cuit });
        return res.status(200).json({ ok: true });
      }

      if (action === "unlinkDevice") {
        if (!deviceId) return res.status(400).json({ error: "Falta la PC" });
        const ref = db.collection("ventra_devices").doc(String(deviceId));
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ error: "La PC ya no está vinculada" });
        await ref.delete();
        await log({ uid: snap.data().uid, deviceId });
        return res.status(200).json({ ok: true });
      }

      // Cliente nuevo que pagó por fuera de la web: se crea por email. Si todavía no
      // entró nunca con Google, se le reserva la cuenta; al entrar con ese mismo
      // email Google queda asociado a ella y ya la ve activa.
      if (action === "createAccount") {
        const mail = String(email || "").trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return res.status(400).json({ error: "Email inválido" });
        if (!VENTRA_PLANS[plan] || VENTRA_PLANS[plan].legacy) return res.status(400).json({ error: "Elegí un plan" });
        const n = Number(days);
        if (!Number.isFinite(n) || n < 0 || n > 3650) return res.status(400).json({ error: "Cantidad de días inválida" });
        let authUser;
        try { authUser = await admin.auth().getUserByEmail(mail); } catch { authUser = await admin.auth().createUser({ email: mail, emailVerified: true }); }
        const ref = db.collection("ventra_accounts").doc(authUser.uid);
        if ((await ref.get()).exists) return res.status(409).json({ error: "Ese email ya tiene una cuenta: buscala en la lista" });
        await ref.set({
          email: mail,
          plan,
          planName: VENTRA_PLANS[plan].name,
          status: "manual",
          paidUntil: n > 0 ? admin.firestore.Timestamp.fromMillis(Date.now() + n * DAY) : null,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        await log({ uid: authUser.uid, email: mail, plan, days: n });
        return res.status(200).json({ ok: true, uid: authUser.uid });
      }

      // Grupos de comercios (store-groups.js): un dueño con varios comercios y un solo pago
      if (/^group[A-Z]/.test(String(action || ""))) {
        const b = req.body || {};
        try {
          if (action === "groupCreate") {
            const id = await storeGroups.createGroup(db, admin, { payerUid: String(uid || ""), name: b.name, price: b.price, label: b.label });
            await log({ uid, groupId: id, price: b.price || null });
            return res.status(200).json({ ok: true, groupId: id });
          }
          const gid = String(b.groupId || "");
          if (action === "groupAdd") {
            const r = await storeGroups.addMember(db, admin, { groupId: gid, who: b.who, label: b.label });
            await log({ groupId: gid, uid: r.uid });
            return res.status(200).json({ ok: true, ...r });
          }
          if (action === "groupRemove") {
            await storeGroups.removeMember(db, admin, { groupId: gid, uid: String(uid || "") });
            await log({ groupId: gid, uid });
            return res.status(200).json({ ok: true });
          }
          if (action === "groupUpdate") {
            const g = await storeGroups.updateGroup(db, admin, gid, { name: b.name, price: b.price, switchFrom: b.switchFrom, labels: b.labels, payerUid: b.payerUid }, { allowPrice: true });
            // Precio nuevo con una suscripción andando: Mercado Pago cobra el monto nuevo desde el próximo cobro
            let mp = null;
            if (b.price !== undefined && g.price) {
              const payer = (await db.collection("ventra_accounts").doc(g.payerUid).get()).data() || {};
              if (payer.mpPreapprovalId && payer.status === "active") {
                try {
                  await subscriptionPlans.updateAmount(String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim(), payer, g.price);
                  mp = "updated";
                } catch (e) {
                  logger.error("Ventra grupos: Mercado Pago no aceptó el precio nuevo", gid, e);
                  mp = "failed";
                }
              }
            }
            await log({ groupId: gid, price: b.price, switchFrom: b.switchFrom, payerUid: b.payerUid || null, mp });
            return res.status(200).json({ ok: true, mp });
          }
          if (action === "groupSetPin") {
            const on = await storeGroups.setPin(db, admin, gid, String(uid || ""), b.pin == null || b.pin === "" ? null : String(b.pin));
            await log({ groupId: gid, uid, pin: on ? "puesto" : "sacado" });
            return res.status(200).json({ ok: true });
          }
          return res.status(400).json({ error: "Acción desconocida" });
        } catch (e) {
          if (e.status) return res.status(e.status).json({ error: e.message });
          throw e;
        }
      }

      if (!uid) return res.status(400).json({ error: "Falta el cliente" });
      const ref = db.collection("ventra_accounts").doc(String(uid));
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ error: "Cliente inexistente" });
      const current = snap.data().paidUntil ? snap.data().paidUntil.toDate() : null;
      let paidUntil = null;

      if (action === "extend") {
        const n = Number(days);
        if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 3650) return res.status(400).json({ error: "Cantidad de días inválida" });
        // Si ya estaba vencido, los días se suman desde hoy
        const base = current && current.getTime() > Date.now() ? current : new Date();
        paidUntil = new Date(base.getTime() + n * DAY);
      } else if (action === "setPaidUntil") {
        const d = new Date(date);
        if (isNaN(d.getTime())) return res.status(400).json({ error: "Fecha inválida" });
        paidUntil = d;
      } else if (action === "readOnly") {
        paidUntil = new Date(Date.now() - (GRACE_DAYS + 1) * DAY);
      } else if (action === "setPlan") {
        if (!VENTRA_PLANS[plan] || (VENTRA_PLANS[plan].legacy && plan !== snap.data().plan)) return res.status(400).json({ error: "Plan inválido" });
        await ref.set({ plan, planName: VENTRA_PLANS[plan].name, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        await log({ uid, plan });
        return res.status(200).json({ ok: true });
      } else if (action === "manualPayment") {
        // Pago por fuera de Mercado Pago: mismas reglas de gracia y queda en los cobros
        const m = Number(months), amt = Number(amount);
        if (!Number.isInteger(m) || m < 1 || m > 36) return res.status(400).json({ error: "Meses inválidos (1 a 36)" });
        if (!Number.isFinite(amt) || amt < 0) return res.status(400).json({ error: "Monto inválido" });
        const paidAt = new Date();
        // Doble clic o reintento: el mismo pago recién anotado no suma otro mes
        const recent = await ref.collection("payments").where("paidAt", ">", admin.firestore.Timestamp.fromMillis(paidAt.getTime() - 2 * 60 * 1000)).get();
        if (recent.docs.some((d) => d.data().manual && d.data().amount === amt && d.data().months === m)) return res.status(409).json({ error: "Ese pago ya quedó registrado recién. Si es otro, esperá 2 minutos." });
        // ¿Mercado Pago ya le había cobrado y no se acreditó? Se acredita eso y no se suma otro mes
        const mpToken = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();
        const already = await creditPendingCharges(ref, snap.data(), mpToken);
        if (already.length) {
          const until = (await ref.get()).data().paidUntil;
          return res.status(409).json({ error: `Mercado Pago ya le había cobrado este mes y recién quedó acreditado (paga hasta ${new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }).format(until.toDate())}). Si además te pagó aparte, registralo de nuevo.` });
        }
        // Cobros de MP rechazados o en curso: si después entran, se devuelven (no cobra dos veces)
        const cover = await chargesToCoverFor(ref, snap.data().mpPreapprovalId, mpToken);
        let newUntil = null;
        // En una transacción: si justo entra un cobro, ninguno de los dos meses pisa al otro
        await db.runTransaction(async (tx) => {
          const acc = (await tx.get(ref)).data() || {};
          const current = acc.paidUntil ? acc.paidUntil.toDate() : null;
          newUntil = nextPaidUntil(current, paidAt, m, paymentGraceDaysFor(acc));
          tx.set(ref.collection("payments").doc(`manual-${paidAt.getTime()}`), {
            amount: amt,
            months: m,
            method: String(method || "manual").slice(0, 40),
            manual: true,
            paidAt: admin.firestore.Timestamp.fromDate(paidAt),
            previousPaidUntil: current ? admin.firestore.Timestamp.fromDate(current) : null,
            newPaidUntil: admin.firestore.Timestamp.fromDate(newUntil),
            registeredBy: user.email,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          // Ya pagó: sale de la prueba sin tarjeta (si no, al vencer se quedaba sin los días de gracia)
          const updates = { paidUntil: admin.firestore.Timestamp.fromDate(newUntil), trialNoCard: admin.firestore.FieldValue.delete(), lastPaymentIssue: admin.firestore.FieldValue.delete(), updatedAt: admin.firestore.FieldValue.serverTimestamp() };
          if (cover.length) updates.coveredCharges = admin.firestore.FieldValue.arrayUnion(...cover);
          if (VENTRA_PLANS[plan] && (!VENTRA_PLANS[plan].legacy || plan === snap.data().plan)) Object.assign(updates, { plan, planName: VENTRA_PLANS[plan].name });
          // Si nunca pasó por Mercado Pago, queda marcado como cliente manual
          if (!acc.mpPreapprovalId) updates.status = "manual";
          tx.set(ref, updates, { merge: true });
        });
        await log({ uid, amount: amt, months: m, to: newUntil.toISOString() });
        return res.status(200).json({ ok: true, paidUntil: newUntil.toISOString() });
      } else if (action === "followUp") {
        // Seguimiento: una fecha y qué hacer. Sin fecha se borra.
        const d = String((req.body && req.body.date) || "");
        if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return res.status(400).json({ error: "Fecha inválida" });
        await ref.set({ adminFollowUp: d ? { date: d, text: String((req.body && req.body.text) || "").slice(0, 300), by: user.email } : admin.firestore.FieldValue.delete() }, { merge: true });
        await log({ uid, date: d || null });
        return res.status(200).json({ ok: true });
      } else if (action === "freeAccess") {
        // Acceso gratis permanente (free-access.js): on=true la marca, on=false la desmarca
        const on = !!(req.body && req.body.on);
        const cur = snap.data();
        const fields = on
          ? freeAccess.markFields({ current: cur.paidUntil || null, by: user.email, note: req.body.note, T: admin.firestore.Timestamp, prev: freeAccess.isFree(cur) ? cur.freeAccess.prevPaidUntil || null : undefined })
          : freeAccess.unmarkFields(cur, admin.firestore.FieldValue.delete());
        await ref.set({ ...fields, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        await log({ uid, freeAccess: on, from: current ? current.toISOString() : null });
        return res.status(200).json({ ok: true });
      } else if (action === "notes") {
        await ref.set({ adminNotes: String(notes || "").slice(0, 2000) }, { merge: true });
        await log({ uid });
        return res.status(200).json({ ok: true });
      } else {
        return res.status(400).json({ error: "Acción desconocida" });
      }

      await ref.set({
        paidUntil: admin.firestore.Timestamp.fromDate(paidUntil),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      // Cortar a la cuenta que paga un grupo corta a todo el grupo (extender ya lo copia ventraGroupMirror,
      // que nunca le quita días a nadie)
      if (action === "readOnly" && snap.data().groupId) {
        const g = await storeGroups.groupOf(db, String(uid)).catch(() => null);
        if (g && g.payerUid === String(uid)) {
          await Promise.all(g.members.filter((m) => m !== g.payerUid).map((m) => db.collection("ventra_accounts").doc(m).set({ paidUntil: admin.firestore.Timestamp.fromDate(paidUntil), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true })));
        }
      }
      await log({ uid, from: current ? current.toISOString() : null, to: paidUntil.toISOString() });
      return res.status(200).json({ ok: true, paidUntil: paidUntil.toISOString() });
    } catch (err) {
      logger.error("Ventra admin: error en acción", action, err);
      return res.status(500).json({ error: "No se pudo aplicar el cambio" });
    }
  },
);

// El workflow de releases de GitHub lo llama al publicar una versión nueva,
// así cada POS abierto se entera al instante. Protegido con un secreto
// compartido (header x-release-secret) — el documento es de solo lectura
// para los clientes según firestore.rules.
exports.publishDesktopVersion = onRequest({ secrets: [RELEASE_PUSH_SECRET] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

  // trim(): al cargar el secreto desde Windows puede quedar un salto de línea al final
  const given = Buffer.from(String(req.get("x-release-secret") || "").trim());
  const expected = Buffer.from(String(RELEASE_PUSH_SECRET.value() || "").trim());
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(401).send("Unauthorized");
  }

  const version = String((req.body && req.body.version) || "").replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+([-.][\w.]+)?$/.test(version)) return res.status(400).send("Versión inválida");

  await db.collection("ventra_desktop").doc("latest_version").set({
    version,
    publishedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  res.status(200).json({ ok: true, version });
});


// ─── Avisos al celular del dueño (ver notify.js) ───
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const notify = require("./notify");

// ─── Cupones de la tienda online (ver coupons.js) ───
const coupons = require("./coupons");
const orderCheck = require("./order-check");
/** La tienda valida un cupón que escribió el cliente. */
exports.storeCouponCheck = onRequest({ cors: true, maxInstances: 10 }, (req, res) =>
  coupons.check(db, req, res).catch((err) => { logger.error("Cupón: error al validar", err); res.status(500).json({ error: "No se pudo validar el cupón" }); }));

/** Pedido online nuevo */
exports.ventraOrderPush = onDocumentCreated("ventra_stores/{storeId}/orders/{orderId}", async (event) => {
  const order = event.data && event.data.data();
  if (!order) return;
  const storeId = event.params.storeId;
  // Cupón: se valida de nuevo y se cuenta el uso (si no corresponde, el pedido queda marcado)
  if (order.coupon) await coupons.redeem(db, event.data.ref, storeId, order).catch((err) => logger.warn("Cupón: no se pudo validar", { storeId, err: err.message }));
  const store = await db.collection("ventra_stores").doc(storeId).get();
  // Precios: el pedido lo arma el navegador del cliente; si vino más barato que lo publicado, queda marcado
  const priceProblem = store.exists
    ? await orderCheck.priceProblem(store.ref, store.data(), order).catch((err) => { logger.warn("Pedido: no se pudieron revisar los precios", { storeId, err: err.message }); return null; })
    : null;
  if (priceProblem) await event.data.ref.update({ priceProblem }).catch((err) => logger.warn("Pedido: no se pudo marcar el precio", { storeId, err: err.message }));
  // Heladerías: "El cuarto perfecto", la combinación más pedida del último mes
  if (store.exists) await require("./top-combo").refresh(store.ref, store.data()).catch((err) => logger.warn("Tienda: no se pudo calcular lo más pedido", { storeId, err: err.message }));
  const uid = store.exists && store.data().ownerUid;
  if (!uid) return;
  const count = (order.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
  const how = order.delivery === "REPARTO" ? "reparto" : order.delivery === "DELIVERY" || order.delivery === "GODELIVERY" ? "envío" : "retiro";
  await notify.sendToAccount(db, uid, "orders", {
    title: `Nuevo pedido${order.orderCode ? " #" + order.orderCode : ""}: ${notify.money(order.total)}`,
    body: `${order.customerName || "Un cliente"} · ${count} ${count === 1 ? "producto" : "productos"} · ${how}${priceProblem ? " · revisá los precios" : ""}`,
    // Venta a comercios: se acepta en Pedidos (preventa), donde está "Por revisar"
    url: order.delivery === "REPARTO" ? "/#/preventa" : "/#/pedidos?pedido=" + encodeURIComponent(event.params.orderId), tag: "order-" + event.params.orderId,
  }, { storeId });
});

/**
 * Eventos que manda la PC del comercio (stock mínimo, cierre con diferencia, anulación,
 * factura rechazada). Se autentica con la vinculación del equipo.
 * Responde { ok, sent, reason }. En horario de silencio la nube lo guarda (reason 'deferred') y lo
 * manda al terminar; las PCs viejas reintentaban solo con 'quiet', que ya no se devuelve.
 */
exports.ventraNotify = onRequest({ cors: true, secrets: [NEON_DATABASE_URL] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret, event } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado" });
  // Control de anulaciones apagado para este comercio (PCs con versiones de antes del ajuste igual lo mandan)
  if (event && event.type === "suspiciousVoid") {
    const on = await dashboard.voidControlOn(cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim()), uid).catch(() => true);
    if (!on) return res.status(200).json({ ok: true, sent: 0, reason: "void_control_off" });
  }
  if (event && event.type === "lowStock" && event.data && Array.isArray(event.data.items)) {
    // Con varias cajas, cada una detecta lo suyo: el mismo producto no avisa dos veces en 24 h
    const ref = db.collection("ventra_push").doc(uid);
    const seen = ((await ref.get()).data() || {}).lowStockSeen || {};
    const now = Date.now();
    event.data.items = event.data.items.filter((i) => i && i.id && now - (Number(seen[i.id]) || 0) > 24 * 3600000).slice(0, 50);
    if (!event.data.items.length) return res.status(200).json({ ok: true, sent: 0, reason: "repeated" });
  }
  const msg = event && notify.messageFor(event);
  if (!msg) return res.status(400).json({ error: "Evento inválido" });
  try {
    const r = await notify.sendToAccount(db, uid, String(event.type), msg);
    if (event.type === "lowStock") {
      const patch = {};
      event.data.items.forEach((i) => { patch["lowStockSeen." + i.id] = Date.now(); });
      await db.collection("ventra_push").doc(uid).set({}, { merge: true });
      await db.collection("ventra_push").doc(uid).update(patch);
    }
    return res.status(200).json({ ok: true, ...r });
  } catch (err) {
    logger.error("Ventra aviso: error", err);
    return res.status(500).json({ error: "No se pudo enviar" });
  }
});

/**
 * Aviso de prueba desde la pantalla Notificaciones del celular: lo manda a todos los
 * celulares de la cuenta, sin mirar preferencias ni horario de silencio, y devuelve
 * cuántos llegaron a Firebase para poder diagnosticar.
 */
exports.ventraPushTest = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  let uid;
  try {
    uid = (await admin.auth().verifyIdToken(String((req.headers.authorization || "").replace(/^Bearer /, "")))).uid;
  } catch (err) {
    return res.status(401).json({ error: "Sesión inválida" });
  }
  try {
    const tokens = await db.collection("ventra_push").doc(uid).collection("tokens").get();
    if (tokens.empty) return res.status(200).json({ ok: true, devices: 0, sent: 0 });
    const r = await admin.messaging().sendEachForMulticast({
      tokens: tokens.docs.map((d) => d.data().token).filter(Boolean),
      data: { title: "Ventra · Aviso de prueba", body: "Si ves esto, las notificaciones funcionan en este celular.", url: "/#/inicio", tag: "push-test" },
      webpush: { headers: { Urgency: "high", TTL: "600" } },
    });
    const errors = r.responses.filter((x) => x.error).map((x) => x.error.code);
    logger.info(`Ventra aviso de prueba → ${uid}: ${r.successCount}/${tokens.size}`, { errors });
    return res.status(200).json({ ok: true, devices: tokens.size, sent: r.successCount, errors });
  } catch (err) {
    logger.error("Ventra aviso de prueba: error", err);
    return res.status(500).json({ error: "No se pudo enviar" });
  }
});

/** Pedido que nadie empezó a preparar en 15 minutos (se avisa una sola vez) */
exports.ventraOrderIdle = onSchedule({ schedule: "every 5 minutes", timeZone: notify.TZ }, async () => {
  const now = Date.now();
  const stores = await db.collection("ventra_stores").where("isPublished", "==", true).get();
  for (const store of stores.docs) {
    const uid = store.data().ownerUid;
    if (!uid || String(uid).startsWith("archived:")) continue;
    const recent = await store.ref.collection("orders")
      .where("createdAt", ">=", admin.firestore.Timestamp.fromMillis(now - 3 * 3600000)).get();
    const idle = recent.docs.filter((d) => {
      const o = d.data();
      const at = o.createdAt && o.createdAt.toMillis ? o.createdAt.toMillis() : now;
      return (!o.stage || o.stage === "NEW") && !o.idleNotified && now - at >= 15 * 60000;
    });
    if (!idle.length) continue;
    const first = idle[0].data();
    await notify.sendToAccount(db, uid, "orderIdle", {
      title: idle.length === 1 ? `El pedido${first.orderCode ? " #" + first.orderCode : ""} lleva 15 min sin atender` : `${idle.length} pedidos llevan más de 15 min sin atender`,
      body: idle.length === 1 ? `${first.customerName || "Un cliente"} · ${notify.money(first.total)} · tocá para verlo` : "Tus clientes están esperando: tocá para verlos",
      url: "/#/pedidos", tag: "order-idle",
    }, { storeId: store.id });
    await Promise.all(idle.map((d) => d.ref.update({ idleNotified: true })));
  }
});

/**
 * Distribuidora: pedidos tomados hoy, repartos rendidos y rechazos, para sumar al resumen del día.
 * null si el comercio no usa preventa (no tomó pedidos ni rindió repartos hoy).
 */
async function distribDay(sql, tenantId, today) {
  const from = Date.parse(`${today}T00:00:00-03:00`);
  const to = from + 86400000;
  const rows = await cloudSync.run(sql, `SELECT tbl, data FROM sync_rows WHERE tenant_id = $1 AND NOT deleted AND tbl IN ('pre_orders', 'delivery_runs')
      AND ((tbl = 'pre_orders' AND (data->>'created_at') ~ '^[0-9]+$' AND (data->>'created_at')::bigint >= $2 AND (data->>'created_at')::bigint < $3)
        OR (tbl = 'pre_orders' AND (data->>'delivered_at') ~ '^[0-9]+$' AND (data->>'delivered_at')::bigint >= $2 AND (data->>'delivered_at')::bigint < $3)
        OR (tbl = 'delivery_runs' AND (data->>'settled_at') ~ '^[0-9]+$' AND (data->>'settled_at')::bigint >= $2 AND (data->>'settled_at')::bigint < $3))`, [tenantId, from, to]);
  let orders = 0, ordered = 0, rejected = 0, runs = 0;
  for (const r of rows) {
    const d = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
    if (r.tbl === "delivery_runs") { runs++; continue; }
    const created = Number(d.created_at);
    if (created >= from && created < to && d.status !== "CANCELLED") { orders++; ordered += Number(d.total) || 0; }
    const delivered = Number(d.delivered_at);
    if (delivered >= from && delivered < to && (d.delivery_status === "NOT_DELIVERED" || d.delivery_status === "PARTIAL")) rejected++;
  }
  if (!orders && !runs) return null;
  return [
    orders && `${orders} ${orders === 1 ? "pedido" : "pedidos"} por ${notify.money(ordered)}`,
    runs && `${runs} ${runs === 1 ? "reparto rendido" : "repartos rendidos"}`,
    rejected && `${rejected} con rechazos`,
  ].filter(Boolean).join(" · ");
}

/** Resumen del día, a la hora que eligió cada dueño */
exports.ventraDailySummary = onSchedule({ schedule: "0 * * * *", timeZone: notify.TZ, secrets: [NEON_DATABASE_URL] }, async () => {
  // Primero, los avisos que esperaban el fin del horario de silencio
  const late = await notify.flushDeferred(db).catch((err) => { logger.warn("Ventra avisos en espera: error", err.message); return 0; });
  if (late) logger.info(`Ventra avisos en espera: ${late} enviados`);
  const hour = notify.localHour();
  const wanted = await db.collection("ventra_push").where("prefs.dailySummary", "==", true).get();
  // Solo se consulta Neon si a alguien le toca el resumen a esta hora: si no, se despertaba la base cada hora
  const due = wanted.docs.filter((doc) => Number({ ...notify.DEFAULT_PREFS, ...(doc.data().prefs || {}) }.summaryHour) === hour);
  if (!due.length) return;
  const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
  await cloudSync.ensureSchema(sql);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: notify.TZ });
  const lastWeek = new Date(Date.parse(today) - 7 * 86400000).toISOString().slice(0, 10);
  for (const doc of due) {
    try {
      const [day, prev] = await Promise.all([
        dashboard.overview(sql, doc.id, today, today),
        dashboard.overview(sql, doc.id, lastWeek, lastWeek),
      ]);
      const total = Number(day.summary.total) || 0, count = Number(day.summary.count) || 0;
      const before = Number(prev.summary.total) || 0;
      const pct = before > 0 ? Math.round(((total - before) / before) * 100) : null;
      const weekday = new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: notify.TZ }).format(new Date());
      const dist = await distribDay(sql, doc.id, today).catch(() => null);
      await notify.sendToAccount(db, doc.id, "dailySummary", {
        title: `Hoy vendiste ${notify.money(total)}`,
        body: (dist ? dist + " · " : "") + `${count} ${count === 1 ? "venta" : "ventas"}` + (pct === null ? "" : ` · ${pct >= 0 ? "+" : ""}${pct}% vs. el ${weekday} pasado`),
        url: "/#/inicio", tag: "daily-summary",
      }, { ignoreQuiet: true });
    } catch (err) {
      logger.error(`Ventra resumen: error (${doc.id})`, err);
    }
  }
});

// ─── Copia de seguridad nocturna de Neon ────────────────────────────
// Todas las noches vuelca la base de sincronización completa (todos los comercios)
// a Cloud Storage y borra las copias de más de 30 días. Ver backup.js.
const backup = require("./backup");

exports.ventraNightlyBackup = onSchedule(
  { schedule: "30 4 * * *", timeZone: notify.TZ, secrets: [NEON_DATABASE_URL], memory: "1GiB", timeoutSeconds: 540, retryCount: 2 },
  async () => {
    const started = Date.now();
    const today = new Date().toLocaleDateString("en-CA", { timeZone: notify.TZ });
    const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
    await cloudSync.ensureSchema(sql);
    const bucket = admin.storage().bucket();
    const file = bucket.file(`${backup.PREFIX}${today}.ndjson.gz`);
    const counts = await backup.dumpToFile(sql, file, { day: today });
    const [meta] = await file.getMetadata();
    const pruned = await backup.pruneOld(bucket, today);
    logger.info("Ventra copia de seguridad lista", { file: file.name, bytes: Number(meta.size), counts, pruned, ms: Date.now() - started });
  }
);

// ─── Mantenimiento de Neon ──────────────────────────────────────────
// Después de la copia de seguridad: junta los movimientos de stock que todas las cajas ya
// bajaron, borra las bajas ya vistas y deja en la nube solo la auditoría reciente. Así la
// base crece con los datos del comercio y no con su historial de cambios. Ver sync.maintain.
exports.ventraSyncMaintenance = onSchedule(
  { schedule: "30 5 * * *", timeZone: notify.TZ, secrets: [NEON_DATABASE_URL], timeoutSeconds: 540 },
  async () => {
    const started = Date.now();
    const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
    await cloudSync.ensureSchema(sql);
    const results = await cloudSync.maintainAll(sql);
    // Archivo de la historia vieja fuera de Neon (apagado salvo VENTRA_SYNC_ARCHIVE=1, ver archive.js)
    const archived = syncArchive.ENABLED ? await syncArchive.archiveAll(sql, admin.storage().bucket()) : null;
    for (const r of archived || []) if (r.error) logger.error(`Ventra archivo: error (${r.tenantId})`, r.error);
    // Con Neon ya despierta, se mide cuánto ocupa cada comercio para el panel de administración
    await adminSizes({ force: true }).catch((err) => logger.warn("Ventra mantenimiento: sin tamaños para el panel", err.message));
    const [{ bytes }] = await cloudSync.run(sql, `SELECT pg_database_size(current_database())::bigint AS bytes`, []);
    for (const r of results) if (r.error) logger.error(`Ventra mantenimiento: error (${r.tenantId})`, r.error);
    logger.info("Ventra mantenimiento de la nube listo", { results, archived, bytes: Number(bytes), ms: Date.now() - started });
  }
);

// ─── Agenda de turnos (ver agenda.js) ───
const agenda = require("./agenda");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");

/** Reserva pública desde la tienda: valida y crea el turno sin superponerse con otro. */
const mpTokenFor = (uid) => mercadopago.accessTokenFor(uid, mpCreds());
exports.agendaBook = onRequest({ cors: true, maxInstances: 10, secrets: [VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET] }, (req, res) => agenda.book(db, req, res, { tokenFor: mpTokenFor }));
/** Horario apartado mientras el cliente completa sus datos (agenda.pickHold): se recalcula lo ocupado de ese día */
exports.ventraHoldWritten = onDocumentWritten("ventra_stores/{storeId}/agenda_holds/{holdId}", async (event) => {
  const h = (event.data && event.data.after.exists ? event.data.after : event.data && event.data.before).data();
  if (h && h.dateKey) await agenda.refreshBusy(db, event.params.storeId, h.dateKey);
});

/** Gift cards y abonos: el cliente consulta su código desde la página (ver agenda-vouchers.js). */
const agendaVouchers = require("./agenda-vouchers");
exports.agendaVoucher = onRequest({ cors: true, invoker: "public", maxInstances: 5 }, (req, res) =>
  agendaVouchers.lookup(db, req, res, { clientIp: agenda.clientIp, today: agenda.localNow().dateKey })
    .catch((err) => { logger.error("Agenda: error consultando un voucher", err); res.status(500).json({ error: "No se pudo consultar. Probá de nuevo." }); }));

/** Aviso de Mercado Pago de un turno pagado online: confirma el turno y avisa al dueño. */
exports.agendaPayHook = onRequest({ maxInstances: 10, secrets: [VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET] }, async (req, res) => {
  try {
    const done = await agenda.payHook(db, req, { tokenFor: mpTokenFor });
    if (done) {
      const b = done.booking;
      const when = `${agenda.fmtDay(b.dateKey)} ${agenda.hhmm(b.startMin)}`;
      const who = b.customerName || "El cliente";
      const msg = {
        "late-clash": [`Pago tarde: ${b.serviceName || "turno"} · ${when}`, `${who} pagó $${done.amount} pero el horario ya se ocupó. Reprogramalo o devolvele el pago.`],
        "paid-cancelled": [`Pagó un turno cancelado: ${b.serviceName || "turno"} · ${when}`, `${who} pagó $${done.amount} un turno que ya estaba cancelado. Volvé a darle el turno o devolvele el pago.`],
        paid: [`Turno pagado: ${b.serviceName || "turno"} · ${when}`, `${who} pagó $${done.amount} por Mercado Pago.`],
      }[done.outcome] || [`Turno pagado: ${b.serviceName || "turno"} · ${when}`, `${who} pagó $${done.amount}${b.staffName ? " · con " + b.staffName : ""}. El turno quedó confirmado.`];
      await sendBookingPush(done.ownerUid, String(req.query.s || ""), b, {
        title: msg[0],
        body: msg[1],
        url: "/#/agenda?turno=" + encodeURIComponent(b.id), tag: "booking-" + b.id,
      }).catch((err) => logger.warn("No se pudo avisar el pago del turno", err.message));
    }
  } catch (err) {
    logger.error("Agenda: error procesando el pago del turno", err);
    return res.status(500).send("Error"); // Mercado Pago reintenta
  }
  res.status(200).send("OK");
});

// ─── Recordatorios por WhatsApp (ver whatsapp.js) ───
// Mientras no estén cargados de verdad, los tres secretos pueden tener un valor provisorio:
// sin el número configurado en whatsapp.js no se manda nada.
const whatsapp = require("./whatsapp");
const VENTRA_WA_TOKEN = defineSecret("VENTRA_WA_TOKEN");
const VENTRA_WA_APP_SECRET = defineSecret("VENTRA_WA_APP_SECRET");
const VENTRA_WA_VERIFY_TOKEN = defineSecret("VENTRA_WA_VERIFY_TOKEN");

/** Cada 5 minutos: los turnos que no se pagaron a tiempo liberan su horario, y las ofertas de la lista de espera que no se tomaron pasan al siguiente. */
exports.agendaExpireHolds = onSchedule({ schedule: "every 5 minutes", timeZone: "America/Argentina/Buenos_Aires", secrets: [VENTRA_WA_TOKEN, VENTRA_RESEND_KEY] }, async () => {
  const n = await agenda.expireHolds(db);
  if (n) logger.info(`Agenda: ${n} turno(s) sin pagar a tiempo, horarios liberados`);
  const offers = await agendaPro.tick(db).catch((err) => { logger.warn("Lista de espera: error en la pasada", err.message); return []; });
  for (const o of offers) await announceFreed(o.storeId, o).catch((err) => logger.warn("Lista de espera: no se pudo avisar", err.message));
});

// ─── Agenda Pro (ver agenda-pro.js y docs/plan-agenda-pro.md) ───
const agendaPro = require("./agenda-pro");
const agendaEmails = require("./agenda-emails");

/** El dueño prueba los emails de su agenda: le llega uno, solo a la dirección de su propia cuenta (5 por día) */
exports.agendaTestEmail = onRequest({ cors: true, maxInstances: 3, secrets: [VENTRA_RESEND_KEY] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  try {
    const m = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
    if (!m) return res.status(401).json({ error: "Falta la sesión" });
    const tok = await admin.auth().verifyIdToken(m[1]);
    const storeId = String((req.body || {}).storeId || "");
    if (tok.vStaff || tok.vDesk || !storeId || storeId.includes("/")) return res.status(403).json({ error: "Solo el dueño puede mandar una prueba" });
    const store = (await db.collection("ventra_stores").doc(storeId).get()).data();
    if (!store || store.ownerUid !== tok.uid) return res.status(403).json({ error: "Solo el dueño puede mandar una prueba" });
    const email = tok.email || (await admin.auth().getUser(tok.uid)).email;
    if (!email) return res.status(400).json({ error: "Tu cuenta no tiene un email" });
    const rate = db.collection("ventra_agenda_rate").doc(`test_${tok.uid}`);
    const day = Date.now() - 86400000;
    const recent = (((await rate.get()).data() || {}).at || []).filter((t) => t > day);
    if (recent.length >= 5) return res.status(429).json({ error: "Ya mandaste 5 pruebas hoy. Probá mañana." });
    await rate.set({ at: recent.concat(Date.now()) });
    await agendaEmails.sendTest(VENTRA_RESEND_KEY.value(), store, email);
    res.status(200).json({ ok: true, email });
  } catch (err) {
    if (err && /id-token|auth\//.test(String(err.code || ""))) return res.status(401).json({ error: "Sesión vencida: volvé a entrar" });
    logger.error("Agenda: no salió el email de prueba", err);
    res.status(500).json({ error: "No se pudo mandar la prueba" });
  }
});

const resendKey = () => String(VENTRA_RESEND_KEY.value() || "").trim();

/** Gift cards que el cliente compra en la página con Mercado Pago (ver agenda-gifts.js). */
const agendaGifts = require("./agenda-gifts");
exports.agendaGift = onRequest({ cors: true, invoker: "public", maxInstances: 5, secrets: [VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET] }, (req, res) =>
  agendaGifts.request(db, req, res, { tokenFor: mpTokenFor })
    .catch((err) => { logger.error("Gift card: error al comprar", err); res.status(500).json({ error: "No se pudo. Probá de nuevo." }); }));

/** Aviso de Mercado Pago de una gift card: crea la tarjeta, se la manda a quien la compró y avisa al dueño. */
exports.agendaGiftHook = onRequest({ invoker: "public", maxInstances: 5, secrets: [VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET, VENTRA_RESEND_KEY, VENTRA_WA_TOKEN] }, async (req, res) => {
  try {
    const r = await agendaGifts.payHook(db, req, { tokenFor: mpTokenFor });
    if (r) {
      if (r.outcome === "sold") await agendaGifts.deliver(db, r, { resendKey: resendKey(), waToken: VENTRA_WA_TOKEN.value(), whatsapp }).catch((err) => logger.error("Gift card: no se pudo mandar", err));
      const amount = agendaGifts.pesos(r.order.amount), who = r.order.buyer;
      const msg = {
        sold: [`Vendiste una gift card: ${r.order.title}`, `${who} pagó ${amount} por Mercado Pago.`],
        double: ["Pagaron dos veces una gift card", `${who} pagó ${amount} de más. Devolvéselo desde Mercado Pago.`],
        voided: ["Se anuló una gift card", `Se devolvió el pago de ${who} (${amount}): el código ya no sirve.`],
      }[r.outcome];
      await notify.sendToAccount(db, r.ownerUid, "bookings", { title: msg[0], body: msg[1], url: "/#/agenda/regalos", tag: "gift-" + Date.now() }, { storeId: String(req.query.s || "") })
        .catch((err) => logger.warn("Gift card: no se pudo avisar al dueño", err.message));
    }
  } catch (err) {
    logger.error("Gift card: error procesando el pago", err);
    return res.status(500).send("Error"); // Mercado Pago reintenta
  }
  res.status(200).send("OK");
});
const agendaProIo = (withEmail = false) => ({
  whatsapp, quota: require("./reminder-quota"), usage, GRACE_DAYS: require("./subscription-rules").GRACE_DAYS, DAY_MS: require("./subscription-rules").DAY_MS,
  // Emails al cliente (agenda-emails.js): solo en las funciones que tienen la clave de Resend
  ...(withEmail ? {
    emailOffer: (offer) => agendaEmails.sendWaitlistOffer(resendKey(), offer),
    emailComeback: (storeId, store, c, link) => agendaEmails.sendComeback(db, resendKey(), resendKey(), storeId, store, c, link),
  } : {}),
});

/** Anotarse en la lista de espera desde la página de turnos */
exports.agendaWaitlist = onRequest({ cors: true, maxInstances: 5 }, (req, res) => agendaPro.join(db, req, res)
  .catch((err) => { logger.error("Lista de espera: error al anotar", err); res.status(500).json({ error: "No se pudo anotar. Probá de nuevo." }); }));

async function waitlistOnWrite(storeId, before, after) {
  const becameActive = after && after.kind === "booking" && ["PENDING", "CONFIRMED", "AWAITING_PAYMENT"].includes(after.status)
    && (!before || !["PENDING", "CONFIRMED", "AWAITING_PAYMENT"].includes(before.status));
  if (becameActive) await agendaPro.onBooked(db, storeId, after);
  const freed = agendaPro.freedBy(before, after);
  if (!freed) return;
  const offer = await agendaPro.onFreed(db, storeId, freed);
  if (offer) await announceFreed(storeId, offer);
}

/** Lugar libre ofrecido: WhatsApp automático al anotado si se puede; el dueño (y el profesional) se enteran igual */
async function announceFreed(storeId, offer) {
  const auto = await agendaPro.notifyFreed(db, VENTRA_WA_TOKEN.value(), storeId, offer, agendaProIo(true));
  await usage.flush(true).catch(() => {});
  const who = String(offer.entry.name || "").split(" ")[0] || "el cliente";
  const when = `${agenda.fmtDay(offer.entry.dateKey)} ${agenda.hhmm(offer.startMin)}`;
  if (!offer.store.ownerUid) return;
  await sendBookingPush(offer.store.ownerUid, storeId, { staffId: offer.staff.id }, {
    title: `Se liberó ${when} con ${offer.staff.name || "el equipo"}`,
    body: auto ? `Le avisamos por WhatsApp a ${who}, que estaba en la lista de espera.` : `${who} está en la lista de espera: tocá para avisarle por WhatsApp.`,
    url: "/#/agenda?ver=espera", tag: "waitlist-" + offer.entryId,
  });
}

/** Todos los días a las 11: "te toca" a los clientes a los que les toca volver (solo con la plantilla aprobada) */
exports.agendaComebackRun = onSchedule({ schedule: "0 11 * * *", timeZone: "America/Argentina/Buenos_Aires", secrets: [VENTRA_WA_TOKEN, VENTRA_RESEND_KEY] }, async () => {
  const r = await agendaPro.comebackRun(db, VENTRA_WA_TOKEN.value(), agendaProIo(true));
  await usage.flush(true).catch(() => {});
  logger.info(`Agenda: avisos de "te toca" · ${r.skipped || `${r.sent} enviado(s)`}`);
});


// ─── Costos del mes automáticos (panel de administración) ───
// Cada noche lee lo que gastó Ventra en Google Cloud (exportación a BigQuery), Neon (API de
// consumo) y WhatsApp (Meta), más el dólar tarjeta, y lo guarda en ventra_config/admin.autoCosts.
// Los primeros días del mes también cierra el anterior, porque las facturas llegan con demora.
// Ver usage.collectAutoCosts. Va aparte del mantenimiento de Neon para que un secreto que falte
// o una API caída no lo frene.
const NEON_API_KEY = defineSecret("NEON_API_KEY");
async function refreshAutoCosts() {
  const ref = ADMIN_CONFIG();
  const snap = await ref.get();
  const config = snap.exists ? snap.data() : {};
  const month = usage.monthKey();
  const day = Number(new Date().toLocaleDateString("en-CA", { timeZone: notify.TZ }).slice(8, 10));
  const months = day <= 5 ? [usage.prevMonthKey(month), month] : [month];
  const projectId = admin.app().options.projectId || JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId || process.env.GCLOUD_PROJECT;
  const update = {};
  for (const m of months) {
    update[`autoCosts.${m}`] = await usage.collectAutoCosts({
      month: m, prev: (config.autoCosts || {})[m], waConfig: config.wa,
      neonApiKey: String(NEON_API_KEY.value() || "").trim(), waToken: String(VENTRA_WA_TOKEN.value() || "").trim(),
      projectId, billingTable: config.billingTable || null,
    });
  }
  if (!snap.exists) await ref.set({});
  await ref.update(update);
  return update;
}
exports.ventraAutoCosts = onSchedule(
  { schedule: "0 6 * * *", timeZone: notify.TZ, secrets: [NEON_API_KEY, VENTRA_WA_TOKEN], timeoutSeconds: 120 },
  async () => {
    const r = await refreshAutoCosts();
    for (const [k, v] of Object.entries(r)) {
      if (Object.keys(v.errors).length) logger.warn(`Ventra costos: datos que faltan (${k})`, v.errors);
      logger.info(`Ventra costos: ${k}`, { firebase: v.firebase, neon: v.neon, waMeta: v.waMeta, fx: v.fx });
    }
  }
);

/** Cada 15 minutos: los recordatorios que tocan (el día anterior o unas horas antes, según el comercio). */
exports.agendaWaReminders = onSchedule({ schedule: "every 15 minutes", timeZone: "America/Argentina/Buenos_Aires", secrets: [VENTRA_WA_TOKEN] }, async () => {
  const r = await whatsapp.remindersRun(db, { token: VENTRA_WA_TOKEN.value() });
  logger.info(`WhatsApp: pasada de recordatorios · ${r.skipped || `${r.sent} enviado(s), ${r.failed} con error, ${r.noPlan} sin plan, ${r.noQuota} sin cupo`}`);
});

// ─── Métricas del sitio (ventra.store), sin cookies ni datos personales ───
// Cada evento suma 1 en ventra_site_stats/{AAAA-MM}: vistas de cada landing, tarjeta elegida en
// la home y botón de plan tocado. Solo eventos de esta lista: no se guarda nada que mande el navegador.
const SITE_EVENTS = new Set([
  ...require("./chat/paginas").VIEW_EVENTS.filter((e) => e !== "view_peluquerias"),
  "view_home", "view_sistema-de-ventas", "view_tienda-online", "view_peluquerias", "view_turnos",
  "card_local", "card_online", "card_turnos",
  "plan_caja", "plan_full", "plan_tienda", "plan_agenda", "plan_agenda_pro",
  "chat_open", "chat_msg", "chat_handoff",
  // Alta en /empezar: de dónde arrancan y hasta qué paso llegan
  "view_empezar", "signup_ref", "start_nav", "start_hero", "start_strip", "start_final", "start_dock",
  "signup_negocio", "signup_plan", "signup_google", "signup_trial", "signup_pago",
  // "Abrir mi Ventra" (clientes que ya tienen cuenta): barra, menú del celular y barra de abajo
  "open_nav", "open_menu", "open_dock",
]);
exports.ventraSiteEvent = onRequest({ cors: VENTRA_ORIGINS, maxInstances: 5, memory: "256MiB" }, async (req, res) => {
  let e = "", ig = "";
  try {
    const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    e = String(b.e || ""); ig = String(b.ig || "");
  } catch { e = ""; }
  if (req.method !== "POST" || !SITE_EVENTS.has(e)) return res.status(204).end();
  const month = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).slice(0, 7);
  await db.collection("ventra_site_stats").doc(month)
    .set({ [e]: admin.firestore.FieldValue.increment(1), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true })
    .catch((err) => logger.warn("Sitio: no se pudo contar el evento", e, err.message));
  // Vino con un link del bot de Instagram: si no termina el alta, el bot le pregunta si se trabó
  if (ig) await require("./instagram").signupStep(db, ig, e).catch((err) => logger.warn("Instagram: paso del alta", err.message));
  res.status(204).end();
});

// ─── Asistente con IA de ventra.store (ver chat.js y chat/ventra-kb.md) ───
// Sin una clave "sk-ant-…" cargada responde 503 y la página ofrece el WhatsApp.
const chat = require("./chat");
exports.ventraChat = onRequest({
  cors: [...VENTRA_ORIGINS, /^http:\/\/localhost:\d+$/],
  secrets: [VENTRA_ANTHROPIC_KEY], timeoutSeconds: 120, memory: "256MiB", maxInstances: 10,
}, (req, res) => chat.handle(db, req, res, { apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim() })
  .catch((err) => { logger.error("Chat: error", err); if (!res.headersSent) res.status(500).json({ error: "Error" }); else res.end(); }));

// ─── Recordatorio por email (gratis en todos los planes, ver email-reminders.js) ───
// Mientras no se cargue la clave real de Resend, el secreto puede tener un valor provisorio:
// sin una clave "re_…" no se manda nada.
const emailReminders = require("./email-reminders");
// VENTRA_RESEND_KEY: declarada antes de ventraAdmin (los avisos del admin mandan mail)
exports.agendaEmailReminders = onSchedule({ schedule: "every 15 minutes", timeZone: "America/Argentina/Buenos_Aires", secrets: [VENTRA_RESEND_KEY] }, async () => {
  const r = await emailReminders.emailRemindersRun(db, { apiKey: String(VENTRA_RESEND_KEY.value() || "").trim() });
  if (r.sent || r.failed) logger.info(`Email: pasada de recordatorios · ${r.sent} enviado(s), ${r.failed} con error`);
  // Pedido de reseña de Google 2 h después del turno atendido (agenda-emails.js)
  const rv = await agendaEmails.reviewRun(db, { apiKey: resendKey(), usage }).catch((err) => { logger.warn("Email: error en los pedidos de reseña", err.message); return {}; });
  await usage.flush(true).catch(() => {});
  if (rv.sent) logger.info(`Email: ${rv.sent} pedido(s) de reseña`);
});

/** Baja de los avisos de un comercio ("te toca volver"), con el link del pie o un toque en Gmail/Outlook */
exports.agendaEmailBaja = onRequest({ invoker: "public", maxInstances: 5, memory: "256MiB", secrets: [VENTRA_RESEND_KEY] }, (req, res) =>
  agendaEmails.handleUnsub(db, req, res, { secret: resendKey() }).catch((err) => { logger.error("Agenda: error en la baja", err); res.status(500).send("Probá de nuevo en un rato."); }));

// Emails de turnos que rebotan (webhook de Resend, ver email-bounces.js). Se publica recién cuando functions/.env tiene
// VENTRA_RESEND_HOOK=1 y el secreto VENTRA_RESEND_WEBHOOK está cargado: un secreto sin cargar traba la publicación de todas.
if (process.env.VENTRA_RESEND_HOOK === "1") {
  const VENTRA_RESEND_WEBHOOK = defineSecret("VENTRA_RESEND_WEBHOOK");
  exports.ventraResendHook = onRequest({ invoker: "public", maxInstances: 5, memory: "256MiB", secrets: [VENTRA_RESEND_WEBHOOK] }, (req, res) =>
    require("./email-bounces").handle(db, req, res, { secret: String(VENTRA_RESEND_WEBHOOK.value() || "").trim() })
      .catch((err) => { logger.error("Resend: error en el aviso", err); res.status(500).send(""); }));
}

// ─── Paquetes de recordatorios (ver reminder-quota.js) ───
// El comercio lo compra solo (desde Agenda → Configurar o Mi cuenta) y se acredita solo cuando
// Mercado Pago avisa el pago: nadie de Ventra tiene que cargar nada a mano.
const reminderQuota = require("./reminder-quota");
const PACK_HOOK_URL = "https://us-central1-ventra-9cba5.cloudfunctions.net/ventraReminderPackHook";

/**
 * Funciones premium (extras.js) desde Mi cuenta o la app. POST { action: 'status' | 'buy' | 'cancel', key? }
 * Vale la sesión de Google (Mi cuenta) y la de la app (sesión de la tienda con el uid de la cuenta).
 * 'status' también deja al día el ajuste del comercio en la nube (al volver de pagar se ve enseguida).
 */
exports.ventraExtras = onRequest({ cors: VENTRA_ORIGINS, secrets: [VENTRA_MP_ACCESS_TOKEN, NEON_DATABASE_URL] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const match = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
  let user = null;
  try { user = match ? await admin.auth().verifyIdToken(match[1]) : null; } catch { user = null; }
  if (!user || (user.firebase && user.firebase.sign_in_provider === "anonymous")) return res.status(401).json({ error: "Iniciá sesión" });
  const { action = "status", key = "voidControl" } = req.body || {};
  const ref = db.collection("ventra_accounts").doc(user.uid);
  try {
    let acc = (await ref.get()).data();
    if (!acc) return res.status(404).json({ error: "No encontramos tu cuenta de Ventra" });
    const mpToken = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();
    if (action === "buy") {
      const r = await extras.checkout(db, { planBody: subscriptionPlans.planBody, createPlan: (body) => subscriptionPlans.createPlan(mpToken, body) },
        { uid: user.uid, key, acc, businessName: acc.businessName || acc.storeName || "" });
      return res.status(200).json(r);
    }
    if (action === "cancel") {
      const b = (((acc.extras || {})[key]) || {}).billing || {};
      if (!b.preapprovalId || b.subStatus !== "authorized") return res.status(409).json({ error: "No tenés un cobro activo de esta función" });
      await mpPreApproval(mpToken).update({ id: b.preapprovalId, body: { status: "cancelled" } });
      await ref.set({ extras: { [key]: { billing: { ...b, subStatus: "cancelled", cancelledAt: Date.now(), cancelReason: "owner" } } } }, { merge: true });
      acc = (await ref.get()).data() || {};
    }
    await extras.syncAccount(cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim()), user.uid, acc).catch((e) => logger.warn(`Premium: no se pudo actualizar la nube de ${user.uid}`, e.message));
    return res.status(200).json({ extras: extras.listed().map((k) => extras.view(acc, k)) });
  } catch (e) {
    if (e && e.status >= 400 && e.status < 500) return res.status(e.status).json({ error: e.message });
    logger.error("Premium: error", e);
    return res.status(500).json({ error: "No se pudo completar. Probá de nuevo en un momento." });
  }
});

/** Cada hora: funciones premium al día en cada comercio (prueba, vencimientos, cobros que MP no avisó). */
exports.ventraExtrasHourly = onSchedule({ schedule: "20 * * * *", timeZone: notify.TZ, secrets: [VENTRA_MP_ACCESS_TOKEN, NEON_DATABASE_URL], timeoutSeconds: 540, memory: "512MiB" }, async () => {
  const mpToken = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();
  const out = await extras.hourly(db, {
    sql: cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim()),
    creditApproved: (preId) => subscriptionPayments.creditApprovedForPreapproval(preId, mpToken, (apId) => creditAuthorizedPayment(apId, mpToken)),
    cancelSub: (preId) => mpPreApproval(mpToken).update({ id: preId, body: { status: "cancelled" } }),
    logger,
  });
  logger.info("Funciones premium: pasada", out);
});

exports.buyReminderPack = onRequest({ cors: VENTRA_ORIGINS, secrets: [VENTRA_MP_ACCESS_TOKEN] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  // Vale la sesión de Google (Mi cuenta) y la de la app (sesión de la tienda con el uid de la
  // cuenta): comprar un paquete no da permisos sobre nada, solo suma recordatorios a esa cuenta.
  const match = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
  let user = null;
  try { user = match ? await admin.auth().verifyIdToken(match[1]) : null; } catch { user = null; }
  if (!user || (user.firebase && user.firebase.sign_in_provider === "anonymous")) return res.status(401).json({ error: "Iniciá sesión para comprar" });
  const account = await db.collection("ventra_accounts").doc(user.uid).get();
  const plan = account.exists ? account.data().plan : null;
  if (!reminderQuota.includedFor(plan)) return res.status(400).json({ error: "Los recordatorios automáticos vienen con Ventra Agenda Pro y Ventra Full" });
  const { qty, price } = reminderQuota.PACK;
  try {
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ title: `${qty} recordatorios por WhatsApp · Ventra`, quantity: 1, unit_price: price, currency_id: "ARS" }],
        external_reference: `wapack|${user.uid}|${qty}|${Date.now()}`,
        notification_url: PACK_HOOK_URL,
        back_urls: { success: "https://ventra.store/cuenta.html?pack=ok", pending: "https://ventra.store/cuenta.html?pack=pendiente", failure: "https://ventra.store/cuenta.html" },
        auto_return: "approved",
        statement_descriptor: "VENTRA",
      }),
    });
    const pref = await r.json().catch(() => ({}));
    if (!r.ok || !pref.init_point) throw new Error(`Mercado Pago respondió ${r.status}`);
    res.status(200).json({ initPoint: pref.init_point });
  } catch (err) {
    logger.error("Recordatorios: no se pudo crear el pago del paquete", err);
    res.status(500).json({ error: "No se pudo iniciar el pago. Probá de nuevo en un momento." });
  }
});

/** Aviso de Mercado Pago de un paquete pagado: se acredita solo (una sola vez por pago). */
exports.ventraReminderPackHook = onRequest({ maxInstances: 10, secrets: [VENTRA_MP_ACCESS_TOKEN] }, async (req, res) => {
  const q = req.query, b = req.body || {};
  const topic = q.type || q.topic || b.type || b.topic;
  const paymentId = String(q["data.id"] || (b.data && b.data.id) || (topic === "payment" ? q.id : "") || "").replace(/[^0-9]/g, "");
  if (topic !== "payment" || !paymentId) return res.status(200).send("OK");
  try {
    // Nunca se confía en el aviso: se consulta el pago real con el token de Ventra
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, { headers: { Authorization: `Bearer ${String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim()}` } });
    if (!r.ok) throw new Error(`Mercado Pago respondió ${r.status} al consultar el pago ${paymentId}`);
    const p = await r.json();
    const [tag, uid, qtyText] = String(p.external_reference || "").split("|");
    const qty = Number(qtyText) || 0;
    if (tag !== "wapack" || !uid || qty <= 0 || p.status !== "approved") return res.status(200).send("OK");
    if (Number(p.transaction_amount) < reminderQuota.PACK.price * (qty / reminderQuota.PACK.qty)) {
      logger.warn("Recordatorios: pago de paquete con monto menor al precio", { paymentId, amount: p.transaction_amount });
      return res.status(200).send("OK");
    }
    const credited = await reminderQuota.creditPack(db, uid, paymentId, qty, Number(p.transaction_amount) || 0);
    if (credited) {
      logger.info(`Recordatorios: +${qty} a ${uid} (pago ${paymentId})`);
      await notify.sendToAccount(db, uid, "reminderQuota", {
        title: `Listo: sumaste ${qty} recordatorios automáticos`,
        body: "Los recordatorios por WhatsApp siguen saliendo solos. Los del paquete no vencen.",
        url: "/#/agenda?ver=config", tag: "wa-quota",
      }, { ignoreQuiet: true }).catch(() => {});
    }
  } catch (err) {
    logger.error("Recordatorios: error acreditando un paquete", err);
    return res.status(500).send("Error"); // Mercado Pago reintenta
  }
  res.status(200).send("OK");
});

/** Webhook de Meta: entregas, botones de los recordatorios y mensajes de los clientes. */
exports.agendaWaHook = onRequest({ maxInstances: 10, secrets: [VENTRA_WA_TOKEN, VENTRA_WA_APP_SECRET, VENTRA_WA_VERIFY_TOKEN] }, (req, res) =>
  whatsapp.hook(db, req, res, { token: VENTRA_WA_TOKEN.value(), appSecret: VENTRA_WA_APP_SECRET.value(), verifyToken: VENTRA_WA_VERIFY_TOKEN.value() })
    .catch((err) => { logger.error("WhatsApp: error en el webhook", err); res.status(500).send("Error"); }));

// ─── Bot de turnos por WhatsApp con el número de cada comercio (agenda-bot.js + kapso.js) ───
// Los secretos van por nombre (no con defineSecret): así, mientras no estén cargados, no traban el deploy de las demás.
const kapso = require("./kapso");
const agendaBot = require("./agenda-bot");
const botBilling = require("./bot-billing");
const BOT_HOOK_URL = "https://us-central1-ventra-9cba5.cloudfunctions.net/agendaBotHook";
const botEnv = (name) => String(process.env[name] || "").trim();

/** Avisos de Kapso: mensajes que llegan y números que se conectan o desconectan */
exports.agendaBotHook = onRequest({ invoker: "public", maxInstances: 10, memory: "256MiB", secrets: ["VENTRA_KAPSO_KEY", "VENTRA_KAPSO_HOOK"] }, (req, res) =>
  kapso.hook(db, req, res, { key: botEnv("VENTRA_KAPSO_KEY"), secret: botEnv("VENTRA_KAPSO_HOOK"), url: BOT_HOOK_URL })
    .catch((err) => { logger.error("Bot de turnos: error en el aviso de Kapso", err); res.status(500).send("Error"); }));

/** Contesta los mensajes encolados */
exports.agendaBotInbox = onDocumentCreated({
  document: "ventra_bot_inbox/{msgId}", memory: "512MiB", timeoutSeconds: 120, maxInstances: 10, retry: false,
  secrets: [VENTRA_ANTHROPIC_KEY, "VENTRA_KAPSO_KEY", VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET],
}, async (event) => {
  if (!event.data) return;
  const SDK = require("@anthropic-ai/sdk");
  const key = botEnv("VENTRA_KAPSO_KEY");
  const out = await agendaBot.processInbox(db, event.data.data(), {
    client: new (SDK.default || SDK)({ apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim(), maxRetries: 2, timeout: 40000 }),
    forNumber: (phoneId) => kapso.sender(key, phoneId), tokenFor: mpTokenFor, logger,
    onUsage: (_uid, u, storeId) => { botBilling.addAiCost(db, admin, storeId, u).catch((err) => logger.warn("Bot de turnos: no se anotó el costo de la IA", err.message)); },
    notifyOwner: async (ctx) => {
      if (!ctx.store.ownerUid) return;
      await notify.sendToAccount(db, ctx.store.ownerUid, "bookings", {
        title: `${ctx.clientName || "Un cliente"} quiere hablar con vos`, body: "Te escribió por WhatsApp. El bot dejó de contestarle: respondele desde tu celular.",
        url: "/#/agenda", tag: "bot-" + ctx.from,
      }, { storeId: ctx.storeId });
    },
  });
  logger.info("Bot de turnos", { out, phoneId: event.data.data().phoneId });
});

/**
 * El dueño contrata el bot, conecta su WhatsApp y lo prende o apaga.
 * POST { storeId, action: 'status' | 'buy' | 'cancel' | 'connect' | 'toggle', enabled? }
 */
exports.agendaBot = onRequest({ cors: true, invoker: "public", maxInstances: 5, memory: "256MiB", secrets: ["VENTRA_KAPSO_KEY", VENTRA_MP_ACCESS_TOKEN] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  try {
    const m = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
    if (!m) return res.status(401).json({ error: "Falta la sesión" });
    const tok = await admin.auth().verifyIdToken(m[1]);
    const { storeId: rawId, action, enabled } = req.body || {};
    const storeId = String(rawId || "");
    const only = () => res.status(403).json({ error: "Solo el dueño puede manejar el bot" });
    if (tok.vStaff || tok.vDesk || !storeId || storeId.includes("/")) return only();
    const store = (await db.collection("ventra_stores").doc(storeId).get()).data();
    if (!store || store.ownerUid !== tok.uid) return only();
    const st = await kapso.status(db, storeId);
    if (action === "status") return res.status(200).json(st);
    const mpToken = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();
    // Contratar: link de pago de la suscripción del bot (el primer mes se cobra ahora)
    if (action === "buy") {
      const acc = (await db.collection("ventra_accounts").doc(tok.uid).get()).data() || {};
      const r = await botBilling.checkout(db, {
        planBody: subscriptionPlans.planBody, createPlan: (body) => subscriptionPlans.createPlan(mpToken, body),
      }, { uid: tok.uid, storeId, businessName: store.businessName, acc });
      return res.status(200).json(r);
    }
    // Baja: no se cobra más; el bot sigue hasta el fin del mes pago
    if (action === "cancel") {
      const b = ((await kapso.ref(db, storeId).get()).data() || {}).billing || {};
      if (!b.preapprovalId || b.subStatus !== "authorized") return res.status(409).json({ error: "El bot no tiene un cobro activo" });
      await mpPreApproval(mpToken).update({ id: b.preapprovalId, body: { status: "cancelled" } });
      await kapso.ref(db, storeId).set({ billing: { ...b, subStatus: "cancelled", cancelledAt: Date.now(), cancelReason: "owner" } }, { merge: true });
      return res.status(200).json(await kapso.status(db, storeId));
    }
    if (!st.allowed) return res.status(402).json({ error: "Primero sumá el bot a tu plan" });
    if (action === "connect") return res.status(200).json(await kapso.connect(db, botEnv("VENTRA_KAPSO_KEY"), storeId, store.businessName));
    if (action === "toggle") {
      if (enabled && !st.connected) return res.status(409).json({ error: "Primero conectá tu WhatsApp" });
      await kapso.ref(db, storeId).set({ enabled: !!enabled }, { merge: true });
      return res.status(200).json({ ...st, enabled: !!enabled });
    }
    return res.status(400).json({ error: "Acción inválida" });
  } catch (err) {
    if (err && /id-token|auth\//.test(String(err.code || ""))) return res.status(401).json({ error: "Sesión vencida: volvé a entrar" });
    if (err && err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message });
    logger.error("Bot de turnos: error", err);
    return res.status(500).json({ error: "No se pudo completar. Probá de nuevo en un rato." });
  }
});

/**
 * Cada día: cobros del bot que Mercado Pago no avisó, números sin pagar que se liberan en Kapso (para que
 * dejen de costar) y bots de cuentas que dejaron de pagar el plan (se les da de baja el cobro). Ver bot-billing.js.
 */
exports.agendaBotBilling = require("firebase-functions/v2/scheduler").onSchedule(
  { schedule: "40 6 * * *", timeZone: "America/Argentina/Buenos_Aires", secrets: [VENTRA_MP_ACCESS_TOKEN, "VENTRA_KAPSO_KEY"], timeoutSeconds: 300 },
  async () => {
    const mpToken = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();
    const out = await botBilling.daily(db, {
      creditApproved: (preId) => subscriptionPayments.creditApprovedForPreapproval(preId, mpToken, (apId) => creditAuthorizedPayment(apId, mpToken)),
      releaseNumber: (phoneId) => kapso.release(botEnv("VENTRA_KAPSO_KEY"), phoneId),
      cancelSub: (preId) => mpPreApproval(mpToken).update({ id: preId, body: { status: "cancelled" } }),
      logger,
    });
    if (out.released.length || out.cancelled.length) logger.warn("Bot de turnos: cobros del día", out);
    else logger.info("Bot de turnos: cobros del día", out);
  });

/** Link del turno: el cliente ve su turno y lo puede cancelar (ver agenda.manage). */
exports.agendaManage = onRequest({ cors: true, maxInstances: 10 }, (req, res) => agenda.manage(db, req, res));

/** Lo pagado online de un turno que canceló el cliente: la seña queda para el comercio, el turno completo se devuelve */
const paidNote = (d) => {
  if (!d || d.status !== "paid") return "";
  const amount = d.paidAmount || d.amount;
  return d.refundNeeded ? ` Había pagado $${amount} por Mercado Pago: devolvéselo desde tu cuenta.` : ` La seña de $${amount} queda para vos.`;
};

/** Cada cambio de un turno: actualiza lo ocupado del día y avisa al dueño si es una reserva online nueva. */
exports.ventraBookingWritten = onDocumentWritten({ document: "ventra_stores/{storeId}/bookings/{bookingId}", secrets: [VENTRA_WA_TOKEN, VENTRA_RESEND_KEY] }, async (event) => {
  const before = event.data && event.data.before.exists ? event.data.before.data() : null;
  const after = event.data && event.data.after.exists ? event.data.after.data() : null;
  const { storeId } = event.params;
  const days = new Set([before && before.dateKey, after && after.dateKey].filter(Boolean));
  const changed = !before || !after || before.dateKey !== after.dateKey || before.startMin !== after.startMin || before.endMin !== after.endMin
    || before.staffId !== after.staffId || before.status !== after.status;
  if (changed) await Promise.all([...days].map((d) => agenda.refreshBusy(db, storeId, d)));

  // Resumen del cliente (y del anterior, si el turno cambió de cliente)
  const keys = new Map();
  for (const b of [before, after]) { const k = agenda.clientKeyOf(b); if (k && !keys.has(k)) keys.set(k, b); }
  await Promise.all([...keys].map(([k, b]) => agenda.refreshClient(db, storeId, k, b).catch((err) => logger.warn("No se pudo actualizar el cliente de la agenda", { storeId, err: err.message }))));

  // Gift card o abono de un turno cancelado: vuelve el saldo o la visita
  await agendaVouchers.onBookingWritten(db, storeId, event.params.bookingId, before, after).catch((err) => logger.error("Agenda: no se pudo devolver la gift card o el abono", { storeId, bookingId: event.params.bookingId, err: err.message }));

  // Lista de espera (agenda-pro.js): un horario que se libera se le ofrece al primero que encaje; al reservar, sus
  // anotaciones de ese día se cierran
  await waitlistOnWrite(storeId, before, after).catch((err) => logger.warn("Lista de espera: error", { storeId, err: err.message }));

  // Email al cliente: confirmado, por confirmar, cambio de horario, cancelado, pago vencido, faltazo (agenda-emails.js)
  await agendaEmails.onBookingWritten(db, storeId, event.params.bookingId, before, after, { apiKey: resendKey(), usage })
    .catch((err) => logger.warn("Agenda: error en el email al cliente", { storeId, err: err.message }));
  await usage.flush(true).catch(() => {});

  // El cliente cambió el horario desde el link de su turno (agenda.js reschedule): se avisa al dueño
  if (before && after && after.movedBy === "client" && after.status !== "CANCELLED" && (before.dateKey !== after.dateKey || before.startMin !== after.startMin)) {
    const store = await db.collection("ventra_stores").doc(storeId).get();
    const uid = store.exists && store.data().ownerUid;
    if (uid) {
      await sendBookingPush(uid, storeId, after, {
        title: `Turno cambiado: ${after.serviceName || "turno"} · ${agenda.fmtDay(after.dateKey)} ${agenda.hhmm(after.startMin)}`,
        body: `${after.customerName || "El cliente"} lo pasó desde su link. Antes era ${agenda.fmtDay(before.dateKey)} ${agenda.hhmm(before.startMin)}: ese horario quedó libre.`,
        url: "/#/agenda?turno=" + encodeURIComponent(event.params.bookingId), tag: "booking-" + event.params.bookingId,
      });
    }
    return;
  }

  // La dirección que dejó el cliente no existe (email-bounces.js): se avisa al dueño si el turno todavía va
  if (before && after && after.emailBounce && !before.emailBounce && ["PENDING", "CONFIRMED"].includes(after.status) && after.startAt && after.startAt.toMillis() > Date.now()) {
    const store = await db.collection("ventra_stores").doc(storeId).get();
    const uid = store.exists && store.data().ownerUid;
    if (uid) {
      await sendBookingPush(uid, storeId, after, {
        title: `El email de ${after.customerName || "un cliente"} no existe`,
        body: `No le llegan los avisos del turno de ${agenda.fmtDay(after.dateKey)} ${agenda.hhmm(after.startMin)}. Escribile por WhatsApp.`,
        url: "/#/agenda?turno=" + encodeURIComponent(event.params.bookingId), tag: "booking-" + event.params.bookingId,
      });
    }
    return;
  }

  // El cliente canceló con el link de su turno: se avisa al dueño (el horario ya quedó libre).
  // Si todavía esperaba el pago, el dueño nunca supo del turno: no se avisa.
  if (before && after && after.cancelledBy === "client" && before.status !== "CANCELLED" && before.status !== "AWAITING_PAYMENT" && after.status === "CANCELLED") {
    const store = await db.collection("ventra_stores").doc(storeId).get();
    const uid = store.exists && store.data().ownerUid;
    if (uid) {
      await sendBookingPush(uid, storeId, after, {
        title: `Turno cancelado: ${after.serviceName || "turno"} · ${agenda.fmtDay(after.dateKey)} ${agenda.hhmm(after.startMin)}`,
        body: `${after.customerName || "El cliente"} lo canceló ${after.cancelVia === "whatsapp" ? "desde el recordatorio de WhatsApp" : "desde su link"}. El horario quedó libre.${paidNote(after.deposit)}`,
        url: "/#/agenda?turno=" + encodeURIComponent(event.params.bookingId), tag: "booking-" + event.params.bookingId,
      });
    }
    return;
  }

  // El cliente tocó "Confirmo" en el recordatorio de WhatsApp (ver whatsapp.js onButton). Si el turno estaba
  // por confirmar, sigue así: confirmarlo es cosa del comercio
  if (before && after && !before.clientConfirmedAt && after.clientConfirmedAt && (after.status === "CONFIRMED" || after.status === "PENDING")) {
    const store = await db.collection("ventra_stores").doc(storeId).get();
    const uid = store.exists && store.data().ownerUid;
    if (uid) {
      await sendBookingPush(uid, storeId, after, {
        title: `Turno confirmado: ${after.serviceName || "turno"} · ${agenda.fmtDay(after.dateKey)} ${agenda.hhmm(after.startMin)}`,
        body: `${after.customerName || "El cliente"}${require("./agenda-rubro").withWho(((store.data() || {}).agenda || {}).kind, after.staffName)} confirmó desde el recordatorio de WhatsApp.${after.status === "PENDING" ? " Todavía está por confirmar de tu lado." : ""}`,
        url: "/#/agenda?turno=" + encodeURIComponent(event.params.bookingId), tag: "booking-" + event.params.bookingId,
      });
    }
    return;
  }

  // Esperando seña no avisa todavía: avisa agendaPayHook cuando se paga. Si no se pudo crear el link de pago
  // (payFallback), el turno quedó reservado sin pago y se avisa como uno nuevo.
  const fallback = before && after && before.status === "AWAITING_PAYMENT" && after.payFallback && !before.payFallback;
  if ((fallback || !before) && after && after.kind === "booking" && after.source === "online" && after.status !== "AWAITING_PAYMENT") {
    const store = await db.collection("ventra_stores").doc(storeId).get();
    const uid = store.exists && store.data().ownerUid;
    if (!uid) return;
    await sendBookingPush(uid, storeId, after, {
      title: `Nuevo turno: ${after.serviceName || "turno"} · ${agenda.fmtDay(after.dateKey)} ${agenda.hhmm(after.startMin)}`,
      body: `${after.customerName || "Un cliente"}${require("./agenda-rubro").withWho(((store.data() || {}).agenda || {}).kind, after.staffName)}${after.status === "PENDING" ? " · para confirmar" : ""}`,
      url: "/#/agenda?turno=" + encodeURIComponent(event.params.bookingId), tag: "booking-" + event.params.bookingId,
    });
  }
});

// ─── Tienda: vista previa del link (WhatsApp, Instagram, Facebook) ───
// Los que arman la vista previa no ejecutan JavaScript: la página de cada tienda sale del
// servidor con su nombre, descripción y portada ya puestos. El resto lo sigue haciendo la tienda.
let tiendaHtml = { at: 0, html: "" };
const attr = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const storeSlugs = require("./store-slugs");
// Por el registro de direcciones: nunca "la primera tienda que tenga esa dirección" (ver store-slugs.js)
const findStore = async (slug) => {
  const doc = await storeSlugs.findBySlug(db, slug);
  return doc ? doc.data() : null;
};

/** Cada cambio de una tienda: su dirección queda registrada a su nombre, o se le saca si es de otra. */
exports.ventraStoreSlug = onDocumentWritten("ventra_stores/{storeId}", async (event) => {
  const before = event.data && event.data.before.exists ? event.data.before.data() : null;
  const after = event.data && event.data.after.exists ? event.data.after.data() : null;
  await storeSlugs.onStoreWritten(db, event.params.storeId, before, after);
});
exports.storePage = onRequest({ maxInstances: 20, memory: "256MiB" }, async (req, res) => {
  // /_og/<tienda>: la portada (o el logo) como imagen, para las tiendas que la tienen guardada embebida
  const og = String(req.path || "").match(/^\/_og\/([a-z0-9-]{2,60})/);
  if (og) {
    const c = await findStore(og[1]).catch(() => null);
    const src = c && (c.bannerUrl || c.logoUrl) || "";
    const m = src.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
    if (m) { res.set("Cache-Control", "public, max-age=3600, s-maxage=86400"); return res.status(200).type(m[1]).send(Buffer.from(m[2], "base64")); }
    if (/^https:\/\//.test(src)) return res.redirect(302, src);
    return res.status(404).send("Sin imagen");
  }
  // Desde ventra.store llega todo lo que no es una página del sitio: un archivo que no existe no es una tienda
  if (/\.[a-z0-9]{2,5}$/i.test(String(req.path || ""))) return res.status(404).send("No existe");
  if (Date.now() - tiendaHtml.at > 5 * 60 * 1000 || !tiendaHtml.html) {
    // index.html existe como archivo: el hosting lo sirve directo, sin volver a pasar por esta función
    const r = await fetch("https://ventra-9cba5-tienda.web.app/index.html");
    if (r.ok) tiendaHtml = { at: Date.now(), html: await r.text() };
  }
  let html = tiendaHtml.html;
  if (!html) return res.status(503).send("La tienda no está disponible en este momento. Probá de nuevo en un rato.");
  const slug = decodeURIComponent(String(req.path || "").replace(/^\/+|\/+$/g, "").split("/")[0] || "");
  try {
    if (slug && /^[a-z0-9-]{2,60}$/.test(slug)) {
      const c = await findStore(slug);
      if (c && c.isPublished) {
        if (c.ownerUid) { usage.track(c.ownerUid, { storeViews: 1 }); await usage.flush(); }
        const name = c.businessName || "Tienda online";
        const title = `${name} · Pedí online`;
        const desc = c.description || `Mirá la carta de ${name} y hacé tu pedido online.`;
        const src = c.bannerUrl || c.logoUrl || "";
        // Las imágenes embebidas se sirven desde /_og/<tienda> (una vista previa necesita una dirección https)
        const img = !src ? "" : /^https:\/\//.test(src) ? src : `https://tienda.ventra.store/_og/${slug}`;
        // Una sola dirección para los buscadores y las vistas previas: el link corto (o el de siempre si está reservado)
        const url = storeSlugs.publicUrl(slug);
        html = html
          .replace(/<title id="pageTitle">[^<]*<\/title>/, `<title id="pageTitle">${attr(title)}</title>`)
          .replace(/(<meta name="description" id="metaDesc" content=")[^"]*"/, `$1${attr(desc)}"`)
          .replace(/(<meta property="og:title" id="ogTitle" content=")[^"]*"/, `$1${attr(title)}"`)
          .replace(/(<meta property="og:description" id="ogDesc" content=")[^"]*"/, `$1${attr(desc)}"`)
          .replace(/(<meta property="og:image" id="ogImage" content=")[^"]*"/, `$1${attr(img)}"`)
          .replace("</head>", `<meta property="og:url" content="${attr(url)}">\n<meta property="og:site_name" content="${attr(name)}">\n<meta name="twitter:card" content="${img ? "summary_large_image" : "summary"}">\n<link rel="canonical" href="${attr(url)}">\n</head>`);
      }
    }
  } catch (err) {
    logger.warn("storePage: sin datos de la tienda", slug, err.message);
  }
  res.set("Cache-Control", "public, max-age=60, s-maxage=300");
  res.status(200).type("html").send(html);
});

// ─── Mercado Pago de cada comercio (ver mercadopago.js) ─────────────
// Secretos: firebase functions:secrets:set VENTRA_MP_CLIENT_ID
//           firebase functions:secrets:set VENTRA_MP_CLIENT_SECRET
// En la app de Mercado Pago de Ventra, "URL de redireccionamiento":
//   https://us-central1-ventra-9cba5.cloudfunctions.net/ventraMpOAuth
const mercadopago = require("./mercadopago");
const mpCreds = () => ({
  clientId: String(VENTRA_MP_CLIENT_ID.value() || "").trim(),
  clientSecret: String(VENTRA_MP_CLIENT_SECRET.value() || "").trim(),
});

// La PC (con su vinculación) conecta la cuenta, consulta el estado, y cobra con la maquinita Point
exports.ventraMpConnect = onRequest({ cors: true, secrets: [VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET], maxInstances: 20 }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado" });
  try {
    await mercadopago.connect(req, res, { uid, deviceId: String(deviceId), ...mpCreds() });
  } catch (err) {
    logger.error(`Ventra MP: error en connect (${uid})`, err);
    res.status(500).json({ error: "No se pudo consultar Mercado Pago" });
  }
});

// Link del QR y vuelta de la autorización de Mercado Pago (los abre el celular del dueño)
exports.ventraMpOAuth = onRequest({ secrets: [VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET], maxInstances: 10 }, async (req, res) => {
  if (req.method !== "GET") return res.status(405).send("Method Not Allowed");
  try {
    await mercadopago.oauth(req, res, mpCreds());
  } catch (err) {
    logger.error("Ventra MP: error en la autorización", err);
    res.status(500).send("No se pudo completar la conexión con Mercado Pago. Probá de nuevo desde Ventra.");
  }
});

// Pagos de Mercado Pago sin venta (ver mp-checks.js): cada 5 minutos se piden los pagos
// nuevos de cada cuenta conectada y se controlan los que ya tuvieron su margen. Neon se
// consulta solo si hay pagos para controlar.
const mpChecks = require("./mp-checks");
exports.ventraMpChecks = onSchedule(
  { schedule: "every 5 minutes", timeZone: notify.TZ, secrets: [VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET, NEON_DATABASE_URL], maxInstances: 1 },
  async () => {
    const found = await mercadopago.pollAccounts(mpCreds(), mpChecks.enqueue);
    const r = await mpChecks.runDue({
      getSql: () => cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim()),
      cloudSync, syncHead, notify, db,
      mpMethodsFor: mercadopago.mpMethodsFor,
    });
    if (found || r.checked) logger.info(`Ventra MP: ${found} pagos nuevos, ${r.checked} controlados, ${r.alerted || 0} avisos`);
  },
);

// Los tokens duran 180 días: cada lunes se renuevan los que están por vencer
exports.ventraMpRefreshTokens = onSchedule(
  { schedule: "0 4 * * 1", timeZone: notify.TZ, secrets: [VENTRA_MP_CLIENT_ID, VENTRA_MP_CLIENT_SECRET] },
  () => mercadopago.refreshExpiring(mpCreds()),
);

// ─── Facturación electrónica: pasarela hacia ARCA (ver fiscal.js) ───
// Secreto: firebase functions:secrets:set ARCA_CREDENTIALS --data-file <json>
//   (el JSON se arma con: node scripts/arca-credenciales.js; tiene los certificados
//    de Ventra para HOMOLOGACION y, cuando exista, PRODUCCION)
const fiscal = require("./fiscal");
const ARCA_CREDENTIALS = defineSecret("ARCA_CREDENTIALS");

// La PC (o la caja en la nube) pide la operación con su vinculación; el certificado nunca sale de acá
exports.ventraFiscal = onRequest({ secrets: [ARCA_CREDENTIALS], maxInstances: 20, timeoutSeconds: 90, memory: "256MiB" }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado", code: "NOT_LINKED" });
  try {
    const result = await fiscal.handle({
      db, admin, logger, usage, graceDays: GRACE_DAYS,
      credentialsRaw: String(ARCA_CREDENTIALS.value() || "").trim(),
    }, uid, req.body);
    await usage.flush();
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    await usage.flush();
    if (err instanceof fiscal.FiscalError) {
      if (err.status >= 500) logger.warn(`Ventra fiscal (${uid}): ${err.code} ${err.message}`);
      return res.status(err.status).json({ error: err.message, code: err.code, retryable: err.retryable });
    }
    logger.error(`Ventra fiscal: error inesperado (${uid})`, err);
    return res.status(500).json({ error: "Error del servidor de facturación de Ventra", code: "INTERNAL", retryable: true });
  }
});

// ─── IA para los comercios (ver ai.js) ───
// Pedido de WhatsApp → renglones del catálogo, y factura de compra por foto. Lo llama el
// backend de la PC vinculada; la clave de Claude queda acá.
const ai = require("./ai");
const insightsCloud = require("./insights-cloud");
// El comercio del dueño de Ventra (cuenta de ADMIN_EMAILS) usa la IA sin topes. Se recuerda 10 minutos por instancia.
const adminTenantCache = new Map();
async function isAdminTenant(uid) {
  const hit = adminTenantCache.get(uid);
  if (hit && hit.at > Date.now() - 10 * 60 * 1000) return hit.yes;
  let yes = false;
  try { yes = isAdmin(await admin.auth().getUser(uid)); } catch { /* uid que no es una cuenta: con topes */ }
  adminTenantCache.set(uid, { yes, at: Date.now() });
  return yes;
}
exports.ventraAi = onRequest({ secrets: [VENTRA_ANTHROPIC_KEY, NEON_DATABASE_URL], maxInstances: 10, timeoutSeconds: 300, memory: "512MiB" }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado", code: "NOT_LINKED" });
  try {
    let sql;
    if (req.body && req.body.kind === "agent") {
      sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
      await cloudSync.ensureSchema(sql);
      // Sin datos de este comercio en la nube (PC sin sincronizar): la PC usa la versión anterior
      if (!(await insightsCloud.lastSync(sql, uid))) return res.status(409).json({ error: "Sin datos en la nube", code: "NO_CLOUD_DATA" });
      const acc = await db.collection("ventra_accounts").doc(uid).get();
      req.body.plan = acc.exists ? acc.data().plan || null : null;
      req.body.info = await insightsCloud.storeInfo(sql, uid).catch(() => ({}));
    }
    const unlimited = await isAdminTenant(uid);
    // bucket: las muestras de boletas (invoice-samples.js), solo con su interruptor prendido
    const out = await ai.handle({ db, logger, sql, apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim(), unlimited, bucket: admin.storage().bucket() }, uid, req.body);
    return res.status(200).json({ ok: true, ...out });
  } catch (err) {
    if (err instanceof ai.AiError) return res.status(err.status).json({ error: err.message, code: err.code });
    logger.error(`Ventra IA: error inesperado (${uid})`, err);
    return res.status(500).json({ error: "Error de la IA de Ventra", code: "INTERNAL" });
  }
});

// ─── El dueño (y sus encargados) le pregunta a Ventra por WhatsApp (ver wa-owner.js) ───
// La app pide el código para vincular el teléfono (con la vinculación del equipo); el webhook
// de WhatsApp deja cada pregunta en ventra_wa_owner_inbox y ventraWaOwnerInbox la contesta.
const waOwner = require("./wa-owner");
const speech = require("./speech-to-text");
exports.ventraWaOwner = onRequest({ maxInstances: 10, timeoutSeconds: 30 }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret, action } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado", code: "NOT_LINKED" });
  // Quién pide (lo dice el backend de la PC según la sesión): el dueño o un encargado
  const who = { userId: String(req.body.userId || "") || null, role: req.body.role === "SUPERVISOR" ? "SUPERVISOR" : "ADMIN", name: String(req.body.userName || "").slice(0, 60) || null };
  try {
    if (action === "status") return res.status(200).json(await waOwner.status(db, uid, who));
    if (action === "code") return res.status(200).json(await waOwner.linkCode(db, uid, who));
    if (action === "unlink") return res.status(200).json(await waOwner.unlink(db, uid, who, req.body.target));
    if (action === "summary") return res.status(200).json(await waOwner.setSummary(db, uid, who, req.body.summary));
    if (action === "supervisors" && who.role === "ADMIN") return res.status(200).json(await waOwner.setSupervisors(db, uid, !!req.body.allowed));
    return res.status(400).json({ error: "Acción inválida" });
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message });
    logger.error(`Ventra WhatsApp del dueño (${uid}): error`, err);
    return res.status(500).json({ error: "No se pudo completar" });
  }
});

// 2 GiB y 5 minutos: arma imágenes de promos con Chromium (promo-images/render.js)
exports.ventraWaOwnerInbox = onDocumentCreated({
  document: "ventra_wa_owner_inbox/{msgId}", secrets: [VENTRA_ANTHROPIC_KEY, VENTRA_WA_TOKEN, NEON_DATABASE_URL, CLOUD_HOST_SECRET],
  memory: "2GiB", cpu: 1, timeoutSeconds: 300, maxInstances: 10, retry: false,
}, async (event) => {
  if (!event.data) return;
  // El despertador (ventraWaWarm): solo mantiene la función lista; no toca Neon (que se duerma)
  if (event.data.data().type === "warm") { await event.data.ref.delete().catch(() => {}); return; }
  const token = String(VENTRA_WA_TOKEN.value() || "").trim();
  if (!whatsapp.configured(token)) return;
  const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
  await cloudSync.ensureSchema(sql);
  // Red de seguridad: si algo se cuelga, la función se corta a los 300 s sin decir nada y el dueño
  // queda esperando. A los 270 s se le avisa igual (processInbox ya ataja y avisa los errores).
  const item = event.data.data();
  let timer = null;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), 270000); });
  const work = waOwner.processInbox(db, item, {
    ai, aiDeps: { db, logger, sql, apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim() }, isUnlimited: isAdminTenant,
    sql, logger, send: (to, text) => whatsapp.sendText(token, to, text),
    sendButtons: (to, text, buttons) => whatsapp.sendButtons(token, to, text, buttons),
    sendImage: (to, link, caption) => whatsapp.sendImage(token, to, link, caption),
    sendList: (to, text, button, sections) => whatsapp.sendList(token, to, text, button, sections),
    download: (mediaId) => whatsapp.downloadMedia(token, mediaId),
    bucket: admin.storage().bucket(),
    // Operaciones del sistema en la caja en la nube del comercio (ventra-api + apps/cloud-host/bot-gateway.js)
    ventraApi: String(CLOUD_HOST_SECRET.value() || "").trim() ? require("./ventra-api").client({ secret: String(CLOUD_HOST_SECRET.value()).trim() }) : null,
    afterWrite: (uid, head, gen) => syncHead.afterWrite(uid, head, gen),
    // Notas de voz: se bajan de Meta y se pasan a texto (Google Speech-to-Text del proyecto)
    transcribe: async (mediaId, mime, uid) => {
      const buf = await whatsapp.downloadMedia(token, mediaId);
      if (!buf) return null;
      const out = await speech.transcribeAudio(buf, { logger, label: "WhatsApp del dueño" });
      if (out && out.seconds) usage.track(uid, { waAudioSeconds: out.seconds });
      return out;
    },
  });
  const outcome = await Promise.race([work.then(() => "ok", (err) => { logger.error("Bandeja del WhatsApp del dueño", err); return "error"; }), late]);
  clearTimeout(timer);
  if (outcome !== "ok" && item.from) {
    if (outcome === "late") logger.error(`Bandeja del WhatsApp del dueño: tardó más de 270 s (${item.uid}, ${item.type})`);
    await whatsapp.sendText(token, item.from, outcome === "late"
      ? "Esto está tardando más de lo normal y no lo pude terminar. Probá de nuevo en un rato, por favor."
      : "No pude responderte ahora. Probá de nuevo en un rato.").catch(() => {});
  }
  await usage.flush();
  await event.data.ref.delete().catch(() => {});
});

/**
 * Mantiene despiertas la entrada del WhatsApp y la bandeja del dueño (de 7 a 2 h): sin esto, el
 * primer mensaje después de un rato tarda ~5 s más en arrancar. No despierta Neon.
 */
exports.ventraWaWarm = onSchedule({ schedule: "*/10 0-1,7-23 * * *", timeZone: notify.TZ }, async () => {
  await Promise.allSettled([
    db.collection("ventra_wa_owner_inbox").doc(`warm_${Date.now()}`).set({ type: "warm", at: Date.now() }),
    fetch("https://us-central1-ventra-9cba5.cloudfunctions.net/agendaWaHook", { method: "GET" }),
  ]);
});

/** Resumen del día por WhatsApp, a la hora que pidió cada uno ("RESUMEN A LAS 21") */
exports.ventraWaDailySummary = onSchedule({ schedule: "0 * * * *", timeZone: notify.TZ, secrets: [VENTRA_WA_TOKEN, NEON_DATABASE_URL] }, async () => {
  const token = String(VENTRA_WA_TOKEN.value() || "").trim();
  if (!whatsapp.configured(token)) return;
  const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
  const sent = await waOwner.dailySummaries(db, {
    sql, logger, track: (uid, fields) => usage.track(uid, fields),
    sendText: (to, text) => whatsapp.sendText(token, to, text),
    sendTemplate: (to, template, params) => whatsapp.sendTemplate(token, to, template, params),
  });
  await usage.flush();
  if (sent) logger.info(`Resumen por WhatsApp: ${sent} enviados`);
});

/**
 * Lo que la IA no supo responder en la semana, agrupado: queda en ventra_ai_misses_weekly/{día}
 * para revisarlo y sumar las consultas que faltan. Los registros sueltos se borran a los 60 días.
 */
/** Lecciones de proveedores a prueba: con y sin, sobre boletas confirmadas (lesson-trials.js) */
async function runLessonTrials(opts = {}) {
  const key = String(VENTRA_ANTHROPIC_KEY.value() || "").trim();
  if (!key) return { spentUsd: 0, report: [], note: "Sin clave de la IA" };
  return require("./lesson-trials").run({ db, bucket: admin.storage().bucket(), client: ai.anthropicClient({ apiKey: key, maxRetries: 2, timeout: 180 * 1000 }), ai, logger }, opts);
}
exports.ventraLessonTrialsWeekly = onSchedule({ schedule: "0 10 * * 1", timeZone: notify.TZ, secrets: [VENTRA_ANTHROPIC_KEY], timeoutSeconds: 540, memory: "1GiB" }, async () => {
  const r = await runLessonTrials().catch((err) => { logger.warn(`Lecciones a prueba: ${err.message}`); return null; });
  if (r) logger.info(`Lecciones a prueba: US$ ${r.spentUsd}, ${r.report.filter((x) => x.decision).length} probadas`);
});

exports.ventraAiMissesWeekly = onSchedule({ schedule: "0 9 * * 1", timeZone: notify.TZ, secrets: [VENTRA_ANTHROPIC_KEY], timeoutSeconds: 300 }, async () => {
  const since = Date.now() - 7 * 86400000;
  const snap = await db.collection("ventra_ai_misses").where("at", ">=", since).get();
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  const groups = new Map();
  snap.forEach((d) => {
    const m = d.data();
    const k = norm(m.question).slice(0, 80);
    const g = groups.get(k) || { question: m.question, count: 0, reasons: [], plans: [] };
    g.count++;
    for (const r of m.reasons || []) if (g.reasons.length < 3 && !g.reasons.includes(r)) g.reasons.push(r);
    if (m.plan && !g.plans.includes(m.plan)) g.plans.push(m.plan);
    groups.set(k, g);
  });
  const week = new Date().toLocaleDateString("en-CA", { timeZone: notify.TZ });
  await db.collection("ventra_ai_misses_weekly").doc(week).set({ total: snap.size, top: [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 50), at: Date.now() });
  const old = await db.collection("ventra_ai_misses").where("at", "<", Date.now() - 60 * 86400000).limit(400).get();
  await Promise.all(old.docs.map((d) => d.ref.delete()));
  logger.info(`IA: ${snap.size} preguntas sin respuesta esta semana (${groups.size} distintas)`);
  // Propuestas de arreglo para aprobar en el admin (nada cambia en el bot sin aprobarlo)
  try { await runAiReview([...groups.values()].sort((a, b) => b.count - a.count)); } catch (err) { logger.warn(`Revisión de la IA: ${err.message}`); }
});

/** Una IA lee lo que el bot no supo responder y propone arreglos (ai-review.js). groups: de la semana o, sin pasarlos, de los últimos 7 días */
async function runAiReview(groups) {
  const review = require("./ai-review");
  if (!groups) {
    const snap = await db.collection("ventra_ai_misses").where("at", ">=", Date.now() - 7 * 86400000).get();
    const map = new Map();
    snap.forEach((d) => {
      const m = d.data();
      const k = String(m.question || "").toLowerCase().trim().slice(0, 80);
      const g = map.get(k) || { question: m.question, count: 0, reasons: [] };
      g.count++;
      for (const r of m.reasons || []) if (g.reasons.length < 3 && !g.reasons.includes(r)) g.reasons.push(r);
      map.set(k, g);
    });
    groups = [...map.values()].sort((a, b) => b.count - a.count);
  }
  if (!groups.length) return { proposals: [], note: "No hubo preguntas sin respuesta esta semana" };
  const SDK = require("@anthropic-ai/sdk");
  const client = new (SDK.default || SDK)({ apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim(), maxRetries: 2, timeout: 240000 });
  const guide = require("fs").readFileSync(require("path").join(__dirname, "chat", "ventra-ayuda.md"), "utf8");
  const known = await review.knowledge(db, 0).catch(() => []);
  const { proposals } = await review.propose(client, groups, guide, known);
  const all = await review.saveProposals(db, proposals);
  return { proposals: all };
}

// ─── Catálogo compartido de códigos de barras (ver barcodes.js) ───
const barcodes = require("./barcodes");
exports.ventraBarcodes = onRequest({ maxInstances: 20, timeoutSeconds: 30, memory: "256MiB" }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret, action } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado", code: "NOT_LINKED" });
  try {
    if (action === "get") return res.status(200).json(await barcodes.get(db, req.body.barcodes));
    if (action === "confirm") return res.status(200).json(await barcodes.confirm(db, uid, req.body.items));
    // Foto guardada en la caja (catálogo PDF): la nube la guarda y vota con su enlace
    if (action === "share") return res.status(200).json(await barcodes.share(db, admin.storage().bucket(), uid, req.body.items));
    // Mapa compartido código del proveedor → código de barras (supplier-codes.js, tanda 3 de boletas)
    if (action === "supplierGet") return res.status(200).json(await require("./supplier-codes").get(db, uid, req.body.cuit, req.body.codes));
    if (action === "supplierConfirm") return res.status(200).json(await require("./supplier-codes").confirm(db, uid, req.body.cuit, req.body.items));
    // Productos nuevos de una boleta sin código de barras: buscar el código por nombre (tanda 7.1, siempre sugerencia)
    if (action === "searchName") return res.status(200).json(await barcodes.search(db, req.body.names));
    return res.status(400).json({ error: "Acción inválida" });
  } catch (err) {
    logger.error(`Ventra códigos (${uid}): error`, err);
    return res.status(500).json({ error: "Error del catálogo compartido" });
  }
});

// ─── Catálogo inicial por rubro: los más vendidos de cada rubro (ver catalog-initial.js) ───
const catalogInitial = require("./catalog-initial");
exports.ventraInitialCatalog = onRequest({ maxInstances: 10, timeoutSeconds: 30, memory: "256MiB" }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { deviceId, deviceSecret, rubro } = req.body || {};
  const uid = await deviceTenant(deviceId, deviceSecret);
  if (!uid) return res.status(401).json({ error: "Equipo no vinculado", code: "NOT_LINKED" });
  try {
    return res.status(200).json(await catalogInitial.get(db, rubro));
  } catch (err) {
    logger.error(`Catálogo inicial (${uid}): error`, err);
    return res.status(500).json({ error: "No se pudo leer el catálogo inicial" });
  }
});
// Se recalcula cada lunes de madrugada: entran los rubros nuevos y salen los códigos que ya no se venden
exports.ventraInitialCatalogBuild = onSchedule({ schedule: "30 4 * * 1", timeZone: notify.TZ, secrets: [NEON_DATABASE_URL], timeoutSeconds: 300, memory: "512MiB" }, async () => {
  const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
  const summary = await catalogInitial.build(sql, db);
  logger.info("Catálogo inicial recalculado", summary);
});

// ─── Instagram de Ventra atendido solo (ver instagram.js) ───
// Mensajes directos por webhook, comentarios y publicaciones aprobadas desde la tarea programada.
// La conexión (token de Instagram) se hace desde ventra.store/instagram; sin conectar, nada se manda.
const instagram = require("./instagram");
exports.ventraIgHook = onRequest({ maxInstances: 5, memory: "256MiB", secrets: [VENTRA_WA_APP_SECRET] }, (req, res) =>
  instagram.hook(db, req, res, { appSecret: String(VENTRA_WA_APP_SECRET.value() || "").trim() })
    .catch((err) => { logger.error("Instagram: error en el webhook", err); if (!res.headersSent) res.status(500).end(); }));

exports.ventraIgInbox = onDocumentCreated({
  document: "ventra_ig_inbox/{itemId}", secrets: [VENTRA_ANTHROPIC_KEY, VENTRA_RESEND_KEY], memory: "512MiB", timeoutSeconds: 180, maxInstances: 5,
}, async (event) => {
  if (!event.data) return;
  // notify: si deja su WhatsApp o quiere comprar, aviso al celular y mail al dueño (adminNotify)
  await instagram.processInbox(db, event.data, { apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim(), notify: adminNotify })
    .catch((err) => logger.error("Instagram: error procesando", event.params.itemId, err));
});

// Ventra Conecta (conecta/): lo que entró de los canales de cada comercio. Avisa al celular del dueño del comercio.
const conecta = require("./conecta");
/** Aviso al celular del dueño de un comercio con Conecta */
const conectaNotify = (uid, msg) => notify.sendToAccount(db, uid, "conecta", { title: msg.title, body: msg.body, url: "/#/inicio", tag: `conecta-${msg.convId || "x"}` });
exports.ventraConectaInbox = onDocumentCreated({
  document: "ventra_conecta_inbox/{itemId}", secrets: [VENTRA_ANTHROPIC_KEY, NEON_DATABASE_URL], memory: "512MiB", timeoutSeconds: 180, maxInstances: 10,
}, async (event) => {
  if (!event.data) return;
  await conecta.processInbox(db, event.data, {
    apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim(),
    notify: conectaNotify,
    // La IA busca en todos los productos de la caja (conecta/catalog.js)
    getSql: () => cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim()),
    // Fotos que manda el cliente: quedan en la charla (conecta/engine.js)
    bucket: admin.storage().bucket(),
  }).catch((err) => logger.error("Conecta: error procesando", event.params.itemId, err));
});

// Cada mañana, los interesados del día anterior al WhatsApp del dueño (ver ig-digest.js)
exports.ventraIgMorning = onSchedule({
  schedule: "30 8 * * *", timeZone: "America/Argentina/Buenos_Aires", memory: "256MiB", timeoutSeconds: 120, maxInstances: 1, secrets: [VENTRA_WA_TOKEN, VENTRA_RESEND_KEY],
}, async () => {
  const token = String(VENTRA_WA_TOKEN.value() || "").trim();
  const ownerUids = (await Promise.all(support.ALERT_EMAILS.map((e) => admin.auth().getUserByEmail(e).then((u) => u.uid, () => null)))).filter(Boolean);
  const r = await require("./ig-digest").run(db, {
    ownerUids, notify: adminNotify, logger,
    sendText: whatsapp.configured(token) ? (to, text) => whatsapp.sendText(token, to, text) : null,
    sendTemplate: whatsapp.configured(token) ? (to, name, params) => whatsapp.sendTemplate(token, to, { name, lang: "es_AR" }, params) : null,
  });
  logger.info("Instagram: resumen de la mañana", r);
});

exports.ventraIgTick = onSchedule({
  schedule: "every 5 minutes", timeZone: "America/Argentina/Buenos_Aires", memory: "256MiB", timeoutSeconds: 300, maxInstances: 1, secrets: [VENTRA_RESEND_KEY],
}, async () => {
  // El video del reel reusado se pide recién cuando le toca salir (el de Instagram vence)
  await social.prepareDue(db, { bucket: admin.storage().bucket() }).catch((err) => logger.warn("Redes: preparar reels", err.message));
  const r = await instagram.tick(db, { notify: adminNotify });
  if (!r.skipped) logger.info("Instagram: vuelta", r);
  // Conecta de los comercios (tokens y comentarios de cada uno): si falla, lo de Ventra ya pasó
  // (y el recordatorio al dueño de las charlas que esperan una persona hace más de 2 horas)
  const stores = await conecta.tick(db, { notify: conectaNotify }).catch((err) => { logger.warn("Conecta: vuelta", err.message); return "error"; });
  if (stores && Object.keys(stores).length) logger.info("Conecta: vuelta", stores);
  // Facebook y Threads van aparte: si fallan, Instagram sigue igual (y al revés)
  const cross = await social.crossPost(db, { notify: adminNotify }).catch((err) => { logger.warn("Redes: Facebook/Threads", err.message); return "error"; });
  if (cross !== "nada") logger.info("Redes: Facebook/Threads", cross);
});

// Conecta: lo que hace el comercio desde su app (contestar, notas, asignar, ajustes, ensayo). POST { storeId, action, actor, ... }
// Solo la cuenta del dueño del comercio (todos sus equipos entran con ella); actor = quién usa la caja (ver conecta/owner.js).
exports.ventraConecta = onRequest({ cors: true, invoker: "public", maxInstances: 10, memory: "512MiB", timeoutSeconds: 120, secrets: [VENTRA_ANTHROPIC_KEY, NEON_DATABASE_URL] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  try {
    const m = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
    if (!m) return res.status(401).json({ error: "Falta la sesión" });
    const tok = await admin.auth().verifyIdToken(m[1]);
    // Panel de Ventra: cuentas de la IA por comercio y tope de cada uno (conecta/budget.js)
    const adminAct = String((req.body || {}).action || "");
    if (adminAct === "adminEconomics" || adminAct === "adminCap") {
      if (!isAdmin(tok)) return res.status(403).json({ error: "Sin acceso" });
      const budget = require("./conecta/budget");
      if (adminAct === "adminCap") await budget.setCap(db, String(req.body.storeId || ""), req.body.usd, tok.email);
      const fx = await require("./usage").fetchDollar().catch(() => null);
      return res.status(200).json(await budget.report(db, { dollar: (fx && fx.tarjeta) || 2150 }));
    }
    const storeId = String((req.body || {}).storeId || "");
    const only = () => res.status(403).json({ error: "Esta cuenta no puede ver los mensajes de ese comercio" });
    if (tok.vStaff || tok.vDesk || !storeId || storeId.includes("/")) return only();
    const store = (await db.collection("ventra_stores").doc(storeId).get()).data();
    if (!store || store.ownerUid !== tok.uid) return only();
    const out = await require("./conecta/owner").ownerAction(db, storeId, req.body || {}, {
      apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim(),
      // Lo que la IA sabe del comercio (conecta/profile.js): los precios de la caja salen de Neon
      sql: () => cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim()),
      // Aviso al dueño cuando la IA llega al 80% o al tope del mes (conecta/budget.js)
      notify: conectaNotify,
      // Fotos de las publicaciones que arma el dueño a mano (conecta/studio.js)
      bucket: admin.storage().bucket(),
    });
    return res.status(200).json(out);
  } catch (err) {
    if (err && err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message });
    logger.error("Conecta: error en la app", err);
    return res.status(err && err.status ? err.status : 500).json({ error: err && err.status ? err.message : "No se pudo completar. Probá de nuevo." });
  }
});

// Conecta: publicaciones e historias automáticas de los comercios (conecta/posts.js).
// Cada 5 min: primero publica lo aprobado que ya llegó a su hora; después arma lo que falta a quien pidió
// "Armar ahora" o lleva 6 h sin vuelta. 2 GiB porque las imágenes se dibujan con Chromium.
exports.ventraConectaPosts = onSchedule({
  schedule: "every 5 minutes", timeZone: "America/Argentina/Buenos_Aires", memory: "2GiB", timeoutSeconds: 540, maxInstances: 1,
  secrets: [VENTRA_ANTHROPIC_KEY, NEON_DATABASE_URL],
}, async () => {
  const posts = require("./conecta/posts");
  const pub = await posts.publishDue(db, { advance: instagram.advance, logger }).catch((err) => { logger.warn("Conecta: publicar", err.message); return "error"; });
  if (pub !== "nada") logger.info("Conecta: publicaciones", pub);
  const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
  // Lo que la IA sabe de cada comercio (caja, tienda online, agenda), al día cada 6 h (conecta/profile.js)
  const prof = await posts.refreshProfiles(db, { sql, promo: require("./promo-images"), logger }).catch((err) => { logger.warn("Conecta: perfiles", err.message); return {}; });
  if (Object.keys(prof).length) logger.info("Conecta: perfiles al día", prof);
  const r = await posts.plan(db, {
    apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim(),
    sql,
    bucket: admin.storage().bucket(),
    promo: require("./promo-images"),
    brand: require("./promo-images/brand"),
    logger,
    notify: conectaNotify,
  }).finally(() => require("./promo-images/render").close());
  if (Object.keys(r).length) logger.info("Conecta: publicaciones armadas", r);
});

// Conecta: vuelta del "Conectar con un toque" de Instagram y de Facebook (la dirección tiene que estar cargada en Meta)
const conectaConnect = (chId, label) => onRequest({ maxInstances: 5, memory: "256MiB" }, async (req, res) => {
  const pagina = require("./conecta/connect-page");
  res.set("Cache-Control", "no-store");
  try {
    if (req.query.error) throw Object.assign(new Error(`No diste permiso en ${label}. Si fue sin querer, volvé a tocar Conectar desde Ventra.`), { status: 400 });
    const r = await conecta.connectCallback(db, chId, req.query || {});
    return res.status(200).send(pagina.result(label, r));
  } catch (err) {
    if (!(err && err.status && err.status < 500)) logger.error(`Conecta: no se pudo conectar ${label}`, err);
    return res.status(200).send(pagina.failure(label, err));
  }
});
exports.ventraIgConnect = conectaConnect("ig", "Instagram");
exports.ventraFbConnect = conectaConnect("fb", "Facebook");

// ─── Plan semanal de redes (ver social.js) ───
// Todos los días a las 9: si pasaron 6,5 días del último plan, Claude arma la semana (carruseles con
// capturas reales y el reel que mejor funcionó) para IG, Facebook y Threads. Si falla, queda el plan
// anterior, avisa al admin y mañana reintenta. 2 GiB: las láminas se dibujan con Chromium.
const social = require("./social");
const socialDeps = () => ({
  apiKey: String(VENTRA_ANTHROPIC_KEY.value() || "").trim(),
  bucket: admin.storage().bucket(),
  render: require("./promo-images/render").render,
  notify: adminNotify,
});
exports.ventraSocialPlan = onSchedule({
  schedule: "0 9 * * *", timeZone: "America/Argentina/Buenos_Aires", memory: "2GiB", timeoutSeconds: 540, maxInstances: 1, secrets: [VENTRA_ANTHROPIC_KEY],
}, async () => {
  try {
    const r = await social.dailyPlan(db, socialDeps());
    logger.info("Redes: plan", r.skipped || `${r.created} publicaciones`);
  } catch (err) {
    logger.error("Redes: no se armó la semana", err);
  } finally {
    await require("./promo-images/render").close();
  }
});

// 512 MiB trae el doble de procesador: el panel arranca en frío bastante más rápido
// 2 GiB y 9 min por "Armar la semana ahora" (Claude + Chromium); lo demás del panel tarda lo mismo
exports.ventraInstagram = onRequest({ cors: VENTRA_ORIGINS, memory: "2GiB", timeoutSeconds: 540, maxInstances: 5, secrets: [VENTRA_ANTHROPIC_KEY] }, async (req, res) => {
  const user = await verifyUser(req);
  if (!isAdmin(user)) return res.status(403).json({ error: "Sin acceso" });
  try {
    if (req.method === "GET") {
      const key = String(VENTRA_ANTHROPIC_KEY.value() || "").trim();
      const [ig, redes] = await Promise.all([instagram.overview(db, { aiReady: key.startsWith("sk-ant-") }), social.overview(db)]);
      return res.status(200).json({ ...ig, social: redes });
    }
    if (req.method !== "POST") return res.status(405).end();
    const isSocial = /^social/.test(String((req.body || {}).action || ""));
    const isStore = /^store/.test(String((req.body || {}).action || ""));
    const out = isSocial ? await social.adminAction(db, req.body || {}, user, socialDeps()).finally(() => require("./promo-images/render").close())
      : isStore ? await conecta.adminAction(db, req.body || {}, user)
      : await instagram.adminAction(db, req.body || {}, user);
    await db.collection("ventra_admin_log").add({
      admin: user.email, action: `instagram.${(req.body || {}).action}`, id: String((req.body || {}).id || ""), at: admin.firestore.FieldValue.serverTimestamp(),
    });
    return res.status(200).json(out);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("Instagram: error en el panel", err);
    return res.status(500).json({ error: "No se pudo completar" });
  }
});

// ─── Consultorio de nutrición: portal del paciente y aviso de controles (ver nutri-portal.js) ───
const nutriPortal = require("./nutri-portal");

// tienda.ventra.store/paciente#<token>: el paciente ve su plan y su evolución, y manda la ficha previa
exports.nutriPortal = onRequest({ cors: true, maxInstances: 10, memory: "256MiB" }, (req, res) =>
  nutriPortal.handle(db, req, res, { notifyOwner: (uid, msg, storeId) => notify.sendToAccount(db, uid, "nutri", msg, { storeId }) }));

// A las 9: a cada nutricionista, los controles de mañana y pasado que todavía no recordó
exports.nutriControlReminders = onSchedule({ schedule: "0 9 * * *", timeZone: notify.TZ }, async () => {
  const due = await nutriPortal.controlsDue(db);
  for (const { ownerUid, storeId, list } of due) {
    await notify.sendToAccount(db, ownerUid, "nutri", nutriPortal.controlsMessage(list), { storeId }).catch((err) => logger.warn("nutriControlReminders", ownerUid, err.message));
  }
  logger.info(`nutriControlReminders: ${due.length} consultorios avisados`);
});

// ─── Mails a quienes entraron con Google y no compraron un plan (ver signup-emails.js) ───
// Bienvenida, y recordatorios a los días 1, 3 y 7; se corta al pagar o con la baja.
const signupEmails = require("./signup-emails");
// También el aviso de pago a las cuentas en período de gracia (mail, y WhatsApp con plantilla aprobada).
exports.ventraSignupEmails = onSchedule({ schedule: "every 15 minutes", timeZone: notify.TZ, secrets: [VENTRA_RESEND_KEY, VENTRA_WA_TOKEN] }, async () => {
  const apiKey = String(VENTRA_RESEND_KEY.value() || "").trim();
  const r = await signupEmails.signupEmailsRun(db, { apiKey, admin, logger, listUsers: listAuthUsersWithEmail, exclude: ADMIN_EMAILS });
  if (r.sent || r.failed || r.skipped) logger.info(`Mails sin plan: ${r.skipped || `${r.sent} enviado(s), ${r.failed} con error, ${r.candidates} sin plan`}`);
  const waToken = String(VENTRA_WA_TOKEN.value() || "").trim();
  const g = await signupEmails.graceEmailsRun(db, {
    apiKey, admin, logger, exclude: ADMIN_EMAILS,
    sendWaTemplate: whatsapp.configured(waToken) ? (to, template, params) => whatsapp.sendTemplate(waToken, to, template, params) : null,
  });
  if (g.sent || g.failed) logger.info(`Avisos de gracia: ${g.sent} enviado(s) (${g.wa} por WhatsApp), ${g.failed} con error, ${g.inGrace} en gracia`);
  // Eligió plan y no terminó de cargar la tarjeta: un mail "te quedó a un paso"
  const pago = await signupEmails.pagoRun(db, { apiKey, admin, logger, exclude: ADMIN_EMAILS })
    .catch((err) => { logger.warn("Mail de pago a medias", err.message); return { error: err.message }; });
  if (pago.sent || pago.failed) logger.info(`Pago a medias: ${pago.sent} enviado(s), ${pago.failed} con error, ${pago.pending} pendientes`);
  const now = Date.now();
  await signupEmails.saveRun(db, admin, now, r, g, { pago });
  // Una vez por día (pasada de las 4) se borran los registros viejos de envíos
  if (new Date(now - 3 * 3600e3).getUTCHours() === 4 && new Date(now).getUTCMinutes() < 15) await signupEmails.pruneLog(db, admin, now).catch(() => {});
});
// Link "Darme de baja" de esos mails (y la baja con un toque de Gmail/Outlook)
exports.ventraEmailBaja = onRequest({ maxInstances: 5, memory: "128MiB", secrets: [VENTRA_RESEND_KEY] }, (req, res) =>
  signupEmails.handleUnsub(db, req, res, { secret: String(VENTRA_RESEND_KEY.value() || "").trim(), admin }));

// ─── Mails a los clientes que pagan (ver account-emails.js) ───
// Comprobante y bienvenida al pagar, cobro rechazado, PC nueva, cambio de plan, aviso antes del cobro,
// ayuda si no arrancó, "volvé" y el resumen del mes. Todos se ven en el admin (Mails automáticos).
const accountEmails = require("./account-emails");
const { onDocumentUpdated } = require("firebase-functions/v2/firestore");
const mailDeps = (extra = {}) => {
  const apiKey = String(VENTRA_RESEND_KEY.value() || "").trim();
  return { apiKey, admin, logger, exclude: ADMIN_EMAILS, plans: VENTRA_PLANS, unsub: (uid, list) => signupEmails.unsubLink(apiKey, uid, list), ...extra };
};
const docData = (snap) => (snap && snap.exists ? snap.data() : null);

exports.ventraPaymentEmail = onDocumentCreated({ document: "ventra_accounts/{uid}/payments/{paymentId}", secrets: [VENTRA_RESEND_KEY] }, async (event) => {
  const payment = docData(event.data);
  if (payment) await accountEmails.onPayment(db, mailDeps(), { uid: event.params.uid, paymentId: event.params.paymentId, payment });
});
exports.ventraPaymentIssueEmail = onDocumentCreated({ document: "ventra_accounts/{uid}/payment_issues/{issueId}", secrets: [VENTRA_RESEND_KEY, VENTRA_WA_TOKEN] }, async (event) => {
  const issue = docData(event.data);
  if (!issue) return;
  const { uid, issueId } = event.params;
  // Queda a la vista en la cuenta: Mi cuenta ofrece "Pagar este mes ahora" y el admin muestra el motivo
  // (débito pausado: la cuenta ya dice "paused" y no se pisa el motivo del rechazo)
  if (issue.status !== "paused") await db.collection("ventra_accounts").doc(uid).set({
    lastPaymentIssue: { id: String(issueId), status: issue.status || "rejected", detail: issue.detail || null, amount: issue.amount || null, at: issue.at || admin.firestore.FieldValue.serverTimestamp() },
  }, { merge: true }).catch((err) => logger.warn(`Ventra: no se anotó el rechazo en la cuenta ${uid}`, err.message));
  await accountEmails.onPaymentIssue(db, mailDeps(), { uid, issueId, issue });
  await paymentIssueNotices(uid, issue).catch((err) => logger.warn(`Ventra: avisos del rechazo de ${uid}`, err.message));
});

/**
 * Aviso del cobro rechazado al celular del dueño: notificación de la app y WhatsApp a los teléfonos
 * del dueño vinculados al bot. WhatsApp: mensaje común si escribió en las últimas 24 h (regla de
 * Meta); si no, la plantilla de gracia cuando esté aprobada (signup-emails.js GRACE_WA_TEMPLATE).
 */
async function paymentIssueNotices(uid, issue) {
  const link = "https://ventra.store/cuenta.html?pagar=1";
  const risk = /high_risk/.test(String(issue.detail || ""));
  const paused = issue.status === "paused";
  await notify.sendToAccount(db, uid, "billing", {
    title: paused ? "Tu débito automático quedó pausado" : "No pudimos cobrar tu plan de Ventra",
    body: paused ? "Mercado Pago ya no va a intentar cobrar tu plan de Ventra. Tocá para dejarlo al día." : (risk ? "Mercado Pago frenó el cobro de tu tarjeta por seguridad." : "Mercado Pago rechazó el cobro de tu tarjeta.") + " Tocá para pagar este mes con tu cuenta de Mercado Pago u otra tarjeta.",
    url: link, tag: "billing",
  }).catch(() => {});
  const token = String(VENTRA_WA_TOKEN.value() || "").trim();
  if (!whatsapp.configured(token)) return;
  const phones = await db.collection("ventra_wa_owners").where("uid", "==", uid).get();
  const acc = (await db.collection("ventra_accounts").doc(uid).get()).data() || {};
  const amount = issue.amount ? ` de ${Math.round(Number(issue.amount)).toLocaleString("es-AR")}` : "";
  const hi = `Hola${acc.name ? ` ${String(acc.name).split(" ")[0]}` : ""}. `;
  const text = paused
    ? `${hi}Mercado Pago pausó el débito automático de tu plan de Ventra${amount}: ya no va a intentar cobrarlo solo.\n\nEntrá acá para dejarlo al día: ${link}`
    : `${hi}Mercado Pago no pudo cobrar tu plan de Ventra${amount}${risk ? " (lo frenó su control de seguridad, no es falta de saldo)" : ""}.\n\nPodés pagar este mes ahora con el dinero de tu cuenta de Mercado Pago u otra tarjeta: ${link}\n\nMientras tanto Ventra sigue funcionando normal.`;
  for (const d of phones.docs) {
    const o = d.data();
    if (o.role === "SUPERVISOR") continue;
    const lastIn = o.lastInboundAt && o.lastInboundAt.toMillis ? o.lastInboundAt.toMillis() : Number(o.lastInboundAt) || 0;
    try {
      if (Date.now() - lastIn < 23.5 * 3600e3) await whatsapp.sendText(token, d.id, text);
      else if (signupEmails.GRACE_WA_TEMPLATE.enabled) await whatsapp.sendTemplate(token, d.id, signupEmails.GRACE_WA_TEMPLATE, signupEmails.graceWaParams(acc, Date.now()));
      else continue;
      logger.info(`Ventra: aviso de cobro rechazado por WhatsApp a ${uid} (•••• ${d.id.slice(-4)})`);
    } catch (err) {
      logger.warn(`Ventra: no salió el WhatsApp del rechazo a ${uid}`, err.message);
    }
  }
}

/**
 * "Pagar este mes ahora" desde Mi cuenta (month-payment.js). POST, con la sesión de Google:
 *   { action: "status" }  → { eligible, reason, amount, planName, issue }
 *   { action: "create" }  → { initPoint } link de Checkout Pro (dinero en cuenta, otra tarjeta…)
 *   { action: "resume" } → reactiva el débito que Mercado Pago pausó → { resumed, nextPayment }
 *   { action: "check", paymentId } → vuelta de Mercado Pago: acredita si ya está aprobado
 */
exports.ventraPayMonth = onRequest({ cors: VENTRA_ORIGINS, secrets: [VENTRA_MP_ACCESS_TOKEN, VENTRA_RESEND_KEY] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const user = await verifyUser(req);
  if (!user || !user.email) return res.status(401).json({ error: "Iniciá sesión" });
  const { action, paymentId } = req.body || {};
  const ref = db.collection("ventra_accounts").doc(user.uid);
  const acc = (await ref.get()).data();
  if (!acc) return res.status(404).json({ error: "No encontramos tu cuenta" });
  const token = String(VENTRA_MP_ACCESS_TOKEN.value() || "").trim();
  try {
    if (action === "check") {
      const id = String(paymentId || "").replace(/[^0-9]/g, "");
      if (!id) return res.status(400).json({ error: "Falta el pago" });
      const p = await mpPaymentGet(id, token);
      if (monthPayment.uidOfRef(p.external_reference) !== user.uid) return res.status(404).json({ error: "Ese pago no es de tu cuenta" });
      const r = await creditMonthPayment(p, token);
      const fresh = (await ref.get()).data() || {};
      return res.status(200).json({ status: p.status, credited: !!(r && r.credited), paidUntil: fresh.paidUntil ? fresh.paidUntil.toDate().toISOString() : null });
    }
    // Débito que Mercado Pago pausó por rechazos: se vuelve a activar (el próximo cobro lo dice MP)
    if (action === "resume") {
      if (!monthPayment.canResume(acc)) return res.status(409).json({ error: "No hay un débito pausado para reactivar. Si tu plan está vencido, primero pagá el mes." });
      const preapproval = mpPreApproval(token);
      await preapproval.update({ id: acc.mpPreapprovalId, body: { status: "authorized" } });
      const sub = await preapproval.get({ id: acc.mpPreapprovalId });
      if (sub.status !== "authorized") throw new Error(`la suscripción quedó ${sub.status}`);
      await applyPreapproval(String(acc.mpPreapprovalId), token);
      logger.info(`Ventra: ${user.uid} reactivó su débito (${acc.mpPreapprovalId}), próximo cobro ${sub.next_payment_date}`);
      return res.status(200).json({ resumed: true, nextPayment: sub.next_payment_date || null });
    }
    const el = monthPayment.eligibility(acc);
    const planInfo = VENTRA_PLANS[acc.plan];
    const group = acc.groupId ? await storeGroups.groupOf(db, user.uid).catch(() => null) : null;
    const amount = planInfo ? storeGroups.subscriptionAmount(planInfo.amount, group, user.uid) : null;
    const planName = planInfo ? (group && amount !== planInfo.amount ? `${planInfo.name} · ${group.members.length} comercios` : planInfo.name) : null;
    const i = acc.lastPaymentIssue;
    const view = {
      eligible: el.ok && !!amount, reason: el.reason, amount, planName,
      issue: i && monthPayment.recentIssue(acc) ? { detail: i.detail || null, amount: i.amount || null, at: i.at && i.at.toDate ? i.at.toDate().toISOString() : null } : null,
    };
    if (action !== "create") return res.status(200).json(view);
    if (!view.eligible) return res.status(409).json({ error: el.reason === "covered" ? "Este comercio lo paga la cuenta principal de tu grupo." : "Tu plan está al día: no hace falta pagar aparte." });
    // Mercado Pago pudo cobrarle recién sin que el aviso llegara: se acredita y no paga dos veces
    if ((await creditPendingCharges(ref, acc, token)).length) {
      return res.status(409).json({ code: "ALREADY_PAID", error: "¡Tu pago ya había entrado! Tu plan quedó al día: no hace falta que pagues de nuevo." });
    }
    const now = Date.now();
    const body = monthPayment.preferenceBody({ uid: user.uid, email: user.email, amount, planName, notificationUrl: MONTH_WEBHOOK_URL, nowMs: now });
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const pref = await r.json().catch(() => ({}));
    if (!r.ok || !pref.init_point) throw new Error(`Mercado Pago respondió ${r.status} ${String(pref.message || "").slice(0, 200)}`);
    await ref.set({ monthPay: { ref: body.external_reference, prefId: pref.id || null, amount, at: admin.firestore.Timestamp.fromMillis(now) } }, { merge: true });
    logger.info(`Ventra: ${user.uid} abrió el pago del mes (${amount})`);
    return res.status(200).json({ initPoint: pref.init_point });
  } catch (err) {
    logger.error(`Ventra: pago del mes de ${user.uid}`, err);
    return res.status(500).json({ error: "No se pudo iniciar el pago. Probá de nuevo en un momento." });
  }
});
exports.ventraDeviceEmail = onDocumentWritten({ document: "ventra_devices/{deviceId}", secrets: [VENTRA_RESEND_KEY] }, async (event) => {
  await accountEmails.onDevice(db, mailDeps(), { deviceId: event.params.deviceId, before: docData(event.data.before), after: docData(event.data.after) });
});
exports.ventraPlanEmail = onDocumentUpdated({ document: "ventra_accounts/{uid}", secrets: [VENTRA_RESEND_KEY] }, async (event) => {
  await accountEmails.onAccountUpdate(db, mailDeps(), { uid: event.params.uid, before: docData(event.data.before), after: docData(event.data.after) });
});

/** Tiendas o agendas de una cuenta (la misma cuenta puede tener una tienda y una agenda en el mismo documento). */
const storesOf = async (uid) => (await db.collection("ventra_stores").where("ownerUid", "==", uid).get()).docs;

// Todos los días a las 10: aviso antes del cobro, ayuda si no arrancó y "volvé"
exports.ventraAccountEmailsDaily = onSchedule({ schedule: "0 10 * * *", timeZone: notify.TZ, secrets: [VENTRA_RESEND_KEY, NEON_DATABASE_URL] }, async () => {
  const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
  const used = async (uid) => {
    const [sync, stores, devices] = await Promise.all([
      require("./insights-cloud").lastSync(sql, uid).catch(() => null), storesOf(uid),
      db.collection("ventra_devices").where("uid", "==", uid).limit(1).get(),
    ]);
    return !!sync || stores.length > 0 || !devices.empty;
  };
  const r = await accountEmails.dailyRun(db, mailDeps({ used }));
  logger.info(`Mails de cuenta: ${r.skipped || `${r.sent} enviado(s), ${r.failed} con error`}`);
  await db.collection("ventra_config").doc("emailBot").set({ daily: { ...r, at: admin.firestore.Timestamp.now() } }, { merge: true }).catch(() => {});
});

// El 1° de cada mes a las 10: el resumen del mes anterior (caja, pedidos online y turnos)
exports.ventraMonthlySummary = onSchedule({ schedule: "0 10 1 * *", timeZone: notify.TZ, secrets: [VENTRA_RESEND_KEY, NEON_DATABASE_URL], timeoutSeconds: 540, memory: "512MiB" }, async () => {
  const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
  const stats = async (uid, account, { from, to }) => {
    const out = { sales: { total: 0, count: 0, prevTotal: 0 }, top: [], bookings: 0, orders: { count: 0, total: 0 } };
    if (account.plan !== "agenda" && account.plan !== "agenda_pro") {
      const o = await dashboard.overview(sql, uid, from, to).catch(() => null);
      if (o) {
        out.sales = { total: Number(o.summary.total) || 0, count: Number(o.summary.count) || 0, prevTotal: Number(o.previous.total) || 0 };
        out.top = (o.topProducts || []).map((p) => p.name).filter(Boolean).slice(0, 3);
      }
    }
    const start = admin.firestore.Timestamp.fromDate(new Date(`${from}T00:00:00-03:00`));
    const end = admin.firestore.Timestamp.fromDate(new Date(new Date(`${to}T00:00:00-03:00`).getTime() + 864e5));
    for (const s of await storesOf(uid)) {
      const [bk, od] = await Promise.all([
        s.ref.collection("bookings").where("dateKey", ">=", from).where("dateKey", "<=", to).get().catch(() => ({ docs: [] })),
        s.ref.collection("orders").where("createdAt", ">=", start).where("createdAt", "<", end).get().catch(() => ({ docs: [] })),
      ]);
      out.bookings += bk.docs.filter((d) => d.data().kind === "booking" && !/CANCEL/.test(String(d.data().status))).length;
      const orders = od.docs.map((d) => d.data()).filter((o) => !/CANCEL|RECHAZ/i.test(String(o.status || "")));
      out.orders.count += orders.length;
      out.orders.total += orders.reduce((n, o) => n + (Number(o.total) || 0), 0);
    }
    return out;
  };
  const r = await accountEmails.monthlyRun(db, mailDeps({ stats }));
  logger.info(`Resumen mensual ${r.month || ""}: ${r.skipped || `${r.sent} enviado(s), ${r.quiet} sin movimiento, ${r.failed} con error`}`);
  await db.collection("ventra_config").doc("emailBot").set({ monthly: { ...r, at: admin.firestore.Timestamp.now() } }, { merge: true }).catch(() => {});
});

// ─── Soporte de Ventra por WhatsApp (ver support.js) ───
// El webhook anota el mensaje y lo encola; acá contesta la IA (con la base de la web) y el botón "Hablar con persona".
const support = require("./support");
exports.ventraSupportInbox = onDocumentCreated({
  document: "ventra_support_inbox/{msgId}", secrets: [VENTRA_ANTHROPIC_KEY, VENTRA_WA_TOKEN], timeoutSeconds: 90, memory: "256MiB", maxInstances: 10, retry: false,
}, async (event) => {
  if (!event.data) return;
  const item = event.data.data();
  const token = String(VENTRA_WA_TOKEN.value() || "").trim();
  try {
    if (!whatsapp.configured(token)) return;
    const apiKey = String(VENTRA_ANTHROPIC_KEY.value() || "").trim();
    await support.processInbox(db, item, {
      admin, answer: (messages) => chat.answer(db, messages, { apiKey }),
      sendText: (to, text) => whatsapp.sendText(token, to, text),
      sendButtons: (to, text, buttons) => whatsapp.sendButtons(token, to, text, buttons),
    });
  } catch (err) {
    logger.error("Soporte por WhatsApp: no se pudo contestar", item.phone, err.message);
  } finally {
    await event.data.ref.delete().catch(() => {});
  }
});

// Alguien pidió hablar con una persona (o se le están por cumplir las 24 h sin respuesta): mail a
// support.ALERT_EMAILS y notificación de la app de Ventra en los celulares de esas cuentas (si la tienen).
// Desde el 12/11/2026 también por CADA mensaje que entra (kind "first" / "msg"), aunque no pida persona.
// El mail lleva la charla reciente; la notificación sale aunque sea horario de silencio. Cada mail queda en
// ventra_email_log (kind "soporte") y se ve completo en el admin. Devuelve { mail, push } para la prueba.
async function supportAlert(conv, kind) {
  const kit = require("./mail-kit");
  const { title, body } = support.alertText(conv, kind);
  const apiKey = String(VENTRA_RESEND_KEY.value() || "").trim();
  const out = { mail: "sin clave de Resend", push: 0 };
  // Charla reciente (los últimos 8 mensajes), para entender el contexto sin abrir el admin
  let recent = [];
  if (kind !== "test" && conv.phone) {
    const snap = await db.collection(support.SUPPORT).doc(String(conv.phone)).collection("messages").orderBy("at", "desc").limit(8).get().catch(() => ({ docs: [] }));
    recent = snap.docs.map((d) => d.data()).reverse();
  }
  const hhmm = (t) => new Intl.DateTimeFormat("es-AR", { timeZone: notify.TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t && t.toMillis ? t.toMillis() : Number(t) || Date.now()));
  const chatHtml = recent.length
    ? `<b>Últimos mensajes:</b><br>${recent.map((m) => `<span style="color:#8A958F">${hhmm(m.at)} · ${m.dir === "in" ? "Cliente" : m.by === "admin" ? "Vos" : "Bot"}:</span> ${kit.esc(String(m.text || "").slice(0, 400))}`).join("<br>")}`
    : "";
  const tail = kind === "remind" ? "Pasadas las 24 h desde su último mensaje, WhatsApp no deja escribirle sin una plantilla aprobada."
    : kind === "new" ? "El bot dejó de contestarle. Respondele desde el admin: tenés 24 h desde su último mensaje."
    : kind === "test" ? "Si te llegó este mail y la notificación en el celular, los avisos andan bien."
    : conv.mode === "human" ? "Está esperando a una persona (el bot no le contesta). Respondele desde el admin."
    : "Le contesta el bot. Si querés atenderlo vos, abrí la conversación en el admin y tocá “Atiendo yo”.";
  const badge = kind === "remind" ? ["Por vencer", "warn"] : kind === "new" ? ["Pide persona", "warn"] : kind === "test" ? ["Prueba", "ok"] : ["Mensaje al bot", "info"];
  const msg = kit.render({
    subject: `WhatsApp: ${title}`, preheader: body, badge, title,
    paras: [kit.esc(body), ...(chatHtml ? [chatHtml] : []), tail],
    cta: ["Abrir la conversación", "https://ventra.store/admin#soporte"], footer: "Aviso interno del soporte de Ventra.",
  });
  const now = Date.now(), to = support.ALERT_EMAILS.join(", ");
  if (kit.keyOk(apiKey)) {
    try {
      const r = await kit.sendEmail(apiKey, { from: kit.FROM, to: support.ALERT_EMAILS, subject: msg.subject, html: msg.html, text: msg.text, tags: [{ name: "kind", value: "soporte_alerta" }] });
      out.mail = "enviado";
      await kit.logSend(db, admin, now, { kind: "soporte", step: kind, to, ok: true, id: r && r.id, msg });
    } catch (err) {
      out.mail = `error: ${err.message}`;
      logger.warn("Soporte: no se pudo avisar por mail", err.message);
      await kit.logSend(db, admin, now, { kind: "soporte", step: kind, to, ok: false, error: err.message, msg });
    }
  }
  for (const email of support.ALERT_EMAILS) {
    const u = await admin.auth().getUserByEmail(email).catch(() => null);
    // Avisos del soporte: siempre, aunque sea horario de silencio
    if (u) {
      const r = await notify.sendToAccount(db, u.uid, "support", { title, body, url: "https://ventra.store/admin#soporte", tag: `soporte-${conv.phone || "prueba"}-${now}` }, { ignoreQuiet: true })
        .catch((err) => { logger.warn("Soporte: no se pudo avisar al celular", err.message); return { sent: 0, reason: err.message }; });
      out.push += (r && r.sent) || 0;
      if (r && !r.sent && r.reason) out.pushReason = r.reason;
    }
  }
  return out;
}
exports.ventraSupportAlert = onDocumentWritten({ document: "ventra_support/{phone}", secrets: [VENTRA_RESEND_KEY] }, async (event) => {
  const before = docData(event.data.before) || {}, after = docData(event.data.after);
  const kind = support.alertKind(before, after);
  if (!kind) return;
  await supportAlert({ phone: event.params.phone, ...after }, kind);
});
// Cada 30 min: los que esperan a una persona y les quedan 4 h o menos para que se cierren las 24 h
exports.ventraSupportReminders = onSchedule({ schedule: "every 30 minutes", timeZone: notify.TZ, secrets: [VENTRA_RESEND_KEY] }, async () => {
  const n = await support.remindersRun(db, { admin, alert: supportAlert });
  if (n) logger.info(`Soporte: ${n} recordatorio(s) de respuesta por vencer`);
});

// Bandeja del soporte en el admin (admin.html → "Soporte por WhatsApp"): listar, leer, responder y devolver al bot
exports.ventraSupportAdmin = onRequest({ cors: VENTRA_ORIGINS, secrets: [VENTRA_WA_TOKEN, VENTRA_RESEND_KEY], maxInstances: 5, memory: "256MiB" }, async (req, res) => {
  const user = await verifyUser(req);
  if (!isAdmin(user)) return res.status(403).json({ error: "Sin acceso" });
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const { action, phone, text, mode } = req.body || {};
  try {
    if (action === "list") return res.status(200).json(await support.list(db));
    // "Probar avisos": manda un mail y una notificación de prueba a los del equipo
    if (action === "testAlert") return res.status(200).json(await supportAlert({ phone: null, name: "Prueba" }, "test"));
    if (action === "thread") return res.status(200).json(await support.thread(db, String(phone || "")) || { error: "No existe" });
    if (action === "mode") return res.status(200).json(await support.setMode(db, { phone: String(phone || ""), mode, admin }));
    if (action === "reopen") {
      const token = String(VENTRA_WA_TOKEN.value() || "").trim();
      if (!whatsapp.configured(token)) return res.status(503).json({ error: "WhatsApp no está configurado" });
      return res.status(200).json(await support.reopen(db, { phone: String(phone || ""), adminEmail: user.email, admin, sendTemplate: (to, tpl, params) => whatsapp.sendTemplate(token, to, tpl, params) }));
    }
    if (action === "reply") {
      const token = String(VENTRA_WA_TOKEN.value() || "").trim();
      if (!whatsapp.configured(token)) return res.status(503).json({ error: "WhatsApp no está configurado" });
      return res.status(200).json(await support.reply(db, { phone: String(phone || ""), text, adminEmail: user.email, admin, sendText: (to, t) => whatsapp.sendText(token, to, t) }));
    }
    return res.status(400).json({ error: "Acción inválida" });
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message });
    logger.error("Soporte admin: error", err);
    return res.status(500).json({ error: "No se pudo completar" });
  }
});

// ═══════════════════════════════════════════════════════════════════
// Avisos para el dueño de Ventra (admin-insights.js): al celular (app de Ventra) y por mail
// ═══════════════════════════════════════════════════════════════════

/** Push a las cuentas de support.ALERT_EMAILS y un mail. Devuelve { push, mail }. */
async function adminNotify({ title, body, html, url = "https://ventra.store/admin", tag, badge = ["Aviso", "info"], push = true }) {
  const kit = require("./mail-kit");
  const out = { push: 0, mail: "sin clave de Resend" };
  if (push) {
    for (const email of support.ALERT_EMAILS) {
      const u = await admin.auth().getUserByEmail(email).catch(() => null);
      if (!u) continue;
      const r = await notify.sendToAccount(db, u.uid, "admin", { title, body, url, tag: tag || `admin-${Date.now()}` }).catch(() => null);
      out.push += (r && r.sent) || 0;
    }
  }
  const apiKey = String(VENTRA_RESEND_KEY.value() || "").trim();
  if (kit.keyOk(apiKey)) {
    const msg = kit.render({ subject: title, preheader: body, badge, title, paras: html || [kit.esc(body)], cta: ["Abrir el admin", url], footer: "Aviso interno del panel de Ventra." });
    try {
      const r = await kit.sendEmail(apiKey, { from: kit.FROM, to: support.ALERT_EMAILS, subject: msg.subject, html: msg.html, text: msg.text, tags: [{ name: "kind", value: "admin_aviso" }] });
      out.mail = "enviado";
      await kit.logSend(db, admin, Date.now(), { kind: "admin", step: tag || "aviso", to: support.ALERT_EMAILS.join(", "), ok: true, id: r && r.id, msg });
    } catch (err) {
      out.mail = `error: ${err.message}`;
      logger.warn("Admin: no se pudo mandar el mail del aviso", err.message);
    }
  }
  return out;
}

const ADMIN_ALERTS = "ventra_admin_alerts";
const ALERT_REPEAT_MS = 7 * DAY;

/**
 * Revisa clientes, cajas, IA, seguimientos y errores; avisa lo nuevo (la misma clave no se repite en 7 días).
 * Los lunes (o weeklyNow) manda también el resumen de la semana. dryRun: arma todo sin mandar ni marcar.
 */
async function adminWatch({ dryRun = false, weeklyNow = false } = {}) {
  const now = Date.now();
  const month = usage.monthKey();
  const neon = String(NEON_DATABASE_URL.value() || "").trim();
  const [{ accountsSnap, devicesByUid }, storeByUid, authUsers, syncTimes, configSnap, overview] = await Promise.all([
    adminAccountsData(),
    adminStoresByOwner().catch(() => ({})),
    listAuthUsersWithEmail().catch(() => []),
    cloudSync.syncTimes(neon).catch(() => ({})),
    ADMIN_CONFIG().get(),
    buildAdminOverview(),
  ]);
  const view = await adminInsightsView({ now, month, accountsSnap, devicesByUid, storeByUid, authUsers, syncTimes });
  const config = configSnap.exists ? configSnap.data() : {};
  const fx = Number(usage.monthCosts(config, month).wa.fx) || 1500;
  const list = insights.alerts({ rows: view.rows, errors: view.errors, now, fx });

  // Lo ya avisado en los últimos 7 días no se repite
  const fresh = [];
  for (const al of list) {
    const ref = db.collection(ADMIN_ALERTS).doc(al.key.replace(/[/]/g, "_").slice(0, 200));
    const snap = await ref.get();
    const sent = snap.exists && snap.data().sentAt && snap.data().sentAt.toMillis ? snap.data().sentAt.toMillis() : 0;
    if (now - sent >= ALERT_REPEAT_MS) fresh.push({ ...al, ref });
  }
  const kit = require("./mail-kit");
  const result = { alerts: list.length, nuevos: fresh.length, enviados: 0, semanal: null };
  if (!dryRun && fresh.length) {
    // Un push por aviso (hasta 6) y un solo mail con todos
    for (const al of fresh.slice(0, 6)) {
      await adminNotify({ title: al.title, body: al.body, tag: `admin-${al.key}`, url: `https://ventra.store/admin#${al.uid ? "clientes" : "cajas"}`, push: true, html: null }).catch(() => null);
      result.enviados++;
    }
    await Promise.all(fresh.map((al) => al.ref.set({ key: al.key, title: al.title, body: al.body, level: al.level, uid: al.uid || null, sentAt: admin.firestore.FieldValue.serverTimestamp() })));
  }
  result.lista = fresh.map((al) => ({ key: al.key, level: al.level, title: al.title, body: al.body }));

  // Resumen del lunes
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: notify.TZ, weekday: "short" }).format(new Date(now));
  if (weekday === "Mon" || weeklyNow) {
    const aiUsdMonth = Object.values(view.byUid).reduce((s, x) => s + (x.aiUsd || 0), 0);
    const w = insights.weekly({ accounts: overview.accounts, rows: view.rows, authUsers, errors: view.errors, mrr: overview.metrics.mrr, aiUsdMonth, now });
    result.semanal = w;
    const key = `weekly:${new Date(now).toISOString().slice(0, 10)}`;
    const ref = db.collection(ADMIN_ALERTS).doc(key.replace(/:/g, "_"));
    const already = !weeklyNow && (await ref.get()).exists;
    if (!dryRun && !already) {
      const m = (n) => "$ " + Math.round(Number(n) || 0).toLocaleString("es-AR");
      const body = `Cobrado ${m(w.paid)} · ${w.newPaying} pagaron por primera vez · ${w.lost} baja(s) · ${w.riskCount} en riesgo`;
      const html = [
        `<b>Cobrado en la semana:</b> ${m(w.paid)}<br><b>Ingreso mensual recurrente:</b> ${m(w.mrr)}`,
        `<b>Altas:</b> ${w.registered} se registraron, ${w.newAccounts} eligieron plan, ${w.newPaying} pagaron por primera vez<br><b>Bajas:</b> ${w.lost}`,
        w.risk.length ? `<b>En riesgo (${w.riskCount}):</b><br>${w.risk.map((r) => `${kit.esc(r.email)} · ${r.score}/100 · ${kit.esc(r.why)}`).join("<br>")}` : "Ningún cliente en riesgo.",
        `<b>IA este mes:</b> US$ ${w.aiUsdMonth.toFixed(2)} · <b>Errores de las cajas en la semana:</b> ${w.errors}`,
      ];
      await adminNotify({ title: "Resumen de la semana", body, html, tag: "admin-weekly", badge: ["Semana", "ok"], url: "https://ventra.store/admin#resumen" });
      await ref.set({ key, sentAt: admin.firestore.FieldValue.serverTimestamp(), summary: w });
    }
  }
  return result;
}

// Todos los días a las 9 (después de la medición de las 5:30): avisos nuevos y, los lunes, el resumen
exports.ventraAdminWatch = onSchedule({ schedule: "0 9 * * *", timeZone: notify.TZ, secrets: [NEON_DATABASE_URL, VENTRA_RESEND_KEY], memory: "1GiB", timeoutSeconds: 300 }, async () => {
  const r = await adminWatch();
  logger.info(`Admin: ${r.alerts} aviso(s), ${r.nuevos} nuevo(s), ${r.enviados} enviado(s)${r.semanal ? " + resumen semanal" : ""}`);
});

// Cada 15 minutos: memoria, disco y caídas de la caja web (cada máquina de fly, por su pulso en
// cloud-route.js). Avisa por push y mail antes de que se llene; el mismo aviso se repite cada 3 h.
exports.ventraCloudWatch = onSchedule({ schedule: "every 15 minutes", timeZone: notify.TZ, secrets: [VENTRA_RESEND_KEY], memory: "256MiB", timeoutSeconds: 60 }, async () => {
  const cloudWatch = require("./cloud-watch");
  const stateRef = db.collection("ventra_config").doc("cloudWatch");
  const prev = (await stateRef.get()).data() || {};
  let health = null, error = null;
  try {
    const r = await fetch(`${CLOUD_APP_URL}/_ventra/health`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`respondió ${r.status}`);
    health = await r.json();
  } catch (err) {
    error = err.message;
  }
  // Con varias máquinas (pulso en ventra_cloud_machines) se mira cada una; si no, la de siempre
  const machines = await require("./cloud-route").machines(db).catch(() => []);
  const { alerts, state } = machines.length ? cloudWatch.fleetAlerts(machines, prev, health, error) : cloudWatch.cloudAlerts(health, prev, error);
  await stateRef.set({ ...state, at: admin.firestore.FieldValue.serverTimestamp(), last: health ? { cajas: health.cajas, memoria: health.memoria || null, disco: health.disco || null, maquinas: machines.length || 1 } : { error } });
  for (const al of alerts) {
    const ref = db.collection(ADMIN_ALERTS).doc(al.key.replace(/[/:]/g, "_"));
    const snap = await ref.get();
    const sent = snap.exists && snap.data().sentAt && snap.data().sentAt.toMillis ? snap.data().sentAt.toMillis() : 0;
    if (Date.now() - sent < cloudWatch.REPEAT_MS) continue;
    await adminNotify({ title: al.title, body: al.body, tag: `admin-${al.key}`, badge: [al.level === "bad" ? "Urgente" : "Aviso", al.level === "bad" ? "danger" : "warn"], url: "https://ventra.store/admin#resumen" }).catch((err) => logger.warn("Caja web: no se pudo avisar", err.message));
    await ref.set({ key: al.key, title: al.title, body: al.body, level: al.level, uid: null, sentAt: admin.firestore.FieldValue.serverTimestamp() });
    logger.warn(`Caja web: ${al.title} · ${al.body}`);
  }
  if (health) logger.info(`Caja web: ${health.cajas} cajas, memoria ${health.memoria ? health.memoria.usadaPct + "%" : "?"}, disco ${health.disco ? health.disco.usadoPct + "%" : "?"}`);
});

// Alta nueva (eligió plan en /empezar): aviso al momento, con plan, rubro y de dónde vino
exports.ventraNewAccountAlert = onDocumentCreated({ document: "ventra_accounts/{uid}", secrets: [VENTRA_RESEND_KEY] }, async (event) => {
  const a = event.data && event.data.data();
  if (!a || a.status === "manual" || ADMIN_EMAILS.includes(String(a.email || "").toLowerCase())) return;
  const plan = (VENTRA_PLANS[a.plan] && VENTRA_PLANS[a.plan].name) || a.plan || "sin plan";
  const utm = a.signupUtm || {};
  const from = utm.source || utm.utm_source || "";
  // Eligió el plan pero todavía no cargó la tarjeta: no pagó nada (la prueba y el pago avisan aparte, abajo).
  // Con la prueba sin tarjeta (trial-no-card.js) la cuenta nace ya usando Ventra: no avisa una por
  // una (serían muchas), van juntas en el resumen de la noche (ventraTrialDaily).
  const noCard = !!a.trialNoCard;
  if (noCard) return;
  const body = [noCard ? `${plan} · prueba gratis SIN tarjeta hasta el ${fechaAR(a.trialEndsAt)}` : `${plan}, todavía sin tarjeta ni pago`, a.signupRubro ? `rubro ${String(a.signupRubro).toLowerCase()}` : "", from ? `vino de ${from}` : ""].filter(Boolean).join(" · ");
  await adminNotify({ title: noCard ? `Empezó la prueba sin tarjeta: ${a.email || event.params.uid}` : `Eligió plan (sin pagar): ${a.email || event.params.uid}`, body, tag: `admin-alta-${event.params.uid}`, badge: ["Alta", "info"], url: "https://ventra.store/admin#clientes" })
    .catch((err) => logger.warn("Admin: no se pudo avisar el alta", err.message));
});

const fechaAR = (ts) => ts && ts.toDate ? ts.toDate().toLocaleDateString("es-AR", { timeZone: notify.TZ, day: "numeric", month: "numeric" }) : "";

// Cargó la tarjeta y arrancó la prueba gratis: todavía no pagó, el primer cobro es al terminar
exports.ventraTrialStartAlert = onDocumentUpdated({ document: "ventra_accounts/{uid}", secrets: [VENTRA_RESEND_KEY] }, async (event) => {
  const before = event.data.before.data() || {}, a = event.data.after.data() || {};
  // Vino del bot de Instagram: ya terminó el alta (con prueba o pagando directo)
  if (a.signupUtm && a.signupUtm.ig && ((!before.trialStartedAt && a.trialStartedAt) || (before.status !== "active" && a.status === "active"))) {
    await require("./instagram").signupDone(db, a.signupUtm.ig).catch((err) => logger.warn("Instagram: alta terminada", err.message));
  }
  if (ADMIN_EMAILS.includes(String(a.email || "").toLowerCase())) return;
  const plan = (VENTRA_PLANS[a.plan] && VENTRA_PLANS[a.plan].name) || a.plan || "sin plan";
  // Prueba sin tarjeta: avisa cuando la deja (la cuenta puede pasar a pagar sola)
  const cardAdded = !!before.trialNoCard && !a.trialNoCard && !!a.trialCardAddedAt;
  const started = !before.trialStartedAt && !!a.trialStartedAt;
  if (!cardAdded && !started) return;
  // Pruebas sin tarjeta nuevas: van en el resumen de la noche (ventraTrialDaily), no una por una
  if (!cardAdded && a.trialNoCard) return;
  const body = cardAdded ? `${plan} · dejó la tarjeta en la prueba sin tarjeta · primer cobro el ${fechaAR(a.paidUntil)}`
    : a.trialNoCard ? `${plan} · prueba gratis SIN tarjeta hasta el ${fechaAR(a.trialEndsAt)}`
    : `${plan} · cargó la tarjeta pero NO pagó todavía · primer cobro el ${fechaAR(a.trialEndsAt)}`;
  await adminNotify({ title: `${cardAdded ? "Dejó la tarjeta" : a.trialNoCard ? "Empezó la prueba sin tarjeta" : "Empezó la prueba gratis"}: ${a.email || event.params.uid}`, body, tag: `admin-prueba-${event.params.uid}`, badge: ["Prueba", "info"], url: "https://ventra.store/admin#clientes" })
    .catch((err) => logger.warn("Admin: no se pudo avisar la prueba", err.message));
});

// Cobro acreditado de Mercado Pago (los manuales los cargás vos desde el admin: no avisan)
exports.ventraPaymentAlert = onDocumentCreated({ document: "ventra_accounts/{uid}/payments/{pid}", secrets: [VENTRA_RESEND_KEY] }, async (event) => {
  if (String(event.params.pid).startsWith("manual-")) return;
  const p = (event.data && event.data.data()) || {};
  const accRef = db.collection("ventra_accounts").doc(event.params.uid);
  const [acc, pays] = await Promise.all([accRef.get(), accRef.collection("payments").limit(2).get()]);
  const a = acc.data() || {};
  if (ADMIN_EMAILS.includes(String(a.email || "").toLowerCase())) return;
  const first = pays.size <= 1;
  const plan = (VENTRA_PLANS[a.plan] && VENTRA_PLANS[a.plan].name) || a.plan || "";
  const body = [plan, first ? (a.trialUsed ? "primer pago, después de la prueba gratis" : "primer pago") : "renovó", `paga hasta el ${fechaAR(p.newPaidUntil)}`].filter(Boolean).join(" · ");
  await adminNotify({ title: `Pagó ${notify.money(p.amount || 0)}: ${a.email || event.params.uid}`, body, tag: `admin-pago-${event.params.pid}`, badge: ["Pago", "ok"], url: "https://ventra.store/admin#clientes" })
    .catch((err) => logger.warn("Admin: no se pudo avisar el pago", err.message));
});

// Errores de las cajas (PC, caja web y celular): se agrupan por mensaje + lugar del código.
// Sin datos personales: mensaje, pila, versión, qué pantalla y el comercio (uid o email que ya conoce la caja).
// "Sugerí una idea" desde la caja: queda en ventra_ideas y te llega al celular y por mail.
// Cuando una idea se hace, va a las novedades con "Lo pidió un cliente" (apps/frontend/src/novedades.ts).
exports.ventraIdea = onRequest({ cors: true, maxInstances: 2, memory: "256MiB", secrets: [VENTRA_RESEND_KEY] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};
  const clip = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const text = clip(b.text, 1000);
  if (text.length < 5) return res.status(400).json({ error: "Contanos un poco más" });
  const store = clip(b.store, 80) || null;
  const tenant = /^[\w@.+-]{3,80}$/.test(String(b.tenant || "")) ? String(b.tenant) : null;
  const version = /^\d+\.\d+\.\d+/.test(String(b.version || "")) ? clip(b.version, 20) : null;
  const where = ["pc", "web", "celular"].includes(b.where) ? b.where : "pc";
  const contact = b.contact ? clip(b.contact, 80) : null;
  const screen = clip(b.screen, 80) || null;
  // Tope simple: 10 ideas por comercio por día
  const day = new Date().toISOString().slice(0, 10);
  const key = crypto.createHash("sha256").update(`${tenant || req.ip}|${day}`).digest("hex").slice(0, 24);
  const quotaRef = db.collection("ventra_idea_quota").doc(key);
  try {
    const over = await db.runTransaction(async (tx) => {
      const q = await tx.get(quotaRef);
      const n = q.exists ? Number(q.data().n || 0) : 0;
      if (n >= 10) return true;
      tx.set(quotaRef, { n: n + 1, day }, { merge: true });
      return false;
    });
    if (over) return res.status(429).json({ error: "Ya nos mandaste muchas ideas hoy. ¡Gracias! Seguimos mañana." });
    const ref = await db.collection("ventra_ideas").add({
      text, store, tenant, version, where, contact, screen, status: "nueva", createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await adminNotify({
      title: `Idea de ${store || tenant || "un cliente"}`, body: text.slice(0, 180), tag: `admin-idea-${ref.id}`, badge: ["Idea", "info"],
      html: [require("./mail-kit").esc(text), [store, tenant, contact ? `contacto: ${contact}` : "", screen ? `pantalla: ${screen}` : "", version ? `v${version}` : ""].filter(Boolean).join(" · ")].map(String),
    }).catch((err) => logger.warn("Ideas: no se pudo avisar", err.message));
    res.status(200).json({ ok: true });
  } catch (err) {
    logger.error("Ideas: no se pudo guardar", err);
    res.status(500).json({ error: "No se pudo mandar. Probá de nuevo en un rato." });
  }
});

exports.ventraClientError = onRequest({ cors: true, maxInstances: 3, memory: "256MiB" }, async (req, res) => {
  if (req.method !== "POST") return res.status(204).end();
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};
  const clip = (v, n) => String(v == null ? "" : v).slice(0, n);
  const message = clip(b.message, 300).trim();
  if (!message) return res.status(204).end();
  const stack = clip(b.stack, 1500);
  const version = /^\d+\.\d+\.\d+/.test(String(b.version || "")) ? clip(b.version, 20) : null;
  const where = ["pc", "web", "celular"].includes(b.where) ? b.where : "pc";
  const tenant = /^[\w@.+-]{3,80}$/.test(String(b.tenant || "")) ? String(b.tenant) : null;
  const user = clip(b.user, 60).replace(/[<>]/g, "").trim() || null;
  // Huella: el mensaje sin números ni textos citados + la primera línea de la pila sin posiciones
  const frame = (stack.split("\n").find((l) => /\bat\b|@/.test(l)) || "").replace(/:\d+:\d+/g, "").replace(/\?[^)\s]*/g, "").replace(/[a-f0-9]{8,}/gi, "#").replace(/-[A-Za-z0-9_]{8}\.js/g, ".js").trim();
  const norm = message.replace(/\d+/g, "N").replace(/(["'`])[^"'`]{0,80}\1/g, "S");
  const id = crypto.createHash("sha256").update(`${norm}|${frame}`).digest("hex").slice(0, 32);
  const ref = db.collection(CLIENT_ERRORS).doc(id);
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const cur = snap.exists ? snap.data() : null;
      const add = (arr, v) => { const a = Array.isArray(arr) ? arr : []; return v && !a.includes(v) && a.length < 20 ? [...a, v] : a; };
      const upd = {
        count: admin.firestore.FieldValue.increment(1), lastAt: admin.firestore.FieldValue.serverTimestamp(),
        lastVersion: version, lastWhere: where, lastPath: clip(b.path, 120), lastTenant: tenant, lastUser: user,
        versions: add(cur && cur.versions, version), tenants: add(cur && cur.tenants, tenant),
        users: add(cur && cur.users, user && tenant ? `${user} (${tenant})` : user),
      };
      if (!cur) Object.assign(upd, { message, stack, firstAt: admin.firestore.FieldValue.serverTimestamp(), resolved: false });
      else if (cur.resolved) Object.assign(upd, { resolved: false, reopened: true });
      tx.set(ref, upd, { merge: true });
    });
  } catch (err) {
    logger.warn("Errores de cajas: no se pudo guardar", err.message);
  }
  res.status(204).end();
});

// ─── Prueba gratis sin tarjeta (trial-no-card.js) ───
// /empezar la llama después del toque de Google. Devuelve qué hacer: "start" (empezó la prueba),
// "open" (ya tiene Ventra andando) o "pay" (ya usó la prueba: tiene que suscribirse).
exports.startVentraTrial = onRequest({ cors: VENTRA_ORIGINS, maxInstances: 10, secrets: [VENTRA_RESEND_KEY] }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const user = await verifyUser(req);
  if (!user || !user.email) return res.status(401).json({ error: "Entrá con tu cuenta de Google para empezar" });
  const { plan, rubro, utm, meta, ref: refCode } = req.body || {};
  const planInfo = VENTRA_PLANS[plan];
  if (!planInfo || !require("./trial-no-card").NO_CARD_PLANS.has(plan)) return res.status(400).json({ error: "Plan inválido" });
  try {
    const extra = {
      ...(SIGNUP_RUBROS.has(rubro) ? { signupRubro: rubro } : {}),
      ...(cleanUtm(utm) ? { signupUtm: cleanUtm(utm) } : {}),
      ...(metaCapi.cleanSignupMeta(meta, req) ? { signupMeta: metaCapi.cleanSignupMeta(meta, req) } : {}),
    };
    const r = await require("./trial-no-card").startNoCardTrial({
      db, admin,
      attachReferral: refCode ? (acc) => referrals.attachReferral(db, { rawCode: refCode, invitedUid: user.uid, invitedAcc: acc, invitedEmails: [user.email], rubro: SIGNUP_RUBROS.has(rubro) ? rubro : null }) : null,
    }, { uid: user.uid, email: user.email, plan, planName: planInfo.name, extra });
    if (r.action === "start") {
      logger.info(`Ventra: ${user.uid} empezó la prueba sin tarjeta (${plan}, ${r.days} días)`);
      // Mail de bienvenida: el disparador de cambios no corre cuando la cuenta es nueva (sendOnce no repite)
      await accountEmails.onAccountUpdate(db, mailDeps(), { uid: user.uid, before: r.before || {}, after: r.after }).catch((err) => logger.warn("Prueba sin tarjeta: mail", err.message));
    }
    res.status(200).json({ action: r.action, trialEndsAt: r.trialEndsAt ? r.trialEndsAt.toISOString() : null, days: r.days || null, openUrl: "https://web.ventra.store" });
  } catch (err) {
    logger.error("Ventra: no se pudo empezar la prueba sin tarjeta", err);
    res.status(err.status || 500).json({ error: err.status ? err.message : "No pudimos empezar tu prueba. Probá de nuevo o escribinos por WhatsApp." });
  }
});

// Pruebas sin tarjeta, una vez por noche: borra los datos de las que terminaron hace 60 días sin
// pagar (trial-purge.js; una semana antes les llega el aviso por mail) y manda UN resumen al admin
// con las pruebas del día, en vez de un aviso por cada una.
exports.ventraTrialDaily = onSchedule({ schedule: "0 21 * * *", timeZone: notify.TZ, secrets: [VENTRA_RESEND_KEY, NEON_DATABASE_URL], timeoutSeconds: 540, memory: "512MiB" }, async () => {
  const now = Date.now(), since = admin.firestore.Timestamp.fromMillis(now - 24 * 3600e3);
  const sql = cloudSync.db(String(NEON_DATABASE_URL.value() || "").trim());
  const purge = await require("./trial-purge").run({ db, admin, bucket: admin.storage().bucket(), sql, logger }, { nowMs: now, adminEmails: ADMIN_EMAILS })
    .catch((err) => { logger.error("Pruebas: falló el borrado", err); return { purged: [], failed: 1 }; });
  const notAdmin = (d) => !ADMIN_EMAILS.includes(String(d.get("email") || "").toLowerCase());
  const [started, carded, open] = await Promise.all([
    db.collection("ventra_accounts").where("trialNoCardAt", ">=", since).get(),
    db.collection("ventra_accounts").where("trialCardAddedAt", ">=", since).get(),
    db.collection("ventra_accounts").where("trialNoCard", "==", true).get(),
  ]);
  const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);
  const news = started.docs.filter(notAdmin), cards = carded.docs.filter(notAdmin);
  const ended = open.docs.filter(notAdmin).filter((d) => { const e = ms(d.get("trialEndsAt")); return e > now - 24 * 3600e3 && e <= now; });
  const running = open.docs.filter(notAdmin).filter((d) => ms(d.get("trialEndsAt")) > now).length;
  const summary = { started: news.length, cardAdded: cards.length, ended: ended.length, running, purged: purge.purged.length, failed: purge.failed || 0, at: admin.firestore.Timestamp.now() };
  await db.collection("ventra_config").doc("trialDaily").set(summary).catch(() => {});
  if (!news.length && !cards.length && !ended.length && !purge.purged.length && !purge.failed) return;
  const rubros = {};
  news.forEach((d) => { const r = String(d.get("signupRubro") || "sin rubro").toLowerCase(); rubros[r] = (rubros[r] || 0) + 1; });
  const lines = [
    news.length && `${news.length} prueba(s) nueva(s)${Object.keys(rubros).length ? ` (${Object.entries(rubros).map(([r, n]) => `${r} ${n}`).join(", ")})` : ""}`,
    cards.length && `${cards.length} dejaron la tarjeta`,
    ended.length && `${ended.length} terminaron sin tarjeta`,
    purge.purged.length && `${purge.purged.length} borrada(s) por 60 días sin pagar`,
    purge.failed && `${purge.failed} no se pudieron borrar (ver registros)`,
    `${running} en prueba ahora`,
  ].filter(Boolean);
  await adminNotify({ title: `Pruebas de hoy: ${news.length} nueva(s), ${cards.length} con tarjeta`, body: lines.join(" · "), tag: "admin-pruebas-dia", badge: ["Pruebas", "info"], url: "https://ventra.store/admin#clientes" })
    .catch((err) => logger.warn("Admin: no se pudo mandar el resumen de pruebas", err.message));
});
