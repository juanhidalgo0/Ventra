import { ConflictException } from '@nestjs/common';

/** Lo del salón que también usa la venta (SalesService), sin atar un módulo al otro. */

export interface ExtraOption { id: string; name: string; price: number }
export interface ExtraGroup { id: string; name: string; min: number; max: number; categories: string[]; productIds: string[]; excludeIds?: string[]; options: ExtraOption[]; active?: boolean }
export interface GastroTable { id: string; name: string; /** Lugar en el plano (casilleros) y forma */ x?: number; y?: number; round?: boolean; seats?: number }
export interface GastroConfig {
  areas: { id: string; name: string; tables: GastroTable[] }[];
  /** Sectores que preparan (cocina, barra): el primero recibe todo lo que no está asignado */
  stations: { id: string; name: string }[];
  /** Categoría → sector. 'none' = no lleva comanda */
  categoryStation: Record<string, string>;
  /** Precio del cubierto por persona (0 = no se cobra) */
  coverPrice: number;
  /** % de propina sugerida impresa en la cuenta (0 = no se imprime) */
  tipPct: number;
  /** Las ventas de mostrador mandan comanda a la cocina */
  counterComanda: boolean;
  /** Quién necesita la clave del dueño para anular algo ya pedido */
  voidPin: 'mozo' | 'all' | 'none';
  extraGroups: ExtraGroup[];
  /** Pedidos del QR de la mesa: a mano, solos si la mesa ya está abierta, o siempre solos */
  qrAuto: 'manual' | 'open' | 'always';
  /** Sin TACC, vegano, picante… por plato: se ven en la carta del mozo y en la del QR */
  allergens: Record<string, string[]>;
  /** Un plato con receta se marca agotado solo cuando no alcanzan los ingredientes */
  autoSoldOut: boolean;
  /** Mozos sin usuario propio: en la caja compartida se elige quién atiende cada mesa */
  waiters: string[];
  /** Hay una pantalla en la cocina (si no, las comandas solo se imprimen) */
  kitchenScreen: boolean;
  /** Pase: alguien controla que cada mesa salga completa (restaurantes grandes) */
  passScreen: boolean;
  /** Pedir por tandas (entrada, principal, postre). Apagado: todo sale junto */
  courses: boolean;
}
export const DEFAULT_CONFIG: GastroConfig = {
  areas: [], stations: [{ id: 'cocina', name: 'Cocina' }], categoryStation: {}, coverPrice: 0, tipPct: 0, counterComanda: false, voidPin: 'mozo', extraGroups: [], qrAuto: 'manual',
  allergens: {}, autoSoldOut: false, waiters: [], kitchenScreen: false, passScreen: false, courses: false,
};

export const r3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;
export const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
/** Los cubiertos van como cargo por servicio: sin stock y sin comanda */
export const COVER_PRODUCT = 'SERVICIO';

export async function readConfig(db: any): Promise<GastroConfig> {
  const row = await db.storeSetting.findUnique({ where: { id: 'gastro' } });
  try {
    const cfg = { ...DEFAULT_CONFIG, ...(row ? JSON.parse(row.value) : {}) };
    if (!cfg.stations?.length) cfg.stations = DEFAULT_CONFIG.stations;
    return cfg;
  } catch { return DEFAULT_CONFIG; }
}

/** Sector que prepara cada categoría (una subcategoría hereda de su madre). null = no lleva comanda */
export async function stationResolver(db: any, cfg: GastroConfig) {
  const cats: any[] = await db.category.findMany({ select: { id: true, parentCategoryId: true } });
  const parent = new Map<string, string | null>(cats.map((c) => [c.id, c.parentCategoryId]));
  return (categoryId?: string | null): string | null => {
    for (let id: string | null | undefined = categoryId, i = 0; id && i < 8; id = parent.get(id), i++) {
      const s = cfg.categoryStation[id];
      if (s === 'none') return null;
      if (s && cfg.stations.some((x) => x.id === s)) return s;
    }
    return cfg.stations[0].id;
  };
}

export interface ComandaLine { name: string; quantity: number; note?: string | null; extras?: string[]; station: string | null }

/** Crea una comanda por sector. `ref` distingue el envío: repetirlo no la duplica. */
export async function createTickets(tx: any, ref: string, head: { kind?: string; title: string; subtitle?: string | null; notes?: string | null; orderId?: string | null; saleId?: string | null; /** Nota que va solo a un sector */ stationNotes?: Record<string, string> }, lines: ComandaLine[]) {
  const byStation = new Map<string, ComandaLine[]>();
  for (const l of lines) if (l.station) byStation.set(l.station, [...(byStation.get(l.station) || []), l]);
  let made = 0;
  for (const [station, list] of byStation) {
    const id = `${ref}-${station}`.slice(0, 120);
    if (await tx.kitchenTicket.findUnique({ where: { id }, select: { id: true } })) continue;
    // Día argentino (UTC-3): el número arranca en 1 cada mañana
    const now = new Date(Date.now() - 3 * 3600_000);
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3));
    const last = await tx.kitchenTicket.findFirst({ where: { createdAt: { gte: dayStart } }, orderBy: { number: 'desc' }, select: { number: true } });
    await tx.kitchenTicket.create({
      data: {
        id, station, number: (last?.number || 0) + 1, kind: head.kind || 'NUEVO', title: head.title.slice(0, 80),
        subtitle: head.subtitle || null, notes: [head.notes, head.stationNotes?.[station]].filter(Boolean).join('\n') || null, orderId: head.orderId || null, saleId: head.saleId || null,
        lines: JSON.stringify(list.map(({ station: _s, ...l }) => l)),
      },
    });
    made++;
  }
  return made;
}

/**
 * Marca como cobrado lo que se cobró de una mesa, dentro de la misma transacción de la venta.
 * Si otra caja ya lo cobró, corta la venta. `lenient`: venta hecha sin conexión que llega después
 * (ya se le cobró al cliente: se registra igual).
 */
export async function settleDining(tx: any, dining: { orderId: string; items: { id: string; qty: number }[] }, lenient: boolean) {
  const order = await tx.diningOrder.findUnique({ where: { id: String(dining.orderId) } });
  const fail = (msg: string) => { if (!lenient) throw new ConflictException(msg); };
  if (!order) return fail('No encontré esa mesa. Volvé al Salón y cobrala de nuevo.');
  let paid = 0;
  for (const want of dining.items || []) {
    const item = await tx.diningItem.findUnique({ where: { id: String(want.id) } });
    const left = item && !item.voidedAt ? r3(item.quantity - item.paidQty) : 0;
    const q = r3(Math.min(left, Number(want.qty) || 0));
    if (!item || r3(want.qty) > left + 0.001) fail(`La cuenta de ${order.label} cambió (ya se cobró una parte o se anuló algo). Volvé al Salón y cobrala de nuevo.`);
    if (!item || q <= 0) continue;
    await tx.diningItem.update({ where: { id: item.id }, data: { paidQty: r3(item.paidQty + q) } });
    paid += q * item.unitPrice;
  }
  const rest: any[] = await tx.diningItem.findMany({ where: { orderId: order.id, voidedAt: null } });
  const done = rest.every((i) => i.paidQty >= i.quantity - 0.001);
  await tx.diningOrder.update({ where: { id: order.id }, data: { paidTotal: r2(order.paidTotal + paid), ...(done ? { status: 'CLOSED', closedAt: new Date() } : {}) } });
}

/** Comanda de una venta de mostrador: el sector lo decide el servidor, por la categoría de cada producto */
export async function counterComanda(db: any, c: { title?: string; notes?: string; lines: { productId: string; name: string; quantity: number; note?: string; extras?: string[] }[] }, sale: { id: string; saleNumber: number; user?: any }) {
  const cfg = await readConfig(db);
  if (!cfg.counterComanda || !Array.isArray(c?.lines)) return 0;
  const stationOf = await stationResolver(db, cfg);
  const ids = c.lines.map((l) => String(l.productId));
  const cats = new Map<string, string | null>((await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, categoryId: true } })).map((p: any) => [p.id, p.categoryId]));
  const lines: ComandaLine[] = c.lines
    .filter((l) => Number(l.quantity) > 0 && l.productId !== COVER_PRODUCT && l.productId !== 'PAGO_CTA_CTE' && cats.has(String(l.productId)))
    .map((l) => ({ name: String(l.name).slice(0, 120), quantity: r3(l.quantity), note: l.note ? String(l.note).slice(0, 160) : null, extras: (l.extras || []).map(String), station: stationOf(cats.get(String(l.productId))) }));
  return createTickets(db, `venta-${sale.id}`, { title: String(c.title || 'Mostrador'), subtitle: `Ticket ${sale.saleNumber}${sale.user?.fullName ? ` · ${sale.user.fullName}` : ''}`, notes: c.notes, saleId: sale.id }, lines);
}
