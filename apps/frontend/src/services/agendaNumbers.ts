import { addDays, bookingRevenue, clientKeyOf, staffRanges, weekday, type AgendaConfig, type Booking } from './agendaCore';

/** Números de la agenda que se entienden solos: cómo va el mes, cuándo viene la gente y logros */

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export interface Totals { money: number; turns: number; fresh: number; noShows: number; ticket: number }
export interface Phrase { text: string; tone: 'good' | 'bad' | 'info'; hint?: string }
export interface Milestone { label: string; value: number; story: string }
export interface AgendaNumbers {
  monthName: string; prevName: string;
  now: Totals; prev: Totals;
  /** Turnos por día de la semana (0 = domingo) y hora, en las últimas semanas */
  heat: number[][]; heatWeeks: number; open: boolean[][];
  phrases: Phrase[];
  services: { name: string; turns: number; money: number }[];
  staff: { id: string; name: string; turns: number; money: number }[];
  /** Logro alcanzado más alto y el próximo */
  reached: Milestone | null; next: { label: string; left: number } | null;
  totalTurns: number; totalClients: number;
}

const isTurn = (b: Booking) => b.kind === 'booking' && b.status !== 'CANCELLED';
const served = (b: Booking) => b.kind === 'booking' && (b.status === 'DONE' || !!b.payment);
const firstOf = (k: string) => `${k.slice(0, 7)}-01`;
const prevMonthKey = (k: string) => { const [y, m] = k.split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`; };
const lastDay = (first: string) => { const [y, m] = first.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const pct = (a: number, b: number) => Math.round(((a - b) / b) * 100);

function totals(list: Booking[], from: string, to: string, firstSeen: Map<string, string>): Totals {
  const inRange = list.filter((b) => b.dateKey >= from && b.dateKey <= to);
  const done = inRange.filter(served);
  const money = done.reduce((s, b) => s + bookingRevenue(b), 0);
  let fresh = 0;
  for (const [, d] of firstSeen) if (d >= from && d <= to) fresh++;
  return { money, turns: done.length, fresh, noShows: inRange.filter((b) => b.kind === 'booking' && b.status === 'NO_SHOW').length, ticket: done.length ? Math.round(money / done.length) : 0 };
}

const joinY = (l: string[]) => (l.length < 2 ? l[0] || '' : `${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}`);

/**
 * list: turnos de los últimos 90 días (o más) hasta hoy. clients: la ficha de clientes (visitas y primera visita),
 * para los logros de toda la historia. today: día de hoy (AAAA-MM-DD).
 * Lo que no alcanza a decir algo con datos (pocos turnos) no se dice.
 */
export function agendaNumbers(list: Booking[], today: string, agenda?: AgendaConfig | null, clients?: { key: string; firstDate?: string; visits?: number }[] | null): AgendaNumbers {
  const turns = list.filter((b) => isTurn(b) && b.dateKey <= today);
  // Cuándo vino cada cliente por primera vez (con lo que hay cargado)
  const firstSeen = new Map<string, string>();
  // (con la ficha de clientes, la primera visita de verdad; si no, la primera en lo cargado)
  if (clients?.length) { for (const c of clients) if (c.firstDate) firstSeen.set(c.key, c.firstDate); }
  else for (const b of turns) { if (!served(b)) continue; const k = clientKeyOf(b); if (!k) continue; const d = firstSeen.get(k); if (!d || b.dateKey < d) firstSeen.set(k, b.dateKey); }

  // El mes hasta hoy contra el mes pasado hasta el mismo día
  const first = firstOf(today), pFirst = prevMonthKey(today);
  const day = Math.min(+today.slice(8), lastDay(pFirst));
  const now = totals(turns, first, today, firstSeen);
  const prev = totals(turns, pFirst, `${pFirst.slice(0, 8)}${String(day).padStart(2, '0')}`, firstSeen);
  const monthName = MONTHS[+today.slice(5, 7) - 1], prevName = MONTHS[+pFirst.slice(5, 7) - 1];

  // Mapa de calor: últimas 12 semanas, sin contar hoy
  const heatWeeks = 12, since = addDays(today, -heatWeeks * 7);
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  const recent = turns.filter((b) => b.dateKey >= since && b.dateKey < today);
  for (const b of recent) heat[weekday(b.dateKey)][Math.min(23, Math.floor(b.startMin / 60))]++;
  // Horas en que se atiende (de los horarios del equipo); sin horarios, las que tuvieron turnos
  const open = Array.from({ length: 7 }, () => Array(24).fill(false) as boolean[]);
  const staff = (agenda?.staff || []).filter((s) => s.active !== false);
  for (let d = 0; d < 7; d++) for (const s of staff) for (const r of staffRanges(s.hours?.[d])) for (let h = Math.floor(r.s / 60); h < Math.ceil(r.e / 60) && h < 24; h++) open[d][h] = true;
  if (!open.some((r) => r.some(Boolean))) for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) open[d][h] = heat[d][h] > 0;

  const phrases: Phrase[] = [];
  // 1. Cómo va el mes
  if (prev.money > 0 && now.money > 0 && day >= 3) {
    const p = pct(now.money, prev.money);
    if (Math.abs(p) < 5) phrases.push({ tone: 'info', text: `Vas parejo con ${prevName}: ${monthName} viene igual a esta altura del mes.` });
    else if (p > 0) phrases.push({ tone: 'good', text: `Vas ${p} % arriba de ${prevName} a esta altura del mes.` });
    else phrases.push({ tone: 'bad', text: `Vas ${-p} % abajo de ${prevName} a esta altura del mes.`, hint: 'Mandales un mensaje a los que les toca volver o compartí tus huecos libres.' });
  }
  // 2. Días fuertes
  const byDay = heat.map((r, d) => ({ d, n: r.reduce((a, b) => a + b, 0) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  if (recent.length >= 15 && byDay.length >= 3) {
    const top = byDay.filter((x) => x.n >= byDay[0].n * 0.85).slice(0, 2).sort((a, b) => ((a.d + 6) % 7) - ((b.d + 6) % 7)).map((x) => WEEKDAYS[x.d]);
    phrases.push({ tone: 'info', text: top.length > 1 ? `Tus días fuertes son ${joinY(top)}.` : `Tu día más fuerte es el ${top[0]}.` });
  }
  // 3. Horas pico: la franja de 3 horas con más turnos
  if (recent.length >= 15) {
    const byHour = Array.from({ length: 24 }, (_, h) => heat.reduce((s, r) => s + r[h], 0));
    let best = -1, at = 0;
    for (let h = 0; h <= 21; h++) { const n = byHour[h] + byHour[h + 1] + byHour[h + 2]; if (n > best) { best = n; at = h; } }
    const share = Math.round((best / recent.length) * 100);
    if (share >= 30) phrases.push({ tone: 'info', text: `El ${share} % de tus turnos es entre las ${at} y las ${at + 3}.` });
  }
  // 4. El momento más flojo (mañana o tarde de un día en que se atiende)
  if (recent.length >= 20) {
    const halves: { d: number; am: boolean; n: number; hours: number }[] = [];
    for (let d = 0; d < 7; d++) for (const am of [true, false]) {
      let n = 0, hours = 0;
      for (let h = am ? 0 : 13; h < (am ? 13 : 24); h++) if (open[d][h]) { hours++; n += heat[d][h]; }
      if (hours >= 2) halves.push({ d, am, n: n / hours, hours });
    }
    if (halves.length >= 4) {
      const avg = halves.reduce((s, x) => s + x.n, 0) / halves.length;
      const low = [...halves].sort((a, b) => a.n - b.n)[0];
      if (low.n < avg * 0.4) phrases.push({ tone: 'bad', text: `El ${WEEKDAYS[low.d]} a la ${low.am ? 'mañana' : 'tarde'} casi no viene nadie.`, hint: 'Buen momento para un precio especial o para avisar que hay lugar.' });
    }
  }
  // 5. Clientes nuevos y faltas
  if (prev.fresh > 0 && now.fresh > prev.fresh) phrases.push({ tone: 'good', text: `Ya llegaron ${now.fresh} clientes nuevos este mes, más que en todo ${prevName} hasta el mismo día.` });
  else if (now.fresh >= 3) phrases.push({ tone: 'good', text: `Este mes llegaron ${now.fresh} clientes nuevos.` });
  if (now.noShows >= 3 && now.turns > 0 && now.noShows / (now.turns + now.noShows) >= 0.1) phrases.push({ tone: 'bad', text: `Este mes faltaron ${now.noShows} veces.`, hint: 'Probá pedir seña o mandar el recordatorio más cerca del turno.' });
  // 6. Ticket promedio
  if (prev.ticket > 0 && now.turns >= 5) { const p = pct(now.ticket, prev.ticket); if (p >= 8) phrases.push({ tone: 'good', text: `Cada turno te deja ${p} % más que en ${prevName}.` }); }

  // Servicios y profesionales del mes
  const svc = new Map<string, { name: string; turns: number; money: number }>();
  const stf = new Map<string, { id: string; name: string; turns: number; money: number }>();
  for (const b of turns.filter((x) => served(x) && x.dateKey >= first)) {
    const s = svc.get(b.serviceName || '?') || { name: b.serviceName || 'Otro', turns: 0, money: 0 };
    s.turns++; s.money += bookingRevenue(b); svc.set(s.name, s);
    if (b.staffId && b.staffId !== 'ALL') { const t = stf.get(b.staffId) || { id: b.staffId, name: b.staffName || '', turns: 0, money: 0 }; t.turns++; t.money += bookingRevenue(b); stf.set(b.staffId, t); }
  }

  // Logros: turnos atendidos y clientes distintos desde que usa la agenda
  const totalTurns = clients?.length ? clients.reduce((s, c) => s + (Number(c.visits) || 0), 0) : turns.filter(served).length;
  const totalClients = clients?.length ? clients.filter((c) => (Number(c.visits) || 0) > 0).length : firstSeen.size;
  const steps = [50, 100, 250, 500, 1000, 2000, 3000, 5000, 7500, 10000, 15000, 20000];
  const cSteps = [25, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000];
  const hitT = steps.filter((n) => totalTurns >= n).pop(), hitC = cSteps.filter((n) => totalClients >= n).pop();
  let reached: Milestone | null = null;
  if (hitT) reached = { label: `${hitT.toLocaleString('es-AR')} turnos atendidos`, value: hitT, story: `¡${hitT.toLocaleString('es-AR')} turnos!` };
  else if (hitC) reached = { label: `${hitC.toLocaleString('es-AR')} clientes distintos`, value: hitC, story: `¡${hitC.toLocaleString('es-AR')} clientes!` };
  const nT = steps.find((n) => totalTurns < n);
  const next = nT ? { label: `${nT.toLocaleString('es-AR')} turnos atendidos`, left: nT - totalTurns } : null;

  return {
    monthName, prevName, now, prev, heat, heatWeeks, open, phrases,
    services: [...svc.values()].sort((a, b) => b.money - a.money).slice(0, 5),
    staff: [...stf.values()].sort((a, b) => b.money - a.money),
    reached, next, totalTurns, totalClients,
  };
}
