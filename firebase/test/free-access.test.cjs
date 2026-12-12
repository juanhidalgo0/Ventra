// Acceso gratis permanente (functions/free-access.js) y cómo lo trata el resumen del admin.
//   node firebase/test/free-access.test.cjs
const assert = require("assert");
const fa = require("../functions/free-access");
const ins = require("../functions/admin-insights");

let ok = 0, bad = 0;
const t = (name, fn) => {
  try { fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 3).join("\n      ")}`); }
};
// Timestamp de mentira (como admin.firestore.Timestamp)
const ts = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms) });
const T = { fromDate: (d) => ts(d.getTime()) };
const DEL = { del: true };
const tsToIso = (x) => (x && x.toMillis ? new Date(x.toMillis()).toISOString() : null);
const NOW = new Date("2026-12-12T15:00:00Z");

t("isFree: solo con freeAccess.since", () => {
  assert.strictEqual(fa.isFree({ freeAccess: { since: ts(1) } }), true);
  assert.strictEqual(fa.isFree({ freeAccess: {} }), false);
  assert.strictEqual(fa.isFree({}), false);
  assert.strictEqual(fa.isFree(null), false);
});

t("marcar: vence en 2099 y guarda el vencimiento de antes", () => {
  const before = ts(Date.parse("2026-10-23T03:00:00Z"));
  const f = fa.markFields({ current: before, by: "juan@x", note: "Paulos", now: NOW, T });
  assert.strictEqual(f.paidUntil.toMillis(), fa.FREE_UNTIL.getTime());
  assert.strictEqual(f.freeAccess.prevPaidUntil, before);
  assert.strictEqual(f.freeAccess.by, "juan@x");
  assert.strictEqual(f.freeAccess.note, "Paulos");
  assert.strictEqual(f.freeAccess.since.toMillis(), NOW.getTime());
});

t("marcar sin vencimiento previo: prevPaidUntil null", () => {
  assert.strictEqual(fa.markFields({ current: null, now: NOW, T }).freeAccess.prevPaidUntil, null);
});

t("volver a marcar una ya gratis no pierde el vencimiento original", () => {
  const orig = ts(Date.parse("2026-12-23T03:00:00Z"));
  const again = fa.markFields({ current: ts(fa.FREE_UNTIL.getTime()), now: NOW, T, prev: orig });
  assert.strictEqual(again.freeAccess.prevPaidUntil, orig);
  // Aunque no se pase prev, 2099 no se guarda como "el de antes"
  assert.strictEqual(fa.markFields({ current: ts(fa.FREE_UNTIL.getTime()), now: NOW, T }).freeAccess.prevPaidUntil, null);
});

t("nota larga se corta a 200", () => {
  assert.strictEqual(fa.markFields({ current: null, note: "x".repeat(500), now: NOW, T }).freeAccess.note.length, 200);
});

t("desmarcar: vuelve al vencimiento de antes, o lo borra", () => {
  const orig = ts(Date.parse("2026-12-23T03:00:00Z"));
  assert.deepStrictEqual(fa.unmarkFields({ freeAccess: { since: ts(1), prevPaidUntil: orig } }, DEL), { freeAccess: DEL, paidUntil: orig });
  assert.deepStrictEqual(fa.unmarkFields({ freeAccess: { since: ts(1), prevPaidUntil: null } }, DEL), { freeAccess: DEL, paidUntil: DEL });
});

t("view: lo que ve el admin", () => {
  assert.strictEqual(fa.view({}, tsToIso), null);
  const v = fa.view({ freeAccess: { since: ts(NOW.getTime()), by: "juan@x", note: "mi cuenta", prevPaidUntil: null } }, tsToIso);
  assert.deepStrictEqual(v, { since: NOW.toISOString(), by: "juan@x", note: "mi cuenta", prevPaidUntil: null });
});

t("resumen del lunes: una gratis en riesgo no aparece", () => {
  const rows = [
    { a: { email: "paga@x", state: "ACTIVE" }, h: { level: "risk", score: 20, reasons: [{ text: "no vende" }] } },
    { a: { email: "gratis@x", state: "ACTIVE", free: true }, h: { level: "risk", score: 10, reasons: [{ text: "no vende" }] } },
  ];
  const w = ins.weekly({ rows, now: NOW.getTime() });
  assert.strictEqual(w.riskCount, 1);
  assert.strictEqual(w.risk[0].email, "paga@x");
});

console.log(`\n${ok} ok, ${bad} con falla`);
process.exit(bad ? 1 : 0);
