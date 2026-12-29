// "El cuarto perfecto" de las heladerías (cfg.skin 'heladeria'): la combinación de gustos más pedida del último mes en el pote
// de cfg.heladeria.combo.productId (el ¼ kg). La recalcula ventraOrderPush cuando entra un pedido, como mucho cada 6 horas, y la deja
// en cfg.topCombo {ids, names, orders, total, kind, atMs}; la tienda la muestra con "El más pedido".
// Cuenta los pedidos online que quedan guardados (no los que se escriben a mano por WhatsApp ni las ventas del mostrador).
const DAYS = 30, EVERY_MS = 6 * 3600e3, MIN_ORDERS = 5, MIN_REPEATS = 3;

/** pedidos → combinación. Cada pedido suma una vez por combinación: uno solo no puede torcer el resultado pidiendo 50.
 *  Si ninguna combinación exacta se repitió 3 veces (hay miles posibles), arma una con los gustos más elegidos. */
function pickCombo(orders, { productId, size, names }) {
  const combos = new Map(), flavors = new Map(); let total = 0;
  for (const o of orders) {
    if (!o || o.status === "CANCELLED") continue;
    const seen = new Set();
    for (const it of Array.isArray(o.items) ? o.items : []) {
      if (!it || it.productId !== productId) continue;
      const ids = [...new Set((Array.isArray(it.extras) ? it.extras : []).map((e) => String((e && e.id) || "").split(":")[1]).filter((id) => names.has(id)))].sort();
      if (ids.length && ids.length <= size) seen.add(ids.join(","));
    }
    if (!seen.size) continue;
    total++;
    for (const k of seen) if (k.split(",").length === size) combos.set(k, (combos.get(k) || 0) + 1);
    for (const id of new Set([...seen].join(",").split(","))) flavors.set(id, (flavors.get(id) || 0) + 1);
  }
  if (total < MIN_ORDERS) return null;
  const top = (m) => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const best = top(combos)[0];
  const exact = !!best && best[1] >= MIN_REPEATS;
  const ids = exact ? best[0].split(",") : top(flavors).slice(0, size).map((x) => x[0]);
  if (ids.length < Math.min(2, size)) return null;
  return { ids, names: ids.map((id) => names.get(id)), orders: exact ? best[1] : 0, total, kind: exact ? "combo" : "gustos" };
}

/** Devuelve la combinación guardada, o null si no tocaba calcularla */
async function refresh(storeRef, cfg, nowMs = Date.now()) {
  const combo = cfg.skin === "heladeria" && cfg.heladeria && cfg.heladeria.combo;
  if (!combo || !combo.productId) return null;
  if (cfg.topCombo && nowMs - (Number(cfg.topCombo.atMs) || 0) < EVERY_MS) return null;
  const group = (cfg.extraGroups || []).find((g) => g && g.active !== false && g.maxBy && g.maxBy[combo.productId]);
  if (!group) return null;
  const names = new Map((group.options || []).map((o) => [o.id, o.name]));
  const snap = await storeRef.collection("orders").where("createdAt", ">=", new Date(nowMs - DAYS * 864e5)).select("items", "status").get();
  const res = pickCombo(snap.docs.map((d) => d.data()), { productId: combo.productId, size: Number(group.maxBy[combo.productId]) || 1, names });
  const topCombo = { ...(res || { ids: [], names: [], orders: 0, total: 0, kind: "pocos" }), atMs: nowMs };
  await storeRef.update({ topCombo });
  return topCombo;
}
module.exports = { pickCombo, refresh, MIN_ORDERS, MIN_REPEATS };
