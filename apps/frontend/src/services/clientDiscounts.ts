/**
 * Descuentos propios de un cliente: "10% en Lavandinas" (categoría), "5% en Ayudín" (marca) o
 * "15% en un producto". Se guardan en la ficha del cliente (clients.discounts, JSON) y se aplican
 * solos sobre el precio de su lista (minorista o mayorista) en la caja, Preventa, los pedidos de la
 * tienda y la tienda con su link. Si un producto entra en varios, vale el más alto.
 *
 * Misma cuenta en apps/backend/src/modules/clients/client-discounts.ts (servidor): mantener iguales.
 * Los combos no llevan el descuento: ya tienen su precio.
 */
export type ClientDiscountKind = 'CATEGORY' | 'BRAND' | 'PRODUCT';

export interface ClientDiscount {
  id: string;
  kind: ClientDiscountKind;
  /** id de la categoría, la marca o el producto */
  ref: string;
  /** Nombre para mostrar (la categoría, la marca o el producto al momento de cargarlo) */
  label: string;
  pct: number;
}

const KINDS = new Set<ClientDiscountKind>(['CATEGORY', 'BRAND', 'PRODUCT']);

export function parseClientDiscounts(raw: unknown): ClientDiscount[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((d: any) => ({
      id: String(d?.id || ''),
      kind: String(d?.kind || '') as ClientDiscountKind,
      ref: String(d?.ref || ''),
      label: String(d?.label || '').slice(0, 80),
      pct: Math.round(Number(d?.pct) * 100) / 100,
    }))
    .filter((d) => d.id && KINDS.has(d.kind) && d.ref && d.pct > 0 && d.pct < 100);
}

/** categoryId → su categoría madre (para que un descuento en "Limpieza" alcance a sus subcategorías) */
export type ParentOf = Map<string, string | null | undefined> | ((categoryId: string) => string | null | undefined);

/** Las categorías que cargó la caja (setCategories): de ahí sale la madre de cada subcategoría */
let knownParents = new Map<string, string | null>();
export function rememberCategoryParents(categories: any[] | null | undefined) {
  const m = new Map<string, string | null>();
  for (const c of Array.isArray(categories) ? categories : []) {
    if (c?.id) m.set(String(c.id), c.parentCategoryId ? String(c.parentCategoryId) : null);
    for (const s of Array.isArray(c?.subcategories) ? c.subcategories : []) if (s?.id) m.set(String(s.id), String(c.id));
  }
  if (m.size) knownParents = m;
}

function categoryChain(categoryId: string | null | undefined, parentOf: ParentOf = knownParents): string[] {
  const out: string[] = [];
  let cur = categoryId ? String(categoryId) : '';
  for (let i = 0; cur && i < 6 && !out.includes(cur); i++) {
    out.push(cur);
    const next = !parentOf ? null : typeof parentOf === 'function' ? parentOf(cur) : parentOf.get(cur);
    cur = next ? String(next) : '';
  }
  return out;
}

/** El % del cliente para ese producto (0 si no tiene). Vale el más alto de los que le tocan. */
export function clientPctFor(
  product: { id?: any; productId?: any; categoryId?: any; brandId?: any } | null | undefined,
  client: { discounts?: unknown } | null | undefined,
  parentOf?: ParentOf,
): number {
  if (!product || !client) return 0;
  const rules = parseClientDiscounts(client.discounts);
  if (!rules.length) return 0;
  const pid = String(product.productId ?? product.id ?? '');
  const cats = categoryChain(product.categoryId, parentOf);
  const brand = product.brandId ? String(product.brandId) : '';
  let best = 0;
  for (const r of rules) {
    const hit = (r.kind === 'PRODUCT' && r.ref === pid) || (r.kind === 'BRAND' && brand && r.ref === brand) || (r.kind === 'CATEGORY' && cats.includes(r.ref));
    if (hit && r.pct > best) best = r.pct;
  }
  return best;
}

/** El precio con el % del cliente, redondeado a centavos (o a más decimales para la unidad de un bulto) */
export function withClientPct(price: number, pct: number, decimals = 2): number {
  if (!(pct > 0)) return price;
  const f = 10 ** decimals;
  return Math.round(Number(price) * (1 - pct / 100) * f) / f;
}

/** Texto corto para la ficha y la lista: "10% en Lavandinas" */
export function describeClientDiscount(d: ClientDiscount): string {
  const what = d.kind === 'CATEGORY' ? 'categoría' : d.kind === 'BRAND' ? 'marca' : 'producto';
  return `${d.pct}% en ${d.label || what} (${what})`;
}
