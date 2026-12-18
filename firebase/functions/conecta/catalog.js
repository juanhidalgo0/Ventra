// ═══════════════════════════════════════════════════
// Conecta · búsqueda en TODOS los productos del comercio, para que la IA sepa cualquier precio.
//
// La lista del perfil (profile.js) trae solo los primeros 80: un kiosco tiene miles. La IA tiene la herramienta
// buscar_productos y la usa cuando le preguntan si hay algo o cuánto sale. Busca en:
//   - la tienda online (ventra_stores/{storeId}/catalog/p{i}.items), si el comercio la tiene publicada;
//   - si no, en los productos de la caja (Neon, sync_rows de la tabla products).
// La lista se guarda en memoria 10 min por comercio (cada búsqueda no vuelve a leer todo).
// ═══════════════════════════════════════════════════
const TTL = 10 * 60e3;
const MAX_RESULTS = 10;
const cache = new Map();

const run = (sql, text, params) => (typeof sql.query === "function" ? sql.query(text, params) : sql(text, params));
const yes = (v) => v === true || v === "true" || v === "1" || v === 1 || v == null;

/** minúsculas, sin acentos ni signos. Pura. */
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9.,]+/g, " ").replace(/(\d)[.,](\d)/g, "$1.$2").replace(/[,]/g, " ").trim();
/** Una palabra en singular, para que "alfajores" encuentre "alfajor". Pura. */
const stem = (w) => (w.length > 4 && w.endsWith("es") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
const words = (s) => norm(s).split(" ").filter((w) => w.length >= 2 || /\d/.test(w)).map(stem);
const STOP = new Set(["de", "del", "la", "el", "los", "la", "un", "una", "con", "sin", "para", "por", "tene", "tenes", "hay", "precio", "cuanto", "sale", "vale", "que", "y", "o", "en", "x"]);

/** Busca en la lista. Devuelve los que mejor coinciden, primero los más parecidos. Pura. */
function search(list, query, limit = MAX_RESULTS) {
  const q = [...new Set(words(query).filter((w) => !STOP.has(w)))];
  if (!q.length) return [];
  const need = q.length <= 2 ? q.length : q.length - 1;
  const scored = [];
  for (const it of list) {
    const nw = it._w || (it._w = words(`${it.name} ${it.category || ""}`));
    let hits = 0;
    for (const w of q) if (nw.some((x) => x === w || x.startsWith(w) || (w.length >= 5 && w.startsWith(x) && x.length >= 4))) hits++;
    if (hits >= need) scored.push({ it, hits });
  }
  scored.sort((a, b) => b.hits - a.hits || a.it.name.length - b.it.name.length);
  return scored.slice(0, limit).map(({ it }) => ({ name: it.name, price: it.price, ...(it.category ? { category: it.category } : {}) }));
}

/** Productos de la caja (todos los activos con precio). */
async function cajaItems(sql, uid) {
  const rows = await run(sql, `SELECT data->>'name' AS name, data->>'sale_price' AS price, data->>'is_active' AS active
    FROM sync_rows WHERE tenant_id = $1 AND tbl = 'products' AND NOT deleted`, [uid]);
  return rows.filter((r) => yes(r.active) && Number(r.price) > 0 && String(r.name || "").trim()).map((r) => ({ name: String(r.name).trim(), price: Math.round(Number(r.price)) }));
}

/** Productos de la tienda online (con stock y precio). */
async function storeItems(db, storeId) {
  const ref = db.collection("ventra_stores").doc(storeId);
  const st = (await ref.get()).data() || {};
  const out = [];
  for (let i = 0; i < Math.min(Number(st.catalogParts) || 0, 10); i++) {
    const p = await ref.collection("catalog").doc(`p${i}`).get().catch(() => null);
    for (const x of ((p && p.exists && p.data().items) || [])) {
      if (x && x.name && Number(x.price) > 0 && x.inStock !== false) out.push({ name: String(x.name).trim(), price: Math.round(Number(x.price)), category: x.category || null });
    }
  }
  return out;
}

/** Toda la lista del comercio (de la memoria si es reciente). deps: { sql } (cliente de Neon) o { getSql } (lo crea si hace falta). */
async function itemsOf(db, storeId, cfg, deps = {}, now = Date.now()) {
  const hit = cache.get(storeId);
  if (hit && now - hit.at < TTL) return hit.items;
  const modes = (cfg.profile && cfg.profile.modes) || {};
  let items = [];
  if (modes.tienda) items = await storeItems(db, storeId).catch(() => []);
  const sql = deps.sql || (deps.getSql ? deps.getSql() : null);
  if (!items.length && sql && cfg.ownerUid) items = await cajaItems(sql, cfg.ownerUid).catch(() => []);
  cache.set(storeId, { at: now, items });
  return items;
}

/** La función que usa la IA: buscar(texto) → [{ name, price }]. */
function searcher(db, storeId, cfg, deps = {}) {
  return async (query) => search(await itemsOf(db, storeId, cfg, deps), query);
}

const clearCache = () => cache.clear();

module.exports = { norm, words, search, cajaItems, storeItems, itemsOf, searcher, clearCache, TTL };
