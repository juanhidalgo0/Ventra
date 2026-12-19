// ═══════════════════════════════════════════════════
// Conecta · lo que el dueño hace a mano con las publicaciones de Instagram.
//
//  1. Estilo propio: sube de 1 a 6 publicaciones que le gustan (suyas o de otros). La IA las mira una sola vez
//     y guarda cómo son: diseño que más se parece, fondo claro u oscuro, color de acento, si el precio va grande,
//     tono, emojis y hashtags. Las publicaciones automáticas (posts.js) lo usan para el diseño, los colores y
//     los textos. No copia las imágenes: los diseños siguen siendo los de Ventra, con ese estilo.
//     ventra_conecta/{storeId}.autopost.style = { ...lo aprendido, learnedAt }
//     ventra_conecta/{storeId}/studio/examples = { thumbs: [data URL chica] } (para mostrarlas en la app)
//
//  2. Publicación a mano: el dueño pone sus fotos (1 a 10), el texto, si es publicación o historia, y el día
//     y la hora. Las imágenes se pasan a JPEG con la medida que acepta Instagram y quedan en Storage; la pieza
//     entra a ventra_conecta/{storeId}/posts como "approved" y la publica la misma tarea que las automáticas.
//     También puede pedirle a la IA que le escriba el texto mirando la foto.
//
// Todo lo que usa IA suma al tope del mes (budget.js). Prueba: node firebase/test/conecta-studio.test.cjs
// ═══════════════════════════════════════════════════
const crypto = require("crypto");
const D = require("./db");
const budget = require("./budget");

const { TS, FV, bad } = D;

const MODEL = "claude-haiku-5-5";
const DESIGNS = ["nocturno", "precio", "invitacion"];
const MAX_EXAMPLES = 6;
const MAX_IMAGES = 10;
/** Tamaño máximo de cada imagen que manda la app (base64 ya decodificado) */
const MAX_BYTES = 8 * 1024 * 1024;
/** Instagram acepta publicaciones entre 4:5 (vertical) y 1,91:1 (apaisada) */
const RATIO = { min: 0.8, max: 1.91 };
const HEX = /^#[0-9a-f]{6}$/i;

const str = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const sharp = () => require("sharp");

/** data URL (o base64 suelto) → Buffer. Pura. Tira error si no es una imagen. */
function bufferOf(v) {
  const s = String(v || "");
  const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(s);
  if (!m) throw bad("Mandá una imagen (JPG, PNG o WebP)");
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length) throw bad("La imagen vino vacía");
  if (buf.length > MAX_BYTES) throw bad("Cada imagen puede pesar hasta 8 MB");
  return buf;
}

/** Relación ancho/alto que acepta Instagram para publicaciones. Pura. */
const clampRatio = (r) => Math.min(RATIO.max, Math.max(RATIO.min, r || 1));

/**
 * La imagen como la acepta Instagram (JPEG). Publicación: recorta al centro a la relación pedida (entre 4:5 y
 * 1,91:1) y 1080 de ancho. Historia: 1080 × 1920 con la foto entera sobre un fondo desenfocado de la misma foto.
 */
async function forInstagram(buf, { type, ratio = null }) {
  const img = sharp()(buf, { failOn: "none" }).rotate();
  const meta = await img.metadata();
  const w0 = meta.autoOrient ? meta.autoOrient.width : meta.width;
  const h0 = meta.autoOrient ? meta.autoOrient.height : meta.height;
  if (!w0 || !h0) throw bad("No pude leer esa imagen");
  if (type === "story") {
    const W = 1080, H = 1920;
    const base = await sharp()(buf).rotate().toBuffer();
    const bg = await sharp()(base).resize(W, H, { fit: "cover" }).blur(40).modulate({ brightness: 0.7 }).toBuffer();
    const fg = await sharp()(base).resize(W, H, { fit: "inside", withoutEnlargement: false }).toBuffer();
    const jpg = await sharp()(bg).composite([{ input: fg, gravity: "center" }]).jpeg({ quality: 88 }).toBuffer();
    return { jpg, ratio: W / H };
  }
  const r = clampRatio(ratio || w0 / h0);
  // Recorte al centro con la relación pedida
  let w = w0, h = Math.round(w0 / r);
  if (h > h0) { h = h0; w = Math.round(h0 * r); }
  const left = Math.max(0, Math.floor((w0 - w) / 2)), top = Math.max(0, Math.floor((h0 - h) / 2));
  const W = 1080;
  const jpg = await sharp()(buf).rotate().extract({ left, top, width: w, height: h }).resize(W, Math.round(W / r)).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
  return { jpg, ratio: r };
}

/** Sube a Storage con link de descarga (igual que promo-images). */
async function upload(bucket, path, buf) {
  const token = crypto.randomUUID();
  await bucket.file(path).save(buf, { metadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000", metadata: { firebaseStorageDownloadTokens: token } } });
  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}` : "https://firebasestorage.googleapis.com";
  return `${host}/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** Foto chica para la IA (más barata) y miniatura para la app. */
const small = (buf, px, q = 80) => sharp()(buf).rotate().resize(px, px, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: q }).toBuffer();

const client = (apiKey) => {
  const SDK = require("@anthropic-ai/sdk");
  return new (SDK.default || SDK)({ apiKey, maxRetries: 2, timeout: 60e3 });
};
const imageBlock = (jpg) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpg.toString("base64") } });
const textOf = (res) => (res.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");

const STYLE_SCHEMA = {
  type: "object",
  properties: {
    resumen: { type: "string", description: "Cómo son estas publicaciones, en una o dos oraciones simples para el dueño" },
    diseno: { type: "string", enum: DESIGNS },
    fondoClaro: { type: "boolean" },
    colorAcento: { type: "string", description: "El color fuerte que más se repite, en #rrggbb" },
    precioGrande: { type: "boolean" },
    tono: { type: "string", description: "Cómo escriben, en pocas palabras (ej. canchero y con humor; formal y prolijo)" },
    emojis: { type: "string", enum: ["nada", "pocos", "muchos"] },
    hashtags: { type: "array", items: { type: "string" } },
    frases: { type: "array", items: { type: "string" }, description: "2 a 4 frases cortas al estilo de las que se ven (no copiadas)" },
  },
  required: ["resumen", "diseno", "fondoClaro", "colorAcento", "precioGrande", "tono", "emojis", "hashtags", "frases"],
  additionalProperties: false,
};

/** Lo que devolvió la IA, limpio. Pura. */
function cleanStyle(o) {
  const x = o || {};
  return {
    resumen: str(x.resumen, 300),
    diseno: DESIGNS.includes(x.diseno) ? x.diseno : null,
    fondoClaro: typeof x.fondoClaro === "boolean" ? x.fondoClaro : null,
    colorAcento: HEX.test(String(x.colorAcento || "")) ? String(x.colorAcento).toLowerCase() : null,
    precioGrande: !!x.precioGrande,
    tono: str(x.tono, 120),
    emojis: ["nada", "pocos", "muchos"].includes(x.emojis) ? x.emojis : "pocos",
    hashtags: (Array.isArray(x.hashtags) ? x.hashtags : []).map((h) => "#" + str(h, 40).replace(/^#+/, "").replace(/\s+/g, "")).filter((h) => h.length > 1).slice(0, 8),
    frases: (Array.isArray(x.frases) ? x.frases : []).map((f) => str(f, 90)).filter(Boolean).slice(0, 4),
  };
}

/** La IA mira los ejemplos y dice cómo son. Devuelve { style, cost }. */
async function learn(apiKey, jpgs, { store = {}, impl = null } = {}) {
  const c = impl || client(apiKey);
  const res = await c.messages.create({
    model: MODEL,
    max_tokens: 1200,
    output_config: { effort: "low", format: { type: "json_schema", schema: STYLE_SCHEMA } },
    system: `Mirás publicaciones de Instagram que le gustan al dueño de "${store.name || "un comercio"}", un comercio argentino${store.rubro ? ` (rubro: ${store.rubro})` : ""}, para que sus publicaciones automáticas salgan con ese estilo.
Los diseños de Ventra que podés elegir (diseno):
- nocturno: fondo oscuro, energía de noche o de previa, el precio en un sticker de color.
- precio: fondo claro, el producto grande y el precio bien visible, de oferta.
- invitacion: más tranquilo y lindo, sin precio o con el precio chico, invita a venir o a pedir.
Elegí el que más se parece. colorAcento: el color fuerte de marca que se repite (no negro ni blanco). Todo en español rioplatense y simple.`,
    messages: [{ role: "user", content: [...jpgs.map(imageBlock), { type: "text", text: "¿Cómo son estas publicaciones?" }] }],
  });
  return { style: cleanStyle(JSON.parse(textOf(res) || "{}")), cost: require("../chat").costOf(res.usage || {}) };
}

/** Nota para la IA que escribe los textos de las publicaciones (posts.writeCopy). Pura. "" si no hay estilo. */
function voiceNote(style) {
  if (!style || !style.learnedAt) return "";
  const parts = [];
  if (style.tono) parts.push(`Escribí con este tono: ${style.tono}.`);
  parts.push(style.emojis === "nada" ? "Sin emojis." : style.emojis === "muchos" ? "Usá varios emojis." : "Pocos emojis.");
  if (style.frases && style.frases.length) parts.push(`Frases del estilo que le gusta al dueño (inspirate, no las copies): ${style.frases.map((f) => f.replace(/[.!¡]+$/, "")).join(" / ")}.`);
  if (style.hashtags && style.hashtags.length) parts.push(`Hashtags que suele usar: ${style.hashtags.join(" ")}.`);
  return parts.join(" ");
}

/**
 * El kit de marca con el estilo aprendido encima (solo para Conecta: no cambia el kit del dueño). Pura salvo
 * brand.palette. Devuelve { kit, design }.
 */
function applyStyle(kit, style, brand) {
  if (!style || !style.learnedAt) return { kit, design: null };
  const tweaks = { ...(kit.tweaks || {}) };
  if (style.colorAcento && !tweaks.accent) tweaks.accent = style.colorAcento;
  if (typeof style.fondoClaro === "boolean") tweaks.lightBackground = style.fondoClaro;
  if (style.precioGrande && !tweaks.priceScale) tweaks.priceScale = 1.25;
  const colors = brand && brand.palette ? brand.palette({ store: kit.store || {}, logo: kit.logoColors || null, tweaks }) : kit.colors;
  return { kit: { ...kit, tweaks, colors }, design: style.diseno || null };
}

const studioRef = (db, sid) => D.root(db, sid).collection("studio").doc("examples");
const postsCol = (db, sid) => D.root(db, sid).collection("posts");

/** Lo que el dueño hace desde la app. io: { apiKey, bucket, notify }. Devuelve undefined si la acción no es de acá. */
async function ownerAction(db, sid, cfg, action, body, by, io = {}) {
  const ref = D.root(db, sid);
  const needsBudget = async () => {
    if (!(await budget.left(db, sid, cfg))) throw bad("La IA ya usó todo lo de este mes. El mes que viene vuelve a andar.", 429);
  };
  switch (action) {
    case "style": {
      const ex = (await studioRef(db, sid).get()).data() || {};
      const st = (cfg.autopost || {}).style || null;
      return { style: st && st.learnedAt ? { ...st, learnedAt: D.ms(st.learnedAt) } : null, examples: ex.thumbs || [] };
    }
    case "styleLearn": {
      const imgs = (Array.isArray(body.images) ? body.images : []).slice(0, MAX_EXAMPLES);
      if (!imgs.length) throw bad("Subí al menos una publicación de ejemplo");
      await needsBudget();
      const bufs = imgs.map(bufferOf);
      const [forAi, thumbs] = await Promise.all([Promise.all(bufs.map((b) => small(b, 768))), Promise.all(bufs.map((b) => small(b, 220, 72)))]);
      const store = { name: cfg.businessName || null, rubro: cfg.rubro || null };
      const r = await learn(io.apiKey, forAi, { store, impl: io.aiClient || null });
      await budget.charge(db, sid, cfg, r.cost, "styleLearns", { notify: io.notify || null });
      const style = { ...r.style, examples: thumbs.length, learnedAt: TS().now() };
      await ref.set({ autopost: { style } }, { merge: true });
      await studioRef(db, sid).set({ thumbs: thumbs.map((t) => "data:image/jpeg;base64," + t.toString("base64")), at: TS().now() });
      await D.logActivity(db, sid, { by, action: "le enseñó su estilo a la IA", detail: `${thumbs.length} ejemplo${thumbs.length === 1 ? "" : "s"}` });
      return { style: { ...style, learnedAt: Date.now() }, examples: thumbs.map((t) => "data:image/jpeg;base64," + t.toString("base64")) };
    }
    case "styleClear": {
      await ref.set({ autopost: { style: FV().delete() } }, { merge: true });
      await studioRef(db, sid).delete();
      await D.logActivity(db, sid, { by, action: "borró el estilo aprendido" });
      return { style: null, examples: [] };
    }
    // La IA escribe el texto mirando la primera foto (no publica nada)
    case "postCaption": {
      await needsBudget();
      const buf = bufferOf((Array.isArray(body.images) ? body.images : [])[0]);
      const st = (cfg.autopost || {}).style;
      const res = await (io.aiClient || client(io.apiKey)).messages.create({
        model: MODEL,
        max_tokens: 600,
        output_config: { effort: "low" },
        system: `Sos el community manager de "${cfg.businessName || "un comercio"}", un comercio argentino. Escribís el epígrafe de una publicación de Instagram en español rioplatense: corto, con onda y sin errores. Nunca inventás precios, promociones, fechas ni condiciones que no te dieron. Terminá con 3 a 5 hashtags útiles. Respondé solo con el texto, sin comillas.${st ? " " + voiceNote({ ...st, learnedAt: 1 }) : ""}${(cfg.profile || {}).text ? `\nLo que sabés del comercio:\n${String(cfg.profile.text).slice(0, 1500)}` : ""}`,
        messages: [{ role: "user", content: [imageBlock(await small(buf, 768)), { type: "text", text: `Escribí el epígrafe de esta ${body.type === "story" ? "historia (una línea corta)" : "publicación"}.${str(body.hint, 300) ? ` Lo que quiere contar el dueño: ${str(body.hint, 300)}` : ""}` }] }],
      });
      await budget.charge(db, sid, cfg, require("../chat").costOf(res.usage || {}), "captions", { notify: io.notify || null });
      return { caption: str(textOf(res), 2200) };
    }
    // Publicación o historia armada por el dueño: sus fotos, su texto, su día y hora
    case "postCreate": {
      if (!io.bucket) throw bad("No se pueden guardar imágenes ahora. Probá de nuevo.", 503);
      const type = body.type === "story" ? "story" : "post";
      const imgs = (Array.isArray(body.images) ? body.images : []).slice(0, type === "story" ? 1 : MAX_IMAGES);
      if (!imgs.length) throw bad("Poné al menos una imagen");
      const at = body.publishAt === "now" || !body.publishAt ? Date.now() : Number(body.publishAt);
      if (!(at > Date.now() - 60e3)) throw bad("Elegí un horario que todavía no pasó");
      if (at > Date.now() + 60 * D.DAY) throw bad("Se puede programar hasta 60 días adelante");
      const id = postsCol(db, sid).doc().id;
      const media = [];
      let ratio = null;
      for (let i = 0; i < imgs.length; i++) {
        // Instagram muestra todas las del carrusel con la medida de la primera
        const out = await forInstagram(bufferOf(imgs[i]), { type, ratio });
        if (i === 0) ratio = out.ratio;
        const path = `conecta/${sid}/manual/${id}/${i + 1}.jpg`;
        media.push({ url: await upload(io.bucket, path, out.jpg), kind: "image", path });
      }
      const post = {
        type: type === "post" && media.length > 1 ? "carousel" : type, status: "approved", publishAt: TS().fromMillis(Math.max(at, Date.now())),
        caption: type === "story" ? "" : str(body.caption, 2200), media, products: [], manual: true, auto: false,
        createdBy: by, approvedBy: by, createdAt: TS().now(), updatedAt: TS().now(),
      };
      await postsCol(db, sid).doc(id).set(post);
      const when = at <= Date.now() + 60e3 ? "ya" : new Date(at).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
      await D.logActivity(db, sid, { by, action: `programó ${type === "story" ? "una historia" : media.length > 1 ? "un carrusel" : "una publicación"}`, detail: when });
      return { id, ig: !!(((cfg.channels || {}).ig || {}).connected) };
    }
    default:
      return undefined;
  }
}

const ACTIONS = ["style", "styleLearn", "styleClear", "postCaption", "postCreate"];

module.exports = { ACTIONS, DESIGNS, MAX_EXAMPLES, MAX_IMAGES, bufferOf, clampRatio, upload, forInstagram, cleanStyle, learn, voiceNote, applyStyle, ownerAction, STYLE_SCHEMA };
