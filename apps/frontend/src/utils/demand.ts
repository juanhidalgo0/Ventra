import { attrsLabel, cleanSize, compareSizes, parseAttrs } from './sizes';

/**
 * Lo que piden los clientes en la tienda online: qué modelos y en qué talle (según los pedidos), y qué
 * escriben en el buscador (también lo que no hay). El stock es el de ahora, no el del día del pedido.
 */
export type DemandFilter = 'all' | 'stock' | 'order';
export type DemandSize = { size: string; units: number; inStock: boolean };
export type DemandModel = { key: string; name: string; imageUrl?: string; units: number; sizes: DemandSize[] };
export type SearchTerm = { term: string; times: number; sizes: string[]; found: boolean };

type OrderLike = { status?: string; stage?: string; items?: { productId: string; name: string; title?: string; qty: number; packSize?: number }[] };

/** Más pedidos primero. `filter`: solo los talles que hoy tienen stock, o solo los que hoy hay que encargar. */
export function demandByModel(orders: OrderLike[], products: any[], filter: DemandFilter = 'all'): DemandModel[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const models = new Map<string, DemandModel & { map: Map<string, DemandSize> }>();
  for (const o of orders) {
    if (o.stage === 'CANCELLED' || o.status === 'CANCELLED') continue;
    for (const it of o.items || []) {
      const units = (Number(it.qty) || 0) * (Number(it.packSize) > 1 ? Number(it.packSize) : 1);
      if (units <= 0) continue;
      const p = byId.get(it.productId);
      const inStock = !!p && (!!p.unlimitedStock || Number(p.stock) > 0);
      if ((filter === 'stock' && !inStock) || (filter === 'order' && inStock)) continue;
      const key = p?.variantGroupId || it.productId;
      let m = models.get(key);
      if (!m) models.set(key, (m = { key, name: String(p?.baseName || p?.name || it.title || it.name || ''), imageUrl: p?.imageUrl || undefined, units: 0, sizes: [], map: new Map() }));
      m.units += units;
      const size = p ? attrsLabel(parseAttrs(p.variantAttrs)) : '';
      if (size) {
        const s = m.map.get(size);
        if (s) s.units += units; else m.map.set(size, { size, units, inStock });
      }
    }
  }
  return [...models.values()]
    .map(({ map, ...m }) => ({ ...m, sizes: [...map.values()].sort((a, b) => b.units - a.units || compareSizes(a.size, b.size)) }))
    .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, 'es'));
}

/** Los talles más pedidos, sumando todos los modelos */
export function demandBySize(models: DemandModel[]): { size: string; units: number }[] {
  const t = new Map<string, number>();
  for (const m of models) for (const s of m.sizes) t.set(s.size, (t.get(s.size) || 0) + s.units);
  return [...t].map(([size, units]) => ({ size, units })).sort((a, b) => b.units - a.units || compareSizes(a.size, b.size));
}

const FILLER = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'camiseta', 'camisetas', 'remera', 'remeras', 'talle', 'talles', 'con', 'para', 'y', 'una', 'un']);
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9/ ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "Camiseta de Boca talle 12" → { term: "boca", size: "12" }. Un número suelto no es talle: puede ser el año. */
export function readSearch(q: string): { term: string; size: string } {
  let text = plain(q), size = '';
  const m = /\btalles? ([a-z0-9]{1,4})\b/.exec(text) || /\b(xxs|xs|xxl|xxxl|[2-5]xl|xl)\b/.exec(text) || / (s|m|l)$/.exec(text);
  if (m) { size = cleanSize(m[1]); text = text.replace(m[0], ' '); }
  return { term: text.split(/\s+/).filter((w) => w && !FILLER.has(w)).join(' '), size };
}

/** Lo que escriben en el buscador, junto y ordenado. */
export function searchedTerms(searches: { q: string; found?: number }[]): SearchTerm[] {
  const map = new Map<string, SearchTerm & { last: number }>();
  searches.forEach((s, i) => {
    const { term, size } = readSearch(String(s.q || ''));
    if (term.length < 2) return;
    const key = term.split(' ').sort().join(' ');
    let t = map.get(key);
    if (!t) map.set(key, (t = { term, times: 0, sizes: [], found: Number(s.found) > 0, last: i }));
    t.times++;
    if (size && !t.sizes.includes(size)) t.sizes.push(size);
  });
  return [...map.values()].sort((a, b) => b.times - a.times || a.last - b.last).map(({ last: _, ...t }) => ({ ...t, sizes: t.sizes.sort(compareSizes) }));
}

