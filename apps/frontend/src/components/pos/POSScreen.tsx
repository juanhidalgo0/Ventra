import { clientPctFor, withClientPct } from '../../services/clientDiscounts';
import { reportHeldTickets, localHeldBlock } from '../../services/heldTickets';
import { useState, useEffect, useLayoutEffect, useRef, useTransition, useMemo } from 'react';
import { startProductDrag } from './dragToCart';
import { isSupply } from '../gastro/names';
import { HeaderIcon, IconCaja, IconCuentas, IconHistorial, IconGastos, IconProveedores, IconLista, IconPedidos, IconPresupuesto, IconAcopio } from './HeaderIcons';
import { bumpNumber, startCartRowDrag, cashInFx, markLearned, initLearned } from './cartFx';
import OnlineOrdersScreen from '../orders/OnlineOrdersScreen';
import GoOrdersModal from '../go/GoOrdersModal';
import { useGoOpenOrders } from '../go/goOrders';
import { GoMark } from '../go/GoOrderAlert';
import { useOnlineOrders, useOrdersVisible, isNewOrder } from '../../services/onlineStoreOrders';
import { useAutoTour } from '../common/tour/GuidedTour';
import { useWorkRole } from '../../services/workRole';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { diningInCart, usePOSStore, packOf, packForClient, tradeUnitOf, lineDiscountAmount, type CartItem , WALK_IN_TRADE } from '../../stores/posStore';
import { isPosDiscountsOn } from '../../utils/posDiscounts';
import { useAuthStore } from '../../stores/authStore';
import { flushSync } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import api, { resolveServerUrl } from '../../services/api';
import { catalogSync, noteFullCatalog } from '../../utils/catalogSeq';
import { getClientId } from '../../utils/clientId';
import { holdLogout } from '../../utils/logoutHold';
import { arqueoWantsZ, clearArqueoDraft, saveArqueoDraft } from '../../utils/arqueoDraft';
import { useConfirm } from '../common/ConfirmDialog';
import CategoryPickerModal from './CategoryPickerModal';
import UpdateBadge from '../updater/UpdateBadge';
import NotificationBell from '../notifications/NotificationBell';
import toast from 'react-hot-toast';
import { Search, X, Minus, Plus, ShoppingCart, CreditCard, Banknote, Smartphone, Shuffle, Check, CheckCircle2, Package, RefreshCw, CornerDownLeft, CornerUpLeft, Repeat, Receipt, Truck, Monitor, History, LayoutDashboard, Tag, LogOut, Wallet, Lock, Unlock, Settings, Key, DollarSign, Server, User, Eye, EyeOff, Moon, Sun, Grid, List, Menu, Sparkles, Star, Calculator, Trash2, PauseCircle, AlertTriangle, Clock, Printer, FileText, Maximize2, LayoutGrid, Zap , Vault, HandCoins, ReceiptText, TrendingDown, ClipboardList, Boxes, MapPin, MoreHorizontal } from 'lucide-react';
import BarMenu from './BarMenu';
import { GoDeliveryLogo } from '../auth/ConnectionScreen';
import QRCode from 'qrcode';
import { wsService } from '../../services/websocket';
import GastosModal from './GastosModal';
import ProveedoresModal from './ProveedoresModal';
import PaymentModal from './PaymentModal';
import TicketReceipt from './TicketReceipt';
import { qrImagen } from './InvoiceModal';
import CierreCajaModal from './CierreCajaModal';
import QuickSaleIcon from './QuickSaleIcon';
import { resetClientAfterSale } from '../../utils/keepClient';
import { MangoLogo } from '../common/MangoLogo';
import CuentaNavidad from '../common/CuentaNavidad';
import QuickSaleModal, { buildQuickSaleProduct, QUICK_SALE_PRODUCT_ID } from './QuickSaleModal';
import UnknownCodeModal from './UnknownCodeModal';
import { judgeScan } from '../../utils/scanCheck';
import { parseScaleLabel, buildPluIndex, scaleLine } from '../../utils/scaleLabel';
import { VentriEnReposo, VentriFestejos, ventriVentaHecha, ventriCajaAbierta } from './VentriCaja';
import ScrollRow from '../common/ScrollRow';
import { shortcutsLocked } from '../../utils/shortcutLock';
import { useFeature, hasFeature } from '../../stores/businessStore';
import { collapseVariantGroups, variantsOfGroup, parseVariantAttrs, variantLabel } from '../../utils/variants';
import VariantPickerModal from './VariantPickerModal';
import HistorialModal from './HistorialModal';
import CierreDiaModal from '../cash-register/CierreDiaModal';
import CajaInfoModal from './CajaInfoModal';
import AbrirCajaModal from './AbrirCajaModal';
import CobroCtaCteModal from './CobroCtaCteModal';
import CalculatorModal from './CalculatorModal';
import CreateQuoteModal from './CreateQuoteModal';
import ClientOrdersModal from './ClientOrdersModal';
import HelpMenu from '../common/tour/HelpMenu';
import QuotesListModal from './QuotesListModal';
import AcopioModal from './AcopioModal';
import SubstitutesModal from './SubstitutesModal';
import { toggleFullscreen } from '../../utils/fullscreen';
import { usePosPractice, inPractice, practiceTicket, PRACTICE_SESSION_ID } from './posPractice';
import { setTrailContext, markTotalShown, trailRemoveLine, trailSetQuantity, trailClearCart, trailDeleteHeldCart } from '../../services/posTrail';
import { registerTourActions, useTourStore, tourAction } from '../common/tour/tourStore';
import { useBusinessStore } from '../../stores/businessStore';
import { OrderTypeBar, foodEmoji, ItemComanda } from './gastro';
import { canPrintSilently, printSilently, printFailMessage } from '../../utils/ticketPrinter';
import { isPrinting, onAfterPrint } from '../../utils/printing';
import { ticketPrintCss } from '../../utils/ticketLook';
import { useMarcaCaja } from '../../utils/marcaCaja';
import { moneyParts } from '../../utils/money';

interface Product { 
  id: string; 
  name: string; 
  barcode?: string; 
  salePrice: number; 
  stock: number; 
  category?: { id: string; name: string; color: string }; 
  isFavorite: boolean; 
  imageUrl?: string; 
  unlimitedStock?: boolean;
  location?: string;
  wholesalePrice?: number;
  wholesaleMinQty?: number;
  unit?: string;
  pieceSize?: number;
}
interface Category { id: string; name: string; color: string; _count?: { products: number }; }

/** Buscar un código en el servidor: sin reintentos y con tope, la caja no puede quedar esperando */
const LOOKUP_OPTS = { timeout: 5000, silent: true } as any;

// Al agregar un producto no suena nada: el lector ya hace su pitido (antes se creaba un
// AudioContext nuevo en cada escaneo y no se cerraba nunca).

// Alarma de código no encontrado. Un solo AudioContext para toda la caja.
let errorAudio: AudioContext | null = null;
const playErrorBeep = () => {
  try {
    const ctx = errorAudio || (errorAudio = new (window.AudioContext || (window as any).webkitAudioContext)());
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(180, ctx.currentTime);
    osc1.frequency.linearRampToValueAtTime(110, ctx.currentTime + 0.25);

    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(220, ctx.currentTime);
    osc2.frequency.linearRampToValueAtTime(140, ctx.currentTime + 0.25);

    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.01, ctx.currentTime + 0.25);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start();
    osc2.start();
    osc1.stop(ctx.currentTime + 0.25);
    osc2.stop(ctx.currentTime + 0.25);
  } catch {}
};

/** Texto en el que busca la caja: nombre y código, con y sin acentos */
const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
function withSearchToken(p: any) {
  const barcodeList = [p.barcode, ...(p.additionalBarcodes?.map((b: any) => b.barcode) || [])].filter(Boolean);
  const nameLower = (p.name || '').toLowerCase();
  const skuLower = (p.sku || '').toLowerCase();
  return { ...p, _searchToken: `${nameLower} ${sinAcentos(nameLower)} ${skuLower} ${sinAcentos(skuLower)} ${barcodeList.join(' ')}`.trim() };
}
/** Un solo comparador de nombres: localeCompare suelto arma uno nuevo en cada comparación (lento con miles) */
const NAME_ORDER = new Intl.Collator('es');
/** Más vendidos primero; entre los que nunca se vendieron, por nombre */
function sortCatalog(list: any[]) {
  return list.sort((a: any, b: any) => {
    const aSales = a.salesCount ?? a._count?.saleItems ?? 0;
    const bSales = b.salesCount ?? b._count?.saleItems ?? 0;
    if (bSales !== aSales) return bSales - aSales;
    return NAME_ORDER.compare(a.name || '', b.name || '');
  });
}

export default function POSScreen() {
  const ordersVisible = useOrdersVisible();
  const [showOnlineOrders, setShowOnlineOrders] = useState(false);
  const newOnlineOrders = useOnlineOrders((st) => st.orders.filter(isNewOrder).length);
  // GO Delivery: el botón aparece solo mientras hay pedidos de GO en curso sin cobrar
  const { orders: goOrders } = useGoOpenOrders();
  const [showGoOrders, setShowGoOrders] = useState(false);
  const { cart, addToCart, removeFromCart, updateQuantity, clearCart, getTotal, getDiscounts, getFinalTotal, getItemCount, setPromotions, promotions, getAppliedPromotions, addPromoToCart, applySuggestedPromo, getCartItemsWithDiscounts, heldCarts, holdCart, resumeCart, deleteHeldCart, lastSale, setLastSale, activeQuote, setActiveQuote, activeOrder, activeGoOrder } = usePOSStore();
  const { discountsMap } = getCartItemsWithDiscounts();
  const { user, logout, login } = useAuthStore();
  const isAdmin = user?.role === 'ADMIN';

  // Código que no está en el inventario: se resuelve sin salir de la venta. Cualquiera lo carga ahí
  // mismo (nombre y foto según el código); si lo carga un empleado, el dueño recibe el aviso para
  // revisarlo (ver ProductReviews). También se puede vender con el precio a mano sin cargarlo.
  const canCreateProducts = true;
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const notifyUnknownCode = (code: string) => setUnknownCode(code);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const cachedProducts = usePOSStore(state => state.products);
  const setCachedProducts = usePOSStore(state => state.setProducts);
  const cachedCategories = usePOSStore(state => state.categories);
  const setCachedCategories = usePOSStore(state => state.setCategories);
  const cachedPromotions = usePOSStore(state => state.promotions);
  const setCachedPromotions = usePOSStore(state => state.setPromotions);

  // O(1) Instant Barcode and SKU Hash Map Lookup for Scanner & Quick-add
  const barcodeMap = useMemo(() => {
    const map = new Map<string, any>();
    for (const p of cachedProducts) {
      if (p.barcode) map.set(p.barcode.toUpperCase(), p);
      if (p.sku) map.set(p.sku.toUpperCase(), p);
      if (p.additionalBarcodes && Array.isArray(p.additionalBarcodes)) {
        for (const b of p.additionalBarcodes) {
          if (b?.barcode) map.set(b.barcode.toUpperCase(), p);
        }
      }
    }
    return map;
  }, [cachedProducts]);

  // Código que no está en el catálogo en memoria. Antes la caja esperaba al servidor (hasta 5 s)
  // antes de mostrar nada. Ahora:
  // - si es una lectura mala (dígito verificador que no da, o un código conocido cortado), avisa
  //   "pasalo de nuevo" sin abrir el alta (ver utils/scanCheck);
  // - si no, abre el alta al instante.
  // En los dos casos se le pregunta igual al servidor, por si el catálogo en memoria quedó atrasado
  // (un producto recién cargado en otra caja): si aparece, entra al ticket y se cierra el aviso.
  // Sin catálogo en memoria (todavía cargando) se espera al servidor como antes.
  const unknownCodeRef = useRef<string | null>(null);
  unknownCodeRef.current = unknownCode;
  const lookupMissing = async (code: string, onFound: (product: any) => void) => {
    const server = api.get(`/products/barcode/${encodeURIComponent(code)}`, LOOKUP_OPTS).then((r) => r.data || null).catch(() => null);
    if (!usePOSStore.getState().products.length) {
      const p = await server;
      if (p) onFound(p);
      else { playErrorBeep(); setUnknownCode(code); }
      return;
    }
    const verdict = judgeScan(code, barcodeMap.keys());
    playErrorBeep();
    if (!verdict.ok) {
      const parecido = verdict.similar ? barcodeMap.get(verdict.similar) : null;
      const id = 'scan-misread';
      toast.error((t) => (
        <span className="text-[14px] leading-snug">
          <b>No se leyó bien el código.</b> Pasalo de nuevo.
          <span className="flex flex-wrap gap-2 mt-2">
            {parecido && (
              <button type="button" className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold text-[13px]"
                onClick={() => { toast.dismiss(t.id); onFound(parecido); }}>
                ¿Era {String(parecido.name).slice(0, 28)}? Agregarlo
              </button>
            )}
            <button type="button" className="px-2.5 py-1 rounded-lg border border-slate-300 font-semibold text-[13px]"
              onClick={() => { toast.dismiss(t.id); setUnknownCode(code); }}>
              Es un código nuevo
            </button>
          </span>
        </span>
      ), { id, duration: 7000 });
      server.then((p) => { if (p) { toast.dismiss(id); onFound(p); } });
      return;
    }
    setUnknownCode(code);
    server.then((p) => {
      if (p && unknownCodeRef.current === code) { setUnknownCode(null); onFound(p); }
    });
  };

  const [rawDisplayedProducts, setDisplayedProducts] = useState<Product[]>([]);
  const [variantGroupToPick, setVariantGroupToPick] = useState<any | null>(null);
  // Cambio de talle: se devuelve una variante y se lleva otra del mismo modelo en el mismo ticket
  const [exchangeSource, setExchangeSource] = useState<any | null>(null);
  const [isPending, startTransition] = useTransition();
  const [perfMode] = useState(() => localStorage.getItem('performance_mode') === 'true');
  // Estilos de la caja que cuelgan de html[data-caja] (index.css)
  useMarcaCaja();
  
  const [showAdminPrompt, setShowAdminPrompt] = useState(false);
  const [generateZAfterArqueo, setGenerateZAfterArqueo] = useState(false);
  const [zReportData, setZReportData] = useState<any>(null);
  const [adminUsername, setAdminUsername] = useState('ADMIN');
  const [adminPassword, setAdminPassword] = useState('');
  const [showHeldCartsModal, setShowHeldCartsModal] = useState(false);
  const [heldCartIndex, setHeldCartIndex] = useState(0);
  const [showHoldCartInputModal, setShowHoldCartInputModal] = useState(false);
  const [holdCartClientName, setHoldCartClientName] = useState('');
  const [comboVariantModalPromo, setComboVariantModalPromo] = useState<any | null>(null);
  const [selectedComboVariants, setSelectedComboVariants] = useState<{ [groupId: string]: string }>({});

  const [activeMobileTab, setActiveMobileTab] = useState<'products' | 'cart'>('products');
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);

  // Real-time clock for POS header (HH:MM without seconds)
  const [currentTime, setCurrentTime] = useState<string>(() => 
    new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
  );

  useEffect(() => {
    const updateTime = () => {
      setCurrentTime(new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }));
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('theme') as 'light' | 'dark') || 'light';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  const categories = cachedCategories;
  // Con muchos rubros la tira horizontal no sirve: quedan a mano los más vendidos y el resto en un panel con buscador
  const [topCategoryIds, setTopCategoryIds] = useState<string[]>([]);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  useEffect(() => {
    api.get('/categories/top', { params: { days: 30, limit: 10 } })
      .then(({ data }) => setTopCategoryIds(data.map((t: any) => t.categoryId)))
      .catch(() => {});
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 150);
    return () => clearTimeout(handler);
  }, [searchQuery]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [showPromosOnly, setShowPromosOnly] = useState(false);
  // Sin promociones activas el botón "Promos" no tiene sentido y ocupa lugar
  const hasActivePromos = useMemo(() => (cachedPromotions || []).some((p: any) => p.isActive), [cachedPromotions]);
  useEffect(() => { if (!hasActivePromos && showPromosOnly) setShowPromosOnly(false); }, [hasActivePromos, showPromosOnly]);
  const gastro = useBusinessStore((s) => s.profiles.includes('GASTRONOMIA'));
  const usableCategories = useMemo(
    () => categories.filter((cat: any) => !(gastro && isSupply(cat.name)) && cat.name.toLowerCase() !== 'varios' && ((cat._count?.products ?? 0) > 0 || cachedProducts.some(p => p.categoryId === cat.id))),
    [categories, cachedProducts, gastro],
  );
  const visibleCategories = useMemo(() => {
    if (usableCategories.length <= 14) return usableCategories;
    const byId = new Map(usableCategories.map((c: any) => [c.id, c]));
    const chosen = topCategoryIds.map(id => byId.get(id)).filter(Boolean).slice(0, 8);
    // Si no hay ventas todavía, se muestran los rubros con más productos
    if (chosen.length === 0) {
      chosen.push(...[...usableCategories].sort((a: any, b: any) => (b._count?.products ?? 0) - (a._count?.products ?? 0)).slice(0, 8));
    }
    const selected = selectedCategory ? byId.get(selectedCategory) : null;
    if (selected && !chosen.some((c: any) => c.id === selected.id)) chosen.unshift(selected);
    return chosen;
  }, [usableCategories, topCategoryIds, selectedCategory]);
  const [currentSession, setCurrentSession] = useState<any>(null);
  // Hasta que el servidor contesta no se sabe si la caja está abierta: se muestra "Cargando", no "Abrir caja"
  const [sessionChecked, setSessionChecked] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSessionChecked(true), 10000); return () => clearTimeout(t); }, []);
  const [pendingArqueos, setPendingArqueos] = useState<any[]>([]);
  const [sessionToArqueo, setSessionToArqueo] = useState<any | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  // Abrir el cobro = ya se le estaba cobrando al cliente (lo usa el control de anulaciones)
  useEffect(() => { if (showPayment) markTotalShown(); }, [showPayment]);
  const [showGastos, setShowGastos] = useState(false);
  const [showProveedores, setShowProveedores] = useState(false);
  const [showCierre, setShowCierre] = useState(false);
  const [showQuickSale, setShowQuickSale] = useState(false);
  const [showHistorial, setShowHistorial] = useState(false);
  const [showCajaInfo, setShowCajaInfo] = useState(false);
  const [showAbrirCaja, setShowAbrirCaja] = useState(false);
  const [showCobroCtaCte, setShowCobroCtaCte] = useState(false);
  const [showCreateQuote, setShowCreateQuote] = useState(false);
  const [showQuotesList, setShowQuotesList] = useState(false);
  const [showAcopios, setShowAcopios] = useState(false);
  const [substituteProduct, setSubstituteProduct] = useState<any | null>(null);
  const canQuote = useFeature('quotes');
  const usesClientOrders = useFeature('clientorders');
  const [showClientOrders, setShowClientOrders] = useState(false);
  const canAcopio = useFeature('acopio');
  const canTradePrice = useFeature('tradePricing');
  const canSubstitute = useFeature('substitutes');
  const isHardwareStore = useFeature('fractional');
  const useVariants = useFeature('variants');
  // Distribuidora: tocar la tarjeta o escanear suma la UNIDAD (el precio que muestra la tarjeta y lo
  // que trae el código de barras); el bulto tiene su botón en la tarjeta y el renglón se puede pasar
  // de uno a otro. Antes todo entraba por bulto aunque la tarjeta dijera el precio de la unidad.
  const sellsByPack = useFeature('bulk');
  // Distribuidora: la venta va a nombre del cliente (sale en la nota de venta y el remito)
  const usesDelivery = useFeature('delivery');
    const usesPreorders = useFeature('preorders');
  const workRole = useWorkRole();
  const usesTables = useFeature('tables');
  // Restaurantes: el mostrador lleva el estilo del Salón (barra verde y piso de madera, ver index.css). El ticket y el cobro no cambian.
  useEffect(() => {
    if (!usesTables) return;
    document.documentElement.classList.add('pos-resto');
    return () => document.documentElement.classList.remove('pos-resto');
  }, [usesTables]);
  const activeDining = usePOSStore(diningInCart);
  // Viene del Salón a cobrar una mesa: se abre el cobro apenas la caja está abierta
  useEffect(() => {
    if (!activeDining?.openPay || !currentSession || currentSession.id === PRACTICE_SESSION_ID) return;
    usePOSStore.setState({ activeDining: { ...activeDining, openPay: false } });
    setShowPayment(true);
  }, [activeDining, currentSession]);
  /**
   * Abre el cobro. Sin cliente elegido, la venta va a Consumidor final (la de mostrador de siempre);
   * en la distribuidora el cliente se puede elegir o cambiar ahí mismo, en el cobro.
   */
  const openPayment = () => setShowPayment(true);
  // Carnicería y fiambrería: etiquetas de la balanza con el código del producto (PLU) adentro
  const scaleLabelsOn = useFeature('scaleLabels');
  const pluIndex = useMemo(() => (scaleLabelsOn ? buildPluIndex(cachedProducts) : null), [scaleLabelsOn, cachedProducts]);
  const addItem = (product: any, qty = 1) => addToCart(product, undefined, qty);
  /** Botón "Bulto" de la tarjeta (distribuidora) */
  const addPack = (product: any) => {
    if (isCartBusy) return;
    const pack = product?.allowCustomPrice ? null : packOf(product, hasFeature('bulk'));
    if (pack) usePOSStore.getState().addPackToCart(product, pack, 1);
    else addToCart(product, undefined, 1);
    focusSearch();
  };
  // Gastronomía: carta con pestañas grandes, tarjetas sin código ni stock y tipo de pedido (ver gastro.tsx)
  const catCls = gastro
    ? 'px-4 py-2.5 rounded-2xl text-sm whitespace-nowrap transition-all active:scale-95 flex items-center gap-2 shrink-0 cursor-pointer '
    : 'px-3.5 py-1.5 rounded-xl text-xs whitespace-nowrap transition-all active:scale-95 flex items-center gap-1.5 shrink-0 cursor-pointer ';
  const catOn = gastro ? 'bg-amber-500 text-white font-bold shadow-sm border border-amber-500' : 'bg-teal-700 text-white dark:bg-teal-600 dark:text-white font-bold shadow-xs border border-teal-700 dark:border-teal-600 ring-1 ring-teal-700/15';
  const catOff = gastro ? 'bg-white dark:bg-slate-850 hover:bg-amber-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold border border-slate-200 dark:border-slate-750 shadow-2xs' : 'bg-white dark:bg-slate-850 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-250 font-medium border border-slate-250 dark:border-slate-750 shadow-2xs';

  // Indumentaria: un modelo con talles aparece una sola vez, con el stock de todas sus variantes sumado
  const displayedProducts = useMemo(
    () => {
      // Gastronomía: los insumos no se venden, no van en la carta
      const list = gastro ? rawDisplayedProducts.filter((p: any) => !isSupply(p.category?.name)) : rawDisplayedProducts;
      return useVariants ? collapseVariantGroups(list, cachedProducts) : list;
    },
    [useVariants, rawDisplayedProducts, cachedProducts, gastro],
  );
  const [posClients, setPosClients] = useState<any[]>([]);
  const [showClientSelector, setShowClientSelector] = useState(false);
  const [clientSearchQuery, setClientSearchQuery] = useState('');
  const selectedClient = usePOSStore(state => state.selectedClient);
  /**
   * Precio que muestran las tarjetas: el del cliente elegido. Con lista Mayorista (cliente o
   * "Consumidor final" a precio mayorista) es el mismo que va a cobrar el ticket, no el minorista.
   */
  const cardPrice = (product: any): number => withClientPct((tradeUnitOf(product, selectedClient) ?? Number(product.salePrice)) || 0, clientPctFor(product, selectedClient));
  const cardTitle = (product: any): string | undefined => {
    const pct = clientPctFor(product, selectedClient);
    if (pct) return `Con el ${pct}% de descuento de ${selectedClient?.name || 'este cliente'} (sin descuento ${formatPrice(tradeUnitOf(product, selectedClient) ?? product.salePrice)})`;
    const t = tradeUnitOf(product, selectedClient);
    return t != null && t !== Number(product.salePrice) ? `Precio mayorista (minorista ${formatPrice(product.salePrice)})` : undefined;
  };
  const setSelectedClient = usePOSStore(state => state.setSelectedClient);
  const [terminalName, setTerminalName] = useState('Terminal 1');
  const terminalNameRef = useRef('Terminal 1');
  const [productViewMode, setProductViewMode] = useState<'grid' | 'list'>(() => {
    return (localStorage.getItem('pos_product_view_mode') as 'grid' | 'list') || 'grid';
  });
  const [selectedProductIndex, setSelectedProductIndex] = useState<number>(-1);
  // Lo que había en el buscador cuando se eligió un producto con las flechas. Si después se
  // escribe o se escanea algo, el Enter busca ese código y no agrega el producto elegido.
  const selectionQueryRef = useRef<string | null>(null);
  const [isCartBusy, setIsCartBusy] = useState(false);
  const [showQuickBar, setShowQuickBar] = useState(() => {
    return localStorage.getItem('pos_show_quick_bar') !== 'false';
  });
  const [heldCartToDelete, setHeldCartToDelete] = useState<{ id: string; clientName: string } | null>(null);
  const [activePaymentSurcharge, setActivePaymentSurcharge] = useState(0);
  // Cargos por servicio puestos en el cobro (se suman al total mientras está abierto)
  const [activeServices, setActiveServices] = useState(0);

  const quickCounterProducts = useMemo(() => {
    return cachedProducts.filter((p: any) => 
      p.isFavorite || 
      p.category?.name?.toLowerCase() === 'mostrador' || 
      p.category?.name?.toLowerCase() === 'varios' ||
      p.id === 'VIRTUAL_LOAD_1' ||
      p.id === 'VIRTUAL_LOAD_2'
    ).slice(0, 10);
  }, [cachedProducts]);

  useEffect(() => {
    setSelectedProductIndex(-1);
    selectionQueryRef.current = null;
  }, [searchQuery, selectedCategory, showPromosOnly]);

  useEffect(() => {
    if (selectedProductIndex >= 0) {
      const el = document.getElementById(`product-btn-${selectedProductIndex}`);
      if (el) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }, [selectedProductIndex]);

  useEffect(() => {
    terminalNameRef.current = terminalName;
  }, [terminalName]);

  useEffect(() => {
    setTrailContext({ sessionId: currentSession?.id || null, terminal: currentSession?.terminalName || terminalName, practice: currentSession?.id === PRACTICE_SESSION_ID });
  }, [currentSession?.id, currentSession?.terminalName, terminalName]);

  // Los tickets en espera de esta caja van al servidor: con alguno no se cierra el turno ni el Z (en la práctica, no)
  useEffect(() => {
    if (currentSession?.id === PRACTICE_SESSION_ID) return;
    reportHeldTickets(currentSession?.id || null, currentSession?.terminalName || terminalName);
  }, [heldCarts, currentSession?.id, currentSession?.terminalName, terminalName]);

  useEffect(() => {
    api.get('/clients').then(res => setPosClients(res.data || [])).catch(() => {});
  }, []);
  const [isOpeningCaja, setIsOpeningCaja] = useState(false);
  const [isLoading, setIsLoading] = useState(() => {
    return usePOSStore.getState().products.length === 0;
  });
  useAutoTour('pos', !isLoading);

  // Profile Edit States
  const [showProfile, setShowProfile] = useState(false);
  const [profileOldPassword, setProfileOldPassword] = useState('');
  const [profileNewPassword, setProfileNewPassword] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [showPasswords, setShowPasswords] = useState(false);

  // Return / Devolución States
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnSearchQuery, setReturnSearchQuery] = useState('');
  const [returnQty, setReturnQty] = useState(1);
  const [returnProductSelected, setReturnProductSelected] = useState<any | null>(null);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileOldPassword || !profileNewPassword) {
      toast.error('Ambas contraseñas son obligatorias');
      return;
    }
    if (!/^\d+$/.test(profileNewPassword)) {
      toast.error('La contraseña debe ser numérica');
      return;
    }
    setIsSavingProfile(true);
    try {
      await api.post('/auth/change-password', {
        oldPassword: profileOldPassword,
        newPassword: profileNewPassword
      });
      toast.success('✅ Contraseña actualizada con éxito');
      setShowProfile(false);
      setProfileOldPassword('');
      setProfileNewPassword('');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al actualizar contraseña');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const searchRef = useRef<HTMLInputElement>(null);
  const confirmSaleRef = useRef<HTMLButtonElement>(null);
  const [reprintSale, setReprintSale] = useState<any | null>(null);
  const [reprintInvoice, setReprintInvoice] = useState<{ doc: any; qr: string | null } | null>(null);

  /**
   * La hoja oculta de la reimpresión tiene que salir de la pantalla antes de la próxima impresión:
   * si quedaba, tapaba el ticket de la venta siguiente (salía otra vez el reimpreso).
   */
  const clearReprint = () => { setReprintSale(null); setReprintInvoice(null); };
  // En el navegador se saca justo antes de la próxima impresión (cualquiera: otro ticket, un cierre)
  const reprintCleanupRef = useRef<(() => void) | null>(null);
  const dropReprintCleanup = () => {
    if (reprintCleanupRef.current) window.removeEventListener('beforeprint', reprintCleanupRef.current);
    reprintCleanupRef.current = null;
  };
  useEffect(() => dropReprintCleanup, []);
  // Al abrir el cobro de otra venta ya no hace falta
  useEffect(() => { if (showPayment) { dropReprintCleanup(); clearReprint(); } }, [showPayment]);

  const handleReprintLastTicket = async () => {
    if (!lastSale) {
      toast('No hay ninguna venta reciente para reimprimir', { icon: 'ℹ️' });
      return;
    }
    // Si la venta se facturó, se reimprime la factura (con su CAE y QR), no un ticket común
    let factura: { doc: any; qr: string | null } | null = null;
    if (lastSale.id && !lastSale.isOffline) {
      try {
        const { data } = await api.get(`/fiscal/sales/${lastSale.id}/invoice`, { timeout: 3000 });
        if (data?.invoice?.status === 'AUTHORIZED') factura = { doc: data.invoice, qr: await qrImagen(data.invoice.qrUrl) };
      } catch { /* sin facturación o sin respuesta: va el ticket común */ }
    }
    // Una reimpresión anterior todavía esperando: que no borre esta
    dropReprintCleanup();
    setReprintInvoice(factura);
    setReprintSale(lastSale);
    toast.success(`🖨️ Imprimiendo ${factura ? 'la factura' : 'el ticket'} #${lastSale.saleNumber || ''}`);
    setTimeout(async () => {
      // App de escritorio: directo a la impresora de tickets. La impresión termina cuando vuelve,
      // así que recién ahí se saca la hoja.
      if (canPrintSilently()) {
        try {
          await printSilently('ticket');
        } catch (err) {
          toast.error(printFailMessage(err), { duration: 8000 });
        } finally {
          clearReprint();
        }
        return;
      }
      // Navegador: en la PC window.print() espera al cuadro de impresión, pero en tablets y
      // celulares vuelve enseguida y la hoja se arma después; sacarla acá dejaba la reimpresión
      // en blanco. Queda hasta justo antes de la próxima impresión (o hasta el próximo cobro).
      window.print();
      setTimeout(() => {
        dropReprintCleanup();
        const cleanup = () => { dropReprintCleanup(); flushSync(clearReprint); };
        reprintCleanupRef.current = cleanup;
        window.addEventListener('beforeprint', cleanup);
      }, 0);
    }, 250);
  };

  const focusConfirmBtn = () => {
    setTimeout(() => {
      if (confirmSaleRef.current && !confirmSaleRef.current.disabled) {
        confirmSaleRef.current.focus();
      }
    }, 100);
  };

  // Handle modal query params from nav
  useEffect(() => {
    const modal = searchParams.get('modal');
    if (modal === 'gastos') { setShowGastos(true); setSearchParams({}); }
    if (modal === 'proveedores') { setShowProveedores(true); setSearchParams({}); }
  }, [searchParams]);

  useEffect(() => {
    // Smart terminal detection
    let uuid = localStorage.getItem('terminal_uuid');
    if (!uuid) {
      uuid = 'term_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
      localStorage.setItem('terminal_uuid', uuid);
    }
    api.get(`/cash/terminal-name?terminalId=${uuid}`)
      .then(({ data }) => {
        setTerminalName(data.terminalName);
        terminalNameRef.current = data.terminalName;
        loadCurrentSession();
        loadPendingArqueos();
      })
      .catch(() => {
        setTerminalName('Terminal 1');
        terminalNameRef.current = 'Terminal 1';
        loadCurrentSession();
        loadPendingArqueos();
      });

    loadProducts();
    loadCategories();
    loadPromotions();

    // Periodically check for active session and reload products if boot was offline (safety poll)
    const sessionInterval = setInterval(() => {
      loadCurrentSession();
      loadPendingArqueos();
      if (usePOSStore.getState().products.length === 0) {
        loadProducts();
        loadCategories();
        loadPromotions();
      }
    }, 20000);
    return () => clearInterval(sessionInterval);
  }, [user]);

  // Price prompt states for custom price products
  const [pricePromptProduct, setPricePromptProduct] = useState<any | null>(null);
  /** Producto del catálogo inicial que todavía no tiene precio: se pide al venderlo y queda guardado */
  const needsPrice = (p: any) => !!p && !p.allowCustomPrice && !p.isKit && !p.isPromo && Number(p.salePrice) === 0;
  const confirmPromptPrice = (product: any, price: number) => {
    addToCart(product, price);
    if (needsPrice(product) && price > 0) {
      api.patch(`/products/${product.id}`, { salePrice: price }).catch(() => {});
      const st = usePOSStore.getState();
      usePOSStore.setState({ products: st.products.map((x: any) => (x.id === product.id ? { ...x, salePrice: price } : x)) } as any);
    }
    setPricePromptProduct(null);
    setTimeout(() => searchRef.current?.focus(), 50);
    checkPromoSuggestion(product);
  };
  const [promptPriceValue, setPromptPriceValue] = useState<string>('');
  const [showVirtualPrompt, setShowVirtualPrompt] = useState(false);
  const [virtualPromptValue, setVirtualPromptValue] = useState('');

  // Quantity prompt states for Shift-key modifiers
  const [qtyPromptProduct, setQtyPromptProduct] = useState<any | null>(null);
  const [promptQtyValue, setPromptQtyValue] = useState<string>('');
  // Productos por kilo: el cliente pide "300 g" (kg) o "$3.000 de jamón" ($)
  const [qtyPromptMode, setQtyPromptMode] = useState<'qty' | 'money'>('qty');
  const isByWeight = (p: any) => p?.unit === 'KG';
  const isKgLine = (item: any) => !item?.isPromo && !item?.isReturn && !item?.packSize
    && isByWeight(cachedProducts.find((p: any) => p.id === item.productId));
  const fmtKgShort = (kg: number) => kg < 1
    ? `${Math.round(kg * 1000)} g`
    : `${kg.toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg`;
  const openQtyPrompt = (p: any) => {
    setQtyPromptProduct(p);
    setPromptQtyValue('');
    setQtyPromptMode('qty');
  };

  const [showCellularModal, setShowCellularModal] = useState(false);
  const [cellularQrCodeUrl, setCellularQrCodeUrl] = useState('');
  const [serverIpValue, setServerIpValue] = useState('');
  const [serverTunnelUrl, setServerTunnelUrl] = useState('');

  const openProfile = () => {
    setProfileOldPassword('');
    setProfileNewPassword('');
    setShowPasswords(false);
    setShowProfile(true);
  };

  const handleOpenCellularModal = async () => {
    try {
      const { data } = await api.get('/cash/server-ip');
      const activePort = sessionStorage.getItem('active_backend_port') || '3001';
      const port = window.location.port ? window.location.port : activePort;
      const baseUrl = `http://${data.ip}:${port}`;
      const token = localStorage.getItem('accessToken') || '';
      const userObj = localStorage.getItem('user') || '';
      const serverUrl = `${baseUrl}/?token=${token}&user=${encodeURIComponent(userObj)}`;
      const qrUrl = await QRCode.toDataURL(serverUrl);
      setCellularQrCodeUrl(qrUrl);
      setServerIpValue(data.ip);
      setServerTunnelUrl('');
      setShowCellularModal(true);
    } catch (err) {
      toast.error('No se pudo obtener la IP del servidor');
    }
  };

  const [isMobile, setIsMobile] = useState(false);
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');

  useEffect(() => {
    // Mientras se imprime no se cambia la vista (el ancho es el del papel): ver utils/printing
    const handleResize = () => {
      if (isPrinting()) return;
      setIsMobile(window.innerWidth < 768);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    const stop = onAfterPrint(handleResize);
    return () => { window.removeEventListener('resize', handleResize); stop(); };
  }, []);

  const [suggestedPromo, setSuggestedPromo] = useState<any | null>(null);
  const [promoProgress, setPromoProgress] = useState<number>(100);

  useEffect(() => {
    if (!suggestedPromo) {
      setPromoProgress(100);
      return;
    }
    setPromoProgress(100);
    const duration = 10000;
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.max(0, 100 - (elapsed / duration) * 100);
      setPromoProgress(pct);
      if (elapsed >= duration) {
        clearInterval(interval);
        setSuggestedPromo(null);
      }
    }, 50);
    return () => clearInterval(interval);
  }, [suggestedPromo]);

  const checkPromoSuggestion = (product: any) => {
    if (!product) return;

    // Small timeout ensures Zustand has finished synchronous cart commits across all callers
    setTimeout(() => {
      const currentCart = usePOSStore.getState().cart;
      const allPromotions = usePOSStore.getState().promotions || [];
      const allProducts = usePOSStore.getState().products || [];

      const candidatePromos = allPromotions.filter(promo => 
        promo.isActive && 
        promo.products?.some((p: any) => String(p.productId) === String(product.id))
      );

      for (const promo of candidatePromos) {
        if (!promo.products || promo.products.length === 0) continue;

        if (promo.type === 'FIXED_COMBO') {
          const groupsMap = new Map<string, { groupId: string; quantity: number; productIds: string[] }>();
          promo.products.forEach((pp: any, idx: number) => {
            const gId = pp.groupId || `single_${pp.productId}_${idx}`;
            if (!groupsMap.has(gId)) {
              groupsMap.set(gId, {
                groupId: gId,
                quantity: pp.quantity || 1,
                productIds: []
              });
            }
            groupsMap.get(gId)!.productIds.push(String(pp.productId));
          });

          const groups = Array.from(groupsMap.values());
          let matchedGroups = 0;
          const missingItems: { product: any; quantity: number }[] = [];

          for (const g of groups) {
            // Check how many items of this group are in the current cart as loose items
            const inCartQty = g.productIds.reduce((sum, pid) => {
              const item = currentCart.find(ci => !ci.isPromo && !ci.isReturn && String(ci.productId) === String(pid));
              return sum + (item ? item.quantity : 0);
            }, 0);

            if (inCartQty >= g.quantity) {
              matchedGroups++;
            } else {
              if (inCartQty > 0) matchedGroups++;
              const needed = g.quantity - inCartQty;
              
              // Choose product to suggest for this missing group
              let suggestedProdId = g.productIds.find(pid => String(pid) === String(product.id)) || g.productIds[0];
              const fullProduct = allProducts.find(p => String(p.id) === String(suggestedProdId)) || 
                cachedProducts.find(p => String(p.id) === String(suggestedProdId)) || 
                promo.products.find((p: any) => String(p.productId) === String(suggestedProdId))?.product;

              if (fullProduct) {
                missingItems.push({
                  product: fullProduct,
                  quantity: needed
                });
              }
            }
          }

          // Only suggest if at least one component is in cart AND some components are missing
          if (matchedGroups > 0 && missingItems.length > 0 && missingItems.length < groups.length) {
            setSuggestedPromo({
              promo,
              missingItems
            });
            break;
          }
        } else {
          let missingItems: { product: any; quantity: number }[] = [];
          let inCartCount = 0;

          for (const pp of promo.products) {
            const cartItem = currentCart.find(item => String(item.productId) === String(pp.productId) && !item.isPromo);
            const inCartQty = cartItem ? cartItem.quantity : 0;
            if (inCartQty > 0) inCartCount++;
            if (inCartQty < pp.quantity) {
              const fullProduct = allProducts.find(p => String(p.id) === String(pp.productId)) || 
                cachedProducts.find(p => String(p.id) === String(pp.productId)) || 
                pp.product;
              if (fullProduct) {
                missingItems.push({
                  product: fullProduct,
                  quantity: pp.quantity - inCartQty
                });
              }
            }
          }

          if (inCartCount > 0 && missingItems.length > 0) {
            setSuggestedPromo({
              promo,
              missingItems
            });
            break;
          }
        }
      }
    }, 25);
  };

  const handleProductAdd = (product: any, e?: React.MouseEvent, customQty?: number) => {
    if (isCartBusy) return;
    if (product?._isVariantGroup) {
      setVariantGroupToPick(product);
      setSearchQuery('');
      return;
    }
    let qty = customQty !== undefined ? customQty : 1;
    if (customQty === undefined && searchQuery.includes('*')) {
      const match = searchQuery.trim().match(/^(\d+(?:[.,]\d+)?)\*$/);
      if (match) {
        qty = parseFloat(match[1].replace(',', '.')) || 1;
      }
    }
    const explicitQty = (customQty !== undefined && customQty !== 1) || searchQuery.includes('*');
    if (product.allowCustomPrice || needsPrice(product)) {
      setPricePromptProduct(product);
      setPromptPriceValue('');
      setSearchQuery('');
    } else if (e?.shiftKey || (isByWeight(product) && !explicitQty)) {
      openQtyPrompt(product);
      setSearchQuery('');
    } else {
      addItem(product, qty);
      setSearchQuery('');
      setSelectedProductIndex(-1);
      if (e?.currentTarget) {
        (e.currentTarget as HTMLElement).blur();
      }
      focusSearch();
      checkPromoSuggestion(product);
    }
  };

  // Ventas hechas sin conexión: se mandan solas cuando vuelve el servidor.
  // Un solo envío a la vez (al abrir, cada 20 s y al volver internet podían coincidir y mandar
  // la misma venta dos veces) y cada venta sale de la cola apenas se registra, así una venta
  // nueva que entra a la cola mientras tanto no se pisa. El servidor reconoce el id de cada una.
  useEffect(() => {
    const QUEUE = 'pos_offline_sales_queue';
    const readQueue = (): any[] => { try { const q = JSON.parse(localStorage.getItem(QUEUE) || '[]'); return Array.isArray(q) ? q : []; } catch { return []; } };
    const dropFromQueue = (item: any) => {
      const rest = readQueue().filter((q) => (item.clientSaleId ? q.clientSaleId !== item.clientSaleId : q.queuedAt !== item.queuedAt));
      if (rest.length) localStorage.setItem(QUEUE, JSON.stringify(rest));
      else localStorage.removeItem(QUEUE);
    };
    const syncOfflineSales = async () => {
      if ((window as any).__ventraOfflineSync) return;
      const queue = readQueue();
      if (!queue.length) return;
      (window as any).__ventraOfflineSync = true;
      let syncedCount = 0;
      try {
        for (const item of queue) {
          try {
            await api.post('/sales', item);
            syncedCount++;
            dropFromQueue(item);
          } catch (e: any) {
            // Sin servidor, o arrancando (502/503/504): se reintenta después, sin perder la venta
            if (!e.response || [502, 503, 504].includes(e.response.status)) break;
            dropFromQueue(item);
            toast.error(`Una venta hecha sin conexión no se pudo registrar: ${e.response?.data?.message || 'el servidor la rechazó'}`, { duration: 8000 });
          }
        }
      } finally {
        (window as any).__ventraOfflineSync = false;
      }
      if (syncedCount > 0) {
        toast.success(`✅ ${syncedCount} venta(s) offline sincronizada(s) con el servidor`);
      }
    };

    window.addEventListener('online', syncOfflineSales);
    const interval = setInterval(syncOfflineSales, 20000);
    syncOfflineSales();

    return () => {
      window.removeEventListener('online', syncOfflineSales);
      clearInterval(interval);
    };
  }, []);

  // Ventas en espera: flechas para moverse, Enter reanuda, Supr elimina, Esc cierra.
  // Se escucha en captura para que Enter no dispare el cobro del POS.
  useEffect(() => {
    if (!showHeldCartsModal || heldCartToDelete) return;
    const onKey = (e: KeyboardEvent) => {
      const keys = ['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Delete'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const count = heldCarts.length;
      if (e.key === 'Escape') { setShowHeldCartsModal(false); focusSearch(); return; }
      if (count === 0) return;
      if (e.key === 'ArrowDown') setHeldCartIndex((i) => (i + 1) % count);
      else if (e.key === 'ArrowUp') setHeldCartIndex((i) => (i - 1 + count) % count);
      else {
        const target = heldCarts[Math.min(heldCartIndex, count - 1)];
        if (!target) return;
        if (e.key === 'Enter') {
          resumeCart(target.id);
          setShowHeldCartsModal(false);
          focusSearch();
        } else {
          setHeldCartToDelete({ id: target.id, clientName: target.clientName });
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [showHeldCartsModal, heldCartToDelete, heldCarts, heldCartIndex, resumeCart]);

  useEffect(() => {
    if (heldCartIndex >= heldCarts.length && heldCarts.length > 0) setHeldCartIndex(heldCarts.length - 1);
  }, [heldCarts.length, heldCartIndex]);

  useEffect(() => {
    if (!showHeldCartsModal) return;
    document.querySelector(`[data-held-index="${heldCartIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [showHeldCartsModal, heldCartIndex]);

  // Keyboard shortcuts and global background barcode scanner
  useEffect(() => {
    // 1. Regular Keyboard Shortcuts
    const handleKeyDown = (e: KeyboardEvent) => {
      // Con la ventana de cobro abierta solo responde esa ventana (Esc la cierra).
      if ((showPayment || shortcutsLocked()) && e.key !== 'Escape') return;
      // El arqueo se cierra solo con su cruz: Esc no lo saca ni borra lo contado
      if (showCierre) return;
      // Hotkeys are ordered by how often each action is used mid-shift (most
      // frequent on the easiest-to-reach keys), NOT by menu position. F11 is
      // reserved exclusively for fullscreen — never repurpose it.
      if (e.key === 'F1') {
        e.preventDefault();
        if (currentSession) setShowQuickSale(true);
        else toast.error('No hay caja abierta');
      }
      if (e.key === 'F2' && e.shiftKey) {
        e.preventDefault();
        setHeldCartIndex(0);
        setShowHeldCartsModal(true);
        return;
      }
      if (e.key === 'Delete' && e.shiftKey) {
        e.preventDefault();
        if (cart.length > 0) {
          trailClearCart();
          toast.success('Ticket vaciado');
          focusSearch();
        }
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        if (cart.length > 0) {
          setHoldCartClientName('');
          setShowHoldCartInputModal(true);
        } else {
          toast('No hay productos en el ticket actual para pausar', { icon: 'ℹ️' });
        }
      }
      // F3 (calculadora) se maneja en MainLayout para que ande en toda la app
      if (e.key === 'F4') {
        e.preventDefault();
        handleReprintLastTicket();
      }
      if (e.key === 'F5') {
        e.preventDefault();
        if (currentSession) setShowCobroCtaCte(true);
        else toast.error('No hay caja abierta');
      }
      if (e.key === 'F6') {
        e.preventDefault();
        setShowHistorial(true);
      }
      if (e.key === 'F7') {
        e.preventDefault();
        if (currentSession) setShowGastos(true);
        else toast.error('No hay caja abierta');
      }
      if (e.key === 'F8') {
        e.preventDefault();
        if (currentSession) setShowCajaInfo(true);
        else if (sessionChecked) setShowAbrirCaja(true);
      }
      if (e.key === 'F9') {
        e.preventDefault();
        setShowProveedores(true);
      }
      if (e.key === 'F10') {
        e.preventDefault();
        setProfileOldPassword('');
        setProfileNewPassword('');
        setShowPasswords(false);
        setShowProfile(true);
      }
      // F11 (fullscreen) is handled globally in App.tsx — not here, to avoid
      // double-toggling when both listeners fire on the same keydown.
      if (e.key === 'F12') {
        e.preventDefault();
        if (isAdmin) navigate('/dashboard');
        else setShowAdminPrompt(true);
      }

      const activeElement = document.activeElement;
      const isInput = activeElement?.tagName === 'INPUT' || activeElement?.tagName === 'TEXTAREA';

      // '+' or '-' keys to modify quantity of the last added item when not typing in an input
      if (!isInput && cart.length > 0) {
        const lastItem = cart[cart.length - 1];
        const step = lastItem.packSize || 1;
        if (e.key === '+' || e.code === 'NumpadAdd') {
          e.preventDefault();
          updateQuantity(lastItem.cartKey, lastItem.quantity + step);
        } else if (e.key === '-' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          trailSetQuantity(lastItem.cartKey, lastItem.quantity - step);
        }
      }

      if (e.key === 'Escape') {
        setSelectedProductIndex(-1);
        selectionQueryRef.current = null;
        setQtyPromptProduct(null);
        setShowQuickSale(false);
        // El cobro maneja su propio Escape: se cierra si no se está guardando la venta y, en
        // "¡Venta registrada!", termina la venta. Cerrarlo desde acá dejaba el ticket cobrado armado.
        setShowGastos(false); 
        setShowProveedores(false); 
        setShowCierre(false);
        setShowHistorial(false);
        setShowCajaInfo(false);
        setShowAbrirCaja(false);
        setShowCobroCtaCte(false);
        setShowHeldCartsModal(false);
        setShowCalculator(false);
        setShowCellularModal(false);
        setShowProfile(false);
        setShowHoldCartInputModal(false);
        setSuggestedPromo(null);
        setSearchQuery(''); 
        focusSearch();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    // 2. Intelligent High-Speed Barcode Reader Listener (Capture Phase)
    let buffer = '';
    let lastKeyTime = Date.now();

    const handleGlobalKeyDown = async (e: KeyboardEvent) => {
      // If any modal/overlay is open, completely bypass global scanner and let elements handle events natively
      if (showPayment || showGastos || showProveedores || showCierre || showHistorial || showCajaInfo || showAbrirCaja || showProfile || showCobroCtaCte || showQuickSale || unknownCode) {
        buffer = '';
        return;
      }

      const activeElement = document.activeElement;
      const isInput = activeElement?.tagName === 'INPUT' || activeElement?.tagName === 'TEXTAREA';

      // If the user is currently typing in an input (like the search bar or price modals),
      // let the browser handle keypresses natively. Do not intercept or split barcode chars.
      if (isInput) {
        buffer = '';
        return;
      }

      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      // A hardware scanner emits sequential keystrokes in extremely rapid intervals (<50ms).
      const isScannerFast = timeDiff <= 50;

      // Extract character from e.code to bypass Shift modifiers and keyboard layouts
      let char = '';
      if (e.code.startsWith('Digit')) {
        char = e.code.slice(5); // "0" - "9"
      } else if (e.code.startsWith('Key')) {
        char = e.code.slice(3).toLowerCase(); // "a" - "z"
      }

      if (char && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isScannerFast) {
          e.preventDefault();
          e.stopPropagation();
          buffer += char;
          return;
        } else {
          // Slow keypress (manual) when no input is focused. Start the buffer.
          buffer = char;
        }
      }

      if (e.key === 'Enter') {
        // Scanner emits 'Enter' at the end of a successful barcode scan.
        if (buffer.length >= 2) {
          // Scanned barcode signature confirmed! Intercept the Enter event.
          e.preventDefault();
          e.stopPropagation();
          const scannedCode = buffer;
          buffer = ''; // reset buffer immediately
          if (searchRef.current) searchRef.current.value = '';
          setSearchQuery('');
          
          setIsCartBusy(true);
          try {
            // First check if EAN/code matches a combo in promotions
            const matchingPromo = usePOSStore.getState().promotions.find(p => p.isActive && p.code && p.code.toLowerCase() === scannedCode.toLowerCase());
            if (matchingPromo) {
              addPromoToCart(matchingPromo, cachedProducts);
              focusConfirmBtn();
              return;
            }

            const useProduct = (data: any) => {
              if (data.allowCustomPrice || needsPrice(data)) {
                setPricePromptProduct(data);
                setPromptPriceValue('');
              } else if (e.shiftKey || isByWeight(data)) {
                openQtyPrompt(data);
              } else {
                addToCart(data);
                setTimeout(() => searchRef.current?.focus(), 50);
                checkPromoSuggestion(data);
              }
            };
            // Fast memory lookup: 0ms scan resolution via O(1) Hash Map
            const cachedMatch = barcodeMap.get(scannedCode.toUpperCase());
            if (cachedMatch) useProduct(cachedMatch);
            else {
              await lookupMissing(scannedCode, useProduct);
              setTimeout(() => searchRef.current?.focus(), 50);
            }
          } catch {
            notifyUnknownCode(scannedCode);
            setTimeout(() => searchRef.current?.focus(), 50);
          } finally {
            setIsCartBusy(false);
          }
        } else {
          buffer = '';
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [cart.length, currentSession, sessionChecked, addToCart, cachedProducts, promotions, showPayment, showGastos, showProveedores, showCierre, showHistorial, showCajaInfo, showAbrirCaja, showProfile, showCobroCtaCte, isCartBusy, showQuickSale, unknownCode]);

  // Removed refocus of Confirm button on cart change to prevent stealing focus from barcode search input

  // Refocus Confirm button when any modal closes
  useEffect(() => {
    if (!showPayment && !showGastos && !showProveedores && !showCierre && !showHistorial && !showCajaInfo && !showAbrirCaja && !showProfile && !showCobroCtaCte) {
      focusConfirmBtn();
    }
  }, [showPayment, showGastos, showProveedores, showCierre, showHistorial, showCajaInfo, showAbrirCaja, showProfile, showCobroCtaCte]);

  const loadProducts = async (force = false) => {
    if (inPractice()) { setIsLoading(false); return; }
    if (!force && cachedProducts.length > 200) {
      setIsLoading(false);
      return;
    }
    try {
      // 1. Fetch ultra-lightweight POS catalog (all active products with fast fields)
      const res = await api.get('/products/pos-catalog');
      const rawList = res.data?.products || (Array.isArray(res.data) ? res.data : []);
      const processedProducts = sortCatalog(rawList.map(withSearchToken));
      if (inPractice()) return;
      // Una sola vez: cada carga recalcula los códigos, las categorías y la grilla de la caja
      setCachedProducts(processedProducts);
      noteFullCatalog(res.data);
    } catch {
      // Fallback to standard products endpoint
      try {
        const { data } = await api.get('/products', { params: { take: 20000 } });
        const processed = sortCatalog(data.map(withSearchToken));
        if (inPractice()) return;
        setCachedProducts(processed);
        noteFullCatalog(null);
      } catch {}
    } finally { 
      setIsLoading(false); 
    }
  };

  /**
   * Después de cobrar: solo los productos tocados desde la última vez (lo vendido acá o en otra caja,
   * un precio cambiado, una baja), según el registro del servidor (pos_catalog_changes). Antes se
   * bajaba el catálogo entero: el servidor recorría todas las fotos y 60 días de ventas, y la caja
   * recalculaba miles de productos justo cuando entraba el cliente siguiente. El catálogo entero
   * queda para al abrir la caja y, con la caja quieta, cada 3 horas (el orden de lo más vendido).
   */
  const refreshChangedProducts = async () => {
    if (inPractice()) return;
    const seq = catalogSync.seq;
    if (seq == null || Date.now() - catalogSync.fullAt > 3 * 60 * 60 * 1000) { await loadProducts(true); return; }
    try {
      const { data } = await api.get('/products/pos-catalog', { params: { changesAfter: seq }, silent: true } as any);
      if (inPractice()) return;
      // La base cambió (restaurada, carga total) o hubo una carga masiva: el catálogo entero
      if (data?.reset || !Number.isFinite(Number(data?.changeSeq))) { await loadProducts(true); return; }
      catalogSync.seq = Number(data.changeSeq);
      const fresh: any[] = data?.products || [];
      const removed = new Set<string>((data?.removed || []).map(String));
      const current = usePOSStore.getState().products;
      const byId = new Map(current.map((p: any) => [p.id, p]));
      // Solo si algo de verdad cambió (lo vendido acá ya se bajó en memoria al cobrar)
      const SKIP = new Set(['updatedAt', 'imageUrl', '_searchToken']);
      const changed = fresh.filter((p: any) => {
        const old: any = byId.get(p.id);
        if (!old) return true;
        return Object.keys(p).some((k) => !SKIP.has(k) && JSON.stringify(p[k]) !== JSON.stringify(old[k]))
          || (resolveServerUrl(p.imageUrl) ?? null) !== (old.imageUrl ?? null);
      });
      const gone = [...removed].some((id) => byId.has(id));
      if (!changed.length && !gone) return;
      const merged = new Map(changed.map((p: any) => [p.id, withSearchToken({ ...byId.get(p.id), ...p })]));
      const list = current.filter((p: any) => !removed.has(p.id)).map((p: any) => merged.get(p.id) || p);
      for (const p of changed) if (!byId.has(p.id)) list.push(merged.get(p.id));
      setCachedProducts(list);
    } catch { /* sin conexión: la próxima vuelta lo trae */ }
  };

  /**
   * Después de cobrar, el stock de lo vendido baja acá mismo. Antes se volvía a bajar y procesar
   * el catálogo entero en cada venta, justo cuando el cajero escaneaba el primer producto del
   * cliente siguiente (en una PC lenta con miles de productos, la caja se trababa).
   */
  const applySoldStock = (soldCart: CartItem[]) => {
    const sold = new Map<string, number>();
    const add = (id: string, qty: number) => sold.set(id, (sold.get(id) || 0) + qty);
    for (const i of soldCart) {
      const sign = i.isReturn ? -1 : 1;
      if (i.isPromo && i.productsMetadata) i.productsMetadata.forEach((m) => add(m.productId, sign * m.quantity * i.quantity));
      else add(i.productId, sign * i.quantity);
    }
    if (!sold.size) return;
    const st = usePOSStore.getState();
    // Pack o kit: lo vendido sale de sus piezas (un pack de 6 baja 6 latas)
    const kits = st.products.filter((p: any) => p.isKit && p.kitItems?.length);
    for (const k of kits) {
      const qty = sold.get(k.id);
      if (!qty) continue;
      sold.delete(k.id);
      for (const piece of k.kitItems) add(piece.childProductId, qty * (Number(piece.quantity) || 1));
    }
    const updated = st.products.map((p: any) => (sold.has(p.id) && !p.unlimitedStock && !p.isKit ? { ...p, stock: (Number(p.stock) || 0) - sold.get(p.id)! } : p));
    // Y los packs que usan esas piezas muestran lo que alcanza ahora
    const byId = new Map(updated.map((p: any) => [p.id, p]));
    st.setProducts(updated.map((p: any) => {
      if (!p.isKit || !p.kitItems?.length || !p.kitItems.some((k: any) => sold.has(k.childProductId))) return p;
      const counts = p.kitItems
        .map((k: any) => byId.get(k.childProductId))
        .map((c: any, i: number) => (c && !c.unlimitedStock ? Math.max(0, Math.floor((Number(c.stock) || 0) / (Number(p.kitItems[i].quantity) || 1) + 1e-9)) : null))
        .filter((n: number | null) => n !== null) as number[];
      return counts.length ? { ...p, stock: Math.min(...counts) } : p;
    }));
  };
  /** El catálogo completo (precios y stock de las otras cajas) se recarga cuando la caja está quieta */
  const catalogRefreshTimer = useRef(0);
  const scheduleCatalogRefresh = () => {
    clearTimeout(catalogRefreshTimer.current);
    catalogRefreshTimer.current = window.setTimeout(() => {
      const run = () => { refreshChangedProducts(); };
      const idle = (window as any).requestIdleCallback;
      if (idle) idle(run, { timeout: 10000 }); else run();
    }, 20000);
  };
  useEffect(() => () => clearTimeout(catalogRefreshTimer.current), []);
  // Cada minuto, con la caja quieta: los cambios de otras cajas o del admin (es una consulta chiquita)
  const refreshChangedRef = useRef(refreshChangedProducts);
  refreshChangedRef.current = refreshChangedProducts;
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden || catalogSync.seq == null) return;
      const idle = (window as any).requestIdleCallback;
      if (idle) idle(() => refreshChangedRef.current(), { timeout: 5000 }); else refreshChangedRef.current();
    }, 60000);
    return () => clearInterval(id);
  }, []);

  const handleOpenCaja = async () => {
    setIsOpeningCaja(true);
    try {
      const { data } = await api.post('/cash/open', { terminalName, openingAmount: 0, openingNotes: '' });
      setCurrentSession(data);
      loadProducts(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al abrir caja');
    } finally {
      setIsOpeningCaja(false);
    }
  };

  const loadCategories = async () => { try { const { data } = await api.get('/categories'); if (!inPractice()) setCachedCategories(data); } catch {} };
  const loadCurrentSession = async () => {
    try {
      const { data } = await api.get('/cash/current', { params: { terminalName: terminalNameRef.current }, silent: true } as any);
      if (inPractice()) return;
      setCurrentSession(prev => {
        if (!prev && data) {
          // Reconnection or boot restored! Load all associated POS datasets.
          loadProducts(true);
          loadCategories();
          loadPromotions();
        }
        return data;
      });
    } catch {} finally { setSessionChecked(true); }
  };
  const loadPromotions = async () => { try { const { data } = await api.get('/promotions'); if (!inPractice()) setCachedPromotions(data); } catch {} };

  // ─── Modo práctica del recorrido (ver posPractice.ts) ───
  // Caja abierta simulada y productos de ejemplo del rubro mientras dura el recorrido; al
  // terminar vuelve la sesión real (o ninguna) y el catálogo de siempre.
  const sessionBeforePractice = useRef<any>(null);
  const currentSessionRef = useRef<any>(null);
  currentSessionRef.current = currentSession;
  useEffect(() => {
    const unregister = registerTourActions({
      'practice:start': () => {
        if (inPractice()) return;
        sessionBeforePractice.current = currentSessionRef.current;
        setShowPayment(false); setShowAbrirCaja(false); setShowCajaInfo(false); setShowQuickSale(false);
        setSearchQuery(''); setSelectedCategory(null); setShowPromosOnly(false);
        usePosPractice.getState().start(useBusinessStore.getState().profile);
        setCurrentSession({ id: PRACTICE_SESSION_ID, terminalName: terminalNameRef.current, openingAmount: 0, openedAt: new Date().toISOString(), status: 'OPEN' });
      },
      'practice:end': () => {
        if (!inPractice()) return;
        setShowPayment(false);
        usePosPractice.getState().end();
        setCurrentSession(sessionBeforePractice.current);
        sessionBeforePractice.current = null;
        // La ventana de cobro ya se mostró en la práctica: su recorrido no se repite
        useTourStore.getState().markSeen('payment');
        loadCurrentSession();
      },
      'pos:addSample': () => {
        const st = usePOSStore.getState();
        if (!inPractice() || st.cart.length) return;
        for (const { product, qty } of practiceTicket(useBusinessStore.getState().profile, st.products)) {
          const pack = packOf(product, hasFeature('bulk'));
          if (pack) st.addPackToCart(product, pack, qty); else st.addToCart(product, undefined, qty);
        }
      },
      'pos:openPayment': () => { if (inPractice() && usePOSStore.getState().cart.length) setShowPayment(true); },
      'pos:closePayment': () => setShowPayment(false),
      'pos:sampleOrder': () => { if (inPractice()) usePOSStore.getState().setOrder({ type: 'MESA', table: '4' }); },
    });
    return () => {
      unregister();
      // Si la pantalla se cierra en medio de la práctica, se devuelve todo igual
      if (inPractice()) usePosPractice.getState().end();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const loadPendingArqueos = async () => {
    if (inPractice()) return;
    try {
      const { data } = await api.get('/cash/pending-arqueos', { silent: true } as any);
      setPendingArqueos(data);
      // El arqueo que está abierto acá se completó en otro dispositivo (el celular con el QR, otra PC)
      const open = sessionToArqueoRef.current;
      if (open && Array.isArray(data) && !data.some((a: any) => a.id === open.id)) arqueoDoneElsewhere();
    } catch (err) {
      console.error('Error loading pending arqueos', err);
    }
  };
  // Para saber, desde la consulta periódica y los avisos en vivo, qué arqueo está abierto en pantalla
  const sessionToArqueoRef = useRef<any | null>(null);
  const generateZRef = useRef(false);
  useEffect(() => { sessionToArqueoRef.current = sessionToArqueo; }, [sessionToArqueo]);
  useEffect(() => { generateZRef.current = generateZAfterArqueo; }, [generateZAfterArqueo]);
  const [askConfirm, confirmDialog] = useConfirm();

  /**
   * Venta ya registrada cuyo ticket todavía no se terminó. Se termina con "Nueva venta", Enter o
   * Escape en "¡Venta registrada!"; si el cobro se cierra por cualquier otro lado, se termina igual.
   * Antes el ticket cobrado quedaba armado y se podía cobrar otra vez con otro medio de pago
   * (ventas duplicadas en Paulos, dic-2026).
   */
  const chargedSaleRef = useRef<any>(null);
  const showPaymentRef = useRef(false);
  showPaymentRef.current = showPayment;
  const finishSale = () => {
    chargedSaleRef.current = null;
    ventriVentaHecha(); // festejos de Ventri (primera venta, la 100…), ver VentriCaja
    cashInFx(formatPrice(getFinalTotal() + activePaymentSurcharge + activeServices)); // "la plata entra a la caja" (copias, no frena)
    // El stock en memoria baja apenas la caja queda libre: recalcular el catálogo entero en el
    // mismo momento demoraba el cierre del cobro y el primer escaneo del cliente siguiente
    const soldCart = usePOSStore.getState().cart;
    const idle = (window as any).requestIdleCallback;
    if (idle) idle(() => applySoldStock(soldCart), { timeout: 1500 }); else setTimeout(() => applySoldStock(soldCart), 300);
    const mesa = usePOSStore.getState().activeDining;
    clearCart();
    resetClientAfterSale();
    setShowPayment(false);
    setActivePaymentSurcharge(0); setActiveServices(0);
    scheduleCatalogRefresh();
    loadCurrentSession();
    // Se cobró una mesa: se vuelve al salón
    if (mesa) navigate('/salon'); else focusSearch();
  };
  const finishSaleRef = useRef(finishSale);
  finishSaleRef.current = finishSale;
  useEffect(() => {
    if (!showPayment && chargedSaleRef.current) finishSaleRef.current();
  }, [showPayment]);
  // Genera el Cierre Z y muestra el cartel para imprimirlo (al salir de él se cierra la sesión)
  const generateZNow = async () => {
    const heldMsg = localHeldBlock('Z');
    if (heldMsg) { toast.error(heldMsg, { duration: 7000 }); return; }
    const release = holdLogout();
    try {
      const res = await api.post('/cash/z-report/generate', { clientId: getClientId() });
      setZReportData(res.data);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al generar cierre Z');
    } finally {
      setTimeout(release, 3000);
    }
  };
  const arqueoDoneElsewhere = async () => {
    const withZ = generateZRef.current;
    clearArqueoDraft(sessionToArqueoRef.current?.id);
    sessionToArqueoRef.current = null;
    setShowCierre(false);
    setSessionToArqueo(null);
    setGenerateZAfterArqueo(false);
    if (!withZ) {
      toast.success('El arqueo ya se hizo desde otro dispositivo', { duration: 6000 });
      focusSearch();
      return;
    }
    // Acá se había elegido el Cierre Z: el arqueo lo hizo otro (el celular), el Z se puede hacer igual acá
    const ok = await askConfirm({
      title: 'El arqueo ya se hizo desde otro dispositivo',
      message: 'Acá habías elegido el Cierre Z del día. ¿Lo hacemos ahora?',
      confirmLabel: 'Hacer el Cierre Z',
      cancelLabel: 'Ahora no',
    });
    if (ok) await generateZNow();
    else focusSearch();
  };
  // Aviso en vivo del servidor: una caja se abrió, se cerró o se arqueó en otro dispositivo
  useEffect(() => {
    const onCash = () => { loadPendingArqueos(); };
    wsService.on('cash:updated', onCash);
    return () => wsService.off('cash:updated', onCash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cierre Z sin abrir la caja: cuando el último turno hizo un X por error, el Z junta
  // todo lo cerrado desde el último Z sin tener que abrir (y cerrar) una caja vacía
  const makeZWithoutOpening = async (pending: any) => {
    const heldMsg = localHeldBlock('Z');
    if (heldMsg) { toast.error(heldMsg, { duration: 7000 }); focusSearch(); return; }
    const uncounted = (pending?.sessions || []).filter((s: any) => s.closingAmountCounted === null);
    if (uncounted.length > 0) {
      const mine = pendingArqueos.find((a: any) => uncounted.some((s: any) => s.id === a.id));
      if (mine && uncounted.length === 1) {
        // Falta solo el arqueo de este cajero: se hace ahora y al terminar sale el Z
        saveArqueoDraft(mine.id, { withZ: true });
        setSessionToArqueo(mine);
        setGenerateZAfterArqueo(true);
        setShowCierre(true);
        return;
      }
      const who = uncounted.map((s: any) => `${s.user?.fullName || s.user?.username || 'Sin nombre'} (${s.terminalName})`).join(', ');
      toast.error(`Antes del Cierre Z falta el arqueo de: ${who}`, { duration: 7000 });
      focusSearch();
      return;
    }
    const turns = pending?.allSessions?.length || pending?.sessionCount || 0;
    const ok = await askConfirm({
      title: '¿Hacer el Cierre Z?',
      message: `Junta ${turns === 1 ? 'el turno cerrado' : `los ${turns} turnos cerrados`} desde el último Cierre Z. No hace falta abrir la caja.`,
      confirmLabel: 'Hacer el Cierre Z',
      cancelLabel: 'Cancelar',
    });
    if (ok) await generateZNow();
    else focusSearch();
  };

  const handleInstantClose = async (sessionId: string, doZ: boolean = false) => {
    // Con un ticket en espera no se cierra: quedaría una venta sin cobrar o cobrada en el turno siguiente
    const heldMsg = localHeldBlock(doZ ? 'Z' : 'X');
    if (heldMsg) { toast.error(heldMsg, { duration: 7000 }); focusSearch(); return; }
    try {
      await api.post(`/cash/${sessionId}/close`, { clientId: getClientId() });
      toast.success('✅ Caja cerrada correctamente. Arqueo pendiente.');
      setCurrentSession(null);
      const { data } = await api.get('/cash/pending-arqueos', { silent: true } as any);
      setPendingArqueos(data);
      const sessionToArqueo = data.find((a: any) => a.id === sessionId);
      if (sessionToArqueo) {
        // El Z elegido queda anotado: si se cierra la pantalla, al volver sigue siendo un Z
        saveArqueoDraft(sessionId, { withZ: doZ });
        setSessionToArqueo(sessionToArqueo);
        setGenerateZAfterArqueo(doZ);
        setShowCierre(true);
      } else {
        setShowAbrirCaja(true);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al cerrar caja');
    }
  };

  useEffect(() => {
    let active = true;

    const fetchFilteredProducts = async () => {
      // If there's no search query and no category selected, just display the cached home products (already pre-sorted)
      if (!debouncedSearchQuery && !selectedCategory) {
        if (active) {
          const limit = perfMode ? 40 : 80;
          setDisplayedProducts(cachedProducts.slice(0, limit));
        }
        return;
      }

      // 1. Instant 0ms in-memory filtering
      if (cachedProducts.length > 0) {
        let localMatches = cachedProducts;
        if (selectedCategory) {
          localMatches = localMatches.filter((p: any) => p.categoryId === selectedCategory);
        }
        if (debouncedSearchQuery) {
          const rawTokens = debouncedSearchQuery.trim().split(/\s+/).filter(Boolean);
          localMatches = localMatches.filter((p: any) => 
            rawTokens.every(rawToken => {
              const lower = rawToken.toLowerCase();
              const norm = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
              return p._searchToken?.includes(lower) || p._searchToken?.includes(norm);
            })
          );

          // Sort matching products: MOST SOLD FIRST (user requested)
          const queryClean = debouncedSearchQuery.toLowerCase().trim();
          const queryNorm = queryClean.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
          localMatches = [...localMatches].sort((a: any, b: any) => {
            const aSales = a.salesCount ?? a._count?.saleItems ?? 0;
            const bSales = b.salesCount ?? b._count?.saleItems ?? 0;
            if (bSales !== aSales) return bSales - aSales;

            const aName = (a.name || '').toLowerCase();
            const bName = (b.name || '').toLowerCase();
            const aNorm = aName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
            const bNorm = bName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
            const aStarts = aName.startsWith(queryClean) || aNorm.startsWith(queryNorm);
            const bStarts = bName.startsWith(queryClean) || bNorm.startsWith(queryNorm);
            if (aStarts && !bStarts) return -1;
            if (!aStarts && bStarts) return 1;

            return aName.localeCompare(bName);
          });
        }
        if (active) {
          const limit = perfMode ? 50 : 100;
          setDisplayedProducts(localMatches.slice(0, limit));
        }
        if (cachedProducts.length > 150) return;
      }

      // 2. Fallback to API if not in cache
      try {
        const { data } = await api.get('/products', {
          params: {
            search: debouncedSearchQuery || undefined,
            categoryId: selectedCategory || undefined,
            take: perfMode ? 40 : 80
          }
        });
        if (active) {
          const processed = data.map((p: any) => {
            const barcodeList = [p.barcode, ...(p.additionalBarcodes?.map((b: any) => b.barcode) || [])].filter(Boolean);
            const nameLower = (p.name || '').toLowerCase();
            const nameNorm = nameLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
            const skuLower = (p.sku || '').toLowerCase();
            const skuNorm = skuLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
            return {
              ...p,
              _searchToken: `${nameLower} ${nameNorm} ${skuLower} ${skuNorm} ${barcodeList.join(' ')}`.trim()
            };
          });
          setDisplayedProducts(processed);
        }
      } catch (err) {
        console.error('Failed to search products:', err);
      }
    };

    fetchFilteredProducts();

    return () => {
      active = false;
    };
  }, [debouncedSearchQuery, selectedCategory, cachedProducts, perfMode]);

  const focusSearch = () => {
    const doFocus = () => {
      // Con la ventana de código no registrado abierta, el foco es de ella (están cargando el precio)
      if (document.querySelector('[data-unknown-code]')) return;
      const el = searchRef.current || (document.getElementById('pos-search') as HTMLInputElement | null);
      if (el) {
        el.focus();
      }
    };
    doFocus();
    setTimeout(doFocus, 50);
    setTimeout(doFocus, 150);
    setTimeout(doFocus, 300);
  };

  useEffect(() => {
    if (!showPayment && !showGastos && !showProveedores && !showCierre && !showHistorial && !showCajaInfo && !showAbrirCaja && !showProfile && !showAdminPrompt && !showCobroCtaCte && !showHeldCartsModal && !showCalculator && !showCellularModal && !showHoldCartInputModal && !heldCartToDelete && !showQuickSale && !unknownCode) {
      focusSearch();
    }
  }, [showPayment, showGastos, showProveedores, showCierre, showHistorial, showCajaInfo, showAbrirCaja, showProfile, showAdminPrompt, showCobroCtaCte, showHeldCartsModal, showCalculator, showCellularModal, showHoldCartInputModal, heldCartToDelete, showQuickSale, unknownCode]);

  // Refocus search when clicking any toast notification
  useEffect(() => {
    const handleToastClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[class*="toast"]') || target?.closest('[id*="toast"]') || target?.closest('.react-hot-toast')) {
        setTimeout(() => focusSearch(), 30);
      }
    };
    window.addEventListener('click', handleToastClick, true);
    return () => window.removeEventListener('click', handleToastClick, true);
  }, []);

  const [virtualType, setVirtualType] = useState<'1' | '2'>('1');

  const getGridColumns = () => {
    if (productViewMode === 'list') return 1;
    const el0 = document.getElementById('product-btn-0');
    const el1 = document.getElementById('product-btn-1');
    if (el0 && el1) {
      const r0 = el0.getBoundingClientRect();
      const r1 = el1.getBoundingClientRect();
      if (Math.abs(r0.top - r1.top) < 15) {
        let count = 1;
        while (true) {
          const elN = document.getElementById(`product-btn-${count}`);
          if (!elN) break;
          const rN = elN.getBoundingClientRect();
          if (Math.abs(rN.top - r0.top) > 15) break;
          count++;
        }
        return Math.max(1, count);
      }
    }
    const width = window.innerWidth;
    if (width >= 1280) return 4;
    if (width >= 1024) return 3;
    if (width >= 640) return 2;
    return 1;
  };

  // Combos/promos render before regular products in the grid and share the same
  // keyboard-navigable index space (0..comboCount-1 = combos, comboCount.. = products)
  // so arrow keys and Enter work on them exactly like regular product cards.
  const getVisibleCombos = () => (showPromosOnly || cleanSearchQuery !== '') ? filteredPromos : [];

  const handleBarcodeSearch = async (e: React.KeyboardEvent) => {
    const comboCount = getVisibleCombos().length;
    const totalNavigable = comboCount + displayedProducts.length;
    const currentText = (searchRef.current?.value ?? searchQuery).toUpperCase();
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      selectionQueryRef.current = currentText;
    }
    // Se escribió o escaneó algo después de elegir con las flechas: la selección ya no vale
    const selectionStale = selectionQueryRef.current === null || selectionQueryRef.current !== currentText;
    if (e.key === 'Enter' && selectedProductIndex >= 0 && selectionStale) {
      setSelectedProductIndex(-1);
      selectionQueryRef.current = null;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSelectedProductIndex(prev => {
        const next = prev + 1;
        const validNext = next < totalNavigable ? next : prev;
        document.getElementById(`product-btn-${validNext}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return validNext;
      });
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSelectedProductIndex(prev => {
        const next = prev - 1;
        const validNext = next >= 0 ? next : 0;
        document.getElementById(`product-btn-${validNext}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return validNext;
      });
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedProductIndex(prev => {
        const cols = getGridColumns();
        if (prev === -1) {
          document.getElementById('product-btn-0')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          return 0;
        }
        const next = prev + cols;
        const validNext = next < totalNavigable ? next : prev;
        document.getElementById(`product-btn-${validNext}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return validNext;
      });
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedProductIndex(prev => {
        const cols = getGridColumns();
        const next = prev - cols;
        if (next >= 0) {
          document.getElementById(`product-btn-${next}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          return next;
        }
        return prev;
      });
      return;
    }
    if (e.key === 'Escape') {
      setSelectedProductIndex(-1);
      selectionQueryRef.current = null;
      return;
    }
    if (e.key === 'Enter' && !selectionStale && selectedProductIndex >= 0 && selectedProductIndex < comboCount) {
      e.preventDefault();
      handleAddPromoToCart(getVisibleCombos()[selectedProductIndex]);
      setSelectedProductIndex(-1);
      return;
    }
    if (e.key === 'Enter' && !selectionStale && selectedProductIndex >= comboCount && selectedProductIndex < totalNavigable) {
      e.preventDefault();
      const product = displayedProducts[selectedProductIndex - comboCount];
      let multiplier = 1;
      const match = searchQuery.trim().match(/^(\d+(?:[.,]\d+)?)\*(.*)$/);
      if (match) {
        multiplier = parseFloat(match[1].replace(',', '.')) || 1;
      }
      handleProductAdd(product, e as any, multiplier);
      setSelectedProductIndex(-1);
      return;
    }

    if (e.code && e.code.startsWith('Digit') && e.shiftKey) {
      e.preventDefault();
      const digit = e.code.slice(5);
      setSearchQuery(prev => prev + digit);
      return;
    }
    if (e.code && e.code.startsWith('Numpad') && e.code.length === 7 && e.shiftKey) {
      e.preventDefault();
      const digit = e.code.slice(6);
      setSearchQuery(prev => prev + digit);
      return;
    }
    if (e.key === 'Enter') {
      const codeClean = searchQuery.trim().toUpperCase();
      if (!codeClean) {
        // If search is empty and cart has items, open payment modal
        if (cart.length > 0) openPayment();
        return;
      }
      await processCode(codeClean, e.shiftKey);
    }
  };

  /**
   * Lo que se escribió o escaneó en el buscador y se confirmó con Enter: combo, producto en
   * memoria (con cantidad adelante, "6" + código), y si no, se pregunta al servidor.
   */
  const processCode = async (codeClean: string, shiftKey: boolean) => {
      const code1 = (localStorage.getItem('virtual1_code') || 'VIRTUAL1').trim().toUpperCase();
      const code2 = (localStorage.getItem('virtual2_code') || 'VIRTUAL2').trim().toUpperCase();

      if (codeClean === '1') {
        setSearchQuery('');
        setShowQuickSale(true);
        return;
      }

      if (codeClean === code1 || codeClean === code2) {
        setSearchQuery('');
        setVirtualType(codeClean === code1 ? '1' : '2');
        setShowVirtualPrompt(true);
        setVirtualPromptValue('');
        return;
      }

      let multiplier = 1;
      let targetCode = codeClean;
      let matchedProduct = null;
      let matchingPromo = null;

      // 1. First check if the entire query matches a promotion or a cached product directly
      matchingPromo = promotions.find(p => p.isActive && p.code && p.code.toUpperCase() === codeClean);
      if (!matchingPromo) {
        matchedProduct = barcodeMap.get(codeClean);
      }

      // 1b. Etiqueta de la balanza (empieza con 2, trae el PLU y el importe o el peso): entra el
      // producto con los kilos de la etiqueta y se cobra lo que dice impreso (ver utils/scaleLabel)
      if (!matchingPromo && !matchedProduct && pluIndex) {
        const label = parseScaleLabel(codeClean);
        if (label) {
          setSearchQuery('');
          focusSearch();
          const product = pluIndex.get(label.plu);
          const printed = label.kind === 'weight' ? `${label.kg!.toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg` : `$ ${label.amount!.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
          if (!product) {
            playErrorBeep();
            toast.error(`Etiqueta de balanza: ningún producto tiene el código ${label.plu} (${printed}). Cargalo como "Código de balanza" en el producto, o cobralo con Venta rápida (tecla 1).`, { duration: 7000, id: 'scale-label' });
            return;
          }
          const { qty, customPrice } = scaleLine(Number(product.salePrice) || 0, label);
          addToCart(product, customPrice, qty, false, customPrice !== undefined);
          checkPromoSuggestion(product);
          return;
        }
      }

      // 2. If no direct match in memory, check if it starts with a numeric prefix multiplier
      if (!matchingPromo && !matchedProduct) {
        // A. Check asterisk format first (just in case they still use it)
        const asteriskMatch = codeClean.match(/^(\d+(?:[.,]\d+)?)\*(.*)$/);
        if (asteriskMatch) {
          multiplier = parseFloat(asteriskMatch[1].replace(',', '.')) || 1;
          targetCode = asteriskMatch[2].trim();
        } else {
          // B. Check pure numeric prefix split (e.g. "67791234567890" where "7791234567890" is Alfajor)
          // Suffix must be at least 3 digits/characters for safety.
          for (let i = 1; i < codeClean.length; i++) {
            const prefix = codeClean.substring(0, i);
            const suffix = codeClean.substring(i);
            if (/^\d+$/.test(prefix) && prefix.length <= 3 && suffix.length >= 3) {
              // Try matching suffix to promo
              const promoMatch = promotions.find(p => p.isActive && p.code && p.code.toUpperCase() === suffix);
              if (promoMatch) {
                matchingPromo = promoMatch;
                multiplier = parseInt(prefix) || 1;
                targetCode = suffix;
                break;
              }
              // Try matching suffix to cached product via O(1) map
              const prodMatch = barcodeMap.get(suffix);
              if (prodMatch) {
                matchedProduct = prodMatch;
                multiplier = parseInt(prefix) || 1;
                targetCode = suffix;
                break;
              }
            }
          }
        }
      }

      // If we found a promo, add it
      if (matchingPromo) {
        for (let k = 0; k < multiplier; k++) {
          addPromoToCart(matchingPromo, cachedProducts);
        }
        setSearchQuery('');
        focusSearch();
        return;
      }

      // If we found a product, use it
      if (matchedProduct) {
        if (matchedProduct.allowCustomPrice || needsPrice(matchedProduct)) {
          setPricePromptProduct(matchedProduct);
          setPromptPriceValue('');
          setSearchQuery('');
        } else if (shiftKey || (isByWeight(matchedProduct) && multiplier === 1)) {
          openQtyPrompt(matchedProduct);
          setSearchQuery('');
        } else {
          addItem(matchedProduct, multiplier);
          setSearchQuery('');
          focusSearch();
          checkPromoSuggestion(matchedProduct);
        }
        return;
      }

      // 3. No está en memoria: lectura mala, alta al instante y, en paralelo, el servidor (ver lookupMissing)
      const useProduct = (finalData: any) => {
        if (finalData.allowCustomPrice || needsPrice(finalData)) {
          setPricePromptProduct(finalData);
          setPromptPriceValue('');
        } else if (shiftKey || (isByWeight(finalData) && multiplier === 1)) {
          openQtyPrompt(finalData);
        } else {
          addItem(finalData, multiplier);
          focusSearch();
          checkPromoSuggestion(finalData);
        }
      };
      setIsCartBusy(true);
      try {
        await lookupMissing(targetCode || codeClean, useProduct);
      } finally {
        setSearchQuery('');
        focusSearch();
        setIsCartBusy(false);
      }
  };

  const processCodeRef = useRef(processCode);
  processCodeRef.current = processCode;

  // Mientras se escanea o se tipea, el mouse se esconde (si quedó arriba de un producto no tapa
  // nada ni lo marca); vuelve apenas se mueve. Solo en la caja.
  useEffect(() => {
    const root = document.documentElement;
    const hide = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt') return;
      root.classList.add('cursor-oculto');
    };
    const show = (e: MouseEvent) => {
      if (e.movementX === 0 && e.movementY === 0) return; // Chrome a veces avisa sin que se mueva
      root.classList.remove('cursor-oculto');
    };
    const showNow = () => root.classList.remove('cursor-oculto');
    window.addEventListener('keydown', hide, true);
    window.addEventListener('mousemove', show, true);
    window.addEventListener('mousedown', showNow, true);
    return () => {
      window.removeEventListener('keydown', hide, true);
      window.removeEventListener('mousemove', show, true);
      window.removeEventListener('mousedown', showNow, true);
      showNow();
    };
  }, []);

  // Lector de códigos con el buscador enfocado: el lector "escribe" 13 dígitos en pocos ms y
  // cada uno redibujaba toda la caja (en una PC lenta, más de un segundo por código). La primera
  // tecla entra normal; las que llegan pegadas se juntan sin tocar la pantalla y, con el Enter
  // del lector, se busca el código entero. Si no llega el Enter (alguien tipeando muy rápido),
  // lo juntado se pasa al buscador enseguida.
  useEffect(() => {
    const SCAN_GAP_MS = 35;
    let last = 0;
    let burst = '';
    let flushTimer = 0;
    // flushSync: el buscador queda con el texto ya puesto antes de que actúe la tecla siguiente
    const flush = () => {
      if (!burst) return;
      const add = burst;
      burst = '';
      flushSync(() => setSearchQuery((prev) => prev + add));
    };
    const onKey = (e: KeyboardEvent) => {
      const input = searchRef.current;
      if (!input || document.activeElement !== input || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Shift' || e.key === 'CapsLock') return; // algunos lectores mandan Shift en las letras
      const now = performance.now();
      const gap = now - last;
      if (e.key === 'Enter') {
        if (!burst) return; // tipeado a mano: lo resuelve handleBarcodeSearch
        e.preventDefault();
        e.stopPropagation();
        clearTimeout(flushTimer);
        const code = (input.value + burst).trim().toUpperCase();
        burst = '';
        last = 0;
        setSearchQuery('');
        processCodeRef.current(code, e.shiftKey);
        return;
      }
      let ch = e.key?.length === 1 ? e.key : '';
      if (e.shiftKey && e.code?.startsWith('Digit')) ch = e.code.slice(5);
      if (!ch) {
        // Borrar, flechas...: primero se pasa lo juntado, después actúa la tecla
        clearTimeout(flushTimer);
        flush();
        return;
      }
      last = now;
      if (gap > SCAN_GAP_MS && !burst) return; // primera tecla o tipeo a mano: entra normal
      e.preventDefault();
      e.stopPropagation();
      burst += ch.toUpperCase();
      clearTimeout(flushTimer);
      flushTimer = window.setTimeout(flush, 60);
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); clearTimeout(flushTimer); };
  }, []);

  // Rueda del mouse sobre la cantidad de una fila del ticket: sube o baja de a uno (o de a 100 g,
  // o de a bulto). Bajando no llega a cero: para sacar la fila está la cruz o arrastrarla afuera.
  const qtyWheelRef = useRef<(key: string, dir: 1 | -1) => void>(() => {});
  qtyWheelRef.current = (key, dir) => {
    const item = usePOSStore.getState().cart.find((i) => i.cartKey === key);
    if (!item || item.isReturn) return;
    const step = isKgLine(item) ? 0.1 : (item.packSize || 1);
    const next = Math.round((item.quantity + dir * step) * 1000) / 1000;
    if (dir < 0) {
      if (next < step - 1e-9) return;
      trailSetQuantity(key, next);
    } else {
      updateQuantity(key, next);
    }
  };
  useEffect(() => {
    let acc = 0;
    const onWheel = (e: WheelEvent) => {
      // Con pocos productos sirve en cualquier parte del renglón. Si la lista del ticket tiene scroll,
      // solo sobre el contador (− cantidad +): en el resto del renglón la rueda mueve la lista.
      const target = e.target as Element | null;
      const box = target?.closest?.('[data-qty-row]') as HTMLElement | null;
      if (!box) return;
      if (!target?.closest?.('[data-qty-wheel]')) {
        let el: HTMLElement | null = box.parentElement;
        // La lista del ticket es el primer contenedor con scroll propio hacia arriba del renglón
        while (el && el !== document.body) {
          const oy = getComputedStyle(el).overflowY;
          if (oy === 'auto' || oy === 'scroll') {
            if (el.scrollHeight > el.clientHeight + 1) return;
            break;
          }
          el = el.parentElement;
        }
      }
      e.preventDefault(); // que no se mueva la lista del ticket mientras tanto
      acc += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY; // touchpads mandan pasitos chicos
      if (Math.abs(acc) < 40) return;
      const dir: 1 | -1 = acc < 0 ? 1 : -1;
      acc = 0;
      qtyWheelRef.current(box.dataset.qtyRow!, dir);
      bumpNumber(box.querySelector('[data-qty-num]'), dir);
      markLearned('rueda');
      tourAction('qtyWheel');
    };
    initLearned();
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);

  const handleAddPromoToCart = (promo: any) => {
    if (promo.type === 'FIXED_COMBO' && promo.products && promo.products.length > 0) {
      // Group products by groupId
      const groupMap = new Map<string, any[]>();
      promo.products.forEach((pp: any, idx: number) => {
        const gId = pp.groupId || `single_${pp.productId}_${idx}`;
        if (!groupMap.has(gId)) groupMap.set(gId, []);
        groupMap.get(gId)!.push(pp);
      });

      const groups = Array.from(groupMap.entries());
      const hasMultiChoice = groups.some(([_, items]) => items.length > 1);

      if (hasMultiChoice) {
        // Initialize default selections (first item of each group)
        const initialSelections: { [groupId: string]: string } = {};
        groups.forEach(([gId, items]) => {
          initialSelections[gId] = items[0].productId;
        });
        setSelectedComboVariants(initialSelections);
        setComboVariantModalPromo(promo);
        return;
      }
    }

    addPromoToCart(promo, cachedProducts);
  };

  const formatPrice = (price: number) => {
    const rounded = Math.round((Number(price) || 0) * 100) / 100;
    return new Intl.NumberFormat('es-AR', { 
      style: 'currency', 
      currency: 'ARS', 
      // Con decimales se muestran siempre los dos (3.564,60), como en modpresup
      minimumFractionDigits: rounded % 1 === 0 ? 0 : 2,
      maximumFractionDigits: rounded % 1 === 0 ? 0 : 2
    }).format(rounded);
  };

  // Stock legible de un vistazo: punto de color + texto ("Sin stock", "Quedan 3", "Stock 24").
  // En negativo no se muestra nada: muchos comercios no controlan stock y van quedando en negativo.
  // Las tarjetas nunca se opacan por el stock.
  const formatStockBadge = (stock: number, unlimitedStock?: boolean, pieceSize?: number, unit?: string) => {
    if (unlimitedStock) return null;
    const num = Number(stock) || 0;
    if (num === 0) return { text: 'Sin stock', dot: 'bg-red-500', tone: 'text-red-600 dark:text-red-400' };
    if (num < 0) return null;
    const plenty = num > 5;
    let formatted: string;
    // Ferretería: si el producto se vende por pieza madre (rollo/barra), mostrar
    // "N piezas + sobrante" en vez del número crudo, para saber cuándo abrir una nueva.
    if (isHardwareStore && pieceSize && pieceSize > 0) {
      const fullPieces = Math.floor(num / pieceSize);
      const remainder = num % pieceSize;
      const unitLabel = unit === 'MT' ? 'm' : unit === 'KG' ? 'kg' : unit === 'L' ? 'L' : '';
      formatted = remainder > 0.001
        ? `${fullPieces}pz+${parseFloat(remainder.toFixed(2))}${unitLabel}`
        : `${fullPieces}pz`;
    } else if (unit === 'KG') {
      formatted = `${num.toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg`;
    } else if (Math.abs(num) >= 10000) {
      formatted = (num / 1000).toFixed(1).replace('.0', '') + 'k';
    } else {
      formatted = Math.round(num).toLocaleString('es-AR');
    }

    return plenty
      ? { text: `Stock ${formatted}`, dot: 'bg-emerald-500', tone: 'text-slate-700 dark:text-slate-200' }
      : { text: `Quedan ${formatted}`, dot: 'bg-amber-500', tone: 'text-amber-700 dark:text-amber-400' };
  };
  // Distribuidora: el stock se ve siempre (al tomar un pedido hay que saber si alcanza), con los bultos
  const stockBadgeOf = (product: any) => {
    const low = formatStockBadge(product.stock, product.unlimitedStock, product.pieceSize, product.unit);
    const num = Number(product.stock) || 0;
    if (!sellsByPack || product.unlimitedStock || num <= 5) return low;
    const size = Math.round(Number(product.unitsPerPack) || 1);
    const packs = size > 1 && num >= size ? ` · ${Math.floor(num / size).toLocaleString('es-AR')} b.` : '';
    return { text: `Stock ${Math.round(num).toLocaleString('es-AR')}${packs}`, dot: 'bg-emerald-500', tone: 'text-slate-700 dark:text-slate-200' };
  };
  /** Bulto con el precio de este cliente, para el botón de la tarjeta (null si no tiene bulto) */
  const cardPack = (product: any) => {
    if (!sellsByPack || product?.allowCustomPrice || product?._isVariantGroup) return null;
    const pack = packOf(product, true);
    return pack ? packForClient(pack, product, selectedClient) : null;
  };

  const cleanSearchQuery = searchQuery.trim().toLowerCase();
  const cleanSearchQueryNorm = cleanSearchQuery.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
  const filteredPromos = promotions.filter(p => {
    if (!p.isActive) return false;
    if (cleanSearchQuery === '') return showPromosOnly;
    const pNameLower = (p.name || '').toLowerCase();
    const pNameNorm = pNameLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
    return pNameLower.includes(cleanSearchQuery) || pNameNorm.includes(cleanSearchQueryNorm);
  });

  const cartEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll cart to bottom on change
  useEffect(() => {
    cartEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [cart.length]);

  // La línea que se acaba de agregar (o sumar) se marca un instante y queda a la vista
  const prevCartQtyRef = useRef<Map<string, number> | null>(null);
  const [flashCartKey, setFlashCartKey] = useState<string | null>(null);
  /** Descuento a mano de un producto del ticket: qué renglón se está editando y lo escrito */
  const [discEdit, setDiscEdit] = useState<{ key: string; mode: 'PCT' | 'FIXED'; value: string } | null>(null);
  const posDiscountsOn = isPosDiscountsOn();
  const applyDiscEdit = () => {
    if (!discEdit) return;
    const raw = discEdit.value.trim();
    const value = Number(discEdit.mode === 'FIXED' ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(',', '.'));
    if (raw && (!Number.isFinite(value) || value < 0)) { toast.error('Escribí un número'); return; }
    if (discEdit.mode === 'PCT' && value >= 100) { toast.error('El descuento tiene que ser menor al 100%'); return; }
    usePOSStore.getState().setLineDiscount(discEdit.key, value > 0 ? { mode: discEdit.mode, value } : null);
    setDiscEdit(null);
    focusSearch();
  };
  useEffect(() => {
    const prev = prevCartQtyRef.current;
    const next = new Map<string, number>(cart.map((i: any) => [i.cartKey, Number(i.quantity) || 0]));
    prevCartQtyRef.current = next;
    if (!prev) return;
    let changed: string | null = null;
    for (const [k, q] of next) { const p = prev.get(k); if (p === undefined || q > p) changed = k; }
    if (!changed) return;
    const key = changed;
    setFlashCartKey(key);
    requestAnimationFrame(() => {
      document.querySelector(`[data-cart-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' });
    });
    const t = setTimeout(() => setFlashCartKey((k) => (k === key ? null : k)), 650);
    return () => clearTimeout(t);
  }, [cart]);

  // Calculate suggested promo price
  let suggestedPromoPrice = 0;
  if (suggestedPromo) {
    const promo = promotions.find((p: any) => p.id === suggestedPromo.promo.id) || suggestedPromo.promo;
    let originalPrice = 0;
    if (promo.type === 'FIXED_COMBO') {
      const groupMap = new Map<string, any[]>();
      promo.products.forEach((pp: any, idx: number) => {
        const gId = pp.groupId || `single_${pp.productId}_${idx}`;
        if (!groupMap.has(gId)) groupMap.set(gId, []);
        groupMap.get(gId)!.push(pp);
      });
      groupMap.forEach(gItems => {
        const primary = gItems[0];
        const prod = cachedProducts.find((p: any) => p.id === primary.productId);
        originalPrice += (prod ? prod.salePrice : 0) * (primary.quantity || 1);
      });
    } else {
      originalPrice = promo.products.reduce((sum: number, pp: any) => {
        const prod = cachedProducts.find((p: any) => p.id === pp.productId);
        return sum + (prod ? prod.salePrice : 0) * pp.quantity;
      }, 0);
    }

    suggestedPromoPrice = originalPrice;
    if (promo.type === 'FIXED_COMBO') {
      suggestedPromoPrice = promo.fixedPrice ?? originalPrice;
    } else if (promo.type === 'DISCOUNT_PERCENT') {
      suggestedPromoPrice = originalPrice * (1 - (promo.discountPercentage || 0) / 100);
    } else if (promo.type === 'NX_M') {
      const factor = promo.nValue ? (promo.mValue || 0) / promo.nValue : 1;
      suggestedPromoPrice = originalPrice * factor;
    }
  }

  const MotionDiv = (perfMode ? 'div' : motion.div) as any;

  // Barra superior: las utilidades (derecha) miden lo mismo que el panel del ticket
  // y los botones de acción ocupan el resto. Si no entran, pasan a nombres cortos
  // (modo 1) y después a solo ícono con tooltip (modo 2). Se mide solo cuando cambia
  // el tamaño o qué botones hay, nunca en cada render.
  // Ref por callback: si el encabezado se vuelve a montar, el observador se engancha al nodo nuevo
  const [headerActionsEl, setHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const [headerMode, setHeaderMode] = useState<0 | 1 | 2>(0);
  const headerNeedRef = useRef<number[]>([0, 0]);
  const headerKey = `${ordersVisible}|${usesClientOrders}|${canQuote}|${canAcopio}|${!!currentSession}|${newOnlineOrders > 0}|${goOrders.length > 0}`;
  const headerKeyRef = useRef(headerKey);
  useLayoutEffect(() => {
    const el = headerActionsEl;
    if (!el || !el.clientWidth) return;
    if (headerKeyRef.current !== headerKey) {
      // Cambiaron los botones: se vuelve a probar desde los nombres completos
      headerKeyRef.current = headerKey;
      if (headerMode !== 0) { setHeaderMode(0); return; }
    }
    if (headerMode < 2 && el.scrollWidth > el.clientWidth + 1) {
      headerNeedRef.current[headerMode] = el.scrollWidth;
      setHeaderMode((headerMode + 1) as 1 | 2);
    }
  }, [headerMode, headerKey, headerActionsEl]);
  useEffect(() => {
    const el = headerActionsEl;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setHeaderMode((mode) => {
        const w = el.clientWidth;
        if (!w) return mode;
        if (mode > 0 && w >= headerNeedRef.current[mode - 1]) return (mode - 1) as 0 | 1;
        if (mode < 2 && el.scrollWidth > w + 1) {
          headerNeedRef.current[mode] = el.scrollWidth;
          return (mode + 1) as 1 | 2;
        }
        return mode;
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [headerActionsEl]);
  const hdrBtn = 'flex-auto group relative hidden md:flex shrink-0 min-w-10 items-center justify-center gap-1.5 h-10 px-3 rounded-xl font-semibold text-[13px] tracking-[-0.01em] transition-all active:scale-95 hover:-translate-y-px shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(15,23,42,0.18)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_5px_12px_-5px_rgba(15,23,42,0.45)] whitespace-nowrap border border-transparent text-white cursor-pointer';
  // El tooltip no ocupa lugar hasta el hover, así no altera la medición
  const hdrTip = 'hidden md:group-hover:block pointer-events-none absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-slate-950 text-white dark:bg-white dark:text-slate-900 text-[11px] font-semibold px-2 py-1 rounded-md shadow-lg z-50 whitespace-nowrap';
  const hdrKey = 'inline-flex items-center text-[10px] font-bold px-1.5 py-[3px] rounded-md ml-0.5 leading-none';
  const hdrLabel = (full: string, short: string) => (headerMode === 2 ? null : <span>{headerMode === 0 ? full : short}</span>);

  return (
    <>
      <div className="flex flex-col h-full gap-3 overflow-hidden">
        {/* Pending Arqueo Notification Banner */}
        {pendingArqueos.length > 0 && (
          <motion.div 
            initial={{ opacity: 0, y: -10 }} 
            animate={{ opacity: 1, y: 0 }}
            className="bg-amber-50 border border-amber-200/80 rounded-2xl p-4 shrink-0 shadow-md flex flex-col sm:flex-row items-center justify-between gap-4 relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/5 rounded-full blur-2xl pointer-events-none" />
            <div className="flex items-center gap-3.5 relative z-10 w-full sm:w-auto">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold text-sm shrink-0">
                ⚠️
              </div>
              <div>
                <h4 className="text-sm font-bold text-amber-900 tracking-tight leading-none">Tienes arqueos de caja pendientes</h4>
                <p className="text-[11px] text-amber-700 font-semibold mt-1.5 leading-relaxed">
                  Tus turnos anteriores en {pendingArqueos.map(p => `"${p.terminalName}" (cerrado el ${new Date(p.closedAt).toLocaleString('es-AR')})`).join(', ')} aún no tienen el conteo de caja.
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                // Si en ese turno se había elegido el Cierre Z, se retoma como Z (no como un X)
                setSessionToArqueo(pendingArqueos[0]);
                setGenerateZAfterArqueo(arqueoWantsZ(pendingArqueos[0].id));
                setShowCierre(true);
              }}
              className="w-full sm:w-auto px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-extrabold rounded-xl text-xs uppercase tracking-wider shadow-sm transition-all active:scale-95 cursor-pointer z-10 whitespace-nowrap"
            >
              {arqueoWantsZ(pendingArqueos[0].id) ? 'Seguir con el Cierre Z' : 'Completar Arqueo Pendiente'}
            </button>
            {pendingArqueos.length === 1 && !arqueoWantsZ(pendingArqueos[0].id) && (
              <button
                onClick={() => {
                  setSessionToArqueo(pendingArqueos[0]);
                  setGenerateZAfterArqueo(true);
                  setShowCierre(true);
                }}
                className="w-full sm:w-auto px-5 py-2.5 bg-white border border-amber-300 hover:bg-amber-100 text-amber-800 font-extrabold rounded-xl text-xs uppercase tracking-wider transition-all active:scale-95 cursor-pointer z-10 whitespace-nowrap"
              >
                Arqueo y Cierre Z
              </button>
            )}
          </motion.div>
        )}

        {/* TOP: Quick Actions Bar */}
        <div className="pos-header font-sans relative z-30 flex flex-nowrap items-center gap-3 md:gap-4 shrink-0 w-full">
          <div ref={setHeaderActionsEl} className="flex-1 min-w-0 flex flex-nowrap items-center gap-2 overflow-x-auto md:overflow-visible scrollbar-hide pb-1.5 md:pb-0">
          {/* 1. Estado Caja */}
          <button
            data-tour="pos-caja"
            onClick={() => { if (currentSession) setShowCajaInfo(true); else if (sessionChecked) setShowAbrirCaja(true); }}
            className={`flex-auto group relative shrink-0 min-w-10 h-10 flex items-center justify-center gap-1.5 px-3 rounded-xl font-bold text-[13px] tracking-[-0.01em] transition-all active:scale-95 shadow-2xs border whitespace-nowrap ${
              currentSession
                ? 'bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white border-transparent'
                : !sessionChecked ? 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
            }`}
          >
            <HeaderIcon tone={currentSession ? 'bg-white/15' : 'bg-amber-200/70'}><IconCaja className={`w-[17px] h-[17px] ${currentSession ? 'text-white' : 'text-amber-700'}`} /></HeaderIcon>
            <span className="flex items-center gap-1.5">
              {/* En móvil el rótulo vuelve: es el único botón visible y "Abrir Caja" es la acción a leer */}
              <span className={headerMode === 2 ? 'inline md:hidden' : 'inline'}>{currentSession || !sessionChecked ? 'Caja' : 'Abrir Caja'}</span>
              {currentSession && <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 ring-2 ring-emerald-400/40" />}
            </span>
            {headerMode === 2 && <span className={hdrTip}>{currentSession ? 'Caja abierta [F8]' : 'Abrir caja [F8]'}</span>}
            {headerMode === 0 && <span className={`hidden md:inline-flex ${hdrKey} ${currentSession ? 'bg-black/25 text-white/90' : 'bg-amber-200/70 text-amber-900'}`}>F8</span>}
          </button>

          {/* Mobile hamburger menu trigger */}
          <button
            onClick={() => setShowMobileMenu(true)}
            className="md:hidden w-10 h-10 flex items-center justify-center rounded-xl bg-white dark:bg-slate-850 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition-all active:scale-95 shadow-xs shrink-0"
          >
            <Menu strokeWidth={2.25} className="w-5 h-5" />
          </button>

          {/* Cuentas Corrientes */}
          <button data-tour="pos-ctacte" onClick={() => { if (currentSession) setShowCobroCtaCte(true); else toast.error('No hay caja abierta'); }} className={`${hdrBtn} bg-indigo-600 hover:bg-indigo-700`}>
            <HeaderIcon><IconCuentas /></HeaderIcon>
            {hdrLabel('Cuentas Corrientes', 'Ctas. Ctes.')}
            {headerMode !== 0 && <span className={hdrTip}>Cuentas Corrientes [F5]</span>}
            {headerMode === 0 && <span className={`${hdrKey} bg-black/25 text-white/90`}>F5</span>}
          </button>

          {/* Historial */}
          <button data-tour="pos-historial" onClick={() => setShowHistorial(true)} className={`${hdrBtn} bg-violet-600 hover:bg-violet-700`}>
            <HeaderIcon><IconHistorial /></HeaderIcon>
            {hdrLabel('Historial', 'Historial')}
            {headerMode !== 0 && <span className={hdrTip}>Historial [F6]</span>}
            {headerMode === 0 && <span className={`${hdrKey} bg-black/25 text-white/90`}>F6</span>}
          </button>

          {/* Gastos */}
          <button data-tour="pos-gastos" onClick={() => { if (currentSession) setShowGastos(true); else toast.error('No hay caja abierta'); }} className={`${hdrBtn} bg-emerald-700 hover:bg-emerald-800`}>
            <HeaderIcon><IconGastos /></HeaderIcon>
            {hdrLabel('Gastos', 'Gastos')}
            {headerMode !== 0 && <span className={hdrTip}>Gastos [F7]</span>}
            {headerMode === 0 && <span className={`${hdrKey} bg-black/25 text-white/90`}>F7</span>}
          </button>

          {/* Proveedores */}
          <button data-tour="pos-proveedores" onClick={() => setShowProveedores(true)} className={`${hdrBtn} bg-blue-600 hover:bg-blue-700`}>
            <HeaderIcon><IconProveedores /></HeaderIcon>
            {hdrLabel('Proveedores', 'Proveedores')}
            {headerMode !== 0 && <span className={hdrTip}>Proveedores [F9]</span>}
            {headerMode === 0 && <span className={`${hdrKey} bg-black/25 text-white/90`}>F9</span>}
          </button>

          {/* Distribuidora: los pedidos que toman los vendedores */}
                    {usesPreorders && workRole !== 'CHOFER' && (
            <button onClick={() => navigate('/preventa')} className={`${hdrBtn} bg-sky-600 hover:bg-sky-700`}>
              <HeaderIcon><IconLista /></HeaderIcon>
              {hdrLabel('Preventa', 'Preventa')}
              {headerMode !== 0 && <span className={hdrTip}>Pedidos de preventa</span>}
            </button>
          )}

          {/* Restaurante: las mesas abiertas */}
          {usesTables && (
            <button onClick={() => navigate('/salon')} className={`${hdrBtn} pos-btn-salon bg-amber-600 hover:bg-amber-700`}>
              <HeaderIcon><IconLista /></HeaderIcon>
              {hdrLabel('Salón', 'Salón')}
              {headerMode !== 0 && <span className={hdrTip}>Mesas y pedidos</span>}
            </button>
          )}

          {/* Encargos en la caja: se prende o se apaga en Configuración → Rubros y funciones */}
          {usesClientOrders && (
            <button onClick={() => setShowClientOrders(true)} className={`${hdrBtn} bg-orange-600 hover:bg-orange-700`}>
              <HeaderIcon><IconLista /></HeaderIcon>
              {hdrLabel('Encargos', 'Encargos')}
              {headerMode !== 0 && <span className={hdrTip}>Encargos de clientes</span>}
            </button>
          )}

          {/* Pedidos online: solo si el comercio tiene la tienda online publicada */}
          {ordersVisible && (
            <button onClick={() => setShowOnlineOrders(true)} className={`${hdrBtn} bg-rose-600 hover:bg-rose-700`}>
              <HeaderIcon><IconPedidos /></HeaderIcon>
              {hdrLabel('Pedidos', 'Pedidos')}
              {newOnlineOrders > 0 && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-orange-200 text-orange-900 text-[11px] font-bold flex items-center justify-center animate-pulse">{newOnlineOrders}</span>
              )}
              {headerMode === 2 && <span className={hdrTip}>Pedidos online</span>}
            </button>
          )}

          {/* GO Delivery: pedidos en curso (el repartidor viene a comprar al mostrador). Solo el logo
              (ya dice "GO!") y cuántos hay, en rojo con una onda suave (.go-badge en index.css) */}
          {goOrders.length > 0 && (
            <button onClick={() => setShowGoOrders(true)} title="Pedidos de GO" aria-label="Pedidos de GO" className={`${hdrBtn} bg-[#0b0b0c] hover:bg-black`}>
              <GoMark size={26} />
              <span className="go-badge min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center">{goOrders.length}</span>
              {headerMode === 2 && <span className={hdrTip}>Pedidos de GO</span>}
            </button>
          )}

          {/* Presupuestos (Solo Ferretería) */}
          {canQuote && (
            <button
              data-tour="pos-presupuestos" onClick={() => setShowQuotesList(true)}
              className={`${hdrBtn} bg-orange-600 hover:bg-orange-700`}
            >
              <HeaderIcon><IconPresupuesto /></HeaderIcon>
              <span className={hdrTip}>Presupuestos</span>
            </button>
          )}

          {/* Acopios (Solo Ferretería) */}
          {canAcopio && (
            <button
              data-tour="pos-acopios" onClick={() => setShowAcopios(true)}
              className={`${hdrBtn} bg-teal-600 hover:bg-teal-700`}
            >
              <HeaderIcon><IconAcopio /></HeaderIcon>
              <span className={hdrTip}>Acopios</span>
            </button>
          )}
          </div>

          {/* Utilidades: siempre del mismo ancho que el panel del ticket (abajo a la derecha,
              mismos md/lg/xl) y con el mismo espacio a la izquierda, así ambos bloques
              arrancan en la misma línea vertical. Los botones de acción se adaptan al resto. */}
          <div className="hidden md:flex items-center justify-between gap-0.5 h-10 p-1 rounded-xl bg-white dark:bg-slate-850 border border-slate-250 dark:border-slate-750 shadow-2xs shrink-0 md:w-[350px] lg:w-[400px] xl:w-[480px]">
            {/* Quién cobra (F10: su contraseña), con el nombre entero siempre que entre, y al lado cerrar sesión:
                tiene que estar a un clic, se usa en cada cambio de turno */}
            <div className="flex items-center min-w-0">
              <button
                data-tour="pos-usuario"
                onClick={openProfile}
                className="flex items-center gap-2 h-8 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors active:scale-95 cursor-pointer min-w-0 pl-1 pr-1.5"
                title={`Cobrando: ${user?.fullName || user?.username || 'Usuario'} [F10]`}
              >
                <span className="w-6 h-6 rounded-md bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  {(user?.fullName || user?.username || 'U')[0].toUpperCase()}
                </span>
                <span className="min-w-0 truncate text-[13px] font-semibold">{user?.fullName || user?.username || 'Usuario'}</span>
              </button>
              <button
                data-tour="pos-logout"
                onClick={() => logout()}
                className="flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-slate-300 transition-colors active:scale-95 cursor-pointer shrink-0 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
              >
                <LogOut strokeWidth={2.5} className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
            <span className="hidden xl:block w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1 shrink-0" />

            {/* Reloj en tiempo real de la PC */}
            {/* En ventanas angostas no va: el lugar es para el nombre de quien cobra */}
            <div className="hidden xl:flex items-center gap-1.5 px-1 xl:px-2 text-slate-700 dark:text-slate-200 select-none whitespace-nowrap" title="Hora local del sistema">
              <Clock strokeWidth={2.5} className="hidden 2xl:block w-4 h-4 text-slate-400" />
              <span className="text-[13px] font-bold tabular-nums">{currentTime}</span>
            </div>

            <span className="hidden xl:block w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1 shrink-0" />

            {/* Versión nueva descargada: aviso discreto, no interrumpe */}
            <NotificationBell atTill />
            <UpdateBadge />

            {/* Ayuda en la barra: flotante se escondía cuando tenía un producto debajo */}
            <HelpMenu pathname="/pos" placement="header" iconOnly />

            <button
              data-tour="pos-pantalla"
              onClick={() => toggleFullscreen()}
              className="flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors active:scale-95 cursor-pointer shrink-0"
              title="Pantalla completa [F11]"
              aria-label="Pantalla completa"
            >
              <Maximize2 strokeWidth={2.5} className="w-4 h-4" />
            </button>

            {/* Lo que se usa cada tanto, junto en un solo botón */}
            <BarMenu
              tour="pos-mas"
              title="Más opciones"
              className="group relative flex items-center justify-center gap-1.5 h-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors active:scale-95 cursor-pointer shrink-0 w-8"
              items={[
                { icon: Search, label: 'Buscar acciones', keys: 'Ctrl K', onClick: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })) },
                { icon: Smartphone, label: 'Conectar celular', onClick: handleOpenCellularModal },
                { icon: theme === 'light' ? Moon : Sun, label: theme === 'light' ? 'Modo oscuro' : 'Modo claro', onClick: () => setTheme(theme === 'light' ? 'dark' : 'light') },
              ]}
            >
              <MoreHorizontal strokeWidth={2.5} className="w-[18px] h-[18px]" />
            </BarMenu>

            {/* Panel de administración (F12) */}
            <button
              data-tour="pos-admin"
              onClick={() => {
                if (isAdmin) {
                  navigate('/dashboard');
                } else {
                  setShowAdminPrompt(true);
                }
              }}
              className="group relative flex items-center justify-center w-8 h-8 ml-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white transition-colors active:scale-95 cursor-pointer shrink-0"
              title="Panel de administración [F12]"
            >
              <Settings strokeWidth={2.5} className="w-4 h-4" />
            </button>

            {/* Marca Ventra (en ventanas angostas no va: el lugar es para el nombre de quien cobra) */}
            <div className="keep-style hidden xl:flex items-center pl-1.5 xl:pl-2.5 ml-1 border-l border-slate-200 dark:border-slate-800 shrink-0 select-none">
              <MangoLogo className="w-8 h-8" />
            </div>
            </div>
          </div>
        </div>

        <div data-tour="pos-area" className="flex-1 flex flex-col md:flex-row gap-3 md:gap-4 overflow-hidden relative">
          {currentSession ? (
            <>
              {/* LEFT: Products Panel */}
              <div data-tour="pos-products" className={`flex-1 min-w-0 pos-main-panel rounded-2xl flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm ${activeMobileTab === 'products' ? 'flex' : 'hidden md:flex'}`}>
            <div className="px-4 py-3 flex items-center gap-2.5 bg-white dark:bg-slate-900 z-10 border-b border-slate-200 dark:border-slate-800">
              <div data-tour="pos-search" className="flex-1 relative flex items-center">
                <Search className="absolute left-3.5 w-4 h-4 text-rose-500/70 dark:text-rose-400/70 pointer-events-none" />
                <input ref={searchRef} type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value.toUpperCase())} onKeyDown={handleBarcodeSearch} placeholder="Buscar por nombre o código de barra..." className="w-full bg-slate-50/70 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-9 h-10 text-xs sm:text-sm font-medium focus:bg-white dark:focus:bg-slate-900 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/15 outline-none text-slate-900 dark:text-white transition-all placeholder:text-slate-400 placeholder:font-normal" id="pos-search" autoFocus autoComplete="off" />
                {searchQuery && <button onClick={() => setSearchQuery('')} className="absolute right-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"><X className="w-4 h-4" /></button>}
              </div>
              {/* Venta rápida (F1 o código "1") */}
              <button
                data-tour="pos-rapida"
                onClick={() => setShowQuickSale(true)}
                title="Venta rápida: productos sin código [F1]"
                className="group h-10 pl-3 pr-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[13px] font-semibold flex items-center gap-1.5 shrink-0 transition-all active:scale-95 cursor-pointer"
              >
                <QuickSaleIcon className="w-[18px] h-[18px]" />
                <span className="hidden sm:inline">Venta rápida</span>
                <kbd className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-white dark:bg-rose-900/60 border border-rose-200 dark:border-rose-700 leading-none">F1</kbd>
              </button>
              {/* Calculadora (replaces old refresh button) */}
              <button 
                data-tour="pos-calculadora" onClick={() => setShowCalculator(true)} 
                className="group relative w-10 h-10 rounded-xl bg-white dark:bg-slate-850 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:border-emerald-300 dark:hover:border-emerald-800 text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-all active:scale-95 border border-slate-250 dark:border-slate-750 shadow-2xs flex items-center justify-center shrink-0 cursor-pointer" 
                title="Calculadora [F3]"
              >
                <Calculator strokeWidth={2.4} className="w-4.5 h-4.5 group-hover:scale-110 transition-transform text-emerald-600 dark:text-emerald-400" />
                <span className="pointer-events-none absolute -bottom-8 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity duration-150 bg-slate-950 text-white dark:bg-white dark:text-slate-900 text-[10.5px] font-mono font-black px-2 py-0.5 rounded-md shadow-2xl z-50 whitespace-nowrap border border-slate-700 dark:border-slate-300">
                  Calculadora [F3]
                </span>
              </button>
              <button 
                data-tour="pos-vista" onClick={() => {
                  const nextMode = productViewMode === 'grid' ? 'list' : 'grid';
                  setProductViewMode(nextMode);
                  localStorage.setItem('pos_product_view_mode', nextMode);
                }} 
                className="w-10 h-10 rounded-xl bg-white dark:bg-slate-850 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-all active:scale-95 border border-slate-250 dark:border-slate-750 shadow-2xs flex items-center justify-center shrink-0 cursor-pointer" 
                title={productViewMode === 'grid' ? "Ver como Lista" : "Ver como Cuadrícula"}
              >
                {productViewMode === 'grid' ? <List strokeWidth={2.4} className="w-4 h-4" /> : <Grid strokeWidth={2.4} className="w-4 h-4" />}
              </button>
              <button
                data-tour="pos-devolucion" onClick={() => { setShowReturnModal(true); setReturnProductSelected(null); setReturnSearchQuery(''); setReturnQty(1); }}
                className="h-10 px-3.5 rounded-xl bg-white dark:bg-slate-850 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/30 dark:hover:text-rose-300 text-slate-700 dark:text-slate-200 transition-all active:scale-95 border border-slate-250 dark:border-slate-750 flex items-center gap-1.5 font-semibold text-xs cursor-pointer shrink-0 shadow-2xs"
                title="Registrar Devolución de Producto"
              >
                <CornerUpLeft strokeWidth={2.4} className="w-4 h-4 text-rose-500 dark:text-rose-400" /> Devolución
              </button>
            </div>

            {/* Categories horizontal bar: los rubros scrollean, el botón de "todos" queda siempre fijo */}
            {(hasActivePromos || visibleCategories.length > 0 || usableCategories.length > 0) && (
            <div className={`px-4 ${gastro ? 'py-3 bg-amber-50/40 dark:bg-slate-900/70' : 'py-2.5 bg-slate-50/70 dark:bg-slate-900/70'} flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 shrink-0`}>
            <ScrollRow data-tour="pos-categorias">
              <button
                onClick={() => { setSelectedCategory(null); setShowPromosOnly(false); }}
                className={catCls + (!selectedCategory && !showPromosOnly ? catOn : catOff)}
              >
                {gastro && <span aria-hidden>🍽️</span>}{gastro ? 'Toda la carta' : 'Todos'}
              </button>
              
              {hasActivePromos && (
              <button
                onClick={() => { setShowPromosOnly(true); setSelectedCategory(null); }}
                className={`px-3.5 py-1.5 rounded-xl text-xs whitespace-nowrap transition-all active:scale-95 flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  showPromosOnly 
                    ? 'bg-teal-700 text-white dark:bg-teal-600 dark:text-white font-bold shadow-xs border border-teal-700 dark:border-teal-600 ring-1 ring-teal-700/15'
                    : 'bg-white dark:bg-slate-850 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-250 font-medium border border-slate-250 dark:border-slate-750 shadow-2xs'
                }`}
              >
                <Tag className="w-3.5 h-3.5 text-amber-500" /> Promos
              </button>
              )}

              {visibleCategories.map((cat) => {
                const isSelected = selectedCategory === cat.id;
                return (
                  <button 
                    key={cat.id} 
                    onClick={() => { setSelectedCategory(cat.id); setShowPromosOnly(false); }}
                    className={catCls + (isSelected ? catOn : catOff)}
                  >
                    {gastro && <span aria-hidden>{foodEmoji(cat.name)}</span>}{cat.name}
                  </button>
                );
              })}

            </ScrollRow>

              {usableCategories.length > visibleCategories.length && (
                <button
                  onClick={() => setShowCategoryPicker(true)}
                  className="px-3 sm:px-3.5 py-1.5 rounded-xl text-xs whitespace-nowrap transition-all active:scale-95 flex items-center gap-1.5 shrink-0 cursor-pointer bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-800 dark:text-teal-300 font-bold border border-teal-300 dark:border-teal-800 shadow-2xs"
                  title="Ver todos los rubros"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Todos los rubros</span> ({usableCategories.length})
                </button>
              )}
            </div>
            )}

            <div className="flex-1 overflow-y-auto px-5 pb-6 pt-4 custom-scrollbar bg-slate-100/70 dark:bg-slate-950/40">
              {!currentSession ? (
                <div className="flex flex-col items-center justify-center h-full text-center max-w-md mx-auto py-8">
                  <MotionDiv {...(perfMode ? {} : { initial: { scale: 0.95, opacity: 0 }, animate: { scale: 1, opacity: 1 } })} className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl p-8 shadow-2xl w-full text-slate-800 dark:text-slate-200">
                    <div className="w-16 h-16 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto mb-5 border border-rose-500/20">
                      <Lock className="w-8 h-8" />
                    </div>
                    
                    <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 tracking-tight mb-1">Apertura de Caja</h3>
                    <p className="text-slate-700 dark:text-slate-400 text-xs font-semibold max-w-[280px] mx-auto mb-6 leading-relaxed">Iniciá tu turno en el Punto de Venta completando los datos de la terminal.</p>
                    
                    <div className="space-y-4 text-left">
                      <div>
                        <label className="block text-[9px] font-bold text-rose-600 uppercase tracking-widest mb-1.5 ml-1">Nombre de Terminal</label>
                        <div className="relative">
                          <Monitor className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-600 dark:text-slate-400" />
                          <input 
                            type="text" 
                            value={terminalName} 
                            readOnly
                            className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-400 dark:border-slate-600 rounded-2xl pl-11 pr-4 py-2.5 text-sm font-bold text-slate-700 dark:text-slate-300 outline-none select-none cursor-not-allowed transition-all" 
                            placeholder="Terminal 1" 
                          />
                        </div>
                        <p className="text-[9.5px] text-slate-600 font-semibold mt-2 ml-1 leading-relaxed">
                          🔒 El nombre de la terminal se autodetecta por hardware para prevenir modificaciones no autorizadas.
                        </p>
                      </div>

                      <div className="p-4 rounded-xl bg-rose-50/50 dark:bg-rose-900/20 border border-rose-100/50 dark:border-rose-800/30 flex items-start gap-2.5">
                        <span className="text-sm mt-0.5">🖥️</span>
                        <p className="text-[10px] text-rose-750 dark:text-rose-300 font-semibold leading-relaxed">
                          El fondo fijo que queda en el cajón no se registra: la caja cuenta solo las ventas y los movimientos de este turno.
                        </p>
                      </div>

                      <button 
                        onClick={handleOpenCaja} 
                        disabled={isOpeningCaja}
                        className="w-full btn-primary bg-rose-600 hover:bg-rose-700 text-white h-12 text-sm rounded-2xl shadow-lg shadow-rose-500/20 font-bold uppercase tracking-wider flex items-center justify-center gap-2 mt-6 cursor-pointer"
                      >
                        {isOpeningCaja ? (
                          <>
                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            <span>Abriendo Caja...</span>
                          </>
                        ) : (
                          <>
                            <Unlock className="w-4 h-4" />
                            <span>Abrir Caja e Iniciar Turno</span>
                          </>
                        )}
                      </button>
                    </div>
                  </MotionDiv>
                </div>
              ) : (displayedProducts.length === 0 && !showPromosOnly) ? (
                <div className="flex flex-col items-center justify-center h-full text-center py-20">
                  <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center mb-4"><Package className="w-8 h-8 text-slate-350" /></div>
                  <p className="text-slate-600 font-bold">No se encontraron productos.</p>
                </div>
              ) : (
                <div className={productViewMode === 'grid' 
                  ? "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4 gap-3"
                  : "flex flex-col gap-2"
                }>
                  <AnimatePresence>
                    {/* Display Promos if active or if searched */}
                    {(showPromosOnly || cleanSearchQuery !== '') && filteredPromos.map((promo, comboIndex) => {
                      // Calculate list total price for visual Crossed-out design
                      const originalPrice = promo.products.reduce((sum: number, pp: any) => {
                        const prod = pp.product || cachedProducts.find((p: any) => p.id === pp.productId);
                        return sum + (prod ? prod.salePrice : 0) * pp.quantity;
                      }, 0);

                      let finalPrice = 0;
                      if (promo.type === 'FIXED_COMBO') finalPrice = promo.fixedPrice || 0;
                      else if (promo.type === 'DISCOUNT_PERCENT') finalPrice = originalPrice * (1 - (promo.discountPercentage || 0) / 100);
                      else if (promo.type === 'NX_M') finalPrice = originalPrice * ((promo.mValue || 1) / (promo.nValue || 1));

                      const savings = originalPrice > finalPrice ? originalPrice - finalPrice : 0;
                      const isComboSelected = selectedProductIndex === comboIndex;

                      return (
                        <button
                          id={`product-btn-${comboIndex}`}
                          key={promo.id}
                          onClick={() => handleAddPromoToCart(promo)}
                          className={productViewMode === 'grid'
                            ? `group bg-teal-800 dark:bg-teal-900 border rounded-2xl p-4 text-left shadow-md hover:shadow-xl hover:scale-[1.02] transition-all active:scale-[0.98] relative overflow-hidden flex flex-col justify-between min-h-[170px] cursor-pointer ${isComboSelected ? 'border-2 border-rose-400 ring-2 ring-rose-400/30' : 'border-teal-700/70 hover:border-rose-400/80 dark:border-teal-700/70 dark:hover:border-rose-400/80'}`
                            : `group bg-teal-800 dark:bg-teal-900 border rounded-2xl p-3.5 text-left shadow-sm hover:shadow-md transition-all active:scale-[0.99] flex items-center justify-between gap-4 cursor-pointer ${isComboSelected ? 'border-2 border-rose-400 ring-2 ring-rose-400/30' : 'border-teal-700/70 hover:border-rose-400/80 dark:border-teal-700/70'}`
                          }
                        >
                          
                          {productViewMode === 'grid' ? (
                            <>
                              <div>
                                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[9px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-lg uppercase tracking-wider leading-none">
                                      {promo.type === 'NX_M' ? `${promo.nValue}x${promo.mValue}` : 'COMBO'}
                                    </span>
                                    {promo.forTrade && (
                                      <span className="text-[9px] font-black bg-amber-400/20 text-amber-200 border border-amber-400/40 px-1.5 py-0.5 rounded-md uppercase tracking-wider leading-none">
                                        {usesDelivery ? 'Mayorista' : 'Gremio'}
                                      </span>
                                    )}
                                    {promo.code && (
                                      <span className="text-[9px] font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700 px-1.5 py-0.5 rounded-md leading-none">
                                        CÓD: {promo.code}
                                      </span>
                                    )}
                                  </div>
                                  
                                  {savings > 0 ? (
                                    <span className="text-[9px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded-md uppercase tracking-wide leading-none">
                                      AHORRÁ {formatPrice(savings)}
                                    </span>
                                  ) : promo.type === 'DISCOUNT_PERCENT' ? (
                                    <span className="text-[9px] font-extrabold bg-rose-500/20 text-rose-300 border border-rose-500/30 px-1.5 py-0.5 rounded-md uppercase tracking-wide leading-none">
                                      -{promo.discountPercentage}% OFF
                                    </span>
                                  ) : null}
                                </div>
                                
                                <h3 className="text-xs sm:text-sm font-black text-white group-hover:text-rose-200 transition-colors line-clamp-2 leading-snug tracking-tight mb-2">
                                  {promo.name}
                                </h3>
                              </div>

                              <div className="mt-auto pt-2">
                                <div className="w-full border-t border-dashed border-slate-700/80 mb-2.5" />
                                
                                <div className="flex items-end justify-between">
                                  <div>
                                    {originalPrice > finalPrice && originalPrice > 0 && (
                                      <span className="text-[11px] text-emerald-300/90 font-semibold line-through block mb-0.5 leading-none">
                                        {formatPrice(originalPrice)}
                                      </span>
                                    )}
                                    <span className="text-lg font-bold text-white leading-none tracking-[-0.02em]">
                                      {formatPrice(finalPrice)}
                                    </span>
                                  </div>
                                  
                                  <div className="pos-plus w-8 h-8 bg-slate-800 group-hover:bg-rose-500 text-slate-300 group-hover:text-slate-950 border border-slate-700 group-hover:border-rose-400 rounded-xl flex items-center justify-center transition-all duration-200 shadow-sm active:scale-90">
                                    <Plus className="w-4 h-4 stroke-[2.8]" />
                                  </div>
                                </div>
                              </div>
                            </>
                          ) : (
                            /* List View */
                            <>
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[9px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-lg uppercase tracking-wider">
                                    {promo.type === 'NX_M' ? `${promo.nValue}x${promo.mValue}` : 'COMBO'}
                                  </span>
                                  {promo.code && (
                                    <span className="text-[9px] font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700 px-1.5 py-0.5 rounded-md">
                                      CÓD: {promo.code}
                                    </span>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <h3 className="text-xs font-bold text-white group-hover:text-rose-200 transition-colors truncate">
                                    {promo.name}
                                  </h3>
                                  {savings > 0 && (
                                    <span className="text-[9.5px] font-bold text-emerald-400">
                                      Ahorrás {formatPrice(savings)}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-right">
                                  {originalPrice > finalPrice && originalPrice > 0 && (
                                    <span className="text-[11px] text-emerald-300/90 font-semibold line-through block leading-none">
                                      {formatPrice(originalPrice)}
                                    </span>
                                  )}
                                  <span className="text-[15px] font-bold text-white tracking-[-0.02em]">
                                    {formatPrice(finalPrice)}
                                  </span>
                                </div>
                                <div className="pos-plus w-7 h-7 bg-slate-800 group-hover:bg-rose-500 text-slate-300 group-hover:text-slate-950 border border-slate-700 rounded-lg flex items-center justify-center transition-all active:scale-90 shadow-sm">
                                  <Plus className="w-3.5 h-3.5 stroke-[2.8]" />
                                </div>
                              </div>
                            </>
                          )}
                        </button>
                      );
                    })}

                    {!showPromosOnly && displayedProducts.map((product, index) => {
                      const navIndex = getVisibleCombos().length + index;
                      const stockBadge = stockBadgeOf(product);
                      const pack = cardPack(product);
                      // Botón del bulto: <span> porque está dentro del botón de la tarjeta
                      const packBtn = (compact: boolean) => pack && (
                        <span
                          role="button"
                          tabIndex={0}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => { e.stopPropagation(); addPack(product); }}
                          onKeyDown={(e) => {
                            if (e.key !== 'Enter' && e.key !== ' ') return;
                            e.preventDefault();
                            e.stopPropagation();
                            addPack(product);
                          }}
                          title={`Sumar un bulto de ${pack.size} (${formatPrice(pack.price)})`}
                          className={`shrink-0 inline-flex flex-col items-end justify-center rounded-lg border border-teal-700/40 dark:border-teal-500/50 bg-teal-50 hover:bg-teal-700 hover:text-white dark:bg-teal-950/50 dark:hover:bg-teal-600 text-teal-800 dark:text-teal-200 leading-none cursor-pointer transition-colors ${compact ? 'h-7 px-2' : 'h-9 px-2'}`}
                        >
                          <span className="text-[10px] font-semibold">+ Bulto ×{pack.size}</span>
                          <span className={`${compact ? 'text-[11px]' : 'text-[12.5px]'} font-bold tabular-nums mt-0.5`}>{formatPrice(pack.price)}</span>
                        </span>
                      );
                      if (productViewMode === 'grid') {
                        return (
                          <button
                            id={`product-btn-${navIndex}`}
                            key={product.id}
                            onClick={(e) => {
                              handleProductAdd(product, e);
                            }}
                            onPointerDown={(e) => startProductDrag(e, product.name, product.id, (shiftKey) => handleProductAdd(product, { shiftKey } as any))}
                            style={{ contain: 'content', contentVisibility: 'auto' }}
                            title={[product.name, product.barcode || product.sku, product.category?.name].filter(Boolean).join(' · ')}
                            className={`group p-3 text-left transition-[transform,border-color,background-color] duration-fast ease-out-soft active:scale-[0.98] select-none flex flex-col justify-between h-[186px] rounded-xl overflow-hidden ${
                              selectedProductIndex === navIndex
                                // El elegido con las flechas se ve de lejos (borde y anillo marcados)
                                ? 'border-2 border-rose-600 dark:border-rose-400 bg-rose-50 dark:bg-rose-950/40 shadow-md ring-4 ring-rose-500/30'
                                : 'bg-white dark:bg-slate-800/95 border border-slate-200/60 dark:border-slate-700/60 hover:border-slate-300 dark:hover:border-slate-500 hover:-translate-y-0.5 shadow-xs'
                            }`}
                          >
                            {/* Foto de borde a borde, entera (sin recortar). En oscuro va como una ficha: sin la banda blanca, que encandila */}
                            <div className={`-mx-3 -mt-3 mb-1.5 h-[78px] flex-shrink-0 flex items-center justify-center relative overflow-hidden border-b ${gastro && !product.imageUrl ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-100 dark:border-amber-900/40' : product.imageUrl ? 'bg-white dark:bg-[#101318] border-slate-100 dark:border-slate-700/60' : 'bg-slate-50 dark:bg-slate-800 border-slate-100 dark:border-slate-700/60'}`}>
                              {gastro && !product.imageUrl ? (
                                <span className="text-[38px] leading-none select-none transition-transform group-hover:scale-110" aria-hidden>{foodEmoji(product.category?.name || product.name)}</span>
                              ) : product.imageUrl ? (
                                <img
                                  src={product.imageUrl}
                                  alt={product.name}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-contain p-1.5 dark:w-auto dark:max-w-[92%] dark:h-[66px] dark:p-0 dark:rounded-md dark:brightness-[.92] transition-transform duration-fast group-hover:scale-[1.03]"
                                  onError={(e) => {
                                    // Foto rota: queda el recuadro de "sin foto"
                                    const el = e.target as HTMLImageElement;
                                    el.style.display = 'none';
                                    el.parentElement?.classList.replace('bg-white', 'bg-slate-50'); 
                                    el.nextElementSibling?.classList.remove('hidden');
                                  }}
                                />
                              ) : null}
                              {!gastro && (
                                <Package className={`${product.imageUrl ? 'hidden ' : ''}w-7 h-7 text-slate-300 dark:text-slate-600`} strokeWidth={1.5} aria-hidden />
                              )}

                              {(product.location || (product.wholesalePrice && product.wholesaleMinQty)) && (
                                <span className="absolute bottom-1.5 left-1.5 z-10 flex flex-wrap gap-1 max-w-[calc(100%-12px)]">
                                  {product.location && (
                                    <span className="text-[9px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50/95 dark:bg-amber-950/90 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/80 inline-flex items-center gap-1 leading-none truncate">
                                      📍 {product.location}
                                    </span>
                                  )}
                                  {product.wholesalePrice && product.wholesaleMinQty && (
                                    <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/95 dark:bg-emerald-950/90 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/80 inline-flex items-center gap-0.5 leading-none">
                                      x{product.wholesaleMinQty}+ ${product.wholesalePrice}
                                    </span>
                                  )}
                                </span>
                              )}

                              {/* Stock (en negativo no se muestra; en gastronomía se cocina a pedido: tampoco) */}
                              {!gastro && stockBadge && (
                                <span className={`absolute top-2 right-2 z-10 inline-flex items-center gap-1 text-[10.5px] font-semibold px-1.5 py-[3px] rounded-md leading-none bg-white/95 dark:bg-slate-900/90 shadow-xs ring-1 ring-slate-200/80 dark:ring-slate-700 ${stockBadge.tone}`}>
                                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${stockBadge.dot}`} />
                                  {stockBadge.text}
                                </span>
                              )}
                            </div>

                            {/* Nombre y código de barras (la categoría está en el cartelito al pasar el mouse) */}
                            <div className="flex-1 min-w-0">
                              <h3 className="text-[13.5px] sm:text-sm font-semibold text-slate-900 dark:text-white line-clamp-2 leading-tight max-h-[36px] overflow-hidden">
                                {product.name}
                              </h3>
                              {!gastro && (product.barcode || product.sku) && (
                                <p className="mt-1 text-[11px] font-mono font-medium text-slate-400 dark:text-slate-500 leading-none truncate">
                                  {product.barcode || product.sku}
                                </p>
                              )}
                            </div>

                            {/* Bottom: Price & Add Button */}
                            <div className="mt-auto pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                              <span className={`${pack ? 'text-[19px]' : 'text-[22px]'} leading-none tabular-nums font-bold text-slate-900 dark:text-white tracking-[-0.02em] min-w-0`} title={pack ? `Precio por unidad: tocá la tarjeta para sumar una unidad${cardTitle(product) ? ` · ${cardTitle(product)}` : ''}` : cardTitle(product)}>
                                {formatPrice(cardPrice(product))}
                                {pack && <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 tracking-normal mt-0.5">la unidad</span>}
                              </span>

                              {pack ? packBtn(false) : <div className="flex items-center gap-1.5">
                                {/* No puede ser <button>: está dentro del botón de la tarjeta */}
                                {canSubstitute && product.stock <= 0 && !product.unlimitedStock && (
                                  <span
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSubstituteProduct(product);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key !== 'Enter' && e.key !== ' ') return;
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setSubstituteProduct(product);
                                    }}
                                    className="w-8 h-8 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 flex items-center justify-center shadow-2xs transition-all cursor-pointer shrink-0"
                                    title="Ver productos sustitutos disponibles"
                                  >
                                    <Shuffle className="w-4 h-4 stroke-[2.5]" />
                                  </span>
                                )}
                                <div className="pos-plus w-8 h-8 bg-teal-700 text-white dark:bg-teal-600 dark:text-white group-hover:bg-rose-600 group-hover:text-white dark:group-hover:bg-rose-600 dark:group-hover:text-white rounded-lg flex items-center justify-center transition-colors active:scale-90 shrink-0 shadow-sm">
                                  <Plus className="w-4 h-4 stroke-[2.8]" />
                                </div>
                              </div>}
                            </div>
                          </button>
                        );
                      } else {
                        // List mode
                        return (
                          <button
                            id={`product-btn-${navIndex}`}
                            key={product.id}
                            onClick={(e) => {
                              handleProductAdd(product, e);
                            }}
                            onPointerDown={(e) => startProductDrag(e, product.name, product.id, (shiftKey) => handleProductAdd(product, { shiftKey } as any))}
                            className={`group border rounded-xl p-2.5 text-left transition-all duration-150 active:scale-[0.99] select-none flex items-center justify-between shadow-xs min-h-[58px] ${
                              selectedProductIndex === navIndex
                                ? 'border-2 border-rose-500 dark:border-rose-400 bg-rose-50/40 dark:bg-rose-950/30 shadow-md ring-2 ring-rose-500/20'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 hover:border-rose-300 dark:hover:border-rose-500/50'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              {/* Compact Image */}
                              <div className="w-10 h-10 rounded-lg bg-slate-50 dark:bg-slate-100 border border-slate-200 dark:border-slate-300/70 flex-shrink-0 flex items-center justify-center overflow-hidden p-1">
                                <img 
                                  src={product.imageUrl || './product-placeholder.png'} 
                                  alt={product.name} 
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-contain mix-blend-multiply"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = './product-placeholder.png';
                                  }}
                                />
                              </div>
                              
                              {/* Info */}
                              <div className="min-w-0 flex-1">
                                <h3 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white leading-tight truncate">
                                  {product.name}
                                </h3>
                                <div className="flex items-center gap-2 mt-1 flex-wrap">
                                  {(product.barcode || product.sku) && (
                                    <span className="text-[11px] font-mono font-medium text-slate-400 dark:text-slate-500 inline-block leading-none select-all">
                                      {product.barcode || product.sku}
                                    </span>
                                  )}
                                  {product.location && (
                                    <span className="text-[9px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/80 inline-flex items-center gap-1 leading-none">
                                      <MapPin className="w-3 h-3 shrink-0" aria-hidden /> {product.location}
                                    </span>
                                  )}
                                  {product.wholesalePrice && product.wholesaleMinQty && (
                                    <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/80 inline-flex items-center gap-0.5 leading-none">
                                      x{product.wholesaleMinQty}+ ${product.wholesalePrice}
                                    </span>
                                  )}
                                  {product.category?.name && (
                                    <span className="text-[10.5px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 leading-none">
                                      {product.category.name}
                                    </span>
                                  )}
                                  {stockBadge && (
                                    <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold leading-none ${stockBadge.tone}`}>
                                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${stockBadge.dot}`} />
                                      {stockBadge.text}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Price & Plus */}
                            <div className="flex items-center gap-2 ml-4 shrink-0">
                              {/* No puede ser <button>: está dentro del botón de la fila */}
                              {canSubstitute && product.stock <= 0 && !product.unlimitedStock && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSubstituteProduct(product);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key !== 'Enter' && e.key !== ' ') return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setSubstituteProduct(product);
                                  }}
                                  className="w-7 h-7 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 flex items-center justify-center shadow-2xs transition-all cursor-pointer shrink-0"
                                  title="Ver productos sustitutos disponibles"
                                >
                                  <Shuffle className="w-3.5 h-3.5 stroke-[2.5]" />
                                </span>
                              )}
                              {packBtn(true)}
                              <span className="text-[15px] font-bold text-slate-900 dark:text-white tracking-[-0.02em]" title={pack ? 'Precio por unidad' : cardTitle(product)}>
                                {formatPrice(cardPrice(product))}
                                {pack && <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 ml-1">c/u</span>}
                              </span>
                              <div className="pos-plus w-7 h-7 bg-teal-700 text-white dark:bg-teal-600 dark:text-white group-hover:bg-rose-600 group-hover:text-white dark:group-hover:bg-rose-600 dark:group-hover:text-white rounded-lg flex items-center justify-center transition-colors active:scale-90 shrink-0 shadow-2xs">
                                <Plus className="w-3.5 h-3.5 stroke-[2.8]" />
                              </div>
                            </div>
                          </button>
                        );
                      }
                    })}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: Cart Panel - Widened for better layout */}
          <div data-tour="pos-cart" className={`w-full md:w-[350px] lg:w-[400px] xl:w-[480px] flex-shrink-0 pos-main-panel rounded-2xl flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm ${activeMobileTab === 'cart' ? 'flex' : 'hidden md:flex'}`}>
            {/* Cabecera del ticket: título y, en la misma línea, Pausar / En espera / Reimprimir / Vaciar
                (antes Pausar y En espera ocupaban una fila entera: así entran más renglones) */}
            <div className="px-3 py-2 min-h-[65px] flex items-center justify-between bg-slate-50/70 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 gap-1.5">
              <div className="flex items-baseline gap-1.5 min-w-0">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">Ticket</span>
                {cart.length > 0 && (
                  <span className="text-xs font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">{getItemCount()} {getItemCount() === 1 ? 'art.' : 'arts.'}</span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {cart.length > 0 && (
                  <button
                    onClick={() => { setHoldCartClientName(''); setShowHoldCartInputModal(true); }}
                    title="Pausar ticket: ponerlo en espera para atender a otro cliente [F2]"
                    className="h-8 bg-white hover:bg-amber-50 dark:bg-slate-850 dark:hover:bg-amber-950/30 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-amber-300 font-bold text-xs px-2 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95"
                  >
                    <PauseCircle className="w-4 h-4 stroke-[2.4] shrink-0 text-amber-500" />
                    <span>Pausar</span>
                    <kbd className="text-[9px] font-mono font-bold px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600 leading-none shrink-0">F2</kbd>
                  </button>
                )}
                <button
                  data-tour="pos-espera" onClick={() => { setHeldCartIndex(0); setShowHeldCartsModal(true); }}
                  title="Tickets en espera"
                  className="h-8 bg-white hover:bg-slate-50 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold px-2 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95"
                >
                  <History strokeWidth={2.4} className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span className="hidden xl:inline">En espera</span>
                  {heldCarts.length > 0 && (
                    <span className="bg-amber-500 text-white rounded-full min-w-4 h-4 px-1 flex items-center justify-center text-[9px] font-black">
                      {heldCarts.length}
                    </span>
                  )}
                </button>
                <button
                  data-tour="pos-reimprimir" onClick={handleReprintLastTicket}
                  title={lastSale ? `Reimprimir el ticket #${lastSale.saleNumber}` : 'Reimprimir el último ticket'}
                  aria-label="Reimprimir el último ticket"
                  className={`h-8 w-8 rounded-lg transition-all flex items-center justify-center cursor-pointer shadow-2xs border active:scale-95 ${
                    lastSale
                      ? 'bg-white dark:bg-slate-850 text-rose-600 dark:text-rose-400 border-rose-200/80 dark:border-rose-800/80 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:border-rose-300'
                      : 'bg-slate-100/70 dark:bg-slate-800/40 text-slate-400 dark:text-slate-500 border-dashed border-slate-250 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Printer strokeWidth={2.4} className="w-4 h-4 shrink-0" />
                </button>
                <button
                  onClick={() => trailClearCart()}
                  disabled={cart.length === 0}
                  aria-label="Vaciar ticket"
                  className="h-8 w-8 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                  title="Vaciar todos los productos del ticket actual"
                >
                  <Trash2 strokeWidth={2.4} className="w-4 h-4 text-rose-500" />
                </button>
              </div>
            </div>

            {/* Cliente / Lista Gremio Selector (Ferretería; en la distribuidora, el cliente de la nota de venta) */}
            {(canTradePrice || usesDelivery) && (
              <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-850/50">
                {selectedClient ? (
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <User className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{selectedClient.name}</p>
                        {selectedClient.priceList === 'TRADE' ? (
                          <span className="text-[9.5px] font-extrabold text-amber-600 dark:text-amber-400">
                            {usesDelivery ? '🏪 Precio Mayorista' : '🔧 Tarifa Gremio'} {selectedClient.tradeDiscountPercentage ? `(-${selectedClient.tradeDiscountPercentage}%)` : ''}
                          </span>
                        ) : usesDelivery ? (
                          <span className="text-[9.5px] text-slate-500 truncate block">{[selectedClient.address, selectedClient.locality].filter(Boolean).join(', ') || 'Sin dirección cargada'}</span>
                        ) : (
                          <span className="text-[9.5px] text-slate-500">Tarifa Mostrador</span>
                        )}
                      </div>
                    </div>
                    <button 
                      type="button"
                      onClick={() => setSelectedClient(null)} 
                      className="text-slate-400 hover:text-rose-500 p-1 transition-colors cursor-pointer"
                      title="Quitar cliente"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <button
                      type="button"
                      data-tour="pos-cliente" onClick={() => setShowClientSelector(!showClientSelector)}
                      className="w-full py-1.5 px-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-rose-400 text-slate-600 dark:text-slate-300 hover:text-rose-600 text-xs font-semibold flex items-center justify-between transition-all bg-white dark:bg-slate-800 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        <span>{usesDelivery ? 'Consumidor final' : 'Cliente Mostrador'}</span>
                      </span>
                      <span className="text-[10px] text-rose-600 dark:text-rose-400 font-bold">{canTradePrice ? '+ Asignar Gremio / Cliente' : '+ Elegir cliente'}</span>
                    </button>
                    {/* Sin registrar a nadie: la venta sigue a Consumidor final, con la lista mayorista */}
                    {usesDelivery && (
                      <button type="button" onClick={() => setSelectedClient(WALK_IN_TRADE)}
                        className="mt-1 w-full py-1 px-3 rounded-lg text-[10.5px] font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center justify-center gap-1 cursor-pointer">
                        🏪 Cobrar con precio mayorista (sin registrar cliente)
                      </button>
                    )}

                    {showClientSelector && (
                      <div className="absolute top-full left-0 right-0 mt-1 p-2 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 z-50 space-y-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            autoFocus
                            placeholder="Buscar cliente..."
                            value={clientSearchQuery}
                            onChange={e => setClientSearchQuery(e.target.value)}
                            className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs outline-none focus:ring-1 focus:ring-rose-500"
                          />
                        </div>
                        <div className="max-h-40 overflow-y-auto space-y-1 custom-scrollbar">
                          {posClients
                            .filter(c => `${c.name} ${c.locality || ''}`.toLowerCase().includes(clientSearchQuery.toLowerCase()))
                            .map(c => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setSelectedClient(c);
                                  setShowClientSelector(false);
                                  setClientSearchQuery('');
                                }}
                                className="w-full p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs flex items-center justify-between cursor-pointer"
                              >
                                <span className="font-bold text-slate-800 dark:text-slate-200 truncate">{c.name}</span>
                                {usesDelivery && c.locality && c.priceList !== 'TRADE' && (
                                  <span className="text-[10px] text-slate-500 shrink-0 ml-2">{c.locality}</span>
                                )}
                                {c.priceList === 'TRADE' && (
                                  <span className="text-[9px] font-extrabold text-amber-600 bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800">
                                    {usesDelivery ? '🏪 Mayorista' : '🔧 Gremio'} {c.tradeDiscountPercentage ? `(-${c.tradeDiscountPercentage}%)` : ''}
                                  </span>
                                )}
                              </button>
                            ))}
                          {posClients.filter(c => `${c.name} ${c.locality || ''}`.toLowerCase().includes(clientSearchQuery.toLowerCase())).length === 0 && (
                            <p className="text-center py-3 text-xs text-slate-400">No se encontraron clientes</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Pedido de preventa: al cobrarlo queda como venta */}
            {activeOrder && cart.length > 0 && (
              <div className="mx-4 mt-2 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200">
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                <span className="min-w-0 truncate">
                  Pedido <strong>N° {activeOrder.number}</strong>{activeOrder.clientName ? ` · ${activeOrder.clientName}` : ''}
                </span>
                <button
                  onClick={() => usePOSStore.getState().setActiveOrder(null)}
                  className="ml-auto p-0.5 rounded hover:bg-sky-100 dark:hover:bg-sky-900/40 cursor-pointer shrink-0"
                  title="Desvincular: al cobrar, el pedido sigue pendiente"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Pedido de GO: al cobrarlo queda unido a la venta */}
            {activeGoOrder && cart.length > 0 && (
              <div className="mx-4 mt-2 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200">
                <GoMark size={16} />
                <span className="min-w-0 truncate">
                  Pedido GO{activeGoOrder.number ? <> <strong>#{activeGoOrder.number}</strong></> : null}{activeGoOrder.driverName ? ` · ${activeGoOrder.driverName}` : ''}
                </span>
                <button
                  onClick={() => usePOSStore.getState().setActiveGoOrder(null)}
                  className="ml-auto p-0.5 rounded hover:bg-sky-100 dark:hover:bg-sky-900/40 cursor-pointer shrink-0"
                  title="Desvincular: se cobra como una venta común"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Ticket armado desde un presupuesto: al cobrarlo, el presupuesto queda aceptado */}
            {activeQuote && cart.length > 0 && (
              <div className="mx-4 mt-2 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span className="min-w-0 truncate">
                  Presupuesto <strong>{activeQuote.quoteNumber}</strong>{activeQuote.clientName ? ` · ${activeQuote.clientName}` : ''}
                </span>
                <button
                  onClick={() => setActiveQuote(null)}
                  className="ml-auto p-0.5 rounded hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer shrink-0"
                  title="Desvincular: al cobrar, el presupuesto queda pendiente"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {activeDining && (
              <div className="mx-4 mt-2 mb-2 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                <span className="min-w-0 truncate">Cobrando <strong>{activeDining.label}</strong></span>
                <button onClick={() => { clearCart(); navigate('/salon'); }} className="ml-auto font-bold underline cursor-pointer shrink-0">Volver al salón</button>
              </div>
            )}

            {gastro && !activeDining && <OrderTypeBar />}

            <div className="flex-1 overflow-y-auto px-4 custom-scrollbar">
              {isCartBusy && (
                <div className="bg-amber-500/10 dark:bg-amber-400/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2 animate-pulse mb-3 shrink-0 shadow-xs">
                  <span className="w-3.5 h-3.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin"></span>
                  <span>Buscando y agregando producto... Carrito bloqueado</span>
                </div>
              )}
              {cart.length === 0 ? (
                <div className="relative flex flex-col items-center justify-center h-full text-center p-8 select-none my-auto">
                  {/* Ventri se asoma desde abajo cuando la caja está quieta (ver VentriCaja) */}
                  <VentriEnReposo libre={!!currentSession && !showPayment && !showGastos && !showProveedores && !showCierre && !showHistorial && !showCajaInfo && !showAbrirCaja && !showCobroCtaCte && !showQuickSale && !unknownCode} inicioTurno={currentSession?.openedAt} />
                  {/* En diciembre el gorrito lo pone el CSS sobre MangoLogo (no se apaga con el logo) */}
                  <div className="mb-3"><MangoLogo className="w-20 h-20 opacity-25 grayscale" /></div>
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Carrito vacío
                  </h4>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 max-w-[210px] leading-relaxed">
                    Escaneá un código o tocá un producto del catálogo para sumar al ticket
                  </p>
                  <div className="mt-3.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                    <kbd className="font-mono font-bold text-[9.5px] bg-white dark:bg-slate-700 px-1.5 py-0.5 rounded shadow-2xs border border-slate-200 dark:border-slate-600">F6</kbd>
                    <span>Historial de tickets</span>
                  </div>
                  {/* Solo en temporada: los días que faltan para Navidad (cambia solo a la medianoche, sin reloj corriendo) */}
                  <CuentaNavidad className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-50 text-red-700 border border-red-100 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/20 text-[11px] font-bold" />
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {cart.map((item) => {
                    const isPromo = item.isPromo;
                    // Promos del producto + el descuento a mano de este renglón
                    const manualOff = lineDiscountAmount(item);
                    const discount = (discountsMap[item.productId] || 0) + manualOff;
                    // Apagado en Configuración: no se ofrece, pero un descuento ya puesto se ve y se puede sacar
                    const canDiscount = !item.isReturn && !item.isPromo && !item.half && (posDiscountsOn || !!item.lineDiscount);
                    
                    let originalTotal = item.price * item.quantity;
                    let promoTotal = originalTotal - discount;

                    if (isPromo && item.productsMetadata) {
                      const originalPrice = item.productsMetadata.reduce((s, p) => s + p.price * p.quantity, 0);
                      originalTotal = originalPrice * item.quantity;
                      promoTotal = item.price * item.quantity;
                    }
                    
                    const hasDiscount = originalTotal > promoTotal || (!isPromo && discount > 0);

                    return (
                      <MotionDiv 
                        key={item.cartKey} 
                        data-cart-product={item.productId}
                        data-qty-row={item.cartKey}
                        onPointerDown={(e: React.PointerEvent<HTMLElement>) => startCartRowDrag(e, () => { trailRemoveLine(item.cartKey); focusSearch(); })}
                        {...(perfMode ? {} : {
                          initial: { opacity: 0, x: -6 },
                          animate: { opacity: 1, x: 0 },
                          exit: { opacity: 0, height: 0 },
                          transition: { duration: 0.12 }
                        })}
                        data-cart-key={item.cartKey}
                        className={`py-2 border-b border-slate-200 dark:border-slate-800 last:border-0 group flex items-center gap-3 anim-rise${flashCartKey === item.cartKey ? ' caja-flash' : ''}`}
                      >
                        {/* Product Image */}
                        {gastro && item.productId !== QUICK_SALE_PRODUCT_ID && !item.imageUrl ? (
                        <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40 flex-shrink-0 flex items-center justify-center text-[22px] leading-none select-none" aria-hidden>
                          {foodEmoji((cachedProducts.find((p: any) => p.id === item.productId) as any)?.category?.name || item.name)}
                        </div>
                        ) : item.productId === QUICK_SALE_PRODUCT_ID ? (
                        <div className="keep-style w-10 h-10 rounded-lg bg-gradient-to-br from-rose-400 to-rose-600 text-white flex-shrink-0 flex items-center justify-center shadow-xs">
                          <QuickSaleIcon className="w-5 h-5" />
                        </div>
                        ) : (
                        <div className="w-10 h-10 rounded-lg bg-slate-50 dark:bg-slate-100 border border-slate-200 dark:border-slate-300/70 flex-shrink-0 flex items-center justify-center overflow-hidden p-0.5 shadow-xs">
                          <img 
                            src={item.imageUrl || './product-placeholder.png'} 
                            alt={item.name} 
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-contain mix-blend-multiply"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = './product-placeholder.png';
                            }}
                          />
                        </div>
                        )}

                        {/* Product Name & High-Contrast Unit Price */}
                        <div className="flex-1 min-w-0">
                          <h4 className="text-[13px] sm:text-[15px] font-semibold text-slate-900 dark:text-white leading-tight line-clamp-2 pr-1">{item.name}</h4>
                          {gastro && <ItemComanda item={item} />}
                          {item.isPromo && item.productsMetadata && (
                            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mt-0.5 tracking-tight leading-relaxed">
                              {item.productsMetadata.map(pm => `${pm.quantity}x ${pm.name}`).join(' + ')}
                            </p>
                          )}
                          {item.packSize ? (
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-none">
                                Bulto x{item.packSize} · {formatPrice(item.packPrice ?? item.price * item.packSize)}
                              </span>
                              <button onClick={() => { usePOSStore.getState().switchPackMode(item.cartKey, null); focusSearch(); }} className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline leading-none cursor-pointer">
                                Pasar a unidades
                              </button>
                            </div>
                          ) : (() => {
                            const pack = sellsByPack && !item.isPromo && !item.isReturn && !item.isCustomPrice
                              ? packOf(cachedProducts.find((p: any) => p.id === item.productId), true) : null;
                            const kgLine = isKgLine(item);
                            if (!pack && !kgLine && item.quantity <= 1) return null;
                            return (
                              <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                {(item.quantity > 1 || kgLine) && (
                                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-none inline-block tabular-nums">
                                    {formatPrice(item.price)} {kgLine ? 'el kilo' : 'c/u'}
                                  </span>
                                )}
                                {pack && (
                                  <button onClick={() => { usePOSStore.getState().switchPackMode(item.cartKey, pack); focusSearch(); }} className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline leading-none cursor-pointer">
                                    Pasar a bultos (x{pack.size})
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                          {/* Descuento a mano solo de este producto: % de su precio o $ sobre el renglón */}
                          {canDiscount && (discEdit?.key === item.cartKey ? (
                            <div className="mt-1.5 flex items-center gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
                              <div className="flex rounded-lg border border-emerald-300 dark:border-emerald-800 overflow-hidden shrink-0">
                                {(['PCT', 'FIXED'] as const).map((m) => (
                                  <button key={m} type="button" onClick={() => setDiscEdit({ ...discEdit, mode: m })}
                                    className={`w-7 h-7 text-[12px] font-black cursor-pointer ${discEdit.mode === m ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300'}`}>
                                    {m === 'PCT' ? '%' : '$'}
                                  </button>
                                ))}
                              </div>
                              <input autoFocus inputMode="decimal" value={discEdit.value}
                                onChange={(e) => setDiscEdit({ ...discEdit, value: e.target.value.replace(/[^\d.,]/g, '') })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); applyDiscEdit(); }
                                  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDiscEdit(null); focusSearch(); }
                                }}
                                placeholder={discEdit.mode === 'PCT' ? '10' : '500'}
                                aria-label={discEdit.mode === 'PCT' ? `Porcentaje de descuento de ${item.name}` : `Descuento en pesos de ${item.name}`}
                                className="w-16 h-7 px-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-[13px] font-bold tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-400" />
                              <button type="button" onClick={applyDiscEdit} className="h-7 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-bold cursor-pointer">Aplicar</button>
                              <button type="button" onClick={() => { setDiscEdit(null); focusSearch(); }} className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer" aria-label="Cancelar"><X className="w-3.5 h-3.5" /></button>
                            </div>
                          ) : item.lineDiscount ? (
                            <div className="mt-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap" onPointerDown={(e) => e.stopPropagation()}>
                              {/* Corto para que entre en un ticket angosto: el precio tachado ya muestra cuánto bajó */}
                              <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50" title={`Descuento −${formatPrice(manualOff)}`}>−{item.lineDiscount.mode === 'PCT' ? `${String(item.lineDiscount.value).replace('.', ',')}%` : formatPrice(item.lineDiscount.value)}</span>
                              <button type="button" onClick={() => setDiscEdit({ key: item.cartKey, mode: item.lineDiscount!.mode, value: String(item.lineDiscount!.value).replace('.', ',') })} className="hover:underline cursor-pointer">Cambiar</button>
                              <button type="button" onClick={() => { usePOSStore.getState().setLineDiscount(item.cartKey, null); focusSearch(); }} className="p-0.5 rounded text-emerald-700/70 hover:text-rose-600 cursor-pointer" title="Sacar el descuento" aria-label={`Sacar el descuento de ${item.name}`}><X className="w-3 h-3" /></button>
                            </div>
                          ) : (
                            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => setDiscEdit({ key: item.cartKey, mode: 'PCT', value: '' })}
                              className="mt-1 text-[11px] font-semibold text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline cursor-pointer leading-none opacity-70 group-hover:opacity-100">
                              Descuento
                            </button>
                          ))}
                        </div>

                        {/* Quantity Selector - Compact Horizontal */}
                        {item.isReturn ? (
                          <div className="flex items-center gap-2 px-2.5 py-1 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 rounded-xl shrink-0 select-none">
                            <span className="text-[11px] font-bold text-rose-700 dark:text-rose-400 tracking-wider uppercase">
                              {item.quantity} Devuelto
                            </span>
                          </div>
                        ) : isKgLine(item) ? (
                          // Por kilo: de a 100 g, y el peso escrito como se dice ("250 g")
                          <div data-qty-wheel={item.cartKey} title="Girá la rueda del mouse para cambiar el peso" className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0">
                            <button onClick={() => { const next = Math.round((item.quantity - 0.1) * 1000) / 1000; if (next > 0) trailSetQuantity(item.cartKey, next); focusSearch(); }} className="w-7 h-7 rounded-lg bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 flex items-center justify-center text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition-all shadow-xs active:scale-90 font-bold" title="Restar 100 g"><Minus className="w-3 h-3 stroke-[3]" /></button>
                            <span data-qty-num className="inline-block min-w-[52px] px-1 text-center text-sm font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">{fmtKgShort(item.quantity)}</span>
                            <button onClick={() => { updateQuantity(item.cartKey, Math.round((item.quantity + 0.1) * 1000) / 1000); focusSearch(); }} className="w-7 h-7 rounded-lg bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 flex items-center justify-center text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition-all shadow-xs active:scale-90 font-bold" title="Sumar 100 g"><Plus className="w-3 h-3 stroke-[3]" /></button>
                          </div>
                        ) : (
                          <div data-qty-wheel={item.cartKey} title="Girá la rueda del mouse para cambiar la cantidad" className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0">
                            <button onClick={() => { trailSetQuantity(item.cartKey, item.quantity - (item.packSize || 1)); focusSearch(); }} className="w-7 h-7 rounded-lg bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 flex items-center justify-center text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition-all shadow-xs active:scale-90 font-bold"><Minus className="w-3 h-3 stroke-[3]" /></button>
                            {item.packSize ? (
                              <span data-qty-num className="inline-block min-w-8 px-0.5 text-center leading-none" title={`${item.quantity} unidades`}>
                                <span className="block text-sm font-bold text-slate-900 dark:text-white">{Math.round((item.quantity / item.packSize) * 100) / 100}</span>
                                <span className="block text-[9px] font-semibold uppercase text-slate-500 dark:text-slate-400">{item.quantity / item.packSize === 1 ? 'bulto' : 'bultos'}</span>
                              </span>
                            ) : (
                              <span data-qty-num className="inline-block w-8 text-center text-sm font-bold text-slate-900 dark:text-white">{item.quantity}</span>
                            )}
                            <button onClick={() => { updateQuantity(item.cartKey, item.quantity + (item.packSize || 1)); focusSearch(); }} className="w-7 h-7 rounded-lg bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 flex items-center justify-center text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition-all shadow-xs active:scale-90 font-bold"><Plus className="w-3 h-3 stroke-[3]" /></button>
                          </div>
                        )}

                        {/* Total Price & Delete */}
                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-right min-w-[70px]">
                            {hasDiscount && (
                              <span className="text-[11px] text-slate-500 line-through font-medium block leading-none mb-0.5">
                                {formatPrice(originalTotal)}
                              </span>
                            )}
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-none tracking-[-0.02em] tabular-nums">{formatPrice(promoTotal)}</p>
                          </div>
                          <button onClick={() => { trailRemoveLine(item.cartKey); focusSearch(); }} className="text-slate-400 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition-all p-1 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-lg active:scale-90" title="Eliminar del carrito">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </MotionDiv>
                    );
                  })}
                  <div ref={cartEndRef} />
                </AnimatePresence>
              )}
            </div>

            <div data-tour="pos-totales" className="bg-slate-50 dark:bg-slate-900 px-4 pt-3 pb-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="px-1 space-y-2">
                {getAppliedPromotions().map((promo, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs font-bold text-emerald-600 dark:text-emerald-400 animate-in slide-in-from-bottom-1">
                    <span className="flex items-center gap-1"><Tag className="w-3 h-3 text-amber-500" /> {promo.name}</span>
                    <span>-{formatPrice(promo.discount)}</span>
                  </div>
                ))}
                {activePaymentSurcharge > 0 && (
                  <div className="flex items-center justify-between text-xs font-bold text-amber-600 dark:text-amber-400 animate-in slide-in-from-bottom-1">
                    <span className="flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500" /> Recargo
                    </span>
                    <span className="font-bold">+{formatPrice(activePaymentSurcharge)}</span>
                  </div>
                )}
                {activeServices > 0 && (
                  <div className="flex items-center justify-between text-xs font-bold text-sky-700 dark:text-sky-400 animate-in slide-in-from-bottom-1">
                    <span>Servicios</span>
                    <span className="font-bold">+{formatPrice(activeServices)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-700/70 first:pt-0 first:border-t-0">
                  <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">Total</span>
                  <span data-pos-total key={getFinalTotal() + activePaymentSurcharge + activeServices} className="anim-bump text-[34px] sm:text-[40px] leading-none font-extrabold text-slate-950 dark:text-white tracking-[-0.03em]">{(() => {
                    // El "$" y los centavos más chicos para que resalte el número
                    const tot = getFinalTotal() + activePaymentSurcharge + activeServices;
                    const p = moneyParts(tot);
                    return (
                      <span aria-label={formatPrice(tot)}>
                        <span aria-hidden="true">
                          {p.negativo ? '-' : ''}<span className="text-[0.6em] mr-[0.15em]">{p.simbolo}</span>{p.entero}{p.decimales && <span className="text-[0.6em]">{p.decimales}</span>}
                        </span>
                      </span>
                    );
                  })()}</span>
                </div>
              </div>

              <div className="flex gap-2">
                {canQuote && (
                  <button
                    type="button"
                    onClick={() => {
                      if (cart.length === 0) {
                        toast.error('Agregá productos al carrito primero');
                        return;
                      }
                      setShowCreateQuote(true);
                    }}
                    disabled={cart.length === 0}
                    className="w-16 h-16 rounded-2xl bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white flex flex-col items-center justify-center shadow-md shadow-amber-500/20 disabled:opacity-30 disabled:grayscale transition-all active:scale-[0.98] shrink-0 cursor-pointer"
                    title="Guardar como Presupuesto / Cotización"
                  >
                    <FileText className="w-5 h-5 mb-0.5" />
                    <span className="text-nota font-bold">Presup.</span>
                  </button>
                )}

                <button
                  data-tour="pos-confirm"
                  ref={confirmSaleRef}
                  onClick={() => { if (cart.length > 0 && currentSession && !isCartBusy) openPayment(); }}
                  disabled={cart.length === 0 || !currentSession || isCartBusy}
                  className={`flex-1 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white h-16 text-lg font-bold rounded-2xl shadow-lg shadow-emerald-600/20 disabled:opacity-30 disabled:grayscale disabled:shadow-none flex items-center justify-center cursor-pointer transition-[background-color,transform,opacity] duration-fast border border-emerald-500/60 active:scale-[0.99] ${isCartBusy ? 'opacity-70 cursor-not-allowed' : ''}`}
                  id="pos-confirm-sale"
                >
                  {isCartBusy ? (
                    <div className="flex items-center gap-2.5">
                      <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                      <span className="text-base font-bold">Agregando producto...</span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-2.5">
                      <span className="font-bold text-lg sm:text-[19px] tracking-[-0.01em]">Confirmar venta</span>
                      <CornerDownLeft className="w-5 h-5 stroke-[2.5]" />
                    </div>
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
        ) : !sessionChecked ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
                <div className="w-8 h-8 border-[3px] border-slate-400 border-t-transparent rounded-full animate-spin" />
                <p className="text-medio font-medium">Cargando la caja…</p>
              </div>
            </div>
          ) : (
            // Caja cerrada: sin desenfoque, sin animación ni sombra grande, en palabras simples
            <div className="flex-1 flex items-center justify-center bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8">
              <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 shadow-sm text-center space-y-6">
                <div className="w-16 h-16 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto">
                  <Lock className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-titulo font-bold text-slate-900 dark:text-slate-100">La caja está cerrada</h3>
                  <p className="text-medio text-slate-600 dark:text-slate-400 mt-2">Abrila para empezar a vender.</p>
                </div>
                <button
                  onClick={() => setShowAbrirCaja(true)}
                  className="w-full h-14 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-grande flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
                >
                  <Unlock className="w-5 h-5" /> Abrir caja
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Floating Cart Button (Mobile only, catalog tab, only when cart has items) */}
        {activeMobileTab === 'products' && cart.length > 0 && (
          <button
            onClick={() => setActiveMobileTab('cart')}
            className={`fixed bottom-20 right-4 z-40 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-full px-5 py-3 shadow-2xl flex items-center gap-2 cursor-pointer md:hidden`}
          >
            <ShoppingCart className="w-5 h-5" />
            <span className={'text-chico font-bold'}>{'Ver carrito'}</span>
            {/* Quieto; el número da un saltito (anim-bump) solo cuando cambia */}
            <span key={cart.reduce((sum, item) => sum + item.quantity, 0)} className={`bg-white text-rose-600 text-[10px] font-black rounded-full h-5 min-w-5 px-1 anim-bump flex items-center justify-center`}>
              {cart.reduce((sum, item) => sum + item.quantity, 0)}
            </span>
          </button>
        )}

        {/* Mobile Tab Bar */}
        {currentSession && (
          <div className="md:hidden flex bg-white dark:bg-slate-900 border-t border-slate-300 dark:border-slate-800 shrink-0 h-[calc(4rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] relative z-30">
            <button
              onClick={() => setActiveMobileTab('products')}
              className={`flex-1 flex flex-col items-center justify-center gap-1 ${
                activeMobileTab === 'products' ? 'text-rose-600 font-extrabold' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Package className="w-5 h-5" />
              <span className="text-[10px] uppercase tracking-wider">Catálogo</span>
            </button>
            <button
              onClick={() => setActiveMobileTab('cart')}
              className={`flex-1 flex flex-col items-center justify-center gap-1 relative ${
                activeMobileTab === 'cart' ? 'text-rose-600 font-extrabold' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <div className="relative">
                <ShoppingCart className="w-5 h-5" />
                {cart.length > 0 && (
                  <span className="absolute -top-1.5 -right-2 bg-rose-600 text-white text-[8px] font-black rounded-full h-4 w-4 flex items-center justify-center border border-white">
                    {cart.reduce((sum, item) => sum + item.quantity, 0)}
                  </span>
                )}
              </div>
              <span className="text-[10px] uppercase tracking-wider">Carrito</span>
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {showCalculator && (
          <CalculatorModal 
            isOpen={showCalculator} 
            onClose={() => { 
              setShowCalculator(false); 
              focusSearch(); 
            }} 
          />
        )}
        {showPayment && (
          <PaymentModal practice={currentSession?.id === PRACTICE_SESSION_ID} 
            key="payment-modal" 
            total={getFinalTotal()} 
            sessionId={currentSession?.id} 
            onSurchargeChange={setActivePaymentSurcharge}
            onServicesChange={setActiveServices}
            onClose={() => { 
              setShowPayment(false); 
              setActivePaymentSurcharge(0); setActiveServices(0);
              focusSearch(); 
            }} 
            onSaleRegistered={(sale) => {
              chargedSaleRef.current = sale;
              // El cobro ya no estaba abierto: el ticket se termina ahora mismo
              if (!showPaymentRef.current) finishSaleRef.current();
            }}
            onSuccess={finishSale} 
          />
        )}
        {showOnlineOrders && <OnlineOrdersScreen key="online-orders" modal onClose={() => setShowOnlineOrders(false)} />}
        {showGoOrders && <GoOrdersModal key="go-orders" orders={goOrders} onClose={() => { setShowGoOrders(false); focusSearch(); }} />}
        {showGastos && <GastosModal key="gastos-modal" sessionId={currentSession?.id} terminalName={terminalName} onClose={() => { setShowGastos(false); loadCurrentSession(); focusSearch(); }} />}
        {showProveedores && <ProveedoresModal key="proveedores-modal" sessionId={currentSession?.id} onClose={() => { setShowProveedores(false); loadCurrentSession(); focusSearch(); }} />}
        {showCobroCtaCte && currentSession && (
          <CobroCtaCteModal 
            key="cobro-ctacte-modal" 
            sessionId={currentSession.id} 
            onClose={() => { setShowCobroCtaCte(false); focusSearch(); }} 
            onSuccess={() => { loadCurrentSession(); focusSearch(); }} 
          />
        )}
        {showAdminPrompt && (
          <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl border border-slate-400">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800 leading-none">Acceso Admin</h3>
                  <p className="text-[10px] uppercase font-bold tracking-widest text-slate-500 mt-1">Autorización Requerida</p>
                </div>
              </div>
              <input
                type="password"
                autoFocus
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter') {
                    try {
                      const { data } = await api.post('/auth/admin-unlock', { password: adminPassword });
                      if (data.user.role !== 'ADMIN') {
                        toast.error('El usuario ingresado no es administrador');
                        return;
                      }
                      sessionStorage.setItem('admin_unlocked', 'true');
                      localStorage.setItem('admin_unlocked', 'true');
                      sessionStorage.setItem('adminAccessToken', data.accessToken);
                      sessionStorage.setItem('adminRefreshToken', data.refreshToken);
                      setShowAdminPrompt(false);
                      setAdminPassword('');
                      navigate('/dashboard');
                    } catch (err: any) {
                      toast.error(err.response?.data?.message || 'Credenciales incorrectas');
                    }
                  }
                  if (e.key === 'Escape') setShowAdminPrompt(false);
                }}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-4 py-3 outline-none focus:border-rose-500 mb-6 text-sm font-semibold"
                placeholder="Contraseña"
              />
              <div className="flex gap-3 justify-end">
                <button onClick={() => setShowAdminPrompt(false)} className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 font-medium text-sm">Cancelar</button>
                <button 
                  onClick={async () => {
                    try {
                      const { data } = await api.post('/auth/admin-unlock', { password: adminPassword });
                      if (data.user.role !== 'ADMIN') {
                        toast.error('El usuario ingresado no es administrador');
                        return;
                      }
                      sessionStorage.setItem('admin_unlocked', 'true');
                      localStorage.setItem('admin_unlocked', 'true');
                      sessionStorage.setItem('adminAccessToken', data.accessToken);
                      sessionStorage.setItem('adminRefreshToken', data.refreshToken);
                      setShowAdminPrompt(false);
                      setAdminPassword('');
                      navigate('/dashboard');
                    } catch (err: any) {
                      toast.error(err.response?.data?.message || 'Credenciales incorrectas');
                    }
                  }} 
                  className="px-4 py-2 rounded-lg bg-rose-600 text-white hover:bg-rose-700 font-medium text-sm"
                >
                  Acceder
                </button>
              </div>
            </div>
          </div>
        )}
        {showCierre && (
          <CierreCajaModal 
            key="cierre-modal"
            session={sessionToArqueo || currentSession} 
            isFollowedByZ={generateZAfterArqueo}
            onClose={() => {
              setShowCierre(false);
              setSessionToArqueo(null);
              setGenerateZAfterArqueo(false);
              focusSearch();
            }} 
            onConfirm={async (data) => {
              try {
                const metadata = {
                  bills: data.bills,
                  posnetDeclarations: data.posnetDeclarations,
                  closedBy: user?.fullName || 'Administrador'
                };
                const serializedNotes = (data.notes || '') + " [METADATA]" + JSON.stringify(metadata);
                
                const posnetDeclaredSum = Object.values(data.posnetDeclarations || {}).reduce((a: any, b: any) => a + Number(b), 0);
                const closingAmountCounted = data.cashToWithdraw; // Only send physical cash for backend difference calculation

                if (sessionToArqueo) {
                  await api.post(`/cash/${sessionToArqueo.id}/arqueo`, {
                    closingAmountCounted,
                    closingNotes: serializedNotes,
                    posnetDeclarations: data.posnetDeclarations
                  });
                  toast.success('✅ Arqueo completado correctamente');
                  sessionToArqueoRef.current = null; // lo completó esta PC: que la consulta no lo tome como "hecho en otro lado"
                  setSessionToArqueo(null);
                  loadPendingArqueos();
                } else {
                  await api.post(`/cash/${currentSession.id}/close`, {
                    clientId: getClientId(),
                    closingAmountCounted,
                    closingNotes: serializedNotes,
                    posnetDeclarations: data.posnetDeclarations
                  });
                  toast.success('Caja cerrada correctamente');
                  setCurrentSession(null);
                  setShowAbrirCaja(true);
                }

                if (generateZAfterArqueo) {
                  setGenerateZAfterArqueo(false);
                  // Sin sesión cerrada entre el arqueo y el cartel del Z (la traba la toma después el cartel)
                  const release = holdLogout();
                  setShowCierre(false);
                  try {
                    // clientId: el servidor no le cierra la sesión a esta terminal, así
                    // primero se muestra el cartel para imprimir el Z (cierra al salir de él)
                    const res = await api.post('/cash/z-report/generate', { clientId: getClientId() });
                    setZReportData(res.data);
                  } catch (err: any) {
                    toast.error(err.response?.data?.message || 'Error al generar cierre Z');
                  } finally {
                    setTimeout(release, 3000);
                  }
                }
              } catch (err: any) {
                const msg = err.response?.data?.message || '';
                if (sessionToArqueo && /ya fue completado/i.test(msg)) { arqueoDoneElsewhere(); loadPendingArqueos(); return; }
                toast.error(msg || 'Error al completar arqueo');
                throw err;
              }
            }} 
          />
        )}
        {confirmDialog}
        {zReportData && (
          <CierreDiaModal
            zReport={zReportData}
            onClose={() => {
              setZReportData(null);
              logout();
            }}
          />
        )}
        {showHistorial && <HistorialModal key="historial-modal" sessionId={currentSession?.id} onClose={() => { setShowHistorial(false); focusSearch(); }} />}
        {showCreateQuote && (
          <CreateQuoteModal
            cart={cart}
            total={getFinalTotal()}
            onClose={() => setShowCreateQuote(false)}
            // La ventana queda abierta: ahí se manda por WhatsApp o se imprime
            onSuccess={() => clearCart()}
          />
        )}
        {showCategoryPicker && (
          <CategoryPickerModal
            categories={usableCategories}
            selectedCategory={selectedCategory}
            topCategoryIds={topCategoryIds}
            onSelect={id => { setSelectedCategory(id); setShowPromosOnly(false); }}
            onClose={() => setShowCategoryPicker(false)}
          />
        )}
        {variantGroupToPick && (
          <VariantPickerModal
            group={variantGroupToPick}
            title={exchangeSource ? 'Elegí el talle que se lleva' : undefined}
            onSelect={(variant) => {
              if (exchangeSource) {
                // Un cambio son dos renglones: la prenda que vuelve y la que se lleva
                addToCart(exchangeSource, undefined, returnQty, true);
                addToCart(variant, undefined, returnQty);
                const diferencia = ((variant.salePrice || 0) - (exchangeSource.salePrice || 0)) * returnQty;
                const attrs = variantLabel(parseVariantAttrs(variant.variantAttrs));
                toast.success(
                  diferencia === 0
                    ? `Cambio por ${attrs}: sin diferencia de precio`
                    : diferencia > 0
                      ? `Cambio por ${attrs}: el cliente abona $${diferencia.toLocaleString('es-AR')}`
                      : `Cambio por ${attrs}: se le devuelven $${Math.abs(diferencia).toLocaleString('es-AR')}`,
                );
                setExchangeSource(null);
                setShowReturnModal(false);
                setReturnProductSelected(null);
                setReturnSearchQuery('');
                setReturnQty(1);
                return;
              }
              handleProductAdd(variant);
            }}
            onClose={() => { setVariantGroupToPick(null); setExchangeSource(null); focusSearch(); }}
          />
        )}
        {showClientOrders && (
          <ClientOrdersModal
            sessionId={currentSession?.id}
            onClose={() => { setShowClientOrders(false); focusSearch(); }}
          />
        )}
        {showQuotesList && (
          <QuotesListModal
            onClose={() => setShowQuotesList(false)}
            onLoadCart={() => {
              setShowQuotesList(false);
              focusSearch();
            }}
          />
        )}
        {showAcopios && (
          <AcopioModal
            onClose={() => setShowAcopios(false)}
          />
        )}
        {substituteProduct && (
          <SubstitutesModal
            product={substituteProduct}
            onClose={() => setSubstituteProduct(null)}
            onSelectSubstitute={(sub) => {
              addToCart(sub);
              setSubstituteProduct(null);
            }}
          />
        )}
        {showCajaInfo && (
          <CajaInfoModal 
            key="caja-info-modal" 
            sessionId={currentSession?.id} 
            terminalName={terminalName}
            onClose={() => { setShowCajaInfo(false); focusSearch(); }} 
            onTriggerClose={() => {
              setShowCajaInfo(false);
              if (currentSession) {
                handleInstantClose(currentSession.id, false);
              }
            }}
            onTriggerCloseAndZ={() => {
              setShowCajaInfo(false);
              if (currentSession) {
                handleInstantClose(currentSession.id, true);
              }
            }}
          />
        )}
        {showAbrirCaja && (
          <AbrirCajaModal 
            key="abrir-caja-modal" 
            terminalName={terminalName} 
            onMakeZ={inPractice() ? undefined : (pending) => { setShowAbrirCaja(false); makeZWithoutOpening(pending); }}
            onClose={() => { setShowAbrirCaja(false); focusSearch(); }} 
            onSuccess={(session) => {
              setCurrentSession(session);
              setShowAbrirCaja(false);
              ventriCajaAbierta(); // primera caja del día en esta PC: Ventri saluda (ver VentriCaja)
              loadProducts();
            }} 
          />
        )}
        {showProfile && (
          <MotionDiv 
            {...(perfMode ? {} : { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } })}
            className="fixed inset-0 z-[120] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowProfile(false)}
          >
            <MotionDiv 
              {...(perfMode ? {} : { initial: { scale: 0.95, opacity: 0 }, animate: { scale: 1, opacity: 1 }, exit: { scale: 0.95, opacity: 0 } })}
              onClick={(e: any) => e.stopPropagation()} 
              className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-300 dark:border-slate-800 flex flex-col p-6 space-y-4 font-sans text-slate-800 dark:text-slate-100"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <User className="w-5 h-5 text-rose-600" /> Cambiar Contraseña
                </h3>
                <button onClick={() => setShowProfile(false)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-400 dark:text-slate-500"><X className="w-5 h-5" /></button>
              </div>

              <form onSubmit={handleUpdateProfile} className="space-y-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-1">Contraseña Actual</label>
                  <div className="relative">
                    <input 
                      type={showPasswords ? "text" : "password"} 
                      value={profileOldPassword} 
                      onChange={(e) => setProfileOldPassword(e.target.value)} 
                      className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl pl-4 pr-10 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-250 outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 transition-all shadow-inner" 
                      placeholder="Ingresá tu contraseña actual..." 
                      required
                    />
                    <button type="button" onClick={() => setShowPasswords(!showPasswords)} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-750 dark:text-slate-400 dark:hover:text-slate-300">
                      {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-1">Nueva Contraseña</label>
                  <div className="relative">
                    <input 
                      type={showPasswords ? "text" : "password"} 
                      value={profileNewPassword} 
                      onChange={(e) => setProfileNewPassword(e.target.value)} 
                      className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl pl-4 pr-10 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-250 outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 transition-all shadow-inner" 
                      placeholder="Nueva contraseña numérica..." 
                      required
                    />
                    <Key className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 dark:text-slate-405" />
                  </div>
                  <p className="text-[9px] text-slate-450 dark:text-slate-500 mt-1">Por razones de seguridad, la contraseña debe ser puramente numérica.</p>
                </div>

                <div className="flex gap-3 pt-2">
                  <button 
                    type="submit" 
                    disabled={isSavingProfile}
                    className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-extrabold py-3.5 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="w-4.5 h-4.5" /> {isSavingProfile ? 'Guardando...' : 'Actualizar Datos'}
                  </button>
                  <button type="button" onClick={() => setShowProfile(false)} className="px-5 py-3.5 rounded-xl border border-slate-350 dark:border-slate-750 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs uppercase tracking-wider active:scale-95 transition-all cursor-pointer">
                    Cancelar
                  </button>
                </div>
              </form>
            </MotionDiv>
          </MotionDiv>
        )}

        {showReturnModal && (
          <MotionDiv 
            {...(perfMode ? {} : { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } })}
            className="fixed inset-0 z-[120] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => { setShowReturnModal(false); focusSearch(); }}
          >
            <MotionDiv 
              {...(perfMode ? {} : { initial: { scale: 0.95, opacity: 0 }, animate: { scale: 1, opacity: 1 }, exit: { scale: 0.95, opacity: 0 } })}
              onClick={(e: any) => e.stopPropagation()} 
              className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-300 dark:border-slate-700 flex flex-col p-6 space-y-4 font-sans text-slate-800 dark:text-slate-200"
            >
              <div className="flex items-center justify-between border-b border-slate-300 dark:border-slate-700 pb-3">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <CornerUpLeft className="w-5 h-5 text-rose-600" /> Registrar Devolución de Producto
                </h3>
                <button onClick={() => { setShowReturnModal(false); focusSearch(); }} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600"><X className="w-5 h-5" /></button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-1">Buscar Producto a Devolver</label>
                  <div className="relative">
                    <input 
                      type="text" 
                      value={returnSearchQuery} 
                      onChange={(e) => setReturnSearchQuery(e.target.value.toUpperCase())}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const code = returnSearchQuery.trim();
                          if (!code) return;
                          try {
                            const { data } = await api.get(`/products/barcode/${code}`);
                            setReturnProductSelected(data);
                          } catch {
                            const found = cachedProducts.find(p => p.name.toUpperCase().includes(code) || p.barcode === code);
                            if (found) {
                              setReturnProductSelected(found);
                            } else {
                              toast.error('No se encontró el producto');
                            }
                          }
                        }
                      }}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-305 dark:border-slate-700 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-750 dark:text-slate-250 outline-none focus:bg-white focus:border-rose-500 transition-all" 
                      placeholder={"Escaneá el código de barras o buscá el nombre y presioná Enter…"} 
                      autoFocus
                    />
                  </div>
                </div>

                {returnProductSelected && (
                  <motion.div initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} className="p-4 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Producto</span>
                        <p className="text-sm font-bold text-slate-800 dark:text-slate-200">{returnProductSelected.name}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Precio Reembolso</span>
                        <p className="text-sm font-extrabold text-rose-600 dark:text-rose-400">${returnProductSelected.salePrice}</p>
                      </div>
                    </div>

                    {/* Indumentaria: lo más común no es devolver, es cambiar por otro talle */}
                    {useVariants && returnProductSelected.variantGroupId && (
                      <button
                        type="button"
                        onClick={() => {
                          const hermanas = variantsOfGroup(cachedProducts, returnProductSelected.variantGroupId)
                            .filter((v: any) => v.id !== returnProductSelected.id);
                          if (hermanas.length === 0) {
                            toast.error('Este modelo no tiene otros talles cargados');
                            return;
                          }
                          setExchangeSource(returnProductSelected);
                          setVariantGroupToPick({
                            baseName: returnProductSelected.baseName || returnProductSelected.name,
                            _isVariantGroup: true,
                            _variants: hermanas,
                          });
                        }}
                        className="w-full mt-1 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2"
                      >
                        <Repeat className="w-3.5 h-3.5" />
                        Cambiar por otro talle o color
                      </button>
                    )}
                  </motion.div>
                )}

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-1">Cantidad a Devolver</label>
                  <div className="flex items-center gap-3">
                    <input 
                      type="number" 
                      min="1" 
                      value={returnQty} 
                      onChange={(e) => setReturnQty(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-24 bg-slate-50 dark:bg-slate-800 border border-slate-305 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-extrabold text-slate-800 dark:text-slate-200 outline-none focus:bg-white focus:border-rose-500 transition-all" 
                    />
                    <span className="text-xs text-slate-500">unidades</span>
                  </div>
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <button 
                    onClick={() => { setShowReturnModal(false); focusSearch(); }}
                    className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button 
                    disabled={!returnProductSelected}
                    onClick={() => {
                      if (!returnProductSelected) return;
                      addToCart(returnProductSelected, undefined, returnQty, true);
                      setShowReturnModal(false);
                      setReturnProductSelected(null);
                      setReturnSearchQuery('');
                      setReturnQty(1);
                      focusSearch();
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold transition-all cursor-pointer"
                  >
                    Agregar Devolución
                  </button>
                </div>
              </div>
            </MotionDiv>
          </MotionDiv>
        )}
        
        <VentriFestejos key="ventri-festejos" practica={currentSession?.id === PRACTICE_SESSION_ID} sesion={currentSession?.id} />

        {unknownCode && (
          <UnknownCodeModal
            code={unknownCode}
            canCreate={canCreateProducts}
            reviewNote={!isAdmin}
            categories={cachedCategories || []}
            onClose={() => setUnknownCode(null)}
            onCreated={(product) => {
              // Al catálogo de la caja: el próximo escaneo ya lo encuentra
              setCachedProducts([product, ...usePOSStore.getState().products.filter((p: any) => p.id !== product.id)]);
              addItem(product, 1);
              setUnknownCode(null);
            }}
            onSell={({ name, price, quantity }) => {
              addToCart({ ...buildQuickSaleProduct(price), name, lineTag: unknownCode }, price, quantity);
              setUnknownCode(null);
            }}
          />
        )}

        {showQuickSale && (
          <QuickSaleModal
            onClose={() => setShowQuickSale(false)}
            onConfirm={(price, qty, description) => {
              // Con descripción: el renglón (ticket, historial) dice lo que se vendió y va aparte de las otras ventas rápidas
              addToCart(description ? { ...buildQuickSaleProduct(price), name: description, lineTag: description } : buildQuickSaleProduct(price), price, qty);
              setShowQuickSale(false);
            }}
          />
        )}

        {showVirtualPrompt && (
          <MotionDiv 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="fixed inset-0 z-[150] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowVirtualPrompt(false)}
          >
            <MotionDiv 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              onClick={(e) => e.stopPropagation()} 
              className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-300 dark:border-slate-700 flex flex-col p-6 space-y-4 font-sans text-slate-800 dark:text-slate-200"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-rose-600 animate-bounce" /> Registrar Carga Virtual {virtualType}
                </h3>
                <button onClick={() => setShowVirtualPrompt(false)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-400"><X className="w-5 h-5" /></button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Monto de la Carga</p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                  El sistema calculará el recargo correspondiente configurado (+{localStorage.getItem(virtualType === '1' ? 'virtual1_surcharge' : 'virtual2_surcharge') || '0'}%).
                </p>
              </div>

              <div>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold text-rose-500 dark:text-rose-455 select-none pointer-events-none z-10 leading-none">$</span>
                  <input 
                    type="number" 
                    step="1"
                    min="1"
                    autoFocus
                    value={virtualPromptValue} 
                    onChange={(e) => setVirtualPromptValue(e.target.value)} 
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const val = parseFloat(virtualPromptValue);
                        if (!isNaN(val) && val > 0) {
                          const pct = Number(localStorage.getItem(virtualType === '1' ? 'virtual1_surcharge' : 'virtual2_surcharge') || '0');
                          const surchargeVal = Math.round(val * (pct / 100));
                          const finalPrice = val + surchargeVal;
                          const barcode = (localStorage.getItem(virtualType === '1' ? 'virtual1_code' : 'virtual2_code') || (virtualType === '1' ? 'VIRTUAL1' : 'VIRTUAL2')).trim().toUpperCase();
                          const virtualProduct = {
                            id: `VIRTUAL_LOAD_${virtualType}`,
                            name: `CARGA VIRTUAL (${val}+${surchargeVal})`,
                            barcode,
                            salePrice: finalPrice,
                            categoryId: 'VIRTUAL',
                            unlimitedStock: true,
                            stock: 999999
                          };
                          addToCart(virtualProduct, finalPrice, 1);
                          setShowVirtualPrompt(false);
                          setVirtualPromptValue('');
                          setTimeout(() => searchRef.current?.focus(), 50);
                        }
                      }
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl pl-10 pr-4 py-3 text-2xl font-bold text-slate-800 dark:text-white outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-rose-500 transition-all" 
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button 
                  onClick={() => {
                    const val = parseFloat(virtualPromptValue);
                    if (!isNaN(val) && val > 0) {
                      const pct = Number(localStorage.getItem(virtualType === '1' ? 'virtual1_surcharge' : 'virtual2_surcharge') || '0');
                      const surchargeVal = Math.round(val * (pct / 100));
                      const finalPrice = val + surchargeVal;
                      const barcode = (localStorage.getItem(virtualType === '1' ? 'virtual1_code' : 'virtual2_code') || (virtualType === '1' ? 'VIRTUAL1' : 'VIRTUAL2')).trim().toUpperCase();
                      const virtualProduct = {
                        id: `VIRTUAL_LOAD_${virtualType}`,
                        name: `CARGA VIRTUAL (${val}+${surchargeVal})`,
                        barcode,
                        salePrice: finalPrice,
                        categoryId: 'VIRTUAL',
                        unlimitedStock: true,
                        stock: 999999
                      };
                      addToCart(virtualProduct, finalPrice, 1);
                      setShowVirtualPrompt(false);
                      setVirtualPromptValue('');
                      setTimeout(() => searchRef.current?.focus(), 50);
                    }
                  }}
                  className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-extrabold py-3.5 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
                >
                  <CheckCircle2 className="w-4.5 h-4.5" /> Confirmar Carga
                </button>
                <button onClick={() => setShowVirtualPrompt(false)} className="px-5 py-3.5 rounded-xl border border-slate-350 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs uppercase tracking-wider active:scale-95 transition-all cursor-pointer">
                  Cancelar
                </button>
              </div>
            </MotionDiv>
          </MotionDiv>
        )}

        {pricePromptProduct && (
          <MotionDiv 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="fixed inset-0 z-[150] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setPricePromptProduct(null)}
          >
            <MotionDiv 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              onClick={(e) => e.stopPropagation()} 
              className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-300 dark:border-slate-700 flex flex-col p-6 space-y-4 font-sans text-slate-800 dark:text-slate-200"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <DollarSign className="w-5 h-5 text-rose-600" /> {needsPrice(pricePromptProduct) ? 'Precio a completar' : 'Precio Personalizado'}
                </h3>
                <button onClick={() => setPricePromptProduct(null)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-400"><X className="w-5 h-5" /></button>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-bold text-slate-700 dark:text-slate-300">{pricePromptProduct.name}</p>
                <p className="text-[10px] text-slate-550 dark:text-slate-400">{needsPrice(pricePromptProduct) ? 'Este producto todavía no tiene precio. Lo que pongas queda guardado para las próximas ventas.' : 'Ingrese el precio para este producto en esta venta.'}</p>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-650 dark:text-slate-400 uppercase tracking-wider mb-2">Monto ($)</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold text-rose-500 dark:text-rose-455 select-none pointer-events-none z-10 leading-none">$</span>
                  <input 
                    type="number" 
                    step="0.01"
                    min="0"
                    autoFocus
                    value={promptPriceValue} 
                    onChange={(e) => setPromptPriceValue(e.target.value)} 
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const price = parseFloat(promptPriceValue);
                        if (!isNaN(price) && price >= 0) {
                          confirmPromptPrice(pricePromptProduct, price);
                        }
                      }
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl pl-10 pr-4 py-3 text-2xl font-bold text-slate-800 dark:text-white outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-rose-500 transition-all" 
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button 
                  onClick={() => {
                    const price = parseFloat(promptPriceValue);
                    if (!isNaN(price) && price >= 0) {
                      confirmPromptPrice(pricePromptProduct, price);
                    }
                  }}
                  className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-extrabold py-3.5 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
                >
                  <Check className="w-4.5 h-4.5" /> Agregar al Carrito
                </button>
                <button onClick={() => setPricePromptProduct(null)} className="px-5 py-3.5 rounded-xl border border-slate-350 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs uppercase tracking-wider active:scale-95 transition-all cursor-pointer">
                  Cancelar
                </button>
              </div>
            </MotionDiv>
          </MotionDiv>
        )}
        {qtyPromptProduct && (() => {
          const unitPrice = Number(qtyPromptProduct.salePrice) || 0;
          const weighted = isByWeight(qtyPromptProduct);
          const moneyMode = weighted && qtyPromptMode === 'money' && unitPrice > 0;
          const raw = (promptQtyValue || '').trim();
          // En $ el punto es de miles ("3.000"); en kg es decimal ("0.250")
          const typedQty = moneyMode
            ? parseFloat(raw.replace(/\./g, '').replace(',', '.'))
            : parseFloat(raw.replace(',', '.'));
          // Por kilo, un número entero grande es en gramos: "300" = 300 g
          const asGrams = weighted && !moneyMode && /^\d+$/.test(raw) && typedQty >= 50;
          let qty: number;
          if (raw === '') qty = weighted ? NaN : 1;
          else if (moneyMode) qty = Math.round((typedQty / unitPrice) * 1000) / 1000;
          else if (asGrams) qty = typedQty / 1000;
          else qty = typedQty;
          const validQty = !isNaN(qty) && qty > 0;
          const fmtKg = (kg: number) => kg < 1
            ? `${Math.round(kg * 1000).toLocaleString('es-AR')} g`
            : `${kg.toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg`;
          const setMode = (m: 'qty' | 'money') => {
            if (m === qtyPromptMode) return;
            setQtyPromptMode(m);
            setPromptQtyValue('');
            setTimeout(() => document.getElementById('qty-prompt-input')?.focus(), 0);
          };
          const closeQtyPrompt = () => { setQtyPromptProduct(null); focusSearch(); };
          const confirmQty = () => {
            if (!validQty) return;
            addToCart(qtyPromptProduct, undefined, qty);
            setQtyPromptProduct(null);
            setTimeout(() => searchRef.current?.focus(), 50);
            checkPromoSuggestion(qtyPromptProduct);
          };
          const bump = (dir: number) => {
            if (moneyMode) {
              const base = isNaN(typedQty) ? 0 : typedQty;
              const next = Math.round(base / 500) * 500 + dir * 500;
              if (next > 0) setPromptQtyValue(String(next));
              return;
            }
            if (weighted) {
              // De a 100 g, siempre en gramos para que se lea fácil
              const baseKg = validQty ? qty : 0;
              const nextG = Math.round(baseKg * 10) * 100 + dir * 100;
              if (nextG > 0) setPromptQtyValue(String(nextG));
              return;
            }
            const base = raw === '' || isNaN(typedQty) ? 1 : typedQty;
            const next = Math.round((base + dir) * 1000) / 1000;
            if (next > 0) setPromptQtyValue(String(next));
          };
          return (
          <div
            className="fixed inset-0 z-[150] bg-slate-900/50 flex items-center justify-center p-4"
            onClick={closeQtyPrompt}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-label="Cantidad del producto"
              className="keep-style bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800 font-sans"
            >
              <div className="flex items-start justify-between gap-3 px-5 pt-5">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{weighted ? '¿Cuánto lleva?' : 'Cantidad'}</p>
                  <h3 className="mt-1 text-lg font-extrabold leading-snug text-slate-900 dark:text-white break-words">{qtyPromptProduct.name}</h3>
                  {unitPrice > 0 && (
                    <p className="mt-0.5 text-[13px] font-semibold text-slate-500 dark:text-slate-400">{formatPrice(unitPrice)} {weighted ? 'el kilo' : 'c/u'}</p>
                  )}
                </div>
                <button onClick={closeQtyPrompt} className="p-1.5 -mr-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Cerrar">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="px-5 pt-4">
                {weighted && unitPrice > 0 && (
                  <div className="mb-3 grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800" role="tablist" aria-label="Pedir por peso o por plata">
                    {([['qty', 'Por peso (kg)'], ['money', 'Por plata ($)']] as const).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        role="tab"
                        aria-selected={qtyPromptMode === m}
                        onClick={() => setMode(m)}
                        className={`h-10 rounded-lg text-sm font-bold transition-colors ${qtyPromptMode === m ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-stretch gap-2">
                  <button type="button" onClick={() => bump(-1)} className="w-14 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center active:scale-95 transition-transform" aria-label="Restar uno">
                    <Minus className="w-5 h-5" />
                  </button>
                  <input
                    inputMode="decimal"
                    autoFocus
                    value={promptQtyValue}
                    onChange={(e) => {
                      const v = e.target.value;
                      // Si escriben "$" (o "k"/"g") cambia de modo, aunque el teclado no mande la tecla
                      if (weighted && unitPrice > 0 && v.includes('$')) setQtyPromptMode('money');
                      else if (weighted && /[kg]/i.test(v)) setQtyPromptMode('qty');
                      setPromptQtyValue(v.replace(/[^\d.,]/g, ''));
                    }}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); confirmQty(); }
                      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeQtyPrompt(); }
                      else if (e.key === 'ArrowUp') { e.preventDefault(); bump(1); }
                      else if (e.key === 'ArrowDown') { e.preventDefault(); bump(-1); }
                      // Atajos: "$" pasa a plata, "k" o "g" vuelve a peso
                      else if (weighted && unitPrice > 0 && e.key === '$') { e.preventDefault(); setMode('money'); }
                      else if (weighted && (e.key === 'k' || e.key === 'K' || e.key === 'g' || e.key === 'G')) { e.preventDefault(); setMode('qty'); }
                    }}
                    id="qty-prompt-input"
                    placeholder={moneyMode ? '$ 3000' : weighted ? '300 g' : '1'}
                    aria-label={moneyMode ? 'Monto en pesos' : weighted ? 'Peso' : 'Cantidad'}
                    className="flex-1 min-w-0 h-16 rounded-xl border-2 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center text-3xl font-black tabular-nums text-slate-900 dark:text-white placeholder:text-slate-300 dark:placeholder:text-slate-600 outline-none focus:border-rose-500 focus:ring-4 focus:ring-rose-500/15 transition-colors"
                  />
                  <button type="button" onClick={() => bump(1)} className="w-14 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center active:scale-95 transition-transform" aria-label="Sumar uno">
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
                {weighted && (
                  <div className="mt-3 flex items-center justify-between text-[13px]">
                    <span className="text-slate-500 dark:text-slate-400">{moneyMode ? 'Hay que cortar' : 'Peso'}</span>
                    <span className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white">
                      {validQty ? fmtKg(qty) : '—'}
                    </span>
                  </div>
                )}
                <div className={`${weighted ? 'mt-1' : 'mt-3'} flex items-center justify-between text-[13px]`}>
                  <span className="text-slate-500 dark:text-slate-400">Subtotal</span>
                  <span className="font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {validQty && unitPrice > 0 ? formatPrice(unitPrice * qty) : '—'}
                  </span>
                </div>
                {weighted && (
                  <p className="mt-2 text-[11.5px] text-slate-400 dark:text-slate-500">
                    {moneyMode ? 'Escribí la plata que pide el cliente. Tecla K vuelve a peso.' : 'Escribí 300 para 300 g, o 1,5 para un kilo y medio. Tecla $ para pedir por plata.'}
                  </p>
                )}
              </div>

              <div className="px-5 pt-4 pb-5 grid grid-cols-[1fr_auto] gap-2">
                <button
                  onClick={confirmQty}
                  disabled={!validQty}
                  className="h-12 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-colors"
                >
                  Agregar al carrito
                  <kbd className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/20 leading-none">Enter</kbd>
                </button>
                <button onClick={closeQtyPrompt} className="h-12 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold flex items-center gap-2">
                  Cancelar
                  <kbd className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 leading-none">Esc</kbd>
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {showHeldCartsModal && (
          <div className="fixed inset-0 z-[150] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div onClick={() => { setShowHeldCartsModal(false); focusSearch(); }} className="absolute inset-0" />
            <MotionDiv 
              {...(perfMode ? {} : { initial: { scale: 0.95, opacity: 0 }, animate: { scale: 1, opacity: 1 }, exit: { scale: 0.95, opacity: 0 } })}
              className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-400 dark:border-slate-700 flex flex-col p-6 space-y-4 font-sans text-slate-800 dark:text-slate-100"
            >
              <div className="flex items-center justify-between border-b border-slate-300 dark:border-slate-700 pb-3">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <History className="w-5 h-5 text-amber-500" /> Ventas en Espera
                </h3>
                <button onClick={() => { setShowHeldCartsModal(false); focusSearch(); }} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-400 cursor-pointer"><X className="w-5 h-5" /></button>
              </div>

              <div className="overflow-y-auto max-h-[350px] space-y-2 custom-scrollbar">
                {heldCarts.length === 0 ? (
                  <div className="py-10 text-center text-slate-400 dark:text-slate-500 flex flex-col items-center justify-center gap-2">
                    <History className="w-12 h-12 opacity-40 stroke-[1]" />
                    <p className="text-sm font-bold uppercase tracking-wider">No hay ventas en espera</p>
                  </div>
                ) : (
                  heldCarts.map((hc, hcIndex) => {
                    const itemCount = hc.cart.reduce((s, i) => s + i.quantity, 0);
                    const totalAmount = hc.cart.reduce((s, i) => s + i.price * i.quantity, 0);
                    const formattedDate = new Date(hc.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                    return (
                      <div
                        key={hc.id}
                        data-held-index={hcIndex}
                        onMouseEnter={() => setHeldCartIndex(hcIndex)}
                        className={`p-4 rounded-xl border-2 flex items-center justify-between gap-4 transition-colors ${
                          hcIndex === heldCartIndex
                            ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 dark:border-amber-600'
                            : 'bg-slate-50 dark:bg-slate-800/50 border-transparent'
                        }`}
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-extrabold text-sm text-slate-800 dark:text-slate-200 truncate">{hc.clientName}</p>
                          <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                            <span>Hora: {formattedDate}</span>
                            <span>•</span>
                            <span>{itemCount} {itemCount === 1 ? 'artículo' : 'artículos'}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-black text-sm text-slate-800 dark:text-slate-200">${totalAmount.toLocaleString('es-AR')}</span>
                          <button 
                            onClick={() => {
                              resumeCart(hc.id);
                              setShowHeldCartsModal(false);
                              focusSearch();
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-2 rounded-lg text-[10px] uppercase tracking-wider cursor-pointer active:scale-95 transition-all shadow-sm flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Reanudar
                          </button>
                          <button 
                            onClick={() => setHeldCartToDelete({ id: hc.id, clientName: hc.clientName })}
                            className="bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 font-extrabold p-2 rounded-lg cursor-pointer active:scale-95 transition-all"
                            title="Eliminar venta en espera"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="pt-2 flex items-center justify-between gap-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span><kbd className="font-mono font-bold px-1 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">↑ ↓</kbd> elegir</span>
                  <span><kbd className="font-mono font-bold px-1 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">Enter</kbd> reanudar</span>
                  <span><kbd className="font-mono font-bold px-1 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">Supr</kbd> eliminar</span>
                  <span><kbd className="font-mono font-bold px-1 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">Esc</kbd> cerrar</span>
                </p>
                <button onClick={() => { setShowHeldCartsModal(false); focusSearch(); }} className="px-5 py-2.5 rounded-xl border border-slate-400 dark:border-slate-750 text-slate-700 dark:text-slate-350 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs uppercase tracking-wider cursor-pointer">
                  Cerrar
                </button>
              </div>
            </MotionDiv>
          </div>
        )}

        {/* Modern Centered Confirm Modal for Deleting Held Cart */}
        {heldCartToDelete && (
          <div className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div onClick={() => setHeldCartToDelete(null)} className="absolute inset-0" />
            <MotionDiv 
              {...(perfMode ? {} : { initial: { scale: 0.95, opacity: 0 }, animate: { scale: 1, opacity: 1 }, exit: { scale: 0.95, opacity: 0 } })}
              className="relative w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800 text-center z-10 space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center">
                <Trash2 className="w-6 h-6 stroke-[2.2]" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  ¿Eliminar venta en espera?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  ¿Estás seguro de que deseas eliminar la venta en espera de <strong className="text-slate-800 dark:text-slate-200">"{heldCartToDelete.clientName}"</strong>? Esta acción no se puede deshacer.
                </p>
              </div>
              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setHeldCartToDelete(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs uppercase tracking-wider cursor-pointer transition-all active:scale-95"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    trailDeleteHeldCart(heldCartToDelete.id);
                    setHeldCartToDelete(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs uppercase tracking-wider cursor-pointer transition-all active:scale-95 shadow-md shadow-rose-600/20"
                >
                  Eliminar
                </button>
              </div>
            </MotionDiv>
          </div>
        )}

        {showHoldCartInputModal && (
          <div className="fixed inset-0 z-[160] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div onClick={() => { setShowHoldCartInputModal(false); focusSearch(); }} className="absolute inset-0" />
            <MotionDiv 
              {...(perfMode ? {} : { initial: { scale: 0.95, opacity: 0 }, animate: { scale: 1, opacity: 1 }, exit: { scale: 0.95, opacity: 0 } })}
              className="relative bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col p-6 space-y-5 font-sans text-slate-800 dark:text-slate-100 z-10"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-900 dark:text-white text-base tracking-tight">Poner Venta en Espera</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Guarda temporalmente el carrito actual</p>
                  </div>
                </div>
                <button 
                  onClick={() => { setShowHoldCartInputModal(false); focusSearch(); }} 
                  className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Nombre o Referencia del Cliente <span className="text-[10px] font-normal text-slate-400">(Opcional)</span>
                </label>
                <input 
                  type="text"
                  autoFocus
                  value={holdCartClientName}
                  onChange={(e) => setHoldCartClientName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const name = holdCartClientName.trim() || undefined;
                      holdCart(name);
                      setShowHoldCartInputModal(false);
                      setHoldCartClientName('');
                      toast.success('✅ Venta guardada en espera');
                      focusSearch();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setShowHoldCartInputModal(false);
                      focusSearch();
                    }
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-800 dark:text-white outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition-all placeholder:text-slate-400 placeholder:font-normal"
                  placeholder="Ej: Juan, Mesa 3, Mostrador..."
                />
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  💡 Si no indicas un nombre, se guardará automáticamente con un número correlativo.
                </p>
              </div>

              <div className="flex gap-3 pt-2">
                <button 
                  onClick={() => {
                    const name = holdCartClientName.trim() || undefined;
                    holdCart(name);
                    setShowHoldCartInputModal(false);
                    setHoldCartClientName('');
                    toast.success('✅ Venta guardada en espera');
                    focusSearch();
                  }}
                  className="flex-1 bg-slate-900 hover:bg-black dark:bg-white dark:hover:bg-slate-100 dark:text-slate-900 text-white font-extrabold py-3.5 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all cursor-pointer"
                >
                  <Check className="w-4 h-4" /> Guardar Venta
                </button>
                <button 
                  onClick={() => { setShowHoldCartInputModal(false); focusSearch(); }} 
                  className="px-5 py-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs uppercase tracking-wider active:scale-95 transition-all cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </MotionDiv>
          </div>
        )}

        {showCellularModal && (
          <div className="fixed inset-0 z-[150] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div onClick={() => setShowCellularModal(false)} className="absolute inset-0" />
            <MotionDiv 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-400 dark:border-slate-700 flex flex-col p-6 space-y-4 font-sans text-slate-800 dark:text-slate-100"
            >
              <div className="flex items-center justify-between border-b border-slate-300 dark:border-slate-700 pb-3">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-rose-600 animate-pulse" /> Conexión Móvil
                </h3>
                <button onClick={() => setShowCellularModal(false)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-400"><X className="w-5 h-5" /></button>
              </div>

              <div className="flex flex-col items-center text-center space-y-3">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {'Escaneá el código QR con la cámara de tu celular para entrar desde esta caja.'}
                </p>
                
                {cellularQrCodeUrl && (
                  <div className="p-3 bg-white rounded-2xl border border-slate-350 shadow-inner flex items-center justify-center">
                    <img src={cellularQrCodeUrl} alt="Server IP QR" className="w-[180px] h-[180px]" />
                  </div>
                )}
                
                <div className="w-full bg-slate-50 dark:bg-slate-850 p-3 rounded-xl border border-slate-300 dark:border-slate-700">
                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Enlace de Servidor</p>
                  <p className="text-xs font-extrabold text-rose-600 dark:text-rose-400 mt-1 select-all break-all">
                    {serverTunnelUrl || `http://${serverIpValue}:${sessionStorage.getItem('active_backend_port') || '3001'}`}
                  </p>
                </div>
                
                {!serverTunnelUrl && (
                  <p className="text-[9px] text-amber-600 dark:text-amber-500 font-bold uppercase tracking-tight">
                    ⚠️ Recuerda: El celular debe estar conectado al mismo Wi-Fi que esta PC.
                  </p>
                )}
              </div>

              <div className="pt-2 text-right">
                <button onClick={() => setShowCellularModal(false)} className="px-5 py-2.5 rounded-xl border border-slate-400 dark:border-slate-750 text-slate-700 dark:text-slate-350 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs uppercase tracking-wider cursor-pointer">
                  Cerrar
                </button>
              </div>
            </MotionDiv>
          </div>
        )}

        {/* Modal de Selección de Variante/Sabor de Combo */}
        {comboVariantModalPromo && (() => {
          const groupMap = new Map<string, any[]>();
          comboVariantModalPromo.products.forEach((pp: any, idx: number) => {
            const gId = pp.groupId || `single_${pp.productId}_${idx}`;
            if (!groupMap.has(gId)) groupMap.set(gId, []);
            groupMap.get(gId)!.push(pp);
          });
          const groups = Array.from(groupMap.entries());

          const handleConfirmComboSelection = () => {
            const metadata = groups.map(([gId, items]) => {
              const selectedPid = selectedComboVariants[gId] || items[0].productId;
              const selectedPP = items.find(i => i.productId === selectedPid) || items[0];
              const fullProd = cachedProducts.find(p => p.id === selectedPid) || selectedPP.product;
              return {
                productId: selectedPid,
                name: fullProd?.name || 'Producto',
                price: fullProd?.salePrice || 0,
                quantity: selectedPP.quantity || 1
              };
            });

            addPromoToCart(comboVariantModalPromo, cachedProducts, metadata);
            setComboVariantModalPromo(null);
          };

          return (
            <div className="fixed inset-0 z-[160] flex items-center justify-center p-4">
              <div 
                onClick={() => setComboVariantModalPromo(null)} 
                className="absolute inset-0 bg-black/60 backdrop-blur-xs" 
              />
              <MotionDiv 
                initial={{ scale: 0.9, opacity: 0, y: 15 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 15 }}
                className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[85vh] z-10"
              >
                {/* Header */}
                <div className="px-6 py-4 bg-gradient-to-r from-purple-50 via-white to-pink-50 dark:from-purple-950/30 dark:via-slate-900 dark:to-pink-950/20 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-black text-purple-600 dark:text-purple-400 uppercase tracking-widest bg-purple-100 dark:bg-purple-900/40 px-2.5 py-0.5 rounded-full inline-block mb-1">
                      Personalizar Combo
                    </span>
                    <h3 className="text-base font-black text-slate-800 dark:text-slate-100 tracking-tight flex items-center gap-2">
                      {comboVariantModalPromo.name}
                      <span className="text-emerald-600 dark:text-emerald-400 font-extrabold text-sm bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-lg">
                        ${comboVariantModalPromo.fixedPrice || 0}
                      </span>
                    </h3>
                  </div>
                  <button 
                    onClick={() => setComboVariantModalPromo(null)}
                    className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-full transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Content */}
                <div className="p-6 overflow-y-auto custom-scrollbar space-y-5">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Selecciona los sabores u opciones que llevará el cliente para descontar su stock real:
                  </p>

                  {groups.map(([gId, items], gIdx) => {
                    const selectedPid = selectedComboVariants[gId] || items[0].productId;
                    const reqQty = items[0].quantity || 1;

                    return (
                      <div key={gId} className="space-y-2.5 bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-750">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-purple-700 dark:text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                            Opción {gIdx + 1} ({reqQty} {reqQty === 1 ? 'unidad' : 'unidades'})
                          </span>
                          {items.length === 1 && (
                            <span className="text-[10px] font-bold text-slate-400 bg-white dark:bg-slate-800 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700">
                              Opción fija
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-2">
                          {items.map((pp: any) => {
                            const prod = cachedProducts.find(p => p.id === pp.productId) || pp.product;
                            const isSelected = selectedPid === pp.productId;
                            const isUnlimited = prod?.unlimitedStock ?? pp.product?.unlimitedStock;
                            const rawStock = prod?.stock !== undefined ? prod?.stock : pp.product?.stock;
                            const stock = typeof rawStock === 'number' ? rawStock : 0;

                            return (
                              <button
                                key={pp.productId}
                                type="button"
                                onClick={() => setSelectedComboVariants(prev => ({ ...prev, [gId]: pp.productId }))}
                                className={`w-full p-3 rounded-xl border-2 text-left flex items-center justify-between transition-all cursor-pointer ${
                                  isSelected
                                    ? 'border-purple-500 bg-white dark:bg-slate-800 shadow-md ring-2 ring-purple-100 dark:ring-purple-900/30'
                                    : 'border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-850 hover:border-purple-300 hover:bg-white'
                                }`}
                              >
                                <div className="min-w-0 flex-1 pr-2">
                                  <p className={`text-xs font-bold truncate ${isSelected ? 'text-purple-900 dark:text-purple-100' : 'text-slate-800 dark:text-slate-200'}`}>
                                    {prod?.name || 'Producto'}
                                  </p>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-[10px] text-slate-400 font-medium">
                                      ${prod?.salePrice || 0} c/u
                                    </span>
                                    {isUnlimited ? (
                                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40">
                                        Stock: Ilimitado
                                      </span>
                                    ) : (
                                      <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                                        stock < 0
                                          ? 'text-rose-600 font-black bg-rose-50 dark:bg-rose-950/40'
                                          : stock === 0
                                          ? 'text-amber-600 bg-amber-50 dark:bg-amber-950/40'
                                          : 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40'
                                      }`}>
                                        Stock: {stock} un.
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                                  isSelected 
                                    ? 'bg-purple-600 text-white shadow-sm' 
                                    : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                                }`}>
                                  {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Footer */}
                <div className="p-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setComboVariantModalPromo(null)}
                    className="py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmComboSelection}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-700 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-purple-200 dark:shadow-purple-950/50 transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4 stroke-[3]" /> Confirmar y Agregar Combo
                  </button>
                </div>
              </MotionDiv>
            </div>
          );
        })()}

        {/* Mobile Drawer Menu */}
        {showMobileMenu && (
          <div className="fixed inset-0 z-[200] flex justify-end md:hidden">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowMobileMenu(false)}
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            />
            {/* Drawer Body */}
            <motion.div
              initial={{ x: '105%' }}
              animate={{ x: 0 }}
              exit={{ x: '105%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="relative w-72 max-w-full bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col z-10 border-l border-slate-300 dark:border-slate-800 outline-none"
            >
              <div className="p-4 border-b border-slate-350 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50">
                <span className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Menú de Acciones</span>
                <button onClick={() => setShowMobileMenu(false)} className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-655 dark:text-slate-400"><X className="w-5 h-5" /></button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                <button onClick={() => { setShowMobileMenu(false); setShowHistorial(true); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-750 font-bold text-sm transition-all text-left">
                  <History className="w-4 h-4 text-slate-550" /> Historial
                </button>
                <button onClick={() => { setShowMobileMenu(false); if (currentSession) setShowGastos(true); else toast.error('No hay caja abierta'); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-750 font-bold text-sm transition-all text-left">
                  <Receipt className="w-4 h-4 text-slate-550" /> Gastos
                </button>
                <button onClick={() => { setShowMobileMenu(false); if (currentSession) setShowCobroCtaCte(true); else toast.error('No hay caja abierta'); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-750 font-bold text-sm transition-all text-left">
                  <DollarSign className="w-4 h-4 text-emerald-500" /> Cuentas Corrientes
                </button>
                                {usesPreorders && workRole !== 'CHOFER' && (
                  <button onClick={() => { setShowMobileMenu(false); navigate('/preventa'); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 font-bold text-sm transition-all text-left">
                    <ClipboardList className="w-4 h-4 text-sky-600" /> Preventa: tomar pedidos
                  </button>
                )}
                                {usesPreorders && workRole !== 'VENDEDOR' && (
                  <button onClick={() => { setShowMobileMenu(false); navigate('/reparto'); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 font-bold text-sm transition-all text-left">
                    <Truck className="w-4 h-4 text-sky-600" /> Reparto: entregas y rendición
                  </button>
                )}
                                {usesPreorders && !workRole && (
                  <button onClick={() => { setShowMobileMenu(false); navigate('/empezar'); }} className="w-full py-2 text-[12.5px] font-semibold text-slate-500 text-center">
                    Cambiar lo que hago en este equipo
                  </button>
                )}
                <button onClick={() => { setShowMobileMenu(false); setShowProveedores(true); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-750 font-bold text-sm transition-all text-left">
                  <Truck className="w-4 h-4 text-slate-550" /> Proveedores
                </button>
                <button 
                  onClick={async () => {
                    setShowMobileMenu(false);
                    try {
                      const { data } = await api.get('/cash/server-ip');
                      const activePort = sessionStorage.getItem('active_backend_port') || '3001';
                      const port = window.location.port ? window.location.port : activePort;
                      const baseUrl = `http://${data.ip}:${port}`;
                      const token = localStorage.getItem('accessToken') || '';
                      const userObj = localStorage.getItem('user') || '';
                      const serverUrl = `${baseUrl}/?token=${token}&user=${encodeURIComponent(userObj)}`;
                      const qrUrl = await QRCode.toDataURL(serverUrl);
                      setCellularQrCodeUrl(qrUrl);
                      setServerIpValue(data.ip);
                      setServerTunnelUrl('');
                      setShowCellularModal(true);
                    } catch (err) {
                      toast.error('No se pudo obtener la IP del servidor');
                    }
                  }}
                  className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-750 font-bold text-sm transition-all text-left"
                >
                  <Smartphone className="w-4 h-4 text-rose-500" /> Conectar Celular
                </button>
                <button 
                  onClick={() => {
                    setShowMobileMenu(false);
                    setProfileOldPassword('');
                    setProfileNewPassword('');
                    setShowPasswords(false);
                    setShowProfile(true);
                  }} 
                  className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-750 font-bold text-sm transition-all text-left"
                >
                  <User className="w-4 h-4 text-slate-550" /> Mi Cuenta ({user?.username})
                </button>
                <button onClick={() => { setShowMobileMenu(false); setTheme(theme === 'light' ? 'dark' : 'light'); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-750 font-bold text-sm transition-all text-left">
                  {theme === 'light' ? <Moon className="w-4 h-4 text-rose-500" /> : <Sun className="w-4 h-4 text-amber-500" />} {theme === 'light' ? 'Modo Oscuro' : 'Modo Claro'}
                </button>
                <button onClick={() => { setShowMobileMenu(false); if (isAdmin) navigate('/dashboard'); else setShowAdminPrompt(true); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-750 font-bold text-sm transition-all text-left">
                  <Settings className="w-4 h-4 text-slate-550" /> Configuración
                </button>
                {/* Elegir el servidor solo en el programa de la PC: en el celular la caja es la de la dirección */}
                {(window as any).__TAURI__ && <button onClick={() => { setShowMobileMenu(false); localStorage.removeItem('server_ip'); localStorage.removeItem('connection_mode'); logout(); navigate('/setup'); }} className="w-full flex items-center gap-3 py-3 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 font-bold text-sm transition-all text-left">
                  <Server className="w-4 h-4 text-slate-550" /> Seleccionar Servidor
                </button>}
              </div>
              <div className="p-4 border-t border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                <button onClick={() => { setShowMobileMenu(false); logout(); }} className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm transition-all">
                  <LogOut className="w-4 h-4" /> Cerrar Sesión
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Floating Combo Suggestion Toast - Non-intrusive, never covers cart, timer works in perfMode */}
      <AnimatePresence>
        {suggestedPromo && (
          <motion.div 
            initial={{ opacity: 0, y: 30, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="fixed bottom-6 left-6 z-50 w-[calc(100vw-3rem)] sm:w-[380px] bg-white dark:bg-slate-900 border-2 border-rose-500 dark:border-rose-600 rounded-2xl shadow-2xl p-4 flex flex-col gap-3 select-none keep-animated"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-200 dark:border-rose-800 shrink-0">
                  <Tag className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black text-rose-600 dark:text-rose-400 uppercase tracking-widest leading-none">
                      ¡Llevá el Combo!
                    </span>
                    <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded leading-none">
                      {Math.ceil((promoProgress / 100) * 10)}s
                    </span>
                  </div>
                  <p className="text-xs font-black text-slate-900 dark:text-white mt-1 truncate max-w-[220px]">
                    {suggestedPromo.promo.name}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setSuggestedPromo(null)} 
                className="p-1 hover:bg-rose-100 dark:hover:bg-rose-900/20 rounded-lg text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                title="Cerrar sugerencia"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            {/* Missing items */}
            <div className="space-y-1.5 max-h-24 overflow-y-auto pr-1 custom-scrollbar">
              {suggestedPromo.missingItems.map((item: any, idx: number) => (
                <div key={idx} className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 truncate max-w-[230px]">{item.product.name}</span>
                  <span className="font-black text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 rounded border border-rose-200 dark:border-rose-800 shrink-0 font-mono text-[11px]">
                    +{item.quantity}
                  </span>
                </div>
              ))}
            </div>

            {/* Special promo price banner */}
            <div className="flex items-center justify-between gap-2 bg-rose-600 text-white px-3 py-2 rounded-xl font-bold">
              <span className="text-[10px] uppercase tracking-wider font-extrabold">Precio Especial:</span>
              <span className="text-base font-black font-mono">{formatPrice(suggestedPromoPrice)}</span>
            </div>
            
            {/* Action buttons */}
            <div className="flex gap-2">
              <button 
                onClick={() => {
                  if (suggestedPromo.missingItems && suggestedPromo.missingItems.length > 0) {
                    suggestedPromo.missingItems.forEach((mItem: any) => {
                      addToCart(mItem.product, undefined, mItem.quantity);
                    });
                  } else {
                    applySuggestedPromo(suggestedPromo.promo, cachedProducts);
                  }
                  setSuggestedPromo(null);
                }}
                className="flex-1 bg-slate-900 hover:bg-black dark:bg-white dark:text-slate-900 text-white py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer text-center active:scale-95 shadow-sm"
              >
                FUSIONAR COMBO
              </button>
              <button 
                onClick={() => setSuggestedPromo(null)}
                className="px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer text-center active:scale-95 border border-slate-200 dark:border-slate-700"
              >
                Ignorar
              </button>
            </div>

            {/* Countdown progress bar with keep-animated */}
            <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
              <div 
                className="h-full bg-rose-600 keep-animated transition-[width] duration-75 ease-linear"
                style={{ width: `${promoProgress}%` }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hidden printable receipt for 1-click reprinting */}
      {reprintSale && (
        <div id="printable-receipt" style={{ display: 'none' }}>
          <style>{ticketPrintCss()}</style>
          {/* El mismo ticket que al cobrar: con la factura y su CAE si la venta se facturó */}
          <TicketReceipt
            createdSale={reprintSale}
            storeName={(localStorage.getItem('gd_store_name') || 'Ventra POS').toUpperCase()}
            invoice={reprintInvoice?.doc}
            invoiceQr={reprintInvoice?.qr}
            reprint
            formatPrice={formatPrice}
          />
        </div>
      )}
    </>
  );
}
