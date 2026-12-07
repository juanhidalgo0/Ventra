import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Loader2 } from 'lucide-react';
import { StaffFace } from '../agendaUi';
import {
  addDays, canDo, clashIds, depositPaid, effService, hhmm, localNow, occupies, paidInFull, staffRanges, STAFF_COLORS, weekday, withSpill,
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
export default function PlaceGrid({ agenda, day, bookings, nowMin, loading, onOpen, onNew, onMove }: {
  agenda: AgendaConfig; day: string; bookings: Booking[]; nowMin: number; loading: boolean;
  onOpen: (b: Booking) => void; onNew: (at: { day: string; staffId: string; start: number }) => void;
  /** Soltó el turno en otra hora o con otra persona (`outside`: fuera del horario de atención) */
  onMove?: (b: Booking, to: { day: string; staffId: string; start: number; outside: boolean }) => void;
}) {
  // Canchas: se ve el precio de cada rato libre. Barberos y profesionales: la hora y su color
  const sport = agenda.kind === 'deportes';
  const z = sport ? 1 : 1.35;
  /** Minutos → alto. En rem: crece con la letra en los monitores grandes */
  const px = (min: number) => `${(min * z) / 16}rem`;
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
  const cols = { gridTemplateColumns: `3.5rem repeat(${courts.length}, minmax(7.25rem, 1fr))` };

  // Arrastrar un turno con el mouse: se mueve de hora o de columna. Con el dedo no, porque el dedo desplaza la planilla.
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Hoy abre en la hora que es, sin tener que bajar hasta ahí
  useEffect(() => {
    const sc = scroller.current, el = box.current;
    if (loading || !isToday || !sc || !el) return;
    sc.scrollTop = Math.max(0, ((nowMin - 45 - first) / (last - first)) * el.offsetHeight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, loading]);
  type Drag = { b: Booking; dur: number; col: number; start: number; bad: string; outside: boolean };
  const [drag, setDrag] = useState<Drag | null>(null);
  const justDragged = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const canDrag = (b: Booking) => !!onMove && b.kind === 'booking' && !b.payment && (b.status === 'CONFIRMED' || b.status === 'PENDING');
  // Lo último que se sabe de la agenda, para no soltar encima de un turno que entró mientras se arrastraba
  const live = useRef({ items, courts });
  live.current = { items, courts };
  const check = (b: Booking, col: number, start: number, dur: number) => {
    const c = live.current.courts[col];
    const svc = agenda.services.find((s) => s.id === b.serviceId);
    if (svc && !canDo(c, svc)) return { bad: `${c.name} no hace ${svc.name}`, outside: false };
    const ids = clashIds(agenda, c.id);
    const hit = live.current.items.find((x) => x.b.id !== b.id && occupies(x.b) && (x.b.staffId === 'ALL' || ids.includes(x.b.staffId)) && x.s < start + dur && start < x.e);
    if (hit) return { bad: hit.b.kind === 'block' ? 'Horario bloqueado' : `Ocupado por ${hit.b.customerName || 'otro turno'}`, outside: false };
    return { bad: '', outside: !rangesOf(agenda, c, day).some((r) => start >= r.s && start + dur <= r.e) };
  };
  const startDrag = (e: React.PointerEvent, b: Booking, s: number, en: number, column: number) => {
    if (e.button !== 0 || e.pointerType === 'touch' || !canDrag(b)) return;
    const el = box.current;
    if (!el) return;
    const dur = en - s, x0 = e.clientX, y0 = e.clientY;
    const minAt = (y: number) => { const r = el.getBoundingClientRect(); return first + ((y - r.top) / r.height) * (last - first); };
    const grab = minAt(y0) - s;
    const snap = sport ? 30 : Math.max(5, Math.min(15, Number(agenda.slotStepMin) || 15));
    let cur: Drag | null = null;
    const move = (ev: PointerEvent) => {
      if (!cur && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      ev.preventDefault();
      const sc = scroller.current?.getBoundingClientRect();
      if (sc && scroller.current) {
        if (ev.clientY > sc.bottom - 40) scroller.current.scrollTop += 14;
        else if (ev.clientY < sc.top + 80) scroller.current.scrollTop -= 14;
      }
      const cells = [...el.querySelectorAll<HTMLElement>('[data-col]')];
      let col = cells.findIndex((x) => { const r = x.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; });
      if (col < 0) col = cur?.col ?? column;
      const start = Math.max(first, Math.min(last - dur, Math.round((minAt(ev.clientY) - grab) / snap) * snap));
      cur = { b, dur, col, start, ...check(b, col, start, dur) };
      document.body.style.userSelect = 'none';
      setDrag(cur);
    };
    const end = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', key);
      document.body.style.userSelect = '';
      // El clic que llega al soltar no abre el turno
      if (cur) { justDragged.current = true; setTimeout(() => { justDragged.current = false; }, 0); }
      stop.current = null; cur = null;
      setDrag(null);
    };
    const up = () => {
      const d = cur;
      end();
      if (!d || (d.start === s && d.col === column)) return;
      const now = check(b, d.col, d.start, dur);
      if (now.bad) { toast.error(now.bad); return; }
      const t = d.start;
      onMove?.(b, { day: t >= 1440 ? next : day, staffId: live.current.courts[d.col].id, start: t % 1440, outside: now.outside });
    };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') end(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', end); window.addEventListener('keydown', key);
    stop.current = end;
  };
  const openIfClick = (b: Booking) => { if (!justDragged.current) onOpen(b); };

  const tone = (b: Booking) => (b.status === 'NO_SHOW' ? 'bg-slate-100 border-slate-300 text-slate-500'
    : b.status === 'PENDING' || b.status === 'AWAITING_PAYMENT' ? 'bg-white border-amber-400 border-dashed text-slate-700'
      : b.payment || paidInFull(b) ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
        : depositPaid(b) ? 'bg-sky-50 border-sky-500 text-sky-950' : 'bg-amber-50 border-amber-500 text-amber-950');
  // Barberos y profesionales: el turno va del color de quien atiende; si está pagado o por confirmar se dice aparte
  const colorOf = (c: AgendaStaff) => c.color || STAFF_COLORS[Math.max(0, agenda.staff.findIndex((x) => x.id === c.id)) % STAFF_COLORS.length];
  const unsure = (b: Booking) => b.status === 'PENDING' || b.status === 'AWAITING_PAYMENT';
  const look = (b: Booking, color: string): React.CSSProperties => (b.status === 'NO_SHOW'
    ? { background: '#f1f5f9', borderColor: '#cbd5e1', color: '#64748b' }
    : unsure(b) ? { background: '#fff', borderColor: color, borderStyle: 'dashed' }
      : { background: `linear-gradient(${color}26, ${color}26), #fff`, borderColor: color });
  const HATCH = 'repeating-linear-gradient(135deg, rgb(100 116 139 / .13) 0 1px, transparent 1px 7px)';

  return (
    <div className="space-y-2">
      <div ref={scroller} className="bg-white rounded-2xl border border-slate-200/80 overflow-auto max-h-[76vh] relative">
        <div style={{ minWidth: `${3.5 + courts.length * 7.25}rem` }}>
          <div className="grid sticky top-0 z-20 bg-white border-b border-slate-200" style={cols}>
            <span className="sticky left-0 bg-white z-10" />
            {courts.map((c) => {
              const detail = c.role || (c.uses?.length ? `Junta ${c.uses.map((id) => agenda.staff.find((x) => x.id === id)?.name).filter(Boolean).join(' y ')}` : c.roof ? 'Techada' : '');
              return (
                <div key={c.id} className="px-3 py-3 border-l border-slate-100 min-w-0 flex items-center gap-3">
                  {!sport && <StaffFace name={c.name} color={colorOf(c)} photoUrl={c.photoUrl} size="w-10 h-10 text-medio" />}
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
              {hours.map((h, i) => <span key={h} className="absolute right-2 text-chico text-slate-500 tabular-nums" style={{ top: px(i * 60 + 3) }}>{label(h * 60)}</span>)}
            </div>
            {courts.map((c, ci) => {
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
                <div key={c.id} data-col className="relative border-l border-slate-100 bg-slate-50" style={{ backgroundImage: HATCH }}>
                  {open.map((r) => <span key={r.s} className="absolute inset-x-0 bg-white" style={{ top: px(r.s - first), height: px(r.e - r.s) }} />)}
                  {hours.map((h, i) => <span key={h} className="absolute inset-x-0 border-t border-slate-100" style={{ top: px(i * 60) }} />)}
                  {svc && free.map(({ t, dur }) => {
                    const at = { dateKey: t >= 1440 ? next : day, startMin: t % 1440 };
                    const p = effService(agenda, svc, at).price;
                    return (
                      <button key={t} onClick={() => onNew({ day: at.dateKey, staffId: c.id, start: at.startMin })} aria-label={`Cargar un turno en ${c.name} a las ${label(t)}`}
                        className="group absolute inset-x-1 rounded-lg text-left px-2 text-chico font-semibold text-slate-400 hover:bg-rose-50 hover:text-rose-700 focus-visible:bg-rose-50 focus-visible:text-rose-700"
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
                  {mine.map(({ b, s, e }) => {
                    const top = Math.max(s, first) - first + 1, h = Math.max(24, Math.min(e, last) - Math.max(s, first) - 2);
                    if (b.kind === 'block') return (
                      <button key={b.id} onClick={() => onOpen(b)} className="absolute inset-x-1 rounded-lg bg-slate-100 text-chico font-semibold text-slate-600 px-2.5 pt-1.5 text-left overflow-hidden z-[2] flex items-start" style={{ top: px(top), height: px(h), backgroundImage: HATCH }}>{b.reason || 'Bloqueado'}</button>
                    );
                    return (
                      <button key={b.id} onPointerDown={(ev) => startDrag(ev, b, s, e, ci)} onClick={() => openIfClick(b)} className={`${drag?.b.id === b.id ? 'opacity-40' : ''} ${canDrag(b) ? 'cursor-grab' : ''} absolute inset-x-1 rounded-lg px-2.5 py-1.5 text-left overflow-hidden z-[3] transition-shadow hover:shadow-md hover:z-[4] flex flex-col justify-start ${sport ? `border-l-4 ${tone(b)}` : `text-slate-900 ${unsure(b) ? 'border-2' : 'border-l-4'}`} ${isToday && e <= nowMin && drag?.b.id !== b.id ? 'opacity-75' : ''}`} style={{ top: px(top), height: px(h), ...(sport ? {} : look(b, colorOf(c))) }} title={`${label(s)} a ${label(e)} · ${b.customerName} · ${b.serviceName}`}>
                        <span className="flex w-full items-center gap-1.5 text-cuerpo font-bold leading-tight min-w-0">
                          <span className={`truncate flex-1 ${b.status === 'NO_SHOW' ? 'line-through' : ''}`}>{b.customerName}</span>
                          {!sport && (b.payment || paidInFull(b)
                            ? <span className="shrink-0 w-4.5 h-4.5 p-0.5 rounded-full bg-emerald-600 text-white" title="Pagado"><Check className="w-3.5 h-3.5" strokeWidth={3} /></span>
                            : unsure(b) ? <span className="shrink-0 rounded-full bg-amber-100 text-amber-900 px-1.5 text-nota">{b.status === 'PENDING' ? 'Por confirmar' : 'Esperando pago'}</span>
                              : b.status === 'NO_SHOW' ? <span className="shrink-0 text-nota">No vino</span>
                                : depositPaid(b) ? <span className="shrink-0 rounded-full bg-sky-100 text-sky-900 px-1.5 text-nota">Seña</span> : null)}
                        </span>
                        {h * z > 38 && <span className="block w-full text-chico leading-tight truncate opacity-85">{label(s)}{sport ? ` a ${label(e)}` : b.serviceName ? ` · ${b.serviceName}` : ''}{b.seriesId ? ' · fijo' : ''}</span>}
                        {h * z > 54 && b.price ? <span className="block w-full text-chico leading-tight truncate opacity-85">{b.payment || paidInFull(b) ? 'Pagado' : depositPaid(b) ? `Debe ${money(b.price - depositPaid(b))}` : money(b.price)}</span> : null}
                      </button>
                    );
                  })}
                  {drag && drag.col === ci && (
                    <div className={`absolute inset-x-1 rounded-lg border-2 px-2 py-1 z-[6] pointer-events-none shadow-lg overflow-hidden ${drag.bad ? 'bg-red-50 border-red-500 text-red-800' : 'bg-rose-50 border-rose-600 text-rose-900'}`} style={{ top: px(drag.start - first + 1), height: px(Math.max(24, drag.dur - 2)) }}>
                      <span className="block text-cuerpo font-bold leading-tight truncate tabular-nums">{label(drag.start)} {drag.b.customerName}</span>
                      <span className="block text-chico leading-tight truncate">{drag.bad || (drag.outside ? 'Fuera de horario' : 'Soltalo acá')}</span>
                    </div>
                  )}
                </div>
              );
            })}
            {isToday && nowMin > first && nowMin < last && (
              <span className="absolute inset-x-0 z-[11] pointer-events-none" style={{ top: px(nowMin - first) }}><span className="block h-0.5 bg-red-500 ml-14" /><span className="absolute left-1 -translate-y-1/2 top-0 rounded-md bg-red-500 text-white text-nota font-bold px-1.5 py-0.5 tabular-nums">{hhmm(nowMin)}</span></span>
            )}
            {loading && <div className="absolute inset-0 bg-white/60 flex items-start pt-24 justify-center z-[8]"><Loader2 className="w-6 h-6 text-rose-600 animate-spin" /></div>}
          </div>
        </div>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-chico text-slate-500 px-1">
        {(sport ? [['bg-emerald-500', 'Pagado'], ['bg-sky-500', 'Señado'], ['bg-amber-500', 'Falta cobrar']] : []).map(([c, t]) => <span key={t} className="flex items-center gap-1.5"><span className={`w-2.5 h-2.5 rounded-sm ${c}`} /> {t}</span>)}
        <span>{sport ? 'Tocá un “Libre” para cargar un turno.' : 'Tocá un hueco libre para dar un turno ahí.'}</span>
        {onMove && <span className="hidden md:inline">Para cambiar un turno, arrastralo con el mouse.</span>}
      </p>
    </div>
  );
}
