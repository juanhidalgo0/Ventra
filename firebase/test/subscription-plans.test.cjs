// node firebase/test/subscription-plans.test.cjs
const assert = require("assert");
const sp = require("../functions/subscription-plans");

const NOW = Date.parse("2026-12-05T18:00:00Z");
const ts = (ms) => ({ toMillis: () => ms });

(async () => {
  // Cuerpo del plan: prueba gratis en días, sin correo, con la cuenta para buscarlo a mano
  const body = sp.planBody({ reason: "Ventra Full (7 días gratis)", amount: 24900, trialDays: 7, uid: "u1", backUrl: "https://ventra.store/cuenta.html?pago=1" });
  assert.deepStrictEqual(body.auto_recurring.free_trial, { frequency: 7, frequency_type: "days" });
  assert.strictEqual(body.auto_recurring.transaction_amount, 24900);
  assert.strictEqual(body.external_reference, "u1");
  assert.ok(!("payer_email" in body));
  assert.ok(!("free_trial" in sp.planBody({ reason: "x", amount: 1, trialDays: 0, uid: "u", backUrl: "b" }).auto_recurring), "sin prueba no lleva free_trial");

  // El link de MP sin activation=true
  assert.strictEqual(sp.cleanInitPoint("https://mp/x?preapproval_plan_id=1&activation=true"), "https://mp/x?preapproval_plan_id=1");
  assert.strictEqual(sp.cleanInitPoint("https://mp/x?activation=true&preapproval_plan_id=1"), "https://mp/x?preapproval_plan_id=1");

  // Reusar el link pendiente: mismo plan, monto y prueba, y de hace menos de 3 días
  const offer = sp.offerOf({ plan: "full", amount: 24900, trialDays: 7 });
  const acc = { status: "pending_payment", mpPlanId: "p1", mpPlanInitPoint: "https://mp", mpPlanOffer: offer, mpPlanAt: ts(NOW - 3600e3) };
  assert.strictEqual(sp.reusablePlan(acc, offer, NOW), true);
  assert.strictEqual(sp.reusablePlan({ ...acc, mpPlanAt: ts(NOW - 4 * 86400e3) }, offer, NOW), false, "viejo");
  assert.strictEqual(sp.reusablePlan(acc, sp.offerOf({ plan: "tienda", amount: 9900, trialDays: 7 }), NOW), false, "otro plan");
  assert.strictEqual(sp.reusablePlan(acc, sp.offerOf({ plan: "full", amount: 24900, trialDays: 30 }), NOW), false, "invitado: otra prueba");
  assert.strictEqual(sp.reusablePlan({ ...acc, status: "active" }, offer, NOW), false, "ya pagó");
  assert.strictEqual(sp.reusablePlan({}, offer, NOW), false);

  // Qué hacer con cada aviso
  assert.strictEqual(sp.subscriptionAction({}, "s1", "authorized"), "apply", "cuenta sin suscripción");
  assert.strictEqual(sp.subscriptionAction({ mpPreapprovalId: "s1" }, "s1", "cancelled"), "apply", "la suya");
  assert.strictEqual(sp.subscriptionAction({ mpPreapprovalId: "s1" }, "s2", "authorized", "authorized"), "duplicate", "segunda mientras la primera cobra");
  assert.strictEqual(sp.subscriptionAction({ mpPreapprovalId: "s1" }, "s2", "authorized", "paused"), "duplicate");
  assert.strictEqual(sp.subscriptionAction({ mpPreapprovalId: "s1" }, "s2", "authorized", "cancelled"), "apply", "volvió a suscribirse después de la baja");
  assert.strictEqual(sp.subscriptionAction({ mpPreapprovalId: "s1" }, "s2", "pending", "authorized"), "ignore", "pendiente de otra no pisa");
  assert.strictEqual(sp.subscriptionAction({ mpPreapprovalId: "s1" }, "s2", "cancelled", null), "ignore", "la repetida dada de baja no da de baja la cuenta");
  assert.strictEqual(sp.subscriptionAction({ mpIgnored: ["s2"] }, "s2", "cancelled"), "ignore", "la de la prueba rechazada");

  // La prueba ofrecida: por la suscripción (viejas) o por el plan (nuevas)
  assert.strictEqual(sp.offerMatches({ preapprovalId: "s1", days: 7 }, "s1", {}), true);
  assert.strictEqual(sp.offerMatches({ planId: "p1", days: 7 }, "s9", { preapproval_plan_id: "p1" }), true);
  assert.strictEqual(sp.offerMatches({ planId: "p1", days: 7 }, "s9", { preapproval_plan_id: "p2" }), false, "link viejo de otro plan");
  assert.strictEqual(sp.offerMatches(null, "s1", {}), false);

  assert.strictEqual(sp.payerTrialId(205110525), "mp:205110525");
  assert.strictEqual(sp.payerTrialId(null), null);

  // De qué cuenta es: external_reference o el plan
  const docs = { p1: { uid: "u1" } };
  const db = { collection: () => ({ doc: (id) => ({ get: async () => ({ exists: !!docs[id], data: () => docs[id] }) }) }) };
  assert.strictEqual(await sp.uidOfSubscription(db, { external_reference: "u0", preapproval_plan_id: "p1" }), "u0");
  assert.strictEqual(await sp.uidOfSubscription(db, { preapproval_plan_id: "p1" }), "u1");
  assert.strictEqual(await sp.uidOfSubscription(db, { preapproval_plan_id: "p9" }), null);
  assert.strictEqual(await sp.uidOfSubscription(db, {}), null);

  // Monto nuevo: la suscripción; si MP no la deja cambiar, el plan de la cuenta
  const calls = [];
  const fake = (fail) => async (url, opts) => {
    calls.push(`${opts.method} ${url.replace("https://api.mercadopago.com", "")}`);
    const bad = fail && url.includes("/preapproval/");
    return { ok: !bad, status: bad ? 400 : 200, text: async () => "{}" };
  };
  assert.strictEqual(await sp.updateAmount("t", { mpPreapprovalId: "s1", mpPlanId: "p1" }, 100, null, fake(false)), "subscription");
  assert.strictEqual(await sp.updateAmount("t", { mpPreapprovalId: "s1", mpPlanId: "p1" }, 100, null, fake(true)), "plan");
  assert.deepStrictEqual(calls.slice(-2), ["PUT /preapproval/s1", "PUT /preapproval_plan/p1"]);
  await assert.rejects(sp.updateAmount("t", { mpPreapprovalId: "s1" }, 100, null, fake(true)), "suscripción vieja sin plan: el error sigue");

  // Suscripción viva de un plan: la más nueva que cobra
  const search = async () => ({ ok: true, text: async () => JSON.stringify({ results: [
    { id: "a", status: "cancelled", date_created: "2026-12-05T10:00:00Z" },
    { id: "b", status: "authorized", date_created: "2026-12-05T11:00:00Z" },
    { id: "c", status: "pending", date_created: "2026-12-05T12:00:00Z" },
  ] }) });
  assert.strictEqual((await sp.liveSubscriptionOfPlan("t", "p1", search)).id, "b");

  // Tarjeta en la página: sale del plan, autorizada, sin pasar por el checkout de MP
  let sent = null;
  const post = async (url, opts) => { sent = { url, body: JSON.parse(opts.body) }; return { ok: true, status: 201, text: async () => JSON.stringify({ id: "s7", status: "authorized" }) }; };
  const made = await sp.subscribeWithCard("t", { planId: "p1", cardToken: "tok", email: "a@gmail.com", uid: "u1" }, post);
  assert.strictEqual(made.id, "s7");
  assert.ok(sent.url.endsWith("/preapproval"));
  assert.deepStrictEqual(sent.body, { preapproval_plan_id: "p1", card_token_id: "tok", payer_email: "a@gmail.com", external_reference: "u1", status: "authorized" });
  assert.match(sp.cardErrorMessage(new Error("MP POST /preapproval → 400 cc_rejected_insufficient_amount")), /saldo/);
  assert.match(sp.cardErrorMessage(new Error("MP → 400 Card token service not found")), /Cargala de nuevo/);
  assert.match(sp.cardErrorMessage(new Error("algo raro")), /Probá con otra/);

  console.log("subscription-plans: ok");
})().catch((e) => { console.error(e); process.exit(1); });
