// SOLO DESARROLLO: reemplaza a services/agendaPro en /reel-tienda.html (ver vite.reel.config.ts).
// Lista de espera de ejemplo y fichas armadas con los turnos de prueba de reelAgendaMock.
import { localNow, addDays, clientKeyOf, fichaVisitsOf, type AgendaClient, type Booking, type ClientFicha, type WaitlistEntry } from '../services/agendaCore';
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
