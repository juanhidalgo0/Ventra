import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChefHat, CircleHelp, Gem, Star, ThumbsDown, TrendingUp, Users } from 'lucide-react';
import api from '../../services/api';
import { IconButton } from '../ui/Button';
import { Panel, Segmented, StatCard } from '../ui/Page';
import { money, qty } from '../mobile/ui';
import { errorText } from './gastroApi';
import { arToday } from './restaurant';
import { STORE_ID_KEY, loadTableFeedback, type TableFeedback } from '../../services/onlineStore';
import { MessageSquareQuote } from 'lucide-react';

type Kind = 'ESTRELLA' | 'CABALLITO' | 'JOYA' | 'REVISAR' | 'SIN_COSTO';
interface Dish { productId: string; name: string; category: string | null; qty: number; revenue: number; unitCost: number | null; profit: number | null; marginPct: number | null; kind: Kind }
interface Report {
  totals: { revenue: number; profit: number; revenueWithCost: number; noCost: number };
  dishes: Dish[];
  staff: { name: string; tables: number; guests: number; sold: number; perTable: number; voided: number; voids: number }[];
  kitchen: { station: string; tickets: number; avgMin: number; p90Min: number }[];
}

/** Qué hacer con cada clase de plato (ingeniería de menú), dicho para el dueño */
const KINDS: Record<Kind, { label: string; icon: any; tone: string; tip: string }> = {
  ESTRELLA: { label: 'Estrella', icon: Star, tone: 'bg-emerald-100 text-emerald-800', tip: 'Vende mucho y deja mucho. Cuidalo: que no falte y que salga siempre igual.' },
  CABALLITO: { label: 'Vende pero deja poco', icon: TrendingUp, tone: 'bg-amber-100 text-amber-900', tip: 'Gusta, pero ganás poco. Probá subirle un poco el precio o achicar el costo de la receta.' },
  JOYA: { label: 'Joya escondida', icon: Gem, tone: 'bg-sky-100 text-sky-800', tip: 'Deja mucho pero se pide poco. Recomendalo, ponelo arriba en la carta o con foto.' },
  REVISAR: { label: 'Para revisar', icon: ThumbsDown, tone: 'bg-red-100 text-red-800', tip: 'Se pide poco y deja poco. Cambialo o sacalo de la carta.' },
  SIN_COSTO: { label: 'Sin costo', icon: CircleHelp, tone: 'bg-slate-100 text-slate-600', tip: 'Cargale la receta o el costo para saber cuánto deja.' },
};

const RANGES = [{ id: '0', label: 'Hoy' }, { id: '6', label: '7 días' }, { id: '29', label: '30 días' }, { id: '89', label: '90 días' }];

/** Cuánto deja cada plato, qué vende cada mozo y cuánto tarda la cocina */
export default function GastroReport() {
  const navigate = useNavigate();
  const [range, setRange] = useState('6');
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<Kind | ''>('');
  useEffect(() => {
    setData(null); setError('');
    api.get(`/gastro/report?from=${arToday(-Number(range))}&to=${arToday()}`).then((r) => setData(r.data)).catch((err) => setError(errorText(err)));
  }, [range]);
  const dishes = data?.dishes.filter((d) => !kind || d.kind === kind) || [];
  const count = (k: Kind) => data?.dishes.filter((d) => d.kind === k).length || 0;
  const margin = data && data.totals.revenueWithCost > 0 ? Math.round((data.totals.profit / data.totals.revenueWithCost) * 100) : null;

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-[1100px] mx-auto p-4 md:p-6 pb-24 space-y-5 pt-[calc(env(safe-area-inset-top)+1rem)]">
        <div className="flex flex-wrap items-center gap-2">
          <IconButton icon={ArrowLeft} label="Volver al salón" size="grande" onClick={() => navigate('/salon')} />
          <h1 className="text-[22px] font-bold tracking-tight text-slate-900 dark:text-white mr-auto">Cuánto deja cada plato</h1>
          <Segmented options={RANGES} value={range} onChange={setRange} />
        </div>
        {error && <p className="rounded-xl bg-red-50 text-red-800 px-4 py-3 text-medio">{error}</p>}
        {!data && !error && <p className="py-16 text-center text-medio text-slate-500">Calculando…</p>}
        {data && (
          <>
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
              <StatCard label="Vendido" value={money(data.totals.revenue)} hint="Cobrado en la caja" />
              <StatCard label="Ganancia de los platos" value={money(data.totals.profit)} hint={margin !== null ? `${margin} % de lo vendido con costo` : 'Falta cargar costos'} valueTone="success" />
              <StatCard label="Estrellas" value={count('ESTRELLA')} hint="Venden mucho y dejan mucho" />
              <StatCard label="Sin costo cargado" value={data.totals.noCost} hint={data.totals.noCost ? 'Cargá receta o costo' : 'Todo con costo'} valueTone={data.totals.noCost ? 'warning' : 'neutral'} />
            </div>

            <Panel title="Platos">
              <div className="flex flex-wrap gap-2 mb-3">
                <button onClick={() => setKind('')} className={`h-10 px-3 rounded-xl text-medio font-semibold ${!kind ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>Todos ({data.dishes.length})</button>
                {(Object.keys(KINDS) as Kind[]).filter((k) => count(k)).map((k) => {
                  const K = KINDS[k];
                  return <button key={k} onClick={() => setKind(kind === k ? '' : k)} className={`h-10 px-3 rounded-xl text-medio font-semibold inline-flex items-center gap-1.5 ${kind === k ? 'ring-2 ring-slate-900 dark:ring-white' : ''} ${K.tone}`}><K.icon className="size-4" /> {K.label} ({count(k)})</button>;
                })}
              </div>
              {kind && <p className="mb-3 text-medio text-slate-700 dark:text-slate-200">{KINDS[kind].tip}</p>}
              {!dishes.length ? <p className="py-8 text-center text-medio text-slate-500">No se vendieron platos en estos días.</p> : (
                <div className="overflow-x-auto -mx-1">
                  <table className="w-full text-medio">
                    <thead><tr className="text-left text-chico text-slate-500 border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2 px-1 font-semibold">Plato</th><th className="py-2 px-1 font-semibold text-right">Vendidos</th><th className="py-2 px-1 font-semibold text-right">Vendido</th>
                      <th className="py-2 px-1 font-semibold text-right">Costo c/u</th><th className="py-2 px-1 font-semibold text-right">Ganancia</th><th className="py-2 px-1 font-semibold text-right">Margen</th>
                    </tr></thead>
                    <tbody>
                      {dishes.map((d) => {
                        const K = KINDS[d.kind];
                        return (
                          <tr key={d.productId} className="border-b border-slate-100 dark:border-slate-800" title={K.tip}>
                            <td className="py-2 px-1">
                              <span className="block font-semibold text-slate-900 dark:text-white">{d.name}</span>
                              <span className={`inline-flex items-center gap-1 mt-0.5 rounded-md px-1.5 text-[11.5px] font-bold ${K.tone}`}><K.icon className="size-3" /> {K.label}</span>
                            </td>
                            <td className="py-2 px-1 text-right tabular-nums">{qty(d.qty)}</td>
                            <td className="py-2 px-1 text-right tabular-nums">{money(d.revenue)}</td>
                            <td className="py-2 px-1 text-right tabular-nums text-slate-500">{d.unitCost === null ? '—' : money(d.unitCost)}</td>
                            <td className="py-2 px-1 text-right tabular-nums font-semibold">{d.profit === null ? '—' : money(d.profit)}</td>
                            <td className={`py-2 px-1 text-right tabular-nums ${d.marginPct !== null && d.marginPct < 50 ? 'text-amber-700' : ''}`}>{d.marginPct === null ? '—' : `${Math.round(d.marginPct)} %`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-3 text-chico text-slate-500">El costo sale de la receta del plato (sus ingredientes al costo de hoy) o del costo cargado en el producto.</p>
            </Panel>

            <div className="grid gap-5 lg:grid-cols-2">
              <Panel title="Mozos" icon={Users}>
                {!data.staff.length ? <p className="text-medio text-slate-500">Todavía no hay mesas en estos días.</p> : (
                  <table className="w-full text-medio">
                    <thead><tr className="text-left text-chico text-slate-500 border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2 font-semibold">Mozo</th><th className="py-2 font-semibold text-right">Mesas</th><th className="py-2 font-semibold text-right">Cargó</th><th className="py-2 font-semibold text-right">Por mesa</th><th className="py-2 font-semibold text-right">Anuló</th>
                    </tr></thead>
                    <tbody>
                      {data.staff.map((s) => (
                        <tr key={s.name} className="border-b border-slate-100 dark:border-slate-800">
                          <td className="py-2 font-semibold text-slate-900 dark:text-white">{s.name}</td>
                          <td className="py-2 text-right tabular-nums">{s.tables}</td>
                          <td className="py-2 text-right tabular-nums">{money(s.sold)}</td>
                          <td className="py-2 text-right tabular-nums">{s.tables ? money(s.perTable) : '—'}</td>
                          <td className={`py-2 text-right tabular-nums ${s.voids ? 'text-red-600' : 'text-slate-400'}`}>{s.voids ? `${s.voids} · ${money(s.voided)}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
              <Panel title="Cocina" icon={ChefHat}>
                {!data.kitchen.length ? <p className="text-medio text-slate-500">Para ver los tiempos, la cocina tiene que tocar "Listo" en su pantalla.</p> : (
                  <ul className="space-y-2">
                    {data.kitchen.map((k) => (
                      <li key={k.station} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5">
                        <span className="font-semibold text-slate-900 dark:text-white capitalize">{k.station}</span>
                        <span className="text-right text-medio"><b className="tabular-nums">{k.avgMin} min</b> promedio <span className="block text-chico text-slate-500">9 de cada 10 en menos de {k.p90Min} min · {k.tickets} comandas</span></span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
            <Feedback days={Number(range) + 1} />
          </>
        )}
      </div>
    </div>
  );
}

/** Lo que opinaron las mesas desde el QR (Firestore, tienda online). Lo de 1 a 3 solo lo ve el dueño */
function Feedback({ days }: { days: number }) {
  const storeId = localStorage.getItem(STORE_ID_KEY);
  const [list, setList] = useState<TableFeedback[] | null>(null);
  useEffect(() => {
    if (!storeId) return;
    setList(null);
    loadTableFeedback(storeId, days).then(setList).catch(() => setList([]));
  }, [storeId, days]);
  if (!storeId || !list) return null;
  const avg = list.length ? list.reduce((t, f) => t + f.stars, 0) / list.length : 0;
  const when = (f: TableFeedback) => (f.createdAt?.toDate ? f.createdAt.toDate().toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
  return (
    <Panel title="Opiniones de las mesas" icon={MessageSquareQuote}>
      {!list.length ? <p className="text-medio text-slate-500">Todavía no hay opiniones. Se piden desde el QR de la mesa cuando el cliente pide la cuenta.</p> : (
        <>
          <p className="text-medio mb-3"><b className="text-[22px] tabular-nums">{avg.toFixed(1).replace('.', ',')}</b> <span className="text-amber-500">★</span> promedio de {list.length} {list.length === 1 ? 'opinión' : 'opiniones'} · {list.filter((f) => f.stars <= 3).length} para mejorar</p>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((f) => (
              <li key={f.id} className="py-2.5 flex gap-3">
                <span className={`shrink-0 w-14 text-medio font-bold tabular-nums ${f.stars <= 3 ? 'text-red-600' : 'text-emerald-700'}`}>{'★'.repeat(f.stars)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-medio text-slate-900 dark:text-white">{f.comment || <span className="text-slate-400">Sin comentario</span>}</span>
                  <span className="block text-chico text-slate-500">{/^\d+$/.test(f.table) ? `Mesa ${f.table}` : f.table}{f.name ? ` · ${f.name}` : ''} · {when(f)}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
