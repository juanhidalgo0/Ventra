// Agenda Pro (functions/agenda-pro.js y el ritmo de agenda.js) con una base falsa en memoria. No toca la nube.
//   node firebase/test/agenda-pro.test.cjs
const assert = require("assert");
const path = require("path");
const { fakeAdmin, fakeDb, ts } = require("./fake-firestore.cjs");

const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
const A = require("../functions/agenda");
const P = require("../functions/agenda-pro");

let ok = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 3).join("\n      ")}`); }
};

// Martes 8/12/2026 a las 10:00 de Argentina
const NOW = Date.parse("2026-12-08T13:00:00Z");
const DAY = "2026-12-09"; // miércoles
const open = { open: true, from: "10:00", to: "20:00" };
const week = [{ open: false }, open, open, open, open, open, open];
const cfg = {
  enabled: true, slotStepMin: 15, bufferMin: 0, minNoticeMin: 60, maxDaysAhead: 30,
  services: [{ id: "corte", name: "Corte", durationMin: 45, price: 15000 }, { id: "color", name: "Color", durationMin: 120, price: 40000, staffIds: ["mia"] }],
  staff: [{ id: "bruno", name: "Bruno Díaz", hours: week }, { id: "eze", name: "Ezequiel", hours: week }, { id: "mia", name: "Mía", hours: week }],
};
const bk = (id, staffId, s, e, extra = {}) => ({ id, data: () => ({ kind: "booking", dateKey: DAY, staffId, startMin: s, endMin: e, status: "CONFIRMED", ...extra }) });
const wl = (id, extra) => ({ id, status: "waiting", dateKey: DAY, serviceId: "corte", staffId: "ANY", part: "any", name: "Juan Pérez", phone: "221 555 0101", createdAt: ts(1), offered: [], ...extra });

(async () => {
  await t("rhythmOf: mediana de los intervalos, ignora visitas de la misma semana, tope 7-120", () => {
    assert.strictEqual(A.rhythmOf(["2026-10-01"]), null);
    assert.strictEqual(A.rhythmOf(["2026-10-01", "2026-10-22", "2026-11-12", "2026-12-03"]), 21);
    assert.strictEqual(A.rhythmOf(["2026-10-01", "2026-10-03", "2026-10-29"]), 26); // el 3/10 se ignora (2 días)
    assert.strictEqual(A.rhythmOf(["2026-01-01", "2026-12-01"]), 120);
    assert.strictEqual(A.rhythmOf(["2026-10-01", "2026-10-07"]), 7);
  });

  await t("aggregateClient suma ritmo, fecha en que le toca y su barbero de siempre", () => {
    const b = (d, extra = {}) => ({ kind: "booking", dateKey: d, startMin: 600, status: "DONE", staffId: "bruno", staffName: "Bruno", serviceId: "corte", serviceName: "Corte", customerName: "Juan", ...extra });
    const c = A.aggregateClient([b("2026-10-20"), b("2026-11-10"), b("2026-12-01"), b("2026-12-04", { status: "CANCELLED", staffId: "eze" })], "2026-12-08");
    assert.strictEqual(c.rhythmDays, 21);
    assert.strictEqual(c.dueDate, "2026-12-22");
    assert.strictEqual(c.lastStaffId, "bruno");
    assert.strictEqual(c.lastServiceId, "corte");
  });

  await t("comebackDue: le toca en 2 días o venció, sin turno y sin aviso en este ciclo", () => {
    const base = { rhythmDays: 21, dueDate: "2026-12-09", upcoming: [] };
    assert.strictEqual(P.comebackDue(base, "2026-12-08"), true);
    assert.strictEqual(P.comebackDue({ ...base, dueDate: "2026-12-11" }, "2026-12-08"), false);
    assert.strictEqual(P.comebackDue({ ...base, upcoming: [{ dateKey: "2026-12-12" }] }, "2026-12-08"), false);
    assert.strictEqual(P.comebackDue({ ...base, dueNotifiedFor: "2026-12-09" }, "2026-12-08"), false);
    assert.strictEqual(P.comebackDue({ ...base, dueDate: "2026-11-01" }, "2026-12-08"), false); // hace mucho: es "en riesgo"
  });

  await t("matchWaitlist: el primero anotado que encaja en el hueco", () => {
    const day = [bk("a", "eze", 600, 1200)]; // Ezequiel lleno; Bruno libre desde las 17
    const day2 = [...day, bk("b", "bruno", 600, 1020)];
    const freed = { dateKey: DAY, startMin: 1020, endMin: 1065, staffId: "bruno" };
    const m = P.matchWaitlist(cfg, [wl("w2", { createdAt: ts(5), name: "Segundo" }), wl("w1", { createdAt: ts(2) })], day2, freed, NOW);
    assert.strictEqual(m.entry.id, "w1");
    assert.strictEqual(m.staff.id, "bruno");
    assert.strictEqual(m.startMin, 1020);
  });

  await t("matchWaitlist: respeta franja, profesional elegido, servicio que no entra y horario ya ofrecido", () => {
    const day = [bk("a", "eze", 600, 1200), bk("b", "bruno", 600, 1020), bk("c", "bruno", 1065, 1200), bk("m", "mia", 600, 1200)];
    const freed = { dateKey: DAY, startMin: 1020, endMin: 1065, staffId: "bruno" };
    assert.strictEqual(P.matchWaitlist(cfg, [wl("w", { part: "morning" })], day, freed, NOW), null);
    assert.strictEqual(P.matchWaitlist(cfg, [wl("w", { staffId: "eze" })], day, freed, NOW), null);
    assert.strictEqual(P.matchWaitlist(cfg, [wl("w", { serviceId: "color" })], day, freed, NOW), null); // color lo hace Mía y no hay hueco
    assert.strictEqual(P.matchWaitlist(cfg, [wl("w", { offered: ["bruno@2026-12-09@1020"] })], day, freed, NOW), null);
    assert.ok(P.matchWaitlist(cfg, [wl("w", { part: "afternoon", staffId: "bruno" })], day, freed, NOW));
    // Otro día no encaja
    assert.strictEqual(P.matchWaitlist(cfg, [wl("w", { dateKey: "2026-12-10" })], day, freed, NOW), null);
  });

  await t("freedBy: cancelado, movido o borrado libera; esperando pago o atendido no", () => {
    const b = { kind: "booking", dateKey: DAY, startMin: 1020, endMin: 1065, staffId: "bruno", status: "CONFIRMED" };
    assert.deepStrictEqual(P.freedBy(b, { ...b, status: "CANCELLED" }), { dateKey: DAY, startMin: 1020, endMin: 1065, staffId: "bruno" });
    assert.ok(P.freedBy(b, null));
    assert.ok(P.freedBy(b, { ...b, startMin: 900, endMin: 945 }));
    assert.strictEqual(P.freedBy(b, { ...b, status: "DONE" }), null);
    assert.strictEqual(P.freedBy(b, { ...b, clientConfirmedAt: 1 }), null);
    assert.strictEqual(P.freedBy({ ...b, status: "AWAITING_PAYMENT" }, { ...b, status: "CANCELLED" }), null);
  });

  await t("bookLink: abre la reserva con barbero, servicio, día y hora", () => {
    assert.strictEqual(P.bookLink("lossantos", { staffId: "bruno", serviceId: "corte", dateKey: DAY, startMin: 1035 }), "https://ventra.store/lossantos/turnos?con=bruno&s=corte&d=2026-12-09&t=17:15");
    assert.strictEqual(P.bookLink("turnos", { serviceId: "corte" }), "https://tienda.ventra.store/turnos?s=corte#turnos");
    assert.strictEqual(P.bookLink("lossantos", { staffId: "ANY" }), "https://ventra.store/lossantos/turnos");
  });

  await t("onFreed: marca la oferta y no ofrece dos veces; onBooked cierra la anotación", async () => {
    const st = "ventra_stores/s1";
    const db = fakeDb({
      ventra_stores: { s1: { agenda: cfg, subdomain: "lossantos", businessName: "Los Santos", ownerUid: "u1" } },
      [`${st}/agenda_waitlist`]: { w1: wl("w1"), w2: wl("w2", { createdAt: ts(9), name: "Ana", phone: "221 555 0202", phoneKey: "2215550202" }) },
      [`${st}/bookings`]: { a: bk("a", "eze", 600, 1200).data(), b: bk("b", "bruno", 600, 1020).data() },
    });
    const freed = { dateKey: DAY, startMin: 1020, endMin: 1065, staffId: "bruno" };
    const o = await P.onFreed(db, "s1", freed, NOW);
    assert.strictEqual(o.entryId, "w1");
    assert.match(o.text, /Se liberó un turno en Los Santos: mañana a las 17:00 con Bruno \(Corte\)/);
    assert.match(o.link, /d=2026-12-09&t=17:00/);
    assert.strictEqual(db.data[`${st}/agenda_waitlist`].w1.status, "offered");
    // Se libera otro horario: va para la segunda (la primera ya tiene oferta)
    const o2 = await P.onFreed(db, "s1", freed, NOW);
    assert.strictEqual(o2.entryId, "w2");
    // Ana reserva: su anotación de ese día se cierra
    assert.strictEqual(await P.onBooked(db, "s1", { dateKey: DAY, customerPhone: "221 555 0202" }), 1);
    assert.strictEqual(db.data[`${st}/agenda_waitlist`].w2.status, "booked");
  });

  await t("onFreed: sin lista, día pasado o lista apagada no hace nada", async () => {
    const db = fakeDb({ ventra_stores: { s1: { agenda: { ...cfg, waitlist: { enabled: false } } } }, "ventra_stores/s1/agenda_waitlist": { w1: wl("w1") } });
    assert.strictEqual(await P.onFreed(db, "s1", { dateKey: DAY, startMin: 1020, endMin: 1065, staffId: "bruno" }, NOW), null);
    assert.strictEqual(await P.onFreed(db, "s1", { dateKey: "2026-12-01", startMin: 1020, endMin: 1065, staffId: "bruno" }, NOW), null);
  });

  await t("fichaVisitsOf: solo visitas con nota o foto, las más nuevas primero, sin teléfono", () => {
    const v = A.fichaVisitsOf([
      { id: "1", kind: "booking", dateKey: "2026-11-01", startMin: 600, staffName: "Bruno", visitNote: "degradé en 1", customerPhone: "221" },
      { id: "2", kind: "booking", dateKey: "2026-11-20", startMin: 600, staffName: "Eze", visitPhotos: ["https://x/1.jpg"] },
      { id: "3", kind: "booking", dateKey: "2026-12-01", startMin: 600 },
    ]);
    assert.deepStrictEqual(v.map((x) => x.bookingId), ["2", "1"]);
    assert.ok(!("customerPhone" in v[0]));
  });

  console.log(`\n${ok} ok, ${bad} con falla`);
  process.exit(bad ? 1 : 0);
})();
