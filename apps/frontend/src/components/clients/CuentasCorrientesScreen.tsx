import ClientDiscountsEditor from './ClientDiscountsEditor';
import { useState, useEffect } from 'react';
import api from '../../services/api';
import { 
  Users, 
  Search, 
  UserPlus, 
  AlertCircle, 
  TrendingDown, 
  Clock, 
  RefreshCw,
  FileText,
  Filter,
  DollarSign,
  UserCheck,
  X,
  Maximize2,
  Minimize2,
  Trash2,
  Link2,
  MessageCircle,
  Receipt,
  FileSpreadsheet,
  ChevronDown,
  Pencil,
} from 'lucide-react';
import MonthlyInvoiceModal from './MonthlyInvoiceModal';
import ClientAddressesEditor from './ClientAddressesEditor';
import { parseClientAddresses } from './clientAddresses';
import { StatementPreview } from './AccountStatement';
import ZoneNotice from './ZoneNotice';
import ContactImportModal from './ContactImportModal';
import { useOwnerAccess } from '../../utils/managerAccess';
import { sendClientOrderLink } from '../distribuidora/clientLink';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import PaymentModal from '../pos/PaymentModal';
import { hasFeature, hasTradeList, tradeListName } from '../../stores/businessStore';
import { useClientSellers, sellerName, type ClientSeller } from '../../services/clientSellers';
import { undoable } from '../../utils/undo';
import ExportButtons from '../common/ExportButtons';
import type { Report } from '../../utils/report';
import { PageHeader, StatCard, Segmented } from '../ui/Page';
import { Button, IconButton } from '../ui/Button';
import { Table, Th, Tr, Td } from '../ui/Table';
import { Chip } from '../ui/StatusChip';
import { SkeletonTable } from '../ui/Skeleton';
import { Money } from '../ui/Money';
import { EmptyState } from '../ui/EmptyState';
import { Input, Select } from '../ui/Field';

const IVA_OPTIONS: [string, string][] = [
  ['CONSUMIDOR_FINAL', 'Consumidor final'],
  ['RESPONSABLE_INSCRIPTO', 'Responsable inscripto'],
  ['MONOTRIBUTO', 'Monotributo'],
  ['EXENTO', 'Exento'],
];

const FIELD = 'w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 outline-none focus:border-emerald-500 font-bold transition-all text-slate-700';
const LABEL = 'text-[10px] text-slate-600 uppercase font-bold tracking-wider block';

/**
 * Ficha del cliente (nuevo y editar), en dos columnas para que entre en la pantalla: los datos a la
 * izquierda, precios y cuenta corriente a la derecha. Lo que se usa poco (email, autorizados, factura
 * del mes, otras direcciones) va plegado en "Más datos".
 */
function ClientFormBody({ value, onChange, isNew, fiscal, delivery, invoicing, localities, isOwner, sellers }: {
  value: any; onChange: (patch: any) => void; isNew: boolean; fiscal: boolean; delivery: boolean; invoicing: boolean; localities: string[]; isOwner: boolean; sellers: ClientSeller[];
}) {
  const addresses = parseClientAddresses(value.addresses).length;
  const extras = [value.email && 'email', value.authorizedPickups && 'autorizados', invoicing && value.monthlyInvoice && 'factura del mes', addresses && `${addresses} ${addresses === 1 ? 'dirección' : 'direcciones'}`].filter(Boolean) as string[];
  const [more, setMore] = useState(false);
  const trade = hasTradeList();
  return (
    <>
      <div className="grid md:grid-cols-2 gap-x-6 gap-y-3">
        {/* Datos */}
        <div className="space-y-3">
          <div className="space-y-1">
            <label className={LABEL}>Nombre *</label>
            <input type="text" required autoFocus={isNew} value={value.name || ''} onChange={(e) => onChange({ name: e.target.value })} placeholder={delivery ? 'Nombre del comercio' : 'Ej. Juan Pérez'} className={FIELD} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className={LABEL}>{delivery ? 'DNI' : 'DNI / CUIT'}</label>
              <input type="text" value={value.dni || ''} onChange={(e) => onChange({ dni: e.target.value })} placeholder="Sin puntos" className={FIELD} />
            </div>
            <div className="space-y-1">
              <label className={LABEL}>Teléfono</label>
              <input type="text" value={value.phone || ''} onChange={(e) => onChange({ phone: e.target.value })} placeholder="Ej. 11 2345 6789" className={FIELD} />
            </div>
          </div>
          <div className="space-y-1">
            <label className={LABEL}>Dirección</label>
            <input type="text" value={value.address || ''} onChange={(e) => onChange({ address: e.target.value })} placeholder={delivery ? 'Calle y número' : 'Calle, número, localidad'} className={FIELD} />
          </div>
          {fiscal && (
            <>
              <div className="grid grid-cols-2 gap-3">
                {delivery && <div className="space-y-1">
                  <label className={LABEL} title="Con la localidad sale en el reparto de su zona">Localidad / zona</label>
                  <input type="text" list="client-localities" value={value.locality || ''} onChange={(e) => onChange({ locality: e.target.value })} placeholder="Ej. Verónica" className={FIELD} />
                  <datalist id="client-localities">{localities.map((l) => <option key={l} value={l} />)}</datalist>
                </div>}
                <div className="space-y-1">
                  <label className={LABEL}>CUIT</label>
                  <input type="text" inputMode="numeric" value={value.cuit || ''} onChange={(e) => onChange({ cuit: e.target.value })} placeholder="Sin guiones" className={FIELD} />
                </div>
              </div>
              <div className="space-y-1">
                <label className={LABEL}>Condición frente al IVA</label>
                <select value={value.ivaCondition || 'CONSUMIDOR_FINAL'} onChange={(e) => onChange({ ivaCondition: e.target.value })} className={FIELD}>
                  {IVA_OPTIONS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
              </div>
            </>
          )}
          {delivery && (
            <div className="space-y-1">
              <label className={LABEL}>Vendedor</label>
              {isOwner ? (
                <select value={value.sellerId || ''} onChange={(e) => onChange({ sellerId: e.target.value || null })} className={FIELD}>
                  <option value="">Sin vendedor (la venta es de quien lo atiende)</option>
                  {sellers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  {value.sellerId && !sellers.some((u) => u.id === value.sellerId) && <option value={value.sellerId}>Usuario dado de baja</option>}
                </select>
              ) : (
                <p className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-sm">{sellerName(sellers, value.sellerId) || 'Sin vendedor'}</p>
              )}
              <p className="text-[10.5px] text-slate-500">Lo que compre, por pedido o en el mostrador, le suma la comisión a su vendedor.</p>
            </div>
          )}
        </div>

        {/* Precios y cuenta corriente */}
        <div className="space-y-3">
          {trade && (
            <div className={`grid ${value.priceList === 'TRADE' ? 'grid-cols-[1.3fr_1fr]' : 'grid-cols-1'} gap-3 p-3 bg-amber-50/70 border border-amber-200 rounded-xl`}>
              <div className="space-y-1">
                <label className="text-[10px] text-amber-900 uppercase font-bold tracking-wider block">Lista de precios</label>
                <select value={value.priceList || 'RETAIL'} onChange={(e) => onChange({ priceList: e.target.value })}
                  className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 outline-none focus:border-amber-500 font-bold text-xs text-slate-700 cursor-pointer">
                  <option value="RETAIL">{tradeListName() === 'Mayorista' ? 'Minorista' : 'Mostrador (Minorista)'}</option>
                  <option value="TRADE">{tradeListName() === 'Mayorista' ? '🏪 Mayorista' : '🔧 Gremio / Instalador'}</option>
                </select>
              </div>
              {/* Solo para la lista Mayorista: el % que se le descuenta al precio común en los productos que no tienen precio mayorista propio */}
              {value.priceList === 'TRADE' && <div className="space-y-1">
                <label className="text-[10px] text-amber-900 uppercase font-bold tracking-wider block" title={`Para los productos sin precio ${tradeListName().toLowerCase()} propio`}>% si no tiene precio {tradeListName().toLowerCase()}</label>
                <div className="relative">
                  <input type="number" min="0" max="100" value={value.tradeDiscountPercentage || ''} onChange={(e) => onChange({ tradeDiscountPercentage: e.target.value })} placeholder="Ej. 10"
                    title={`Para los productos sin precio ${tradeListName().toLowerCase()} propio`}
                    className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 outline-none focus:border-amber-500 font-bold text-xs text-slate-700" />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">%</span>
                </div>
              </div>}
            </div>
          )}
          {isOwner && <ClientDiscountsEditor value={value.discounts} onChange={(discounts) => onChange({ discounts })} />}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className={LABEL}>{isNew ? 'Deuda inicial' : 'Saldo actual'}</label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-600 text-sm">$</span>
                {isNew
                  ? <input type="number" value={value.balance} onChange={(e) => onChange({ balance: Number(e.target.value) })} placeholder="0" title="Si el cliente ya te debía de antes" className={`${FIELD} pl-7`} />
                  : <input type="number" disabled value={value.balance} title="El saldo se mueve solo con cobros y ventas a cuenta" className="w-full bg-slate-100 border border-slate-200 rounded-xl pl-7 pr-3 py-2 outline-none font-bold text-slate-500 cursor-not-allowed" />}
              </div>
            </div>
            <div className="space-y-1">
              <label className={LABEL}>Límite de crédito</label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-600 text-sm">$</span>
                <input type="number" value={value.creditLimit || ''} onChange={(e) => onChange({ creditLimit: e.target.value })} placeholder="Sin límite" title="La caja avisa si el cliente pasa este monto de deuda" className={`${FIELD} pl-7`} />
              </div>
            </div>
          </div>
          <p className="text-[10.5px] text-slate-500 -mt-1">{isNew ? 'Deuda inicial: si ya te debía de antes.' : 'El saldo se mueve solo con cobros y ventas a cuenta.'} La caja avisa si pasa el límite.</p>
        </div>
      </div>

      {/* Más datos, plegado */}
      <div className="rounded-xl border border-slate-200">
        <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more}
          className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left cursor-pointer hover:bg-slate-50 rounded-xl">
          <span className="min-w-0">
            <span className="block text-[12.5px] font-bold text-slate-800">Más datos</span>
            <span className="block text-[11.5px] text-slate-500 truncate">{extras.length ? extras.join(' · ') : `Email, autorizados a retirar${invoicing ? ', factura del mes' : ''}${fiscal ? ', otras direcciones' : ''}`}</span>
          </span>
          <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${more ? 'rotate-180' : ''}`} />
        </button>
        {more && (
          <div className="px-3.5 pb-3.5 space-y-3">
            <div className="grid md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className={LABEL}>Email</label>
                <input type="email" value={value.email || ''} onChange={(e) => onChange({ email: e.target.value })} placeholder="ejemplo@correo.com" className={FIELD} />
              </div>
              <div className="space-y-1">
                <label className={LABEL}>Autorizados a retirar</label>
                <input type="text" value={value.authorizedPickups || ''} onChange={(e) => onChange({ authorizedPickups: e.target.value })} placeholder="Juan Pérez, Chofer Carlos" title="Separados por coma: se eligen al cobrar, para la firma en el ticket" className={FIELD} />
              </div>
            </div>
            {fiscal && invoicing && (
              <label className="flex items-start gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 cursor-pointer">
                <input type="checkbox" checked={!!value.monthlyInvoice} onChange={(e) => onChange({ monthlyInvoice: e.target.checked })} className="mt-0.5 w-4 h-4 accent-rose-600" />
                <span>
                  <span className="block text-[13px] font-bold text-slate-800">Factura a fin de mes</span>
                  <span className="block text-[12px] text-slate-500">Escuelas y organismos: sus compras se juntan en una sola factura con "Factura del mes".</span>
                </span>
              </label>
            )}
            {fiscal && <ClientAddressesEditor value={value.addresses} onChange={(addresses) => onChange({ addresses })} />}
          </div>
        )}
      </div>
    </>
  );
}
export default function CuentasCorrientesScreen() {
  const [clients, setClients] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'debt' | 'credit' | 'none'>('all');
  // Zona (localidad) del cliente: '' = todas
  const [zone, setZone] = useState('');
  // Aviso por WhatsApp a los clientes de la zona elegida
  const [noticeZone, setNoticeZone] = useState<string | null>(null);
  // El aviso va a todos los de la zona, deban o no
  const zoneClients = clients.filter((c: any) => zone && (c.locality || '').trim() === zone);
  const [isLoading, setIsLoading] = useState(true);

  // New Client Modal States
  const [showAddModal, setShowAddModal] = useState(false);
  const [showListModal, setShowListModal] = useState(false);
  
  // Edit Client Modal States
  const [editingClient, setEditingClient] = useState<any | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);

  // Client History States
  const [selectedClientForHistory, setSelectedClientForHistory] = useState<any | null>(null);
  const [showMovementsModal, setShowMovementsModal] = useState(false);
  const [clientMovements, setClientMovements] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'PURCHASES' | 'PAYMENTS'>('ALL');

  const handleViewMovements = async (client: any) => {
    setSelectedClientForHistory(client);
    setShowMovementsModal(true);
    setIsLoadingHistory(true);
    setHistoryFilter('ALL');
    try {
      const { data } = await api.get(`/clients/${client.id}`);
      setClientMovements(data.movements || []);
    } catch (err) {
      console.error('Error fetching client movements:', err);
      toast.error('Error al cargar el historial del cliente');
    } finally {
      setIsLoadingHistory(false);
    }
  };
  
  // Debt Payment States
  const [clientToAbonar, setClientToAbonar] = useState<any>(null);
  const [showAbonoAmountModal, setShowAbonoAmountModal] = useState(false);
  const [abonoAmount, setAbonoAmount] = useState<number>(0);
  const [showAbonoPaymentModal, setShowAbonoPaymentModal] = useState(false);
  const [currentSession, setCurrentSession] = useState<any>(null);

  const [newClient, setNewClient] = useState({
    name: '',
    dni: '',
    phone: '',
    address: '',
    email: '',
    creditLimit: '',
    authorizedPickups: '',
    balance: 0,
    priceList: 'RETAIL',
    tradeDiscountPercentage: '',
    locality: '',
    cuit: '',
    ivaCondition: 'CONSUMIDOR_FINAL',
    monthlyInvoice: false,
    addresses: [] as any[],
    discounts: [] as any[],
    sellerId: null as string | null,
  });
  const isOwner = useOwnerAccess();
  // Vendedor de cada cliente (distribuidora): para elegirlo y para filtrar la cartera
  const usesSellers = hasFeature('delivery');
  const sellers = useClientSellers(usesSellers);
  const [sellerFilter, setSellerFilter] = useState('');
  const [showImport, setShowImport] = useState(false);
  const usesDelivery = hasFeature('delivery');
  // Con la facturación activada: CUIT, IVA y factura del mes en cualquier rubro
  const [invoicing, setInvoicing] = useState(false);
  useEffect(() => { api.get('/fiscal/config').then((r) => setInvoicing(!!r.data?.enabled)).catch(() => {}); }, []);
  const [monthlyFor, setMonthlyFor] = useState<any | null>(null);
  const [statementFor, setStatementFor] = useState<any | null>(null);
  const fiscalFields = usesDelivery || invoicing;
  const localities = Array.from(new Set(clients.map((c: any) => (c.locality || '').trim()).filter(Boolean))).sort() as string[];
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    loadClients();
    loadSession();
  }, []);

  const loadSession = async () => {
    try {
      const { data } = await api.get('/cash/session/current');
      setCurrentSession(data);
    } catch {}
  };

  const loadClients = async () => {
    setIsLoading(true);
    try {
      const { data } = await api.get('/clients');
      setClients(data);
    } catch {} finally { setIsLoading(false); }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClient.name.trim()) {
      toast.error('El nombre es obligatorio');
      return;
    }
    setIsSaving(true);
    try {
      const payload = {
        name: newClient.name.trim(),
        dni: newClient.dni.trim() || null,
        phone: newClient.phone.trim() || null,
        address: newClient.address.trim() || null,
        email: newClient.email.trim() || null,
        creditLimit: newClient.creditLimit !== '' && !isNaN(Number(newClient.creditLimit)) ? Number(newClient.creditLimit) : null,
        authorizedPickups: newClient.authorizedPickups?.trim() || null,
        balance: Number(newClient.balance) || 0,
        priceList: newClient.priceList || 'RETAIL',
        tradeDiscountPercentage: newClient.tradeDiscountPercentage !== '' && !isNaN(Number(newClient.tradeDiscountPercentage)) ? Number(newClient.tradeDiscountPercentage) : null,
        ...(isOwner && newClient.discounts ? { discounts: newClient.discounts } : {}),
        ...(isOwner && usesSellers ? { sellerId: newClient.sellerId || null } : {}),
        ...(fiscalFields ? {
          ...(usesDelivery ? { locality: newClient.locality.trim() || null } : {}),
          monthlyInvoice: !!newClient.monthlyInvoice,
          cuit: newClient.cuit.replace(/\D/g, '') || null,
          ivaCondition: newClient.ivaCondition || 'CONSUMIDOR_FINAL',
          addresses: newClient.addresses,
        } : {}),
      };
      await api.post('/clients', payload);
      setShowAddModal(false);
      setNewClient({ name: '', dni: '', phone: '', address: '', email: '', creditLimit: '', authorizedPickups: '', balance: 0, priceList: 'RETAIL', tradeDiscountPercentage: '', locality: '', cuit: '', ivaCondition: 'CONSUMIDOR_FINAL', monthlyInvoice: false, addresses: [], discounts: [], sellerId: null });
      loadClients();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al registrar el cliente. Verifique que el DNI no esté duplicado.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient.name.trim()) {
      toast.error('El nombre es obligatorio');
      return;
    }
    setIsSaving(true);
    try {
      const payload = {
        name: editingClient.name.trim(),
        dni: editingClient.dni?.trim() || null,
        phone: editingClient.phone?.trim() || null,
        address: editingClient.address?.trim() || null,
        email: editingClient.email?.trim() || null,
        creditLimit: editingClient.creditLimit !== '' && editingClient.creditLimit !== null && !isNaN(Number(editingClient.creditLimit)) ? Number(editingClient.creditLimit) : null,
        authorizedPickups: editingClient.authorizedPickups?.trim() || null,
        balance: Number(editingClient.balance) || 0,
        priceList: editingClient.priceList || 'RETAIL',
        tradeDiscountPercentage: editingClient.tradeDiscountPercentage !== '' && editingClient.tradeDiscountPercentage !== null && !isNaN(Number(editingClient.tradeDiscountPercentage)) ? Number(editingClient.tradeDiscountPercentage) : null,
        ...(isOwner && editingClient.discounts !== undefined ? { discounts: editingClient.discounts } : {}),
        ...(isOwner && usesSellers ? { sellerId: editingClient.sellerId || null } : {}),
        ...(fiscalFields ? {
          ...(usesDelivery ? { locality: editingClient.locality?.trim() || null } : {}),
          monthlyInvoice: !!editingClient.monthlyInvoice,
          cuit: String(editingClient.cuit || '').replace(/\D/g, '') || null,
          ivaCondition: editingClient.ivaCondition || 'CONSUMIDOR_FINAL',
          ...(editingClient.addresses !== undefined ? { addresses: editingClient.addresses } : {}),
        } : {}),
      };
      await api.patch(`/clients/${editingClient.id}`, payload);
      // Si tiene link de la tienda, su lista de precios (mayorista o minorista) lo sigue
      import('../../services/onlineStore').then((m) => m.refreshClientPriceList({ ...editingClient, ...payload })).catch(() => {});
      setShowEditModal(false);
      setEditingClient(null);
      loadClients();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al actualizar el cliente.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteClient = async (id: string, name: string) => {
    if (!window.confirm(`¿Está seguro de que desea eliminar al cliente "${name}"? Esta acción borrará permanentemente sus movimientos de cuenta corriente.`)) {
      return;
    }
    setShowEditModal(false);
    setEditingClient(null);
    undoable({
      message: `Cliente "${name}" borrado`,
      hide: () => setClients((list: any[]) => list.filter((c) => c.id !== id)),
      run: async () => { await api.delete(`/clients/${id}`); loadClients(); },
      onUndo: () => loadClients(),
      onError: (err) => { loadClients(); toast.error(err?.response?.data?.message || 'Error al eliminar el cliente.'); },
    });
  };

  const filteredClients = clients.filter(c => {
    const nameMatch = c.name?.toLowerCase().includes(searchQuery.toLowerCase());
    const dniMatch = c.dni?.toLowerCase().includes(searchQuery.toLowerCase());
    const phoneMatch = c.phone?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesSeller = !sellerFilter || (sellerFilter === 'none' ? !c.sellerId : c.sellerId === sellerFilter);
    const matchesSearch = (nameMatch || dniMatch || phoneMatch) && (!zone || (c.locality || '').trim() === zone) && matchesSeller;
    
    if (activeFilter === 'debt') return matchesSearch && c.balance > 0;
    if (activeFilter === 'credit') return matchesSearch && c.balance < 0;
    if (activeFilter === 'none') return matchesSearch && c.balance === 0;
    return matchesSearch;
  });

  const fmt = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(n);

  const totalDebt = clients.reduce((acc, c) => acc + (c.balance > 0 ? c.balance : 0), 0);
  const activeCount = clients.length;
  // Los que deben más que su límite de crédito (si tienen uno cargado)
  const overLimit = (c: any) => Number(c.creditLimit) > 0 && c.balance > Number(c.creditLimit);
  const overdueCount = clients.filter(overLimit).length;
  const withDebtCount = clients.filter(c => c.balance > 0).length;
  const totalCredit = clients.reduce((acc, c) => acc + (c.balance < 0 ? -c.balance : 0), 0);

  /** Saldos de los clientes (con el filtro y la búsqueda de la pantalla) en Excel o PDF */
  const buildReport = (): Report => {
    const FILTER: Record<string, string> = { all: '', debt: 'Solo los que deben', credit: 'Solo con saldo a favor', none: 'Solo al día' };
    const LIST: Record<string, string> = { RETAIL: 'Minorista', TRADE: tradeListName(), WHOLESALE: 'Mayorista' };
    const list = [...filteredClients].sort((a, b) => (b.balance || 0) - (a.balance || 0));
    const debt = list.reduce((t, c) => t + (c.balance > 0 ? c.balance : 0), 0);
    const credit = list.reduce((t, c) => t + (c.balance < 0 ? -c.balance : 0), 0);
    const zones = new Map<string, { n: number; debt: number }>();
    for (const c of list) {
      if (!(c.balance > 0)) continue;
      const k = (c.locality || '').trim() || 'Sin localidad';
      const z = zones.get(k) || { n: 0, debt: 0 };
      z.n++; z.debt += c.balance;
      zones.set(k, z);
    }
    const state = (c: any) => overLimit(c) ? 'Pasó el límite' : c.balance > 0 ? 'Debe' : c.balance < 0 ? 'A favor' : 'Al día';
    return {
      title: 'Cuentas corrientes',
      subtitle: [`Saldos al ${new Date().toLocaleDateString('es-AR')}`, FILTER[activeFilter], zone && `Localidad: ${zone}`, sellerFilter && `Vendedor: ${sellerFilter === 'none' ? 'sin vendedor' : sellerName(sellers, sellerFilter)}`, searchQuery && `Búsqueda: "${searchQuery}"`].filter(Boolean).join(' · '),
      fileName: `Cuentas corrientes ${new Date().toLocaleDateString('es-AR').replace(/\//g, '-')}`,
      summary: [
        { label: 'Deuda total', value: debt, type: 'money', tone: debt > 0 ? 'bad' : 'good' },
        { label: 'Clientes que deben', value: list.filter((c) => c.balance > 0).length, type: 'int' },
        { label: 'Saldo a favor de clientes', value: credit, type: 'money' },
        { label: 'Pasaron su límite', value: list.filter(overLimit).length, type: 'int', tone: list.some(overLimit) ? 'warn' : undefined },
        { label: 'Clientes en la lista', value: list.length, type: 'int' },
      ],
      tables: [
        {
          title: 'Clientes',
          columns: [{ header: 'Cliente' }, { header: 'DNI / CUIT' }, { header: 'Teléfono' }, { header: 'Localidad' }, ...(usesSellers ? [{ header: 'Vendedor' }] : []), { header: 'Lista' }, { header: 'Límite', type: 'money' }, { header: 'Saldo', type: 'money' }, { header: 'Estado' }],
          rows: list.map((c) => [c.name, c.cuit || c.dni || '', c.phone || '', c.locality || '', ...(usesSellers ? [sellerName(sellers, c.sellerId)] : []), LIST[c.priceList] || '', Number(c.creditLimit) > 0 ? Number(c.creditLimit) : null, c.balance || 0, state(c)]),
          totals: ['Saldo neto', '', '', '', ...(usesSellers ? [''] : []), '', null, list.reduce((t, c) => t + (c.balance || 0), 0), ''],
          emptyText: 'No hay clientes con estos filtros',
        },
        ...(zones.size > 1 ? [{
          title: 'Deuda por localidad',
          columns: [{ header: 'Localidad' }, { header: 'Clientes que deben', type: 'int' as const }, { header: 'Deuda', type: 'money' as const }],
          rows: [...zones.entries()].sort((a, b) => b[1].debt - a[1].debt).map(([k, v]) => [k, v.n, v.debt]),
          totals: ['Total', [...zones.values()].reduce((t, v) => t + v.n, 0), debt],
        }] : []),
      ],
      notes: ['Saldo positivo: el cliente debe. Negativo: tiene saldo a favor.'],
    };
  };

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col gap-4 md:gap-6 p-4 md:p-6 overflow-y-auto custom-scrollbar">
      <PageHeader title="Cuentas corrientes" description="Lo que te deben tus clientes y lo que te van pagando" actions={<ExportButtons build={buildReport} disabled={isLoading} />} />

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard label="Deuda total" value={<Money value={totalDebt} />} valueTone={totalDebt > 0 ? 'danger' : 'neutral'} hint={`${withDebtCount} ${withDebtCount === 1 ? 'cliente debe' : 'clientes deben'}`} icon={TrendingDown} tone="danger" />
        <StatCard label="Activos" value={activeCount.toLocaleString('es-AR')} hint="Cuentas habilitadas" icon={UserCheck} tone="brand" />
        <StatCard label="Pasaron el límite" value={overdueCount.toLocaleString('es-AR')} valueTone={overdueCount > 0 ? 'danger' : 'neutral'} hint={totalCredit > 0 ? `A favor de clientes: ${fmt(totalCredit)}` : 'Deben más que su límite'} icon={AlertCircle} tone="warning" />
        <StatCard label="Con deuda" value={withDebtCount.toLocaleString('es-AR')} hint="Deben algo" icon={Clock} />
      </div>

      {/* Búsqueda, filtros y acciones (etapa 2 del rediseño: piezas comunes) */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1">
            <Input icon={Search} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Buscar por nombre, DNI o teléfono…" aria-label="Buscar cliente" />
          </div>
          <div className="flex items-center gap-2">
            <IconButton icon={RefreshCw} label="Actualizar" variant="secundario" loading={isLoading} onClick={loadClients} />
            {isOwner && (
              <Button icon={FileSpreadsheet} onClick={() => setShowImport(true)} title="Importar clientes desde una planilla de Excel">Importar</Button>
            )}
            {showImport && <ContactImportModal kind="clients" onClose={() => setShowImport(false)} onDone={loadClients} />}
            <Button data-tour="clients-new" variant="principal" icon={UserPlus} onClick={() => setShowAddModal(true)} className="w-full sm:w-auto">
              Nuevo cliente
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              options={[
                { id: 'all', label: `Todos (${clients.length})` },
                { id: 'debt', label: `Con deuda (${withDebtCount})` },
                { id: 'credit', label: `A favor (${clients.filter(c => c.balance < 0).length})` },
                { id: 'none', label: `Sin deuda (${clients.filter(c => c.balance === 0).length})` },
              ]}
              value={activeFilter as any}
              onChange={(v) => setActiveFilter(v as any)}
            />
            {localities.length > 0 && (
              <Select value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Zona" className="!h-9 w-[190px]">
                <option value="">Todas las zonas</option>
                {localities.map((l) => <option key={l} value={l}>{l} ({clients.filter((c: any) => (c.locality || '').trim() === l).length})</option>)}
              </Select>
            )}
            {usesSellers && sellers.length > 0 && (
              <Select value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)} aria-label="Vendedor" className="!h-9 w-[200px]">
                <option value="">Todos los vendedores</option>
                {sellers.map((u) => { const n = clients.filter((c: any) => c.sellerId === u.id).length; return n ? <option key={u.id} value={u.id}>{u.name} ({n})</option> : null; })}
                <option value="none">Sin vendedor ({clients.filter((c: any) => !c.sellerId).length})</option>
              </Select>
            )}
            {zone && (
              <Button icon={MessageCircle} onClick={() => setNoticeZone(zone)} className="!h-9 !bg-[#25D366] hover:!bg-[#1fbe5b] !text-white !border-transparent">
                Avisar a {zoneClients.length}
              </Button>
            )}
          </div>
          {noticeZone && <ZoneNotice zone={noticeZone} clients={zoneClients} onClose={() => setNoticeZone(null)} />}
          <Button icon={Maximize2} onClick={() => setShowListModal(true)} className="!h-9">Ver lista completa</Button>
        </div>
      </div>

      {/* Lista de clientes */}
      {isLoading && clients.length === 0 ? (
        <SkeletonTable rows={6} cols={5} />
      ) : clients.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
          <EmptyState dibujo="clientes" title="Todavía no cargaste clientes" description="Agregá tu primer cliente para anotarle lo que se lleva fiado." actionLabel="Nuevo cliente" actionIcon={UserPlus} onAction={() => setShowAddModal(true)} />
        </div>
      ) : filteredClients.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
          <EmptyState dibujo="busqueda" title="Ningún cliente con ese filtro" description="Probá con otro nombre, DNI o teléfono, o mirá todos." actionLabel="Ver todos" onAction={() => { setSearchQuery(''); setActiveFilter('all' as any); setZone(''); setSellerFilter(''); }} />
        </div>
      ) : (
        <Table className="shrink-0">
          <thead>
            <tr>
              <Th>Cliente</Th>
              <Th>DNI / Teléfono</Th>
              <Th>Estado</Th>
              <Th align="right">Saldo</Th>
              <Th align="right"><span className="sr-only">Acciones</span></Th>
            </tr>
          </thead>
          <tbody>
            {filteredClients.map(client => {
              if (!client) return null;
              const displayName = client.name || 'Cliente sin nombre';
              const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase() || '?';
              const bal = client.balance || 0;
              return (
                <Tr key={client.id}>
                  <Td>
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="size-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-chico font-bold text-slate-600 dark:text-slate-300 shrink-0">{initials}</span>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">{displayName}</p>
                        {(hasTradeList() && client.priceList === 'TRADE') || (usesSellers && sellerName(sellers, client.sellerId)) ? (
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            {hasTradeList() && client.priceList === 'TRADE' && (
                              <Chip dot={false} tono="dorado">{tradeListName() === 'Mayorista' ? 'Mayorista' : 'Gremio'}{client.tradeDiscountPercentage ? ` −${client.tradeDiscountPercentage}%` : ''}</Chip>
                            )}
                            {usesSellers && sellerName(sellers, client.sellerId) && (
                              <Chip dot={false} tono="gris" title="Vendedor del cliente">{sellerName(sellers, client.sellerId)}</Chip>
                            )}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <p className="text-slate-700 dark:text-slate-300">{client.dni || <span className="text-slate-300">—</span>}</p>
                    <p className="text-chico text-slate-500">{client.phone || 'Sin teléfono'}</p>
                  </Td>
                  <Td>
                    {overLimit(client)
                      ? <Chip tono="rojo">Pasó el límite</Chip>
                      : bal > 0 ? <Chip tono="dorado">Debe</Chip>
                      : bal < 0 ? <Chip tono="esmeralda">A favor</Chip>
                      : <Chip tono="gris">Al día</Chip>}
                  </Td>
                  <Td align="right">
                    <Money value={bal} negativoRojo={false} className={`font-bold ${bal > 0 ? 'text-slate-900 dark:text-white' : bal < 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}`} />
                  </Td>
                  <Td align="right">
                    <div className="flex items-center justify-end gap-1.5">
                      {bal > 0 && (
                        <Button variant="cobrar" icon={DollarSign} onClick={() => { setClientToAbonar(client); setAbonoAmount(Math.abs(client.balance)); setShowAbonoAmountModal(true); }}>
                          Abonar
                        </Button>
                      )}
                      {invoicing && client.monthlyInvoice && (
                        <Button icon={Receipt} onClick={() => setMonthlyFor(client)} title="Juntar las compras del mes en una sola factura">Factura del mes</Button>
                      )}
                      <Button icon={FileText} onClick={() => handleViewMovements(client)} title="Ver historial y pagos">Historial</Button>
                      {hasFeature('bulk') && (
                        <IconButton icon={Link2} label="Mandarle su link de pedidos (tienda online)" onClick={() => sendClientOrderLink(client)} />
                      )}
                      <Button icon={Pencil} onClick={() => { setEditingClient(client); setShowEditModal(true); }} title="Editar los datos del cliente (vendedor, lista, límite…) o eliminarlo">Editar</Button>
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {statementFor && <StatementPreview client={statementFor} onClose={() => setStatementFor(null)} />}
      {monthlyFor && <MonthlyInvoiceModal client={monthlyFor} onClose={() => { setMonthlyFor(null); loadClients(); }} />}

      {/* Create Client Modal */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowAddModal(false)}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto shadow-xl border border-slate-300 px-6 pt-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-300 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Nuevo cliente</h3>
                  <p className="text-nota text-slate-600 font-semibold tracking-widest mt-0.5">FICHA DE CUENTA CORRIENTE</p>
                </div>
                <button onClick={() => setShowAddModal(false)} className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600"><X className="w-5 h-5" /></button>
              </div>

              <form onSubmit={handleCreateClient} className="space-y-3 text-xs font-semibold text-slate-600">
                <ClientFormBody value={newClient} onChange={(patch) => setNewClient({ ...newClient, ...patch })} isNew fiscal={!!fiscalFields} delivery={usesDelivery} invoicing={invoicing} localities={localities} isOwner={isOwner} sellers={sellers} />

                <div className="sticky bottom-0 -mx-6 px-6 py-3 bg-white border-t border-slate-300 flex gap-3">
                  <button 
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-650 font-bold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer text-center"
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 py-3 bg-[#10b981] hover:bg-emerald-600 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all cursor-pointer text-center disabled:opacity-55"
                  >
                    {isSaving ? 'Guardando...' : 'Registrar'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Edit Client Modal */}
      <AnimatePresence>
        {showEditModal && editingClient && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => { setShowEditModal(false); setEditingClient(null); }}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto shadow-xl border border-slate-300 px-6 pt-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-300 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Modificar / Eliminar Cliente</h3>
                  <p className="text-nota text-slate-600 font-semibold tracking-widest mt-0.5">EDITAR FICHA DE CLIENTE</p>
                </div>
                <button onClick={() => { setShowEditModal(false); setEditingClient(null); }} className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600"><X className="w-5 h-5" /></button>
              </div>

              <form onSubmit={handleUpdateClient} className="space-y-3 text-xs font-semibold text-slate-600">
                <ClientFormBody value={editingClient} onChange={(patch) => setEditingClient({ ...editingClient, ...patch })} isNew={false} fiscal={!!fiscalFields} delivery={usesDelivery} invoicing={invoicing} localities={localities} isOwner={isOwner} sellers={sellers} />

                <div className="sticky bottom-0 -mx-6 px-6 py-3 bg-white flex items-center gap-3 border-t border-slate-300">
                  <button 
                    type="button"
                    onClick={() => handleDeleteClient(editingClient.id, editingClient.name)}
                    className="flex-1 py-3 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-250 font-bold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer text-center flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" /> Eliminar
                  </button>
                  <button 
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all cursor-pointer text-center disabled:opacity-55"
                  >
                    {isSaving ? 'Guardando...' : 'Guardar'}
                  </button>
                </div>
              </form>
             </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Client Movements / Ticket History Modal */}
      <AnimatePresence>
        {showMovementsModal && selectedClientForHistory && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => { setShowMovementsModal(false); setSelectedClientForHistory(null); }}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              className="bg-white rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl border border-slate-300 p-6 flex flex-col max-h-[85vh] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-3 shrink-0">
                <div>
                  <h3 className="text-base font-black text-slate-800">Historial de Cuenta Corriente</h3>
                  <p className="text-xs font-bold text-rose-600 mt-0.5">CLIENTE: {selectedClientForHistory.name.toUpperCase()}</p>
                </div>
                <button onClick={() => setStatementFor(selectedClientForHistory)} className="ml-auto mr-2 px-3 py-1.5 rounded-xl bg-slate-900 text-white hover:bg-slate-800 text-xs font-bold flex items-center gap-1.5" title="Imprimir o mandar el resumen de cuenta">
                  <FileText className="w-3.5 h-3.5" /> Resumen de cuenta
                </button>
                <button onClick={() => { setShowMovementsModal(false); setSelectedClientForHistory(null); }} className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-slate-650 transition-all"><X className="w-5 h-5" /></button>
              </div>

              {/* Client Balance Summary */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex justify-between items-center shrink-0">
                <span className="text-nota font-black uppercase text-slate-500 tracking-wider">Estado de Cuenta</span>
                <span className={`text-base font-black ${selectedClientForHistory.balance > 0 ? 'text-rose-500' : selectedClientForHistory.balance < 0 ? 'text-emerald-500' : 'text-slate-600'}`}>
                  {selectedClientForHistory.balance > 0 ? `Debe: ${fmt(selectedClientForHistory.balance)}` : selectedClientForHistory.balance < 0 ? `A favor: ${fmt(Math.abs(selectedClientForHistory.balance))}` : 'Al día / Sin Saldo'}
                </span>
              </div>

              {/* Filter Tabs */}
              <div className="flex gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
                {(['ALL', 'PURCHASES', 'PAYMENTS'] as const).map((filter) => {
                  const label = filter === 'ALL' ? 'Todos' : filter === 'PURCHASES' ? 'Compras' : 'Pagos';
                  const active = historyFilter === filter;
                  return (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setHistoryFilter(filter)}
                      className={`flex-1 py-1.5 text-nota font-black uppercase tracking-wider rounded-lg transition-all ${
                        active 
                          ? 'bg-white text-rose-600 shadow-sm' 
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* History Timeline */}
              <div className="flex-1 overflow-y-auto pr-1 space-y-3 custom-scrollbar">
                {isLoadingHistory ? (
                  <div className="py-12 text-center text-sm font-bold text-slate-400 animate-pulse">Cargando movimientos...</div>
                ) : clientMovements.filter(m => {
                  if (historyFilter === 'PURCHASES') return m.type === 'DEBT';
                  if (historyFilter === 'PAYMENTS') return m.type === 'PAYMENT';
                  return true;
                }).length === 0 ? (
                  <div className="py-12 text-center text-sm font-bold text-slate-400">No se registran movimientos para este filtro</div>
                ) : (
                  <div className="space-y-3">
                    {clientMovements
                      .filter((mov) => {
                        if (historyFilter === 'PURCHASES') return mov.type === 'DEBT';
                        if (historyFilter === 'PAYMENTS') return mov.type === 'PAYMENT';
                        return true;
                      })
                      .map((mov) => {
                        // Una devolución del reparto es un DEBT negativo: baja la deuda como un pago
                        const isReturn = mov.type === 'DEBT' && Number(mov.amount) < 0;
                        const isPayment = mov.type === 'PAYMENT' || isReturn;
                        const formattedDate = new Date(mov.createdAt).toLocaleString('es-AR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        });

                        return (
                          <div 
                            key={mov.id} 
                            className={`p-4 rounded-2xl border transition-all flex flex-col md:flex-row justify-between items-stretch md:items-start gap-3 ${isPayment ? 'bg-emerald-50/20 border-emerald-100/60' : 'bg-rose-50/10 border-rose-100/40'}`}
                          >
                            <div className="space-y-1 text-left flex-1">
                              <span className={`text-[8px] font-black uppercase px-2 py-0.5 rounded-md ${isPayment ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                                {isReturn ? 'Devolución' : isPayment ? 'Abono / Pago' : 'Crédito / Compra'}
                              </span>
                              <p className="text-xs font-bold text-slate-800 pt-1">
                                {mov.description || (isPayment ? 'Pago Registrado' : 'Venta Registrada')}
                              </p>
                              <p className="text-nota text-slate-400 font-semibold flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" /> {formattedDate}
                              </p>
                              
                              {/* Product Items Details for Purchases (DEBT) */}
                              {!isPayment && mov.sale?.items && mov.sale.items.length > 0 && (
                                <div className="mt-2.5 pt-2 border-t border-dashed border-rose-200/40 space-y-1">
                                  <p className="text-[8px] font-black uppercase text-rose-500 tracking-wider">Detalle de Productos:</p>
                                  <div className="space-y-0.5">
                                    {mov.sale.items.map((item: any) => (
                                      <div key={item.id} className="flex justify-between items-center text-nota text-slate-500 font-bold gap-3">
                                        <span>• {item.quantity}x {item.productName}</span>
                                        <span className="text-slate-650">{fmt(item.total)}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                            <div className="text-right space-y-1 flex flex-row md:flex-col justify-between md:justify-start items-center md:items-end border-t md:border-t-0 border-slate-100 pt-2 md:pt-0 shrink-0">
                              <p className={`text-sm font-black ${isPayment ? 'text-emerald-600' : 'text-rose-650'}`}>
                                {isPayment ? '-' : '+'} {fmt(Math.abs(mov.amount))}
                              </p>
                              <p className="text-nota text-slate-450 font-bold">
                                Saldo: {fmt(mov.balanceAfter)}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="pt-3 border-t border-slate-200 shrink-0">
                <button
                  onClick={() => { setShowMovementsModal(false); setSelectedClientForHistory(null); }}
                  className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs uppercase tracking-wider rounded-2xl transition-all"
                >
                  Cerrar Historial
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expanded List Modal */}
      <AnimatePresence>
        {showListModal && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowListModal(false)}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              className="bg-white rounded-2xl w-full max-w-2xl overflow-hidden shadow-xl border border-slate-300 p-6 flex flex-col max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-300 pb-3 shrink-0">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <Users className="w-5 h-5 text-emerald-600" /> Fichas de cuentas corrientes
                  </h3>
                  <p className="text-nota text-slate-600 font-semibold tracking-widest mt-0.5">LISTA COMPLETA DE CLIENTES</p>
                </div>
                <button onClick={() => setShowListModal(false)} className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600"><X className="w-5 h-5" /></button>
              </div>

              {/* Filters & Search inside Modal */}
              <div className="py-4 space-y-3 shrink-0">
                <div className="relative flex items-center">
                  <Search className="absolute left-4 w-4 h-4 text-slate-350 pointer-events-none" />
                  <input 
                    type="text" 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar por nombre, DNI o teléfono..." 
                    className="w-full bg-slate-50/50 border border-slate-300 rounded-2xl pl-11 pr-4 py-2.5 text-xs font-bold text-slate-600 focus:bg-white focus:border-rose-200 transition-all outline-none shadow-inner"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'all', label: 'Todos', count: clients.length },
                    { id: 'debt', label: 'Con deuda', count: withDebtCount },
                    { id: 'credit', label: 'A favor', count: clients.filter(c => c.balance > 0).length },
                    { id: 'none', label: 'Sin deuda', count: clients.filter(c => c.balance === 0).length }
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setActiveFilter(f.id as any)}
                      className={`px-3 py-1.5 rounded-lg text-nota font-bold uppercase tracking-wider transition-all ${activeFilter === f.id ? 'bg-slate-800 text-white shadow-sm' : 'bg-slate-50 text-slate-600 hover:bg-slate-100'}`}
                    >
                      {f.label} ({f.count})
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable List Container */}
              <div className="flex-1 overflow-y-auto custom-scrollbar border border-slate-50 rounded-xl bg-slate-50/30">
                {filteredClients.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-center py-12 px-6">
                    <FileText className="w-10 h-10 text-slate-200 mb-3" />
                    <p className="text-xs font-bold text-slate-700 uppercase">Sin resultados</p>
                    <p className="text-nota text-slate-450 mt-1 font-semibold">No se encontraron clientes para la búsqueda.</p>
                  </div>
                ) : (
                  <table className="w-full text-left">
                    <thead className="sticky top-0 bg-white shadow-sm border-b border-slate-300 z-10">
                      <tr>
                        <th className="py-3 text-nota font-bold text-slate-600 uppercase tracking-wider px-4">Cliente</th>
                        <th className="py-3 text-nota font-bold text-slate-600 uppercase tracking-wider px-4">DNI / Teléfono</th>
                        <th className="py-3 text-nota font-bold text-slate-600 uppercase tracking-wider px-4 text-right">Saldo</th>
                        <th className="py-3 text-nota font-bold text-slate-600 uppercase tracking-wider px-4 text-center"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredClients.map(client => {
                        if (!client) return null;
                        const displayName = client.name || 'Cliente sin nombre';
                        const initialLetter = displayName ? displayName[0].toUpperCase() : '?';
                        return (
                          <tr key={client.id} className="hover:bg-white transition-colors bg-white/50">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3.5">
                                <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center font-bold text-slate-600 text-xs">{initialLetter}</div>
                                <span className="text-xs font-bold text-slate-800">{displayName}</span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <p className="text-nota font-bold text-slate-700 uppercase">{client.dni || 'S/D'}</p>
                              <p className="text-nota font-bold text-slate-600">{client.phone || 'S/D'}</p>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <span className={`text-xs font-bold ${(client.balance || 0) > 0 ? 'text-rose-500' : (client.balance || 0) < 0 ? 'text-emerald-500' : 'text-slate-600'}`}>
                                {fmt(client.balance || 0)}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                {(client.balance || 0) > 0 && (
                                  <button 
                                    onClick={() => { setClientToAbonar(client); setAbonoAmount(Math.abs(client.balance)); setShowListModal(false); setShowAbonoAmountModal(true); }}
                                    className="p-2 rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 transition-all font-bold"
                                    title="Abonar"
                                  >
                                    <DollarSign className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                 <button 
                                  onClick={() => { setShowListModal(false); handleViewMovements(client); }}
                                  className="p-2 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition-all font-bold"
                                  title="Ver Historial"
                                 >
                                  <FileText className="w-3.5 h-3.5" />
                                 </button>
                                 {hasFeature('bulk') && (
                                   <button
                                     onClick={() => sendClientOrderLink(client)}
                                     className="p-2 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-all"
                                     title="Mandarle su link de pedidos (tienda online)"
                                   >
                                     <Link2 className="w-3.5 h-3.5" />
                                   </button>
                                 )}
                                 <button 
                                  onClick={() => { setEditingClient(client); setShowEditModal(true); }}
                                  className="px-2.5 py-2 rounded-lg bg-slate-50 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 transition-all flex items-center gap-1 text-xs font-semibold"
                                  title="Editar los datos del cliente o eliminarlo"
                                >
                                  <Pencil className="w-3.5 h-3.5" /> Editar
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="pt-4 border-t border-slate-300 flex justify-end shrink-0">
                <button 
                  onClick={() => setShowListModal(false)}
                  className="px-6 py-2.5 bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAbonoAmountModal && clientToAbonar && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-xl border border-slate-300 p-6"
            >
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4">Abonar a {clientToAbonar.name}</h3>
              <div className="mb-6">
                <label className="block text-nota font-bold text-slate-600 uppercase tracking-widest mb-2">Monto a abonar</label>
                <input 
                  type="number" 
                  value={abonoAmount || ''} 
                  onChange={(e) => setAbonoAmount(Number(e.target.value))} 
                  className="w-full bg-slate-50 border border-slate-400 rounded-xl px-4 py-3 text-lg font-bold text-slate-800 focus:bg-white focus:border-emerald-500 outline-none transition-all"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && abonoAmount > 0) {
                      if (!currentSession) {
                        toast.error('Caja cerrada. Debes abrir la caja antes de registrar un cobro.');
                        return;
                      }
                      setShowAbonoAmountModal(false);
                      setShowAbonoPaymentModal(true);
                    }
                  }}
                />
              </div>
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowAbonoAmountModal(false)}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs uppercase tracking-wider rounded-xl transition-all"
                >
                  Cancelar
                </button>
                <button 
                  onClick={() => {
                    if (!currentSession) {
                      toast.error('Caja cerrada. Debes abrir la caja antes de registrar un cobro.');
                      return;
                    }
                    if (abonoAmount > 0) {
                      setShowAbonoAmountModal(false);
                      setShowAbonoPaymentModal(true);
                    }
                  }}
                  className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all"
                >
                  Continuar
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAbonoPaymentModal && clientToAbonar && currentSession && (
          <PaymentModal 
            key="abono-payment-modal"
            total={abonoAmount}
            sessionId={currentSession.id}
            onClose={() => setShowAbonoPaymentModal(false)}
            onSuccess={() => {
              setShowAbonoPaymentModal(false);
              loadClients();
              toast.success('Abono registrado correctamente');
            }}
            isDebtPayment={true}
            debtClient={clientToAbonar}
          />
        )}
      </AnimatePresence>

    </div>
  );
}
