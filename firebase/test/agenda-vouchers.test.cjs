// Gift cards y abonos (functions/agenda-vouchers.js y la reserva de agenda.js) con una base falsa. No toca la nube.
//   node firebase/test/agenda-vouchers.test.cjs
const assert = require("assert");
const path = require("path");
const { fakeAdmin, fakeDb } = require("./fake-firestore.cjs");

const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
const A = require("../functions/agenda");
const V = require("../functions/agenda-vouchers");

let ok = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 3).join("\n      ")}`); }
};

const SID = "store_abcdefgh12";
const COL = `ventra_stores/${SID}/agenda_vouchers`, BOOK = `ventra_stores/${SID}/bookings`;
const today = A.localNow().dateKey;
const DAY = A.addDays(today, 3);
const open = { open: true, from: "09:00", to: "21:00" };
const cfg = (extra = {}) => ({
  enabled: true, autoConfirm: true, slotStepMin: 30, bufferMin: 0, minNoticeMin: 60, maxDaysAhead: 60,
  services: [{ id: "corte", name: "Corte", durationMin: 30, price: 15000 }, { id: "color", name: "Color", durationMin: 60, price: 40000 }],
  staff: [{ id: "bruno", name: "Bruno", hours: Array(7).fill(open) }], ...extra,
});
const gift = (left = 1) => ({ kind: "gift", active: true, name: "Caro", title: "Vale por 1 corte", price: 15000, includes: [{ serviceId: "corte", serviceName: "Corte", qty: 1, price: 15000 }], credits: { corte: left }, uses: {} });
const member = (left, extra = {}) => ({ kind: "member", active: true, name: "Beto", planName: "Corte libre", includes: [{ serviceId: "corte", serviceName: "Corte", qty: 3 }], credits: { corte: left }, period: 1, validUntil: A.addDays(today, 20), uses: {}, ...extra });
const make = (vouchers, agenda = cfg()) => fakeDb({ ventra_stores: { [SID]: { businessName: "Prueba", subdomain: "prueba", isPublished: true, claimed: true, ownerUid: "u1", agenda } }, [COL]: vouchers });
let ip = 0;
const call = async (fn, body, extra) => {
  let out; const res = { status: (c) => ({ json: (j) => { out = { ...j, code: c }; } }), json: (j) => { out = { ...j, code: 200 }; } };
  await fn({ method: "POST", body, get: () => `10.0.0.${ip}`, headers: { "x-forwarded-for": `10.0.0.${++ip}` }, ip: `10.0.0.${ip}`, query: {} }, res, extra);
  return out;
};
const book = (db, body) => call((rq, rs) => A.book(db, rq, rs, { tokenFor: async () => null }), { storeId: SID, serviceId: "corte", staffId: "ANY", date: DAY, time: "10:00", name: "Juan Pérez", phone: "2215550101", ...body });

(async () => {
  await t("gift card: paga el servicio entero una sola vez, y ningún otro", async () => {
    const db = make({ AAAA1111: gift() });
    assert.match((await book(db, { voucher: "AAAA1111", serviceId: "color" })).error, /no es para ese servicio/);
    const r = await book(db, { voucher: "aaaa-1111" });
    assert.strictEqual(r.code, 200, JSON.stringify(r));
    assert.deepStrictEqual(r.credit, { label: "Gift card", amount: 15000, rest: 0 });
    assert.strictEqual(db.data[COL].AAAA1111.credits.corte, 0);
    const b = db.data[BOOK][r.id];
    assert.strictEqual(b.credit.status, "used"); assert.strictEqual(b.status, "CONFIRMED");
    const r2 = await book(db, { voucher: "AAAA1111", time: "11:00" });
    assert.strictEqual(r2.code, 400); assert.strictEqual(r2.voucher, true); assert.match(r2.error, /ya se usó/);
    assert.strictEqual(Object.keys(db.data[BOOK]).length, 1);
  });

  await t("si el servicio aumentó, la gift card lo cubre igual; con tamaño de vehículo, hasta lo que se pagó", () => {
    const o = { price: 22000, coverable: 22000, serviceId: "corte", dateKey: DAY, today };
    assert.deepStrictEqual(V.cover(gift(), o), { amount: 22000 });
    assert.deepStrictEqual(V.cover(gift(), { ...o, sized: true }), { amount: 15000 });
  });

  await t("abono: usa una visita; otro servicio, vencido o turno después del vencimiento no", async () => {
    const db = make({ BBBB2222: member(1), CCCC3333: member(2, { validUntil: A.addDays(today, -1) }), DDDD4444: member(2, { validUntil: A.addDays(today, 1) }) });
    assert.match((await book(db, { voucher: "BBBB2222", serviceId: "color" })).error, /no incluye/);
    assert.match((await book(db, { voucher: "CCCC3333" })).error, /vencido/);
    assert.match((await book(db, { voucher: "DDDD4444" })).error, /vence antes/);
    const r = await book(db, { voucher: "BBBB2222" });
    assert.strictEqual(r.code, 200); assert.strictEqual(r.credit.rest, 0);
    assert.strictEqual(db.data[COL].BBBB2222.credits.corte, 0);
    assert.match((await book(db, { voucher: "BBBB2222", time: "12:00" })).error, /no tiene visitas/);
  });

  await t("código que no existe o anulado no reserva; sin código reserva normal", async () => {
    const db = make({ EEEE5555: { ...gift(), active: false } });
    for (const voucher of ["ZZZZ9999", "EEEE5555", "ABC"]) assert.strictEqual((await book(db, { voucher })).code, 400);
    const r = await book(db, {});
    assert.strictEqual(r.code, 200); assert.strictEqual(r.credit, undefined); assert.strictEqual(db.data[BOOK][r.id].credit, undefined);
  });

  await t("horario ocupado: no se descuenta nada", async () => {
    const db = make({ AAAA1111: gift() });
    await book(db, {});
    const r = await book(db, { voucher: "AAAA1111" });
    assert.strictEqual(r.code, 409); assert.strictEqual(db.data[COL].AAAA1111.credits.corte, 1);
  });

  await t("turno cancelado devuelve una sola vez; confirmado o ausente no devuelve", async () => {
    const db = make({ AAAA1111: gift() });
    const r = await book(db, { voucher: "AAAA1111" });
    const b = db.data[BOOK][r.id];
    assert.strictEqual(await V.onBookingWritten(db, SID, r.id, null, b), false);
    assert.strictEqual(await V.onBookingWritten(db, SID, r.id, b, { ...b, status: "NO_SHOW" }), false);
    assert.strictEqual(db.data[COL].AAAA1111.credits.corte, 0);
    b.status = "CANCELLED";
    assert.strictEqual(await V.onBookingWritten(db, SID, r.id, null, JSON.parse(JSON.stringify(b))), true);
    assert.strictEqual(db.data[COL].AAAA1111.credits.corte, 1);
    assert.strictEqual(db.data[BOOK][r.id].credit.status, "returned");
    assert.strictEqual(await V.onBookingWritten(db, SID, r.id, null, { ...b, credit: { ...b.credit, status: "used" } }), false);
    assert.strictEqual(db.data[COL].AAAA1111.credits.corte, 1);
  });

  await t("turno borrado devuelve la visita del abono; si ya renovó, no", async () => {
    const db = make({ BBBB2222: member(2) });
    const r = await book(db, { voucher: "BBBB2222" });
    const b = db.data[BOOK][r.id]; delete db.data[BOOK][r.id];
    assert.strictEqual(await V.onBookingWritten(db, SID, r.id, b, null), true);
    assert.strictEqual(db.data[COL].BBBB2222.credits.corte, 2);
    const p = V.backPatch(member(3, { period: 2, uses: { x: { serviceId: "corte", period: 1 } } }), "x");
    assert.deepStrictEqual(p, { uses: {} });
  });

  await t("extras: el abono cubre el servicio y el extra se paga", () => {
    assert.deepStrictEqual(V.cover(member(1), { price: 18000, coverable: 15000, serviceId: "corte", dateKey: DAY, today }), { amount: 15000 });
  });

  await t("consulta pública: sin teléfono ni cobros, y con tope de intentos", async () => {
    const db = make({ AAAA1111: { ...gift(), phone: "2215550101", sales: [{ amount: 1 }] } });
    const ask = (code) => new Promise((done) => {
      const res = { status: (c) => ({ json: (j) => done({ code: c, ...j }) }), json: (j) => done({ http: 200, ...j }) };
      V.lookup(db, { method: "POST", body: { storeId: SID, code } }, res, { clientIp: () => "1.1.1.1", today });
    });
    const r = await ask("aaaa-1111");
    assert.strictEqual(r.items[0].left, 1); assert.strictEqual(r.title, "Vale por 1 corte");
    assert.ok(!JSON.stringify(r).includes("2215550101") && !("sales" in r) && !("uses" in r));
    assert.strictEqual((await ask("ZZZZ9999")).code, 404);
    let last; for (let i = 0; i < 60; i++) last = await ask("ZZZZ9999");
    assert.strictEqual(last.code, 429);
  });

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})();
