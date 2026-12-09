// Tienda de muestra para Venizio (hamburguesas, Rivadavia 883, Magdalena) — para mostrarles cómo quedaría su tienda.
// Sin dueño (ownerUid vacío), isDemo: true. Carta, precios, fotos, logo y portada copiados de su carta
// micartaonline.ar/venizioar (2026-12-04): ahí solo se ve el menú; acá además se arma y se manda el pedido.
// Cupón VENI10 (10 %), el que publicaron en su Instagram (@venizio.ar).
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-venizio.js --fotos <dir>   → crea o actualiza la tienda (sube las fotos de <dir>)
//   node scripts/demo-venizio.js --borrar        → la borra y libera la dirección
const admin = require("firebase-admin");
const { claim } = require("../store-slugs");

admin.initializeApp({ projectId: "ventra-9cba5" });
const db = admin.firestore();

const STORE_ID = "demo_venizio";
const SLUG = "venizio";

const COM = "Combos", HAM = "Hamburguesas", PAP = "Papas fritas", BEB = "Bebidas";
const SIN_PAPAS = " (No incluye papas fritas.)";

let n = 0;
// foto: nombre del archivo en la carpeta de --fotos, sin extensión
const P = (category, name, price, description, foto, rank = 0) =>
  ({ productId: `vz${String(++n).padStart(2, "0")}`, name, price, category, description, inStock: true, unit: "UNIT",
    foto, ...(rank ? { rank } : {}) });

const items = [
  P(COM, "COMBO DOBLE", 29400, "Dos cheeseburgers con papas fritas cada una.", "combo-doble", 1),

  P(HAM, "CHEESEBURGER", 8400, "Medallón de carne, cebolla, ketchup y extra cheddar en pan brioche." + SIN_PAPAS, "cheeseburger", 2),
  P(HAM, "VENIZIO BURGER", 9500, "Medallón de carne, cebolla caramelizada, extra cheddar, pepinillo y salsa Venizio en pan brioche." + SIN_PAPAS, "venizio", 3),
  P(HAM, "BBQ BACON", 10500, "Medallón de carne, cebolla caramelizada, bacon, extra cheddar y salsa barbacoa en pan brioche." + SIN_PAPAS, "bbq", 4),
  P(HAM, "GOLDEN CHICKEN", 9900, "Medallón de pollo, tomate, lechuga, aros de cebolla morada y salsa honey en pan brioche." + SIN_PAPAS, "golden", 5),
  P(HAM, "CHEESEBURGER SIN T.A.C.C.", 11500, "Doble medallón de carne, cebolla y extra cheddar en pan sin T.A.C.C." + SIN_PAPAS, "sintacc"),
  P(HAM, "NOT BURGER", 11900, "Medallón Not Burger, rúcula, tomate, queso parmesano y salsa de ajo en pan brioche. Ideal para vegetarianos." + SIN_PAPAS, "notburger"),

  P(PAP, "PAPAS FRITAS", 4000, "Porción mediana de papas McCain.", "papas"),

  P(BEB, "COCA-COLA", 3500, "Lata 354 ml.", "coca"),
  P(BEB, "SPRITE", 3500, "Lata 354 ml.", "sprite"),
  P(BEB, "AQUARIUS", 3500, "500 ml.", "aquarius"),
  P(BEB, "AGUA", 2500, "500 ml.", "agua"),
];

const opt = (oid, name, price = 0) => ({ id: oid, name, price });
// Las burgers no traen papas: se ofrecen al elegirla, al mismo precio que la porción suelta
const extraGroups = [
  { id: "papas", name: "¿Le sumás papas?", min: 0, max: 1, categories: [HAM], productIds: [], active: true, options: [
    opt("papas", "Papas fritas (porción mediana)", 4000) ] },
];

const allDay = { open: true, from: "00:00", to: "23:59", ranges: [{ from: "00:00", to: "23:59" }] };

const cfg = {
  claimed: true,
  isPublished: true,
  isDemo: true,
  ownerUid: "",
  subdomain: SLUG,
  businessName: "Venizio",
  storeName: "Venizio",
  rubro: "GASTRONOMIA",
  brandColor: "#EE8A00",
  primaryColor: "#EE8A00",
  description: "Hacemos hamburguesas y papas fritas. Rivadavia 883, Magdalena. Todos los días de 12 a 15 y de 20 a 23:30.",
  announcement: "Tienda de muestra armada por Ventra para Venizio: probá armar un pedido y el cupón VENI10. No se envía a ningún lado.",
  categoryImages: {},
  hours: [0, 1, 2, 3, 4, 5, 6].map(() => allDay),
  pickupEnabled: true,
  deliveryEnabled: true,
  deliveryCost: 1500,
  deliveryZone: "Magdalena",
  minOrder: 0,
  paymentMethods: ["Efectivo", "Transferencia"],
  showOutOfStock: true,
  catalogParts: 1,
  couponsEnabled: true,
  extraGroups,
  updatedAt: admin.firestore.FieldValue.serverTimestamp(),
};

async function uploadPhotos(dir) {
  const fs = require("fs"), path = require("path"), crypto = require("crypto");
  const bucket = admin.storage().bucket("ventra-9cba5.firebasestorage.app");
  const types = { ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png" };
  const urls = {};
  for (const f of fs.readdirSync(dir).filter((x) => types[path.extname(x)])) {
    const token = crypto.randomUUID(), dest = `ventra_stores/${STORE_ID}/products/${f}`;
    await bucket.upload(path.join(dir, f), { destination: dest, metadata: { contentType: types[path.extname(f)],
      cacheControl: "public,max-age=86400", metadata: { firebaseStorageDownloadTokens: token } } });
    urls[path.basename(f, path.extname(f))] = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
  }
  return urls;
}

(async () => {
  const ref = db.collection("ventra_stores").doc(STORE_ID);
  if (process.argv.includes("--borrar")) {
    await ref.collection("coupons").doc("VENI10").delete();
    await ref.collection("catalog").doc("p0").delete();
    await ref.delete();
    const s = await db.collection("ventra_store_slugs").doc(SLUG).get();
    if (s.exists && s.data().storeId === STORE_ID) await s.ref.delete();
    console.log("Tienda de muestra borrada y dirección liberada.");
    return;
  }
  const fi = process.argv.indexOf("--fotos");
  if (fi < 0) throw new Error("Falta --fotos <carpeta>: sin las fotos la tienda queda sin imágenes");
  const u = await uploadPhotos(process.argv[fi + 1]);
  items.forEach((p) => { if (u[p.foto]) p.imageUrl = u[p.foto]; delete p.foto; });
  if (u.logo) cfg.logoUrl = u.logo;
  if (u.cover) cfg.bannerUrl = u.cover;
  Object.assign(cfg.categoryImages, { [COM]: u["combo-doble"], [HAM]: u.venizio, [PAP]: u.papas, [BEB]: u.coca });
  console.log(`Fotos subidas: ${Object.keys(u).length}`);

  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  await ref.collection("coupons").doc("VENI10").set({ code: "VENI10", type: "percent", value: 10, active: true, label: "10 % de descuento" }, { merge: true });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}  (${items.length} productos)` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
})().catch((e) => { console.error(e); process.exit(1); });
