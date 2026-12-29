import { useState, useEffect } from 'react';
import { FiscalBadge } from '../products/FiscalBadge';
import CashSourcePicker, { CashSource, isCashMethod, CASH_SOURCE_MISSING } from '../common/CashSourcePicker';
import { 
  Truck, 
  Search, 
  Plus, 
  ChevronDown, 
  ChevronLeft,
  Phone,
  Mail,
  AlertCircle,
  CheckCircle2,
  Calendar,
  Wallet,
  Trash2,
  X,
  Save,
  RefreshCw,
  FileText,
  DollarSign,
  FileSpreadsheet,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import ContactImportModal from '../clients/ContactImportModal';
import { useOwnerAccess } from '../../utils/managerAccess';
import api from '../../services/api';
import { toast } from 'react-hot-toast';
import { undoable } from '../../utils/undo';
import { useConfirm } from '../common/ConfirmDialog';
import ExportButtons from '../common/ExportButtons';
import type { Report } from '../../utils/report';
import { PageHeader, StatCard, Panel } from '../ui/Page';
import { Input, Select, TextArea, Field as UiField, fieldClasses } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { Table, Th, Tr, Td } from '../ui/Table';
import { Chip } from '../ui/StatusChip';
import { SkeletonList } from '../ui/Skeleton';
import { Money } from '../ui/Money';
import { EmptyState } from '../ui/EmptyState';
import { Link } from 'react-router-dom';
import { Button, IconButton, buttonClasses } from '../ui/Button';
import MoneyField from '../ui/MoneyField';
import { PayAccountHint } from '../pos/PayAccountsPanel';

/** Vencimiento de lo que se le debe (según el plazo de pago del proveedor) */
function DueNote({ s }: { s: any }) {
  const money = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`;
  if (s?.overdue > 0) return <p className="text-chico font-semibold text-rose-600">Vencido: {money(s.overdue)}</p>;
  if (s?.dueSoon > 0) return <p className="text-chico font-semibold text-amber-600">Vence en estos días: {money(s.dueSoon)}</p>;
  if (s?.nextDueAt) return <p className="text-chico text-slate-500">Próximo vencimiento: {new Date(s.nextDueAt).toLocaleDateString('es-AR')}</p>;
  if (s?.debt > 0 && (s?.paymentDays === null || s?.paymentDays === undefined)) return <p className="text-chico text-slate-400">Cargá el plazo de pago para ver cuándo vence</p>;
  return null;
}

/** CUIT (para reconocerlo en las boletas) y plazo de pago (avisa antes de que venza) */
function SupplierTerms({ supplier, onSaved }: { supplier: any; onSaved: () => void }) {
  const [cuit, setCuit] = useState(supplier.cuit || '');
  const [days, setDays] = useState(supplier.paymentDays ?? '');
  useEffect(() => { setCuit(supplier.cuit || ''); setDays(supplier.paymentDays ?? ''); }, [supplier.id, supplier.cuit, supplier.paymentDays]);
  const save = async (patch: any) => {
    try { await api.patch(`/suppliers/${supplier.id}`, patch); onSaved(); }
    catch (err: any) { toast.error(err?.response?.data?.message || 'No se pudo guardar'); }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] font-bold text-slate-600">
      <label className="flex items-center gap-1.5">CUIT
        <input value={cuit} onChange={(e) => setCuit(e.target.value)} onBlur={() => cuit !== (supplier.cuit || '') && save({ cuit })} placeholder="30-12345678-9"
          className="w-32 h-7 px-2 rounded-lg border border-slate-300 bg-white text-[11.5px] outline-none focus:border-rose-500" />
      </label>
      <label className="flex items-center gap-1.5">Plazo de pago
        <input type="number" min={0} value={days} onChange={(e) => setDays(e.target.value)} onBlur={() => String(days) !== String(supplier.paymentDays ?? '') && save({ paymentDays: days })} placeholder="—"
          className="w-16 h-7 px-2 rounded-lg border border-slate-300 bg-white text-[11.5px] outline-none focus:border-rose-500" /> días
      </label>
    </div>
  );
}

export default function SuppliersScreen() {
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const isOwner = useOwnerAccess();
  const [showImport, setShowImport] = useState(false);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState<any>(null);
  const [search, setSearch] = useState('');
  
  const [filterType, setFilterType] = useState<'day' | 'week' | 'month' | 'custom'>('month');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  
  const [formData, setFormData] = useState({
    name: '',
    contact: '',
    phone: '',
    email: '',
    cuit: '',
    paymentDays: ''
  });

  const [cashSource, setCashSource] = useState<CashSource | null>(null);
  const [paymentData, setPaymentData] = useState({
    amount: 0,
    method: 'Efectivo',
    reference: '',
    notes: ''
  });

  useEffect(() => {
    loadData();
  }, [filterType, startDate, endDate]);

  // Pagos del proveedor elegido (van en "Movimientos de cuenta", con Anular)
  const [confirmBox, confirmDialog] = useConfirm();
  const [payments, setPayments] = useState<any[]>([]);
  const [paymentsTick, setPaymentsTick] = useState(0);
  useEffect(() => {
    if (!selectedSupplier?.id) { setPayments([]); return; }
    let alive = true;
    api.get(`/suppliers/${selectedSupplier.id}/payments`).then((r) => { if (alive) setPayments(Array.isArray(r.data) ? r.data : []); }).catch(() => { if (alive) setPayments([]); });
    return () => { alive = false; };
  }, [selectedSupplier?.id, paymentsTick]);

  const cancelPayment = async (p: any) => {
    if (!selectedSupplier) return;
    const fromCash = !!p.cashMovementId;
    const ok = await confirmBox({
      title: '¿Anular este pago?',
      message: `$ ${Math.round(p.amount).toLocaleString('es-AR')} a ${selectedSupplier.name}. Lo que le debés vuelve a subir${fromCash ? ' y se borra la salida de plata de la caja' : ''}.`,
      confirmLabel: 'Anular pago',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/suppliers/${selectedSupplier.id}/payments/${p.id}`);
      toast.success('Pago anulado');
      setPaymentsTick((n) => n + 1);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'No se pudo anular el pago');
    }
  };

  const getFilterParams = () => {
    const params: any = {};
    const now = new Date();
    
    if (filterType === 'day') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      params.startDate = start.toISOString();
      params.endDate = end.toISOString();
    } else if (filterType === 'week') {
      const start = new Date();
      start.setDate(now.getDate() - 7);
      start.setHours(0, 0, 0, 0);
      params.startDate = start.toISOString();
      params.endDate = now.toISOString();
    } else if (filterType === 'month') {
      const start = new Date();
      start.setDate(now.getDate() - 30);
      start.setHours(0, 0, 0, 0);
      params.startDate = start.toISOString();
      params.endDate = now.toISOString();
    } else if (filterType === 'custom') {
      if (startDate) {
        const start = new Date(startDate);
        start.setHours(0, 0, 0, 0);
        params.startDate = start.toISOString();
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        params.endDate = end.toISOString();
      }
    }
    return params;
  };

  const loadData = async () => {
    setIsLoading(true);
    try {
      const params = getFilterParams();
      const [supps, purchs] = await Promise.all([
        api.get('/suppliers', { params }),
        api.get('/purchases')
      ]);
      setSuppliers(supps.data);
      setPurchases(purchs.data);
      
      if (selectedSupplier) {
        const updatedSelected = supps.data.find((s: any) => s.id === selectedSupplier.id);
        if (updatedSelected) {
          setSelectedSupplier(updatedSelected);
        }
      }
    } catch (err: any) {
      if (err.response?.status === 401) {
         toast.error('Sesión expirada. Por favor, inicia sesión de nuevo.');
      } else {
         toast.error('Error al cargar datos de proveedores');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/suppliers', formData);
      setShowModal(false);
      setFormData({ name: '', contact: '', phone: '', email: '', cuit: '', paymentDays: '' });
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Error al crear proveedor. Verifica los campos.');
    }
  };

  const handlePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier) return;
    if (isCashMethod(paymentData.method) && !cashSource) return toast.error(CASH_SOURCE_MISSING);
    try {
      await api.post(`/suppliers/${selectedSupplier.id}/payments`, { ...paymentData, cashSource: isCashMethod(paymentData.method) ? cashSource : null });
      toast.success('Pago registrado correctamente');
      setPaymentsTick((n) => n + 1);
      setShowPaymentModal(false);
      setPaymentData({ amount: 0, method: 'Efectivo', reference: '', notes: '' });
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Error al registrar el pago');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Seguro que deseas eliminar este proveedor? Se borrarán sus datos asociados.')) return;
    if (selectedSupplier?.id === id) setSelectedSupplier(null);
    undoable({
      message: 'Proveedor borrado',
      hide: () => setSuppliers((list: any[]) => list.filter((s) => s.id !== id)),
      run: async () => { await api.delete(`/suppliers/${id}`); loadData(); },
      onUndo: () => loadData(),
      onError: () => { loadData(); toast.error('No se pudo eliminar el proveedor'); },
    });
  };

  // Lo que se le debe: compras a cuenta menos los pagos (lo calcula el servidor, ver SuppliersService.debts)
  const calculateDebt = (supplierId: string) => {
    const s = suppliers.find((x) => x.id === supplierId);
    if (s && typeof s.debt === 'number') return s.debt;
    return purchases
      .filter(p => p.supplierId === supplierId && p.paymentStatus === 'OWED' && p.status !== 'CANCELLED' && p.status !== 'PENDING')
      .reduce((sum, p) => sum + p.total, 0);
  };

  const totalDebt = suppliers.reduce((sum, s) => sum + calculateDebt(s.id), 0);
  const upToDateCount = suppliers.filter(s => calculateDebt(s.id) === 0).length;
  // A favor: proveedores a los que se les pagó de más (deuda negativa)
  const inFavor = suppliers.map(s => calculateDebt(s.id)).filter(d => d < 0);
  const inFavorTotal = -inFavor.reduce((a, d) => a + d, 0);
  const debtors = suppliers.filter(s => calculateDebt(s.id) > 0).length;

  const overdueTotal = suppliers.reduce((sum, s) => sum + (Number(s.overdue) || 0), 0);
  const overdueCount = suppliers.filter((s) => Number(s.overdue) > 0).length;
  const dueSoonTotal = suppliers.reduce((sum, s) => sum + (Number(s.dueSoon) || 0), 0);

  // Mayor deuda primero (lo que dice el orden de la lista)
  const filteredSuppliers = suppliers.filter(s => 
    s.name.toLowerCase().includes(search.toLowerCase()) ||
    s.email?.toLowerCase().includes(search.toLowerCase()) ||
    s.phone?.includes(search)
  ).sort((a, b) => calculateDebt(b.id) - calculateDebt(a.id) || a.name.localeCompare(b.name));

  /** Proveedores con su deuda, vencimientos y lo vendido de su mercadería en el período, en Excel o PDF */
  const buildReport = (): Report => {
    const PERIOD: Record<string, string> = { day: 'Hoy', week: 'Últimos 7 días', month: 'Últimos 30 días', custom: startDate || endDate ? `${startDate ? new Date(`${startDate}T12:00:00`).toLocaleDateString('es-AR') : '…'} al ${endDate ? new Date(`${endDate}T12:00:00`).toLocaleDateString('es-AR') : 'hoy'}` : 'Todo' };
    const list = filteredSuppliers;
    return {
      title: 'Proveedores',
      subtitle: [`Saldos al ${new Date().toLocaleDateString('es-AR')}`, `Ventas de su mercadería: ${PERIOD[filterType]}`, search && `Búsqueda: "${search}"`].filter(Boolean).join(' · '),
      fileName: `Proveedores ${new Date().toLocaleDateString('es-AR').replace(/\//g, '-')}`,
      orientation: 'landscape',
      summary: [
        { label: 'Deuda total', value: totalDebt, type: 'money', tone: totalDebt > 0 ? 'bad' : 'good' },
        { label: 'Vencido', value: overdueTotal, type: 'money', tone: overdueTotal > 0 ? 'bad' : undefined },
        { label: 'Vence en estos días', value: dueSoonTotal, type: 'money', tone: dueSoonTotal > 0 ? 'warn' : undefined },
        { label: 'Proveedores con deuda', value: suppliers.length - upToDateCount, type: 'int' },
        { label: 'Al día', value: upToDateCount, type: 'int', tone: 'good' },
      ],
      tables: [{
        title: 'Proveedores',
        columns: [{ header: 'Proveedor' }, { header: 'CUIT' }, { header: 'Contacto' }, { header: 'Teléfono' }, { header: 'Plazo (días)', type: 'int' }, { header: 'Deuda', type: 'money' }, { header: 'Vencido', type: 'money' }, { header: 'Próximo vencimiento', type: 'date' }, { header: 'Unidades vendidas', type: 'number' }, { header: 'Vendido', type: 'money' }, { header: 'Ganancia', type: 'money' }],
        rows: list.map((x) => [x.name, x.cuit || '', x.contact || '', x.phone || '', x.paymentDays ?? null, calculateDebt(x.id), Number(x.overdue) || null, x.nextDueAt || null, x.stats?.productsSold || 0, x.stats?.totalSales || 0, x.stats?.netProfit || 0]),
        totals: ['Total', '', '', '', null, list.reduce((t, x) => t + calculateDebt(x.id), 0), list.reduce((t, x) => t + (Number(x.overdue) || 0), 0), null, list.reduce((t, x) => t + (x.stats?.productsSold || 0), 0), list.reduce((t, x) => t + (x.stats?.totalSales || 0), 0), list.reduce((t, x) => t + (x.stats?.netProfit || 0), 0)],
        emptyText: 'No hay proveedores cargados',
      }],
      notes: ['La deuda son las compras a cuenta menos los pagos. La ganancia usa el costo actual de cada producto.'],
    };
  };

  return (
    <div className="h-full flex flex-col gap-4 p-2 md:p-6 overflow-y-auto custom-scrollbar">
      {confirmDialog}
      <PageHeader
        className="px-2"
        title="Proveedores"
        description="Los que te venden mercadería, lo que les compraste y lo que les debés"
        actions={<>
          <ExportButtons build={buildReport} disabled={isLoading} />
          {isOwner && (
            <Button variant="secundario" icon={FileSpreadsheet} onClick={() => setShowImport(true)} title="Importar proveedores desde una planilla de Excel">Importar</Button>
          )}
          <Button variant="principal" icon={Plus} onClick={() => setShowModal(true)}>Nuevo</Button>
          <Button
            variant="secundario"
            icon={Wallet}
            onClick={() => {
              if (!selectedSupplier) return toast.error('Elegí un proveedor para registrar el pago');
              setShowPaymentModal(true);
            }}
          >
            Registrar pago
          </Button>
        </>}
      />
      {showImport && <ContactImportModal kind="suppliers" onClose={() => setShowImport(false)} onDone={() => { void loadData(); }} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Deuda total" value={<Money value={totalDebt} />} valueTone={totalDebt > 0 ? 'danger' : 'neutral'} hint={`${debtors} ${debtors === 1 ? 'proveedor' : 'proveedores'} con deuda`} icon={AlertCircle} tone="danger" />
        <StatCard label="Vencido" value={<Money value={overdueTotal} />} valueTone={overdueTotal > 0 ? 'warning' : 'neutral'} hint={overdueTotal > 0 ? `${overdueCount} ${overdueCount === 1 ? 'proveedor' : 'proveedores'}` : dueSoonTotal > 0 ? `Vence pronto: $ ${dueSoonTotal.toLocaleString('es-AR')}` : 'Nada vencido'} icon={Wallet} tone="warning" />
        <StatCard label="Al día" value={upToDateCount.toLocaleString('es-AR')} hint="Sin deudas" icon={CheckCircle2} tone="brand" />
        <StatCard label="Activos" value={suppliers.length.toLocaleString('es-AR')} hint="Proveedores cargados" icon={Truck} />
      </div>

      {/* Lista y detalle (etapa 2 del rediseño: piezas comunes) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 flex-1 flex flex-col overflow-hidden min-h-[500px]">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col xl:flex-row gap-3 items-stretch xl:items-center justify-between">
          <div className="w-full sm:w-80">
            <Input icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre, email o teléfono…" aria-label="Buscar proveedor" />
          </div>
          <div className="flex flex-wrap items-center gap-2 justify-between xl:justify-end">
            <span className="text-chico text-slate-500 mr-1">Ordenados por mayor deuda</span>
            <div className="w-[200px] shrink-0"><Select value={filterType} onChange={(e) => setFilterType(e.target.value as any)} aria-label="Período" className="!h-9">
              <option value="day">Hoy</option>
              <option value="week">Últimos 7 días</option>
              <option value="month">Últimos 30 días</option>
              <option value="custom">Período personalizado</option>
            </Select></div>
            {filterType === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={fieldClasses(false, '!h-9 !w-auto px-2')} aria-label="Desde" />
                <span className="text-slate-400 text-chico">a</span>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={fieldClasses(false, '!h-9 !w-auto px-2')} aria-label="Hasta" />
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 flex overflow-hidden">
           {/* Izquierda: la lista */}
           <div className={`${selectedSupplier ? 'hidden lg:block' : 'w-full'} lg:w-1/3 border-r border-slate-100 dark:border-slate-800 overflow-y-auto custom-scrollbar`}>
              {isLoading ? (
                <SkeletonList rows={6} foto={false} className="p-4" />
              ) : filteredSuppliers.length > 0 ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSuppliers.map(s => {
                    const debt = calculateDebt(s.id);
                    const isSelected = selectedSupplier?.id === s.id;
                    return (
                      <div
                        key={s.id}
                        onClick={() => setSelectedSupplier(s)}
                        className={`pl-4 pr-12 py-3.5 cursor-pointer transition-colors duration-fast group relative ${isSelected ? 'bg-rose-50 dark:bg-rose-500/10 shadow-[inset_3px_0_0_theme(colors.rose.600)]' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">{s.name}</p>
                          {debt > 0 ? <Chip tono="rojo">Con deuda</Chip> : debt < 0 ? <Chip tono="esmeralda">A favor</Chip> : <Chip tono="gris">Al día</Chip>}
                        </div>
                        <div className="flex items-center justify-between gap-3 mt-1">
                          <p className="text-chico text-slate-500 truncate flex items-center gap-1.5">
                            <Phone className="size-3 shrink-0" /> {s.phone || 'Sin teléfono'}
                            {s.email && <><span className="size-1 rounded-full bg-slate-300 shrink-0" /><Mail className="size-3 shrink-0" /> <span className="truncate">{s.email}</span></>}
                          </p>
                          <Money value={debt} negativoRojo={false} className={`font-semibold ${debt > 0 ? 'text-slate-900 dark:text-white' : 'text-slate-400'}`} />
                        </div>
                        <IconButton
                          icon={Trash2}
                          label="Borrar proveedor"
                          onClick={(e) => { e.stopPropagation(); handleDelete(s.id); }}
                          className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        />
                      </div>
                    );
                  })}
                </div>
              ) : suppliers.length > 0 ? (
                <EmptyState compacto dibujo="busqueda" title="Ningún proveedor con esa búsqueda" description="Probá con otro nombre, email o teléfono." actionLabel="Ver todos" onAction={() => setSearch('')} className="h-full" />
              ) : (
                <EmptyState compacto dibujo="proveedores" title="Todavía no cargaste proveedores" description="Cargalos para anotar compras y ver cuánto les debés." actionLabel="Agregar proveedor" actionIcon={Plus} onAction={() => setShowModal(true)} className="h-full" />
              )}
           </div>

           {/* Derecha: el proveedor elegido */}
           <div className={`${!selectedSupplier ? 'hidden lg:block' : 'flex-1'} overflow-y-auto custom-scrollbar p-4 md:p-6`}>
              {selectedSupplier ? (
                <div className="space-y-5">
                   <div className="flex flex-col sm:flex-row gap-4 items-stretch sm:items-center justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        <IconButton icon={ChevronLeft} label="Volver a la lista" variant="secundario" onClick={() => setSelectedSupplier(null)} className="lg:hidden" />
                        <div className="size-12 rounded-2xl bg-rose-600 flex items-center justify-center text-white text-xl font-bold shrink-0">
                           {selectedSupplier.name[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                           <h3 className="text-titulo font-bold text-slate-900 dark:text-white leading-tight truncate">{selectedSupplier.name}</h3>
                           <p className="text-chico text-slate-500">{selectedSupplier.contact || 'Sin contacto'}</p>
                           <SupplierTerms supplier={selectedSupplier} onSaved={loadData} />
                        </div>
                      </div>
                      <div className="flex gap-2">
                         {selectedSupplier.phone && <a href={`tel:${selectedSupplier.phone}`} className={buttonClasses('secundario', 'normal', '!px-0 size-9')} aria-label="Llamar" title="Llamar"><Phone className="size-4" /></a>}
                         {selectedSupplier.email && <a href={`mailto:${selectedSupplier.email}`} className={buttonClasses('secundario', 'normal', '!px-0 size-9')} aria-label="Mandar un email" title="Mandar un email"><Mail className="size-4" /></a>}
                      </div>
                   </div>

                   <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <StatCard
                        label="Saldo pendiente"
                        value={<Money value={calculateDebt(selectedSupplier.id)} negativoRojo={false} />}
                        valueTone={calculateDebt(selectedSupplier.id) > 0 ? 'danger' : 'neutral'}
                        hint={<DueNote s={selectedSupplier} />}
                        icon={Wallet}
                        tone="danger"
                      />
                      <StatCard
                        label="Última compra"
                        value={purchases.filter(p => p.supplierId === selectedSupplier.id).length > 0
                          ? new Date(Math.max(...purchases.filter(p => p.supplierId === selectedSupplier.id).map(p => new Date(p.createdAt).getTime()))).toLocaleDateString('es-AR')
                          : 'Sin compras'}
                        icon={Calendar}
                      />
                   </div>

                   <Panel title="Rendimiento de sus productos" icon={DollarSign} action={<Link to={`/reports?proveedor=${selectedSupplier.id}`} className={buttonClasses('secundario', 'normal', 'max-md:hidden')}>Ver producto por producto</Link>}>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                         <div>
                            <p className="text-chico text-slate-500">Unidades vendidas</p>
                            <p className="text-titulo font-bold text-slate-900 dark:text-white tabular-nums">{(selectedSupplier.stats?.productsSold || 0).toLocaleString('es-AR')}</p>
                         </div>
                         <div>
                            <p className="text-chico text-slate-500">Total facturado</p>
                            <p className="text-titulo font-bold"><Money value={selectedSupplier.stats?.totalSales || 0} /></p>
                         </div>
                         <div>
                            <p className="text-chico text-slate-500">Ganancia neta</p>
                            <p className="text-titulo font-bold text-emerald-700 dark:text-emerald-400"><Money value={selectedSupplier.stats?.netProfit || 0} /></p>
                         </div>
                      </div>
                   </Panel>

                   <div>
                      <h4 className="text-medio font-semibold text-slate-900 dark:text-white mb-2">Movimientos de cuenta</h4>
                      {(() => {
                        // Compras y pagos juntos, lo más nuevo arriba
                        const rows = [
                          ...purchases.filter(p => p.supplierId === selectedSupplier.id).map((p) => ({ kind: 'buy' as const, at: new Date(p.createdAt).getTime(), p })),
                          ...payments.map((p) => ({ kind: 'pay' as const, at: new Date(p.createdAt).getTime(), p })),
                        ].sort((a, b) => b.at - a.at);
                        if (!rows.length) return (
                          <div className="rounded-2xl border border-slate-200 dark:border-slate-800">
                            <EmptyState compacto dibujo="lista" title="Sin compras a este proveedor" description="Las compras y los pagos que registres aparecen acá." />
                          </div>
                        );
                        return (
                          <Table>
                            <thead><tr><Th>Fecha</Th><Th>Concepto</Th><Th align="right">Monto</Th>{isOwner && <Th />}</tr></thead>
                            <tbody>
                              {rows.map(({ kind, p }) => kind === 'buy' ? (
                                <Tr key={p.id}>
                                  <Td className="text-slate-500">{new Date(p.createdAt).toLocaleDateString('es-AR')}</Td>
                                  <Td><span className="inline-flex items-center gap-1.5">Compra {p.invoiceNumber ? `N.º ${p.invoiceNumber}` : `#${p.id.slice(0, 8)}`}<FiscalBadge fiscal={p.fiscal} /></span></Td>
                                  <Td align="right"><Money value={p.total} className="font-semibold" /></Td>
                                  {isOwner && <Td />}
                                </Tr>
                              ) : (
                                <Tr key={`pay-${p.id}`}>
                                  <Td className="text-slate-500">{new Date(p.createdAt).toLocaleDateString('es-AR')}</Td>
                                  <Td>
                                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">{p.method === 'SALDO' ? 'Saldo anterior' : 'Pago'}</span>
                                    <span className="text-slate-500">{[p.method && p.method !== 'SALDO' ? ` · ${p.method}` : '', p.reference ? ` · ${p.reference}` : ''].join('')}</span>
                                  </Td>
                                  <Td align="right"><Money value={-p.amount} className="font-semibold text-emerald-700 dark:text-emerald-400" negativoRojo={false} /></Td>
                                  {isOwner && (
                                    <Td align="right">
                                      {p.method !== 'SALDO' && (
                                        <button type="button" onClick={() => cancelPayment(p)} className="text-chico font-semibold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer" title="Anular este pago: la deuda vuelve a subir">
                                          Anular
                                        </button>
                                      )}
                                    </Td>
                                  )}
                                </Tr>
                              ))}
                            </tbody>
                          </Table>
                        );
                      })()}
                   </div>
                </div>
              ) : (
                <EmptyState dibujo="lista" title="Elegí un proveedor" description="A la izquierda: acá ves sus compras, sus pagos y lo que le debés." className="h-full" />
              )}
           </div>
        </div>
      </div>

      {/* Nuevo proveedor (etapa 3: ventana común) */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Nuevo proveedor"
        icon={Truck}
        closeOnBackdrop={false}
        confirmLabel="Crear proveedor"
        confirmDisabled={!formData.name.trim()}
        onConfirm={() => handleCreate({ preventDefault() {} } as React.FormEvent)}
      >
        <div className="space-y-4">
          <UiField label="Razón social o nombre">
            <Input autoFocus value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} placeholder="Ej: Distribuidora Coca-Cola S.A." />
          </UiField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <UiField label="Teléfono" optional>
              <Input value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} placeholder="+54 11 ..." />
            </UiField>
            <UiField label="Correo" optional>
              <Input type="email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} placeholder="admin@distribuidora.com" />
            </UiField>
            <UiField label="CUIT" optional>
              <Input value={formData.cuit} onChange={e => setFormData({...formData, cuit: e.target.value})} placeholder="30-12345678-9" />
            </UiField>
            <UiField label="Plazo de pago (días)" optional>
              <Input type="number" min={0} value={formData.paymentDays} onChange={e => setFormData({...formData, paymentDays: e.target.value})} placeholder="Ej: 30" />
            </UiField>
          </div>
          <UiField label="Persona de contacto" optional>
            <Input value={formData.contact} onChange={e => setFormData({...formData, contact: e.target.value})} placeholder="Nombre del vendedor" />
          </UiField>
        </div>
      </Modal>

      {/* Registrar pago (etapa 3: ventana común) */}
      <Modal
        open={showPaymentModal && !!selectedSupplier}
        onClose={() => setShowPaymentModal(false)}
        title="Registrar pago"
        description={selectedSupplier?.name}
        icon={Wallet}
        closeOnBackdrop={false}
        confirmLabel="Confirmar pago"
        confirmVariant="cobrar"
        confirmDisabled={!(Number(paymentData.amount) > 0)}
        onConfirm={() => handlePayment({ preventDefault() {} } as React.FormEvent)}
      >
        <div className="space-y-4">
          <UiField label="Monto a pagar">
            <MoneyField autoFocus value={paymentData.amount} onChange={(n) => setPaymentData({ ...paymentData, amount: n === '' ? 0 : n })} className="!text-grande font-bold" placeholder="0" />
          </UiField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <UiField label="Medio de pago">
              <Select value={paymentData.method} onChange={e => setPaymentData({...paymentData, method: e.target.value})}>
                <option>Efectivo</option>
                <option>Transferencia</option>
                <option>Mercado Pago</option>
                <option>Efectivo Caja</option>
              </Select>
            </UiField>
            <UiField label="Referencia o N° de operación" optional>
              <Input value={paymentData.reference} onChange={e => setPaymentData({...paymentData, reference: e.target.value})} placeholder="Ej: 00012345" />
            </UiField>
          </div>
          {isCashMethod(paymentData.method) ? <CashSourcePicker value={cashSource} onChange={setCashSource} /> : <PayAccountHint method={paymentData.method} amount={Number(paymentData.amount) || 0} />}
          <UiField label="Notas" optional>
            <TextArea value={paymentData.notes} onChange={e => setPaymentData({...paymentData, notes: e.target.value})} placeholder="Descripción opcional" rows={3} />
          </UiField>
        </div>
      </Modal>
    </div>
  );
}
