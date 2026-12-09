import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Ban, BarChart3, Bell, Bike, CalendarClock, CheckCheck, ChefHat, ChevronRight, Clock, HandCoins, LayoutGrid, Map as MapIcon, MoreHorizontal, Plus, Printer, Receipt, ShoppingBag, ShoppingCart, SlidersHorizontal, TriangleAlert, Users, UtensilsCrossed, WifiOff, type LucideIcon } from 'lucide-react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { useWorkRole } from '../../services/workRole';
import { useMobileFocus } from '../mobile/MobileShell';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Field, Input } from '../ui/Field';
import { money } from '../mobile/ui';
import OrderPanel from './OrderPanel';
import TableCheckout, { startTableCharge, type TableCharge } from './TableCheckout';
import { QrOrdersBar } from './qrOrders';
import { errorText, newId, useGastroConfig, useGastroPoll, type DiningOrder, type Reservation, type SalonState } from './gastroApi';
import { ReservationsSheet, SoldOutSheet, hhmm, reservationNow, useReadyAlerts } from './restaurant';
import FloorPlan, { Chairs, STATE_LOOK, inState, tableAlert, tableState, type TableState } from './FloorPlan';
import AdminAccessButton, { useOwnerAccess } from './AdminAccess';

const STATES: TableState[] = ['libre', 'ocupada', 'lista', 'cuenta', 'reservada'];
const minutes = (d: string) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 60_000));
const since = (d: string) => { const m = minutes(d); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

const WIDE = '(min-width: 1024px)';
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/** El salón: todas las mesas de un vistazo, y los pedidos para llevar o con envío que faltan cobrar */
export default function SalonScreen() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { config, loaded, load } = useGastroConfig();
  const { data, offline, refresh } = useGastroPoll<SalonState>('/gastro/state');
  const role = useWorkRole();
  const isAdmin = useOwnerAccess();
  const [area, setArea] = useState('');
  const [newOrder, setNewOrder] = useState<'LLEVAR' | 'DELIVERY' | null>(null);
  /** Mirar solo las mesas en un estado */
  const [only, setOnly] = useState<TableState | null>(null);
  const [sheet, setSheet] = useState<'reservas' | 'agotados' | null>(null);
  /** Plano del salón o grilla de mesas: lo elige cada equipo */
  const [layout, setLayout] = useState<'plano' | 'grilla'>(() => (localStorage.getItem('ventra_salon_layout') === 'plano' ? 'plano' : 'grilla'));
  useEffect(() => { try { localStorage.setItem('ventra_salon_layout', layout); } catch { /* */ } }, [layout]);
  useReadyAlerts(data?.orders, role === 'MOZO');
  const soldOut = data?.soldOut || [];
  const reservations = data?.reservations;
  useEffect(() => { load().catch(() => undefined); }, [load]);

  const orders = data?.orders || [];
  const tableId = params.get('mesa');
  const orderId = params.get('pedido');
  const tables = useMemo(() => config.areas.flatMap((a) => a.tables), [config.areas]);
  const table = tableId ? tables.find((t) => t.id === tableId) : undefined;
  const order = tableId ? orders.find((o) => o.tableId === tableId) : orderId ? orders.find((o) => o.id === orderId) : undefined;
  const opened = !!(table || (orderId && order));
  useMobileFocus(opened);
  const close = () => setParams({}, { replace: true });
  // El pedido para llevar que estaba abierto se cobró o se canceló en otro lado
  useEffect(() => { if (orderId && data && !order) close(); }, [orderId, !!order, !!data]); // eslint-disable-line react-hooks/exhaustive-deps

  // En el celular la mesa ocupa toda la pantalla; en la PC se abre en una ventana y el salón sigue atrás
  const wide = useWide();
  const [charge, setCharge] = useState<TableCharge | null>(null);
  const starting = useRef(false);
  const startCharge = async (o: DiningOrder, picks?: Record<string, number>, parts?: number) => {
    if (starting.current) return;
    starting.current = true;
    try {
      const r = await startTableCharge(o, picks, parts);
      if (r === 'mostrador') { toast('Para cobrar, primero abrí la caja', { icon: '🔒' }); navigate('/pos'); } else if (r) setCharge(r);
    } finally { starting.current = false; }
  };
  const leavePanel = useRef<() => void>(() => undefined);
  const panel = opened && (
    <OrderPanel key={table?.id || order!.id} order={order || null} table={table || null} orders={orders} offline={offline} onClose={close} refresh={refresh} asWindow={wide} leaveRef={leavePanel} onCharge={startCharge} charging={!!charge}
      soldOut={soldOut} reservations={reservations} short={data?.short} waiters={data?.waiters}
      onMoved={(o) => { refresh().catch(() => undefined); setParams(o.tableId ? { mesa: o.tableId } : { pedido: o.id }, { replace: true }); }} />
  );
  const checkout = charge && (
    <TableCheckout key={charge.orderId} charge={charge} onEnd={(paid) => {
      setCharge(null);
      if (!paid) return;
      // Quedó todo pago: se cierra la mesa. Si pagaron una parte, sigue abierta con lo que falta
      if (charge.full) close();
      refresh().catch(() => undefined);
    }} />
  );
  if (panel && !wide) return <>{panel}{checkout}</>;

  const areas = config.areas.filter((a) => a.tables.length);
  const shown = areas.find((a) => a.id === area) || areas[0];
  const away = orders.filter((o) => o.type !== 'MESA' || !tables.some((t) => t.id === o.tableId));
  const busyIn = (a: (typeof areas)[number]) => a.tables.filter((t) => orders.some((o) => o.tableId === t.id)).length;
  const mozo = role === 'MOZO';

  // Todas las mesas con su estado: de acá salen los totales y lo que pide atención
  const rows = areas.flatMap((a) => a.tables.map((t) => {
    const o = orders.find((x) => x.tableId === t.id);
    const booked = o ? undefined : reservationNow(reservations, t.id);
    return { t, areaId: a.id, o, booked, state: tableState(o, booked), alert: tableAlert(o) };
  }));
  const inArea = rows.filter((r) => r.areaId === shown?.id);
  const totals = STATES.map((k) => ({ k, n: inArea.filter((r) => inState(k, r.state)).length })).filter((x) => x.n > 0 || x.k === 'libre' || x.k === 'ocupada');
  // Si el estado filtrado se quedó sin mesas, el filtro se saca solo
  const filter = only && totals.some((x) => x.k === only && x.n) ? only : null;
  const seated = rows.filter((r) => r.o);
  const onTables = seated.reduce((t, r) => t + r.o!.total, 0);
  const people = seated.reduce((t, r) => t + (r.o!.guests || 0), 0);
  const tableName = (name: string) => (/^\d+$/.test(name) ? `Mesa ${name}` : name);
  const attention = rows.filter((r) => r.state === 'lista' || r.state === 'cuenta' || r.alert)
    .sort((x, y) => Number(y.state === 'lista') - Number(x.state === 'lista') || Number(!!y.alert) - Number(!!x.alert))
    .map((r) => ({ id: r.t.id, short: r.t.name.slice(0, 4), name: tableName(r.t.name), state: r.state, text: r.state === 'lista' ? 'Hay platos listos para llevar' : r.alert || 'Pidió la cuenta' }));
  const side = attention.length > 0 || away.length > 0;

  const menu: MenuItem[] = [
    { icon: CalendarClock, label: 'Reservas', badge: reservations?.length, onClick: () => setSheet('reservas'), small: true },
    { icon: Ban, label: 'Platos agotados', badge: soldOut.length, onClick: () => setSheet('agotados') },
    { icon: HandCoins, label: 'Cierre y propinas', onClick: () => navigate('/salon/cierre') },
    ...(mozo ? [] : [
      { icon: ShoppingCart, label: 'Mostrador', onClick: () => navigate('/pos'), small: true },
      { icon: ChefHat, label: config.kitchenScreen ? 'Cocina' : 'Comandas', onClick: () => navigate('/cocina') },
      ...(config.passScreen ? [{ icon: CheckCheck, label: 'Pase', onClick: () => navigate('/salon/pase') }] : []),
    ]),
    ...(isAdmin ? [
      { icon: BarChart3, label: 'Cuánto deja cada plato', onClick: () => navigate('/salon/informe'), line: true },
      { icon: SlidersHorizontal, label: 'Configurar el salón', onClick: () => navigate('/salon/config') },
    ] : []),
  ];

  return (
    <div className="h-full flex flex-col salon-piso">
      <header className="salon-barra shrink-0 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2 px-4 md:px-6 pt-4 pb-3">
          <h1 className="text-[26px] leading-none font-extrabold tracking-tight text-white mr-auto">Salón</h1>
          <DropMenu label="Nuevo pedido" icon={Plus} primary items={[
            { icon: ShoppingBag, label: 'Para llevar', hint: 'Lo pasa a buscar', onClick: () => setNewOrder('LLEVAR') },
            { icon: Bike, label: 'Delivery', hint: 'Se lo llevan a la casa', onClick: () => setNewOrder('DELIVERY') },
          ]} />
          <Button icon={CalendarClock} size="grande" className="en-barra max-md:hidden" onClick={() => setSheet('reservas')}>Reservas{reservations?.length ? ` (${reservations.length})` : ''}</Button>
          {!mozo && <Button icon={ShoppingCart} size="grande" className="en-barra max-md:hidden" onClick={() => navigate('/pos')}>Mostrador</Button>}
          <DropMenu label="Más" icon={MoreHorizontal} items={menu} dot={soldOut.length > 0} />
          <AdminAccessButton className="en-barra" />
        </div>
        {areas.length > 0 && (
          <div className="flex items-stretch gap-2 px-4 md:px-6 pb-4 overflow-x-auto scrollbar-hide">
            {totals.map(({ k, n }) => (
              <button key={k} aria-pressed={filter === k} disabled={!n} onClick={() => setOnly(filter === k ? null : k)} title={filter === k ? 'Ver todas' : `Ver solo: ${STATE_LOOK[k].label.toLowerCase()}`}
                className={`shrink-0 min-w-[104px] rounded-2xl px-4 py-2.5 text-left transition-colors ${filter === k ? 'bg-white/30' : 'bg-white/10 hover:bg-white/20'} ${n ? '' : 'opacity-50'}`}>
                <span className="block text-[28px] leading-none font-extrabold tabular-nums text-white">{n}</span>
                <span className="mt-1.5 flex items-center gap-1.5 text-chico font-semibold text-white/85 whitespace-nowrap"><span className="size-2.5 rounded-full shrink-0" style={{ background: STATE_LOOK[k].dot }} />{STATE_LOOK[k].label}</span>
              </button>
            ))}
            {!mozo && (
              <div className="shrink-0 ml-auto pl-4 flex flex-col justify-center text-right">
                <span className="text-[28px] leading-none font-extrabold tabular-nums text-[#D3EE5F]">{money(onTables)}</span>
                <span className="mt-1.5 text-chico font-semibold text-white/85 whitespace-nowrap">En las mesas{people > 0 ? `, ${people} ${people === 1 ? 'persona' : 'personas'}` : ''}</span>
              </div>
            )}
          </div>
        )}
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="p-4 md:p-6 pb-28 md:pb-6">
          {areas.length > 0 && (
            <div className="flex items-center gap-3 mb-5">
              {areas.length > 1 && (
                <div role="tablist" aria-label="Sectores" className="flex gap-2 min-w-0 overflow-x-auto scrollbar-hide">
                  {areas.map((a) => (
                    <button key={a.id} role="tab" aria-selected={a === shown} onClick={() => setArea(a.id)} className={`h-11 px-4 rounded-xl text-grande font-bold whitespace-nowrap ${a === shown ? 'bg-[#4A3A20] text-white dark:bg-[#F2E7D2] dark:text-[#2A241B]' : 'text-[#6B5533] dark:text-[#B9A88A] hover:bg-[#4A3A20]/10'}`}>
                      {a.name} <span className="font-semibold opacity-70 tabular-nums">{busyIn(a)}/{a.tables.length}</span>
                    </button>
                  ))}
                </div>
              )}
              <div role="tablist" aria-label="Cómo ver las mesas" className="ml-auto inline-flex rounded-xl bg-[#4A3A20]/10 dark:bg-white/10 p-1 max-md:hidden">
                {([['grilla', LayoutGrid, 'Lista'], ['plano', MapIcon, 'Plano']] as const).map(([k, Icon, label]) => (
                  <button key={k} role="tab" aria-selected={layout === k} onClick={() => setLayout(k)} className={`h-9 px-3 rounded-lg text-medio font-semibold flex items-center gap-1.5 ${layout === k ? 'bg-[#4A3A20] text-white dark:bg-[#F2E7D2] dark:text-[#2A241B]' : 'text-[#6B5533] dark:text-[#B9A88A]'}`}><Icon className="size-4" /> {label}</button>
                ))}
              </div>
            </div>
          )}
          {offline && (
            <p className="mb-4 flex items-center gap-2 rounded-xl bg-red-50 text-red-800 px-4 py-3 text-medio font-medium"><WifiOff className="size-5 shrink-0" /> Sin conexión con la caja. Lo que ves puede estar atrasado.</p>
          )}
          {!!data?.printFailing && (
            <button disabled={mozo} onClick={() => navigate('/cocina')} className="mb-4 w-full flex items-center gap-2 rounded-xl bg-red-600 text-white px-4 py-3 text-medio font-semibold text-left">
              <Printer className="size-5 shrink-0" /> {data.printFailing === 1 ? 'Hay una comanda que no se pudo imprimir' : `Hay ${data.printFailing} comandas que no se pudieron imprimir`}. {mozo ? 'Avisá en la caja.' : 'Tocá para verlas.'}
            </button>
          )}

          <QrOrdersBar tables={tables} orders={orders} refresh={refresh} />

          {loaded && !areas.length && <FirstTables isAdmin={isAdmin} />}

          {!!data?.restock?.length && (
            <button onClick={() => setSheet('agotados')} className="mb-4 w-full flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-100 px-4 py-3 text-medio font-medium text-left">
              <TriangleAlert className="size-5 shrink-0" /> Para reponer: {data.restock.slice(0, 3).map((r) => r.name).join(', ')}{data.restock.length > 3 ? ` y ${data.restock.length - 3} más` : ''}
            </button>
          )}

          <div className={side ? 'xl:grid xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6 flex flex-col gap-6' : ''}>
            <div className="min-w-0">
              {shown && layout === 'plano' && (
                <div className="max-md:hidden"><FloorPlan areaId={shown.id} tables={shown.tables} orders={orders} reservations={reservations} isAdmin={isAdmin} only={filter} onOpen={(id) => setParams({ mesa: id })} /></div>
              )}
              {/* En el celular el plano no entra: siempre la lista */}
              {shown && (
                <div className={`${layout === 'plano' ? 'md:hidden ' : ''}grid gap-x-4 gap-y-11 md:gap-x-6 pt-4 pb-4 grid-cols-[repeat(auto-fill,minmax(104px,1fr))] ${inArea.length > 24 ? 'sm:grid-cols-[repeat(auto-fill,minmax(146px,1fr))]' : 'sm:grid-cols-[repeat(auto-fill,minmax(184px,1fr))]'}`}>
                  {inArea.map((r) => <TableCard key={r.t.id} name={r.t.name} seats={r.t.seats || 4} round={!!r.t.round} mozo={data?.waiters?.find((w) => w === r.o?.userName)} order={r.o} booked={r.booked} state={r.state} alert={r.alert} dim={!!filter && !inState(filter, r.state)} onClick={() => setParams({ mesa: r.t.id })} />)}
                </div>
              )}
            </div>

            {side && (
              <aside className="space-y-5 max-xl:grid max-xl:gap-5 max-xl:space-y-0 max-xl:md:grid-cols-2 max-xl:items-start">
                {attention.length > 0 && (
                  <SideBox title="Para atender" count={attention.length}>
                    {attention.map((a) => (
                      <SideRow key={a.id} onClick={() => setParams({ mesa: a.id })} tile={a.short} color={a.state === 'lista' ? '#1673D1' : a.state === 'cuenta' ? '#F5B91F' : '#D13B2E'} ink={a.state === 'cuenta' ? '#3B2A05' : '#fff'} title={a.name} text={a.text} end={<ChevronRight className="size-5 text-slate-400" />} />
                    ))}
                  </SideBox>
                )}
                {away.length > 0 && (
                  <SideBox title="Para llevar y delivery" count={away.length}>
                    {away.map((o) => (
                      <SideRow key={o.id} onClick={() => setParams({ pedido: o.id })} tile={o.type === 'DELIVERY' ? <Bike className="size-6" /> : <ShoppingBag className="size-6" />} color={o.ready ? '#1673D1' : o.type === 'DELIVERY' ? '#D9622B' : '#8A5A2B'} ink="#fff" title={o.label}
                        text={`${o.ready ? 'Listo, ' : ''}hace ${since(o.createdAt)}${o.address ? `, ${o.address}` : ''}`} end={<b className="text-grande tabular-nums text-slate-900 dark:text-white">{money(o.total)}</b>} />
                    ))}
                  </SideBox>
                )}
              </aside>
            )}
          </div>
        </div>
      </div>
      {sheet === 'agotados' && <SoldOutSheet soldOut={soldOut} short={data?.short} restock={data?.restock} onClose={() => setSheet(null)} onChanged={() => refresh().catch(() => undefined)} />}
      {sheet === 'reservas' && <ReservationsSheet busyTables={orders.map((o) => o.tableId || '').filter(Boolean)} onClose={() => { setSheet(null); refresh().catch(() => undefined); }}
        onSeated={(o) => { setSheet(null); refresh().then(() => setParams(o.tableId ? { mesa: o.tableId } : { pedido: o.id })).catch(() => undefined); }} />}
      {newOrder && <NewOrder type={newOrder} onClose={() => setNewOrder(null)} onDone={(id) => { setNewOrder(null); refresh().then(() => setParams({ pedido: id })); }} />}
      {checkout}
      {panel && createPortal(
        <div className="anim-veil fixed inset-0 z-[8000] bg-slate-900/55 flex items-center justify-center p-5" onMouseDown={(e) => { if (e.target === e.currentTarget) leavePanel.current(); }}>
          <div role="dialog" aria-modal="true" aria-label="Pedido de la mesa" className="anim-pop w-full max-w-[1240px] h-full max-h-[860px] rounded-2xl overflow-hidden shadow-2xl">{panel}</div>
        </div>,
        document.body,
      )}
    </div>
  );
}

interface MenuItem { icon: LucideIcon; label: string; hint?: string; badge?: number; onClick: () => void; /** Solo en el celular (en la PC ya tiene su botón) */ small?: boolean; /** Raya arriba */ line?: boolean }

/** Botón que abre una lista corta de opciones */
function DropMenu({ label, icon: Icon, items, primary, dot }: { label: string; icon: LucideIcon; items: MenuItem[]; primary?: boolean; dot?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <Button icon={Icon} size="grande" variant={primary ? 'principal' : 'secundario'} aria-label={label} aria-haspopup="menu" aria-expanded={open} className={`max-sm:!px-3 ${primary ? 'en-barra-fuerte' : 'en-barra'}`} onClick={() => setOpen(!open)}><span className="max-sm:hidden">{label}</span></Button>
      {dot && <span className="absolute -top-1 -right-1 size-3 rounded-full bg-red-600 border-2 border-[#0A4434]" aria-hidden />}
      {open && (
        <div role="menu" className="anim-pop absolute right-0 top-full mt-2 z-40 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-1.5">
          {items.map((i) => (
            <button key={i.label} role="menuitem" onClick={() => { setOpen(false); i.onClick(); }} className={`w-full min-h-[48px] px-3 rounded-xl flex items-center gap-3 text-left text-medio font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 ${i.small ? 'md:hidden' : ''} ${i.line ? 'mt-1.5 relative before:absolute before:inset-x-3 before:-top-1 before:h-px before:bg-slate-200 dark:before:bg-slate-700' : ''}`}>
              <i.icon className="size-5 shrink-0 text-slate-500 dark:text-slate-400" />
              <span className="flex-1">{i.label}{i.hint && <span className="block text-chico font-normal text-slate-500 dark:text-slate-400">{i.hint}</span>}</span>
              {!!i.badge && <span className="min-w-6 h-6 px-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-chico font-bold flex items-center justify-center tabular-nums">{i.badge}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SideBox({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl overflow-hidden bg-white dark:bg-slate-900 shadow-[0_6px_14px_-6px_rgb(74_48_16/.45)]">
      <h2 className="px-4 h-12 flex items-center justify-between bg-[#4A3A20] dark:bg-[#2A241B] text-white text-grande font-bold">{title} <span className="min-w-7 h-7 px-2 rounded-full bg-white/20 text-medio flex items-center justify-center tabular-nums">{count}</span></h2>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">{children}</div>
    </section>
  );
}

function SideRow({ tile, color, ink, title, text, end, onClick }: { tile: React.ReactNode; color: string; ink: string; title: string; text: string; end: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-full px-3 py-3 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
      <span className="size-12 rounded-xl flex items-center justify-center shrink-0 text-[20px] font-extrabold" style={{ background: color, color: ink }}>{tile}</span>
      <span className="min-w-0 flex-1"><span className="block text-medio font-bold text-slate-900 dark:text-white truncate">{title}</span><span className="block text-chico text-slate-600 dark:text-slate-300 truncate">{text}</span></span>
      {end}
    </button>
  );
}

/** Una mesa vista de arriba, con sus sillas */
function TableCard({ name, seats, mozo, order, booked, state, alert, dim, onClick }: { name: string; seats: number; round?: boolean; mozo?: string; order?: DiningOrder; booked?: Reservation; state: TableState; alert: string | null; dim: boolean; onClick: () => void }) {
  const long = name.length > 4;
  return (
    <button onClick={onClick} aria-label={`Mesa ${name}${order ? `, ${money(order.total)}` : booked ? `, reservada ${hhmm(booked.time)}` : ', libre'}${alert ? `, ${alert}` : ''}`} title={alert || undefined}
      className={`relative min-h-[116px] sm:min-h-[138px] rounded-[20px] p-3 sm:p-4 flex flex-col text-left active:scale-[0.97] hover:-translate-y-0.5 transition-transform ${STATE_LOOK[state].box} ${dim ? 'opacity-30' : ''}`}>
      <Chairs seats={seats} guests={order?.guests || 0} />
      <span className="flex items-start justify-between gap-2">
        <span className={`mesa-nombre ${long ? 'text-[18px]' : 'text-[34px]'} leading-none font-extrabold tracking-tight`}>{name}</span>
        {alert ? <span className="size-7 rounded-full bg-[#D13B2E] text-white flex items-center justify-center shrink-0" aria-hidden><TriangleAlert className="size-4" /></span>
          : order && order.guests > 0 ? <span className="flex items-center gap-1 text-medio font-bold tabular-nums"><Users className="size-4" />{order.guests}</span> : null}
      </span>
      {!order && booked && <span className="mt-auto text-medio font-semibold leading-tight"><CalendarClock className="size-4 inline -mt-0.5" /> {hhmm(booked.time)} {booked.name}</span>}
      {!order && !booked && <span className="mt-auto text-medio font-semibold">Libre</span>}
      {order && (
        <span className="mt-auto pt-2 block">
          <span className="flex items-center gap-1 text-chico font-semibold opacity-90 min-w-0">
            {state === 'lista' ? <><Bell className="size-3.5 shrink-0" /> Plato listo</> : state === 'cuenta' ? <><Receipt className="size-3.5 shrink-0" /> Pide la cuenta</> : <><Clock className="size-3.5 shrink-0" /> {since(order.createdAt)}{mozo ? `, ${mozo}` : ''}</>}
          </span>
          <span className="block text-[17px] sm:text-[21px] font-extrabold tabular-nums leading-tight mt-0.5">{money(order.total)}</span>
        </span>
      )}
    </button>
  );
}

function FirstTables({ isAdmin }: { isAdmin: boolean }) {
  const save = useGastroConfig((s) => s.save);
  const [n, setN] = useState('10');
  const [busy, setBusy] = useState(false);
  const count = Math.max(0, Math.min(200, parseInt(n, 10) || 0));
  const create = async () => {
    setBusy(true);
    try {
      await save({ areas: [{ id: newId(), name: 'Salón', tables: Array.from({ length: count }, (_, i) => ({ id: newId(), name: String(i + 1) })) }] });
      toast.success('Listo, ya podés tomar pedidos');
    } catch (err) { toast.error(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <div className="max-w-md mx-auto mt-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center">
      <UtensilsCrossed className="size-9 mx-auto text-amber-600 mb-3" />
      <h2 className="text-grande font-bold text-slate-900 dark:text-white">¿Cuántas mesas tenés?</h2>
      {isAdmin ? (
        <>
          <p className="text-medio text-slate-500 mt-1 mb-4">Después les podés cambiar el nombre o sumar otro sector, como el patio.</p>
          <div className="flex gap-2 justify-center">
            <Input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, '').slice(0, 3))} className="!w-24 text-center" aria-label="Cantidad de mesas" />
            <Button variant="principal" loading={busy} disabled={!count} onClick={create}>Crear mesas</Button>
          </div>
          <p className="text-chico text-slate-500 mt-4">¿No tenés mesas? Usá Nuevo pedido, arriba.</p>
        </>
      ) : <p className="text-medio text-slate-500 mt-1">Pedile al dueño que cargue las mesas en Configurar el salón.</p>}
    </div>
  );
}

function NewOrder({ type, onClose, onDone }: { type: 'LLEVAR' | 'DELIVERY'; onClose: () => void; onDone: (id: string) => void }) {
  const [id] = useState(newId);
  const [f, setF] = useState({ clientName: '', phone: '', address: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { onDone((await api.post('/gastro/orders', { id, type, ...f })).data.id); } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  return (
    <Modal open onClose={onClose} title={type === 'DELIVERY' ? 'Pedido con envío' : 'Pedido para llevar'} icon={type === 'DELIVERY' ? Bike : ShoppingBag} size="chico"
      confirmLabel="Tomar el pedido" confirmLoading={busy} confirmDisabled={!f.clientName.trim() || (type === 'DELIVERY' && !f.address.trim())} onConfirm={go}>
      <div className="space-y-3">
        <Field label="Nombre"><Input autoFocus {...bind('clientName')} /></Field>
        {type === 'DELIVERY' && <Field label="Dirección"><Input {...bind('address')} /></Field>}
        <Field label="Teléfono" optional><Input inputMode="tel" {...bind('phone')} /></Field>
        <Field label="Aclaración" optional><Input placeholder="Ej.: timbre 2, pasa a las 21" {...bind('notes')} /></Field>
      </div>
    </Modal>
  );
}
