// Tienda de muestra para Barba Roja (minutas, pizzas, empanadas y sándwiches, Magdalena) — para mostrarles su tienda.
// Sin dueño (ownerUid vacío), isDemo: true. Carta y precios: la lista que mandan por WhatsApp (2026-12-04).
// Fotos: las 4 de su Instagram (@barba_rojamgd) donde corresponden, portada armada con 3 de ellas, logo de su
// perfil; el resto de Pexels (uso libre). Las propias se suben con --fotos <carpeta>.
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-barbaroja.js --fotos <dir>   → crea o actualiza la tienda
//   node scripts/demo-barbaroja.js --borrar        → la borra y libera la dirección
const admin = require("firebase-admin");
const { claim } = require("../store-slugs");

admin.initializeApp({ projectId: "ventra-9cba5" });
const db = admin.firestore();

const STORE_ID = "demo_barbaroja";
const SLUG = "barbaroja";
const px = (id, w = 800) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}`;

const SAN = "Sándwiches", HAM = "Hamburguesas", MIL = "Milanesas", TOR = "Tortillas",
  PIZ = "Pizzas caseras", EMP = "Empanadas rotiseras", ESP = "Empanadas fritas especiales", PAP = "Papas";
const CON_PAPAS = " Viene con papas fritas.";

let n = 0;
// foto: número = Pexels; texto = foto propia subida con --fotos
const P = (category, name, price, description, foto, rank = 0) =>
  ({ productId: `br${String(++n).padStart(2, "0")}`, name, price, category, description, inStock: true, unit: "UNIT",
    foto, ...(rank ? { rank } : {}) });

const items = [
  P(SAN, "SÁNDWICH DE MILANESA", 13500, "De pollo o carne, con lechuga y tomate." + CON_PAPAS, "sandwich-mila", 1),
  P(SAN, "SÁNDWICH DE MILANESA COMPLETO", 16000, "De pollo o carne, con jamón, queso, lechuga, tomate y huevo." + CON_PAPAS, "sandwich-mila", 2),
  P(SAN, "SÁNDWICH DE BONDIOLA", 13000, "Jamón, queso, cebolla caramelizada y salsa barbacoa." + CON_PAPAS, 1199960),
  P(SAN, "LOMITO COMPLETO", 14500, "Jamón, queso, lechuga, tomate y huevo." + CON_PAPAS, 1199960),
  P(SAN, "LOMITO EXPLOSIVO", 15500, "Cheddar, panceta, barbacoa y cebolla caramelizada." + CON_PAPAS, 1199960),
  P(SAN, "SÁNDWICH DE TAPA DE ASADO", 17000, "Con vegetales asados y queso tybo." + CON_PAPAS, 1199960),
  P(SAN, "SÁNDWICH DE ALBÓNDIGAS", 13000, "Albóndigas en salsa con muzzarella." + CON_PAPAS, "albondigas", 3),

  P(HAM, "CLÁSICA COMPLETA", 12000, "Medallón de carne, lechuga, tomate, jamón y queso." + CON_PAPAS, 1633578),
  P(HAM, "EXPLOSIVA", 13000, "Medallón de carne, cheddar, panceta, cebolla caramelizada y salsa barbacoa." + CON_PAPAS, 3219483),

  P(MIL, "MILANESA SOLA", 12000, "De carne o pollo. Come 1, pican 2." + CON_PAPAS, "mila-caballo"),
  P(MIL, "MILANESA A CABALLO", 13000, "De carne o pollo, con huevo frito. Come 1, pican 2." + CON_PAPAS, "mila-caballo", 4),
  P(MIL, "MILANESA NAPOLITANA", 14000, "De carne o pollo. Come 1, pican 2." + CON_PAPAS, "mila-caballo"),
  P(MIL, "MILANESA FUGAZZETA", 14000, "De carne o pollo. Come 1, pican 2." + CON_PAPAS, "mila-caballo"),
  P(MIL, "MILANESA EXPLOSIVA", 15000, "De carne o pollo. Come 1, pican 2." + CON_PAPAS, "mila-caballo"),

  P(TOR, "TORTILLA DE PAPAS CLÁSICA", 9000, "Para dos.", null),
  P(TOR, "TORTILLA DE PAPAS RELLENA", 11500, "Rellena de jamón y muzzarella. Para dos.", null),

  P(PIZ, "MUZZA", 11000, "Pizza casera.", 6605214, 5),
  P(PIZ, "CALABRESA", 13000, "Pizza casera.", 1653877),
  P(PIZ, "ROQUEFORT", 13000, "Pizza casera.", 1566837),
  P(PIZ, "FUGAZZETA", 13000, "Pizza casera.", 1566837),
  P(PIZ, "NAPOLITANA", 13500, "Pizza casera.", 2619970),
  P(PIZ, "JAMÓN Y MORRONES", 14000, "Pizza casera.", 5175513),
  P(PIZ, "PANCETA Y VERDEO", 14000, "Pizza casera.", 1566837),
  P(PIZ, "FRANCESA", 15000, "Roquefort y cebolla caramelizada.", 1566837),
  P(PIZ, "PANCETA Y HUEVO FRITO", 15000, "Pizza casera.", 1566837),
  P(PIZ, "PRIMAVERA", 15000, "Tomate y huevo duro.", 2619970),

  P(EMP, "EMPANADA DE CARNE", 2000, "Frita o al horno. Docena $22.000, media docena $11.000.", "empanadas"),
  P(EMP, "EMPANADA DE POLLO", 2000, "Frita o al horno. Docena $22.000, media docena $11.000.", "empanadas"),
  P(EMP, "EMPANADA DE JAMÓN Y QUESO", 2000, "Frita o al horno. Docena $22.000, media docena $11.000.", "empanadas"),
  P(EMP, "EMPANADA DE CEBOLLA Y QUESO", 2000, "Frita o al horno. Docena $22.000, media docena $11.000.", "empanadas"),

  P(ESP, "EMPANADA CHEESEBURGER", 2500, "Frita. Docena $25.000, media docena $13.000.", "empanadas"),
  P(ESP, "EMPANADA BONDIOLA A LA BARBACOA", 2500, "Frita. Docena $25.000, media docena $13.000.", "empanadas"),
  P(ESP, "EMPANADA MATAMBRE A LA PIZZA", 2500, "Frita. Docena $25.000, media docena $13.000.", "empanadas"),

  P(PAP, "PAPAS GRANDES", 8500, "Porción grande.", 1583884),
  P(PAP, "PAPAS CON CHEDDAR, PANCETA Y VERDEO", 11500, "Porción grande.", 115740),
];
const ids = (cat) => items.filter((p) => p.category === cat).map((p) => p.productId);
const MILAS = [...ids(MIL), ...items.filter((p) => /^SÁNDWICH DE MILANESA/.test(p.name)).map((p) => p.productId)];

const opt = (oid, name, price = 0) => ({ id: oid, name, price });
const extraGroups = [
  { id: "mila", name: "¿Carne o pollo?", min: 1, max: 1, categories: [], productIds: MILAS, active: true, options: [
    opt("carne", "Carne"), opt("pollo", "Pollo") ] },
  { id: "coccion", name: "¿Frita o al horno?", min: 1, max: 1, categories: [EMP], productIds: [], active: true, options: [
    opt("frita", "Frita"), opt("horno", "Al horno") ] },
  { id: "medallon", name: "Medallón extra", min: 0, max: 2, categories: [HAM], productIds: [], active: true, options: [
    opt("cheddar", "Medallón extra con cheddar", 4000), opt("tybo", "Medallón extra con queso tybo", 4000) ] },
  { id: "agregados", name: "Agregados", min: 0, max: 2, categories: [SAN, HAM, MIL], productIds: [], active: true, options: [
    opt("huevo", "Huevo frito", 700), opt("papas", "Papas con cheddar, panceta y verdeo", 3500) ] },
];

// Docena y media docena, se mezclan los gustos
const onlinePromos = [
  { id: "emp12", name: "Docena de empanadas", qty: 12, price: 22000, productIds: ids(EMP) },
  { id: "emp6", name: "Media docena de empanadas", qty: 6, price: 11000, productIds: ids(EMP) },
  { id: "esp12", name: "Docena de especiales", qty: 12, price: 25000, productIds: ids(ESP) },
  { id: "esp6", name: "Media docena de especiales", qty: 6, price: 13000, productIds: ids(ESP) },
];

const allDay = { open: true, from: "00:00", to: "23:59", ranges: [{ from: "00:00", to: "23:59" }] };

const cfg = {
  claimed: true,
  isPublished: true,
  isDemo: true,
  ownerUid: "",
  subdomain: SLUG,
  businessName: "Barba Roja",
  storeName: "Barba Roja",
  rubro: "GASTRONOMIA",
  brandColor: "#D62718",
  primaryColor: "#D62718",
  description: "Minutas, pizzas, empanadas y los mejores sándwiches de Magdalena. Miércoles a domingo de 19:30 a 23:00.",
  announcement: "Tienda de muestra armada por Ventra para Barba Roja: probá armar un pedido. No se envía a ningún lado.",
  categoryImages: { [PIZ]: px(6605214), [PAP]: px(1583884), [HAM]: px(1633578) },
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
  onlinePromos,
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
  if (fi < 0) throw new Error("Falta --fotos <carpeta>: sin las fotos propias la tienda queda incompleta");
  const u = await uploadPhotos(process.argv[fi + 1]);
  items.forEach((p) => {
    if (typeof p.foto === "number") p.imageUrl = px(p.foto);
    else if (p.foto && u[p.foto]) p.imageUrl = u[p.foto];
    delete p.foto;
  });
  if (u.logo) cfg.logoUrl = u.logo;
  if (u.banner) cfg.bannerUrl = u.banner;
  Object.assign(cfg.categoryImages, { [SAN]: u["sandwich-mila"], [MIL]: u["mila-caballo"], [EMP]: u.empanadas, [ESP]: u.empanadas });
  console.log(`Fotos subidas: ${Object.keys(u).length}`);

  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}  (${items.length} productos)` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
})().catch((e) => { console.error(e); process.exit(1); });
