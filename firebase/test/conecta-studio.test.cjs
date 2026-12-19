// Conecta · estilo propio aprendido de ejemplos y publicaciones hechas a mano (functions/conecta/studio.js).
// Corre contra el emulador de Firestore; la IA y Storage son simulados (nada sale a internet):
//   $env:FIRESTORE_EMULATOR_HOST="localhost:8095"; node test/conecta-studio.test.cjs
const FN = require("path").join(__dirname, "../functions");
const admin = require(FN + "/node_modules/firebase-admin");
admin.initializeApp({ projectId: "demo-conecta-studio" });
const db = admin.firestore();
const sharp = require(FN + "/node_modules/sharp");
const studio = require(FN + "/conecta/studio");
const owner = require(FN + "/conecta/owner");
const posts = require(FN + "/conecta/posts");
const brand = require(FN + "/promo-images/brand");
const D = require(FN + "/conecta/db");

let passed = 0, failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (extra !== undefined ? "  → " + JSON.stringify(extra).slice(0, 600) : "")); }
};
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

const SID = "store_paulos", UID = "uidPaulos";
const ADMIN = { id: "u1", name: "Juan", role: "ADMIN" };
const CASHIER = { id: "u2", name: "Caja", role: "CASHIER" };

// IA simulada: devuelve lo que haya en la cola y anota qué le mandaron
const ai = { calls: [], queue: [] };
const aiClient = { messages: { create: async (req) => {
  ai.calls.push(req);
  const next = ai.queue.shift();
  return { content: [{ type: "text", text: typeof next === "string" ? next : JSON.stringify(next || {}) }], usage: { input_tokens: 2000, output_tokens: 300 } };
} } };
// Storage simulado
const saved = [];
const bucket = { name: "test-bucket", file: (path) => ({ save: async (buf, opts) => { saved.push({ path, buf, opts }); } }) };
const io = { apiKey: "x", bucket, aiClient };
const act = (action, body = {}, actor = ADMIN) => owner.ownerAction(db, SID, { action, actor, ...body }, io);

const png = async (w, h, color = "#e63946") => "data:image/png;base64," + (await sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer()).toString("base64");
const size = async (buf) => { const m = await sharp(buf).metadata(); return [m.width, m.height, m.format]; };

async function wipe(ref) {
  for (const c of await ref.listCollections()) for (const d of (await c.get()).docs) { await wipe(d.ref); await d.ref.delete(); }
}
async function clear() {
  for (const col of ["ventra_conecta", "ventra_stores", "ventra_accounts"]) {
    for (const d of (await db.collection(col).get()).docs) { await wipe(d.ref); await d.ref.delete(); }
  }
}

const LEARNED = {
  resumen: "Fondos oscuros con amarillo y el precio grande.", diseno: "invitacion", fondoClaro: false, colorAcento: "#F2B705", precioGrande: true,
  tono: "canchero y de barrio", emojis: "pocos", hashtags: ["kiosco", "#la noche"], frases: ["La previa arranca acá", "Frío y al toque"],
};

(async () => {
  await clear();
  await db.collection("ventra_accounts").doc(UID).set({ businessName: "Maxikiosco Paulos", plan: "full", extras: { conecta: { manual: "on" } } });
  await db.collection("ventra_stores").doc(SID).set({ ownerUid: UID, subdomain: "paulos", claimed: true });
  await db.collection("ventra_conecta").doc(SID).set({ storeId: SID, ownerUid: UID, businessName: "Maxikiosco Paulos", allowed: true, channels: { ig: { connected: true, accountId: "1", username: "kiosco_paulos" } } });

  console.log("Imágenes para Instagram");
  ok((await fails(() => studio.bufferOf("hola"))).status === 400, "rechaza lo que no es imagen");
  ok(studio.clampRatio(0.5) === 0.8 && studio.clampRatio(3) === 1.91 && studio.clampRatio(1) === 1, "la medida queda entre 4:5 y 1,91:1");
  let out = await studio.forInstagram(studio.bufferOf(await png(1000, 2000)), { type: "post" });
  let sz = await size(out.jpg);
  ok(sz[0] === 1080 && sz[1] === 1350 && sz[2] === "jpeg" && out.ratio === 0.8, "foto muy vertical: recorta a 4:5 en JPEG", sz);
  out = await studio.forInstagram(studio.bufferOf(await png(3000, 1000)), { type: "post" });
  sz = await size(out.jpg);
  ok(sz[0] === 1080 && Math.abs(sz[1] - 565) <= 1, "foto muy apaisada: recorta a 1,91:1", sz);
  out = await studio.forInstagram(studio.bufferOf(await png(1200, 1200)), { type: "post", ratio: 0.8 });
  sz = await size(out.jpg);
  ok(sz[0] === 1080 && sz[1] === 1350, "en un carrusel toma la medida de la primera", sz);
  out = await studio.forInstagram(studio.bufferOf(await png(1600, 1200)), { type: "story" });
  sz = await size(out.jpg);
  ok(sz[0] === 1080 && sz[1] === 1920, "historia: 1080 × 1920 con la foto entera", sz);

  console.log("Estilo propio");
  let r = await act("style");
  ok(r.style === null && r.examples.length === 0, "sin estilo al principio");
  ok((await fails(async () => act("styleLearn", { images: [] }))).status === 400, "sin ejemplos: error");
  ok((await fails(async () => act("styleLearn", { images: [await png(400, 400)] }, CASHIER))).status === 403, "un empleado no puede");
  ai.queue.push(LEARNED);
  const ex = [await png(1080, 1080, "#111111"), await png(1080, 1350, "#f2b705"), await png(800, 800, "#222222")];
  r = await act("styleLearn", { images: ex });
  const req = ai.calls[ai.calls.length - 1];
  ok(req.messages[0].content.filter((c) => c.type === "image").length === 3 && req.output_config.format.type === "json_schema", "la IA mira los 3 ejemplos y responde en el formato pedido");
  ok(r.style.diseno === "invitacion" && r.style.colorAcento === "#f2b705" && r.style.hashtags.join(" ") === "#kiosco #lanoche" && r.examples.length === 3, "guarda el estilo limpio (color, hashtags)", r.style);
  let cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  ok(cfg.autopost.style && cfg.autopost.style.learnedAt && cfg.autopost.style.examples === 3, "queda en los ajustes de las publicaciones", cfg.autopost);
  r = await act("style");
  ok(r.style && r.style.resumen && r.examples.length === 3 && /^data:image\/jpeg/.test(r.examples[0]), "la app ve el estilo y las miniaturas");
  const usage = (await D.usageRef(db, SID).get()).data() || {};
  ok(usage.styleLearns === 1 && usage.costUsd > 0, "suma al gasto de IA del mes", usage);

  console.log("Las automáticas usan el estilo");
  ok(/canchero/.test(studio.voiceNote(cfg.autopost.style)) && /Pocos emojis/.test(studio.voiceNote(cfg.autopost.style)) && /#kiosco/.test(studio.voiceNote(cfg.autopost.style)), "nota de estilo para los textos");
  ok(studio.voiceNote(null) === "", "sin estilo, sin nota");
  const baseKit = { name: "Paulos", store: {}, logoColors: { dark: "#101010", light: "#ffffff", vivid: ["#7b2cbf"] }, tweaks: {}, colors: { accent: "#7b2cbf" } };
  const applied = studio.applyStyle(baseKit, cfg.autopost.style, brand);
  ok(applied.design === "invitacion" && applied.kit.colors.accent === "#f2b705" && applied.kit.tweaks.lightBackground === false && applied.kit.tweaks.priceScale === 1.25, "el diseño y los colores salen del estilo", applied.kit);
  ok(baseKit.tweaks.accent === undefined, "no toca el kit de marca del dueño");
  const own = studio.applyStyle({ ...baseKit, tweaks: { accent: "#e63946" } }, cfg.autopost.style, brand);
  ok(own.kit.colors.accent === "#e63946", "si el dueño eligió un color a mano, manda el suyo");

  const copies = [];
  let planned = [];
  const deps = {
    apiKey: "x", sql: null, bucket: null, logger: null,
    brand: { load: async () => ({ ...baseKit, needs: [], picks: {} }), styleOrder: () => ["nocturno", "precio", "invitacion"], palette: brand.palette },
    promo: {
      listProducts: async () => [{ id: "p1", name: "FERNET BRANCA 750ML", price: "9800", active: "true", image_url: "https://x/1.jpg" }, { id: "p2", name: "COCA COLA 2.25L", price: "3200", active: "true", image_url: "https://x/2.jpg" }],
      allow: async () => true,
      generate: async (d, plan) => { planned.push({ plan, kit: d.kit }); return { id: "job", variants: [{ style: plan.style, url: "https://img/1.jpg", path: "p/1" }] }; },
    },
    writeCopy: async (k, o) => { copies.push(o); return { texts: { etiqueta: "X", titulo: o.product.name, detalle: "", frase: "", accion: "" }, caption: "ok", cost: 0 }; },
  };
  await db.collection("ventra_conecta").doc(SID).set({ autopost: { on: true, postsPerWeek: 2, postDays: [1, 2, 3, 4, 5, 6, 0], postHour: "19:00", storiesPerDay: 0, storyHour: "12:00", approve: true, withPrice: true } }, { merge: true });
  cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  r = await posts.planStore(db, SID, cfg, deps);
  ok(r.created >= 1, "arma piezas", r);
  ok(planned.length && planned.every((x) => x.plan.style === "invitacion" && x.kit.colors.accent === "#f2b705"), "con el diseño y el color del estilo", planned.map((x) => [x.plan.style, x.kit.colors.accent]));
  ok(copies.length && copies.every((c) => /canchero/.test(c.voice)), "y los textos con su forma de escribir");

  console.log("Borrar el estilo");
  r = await act("styleClear");
  cfg = (await db.collection("ventra_conecta").doc(SID).get()).data();
  ok(r.style === null && !cfg.autopost.style && cfg.autopost.on === true, "vuelve al estilo de Ventra sin tocar el resto");
  ok(!(await db.collection("ventra_conecta").doc(SID).collection("studio").doc("examples").get()).exists, "borra las miniaturas");

  console.log("Publicación hecha a mano");
  const past = Date.now() - 3600e3, later = Date.now() + 2 * 3600e3;
  ok((await fails(async () => act("postCreate", { type: "post", images: [] }))).status === 400, "sin imagen: error");
  ok((await fails(async () => act("postCreate", { type: "post", images: [await png(500, 500)], publishAt: past }))).status === 400, "horario que ya pasó: error");
  ok((await fails(async () => act("postCreate", { type: "post", images: [await png(500, 500)], publishAt: later }, CASHIER))).status === 403, "un empleado no puede");
  saved.length = 0;
  r = await act("postCreate", { type: "post", images: [await png(1000, 1250), await png(1200, 800), await png(900, 900)], caption: "Llegó el fernet 🙌 #kiosco", publishAt: later });
  let p = (await db.collection("ventra_conecta").doc(SID).collection("posts").doc(r.id).get()).data();
  ok(r.ig === true && p.type === "carousel" && p.status === "approved" && p.manual && p.media.length === 3, "3 fotos: carrusel programado", p);
  ok(Math.abs(p.publishAt.toMillis() - later) < 1000 && p.caption === "Llegó el fernet 🙌 #kiosco", "con su texto y su horario");
  ok(saved.length === 3 && saved.every((x) => x.path.startsWith(`conecta/${SID}/manual/${r.id}/`) && x.opts.metadata.contentType === "image/jpeg") && p.media.every((m) => /firebasestorage|test-bucket/.test(m.url) && m.kind === "image"), "las fotos quedan en Storage como JPEG con link", saved.map((x) => x.path));
  const sizes = await Promise.all(saved.map((x) => size(x.buf)));
  ok(sizes.every((s) => s[0] === 1080 && s[1] === 1350), "todas con la medida de la primera (4:5)", sizes);
  r = await act("postCreate", { type: "story", images: [await png(1600, 900), await png(500, 500)], caption: "no va", publishAt: "now" });
  p = (await db.collection("ventra_conecta").doc(SID).collection("posts").doc(r.id).get()).data();
  ok(p.type === "story" && p.media.length === 1 && p.caption === "" && p.publishAt.toMillis() <= Date.now(), "historia: una sola foto, sin texto, sale ya", p);
  r = await act("posts");
  const mine = r.posts.filter((x) => x.manual);
  ok(mine.length === 2 && mine.some((x) => x.type === "carousel" && x.images === 3), "aparecen en la lista como tuyas", mine.map((x) => [x.type, x.images]));

  // La publica la misma tarea que las automáticas
  const sent = [];
  const advance = async (db_, auth, ref, post) => { sent.push(post); await ref.set({ status: "published" }, { merge: true }); return "ok"; };
  await db.collection("ventra_conecta_private").doc(SID).set({ channels: { ig: { token: "TOKEN" } } });
  const pub = await posts.publishDue(db, { advance });
  ok(sent.some((x) => x.manual && x.type === "story") && !sent.some((x) => x.type === "carousel"), "la historia de ahora sale; el carrusel espera su hora", { pub, types: sent.map((x) => x.type) });

  console.log("Texto con IA");
  ai.queue.push("¡Llegó el fernet! Frío y al toque 🙌\n\n#kiosco #lanoche");
  await db.collection("ventra_conecta").doc(SID).set({ autopost: { style: { ...cfg.autopost.style, ...LEARNED, learnedAt: admin.firestore.Timestamp.now() } } }, { merge: true });
  r = await act("postCaption", { images: [await png(600, 600)], hint: "llegó el fernet" });
  const creq = ai.calls[ai.calls.length - 1];
  ok(/fernet/.test(r.caption) && creq.messages[0].content[0].type === "image" && /llegó el fernet/.test(creq.messages[0].content[1].text), "mira la foto y lo que quiere contar", r);
  ok(/canchero/.test(creq.system), "escribe con el estilo aprendido");

  console.log("Tope de IA");
  await D.usageRef(db, SID).set({ costUsd: 99 }, { merge: true });
  ok((await fails(async () => act("postCaption", { images: [await png(600, 600)] }))).status === 429, "sin cupo no escribe");
  ok((await fails(async () => act("styleLearn", { images: [await png(600, 600)] }))).status === 429, "sin cupo no aprende");
  r = await act("postCreate", { type: "post", images: [await png(600, 600)], caption: "a mano", publishAt: later });
  ok(r.id, "pero sí deja programar a mano (no usa IA)");

  console.log(`\n${passed} bien, ${failed} mal`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
