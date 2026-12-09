// Emails de la agenda al cliente (functions/agenda-emails.js) con una base falsa en memoria y Resend simulado. No toca la nube.
//   node firebase/test/agenda-emails.test.cjs        (con --html <carpeta> escribe los emails ahí para verlos)
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { fakeAdmin, fakeDb, ts } = require("./fake-firestore.cjs");

const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeAdmin.firestore } };
const E = require("../functions/agenda-emails");
const P = require("../functions/agenda-pro");

// Resend simulado: guarda lo que se mandó; fail = true hace fallar el próximo
const sent = [];
let fail = false;
global.fetch = async (url, opt) => {
  if (fail) { fail = false; return { ok: false, status: 500, json: async () => ({ message: "caído" }) }; }
  sent.push(JSON.parse(opt.body));
  return { ok: true, status: 200, json: async () => ({ id: "em_" + sent.length }) };
};
const KEY = "re_test";

let ok = 0, bad = 0;
const t = async (name, fn) => {
  sent.length = 0;
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.stack.split("\n").slice(0, 3).join("\n      ")}`); }
};

// Martes 8/12/2026 a las 10:00 de Argentina
const NOW = Date.parse("2026-12-08T13:00:00Z");
const store = (extra = {}) => ({
  ownerUid: "u1", subdomain: "lossantos", businessName: "Los Santos <Barbería>", brandColor: "#B8860B", address: "Calle 7 nro 1234, La Plata",
  whatsappNumber: "221 555 0000",
  agenda: { enabled: true, kind: "barberia", reviewUrl: "https://g.page/r/abc123/review", staff: [{ id: "bruno", name: "Bruno Díaz" }], ...(extra.agenda || {}) },
  ...extra, ...(extra.agenda ? { agenda: { enabled: true, kind: "barberia", reviewUrl: "https://g.page/r/abc123/review", staff: [{ id: "bruno", name: "Bruno Díaz" }], ...extra.agenda } } : {}),
});
const booking = (extra = {}) => ({
  kind: "booking", dateKey: "2026-12-09", startMin: 18 * 60, endMin: 18 * 60 + 45, status: "CONFIRMED", staffId: "bruno", staffName: "Bruno Díaz",
  serviceId: "corte", serviceName: "Corte y barba", price: 15000, customerName: "Juan <b>Pérez</b>", customerPhone: "221 555 0101",
  customerEmail: "juan@gmail.com", code: "AB12", shortCode: "x7k2m9pq", ...extra,
});

(async () => {
  await t("pickEmail: qué email sale con cada cambio del turno", () => {
    const k = (b, a) => (E.pickEmail(b, a) || {}).kind || null;
    assert.strictEqual(k(null, booking()), "confirmed");
    assert.strictEqual(k(null, booking({ status: "PENDING" })), "requested");
    assert.strictEqual(k(null, booking({ status: "AWAITING_PAYMENT" })), null);
    assert.strictEqual(k(booking({ status: "PENDING" }), booking()), "confirmed");
    assert.strictEqual(k(booking({ status: "AWAITING_PAYMENT" }), booking({ deposit: { status: "paid", amount: 5000 } })), "confirmed");
    assert.strictEqual(k(booking(), booking({ startMin: 19 * 60 })), "moved");
    assert.strictEqual(E.pickEmail(booking(), booking({ startMin: 19 * 60 })).key, "moved_2026-12-09_1140");
    assert.strictEqual(k(booking(), booking({ status: "CANCELLED", cancelledBy: "client" })), "cancelled");
    assert.strictEqual(k(booking({ status: "AWAITING_PAYMENT" }), booking({ status: "CANCELLED", cancelledBy: "expired" })), "expired");
    assert.strictEqual(k(booking({ status: "AWAITING_PAYMENT" }), booking({ status: "CANCELLED", cancelledBy: "unpaid" })), null); // se fue solo del pago
    assert.strictEqual(k(booking(), booking({ status: "NO_SHOW" })), "noshow");
    assert.strictEqual(k(booking({ dateKey: "2020-01-02" }), booking({ dateKey: "2020-01-02", status: "DONE" })), null); // uno viejo que se marca tarde no manda nada
    assert.strictEqual(k(booking({ dateKey: "2099-01-02" }), booking({ dateKey: "2099-01-02", status: "DONE" })), "thanks");
    assert.strictEqual(k(booking({ status: "DONE" }), booking({ status: "CONFIRMED" })), null); // deshacer "atendido" no reenvía
    assert.strictEqual(k(null, booking({ customerEmail: "" })), null);
    assert.strictEqual(k(null, booking({ customerEmail: "no-es-email" })), null);
    assert.strictEqual(k(null, { kind: "block", status: "CONFIRMED", customerEmail: "a@b.co" }), null);
  });

  const html = {};
  await t("emailFor: todos los tipos, con el nombre del comercio escapado y sin teléfono del cliente", () => {
    const s = store(), b = { ...booking({ deposit: { status: "paid", amount: 5000 } }), id: "b1" };
    const opts = { nowMs: NOW, before: booking({ startMin: 17 * 60 }), link: "https://ventra.store/lossantos/turnos?s=corte#x", reviewUrl: s.agenda.reviewUrl,
      unsub: "https://x/baja?t=1", offer: { dateKey: "2026-12-09", startMin: 17 * 60, staffName: "Bruno Díaz" } };
    for (const kind of ["confirmed", "requested", "moved", "cancelled", "expired", "noshow", "review", "waitlistOffer", "comeback"]) {
      const m = E.emailFor(kind, { ...b, cancelledBy: "client" }, s, opts);
      html[kind] = m;
      assert.ok(m.subject && m.html && m.text, kind);
      assert.ok(!m.html.includes("<Barbería>") && m.html.includes("Los Santos &lt;Barbería&gt;"), `${kind}: nombre escapado`);
      assert.ok(!m.html.includes("<b>Pérez</b>"), `${kind}: nombre del cliente escapado`);
      assert.ok(!m.html.includes("555 0101"), `${kind}: nunca el teléfono del cliente`);
      assert.ok(m.html.includes("#B8860B"), `${kind}: color del comercio`);
    }
    assert.ok(html.confirmed.ics && html.moved.ics && !html.cancelled.ics);
    assert.ok(html.confirmed.html.includes("lossantos/turno/x7k2m9pq"), "link corto para ver o cancelar");
    assert.ok(html.confirmed.text.includes("seña de $"), "dice la seña");
    assert.ok(html.moved.html.includes("17:00") && html.moved.html.includes("18:00"));
    assert.ok(html.review.html.includes("g.page/r/abc123/review") && !html.review.html.includes("wa.me"), "reseña: solo Google");
    assert.ok(html.comeback.html.includes("baja?t=1") && !html.confirmed.html.includes("No quiero recibir"), "baja solo en marketing");
    assert.ok(E.emailFor("cancelled", { ...b, cancelledBy: "owner", deposit: { status: "paid", amount: 5000, refundNeeded: true } }, s, opts).text.includes("te lo devuelve"));
  });

  await t("onBookingWritten: manda una sola vez, respeta el apagado y libera si falla", async () => {
    const db = fakeDb({ ventra_stores: { s1: store() }, "ventra_stores/s1/bookings": { b1: booking() } });
    const tracked = [];
    const usage = { track: (uid, x) => tracked.push([uid, x]) };
    assert.strictEqual(await E.onBookingWritten(db, "s1", "b1", null, booking(), { apiKey: KEY, usage, nowMs: NOW }), "confirmed");
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0].to[0], "juan@gmail.com");
    assert.ok(/vía Ventra <turnos@ventra\.store>$/.test(sent[0].from) && !sent[0].from.includes("<Barb"), "remitente limpio");
    assert.strictEqual(sent[0].attachments[0].filename, "turno.ics");
    assert.deepStrictEqual(tracked, [["u1", { emailReminders: 1 }]]);
    assert.ok(db.data["ventra_stores/s1/bookings"].b1.emails.confirmed);
    // El mismo cambio otra vez (reintento del disparador): no se repite
    assert.strictEqual(await E.onBookingWritten(db, "s1", "b1", null, booking(), { apiKey: KEY, usage, nowMs: NOW }), null);
    assert.strictEqual(sent.length, 1);
    // Cambio de horario dos veces a horarios distintos: dos emails
    assert.strictEqual(await E.onBookingWritten(db, "s1", "b1", booking(), booking({ startMin: 1140 }), { apiKey: KEY, nowMs: NOW }), "moved");
    assert.strictEqual(await E.onBookingWritten(db, "s1", "b1", booking({ startMin: 1140 }), booking({ startMin: 1200 }), { apiKey: KEY, nowMs: NOW }), "moved");
    assert.strictEqual(sent.length, 3);
    // Si Resend falla, se libera para reintentar
    fail = true;
    assert.strictEqual(await E.onBookingWritten(db, "s1", "b1", booking(), booking({ status: "NO_SHOW" }), { apiKey: KEY, nowMs: NOW }), null);
    assert.ok(!db.data["ventra_stores/s1/bookings"].b1.emails.noshow);
    assert.strictEqual(await E.onBookingWritten(db, "s1", "b1", booking(), booking({ status: "NO_SHOW" }), { apiKey: KEY, nowMs: NOW }), "noshow");
    // Sin clave de Resend o con los avisos apagados: nada
    assert.strictEqual(await E.onBookingWritten(db, "s1", "b1", null, booking(), { apiKey: "", nowMs: NOW }), null);
    const off = fakeDb({ ventra_stores: { s1: store({ agenda: { emails: { booking: false } } }) }, "ventra_stores/s1/bookings": { b1: booking() } });
    assert.strictEqual(await E.onBookingWritten(off, "s1", "b1", null, booking(), { apiKey: KEY, nowMs: NOW }), null);
    // Turno fijo: los de la serie después del primero vienen con emails.confirmed (createSeries quiet)
    const q = fakeDb({ ventra_stores: { s1: store() }, "ventra_stores/s1/bookings": { b2: booking({ emails: { confirmed: true } }) } });
    assert.strictEqual(await E.onBookingWritten(q, "s1", "b2", null, booking({ emails: { confirmed: true } }), { apiKey: KEY, nowMs: NOW }), null);
  });

  await t("dueReviews: 2 h después del turno atendido, el mismo día o el siguiente, nunca de noche", () => {
    const done = (endMin, extra = {}) => ({ ...booking({ dateKey: "2026-12-08", status: "DONE", startMin: endMin - 45, endMin }), id: "d" + endMin, ...extra });
    const list = [done(7 * 60 + 45), done(8 * 60 + 30), done(7 * 60, { status: "CONFIRMED" }), done(7 * 60, { status: "CONFIRMED", payment: { amount: 1 } }), done(7 * 60, { emails: { review: true } })];
    assert.deepStrictEqual(E.dueReviews(list, NOW).map((b) => b.id), ["d465", "d420"]);
    assert.deepStrictEqual(E.dueReviews(list, Date.parse("2026-12-09T02:00:00Z")), [], "23 hs: no se manda");
    assert.deepStrictEqual(E.dueReviews([done(7 * 60 + 45, { dateKey: "2026-12-06" })], NOW), [], "de hace días: no");
  });

  await t("reviewRun: pide la reseña una vez cada 90 días por cliente y solo con link de Google", async () => {
    const doneB = (id, extra = {}) => booking({ dateKey: "2026-12-08", status: "DONE", startMin: 420, endMin: 465, ...extra });
    const db = fakeDb({
      ventra_stores: { s1: store(), s2: store({ agenda: { reviewUrl: "https://mi-sitio.com/resenas" } }), s3: store({ agenda: { emails: { review: false } } }) },
      "ventra_stores/s1/bookings": { a: doneB("a"), b: doneB("b", { customerName: "Ana", customerPhone: "221 555 0202", customerEmail: "ana@gmail.com" }) },
      "ventra_stores/s1/agenda_clients": { p2215550202: { reviewAskedAt: ts(NOW - 10 * 86400000) } },
      "ventra_stores/s2/bookings": { c: doneB("c") }, "ventra_stores/s3/bookings": { d: doneB("d") },
    });
    const r = await E.reviewRun(db, { apiKey: KEY, nowMs: NOW });
    assert.strictEqual(r.sent, 1, JSON.stringify(sent.map((x) => x.to)));
    assert.strictEqual(sent[0].to[0], "juan@gmail.com");
    assert.ok(sent[0].subject.includes("Bruno"));
    assert.ok(db.data["ventra_stores/s1/bookings"].b.emails.review, "a Ana se la marca igual, sin mandarle");
    const r2 = await E.reviewRun(db, { apiKey: KEY, nowMs: NOW + 15 * 60000 });
    assert.strictEqual(r2.sent, 0, "no se repite");
  });

  await t("Baja de marketing: link firmado, guarda la baja y el 'te toca' ya no sale", async () => {
    const db = fakeDb({ ventra_stores: { s1: store() } });
    const link = E.unsubLink("secreto", "s1", "Juan@Gmail.com");
    const q = Object.fromEntries(new URL(link).searchParams);
    let out = null;
    const res = { status: () => res, set: () => res, send: (h) => { out = h; return res; } };
    await E.handleUnsub(db, { query: { ...q, t: q.t.slice(0, -1) + (q.t.endsWith("A") ? "B" : "A") } }, res, { secret: "secreto" });
    assert.ok(out.includes("no es válido"));
    assert.ok(!db.data["ventra_stores/s1/agenda_unsubs"]);
    await E.handleUnsub(db, { query: q }, res, { secret: "secreto" });
    assert.ok(out.includes("no te mandamos más avisos"));
    const c = { name: "Juan", email: "juan@gmail.com", lastStaffId: "bruno" };
    assert.strictEqual(await E.sendComeback(db, KEY, "secreto", "s1", store(), c, "https://link"), false);
    assert.strictEqual(await E.sendComeback(db, KEY, "secreto", "s1", store(), { ...c, email: "otro@gmail.com" }, "https://link"), true);
    assert.ok(sent[0].headers["List-Unsubscribe"].includes("agendaEmailBaja"));
    assert.ok(sent[0].html.includes("Bruno Díaz"));
  });

  await t("comebackRun: sin la plantilla de WhatsApp, el 'te toca' sale por email y queda marcado", async () => {
    const db = fakeDb({
      ventra_stores: { s1: store({ agenda: { comeback: { auto: true } } }) },
      "ventra_stores/s1/agenda_clients": {
        k1: { name: "Juan", phone: "221 555 0101", email: "juan@gmail.com", rhythmDays: 21, dueDate: "2026-12-07", lastStaffId: "bruno", lastServiceId: "corte" },
        k2: { name: "Sin email", phone: "221 555 0303", rhythmDays: 21, dueDate: "2026-12-07" },
      },
    });
    const io = { emailComeback: (storeId, st, c, link) => E.sendComeback(db, KEY, "secreto", storeId, st, c, link, NOW) };
    const r = await P.comebackRun(db, "", io, NOW);
    assert.strictEqual(r.sent, 1);
    assert.strictEqual(db.data["ventra_stores/s1/agenda_clients"].k1.dueNotifiedBy, "email");
    assert.ok(!db.data["ventra_stores/s1/agenda_clients"].k2.dueNotifiedBy);
    assert.deepStrictEqual(await P.comebackRun(db, "", {}, NOW), { sent: 0, skipped: "plantilla sin aprobar" });
  });

  await t("Lista de espera: el lugar libre también sale por email si lo dejó", async () => {
    const offer = { entry: { name: "Juan", email: "juan@gmail.com", dateKey: "2026-12-09" }, store: store(), service: { name: "Corte" }, staff: { name: "Bruno Díaz" }, startMin: 17 * 60, link: "https://ventra.store/lossantos/turnos?d=2026-12-09" };
    assert.strictEqual(await E.sendWaitlistOffer(KEY, offer, NOW), true);
    assert.ok(sent[0].subject.includes("17:00"));
    assert.strictEqual(await E.sendWaitlistOffer(KEY, { ...offer, entry: { ...offer.entry, email: "" } }, NOW), false);
  });

  await t("Notificación corta, remitente, respuestas y botones de cambiar y cancelar", async () => {
    const R = require("../functions/email-reminders"), am = require("../functions/agenda-mail");
    const s = store(), b = { ...booking(), id: "b1" };
    const m = E.emailFor("confirmed", b, s, { nowMs: NOW });
    assert.strictEqual(m.subject, "Turno confirmado: mañana 18:00 hs");
    assert.ok(/opacity:0">Corte y barba con Bruno D[^<]{300,}<\/div>/.test(m.html), "relleno después del texto corto");
    assert.strictEqual(m.html.split("miércoles 9 de diciembre").length, 2, "la fecha una sola vez");
    assert.ok(m.html.includes("x7k2m9pq?hacer=cambiar") && m.html.includes("x7k2m9pq?hacer=cancelar") && m.html.includes("Cómo llegar") && m.html.includes("15.000"));
    assert.ok(!m.text.includes("847") && m.text.includes("No respondas"));
    const r = R.emailFor(b, s, NOW);
    assert.ok(r.html.includes("hacer=cancelar") && r.html.includes("&#847;"));
    assert.strictEqual(am.actionLink("https://x/y#turno=a.b", "cambiar"), "https://x/y?hacer=cambiar#turno=a.b");
    assert.strictEqual(am.fromFor({ businessName: "Ventra" }), "Ventra <turnos@ventra.store>");
    assert.deepStrictEqual(am.replyFields({ agenda: { replyEmail: "a@b.com, c@d.com" } }), {});
    const s2 = store({ agenda: { replyEmail: "Local@gmail.com" } });
    const db = fakeDb({ ventra_stores: { s1: s2 }, "ventra_stores/s1/bookings": { b1: booking() } });
    await E.onBookingWritten(db, "s1", "b1", null, booking(), { apiKey: KEY, nowMs: NOW });
    assert.strictEqual(sent[0].reply_to, "local@gmail.com");
    assert.ok(!sent[0].html.includes("No respondas"));
    for (const ig of ["@lossantos.barber", "https://www.instagram.com/lossantos.barber/?hl=es", "lossantos.barber"]) assert.strictEqual(am.igOf({ instagram: ig }), "lossantos.barber");
    assert.strictEqual(am.igOf({ instagram: '"><b>x' }), "");
    const sig = { ...s, instagram: "@lossantos.barber" };
    assert.ok(E.emailFor("confirmed", b, sig, { nowMs: NOW }).html.includes("instagram.com/lossantos.barber") && R.emailFor(b, sig, NOW).html.includes("instagram.com/lossantos.barber"));
    assert.ok(!E.emailFor("review", b, sig, { nowMs: NOW, reviewUrl: "https://g.page/r/a" }).html.includes("instagram.com"), "la reseña no distrae con Instagram");
    assert.ok(!m.html.includes("instagram.com"));
  });

  await t("Corregir el email: se guarda, se reenvía a la dirección nueva, con tope y solo con el código", async () => {
    const A = require("../functions/agenda");
    const id = "bookingid1234";
    const db = fakeDb({ ventra_stores: { tienda1: store() }, "ventra_stores/tienda1/bookings": { [id]: booking({ customerEmail: "juaan@gmail.com", startAt: ts(Date.now() + 864e5), emails: { confirmed: ts(1) }, emailBounce: { email: "juaan@gmail.com" } }) } });
    const bk = () => db.data["ventra_stores/tienda1/bookings"][id];
    const call = async (body) => { const r = {}; const res = { status: (c) => { r.code = c; return res; }, json: (j) => { r.body = j; return res; } }; await A.manage(db, { method: "POST", body: { storeId: "tienda1", id, code: "AB12", action: "email", ...body } }, res); return r; };
    assert.strictEqual((await call({ email: "x" })).code, 400);
    assert.strictEqual((await call({ email: "a@b.com", code: "ZZ99" })).code, 404);
    const before = { ...bk() };
    assert.strictEqual((await call({ email: "Juan@gmail.com" })).body.email, "juan@gmail.com");
    assert.ok(bk().customerEmail === "juan@gmail.com" && !bk().emailBounce && bk().emailFixes === 1);
    assert.strictEqual(await E.onBookingWritten(db, "tienda1", id, before, { ...bk() }, { apiKey: KEY, nowMs: NOW }), "confirmed");
    assert.deepStrictEqual(sent[0].to, ["juan@gmail.com"]);
    assert.ok(sent[0].tags.some((x) => x.name === "booking" && x.value === id));
    await call({ email: "juan@gmail.com" }); assert.strictEqual(bk().emailFixes, 1);
    await call({ email: "b@gmail.com" }); await call({ email: "c@gmail.com" });
    assert.strictEqual((await call({ email: "d@gmail.com" })).code, 429);
    bk().status = "CANCELLED";
    assert.strictEqual((await call({ email: "e@gmail.com" })).code, 409);
  });

  await t("Rebote: con firma buena marca el turno; sin firma, pasajero o de otro email, no", async () => {
    const B = require("../functions/email-bounces"), crypto = require("crypto");
    const secret = "whsec_" + Buffer.from("secreto-de-prueba").toString("base64");
    const db = fakeDb({ "ventra_stores/tienda1/bookings": { b1: booking() } });
    const b1 = () => db.data["ventra_stores/tienda1/bookings"].b1;
    const ev = (extra = {}) => ({ type: "email.bounced", data: { to: ["juan@gmail.com"], bounce: { type: "Permanent" }, tags: { store: "tienda1", booking: "b1" }, ...extra } });
    const call = async (body, { at = NOW, key = secret } = {}) => {
      const raw = Buffer.from(JSON.stringify(body)), s = String(Math.floor(at / 1000));
      const sig = crypto.createHmac("sha256", Buffer.from(key.slice(6), "base64")).update(`m1.${s}.`).update(raw).digest("base64");
      let code; const res = { status: (c) => { code = c; return res; }, send: () => res };
      await B.handle(db, { method: "POST", headers: { "svix-id": "m1", "svix-timestamp": s, "svix-signature": `v1,${sig}` }, rawBody: raw, body }, res, { secret, nowMs: NOW });
      return code;
    };
    assert.strictEqual(await call(ev(), { key: "whsec_b3Rybw==" }), 401);
    assert.strictEqual(await call(ev(), { at: NOW - 3600e3 }), 401);
    await call(ev({ bounce: { type: "Transient" } })); await call(ev({ to: ["viejo@gmail.com"] })); await call(ev({ tags: {} }));
    assert.ok(!b1().emailBounce);
    assert.strictEqual(await call(ev()), 200);
    assert.strictEqual(b1().emailBounce.email, "juan@gmail.com");
    assert.strictEqual(E.pickEmail(booking(), { ...b1(), startMin: 600 }), null); // a esa dirección no se manda más
  });

  if (process.argv.includes("--html")) {
    const dir = process.argv[process.argv.indexOf("--html") + 1] || path.join(require("os").tmpdir(), "agenda-emails");
    fs.mkdirSync(dir, { recursive: true });
    const idx = [];
    for (const [k, m] of Object.entries(html)) { fs.writeFileSync(path.join(dir, `${k}.html`), m.html); idx.push(`<li><a href="${k}.html">${k}</a> — ${m.subject.replace(/</g, "&lt;")}</li>`); }
    fs.writeFileSync(path.join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><title>Emails de la agenda</title><ul style="font:16px system-ui;line-height:2">${idx.join("")}</ul>`);
    console.log(`HTML en ${dir}`);
  }
  console.log(`\n${ok} bien, ${bad} con falla`);
  process.exit(bad ? 1 : 0);
})();
