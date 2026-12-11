import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  Loader2,
  PlayCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Undo2,
  XCircle,
} from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../stores/authStore';
import InvoiceModal, { nombreComprobante, numeroComprobante } from '../pos/InvoiceModal';
import FiscalDocModal, { formatPrice } from '../fiscal/FiscalDocModal';
import OwnCertificateGuide from './OwnCertificateGuide';
import { useAutoTour } from '../common/tour/GuidedTour';
import { comingSoon } from '../../utils/comingSoon';

/**
 * Facturación electrónica con ARCA.
 *
 * El comercio configura acá sus datos fiscales, autoriza a Ventra en ARCA (guía paso a
 * paso) y ve el estado de cada comprobante. La emisión ocurre en el POS o sola, por la cola:
 * esta pantalla es el tablero, no el mostrador.
 */

interface FiscalConfig {
  enabled: boolean;
  cuit: string;
  razonSocial: string;
  domicilio: string;
  iibb: string;
  inicioActividades: string | null;
  ivaCondition: 'MONOTRIBUTO' | 'RESPONSABLE_INSCRIPTO';
  defaultIvaRate: number;
  pointOfSale: number;
  environment: 'PRACTICA' | 'HOMOLOGACION' | 'PRODUCCION';
  certSource: 'DELEGATED' | 'OWN';
  autoInvoice: boolean;
  /** ALL = todas las ventas · NO_CASH = solo transferencia, tarjeta y QR */
  autoInvoiceScope?: 'ALL' | 'NO_CASH';
  transport: 'gateway' | 'direct' | 'own';
  ventraCuit: string | null;
  ventraAvailable: boolean | null;
  linked: boolean;
  node: number;
  lastError: string | null;
  // Certificado propio
  hasOwnCertificate?: boolean;
  hasPendingRequest?: boolean;
  certCuit?: string | null;
  certExpiresAt?: string | null;
}

interface Doc {
  id: string;
  saleId: string;
  saleNumber: number | null;
  saleTotal: number | null;
  kind: 'FACTURA' | 'NOTA_CREDITO';
  status: 'PENDING' | 'AUTHORIZED' | 'REJECTED' | 'VOID';
  type: string | null;
  pointOfSale: number;
  number: number | null;
  cae: string | null;
  caeExpiresAt: string | null;
  issueDate: string | null;
  total: number;
  environment: string;
  receptor: { docTipo: number; docNro: string; name: string | null; ivaCondition: string };
  assoc: { type: string; pointOfSale: number; number: number } | null;
  creditedBy: { id: string; status: string; number: number | null; pointOfSale: number; type: string } | null;
  error: string | null;
  errorKind: string | null;
  attempts: number;
  nextAttemptAt: string | null;
  ownerNode: number;
  mine: boolean;
  verifying: boolean;
  createdAt: string;
}

interface UninvoicedSale {
  id: string;
  saleNumber: number;
  createdAt: string;
  total: number;
  client: { name: string; cuit: string | null; dni: string | null; ivaCondition: string } | null;
}

interface Check { key: string; label: string; ok: boolean; level: 'ok' | 'warn' | 'error'; detail: string }

const TABS: { key: string; label: string; params?: Record<string, string> }[] = [
  { key: 'ALL', label: 'Todos' },
  { key: 'PENDING', label: 'En cola', params: { status: 'PENDING' } },
  { key: 'REJECTED', label: 'Rechazados', params: { status: 'REJECTED' } },
  { key: 'AUTHORIZED', label: 'Facturas', params: { status: 'AUTHORIZED', kind: 'FACTURA' } },
  { key: 'NC', label: 'Notas de crédito', params: { kind: 'NOTA_CREDITO' } },
  { key: 'UNINVOICED', label: 'Ventas sin facturar' },
];

const fechaAr = (iso?: string | null) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');
const hora = (v?: string | null) => (v ? new Date(v).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '');
const hoyIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const primeroDelMes = () => `${hoyIso().slice(0, 8)}01`;
const docReceptor = (r: Doc['receptor']) =>
  r.docNro && r.docNro !== '0' ? `${r.name || ''} (${r.docTipo === 80 ? 'CUIT' : 'DNI'} ${r.docNro})`.trim() : r.name || 'Consumidor final';

export default function FiscalScreen() {
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const [config, setConfig] = useState<FiscalConfig | null>(null);
  const [form, setForm] = useState<Partial<FiscalConfig>>({});
  const [docs, setDocs] = useState<Doc[]>([]);
  const [uninvoiced, setUninvoiced] = useState<UninvoicedSale[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [tab, setTab] = useState('ALL');
  const [search, setSearch] = useState('');
  const [desde, setDesde] = useState(primeroDelMes());
  const [hasta, setHasta] = useState(hoyIso());
  const [cargando, setCargando] = useState(true);
  const [listando, setListando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [probando, setProbando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [prueba, setPrueba] = useState<{ ok: boolean; checks: Check[] } | null>(null);
  const [verDoc, setVerDoc] = useState<string | null>(null);
  const [facturar, setFacturar] = useState<{ saleId: string; saleNumber: number; total: number; cliente?: any } | null>(null);
  const [guiaAbierta, setGuiaAbierta] = useState(false);
  // Cómo se conecta con ARCA: certificado propio (no autoriza a nadie) o autorizando a Ventra
  const [modo, setModo] = useState<'OWN' | 'DELEGATED' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useAutoTour('fiscal', !cargando);

  const cargarConfig = useCallback(async () => {
    try {
      const { data } = await api.get('/fiscal/config');
      setConfig(data);
      setForm({ ...data, inicioActividades: data.inicioActividades ? String(data.inicioActividades).slice(0, 10) : '' });
      // Sin la delegación hecha todavía, la guía arranca abierta
      if (!data.enabled) setGuiaAbierta(true);
    } catch {
      toast.error('No se pudo leer la configuración fiscal');
    }
  }, []);

  const cargarLista = useCallback(async () => {
    setListando(true);
    try {
      const rango = { from: `${desde}T00:00:00-03:00`, to: `${hasta}T23:59:59-03:00` };
      if (tab === 'UNINVOICED') {
        const { data } = await api.get('/fiscal/uninvoiced', { params: rango });
        setUninvoiced(data || []);
      } else {
        const def = TABS.find((t) => t.key === tab);
        const { data } = await api.get('/fiscal/documents', { params: { ...def?.params, ...rango, search: search.trim() || undefined, limit: 300 } });
        setDocs(data.documents || []);
        setSummary(data.summary || {});
      }
    } catch {
      toast.error('No se pudieron leer los comprobantes');
    } finally {
      setListando(false);
    }
  }, [tab, desde, hasta, search]);

  useEffect(() => {
    (async () => {
      await Promise.all([cargarConfig(), cargarLista()]);
      setCargando(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (cargando) return;
    const t = setTimeout(cargarLista, search ? 350 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, desde, hasta, search]);

  // Mientras haya algo en cola, la lista se refresca sola
  useEffect(() => {
    if (!summary.PENDING) return;
    const t = setInterval(cargarLista, 15000);
    return () => clearInterval(t);
  }, [summary.PENDING, cargarLista]);

  /** Modo práctica en un toque: Ventra simula a ARCA, sin CUIT ni certificado */
  const practicarYa = async () => {
    setGuardando(true);
    try {
      const { data } = await api.patch('/fiscal/config', { environment: 'PRACTICA', enabled: true });
      setConfig(data);
      setForm({ ...data, inicioActividades: data.inicioActividades ? String(data.inicioActividades).slice(0, 10) : '' });
      toast.success('Modo práctica activado: facturá una venta para ver cómo sale');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'No se pudo activar el modo práctica');
    } finally {
      setGuardando(false);
    }
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const { data } = await api.patch('/fiscal/config', {
        enabled: form.enabled,
        cuit: form.cuit,
        razonSocial: form.razonSocial,
        domicilio: form.domicilio,
        iibb: form.iibb,
        inicioActividades: form.inicioActividades || null,
        ivaCondition: form.ivaCondition,
        defaultIvaRate: form.defaultIvaRate,
        pointOfSale: form.pointOfSale,
        environment: form.environment,
        autoInvoice: form.autoInvoice,
        autoInvoiceScope: form.autoInvoiceScope || 'ALL',
      });
      setConfig(data);
      setForm({ ...data, inicioActividades: data.inicioActividades ? String(data.inicioActividades).slice(0, 10) : '' });
      toast.success('Configuración fiscal guardada');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo guardar', { duration: 6000 });
    } finally {
      setGuardando(false);
    }
  };

  const probar = async () => {
    setProbando(true);
    setPrueba(null);
    try {
      const { data } = await api.post('/fiscal/test');
      setPrueba(data);
      if (data.ok) toast.success('Todo listo para facturar');
      cargarConfig();
    } catch (err: any) {
      setPrueba({ ok: false, checks: [{ key: 'x', label: 'Conexión', ok: false, level: 'error', detail: err.response?.data?.message || 'No se pudo probar la conexión' }] });
    } finally {
      setProbando(false);
    }
  };

  const procesarCola = async () => {
    setProcesando(true);
    try {
      const { data } = await api.post('/fiscal/queue/process');
      toast.success(data.pending ? `Quedan ${data.pending} en cola` : 'Cola al día');
      await cargarLista();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo procesar la cola');
    } finally {
      setProcesando(false);
    }
  };

  const accion = async (doc: Doc, tipo: 'retry' | 'credit-note' | 'take-over') => {
    if (tipo === 'credit-note' && !window.confirm(`Se va a emitir una nota de crédito que anula la ${nombreComprobante(doc.type)} ${numeroComprobante(doc.pointOfSale, doc.number)} por ${formatPrice(doc.total)}. La venta no se modifica. ¿Seguimos?`)) return;
    if (tipo === 'take-over' && !window.confirm(`Este comprobante lo estaba emitiendo la caja #${doc.ownerNode}. Pasalo a esta caja solo si aquella no va a volver (se rompió o se reinstaló): antes de pedir un número nuevo se revisa en ARCA el que haya usado. ¿Seguimos?`)) return;
    setBusy(doc.id);
    const aviso = toast.loading(tipo === 'credit-note' ? 'Emitiendo la nota de crédito...' : 'Pidiendo el CAE a ARCA...');
    try {
      const { data } = await api.post(`/fiscal/documents/${encodeURIComponent(doc.id)}/${tipo}`, {});
      if (data.status === 'AUTHORIZED') toast.success(`${nombreComprobante(data.type)} ${numeroComprobante(data.pointOfSale, data.number)} autorizada`, { id: aviso });
      else if (data.status === 'PENDING') toast(`Quedó en cola: ${data.error || 'ARCA no respondió todavía'}`, { id: aviso, icon: '⏳', duration: 6000 });
      else toast.error(data.error || 'ARCA lo rechazó', { id: aviso, duration: 7000 });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo completar', { id: aviso, duration: 7000 });
    } finally {
      setBusy(null);
      cargarLista();
    }
  };

  const exportar = async () => {
    try {
      const { data } = await api.get('/fiscal/documents/export', { params: { from: desde, to: hasta }, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `comprobantes_${desde}_${hasta}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      toast.error('No se pudo exportar');
    }
  };

  const copiar = (texto: string) => {
    navigator.clipboard?.writeText(texto).then(() => toast.success('Copiado')).catch(() => {});
  };

  const trabadas = summary.CONFIG || 0;
  const errorTrabado = useMemo(() => docs.find((d) => d.status === 'PENDING' && d.errorKind === 'CONFIG')?.error || config?.lastError, [docs, config]);

  if (cargando) {
    return (
      <div className="h-full flex items-center justify-center text-slate-400 gap-2">
        <Loader2 className="w-5 h-5 animate-spin" /> Cargando facturación...
      </div>
    );
  }

  const enProduccion = form.environment === 'PRODUCCION';
  const esRI = form.ivaCondition === 'RESPONSABLE_INSCRIPTO';
  const ventraCuit = config?.ventraCuit;
  // Arranca en el certificado propio (no autoriza a nadie); la autorización a Ventra solo si ya factura así
  // La autorización a Ventra está apagada por ahora: cada comercio usa su propio certificado
  const delegacion = !comingSoon('arcaDelegation');
  const modoActual = !delegacion ? 'OWN' : modo ?? (config?.certSource === 'DELEGATED' && config?.enabled ? 'DELEGATED' : 'OWN');
  const inputCls = 'w-full h-9 bg-white dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded-lg px-3 text-sm font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 transition-all';
  const dateCls = 'h-9 w-[150px] bg-white dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded-lg px-2 text-sm font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500';
  const labelCls = 'block text-chico font-semibold text-slate-600 dark:text-slate-400 mb-1';
  const cardCls = 'card p-5 space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl';
  const titleCls = 'text-[13px] font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800';

  const elegirModo = async (m: 'OWN' | 'DELEGATED') => {
    setModo(m);
    // Volver a la autorización con un certificado propio cargado: deja de firmar con él
    if (m === 'DELEGATED' && config?.certSource === 'OWN') {
      if (!window.confirm('¿Dejar de usar tu certificado y facturar autorizando a Ventra? El certificado queda guardado por si volvés.')) { setModo('OWN'); return; }
      try { setConfig((await api.patch('/fiscal/config', { certSource: 'DELEGATED' })).data); }
      catch (err: any) { toast.error(err?.response?.data?.message || 'No se pudo cambiar'); }
    }
  };

  // Qué falta para facturar, en el orden en que se hace
  const datosOk = /^\d{11}$/.test(String(config?.cuit || '')) && !!config?.razonSocial && (config?.environment !== 'PRODUCCION' || (!!config?.domicilio && !!config?.inicioActividades));
  const conexionOk = (modoActual === 'OWN' && !!config?.hasOwnCertificate && config?.certSource === 'OWN') || !!prueba?.ok;
  const practica = config?.environment === 'PRACTICA';
  const estado = config?.enabled && practica
    ? { tone: 'amber', title: 'Facturando en modo práctica', text: 'Ventra simula a ARCA: las facturas salen con un CAE inventado y la marca "PRÁCTICA – sin validez". Nada se manda a ARCA. Cuando quieras facturar de verdad, completá los pasos 1 y 2 y elegí Modo real.' }
    : !datosOk
    ? { tone: 'slate', title: 'Paso 1 de 3: cargá tus datos fiscales', text: 'Son los que van impresos en cada factura. Los encontrás en tu constancia de inscripción de ARCA.' }
    : !conexionOk && !config?.enabled
      ? { tone: 'slate', title: 'Paso 2 de 3: conectá Ventra con ARCA', text: 'Una sola vez, con tu clave fiscal. Abajo te guiamos paso a paso.' }
      : !config?.enabled
        ? { tone: 'slate', title: 'Paso 3 de 3: activá la facturación', text: 'Elegí si empezás en modo prueba o en modo real y prendé la facturación.' }
        : config?.environment !== 'PRODUCCION'
          ? { tone: 'amber', title: 'Facturando en modo prueba', text: 'Las facturas de prueba no tienen validez. Cuando veas que todo sale bien, pasá a modo real en el paso 3.' }
          : { tone: 'emerald', title: 'Todo listo: estás facturando', text: 'Cada factura sale con su CAE de ARCA. Abajo ves todos los comprobantes.' };
  const toneCls: Record<string, string> = {
    slate: 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800',
    amber: 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900',
    emerald: 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900',
  };

  const field = 'w-full h-11 bg-white dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded-xl px-3.5 text-[15px] text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 transition-all';
  const lab = 'block text-[13px] font-semibold text-slate-700 dark:text-slate-200 mb-1';
  const hint = 'block text-[12px] text-slate-500 dark:text-slate-400 mt-1 leading-snug';
  const choice = (on: boolean) => `text-left p-3 rounded-xl border-2 cursor-pointer transition-colors ${on ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'}`;
  const stepHead = (n: number, done: boolean, title: string, sub: string) => (
    <div className="flex items-start gap-3">
      <span className={`w-8 h-8 rounded-full text-[14px] font-black flex items-center justify-center shrink-0 ${done ? 'bg-emerald-600 text-white' : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'}`}>
        {done ? <CheckCircle2 className="w-4.5 h-4.5" /> : n}
      </span>
      <div className="min-w-0">
        <h3 className="text-[17px] font-bold text-slate-900 dark:text-slate-100 leading-tight">{title}</h3>
        <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">{sub}</p>
      </div>
    </div>
  );
  const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4';
  const saveBtn = (label: string) => isAdmin ? (
    <button onClick={guardar} disabled={guardando}
      className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[14px] font-bold transition-colors cursor-pointer inline-flex items-center gap-2">
      {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} {label}
    </button>
  ) : <p className="text-[12.5px] text-slate-500">Solo el administrador puede cambiar esto.</p>;

  return (
    <div className="p-4 sm:p-6 ancho-pagina mx-auto space-y-5 w-full h-full overflow-y-auto custom-scrollbar">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-[24px] font-bold text-slate-900 dark:text-slate-100 tracking-tight leading-tight">Facturación electrónica</h2>
          <p className="text-[13.5px] text-slate-500 dark:text-slate-400">Facturas con CAE de ARCA, sin entrar a la página de ARCA.</p>
        </div>
        <div className="flex gap-2">
          <span className={`text-[12px] font-bold px-3 py-1 rounded-full border ${config?.enabled ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
            {config?.enabled ? 'Activada' : 'Apagada'}
          </span>
          <span className={`text-[12px] font-bold px-3 py-1 rounded-full border ${config?.environment === 'PRODUCCION' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
            {config?.environment === 'PRODUCCION' ? 'Modo real' : practica ? 'Modo práctica' : 'Modo prueba'}
          </span>
        </div>
      </div>

      {/* Qué hacer ahora */}
      <div data-tour="fiscal-estado" className={`p-4 rounded-2xl border flex items-start gap-3 ${toneCls[estado.tone]}`}>
        {estado.tone === 'emerald' ? <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" /> : estado.tone === 'amber' ? <AlertCircle className="w-6 h-6 text-amber-600 shrink-0" /> : <FileText className="w-6 h-6 text-slate-500 shrink-0" />}
        <div className="min-w-0">
          <p className="text-[15.5px] font-bold text-slate-900 dark:text-slate-100">{estado.title}</p>
          <p className="text-[13.5px] text-slate-600 dark:text-slate-300 leading-snug">{estado.text}</p>
          {isAdmin && !config?.enabled && (
            <button onClick={practicarYa} disabled={guardando}
              className="mt-2.5 h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-[13.5px] font-bold cursor-pointer inline-flex items-center gap-2">
              {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlayCircle className="w-4 h-4" />} Probar ya, sin ARCA
            </button>
          )}
          {isAdmin && !config?.enabled && (
            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">Activa el modo práctica: facturás como siempre, sin cargar datos ni certificado. Las facturas no tienen validez.</p>
          )}
        </div>
      </div>

      {config?.enabled && trabadas > 0 && (
        <div className="p-4 rounded-2xl border border-red-200 bg-red-50 dark:bg-red-950/30 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="text-[14px] font-bold text-red-900 dark:text-red-200">
              {trabadas === 1 ? 'Hay 1 factura esperando' : `Hay ${trabadas} facturas esperando`} que se corrija algo de la configuración
            </p>
            {errorTrabado && <p className="text-[13px] text-red-800 dark:text-red-300 leading-snug">{errorTrabado}</p>}
            <p className="text-[12.5px] text-red-700 dark:text-red-400">Las ventas siguen normalmente. Cuando lo corrijas, las facturas salen solas.</p>
          </div>
          {isAdmin && (
            <button onClick={probar} disabled={probando} className="shrink-0 px-3.5 h-10 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[13px] font-bold cursor-pointer disabled:opacity-50">
              Probar conexión
            </button>
          )}
        </div>
      )}

      {/* ── Paso 1: datos ── */}
      <section data-tour="fiscal-datos" className={card}>
        {stepHead(1, datosOk, 'Tus datos fiscales', 'Van impresos en cada factura. Copialos de tu constancia de inscripción.')}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className={lab}>CUIT</span>
            <input value={form.cuit || ''} onChange={(e) => setForm({ ...form, cuit: e.target.value })} placeholder="11 números, sin guiones" className={field} inputMode="numeric" />
          </label>
          <label className="block">
            <span className={lab}>Razón social</span>
            <input value={form.razonSocial || ''} onChange={(e) => setForm({ ...form, razonSocial: e.target.value })} placeholder="Tal como figura en ARCA" className={field} />
          </label>
        </div>
        <div>
          <span className={lab}>¿Qué sos frente al IVA?</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {([['MONOTRIBUTO', 'Monotributista', 'Hacés factura C.'], ['RESPONSABLE_INSCRIPTO', 'Responsable inscripto', 'Hacés factura A y B (Ventra elige cuál según el cliente).']] as const).map(([k, t, d]) => (
              <button key={k} type="button" onClick={() => setForm({ ...form, ivaCondition: k })} className={choice(form.ivaCondition === k || (!form.ivaCondition && k === 'MONOTRIBUTO'))}>
                <span className="block text-[14px] font-bold text-slate-900 dark:text-slate-100">{t}</span>
                <span className="block text-[12.5px] text-slate-500 dark:text-slate-400">{d}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className={lab}>Domicilio comercial</span>
            <input value={form.domicilio || ''} onChange={(e) => setForm({ ...form, domicilio: e.target.value })} placeholder="Calle 123, Localidad" className={field} />
          </label>
          <label className="block">
            <span className={lab}>Punto de venta</span>
            <input type="number" min={1} value={form.pointOfSale ?? 1} onChange={(e) => setForm({ ...form, pointOfSale: Number(e.target.value) })} className={field} />
            <span className={hint}>El número que creás en ARCA para facturar con un sistema (paso 2 te explica cómo).</span>
          </label>
          <label className="block">
            <span className={lab}>Ingresos brutos</span>
            <input value={form.iibb || ''} onChange={(e) => setForm({ ...form, iibb: e.target.value })} placeholder="Número, o “Exento”" className={field} />
          </label>
          <label className="block">
            <span className={lab}>Inicio de actividades</span>
            <input type="date" value={(form.inicioActividades as any) || ''} onChange={(e) => setForm({ ...form, inicioActividades: e.target.value })} className={field} />
          </label>
          {esRI && (
            <label className="block">
              <span className={lab}>IVA de los productos</span>
              <select value={form.defaultIvaRate ?? 21} onChange={(e) => setForm({ ...form, defaultIvaRate: Number(e.target.value) })} className={field}>
                <option value={21}>21% (el general)</option>
                <option value={10.5}>10,5%</option>
                <option value={27}>27%</option>
              </select>
              <span className={hint}>Los productos con otra alícuota en su ficha usan la suya.</span>
            </label>
          )}
        </div>
        {saveBtn('Guardar mis datos')}
      </section>

      {/* ── Paso 2: conexión ── */}
      <section data-tour="fiscal-conexion" className={card}>
        {stepHead(2, conexionOk, 'Conectá Ventra con ARCA', 'Con tu propio certificado de ARCA. Se hace una sola vez, con tu clave fiscal.')}
        {!datosOk && <p className="text-[13px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">Primero guardá tu CUIT y razón social en el paso 1.</p>}
        {delegacion && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {([['OWN', 'Con mi propio certificado (recomendado)', 'No autorizás a nadie. Te lleva unos 15 minutos en ARCA.'], ['DELEGATED', 'Autorizando a Ventra', 'Más rápido: le das permiso a la CUIT de Ventra para facturar por vos.']] as const).map(([k, t, d]) => (
            <button key={k} onClick={() => isAdmin && elegirModo(k)} disabled={!isAdmin} className={choice(modoActual === k)}>
              <span className="block text-[14px] font-bold text-slate-900 dark:text-slate-100">{t}</span>
              <span className="block text-[12.5px] text-slate-500 dark:text-slate-400 leading-snug">{d}</span>
            </button>
          ))}
        </div>}

        {modoActual === 'OWN' && config && isAdmin && (
          <OwnCertificateGuide config={config} onConfig={(c) => setConfig(c)} onTest={probar} testing={probando} />
        )}

        {modoActual === 'DELEGATED' && (
          <ol className="space-y-2 text-[13.5px] text-slate-700 dark:text-slate-300 leading-snug list-decimal list-inside">
            {!config?.linked && <li className="text-amber-800">Esta PC no está vinculada a tu cuenta de Ventra: vinculala en Configuración → Plan y nube.</li>}
            <li>Entrá a <strong>arca.gob.ar</strong> con tu CUIT y clave fiscal (nivel 3).</li>
            <li>Abrí <strong>Administrador de Relaciones de Clave Fiscal</strong> y tocá <strong>Nueva relación</strong>.</li>
            <li>En <em>Servicio</em> tocá Buscar → <strong>ARCA</strong> → <strong>WebServices</strong> → <strong>Facturación Electrónica</strong>.</li>
            <li>
              En <em>Representante</em> poné la CUIT de Ventra{' '}
              {ventraCuit ? (
                <button onClick={() => copiar(ventraCuit)} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 font-mono font-bold text-emerald-800 cursor-pointer" title="Copiar">
                  {ventraCuit} <Copy className="w-3 h-3" />
                </button>
              ) : <span className="text-slate-500">(aparece acá cuando Ventra la tenga habilitada)</span>}{' '}
              y confirmá. Ventra acepta la autorización (suele quedar lista en el día).
            </li>
            <li>Creá el punto de venta en <strong>Administración de puntos de venta y domicilios</strong> → Agregar, con el sistema <strong>{esRI ? 'RECE para aplicativo y web services' : 'Factura Electrónica - Monotributo - Web Services'}</strong>. Ese número va en el paso 1.</li>
            <li>Tocá <strong>Probar conexión</strong>.</li>
          </ol>
        )}

        {isAdmin && modoActual === 'DELEGATED' && (
          <button onClick={probar} disabled={probando}
            className="h-11 px-5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-850 disabled:opacity-50 text-[14px] font-bold text-slate-800 dark:text-slate-200 cursor-pointer inline-flex items-center gap-2">
            {probando ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Probar conexión (no emite nada)
          </button>
        )}

        {prueba && (
          <ul className="space-y-1.5">
            {prueba.checks.map((c) => (
              <li key={c.key} className={`p-3 rounded-xl border text-[13px] leading-snug flex items-start gap-2 ${
                c.level === 'ok' ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 text-emerald-900 dark:text-emerald-200'
                : c.level === 'warn' ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 text-amber-900 dark:text-amber-200'
                : 'bg-red-50 dark:bg-red-950/30 border-red-200 text-red-900 dark:text-red-200'}`}>
                {c.level === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-px" /> : c.level === 'warn' ? <AlertTriangle className="w-4 h-4 shrink-0 mt-px" /> : <XCircle className="w-4 h-4 shrink-0 mt-px" />}
                <span><strong>{c.label}:</strong> {c.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Paso 3: activar ── */}
      <section data-tour="fiscal-activar" className={card}>
        {stepHead(3, !!config?.enabled, 'Activá la facturación', 'Elegí el modo, cómo se factura y prendela.')}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {([
            ['PRACTICA', 'Modo práctica', 'Sin ARCA ni certificado: Ventra simula la factura. Para ver cómo funciona.'],
            ['HOMOLOGACION', 'Modo prueba', 'Con tu certificado, en el ARCA de pruebas. Las facturas no tienen validez.'],
            ['PRODUCCION', 'Modo real', 'Las facturas valen ante ARCA.'],
          ] as const).map(([k, t, d]) => (
            <button key={k} type="button" onClick={() => setForm({ ...form, environment: k })} className={choice((form.environment || 'HOMOLOGACION') === k)}>
              <span className="block text-[14px] font-bold text-slate-900 dark:text-slate-100">{t}</span>
              <span className="block text-[12.5px] text-slate-500 dark:text-slate-400">{d}</span>
            </button>
          ))}
        </div>
        {enProduccion && config?.environment !== 'PRODUCCION' && (
          <p className="text-[13px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 leading-snug">
            En modo real cada factura vale ante ARCA. Antes, probá la conexión del paso 2 y fijate que salga todo bien.
          </p>
        )}
        <div className="space-y-2">
          {([
            ['autoInvoice', 'Facturar cada venta sola', 'Cada venta sale con su factura (a consumidor final, o a nombre del cliente si tiene CUIT o DNI). Apagado, facturás solo cuando el cliente la pide.'],
            ['enabled', 'Facturación activada', 'Apagada, Ventra sigue vendiendo con ticket común.'],
          ] as const).map(([k, t, d]) => (
            <label key={k} className="flex items-start justify-between gap-4 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span>
                <span className="block text-[14px] font-bold text-slate-900 dark:text-slate-100">{t}</span>
                <span className="block text-[12.5px] text-slate-500 dark:text-slate-400 leading-snug">{d}</span>
              </span>
              <input type="checkbox" disabled={!isAdmin} checked={Boolean((form as any)[k])} onChange={(e) => setForm({ ...form, [k]: e.target.checked })}
                className="mt-1 rounded-md border-slate-400 text-emerald-600 focus:ring-emerald-500 h-5 w-5 cursor-pointer shrink-0" />
            </label>
          ))}
          {form.autoInvoice && (
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <span className="block text-[13px] font-bold text-slate-900 dark:text-slate-100">¿Qué ventas se facturan solas?</span>
              <div className="grid sm:grid-cols-2 gap-2">
                {([
                  ['ALL', 'Todas', 'Efectivo, tarjeta, transferencia y QR.'],
                  ['NO_CASH', 'Solo transferencia, tarjeta y QR', 'Lo cobrado en efectivo o a cuenta corriente se factura con el botón Facturar (F) si el cliente la pide.'],
                ] as const).map(([k, t, d]) => {
                  const on = (form.autoInvoiceScope || 'ALL') === k;
                  return (
                    <button key={k} type="button" disabled={!isAdmin} onClick={() => setForm({ ...form, autoInvoiceScope: k })}
                      className={`text-left p-3 rounded-xl border-2 transition-all cursor-pointer ${on ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
                      <span className="block text-[13.5px] font-bold text-slate-900 dark:text-slate-100">{t}</span>
                      <span className="block text-[12px] text-slate-500 dark:text-slate-400 leading-snug">{d}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {saveBtn('Guardar')}
      </section>

      {/* Cola */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Esperando a ARCA', valor: summary.PENDING || 0, color: 'text-amber-600' },
          { label: 'Autorizadas', valor: summary.AUTHORIZED || 0, color: 'text-emerald-600' },
          { label: 'Rechazadas', valor: summary.REJECTED || 0, color: 'text-red-600' },
        ].map((c) => (
          <div key={c.label} className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
            <p className={`text-[24px] font-bold ${c.color}`}>{c.valor}</p>
            <p className="text-[12px] font-semibold text-slate-500">{c.label}</p>
          </div>
        ))}
      </div>
      {(summary.PENDING_MINE || 0) > 0 && (
        <button onClick={procesarCola} disabled={procesando}
          className="w-full h-11 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-[14px] font-bold transition-all cursor-pointer flex items-center justify-center gap-2">
          {procesando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Clock className="w-4 h-4" />}
          Reintentar ahora {summary.PENDING_MINE === 1 ? 'la factura en espera' : `las ${summary.PENDING_MINE} en espera`}
        </button>
      )}

      {/* ── Comprobantes ── */}
      <div data-tour="fiscal-comprobantes" className="card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[16px] font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 mr-2">
              <QrCode className="w-4 h-4 text-emerald-600" /> Tus comprobantes
            </h3>
            {TABS.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`px-2.5 py-1 rounded-lg text-[11.5px] font-bold transition-colors cursor-pointer ${tab === t.key ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-850 text-slate-600 dark:text-slate-300 hover:bg-slate-200'}`}>
                {t.label}
                {t.key === 'PENDING' && summary.PENDING ? ` (${summary.PENDING})` : ''}
                {t.key === 'REJECTED' && summary.REJECTED ? ` (${summary.REJECTED})` : ''}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {tab !== 'UNINVOICED' && (
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cliente, documento, número, CAE o venta" className={`${inputCls} pl-8`} />
              </div>
            )}
            <label className="text-[11px] font-bold text-slate-500">Desde</label>
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={dateCls} />
            <label className="text-[11px] font-bold text-slate-500">Hasta</label>
            <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={dateCls} />
            {isAdmin && tab !== 'UNINVOICED' && (
              <button onClick={exportar} className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-[12px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-850 flex items-center gap-1.5 cursor-pointer" title="Libro de comprobantes autorizados del período, para el contador">
                <Download className="w-4 h-4" /> Exportar
              </button>
            )}
            {listando && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
          </div>
        </div>

        <div className="overflow-x-auto">
          {tab === 'UNINVOICED' ? (
            <table className="w-full text-[12.5px]">
              <thead className="bg-slate-50 dark:bg-slate-850 text-slate-500">
                <tr>{['Venta', 'Fecha', 'Cliente', 'Total', ''].map((h) => <th key={h} className="text-left font-semibold text-chico px-4 py-2">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {uninvoiced.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-850/50">
                    <td className="px-4 py-2 font-bold text-slate-800 dark:text-slate-200">#{s.saleNumber}</td>
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-400">{new Date(s.createdAt).toLocaleDateString('es-AR')} {hora(s.createdAt)}</td>
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-400">{s.client?.name || 'Consumidor final'}</td>
                    <td className="px-4 py-2 font-semibold text-slate-800 dark:text-slate-200">{formatPrice(s.total)}</td>
                    <td className="px-4 py-2 text-right">
                      {config?.enabled && (
                        <button onClick={() => setFacturar({ saleId: s.id, saleNumber: s.saleNumber, total: s.total, cliente: s.client })}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11.5px] font-bold cursor-pointer">
                          Facturar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!uninvoiced.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-400">No hay ventas sin facturar en el período</td></tr>}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-[12.5px]">
              <thead className="bg-slate-50 dark:bg-slate-850 text-slate-500">
                <tr>{['Fecha', 'Comprobante', 'Venta', 'Cliente', 'Total', 'Estado', ''].map((h) => <th key={h} className="text-left font-semibold text-chico px-4 py-2">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {docs.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-850/50 align-top">
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-400 whitespace-nowrap">{d.issueDate ? fechaAr(d.issueDate) : fechaAr(d.createdAt?.slice(0, 10))}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={`font-semibold ${d.kind === 'NOTA_CREDITO' ? 'text-red-700 dark:text-red-400' : 'text-slate-800 dark:text-slate-200'}`}>{nombreComprobante(d.type) || (d.kind === 'NOTA_CREDITO' ? 'Nota de crédito' : 'Factura')}</span>
                      {d.number ? <span className="block font-mono text-[11px] text-slate-500">{numeroComprobante(d.pointOfSale, d.number)}</span> : null}
                      {d.environment !== 'PRODUCCION' && <span className="block text-nota font-bold text-amber-700">{d.environment === 'PRACTICA' ? 'Práctica' : 'Prueba'}</span>}
                    </td>
                    <td className="px-4 py-2 font-bold text-slate-700 dark:text-slate-300">#{d.saleNumber ?? '—'}</td>
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-400 max-w-[200px] truncate" title={docReceptor(d.receptor)}>{docReceptor(d.receptor)}</td>
                    <td className="px-4 py-2 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">{d.kind === 'NOTA_CREDITO' ? '−' : ''}{formatPrice(d.total || d.saleTotal || 0)}</td>
                    <td className="px-4 py-2 max-w-[260px]"><Estado d={d} /></td>
                    <td className="px-4 py-2 text-right whitespace-nowrap space-x-1">
                      {d.status === 'AUTHORIZED' && (
                        <button onClick={() => setVerDoc(d.id)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 cursor-pointer" title="Ver e imprimir">
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      {isAdmin && d.status === 'AUTHORIZED' && d.kind === 'FACTURA' && (!d.creditedBy || ['REJECTED', 'VOID'].includes(d.creditedBy.status)) && (
                        <button disabled={busy === d.id} onClick={() => accion(d, 'credit-note')} className="p-1.5 rounded-lg hover:bg-red-50 text-red-600 cursor-pointer disabled:opacity-40" title="Anular con nota de crédito">
                          <Undo2 className="w-4 h-4" />
                        </button>
                      )}
                      {(d.status === 'PENDING' || d.status === 'REJECTED') && d.mine && (
                        d.status === 'REJECTED' && d.kind === 'FACTURA' ? (
                          <button onClick={() => setFacturar({ saleId: d.saleId, saleNumber: d.saleNumber || 0, total: d.saleTotal || d.total, cliente: d.receptor.docNro !== '0' ? { name: d.receptor.name, cuit: d.receptor.docTipo === 80 ? d.receptor.docNro : null, dni: d.receptor.docTipo === 96 ? d.receptor.docNro : null, ivaCondition: d.receptor.ivaCondition } : null })}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11.5px] font-bold cursor-pointer">
                            Corregir
                          </button>
                        ) : (
                          <button disabled={busy === d.id} onClick={() => accion(d, 'retry')} className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11.5px] font-bold cursor-pointer inline-flex items-center gap-1">
                            {busy === d.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />} Reintentar
                          </button>
                        )
                      )}
                      {isAdmin && (d.status === 'PENDING' || d.status === 'REJECTED') && !d.mine && (
                        <button disabled={busy === d.id} onClick={() => accion(d, 'take-over')} className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-700 dark:text-slate-200 text-[11.5px] font-bold cursor-pointer disabled:opacity-40">
                          Emitir desde esta caja
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!docs.length && <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">No hay comprobantes con ese filtro</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {verDoc && <FiscalDocModal docId={verDoc} onClose={() => setVerDoc(null)} />}
      {facturar && (
        <InvoiceModal
          saleId={facturar.saleId}
          saleNumber={facturar.saleNumber}
          total={facturar.total}
          cliente={facturar.cliente}
          onClose={() => { setFacturar(null); cargarLista(); }}
          onEmitted={() => cargarLista()}
          onQueued={() => cargarLista()}
        />
      )}
    </div>
  );
}

/** Estado de un comprobante, con lo que está pasando dicho en criollo. */
function Estado({ d }: { d: Doc }) {
  if (d.status === 'AUTHORIZED') {
    const anulada = d.creditedBy?.status === 'AUTHORIZED';
    return (
      <div className="space-y-0.5">
        <span className={`inline-flex items-center gap-1 font-bold ${anulada ? 'text-slate-500' : 'text-emerald-700 dark:text-emerald-400'}`}>
          <CheckCircle2 className="w-3.5 h-3.5" /> {anulada ? 'Anulada' : 'Autorizada'}
        </span>
        <span className="block font-mono text-nota text-slate-500" title={`Vence ${d.caeExpiresAt ? new Date(d.caeExpiresAt).toLocaleDateString('es-AR') : '—'}`}>CAE {d.cae}</span>
        {d.creditedBy && <span className="block text-nota text-red-600">NC {d.creditedBy.number ? numeroComprobante(d.creditedBy.pointOfSale, d.creditedBy.number) : (d.creditedBy.status === 'PENDING' ? 'en cola' : d.creditedBy.status.toLowerCase())}</span>}
        {d.kind === 'NOTA_CREDITO' && d.assoc && <span className="block text-nota text-slate-500">Anula {nombreComprobante(d.assoc.type)} {numeroComprobante(d.assoc.pointOfSale, d.assoc.number)}</span>}
      </div>
    );
  }
  if (d.status === 'PENDING') {
    const texto = !d.mine ? `En cola en la caja #${d.ownerNode}`
      : d.verifying ? 'Verificando en ARCA'
      : d.errorKind === 'CONFIG' ? 'Esperando configuración'
      : d.attempts ? `En cola · reintenta ${d.nextAttemptAt ? hora(d.nextAttemptAt) : 'enseguida'}`
      : 'Emitiendo…';
    return (
      <div className="space-y-0.5">
        <span className={`inline-flex items-center gap-1 font-bold ${d.errorKind === 'CONFIG' ? 'text-red-600' : 'text-amber-700'}`}>
          <Clock className="w-3.5 h-3.5" /> {texto}
        </span>
        {d.error && <span className="block text-nota text-slate-500 line-clamp-2" title={d.error}>{d.error}</span>}
      </div>
    );
  }
  if (d.status === 'REJECTED') {
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1 font-bold text-red-600"><XCircle className="w-3.5 h-3.5" /> Rechazada</span>
        {d.error && <span className="block text-nota text-red-700 dark:text-red-400 line-clamp-3" title={d.error}>{d.error}</span>}
      </div>
    );
  }
  return <span className="text-slate-400 font-bold">Descartada{d.error ? ` · ${d.error}` : ''}</span>;
}
