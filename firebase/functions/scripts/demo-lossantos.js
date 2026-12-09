// Agenda de muestra para Barbería Los Santos (Magdalena) — hoy usan Ágora; el dueño (Ezequiel Bedinelli) dijo
// que en 2027 se pasan a Ventra. Sin dueño (ownerUid vacío), isDemo: true: la reserva se simula en la página.
// Datos de su página de Ágora (agora.red/barberialossantos) y su Instagram (@lossantos.barbershop), 2026-12-06:
// 8 servicios con precio y duración, 4 barberos, lunes a sábado 9:30–20:45 con turnos cada 45 min, hasta 1 h antes.
// Estilo propio (no el negro y dorado de Ágora): su logo en blanco y negro + el rojo del poste de barbero.
// Fotos: su logo, 2 barberos con foto (Ezequiel y Bruno), portada armada con 4 cortes y 12 trabajos de su galería.
//
// Uso (desde firebase/functions, con gcloud auth application-default login):
//   node scripts/demo-lossantos.js --fotos <dir>   → crea o actualiza la agenda (sube las fotos de <dir>)
//   node scripts/demo-lossantos.js --borrar        → la borra y libera la dirección
// Vista previa sin nube: tools/preview/agenda-lossantos.js usa buildCfg() de acá.
//
// Pendiente de confirmar con ellos: horario de cada barbero (en Ágora todos usan el horario general), qué servicios
// hace cada uno (hoy todos hacen todo), el link directo de reseñas de Google (puesto el de Maps) y cuántas reseñas tienen.

const STORE_ID = "demo_lossantos";
const SLUG = "lossantos";

const day = (open) => open
  ? { open: true, from: "09:30", to: "20:45", ranges: [{ from: "09:30", to: "20:45" }] }
  : { open: false, from: "09:30", to: "20:45", ranges: [] };
// 0 = domingo: cerrado; lunes a sábado abierto
const HOURS = [0, 1, 2, 3, 4, 5, 6].map((d) => day(d !== 0));

const S = (id, name, price, durationMin, description = "") => ({ id, name, price, durationMin, description, staffIds: [], active: true });
const services = [
  S("corte", "Corte de cabello", 16000, 45),
  S("corte-barba", "Corte de cabello y barba", 24000, 45),
  S("barba", "Arreglo de barba", 8000, 45),
  S("largo", "Corte cabello largo", 20000, 45),
  S("jubilado", "Corte jubilado", 12000, 45, "Para jubilados y pensionados."),
  S("cejas", "Recorte de cejas", 2000, 15),
  S("tratamiento", "Tratamientos capilares", 30000, 240),
  S("color", "Color", 55000, 240),
];

const P = (id, name, color, foto) => ({ id, name, color, role: "Barbero", foto, hours: HOURS, active: true });
const staff = [
  P("ezequiel", "Ezequiel Bedinelli", "#B91C1C", "staff-ezequiel"),
  P("bruno", "Bruno Finder", "#1D4ED8", "staff-bruno"),
  P("marcos", "Marcos Villarreal", "#3F3F46", null),
  P("lucas", "Lucas Pechi", "#7C2D12", null),
];

const MAPS = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("Barbería Los Santos, Hipólito Irigoyen 949, Magdalena");

/** Config de la agenda; urls = { nombreDeFoto: url } (las fotos subidas o servidas por la vista previa) */
function buildCfg(urls = {}) {
  const works = Object.keys(urls).filter((k) => /^work-\d+$/.test(k)).sort().map((k) => urls[k]);
  return {
    claimed: true,
    isPublished: true,
    isDemo: true,
    ownerUid: "",
    subdomain: SLUG,
    businessName: "Los Santos",
    storeName: "Los Santos",
    rubro: "SERVICIOS",
    primaryColor: "#C8102E",
    brandColor: "#C8102E",
    logoUrl: urls.logo || "",
    bannerUrl: urls.banner || "",
    description: "Barbería en Magdalena. Cortes, fades, barba y color. Lunes a sábado de 9:30 a 20:45.",
    announcement: "Página de muestra armada por Ventra para Barbería Los Santos: probá sacar un turno. No se guarda en ningún lado.",
    address: "Hipólito Irigoyen 949, Magdalena, Buenos Aires",
    whatsappNumber: "1164247279",
    instagram: "lossantos.barbershop",
    hours: HOURS,
    catalogParts: 0,
    agenda: {
      enabled: true,
      kind: "barberia",
      theme: "dark",
      services,
      staff: staff.map(({ foto, ...st }) => (foto && urls[foto] ? { ...st, photoUrl: urls[foto] } : st)),
      gallery: works,
      slotStepMin: 45,
      bufferMin: 0,
      minNoticeMin: 60,
      maxDaysAhead: 60,
      autoConfirm: true,
      googleRating: 4.8,
      mapsUrl: MAPS,
      reviewUrl: MAPS,
    },
  };
}

module.exports = { buildCfg, STORE_ID, SLUG };

async function main() {
  const admin = require("firebase-admin");
  const { claim } = require("../store-slugs");
  admin.initializeApp({ projectId: "ventra-9cba5" });
  const db = admin.firestore();
  const ref = db.collection("ventra_stores").doc(STORE_ID);
  // Desde el 2026-12-07 la agenda es de la cuenta de Los Santos: correr esto le sacaría el dueño y pisaría sus cambios
  const owned = await ref.get();
  if (owned.exists && owned.data().ownerUid && !process.argv.includes("--forzar")) throw new Error("La agenda ya tiene dueño: los cambios se hacen desde su cuenta");

  if (process.argv.includes("--borrar")) {
    await ref.delete();
    const s = await db.collection("ventra_store_slugs").doc(SLUG).get();
    if (s.exists && s.data().storeId === STORE_ID) await s.ref.delete();
    console.log("Agenda de muestra borrada y dirección liberada.");
    return;
  }
  const fi = process.argv.indexOf("--fotos");
  if (fi < 0) throw new Error("Falta --fotos <carpeta>: sin las fotos la agenda queda sin logo, barberos ni trabajos");

  const fs = require("fs"), path = require("path"), crypto = require("crypto");
  const dir = process.argv[fi + 1];
  const bucket = admin.storage().bucket("ventra-9cba5.firebasestorage.app");
  const urls = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jpg"))) {
    const token = crypto.randomUUID(), dest = `ventra_stores/${STORE_ID}/agenda/${f}`;
    await bucket.upload(path.join(dir, f), { destination: dest, metadata: { contentType: "image/jpeg",
      cacheControl: "public,max-age=86400", metadata: { firebaseStorageDownloadTokens: token } } });
    urls[f.replace(/\.jpg$/, "")] = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
  }
  console.log(`Fotos subidas: ${Object.keys(urls).length}`);

  const cfg = buildCfg(urls);
  cfg.updatedAt = admin.firestore.FieldValue.serverTimestamp();
  const snap = await ref.get();
  if (!snap.exists) cfg.createdAt = admin.firestore.FieldValue.serverTimestamp();
  await ref.set(cfg, { merge: true });
  const ok = await claim(db, SLUG, STORE_ID);
  console.log(ok ? `Lista: https://ventra.store/${SLUG}` : `⚠ La dirección "${SLUG}" ya la usa otra tienda`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
