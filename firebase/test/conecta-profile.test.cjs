// Conecta · lo que la IA sabe de cada comercio y cómo se adapta a la caja, la agenda y la tienda online
// (functions/conecta/profile.js, ai.js y posts.js). Corre contra el emulador de Firestore, sin IA ni Chromium:
//   $env:FIRESTORE_EMULATOR_HOST="localhost:8095"; node test/conecta-profile.test.cjs
const FN = require("path").join(__dirname, "../functions");
const admin = require(FN + "/node_modules/firebase-admin");
admin.initializeApp({ projectId: "demo-conecta-profile" });
const db = admin.firestore();
const profile = require(FN + "/conecta/profile");
const ai = require(FN + "/conecta/ai");
const posts = require(FN + "/conecta/posts");
const owner = require(FN + "/conecta/owner");

let passed = 0, failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (extra !== undefined ? "  → " + JSON.stringify(extra).slice(0, 700) : "")); }
};

const OPEN = (from, to) => ({ open: true, from, to, ranges: [{ from, to }] });
const CLOSED = { open: false, ranges: [] };
const WEEK = [CLOSED, OPEN("09:30", "20:00"), OPEN("09:30", "20:00"), OPEN("09:30", "20:00"), OPEN("09:30", "20:00"), OPEN("09:30", "20:00"), OPEN("10:00", "14:00")];
const BARBER = {
  ownerUid: "uidBarber", businessName: "Los Santos", rubro: "BARBERIA", isPublished: true, claimed: true, subdomain: "lossantos",
  address: "Calle 12 nro 345", hours: WEEK, description: "Barbería de barrio", bannerUrl: "https://img/banner.jpg",
  agenda: {
    enabled: true, kind: "barberia", gallery: ["https://img/g1.jpg", "https://img/g2.jpg"], deposit: { enabled: true, mode: "percent", value: 50 },
    services: [{ id: "corte", name: "Corte de cabello", price: 16000, durationMin: 45, active: true }, { id: "barba", name: "Perfilado de barba", price: 9000, durationMin: 30, active: true }, { id: "viejo", name: "Viejo", price: 1, active: false }],
    staff: [{ id: "eze", name: "Ezequiel", role: "Barbero", active: true, photoUrl: "https://img/eze.jpg", hours: WEEK }],
  },
};
const TACOS = {
  ownerUid: "uidTacos", businessName: "Altos Tacos", rubro: "GASTRONOMIA", isPublished: true, claimed: true, subdomain: "altostacos",
  hours: Array(7).fill(OPEN("20:30", "00:30")), deliveryEnabled: true, pickupEnabled: true, deliveryZone: "Magdalena", deliveryCost: 1500,
  paymentMethods: ["Efectivo", "Mercado Pago"], onlinePromos: [{ id: "c4", name: "4 Clásicos", price: 13700 }], catalogParts: 1,
};
const TACO_ITEMS = [
  { productId: "t1", name: "TACOS SURTIDOS", price: 15200, category: "Tacos", inStock: true, imageUrl: "https://img/t1.jpg" },
  { productId: "t2", name: "TACO CLÁSICO", price: 3900, category: "Tacos", inStock: true, imageUrl: "https://img/t2.jpg" },
  { productId: "t3", name: "AGOTADO", price: 3000, inStock: false, imageUrl: "https://img/t3.jpg" },
];
const KIOSCO_ITEMS = [{ id: "p1", name: "FERNET BRANCA 750ML", price: "9800", active: "true", image_url: "https://x/1.jpg" }, { id: "p2", name: "COCA COLA 2.25L", price: "3200", active: "true" }];

async function wipe(ref) {
  for (const c of await ref.listCollections()) for (const d of (await c.get()).docs) { await wipe(d.ref); await d.ref.delete(); }
}
async function clear() {
  for (const col of ["ventra_conecta", "ventra_conecta_private", "ventra_stores", "ventra_accounts", "ventra_promo_usage", "ventra_promo_images"]) {
    for (const d of (await db.collection(col).get()).docs) { await wipe(d.ref); await d.ref.delete(); }
  }
}

(async () => {
  console.log("Horarios");
  ok(profile.hoursText(WEEK) === "lunes: 09:30 a 20:00; martes: 09:30 a 20:00; miércoles: 09:30 a 20:00; jueves: 09:30 a 20:00; viernes: 09:30 a 20:00; sábado: 10:00 a 14:00; domingo: cerrado", "horario por día, de lunes a domingo", profile.hoursText(WEEK));
  ok(profile.hoursText(Array(7).fill(OPEN("00:00", "23:59"))) === "todos los días: las 24 horas", "24 horas todos los días");

  console.log("Qué usa cada comercio");
  const barber = profile.compose({ name: "Los Santos", store: BARBER, acc: { plan: "agenda" } });
  ok(barber.modes.agenda && !barber.modes.caja && !barber.modes.tienda && barber.primary === "agenda", "una barbería con agenda: turnos", barber.modes);
  ok(/Corte de cabello \$16\.000 \(45 min\)/.test(barber.text) && !/Viejo/.test(barber.text), "sabe los servicios activos con precio y duración", barber.text);
  ok(/seña del 50%/.test(barber.text) && /Ezequiel \(Barbero\)/.test(barber.text) && /Calle 12/.test(barber.text), "sabe la seña, quién atiende y la dirección");
  ok(barber.links.turnos === "https://ventra.store/lossantos/turnos", "link de turnos", barber.links);
  const tacos = profile.compose({ name: "Altos Tacos", store: TACOS, acc: { plan: "tienda" }, tiendaItems: TACO_ITEMS });
  ok(tacos.modes.tienda && !tacos.modes.agenda && tacos.primary === "tienda", "un local de comida con tienda online: pedidos", tacos.modes);
  ok(/envío a domicilio \(Magdalena\) por \$1\.500/.test(tacos.text) && /Mercado Pago/.test(tacos.text) && /4 Clásicos \$13\.700/.test(tacos.text), "sabe envíos, pagos y promos", tacos.text);
  ok(/TACO CLÁSICO: \$3\.900/.test(tacos.text) && !/AGOTADO/.test(tacos.text), "precios de la tienda, sin lo agotado");
  const kiosco = profile.compose({ name: "Paulos", store: {}, acc: { plan: "full" }, cajaItems: KIOSCO_ITEMS });
  ok(kiosco.modes.caja && kiosco.primary === "caja" && /FERNET BRANCA 750ML: \$9\.800/.test(kiosco.text), "un kiosco con caja: precios del local", kiosco);

  console.log("La IA según el comercio");
  const sysB = ai.systemFor({ businessName: "Los Santos", profile: barber, info: "" }, { label: "Instagram", account: "@lossantos" });
  ok(/link de turnos \(https:\/\/ventra\.store\/lossantos\/turnos\)/.test(sysB) && /no prometas un horario/.test(sysB), "barbería: manda el link de turnos y no promete horarios");
  ok(!/tienda online/.test(sysB.split("Información del comercio")[0]), "barbería: no habla de tienda online");
  const sysT = ai.systemFor({ businessName: "Altos Tacos", profile: tacos, info: "" }, { label: "Instagram" });
  ok(/link de la tienda online \(https:\/\/ventra\.store\/altostacos\)/.test(sysT), "comida: manda el link de la tienda para pedir");
  const sysK = ai.systemFor({ businessName: "Paulos", profile: kiosco, info: "Abrimos 24 h" }, { label: "Instagram" });
  ok(/vende en su local/.test(sysK) && /invitalo a pasar/.test(sysK) && /vale por encima de todo lo anterior/.test(sysK) && /Abrimos 24 h/.test(sysK), "kiosco: invita a pasar y lo que cargó el dueño manda");
  const sysOld = ai.systemFor({ businessName: "Viejo", info: "" }, { label: "Instagram" });
  ok(/todavía no cargó información/.test(sysOld), "sin perfil sigue andando como antes");

  console.log("Publicaciones según el comercio");
  const sv = posts.pickServices(BARBER, ["svc:corte"], 3, 1);
  ok(sv.length === 3 && sv[0].id === "svc:barba" && sv.every((x) => x.kind === "service" && x.photoUrl), "servicios rotando, primero lo que no salió hace poco, con foto de la galería", sv);
  const si = posts.pickStoreItems(TACO_ITEMS, [], 5, 1);
  ok(si.length === 2 && si.every((x) => x.photoUrl && x.id.startsWith("web:")), "productos de la tienda con su foto, sin lo agotado", si);

  await clear();
  const calls = [];
  const deps = (extra = {}) => ({
    apiKey: "x", sql: null, bucket: null, logger: null,
    brand: { load: async () => ({ name: "Comercio", needs: [] }), styleOrder: () => ["nocturno"] },
    promo: {
      listProducts: async (sql, uid) => (uid === "uidKiosco" ? KIOSCO_ITEMS : []),
      allow: async () => true,
      generate: async (d, plan) => { calls.push({ uid: d.uid, product: plan.products[0], photoImpl: typeof d.photoImpl }); return { id: "j", variants: [{ style: "nocturno", format: plan.format, url: "https://img/out.jpg", path: "p" }] }; },
    },
    writeCopy: async (k, o) => { calls.push({ via: o.via, store: o.store }); return { texts: { etiqueta: "", titulo: o.product.name, detalle: "", frase: "", accion: "" }, caption: `cap ${o.via}` }; },
    now: Date.UTC(2026, 11, 21, 11, 0),
    ...extra,
  });
  const setup = async (sid, uid, store, items) => {
    await db.collection("ventra_stores").doc(sid).set(store);
    if (items) await db.collection("ventra_stores").doc(sid).collection("catalog").doc("p0").set({ items });
    await db.collection("ventra_accounts").doc(uid).set({ plan: store.agenda ? "agenda" : store.catalogParts ? "tienda" : "full", extras: { conecta: { manual: "on" } } });
    const cfg = { storeId: sid, ownerUid: uid, allowed: true, businessName: store.businessName || "Kiosco", channels: { ig: { connected: true, accountId: "IG" } }, autopost: { on: true, postsPerWeek: 2, postDays: [1, 4], postHour: "19:00", storiesPerDay: 0 } };
    await db.collection("ventra_conecta").doc(sid).set(cfg);
    return cfg;
  };

  let cfg = await setup("store_barber", "uidBarber", { ...BARBER, ownerUid: "uidBarber" });
  let r = await posts.planStore(db, "store_barber", cfg, deps());
  let list = (await db.collection("ventra_conecta").doc("store_barber").collection("posts").get()).docs.map((d) => d.data());
  ok(r.created === 2 && list.every((x) => x.via === "agenda" && x.products[0].id.startsWith("svc:")), "barbería: las publicaciones son de sus servicios", { r, list });
  ok(calls.some((c) => c.via === "agenda" && c.store.rubro === "barberia") && calls.some((c) => c.product && /^https:\/\/img\/(g1|g2|eze|banner)/.test(c.product.photoUrl || "") && c.photoImpl === "function"), "con el texto pensado para turnos y una foto de la galería", calls);

  calls.length = 0;
  cfg = await setup("store_tacos", "uidTacos", { ...TACOS }, TACO_ITEMS);
  r = await posts.planStore(db, "store_tacos", cfg, deps());
  list = (await db.collection("ventra_conecta").doc("store_tacos").collection("posts").get()).docs.map((d) => d.data());
  ok(r.created === 2 && list.every((x) => x.via === "tienda" && x.caption === "cap tienda"), "comida con tienda: productos de la tienda para pedir online", { r, list });
  ok(calls.filter((c) => c.product).every((c) => /^https:\/\/img\/t[12]\.jpg$/.test(c.product.photoUrl)), "con la foto de la tienda", calls);

  calls.length = 0;
  cfg = await setup("store_kiosco", "uidKiosco", { ownerUid: "uidKiosco", businessName: "Paulos" });
  r = await posts.planStore(db, "store_kiosco", cfg, deps());
  list = (await db.collection("ventra_conecta").doc("store_kiosco").collection("posts").get()).docs.map((d) => d.data());
  ok(r.created === 2 && list.every((x) => x.via === "caja"), "kiosco: productos de la caja", { r, list });

  console.log("Perfil guardado");
  const out = await posts.refreshProfiles(db, { promo: deps().promo });
  ok(out["Los Santos"] === "agenda" && out["Altos Tacos"] === "tienda" && out["Paulos"] === "caja", "la tarea deja al día lo que sabe cada comercio", out);
  const saved = (await db.collection("ventra_conecta").doc("store_barber").get()).data().profile;
  ok(saved && /Corte de cabello/.test(saved.text) && saved.modes.agenda && saved.builtAt, "queda guardado para la IA", saved);
  ok(Object.keys(await posts.refreshProfiles(db, { promo: deps().promo })).length === 0, "no lo rearma hasta 6 h después");
  const viaApp = await owner.ownerAction(db, "store_tacos", { action: "profileRefresh", actor: { id: "u", name: "Dueño", role: "ADMIN" } }, {});
  ok(viaApp.profile && /TACOS SURTIDOS/.test(viaApp.profile.text), "el dueño lo actualiza desde la app", viaApp);
  const cashier = await owner.ownerAction(db, "store_tacos", { action: "profile", actor: { id: "c", name: "Caja", role: "CASHIER" } }, {}).catch((e) => e);
  ok(cashier && cashier.status === 403, "una cajera no lo ve");

  console.log(`\n${passed} bien, ${failed} mal`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
