/**
 * Descuentos propios de un cliente ("10% en Lavandinas", "5% en Ayudín", "15% en un producto").
 * Viven en clients.discounts (JSON). Misma cuenta que apps/frontend/src/services/clientDiscounts.ts:
 * mantener iguales. Vale el % más alto que le toque al producto; los combos no lo llevan.
 */
export type ClientDiscountKind = 'CATEGORY' | 'BRAND' | 'PRODUCT';
export interface ClientDiscount { id: string; kind: ClientDiscountKind; ref: string; label: string; pct: number }

const KINDS = new Set<string>(['CATEGORY', 'BRAND', 'PRODUCT']);
const MAX_RULES = 200;

export function parseClientDiscounts(raw: unknown): ClientDiscount[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((d: any) => ({
      id: String(d?.id || '').slice(0, 40),
      kind: String(d?.kind || '') as ClientDiscountKind,
      ref: String(d?.ref || '').slice(0, 80),
      label: String(d?.label || '').slice(0, 80),
      pct: Math.round(Number(d?.pct) * 100) / 100,
    }))
    .filter((d) => d.id && KINDS.has(d.kind) && d.ref && d.pct > 0 && d.pct < 100)
    .slice(0, MAX_RULES);
}

/** Lo que se guarda: JSON limpio, o null si no quedó ninguno */
export function normalizeDiscounts(raw: unknown): string | null {
  const list = parseClientDiscounts(raw);
  return list.length ? JSON.stringify(list) : null;
}

export function clientPctFor(
  product: { id?: any; categoryId?: any; brandId?: any } | null | undefined,
  rules: ClientDiscount[],
  parentOf?: Map<string, string | null>,
): number {
  if (!product || !rules.length) return 0;
  const pid = String(product.id ?? '');
  const cats: string[] = [];
  let cur = product.categoryId ? String(product.categoryId) : '';
  for (let i = 0; cur && i < 6 && !cats.includes(cur); i++) { cats.push(cur); cur = String(parentOf?.get(cur) || ''); }
  const brand = product.brandId ? String(product.brandId) : '';
  let best = 0;
  for (const r of rules) {
    const hit = (r.kind === 'PRODUCT' && r.ref === pid) || (r.kind === 'BRAND' && !!brand && r.ref === brand) || (r.kind === 'CATEGORY' && cats.includes(r.ref));
    if (hit && r.pct > best) best = r.pct;
  }
  return best;
}

export const withClientPct = (price: number, pct: number, decimals = 2) => {
  if (!(pct > 0)) return price;
  const f = 10 ** decimals;
  return Math.round(Number(price) * (1 - pct / 100) * f) / f;
};
