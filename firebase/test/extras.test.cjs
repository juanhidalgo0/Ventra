// Funciones premium (functions/extras.js): base, Mercado Pago y Neon falsos. No sale nada a la red.
//   node firebase/test/extras.test.cjs
const assert = require("assert");
const path = require("path");
const { fakeAdmin, fakeDb, ts } = require("./fake-firestore.cjs");

const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
const X = require("../functions/extras");

const DAY = 86400000;
const LAUNCH = X.EXTRAS.voidControl.launch;
const K = "voidControl";
let ok = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 5).join("\n      ")}`); }
};
const old = { plan: "full", status: "active", createdAt: ts(LAUNCH - 90 * DAY), paidUntil: ts(LAUNCH + 20 * DAY) };
const fakeMp = () => { const plans = []; return { plans, planBody: (o) => ({ ...o, external_reference: o.uid }), createPlan: async (body) => { plans.push(body); return { id: "plan" + plans.length, initPoint: "https://mp/" + plans.length }; } }; };
const sub = (id, status, planId = "plan1", extra = {}) => ({ id, status, preapproval_plan_id: planId, auto_recurring: { transaction_amount: 9900 }, ...extra });

/** Neon falso: guarda store_settings por comercio */
function fakeSql(tenants = ["u1"]) {
  const rows = {};
  const sql = {
    rows,
    query: async (text, p) => {
      if (/FROM sync_tenants/.test(text)) return tenants.includes(p[0]) ? [{ "?column?": 1 }] : [];
      if (/^SELECT id, data->>'value'/.test(text.trim())) return Object.entries(rows[p[0]] || {}).filter(([id]) => p[1].includes(id)).map(([id, v]) => ({ id, value: v }));
      if (/INSERT INTO sync_rows/.test(text)) { (rows[p[0]] = rows[p[0]] || {})[p[1]] = JSON.parse(p[2]).value; return []; }
      throw new Error("consulta inesperada: " + text);
    },
  };
  return sql;
}

(async () => {
  await t("cuentas de antes: 7 días de prueba desde que sale; después se apaga", () => {
    assert.deepStrictEqual(X.state(old, K, LAUNCH + DAY), { on: true, why: "trial", until: LAUNCH + 7 * DAY });
    assert.strictEqual(X.state(old, K, LAUNCH + 7 * DAY + 1).why, "expired");
    assert.strictEqual(X.state(old, K, LAUNCH + 7 * DAY + 1).on, false);
  });

  await t("cuenta nueva: 7 días desde el alta", () => {
    const fresh = { ...old, createdAt: ts(LAUNCH + 30 * DAY) };
    assert.strictEqual(X.state(fresh, K, LAUNCH + 36 * DAY).why, "trial");
    assert.strictEqual(X.state(fresh, K, LAUNCH + 38 * DAY).why, "expired");
  });

  await t("apagado a mano gana a la prueba; regalado gana a todo", () => {
    assert.strictEqual(X.state({ ...old, extras: { voidControl: { manual: "off" } } }, K, LAUNCH).on, false);
    assert.strictEqual(X.state({ ...old, extras: { voidControl: { manual: "on" } } }, K, LAUNCH + 99 * DAY).why, "gift");
  });

  await t("pago: prendido hasta el fin del mes más 3 días de gracia", () => {
    const paid = { ...old, extras: { voidControl: { billing: { paidUntil: LAUNCH + 40 * DAY } } } };
    assert.strictEqual(X.state(paid, K, LAUNCH + 42 * DAY).why, "paid");
    assert.strictEqual(X.state(paid, K, LAUNCH + 44 * DAY).on, false);
  });

  await t("quién puede sumarlo: planes con caja (o cuentas gratis)", () => {
    assert.strictEqual(X.cannotBuy(old, K), "");
    assert.match(X.cannotBuy({ ...old, plan: "agenda" }, K), /Full/);
    assert.strictEqual(X.cannotBuy({ plan: "agenda", freeAccess: { since: 1 } }, K), "");
  });

  await t("sumarlo en la prueba: el primer cobro espera a que termine, link reusado y aparte de la cuenta", async () => {
    const db = fakeDb({ ventra_accounts: { u1: old } });
    const mp = fakeMp();
    const r1 = await X.checkout(db, mp, { uid: "u1", key: K, acc: old, now: LAUNCH + 2 * DAY });
    assert.strictEqual(r1.price, 9900);
    assert.strictEqual(mp.plans[0].trialDays, 5);
    assert.strictEqual(mp.plans[0].external_reference, "extra|voidControl|u1");
    const acc = (await db.collection("ventra_accounts").doc("u1").get()).data();
    const r2 = await X.checkout(db, mp, { uid: "u1", key: K, acc, now: LAUNCH + 2 * DAY + 1000 });
    assert.strictEqual(r2.initPoint, r1.initPoint);
    assert.strictEqual(mp.plans.length, 1);
    assert.deepStrictEqual((await db.collection(X.PLANS).doc("plan1").get()).data().uid, "u1");
  });

  await t("MP autoriza: queda prendido hasta el primer cobro; el cobro suma un mes una sola vez", async () => {
    const db = fakeDb({ ventra_accounts: { u1: { ...old, extras: { voidControl: { manual: null, billing: { planId: "plan1" } } } } }, [X.PLANS]: { plan1: { uid: "u1", key: K, amount: 9900 } } });
    const first = new Date(Date.now() + 5 * DAY).toISOString();
    assert.deepStrictEqual(await X.applySub(db, sub("pre1", "authorized", "plan1", { auto_recurring: { transaction_amount: 9900, start_date: first } })), { uid: "u1", key: K });
    let acc = (await db.collection("ventra_accounts").doc("u1").get()).data();
    assert.strictEqual(acc.extras.voidControl.billing.subStatus, "authorized");
    assert.strictEqual(acc.extras.voidControl.billing.paidUntil, Date.parse(first));
    assert.strictEqual(acc.extras.voidControl.manual, null, "no pisa el resto del extra");
    const ap = { id: "ap1", transaction_amount: 9900, date_created: first };
    assert.strictEqual((await X.creditPayment(db, ap, sub("pre1", "authorized"))).credited, true);
    assert.strictEqual((await X.creditPayment(db, ap, sub("pre1", "authorized"))).credited, false);
    acc = (await db.collection("ventra_accounts").doc("u1").get()).data();
    assert.ok(acc.extras.voidControl.billing.paidUntil > Date.parse(first) + 25 * DAY);
  });

  await t("una suscripción que no es de un extra no se toca", async () => {
    const db = fakeDb({ ventra_accounts: { u1: old } });
    assert.strictEqual(await X.applySub(db, { id: "x", status: "authorized", preapproval_plan_id: "otro", external_reference: "u1" }), null);
    assert.strictEqual(await X.creditPayment(db, { id: "a" }, { id: "x", preapproval_plan_id: "otro" }), null);
  });

  await t("segunda suscripción autorizada del mismo extra: se da de baja sola", async () => {
    const db = fakeDb({ ventra_accounts: { u1: { ...old, extras: { voidControl: { billing: { preapprovalId: "pre1", subStatus: "authorized" } } } } }, [X.PLANS]: { plan2: { uid: "u1", key: K } } });
    const cancelled = [];
    await X.applySub(db, sub("pre2", "authorized", "plan2"), { cancel: async (id) => cancelled.push(id) });
    assert.deepStrictEqual(cancelled, ["pre2"]);
  });

  await t("ajuste en la nube: solo escribe lo que cambió y solo en comercios que sincronizan", async () => {
    const sql = fakeSql(["u1"]);
    const w1 = await X.syncAccount(sql, "u1", old, LAUNCH + DAY);
    assert.deepStrictEqual(w1.sort(), ["void_control", "void_control_info"]);
    assert.strictEqual(JSON.parse(sql.rows.u1.void_control), "1");
    assert.strictEqual(JSON.parse(JSON.parse(sql.rows.u1.void_control_info)).why, "trial");
    assert.deepStrictEqual(await X.syncAccount(sql, "u1", old, LAUNCH + 2 * DAY), []);
    assert.deepStrictEqual(await X.syncAccount(sql, "u1", old, LAUNCH + 8 * DAY), ["void_control", "void_control_info"]);
    assert.strictEqual(JSON.parse(sql.rows.u1.void_control), "0");
    assert.deepStrictEqual(await X.syncAccount(sql, "u9", old, LAUNCH), []);
  });

  await t("pasada de cada hora: da de baja el cobro si la cuenta dejó de pagar el plan", async () => {
    const now = LAUNCH + 60 * DAY;
    const db = fakeDb({ ventra_accounts: {
      u1: { ...old, paidUntil: ts(now - 20 * DAY), extras: { voidControl: { billing: { preapprovalId: "pre1", subStatus: "authorized", paidUntil: now + 10 * DAY } } } },
      u2: { ...old, paidUntil: ts(now + 10 * DAY) },
    } });
    const cancelled = [];
    const out = await X.hourly(db, { sql: fakeSql(["u1", "u2"]), cancelSub: async (id) => cancelled.push(id), creditApproved: async () => {} }, now);
    assert.deepStrictEqual(cancelled, ["pre1"]);
    assert.strictEqual(out.synced, 2);
  });

  // ── Ventra Conecta (18/12): prueba desde que el dueño la activa; WhatsApp aparte, sin prueba y solo con Conecta ──
  // Cuenta propia (las pruebas de arriba le dejan extras pegados a `old`)
  const fresh = () => ({ plan: "full", status: "active", createdAt: ts(LAUNCH - 90 * DAY), paidUntil: ts(LAUNCH + 400 * DAY) });
  await t("Conecta: sin activar no está prendida ni en prueba", () => {
    const now = Date.parse("2027-01-10T12:00:00-03:00");
    assert.deepStrictEqual(X.state(fresh(), "conecta", now), { on: false, why: "available", until: null });
  });
  await t("Conecta: la prueba de 7 días empieza al activarla, una sola vez", async () => {
    const now = Date.parse("2027-01-10T12:00:00-03:00");
    const db = fakeDb({ ventra_accounts: { u1: { ...fresh(), plan: "agenda" } } });
    const s = await X.startTrial(db, "u1", "conecta", now);
    assert.deepStrictEqual(s, { on: true, why: "trial", until: now + 7 * DAY });
    const again = await X.startTrial(db, "u1", "conecta", now + 3 * DAY);
    assert.strictEqual(again.until, now + 7 * DAY, "no se reinicia");
    const acc = (await db.collection("ventra_accounts").doc("u1").get()).data();
    assert.strictEqual(X.state(acc, "conecta", now + 8 * DAY).why, "expired");
  });
  await t("WhatsApp de Conecta: necesita Conecta, no tiene prueba", async () => {
    const now = Date.parse("2027-01-10T12:00:00-03:00");
    assert.strictEqual(X.state(fresh(), "conectaWhatsapp", now).why, "needs");
    assert.match(X.cannotBuy(fresh(), "conectaWhatsapp", now), /Primero sumá Ventra Conecta/);
    const withConecta = { ...fresh(), extras: { conecta: { manual: "on" } } };
    assert.strictEqual(X.state(withConecta, "conectaWhatsapp", now).why, "expired");
    assert.strictEqual(X.cannotBuy(withConecta, "conectaWhatsapp", now), "");
    await assert.rejects(X.startTrial(fakeDb({ ventra_accounts: { u1: withConecta } }), "u1", "conectaWhatsapp", now), /no tiene prueba/);
  });
  await t("Conecta: oculta hasta el lanzamiento (no se lista ni se cobra) y no toca la caja", async () => {
    assert.ok(!X.listed().includes("conecta") && !X.listed().includes("conectaWhatsapp") && X.listed().includes("voidControl"));
    await assert.rejects(X.checkout(fakeDb({}), fakeMp(), { uid: "u1", key: "conecta", acc: fresh() }), /todavía no está disponible/);
    assert.deepStrictEqual(X.settingValues(fresh(), "conecta"), {});
    assert.ok(X.cannotBuy({ plan: "agenda" }, "conecta") === "" && X.cannotBuy({ plan: "agenda" }, "voidControl") !== "", "Conecta va con cualquier plan; el control de anulaciones solo con la caja");
  });

  await t("vuelve a contratar con la tarjeta vieja rechazada: al autorizar la nueva se da de baja la anterior", async () => {
    const lapsed = { ...old, extras: { voidControl: { billing: { preapprovalId: "pre1", subStatus: "authorized", paidUntil: LAUNCH } } } };
    const db = fakeDb({ ventra_accounts: { u1: lapsed } });
    const now = LAUNCH + 20 * DAY;
    await X.checkout(db, fakeMp(), { uid: "u1", key: K, acc: lapsed, now });
    const bill = () => db.data.ventra_accounts.u1.extras.voidControl.billing;
    assert.strictEqual(bill().prevSubId, "pre1");
    const cancelled = [];
    const cancel = async (id) => cancelled.push(id);
    await X.applySub(db, sub("pre1", "authorized", "plan0", { external_reference: "extra|voidControl|u1" }), { cancel });
    assert.strictEqual(bill().preapprovalId, null, "un aviso de la vieja no la vuelve a poner");
    await X.applySub(db, sub("pre2", "authorized"), { cancel });
    assert.deepStrictEqual(cancelled, ["pre1"]);
    assert.deepStrictEqual([bill().preapprovalId, bill().prevSubId], ["pre2", null]);
  });

  await t("si no se pudo dar de baja la anterior, lo reintenta el control de cada hora", async () => {
    const db = fakeDb({ ventra_accounts: { u1: { ...old, extras: { voidControl: { billing: { preapprovalId: null, prevSubId: "pre1", subStatus: "pending" } } } } }, [X.PLANS]: { plan2: { uid: "u1", key: K } } });
    await X.applySub(db, sub("pre2", "authorized", "plan2"), { cancel: async () => { throw new Error("caído"); } });
    const bill = () => db.data.ventra_accounts.u1.extras.voidControl.billing;
    assert.strictEqual(bill().prevSubId, "pre1");
    const cancelled = [];
    const io = { sql: fakeSql([]), cancelSub: async (id) => { cancelled.push(id); if (cancelled.length === 1) throw new Error("caído"); } };
    await X.hourly(db, io);
    assert.strictEqual(bill().prevSubId, "pre1");
    await X.hourly(db, io);
    assert.strictEqual(cancelled[1], "pre1");
    assert.strictEqual(bill().prevSubId, null);
  });

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})();
