import { useState, useEffect, useRef, useMemo } from 'react';
import { diningInCart, usePOSStore, WALK_IN_TRADE, isWalkInTrade } from '../../stores/posStore';
import { motion } from 'framer-motion';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { X, Banknote, CreditCard, Smartphone, Shuffle, Check, Printer, CornerDownLeft, QrCode, AlertCircle, AlertTriangle, HelpCircle , FileText, Maximize2, Clock, Loader2, User } from 'lucide-react';
import InvoiceModal, { nombreComprobante, numeroComprobante, qrImagen } from './InvoiceModal';
import TicketReceipt from './TicketReceipt';
import SalesNotePreview from './SalesNotePreview';
import SaleA5Preview, { printSaleA5 } from './SaleA5Sheet';
import { canPrintSilently, getAutoPrintInvoice, printSilently, printFailMessage } from '../../utils/ticketPrinter';
import { ticketPrintCss } from '../../utils/ticketLook';
import { MangoIcon } from '../common/MangoLogo';
import { useAutoTour } from '../common/tour/GuidedTour';
import { useBusinessStore } from '../../stores/businessStore';
import { saleNote, comandaOf } from './gastro';
import { chargeTurnosOfSale } from './turnoCobro';
import { useTourStore } from '../common/tour/tourStore';
import { lockShortcuts, isFunctionKey } from '../../utils/shortcutLock';
import { hasFeature, tradeListName } from '../../stores/businessStore';
import { getPointTerminals, isMercadoPagoMethod } from '../../utils/mpPoint';
import PointChargeOverlay from './PointChargeOverlay';
import SplitPays, { splitPayments } from './SplitPays';
import SaleAddressPicker from '../clients/SaleAddressPicker';
import { useAuthStore } from '../../stores/authStore';
import { COMING_SOON } from '../../utils/comingSoon';
import { applyManualSurcharge, applyTotalAdjustment, manualSurchargeNote, parseSurchargeValue, roundedTotal, roundingNote, roundingOptions, serviceItems, servicesTotal, type ManualSurcharge, type Rounding, type ServiceCharge } from '../mobile/checkout';
import { linkPendingPayment, PENDING_TOAST } from '../../services/pendingPayments';

// Native Web Audio API chime for sale completion (Zero external audio file dependencies)
function playSaleSuccessSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const now = ctx.currentTime;
    // Pleasant 3-note harmonic arpeggio (B5 -> E6 -> B6) mimicking cash register bell
    const notes = [
      { freq: 987.77, start: 0, duration: 0.12 },
      { freq: 1318.51, start: 0.10, duration: 0.14 },
      { freq: 1975.53, start: 0.22, duration: 0.35 }
    ];

    notes.forEach(({ freq, start, duration }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0, now + start);
      gain.gain.linearRampToValueAtTime(0.18, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + start);
      osc.stop(now + start + duration);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1200);
  } catch (e) {
    // Audio autoplay restrictions or unsupported
  }
}

/** Cliente de la venta en el cobro: Consumidor final o uno de la lista, con buscador */
function SaleClientPicker({ onPick }: { onPick: (client: any | null) => void }) {
  const client = usePOSStore((s) => s.selectedClient);
  const clients = usePOSStore((s) => s.clients);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (clients || []).filter((c: any) => c.isActive !== false && (!t || `${c.name} ${c.locality || ''} ${c.cuit || ''} ${c.dni || ''}`.toLowerCase().includes(t))).slice(0, 40);
  }, [clients, q]);
  const pick = (c: any | null) => {
    usePOSStore.getState().setSelectedClient(c);
    onPick(c && !isWalkInTrade(c) ? c : null);
    setOpen(false);
    setQ('');
  };
  const trade = client?.priceList === 'TRADE';
  const walkIn = isWalkInTrade(client);
  return (
    <div className="mb-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
      <div className="flex items-center gap-2 px-3 py-2">
        <User className="w-4 h-4 text-slate-500 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-bold text-slate-800 dark:text-slate-100 truncate">{client ? client.name : 'Consumidor final'}{walkIn ? ' (sin registrar)' : ''}</p>
          {trade && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">Precio {tradeListName().toLowerCase()}</p>}
        </div>
        {client && !walkIn && (
          <button type="button" onClick={() => pick(null)} className="text-[12px] font-semibold text-slate-500 hover:text-rose-600 px-2 py-1 cursor-pointer">Consumidor final</button>
        )}
        {!client && (
          <button type="button" onClick={() => pick(WALK_IN_TRADE)} title="Sin registrar al cliente: la venta sigue a Consumidor final" className="text-[12px] font-bold text-amber-700 hover:underline px-2 py-1 cursor-pointer">Precio {tradeListName().toLowerCase()}</button>
        )}
        {walkIn && (
          <button type="button" onClick={() => pick(null)} className="text-[12px] font-semibold text-slate-500 hover:text-rose-600 px-2 py-1 cursor-pointer">Precio minorista</button>
        )}
        <button type="button" onClick={() => setOpen(!open)} className="text-[12px] font-bold text-teal-700 dark:text-teal-400 hover:underline px-2 py-1 cursor-pointer">
          {client ? 'Cambiar' : 'Elegir cliente'}
        </button>
      </div>
      {open && (
        <div className="border-t border-slate-200 dark:border-slate-700 p-2 space-y-1.5">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } if (e.key === 'Enter' && list[0]) { e.preventDefault(); e.stopPropagation(); pick(list[0]); } }}
            placeholder="Buscar cliente..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm outline-none focus:ring-1 focus:ring-teal-500"
          />
          <div className="max-h-40 overflow-y-auto">
            {list.map((c: any) => (
              <button key={c.id} type="button" onClick={() => pick(c)} className="w-full px-2 py-1.5 rounded-lg text-left text-[13px] flex items-center justify-between hover:bg-white dark:hover:bg-slate-800 cursor-pointer">
                <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{c.name}</span>
                <span className="text-[10.5px] shrink-0 ml-2 text-slate-500">
                  {c.priceList === 'TRADE' ? <b className="text-amber-700">{tradeListName()}</b> : c.locality || ''}
                </span>
              </button>
            ))}
            {list.length === 0 && <p className="text-center py-2 text-xs text-slate-400">No hay clientes con esa búsqueda</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Recargos por medio de pago (Configuración). Quedan guardados entre un cobro y otro: antes se
 * pedían al abrir y, si el cajero elegía tarjeta y confirmaba antes de que llegaran (PC lenta), la
 * venta salía sin el recargo. Si todavía no llegaron nunca, confirmar los espera (ver handleConfirm).
 */
let surchargesCache: any[] | null = null;
let surchargesLoading: Promise<any[] | null> | null = null;
function loadSurcharges(): Promise<any[] | null> {
  if (!surchargesLoading) {
    surchargesLoading = api.get('/surcharges')
      .then((res) => { surchargesCache = Array.isArray(res.data) ? res.data : []; return surchargesCache; })
      // Sin respuesta (servidor caído): sin recargos, como antes, así se puede cobrar igual
      .catch(() => { surchargesCache = surchargesCache ?? []; return surchargesCache; })
      .finally(() => { surchargesLoading = null; });
  }
  return surchargesLoading;
}

// Formateadores de plata armados una sola vez (crearlos en cada precio que se dibuja es lento)
const ARS_WHOLE = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const ARS_CENTS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export default function PaymentModal({ total, sessionId, onClose, onSuccess, onSaleRegistered, isDebtPayment, debtClient, onSurchargeChange, onServicesChange, practice, splitParts = 0 }: { /** Mesa dividida en partes iguales: entre cuántos */ splitParts?: number; total: number; sessionId: string; onClose: () => void; onSuccess: () => void; /** La venta ya quedó registrada (antes de la pantalla de "Venta registrada"): la caja no debe dejar ese ticket armado */ onSaleRegistered?: (sale: any) => void; isDebtPayment?: boolean; debtClient?: any; onSurchargeChange?: (surcharge: number) => void; /** Total de los cargos por servicio, para mostrarlo en la caja */ onServicesChange?: (amount: number) => void; /** Modo práctica del recorrido: muestra un cobro en efectivo y nunca registra la venta */ practice?: boolean }) {
  const storeName = (localStorage.getItem('gd_store_name') || 'Ventra POS').toUpperCase();
  const { cart, getCartItemsWithDiscounts, getCheckoutPayload, products: allProducts, setLastSale } = usePOSStore();
  /**
   * Solo los productos del ticket. Los cálculos del cobro (recargos, redondeo, nombres) buscan
   * cada renglón en esta lista: antes recorrían el catálogo entero (miles de productos) varias
   * veces por renglón en cada tecla, y en una PC lenta el cobro se sentía pesado.
   */
  const products = useMemo(() => {
    const ids = new Set<string>(cart.map((i: any) => i.productId));
    for (const i of cart as any[]) (i.productsMetadata || []).forEach((m: any) => ids.add(m.productId));
    try { getCheckoutPayload().forEach((i) => ids.add(i.productId)); } catch { /* el carrito manda */ }
    return (allProducts || []).filter((p: any) => ids.has(p.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allProducts, cart]);
  useAutoTour('payment', !isDebtPayment && !practice);

  // Mientras se cobra, ningún atajo F del sistema responde (ni los del navegador,
  // como F5 que recargaría la página): solo se usa esta ventana.
  useEffect(() => {
    const release = lockShortcuts();
    const swallowFKeys = (e: KeyboardEvent) => {
      if (isFunctionKey(e)) e.preventDefault();
    };
    window.addEventListener('keydown', swallowFKeys, true);
    return () => {
      release();
      window.removeEventListener('keydown', swallowFKeys, true);
    };
  }, []);
  // Se lee una vez al abrir el cobro: leída en cada dibujo era una lista nueva cada vez y los
  // atajos de teclado se volvían a enganchar con cada tecla
  const [posnets] = useState(() => {
    const stored = localStorage.getItem('posnet_configs');
    if (stored) {
      try {
        return JSON.parse(stored) as { id: string; name: string }[];
      } catch {}
    }
    return [
      { id: 'CLOVER', name: 'Clover' },
      { id: 'MERCADOPAGO', name: 'MercadoPago' }
    ];
  });

  /**
   * Atajos de teclado de los medios de pago: un número distinto para cada uno, en el orden en que
   * se ven (efectivo, posnets, mixto, cuenta corriente). Pasado el 9 el medio queda sin atajo.
   */
  const methodOrder = ['CASH', ...posnets.map((p) => p.id), 'MIXED', ...(isDebtPayment ? [] : ['DEBT'])];
  const shortcutOf = (key: string) => {
    const n = methodOrder.indexOf(key) + 1;
    return n >= 1 && n <= 9 ? String(n) : '';
  };

  const [paymentType, setPaymentType] = useState<string | null>(splitParts > 1 ? 'SPLIT' : null);
  /** Partes iguales: con qué paga cada uno */
  const [splitMethods, setSplitMethods] = useState<(string | null)[]>(() => Array.from({ length: splitParts }, () => null));
  const splitReady = splitMethods.every(Boolean);
  /** Se está cobrando la cuenta de una mesa (o un pedido del Salón) */
  const [ofTable] = useState(() => !isDebtPayment && !!diningInCart(usePOSStore.getState()));
  // Maquinitas Point de esta caja (Configuración → Integraciones) y el cobro en curso
  const [pointTerminals] = useState(() => getPointTerminals());
  const [pointCharge, setPointCharge] = useState<{ amount: number } | null>(null);

  const [mixedMethod1, setMixedMethod1] = useState<string>('CASH');
  const [mixedMethod2, setMixedMethod2] = useState<string>(posnets[0]?.id || 'CLOVER');
  const [mixedAmount1, setMixedAmount1] = useState(0);
  const [mixedAmount2, setMixedAmount2] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  
  const [clients, setClients] = useState<any[]>([]);
  // Distribuidora: el cliente elegido en la caja ya viene puesto para la cuenta corriente
  const [selectedClientId, setSelectedClientId] = useState<string>(() => (hasFeature('delivery') ? usePOSStore.getState().selectedClient?.id || '' : ''));
  /** Distribuidora: la venta queda a nombre del cliente elegido en la caja (nota de venta, remito, factura) */
  const saleClientId = () => (hasFeature('delivery') ? usePOSStore.getState().selectedClient?.id || undefined : undefined);
  const [clientSearch, setClientSearch] = useState('');
  const [pickedUpBy, setPickedUpBy] = useState('');
  /** Escuela (sucursal) del cliente a la que va la venta; '' = la dirección de la ficha */
  const [clientAddressId, setClientAddressId] = useState('');
  const [isAcopio, setIsAcopio] = useState(false);

   const [showSuccess, setShowSuccess] = useState(false);
   // Facturación electrónica: sólo se ofrece si el comercio la tiene activada
   const [fiscalEnabled, setFiscalEnabled] = useState(false);
   const [fiscalConfig, setFiscalConfig] = useState<any | null>(null);
   const [showInvoice, setShowInvoice] = useState(false);
   /** Comprobante ya emitido para esta venta: bloquea volver a facturar e imprime el CAE */
   const [invoice, setInvoice] = useState<any | null>(null);
   const [invoiceQr, setInvoiceQr] = useState<string | null>(null);
   /** Factura automática: esperando el CAE, en cola (sin conexión) o rechazada */
   const [autoInvoice, setAutoInvoice] = useState<null | 'waiting' | 'queued' | 'rejected'>(null);
   const [autoInvoiceError, setAutoInvoiceError] = useState<string | null>(null);
   const [showPreview, setShowPreview] = useState(false);
  const [bigPreview, setBigPreview] = useState(false);
  // Distribuidora: vista previa de la nota de venta y el remito
  const [showSalesNote, setShowSalesNote] = useState(false);
  /** Hoja A5 de la venta (precios grandes, para revendedores) */
  const [showA5, setShowA5] = useState(false);
   const [createdSale, setCreatedSale] = useState<any>(null);

  // Los del cobro anterior están al instante; se actualizan apenas abre (ver loadSurcharges)
  const [surcharges, setSurcharges] = useState<any[]>(() => surchargesCache || []);
  useEffect(() => {
    let vivo = true;
    loadSurcharges().then((list) => { if (vivo && list) setSurcharges(list); });
    return () => { vivo = false; };
  }, []);

  /** Recargo puesto a mano al cobrar: monto fijo o porcentaje sobre el ticket, con motivo opcional */
  const [manualSurcharge, setManualSurcharge] = useState<ManualSurcharge | null>(null);
  const [surchargeEditor, setSurchargeEditor] = useState<{ mode: 'FIXED' | 'PCT'; value: string; reason: string } | null>(null);  // Cargos por servicio (barra, armado, envío): renglones con nombre y monto, sin stock ni costo
  const [services, setServices] = useState<ServiceCharge[]>([]);
  const [serviceEditor, setServiceEditor] = useState<{ index: number | null; name: string; amount: string } | null>(null);
  /** Redondeo del total ($12.380 → $12.300 o $12.400): se recalcula si cambia el ticket o el medio */
  const [rounding, setRounding] = useState<Rounding | null>(null);
  const surchargeEditorRef = useRef(false);
  surchargeEditorRef.current = !!surchargeEditor || !!serviceEditor;
  const manualSurchargeAllowed = !isDebtPayment && !practice;
  const applySurchargeEditor = () => {
    if (!surchargeEditor) return;
    const value = parseSurchargeValue(surchargeEditor.mode, surchargeEditor.value);
    if (!Number.isFinite(value) || value <= 0) { setManualSurcharge(null); setSurchargeEditor(null); return; }
    if (surchargeEditor.mode === 'PCT' && value > 1000) { toast.error('El porcentaje es demasiado alto'); return; }
    setManualSurcharge({ mode: surchargeEditor.mode, value, reason: surchargeEditor.reason.trim().slice(0, 60) });
    setSurchargeEditor(null);
  };
  const applyServiceEditor = () => {
    if (!serviceEditor) return;
    const amount = parseSurchargeValue('FIXED', serviceEditor.amount);
    if (!Number.isFinite(amount) || amount <= 0) { toast.error('Poné el monto del servicio'); return; }
    const item = { name: serviceEditor.name.trim().slice(0, 80) || 'Cargo por servicio', amount };
    setServices((list) => (serviceEditor.index === null ? [...list, item] : list.map((sv, i) => (i === serviceEditor.index ? item : sv))));
    setServiceEditor(null);
  };
  // Enter aplica el editor que esté abierto (recargo o servicio)
  const applySurchargeEditorRef = useRef(applySurchargeEditor);
  applySurchargeEditorRef.current = serviceEditor ? applyServiceEditor : applySurchargeEditor;

  const processingRef = useRef(false);
  /**
   * Id de esta venta, elegido en la caja al abrir el cobro. Si el pedido se manda dos veces (la
   * respuesta tardó o se cortó y se reintentó, o se guardó sin conexión), el servidor registra una
   * sola venta con este id.
   */
  const saleIdRef = useRef<string>((typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `pos-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  /**
   * Cerrar el cobro (cruz, clic afuera o Escape). Mientras la venta se está guardando o se cobra en
   * la maquinita no se cierra: si se cerrara, la venta se registra igual y el ticket queda armado
   * para cobrarlo otra vez (así se duplicaban ventas con otro medio de pago).
   */
  const requestClose = () => {
    if (processingRef.current || pointCharge) return;
    onClose();
  };
  // Confirmación del consumo propio (dentro del cobro, con el estilo de la app). Mientras está
  // abierta, Enter confirma y Escape cancela: no finalizan la venta ni cierran el cobro.
  const [askConsumption, setAskConsumption] = useState(false);
  const askConsumptionRef = useRef(false);
  askConsumptionRef.current = askConsumption;
  const registerConsumptionRef = useRef<() => void>(() => {});

  const getSurchargeForCategory = (categoryId: string, method: string) => {
    if (!method || method === 'CASH' || method === 'DEBT') return 0;
    const match = surcharges.find(s => s.categoryId === categoryId && s.paymentMethods.includes(method));
    return match ? match.percentage : 0;
  };

  /**
   * Pago mixto: lo que se paga con el medio sin recargo (o con menos) cubre primero los productos
   * que tienen recargo. Si el efectivo alcanza para los cigarrillos, no hay recargo; si alcanza para
   * una parte, el recargo es solo sobre lo que falta. Devuelve el porcentaje efectivo de cada ítem.
   * El monto del segundo pago se calcula del total con recargo, por eso se repite hasta que se asienta.
   */
  const mixedSurchargePercents = (items: any[]): number[] => {
    const rows = items.map((item) => {
      const product = products?.find((p: any) => p.id === item.productId);
      const categoryId = item.categoryId || product?.categoryId;
      const base = (item.price ?? (product ? product.salePrice : 0)) * item.quantity;
      const p1 = categoryId ? getSurchargeForCategory(categoryId, mixedMethod1) : 0;
      const p2 = categoryId ? getSurchargeForCategory(categoryId, mixedMethod2) : 0;
      return { base, p1, p2 };
    });
    // Primero los que más ahorran si los cubre el medio más barato
    const order = rows.map((_, i) => i).filter((i) => rows[i].p1 !== rows[i].p2 && rows[i].base > 0)
      .sort((a, b) => Math.abs(rows[b].p1 - rows[b].p2) * rows[b].base - Math.abs(rows[a].p1 - rows[a].p2) * rows[a].base);
    const baseTotal = rows.reduce((s, r) => s + r.base, 0);
    let pcts = rows.map((r) => (r.p1 === r.p2 ? r.p1 : 0));
    let surcharge = 0;
    for (let round = 0; round < 6; round++) {
      // El primer pago lo escribe el cajero; el segundo es lo que falta (total con recargo - primero)
      const budget = [Math.max(0, mixedAmount1), Math.max(0, baseTotal + surcharge - mixedAmount1)];
      const next = rows.map((r) => (r.p1 === r.p2 ? r.p1 : 0));
      for (const i of order) {
        const r = rows[i];
        const cheap = r.p1 < r.p2 ? 0 : 1;
        const covered = Math.min(budget[cheap], r.base);
        budget[cheap] -= covered;
        const lowP = Math.min(r.p1, r.p2);
        const highP = Math.max(r.p1, r.p2);
        next[i] = (covered * lowP + (r.base - covered) * highP) / r.base;
      }
      const nextSurcharge = rows.reduce((s, r, i) => s + r.base * next[i] / 100, 0);
      pcts = next;
      if (Math.abs(nextSurcharge - surcharge) < 0.5) break;
      surcharge = nextSurcharge;
    }
    return pcts;
  };

  const getAdjustedTotalAndItems = () => {
    let totalSurcharge = 0;
    const surchargedProductsList: { name: string; originalPrice: number; newPrice: number; percentage: number }[] = [];
    
    const baseItems = getCheckoutPayload();
    const mixedPct = paymentType === 'MIXED' ? mixedSurchargePercents(baseItems) : [];

    const adjustedItems = baseItems.map((item, index) => {
      const product = products?.find((p: any) => p.id === item.productId);
      const categoryId = item.categoryId || product?.categoryId;
      
      if (!categoryId || paymentType === 'DEBT' || paymentType === 'CASH' || !paymentType) {
        return { ...item };
      }
      
      let percentage = 0;
      if (paymentType === 'MIXED') {
        percentage = mixedPct[index] || 0;
      } else if (paymentType === 'SPLIT') {
        percentage = splitMethods.reduce((t, m) => t + getSurchargeForCategory(categoryId, m || 'CASH'), 0) / splitMethods.length;
      } else if (paymentType) {
        percentage = getSurchargeForCategory(categoryId, paymentType);
      }
      
      if (percentage > 0) {
        const originalPrice = item.price ?? (product ? product.salePrice : 0);
        // Round surcharge per unit to nearest integer peso to avoid fractional decimals
        const surchargePerUnit = Math.round(originalPrice * (percentage / 100));
        const newPrice = originalPrice + surchargePerUnit;
        
        totalSurcharge += surchargePerUnit * item.quantity;
        
        const productName = product ? product.name : (item.productId === 'VIRTUAL_LOAD_1' ? 'Carga Virtual 1' : item.productId === 'VIRTUAL_LOAD_2' ? 'Carga Virtual 2' : 'Producto');
        surchargedProductsList.push({
          name: productName,
          originalPrice,
          newPrice,
          percentage: Number(percentage.toFixed(1))
        });
        
        return {
          ...item,
          price: newPrice
        };
      }
      
      return { ...item };
    });
    
    // Recargo a mano (barra, servicio, envío): repartido entre los productos
    const { items: withManual, manualTotal } = applyManualSurcharge(baseItems, adjustedItems, products, manualSurcharge);
    // Los servicios van al final, aparte de los productos y sin recargos
    const finalItems = manualSurchargeAllowed ? [...withManual, ...serviceItems(services)] : withManual;
    const serviceTotal = manualSurchargeAllowed ? servicesTotal(services) : 0;

    const beforeRounding = Math.round((total + totalSurcharge + manualTotal + serviceTotal) * 100) / 100;

    // Redondeo: la diferencia se reparte entre los productos (precio real de cada uno)
    let roundingTotal = 0;
    let roundedItems = finalItems;
    if (rounding && manualSurchargeAllowed && beforeRounding > 0) {
      const r = applyTotalAdjustment(finalItems, products, Math.round((roundedTotal(beforeRounding, rounding) - beforeRounding) * 100) / 100);
      roundedItems = r.items;
      roundingTotal = r.adjusted;
    }
    const finalTotal = Math.round((beforeRounding + roundingTotal) * 100) / 100;

    return {
      adjustedItems: roundedItems,
      finalTotal,
      beforeRounding,
      roundingTotal,
      totalSurcharge,
      manualTotal,
      serviceTotal,
      surchargedProductsList
    };
  };

  const { adjustedItems, finalTotal, beforeRounding, roundingTotal, totalSurcharge, manualTotal, serviceTotal, surchargedProductsList } = getAdjustedTotalAndItems();

  useEffect(() => {
    onSurchargeChange?.(totalSurcharge + manualTotal + roundingTotal);
    onServicesChange?.(serviceTotal);
    return () => {
      onSurchargeChange?.(0);
      onServicesChange?.(0);
    };
  }, [totalSurcharge, manualTotal, roundingTotal, serviceTotal, onSurchargeChange, onServicesChange]);

  /** Notas de la venta: Mesa / Para llevar / Delivery (gastronomía) y el recargo a mano */
  const gastroData = () => {
    const st = usePOSStore.getState();
    const mesa = diningInCart(st);
    if (mesa) return { dining: { orderId: mesa.orderId, items: mesa.items } };
    return { dining: undefined, comanda: useBusinessStore.getState().features.tables ? comandaOf(st.order, st.cart) : undefined };
  };
  const saleNotes = () => {
    const gastro = useBusinessStore.getState().profiles.includes('GASTRONOMIA') || diningInCart(usePOSStore.getState()) ? saleNote(usePOSStore.getState().order, cart) : '';
    return [gastro, manualSurchargeNote(manualSurcharge, manualTotal, formatPrice), roundingNote(roundingTotal, formatPrice)].filter(Boolean).join('\n') || undefined;
  };

  const disableChangeCalc = localStorage.getItem('pos_disable_change_calculator') === 'true';
  const perfMode = localStorage.getItem('performance_mode') === 'true';
  const vueltoRef = useRef<HTMLDivElement>(null);
  const MotionDiv = (perfMode ? 'div' : motion.div) as any;
  const [cashReceived, setCashReceived] = useState(0);
  // Apenas hay vuelto, el cobro se corre lo justo para que se vea entero (sin mover nada de lugar)
  const hayVuelto = cashReceived > 0 && cashReceived >= finalTotal;
  useEffect(() => {
    if (!hayVuelto) return;
    requestAnimationFrame(() => vueltoRef.current?.scrollIntoView({ block: 'nearest' }));
  }, [hayVuelto]);

  useEffect(() => {
    if (disableChangeCalc) {
      setCashReceived(finalTotal);
    }
  }, [finalTotal, disableChangeCalc]);

  const change = paymentType === 'CASH' ? Math.max(0, cashReceived - finalTotal) : 0;
  // Práctica del recorrido: elige efectivo y un billete redondo, para que se vea el vuelto
  useEffect(() => {
    if (!practice) return;
    const t = setTimeout(() => {
      setPaymentType('CASH');
      setCashReceived(Math.ceil((finalTotal + 1) / 5000) * 5000);
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practice]);
  const mixedTotal = mixedAmount1 + mixedAmount2;
  /** Mixto con una parte a cuenta corriente: paga una parte ahora y el resto queda debiendo */
  const debtInMixed = paymentType === 'MIXED' && !isDebtPayment && (mixedMethod1 === 'DEBT' || mixedMethod2 === 'DEBT');
  const mixedDebtAmount = debtInMixed ? (mixedMethod1 === 'DEBT' ? mixedAmount1 : mixedAmount2) : 0;
  /** A cuánto va a la cuenta del cliente: el total, o solo la parte a cuenta del mixto */
  const debtAmountNow = paymentType === 'DEBT' ? finalTotal : mixedDebtAmount;
  const needsDebtClient = (paymentType === 'DEBT' || debtInMixed) && !isDebtPayment;
  const mixedValid = Math.abs(mixedTotal - finalTotal) < 0.01 && mixedMethod1 !== mixedMethod2 && (!debtInMixed || !!selectedClientId);

  const formatPrice = (p: number) => {
    const rounded = Math.round((Number(p) || 0) * 100) / 100;
    return (rounded % 1 === 0 ? ARS_WHOLE : ARS_CENTS).format(rounded);
  };

  // Smart Cash Bill suggestions & quick increments (ARS bills: $1.000, $2.000, $5.000, $10.000, $20.000)
  const smartCashOptions = (() => {
    if (finalTotal <= 0 || disableChangeCalc) return [];
    const options = new Set<number>();
    // Exact amount
    options.add(finalTotal);

    // Next round denominations
    const roundSteps = [500, 1000, 2000, 5000, 10000, 20000];
    for (const step of roundSteps) {
      if (finalTotal < step) {
        options.add(step);
      } else {
        const nextRound = Math.ceil(finalTotal / step) * step;
        if (nextRound > finalTotal) {
          options.add(nextRound);
        }
      }
    }

    // Filter and sort ascending (take top 4-5 smart targets)
    return Array.from(options).sort((a, b) => a - b).slice(0, 5);
  })();

  const quickIncrements = [1000, 2000, 5000, 10000, 20000];

  useEffect(() => { if (paymentType === 'MIXED') setMixedAmount2(Math.max(0, finalTotal - mixedAmount1)); }, [mixedAmount1, finalTotal, paymentType]);
  
  useEffect(() => {
    if (finalTotal < 0 && paymentType !== 'DEBT') {
      setPaymentType('DEBT');
    }
  }, [finalTotal, paymentType]);

  const input1Ref = useRef<HTMLInputElement>(null);
  const input2Ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if ((paymentType === 'DEBT' || debtInMixed || finalTotal < 0) && !isDebtPayment) {
      api.get('/clients').then(res => setClients(res.data)).catch(() => {});
    }
  }, [paymentType, debtInMixed, isDebtPayment, finalTotal]);

  // Main input keyboard shortcut listener (1-9 for payment types, Enter to confirm)
  useEffect(() => {
    if (isProcessing || showSuccess || pointCharge) return;
    let lastKeyTime = 0;
    let lastFastBurstTime = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (askConsumptionRef.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Enter') registerConsumptionRef.current();
        else if (e.key === 'Escape') setAskConsumption(false);
        return;
      }
      // Escribiendo el recargo: los números son el monto, Enter lo aplica y Escape lo cierra
      if (surchargeEditorRef.current) {
        if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); applySurchargeEditorRef.current(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setSurchargeEditor(null); setServiceEditor(null); }
        return;
      }
      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      // 1. Detect rapid hardware barcode scanner bursts (<55ms between keys)
      if (timeDiff <= 55) {
        lastFastBurstTime = now;
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // If a fast scanner burst was detected recently (<150ms ago), ignore the trailing Enter or chars from barcode
      if (now - lastFastBurstTime < 150) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      const activeElement = document.activeElement;
      const isInput = activeElement?.tagName === 'INPUT' || activeElement?.tagName === 'TEXTAREA';
      
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
        return;
      }

      // Partes iguales: el número le pone el medio al próximo que falta
      if (paymentType === 'SPLIT' && /^[1-9]$/.test(e.key)) {
        const m = ['CASH', ...posnets.map((p) => p.id)][Number(e.key) - 1];
        e.preventDefault();
        if (m) setSplitMethods((list) => { const i = list.indexOf(null); return i < 0 ? list : list.map((x, n) => (n === i ? m : x)); });
        return;
      }

      // Method switching with keys '1'..'9' (methodOrder)
      // Allowed when NOT in a text input (e.g. client search or cash amount typing),
      // OR when in cash mode with change calculator disabled
      const isClientSearchInput = activeElement?.getAttribute('placeholder')?.includes('cliente') || activeElement === input1Ref.current || activeElement === input2Ref.current;

      if (!isInput || (disableChangeCalc && paymentType === 'CASH') || !isClientSearchInput) {
        const target = /^[1-9]$/.test(e.key) ? methodOrder[Number(e.key) - 1] : undefined;
        if (target && (!isInput || disableChangeCalc || paymentType !== 'CASH')) {
          e.preventDefault();
          setPaymentType(target);
          return;
        }
      }

      // Enter key to confirm sale
      if (e.key === 'Enter') {
        if (!paymentType) return;

        if (paymentType === 'CASH') {
          if (disableChangeCalc || cashReceived >= finalTotal) {
            e.preventDefault();
            handleConfirm();
          }
        } else if (paymentType === 'MIXED') {
          if (mixedValid) {
            e.preventDefault();
            handleConfirm();
          }
        } else if (paymentType === 'DEBT') {
          if (selectedClientId || isDebtPayment) {
            e.preventDefault();
            handleConfirm();
          }
        } else {
          // Posnets (Clover, MercadoPago, etc.)
          e.preventDefault();
          handleConfirm();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isProcessing, showSuccess, pointCharge, paymentType, selectedClientId, onClose, isDebtPayment, disableChangeCalc, cashReceived, finalTotal, mixedValid, posnets, splitMethods]);

  // ¿El comercio factura? Se consulta una vez al abrir el cobro, no en cada venta
  useEffect(() => {
    if (COMING_SOON.arcaInvoicing) return;
    let vivo = true;
    api.get('/fiscal/config')
      .then(({ data }) => { if (vivo) { setFiscalEnabled(Boolean(data?.enabled)); setFiscalConfig(data); } })
      .catch(() => { /* sin módulo fiscal configurado: el POS sigue como siempre */ });
    return () => { vivo = false; };
  }, []);

  // Success screen keyboard shortcut listener (F9 to print, Enter for new sale)
  useEffect(() => {
    if (!showSuccess) return;
    const handleSuccessKeys = (e: KeyboardEvent) => {
      if (showSalesNote || showA5) return; // la vista previa de la hoja maneja sus teclas
      if (bigPreview) {
        if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); setBigPreview(false); }
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        handlePrint();
      } else if (e.key === 'F8' && salesNoteEnabled) {
        e.preventDefault();
        handlePrintSalesNote();
      } else if (e.key === 'F7') {
        e.preventDefault();
        if (!ofTable) setShowA5(true);
      } else if (e.key === 'Enter' || (e.key === 'Escape' && !showInvoice)) {
        // Escape también termina la venta: antes cerraba la ventana y dejaba el ticket cobrado
        // armado en la caja, listo para cobrarlo de nuevo.
        e.preventDefault();
        handleNewSale();
      } else if ((e.key === 'f' || e.key === 'F') && fiscalEnabled && !showInvoice && !invoice && autoInvoice !== 'waiting' && autoInvoice !== 'queued') {
        e.preventDefault();
        setShowInvoice(true);
      }
    };
    window.addEventListener('keydown', handleSuccessKeys);
    return () => window.removeEventListener('keydown', handleSuccessKeys);
  }, [showSuccess, createdSale, fiscalEnabled, showInvoice, invoice, bigPreview, autoInvoice, showSalesNote, showA5]);

  /**
   * Manda el ticket a la impresora y avisa qué pasó.
   *
   * El navegador no permite saber si hay una impresora conectada ni si el papel salió:
   * lo único observable es si el diálogo de impresión llegó a abrirse (`beforeprint`) y
   * cuándo se cerró (`afterprint`). Eso es lo que se informa, sin prometer de más.
   */
  const handlePrint = () => {
    // App de escritorio: directo a la impresora de tickets, nunca el cuadro de Windows.
    // Si falla se avisa qué pasó (el cajero vuelve a intentar con F9 o revisa la impresora).
    if (canPrintSilently()) {
      const aviso = toast.loading('Imprimiendo el ticket...');
      printSilently('ticket')
        .then(() => toast.success('Ticket impreso', { id: aviso, duration: 2500 }))
        .catch((err) => toast.error(printFailMessage(err), { id: aviso, duration: 8000 }));
      return;
    }
    printWithDialog();
  };

  /** El cuadro de impresión del navegador (en la web, o si la impresión directa falló) */
  const printWithDialog = () => {
    const aviso = toast.loading('Enviando el ticket a la impresora...');
    let abrio = false;

    const alAbrir = () => { abrio = true; };
    const alCerrar = () => {
      limpiar();
      toast.success('Ticket enviado a la impresora', { id: aviso, duration: 3000 });
    };
    const limpiar = () => {
      window.removeEventListener('beforeprint', alAbrir);
      window.removeEventListener('afterprint', alCerrar);
      clearTimeout(vigilante);
    };

    // Si el diálogo nunca aparece, casi siempre es que el equipo no tiene ninguna impresora
    const vigilante = setTimeout(() => {
      if (!abrio) {
        limpiar();
        toast.error('No se abrió la impresión. Revisá que haya una impresora instalada en la PC.', {
          id: aviso,
          duration: 7000,
        });
      }
    }, 3000);

    window.addEventListener('beforeprint', alAbrir);
    window.addEventListener('afterprint', alCerrar);

    // Un respiro para que el aviso se dibuje: window.print() congela la pantalla mientras está abierto
    setTimeout(() => {
      try {
        window.print();
      } catch (err) {
        limpiar();
        toast.error('No se pudo imprimir el ticket', { id: aviso });
      }
    }, 60);
  };

  const handleNewSale = () => {
    onSuccess();
  };

  /** Distribuidora: nota de venta + remito en A4, primero en pantalla (ver SalesNotePreview) */
  const salesNoteEnabled = hasFeature('delivery') && !isDebtPayment;
  const handlePrintSalesNote = () => {
    if (createdSale) setShowSalesNote(true);
  };
  /** Hoja A5 con precios grandes (revendedores): F7, o sola si el cliente la tiene marcada en su ficha */
  const a5Printed = useRef<string | null>(null);
  useEffect(() => {
    if (!showSuccess || !createdSale || practice || isDebtPayment) return;
    const client = createdSale.client || (selectedClientId ? usePOSStore.getState().clients?.find((c: any) => c.id === selectedClientId) : null);
    if (!client?.printA5 || a5Printed.current === String(createdSale.id)) return;
    a5Printed.current = String(createdSale.id);
    const aviso = toast.loading('Imprimiendo la hoja A5...');
    printSaleA5({ ...createdSale, client })
      .then(() => toast.success('Hoja A5 enviada a la impresora', { id: aviso, duration: 2500 }))
      .catch(() => toast.error('No se pudo imprimir la hoja A5 (F7 para reintentar)', { id: aviso, duration: 6000 }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSuccess, createdSale]);

  /**
   * Consumo propio del empleado (sin cargo): descuenta el stock y no toca la caja. Queda a nombre
   * del usuario conectado; el servidor lo registra a $0 y le avisa al dueño. Se activa en
   * Configuración (store_settings.employee_consumption).
   */
  // En la cuenta de una mesa no va: descontaría el stock y dejaría la mesa abierta
  const consumptionEnabled = !isDebtPayment && !practice && !diningInCart(usePOSStore.getState()) && localStorage.getItem('employee_consumption') === '1';
  /** Medio de pago con el que queda cobrado un turno de la agenda que iba en el ticket */
  /** Cómo se cobró, en palabras: "Efectivo + a cuenta" en vez de MIXED */
  const methodName = (m: string) => (m === 'CASH' ? 'Efectivo' : m === 'DEBT' ? 'A cuenta' : m === 'MIXED' ? 'Mixto' : posnets.find((p) => p.id === m)?.name || m);
  const saleMethodLabel = (sale: any) => {
    const pays: any[] = (sale?.payments || []).filter((p: any) => Number(p.amount) > 0);
    return pays.length > 1 ? pays.map((p) => methodName(p.method)).join(' + ') : methodName(pays[0]?.method || sale?.paymentMethodSummary || '');
  };
  const turnoMethodLabel = () => (paymentType === 'CASH' ? 'Efectivo' : paymentType === 'MIXED' ? 'Mixto' : paymentType === 'DEBT' ? 'Cuenta corriente'
    : posnets.find((p) => p.id === paymentType)?.name || String(paymentType || 'Caja'));
  const registerConsumption = async () => {
    if (processingRef.current) return;
    setAskConsumption(false);
    processingRef.current = true;
    setIsProcessing(true);
    try {
      await api.post('/sales', {
        sessionId,
        employeeConsumption: true,
        payments: [],
        items: adjustedItems.map((i: any) => ({ productId: i.productId, productName: (i.productName || products?.find((p: any) => p.id === i.productId)?.name || 'Producto'), quantity: i.quantity, price: i.price })),
      });
      toast.success('Consumo registrado: se descontó del stock');
      onSuccess();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'No se pudo registrar el consumo');
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
    }
  };
  registerConsumptionRef.current = registerConsumption;
  const consumerName = (() => { const me = useAuthStore.getState().user; return me?.fullName || me?.username || 'tu usuario'; })();

  /**
   * El comprobante tiene que salir impreso: se manda a la impresora apenas llega el CAE.
   * En la app de escritorio sale directo por la impresora de tickets (con la impresión automática
   * apagada se imprime con F9); en el navegador se abre el cuadro de impresión.
   */
  const printInvoice = () => {
    setTimeout(() => {
      if (!canPrintSilently()) { printWithDialog(); return; }
      if (!getAutoPrintInvoice()) return;
      const aviso = toast.loading('Imprimiendo la factura...');
      printSilently('ticket')
        .then(() => toast.success('Factura impresa', { id: aviso, duration: 3000 }))
        .catch((err) => toast.error(printFailMessage(err), { id: aviso, duration: 8000 }));
    }, 400);
  };

  // Factura automática: la venta ya entró a la cola de comprobantes en el servidor. Acá solo
  // se espera el CAE para mostrarlo e imprimirlo; si ARCA tarda, la factura sale sola después.
  useEffect(() => {
    if (!showSuccess || !createdSale || createdSale.isOffline || invoice) return;
    if (!fiscalConfig?.enabled || !fiscalConfig?.autoInvoice) return;
    const NO_FACTURABLES = ['PAGO_CTA_CTE', 'VIRTUAL_LOAD_1', 'VIRTUAL_LOAD_2'];
    const facturable = createdSale.total > 0 && (createdSale.items || []).some((i: any) => !NO_FACTURABLES.includes(i.productId));
    if (!facturable) return;
    // "Solo transferencia, tarjeta y QR": lo cobrado en efectivo o a cuenta no sale solo (queda el botón Facturar)
    if (fiscalConfig?.autoInvoiceScope === 'NO_CASH'
      && !(createdSale.payments || []).some((p: any) => !['CASH', 'DEBT', 'CONSUMO'].includes(p.method) && Number(p.amount) > 0)) return;

    let vivo = true;
    const inicio = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    setAutoInvoice('waiting');
    const consultar = async () => {
      if (!vivo) return;
      try {
        const { data } = await api.get(`/fiscal/sales/${createdSale.id}/invoice`);
        const doc = data?.invoice;
        if (!vivo) return;
        if (doc?.status === 'AUTHORIZED') {
          setInvoice(doc);
          setInvoiceQr(await qrImagen(doc.qrUrl));
          setAutoInvoice(null);
          printInvoice();
          return;
        }
        if (doc?.status === 'REJECTED') {
          setAutoInvoice('rejected');
          setAutoInvoiceError(doc.error || 'ARCA rechazó la factura');
          return;
        }
        // Sin comprobante a los pocos segundos: esta venta no entra en la factura automática
        if (!doc && Date.now() - inicio > 6000) { setAutoInvoice(null); return; }
        if (Date.now() - inicio > 25000) { setAutoInvoice('queued'); return; }
      } catch {
        if (Date.now() - inicio > 25000) { setAutoInvoice('queued'); return; }
      }
      timer = setTimeout(consultar, 1200);
    };
    timer = setTimeout(consultar, 800);
    return () => { vivo = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSuccess, createdSale?.id, fiscalConfig?.enabled, fiscalConfig?.autoInvoice]);

  const buildPayments = (mpReference?: string): { method: string | null; amount: number; reference?: string }[] => {
    const list: { method: string | null; amount: number }[] = paymentType === 'SPLIT' ? splitPayments(finalTotal, splitMethods) : paymentType === 'MIXED'
      ? [
          { method: mixedMethod1, amount: mixedAmount1 },
          { method: mixedMethod2, amount: mixedAmount2 }
        ].filter(p => p.amount > 0)
      : [{ method: paymentType, amount: finalTotal }];
    return mpReference
      ? list.map(p => (p.method && isMercadoPagoMethod(p.method, posnets) ? { ...p, reference: mpReference } : p))
      : list;
  };

  const handleConfirm = () => {
    if (processingRef.current || pointCharge) return;
    // Recargos todavía sin llegar (primer cobro, PC lenta): con un medio que puede tenerlos se
    // espera la respuesta; el total se recalcula y el cajero confirma de nuevo viendo el monto real
    if (surchargesCache === null && paymentType && paymentType !== 'CASH' && paymentType !== 'DEBT') {
      loadSurcharges().then((list) => { if (list) setSurcharges(list); });
      toast('Cargando los recargos… confirmá de nuevo', { icon: '⏳', duration: 2000 });
      return;
    }
    if (practice) { toast('Modo práctica: la venta no se registra', { icon: '🎓' }); return; }
    if (needsDebtClient && !selectedClientId) {
      toast.error('Seleccioná un cliente para la cuenta corriente');
      return;
    }
    if (isAcopio && !selectedClientId && !isDebtPayment) {
      toast.error('Para venta a acopio debés seleccionar un cliente');
      return;
    }
    // Con maquinita Point elegida, lo de Mercado Pago se cobra primero en la maquinita:
    // la venta se registra recién cuando el pago se aprueba (ver PointChargeOverlay)
    const mpAmount = buildPayments()
      .filter(p => p.method && isMercadoPagoMethod(p.method, posnets))
      .reduce((t, p) => t + p.amount, 0);
    if (paymentType === 'SPLIT' && !splitReady) return;
    if (pointTerminals.length > 0 && splitMethods.filter((m) => m && isMercadoPagoMethod(m, posnets)).length > 1) {
      toast.error('La maquinita cobra un solo pago por venta: dejá a una sola persona con Mercado Pago, o cobrá cada parte por separado.', { duration: 7000 });
      return;
    }
    if (pointTerminals.length > 0 && mpAmount > 0) {
      setPointCharge({ amount: Math.round(mpAmount * 100) / 100 });
      return;
    }
    registerSale();
  };

  const registerSale = async (mpReference?: string) => {
    if (processingRef.current || practice) return;
    processingRef.current = true;
    setIsProcessing(true);
    try {
      const payments = buildPayments(mpReference);
      let saleData: any = null;
      if (isDebtPayment && debtClient) {
        const finalDesc = `Pago a Cuenta Corriente (Método: ${paymentType})`;

        // 1. Register movement in customer current account (reduces debt)
        const { data: debtMov } = await api.post(`/clients/${debtClient.id}/movement`, {
          type: 'PAYMENT',
          amount: finalTotal,
          description: finalDesc,
          channel: 'MOSTRADOR'
        });

        // 2. Register a real sale in the database to record expected money (cash/posnet/mixed) and generate a ticket
        const response = await api.post('/sales', {
          clientSaleId: saleIdRef.current,
          sessionId,
          clientId: debtClient.id,
          payments,
          items: [
            {
              productId: 'PAGO_CTA_CTE',
              productName: `PAGO CUENTA CORRIENTE - ${debtClient.name}`,
              quantity: 1,
              price: finalTotal,
              total: finalTotal
            }
          ],
          notes: finalDesc
        });
        
        saleData = response.data;
        if (await linkPendingPayment(debtMov, saleData)) toast(PENDING_TOAST, { icon: '⏳', duration: 6000 });
        setCreatedSale(saleData);
      } else {
        const { appliedPromosInfo } = getCartItemsWithDiscounts();
        const response = await api.post('/sales', { 
          clientSaleId: saleIdRef.current,
          sessionId, 
          items: adjustedItems, 
          payments,
          clientId: (needsDebtClient || isAcopio) ? selectedClientId : saleClientId(),
          pickedUpBy: (needsDebtClient || isAcopio) && pickedUpBy ? pickedUpBy.trim() : undefined,
          // A cuál de las direcciones del cliente va (escuela del ministerio): sale impresa en la factura
          clientAddressId: clientAddressId || undefined,
          isAcopio: isAcopio ? true : undefined,
          appliedPromotions: appliedPromosInfo,
          // Ticket armado desde un presupuesto: el servidor lo marca aceptado
          quoteId: usePOSStore.getState().activeQuote?.id,
          // Pedido de preventa: queda cobrado (una sola vez)
          orderId: usePOSStore.getState().activeOrder?.id,
          // Pedido de GO cobrado en el mostrador: queda unido a esta venta
          goOrderId: usePOSStore.getState().activeGoOrder?.id,
          // Gastronomía: Mesa / Para llevar / Delivery, y el recargo a mano: impresos en el ticket
          notes: saleNotes(),
          // Salón: qué parte de la mesa se está pagando. Mostrador: comanda a la cocina
          ...gastroData(),
          });
        if (useBusinessStore.getState().profiles.includes('GASTRONOMIA')) usePOSStore.getState().setOrder({ table: '', address: '' });
        // Turnos de la agenda que iban en el ticket: quedan cobrados con este medio
        chargeTurnosOfSale(cart, turnoMethodLabel());
        saleData = response.data;
        setCreatedSale(saleData);
      }

      if (saleData) onSaleRegistered?.(saleData);

      // Play sale confirmation chime
      playSaleSuccessSound();

      // Store as last completed sale for instant 1-click reprinting
      if (saleData) {
        setLastSale(saleData);
      }

      setShowSuccess(true);
    } catch (err: any) {
      if (!err.response && !isDebtPayment) {
        // Network connection error: Queue sale offline
        const { appliedPromosInfo } = getCartItemsWithDiscounts();
        const payments = buildPayments(mpReference);

        const offlinePayload = {
          // Id de la venta desde la caja: si se manda dos veces, el servidor la registra una sola
          // El mismo que el envío que falló: si el servidor llegó a guardarla, no queda repetida
          clientSaleId: saleIdRef.current,
          sessionId,
          items: adjustedItems,
          payments,
          clientId: needsDebtClient ? selectedClientId : saleClientId(),
          pickedUpBy: needsDebtClient && pickedUpBy ? pickedUpBy.trim() : undefined,
          clientAddressId: clientAddressId || undefined,
          appliedPromotions: appliedPromosInfo,
          quoteId: usePOSStore.getState().activeQuote?.id,
          orderId: usePOSStore.getState().activeOrder?.id,
          // Pedido de GO cobrado en el mostrador: queda unido a esta venta
          goOrderId: usePOSStore.getState().activeGoOrder?.id,
          notes: saleNotes(),
          dining: gastroData().dining,
          queuedAt: new Date().toISOString()
        };
        const offlineQueue = JSON.parse(localStorage.getItem('pos_offline_sales_queue') || '[]');
        offlineQueue.push(offlinePayload);
        localStorage.setItem('pos_offline_sales_queue', JSON.stringify(offlineQueue));
        // Turnos de la agenda que iban en el ticket: quedan cobrados igual (la venta se manda cuando vuelve la conexión)
        chargeTurnosOfSale(cart, turnoMethodLabel());

        const dummySale = {
          id: 'offline_' + Date.now(),
          saleNumber: 'OFF-' + String(Date.now()).slice(-4),
          total: finalTotal,
          createdAt: new Date().toISOString(),
          paymentMethodSummary: paymentType === 'SPLIT' ? 'MIXED' : paymentType,
          payments,
          notes: saleNotes(),
          items: adjustedItems.map(ai => ({
            productName: (ai as any).productName || products?.find((p: any) => p.id === ai.productId)?.name || 'Producto',
            quantity: ai.quantity,
            unitPrice: ai.price,
            total: (ai.price || 0) * ai.quantity
          })),
          isOffline: true
        };
        setCreatedSale(dummySale);
        onSaleRegistered?.(dummySale);
        playSaleSuccessSound();
        setLastSale(dummySale);
        setShowSuccess(true);
        toast('⚡ Venta guardada en MODO OFFLINE (se sincronizará automáticamente)', { icon: '⚡' });
        return;
      }
      toast.error(err.response?.data?.message || 'Error al procesar la venta');
    } finally { 
      setIsProcessing(false); 
      processingRef.current = false;
    }
  };

  const mainMethods = [
    { key: 'CASH', label: 'Efectivo', icon: Banknote, color: '#10b981', num: shortcutOf('CASH') },
    ...posnets.map((p) => {
      const isMP = p.id === 'MERCADOPAGO' || p.name.toLowerCase().includes('mercadopago');
      return {
        key: p.id,
        label: p.name,
        icon: isMP ? Smartphone : CreditCard,
        color: '#0f766e',
        num: shortcutOf(p.id)
      };
    }),
    { key: 'MIXED', label: 'Mixto', icon: Shuffle, color: '#64748b', num: shortcutOf('MIXED') },
  ];
  // Efectivo va solo arriba, a lo ancho; el resto se reparte en filas parejas debajo
  const otherCount = mainMethods.length - 1;
  const otherCols = otherCount <= 4 ? otherCount : otherCount <= 6 ? 3 : 4;
  const OTHER_GRID = ['grid-cols-1', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4'][otherCols];

  const filteredClients = clients.filter(c => c.name.toLowerCase().includes(clientSearch.toLowerCase()));

  // Render Success State Screen
  if (showSuccess && createdSale) {
    const saleDate = new Date(createdSale.createdAt).toLocaleString('es-AR');
    return (
      <>
        <MotionDiv 
          {...(perfMode ? {} : { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } })}
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <MotionDiv 
            {...(perfMode ? {} : { initial: { scale: 0.95, opacity: 0 }, animate: { scale: 1, opacity: 1 }, exit: { scale: 0.95, opacity: 0 } })} 
            className="card w-full max-w-xl p-8 text-center bg-white dark:bg-slate-900 shadow-2xl relative overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800"
          >
            <style>{ticketPrintCss()}</style>

          <div className="absolute top-0 left-0 w-full h-2.5 bg-gradient-to-r from-emerald-400 to-teal-500" />
          
          <div className="flex justify-center mb-6">
            <MotionDiv 
              {...(perfMode ? {} : { initial: { scale: 0 }, animate: { scale: [0, 1.2, 1] }, transition: { duration: 0.5 } })} 
              className="w-20 h-20 rounded-full bg-emerald-50 dark:bg-emerald-900/30 border-4 border-emerald-100 dark:border-emerald-800 flex items-center justify-center text-emerald-500 shadow-lg shadow-emerald-50 dark:shadow-none"
            >
              <Check className="w-10 h-10 stroke-[4]" />
            </MotionDiv>
          </div>

          <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mb-2">{ofTable ? '¡Cobrado!' : '¡Venta Registrada!'}</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider mb-4">Ticket N° #{createdSale.saleNumber.toString().padStart(6, '0')}</p>

          {createdSale.isOffline && (
            <div className="mb-4 py-2 px-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-2xl text-amber-800 dark:text-amber-300 text-xs font-bold max-w-sm mx-auto flex items-center justify-center gap-2">
              <span>⚡ Modo Offline: se sincronizará automáticamente</span>
            </div>
          )}

          {/* Change Display - Only shown if change calculator is enabled AND change > 0 */}
          {paymentType === 'CASH' && !disableChangeCalc && change > 0 && (
            <div className="mb-6 p-5 rounded-3xl bg-emerald-50/50 dark:bg-emerald-900/20 border border-emerald-100/50 dark:border-emerald-800/50 max-w-sm mx-auto shadow-sm">
              <span className="text-chico font-bold text-emerald-700 dark:text-emerald-400 block mb-1">Vuelto a entregar</span>
              <span className="block text-total font-bold text-emerald-600 dark:text-emerald-500 tracking-tight tabular-nums">{formatPrice(change)}</span>
              <div className="flex justify-between items-center mt-3 pt-3 border-t border-emerald-100/50 dark:border-emerald-800/50 text-[10px] text-slate-600 dark:text-slate-400 font-bold uppercase">
                <span>Cobrado: {formatPrice(cashReceived)}</span>
                <span>Total: {formatPrice(finalTotal)}</span>
              </div>
            </div>
          )}

          {/* Normal Confirmation display for other methods or when change calc is disabled / change is 0 */}
          {(paymentType !== 'CASH' || disableChangeCalc || change <= 0) && (
            <div className="mb-6 p-5 rounded-3xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 max-w-sm mx-auto text-left space-y-2">
              <div className="flex justify-between items-center text-xs font-bold text-slate-700 dark:text-slate-300">
                <span>Método de cobro</span>
                <span className="text-rose-600 dark:text-rose-400 uppercase font-bold tracking-wider">{saleMethodLabel(createdSale)}</span>
              </div>
              <div className="flex justify-between items-center text-xs font-bold text-slate-700 dark:text-slate-300">
                <span>Total facturado</span>
                <span className="text-slate-800 dark:text-slate-100 font-bold">{formatPrice(finalTotal)}</span>
              </div>
            </div>
          )}

          {/* Action buttons */}
          <div className={`grid ${(fiscalEnabled ? 1 : 0) + (salesNoteEnabled ? 1 : 0) === 2 ? 'grid-cols-5 max-w-3xl' : (fiscalEnabled || salesNoteEnabled) && !(ofTable && !salesNoteEnabled) ? 'grid-cols-4 max-w-2xl' : ofTable && fiscalEnabled ? 'grid-cols-3 max-w-lg' : ofTable ? 'grid-cols-2 max-w-sm' : 'grid-cols-3 max-w-lg'} gap-3 mx-auto`}>
            {fiscalEnabled && (
              invoice ? (
                // Ya facturada: el comprobante es uno solo, así que se muestra en vez de ofrecer otro
                <div className="flex flex-col items-center justify-center gap-1 p-5 rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 dark:bg-emerald-950/30">
                  <Check className="w-5 h-5 stroke-[3] text-emerald-600" />
                  <span className="text-[10px] uppercase tracking-widest text-emerald-800 dark:text-emerald-300 font-bold text-center leading-tight">
                    {nombreComprobante(invoice.type)}
                  </span>
                  <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {numeroComprobante(invoice.pointOfSale, invoice.number)}
                  </span>
                </div>
              ) : autoInvoice === 'waiting' || autoInvoice === 'queued' ? (
                // Factura automática en camino: no se ofrece otra, se informa
                <div className="flex flex-col items-center justify-center gap-1.5 p-5 rounded-2xl border-2 border-amber-200 bg-amber-50/60 dark:bg-amber-950/30 text-center">
                  {autoInvoice === 'waiting'
                    ? <Loader2 className="w-5 h-5 text-amber-600 animate-spin" />
                    : <Clock className="w-5 h-5 text-amber-600" />}
                  <span className="text-[10px] uppercase tracking-widest text-amber-900 dark:text-amber-200 font-bold leading-tight">
                    {autoInvoice === 'waiting' ? 'Facturando…' : 'Factura en cola'}
                  </span>
                  {autoInvoice === 'queued' && <span className="text-[9.5px] text-amber-800 dark:text-amber-300 leading-tight">Sale sola cuando ARCA responda</span>}
                </div>
              ) : (
                <button
                  onClick={() => setShowInvoice(true)}
                  className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-all font-bold hover:scale-[1.02] active:scale-[0.98] cursor-pointer shadow-sm"
                >
                  {autoInvoice === 'rejected' ? <AlertCircle className="w-6 h-6 stroke-[2.5] text-red-600" /> : <FileText className="w-6 h-6 stroke-[2.5]" />}
                  <span className="text-[10px] uppercase tracking-widest text-teal-900 dark:text-teal-200 font-bold" title={autoInvoiceError || undefined}>
                    {autoInvoice === 'rejected' ? 'Corregir factura' : 'Facturar'}
                  </span>
                  <kbd className="min-w-[34px] text-center font-mono text-[12px] font-bold tracking-wide px-2 py-0.5 rounded-md mt-1 border-b-2 text-teal-800 bg-white border border-teal-300 dark:bg-teal-950 dark:text-teal-200">F</kbd>
                </button>
              )
            )}
            {salesNoteEnabled && (
              <button onClick={handlePrintSalesNote} className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all font-bold hover:scale-[1.02] active:scale-[0.98] cursor-pointer shadow-sm">
                <FileText className="w-6 h-6 stroke-[2.5]" />
                <span className="text-[10px] uppercase tracking-widest font-bold text-center leading-tight">Nota y remito</span>
                <kbd className="min-w-[34px] text-center font-mono text-[12px] font-bold tracking-wide px-2 py-0.5 rounded-md mt-1 border-b-2 text-slate-700 bg-white border border-slate-300 dark:bg-slate-900 dark:text-slate-200">F8</kbd>
              </button>
            )}
            {!ofTable && (
            <button onClick={() => setShowA5(true)} title="Los mismos datos del ticket en una hoja A5 con los precios grandes (para los que revenden)" className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all font-bold hover:scale-[1.02] active:scale-[0.98] cursor-pointer shadow-sm">
              <FileText className="w-6 h-6 stroke-[2.5]" />
              <span className="text-[10px] uppercase tracking-widest font-bold text-center leading-tight">Hoja A5</span>
              <kbd className="min-w-[34px] text-center font-mono text-[12px] font-bold tracking-wide px-2 py-0.5 rounded-md mt-1 border-b-2 text-slate-700 bg-white border border-slate-300 dark:bg-slate-900 dark:text-slate-200">F7</kbd>
            </button>
            )}
            <button onClick={handlePrint} className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-rose-600 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-all font-bold hover:scale-[1.02] active:scale-[0.98] cursor-pointer shadow-sm">
              <Printer className="w-6 h-6 stroke-[2.5]" />
              <span className="text-[10px] uppercase tracking-widest text-rose-900 dark:text-rose-200 font-bold">Imprimir Ticket</span>
              <kbd className="min-w-[34px] text-center font-mono text-[12px] font-bold tracking-wide px-2 py-0.5 rounded-md mt-1 border-b-2 text-rose-800 bg-white border border-rose-300 dark:bg-rose-950 dark:text-rose-200">F9</kbd>
            </button>

            <button onClick={handleNewSale} className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-emerald-600 bg-emerald-500 text-white hover:bg-emerald-600 transition-all font-bold hover:scale-[1.02] active:scale-[0.98] cursor-pointer shadow-lg shadow-emerald-200">
              <CornerDownLeft className="w-6 h-6 stroke-[3]" />
              <span className="text-[10px] uppercase tracking-widest text-white font-bold">{ofTable ? 'Volver al salón' : 'Nueva Venta'}</span>
              <kbd className="min-w-[34px] text-center font-mono text-[12px] font-bold tracking-wide px-2 py-0.5 rounded-md mt-1 border-b-2 text-emerald-800 bg-white border border-emerald-200">Enter ↵</kbd>
            </button>
          </div>

          {/* Lo mismo que sale en papel, para revisarlo sin gastar un ticket */}
          <div className="mt-6 max-w-[300px] mx-auto text-left">
            <div className="flex items-center justify-center gap-2 mb-2">
              <button
                onClick={() => setShowPreview((v) => !v)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> {showPreview ? 'Ocultar ticket' : 'Ver ticket'}
              </button>
              <button
                onClick={() => setBigPreview(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" /> En grande
              </button>
            </div>
            {showPreview && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-3 max-h-72 overflow-y-auto custom-scrollbar shadow-inner">
                <TicketReceipt
                  createdSale={createdSale}
                  storeName={storeName}
                  invoice={invoice}
                  invoiceQr={invoiceQr}
                  pickedUpBy={pickedUpBy}
                  formatPrice={formatPrice}
                />
              </div>
            )}
          </div>
          </MotionDiv>
        </MotionDiv>

        {bigPreview && createdSale && (
          <div className="fixed inset-0 z-[300] bg-slate-900/70 flex items-center justify-center p-6" onClick={() => setBigPreview(false)}>
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-[520px] max-h-[92vh] overflow-y-auto custom-scrollbar p-8" onClick={(e) => e.stopPropagation()}>
              <button onClick={() => setBigPreview(false)} className="absolute top-3 right-3 w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center cursor-pointer" aria-label="Cerrar">
                <X className="w-5 h-5 text-slate-500" />
              </button>
              <div className="origin-top" style={{ zoom: 1.45 }}>
                <TicketReceipt createdSale={createdSale} storeName={storeName} invoice={invoice} invoiceQr={invoiceQr} pickedUpBy={pickedUpBy} formatPrice={formatPrice} />
              </div>
              <button onClick={() => { setBigPreview(false); handlePrint(); }}
                className="sticky bottom-0 mt-6 w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[14px] font-bold cursor-pointer shadow-lg">
                <Printer className="w-4 h-4" /> Imprimir ticket
              </button>
            </div>
          </div>
        )}

        {showA5 && createdSale && (
          <SaleA5Preview sale={createdSale.client || !selectedClientId ? createdSale : { ...createdSale, client: usePOSStore.getState().clients?.find((c: any) => c.id === selectedClientId) }} onClose={() => setShowA5(false)} />
        )}

        {showSalesNote && createdSale && (
          <SalesNotePreview sale={createdSale} paymentLabel={turnoMethodLabel()} onClose={() => setShowSalesNote(false)} />
        )}

        {showInvoice && createdSale && (
          <InvoiceModal
            saleId={createdSale.id}
            saleNumber={createdSale.saleNumber}
            total={finalTotal}
            cliente={createdSale.client}
            saleAddress={createdSale.clientAddress}
            onClose={() => setShowInvoice(false)}
            onEmitted={(comprobante, qrDataUrl) => {
              setInvoice(comprobante);
              setInvoiceQr(qrDataUrl);
              setAutoInvoice(null);
              printInvoice();
            }}
            onQueued={() => setAutoInvoice('queued')}
          />
        )}

        <div id="printable-receipt" style={{ display: 'none' }}>
          <TicketReceipt
            createdSale={createdSale}
            storeName={storeName}
            invoice={invoice}
            invoiceQr={invoiceQr}
            pickedUpBy={pickedUpBy}
            formatPrice={formatPrice}
          />
        </div>
      </>
    );
  }

  const addServiceButton = (
    <button type="button" onClick={() => setServiceEditor({ index: null, name: '', amount: '' })}
      className="w-full py-2 px-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-[13px] font-bold text-slate-500 dark:text-slate-400 hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer transition-colors">
      + Cargo por servicio
    </button>
  );

  // Con maquinita Point, lo de Mercado Pago se cobra ahí antes de registrar la venta
  const goesToPoint = pointTerminals.length > 0 && buildPayments().some(p => p.method && isMercadoPagoMethod(p.method, posnets));

  return (
    <MotionDiv 
      {...(perfMode ? {} : { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } })}
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      onClick={requestClose}
    >
      <MotionDiv
        {...(perfMode ? {} : { initial: { scale: 0.95, opacity: 0 }, animate: { scale: 1, opacity: 1 }, exit: { scale: 0.95, opacity: 0 } })}
        onClick={(e: any) => e.stopPropagation()}
        className="card relative bg-white dark:bg-slate-900 w-full max-w-xl p-4 md:p-5 h-[85vh] sm:h-auto max-h-[90vh] sm:max-h-[95vh] flex flex-col shadow-xl rounded-2xl border border-slate-200 dark:border-slate-800 outline-none"
        tabIndex={-1}
        ref={(el: any) => {
          // Mientras se escribe el recargo, el foco queda en sus casilleros
          if (el && !isProcessing && !showSuccess && !surchargeEditor && !serviceEditor && paymentType !== 'CASH' && paymentType !== 'MIXED' && paymentType !== 'DEBT') {
            el.focus();
          }
        }}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between mb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <MangoIcon className="w-6 h-6" />
            <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">Confirmar Pago</h2>
          </div>
          <div className="flex items-center gap-1">
          <button
            onClick={() => useTourStore.getState().start('payment')}
            title="Ver recorrido de la ventana de cobro"
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-rose-600 transition-colors"
          >
            <HelpCircle className="w-5 h-5" />
          </button>
          <button onClick={requestClose} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto pr-1 custom-scrollbar space-y-3 pb-1">
          <div data-tour="pay-total" className="text-center py-3.5 px-4 rounded-2xl bg-gradient-to-b from-slate-900 to-slate-950 text-white dark:from-[#101318] dark:to-[#0B0E12] border border-slate-800 dark:border-[#232931] shadow-inner shrink-0">
            <p className="text-[10px] font-semibold text-slate-400 mb-1 uppercase tracking-[0.2em]">Total a Cobrar</p>
            <p className="text-3xl sm:text-4xl font-black text-white tracking-tight font-mono">{formatPrice(finalTotal)}</p>
          </div>

          {/* Redondear el total: un toque y queda en $12.300 o $12.400 */}
          {manualSurchargeAllowed && (rounding && roundingTotal ? (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border-2 border-violet-300 dark:border-violet-800/80 bg-violet-50 dark:bg-violet-950/25">
              <span className="text-sm text-violet-950 dark:text-violet-100 truncate">
                <b>Redondeo</b> · antes {formatPrice(beforeRounding)}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono font-black text-violet-700 dark:text-violet-300">{roundingTotal > 0 ? '+' : '−'}{formatPrice(Math.abs(roundingTotal))}</span>
                <button type="button" onClick={() => setRounding(null)} title="Quitar el redondeo"
                  className="p-1 rounded-lg text-violet-800 dark:text-violet-200 hover:bg-violet-100 dark:hover:bg-violet-900/50 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
            </div>
          ) : roundingOptions(beforeRounding).length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider shrink-0">Redondear</span>
              {roundingOptions(beforeRounding).map((o) => (
                <button key={o.value} type="button" onClick={() => setRounding({ step: o.step, dir: o.dir })}
                  title={o.dir === 'down' ? `Cobrar ${formatPrice(o.value)} (descuento de ${formatPrice(beforeRounding - o.value)})` : `Cobrar ${formatPrice(o.value)} (recargo de ${formatPrice(o.value - beforeRounding)})`}
                  className="flex-1 min-w-0 py-1.5 px-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[12px] font-mono font-bold text-slate-700 dark:text-slate-200 hover:border-violet-400 hover:text-violet-700 dark:hover:text-violet-300 cursor-pointer transition-colors truncate">
                  {o.dir === 'down' ? '↓' : '↑'} {formatPrice(o.value)}
                </button>
              ))}
            </div>
          ))}

          {manualSurchargeAllowed && (surchargeEditor ? (
            <div className="p-3 rounded-2xl border-2 border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/25 space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-amber-300 dark:border-amber-800 overflow-hidden shrink-0">
                  {(['FIXED', 'PCT'] as const).map((m) => (
                    <button key={m} type="button" onClick={() => setSurchargeEditor({ ...surchargeEditor, mode: m })}
                      className={`px-3 py-2 text-sm font-black cursor-pointer ${surchargeEditor.mode === m ? 'bg-amber-500 text-white' : 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300'}`}>
                      {m === 'FIXED' ? '$' : '%'}
                    </button>
                  ))}
                </div>
                <input autoFocus inputMode="decimal" value={surchargeEditor.value}
                  onChange={(e) => setSurchargeEditor({ ...surchargeEditor, value: e.target.value.replace(/[^\d.,]/g, '') })}
                  placeholder={surchargeEditor.mode === 'FIXED' ? 'Monto del recargo' : 'Porcentaje'}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-bold text-base outline-none focus:ring-2 focus:ring-amber-400" />
              </div>
              <input value={surchargeEditor.reason} maxLength={60}
                onChange={(e) => setSurchargeEditor({ ...surchargeEditor, reason: e.target.value })}
                placeholder="Motivo (opcional): Barra, servicio, envío..."
                className="w-full px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-amber-400" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSurchargeEditor(null)}
                  className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-600 text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer">
                  Cancelar <span className="ml-1 text-[11px] text-slate-400 font-mono">Esc</span>
                </button>
                <button type="button" onClick={applySurchargeEditor}
                  className="h-9 px-3 rounded-xl text-[13px] font-bold text-white bg-amber-500 hover:bg-amber-600 cursor-pointer">
                  Aplicar recargo <span className="ml-1 text-[11px] text-white/70 font-mono">Enter</span>
                </button>
              </div>
            </div>
          ) : manualSurcharge && manualTotal > 0 ? (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border-2 border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/25">
              <span className="text-sm text-amber-950 dark:text-amber-100 truncate">
                <b>Recargo {manualSurcharge.mode === 'PCT' ? `${manualSurcharge.value}%` : ''}</b>
                {manualSurcharge.reason ? ` · ${manualSurcharge.reason}` : ''}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono font-black text-amber-700 dark:text-amber-300">+{formatPrice(manualTotal)}</span>
                <button type="button" onClick={() => setSurchargeEditor({ mode: manualSurcharge.mode, value: String(manualSurcharge.value), reason: manualSurcharge.reason })}
                  className="px-2 py-1 rounded-lg text-xs font-bold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer">Cambiar</button>
                <button type="button" onClick={() => setManualSurcharge(null)} title="Quitar el recargo"
                  className="p-1 rounded-lg text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
            </div>
          ) : (
            <div className={`grid ${serviceEditor ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
              <button type="button" onClick={() => setSurchargeEditor({ mode: 'FIXED', value: '', reason: '' })}
                className="w-full py-2 px-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-[13px] font-bold text-slate-500 dark:text-slate-400 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 cursor-pointer transition-colors">
                + Agregar recargo ($ o %)
              </button>
              {!serviceEditor && addServiceButton}
            </div>
          ))}

          {manualSurchargeAllowed && services.map((sv, i) => (
            <div key={i} className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border-2 border-sky-300 dark:border-sky-800/80 bg-sky-50 dark:bg-sky-950/25">
              <span className="text-sm text-sky-950 dark:text-sky-100 truncate"><b>Servicio</b> · {sv.name}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono font-black text-sky-700 dark:text-sky-300">+{formatPrice(sv.amount)}</span>
                <button type="button" onClick={() => setServiceEditor({ index: i, name: sv.name, amount: String(sv.amount) })}
                  className="px-2 py-1 rounded-lg text-xs font-bold text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/50 cursor-pointer">Cambiar</button>
                <button type="button" onClick={() => setServices((list) => list.filter((_, j) => j !== i))} title="Quitar el servicio"
                  className="p-1 rounded-lg text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/50 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
            </div>
          ))}

          {manualSurchargeAllowed && serviceEditor && (
            <div className="p-3 rounded-2xl border-2 border-sky-300 dark:border-sky-800/80 bg-sky-50 dark:bg-sky-950/25 space-y-2.5">
              <input autoFocus value={serviceEditor.name} maxLength={80}
                onChange={(e) => setServiceEditor({ ...serviceEditor, name: e.target.value })}
                placeholder="Qué servicio: Servicio de barra, armado, envío..."
                className="w-full px-3 py-2 rounded-xl border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-sky-400" />
              <div className="flex items-center gap-2">
                <span className="px-3 py-2 rounded-xl bg-sky-500 text-white text-sm font-black shrink-0">$</span>
                <input inputMode="decimal" value={serviceEditor.amount}
                  onChange={(e) => setServiceEditor({ ...serviceEditor, amount: e.target.value.replace(/[^\d.,]/g, '') })}
                  placeholder="Monto del servicio"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-bold text-base outline-none focus:ring-2 focus:ring-sky-400" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setServiceEditor(null)}
                  className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-600 text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer">
                  Cancelar <span className="ml-1 text-[11px] text-slate-400 font-mono">Esc</span>
                </button>
                <button type="button" onClick={applyServiceEditor}
                  className="h-9 px-3 rounded-xl text-[13px] font-bold text-white bg-sky-600 hover:bg-sky-700 cursor-pointer">
                  {serviceEditor.index === null ? 'Agregar servicio' : 'Guardar'} <span className="ml-1 text-[11px] text-white/70 font-mono">Enter</span>
                </button>
              </div>
            </div>
          )}

          {/* Con el recargo puesto o abierto, el botón de servicio va solo debajo */}
          {manualSurchargeAllowed && !serviceEditor && (surchargeEditor || (manualSurcharge && manualTotal > 0)) && addServiceButton}

          {/* Distribuidora: a nombre de quién va la venta. Consumidor final si no se elige; con un
              cliente mayorista el ticket pasa solo a sus precios (y el total de arriba con él) */}
          {hasFeature('delivery') && !isDebtPayment && !practice && (
            <SaleClientPicker onPick={(c) => setSelectedClientId(c ? c.id : "")} />
          )}

          <div className="space-y-3">
            {splitParts > 1 ? (
              <SplitPays total={finalTotal} value={splitMethods} options={[{ id: 'CASH', name: 'Efectivo' }, ...posnets]} onChange={setSplitMethods} />
            ) : finalTotal >= 0 ? (
              <>
                <div data-tour="pay-metodos" className={`grid ${OTHER_GRID} gap-2.5`}>
                  {mainMethods.map((pm) => {
                    const isSelected = paymentType === pm.key;
                    const isCash = pm.key === 'CASH';
                    return (
                      <button 
                        key={pm.key} 
                        onClick={() => setPaymentType(pm.key)}
                        className={`${isCash ? 'col-span-full flex-row gap-3 py-3.5' : 'flex-col gap-1.5 p-3'} relative flex items-center justify-center px-3 rounded-2xl border-2 transition-all duration-150 cursor-pointer select-none group active:scale-[0.98] ${
                          isSelected 
                            ? 'shadow-lg ring-2 ring-offset-1 dark:ring-offset-slate-900 font-extrabold' 
                            : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:shadow-xs'
                        }`}
                        style={isSelected ? { borderColor: pm.color, backgroundColor: `${pm.color}15`, color: pm.color } : {}}>
                        
                        {/* 3D Keycap Badge */}
                        {pm.num && <span className={`absolute top-2 right-2 min-w-[22px] h-5.5 px-1.5 flex items-center justify-center rounded-md text-[11px] font-mono font-black transition-all ${
                          isSelected
                            ? 'bg-teal-700 text-white dark:bg-teal-600 dark:text-white shadow-[0_2px_0_0_rgba(0,0,0,0.3)]'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-700/80 dark:text-slate-200 border border-slate-300/80 dark:border-slate-600 shadow-[0_2px_0_0_rgba(0,0,0,0.12)] group-hover:border-slate-400'
                        }`}>
                          {pm.num}
                        </span>}

                        <pm.icon className={`w-6 h-6 ${isCash ? '' : 'mt-1'} transition-transform group-hover:scale-110 ${isSelected ? '' : 'text-slate-500 dark:text-slate-400'}`} style={isSelected ? { color: pm.color } : {}} />
                        <span className={`${isCash ? 'text-[12px]' : 'text-[10.5px]'} font-black text-center leading-tight uppercase tracking-wider`}>{pm.label}</span>
                      </button>
                    );
                  })}
                </div>

                {!isDebtPayment && (
                  <button 
                    onClick={() => setPaymentType('DEBT')}
                    className={`relative w-full flex items-center justify-center gap-2.5 p-3 rounded-2xl border-2 transition-all duration-150 cursor-pointer select-none group active:scale-[0.98] ${
                      paymentType === 'DEBT' 
                        ? 'shadow-lg border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 ring-2 ring-amber-400 ring-offset-1 dark:ring-offset-slate-900 font-extrabold' 
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 hover:border-amber-300 dark:hover:border-amber-800/50 hover:shadow-xs'
                    }`}>
                    <CreditCard className={`w-4.5 h-4.5 transition-transform group-hover:scale-110 ${paymentType === 'DEBT' ? 'text-amber-500' : 'text-amber-500/80'}`} />
                    <span className="text-[11px] font-black uppercase tracking-[0.12em]">Cuenta Corriente (Cliente)</span>
                    <span className={`absolute top-2.5 right-3 min-w-[24px] h-5.5 px-1.5 flex items-center justify-center rounded-md text-[11px] font-mono font-black transition-all ${
                      paymentType === 'DEBT'
                        ? 'bg-amber-600 text-white shadow-[0_2px_0_0_rgba(0,0,0,0.3)]'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-700/80 dark:text-slate-200 border border-slate-300/80 dark:border-slate-600 shadow-[0_2px_0_0_rgba(0,0,0,0.12)]'
                    }`}>
                      {shortcutOf('DEBT')}
                    </span>
                  </button>
                )}

                {/* Venta a Acopio (Retiro Posterior / Obra) - Solo Ferretería */}
                {!isDebtPayment && hasFeature('acopio') && (
                  <div data-tour="pay-acopio" className="p-3 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-2xl flex items-center justify-between gap-3 transition-all">
                    <div className="flex items-center gap-2.5">
                      <span className="text-xl">📦</span>
                      <div>
                        <p className="text-xs font-black text-rose-950 dark:text-rose-200">Venta a Acopio (Retiro en Obra / Posterior)</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">Retiene los materiales para emitir remitos de entrega parciales</p>
                      </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input 
                        type="checkbox" 
                        checked={isAcopio} 
                        onChange={(e) => setIsAcopio(e.target.checked)} 
                        className="sr-only peer"
                      />
                      <div className="w-10 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-600"></div>
                    </label>
                  </div>
                )}
              </>
            ) : (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800 text-rose-850 dark:text-rose-350 rounded-xl text-xs font-semibold space-y-1.5">
                <p className="font-bold flex items-center gap-2 text-sm">
                  <AlertTriangle className="w-4 h-4 text-rose-500" /> 
                  Saldo a favor del cliente: {formatPrice(Math.abs(finalTotal))}
                </p>
                <p className="text-[11px]">No se permite entregar dinero en efectivo. El saldo restante será acreditado en la cuenta corriente del cliente seleccionado.</p>
              </div>
            )}
          </div>

          {/* Payment Fields - Always rendered but only active based on paymentType */}
          <div data-tour="pay-detalle" className="space-y-3">
            {paymentType === 'CASH' && (
              <div className="animate-in slide-in-from-top-2 duration-200">
                {!disableChangeCalc ? (
                  <>
                    <div className="flex items-center justify-between mb-1 ml-0.5">
                      <label className="block text-[9px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Monto recibido</label>
                      <button 
                        type="button" 
                        onClick={() => setCashReceived(finalTotal)}
                        className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Pago exacto ({formatPrice(finalTotal)})
                      </button>
                    </div>

                    <input 
                      type="number" 
                      value={cashReceived || ''} 
                      onChange={(e) => setCashReceived(Number(e.target.value))} 
                      onKeyDown={(e) => { 
                        if (e.key === 'Enter') { 
                          if (cashReceived >= finalTotal) {
                            e.preventDefault();
                            handleConfirm();
                          }
                        } 
                      }}
                      className="input-field text-2xl font-bold text-center py-3 h-14 bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20" 
                      autoFocus 
                      placeholder="0" 
                    />

                    {/* Quick Smart Cash Suggestions & Increments */}
                    <div className="mt-2 space-y-1.5">
                      {smartCashOptions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 justify-center">
                          {smartCashOptions.map((amount) => (
                            <button
                              key={`smart_${amount}`}
                              type="button"
                              onClick={() => setCashReceived(amount)}
                              className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer shadow-xs border ${
                                cashReceived === amount
                                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-emerald-500/20'
                                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {amount === finalTotal ? `Exacto ${formatPrice(amount)}` : formatPrice(amount)}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1 justify-center pt-0.5">
                        {quickIncrements.map((inc) => (
                          <button
                            key={`inc_${inc}`}
                            type="button"
                            onClick={() => setCashReceived((prev) => (Number(prev) || 0) + inc)}
                            className="px-2 py-0.5 rounded-xl text-[10.5px] font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-all active:scale-95 cursor-pointer"
                          >
                            +${inc.toLocaleString('es-AR')}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setCashReceived(0)}
                          className="px-2 py-0.5 rounded-xl text-[10.5px] font-semibold bg-slate-100 hover:bg-rose-50 hover:text-rose-600 dark:bg-slate-800 text-slate-500 transition-all active:scale-95 cursor-pointer"
                        >
                          Limpiar
                        </button>
                      </div>
                    </div>

                    <p className="text-[9px] text-slate-500 dark:text-slate-400 text-center mt-2 font-semibold uppercase tracking-tight">Presioná <span className="font-black text-slate-800 dark:text-slate-200">[ENTER]</span> para confirmar la venta</p>
                    {cashReceived >= finalTotal && (
                      <motion.div ref={vueltoRef} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="text-center py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-800 mt-2.5">
                        <p className="text-chico font-bold text-emerald-700 dark:text-emerald-400">Vuelto a entregar</p>
                        <p className="text-total font-bold text-emerald-600 dark:text-emerald-500 tracking-tight tabular-nums mt-1">{formatPrice(change)}</p>
                      </motion.div>
                    )}
                  </>
                ) : (
                  <div className="p-4 bg-emerald-50/60 dark:bg-emerald-950/20 border-2 border-emerald-300 dark:border-emerald-800/80 rounded-2xl text-center shadow-xs">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-[10.5px] font-black uppercase tracking-wider mb-2">
                      <Banknote className="w-4 h-4 stroke-[2.5]" />
                      <span>Cobro Rápido en Efectivo</span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-semibold mb-1">
                      Total exacto a ingresar a caja:
                    </div>
                    <div className="text-3xl sm:text-4xl font-black text-emerald-600 dark:text-emerald-400 font-mono tracking-tight">
                      {formatPrice(finalTotal)}
                    </div>
                    <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-extrabold shadow-xs">
                      <span>Presioná</span>
                      <kbd className="px-2 py-0.5 rounded bg-slate-950 text-white dark:bg-white dark:text-slate-950 font-mono font-black text-[11px] shadow-[0_1.5px_0_0_rgba(0,0,0,0.3)]">
                        ENTER ↵
                      </kbd>
                      <span>para registrar cobro</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Distribuidora sin cuenta corriente: el cliente viene de la caja; si tiene escuelas, a cuál va */}
            {paymentType !== 'DEBT' && !isAcopio && !isDebtPayment && saleClientId() && (
              <SaleAddressPicker client={usePOSStore.getState().selectedClient} value={clientAddressId} onChange={setClientAddressId} boxed />
            )}

            {(needsDebtClient || isAcopio) && (() => {
              const selectedClient = clients.find(c => c.id === selectedClientId);
              const isOverLimit = selectedClient && selectedClient.creditLimit && (selectedClient.balance + debtAmountNow) > selectedClient.creditLimit;
              const authList = selectedClient?.authorizedPickups 
                ? selectedClient.authorizedPickups.split(',').map((p: string) => p.trim()).filter(Boolean)
                : [];

              return (
                <div className="animate-in slide-in-from-top-2 duration-200">
                  <div className={`p-5 rounded-2xl border space-y-4 ${
                    isAcopio && !needsDebtClient
                      ? 'bg-rose-50/80 dark:bg-rose-900/10 border-rose-200 dark:border-rose-800/50'
                      : 'bg-teal-50 dark:bg-teal-900/10 border-teal-100 dark:border-teal-800/50'
                  }`}>
                    <span className={`text-[10px] font-bold uppercase tracking-widest block ${
                      isAcopio && !needsDebtClient ? 'text-rose-600 dark:text-rose-400' : 'text-teal-600 dark:text-teal-400'
                    }`}>
                      {isAcopio && !needsDebtClient ? 'Asociar Cliente al Acopio de Materiales' : debtInMixed ? `Cliente que queda debiendo ${formatPrice(mixedDebtAmount)}` : 'Seleccionar Cliente'}
                    </span>
                    <input type="text" value={clientSearch} onChange={e => setClientSearch(e.target.value)} className="input-field py-3 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white border-slate-300 dark:border-slate-600" placeholder="Buscar cliente por nombre o DNI..." autoFocus={paymentType === 'DEBT'} />
                    <div className="max-h-[160px] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                      {filteredClients.map(client => (
                        <button key={client.id} onClick={() => { setSelectedClientId(client.id); setPickedUpBy(client.name); setClientAddressId(''); }} className={`w-full text-left p-3 rounded-xl text-sm transition-all shadow-sm ${selectedClientId === client.id ? 'bg-teal-600 text-white font-bold' : 'bg-white dark:bg-slate-800 text-slate-650 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:border-teal-300 dark:hover:border-teal-700'}`}>
                          <div className="flex justify-between items-center">
                            <span className="font-bold">{client.name}</span>
                            <span className="text-[10px] opacity-80">Deuda: {formatPrice(client.balance)}</span>
                          </div>
                        </button>
                      ))}
                      {filteredClients.length === 0 && <p className="text-xs text-slate-600 dark:text-slate-400 text-center py-4">No se encontraron clientes</p>}
                    </div>

                    {selectedClient && (
                      <div className="pt-3 border-t border-teal-200 dark:border-teal-800 space-y-2.5">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-600 dark:text-slate-300 font-semibold">Cliente seleccionado:</span>
                          <span className="font-black text-slate-900 dark:text-white">{selectedClient.name}</span>
                        </div>
                        {selectedClient.creditLimit && (
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-slate-600 dark:text-slate-300 font-semibold">Límite de Crédito:</span>
                            <span className="font-bold text-rose-600 dark:text-rose-400">{formatPrice(selectedClient.creditLimit)}</span>
                          </div>
                        )}
                        {isOverLimit && (
                          <div className="p-2.5 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-bold rounded-xl">
                            ⚠️ Atención: La compra superará el límite de crédito ({formatPrice(selectedClient.balance + debtAmountNow)} / {formatPrice(selectedClient.creditLimit)}).
                          </div>
                        )}

                        <div className="space-y-1.5 pt-1">
                          <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">
                            ¿Quién retira los materiales?
                          </label>
                          <div className="flex flex-wrap gap-1.5 mb-1">
                            <button
                              type="button"
                              onClick={() => setPickedUpBy(selectedClient.name)}
                              className={`px-2.5 py-1 rounded-xl text-xs font-bold border transition-all ${
                                pickedUpBy === selectedClient.name
                                  ? 'bg-teal-700 border-teal-700 text-white shadow-xs'
                                  : 'bg-white dark:bg-slate-800 border-slate-300 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              Titular
                            </button>
                            {authList.map((person: string, idx: number) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setPickedUpBy(person)}
                                className={`px-2.5 py-1 rounded-xl text-xs font-bold border transition-all ${
                                  pickedUpBy === person
                                    ? 'bg-teal-700 border-teal-700 text-white shadow-xs'
                                    : 'bg-white dark:bg-slate-800 border-slate-300 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {person}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            placeholder="Nombre de quien retira para firma de ticket..."
                            value={pickedUpBy}
                            onChange={e => setPickedUpBy(e.target.value)}
                            className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-teal-600"
                          />
                        </div>
                        <SaleAddressPicker client={selectedClient} value={clientAddressId} onChange={setClientAddressId} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {paymentType === 'MIXED' && (
              <div className="animate-in slide-in-from-top-2 duration-200 space-y-3">
                <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-widest text-center">Dividí el pago en dos partes</p>
                
                {/* En pantallas angostas (caja web en el celular) los dos pagos van uno abajo del otro */}
                <div className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-3">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 space-y-3">
                    <span className="text-[9px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-widest">Primer Pago</span>
                    {/* De a dos por fila: en una sola fila los nombres quedaban en 8 px y cortados */}
                    <div className="grid grid-cols-2 gap-1.5">
                      {['CASH', ...posnets.map(p => p.id), ...(isDebtPayment ? [] : ['DEBT'])].map((mt) => (
                        <button key={mt} onClick={() => setMixedMethod1(mt)} title={mt === 'CASH' ? 'Efectivo' : mt === 'DEBT' ? 'A cuenta' : (posnets.find(p => p.id === mt)?.name || mt)} className={`min-w-0 px-2 py-2 leading-tight [overflow-wrap:anywhere] rounded-xl odd:last:col-span-2 text-[11px] font-bold uppercase transition-all ${mixedMethod1 === mt ? 'bg-rose-600 text-white' : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600'}`}>
                          {mt === 'CASH' ? 'Efect.' : mt === 'DEBT' ? 'A cuenta' : (posnets.find(p => p.id === mt)?.name || mt)}
                        </button>
                      ))}
                    </div>
                    <input 
                      ref={input1Ref}
                      type="number" 
                      value={mixedAmount1 || ''} 
                      onChange={(e) => setMixedAmount1(Number(e.target.value))} 
                      onKeyDown={(e) => { if (e.key === 'Enter') input2Ref.current?.focus(); }}
                      className="input-field text-lg font-bold bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600" 
                      placeholder="0.00" 
                      autoFocus 
                    />
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 space-y-3">
                    <span className="text-[9px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-widest">Segundo Pago</span>
                    {/* De a dos por fila: en una sola fila los nombres quedaban en 8 px y cortados */}
                    <div className="grid grid-cols-2 gap-1.5">
                      {['CASH', ...posnets.map(p => p.id), ...(isDebtPayment ? [] : ['DEBT'])].map((mt) => (
                        <button key={mt} onClick={() => setMixedMethod2(mt)} title={mt === 'CASH' ? 'Efectivo' : mt === 'DEBT' ? 'A cuenta' : (posnets.find(p => p.id === mt)?.name || mt)} className={`min-w-0 px-2 py-2 leading-tight [overflow-wrap:anywhere] rounded-xl odd:last:col-span-2 text-[11px] font-bold uppercase transition-all ${mixedMethod2 === mt ? 'bg-rose-600 text-white' : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600'}`}>
                          {mt === 'CASH' ? 'Efect.' : mt === 'DEBT' ? 'A cuenta' : (posnets.find(p => p.id === mt)?.name || mt)}
                        </button>
                      ))}
                    </div>
                    <input 
                      ref={input2Ref}
                      type="number" 
                      value={mixedAmount2 || ''} 
                      onChange={(e) => setMixedAmount2(Number(e.target.value))} 
                      onKeyDown={(e) => { 
                        if (e.key === 'Enter' && mixedValid) { 
                          e.preventDefault(); 
                          handleConfirm(); 
                        } 
                      }}
                      className="input-field text-lg font-bold bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600" 
                      placeholder="0.00" 
                    />
                  </div>
                </div>

                <div className={`text-center py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest ${mixedMethod1 === mixedMethod2 ? 'bg-rose-50 dark:bg-rose-900/20 text-rose-500 dark:text-rose-400' : mixedValid ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400' : 'bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400'}`}>
                  {mixedMethod1 === mixedMethod2 ? '⚠️ Métodos duplicados'
                    : Math.abs(mixedTotal - finalTotal) >= 0.01 ? `⚠️ Faltan ${formatPrice(finalTotal - mixedTotal)}`
                    : debtInMixed && !selectedClientId ? '⚠️ Elegí el cliente que queda debiendo'
                    : debtInMixed ? `✅ Paga ${formatPrice(finalTotal - mixedDebtAmount)} · Queda debiendo ${formatPrice(mixedDebtAmount)}`
                    : '✅ Total Completo'}
                </div>
              </div>
            )}
          </div>

          {totalSurcharge > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/25 border-2 border-amber-300 dark:border-amber-800/80 text-amber-950 dark:text-amber-100 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-500 text-white font-extrabold text-xs uppercase tracking-wider shadow-2xs">
                  <AlertTriangle className="w-4 h-4 stroke-[2.5]" /> Recargo por Método de Pago
                </span>
                <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                  {surchargedProductsList.length} {surchargedProductsList.length === 1 ? 'producto afectado' : 'productos afectados'}
                </span>
              </div>
              <div className="space-y-1.5 pt-0.5">
                {surchargedProductsList.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs sm:text-sm bg-white/90 dark:bg-slate-900/80 px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800/60 shadow-2xs">
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate mr-2">{item.name}</span>
                    <div className="flex items-center gap-2 shrink-0 font-mono">
                      <span className="line-through text-slate-400 text-xs">{formatPrice(item.originalPrice)}</span>
                      <span className="font-black text-rose-600 dark:text-rose-400 text-xs sm:text-sm">{formatPrice(item.newPrice)}</span>
                      <span className="text-[11px] font-black px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200">+{item.percentage}%</span>
                    </div>
                  </div>
                ))}
                <div className="border-t border-amber-200 dark:border-amber-900/80 pt-2.5 flex items-center justify-between font-extrabold text-xs sm:text-sm text-amber-950 dark:text-amber-100">
                  <span className="uppercase tracking-wider">Total Recargo Aplicado:</span>
                  <span className="text-base font-black text-amber-600 dark:text-amber-400 font-mono">+{formatPrice(totalSurcharge)}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {askConsumption && (
          <div className="absolute inset-0 z-30 rounded-2xl bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setAskConsumption(false)}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="consumo-title" onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[400px] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-[0_24px_60px_-12px_rgba(15,23,42,0.35)] p-6">
              <div className="w-11 h-11 rounded-full flex items-center justify-center bg-amber-50 dark:bg-amber-950/40 text-[22px]">☕</div>
              <h2 id="consumo-title" className="mt-4 text-[17px] font-bold text-slate-900 dark:text-slate-100 tracking-tight">¿Registrar como consumo de {consumerName}?</h2>
              <p className="mt-1.5 text-[14px] text-slate-600 dark:text-slate-400 leading-relaxed">Es sin cargo: se descuenta del stock y no entra en la caja.</p>
              <ul className="mt-3 max-h-36 overflow-y-auto rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-700">
                {adjustedItems.map((i: any, idx: number) => (
                  <li key={idx} className="flex justify-between gap-3 px-3 py-1.5 text-[13px] text-slate-700 dark:text-slate-300">
                    <span className="truncate">{(i.productName || products?.find((p: any) => p.id === i.productId)?.name || 'Producto')}</span>
                    <span className="font-bold tabular-nums shrink-0">x{(Math.round(Number(i.quantity) * 100) / 100).toLocaleString('es-AR')}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex justify-end gap-2">
                <button type="button" onClick={() => setAskConsumption(false)} className="h-10 px-4 rounded-xl border border-slate-300 dark:border-slate-600 text-[14px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  Cancelar <span className="ml-1 text-[11px] text-slate-400 font-mono">Esc</span>
                </button>
                <button type="button" onClick={registerConsumption} className="h-10 px-4 rounded-xl text-[14px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer">
                  Registrar consumo <span className="ml-1 text-[11px] text-white/70 font-mono">Enter</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Fixed Modal Footer */}
        <div className="shrink-0 pt-3 border-t border-slate-200 dark:border-slate-750">
          {consumptionEnabled && (
            <button type="button" onClick={() => setAskConsumption(true)} disabled={isProcessing}
              className="w-full mb-2 py-2.5 px-4 rounded-2xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[13px] font-bold flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer transition-all">
              ☕ Consumo propio (sin cargo)
            </button>
          )}
          <button data-tour="pay-finalizar" onClick={handleConfirm}
            disabled={isProcessing || !paymentType || (paymentType === 'CASH' && !disableChangeCalc && cashReceived < finalTotal) || (paymentType === 'MIXED' && !mixedValid) || (paymentType === 'SPLIT' && !splitReady) || (paymentType === 'DEBT' && !selectedClientId && !isDebtPayment)}
            className="w-full btn-success py-3.5 px-4 text-base flex items-center justify-center gap-2.5 disabled:opacity-30 disabled:grayscale shadow-lg shadow-emerald-600/20 cursor-pointer transition-all active:scale-[0.98] rounded-2xl" id="confirm-payment-btn">
            {isProcessing ? (
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                <span className="font-extrabold uppercase tracking-wider text-sm">Procesando Venta...</span>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-2 w-full">
                <Check className="w-5 h-5 stroke-[3]" />
                <span className="font-black uppercase tracking-wider text-sm sm:text-base">{goesToPoint ? 'COBRAR EN LA MAQUINITA' : 'FINALIZAR VENTA'}</span>
                <span className="bg-black/25 dark:bg-white/25 text-white px-2 py-0.5 rounded-xl text-xs font-black tracking-widest border border-white/30 shadow-xs ml-1">
                  [ENTER]
                </span>
              </div>
            )}
          </button>
        </div>
      </MotionDiv>

      {pointCharge && pointTerminals.length > 0 && (
        <PointChargeOverlay
          amount={pointCharge.amount}
          terminals={pointTerminals}
          formatPrice={formatPrice}
          onPaid={(reference) => { setPointCharge(null); registerSale(reference); }}
          onBack={() => setPointCharge(null)}
          onManual={() => { setPointCharge(null); registerSale('MP SIN CONFIRMAR (cargado a mano)'); }}
        />
      )}
    </MotionDiv>
  );
}
