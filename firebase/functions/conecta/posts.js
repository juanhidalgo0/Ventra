// ═══════════════════════════════════════════════════
// Conecta · publicaciones e historias automáticas en el Instagram del comercio.
//
// El dueño elige en Mensajes → Publicaciones cuántas publicaciones por semana y cuántas historias por día,
// qué días y a qué hora, y si las aprueba antes o salen solas (piloto automático).
//
//   plan (ventraConectaPosts, cada 5 min): a cada comercio con esto prendido le arma lo que falta de los
//     próximos 7 días. Elige productos de la caja con precio (rotando, sin repetir en 14 días), la IA escribe
//     los textos y el generador de promos (promo-images) arma la imagen con su logo y sus colores.
//   publicar (la misma tarea, antes de armar): lo aprobado que ya llegó a su hora sale por la API de Instagram
//     con el token del comercio (mismo motor que el Instagram de Ventra: instagram.advance).
//
// Datos: ventra_conecta/{storeId}.autopost (ajustes, los lee la app) y ventra_conecta/{storeId}/posts/{id}.
// Estados: draft (espera aprobación) → approved → processing → published | failed; discarded si la descarta.
//
// Es parte de la premium de Conecta (premium.js): sin ella no se arma ni se publica nada.
//
// Qué muestra depende de lo que usa el comercio (profile.js): si toma turnos, sus servicios ("reservá tu turno");
// si tiene tienda online, los productos de la tienda con su foto ("pedilo online, link en la bio"); si solo usa la
// caja, los productos de la caja ("pasá por el local").
// ═══════════════════════════════════════════════════
const crypto = require("crypto");
const D = require("./db");
const { MODEL } = require("./ai");
const premiumOf = require("./premium");
const profileOf = require("./profile");
const budget = require("./budget");
const studio = require("./studio");
const chat = require("../chat");

const { ms, TS, bad } = D;
const DAY = 864e5;
const AR_OFFSET_H = 3; // Argentina: UTC-3 todo el año
const HORIZON_DAYS = 7;
const REPEAT_DAYS = 14;
const PER_RUN = 4; // piezas por comercio en cada vuelta (cada una tarda unos segundos de Chromium)
const MAX_POSTS_WEEK = 7;
const MAX_STORIES_DAY = 3;
const STATUSES = ["draft", "approved", "processing", "published", "failed", "discarded"];

const premium = (db, cfg, now) => premiumOf.of(db, cfg, now);

const DEFAULTS = Object.freeze({
  on: false,
  postsPerWeek: 3,
  postDays: [1, 3, 5], // 0 = domingo
  postHour: "19:00",
  storiesPerDay: 1,
  storyHour: "11:00",
  approve: true, // true: quedan para aprobar; false: piloto automático
  withPrice: true,
  focus: "",
});

const str = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const hourOk = (h, fb) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(h)) ? String(h) : fb);
const clampInt = (v, lo, hi, fb) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb; };

/** Ajustes limpios (lo que manda la app). Pura. */
function cleanSettings(x = {}, prev = {}) {
  const base = { ...DEFAULTS, ...prev };
  const days = Array.isArray(x.postDays) ? [...new Set(x.postDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : base.postDays;
  const postsPerWeek = clampInt(x.postsPerWeek ?? base.postsPerWeek, 0, MAX_POSTS_WEEK, DEFAULTS.postsPerWeek);
  return {
    on: x.on === undefined ? !!base.on : !!x.on,
    postsPerWeek,
    postDays: days.length ? days.slice(0, 7) : DEFAULTS.postDays,
    postHour: hourOk(x.postHour ?? base.postHour, DEFAULTS.postHour),
    storiesPerDay: clampInt(x.storiesPerDay ?? base.storiesPerDay, 0, MAX_STORIES_DAY, DEFAULTS.storiesPerDay),
    storyHour: hourOk(x.storyHour ?? base.storyHour, DEFAULTS.storyHour),
    approve: x.approve === undefined ? base.approve !== false : !!x.approve,
    withPrice: x.withPrice === undefined ? base.withPrice !== false : !!x.withPrice,
    focus: str(x.focus ?? base.focus, 400),
  };
}

/** Fecha en Argentina de un instante: { y, m, d, dow } */
function arDate(t) {
  const x = new Date(t - AR_OFFSET_H * 3600e3);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate(), dow: x.getUTCDay() };
}
const arAt = ({ y, m, d }, hhmm, plusMin = 0) => {
  const [hh, mm] = hhmm.split(":").map(Number);
  return Date.UTC(y, m, d, hh + AR_OFFSET_H, mm + plusMin);
};

/**
 * Los turnos de los próximos días: [{ type: "post"|"story", at }]. Pura.
 * Publicaciones: en los días elegidos, hasta postsPerWeek por semana corrida. Historias: cada día, separadas 3 h.
 */
function slots(s, fromMs = Date.now(), days = HORIZON_DAYS) {
  const out = [];
  let posts = 0;
  for (let i = 0; i < days; i++) {
    const day = arDate(fromMs + i * DAY);
    if (s.postsPerWeek > 0 && posts < s.postsPerWeek && s.postDays.includes(day.dow)) {
      const at = arAt(day, s.postHour);
      if (at > fromMs + 30 * 60e3) { out.push({ type: "post", at }); posts++; }
    }
    for (let k = 0; k < s.storiesPerDay; k++) {
      const at = arAt(day, s.storyHour, k * 180);
      if (at > fromMs + 30 * 60e3) out.push({ type: "story", at });
    }
  }
  return out;
}

/** Turnos que todavía no tienen pieza (una pieza ocupa su turno si es del mismo tipo y sale a menos de 90 min). Pura. */
function missing(want, existing) {
  const taken = existing.filter((p) => p.status !== "discarded");
  return want.filter((w) => !taken.some((p) => p.type === w.type && Math.abs(p.at - w.at) < 90 * 60e3));
}

/** Un producto para cada turno: activos, con precio, con foto primero, sin repetir lo reciente. Pura. */
function pickProducts(products, recentIds, n, seed = Date.now()) {
  const yes = (v) => v === true || v === "true" || v === "1" || v === 1 || v == null;
  const ok = products.filter((p) => yes(p.active) && Number(p.price) > 0 && String(p.name || "").trim().length > 2);
  const recent = new Set(recentIds.map(String));
  const score = (p) => (p.image_url ? 0 : 1) + (recent.has(String(p.id)) ? 2 : 0);
  const h = (id) => crypto.createHash("sha1").update(`${seed}:${id}`).digest().readUInt32BE(0);
  const sorted = [...ok].sort((a, b) => score(a) - score(b) || h(a.id) - h(b.id));
  return sorted.slice(0, n);
}

/** Un servicio de la agenda para cada turno, rotando, con una foto de la galería o de quien atiende. Pura. */
function pickServices(store, recentIds, n, seed = Date.now()) {
  const a = (store && store.agenda) || {};
  const sv = (a.services || []).filter((x) => x && x.active !== false && String(x.name || "").trim().length > 1);
  if (!sv.length) return [];
  const pics = [...(a.gallery || []).filter((u) => typeof u === "string" && /^https:/.test(u)),
    ...(a.staff || []).filter((x) => x && x.active !== false && x.photoUrl).map((x) => x.photoUrl),
    ...(store.bannerUrl ? [store.bannerUrl] : [])];
  const recent = new Set(recentIds.map(String));
  const h = (id) => crypto.createHash("sha1").update(`${seed}:${id}`).digest().readUInt32BE(0);
  const sorted = [...sv].sort((x, y) => (recent.has(`svc:${x.id}`) - recent.has(`svc:${y.id}`)) || h(x.id) - h(y.id));
  const out = [];
  for (let i = 0; i < n && sorted.length; i++) {
    const x = sorted[i % sorted.length];
    out.push({ id: `svc:${x.id}`, name: x.name, price: Number(x.price) || 0, durationMin: Number(x.durationMin) || null, kind: "service", photoUrl: pics.length ? pics[(h(x.id) + i) % pics.length] : null });
  }
  return out;
}

/** Productos de la tienda online: con stock, precio y foto primero, sin repetir lo reciente. Pura. */
function pickStoreItems(items, recentIds, n, seed = Date.now()) {
  const ok = (items || []).filter((x) => x && x.inStock !== false && Number(x.price) > 0 && String(x.name || "").trim().length > 2 && x.productId);
  const recent = new Set(recentIds.map(String));
  const score = (x) => (x.imageUrl ? 0 : 1) + (recent.has(`web:${x.productId}`) ? 2 : 0);
  const h = (id) => crypto.createHash("sha1").update(`${seed}:${id}`).digest().readUInt32BE(0);
  return [...ok].sort((a, b) => score(a) - score(b) || h(a.productId) - h(b.productId)).slice(0, n)
    .map((x) => ({ id: `web:${x.productId}`, name: x.name, price: Number(x.price) || 0, kind: "product", photoUrl: x.imageUrl || null, category: x.category || null }));
}

/** Qué se ve en cada pieza según lo que usa el comercio. Devuelve { via: 'agenda'|'tienda'|'caja', items }. Pura. */
function pickSubjects(prof, recentIds, n, seed = Date.now()) {
  const order = [prof.primary, "agenda", "tienda", "caja"].filter((x, i, a) => x && a.indexOf(x) === i && prof.modes[x]);
  for (const via of order) {
    const items = via === "agenda" ? pickServices(prof.store, recentIds, n, seed)
      : via === "tienda" ? pickStoreItems(prof.tiendaItems, recentIds, n, seed)
        : pickProducts(prof.cajaItems || [], recentIds, n, seed).map((x) => ({ ...x, kind: "product" }));
    if (items.length) return { via, items };
  }
  return { via: null, items: [] };
}

/** Lo que se le pide a la IA en cada caso. Pura. */
const VIA = {
  agenda: { what: "este servicio", cta: "RESERVÁ TU TURNO", caption: "2 o 3 líneas que inviten a reservar el turno online con el link de la bio (o por mensaje directo)" },
  tienda: { what: "este producto", cta: "PEDILO ONLINE", caption: "2 o 3 líneas que inviten a pedir por la tienda online con el link de la bio" },
  caja: { what: "este producto", cta: "PASÁ A BUSCARLO", caption: "2 o 3 líneas que inviten a pasar por el local o a consultar por mensaje directo" },
};

const COPY_SCHEMA = {
  type: "object",
  properties: {
    etiqueta: { type: "string" }, titulo: { type: "string" }, detalle: { type: "string" },
    frase: { type: "string" }, accion: { type: "string" }, caption: { type: "string" },
  },
  required: ["etiqueta", "titulo", "detalle", "frase", "accion", "caption"],
  additionalProperties: false,
};

/** La IA escribe los textos de la imagen y el epígrafe. Devuelve { texts, caption, cost } (cost en US$). */
async function writeCopy(apiKey, { store, product, type, focus, withPrice, via = "caja", voice = "" }) {
  const how = VIA[via] || VIA.caja;
  const SDK = require("@anthropic-ai/sdk");
  const client = new (SDK.default || SDK)({ apiKey, maxRetries: 2, timeout: 45e3 });
  const price = withPrice && product.price ? `$${Math.round(Number(product.price)).toLocaleString("es-AR")}` : "sin precio";
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 800,
    output_config: { effort: "low", format: { type: "json_schema", schema: COPY_SCHEMA } },
    system: `Sos el community manager de "${store.name}", un comercio argentino (rubro: ${store.rubro || "comercio"}). Escribís en español rioplatense, con onda, corto y sin errores. Nunca inventás promociones, descuentos, fechas ni condiciones que no te dieron. No pongas el precio en los textos de la imagen (lo pone el diseño).${store.about ? `\nSobre el comercio: ${store.about}` : ""}${focus ? `\nLo que el dueño quiere que se note: ${focus}` : ""}${voice ? `\nEstilo del dueño: ${voice}` : ""}`,
    messages: [{
      role: "user",
      content: `Armá una ${type === "story" ? "historia" : "publicación"} de Instagram para ${how.what}: ${product.name} (precio: ${price}${product.durationMin ? `, dura ${product.durationMin} minutos` : ""}).
- etiqueta: gancho de 2 a 4 palabras (ej. ${via === "agenda" ? "TU MOMENTO, RENOVÁ TU LOOK" : "PARA LA PREVIA, EL DE SIEMPRE"}).
- titulo: el nombre limpio del ${via === "agenda" ? "servicio" : "producto (ej. Fernet Branca, no FERNET BRANCA 750ML)"}.
- detalle: ${via === "agenda" ? "qué incluye o cuánto dura, corto" : "tamaño o qué es, corto"}.
- frase: una línea con onda.
- accion: el botón (ej. ${how.cta}).
- caption: ${type === "story" ? "una línea corta" : `${how.caption}, más 3 a 5 hashtags útiles del rubro y de la zona`}${withPrice && product.price ? ", podés mencionar el precio exacto" : ""}.`,
    }],
  });
  const out = JSON.parse((res.content || []).filter((b) => b.type === "text").map((b) => b.text).join("") || "{}");
  const t = (k, n) => str(out[k], n);
  return {
    texts: { etiqueta: t("etiqueta", 40), titulo: t("titulo", 60), detalle: t("detalle", 80), frase: t("frase", 90), accion: t("accion", 30) },
    caption: t("caption", 2000),
    cost: chat.costOf(res.usage || {}),
  };
}

const postsCol = (db, sid) => D.root(db, sid).collection("posts");

/** Lo que ve la app de una pieza. Pura. */
function postView(id, p) {
  return {
    id, type: p.type, status: p.status, publishAt: ms(p.publishAt) || null, publishedAt: ms(p.publishedAt) || null,
    caption: p.caption || "", image: ((p.media || [])[0] || {}).url || null,
    products: (p.products || []).map((x) => ({ name: x.name, price: x.price })),
    permalink: p.permalink || null, error: p.error || null, auto: !!p.auto, manual: !!p.manual, images: (p.media || []).length,
  };
}

/** Piezas que vienen y las últimas publicadas */
async function list(db, sid) {
  const snap = await postsCol(db, sid).where("publishAt", ">=", TS().fromMillis(Date.now() - 30 * DAY)).orderBy("publishAt", "asc").limit(120).get();
  return snap.docs.map((d) => postView(d.id, d.data())).filter((p) => p.status !== "discarded");
}

/**
 * Arma lo que falta de los próximos días para un comercio. deps: { apiKey, sql, bucket, promo, brand, logger, now, writeCopy? }.
 * Devuelve { created, skipped? }.
 */
async function planStore(db, sid, cfg, deps) {
  const s = cleanSettings(cfg.autopost || {});
  const now = deps.now || Date.now();
  const ref = D.root(db, sid);
  const note = (patch) => ref.set({ autopost: patch }, { merge: true });
  if (!s.on) return { skipped: "apagado" };
  if (!cfg.allowed) return { skipped: "Conecta no habilitado" };
  if (!(await premium(db, cfg, now)).on) { await note({ issue: null, lastRunAt: now, planRequestedAt: null }); return { skipped: "sin la función premium" }; }
  if (!((cfg.channels || {}).ig || {}).connected) { await note({ issue: "Conectá tu Instagram en Ajustes para que salgan las publicaciones", lastRunAt: now }); return { skipped: "sin Instagram" }; }

  const existing = (await postsCol(db, sid).where("publishAt", ">=", TS().fromMillis(now - REPEAT_DAYS * DAY)).get()).docs.map((d) => ({ ...d.data(), at: ms(d.data().publishAt) }));
  const todo = missing(slots(s, now), existing.filter((p) => p.at >= now - 60e3)).slice(0, PER_RUN);
  if (!todo.length) { await note({ issue: null, lastRunAt: now, planRequestedAt: null }); return { created: 0 }; }

  const baseKit = await deps.brand.load({ sql: deps.sql, db, bucket: deps.bucket }, cfg.ownerUid);
  // El estilo que aprendió de los ejemplos del dueño (studio.js): diseño, colores y forma de escribir
  const learned = (cfg.autopost || {}).style || null;
  const { kit, design } = studio.applyStyle(baseKit, learned, deps.brand);
  const voice = studio.voiceNote(learned);
  if (kit.needs.length) {
    const what = kit.needs.map((n) => (n === "logo" ? "el logo" : "el nombre del comercio")).join(" y ");
    await note({ issue: `Falta ${what}: cargalo en Ventra (Configuración → Comercio) para que las imágenes salgan con tu marca`, lastRunAt: now, planRequestedAt: null });
    return { skipped: `falta ${what}` };
  }
  const prof = await profileOf.build(db, sid, cfg, { sql: deps.sql, listProducts: deps.promo.listProducts });
  const recentIds = existing.flatMap((p) => (p.products || []).map((x) => x.id));
  const { via, items: chosen } = pickSubjects(prof, recentIds, todo.length, now);
  if (!chosen.length) {
    const why = prof.modes.agenda ? "No encontré servicios activos en tu agenda para mostrar" : prof.modes.tienda ? "No encontré productos con precio en tu tienda online para mostrar" : "No encontré productos con precio en tu caja para mostrar";
    await note({ issue: why, lastRunAt: now, planRequestedAt: null });
    return { skipped: "sin productos" };
  }
  // Los textos los escribe la IA: suman al mismo cupo del mes que las respuestas (budget.js)
  if (!(await budget.left(db, sid, cfg))) {
    await note({ issue: "La IA de Conecta ya usó todo lo de este mes: el mes que viene siguen saliendo solas", lastRunAt: now, planRequestedAt: null });
    return { skipped: "tope de IA del mes" };
  }
  if (!(await deps.promo.allow(db, cfg.ownerUid, chosen.length, now))) {
    await note({ issue: "Hoy ya se armaron muchas imágenes: mañana sigue sola", lastRunAt: now, planRequestedAt: null });
    return { skipped: "tope diario" };
  }

  const st = prof.store || {};
  const store = { name: kit.name, rubro: (st.agenda && st.agenda.enabled && st.agenda.kind) || st.rubro || cfg.rubro || null, about: String(st.description || "").slice(0, 300) };
  const photoImpl = deps.photoImpl || (async (p) => {
    if (p.photoUrl) {
      const r = await fetch(p.photoUrl);
      if (r.ok) return { buf: Buffer.from(await r.arrayBuffer()), source: "url" };
    }
    return require("../promo-images/photos").productPhoto({ bucket: deps.bucket, uid: cfg.ownerUid }, p);
  });
  let created = 0;
  const problems = [];
  for (let i = 0; i < chosen.length; i++) {
    const slot = todo[i], product = chosen[i];
    try {
      const copy = await (deps.writeCopy || writeCopy)(deps.apiKey, { store, product, type: slot.type, focus: s.focus, withPrice: s.withPrice, via, voice });
      await budget.charge(db, sid, cfg, Number(copy.cost) || 0, "postCopies", { notify: deps.notify || null });
      const price = s.withPrice ? Number(product.price) || null : null;
      const plan = {
        products: [{ id: product.id, name: product.name, barcode: product.barcode || null, hasImage: !!product.image_url, price: Number(product.price) || 0, ownPhoto: null, photoUrl: product.photoUrl || null }],
        price, oldPrice: null, texts: copy.texts, style: design || deps.brand.styleOrder(kit)[0], format: slot.type === "story" ? "story" : "post", scene: null,
      };
      const r = await deps.promo.generate({ db, bucket: deps.bucket, uid: cfg.ownerUid, kit, logger: deps.logger, photoImpl }, plan, { from: "conecta", now });
      if (r.missing) { problems.push(`${product.name}: sin foto`); continue; }
      const v = r.variants[0];
      await postsCol(db, sid).add({
        type: slot.type, status: s.approve ? "draft" : "approved", publishAt: TS().fromMillis(slot.at),
        caption: slot.type === "story" ? "" : copy.caption, media: [{ url: v.url, kind: "image", path: v.path }],
        products: [{ id: product.id, name: product.name, price: Number(product.price) || 0 }], via, style: v.style, jobId: r.id,
        auto: true, createdAt: TS().now(), updatedAt: TS().now(),
      });
      created++;
    } catch (err) {
      problems.push(`${product.name}: ${err.message}`);
      if (deps.logger) deps.logger.warn(`Conecta publicaciones ${sid}`, product.name, err.message);
    }
  }
  await note({ issue: created ? null : problems.length ? "No pude armar las imágenes esta vez: vuelvo a probar en un rato" : null, lastRunAt: now, planRequestedAt: null });
  if (created) await D.logActivity(db, sid, { by: "la IA", action: `armó ${created} ${created === 1 ? "pieza" : "piezas"} para Instagram` });
  return { created, ...(problems.length ? { problems } : {}) };
}

/** Comercios a los que les toca armar: prendidos y (pidieron "armar ahora" o pasaron 6 h desde la última vuelta) */
async function plan(db, deps) {
  const snap = await db.collection(D.ROOT).where("autopost.on", "==", true).get();
  const now = deps.now || Date.now();
  const out = {};
  for (const d of snap.docs) {
    const cfg = d.data();
    const a = cfg.autopost || {};
    const due = a.planRequestedAt || !a.lastRunAt || now - ms(a.lastRunAt) > 6 * 3600e3;
    if (!due) continue;
    out[cfg.businessName || d.id] = await planStore(db, d.id, cfg, deps).catch((err) => ({ error: err.message }));
  }
  return out;
}

/** Deja al día lo que la IA sabe de cada comercio con Conecta (cada 6 h). deps: { sql, promo, logger, now }. */
async function refreshProfiles(db, deps = {}) {
  const now = deps.now || Date.now();
  const snap = await db.collection(D.ROOT).where("allowed", "==", true).get();
  const out = {};
  for (const d of snap.docs) {
    const cfg = d.data();
    if (!profileOf.stale(cfg, now)) continue;
    if (!(await premium(db, cfg, now)).on) continue;
    try {
      const p = await profileOf.refresh(db, d.id, cfg, { sql: deps.sql, listProducts: deps.promo && deps.promo.listProducts });
      out[cfg.businessName || d.id] = p.primary || "sin datos";
    } catch (err) {
      if (deps.logger) deps.logger.warn(`Conecta perfil ${d.id}`, err.message);
    }
  }
  return out;
}

/** Publica lo aprobado que ya llegó a su hora. advance = instagram.advance (se inyecta para las pruebas). */
async function publishDue(db, { advance, logger } = {}) {
  const now = Date.now();
  const out = [];
  const stores = await db.collection(D.ROOT).where("channels.ig.connected", "==", true).get();
  for (const sd of stores.docs) {
    const cfg = sd.data();
    if (!cfg.allowed) continue;
    if (!(await premium(db, cfg, now)).on) continue;
    const snap = await postsCol(db, sd.id).where("status", "in", ["approved", "processing"]).get();
    const due = snap.docs.filter((d) => d.data().status === "processing" || ms(d.data().publishAt) <= now);
    if (!due.length) continue;
    const token = (((await D.priv(db, sd.id).get()).data() || {}).channels || {}).ig?.token;
    if (!token) continue;
    for (const doc of due) {
      const post = doc.data();
      try {
        out.push(await advance(db, { token, userId: cfg.channels.ig.accountId }, doc.ref, post));
      } catch (err) {
        const tries = (post.tries || 0) + 1;
        const final = tries >= 3 || !!err.final;
        if (logger) logger.warn(`Conecta publicación ${sd.id}/${doc.id}`, err.message);
        await doc.ref.set({ status: final ? "failed" : post.status, tries, error: err.message, updatedAt: TS().now() }, { merge: true });
        if (final) await D.logActivity(db, sd.id, { by: "Instagram", action: "rechazó una publicación", detail: err.message });
        out.push(`${doc.id}: ${final ? "falló" : "reintenta"}`);
      }
    }
  }
  return out.join(", ") || "nada";
}

/** Lo que hace el dueño desde la app (owner.js ya verificó que es el dueño). */
async function ownerAction(db, sid, cfg, action, body, by) {
  const ref = D.root(db, sid);
  const getPost = async (id) => {
    const r = postsCol(db, sid).doc(str(id, 80) || "-");
    const p = (await r.get()).data();
    if (!p) throw bad("No está esa publicación", 404);
    return { r, p };
  };
  const editable = (p) => { if (!["draft", "approved", "failed"].includes(p.status)) throw bad("Esa ya salió o se está publicando"); };

  switch (action) {
    case "posts": {
      const a = cfg.autopost || {};
      return { settings: cleanSettings(a), issue: a.issue || null, lastRunAt: ms(a.lastRunAt) || null, planning: !!a.planRequestedAt, posts: await list(db, sid) };
    }
    case "postsSettings": {
      const next = cleanSettings(body.settings || {}, cfg.autopost || {});
      const turnedOn = next.on && !(cfg.autopost || {}).on;
      await ref.set({ autopost: { ...next, ...(turnedOn ? { planRequestedAt: TS().now() } : {}) } }, { merge: true });
      await D.logActivity(db, sid, { by, action: turnedOn ? "prendió las publicaciones automáticas" : !next.on && (cfg.autopost || {}).on ? "apagó las publicaciones automáticas" : "cambió las publicaciones automáticas" });
      return { settings: next };
    }
    case "postsPlanNow": {
      if (!(cfg.autopost || {}).on) throw bad("Primero prendé las publicaciones automáticas");
      await ref.set({ autopost: { planRequestedAt: TS().now() } }, { merge: true });
      return { ok: true };
    }
    case "postApprove": {
      const { r, p } = await getPost(body.id);
      editable(p);
      await r.set({ status: "approved", approvedBy: by, error: null, tries: 0, updatedAt: TS().now() }, { merge: true });
      return { ok: true };
    }
    case "postNow": {
      const { r, p } = await getPost(body.id);
      editable(p);
      await r.set({ status: "approved", approvedBy: by, publishAt: TS().now(), error: null, tries: 0, updatedAt: TS().now() }, { merge: true });
      await D.logActivity(db, sid, { by, action: `mandó a publicar ${p.type === "story" ? "una historia" : "una publicación"} ya` });
      return { ok: true };
    }
    case "postEdit": {
      const { r, p } = await getPost(body.id);
      editable(p);
      const patch = { updatedAt: TS().now() };
      if (body.caption !== undefined) patch.caption = str(body.caption, 2200);
      if (body.publishAt !== undefined) {
        const at = Number(body.publishAt);
        if (!(at > Date.now() + 60e3)) throw bad("Elegí un horario que todavía no pasó");
        patch.publishAt = TS().fromMillis(at);
      }
      await r.set(patch, { merge: true });
      return { ok: true };
    }
    case "postDiscard": {
      const { r, p } = await getPost(body.id);
      editable(p);
      await r.set({ status: "discarded", discardedBy: by, updatedAt: TS().now() }, { merge: true });
      return { ok: true };
    }
    default:
      return undefined;
  }
}

const ACTIONS = ["posts", "postsSettings", "postsPlanNow", "postApprove", "postNow", "postEdit", "postDiscard"];

module.exports = { DEFAULTS, STATUSES, ACTIONS, pickServices, pickStoreItems, pickSubjects, refreshProfiles, cleanSettings, slots, missing, pickProducts, writeCopy, postView, planStore, plan, publishDue, ownerAction };
