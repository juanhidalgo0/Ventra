// Estilo propio de Dany's Pizzas: "Horno a leña" (firebase/tienda/horno.js). Solo guarda cfg.skin = 'horno'.
// No toca productos, precios, promos ni horarios. Si el estilo no carga, la tienda se ve con el diseño común.
// Uso (desde firebase/functions, con gcloud auth application-default login), DESPUÉS de publicar hosting:tienda:
//   node scripts/estilo-danys.js            → muestra cómo está
//   node scripts/estilo-danys.js --aplicar  → prende el estilo
//   node scripts/estilo-danys.js --sacar    → vuelve al diseño común
const admin = require("firebase-admin");
const STORE_ID = "store_b0eba996f02e41d3b961dc97f97c3f97";

(async () => {
  admin.initializeApp({ projectId: "ventra-9cba5" });
  const ref = admin.firestore().collection("ventra_stores").doc(STORE_ID);
  const d = (await ref.get()).data();
  if (!d || d.subdomain !== "danys-pizza") throw new Error("Esa no es la tienda de Dany's Pizzas");
  console.log("Ahora: skin =", d.skin || "(ninguno)");
  if (process.argv.includes("--sacar")) { await ref.update({ skin: admin.firestore.FieldValue.delete() }); return console.log("Sacado."); }
  if (!process.argv.includes("--aplicar")) return;
  await ref.update({ skin: "horno" });
  console.log("Listo: skin = horno");
})().catch((e) => { console.error(e.message || e); process.exit(1); });
