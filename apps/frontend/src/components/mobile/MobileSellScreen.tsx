import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { haptic } from '../../utils/haptics';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  Search, ScanLine, Minus, Plus, Trash2, ShoppingBag, ChevronRight, Check, Wallet, X, Star, Tag,
  Banknote, CreditCard, Smartphone, UserRound,
} from 'lucide-react';
import api from '../../services/api';
import { useNavigate } from 'react-router-dom';
import { isSupply } from '../gastro/names';
import { saleNote, comandaOf } from '../pos/gastro';
import { diningInCart, usePOSStore } from '../../stores/posStore';
import { resetClientAfterSale } from '../../utils/keepClient';
import { ScreenHeader, headerInput, Chips, Sheet, PrimaryButton, MoneyInput, EmptyState, ProductThumb, money, qty, parseAmount } from './ui';
import BarcodeScanner, { canScanBarcodes } from './BarcodeScanner';
import { useCashSession } from './useCashSession';
import { setTrailContext, markTotalShown, trailRemoveLine, trailSetQuantity, trailClearCart } from '../../services/posTrail';
import { applySurcharges, splitSurcharges, applyManualSurcharge, getPaymentMethods, manualSurchargeNote, parseSurchargeValue, serviceItems, servicesTotal, type ManualSurcharge, type ServiceCharge } from './checkout';
import SplitPays, { splitPayments } from '../pos/SplitPays';
import { useRubroAdd, tilePrice, MEASURE } from './SellPickers';
import { hasFeature, hasTradeList, tradeListName } from '../../stores/businessStore';
import { packOf } from '../../stores/posStore';
import { maybeSaved, nextAttempt, type SaleAttempt } from '../../services/offlineSales';
import { collapseVariantGroups } from '../../utils/variants';
import { parseScaleLabel, buildPluIndex, scaleLine } from '../../utils/scaleLabel';

/** Productos internos (cobros de fiado, venta rápida): no se venden tocándolos */
const INTERNAL = new Set(['PAGO_CTA_CTE', 'VENTA_RAPIDA']);

const PAGE = 40;

const methodIcon = (id: string) =>
  id === 'CASH' ? Banknote : id === 'DEBT' ? UserRound : /mercado|mp|qr|transfer/i.test(id) ? Smartphone : CreditCard;

export default function MobileSellScreen() {
  const {
    products, categories, clients, cart, addToCart, updateQuantity, removeFromCart, clearCart,
    getFinalTotal, getTotal, getDiscounts, getItemCount, getCheckoutPayload, getCartItemsWithDiscounts, setProducts,
  } = usePOSStore();
  const cash = useCashSession();
  useEffect(() => { setTrailContext({ sessionId: cash.session?.id || null, terminal: cash.session?.terminalName || cash.terminalName || 'Celular', practice: false }); }, [cash.session?.id, cash.session?.terminalName, cash.terminalName]);
  // Talles, metro/kilo, precio libre y bulto, como en la caja de la PC
  const rubro = useRubroAdd();
  const tapRef = useRef(rubro.tap);
  tapRef.current = rubro.tap;

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('ALL');
  const [limit, setLimit] = useState(PAGE);
  const [scanning, setScanning] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  // Abrir el cobro = ya se le estaba cobrando al cliente (control de anulaciones)
  useEffect(() => { if (checkoutOpen) markTotalShown(); }, [checkoutOpen]);
  const listRef = useRef<HTMLDivElement>(null);
  // Viene del Salón a cobrar una mesa
  const navigate = useNavigate();
  const mesa = usePOSStore((s) => s.activeDining);
  const fromSalon = useRef(false);
  useEffect(() => {
    if (!mesa?.openPay) return;
    usePOSStore.setState({ activeDining: { ...mesa, openPay: false } });
    fromSalon.current = true;
    setCheckoutOpen(true);
  }, [mesa]);

  // Unidad de cada producto del carrito (metro, kilo, litro) para mostrarla
  const unitOf = useMemo(() => Object.fromEntries(products.filter((p: any) => p.unit && p.unit !== 'UN').map((p: any) => [p.id, p.unit])), [products]) as Record<string, string>;
  const cartQty = useMemo(() => {
    const map: Record<string, number> = {};
    for (const i of cart) if (!i.isPromo && !i.isReturn) map[i.productId] = (map[i.productId] || 0) + i.quantity;
    return map;
  }, [cart]);

  const categoryOptions = useMemo(() => {
    const used = new Set(products.map((p: any) => p.categoryId).filter(Boolean));
    return [
      { id: 'ALL', label: 'Todos' },
      ...(products.some((p: any) => p.isFavorite) ? [{ id: 'FAV', label: 'Favoritos' }] : []),
      ...categories.filter((c: any) => used.has(c.id) && !(hasFeature('tables') && isSupply(c.name))).map((c: any) => ({ id: c.id as string, label: c.name as string })),
    ];
  }, [categories, products]);

  const filtered = useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = products.filter((p: any) => {
      if (p.isActive === false || INTERNAL.has(p.id) || (hasFeature('tables') && isSupply(p.category?.name))) return false;
      if (category === 'FAV' && !p.isFavorite) return false;
      if (category !== 'ALL' && category !== 'FAV' && p.categoryId !== category) return false;
      if (!terms.length) return true;
      const token = p._searchToken || p.name?.toLowerCase() || '';
      return terms.every((t) => token.includes(t));
    });
    // Un modelo con talles (o tamaños) aparece una sola vez y pregunta cuál al tocarlo
    return hasFeature('variants') ? collapseVariantGroups(list, products) : list;
  }, [products, search, category]);

  useEffect(() => { setLimit(PAGE); listRef.current?.scrollTo({ top: 0 }); }, [search, category]);

  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 600 && limit < filtered.length) setLimit((l) => l + PAGE);
  };

  const add = (p: any) => rubro.tap(p);

  const onCode = useCallback((code: string) => {
    const c = code.trim().toUpperCase();
    const list = usePOSStore.getState().products;
    const p = list.find((x: any) =>
      (x.barcode || '').toUpperCase() === c ||
      (x.sku || '').toUpperCase() === c ||
      x.additionalBarcodes?.some((b: any) => (b.barcode || '').toUpperCase() === c),
    );
    // Etiqueta de la balanza (carnicería, fiambrería): el corte entra con los kilos de la etiqueta
    const label = !p && hasFeature('scaleLabels') ? parseScaleLabel(c) : null;
    if (label) {
      const cut = buildPluIndex(list).get(label.plu);
      if (cut) {
        const { qty: kg, customPrice } = scaleLine(Number(cut.salePrice) || 0, label);
        usePOSStore.getState().addToCart(cut, customPrice, kg, false, customPrice !== undefined);
        haptic(15);
        toast.success(`${cut.name} · ${kg.toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg`, { id: 'scan', duration: 1500 });
      } else {
        haptic([40, 60, 40]);
        toast.error(`Etiqueta de balanza: ningún producto tiene el código ${label.plu}`, { id: 'scan' });
      }
    } else if (p) {
      tapRef.current(p);
      haptic(15);
      toast.success(p.name, { id: 'scan', duration: 1200 });
    } else {
      haptic([40, 60, 40]);
      toast.error(`No hay un producto con el código ${code}`, { id: 'scan' });
    }
  }, []);

  const total = getFinalTotal();
  // Los bultos cuentan como bultos (no como sus unidades sueltas)
  const count = cart.reduce((n, i) => n + (i.packSize ? i.quantity / i.packSize : i.quantity), 0);

  // Sin caja abierta en este celular no se puede cobrar
  if (!cash.loading && !cash.session) {
    return <OpenCashGate terminalName={cash.terminalName} onOpen={cash.open} />;
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col relative">
      <ScreenHeader
        title="Vender"
        subtitle={cash.session ? `Cobrando en ${cash.session.terminalName || cash.terminalName}` : 'Cargando caja…'}
        action={canScanBarcodes() ? (
          <button onClick={() => setScanning(true)} className="h-10 px-3.5 rounded-full bg-orange-200 text-orange-900 flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform">
            <ScanLine className="w-[18px] h-[18px]" />
            <span className="text-[13px] font-semibold">Escanear</span>
          </button>
        ) : undefined}
      >
        <div className="relative">
          <Search className="absolute left-3.5 inset-y-0 my-auto w-[18px] h-[18px] text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o código"
            enterKeyHint="search"
            className={`${headerInput} pl-10 pr-10`}
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2 inset-y-0 my-auto w-7 h-7 rounded-full flex items-center justify-center" aria-label="Borrar búsqueda">
              <X className="w-4 h-4 text-slate-400" />
            </button>
          )}
        </div>
        {categoryOptions.length > 1 && <div className="mt-3"><Chips options={categoryOptions} value={category} onChange={setCategory} /></div>}
      </ScreenHeader>

      <div ref={listRef} onScroll={onScroll} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 pb-28">
        {filtered.length === 0 ? (
          <EmptyState
            icon={category === 'FAV' ? Star : Search}
            title={products.length === 0 ? 'Cargando productos…' : category === 'FAV' && !search ? 'Todavía no marcaste favoritos' : 'No encontramos productos'}
            text={search ? `Nada coincide con “${search}”.` : undefined}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filtered.slice(0, limit).map((p: any) => (
              <ProductTile key={p.id} product={p}
                inCart={p._isVariantGroup ? (p._variants || []).reduce((s: number, v: any) => s + (cartQty[v.id] || 0), 0) : (cartQty[p.id] || 0)}
                onAdd={() => add(p)} />
            ))}
          </div>
        )}
      </div>

      {/* Barra del carrito */}
      <AnimatePresence>
        {cart.length > 0 && (
          <motion.button
            initial={{ y: 90, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 90, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            onClick={() => setCartOpen(true)}
            className="absolute left-3 right-3 bottom-3 h-[60px] rounded-2xl bg-rose-600 text-white flex items-center px-4 gap-3 shadow-[0_10px_30px_rgba(14,110,82,0.35)] active:scale-[0.99]"
          >
            <span className="relative">
              <ShoppingBag className="w-6 h-6" />
              <span className="absolute -top-2 -right-2.5 min-w-[20px] h-5 px-1 rounded-full bg-orange-200 text-orange-900 text-chico font-bold flex items-center justify-center">
                {qty(count)}
              </span>
            </span>
            <span className="flex-1 text-left ml-1">
              <span className="block text-chico text-rose-100 leading-none">Ver carrito</span>
              <span className="block text-[18px] font-bold tabular-nums leading-tight">{money(total)}</span>
            </span>
            <span
              onClick={(e) => { e.stopPropagation(); setCheckoutOpen(true); }}
              className="h-10 px-4 rounded-xl bg-orange-200 text-orange-900 text-[14px] font-bold flex items-center gap-1"
            >
              Cobrar <ChevronRight className="w-4 h-4" />
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Carrito */}
      <Sheet
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title={`Carrito · ${qty(count)} ${count === 1 ? 'producto' : 'productos'}`}
        footer={
          <div className="space-y-3">
            {getDiscounts() > 0 && (
              <div className="flex justify-between text-[13px]">
                <span className="text-slate-500">Subtotal {money(getTotal())}</span>
                <span className="text-emerald-700 font-medium flex items-center gap-1"><Tag className="w-3.5 h-3.5" /> −{money(getDiscounts())} en promos</span>
              </div>
            )}
            <PrimaryButton onClick={() => { setCartOpen(false); setCheckoutOpen(true); }} disabled={cart.length === 0}>
              Cobrar {money(total)}
            </PrimaryButton>
          </div>
        }
      >
        {cart.length === 0 ? (
          <EmptyState icon={ShoppingBag} title="El carrito está vacío" />
        ) : (
          <>
            <div className="divide-y divide-slate-100">
              {cart.map((item) => (
                <div key={item.cartKey} className="py-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-medium text-slate-800 leading-snug line-clamp-2">{item.name}</p>
                    <p className="text-[12.5px] text-slate-500 tabular-nums">
                      {item.packSize
                        ? <>Bulto x{item.packSize} · {money(item.price * item.packSize)}</>
                        : <>{money(item.price)} {MEASURE[unitOf[item.productId]]?.short ? `el ${MEASURE[unitOf[item.productId]].short}` : 'c/u'}</>}
                      {' · '}<span className="text-slate-800 font-semibold">{money(item.price * item.quantity)}</span>
                    </p>
                  </div>
                  {item.isPromo ? (
                    <button onClick={() => trailRemoveLine(item.cartKey)} className="w-9 h-9 rounded-xl bg-red-50 flex items-center justify-center" aria-label="Quitar">
                      <Trash2 className="w-4 h-4 text-red-600" />
                    </button>
                  ) : (
                    <Stepper
                      value={item.packSize ? item.quantity / item.packSize : item.quantity}
                      unit={item.packSize ? (item.quantity === item.packSize ? 'bulto' : 'bultos') : MEASURE[unitOf[item.productId]]?.short}
                      onChange={(v) => (v <= 0 ? trailRemoveLine(item.cartKey) : trailSetQuantity(item.cartKey, item.packSize ? Math.round(v) * item.packSize : v))}
                    />
                  )}
                </div>
              ))}
            </div>
            <button onClick={() => { trailClearCart(); setCartOpen(false); }} className="mt-2 text-[13px] font-medium text-red-600 py-2">
              Vaciar carrito
            </button>
          </>
        )}
      </Sheet>

      <CheckoutSheet
        open={checkoutOpen}
        onClose={() => {
          setCheckoutOpen(false);
          // Cobrada la mesa, se vuelve al salón
          if (fromSalon.current && !usePOSStore.getState().activeDining) { fromSalon.current = false; navigate('/salon'); }
        }}
        sessionId={cash.session?.id}
        total={total}
        clients={clients}
        buildItems={getCheckoutPayload}
        appliedPromos={() => getCartItemsWithDiscounts().appliedPromosInfo}
        products={products}
        onDone={(soldCart) => {
          // El stock baja acá mismo; el catálogo completo se refresca en segundo plano
          const sold: Record<string, number> = {};
          for (const i of soldCart) sold[i.productId] = (sold[i.productId] || 0) + i.quantity;
          setProducts(usePOSStore.getState().products.map((p: any) => (sold[p.id] && !p.unlimitedStock ? { ...p, stock: (p.stock ?? 0) - sold[p.id] } : p)));
          clearCart();
          resetClientAfterSale();
          cash.refresh();
        }}
      />

      {rubro.sheets}
      {scanning && <BarcodeScanner onCode={onCode} onClose={() => setScanning(false)} />}
    </div>
  );
}

function ProductTile({ product: p, inCart, onAdd }: { product: any; inCart: number; onAdd: () => void }) {
  // Los productos virtuales (cargas, pagos) tienen stock "infinito": no se muestra
  const showStock = !p.unlimitedStock && typeof p.stock === 'number' && p.stock < 99999;
  const low = showStock && p.stock <= (p.minStock || 0);
  const price = tilePrice(p);
  const pack = !p.allowCustomPrice && !p._isVariantGroup ? packOf(p, hasFeature('bulk')) : null;
  const shownInCart = pack ? Math.round((inCart / pack.size) * 100) / 100 : inCart;
  return (
    <motion.button
      whileTap={{ scale: 0.96 }}
      onClick={onAdd}
      className={`relative text-left bg-white rounded-2xl p-2.5 border transition-colors ${inCart ? 'border-rose-500 ring-1 ring-rose-500' : 'border-slate-200/80'}`}
    >
      <ProductThumb src={p.imageUrl} className="aspect-[4/3] w-full rounded-xl p-1" iconClass="w-8 h-8" />
      <p className="mt-2 text-[13px] font-medium text-slate-800 leading-snug line-clamp-2 min-h-[2.5em]">{p.name}</p>
      <div className="mt-1 flex items-end justify-between gap-1">
        <p className="text-[15px] font-bold text-slate-900 tabular-nums leading-tight">
          {price.main}
          {price.sub && <span className="block text-chico font-medium text-slate-500">{price.sub}</span>}
        </p>
        {showStock && (
          <span className={`text-chico font-medium px-1.5 py-0.5 rounded-lg shrink-0 whitespace-nowrap ${p.stock <= 0 ? 'bg-red-50 text-red-600' : low ? 'bg-amber-50 text-amber-800' : 'text-slate-400'}`}>
            {p.stock <= 0 ? 'Sin stock' : `${qty(p.stock)} u.`}
          </span>
        )}
      </div>
      {inCart > 0 && (
        <span className="absolute top-1.5 right-1.5 min-w-[26px] h-[26px] px-1.5 rounded-full bg-rose-600 text-white text-[12px] font-bold flex items-center justify-center shadow">
          {qty(shownInCart)}
        </span>
      )}
    </motion.button>
  );
}

function Stepper({ value, onChange, unit }: { value: number; onChange: (v: number) => void; unit?: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  return (
    <div className="flex items-center rounded-xl bg-slate-100 shrink-0">
      <button onClick={() => onChange(value - 1)} className="w-9 h-9 flex items-center justify-center active:scale-90" aria-label="Uno menos">
        {value <= 1 ? <Trash2 className="w-4 h-4 text-red-600" /> : <Minus className="w-4 h-4 text-slate-700" />}
      </button>
      {editing ? (
        <input
          autoFocus
          inputMode="decimal"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => { const v = parseAmount(draft); if (v > 0) onChange(v); setEditing(false); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          className="w-12 h-9 text-center bg-white rounded-lg text-[14px] font-semibold outline-none"
        />
      ) : (
        <button onClick={() => { setDraft(qty(value)); setEditing(true); }} className="min-w-[36px] h-9 text-[14px] font-semibold text-slate-900 tabular-nums leading-none">
          {qty(value)}
          {unit && <span className="block text-chico font-semibold text-slate-500 mt-0.5">{unit}</span>}
        </button>
      )}
      <button onClick={() => onChange(value + 1)} className="w-9 h-9 flex items-center justify-center active:scale-90" aria-label="Uno más">
        <Plus className="w-4 h-4 text-slate-700" />
      </button>
    </div>
  );
}

/** Cobro sin respuesta clara: el reintento lleva el mismo id, así la venta no se registra dos veces */
let pendingAttempt: SaleAttempt | null = null;

/** También lo usa el Salón para cobrar una mesa (ver TableCheckout) */
export function CheckoutSheet({ open, onClose, sessionId, total, clients, buildItems, appliedPromos, products, onDone, splitParts = 0, doneLabel = 'Nueva venta' }: {
  /** Mesa dividida en partes iguales: entre cuántos */
  splitParts?: number; doneLabel?: string;
  open: boolean; onClose: () => void; sessionId?: string; total: number; clients: any[];
  buildItems: () => any[]; appliedPromos: () => any[]; products: any[]; onDone: (soldCart: { productId: string; quantity: number }[]) => void;
}) {
  const methods = useMemo(getPaymentMethods, [open]);
  const [method, setMethod] = useState('CASH');
  const [splitMethods, setSplitMethods] = useState<(string | null)[]>([]);
  const split = splitParts > 1;
  const [received, setReceived] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [surcharges, setSurcharges] = useState<any[]>([]);
  const [processing, setProcessing] = useState(false);
  const [done, setDone] = useState<{ total: number; change: number; number?: number } | null>(null);
  // Recargo puesto a mano (barra, servicio, envío): $ fijo o % sobre el ticket
  const [manual, setManual] = useState<ManualSurcharge | null>(null);
  const [manualEdit, setManualEdit] = useState<{ mode: 'FIXED' | 'PCT'; value: string; reason: string } | null>(null);
  // Cargos por servicio (barra, armado, envío): renglones con nombre y monto, sin stock ni costo
  const [services, setServices] = useState<ServiceCharge[]>([]);
  const [serviceEdit, setServiceEdit] = useState<{ name: string; amount: string } | null>(null);

  // El cliente elegido manda en los precios: con lista Mayorista, el ticket pasa a sus precios (y vuelve al cerrar)
  useEffect(() => {
    const c = open && clientId ? clients.find((x: any) => String(x.id) === String(clientId)) || null : null;
    const st = usePOSStore.getState();
    if ((st.selectedClient?.id || null) !== (c?.id || null)) st.setSelectedClient(c);
  }, [open, clientId]);

  // Ticket vaciado: lo próximo que se cobre es otra venta, aunque sea igual
  useEffect(() => { if (!(total > 0)) pendingAttempt = null; }, [total]);

  useEffect(() => {
    if (!open) return;
    setMethod(split ? 'SPLIT' : 'CASH'); setSplitMethods(Array.from({ length: split ? splitParts : 0 }, () => null)); setReceived(''); setClientId(''); setClientSearch(''); setDone(null); setManual(null); setManualEdit(null); setServices([]); setServiceEdit(null);
    api.get('/surcharges').then((r) => setSurcharges(r.data || [])).catch(() => setSurcharges([]));
  }, [open]);

  const { items, totalSurcharge, manualTotal } = useMemo(() => {
    if (!open) return { items: [] as any[], totalSurcharge: 0, manualTotal: 0 };
    const base = buildItems();
    const withMethod = applySurcharges(base, products, split ? splitSurcharges(surcharges, splitMethods) : surcharges, split ? 'SPLIT' : method);
    const withManual = applyManualSurcharge(base, withMethod.items, products, manual);
    return { items: [...withManual.items, ...serviceItems(services)], totalSurcharge: withMethod.totalSurcharge, manualTotal: withManual.manualTotal };
  }, [open, method, surcharges, total, manual, services, splitMethods]);
  const serviceTotal = servicesTotal(services);
  const finalTotal = Math.round((total + totalSurcharge + manualTotal + serviceTotal) * 100) / 100;
  const applyService = () => {
    if (!serviceEdit) return;
    const amount = parseSurchargeValue('FIXED', serviceEdit.amount);
    if (!Number.isFinite(amount) || amount <= 0) { toast.error('Poné el monto del servicio'); return; }
    setServices((list) => [...list, { name: serviceEdit.name.trim().slice(0, 80) || 'Cargo por servicio', amount }]);
    setServiceEdit(null);
  };
  const applyManual = () => {
    if (!manualEdit) return;
    const value = parseSurchargeValue(manualEdit.mode, manualEdit.value);
    if (!Number.isFinite(value) || value <= 0) { setManual(null); setManualEdit(null); return; }
    if (manualEdit.mode === 'PCT' && value > 1000) { toast.error('El porcentaje es demasiado alto'); return; }
    setManual({ mode: manualEdit.mode, value, reason: manualEdit.reason.trim().slice(0, 60) });
    setManualEdit(null);
  };
  const receivedAmount = parseAmount(received);
  const change = method === 'CASH' && receivedAmount > finalTotal ? receivedAmount - finalTotal : 0;
  const cashShort = method === 'CASH' && received !== '' && receivedAmount < finalTotal;

  const quickBills = useMemo(() => {
    const out = new Set<number>();
    for (const step of [100, 500, 1000, 2000, 10000, 20000]) {
      const v = Math.ceil(finalTotal / step) * step;
      if (v > finalTotal) out.add(v);
    }
    return [...out].sort((a, b) => a - b).slice(0, 4);
  }, [finalTotal]);

  const filteredClients = useMemo(() => {
    const t = clientSearch.trim().toLowerCase();
    return clients
      .filter((c: any) => c.isActive !== false && (!t || `${c.name} ${c.dni || ''} ${c.phone || ''}`.toLowerCase().includes(t)))
      .slice(0, 30);
  }, [clients, clientSearch]);

  // A cuenta corriente hace falta el cliente. En la distribuidora se puede elegir (nota, remito, precio
  // mayorista) o dejar Consumidor final, la venta de mostrador de siempre.
  const needsClient = method === 'DEBT';
  const delivery = hasFeature('delivery');
  const showClients = needsClient || delivery;
  const confirm = async () => {
    if (!sessionId) return toast.error('No hay una caja abierta en este celular');
    if (needsClient && !clientId) return toast.error('Elegí el cliente');
    setProcessing(true);
    const st = usePOSStore.getState();
    const mesa = diningInCart(st);
    try {
      const sale = {
        sessionId,
        items,
        payments: split ? splitPayments(finalTotal, splitMethods) : [{ method, amount: finalTotal }],
        clientId: showClients && clientId ? clientId : undefined,
        appliedPromotions: appliedPromos(),
        notes: [mesa ? saleNote(st.order, st.cart) : '', manualSurchargeNote(manual, manualTotal, money)].filter(Boolean).join('\n') || undefined,
        dining: mesa ? { orderId: mesa.orderId, items: mesa.items } : undefined,
        comanda: !mesa && hasFeature('tables') ? comandaOf(st.order, st.cart) : undefined,
      };
      const { attempt, check } = nextAttempt(pendingAttempt, JSON.stringify(sale), mesa ? `mesa-${mesa.orderId}` : 'mostrador');
      if (check) {
        // El cobro anterior se cortó y el ticket cambió: ¿llegó a guardarse?
        const saved = await api.get(`/sales/${check.id}`).then((r) => r.data, (e) => { if (e.response?.status === 404) return null; throw e; });
        if (saved?.id) {
          pendingAttempt = null;
          toast.error(`El cobro anterior sí quedó registrado: venta N.º ${saved.saleNumber} por ${money(saved.total)}. Cobrá solo lo que falte.`, { duration: 12000 });
          return;
        }
      }
      pendingAttempt = attempt;
      const { data } = await api.post('/sales', { ...sale, clientSaleId: attempt.id });
      pendingAttempt = null;
      navigator.vibrate?.([20, 40, 20]);
      haptic([20, 40, 30]);
      setDone({ total: finalTotal, change, number: data?.saleNumber });
      onDone(items);
    } catch (err: any) {
      // La rechazó: seguro no se guardó. Sin respuesta, puede que sí: se conserva el id para reintentar
      if (!maybeSaved(err)) pendingAttempt = null;
      toast.error(err.response?.data?.message || 'No se pudo registrar la venta. Probá de nuevo: si ya había entrado, no se duplica.');
    } finally {
      setProcessing(false);
    }
  };

  if (done) {
    return (
      <Sheet open={open} onClose={onClose} footer={<PrimaryButton onClick={onClose}>{doneLabel}</PrimaryButton>}>
        <div className="flex flex-col items-center text-center pt-4 pb-2">
          <motion.span
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 18 }}
            className="w-20 h-20 rounded-full bg-rose-600 flex items-center justify-center"
          >
            <Check className="w-10 h-10 text-white" strokeWidth={3} />
          </motion.span>
          <p className="mt-5 text-[15px] text-slate-500">Venta registrada{done.number ? ` · N.º ${done.number}` : ''}</p>
          <p className="text-[34px] font-bold text-slate-900 tabular-nums tracking-tight">{money(done.total)}</p>
          {done.change > 0 && (
            <div className="mt-4 w-full rounded-2xl bg-orange-50 border border-orange-200 py-3">
              <p className="text-[12.5px] text-orange-800">Vuelto</p>
              <p className="text-[26px] font-bold text-orange-900 tabular-nums">{money(done.change)}</p>
            </div>
          )}
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Cobrar"
      footer={
        <PrimaryButton onClick={confirm} loading={processing} disabled={cashShort || (split && splitMethods.some((m) => !m)) || (needsClient && !clientId) || total <= 0}>
          Confirmar {money(finalTotal)}
        </PrimaryButton>
      }
    >
      <div className="text-center py-2">
        <p className="text-[12.5px] text-slate-500">Total a cobrar</p>
        <p className="text-[36px] font-bold text-slate-900 tabular-nums tracking-tight leading-tight">{money(finalTotal)}</p>
        {totalSurcharge > 0 && <p className="text-[12px] text-amber-700">Incluye {money(totalSurcharge)} de recargo por el medio de pago</p>}
      </div>

      {manualEdit ? (
        <div className="mt-2 p-3 rounded-2xl border border-amber-300 bg-amber-50 space-y-2">
          <div className="flex gap-2">
            <div className="flex rounded-xl border border-amber-300 overflow-hidden shrink-0">
              {(['FIXED', 'PCT'] as const).map((m) => (
                <button key={m} onClick={() => setManualEdit({ ...manualEdit, mode: m })}
                  className={`w-11 h-11 text-[15px] font-bold ${manualEdit.mode === m ? 'bg-amber-500 text-white' : 'bg-white text-amber-800'}`}>
                  {m === 'FIXED' ? '$' : '%'}
                </button>
              ))}
            </div>
            <input autoFocus inputMode="decimal" value={manualEdit.value}
              onChange={(e) => setManualEdit({ ...manualEdit, value: e.target.value.replace(/[^\d.,]/g, '') })}
              onKeyDown={(e) => { if (e.key === 'Enter') applyManual(); }}
              placeholder={manualEdit.mode === 'FIXED' ? 'Monto' : 'Porcentaje'}
              className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-amber-300 bg-white text-[16px] font-semibold tabular-nums outline-none" />
          </div>
          <input value={manualEdit.reason} maxLength={60} onChange={(e) => setManualEdit({ ...manualEdit, reason: e.target.value })}
            placeholder="Motivo (opcional): Barra, servicio..."
            className="w-full h-11 px-3 rounded-xl border border-amber-200 bg-white text-[16px] outline-none" />
          <div className="flex gap-2">
            <button onClick={() => setManualEdit(null)} className="flex-1 h-10 rounded-xl border border-slate-300 bg-white text-[13.5px] font-medium text-slate-700">Cancelar</button>
            <button onClick={applyManual} className="flex-1 h-10 rounded-xl bg-amber-500 text-[13.5px] font-semibold text-white">Aplicar recargo</button>
          </div>
        </div>
      ) : manual && manualTotal > 0 ? (
        <div className="mt-2 flex items-center justify-between gap-2 px-3 h-11 rounded-2xl border border-amber-300 bg-amber-50">
          <span className="text-[13px] text-amber-900 truncate"><b>Recargo{manual.mode === 'PCT' ? ` ${manual.value}%` : ''}</b>{manual.reason ? ` · ${manual.reason}` : ''}</span>
          <span className="flex items-center gap-1 shrink-0">
            <span className="text-[13.5px] font-bold text-amber-800 tabular-nums">+{money(manualTotal)}</span>
            <button onClick={() => setManualEdit({ mode: manual.mode, value: String(manual.value), reason: manual.reason })} className="px-2 h-8 text-[12.5px] font-semibold text-amber-800">Cambiar</button>
            <button onClick={() => setManual(null)} aria-label="Quitar el recargo" className="w-8 h-8 flex items-center justify-center text-amber-800"><X className="w-4 h-4" /></button>
          </span>
        </div>
      ) : (
        <button onClick={() => setManualEdit({ mode: 'FIXED', value: '', reason: '' })}
          className="mt-2 w-full h-10 rounded-2xl border border-dashed border-slate-300 text-[13px] font-medium text-slate-500">
          + Agregar recargo ($ o %)
        </button>
      )}

      {services.map((sv, i) => (
        <div key={i} className="mt-2 flex items-center justify-between gap-2 px-3 h-11 rounded-2xl border border-sky-300 bg-sky-50">
          <span className="text-[13px] text-sky-900 truncate"><b>Servicio</b> · {sv.name}</span>
          <span className="flex items-center gap-1 shrink-0">
            <span className="text-[13.5px] font-bold text-sky-800 tabular-nums">+{money(sv.amount)}</span>
            <button onClick={() => setServices((list) => list.filter((_, j) => j !== i))} aria-label="Quitar el servicio" className="w-8 h-8 flex items-center justify-center text-sky-800"><X className="w-4 h-4" /></button>
          </span>
        </div>
      ))}
      {serviceEdit ? (
        <div className="mt-2 p-3 rounded-2xl border border-sky-300 bg-sky-50 space-y-2">
          <input autoFocus value={serviceEdit.name} maxLength={80} onChange={(e) => setServiceEdit({ ...serviceEdit, name: e.target.value })}
            placeholder="Qué servicio: barra, armado, envío..."
            className="w-full h-11 px-3 rounded-xl border border-sky-300 bg-white text-[16px] outline-none" />
          <input inputMode="decimal" value={serviceEdit.amount}
            onChange={(e) => setServiceEdit({ ...serviceEdit, amount: e.target.value.replace(/[^\d.,]/g, '') })}
            onKeyDown={(e) => { if (e.key === 'Enter') applyService(); }}
            placeholder="Monto del servicio"
            className="w-full h-11 px-3 rounded-xl border border-sky-300 bg-white text-[16px] font-semibold tabular-nums outline-none" />
          <div className="flex gap-2">
            <button onClick={() => setServiceEdit(null)} className="flex-1 h-10 rounded-xl border border-slate-300 bg-white text-[13.5px] font-medium text-slate-700">Cancelar</button>
            <button onClick={applyService} className="flex-1 h-10 rounded-xl bg-sky-600 text-[13.5px] font-semibold text-white">Agregar servicio</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setServiceEdit({ name: '', amount: '' })}
          className="mt-2 w-full h-10 rounded-2xl border border-dashed border-slate-300 text-[13px] font-medium text-slate-500">
          + Cargo por servicio
        </button>
      )}

      <p className="mt-3 mb-2 text-[12.5px] font-medium text-slate-500">{split ? '¿Con qué paga cada uno?' : 'Medio de pago'}</p>
      {split && <SplitPays total={finalTotal} value={splitMethods} options={methods.filter((m) => m.id !== 'DEBT')} onChange={setSplitMethods} />}
      <div className={split ? 'hidden' : 'grid grid-cols-2 gap-2'}>
        {methods.map((m) => {
          const Icon = methodIcon(m.id);
          const on = method === m.id;
          return (
            <button
              key={m.id}
              onClick={() => setMethod(m.id)}
              className={`h-14 rounded-2xl border flex items-center gap-2.5 px-3 text-left transition-colors ${on ? 'border-rose-600 bg-rose-50 ring-1 ring-rose-600' : 'border-slate-200 bg-white'}`}
            >
              <Icon className={`w-5 h-5 shrink-0 ${on ? 'text-rose-700' : 'text-slate-500'}`} />
              <span className={`text-[13.5px] font-medium leading-tight ${on ? 'text-rose-800' : 'text-slate-700'}`}>{m.name}</span>
            </button>
          );
        })}
      </div>

      {method === 'CASH' && (
        <div className="mt-5">
          <p className="mb-2 text-[12.5px] font-medium text-slate-500">¿Con cuánto paga? (opcional)</p>
          <MoneyInput value={received} onChange={setReceived} placeholder={String(Math.round(finalTotal))} />
          <div className="flex gap-2 mt-2">
            <button onClick={() => setReceived(String(Math.round(finalTotal)))} className="flex-1 h-9 rounded-xl bg-slate-100 text-[12.5px] font-medium text-slate-700">Justo</button>
            {quickBills.map((b) => (
              <button key={b} onClick={() => setReceived(String(b))} className="flex-1 h-9 rounded-xl bg-slate-100 text-[12.5px] font-medium text-slate-700 tabular-nums">
                {money(b)}
              </button>
            ))}
          </div>
          {change > 0 && (
            <div className="mt-3 flex items-center justify-between rounded-2xl bg-orange-50 border border-orange-200 px-4 py-3">
              <span className="text-[14px] text-orange-800">Vuelto</span>
              <span className="text-[20px] font-bold text-orange-900 tabular-nums">{money(change)}</span>
            </div>
          )}
          {cashShort && <p className="mt-2 text-[12.5px] text-red-600">El monto es menor que el total.</p>}
        </div>
      )}

      {showClients && (
        <div className="mt-5">
          <p className="mb-2 text-[12.5px] font-medium text-slate-500">{method === 'DEBT' ? '¿A qué cliente se le anota?' : '¿A qué cliente le vendés?'}</p>
          {!needsClient && (
            <button onClick={() => setClientId('')} className={`mb-2 w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl border text-left ${!clientId ? 'border-teal-600 bg-teal-50' : 'border-slate-200 bg-white'}`}>
              <span className="flex-1 text-[14px] font-medium text-slate-800">Consumidor final</span>
              {!clientId && <Check className="w-4 h-4 text-teal-700" />}
            </button>
          )}
          <div className="relative">
            <Search className="absolute left-3 inset-y-0 my-auto w-4 h-4 text-slate-400" />
            <input
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
              placeholder="Buscar cliente"
              className="w-full h-11 pl-9 pr-3 rounded-2xl bg-slate-100 text-[14px] outline-none focus:bg-white focus:ring-2 focus:ring-rose-200"
            />
          </div>
          <div className="mt-2 max-h-56 overflow-y-auto rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {filteredClients.length === 0 && <p className="p-4 text-center text-[13px] text-slate-500">No hay clientes con ese nombre.</p>}
            {filteredClients.map((c: any) => (
              <button key={c.id} onClick={() => setClientId(c.id)} className={`w-full flex items-center gap-3 px-3 py-2.5 text-left ${clientId === c.id ? 'bg-rose-50' : 'bg-white'}`}>
                <span className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 text-[13px] font-semibold flex items-center justify-center shrink-0">{(c.name || '?')[0]}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] text-slate-800 truncate">{c.name}{c.priceList === 'TRADE' && hasTradeList() && <span className="ml-1.5 text-[10.5px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1 py-px align-middle">{tradeListName()}</span>}</span>
                  {typeof c.balance === 'number' && c.balance !== 0 && (
                    <span className={`block text-chico ${c.balance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {c.balance > 0 ? `Debe ${money(c.balance)}` : `A favor ${money(-c.balance)}`}
                    </span>
                  )}
                </span>
                {clientId === c.id && <Check className="w-4 h-4 text-rose-600" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function OpenCashGate({ terminalName, onOpen }: { terminalName: string | null; onOpen: (amount?: number) => Promise<any> }) {
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      await onOpen(parseAmount(amount));
      toast.success('Caja abierta');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo abrir la caja');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <ScreenHeader title="Vender" subtitle={terminalName || undefined} />
      <div className="flex-1 overflow-y-auto px-5 pt-10">
        <div className="flex flex-col items-center text-center">
          <span className="w-16 h-16 rounded-3xl bg-rose-50 flex items-center justify-center">
            <Wallet className="w-7 h-7 text-rose-600" />
          </span>
          <p className="mt-4 text-[18px] font-semibold text-slate-900">Abrí la caja para vender</p>
          <p className="mt-1 text-[13.5px] text-slate-500 max-w-xs">
            Este celular funciona como una caja más. Las ventas que hagas quedan registradas en {terminalName || 'esta terminal'}.
          </p>
        </div>
        <PrimaryButton className="mt-8" onClick={open} loading={busy}>Abrir caja</PrimaryButton>
      </div>
    </div>
  );
}
