// Cobro del bot de turnos (functions/bot-billing.js): base y Mercado Pago falsos. No sale nada a la red.
//   node firebase/test/bot-billing.test.cjs
const assert = require("assert");
const path = require("path");
const { fakeAdmin, fakeDb, ts } = require("./fake-firestore.cjs");

const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
const B = require("../functions/bot-billing");

const DAY = 86400000;
const NOW = Date.parse("2026-12-12T15:00:00Z");
let ok = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 5).join("\n      ")}`); }
};
const S = "store1";
const paidAcc = { plan: "agenda_pro", status: "active", paidUntil: ts(NOW + 20 * DAY) };
const world = (bot = {}, acc = paidAcc) => fakeDb({
  ventra_accounts: { u1: acc },
  ventra_stores: { [S]: { ownerUid: "u1", businessName: "Los Santos" } },
  ventra_bot_stores: { [S]: { ...bot } },
});
const fakeMp = () => { const plans = []; return { plans, planBody: (o) => o, createPlan: async (body) => { plans.push(body); return { id: "plan" + plans.length, initPoint: "https://mp/" + plans.length }; } }; };
const sub = (id, status, planId = "plan1", amount = 39900) => ({ id, status, preapproval_plan_id: planId, auto_recurring: { transaction_amount: amount } });

(async () => {
  await t("costos de Kapso: elige el plan más barato según la cantidad de números", () => {
    assert.deepStrictEqual([0, 1, 3, 4, 10, 30, 50, 60].map((n) => B.kapsoFor(n).usd), [0, 25, 25, 35, 95, 295, 299, 349]);
    assert.strictEqual(B.kapsoFor(40).name, "Platform");
  });

  await t("cuentas: con 2 comercios pagando ya no se pierde; el piso de precio cubre al próximo", () => {
    const one = B.economics({ price: 39900, dollar: 2150, stores: [{ paying: true, aiUsd: 1 }] });
    assert.ok(one.profit < 0, "con uno solo el plan Pro de Kapso no se cubre");
    const two = B.economics({ price: 39900, dollar: 2150, stores: [{ paying: true, aiUsd: 1 }, { paying: true, aiUsd: 1 }] });
    assert.ok(two.profit > 0, JSON.stringify(two));
    const four = B.economics({ price: 39900, dollar: 2150, stores: Array(4).fill({ paying: true, aiUsd: 2 }) });
    assert.ok(four.floor < 39900 && four.floor > 20000, String(four.floor));
    // Un regalo (allowed) cuesta pero no paga
    const gift = B.economics({ price: 39900, dollar: 2150, stores: [{ paying: false, aiUsd: 1 }] });
    assert.strictEqual(gift.income, 0);
  });

  await t("costo de la IA por respuesta", () => {
    assert.strictEqual(B.aiUsd({ input_tokens: 1e6, output_tokens: 1e6 }), 0.6);
  });

  await t("quién puede contratarlo: plan con agenda, sin prueba, al día", () => {
    assert.strictEqual(B.cannotBuy(paidAcc, NOW), "");
    assert.match(B.cannotBuy({ ...paidAcc, plan: "agenda" }, NOW), /Agenda Pro/);
    assert.match(B.cannotBuy({ ...paidAcc, trialEndsAt: ts(NOW + DAY) }, NOW), /prueba/);
    assert.match(B.cannotBuy({ ...paidAcc, trialNoCard: true }, NOW), /prueba/);
    assert.match(B.cannotBuy({ ...paidAcc, paidUntil: ts(NOW - 10 * DAY) }, NOW), /al día/);
    assert.strictEqual(B.cannotBuy({ plan: "full", freeAccess: true }, NOW), "");
  });

  await t("contratar: arma el link con el precio de la config y lo reusa si toca dos veces", async () => {
    const db = world();
    await db.collection("ventra_config").doc("whatsappBot").set({ price: 45000 });
    const mp = fakeMp();
    const a = await B.checkout(db, mp, { uid: "u1", storeId: S, businessName: "Los Santos", acc: paidAcc, now: NOW });
    const b = await B.checkout(db, mp, { uid: "u1", storeId: S, acc: paidAcc, now: NOW + 60000 });
    assert.strictEqual(a.initPoint, b.initPoint);
    assert.strictEqual(mp.plans.length, 1);
    assert.deepStrictEqual([mp.plans[0].amount, mp.plans[0].trialDays], [45000, 0]);
    assert.match(mp.plans[0].reason, /Bot de WhatsApp · Ventra · Los Santos/);
    assert.deepStrictEqual(db.data.ventra_bot_plans.plan1, { uid: "u1", storeId: S, amount: 45000, at: NOW });
    await assert.rejects(B.checkout(db, mp, { uid: "u1", storeId: S, acc: { ...paidAcc, plan: "agenda" }, now: NOW }), /Agenda Pro/);
  });

  await t("de punta a punta: alta → cobro → contesta; el mismo cobro dos veces suma un solo mes", async () => {
    const db = world();
    await B.checkout(db, fakeMp(), { uid: "u1", storeId: S, acc: paidAcc, now: NOW });
    assert.strictEqual(B.botAllowed(db.data.ventra_bot_stores[S], NOW), false);
    assert.strictEqual(await B.applySub(db, sub("pre1", "authorized")), S);
    const ap = { id: "ap1", transaction_amount: 39900, date_created: new Date(NOW).toISOString() };
    assert.strictEqual(await B.creditPayment(db, ap, sub("pre1", "authorized")), true);
    assert.strictEqual(await B.creditPayment(db, ap, sub("pre1", "authorized")), false);
    const cfg = db.data.ventra_bot_stores[S];
    assert.strictEqual(B.botAllowed(cfg, NOW), true);
    const until = cfg.billing.paidUntil;
    assert.ok(until > NOW + 27 * DAY && until < NOW + 32 * DAY);
    assert.strictEqual(B.botAllowed(cfg, until + 2 * DAY), true, "gracia");
    assert.strictEqual(B.botAllowed(cfg, until + 4 * DAY), false);
    const v = B.view(cfg, 39900, NOW);
    assert.deepStrictEqual([v.paid, v.renews, v.pendingUrl], [true, true, null]);
  });

  await t("una suscripción que no es del bot no se toca", async () => {
    const db = world();
    assert.strictEqual(await B.applySub(db, { id: "x", status: "authorized", preapproval_plan_id: "otro" }), null);
    assert.strictEqual(await B.creditPayment(db, { id: "a" }, { id: "x", preapproval_plan_id: "otro" }), null);
  });

  await t("segunda suscripción autorizada del mismo comercio: se da de baja sola", async () => {
    const db = world();
    await B.checkout(db, fakeMp(), { uid: "u1", storeId: S, acc: paidAcc, now: NOW });
    await B.applySub(db, sub("pre1", "authorized"));
    const cancelled = [];
    await B.applySub(db, sub("pre2", "authorized"), { cancel: async (id) => cancelled.push(id) });
    assert.deepStrictEqual(cancelled, ["pre2"]);
    assert.strictEqual(db.data.ventra_bot_stores[S].billing.preapprovalId, "pre1");
  });

  await t("vuelve a contratar con la tarjeta vieja rechazada: la suscripción anterior se da de baja", async () => {
    const db = world({ billing: { preapprovalId: "pre1", subStatus: "authorized", paidUntil: NOW - 10 * DAY } });
    await B.checkout(db, fakeMp(), { uid: "u1", storeId: S, acc: paidAcc, now: NOW });
    const cancelled = [];
    await B.applySub(db, sub("pre2", "authorized"), { cancel: async (id) => cancelled.push(id) });
    assert.deepStrictEqual(cancelled, ["pre1"]);
    assert.deepStrictEqual([db.data.ventra_bot_stores[S].billing.preapprovalId, db.data.ventra_bot_stores[S].billing.prevSubId], ["pre2", null]);
  });

  await t("habilitado a mano (allowed) contesta sin pagar", () => {
    assert.strictEqual(B.botAllowed({ allowed: true }, NOW), true);
    assert.strictEqual(B.botAllowed({}, NOW), false);
  });

  await t("pasada diaria: cobra lo no avisado, libera el número sin pagar y corta el bot si la cuenta dejó de pagar", async () => {
    const db = fakeDb({
      ventra_accounts: { u1: paidAcc, u2: { plan: "agenda_pro", status: "cancelled", paidUntil: ts(NOW - 30 * DAY) } },
      ventra_bot_stores: {
        due: { billing: { preapprovalId: "p1", subStatus: "authorized", uid: "u1", paidUntil: NOW + DAY } },
        unpaid: { phoneNumberId: "pn9", status: "connected", enabled: true, billing: { paidUntil: NOW - 10 * DAY, planAt: NOW - 40 * DAY } },
        gift: { allowed: true, phoneNumberId: "pn8", status: "connected" },
        lapsed: { billing: { preapprovalId: "p3", subStatus: "authorized", uid: "u2", paidUntil: NOW + 10 * DAY } },
      },
      ventra_bot_numbers: { pn9: { storeId: "unpaid" }, pn8: { storeId: "gift" } },
    });
    const calls = [];
    const out = await B.daily(db, {
      creditApproved: async (id) => calls.push("credit " + id), releaseNumber: async (id) => calls.push("release " + id), cancelSub: async (id) => calls.push("cancel " + id),
    }, NOW);
    assert.deepStrictEqual(calls.sort(), ["cancel p3", "credit p1", "release pn9"]);
    assert.deepStrictEqual([out.released, out.cancelled], [["unpaid"], ["lapsed"]]);
    assert.strictEqual(db.data.ventra_bot_stores.unpaid.enabled, false);
    assert.strictEqual(db.data.ventra_bot_numbers.pn9, undefined);
    assert.ok(db.data.ventra_bot_numbers.pn8, "el regalado no se toca");
  });

  await t("costo de la IA del mes por comercio", async () => {
    const db = world();
    await B.addAiCost(db, null, S, { input_tokens: 20000, output_tokens: 400 }, NOW);
    await B.addAiCost(db, null, S, { input_tokens: 20000, output_tokens: 400 }, NOW);
    assert.ok(Math.abs(db.data.ventra_bot_stores[S].costUsd - 0.0044) < 1e-9);
    assert.strictEqual(db.data.ventra_bot_stores[S].costMonth, "2026-12");
  });

  await t("precio: solo valores razonables", async () => {
    const db = world();
    await assert.rejects(B.setPrice(db, 10), /inválido/);
    assert.strictEqual(await B.setPrice(db, "42900"), 42900);
    assert.strictEqual(await B.priceOf(db), 42900);
  });

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})();
