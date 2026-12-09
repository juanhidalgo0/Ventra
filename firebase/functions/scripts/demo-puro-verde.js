// Tienda de muestra para Puro Verde Ensaladas (Magdalena) — para mostrarles cómo quedaría su tienda.
// Sin dueño (ownerUid vacío), isDemo: true. Carta sacada de su Instagram (@puroverde_ensaladas), 2026-12-02.
// Precios: sándwiches y planes son los de su Instagram; el resto son de referencia (no los publican).
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-puro-verde.js            → crea o actualiza la tienda
//   node scripts/demo-puro-verde.js --borrar   → la borra y libera la dirección
const admin = require("firebase-admin");
const { claim } = require("../store-slugs");

admin.initializeApp({ projectId: "ventra-9cba5" });
const db = admin.firestore();

const STORE_ID = "demo_puroverde";
const SLUG = "puroverde";
const px = (id, w = 800) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}`;

const ENS = "Ensaladas", ARMA = "Armá tu ensalada", PAS = "Pastas del día", BOWL = "Bowls sin culpa",
  SAND = "Sándwiches", PIZ = "Pizzetas integrales", PLAN = "Planes semanales";

let n = 0;
const P = (category, name, price, description, rank = 0) =>
  ({ productId: `pv${String(++n).padStart(2, "0")}`, name, price, category, description, inStock: true, unit: "UNIT", ...(rank ? { rank } : {}) });

// 2026-12-09: Puro Verde pidió todas las ensaladas a $10.000 (redondeadas), acompañadas con una salsita
const ENS_PRICE = 10000, SALSITA = " Viene acompañada con una salsita.";
const items = [
  P(ARMA, "ARMÁ TU ENSALADA", ENS_PRICE, "Elegí la base, la proteína, hasta 5 vegetales, los toppings y el aderezo. ¡Como a vos te gusta!", 1),

  P(ENS, "CÉSAR", ENS_PRICE, "Lechuga, pollo, croutones, queso parmesano y aderezo César." + SALSITA, 2),
  P(ENS, "PURO VERDE", ENS_PRICE, "Lechuga, rúcula, pollo, palta, tomate cherry, huevo y semillas." + SALSITA, 3),
  P(ENS, "CAPRESE", ENS_PRICE, "Tomate, mozzarella, albahaca, aceitunas y oliva." + SALSITA),
  P(ENS, "CLÁSICA", ENS_PRICE, "Lechuga, tomate, zanahoria y huevo." + SALSITA),
  P(ENS, "CHICKEN MIX", ENS_PRICE, "Pollo, lechuga, tomate cherry, zanahoria, choclo y huevo." + SALSITA, 5),
  P(ENS, "CHEDDAR CRUNCH", ENS_PRICE, "Pollo, lechuga, tomate, huevo, cheddar y croutones." + SALSITA),
  P(ENS, "AVOCADO CHICKEN", ENS_PRICE, "Pollo, palta, huevo, tomate cherry, rúcula y semillas." + SALSITA),
  P(ENS, "POWER", ENS_PRICE, "Arroz, pollo, huevo, zanahoria, choclo, tomate y palta." + SALSITA),
  P(ENS, "ATÚN FRESH", ENS_PRICE, "Atún, lechuga, tomate, huevo, choclo, cebolla morada y aceitunas." + SALSITA),
  P(ENS, "VEGGIE", ENS_PRICE, "Rúcula, lechuga, tomate cherry, zanahoria, choclo, palta, huevo y semillas." + SALSITA),
  P(ENS, "CÉSAR SIN TACC", ENS_PRICE, "Lechuga, pollo, croutones sin TACC, queso parmesano y aderezo César." + SALSITA),
  P(ENS, "NATURAL", ENS_PRICE, "Lechuga, tomate, cebolla morada, zanahoria, pepino, atún, semillas y aceite de oliva." + SALSITA),
  P(ENS, "PREMIUM", ENS_PRICE, "Lechuga, tomate, zanahoria, cebolla morada, pollo, palta, queso, pepino, semillas, huevo y aceite de oliva." + SALSITA),
  P(ENS, "PURA Y FRESCA", ENS_PRICE, "Rúcula, lechuga, pollo, cherry, palta, huevo y semillas." + SALSITA),
  P(ENS, "FRESH CHICKEN", ENS_PRICE, "Lechuga, rúcula, pollo, palta, tomate cherry, zanahoria, huevo, cebollas moradas y semillas." + SALSITA),

  P(PAS, "PASTA GREEN CHICKEN", 9000, "Fideos verdes, pollo, calientito, brócoli, cherry, zanahoria y parmesano."),
  P(PAS, "PASTA CHEDDAR", 9000, "Fideos, pollo, huevo, cherry, zanahoria y cheddar."),
  P(PAS, "PASTA PURO VERDE", 9500, "Fideos verdes, pollo, palta, cherry, rúcula, semillas y parmesano."),
  P(PAS, "PASTA PRIMAVERA", 8500, "Fideos, brócoli, zanahoria, cherry, choclo y huevo."),
  P(PAS, "PASTA & ATÚN", 9000, "Fideos, atún, huevo, cherry, aceitunas y zanahoria."),
  P(PAS, "PASTA CHICKEN CRUNCH", 9000, "Fideos, pollo, brócoli, zanahoria, cherry y parmesano."),

  P(BOWL, "BOWL SIN CULPA 1", 9000, "Pollo, lechuga, palta, zanahoria, cherry, pepino, semillas y salsa a elección."),
  P(BOWL, "BOWL SIN CULPA 2", 8500, "Arroz, pollo, brócoli y salsa Puro Verde."),
  P(BOWL, "BOWL SIN CULPA 3", 8500, "Arroz, pepino, cebolla morada, pollo, cherry y salsa Puro Verde."),

  P(SAND, "SÁNDWICH PURO VERDE", 10000, "Pan integral, pollo, palta, tomate, rúcula y queso.", 4),
  P(SAND, "SÁNDWICH CHICKEN CÉSAR", 10000, "Pan integral, pollo, lechuga y queso parmesano."),
  P(SAND, "SÁNDWICH CLÁSICO", 10000, "Pan integral, jamón cocido, queso, tomate, lechuga y huevo."),
  P(SAND, "SÁNDWICH CRUDO & RÚCULA", 10000, "Pan integral, jamón crudo, rúcula, tomate y queso."),
  P(SAND, "SÁNDWICH TUNA FRESH", 10000, "Pan integral, atún, huevo, lechuga, tomate y cebolla morada."),
  P(SAND, "SÁNDWICH VEGGIE", 10000, "Pan integral, palta, pepino, tomate, rúcula y queso."),

  P(PIZ, "PIZZETAS MUZZARELLA X3", 9000, "Masa integral, salsa casera de tomate, muzzarella y orégano."),
  P(PIZ, "PIZZETAS NAPOLITANA X3", 9500, "Salsa casera de tomate, muzzarella, tomate en rodajas y orégano."),
  P(PIZ, "PIZZETAS JAMÓN Y QUESO X3", 9500, "Salsa casera de tomate, muzzarella, jamón y orégano."),
  P(PIZ, "PIZZETAS CAPRESE X3", 9500, "Salsa casera de tomate, muzzarella, tomate en rodajas, albahaca y orégano."),
  P(PIZ, "PIZZETAS VERDE X3", 9500, "Salsa casera de tomate, muzzarella, rúcula, queso en cubos y orégano."),

  P(PLAN, "PLAN SEMANAL 5 DÍAS", 40000, "Una ensalada por día, de lunes a viernes: Puro Verde, Power, Pasta Green Chicken, Chicken Mix y César."),
  P(PLAN, "PLAN SEMANAL 3 DÍAS", 25500, "Tres almuerzos en la semana, a elección de la carta."),
  P(PLAN, "PLAN SEMANAL VARIADO", 38000, "Lunes sándwich Puro Verde, martes ensalada Power, miércoles sándwich Clásico, jueves pizzetas x3 y viernes ensalada Fresh Chicken."),
  P(PLAN, "PLAN VARIADO 3 DÍAS", 22000, "Lunes sándwich Puro Verde, miércoles ensalada César y viernes pizzetas x3."),

  // Agregada al final para no correr los códigos de las demás (2026-12-02, cartel de Puro Verde: precio real)
  P(ENS, "FRESH MIX", ENS_PRICE, "Lechuga, jamón cocido, queso, tomate cherry, choclo, zanahoria y huevo duro." + SALSITA),
];
const ARMA_ID = items[0].productId;

const opt = (id, name, price = 0) => ({ id, name, price });
const extraGroups = [
  { id: "base", name: "Base", min: 1, max: 1, categories: [], productIds: [ARMA_ID], active: true, options: [
    opt("lechuga", "Lechuga"), opt("rucula", "Rúcula"), opt("mix", "Mix de verdes"), opt("arroz", "Arroz"), opt("fideos", "Fideos"), opt("fverdes", "Fideos verdes") ] },
  { id: "prote", name: "Proteína", min: 1, max: 2, categories: [], productIds: [ARMA_ID], active: true, options: [
    opt("pollo", "Pollo"), opt("atun", "Atún"), opt("huevo", "Huevo"), opt("jamon", "Jamón cocido"), opt("crudo", "Jamón crudo", 1000), opt("queso", "Queso en cubos") ] },
  { id: "vege", name: "Vegetales", min: 1, max: 5, categories: [], productIds: [ARMA_ID], active: true, options: [
    opt("tomate", "Tomate"), opt("cherry", "Tomate cherry"), opt("zanahoria", "Zanahoria"), opt("choclo", "Choclo"), opt("pepino", "Pepino"),
    opt("cebolla", "Cebolla morada"), opt("brocoli", "Brócoli"), opt("aceitunas", "Aceitunas"), opt("palta", "Palta", 1500) ] },
  { id: "top", name: "Toppings", min: 0, max: 3, categories: [], productIds: [ARMA_ID], active: true, options: [
    opt("semillas", "Semillas"), opt("croutones", "Croutones"), opt("parmesano", "Queso parmesano"), opt("cheddar", "Cheddar", 800), opt("mozza", "Mozzarella", 800) ] },
  { id: "aderezo", name: "Aderezo", min: 1, max: 1, categories: [], productIds: [ARMA_ID], active: true, options: [
    opt("cesar", "Aderezo César"), opt("pv", "Salsa Puro Verde"), opt("oliva", "Aceite de oliva y limón"), opt("sin", "Sin aderezo") ] },
  // 2026-12-09: a los sándwiches se les puede agregar aderezo (sin cargo)
  { id: "aderezo-sand", name: "Agregale aderezo", min: 0, max: 1, categories: [SAND], productIds: [], active: true, options: [
    opt("pv", "Aderezo Puro Verde"), opt("mostaza", "Mostaza"), opt("sesamo", "Sésamo") ] },
];

// 2026-12-09: solo al mediodía, hasta las 13:30 (trabajan con Delivery GO)
const allDay = { open: true, from: "11:00", to: "13:30", ranges: [{ from: "11:00", to: "13:30" }] };

const cfg = {
  claimed: true,
  isPublished: true,
  isDemo: true,
  ownerUid: "",
  subdomain: SLUG,
  businessName: "Puro Verde Ensaladas",
  storeName: "Puro Verde Ensaladas",
  rubro: "GASTRONOMIA",
  brandColor: "#2F5D34",
  description: "Ensaladas frescas y llenas de sabor, pastas, bowls, sándwiches y pizzetas integrales. Armá tu ensalada como quieras. Magdalena.",
  announcement: "Tienda de muestra armada por Ventra para Puro Verde: probá armar un pedido. Los precios son de referencia y no se envía a ningún lado.",
  bannerUrl: px(36378880, 1400),
  categoryImages: {
    [ENS]: px(842545), [ARMA]: px(8629042), [PAS]: px(31637793), [BOWL]: px(7660442),
    [SAND]: px(24796900), [PIZ]: px(31596394), [PLAN]: px(4929677),
  },
  hours: [0, 1, 2, 3, 4, 5, 6].map(() => allDay),
  pickupEnabled: true,
  deliveryEnabled: true,
  deliveryCost: 1500,
  freeDeliveryFrom: 30000,
  deliveryZone: "Magdalena",
  minOrder: 0,
  paymentMethods: ["Efectivo", "Transferencia", "Mercado Pago"],
  showOutOfStock: true,
  catalogParts: 1,
  extraGroups,
  updatedAt: admin.firestore.FieldValue.serverTimestamp(),
};

// Fotos reales de su Instagram (recortadas de "Nuestras ensaladas", logo y lechuga): carpeta pasada con --fotos <dir>
const PHOTO_BY_NAME = {
  "CÉSAR": "cesar", "PURO VERDE": "puro-verde", "CAPRESE": "caprese", "CLÁSICA": "clasica", "CHICKEN MIX": "chicken-mix",
  "CHEDDAR CRUNCH": "cheddar-crunch", "AVOCADO CHICKEN": "avocado-chicken", "POWER": "power", "ATÚN FRESH": "atun-fresh",
  "VEGGIE": "veggie", "CÉSAR SIN TACC": "cesar-sin-tacc", "NATURAL": "natural", "PREMIUM": "premium",
  "PURA Y FRESCA": "pura-y-fresca", "FRESH CHICKEN": "fresh-chicken", "ARMÁ TU ENSALADA": "arma", "FRESH MIX": "fresh-mix",
  // Fotos propias que mandaron el 2026-12-02 (sándwich integral envuelto, dos tomas)
  "SÁNDWICH PURO VERDE": "sandwich", "SÁNDWICH CHICKEN CÉSAR": "sandwich-2", "SÁNDWICH CLÁSICO": "sandwich",
  "SÁNDWICH CRUDO & RÚCULA": "sandwich-2", "SÁNDWICH TUNA FRESH": "sandwich", "SÁNDWICH VEGGIE": "sandwich-2",
};
async function uploadPhotos(dir) {
  const fs = require("fs"), path = require("path"), crypto = require("crypto");
  const bucket = admin.storage().bucket("ventra-9cba5.firebasestorage.app");
  const urls = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jpg"))) {
    const token = crypto.randomUUID(), dest = `ventra_stores/${STORE_ID}/products/${f}`;
    await bucket.upload(path.join(dir, f), { destination: dest, metadata: { contentType: "image/jpeg", cacheControl: "public,max-age=86400",
      metadata: { firebaseStorageDownloadTokens: token } } });
    urls[f.replace(/\.jpg$/, "")] = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
  }
  return urls;
}

(async () => {
  const ref = db.collection("ventra_stores").doc(STORE_ID);
  const fi = process.argv.indexOf("--fotos");
  if (fi > 0) {
    const u = await uploadPhotos(process.argv[fi + 1]);
    items.forEach((p) => { const k = PHOTO_BY_NAME[p.name]; if (k && u[k]) p.imageUrl = u[k]; });
    if (u.logo) cfg.logoUrl = u.logo;
    if (u.banner) cfg.bannerUrl = u.banner;
    const catImgs = { [ENS]: u.cesar, [ARMA]: u.arma, [PAS]: u["pasta-fresh"], [BOWL]: u.power, [SAND]: u.sandwich, [PLAN]: u.premium };
    for (const [k, v] of Object.entries(catImgs)) if (v) cfg.categoryImages[k] = v;
    console.log(`Fotos subidas: ${Object.keys(u).length}`);
  }
  if (process.argv.includes("--borrar")) {
    await ref.collection("catalog").doc("p0").delete();
    await ref.delete();
    const s = await db.collection("ventra_store_slugs").doc(SLUG).get();
    if (s.exists && s.data().storeId === STORE_ID) await s.ref.delete();
    console.log("Tienda de muestra borrada y dirección liberada.");
    return;
  }
  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}  (${items.length} productos)` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
})().catch((e) => { console.error(e); process.exit(1); });
