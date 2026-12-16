// Estilo propio de Puro Verde: "La ensaladera" (firebase/tienda/ensaladera.js). Sube los bowls recortados y guarda cfg.skin.
// No toca productos, precios ni horarios. Los campos de antes (hojas, portada) quedan como respaldo si el estilo no carga.
// Uso (desde firebase/functions, con gcloud auth application-default login), DESPUÉS de publicar hosting:tienda:
//   node scripts/estilo-puro-verde.js            → muestra cómo está
//   node scripts/estilo-puro-verde.js --aplicar  → sube los recortes y prende el estilo
//   node scripts/estilo-puro-verde.js --sacar    → vuelve al diseño con hojas
//   node scripts/estilo-puro-verde.js --sandwich-off / --sandwich-on → apaga o prende "Armá tu sándwich"
//     (lo mismo que tildar "Se ofrece en la tienda" en sus 4 grupos de ingredientes desde el panel)
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const admin = require("firebase-admin");
const STORE_ID = "store_465fb1c8e9754e67a8ebd5b9eb547b8b";
const BUCKET = "ventra-9cba5.firebasestorage.app";
const DIR = path.join(__dirname, "../../../docs/puroverde-fotos/recortes");

(async () => {
  admin.initializeApp({ projectId: "ventra-9cba5", storageBucket: BUCKET });
  const ref = admin.firestore().collection("ventra_stores").doc(STORE_ID);
  const d = (await ref.get()).data();
  if (!d || d.subdomain !== "puroverde") throw new Error("Esa no es la tienda de Puro Verde");
  console.log("Ahora: skin =", d.skin || "(ninguno)", "· recortes =", (d.ensaladera && d.ensaladera.cuts || []).length);
  const sw = process.argv.find((x) => x === "--sandwich-off" || x === "--sandwich-on");
  if (sw) {
    const on = sw === "--sandwich-on", ids = ["s-pan", "s-prote", "s-queso", "s-vege"];
    const groups = (d.extraGroups || []).map((g) => (ids.includes(g.id) ? { ...g, active: on } : g));
    await ref.update({ extraGroups: groups });
    return console.log("Armá tu sándwich:", on ? "prendido" : "apagado", "·", groups.filter((g) => ids.includes(g.id)).map((g) => g.name + "=" + g.active).join(", "));
  }
  if (process.argv.includes("--sacar")) { await ref.update({ skin: admin.firestore.FieldValue.delete() }); return console.log("Sacado."); }
  if (!process.argv.includes("--aplicar")) return;
  const up = async (file) => {
    const token = crypto.randomUUID(), dest = `ventra_stores/${STORE_ID}/recortes/${file}`;
    await admin.storage().bucket().file(dest).save(fs.readFileSync(path.join(DIR, file)), {
      metadata: { contentType: "image/webp", cacheControl: "public, max-age=31536000", metadata: { firebaseStorageDownloadTokens: token } },
    });
    return `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
  };
  // Los bowls de la portada, en este orden (el primero va al centro). Igual que en tools/preview/tiendas-vivas.js
  const PORTADA = ["23.webp", "04.webp", "10.webp"], cuts = [], byFile = {};
  for (const x of JSON.parse(fs.readFileSync(path.join(DIR, "recortes.json"), "utf8"))) { const cut = await up(x.file); byFile[x.file] = cut; cuts.push({ src: x.src, cut }); }
  const hero = PORTADA.map((f) => byFile[f]).filter(Boolean);
  // "Arma tú sandwich" (lo creó ella): sus ingredientes. Solo se suman si todavía no están, para no pisar lo que ella corrija desde el panel.
  // Van antes de "Agregale aderezo" (que ya aplica a toda la categoría Sándwiches), así el aderezo queda último.
  const SANDWICH_ID = "48e249bb-2ab5-4114-8b3a-b0c1ddedd106", groups = d.extraGroups || [];
  if (!groups.some((g) => g.id === "s-pan")) {
    const nuevos = JSON.parse(fs.readFileSync(path.join(DIR, "../sandwich-grupos.json"), "utf8")), at = groups.findIndex((g) => g.id === "aderezo-sand");
    groups.splice(at < 0 ? groups.length : at, 0, ...nuevos);
  }
  await ref.update({ extraGroups: groups, skin: "ensaladera", ensaladera: { line1: "Armala", line2: "como vos quieras", cta: "Empezar mi ensalada", hero, productId: "95341ad5-603b-43d8-843f-c47c089ada61", sandwichId: SANDWICH_ID, cuts } });
  console.log("Listo:", cuts.length, "recortes");
})().catch((e) => { console.error(e); process.exit(1); });
