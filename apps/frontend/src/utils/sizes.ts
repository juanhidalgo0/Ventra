/**
 * Talles de un modelo (camisetas, zapatillas): listas rápidas, orden y cómo se guardan.
 * Cada talle es un producto propio con su stock, unido a los demás por variantGroupId (ver saveVariantMatrix).
 */
export const SIZE_AXIS = 'talle';

export const SIZE_LISTS: { id: string; label: string; sizes: string[] }[] = [
  { id: 'ninos', label: 'Niños', sizes: ['4', '6', '8', '10', '12', '14', '16'] },
  { id: 'adultos', label: 'Adultos', sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'] },
  { id: 'calzado', label: 'Calzado', sizes: ['34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45'] },
];

const LETTERS = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL'];

export const cleanSize = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 12);

/** Números de menor a mayor, después S, M, L… y al final lo demás */
export function compareSizes(a: string, b: string) {
  const rank = (s: string): [number, number] => {
    const n = Number(s.replace(',', '.'));
    if (s && Number.isFinite(n)) return [0, n];
    const l = LETTERS.indexOf(s.toUpperCase());
    return l >= 0 ? [1, l] : [2, 0];
  };
  const x = rank(a), y = rank(b);
  return x[0] - y[0] || x[1] - y[1] || a.localeCompare(b, 'es', { numeric: true });
}

export function parseAttrs(raw: any): Record<string, string> {
  if (!raw) return {};
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}

export const attrsLabel = (attrs: Record<string, string>) => Object.values(attrs).filter(Boolean).join(' · ');

/** Los hermanos de un producto (él incluido) según la lista de la caja, en orden de talle */
export function modelOf(products: any[], groupId?: string | null) {
  if (!groupId) return [];
  return products
    .filter((p) => p.variantGroupId === groupId)
    .map((p) => ({ ...p, attrs: parseAttrs(p.variantAttrs) }))
    .sort((a, b) => {
      const ka = Object.keys(a.attrs), other = (x: any) => ka.filter((k) => k !== SIZE_AXIS).map((k) => x.attrs[k] || '').join(' ');
      return other(a).localeCompare(other(b), 'es') || compareSizes(a.attrs[SIZE_AXIS] || attrsLabel(a.attrs), b.attrs[SIZE_AXIS] || attrsLabel(b.attrs));
    });
}

/** Datos para agregarle un talle a un modelo que ya existe: copia del hermano, sin tocar a los demás */
export function newSizeBody(sibling: any, size: string, stock: number) {
  const attrs: Record<string, string> = { ...parseAttrs(sibling.variantAttrs), [SIZE_AXIS]: size };
  const base = String(sibling.baseName || '').trim();
  const body: any = {
    name: `${base} ${Object.values(attrs).filter(Boolean).join(' ')}`.trim(),
    baseName: base,
    variantGroupId: sibling.variantGroupId,
    variantAttrs: JSON.stringify(attrs),
    stock,
  };
  for (const k of ['salePrice', 'costPrice', 'description', 'imageUrl', 'categoryId', 'brandId', 'supplierId', 'taxRate', 'minStock', 'unit', 'showOnline', 'salesChannel', 'wholesalePrice', 'wholesaleMinQty', 'tradePrice', 'margin']) {
    if (sibling[k] !== undefined && sibling[k] !== null) body[k] = sibling[k];
  }
  return body;
}
