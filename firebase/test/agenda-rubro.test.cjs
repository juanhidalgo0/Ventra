// Canchas y lavaderos: compara la cuenta de la nube, la de la tienda y la de la app, y prueba la reserva con una base falsa.
//   node firebase/test/agenda-rubro.test.cjs      (no toca la nube)
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const { fakeAdmin, fakeDb } = require("./fake-firestore.cjs");
const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
const A = require("../functions/agenda"), R = require("../functions/agenda-rubro");

const html = fs.readFileSync(path.join(__dirname, "../tienda/index.html"), "utf8");
const T = vm.createContext({});
vm.runInContext("function toMin(v){var p=String(v||'0:0').split(':');return (+p[0])*60+(+p[1]||0)} function wday(k){return new Date(k+'T12:00:00Z').getUTCDay()}" + html.slice(html.indexOf("/*rubro-inicio*/"), html.indexOf("/*rubro-fin*/")), T);
const esbuild = require(path.join(__dirname, "../../apps/frontend/node_modules/esbuild"));
const m = { exports: {} };
new Function("module", "exports", esbuild.transformSync(fs.readFileSync(path.join(__dirname, "../../apps/frontend/src/services/agendaRubro.ts"), "utf8"), { loader: "ts", format: "cjs" }).code)(m, m.exports);
const APP = m.exports;

let ok = 0, bad = 0;
const t = async (name, fn) => { try { await fn(); ok++; console.log("ok    " + name); } catch (e) { bad++; console.log("FALLA " + name + "\n      " + e.stack.split("\n").slice(0, 4).join("\n      ")); } };
const J = (x) => JSON.parse(JSON.stringify(x));

const noche = { open: true, from: "18:00", to: "02:00" }, cerrado = { open: false };
const canchas = {
  enabled: true, kind: "deportes", slotStepMin: 60, bufferMin: 0, minNoticeMin: 0, maxDaysAhead: 60, autoConfirm: true,
  services: [{ id: "f5", name: "Fútbol 5", durationMin: 60, price: 40000, players: 10, staffIds: ["c1", "c2"] }, { id: "f8", name: "Fútbol 8", durationMin: 60, price: 80000, staffIds: ["g"] }],
  staff: [{ id: "c1", name: "Cancha 1", hours: Array(7).fill(noche) }, { id: "c2", name: "Cancha 2", hours: Array(7).fill(noche) }, { id: "g", name: "Cancha grande", uses: ["c1", "c2"], hours: Array(7).fill(noche) }],
  rates: [{ id: "n", name: "Noche", days: [5], from: "21:00", to: "02:00", mode: "percent", value: 25 }, { id: "m", name: "Martes", days: [2], from: "18:00", to: "24:00", mode: "amount", value: -5000 }],
  extras: [{ id: "pech", name: "Pecheras", price: 3000, durationMin: 0 }],
};
const lav = {
  enabled: true, kind: "lavadero", slotStepMin: 30, bufferMin: 0, minNoticeMin: 0, maxDaysAhead: 60, autoConfirm: true,
  sizes: [{ id: "auto", name: "Auto" }, { id: "cam", name: "Camioneta" }, { id: "moto", name: "Moto" }],
  services: [{ id: "lav", name: "Lavado", durationMin: 45, price: 16000, sizes: { auto: { price: 16000, durationMin: 45 }, cam: { price: 22000, durationMin: 60 }, moto: { price: 0, durationMin: 0, off: true } } }],
  extras: [{ id: "cera", name: "Cera", price: 8000, durationMin: 20 }, { id: "x", name: "Apagado", price: 1, active: false }],
  staff: [{ id: "b1", name: "Box 1", hours: Array(7).fill({ open: true, from: "08:00", to: "18:00" }) }], rates: [{ id: "p", name: "Promo martes", days: [2], from: "08:00", to: "18:00", mode: "percent", value: -20 }],
};
// 2026-12: el 11 es viernes, el 12 sábado, el 15 martes
(async () => {
  await t("las tres copias dan lo mismo en cientos de casos", () => {
    let n = 0;
    for (const a of [canchas, lav]) for (const s of a.services) for (const d of ["2026-12-11", "2026-12-12", "2026-12-15", "2026-12-16"]) for (let h = 0; h < 1440; h += 60) for (const sizeId of [null, "cam", "moto"]) for (const extraIds of [[], ["pech", "cera", "x"]]) {
      const o = { sizeId, extraIds, dateKey: d, startMin: h }, e = J(R.effService(a, s, o));
      assert.deepStrictEqual(J(T.rbEff(a, s, o)), e); assert.deepStrictEqual(J(APP.effService(a, s, o)), e); n++;
    }
    for (const id of ["c1", "c2", "g", "zz"]) { assert.deepStrictEqual(J(T.rbClash(canchas, id)), R.clashIds(canchas, id)); assert.deepStrictEqual(APP.clashIds(canchas, id), R.clashIds(canchas, id)); }
    for (let w = 0; w < 7; w++) { const r = [{ s: 1080, e: 1440 }]; assert.deepStrictEqual(J(T.rbSpill(canchas, canchas.staff[0], w, r)), R.withSpill(canchas, canchas.staff[0], w, r)); assert.deepStrictEqual(APP.withSpill(canchas, canchas.staff[0], w, r), R.withSpill(canchas, canchas.staff[0], w, r)); }
    assert(n > 900);
  });
  const price = (a, s, d, h, o = {}) => R.effService(a, s, { dateKey: d, startMin: h * 60, ...o }).price;
  await t("precio de noche del viernes, que sigue en la madrugada del sábado", () => {
    const f5 = canchas.services[0];
    assert.deepStrictEqual([price(canchas, f5, "2026-12-11", 20), price(canchas, f5, "2026-12-11", 21), price(canchas, f5, "2026-12-12", 1), price(canchas, f5, "2026-12-12", 2), price(canchas, f5, "2026-12-12", 21)], [40000, 50000, 50000, 40000, 40000]);
    assert.strictEqual(price(canchas, f5, "2026-12-15", 19, { extraIds: ["pech"] }), 38000);
  });
  await t("cancha grande y chicas se ocupan entre sí; las chicas entre ellas no", () => {
    const day = "2026-12-16", free = (id, busy) => A.freeStarts(canchas, canchas.staff.find((s) => s.id === id), canchas.services[0], day, busy);
    assert(!free("g", [{ staffId: "c1", s: 1200, e: 1260 }]).includes(1200));
    assert(!free("c2", [{ staffId: "g", s: 1200, e: 1260 }]).includes(1200));
    assert(free("c2", [{ staffId: "c1", s: 1200, e: 1260 }]).includes(1200));
  });
  await t("de 18 a 2: se reserva la madrugada; en otro rubro no", () => {
    const f = A.freeStarts(canchas, canchas.staff[0], canchas.services[0], "2026-12-16", []);
    assert.deepStrictEqual([f[0], f[1], f[2], f[f.length - 1]], [0, 60, 1080, 1380]);
    assert.strictEqual(A.freeStarts({ ...canchas, kind: "barberia" }, canchas.staff[0], canchas.services[0], "2026-12-16", [])[0], 1080);
    // Domingo cerrado: el lunes no tiene madrugada, y el domingo sí tiene la del sábado
    const st = { id: "q", hours: [cerrado, noche, noche, noche, noche, noche, noche] };
    assert.strictEqual(A.freeStarts(canchas, st, canchas.services[0], "2026-12-14", [])[0], 1080);
    assert.deepStrictEqual(A.freeStarts(canchas, st, canchas.services[0], "2026-12-13", []), [0, 60]);
  });
  await t("lavadero: camioneta con cera en martes de promo (la promo no toca el extra)", () => {
    const e = R.effService(lav, lav.services[0], { sizeId: "cam", extraIds: ["cera"], dateKey: "2026-12-15", startMin: 600 });
    assert.deepStrictEqual([e.name, e.durationMin, e.price, e.rateName], ["Lavado · Camioneta + Cera", 80, 25600, "Promo martes"]);
    assert.strictEqual(R.effService(lav, lav.services[0], { sizeId: "moto" }).sizeId, "auto"); // no se hace: cae en el primero
  });
  await t("una agenda de siempre no cambia nada", () => {
    const a = { kind: "barberia", staff: [{ id: "x" }] }, s = { id: "c", name: "Corte", durationMin: 30, price: 9999 };
    const e = R.effService(a, s, { dateKey: "2026-12-11", startMin: 600 });
    assert.deepStrictEqual([e.name, e.durationMin, e.price], ["Corte", 30, 9999]);
    assert.deepStrictEqual(R.clashIds(a, "x"), ["x"]);
  });
  await t("al cambiar de horario se recalcula, salvo que el dueño haya tocado el precio", () => {
    const b = { dateKey: "2026-12-11", startMin: 1260, price: 50000 };
    assert.strictEqual(R.movedPrice(canchas, canchas.services[0], b, { dateKey: "2026-12-16", startMin: 1200 }), 40000);
    assert.strictEqual(R.movedPrice(canchas, canchas.services[0], { ...b, price: 35000 }, { dateKey: "2026-12-16", startMin: 1200 }), 35000);
  });
  await t("textos: en Cancha 2 / nada en el lavadero / con Sofi", () => assert.deepStrictEqual(["deportes", "lavadero", "unas"].map((k) => R.withWho(k, "Sofi")), [" en Sofi", "", " con Sofi"]));

  // Reserva entera contra la base falsa
  const { dateKey } = A.localNow(Date.now() + 5 * 86400000);
  const send = async (ag, body) => {
    const db = fakeDb({ ventra_stores: { store_prueba123: { claimed: true, isPublished: true, agenda: ag, businessName: "Prueba" } } });
    const go = async (x) => { let out; const res = { status(c) { this.c = c; return this; }, json(d) { out = { ...d, code: this.c || 200 }; } }; await A.book(db, { method: "POST", body: { storeId: "store_prueba123", name: "Ana", phone: "1123456789", date: dateKey, ...body, ...x }, get: () => "1.1.1.1" }, res); return out; };
    return { db, go };
  };
  await t("reserva de lavadero: guarda vehículo, extras, precio y minutos de la agenda (no los que mande el cliente)", async () => {
    const { db, go } = await send({ ...lav, rates: [] }, { serviceId: "lav", time: "09:00", sizeId: "cam", extraIds: ["cera"], plate: "ab 123 cd", model: "Amarok", price: 1 });
    const r = await go(); assert.strictEqual(r.code, 200, JSON.stringify(r));
    const b = [...(await db.collection("ventra_stores").doc("store_prueba123").collection("bookings").get()).docs][0].data();
    assert.deepStrictEqual([b.price, b.endMin - b.startMin, b.vehicle.plate, b.sizeName, b.extras.length, b.serviceName], [30000, 80, "AB123CD", "Camioneta", 1, "Lavado · Camioneta + Cera"]);
    assert.strictEqual((await go({ time: "10:00" })).code, 409); // el box sigue ocupado hasta 10:20
  });
  await t("reserva de cancha: con la grande tomada no se puede la chica", async () => {
    const { go } = await send(canchas, { time: "20:00", serviceId: "f8", staffId: "g" });
    assert.strictEqual((await go()).code, 200);
    assert.strictEqual((await go({ serviceId: "f5", staffId: "ANY" })).code, 409);
    assert.strictEqual((await go({ serviceId: "f5", staffId: "ANY", time: "21:00" })).code, 200);
  });
  console.log(`\n${ok} bien, ${bad} con falla`); process.exit(bad ? 1 : 0);
})();
