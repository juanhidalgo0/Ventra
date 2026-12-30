import React, { useEffect, useState, lazy, Suspense } from 'react';
import { useApplyTheme } from './utils/panelTheme';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import { isStandalone } from './utils/pwaInstall';
import { useOwnerAccess } from './utils/managerAccess';
import { usePOSStore } from './stores/posStore';
import LoginPage from './components/auth/LoginPage';
import ConnectionScreen from './components/auth/ConnectionScreen';
import MainLayout from './components/layout/MainLayout';
import ScreenGuard from './components/common/ScreenGuard';
import { useBusinessStore } from './stores/businessStore';
import POSScreen from './components/pos/POSScreen';
import { motion, MotionConfig, AnimatePresence } from 'framer-motion';
import api, { resolveServerUrl } from './services/api';
import { wsService } from './services/websocket';
import Updater from './components/updater/Updater';
import AdminBroadcast from './components/common/AdminBroadcast';
import WhatsNew from './components/common/WhatsNew';
import InitialCatalogOffer from './components/onboarding/InitialCatalogOffer';
import YearReview from './components/yearReview/YearReview';
import YearReviewInvite from './components/yearReview/YearReviewInvite';
import InviteStore from './components/referral/InviteStore';
import SuggestIdea from './components/common/SuggestIdea';
import Achievements from './components/achievements/Achievements';
import { installUndoKeys } from './utils/undo';
import { installUiZoom } from './utils/uiZoom';

// Ctrl+Z deshace lo último que se borró (utils/undo.tsx)
installUndoKeys();
// Tamaño de la letra guardado en esta PC (app de escritorio)
installUiZoom();
import GlobalLoadingBar from './components/common/GlobalLoadingBar';
import SyncDownloadBanner from './components/common/SyncDownloadBanner';
import { startOnlineOrdersSync, stopOnlineOrdersSync } from './services/onlineStoreOrders';
import { APP_VERSION } from './appVersion';
import { saveWarmData, loadWarmData, isUnreachable, isLocalServer, markOfflineStart, markUpdating, markUpToDate, startsInstantly, dataState } from './services/offlineStart';

import { CheckCircle2, XCircle } from 'lucide-react';
import { MangoLogo } from './components/common/MangoLogo';
import { toggleFullscreen } from './utils/fullscreen';
import { shortcutsLocked } from './utils/shortcutLock';
import { useOwnerMobile, useStaffMobile } from './utils/ownerMobile';
import { startStoreSettingsSync } from './services/storeSettings';
import ComingSoonScreen from './components/common/ComingSoon';
import { COMING_SOON } from './utils/comingSoon';
import { Calculator } from 'lucide-react';
import toast from 'react-hot-toast';
import OpeningScreen from './components/common/OpeningScreen';
import { noteFullCatalog } from './utils/catalogSeq';

// Code-split / Lazy-loaded screens
const ProductsScreen = lazy(() => import('./components/products/ProductsScreen'));
const ProAgendaShell = lazy(() => import('./components/agenda/ProAgendaShell'));
const CashRegisterScreen = lazy(() => import('./components/cash-register/CashRegisterScreen'));
const CashControlScreen = lazy(() => import('./components/cash-register/CashControlScreen'));
const HistorialScreen = lazy(() => import('./components/pos/HistorialScreen'));
const PreventaScreen = lazy(() => import('./components/preorders/PreventaScreen'));
const RepartoScreen = lazy(() => import('./components/reparto/RepartoScreen'));
const DistribReportsScreen = lazy(() => import('./components/distribuidora/DistribReportsScreen'));
const WorkOrdersScreen = lazy(() => import('./components/workorders/WorkOrdersScreen'));
const SalonScreen = lazy(() => import('./components/gastro/SalonScreen'));
const GastroSettings = lazy(() => import('./components/gastro/GastroSettings'));
const KitchenScreen = lazy(() => import('./components/gastro/KitchenScreen'));
const GastroReport = lazy(() => import('./components/gastro/GastroReport'));
const PassScreen = lazy(() => import('./components/gastro/PassScreen'));
const ShiftScreen = lazy(() => import('./components/gastro/ShiftScreen'));
const QuotesScreen = lazy(() => import('./components/pos/QuotesScreen'));
const HoyScreen = lazy(() => import('./components/distribuidora/HoyScreen'));
const StartChooser = lazy(() => import('./components/distribuidora/StartChooser'));
const GastosScreen = lazy(() => import('./components/cash-register/GastosScreen'));
const CuentasCorrientesScreen = lazy(() => import('./components/clients/CuentasCorrientesScreen'));
const PromosScreen = lazy(() => import('./components/products/PromosScreen'));
const DashboardScreen = lazy(() => import('./components/dashboard/DashboardScreen'));
const ReportsScreen = lazy(() => import('./components/dashboard/ReportsScreen'));
const EmployeeConsumptionScreen = lazy(() => import('./components/reports/EmployeeConsumptionScreen'));
const BranchesScreen = lazy(() => import('./components/branches/BranchesScreen'));
const VoidControlScreen = lazy(() => import('./components/reports/VoidControlScreen'));
const ConectaScreen = lazy(() => import('./components/conecta/ConectaScreen'));
const DesposteScreen = lazy(() => import('./components/carniceria/DesposteScreen'));
const FiscalScreen = lazy(() => import('./components/dashboard/FiscalScreen'));
const PurchasesScreen = lazy(() => import('./components/products/PurchasesScreen'));
const StockControlScreen = lazy(() => import('./components/products/StockControlScreen'));
const StockAuditScreen = lazy(() => import('./components/products/StockAuditScreen'));
const MarketingScreen = lazy(() => import('./components/marketing/MarketingScreen'));
const TreasuryScreen = lazy(() => import('./components/pos/TreasuryScreen'));
const OnlineStoreScreen = lazy(() => import('./components/settings/OnlineStoreScreen'));
const OnlineStoreMetricsScreen = lazy(() => import('./components/settings/OnlineStoreMetricsScreen'));
const GoScreen = lazy(() => import('./components/go/GoScreen'));
const EarningsDivisionScreen = lazy(() => import('./components/settings/EarningsDivisionScreen'));
const SettingsScreen = lazy(() => import('./components/settings/SettingsScreen'));
const RemoteAccessScreen = lazy(() => import('./components/settings/RemoteAccessScreen'));
const SuppliersScreen = lazy(() => import('./components/suppliers/SuppliersScreen'));
const MobileHomeScreen = lazy(() => import('./components/mobile/MobileHomeScreen'));
const MobileMoreScreen = lazy(() => import('./components/mobile/MobileMoreScreen'));
const MobileSellScreen = lazy(() => import('./components/mobile/MobileSellScreen'));
const StaffMoreScreen = lazy(() => import('./components/mobile/StaffMoreScreen'));
const MobileMovementsScreen = lazy(() => import('./components/mobile/MobileMovementsScreen'));
const MobileProductsScreen = lazy(() => import('./components/mobile/MobileProductsScreen'));
const MobileCashScreen = lazy(() => import('./components/mobile/MobileCashScreen'));
const MobileExpensesScreen = lazy(() => import('./components/mobile/MobileExpensesScreen'));
const MobileClientsScreen = lazy(() => import('./components/mobile/MobileClientsScreen'));
const MobileSuppliersScreen = lazy(() => import('./components/mobile/MobileSuppliersScreen'));
const MobilePurchasesScreen = lazy(() => import('./components/mobile/MobilePurchasesScreen'));
const MobilePromosScreen = lazy(() => import('./components/mobile/MobilePromosScreen'));
const MobileTreasuryScreen = lazy(() => import('./components/mobile/MobileTreasuryScreen'));
const MobileStoreScreen = lazy(() => import('./components/mobile/MobileStoreScreen'));
const OnlineOrdersScreen = lazy(() => import('./components/orders/OnlineOrdersScreen'));
const MobileReportsScreen = lazy(() => import('./components/mobile/MobileReportsScreen'));
const MobileFiscalScreen = lazy(() => import('./components/mobile/MobileFiscalScreen'));
const MobileNotificationsScreen = lazy(() => import('./components/mobile/MobileNotificationsScreen'));
const StoreHomeScreen = lazy(() => import('./components/store/StoreHomeScreen'));
const AgendaScreen = lazy(() => import('./components/agenda/AgendaScreen'));
const AgendaPayoutsScreen = lazy(() => import('./components/agenda/AgendaPayoutsScreen'));
const AgendaClientsScreen = lazy(() => import('./components/agenda/AgendaClientsScreen'));
const VouchersScreen = lazy(() => import('./components/agenda/VouchersScreen'));
const AgendaPaymentsScreen = lazy(() => import('./components/agenda/AgendaPaymentsScreen'));
const AgendaMovesScreen = lazy(() => import('./components/agenda/AgendaMovesScreen'));
const AgendaNumbersScreen = lazy(() => import('./components/agenda/AgendaNumbersScreen'));
const PatientsScreen = lazy(() => import('./components/nutri/PatientsScreen'));
const PatientScreen = lazy(() => import('./components/nutri/PatientScreen'));
const ObrasSocialesScreen = lazy(() => import('./components/nutri/ObrasSocialesScreen'));
const MobileSettingsScreen = lazy(() => import('./components/mobile/MobileSettingsScreen'));
const MobileSettingsSection = lazy(() => import('./components/mobile/MobileSettingsScreen').then((m) => ({ default: m.MobileSettingsSection })));

/** Guarda en el equipo lo que se bajó al abrir: con eso se arranca la próxima vez si no hay señal */
function rememberWarmData() {
  const st = usePOSStore.getState();
  saveWarmData({ categories: st.categories, products: st.products, promotions: st.rawPromotions?.length ? st.rawPromotions : st.promotions, clients: st.clients });
}

/**
 * Arrancó sin señal: prueba de fondo (cada 30 s y cuando el celular avisa que volvió la
 * conexión) y, apenas el servidor contesta, refresca catálogo y clientes sin cortar lo que se
 * está haciendo. Los pedidos y ventas guardados en el equipo se mandan con sus propias colas.
 */
/** Baja catálogo, clientes y promos y los pone en la caja sin cortar lo que se está haciendo */
async function refreshCatalog(firstTimeout?: number) {
  const [categoriesRes, catalogRes, clientsRes, promotionsRes] = await Promise.all([
    api.get('/categories', { silent: true, ...(firstTimeout ? { timeout: firstTimeout } : {}) } as any),
    api.get('/products/pos-catalog', { silent: true } as any),
    api.get('/clients', { silent: true } as any),
    api.get('/promotions', { silent: true } as any).catch(() => ({ data: usePOSStore.getState().rawPromotions })),
  ]);
  const raw = catalogRes.data?.products || (Array.isArray(catalogRes.data) ? catalogRes.data : []);
  noteFullCatalog(catalogRes.data);
  const products = raw.map((p: any) => {
    const barcodeList = [p.barcode, ...(p.additionalBarcodes?.map((b: any) => b.barcode) || [])].filter(Boolean);
    return { ...p, imageUrl: resolveServerUrl(p.imageUrl), _searchToken: `${p.name.toLowerCase()} ${p.sku?.toLowerCase() || ''} ${barcodeList.join(' ')}`.trim() };
  }).sort((a: any, b: any) => (b.salesCount ?? 0) - (a.salesCount ?? 0) || (a.name || '').localeCompare(b.name || ''));
  const st = usePOSStore.getState();
  st.setCategories(categoriesRes.data || []);
  st.setProducts(products);
  st.setClients(clientsRes.data || []);
  st.setPromotions(promotionsRes.data || []);
  rememberWarmData();
}

let reconnecting = false;
function reconnectInBackground() {
  if (reconnecting) return;
  reconnecting = true;
  let timer = 0;
  const attempt = async () => {
    try {
      await refreshCatalog();
      markUpToDate();
      window.clearInterval(timer);
      window.removeEventListener('online', attempt);
      reconnecting = false;
    } catch { /* sigue sin señal: se vuelve a probar */ }
  };
  timer = window.setInterval(attempt, 30000);
  window.addEventListener('online', attempt);
}

/**
 * Celular: se muestra lo guardado y se actualiza de fondo, con el aviso "Actualizando datos".
 * Sin señal, queda el aviso "Sin señal" y se sigue probando.
 */
let refreshing = false;
async function refreshWithNotice(savedAt: string | null) {
  if (refreshing) return;
  refreshing = true;
  markUpdating(savedAt);
  try {
    await refreshCatalog();
    markUpToDate();
  } catch (err: any) {
    if (isUnreachable(err)) { markOfflineStart(savedAt || new Date().toISOString()); reconnectInBackground(); }
    else markUpToDate();
  } finally {
    refreshing = false;
  }
}

/**
 * Abrir rápido en la PC. Pide todo junto; si en 0,7 s no llegó y hay algo guardado en el equipo,
 * se abre con eso y se actualiza de fondo. Si el servidor no contesta, el error sube para que el
 * arranque de siempre reintente.
 */
async function openFast(): Promise<boolean> {
  const st = usePOSStore.getState();
  const savedSoon = loadWarmData();
  let done = false;
  const fresh = refreshCatalog(7000).then(() => { done = true; });
  fresh.catch(() => {}); // el error se atiende abajo; que no quede suelto
  await Promise.race([fresh, new Promise((r) => setTimeout(r, 700))]);
  const saved = done ? null : await savedSoon;
  if (done || !saved?.products?.length) {
    await fresh;
    markUpToDate();
    st.setIsWarmed(true);
    return true;
  }
  st.setCategories(saved.categories || []);
  st.setProducts(saved.products);
  st.setPromotions(saved.promotions || []);
  st.setClients(saved.clients || []);
  markUpdating(saved.savedAt);
  st.setIsWarmed(true);
  fresh.then(() => {
    const changed = usePOSStore.getState().refreshCartPrices(saved.products);
    markUpToDate();
    if (changed) toast(changed === 1 ? 'Cambió el precio de un producto del ticket: ya está actualizado.' : `Cambiaron ${changed} precios del ticket: ya están actualizados.`, { icon: '🏷️', duration: 6000 });
  }).catch((err) => {
    if (isUnreachable(err)) { markOfflineStart(saved.savedAt); reconnectInBackground(); }
    else refreshWithNotice(saved.savedAt);
  });
  return true;
}

// Volver a la app después de un rato (el celular la tuvo en segundo plano): se actualiza sola
if (typeof document !== 'undefined') {
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (!hiddenAt || Date.now() - hiddenAt < 5 * 60_000 || !startsInstantly()) return;
    if (!localStorage.getItem('accessToken') || dataState().mode === 'offline') return;
    refreshWithNotice(new Date(dataState().freshAt || hiddenAt).toISOString());
  });
}

/** En la app del dueño en el celular, algunas pestañas tienen su propia pantalla. */
function OwnerMobileOr({ mobile, children }: { mobile: React.ReactNode; children: React.ReactNode }) {
  return <>{useOwnerMobile().active ? mobile : children}</>;
}

function ConnectionGuard({ children }: { children: React.ReactNode }) {
  // "Caja principal / caja adicional" solo tiene sentido en el programa de la PC. En el celular o
  // en un navegador, la caja es la de la dirección que se abrió: se usa esa y se sigue de largo.
  if (!localStorage.getItem('server_ip') && !(window as any).__TAURI__ && window.location.protocol.startsWith('http')) {
    localStorage.setItem('server_ip', window.location.host);
    localStorage.setItem('saved_client_ip', window.location.host);
    localStorage.setItem('connection_mode', 'CLIENT');
  }
  const hasConnection = !!localStorage.getItem('server_ip');
  return hasConnection ? <>{children}</> : <Navigate to="/setup" />;
}

function PrivateRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  return isAuthenticated ? <ConnectionGuard>{children}</ConnectionGuard> : <Navigate to="/login" />;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuthStore();
  const isAdminUnlocked = sessionStorage.getItem('admin_unlocked') === 'true';
  return isAuthenticated && (user?.role === 'ADMIN' || isAdminUnlocked) ? <>{children}</> : <Navigate to="/pos" replace />;
}

/**
 * Profesional de la agenda con usuario propio (barbero, estilista...): ve solo su agenda, sin la
 * caja ni los menús del comercio. Si el dueño pone el candado en ese equipo, ve todo como siempre.
 */
function ProAgendaOr({ children }: { children: React.ReactNode }) {
  const staffId = useAuthStore((s) => s.user?.agendaStaffId);
  const unlocked = sessionStorage.getItem('admin_unlocked') === 'true';
  if (staffId && !unlocked) {
    return (
      <Suspense fallback={<div className="h-screen flex items-center justify-center text-[13px] text-slate-500">Cargando tu agenda…</div>}>
        <ProAgendaShell staffId={staffId} />
      </Suspense>
    );
  }
  return <>{children}</>;
}

/** Solo el dueño (con su cuenta o con el candado sobre la del cajero): nunca un encargado */
function OwnerOnlyRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  const owner = useOwnerAccess();
  return isAuthenticated && owner ? <>{children}</> : <Navigate to="/pos" replace />;
}

/** En el celular, dueño o empleado: la pantalla del celular */
function PhoneOr({ mobile, children }: { mobile: React.ReactNode; children: React.ReactNode }) {
  const owner = useOwnerMobile().active;
  const staff = useStaffMobile().active;
  return <>{owner || staff ? mobile : children}</>;
}

/** "Más" del empleado: solo lo suyo (su caja, gastos, cerrar sesión) */
function StaffOr({ staff, children }: { staff: React.ReactNode; children: React.ReactNode }) {
  return <>{useStaffMobile().active ? staff : children}</>;
}

/** Distribuidora (preventa y reparto): el inicio del dueño en el celular es "Hoy" */
function DistribuidoraOr({ hoy, children }: { hoy: any; children: any }) {
  const preorders = useBusinessStore((s) => s.features.preorders);
  return preorders ? hoy : children;
}

export default function App() {
  // Get active port from URL query params (passed by Electron in production)
  const urlParams = new URLSearchParams(window.location.search);
  const backendPort = urlParams.get('backend_port');
  if (backendPort) {
    sessionStorage.setItem('active_backend_port', backendPort);
  }

  useEffect(() => {
    if ((window as any).__TAURI__) {
      const invokeFn = (window as any).__TAURI__.core?.invoke || (window as any).__TAURI__.invoke;
      if (invokeFn) {
        invokeFn('get_backend_port')
          .then((port: number) => {
            if (port) {
              const currentPort = sessionStorage.getItem('active_backend_port');
              if (currentPort !== port.toString()) {
                console.log("[App] Retrieved dynamic backend port:", port);
                sessionStorage.setItem('active_backend_port', port.toString());
              }
            }
          })
          .catch((e: any) => console.error("[App] Failed to fetch backend port from Tauri", e));
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        if (shortcutsLocked()) return;
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Synchronously parse token and user credentials from URL before rendering routes
  const getParamSync = (name: string) => {
    const stdParams = new URLSearchParams(window.location.search);
    if (stdParams.has(name)) return stdParams.get(name);
    const hashIdx = window.location.hash.indexOf('?');
    if (hashIdx !== -1) {
      const hashParams = new URLSearchParams(window.location.hash.substring(hashIdx));
      if (hashParams.has(name)) return hashParams.get(name);
    }
    return null;
  };

  const syncToken = getParamSync('token');
  const syncUser = getParamSync('user');

  if (syncToken) {
    const host = window.location.hostname;
    const hostWithPort = window.location.port ? `${host}:${window.location.port}` : host;
    localStorage.setItem('server_ip', hostWithPort);
    localStorage.setItem('saved_client_ip', hostWithPort);
    localStorage.setItem('connection_mode', 'CLIENT');
    localStorage.setItem('accessToken', syncToken);
    
    if (syncUser) {
      try {
        const decodedUser = decodeURIComponent(syncUser);
        localStorage.setItem('user', decodedUser);
      } catch (e) {
        console.error("Failed to parse user param synchronously", e);
      }
    }
    // Instantly update Zustand store state before render destructuring
    useAuthStore.getState().checkAuth();
    
    // Clear URL parameters immediately for security and router cleanliness
    const cleanUrl = window.location.origin + window.location.pathname + '#/pos';
    window.history.replaceState(null, '', cleanUrl);
  }

  // Clear cached connection and credentials on new app startup to force both screens (unless auto-connecting via QR)
  if (!sessionStorage.getItem('session_initialized')) {
    sessionStorage.setItem('session_initialized', 'true');
    // El profesional de la agenda con la app instalada en su celular queda adentro
    const proApp = isStandalone() && !!useAuthStore.getState().user?.agendaStaffId;
    if (!syncToken && !proApp) {
      // En la PC se recuerda si es la caja principal o una adicional: antes lo preguntaba en cada
      // arranque. Se cambia desde el ingreso, con "Cambiar cómo se usa esta PC".
      const host = window.location.hostname;
      const isPc = !host || host === 'localhost' || host === '127.0.0.1' || host.includes('tauri') || host.endsWith('.localhost');
      if (!isPc || !localStorage.getItem('connection_mode')) {
        localStorage.removeItem('server_ip');
        localStorage.removeItem('connection_mode');
      }
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('user');
      // La clave se sigue pidiendo en cada arranque: el store ya había leído la sesión anterior
      useAuthStore.setState({ user: null, isAuthenticated: false });
    }
  }

  const { autoLoginAdmin, isAuthenticated, user, checkAuth } = useAuthStore();
  const [perfMode, setPerfMode] = useState(() => localStorage.getItem('performance_mode') === 'true');
  const location = useLocation();

  useEffect(() => {
    if (location.pathname === '/pos' || location.pathname === '/') {
      const isAdminUnlocked = sessionStorage.getItem('admin_unlocked') === 'true' || localStorage.getItem('admin_unlocked') === 'true';
      if (isAdminUnlocked && user && user.role !== 'ADMIN') {
        sessionStorage.removeItem('admin_unlocked');
        sessionStorage.removeItem('adminAccessToken');
        sessionStorage.removeItem('adminRefreshToken');
        localStorage.removeItem('admin_unlocked');
      }
    }
  }, [location.pathname, user]);
  
  // Cache Warming State
  const { products, isWarmed, setProducts, setCategories, setClients, setIsWarmed, setPromotions } = usePOSStore();
  const [warmingProgress, setWarmingProgress] = useState(0);
  const [warmingStatus, setWarmingStatus] = useState('Preparando la caja…');
  const [warmingError, setWarmingError] = useState<string | null>(null);

  useEffect(() => {
    // Sync body attribute initially
    if (perfMode) {
      document.body.setAttribute('data-performance-mode', 'true');
    } else {
      document.body.removeAttribute('data-performance-mode');
    }

    const handleStorageChange = () => {
      const mode = localStorage.getItem('performance_mode') === 'true';
      setPerfMode(mode);
      if (mode) {
        document.body.setAttribute('data-performance-mode', 'true');
      } else {
        document.body.removeAttribute('data-performance-mode');
      }
    };

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('performance-mode-changed', handleStorageChange);

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('performance-mode-changed', handleStorageChange);
    };
  }, [perfMode]);

  useEffect(() => {
    const isAuthPath = location.pathname === '/login' || location.pathname === '/setup';
    if (isAuthPath) {
      document.body.classList.add('on-auth-screen');
    } else {
      document.body.classList.remove('on-auth-screen');
    }

    const serverIp = localStorage.getItem('server_ip') || sessionStorage.getItem('server_ip');
    if (serverIp) {
      autoLoginAdmin();
    }
  }, [location.pathname]);

 
  // Listen for real-time product updates from the backend via WebSockets
  useEffect(() => {
    if (!isAuthenticated) return;

    wsService.connect();

    const handleProductUpdated = (updatedProd: any) => {
      console.log('📡 Real-time product update received via WS:', updatedProd);
      const current = usePOSStore.getState().products;
      if (!updatedProd?.id || !current.some(p => p.id === updatedProd.id)) return;
      // El aviso puede traer solo algunos campos (una foto nueva manda { id, imageUrl }): se completa
      // con lo que ya tiene la caja, para no perder el nombre ni el precio.
      setProducts(current.map(p => {
        if (p.id !== updatedProd.id) return p;
        const merged: any = { ...p, ...updatedProd };
        if (updatedProd.imageUrl) merged.imageUrl = resolveServerUrl(updatedProd.imageUrl);
        const barcodeList = [merged.barcode, ...(merged.additionalBarcodes?.map((b: any) => b.barcode) || [])].filter(Boolean);
        merged._searchToken = `${merged.name?.toLowerCase() || ''} ${merged.sku?.toLowerCase() || ''} ${barcodeList.join(' ')}`.trim();
        return merged;
      }));
    };

    // Aumentar precios / Deshacer: llegan solo los precios nuevos de cada producto
    const handlePricesUpdated = (list: any[]) => {
      if (!Array.isArray(list) || !list.length) return;
      const byId = new Map(list.map((p) => [p.id, p]));
      const current = usePOSStore.getState().products;
      if (!current.some((p) => byId.has(p.id))) return;
      setProducts(current.map((p) => {
        const c = byId.get(p.id);
        if (!c) return p;
        const { id: _id, ...prices } = c;
        return { ...p, ...prices };
      }));
    };

    wsService.on('product:updated', handleProductUpdated);
    wsService.on('products:prices-updated', handlePricesUpdated);

    return () => {
      wsService.off('product:updated', handleProductUpdated);
      wsService.off('products:prices-updated', handlePricesUpdated);
    };
  }, [isAuthenticated, setProducts]);

  // Configuración del comercio (rubro, nombre, recargos...) compartida entre todos sus equipos
  useEffect(() => {
    if (!isAuthenticated) return;
    return startStoreSettingsSync();
  }, [isAuthenticated]);

  // Escucha en segundo plano los pedidos de la tienda online propia (Ventra) y
  // los guarda como Presupuesto local, además de llegarle al comercio por WhatsApp.
  useEffect(() => {
    if (!isAuthenticated) {
      stopOnlineOrdersSync();
      return;
    }
    startOnlineOrdersSync();
    return () => stopOnlineOrdersSync();
  }, [isAuthenticated]);

  // Cache Warming useEffect
  useEffect(() => {
    if (!isAuthenticated) {
      setIsWarmed(false);
      return;
    }

    const refreshCacheSilently = async () => {
      try {
        const [categoriesRes, promotionsRes, clientsRes] = await Promise.all([
          api.get('/categories'),
          api.get('/promotions'),
          api.get('/clients')
        ]);
        setCategories(categoriesRes.data);
        setPromotions(promotionsRes.data);
        setClients(clientsRes.data);

        let rawProducts = [];
        try {
          const catalogRes = await api.get('/products/pos-catalog');
          rawProducts = catalogRes.data?.products || (Array.isArray(catalogRes.data) ? catalogRes.data : []);
          noteFullCatalog(catalogRes.data);
        } catch {
          const productsRes = await api.get('/products?take=20000');
          rawProducts = productsRes.data || [];
        }

        const processedProducts = rawProducts.map((p: any) => {
          const barcodeList = [p.barcode, ...(p.additionalBarcodes?.map((b: any) => b.barcode) || [])].filter(Boolean);
          return {
            ...p,
            imageUrl: resolveServerUrl(p.imageUrl),
            _searchToken: `${p.name.toLowerCase()} ${p.sku?.toLowerCase() || ''} ${barcodeList.join(' ')}`.trim()
          };
        });
        processedProducts.sort((a: any, b: any) => {
          const aSales = a.salesCount ?? a._count?.saleItems ?? 0;
          const bSales = b.salesCount ?? b._count?.saleItems ?? 0;
          if (bSales !== aSales) return bSales - aSales;
          return (a.name || '').localeCompare(b.name || '');
        });
        setProducts(processedProducts);
      } catch (err) {
        console.error('Silent cache refresh failed:', err);
      }
    };

    if (isWarmed) {
      return;
    }

    let retryCount = 0;
    const warmCache = async () => {
      try {
        if (retryCount === 0) {
          setWarmingError(null);
          // En el celular no se espera: se muestra lo último guardado y se actualiza de fondo
          if (startsInstantly()) {
            const saved = await loadWarmData();
            if (saved) {
              setCategories(saved.categories || []);
              setProducts(saved.products || []);
              setPromotions(saved.promotions || []);
              setClients(saved.clients || []);
              setIsWarmed(true);
              refreshWithNotice(saved.savedAt);
              return;
            }
          }
        }
        // En la PC lo nuevo casi siempre llega enseguida. Si tarda, se abre con lo guardado y se
        // pone al día de fondo (con los precios del ticket incluidos, ver openFast).
        if (retryCount === 0 && await openFast()) return;

        setWarmingProgress(35);
        setWarmingStatus('Preparando la caja…');
        // Es la primera consulta y es chica: si no contesta en unos segundos (señal débil o nula)
        // se la da por caída, en vez de quedar esperando para siempre
        // (silent: sin los reintentos propios de api.ts; los reintentos los maneja este arranque)
        const categoriesRes = await api.get('/categories', { timeout: 7000, silent: true } as any);
        setCategories(categoriesRes.data);

        setWarmingProgress(60);
        setWarmingStatus('Cargando tus productos…');
        let rawProducts = [];
        try {
          const catalogRes = await api.get('/products/pos-catalog');
          rawProducts = catalogRes.data?.products || (Array.isArray(catalogRes.data) ? catalogRes.data : []);
          noteFullCatalog(catalogRes.data);
        } catch {
          const productsRes = await api.get('/products?take=20000');
          rawProducts = productsRes.data || [];
        }
        
        const processedProducts = rawProducts.map((p: any) => {
          const barcodeList = [p.barcode, ...(p.additionalBarcodes?.map((b: any) => b.barcode) || [])].filter(Boolean);
          return {
            ...p,
            imageUrl: resolveServerUrl(p.imageUrl),
            _searchToken: `${p.name.toLowerCase()} ${p.sku?.toLowerCase() || ''} ${barcodeList.join(' ')}`.trim()
          };
        });
        processedProducts.sort((a: any, b: any) => {
          const aSales = a.salesCount ?? a._count?.saleItems ?? 0;
          const bSales = b.salesCount ?? b._count?.saleItems ?? 0;
          if (bSales !== aSales) return bSales - aSales;
          return (a.name || '').localeCompare(b.name || '');
        });
        setProducts(processedProducts);

        setWarmingProgress(80);
        try {
          const promotionsRes = await api.get('/promotions');
          setPromotions(promotionsRes.data || []);
        } catch (promoErr) {
          console.warn('[Warmup] Promociones no disponibles temporalmente:', promoErr);
          setPromotions([]);
        }

        setWarmingProgress(95);
        try {
          const clientsRes = await api.get('/clients');
          setClients(clientsRes.data || []);
        } catch (clientErr) {
          console.warn('[Warmup] Clientes no disponibles temporalmente:', clientErr);
          setClients([]);
        }

        setWarmingProgress(100);
        setWarmingError(null);
        rememberWarmData();
        markUpToDate();
        setIsWarmed(true);
      } catch (err: any) {
        retryCount++;
        // Sin señal: arrancar con lo último que bajó este equipo y seguir probando de fondo.
        // Con el servidor en esta misma PC se lo espera unos segundos más (está arrancando).
        if (isUnreachable(err) && retryCount >= (isLocalServer() && navigator.onLine ? 20 : 1)) {
          const saved = await loadWarmData();
          if (saved) {
            setCategories(saved.categories || []);
            setProducts(saved.products || []);
            setPromotions(saved.promotions || []);
            setClients(saved.clients || []);
            markOfflineStart(saved.savedAt);
            reconnectInBackground();
            setIsWarmed(true);
            return;
          }
        }
        // During the first 20 attempts (~14-16s) while the backend finishes booting up,
        // do not display an alarming red error box. Keep a clean, polite status.
        if (retryCount <= 20) {
          setWarmingStatus('Preparando la caja…');
          setWarmingProgress(15 + Math.min(retryCount * 2, 20));
          // Seguido: así se entra apenas el servidor está listo
          setTimeout(warmCache, 700);
        } else {
          console.error('Failed to warm cache after retries:', err);
          const detailedError = err.response?.data?.message || err.message || 'Error desconocido';
          setWarmingError(`Error al sincronizar datos del servidor: ${detailedError}. Reintentando conectar...`);
          setTimeout(warmCache, 3500);
        }
      }
    };

    warmCache();
  }, [isAuthenticated, isWarmed]);

  // Claro/oscuro: la caja usa su propio botón; el resto del panel, el sol/luna de arriba (utils/panelTheme).
  useApplyTheme(location.pathname);

  const [globalImportStatus, setGlobalImportStatus] = useState<any>(null);

  useEffect(() => {
    wsService.connect();
    
    const handleProgress = (data: any) => {
      const isDone = data.progress === 100;
      const updated = {
        show: true,
        progress: data.progress,
        total: data.total,
        current: data.current,
        status: data.status,
        details: data.details,
        recentItems: [data.details?.lastItem, ...((window as any).globalImportStatus?.recentItems || [])].filter(Boolean).slice(0, 5),
        isMinimized: isDone ? false : ((window as any).globalImportStatus?.isMinimized ?? false),
        isComplete: isDone,
        error: null
      };
      (window as any).globalImportStatus = updated;
      window.dispatchEvent(new CustomEvent('import-progress-update'));
    };

    wsService.on('import:progress', handleProgress);

    const handleUpdate = () => {
      setGlobalImportStatus((window as any).globalImportStatus ? { ...(window as any).globalImportStatus } : null);
    };
    window.addEventListener('import-progress-update', handleUpdate);

    return () => {
      wsService.off('import:progress');
      window.removeEventListener('import-progress-update', handleUpdate);
    };
  }, []);

  if (isAuthenticated && !isWarmed) {
    return (
      <>
        <SyncDownloadBanner />
        <OpeningScreen status={warmingStatus} progress={warmingProgress || undefined} error={warmingError} />
      </>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <Routes>
        <Route path="/setup" element={<ConnectionScreen />} />
        <Route path="/login" element={<ConnectionGuard><LoginPage /></ConnectionGuard>} />
        <Route
          path="/*"
          element={
            <PrivateRoute>
              <ProAgendaOr>
              <MainLayout>
                <ScreenGuard>
                <Suspense fallback={
                  <div className="h-full w-full flex flex-col items-center justify-center p-8 text-slate-400">
                    <div className="w-8 h-8 border-3 border-rose-600 border-t-transparent rounded-full animate-spin mb-3" />
                    <span className="text-xs font-semibold text-slate-500">Cargando módulo...</span>
                  </div>
                }>
                  <Routes>
                    <Route path="/" element={<Navigate to="/pos" />} />
                    <Route path="/pos" element={<PhoneOr mobile={<MobileSellScreen />}><POSScreen /></PhoneOr>} />
                    <Route path="/dashboard" element={<DashboardScreen />} />
                    <Route path="/products" element={<PhoneOr mobile={<MobileProductsScreen />}><ProductsScreen /></PhoneOr>} />
                    <Route path="/clients" element={<PhoneOr mobile={<MobileClientsScreen />}><CuentasCorrientesScreen /></PhoneOr>} />
                    <Route path="/cash" element={<CashRegisterScreen />} />
                    <Route path="/preventa" element={<PreventaScreen />} />
                    <Route path="/reparto" element={<RepartoScreen />} />
                    <Route path="/informes" element={<DistribReportsScreen />} />
                    <Route path="/encargos" element={<WorkOrdersScreen />} />
                    <Route path="/salon" element={<SalonScreen />} />
                    <Route path="/salon/config" element={<AdminRoute><GastroSettings /></AdminRoute>} />
                    <Route path="/salon/informe" element={<AdminRoute><GastroReport /></AdminRoute>} />
                    <Route path="/salon/pase" element={<PassScreen />} />
                    <Route path="/salon/cierre" element={<ShiftScreen />} />
                    <Route path="/cocina" element={<KitchenScreen />} />
                    <Route path="/quotes" element={<QuotesScreen />} />
                    <Route path="/hoy" element={<HoyScreen />} />
                    <Route path="/empezar" element={<StartChooser />} />
                    <Route path="/historial" element={<OwnerMobileOr mobile={<MobileMovementsScreen />}><HistorialScreen /></OwnerMobileOr>} />
                    <Route path="/gastos" element={<OwnerMobileOr mobile={<MobileExpensesScreen />}><GastosScreen /></OwnerMobileOr>} />
                    <Route path="/reports" element={<OwnerMobileOr mobile={<MobileReportsScreen />}><ReportsScreen /></OwnerMobileOr>} />
                    <Route path="/employee-consumption" element={<EmployeeConsumptionScreen />} />
                    <Route path="/sucursales" element={<OwnerOnlyRoute><BranchesScreen /></OwnerOnlyRoute>} />
                    <Route path="/anulaciones" element={<OwnerOnlyRoute><VoidControlScreen /></OwnerOnlyRoute>} />
                    {/* Ventra Conecta: mensajes de Instagram y Facebook con IA (todos los del equipo; Ajustes solo el dueño) */}
                    <Route path="/mensajes/*" element={<ConectaScreen />} />
                    
                    <Route path="/inventory" element={<ProductsScreen />} />
                    <Route path="/promos" element={<OwnerMobileOr mobile={<MobilePromosScreen />}><PromosScreen /></OwnerMobileOr>} />
                    <Route path="/purchases" element={<OwnerMobileOr mobile={<MobilePurchasesScreen />}><PurchasesScreen /></OwnerMobileOr>} />
                    <Route path="/desposte" element={<AdminRoute><DesposteScreen /></AdminRoute>} />
                    <Route path="/stock-control" element={<OwnerMobileOr mobile={<MobileProductsScreen initialFilter="LOW" title="Control de stock" back />}><StockControlScreen /></OwnerMobileOr>} />
                    <Route path="/marketing" element={<MarketingScreen />} />
                    
                    {/* New Routes from Images */}
                    <Route path="/cash-control" element={<OwnerMobileOr mobile={<MobileCashScreen />}><CashControlScreen /></OwnerMobileOr>} />
                    <Route path="/treasury" element={<OwnerMobileOr mobile={<MobileTreasuryScreen />}><TreasuryScreen /></OwnerMobileOr>} />
                    <Route path="/online-store" element={<OwnerMobileOr mobile={<MobileStoreScreen />}><OnlineStoreScreen /></OwnerMobileOr>} />
                    <Route path="/tienda" element={<AdminRoute><StoreHomeScreen /></AdminRoute>} />
                    <Route path="/pedidos" element={<AdminRoute><OnlineOrdersScreen /></AdminRoute>} />
                    <Route path="/agenda/:seccion?" element={<AdminRoute><AgendaScreen /></AdminRoute>} />
                    <Route path="/agenda/clientes" element={<AdminRoute><AgendaClientsScreen /></AdminRoute>} />
                    <Route path="/agenda/regalos" element={<AdminRoute><VouchersScreen /></AdminRoute>} />
                    <Route path="/agenda/cobros" element={<AdminRoute><AgendaPaymentsScreen /></AdminRoute>} />
                    <Route path="/agenda/movimientos" element={<AdminRoute><AgendaMovesScreen /></AdminRoute>} />
                    <Route path="/agenda/numeros" element={<AdminRoute><AgendaNumbersScreen /></AdminRoute>} />
                    <Route path="/agenda/liquidacion" element={<AdminRoute><AgendaPayoutsScreen /></AdminRoute>} />
                    <Route path="/pacientes" element={<AdminRoute><PatientsScreen /></AdminRoute>} />
                    <Route path="/pacientes/obras-sociales" element={<AdminRoute><ObrasSocialesScreen /></AdminRoute>} />
                    <Route path="/pacientes/:id" element={<AdminRoute><PatientScreen /></AdminRoute>} />
                    <Route path="/online-store/metrics" element={<OnlineStoreMetricsScreen />} />
                    <Route path="/go" element={<AdminRoute><GoScreen /></AdminRoute>} />
                    <Route path="/earnings-division" element={<OwnerOnlyRoute><EarningsDivisionScreen /></OwnerOnlyRoute>} />
                    <Route path="/stock-audit" element={<StockAuditScreen />} />
                    <Route path="/suppliers" element={<OwnerMobileOr mobile={<MobileSuppliersScreen />}><SuppliersScreen /></OwnerMobileOr>} />
                    <Route path="/fiscal" element={COMING_SOON.arcaInvoicing
                      ? <ComingSoonScreen title="Facturación electrónica" description="Muy pronto vas a poder emitir facturas A, B y C de ARCA desde la caja, con el QR y el CAE en el ticket." icon={Calculator} />
                      : <OwnerMobileOr mobile={<MobileFiscalScreen />}><FiscalScreen /></OwnerMobileOr>} />
                    <Route path="/notificaciones" element={<AdminRoute><MobileNotificationsScreen /></AdminRoute>} />
                    <Route path="/settings" element={<AdminRoute><OwnerMobileOr mobile={<MobileSettingsScreen />}><SettingsScreen /></OwnerMobileOr></AdminRoute>} />
                    <Route path="/settings/:tab" element={<AdminRoute><OwnerMobileOr mobile={<MobileSettingsSection />}><Navigate to="/settings" replace /></OwnerMobileOr></AdminRoute>} />
                    <Route path="/remote-access" element={<RemoteAccessScreen />} />

                    {/* App móvil del dueño (MainLayout decide cuándo se muestran) */}
                    <Route path="/inicio" element={<AdminRoute><DistribuidoraOr hoy={<HoyScreen />}><MobileHomeScreen /></DistribuidoraOr></AdminRoute>} />
                    <Route path="/mas" element={<StaffOr staff={<StaffMoreScreen />}><MobileMoreScreen /></StaffOr>} />

                    {/* Fallback for other routes */}
                    <Route path="*" element={<div className="h-full flex flex-col items-center justify-center text-slate-300 gap-4">
                      <div className="w-12 h-12 rounded-xl bg-slate-50 flex items-center justify-center">
                        <Settings className="w-6 h-6 animate-spin-slow" />
                      </div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.3em]">Pantalla en desarrollo</p>
                    </div>} />
                  </Routes>
                </Suspense>
                </ScreenGuard>
              </MainLayout>
              </ProAgendaOr>
            </PrivateRoute>
        }
      />
    </Routes>
    <Updater />
    <AdminBroadcast />
    <WhatsNew />
    <InitialCatalogOffer />
    <YearReview />
    <YearReviewInvite />
    <InviteStore />
    <SuggestIdea />
    <Achievements />
    <SyncDownloadBanner />
    <GlobalLoadingBar />

    {/* Floating global import progress overlay (minimized on the left) */}
    {globalImportStatus && globalImportStatus.show && !globalImportStatus.isComplete && !globalImportStatus.error && globalImportStatus.isMinimized && (
      <motion.div 
        initial={{ opacity: 0, y: 50, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 50, scale: 0.95 }}
        className="fixed bottom-6 left-6 z-[99999] bg-white dark:bg-slate-900 border border-slate-350 dark:border-slate-800 rounded-2xl p-4 shadow-2xl flex items-center gap-4 max-w-sm font-sans"
      >
        <div className="relative flex items-center justify-center shrink-0">
          <svg className="w-10 h-10 transform -rotate-90">
            <circle cx="20" cy="20" r="16" stroke="currentColor" strokeWidth="3" className="text-slate-100 dark:text-slate-800" fill="transparent" />
            <circle cx="20" cy="20" r="16" stroke="currentColor" strokeWidth="3" className="text-rose-500" fill="transparent" strokeDasharray="100.5" strokeDashoffset={100.5 - (100.5 * globalImportStatus.progress) / 100} />
          </svg>
          <span className="absolute text-[10px] font-bold text-slate-800 dark:text-slate-200">{globalImportStatus.progress}%</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wide truncate">Importando productos...</p>
          <p className="text-[9px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{globalImportStatus.status || `${globalImportStatus.current} de ${globalImportStatus.total} procesados`}</p>
        </div>
        <button 
          onClick={() => {
            (window as any).globalImportStatus = { ...(window as any).globalImportStatus, isMinimized: false };
            window.dispatchEvent(new CustomEvent('import-progress-update'));
            if (window.location.pathname !== '/products') {
              window.location.href = '/products';
            }
          }}
          className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[9px] font-extrabold uppercase tracking-wide active:scale-95 transition-all cursor-pointer"
        >
          Ver
        </button>
      </motion.div>
    )}

    {/* Global Full-Screen Import Progress Modal */}
    <AnimatePresence>
      {globalImportStatus && globalImportStatus.show && !globalImportStatus.isMinimized && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[99999] flex items-center justify-center p-6 bg-black/40 backdrop-blur-sm font-sans"
        >
          <motion.div 
            initial={{ scale: 0.95, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 20 }}
            className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl shadow-xl overflow-hidden border border-slate-300 dark:border-slate-800"
          >
            <div className="relative h-1.5 bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <motion.div 
                className={`h-full ${globalImportStatus.error ? 'bg-red-500' : 'bg-rose-500'}`}
                initial={{ width: 0 }}
                animate={{ width: `${globalImportStatus.progress}%` }}
              />
            </div>

            <div className="p-8 space-y-8">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100">
                    {globalImportStatus.isComplete ? '¡Misión Cumplida!' : globalImportStatus.error ? 'Ocurrió un problema' : 'Sincronizando Inventario'}
                  </h3>
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    {globalImportStatus.current} de {globalImportStatus.total} productos procesados
                  </p>
                </div>
                
                <div className="relative w-16 h-16 shrink-0">
                  <svg className="w-full h-full -rotate-90">
                    <circle cx="32" cy="32" r="28" stroke="currentColor" strokeWidth="6" className="text-slate-100 dark:text-slate-800" fill="transparent" />
                    <motion.circle
                      cx="32" cy="32" r="28" stroke="currentColor" strokeWidth="6" strokeDasharray="175.9"
                      initial={{ strokeDashoffset: 175.9 }}
                      animate={{ strokeDashoffset: 175.9 - (175.9 * globalImportStatus.progress) / 100 }}
                      fill="transparent"
                      className={`${globalImportStatus.error ? 'text-red-500' : 'text-rose-500'}`}
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{globalImportStatus.progress}%</span>
                  </div>
                </div>
              </div>

              {!globalImportStatus.isComplete && !globalImportStatus.error && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                    <p className="text-xs font-semibold text-rose-600 truncate">
                      {globalImportStatus.status}
                    </p>
                  </div>
                  
                  <div className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl p-4 space-y-2">
                    <p className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider border-b border-slate-300 dark:border-slate-800 pb-2">Últimos artículos:</p>
                    <div className="space-y-1.5">
                      {globalImportStatus.recentItems?.map((item: any, idx: number) => (
                        <motion.div 
                          key={`${item}-${idx}`}
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1 - (idx * 0.2), x: 0 }}
                          className="flex items-center gap-2"
                        >
                          <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                          <span className="text-xs text-slate-600 dark:text-slate-400 truncate">{item}</span>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {globalImportStatus.isComplete && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 p-5 rounded-xl text-center">
                    <p className="text-2xl font-bold text-emerald-600">{globalImportStatus.details?.imported}</p>
                    <p className="text-xs font-medium text-emerald-500 mt-1">Nuevos</p>
                  </div>
                  <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 p-5 rounded-xl text-center">
                    <p className="text-2xl font-bold text-rose-600">{globalImportStatus.details?.updated}</p>
                    <p className="text-xs font-medium text-rose-500 mt-1">Actualizados</p>
                  </div>
                </div>
              )}

              {globalImportStatus.error && (
                <div className="bg-red-50 dark:bg-red-950/20 p-5 rounded-xl border border-red-200 dark:border-red-900 space-y-3">
                  <div className="flex items-center gap-3">
                    <XCircle className="w-6 h-6 text-red-500" />
                    <p className="text-sm font-bold text-red-600">Error en la importación</p>
                  </div>
                  <p className="text-xs text-red-500 dark:text-red-400">
                    {globalImportStatus.error}
                  </p>
                </div>
              )}

              {(!globalImportStatus.isComplete && !globalImportStatus.error) ? (
                <div className="flex gap-3 w-full">
                  <button 
                    onClick={() => {
                      const updated = { ...((window as any).globalImportStatus || {}), isMinimized: true };
                      (window as any).globalImportStatus = updated;
                      setGlobalImportStatus(updated);
                      window.dispatchEvent(new CustomEvent('import-progress-update'));
                    }}
                    className="flex-1 py-3 bg-slate-150 hover:bg-slate-200 text-slate-700 dark:text-slate-250 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg text-xs font-semibold transition-all cursor-pointer border border-slate-300 dark:border-slate-700 active:scale-[0.98]"
                  >
                    Minimizar a Segundo Plano
                  </button>
                  <button 
                    disabled={true}
                    className="flex-1 py-3 rounded-lg text-xs font-semibold bg-rose-100 text-rose-500 dark:bg-rose-950/20 dark:text-rose-400 cursor-not-allowed"
                  >
                    Procesando...
                  </button>
                </div>
              ) : (
                <button 
                  onClick={() => {
                    const updated = { ...((window as any).globalImportStatus || {}), show: false };
                    (window as any).globalImportStatus = updated;
                    setGlobalImportStatus(updated);
                    window.dispatchEvent(new CustomEvent('import-progress-update'));
                  }}
                  className="w-full py-3 rounded-lg text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer active:scale-[0.98] transition-all"
                >
                  {globalImportStatus.isComplete ? 'Finalizar' : 'Cerrar y Reintentar'}
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </MotionConfig>
  );
}

// Missing icon helper for fallback
function Settings(props: any) {
  return <svg {...props} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.1a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
}
