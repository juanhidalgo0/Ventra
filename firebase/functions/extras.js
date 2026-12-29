// ═══════════════════════════════════════════════════
// Funciones premium: extras mensuales que se suman al plan, cada uno con su propia suscripción de
// Mercado Pago (igual que el bot de turnos en bot-billing.js). El primero es el Control de anulaciones.
//
// Estado de cada extra en la cuenta:
//   ventra_accounts/{uid}.extras.{key} = { manual: 'on' | 'off' | null, billing: { planId, initPoint, planAt,
//       amount, preapprovalId, subStatus, paidUntil, lastPaidAt, cancelledAt } }
//   ventra_extra_plans/{mpPlanId}       = { uid, key, amount, at }
//   ventra_accounts/{uid}/extra_payments/{authorizedPaymentId}
//
// Prendido si: Ventra lo regaló (manual 'on'), está pago (más GRACE_DAYS) o está en la prueba de
// TRIAL_DAYS (desde que salió el extra para las cuentas de antes, desde el alta para las nuevas; o, con
// trial "activation", desde que el dueño lo prueba por primera vez: startTrial; con trial "none", sin prueba).
// manual 'off' lo apaga aunque esté en prueba (Kiosco Paulos 6, a pedido del dueño de Ventra).
// requires: otro extra que tiene que estar prendido (WhatsApp de Conecta necesita Conecta).
// hidden: todavía no se ofrece (no sale en Mi cuenta ni se puede contratar; Ventra lo puede regalar a mano).
//
// La caja se entera por un ajuste del comercio que viaja por la sincronización (store_settings en
// Neon, escrito como "nube"): `void_control` '1' / '0' y `void_control_info` { why, until, price }
// para mostrar la prueba y el precio. Lo usan la PC, la caja web, ventraNotify y el resumen de WhatsApp.
//
// Prueba: node firebase/test/extras.test.cjs
// ═══════════════════════════════════════════════════
const { nextPaidUntil } = require("./subscription-rules");

const DAY = 86400000;
/** Días que sigue andando si el cobro del mes se atrasa (MP reintenta) */
const GRACE_DAYS = 3;
/** Prueba gratis de cada extra */
const TRIAL_DAYS = 7;
/** Un link de pago pendiente se reusa hasta 3 días */
const REUSE_MS = 3 * DAY;
const PLANS = "ventra_extra_plans";
/** Planes que traen la caja: los extras de la caja se pueden sumar solo con ellos */
const CAJA_PLANS = new Set(["full", "caja", "prueba"]);
/** Conecta se suma a cualquier plan pago (y será también un plan solo: "conecta") */
const ANY_PLAN = new Set(["full", "caja", "tienda", "agenda", "agenda_pro", "conecta", "prueba"]);

const EXTRAS = {
  voidControl: {
    name: "Control de anulaciones",
    pitch: "Te avisa al celular cuando un empleado saca productos del ticket o borra productos, con un puntaje de sospecha por cajero.",
    price: 9900,
    // Salió como premium el 15/12/2026: las cuentas de antes tienen 7 días desde ese día
    launch: Date.parse("2026-12-15T00:00:00-03:00"),
    setting: "void_control",
  },
  // Ventra Conecta (docs/prompt-ventra-conecta.md): Instagram, Facebook, chat web y Telegram en una bandeja con IA,
  // y las publicaciones automáticas. Todo Conecta es esta premium (conecta/premium.js).
  // Oculto hasta el lanzamiento (etapa 8). Decidido 18/12: $24.900 y WhatsApp aparte por $15.000.
  conecta: {
    name: "Ventra Conecta",
    pitch: "Instagram, Facebook y el chat de tu tienda en una sola bandeja, con una IA que contesta sola, arma pedidos y te avisa cuando hace falta una persona.",
    price: 24900,
    plans: ANY_PLAN,
    trial: "activation",
    launch: Date.parse("2026-12-18T00:00:00-03:00"),
    hidden: true,
  },
  // El número de WhatsApp sale por Kapso (~$21.500 por mes por número): sin prueba gratis, el primer mes se cobra al sumarlo.
  conectaWhatsapp: {
    name: "WhatsApp en Ventra Conecta",
    pitch: "Tu WhatsApp en la misma bandeja: la IA contesta, y vos seguís usando WhatsApp en tu celular.",
    price: 15000,
    plans: ANY_PLAN,
    requires: "conecta",
    trial: "none",
    launch: Date.parse("2026-12-18T00:00:00-03:00"),
    hidden: true,
  },
};
/** Los que se muestran y se pueden contratar */
const listed = () => Object.keys(EXTRAS).filter((k) => !EXTRAS[k].hidden);

const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : t ? Number(t) || Date.parse(t) || 0 : 0);
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const extraOf = (key) => {
  const ex = EXTRAS[key];
  if (!ex) throw err("No existe esa función");
  return ex;
};

/** ¿Está pago (o en los días de gracia)? Pura. */
const paidNow = (cfg, now = Date.now()) => ms(((cfg && cfg.billing) || {}).paidUntil) + GRACE_DAYS * DAY > now;

/** Fin de la prueba del extra para esta cuenta (0 si no tiene). Pura. */
function trialEnd(acc, key) {
  const ex = extraOf(key);
  if (ex.trial === "none") return 0;
  if (ex.trial === "activation") {
    const started = ms(((((acc || {}).extras) || {})[key] || {}).trialStartedAt);
    return started ? started + TRIAL_DAYS * DAY : 0;
  }
  const created = ms((acc || {}).createdAt);
  return Math.max(created || ex.launch, ex.launch) + TRIAL_DAYS * DAY;
}

/**
 * ¿Lo tiene prendido? Pura.
 * why: 'gift' (regalado) | 'off' (apagado a mano) | 'needs' (falta el extra que requiere) | 'paid' | 'trial'
 *      | 'available' (prueba sin empezar) | 'expired'; until: hasta cuándo (ms) o null.
 */
function state(acc, key, now = Date.now()) {
  const ex = extraOf(key);
  const cfg = (((acc || {}).extras) || {})[key] || {};
  if (cfg.manual === "on") return { on: true, why: "gift", until: null };
  if (cfg.manual === "off") return { on: false, why: "off", until: null };
  if (ex.requires && !state(acc, ex.requires, now).on) return { on: false, why: "needs", until: null };
  if (paidNow(cfg, now)) return { on: true, why: "paid", until: ms(cfg.billing.paidUntil) };
  const end = trialEnd(acc, key);
  if (now < end) return { on: true, why: "trial", until: end };
  if (ex.trial === "activation" && !cfg.trialStartedAt) return { on: false, why: "available", until: null };
  return { on: false, why: "expired", until: null };
}

/** Empieza la prueba de un extra con trial "activation" (una sola vez por cuenta). Devuelve el estado. */
async function startTrial(db, uid, key, now = Date.now()) {
  const ex = extraOf(key);
  if (ex.trial !== "activation") throw err("Esta función no tiene prueba gratis", 409);
  const ref = db.collection("ventra_accounts").doc(uid);
  const acc = (await ref.get()).data();
  if (!acc) throw err("No encontramos tu cuenta de Ventra", 404);
  const why = cannotBuy(acc, key, now);
  if (why && why !== "Ya la tenés sumada.") throw err(why, 409);
  if (!((acc.extras || {})[key] || {}).trialStartedAt) {
    await ref.set({ extras: { [key]: { trialStartedAt: now } } }, { merge: true });
    acc.extras = { ...(acc.extras || {}), [key]: { ...((acc.extras || {})[key] || {}), trialStartedAt: now } };
  }
  return state(acc, key, now);
}

/** Lo que ve el dueño (Mi cuenta y la app). Pura. */
function view(acc, key, now = Date.now()) {
  const ex = extraOf(key);
  const cfg = (((acc || {}).extras) || {})[key] || {};
  const b = cfg.billing || {};
  const s = state(acc, key, now);
  return {
    key, name: ex.name, pitch: ex.pitch, price: Number(b.amount) || ex.price, ...s,
    renews: b.subStatus === "authorized",
    cancelled: !!b.preapprovalId && b.subStatus === "cancelled",
    pendingUrl: b.initPoint && !b.preapprovalId && now - ms(b.planAt) < REUSE_MS ? b.initPoint : null,
    canBuy: !cannotBuy(acc, key, now),
  };
}

/** ¿Puede contratarlo? Pura. "" o el motivo. */
function cannotBuy(acc, key, now = Date.now()) {
  extraOf(key);
  const a = acc || {};
  const cfg = ((a.extras || {})[key]) || {};
  const ex = EXTRAS[key];
  if (!a.freeAccess && !(ex.plans || CAJA_PLANS).has(a.plan)) return ex.plans ? "Necesitás un plan de Ventra activo para sumarla." : "Esta función es para la caja: viene con Ventra Full.";
  if (ex.requires && !state(a, ex.requires, now).on) return `Primero sumá ${EXTRAS[ex.requires].name}.`;
  if (paidNow(cfg, now) && (cfg.billing || {}).subStatus === "authorized") return "Ya la tenés sumada.";
  return "";
}

/**
 * Link de pago. mp = { createPlan(body) → { id, initPoint }, planBody }.
 * Se reusa el pendiente si el precio no cambió (tocar dos veces no arma dos suscripciones).
 */
async function checkout(db, mp, { uid, key, acc, businessName, now = Date.now() }) {
  const ex = extraOf(key);
  if (ex.hidden) throw err("Esta función todavía no está disponible", 409);
  const why = cannotBuy(acc, key, now);
  if (why) throw err(why, 409);
  const cfg = ((acc.extras || {})[key]) || {};
  const b = cfg.billing || {};
  if (b.initPoint && b.amount === ex.price && !b.preapprovalId && now - ms(b.planAt) < REUSE_MS) return { initPoint: b.initPoint, price: ex.price };
  // Si todavía tiene días pagos o de prueba, el primer cobro espera a que terminen
  const s = state(acc, key, now);
  const waitDays = s.on && s.until ? Math.max(0, Math.min(30, Math.floor((s.until - now) / DAY))) : 0;
  const body = mp.planBody({
    reason: `${ex.name} · Ventra${businessName ? ` · ${String(businessName).slice(0, 40)}` : ""}`,
    amount: ex.price, trialDays: waitDays, uid, backUrl: "https://ventra.store/cuenta.html?premium=ok#premium",
  });
  // Que nunca se confunda con la suscripción de la cuenta (uidOfSubscription mira external_reference)
  body.external_reference = `extra|${key}|${uid}`;
  const plan = await mp.createPlan(body);
  await db.collection(PLANS).doc(plan.id).set({ uid, key, amount: ex.price, at: now });
  await db.collection("ventra_accounts").doc(uid).set({
    extras: { [key]: { billing: { ...b, planId: plan.id, initPoint: plan.initPoint, planAt: now, amount: ex.price, preapprovalId: null, subStatus: "pending", prevSubId: replacedSub(b) } } },
  }, { merge: true });
  return { initPoint: plan.initPoint, price: ex.price };
}

/**
 * Suscripción anterior que hay que dar de baja cuando se autorice la nueva: tenía la tarjeta rechazada
 * y Mercado Pago todavía puede volver a cobrarla (serían dos débitos). Pura.
 */
const replacedSub = (b) => (b.preapprovalId && b.subStatus !== "cancelled" ? String(b.preapprovalId) : b.prevSubId || null);

/** Extra de una suscripción de MP, o null si no es de un extra. */
async function planOfSub(db, sub) {
  if (!sub) return null;
  const ref = String(sub.external_reference || "");
  if (sub.preapproval_plan_id) {
    const snap = await db.collection(PLANS).doc(String(sub.preapproval_plan_id)).get();
    if (snap.exists) return { planId: snap.id, ...snap.data() };
  }
  const m = ref.match(/^extra\|(\w+)\|(.+)$/);
  return m && EXTRAS[m[1]] ? { planId: sub.preapproval_plan_id || null, key: m[1], uid: m[2], amount: EXTRAS[m[1]].price } : null;
}

/** Suscripción viva de MP para el primer cobro esperado (con días por delante) */
const firstPaidUntil = (sub) => {
  const d = Date.parse((sub.auto_recurring && sub.auto_recurring.start_date) || sub.next_payment_date || "");
  return Number.isFinite(d) && d > Date.now() ? d : 0;
};

/**
 * Aviso de una suscripción (alta, baja, pausa). Devuelve { uid, key } o null si no es de un extra.
 * cancel(id) da de baja en MP una segunda suscripción del mismo extra (tocó dos veces el link).
 */
async function applySub(db, sub, { cancel } = {}) {
  const p = await planOfSub(db, sub);
  if (!p) return null;
  const ref = db.collection("ventra_accounts").doc(p.uid);
  const acc = (await ref.get()).data() || {};
  const b = (((acc.extras || {})[p.key]) || {}).billing || {};
  const id = String(sub.id);
  // Novedades de la reemplazada: no manda (y si ya está de baja, no hay nada más que hacer)
  if (b.prevSubId === id && b.preapprovalId !== id) {
    if (sub.status === "cancelled") await ref.set({ extras: { [p.key]: { billing: { ...b, prevSubId: null } } } }, { merge: true });
    return { uid: p.uid, key: p.key };
  }
  if (b.preapprovalId && b.preapprovalId !== id && sub.status === "authorized" && b.subStatus === "authorized") {
    if (cancel) await cancel(id); // si falla, Mercado Pago vuelve a avisar: si no, cobrarían las dos
    return { uid: p.uid, key: p.key };
  }
  if (b.preapprovalId && b.preapprovalId !== id && sub.status !== "authorized") return { uid: p.uid, key: p.key }; // una vieja
  const upd = { ...b, preapprovalId: id, subStatus: sub.status, amount: Number(sub.auto_recurring && sub.auto_recurring.transaction_amount) || p.amount };
  if (sub.status === "cancelled" && !b.cancelledAt) upd.cancelledAt = Date.now();
  if (sub.status === "authorized") {
    upd.cancelledAt = null; upd.initPoint = null;
    // Contratado durante la prueba: queda prendido hasta el primer cobro (MP lo hace al terminar la espera)
    const first = firstPaidUntil(sub);
    if (first > ms(upd.paidUntil)) upd.paidUntil = first;
    if (b.prevSubId === id) upd.prevSubId = null;
    else if (b.prevSubId && cancel) upd.prevSubId = await cancel(b.prevSubId).then(() => null, () => b.prevSubId); // si falla, lo reintenta hourly
  }
  // Solo lo que cambió: si justo entró el cobro, no se pisa el mes acreditado
  await ref.set({ extras: { [p.key]: { billing: changedOf(b, upd) } } }, { merge: true });
  return { uid: p.uid, key: p.key };
}

/** Campos de `next` distintos de los de `prev`. Pura. */
const changedOf = (prev, next) => Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && v !== prev[k]));

/** Cobro mensual aprobado: extiende el mes. Idempotente por cobro. null si no es de un extra. */
async function creditPayment(db, ap, sub) {
  const p = await planOfSub(db, sub);
  if (!p) return null;
  const ref = db.collection("ventra_accounts").doc(p.uid);
  const payRef = ref.collection("extra_payments").doc(String(ap.id));
  const paidAt = new Date(ap.date_created || ap.debit_date || Date.now());
  const credited = await db.runTransaction(async (tx) => {
    const [cur, done] = await Promise.all([tx.get(ref), tx.get(payRef)]);
    if (done.exists) return false;
    const b = ((((cur.data() || {}).extras) || {})[p.key] || {}).billing || {};
    const prev = ms(b.paidUntil) ? new Date(ms(b.paidUntil)) : null;
    const until = nextPaidUntil(prev, paidAt, 1, GRACE_DAYS);
    tx.set(payRef, { key: p.key, amount: Number(ap.transaction_amount) || null, paidAt: paidAt.getTime(), newPaidUntil: until.getTime(), at: Date.now() });
    tx.set(ref, { extras: { [p.key]: { billing: { ...b, paidUntil: until.getTime(), lastPaidAt: paidAt.getTime(), preapprovalId: b.preapprovalId || String(sub.id) } } } }, { merge: true });
    return true;
  });
  return { uid: p.uid, key: p.key, credited };
}

// ── Ajuste del comercio en la nube (Neon) ──
const run = (sql, text, params) => (typeof sql.query === "function" ? sql.query(text, params) : sql(text, params));

/** Valores de store_settings para un extra. Pura. */
function settingValues(acc, key, now = Date.now()) {
  const ex = extraOf(key);
  if (!ex.setting) return {}; // Conecta vive en la nube: no hay ajuste que mandar a la caja
  const s = state(acc, key, now);
  return {
    [ex.setting]: s.on ? "1" : "0",
    [`${ex.setting}_info`]: JSON.stringify({ why: s.why, until: s.until ? new Date(s.until).toISOString() : null, price: view(acc, key, now).price }),
  };
}

/**
 * Escribe en la nube del comercio lo que cambió (como un ajuste tocado por "nube": las cajas lo bajan
 * en la próxima sincronización). Solo si el comercio ya sincroniza. Devuelve las claves escritas.
 */
async function pushSettings(sql, uid, values, now = Date.now()) {
  const tenant = await run(sql, `SELECT 1 FROM sync_tenants WHERE tenant_id = $1`, [uid]);
  if (!tenant.length) return [];
  const ids = Object.keys(values);
  const cur = await run(sql, `SELECT id, data->>'value' AS value FROM sync_rows WHERE tenant_id = $1 AND tbl = 'store_settings' AND id = ANY($2) AND NOT deleted`, [uid, ids]);
  const parse = (v) => { try { return JSON.parse(v); } catch { return v; } };
  const changed = ids.filter((id) => { const r = cur.find((x) => x.id === id); return !r || parse(r.value) !== values[id]; });
  const stamp = new Date(now).toISOString().slice(0, 19).replace("T", " ");
  for (const id of changed) {
    const data = { id, value: JSON.stringify(values[id]), updated_at: stamp };
    await run(sql, `INSERT INTO sync_rows AS cur (tenant_id, tbl, id, data, deleted, device_id, ts, seq, updated_at)
      VALUES ($1, 'store_settings', $2, $3::jsonb, false, 'nube', $4, nextval('sync_seq'), now())
      ON CONFLICT (tenant_id, tbl, id) DO UPDATE SET data = EXCLUDED.data, deleted = false, device_id = 'nube', ts = EXCLUDED.ts, seq = EXCLUDED.seq, updated_at = now()`,
    [uid, id, JSON.stringify(data), String(now)]);
  }
  return changed;
}

/** Lleva a la nube del comercio el estado de todos los extras de una cuenta. */
async function syncAccount(sql, uid, acc, now = Date.now()) {
  const values = Object.keys(EXTRAS).reduce((o, key) => ({ ...o, ...settingValues(acc, key, now) }), {});
  return pushSettings(sql, uid, values, now);
}

/**
 * Pasada de cada hora. io = { sql, creditApproved(preapprovalId), cancelSub(preapprovalId), logger }
 *  - cobros que MP no avisó; - la cuenta dejó de pagar el plan: se da de baja el cobro del extra;
 *  - el ajuste de cada comercio al día (empieza o termina la prueba, vence el mes).
 */
async function hourly(db, io, now = Date.now()) {
  const snap = await db.collection("ventra_accounts").get();
  const out = { synced: 0, credited: 0, cancelled: [] };
  for (const doc of snap.docs) {
    let acc = doc.data();
    try {
      for (const key of Object.keys(EXTRAS)) {
        const b = (((acc.extras || {})[key]) || {}).billing || {};
        if (b.preapprovalId && b.subStatus === "authorized" && ms(b.paidUntil) - 2 * DAY < now && io.creditApproved) {
          await io.creditApproved(b.preapprovalId);
          out.credited++;
          acc = (await doc.ref.get()).data() || {};
        }
        if (b.prevSubId && b.preapprovalId && b.preapprovalId !== b.prevSubId && b.subStatus === "authorized" && io.cancelSub) {
          // Si falla se prueba en la próxima hora, sin frenar el resto de la cuenta
          try {
            await io.cancelSub(b.prevSubId);
            b.prevSubId = null;
            await doc.ref.set({ extras: { [key]: { billing: { prevSubId: null } } } }, { merge: true });
          } catch (e) { if (io.logger) io.logger.warn(`Funciones premium: no se pudo dar de baja la suscripción anterior de ${doc.id}`, e.message); }
        }
        const lapsed = !acc.freeAccess && (acc.status === "cancelled" || ms(acc.paidUntil) + 14 * DAY < now);
        if (b.preapprovalId && b.subStatus === "authorized" && lapsed && io.cancelSub) {
          await io.cancelSub(b.preapprovalId);
          await doc.ref.set({ extras: { [key]: { billing: { ...b, subStatus: "cancelled", cancelledAt: now, cancelReason: "plan" } } } }, { merge: true });
          out.cancelled.push(doc.id);
        }
      }
      if ((await syncAccount(io.sql, doc.id, acc, now)).length) out.synced++;
    } catch (e) {
      if (io.logger) io.logger.warn(`Funciones premium: no se pudo revisar ${doc.id}`, e.message);
    }
  }
  return out;
}

module.exports = {
  EXTRAS, GRACE_DAYS, TRIAL_DAYS, PLANS, CAJA_PLANS, ANY_PLAN, listed,
  paidNow, trialEnd, state, startTrial, view, cannotBuy, checkout, planOfSub, applySub, creditPayment,
  settingValues, pushSettings, syncAccount, hourly,
};
