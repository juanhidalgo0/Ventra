// SOLO DESARROLLO: reemplaza a services/agendaPro en /reel-tienda.html (ver vite.reel.config.ts).
// Lista de espera de ejemplo y fichas armadas con los turnos de prueba de reelAgendaMock.
import { localNow, addDays, clientKeyOf, fichaVisitsOf, type AgendaClient, type AgendaMove, type Booking, type ClientFicha, type WaitlistEntry } from '../services/agendaCore';
import { __bookings, __patchBooking, __onChange, __patchClient } from './reelAgendaMock';

const today = localNow().dateKey;
let waitlist: WaitlistEntry[] = [
  { id: 'w1', serviceId: 'corte', serviceName: 'Corte', staffId: 'm', staffName: 'Diego', dateKey: today, part: 'afternoon', name: 'Bruno Sosa', phone: '221 555-0120', status: 'offered', offer: { dateKey: today, startMin: 960, staffId: 'm', staffName: 'Diego', via: 'owner' } },
  { id: 'w2', serviceId: 'corte', serviceName: 'Corte', staffId: 'ANY', dateKey: today, part: 'any', name: 'Facundo Ruiz', phone: '221 555-0121', status: 'waiting' },
  { id: 'w3', serviceId: 'color', serviceName: 'Color', staffId: 's', staffName: 'Sofi', dateKey: addDays(today, 1), part: 'morning', name: 'Lara Benítez', phone: '221 555-0122', status: 'waiting' },
];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function subscribeWaitlist(_s: string, onChange: (l: WaitlistEntry[]) => void) {
  const f = () => onChange(waitlist.filter((e) => e.status === 'waiting' || e.status === 'offered'));
  subs.add(f); setTimeout(f, 40);
  return () => { subs.delete(f); };
}
export async function removeFromWaitlist(_s: string, id: string) { waitlist = waitlist.map((e) => (e.id === id ? { ...e, status: 'gone' } : e)); emit(); }
export async function markWaitlistNotified(_s: string, id: string) { waitlist = waitlist.map((e) => (e.id === id && e.offer ? { ...e, offer: { ...e.offer, via: 'owner' } } : e)); emit(); }
export async function markComebackSent(_s: string, c: AgendaClient) { __patchClient(c.key, { dueNotifiedFor: c.dueDate || '' }); }

const fichaNotes: Record<string, { note: string; noteBy: string }> = { p2215550101: { note: 'Le gusta charlar de fútbol. Siempre pide café.', noteBy: 'Diego' } };
const fichaOf = (key: string): ClientFicha | null => {
  const mine = __bookings().filter((b) => clientKeyOf(b) === key);
  const visits = fichaVisitsOf(mine);
  if (!visits.length && !fichaNotes[key]) return null;
  return { key, name: mine[0]?.customerName, visits, ...fichaNotes[key] };
};
export function subscribeFicha(_s: string, key: string, onChange: (f: ClientFicha | null) => void) {
  const f = () => onChange(fichaOf(key));
  const off = __onChange(f); setTimeout(f, 40);
  return off;
}
export async function saveFichaNote(_s: string, key: string, note: string, by: string) { fichaNotes[key] = { note, noteBy: by }; emit(); __patchBooking('__none__', {}); }
export async function saveVisit(_s: string, b: Booking, v: { visitNote: string; visitPhotos: string[] }) { await new Promise((r) => setTimeout(r, 250)); __patchBooking(b.id, v); }
export async function uploadFichaPhoto(_s: string, _key: string, dataUrl: string) { await new Promise((r) => setTimeout(r, 300)); return dataUrl; }
export async function fichaPhotoUrl(path: string) { return path; }
export { shrinkFichaPhoto } from '../services/agendaProShrink';
export async function markBirthGreeted(_s: string, c: AgendaClient, year: string) { __patchClient(c.key, { birthGreeted: year }); }
export async function saveClientBirth(_s: string, c: AgendaClient, birth: string) { __patchClient(c.key, { birth }); }
export async function mergeClients(_s: string, keep: AgendaClient, other: AgendaClient) {
  const l = __bookings().filter((b) => clientKeyOf(b) === other.key);
  for (const b of l) __patchBooking(b.id, { customerName: keep.name, customerPhone: keep.phone });
  return l.length;
}
const ago = (h: number) => Date.now() - h * 3600000;
const mv = (id: string, h: number, x: Partial<AgendaMove>): AgendaMove => ({ id, type: 'created', by: 'client', bookingId: 'p1', kind: 'booking', dateKey: addDays(today, 1), startMin: 600, staffId: 'm', staffName: 'Diego', serviceName: 'Corte', customerName: 'Julián Herrera', at: ago(h), ...x });
const MOVES: AgendaMove[] = [
  mv('1', 0.2, {}), mv('2', 0.6, { type: 'paid', by: 'staff', byName: 'Diego', amount: 15000, method: 'Efectivo', customerName: 'Nicolás Díaz', dateKey: today, startMin: 570 }),
  mv('3', 1, { type: 'moved', by: 'staff', byName: 'Sofi', from: { dateKey: today, startMin: 900, staffName: 'Diego' }, staffName: 'Sofi', customerName: 'Matías Gómez' }),
  mv('31', 1.5, { type: 'payfix', what: 'price', by: 'staff', byName: 'Diego', amount: 12000, was: 15000, customerName: 'Juan Paz', dateKey: today, startMin: 660 }),
  mv('4', 2, { type: 'cancelled', via: 'whatsapp', customerName: 'Pau Acosta' }), mv('5', 26, { type: 'payfix', by: 'owner', amount: 12000, was: 19000, method: 'Efectivo', wasMethod: 'Efectivo', customerName: 'Lucas Torres' }),
  mv('6', 27, { type: 'deleted', by: 'staff', byName: 'Diego', customerName: 'Tomás Ríos' }), ...[0, 1, 2].map((i) => mv(`7${i}`, 28, { type: 'block', kind: 'block', by: 'owner', dateKey: addDays(today, 9 - i), startMin: 0, staffName: 'Sofi', reason: 'Vacaciones', customerName: '', serviceName: '' })),
];
export function subscribeMoves(_s: string, _max: number, onChange: (l: AgendaMove[]) => void) { setTimeout(() => onChange(MOVES), 40); return () => {}; }
