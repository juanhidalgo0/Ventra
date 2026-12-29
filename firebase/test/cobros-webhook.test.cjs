// Cobros de suscripciones de punta a punta (functions/index.js): el aviso de Mercado Pago y el control
// de cada hora, contra el emulador de Firestore y con Mercado Pago simulado. Nada sale a internet.
//   firebase emulators:exec --only firestore --project demo-cobros "node test/cobros-webhook.test.cjs"
const assert = require("assert");
const path = require("path");
const FN = path.join(__dirname, "../functions");
if (!/^(127\.0\.0\.1|localhost):/.test(process.env.FIRESTORE_EMULATOR_HOST || "")) {
  console.error("Esta prueba solo corre con el emulador de Firestore (FIRESTORE_EMULATOR_HOST)");
  process.exit(1);
}
Object.assign(process.env, {
  GCLOUD_PROJECT: "demo-cobros", FIREBASE_CONFIG: JSON.stringify({ projectId: "demo-cobros" }),
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:1", // sin usuarios: los avisos al celular no se mandan
  VENTRA_MP_ACCESS_TOKEN: "tok", META_CAPI_TOKEN: "", VENTRA_RESEND_KEY: "re_prueba_1234567890abcdef",
  VENTRA_MP_CLIENT_ID: "", VENTRA_MP_CLIENT_SECRET: "", VENTRA_MP_WEBHOOK_SECRET: "",
});

// ─── Mercado Pago simulado ───
const mp = { subs: {}, charges: {}, payments: {}, prefs: 0, cancelDown: false, down: false, refundDown: false, refunds: [], cancelled: [], mails: [] };
const notFound = { status: 404, error: "not_found", message: "resource not found" };
class PreApproval {
  async get({ id }) {
    if (mp.down) throw { status: 503, message: "service unavailable" };
    if (!mp.subs[id]) throw notFound;
    return { id, ...mp.subs[id] };
  }
  async update({ id, body }) { if (mp.cancelDown) throw { status: 503, message: "service unavailable" }; mp.cancelled.push(id); Object.assign(mp.subs[id], body); return mp.subs[id]; }
}
const mpPath = require.resolve("mercadopago", { paths: [FN] });
require.cache[mpPath] = { id: mpPath, filename: mpPath, loaded: true, exports: { MercadoPagoConfig: class {}, PreApproval } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
global.fetch = async (input, opts = {}) => {
  const url = new URL(String(input));
  if (url.host === "api.resend.com") { mp.mails.push(JSON.parse(opts.body)); return json({ id: "m" + mp.mails.length }); }
  if (url.host !== "api.mercadopago.com") throw new Error("Salida no esperada a " + url.host);
  if (mp.down) return json({ message: "caído" }, 503);
  const refund = url.pathname.match(/^\/v1\/payments\/(\w+)\/refunds$/);
  if (refund) {
    mp.refunds.push({ id: refund[1], key: opts.headers["X-Idempotency-Key"] });
    return mp.refundDown ? json({ message: "caído" }, 500) : json({ id: "r1" });
  }
  const charge = url.pathname.match(/^\/authorized_payments\/(?!search)(\w+)$/);
  if (charge) return mp.charges[charge[1]] ? json(mp.charges[charge[1]]) : json(notFound, 404);
  const pay = url.pathname.match(/^\/v1\/payments\/(\d+)$/);
  if (pay) return mp.payments[pay[1]] ? json(mp.payments[pay[1]]) : json(notFound, 404);
  if (url.pathname === "/checkout/preferences") { mp.prefs++; return json({ id: "pref", init_point: "https://mp/pagar" }); }
  if (url.pathname === "/preapproval/search" && url.searchParams.get("status")) return json({ paging: { total: 1 }, results: Object.entries(mp.subs).filter(([, s]) => s.status === url.searchParams.get("status")).map(([id, s]) => ({ id, ...s })) });
  if (url.pathname === "/authorized_payments/search") return json({ results: Object.values(mp.charges).filter((c) => c.preapproval_id === url.searchParams.get("preapproval_id")) });
  if (url.pathname === "/preapproval/search") return json({ results: Object.entries(mp.subs).filter(([, s]) => s.preapproval_plan_id === url.searchParams.get("preapproval_plan_id")).map(([id, s]) => ({ id, ...s })) });
  return json(notFound, 404);
};

const fns = require(FN + "/index.js");
const admin = require(path.join(FN, "node_modules/firebase-admin"));
const db = admin.firestore();
const DAY = 864e5;
const T = (ms) => admin.firestore.Timestamp.fromMillis(ms);
const accRef = (uid) => db.collection("ventra_accounts").doc(uid);
const acc = async (uid) => (await accRef(uid).get()).data();
const plan = (uid, id) => db.collection("ventra_mp_plans").doc(id).set({ uid });
function notice(type, id) {
  return new Promise((done, fail) => {
    const res = { statusCode: 200, headersSent: false, status(c) { this.statusCode = c; return this; }, send() { this.headersSent = true; done(this.statusCode); return this; }, json() { return this.send(); }, end() { return this.send(); }, setHeader() {}, getHeader() {}, on() { return this; }, once() { return this; }, emit() {} };
    const req = { method: "POST", url: "/", path: "/", query: { type, "data.id": id }, body: { type, data: { id } }, headers: {}, header: () => "", get: () => "", on() { return this; } };
    Promise.resolve(fns.ventraMercadopagoWebhook(req, res)).catch(fail);
  });
}
// Funciones que llama la web o el admin, con la sesión simulada
let session = null;
Object.defineProperty(admin, "auth", { configurable: true, value: () => ({ verifyIdToken: async () => session, getUserByEmail: async () => { throw new Error("sin usuarios"); } }) });
function call(fn, user, body) {
  session = user;
  return new Promise((done, fail) => {
    const res = { statusCode: 200, headersSent: false, status(c) { this.statusCode = c; return this; }, json(d) { this.headersSent = true; done({ ...d, code: this.statusCode }); return this; }, send(d) { return this.json({ text: d }); }, end() { return this.json({}); }, set() { return this; }, setHeader() {}, getHeader() {}, removeHeader() {}, on() { return this; }, once() { return this; }, emit() {} };
    const headers = { authorization: "Bearer x", origin: "https://ventra.store", "content-type": "application/json" };
    const req = { method: "POST", url: "/", path: "/", query: {}, body, headers, header: (h) => headers[String(h).toLowerCase()] || "", get: (h) => headers[String(h).toLowerCase()] || "", on() { return this; } };
    Promise.resolve(fn(req, res)).catch(fail);
  });
}
const ME = { uid: "u1", email: "cliente@example.com", email_verified: true };
const BOSS = { uid: "jefe", email: require(FN + "/support").ALERT_EMAILS[0], email_verified: true };
const hourly = () => fns.ventraSubscriptionReconcile.run({ scheduleTime: new Date().toISOString() });
const charge = (id, sub, extra = {}) => ({ id, preapproval_id: sub, status: "processed", transaction_amount: 24900, date_created: new Date().toISOString(), payment: { id: "9" + id, status: "approved" }, ...extra });

let ok = 0, bad = 0;
const t = async (name, fn) => {
  Object.assign(mp, { subs: {}, charges: {}, payments: {}, prefs: 0, cancelDown: false, down: false, refundDown: false, refunds: [], cancelled: [], mails: [] });
  for (const c of await db.listCollections()) await db.recursiveDelete(c);
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 5).join("\n      ")}`); }
};

(async () => {
  await t("Mercado Pago caído: contesta 500 para que reintente, y el reintento acredita una sola vez", async () => {
    await accRef("u1").set({ plan: "full", status: "active", paidUntil: T(Date.now() + DAY), mpPreapprovalId: "s1" });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.charges["100"] = charge("100", "s1");
    mp.down = true;
    assert.strictEqual(await notice("subscription_authorized_payment", "100"), 500);
    mp.down = false;
    assert.strictEqual(await notice("subscription_authorized_payment", "100"), 200);
    const until = (await acc("u1")).paidUntil.toMillis();
    assert.ok(until > Date.now() + 28 * DAY);
    assert.strictEqual(await notice("subscription_authorized_payment", "100"), 200);
    assert.strictEqual((await acc("u1")).paidUntil.toMillis(), until);
  });

  await t("aviso de algo que no existe: se reintenta un día y después se descarta", async () => {
    assert.strictEqual(await notice("subscription_authorized_payment", "404404"), 500);
    assert.strictEqual(await notice("subscription_authorized_payment", "404404"), 500);
    await db.collection("ventra_mp_missing").doc("subscription_authorized_payment-404404").set({ firstAt: T(Date.now() - 1.1 * DAY) });
    assert.strictEqual(await notice("subscription_authorized_payment", "404404"), 200);
  });

  await t("Mercado Pago avisa antes de que el cobro se pueda consultar: el reintento lo acredita", async () => {
    await accRef("u1").set({ plan: "full", status: "active", mpPreapprovalId: "s1" });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    assert.strictEqual(await notice("subscription_authorized_payment", "100"), 500);
    mp.charges["100"] = charge("100", "s1");
    assert.strictEqual(await notice("subscription_authorized_payment", "100"), 200);
    assert.ok((await acc("u1")).paidUntil.toMillis() > Date.now() + 27 * DAY);
  });

  await t("primer cobro sin aviso, en una cuenta sin vencimiento todavía: lo encuentra el control de cada hora", async () => {
    await db.collection("ventra_config").doc("subscriptionReconcile").set({ fullSweepAt: T(Date.now()) });
    await accRef("u1").set({ plan: "full", status: "active", mpPreapprovalId: "s1" });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.charges["100"] = charge("100", "s1");
    await hourly();
    assert.ok((await acc("u1")).paidUntil.toMillis() > Date.now() + 27 * DAY);
  });

  await t("caso Limpissimo: cobro perdido y pago anotado a mano: no suma otro mes, avisa una sola vez", async () => {
    const until = Date.now() + 18 * DAY;
    await accRef("u1").set({ plan: "full", status: "active", email: "cliente@example.com", mpPreapprovalId: "s1", paidUntil: T(until) });
    await accRef("u1").collection("payments").doc("manual-1").set({ amount: 24900, months: 1, manual: true, method: "Transferencia", paidAt: T(Date.now() - 12 * DAY) });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.charges["100"] = charge("100", "s1", { date_created: new Date(Date.now() - 12 * DAY - 20 * 60000).toISOString() });
    await hourly();
    await db.collection("ventra_config").doc("subscriptionReconcile").set({ fullSweepAt: T(Date.now() - 2 * DAY) });
    await hourly();
    assert.strictEqual((await acc("u1")).paidUntil.toMillis(), until);
    assert.strictEqual(mp.mails.length, 1);
    assert.match(mp.mails[0].subject, /Revisá un cobro/);
  });

  await t("paga el mes aparte con un cobro en curso: ese cobro, si entra, se devuelve; el del mes que viene no", async () => {
    await accRef("u1").set({ plan: "full", status: "active", mpPreapprovalId: "s1", paidUntil: T(Date.now() - DAY) });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.charges["100"] = charge("100", "s1", { status: "scheduled", payment: { status: "in_process" } });
    mp.charges["200"] = charge("200", "s1", { status: "scheduled", debit_date: new Date(Date.now() + 25 * DAY).toISOString(), payment: undefined });
    mp.payments["555"] = { id: 555, status: "approved", transaction_amount: 24900, date_approved: new Date().toISOString(), external_reference: "vmonth:u1user:1" };
    await accRef("u1user").set((await acc("u1"))); await plan("u1user", "p1");
    assert.strictEqual(await notice("payment", "555"), 200);
    assert.strictEqual(await notice("payment", "555"), 200);
    let a = await acc("u1user");
    const until = a.paidUntil.toMillis();
    assert.deepStrictEqual(a.coveredCharges, ["100"]);
    mp.charges["100"] = charge("100", "s1");
    await notice("subscription_authorized_payment", "100");
    assert.strictEqual((await acc("u1user")).paidUntil.toMillis(), until);
    assert.deepStrictEqual(mp.refunds.map((r) => r.id), ["9100"]);
  });

  await t("aviso de un pago con Mercado Pago caído: 500, no se pierde", async () => {
    mp.down = true;
    assert.strictEqual(await notice("payment", "555"), 500);
  });

  await t("se devolvió o desconocieron un pago del mes ya acreditado: avisa una vez", async () => {
    await accRef("u1user").set({ plan: "full", status: "active", email: "cliente@example.com", paidUntil: T(Date.now() - DAY) });
    mp.payments["555"] = { id: 555, status: "approved", transaction_amount: 24900, date_approved: new Date().toISOString(), external_reference: "vmonth:u1user:1" };
    await notice("payment", "555");
    mp.payments["555"].status = "charged_back";
    await notice("payment", "555"); await notice("payment", "555");
    assert.strictEqual(mp.mails.length, 1);
    assert.match(mp.mails[0].subject, /Desconocieron/);
  });

  await t("segunda suscripción que no se pudo dar de baja: no se da por hecha, se reintenta", async () => {
    await accRef("u1").set({ plan: "full", status: "active", paidUntil: T(Date.now() + DAY), mpPreapprovalId: "s1" });
    await plan("u1", "p1"); await plan("u1", "p2");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.subs.s2 = { status: "authorized", preapproval_plan_id: "p2" };
    mp.cancelDown = true;
    assert.strictEqual(await notice("subscription_preapproval", "s2"), 500);
    assert.strictEqual((await acc("u1")).mpIgnored, undefined);
    mp.cancelDown = false;
    assert.strictEqual(await notice("subscription_preapproval", "s2"), 200);
    assert.strictEqual(mp.subs.s2.status, "cancelled");
  });

  await t("dos suscripciones autorizadas a la vez (doble clic): queda cobrando una sola", async () => {
    await accRef("u1").set({ plan: "full", status: "pending_payment", mpPlanId: "p1" });
    await plan("u1", "p1"); await plan("u1", "p2");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.subs.s2 = { status: "authorized", preapproval_plan_id: "p2" };
    const codes = await Promise.all([notice("subscription_preapproval", "s1"), notice("subscription_preapproval", "s2")]);
    assert.deepStrictEqual(codes, [200, 200]);
    const live = Object.entries(mp.subs).filter(([, s]) => s.status === "authorized").map(([id]) => id);
    assert.deepStrictEqual(live, [(await acc("u1")).mpPreapprovalId]);
  });

  await t("cobró una suscripción vieja: suma el mes, no cambia el estado y avisa", async () => {
    await accRef("u1").set({ plan: "full", status: "cancelled", email: "cliente@example.com", paidUntil: T(Date.now()), mpPreapprovalId: "s2" });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.charges["100"] = charge("100", "s1");
    await notice("subscription_authorized_payment", "100");
    const a = await acc("u1");
    assert.strictEqual(a.status, "cancelled");
    assert.ok(a.paidUntil.toMillis() > Date.now() + 27 * DAY);
    assert.match(mp.mails[0].subject, /cobrando de más/);
  });

  await t("la suscripción del bot no se confunde con la del plan aunque traiga la cuenta", async () => {
    const until = Date.now() + 9 * DAY;
    await accRef("u1").set({ plan: "full", status: "active", paidUntil: T(until), mpPreapprovalId: "s1" });
    await db.collection(require(FN + "/bot-billing").PLANS).doc("pbot").set({ uid: "u1", storeId: "tienda1", amount: 39900 });
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.subs.sb = { status: "authorized", preapproval_plan_id: "pbot", external_reference: "u1", auto_recurring: { transaction_amount: 39900 } };
    mp.charges["100"] = charge("100", "sb", { transaction_amount: 39900 });
    assert.strictEqual(await notice("subscription_preapproval", "sb"), 200);
    assert.strictEqual(await notice("subscription_authorized_payment", "100"), 200);
    await hourly();
    assert.deepStrictEqual([mp.cancelled, mp.mails.length, (await acc("u1")).paidUntil.toMillis()], [[], 0, until]);
    const bot = (await db.collection(require(FN + "/bot-billing").STORES).doc("tienda1").get()).data();
    assert.ok(bot.billing.paidUntil > Date.now() + 27 * DAY);
  });

  await t("Pagar este mes: si Mercado Pago ya había cobrado, se acredita y no abre otro pago", async () => {
    await accRef("u1").set({ plan: "full", status: "active", email: ME.email, paidUntil: T(Date.now() - DAY), mpPreapprovalId: "s1" });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.charges["100"] = charge("100", "s1");
    const r = await call(fns.ventraPayMonth, ME, { action: "create" });
    assert.deepStrictEqual([r.code, r.error && /ya había entrado/.test(r.error), mp.prefs], [409, true, 0]);
    assert.ok((await acc("u1")).paidUntil.toMillis() > Date.now() + 27 * DAY);
  });

  await t("Pagar este mes: vencida y sin cobros, abre Mercado Pago", async () => {
    await accRef("u1").set({ plan: "full", status: "active", email: ME.email, paidUntil: T(Date.now() - DAY), mpPreapprovalId: "s1" });
    const r = await call(fns.ventraPayMonth, ME, { action: "create" });
    assert.deepStrictEqual([r.code, r.initPoint, mp.prefs], [200, "https://mp/pagar", 1]);
  });

  await t("Reactivar el débito: vuelve a activa; vencida no deja", async () => {
    await accRef("u1").set({ plan: "full", status: "paused", email: ME.email, paidUntil: T(Date.now() + 9 * DAY), mpPreapprovalId: "s1" });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "paused", preapproval_plan_id: "p1", next_payment_date: "2027-01-09T00:00:00Z" };
    const r = await call(fns.ventraPayMonth, ME, { action: "resume" });
    assert.deepStrictEqual([r.code, r.resumed, r.nextPayment, (await acc("u1")).status], [200, true, "2027-01-09T00:00:00Z", "active"]);
    await accRef("u1").set({ status: "paused", paidUntil: T(Date.now() - DAY) }, { merge: true });
    assert.strictEqual((await call(fns.ventraPayMonth, ME, { action: "resume" })).code, 409);
  });

  await t("Registrar pago desde el admin: si MP ya cobró lo acredita y avisa; si no, suma y cubre el cobro en curso", async () => {
    await accRef("u1").set({ plan: "full", status: "active", email: ME.email, paidUntil: T(Date.now() - DAY), mpPreapprovalId: "s1" });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.charges["100"] = charge("100", "s1");
    const pay = { action: "manualPayment", uid: "u1", months: 1, amount: 24900, method: "Transferencia" };
    let r = await call(fns.ventraAdmin, BOSS, pay);
    assert.strictEqual(r.code, 409);
    assert.match(r.error, /ya le había cobrado/);
    assert.strictEqual((await accRef("u1").collection("payments").get()).size, 1);
    await accRef("u1").set({ paidUntil: T(Date.now() - DAY) }, { merge: true });
    mp.charges["101"] = charge("101", "s1", { status: "recycling", payment: { status: "rejected" } });
    r = await call(fns.ventraAdmin, BOSS, pay);
    assert.strictEqual(r.code, 200, JSON.stringify(r));
    const a = await acc("u1");
    assert.deepStrictEqual(a.coveredCharges, ["101"]);
    assert.ok(a.paidUntil.toMillis() > Date.now() + 27 * DAY);
    assert.strictEqual((await call(fns.ventraAdmin, BOSS, pay)).code, 409);
  });

  await t("control diario: encuentra una suscripción activa de una cuenta dada de baja y avisa una vez", async () => {
    await accRef("u1user").set({ plan: "full", status: "cancelled", email: "cliente@example.com", paidUntil: T(Date.now() + 9 * DAY), mpPreapprovalId: "s1" });
    await plan("u1user", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    await hourly(); await hourly();
    assert.strictEqual(mp.mails.length, 1);
    assert.match(mp.mails[0].subject, /van a cobrar de más/);
  });

  await t("segunda suscripción y Mercado Pago no dice cómo está la primera: no se reemplaza a ciegas", async () => {
    await accRef("u1").set({ plan: "full", status: "active", paidUntil: T(Date.now() + DAY), mpPreapprovalId: "s1" });
    await plan("u1", "p2");
    mp.subs.s2 = { status: "authorized", preapproval_plan_id: "p2" };
    Object.defineProperty(mp.subs, "s1", { configurable: true, enumerable: false, get() { throw { status: 503, message: "service unavailable" }; } });
    assert.strictEqual(await notice("subscription_preapproval", "s2"), 500);
    assert.strictEqual((await acc("u1")).mpPreapprovalId, "s1");
    Object.defineProperty(mp.subs, "s1", { configurable: true, enumerable: true, writable: true, value: { status: "authorized" } });
    assert.strictEqual(await notice("subscription_preapproval", "s2"), 200);
    assert.deepStrictEqual(mp.cancelled, ["s2"]);
    assert.strictEqual((await acc("u1")).mpPreapprovalId, "s1");
  });

  await t("dejó la tarjeta en la prueba sin tarjeta y el aviso no llegó: el control de cada hora la encuentra", async () => {
    const end = Date.now() + 2 * DAY;
    await accRef("u1").set({ plan: "full", status: "trial", trialNoCard: true, trialNoCardAt: T(end - 7 * DAY), trialStartedAt: T(end - 7 * DAY), trialEndsAt: T(end), paidUntil: T(end), mpPlanId: "p1", mpPlanAt: T(Date.now() - 4 * DAY), trialOffer: { planId: "p1", days: 2 } });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1", next_payment_date: new Date(end).toISOString(), date_created: new Date().toISOString() };
    await hourly();
    const a = await acc("u1");
    assert.deepStrictEqual([a.status, a.mpPreapprovalId, a.trialNoCard], ["active", "s1", undefined]);
  });

  await t("llega el cobro antes que el aviso del alta: queda enganchada y el alta tardía no pisa el mes pago", async () => {
    const end = Date.now() - DAY;
    await accRef("u1").set({ plan: "full", status: "trial", trialNoCard: true, trialNoCardAt: T(end - 7 * DAY), trialStartedAt: T(end - 7 * DAY), trialEndsAt: T(end), paidUntil: T(end), mpPlanId: "p1", mpPlanAt: T(Date.now()), trialOffer: { planId: "p1", days: 1 } });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1", next_payment_date: new Date(Date.now() + 30 * DAY).toISOString() };
    mp.charges["100"] = charge("100", "s1");
    assert.strictEqual(await notice("subscription_authorized_payment", "100"), 200);
    let a = await acc("u1");
    const until = a.paidUntil.toMillis();
    assert.ok(until > Date.now() + 27 * DAY);
    assert.deepStrictEqual([a.status, a.mpPreapprovalId, a.trialNoCard], ["active", "s1", undefined]);
    assert.strictEqual(await notice("subscription_preapproval", "s1"), 200);
    a = await acc("u1");
    assert.strictEqual(a.paidUntil.toMillis(), until);
  });

  await t("Mercado Pago pausa el débito: un solo mail, y el débito nuevo reemplaza al pausado", async () => {
    await accRef("u1").set({ plan: "full", status: "active", email: "cliente@example.com", paidUntil: T(Date.now() - DAY), mpPreapprovalId: "s1" });
    await plan("u1", "p1"); await plan("u1", "p2");
    mp.subs.s1 = { status: "paused", preapproval_plan_id: "p1", last_modified: "2026-12-19T19:02:17.425-04:00", auto_recurring: { transaction_amount: 24900 } };
    await notice("subscription_preapproval", "s1"); await notice("subscription_preapproval", "s1");
    const issues = await accRef("u1").collection("payment_issues").get();
    assert.deepStrictEqual(issues.docs.map((d) => [d.id, d.data().status, d.data().amount]), [["paused-s1-2026-12-19", "paused", 24900]]);
    assert.strictEqual((await acc("u1")).status, "paused");
    mp.subs.s2 = { status: "authorized", preapproval_plan_id: "p2" };
    assert.strictEqual(await notice("subscription_preapproval", "s2"), 200);
    await notice("subscription_preapproval", "s1"); // aviso de baja de la vieja
    const a = await acc("u1");
    assert.deepStrictEqual([mp.cancelled, a.status, a.mpPreapprovalId, a.cancelledAt], [["s1"], "active", "s2", undefined]);
  });

  await t("autorizada sin la prueba gratis: queda marcado, avisa a Ventra y el cobro suma desde el fin de la prueba", async () => {
    await accRef("u1").set({ plan: "tienda", status: "pending_payment", email: "cliente@example.com", mpPlanId: "p1", trialOffer: { planId: "p1", days: 7 } });
    await plan("u1", "p1");
    mp.subs.s3 = { status: "authorized", preapproval_plan_id: "p1", first_invoice_offset: null, next_payment_date: new Date(Date.now() + 30 * DAY).toISOString(), auto_recurring: { start_date: new Date().toISOString(), free_trial: null } };
    await notice("subscription_preapproval", "s3");
    let a = await acc("u1");
    assert.strictEqual(a.trialNotInMp, true);
    const end = a.trialEndsAt.toMillis();
    assert.ok(Math.abs(end - Date.now() - 7 * DAY) < 60e3);
    mp.charges["300"] = charge("300", "s3");
    await notice("subscription_authorized_payment", "300");
    a = await acc("u1");
    assert.ok(a.paidUntil.toMillis() >= end + 28 * DAY);
    assert.strictEqual(a.trialNotInMp, undefined);
  });

  await t("devolución que falla: se reintenta cada hora con la misma clave y sale una sola vez", async () => {
    await accRef("u1").set({ plan: "full", status: "active", paidUntil: T(Date.now() + 30 * DAY), mpPreapprovalId: "s1", coveredCharges: ["100"] });
    await plan("u1", "p1");
    mp.subs.s1 = { status: "authorized", preapproval_plan_id: "p1" };
    mp.charges["100"] = charge("100", "s1");
    mp.refundDown = true;
    assert.strictEqual(await notice("subscription_authorized_payment", "100"), 200);
    mp.refundDown = false;
    await hourly(); await hourly();
    assert.deepStrictEqual(mp.refunds.map((r) => r.key), ["covered-100", "covered-100"]);
    assert.strictEqual((await accRef("u1").collection("refunded_charges").doc("100").get()).data().refund.status, "done");
    assert.strictEqual((await acc("u1")).refundDueAt, undefined);
    assert.strictEqual(mp.mails.length, 0);
  });

  await t("devolución que nunca sale: después de 6 intentos avisa una vez y no insiste más", async () => {
    await accRef("u1").set({ plan: "full", status: "active", email: "cliente@example.com", paidUntil: T(Date.now() + 30 * DAY), refundDueAt: T(Date.now()) });
    await accRef("u1").collection("refunded_charges").doc("100").set({ amount: 24900, mpPaymentId: "9100", refund: { status: "failed", tries: 4 } });
    mp.refundDown = true;
    await hourly();
    assert.strictEqual(mp.mails.length, 0);
    await hourly();
    assert.strictEqual(mp.mails.length, 1);
    assert.match(mp.mails[0].subject, /Devolvé a mano/);
    await hourly();
    assert.deepStrictEqual([mp.refunds.length, mp.mails.length], [2, 1]);
  });

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})();
