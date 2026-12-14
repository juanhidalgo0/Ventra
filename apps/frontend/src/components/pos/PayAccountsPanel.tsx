import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Landmark, ChevronDown, ChevronUp, Scale, X, Loader2 } from 'lucide-react';
import api from '../../services/api';
import MoneyField from '../ui/MoneyField';
import { methodLabel } from '../../utils/paymentMethods';
import { useAuthStore } from '../../stores/authStore';

const money = (n: number) => `$ ${(Math.round((n || 0) * 100) / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Nombre de cada cuenta (el código sale de pay-accounts.ts del servidor). */
export const accountLabel = (code: string) =>
  ({ TRANSFER: 'Transferencias (banco)', MERCADOPAGO: 'Mercado Pago', CHEQUE: 'Cheques', CLOVER: 'Clover (tarjetas)' } as Record<string, string>)[code] || methodLabel(code);

type Account = { code: string; opening: number; income: number; out: number; adjustments: number; balance: number; lastAdjustAt: string | null; lines: { kind: string; text: string; amount: number; at?: string; by?: string | null }[] };

/**
 * Transferencias, Mercado Pago y tarjetas: la plata que no está en el cajón. Por cada medio, con
 * cuánto arrancó el mes, qué entró (ventas y cobros), qué salió (pagos a proveedores, gastos) y
 * cuánto queda. "Poner saldo real" lo deja igual al homebanking (la primera vez, el saldo inicial).
 */
export default function PayAccountsPanel({ month, refreshKey = 0, mobile = false }: { month: Date; refreshKey?: number; mobile?: boolean }) {
  const [data, setData] = useState<{ accounts: Account[]; total: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<Account | null>(null);
  const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
  const isCurrent = key === `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  const load = useCallback(() => {
    api.get('/cash/accounts', { params: { month: key } }).then((r) => setData(r.data)).catch(() => setData({ accounts: [], total: 0 }));
  }, [key]);
  useEffect(() => { setData(null); load(); }, [load, refreshKey]);

  return (
    <section className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${mobile ? '' : 'shadow-sm'}`}>
      <div className="px-4 py-3 flex items-center gap-3 border-b border-slate-100 dark:border-slate-800">
        <span className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-500/15 flex items-center justify-center shrink-0"><Landmark className="w-5 h-5 text-sky-700 dark:text-sky-300" /></span>
        <div className="flex-1 min-w-0">
          <p className="text-[14.5px] font-bold text-slate-900 dark:text-white">Transferencias, Mercado Pago y tarjetas</p>
          <p className="text-[12px] text-slate-500 dark:text-slate-400">La plata que no está en el cajón. {isCurrent ? 'Saldo de hoy' : `Saldo al cierre de ${MONTHS[month.getMonth()]}`}.</p>
        </div>
        {data && data.accounts.length > 0 && <span className="text-[18px] font-black tabular-nums text-slate-900 dark:text-white shrink-0">{money(data.total)}</span>}
      </div>

      {!data ? (
        <p className="px-4 py-5 text-[13px] text-slate-400">Calculando…</p>
      ) : data.accounts.length === 0 ? (
        <p className="px-4 py-5 text-[13px] text-slate-500">Todavía no entró ni salió plata por transferencia, Mercado Pago o tarjeta{isCurrent ? '' : ` en ${MONTHS[month.getMonth()]}`}.</p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {data.accounts.map((a) => {
            const expanded = open === a.code;
            return (
              <div key={a.code}>
                <div className="px-4 py-3 flex items-center gap-3 flex-wrap">
                  <button onClick={() => setOpen(expanded ? null : a.code)} className="flex-1 min-w-[180px] text-left cursor-pointer" aria-expanded={expanded}>
                    <span className="flex items-center gap-1.5 text-[14px] font-semibold text-slate-900 dark:text-white">
                      {accountLabel(a.code)} {expanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                    </span>
                    <span className="block text-[12px] text-slate-500 dark:text-slate-400">
                      Arrancó con {money(a.opening)} · entró <b className="text-emerald-700 dark:text-emerald-400">{money(a.income)}</b> · salió <b className="text-rose-700 dark:text-rose-400">{money(a.out)}</b>
                      {a.adjustments ? <> · ajustes {money(a.adjustments)}</> : null}
                    </span>
                  </button>
                  <span className={`text-[16px] font-black tabular-nums shrink-0 ${a.balance < 0 ? 'text-rose-700' : 'text-slate-900 dark:text-white'}`}>{money(a.balance)}</span>
                  {isCurrent && (
                    <button onClick={() => setAdjusting(a)} title="Dejar el saldo igual al del homebanking o la app"
                      className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 text-[12.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer shrink-0">
                      <Scale className="w-3.5 h-3.5" /> Poner saldo real
                    </button>
                  )}
                </div>
                {expanded && (
                  <div className="px-4 pb-3">
                    {a.lines.length === 0 ? <p className="text-[12.5px] text-slate-500">Sin movimientos este mes.</p> : (
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 divide-y divide-slate-200/70 dark:divide-slate-700">
                        {a.lines.map((l, i) => (
                          <div key={i} className="px-3 py-2 flex items-center gap-3 text-[12.5px]">
                            <span className="flex-1 min-w-0 truncate text-slate-700 dark:text-slate-200">
                              {l.text}
                              {l.at && <span className="text-slate-400"> · {new Date(l.at).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })}</span>}
                              {l.by && <span className="text-slate-400"> · {l.by}</span>}
                            </span>
                            <span className={`font-bold tabular-nums shrink-0 ${l.amount < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{l.amount < 0 ? '−' : '+'}{money(Math.abs(l.amount))}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="px-4 py-2.5 text-[11.5px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
        Entra lo que se cobra con cada medio (ventas y cobros de cuentas corrientes). Sale lo que pagás a proveedores y los gastos con ese medio. Las comisiones de Mercado Pago o del posnet no se descuentan solas: usá "Poner saldo real" cuando mires el banco.
      </p>
      {adjusting && <AdjustModal account={adjusting} onClose={() => setAdjusting(null)} onDone={() => { setAdjusting(null); load(); }} />}
    </section>
  );
}

function AdjustModal({ account, onClose, onDone }: { account: Account; onClose: () => void; onDone: () => void }) {
  const [real, setReal] = useState<number | ''>('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const diff = real === '' ? 0 : Math.round((real - account.balance) * 100) / 100;
  const save = async () => {
    if (real === '') return;
    setBusy(true);
    try {
      await api.post('/cash/accounts/balance', { method: account.code, real, notes: notes.trim() || undefined });
      toast.success(`Saldo de ${accountLabel(account.code)}: ${money(real)}`);
      onDone();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'No se pudo guardar el saldo');
    } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[130] bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); save(); }} className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl shadow-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-slate-900 dark:text-white">Saldo real de {accountLabel(account.code)}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"><X className="w-4 h-4 text-slate-500" /></button>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800 px-4 py-3">
          <p className="text-[12.5px] font-semibold text-slate-500">Según Ventra tendría que haber</p>
          <p className="text-[22px] font-black text-slate-900 dark:text-white tabular-nums">{money(account.balance)}</p>
        </div>
        <label className="block space-y-1.5">
          <span className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">¿Cuánto dice el homebanking o la app hoy?</span>
          <MoneyField autoFocus allowNegative value={real} onChange={setReal} className="!h-11 !text-[18px] font-bold" placeholder="0" />
        </label>
        {real !== '' && diff !== 0 && (
          <p className={`text-[12.5px] font-semibold ${diff > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
            Queda un ajuste de {diff > 0 ? '+' : '−'}{money(Math.abs(diff))} (comisiones, algo que no se cargó…).
          </p>
        )}
        <label className="block space-y-1.5">
          <span className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">Nota <span className="font-normal text-slate-400">(opcional)</span></span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej.: comisiones de Mercado Pago" className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[14px] outline-none focus:border-rose-500" />
        </label>
        <p className="text-[11.5px] text-slate-500">La primera vez, esto es el saldo con el que arrancás. Después, cada tanto, ponelo igual al banco y Ventra sigue sumando y restando desde ahí.</p>
        <button type="submit" disabled={busy || real === ''} className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-[14.5px] font-bold cursor-pointer inline-flex items-center justify-center gap-2">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Guardar saldo
        </button>
      </form>
    </div>
  );
}

/**
 * Al pagar con un medio que no es efectivo: cuánto hay en esa cuenta según Ventra.
 * Solo para el dueño (el resto no ve los saldos).
 */
export function PayAccountHint({ method, amount, dark = false }: { method: string; amount?: number; dark?: boolean }) {
  const isAdmin = useAuthStore((s) => s.user?.role) === 'ADMIN';
  const [info, setInfo] = useState<{ code: string; balance: number } | null>(null);
  useEffect(() => {
    setInfo(null);
    if (!isAdmin || !method || /efectivo|cash/i.test(method)) return;
    api.get('/cash/accounts/balance', { params: { method } }).then((r) => setInfo(r.data || null)).catch(() => setInfo(null));
  }, [method, isAdmin]);
  if (!info) return null;
  const after = Math.round((info.balance - (amount || 0)) * 100) / 100;
  return (
    <div className={`rounded-xl px-3 py-2.5 text-[12.5px] flex items-start gap-2 ${dark ? 'bg-slate-800 text-slate-200' : 'bg-sky-50 border border-sky-200 text-sky-900'}`}>
      <Landmark className="w-4 h-4 shrink-0 mt-0.5" />
      <span>
        En <b>{accountLabel(info.code)}</b> hay <b>{money(info.balance)}</b> según Ventra.
        {amount ? <> Después de este pago quedan <b className={after < 0 ? 'text-rose-700' : ''}>{money(after)}</b>.</> : null}
        {' '}<a href="#/treasury" className="underline font-semibold">Ver en Tesorería</a>
      </span>
    </div>
  );
}
