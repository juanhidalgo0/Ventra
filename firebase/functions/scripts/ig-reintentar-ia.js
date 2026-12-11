// Vuelve a pasar por el bot de Instagram/Facebook los mensajes y comentarios que quedaron sin
// respuesta porque falló la IA (por ejemplo, sin crédito en la API de Claude).
//
//   node scripts/ig-reintentar-ia.js              → solo lista qué se reintentaría (no cambia nada)
//   node scripts/ig-reintentar-ia.js --dias 3     → mira más atrás (por defecto 2 días)
//   node scripts/ig-reintentar-ia.js --mandar     → los reintenta de verdad
//
// Cómo reintenta: crea una copia del mensaje en ventra_ig_inbox (id + "_r1"); eso despierta a la
// función ventraIgInbox en la nube, que contesta con la clave real. No hace falta la clave acá.
// Se saltea lo que ya no conviene contestar:
// - charlas donde después ya contestó alguien (el dueño a mano o el bot)
// - mensajes privados de hace más de 23 h (Instagram no deja escribir pasadas las 24 h)
// - comentarios de hace más de 3 días (el bot ya no los contesta)
//
// Credenciales: las de gcloud (gcloud auth application-default login), como los otros scripts.
const admin = require("firebase-admin");

admin.initializeApp({ projectId: "ventra-9cba5" });
const db = admin.firestore();

const args = process.argv.slice(2);
const SEND = args.includes("--mandar");
const DIAS = Number(args[args.indexOf("--dias") + 1]) || 2;
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || 0);
const H = 3600e3;
const AI_ERROR = /credit|balance|billing|anthropic|overloaded|rate.?limit|api|\b(400|401|402|429|500|529)\b/i;
const hora = (t) => new Date(ms(t)).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" });

async function main() {
  const since = admin.firestore.Timestamp.fromMillis(Date.now() - DIAS * 24 * H);
  const snap = await db.collection("ventra_ig_inbox").where("createdAt", ">=", since).get();
  const items = snap.docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }));
  const ids = new Set(items.map((i) => i.id));
  // Falló la IA: error al pedirle la respuesta (si falló al mandarlo, ya hay "reply" y no se toca)
  const failed = items.filter((i) => ["dm", "comment"].includes(i.kind) && i.status === "error" && !i.reply && AI_ERROR.test(String(i.why || "")))
    .filter((i) => !/_r\d+$/.test(i.id) && !ids.has(`${i.id}_r1`))
    .sort((a, b) => ms(a.at) - ms(b.at));

  const errores = new Map();
  for (const i of failed) errores.set(i.why, (errores.get(i.why) || 0) + 1);
  console.log(`\nFallas de la IA en los últimos ${DIAS} días: ${failed.length}`);
  for (const [why, n] of errores) console.log(`  ${n} × ${String(why).slice(0, 140)}`);

  // Mensajes privados: uno por charla (el último que falló; el bot junta los anteriores)
  const lastByThread = new Map();
  for (const i of failed.filter((x) => x.kind === "dm")) lastByThread.set(i.thread, i);
  const plan = [];
  for (const i of lastByThread.values()) {
    const t = (await db.collection("ventra_ig_threads").doc(i.thread).get()).data() || {};
    const who = t.name || t.username || i.thread;
    const after = (t.messages || []).filter((m) => m.by !== "user" && m.by !== "auto" && ms(m.at) > ms(i.at));
    let skip = null;
    if (after.length) skip = `ya le contestó ${after.some((m) => m.by === "human") ? "el dueño" : "el bot"}`;
    else if (ms(t.lastInboundAt) > ms(i.at) && t.lastUserMid !== i.mid) skip = "escribió algo más después (se contesta solo)";
    else if (Date.now() - ms(t.lastInboundAt || i.at) > 23 * H) skip = "pasaron más de 24 h (Instagram no deja)";
    plan.push({ i, t, who, skip, kind: "privado" });
  }
  for (const i of failed.filter((x) => x.kind === "comment")) {
    const skip = Date.now() - ms(i.at) > 3 * 24 * H - H ? "comentario de hace más de 3 días" : null;
    plan.push({ i, who: "@" + (i.username || "?"), skip, kind: "comentario" });
  }

  const go = plan.filter((p) => !p.skip);
  console.log(`\nA reintentar: ${go.length}`);
  for (const p of go) console.log(`  ✔ ${p.kind.padEnd(10)} ${hora(p.i.at)}  ${String(p.who).slice(0, 30).padEnd(30)} "${String(p.i.text || "").replace(/\s+/g, " ").slice(0, 70)}"`);
  const skipped = plan.filter((p) => p.skip);
  if (skipped.length) console.log(`\nSe saltean: ${skipped.length}`);
  for (const p of skipped) console.log(`  – ${p.kind.padEnd(10)} ${hora(p.i.at)}  ${String(p.who).slice(0, 30).padEnd(30)} ${p.skip}`);

  if (!SEND) {
    console.log("\n(Solo lista. Para mandarlos: node scripts/ig-reintentar-ia.js --mandar)\n");
    return;
  }

  for (const p of go) {
    const { i } = p;
    if (i.kind === "dm") {
      // El mensaje ya quedó en la charla: se saca para que el bot no lo vea dos veces, y se le quita
      // la marca de "Falló la IA" (si contesta, ya no hace falta que lo vea el dueño)
      const ref = db.collection("ventra_ig_threads").doc(i.thread);
      await db.runTransaction(async (tx) => {
        const t = (await tx.get(ref)).data() || {};
        const messages = (t.messages || []).filter((m) => !(m.by === "user" && ms(m.at) === ms(i.at)));
        tx.set(ref, { messages, ...(t.needsHumanWhy === "Falló la IA" ? { needsHuman: false, needsHumanWhy: null } : {}) }, { merge: true });
      });
    }
    const copy = { ...i };
    for (const k of ["id", "ref", "status", "why", "processedAt"]) delete copy[k];
    copy.createdAt = admin.firestore.FieldValue.serverTimestamp();
    copy.retryOf = i.id;
    await db.collection("ventra_ig_inbox").doc(`${i.id}_r1`).create(copy);
    console.log(`  → reintentado ${p.kind} de ${p.who}`);
  }
  console.log("\nListo. La nube los contesta en un minuto aprox.; para ver cómo salió, volvé a correrlo sin --mandar o mirá el panel.\n");
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
