import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Clock, HandCoins, Loader2, X } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { acceptPendingPayment, fetchPendingPayments, rejectPendingPayment, type PendingPayment } from '../../services/pendingPayments';

const money = (n: number) => `$ ${(Math.round((n || 0) * 100) / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
const LABELS: Record<string, string> = {
  CASH: 'Efectivo', TRANSFER: 'Transferencia', TRANSFERENCIA: 'Transferencia', MERCADOPAGO: 'Mercado Pago',
  CLOVER: 'Tarjeta', CARD: 'Tarjeta', DEBIT: 'Débito', CREDIT: 'Crédito', QR: 'QR',
};
const methodText = (p: PendingPayment) => p.methods.length
  ? p.methods.map((m) => `${LABELS[m.method] || m.method}${p.methods.length > 1 ? ` ${money(m.amount)}` : ''}`).join(' + ')
  : (p.description || '').match(/Método: ([^)]+)/)?.[1] || '';
const when = (d: string) => new Date(d).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Cobros de los empleados que esperan que el dueño los acepte (como la pantalla "Pagos" de Fidel).
 * La plata ya está en la caja de quien cobró; al aceptarlo baja la deuda del cliente.
 * Solo lo ve el administrador y solo aparece si hay alguno.
 */
export default function PendingPaymentsPanel({ onChange, compact = false }: { onChange?: () => void; compact?: boolean }) {
  const isAdmin = useAuthStore((s) => s.user?.role) === 'ADMIN';
  const [items, setItems] = useState<PendingPayment[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!isAdmin) return;
    fetchPendingPayments().then(setItems).catch(() => setItems([]));
  }, [isAdmin]);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

  if (!isAdmin || !items || items.length === 0) return null;
  const total = items.reduce((t, p) => t + p.amount, 0);

  const accept = async (ids: string[]) => {
    setBusy(ids.length > 1 ? 'ALL' : ids[0]);
    let ok = 0;
    for (const id of ids) {
      try { await acceptPendingPayment(id); ok++; } catch (err: any) { toast.error(err?.response?.data?.message || 'No se pudo aceptar el cobro'); }
    }
    if (ok) toast.success(ok === 1 ? 'Cobro aceptado: ya bajó la deuda' : `${ok} cobros aceptados`);
    setBusy(null);
    load(); onChange?.();
  };
  const reject = async (id: string) => {
    setBusy(id);
    try {
      const { data } = await rejectPendingPayment(id);
      if (data?.cashLeft) toast('Cobro rechazado: la deuda queda igual. La caja de ese cobro ya estaba cerrada, así que figura en su cierre: si hace falta, anotá un egreso.', { icon: '⚠️', duration: 9000 });
      else toast.success('Cobro rechazado: la deuda queda igual y se sacó de la caja');
    }
    catch (err: any) { toast.error(err?.response?.data?.message || 'No se pudo rechazar'); }
    setBusy(null); setAsking(null);
    load(); onChange?.();
  };

  return (
    <section aria-label="Cobros por aceptar" className="shrink-0 rounded-2xl border border-amber-300 bg-amber-50/70 dark:bg-amber-500/10 dark:border-amber-500/40 overflow-hidden">
      <div className="px-4 py-3 flex items-center gap-3 flex-wrap">
        <span className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-500/20 flex items-center justify-center shrink-0"><HandCoins className="w-5 h-5 text-amber-700 dark:text-amber-300" /></span>
        <div className="flex-1 min-w-[180px]">
          <p className="text-[14.5px] font-bold text-slate-900 dark:text-white">Cobros por aceptar ({items.length}) · {money(total)}</p>
          <p className="text-[12px] text-slate-600 dark:text-slate-300">La plata está en la caja de quien cobró. Cuando la recibís (o ves la transferencia), aceptalo y baja la deuda del cliente.</p>
        </div>
        {items.length > 1 && (
          <button onClick={() => accept(items.map((p) => p.id))} disabled={!!busy}
            className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer">
            {busy === 'ALL' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Aceptar todos
          </button>
        )}
      </div>
      <div className="divide-y divide-amber-200/70 dark:divide-amber-500/20 border-t border-amber-200/70 dark:border-amber-500/20 bg-white/70 dark:bg-slate-900/40">
        {items.map((p) => (
          <div key={p.id} className={`px-4 py-2.5 flex items-center gap-3 ${compact ? 'flex-wrap' : 'flex-wrap sm:flex-nowrap'}`}>
            <div className="flex-1 min-w-[160px]">
              <p className="text-[13.5px] font-semibold text-slate-900 dark:text-white truncate">{p.client?.name || 'Cliente'}</p>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 flex items-center gap-1 flex-wrap">
                <Clock className="w-3 h-3" /> {when(p.createdAt)}
                {p.user && <> · cobró {p.user.name}</>}
                {methodText(p) && <> · {methodText(p)}</>}
                {p.cashRegister && <> · en la caja {p.cashRegister.name}{p.cashRegister.open ? '' : ' (ya cerrada)'}</>}
              </p>
            </div>
            <span className="text-[15px] font-black tabular-nums text-slate-900 dark:text-white shrink-0">{money(p.amount)}</span>
            {asking === p.id ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[12px] text-slate-600 dark:text-slate-300">¿No llegó la plata?</span>
                <button onClick={() => reject(p.id)} disabled={!!busy} className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-[12.5px] font-bold cursor-pointer">
                  {busy === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Sí, rechazar'}
                </button>
                <button onClick={() => setAsking(null)} className="h-8 px-2.5 rounded-lg text-[12.5px] font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer">No</button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                <button onClick={() => accept([p.id])} disabled={!!busy}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[12.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                  {busy === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Aceptar
                </button>
                <button onClick={() => setAsking(p.id)} disabled={!!busy} title="La plata no llegó: la deuda queda igual y, si la caja sigue abierta, se saca de ahí"
                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 text-[12.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer">
                  <X className="w-3.5 h-3.5" /> Rechazar
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
