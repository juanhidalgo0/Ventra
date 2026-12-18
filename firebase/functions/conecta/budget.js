// ═══════════════════════════════════════════════════
// Conecta · cuánto gasta la IA de cada comercio y que Ventra nunca pierda plata.
//  - Cada comercio tiene un tope de gasto de IA por mes (US$): el de Ventra por defecto o el que fija Ventra
//    desde el panel (ventra_conecta/{storeId}.ai.monthlyBudgetUsd).
//  - Todo lo que usa IA suma acá: respuestas a mensajes y comentarios, ensayos, sugerencias y los textos de
//    las publicaciones automáticas (ventra_conecta/{storeId}/usage/{AAAA-MM}.costUsd).
//  - Al 80% se le avisa al dueño una vez por mes; al llegar al tope, otro aviso, y los mensajes pasan a él
//    (el cliente recibe un aviso fijo, sin IA). Lo del mes siguiente arranca de cero.
//  - report(): las cuentas por comercio para el panel de Ventra (lo que paga, lo que gasta y lo que queda).
// Prueba: node firebase/test/conecta-budget.test.cjs
// ═══════════════════════════════════════════════════
const D = require("./db");
const premium = require("./premium");

const { TS, FV } = D;

/** Tope por defecto (US$ por comercio por mes) */
const DEFAULT_CAP_USD = 5;
/** Aviso al dueño cuando llega a esta parte del tope */
const WARN_AT = 0.8;
/** Lo que se queda Mercado Pago de cada cobro (comisión + IVA), aproximado, igual que bot-billing.js */
const MP_FEE = 0.08;

/** Tope del comercio. Pura. */
function capOf(cfg) {
  const n = Number(((cfg && cfg.ai) || {}).monthlyBudgetUsd);
  return n > 0 ? n : DEFAULT_CAP_USD;
}

/** { spent, cap, left, pct } del mes. Pura. */
function stateOf(usage, cfg) {
  const spent = Number((usage || {}).costUsd) || 0;
  const cap = capOf(cfg);
  return { spent, cap, left: Math.max(0, cap - spent), pct: cap > 0 ? spent / cap : 1 };
}

async function state(db, storeId, cfg) {
  return stateOf((await D.usageRef(db, storeId).get()).data(), cfg);
}

/** ¿Le queda cupo este mes? */
const left = async (db, storeId, cfg) => (await state(db, storeId, cfg)).left > 0;

/** Qué aviso toca después de gastar. Pura. Devuelve "tope", "casi" o null (cada uno una sola vez por mes). */
function warningFor(usage, cfg) {
  const u = usage || {};
  const s = stateOf(u, cfg);
  if (s.pct >= 1 && !u.warnedCap) return "tope";
  if (s.pct >= WARN_AT && !u.warnedCap && !u.warnedSoon) return "casi";
  return null;
}

const MESSAGES = {
  casi: {
    title: "La IA de Conecta ya usó casi todo el mes",
    body: "Usó el 80% de lo que tiene para este mes. Cuando llegue al tope, los mensajes te llegan a vos para que los contestes.",
  },
  tope: {
    title: "La IA de Conecta llegó al tope del mes",
    body: "Hasta fin de mes los mensajes te llegan a vos para que los contestes. El mes que viene vuelve a contestar sola.",
  },
};

/**
 * Anota lo que gastó la IA y avisa al dueño si cruzó el 80% o el tope (una vez cada uno por mes).
 * notify(ownerUid, { title, body, storeId, convId }) como en engine.js. Devuelve el aviso que salió, o null.
 */
async function charge(db, storeId, cfg, cost, field, { notify = null } = {}) {
  await D.addUsage(db, storeId, cost, field);
  if (!(cost > 0)) return null;
  const ref = D.usageRef(db, storeId);
  // En una transacción: si contestan dos a la vez, el aviso sale una sola vez
  const kind = await db.runTransaction(async (tx) => {
    const u = (await tx.get(ref)).data() || {};
    const k = warningFor(u, cfg);
    if (k) tx.set(ref, k === "tope" ? { warnedCap: TS().now() } : { warnedSoon: TS().now() }, { merge: true });
    return k;
  });
  if (!kind) return null;
  const s = await state(db, storeId, cfg);
  await D.logActivity(db, storeId, { by: "bot", action: kind === "tope" ? "llegó al tope de IA del mes" : "usó el 80% de la IA del mes", detail: `US$ ${s.spent.toFixed(2)} de ${s.cap.toFixed(2)}` });
  if (notify && cfg.ownerUid) {
    await notify(cfg.ownerUid, { ...MESSAGES[kind], storeId, convId: `tope-${kind}` }).catch(() => null);
  }
  return kind;
}

/** Cambia el tope de un comercio (lo hace Ventra). usd vacío o 0: vuelve al de Ventra. */
async function setCap(db, storeId, usd, by) {
  const ref = D.root(db, storeId);
  if (!(await ref.get()).exists) throw D.bad("Ese comercio no tiene Conecta todavía", 404);
  const n = Math.round(Number(usd) * 100) / 100;
  if (usd !== null && usd !== "" && usd !== undefined && !(n >= 0 && n <= 200)) throw D.bad("El tope va de 0 a 200 dólares");
  const cap = n > 0 ? n : null;
  await ref.set({ ai: { monthlyBudgetUsd: cap === null ? FV().delete() : cap } }, { merge: true });
  // Con más cupo, si ya había llegado al tope se le vuelve a avisar cuando lo alcance
  const u = (await D.usageRef(db, storeId).get()).data() || {};
  const s = stateOf(u, { ai: { monthlyBudgetUsd: cap } });
  if (s.pct < 1 && u.warnedCap) await D.usageRef(db, storeId).set({ warnedCap: FV().delete(), ...(s.pct < WARN_AT ? { warnedSoon: FV().delete() } : {}) }, { merge: true });
  await D.logActivity(db, storeId, { by, action: "cambió el tope de IA del mes", detail: cap === null ? `el de Ventra (US$ ${DEFAULT_CAP_USD})` : `US$ ${cap}` });
  return { cap: cap === null ? DEFAULT_CAP_USD : cap, custom: cap !== null };
}

/**
 * Cuentas de un comercio en pesos. Pura.
 * premium: { on, why, price }; dollar: dólar tarjeta. Solo cobra el que pagó (why "paid"): prueba y regalo no.
 */
function economicsOf({ usage, cfg, premium: p, dollar }) {
  const s = stateOf(usage, cfg);
  const paying = !!(p && p.on && p.why === "paid");
  const income = paying ? Math.round((Number(p.price) || 0) * (1 - MP_FEE)) : 0;
  const cost = Math.round(s.spent * dollar);
  const worst = Math.round(s.cap * dollar);
  return {
    spentUsd: Math.round(s.spent * 10000) / 10000, capUsd: s.cap, pct: Math.round(s.pct * 100),
    paying, why: (p && p.why) || null, price: (p && p.price) || 0,
    income, cost, profit: income - cost,
    // Si gastara todo el tope: lo que quedaría (negativo = el tope es más alto que lo que paga)
    worstProfit: income - worst,
    replies: (Number((usage || {}).dmReplies) || 0) + (Number((usage || {}).commentReplies) || 0),
    posts: Number((usage || {}).postCopies) || 0,
  };
}

/** Las cuentas de todos los comercios con Conecta para el panel de Ventra. */
async function report(db, { dollar, now = Date.now() } = {}) {
  const snap = await db.collection(D.ROOT).get();
  const stores = await Promise.all(snap.docs.map(async (d) => {
    const cfg = d.data() || {};
    const [usage, p] = await Promise.all([
      D.usageRef(db, d.id).get().then((u) => u.data() || {}),
      premium.of(db, cfg, now).catch(() => null),
    ]);
    return {
      storeId: d.id, uid: cfg.ownerUid || null, name: cfg.businessName || d.id, allowed: !!cfg.allowed,
      customCap: Number((cfg.ai || {}).monthlyBudgetUsd) > 0,
      ...economicsOf({ usage, cfg, premium: p, dollar }),
    };
  }));
  stores.sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
  const sum = (k) => stores.reduce((n, s) => n + (s[k] || 0), 0);
  return {
    month: D.monthKey(), dollar, defaultCapUsd: DEFAULT_CAP_USD,
    totals: { stores: stores.length, paying: stores.filter((s) => s.paying).length, income: sum("income"), cost: sum("cost"), profit: sum("profit"), spentUsd: Math.round(sum("spentUsd") * 100) / 100 },
    stores,
  };
}

module.exports = { DEFAULT_CAP_USD, WARN_AT, MP_FEE, MESSAGES, capOf, stateOf, state, left, warningFor, charge, setCap, economicsOf, report };
