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

// Rechazados recientes (para avisar aunque el aviso de MP no llegue): caso sslaggiard
assert.deepStrictEqual(sp.rejectedAuthorizedPayments([
  { id: 7035179980, status: "scheduled", payment: { status: "rejected", status_detail: "cc_rejected_high_risk" }, debit_date: new Date(NOW - DAY).toISOString(), transaction_amount: 45000 },
  { id: 8, payment: { status: "rejected" }, debit_date: new Date(NOW - 40 * DAY).toISOString() }, // viejo
  { id: 9, payment: { status: "approved" }, debit_date: new Date(NOW - DAY).toISOString() },
], NOW), [{ id: "7035179980", detail: "cc_rejected_high_risk", amount: 45000 }]);
assert.deepStrictEqual(sp.rejectedAuthorizedPayments(null, NOW), []);

// Cuentas a revisar: con suscripción y vencimiento cerca o reciente
const ts = (ms) => ({ toMillis: () => ms });
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", paidUntil: ts(NOW - 9 * DAY) }, NOW), true);   // vencida
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", paidUntil: ts(NOW + 2 * DAY) }, NOW), true);   // por vencer
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", paidUntil: ts(NOW + 20 * DAY) }, NOW), false); // al día
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", paidUntil: ts(NOW - 60 * DAY) }, NOW), false); // abandonada
assert.strictEqual(sp.needsReconcile({ paidUntil: ts(NOW) }, NOW), false);                                  // sin suscripción
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p", status: "active" }, NOW), true);               // suscripta y sin cobro acreditado
assert.strictEqual(sp.statusAfterCharge({ status: "paused", mpPreapprovalId: "p" }, { id: "p", status: "authorized" }), "active");
assert.strictEqual(sp.statusAfterCharge({ status: "cancelled", mpPreapprovalId: "p" }, { id: "p", status: "cancelled" }), "cancelled");
assert.strictEqual(sp.statusAfterCharge({ status: "cancelled", mpPreapprovalId: "p" }, { id: "vieja", status: "authorized" }), "cancelled");
assert.strictEqual(sp.needsReconcile({ mpPreapprovalId: "p" }, NOW), false);                                // nunca pagó

// Búsqueda en MP: acredita solo los aprobados recientes
(async () => {
  const credited = [];
  const fetchImpl = async (url) => {
    assert.ok(url.includes("preapproval_id=716141"));
    return { ok: true, json: async () => ({ results }) };
  };
  const rejected = [];
  const ids = await sp.creditApprovedForPreapproval("716141", "tok", async (id) => credited.push(id), { now: NOW, fetchImpl, onRejected: async (r) => rejected.push(r) });
  assert.deepStrictEqual(ids, ["1", "5"]);
  assert.deepStrictEqual(credited, ["1", "5"]);
  assert.deepStrictEqual(rejected.map((r) => r.id), ["2"]);
  // Sin onRejected sigue igual (no falla)
  await sp.creditApprovedForPreapproval("716141", "tok", async () => {}, { now: NOW, fetchImpl });
  await assert.rejects(sp.creditApprovedForPreapproval("x", "tok", async () => {}, { now: NOW, fetchImpl: async () => ({ ok: false, status: 401, text: async () => "" }) }), /401/);
  assert.deepStrictEqual([{ status: 404 }, new Error("MP authorized_payments 404"), { error: "not_found", message: "resource not found" }, new Error("MP authorized_payments 503"), { status: 500 }, null].map(sp.notFoundInMp), [true, true, true, false, false, false]);
  console.log("subscription-payments: ok");
})().catch((e) => { console.error(e); process.exit(1); });
