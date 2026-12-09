// Compra de gift cards con Mercado Pago (functions/agenda-gifts.js) con una base y un Mercado Pago falsos. No toca la nube.
//   node firebase/test/agenda-gifts.test.cjs
const assert = require("assert");
const path = require("path");
const { fakeAdmin, fakeDb } = require("./fake-firestore.cjs");

const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
const G = require("../functions/agenda-gifts");

let ok = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 3).join("\n      ")}`); }
};
const SID = "store_abcdefgh12", COL = `ventra_stores/${SID}/agenda_vouchers`, ORD = `ventra_stores/${SID}/agenda_gift_orders`;
const make = (gifts = { enabled: true, online: true, items: [{ id: "g1", name: "Vale por 1 corte", price: 20000, includes: [{ serviceId: "corte", qty: 1 }] }, { id: "viejo", name: "X", price: 1, includes: [{ serviceId: "borrado", qty: 1 }] }, { id: "off", name: "X", price: 1, active: false, includes: [{ serviceId: "corte", qty: 1 }] }] }) => fakeDb({ ventra_stores: { [SID]: { businessName: "Los <Santos>", subdomain: "lossantos", isPublished: true, claimed: true, ownerUid: "u1", agenda: { enabled: true, gifts, services: [{ id: "corte", name: "Corte", price: 22000 }] } } } });
let ip = 0;
const ask = (db, body, tokenFor = async () => "tok") => new Promise((done, fail) => {
  const addr = `200.1.1.${++ip}`;
  const res = { status: (c) => ({ json: (j) => done({ ...j, http: c }) }), json: (j) => done({ ...j, http: 200 }) };
  G.request(db, { method: "POST", body: { storeId: SID, ...body }, get: () => addr, ip: addr }, res, { tokenFor }).catch(fail);
});
const buy = { item: "g1", amount: 1, buyer: "Nico Paz", phone: "2215550101", email: "Nico@Mail.com", name: "Caro", message: "¡Feliz cumple!" };
// Mercado Pago de mentira
let pref, pay;
global.fetch = async (url, o) => {
  if (/checkout\/preferences/.test(url)) { pref = JSON.parse(o.body); return { ok: true, status: 200, json: async () => ({ id: "p1", init_point: "https://mp/pagar" }) }; }
  if (/v1\/payments\//.test(url)) return { ok: true, status: 200, json: async () => ({ id: Number(url.split("/").pop()), ...pay }) };
  throw new Error("sin red: " + url);
};
const hook = (db, id = "777") => G.payHook(db, { query: { s: SID, type: "payment", "data.id": id }, body: {} }, { tokenFor: async () => "tok" });
const approved = (extra = {}) => ({ status: "approved", currency_id: "ARS", transaction_amount: 20000, external_reference: pref.external_reference, ...extra });

(async () => {
  await t("compra: guarda el pedido y devuelve el link de pago, sin crear la tarjeta todavía", async () => {
    const db = make();
    const r = await ask(db, buy);
    assert.strictEqual(r.http, 200, JSON.stringify(r)); assert.strictEqual(r.payUrl, "https://mp/pagar");
    assert.strictEqual(pref.items[0].unit_price, 20000);
    assert.ok(pref.external_reference === `gift|${SID}|${r.order}`);
    assert.strictEqual(db.data[COL], undefined);
    assert.deepStrictEqual(await ask(db, { order: r.order }), { status: "pending", http: 200 });
  });

  await t("no deja comprar otro monto, sin contacto, sin Mercado Pago o si el comercio no vende online", async () => {
    const db = make();
    for (const item of ["nada", "viejo", "off", ""]) assert.strictEqual((await ask(db, { ...buy, item })).http, 400);
    assert.strictEqual((await ask(db, { ...buy, phone: "", email: "" })).http, 400);
    assert.strictEqual((await ask(db, { ...buy, email: "x" })).http, 400);
    assert.strictEqual((await ask(db, buy, async () => null)).noMp, true);
    assert.strictEqual((await ask(make({ enabled: true, items: [] }), buy)).http, 404);
    assert.strictEqual((await ask(db, { order: "nada" })).http, 404);
  });

  await t("pago aprobado: crea una sola tarjeta aunque avise varias veces", async () => {
    const db = make();
    const { order } = await ask(db, buy);
    pay = approved();
    const r = await hook(db);
    assert.strictEqual(r.outcome, "sold");
    assert.strictEqual(await hook(db), null);
    const codes = Object.keys(db.data[COL]);
    assert.strictEqual(codes.length, 1); assert.match(codes[0], /^[A-Z0-9]{8}$/);
    const v = db.data[COL][codes[0]];
    assert.deepStrictEqual(v.credits, { corte: 1 }); assert.strictEqual(v.title, "Vale por 1 corte"); assert.strictEqual(v.includes[0].serviceName, "Corte"); assert.strictEqual(v.name, "Caro"); assert.strictEqual(v.from, "Nico Paz");
    assert.strictEqual(v.sales[0].method, "Mercado Pago (online)");
    assert.strictEqual((await ask(db, { order })).code, codes[0]);
    // Paga dos veces el mismo pedido: no hay otra tarjeta, se avisa al dueño una vez
    assert.strictEqual((await hook(db, "888")).outcome, "double");
    assert.strictEqual(await hook(db, "888"), null);
    assert.strictEqual(Object.keys(db.data[COL]).length, 1);
  });

  await t("no crea la tarjeta si no está aprobado, pagó menos, en otra moneda o es de otro comercio", async () => {
    const db = make();
    await ask(db, buy);
    for (const p of [{ status: "pending" }, { transaction_amount: 1 }, { currency_id: "USD" }, { external_reference: "gift|store_otro12345|x" }, { external_reference: `agenda|${SID}|x` }]) {
      pay = approved(p); assert.strictEqual(await hook(db), null);
    }
    assert.strictEqual(db.data[COL], undefined);
  });

  await t("si se devuelve la plata, la tarjeta deja de servir", async () => {
    const db = make();
    await ask(db, buy);
    pay = approved(); const { order } = await hook(db);
    pay = approved({ status: "refunded" });
    assert.strictEqual((await hook(db)).outcome, "voided");
    assert.strictEqual(db.data[COL][order.code].active, false);
    assert.strictEqual(await hook(db), null);
  });

  await t("llega por email y WhatsApp; si el WhatsApp falla, el email sale igual", async () => {
    const db = make();
    await ask(db, buy);
    pay = approved(); const sold = await hook(db);
    const mails = [], was = [];
    const wa = (fail) => ({ waNumber: () => "5492215550101", configured: () => true, sendTemplate: async (...a) => { if (fail) throw new Error("plantilla sin aprobar"); was.push(a); } });
    const io = (fail) => ({ resendKey: "re_x", waToken: "t", whatsapp: wa(fail), send: async (_k, m) => { mails.push(m); } });
    assert.deepStrictEqual(await G.deliver(db, sold, io(false)), { mail: "sent", wa: "sent" });
    assert.strictEqual(mails[0].to, "nico@mail.com");
    assert.ok(mails[0].html.includes("Los &lt;Santos&gt;") && !mails[0].html.includes("<Santos>"));
    assert.ok(mails[0].html.includes(`?regalo=${sold.order.code}`));
    assert.strictEqual(was[0][3].length, 5);
    assert.deepStrictEqual(await G.deliver(db, sold, io(true)), { mail: "sent", wa: "failed" });
  });

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})();
