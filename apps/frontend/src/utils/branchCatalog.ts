import type { CatalogRow } from '../services/branches';

/** Cuentas de la pantalla Sucursales (pruebas: npm run test:sucursales). */

export type BranchFilter = 'all' | 'price' | 'missing' | 'move';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const active = (p?: CatalogRow['by'][string]) => (p && (p[5] & 1) === 1 ? p : undefined);

/** ¿Se vende a distinto precio en las sucursales que lo tienen activo? */
export function priceDiffers(r: CatalogRow, uids: string[]) {
  const prices = uids.map((u) => active(r.by[u])).filter(Boolean).map((p) => p![1]);
  return prices.length > 1 && Math.max(...prices) - Math.min(...prices) >= 0.01;
}

/** Falta en alguna sucursal (no está o está dado de baja). */
export const missingSomewhere = (r: CatalogRow, uids: string[]) => uids.some((u) => !active(r.by[u]));

/**
 * Conviene pasar: en una se terminó o está en el mínimo, y a otra le sobra. Devuelve de dónde a dónde y
 * cuánto: lo que a la que falta le lleva al doble del mínimo, sin dejar a la otra en su mínimo.
 */
export function suggestMove(r: CatalogRow, uids: string[], noStock: string[] = []): { from: string; to: string; qty: number } | null {
  const list = uids.filter((u) => !noStock.includes(u)).map((u) => ({ u, p: active(r.by[u]) })).filter((x) => x.p && (x.p[5] & 6) === 0) as { u: string; p: CatalogRow['by'][string] }[];
  if (list.length < 2) return null;
  const spare = (p: CatalogRow['by'][string]) => p[3] - Math.max(p[4], 1);
  const from = [...list].sort((a, b) => spare(b.p) - spare(a.p))[0];
  const to = list.filter((x) => x.u !== from.u && x.p[3] <= x.p[4]).sort((a, b) => a.p[3] - b.p[3])[0];
  if (!to) return null;
  const need = Math.max(to.p[4] * 2, 1) - Math.max(to.p[3], 0);
  const raw = Math.min(need, spare(from.p));
  const qty = r.u === 'UNIT' || r.u === 'PACK' ? Math.floor(raw) : Math.floor(raw * 1000) / 1000;
  return qty > 0 ? { from: from.u, to: to.u, qty } : null;
}

/** Los renglones que van con la búsqueda y el filtro. Cada palabra tiene que estar en el nombre o en el código. */
export function filterCatalog(rows: CatalogRow[], q: string, filter: BranchFilter, uids: string[], noStock: string[] = []) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (filter === 'price' && !priceDiffers(r, uids)) return false;
    if (filter === 'missing' && !missingSomewhere(r, uids)) return false;
    if (filter === 'move' && !suggestMove(r, uids, noStock)) return false;
    if (!words.length) return true;
    const text = norm(r.n);
    return words.every((w) => text.includes(w) || (r.c || '').includes(w));
  });
}

/** Los cambios para que las demás queden con el precio de `source` (solo donde el producto está activo). */
export function matchPrices(rows: CatalogRow[], source: string, uids: string[]) {
  const out: { uid: string; id: string; from: number; to: number }[] = [];
  for (const r of rows) {
    const s = active(r.by[source]);
    if (!s || !(s[1] > 0)) continue;
    for (const u of uids) {
      const p = u !== source && active(r.by[u]);
      if (p && Math.abs(p[1] - s[1]) >= 0.01) out.push({ uid: u, id: p[0], from: p[1], to: s[1] });
    }
  }
  return out;
}
