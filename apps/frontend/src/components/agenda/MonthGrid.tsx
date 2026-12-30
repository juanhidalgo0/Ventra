import { addDays, occupies, weekday, type AgendaConfig, type Booking } from '../../services/agenda';
import { FillBar, occupancy } from './turnLook';

const NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
/** Los días que muestra el mes: semanas enteras, de lunes a domingo */
export function monthDays(day: string) {
  const first = `${day.slice(0, 8)}01`, start = addDays(first, -((weekday(first) + 6) % 7));
  const out = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  return out[35].slice(0, 7) === day.slice(0, 7) ? out : out.slice(0, out[28].slice(0, 7) === day.slice(0, 7) ? 35 : 28);
}

/** El mes: cuántos turnos hay por día y qué tan lleno está. Tocar un día lo abre. */
export default function MonthGrid({ day, today, agenda, bookings, staffId, onDay }: { day: string; today: string; agenda: AgendaConfig; bookings: Booking[]; staffId: string; onDay: (k: string) => void }) {
  const days = monthDays(day);
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
      <div className="grid grid-cols-7 border-b border-slate-200">{NAMES.map((n) => <span key={n} className="py-2 text-center text-chico font-semibold text-slate-500">{n}</span>)}</div>
      <div className="grid grid-cols-7">
        {days.map((k, i) => {
          const list = bookings.filter((b) => b.dateKey === k && b.kind === 'booking' && occupies(b) && (staffId === 'ALL' || b.staffId === staffId));
          const pct = occupancy(agenda, k, bookings, staffId), out = k.slice(0, 7) !== day.slice(0, 7), n = list.length;
          return (
            <button key={k} onClick={() => onDay(k)} aria-label={`${+k.slice(8)}: ${pct === null && !n ? 'cerrado' : `${n} turno${n === 1 ? '' : 's'}`}`}
              className={`ag-press min-w-0 min-h-[64px] md:min-h-[88px] p-1.5 md:p-2.5 text-left border-slate-100 hover:bg-slate-50 flex flex-col ${i % 7 ? 'border-l' : ''} ${i > 6 ? 'border-t' : ''} ${out ? 'opacity-45' : ''}`}>
              <span className={`inline-flex items-center justify-center min-w-[28px] h-7 px-1 rounded-lg text-medio font-bold tabular-nums self-start ${k === today ? 'bg-rose-600 text-white' : 'text-slate-900'}`}>{+k.slice(8)}</span>
              {pct === null && !n ? <span className="mt-auto text-chico text-slate-400 truncate"><span className="md:hidden">—</span><span className="hidden md:inline">Cerrado</span></span> : (
                <span className="mt-auto block"><span className={`block text-chico truncate ${n ? 'font-semibold text-slate-700' : 'text-slate-400'}`}><span className="md:hidden">{n || '·'}</span><span className="hidden md:inline">{n ? `${n} turno${n === 1 ? '' : 's'}` : k < today ? 'Sin turnos' : 'Libre'}</span></span><FillBar pct={pct} /></span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
