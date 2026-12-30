import { depositPaid, dueOf, extraPaid, localTip, onlineTip, paidInFull, paidOnlineAll, type Booking } from './agendaCore';

/**
 * Caja de la agenda: cada profesional cierra la suya y el dueño ve todas juntas (Cobros → Caja general).
 * Solo cuentas, sin Firebase: las usan el celular del profesional y la pantalla del dueño, así dan lo mismo.
 */

export const CASH = 'Efectivo';
export const ONLINE_METHOD = 'Mercado Pago (online)';
const msOf = (t: any) => (t?.toMillis ? t.toMillis() : 0);

/** Cierre guardado: ventra_stores/{id}/agenda_closings/{día}_{profesional}. Uno por día; lo reabre solo el dueño. */
export interface CashClosing {
  id: string;
  dateKey: string;
  staffId: string;
  staffName?: string;
  /** Efectivo que tenía que haber cuando cerró */
  expected: number;
  counted: number;
  note?: string;
  by: 'pro' | 'owner';
  closedAt?: any;
}
export const closingId = (dateKey: string, staffId: string) => `${dateKey}_${staffId}`;

/** Lo que entró de un turno entre dos momentos: el cobro y lo pagado online. Lo online para devolver no es plata del local. */
export function moneyIn(b: Booking, fromMs: number, toMs: number) {
  const inside = (t: any) => { const m = msOf(t); return m >= fromMs && m < toMs; };
  const pay = b.payment && inside(b.payment.at) ? Number(b.payment.amount) || 0 : null;
  const online = depositPaid(b) && inside(b.deposit?.paidAt) ? depositPaid(b) : 0;
  const back = online && b.deposit?.refundNeeded ? paidOnlineAll(b) : 0;
  // Pagó dos veces: el turno sigue cobrado y lo repetido se devuelve
  const refund = back + (online ? extraPaid(b) : 0);
  // Las propinas van aparte: son de quien atendió
  const tip = pay !== null ? localTip(b) : 0;
  return { pay, online: back ? 0 : online, refund, tip, tipOnline: online ? onlineTip(b) : 0, tipTill: tip && b.payment!.method === CASH && b.payment!.tipCash === 'till' ? tip : 0, amount: (pay || 0) + (back ? 0 : online) };
}

export interface CashRow {
  staffId: string;
  name: string;
  turns: number;
  total: number;
  /** Efectivo que tiene que haber en su caja: lo cobrado más las propinas que quedan en la caja */
  cash: number;
  /** Propinas que le dejaron ese día (no están en total) y, de esas, las que están en la caja */
  tips: number;
  tipsTill: number;
  /** Lo que no es efectivo, por medio */
  other: [string, number][];
  closing: CashClosing | null;
  /** Lo que sobró (+) o faltó (−) al cerrar. null: todavía no cerró */
  diff: number | null;
  /** Efectivo que cambió después de cerrar (cobró, anuló o corrigió un cobro) */
  changed: number;
}

/** La caja de cada profesional en un día: los que cobraron algo o ya cerraron */
export function cashRows(paid: Booking[], closings: CashClosing[], fromMs: number, toMs: number): CashRow[] {
  const by = new Map<string, { name: string; turns: number; tips: number; till: number; methods: Map<string, number> }>();
  const row = (id: string, name?: string) => {
    let r = by.get(id);
    if (!r) by.set(id, r = { name: name || 'Sin asignar', turns: 0, tips: 0, till: 0, methods: new Map() });
    return r;
  };
  for (const b of paid) {
    if (b.kind !== 'booking') continue;
    const m = moneyIn(b, fromMs, toMs);
    if (m.pay === null && !m.online) continue;
    const r = row(b.staffId || '', b.staffName);
    r.turns++; r.tips += m.tip + m.tipOnline; r.till += m.tipTill;
    if (m.pay) r.methods.set(b.payment!.method, (r.methods.get(b.payment!.method) || 0) + m.pay);
    if (m.online) r.methods.set(ONLINE_METHOD, (r.methods.get(ONLINE_METHOD) || 0) + m.online);
  }
  for (const c of closings) row(c.staffId, c.staffName);
  return [...by].map(([staffId, r]) => {
    const closing = closings.find((c) => c.staffId === staffId) || null;
    const cash = (r.methods.get(CASH) || 0) + r.till;
    return {
      staffId, name: r.name, turns: r.turns, cash, tips: r.tips, tipsTill: r.till,
      total: [...r.methods.values()].reduce((s, v) => s + v, 0),
      other: [...r.methods].filter(([m, v]) => m !== CASH && v > 0).sort((a, b) => b[1] - a[1]),
      closing,
      diff: closing ? closing.counted - closing.expected : null,
      changed: closing ? cash - closing.expected : 0,
    };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** Los totales de la caja general. `shopCash`: efectivo que no es de ningún profesional (gift cards y abonos) */
export function cashGeneral(rows: CashRow[], shopCash = 0) {
  const closed = rows.filter((r) => r.closing);
  return {
    cash: rows.reduce((s, r) => s + r.cash, 0) + shopCash,
    counted: closed.reduce((s, r) => s + r.closing!.counted, 0),
    diff: closed.reduce((s, r) => s + r.diff!, 0),
    closed: closed.length,
    open: rows.filter((r) => !r.closing).map((r) => r.name),
  };
}

/** Turnos ya empezados que falta resolver antes de cerrar: sin marcar si vino, o atendidos sin cobrar. Por hora. */
export const toResolve = (list: Booking[], today: string, nowMin: number) => list.filter((b) => b.kind === 'booking' && !b.payment
  && (b.status === 'DONE' ? dueOf(b) > 0 : (b.status === 'CONFIRMED' || b.status === 'PENDING') && (b.dateKey < today || (b.dateKey === today && b.startMin <= nowMin))))
  .sort((a, b) => a.startMin - b.startMin);

/** Turnos ya empezados que quedaron sin cobrar: conviene resolverlos antes de cerrar */
export const unpaidSoFar = (list: Booking[], today: string, nowMin: number) => list.filter((b) => b.kind === 'booking' && !b.payment && !paidInFull(b) && dueOf(b) > 0
  && (b.status === 'DONE' || ((b.status === 'CONFIRMED' || b.status === 'PENDING') && (b.dateKey < today || (b.dateKey === today && b.startMin <= nowMin)))));
