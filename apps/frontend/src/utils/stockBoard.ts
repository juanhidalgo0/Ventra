import { attrsLabel, modelOf } from './sizes';

/** "Qué tengo en stock": cada modelo con sus talles. Los de stock infinito (cargas, servicios) y los packs no van. */
export type BoardFilter = 'all' | 'have' | 'order';
export type BoardSize = { id: string; label: string; stock: number };
export type BoardModel = { key: string; name: string; imageUrl?: string; search: string; units: number; sizes: BoardSize[] };

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const counts = (p: any) => typeof p.stock === 'number' && p.stock < 99999 && !p.unlimitedStock && !p.isKit;

export function boardModels(products: any[]): BoardModel[] {
  const groups = new Map<string, any[]>();
  for (const p of products) {
    if (!counts(p)) continue;
    const key = p.variantGroupId || p.id, g = groups.get(key);
    if (g) g.push(p); else groups.set(key, [p]);
  }
  return [...groups].map(([key, list]) => {
    const rows = list[0].variantGroupId ? modelOf(list, key) : list;
    const name = String(list[0].baseName || list[0].name || '');
    return {
      key, name,
      imageUrl: list.find((p) => p.imageUrl)?.imageUrl || undefined,
      search: plain(`${name} ${list[0].description || ''} ${list[0].category?.name || ''}`),
      units: rows.reduce((a, p) => a + Math.max(0, p.stock), 0),
      sizes: rows.map((p) => ({ id: p.id, label: p.attrs ? attrsLabel(p.attrs) : '', stock: p.stock })),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
}

/** "Tengo": al menos un talle con stock. "No tengo": ninguno. */
export function filterBoard(models: BoardModel[], filter: BoardFilter, text: string): BoardModel[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return models.filter((m) => (filter === 'all' || (filter === 'have') === m.units > 0) && words.every((w) => m.search.includes(w)));
}
