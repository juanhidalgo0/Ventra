import { addDays, type Booking } from './agendaCore';

/**
 * Gift cards y abonos de la agenda: la cuenta, sin Firebase. Misma que firebase/functions/agenda-vouchers.js
 * (la nube la usa cuando el cliente reserva con su código; acá, cuando lo aplica el comercio).
 */
export interface VoucherSale { id: string; dateKey: string; at: number; amount: number; method: string; concept: string }
export interface VoucherUse { amount: number; serviceId?: string; dateKey: string; name: string; at: number; period?: number }
export interface Voucher {
  code: string;
  kind: 'gift' | 'member';
  active: boolean;
  /** De quién es: quien recibe la gift card o quien paga el abono */
  name: string;
  phone?: string;
  phoneKey?: string;
  /** Último día que sirve (gift cards sin vencimiento: no está) */
  validUntil?: string;
  uses?: Record<string, VoucherUse>;
  sales?: VoucherSale[];
  createdAt: number;
  /** Precio al que se vende */
  price?: number;
  /** Qué servicios trae, y con qué precio se vendió cada uno */
  includes?: { serviceId: string; serviceName: string; qty: number; price?: number }[];
  /** Lo que le queda por usar, por servicio (en el abono, este mes) */
  credits?: Record<string, number>;
  // Gift card
  title?: string;
  from?: string;
  message?: string;
  /** La compró el cliente en la página */
  online?: boolean;
  // Abono
  planId?: string;
  planName?: string;
  period?: number;
}

export const voucherLabel = (v: Voucher) => (v.kind === 'member' ? `Abono ${v.planName || ''}`.trim() : 'Gift card');
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const showCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;
/** Código que no se adivina. Sin letras que se confunden (I, O, 0, 1). */
export function newVoucherCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => abc[n % 32]).join('');
}
export const creditsLeft = (v: Voucher) => Object.values(v.credits || {}).reduce((s, n) => s + Math.max(0, Number(n) || 0), 0);
export const isExpired = (v: Voucher, today: string) => !!v.validUntil && v.validUntil < today;

/** Mismo día, n meses después (31/1 + 1 mes = 28/2). Un mes pago desde el 7 vale hasta el 6: ver monthEnd. */
export function plusMonths(key: string, n: number) {
  const [y, m, d] = key.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
export const monthEnd = (fromKey: string) => addDays(plusMonths(fromKey, 1), -1);
/** Hasta cuándo queda si renueva hoy: sigue desde que vencía, o desde hoy si ya venció */
export const renewedUntil = (v: Voucher, today: string) => monthEnd(isExpired(v, today) || !v.validUntil ? today : addDays(v.validUntil, 1));

/** Cuánto cubre de un turno, o por qué no sirve */
export function coverFor(v: Voucher | null, b: Booking, due: number, today: string): { error: string } | { amount: number } {
  if (!v || !v.active) return { error: 'Ese código no existe o está anulado' };
  const member = v.kind === 'member', sid = b.serviceId || '';
  if (isExpired(v, today)) return { error: member ? 'El abono está vencido: renovalo primero' : 'La gift card está vencida' };
  const inc = (v.includes || []).find((i) => i.serviceId === sid);
  if (!inc) return { error: `${member ? 'El abono no incluye' : 'La gift card no es para'} ${b.serviceName || 'ese servicio'}` };
  if (!((v.credits || {})[sid] > 0)) return { error: member ? 'Ya usó todas las visitas de este mes' : 'La gift card ya se usó' };
  if (v.validUntil && b.dateKey > v.validUntil) return { error: `${member ? 'El abono' : 'La gift card'} vence antes de ese turno` };
  const extras = (b.extras || []).reduce((s, x) => s + (Number(x.price) || 0), 0);
  const worth = Math.min(due, Math.max(0, (Number(b.price) || 0) - extras));
  // Con tamaño de vehículo cubre hasta el precio con el que se vendió
  return { amount: b.sizeId && inc.price ? Math.min(worth, inc.price) : worth };
}

export function takePatch(v: Voucher, b: Booking, amount: number): Partial<Voucher> {
  const sid = b.serviceId || '';
  return {
    credits: { ...v.credits, [sid]: (v.credits?.[sid] || 0) - 1 },
    uses: { ...v.uses, [b.id]: { amount, serviceId: sid, dateKey: b.dateKey, name: b.customerName || '', at: Date.now(), period: v.period || 1 } },
  };
}

export function backPatch(v: Voucher, bookingId: string): Partial<Voucher> | null {
  const use = v.uses?.[bookingId];
  if (!use) return null;
  const uses = { ...v.uses };
  delete uses[bookingId];
  const sid = use.serviceId || '';
  // De un mes ya renovado no vuelve la visita
  return (use.period || 1) === (v.period || 1) ? { uses, credits: { ...v.credits, [sid]: (v.credits?.[sid] || 0) + 1 } } : { uses };
}

/** Nombre de una gift card si el comercio no le pone otro */
export const giftTitle = (includes: { qty: number; name: string }[]) => (includes.length ? `Vale por ${includes.map((i) => `${i.qty} ${i.name.charAt(0).toLowerCase()}${i.name.slice(1)}`).join(' y ')}` : '');
export const fullCredits = (includes: Voucher['includes']) => Object.fromEntries((includes || []).map((i) => [i.serviceId, i.qty]));
/** Renovar un mes: se cobra de nuevo y las visitas vuelven a empezar (las que no usó no se suman) */
export function renewPatch(v: Voucher, method: string, today: string): Partial<Voucher> {
  return {
    active: true, period: (v.period || 1) + 1, credits: fullCredits(v.includes), validUntil: renewedUntil(v, today),
    sales: [...(v.sales || []), { id: newVoucherCode(), dateKey: today, at: Date.now(), amount: v.price || 0, method, concept: `${voucherLabel(v)} (renovación)` }],
  };
}
