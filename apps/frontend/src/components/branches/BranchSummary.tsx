import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Lock, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import type { GroupStore } from '../layout/StoreSwitcher';
import { branchesApi, type PanelData, type Period, type StoreNumbers } from '../../services/branches';
import { Panel } from '../ui/Page';
import { Money } from '../ui/Money';
import { Button } from '../ui/Button';
import { Chip } from '../ui/StatusChip';
import { Skeleton } from '../ui/Skeleton';
import { METHOD_LABELS, qty } from '../mobile/ui';
import { BranchName } from './BranchesScreen';

const PERIODS: { id: Period; label: string; versus: string }[] = [
  { id: 'today', label: 'Hoy', versus: 'que hace una semana a esta hora' },
  { id: 'yesterday', label: 'Ayer', versus: 'que el mismo día de la semana anterior' },
  { id: 'week', label: '7 días', versus: 'que los 7 días anteriores' },
  { id: 'month', label: 'Este mes', versus: 'que a esta altura del mes pasado' },
  { id: 'lastmonth', label: 'Mes pasado', versus: 'que el mes anterior' },
];
const REFRESH_MS = 2 * 60 * 1000;

const ago = (iso: string | null) => {
  if (!iso) return 'todavía no subió datos';
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (min < 2) return 'al día';
  if (min < 60) return `último dato hace ${min} min`;
  if (min < 48 * 60) return `último dato hace ${Math.round(min / 60)} h`;
  return `último dato hace ${Math.round(min / 1440)} días`;
};
const sum = (list: StoreNumbers[], f: (s: StoreNumbers) => number) => list.reduce((t, s) => t + f(s), 0);

function Delta({ now, before, versus }: { now: number; before: number; versus: string }) {
  if (!(before > 0)) return <span className="text-[12.5px] text-slate-500 dark:text-slate-400">Sin ventas para comparar</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-slate-500 dark:text-slate-400">
      <span className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap ${up ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}><Icon className="w-3.5 h-3.5" />{Math.abs(pct)}% {up ? 'más' : 'menos'}</span>
      <span>{versus}</span>
    </span>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[12px] text-slate-500 dark:text-slate-400">{label}</p>
      <p className="text-[15px] font-semibold text-slate-900 dark:text-white truncate">{children}</p>
    </div>
  );
}

export default function BranchSummary({ stores, onEnter, onPin }: { stores: GroupStore[]; onEnter: (s: GroupStore) => void; onPin: (s: GroupStore) => void }) {
  const [period, setPeriod] = useState<Period>('today');
  const [data, setData] = useState<PanelData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const run = useRef(0);

  const load = useCallback((p: Period) => {
    const mine = ++run.current;
    setLoading(true); setError('');
    branchesApi.panel(p).then((d) => { if (mine === run.current) setData(d); }, (e) => { if (mine === run.current) setError(e.message); })
      .finally(() => { if (mine === run.current) setLoading(false); });
  }, []);
  useEffect(() => { setData(null); load(period); }, [period, load]);
  // Se actualiza solo mientras se la mira
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(period); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [period, load]);

  const versus = PERIODS.find((p) => p.id === period)!.versus;
  const good = useMemo(() => (data?.stores || []).filter((s) => !s.error), [data]);
  const total = sum(good, (s) => s.revenue);
  const tickets = sum(good, (s) => s.tickets);
  const methods = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of good) for (const [k, v] of Object.entries(s.methods)) m[METHOD_LABELS[k] || k] = (m[METHOD_LABELS[k] || k] || 0) + v;
    return Object.entries(m).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  }, [good]);
  const nameOf = (uid: string) => stores.find((s) => s.uid === uid)?.name || 'Comercio';
  const partial = !!data && (data.locked.length > 0 || data.stores.some((s) => s.error));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide flex-1 min-w-0" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <button key={p.id} type="button" aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}
              className={`h-9 px-3.5 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors ${period === p.id
                ? 'bg-rose-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'}`}>
              {p.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => load(period)} disabled={loading} aria-label="Actualizar" title="Actualizar" className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 shrink-0">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-4 py-3 text-[13px] text-red-700 dark:text-red-300">
          <span>{error}</span><Button onClick={() => load(period)}>Reintentar</Button>
        </div>
      )}

      {!data && !error && <><Skeleton className="h-36 rounded-2xl" /><div className="grid md:grid-cols-2 gap-4"><Skeleton className="h-72 rounded-2xl" /><Skeleton className="h-72 rounded-2xl" /></div></>}

      {data && (
        <>
          <Panel>
            <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">{partial ? 'Ventas de las sucursales que se ven' : 'Ventas de todas las sucursales'}</p>
            <div className="mt-1 text-[36px] sm:text-[42px] font-bold leading-tight text-slate-900 dark:text-white"><Money value={total} total /></div>
            <Delta now={total} before={sum(good, (s) => s.prevRevenue)} versus={versus} />
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Fact label="Ganancia"><Money value={sum(good, (s) => s.profit)} /></Fact>
              <Fact label="Tickets">{tickets.toLocaleString('es-AR')}</Fact>
              <Fact label="Ticket promedio"><Money value={tickets ? total / tickets : 0} centavos="nunca" /></Fact>
              <Fact label="Gastos"><Money value={sum(good, (s) => s.expenses)} /></Fact>
            </div>
          </Panel>

          <div className="grid md:grid-cols-2 gap-4">
            {stores.map((s) => {
              const x = data.stores.find((d) => d.uid === s.uid);
              if (data.locked.includes(s.uid) || !x || x.error) {
                const isLocked = data.locked.includes(s.uid);
                return (
                  <Panel key={s.uid} title={<BranchName store={s} />}>
                    <p className="text-[13px] text-slate-500 dark:text-slate-400">{isLocked ? 'Este comercio pide PIN para verlo.' : 'No se pudieron leer sus datos. Probá actualizar en un rato.'}</p>
                    {isLocked && <Button className="mt-3" icon={Lock} onClick={() => onPin(s)}>Poner el PIN</Button>}
                  </Panel>
                );
              }
              const share = total > 0 ? Math.round((x.revenue / total) * 100) : 0;
              return (
                <Panel key={s.uid} title={<BranchName store={s} />} action={<span className="text-[12px] text-slate-500 dark:text-slate-400 whitespace-nowrap">{ago(x.lastSyncAt)}</span>}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[26px] font-bold text-slate-900 dark:text-white"><Money value={x.revenue} total /></span>
                    <span className="text-[13px] text-slate-500 dark:text-slate-400 whitespace-nowrap">{share}% del total</span>
                  </div>
                  <div className="mt-2 mb-2 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden" aria-hidden="true"><div className="h-full rounded-full bg-rose-600" style={{ width: `${share}%` }} /></div>
                  <Delta now={x.revenue} before={x.prevRevenue} versus={versus} />
                  <div className="mt-4 grid grid-cols-3 gap-3">
                    <Fact label="Ganancia"><Money value={x.profit} centavos="nunca" /></Fact>
                    <Fact label="Tickets">{x.tickets.toLocaleString('es-AR')}</Fact>
                    <Fact label="Promedio"><Money value={x.tickets ? x.revenue / x.tickets : 0} centavos="nunca" /></Fact>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    {x.sessions.length === 0 && <p className="text-[13px] text-slate-500 dark:text-slate-400">Sin cajas abiertas</p>}
                    {x.sessions.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-3 text-[13px]">
                        <span className="min-w-0 truncate text-slate-700 dark:text-slate-300"><b className="font-semibold">{c.who || c.terminal}</b>{c.who && c.terminal ? ` · ${c.terminal}` : ''}{c.openedAt ? ` · desde las ${new Date(c.openedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}` : ''}</span>
                        <span className="text-slate-900 dark:text-white font-semibold whitespace-nowrap"><Money value={c.cash} /> <span className="font-normal text-slate-500 dark:text-slate-400">en el cajón</span></span>
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {x.lowStock !== null && <Chip tono={x.lowStock ? 'dorado' : 'marca'}>{x.lowStock ? `${x.lowStock.toLocaleString('es-AR')} para reponer` : 'Stock completo'}</Chip>}
                      {x.debt.total > 0 && <Chip tono="gris">Te deben <Money value={x.debt.total} centavos="nunca" /></Chip>}
                    </div>
                  </div>
                  <div className="mt-4">
                    {s.current ? <p className="text-[13px] text-slate-500 dark:text-slate-400">Estás en este comercio</p>
                      : <Button iconRight={ArrowRight} onClick={() => onEnter(s)}>Entrar a {s.name}</Button>}
                  </div>
                </Panel>
              );
            })}
          </div>

          <div className="grid md:grid-cols-2 gap-4 items-start">
            <Panel title="Lo más vendido">
              {data.top.length === 0 ? <p className="text-[13px] text-slate-500 dark:text-slate-400">Todavía no hay ventas en este período.</p> : (
                <ol className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.top.map((t) => (
                    <li key={t.name} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-slate-900 dark:text-white truncate">{t.name}</p>
                        <p className="text-[12px] text-slate-500 dark:text-slate-400">{Object.entries(t.by).sort((a, b) => b[1] - a[1]).map(([uid, v], i) => <span key={uid}>{i > 0 && ' · '}{nameOf(uid)} <Money value={v} centavos="nunca" /></span>)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[13.5px] font-semibold text-slate-900 dark:text-white"><Money value={t.total} centavos="nunca" /></p>
                        <p className="text-[12px] text-slate-500 dark:text-slate-400 tabular-nums">{qty(t.qty)} vendidos</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
            <Panel title="Cómo te pagaron">
              {methods.length === 0 ? <p className="text-[13px] text-slate-500 dark:text-slate-400">Todavía no hay cobros en este período.</p> : (
                <ul className="space-y-2.5">
                  {methods.map(([m, v]) => (
                    <li key={m} className="flex items-center justify-between gap-3 text-[13.5px]"><span className="text-slate-600 dark:text-slate-300">{m}</span><span className="font-semibold text-slate-900 dark:text-white"><Money value={v} /></span></li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
