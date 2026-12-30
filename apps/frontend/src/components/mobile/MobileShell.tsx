import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Home, ShoppingCart, ArrowLeftRight, Package, LayoutGrid, ChevronLeft, Store, ClipboardList, CalendarDays, Users, Banknote, Truck, Printer, Stethoscope, UtensilsCrossed, ChefHat, Wallet } from 'lucide-react';
import { useBusinessStore, isConsultorio } from '../../stores/businessStore';
import { useWorkRole } from '../../services/workRole';
import { usePlanStore, isAgendaOnly } from '../../stores/planStore';
import SubscriptionBanner from '../subscription/SubscriptionBanner';
import OfflineStartBanner from '../common/OfflineStartBanner';
import DemoPlanSwitcher from '../subscription/DemoPlanSwitcher';
import { resumeScanJob } from '../../utils/scanInvoiceJob';

/** main: el botón grande del medio (lo que más usa cada uno), como en la mayoría de las apps */
type Tab = { path: string; label: string; icon: any; main?: boolean };

const TABS: Tab[] = [
  { path: '/inicio', label: 'Inicio', icon: Home },
  { path: '/historial', label: 'Movimientos', icon: ArrowLeftRight },
  { path: '/pos', label: 'Vender', icon: ShoppingCart, main: true },
  { path: '/products', label: 'Productos', icon: Package },
  { path: '/mas', label: 'Más', icon: LayoutGrid },
];

/** Títulos de las pantallas que se abren desde "Más" y todavía no tienen versión móvil propia. */
const SCREEN_TITLES: Record<string, string> = {
  '/cash-control': 'Cajas y cierres',
  '/cash': 'Caja',
  '/gastos': 'Gastos',
  '/clients': 'Cuentas corrientes',
  '/treasury': 'Tesorería',
  '/stock-control': 'Control de stock',
  '/stock-audit': 'Auditoría de stock',
  '/purchases': 'Compras',
  '/suppliers': 'Proveedores',
  '/promos': 'Promociones',
  '/reports': 'Reportes',
  '/dashboard': 'Estadísticas',
  '/fiscal': 'Facturación',
  '/online-store': 'Tienda online',
  '/pedidos': 'Pedidos online',
  '/preventa': 'Preventa',
  '/reparto': 'Reparto',
  '/agenda': 'Agenda',
  '/agenda/clientes': 'Clientes',
  '/agenda/cobros': 'Cobros',
  '/agenda/numeros': 'Números',
  '/agenda/movimientos': 'Movimientos',
  '/agenda/liquidacion': 'Liquidación',
  '/agenda/regalos': 'Gift cards y abonos',
  '/pacientes': 'Pacientes',
  '/notificaciones': 'Notificaciones',
  '/settings': 'Configuración',
};

/** Distribuidora: el día gira alrededor de los pedidos y el reparto (vender en el mostrador está en Inicio y en Más) */
const DISTRIB_TABS: Tab[] = [
  { path: '/inicio', label: 'Inicio', icon: Home },
  { path: '/reparto', label: 'Reparto', icon: Truck },
  { path: '/preventa', label: 'Pedidos', icon: ClipboardList, main: true },
  { path: '/products', label: 'Productos', icon: Package },
  { path: '/mas', label: 'Más', icon: LayoutGrid },
];

/** Imprenta y trabajos a pedido: los encargos son lo del día */
const WORKORDER_TABS: Tab[] = [
  { path: '/inicio', label: 'Inicio', icon: Home },
  { path: '/encargos', label: 'Encargos', icon: Printer },
  { path: '/pos', label: 'Vender', icon: ShoppingCart, main: true },
  { path: '/products', label: 'Productos', icon: Package },
  { path: '/mas', label: 'Más', icon: LayoutGrid },
];

/** Restaurante: las mesas son lo del día */
const SALON_TABS: Tab[] = [
  { path: '/inicio', label: 'Inicio', icon: Home },
  { path: '/pos', label: 'Vender', icon: ShoppingCart },
  { path: '/salon', label: 'Salón', icon: UtensilsCrossed, main: true },
  { path: '/products', label: 'Productos', icon: Package },
  { path: '/mas', label: 'Más', icon: LayoutGrid },
];

/** Plan Tienda (sin sistema de ventas): la tienda y sus pedidos reemplazan a Inicio, Vender y Movimientos. */
const TIENDA_TABS = [
  { path: '/tienda', label: 'Inicio', icon: Store },
  { path: '/pedidos', label: 'Pedidos', icon: ClipboardList },
  { path: '/products', label: 'Productos', icon: Package },
  { path: '/mas', label: 'Más', icon: LayoutGrid },
];

/** Plan Agenda (solo turnos): la agenda es el inicio. */
const AGENDA_TABS = [
  { path: '/agenda', label: 'Agenda', icon: CalendarDays },
  { path: '/agenda/clientes', label: 'Clientes', icon: Users },
  { path: '/agenda/cobros', label: 'Cobros', icon: Banknote },
  { path: '/mas', label: 'Más', icon: LayoutGrid },
];

/** Nutricionista: los pacientes son el inicio; no hay caja ni productos. */
const NUTRI_TABS = [
  { path: '/pacientes', label: 'Pacientes', icon: Stethoscope },
  { path: '/agenda', label: 'Agenda', icon: CalendarDays },
  { path: '/agenda/cobros', label: 'Cobros', icon: Banknote },
  { path: '/mas', label: 'Más', icon: LayoutGrid },
];


/**
 * Tareas de foco (tomar un pedido, una parada del reparto): la barra de pestañas se esconde para
 * dejar todo el lugar a la tarea y que no compita con su botón principal.
 */
const useFocus = create<{ n: number; add: (d: number) => void }>((set) => ({ n: 0, add: (d) => set((s) => ({ n: Math.max(0, s.n + d) })) }));
export function useMobileFocus(active = true) {
  useEffect(() => {
    if (!active) return;
    useFocus.getState().add(1);
    return () => useFocus.getState().add(-1);
  }, [active]);
}
const isTab = (tabs: Tab[], pathname: string) => tabs.some((t) => t.path === pathname);
/** Pantallas de "Más" que ya tienen su versión móvil (traen su propio encabezado con "volver"). */
export const NATIVE_MOBILE_PATHS = ['/salon', '/salon/config', '/salon/informe', '/salon/pase', '/salon/cierre', '/cocina', '/preventa', '/reparto', '/informes', '/encargos', '/hoy', '/sucursales', '/empezar', '/cash-control', '/gastos', '/clients', '/suppliers', '/stock-control', '/purchases', '/promos', '/treasury', '/earnings-division', '/reports', '/fiscal', '/settings', '/online-store', '/pedidos', '/agenda', '/agenda/clientes', '/agenda/cobros', '/agenda/numeros', '/agenda/movimientos', '/agenda/regalos', '/agenda/liquidacion', '/agenda/servicios', '/agenda/equipo', '/agenda/reservas', '/agenda/avisos', '/agenda/pagina', '/pacientes', '/notificaciones'];
/** Las pantallas que no son pestañas se abren desde "Más" y la marcan activa. */
const tabFor = (tabs: Tab[], pathname: string) => tabs.find((t) => pathname === t.path)?.path ?? (pathname === '/inventory' ? '/products' : pathname.startsWith('/pacientes/') ? '/pacientes' : '/mas');

const PULL_LIMIT = 80;

/**
 * Deslizar hacia abajo estando arriba de todo recarga la app (y con ella todos los datos),
 * en cualquier pantalla. Las que tienen su propio "deslizar para actualizar" (Inicio,
 * con data-pull-refresh) se manejan solas. Las hojas y ventanas abiertas no se ven
 * afectadas: se dibujan fuera de <main>.
 */
function usePullToReload() {
  const [pull, setPull] = useState(0);
  const [reloading, setReloading] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pullRef = useRef(0);

  const scrollerAt = (target: EventTarget | null, root: HTMLElement) => {
    let el = target as HTMLElement | null;
    while (el && el !== root) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return el;
      el = el.parentElement;
    }
    return null;
  };

  const handlers = {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      const target = e.target as HTMLElement;
      // Los eventos de React atraviesan los portales: un toque en una hoja abierta (que se
      // dibuja fuera de <main>) también llega acá. Solo cuenta lo que está dentro de <main>.
      if (reloading || e.touches.length !== 1 || !e.currentTarget.contains(target)
        || target.closest('[data-pull-refresh], input, textarea, select')) { start.current = null; return; }
      const sc = scrollerAt(target, e.currentTarget);
      start.current = !sc || sc.scrollTop <= 0 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    },
    onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
      if (!start.current) return;
      const dy = e.touches[0].clientY - start.current.y;
      const dx = Math.abs(e.touches[0].clientX - start.current.x);
      // Solo un gesto hacia abajo y más vertical que horizontal
      if (dy <= 0 || dx > dy) { if (pullRef.current) { pullRef.current = 0; setPull(0); } if (dy < 0) start.current = null; return; }
      pullRef.current = Math.min(PULL_LIMIT + 30, dy * 0.5);
      setPull(pullRef.current);
    },
    onTouchEnd: () => {
      const go = pullRef.current >= PULL_LIMIT;
      start.current = null;
      pullRef.current = 0;
      if (!go) { setPull(0); return; }
      setReloading(true);
      setPull(56);
      try { navigator.vibrate?.(10); } catch { /* */ }
      window.location.reload();
    },
  };
  return { pull, reloading, handlers };
}

/** Marco de la app del dueño en el celular: contenido arriba y barra de pestañas abajo. */
export default function MobileShell({ children, tabs: staffTabs }: { children: React.ReactNode; tabs?: Tab[] }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const distrib = useBusinessStore((s) => !!s.features.preorders);
  const workorders = useBusinessStore((s) => !!s.features.workorders);
  const salon = useBusinessStore((s) => !!s.features.tables);
  const consultorio = useBusinessStore((s) => isConsultorio(s.profile));
  // Lo que el comercio usa (bienvenida o Configuración): si no vende en el mostrador, la barra es la de
  // la tienda o la de la agenda aunque el plan incluya la caja (la caja sigue entrando desde "Más").
  const intents = useBusinessStore((s) => s.intents);
  const noCounter = !!intents && !intents.includes('mostrador');
  const planTabs = usePlanStore((s) => (consultorio && s.features.agenda ? NUTRI_TABS
    : noCounter && intents!.includes('online') && s.features.tienda ? TIENDA_TABS
    : noCounter && intents!.includes('turnos') && s.features.agenda ? AGENDA_TABS
    : s.features.caja ? (distrib ? DISTRIB_TABS : workorders ? WORKORDER_TABS : salon ? SALON_TABS : TABS) : isAgendaOnly(s.features) ? AGENDA_TABS : TIENDA_TABS));
  const tabs: Tab[] = staffTabs || planTabs;
  // Sin mostrador, abrir la app lleva al inicio de la tienda o de la agenda (no al de la caja)
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (!staffTabs && noCounter && (pathname === '/inicio' || pathname === '/pos') && tabs[0].path !== pathname) navigate(tabs[0].path, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const focus = useFocus((s) => s.n > 0);
  const active = tabFor(tabs, pathname);
  const inTab = isTab(tabs, pathname) || NATIVE_MOBILE_PATHS.includes(pathname) || pathname.startsWith('/settings/') || pathname.startsWith('/pacientes/');
  const scrollsItself = pathname === '/inicio' || pathname === '/mas';
  const { pull, reloading, handlers } = usePullToReload();
  // Boleta que se estaba leyendo cuando se cerró la app: se sigue esperando y se avisa al terminar
  useEffect(() => { resumeScanJob(); }, []);

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#F6F8F7] overflow-hidden keep-animated mobile-app">
      {pull > 0 && (
        <div className="fixed inset-x-0 z-50 flex justify-center pointer-events-none" style={{ top: `calc(env(safe-area-inset-top) + ${Math.min(pull, 90) - 36}px)` }}>
          <span className="w-9 h-9 rounded-full bg-white shadow-lg flex items-center justify-center">
            <span
              className={`w-4 h-4 border-2 border-rose-600 border-t-transparent rounded-full ${reloading ? 'animate-spin' : ''}`}
              style={reloading ? undefined : { transform: `rotate(${pull * 5}deg)`, opacity: Math.min(1, pull / PULL_LIMIT) }}
            />
          </span>
        </div>
      )}
      <DemoPlanSwitcher mobile />
      <OfflineStartBanner inline />
      {!inTab && (
        <div className="shrink-0 bg-rose-600 text-white pt-[env(safe-area-inset-top)] rounded-b-[20px] shadow-[0_6px_20px_-12px_rgba(14,110,82,0.8)] relative z-10">
          <div className="h-14 flex items-center gap-2 px-2">
            <button onClick={() => navigate(-1)} className="w-10 h-10 rounded-full flex items-center justify-center active:bg-white/15" aria-label="Volver">
              <ChevronLeft className="w-6 h-6" />
            </button>
            <p className="flex-1 text-[17px] font-bold tracking-tight truncate">{SCREEN_TITLES[pathname] || ''}</p>
          </div>
        </div>
      )}

      <main className={`flex-1 min-h-0 flex flex-col overflow-hidden ${pathname.startsWith('/agenda') ? 'ag-warm' : ''}`} {...handlers}>
        <SubscriptionBanner />
        <div className={`flex-1 min-h-0 flex flex-col ${scrollsItself ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden'} ${inTab ? '' : 'p-3 overflow-y-auto'}`}>
          {children}
        </div>
      </main>

      <nav
        hidden={focus}
        className="shrink-0 bg-white/95 backdrop-blur border-t border-slate-200 pb-[env(safe-area-inset-bottom)] z-40"
        aria-label="Secciones"
      >
        <div className="flex h-16">
          {(() => {
            const at = tabs.findIndex((t) => t.main);
            if (at < 0) return null;
            // Lo de antes y lo de después del botón grande ocupan cada uno media barra
            const half = (list: Tab[]) => <div className="flex-1 flex">{list.map(renderTab)}</div>;
            return <>{half(tabs.slice(0, at))}<div className="w-[84px] flex">{renderTab(tabs[at])}</div>{half(tabs.slice(at + 1))}</>;
          })()}
          {!tabs.some((t) => t.main) && tabs.map(renderTab)}
        </div>
      </nav>
    </div>
  );

  function renderTab({ path, label, icon: Icon, main }: Tab) {
            const isActive = active === path;
            if (main) return (
              <button key={path} onClick={() => navigate(path)} aria-current={isActive ? 'page' : undefined}
                className="relative flex-1 flex flex-col items-center justify-end pb-1.5 gap-1 active:scale-95 transition-transform">
                <span className={`absolute -top-5 w-[60px] h-[60px] rounded-full flex items-center justify-center ring-4 ring-white shadow-[0_8px_18px_-6px_rgba(14,110,82,0.65)] ${isActive ? 'bg-rose-700' : 'bg-rose-600'}`}>
                  <Icon className="w-7 h-7 text-white" strokeWidth={2.3} />
                </span>
                <span className="relative text-chico leading-none font-bold text-rose-700 whitespace-nowrap">{label}</span>
              </button>
            );
            return (
              <button
                key={path}
                onClick={() => navigate(path)}
                className="relative flex-1 flex flex-col items-center justify-center gap-1 active:scale-95 transition-transform"
                aria-current={isActive ? 'page' : undefined}
              >
                {isActive && (
                  <motion.span
                    layoutId="mobile-tab-pill"
                    className="absolute top-1.5 h-8 w-14 rounded-full bg-rose-50"
                    transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                  />
                )}
                <Icon className={`relative w-[22px] h-[22px] ${isActive ? 'text-rose-600' : 'text-slate-400'}`} strokeWidth={isActive ? 2.3 : 1.9} />
                <span className={`relative text-chico leading-none tracking-[-0.01em] whitespace-nowrap ${isActive ? 'font-semibold text-rose-700' : 'font-medium text-slate-500'}`}>{label}</span>
              </button>
            );
  }
}

/**
 * La app del celular para empleados: solo las pestañas de lo que hace cada uno.
 * Chofer: su reparto. Vendedor: sus pedidos. Mostrador o cajero: vender (y en la distribuidora,
 * los pedidos para cobrarlos en el mostrador). Lo demás del negocio queda para el dueño.
 */
export function StaffMobileShell({ children }: { children: React.ReactNode }) {
  const role = useWorkRole();
  const distrib = useBusinessStore((s) => !!s.features.preorders);
  const workorders = useBusinessStore((s) => !!s.features.workorders);
  const salon = useBusinessStore((s) => !!s.features.tables);
  const tables = { path: '/salon', label: 'Salón', icon: UtensilsCrossed };
  const kitchen = { path: '/cocina', label: 'Cocina', icon: ChefHat };
  const more = { path: '/mas', label: 'Más', icon: LayoutGrid };
  const jobs = { path: '/encargos', label: 'Encargos', icon: Printer };
  const sell = { path: '/pos', label: 'Vender', icon: ShoppingCart };
  const sellMain = { ...sell, main: true };
  const myCash = { path: '/mas', label: 'Mi caja', icon: Wallet };
  const prices = { path: '/products', label: 'Productos', icon: Package };
  const orders = { path: '/preventa', label: 'Pedidos', icon: ClipboardList };
  const route = { path: '/reparto', label: 'Reparto', icon: Truck };
  const collect = { path: '/clients', label: 'Cobrar', icon: Banknote };
  // Cada rol ve solo lo suyo, con lo que más usa grande en el medio:
  // mozo, cocina, chofer y taller hacen una sola cosa (su pantalla y "Más" para salir);
  // vendedor: pedidos y cobrar a los costados, vender al medio; cajero: vender al medio y su caja.
  const tabs: Tab[] = role === 'MOZO' ? [tables, more] : role === 'COCINA' ? [kitchen, more] : role === 'CHOFER' ? [route, more]
    : role === 'TALLER' || role === 'DISENO' ? [jobs, more]
    // 5 (o 3) con el botón grande justo en el medio: con 4 no queda centrado
    : role === 'VENDEDOR' ? [orders, collect, sellMain, prices, myCash]
    : role === 'MOSTRADOR' ? [orders, collect, sellMain, prices, myCash]
    : distrib ? [orders, route, sellMain, collect, myCash]
    : workorders ? [jobs, collect, sellMain, prices, myCash]
    : salon ? [tables, collect, sellMain, prices, myCash]
    : [collect, sellMain, myCash];
  return <MobileShell tabs={tabs}>{children}</MobileShell>;
}
