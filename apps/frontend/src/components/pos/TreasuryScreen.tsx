import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Clock, Loader2, Receipt, Trash2, Truck, Wallet, X } from 'lucide-react';
import api from '../../services/api';
import EditExpenseCategories from '../common/ExpenseCategoriesModal';
import { useExpenseCategories } from '../../services/expenseCategories';
import { activeNames, currentName, OTHER } from '../../utils/expenseCategories';
import { useConfirm } from '../common/ConfirmDialog';
import { PageHeader, Panel, StatCard, Segmented, ui } from '../ui/Page';
import { EmptyState } from '../ui/EmptyState';
import { Button, IconButton } from '../ui/Button';
import { Money } from '../ui/Money';
import { SkeletonList } from '../ui/Skeleton';
import { useFeature } from '../../stores/businessStore';
import ExportButtons from '../common/ExportButtons';
import type { Report } from '../../utils/report';
import MonthFundPanel, { MONTH_FUND_ID, fundText, isFundTransfer } from './MonthFundPanel';
import { undoable } from '../../utils/undo';
import MoneyField from '../ui/MoneyField';
import { parseMoneyText } from '../../utils/moneyText';
import PayAccountsPanel from './PayAccountsPanel';

const money = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n || 0);
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

type MoveKind = 'INCOME' | 'EXPENSE' | 'WITHDRAWAL';
const KIND_LABEL: Record<string, string> = { INCOME: 'Ingreso', EXPENSE: 'Gasto', WITHDRAWAL: 'Retiro', BALANCE: 'Balance' };

/** "[Otro] PAGO | METODO: CASH" → "PAGO" */
const cleanDesc = (desc?: string | null) => (desc || '').replace(/^\[.*?\]\s*/, '').replace(/\s*\|\s*METODO:\s*\S+\s*$/i, '').trim() || 'Sin detalle';

const cleanText = (m: any) => (m?.sessionId === MONTH_FUND_ID ? fundText(m) : cleanDesc(m?.description));

/**
 * Tesorería: el efectivo de las cajas abiertas y los ingresos y egresos cargados a mano.
 * Cada movimiento entra en una caja abierta, así el arqueo y el cierre lo tienen en cuenta.
 */
export default function TreasuryScreen() {
  const navigate = useNavigate();
  const [confirm, confirmDialog] = useConfirm();
  const [sessions, setSessions] = useState<any[] | null>(null);
  const [movements, setMovements] = useState<any[] | null>(null);
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [moving, setMoving] = useState<'INCOME' | 'OUT' | null>(null);
  const usesFund = useFeature('monthfund');
  const [fundTick, setFundTick] = useState(0);

  const loadSessions = useCallback(() => {
    api.get('/cash/active').then(({ data }) => setSessions(data || [])).catch(() => setSessions([]));
  }, []);
  const loadMovements = useCallback(() => {
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59, 999);
    api.get('/cash/movements', { params: { from: month.toISOString(), to: to.toISOString() } })
      .then(({ data }) => setMovements(data || []))
      .catch(() => setMovements([]));
  }, [month]);
  useEffect(() => { loadSessions(); }, [loadSessions]);
  useEffect(() => { setMovements(null); loadMovements(); }, [loadMovements]);

  const cash = (sessions || []).reduce((s, x) => s + (x.expectedAmount || 0), 0);
  // Los pases a la caja del mes (Z, repartos) y el ajuste del balance no son ingresos ni egresos del negocio
  const totals = useMemo(() => (movements || []).reduce((acc, m) => {
    if (isFundTransfer(m)) return acc;
    if (m.type === 'INCOME') acc.income += m.amount; else if (m.type === 'EXPENSE' || m.type === 'WITHDRAWAL') acc.out += m.amount;
    return acc;
  }, { income: 0, out: 0 }), [movements]);

  const shiftMonth = (delta: number) => setMonth((d) => new Date(d.getFullYear(), d.getMonth() + delta, 1));
  const isCurrentMonth = month.getFullYear() === new Date().getFullYear() && month.getMonth() === new Date().getMonth();

  const remove = async (m: any) => {
    // Pago a proveedor: al borrar la salida de plata también se anula el pago y la deuda vuelve
    const supplierPay = String(m.description || '').startsWith('PAGO PROVEEDOR:');
    const ok = await confirm({
      title: supplierPay ? '¿Anular este pago a proveedor?' : '¿Eliminar este movimiento?',
      message: supplierPay
        ? `${money(m.amount)} a ${String(m.description).replace(/^PAGO PROVEEDOR:\s*/, '').split(' | ')[0].split(' · ')[0]}. La caja vuelve a calcular su efectivo y lo que le debés al proveedor vuelve a subir.`
        : `${KIND_LABEL[m.type] || m.type} de ${money(m.amount)}. La caja vuelve a calcular su efectivo.`,
      confirmLabel: supplierPay ? 'Anular pago' : 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    undoable({
      message: 'Movimiento borrado',
      hide: () => setMovements((list: any[]) => list.filter((x) => x.id !== m.id)),
      run: async () => { await api.delete(`/cash/movement/${m.id}`); loadMovements(); loadSessions(); setFundTick((n) => n + 1); },
      onUndo: () => loadMovements(),
      onError: (err) => { loadMovements(); toast.error(err?.response?.data?.message || 'No se pudo eliminar'); },
    });
  };

  /** Movimientos del mes y cajas abiertas en Excel o PDF */
  const buildReport = (): Report | null => {
    if (!movements) return null;
    const label = `${MONTHS[month.getMonth()]} ${month.getFullYear()}`;
    const sign = (m: any) => (m.type === 'INCOME' || (m.type === 'BALANCE' && m.amount >= 0) ? 1 : -1);
    const rows = [...movements].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return {
      title: 'Tesorería',
      subtitle: label,
      fileName: `Tesorería ${label}`,
      summary: [
        { label: 'Efectivo en cajas abiertas', value: cash, type: 'money' },
        { label: `Ingresos de ${MONTHS[month.getMonth()]}`, value: totals.income, type: 'money', tone: 'good' },
        { label: `Egresos de ${MONTHS[month.getMonth()]}`, value: totals.out, type: 'money', tone: 'bad' },
        { label: 'Neto del mes', value: totals.income - totals.out, type: 'money', tone: totals.income - totals.out >= 0 ? 'good' : 'bad' },
      ],
      tables: [
        {
          title: 'Movimientos del mes',
          columns: [{ header: 'Fecha', type: 'datetime' }, { header: 'Tipo' }, { header: 'Detalle' }, { header: 'Caja' }, { header: 'Registró' }, { header: 'Importe', type: 'money' }],
          rows: rows.map((m) => [m.createdAt, KIND_LABEL[m.type] || m.type, cleanText(m), m.sessionId === MONTH_FUND_ID ? 'Caja del mes' : m.session?.terminalName || '', m.user?.fullName || m.user?.username || '', sign(m) * Math.abs(m.amount)]),
          emptyText: 'Sin movimientos este mes',
        },
        {
          title: 'Cajas abiertas',
          columns: [{ header: 'Caja' }, { header: 'Responsable' }, { header: 'Abierta desde', type: 'datetime' }, { header: 'Efectivo esperado', type: 'money' }],
          rows: (sessions || []).map((x) => [x.terminalName, x.user?.fullName || x.user?.username || '', x.openedAt, x.expectedAmount || 0]),
          totals: sessions?.length ? ['Total', '', null, cash] : undefined,
          emptyText: 'No hay cajas abiertas',
        },
      ],
      notes: ['Los pases a la caja del mes y los ajustes de balance no cuentan como ingresos ni egresos del negocio.'],
    };
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="ancho-pagina mx-auto px-6 py-6 space-y-5">
        <PageHeader
          title="Tesorería"
          description={usesFund ? 'La caja del mes, el efectivo de las cajas abiertas, las transferencias y tarjetas, y los ingresos y egresos que se cargan a mano.' : 'El efectivo de las cajas, las transferencias y tarjetas, y los ingresos y egresos que se cargan a mano.'}
          actions={(
            <>
              <ExportButtons build={buildReport} disabled={!movements} />
              <Button variant="principal" icon={ArrowDownLeft} onClick={() => setMoving('INCOME')}>Registrar ingreso</Button>
              <Button icon={ArrowUpRight} onClick={() => setMoving('OUT')}>Registrar egreso</Button>
            </>
          )}
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <StatCard label="Efectivo en cajas abiertas" value={sessions ? money(cash) : '…'} icon={Wallet} tone="brand" hint={`${sessions?.length || 0} ${sessions?.length === 1 ? 'caja abierta' : 'cajas abiertas'}`} />
          <StatCard label={`Ingresos de ${MONTHS[month.getMonth()]}`} value={money(totals.income)} icon={ArrowDownLeft} tone="success" valueTone="success" hint="Cargados a mano" />
          <StatCard label={`Egresos de ${MONTHS[month.getMonth()]}`} value={money(totals.out)} icon={ArrowUpRight} tone="danger" valueTone="danger" hint="Gastos y retiros" />
        </div>

        {usesFund && <MonthFundPanel month={month} refreshKey={fundTick} onChanged={loadMovements} />}

        <PayAccountsPanel month={month} refreshKey={fundTick} />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
          <Panel title="Cajas abiertas" icon={Wallet}>
            {!sessions ? (
              <SkeletonList rows={2} foto={false} />
            ) : sessions.length === 0 ? (
              <EmptyState compacto dibujo="plata" title="No hay cajas abiertas" description="Los movimientos se registran en una caja: abrí una desde el punto de venta." actionLabel="Ir a la caja" onAction={() => navigate('/pos')} className="py-5" />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sessions.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-cuerpo font-semibold text-slate-900 dark:text-white truncate">{s.terminalName}</p>
                      <p className="text-chico text-slate-500 truncate">{s.user?.fullName || s.user?.username} · desde las {new Date(s.openedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                    <Money value={s.expectedAmount || 0} className="font-bold text-slate-900 dark:text-white shrink-0" />
                  </div>
                ))}
              </div>
            )}
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2">
              <Button icon={Receipt} onClick={() => navigate('/gastos')}>Gastos</Button>
              <Button icon={Truck} onClick={() => navigate('/suppliers')}>Proveedores</Button>
            </div>
          </Panel>

          <Panel
            className="lg:col-span-2"
            title="Movimientos del mes"
            icon={Clock}
            action={(
              <div className="flex items-center gap-1 shrink-0">
                <IconButton icon={ChevronLeft} label="Mes anterior" onClick={() => shiftMonth(-1)} />
                <span className="text-chico font-semibold text-slate-700 dark:text-slate-200 w-32 text-center capitalize">{MONTHS[month.getMonth()]} {month.getFullYear()}</span>
                <IconButton icon={ChevronRight} label="Mes siguiente" onClick={() => shiftMonth(1)} disabled={isCurrentMonth} />
              </div>
            )}
          >
            {!movements ? (
              <SkeletonList rows={5} foto={false} />
            ) : movements.length === 0 ? (
              <EmptyState dibujo="lista" title="Sin movimientos este mes" description="Los ingresos, gastos y retiros que se carguen aparecen acá." />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center gap-3">
                    <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${m.type === 'INCOME' ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10' : 'bg-red-50 text-red-600 dark:bg-red-500/10'}`}>
                      {m.type === 'INCOME' ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-cuerpo font-semibold text-slate-900 dark:text-white truncate">{cleanText(m)}</p>
                      <p className="text-chico text-slate-500 truncate">
                        {KIND_LABEL[m.type] || m.type} · {new Date(m.createdAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {m.session?.terminalName} · {m.user?.fullName || m.user?.username}
                      </p>
                    </div>
                    <p className={`text-cuerpo font-bold tabular-nums shrink-0 ${m.type === 'INCOME' || (m.type === 'BALANCE' && m.amount >= 0) ? 'text-emerald-700' : 'text-red-600'}`}>{m.type === 'INCOME' || (m.type === 'BALANCE' && m.amount >= 0) ? '+' : '−'} {money(Math.abs(m.amount))}</p>
                    <IconButton icon={Trash2} label="Eliminar movimiento" onClick={() => remove(m)} className="shrink-0 hover:!text-red-600 hover:!bg-red-50" />
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      {confirmDialog}
      {moving && (
        <MoveModal
          direction={moving}
          sessions={usesFund ? [...(sessions || []), { id: MONTH_FUND_ID, terminalName: 'Caja del mes', fund: true }] : sessions || []}
          onClose={() => setMoving(null)}
          onDone={() => { setMoving(null); loadMovements(); loadSessions(); setFundTick((n) => n + 1); }}
        />
      )}
    </div>
  );
}

function MoveModal({ direction, sessions, onClose, onDone }: { direction: 'INCOME' | 'OUT'; sessions: any[]; onClose: () => void; onDone: () => void }) {
  const navigate = useNavigate();
  const [kind, setKind] = useState<MoveKind>(direction === 'INCOME' ? 'INCOME' : 'EXPENSE');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [rawCategory, setCategory] = useState(OTHER);
  // Las mismas categorías que Gastos, para que allá se clasifiquen igual
  const ownCategories = useExpenseCategories();
  const category = currentName(ownCategories, rawCategory);
  const names = activeNames(ownCategories);
  const categories = names.includes(category) ? names : [...names, category];
  const [sessionId, setSessionId] = useState(sessions[0]?.id || '');
  const [busy, setBusy] = useState(false);

  const value = parseMoneyText(amount);
  const save = async () => {
    if (!(value > 0)) { toast.error('Ingresá un monto válido'); return; }
    if (!reason.trim()) { toast.error('Escribí el motivo'); return; }
    setBusy(true);
    try {
      const text = reason.trim().toUpperCase();
      // Mismo formato que la caja y el celular, así se lee igual en Gastos y en los cierres
      const description = kind === 'INCOME' ? text : `[${kind === 'EXPENSE' ? category : 'Otro'}] ${text} | METODO: CASH`;
      await api.post(`/cash/${sessionId}/movement`, { type: kind, amount: value, description });
      toast.success(`${KIND_LABEL[kind]} registrado`);
      onDone();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'No se pudo registrar');
    } finally {
      setBusy(false);
    }
  };

  const label = 'block text-[12.5px] font-semibold text-slate-600 mb-1';
  const field = `${ui.field} w-full h-10`;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); save(); }}
        className="w-full max-w-md bg-white rounded-2xl shadow-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-slate-900">{direction === 'INCOME' ? 'Registrar ingreso' : 'Registrar egreso'}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer"><X className="w-4 h-4 text-slate-500" /></button>
        </div>

        {sessions.length === 0 ? (
          <EmptyState compacto dibujo="plata" title="No hay cajas abiertas" description="Abrí una caja desde el punto de venta para poder registrar movimientos." action={<button type="button" onClick={() => navigate('/pos')} className={`${ui.btn} ${ui.btnPrimary}`}>Ir a la caja</button>} className="py-4" />
        ) : (
          <>
            {direction === 'OUT' && (
              <div>
                <Segmented<MoveKind> options={[{ id: 'EXPENSE', label: 'Gasto del negocio' }, { id: 'WITHDRAWAL', label: 'Retiro de efectivo' }]} value={kind} onChange={setKind} />
                <p className="text-[12.5px] text-slate-500 mt-1.5">
                  {kind === 'EXPENSE' ? 'Se paga algo del negocio: aparece en Gastos y baja la ganancia.' : 'La plata sale de la caja pero no es un gasto: al banco o un socio que retira.'}
                </p>
              </div>
            )}
            <div>
              <label className={label}>Monto en efectivo</label>
              <MoneyField bare className={field} autoFocus placeholder="0" value={amount} onChange={(n) => setAmount(n === '' ? '' : String(n))} />
            </div>
            {kind === 'EXPENSE' && (
              <div>
                <label className={label}>Categoría</label>
                <select className={field} value={category} onChange={(e) => setCategory(e.target.value)}>
                  {categories.map((c) => <option key={c}>{c}</option>)}
                </select>
                <EditExpenseCategories className="mt-1.5" onAdded={setCategory} />
              </div>
            )}
            <div>
              <label className={label}>Motivo</label>
              <input className={field} placeholder={direction === 'INCOME' ? 'Ej.: cambio para la caja' : 'Ej.: pago de luz'} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            {(sessions.length > 1 || sessions[0]?.fund) && (
              <div>
                <label className={label}>Caja</label>
                <select className={field} value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
                  {sessions.map((s) => <option key={s.id} value={s.id}>{s.fund ? s.terminalName : `${s.terminalName} · ${money(s.expectedAmount)}`}</option>)}
                </select>
              </div>
            )}
            <button type="submit" disabled={busy} className={`${ui.btn} ${ui.btnPrimary} w-full h-11`}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Registrar {value > 0 ? money(value) : ''}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
