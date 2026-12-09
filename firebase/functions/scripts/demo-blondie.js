// Tienda de muestra para Blondie Craft Bar (Magdalena) — para mostrarles cómo quedaría su tienda.
// Sin dueño (ownerUid vacío), isDemo: true. Carta armada con su Instagram (@blondiecraftbar), 2026-12-04.
// Precios reales (de sus publicaciones): Doble o Nada $14.000, Cuádruple Néctar $18.500, sándwich de mila
// de pollo completo $10.000, mila napo + fritas $17.000 y las promos. El resto son de referencia.
// Fotos de Pexels (uso libre); el logo es el de su perfil (--fotos <carpeta con logo.jpg>).
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-blondie.js --fotos <dir>   → crea o actualiza la tienda
//   node scripts/demo-blondie.js --borrar        → la borra y libera la dirección
const admin = require("firebase-admin");
const { claim } = require("../store-slugs");

admin.initializeApp({ projectId: "ventra-9cba5" });
const db = admin.firestore();

const STORE_ID = "demo_blondie";
const SLUG = "blondie";
const px = (id, w = 800) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}`;

const BUR = "Hamburguesas", SAN = "Sándwiches y milanesas", PIZ = "Pizzas", PAP = "Papas",
  BIR = "Cerveza artesanal", TRA = "Tragos";

let n = 0;
const P = (category, name, price, description, img, rank = 0) =>
  ({ productId: `bl${String(++n).padStart(2, "0")}`, name, price, category, description, inStock: true, unit: "UNIT",
    imageUrl: px(img), ...(rank ? { rank } : {}) });

const items = [
  P(BUR, "DOBLE O NADA", 14000, "Dos medallones y mucho cheddar. Todo el sabor que necesitás para cortar la semana.", 1639557, 1),
  P(BUR, "REINA ROJA", 13500, "La reina de la casa. Pedí dos y salen $25.000.", 1633578, 2),
  P(BUR, "BRUTA BURGER", 16500, "Bien cargada, para los que vienen con hambre de verdad.", 3219483, 3),
  P(BUR, "CUÁDRUPLE NÉCTAR", 18500, "Cuatro medallones. Para alentar como se debe.", 2983101, 4),
  P(BUR, "CLÁSICA", 12000, "Medallón, cheddar, lechuga, tomate y salsa de la casa.", 2702674),
  P(BUR, "CHEDDAR BACON", 13500, "Doble medallón, cheddar y panceta crocante.", 13573666),

  P(SAN, "SÁNDWICH DE MILANESA DE POLLO COMPLETO", 10000, "Bien cargado: milanesa de pollo, lechuga, tomate, jamón, queso y huevo.", 1199960, 5),
  P(SAN, "MILA NAPO DE POLLO + FRITAS", 17000, "Milanesa de pollo a la napolitana con papas fritas.", 6941010),

  P(PIZ, "PIZZA ESPECIAL", 12000, "Salsa, muzzarella, jamón, morrones y aceitunas.", 1146760),
  P(PIZ, "PIZZA MUZZA", 9500, "Salsa de tomate, muzzarella y orégano.", 2147491),

  P(PAP, "PAPAS FRITAS", 6000, "Porción para compartir.", 1583884),
  P(PAP, "PAPAS CHEDDAR Y BACON", 8500, "Papas fritas con cheddar fundido y panceta.", 115740),

  P(BIR, "PINTA RUBIA", 4500, "Cerveza artesanal de nuestra selección argentina.", 1552630),
  P(BIR, "PINTA ROJA", 4500, "Cerveza artesanal de nuestra selección argentina.", 1269043),
  P(BIR, "PINTA IPA", 5000, "Cerveza artesanal de nuestra selección argentina.", 1269043),

  P(TRA, "APEROL SPRITZ", 7000, "Aperol, espumante y soda. Preguntá por el 2x1.", 338713),
  P(TRA, "GIN TONIC", 7000, "Gin, tónica y botánicos.", 5947042),
  P(TRA, "FERNET CON COCA", 6000, "El de siempre.", 5947042),
];
const id = (name) => items.find((p) => p.name === name).productId;
const PINTAS = items.filter((p) => p.category === BIR).map((p) => p.productId);

const opt = (oid, name, price = 0) => ({ id: oid, name, price });
const extraGroups = [
  { id: "agregados", name: "Agregados", min: 0, max: 3, categories: [BUR], productIds: [], active: true, options: [
    opt("cheddar", "Extra cheddar", 1000), opt("bacon", "Panceta", 1500), opt("huevo", "Huevo", 800), opt("medallon", "Medallón extra", 3000) ] },
];

// Promos de sus publicaciones (noviembre y diciembre de 2026)
const onlinePromos = [
  { id: "reina2", name: "La Reina Roja se comparte", qty: 2, price: 25000, productIds: [id("REINA ROJA")] },
  { id: "aperol2x1", name: "2x1 en Aperol", label: "2x1", qty: 2, ratio: 0.5, productIds: [id("APEROL SPRITZ")] },
];
const onlineCombos = [
  { id: "bruta-pinta", name: "Bruta + pinta", price: 20000, groups: [{ qty: 1, productIds: [id("BRUTA BURGER")] }, { qty: 1, productIds: PINTAS }] },
  { id: "pizzas", name: "Plan de pizza", price: 20000, groups: [{ qty: 1, productIds: [id("PIZZA ESPECIAL")] }, { qty: 1, productIds: [id("PIZZA MUZZA")] }] },
];

const allDay = { open: true, from: "00:00", to: "23:59", ranges: [{ from: "00:00", to: "23:59" }] };

const cfg = {
  claimed: true,
  isPublished: true,
  isDemo: true,
  ownerUid: "",
  subdomain: SLUG,
  businessName: "Blondie Craft Bar",
  storeName: "Blondie Craft Bar",
  rubro: "GASTRONOMIA",
  brandColor: "#C8102E",
  primaryColor: "#C8102E",
  description: "Las mejores hamburguesas de Magdalena y una selección argentina de cerveza artesanal. Irigoyen y 11 de Septiembre. Miércoles a domingos desde las 19 hs.",
  announcement: "Tienda de muestra armada por Ventra para Blondie: probá armar un pedido. Los precios son de referencia y no se envía a ningún lado.",
  bannerUrl: px(2983101, 1400),
  categoryImages: {
    [BUR]: px(1639557), [SAN]: px(1199960), [PIZ]: px(1146760), [PAP]: px(1583884), [BIR]: px(1552630), [TRA]: px(338713),
  },
  hours: [0, 1, 2, 3, 4, 5, 6].map(() => allDay),
  pickupEnabled: true,
  deliveryEnabled: true,
  deliveryCost: 1500,
  freeDeliveryFrom: 40000,
  deliveryZone: "Magdalena",
  minOrder: 0,
  paymentMethods: ["Efectivo", "Transferencia", "Mercado Pago"],
  showOutOfStock: true,
  catalogParts: 1,
  extraGroups,
  onlinePromos,
  onlineCombos,
  updatedAt: admin.firestore.FieldValue.serverTimestamp(),
};

async function uploadLogo(dir) {
  const fs = require("fs"), path = require("path"), crypto = require("crypto");
  const file = path.join(dir, "logo.jpg");
  if (!fs.existsSync(file)) return null;
  const bucket = admin.storage().bucket("ventra-9cba5.firebasestorage.app");
  const token = crypto.randomUUID(), dest = `ventra_stores/${STORE_ID}/logo.jpg`;
  await bucket.upload(file, { destination: dest, metadata: { contentType: "image/jpeg", cacheControl: "public,max-age=86400",
    metadata: { firebaseStorageDownloadTokens: token } } });
  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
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
  if (fi > 0) { const u = await uploadLogo(process.argv[fi + 1]); if (u) { cfg.logoUrl = u; console.log("Logo subido"); } }
  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}  (${items.length} productos)` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
})().catch((e) => { console.error(e); process.exit(1); });
