import { useState, useEffect, lazy, Suspense } from 'react';
import ProductReviewWatcher from '../products/ProductReviews';
import ScannedPurchasesWatcher from '../products/ScannedPurchasesWatcher';
import ScanJobPanel from '../products/ScanJobPanel';
import { useNavigate, useLocation } from 'react-router-dom';
import { Search, Download, Loader2, WifiOff, RefreshCw, Menu, X } from 'lucide-react';
import Sidebar from './Sidebar';
import { useAuthStore } from '../../stores/authStore';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../../services/api';
import { MangoLogo as GoDeliveryLogo } from '../common/MangoLogo';
import CalculatorModal from '../pos/CalculatorModal';
import CommandPalette from '../ui/CommandPalette';
import { AskBusinessButton } from '../common/AskBusiness';
import { wsService } from '../../services/websocket';
import { getClientId } from '../../utils/clientId';
import { isLogoutHeld } from '../../utils/logoutHold';
import { startOverlayWatchdog } from '../../utils/overlayWatchdog';
import GuidedTour from '../common/tour/GuidedTour';
import GoOrderAlert from '../go/GoOrderAlert';
import OfflineStartBanner from '../common/OfflineStartBanner';
import { offlineStartedWith, dataState } from '../../services/offlineStart';
import { useTourStore } from '../common/tour/tourStore';
import UpdateBadge from '../updater/UpdateBadge';
import NotificationBell from '../notifications/NotificationBell';
import SubscriptionBanner from '../subscription/SubscriptionBanner';
import HelpMenu from '../common/tour/HelpMenu';
import ThemeToggle from '../common/ThemeToggle';
import { SystemStatusPill } from '../common/SystemStatus';
import { shortcutsLocked } from '../../utils/shortcutLock';
import MobileShell, { StaffMobileShell } from '../mobile/MobileShell';
import ClientPreview from '../common/ClientPreview';
import PlanGate from '../subscription/PlanGate';
import { useOwnerMobile, useStaffMobile } from '../../utils/ownerMobile';
import { usePwaInstall } from '../../utils/pwaInstall';
import WelcomeSetup from '../onboarding/WelcomeSetup';
import StoreNameRequired from '../onboarding/StoreNameRequired';
import { hasFeature, useBusinessStore, usedFeatures } from '../../stores/businessStore';
import { usePlanStore, planHome } from '../../stores/planStore';
import { deviceStart, START_PATH } from '../distribuidora/StartChooser';
import { myWorkRole, useWorkRole, WORK_PATH, isProductionRole, PRODUCTION_PATHS, GASTRO_PATHS, type WorkRole } from '../../services/workRole';
import DemoPlanSwitcher from '../subscription/DemoPlanSwitcher';
import StoreSwitcher from './StoreSwitcher';
import { GettingStartedPill } from '../onboarding/GettingStarted';
import { VentriImprimiendo, useVentri } from '../common/Ventri';

const PrintAgent = lazy(() => import('../gastro/PrintAgent'));

interface Props { children: React.ReactNode; }

export default function MainLayout({ children }: Props) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { user } = useAuthStore();
  const [showUpdate, setShowUpdate] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [isConnecting, setIsConnecting] = useState(true);
  const ventri = useVentri();
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [retryTrigger, setRetryTrigger] = useState(0);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);

  /**
   * Cierre Z: el servidor avisa y las OTRAS terminales de quien lo generó cierran
   * sesión. Los demás cajeros no se ven afectados. La terminal que generó el Z se
   * excluye (clientId) y cierra su propia sesión al salir del cartel "Imprimir Z".
   * Cierre X (cambio de turno): no llega aviso; solo cierra sesión la terminal que lo hizo.
   * Mientras esta terminal está en medio de un cierre, el aviso se ignora (logoutHold).
   */
  useEffect(() => {
    wsService.connect();
    const onForceLogout = (data: { userId: string; reason: string; clientId?: string }) => {
      const current = useAuthStore.getState().user;
      if (!current || current.id !== data.userId) return;
      if (data.clientId && data.clientId === getClientId()) return;
      if (isLogoutHeld()) return;
      toast.success(
        data.reason === 'Z_REPORT'
          ? 'Hiciste el Cierre Z en otra terminal: se cerró la sesión acá también'
          : 'Se cerró la caja en otra terminal: se cerró la sesión acá también',
        { duration: 6000 },
      );
      useAuthStore.getState().logout();
    };
    wsService.on('auth:force-logout', onForceLogout);
    return () => wsService.off('auth:force-logout', onForceLogout);
  }, []);

  // GO Delivery: el pedido nuevo lo avisa GoOrderAlert (cartel con logo, sonido y vibración);
  // acá solo la cancelación. No cambia la pantalla de cobro.
  useEffect(() => {
    const onGoOrder = (e: { type: string; number?: string; status?: string }) => {
      if (e.type === 'status' && e.status === 'cancelled') {
        toast(`Pedido GO${e.number ? ` #${e.number}` : ''} cancelado`, { duration: 6000 });
      }
    };
    wsService.on('go:order', onGoOrder);
    return () => wsService.off('go:order', onGoOrder);
  }, []);

  // Destraba la pantalla si queda una capa invisible tapando todo (ver overlayWatchdog). Sin
  // aviso: al cajero le alcanza con que la pantalla responda, y el cartel confundía.
  useEffect(() => startOverlayWatchdog(count => {
    console.info(`[overlay-watchdog] ${count} capa(s) destrabada(s)`);
  }), []);

  // F3 abre la calculadora desde cualquier pantalla (se captura antes que otros atajos)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'F3' || shortcutsLocked()) return;
      e.preventDefault();
      e.stopPropagation();
      setShowCalculator(prev => !prev);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const loadingMessages = [
    "Inicializando aplicación...",
    "Estableciendo conexión segura...",
    "Sincronizando inventario y stock...",
    "Cargando catálogo de productos...",
    "Preparando terminal de caja...",
    "Verificando base de datos local..."
  ];
  const [messageIndex, setMessageIndex] = useState(0);

  useEffect(() => {
    if (!isConnecting) return;
    const interval = setInterval(() => {
      setMessageIndex((prev) => (prev + 1) % loadingMessages.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [isConnecting]);

  useEffect(() => {
    let wasOffline = false;
    // Arrancó con lo guardado en el equipo: la franja de arriba ya avisa "Sin señal" y "Datos al
    // día", así que la vuelta de la conexión no lleva otro cartel
    let quiet = false;
    let isMounted = true;

    const checkConnection = async (isFirstCheck = false) => {
      // Arrancó sin señal con lo guardado en el equipo: se trabaja igual, sin la pantalla de
      // "sin conexión"; los chequeos de fondo avisan cuando vuelve
      if (isFirstCheck && (offlineStartedWith() || dataState().mode === 'updating')) {
        setIsOnline(false);
        setIsConnecting(false);
        setConnectionFailed(false);
        wasOffline = true;
        quiet = true;
        return;
      }
      if (isFirstCheck) {
        let connected = false;
        const maxAttempts = 15; // 15 attempts * 1.5s = ~22.5s maximum wait time
        
        for (let i = 1; i <= maxAttempts; i++) {
          if (!isMounted) return;
          setAttempts(i);
          try {
            await api.get('/cash/current', { silent: true } as any);
            connected = true;
            break;
          } catch (e) {
            if (i < maxAttempts) {
              await new Promise((resolve) => setTimeout(resolve, 1500));
            }
          }
        }

        if (!isMounted) return;

        if (connected) {
          setIsOnline(true);
          setIsConnecting(false);
          setConnectionFailed(false);
        } else {
          setIsOnline(false);
          setConnectionFailed(true);
        }
      } else {
        // Standard background health checks
        try {
          await api.get('/cash/current', { silent: true } as any);
          if (!isMounted) return;
          setIsOnline(true);
          if (wasOffline) {
            if (!quiet) toast.success('Conexión restablecida con el servidor principal');
            wasOffline = false;
            quiet = false;
          }
        } catch (e) {
          if (!isMounted) return;
          setIsOnline(false);
          if (!wasOffline) {
            quiet = false;
            toast.error('Conexión perdida con el servidor. Operando en modo local.');
            wasOffline = true;
          }
        }
      }
    };

    setIsConnecting(true);
    setConnectionFailed(false);
    checkConnection(true);
    
    const interval = setInterval(() => checkConnection(false), 10000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [retryTrigger]);

  useEffect(() => {
    const isElectron = /electron/i.test(navigator.userAgent);
    if (isElectron) {
      try {
        const { ipcRenderer } = window.require('electron');
        ipcRenderer.on('update_available', () => {
          toast.success('🚀 Nueva versión disponible. Descargando...', { duration: 6000 });
        });
        ipcRenderer.on('update_downloaded', () => {
          setShowUpdate(true);
        });
      } catch (e) {
        console.warn('Electron IPC not available');
      }
    }
  }, []);

  const handleRetry = () => {
    setRetryTrigger(prev => prev + 1);
  };

  const location = useLocation();
  const isPOS = location.pathname === '/pos';
  // Pantallas de trabajo sin el menú del panel: la caja, el salón y la cocina (al panel se entra con el engranaje)
  const fullScreen = isPOS || ['/salon', '/salon/pase', '/salon/cierre', '/cocina'].includes(location.pathname);
  const navigate = useNavigate();
  const isAdminUser = user?.role === 'ADMIN';

  // Dueño en el celular: la app móvil arranca en Inicio (una vez por sesión; después "Vender" sí abre el POS)
  const ownerMobile = useOwnerMobile();
  const staffMobile = useStaffMobile();
  const pwa = usePwaInstall();
  useEffect(() => {
    if (!ownerMobile.active || sessionStorage.getItem('owner_mobile_started')) return;
    sessionStorage.setItem('owner_mobile_started', '1');
    if (location.pathname === '/pos' || location.pathname === '/') navigate('/inicio', { replace: true });
  }, [ownerMobile.active]);
  // Sin vender en el mostrador (solo turnos o solo tienda, en Configuración → Qué hacés con Ventra): abrir la app
  // no cae en la caja sino en la agenda o la tienda. La caja sigue andando si se entra por el link.
  const planFeatures = usePlanStore((s) => s.features);
  const intents = useBusinessStore((s) => s.intents);
  const counterOff = planFeatures.caja && !usedFeatures(planFeatures, intents).caja;
  useEffect(() => {
    if (!counterOff || ownerMobile.active || !isAdminUser) return;
    if (location.pathname === '/pos' || location.pathname === '/' || location.pathname === '/dashboard') navigate(planHome(usedFeatures(planFeatures, intents), false), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counterOff, isAdminUser]);
  // Distribuidora: al entrar, cada uno a lo suyo. El dueño a "Hoy"; los demás, a lo que eligió
  // este equipo (tomar pedidos, reparto o mostrador). Una vez por sesión, desde la caja.
  useEffect(() => {
    if (ownerMobile.active || !hasFeature('preorders') || sessionStorage.getItem('distrib_started')) return;
    // El recorrido completo pasa por la caja: no es "recién entró"
    if (useTourStore.getState().activeTour) return;
    if (location.pathname !== '/pos' && location.pathname !== '/') return;
        sessionStorage.setItem('distrib_started', '1');
    if (isAdminUser) { navigate('/hoy', { replace: true }); return; }
    // Lo que hace el usuario (lo eligió el dueño en Usuarios) manda; si no tiene, lo que eligió este equipo.
    // Se decide ya, con lo que sabe el equipo (esperar al servidor perdía la redirección si la
    // pantalla se volvía a armar), y de fondo se pregunta por si el dueño se lo cambió.
    const go = (wr: WorkRole | null) => {
      const start = deviceStart();
      const target = wr ? WORK_PATH[wr] : start ? START_PATH[start] : '/empezar';
      if (target !== '/pos') navigate(target, { replace: true });
    };
    const before = myWorkRole();
    go(before);
    api.get('/auth/me', { silent: true } as any)
      .then(({ data }) => {
        const current = useAuthStore.getState().user;
        if (data?.id && current?.id === data.id) useAuthStore.getState().setUser({ ...current, ...data });
        const now = myWorkRole();
        if (now && now !== before && window.location.hash.replace(/^#/, '').split('?')[0] === '/pos') navigate(WORK_PATH[now], { replace: true });
      })
      .catch(() => {});
  }, [ownerMobile.active, location.pathname, isAdminUser]);
  const bizProfile = useBusinessStore((s) => s.profile);
  // Restaurante: el inicio es el salón (las mesas), no el mostrador. Una vez por sesión, al abrir;
  // después "Caja" sí abre el mostrador. El que tiene puesto Mostrador entra a la caja como siempre.
  useEffect(() => {
    if (ownerMobile.active || !hasFeature('tables') || sessionStorage.getItem('gastro_started')) return;
    if (useTourStore.getState().activeTour) return;
    if (location.pathname !== '/pos' && location.pathname !== '/') return;
    sessionStorage.setItem('gastro_started', '1');
    if (myWorkRole() === 'MOSTRADOR') return;
    navigate('/salon', { replace: true });
  }, [ownerMobile.active, location.pathname, bizProfile]);
  // Imprenta: Taller y Diseño trabajan solo en los encargos (sin caja, precios ni cobros).
  // Si el dueño puso su clave en ese equipo (Configuración), puede ir a lo demás.
  const workRoleNow = useWorkRole();
  useEffect(() => {
    if (sessionStorage.getItem('admin_unlocked') === 'true') return;
    if (isProductionRole(workRoleNow) && !PRODUCTION_PATHS.includes(location.pathname)) navigate('/encargos', { replace: true });
    // Restaurante: el mozo, solo el salón; la cocina, solo las comandas
    const mine = workRoleNow && GASTRO_PATHS[workRoleNow];
    if (mine && !mine.includes(location.pathname)) navigate(mine[0], { replace: true });
  }, [workRoleNow, location.pathname]);
  const isMobileOnlyPath = location.pathname === '/inicio' || location.pathname === '/mas';
  useEffect(() => {
    // Las pantallas de la app móvil no existen en la versión completa
    if (!ownerMobile.active && !staffMobile.active && isMobileOnlyPath) navigate(isAdminUser ? '/dashboard' : '/pos', { replace: true });
  }, [ownerMobile.active, staffMobile.active, isMobileOnlyPath]);

  if (connectionFailed) {
    return (
      <div className="h-screen w-full bg-[#f1f5f9] flex flex-col items-center justify-center relative overflow-hidden select-none">
        <div className="relative z-10 flex flex-col items-center max-w-md w-full px-6 text-center">
          <motion.div 
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 100 }}
            className="w-20 h-20 rounded-3xl bg-rose-50 border border-rose-100 flex items-center justify-center mb-6 shadow-sm"
          >
            <WifiOff className="w-10 h-10 text-rose-600" />
          </motion.div>

          <h2 className="text-2xl font-black text-slate-800 tracking-tight leading-none mb-3">Sin Conexión con el Servidor</h2>
          <p className="text-slate-700 text-xs leading-relaxed mb-8">
            El Punto de Venta no pudo comunicarse con el servicio local de base de datos. Por favor, asegúrate de que el motor del backend se esté ejecutando y no esté bloqueado por el cortafuegos.
          </p>

          <motion.button 
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={handleRetry}
            className="w-full flex items-center justify-center gap-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm px-6 py-3.5 rounded-2xl shadow-md transition-all active:scale-[0.98]"
          >
            <RefreshCw className="w-4 h-4 text-white" />
            <span>REINTENTAR CONEXIÓN</span>
          </motion.button>
        </div>
      </div>
    );
  }

  if (isConnecting) {
    return (
      <div className="h-screen w-full bg-[#f1f5f9] flex flex-col items-center justify-center relative overflow-hidden select-none">
        <div className="relative z-10 flex flex-col items-center gap-10">
          <div className="flex items-center justify-center">
            <GoDeliveryLogo className="w-28 h-28" />
          </div>

          <div className="text-center flex flex-col items-center gap-1.5">
            <h1 className="text-3xl font-bold text-slate-800 tracking-tight leading-none">Ventra POS</h1>
            <p className="text-rose-700 text-[13px] font-medium mt-3 flex items-center justify-center gap-2">
              <span>Cargando el punto de venta</span>
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-600"></span>
              </span>
            </p>
          </div>

          <div className="flex flex-col items-center justify-center mt-2">
            {/* Giro en CSS: se ve en movimiento también con framer-motion apagado. Con Ventri
                prendida, en vez del círculo sale impresa de la ranura (ver components/common/Ventri) */}
            {ventri
              ? <VentriImprimiendo size={92} />
              : <div className="w-10 h-10 rounded-full border-[3px] border-slate-200 border-t-rose-600 animate-spin" />}
            <div className="h-6 flex items-center justify-center overflow-hidden mt-6 min-w-[280px]">
              <span key={messageIndex} className="text-[13px] font-medium text-slate-500 block text-center anim-rise">
                {loadingMessages[messageIndex]}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (staffMobile.active) {
    return <StaffMobileShell>{children}<GuidedTour /></StaffMobileShell>;
  }

  if (ownerMobile.active) {
    return <MobileShell><GoOrderAlert /><PlanGate mobile>{children}</PlanGate><WelcomeSetup mobile /><StoreNameRequired mobile /><GuidedTour /><ClientPreview /><ProductReviewWatcher /></MobileShell>;
  }

  return (
    <div className="h-[100dvh] w-full flex bg-slate-50 dark:bg-slate-950 overflow-hidden relative transition-colors duration-300">
      {!fullScreen && (
        <>
          {/* Backdrop mask for mobile menu */}
          <AnimatePresence>
            {showMobileMenu && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowMobileMenu(false)}
                className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] z-50 md:hidden"
              />
            )}
          </AnimatePresence>

          {/* Sidebar wrapper */}
          <div
            className={`h-full shrink-0 fixed inset-y-0 left-0 z-50 md:static md:translate-x-0 mobile-sidebar ${
              showMobileMenu ? 'open shadow-2xl' : ''
            }`}
            style={{ width: isCollapsed ? '5rem' : '16rem' }}
          >
            <Sidebar 
              isCollapsed={isCollapsed} 
              setIsCollapsed={setIsCollapsed} 
              onCloseMobile={() => setShowMobileMenu(false)}
            />
          </div>
        </>
      )}

      <div className="flex-1 min-w-0 flex flex-col h-full relative overflow-hidden">
        {/* Aviso de pedido GO: franja arriba, corre el contenido hacia abajo (no tapa nada) */}
        <GoOrderAlert />
        {/* Comandas: las imprime esta PC si tiene impresoras de cocina */}
        <Suspense fallback={null}><PrintAgent /></Suspense>
        {/* Demo pública: qué plan se prueba y el botón para empezar, en franja (no tapa nada) */}
        <DemoPlanSwitcher mobile={false} />
        {/* TopBar */}
        {!fullScreen && (
          <header className="h-14 bg-white/95 border-b border-slate-200 px-4 md:px-5 flex items-center justify-between shrink-0 sticky top-0 z-40">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowMobileMenu(true)}
              className="md:hidden p-1.5 -ml-1 text-slate-700 hover:text-slate-700 hover:bg-slate-50 rounded-lg focus:outline-none"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>

          {/* min-w-0: con la barra llena, el buscador se achica en vez de empujar el nombre fuera de la pantalla */}
          <div className="flex-1 min-w-0 max-w-lg px-2 sm:px-6">
            {/* Abre la paleta Ctrl+K: busca pantallas y acciones de todo el sistema */}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))}
              title="Buscar pantallas y acciones (Ctrl K)"
              className="w-full min-w-[2.25rem] h-9 flex items-center gap-2.5 pl-2.5 pr-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-400 text-[13px] transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4 shrink-0" />
              <span className="flex-1 text-left truncate">Buscar pantallas y acciones…</span>
              <kbd className="hidden xl:inline-flex shrink-0 whitespace-nowrap items-center h-5 px-1.5 rounded-md border border-slate-200 bg-white text-[10.5px] font-mono font-semibold text-slate-500">Ctrl K</kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 xl:gap-3 shrink-0">
            {/* Grupos de comercios: el administrador cambia de comercio (sin grupo no aparece) */}
            <StoreSwitcher />
            <AskBusinessButton />
            <GettingStartedPill />
            {pwa.mode === 'prompt' && (
              <button
                onClick={() => pwa.install()}
                title="Instalá Ventra como app: se abre en su propia ventana, sin el navegador"
                className="hidden sm:flex items-center gap-1.5 h-8 px-2.5 xl:px-3 rounded-full whitespace-nowrap shrink-0 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[12px] font-semibold transition-colors"
              >
                <Download className="w-3.5 h-3.5" /> <span className="hidden xl:inline">Instalar app</span>
              </button>
            )}
            <SystemStatusPill />
            <HelpMenu pathname={location.pathname} placement="header" />
            <ThemeToggle />
            <NotificationBell />
            <UpdateBadge />
            <div className="h-6 w-px bg-slate-200 mx-1 hidden xl:block" />

            <div className="flex items-center gap-3 xl:pl-2" title={user?.fullName || undefined}>
              <div className="text-right hidden xl:block">
                <p className="text-[13px] font-semibold text-slate-800 leading-none">{user?.fullName}</p>
                <p className="text-[11.5px] font-medium text-slate-400 mt-1">{({ ADMIN: 'Administrador', SUPERVISOR: 'Supervisor', CASHIER: 'Cajero' } as Record<string, string>)[user?.role || ''] || user?.role}</p>
              </div>
              <div className="w-9 h-9 rounded-full bg-rose-600 flex items-center justify-center font-bold text-white text-sm">
                {user?.username?.[0]?.toUpperCase()}
              </div>
            </div>
          </div>
        </header>
        )}

        {/* Content Area */}
        <main className={`flex-1 min-w-0 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 relative flex flex-col ${location.pathname.startsWith('/agenda') ? 'ag-warm' : ''} ${isPOS ? 'p-0 md:p-4' : /^\/(salon|cocina)/.test(location.pathname) ? 'p-0' : 'p-4'}`}>
          <SubscriptionBanner />
          {showUpdate && (
            <motion.div initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="mx-2 mb-3 p-3 bg-rose-600 rounded-xl flex items-center justify-between z-50">
              <div className="flex items-center gap-3 text-white">
                <Download className="w-5 h-5" />
                <p className="text-sm font-semibold">Hay una actualización lista para instalar</p>
              </div>
              <button
                onClick={() => {
                  const { ipcRenderer } = window.require('electron');
                  ipcRenderer.send('restart_app');
                }}
                className="px-4 py-1.5 bg-white text-rose-600 rounded-lg text-xs font-bold hover:bg-rose-55 transition-all"
              >
                Reiniciar y Actualizar
              </button>
            </motion.div>
          )}
          <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">
            <PlanGate mobile={false}>{children}</PlanGate>
            <ScannedPurchasesWatcher />
            <ScanJobPanel />
            <ProductReviewWatcher />
          </div>
        </main>
      </div>

      <GuidedTour />
      <OfflineStartBanner />
      <ClientPreview />

      {/* La calculadora (F3) vive acá para que funcione en cualquier sección y también en modo admin */}
      <CalculatorModal isOpen={showCalculator} onClose={() => setShowCalculator(false)} />

      {/* Ctrl+K: buscar cualquier acción o pantalla */}
      <CommandPalette />

      {/* Bienvenida del primer uso (solo el dueño, una vez por comercio) */}
      <WelcomeSetup mobile={false} />
      {/* El nombre del comercio es obligatorio (sale en tickets, notas, remitos y facturas) */}
      <StoreNameRequired mobile={false} />

      {/* Demo pública: qué plan se está probando y cómo cambiarlo */}
    </div>
  );
}
