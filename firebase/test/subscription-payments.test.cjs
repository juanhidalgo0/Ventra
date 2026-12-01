// node firebase/test/subscription-payments.test.cjs
const assert = require("assert");
const sp = require("../functions/subscription-payments");

const NOW = Date.parse("2026-12-01T18:00:00Z");
const DAY = 86400000;

// Pago de suscripción: el id de la preapproval sale de metadata o de point_of_interaction
assert.strictEqual(sp.subscriptionIdOfPayment({ metadata: { preapproval_id: "abc" } }), "abc");
assert.strictEqual(sp.subscriptionIdOfPayment({ point_of_interaction: { type: "SUBSCRIPTIONS", transaction_data: { subscription_id: "xyz" } } }), "xyz");
assert.strictEqual(sp.subscriptionIdOfPayment({ metadata: {}, point_of_interaction: { type: "POINT" } }), null);
assert.strictEqual(sp.subscriptionIdOfPayment(null), null);

// Solo cobros aprobados y recientes
const results = [
  { id: 1, payment: { status: "approved" }, debit_date: new Date(NOW - 9 * DAY).toISOString() },   // Doña Juana: 9 días
  { id: 2, payment: { status: "rejected" }, debit_date: new Date(NOW - 1 * DAY).toISOString() },
  { id: 3, status: "scheduled", date_created: new Date(NOW - 1 * DAY).toISOString() },              // sin pago todavía
  { id: 4, payment: { status: "approved" }, debit_date: new Date(NOW - 40 * DAY).toISOString() },  // viejo
  { id: 5, payment: { status: "approved" }, date_created: new Date(NOW - 2 * DAY).toISOString() },
];
assert.deepStrictEqual(sp.creditableAuthorizedPayments(results, NOW), ["1", "5"]);
assert.deepStrictEqual(sp.creditableAuthorizedPayments(undefined, NOW), []);

// Cuentas a revisar: con suscripción y vencimiento cerca o reciente
const ts = (ms) => ({ toMillis: () => ms });
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", paidUntil: ts(NOW - 9 * DAY) }, NOW), true);   // vencida
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", paidUntil: ts(NOW + 2 * DAY) }, NOW), true);   // por vencer
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", paidUntil: ts(NOW + 20 * DAY) }, NOW), false); // al día
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", paidUntil: ts(NOW - 60 * DAY) }, NOW), false); // abandonada
assert.strictEqual(sp.needsReconcile({ paidUntil: ts(NOW) }, NOW), false);                                  // sin suscripción
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p" }, NOW), false);                                // nunca pagó

// Búsqueda en MP: acredita solo los aprobados recientes
(async () => {
  const credited = [];
  const fetchImpl = async (url) => {
    assert.ok(url.includes("preapproval_id=716141"));
    return { ok: true, json: async () => ({ results }) };
  };
  const ids = await sp.creditApprovedForPreapproval("716141", "tok", async (id) => credited.push(id), { now: NOW, fetchImpl });
  assert.deepStrictEqual(ids, ["1", "5"]);
  assert.deepStrictEqual(credited, ["1", "5"]);
  await assert.rejects(sp.creditApprovedForPreapproval("x", "tok", async () => {}, { now: NOW, fetchImpl: async () => ({ ok: false, status: 401, text: async () => "" }) }), /401/);
  console.log("subscription-payments: ok");
})().catch((e) => { console.error(e); process.exit(1); });
