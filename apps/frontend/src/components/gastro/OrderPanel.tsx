import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { ArrowLeft, ArrowLeftRight, Ban, Bell, CalendarClock, Combine, Flame, Hourglass, Minus, MoreHorizontal, Plus, Printer, Search, Send, Split, Trash2, Wallet, Pencil, Receipt, UserRound, WifiOff, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { usePOSStore } from '../../stores/posStore';
import { useWorkRole } from '../../services/workRole';
import { useAuthStore } from '../../stores/authStore';
import { collapseVariantGroups } from '../../utils/variants';
import { Button, IconButton } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Field, Input } from '../ui/Field';
import { money, qty, ProductThumb } from '../mobile/ui';
import { printDrawing } from '../../utils/ticketPrinter';
import { foodEmoji } from '../pos/gastro';
import { isSupply } from './names';
import ItemSheet, { draftLabel, draftPrice, type Draft } from './ItemSheet';
import { drawBill } from './prints';
import { errorText, extrasFor, newId, promosOfOrder, useGastroConfig, type DiningItem, type DiningOrder, type Reservation } from './gastroApi';
import { COURSES, courseName, hhmm, reservationNow, toggleSoldOut } from './restaurant';
import { DietChips } from './diet';
import TipModal from './TipModal';
import { HandCoins } from 'lucide-react';

interface Saved { orderId: string; guests: number; items: Draft[] }
const readDraft = (key: string): Saved => {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); if (v?.orderId && Array.isArray(v.items)) return v; } catch { /* corrupto */ }
  return { orderId: newId(), guests: 0, items: [] };
};
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const NOT_MENU = ['VENTA_RAPIDA', 'SERVICIO', 'PAGO_CTA_CTE', 'VIRTUAL_LOAD_1', 'VIRTUAL_LOAD_2'];

/** Imprime la cuenta de la mesa por la impresora de tickets de esta PC */
export async function printBill(order: DiningOrder, split?: number) {
  const { config } = useGastroConfig.getState();
  const storeName = localStorage.getItem('gd_store_name') || 'Cuenta';
  const promos = promosOfOrder(order);
  await printDrawing((w) => drawBill(order, w, { storeName, address: localStorage.getItem('gd_store_address') || undefined, tipPct: config.tipPct, split, promos }));
}

type Sheet = null | 'more' | 'waiter' | 'move' | 'merge' | 'split' | 'cancel' | 'equal' | 'tip' | 'divide';

/** Una mesa (o un pedido): la carta para pedir y la cuenta. El mozo carga acá; la caja cobra. */
export default function OrderPanel({ order, table, orders, offline, onClose, refresh, onMoved, soldOut = [], reservations, short = {}, waiters = [], asWindow = false, leaveRef, onCharge, charging = false }: {
  order: DiningOrder | null; table: { id: string; name: string } | null; orders: DiningOrder[]; offline: boolean; onClose: () => void; refresh: () => Promise<void>; onMoved: (o: DiningOrder) => void;
  soldOut?: string[]; reservations?: Reservation[]; short?: Record<string, string>;
  /** Los mozos del local (si el dueño los cargó): se puede anotar cuál lleva la mesa */
  waiters?: string[];
  /** En la PC va en una ventana encima del salón: X en vez de la flecha, y Esc la cierra */
  asWindow?: boolean;
  /** Para cerrarla desde afuera (clic en el fondo) con el mismo aviso de lo que quedó sin mandar */
  leaveRef?: MutableRefObject<() => void>;
  /** Cobrar la cuenta (o lo elegido): se abre el cobro encima */
  onCharge: (order: DiningOrder, picks?: Record<string, number>, parts?: number) => Promise<void>;
  /** El cobro está abierto encima: Esc es de él */
  charging?: boolean;
}) {
  const config = useGastroConfig((s) => s.config);
  const role = useWorkRole();
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const canCharge = role !== 'MOZO' && role !== 'COCINA';
  const key = `ventra_salon_${table?.id || order?.id}`;
  const [draft, setDraft] = useState<Saved>(() => readDraft(key));
  const [editing, setEditing] = useState<{ d: Draft; isNew: boolean } | null>(null);
  /** Tanda que se está cargando: todo lo que se toque en la carta va a esa tanda */
  const [course, setCourse] = useState(0);
  const [view, setView] = useState<'carta' | 'pedido'>(order ? 'pedido' : 'carta');
  const [sheet, setSheet] = useState<Sheet>(null);
  const draftCount = useRef(0);
  draftCount.current = draft.items.length;
  const [voiding, setVoiding] = useState<DiningItem | null>(null);
  const [busy, setBusy] = useState('');
  const sending = useRef(false);
  useEffect(() => {
    try { if (draft.items.length || draft.guests) localStorage.setItem(key, JSON.stringify(draft)); else localStorage.removeItem(key); } catch { /* sin espacio */ }
  }, [draft, key]);

  const title = order?.label || (table ? (/^\d+$/.test(table.name) ? `Mesa ${table.name}` : table.name) : 'Pedido');
  const pending = order ? order.items.filter((i) => !i.voidedAt && i.quantity - i.paidQty > 0.001) : [];
  const draftTotal = draft.items.reduce((t, d) => t + draftPrice(d) * d.quantity, 0);
  const count = draft.items.reduce((t, d) => t + d.quantity, 0);
  // El nombre solo importa si es un mozo: el que maneja la PC no hace falta mostrarlo
  const mozoName = order?.userName && waiters.includes(order.userName) ? order.userName : '';
  const guests = order ? order.guests : draft.guests;

  const add = (d: Draft) => setDraft((cur) => {
    const same = cur.items.find((x) => x.productId === d.productId && x.note === d.note && x.halfId === d.halfId && x.extras.join() === d.extras.join() && (x.course || 0) === (d.course || 0));
    return { ...cur, items: same ? cur.items.map((x) => (x === same ? { ...x, quantity: x.quantity + d.quantity } : x)) : [...cur.items, d] };
  });
  const pick = (p: any) => {
    const ids = p._isVariantGroup ? p._variants.map((v: any) => v.id) : [p.id];
    if (ids.every((x: string) => soldOut.includes(x))) {
      if (window.confirm(`${p.baseName || p.name} está agotado. ¿Ya hay de nuevo?`)) toggleSoldOut(ids[0], false).then(() => refresh()).catch((err) => toast.error(errorText(err)));
      return;
    }
    // Según el stock no alcanzan los ingredientes: puede ser que no esté cargado todo, se pregunta
    const lack = (p._isVariantGroup ? p._variants.map((v: any) => v.id) : [p.id]).map((x: string) => short[x]).find(Boolean);
    if (lack && !window.confirm(`${p.baseName || p.name}: ${lack.toLowerCase()} según el stock. ¿Hay igual?`)) return;
    const d: Draft = { id: newId(), productId: p._isVariantGroup ? p._variants[0].id : p.id, quantity: 1, note: '', extras: [], course };
    const real = p._isVariantGroup ? p._variants[0] : p;
    if (p._isVariantGroup || extrasFor(config, real).length) setEditing({ d, isNew: true });
    else { add(d); navigator.vibrate?.(8); }
  };
  const setQty = (d: Draft, n: number) => setDraft((cur) => ({ ...cur, items: n <= 0 ? cur.items.filter((x) => x.id !== d.id) : cur.items.map((x) => (x.id === d.id ? { ...x, quantity: n } : x)) }));

  /** Corre una acción contra el servidor: un toque doble no la repite y el error se dice */
  const act = async (name: string, fn: () => Promise<any>, done?: string) => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(name);
    try {
      await fn();
      await refresh();
      if (done) toast.success(done);
      return true;
    } catch (err) {
      toast.error(errorText(err), { duration: 6000 });
      return false;
    } finally { sending.current = false; setBusy(''); }
  };

  // Tandas: si mandan entrada y principal juntos, el principal espera a que el mozo lo marche
  const firstCourse = Math.min(...draft.items.map((d) => d.course || 99));
  const willHold = (d: Draft) => !allNow && !!d.course && firstCourse < 99 && d.course > firstCourse;
  const [allNow, setAllNow] = useState(false);
  const holding = draft.items.filter(willHold);
  /** Manda lo cargado a preparar (abre la mesa si hace falta) y devuelve la cuenta como quedó */
  const pushDraft = async (now = false) => {
    const items = draft.items;
    let id = order?.id;
    if (!id) id = (await api.post('/gastro/orders', { id: draft.orderId, type: 'MESA', tableId: table!.id, guests: draft.guests })).data.id as string;
    const { data } = await api.post(`/gastro/orders/${id}/send`, { items: items.map((d) => ({ id: d.id, productId: d.productId, quantity: d.quantity, note: d.note, extras: d.extras, halfId: d.halfId, course: d.course || 0, hold: !now && willHold(d) })) });
    // Lo que se haya agregado mientras viajaba queda en el borrador
    const sent = new Set(items.map((i) => i.id));
    setDraft((cur) => ({ orderId: newId(), guests: 0, items: cur.items.filter((i) => !sent.has(i.id)) }));
    setAllNow(false);
    setCourse(0);
    setView('pedido');
    return data as { order: DiningOrder; tickets: number };
  };
  const send = async () => {
    const ok = await act('send', async () => {
      const data = await pushDraft();
      toast.success(`${title}: ${data.tickets ? (holding.length ? 'mandado a preparar. Lo demás espera a que lo marches' : 'mandado a preparar') : holding.length ? 'queda esperando a que lo marches' : 'agregado a la cuenta'}`);
    });
    // Ya está: se vuelve al salón (si mientras viajaba cargaron algo más, se queda)
    if (ok && draftCount.current === 0) onClose();
  };
  const waiting = pending.filter((i) => i.held);
  const waitingCourses = [...new Set(waiting.map((i) => i.course || 0))].sort();
  const fire = (course?: number) => act('fire', () => api.post(`/gastro/orders/${order!.id}/fire`, { course }), course ? `Marchá: ${courseName(course)}` : 'Marchado');
  const booked = table && !order ? reservationNow(reservations, table.id) : undefined;
  // Con cubierto, al abrir la mesa se pregunta cuántos son (reservations llega con el estado del salón: antes no se sabe si la mesa está abierta)
  const [noCover, setNoCover] = useState(false);
  useEffect(() => { if (order) setNoCover(true); }, [!!order]); // eslint-disable-line react-hooks/exhaustive-deps
  const askGuests = !noCover && !busy && !charging && config.coverPrice > 0 && !!table && !order && !guests && !booked && reservations !== undefined;
  const seat = (r: Reservation) => act('seat', async () => { const { data } = await api.post(`/gastro/reservations/${r.id}/seat`, { tableId: table!.id }); onMoved(data); }, `${r.name}, en la mesa`);

  const setGuests = (n: number) => {
    const g = Math.max(0, Math.min(99, n));
    if (!order) setDraft((d) => ({ ...d, guests: g }));
    else act('guests', () => api.patch(`/gastro/orders/${order.id}`, { guests: g }));
  };
  const charge = async (picks?: Record<string, number>, parts?: number) => {
    if (picks && draft.items.length) { toast.error('Hay platos sin mandar a la cocina. Mandalos o quitalos antes de cobrar una parte.', { duration: 6000 }); setSheet(null); setView('pedido'); return; }
    setSheet(null);
    // Lo que falta mandar se manda y se cobra de una
    if (draft.items.length) await act('charge', async () => onCharge((await pushDraft(true)).order));
    else if (order) await act('charge', () => onCharge(order, picks, parts));
  };
  const bill = (split?: number) => act('bill', async () => {
    if (!order) return;
    if (canCharge) {
      await printBill(order, split);
      await api.patch(`/gastro/orders/${order.id}`, { billAt: true });
    } else {
      await api.patch(`/gastro/orders/${order.id}`, { billAt: true, printBill: true });
      toast.success('Cuenta pedida a la caja');
    }
  });

  const leave = () => {
    if (draft.items.length) toast(`Te quedaron ${qty(count)} sin mandar en ${title}`, { icon: '⚠️' });
    // Se abrió la mesa y no se pidió nada: no queda la cantidad de personas para los próximos
    if (!order && !draft.items.length) { try { localStorage.removeItem(key); } catch { /* */ } }
    onClose();
  };

  const accountList = (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4">
      <div className="flex items-center justify-between py-3 border-b border-slate-100 dark:border-slate-800">
        {table || order?.type === 'MESA' ? (
          <>
            <span className="text-medio text-slate-600 dark:text-slate-300">Personas{config.coverPrice > 0 && <span className="text-chico text-slate-400"> · cubierto {money(config.coverPrice)}</span>}</span>
            <span className="flex items-center gap-1">
              <IconButton icon={Minus} label="Una persona menos" variant="secundario" disabled={!guests || !!busy} onClick={() => setGuests(guests - 1)} />
              <span className="w-9 text-center text-grande font-bold tabular-nums">{guests}</span>
              <IconButton icon={Plus} label="Una persona más" variant="secundario" disabled={!!busy} onClick={() => setGuests(guests + 1)} />
            </span>
          </>
        ) : order && (
          <div className="text-medio text-slate-600 dark:text-slate-300 space-y-0.5">
            {order.address && <p>{order.address}</p>}{order.phone && <p>{order.phone}</p>}{order.notes && <p className="italic">{order.notes}</p>}
          </div>
        )}
      </div>

      {booked && (
        <div className="mt-3 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-900 px-4 py-3 flex items-center gap-3">
          <CalendarClock className="size-5 text-violet-700 shrink-0" />
          <span className="flex-1 min-w-0 text-medio text-violet-950 dark:text-violet-100"><b>Reservada {hhmm(booked.time)}</b> · {booked.name} ({booked.guests})</span>
          <Button variant="principal" loading={busy === 'seat'} onClick={() => seat(booked)}>Llegaron</Button>
        </div>
      )}

      {waitingCourses.length > 0 && (
        <div className="mt-3 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900 p-3">
          <p className="flex items-center gap-1.5 text-medio font-semibold text-orange-950 dark:text-orange-100"><Hourglass className="size-4" /> Esperan que los marches</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {waitingCourses.map((c) => <Button key={c} icon={Flame} variant="principal" size="grande" loading={busy === 'fire'} disabled={!!busy} onClick={() => fire(c)}>Marchar {courseName(c).toLowerCase() || 'lo que espera'}</Button>)}
          </div>
        </div>
      )}

      {!!order?.ready && (
        <button onClick={() => act('delivered', () => api.post(`/gastro/orders/${order.id}/delivered`))} className="mt-3 w-full rounded-xl bg-emerald-600 text-white px-4 py-3 text-medio font-semibold flex items-center gap-2">
          <Bell className="size-5" /> La cocina avisó que está listo <span className="ml-auto underline">Ya lo llevé</span>
        </button>
      )}

      {draft.items.length > 0 && (
        <section className="mt-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3">
          <h3 className="text-chico font-bold text-amber-900 dark:text-amber-200 mb-1">Sin mandar todavía</h3>
          {draft.items.map((d) => {
            const l = draftLabel(d);
            return (
              <div key={d.id} className="flex items-center gap-2 py-1.5">
                <button className="flex-1 min-w-0 text-left" onClick={() => setEditing({ d, isNew: false })}>
                  <span className="block text-medio font-semibold text-slate-900 dark:text-white leading-snug">{l.name}</span>
                  {l.extras.length > 0 && <span className="block text-chico text-slate-600 dark:text-slate-300">+ {l.extras.join(', ')}</span>}
                  <span className="flex items-center gap-1 text-chico text-amber-800 dark:text-amber-200">{!!d.course && <b className={willHold(d) ? 'text-orange-700' : ''}>{courseName(d.course)}{willHold(d) ? ' (espera)' : ''} ·</b>}{d.note ? <i>{d.note}</i> : <><Pencil className="size-3" /> Aclaración</>}</span>
                </button>
                <IconButton icon={d.quantity <= 1 ? Trash2 : Minus} label="Uno menos" variant="secundario" size="grande" onClick={() => setQty(d, d.quantity - 1)} />
                <span className="w-7 text-center text-grande font-bold tabular-nums">{qty(d.quantity)}</span>
                <IconButton icon={Plus} label="Uno más" variant="secundario" size="grande" onClick={() => setQty(d, d.quantity + 1)} />
              </div>
            );
          })}
        </section>
      )}

      {pending.length > 0 && (
        <ul className="mt-2">
          {pending.map((i) => {
            const left = Math.round((i.quantity - i.paidQty) * 1000) / 1000;
            return (
              <li key={i.id} className="flex items-start gap-3 py-2.5 border-b border-slate-100 dark:border-slate-800">
                <span className="w-7 shrink-0 text-medio font-bold tabular-nums text-slate-900 dark:text-white">{qty(left)}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-medio text-slate-900 dark:text-white leading-snug">{i.name}</span>
                  {i.extras.length > 0 && <span className="block text-chico text-slate-500">+ {i.extras.map((e) => e.name).join(', ')}</span>}
                  {i.note && <span className="block text-chico italic text-amber-700 dark:text-amber-300">{i.note}</span>}
                  {i.held ? <span className="inline-flex items-center gap-1 mt-0.5 text-chico font-bold text-orange-700"><Hourglass className="size-3" /> {courseName(i.course)}: espera</span>
                    : !!i.course && <span className="block text-chico text-slate-400">{courseName(i.course)}</span>}
                </span>
                <span className="text-medio font-semibold tabular-nums text-slate-900 dark:text-white">{money(left * i.unitPrice)}</span>
                <button aria-label={`Anular ${i.name}`} title="Anular" onClick={() => setVoiding(i)} className="p-1.5 -m-1 text-slate-400 hover:text-red-600"><Trash2 className="size-4" /></button>
              </li>
            );
          })}
        </ul>
      )}
      {!pending.length && !draft.items.length && <p className="py-12 text-center text-medio text-slate-500">Elegí los platos de la carta.</p>}
    </div>
  );

  const footer = (
    <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] space-y-2.5 bg-white dark:bg-slate-900">
      {pending.length > 0 && (
        <div className="flex items-baseline justify-between">
          <span className="text-medio text-slate-600 dark:text-slate-300">A cobrar{order!.paidTotal > 0 && <span className="text-chico"> (ya pagaron {money(order!.paidTotal)})</span>}</span>
          <span className="text-titulo font-bold tabular-nums text-slate-900 dark:text-white">{money(order!.total)}</span>
        </div>
      )}
      {(holding.length > 0 || allNow) && (
        <label className="flex items-center gap-2 text-medio text-slate-700 dark:text-slate-200 cursor-pointer">
          <input type="checkbox" className="size-5 accent-rose-600" checked={allNow} onChange={(e) => setAllNow(e.target.checked)} />
          Mandar todo junto ya {!allNow && <span className="text-chico text-slate-500">({qty(holding.reduce((t, d) => t + d.quantity, 0))} esperan)</span>}
        </label>
      )}
      {draft.items.length > 0 && <Button variant="principal" size="grande" icon={Send} loading={busy === 'send'} className="w-full !h-12" onClick={send}>Mandar a preparar ({qty(count)}) · {money(draftTotal)}</Button>}
      <div className="flex gap-2">
        {pending.length > 0 && <Button size="grande" icon={canCharge ? Printer : Receipt} loading={busy === 'bill'} className="flex-1 !px-2" onClick={() => bill()}>{canCharge ? 'Cuenta' : 'Pedir la cuenta'}</Button>}
        {canCharge && pending.length > 0 && !draft.items.length && <Button size="grande" icon={Split} className="flex-1 !px-2" onClick={() => setSheet('divide')}>Dividir</Button>}
        {canCharge && <Button variant={draft.items.length ? 'secundario' : 'cobrar'} size="grande" icon={Wallet} loading={busy === 'charge'} className="flex-[1.4]" onClick={() => charge()}>{draft.items.length ? 'Mandar y cobrar' : 'Cobrar'}</Button>}
      </div>
    </div>
  );

  // Esc cierra la mesa. Si hay otra ventana arriba, Modal atiende el Esc y no llega hasta acá
  const latest = useRef(leave);
  latest.current = leave;
  if (leaveRef) leaveRef.current = leave;
  useEffect(() => {
    if (!asWindow || charging) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); latest.current(); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [asWindow, charging]);

  return (
    <div className="h-full flex flex-col bg-white dark:bg-slate-900">
      <header className={`salon-barra shrink-0 flex items-center gap-3 ${asWindow ? 'pl-5' : 'pl-3'} pr-3 py-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]`}>
        {!asWindow && <IconButton icon={ArrowLeft} label="Volver al salón" size="grande" className="en-barra" onClick={leave} />}
        <div className="min-w-0 flex-1">
          <h1 className="text-[24px] leading-tight font-extrabold tracking-tight text-white truncate">{title}</h1>
          {(mozoName || (order?.type === 'MESA' && order.clientName)) && <p className="text-chico text-white/80 truncate">{[order!.type === 'MESA' ? order!.clientName : '', mozoName ? `Mozo: ${mozoName}` : ''].filter(Boolean).join(' · ')}</p>}
        </div>
        {offline && <span className="flex items-center gap-1 text-chico font-semibold text-white"><WifiOff className="size-4" /> Sin conexión</span>}
        {order && <IconButton icon={MoreHorizontal} label="Más opciones" size="grande" variant="secundario" className="en-barra" onClick={() => setSheet('more')} />}
        {asWindow && <IconButton icon={X} label="Cerrar (Esc)" size="grande" className="en-barra" onClick={leave} />}
      </header>

      <div className="lg:hidden shrink-0 grid grid-cols-2 p-2 gap-1 bg-slate-100 dark:bg-slate-950">
        {(['carta', 'pedido'] as const).map((v) => (
          <button key={v} onClick={() => setView(v)} className={`h-11 rounded-xl text-medio font-bold ${view === v ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500'}`}>
            {v === 'carta' ? 'Carta' : `Pedido${count ? ` · ${qty(count)} sin mandar` : ''}`}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 flex">
        <div className={`${view === 'carta' ? 'flex' : 'hidden'} lg:flex flex-1 min-w-0 flex-col salon-piso`}>
          {config.courses && (table || order?.type === 'MESA') && (
            <div className="shrink-0 px-3 pt-3 flex items-center gap-2 overflow-x-auto scrollbar-hide">
              <span className="text-chico font-semibold text-[#4A3A20] dark:text-slate-200 shrink-0">Tanda:</span>
              {COURSES.map((c) => (
                <button key={c.id} onClick={() => setCourse(c.id)} aria-pressed={course === c.id}
                  className={`h-10 px-3.5 rounded-xl text-medio font-semibold whitespace-nowrap shrink-0 ${course === c.id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'}`}>
                  {c.id === 0 ? 'Sale ya' : c.label}
                </button>
              ))}
            </div>
          )}
          <MenuGrid onPick={pick} draft={draft.items} soldOut={soldOut} short={short} />
          {draft.items.length > 0 && (
            <div className="lg:hidden shrink-0 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] bg-white border-t border-slate-200">
              <Button variant="principal" size="grande" className="w-full !h-12" onClick={() => setView('pedido')}>Ver pedido ({qty(count)}) · {money(draftTotal)}</Button>
            </div>
          )}
        </div>
        <aside className={`${view === 'pedido' ? 'flex' : 'hidden'} lg:flex w-full lg:w-[400px] shrink-0 flex-col lg:border-l border-slate-200 dark:border-slate-800`}>
          {accountList}
          {(pending.length > 0 || draft.items.length > 0) && footer}
        </aside>
      </div>

      {askGuests && (
        <Modal open onClose={() => setNoCover(true)} title={`${title}: ¿cuántos son?`} description={`Para cobrar el cubierto (${money(config.coverPrice)} por persona).`} size="chico" cancelLabel="Sin cubierto" actions={<Button onClick={() => setNoCover(true)}>Sin cubierto</Button>}>
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <button key={n} type="button" onClick={() => { setNoCover(true); setGuests(n); }} className="h-14 rounded-xl border border-slate-200 dark:border-slate-700 text-[20px] font-bold tabular-nums text-slate-900 dark:text-white hover:bg-rose-50 hover:border-rose-500 dark:hover:bg-slate-800 cursor-pointer">{n}</button>)}
          </div>
        </Modal>
      )}
      {editing && (
        <ItemSheet draft={editing.d} isNew={editing.isNew} onClose={() => setEditing(null)}
          onRemove={() => { setQty(editing.d, 0); setEditing(null); }}
          onSave={(d) => { if (editing.isNew) add(d); else setDraft((cur) => ({ ...cur, items: cur.items.map((x) => (x.id === d.id ? d : x)) })); setEditing(null); }} />
      )}
      {sheet === 'more' && order && (
        <Modal open onClose={() => setSheet(null)} title={title} size="chico" cancelLabel="Volver">
          <div className="space-y-2">
            {order.type === 'MESA' && <Option icon={ArrowLeftRight} text="Cambiar de mesa" onClick={() => setSheet('move')} />}
            {order.type === 'MESA' && canCharge && waiters.length > 0 && <Option icon={UserRound} text="Anotar el mozo" hint={mozoName || undefined} onClick={() => setSheet('waiter')} />}
            {orders.length > 1 && <Option icon={Combine} text="Juntar con otra mesa" onClick={() => setSheet('merge')} />}
            {!canCharge && pending.length > 0 && <Option icon={Receipt} text="Dividir en partes iguales" onClick={() => setSheet('equal')} />}
            {order.type === 'MESA' && <Option icon={HandCoins} text="Anotar propina" hint={order.userName ? `de ${order.userName}` : undefined} onClick={() => setSheet('tip')} />}
            <Option icon={Trash2} text={pending.length ? 'Cancelar todo el pedido' : 'Liberar la mesa'} danger onClick={() => setSheet('cancel')} />
          </div>
        </Modal>
      )}
      {sheet === 'tip' && order && <TipModal order={order} onClose={() => setSheet(null)} />}
      {sheet === 'waiter' && order && (
        <Modal open onClose={() => setSheet(null)} title={`¿Qué mozo lleva ${title}?`} size="chico" cancelLabel="Volver">
          <div className="space-y-2">
            {waiters.map((w) => <Option key={w} icon={UserRound} text={w} hint={w === order.userName ? 'Ya está anotado' : undefined} onClick={() => act('waiter', async () => { await api.patch(`/gastro/orders/${order.id}`, { waiter: w }); setSheet(null); }, `${title}: mozo ${w}`)} />)}
          </div>
        </Modal>
      )}
      {sheet === 'move' && order && (
        <Modal open onClose={() => setSheet(null)} title="¿A qué mesa pasa?" size="mediano" cancelLabel="Volver">
          {config.areas.map((a) => {
            const free = a.tables.filter((t) => !orders.some((o) => o.tableId === t.id));
            return free.length > 0 && (
              <div key={a.id} className="mb-4">
                {config.areas.length > 1 && <p className="text-chico font-semibold text-slate-500 mb-2">{a.name}</p>}
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {free.map((t) => <Button key={t.id} size="grande" disabled={!!busy} className="!px-1" onClick={() => act('move', async () => { const { data } = await api.patch(`/gastro/orders/${order.id}`, { tableId: t.id }); setSheet(null); await refresh(); onMoved(data); }, 'Listo')}>{t.name}</Button>)}
                </div>
              </div>
            );
          })}
        </Modal>
      )}
      {sheet === 'merge' && order && (
        <Modal open onClose={() => setSheet(null)} title="¿Con cuál se junta?" description={`Todo lo de ${title} pasa a la otra cuenta.`} size="chico" cancelLabel="Volver">
          <div className="space-y-2">
            {orders.filter((o) => o.id !== order.id).map((o) => (
              <Option key={o.id} icon={Combine} text={o.label} hint={money(o.total)} onClick={() => act('merge', async () => { const { data } = await api.post(`/gastro/orders/${order.id}/merge`, { intoId: o.id }); setSheet(null); await refresh(); onMoved(data); }, 'Cuentas juntadas')} />
            ))}
          </div>
        </Modal>
      )}
      {sheet === 'split' && order && <SplitModal items={pending} onClose={() => setSheet(null)} onCharge={charge} />}
      {sheet === 'divide' && order && (
        <Modal open onClose={() => setSheet(null)} title="¿Cómo dividen la cuenta?" size="chico" cancelLabel="Volver">
          <div className="space-y-2">
            <Option icon={Split} text="En partes iguales" hint="Todos ponen lo mismo" onClick={() => setSheet('equal')} />
            <Option icon={Receipt} text="Cada uno paga lo suyo" hint="Elegís los platos" onClick={() => setSheet('split')} />
          </div>
        </Modal>
      )}
      {sheet === 'equal' && order && <EqualModal total={Math.max(0, order.total - promosOfOrder(order).reduce((t, p) => t + p.discount, 0))} guests={order.guests} busy={busy === 'bill'} canCharge={canCharge} onClose={() => setSheet(null)} onPrint={(n) => bill(n)} onCharge={(n) => charge(undefined, n)} />}
      {sheet === 'cancel' && order && (
        <VoidModal title={pending.length ? `Cancelar ${title}` : `Liberar ${title}`} simple={!pending.length} needPin={!isAdmin && (config.voidPin === 'all' || (config.voidPin === 'mozo' && role === 'MOZO'))} onClose={() => setSheet(null)}
          onConfirm={async ({ reason, password }) => { if (await act('cancel', () => api.post(`/gastro/orders/${order.id}/cancel`, { reason, password }), 'Listo')) { setDraft({ orderId: newId(), guests: 0, items: [] }); setSheet(null); onClose(); } }} />
      )}
      {voiding && order && (
        <VoidModal title={`Anular ${voiding.name}`} max={Math.round((voiding.quantity - voiding.paidQty) * 1000) / 1000} needPin={!isAdmin && (config.voidPin === 'all' || (config.voidPin === 'mozo' && role === 'MOZO'))} onClose={() => setVoiding(null)}
          onConfirm={async (v) => { if (await act('void', () => api.post(`/gastro/orders/${order.id}/items/${voiding.id}/void`, v), 'Anulado')) setVoiding(null); }} />
      )}
    </div>
  );
}

function Option({ icon: Icon, text, hint, onClick, danger }: { icon: any; text: string; hint?: string; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={`w-full min-h-[52px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center gap-3 text-medio font-semibold text-left hover:bg-slate-50 dark:hover:bg-slate-800 ${danger ? 'text-red-600' : 'text-slate-800 dark:text-slate-100'}`}>
      <Icon className="size-5 shrink-0" /> <span className="flex-1">{text}</span> {hint && <span className="text-chico font-normal text-slate-500">{hint}</span>}
    </button>
  );
}

/** La carta: categorías arriba, platos grandes para tocar */
function MenuGrid({ onPick, draft, soldOut, short }: { onPick: (p: any) => void; draft: Draft[]; soldOut: string[]; short: Record<string, string> }) {
  const products = usePOSStore((s) => s.products);
  const allergens = useGastroConfig((s) => s.config.allergens) || {};
  const categories = usePOSStore((s) => s.categories);
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const { tabs, list } = useMemo(() => {
    const byId = new Map(categories.map((c: any) => [c.id, c]));
    const rootOf = (id?: string): any => { let c = id ? byId.get(id) : null; for (let i = 0; c?.parentCategoryId && byId.get(c.parentCategoryId) && i < 6; i++) c = byId.get(c.parentCategoryId); return c; };
    const rows = products
      .filter((p: any) => p.isActive !== false && !NOT_MENU.includes(p.id))
      .map((p: any) => ({ p, root: rootOf(p.categoryId) }))
      .filter((r) => !isSupply(r.root?.name) && !isSupply((byId.get(r.p.categoryId) as any)?.name));
    const roots = new Map<string, any>();
    for (const r of rows) if (r.root) roots.set(r.root.id, r.root);
    const tabList = [...roots.values()].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || String(a.name).localeCompare(b.name, 'es'));
    // Como en la carta: por categoría, en el orden que las puso el dueño
    const pos = new Map(tabList.map((c, n) => [c.id, n]));
    rows.sort((a, b) => (pos.get(a.root?.id) ?? 99) - (pos.get(b.root?.id) ?? 99));
    const term = norm(q.trim());
    const found = rows.filter((r) => (term ? norm(r.p.name).includes(term) : !cat || r.root?.id === cat)).map((r) => r.p);
    return { tabs: tabList, list: collapseVariantGroups(found, products).slice(0, 300) };
  }, [products, categories, cat, q]);
  const inDraft = (p: any) => { const ids = p._isVariantGroup ? p._variants.map((v: any) => v.id) : [p.id]; return draft.filter((d) => ids.includes(d.productId)).reduce((t, d) => t + d.quantity, 0); };

  return (
    <>
      <div className="shrink-0 p-3 space-y-2.5">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la carta" className="w-full h-11 pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[16px] outline-none focus:border-rose-500" />
        </div>
        <div className="flex gap-2 overflow-x-auto scrollbar-hide">
          {[{ id: '', name: 'Todo' }, ...tabs].map((c) => (
            <button key={c.id} onClick={() => { setCat(c.id); setQ(''); }} className={`h-11 px-4 rounded-xl text-medio font-semibold whitespace-nowrap shrink-0 ${cat === c.id && !q ? 'bg-[#0A4434] text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'}`}>{c.id ? `${foodEmoji(c.name)} ` : ''}{c.name}</button>
          ))}
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pt-2 pb-3">
        <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(158px,1fr))]">
          {list.map((p: any) => {
            const n = inDraft(p);
            const ids: string[] = p._isVariantGroup ? p._variants.map((v: any) => v.id) : [p.id];
            const out = ids.every((x) => soldOut.includes(x));
            const lack = !out && ids.every((x) => short[x]) ? short[ids[0]] : '';
            const tags = allergens[ids[0]] || [];
            return (
              <button key={p.id} onClick={() => onPick(p)} aria-label={out ? `${p.name}, agotado` : undefined} className={`relative min-h-[92px] rounded-2xl border-2 bg-white dark:bg-slate-900 p-3 text-left flex gap-2.5 active:scale-[0.97] transition ${out ? 'opacity-50 grayscale border-transparent' : n ? 'border-amber-500' : 'border-transparent shadow-[0_1px_3px_rgba(15,23,42,0.1)]'}`}>
                {out && <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md bg-red-600 text-white text-[11px] font-bold px-1.5 py-0.5"><Ban className="size-3" /> Agotado</span>}
                {lack && <span className="absolute top-2 right-2 max-w-[60%] truncate rounded-md bg-amber-500 text-white text-[11px] font-bold px-1.5 py-0.5" title={lack}>{lack}</span>}
                {p.imageUrl && <ProductThumb src={p.imageUrl} className="size-12 rounded-lg shrink-0" />}
                <span className="min-w-0 flex-1 flex flex-col">
                  <span className="text-medio font-semibold text-slate-900 dark:text-white leading-snug line-clamp-3">{p.name}</span>
                  {tags.length > 0 && <DietChips tags={tags} small />}
                  <span className="mt-auto pt-1 text-medio font-bold tabular-nums text-slate-600 dark:text-slate-300">{p._isVariantGroup ? `desde ${money(Math.min(...p._variants.map((v: any) => Number(v.salePrice))))}` : money(p.salePrice)}</span>
                </span>
                {n > 0 && <span className="absolute -top-2 -right-1 min-w-[26px] h-[26px] px-1.5 rounded-full bg-amber-500 text-white text-chico font-bold flex items-center justify-center">{qty(n)}</span>}
              </button>
            );
          })}
        </div>
        {!list.length && <p className="py-14 text-center text-medio text-slate-500">{q ? 'No hay platos con ese nombre.' : 'Todavía no cargaste productos.'}</p>}
      </div>
    </>
  );
}

function SplitModal({ items, onClose, onCharge }: { items: DiningItem[]; onClose: () => void; onCharge: (picks: Record<string, number>) => void }) {
  const [picks, setPicks] = useState<Record<string, number>>({});
  const total = items.reduce((t, i) => t + (picks[i.id] || 0) * i.unitPrice, 0);
  return (
    <Modal open onClose={onClose} title="¿Qué paga ahora?" description="Lo demás queda en la cuenta." size="mediano" confirmLabel={`Cobrar ${money(total)}`} confirmVariant="cobrar" confirmDisabled={!(total > 0)} onConfirm={() => onCharge(picks)}>
      <ul>
        {items.map((i) => {
          const left = Math.round((i.quantity - i.paidQty) * 1000) / 1000;
          const n = picks[i.id] || 0;
          const set = (v: number) => setPicks({ ...picks, [i.id]: Math.max(0, Math.min(left, v)) });
          return (
            <li key={i.id} className="flex items-center gap-2 py-2 border-b border-slate-100 dark:border-slate-800">
              <button className="flex-1 min-w-0 text-left" onClick={() => set(n ? 0 : left)}>
                <span className="block text-medio font-medium text-slate-900 dark:text-white">{i.name}</span>
                <span className="block text-chico text-slate-500">{money(i.unitPrice)} c/u</span>
              </button>
              <IconButton icon={Minus} label="Menos" variant="secundario" size="grande" disabled={!n} onClick={() => set(n - 1)} />
              <span className={`w-14 text-center text-medio tabular-nums ${n ? 'font-bold' : 'text-slate-400'}`}>{qty(n)} de {qty(left)}</span>
              <IconButton icon={Plus} label="Más" variant="secundario" size="grande" disabled={n >= left} onClick={() => set(n + 1)} />
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

function EqualModal({ total, guests, busy, canCharge, onClose, onPrint, onCharge }: { total: number; guests: number; busy: boolean; canCharge: boolean; onClose: () => void; onPrint: (n: number) => void; onCharge: (n: number) => void }) {
  const [n, setN] = useState(Math.min(30, Math.max(2, guests || 2)));
  return (
    <Modal open onClose={onClose} title="¿Entre cuántos?" size="chico" onConfirm={canCharge ? () => onCharge(n) : undefined}
      actions={canCharge ? <><Button icon={Printer} loading={busy} onClick={() => onPrint(n)}>Imprimir cuenta</Button><Button variant="cobrar" icon={Wallet} onClick={() => onCharge(n)}>Cobrar</Button></> : undefined}>
      <div className="flex items-center justify-center gap-3 py-2">
        <IconButton icon={Minus} label="Menos" variant="secundario" size="grande" disabled={n <= 2} onClick={() => setN(n - 1)} />
        <span className="text-titulo font-bold tabular-nums w-32 text-center">{n} personas</span>
        <IconButton icon={Plus} label="Más" variant="secundario" size="grande" disabled={n >= 30} onClick={() => setN(n + 1)} />
      </div>
      <p className="text-center text-cifra font-bold tabular-nums mt-3">{money(Math.ceil(total / n))} <span className="text-medio font-normal text-slate-500">cada uno</span></p>
    </Modal>
  );
}

const REASONS = ['Se equivocó el mozo', 'El cliente cambió de idea', 'Vino mal', 'No había'];
function VoidModal({ title, max, simple, needPin, onClose, onConfirm }: { title: string; max?: number; simple?: boolean; needPin: boolean; onClose: () => void; onConfirm: (v: { quantity?: number; reason: string; password?: string }) => Promise<void> }) {
  const [n, setN] = useState(max || 1);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const pin = needPin && !simple;
  const go = async () => { setBusy(true); await onConfirm({ quantity: max ? n : undefined, reason: reason || 'Mesa liberada', password: password || undefined }); setBusy(false); };
  return (
    <Modal open onClose={onClose} title={title} size="chico" confirmLabel={simple ? 'Liberar' : 'Anular'} confirmVariant="peligro" confirmLoading={busy} confirmDisabled={!simple && (!reason.trim() || (pin && !password))} onConfirm={go} cancelLabel="Volver">
      {!simple && (
        <div className="space-y-4">
          {!!max && max > 1 && (
            <div className="flex items-center justify-between">
              <span className="text-medio">¿Cuántos?</span>
              <span className="flex items-center gap-1">
                <IconButton icon={Minus} label="Menos" variant="secundario" disabled={n <= 1} onClick={() => setN(n - 1)} />
                <span className="w-9 text-center text-grande font-bold tabular-nums">{qty(n)}</span>
                <IconButton icon={Plus} label="Más" variant="secundario" disabled={n >= max} onClick={() => setN(Math.min(max, n + 1))} />
              </span>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className={`h-10 px-3 rounded-xl border text-medio ${reason === r ? 'bg-slate-900 border-slate-900 text-white dark:bg-white dark:text-slate-900' : 'border-slate-200 dark:border-slate-700'}`}>{r}</button>)}
          </div>
          <Field label="Motivo"><Input value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} /></Field>
          {pin && <Field label="Clave del encargado"><Input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
          <p className="text-chico text-slate-500">Queda registrado y la cocina recibe el aviso.</p>
        </div>
      )}
    </Modal>
  );
}
