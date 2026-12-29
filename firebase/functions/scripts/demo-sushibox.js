// Tienda de prueba para Sushi Box Magdalena (@sushiboxmagdalena), gratis (tía del dueño de Ventra). 2026-12-15.
// Arranca el miércoles 17/12: un solo producto, el box de 18 piezas a $18.000, con pedido anticipado y entrega a la noche.
// Página oscura con motivo japonés (theme 'dark' + pattern 'seigaiha', rojo bermellón).
// Sin dueño (ownerUid vacío) e isDemo: los pedidos solo arman el WhatsApp. WhatsApp del comercio: pendiente.
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-sushibox.js --fotos ../../docs/sushibox-fotos   → crea o actualiza la tienda
//   node scripts/demo-sushibox.js                                     → actualiza conservando las fotos
//   node scripts/demo-sushibox.js --borrar                            → la borra y libera la dirección
// Vista previa sin nube: tools/preview/tienda-sushibox.js usa buildCfg() e ITEMS de acá.
const STORE_ID = "demo_sushibox";
const SLUG = "sushibox";
const CAT = "Sushi";

const ITEMS = [
  { productId: "sb01", name: "SUSHI BOX · 18 PIEZAS", price: 18000, category: CAT, inStock: true, unit: "UNIT", foto: "box",
    description: "18 piezas surtidas, de todo un poco: nigiris, piezas con salmón, calentitos y piezas coronadas en palta o salmón. " +
      "Todo de calidad y con lo mejor. Viene en su caja." },
];

function buildCfg(urls = {}) {
  return {
    claimed: true,
    isPublished: true,
    isDemo: true,
    ownerUid: "",
    subdomain: SLUG,
    businessName: "Sushi Box Magdalena",
    storeName: "Sushi Box Magdalena",
    rubro: "GASTRONOMIA",
    theme: "dark",
    pattern: "seigaiha",
    brandColor: "#D7263D",
    primaryColor: "#D7263D",
    instagram: "sushiboxmagdalena",
    description: "Sushi casero en caja, de todo un poco. Magdalena. Pedidos anticipados, siempre para la noche.",
    announcement: "Tienda de prueba de Sushi Box: armá tu pedido para el miércoles",
    preorderNote: "Tomamos pedidos con anticipación para el miércoles 17/12 a la noche.",
    pickupEnabled: true,
    pickupEta: "miércoles a la noche",
    deliveryEnabled: false,
    minOrder: 0,
    paymentMethods: ["Efectivo", "Transferencia"],
    showOutOfStock: true,
    catalogParts: 1,
    ...(urls.logo ? { logoUrl: urls.logo } : {}),
    ...(urls.mascota ? { mascotUrl: urls.mascota } : {}),
    ...(urls.box ? { categoryImages: { [CAT]: urls.box } } : {}),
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

  const items = ITEMS.map((p) => ({ ...p }));
  let urls = {};
  const fi = process.argv.indexOf("--fotos");
  if (fi >= 0) {
    const fs = require("fs"), path = require("path"), crypto = require("crypto");
    const bucket = admin.storage().bucket("ventra-9cba5.firebasestorage.app");
    const dir = process.argv[fi + 1];
    for (const f of ["box.jpg", "logo.jpg", "mascota.png"]) {
      if (!fs.existsSync(path.join(dir, f))) continue;
      const token = crypto.randomUUID(), dest = `ventra_stores/${STORE_ID}/products/${f}`;
      await bucket.upload(path.join(dir, f), { destination: dest, metadata: { contentType: f.endsWith(".png") ? "image/png" : "image/jpeg",
        cacheControl: "public,max-age=86400", metadata: { firebaseStorageDownloadTokens: token } } });
      urls[f.replace(/\.(jpg|png)$/, "")] = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
    }
    items.forEach((p) => { if (urls[p.foto]) p.imageUrl = urls[p.foto]; delete p.foto; });
    console.log(`Fotos subidas: ${Object.keys(urls).length}`);
  } else {
    const prev = await ref.collection("catalog").doc("p0").get();
    const old = new Map((prev.exists ? prev.data().items || [] : []).map((p) => [p.productId, p.imageUrl]));
    if (!old.size) throw new Error("La tienda no existe todavía: usá --fotos <carpeta> la primera vez");
    items.forEach((p) => { if (old.get(p.productId)) p.imageUrl = old.get(p.productId); delete p.foto; });
  }

  const cfg = buildCfg(urls);
  if (!Object.keys(urls).length) { delete cfg.categoryImages; }
  cfg.updatedAt = admin.firestore.FieldValue.serverTimestamp();
  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
