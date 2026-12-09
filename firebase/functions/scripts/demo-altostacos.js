// Tienda de muestra para Altos Tacos (Magdalena, arrancaron el 2026-12-03) — para mostrarles cómo quedaría su tienda.
// Sin dueño (ownerUid vacío), isDemo: true. Carta y precios de sus placas de Instagram (@altos__tacos), 2026-12-04:
// cada variedad suelta y 4 por un precio, "Surtidos" (1 de cada). Actualizada con sus hojas escritas a mano (2026-12-05).
// Fotos: sus propias placas; portada recortada de la primera; logo de su perfil (--fotos <carpeta>).
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-altostacos.js --fotos <dir>   → crea o actualiza la tienda
//   node scripts/demo-altostacos.js --borrar        → la borra y libera la dirección
const admin = require("firebase-admin");
const { claim } = require("../store-slugs");

admin.initializeApp({ projectId: "ventra-9cba5" });
const db = admin.firestore();

const STORE_ID = "demo_altostacos";
const SLUG = "altostacos";

const TAC = "Tacos", SUR = "Para probar todos";

let n = 0;
const P = (category, name, price, description, foto, rank = 0) =>
  ({ productId: `at${String(++n).padStart(2, "0")}`, name, price, category, description, inStock: true, unit: "UNIT",
    foto, ...(rank ? { rank } : {}) });

const items = [
  P(SUR, "TACOS SURTIDOS", 15200, "¿No podés elegir? ¡Probá todos! 4 tacos, uno de cada variedad: Veggie, Pollo Honey, Clásico y Explosivo. Salsa a elección. Si querés cambiar algo de algún taco, escribilo en la aclaración.", "surtidos"),
  P(TAC, "TACO CLÁSICO", 3700, "Bola de lomo sellada y salteada en cebolla y morrón, lechuga o rúcula a elección, tomate en cubitos, jamón y queso en fetas y salsa de ajo. Llevando 4: $13.700.", "clasicos"),
  P(TAC, "TACO EXPLOSIVO", 4400, "Bola de lomo sellada y salteada en cebolla y morrón, cheddar en fetas, huevo y jamón, panceta crocante, nachos triturados y salsa picante. ¡Sabor que explota! Llevando 4: $16.900.", "explosivos"),
  P(TAC, "TACO POLLO HONEY", 3800, "Pechuga sellada y salteada en cebolla y morrón, lechuga o rúcula a elección, queso tybo en fetas, huevo duro y tomate y salsa honey. Llevando 4: $14.600.", "honey"),
  P(TAC, "TACO VEGGIE", 3500, "Calabaza asada, cebolla, morrón y ajo salteados, lechuga o rúcula, tomate o huevo y jamón o parmesano a elección, con salsa guacamole. Llevando 4: $13.500.", "veggie"),
];
// Carta de sus hojas escritas a mano (2026-12-05): ingredientes, qué se elige, precios nuevos, toppings ($600) y salsa extra ($500).
const id = (name) => items.find((p) => p.name === name).productId;
const TACOS = items.filter((p) => p.category === TAC).map((p) => p.productId);

const opt = (oid, name, price = 0) => ({ id: oid, name, price });
const extraGroups = [
  { id: "verde", name: "¿Lechuga o rúcula?", min: 1, max: 1, categories: [], active: true,
    productIds: [id("TACO CLÁSICO"), id("TACO POLLO HONEY"), id("TACO VEGGIE"), id("TACOS SURTIDOS")], options: [
    opt("lechuga", "Lechuga"), opt("rucula", "Rúcula") ] },
  { id: "veg1", name: "¿Tomate o huevo?", min: 1, max: 1, categories: [], productIds: [id("TACO VEGGIE")], active: true, options: [
    opt("tomate", "Tomate"), opt("huevo", "Huevo") ] },
  { id: "veg2", name: "¿Jamón o parmesano?", min: 1, max: 1, categories: [], productIds: [id("TACO VEGGIE")], active: true, options: [
    opt("jamon", "Jamón"), opt("parmesano", "Parmesano") ] },
  { id: "salsa", name: "Salsa a elección", min: 1, max: 1, categories: [], productIds: [id("TACOS SURTIDOS")], active: true, options: [
    opt("ajo", "Salsa de ajo"), opt("picante", "Salsa picante"), opt("honey", "Salsa honey"), opt("guaca", "Guacamole") ] },
  { id: "top", name: "Topping adicional", min: 0, max: 9, categories: [TAC], productIds: [], active: true, options: [
    opt("papa", "Papa en cubitos", 600), opt("huevoduro", "Huevo duro", 600), opt("huevoplancha", "Huevo a la plancha", 600),
    opt("tomate", "Tomate en cubitos", 600), opt("nachos", "Nachos triturados", 600), opt("panceta", "Panceta crocante", 600),
    opt("salteado", "Cebolla, morrón y ajo salteados", 600), opt("parmesano", "Parmesano", 600), opt("azul", "Queso azul", 600) ] },
  { id: "salsaextra", name: "Salsa extra", min: 0, max: 4, categories: [TAC], productIds: [], active: true, options: [
    opt("ajo", "Salsa de ajo", 500), opt("picante", "Salsa picante", 500), opt("honey", "Salsa honey", 500), opt("guaca", "Guacamole", 500) ] },
];

// "4 por" de cada variedad, como en sus placas
const onlinePromos = [
  { id: "clasico4", name: "4 Clásicos", qty: 4, price: 13700, productIds: [id("TACO CLÁSICO")] },
  { id: "explosivo4", name: "4 Explosivos", qty: 4, price: 16900, productIds: [id("TACO EXPLOSIVO")] },
  { id: "honey4", name: "4 Pollo Honey", qty: 4, price: 14600, productIds: [id("TACO POLLO HONEY")] },
  { id: "veggie4", name: "4 Veggie", qty: 4, price: 13500, productIds: [id("TACO VEGGIE")] },
];

// Jueves a domingos de 20:30 a 00:30 (índice = getDay: 0 domingo … 6 sábado)
const noche = { open: true, from: "20:30", to: "00:30", ranges: [{ from: "20:30", to: "00:30" }] };
const cerrado = { open: false, from: "20:30", to: "00:30", ranges: [] };

const cfg = {
  claimed: true,
  isPublished: true,
  isDemo: true,
  ownerUid: "",
  subdomain: SLUG,
  businessName: "Altos Tacos",
  storeName: "Altos Tacos",
  rubro: "GASTRONOMIA",
  brandColor: "#E0A100",
  primaryColor: "#E0A100",
  description: "Tacos con mucho sabor, para todos los gustos. Magdalena. Jueves a domingos de 20:30 a 00:30, con delivery.",
  announcement: "Tienda de muestra armada por Ventra para Altos Tacos: probá armar un pedido. No se envía a ningún lado.",
  categoryImages: {},
  hours: [0, 1, 2, 3, 4, 5, 6].map((d) => (d === 0 || d >= 4 ? noche : cerrado)),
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
  if (fi >= 0) {
    const u = await uploadPhotos(process.argv[fi + 1]);
    items.forEach((p) => { if (u[p.foto]) p.imageUrl = u[p.foto]; delete p.foto; });
    if (u.logo) cfg.logoUrl = u.logo;
    if (u.banner) cfg.bannerUrl = u.banner;
    Object.assign(cfg.categoryImages, { [TAC]: u.clasicos, [SUR]: u.surtidos });
    console.log(`Fotos subidas: ${Object.keys(u).length}`);
  } else {
    // Sin --fotos: conserva las fotos ya subidas (mismo productId) y las de logo, portada y categorías.
    const prev = await ref.collection("catalog").doc("p0").get();
    const old = new Map((prev.exists ? prev.data().items || [] : []).map((p) => [p.productId, p.imageUrl]));
    if (!old.size) throw new Error("La tienda no existe todavía: usá --fotos <carpeta> la primera vez");
    items.forEach((p) => { if (old.get(p.productId)) p.imageUrl = old.get(p.productId); delete p.foto; });
    delete cfg.categoryImages;
    console.log(`Fotos conservadas: ${items.filter((p) => p.imageUrl).length}/${items.length}`);
  }

  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}  (${items.length} productos)` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
})().catch((e) => { console.error(e); process.exit(1); });
