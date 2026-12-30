import { addDays, newId, staffRanges, weekday, type AgendaConfig, type Booking } from './agendaCore';
import type { AgendaRate } from './agendaRubro';
import { WEEKDAYS } from './agendaNumbers';

/** Horas flojas: qué mañanas o tardes quedan casi vacías, para sugerir un precio especial solo ahí. Cuentas puras. */

export const SLOW_WEEKS = 8;
/** Con menos historia que esto no se sugiere nada: un martes tranquilo no es una hora floja */
const MIN_WEEKS = 4, MIN_TURNS = 20;

export interface SlowSlot { day: number; am: boolean; from: string; to: string; /** % del horario que se ocupó */ busy: number; label: string }
export interface SlowResult { ready: boolean; slots: SlowSlot[] }

const hh = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const overlap = (s: number, e: number, a: number, b: number) => Math.max(0, Math.min(e, b) - Math.max(s, a));

/** bookings: las últimas semanas, hasta ayer. Los bloqueos (feriado, vacaciones) no cuentan como horario libre. */
export function slowSlots(agenda: AgendaConfig, bookings: Booking[], today: string): SlowResult {
  const since = addDays(today, -SLOW_WEEKS * 7);
  const list = bookings.filter((b) => b.dateKey >= since && b.dateKey < today);
  const turns = list.filter((b) => b.kind === 'booking' && b.status !== 'CANCELLED' && b.status !== 'AWAITING_PAYMENT');
  const first = turns.reduce((m, b) => (b.dateKey < m ? b.dateKey : m), today);
  if (turns.length < MIN_TURNS || first > addDays(today, -MIN_WEEKS * 7)) return { ready: false, slots: [] };
  const staff = agenda.staff.filter((s) => s.active !== false);
  const halves: { day: number; am: boolean; open: number; used: number; from: number; to: number }[] = [];
  for (let day = 0; day < 7; day++) for (const am of [true, false]) {
    const [lo, hi] = am ? [0, 780] : [780, 1440];
    halves.push({ day, am, open: 0, used: 0, from: hi, to: lo });
  }
  // Día por día desde el primer turno: así una semana cerrada no parece floja
  for (let k = first; k < today; k = addDays(k, 1)) {
    const d = weekday(k), day = list.filter((b) => b.dateKey === k);
    for (const h of halves.filter((x) => x.day === d)) {
      const [lo, hi] = h.am ? [0, 780] : [780, 1440];
      for (const s of staff) for (const r of staffRanges(s.hours?.[d])) {
        const a = Math.max(r.s, lo), z = Math.min(r.e, hi);
        if (z <= a) continue;
        const off = day.filter((b) => b.kind === 'block' && (b.staffId === s.id || b.staffId === 'ALL')).reduce((n, b) => n + overlap(b.startMin, b.endMin, a, z), 0);
        h.open += Math.max(0, z - a - off);
        h.used += turns.filter((b) => b.dateKey === k && b.staffId === s.id).reduce((n, b) => n + overlap(b.startMin, b.endMin, a, z), 0);
        h.from = Math.min(h.from, a); h.to = Math.max(h.to, z);
      }
    }
  }
  const real = halves.filter((h) => h.open >= 120 * MIN_WEEKS);
  const open = real.reduce((n, h) => n + h.open, 0);
  if (real.length < 3 || !open) return { ready: true, slots: [] };
  const avg = real.reduce((n, h) => n + h.used, 0) / open;
  const slots = real.map((h) => ({ h, p: h.used / h.open })).filter((x) => x.p < 0.4 && x.p < avg * 0.6).sort((a, b) => a.p - b.p).slice(0, 3)
    .map(({ h, p }) => ({ day: h.day, am: h.am, from: hh(h.from), to: hh(h.to), busy: Math.round(p * 100), label: `${WEEKDAYS[h.day]} a la ${h.am ? 'mañana' : 'tarde'}` }));
  return { ready: true, slots };
}

/** Esa hora floja ya tiene un precio propio */
export const covered = (rates: AgendaRate[], s: SlowSlot) => rates.some((r) => r.value < 0 && r.days.includes(s.day) && r.from < (s.to === '00:00' ? '24:00' : s.to) && (r.to === '00:00' ? '24:00' : r.to) > s.from);
export const rateOf = (s: SlowSlot, pct = 15): AgendaRate => ({ id: newId(), name: `Promo ${s.label}`, days: [s.day], from: s.from, to: s.to, mode: 'percent', value: -pct });
/** Prender o apagar sin perder lo cargado: apagado, los precios quedan guardados pero no los usa nadie (página, nube ni bot) */
export const setRatesOn = (a: AgendaConfig, on: boolean): AgendaConfig => (on
  ? { ...a, rates: a.rates?.length ? a.rates : a.ratesOff || [], ratesOff: [] }
  : { ...a, rates: [], ratesOff: a.rates?.length ? a.rates : a.ratesOff || [] });
