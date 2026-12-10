// Horario apartado mientras el cliente completa sus datos y origen de la reserva (functions/agenda.js: pickHold, book).
//   node firebase/test/agenda-hold.test.cjs
const assert = require("assert");
const path = require("path");
const { fakeAdmin, fakeDb, ts } = require("./fake-firestore.cjs");

const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
// Martes 8/12/2026 a las 10:00 de Argentina
const NOW = Date.parse("2026-12-08T13:00:00Z");
let clock = NOW;
Date.now = () => clock;
const A = require("../functions/agenda");

let ok = 0, bad = 0;
const t = async (name, fn) => {
  clock = NOW;
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 5).join("\n      ")}`); }
};

const STORE = "store_lossantos1", WED = "2026-12-09";
const open = { open: true, from: "10:00", to: "14:00" };
const week = [{ open: false }, open, open, open, open, open, open];
const world = () => fakeDb({
  ventra_stores: { [STORE]: { claimed: true, isPublished: true, ownerUid: "u1", businessName: "Los Santos", subdomain: "lossantos", agenda: {
    enabled: true, slotStepMin: 30, slotMode: "fixed", minNoticeMin: 0, maxDaysAhead: 30,
    services: [{ id: "corte", name: "Corte", durationMin: 30, price: 15000 }],
    staff: [{ id: "bruno", name: "Bruno", hours: week }],
  } } },
  ventra_accounts: { u1: { plan: "agenda_pro" } },
});
async function call(db, body, ip = "1.1.1.1") {
  let status = 200, data = {};
  const res = { status(s) { status = s; return res; }, json(d) { data = d; return res; } };
  await A.book(db, { method: "POST", body: { storeId: STORE, ...body }, get: (h) => (/forwarded/i.test(h) ? ip : ""), ip }, res, { tokenFor: async () => "tok" });
  return { status, data };
}
const slot = { serviceId: "corte", staffId: "ANY", date: WED, time: "11:00" };
const who = (n = "Juan Pérez", phone = "2215550101") => ({ name: n, phone });
const holds = (db) => db.data[`ventra_stores/${STORE}/agenda_holds`] || {};
const bookings = (db) => Object.values(db.data[`ventra_stores/${STORE}/bookings`] || {});

// Mercado Pago de mentira (para la seña)
global.fetch = async (url) => {
  if (/checkout\/preferences/.test(url)) return { ok: true, status: 200, json: async () => ({ id: "p1", init_point: "https://mp/pagar" }) };
  throw new Error("sin red: " + url);
};

(async () => {
  await t("apartar un horario: queda guardado 5 minutos y otro cliente ya no lo puede apartar", async () => {
    const db = world();
    const a = await call(db, { action: "hold", ...slot });
    assert.equal(a.status, 200);
    assert.ok(a.data.id && a.data.key);
    assert.equal(a.data.until, NOW + A.PICK_HOLD_MIN * 60000);
    const h = holds(db)[a.data.id];
    assert.equal(h.startMin, 660); assert.equal(h.endMin, 690); assert.equal(h.staffId, "bruno");
    assert.ok(!JSON.stringify(h).includes(a.data.key), "la clave no se guarda, solo su hash");
    const b = await call(db, { action: "hold", ...slot }, "2.2.2.2");
    assert.equal(b.status, 409);
  });

  await t("otro cliente no puede reservar el horario apartado; el que lo apartó sí, y el apartado desaparece", async () => {
    const db = world();
    const a = await call(db, { action: "hold", ...slot });
    const other = await call(db, { ...slot, ...who("Otro", "2215559999") }, "2.2.2.2");
    assert.equal(other.status, 409);
    const wrongKey = await call(db, { ...slot, ...who(), hold: { id: a.data.id, key: "nada" } });
    assert.equal(wrongKey.status, 409, "sin la clave correcta no sirve");
    const mine = await call(db, { ...slot, ...who(), hold: { id: a.data.id, key: a.data.key } });
    assert.equal(mine.status, 200);
    assert.equal(Object.keys(holds(db)).length, 0);
    assert.equal(bookings(db).length, 1);
  });

  await t("un apartado vencido ya no ocupa", async () => {
    const db = world();
    await call(db, { action: "hold", ...slot });
    clock = NOW + (A.PICK_HOLD_MIN + 1) * 60000;
    const r = await call(db, { ...slot, ...who("Otro", "2215559999") }, "2.2.2.2");
    assert.equal(r.status, 200);
  });

  await t("elegir otro horario suelta el anterior; volver atrás lo suelta", async () => {
    const db = world();
    const a = await call(db, { action: "hold", ...slot });
    const b = await call(db, { action: "hold", ...slot, time: "12:00", prev: { id: a.data.id, key: a.data.key } });
    assert.equal(b.status, 200);
    assert.deepEqual(Object.keys(holds(db)), [b.data.id]);
    // Desde otra conexión ya se puede apartar el de las 11
    assert.equal((await call(db, { action: "hold", ...slot }, "3.3.3.3")).status, 200);
    await call(db, { action: "release", prev: { id: b.data.id, key: b.data.key } });
    assert.ok(!holds(db)[b.data.id]);
  });

  await t("una misma conexión tiene un solo apartado por comercio", async () => {
    const db = world();
    await call(db, { action: "hold", ...slot });
    await call(db, { action: "hold", ...slot, time: "12:00" });
    assert.equal(Object.keys(holds(db)).length, 1);
  });

  await t("la reserva guarda de dónde llegó, si eligió al profesional y si es la primera vez", async () => {
    const db = world();
    const r = await call(db, { ...slot, staffId: "bruno", picked: true, channel: "Instagram", ...who() });
    assert.equal(r.status, 200);
    const b = bookings(db)[0];
    assert.equal(b.channel, "instagram");
    assert.equal(b.staffPicked, true);
    assert.equal(b.firstTime, true);
    const r2 = await call(db, { ...slot, time: "12:00", channel: "spam<script>", ...who() });
    assert.equal(r2.status, 200);
    const b2 = bookings(db).find((x) => x.startMin === 720);
    assert.equal(b2.channel, undefined, "un origen desconocido no se guarda");
    assert.equal(b2.staffPicked, undefined, "con cualquiera no eligió a nadie");
    assert.equal(b2.firstTime, undefined, "ya había reservado antes");
  });

  await t("lo ocupado público incluye el apartado con su vencimiento", async () => {
    const db = world();
    const a = await call(db, { action: "hold", ...slot });
    await A.refreshBusy(db, STORE, WED);
    const items = db.data[`ventra_stores/${STORE}/agenda_busy`][WED].items;
    assert.deepEqual(items, [{ staffId: "bruno", s: 660, e: 690, until: NOW + A.PICK_HOLD_MIN * 60000, hold: a.data.id }]);
  });

  await t("seña solo a nuevos: el nuevo paga, el que ya vino no, el que faltó sí", async () => {
    const db = world();
    const ag = db.data.ventra_stores[STORE].agenda;
    ag.deposit = { enabled: true, mode: "percent", value: 50, newOnly: true };
    ag.noShowRule = { enabled: true, after: 1, percent: 30 };
    const past = (id, phone, status) => { db.data[`ventra_stores/${STORE}/bookings`] = { ...(db.data[`ventra_stores/${STORE}/bookings`] || {}), [id]: {
      kind: "booking", dateKey: "2026-11-20", startMin: 600, endMin: 630, staffId: "bruno", serviceId: "corte", status, customerPhone: phone, customerPhoneKey: A.phoneKeyOf(phone), startAt: ts(Date.parse("2026-11-20T13:00:00Z")) } }; };
    past("v1", "2215550202", "DONE");
    past("v2", "2215550303", "NO_SHOW");
    past("v3", "2215550303", "DONE");
    const nuevo = await call(db, { ...slot, ...who("Nuevo", "2215550101") }, "4.4.4.4");
    assert.equal(nuevo.data.deposit, 7500, "el nuevo deja la seña del 50 %");
    const vuelve = await call(db, { ...slot, time: "12:00", ...who("Habitual", "2215550202") }, "5.5.5.5");
    assert.equal(vuelve.status, 200);
    assert.ok(!vuelve.data.payUrl, "el que ya vino reserva sin pagar");
    const falto = await call(db, { ...slot, time: "13:00", ...who("Faltó", "2215550303") }, "6.6.6.6");
    assert.equal(falto.data.deposit, 4500, "el que faltó deja la seña de la regla de faltazos");
    ag.deposit.newOnly = false;
    const todos = await call(db, { ...slot, time: "13:30", ...who("Habitual", "2215550202") }, "7.7.7.7");
    assert.equal(todos.data.deposit, 7500, "con seña para todos, el habitual también paga");
  });

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})();
