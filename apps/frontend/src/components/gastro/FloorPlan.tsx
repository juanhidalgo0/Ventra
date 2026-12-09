import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Bell, CalendarClock, Check, Move, Receipt, RotateCcw, Users } from 'lucide-react';
import { Button } from '../ui/Button';
import { money } from '../mobile/ui';
import { errorText, useGastroConfig, type DiningOrder, type GastroTable, type Reservation } from './gastroApi';
import { hhmm, reservationNow } from './restaurant';

const COLS = 12;
const mins = (d: string) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 60_000));

/** Minutos sin pedir nada: desde lo último que se cargó (o desde que se abrió) */
export function idleMinutes(o: DiningOrder) {
  const last = o.items.filter((i) => !i.voidedAt && i.productId !== 'SERVICIO').reduce((t, i) => (i.createdAt > t ? i.createdAt : t), o.createdAt);
  return mins(last);
}
/** Lo que pide atención: pidió la cuenta hace rato, o lleva mucho sin pedir nada */
export function tableAlert(o?: DiningOrder): string | null {
  if (!o) return null;
  if (o.billAt && mins(o.billAt) >= 8) return `Espera la cuenta hace ${mins(o.billAt)} min`;
  if (!o.billAt && !o.ready) { const m = idleMinutes(o); if (m >= 40) return `Sin pedir hace ${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`}`; }
  return null;
}

export type TableState = 'libre' | 'reservada' | 'ocupada' | 'cuenta' | 'lista';
/** Cómo está la mesa. Lo urgente gana: plato listo, pidió la cuenta, ocupada */
export const tableState = (o?: DiningOrder, booked?: Reservation): TableState => (o ? (o.ready ? 'lista' : o.billAt ? 'cuenta' : 'ocupada') : booked ? 'reservada' : 'libre');
/** Una mesa con plato listo o que pide la cuenta también está ocupada */
export const inState = (want: TableState, state: TableState) => want === state || (want === 'ocupada' && (state === 'lista' || state === 'cuenta'));
/** Los mismos colores en las mesas, el plano y las referencias: verde Ventra = ocupada, dorado = pide la cuenta */
export const STATE_LOOK: Record<TableState, { label: string; dot: string; box: string }> = {
  libre: { label: 'Libres', dot: '#FFFDF8', box: 'mesa mesa-libre' },
  ocupada: { label: 'Ocupadas', dot: '#2FC292', box: 'mesa mesa-ocupada' },
  lista: { label: 'Plato listo', dot: '#4FA3F5', box: 'mesa mesa-lista' },
  cuenta: { label: 'Piden la cuenta', dot: '#F5B91F', box: 'mesa mesa-cuenta' },
  reservada: { label: 'Reservadas', dot: '#A581EE', box: 'mesa mesa-reservada' },
};

/** Las sillas de la mesa, arriba y abajo: con color, las que tienen gente sentada */
export function Chairs({ seats, guests, round }: { seats: number; guests: number; round?: boolean }) {
  const n = Math.min(8, Math.max(2, seats, guests));
  const per = Math.ceil(n / 2);
  return (
    <span aria-hidden>
      {Array.from({ length: n }, (_, k) => {
        const top = k % 2 === 0;
        const col = Math.floor(k / 2);
        // Mesa redonda: las sillas más cerca del centro, para que toquen el borde
        const at = round ? 50 + (col - (per - 1) / 2) * 36 : ((col + 0.5) / per) * 100;
        const off = round && per > 1 ? -7 : -13;
        return <span key={k} className={`silla ${k < guests ? 'silla-ocupada' : ''}`} style={{ left: `${at}%`, [top ? 'top' : 'bottom']: top ? off : off - 4, width: 'min(44px, 28%)', height: 11, transform: 'translateX(-50%)' }} />;
      })}
    </span>
  );
}

/** Lugar de cada mesa: el guardado o, si nunca se acomodó, en filas de a 4 */
function placed(tables: GastroTable[]) {
  return tables.map((t, n) => ({ ...t, x: t.x ?? (n % 4) * 3, y: t.y ?? Math.floor(n / 4) * 3, w: (t.seats || 4) > 4 ? 3 : 2, h: 2 }));
}

/**
 * El plano del salón: las mesas donde están de verdad, con el color de su estado, el tiempo y lo
 * que necesita atención. El dueño las acomoda arrastrándolas ("Acomodar mesas").
 */
export default function FloorPlan({ areaId, tables, orders, reservations, isAdmin, only, onOpen }: {
  areaId: string; tables: GastroTable[]; orders: DiningOrder[]; reservations?: Reservation[]; isAdmin: boolean; only?: TableState | null; onOpen: (tableId: string) => void;
}) {
  const { config, save } = useGastroConfig();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [edit, setEdit] = useState<ReturnType<typeof placed> | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; px: number; py: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setEdit(null); }, [areaId]);

  const cell = Math.max(24, Math.floor((width || 800) / COLS));
  const list = useMemo(() => edit || placed(tables), [edit, tables]);
  const rows = Math.max(6, ...list.map((t) => t.y + t.h + 1));

  const down = (e: React.PointerEvent, t: (typeof list)[number]) => {
    if (!edit || !box.current) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const r = box.current!.getBoundingClientRect();
    setDrag({ id: t.id, dx: e.clientX - r.left - t.x * cell, dy: e.clientY - r.top - t.y * cell, px: e.clientX, py: e.clientY });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag || !edit || !box.current) return;
    // Soltó afuera del plano: la mesa no queda pegada al mouse
    if (!e.buttons) { setDrag(null); return; }
    const r = box.current!.getBoundingClientRect();
    setEdit(edit.map((t) => (t.id !== drag.id ? t : {
      ...t,
      x: Math.max(0, Math.min(COLS - t.w, Math.round((e.clientX - r.left - drag.dx) / cell))),
      y: Math.max(0, Math.min(40, Math.round((e.clientY - r.top - drag.dy) / cell))),
    })));
  };
  const up = (e: React.PointerEvent, t: (typeof list)[number]) => {
    if (!drag) return;
    // Un toque sin arrastrar cambia la forma: cuadrada → redonda → grande (6 lugares) → cuadrada
    if (Math.abs(e.clientX - drag.px) < 5 && Math.abs(e.clientY - drag.py) < 5 && edit) {
      setEdit(edit.map((x) => {
        if (x.id !== t.id) return x;
        if (!x.round && (x.seats || 4) <= 4) return { ...x, round: true };
        if (x.round) return { ...x, round: false, seats: 6, w: 3 };
        return { ...x, round: false, seats: 4, w: 2 };
      }));
    }
    setDrag(null);
  };

  const store = async () => {
    if (!edit) return;
    setSaving(true);
    try {
      const pos = new Map(edit.map((t) => [t.id, t]));
      await save({ areas: config.areas.map((a) => (a.id !== areaId ? a : { ...a, tables: a.tables.map((t) => { const p = pos.get(t.id)!; return { id: t.id, name: t.name, x: p.x, y: p.y, round: !!p.round, seats: p.seats || 4 }; }) })) });
      setEdit(null);
      toast.success('Plano guardado');
    } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  };

  return (
    <div>
      {isAdmin && (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {!edit ? <Button icon={Move} onClick={() => setEdit(placed(tables))}>Acomodar mesas</Button> : (
            <>
              <p className="text-medio font-semibold text-[#4A3A20] dark:text-slate-200 mr-auto">Arrastrá cada mesa a su lugar. Tocala para cambiar la forma.</p>
              <Button icon={RotateCcw} onClick={() => setEdit(null)}>Cancelar</Button>
              <Button variant="principal" icon={Check} loading={saving} onClick={store}>Guardar el plano</Button>
            </>
          )}
        </div>
      )}
      <div ref={box} onPointerMove={move} onPointerCancel={() => setDrag(null)} className={`relative w-full rounded-2xl overflow-hidden ${edit ? 'border-2 border-dashed border-[#B08A5B] bg-[length:var(--c)_var(--c)] bg-[linear-gradient(to_right,rgba(112,78,38,.22)_1px,transparent_1px),linear-gradient(to_bottom,rgba(112,78,38,.22)_1px,transparent_1px)] touch-none' : ''}`}
        style={{ height: rows * cell, ['--c' as any]: `${cell}px` }}>
        {list.map((t) => {
          const o = orders.find((x) => x.tableId === t.id);
          const booked = !o ? reservationNow(reservations, t.id) : undefined;
          const alert = tableAlert(o);
          const state = tableState(o, booked);
          const look = STATE_LOOK[state].box;
          const dim = !edit && only && !inState(only, state) ? 'opacity-30' : '';
          const pad = Math.max(9, Math.round(cell * 0.16));
          return (
            <button key={t.id} type="button"
              onClick={() => { if (!edit) onOpen(t.id); }}
              onPointerDown={(e) => down(e, t)} onPointerUp={(e) => up(e, t)}
              aria-label={`Mesa ${t.name}${o ? `, ${money(o.total)}` : ', libre'}${alert ? `, ${alert}` : ''}`}
              className={`absolute flex flex-col items-center justify-center text-center leading-tight transition-shadow ${t.round ? 'rounded-full' : 'rounded-2xl'} ${look} ${dim} ${alert ? 'ring-2 ring-red-500' : ''} ${edit ? 'cursor-grab active:cursor-grabbing shadow-lg' : 'active:scale-[0.97]'} ${drag?.id === t.id ? 'z-10 shadow-2xl' : ''}`}
              style={{ left: t.x * cell + pad, top: t.y * cell + pad, width: t.w * cell - pad * 2, height: t.h * cell - pad * 2 }}>
              <Chairs seats={t.seats || 4} guests={o?.guests || 0} round={t.round} />
              <span className={`mesa-nombre ${t.name.length > 4 ? 'text-[14px]' : 'text-[24px]'} font-extrabold`}>{t.name}</span>
              {!edit && o && (
                <>
                  <span className="text-[13px] font-bold tabular-nums">{money(o.total)}</span>
                  <span className="text-[11.5px] flex items-center gap-0.5 opacity-90">
                    {o.ready ? <><Bell className="size-3" /> Listo</> : o.billAt ? <><Receipt className="size-3" /> Cuenta</> : <>{mins(o.createdAt)}′{o.guests ? <> · <Users className="size-3" />{o.guests}</> : null}</>}
                  </span>
                </>
              )}
              {!edit && !o && booked && <span className="text-[11.5px] font-semibold flex items-center gap-0.5"><CalendarClock className="size-3" />{hhmm(booked.time)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
