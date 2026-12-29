/**
 * Categorías de gastos del comercio: las de Ventra más las que agrega el dueño, que también puede
 * cambiarles el nombre, decir si son un gasto fijo o sacarlas de la lista.
 *
 * El gasto guarda la categoría como texto ("[Fletes] NAFTA | METODO: CASH"). Por eso, al cambiar un
 * nombre se guardan los anteriores en `was`: los gastos viejos aparecen con el nombre nuevo sin
 * reescribirlos. Las sacadas quedan con `off`, para que los gastos viejos sigan siendo fijos o variables.
 */
export interface ExpenseCategory {
  name: string;
  fixed: boolean;
  /** Nombres anteriores */
  was?: string[];
  /** Sacada de la lista: no se ofrece más, los gastos que ya la tienen la conservan */
  off?: boolean;
}

export const WAGES = 'Sueldos / Adelantos';
export const OTHER = 'Otro';
/** Las usa Ventra por su nombre (pago de sueldos, comisiones, gasto sin categoría): no se tocan */
export const LOCKED = [WAGES, OTHER];
export const MAX_CATEGORIES = 40;

export const DEFAULT_CATEGORIES: ExpenseCategory[] = [
  { name: 'Mercadería / Insumos', fixed: false },
  { name: 'Servicios (Luz, Agua, etc)', fixed: true },
  { name: WAGES, fixed: true },
  { name: 'Impuestos', fixed: true },
  { name: 'Mantenimiento', fixed: false },
  { name: OTHER, fixed: false },
];

/** Sin corchetes ni barras: separan la categoría del motivo y del medio de pago */
export const cleanCategoryName = (v: unknown) => String(v ?? '').replace(/[[\]|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
const key = (v: string) => v.trim().toLocaleLowerCase('es');
const same = (a: string, b: string) => key(a) === key(b);

/** Lee lo guardado. Si falta o está roto, las de Ventra; "Otro" y "Sueldos" están siempre. */
export function parseCategories(raw: string | null | undefined): ExpenseCategory[] {
  let list: unknown = null;
  try { list = JSON.parse(raw || 'null'); } catch { /* roto: las de Ventra */ }
  if (!Array.isArray(list)) return DEFAULT_CATEGORIES;
  const out: ExpenseCategory[] = [];
  for (const c of list as any[]) {
    const name = cleanCategoryName(c?.name);
    if (!name || out.some((x) => same(x.name, name))) continue;
    const locked = LOCKED.includes(name);
    out.push({
      name,
      fixed: locked ? name === WAGES : !!c.fixed,
      ...(Array.isArray(c.was) && c.was.length ? { was: c.was.map(cleanCategoryName).filter(Boolean) } : {}),
      ...(c.off && !locked ? { off: true } : {}),
    });
  }
  for (const name of LOCKED) if (!out.some((x) => x.name === name)) out.push({ name, fixed: name === WAGES });
  return out;
}

/** La categoría de un gasto con su nombre de hoy (primero el nombre exacto, después los anteriores) */
export function findCategory(list: ExpenseCategory[], name: string): ExpenseCategory | undefined {
  return list.find((c) => same(c.name, name)) || list.find((c) => c.was?.some((w) => same(w, name)));
}
export const currentName = (list: ExpenseCategory[], name: string) => findCategory(list, name)?.name ?? name;
export const isFixedCategory = (list: ExpenseCategory[], name: string) => findCategory(list, name)?.fixed ?? false;
export const activeNames = (list: ExpenseCategory[]) => list.filter((c) => !c.off).map((c) => c.name);

type Result = { list: ExpenseCategory[]; error?: string };

/** Agrega una. Si estaba sacada de la lista, vuelve. "Otro" queda siempre al final. */
export function addCategory(list: ExpenseCategory[], rawName: string, fixed: boolean): Result {
  const name = cleanCategoryName(rawName);
  if (!name) return { list, error: 'Escribí el nombre de la categoría' };
  const dup = list.find((c) => same(c.name, name));
  if (dup && !dup.off) return { list, error: `Ya tenés la categoría "${dup.name}"` };
  if (activeNames(list).length >= MAX_CATEGORIES) return { list, error: `Podés tener hasta ${MAX_CATEGORIES} categorías` };
  const rest = list.filter((c) => c !== dup);
  const fresh: ExpenseCategory = { name, fixed, ...(dup?.was ? { was: dup.was } : {}) };
  const other = rest.findIndex((c) => c.name === OTHER);
  return { list: other < 0 ? [...rest, fresh] : [...rest.slice(0, other), fresh, ...rest.slice(other)] };
}

export function editCategory(list: ExpenseCategory[], oldName: string, rawName: string, fixed: boolean): Result {
  if (LOCKED.includes(oldName)) return { list, error: 'Esa categoría la usa Ventra y no se puede cambiar' };
  const cat = list.find((c) => c.name === oldName);
  const name = cleanCategoryName(rawName);
  if (!cat) return { list, error: 'Esa categoría ya no está' };
  if (!name) return { list, error: 'Escribí el nombre de la categoría' };
  const dup = list.find((c) => c !== cat && same(c.name, name));
  if (dup && !dup.off) return { list, error: `Ya tenés la categoría "${dup.name}"` };
  const was = [...new Set([...(cat.was || []), ...(dup?.was || []), ...(cat.name !== name ? [cat.name] : [])])].filter((w) => w !== name);
  return { list: list.filter((c) => c !== dup).map((c) => (c === cat ? { name, fixed, ...(was.length ? { was } : {}) } : c)) };
}

export function removeCategory(list: ExpenseCategory[], name: string): ExpenseCategory[] {
  return LOCKED.includes(name) ? list : list.map((c) => (c.name === name ? { ...c, off: true } : c));
}
