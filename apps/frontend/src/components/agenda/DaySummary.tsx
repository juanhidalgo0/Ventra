import { clashIds, depositPaid, dueOf, hhmm, occupies, paidInFull, staffRanges, weekday, withSpill, type AgendaConfig, type Booking } from '../../services/agenda';
import { money } from '../mobile/ui';

/** Ratos libres de hoy, desde ahora: los que alcanzan para el servicio más corto. */
export function gapsToday(agenda: AgendaConfig, dateKey: string, bookings: Booking[], nowMin: number) {
  const active = agenda.services.filter((s) => s.active !== false).map((s) => Number(s.durationMin) || 30);
  const need = active.length ? Math.max(10, Math.min(...active)) : 30;
  const from = Math.ceil(nowMin / 5) * 5;
  const out: { staffId: string; name: string; s: number; e: number }[] = [];
  for (const st of agenda.staff.filter((x) => x.active !== false)) {
    const ids = clashIds(agenda, st.id);
    const busy = bookings.filter((b) => b.dateKey === dateKey && occupies(b) && (b.staffId === 'ALL' || ids.includes(b.staffId))).sort((a, b) => a.startMin - b.startMin);
    for (const r of withSpill(agenda, st, weekday(dateKey), staffRanges(st.hours?.[weekday(dateKey)]))) {
      let t = Math.max(r.s, from);
      for (const b of busy) {
        if (b.endMin <= t || b.startMin >= r.e) continue;
        if (b.startMin - t >= need) out.push({ staffId: st.id, name: st.name, s: t, e: b.startMin });
        t = Math.max(t, b.endMin);
      }
      if (r.e - t >= need) out.push({ staffId: st.id, name: st.name, s: t, e: r.e });
    }
  }
  return out.sort((a, b) => a.s - b.s);
}

const inTime = (m: number) => (m < 60 ? `en ${m} min` : `en ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

/**
 * Lo primero que se mira al abrir la agenda: quién viene ahora, dónde hay lugar y cuánta plata falta cobrar.
 * `bookings` ya viene con los turnos de hoy que corresponden (un barbero, solo los suyos).
 */
export default function DaySummary({ agenda, today, bookings, nowMin, showMoney, showStaff, onOpen, onNew }: {
  agenda: AgendaConfig; today: string; bookings: Booking[]; nowMin: number; showMoney: boolean; showStaff: boolean;
  onOpen: (b: Booking) => void; onNew: (at: { day: string; staffId: string; start: number }) => void;
}) {
  const turnos = bookings.filter((b) => b.kind === 'booking' && occupies(b)).sort((a, b) => a.startMin - b.startMin);
  const next = turnos.find((b) => b.startMin >= nowMin && b.status !== 'DONE');
  const live = turnos.filter((b) => b.startMin <= nowMin && nowMin < b.endMin && b.status !== 'DONE');
  const gaps = gapsToday(agenda, today, bookings, nowMin);
  const paid = (b: Booking) => (b.payment ? Number(b.payment.amount) || 0 : 0) + depositPaid(b);
  const got = bookings.filter((b) => b.kind === 'booking').reduce((s, b) => s + paid(b), 0);
  const due = turnos.filter((b) => !b.payment && !paidInFull(b) && b.status !== 'AWAITING_PAYMENT').reduce((s, b) => s + dueOf(b), 0);
  const left = turnos.filter((b) => b.startMin >= nowMin && b.status !== 'DONE').length;
  const link = 'ag-press min-h-[36px] inline-flex items-center text-left font-semibold text-slate-900 underline underline-offset-[3px] decoration-slate-300 hover:decoration-slate-900';
  const shown = next || live[0];
  const free = shown?.loyalty && dueOf(shown) <= 0 ? ', gratis' : '';
  return (
    <div data-tour="agenda-resumen" className="px-1 flex flex-wrap items-center gap-x-5 text-cuerpo text-slate-600">
      <span className="min-h-[36px] inline-flex items-center">{left ? `${left} turno${left === 1 ? '' : 's'} por delante` : live.length ? 'Atendiendo el último' : turnos.length ? 'No queda nadie por hoy' : 'Hoy no hay turnos'}</span>
      {shown && <button onClick={() => onOpen(shown)} className={`${link} order-last sm:order-none`}>{next ? 'Sigue' : 'Ahora'} {shown.customerName || 'un cliente'}, {next ? `${hhmm(shown.startMin)} (${next.startMin - nowMin > 0 ? inTime(next.startMin - nowMin) : 'ya'})` : `hasta las ${hhmm(shown.endMin)}`}{free}</button>}
      {gaps.length > 0 ? <button onClick={() => onNew({ day: today, staffId: gaps[0].staffId, start: gaps[0].s })} className={`${link} !hidden sm:!inline-flex`}>Hay lugar a las {hhmm(gaps[0].s)}{showStaff ? ` con ${gaps[0].name}` : ''}</button> : agenda.staff.some((s) => staffRanges(s.hours?.[weekday(today)]).some((r) => r.e > nowMin)) && <span>Sin lugar por hoy</span>}
      {showMoney && (due > 0 || got > 0) && <span className="min-h-[36px] inline-flex items-center gap-1 tabular-nums">{due > 0 ? <>Falta cobrar <b className="text-slate-900">{money(due)}</b>{got > 0 && ` · ya entró ${money(got)}`}</> : <>Entró <b className="text-slate-900">{money(got)}</b>, todo cobrado</>}</span>}
    </div>
  );
}
