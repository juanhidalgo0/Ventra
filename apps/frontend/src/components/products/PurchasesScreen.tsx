import { useState, useEffect } from 'react';
import { FiscalBadge, FiscalSummary } from './FiscalBadge';
import { PURCHASES_CHANGED_EVENT } from './ScannedPurchasesWatcher';
import { ShoppingCart, Search, Plus, Box, ChevronDown, History, Scan, RefreshCw, X, Receipt, Edit, Sparkles, Barcode } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import NewPurchaseScreen from './NewPurchaseScreen';
import SuggestedReplenishmentModal from './SuggestedReplenishmentModal';
import BarcodeLabelModal from './BarcodeLabelModal';
import InvoiceScanCard, { requestInvoiceScan, OPEN_SCAN_KEY } from './InvoiceScanCard';
import { OwedGoods } from './MissingGoods';
import ReviewTabs from './ReviewTabs';
import { REVIEW_KEY, OPEN_REVIEW_EVENT } from './ScanJobPanel';
import api from '../../services/api';
import { useManagerAccess } from '../../utils/managerAccess';
import { toast } from 'react-hot-toast';
import ExportButtons from '../common/ExportButtons';
import type { Report } from '../../utils/report';
import { PageHeader, Segmented } from '../ui/Page';
import { Money } from '../ui/Money';
import { EmptyState } from '../ui/EmptyState';
import { StatusChip } from '../ui/StatusChip';
import { Button, IconButton, buttonClasses } from '../ui/Button';
import { Table, Th, Tr, Td } from '../ui/Table';
import { SkeletonTable } from '../ui/Skeleton';
import { Input, Select, fieldClasses } from '../ui/Field';

export default function PurchasesScreen() {
  // Siempre abre en la lista de compras. Solo entra directo a cargar cuando se tocó "Cargar boleta"
  // en otra pantalla (requestInvoiceScan). Antes recordaba la última vista y abría en "registrar boleta".
  const [view, setView] = useState<'list' | 'new'>(() => {
    try { return sessionStorage.getItem(OPEN_SCAN_KEY) === '1' ? 'new' : 'list'; } catch { return 'list'; }
  });
  // Una compra a medio cargar (el borrador se guarda solo): el botón dice "Seguir" para no perderla de vista
  const hasDraft = (() => { try { return (JSON.parse(localStorage.getItem('purchase_draft') || 'null')?.items || []).length > 0; } catch { return false; } })();
  const [purchases, setPurchases] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedPurchase, setSelectedPurchase] = useState<any>(null);
  // Deshacer boleta: dueño o encargado (el candado cuenta como dueño)
  const canManage = useManagerAccess();
  const [editingPurchase, setEditingPurchase] = useState<any | null>(null);
  const [showSuggestedReplenishment, setShowSuggestedReplenishment] = useState(false);
  const [labelsPurchase, setLabelsPurchase] = useState<any | null>(null);
  // Todas / Por revisar / Pagadas / Con deuda (antes los botones no hacían nada)
  const [filter, setFilter] = useState<'all' | 'review' | 'paid' | 'owed'>('all');
  // Período (arranca en el mes actual; -1 = todos los meses) y búsquedas
  const [month, setMonth] = useState<number>(() => new Date().getMonth());
  const [year, setYear] = useState<number>(() => new Date().getFullYear());
  const [query, setQuery] = useState('');
  const [supplierQuery, setSupplierQuery] = useState('');
  // Boletas abiertas en pestañas para revisarlas de a una (vienen de la lectura en segundo plano)
  const [reviewIds, setReviewIds] = useState<string[]>(() => {
    try { const v = JSON.parse(sessionStorage.getItem(REVIEW_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  });
  useEffect(() => {
    const onOpen = (e: Event) => { const ids = (e as CustomEvent).detail; if (Array.isArray(ids) && ids.length) { setReviewIds(ids); setView('list'); } };
    window.addEventListener(OPEN_REVIEW_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_REVIEW_EVENT, onOpen);
  }, []);
  const closeReview = () => {
    setReviewIds([]);
    try { sessionStorage.removeItem(REVIEW_KEY); } catch { /* nada */ }
    loadPurchases(true);
  };

  const handleSetView = (newView: 'list' | 'new') => setView(newView);

  useEffect(() => {
    if (view !== 'list') return;
    loadPurchases();
    // Las boletas que se escanean con el celular aparecen solas (ver ScannedPurchasesWatcher)
    const onChanged = () => loadPurchases(true);
    window.addEventListener(PURCHASES_CHANGED_EVENT, onChanged);
    const t = window.setInterval(() => loadPurchases(true), 20000);
    return () => { window.removeEventListener(PURCHASES_CHANGED_EVENT, onChanged); window.clearInterval(t); };
  }, [view]);

  /** quiet: actualización de fondo, sin cargando ni aviso de error */
  const loadPurchases = async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    try {
      const { data } = await api.get('/purchases', { silent: quiet } as any);
      setPurchases(data);
    } catch (err) {
      if (!quiet) toast.error('Error al cargar historial de compras');
    } finally {
      if (!quiet) setIsLoading(false);
    }
  };

  const handleRestorePurchase = async (id: string) => {
    if (!window.confirm('¿Estás seguro de restaurar esta compra? Esto activará y agregará todos los productos incluidos en la boleta con su stock y precios de costo correspondientes.')) return;
    setIsLoading(true);
    try {
      await api.post(`/purchases/${id}/restore`);
      toast.success('✅ Productos de la compra restaurados con éxito');
      setSelectedPurchase(null);
      loadPurchases();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al restaurar productos de la compra');
    } finally {
      setIsLoading(false);
    }
  };

  /** Deshacer boleta: saca el stock que sumó y vuelve costos y precios de venta a como estaban */
  const handleUndoPurchase = async (id: string) => {
    if (!window.confirm('¿Deshacer esta boleta?\n\nSe saca el stock que sumó, los costos y precios de venta vuelven a como estaban antes y los productos nuevos que creó se ocultan (si no se vendieron). La compra queda anulada y deja de contar como deuda con el proveedor.')) return;
    setIsLoading(true);
    try {
      const { data } = await api.post(`/purchases/${id}/undo`);
      const notes = [
        data.restored ? `${data.restored} ${data.restored === 1 ? 'producto volvió' : 'productos volvieron'} a su precio de antes` : '',
        data.hidden ? `${data.hidden} ${data.hidden === 1 ? 'producto nuevo quedó oculto' : 'productos nuevos quedaron ocultos'}` : '',
        data.keptChanged?.length ? `no se tocó el precio de ${data.keptChanged.slice(0, 3).join(', ')}${data.keptChanged.length > 3 ? '…' : ''} porque lo cambiaron después` : '',
        data.keptNew?.length ? `${data.keptNew.slice(0, 3).join(', ')} ${data.keptNew.length === 1 ? 'queda' : 'quedan'} porque ya se vendió` : '',
      ].filter(Boolean);
      toast.success(`Boleta deshecha.${notes.length ? ` ${notes.join('; ')}.` : ''}`, { duration: 10000 });
      setSelectedPurchase(null);
      loadPurchases();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo deshacer la boleta', { duration: 10000 });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeletePurchase = async (id: string) => {
    if (!window.confirm('¿Estás seguro de eliminar esta compra? El stock asociado será deducido.')) return;
    setIsLoading(true);
    try {
      await api.delete(`/purchases/${id}`);
      toast.success('✅ Compra eliminada correctamente');
      setSelectedPurchase(null);
      loadPurchases();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al eliminar la compra');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteAllPurchases = async () => {
    if (!window.confirm('⚠️ ¿Estás seguro de eliminar TODAS las compras registradas? Esto deducirá el stock de todos los artículos comprados de forma definitiva.')) return;
    setIsLoading(true);
    try {
      await api.delete('/purchases');
      toast.success('✅ Historial de compras vaciado correctamente');
      loadPurchases();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al vaciar historial de compras');
    } finally {
      setIsLoading(false);
    }
  };

  if (reviewIds.length) {
    return <ReviewTabs ids={reviewIds} onClose={closeReview} />;
  }

  if (view === 'new') {
    return <NewPurchaseScreen onBack={() => { handleSetView('list'); setEditingPurchase(null); }} initialPurchase={editingPurchase} />;
  }

  const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const years = Array.from(new Set([new Date().getFullYear(), ...purchases.map((p) => new Date(p.createdAt).getFullYear())])).sort((a, b) => b - a);
  const norm = (t: any) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const inPeriod = (p: any) => {
    const d = new Date(p.createdAt);
    return d.getFullYear() === year && (month === -1 || d.getMonth() === month);
  };
  const matches = (p: any) => {
    const q = norm(query.trim());
    const sq = norm(supplierQuery.trim());
    if (sq && !norm(p.supplier?.name).includes(sq)) return false;
    if (!q) return true;
    return norm(p.supplier?.name).includes(q)
      || norm(p.invoiceNumber).includes(q)
      || (p.items || []).some((it: any) => norm(it.product?.name || it.name || it.productName).includes(q));
  };
  // Las boletas por revisar se ven siempre (aunque sean de otro mes), así ninguna queda escondida
  const inView = purchases.filter((p) => (p.status === 'PENDING' || inPeriod(p)) && matches(p));
  // Lo gastado: solo compras confirmadas del período (las boletas por revisar todavía no son una compra)
  const totalSpent = inView.filter((p) => p.status !== 'PENDING' && p.status !== 'CANCELLED').reduce((sum, p) => sum + p.total, 0);
  const pesos = (n: number) => (Number(n) || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const toReview = purchases.filter((p) => p.status === 'PENDING');
  const shown = inView.filter((p) => filter === 'all' ? true
    : filter === 'review' ? p.status === 'PENDING'
    : filter === 'paid' ? p.status !== 'PENDING' && p.paymentStatus === 'PAID'
    : p.status !== 'PENDING' && p.paymentStatus !== 'PAID');

  const periodName = month === -1 ? `Todo ${year}` : `${MONTHS[month]} ${year}`;
  const buildReport = (): Report => {
    const ok = inView.filter((p) => p.status !== 'PENDING' && p.status !== 'CANCELLED');
    const owed = ok.filter((p) => p.paymentStatus !== 'PAID').reduce((t, p) => t + p.total, 0);
    const bySupplier = new Map<string, { n: number; total: number; owed: number }>();
    for (const p of ok) {
      const k = p.supplier?.name || 'Sin proveedor';
      const c = bySupplier.get(k) || { n: 0, total: 0, owed: 0 };
      c.n++; c.total += p.total; if (p.paymentStatus !== 'PAID') c.owed += p.total;
      bySupplier.set(k, c);
    }
    const byProduct = new Map<string, { name: string; qty: number; total: number }>();
    for (const p of ok) for (const it of p.items || []) {
      const c = byProduct.get(it.productId || it.productName) || { name: it.productName, qty: 0, total: 0 };
      c.qty += Number(it.quantity) || 0; c.total += Number(it.total) || 0;
      byProduct.set(it.productId || it.productName, c);
    }
    const filterName = { all: '', review: 'Por revisar', paid: 'Pagadas', owed: 'Con deuda' }[filter];
    const status = (p: any) => p.status === 'PENDING' ? 'Por revisar' : p.status === 'CANCELLED' ? 'Anulada' : p.paymentStatus === 'PAID' ? 'Pagada' : 'A deber';
    const list = [...shown].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
    return {
      title: 'Compras a proveedores',
      subtitle: [periodName, filterName, query.trim() && `Búsqueda: "${query.trim()}"`].filter(Boolean).join(' · '),
      fileName: `Compras ${periodName}`,
      summary: [
        { label: 'Gastado en compras', value: totalSpent, type: 'money' },
        { label: 'Compras confirmadas', value: ok.length, type: 'int' },
        { label: 'Pagado', value: totalSpent - owed, type: 'money', tone: 'good' },
        { label: 'A deber', value: owed, type: 'money', tone: owed > 0 ? 'bad' : undefined },
        ...(toReview.length ? [{ label: 'Boletas por revisar', value: toReview.length, type: 'int' as const, tone: 'warn' as const }] : []),
      ],
      tables: [
        {
          title: 'Compras',
          columns: [{ header: 'Fecha', type: 'date' }, { header: 'Proveedor' }, { header: 'Factura' }, { header: 'Estado' }, { header: 'Productos', type: 'int' }, { header: 'Total', type: 'money' }],
          rows: list.map((p) => [p.createdAt, p.supplier?.name || '', p.invoiceNumber || '', status(p), p.items?.length ?? null, p.total]),
          totals: ['Total', '', '', '', null, list.filter((p) => p.status !== 'PENDING' && p.status !== 'CANCELLED').reduce((t, p) => t + p.total, 0)],
          emptyText: 'No hay compras para mostrar',
        },
        {
          title: 'Por proveedor',
          columns: [{ header: 'Proveedor' }, { header: 'Compras', type: 'int' }, { header: 'Total', type: 'money' }, { header: 'A deber', type: 'money' }, { header: '% del gasto', type: 'percent' }],
          rows: [...bySupplier.entries()].sort((a, b) => b[1].total - a[1].total).map(([k, v]) => [k, v.n, v.total, v.owed, totalSpent > 0 ? (v.total / totalSpent) * 100 : 0]),
          totals: ['Total', ok.length, totalSpent, owed, 100],
          emptyText: 'Sin compras confirmadas',
        },
        ...(byProduct.size ? [{
          title: 'Productos comprados',
          columns: [{ header: 'Producto' }, { header: 'Cantidad', type: 'number' as const }, { header: 'Total', type: 'money' as const }, { header: 'Costo promedio', type: 'money' as const }],
          rows: [...byProduct.values()].sort((a, b) => b.total - a.total).map((x) => [x.name, x.qty, x.total, x.qty ? x.total / x.qty : null]),
        }] : []),
      ],
      notes: ['Las boletas por revisar y las anuladas no suman en lo gastado.'],
    };
  };

  return (
    <div className="h-full flex flex-col gap-4 p-2 overflow-y-auto custom-scrollbar">
      {/* Encabezado, filtros y lista (etapa 2 del rediseño: piezas comunes) */}
      <PageHeader
        className="px-1"
        title="Compras"
        description={<>Lo que les compraste a tus proveedores<span className="hidden bajo:inline text-emerald-700 font-medium"> · Escáner listo</span></>}
        actions={<>
          <div className="w-64">
            <Input icon={Search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Proveedor, factura o producto" aria-label="Buscar compras" title="Buscá por proveedor, número de factura o producto" />
          </div>
          <ExportButtons build={buildReport} disabled={isLoading} />
        </>}
      />

      {/* Cargar la boleta: por WhatsApp (lo más fácil) o desde la PC */}
      <InvoiceScanCard startClosed={window.matchMedia('(min-width: 1024px) and (max-height: 720px)').matches /* notebook chica: en un renglón */} onUploadPc={() => { requestInvoiceScan(); handleSetView('new'); }} />

      <OwedGoods refreshKey={purchases} onChanged={() => loadPurchases(true)} className="shrink-0" />

      {/* El lector está listo (sin titileo: nada que corra todo el tiempo) */}
      <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/20 px-4 py-2.5 rounded-2xl flex bajo:hidden items-center gap-3">
         <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
         <Scan className="size-4 text-emerald-600 shrink-0" />
         <p className="text-cuerpo font-semibold text-emerald-800 dark:text-emerald-300">
           Escáner listo: escaneá un producto para empezar una compra rápida
         </p>
      </div>

      {/* Período, lo gastado y acciones */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <div className="sm:w-[170px] shrink-0">
            <Select value={month} onChange={(e) => setMonth(Number(e.target.value))} aria-label="Mes">
              <option value={-1}>Todos los meses</option>
              {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
            </Select>
          </div>
          <div className="sm:w-[104px] shrink-0">
            <Select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Año">
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
          </div>
          <div className="h-campo px-4 bg-slate-50 dark:bg-slate-800 rounded-xl flex items-center justify-between sm:justify-start gap-2">
             <span className="text-chico font-semibold text-slate-500">Gastado</span>
             <Money value={totalSpent} className="text-grande font-bold text-slate-900 dark:text-white" />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center sm:flex-wrap gap-2 min-w-0 lg:justify-end">
          <div className="w-full sm:w-60 bajo:!w-44">
            <Input icon={Search} value={supplierQuery} onChange={(e) => setSupplierQuery(e.target.value)} placeholder="Buscar proveedor…" aria-label="Buscar proveedor" />
          </div>
          <Button icon={Sparkles} onClick={() => setShowSuggestedReplenishment(true)} title="Calcular faltantes de stock mínimo y armar pedidos a proveedores">Pedido sugerido</Button>
          <Button variant="principal" icon={Plus} onClick={() => handleSetView('new')}>{hasDraft ? 'Seguir compra a medio cargar' : 'Nueva compra'}</Button>
          {purchases.length > 0 && (
            <Button variant="discreto" icon={X} onClick={handleDeleteAllPurchases} className="!text-red-600 hover:!bg-red-50">Borrar todas</Button>
          )}
        </div>
      </div>

      {/* Historial de compras */}
      <div className="flex-1 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            options={[
              { id: 'all', label: 'Todas' },
              { id: 'review', label: toReview.length ? `Por revisar (${toReview.length})` : 'Por revisar' },
              { id: 'paid', label: 'Pagadas' },
              { id: 'owed', label: 'Con deuda' },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as typeof filter)}
          />
          {toReview.length > 0 && (
            <Button icon={Edit} onClick={() => setReviewIds([...toReview].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)).map((p) => p.id))} className="!h-9 !bg-amber-500 hover:!bg-amber-600 !text-white !border-transparent">
              Revisar {toReview.length === 1 ? 'la boleta' : `las ${toReview.length} boletas`}
            </Button>
          )}
        </div>

        {isLoading && purchases.length === 0 ? (
          <SkeletonTable rows={6} cols={6} />
        ) : shown.length > 0 ? (
          <Table className="shrink-0">
            <thead>
              <tr>
                <Th>Fecha</Th>
                <Th>Proveedor</Th>
                <Th>Factura</Th>
                <Th align="center">Estado</Th>
                <Th align="right">Total</Th>
                <Th align="right"><span className="sr-only">Acciones</span></Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <Tr key={p.id} onClick={() => setSelectedPurchase(p)}>
                  <Td className="text-slate-500">{new Date(p.createdAt).toLocaleDateString('es-AR')}</Td>
                  <Td className="font-semibold text-slate-900 dark:text-white">{p.supplier.name}</Td>
                  <Td>
                    <span className="inline-flex items-center gap-1.5">{p.invoiceNumber || <span className="text-slate-300">—</span>}<FiscalBadge fiscal={p.fiscal} /></span>
                  </Td>
                  <Td align="center">
                    {/* Por revisar todavía no es una compra: no está pagada ni se debe */}
                    {p.status === 'PENDING' ? <StatusChip estado="porRevisar" />
                      : p.status === 'CANCELLED' ? <StatusChip estado="anulado" texto="Anulada" />
                      : p.paymentStatus === 'PAID' ? <StatusChip estado="pagado" texto="Pagada" />
                      : <StatusChip estado="conDeuda" texto="A deber" />}
                  </Td>
                  <Td align="right"><Money value={p.total} className="font-bold text-slate-900 dark:text-white" /></Td>
                  <Td align="right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {p.status === 'PENDING' && (
                        <Button variant="principal" icon={Edit} onClick={() => setReviewIds([p.id])} title="Revisar y confirmar la boleta" className="!h-8 !px-3">Revisar</Button>
                      )}
                      {p.status !== 'PENDING' && p.items?.length > 0 && (
                        <IconButton icon={Barcode} label="Imprimir etiquetas con código de barras de esta compra" onClick={() => setLabelsPurchase(p)} />
                      )}
                      <IconButton icon={X} label="Borrar compra" onClick={() => handleDeletePurchase(p.id)} className="hover:!text-red-600 hover:!bg-red-50" />
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
            <EmptyState dibujo="lista" title={filter === 'review' ? 'No hay boletas para revisar' : 'No hay compras para mostrar'} description={filter === 'review' ? 'Las boletas que mandás por WhatsApp o subís desde la PC aparecen acá para revisarlas.' : 'Cargá una compra con la boleta o a mano para sumar el stock y anotar lo que debés.'} />
          </div>
        )}
      </div>

      {/* Purchases Detail Modal */}
      <AnimatePresence>
        {selectedPurchase && (
          <motion.div 
            key="purchase-details-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelectedPurchase(null)}
            className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.98, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.98, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl border border-slate-400 overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-300 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-500 flex items-center justify-center">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Detalles de Compra</h3>
                    <p className="text-nota font-bold text-slate-600 uppercase tracking-widest mt-0.5">ID: #{selectedPurchase.id?.substring(0, 8).toUpperCase()}</p>
                  </div>
                </div>
                <button onClick={() => setSelectedPurchase(null)} className="p-2 hover:bg-slate-100 rounded-lg text-slate-600 hover:text-rose-500 transition-all">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
                {/* Meta details cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="bg-slate-50 border border-slate-300 p-4 rounded-xl">
                    <span className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1">Fecha</span>
                    <span className="text-xs font-bold text-slate-800">{new Date(selectedPurchase.createdAt).toLocaleString('es-AR')}</span>
                  </div>
                  <div className="bg-slate-50 border border-slate-300 p-4 rounded-xl">
                    <span className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1">Proveedor</span>
                    <span className="text-xs font-extrabold text-slate-800 uppercase truncate block">{selectedPurchase.supplier?.name}</span>
                  </div>
                  <div className="bg-slate-50 border border-slate-300 p-4 rounded-xl">
                    <span className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1">Factura</span>
                    <span className="text-xs font-bold text-slate-800">{selectedPurchase.invoiceNumber || '---'}</span>
                  </div>
                  <div className="bg-slate-50 border border-slate-300 p-4 rounded-xl">
                    <span className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1">Operador</span>
                    <span className="text-xs font-bold text-slate-800">{selectedPurchase.user?.fullName || '---'}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-slate-50 border border-slate-300 p-4 rounded-xl flex items-center justify-between">
                    <div>
                      <span className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1">Estado de Pago</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-nota font-extrabold uppercase tracking-widest inline-block ${selectedPurchase.paymentStatus === 'PAID' ? 'bg-emerald-100 text-emerald-600 border border-emerald-200' : 'bg-rose-100 text-rose-600 border border-rose-200'}`}>
                        {selectedPurchase.paymentStatus === 'PAID' ? 'Pagada' : 'A Deber'}
                      </span>
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-300 p-4 rounded-xl flex items-center justify-between">
                    <div>
                      <span className="text-nota font-bold text-slate-600 uppercase tracking-wider block mb-1">Forma de Pago</span>
                      <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">{selectedPurchase.paymentMethod || 'No especificada'}</span>
                    </div>
                  </div>
                </div>

                <FiscalSummary fiscal={selectedPurchase.fiscal} />

                {/* Items Table */}
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                    <Box className="w-4 h-4 text-rose-500" /> Artículos Detallados
                  </h4>
                  <div className="bg-white rounded-xl border border-slate-400 overflow-hidden">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 border-b border-slate-300">
                        <tr>
                          <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-wider">Producto</th>
                          <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-wider text-center">Cantidad</th>
                          <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-wider text-right">Costo Unit.</th>
                          <th className="px-4 py-3 text-nota font-bold text-slate-600 uppercase tracking-wider text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedPurchase.items?.map((item: any, idx: number) => (
                          <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                            <td className="px-4 py-3 text-xs font-bold text-slate-700">{item.productName || 'Producto'}</td>
                            <td className="px-4 py-3 text-xs font-bold text-slate-800 text-center">{item.quantity}</td>
                            <td className="px-4 py-3 text-xs font-semibold text-slate-700 text-right">$ {pesos(item.cost)}</td>
                            <td className="px-4 py-3 text-xs font-bold text-slate-800 text-right">$ {pesos(item.cost * item.quantity)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Notes */}
                {selectedPurchase.notes && (
                  <div className="bg-amber-50/50 border border-amber-200/60 p-4 rounded-xl">
                    <span className="text-nota font-bold text-amber-700 uppercase tracking-wider block mb-1">Notas</span>
                    <p className="text-xs font-medium text-slate-600 italic">"{selectedPurchase.notes}"</p>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-300 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-4 shrink-0">
                <div className="flex flex-wrap gap-2">
                  {selectedPurchase.canUndo && canManage && (
                    <button
                      onClick={() => handleUndoPurchase(selectedPurchase.id)}
                      title="Saca el stock que sumó y vuelve costos y precios a como estaban"
                      className="bg-slate-800 hover:bg-slate-900 text-white px-4 py-2 rounded-xl text-nota font-bold uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      Deshacer boleta
                    </button>
                  )}
                  <button
                    onClick={() => handleRestorePurchase(selectedPurchase.id)}
                    className="bg-rose-600 hover:bg-rose-750 text-white px-4 py-2 rounded-xl text-nota font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Restaurar Compra
                  </button>
                  <button 
                    onClick={() => handleDeletePurchase(selectedPurchase.id)}
                    className="bg-rose-50 hover:bg-rose-100 text-rose-600 px-4 py-2 rounded-xl border border-rose-200 text-nota font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Eliminar Boleta
                  </button>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-3">
                  <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">Total de la Compra</span>
                  <span className="text-2xl font-extrabold text-rose-600 tracking-tighter">$ {pesos(selectedPurchase.total)}</span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {showSuggestedReplenishment && (
        <SuggestedReplenishmentModal
          onClose={() => setShowSuggestedReplenishment(false)}
        />
      )}

      {labelsPurchase && (
        <BarcodeLabelModal
          title={`Etiquetas de la compra a ${labelsPurchase.supplier?.name || 'proveedor'}`}
          initialItems={labelsPurchase.items.map((it: any) => ({ productId: it.productId, quantity: it.quantity, buyFormat: it.buyFormat }))}
          onClose={() => setLabelsPurchase(null)}
        />
      )}
    </div>
  );
}
