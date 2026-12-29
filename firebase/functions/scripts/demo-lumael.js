// Tienda de muestra para Lumael, helados artesanales de Magdalena (@lumaeldeliverys.mgd_). 2026-12-17.
// Estilo propio "Mostrador de heladería" (cfg.skin 'heladeria', firebase/tienda/heladeria.js).
// REAL (de su Instagram): nombre, logo, WhatsApp, tacitas de 120 cm³ para eventos (uno o dos gustos) y los 33 gustos;
//   y de su mensaje automático (17/12): precios, todos los días de 13 a 00, envío por cadetería de terceros $2.000 en el casco urbano (+$400 con lluvia), que no va en el total, y retiro en Lavalle 1812.
// DE EJEMPLO, a confirmar con Lumael: máximo de gustos de cada pote y medios de pago.
// Sin dueño (ownerUid vacío) e isDemo: los pedidos solo arman el WhatsApp, pero OJO: va a su número verdadero.
//
// Uso (desde firebase/functions, con gcloud auth application-default login), DESPUÉS de publicar hosting:tienda:
//   node scripts/demo-lumael.js --fotos ../../docs/lumael-fotos   → crea o actualiza la tienda
//   node scripts/demo-lumael.js                                   → actualiza conservando el logo
//   node scripts/demo-lumael.js --borrar                          → la borra y libera la dirección
// Vista previa sin nube: tools/preview/tienda-lumael.js usa buildCfg() e ITEMS de acá.
const STORE_ID = "demo_lumael";
const SLUG = "lumael";

const ITEMS = [
  { productId: "lu-cuarto", name: "¼ kg", price: 7000, max: 3, category: "Potes", description: "Hasta 3 gustos." },
  { productId: "lu-medio", name: "½ kg", price: 12000, max: 4, category: "Potes", description: "Hasta 4 gustos." },
  { productId: "lu-kilo", name: "1 kg", price: 20000, max: 5, category: "Potes", description: "Hasta 5 gustos." },
  { productId: "lu-vasito", name: "Tacita de 120 cm³", price: 4000, max: 2, category: "Potes", description: "Uno o dos gustos, en la porción justa. Para un evento, elegí cuántas necesitás y encargalas con anticipación." },
].map((p) => ({ ...p, inStock: true, unit: "UNIT" }));

// Los que mostraron en su Instagram, con lo que cuentan de cada uno
const CASA = {
  "Romanoff": "Dulce de leche con un toque de licor y bombones Cabsha",
  "Kindito": "Remolino de chocolate blanco con chocolate negro intenso",
  "Chocolate Rocher": "Intenso, con avellanas",
  "Mascarpone con frutos del bosque": "Cremoso, con fruta",
  "Lemon pie": "Fresco, con masa",
  "Crema del cielo": "El sabor que divide al mundo en dos",
};
// La carta completa, tal cual su historia destacada "Sabores" (captura del 17/12/2026)
const GUSTOS = ["Dulce de leche", "Dulce de leche granizado", "Dulce de leche doble", "Romanoff", "Chocolate", "Chocolate con almendras", "Chocolate Rocher", "Bombón irlandés",
  "Chocolate patagónico", "Kindito", "Marroc", "Menta granizada", "Pistacho", "Tramontana Lumael", "Banana split", "Flan con dulce de leche y caramelo", "Vainilla", "Mantecol", "Sambayón",
  "Crema Oreo", "Americana", "Granizado", "Crema del cielo", "Mascarpone con frutos del bosque", "Frutos del bosque", "Frutilla a la crema", "Frutilla al agua", "Cereza", "Frutilla a la reina",
  "Mousse de limón", "Limón al agua", "Lemon pie", "Higo"];
const slugify = (s) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "");

function buildCfg(urls = {}) {
  return {
    claimed: true,
    isPublished: true,
    isDemo: true,
    ownerUid: "",
    subdomain: SLUG,
    businessName: "Lumael",
    storeName: "Lumael",
    rubro: "GASTRONOMIA",
    skin: "heladeria",
    brandColor: "#2B4D92",
    primaryColor: "#2B4D92",
    instagram: "lumaeldeliverys.mgd_",
    whatsappNumber: "2221413070",
    address: "Lavalle 1812, Magdalena",
    description: "Helados artesanales en Magdalena. Delivery todos los días de 13 a 00.",
    announcement: "Tienda de muestra",
    hours: Array.from({ length: 7 }, () => ({ open: true, from: "13:00", to: "00:00" })),
    deliveryEnabled: true,
    // No tienen reparto propio: lo lleva GoDelivery o a veces otra cadetería, y se le paga aparte. NO va en el total.
    deliveryCost: 0,
    deliveryNote: "$2.000, se paga aparte",
    deliveryZone: "casco urbano de Magdalena",
    deliveryExtra: "El envío no está incluido en el total: lo lleva una cadetería (GoDelivery u otra) y se lo pagás al cadete. Son $2.000, y $400 más los días de lluvia.",
    pickupEnabled: true,
    minOrder: 0,
    paymentMethods: ["Efectivo", "Transferencia"],
    showOutOfStock: true,
    catalogParts: 1,
    extraGroups: [{
      id: "gustos", name: "Gustos", active: true, min: 1, max: Math.max(...ITEMS.map((p) => p.max)),
      maxBy: Object.fromEntries(ITEMS.map((p) => [p.productId, p.max])),
      productIds: ITEMS.map((p) => p.productId), categories: [],
      options: GUSTOS.map((name) => ({ id: slugify(name), name, price: 0 })),
    }],
    heladeria: {
      line1: "Elegí tu pote,", line2: "armá tus gustos",
      sub: "Helado artesanal de Magdalena, en tu casa todos los días de 13 a 00.",
      casa: CASA,
      combo: { title: "El cuarto perfecto", productId: "lu-cuarto", text: "Chocolate Rocher, mascarpone con frutos del bosque y lemon pie: intenso, cremoso y fresco.", gustos: ["Chocolate Rocher", "Mascarpone con frutos del bosque", "Lemon pie"], cta: "Quiero este" },
      evento: { productId: "lu-vasito", title: "¿Tenés un evento?", text: "Tacitas de 120 cm³ con uno o dos gustos, prácticas y en la porción justa. Ideales para cumpleaños. Encargalas con anticipación." },
    },
    ...(urls.logo ? { logoUrl: urls.logo } : {}),
  };
}

module.exports = { buildCfg, ITEMS, STORE_ID, SLUG };

async function main() {
  const admin = require("firebase-admin");
  const { claim } = require("../store-slugs");
  admin.initializeApp({ projectId: "ventra-9cba5" });
  const db = admin.firestore();
  const ref = db.collection("ventra_stores").doc(STORE_ID);

  if (process.argv.includes("--borrar")) {
    await ref.collection("catalog").doc("p0").delete();
    await ref.delete();
    const s = await db.collection("ventra_store_slugs").doc(SLUG).get();
    if (s.exists && s.data().storeId === STORE_ID) await s.ref.delete();
    console.log("Tienda borrada y dirección liberada.");
    return;
  }

  const items = ITEMS.map(({ max, ...p }) => p);
  let urls = {};
  const fi = process.argv.indexOf("--fotos");
  if (fi >= 0) {
    const fs = require("fs"), path = require("path"), crypto = require("crypto");
    const bucket = admin.storage().bucket("ventra-9cba5.firebasestorage.app");
    const dir = process.argv[fi + 1];
    for (const f of ["logo.png"]) {
      if (!fs.existsSync(path.join(dir, f))) continue;
      const token = crypto.randomUUID(), dest = `ventra_stores/${STORE_ID}/products/${f}`;
      await bucket.upload(path.join(dir, f), { destination: dest, metadata: { contentType: f.endsWith(".png") ? "image/png" : "image/jpeg",
        cacheControl: "public,max-age=86400", metadata: { firebaseStorageDownloadTokens: token } } });
      urls[f.replace(/\.(jpg|png)$/, "")] = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
    }
    console.log(`Fotos subidas: ${Object.keys(urls).length}`);
  }

  const cfg = buildCfg(urls);
  cfg.updatedAt = admin.firestore.FieldValue.serverTimestamp();
  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
