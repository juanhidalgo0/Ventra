// Prueba sin tarjeta (functions/trial-no-card.js + subscription-rules.js).
//   node firebase/test/trial-no-card.test.cjs
const assert = require("assert");
const { startNoCardTrial } = require("../functions/trial-no-card");
const sr = require("../functions/subscription-rules");
const { ts, fakeAdmin, fakeDb } = require("./fake-firestore.cjs");
const D = 864e5, NOW = Date.UTC(2026, 11, 10, 15);
let ok = 0, bad = 0;
const t = async (n, f) => { try { await f(); ok++; console.log("ok    " + n); } catch (e) { bad++; console.log("FALLA " + n + "\n      " + e.stack.split("\n").slice(0, 3).join("\n      ")); } };
const go = (db, extra = {}) => startNoCardTrial({ db, admin: fakeAdmin, now: NOW, ...extra }, { uid: "u1", email: "a@b.com", plan: "full", planName: "Ventra Full" });
(async () => {
  await t("cuenta nueva: empieza 7 días sin tarjeta, sin gracia", async () => {
    const db = fakeDb(); const r = await go(db);
    assert.strictEqual(r.action, "start"); const a = db.data.ventra_accounts.u1;
    assert.strictEqual(a.trialNoCard, true); assert.strictEqual(a.paidUntil.toMillis(), NOW + 7 * D);
    assert.strictEqual(sr.graceDaysFor(a), 0); assert.ok(db.data.ventra_trials[sr.trialKey("a@b.com")]);
  });
  await t("segundo toque: la abre, no la reinicia", async () => {
    const db = fakeDb(); await go(db); assert.strictEqual((await go(db)).action, "open");
  });
  await t("correo que ya usó la prueba: a pagar", async () => {
    const db = fakeDb({ ventra_trials: { [sr.trialKey("a@b.com")]: { uid: "x" } } }); assert.strictEqual((await go(db)).action, "pay");
  });
  await t("prueba terminada: a pagar; quedan días para MP mientras dura", async () => {
    const a = { trialNoCard: true, trialUsed: true, trialEndsAt: ts(NOW + 2.5 * D), paidUntil: ts(NOW + 2.5 * D) };
    assert.strictEqual(sr.noCardTrialDaysLeft(a, NOW), 3);
    assert.strictEqual(sr.noCardTrialAction({ ...a, paidUntil: ts(NOW - D), trialEndsAt: ts(NOW - D) }, true, NOW), "pay");
    assert.strictEqual(sr.noCardTrialDaysLeft({ ...a, trialEndsAt: ts(NOW - D) }, NOW), 0);
  });
  await t("invitado: 30 días", async () => {
    const db = fakeDb(); const r = await go(db, { attachReferral: async () => ({ referredBy: "r", referredCode: "ABCD" }) });
    assert.strictEqual(r.days, 30); assert.strictEqual(db.data.ventra_accounts.u1.referredBy, "r");
  });
  await t("cobro tardío tras la prueba sin tarjeta: el mes arranca el día del pago", () => {
    const end = NOW - 3 * D, a = { trialNoCardAt: ts(NOW - 10 * D), trialEndsAt: ts(end), paidUntil: ts(end) };
    assert.strictEqual(sr.paymentGraceDaysFor(a), 0);
    assert.strictEqual(sr.nextPaidUntil(new Date(end), new Date(NOW), 1, 0).toISOString(), sr.addMonths(new Date(NOW), 1).toISOString());
    assert.strictEqual(sr.paymentGraceDaysFor({ ...a, trialCardAt: ts(NOW) }), sr.GRACE_DAYS);
  });
  const ae = require("../functions/account-emails");
  const acc = (x = {}) => ({ email: "a@b.com", name: "Ana", plan: "full", planName: "Ventra Full", status: "trial", trialNoCard: true, trialNoCardAt: ts(NOW - 5 * D), trialEndsAt: ts(NOW + 2 * D), paidUntil: ts(NOW + 2 * D), ...x });
  await t("mails: bienvenida sin tarjeta no promete cobro ni instalar la PC", () => {
    const m = ae.trialStartEmail(acc({ trialEndsAt: ts(NOW + 7 * D), paidUntil: ts(NOW + 7 * D) }), 24900);
    assert.ok(m.subject.startsWith("Ya estás adentro") && m.html.includes("sin tarjeta") && !m.html.includes("Mercado Pago te cobra") && !m.html.includes("Instalá la caja"), m.subject);
  });
  await t("pasada diaria: pide la tarjeta con 3 días o menos y avisa al terminar; nada de aviso de cobro", () => {
    assert.deepStrictEqual(ae.dailySteps(acc(), {}, NOW).map((x) => x.step), ["pedido_tarjeta"]);
    assert.deepStrictEqual(ae.dailySteps(acc({ paidUntil: ts(NOW + 5 * D) }), {}, NOW).map((x) => x.step), []);
    assert.deepStrictEqual(ae.dailySteps(acc({ paidUntil: ts(NOW - D) }), {}, NOW).map((x) => x.step), ["fin_prueba"]);
    const m = ae.trialCardAskEmail(acc(), 24900, NOW);
    assert.ok(m.subject.includes("2 días") && m.html.includes("tarjeta=1") && m.html.includes("no se cobra nada hasta"), m.subject);
  });
  await t("dejó la tarjeta: mail con la fecha del primer cobro, una vez", async () => {
    const box = []; box.send = async (_k, m) => { box.push(m); return { id: "x" }; };
    const db = fakeDb(); const deps = { apiKey: "re_x", admin: fakeAdmin, now: NOW, plans: { full: { amount: 24900 } }, send: box.send, exclude: [] };
    const after = { ...acc(), trialNoCard: undefined, trialCardAt: ts(NOW) }; delete after.trialNoCard;
    assert.strictEqual(await ae.onAccountUpdate(db, deps, { uid: "u1", before: acc(), after }), "sent");
    assert.strictEqual(await ae.onAccountUpdate(db, deps, { uid: "u1", before: acc(), after }), "skip");
    assert.ok(box[0].subject.startsWith("Listo: seguís"), box[0].subject);
  });
  // ─── Borrado a los 60 días (trial-purge.js) ───
  const purge = require("../functions/trial-purge");
  const ended = (daysAgo, extra = {}) => ({ email: "a@b.com", plan: "full", planName: "Ventra Full", name: "Ana", trialNoCard: true, trialUsed: true,
    trialNoCardAt: ts(NOW - (daysAgo + 7) * D), trialEndsAt: ts(NOW - daysAgo * D), paidUntil: ts(NOW - daysAgo * D), signupRubro: "KIOSCO", mpPreapprovalId: "pp1", ...extra });
  await t("borrado: solo pruebas sin tarjeta, sin pagar, con 60 días cumplidos", async () => {
    assert.strictEqual(sr.noCardPurgeDue(ended(60), NOW), true);
    assert.strictEqual(sr.noCardPurgeDue(ended(59), NOW), false);
    assert.strictEqual(sr.noCardPurgeDue({ ...ended(90), trialNoCard: false }, NOW), false, "dejó la tarjeta");
    assert.strictEqual(sr.noCardPurgeDue(ended(90, { trialCardAt: ts(NOW - 95 * D) }), NOW), false);
    assert.strictEqual(sr.noCardPurgeDue(ended(90, { paidUntil: ts(NOW - 80 * D) }), NOW), false, "le extendieron la fecha a mano");
    assert.strictEqual(sr.noCardPurgeDue(ended(90, { status: "active" }), NOW), false);
    assert.strictEqual(sr.noCardPurgeDue(ended(90, { groupId: "g1" }), NOW), false);
    assert.strictEqual(sr.noCardPurgeDue(ended(90, { status: "purged" }), NOW), false);
    assert.strictEqual(purge.dueAccounts([{ id: "u1", data: ended(70) }, { id: "u2", data: ended(70, { email: "Admin@x.com" }) }], NOW, ["admin@x.com"]).length, 1);
  });
  const purgeDb = (account, extra = {}) => {
    const db = fakeDb({
      ventra_accounts: { u1: account, otro: { email: "o@b.com", status: "active" } },
      ventra_stores: { s1: { ownerUid: "u1", name: "Kiosco Ana" }, s2: { ownerUid: "otro" } },
      "ventra_stores/s1/products": { p1: { name: "Coca" } },
      ventra_devices: { d1: { uid: "u1", kind: "cloud" }, d2: { uid: "otro" } },
      ventra_staff_access: { u1: { code: "ABC123" } }, ventra_store_codes: { ABC123: { uid: "u1" } },
      ventra_push: { u1: { tokens: [] } }, logos: { u1: { x: 1 } },
      ventra_trials: { [sr.trialKey("a@b.com")]: { uid: "u1" } },
      ...extra,
    });
    // Firestore de verdad: set sin merge en la transacción reemplaza el documento; recursiveDelete borra subcolecciones
    const tx0 = db.runTransaction;
    db.runTransaction = (fn) => tx0((tx) => fn({ ...tx, set: (r, v) => { db.data[r._n][r.id] = {}; return tx.set(r, v); } }));
    db.recursiveDelete = async (r) => { delete db.data[r._n][r.id]; for (const k of Object.keys(db.data)) if (k.startsWith(`${r._n}/${r.id}/`)) delete db.data[k]; };
    return db;
  };
  const files = [], sqls = [];
  const bucket = { deleteFiles: async ({ prefix }) => { files.push(prefix); } };
  const sql = { query: async (text, params) => { sqls.push([text, params[0]]); return []; } };
  await t("borrado: se lleva tiendas, equipos, códigos, fotos y ventas; deja la lápida", async () => {
    const db = purgeDb(ended(61)); files.length = 0; sqls.length = 0;
    const r = await purge.run({ db, admin: fakeAdmin, bucket, sql }, { nowMs: NOW });
    assert.deepStrictEqual(r.purged.map((p) => p.uid), ["u1"]);
    const a = db.data.ventra_accounts.u1;
    assert.strictEqual(a.status, "purged"); assert.strictEqual(a.email, "a@b.com"); assert.strictEqual(a.trialUsed, true);
    assert.ok(!a.paidUntil && !a.trialNoCard && !a.mpPreapprovalId, JSON.stringify(Object.keys(a)));
    assert.ok(!db.data.ventra_stores.s1 && db.data.ventra_stores.s2, "solo su tienda");
    assert.ok(!db.data["ventra_stores/s1/products"], "con lo de adentro");
    assert.ok(!db.data.ventra_devices.d1 && db.data.ventra_devices.d2, "solo sus equipos");
    assert.ok(!db.data.ventra_store_codes.ABC123 && !db.data.ventra_staff_access.u1 && !db.data.ventra_push.u1 && !db.data.logos.u1);
    assert.ok(db.data.ventra_trials[sr.trialKey("a@b.com")], "sigue anotado que usó la prueba");
    assert.ok(db.data.ventra_accounts.otro.status === "active");
    for (const pfx of ["ventra_stores/s1/", "ventra_private/s1/", "tenants/u1/", "sync-archive/u1/"]) assert.ok(files.includes(pfx), pfx);
    assert.deepStrictEqual(sqls.map((q) => q[1]), ["u1", "u1", "u1", "u1"]);
    assert.ok(sqls.every((q) => /^DELETE FROM sync_\w+ WHERE tenant_id = \$1$/.test(q[0])));
    // De vuelta en /empezar: ya usó la prueba, tiene que pagar
    assert.strictEqual(sr.noCardTrialAction(a, true, NOW), "pay");
  });
  await t("borrado: con un pago acreditado o 59 días no se toca nada", async () => {
    const db = purgeDb(ended(70), { "ventra_accounts/u1/payments": { ap1: { amount: 24900 } } });
    const r = await purge.run({ db, admin: fakeAdmin, bucket, sql }, { nowMs: NOW });
    assert.strictEqual(r.purged.length, 0); assert.ok(db.data.ventra_stores.s1 && db.data.ventra_accounts.u1.trialNoCard);
    const db2 = purgeDb(ended(59));
    assert.strictEqual((await purge.run({ db: db2, admin: fakeAdmin, bucket, sql }, { nowMs: NOW })).due, 0);
  });
  await t("aviso por mail una semana antes del borrado, una vez", async () => {
    const steps = (days) => ae.dailySteps(ended(days), {}, NOW).map((x) => x.step);
    assert.deepStrictEqual(steps(53), ["aviso_borrado"]); assert.deepStrictEqual(steps(52), []); assert.deepStrictEqual(steps(60), []);
    const m = ae.purgeWarningEmail(ended(53), 24900, NOW + 7 * D);
    assert.ok(m.subject.includes("se borran") && m.html.includes("tarjeta=1"), m.subject);
  });
  console.log(`\n${ok} ok, ${bad} con falla`); process.exit(bad ? 1 : 0);
})();
