import { useNavigate, useLocation } from 'react-router-dom';
import { useGastroConfig } from '../gastro/gastroApi';
import { isStaffLimited, STAFF_HIDDEN_PATHS } from '../../utils/staffLimit';
import { useProductReviews } from '../products/ProductReviews';
import { MessageCircle, ChefHat, UtensilsCrossed , TrendingUp } from 'lucide-react';
import { openAskBusiness } from '../common/AskBusiness';
import { useOwnerAccess, useManagerAccess } from '../../utils/managerAccess';
import { Gift, ShoppingCart, ClipboardList, Sun, Printer, Stethoscope, ShieldAlert, MessagesSquare } from 'lucide-react';
import { useConectaOn, useConectaPending } from '../../services/conecta';
import { useOnlineOrders, useOrdersVisible, isNewOrder } from '../../services/onlineStoreOrders';
import { useAuthStore } from '../../stores/authStore';
import { 
  ShoppingBag, 
  LayoutDashboard, 
  Package, 
  Monitor, 
  Users, 
  Banknote,
  Truck, 
  Receipt, 
  History, 
  Coffee,
  BarChart3, 
  Settings, 
  LogOut,
  ChevronDown,
  Box,
  Wallet,
  Network,
  Users2,
  FileText,
  Calculator,
  AlertCircle,
  ChevronRight,
  ClipboardCheck,
  Globe,
  CalendarDays,
  Smartphone,
  X
} from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { MangoLogo as BrandLogo } from '../common/MangoLogo';
import { hasFeature, useBusinessStore } from '../../stores/businessStore';
import { usePlanStore, isAgendaOnly } from '../../stores/planStore';
import { useAgendaWords } from '../common/tour/tourContext';
import { UserCog, SlidersHorizontal, BellRing, ListChecks, Building2 } from 'lucide-react';
import { menuAllows, isConsultorio, usedFeatures } from '../../stores/businessStore';
import { ComingSoonBadge } from '../common/ComingSoon';
import { COMING_SOON } from '../../utils/comingSoon';
import { isProductionRole } from '../../services/workRole';
import SidebarPlanCard from './SidebarPlanCard';
import { useStoreGroup } from './StoreSwitcher';
import { Sparkles } from 'lucide-react';
import { openYearReview } from '../yearReview/YearReview';
import { isReviewVisible, reviewYear, yearReviewSeen } from '../yearReview/yearReviewData';
import { voidControlOn, voidControlInfo } from '../../utils/voidControl';

/** El logo real de GO (redondo, negro) en el tamaño de los íconos del menú */
const GoIcon = ({ className = '' }: { className?: string }) => (
  <img src="/godelivery-logo.jpg" alt="" className={`${className} rounded-full object-cover`} />
);

interface SidebarProps {
  isCollapsed: boolean;
  setIsCollapsed: (v: boolean) => void;
  onCloseMobile?: () => void;
}

export default function Sidebar({ isCollapsed, setIsCollapsed, onCloseMobile }: SidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { logout, user } = useAuthStore();
  
  // State for expanded groups
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
  const [showAdminUnlockModal, setShowAdminUnlockModal] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [pendingAdminPath, setPendingAdminPath] = useState<string | null>(null);

  const handleSidebarClick = (path: string) => {
    const isAdminUnlocked = localStorage.getItem('admin_unlocked') === 'true';
    
    if (path === '/settings' && user?.role !== 'ADMIN' && !isAdminUnlocked) {
      setPendingAdminPath(path);
      setShowAdminUnlockModal(true);
      setAdminPassword('');
    } else {
      navigate(path);
      onCloseMobile?.();
    }
  };

  const handleVerifyAdminPassword = async () => {
    if (!adminPassword) return;
    setIsVerifying(true);
    try {
      // Clave del administrador del comercio (el usuario con rol ADMIN, se llame como se llame)
      const { data } = await api.post('/auth/admin-unlock', { password: adminPassword });
      localStorage.setItem('admin_unlocked', 'true');
      sessionStorage.setItem('admin_unlocked', 'true');
      sessionStorage.setItem('adminAccessToken', data.accessToken);
      sessionStorage.setItem('adminRefreshToken', data.refreshToken);
      setShowAdminUnlockModal(false);
      
      const targetPath = pendingAdminPath || '/settings';
      navigate(targetPath);
      setPendingAdminPath(null);
      onCloseMobile?.();
    } catch (err) {
      toast.error('❌ Contraseña de Administrador incorrecta');
    } finally {
      setIsVerifying(false);
    }
  };

  const toggleGroup = (label: string) => {
    setExpandedGroups(prev => 
      prev.includes(label) ? prev.filter(l => l !== label) : [...prev, label]
    );
  };

  // GO Delivery: la vinculación es de la cuenta (se sincroniza a todas las PCs), así que se le
  // pregunta a la caja en vez de depender de que esta PC haya abierto la pantalla de GO
  // El dueño logueado o el dueño que entró con el candado sobre la sesión del cajero
  const isOwner = useOwnerAccess();
  const isManager = useManagerAccess();
  // Tu año en Ventra: solo en temporada; el "Nuevo" se apaga cuando lo abre
  const yearVisible = isReviewVisible();
  const [yearSeen, setYearSeen] = useState(() => yearReviewSeen());
  useEffect(() => {
    const onSeen = () => setYearSeen(yearReviewSeen());
    window.addEventListener('ventra:year-review-seen', onSeen);
    return () => window.removeEventListener('ventra:year-review-seen', onSeen);
  }, []);
  const [goLinked, setGoLinked] = useState(() => localStorage.getItem('go_linked') === '1');
  useEffect(() => {
    if (!isOwner) return;
    api.get('/go/status', { silent: true } as any).then(({ data }) => {
      setGoLinked(!!data?.linked);
      try { localStorage.setItem('go_linked', data?.linked ? '1' : '0'); } catch { /* sin almacenamiento */ }
    }).catch(() => { /* sin conexión: queda lo último que se supo */ });
  }, [isOwner]);

  const ordersVisible = useOrdersVisible();
  const reviewCount = useProductReviews((s) => s.count);
  const newOrders = useOnlineOrders((s) => s.orders.filter(isNewOrder).length);

  const planFeatures = usePlanStore((s) => s.features);
  const intents = useBusinessStore((s) => s.intents);
  // Lo que el comercio usa (Configuración → Qué hacés con Ventra): solo turnos = menú de agenda aunque el plan traiga la caja
  const used = usedFeatures(planFeatures, intents);
  const agendaOnly = isAgendaOnly(used);
  const staffLabel = useAgendaWords((s) => s.staff).replace(/^./, (x) => x.toUpperCase());
  // Nutricionista: no vende, el sistema gira alrededor de los pacientes
  const consultorio = useBusinessStore((s) => isConsultorio(s.profile));
  // Botón principal y subtítulo según lo que hace el comercio con Ventra
  // Distribuidora: la caja es la venta de mostrador; el inicio es "Hoy"
  const distrib = hasFeature('preorders');
  // Taller y Diseño (imprenta) trabajan solo en los encargos: el menú no les muestra nada más
  // Con la clave del dueño puesta en este equipo, el menú muestra todo (como en la caja)
  const ownerUnlocked = sessionStorage.getItem('admin_unlocked') === 'true';
  const production = user?.role !== 'ADMIN' && !ownerUnlocked && isProductionRole(user?.workRole);
  // Restaurante: el mozo y la cocina ven solo lo suyo
  const gastroRole = user?.role !== 'ADMIN' && !ownerUnlocked && (user?.workRole === 'MOZO' || user?.workRole === 'COCINA') ? user.workRole : null;
  // La cocina aparece en el menú solo si el dueño prendió la pantalla (Configurar el salón)
  const kitchenOn = useGastroConfig((s) => s.config.kitchenScreen);
  const home = gastroRole === 'COCINA' ? { path: '/cocina', label: 'Cocina', icon: ChefHat, subtitle: 'Comandas' }
    : gastroRole ? { path: '/salon', label: 'Salón', icon: UtensilsCrossed, subtitle: 'Mesas y pedidos' }
    : production
    ? { path: '/encargos', label: 'Encargos', icon: Printer, subtitle: 'Trabajos para hacer' }
    : consultorio
    ? { path: '/pacientes', label: 'Pacientes', icon: Stethoscope, subtitle: 'Consultorio de nutrición' }
    : used.caja && hasFeature('tables')
    ? { path: '/salon', label: 'Salón', icon: UtensilsCrossed, subtitle: 'Mesas y pedidos' }
    : used.caja
    ? { path: '/pos', label: distrib ? 'Venta de mostrador' : 'Punto de Venta', icon: ShoppingBag, subtitle: distrib ? 'Distribuidora' : 'Sistema de ventas' }
    : agendaOnly
      ? { path: '/agenda', label: 'Mi agenda', icon: CalendarDays, subtitle: 'Turnos online' }
      : { path: '/tienda', label: 'Mi tienda', icon: Globe, subtitle: 'Tienda online' };

  // Secciones con título (2026-11-12): el orden de siempre, sin mover nada, solo agrupado para leerlo mejor
  const conectaOn = useConectaOn();
  const conectaPending = useConectaPending(conectaOn);
  const limited = isStaffLimited();
  // Varios comercios en un grupo: todos juntos en una pantalla (solo el administrador, ver StoreSwitcher)
  const storeGroup = useStoreGroup();
  const menuGroupsAll = [
    {
      title: 'Gestión',
      items: [
        ...(storeGroup ? [{ label: 'Sucursales', icon: Building2, path: '/sucursales' }] : []),
        ...(distrib ? [{ label: 'Hoy', icon: Sun, path: '/hoy' }] : []),
        // Restaurante: el salón es el botón principal; acá, el mostrador (para llevar, barra) y la cocina
        ...(hasFeature('tables') ? [{ label: 'Mostrador', icon: ShoppingBag, path: '/pos' }, ...(kitchenOn ? [{ label: 'Cocina', icon: ChefHat, path: '/cocina' }] : [])] : []),
        {
          label: 'Productos',  
          icon: Box, 
          path: '/products', 
          // Productos que cargaron los empleados en la caja y falta revisar
          badge: reviewCount,
          collapsible: true,
          subItems: [
            { label: 'Inventario', path: '/inventory' },
            { label: 'Promociones y Combos', path: '/promos' },
            { label: 'Compras', path: '/purchases' },
            // Carnicería: la media res entra como compra repartida en los cortes
            ...(hasFeature('desposte') ? [{ label: 'Desposte', path: '/desposte' }] : []),
            { label: 'Control de Stock', path: '/stock-control' },
            { label: 'Auditoría de Stock', path: '/stock-audit' },
          ]
        },
        { 
          label: 'Caja & Tesorería', 
          icon: Wallet, 
          path: '/cash', 
          collapsible: true,
          subItems: [
            { label: 'Control de Caja', path: '/cash-control' },
            { label: 'Tesorería', path: '/treasury' },
          ]
        },
        { label: 'Clientes', icon: Users, path: '/clients' },
        { label: 'Proveedores', icon: Truck, path: '/suppliers' },
        { label: 'Gastos', icon: Receipt, path: '/gastos' },
        { label: 'Historial de Ventas', icon: History, path: '/historial' },
        // Solo si el comercio permite que los empleados consuman (Configuración)
        ...(user?.role === 'ADMIN' && localStorage.getItem('employee_consumption') === '1' ? [{ label: 'Consumo propio', icon: Coffee, path: '/employee-consumption' }] : []),
        // Control de anulaciones: solo el dueño, también con el candado (los cajeros no saben que existe)
        // Función premium: siempre a la vista del dueño; sin el extra la pantalla invita a sumarla
        ...(isOwner ? [{ label: 'Control de anulaciones', icon: ShieldAlert, path: '/anulaciones', ...(voidControlOn() && voidControlInfo().why !== 'trial' ? {} : { badgeText: 'Premium' }) }] : []),
      ]
    },
    {
      title: 'Pedidos y turnos',
      items: [
        ...((ordersVisible || !used.caja) && used.tienda && user?.role === 'ADMIN' ? [{ label: 'Pedidos online', icon: ShoppingCart, path: '/pedidos', badge: newOrders }] : []),
        // Con la caja: la agenda y lo suyo en un submenú (como Productos), para que el menú entre sin scroll
        ...(user?.role === 'ADMIN' && !agendaOnly ? [used.agenda ? {
          label: consultorio ? 'Agenda' : 'Agenda de turnos', icon: CalendarDays, path: '/agenda', collapsible: true,
          subItems: [
            { label: consultorio ? 'Agenda' : 'Turnos', path: '/agenda' },
            { label: 'Clientes', path: '/agenda/clientes' },
            { label: 'Cobros', path: '/agenda/cobros' },
            ...(consultorio ? [] : [{ label: 'Gift cards y abonos', path: '/agenda/regalos' }]),
            { label: 'Números', path: '/agenda/numeros' },
            { label: 'Movimientos', path: '/agenda/movimientos' },
          ],
        } : { label: consultorio ? 'Agenda' : 'Agenda de turnos', icon: CalendarDays, path: '/agenda' }] : []),
        // Solo turnos: los turnos se cobran en la agenda, no en la caja: clientes y cobros propios
        ...(user?.role === 'ADMIN' && used.agenda && agendaOnly ? [
          { label: agendaOnly ? 'Clientes' : 'Clientes de la agenda', icon: Users, path: '/agenda/clientes' },
          { label: agendaOnly || consultorio ? 'Cobros' : 'Cobros de turnos', icon: Banknote, path: '/agenda/cobros' },
          ...(consultorio ? [] : [{ label: 'Gift cards y abonos', icon: Gift, path: '/agenda/regalos' }]),
        ] : []),
      ]
    },
    {
      // Ventra Conecta (función premium): mensajes de Instagram y Facebook con IA y publicaciones automáticas.
      // Solo si Ventra se lo activó al comercio
      title: 'Redes sociales',
      items: [
        ...(conectaOn ? [{ label: 'Conecta', icon: MessagesSquare, path: '/mensajes', badge: conectaPending, ...(conectaPending ? {} : { badgeText: 'Premium' }) }] : []),
      ]
    },
    {
      // Solo turnos: lo que más se busca, a la vista (antes estaba adentro de Agenda → Configurar)
      title: 'Mi negocio',
      items: [
        ...(user?.role === 'ADMIN' && agendaOnly ? [
          { label: staffLabel, icon: UserCog, path: '/agenda/equipo' },
          { label: 'Servicios y precios', icon: ClipboardList, path: '/agenda/servicios' },
          { label: 'Reservas y señas', icon: SlidersHorizontal, path: '/agenda/reservas' },
          { label: 'Avisos a clientes', icon: BellRing, path: '/agenda/avisos' },
          { label: 'Mi página y link', icon: Globe, path: '/agenda/pagina' },
        ] : []),
      ]
    },
    {
      title: 'Análisis',
      items: [
        // Tu año en Ventra: arriba de todo y con "Nuevo" del 2 de enero a fin de febrero (solo el dueño)
        ...(isOwner && yearVisible ? [{ label: `Tu ${reviewYear()} en Ventra`, icon: Sparkles, path: '#year-review', action: () => openYearReview(), isNew: !yearSeen }] : []),
        // Cómo viene la agenda en frases, mapa de calor y logros
        ...(user?.role === 'ADMIN' && agendaOnly ? [{ label: 'Números', icon: TrendingUp, path: '/agenda/numeros' }, { label: 'Movimientos', icon: ListChecks, path: '/agenda/movimientos' }] : []),
        { label: 'Reportes', icon: BarChart3, path: '/reports' },
        ...(isOwner ? [{ label: 'División de ganancias', icon: Users2, path: '/earnings-division' }] : []),
      ]
    },
    {
      title: 'Más herramientas',
      items: [
        { label: 'Facturación', icon: Calculator, path: '/fiscal', soon: COMING_SOON.arcaInvoicing },
        { 
          label: 'Tienda Online', 
          icon: Globe, 
          path: '/online-store',
          collapsible: true,
          subItems: [
            { label: 'Configuración', path: '/online-store' },
            { label: 'Métricas y Ventas', path: '/online-store/metrics' },
          ]
        },
        // GO Delivery: solo con la cuenta vinculada (se vincula desde Configuración → Conexiones)
        ...(isOwner && goLinked && (used.caja || used.tienda) ? [{ label: 'GO Delivery', icon: GoIcon, path: '/go' }] : []),
        ...(hasFeature('quotes') ? [
          { label: 'Presupuestos', icon: FileText, path: '/quotes' }
        ] : []),
        ...(hasFeature('workorders') ? [{ label: 'Encargos', icon: Printer, path: '/encargos' }] : []),
        ...(user?.role === 'ADMIN' && !agendaOnly ? [{ label: 'Acceso Remoto', icon: Smartphone, path: '/remote-access' }] : []),
      ]
    },
    {
      title: 'Distribuidora',
      items: [
        ...(hasFeature('preorders') ? [
          { label: 'Preventa', icon: ClipboardList, path: '/preventa' },
          { label: 'Reparto', icon: Truck, path: '/reparto' },
          ...(user?.role === 'ADMIN' || user?.role === 'SUPERVISOR' ? [{ label: 'Informes de reparto', icon: BarChart3, path: '/informes' }] : [])
        ] : []),
      ]
    },
  ];
  // Empleado con "solo vender y cobrar": sin proveedores, compras, tesorería ni control de stock
  const menuGroups = limited
    ? menuGroupsAll.map((g: any) => ({ ...g, items: g.items
        .filter((it: any) => !STAFF_HIDDEN_PATHS.includes(it.path))
        .map((it: any) => (it.subItems ? { ...it, subItems: it.subItems.filter((x: any) => !STAFF_HIDDEN_PATHS.includes(x.path)) } : it)) }))
    : menuGroupsAll;

  // Solo lo que incluye el plan (Caja / Tienda / Full)
  const visibleGroups = production || gastroRole ? [] : menuGroups.map((group) => ({
    ...group,
    items: group.items
      .map((item: any) => (item.subItems ? { ...item, subItems: item.subItems.filter((sub: any) => menuAllows(planFeatures, intents, sub.path)) } : item))
      .filter((item: any) => menuAllows(planFeatures, intents, item.path) || (item.subItems && item.subItems.length > 0)),
  })).filter((group) => group.items.length > 0);

  const isActive = (path: string) => location.pathname === path;
  // Si la pantalla está adentro de un submenú (Productos, Caja, Agenda…), ese submenú se abre solo
  const openFor = visibleGroups.flatMap((g) => g.items).find((item: any) => item.subItems?.some((sub: any) => sub.path === location.pathname))?.label;
  useEffect(() => {
    if (openFor) setExpandedGroups((prev) => (prev.includes(openFor) ? prev : [...prev, openFor]));
  }, [openFor]);

  return (
    <aside
      // Lateral en verde oscuro de Ventra (prueba 2026-12-02): mismo menú, mismo orden, solo cambia el color
      style={{ background: 'linear-gradient(180deg, #0B4F3B 0%, #083B2D 55%, #062E23 100%)' }}
      className={`sidebar-verde h-full border-r border-black/20 flex flex-col shrink-0 transition-all duration-300 ${isCollapsed ? 'w-20' : 'w-64'}`}>
      {/* Header Profile Box */}
      <div className="p-4 pb-3.5 shrink-0 flex items-center justify-between gap-2 border-b border-white/10">
        {/* Sin overflow-hidden: en diciembre el gorrito del logo sobresale por arriba y quedaba cortado */}
        <div className="flex items-center gap-3 py-1 flex-1 min-w-0">
          <BrandLogo className="w-10 h-10 shrink-0 ring-1 ring-white/25 shadow-[0_4px_12px_-4px_rgba(0,0,0,0.45)]" />
          {!isCollapsed && (
            <div className="min-w-0 leading-none">
              <span className="block font-bold text-[16px] text-white tracking-tight truncate">Ventra</span>
              <span className="block text-[11.5px] font-medium text-[#86CBAE] mt-1">{home.subtitle}</span>
            </div>
          )}
        </div>
        {onCloseMobile && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onCloseMobile();
            }}
            className="md:hidden p-2 text-white hover:bg-white/10 rounded-xl border border-white/25 shrink-0 cursor-pointer relative z-[100]"
            title="Cerrar menú"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar px-3.5 space-y-2 py-3">
        {/* Main Action Buttons */}
        <div className="space-y-1.5">
          <button
            onClick={() => { navigate(home.path); onCloseMobile?.(); }}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl font-semibold text-[13.5px] transition-all active:scale-[0.98] bg-white text-[#0E6E52] hover:bg-[#EAF7F1] dark:!bg-rose-600 dark:!text-white dark:hover:!bg-rose-500 shadow-[0_6px_16px_-8px_rgba(0,0,0,0.5)] cursor-pointer"
          >
            <home.icon className="w-[18px] h-[18px] shrink-0" />
            {!isCollapsed && <span>{home.label}</span>}
          </button>

          {used.caja && !consultorio && !production && !gastroRole && <button
            onClick={() => handleSidebarClick('/dashboard')}
            className={`relative w-full flex items-center gap-3 px-3 h-8 rounded-lg font-medium text-[13.5px] transition-colors cursor-pointer ${isActive('/dashboard') ? 'bg-white/[0.12] text-white font-semibold' : 'text-[#C3E3D5] hover:bg-white/[0.08] hover:text-white'}`}
          >
            {isActive('/dashboard') && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-[#67C7A0] rounded-r-full" />}
            <LayoutDashboard className="w-[18px] h-[18px] shrink-0" />
            {!isCollapsed && <span>Dashboard</span>}
          </button>}
        </div>

        {/* Dynamic Groups */}
        {visibleGroups.map((group) => (
          <div key={group.title} className="space-y-0.5">
            {!isCollapsed && (
              <div className="flex items-center gap-2.5 px-3 mb-1 mt-2.5">
                <span className="text-[11px] font-bold uppercase tracking-[0.07em] text-[#5FA98A]">{group.title}</span>
              </div>
            )}
            {group.items.map((item) => {
              const isGroupExpanded = expandedGroups.includes(item.label);
              const itemActive = isActive(item.path || '') && !item.collapsible;
              return (
                <div key={item.label} className="space-y-0.5">
                  <button
                    onClick={() => (item as any).action ? (item as any).action() : item.collapsible ? toggleGroup(item.label) : (item.path && handleSidebarClick(item.path))}
                    className={`relative w-full flex items-center gap-3 px-3 h-8 rounded-lg transition-colors group cursor-pointer ${itemActive ? 'text-white bg-white/[0.12]' : 'text-[#C3E3D5] hover:text-white hover:bg-white/[0.08]'}`}
                  >
                    {itemActive && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-[#67C7A0] rounded-r-full" />}
                    <item.icon className={`w-[17px] h-[17px] shrink-0 ${itemActive ? 'text-[#9EDDC3]' : 'text-[#7FC4A6] group-hover:text-[#CDEEE0]'}`} />
                    {!isCollapsed && (
                      <div className="flex-1 flex items-center justify-between overflow-hidden">
                        <span className={`text-[13px] truncate ${itemActive ? 'font-semibold' : 'font-medium'}`}>{item.label}</span>
                        {(item as any).soon && <ComingSoonBadge className="ml-auto" />}
                        {(item as any).badgeText && <span className={`ml-auto px-1.5 h-[18px] rounded-full text-[10px] font-bold flex items-center ${(item as any).badgeText === 'Premium' ? 'bg-gradient-to-br from-[#F6D77A] to-[#E0A93B] text-[#4A3305]' : 'bg-white/15 text-white'}`}>{(item as any).badgeText}</span>}
                        {(item as any).isNew && <span className="ml-auto px-1.5 h-[18px] rounded-full bg-[#67C7A0]/25 text-[#CDEEE0] text-[10px] font-bold flex items-center">Nuevo</span>}
                        {!!(item as any).badge && <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-[#F6D34E] text-[#5A4212] text-[10.5px] font-bold flex items-center justify-center">{(item as any).badge}</span>}
                        {item.collapsible && (
                          <ChevronDown className={`w-3.5 h-3.5 text-[#5FA98A] transition-transform shrink-0 ${isGroupExpanded ? 'rotate-180' : ''}`} />
                        )}
                      </div>
                    )}
                  </button>

                  {!isCollapsed && item.collapsible && isGroupExpanded && item.subItems && (
                    <div className="ml-[23px] border-l border-white/15 space-y-0.5 my-1 pl-3">
                      {item.subItems.map((sub) => (
                        <button
                          key={sub.label}
                          onClick={() => { navigate(sub.path); onCloseMobile?.(); }}
                          className={`w-full text-left px-3 h-8 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${isActive(sub.path) ? 'text-white font-semibold bg-white/[0.12]' : 'text-[#A9D6C3] hover:text-white hover:bg-white/[0.08]'}`}
                        >
                          {sub.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Bottom Section */}
      <div className="px-3.5 py-2.5 shrink-0 border-t border-white/10">
        {/* El plan del comercio, solo para el dueño */}
        {isOwner && <SidebarPlanCard collapsed={isCollapsed} />}
        <button
          onClick={() => handleSidebarClick('/settings')}
          className={`w-full flex items-center gap-3 px-3 h-8 rounded-lg transition-colors cursor-pointer ${isActive('/settings') ? 'text-white font-semibold bg-white/[0.12]' : 'text-[#C3E3D5] font-medium hover:text-white hover:bg-white/[0.08]'}`}
        >
          <Settings className="w-[17px] h-[17px] text-[#7FC4A6]" />
          {!isCollapsed && <span className="text-[13px]">Configuración</span>}
        </button>
      </div>

      {/* Admin Unlock Password Modal */}
      {showAdminUnlockModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowAdminUnlockModal(false)}>
          <div 
            onClick={(e) => e.stopPropagation()} 
            className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-xl border border-slate-400 flex flex-col p-6 space-y-4"
          >
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-2">
                <Settings className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-800">Acceso restringido</h3>
              <p className="text-xs text-slate-700 leading-relaxed">
                Esta sección requiere credenciales de Administrador. Por favor, ingresa la contraseña numérica del usuario <b>ADMIN</b> para continuar.
              </p>
            </div>

            <div className="space-y-3">
              <input 
                type="password" 
                value={adminPassword} 
                onChange={(e) => setAdminPassword(e.target.value)} 
                className="w-full text-center bg-white border border-slate-400 rounded-xl px-4 py-3 text-lg font-bold text-slate-800 focus:border-rose-400 focus:ring-2 focus:ring-rose-100 outline-none transition-all tracking-[0.25em]" 
                placeholder="••••" 
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleVerifyAdminPassword();
                }}
                autoFocus
              />
              
              <div className="flex gap-3 pt-2">
                <button onClick={() => setShowAdminUnlockModal(false)} className="flex-1 py-2.5 rounded-xl font-medium text-slate-700 hover:bg-slate-50 transition-all text-xs border border-slate-400">Cancelar</button>
                <button 
                  onClick={handleVerifyAdminPassword} 
                  disabled={isVerifying || !adminPassword}
                  className="flex-1 py-2.5 rounded-xl font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-all text-xs active:scale-[0.97] flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isVerifying ? 'Verificando...' : 'Confirmar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
