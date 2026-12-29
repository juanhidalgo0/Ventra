// node firebase/test/month-payment.test.cjs
const assert = require("assert");
const mp = require("../functions/month-payment");
const rules = require("../functions/subscription-rules");

const NOW = Date.parse("2026-12-20T15:00:00Z");
const DAY = 86400000;
const ts = (ms) => ({ toMillis: () => ms });

// Referencia del pago
assert.strictEqual(mp.uidOfRef(mp.refFor("WCWreBTd7fMgzw8Hufa5baKswX33", NOW)), "WCWreBTd7fMgzw8Hufa5baKswX33");
assert.strictEqual(mp.uidOfRef("wapack|u|50|1"), null);
assert.strictEqual(mp.uidOfRef("vmonth:../x:1"), null);
assert.strictEqual(mp.approvedMonthUid({ status: "approved", external_reference: "vmonth:abcdef12:5" }), "abcdef12");
assert.strictEqual(mp.approvedMonthUid({ status: "pending", external_reference: "vmonth:abcdef12:5" }), null);

// Quién puede pagar el mes aparte
const issue = { id: "7035179980", detail: "cc_rejected_high_risk", at: ts(NOW - DAY) };
assert.deepStrictEqual(mp.eligibility({ paidUntil: ts(NOW - 2 * DAY) }, NOW), { ok: true, reason: "expired" });               // en gracia
assert.deepStrictEqual(mp.eligibility({ paidUntil: ts(NOW - 20 * DAY) }, NOW), { ok: true, reason: "expired" });              // solo lectura
assert.deepStrictEqual(mp.eligibility({ paidUntil: ts(NOW + 5 * DAY), lastPaymentIssue: issue }, NOW), { ok: true, reason: "issue" });
assert.strictEqual(mp.eligibility({ paidUntil: ts(NOW + 5 * DAY) }, NOW).ok, false);                                          // al día
assert.strictEqual(mp.eligibility({ paidUntil: ts(NOW - DAY), coveredBy: "x" }, NOW).reason, "covered");                      // lo paga el grupo
assert.strictEqual(mp.eligibility({ paidUntil: ts(NOW - DAY), trialNoCard: true }, NOW).reason, "no_card_trial");
assert.strictEqual(mp.eligibility({ paidUntil: ts(NOW - DAY), freeAccess: true }, NOW).ok, false);
assert.strictEqual(mp.eligibility({}, NOW).reason, "never_paid");
assert.strictEqual(mp.recentIssue({ lastPaymentIssue: { at: ts(NOW - 30 * DAY) } }, NOW), false);

// Cobros que quedan cubiertos (no se cobran dos veces)
assert.deepStrictEqual(mp.chargesToCover([{ id: "1", at: ts(NOW - DAY) }, { id: "2", at: ts(NOW - 40 * DAY) }, { id: "3" }, { id: "paused-s1-2026-12-19", at: ts(NOW - DAY) }], NOW), ["1"]);

// Reactivar el débito pausado: solo con el mes pago
const pausedAcc = { status: "paused", mpPreapprovalId: "p", paidUntil: ts(NOW + 20 * DAY) };
assert.strictEqual(mp.canResume(pausedAcc, NOW), true);
assert.strictEqual(mp.canResume({ ...pausedAcc, paidUntil: ts(NOW - DAY) }, NOW), false);
assert.strictEqual(mp.canResume({ ...pausedAcc, status: "active" }, NOW), false);
assert.strictEqual(mp.canResume({ ...pausedAcc, coveredBy: "x" }, NOW), false);

// Preferencia
const body = mp.preferenceBody({ uid: "abcdef12", email: "a@gmail.com", amount: 45000, planName: "Ventra Full · 2 comercios", notificationUrl: "https://hook", nowMs: NOW });
assert.strictEqual(body.items[0].unit_price, 45000);
assert.strictEqual(body.external_reference, `vmonth:abcdef12:${NOW}`);
assert.strictEqual(body.notification_url, "https://hook");
assert.ok(body.back_urls.success.includes("mes=ok"));
assert.strictEqual(body.payment_methods.installments, 1);

// Sin gracia si se dio de baja antes del primer cobro (giaguolle23)
const end = ts(NOW - 6 * DAY);
assert.strictEqual(rules.graceDaysFor({ status: "cancelled", paidUntil: end, trialEndsAt: end }), 0);
assert.strictEqual(rules.paymentGraceDaysFor({ status: "cancelled", paidUntil: end, trialEndsAt: end }), 0);
assert.strictEqual(rules.graceDaysFor({ status: "cancelled", paidUntil: ts(NOW + 9 * DAY), trialEndsAt: end }), 7); // ya pagó meses
assert.strictEqual(rules.graceDaysFor({ status: "active", paidUntil: end, trialEndsAt: end }), 7);                  // cobro rechazado: gracia
assert.strictEqual(rules.graceDaysFor({ status: "cancelled", paidUntil: end }), 7);                                 // cliente viejo sin prueba
// Motivo para el admin (casos reales del 20/12)
assert.strictEqual(mp.overdueReason({ status: "active", mpPreapprovalId: "p", paidUntil: ts(NOW - DAY), lastPaymentIssue: issue }, NOW).key, "card_risk");      // sslaggiard
assert.strictEqual(mp.overdueReason({ status: "cancelled", paidUntil: end, trialEndsAt: end }, NOW).key, "cancelled_trial");                               // giaguolle23
assert.strictEqual(mp.overdueReason({ status: "manual", paidUntil: ts(NOW - 4 * DAY) }, NOW).key, "manual");                                              // rolandoq295
assert.strictEqual(mp.overdueReason({ status: "paused", mpPreapprovalId: "p", paidUntil: ts(NOW - 4 * DAY) }, NOW).key, "paused");
assert.strictEqual(mp.overdueReason({ status: "active", mpPreapprovalId: "p", paidUntil: ts(NOW - DAY) }, NOW).key, "waiting");
assert.strictEqual(mp.overdueReason({ status: "active", mpPreapprovalId: "p", lastPaymentIssue: { detail: "cc_rejected_insufficient_amount", at: ts(NOW) } }, NOW).key, "card_funds");
console.log("month-payment: ok");
