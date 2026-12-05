// node firebase/test/store-groups.test.cjs
const assert = require("assert");
const g = require("../functions/store-groups");
const { fakeDb, fakeAdmin, ts } = require("./fake-firestore.cjs");

const DAY = 86400000;
const NOW = Date.now();

(async () => {
  // ─── Reglas puras ───
  const group = { payerUid: "AAAAAA", members: ["AAAAAA", "BBBBBB", "CCCCCC"], switchFrom: "payer", pins: { CCCCCC: g.makePin("4321") }, labels: { AAAAAA: "Escabiados 1", BBBBBB: "Escabiados 2" } };
  assert.strictEqual(g.canSwitch(group, "AAAAAA", "BBBBBB"), true, "la principal entra a cualquiera");
  assert.strictEqual(g.canSwitch(group, "BBBBBB", "AAAAAA"), false, "solo desde la principal");
  assert.strictEqual(g.canSwitch({ ...group, switchFrom: "any" }, "BBBBBB", "CCCCCC"), true, "desde cualquiera");
  assert.strictEqual(g.canSwitch(group, "AAAAAA", "AAAAAA"), false, "no a sí misma");
  assert.strictEqual(g.canSwitch(group, "ZZZZZZ", "BBBBBB"), false, "de afuera del grupo no");
  assert.strictEqual(g.canSwitch(group, "AAAAAA", "ZZZZZZ"), false, "a afuera del grupo no");

  assert.strictEqual(g.needsPin(group, "AAAAAA", "CCCCCC"), true);
  assert.strictEqual(g.needsPin(group, "CCCCCC", "CCCCCC"), false, "volver a la propia no pide PIN");
  assert.strictEqual(g.needsPin(group, "AAAAAA", "BBBBBB"), false);
  assert.strictEqual(g.pinMatches(group.pins.CCCCCC, "4321"), true);
  assert.strictEqual(g.pinMatches(group.pins.CCCCCC, "1234"), false);
  assert.strictEqual(g.pinMatches(group.pins.CCCCCC, "43a1"), false);
  assert.strictEqual(g.validPin("123"), false);
  assert.strictEqual(g.validPin("123456789"), false);
  assert.strictEqual(g.validPin("0000"), true);

  const view = g.storesView(group, { home: "AAAAAA", current: "BBBBBB" });
  assert.deepStrictEqual(view.map((s) => [s.uid, s.current, s.home, s.hasPin]), [["AAAAAA", false, true, false], ["BBBBBB", true, false, false], ["CCCCCC", false, false, true]]);
  assert.ok(!JSON.stringify(view).includes("salt"), "la caja nunca ve el PIN");

  assert.strictEqual(g.mirrorUntil(NOW + 30 * DAY, NOW + 10 * DAY), NOW + 30 * DAY);
  assert.strictEqual(g.mirrorUntil(NOW + 5 * DAY, NOW + 10 * DAY), NOW + 10 * DAY, "no le quita sus días");
  assert.strictEqual(g.subscriptionAmount(24900, { payerUid: "AAAAAA", price: 45000 }, "AAAAAA"), 45000);
  assert.strictEqual(g.subscriptionAmount(24900, { payerUid: "AAAAAA", price: null }, "AAAAAA"), 24900);
  assert.strictEqual(g.subscriptionAmount(24900, null, "AAAAAA"), 24900);

  // ─── Armado del grupo, pases y PIN (Firestore falso) ───
  const db = fakeDb({
    ventra_accounts: {
      AAAAAA: { email: "a@x.com", plan: "full", paidUntil: ts(NOW + 20 * DAY), status: "manual" },
      BBBBBB: { email: "b@x.com", plan: "full", paidUntil: ts(NOW + 3 * DAY), status: "manual" },
      CCCCCC: { email: "c@x.com", plan: "full", paidUntil: ts(NOW + 40 * DAY), status: "active", mpPreapprovalId: "pre1" },
    },
  });
  const gid = await g.createGroup(db, fakeAdmin, { payerUid: "AAAAAA", name: "Escabiados", price: 45000, label: "Escabiados 1" });
  assert.strictEqual(db.data.ventra_accounts.AAAAAA.groupId, gid);
  await assert.rejects(g.createGroup(db, fakeAdmin, { payerUid: "AAAAAA" }), /ya está en un grupo/);

  const addB = await g.addMember(db, fakeAdmin, { groupId: gid, who: "b@x.com", label: "Escabiados 2" });
  assert.deepStrictEqual(addB, { uid: "BBBBBB", ownSubscription: false });
  assert.strictEqual(db.data.ventra_accounts.BBBBBB.coveredBy, "AAAAAA");
  assert.strictEqual(db.data.ventra_accounts.BBBBBB.paidUntil.toMillis(), NOW + 20 * DAY, "queda pago hasta la fecha de la principal");
  const addC = await g.addMember(db, fakeAdmin, { groupId: gid, who: "CCCCCC" });
  assert.strictEqual(addC.ownSubscription, true, "avisa que tiene su propia suscripción");
  assert.strictEqual(db.data.ventra_accounts.CCCCCC.paidUntil.toMillis(), NOW + 40 * DAY, "no pierde sus días");
  await assert.rejects(g.addMember(db, fakeAdmin, { groupId: gid, who: "BBBBBB" }), /Ya está en este grupo/);

  // Lista desde la principal y desde otra (por defecto "any" al crearlo)
  let list = await g.listForSwitch(db, { home: "BBBBBB", current: "BBBBBB" });
  assert.strictEqual(list.canSwitch, true);
  assert.strictEqual(list.stores.length, 3);
  await g.updateGroup(db, fakeAdmin, gid, { switchFrom: "payer" }, { allowPrice: false });
  list = await g.listForSwitch(db, { home: "BBBBBB", current: "BBBBBB" });
  assert.strictEqual(list.canSwitch, false);
  assert.deepStrictEqual(list.stores, [], "desde otra cuenta no ve el resto");
  await assert.rejects(g.issueTicket(db, fakeAdmin, { home: "BBBBBB", current: "BBBBBB", to: "AAAAAA" }), /solo se cambia de comercio desde la cuenta principal/);
  // La principal metida en B (entró desde A) puede seguir a C o volver
  list = await g.listForSwitch(db, { home: "AAAAAA", current: "BBBBBB" });
  assert.strictEqual(list.canSwitch, true);

  // PIN de C: mal 5 veces traba 15 minutos
  await g.setPin(db, fakeAdmin, gid, "CCCCCC", "9876");
  await assert.rejects(g.setPin(db, fakeAdmin, gid, "CCCCCC", "12"), /de 4 a 8 números/);
  await assert.rejects(g.issueTicket(db, fakeAdmin, { home: "AAAAAA", current: "AAAAAA", to: "CCCCCC" }), /pide PIN/);
  for (let i = 4; i >= 1; i--) {
    await assert.rejects(g.issueTicket(db, fakeAdmin, { home: "AAAAAA", current: "AAAAAA", to: "CCCCCC", pin: "1111" }), new RegExp(`Te quedan ${i} intento`));
  }
  await assert.rejects(g.issueTicket(db, fakeAdmin, { home: "AAAAAA", current: "AAAAAA", to: "CCCCCC", pin: "1111" }), /quedó trabado 15 minutos/);
  await assert.rejects(g.issueTicket(db, fakeAdmin, { home: "AAAAAA", current: "AAAAAA", to: "CCCCCC", pin: "9876" }), /Probá de nuevo en 15 minutos/, "trabado aunque ahora esté bien");
  // Pasó la traba
  db.data[`${g.GROUPS}/${gid}/pin_fails`].CCCCCC.until = ts(NOW - 1000);
  const t = await g.issueTicket(db, fakeAdmin, { home: "AAAAAA", current: "AAAAAA", to: "CCCCCC", pin: "9876" });
  assert.match(t.ticket, /^[a-f0-9]{64}$/);

  // El pase sirve una vez (y una segunda enseguida solo para dar de alta la caja en la nube)
  const used = await g.consumeTicket(db, fakeAdmin, t.ticket, false);
  assert.deepStrictEqual(used, { uid: "CCCCCC", home: "AAAAAA", groupId: gid });
  assert.strictEqual(await g.consumeTicket(db, fakeAdmin, t.ticket, false), null, "segundo uso sin alta: no");
  assert.ok(await g.consumeTicket(db, fakeAdmin, t.ticket, true), "segundo uso para el alta: sí");
  assert.strictEqual(await g.consumeTicket(db, fakeAdmin, t.ticket, true), null, "tercero: no");
  assert.strictEqual(await g.consumeTicket(db, fakeAdmin, "f".repeat(64), false), null, "pase inventado");
  // Vencido
  const t2 = await g.issueTicket(db, fakeAdmin, { home: "AAAAAA", current: "AAAAAA", to: "BBBBBB" });
  const tk = Object.values(db.data.ventra_group_tickets).find((x) => x.to === "BBBBBB" && !x.usedAt);
  tk.expiresAt = ts(NOW - 1);
  assert.strictEqual(await g.consumeTicket(db, fakeAdmin, t2.ticket, false), null);
  // Sacado del grupo después de pedir el pase: no entra
  const t3 = await g.issueTicket(db, fakeAdmin, { home: "AAAAAA", current: "AAAAAA", to: "BBBBBB" });
  await g.removeMember(db, fakeAdmin, { groupId: gid, uid: "BBBBBB" });
  assert.strictEqual(await g.consumeTicket(db, fakeAdmin, t3.ticket, false), null);
  assert.strictEqual(db.data.ventra_accounts.BBBBBB.groupId, undefined);
  assert.strictEqual(db.data.ventra_accounts.BBBBBB.coveredBy, undefined);
  assert.strictEqual(db.data.ventra_accounts.BBBBBB.paidUntil.toMillis(), NOW + 20 * DAY, "conserva su fecha");
  await assert.rejects(g.removeMember(db, fakeAdmin, { groupId: gid, uid: "AAAAAA" }), /Primero sacá los otros/);

  // La principal paga un mes: las demás quedan hasta la misma fecha
  db.data.ventra_accounts.AAAAAA.paidUntil = ts(NOW + 50 * DAY);
  const n = await g.mirrorPaidUntil(db, fakeAdmin, "AAAAAA", db.data.ventra_accounts.AAAAAA);
  assert.strictEqual(n, 1);
  assert.strictEqual(db.data.ventra_accounts.CCCCCC.paidUntil.toMillis(), NOW + 50 * DAY);
  assert.strictEqual(await g.mirrorPaidUntil(db, fakeAdmin, "CCCCCC", db.data.ventra_accounts.CCCCCC), 0, "solo copia la que paga");

  // Mi cuenta nunca ve los PIN; cambiar quién paga mueve coveredBy
  const grp = await g.groupOf(db, "AAAAAA");
  const acc = g.accountView(grp, "AAAAAA");
  assert.ok(!JSON.stringify(acc).includes("salt"));
  assert.deepStrictEqual(acc.stores.map((s) => [s.uid, s.payer, s.hasPin]), [["AAAAAA", true, false], ["CCCCCC", false, true]]);
  await g.updateGroup(db, fakeAdmin, gid, { payerUid: "CCCCCC", price: 50000 }, { allowPrice: true });
  assert.strictEqual(db.data.ventra_accounts.AAAAAA.coveredBy, "CCCCCC");
  assert.strictEqual(db.data.ventra_accounts.CCCCCC.coveredBy, undefined);
  assert.strictEqual(db.data[g.GROUPS][gid].price, 50000);
  await assert.rejects(g.updateGroup(db, fakeAdmin, gid, { price: -5 }, { allowPrice: true }), /Precio inválido/);

  console.log("store-groups: ok");
})().catch((e) => { console.error(e); process.exit(1); });

// Comparten solo el pago: nadie cambia de comercio
{
  const g = require("../functions/store-groups.js");
  const grp = { members: ["AAAAAA", "BBBBBB"], payerUid: "AAAAAA", switchFrom: "none" };
  if (g.canSwitch(grp, "AAAAAA", "BBBBBB") || g.canSwitchFrom(grp, "AAAAAA")) throw new Error("none no debería dejar cambiar");
  if (!g.canSwitchFrom({ ...grp, switchFrom: "payer" }, "AAAAAA") || g.canSwitchFrom({ ...grp, switchFrom: "payer" }, "BBBBBB")) throw new Error("payer mal");
  console.log("store-groups none: ok");
}

// Otra cuenta del grupo puede suscribirse salvo que la que paga ya tenga el débito andando
{
  const g = require("../functions/store-groups.js");
  const now = Date.now();
  if (g.payerBusy({ status: "manual" }, now)) throw new Error("manual no está ocupada");
  if (!g.payerBusy({ status: "active", mpPreapprovalId: "x" }, now)) throw new Error("active sí");
  if (!g.payerBusy({ status: "pending_payment", mpPreapprovalId: "x", updatedAt: now - 60e3 }, now)) throw new Error("pagando recién sí");
  if (g.payerBusy({ status: "pending_payment", mpPreapprovalId: "x", updatedAt: now - 5 * 3600e3 }, now)) throw new Error("pendiente vieja no");
  if (g.payerBusy({ status: "cancelled", mpPreapprovalId: "x" }, now)) throw new Error("cancelada no");
  if (!g.payerBusy({ status: "pending_payment", mpPlanId: "p", updatedAt: now - 60e3 }, now)) throw new Error("pagando recién con el plan sí");
  if (g.payerBusy({ status: "active", mpPlanId: "p" }, now)) throw new Error("plan sin suscripción todavía no cobra");
  console.log("store-groups payerBusy: ok");
}
