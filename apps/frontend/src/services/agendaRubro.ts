import type { AgendaConfig, AgendaService, AgendaStaff, Booking } from './agendaCore';

/**
 * Agenda de canchas y de lavaderos: cuentas puras. Misma lógica que firebase/functions/agenda-rubro.js (ahí está explicada)
 * y que la tienda: si se cambia acá, cambiarla allá. Prueba: node firebase/test/agenda-rubro.test.cjs
 */

/** Precio según el día y la hora (cancha de noche, promo del martes en el lavadero) */
export interface AgendaRate { id: string; name: string; days: number[]; from: string; to: string; mode: 'percent' | 'amount'; value: number; serviceIds?: string[] }
/** Tamaño de vehículo */
export interface AgendaSize { id: string; name: string }
/** Lo que se suma a un turno: cera, motor, paletas, pecheras */
export interface AgendaExtra { id: string; name: string; price: number; durationMin?: number; serviceIds?: string[]; active?: boolean }
export interface SizePrice { price: number; durationMin: number; off?: boolean }
/** En qué anda el auto en el lavadero (el turno sigue "Confirmado" hasta que se entrega) */
export type WashStage = 'arrived' | 'washing' | 'ready';

export interface EffOptions { sizeId?: string | null; extraIds?: string[]; dateKey?: string; startMin?: number | null }
export type EffService = AgendaService & { sizeId: string | null; sizeName: string; picked: { id: string; name: string; price: number }[]; rateName: string };

/** Rubros donde se reserva un lugar y no a una persona */
export const isPlaceKind = (kind?: string | null) => kind === 'deportes' || kind === 'lavadero';

type Agenda = Pick<AgendaConfig, 'kind' | 'staff' | 'rates' | 'sizes' | 'extras'>;
type Range = { s: number; e: number };

const toMin = (hhmm?: string) => { const p = String(hhmm || '0:0').split(':'); return (+p[0]) * 60 + (+p[1] || 0); };
const weekday = (dateKey: string) => new Date(`${dateKey}T12:00:00Z`).getUTCDay();

/** Horas de la madrugada que corresponden al día anterior (viernes de 18 a 2: el sábado de 0 a 2) */
function spillRanges(agenda: Agenda, staff: AgendaStaff, wd: number): Range[] {
  if (!agenda || agenda.kind !== 'deportes') return [];
  const h = (staff.hours || [])[(wd + 6) % 7];
  if (!h || !h.open) return [];
  const r = h.ranges && h.ranges.length ? h.ranges : [{ from: h.from, to: h.to }];
  return r.filter((x) => x && x.from && x.to && toMin(x.to) > 0 && toMin(x.to) <= Math.min(360, toMin(x.from))).map((x) => ({ s: 0, e: toMin(x.to) }));
}
/** El día de la semana más la madrugada del anterior, sin pisarse */
export function withSpill(agenda: Agenda, staff: AgendaStaff, wd: number, ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const x of spillRanges(agenda, staff, wd).concat(ranges).sort((a, b) => a.s - b.s)) {
    const l = out[out.length - 1];
    if (l && x.s <= l.e) l.e = Math.max(l.e, x.e); else out.push({ s: x.s, e: x.e });
  }
  return out;
}

/** Con qué canchas choca una: ella, las que la forman y las que comparten alguna parte */
export function clashIds(agenda: Agenda, staffId: string): string[] {
  const staff = (agenda && agenda.staff) || [];
  const parts = (s: AgendaStaff) => [s.id].concat(s.uses || []);
  const me = staff.find((s) => s.id === staffId);
  const mine = me ? parts(me) : [staffId];
  return [staffId].concat(staff.filter((s) => s.id !== staffId && parts(s).some((p) => mine.indexOf(p) >= 0)).map((s) => s.id));
}

export function rateFor(agenda: Agenda, service: AgendaService, dateKey?: string, startMin?: number | null): AgendaRate | null {
  if (!dateKey || startMin == null) return null;
  const wd = weekday(dateKey), prev = (wd + 6) % 7;
  return ((agenda && agenda.rates) || []).find((r) => {
    if (!r || !Number(r.value) || (r.serviceIds && r.serviceIds.length && r.serviceIds.indexOf(service.id) < 0)) return false;
    const days = r.days || [], f = toMin(r.from), t = toMin(r.to), night = t <= f;
    return (days.indexOf(wd) >= 0 && startMin >= f && startMin < (night ? 1440 : t)) || (night && days.indexOf(prev) >= 0 && startMin < t);
  }) || null;
}
/** Precio base con la regla del día y la hora. Porcentajes redondeados a $100. Nunca menos de 0; sin precio, sin regla. */
export function ratedPrice(price: number, rate: AgendaRate | null) {
  if (!rate || !(price > 0)) return price;
  const v = rate.mode === 'amount' ? price + Number(rate.value) : Math.round(price * (1 + Number(rate.value) / 100) / 100) * 100;
  return Math.max(0, Math.round(v));
}

/** Vehículos que hace un servicio (vacío = no depende del vehículo) */
export const sizesOf = (agenda: Agenda, service: AgendaService) => ((agenda && agenda.sizes) || []).filter((z) => service.sizes && service.sizes[z.id] && !service.sizes[z.id].off);
export const extrasOf = (agenda: Agenda, service: AgendaService) => ((agenda && agenda.extras) || []).filter((x) => x && x.active !== false && x.name && (!x.serviceIds || !x.serviceIds.length || x.serviceIds.indexOf(service.id) >= 0));

/** El servicio tal como se reserva: nombre, minutos y precio ya con el vehículo, los extras y el día y la hora. */
export function effService(agenda: Agenda, service: AgendaService, o?: EffOptions): EffService {
  const opt = o || {};
  const sizes = sizesOf(agenda, service), size = sizes.find((z) => z.id === opt.sizeId) || sizes[0] || null;
  const v = size ? service.sizes![size.id] : null;
  const extras = extrasOf(agenda, service).filter((x) => (opt.extraIds || []).indexOf(x.id) >= 0);
  const base = Number(v && v.price != null ? v.price : service.price) || 0;
  const rate = rateFor(agenda, service, opt.dateKey, opt.startMin);
  return Object.assign({}, service, {
    name: (service.name || '') + (size ? ' · ' + size.name : '') + extras.map((x) => ' + ' + x.name).join(''),
    durationMin: Math.max(5, (Number(v && v.durationMin) || Number(service.durationMin) || 30) + extras.reduce((s, x) => s + (Number(x.durationMin) || 0), 0)),
    price: ratedPrice(base, rate) + extras.reduce((s, x) => s + (Number(x.price) || 0), 0),
    sizeId: size ? size.id : null, sizeName: size ? size.name : '',
    picked: extras.map((x) => ({ id: x.id, name: x.name, price: Number(x.price) || 0 })),
    rateName: rate && base > 0 ? rate.name || '' : '',
  });
}
/** Precio de un turno al cambiarlo de día u hora: se recalcula solo si valía lo que dice la lista (no si el dueño lo tocó) */
export function movedPrice(agenda: Agenda, service: AgendaService, b: Booking, to: { dateKey: string; startMin: number }) {
  const o = { sizeId: b.sizeId, extraIds: (b.extras || []).map((x) => x.id) };
  const before = effService(agenda, service, Object.assign({ dateKey: b.dateKey, startMin: b.startMin }, o)).price;
  return before === (Number(b.price) || 0) ? effService(agenda, service, Object.assign({ dateKey: to.dateKey, startMin: to.startMin }, o)).price : Number(b.price) || 0;
}
/** 'con Sofi', 'en Cancha 2' o nada (al cliente del lavadero no le importa el box) */
export const withWho = (kind?: string | null, name?: string) => (!name || kind === 'lavadero' ? '' : kind === 'deportes' ? ` en ${name}` : ` con ${name}`);
/** Patente como la escribe cualquiera: 'ab 123 cd' → 'AB123CD' */
export const plateOf = (v?: string) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
