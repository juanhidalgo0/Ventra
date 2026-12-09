// Tienda de muestra para La Banca Resto Bar (Magdalena) — para mostrarles cómo quedaría su tienda.
// Sin dueño (ownerUid vacío), isDemo: true. Carta, precios, fotos, logo y portada copiados de su comercio
// en GO (comercios/ztZx7JJjXpXUOvv7givVoMtKmA72, 2026-12-04); las promos son las de su Instagram
// (@labanca.restobar): burgers dobles con papas a $14.000 y la docena de empanadas de 14.
// Las fotos quedan apuntando al Storage de GO (links públicos con token).
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-labanca.js            → crea o actualiza la tienda
//   node scripts/demo-labanca.js --borrar   → la borra y libera la dirección
const admin = require("firebase-admin");
const { claim } = require("../store-slugs");

admin.initializeApp({ projectId: "ventra-9cba5" });
const db = admin.firestore();

const STORE_ID = "demo_labanca";
const SLUG = "labanca";
const go = (path, token) => `https://firebasestorage.googleapis.com/v0/b/godelivery-magdalena.firebasestorage.app/o/${path}?alt=media&token=${token}`;
const gp = (file, token) => go(`products%2FztZx7JJjXpXUOvv7givVoMtKmA72%2F${file}.webp`, token);

const IMG = {
  clasica: gp("AAIW0NTiLf5FngaAJPLz_1789861032108", "f3ea7643-180f-4f54-bc9c-5f945b36f8c6"),
  francesa: gp("Boge7JOAwc18pAtBWv7V_1789860973322", "8a84f8f0-3dec-4eac-addf-5e869d064028"),
  labanca: gp("MgCWyjszDfhYrB17T0ER_1789860941956", "3fc27806-a0fe-4643-a5f5-f1d4a18e7107"),
  bbq: gp("svZi0hLyEAQSvU4Kszr2_1789860953599", "cd8151f5-e460-4084-86b8-843112f0d57e"),
  onion: gp("vtWLM8RJ5pjaebetfrRh_1789860963611", "0c34fe61-dc1a-44d4-b31a-51d6c2cfa886"),
  cajita: gp("ku8B36bWWqfqp9pBNZCs_1793489848817", "1567bf40-af92-4ebd-afbc-0b0a6a095d58"),
  papas: gp("FmXKj7PR2Ydp8BO5tU83_1793069081968", "41e69d85-9471-4dc8-bb5b-cc62335ec484"),
  tenders: gp("7heqLOaEm6IARjXYHeVN_1793069081968", "ba21cea2-cecb-4d7a-a92f-7650b957f993"),
  pVerdu: gp("829JX6yA5u8sprz92b50_1793069081968", "4cb8057e-158f-462d-a17e-08db3fb65127"),
  pBanca: gp("VwKsF8kbPYzpV6beepjC_1793069081968", "369538f3-eb44-4cea-9b28-9cd9e04482d9"),
  pMedit: gp("li2bsrTsbZYVzHVskFee_1793069081968", "97bbccbb-eb7f-416d-b36e-c47c785771c6"),
  pMuzza: gp("m5URs5Tv0sVPf2ACmxp5_1793069081968", "e6014a1b-a678-43f6-a0a0-ca2980585571"),
  calzone: gp("EyGIw9KlAmcZStAgK7qo_1793069081968", "66e2a98e-6705-4eee-bd9e-cf81335c9705"),
  empanada: gp("5doXx4KoYu5ldf5rxwqS_1793069081968", "3394b89a-cf97-473f-933e-946263c6c42d"),
  docena: gp("nnnnaeDBhXSflVq3URse_1790992478368", "167063cb-e118-47f3-8d98-e1a77c1e91b9"),
  cheesecake: gp("2LVXR93RRKhkQmK10lUM_1793069081968", "3aa54716-bff0-40fc-9a84-8f7e610f7702"),
  chocotorta: gp("qdLmBYA4iby6kuShGIvl_1793069081968", "ec74bc34-5b91-4fa9-ad7e-d0ff84dca63c"),
};

const BUR = "Burgers", ENT = "Entradas y papas", EMP = "Empanadas", PIZ = "Pizzas", CAL = "Calzones", POS = "Postres";

let n = 0;
const P = (category, name, price, description, imageUrl, rank = 0) =>
  ({ productId: `lb${String(++n).padStart(2, "0")}`, name, price, category, description, inStock: true, unit: "UNIT",
    ...(imageUrl ? { imageUrl } : {}), ...(rank ? { rank } : {}) });

// Sabores de empanadas tal como los tienen cargados en GO
const SABORES = [
  ["Carne (estilo salteña)", "Carne cortada a cuchillo, estilo salteña."],
  ["Jamón y queso", "Jamón y muzzarella."],
  ["Champiñón y pollo", "Pollo con champiñones."],
  ["Roquefort y jamón", "Queso azul y jamón."],
  ["Cheeseburger", "Carne picada, cheddar y pepinillos."],
  ["Humita", "Choclo cremoso."],
  ["Caprese", "Tomate, muzzarella y albahaca."],
  ["Verdura", "Acelga y salsa blanca."],
  ["Cebolla y queso", "Cebolla y muzzarella."],
  ["Barbacoa", "Carne con salsa barbacoa."],
];

const items = [
  P(BUR, "BURGER LA BANCA", 16000, "Doble carne, cheddar, panceta, pepinillos, cebollitas y salsa 1/4 libra.", IMG.labanca, 1),
  P(BUR, "BURGER CLÁSICA", 16000, "Doble carne, cheddar, panceta, lechuga, tomate, cebolla, pepinillos y salsa mil islas.", IMG.clasica, 2),
  P(BUR, "FRANCESA", 16000, "Doble carne, queso azul, cebolla caramelizada, rúcula, nuez y salsa mil islas.", IMG.francesa),
  P(BUR, "BBQ", 16000, "Doble carne, cheddar, panceta, huevo y salsa barbacoa.", IMG.bbq),
  P(BUR, "CHEESE ONION", 16000, "Doble carne, cheddar, cebolla a la plancha y salsa mil islas.", IMG.onion),
  P(BUR, "CAJITA LA BANCA", 14000, "Para los más chicos: nuggets de pollo o burger simple. Consultá stock de juguetes.", IMG.cajita),

  P(ENT, "PAPAS CON CHEDDAR Y VERDEO", 9000, "Papas fritas con cheddar y verdeo.", IMG.papas, 4),
  P(ENT, "TENDERS DE POLLO", 12000, "Con salsas.", IMG.tenders),

  ...SABORES.map(([s, d], i) => P(EMP, `EMPANADA ${s.toUpperCase()}`, 2500, `${d} Fritas o al horno de barro.`, IMG.empanada, i === 0 ? 3 : 0)),

  P(PIZ, "PIZZA LA BANCA", 18000, "Salsa, muzza, queso azul, huevo y panceta.", IMG.pBanca, 5),
  P(PIZ, "PIZZA MEDITERRÁNEA", 18000, "Salsa, muzza, jamón crudo, rúcula, cherry y parmesano.", IMG.pMedit),
  P(PIZ, "PIZZA VERDU", 16000, "Salsa blanca, muzza, espinaca y parmesano.", IMG.pVerdu),
  P(PIZ, "MUZZA", 14000, "Salsa y muzza.", IMG.pMuzza),

  P(CAL, "CALZONE CLÁSICO", 12000, "Jamón y muzzarella.", IMG.calzone),
  P(CAL, "CALZONE ESPECIAL", 16000, "Relleno especial de la casa.", IMG.calzone),

  P(POS, "CHEESECAKE", 7000, "Porción.", IMG.cheesecake),
  P(POS, "CHOCOTORTA", 7000, "Porción.", IMG.chocotorta),
];
const EMPANADAS = items.filter((p) => p.category === EMP).map((p) => p.productId);
const BURGERS_DOBLES = items.filter((p) => p.category === BUR && p.name !== "CAJITA LA BANCA").map((p) => p.productId);

const opt = (oid, name, price = 0) => ({ id: oid, name, price });
const extraGroups = [
  { id: "coccion", name: "¿Cómo las querés?", min: 1, max: 1, categories: [EMP], productIds: [], active: true, options: [
    opt("frita", "Frita"), opt("horno", "Al horno de barro") ] },
  { id: "cajita", name: "Cajita", min: 1, max: 1, categories: [], productIds: [items.find((p) => p.name === "CAJITA LA BANCA").productId], active: true, options: [
    opt("nuggets", "Nuggets de pollo"), opt("simple", "Burger simple") ] },
];

// Promos de su Instagram (octubre a diciembre de 2026)
const onlinePromos = [
  { id: "docena14", name: "La docena es de 14", qty: 14, price: 25000, productIds: EMPANADAS },
  { id: "doble14", name: "Burger doble con papas", qty: 1, price: 14000, productIds: BURGERS_DOBLES },
];

const allDay = { open: true, from: "00:00", to: "23:59", ranges: [{ from: "00:00", to: "23:59" }] };

const cfg = {
  claimed: true,
  isPublished: true,
  isDemo: true,
  ownerUid: "",
  subdomain: SLUG,
  businessName: "La Banca Resto Bar",
  storeName: "La Banca",
  rubro: "GASTRONOMIA",
  brandColor: "#D9661F",
  primaryColor: "#D9661F",
  description: "Comida y cerveza Antares. Burgers dobles, pizzas, empanadas fritas o al horno de barro. Hipólito Yrigoyen 935, Magdalena.",
  announcement: "Tienda de muestra armada por Ventra para La Banca: probá armar un pedido. No se envía a ningún lado.",
  logoUrl: go("comercios%2FztZx7JJjXpXUOvv7givVoMtKmA72%2Fmigrado%2Flogo_1793069081968.webp", "b97abb2f-9c1a-4889-b063-7fb4f449d6da"),
  bannerUrl: go("comercios%2FztZx7JJjXpXUOvv7givVoMtKmA72%2Fmigrado%2Fbanner_1793069081968.webp", "be01f793-22ce-4527-b216-7a4149d984a4"),
  categoryImages: {
    [BUR]: IMG.labanca, [ENT]: IMG.papas, [EMP]: IMG.docena, [PIZ]: IMG.pBanca, [CAL]: IMG.calzone, [POS]: IMG.chocotorta,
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
  updatedAt: admin.firestore.FieldValue.serverTimestamp(),
};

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
  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  await ref.collection("catalog").doc("p0").set({ items, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}  (${items.length} productos)` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
})().catch((e) => { console.error(e); process.exit(1); });
