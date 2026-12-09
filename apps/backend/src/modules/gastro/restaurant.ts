/**
 * Lo que hace al salón "de restaurante grande": platos agotados, reservas de mesa y el informe de
 * cuánto deja cada plato y cada mozo. Funciones sueltas sobre la base, las usa GastroService.
 */

export const COURSES: Record<number, string> = { 1: 'Entrada', 2: 'Principal', 3: 'Postre' };
export const courseOf = (v: any) => { const n = Math.round(Number(v) || 0); return n >= 1 && n <= 3 ? n : 0; };

// ── Agotados ──

/** Platos agotados: { productId: { at, by } }. Los ve el mozo, la caja y la tienda del QR. */
export type SoldOut = Record<string, { at: string; by: string | null }>;
const SOLD_OUT_ID = 'gastro-soldout';

export async function readSoldOut(db: any): Promise<SoldOut> {
  const row = await db.storeSetting.findUnique({ where: { id: SOLD_OUT_ID } });
  try { const v = row ? JSON.parse(row.value) : {}; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

export async function writeSoldOut(db: any, list: SoldOut) {
  const value = JSON.stringify(list);
  await db.storeSetting.upsert({ where: { id: SOLD_OUT_ID }, create: { id: SOLD_OUT_ID, value }, update: { value } });
}

// ── Reservas ──

/** Día argentino (UTC-3) de una fecha, como AAAA-MM-DD */
export function arDay(d = new Date()) {
  const ar = new Date(d.getTime() - 3 * 3600_000);
  return ar.toISOString().slice(0, 10);
}
/** Minutos desde las 00:00 en Argentina */
export function arMinutes(d = new Date()) {
  const ar = new Date(d.getTime() - 3 * 3600_000);
  return ar.getUTCHours() * 60 + ar.getUTCMinutes();
}
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const RES_STATUS = ['BOOKED', 'SEATED', 'CANCELLED', 'NOSHOW'];

// ── Informe ──

export interface DishRow {
  productId: string; name: string; category: string | null; qty: number; revenue: number;
  unitCost: number | null; cost: number | null; profit: number | null; marginPct: number | null;
  kind: 'ESTRELLA' | 'CABALLITO' | 'JOYA' | 'REVISAR' | 'SIN_COSTO';
}

/**
 * Ingeniería de menú (Kasavana y Smith): un plato "vende mucho" si supera el 70 % del promedio de
 * unidades, y "deja mucho" si su ganancia por unidad supera el promedio ponderado. Se compara cada
 * plato con los de su misma sección de la carta (una copa de vino no compite con un lomo); las
 * secciones de menos de 3 platos se comparan con toda la carta.
 */
export function classify(rows: Omit<DishRow, 'kind'>[]): DishRow[] {
  const groups = new Map<string, Omit<DishRow, 'kind'>[]>();
  for (const r of rows) groups.set(r.category || '', [...(groups.get(r.category || '') || []), r]);
  const small = [...groups.values()].filter((g) => g.length < 3).flat();
  const out = new Map<string, DishRow>();
  for (const g of [...[...groups.values()].filter((g) => g.length >= 3), ...(small.length ? [small] : [])]) {
    for (const d of classifyGroup(small.includes(g[0]) ? rows : g).filter((d) => g.some((x) => x.productId === d.productId))) out.set(d.productId, d);
  }
  return rows.map((r) => out.get(r.productId)!);
}

function classifyGroup(rows: Omit<DishRow, 'kind'>[]): DishRow[] {
  const known = rows.filter((r) => r.unitCost !== null && r.qty > 0);
  const avgQty = rows.length ? rows.reduce((t, r) => t + r.qty, 0) / rows.length : 0;
  const units = known.reduce((t, r) => t + r.qty, 0);
  const avgProfit = units ? known.reduce((t, r) => t + (r.profit || 0), 0) / units : 0;
  return rows.map((r) => {
    if (r.unitCost === null || !(r.qty > 0)) return { ...r, kind: 'SIN_COSTO' as const };
    const popular = r.qty >= avgQty * 0.7;
    const rich = (r.profit || 0) / r.qty >= avgProfit;
    return { ...r, kind: popular ? (rich ? 'ESTRELLA' : 'CABALLITO') : rich ? 'JOYA' : 'REVISAR' };
  });
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Costo de una unidad: la receta (sus ingredientes al costo de hoy) o el costo cargado. null = no se sabe */
export function unitCostOf(p: any): number | null {
  if (!p) return null;
  if (Array.isArray(p.kitItems) && p.kitItems.length) {
    let sum = 0;
    for (const k of p.kitItems) {
      const c = Number(k.childProduct?.costPrice) || 0;
      if (!(c > 0)) return null;
      sum += c * (Number(k.quantity) || 0);
    }
    return r2(sum);
  }
  const c = Number(p.costPrice) || 0;
  return c > 0 ? r2(c) : null;
}

export async function buildReport(db: any, fromDay: string, toDay: string) {
  // Días argentinos: de las 03:00 UTC del primero a las 03:00 UTC del siguiente al último
  const from = new Date(`${fromDay}T03:00:00.000Z`);
  const to = new Date(new Date(`${toDay}T03:00:00.000Z`).getTime() + 24 * 3600_000);

  // Platos: lo cobrado en la caja (mesas, mostrador, para llevar), sin ventas anuladas
  const items: any[] = await db.saleItem.findMany({
    where: { sale: { status: 'COMPLETED', createdAt: { gte: from, lt: to } } },
    select: { productId: true, productName: true, quantity: true, total: true },
  });
  const byProduct = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const i of items) {
    const cur = byProduct.get(i.productId) || { name: i.productName, qty: 0, revenue: 0 };
    cur.qty += Number(i.quantity) || 0;
    cur.revenue += Number(i.total) || 0;
    byProduct.set(i.productId, cur);
  }
  const products: any[] = byProduct.size ? await db.product.findMany({
    where: { id: { in: [...byProduct.keys()] } },
    select: { id: true, name: true, costPrice: true, category: { select: { name: true } }, kitItems: { select: { quantity: true, childProduct: { select: { costPrice: true } } } } },
  }) : [];
  const pmap = new Map(products.map((p) => [p.id, p]));
  const SKIP = new Set(['VENTA_RAPIDA', 'SERVICIO', 'PAGO_CTA_CTE', 'VIRTUAL_LOAD_1', 'VIRTUAL_LOAD_2']);
  const rows = [...byProduct.entries()].filter(([id]) => !SKIP.has(id) && pmap.has(id)).map(([id, v]) => {
    const p = pmap.get(id);
    const unitCost = unitCostOf(p);
    const cost = unitCost === null ? null : r2(unitCost * v.qty);
    const profit = cost === null ? null : r2(v.revenue - cost);
    return {
      productId: id, name: p?.name || v.name, category: p?.category?.name || null, qty: Math.round(v.qty * 1000) / 1000, revenue: r2(v.revenue),
      unitCost, cost, profit, marginPct: profit === null || !(v.revenue > 0) ? null : Math.round((profit / v.revenue) * 1000) / 10,
    };
  });
  const dishes = classify(rows).sort((a, b) => b.revenue - a.revenue);

  // Mozos: lo que cargó cada uno en las mesas y las mesas que abrió
  const orders: any[] = await db.diningOrder.findMany({ where: { createdAt: { gte: from, lt: to }, status: { in: ['OPEN', 'CLOSED'] } }, select: { id: true, userName: true, type: true, guests: true } });
  const dItems: any[] = orders.length ? await db.diningItem.findMany({ where: { orderId: { in: orders.map((o) => o.id) } }, select: { orderId: true, userName: true, quantity: true, unitPrice: true, voidedAt: true } }) : [];
  const waiters = new Map<string, { name: string; tables: number; guests: number; sold: number; voided: number; voids: number }>();
  const w = (name: string | null) => {
    const k = name || 'Sin nombre';
    if (!waiters.has(k)) waiters.set(k, { name: k, tables: 0, guests: 0, sold: 0, voided: 0, voids: 0 });
    return waiters.get(k)!;
  };
  for (const o of orders) { const x = w(o.userName); x.tables++; x.guests += Number(o.guests) || 0; }
  for (const i of dItems) {
    const x = w(i.userName);
    const amount = (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0);
    if (i.voidedAt) { x.voided += amount; x.voids++; } else x.sold += amount;
  }
  const staff = [...waiters.values()].map((x) => ({ ...x, sold: r2(x.sold), voided: r2(x.voided), perTable: x.tables ? r2(x.sold / x.tables) : 0 })).sort((a, b) => b.sold - a.sold);

  // Cocina: cuánto tarda cada sector desde que entra la comanda hasta "listo"
  const tickets: any[] = await db.kitchenTicket.findMany({ where: { createdAt: { gte: from, lt: to }, kind: 'NUEVO', doneAt: { not: null } }, select: { station: true, createdAt: true, doneAt: true } });
  const st = new Map<string, number[]>();
  for (const t of tickets) {
    const m = (new Date(t.doneAt).getTime() - new Date(t.createdAt).getTime()) / 60_000;
    if (m >= 0 && m < 240) st.set(t.station, [...(st.get(t.station) || []), m]);
  }
  const kitchen = [...st.entries()].map(([station, list]) => {
    const sorted = [...list].sort((a, b) => a - b);
    return { station, tickets: list.length, avgMin: Math.round(list.reduce((t, m) => t + m, 0) / list.length), p90Min: Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))]) };
  });

  const known = dishes.filter((d) => d.profit !== null);
  return {
    from: fromDay, to: toDay,
    totals: {
      revenue: r2(dishes.reduce((t, d) => t + d.revenue, 0)),
      profit: r2(known.reduce((t, d) => t + (d.profit || 0), 0)),
      revenueWithCost: r2(known.reduce((t, d) => t + d.revenue, 0)),
      noCost: dishes.filter((d) => d.kind === 'SIN_COSTO').length,
    },
    dishes, staff, kitchen,
  };
}

// ── Carta: alérgenos y dietas ──

/** Marcas de la carta. Las mismas usa la tienda del QR (firebase/tienda) */
export const DIET_TAGS = ['SIN_TACC', 'VEGANO', 'VEGETARIANO', 'SIN_LACTOSA', 'PICANTE', 'FRUTOS_SECOS'];

/** Lista de mozos: nombres sin repetir, como mucho 60 */
export function cleanWaiters(v: any): string[] {
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const n = String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (n && !out.some((o) => o.toLowerCase() === n.toLowerCase())) out.push(n);
  }
  return out.slice(0, 60);
}

export function cleanAllergens(v: any): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [pid, tags] of Object.entries(v).slice(0, 5000)) {
    if (!/^[\w-]{1,64}$/.test(pid) || !Array.isArray(tags)) continue;
    const ok = [...new Set(tags.map(String).filter((t) => DIET_TAGS.includes(t)))];
    if (ok.length) out[pid] = ok;
  }
  return out;
}

// ── Ingredientes que no alcanzan ──

/**
 * Platos con receta a los que les falta algún ingrediente (stock menor a lo que lleva uno), y los
 * ingredientes que llegaron al mínimo para reponer. Lo que tiene "stock ilimitado" no cuenta.
 */
export async function ingredientShortage(db: any) {
  const kits: any[] = await db.product.findMany({
    where: { isKit: true, isActive: true },
    select: { id: true, kitItems: { select: { quantity: true, childProduct: { select: { id: true, name: true, stock: true, minStock: true, unlimitedStock: true } } } } },
  });
  const short: Record<string, string> = {};
  const restock = new Map<string, { id: string; name: string; stock: number; minStock: number }>();
  for (const k of kits) {
    for (const it of k.kitItems || []) {
      const c = it.childProduct;
      if (!c || c.unlimitedStock) continue;
      const stock = Number(c.stock) || 0, need = Number(it.quantity) || 0;
      if (need > 0 && stock < need - 1e-9 && !short[k.id]) short[k.id] = `Falta ${c.name}`;
      const min = Number(c.minStock) || 0;
      if (min > 0 && stock <= min) restock.set(c.id, { id: c.id, name: c.name, stock: Math.round(stock * 1000) / 1000, minStock: min });
    }
  }
  return { short, restock: [...restock.values()].sort((a, b) => a.stock / (a.minStock || 1) - b.stock / (b.minStock || 1)).slice(0, 50) };
}

// ── Cierre del turno de cada mozo ──

export const TIP_METHODS = ['EFECTIVO', 'TARJETA', 'MP', 'TRANSFERENCIA'];

/**
 * Lo de cada mozo en un día: mesas, lo que cargó, lo anulado, propinas por forma de pago y el
 * efectivo que cobró él mismo (lo que tiene que rendir). Propinas con tarjeta o MP: se las debe el local.
 */
export async function buildShift(db: any, day: string) {
  const from = new Date(`${day}T03:00:00.000Z`);
  const to = new Date(from.getTime() + 24 * 3600_000);
  const orders: any[] = await db.diningOrder.findMany({ where: { createdAt: { gte: from, lt: to }, status: { in: ['OPEN', 'CLOSED'] } }, select: { id: true, userId: true, userName: true, guests: true, status: true } });
  const items: any[] = orders.length ? await db.diningItem.findMany({ where: { orderId: { in: orders.map((o) => o.id) } }, select: { orderId: true, userName: true, quantity: true, unitPrice: true, voidedAt: true, productId: true } }) : [];
  // Lo vendido es del mozo de la mesa, aunque lo haya cargado la caja
  const waiterOf = new Map(orders.map((o) => [o.id, o.userName]));
  const tips: any[] = await db.diningTip.findMany({ where: { createdAt: { gte: from, lt: to } }, orderBy: { createdAt: 'asc' } });
  const sales: any[] = await db.sale.findMany({ where: { status: 'COMPLETED', createdAt: { gte: from, lt: to } }, select: { userId: true, payments: { select: { method: true, amount: true } } } });
  const users: any[] = await db.user.findMany({ select: { id: true, fullName: true, username: true, workRole: true } });
  const nameOf = (u: any) => u?.fullName || u?.username || 'Sin nombre';
  const byName = new Map<string, any>();
  const row = (name: string | null) => {
    const k = name || 'Sin nombre';
    if (!byName.has(k)) byName.set(k, { name: k, userId: users.find((u) => nameOf(u) === k)?.id || null, tables: 0, open: 0, guests: 0, sold: 0, voided: 0, voids: 0, tips: Object.fromEntries(TIP_METHODS.map((m) => [m, 0])), tipsTotal: 0, cash: 0, list: [] as any[] });
    return byName.get(k);
  };
  for (const o of orders) { const r = row(o.userName); r.tables++; r.guests += Number(o.guests) || 0; if (o.status === 'OPEN') r.open++; }
  for (const i of items) {
    if (i.productId === 'SERVICIO') continue;
    const r = row(waiterOf.get(i.orderId) || i.userName);
    const amount = (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0);
    if (i.voidedAt) { r.voided += amount; r.voids++; } else r.sold += amount;
  }
  for (const t of tips) {
    const r = row(t.waiter);
    r.tips[t.method] = (r.tips[t.method] || 0) + t.amount;
    r.tipsTotal += t.amount;
    r.list.push({ id: t.id, amount: t.amount, method: t.method, label: t.label, at: t.createdAt });
  }
  // Efectivo que cobró cada mozo con su usuario (si cobra en la mesa con el celular)
  for (const r of byName.values()) {
    if (!r.userId) continue;
    r.cash = sales.filter((s) => s.userId === r.userId).flatMap((s) => s.payments || []).filter((p: any) => p.method === 'CASH').reduce((t: number, p: any) => t + (Number(p.amount) || 0), 0);
    const u = users.find((x) => x.id === r.userId);
    r.workRole = u?.workRole || null;
  }
  const rr = (n: number) => Math.round(n * 100) / 100;
  return [...byName.values()].map((r) => ({
    ...r, sold: rr(r.sold), voided: rr(r.voided), tipsTotal: rr(r.tipsTotal), cash: rr(r.cash),
    /** Propinas que no le dieron en mano: se las paga el local al cerrar */
    tipsOwed: rr(r.tips.TARJETA + r.tips.MP + r.tips.TRANSFERENCIA),
  })).sort((a, b) => b.sold - a.sold);
}
