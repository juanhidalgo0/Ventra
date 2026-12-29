import { useState, useEffect, useRef } from 'react';
import { Modal } from '../ui/Modal';
import CashSourcePicker, { CashSource, isCashMethod, CASH_SOURCE_MISSING } from '../common/CashSourcePicker';
import { readPurchaseAuto, savePurchaseAuto, roundPriceUp, PRICE_ROUND_STEPS } from '../mobile/ScanInvoiceSheet';
import { 
  ArrowLeft, 
  Search, 
  Scan, 
  Plus, 
  History, 
  Trash2, 
  Save, 
  ChevronDown,
  CheckCircle2,
  Clock,
  Printer,
  FileText,
  RefreshCw,
  Sparkles,
  AlertTriangle,
  DollarSign,
  Link as LinkIcon,
  X,
  ChevronLeft,
  Image as ImageIcon,
  Layers,
  FileSpreadsheet
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../../services/api';
import ScanNotesPanel, { restockCost, applyRaiseGroup, type ScanNote } from './ScanNotesPanel';
import { MissingField, missingOf, splitMissing } from './MissingGoods';
import InvoiceBoletaView, { useStoredPhotos } from './InvoiceBoletaView';
import { useFeature } from '../../stores/businessStore';
import { toast } from 'react-hot-toast';
import { setStoreSetting } from '../../services/storeSettings';
import { COMING_SOON } from '../../utils/comingSoon';
import { ComingSoonBadge } from '../common/ComingSoon';
import { OPEN_SCAN_KEY } from './InvoiceScanCard';
import { startScanJob } from './ScanJobPanel';
import PurchaseItemsTable, { rowId } from './PurchaseItemsTable';
import FirstInvoicePanel from './FirstInvoicePanel';
import PurchaseFiscalPanel from './PurchaseFiscalPanel';
import { DOC_KINDS, EMPTY_EXTRAS, docKindInfo, fiscalRecord, fiscalTotals, ivaMulFor, rateOf, type DocKind, type FiscalExtras } from '../../utils/purchaseFiscal';
import DuplicatesModal from './DuplicatesModal';
import { useConfirm } from '../common/ConfirmDialog';
import { checkPhotos, warningText, PHOTO_TIP, type PhotoWarning } from '../../utils/photoQuality';
import MoneyField from '../ui/MoneyField';
import FloatingList from '../common/FloatingList';
import CostReviewModal, { isCostReviewOn, type CostChange } from './CostReviewModal';

function buildCategoryTree(cats: any[]) {
  const parents = cats.filter(c => !c.parentCategory && !c.parentCategoryId);
  const children = cats.filter(c => c.parentCategory || c.parentCategoryId);
  
  const result: any[] = [];
  parents.forEach(parent => {
    result.push(parent);
    const subcats = children.filter(c => c.parentCategoryId === parent.id || c.parentCategory?.id === parent.id);
    subcats.forEach(sub => {
      result.push({
        ...sub,
        name: `   └ ${sub.name}`, // Indented subcategory
        isSubcategory: true
      });
    });
  });
  
  // Add any orphaned children at the end
  const addedIds = new Set(result.map(r => r.id));
  cats.forEach(c => {
    if (!addedIds.has(c.id)) {
      result.push(c);
    }
  });
  
  return result;
}

interface PurchaseItem {
  productId: string;
  /** Mismo producto en dos renglones de la boleta (por código): cada uno con su clave (ver rowId) */
  lineId?: string;
  barcode: string;
  sku?: string;
  name: string;
  variant: string;
  unit: string;
  quantity: number;
  cost: number;
  total: number;
  buyFormat: string;
  unitsPerPack: number;
  /** Renglón de una boleta escaneada que hay que mirar, y por qué (tanda 6.1: se revisa solo lo dudoso) */
  doubtful?: boolean;
  reasons?: string[];
  /** Boletas (2026-11-26): unidades de regalo dentro de quantity (el precio sigue el costo sin regalo) */
  freeUnits?: number;
  /** Vino de regalo en $ 0 (otro producto): suma stock sin tocar el costo */
  gift?: boolean;
  /** Boleta más vieja que la última compra: suma stock, no cambia costo ni precio */
  stockOnly?: boolean;
  /** Corrección a mano en la boleta (faltó mercadería): la cantidad que quedaría */
  handQuantity?: number | null;
  /** Facturado que no llegó (en la unidad del renglón): quantity sigue siendo lo facturado */
  missing?: number;
  /** Lo que conviene saber del renglón y no frena nada (regalo, boleta vieja) */
  info?: string[];
  /** Producto nuevo de una boleta: los parecidos que ya tenés, para asociarlo en vez de crearlo */
  candidates?: { id: string; name: string }[];
  /** El renglón leído de la boleta (para asociarlo a un producto existente) */
  scanned?: any;
  trackExpiry?: boolean; // El producto controla vencimiento: se pide la fecha del lote
  expiresAt?: string;
  presentationType: string;
  isNew?: boolean;
  margin?: number;
  salePrice?: number;
  discount1?: number;
  discount2?: number;
  discount3?: number;
  /** IVA del renglón en una Factura A (21, 10,5, 27…) */
  ivaRate?: number;
  /** El precio de la boleta ya era el final (en negro, B, C): cambiar el comprobante o el IVA no cambia lo que sale */
  finalPrice?: boolean;
  categoryName?: string;
  brandName?: string;
  /** EAN de la boleta para el producto que no tenía código de barras: se guarda al confirmar la compra */
  setBarcode?: string;
  /** Costo y precio de venta que tenía el producto: si cambia el costo, la venta mantiene ese margen */
  base?: { costPrice: number; salePrice: number; marginCost?: number | null };
  /** El precio de venta lo escribieron a mano: cambiar el redondeo no lo toca */
  priceManual?: boolean;
  /** El renglón de la boleta (código y nombre del proveedor): el sistema lo aprende al confirmar */
  source?: { code?: string; name?: string };
  newProductData?: {
    name: string;
    barcode?: string;
    sku?: string;
    salePrice?: number;
    categoryId?: string | null;
    brandId?: string | null;
    unitsPerPack?: number;
    presentationType?: string;
  };
}

/** Costo del renglón después de los descuentos en cascada del proveedor. */
/** Costo contra el que se mide el margen: el de antes de una oferta si el precio quedó igual (products.margin_cost) */
const marginBase = (p: { costPrice?: any; marginCost?: any } | null | undefined) => (Number(p?.marginCost) > 0 ? Number(p!.marginCost) : Number(p?.costPrice) || 0);
const formatMoney = (n: number) => `$ ${(Math.round(n * 100) / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

const netCostOf = (item: { cost: any; discount1?: any; discount2?: any; discount3?: any }) => {
  const c = parseFloat(item.cost as any) || 0;
  const d = (v: any) => 1 - (parseFloat(v as any) || 0) / 100;
  return parseFloat((c * d(item.discount1) * d(item.discount2) * d(item.discount3)).toFixed(4));
};

/** Precio de venta desde el costo y el margen, redondeado como se eligió en Compras (10, 50, 100, 1000 o sin) */
const calculateSuggestedPrice = (cost: number, margin: number, useIva: boolean | number = true, step: number = readPurchaseAuto().round) => {
  // useIva: true/false (21% o nada) o el multiplicador del renglón (1,105 en una Factura A al 10,5%)
  const baseCost = cost * (typeof useIva === 'number' ? useIva : useIva ? 1.21 : 1);
  return roundPriceUp(baseCost * (1 + margin / 100), step);
};

const isExcelOrCsv = (file: File) => {
  const n = (file.name || '').toLowerCase();
  return n.endsWith('.xlsx') || n.endsWith('.xls') || n.endsWith('.csv');
};

const isPdf = (file: File) => (file.name || '').toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';

/** PDF y planillas se leen en la PC, sin IA ni costo */
const isDocumentFile = (file: File) => isExcelOrCsv(file) || isPdf(file);

const FilePreview = ({ file }: { file: File }) => {
  const [src, setSrc] = useState<string>('');
  const isExcel = isDocumentFile(file);

  useEffect(() => {
    if (isExcel) return;
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file, isExcel]);

  if (isExcel) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 p-1.5 text-center select-none">
        {isPdf(file)
          ? <FileText className="w-6 h-6 mb-1 text-emerald-600 dark:text-emerald-400 shrink-0" />
          : <FileSpreadsheet className="w-6 h-6 mb-1 text-emerald-600 dark:text-emerald-400 shrink-0" />}
        <span className="text-[8px] font-bold truncate max-w-full text-slate-800 dark:text-slate-200" title={file.name}>
          {file.name}
        </span>
        <span className="text-[7px] font-black text-emerald-600 dark:text-emerald-400 uppercase">
          {isPdf(file) ? 'PDF' : 'Excel / CSV'}
        </span>
      </div>
    );
  }

  if (!src) return null;

  return (
    <img 
      src={src} 
      alt="Preview" 
      className="w-full h-full object-cover" 
    />
  );
};

/** Debajo del producto: cuánto subió desde la última compra y si otro proveedor lo vendió más barato */
function CostInsight({ info }: { info: { changePct: number; lastSupplier: string; cheaper: { supplierName: string; cost: number } | null } }) {
  const money = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`;
  const big = Math.abs(info.changePct) >= 10;
  return (
    <div className="mt-0.5 space-y-0.5 text-nota font-semibold normal-case">
      {big && (
        <p className={info.changePct > 0 ? 'text-rose-600' : 'text-emerald-600'}>
          {info.changePct > 0 ? '▲' : '▼'} {info.changePct > 0 ? '+' : ''}{String(info.changePct).replace('.', ',')}% desde la última compra{info.lastSupplier ? ` (${info.lastSupplier})` : ''}
        </p>
      )}
      {info.cheaper && <p className="text-amber-700">Más barato en {info.cheaper.supplierName}: {money(info.cheaper.cost)} c/u</p>}
    </div>
  );
}

/** "¿Es alguno de estos?": los productos tuyos más parecidos al renglón de la boleta */
function CandidateChips({ candidates, onPick }: { candidates?: { id: string; name: string }[]; onPick: (id: string) => void }) {
  if (!candidates?.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
      <span className="text-nota font-bold text-slate-500">¿Ya lo tenés? Tocá el tuyo:</span>
      {candidates.map((c) => (
        <button key={c.id} type="button" onClick={() => onPick(c.id)}
          className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-nota font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer">
          {c.name}
        </button>
      ))}
    </div>
  );
}

export default function NewPurchaseScreen({ onBack, initialPurchase, onConfirmed, photos }: {
  onBack: () => void;
  initialPurchase?: any;
  /** Revisando varias boletas en pestañas: al confirmar pasa a la siguiente en vez de volver */
  onConfirmed?: () => void;
  /** Fotos de esta boleta (de la lectura en segundo plano), para compararlas al lado */
  photos?: string[];
}) {
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);

  const loadSuppliers = async () => {
    try {
      const { data } = await api.get('/suppliers');
      setSuppliers(data);
    } catch {}
  };

  const loadBrands = async () => {
    try {
      const { data } = await api.get('/brands');
      setBrands(data);
    } catch {}
  };

  const loadCategories = async () => {
    try {
      const { data } = await api.get('/categories');
      setCategories(data);
    } catch {}
  };

  const [defaultMargin, setDefaultMargin] = useState<number>(() => {
    const saved = localStorage.getItem('purchase_default_margin');
    return saved ? parseInt(saved, 10) : 40;
  });



  // Borrador en el navegador: la compra nueva tiene uno y cada boleta por revisar el suyo (así, al pasar
  // de una pestaña a otra no se pierde lo corregido ni se mezclan renglones de otra compra)
  const DRAFT_KEY = initialPurchase?.id ? `purchase_draft2:${initialPurchase.id}` : 'purchase_draft';
  const draft = (() => {
    const saved = localStorage.getItem(DRAFT_KEY);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return null;
  })();

  const [selectedSupplier, setSelectedSupplier] = useState<any>(draft?.selectedSupplier || null);
  const [supplierSearch, setSupplierSearch] = useState(draft?.supplierSearch || '');
  const [showSupplierResults, setShowSupplierResults] = useState(false);
  
  const [invoiceNumber, setInvoiceNumber] = useState(draft?.invoiceNumber || '');
  const [date, setDate] = useState(draft?.date || new Date().toISOString().split('T')[0]);
  
  const [items, setItems] = useState<PurchaseItem[]>(draft?.items || []);
  const expiryEnabled = useFeature('expiry');
  // "Cargar boleta" desde Inventario o Compras: entra con la carga de la boleta ya abierta
  const [showScanModal, setShowScanModal] = useState(false);
  // Primera boleta de un proveedor (tanda 3): asociar de corrido; y la pantalla de productos repetidos
  const [firstSupplier, setFirstSupplier] = useState(false);
  // Boleta que ya se cargó antes: al confirmar se pide un sí explícito (si no, el stock se suma dos veces)
  const [duplicateOf, setDuplicateOf] = useState<{ createdAt: string; status?: string } | null>(null);
  const [askConfirm, confirmDialog] = useConfirm();
  // "Cambios de costo": al confirmar, los productos que cambiaron de costo juntos para elegir el precio
  const [costReview, setCostReview] = useState<CostChange[] | null>(null);
  // Avisos de la boleta escaneada (regalos, boleta vieja, correcciones a mano, aumentos…) y los ya resueltos
  const [scanNotes, setScanNotes] = useState<ScanNote[]>([]);
  const [notesDone, setNotesDone] = useState<Set<number>>(new Set());
  // Revisión visual (la boleta pintada con el recorte de foto de cada renglón) o la tabla de siempre
  const [reviewView, setReviewView] = useState<'boleta' | 'tabla'>('boleta');
  // De qué foto es cada posición y cuánto girarla (para los recortes)
  const [photoMeta, setPhotoMeta] = useState<{ images: number[] | null; turns: number[] }>({ images: null, turns: [] });
  // La factura de un remito que ya sumó el stock (tanda 5.1): se confirma sin volver a sumarlo
  const remitoMatch = initialPurchase?.draft?.remitoMatch || null;
  const [asRemitoInvoice, setAsRemitoInvoice] = useState(true);
  const [showDuplicates, setShowDuplicates] = useState(false);
  // Revisar solo lo dudoso (tanda 6.1): lo que está bien queda plegado; el control del total, a la vista
  const [scanCheck, setScanCheck] = useState<{ ok: boolean | null; message: string; printed: number | null } | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);
  useEffect(() => {
    try { if (sessionStorage.getItem(OPEN_SCAN_KEY) === '1') { sessionStorage.removeItem(OPEN_SCAN_KEY); if (!initialPurchase) setShowScanModal(true); } } catch { /* nada */ }
  }, []);
  const [useIvaGlobal, setUseIvaGlobal] = useState<boolean>(() => localStorage.getItem('purchase_use_iva') === 'true');
  // Comprobante (Factura A/B/C o presupuesto en negro), descuento general, percepciones y redondeo.
  // Sin comprobante elegido, todo sigue como antes (el "Calcular IVA 21%")
  const [docKind, setDocKindState] = useState<DocKind>(draft?.docKind || '');
  const [extras, setExtras] = useState<FiscalExtras>(draft?.extras || EMPTY_EXTRAS);
  const kindTouched = useRef(!!draft?.docKind);
  const [hideMargin, setHideMargin] = useState(() => localStorage.getItem('purchase_hide_margin') === 'true');
  /** Multiplicador del costo cargado al costo final del producto (IVA del renglón, del comprobante o el 21% de antes) */
  const ivaMul = (i?: { ivaRate?: any } | null) => ivaMulFor(docKind, useIvaGlobal, i);
  const kindsBySupplier = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem('purchase_doc_kinds') || '{}') || {}; } catch { return {}; } };
  const setDocKind = (k: DocKind) => {
    kindTouched.current = true;
    setDocKindState(k);
    // El próximo comprobante de este proveedor arranca igual
    if (selectedSupplier?.id) setStoreSetting('purchase_doc_kinds', JSON.stringify({ ...kindsBySupplier(), [selectedSupplier.id]: k }));
  };
  useEffect(() => {
    if (!selectedSupplier?.id || kindTouched.current) return;
    const k = kindsBySupplier()[selectedSupplier.id];
    if (k !== undefined && ['', 'A', 'B', 'C', 'X'].includes(k)) setDocKindState(k as DocKind);
  }, [selectedSupplier?.id]);
  const toggleMargin = () => {
    const v = !hideMargin;
    setHideMargin(v);
    setStoreSetting('purchase_hide_margin', String(v));
  };

  useEffect(() => {
    // Ya se estaba revisando esta boleta: queda como la dejaron
    if (initialPurchase && draft) return;
    if (initialPurchase) {
      setInvoiceNumber(initialPurchase.invoiceNumber || '');
      setDate(initialPurchase.date ? initialPurchase.date.split('T')[0] : new Date().toISOString().split('T')[0]);
      if (initialPurchase.supplier) {
        setSelectedSupplier(initialPurchase.supplier);
        setSupplierSearch(initialPurchase.supplier.name);
      }
      setPaymentStatus(initialPurchase.paymentStatus || 'PAID');
      setPaymentMethod(initialPurchase.paymentMethod || 'Efectivo');
      // La nota interna de la boleta escaneada ("falta revisarla") no va a la compra
      setNotes(initialPurchase.status === 'PENDING' && /falta revisarl/i.test(initialPurchase.notes || '') ? '' : (initialPurchase.notes || ''));
      // Escaneada desde el celular con la versión nueva: los renglones tal como se leyeron
      if (initialPurchase.draft) {
        // La boleta decía contado / cuenta corriente: arranca así (el dueño lo puede cambiar)
        if (initialPurchase.draft.paymentSuggested === 'PAID' || initialPurchase.draft.paymentSuggested === 'OWED') setPaymentStatus(initialPurchase.draft.paymentSuggested);
        // Con pestañas, por qué hay que mirarla va arriba fijo (ReviewTabs), no en un aviso que se va
        applyScanResult({ ...initialPurchase.draft, matchedSupplier: initialPurchase.supplier ? null : initialPurchase.draft.matchedSupplier }, { quiet: !!onConfirmed });
        if (initialPurchase.draft.why?.length && !onConfirmed) toast(`Quedó para revisar porque ${initialPurchase.draft.why.join(' y ')}.`, { icon: 'ℹ️', duration: 10000 });
        return;
      }

      const loadedItems = (initialPurchase.items || []).map((item: any) => {
        // Lo guardado es el costo final: se muestra con o sin IVA según cómo esté cargada la compra
        const cost = item.cost / ivaMul();
        const total = item.total / ivaMul();
        return {
          productId: item.productId,
          barcode: item.product?.barcode || '',
          sku: item.product?.sku || '',
          name: item.productName || item.product?.name || '',
          categoryName: item.product?.category?.name || '-',
          brandName: item.product?.brand?.name || '-',
          variant: '-',
          unit: item.product?.unit || 'UNIT',
          quantity: item.quantity,
          cost,
          total,
          finalPrice: true,
          buyFormat: item.buyFormat || 'UNIT',
          unitsPerPack: item.product?.unitsPerPack || 1,
          presentationType: item.product?.presentationType || 'UNIT',
          margin: item.product ? Math.round(((item.product.salePrice - item.cost) / item.cost) * 100) : 0,
          salePrice: item.product?.salePrice || 0,
          trackExpiry: Boolean(item.product?.trackExpiry),
          base: item.product ? { costPrice: item.product.costPrice || 0, salePrice: item.product.salePrice || 0, marginCost: item.product.marginCost ?? null } : undefined,
        };
      });
      setItems(loadedItems);
    }
  }, [initialPurchase]);

  // Se guardan cuando el usuario los cambia, no al abrir: si no, el valor de esta PC pisaba
  // el que llegó de otra caja (son ajustes del comercio, ver services/storeSettings)
  const lastIva = useRef(useIvaGlobal);
  const lastKind = useRef(docKind);
  const lastMargin = useRef(defaultMargin);
  const marginTouched = useRef(true);
  useEffect(() => {
    // Al abrir no se recalcula nada: pisaba el precio anotado a mano en la boleta y el que mantiene
    // el margen del producto. Solo cuando el dueño cambia "Calcular IVA".
    // Lo mismo al cambiar el comprobante (Factura A suma el IVA de cada renglón; B, C y presupuesto no)
    if (lastIva.current === useIvaGlobal && lastKind.current === docKind) return;
    if (lastIva.current !== useIvaGlobal) setStoreSetting('purchase_use_iva', useIvaGlobal.toString());
    const before = { kind: lastKind.current, iva: lastIva.current };
    lastIva.current = useIvaGlobal;
    lastKind.current = docKind;
    setItems(prev => prev.map(item => {
      // El precio de la boleta era el final: lo que sale el producto no cambia, solo cómo se muestra el costo
      if (item.finalPrice) {
        const k = ivaMulFor(before.kind, before.iva, item) / ivaMul(item);
        if (k === 1) return item;
        return { ...item, cost: Math.round((parseFloat(item.cost as any) || 0) * k * 10000) / 10000, total: Math.round((Number(item.total) || 0) * k * 100) / 100 };
      }
      // Boleta vieja o regalo de otro producto: el precio de venta no cambia
      if (!item.isNew && (item.stockOnly || item.gift)) return item;
      // Con regalo, el precio sale del costo sin regalo (el de reposición)
      const c = restockCost(parseFloat(item.cost as any) || 0, Number(item.quantity) || 0, item.freeUnits);
      const m = item.margin !== undefined ? item.margin : defaultMargin;
      const suggested = calculateSuggestedPrice(c, m, ivaMul(item));
      return {
        ...item,
        salePrice: suggested,
        newProductData: item.isNew ? {
          ...item.newProductData!,
          salePrice: suggested
        } : item.newProductData
      };
    }));
  }, [useIvaGlobal, docKind]);

  useEffect(() => {
    // Solo cuando el dueño cambia el margen general (al abrir pisaba el precio anotado a mano en la boleta)
    if (lastMargin.current === defaultMargin) return;
    lastMargin.current = defaultMargin;
    if (marginTouched.current) setStoreSetting('purchase_default_margin', defaultMargin.toString());
    marginTouched.current = true;
    setItems(prev => prev.map(item => {
      if (item.isNew && !(Number(item.scanned?.handPrice) > 0)) {
        const costVal = restockCost(parseFloat(item.cost as any) || 0, Number(item.quantity) || 0, item.freeUnits);
        const suggested = calculateSuggestedPrice(costVal, defaultMargin, ivaMul(item));
        return {
          ...item,
          margin: defaultMargin,
          salePrice: suggested,
          newProductData: {
            ...item.newProductData!,
            salePrice: suggested
          }
        };
      }
      return item;
    }));
  }, [defaultMargin, useIvaGlobal, docKind]);

  const [productSearch, setProductSearch] = useState('');
  const [productResults, setProductResults] = useState<any[]>([]);
  
  const [paymentStatus, setPaymentStatus] = useState<'PAID' | 'OWED'>(draft?.paymentStatus || 'PAID');
  const [paymentMethod, setPaymentMethod] = useState(draft?.paymentMethod || 'Efectivo');
  // Pagada en efectivo: de qué caja sale la plata
  const [cashSource, setCashSource] = useState<CashSource | null>(null);
  const paidFrom = () => (paymentStatus === 'PAID' && isCashMethod(paymentMethod) ? cashSource : null);
  const warnCash = (r: any) => { if (r?.data?.cashWarning) toast.error(r.data.cashWarning, { duration: 9000 }); };
  const [notes, setNotes] = useState(draft?.notes || '');
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFixedAmount, setIsFixedAmount] = useState(false);
  const [fixedAmountTotal, setFixedAmountTotal] = useState<string>('');
  const productInputRef = useRef<HTMLInputElement>(null);
  const unmatchedSearchInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const focusUnmatchedSearch = () => {
    setTimeout(() => {
      unmatchedSearchInputRef.current?.focus();
    }, 100);
  };

  const handleEditPendingNewProduct = (index: number, field: string, value: any) => {
    setPendingNewProducts(prev => {
      const updated = [...prev];
      const item = updated[index];

      if (field === 'presentationType') {
        const oldType = item.presentationType || 'UNIT';
        const newType = value;
        const upb = item.unitsPerPack || 1;
        if (oldType === 'UNIT' && newType === 'PACK') {
          // Convert to PACK: divide quantity by upb, multiply cost by upb
          const q = parseFloat(item.quantity) || 0;
          const c = parseFloat(item.cost) || 0;
          item.quantity = Math.max(1, Math.round(q / upb));
          item.cost = parseFloat((c * upb).toFixed(2));
        } else if (oldType === 'PACK' && newType === 'UNIT') {
          // Convert to UNIT: multiply quantity by upb, divide cost by upb
          const q = parseFloat(item.quantity) || 0;
          const c = parseFloat(item.cost) || 0;
          item.quantity = q * upb;
          item.cost = parseFloat((c / upb).toFixed(2));
        }
      }

      item[field] = value;

      if (field === 'quantity' || field === 'cost' || field === 'presentationType' || field === 'unitsPerPack') {
        const q = parseFloat(item.quantity) || 0;
        const c = parseFloat(item.cost) || 0;
        item.total = parseFloat((q * c).toFixed(2));
      }
      return updated;
    });
  };

  const handleDeletePendingNewProduct = (index: number) => {
    setPendingNewProducts(prev => prev.filter((_, idx) => idx !== index));
  };

  // AI Scanning States
  const [isScanning, setIsScanning] = useState(false);
  // Fotos del comprobante que se está revisando, para compararlas con los renglones leídos
  const [scanPhotos, setScanPhotos] = useState<string[]>([]);
  const [showPhotos, setShowPhotos] = useState(false);
  useEffect(() => () => { scanPhotos.forEach((u) => URL.revokeObjectURL(u)); }, [scanPhotos]);
  // Las de la lectura en segundo plano (no son de esta pantalla: no se liberan acá)
  // Escaneada en otro aparato (el celular, otra PC): las fotos que quedaron guardadas con la compra
  const storedPhotos = useStoredPhotos(initialPurchase?.id, !scanPhotos.length && !(photos || []).length);
  const shownPhotos = scanPhotos.length ? scanPhotos : (photos || []).length ? (photos || []) : storedPhotos;
  // Las fotos traían varios comprobantes: este se revisa acá y los demás quedan en Compras → Por revisar
  const [otherDocs, setOtherDocs] = useState<{ total: number; current: string; saved: string[]; skipped: string[]; failed: string[] } | null>(null);
  const [scanStep, setScanStep] = useState('');
  const [scanProgress, setScanProgress] = useState(0);
  const [showTotalPrompt, setShowTotalPrompt] = useState(false);
  const [manualTotalInput, setManualTotalInput] = useState('');
  const [selectedFilesForScan, setSelectedFilesForScan] = useState<File[]>([]);
  // Fotos movidas, oscuras o chicas: se avisa antes de subir, nunca se bloquea (utils/photoQuality)
  const [photoWarnings, setPhotoWarnings] = useState<PhotoWarning[]>([]);
  const [photoWarningsOk, setPhotoWarningsOk] = useState(false);
  useEffect(() => {
    let alive = true;
    setPhotoWarningsOk(false);
    if (!selectedFilesForScan.length) { setPhotoWarnings([]); return; }
    checkPhotos(selectedFilesForScan).then((w) => { if (alive) setPhotoWarnings(w); }).catch(() => {});
    return () => { alive = false; };
  }, [selectedFilesForScan]);
  const [unmatchedItems, setUnmatchedItems] = useState<any[]>(draft?.unmatchedItems || []);
  const [activeUnmatchedIndex, setActiveUnmatchedIndex] = useState<number | null>(draft?.activeUnmatchedIndex !== undefined ? draft.activeUnmatchedIndex : null);
  const [quickProductSearch, setQuickProductSearch] = useState('');
  const [quickProductResults, setQuickProductResults] = useState<any[]>([]);
  const [showNewProductsModal, setShowNewProductsModal] = useState(draft?.showNewProductsModal || false);
  const [pendingNewProducts, setPendingNewProducts] = useState<any[]>(draft?.pendingNewProducts || []);

  // Quick Create Modal States
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [quickCreateForm, setQuickCreateForm] = useState({
    name: '',
    barcode: '',
    costPrice: 0,
    salePrice: 0
  });
  const [useIvaForQuickCreate, setUseIvaForQuickCreate] = useState(true);

  useEffect(() => {
    loadSuppliers();
    loadCategories();
    loadBrands();
  }, []);

  useEffect(() => {
    if (showNewProductsModal && pendingNewProducts.length > 0) {
      setTimeout(() => {
        const firstInput = document.getElementById('modal-name-0') as HTMLInputElement | null;
        if (firstInput) {
          firstInput.focus();
          firstInput.select();
        }
      }, 200);
    }
  }, [showNewProductsModal, pendingNewProducts.length]);

  const clearDraft = () => {
    setSelectedSupplier(null);
    setSupplierSearch('');
    setInvoiceNumber('');
    setDate(new Date().toISOString().split('T')[0]);
    setItems([]);
    setPaymentStatus('PAID');
    setPaymentMethod('Efectivo');
    setNotes('');
    setUnmatchedItems([]);
    setActiveUnmatchedIndex(null);
    setShowNewProductsModal(false);
    setPendingNewProducts([]);
    setDocKindState('');
    setExtras(EMPTY_EXTRAS);
    kindTouched.current = false;
    localStorage.removeItem(DRAFT_KEY);
  };

  useEffect(() => {
    const draftData = {
      selectedSupplier,
      supplierSearch,
      invoiceNumber,
      date,
      items,
      paymentStatus,
      paymentMethod,
      notes,
      unmatchedItems,
      activeUnmatchedIndex,
      showNewProductsModal,
      pendingNewProducts,
      docKind,
      extras
    };
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draftData)); } catch { /* sin espacio */ }
  }, [
    selectedSupplier,
    supplierSearch,
    invoiceNumber,
    date,
    items,
    paymentStatus,
    paymentMethod,
    notes,
    unmatchedItems,
    activeUnmatchedIndex,
    showNewProductsModal,
    pendingNewProducts,
    docKind,
    extras
  ]);



  const searchProducts = async (query: string) => {
    setProductSearch(query);
    if (query.length < 2) {
      setProductResults([]);
      return;
    }
    try {
      const { data } = await api.get('/products', { params: { search: query } });
      setProductResults(data);
      // If query is an exact barcode match and only one result, add it
      if (data.length === 1 && data[0].barcode === query) {
        addItem(data[0]);
      }
    } catch {}
  };

  const searchUnmatchedProducts = async (query: string) => {
    setQuickProductSearch(query);
    if (query.length < 2) {
      setQuickProductResults([]);
      return;
    }
    try {
      const { data } = await api.get('/products', { params: { search: query } });
      setQuickProductResults(data);
    } catch {}
  };

  const handleQuickSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = quickProductSearch.trim();
      if (!code) return;

      try {
        const { data: existing } = await api.get(`/products/barcode/${code}`).catch(() => ({ data: null }));
        if (existing) {
          handleAssociateUnmatched(existing.id, activeUnmatchedIndex!);
          setQuickProductSearch('');
        } else {
          const unmatched = unmatchedItems[activeUnmatchedIndex!];
          setQuickCreateForm({
            name: unmatched.name.toUpperCase(),
            barcode: code,
            costPrice: unmatched.cost || 0,
            salePrice: Number(unmatched.handPrice) || calculateSuggestedPrice(unmatched.cost || 0, defaultMargin)
          });
          setShowQuickCreate(true);
          setQuickProductSearch('');
          setTimeout(() => {
            const barcodeInput = document.getElementById('quick-create-barcode') as HTMLInputElement | null;
            if (barcodeInput) {
              barcodeInput.focus();
              barcodeInput.select();
            }
          }, 150);
        }
      } catch (err) {
        const unmatched = unmatchedItems[activeUnmatchedIndex!];
        setQuickCreateForm({
          name: unmatched.name.toUpperCase(),
          barcode: code,
          costPrice: unmatched.cost || 0,
          salePrice: Number(unmatched.handPrice) || calculateSuggestedPrice(unmatched.cost || 0, defaultMargin)
        });
        setShowQuickCreate(true);
        setQuickProductSearch('');
        setTimeout(() => {
          const barcodeInput = document.getElementById('quick-create-barcode') as HTMLInputElement | null;
          if (barcodeInput) {
            barcodeInput.focus();
            barcodeInput.select();
          }
        }, 150);
      }
    }
  };

  const addItem = (product: any) => {
    const existing = items.find(i => i.productId === product.id);
    if (existing) {
      updateItem(product.id, 'quantity', existing.quantity + 1);
    } else {
      const initCostWithIva = product.costPrice || 0;
      // Factura A: el IVA que tiene cargado el producto (si no, 21)
      const row = { ivaRate: Number(product.taxRate) > 0 ? Number(product.taxRate) : 21 };
      const initCost = initCostWithIva / ivaMul(row);
      const initSale = product.salePrice || 0;
      const baseCost = initCost * ivaMul(row);
      const initMargin = baseCost > 0 ? Math.round(((initSale - baseCost) / baseCost) * 100) : 0;
      setItems([...items, {
        productId: product.id,
        barcode: product.barcode,
        sku: product.sku || '',
        name: product.name,
        categoryName: product.category?.name || '-',
        brandName: product.brand?.name || '-',
        variant: '-',
        unit: product.unit || 'UNIT',
        quantity: 1,
        cost: parseFloat(initCost.toFixed(2)),
        total: parseFloat(initCost.toFixed(2)),
        buyFormat: 'UNIT',
        unitsPerPack: product.unitsPerPack || 1,
        presentationType: product.presentationType || 'UNIT',
        margin: initMargin,
        salePrice: initSale,
        ivaRate: row.ivaRate,
        trackExpiry: Boolean(product.trackExpiry),
        base: { costPrice: product.costPrice || 0, salePrice: product.salePrice || 0, marginCost: product.marginCost ?? null },
      }]);
    }
    setProductSearch('');
    setProductResults([]);
    productInputRef.current?.focus();
  };

  const updateItem = (id: string, field: keyof PurchaseItem, value: any) => {
    setItems(items.map(item => {
      if (rowId(item) === id) {
        const updated = { ...item, [field]: value };
        if (updated.isNew && field === 'barcode') {
          updated.newProductData = {
            ...updated.newProductData!,
            barcode: value || null
          };
        }
        
        const q = parseFloat(updated.quantity as any) || 0;
        const c = netCostOf(updated);
        updated.total = q * c;

        if (field === 'cost' || field === 'discount1' || field === 'discount2' || field === 'discount3' || field === 'ivaRate') {
          if (updated.isNew) {
            const currentMargin = updated.margin !== undefined ? updated.margin : defaultMargin;
            updated.salePrice = calculateSuggestedPrice(c, currentMargin, ivaMul(updated));
            updated.newProductData = {
              ...updated.newProductData!,
              salePrice: updated.salePrice
            };
          } else {
            // Con regalo, el precio sigue el costo sin regalo (el de reposición)
            const pc = restockCost(c, q, updated.freeUnits);
            const baseCost = pc * ivaMul(updated);
            // El precio de venta acompaña al costo: se mantiene el margen que ya tenía el producto
            if (updated.base && updated.base.costPrice > 0 && !updated.stockOnly) updated.salePrice = keepMarginPrice(updated.base, pc, undefined, ivaMul(updated));
            updated.margin = baseCost > 0 ? Math.round(((updated.salePrice! - baseCost) / baseCost) * 100) : 0;
          }
        } else if (field === 'margin') {
          const m = parseFloat(value) || 0;
          updated.priceManual = false;
          updated.salePrice = calculateSuggestedPrice(c, m, ivaMul(updated));
          if (updated.isNew) {
            updated.newProductData = {
              ...updated.newProductData!,
              salePrice: updated.salePrice
            };
          }
        } else if (field === 'salePrice') {
          const s = parseFloat(value) || 0;
          updated.priceManual = true;
          const baseCost = c * ivaMul(updated);
          updated.margin = baseCost > 0 ? Math.round(((s - baseCost) / baseCost) * 100) : 0;
          if (updated.isNew) {
            updated.newProductData = {
              ...updated.newProductData!,
              salePrice: s
            };
          }
        }

        return updated;
      }
      return item;
    }));
  };

  const removeItem = (id: string) => {
    setItems(items.filter(i => rowId(i) !== id));
  };

  const calculateTotal = () => items.reduce((sum, item) => sum + item.total, 0);

  const handleFileSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setSelectedFilesForScan(Array.from(files));
    setManualTotalInput('');
    setShowTotalPrompt(true);
    e.target.value = ''; // Reset input so it can be clicked again
  };

  // Aumentos desde la última compra y si otro proveedor lo vendió más barato (ver /purchases/cost-insights)
  const [costInsights, setCostInsights] = useState<Record<string, any>>({});
  const insightKey = items.filter((i) => !i.isNew).map((i) => `${i.productId}:${netCostOf(i)}`).join('|') + `#${selectedSupplier?.id || ''}`;
  useEffect(() => {
    const list = items.filter((i) => !i.isNew && netCostOf(i) > 0);
    if (!list.length) { setCostInsights({}); return; }
    const t = setTimeout(() => {
      api.post('/purchases/cost-insights', {
        supplierId: selectedSupplier?.id,
        // El backend compara con IVA: si la compra se carga sin IVA, el costo ya es el final
        items: list.map((i) => ({ productId: i.productId, cost: netCostOf(i) * ivaMul(i) / 1.21 })),
      }, { silent: true } as any).then(({ data }) => setCostInsights(data || {})).catch(() => {});
    }, 600);
    return () => clearTimeout(t);
  }, [insightKey, useIvaGlobal, docKind, items.map((i) => rateOf(i)).join(',')]);

  /** El precio de venta que mantiene el margen del producto con el costo nuevo (redondeado según Compras) */
  const keepMarginPrice = (product: any, netCost: number, step: number = readPurchaseAuto().round, mul: number = ivaMul()) => {
    const auto = readPurchaseAuto();
    const cost = netCost * mul;
    const ref = marginBase(product);
    // Si el costo baja (una oferta) el precio de venta queda igual; para bajarlo está "Bajarlo a $ X" en el renglón
    if (!auto.keepMargin || !(ref > 0) || !(cost > 0) || cost <= ref + 0.01) return product.salePrice;
    return roundPriceUp(product.salePrice * (cost / ref), step);
  };
  /** El precio que mantiene el margen aunque el costo haya bajado (lo que ofrece "Bajarlo a $ X") */
  const lowerPriceFor = (it: PurchaseItem): { pct: number; price: number } | null => {
    const product: any = it.base;
    if (it.isNew || it.stockOnly || it.gift || !product) return null;
    const ref = marginBase(product);
    const cost = restockCost(netCostOf(it), Number(it.quantity) || 0, it.freeUnits) * ivaMul(it);
    if (!(ref > 0) || !(cost > 0) || cost >= ref - 0.01) return null;
    const price = roundPriceUp(product.salePrice * (cost / ref), readPurchaseAuto().round);
    return price < product.salePrice - 0.01 ? { pct: Math.round((1 - cost / ref) * 100), price } : null;
  };

  /** Redondeo de los precios de venta (el mismo ajuste que usan las boletas del celular y la carga sola) */
  const [priceRound, setPriceRound] = useState(() => readPurchaseAuto().round);
  const changePriceRound = (step: number) => {
    setPriceRound(step);
    savePurchaseAuto({ ...readPurchaseAuto(), round: step });
    // Los precios calculados de esta boleta se vuelven a calcular; los escritos a mano quedan
    setItems((prev) => prev.map((it) => {
      if (it.priceManual) return it;
      const c = netCostOf(it);
      const baseCost = c * ivaMul(it);
      if (it.isNew) {
        const sale = calculateSuggestedPrice(c, it.margin !== undefined ? it.margin : defaultMargin, ivaMul(it), step);
        return { ...it, salePrice: sale, newProductData: it.newProductData ? { ...it.newProductData, salePrice: sale } : it.newProductData };
      }
      if (!it.base || !(it.base.costPrice > 0) || it.stockOnly || it.gift) return it;
      const sale = keepMarginPrice(it.base, restockCost(c, Number(it.quantity) || 0, it.freeUnits), step, ivaMul(it));
      return { ...it, salePrice: sale, margin: baseCost > 0 ? Math.round(((sale - baseCost) / baseCost) * 100) : it.margin };
    }));
  };

  /** Un renglón de la boleta que no está en el catálogo → producto nuevo en la lista (se edita, se borra o se asocia ahí) */
  const newItemFromScan = (item: any, idx: number): PurchaseItem => {
    // Precio de venta: el anotado a mano en la boleta o el del margen de siempre
    const margin = item.margin !== undefined ? item.margin : defaultMargin;
    const sale = Number(item.handPrice) || calculateSuggestedPrice(item.cost, margin, ivaMul());
    const base = item.cost * ivaMul();
    // Dos o más comercios ya cargaron este código del proveedor: el producto nuevo viene con su nombre y bulto
    const shared = item.shared?.confidence === 'alta' ? item.shared : null;
    const productName = String(shared?.name || item.name || '').toUpperCase();
    const productUpp = Number(shared?.unitsPerPack) > 1 ? Number(shared.unitsPerPack) : item.unitsPerPack || 1;
    return {
    salePrice: sale,
    margin: base > 0 ? Math.round(((sale - base) / base) * 100) : margin,
    productId: `NEW_PRODUCT_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    barcode: item.barcode || '',
    sku: item.sku || '',
    name: String(item.name || '').toUpperCase(),
    categoryName: '-',
    brandName: '-',
    variant: '-',
    unit: 'UNIT',
    quantity: item.quantity,
    cost: item.cost,
    total: item.quantity * item.cost,
    buyFormat: 'UNIT',
    unitsPerPack: item.unitsPerPack || 1,
    presentationType: 'UNIT',
    isNew: true,
    candidates: item.candidates?.length ? item.candidates : undefined,
    scanned: item,
    doubtful: true,
    reasons: Array.isArray(item.reasons) && item.reasons.length ? item.reasons : ['producto nuevo'],
    source: { code: item.sku || undefined, name: item.name },
    newProductData: {
      name: productName,
      barcode: item.barcode || null,
      sku: item.sku || null,
      salePrice: sale,
      categoryId: null,
      brandId: null,
      unitsPerPack: productUpp,
      presentationType: 'UNIT',
    },
    };
  };

  /** Categoría o marca nueva para un producto nuevo de la lista */
  const createCategoryFor = async (productId: string) => {
    const name = prompt('Nombre de la nueva categoría:');
    if (!name || !name.trim()) return;
    try {
      const { data: newCat } = await api.post('/categories', { name: name.trim(), color: '#17925F' });
      setCategories(prev => [...prev, newCat]);
      setItems(prev => prev.map(p => rowId(p) === productId ? { ...p, newProductData: { ...p.newProductData!, categoryId: newCat.id } } : p));
    } catch { toast.error('Error al crear categoría'); }
  };
  const createBrandFor = async (productId: string) => {
    const name = prompt('Nombre de la nueva marca:');
    if (!name || !name.trim()) return;
    try {
      const { data: newBrand } = await api.post('/brands', { name: name.trim() });
      setBrands(prev => [...prev, newBrand]);
      setItems(prev => prev.map(p => rowId(p) === productId ? { ...p, newProductData: { ...p.newProductData!, brandId: newBrand.id } } : p));
    } catch { toast.error('Error al crear marca'); }
  };

  /** Producto nuevo de la lista que en realidad ya tenías: pasa a ser ese producto */
  const associateNewRow = async (row: PurchaseItem, productId: string) => {
    try {
      const product = await associateRow({ ...(row.scanned || {}), quantity: row.quantity, cost: row.cost, total: row.total, name: row.name, sku: row.sku, barcode: row.barcode }, productId);
      setItems((prev) => prev.filter((i) => i.productId !== row.productId));
      toast.success(`Asociado a ${product.name}`);
    } catch {
      toast.error('Error al asociar el producto');
    }
  };

  /** Los renglones de la boleta en el orden del papel; lo agregado a mano queda después */
  const orderLikeInvoice = (list: PurchaseItem[]): PurchaseItem[] => {
    const lineOf = (r: PurchaseItem) => (Number.isInteger(r.scanned?.lineNo) ? Number(r.scanned.lineNo) : null);
    return [
      ...list.filter((r) => lineOf(r) !== null).sort((a, b) => (lineOf(a) as number) - (lineOf(b) as number)),
      ...list.filter((r) => lineOf(r) === null),
    ];
  };

  /** Lo que trae un renglón escaneado sobre regalos, boleta vieja y correcciones a mano (2026-11-26) */
  const withScanExtras = (row: PurchaseItem, item: any): PurchaseItem => {
    // Lo leído (explicación, lugar en la foto, producto encontrado) para la revisión visual
    if (!row.scanned) row.scanned = item;
    row.finalPrice = !!item.finalPrice || undefined;
    row.freeUnits = Number(item.freeUnits) > 0 ? Number(item.freeUnits) : undefined;
    row.gift = !!item.gift || undefined;
    row.stockOnly = !!item.stockOnly || undefined;
    if (Number(item.missing) > 0) row.missing = Number(item.missing);
    row.handQuantity = item.handQuantity === null || item.handQuantity === undefined || !(Number(item.handQuantity) >= 0) ? null : Number(item.handQuantity);
    row.info = Array.isArray(item.info) && item.info.length ? item.info : undefined;
    // Producto nuevo con regalo: el precio sugerido sale del costo sin regalo
    if (row.isNew && row.freeUnits && !(Number(item.handPrice) > 0)) {
      const sale = calculateSuggestedPrice(restockCost(item.cost, item.quantity, row.freeUnits), row.margin !== undefined ? row.margin : defaultMargin, ivaMul());
      row.salePrice = sale;
      if (row.newProductData) row.newProductData = { ...row.newProductData, salePrice: sale };
    }
    return row;
  };

  /** Un aviso de la boleta resuelto con su botón */
  const runScanNote = async (note: ScanNote, index: number) => {
    const a = note.action;
    if (!a) return;
    const mark = () => setNotesDone((prev) => new Set(prev).add(index));
    if (a.type === 'updateCosts') {
      // "Actualizar costos igual": la boleta vieja cambia costo y precio como cualquier otra
      setItems((prev) => prev.map((it) => {
        if (!it.stockOnly) return it;
        const c = restockCost(netCostOf(it), Number(it.quantity) || 0, it.freeUnits);
        const sale = it.base && it.base.costPrice > 0 ? keepMarginPrice(it.base, c, undefined, ivaMul(it)) : it.salePrice;
        return { ...it, stockOnly: undefined, salePrice: sale, info: (it.info || []).filter((t) => !t.startsWith('boleta del')) };
      }));
      mark();
    } else if (a.type === 'applyHand') {
      // Lo que anotaron a mano: la cantidad corregida (el importe baja en proporción); "faltó" saca el renglón
      setItems((prev) => prev.filter((it) => it.handQuantity !== 0).map((it) => {
        if (it.handQuantity === null || it.handQuantity === undefined) return it;
        const q = Number(it.handQuantity);
        const reasons = (it.reasons || []).filter((r) => !r.startsWith('a mano anotaron'));
        return { ...it, quantity: q, total: q * netCostOf(it), handQuantity: null, reasons, doubtful: reasons.length > 0 && !(it.isNew && reasons.length === 1 && reasons[0] === 'producto nuevo') ? it.doubtful : it.isNew };
      }));
      mark();
    } else if (a.type === 'raiseGroup') {
      // Los de la misma línea que no vinieron suben igual (con deshacer, en el editor de precios)
      if (await applyRaiseGroup(a, `Aumento de ${selectedSupplier?.name || 'proveedor'} (boleta ${invoiceNumber || ''})`.trim())) mark();
    }
  };

  /** Un renglón con corrección a mano: usar la cantidad anotada */
  const updateHandRow = (row: PurchaseItem) => setItems((prev) => prev.filter((it) => !(rowId(it) === rowId(row) && it.handQuantity === 0)).map((it) => {
    if (rowId(it) !== rowId(row) || it.handQuantity === null || it.handQuantity === undefined) return it;
    const q = Number(it.handQuantity);
    const reasons = (it.reasons || []).filter((r) => !r.startsWith('a mano anotaron'));
    return { ...it, quantity: q, total: q * netCostOf(it), handQuantity: null, reasons, doubtful: it.isNew || reasons.length > 0 };
  }));

  /** Lo anotado a mano, pero lo cobraron igual: el renglón queda como está y la diferencia se reclama */
  const claimHandRow = (row: PurchaseItem) => setItems((prev) => prev.map((it) => {
    if (rowId(it) !== rowId(row) || it.handQuantity === null || it.handQuantity === undefined) return it;
    const reasons = (it.reasons || []).filter((r) => !r.startsWith('a mano anotaron'));
    return { ...it, missing: Math.max(0, (Number(it.quantity) || 0) - Number(it.handQuantity)) || undefined, handQuantity: null, reasons, doubtful: it.isNew || reasons.length > 0 };
  }));
  // La factura de un remito no mueve stock: ahí no hay faltantes que anotar
  const canMissing = !(remitoMatch && asRemitoInvoice);

  /** Boleta vieja: el dueño elige si este producto solo suma stock o también cambia costo y precio */
  const toggleStockOnly = (row: PurchaseItem, on: boolean) => setItems((prev) => prev.map((it) => {
    if (rowId(it) !== rowId(row)) return it;
    const c = restockCost(netCostOf(it), Number(it.quantity) || 0, it.freeUnits);
    const sale = on ? (it.base?.salePrice ?? it.salePrice) : it.base && it.base.costPrice > 0 ? keepMarginPrice(it.base, c, undefined, ivaMul(it)) : it.salePrice;
    return { ...it, stockOnly: on || undefined, salePrice: sale };
  }));

  /** Lo leído de una boleta (recién escaneada o pendiente del celular) → renglones de la compra */
  const applyScanResult = (read: any, opts: { quiet?: boolean } = {}) => {
    // La lectura entrega todos los costos sin el 21%. Si los precios de la boleta ya eran finales (en negro,
    // factura B o C) y acá no se suma IVA, hay que devolvérselo: si no, el costo y el precio de venta quedaban 21% abajo
    const finalPrices = !!(read.pricesIncludeIva || read.invoice?.pricesIncludeIva);
    const back = (v: any) => Math.round((Number(v) || 0) * (1.21 / ivaMul()) * 100) / 100;
    const data = finalPrices && Array.isArray(read.items)
      ? { ...read, items: read.items.map((it: any) => ({ ...it, cost: back(it.cost), total: back(it.total), finalPrice: true })) }
      : read;
    setDuplicateOf(data.duplicate || null);
    if (data.duplicate) {
      toast.error(`Ojo: esta boleta ya se cargó el ${new Date(data.duplicate.createdAt).toLocaleDateString('es-AR')}${data.duplicate.status === 'PENDING' ? ' (está en "Por revisar")' : ''}. Si la confirmás de nuevo, se suma dos veces el stock.`, { duration: 15000 });
    }
    setFirstSupplier(!!data.firstFromSupplier);
    // Boletas leídas antes de que cada renglón supiera su lugar: el orden en que vinieron
    if (Array.isArray(data.items)) data.items.forEach((it: any, k: number) => { if (it && !Number.isInteger(it.lineNo)) it.lineNo = k; });
    setScanNotes(Array.isArray(data.scanNotes) ? data.scanNotes : []);
    setPhotoMeta({ images: Array.isArray(data.images) ? data.images.map(Number) : null, turns: Array.isArray(data.photoTurns) ? data.photoTurns.map(Number) : [] });
    setNotesDone(new Set());
    setScanCheck(data.check ? { ok: data.check.ok, message: data.check.message || '', printed: Number(data.printedTotal) > 0 ? Number(data.printedTotal) : null } : null);
    setShowAllRows(false);
    if (data.invoiceNumber) setInvoiceNumber(data.invoiceNumber);
    if (data.date) setDate(data.date);
    if (data.matchedSupplier) {
      setSelectedSupplier(data.matchedSupplier);
      setSupplierSearch(data.matchedSupplier.name);
    } else if (data.supplierName) {
      setSupplierSearch(data.supplierName);
    }

    const newItems: PurchaseItem[] = [];
    const unmatched: any[] = [];
    const doubtful: string[] = [];

    for (const item of data.items) {
      if (item.product) {
        // Precio de venta anotado a mano en la boleta: manda ese; si no, el que mantiene el margen
        const sale = Number(item.handPrice) > 0 ? Number(item.handPrice) : keepMarginPrice(item.product, item.cost);
        const base = item.cost * ivaMul();
        // El mismo producto en otro renglón (la boleta lo trae dos veces, por código): renglón aparte
        const repeats = newItems.filter((n) => n.productId === item.product.id).length;
        newItems.push({
          productId: item.product.id,
          lineId: repeats ? `${item.product.id}#${repeats + 1}` : undefined,
          barcode: item.product.barcode || item.barcode || '',
          sku: item.product.sku || item.sku || '',
          name: item.name || item.product.name,
          doubtful: !!item.doubtful,
          reasons: Array.isArray(item.reasons) ? item.reasons : [],
          categoryName: item.product.category?.name || '-',
          brandName: item.product.brand?.name || '-',
          variant: '-',
          unit: item.product.unit || 'UNIT',
          quantity: item.quantity,
          cost: item.cost,
          total: item.total,
          buyFormat: 'UNIT',
          unitsPerPack: item.product.unitsPerPack || 1,
          presentationType: item.product.presentationType || 'UNIT',
          // Precio de venta sugerido: sube con el costo manteniendo el margen (con o sin IVA, como esté elegido)
          salePrice: sale,
          margin: base > 0 ? Math.round(((sale - base) / base) * 100) : 0,
          trackExpiry: Boolean(item.product.trackExpiry),
          base: { costPrice: item.product.costPrice || 0, salePrice: item.product.salePrice || 0, marginCost: item.product.marginCost ?? null },
          source: { code: item.sku || undefined, name: item.name },
        });
        if (item.doubtful) doubtful.push(`${item.product.name}: ${(item.reasons || []).join(', ')}`);
      } else {
        unmatched.push(item);
      }
    }

    // Regalos, boleta vieja y correcciones a mano (2026-11-26): el precio de venta sigue el costo SIN regalo
    // (si no, el regalo bajaría el precio), y una boleta vieja o un regalo no cambian el precio
    let k = 0;
    for (const item of data.items) {
      if (!item.product) continue;
      const row = newItems[k++];
      if (!row) break;
      withScanExtras(row, item);
      if (row.stockOnly || row.gift) row.salePrice = item.product.salePrice;
      else if (row.freeUnits && !(Number(item.handPrice) > 0)) row.salePrice = keepMarginPrice(item.product, restockCost(item.cost, item.quantity, row.freeUnits));
      const priceBase = restockCost(item.cost, item.quantity, row.freeUnits) * ivaMul();
      if (row.salePrice !== undefined) row.margin = priceBase > 0 ? Math.round(((row.salePrice - priceBase) / priceBase) * 100) : 0;
    }

    if (newItems.length > 0) {
      setItems(prev => {
        const filtered = prev.filter(p => !newItems.some(n => n.productId === p.productId));
        return [...filtered, ...newItems];
      });
    }

    if (doubtful.length) {
      toast(['Revisá estos renglones:', ...doubtful.slice(0, 6)].join('\n'), { icon: '⚠️', duration: 15000, style: { maxWidth: 560, whiteSpace: 'pre-line' } });
    }

    // Control de la lectura: si las cuentas de la boleta no cierran, se avisa qué revisar
    // (en pestañas lo muestra fijo ReviewTabs, arriba de la compra)
    if (data.check && !data.check.ok && !opts.quiet) {
      const lines = [data.check.message, ...(data.check.details || []).slice(0, 3)].join('\n');
      toast(lines, { icon: '⚠️', duration: 15000, style: { maxWidth: 520, whiteSpace: 'pre-line' } });
    }

    if (unmatched.length > 0) {
      // Los que no están en tu catálogo entran a la lista como productos nuevos (antes iban a una ventana
      // aparte y, si se cerraba, se perdían). Ahí se editan, se borran o se asocian a uno que ya tenés.
      const fresh = unmatched.map((u, k) => withScanExtras(newItemFromScan(u, k), u));
      // Si la misma boleta se aplica dos veces, no se duplican los renglones nuevos
      const keyOf = (i: PurchaseItem) => `${i.source?.name || i.name}|${Number(i.quantity)}|${Number(i.cost)}`;
      const freshKeys = new Set(fresh.map(keyOf));
      setItems((prev) => [...prev.filter((p) => !(p.isNew && freshKeys.has(keyOf(p)))), ...fresh]);
      setPendingNewProducts([]);
      setShowNewProductsModal(false);
      if (!opts.quiet) toast.success(`Boleta leída: ${newItems.length} productos encontrados y ${unmatched.length} nuevos (marcados "Nuevo" en la lista).`);
    } else if (!opts.quiet) {
      toast.success(`Boleta leída: ${newItems.length} productos encontrados. Revisá y confirmá.`);
    }

    // Siempre en el orden de la boleta (2026-11-26): los productos nuevos y los regalos ya no se van al final
    setItems((prev) => orderLikeInvoice(prev));
  };

  // Ventana del total: Volver (a elegir las fotos, sin perderlas) o cancelar todo (X, Esc o tocar afuera)
  const backFromTotalPrompt = () => { setShowTotalPrompt(false); setShowScanModal(true); };
  const cancelTotalPrompt = () => { setShowTotalPrompt(false); setSelectedFilesForScan([]); setManualTotalInput(''); };
  useEffect(() => {
    if (!showTotalPrompt) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cancelTotalPrompt(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showTotalPrompt]);

  const executeScanWithTotal = async (useManualTotal: boolean) => {
    if (!selectedFilesForScan || selectedFilesForScan.length === 0) return;
    setShowTotalPrompt(false);
    const hasExcel = selectedFilesForScan.some(isDocumentFile);
    // Solo fotos: se leen en segundo plano, todas las que sean, con el avance foto por foto (ScanJobPanel).
    // Cada comprobante queda en Compras → Por revisar y se abre en pestañas para confirmarlo.
    if (!hasExcel) {
      const files = selectedFilesForScan;
      setIsScanning(true);
      setScanProgress(0);
      setScanStep(`Subiendo ${files.length === 1 ? 'la foto' : `${files.length} fotos`}…`);
      try {
        await startScanJob(files, useManualTotal ? manualTotalInput.trim() : undefined);
        setSelectedFilesForScan([]);
        onBack();
      } catch (err: any) {
        toast.error(err.response?.data?.message || 'No se pudieron subir las fotos. Revisá la conexión y probá de nuevo.', { duration: 10000 });
      } finally {
        setIsScanning(false);
        setScanStep('');
      }
      return;
    }
    setIsScanning(true);
    setScanProgress(hasExcel ? 25 : 5);
    setScanStep(hasExcel ? 'Abriendo la boleta del proveedor...' : 'Subiendo imágenes a la IA...');

    // Start simulated progress bar interval (expected duration around 15-20s, slowing down as it goes)
    const progressInterval = setInterval(() => {
      setScanProgress(prev => {
        if (prev >= 95) {
          clearInterval(progressInterval);
          return 95;
        }
        // Slower increment as it approaches 95%
        const diff = Math.max(1, Math.round((100 - prev) / (hasExcel ? 6 : 15)));
        return prev + diff;
      });
    }, 400);

    const formData = new FormData();
    for (let i = 0; i < selectedFilesForScan.length; i++) {
      formData.append('files', selectedFilesForScan[i]);
    }

    if (useManualTotal && manualTotalInput.trim()) {
      formData.append('manualTotal', manualTotalInput.trim());
    }
    // Se revisa en esta pantalla: no queda guardada como compra pendiente
    formData.append('mode', 'inline');

    try {
      setScanStep(hasExcel ? 'Leyendo productos y totales, y cruzando con tu inventario...' : 'La IA está analizando detalladamente los productos y totales...');
      // Varias fotos se leen una por una y, si no cierran, se releen: puede pasar del minuto
      // (la caja espera a la IA hasta 150 s). Igual que en el celular.
      const { data } = await api.post('/purchases/scan-invoice', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 200000,
      } as any);

      clearInterval(progressInterval);
      setScanProgress(100);
      
      // Small pause to allow user to see 100%
      await new Promise(resolve => setTimeout(resolve, 600));

      setScanStep('Buscando coincidencias con tu inventario...');
      applyScanResult(data);
      // Las fotos de ESTE comprobante (si había varios, solo las suyas), para tenerlas al lado
      const photoFiles = selectedFilesForScan.filter((f) => !isDocumentFile(f));
      const mine: File[] = Array.isArray(data.images) ? data.images.map((i: number) => photoFiles[i]).filter(Boolean) : photoFiles;
      setScanPhotos(mine.map((f) => URL.createObjectURL(f)));
      if (data.others?.length) await saveOtherDocs(data);
      else setOtherDocs(null);
      if (data.failedImages?.length) {
        const which = data.failedImages.length === 1 ? `la foto ${data.failedImages[0] + 1}` : `las fotos ${data.failedImages.map((n: number) => n + 1).join(', ')}`;
        toast.error(`No pude leer ${which}: sacala de nuevo, de frente y con buena luz.`, { duration: 12000 });
      }
    } catch (err: any) {
      clearInterval(progressInterval);
      console.error(err);
      const timedOut = err?.code === 'ECONNABORTED' || /timeout/i.test(err?.message || '');
      toast.error(timedOut
        ? 'La lectura tardó demasiado. Probá de nuevo con menos fotos por vez (por ejemplo, una factura por vez).'
        : (err.response?.data?.message || err.message || 'Error al escanear la boleta'), { duration: 10000 });
    } finally {
      setIsScanning(false);
      setScanStep('');
      setScanProgress(0);
      setSelectedFilesForScan([]);
    }
  };

  /** Los otros comprobantes de las mismas fotos: cada uno queda como compra para revisar (sin tocar nada) */
  const saveOtherDocs = async (data: any) => {
    const label = (d: any) => `${d.matchedSupplier?.name || d.supplierName || 'Proveedor'}${d.invoiceNumber ? ` N° ${d.invoiceNumber}` : ''}${d.docType && d.docType !== 'factura' ? ` (${d.docType})` : ''}`;
    const saved: string[] = [], skipped: string[] = [], failed: string[] = [];
    for (const o of data.others) {
      if (o.duplicate) { skipped.push(label(o)); continue; }
      try {
        const { data: r } = await api.post('/purchases/pending-from-preview', { preview: o, via: 'fotos' });
        (r?.status === 'DUPLICATE' ? skipped : saved).push(label(o));
      } catch { failed.push(label(o)); }
    }
    setOtherDocs({ total: data.others.length + 1, current: label(data), saved, skipped, failed });
  };

  /** Un renglón de la boleta es un producto que ya tenés: entra a la compra con ese producto */
  const associateRow = async (unmatched: any, productId: string) => {
    const { data: product } = await api.get(`/products/${productId}`);
    // Nada se guarda en el producto hasta confirmar la compra: el EAN de la boleta (si no tenía
    // código de barras) y el código del proveedor (SKU) se guardan recién ahí
    // Vino como unidades pero el producto se compra por bulto y el precio es del bulto entero
    let quantity = unmatched.quantity;
    let cost = unmatched.cost;
    const upp = Number(product.unitsPerPack) || 1;
    if (upp > 1 && (unmatched.unitsPerPack || 1) === 1 && product.costPrice > 0 && cost > 0) {
      const asUnit = cost * (unmatched.finalPrice ? ivaMul() : 1.21);
      const asPack = asUnit / upp;
      if (Math.abs(Math.log(asPack / product.costPrice)) < Math.abs(Math.log(asUnit / product.costPrice)) && Math.abs(Math.log(asPack / product.costPrice)) < Math.log(1.6)) {
        quantity = quantity * upp;
        cost = parseFloat((cost / upp).toFixed(2));
        toast(`${product.name}: el precio de la boleta es por bulto de ${upp}; se pasó a ${quantity} unidades.`, { icon: '📦' });
      }
    }
    const sale = keepMarginPrice(product, cost);
    const base = cost * ivaMul();
    const newPurchaseItem: PurchaseItem = {
      productId: product.id,
      barcode: product.barcode || '',
      sku: product.sku || '',
      name: product.name,
      categoryName: product.category?.name || '-',
      brandName: product.brand?.name || '-',
      variant: '-',
      unit: product.unit || 'UNIT',
      quantity,
      cost,
      total: unmatched.total,
      buyFormat: 'UNIT',
      unitsPerPack: upp,
      presentationType: product.presentationType || 'UNIT',
      salePrice: sale,
      margin: base > 0 ? Math.round(((sale - base) / base) * 100) : 0,
      trackExpiry: Boolean(product.trackExpiry),
      base: { costPrice: product.costPrice || 0, salePrice: product.salePrice || 0, marginCost: product.marginCost ?? null },
      source: { code: unmatched.sku || undefined, name: unmatched.name },
      setBarcode: !product.barcode && unmatched.barcode ? unmatched.barcode : undefined,
    };
    // Sigue siendo el mismo renglón de la boleta: conserva lo leído (foto, explicación, lugar en el papel)
    if (unmatched && (unmatched.lineNo !== undefined || unmatched.photo || unmatched.explain)) withScanExtras(newPurchaseItem, unmatched);
    setItems(prev => orderLikeInvoice([...prev.filter(p => p.productId !== product.id), newPurchaseItem]));
    return product;
  };

  const handleAssociateUnmatched = async (productId: string, idx: number) => {
    try {
      await associateRow(unmatchedItems[idx], productId);
      const nextUnmatched = unmatchedItems.filter((_, i) => i !== idx);
      setUnmatchedItems(nextUnmatched);
      setQuickProductSearch('');
      setQuickProductResults([]);
      if (nextUnmatched.length > 0) {
        setActiveUnmatchedIndex(0);
        focusUnmatchedSearch();
      } else {
        setActiveUnmatchedIndex(null);
      }
      toast.success('Producto asociado: la próxima boleta de este proveedor lo reconoce sola');
    } catch {
      toast.error('Error al asociar el producto');
    }
  };

  /** Desde la ventana de productos nuevos: "¿Ya lo tenés?" → es este */
  const associatePending = async (idx: number, productId: string) => {
    try {
      const product = await associateRow(pendingNewProducts[idx], productId);
      const next = pendingNewProducts.filter((_, i) => i !== idx);
      setPendingNewProducts(next);
      if (!next.length) setShowNewProductsModal(false);
      toast.success(`Asociado a ${product.name}`);
    } catch {
      toast.error('Error al asociar el producto');
    }
  };

  const openQuickCreate = (idx: number | null) => {
    if (idx !== null && idx >= 0) {
      const unmatched = unmatchedItems[idx];
      setQuickCreateForm({
        name: unmatched.name.toUpperCase(),
        barcode: unmatched.barcode || '',
        costPrice: unmatched.cost || 0,
        salePrice: Number(unmatched.handPrice) || calculateSuggestedPrice(unmatched.cost || 0, defaultMargin)
      });
      setActiveUnmatchedIndex(idx);
    } else {
      setQuickCreateForm({
        name: productSearch.toUpperCase(),
        barcode: '',
        costPrice: 0,
        salePrice: 0
      });
      setActiveUnmatchedIndex(null);
    }
    setShowQuickCreate(true);
    setTimeout(() => {
      const barcodeInput = document.getElementById('quick-create-barcode') as HTMLInputElement | null;
      if (barcodeInput) {
        barcodeInput.focus();
        barcodeInput.select();
      }
    }, 150);
  };

  const handleSaveQuickCreate = async (e: React.FormEvent, idx: number | null) => {
    e.preventDefault();
    const unmatched = idx !== null && idx >= 0 ? unmatchedItems[idx] : null;
    try {
      const baseCost = quickCreateForm.costPrice;
      const finalCost = useIvaForQuickCreate ? baseCost * 1.21 : baseCost;

      // No se crea todavía: entra a la compra como producto nuevo y se crea al confirmarla
      const name = String(quickCreateForm.name || '').trim();
      if (!name) { toast.error('Poné el nombre del producto'); return; }
      const upp = unmatched ? unmatched.unitsPerPack || 1 : 1;
      const sale = Number(quickCreateForm.salePrice) || 0;
      const newPurchaseItem: PurchaseItem = {
        productId: `NEW_PRODUCT_Q_${Date.now()}`,
        barcode: quickCreateForm.barcode || (unmatched ? unmatched.barcode || '' : ''),
        sku: unmatched ? unmatched.sku || '' : '',
        name,
        categoryName: '-',
        brandName: '-',
        variant: '-',
        unit: 'UNIT',
        quantity: unmatched ? unmatched.quantity : 1,
        cost: unmatched ? unmatched.cost : baseCost,
        total: unmatched ? unmatched.total : baseCost,
        buyFormat: 'UNIT',
        unitsPerPack: upp,
        presentationType: 'UNIT',
        isNew: true,
        margin: finalCost > 0 ? Math.round(((sale - finalCost) / finalCost) * 100) : 0,
        salePrice: sale,
        source: unmatched ? { code: unmatched.sku || undefined, name: unmatched.name } : undefined,
        newProductData: {
          name,
          barcode: quickCreateForm.barcode || (unmatched ? unmatched.barcode || undefined : undefined),
          sku: unmatched ? unmatched.sku || undefined : undefined,
          salePrice: sale,
          categoryId: null,
          brandId: null,
          unitsPerPack: upp,
          presentationType: 'UNIT',
        },
      };

      setItems(prev => [...prev, newPurchaseItem]);
      toast.success(`${name} se crea al confirmar la compra`);

      if (unmatched && idx !== null) {
        const nextUnmatched = unmatchedItems.filter((_, i) => i !== idx);
        setUnmatchedItems(nextUnmatched);
        if (nextUnmatched.length > 0) {
          setActiveUnmatchedIndex(0);
          focusUnmatchedSearch();
        } else {
          setActiveUnmatchedIndex(null);
        }
      }

      setShowQuickCreate(false);
      setProductSearch('');
      setProductResults([]);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al crear producto');
    }
  };

  // Las cuentas de la factura: subtotal, descuento, IVA por alícuota, percepciones y total
  const fTotals = fiscalTotals(docKind, items.map((i) => ({ amount: Number(i.total) || 0, rate: docKind === 'A' ? rateOf(i) : 0 })), extras);

  const itemsNow = items;
  /** Productos que ya existían y cambiaron de costo en esta boleta (para el cartel "Cambios de costo") */
  const costChanges = (list: PurchaseItem[]): CostChange[] => {
    const step = readPurchaseAuto().round;
    const out: CostChange[] = [];
    for (const it of list) {
      const base: any = it.base;
      if (it.isNew || it.stockOnly || it.gift || !base || !it.productId) continue;
      const oldCost = Number(base.costPrice) || 0;
      const ref = marginBase(base);
      const cost = restockCost(netCostOf(it), Number(it.quantity) || 0, it.freeUnits) * ivaMul(it);
      if (!(oldCost > 0) || !(ref > 0) || !(cost > 0) || Math.abs(cost / oldCost - 1) < 0.005) continue;
      const oldPrice = Number(base.salePrice) || 0;
      const current = Number(it.salePrice) || oldPrice;
      // Lo que ya muestra la tabla: si subió, el precio ya subió con el costo; si bajó, quedó igual
      const moved = Math.abs(current - oldPrice) >= 0.01;
      const newPrice = moved ? current : roundPriceUp(oldPrice * (cost / ref), step);
      if (!moved && Math.abs(newPrice - oldPrice) < 0.01) continue;
      out.push({ id: rowId(it), name: it.name, oldCost, newCost: cost, oldPrice, newPrice, checked: moved || cost > ref + 0.01 });
    }
    return out;
  };
  const confirmCostReview = (changeIds: Set<string>) => {
    const rows = costReview || [];
    const updated = items.map((it) => {
      const r = rows.find((x) => x.id === rowId(it));
      if (!r) return it;
      return { ...it, salePrice: changeIds.has(r.id) ? r.newPrice : r.oldPrice, priceManual: true };
    });
    setItems(updated);
    setCostReview(null);
    handleSubmit(updated);
  };

  const handleSubmit = async (reviewed?: PurchaseItem[]) => {
    const items: PurchaseItem[] = reviewed || itemsNow;
    if (!selectedSupplier) return toast.error('Selecciona un proveedor');
    if (paymentStatus === 'PAID' && isCashMethod(paymentMethod) && !cashSource) return toast.error(CASH_SOURCE_MISSING);
    if (duplicateOf && !isFixedAmount && !(await askConfirm({
      title: 'Esta boleta ya se cargó',
      message: `Se cargó el ${new Date(duplicateOf.createdAt).toLocaleDateString('es-AR')}${duplicateOf.status === 'PENDING' ? ' y está en "Por revisar"' : ''}. Si la confirmás de nuevo, el stock de estos productos se suma dos veces.`,
      confirmLabel: 'Cargarla igual',
      cancelLabel: 'Volver',
      danger: true,
    }))) return;
    
    if (isFixedAmount) {
      const parsedTotal = parseFloat(fixedAmountTotal);
      if (isNaN(parsedTotal) || parsedTotal <= 0) {
        return toast.error('Ingresa un monto fijo válido mayor a 0');
      }
      setIsSubmitting(true);
      try {
        const url = initialPurchase ? `/purchases/${initialPurchase.id}/confirm` : '/purchases';
        const method = initialPurchase ? 'put' : 'post';
        await api[method](url, {
          supplierId: selectedSupplier.id,
          invoiceNumber,
          manualTotal: parsedTotal,
          items: [],
          // En blanco o en negro también vale para un monto fijo
          ...(docKind ? { fiscal: fiscalRecord(docKind, fiscalTotals(docKind === 'A' ? 'C' : docKind, [{ amount: parsedTotal, rate: 0 }], EMPTY_EXTRAS), EMPTY_EXTRAS) } : {}),
          paymentStatus,
          paymentMethod: paymentStatus === 'PAID' ? paymentMethod : null,
          cashSource: paidFrom(),
          notes
        }).then((r: any) => { warnCash(r); return r; });
        toast.success('Compra registrada con éxito');
        clearDraft();
        (onConfirmed || onBack)();
      } catch (err) {
        toast.error('Error al registrar compra');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (items.length === 0) return toast.error('Agrega al menos un producto');

    // Antes de guardar: los que cambiaron de costo, juntos, para tildar a cuáles se les cambia el precio
    if (!reviewed && isCostReviewOn()) {
      const rows = costChanges(items);
      if (rows.length) { setCostReview(rows); return; }
    }

    setIsSubmitting(true);
    try {
      const url = initialPurchase ? `/purchases/${initialPurchase.id}/confirm` : '/purchases';
      const method = initialPurchase ? 'put' : 'post';
      const saved = await api[method](url, {
        supplierId: selectedSupplier.id,
        invoiceNumber,
        ...(remitoMatch && asRemitoInvoice ? { fromRemitoId: remitoMatch.id } : {}),
        // Fecha de la boleta: una boleta más vieja que la última compra no pisa costos después
        invoiceDate: date || undefined,
        // Con comprobante: el total es el de la factura (IVA por alícuota, percepciones, redondeo)
        ...(docKind ? { manualTotal: fTotals.total, fiscal: fiscalRecord(docKind, fTotals, extras) } : {}),
        items: items.map(i => {
          const costVal = netCostOf(i);
          // El backend multiplica por 1,21: se manda el costo final (con el IVA del renglón y el descuento
          // general de la factura) dividido 1,21
          const backendCost = costVal * ivaMul(i) * (docKind ? fTotals.factor : 1) / 1.21;
          return { 
            productId: i.isNew ? undefined : i.productId, 
            // Si faltó mercadería: al stock entra lo que llegó y el resto queda para reclamar
            ...splitMissing(parseFloat(i.quantity as any) || 0, canMissing ? i.missing : 0, i.freeUnits),
            cost: backendCost, 
            // Boleta vieja: solo stock (el regalo va arriba, en splitMissing)
            stockOnly: i.isNew ? undefined : (i.stockOnly || undefined),
            buyFormat: i.buyFormat,
            expiresAt: (i.trackExpiry || (i.isNew && expiryEnabled)) && i.expiresAt ? i.expiresAt : undefined,
            salePrice: i.isNew || i.stockOnly ? undefined : (Number(i.salePrice) || undefined),
            source: i.source,
            setBarcode: i.isNew ? undefined : i.setBarcode,
            newProductData: i.isNew ? {
              name: i.name,
              barcode: i.barcode || null,
              sku: i.sku || null,
              salePrice: i.newProductData?.salePrice || calculateSuggestedPrice(netCostOf(i), defaultMargin, ivaMul(i)),
              listPrice: parseFloat(i.cost as any) || 0,
              discount1: parseFloat(i.discount1 as any) || 0,
              discount2: parseFloat(i.discount2 as any) || 0,
              discount3: parseFloat(i.discount3 as any) || 0,
              taxRate: docKind === 'A' ? rateOf(i) : docKind ? 0 : (useIvaGlobal ? 21 : 0),
              categoryId: i.newProductData?.categoryId || null,
              brandId: i.newProductData?.brandId || null,
              unitsPerPack: i.unitsPerPack || 1,
              presentationType: i.presentationType || 'UNIT'
            } : undefined
          };
        }),
        paymentStatus,
        paymentMethod: paymentStatus === 'PAID' ? paymentMethod : null,
        cashSource: paidFrom(),
        notes
      });
      warnCash(saved);
      if (docKind && selectedSupplier?.id) setStoreSetting('purchase_doc_kinds', JSON.stringify({ ...kindsBySupplier(), [selectedSupplier.id]: docKind }));
      const short = canMissing && items.some((i) => missingOf(i) > 0);
      toast.success(short ? `Compra registrada. Lo que faltó quedó en Compras → "Te deben mercadería"` : 'Compra registrada con éxito', short ? { duration: 8000 } : undefined);
      clearDraft();
      // Las últimas 5 boletas de este proveedor salieron sin tocar nada: ofrecer que se carguen solas (tanda 6.2)
      const offer = (saved as any)?.data?.offerAuto;
      if (offer?.supplierId) {
        const yes = window.confirm(`Las últimas ${offer.streak} boletas de ${offer.name} salieron perfectas: las confirmaste sin tocar nada.\n\n¿Cargar solas las próximas de este proveedor? (Suma stock, costos y precios manteniendo tu margen. Se apaga sola si una necesita corrección.)`);
        api.post('/purchases/supplier-auto', { supplierId: offer.supplierId, enabled: yes }).then(() => { if (yes) toast.success(`Listo: las boletas de ${offer.name} se cargan solas`); }).catch(() => {});
      }
      (onConfirmed || onBack)();
    } catch (err) {
      toast.error('Error al registrar compra');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Revisar solo lo dudoso (tanda 6.1)
  const scanReview = items.some((i) => Array.isArray(i.reasons));
  const lookRows = items.filter((i) => i.isNew || i.doubtful);
  const okCount = items.length - lookRows.length;
  const foldOk = scanReview && !showAllRows && okCount > 0 && lookRows.length > 0;
  const rowsTotalWithIva = docKind ? fTotals.total : items.reduce((sum, i) => sum + (Number(i.total) || 0) * ivaMul(i), 0);
  const pesosFmt = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`;

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }} 
      animate={{ opacity: 1, y: 0 }} 
      className="h-full flex flex-col gap-4 bajo:gap-3 bg-slate-50/30 p-2 bajo:p-1 overflow-hidden"
    >
      {/* Las fotos traían varios comprobantes */}
      {otherDocs && (
        <div className="shrink-0 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 flex items-start gap-3 text-cuerpo text-sky-900">
          <Layers className="w-5 h-5 shrink-0 mt-0.5 text-sky-600" />
          <div className="flex-1 min-w-0">
            <b>En las fotos había {otherDocs.total} comprobantes.</b> Acá estás revisando <b>{otherDocs.current}</b>.
            {otherDocs.saved.length > 0 && <> Los otros quedaron en <b>Compras → Por revisar</b>, sin cargar nada: {otherDocs.saved.join(' · ')}.</>}
            {otherDocs.skipped.length > 0 && <> Ya estaban cargados (no se duplican): {otherDocs.skipped.join(' · ')}.</>}
            {otherDocs.failed.length > 0 && <span className="text-rose-700 font-semibold"> No se pudieron guardar: {otherDocs.failed.join(' · ')}. Volvé a escanear esas fotos.</span>}
          </div>
          <button onClick={() => setOtherDocs(null)} className="w-7 h-7 rounded-lg hover:bg-sky-100 flex items-center justify-center cursor-pointer shrink-0" aria-label="Cerrar"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Las fotos de la boleta al lado, para comparar con lo leído */}
      {shownPhotos.length > 0 && !showPhotos && (
        <button onClick={() => setShowPhotos(true)} className="fixed right-4 bottom-24 z-[150] h-11 px-4 rounded-full bg-slate-900 text-white text-cuerpo font-bold shadow-lg inline-flex items-center gap-2 cursor-pointer hover:bg-slate-800">
          <ImageIcon className="w-4 h-4" /> Ver la foto de la boleta
        </button>
      )}
      <AnimatePresence>
        {showPhotos && shownPhotos.length > 0 && (
          <motion.aside initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }}
            className="fixed right-0 top-0 bottom-0 z-[160] w-full sm:w-[min(520px,45vw)] bg-white border-l border-slate-300 shadow-2xl flex flex-col">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200">
              <ImageIcon className="w-4 h-4 text-slate-600" />
              <span className="flex-1 text-cuerpo font-bold text-slate-800">Foto de la boleta {shownPhotos.length > 1 ? `(${shownPhotos.length})` : ''}</span>
              <button onClick={() => setShowPhotos(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer" aria-label="Cerrar"><X className="w-4 h-4" /></button>
            </div>
            <p className="px-4 pt-2 text-chico text-slate-500">Compará cada renglón con la foto antes de confirmar. Tocá la foto para verla más grande.</p>
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {shownPhotos.map((u, i) => (
                <a key={i} href={u} target="_blank" rel="noopener" className="block"><img src={u} alt={`Foto ${i + 1} de la boleta`} className="w-full rounded-lg border border-slate-200" /></a>
              ))}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Modal para selección de fotos / cámara */}
      <AnimatePresence>
        {showScanModal && (
          <Modal
            open
            onClose={() => {
                    setShowScanModal(false);
                    setSelectedFilesForScan([]);
                  }}
            title="Cargar boleta del proveedor"
            icon={FileText}
            size="chico"
            closeOnBackdrop={false}
            bodyClassName="flex flex-col min-h-0 space-y-4"
          >

              {/* Thumbnails of selected photos */}
              <div className="flex-1 overflow-y-auto min-h-[120px] max-h-[40vh] border-2 border-dashed border-slate-300 dark:border-slate-750 rounded-2xl p-4 mb-4 flex flex-wrap gap-3 items-center justify-center bg-slate-50/55 dark:bg-slate-950/30">
                {selectedFilesForScan.length === 0 ? (
                  <div className="text-center text-slate-400 p-6">
                    <p className="text-xs font-bold uppercase tracking-wider mb-1">No hay archivos seleccionados</p>
                    <p className="text-nota">Subí la factura o remito en PDF, o la planilla Excel / CSV que te manda el proveedor.</p>
                  </div>
                ) : (
                  selectedFilesForScan.map((file, idx) => (
                    <div key={idx} className={`relative w-20 h-20 rounded-xl overflow-hidden border bg-white shadow-sm shrink-0 ${photoWarnings.some((w) => w.index === idx) && !photoWarningsOk ? 'border-amber-500 ring-2 ring-amber-300' : 'border-slate-350'}`}>
                      <FilePreview file={file} />
                      <button 
                        onClick={() => setSelectedFilesForScan(prev => prev.filter((_, i) => i !== idx))}
                        className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-full hover:bg-rose-750 shadow-sm"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Options to add photos / files */}
              <div className="grid grid-cols-3 gap-2.5 mb-6">
                {/* Camera Button */}
                {/* Fotos con IA: todavía no habilitado */}
                <button 
                  type="button"
                  disabled={COMING_SOON.aiInvoiceScan}
                  onClick={() => cameraInputRef.current?.click()}
                  className="relative flex flex-col items-center justify-center gap-1.5 p-3 border border-slate-300 dark:border-slate-700 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:active:scale-100"
                >
                  {COMING_SOON.aiInvoiceScan && <ComingSoonBadge className="absolute -top-2 right-1 !text-[7px]" />}
                  <Scan className="w-5 h-5 text-rose-500" />
                  <span className="text-nota font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider text-center leading-tight">Cámara</span>
                </button>
                <input 
                  ref={cameraInputRef}
                  type="file" 
                  accept="image/*" 
                  capture="environment" 
                  className="hidden" 
                  onChange={(e) => {
                    const files = e.target.files;
                    // El archivo se toma ya: al vaciar el campo (abajo) la lista de archivos queda vacía
                    const file = files && files.length > 0 ? files[0] : null;
                    if (file) setSelectedFilesForScan(prev => [...prev, file]);
                    e.target.value = '';
                  }}
                />

                {/* Gallery Button */}
                <button 
                  type="button"
                  disabled={COMING_SOON.aiInvoiceScan}
                  onClick={() => galleryInputRef.current?.click()}
                  className="relative flex flex-col items-center justify-center gap-1.5 p-3 border border-slate-350 dark:border-slate-700 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:active:scale-100"
                >
                  {COMING_SOON.aiInvoiceScan && <ComingSoonBadge className="absolute -top-2 right-1 !text-[7px]" />}
                  <Plus className="w-5 h-5 text-rose-500" />
                  <span className="text-nota font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider text-center leading-tight">Fotos / Galería</span>
                </button>
                <input 
                  ref={galleryInputRef}
                  type="file" 
                  accept="image/*, .xlsx, .xls, .csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel, text/csv" 
                  multiple 
                  className="hidden" 
                  onChange={(e) => {
                    const files = e.target.files;
                    const picked = Array.from(files || []);
                    if (picked.length) setSelectedFilesForScan(prev => [...prev, ...picked]);
                    e.target.value = '';
                  }}
                />

                {/* Excel Button */}
                <button 
                  type="button"
                  onClick={() => excelInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-1.5 p-3 border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50/50 dark:bg-emerald-950/20 hover:bg-emerald-100/50 dark:hover:bg-emerald-900/30 rounded-2xl cursor-pointer transition-all active:scale-[0.98] relative"
                >
                  <span className="absolute -top-2 right-1 px-1.5 py-0.5 bg-emerald-600 text-white rounded-full text-[7px] font-black uppercase tracking-wider shadow-xs">
                    Gratis
                  </span>
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-nota font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider text-center leading-tight">PDF o Excel</span>
                </button>
                <input 
                  ref={excelInputRef}
                  type="file" 
                  accept=".pdf, application/pdf, .xlsx, .xls, .csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel, text/csv" 
                  className="hidden" 
                  onChange={(e) => {
                    const files = e.target.files;
                    // El archivo se toma ya: al vaciar el campo (abajo) la lista de archivos queda vacía
                    const file = files && files.length > 0 ? files[0] : null;
                    if (file) setSelectedFilesForScan(prev => [...prev, file]);
                    e.target.value = '';
                  }}
                />
              </div>

              {selectedFilesForScan.length > 0 && !selectedFilesForScan.some(isDocumentFile) && (
                <p className="mb-3 text-chico text-slate-500">¿Ticket largo? Sacá varias fotos de arriba hacia abajo y dejá 2 renglones repetidos entre una y la siguiente: Ventra junta los tramos sin repetir nada.</p>
              )}
              {photoWarnings.length > 0 && !photoWarningsOk && (
                <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-chico text-amber-900">
                  <p className="font-bold">{photoWarnings.map((w) => warningText(w, selectedFilesForScan.length)).join('. ')}.</p>
                  <p className="mt-0.5">{PHOTO_TIP}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button type="button" onClick={() => { const bad = new Set(photoWarnings.map((w) => w.index)); setSelectedFilesForScan((prev) => prev.filter((_, i) => !bad.has(i))); cameraInputRef.current?.click(); }}
                      className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-chico font-bold cursor-pointer">Sacar de nuevo</button>
                    <button type="button" onClick={() => setPhotoWarningsOk(true)} className="h-8 px-3 rounded-lg border border-amber-300 text-amber-900 hover:bg-amber-100 text-chico font-bold cursor-pointer">Usar igual</button>
                  </div>
                </div>
              )}

              {/* Footer actions */}
              <div className="flex gap-3">
                <button 
                  onClick={() => {
                    setShowScanModal(false);
                    setSelectedFilesForScan([]);
                  }}
                  className="flex-1 py-3 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl hover:bg-slate-50 transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button 
                  disabled={selectedFilesForScan.length === 0}
                  onClick={() => {
                    setShowScanModal(false);
                    setManualTotalInput('');
                    // El total escrito solo sirve con una sola foto: con varias se leen directo
                    if (selectedFilesForScan.length > 1 && !selectedFilesForScan.some(isDocumentFile)) { executeScanWithTotal(false); return; }
                    setShowTotalPrompt(true);
                  }}
                  className="flex-1 py-3 bg-rose-600 hover:bg-rose-750 text-white font-bold text-xs rounded-xl disabled:opacity-50 transition-all shadow-md cursor-pointer"
                >
                  Continuar
                </button>
              </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* Loading overlay for scanning */}
      <AnimatePresence>
        {isScanning && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[200] flex flex-col items-center justify-center p-6 text-white text-center"
          >
            <div className="bg-slate-800 p-8 rounded-3xl border border-slate-700/80 shadow-2xl flex flex-col items-center w-full max-w-md">
              <RefreshCw className="w-12 h-12 text-rose-400 animate-spin mb-4 keep-animated" />
              <h3 className="text-base font-bold text-slate-100 mb-2">
                {selectedFilesForScan.some(isDocumentFile) ? 'Leyendo la boleta' : 'Escaneando Boleta con IA'}
              </h3>
              <p className="text-xs font-semibold text-slate-350 mb-4">{scanStep}</p>
              
              {/* Progress Bar (subiendo fotos para leer en segundo plano: sin porcentaje) */}
              {scanProgress > 0 && <>
              <div className="w-full bg-slate-700 h-2 rounded-full overflow-hidden mb-2">
                <div 
                  className="bg-rose-500 h-full transition-all duration-300 ease-out"
                  style={{ width: `${scanProgress}%` }}
                />
              </div>
              <span className="text-nota font-bold text-slate-600 tracking-wider uppercase">{scanProgress}% Completado</span>
              </>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2 bajo:px-2 bajo:py-0">
         <div className="flex items-center gap-6">
            <div className="flex items-center gap-4">
               <button onClick={onBack} className="p-2 hover:bg-white rounded-xl transition-colors"><ArrowLeft className="w-5 h-5" /></button>
               <h2 className="text-lg font-bold text-slate-800 tracking-tight">Registrar Compra</h2>
               {/* Notebook chica: el lector se avisa acá y no en una franja propia */}
               {!isFixedAmount && <span className="hidden bajo:inline-flex items-center gap-1.5 text-chico font-semibold text-emerald-700"><Scan className="w-4 h-4" /> Escáner activo</span>}
            </div>
            
            {/* Monto Fijo Toggle Switch */}
            <div className="flex items-center gap-2.5 bg-slate-100/80 px-4 py-2 rounded-xl border border-slate-400/50">
               <span className="text-nota font-bold text-slate-700 uppercase tracking-wider select-none">Monto Fijo (Sin productos)</span>
               <label className="relative inline-flex items-center cursor-pointer select-none">
                  <input 
                    type="checkbox" 
                    checked={isFixedAmount} 
                    onChange={e => {
                      setIsFixedAmount(e.target.checked);
                      if (e.target.checked) {
                        setFixedAmountTotal('');
                      }
                    }} 
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-rose-600"></div>
               </label>
            </div>
         </div>
         
         {!isFixedAmount && (
           <button 
             onClick={() => setShowScanModal(true)}
             className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-rose-600 to-rose-700 hover:scale-[1.02] active:scale-[0.98] text-white rounded-xl text-nota font-extrabold uppercase tracking-widest cursor-pointer shadow-md shadow-rose-150 transition-all select-none border border-rose-500"
           >
              <FileText className="w-4 h-4" /> Cargar boleta
           </button>
         )}
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar px-2 space-y-4 bajo:space-y-3">
         {/* Top Info Bar (en pantallas bajas los campos se alinean arriba: la ayuda del comprobante no los corre) */}
         <div className="card p-6 grid grid-cols-12 gap-6 items-end bajo:px-5 bajo:py-4 bajo:gap-4 bajo:items-start">
            <div className="col-span-4 bajo:max-xl:col-span-3 relative">
               <span className="text-nota font-bold text-slate-600 uppercase tracking-widest bajo:normal-case bajo:tracking-normal bajo:text-chico bajo:font-semibold bajo:whitespace-nowrap mb-2 bajo:mb-1.5 block ml-1">Proveedor</span>
                <div className="relative flex items-center">
                   <Search className="absolute left-4 w-4 h-4 text-slate-300 pointer-events-none" />
                  <input 
                    type="text" 
                    value={selectedSupplier ? selectedSupplier.name : supplierSearch}
                    onChange={(e) => {
                      setSupplierSearch(e.target.value);
                      setShowSupplierResults(true);
                      if (selectedSupplier) setSelectedSupplier(null);
                    }}
                    onFocus={() => setShowSupplierResults(true)}
                    placeholder="Buscar proveedor..."
                    className="w-full bg-slate-50 border-2 border-slate-300 rounded-2xl pl-11 pr-4 py-3 bajo:py-2 text-sm font-bold text-slate-800 focus:bg-white focus:border-rose-500/50 outline-none transition-all"
                  />
                  {showSupplierResults && !selectedSupplier && (
                    <div className="absolute top-full left-0 w-full mt-2 bg-white rounded-2xl shadow-xl border border-slate-300 z-50 overflow-hidden max-h-48 overflow-y-auto">
                       {suppliers.filter(s => s.name.toLowerCase().includes(supplierSearch.toLowerCase())).length > 0 ? (
                         suppliers.filter(s => s.name.toLowerCase().includes(supplierSearch.toLowerCase())).map(s => (
                           <button key={s.id} onClick={() => { setSelectedSupplier(s); setShowSupplierResults(false); setSupplierSearch(s.name); }} className="w-full text-left px-5 py-3 hover:bg-slate-50 text-sm font-bold border-b border-slate-50 last:border-0">{s.name}</button>
                         ))
                       ) : (
                         <div className="px-5 py-3 text-xs text-slate-600 font-bold italic">No se encontraron proveedores...</div>
                       )}
                    </div>
                  )}
               </div>
            </div>
                 <div className="col-span-2">
                    <span className="text-nota font-bold text-slate-600 uppercase tracking-widest bajo:normal-case bajo:tracking-normal bajo:text-chico bajo:font-semibold bajo:whitespace-nowrap mb-2 bajo:mb-1.5 ml-1 flex items-center gap-1.5">
                      Comprobante
                      {docKind && (
                        <span className={`px-1.5 py-0.5 rounded-md text-nota font-extrabold ${docKindInfo(docKind)?.blanco ? 'bg-sky-100 text-sky-800' : 'bg-slate-800 text-white'}`}>
                          {docKindInfo(docKind)?.blanco ? 'En blanco' : 'En negro'}
                        </span>
                      )}
                    </span>
                    <select
                      value={docKind}
                      onChange={(e) => setDocKind(e.target.value as DocKind)}
                      title={docKindInfo(docKind)?.hint || 'Elegí el tipo de comprobante para cargar el IVA y las percepciones'}
                      className="w-full bg-slate-50 border-2 border-slate-300 rounded-2xl px-3 py-3 bajo:py-2 text-sm font-bold outline-none focus:bg-white focus:border-rose-500/50 cursor-pointer"
                    >
                      <option value="">Sin elegir</option>
                      {DOC_KINDS.map((d) => <option key={d.id} value={d.id}>{d.id === 'X' ? 'Presupuesto' : d.label}</option>)}
                    </select>
                    {!docKind ? (
                      <label className="mt-1.5 ml-1 inline-flex items-center gap-1.5 cursor-pointer select-none text-nota font-semibold text-slate-600">
                        <input type="checkbox" checked={useIvaGlobal} onChange={e => setUseIvaGlobal(e.target.checked)} className="rounded" />
                        Sumar IVA 21%
                      </label>
                    ) : (
                      <p className="mt-1.5 ml-1 text-nota font-semibold text-slate-500 leading-tight">{docKindInfo(docKind)?.hint}</p>
                    )}
                 </div>
             {!isFixedAmount && (
               <>
                 <div className="col-span-2 bajo:max-xl:col-span-3">
                    <span className="text-nota font-bold text-slate-600 uppercase tracking-widest bajo:normal-case bajo:tracking-normal bajo:text-chico bajo:font-semibold bajo:whitespace-nowrap mb-2 bajo:mb-1.5 ml-1 flex items-center justify-between gap-1">
                      <span>{hideMargin ? 'Redondeo' : <>Margen %<span className="bajo:max-xl:hidden"> · Redondeo</span></>}</span>
                      <button type="button" onClick={toggleMargin} className="normal-case tracking-normal text-nota font-semibold text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
                        title={hideMargin ? 'Volver a mostrar el margen de ganancia' : 'Ocultar el margen de ganancia (los precios de venta se siguen calculando igual)'}>
                        {hideMargin ? 'Mostrar margen' : 'Ocultar'}
                      </button>
                    </span>
                    <div className="flex gap-1.5">
                      {!hideMargin && (
                      <input
                        type="number"
                        value={defaultMargin}
                        onChange={e => setDefaultMargin(parseInt(e.target.value) || 0)}
                        className="w-full min-w-0 bg-slate-50 border-2 border-slate-300 rounded-2xl px-2 py-3 bajo:py-2 text-sm font-bold outline-none focus:bg-white focus:border-rose-500/50 transition-all text-center"
                      />
                      )}
                      <select
                        value={priceRound}
                        onChange={e => changePriceRound(Number(e.target.value))}
                        title="A cuánto se redondean para arriba los precios de venta de la boleta"
                        className={`${hideMargin ? 'w-full' : 'shrink-0'} bg-slate-50 border-2 border-slate-300 rounded-2xl px-2 py-3 bajo:py-2 text-sm font-bold outline-none focus:bg-white focus:border-rose-500/50 cursor-pointer`}
                      >
                        {PRICE_ROUND_STEPS.map((n) => <option key={n} value={n}>{n ? `$${n.toLocaleString('es-AR')}` : 'Sin'}</option>)}
                      </select>
                    </div>
                 </div>
               </>
             )}
             <div className={isFixedAmount ? "col-span-3" : "col-span-2"}>
                <span className="text-nota font-bold text-slate-600 uppercase tracking-widest bajo:normal-case bajo:tracking-normal bajo:text-chico bajo:font-semibold bajo:whitespace-nowrap mb-2 bajo:mb-1.5 block ml-1">Fecha</span>
                <input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full bg-slate-50 border-2 border-slate-300 rounded-2xl px-5 bajo:px-3 py-3 bajo:py-2 text-sm font-bold outline-none" />
             </div>
             <div className={isFixedAmount ? "col-span-3" : "col-span-2"}>
                <span className="text-nota font-bold text-slate-600 uppercase tracking-widest bajo:normal-case bajo:tracking-normal bajo:text-chico bajo:font-semibold bajo:whitespace-nowrap mb-2 bajo:mb-1.5 block ml-1">N° Comprobante<span className="bajo:max-xl:hidden"> (opc.)</span></span>
                <div className="relative">
                   <FileText className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-300" />
                   <input type="text" value={invoiceNumber} onChange={e => setInvoiceNumber(e.target.value)} placeholder="FA 0001-00001234" className="w-full bg-slate-50 border-2 border-slate-300 rounded-2xl pl-11 pr-4 py-3 bajo:py-2 text-sm font-bold outline-none" />
                </div>
             </div>
          </div>

          {!isFixedAmount ? (
            <>
              {/* Scanner Active Bar */}
              <div className="bg-emerald-50 border border-emerald-100 px-6 py-3 bajo:hidden rounded-2xl flex items-center gap-3">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <Scan className="w-4 h-4 text-emerald-500" />
            <p className="text-nota font-bold text-emerald-700 uppercase tracking-widest">Escáner activo — Escaneá productos para agregarlos</p>
         </div>

         {/* Unmatched Items Card */}
         {unmatchedItems.length > 0 && activeUnmatchedIndex !== null && unmatchedItems[activeUnmatchedIndex] && (
           <div className="bg-amber-50/50 border border-amber-250 rounded-2xl p-6 shadow-sm space-y-4">
             <div className="flex items-center justify-between">
               <div className="flex items-center gap-2">
                 <AlertTriangle className="w-5 h-5 text-amber-500" />
                 <div>
                   <h3 className="text-xs font-bold text-amber-800 uppercase tracking-wider">Productos no reconocidos por el sistema ({unmatchedItems.length} restantes)</h3>
                   <p className="text-nota font-bold text-amber-600/85 uppercase tracking-wide mt-0.5">Asocia el producto a uno existente en tu inventario o regístralo como nuevo</p>
                 </div>
               </div>
               <button 
                 onClick={() => {
                   setUnmatchedItems([]);
                   setActiveUnmatchedIndex(null);
                 }}
                 className="text-nota font-extrabold text-amber-700 hover:text-amber-900 uppercase tracking-widest cursor-pointer"
               >
                 Ignorar todos
               </button>
             </div>

             <div className="bg-white rounded-xl border border-amber-100 p-4 flex flex-col md:flex-row gap-6 items-stretch md:items-center justify-between">
               <div className="space-y-1.5">
                 <div className="flex items-center gap-2">
                   <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded text-nota font-bold uppercase">Escaneado</span>
                   {unmatchedItems[activeUnmatchedIndex].sku && (
                     <span className="text-nota font-bold text-slate-450">SKU: {unmatchedItems[activeUnmatchedIndex].sku}</span>
                   )}
                   {unmatchedItems[activeUnmatchedIndex].barcode && (
                     <span className="text-nota font-bold text-slate-450">Código de barras: {unmatchedItems[activeUnmatchedIndex].barcode}</span>
                   )}
                 </div>
                 <h4 className="text-sm font-extrabold text-slate-800 uppercase">{unmatchedItems[activeUnmatchedIndex].name}</h4>
                 <CandidateChips candidates={unmatchedItems[activeUnmatchedIndex].candidates} onPick={(id) => handleAssociateUnmatched(id, activeUnmatchedIndex)} />
                 <div className="flex items-center gap-4 text-xs font-bold text-slate-700">
                   <span>Cantidad: {unmatchedItems[activeUnmatchedIndex].quantity} u.</span>
                   <span>Costo unitario: $ {unmatchedItems[activeUnmatchedIndex].cost}</span>
                   <span className="text-amber-600 font-extrabold">Total: $ {unmatchedItems[activeUnmatchedIndex].total}</span>
                 </div>
               </div>

               <div className="flex flex-col sm:flex-row gap-3 items-stretch md:items-center shrink-0">
                 {/* Option 1: Quick Search & Associate */}
                 <div className="relative w-full sm:w-64">
                   <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-600" />
                   <input 
                     type="text"
                     ref={unmatchedSearchInputRef}
                     value={quickProductSearch}
                     onChange={e => searchUnmatchedProducts(e.target.value)}
                     onKeyDown={handleQuickSearchKeyDown}
                     placeholder="Buscar en el sistema para asociar..."
                     className="w-full bg-slate-50 border border-slate-400 rounded-xl pl-10 pr-4 py-2.5 text-xs font-bold outline-none focus:bg-white focus:border-amber-500 transition-all"
                   />
                   {quickProductResults.length > 0 && (
                     <div className="absolute top-full left-0 w-full mt-1.5 bg-white rounded-xl shadow-xl border border-slate-300 z-[100] overflow-hidden max-h-48 overflow-y-auto">
                       {quickProductResults.map(p => (
                         <button 
                           key={p.id}
                           type="button"
                           onClick={() => handleAssociateUnmatched(p.id, activeUnmatchedIndex)}
                           className="w-full text-left px-4 py-3 hover:bg-slate-50 text-nota font-bold flex items-center justify-between"
                         >
                           <div>
                             <p className="text-slate-800 uppercase leading-none font-extrabold">{p.name}</p>
                             <p className="text-nota text-slate-600 font-bold mt-0.5">{p.barcode || (p.sku ? `Cód. ${p.sku}` : 'Sin código')}</p>
                           </div>
                           <LinkIcon className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                         </button>
                       ))}
                     </div>
                   )}
                 </div>

                 {/* Option 2: Quick Create */}
                 <button 
                   type="button"
                   onClick={() => openQuickCreate(activeUnmatchedIndex)}
                   className="bg-amber-500 hover:bg-amber-600 text-white px-5 py-2.5 rounded-xl text-nota font-extrabold uppercase tracking-widest flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer border-0"
                 >
                   <Plus className="w-4 h-4" /> Crear Nuevo
                 </button>

                 {/* Option 3: Ignore */}
                 <button 
                   type="button"
                   onClick={() => {
                     const next = unmatchedItems.filter((_, idx) => idx !== activeUnmatchedIndex);
                     setUnmatchedItems(next);
                     if (next.length > 0) {
                       setActiveUnmatchedIndex(0);
                       focusUnmatchedSearch();
                     } else {
                       setActiveUnmatchedIndex(null);
                     }
                   }}
                   className="px-4 py-2.5 rounded-xl text-nota font-extrabold text-slate-600 hover:text-slate-650 uppercase tracking-widest hover:bg-slate-100 transition-all cursor-pointer border-0"
                 >
                   Ignorar
                 </button>
               </div>
             </div>
           </div>
         )}

         {/* Quick Create Modal */}
         <AnimatePresence>
           {showQuickCreate && (
             <Modal
               open
               onClose={() => setShowQuickCreate(false)}
               title={activeUnmatchedIndex !== null ? 'Cargar producto de la boleta' : 'Producto nuevo'}
               size="chico"
               closeOnBackdrop={false}
               bodyClassName="!p-0 flex flex-col min-h-0"
             >
                 <form onSubmit={e => handleSaveQuickCreate(e, activeUnmatchedIndex)} className="p-6 space-y-4">
                   <div>
                     <label className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1.5">Nombre del Producto</label>
                     <input 
                       type="text" 
                       required 
                       value={quickCreateForm.name} 
                       onChange={e => setQuickCreateForm({...quickCreateForm, name: e.target.value})} 
                       className="w-full bg-slate-50 border border-slate-400 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:bg-white focus:border-amber-500 uppercase transition-all" 
                     />
                   </div>
                   <div className="grid grid-cols-2 gap-3">
                     <div>
                       <label className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1.5">Código de Barras</label>
                       <input 
                         type="text" 
                         id="quick-create-barcode"
                         onFocus={e => e.target.select()}
                         value={quickCreateForm.barcode} 
                         onChange={e => setQuickCreateForm({...quickCreateForm, barcode: e.target.value})} 
                         onKeyDown={e => {
                           if (e.key === 'Enter') {
                             e.preventDefault();
                             const costInput = document.getElementById('quick-create-cost') as HTMLInputElement | null;
                             if (costInput) {
                               costInput.focus();
                               costInput.select();
                             }
                           }
                         }}
                         className="w-full bg-slate-50 border border-slate-400 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:bg-white focus:border-amber-500 transition-all" 
                       />
                     </div>
                     <div>
                       <label className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1.5 font-bold">Costo Unitario ($)</label>
                       <input 
                         type="number" 
                         required 
                         step="any"
                         id="quick-create-cost"
                         onFocus={e => e.target.select()}
                         value={quickCreateForm.costPrice} 
                         onChange={e => setQuickCreateForm({...quickCreateForm, costPrice: parseFloat(e.target.value) || 0})} 
                         onKeyDown={e => {
                           if (e.key === 'Enter') {
                             e.preventDefault();
                             const saleInput = document.getElementById('quick-create-sale-price') as HTMLInputElement | null;
                             if (saleInput) {
                               saleInput.focus();
                               saleInput.select();
                             }
                           }
                         }}
                         className="w-full bg-slate-50 border border-slate-400 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:bg-white focus:border-amber-500 transition-all" 
                       />
                     </div>
                   </div>
                   {/* IVA Toggle */}
                   <div className="flex items-center gap-2 px-1">
                     <input 
                       type="checkbox" 
                       id="quick-create-iva-toggle"
                       checked={useIvaForQuickCreate}
                       onChange={e => setUseIvaForQuickCreate(e.target.checked)}
                       className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 w-4 h-4 cursor-pointer"
                     />
                     <label htmlFor="quick-create-iva-toggle" className="text-nota font-extrabold text-slate-700 cursor-pointer select-none">
                       Sumar IVA (21%) al costo del producto
                     </label>
                   </div>
                   <div>
                     <label className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1.5 text-emerald-600 font-extrabold">Precio de Venta Sugerido ($)</label>
                     <input 
                       type="number" 
                       required 
                       step="any"
                       id="quick-create-sale-price"
                       onFocus={e => e.target.select()}
                       value={quickCreateForm.salePrice} 
                       onChange={e => setQuickCreateForm({...quickCreateForm, salePrice: parseFloat(e.target.value) || 0})} 
                       className="w-full bg-emerald-50/30 border border-emerald-200 rounded-xl px-4 py-2.5 text-sm font-extrabold outline-none focus:bg-white focus:border-emerald-500 transition-all text-emerald-700" 
                     />
                   </div>
                   <div className="flex justify-end gap-3 pt-3">
                     <button type="button" onClick={() => setShowQuickCreate(false)} className="px-5 py-2.5 text-nota font-bold text-slate-600 uppercase tracking-wider">Cancelar</button>
                     <button id="quick-create-submit-btn" type="submit" className="px-6 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-nota font-extrabold uppercase tracking-wider shadow-md transition-all border-0 focus:ring-2 focus:ring-emerald-300 outline-none">Crear e Insertar</button>
                   </div>
                 </form>
             </Modal>
           )}
         </AnimatePresence>

          {/* Unrecognized Products Warning Modal */}
          <AnimatePresence>
            {showNewProductsModal && pendingNewProducts.length > 0 && (
              <Modal
                open
                onClose={() => setShowNewProductsModal(false)}
                title="Productos nuevos en la boleta"
                icon={AlertTriangle}
                size="enorme"
                closeOnBackdrop={false}
                bodyClassName="!p-0 flex flex-col min-h-0"
              >
                  <div className="p-6 overflow-y-auto space-y-4 flex-1">
                    <p className="text-xs text-slate-700 font-medium leading-relaxed">
                      Hay <strong className="text-slate-800">{pendingNewProducts.length} {pendingNewProducts.length === 1 ? 'renglón' : 'renglones'}</strong> de la boleta que no se encontraron en tu catálogo. Si ya tenés el producto con otro nombre, tocalo abajo del nombre (o "Asociar/Crear uno por uno" para buscarlo): Ventra lo recuerda para las próximas boletas de este proveedor. Los que no tengas, agregalos como nuevos.
                    </p>
                    
                    <div className="border border-slate-300 rounded-xl overflow-hidden bg-slate-50/30 overflow-x-auto custom-scrollbar">
                      <table className="w-full text-left border-collapse min-w-[1100px]">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-300">
                            <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-widest min-w-[280px]">Descripción / Nombre</th>
                            <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-widest min-w-[140px]">SKU</th>
                            <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-widest w-44">Código de Barras (EAN)</th>
                            <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-widest w-32">Presentación</th>
                            <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-widest text-center w-24">Cantidad</th>
                            <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-widest text-center w-28">Costo ($)</th>
                            <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-widest text-right w-24">Total</th>
                            <th className="px-4 py-3 text-center w-12"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {pendingNewProducts.map((item, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/30 transition-colors">
                              <td className="px-4 py-2">
                                <input 
                                  type="text" 
                                  id={`modal-name-${idx}`}
                                  value={item.name} 
                                  autoFocus={idx === 0}
                                  onFocus={e => e.target.select()}
                                  onChange={e => handleEditPendingNewProduct(idx, 'name', e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const next = document.getElementById(`modal-sku-${idx}`) as HTMLInputElement | null;
                                      if (next) {
                                        next.focus();
                                        next.select();
                                      }
                                    }
                                  }}
                                  className="w-full bg-slate-50 border border-slate-400 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none focus:bg-white focus:border-amber-500 uppercase transition-all"
                                />
                                <CandidateChips candidates={item.candidates} onPick={(id) => associatePending(idx, id)} />
                              </td>
                              <td className="px-4 py-2">
                                <input 
                                  type="text" 
                                  id={`modal-sku-${idx}`}
                                  value={item.sku || ''} 
                                  placeholder="Sin SKU"
                                  onFocus={e => e.target.select()}
                                  onChange={e => handleEditPendingNewProduct(idx, 'sku', e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const next = document.getElementById(`modal-barcode-${idx}`) as HTMLInputElement | null;
                                      if (next) {
                                        next.focus();
                                        next.select();
                                      }
                                    }
                                  }}
                                  className="w-full bg-slate-50 border border-slate-400 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none focus:bg-white focus:border-amber-500 uppercase transition-all"
                                />
                              </td>
                              <td className="px-4 py-2">
                                <input 
                                  type="text" 
                                  id={`modal-barcode-${idx}`}
                                  value={item.barcode || ''} 
                                  placeholder="Escanear o escribir..."
                                  onFocus={e => e.target.select()}
                                  onChange={e => handleEditPendingNewProduct(idx, 'barcode', e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const next = document.getElementById(`modal-pres-${idx}`) as HTMLSelectElement | null;
                                      if (next) {
                                        next.focus();
                                      }
                                    }
                                  }}
                                  className="w-full bg-slate-50 border border-slate-400 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none focus:bg-white focus:border-amber-500 transition-all"
                                />
                              </td>
                              <td className="px-4 py-2">
                                  <select
                                    value={item.presentationType || 'UNIT'}
                                    onChange={e => handleEditPendingNewProduct(idx, 'presentationType', e.target.value)}
                                    id={`modal-pres-${idx}`}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const qtyInput = document.getElementById(`modal-qty-${idx}`) as HTMLInputElement | null;
                                        if (qtyInput) {
                                          qtyInput.focus();
                                          qtyInput.select();
                                        }
                                      }
                                    }}
                                    className="bg-slate-50 border border-slate-400 rounded-lg px-2.5 py-1.5 text-xs font-bold uppercase text-slate-605 outline-none cursor-pointer focus:bg-white focus:border-amber-500"
                                  >
                                    <option value="UNIT">Unidad</option>
                                    <option value="PACK">Paquete</option>
                                  </select>
                              </td>
                              <td className="px-4 py-2">
                                <input 
                                  type="number" 
                                  step="any"
                                  id={`modal-qty-${idx}`}
                                  value={item.quantity} 
                                  onFocus={e => e.target.select()}
                                  onChange={e => handleEditPendingNewProduct(idx, 'quantity', parseFloat(e.target.value) || 0)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const next = document.getElementById(`modal-cost-${idx}`) as HTMLInputElement | null;
                                      if (next) {
                                        next.focus();
                                        next.select();
                                      }
                                    }
                                  }}
                                  className="w-full bg-slate-50 border border-slate-400 rounded-lg px-2.5 py-1.5 text-xs font-bold text-center outline-none focus:bg-white focus:border-amber-500 transition-all"
                                />
                              </td>
                              <td className="px-4 py-2">
                                <input 
                                  type="number" 
                                  step="any"
                                  id={`modal-cost-${idx}`}
                                  value={item.cost} 
                                  onFocus={e => e.target.select()}
                                  onChange={e => handleEditPendingNewProduct(idx, 'cost', parseFloat(e.target.value) || 0)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const nextInput = document.getElementById(`modal-name-${idx + 1}`) as HTMLInputElement | null;
                                      if (nextInput) {
                                        nextInput.focus();
                                        nextInput.select();
                                      } else {
                                        document.getElementById('bulk-submit-btn')?.focus();
                                      }
                                    }
                                  }}
                                  className="w-full bg-slate-50 border border-slate-400 rounded-lg px-2.5 py-1.5 text-xs font-bold text-center outline-none focus:bg-white focus:border-amber-500 transition-all"
                                />
                              </td>
                              <td className="px-4 py-2 text-right text-xs font-extrabold text-slate-700">
                                ${((item.quantity || 0) * (item.cost || 0)).toFixed(2)}
                              </td>
                              <td className="px-4 py-2 text-center">
                                <button 
                                  type="button" 
                                  onClick={() => handleDeletePendingNewProduct(idx)}
                                  className="text-red-500 hover:text-red-700 hover:bg-red-50 p-1.5 rounded-lg transition-colors cursor-pointer border-0"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <p className="text-nota font-bold text-slate-600 uppercase leading-normal">
                      ¿Deseas agregarlos todos a la boleta para que se registren automáticamente en tu catálogo cuando confirmes la compra?
                    </p>
                    <div className="px-6 py-4 border-t border-slate-50 bg-slate-50/50 flex items-center justify-between shrink-0">
                     <div className="flex flex-col gap-1 text-slate-700 font-extrabold text-xs">
                       <div className="flex items-center gap-2">
                         <span>Subtotal Neto:</span>
                         <span className="text-slate-800 whitespace-nowrap">$ {pendingNewProducts.reduce((sum, item) => sum + ((parseFloat(item.quantity) || 0) * (parseFloat(item.cost) || 0)), 0).toFixed(2)}</span>
                       </div>
                       <div className="flex items-center gap-2">
                         <span>I.V.A. (21%):</span>
                         <span className="text-slate-800 whitespace-nowrap">$ {(pendingNewProducts.reduce((sum, item) => sum + ((parseFloat(item.quantity) || 0) * (parseFloat(item.cost) || 0)), 0) * 0.21).toFixed(2)}</span>
                       </div>
                       <div className="flex items-center gap-3 mt-1 pt-1 border-t border-slate-250">
                         <span className="text-nota uppercase tracking-wider text-slate-700">Total con IVA:</span>
                         <span className="text-rose-600 text-sm whitespace-nowrap">$ {(pendingNewProducts.reduce((sum, item) => sum + ((parseFloat(item.quantity) || 0) * (parseFloat(item.cost) || 0)), 0) * 1.21).toFixed(2)}</span>
                       </div>
                     </div>
                     <div className="flex gap-3">
                       <button 
                          type="button" 
                          onClick={() => {
                            setUnmatchedItems(pendingNewProducts);
                            setActiveUnmatchedIndex(0);
                            setShowNewProductsModal(false);
                            focusUnmatchedSearch();
                          }} 
                          className="px-5 py-2.5 text-nota font-extrabold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-xl uppercase tracking-wider cursor-pointer border-0 transition-colors"
                        >
                          Asociar/Crear uno por uno
                        </button>
                        <button 
                          type="button" 
                          onClick={() => {
                            const bulkNewItems: PurchaseItem[] = pendingNewProducts.map((item, idx) => newItemFromScan(item, idx));
                           setItems(prev => [...prev, ...bulkNewItems]);
                           setShowNewProductsModal(false);
                           setPendingNewProducts([]);
                           toast.success(`Se agregaron ${bulkNewItems.length} productos nuevos a la boleta. Escanea sus códigos de barra faltantes en la tabla.`);
                         }} 
                         id="bulk-submit-btn"
                         className="px-6 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-nota font-extrabold uppercase tracking-wider shadow-md transition-all border-0 cursor-pointer"
                       >
                         Sí, agregar todos como nuevos
                       </button>
                     </div>
                   </div>
                  </div>
              </Modal>
            )}
           </AnimatePresence>

          {/* Modal para solicitar total de la boleta de forma manual */}
          <AnimatePresence>
            {showTotalPrompt && (
              <Modal
                open
                onClose={cancelTotalPrompt}
                title="Total de la boleta"
                icon={FileText}
                size="chico"
                closeOnBackdrop={false}
                bodyClassName="flex flex-col min-h-0 space-y-4"
              >
                  <div className="space-y-2">
                    <p className="text-xs text-slate-700 font-semibold leading-relaxed">
                      {selectedFilesForScan.some(isDocumentFile)
                        ? <>Si querés, ingresá el <strong>total a pagar</strong> de la boleta: lo usamos para controlar que la lectura cierre. Si el PDF o la planilla lo trae, lo tomamos de ahí y podés seguir sin escribirlo.</>
                        : <>Si querés, escribí el <strong>total a pagar</strong> que figura en la boleta: lo usamos para controlar que la lectura cierre. Si en la foto se ve bien, lo leemos de ahí y podés seguir sin escribirlo.</>}
                    </p>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-600">$</span>
                      <MoneyField
                        bare
                        placeholder="Ej: 304.947,88"
                        value={manualTotalInput}
                        onChange={(n) => setManualTotalInput(n === '' ? '' : String(n))}
                        className="w-full bg-slate-50 border border-slate-400 rounded-xl pl-8 pr-4 py-3 text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-rose-500 focus:ring-1 focus:ring-rose-500 transition-all shadow-inner" 
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            executeScanWithTotal(true);
                          }
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 justify-end pt-2">
                    <button type="button" onClick={backFromTotalPrompt} className="mr-auto px-3 py-2.5 text-slate-600 hover:bg-slate-100 rounded-xl text-nota font-bold uppercase tracking-wider transition-all cursor-pointer inline-flex items-center gap-1">
                      <ChevronLeft className="w-3.5 h-3.5" /> Volver
                    </button>
                    <button 
                      type="button" 
                      onClick={() => executeScanWithTotal(false)} 
                      className="px-4 py-2.5 border border-slate-400 hover:bg-slate-50 text-slate-700 rounded-xl text-nota font-bold uppercase tracking-wider transition-all cursor-pointer"
                    >
                      Seguir sin el total
                    </button>
                    <button 
                      type="button" 
                      onClick={() => executeScanWithTotal(true)} 
                      className="px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-nota font-extrabold uppercase tracking-wider shadow-md transition-all cursor-pointer"
                    >
                      Leer la boleta
                    </button>
                  </div>
              </Modal>
            )}
          </AnimatePresence>

          {remitoMatch && (
            <label className="mb-3 flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 cursor-pointer">
              <input type="checkbox" checked={asRemitoInvoice} onChange={(e) => setAsRemitoInvoice(e.target.checked)} className="w-5 h-5 mt-0.5 accent-sky-600 shrink-0" />
              <span className="text-cuerpo text-slate-700">
                <b className="block text-slate-900">Es la factura del remito{remitoMatch.invoiceNumber ? ` N° ${remitoMatch.invoiceNumber}` : ''} del {new Date(remitoMatch.createdAt).toLocaleDateString('es-AR')}</b>
                Trae los mismos productos y cantidades. Al confirmar se completan los costos y la deuda, y <b>el stock no se vuelve a sumar</b> (ya lo sumó el remito). Destildalo si es otra compra.
              </span>
            </label>
          )}
          {firstSupplier && items.length > 0 && (
            <FirstInvoicePanel<PurchaseItem> items={items} onAssociate={associateNewRow} onOpenDuplicates={() => setShowDuplicates(true)}
              onSetBarcode={(row, bc) => setItems((prev) => prev.map((it) => rowId(it) === rowId(row) ? { ...it, barcode: bc, newProductData: it.newProductData ? { ...it.newProductData, barcode: bc } : it.newProductData } : it))} />
          )}
          {showDuplicates && <DuplicatesModal onClose={() => setShowDuplicates(false)} />}
          {scanNotes.length > 0 && items.length > 0 && (
            <div className="mb-3"><ScanNotesPanel notes={scanNotes.map((n) => (n.action?.type === 'handTotal' ? { ...n, action: undefined } : n))} done={notesDone} onAction={runScanNote} /></div>
          )}
          {scanReview && (
            <div className="mb-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-medio font-bold text-slate-800">
                <span className="text-emerald-700">{okCount} {okCount === 1 ? 'renglón bien' : 'renglones bien'}</span>, <span className={lookRows.length ? 'text-amber-700' : 'text-slate-500'}>{lookRows.length} para mirar</span>
              </span>
              {scanCheck && (
                <span className={`text-chico font-semibold ${scanCheck.ok ? 'text-emerald-700' : scanCheck.ok === false ? 'text-red-700' : 'text-slate-500'}`}>
                  {scanCheck.ok ? `✓ Suma ${pesosFmt(rowsTotalWithIva)} = total impreso${scanCheck.printed ? ` ${pesosFmt(scanCheck.printed)}` : ''}` : scanCheck.message}
                </span>
              )}
              <div className="ml-auto inline-flex rounded-lg border border-slate-300 overflow-hidden text-chico font-semibold">
                {(['boleta', 'tabla'] as const).map((v) => (
                  <button key={v} type="button" onClick={() => setReviewView(v)} className={`h-8 px-3 cursor-pointer ${reviewView === v ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-50'}`}>{v === 'boleta' ? 'Boleta' : 'Tabla'}</button>
                ))}
              </div>
              {reviewView === 'tabla' && okCount > 0 && lookRows.length > 0 && (
                <button type="button" onClick={() => setShowAllRows((v) => !v)} className="h-8 px-3 rounded-lg border border-slate-300 text-chico font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                  {showAllRows ? 'Ocultar los que están bien' : `Ver los ${okCount} que están bien`}
                </button>
              )}
            </div>
          )}
          {scanReview && reviewView === 'boleta' && (
            <div className="mb-3">
              <InvoiceBoletaView items={items} photos={shownPhotos} photoImages={photoMeta.images} turns={photoMeta.turns}
                ivaMul={(r) => ivaMul(r as any)} check={scanCheck} totalWithIva={rowsTotalWithIva}
                onUpdate={(id, field, value) => updateItem(id, field as keyof PurchaseItem, value)} onRemove={removeItem}
                onAssociate={(row, id) => associateNewRow(row as PurchaseItem, id)} onHand={(row) => updateHandRow(row as PurchaseItem)}
                onClaimHand={canMissing ? (row) => claimHandRow(row as PurchaseItem) : undefined} canMissing={canMissing}
                onStockOnly={(row, on) => toggleStockOnly(row as PurchaseItem, on)} onOpenPhotos={() => setShowPhotos(true)} />
            </div>
          )}
          {/* Products Table */}
          <div className={`bg-white rounded-2xl border border-slate-300 shadow-sm overflow-hidden flex flex-col min-h-[400px] bajo:min-h-[300px] ${scanReview && reviewView === 'boleta' ? 'hidden' : ''}`}>
             <PurchaseItemsTable<PurchaseItem>
               items={foldOk ? lookRows : items}
               ivaMulOf={ivaMul}
               docKind={docKind}
               showMargin={!hideMargin}
               expiryEnabled={expiryEnabled}
               netCostOf={netCostOf}
               update={(id, field, value) => updateItem(id, field as keyof PurchaseItem, value)}
               setNewProductField={(id, field, value) => setItems(prev => prev.map(it => rowId(it) === id ? { ...it, newProductData: { ...it.newProductData!, [field]: value } } : it))}
               remove={removeItem}
               categories={buildCategoryTree(categories)}
               brands={brands}
               onCreateCategory={createCategoryFor}
               onCreateBrand={createBrandFor}
               renderNameExtras={(item) => (
                 <>
                   {item.doubtful && item.reasons?.length && !(item.isNew && item.reasons.length === 1 && item.reasons[0] === 'producto nuevo') ? <p className="text-chico text-amber-700 mt-0.5">Mirar: {item.reasons.join(', ')}</p> : null}
                   {item.handQuantity !== null && item.handQuantity !== undefined && (
                     <button type="button" onClick={() => updateHandRow(item)} className="mt-1 h-6 px-2 rounded-full border border-amber-300 bg-amber-50 text-nota font-bold text-amber-800 hover:bg-amber-100 cursor-pointer">
                       {item.handQuantity === 0 ? 'Sacar: no vino (anotado a mano)' : `Usar ${String(item.handQuantity).replace('.', ',')} (lo anotado a mano)`}
                     </button>
                   )}
                   {canMissing && item.handQuantity !== null && item.handQuantity !== undefined && item.handQuantity < Number(item.quantity) && (
                     <button type="button" onClick={() => claimHandRow(item)} className="mt-1 ml-1 h-6 px-2 rounded-full border border-red-200 bg-red-50 text-nota font-bold text-red-800 hover:bg-red-100 cursor-pointer">Me lo cobraron igual: reclamar</button>
                   )}
                   {canMissing && (item.handQuantity === null || item.handQuantity === undefined) && (
                     <div><MissingField quantity={item.quantity} missing={item.missing} pack={item.buyFormat === 'PACK'} onChange={(n) => updateItem(rowId(item), 'missing', n)} /></div>
                   )}
                   {item.info?.some((t) => !t.startsWith('el costo bajó')) ? <p className="text-chico text-emerald-700 mt-0.5">{item.info.filter((t) => !t.startsWith('el costo bajó')).join(' · ')}</p> : null}
                   {(() => {
                     // Oferta: el costo bajó y el precio de venta queda igual (la ganancia sale con el costo real).
                     // Si lo quiere bajar, un toque.
                     const low = lowerPriceFor(item);
                     if (!low) return null;
                     const kept = Math.abs(Number(item.salePrice) - (item.base?.salePrice || 0)) < 0.01;
                     return (
                       <p className="mt-1 flex flex-wrap items-center gap-1.5 text-chico text-sky-800">
                         <span>El costo bajó {low.pct}%{kept ? ': el precio de venta queda igual' : ''}</span>
                         {kept ? (
                           <button type="button" onClick={() => updateItem(rowId(item), 'salePrice', low.price)}
                             className="h-6 px-2 rounded-full border border-sky-300 bg-sky-50 font-semibold hover:bg-sky-100 cursor-pointer"
                             title="Bajar el precio de venta para mantener el margen de siempre">
                             Bajarlo a {formatMoney(low.price)}
                           </button>
                         ) : (
                           <button type="button" onClick={() => updateItem(rowId(item), 'salePrice', item.base?.salePrice)}
                             className="h-6 px-2 rounded-full border border-slate-300 bg-white font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                             Dejarlo en {formatMoney(item.base?.salePrice || 0)}
                           </button>
                         )}
                       </p>
                     );
                   })()}
                   {!item.isNew && (item.stockOnly || item.info?.some((t) => t.startsWith('boleta del'))) && (
                     <label className="mt-1 inline-flex items-center gap-1.5 text-chico text-slate-600 cursor-pointer">
                       <input type="checkbox" checked={!!item.stockOnly} onChange={(e) => toggleStockOnly(item, e.target.checked)} className="w-3.5 h-3.5 accent-amber-600" />
                       Solo sumar stock (no cambiar costo ni precio)
                     </label>
                   )}
                   {item.isNew && item.candidates?.length ? <CandidateChips candidates={item.candidates} onPick={(id) => associateNewRow(item, id)} /> : null}
                   {item.isNew && !item.barcode && (item as any).scanned?.barcodeSuggestions?.length ? (
                     <div className="mt-1 flex flex-wrap items-center gap-1">
                       <span className="text-chico text-slate-500">¿Código de barras?</span>
                       {(item as any).scanned.barcodeSuggestions.map((sg: any) => (
                         <button key={sg.barcode} type="button" title={`Lo cargaron así otros comercios: ${sg.barcode}`}
                           onClick={() => setItems((prev) => prev.map((it) => rowId(it) === rowId(item) ? { ...it, barcode: sg.barcode, newProductData: it.newProductData ? { ...it.newProductData, barcode: sg.barcode } : it.newProductData } : it))}
                           className="h-6 px-2 rounded-full border border-sky-200 bg-sky-50 text-nota font-semibold text-sky-800 hover:bg-sky-100 cursor-pointer">{sg.name} · {sg.barcode}</button>
                       ))}
                     </div>
                   ) : null}
                   {!item.isNew && costInsights[item.productId] && <CostInsight info={costInsights[item.productId]} />}
                 </>
               )}
               onLeaveLast={() => productInputRef.current?.focus()}
               addRow={(
                         <div className="relative flex items-center">
                            <Search className="absolute left-3 w-4 h-4 text-slate-300 pointer-events-none" />
                            <input 
                              ref={productInputRef}
                              type="text" 
                              value={productSearch}
                              onChange={e => searchProducts(e.target.value)}
                              placeholder="Buscar producto (min 2 letras)..."
                              className="w-full bg-slate-50/50 border border-slate-300 rounded-xl pl-10 pr-4 py-2 text-nota font-bold outline-none focus:bg-white focus:border-rose-300 transition-all"
                            />
                            {(productResults.length > 0 || productSearch.trim().length >= 2) && (
                              <FloatingList anchorRef={productInputRef} className="bg-white rounded-2xl shadow-2xl border border-slate-300">
                                 {productResults.map(p => (
                                   <button key={p.id} type="button" onClick={() => addItem(p)} className="w-full text-left px-5 py-4 hover:bg-slate-50 flex items-center justify-between border-b border-slate-50 last:border-0 group transition-colors border-0 cursor-pointer">
                                      <div className="flex flex-col">
                                         <div className="text-chico font-bold text-slate-700 group-hover:text-rose-600 transition-colors">{p.name}</div>
                                         <div className="text-nota font-bold text-slate-600">{p.barcode || (p.sku ? `Cód. ${p.sku}` : 'Sin código')}</div>
                                      </div>
                                      <div className="px-3 py-1 rounded-lg bg-rose-50 text-rose-600 text-nota font-bold uppercase">Stock: {p.stock}</div>
                                   </button>
                                 ))}
                                 <button
                                   type="button"
                                   onClick={() => openQuickCreate(null)}
                                   className="w-full text-left px-5 py-4 bg-rose-50/50 hover:bg-rose-50 border-0 text-rose-600 font-extrabold text-nota flex items-center gap-2 cursor-pointer transition-colors"
                                 >
                                   <Plus className="w-4 h-4" />
                                   <span>Crear y agregar producto nuevo: "{productSearch.toUpperCase()}"</span>
                                 </button>
                              </FloatingList>
                            )}
                         </div>
               )}
             />
             <div className="mt-auto p-6 bajo:px-4 bajo:py-3 border-t border-slate-300 flex flex-col items-end gap-2 bajo:gap-1 bg-slate-50/20">
                {isFixedAmount ? (
                  <div className="flex items-center gap-6 w-72 justify-end">
                     <span className="text-nota font-extrabold text-slate-700 uppercase tracking-widest">Total Fijo</span>
                     <div className="text-3xl font-extrabold text-slate-800 whitespace-nowrap">$ {(parseFloat(fixedAmountTotal) || 0).toFixed(2)}</div>
                  </div>
                ) : docKind ? (
                  <PurchaseFiscalPanel kind={docKind} totals={fTotals} extras={extras} setExtras={setExtras} />
                ) : (
                  <>
                    <div className="flex items-center gap-4 text-xs font-bold text-slate-700">
                       <span>{useIvaGlobal ? 'Subtotal (Neto):' : 'Subtotal:'}</span>
                       <span className="text-slate-700">$ {calculateTotal().toFixed(2)}</span>
                    </div>
                    {useIvaGlobal && (
                      <div className="flex items-center gap-4 text-xs font-bold text-slate-700">
                         <span>I.V.A. (21%):</span>
                         <span className="text-slate-700">$ {(calculateTotal() * 0.21).toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-6 mt-1 border-t border-slate-400/60 pt-2 w-72 justify-end">
                       <span className="text-nota font-extrabold text-slate-700 uppercase tracking-widest">{useIvaGlobal ? 'Total con IVA' : 'Total'}</span>
                       <div className="text-3xl font-extrabold text-slate-800 whitespace-nowrap">$ {(useIvaGlobal ? calculateTotal() * 1.21 : calculateTotal()).toFixed(2)}</div>
                    </div>
                  </>
                )}
             </div>
          </div>
          </>
          ) : (
            <div className="bg-white p-8 rounded-2xl border border-slate-300 shadow-sm flex flex-col items-center justify-center max-w-xl mx-auto my-6 space-y-6">
              <div className="w-16 h-16 rounded-full bg-rose-50 flex items-center justify-center text-rose-600">
                <DollarSign className="w-8 h-8" />
              </div>
              <div className="text-center space-y-1">
                <h3 className="text-base font-bold text-slate-800">Monto Fijo de la Compra</h3>
                <p className="text-xs text-slate-700 font-semibold">Ingresá el costo total de la compra sin especificar productos individualmente.</p>
              </div>
              <div className="w-full relative max-w-sm">
                <span className="absolute left-5 top-1/2 -translate-y-1/2 text-lg font-bold text-slate-450">$</span>
                <MoneyField
                  bare
                  value={fixedAmountTotal}
                  onChange={(n) => setFixedAmountTotal(n === '' ? '' : String(n))}
                  placeholder="0,00"
                  className="w-full bg-slate-50/50 border-2 border-slate-150 rounded-2xl pl-10 pr-6 py-4 text-2xl font-extrabold text-slate-800 focus:bg-white focus:border-rose-500 focus:ring-1 focus:ring-rose-500 outline-none transition-all text-center shadow-inner"
                  autoFocus
                />
              </div>
            </div>
          )}

         {/* Bottom Controls */}
         <div className="grid grid-cols-2 gap-6 pb-10">
            <div className="space-y-3">
               <span className="text-nota font-bold text-slate-600 uppercase tracking-widest ml-1">Notas</span>
               <textarea 
                 value={notes}
                 onChange={e => setNotes(e.target.value)}
                 placeholder="Descripción opcional..." 
                 className="w-full h-32 bg-white border border-slate-300 rounded-2xl p-6 text-sm font-bold outline-none focus:border-rose-500/50 transition-all resize-none shadow-sm"
               ></textarea>
            </div>
            <div className="space-y-6">
               <div className="space-y-3">
                  <span className="text-nota font-bold text-slate-600 uppercase tracking-widest ml-1">¿Cómo pagaste?</span>
                  <div className="flex gap-2 p-1 bg-slate-100/50 rounded-2xl border border-slate-300">
                     <button 
                       onClick={() => setPaymentStatus('PAID')}
                       className={`flex-1 py-3 rounded-xl text-nota font-bold uppercase tracking-widest flex items-center justify-center gap-2 transition-all ${paymentStatus === 'PAID' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-600'}`}
                     >
                       <CheckCircle2 className="w-3.5 h-3.5" /> Pagada
                     </button>
                     <button 
                       onClick={() => setPaymentStatus('OWED')}
                       className={`flex-1 py-3 rounded-xl text-nota font-bold uppercase tracking-widest flex items-center justify-center gap-2 transition-all ${paymentStatus === 'OWED' ? 'bg-white text-rose-500 shadow-sm' : 'text-slate-600'}`}
                     >
                       <Clock className="w-3.5 h-3.5" /> A deber
                     </button>
                  </div>
               </div>
               <AnimatePresence>
                 {paymentStatus === 'PAID' && (
                   <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                      <select 
                        value={paymentMethod}
                        onChange={e => setPaymentMethod(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-2xl px-6 py-4 text-sm font-bold text-slate-700 outline-none shadow-sm appearance-none cursor-pointer"
                      >
                         <option>Efectivo</option>
                         <option>Transferencia</option>
                         <option>Mercado Pago</option>
                         <option>Débito/Crédito</option>
                      </select>
                      {isCashMethod(paymentMethod) && <div className="mt-3"><CashSourcePicker value={cashSource} onChange={setCashSource} /></div>}
                   </motion.div>
                 )}
               </AnimatePresence>
               
               <div className="flex items-center justify-end gap-4 pt-4">
                  <button onClick={onBack} className="px-8 py-3 rounded-xl text-nota font-bold text-slate-600 uppercase tracking-widest">Cancelar</button>
                   <button 
                     type="button"
                     onClick={() => {
                       if (window.confirm('¿Estás seguro de que deseas descartar esta boleta y borrar todos los datos ingresados?')) {
                         clearDraft();
                         onBack();
                       }
                     }}
                     className="px-8 py-3 rounded-xl border border-red-200 bg-white text-red-650 text-nota font-bold uppercase tracking-widest hover:bg-red-50 transition-all"
                   >
                     Descartar boleta
                   </button>
                  <button 
                    onClick={() => handleSubmit()}
                    disabled={isSubmitting}
                    className="px-12 py-3 rounded-xl bg-emerald-500 text-white text-nota font-bold uppercase tracking-widest shadow-xl shadow-emerald-200 hover:scale-105 active:scale-95 transition-all flex items-center gap-2"
                  >
                     {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                     Confirmar
                  </button>
               </div>
            </div>
         </div>
      </div>
      {confirmDialog}
      {costReview && <CostReviewModal rows={costReview} onCancel={() => setCostReview(null)} onConfirm={confirmCostReview} saving={isSubmitting} />}
    </motion.div>
  );
}
