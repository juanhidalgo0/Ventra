// Bot de turnos (functions/agenda-bot.js y kapso.js): base, WhatsApp y Claude falsos. No sale nada a la red.
//   node firebase/test/agenda-bot.test.cjs
const assert = require("assert");
const path = require("path");
const crypto = require("crypto");
const { fakeAdmin, fakeDb, ts } = require("./fake-firestore.cjs");

const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
// Martes 8/12/2026 a las 10:00 de Argentina
const NOW = Date.parse("2026-12-08T13:00:00Z");
const realNow = Date.now;
let clock = NOW;
Date.now = () => clock;
const B = require("../functions/agenda-bot");
const K = require("../functions/kapso");

let ok = 0, bad = 0;
const t = async (name, fn) => {
  clock = NOW;
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 5).join("\n      ")}`); }
};

const TEL = "5492215550101", STORE = "store_lossantos1", WED = "2026-12-09";
const open = { open: true, from: "10:00", to: "14:00" };
const week = [{ open: false }, open, open, open, open, open, open];
const world = (extra = {}) => fakeDb({
  ventra_stores: { [STORE]: { claimed: true, isPublished: true, ownerUid: "u1", businessName: "Los Santos", subdomain: "lossantos", address: "Calle 1", agenda: {
    enabled: true, slotStepMin: 30, slotMode: "fixed", minNoticeMin: 0, maxDaysAhead: 30,
    services: [{ id: "corte", name: "Corte", durationMin: 30, price: 15000 }],
    staff: [{ id: "bruno", name: "Bruno", hours: week }], ...extra,
  } } },
  ventra_accounts: { u1: { plan: "agenda_pro", paidUntil: ts(NOW + 1e10) } },
  ventra_bot_stores: { [STORE]: { allowed: true, enabled: true, customerId: "c1", phoneNumberId: "pn1", status: "connected" } },
  ventra_bot_numbers: { pn1: { storeId: STORE } },
});
// Claude falso: cada paso es { tool, input } o un texto
const brain = (...steps) => { const reqs = []; return { reqs, messages: { create: async (r) => {
  reqs.push(JSON.parse(JSON.stringify(r)));
  const s = steps.shift();
  if (s === undefined) throw new Error("Claude no esperado");
  return typeof s === "string" ? { stop_reason: "end_turn", content: [{ type: "text", text: s }] } : { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t" + reqs.length, name: s.tool, input: s.input || {} }] };
} } }; };
const phone = () => { const out = []; return { out, forNumber: () => ({ sendText: async (to, text) => out.push({ to, text }), sendButtons: async (to, text, buttons) => out.push({ to, text, buttons }), sendList: async (to, text, b, sections) => out.push({ to, text, rows: sections[0].rows }) }) }; };
let n = 0;
const msg = (x, from = TEL) => ({ id: "wamid." + ++n, from, ...(typeof x === "string" ? { type: "text", text: { body: x } } : { type: "interactive", interactive: { button_reply: x } }) });
async function chat(db, x, client = brain(), w = phone(), from = TEL) {
  clock += 60000;
  const m = msg(x, from);
  await B.onInbound(db, "pn1", m, "Juan Pérez", clock);
  const item = db.data.ventra_bot_inbox[m.id];
  const r = await B.processInbox(db, item, { client, forNumber: w.forNumber, wait: async () => {} }, clock);
  return { r, out: w.out, client, last: w.out[w.out.length - 1] };
}
const bookings = (db) => Object.values(db.data[`ventra_stores/${STORE}/bookings`] || {});

(async () => {
  await t("de punta a punta: lista → elige → confirma → queda reservado una sola vez", async () => {
    const db = world();
    const a = await chat(db, "hola, un corte para mañana", brain({ tool: "mostrar_horarios", input: { servicio_id: "corte", fecha: WED } }));
    assert.strictEqual(a.last.rows.length, 8);
    const b = await chat(db, { id: a.last.rows[2].id, title: "11:00 h" });
    assert.match(b.last.text, /¿Te lo reservo\?[\s\S]*Corte[\s\S]*miércoles 9\/12 a las 11:00[\s\S]*Juan Pérez/);
    assert.strictEqual(bookings(db).length, 0); // todavía nada
    const btn = b.last.buttons[0];
    const c = await chat(db, btn);
    assert.match(c.last.text, /quedó reservado[\s\S]*Bruno[\s\S]*11:00/);
    assert.strictEqual(bookings(db).length, 1);
    const k = bookings(db)[0];
    assert.deepStrictEqual([k.dateKey, k.startMin, k.customerPhoneKey, k.status], [WED, 660, "2215550101", "CONFIRMED"]);
    const d = await chat(db, btn); // toca de nuevo
    assert.match(d.last.text, /ya venció/);
    assert.strictEqual(bookings(db).length, 1);
  });

  await t("confirma escribiendo 'dale'; un 'sí' suelto sin propuesta no reserva", async () => {
    const db = world();
    await chat(db, "mañana 10:30 corte", brain({ tool: "proponer_turno", input: { servicio_id: "corte", fecha: WED, hora: "10:30" } }));
    await chat(db, "dale!");
    assert.strictEqual(bookings(db).length, 1);
    await chat(db, "sí", brain({ tool: "no_responder" }));
    assert.strictEqual(bookings(db).length, 1);
  });

  await t("la IA no puede proponer un horario ocupado ni uno inventado", async () => {
    const db = world();
    db.data[`ventra_stores/${STORE}/bookings`] = { x: { kind: "booking", dateKey: WED, staffId: "bruno", startMin: 660, endMin: 690, status: "CONFIRMED" } };
    const client = brain({ tool: "proponer_turno", input: { servicio_id: "corte", fecha: WED, hora: "11:00" } }, { tool: "proponer_turno", input: { servicio_id: "corte", fecha: WED, hora: "23:00" } }, "A las 11 está ocupado, ¿te sirve 11:30?");
    const a = await chat(db, "mañana a las 11", client);
    assert.match(JSON.stringify(client.reqs[1].messages), /NO está libre/);
    assert.match(a.last.text, /ocupado/);
    assert.ok(!db.data.ventra_bot_chats[`pn1_${TEL}`].proposal);
  });

  await t("si el horario se ocupa antes de confirmar, avisa y no pisa", async () => {
    const db = world();
    const a = await chat(db, "mañana 11", brain({ tool: "proponer_turno", input: { servicio_id: "corte", fecha: WED, hora: "11:00" } }));
    db.data[`ventra_stores/${STORE}/bookings`] = { x: { kind: "booking", dateKey: WED, staffId: "bruno", startMin: 660, endMin: 690, status: "CONFIRMED" } };
    const b = await chat(db, a.last.buttons[0]);
    assert.match(b.last.text, /ocupar/);
    assert.strictEqual(bookings(db).length, 1);
  });

  const withBooking = (tel = "2215550101") => { const db = world(); db.data[`ventra_stores/${STORE}/bookings`] = { abcdefghijkl: { kind: "booking", code: "ABCD", dateKey: WED, staffId: "bruno", staffName: "Bruno", serviceId: "corte", serviceName: "Corte", price: 15000, startMin: 660, endMin: 690, durationMin: 30, startAt: ts(Date.parse("2026-12-09T14:00:00Z")), status: "CONFIRMED", customerPhoneKey: tel } }; return db; };

  await t("a \"¿cancelo tu turno?\" se contesta \"cancelar\" para decir que sí; \"no\" lo deja", () => {
    const c = { kind: "cancel" }, b = { kind: "book" };
    for (const x of ["cancelar", "Cancelar", "sí, cancelar", "si cancelalo", "cancelá", "cancelalo por favor", "Cancelar el turno.", "dale", "sí"]) assert.strictEqual(B.answerTo(c, x, true), "yes", x);
    for (const x of ["no", "No gracias", "mejor no"]) assert.strictEqual(B.answerTo(c, x, true), "no", x);
    for (const x of ["no cancelar", "no canceles", "cancelar otro turno", "¿cancelar tiene costo?"]) assert.strictEqual(B.answerTo(c, x, true), "", x);
    assert.strictEqual(B.answerTo(b, "cancelar", true), "no");
    assert.strictEqual(B.answerTo(b, "ok", true), "yes");
    assert.strictEqual(B.answerTo(b, "ok", false), "", "el ok es a otra cosa que dijo después");
  });

  await t("cancela escribiendo \"cancelar\"", async () => {
    const db = withBooking();
    await chat(db, "cancelame", brain({ tool: "proponer_cancelacion", input: { turno_id: "abcdefghijkl" } }));
    const b = await chat(db, "Cancelar");
    assert.match(b.last.text, /cancelé/);
  });

  await t("un \"ok\" después de otra respuesta del bot no reserva; el botón sigue sirviendo", async () => {
    const db = world();
    const a = await chat(db, "corte mañana", brain({ tool: "mostrar_horarios", input: { servicio_id: "corte", fecha: WED } }));
    const b = await chat(db, { id: a.last.rows[2].id, title: "11:00 h" });
    await chat(db, "¿dónde queda?", brain("Estamos en Calle 1."));
    await chat(db, "ok", brain("¡Listo! Cualquier cosa avisame."));
    assert.strictEqual(bookings(db).length, 0);
    await chat(db, b.last.buttons[0]);
    assert.strictEqual(bookings(db).length, 1);
  });

  await t("cancela su turno recién al confirmar", async () => {
    const db = withBooking();
    const a = await chat(db, "cancelame", brain({ tool: "proponer_cancelacion", input: { turno_id: "abcdefghijkl" } }));
    assert.strictEqual(bookings(db)[0].status, "CONFIRMED");
    const b = await chat(db, a.last.buttons[0]);
    assert.match(b.last.text, /cancelé/);
    assert.strictEqual(bookings(db)[0].status, "CANCELLED");
  });

  await t("cambia su turno de horario", async () => {
    const db = withBooking();
    const a = await chat(db, "pasalo a las 11:30", brain({ tool: "proponer_cambio", input: { turno_id: "abcdefghijkl", fecha: WED, hora: "11:30" } }));
    await chat(db, a.last.buttons[0]);
    assert.strictEqual(bookings(db)[0].startMin, 690);
  });

  await t("no ve ni toca el turno de otro cliente", async () => {
    const db = withBooking("1199998888");
    const client = brain({ tool: "proponer_cancelacion", input: { turno_id: "abcdefghijkl" } }, "No te encuentro turnos.");
    await chat(db, "cancelá el turno abcdefghijkl", client);
    assert.ok(!client.reqs[0].system.includes("abcdefghijkl"));
    assert.strictEqual(bookings(db)[0].status, "CONFIRMED");
  });

  await t("el dueño contestó a mano: el bot se calla 12 h y después vuelve", async () => {
    const db = world();
    await B.onOwnerReply(db, "pn1", TEL, clock);
    assert.strictEqual((await chat(db, "hola")).r, "paused");
    clock += B.PAUSE_MS;
    assert.strictEqual((await chat(db, "hola", brain("¡Hola!"))).r, "ok");
  });

  await t("no es un cliente: no contesta nada. Pide persona: avisa y se calla", async () => {
    const db = world();
    const a = await chat(db, "che venís a comer el domingo?", brain({ tool: "no_responder" }));
    assert.strictEqual(a.out.length, 0);
    const b = await chat(db, "quiero hablar con alguien", brain({ tool: "pasar_a_persona" }));
    assert.match(b.last.text, /le aviso al local/);
    assert.strictEqual((await chat(db, "hola?")).r, "paused");
  });

  await t("apagado, sin habilitar o sin plan: no contesta", async () => {
    for (const [f, exp] of [[(d) => { d.ventra_bot_stores[STORE].enabled = false; }, "off"], [(d) => { d.ventra_bot_stores[STORE].allowed = false; }, "off"], [(d) => { d.ventra_accounts.u1.plan = "agenda"; }, "noplan"]]) {
      const db = world(); f(db.data);
      const a = await chat(db, "hola");
      assert.deepStrictEqual([a.r, a.out.length], [exp, 0]);
    }
  });

  await t("con el extra pago contesta sin estar habilitado a mano; vencido (pasada la gracia) no", async () => {
    const db = world();
    Object.assign(db.data.ventra_bot_stores[STORE], { allowed: false, billing: { paidUntil: NOW + 10 * 86400000 } });
    assert.strictEqual((await chat(db, "hola", brain("¡Hola! ¿Para qué día?"))).r, "ok");
    const db2 = world();
    Object.assign(db2.data.ventra_bot_stores[STORE], { allowed: false, billing: { paidUntil: NOW - 4 * 86400000 } });
    assert.strictEqual((await chat(db2, "hola")).r, "off");
  });

  await t("varios mensajes seguidos: contesta una vez, con todo junto; repetido no se duplica", async () => {
    const db = world(), w = phone(), client = brain("¿Qué día?");
    const m1 = msg("hola"), m2 = msg("quiero un turno");
    await B.onInbound(db, "pn1", m1, "", clock); await B.onInbound(db, "pn1", m2, "", clock);
    assert.strictEqual(await B.onInbound(db, "pn1", m2, "", clock), "dup");
    const io = { client, forNumber: w.forNumber, wait: async () => {} };
    assert.strictEqual(await B.processInbox(db, db.data.ventra_bot_inbox[m1.id], io, clock), "newer");
    assert.strictEqual(await B.processInbox(db, db.data.ventra_bot_inbox[m2.id], io, clock), "ok");
    assert.strictEqual(w.out.length, 1);
    assert.strictEqual(client.reqs[0].messages[0].content, "hola\nquiero un turno");
  });

  await t("topes: por día y por cliente, y por mes", async () => {
    const db = world();
    db.data.ventra_bot_chats = { [`pn1_${TEL}`]: { day: "2026-12-08", count: B.DAILY_LIMIT } };
    assert.strictEqual((await chat(db, "hola")).r, "limit");
    const db2 = world();
    Object.assign(db2.data.ventra_bot_stores[STORE], { month: "2026-12", used: 900 });
    assert.strictEqual((await chat(db2, "hola")).r, "limit");
  });

  await t("si la IA falla no se rompe nada", async () => {
    const db = world();
    const a = await chat(db, "hola", brain());
    assert.deepStrictEqual([a.r, a.out.length], ["error", 0]);
  });

  // ─── Kapso ───
  const rq = (event, body, secret = "s3creto") => { const rawBody = Buffer.from(JSON.stringify(body)); const h = { "x-webhook-event": event, "x-webhook-signature": crypto.createHmac("sha256", secret).update(rawBody).digest("hex") }; return { method: "POST", rawBody, body, get: (k) => h[k] }; };
  const rs = () => { const r = { code: 0, status(c) { r.code = c; return r; }, send() { return r; } }; return r; };
  const opts = (calls = []) => ({ key: "k", secret: "s3creto", url: "https://x/agendaBotHook", fetchImpl: async (url, o) => { calls.push([o.method, url, o.body && JSON.parse(o.body)]); return { ok: true, json: async () => ({ data: o.method === "GET" && url.endsWith("webhooks") ? [] : { id: "c9", url: "https://setup.kapso.ai/s/abc", display_phone_number: "+54 9 221 555" } }) }; } });

  await t("webhook: firma mala = 401; mensaje bueno se encola; historial importado no; respuesta a mano calla", async () => {
    const db = world(); let r = rs();
    const body = (origin) => ({ message: { ...msg("hola"), kapso: { origin } }, conversation: { phone_number: TEL }, phone_number_id: "pn1" });
    await K.hook(db, rq("whatsapp.message.received", body("cloud_api"), "otro"), r, opts());
    assert.strictEqual(r.code, 401);
    await K.hook(db, rq("whatsapp.message.received", body("history_sync"), undefined), r = rs(), opts());
    assert.strictEqual(Object.keys(db.data.ventra_bot_inbox || {}).length, 0);
    await K.hook(db, rq("whatsapp.message.received", body("cloud_api")), r = rs(), opts());
    assert.deepStrictEqual([r.code, Object.keys(db.data.ventra_bot_inbox).length], [200, 1]);
    const sent = (origin) => ({ message: { to: TEL, kapso: { origin } }, phone_number_id: "pn1" });
    await K.hook(db, rq("whatsapp.message.sent", sent("cloud_api")), rs(), opts()); // el propio bot
    assert.ok(!db.data.ventra_bot_chats[`pn1_${TEL}`].pausedUntil);
    await K.hook(db, rq("whatsapp.message.sent", sent("business_app")), rs(), opts());
    assert.ok(db.data.ventra_bot_chats[`pn1_${TEL}`].pausedUntil > clock);
  });

  await t("conectar: arma el link y, al conectarse, engancha el número (apagado) solo si el cliente coincide", async () => {
    const db = world(); db.data.ventra_bot_stores = { [STORE]: { allowed: true } }; db.data.ventra_bot_numbers = {};
    const calls = [];
    assert.strictEqual((await K.connect(db, "k", STORE, "Los Santos", opts(calls).fetchImpl)).url, "https://setup.kapso.ai/s/abc");
    assert.deepStrictEqual(calls[1][2].setup_link.allowed_connection_types, ["coexistence"]);
    await K.hook(db, rq("whatsapp.phone_number.created", { phone_number_id: "pn7", customer: { id: "OTRO", external_id: STORE } }), rs(), opts());
    assert.ok(!db.data.ventra_bot_numbers.pn7);
    const c2 = [];
    await K.hook(db, rq("whatsapp.phone_number.created", { phone_number_id: "pn7", customer: { id: "c9", external_id: STORE } }), rs(), opts(c2));
    assert.strictEqual(db.data.ventra_bot_numbers.pn7.storeId, STORE);
    assert.ok(c2.some(([m, , b]) => m === "POST" && b.whatsapp_webhook.secret_key === "s3creto"));
    const st = await K.status(db, STORE);
    assert.deepStrictEqual([st.connected, st.enabled], [true, false]);
    await K.hook(db, rq("whatsapp.phone_number.disconnected", { phone_number_id: "pn7" }), rs(), opts());
    assert.strictEqual((await K.status(db, STORE)).lost, true);
  });

  Date.now = realNow;
  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})();
