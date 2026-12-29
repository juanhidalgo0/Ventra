// ═══════════════════════════════════════════════════
// Cobro del bot de turnos por WhatsApp (agenda-bot.js + kapso.js): un extra mensual aparte del plan.
//
// Por qué aparte: cada número conectado le cuesta a Ventra en dólares (Kapso) y la IA que contesta
// también. Con una suscripción de Mercado Pago propia del bot:
//  - el primer mes se cobra al contratarlo (no hay meses regalados mientras Kapso ya cobra el número);
//  - darlo de baja no toca el plan, y cambiar de plan o de grupo no toca el bot;
//  - en Mercado Pago el comercio ve "Bot de WhatsApp · Ventra" como un cobro aparte, claro.
//
// La suscripción sale de un plan de MP solo para ese comercio (como en subscription-plans.js), pero el
// plan se anota en ventra_bot_plans y NO en ventra_mp_plans: así los avisos del bot nunca se confunden
// con la suscripción de la cuenta (uidOfSubscription devuelve null y index.js lo deriva acá).
//
//   ventra_config/whatsappBot           = { price }  (precio en pesos; se cambia desde el admin)
//   ventra_bot_plans/{mpPlanId}         = { uid, storeId, amount, at }
//   ventra_bot_stores/{storeId}         += { billing: { planId, initPoint, planAt, amount, preapprovalId, subStatus, paidUntil, cancelledAt }, costMonth, costUsd }
//   ventra_bot_stores/{storeId}/payments/{authorizedPaymentId}
//
// Prueba: node firebase/test/bot-billing.test.cjs
// ═══════════════════════════════════════════════════
const { nextPaidUntil } = require("./subscription-rules");

const CONFIG = ["ventra_config", "whatsappBot"];
const PLANS = "ventra_bot_plans";
const STORES = "ventra_bot_stores";
const DAY = 86400000;

/** Precio por defecto del extra (pesos por mes). Cuentas en docs/bot-whatsapp-precio.md */
const DEFAULT_PRICE = 39900;
/** Días que el bot sigue andando si el cobro del mes se atrasa (MP reintenta) */
const GRACE_DAYS = 3;
/** Pasados estos días sin pagar se libera el número en Kapso, para que deje de costar */
const RELEASE_DAYS = 7;
/** Planes de la cuenta con agenda que pueden sumar el bot */
const ELIGIBLE = new Set(["agenda_pro", "full", "prueba"]);
/** Un link de pago pendiente se reusa hasta 3 días */
const REUSE_MS = 3 * DAY;

/**
 * Lo que le cuesta a Ventra, en dólares (Kapso, diciembre 2026: kapso.com/pricing). Se elige solo el
 * plan de Kapso más barato para la cantidad de números. Meta NO entra: con meta_billing_mode
 * "customer_managed" (kapso.js) Meta le cobra al comercio, y las respuestas del bot entran en las
 * 1.000 por mes que Meta no cobra (el bot corta en 900, agenda-bot.js).
 */
const COSTS = {
  kapso: [
    { name: "Pro", base: 25, included: 3, extra: 10 },
    { name: "Platform", base: 299, included: 50, extra: 5 },
  ],
  // Claude Haiku 5.5 (US$ por millón de tokens), igual que ai.js
  haiku: { in: 0.1, out: 0.5 },
  // Lo que se queda Mercado Pago de cada cobro de suscripción (comisión + IVA), aproximado
  mpFee: 0.08,
};

const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : t ? Number(t) || Date.parse(t) || 0 : 0);
const monthOf = (now) => new Date(now - 3 * 3600000).toISOString().slice(0, 7); // hora de Argentina

/** Plan de Kapso más barato para n números. Pura. */
function kapsoFor(n) {
  if (!(n > 0)) return { name: "-", usd: 0, perNumber: 0 };
  const opts = COSTS.kapso.map((p) => ({ name: p.name, usd: p.base + Math.max(0, n - p.included) * p.extra }));
  const best = opts.sort((a, b) => a.usd - b.usd)[0];
  return { ...best, perNumber: best.usd / n };
}

/** US$ de una respuesta de Claude. Pura. */
function aiUsd(u = {}) {
  const p = COSTS.haiku;
  return ((u.input_tokens || 0) * p.in + (u.cache_creation_input_tokens || 0) * p.in * 1.25
    + (u.cache_read_input_tokens || 0) * p.in * 0.1 + (u.output_tokens || 0) * p.out) / 1e6;
}

/**
 * Cuentas del negocio del bot. Pura.
 * stores: [{ paying, aiUsd }] (los que tienen número conectado); dollar = dólar tarjeta.
 * Devuelve pesos por mes: ingreso neto (sin la comisión de MP), costos y ganancia, y el piso de
 * precio para no perder plata con el plan de Kapso que toca ahora.
 */
function economics({ price, stores, dollar }) {
  const numbers = stores.length;
  const paying = stores.filter((s) => s.paying).length;
  const kapso = kapsoFor(numbers);
  const ai = stores.reduce((n, s) => n + (Number(s.aiUsd) || 0), 0);
  const income = paying * price * (1 - COSTS.mpFee);
  const cost = (kapso.usd + ai) * dollar;
  // Con un número más: lo que cuesta el próximo comercio (el número extra y la IA de un mes cargado)
  const next = kapsoFor(numbers + 1).usd - kapso.usd;
  const busyAi = 900 * 0.003; // 900 respuestas al mes a ~US$ 0,003 cada una: el peor caso
  const floor = Math.ceil(((next + busyAi) * dollar) / (1 - COSTS.mpFee) / 100) * 100;
  return {
    numbers, paying, kapso, aiUsd: Math.round(ai * 100) / 100,
    income: Math.round(income), cost: Math.round(cost), profit: Math.round(income - cost),
    nextCost: Math.round((next + busyAi) * dollar), floor,
    margin: income > 0 ? Math.round(((income - cost) / income) * 100) : null,
  };
}

/** ¿El bot de este comercio está pago (o en los días de gracia)? Pura. */
function paidNow(cfg, now = Date.now()) {
  const b = (cfg && cfg.billing) || {};
  return ms(b.paidUntil) + GRACE_DAYS * DAY > now;
}

/** ¿Puede contestar? Habilitado a mano por Ventra (allowed: pruebas, regalos) o pago. Pura. */
function botAllowed(cfg, now = Date.now()) {
  return !!(cfg && (cfg.allowed || paidNow(cfg, now)));
}

/** ¿La cuenta puede contratar el bot? Pura. Devuelve "" o el motivo. */
function cannotBuy(acc, now = Date.now()) {
  const a = acc || {};
  if (!ELIGIBLE.has(a.plan)) return "El bot de WhatsApp viene para Ventra Agenda Pro y Ventra Full. Cambiá de plan desde Mi cuenta.";
  if (a.freeAccess) return "";
  if (a.trialNoCard || (a.trialEndsAt && ms(a.trialEndsAt) > now)) return "El bot se puede sumar cuando termina tu prueba gratis y se hace el primer cobro de tu plan.";
  if (a.status !== "active" || ms(a.paidUntil) + 7 * DAY < now) return "Tu plan no está al día. Cuando se acredite el pago vas a poder sumar el bot.";
  return "";
}

async function priceOf(db) {
  const d = (await db.collection(CONFIG[0]).doc(CONFIG[1]).get()).data() || {};
  const p = Math.round(Number(d.price));
  return p >= 1000 ? p : DEFAULT_PRICE;
}

async function setPrice(db, price) {
  const p = Math.round(Number(price));
  if (!(p >= 1000 && p <= 1000000)) throw Object.assign(new Error("Precio inválido"), { status: 400 });
  await db.collection(CONFIG[0]).doc(CONFIG[1]).set({ price: p, priceAt: new Date().toISOString() }, { merge: true });
  return p;
}

/** Lo que ve el dueño sobre el cobro. Pura. */
function view(cfg, price, now = Date.now()) {
  const b = (cfg && cfg.billing) || {};
  const pending = !!b.initPoint && !b.preapprovalId && now - ms(b.planAt) < REUSE_MS;
  return {
    price, amount: Number(b.amount) || price, paid: paidNow(cfg, now), gift: !!(cfg && cfg.allowed),
    paidUntil: ms(b.paidUntil) || null,
    renews: b.subStatus === "authorized",
    cancelled: !!b.preapprovalId && b.subStatus === "cancelled",
    pendingUrl: pending ? b.initPoint : null,
  };
}

/**
 * Link de pago del bot. mp = { createPlan(body) → { id, initPoint }, planBody }.
 * Se reusa el pendiente si el precio no cambió (tocar dos veces no arma dos suscripciones).
 */
async function checkout(db, mp, { uid, storeId, businessName, acc, now = Date.now() }) {
  const why = cannotBuy(acc, now);
  if (why) throw Object.assign(new Error(why), { status: 409 });
  const ref = db.collection(STORES).doc(storeId);
  const cfg = (await ref.get()).data() || {};
  if (paidNow(cfg, now) && (cfg.billing || {}).subStatus === "authorized") throw Object.assign(new Error("El bot ya está contratado"), { status: 409 });
  const price = await priceOf(db);
  const b = cfg.billing || {};
  if (b.initPoint && b.amount === price && !b.preapprovalId && now - ms(b.planAt) < REUSE_MS) return { initPoint: b.initPoint, price };
  const plan = await mp.createPlan(mp.planBody({
    reason: `Bot de WhatsApp · Ventra${businessName ? ` · ${String(businessName).slice(0, 40)}` : ""}`,
    amount: price, trialDays: 0, uid, backUrl: "https://ventra.store/cuenta.html?bot=ok",
  }));
  await db.collection(PLANS).doc(plan.id).set({ uid, storeId, amount: price, at: now });
  // Se guarda el estado anterior (paidUntil de un mes ya pagado) y se arma el link nuevo
  await ref.set({ billing: { ...b, planId: plan.id, initPoint: plan.initPoint, planAt: now, amount: price, preapprovalId: null, subStatus: "pending", prevSubId: replacedSub(b) } }, { merge: true });
  return { initPoint: plan.initPoint, price };
}

/** Suscripción anterior a dar de baja cuando se autorice la nueva (igual que en extras.js). Pura. */
const replacedSub = (b) => (b.preapprovalId && b.subStatus !== "cancelled" ? String(b.preapprovalId) : b.prevSubId || null);

/** Plan del bot de una suscripción de MP, o null si no es del bot. */
async function planOfSub(db, sub) {
  if (!sub || !sub.preapproval_plan_id) return null;
  const snap = await db.collection(PLANS).doc(String(sub.preapproval_plan_id)).get();
  return snap.exists ? { planId: snap.id, ...snap.data() } : null;
}

/**
 * Aviso de una suscripción del bot (alta, baja, pausa). Devuelve el storeId o null si no es del bot.
 * cancel(id) da de baja en MP una segunda suscripción del mismo comercio (tocó dos veces el link).
 */
async function applySub(db, sub, { cancel } = {}) {
  const p = await planOfSub(db, sub);
  if (!p) return null;
  const ref = db.collection(STORES).doc(p.storeId);
  const b = ((await ref.get()).data() || {}).billing || {};
  const id = String(sub.id);
  if (b.prevSubId === id && b.preapprovalId !== id) { // la reemplazada: no manda
    if (sub.status === "cancelled") await ref.set({ billing: { ...b, prevSubId: null } }, { merge: true });
    return p.storeId;
  }
  if (b.preapprovalId && b.preapprovalId !== id && sub.status === "authorized" && b.subStatus === "authorized") {
    if (cancel) await cancel(id); // si falla, Mercado Pago vuelve a avisar: si no, cobrarían las dos
    return p.storeId;
  }
  if (b.preapprovalId && b.preapprovalId !== id && sub.status !== "authorized") return p.storeId; // una vieja
  const upd = { ...b, preapprovalId: id, subStatus: sub.status, uid: p.uid, amount: Number(sub.auto_recurring && sub.auto_recurring.transaction_amount) || p.amount };
  if (sub.status === "cancelled" && !b.cancelledAt) upd.cancelledAt = Date.now();
  if (sub.status === "authorized") {
    upd.cancelledAt = null; upd.initPoint = null;
    if (b.prevSubId === id) upd.prevSubId = null;
    else if (b.prevSubId && cancel) upd.prevSubId = await cancel(b.prevSubId).then(() => null, () => b.prevSubId); // si falla, lo reintenta daily
  }
  // Solo lo que cambió: si justo entró el cobro, no se pisa el mes acreditado
  await ref.set({ billing: changedOf(b, upd) }, { merge: true });
  return p.storeId;
}

/** Campos de `next` distintos de los de `prev`. Pura. */
const changedOf = (prev, next) => Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && v !== prev[k]));

/**
 * Cobro mensual aprobado del bot: extiende el mes. Idempotente por cobro.
 * ap = authorized_payment de MP (ya aprobado). Devuelve true si se acreditó ahora.
 */
async function creditPayment(db, ap, sub) {
  const p = await planOfSub(db, sub);
  if (!p) return null;
  const ref = db.collection(STORES).doc(p.storeId);
  const payRef = ref.collection("payments").doc(String(ap.id));
  const paidAt = new Date(ap.date_created || ap.debit_date || Date.now());
  return db.runTransaction(async (tx) => {
    const [cur, done] = await Promise.all([tx.get(ref), tx.get(payRef)]);
    if (done.exists) return false;
    const b = (cur.data() || {}).billing || {};
    const prev = ms(b.paidUntil) ? new Date(ms(b.paidUntil)) : null;
    const until = nextPaidUntil(prev, paidAt, 1, GRACE_DAYS);
    tx.set(payRef, { amount: Number(ap.transaction_amount) || null, paidAt: paidAt.getTime(), newPaidUntil: until.getTime(), at: Date.now() });
    tx.set(ref, { billing: { ...b, paidUntil: until.getTime(), lastPaidAt: paidAt.getTime(), preapprovalId: b.preapprovalId || String(sub.id) } }, { merge: true });
    return true;
  });
}

/** Suma lo que costó la IA en el mes del comercio (para las cuentas del admin). */
async function addAiCost(db, admin, storeId, usage, now = Date.now()) {
  const usd = aiUsd(usage);
  if (!(usd > 0) || !storeId) return;
  const ref = db.collection(STORES).doc(storeId), month = monthOf(now);
  await db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() || {};
    const base = d.costMonth === month ? Number(d.costUsd) || 0 : 0;
    tx.set(ref, { costMonth: month, costUsd: Math.round((base + usd) * 1e6) / 1e6 }, { merge: true });
  });
}

/**
 * Pasada diaria. io = { creditApproved(preapprovalId), releaseNumber(phoneId), cancelSub(preapprovalId), logger }
 *  - cobros del bot que MP no avisó (como ventraSubscriptionReconcile);
 *  - el bot sin pagar hace RELEASE_DAYS días: se apaga y se libera el número en Kapso (deja de costar);
 *  - la cuenta dejó de pagar el plan: se da de baja el cobro del bot (no se cobra un bot que no contesta).
 */
async function daily(db, io, now = Date.now()) {
  const snap = await db.collection(STORES).get();
  const out = { checked: 0, released: [], cancelled: [] };
  for (const doc of snap.docs) {
    const cfg = doc.data(), b = cfg.billing || {};
    if (cfg.allowed) continue; // habilitado a mano: no se cobra ni se libera
    try {
      const until = ms(b.paidUntil);
      if (b.preapprovalId && b.subStatus === "authorized" && until - 2 * DAY < now) {
        out.checked++;
        await io.creditApproved(b.preapprovalId);
      }
      const fresh = (await doc.ref.get()).data() || {};
      const fb = fresh.billing || {};
      if (fresh.phoneNumberId && ms(fb.paidUntil) + RELEASE_DAYS * DAY < now && now - ms(fb.planAt) > REUSE_MS) {
        await io.releaseNumber(fresh.phoneNumberId);
        await db.collection("ventra_bot_numbers").doc(fresh.phoneNumberId).delete();
        await doc.ref.set({ enabled: false, phoneNumberId: null, status: "released", releasedAt: now }, { merge: true });
        out.released.push(doc.id);
      }
      // La suscripción que se reemplazó y no se pudo dar de baja en el momento
      if (fb.prevSubId && fb.preapprovalId && fb.preapprovalId !== fb.prevSubId && fb.subStatus === "authorized") {
        try {
          await io.cancelSub(fb.prevSubId);
          fb.prevSubId = null;
          await doc.ref.set({ billing: { prevSubId: null } }, { merge: true });
        } catch (e) { if (io.logger) io.logger.warn(`Bot de turnos: no se pudo dar de baja la suscripción anterior de ${doc.id}`, e.message); }
      }
      if (fb.preapprovalId && fb.subStatus === "authorized" && fb.uid) {
        const acc = (await db.collection("ventra_accounts").doc(fb.uid).get()).data() || {};
        const lapsed = !acc.freeAccess && (acc.status === "cancelled" || !ELIGIBLE.has(acc.plan) || ms(acc.paidUntil) + 14 * DAY < now);
        if (lapsed) {
          await io.cancelSub(fb.preapprovalId);
          await doc.ref.set({ billing: { ...fb, subStatus: "cancelled", cancelledAt: now, cancelReason: "plan" } }, { merge: true });
          out.cancelled.push(doc.id);
        }
      }
    } catch (err) {
      if (io.logger) io.logger.warn(`Bot de turnos: no se pudo revisar el cobro de ${doc.id}`, err.message);
    }
  }
  return out;
}

/** Resumen para el admin: comercios, precio y cuentas del mes. */
async function report(db, { dollar, now = Date.now() }) {
  const price = await priceOf(db);
  const month = monthOf(now);
  const snap = await db.collection(STORES).get();
  const rows = [];
  for (const doc of snap.docs) {
    const d = doc.data(), b = d.billing || {};
    if (!d.phoneNumberId && !b.preapprovalId && !d.allowed) continue;
    const store = (await db.collection("ventra_stores").doc(doc.id).get()).data() || {};
    rows.push({
      storeId: doc.id, name: store.businessName || doc.id, connected: !!d.phoneNumberId && d.status === "connected", enabled: !!d.enabled,
      gift: !!d.allowed, paying: paidNow(d, now) && !d.allowed, subStatus: b.subStatus || null, paidUntil: ms(b.paidUntil) || null,
      amount: b.amount || null, used: d.month === month ? Number(d.used) || 0 : 0, aiUsd: d.costMonth === month ? Number(d.costUsd) || 0 : 0,
    });
  }
  const withNumber = rows.filter((r) => r.connected);
  return { price, dollar, month, rows, ...economics({ price, dollar, stores: withNumber }) };
}

module.exports = {
  DEFAULT_PRICE, GRACE_DAYS, RELEASE_DAYS, ELIGIBLE, COSTS, PLANS, STORES,
  kapsoFor, aiUsd, economics, paidNow, botAllowed, cannotBuy, priceOf, setPrice, view,
  checkout, planOfSub, applySub, creditPayment, addAiCost, daily, report,
};
