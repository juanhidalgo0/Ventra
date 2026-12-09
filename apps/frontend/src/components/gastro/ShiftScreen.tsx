import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, HandCoins, Printer, Trash2, UserRound } from 'lucide-react';
import api from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { Button, IconButton } from '../ui/Button';
import { money } from '../mobile/ui';
import { printDrawing } from '../../utils/ticketPrinter';
import { errorText } from './gastroApi';
import { drawShift } from './prints';
import { arToday, hhmm } from './restaurant';
import TipModal, { TIP_METHODS } from './TipModal';

interface Row {
  name: string; userId: string | null; workRole?: string | null; tables: number; open: number; guests: number; sold: number; voided: number; voids: number;
  tips: Record<string, number>; tipsTotal: number; tipsOwed: number; cash: number;
  list: { id: string; amount: number; method: string; label: string | null; at: string }[];
}
const methodName = (m: string) => TIP_METHODS.find((x) => x.id === m)?.label || m;
const shiftDay = (n: number) => { const d = new Date(`${arToday()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Cierre del turno de cada mozo: mesas, lo que cargó, lo anulado, sus propinas y lo que tiene que
 * rendir. El dueño ve a todos; cada mozo, lo suyo.
 */
export default function ShiftScreen() {
  const navigate = useNavigate();
  const isBoss = useAuthStore((s) => s.user?.role === 'ADMIN' || s.user?.role === 'SUPERVISOR');
  const [day, setDay] = useState(arToday());
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tipFor, setTipFor] = useState<string | null>(null);
  const load = useCallback(() => api.get('/gastro/shift', { params: { day } }).then(({ data }) => setRows(data.rows)).catch((err) => { toast.error(errorText(err)); setRows([]); }), [day]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const removeTip = async (id: string) => {
    if (!window.confirm('¿Borrar esta propina?')) return;
    try { await api.post(`/gastro/tips/${id}/delete`); load(); } catch (err) { toast.error(errorText(err)); }
  };

  const print = (r: Row) => printDrawing((w) => drawShift(r, day, w, TIP_METHODS)).catch((err) => toast.error(errorText(err)));

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-[1000px] mx-auto p-4 md:p-6 pt-[calc(env(safe-area-inset-top)+1rem)]">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <IconButton icon={ArrowLeft} label="Volver al salón" onClick={() => navigate('/salon')} />
          <h1 className="text-[22px] font-bold tracking-tight text-slate-900 dark:text-white mr-auto">Cierre de los mozos</h1>
          {[0, -1].map((n) => (
            <button key={n} onClick={() => setDay(shiftDay(n))} className={`h-11 px-4 rounded-xl text-medio font-semibold ${day === shiftDay(n) ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'}`}>{n ? 'Ayer' : 'Hoy'}</button>
          ))}
          <input type="date" value={day} max={arToday()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Elegir el día"
            className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-medio" />
        </div>

        {rows === null && <p className="py-16 text-center text-medio text-slate-500">Cargando…</p>}
        {rows?.length === 0 && <p className="py-16 text-center text-medio text-slate-500">Ese día no hay mesas ni propinas anotadas.</p>}

        <div className="grid gap-3 md:grid-cols-2">
          {rows?.map((r) => (
            <section key={r.name} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <div className="flex items-center gap-2 mb-3">
                <span className="size-10 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center shrink-0"><UserRound className="size-5" /></span>
                <h2 className="text-grande font-bold text-slate-900 dark:text-white mr-auto truncate">{r.name}</h2>
                <IconButton icon={Printer} label={`Imprimir el cierre de ${r.name}`} onClick={() => print(r)} />
              </div>
              {r.open > 0 && <p className="mb-3 rounded-xl bg-amber-50 text-amber-900 px-3 py-2 text-chico font-semibold">Todavía tiene {r.open === 1 ? 'una mesa abierta' : `${r.open} mesas abiertas`}.</p>}
              <dl className="grid grid-cols-3 gap-2 text-center mb-3">
                <Stat label="Mesas" value={String(r.tables)} />
                <Stat label="Cargó" value={money(r.sold)} />
                <Stat label="Anulado" value={r.voids ? money(r.voided) : '—'} warn={r.voids > 2} />
              </dl>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-1.5">
                {TIP_METHODS.filter((m) => r.tips[m.id]).map((m) => <Line key={m.id} label={`Propinas ${m.label.toLowerCase()}`} value={money(r.tips[m.id])} />)}
                <Line label="Propinas en total" value={money(r.tipsTotal)} bold />
                {r.tipsOwed > 0 && <Line label="El local le paga (no fueron en mano)" value={money(r.tipsOwed)} bold accent />}
                {r.cash > 0 && <Line label="Efectivo que cobró él: tiene que rendir" value={money(r.cash)} bold accent />}
              </div>
              {r.list.length > 0 && (
                <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                  {r.list.map((t) => (
                    <li key={t.id} className="py-2 flex items-center gap-2 text-chico">
                      <span className="text-slate-500 tabular-nums w-12">{hhmm(new Date(t.at).getHours() * 60 + new Date(t.at).getMinutes())}</span>
                      <span className="flex-1 truncate text-slate-700 dark:text-slate-200">{t.label || 'Sin mesa'} · {methodName(t.method)}</span>
                      <span className="font-semibold tabular-nums">{money(t.amount)}</span>
                      <button onClick={() => removeTip(t.id)} aria-label="Borrar propina" className="size-8 rounded-full flex items-center justify-center text-slate-400 hover:text-red-600"><Trash2 className="size-4" /></button>
                    </li>
                  ))}
                </ul>
              )}
              {day === arToday() && <Button icon={HandCoins} className="w-full mt-3" onClick={() => setTipFor(r.name)}>Anotar propina</Button>}
            </section>
          ))}
        </div>
        {!isBoss && <p className="mt-4 text-chico text-slate-500">Ves solo lo tuyo. El encargado ve el de todos.</p>}
      </div>
      {tipFor && <TipModal waiter={tipFor} onClose={() => setTipFor(null)} onDone={load} />}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 py-2">
      <dt className="text-[11.5px] text-slate-500">{label}</dt>
      <dd className={`text-medio font-bold tabular-nums ${warn ? 'text-red-600' : 'text-slate-900 dark:text-white'}`}>{value}</dd>
    </div>
  );
}
function Line({ label, value, bold, accent }: { label: string; value: string; bold?: boolean; accent?: boolean }) {
  return <p className={`flex justify-between gap-3 text-chico ${bold ? 'font-bold' : ''} ${accent ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200'}`}><span>{label}</span><span className="tabular-nums">{value}</span></p>;
}
