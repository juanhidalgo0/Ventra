import { depositPaid, dueOf, hhmm, localNow, paidInFull, prizeWord, staffRanges, weekday, withSpill, type AgendaConfig, type Booking } from '../../services/agenda';
import { money } from '../mobile/ui';

/** Cómo se ve un turno en cualquier vista de la agenda: el color dice con quién es y las palabras dicen cómo está. */

export type TurnTone = 'gift' | 'live' | 'done' | 'owe' | 'off' | 'wait' | 'next';

export const isLive = (b: Booking, today: string, nowMin: number) => b.kind === 'booking' && b.dateKey === today && b.startMin <= nowMin && nowMin < b.endMin && (b.status === 'CONFIRMED' || b.status === 'PENDING') && !b.payment;

/** El estado en palabras. `showMoney` apagado: quien mira no tiene permiso para ver la plata */
export function turnState(b: Booking, nowMin: number, showMoney = true): { tone: TurnTone; text: string } {
  const today = localNow().dateKey;
  const due = dueOf(b), live = isLive(b, today, nowMin);
  const over = b.dateKey < today || (b.dateKey === today && b.endMin <= nowMin);
  if (b.status === 'CANCELLED') return { tone: 'off', text: 'Cancelado' };
  if (b.status === 'NO_SHOW') return { tone: 'off', text: 'No vino' };
  if (b.status === 'AWAITING_PAYMENT') return { tone: 'wait', text: 'Esperando el pago' };
  if (b.loyalty && !b.payment && b.status !== 'DONE') {
    const text = due <= 0 ? 'Gratis, no cobrar' : showMoney ? `Premio, cobrar ${money(due)}` : `Va ${prizeWord(b.loyalty.percent)}`;
    return { tone: 'gift', text: b.status === 'PENDING' ? `Por confirmar · ${text}` : text };
  }
  if (b.status === 'PENDING') return { tone: 'wait', text: 'Por confirmar' };
  if (b.status === 'DONE' && b.loyalty && due <= 0) return { tone: 'done', text: 'Usó su premio' };
  if (b.payment || paidInFull(b)) return { tone: live ? 'live' : b.status === 'DONE' || b.payment ? 'done' : 'next', text: 'Pagó' };
  if (b.status === 'DONE') return due > 0 ? { tone: 'owe', text: showMoney ? `Debe ${money(due)}` : 'Falta cobrar' } : { tone: 'done', text: 'Atendido' };
  if (live) return { tone: 'live', text: b.arrivedAt ? 'En curso' : 'Es ahora' };
  if (over) return { tone: 'owe', text: due > 0 && showMoney ? `¿Vino? Falta ${money(due)}` : '¿Vino?' };
  if (depositPaid(b)) return { tone: 'next', text: showMoney ? `Dejó seña, debe ${money(due)}` : 'Dejó seña' };
  if (b.arrivedAt) return { tone: 'next', text: 'Ya llegó' };
  return { tone: 'next', text: showMoney && due > 0 ? money(due) : 'Confirmado' };
}

/** Para lugares angostos: lo mínimo */
export const shortState = (b: Booking, s: { tone: TurnTone; text: string }) => (s.tone === 'gift' ? (dueOf(b) <= 0 ? 'Gratis' : 'Con premio') : s.text.startsWith('¿Vino?') ? '¿Vino?' : s.text.startsWith('Dejó seña') ? 'Dejó seña' : s.text);

/** Lo que conviene saber de ese cliente, en palabras cortas */
export const turnExtras = (b: Booking) => [
  b.phoneVerified === false && 'número sin confirmar',
  b.firstTime && 'primera vez', b.seriesId && 'fijo', (b.customerNote || b.visitNote) && 'con nota', b.staffPicked && b.staffName && `pidió a ${b.staffName}`,
].filter(Boolean) as string[];

/** Fondo y letra del talón (los colores de base cambian solos en modo oscuro) */
export function turnStyle(tone: TurnTone, color: string): React.CSSProperties {
  const base = 'var(--ag-base, #fff)';
  if (tone === 'gift') return { background: '#F6D34E', color: '#33240A' };
  if (tone === 'live') return { background: `color-mix(in srgb, ${color} 80%, #000)`, color: '#fff' };
  if (tone === 'done') return { background: 'var(--ag-sand, #F4EDE3)', color: 'var(--ag-done, #5F564C)' };
  if (tone === 'off') return { background: base, color: 'var(--ag-done, #5F564C)', boxShadow: 'inset 0 0 0 1px var(--ag-sand-line, #DDD2C3)' };
  if (tone === 'wait') return { background: base, color: 'var(--ag-ink, #0f172a)', boxShadow: `inset 0 0 0 2px ${color}` };
  return { background: `color-mix(in srgb, ${color} 17%, ${base})`, color: 'var(--ag-ink, #0f172a)' };
}
/** Color de la línea del estado */
export const stateColor = (tone: TurnTone, color: string) => (tone === 'owe' ? 'var(--ag-owe, #B3261E)' : tone === 'next' || tone === 'wait' ? `color-mix(in srgb, ${color} 55%, var(--ag-ink, #0f172a))` : 'inherit');

/** "2 h 15" / "45 min" */
export const span = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);

/** Cuánto del horario de atención está dado ese día (0 a 100). `null`: ese día no atiende nadie */
export function occupancy(agenda: AgendaConfig, dateKey: string, bookings: Booking[], staffId?: string) {
  const staff = agenda.staff.filter((s) => s.active !== false && (!staffId || staffId === 'ALL' || s.id === staffId));
  let open = 0, used = 0;
  for (const s of staff) {
    const ranges = withSpill(agenda, s, weekday(dateKey), staffRanges(s.hours?.[weekday(dateKey)]));
    const cut = (b: Booking) => ranges.reduce((n, r) => n + Math.max(0, Math.min(r.e, b.endMin) - Math.max(r.s, b.startMin)), 0);
    const mine = bookings.filter((b) => b.dateKey === dateKey && b.status !== 'CANCELLED' && (b.staffId === s.id || b.staffId === 'ALL'));
    open += Math.max(0, ranges.reduce((n, r) => n + r.e - r.s, 0) - mine.filter((b) => b.kind === 'block').reduce((n, b) => n + cut(b), 0));
    used += mine.filter((b) => b.kind === 'booking').reduce((n, b) => n + cut(b), 0);
  }
  return open > 0 ? Math.min(100, Math.round((used / open) * 100)) : used > 0 ? 100 : null;
}

export function FillBar({ pct, color, onDark }: { pct: number | null; color?: string; onDark?: boolean }) {
  return <span aria-hidden className="block h-1 mt-1.5 rounded-full overflow-hidden" style={{ background: onDark ? 'rgb(255 255 255 / .28)' : 'var(--ag-sand, #EFE6DA)' }}><span className="block h-full rounded-full" style={{ width: `${pct || 0}%`, background: onDark ? '#F6D34E' : color || '#17925F' }} /></span>;
}

/** El talón de un turno en las vistas de lista */
export function TurnTicket({ b, color, nowMin, showMoney, showStaff, notice, onOpen, i = 0, flash }: { b: Booking; color: string; nowMin: number; showMoney: boolean; showStaff: boolean; notice?: React.ReactNode; onOpen: () => void; i?: number; flash?: boolean }) {
  const { tone, text } = turnState(b, nowMin, showMoney);
  const extras = turnExtras(b);
  return (
    <button onClick={onOpen} style={{ '--i': i, ...turnStyle(tone, color), ...(tone === 'off' || tone === 'wait' ? { boxShadow: 'none', background: 'var(--ag-sand, #F4EDE3)' } : {}) } as React.CSSProperties} className={`ag-item ag-ticket w-full min-h-[70px] grid grid-cols-[76px_minmax(0,1fr)] items-center text-left ${flash ? 'ag-flash' : ''}`}>
      <span className="self-stretch grid place-items-center border-r-2 border-dashed" style={{ borderColor: 'color-mix(in srgb, currentColor 26%, transparent)' }}>
        <span className="text-center"><span className="block text-[19px] leading-tight font-bold tabular-nums">{hhmm(b.startMin)}</span><span className="block text-chico opacity-75 tabular-nums">{hhmm(b.endMin)}</span></span>
      </span>
      <span className="min-w-0 px-3.5 py-2.5">
        <span className="flex items-baseline gap-3 min-w-0">
          <span className={`flex-1 min-w-0 truncate text-medio font-bold ${tone === 'off' ? 'line-through' : ''}`}>{b.customerName || 'Cliente'}</span>
          <span className="shrink-0 max-w-[62%] text-right text-cuerpo font-bold tabular-nums" style={{ color: stateColor(tone, color) }}>{text}</span>
        </span>
        <span className="block text-cuerpo truncate">{[b.serviceName, showStaff && b.staffName].filter(Boolean).join(' · ')}</span>
        {extras.length > 0 && <span className="block text-chico opacity-80 truncate first-letter:uppercase">{extras.join(' · ')}</span>}
        {notice}
      </span>
    </button>
  );
}
