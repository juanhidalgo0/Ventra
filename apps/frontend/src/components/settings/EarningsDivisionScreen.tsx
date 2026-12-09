import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Minus, Plus, RefreshCw, Trash2, Users2 } from 'lucide-react';
import api from '../../services/api';
import { setStoreSetting } from '../../services/storeSettings';
import { PageHeader, Panel, Segmented, ui } from '../ui/Page';
import { Button, IconButton } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import ExportButtons from '../common/ExportButtons';
import { periodLabel, type Report } from '../../utils/report';

interface ProfitSplit {
  revenue: number;
  cost: number;
  expenses: number;
  goodsPayments: number;
  profit: number;
  salesCount: number;
  noCostRevenue: number;
  noCostProducts: number;
}
interface Partner { name: string; percentage: number }
type Period = 'month' | 'lastMonth' | 'custom';

const MAX_PARTNERS = 20;
const money = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n || 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Partes iguales que suman justo 100: el último socio se lleva los centésimos que sobran. */
const equalShares = (count: number) => {
  const base = Math.floor((100 / count) * 100) / 100;
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? round2(100 - base * (count - 1)) : base));
};

const readPartners = (): Partner[] => {
  try {
    const saved = JSON.parse(localStorage.getItem('earnings_division_partners') || 'null');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch { /* config corrupta: los valores de siempre */ }
  return [{ name: 'Socio 1', percentage: 50 }, { name: 'Socio 2', percentage: 50 }];
};

const dayInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * División de ganancias: cuánto le toca a cada socio de lo que ganó el negocio en el período.
 * Los socios y sus porcentajes son del comercio: viajan a las otras cajas.
 */
export default function EarningsDivisionScreen() {
  const [period, setPeriod] = useState<Period>('month');
  const [fromDate, setFromDate] = useState(() => { const d = new Date(); return dayInput(new Date(d.getFullYear(), d.getMonth(), 1)); });
  const [toDate, setToDate] = useState(() => dayInput(new Date()));
  const [data, setData] = useState<ProfitSplit | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [partners, setPartners] = useState<Partner[]>(readPartners);

  // Se guarda cuando se cambian los socios, no al abrir (los valores por defecto pisaban los de otra caja)
  const partnersTouched = useRef(false);
  useEffect(() => {
    if (partnersTouched.current) setStoreSetting('earnings_division_partners', JSON.stringify(partners));
    partnersTouched.current = true;
  }, [partners]);

  const range = useMemo(() => {
    const now = new Date();
    if (period === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: now };
    if (period === 'lastMonth') return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999) };
    if (!fromDate || !toDate) return null;
    return { from: new Date(`${fromDate}T00:00:00`), to: new Date(`${toDate}T23:59:59.999`) };
  }, [period, fromDate, toDate]);

  const load = () => {
    if (!range) return;
    setLoading(true);
    setError(false);
    api.get('/sales/profit-split', { params: { from: range.from.toISOString(), to: range.to.toISOString() } })
      .then(({ data }) => setData(data))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  };
  useEffect(load, [range]);

  const setCount = (count: number) => {
    const next = Math.max(1, Math.min(MAX_PARTNERS, count));
    setPartners((prev) => {
      if (next === prev.length) return prev;
      if (next < prev.length) return prev.slice(0, next);
      return [...prev, ...Array.from({ length: next - prev.length }, (_, i) => ({ name: `Socio ${prev.length + i + 1}`, percentage: 0 }))];
    });
  };
  const update = (i: number, patch: Partial<Partner>) => setPartners((prev) => prev.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const shareEqually = () => {
    const shares = equalShares(partners.length);
    setPartners((prev) => prev.map((p, i) => ({ ...p, percentage: shares[i] })));
  };

  const sum = round2(partners.reduce((s, p) => s + (p.percentage || 0), 0));
  const valid = Math.abs(sum - 100) < 0.01;
  // A pérdida no se reparte nada: cada socio queda en cero y se avisa arriba
  const toShare = Math.max(0, data?.profit || 0);

  /** El cálculo y lo que le toca a cada socio, en Excel o PDF */
  const buildReport = (): Report | null => {
    if (!data || !range) return null;
    const label = periodLabel(range.from, range.to);
    const notes = ['Incluye lo vendido fiado y usa el costo actual de cada producto.'];
    if (data.goodsPayments > 0) notes.push(`Los ${money(data.goodsPayments)} pagados en mercadería no se restan como gasto porque ya están en el costo.`);
    if (data.noCostProducts > 0) notes.push(`Atención: ${money(data.noCostRevenue)} en ventas de ${data.noCostProducts} productos sin costo cargado; la ganancia real es menor.`);
    if (!valid) notes.push(`Los porcentajes suman ${sum}% (no 100%).`);
    if (data.profit < 0) notes.push('El período dio pérdida: no hay nada para repartir.');
    return {
      title: 'División de ganancias',
      subtitle: label,
      fileName: `División de ganancias ${label}`,
      summary: [
        { label: `Ventas (${data.salesCount})`, value: data.revenue, type: 'money' },
        { label: 'Costo de lo vendido', value: data.cost, type: 'money' },
        { label: 'Gastos del negocio', value: data.expenses, type: 'money' },
        { label: data.profit < 0 ? 'Pérdida' : 'Ganancia a repartir', value: data.profit, type: 'money', tone: data.profit < 0 ? 'bad' : 'good' },
      ],
      tables: [{
        title: 'Socios',
        columns: [{ header: 'Socio' }, { header: 'Porcentaje', type: 'percent' }, { header: 'Le corresponde', type: 'money' }],
        rows: partners.map((p, i) => [p.name || `Socio ${i + 1}`, p.percentage || 0, toShare * ((p.percentage || 0) / 100)]),
        totals: ['Total', sum, toShare * (sum / 100)],
      }],
      notes,
    };
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="ancho-pagina mx-auto px-4 sm:px-6 py-6 space-y-5">
        <PageHeader
          title="División de ganancias"
          description="Cuánto le corresponde a cada socio de lo que ganó el negocio."
          actions={<><ExportButtons build={buildReport} disabled={!data} /><Button icon={RefreshCw} onClick={load} loading={loading}>Actualizar</Button></>}
        />

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <Segmented<Period> options={[{ id: 'month', label: 'Este mes' }, { id: 'lastMonth', label: 'Mes pasado' }, { id: 'custom', label: 'Elegir fechas' }]} value={period} onChange={setPeriod} />
          {period === 'custom' && (
            <div className="flex items-center gap-2">
              <input type="date" aria-label="Desde" className={ui.field} value={fromDate} max={toDate} onChange={(e) => setFromDate(e.target.value)} />
              <span className="text-chico text-slate-500">al</span>
              <input type="date" aria-label="Hasta" className={ui.field} value={toDate} min={fromDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-500/10 dark:border-red-500/30 px-4 py-3 text-chico font-medium text-red-700 dark:text-red-300">No se pudo calcular la ganancia. Probá de nuevo con Actualizar.</div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 items-start">
          <Panel className="lg:col-span-2" title="Ganancia del período">
            {!data ? (
              loading ? (
                <div className="space-y-3 py-1">
                  {[0, 1, 2].map((i) => <Skeleton key={i} className="h-4 w-full" />)}
                  <Skeleton className="h-7 w-2/3 ml-auto" />
                </div>
              ) : (
                <p className="py-6 text-center text-chico text-slate-500">Sin datos</p>
              )
            ) : (
              <div className="space-y-2 text-cuerpo">
                <Row label={`Ventas (${data.salesCount})`} value={money(data.revenue)} />
                <Row label="Costo de lo vendido" value={`− ${money(data.cost)}`} />
                <Row label="Gastos del negocio" value={`− ${money(data.expenses)}`} />
                <div className="flex items-baseline justify-between gap-3 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                  <span className="font-semibold text-slate-900 dark:text-white">{data.profit < 0 ? 'Pérdida' : 'Ganancia a repartir'}</span>
                  <span className={`text-[22px] font-bold tabular-nums tracking-tight ${data.profit < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>{money(data.profit)}</span>
                </div>
                <p className="text-chico text-slate-500 leading-relaxed pt-1">
                  Incluye lo vendido fiado y usa el costo actual de cada producto.
                  {data.goodsPayments > 0 && ` Los ${money(data.goodsPayments)} pagados en mercadería no se restan como gasto porque ya están en el costo.`}
                </p>
                {data.noCostProducts > 0 && (
                  <p className="flex gap-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-3 py-2 text-chico font-medium text-amber-800 dark:text-amber-300 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{money(data.noCostRevenue)} en ventas de {data.noCostProducts} {data.noCostProducts === 1 ? 'producto' : 'productos'} sin costo cargado: la ganancia real es menor. Cargá los costos antes de repartir.</span>
                  </p>
                )}
              </div>
            )}
          </Panel>

          <Panel
            className="lg:col-span-3"
            title="Socios"
            icon={Users2}
            action={<Button onClick={shareEqually} className="!h-8">Partes iguales</Button>}
          >
            <div className="flex items-center justify-between gap-3 pb-3">
              <span className="text-chico font-medium text-slate-600 dark:text-slate-300">Cantidad de socios</span>
              <div className="flex items-center gap-1">
                <IconButton icon={Minus} label="Un socio menos" onClick={() => setCount(partners.length - 1)} disabled={partners.length <= 1} className="border border-slate-200 dark:border-slate-700" />
                <span className="w-9 text-center text-medio font-bold text-slate-900 dark:text-white tabular-nums">{partners.length}</span>
                <IconButton icon={Plus} label="Un socio más" onClick={() => setCount(partners.length + 1)} disabled={partners.length >= MAX_PARTNERS} className="border border-slate-200 dark:border-slate-700" />
              </div>
            </div>

            <div className="space-y-2">
              {partners.map((p, i) => (
                <div key={i} className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 p-2">
                  <input
                    aria-label={`Nombre del socio ${i + 1}`}
                    className={`${ui.field} flex-1 min-w-[140px]`}
                    value={p.name}
                    placeholder={`Socio ${i + 1}`}
                    onChange={(e) => update(i, { name: e.target.value })}
                  />
                  <div className="relative w-24 shrink-0">
                    <input
                      aria-label={`Porcentaje de ${p.name || `socio ${i + 1}`}`}
                      type="number" min="0" max="100" step="any"
                      className={`${ui.field} !w-full !pr-6 text-right`}
                      placeholder="0"
                      value={p.percentage || ''}
                      onChange={(e) => update(i, { percentage: Math.max(0, parseFloat(e.target.value) || 0) })}
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-chico text-slate-400 pointer-events-none">%</span>
                  </div>
                  <p className="flex-1 sm:flex-none sm:w-32 text-right text-medio font-bold text-slate-900 dark:text-white tabular-nums">{money(toShare * ((p.percentage || 0) / 100))}</p>
                  {partners.length > 1 && (
                    <IconButton icon={Trash2} label={`Quitar a ${p.name || `socio ${i + 1}`}`} onClick={() => setPartners((prev) => prev.filter((_, j) => j !== i))} className="shrink-0 hover:!text-red-600 hover:!bg-red-50" />
                  )}
                </div>
              ))}
            </div>

            <p className={`mt-3 rounded-xl px-3 py-2 text-chico font-medium ${valid ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'}`}>
              {valid ? 'Los porcentajes suman 100%.' : sum < 100 ? `Suman ${sum}%: falta repartir ${round2(100 - sum)}%.` : `Suman ${sum}%: sobran ${round2(sum - 100)}%.`}
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-slate-600 dark:text-slate-400">{label}</span>
      <span className="font-semibold text-slate-900 dark:text-white tabular-nums">{value}</span>
    </div>
  );
}
