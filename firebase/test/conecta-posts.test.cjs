// Conecta · publicaciones e historias automáticas (functions/conecta/posts.js).
// Corre contra el emulador de Firestore, sin IA, sin Chromium y sin Instagram (todo eso se inyecta falso):
//   $env:FIRESTORE_EMULATOR_HOST="localhost:8095"; node test/conecta-posts.test.cjs
const FN = require("path").join(__dirname, "../functions");
const admin = require(FN + "/node_modules/firebase-admin");
admin.initializeApp({ projectId: "demo-conecta-posts" });
const db = admin.firestore();
const posts = require(FN + "/conecta/posts");
const owner = require(FN + "/conecta/owner");

let passed = 0, failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (extra !== undefined ? "  → " + JSON.stringify(extra).slice(0, 600) : "")); }
};
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

const SID = "store_paulos", UID = "uidPaulos";
const ADMIN = { id: "u1", name: "Juan", role: "ADMIN" };
const CASHIER = { id: "u2", name: "Caja", role: "CASHIER" };
const act = (action, body = {}, actor = ADMIN) => owner.ownerAction(db, SID, { action, actor, ...body });

async function wipe(ref) {
  for (const c of await ref.listCollections()) for (const d of (await c.get()).docs) { await wipe(d.ref); await d.ref.delete(); }
}
async function clear() {
  for (const col of ["ventra_conecta", "ventra_conecta_private", "ventra_stores", "ventra_promo_usage", "ventra_promo_images", "ventra_accounts"]) {
    for (const d of (await db.collection(col).get()).docs) { await wipe(d.ref); await d.ref.delete(); }
  }
}

const PRODUCTS = [
  { id: "p1", name: "FERNET BRANCA 750ML", price: "9800", active: "true", image_url: "https://x/1.jpg" },
  { id: "p2", name: "COCA COLA 2.25L", price: "3200", active: "true", image_url: "https://x/2.jpg" },
  { id: "p3", name: "ALFAJOR JORGITO", price: "900", active: "true", image_url: null },
  { id: "p4", name: "SIN PRECIO", price: "0", active: "true", image_url: "https://x/4.jpg" },
  { id: "p5", name: "VIEJO", price: "500", active: "false", image_url: "https://x/5.jpg" },
  { id: "p6", name: "MANAOS 2L", price: "1500", active: "true", image_url: "https://x/6.jpg" },
];
let generated = 0, copies = 0;
const fakeCopy = async ({ product, type }) => { copies++; return { texts: { etiqueta: "PARA HOY", titulo: product.name, detalle: "", frase: "", accion: "PEDILO" }, caption: type === "story" ? "" : `Llegó ${product.name} #kiosco`, cost: 0.001 }; };
const deps = (extra = {}) => ({
  apiKey: "x", sql: null, bucket: null, logger: null,
  brand: { load: async () => ({ name: "Maxikiosco Paulos", needs: [], picks: {} }), styleOrder: () => ["nocturno", "precio", "invitacion"] },
  promo: {
    listProducts: async () => PRODUCTS,
    allow: async () => true,
    generate: async (d, plan) => { generated++; return { id: "job" + generated, variants: [{ style: plan.style, format: plan.format, url: `https://img/${generated}.jpg`, path: `p/${generated}` }] }; },
  },
  writeCopy: (k, o) => fakeCopy(o),
  ...extra,
});

(async () => {
  console.log("Ajustes");
  let s = posts.cleanSettings({ postsPerWeek: 99, storiesPerDay: -2, postDays: [9, 1, 1, 3], postHour: "25:00", storyHour: "10:30", focus: "x".repeat(900) });
  ok(s.postsPerWeek === 7 && s.storiesPerDay === 0, "topes de cantidad", s);
  ok(JSON.stringify(s.postDays) === "[1,3]", "días válidos y sin repetir", s.postDays);
  ok(s.postHour === "19:00" && s.storyHour === "10:30", "horas inválidas vuelven a la de fábrica", s);
  ok(s.focus.length === 400 && s.on === false && s.approve === true, "arranca apagado y con aprobación", s);

  console.log("Turnos");
  // Lunes 21/12/2026 08:00 en Argentina = 11:00 UTC
  const MON = Date.UTC(2026, 11, 21, 11, 0);
  const sl = posts.slots(posts.cleanSettings({ postsPerWeek: 3, postDays: [1, 3, 5], postHour: "19:00", storiesPerDay: 2, storyHour: "11:00" }), MON);
  const p = sl.filter((x) => x.type === "post"), st = sl.filter((x) => x.type === "story");
  ok(p.length === 3 && st.length === 14, "3 publicaciones y 2 historias por día en 7 días", { p: p.length, st: st.length });
  ok(new Date(p[0].at).toISOString() === "2026-12-21T22:00:00.000Z", "la del lunes a las 19 h de Argentina", new Date(p[0].at).toISOString());
  ok(st[1].at - st[0].at === 3 * 3600e3, "dos historias del día separadas 3 h");
  const late = posts.slots(posts.cleanSettings({ postsPerWeek: 1, postDays: [1], postHour: "08:10", storiesPerDay: 0 }), MON);
  ok(late.length === 0, "un horario a menos de 30 min no se arma (lo toma la semana siguiente)", late);
  const miss = posts.missing(p, [{ type: "post", at: p[0].at + 30 * 60e3, status: "draft" }, { type: "post", at: p[1].at, status: "discarded" }]);
  ok(miss.length === 2 && miss[0].at === p[1].at, "un turno con pieza no se vuelve a armar; una descartada deja el turno libre", miss);

  console.log("Productos");
  const pick = posts.pickProducts(PRODUCTS, ["p1"], 4, 1);
  ok(pick.every((x) => !["p4", "p5"].includes(x.id)), "sin precio o inactivos no salen", pick.map((x) => x.id));
  ok(pick[pick.length - 1].id === "p1" || pick.findIndex((x) => x.id === "p1") > pick.findIndex((x) => x.id === "p3") - 1, "lo publicado hace poco va al final");
  ok(pick[0].image_url, "primero los que tienen foto", pick[0]);

  await clear();
  await db.collection("ventra_stores").doc(SID).set({ ownerUid: UID, businessName: "Maxikiosco Paulos" });
  await db.collection("ventra_conecta").doc(SID).set({ storeId: SID, ownerUid: UID, allowed: true, channels: { ig: { connected: true, accountId: "IGPAULOS", username: "paulos" } } });
  await db.collection("ventra_conecta_private").doc(SID).set({ channels: { ig: { token: "TOK" } } });

  await db.collection("ventra_accounts").doc(UID).set({ plan: "full", businessName: "Maxikiosco Paulos" });

  console.log("Premium");
  let r0 = await act("status");
  ok(r0.premium && r0.premium.on === false && r0.premium.why === "available" && r0.premium.price > 0, "sin la prueba se ve bloqueado, con precio", r0.premium);
  let e = await fails(() => act("postsSettings", { settings: { on: true } }));
  ok(e && e.status === 402, "sin la premium de Conecta no se puede prender", e && e.message);
  e = await fails(() => act("premiumTrial", {}, CASHIER));
  ok(e && e.status === 403, "una cajera no empieza la prueba");
  r0 = await act("premiumTrial");
  ok(r0.premium.on && r0.premium.why === "trial" && r0.premium.until > Date.now() + 6 * 864e5, "el dueño empieza la prueba de 7 días", r0.premium);

  console.log("Desde la app");
  e = await fails(() => act("postsSettings", { settings: { on: true } }, CASHIER));
  ok(e && e.status === 403, "una cajera no cambia las publicaciones");
  e = await fails(() => act("postsPlanNow"));
  ok(e && /prendé/.test(e.message), "armar ahora pide prenderlo primero", e && e.message);
  let r = await act("postsSettings", { settings: { on: true, postsPerWeek: 2, postDays: [1, 4], storiesPerDay: 1 } });
  ok(r.settings.on && r.settings.postsPerWeek === 2, "prende y guarda", r);
  let cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  ok(cfg.autopost.planRequestedAt, "al prenderlo pide armar enseguida");
  r = await act("posts");
  ok(r.settings.on && Array.isArray(r.posts) && r.planning === true, "la app ve ajustes, piezas y que se está armando", r);

  console.log("Armado");
  const P = posts;
  cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  r = await P.planStore(db, SID, cfg, deps());
  let list = (await db.collection("ventra_conecta").doc(SID).collection("posts").get()).docs.map((d) => d.data());
  ok(r.created === 4 && list.length === 4, "arma hasta 4 piezas por vuelta", r);
  ok(list.every((x) => x.status === "draft"), "con aprobación quedan como borrador");
  ok(list.filter((x) => x.type === "post").every((x) => /#kiosco/.test(x.caption)) && list.filter((x) => x.type === "story").every((x) => x.caption === ""), "epígrafe en publicaciones, nada en historias");
  ok(new Set(list.map((x) => x.products[0].id)).size === 4, "cada pieza con un producto distinto", list.map((x) => x.products[0].id));
  cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  ok(cfg.autopost.planRequestedAt === null && cfg.autopost.on === true && cfg.autopost.postsPerWeek === 2, "anota la vuelta sin pisar los ajustes", cfg.autopost);
  r = await P.planStore(db, SID, cfg, deps());
  ok(r.created >= 1, "en la vuelta siguiente completa lo que faltaba", r);
  const total = (await db.collection("ventra_conecta").doc(SID).collection("posts").get()).size;
  r = await P.plan(db, deps());
  ok(Object.keys(r).length === 0, "no vuelve a armar hasta que pasen 6 h o pidan armar ahora", r);
  await act("postsPlanNow");
  r = await P.plan(db, deps());
  const after = (await db.collection("ventra_conecta").doc(SID).collection("posts").get()).size;
  ok(Object.keys(r).length === 1 && after - total <= 4, "armar ahora corre en la vuelta siguiente", { r, total, after });

  console.log("Lo que falta");
  r = await P.planStore(db, SID, { ...cfg, autopost: { ...cfg.autopost, planRequestedAt: 1 } }, deps({ brand: { load: async () => ({ name: "", needs: ["logo"] }), styleOrder: () => [] } }));
  cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  ok((r.skipped || r.created === 0) && (r.created === 0 || /logo/.test(cfg.autopost.issue || "")), "sin logo avisa qué falta", { r, issue: cfg.autopost.issue });
  r = await P.planStore(db, SID, { ...cfg, channels: {} }, deps());
  ok(r.skipped === "sin Instagram", "sin Instagram no arma", r);

  console.log("Tope de gasto de la IA");
  const usageDoc = db.collection("ventra_conecta").doc(SID).collection("usage").doc(require(FN + "/conecta/db").monthKey());
  let u = (await usageDoc.get()).data() || {};
  ok(u.postCopies >= 4 && u.costUsd >= 0.004, "los textos de las publicaciones suman al gasto del mes", u);
  await usageDoc.set({ costUsd: 99 }, { merge: true });
  const copiesBefore = copies;
  // Sin piezas armadas, así le falta armar
  const keep = (await db.collection("ventra_conecta").doc(SID).collection("posts").get()).docs.map((d) => [d.ref, d.data()]);
  for (const [ref] of keep) await ref.delete();
  r = await P.planStore(db, SID, cfg, deps());
  cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  ok(r.skipped === "tope de IA del mes" && copies === copiesBefore && /todo lo de este mes/.test(cfg.autopost.issue || ""), "sin cupo no escribe textos nuevos y lo explica", { r, issue: cfg.autopost.issue });
  await usageDoc.set({ costUsd: 0 }, { merge: true });
  for (const [ref, data] of keep) await ref.set(data);

  console.log("Aprobar, editar y descartar");
  const docs = (await db.collection("ventra_conecta").doc(SID).collection("posts").orderBy("publishAt").get()).docs;
  const [a, b2, c] = docs;
  await act("postApprove", { id: a.id });
  ok((await a.ref.get()).data().status === "approved", "aprobar");
  e = await fails(() => act("postEdit", { id: b2.id, publishAt: Date.now() - 1000 }));
  ok(e && /horario/.test(e.message), "no deja programar para antes", e && e.message);
  await act("postEdit", { id: b2.id, caption: "Texto mío", publishAt: Date.now() + 3600e3 });
  ok((await b2.ref.get()).data().caption === "Texto mío", "editar el texto y la hora");
  await act("postDiscard", { id: c.id });
  ok((await c.ref.get()).data().status === "discarded", "descartar");
  r = await act("posts");
  ok(!r.posts.some((x) => x.id === c.id) && r.posts.some((x) => x.id === a.id && x.image), "la app no ve las descartadas y sí la imagen", r.posts.length);

  console.log("Piloto automático");
  await act("postsSettings", { settings: { approve: false } });
  for (const d of (await db.collection("ventra_conecta").doc(SID).collection("posts").get()).docs) if (d.data().status === "draft" && d.id !== b2.id) await d.ref.delete();
  cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  r = await P.planStore(db, SID, cfg, deps());
  const auto = (await db.collection("ventra_conecta").doc(SID).collection("posts").where("status", "==", "approved").get()).size;
  ok(r.created > 0 && auto > 1, "sin aprobación quedan programadas solas", { r, auto });

  console.log("Publicar");
  await act("postNow", { id: b2.id });
  const calls = [];
  const advance = async (dbx, c2, ref, post) => { calls.push({ token: c2.token, userId: c2.userId, id: ref.id }); await ref.set({ status: "published", permalink: "https://instagram.com/p/x" }, { merge: true }); return `${ref.id}: publicada`; };
  r = await P.publishDue(db, { advance });
  ok(calls.length === 1 && calls[0].id === b2.id && calls[0].token === "TOK" && calls[0].userId === "IGPAULOS", "publica solo lo que ya llegó a su hora, con el token del comercio", { calls, r });
  ok((await b2.ref.get()).data().status === "published", "queda publicada");
  e = await fails(() => act("postEdit", { id: b2.id, caption: "x" }));
  ok(e && /ya salió/.test(e.message), "una publicada no se edita");
  await act("postNow", { id: a.id });
  const boom = async () => { throw Object.assign(new Error("Instagram rechazó el archivo"), { final: true }); };
  await P.publishDue(db, { advance: boom });
  ok((await a.ref.get()).data().status === "failed", "si Instagram la rechaza queda fallida y se ve el error");
  await db.collection("ventra_conecta").doc(SID).update({ allowed: false });
  await act("postNow", { id: a.id }).catch(() => {});
  calls.length = 0;
  await P.publishDue(db, { advance });
  ok(calls.length === 0, "con Conecta pausado no publica nada");
  await db.collection("ventra_conecta").doc(SID).update({ allowed: true });
  await db.collection("ventra_accounts").doc(UID).set({ extras: { conecta: { manual: "off" } } }, { merge: true });
  await act("postNow", { id: a.id }).catch(() => {});
  await P.publishDue(db, { advance });
  ok(calls.length === 0, "sin la premium no publica nada");
  cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  r = await P.planStore(db, SID, cfg, deps());
  ok(r.skipped === "sin la función premium", "ni arma piezas nuevas", r);
  e = await fails(() => act("postApprove", { id: a.id }));
  ok(e && e.status === 402, "ni deja aprobar desde la app");

  console.log(`\n${passed} bien, ${failed} mal`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
