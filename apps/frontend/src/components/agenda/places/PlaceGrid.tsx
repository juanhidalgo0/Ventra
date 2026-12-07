import { useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import {
  addDays, canDo, clashIds, depositPaid, effService, hhmm, localNow, occupies, paidInFull, staffRanges, weekday, withSpill,
  type AgendaConfig, type AgendaStaff, type Booking,
} from '../../../services/agenda';
import { money } from '../../mobile/ui';

/** Horario de una cancha ese día; lo que cierra después de medianoche va al final (1440 en adelante). */
const rangesOf = (agenda: AgendaConfig, st: AgendaStaff, day: string) => {
  const today = staffRanges(st.hours?.[weekday(day)]);
  const late = withSpill(agenda, st, weekday(addDays(day, 1)), []).map((r) => ({ s: r.s + 1440, e: r.e + 1440 }));
  return [...today, ...late];
};

/**
 * La planilla del día: una columna por cancha. Tocar un rato libre carga un turno ahí.
 * Verde = pagado, celeste = señado, naranja = falta cobrar.
 */
export default function PlaceGrid({ agenda, day, bookings, nowMin, loading, onOpen, onNew }: {
  agenda: AgendaConfig; day: string; bookings: Booking[]; nowMin: number; loading: boolean;
  onOpen: (b: Booking) => void; onNew: (at: { day: string; staffId: string; start: number }) => void;
}) {
  const courts = agenda.staff.filter((s) => s.active !== false);
  const isToday = day === localNow().dateKey;
  const next = addDays(day, 1);
  const { first, last, spill } = useMemo(() => {
    let f = 1440, l = 0, sp = 0;
    for (const c of courts) for (const r of rangesOf(agenda, c, day)) { f = Math.min(f, r.s); l = Math.max(l, r.e); if (r.e > 1440) sp = Math.max(sp, r.e - 1440); }
    // La madrugada de hoy se ve en la planilla de ayer
    const early = courts.some((c) => withSpill(agenda, c, weekday(day), []).length);
    for (const b of bookings) if (b.dateKey === day && b.kind === 'booking' && occupies(b) && !(early && b.startMin < 360)) { f = Math.min(f, b.startMin); l = Math.max(l, b.endMin); }
    if (f >= l) { f = 9 * 60; l = 22 * 60; }
    return { first: Math.floor(f / 60) * 60, last: Math.ceil(l / 60) * 60, spill: sp };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agenda, day, bookings]);

  const step = Math.max(30, Number(agenda.slotStepMin) || 60);
  const items = bookings
    .filter((b) => b.status !== 'CANCELLED' && (b.dateKey === day || (b.dateKey === next && b.startMin < spill && b.kind === 'booking')))
    .map((b) => { const add = b.dateKey === next ? 1440 : 0; return { b, s: b.startMin + add, e: b.endMin + add }; })
    .filter((x) => x.e > first && x.s < last);
  const hours = Array.from({ length: (last - first) / 60 }, (_, i) => first / 60 + i);
  const label = (m: number) => hhmm(m % 1440);
  const cols = { gridTemplateColumns: `56px repeat(${courts.length}, minmax(116px, 1fr))` };

  const tone = (b: Booking) => (b.status === 'NO_SHOW' ? 'bg-slate-100 border-slate-300 text-slate-500'
    : b.status === 'PENDING' || b.status === 'AWAITING_PAYMENT' ? 'bg-white border-amber-400 border-dashed text-slate-700'
      : b.payment || paidInFull(b) ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
        : depositPaid(b) ? 'bg-sky-50 border-sky-500 text-sky-950' : 'bg-amber-50 border-amber-500 text-amber-950');

  return (
    <div className="space-y-2">
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-auto max-h-[72vh] relative">
        <div style={{ minWidth: 56 + courts.length * 116 }}>
          <div className="grid sticky top-0 z-20 bg-white border-b border-slate-200" style={cols}>
            <span className="sticky left-0 bg-white z-10" />
            {courts.map((c) => {
              const detail = c.role || (c.uses?.length ? `Junta ${c.uses.map((id) => agenda.staff.find((x) => x.id === id)?.name).filter(Boolean).join(' y ')}` : c.roof ? 'Techada' : '');
              return (
                <div key={c.id} className="px-2 py-2.5 border-l border-slate-100 min-w-0">
                  <p className="text-medio font-bold text-slate-900 truncate">{c.name}</p>
                  {detail && <p className="text-nota text-slate-500 truncate" title={detail}>{detail}</p>}
                </div>
              );
            })}
          </div>
          <div className="grid relative" style={{ ...cols, height: last - first }}>
            <div className="sticky left-0 bg-white z-10">
              {hours.map((h, i) => <span key={h} className="absolute right-2 text-chico text-slate-500 tabular-nums" style={{ top: i * 60 + 3 }}>{label(h * 60)}</span>)}
            </div>
            {courts.map((c) => {
              const ids = clashIds(agenda, c.id);
              const mine = items.filter((x) => x.b.staffId === c.id || x.b.staffId === 'ALL');
              // La ocupa otra cancha con la que comparte el piso
              const shared = items.filter((x) => x.b.staffId !== c.id && ids.includes(x.b.staffId) && occupies(x.b));
              const open = rangesOf(agenda, c, day);
              const taken = [...mine.filter((x) => occupies(x.b)), ...shared];
              const svc = agenda.services.find((s) => s.active !== false && canDo(c, s));
              const free: { t: number; dur: number }[] = [];
              for (const r of open) for (let t = r.s; t < r.e; t += step) {
                const dur = Math.min(step, r.e - t);
                if (isToday && t + dur <= nowMin) continue;
                if (!taken.some((x) => t < x.e && x.s < t + dur)) free.push({ t, dur });
              }
              return (
                <div key={c.id} className="relative border-l border-slate-100 bg-slate-100/70">
                  {open.map((r) => <span key={r.s} className="absolute inset-x-0 bg-white" style={{ top: r.s - first, height: r.e - r.s }} />)}
                  {hours.map((h, i) => <span key={h} className="absolute inset-x-0 border-t border-slate-100" style={{ top: i * 60 }} />)}
                  {svc && free.map(({ t, dur }) => {
                    const at = { dateKey: t >= 1440 ? next : day, startMin: t % 1440 };
                    const p = effService(agenda, svc, at).price;
                    return (
                      <button key={t} onClick={() => onNew({ day: at.dateKey, staffId: c.id, start: at.startMin })} aria-label={`Cargar un turno en ${c.name} a las ${label(t)}`}
                        className="group absolute inset-x-1 rounded-lg text-left px-2 text-chico font-semibold text-slate-400 hover:bg-rose-50 hover:text-rose-700 focus-visible:bg-rose-50 focus-visible:text-rose-700"
                        style={{ top: t - first + 1, height: dur - 2 }}>
                        Libre<span className="hidden group-hover:inline group-focus-visible:inline">{p ? ` · ${money(p)}` : `, ${label(t)}`}</span>
                      </button>
                    );
                  })}
                  {shared.map((x) => (
                    <button key={'s' + x.b.id} onClick={() => onOpen(x.b)} className="absolute inset-x-1 rounded-lg px-2 pt-1.5 text-left text-nota text-slate-600 bg-slate-200/80 overflow-hidden flex items-start" style={{ top: x.s - first + 1, height: x.e - x.s - 2 }}>
                      Ocupada por {x.b.staffName || 'otra cancha'}
                    </button>
                  ))}
                  {mine.map(({ b, s, e }) => {
                    const top = Math.max(s, first) - first + 1, h = Math.max(24, Math.min(e, last) - Math.max(s, first) - 2);
                    if (b.kind === 'block') return (
                      <button key={b.id} onClick={() => onOpen(b)} className="absolute inset-x-1 rounded-lg bg-slate-200 text-chico font-semibold text-slate-600 px-2 pt-1.5 text-left overflow-hidden z-[2] flex items-start" style={{ top, height: h }}>{b.reason || 'Bloqueado'}</button>
                    );
                    return (
                      <button key={b.id} onClick={() => onOpen(b)} className={`absolute inset-x-1 rounded-lg border-l-4 px-2 py-1 text-left overflow-hidden z-[3] hover:brightness-95 flex flex-col justify-start ${tone(b)}`} style={{ top, height: h }} title={`${label(s)} a ${label(e)} · ${b.customerName} · ${b.serviceName}`}>
                        <span className="block w-full text-cuerpo font-bold leading-tight truncate">{b.customerName}</span>
                        {h > 38 && <span className="block w-full text-chico leading-tight truncate opacity-85">{label(s)} a {label(e)}{b.seriesId ? ' · fijo' : ''}</span>}
                        {h > 54 && b.price ? <span className="block w-full text-chico leading-tight truncate opacity-85">{b.payment || paidInFull(b) ? 'Pagado' : depositPaid(b) ? `Debe ${money(b.price - depositPaid(b))}` : money(b.price)}</span> : null}
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {isToday && nowMin > first && nowMin < last && (
              <span className="absolute inset-x-0 z-[2] pointer-events-none" style={{ top: nowMin - first }}><span className="block h-0.5 bg-rose-500 ml-[56px]" /></span>
            )}
            {loading && <div className="absolute inset-0 bg-white/60 flex items-start pt-24 justify-center z-[8]"><Loader2 className="w-6 h-6 text-rose-600 animate-spin" /></div>}
          </div>
        </div>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-chico text-slate-500 px-1">
        {[['bg-emerald-500', 'Pagado'], ['bg-sky-500', 'Señado'], ['bg-amber-500', 'Falta cobrar']].map(([c, t]) => <span key={t} className="flex items-center gap-1.5"><span className={`w-2.5 h-2.5 rounded-sm ${c}`} /> {t}</span>)}
        <span>Tocá un “Libre” para cargar un turno.</span>
      </p>
    </div>
  );
}
