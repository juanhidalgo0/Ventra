import { CalendarPlus, UserRound, Wallet } from 'lucide-react';
import { clashIds, depositPaid, hhmm, occupies, paidInFull, staffRanges, weekday, withSpill, type AgendaConfig, type Booking } from '../../services/agenda';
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
  const due = turnos.filter((b) => !b.payment && !paidInFull(b) && b.status !== 'AWAITING_PAYMENT').reduce((s, b) => s + Math.max(0, (Number(b.price) || 0) - depositPaid(b)), 0);
  const tile = 'bg-white px-3 py-2 lg:px-4 lg:py-2.5 text-left min-w-0 flex gap-3 items-center transition-colors';
  const disc = 'w-9 h-9 rounded-xl shrink-0 items-center justify-center';
  const pct = got + due > 0 ? Math.round((got / (got + due)) * 100) : 0;
  const tag = 'block text-chico text-slate-500 truncate';
  const main = 'block text-medio lg:text-grande leading-tight font-bold text-slate-900 truncate tabular-nums';
  const shown = next || live[0];
  return (
    <div data-tour="agenda-resumen" className={`grid gap-px bg-slate-200/80 rounded-2xl border border-slate-200/80 overflow-hidden ${showMoney ? 'grid-cols-3' : 'grid-cols-2'}`}>
      <button disabled={!shown} onClick={() => shown && onOpen(shown)} className={`${tile} ${shown ? 'hover:bg-rose-50/60' : ''}`}>
        <span className={`${disc} hidden sm:flex bg-rose-600 text-white`}><UserRound className="w-5 h-5" /></span>
        <span className="min-w-0">
          <span className={tag}>{next ? `Próximo, ${next.startMin - nowMin > 0 ? inTime(next.startMin - nowMin) : 'ahora'}` : shown ? 'Atendiendo ahora' : 'Próximo'}</span>
          <span className={main}>{shown ? `${hhmm(shown.startMin)} ${shown.customerName || 'Cliente'}` : 'No queda nadie'}</span>
          {shown && <span className={`${tag} truncate hidden sm:block`}>{shown.serviceName}{showStaff && shown.staffName ? ` · ${shown.staffName}` : ''}</span>}
        </span>
      </button>
      <button disabled={!gaps.length} onClick={() => gaps[0] && onNew({ day: today, staffId: gaps[0].staffId, start: gaps[0].s })} className={`${tile} ${gaps.length ? 'hover:bg-rose-50/60' : ''}`}>
        <span className={`${disc} hidden sm:flex bg-sky-50 text-sky-700`}><CalendarPlus className="w-5 h-5" /></span>
        <span className="min-w-0">
          <span className={tag}>Lugar libre hoy</span>
          <span className={main}>{gaps.length ? `${hhmm(gaps[0].s)} a ${hhmm(gaps[0].e % 1440)}` : 'Completo'}</span>
          {gaps.length > 0 && <span className={`${tag} truncate hidden sm:block`}>{showStaff ? `${gaps[0].name}` : 'Tocá para dar un turno'}{gaps.length > 1 ? `${showStaff ? ',' : ''} y ${gaps.length - 1} rato${gaps.length > 2 ? 's' : ''} más` : ''}</span>}
        </span>
      </button>
      {showMoney && (
        <div className={tile}>
          <span className={`${disc} hidden sm:flex bg-amber-50 text-amber-700`}><Wallet className="w-5 h-5" /></span>
          <span className="min-w-0 flex-1">
            <span className={tag}>Falta cobrar hoy</span>
            <span className={main}>{money(due)}</span>
            <span className="hidden sm:block mt-0.5 h-1 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></span>
            <span className={`${tag} truncate hidden sm:block`}>Ya cobrado: {money(got)}</span>
          </span>
        </div>
      )}
    </div>
  );
}
