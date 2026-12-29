// ═══════════════════════════════════════════════════
// La grilla del perfil de Instagram: que no se junten dos piezas iguales.
//
// Cada pieza del feed tiene una familia visual:
//   libreta → hoja de cuaderno (consejos, cómo se hace)
//   verde   → verde de la marca con la app real (portada "celular") y los reels
//   afiche  → afiche por rubro, color pleno
//   real    → fotos reales (Paulos, la historia del dueño)
//   otro    → lo que no se sabe (publicaciones hechas a mano): no cuenta
//
// Regla: cada pieza distinta de la anterior y de la de 3 atrás (la que queda justo arriba
// en una grilla de 3 columnas). Turnarlas en orden fijo de a 3 arma columnas; con esta regla no.
// ═══════════════════════════════════════════════════
const designs = require("./designs");

const FAMILIAS = ["libreta", "verde", "afiche", "real"];
const GRAPH = "https://graph.instagram.com/v25.0";
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || 0);

/** Familia de un documento de ventra_ig_posts */
function familyOfPost(p) {
  if (!p) return "otro";
  if (FAMILIAS.includes(p.family)) return p.family;
  if (p.rubro) return "afiche";
  if (p.type === "reel") return "verde";
  if (p.design) return designs.familyOf(p.design);
  return "otro";
}

/** ¿La pieza i (lista de la más vieja a la más nueva) repite con la anterior o con la de 3 atrás? */
function breaks(fams, i) {
  const f = fams[i];
  if (!f || f === "otro") return false;
  return fams[i - 1] === f || fams[i - 3] === f;
}

/**
 * Lo que hoy se ve en el perfil + lo que ya está en la cola, de la más vieja a la más nueva.
 * Lo publicado sale de Instagram en vivo (así lo archivado no cuenta); si no se puede leer,
 * de lo que guardamos. Devuelve [{ at, family, id }].
 */
async function currentGrid(db, ig, { fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const snap = await db.collection("ventra_ig_posts").where("publishAt", ">=", new Date(now - 90 * 864e5)).get();
  const posts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const byMedia = new Map(posts.filter((p) => p.mediaId).map((p) => [String(p.mediaId), p]));
  let published = null;
  if (ig && ig.token && ig.userId && fetchImpl) {
    try {
      const url = `${GRAPH}/${ig.userId}/media?fields=id,media_type,timestamp&limit=12&access_token=${encodeURIComponent(ig.token)}`;
      const r = await fetchImpl(url);
      const j = await r.json();
      if (r.ok && Array.isArray(j.data)) {
        published = j.data.map((m) => {
          const p = byMedia.get(String(m.id));
          return { at: Date.parse(m.timestamp) || 0, id: p ? p.id : `ig:${m.id}`, family: p ? familyOfPost(p) : m.media_type === "VIDEO" ? "verde" : "otro" };
        });
      }
    } catch { /* se usa lo guardado */ }
  }
  if (!published) {
    published = posts.filter((p) => p.status === "published" && p.type !== "story")
      .map((p) => ({ at: ms(p.publishedAt) || ms(p.publishAt), id: p.id, family: familyOfPost(p) }));
  }
  const queued = posts.filter((p) => ["approved", "processing"].includes(p.status) && p.type !== "story" && ms(p.publishAt) > now)
    .map((p) => ({ at: ms(p.publishAt), id: p.id, family: familyOfPost(p) }));
  return [...published, ...queued].sort((a, b) => a.at - b.at).slice(-15);
}

function permutations(arr) {
  if (arr.length <= 1) return [arr];
  const out = [];
  arr.forEach((x, i) => { for (const rest of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) out.push([x, ...rest]); });
  return out;
}

/** Cuáles de las piezas nuevas rompen la regla en esta línea de tiempo */
function brokenNew(timeline) {
  const fams = timeline.map((x) => x.family);
  const bad = new Set();
  timeline.forEach((x, i) => {
    if (!breaks(fams, i)) return;
    // La culpa es de la nueva involucrada: la de esta posición, o la anterior / la de 3 atrás si son nuevas
    if (x.isNew) bad.add(x.key);
    else for (const j of [i - 1, i - 3]) if (timeline[j] && timeline[j].isNew && timeline[j].family === x.family) bad.add(timeline[j].key);
  });
  return bad;
}

/**
 * Acomoda las piezas nuevas en sus horarios para que la grilla no repita.
 * existing: currentGrid(); pieces: [{ key, family, when }].
 * Prueba todos los órdenes de las nuevas sobre los mismos horarios y elige el que menos rompe
 * (a igualdad, el que menos cambia). Devuelve { when: Map key→horario, broken: Set de keys }.
 */
function arrange(existing, pieces) {
  const slots = pieces.map((p) => p.when).sort((a, b) => a - b);
  const keys = pieces.map((p) => p.key);
  const byKey = new Map(pieces.map((p) => [p.key, p]));
  const original = [...pieces].sort((a, b) => a.when - b.when).map((p) => p.key);
  const orders = pieces.length <= 6 ? permutations(keys) : [original];
  let best = null;
  for (const order of orders) {
    const placed = order.map((k, i) => ({ key: k, family: byKey.get(k).family, at: slots[i], isNew: true }));
    const timeline = [...existing.map((x) => ({ ...x, isNew: false })), ...placed].sort((a, b) => a.at - b.at);
    const broken = brokenNew(timeline);
    const moved = order.filter((k, i) => original[i] !== k).length;
    if (!best || broken.size < best.broken.size || (broken.size === best.broken.size && moved < best.moved)) best = { order, broken, moved };
    if (best.broken.size === 0 && best.moved === 0) break;
  }
  return { when: new Map(best.order.map((k, i) => [k, slots[i]])), broken: best.broken };
}

module.exports = { FAMILIAS, familyOfPost, breaks, currentGrid, arrange, brokenNew };
