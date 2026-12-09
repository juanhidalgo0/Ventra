// Tienda de muestra para Don Burger (lomos y burgers, Ituzaingó 888, Magdalena) — para mostrarles su tienda.
// Sin dueño (ownerUid vacío), isDemo: true. Carta de las placas que pasaron (2026-12-04):
// - Precios de las placas nuevas: menú de 6 burgers y combos de pollo frito / box.
// - Sándwiches, papas y medallón extra solo están en la placa vieja: se usan esos precios (pueden haber subido).
// Fotos recortadas de sus placas, portada armada con 3 y logo de su perfil (@donburgerlomos), con --fotos <carpeta>.
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-donburger.js --fotos <dir>   → crea o actualiza la tienda
//   node scripts/demo-donburger.js --borrar        → la borra y libera la dirección
const admin = require("firebase-admin");
const { claim } = require("../store-slugs");

admin.initializeApp({ projectId: "ventra-9cba5" });
const db = admin.firestore();

const STORE_ID = "demo_donburger";
const SLUG = "donburger";
const px = (id, w = 800) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}`;

const HAM = "Hamburguesas", POL = "Pollo frito", BOX = "Box para compartir", SAN = "Sándwiches", PAP = "Papas fritas";

let n = 0;
const P = (category, name, price, description, foto, rank = 0) =>
  ({ productId: `db${String(++n).padStart(2, "0")}`, name, price, category, description, inStock: true, unit: "UNIT",
    foto, ...(rank ? { rank } : {}) });

const items = [
  P(HAM, "TRIPLE DONBURGER", 15000, "Triple carne, cheddar, panceta, huevo, cebolla caramelizada y salsa Donbig.", "triple", 1),
  P(HAM, "MITI MITI", 12000, "Doble carne, tybo, cheddar, panceta y cebolla caramelizada.", "miti", 3),
  P(HAM, "CHICKEN BURGER", 10000, "Cheddar, pollo crocante, lechuga, panceta y barbacoa.", "chicken", 4),
  P(HAM, "FAVORITA", 10000, "Carne, tybo, panceta, cebolla caramelizada, lechuga y salsa Donbig.", "favorita"),
  P(HAM, "COKI BURGER", 10000, "Carne, tybo, panceta, cebolla crispy y barbacoa.", "coki"),
  P(HAM, "COMPLETA", 9000, "Carne, lechuga, tomate, jamón, queso y huevo.", "completa"),

  P(POL, "BANDEJA DE POLLO", 11000, "4 piezas de pollo frito + papas fritas.", "pollo"),
  P(POL, "POLLO PARA COMPARTIR", 16000, "8 piezas de pollo frito, 3 salsas a elección + papas fritas.", "pollo", 2),
  P(POL, "POLLO FAMILIAR", 29500, "16 piezas de pollo frito, 5 salsas a elección + papas fritas.", "pollo"),

  P(BOX, "BOX PARA 2", 23000, "6 piezas de pollo + 2 burgers cheddar y panceta, con papas fritas. ¡El combo perfecto!", "box", 5),
  P(BOX, "BOX PARA 3", 29000, "9 piezas de pollo + 3 burgers cheddar y panceta, con papas fritas.", "box"),

  P(SAN, "LOMO COMPLETO", 11000, "Lechuga, tomate, jamón, queso y huevo.", "lomo"),
  P(SAN, "LOMO DONBURGER", 12500, "Cheddar, panceta, cebolla caramelizada, huevo y salsa Donbig.", "lomo"),
  P(SAN, "BONDIOLA COMPLETO", 9500, "Lechuga, tomate, jamón, queso y huevo.", "lomo"),
  P(SAN, "BONDIOLA DONBURGER", 11000, "Cheddar, panceta, cebolla caramelizada, huevo y salsa Donbig.", "lomo"),

  P(PAP, "PAPAS CLÁSICAS", 5500, "Porción de papas fritas.", 1583884),
  P(PAP, "SALCHIPAPAS", 7500, "Papas fritas con salchichas.", 1583884),
  P(PAP, "PAPAS CHEDDAR Y PANCETA", 7500, "Papas fritas con cheddar y panceta.", "papas-cheddar"),
  P(PAP, "PAPAS Y POLLO", 11000, "Papas fritas con pollo frito.", "pollo"),
];

const opt = (oid, name, price = 0) => ({ id: oid, name, price });
const extraGroups = [
  { id: "medallon", name: "Medallón extra", min: 0, max: 2, categories: [HAM], productIds: [], active: true, options: [
    opt("medallon", "Medallón extra", 3000) ] },
];

const allDay = { open: true, from: "00:00", to: "23:59", ranges: [{ from: "00:00", to: "23:59" }] };

const cfg = {
  claimed: true,
  isPublished: true,
  isDemo: true,
  ownerUid: "",
  subdomain: SLUG,
  businessName: "Don Burger",
  storeName: "Don Burger",
  rubro: "GASTRONOMIA",
  brandColor: "#D9531E",
  primaryColor: "#D9531E",
  description: "Lomos, burgers y pollo frito. Siempre es buena idea. Ituzaingó 888, Magdalena. De 19 a 00 hs.",
  announcement: "Tienda de muestra armada por Ventra para Don Burger: probá armar un pedido. No se envía a ningún lado.",
  categoryImages: {},
  hours: [0, 1, 2, 3, 4, 5, 6].map(() => allDay),
  pickupEnabled: true,
  deliveryEnabled: true,
  deliveryCost: 1500,
  deliveryZone: "Magdalena",
  minOrder: 0,
  paymentMethods: ["Efectivo", "Transferencia", "Mercado Pago"],
  showOutOfStock: true,
  catalogParts: 1,
  extraGroups,
  updatedAt: admin.firestore.FieldValue.serverTimestamp(),
};

async function uploadPhotos(dir) {
  const fs = require("fs"), path = require("path"), crypto = require("crypto");
  const bucket = admin.storage().bucket("ventra-9cba5.firebasestorage.app");
  const urls = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jpg"))) {
    const token = crypto.randomUUID(), dest = `ventra_stores/${STORE_ID}/products/${f}`;
    await bucket.upload(path.join(dir, f), { destination: dest, metadata: { contentType: "image/jpeg",
      cacheControl: "public,max-age=86400", metadata: { firebaseStorageDownloadTokens: token } } });
    urls[f.replace(/\.jpg$/, "")] = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
  }
  return urls;
}

(async () => {
  const ref = db.collection("ventra_stores").doc(STORE_ID);
  if (process.argv.includes("--borrar")) {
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
  items.forEach((p) => { p.imageUrl = typeof p.foto === "number" ? px(p.foto) : u[p.foto]; if (!p.imageUrl) delete p.imageUrl; delete p.foto; });
  if (u.logo) cfg.logoUrl = u.logo;
  if (u.banner) cfg.bannerUrl = u.banner;
  Object.assign(cfg.categoryImages, { [HAM]: u.triple, [POL]: u.pollo, [BOX]: u.box, [SAN]: u.lomo, [PAP]: u["papas-cheddar"] });
  console.log(`Fotos subidas: ${Object.keys(u).length}`);

  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}  (${items.length} productos)` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
})().catch((e) => { console.error(e); process.exit(1); });
