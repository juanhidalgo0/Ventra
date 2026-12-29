// Estilo propio de Altos Tacos: "Taco bien alto" (firebase/tienda/taqueria.js). Solo guarda cfg.skin = 'taqueria'.
// No toca productos, precios, promos, opciones ni horarios. Si el estilo no carga, la tienda se ve con el diseño común.
// Uso (desde firebase/functions, con gcloud auth application-default login), DESPUÉS de publicar hosting:tienda:
//   node scripts/estilo-altos-tacos.js            → muestra cómo está
//   node scripts/estilo-altos-tacos.js --aplicar  → prende el estilo
//   node scripts/estilo-altos-tacos.js --sacar    → vuelve al diseño común
const admin = require("firebase-admin");
const STORE_ID = "store_4229a79d607c497dbab04242c5625c5e";

(async () => {
  admin.initializeApp({ projectId: "ventra-9cba5" });
  const ref = admin.firestore().collection("ventra_stores").doc(STORE_ID);
  const d = (await ref.get()).data();
  if (!d || d.subdomain !== "altos-tacos") throw new Error("Esa no es la tienda de Altos Tacos");
  console.log("Ahora: skin =", d.skin || "(ninguno)");
  if (process.argv.includes("--sacar")) { await ref.update({ skin: admin.firestore.FieldValue.delete() }); return console.log("Sacado."); }
  if (!process.argv.includes("--aplicar")) return;
  await ref.update({ skin: "taqueria" });
  console.log("Listo: skin = taqueria");
})().catch((e) => { console.error(e.message || e); process.exit(1); });
