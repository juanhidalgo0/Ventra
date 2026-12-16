import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCheck, Loader2, Plus } from 'lucide-react';
import { StaffFace, TurnMarks, TurnMarksLegend } from '../agendaUi';
import { noticeSummary } from '../Notices';
import { useFitHeight } from '../useFitHeight';
import { useTurnDrag, whyNoMove } from '../useTurnDrag';
import {
  addDays, canDo, clashIds, depositPaid, dueOf, effService, hhmm, holdLive, localNow, occupies, paidInFull, staffRanges, STAFF_COLORS, weekday, withSpill,
  type AgendaConfig, type AgendaHold, type AgendaStaff, type Booking,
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
/** Tramos libres seguidos (los pedacitos de a un turno, juntos) */
const bandsOf = (free: { t: number; dur: number }[]) => {
  const out: { s: number; e: number }[] = [];
  for (const f of [...free].sort((x, y) => x.t - y.t)) {
    const last = out[out.length - 1];
    if (last && f.t <= last.e) last.e = Math.max(last.e, f.t + f.dur); else out.push({ s: f.t, e: f.t + f.dur });
  }
  return out;
};

export default function PlaceGrid({ agenda, day, bookings, holds = [], selectedId, nowMin, loading, onOpen, onNew, onMove }: {
  agenda: AgendaConfig; day: string; bookings: Booking[]; nowMin: number; loading: boolean;
  /** El turno abierto en el panel: se resalta en la planilla */
  selectedId?: string;
  /** Horarios que un cliente está reservando en la página en este momento */
  holds?: AgendaHold[];
  onOpen: (b: Booking) => void; onNew: (at: { day: string; staffId: string; start: number }) => void;
  /** Soltó el turno en otra hora o con otra persona (`outside`: fuera del horario de atención) */
  onMove?: (b: Booking, to: { day: string; staffId: string; start: number; outside: boolean }) => void;
}) {
  // Canchas: se ve el precio de cada rato libre. Barberos y profesionales: la hora y su color
  const sport = agenda.kind === 'deportes';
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

  // Píxeles por minuto: los que hacen que el día entre entero en la pantalla (hasta que se deja de leer)
  const [scroller, fitH] = useFitHeight<HTMLDivElement>(window.innerWidth < 768 ? 8 : 38, 280);
  const head = useRef<HTMLDivElement>(null);
  const z = Math.max(0.48, Math.min(2.4, fitH ? (fitH - (head.current?.offsetHeight || 56) - 4) / (last - first) : 1));
  const px = (min: number) => `${min * z}px`;
  const step = Math.max(30, Number(agenda.slotStepMin) || 60);
  const items = bookings
    .filter((b) => b.status !== 'CANCELLED' && (b.dateKey === day || (b.dateKey === next && b.startMin < spill && b.kind === 'booking')))
    .map((b) => { const add = b.dateKey === next ? 1440 : 0; return { b, s: b.startMin + add, e: b.endMin + add }; })
    .filter((x) => x.e > first && x.s < last);
  const hours = Array.from({ length: (last - first) / 60 }, (_, i) => first / 60 + i);
  const label = (m: number) => hhmm(m % 1440);
  const cols = { gridTemplateColumns: `3.5rem repeat(${courts.length}, minmax(7.25rem, 1fr))` };

  const { box, drag, startDrag, justDragged } = useTurnDrag({
    first, last, snap: sport ? 30 : Math.max(5, Math.min(15, Number(agenda.slotStepMin) || 15)), why: (b) => (onMove ? whyNoMove(b) : 'Este turno no se puede mover'),
    check: (b, col, start, dur) => {
      const c = courts[col];
      const svc = agenda.services.find((s) => s.id === b.serviceId);
      if (svc && !canDo(c, svc)) return { bad: `${c.name} no hace ${svc.name}`, outside: false };
      const ids = clashIds(agenda, c.id);
      const hit = items.find((x) => x.b.id !== b.id && occupies(x.b) && (x.b.staffId === 'ALL' || ids.includes(x.b.staffId)) && x.s < start + dur && start < x.e);
      if (hit) return { bad: hit.b.kind === 'block' ? 'Horario bloqueado' : `Ocupado por ${hit.b.customerName || 'otro turno'}`, outside: false };
      return { bad: '', outside: !rangesOf(agenda, c, day).some((r) => start >= r.s && start + dur <= r.e) };
    },
    onDrop: (b, col, t, outside) => onMove?.(b, { day: t >= 1440 ? next : day, staffId: courts[col].id, start: t % 1440, outside }),
  });
  // Hoy abre en la hora que es, sin tener que bajar hasta ahí
  useEffect(() => {
    const sc = scroller.current, el = box.current;
    if (loading || !isToday || !sc || !el) return;
    sc.scrollTop = Math.max(0, ((nowMin - 45 - first) / (last - first)) * el.offsetHeight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, loading]);
  const canDrag = (b: Booking) => !!onMove && !whyNoMove(b);
  const openIfClick = (b: Booking) => { if (!justDragged.current) onOpen(b); };

  const tone = (b: Booking) => (b.status === 'NO_SHOW' ? 'bg-slate-100 border-slate-300 text-slate-500'
    : b.status === 'PENDING' || b.status === 'AWAITING_PAYMENT' ? 'bg-white border-amber-400 border-dashed text-slate-700'
      : b.payment || paidInFull(b) ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
        : depositPaid(b) ? 'bg-sky-50 border-sky-500 text-sky-950' : 'bg-amber-50 border-amber-500 text-amber-950');
  // Barberos y profesionales: el turno va del color de quien atiende; si está pagado o por confirmar se dice aparte
  const colorOf = (c: AgendaStaff) => c.color || STAFF_COLORS[Math.max(0, agenda.staff.findIndex((x) => x.id === c.id)) % STAFF_COLORS.length];
  const unsure = (b: Booking) => b.status === 'PENDING' || b.status === 'AWAITING_PAYMENT';
  // Atendiéndose ahora: lleno. Por venir: claro. Ya atendido: apagado. Así de un vistazo se ve dónde va el día.
  const liveNow = (b: Booking, s: number, e: number) => isToday && s <= nowMin && nowMin < e && b.status !== 'DONE' && b.status !== 'NO_SHOW' && !b.payment;
  const ink = (color: string) => `color-mix(in srgb, ${color} 55%, var(--ag-ink, #0f172a))`;
  const look = (b: Booking, color: string, live: boolean): React.CSSProperties => (b.status === 'NO_SHOW'
    ? { background: 'var(--ag-off, #f1f5f9)', borderColor: 'var(--ag-off-line, #cbd5e1)', color: 'var(--ag-done, #64748b)' }
    : unsure(b) ? { background: 'var(--ag-base, #fff)', borderColor: color, borderStyle: 'dashed', color: ink(color) }
      : live ? { background: color, borderColor: color, color: '#fff', boxShadow: `0 4px 14px ${color}55` }
        : b.status === 'DONE' || b.payment ? { background: `linear-gradient(${color}12, ${color}12), var(--ag-base, #fff)`, borderColor: `${color}66`, color: 'var(--ag-done, #475569)' }
          : { background: `linear-gradient(${color}2e, ${color}2e), var(--ag-base, #fff)`, borderColor: color, color: ink(color) });
  const HATCH = 'repeating-linear-gradient(135deg, rgb(100 116 139 / .10) 0 1px, transparent 1px 8px)';
  // Columnas angostas (celular, muchos profesionales): un solo ícono por turno para que se lea el nombre
  const [tight, setTight] = useState(false);
  useEffect(() => {
    const el = scroller.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setTight((el.clientWidth - 56) / Math.max(1, courts.length) < 190));
    ro.observe(el); return () => ro.disconnect();
  }, [courts.length]);

  return (
    <div className="space-y-2">
      <div ref={scroller} data-scroll className="bg-white rounded-2xl border border-slate-200/80 overflow-auto relative" style={fitH ? { maxHeight: fitH } : undefined}>
        <div style={{ minWidth: `${3.5 + courts.length * 7.25}rem` }}>
          <div ref={head} className="grid sticky top-0 z-20 bg-white border-b border-slate-200" style={cols}>
            <span className="sticky left-0 bg-white z-10" />
            {courts.map((c) => {
              const detail = c.role || (c.uses?.length ? `Junta ${c.uses.map((id) => agenda.staff.find((x) => x.id === id)?.name).filter(Boolean).join(' y ')}` : c.roof ? 'Techada' : '');
              return (
                <div key={c.id} className="px-3 py-2 border-l border-slate-100 min-w-0 flex items-center gap-3" style={sport ? undefined : { background: `linear-gradient(${colorOf(c)}14, ${colorOf(c)}14), var(--ag-base, #fff)`, boxShadow: `inset 0 3px 0 ${colorOf(c)}` }}>
                  {!sport && <StaffFace name={c.name} color={colorOf(c)} photoUrl={c.photoUrl} size="w-9 h-9 text-medio" />}
                  <div className="min-w-0">
                  <p className="text-medio font-bold text-slate-900 flex items-center gap-1.5"><span className="truncate">{c.name}</span></p>
                  {detail && <p className="text-nota text-slate-500 truncate" title={detail}>{detail}</p>}
                  {!sport && !detail && <p className="text-chico text-slate-500 truncate">{(() => { const n = items.filter((x) => x.b.staffId === c.id && x.b.kind === 'booking' && occupies(x.b)).length; return n === 1 ? '1 turno' : n ? `${n} turnos` : 'Sin turnos'; })()}</p>}
                  </div>
                </div>
              );
            })}
          </div>
          <div ref={box} className={`grid relative ${drag ? 'cursor-grabbing' : ''}`} style={{ ...cols, height: px(last - first) }}>
            <div className="sticky left-0 bg-white z-10">
              {hours.map((h, i) => <span key={h} className="absolute right-2 text-chico text-slate-500 tabular-nums" style={{ top: i * 60 * z + 3 }}>{label(h * 60)}</span>)}
            </div>
            {courts.map((c, ci) => {
              const ids = clashIds(agenda, c.id);
              const mine = items.filter((x) => x.b.staffId === c.id || x.b.staffId === 'ALL');
              // La ocupa otra cancha con la que comparte el piso
              const shared = items.filter((x) => x.b.staffId !== c.id && ids.includes(x.b.staffId) && occupies(x.b));
              const open = rangesOf(agenda, c, day);
              // Lo que un cliente está reservando ahora en la página (se libera solo si no termina)
              const picking = holds.filter((h) => h.dateKey === day && h.staffId === c.id && holdLive(h)).map((h) => ({ h, s: h.startMin, e: h.endMin }));
              const taken = [...mine.filter((x) => occupies(x.b)), ...shared, ...picking];
              const svc = agenda.services.find((s) => s.active !== false && canDo(c, s));
              const free: { t: number; dur: number }[] = [];
              for (const r of open) for (let t = r.s, dur = step; t < r.e; t += dur) {
                dur = Math.min(step, r.e - t);
                if (!sport) {
                  // Después de un turno que termina a y 45, el hueco arranca ahí
                  const hit = taken.filter((x) => t < x.e && x.s < t + dur).sort((x, y) => x.s - y.s)[0];
                  if (hit && hit.s <= t) { dur = hit.e - t; continue; }
                  if (hit) dur = hit.s - t;
                }
                if (isToday && t + dur <= nowMin) continue;
                if (!taken.some((x) => t < x.e && x.s < t + dur)) free.push({ t, dur });
              }
              return (
                <div key={c.id} data-col className="relative border-l border-slate-100 bg-slate-50" style={{ backgroundImage: HATCH }}>
                  {open.map((r) => <span key={r.s} className="absolute inset-x-0 bg-white" style={{ top: px(r.s - first), height: px(r.e - r.s) }} />)}
                  {hours.map((h, i) => <span key={h} className="absolute inset-x-0 border-t border-slate-100" style={{ top: px(i * 60) }} />)}
                  {/* Huecos libres: una franja por tramo seguido ("Libre 11:45 a 13:00"); se carga el turno en el horario tocado */}
                  {svc && !sport && bandsOf(free).map(({ s: bs, e: be }) => (
                    <button key={'f' + bs} aria-label={`Libre de ${label(bs)} a ${label(be)} con ${c.name}: cargar un turno`}
                      onClick={(ev) => {
                        const r = ev.currentTarget.getBoundingClientRect();
                        const m = bs + (ev.clientY - r.top) / z;
                        const slot = free.find((f) => f.t <= m && m < f.t + f.dur) || free.find((f) => f.t >= bs)!;
                        const at = { dateKey: slot.t >= 1440 ? next : day, startMin: slot.t % 1440 };
                        onNew({ day: at.dateKey, staffId: c.id, start: at.startMin });
                      }}
                      className="ag-free group absolute inset-x-1 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/80 hover:border-emerald-400 focus-visible:bg-emerald-100 text-left px-2 overflow-hidden flex items-start pt-1 gap-1 text-chico font-semibold leading-tight"
                      style={{ top: px(bs - first + 2), height: px(be - bs - 4) }}>
                      {(be - bs) * z >= 14 && <Plus className="w-3.5 h-3.5 shrink-0 mt-px" />}
                      {(be - bs) * z >= 14 && <span className="min-w-0 truncate">{(be - bs) * z >= 34 && tight ? <>Libre<br /><span className="whitespace-nowrap">{label(bs)} a {label(be)}</span></> : (be - bs) * z >= 22 && !tight ? `Libre ${label(bs)} a ${label(be)}` : 'Libre'}</span>}
                    </button>
                  ))}
                  {svc && sport && free.map(({ t, dur }) => {
                    const at = { dateKey: t >= 1440 ? next : day, startMin: t % 1440 };
                    const p = effService(agenda, svc, at).price;
                    return (
                      <button key={t} onClick={() => onNew({ day: at.dateKey, staffId: c.id, start: at.startMin })} aria-label={`Cargar un turno en ${c.name} a las ${label(t)}`}
                        className="group absolute inset-x-1 rounded-lg text-left px-2 text-chico leading-none flex items-start pt-1 gap-1 overflow-hidden font-semibold text-slate-400 hover:bg-rose-50 hover:text-rose-700 focus-visible:bg-rose-50 focus-visible:text-rose-700"
                        style={{ top: px(t - first + 1), height: px(dur - 2) }}>
                        {sport ? 'Libre' : '+'}<span className="hidden group-hover:inline group-focus-visible:inline">{!sport ? ` Turno a las ${label(t)}` : p ? ` · ${money(p)}` : `, ${label(t)}`}</span>
                      </button>
                    );
                  })}
                  {shared.map((x) => (
                    <button key={'s' + x.b.id} onClick={() => onOpen(x.b)} className="absolute inset-x-1 rounded-lg px-2 pt-1.5 text-left text-nota text-slate-600 bg-slate-200/80 overflow-hidden flex items-start" style={{ top: px(x.s - first + 1), height: px(x.e - x.s - 2) }}>
                      Ocupada por {x.b.staffName || 'otra cancha'}
                    </button>
                  ))}
                  {picking.map(({ h, s, e }) => (
                    <div key={'h' + h.id} title="Un cliente está completando sus datos en tu página. Si no termina en unos minutos, el horario se libera solo."
                      className="absolute inset-x-1 rounded-lg border-2 border-dashed border-amber-400 bg-amber-50/70 px-2.5 pt-1 text-left overflow-hidden z-[2] flex flex-col justify-start text-amber-900"
                      style={{ top: px(s - first + 1), height: px(Math.max(16 / z, e - s - 2)) }}>
                      <span className="flex items-center gap-1.5 text-chico font-bold leading-tight"><span className="relative w-2 h-2 rounded-full bg-amber-500 ag-live shrink-0" /> Reservando online…</span>
                      {(e - s) * z > 38 && <span className="block text-nota leading-tight truncate opacity-80">{label(s)}{h.serviceName ? ` · ${h.serviceName}` : ''}</span>}
                    </div>
                  ))}
                  {mine.map(({ b, s, e }) => {
                    const top = Math.max(s, first) - first + 1, h = Math.max(16 / z, Math.min(e, last) - Math.max(s, first) - 2);
                    if (b.kind === 'block') return (
                      <button key={b.id} onClick={() => onOpen(b)} className="absolute inset-x-1 rounded-lg bg-slate-100 text-chico font-semibold text-slate-600 px-2.5 pt-1.5 text-left overflow-hidden z-[2] flex items-start" style={{ top: px(top), height: px(h), backgroundImage: HATCH }}>{b.reason || 'Bloqueado'}</button>
                    );
                    return (
                      <button key={b.id} onPointerDown={(ev) => startDrag(ev, b, s, e - s, ci)} onClick={() => openIfClick(b)} className={`${drag?.b.id === b.id ? 'opacity-40' : ''} ${canDrag(b) ? 'cursor-grab' : ''} absolute inset-x-1 rounded-lg select-none px-2.5 ${selectedId === b.id ? 'ring-2 ring-slate-900 ring-offset-1 z-[5]' : ''} ${h * z < 32 ? 'py-0 justify-center' : 'py-1 justify-start'} text-left overflow-hidden z-[3] transition-shadow hover:shadow-md hover:z-[4] flex flex-col ${sport ? `border-l-4 ${tone(b)}` : `${unsure(b) ? 'border-2' : 'border-l-4'}`} ${sport && isToday && e <= nowMin && drag?.b.id !== b.id ? 'opacity-75' : ''}`} style={{ top: px(top), height: px(h), ...(sport ? {} : look(b, colorOf(c), liveNow(b, s, e))) }} title={`${label(s)} a ${label(e)} · ${b.customerName} · ${b.serviceName}`}>
                        <span className="flex w-full items-center gap-1.5 text-cuerpo font-bold leading-tight min-w-0">
                          <span className={`truncate flex-1 ${b.status === 'NO_SHOW' ? 'line-through' : ''}`}>{b.customerName}{h * z <= 38 && b.serviceName ? <span className="font-normal opacity-80"> · {b.serviceName}</span> : null}</span>
                          {!sport && <TurnMarks b={b} plain={liveNow(b, s, e)} max={tight ? 1 : 4} />}
                          {(() => { const n = b.status === 'CONFIRMED' && !b.payment ? noticeSummary(b) : null; return !n ? null : n.bad ? <span className="shrink-0 text-red-600" title={n.text}><AlertTriangle className="w-4 h-4" /></span> : <span className="shrink-0 opacity-80" title={n.text}><CheckCheck className="w-4 h-4" /></span>; })()}
                          {!sport && (b.payment || paidInFull(b)
                            ? <span className="shrink-0 w-4.5 h-4.5 p-0.5 rounded-full bg-emerald-600 text-white" title="Pagado"><Check className="w-3.5 h-3.5" strokeWidth={3} /></span>
                            : unsure(b) ? <span className="shrink-0 rounded-full bg-amber-100 text-amber-900 px-1.5 text-nota">{b.status === 'PENDING' ? 'Por confirmar' : 'Esperando pago'}</span>
                              : b.status === 'NO_SHOW' ? <span className="shrink-0 text-nota">No vino</span>
                                : depositPaid(b) ? <span className="shrink-0 rounded-full bg-sky-100 text-sky-900 px-1.5 text-nota">Seña</span> : null)}
                        </span>
                        {h * z > 38 && <span className="block w-full text-chico leading-tight truncate opacity-85">{label(s)}{sport ? ` a ${label(e)}` : b.serviceName ? ` · ${b.serviceName}` : ''}{b.seriesId ? ' · fijo' : ''}</span>}
                        {h * z > 54 && b.price ? <span className="block w-full text-chico leading-tight truncate opacity-85">{b.payment || paidInFull(b) ? 'Pagado' : dueOf(b) < b.price ? `Debe ${money(dueOf(b))}` : money(b.price)}</span> : null}
                      </button>
                    );
                  })}
                  {drag && drag.col === ci && (
                    <div className={`absolute inset-x-1 rounded-lg border-2 px-2 py-1 z-[6] pointer-events-none shadow-lg overflow-hidden ${drag.bad ? 'bg-red-50 border-red-500 text-red-800' : 'bg-rose-50 border-rose-600 text-rose-900'}`} style={{ top: px(drag.start - first + 1), height: px(Math.max(24 / z, drag.dur - 2)) }}>
                      <span className="block text-cuerpo font-bold leading-tight truncate tabular-nums">{label(drag.start)} {drag.b.customerName}</span>
                      <span className="block text-chico leading-tight truncate">{drag.bad || (drag.outside ? 'Fuera de horario' : 'Soltalo acá')}</span>
                    </div>
                  )}
                </div>
              );
            })}
            {isToday && nowMin > first && nowMin < last && (
              <span className="absolute inset-x-0 z-[2] pointer-events-none" style={{ top: px(nowMin - first) }}><span className="block h-0.5 bg-red-500 ml-14" /><span className="absolute left-1 -translate-y-1/2 top-0 rounded-md bg-red-500 text-white text-nota font-bold px-1.5 py-0.5 tabular-nums">{hhmm(nowMin)}</span></span>
            )}
            {loading && <div className="absolute inset-0 bg-white/60 flex items-start pt-24 justify-center z-[8]"><Loader2 className="w-6 h-6 text-rose-600 animate-spin" /></div>}
          </div>
        </div>
      </div>
      <p className="hidden md:flex flex-nowrap overflow-hidden whitespace-nowrap gap-x-4 text-chico text-slate-500 px-1">
        {(sport ? [['bg-emerald-500', 'Pagado'], ['bg-sky-500', 'Señado'], ['bg-amber-500', 'Falta cobrar']] : []).map(([c, t]) => <span key={t} className="flex items-center gap-1.5"><span className={`w-2.5 h-2.5 rounded-sm ${c}`} /> {t}</span>)}
        <span>{sport ? 'Tocá un “Libre” para cargar un turno.' : 'Tocá un hueco libre para dar un turno ahí.'}</span>
        <span className="hidden md:flex items-center gap-1"><CheckCheck className="w-4 h-4 text-emerald-700" /> Ya le avisamos.</span>
        {onMove && <span>Para cambiar un turno, arrastralo.</span>}
      </p>
      {!sport && <TurnMarksLegend paid holds className="px-1" />}
    </div>
  );
}
