import { useMemo, useState } from 'react';
import {
  ComposedChart, BarChart, Bar, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Cell,
} from 'recharts';
import { Panel, Segmented } from '../ui/Page';
import { HIDDEN_MONEY, useMoneyHidden } from '../../utils/hideMoney';

type View = 'day' | 'cumulative' | 'hour' | 'pay';
type Measure = 'money' | 'count';

interface Props {
  /** Días del período (del backend): { date: 'YYYY-MM-DD', sales, profit, count } */
  history: any[];
  /** Los mismos días del período anterior (para comparar) */
  prevHistory: any[];
  byHour: { hour: number; sales: number; count: number }[];
  payByDay: { date: string; method: string; amount: number }[];
  /** Primer y último día a mostrar (hora local) */
  from: Date;
  to: Date;
  filterMode: 'month' | 'day' | 'range';
  prevLabel: string;
  /** Lo vendido en el mismo tramo del período anterior (igual que las tarjetas: hasta la misma hora) */
  prevSameSpan?: { sales: number; count: number } | null;
}

const BRAND = '#0E6E52';
const BRAND_LIGHT = '#34AC7E';
const PROFIT = '#93AE25';
const METHODS: { id: string; label: string; color: string }[] = [
  { id: 'CASH', label: 'Efectivo', color: BRAND },
  { id: 'MERCADOPAGO', label: 'Mercado Pago', color: '#0EA5E9' },
  { id: 'CLOVER', label: 'Tarjeta', color: '#8B5CF6' },
  { id: 'TRANSFER', label: 'Transferencia', color: '#6366F1' },
  { id: 'DEBT', label: 'Cuenta corriente', color: '#EDBE24' },
];

const moneyText = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(v || 0);
const axisText = (v: number) => (Math.abs(v) >= 1_000_000 ? `$${(v / 1_000_000).toLocaleString('es-AR', { maximumFractionDigits: 1 })}M` : Math.abs(v) >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`);
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayLabel = (d: Date) => d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }).replace('.', '');
const dayLong = (d: Date) => d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'short' }).replace('.', '');

/**
 * Gráfico del dashboard con 4 vistas (2026-12-02): por día (barras + ganancia + período anterior
 * punteado), acumulado contra el período anterior, por hora y medios de pago. Sin animaciones
 * (regla de la app liviana) y con los días sin ventas en $0 para no inventar continuidad.
 */
export default function DashboardChart({ history, prevHistory, byHour, payByDay, from, to, filterMode, prevLabel, prevSameSpan }: Props) {
  const hidden = useMoneyHidden();
  const fmtMoney = (v: number) => (hidden ? HIDDEN_MONEY : moneyText(v));
  const fmtAxis = (v: number) => (hidden ? '••' : axisText(v));
  const singleDay = filterMode === 'day';
  const [view, setView] = useState<View>(singleDay ? 'hour' : 'day');
  const [measure, setMeasure] = useState<Measure>('money');
  const activeView: View = singleDay && (view === 'day' || view === 'cumulative') ? 'hour' : view;
  const money = measure === 'money';

  // Todos los días del período, con los vacíos en 0; el anterior alineado por posición (día 1 con día 1)
  const days = useMemo(() => {
    const byKey = new Map(history.map((h) => [h.date, h]));
    const out: any[] = [];
    const today = keyOf(new Date());
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());
    for (let i = 0; d <= end && i < 400; i++, d.setDate(d.getDate() + 1)) {
      const k = keyOf(d);
      const h = byKey.get(k);
      const p = prevHistory[i];
      out.push({
        key: k, label: dayLabel(d), long: dayLong(d), future: k > today, weekend: d.getDay() === 0 || d.getDay() === 6,
        // Los días que todavía no llegaron no dibujan ganancia en 0
        sales: h?.sales || 0, profit: k > today ? null : (h?.profit || 0), count: h?.count || 0,
        prevSales: p?.sales ?? null, prevCount: p?.count ?? null,
      });
    }
    return out;
  }, [history, prevHistory, from, to]);

  const hasPrev = prevHistory.length > 0;
  const val = (r: any) => (money ? r.sales : r.count);
  const pastDays = days.filter((d) => !d.future);
  const withSales = pastDays.filter((d) => d.count > 0);
  const avg = withSales.length ? withSales.reduce((t, d) => t + val(d), 0) / withSales.length : 0;
  const best = withSales.reduce((b: any, d) => (!b || val(d) > val(b) ? d : b), null);

  // Acumulado: el actual se corta en hoy; el anterior sigue todo el período
  const cumulative = useMemo(() => {
    let c = 0, p = 0;
    return days.map((d, i) => {
      c += money ? d.sales : d.count;
      const prev = prevHistory[i];
      p += prev ? (money ? prev.sales : prev.count) : 0;
      return { ...d, cur: d.future ? null : c, prev: hasPrev && i < Math.max(prevHistory.length, days.length) ? p : null };
    });
  }, [days, prevHistory, money, hasPrev]);
  const lastCum = [...cumulative].reverse().find((d) => d.cur !== null);

  const hours = useMemo(() => {
    if (!byHour.length) return [];
    const min = Math.min(...byHour.map((h) => h.hour), 8);
    const max = Math.max(...byHour.map((h) => h.hour), 21);
    const m = new Map(byHour.map((h) => [h.hour, h]));
    return Array.from({ length: max - min + 1 }, (_, i) => {
      const h = m.get(min + i);
      return { label: `${min + i} h`, hour: min + i, sales: h?.sales || 0, count: h?.count || 0 };
    });
  }, [byHour]);
  const peak = hours.reduce((b: any, h) => (!b || val(h) > val(b) ? h : b), null);

  const payDays = useMemo(() => {
    const m = new Map<string, any>();
    for (const r of payByDay) {
      const row = m.get(r.date) || {};
      row[r.method] = (row[r.method] || 0) + r.amount;
      m.set(r.date, row);
    }
    return days.map((d) => ({ ...d, ...(m.get(d.key) || {}) }));
  }, [payByDay, days]);
  const usedMethods = METHODS.filter((mt) => payByDay.some((r) => r.method === mt.id && r.amount > 0));

  const tipBox = 'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-[0_8px_24px_-12px_rgba(15,23,42,.3)] px-3 py-2.5 text-[12.5px] min-w-[190px]';
  const Row = ({ c, l, v }: { c: string; l: string; v: string }) => (
    <div className="flex items-center justify-between gap-4 py-0.5">
      <span className="flex items-center gap-1.5 text-slate-500"><span className="w-2 h-2 rounded-full" style={{ background: c }} />{l}</span>
      <span className="font-semibold text-slate-900 dark:text-white">{v}</span>
    </div>
  );

  const DayTip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    const prevV = money ? d.prevSales : d.prevCount;
    const cur = val(d);
    const diff = prevV ? Math.round(((cur - prevV) / prevV) * 100) : null;
    return (
      <div className={tipBox}>
        <p className="font-bold text-slate-900 dark:text-white mb-1 first-letter:uppercase">{d.long}</p>
        <Row c={BRAND} l="Ventas" v={fmtMoney(d.sales)} />
        <Row c={PROFIT} l="Ganancia" v={fmtMoney(d.profit)} />
        <Row c="#94A3B8" l="Tickets" v={String(d.count)} />
        {d.count > 0 && <Row c="#94A3B8" l="Ticket promedio" v={fmtMoney(d.sales / d.count)} />}
        {diff !== null && (
          <p className={`mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 font-semibold ${diff >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
            {diff >= 0 ? '▲' : '▼'} {Math.abs(diff)}% vs. el mismo día del período anterior
          </p>
        )}
      </div>
    );
  };
  const CumTip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    const f = (v: number) => (money ? fmtMoney(v) : `${Math.round(v).toLocaleString('es-AR')} tickets`);
    const diff = d.cur !== null && d.prev ? Math.round(((d.cur - d.prev) / d.prev) * 100) : null;
    return (
      <div className={tipBox}>
        <p className="font-bold text-slate-900 dark:text-white mb-1">Hasta el {d.label}</p>
        {d.cur !== null && <Row c={BRAND} l="Este período" v={f(d.cur)} />}
        {d.prev !== null && <Row c="#94A3B8" l="Período anterior" v={f(d.prev)} />}
        {diff !== null && <p className={`mt-1 font-semibold ${diff >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{diff >= 0 ? '▲' : '▼'} {Math.abs(diff)}%</p>}
      </div>
    );
  };
  const HourTip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const h = payload[0].payload;
    return (
      <div className={tipBox}>
        <p className="font-bold text-slate-900 dark:text-white mb-1">De {h.hour} a {h.hour + 1} h</p>
        <Row c={BRAND} l="Ventas" v={fmtMoney(h.sales)} />
        <Row c="#94A3B8" l="Tickets" v={String(h.count)} />
      </div>
    );
  };
  const PayTip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
      <div className={tipBox}>
        <p className="font-bold text-slate-900 dark:text-white mb-1 first-letter:uppercase">{d.long}</p>
        {usedMethods.map((m) => <Row key={m.id} c={m.color} l={m.label} v={fmtMoney(d[m.id] || 0)} />)}
      </div>
    );
  };

  const axis = { stroke: '#94a3b8', fontSize: 11, tickLine: false, axisLine: false } as const;
  const yAxis = <YAxis {...axis} width={58} tickFormatter={(v) => (money || activeView === 'pay' ? fmtAxis(v) : String(v))} />;

  // Resumen de una línea arriba del gráfico, según la vista
  const headline = (() => {
    if (activeView === 'day') return avg > 0 ? <>Promedio diario <b className="text-slate-900 dark:text-white">{money ? fmtMoney(avg) : `${Math.round(avg)} tickets`}</b>{best && <> · Mejor día <b className="text-slate-900 dark:text-white">{best.label}</b></>}</> : null;
    if (activeView === 'cumulative' && lastCum) {
      // Contra el mismo tramo (hasta la misma hora), como las tarjetas: hoy todavía no terminó
      const base = prevSameSpan ? (money ? prevSameSpan.sales : prevSameSpan.count) : lastCum.prev;
      const diff = base ? Math.round(((lastCum.cur - base) / base) * 100) : null;
      return <>Llevás <b className="text-slate-900 dark:text-white">{money ? fmtMoney(lastCum.cur) : `${lastCum.cur} tickets`}</b>{diff !== null && <span className={diff >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}> {diff >= 0 ? '▲' : '▼'} {Math.abs(diff)}% {prevLabel}</span>}</>;
    }
    if (activeView === 'hour' && peak && val(peak) > 0) return <>Hora pico <b className="text-slate-900 dark:text-white">de {peak.hour} a {peak.hour + 1} h</b></>;
    if (activeView === 'pay' && usedMethods.length) return <>Cómo te pagaron cada día</>;
    return null;
  })();

  const views = singleDay
    ? [{ id: 'hour' as View, label: 'Por hora' }, { id: 'pay' as View, label: 'Medios de pago' }]
    : [{ id: 'day' as View, label: 'Por día' }, { id: 'cumulative' as View, label: 'Acumulado' }, { id: 'hour' as View, label: 'Por hora' }, { id: 'pay' as View, label: 'Medios de pago' }];

  return (
    <Panel
      className="lg:col-span-3"
      title="Ventas"
      action={
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <Segmented options={views} value={activeView} onChange={(v) => setView(v as View)} />
          {activeView !== 'pay' && (
            <Segmented options={[{ id: 'money' as Measure, label: '$' }, { id: 'count' as Measure, label: 'Tickets' }]} value={measure} onChange={(v) => setMeasure(v as Measure)} />
          )}
        </div>
      }
    >
      <div className="flex items-center justify-between gap-3 flex-wrap mb-2 min-h-[20px] text-[12.5px] text-slate-500">
        <span>{headline}</span>
        <span className="flex items-center gap-3">
          {activeView === 'day' && <>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: BRAND_LIGHT }} />{money ? 'Ventas' : 'Tickets'}</span>
            {money && <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 rounded" style={{ background: PROFIT }} />Ganancia</span>}
            {hasPrev && <span className="flex items-center gap-1.5"><span className="w-3 border-t-2 border-dashed" style={{ borderColor: '#94A3B8' }} />Período anterior</span>}
          </>}
          {activeView === 'cumulative' && <>
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 rounded" style={{ background: BRAND }} />Este período</span>
            {hasPrev && <span className="flex items-center gap-1.5"><span className="w-3 border-t-2 border-dashed" style={{ borderColor: '#94A3B8' }} />Período anterior</span>}
          </>}
          {activeView === 'pay' && usedMethods.map((m) => (
            <span key={m.id} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: m.color }} />{m.label}</span>
          ))}
        </span>
      </div>
      <div className="h-[270px] w-full -ml-2">
        <ResponsiveContainer width="100%" height="100%">
          {activeView === 'day' ? (
            <ComposedChart data={days} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="18%">
              <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.18} />
              <XAxis dataKey="label" {...axis} dy={6} minTickGap={14} />
              {yAxis}
              <Tooltip content={<DayTip />} cursor={{ fill: 'rgba(148,163,184,.12)' }} />
              {avg > 0 && <ReferenceLine y={avg} stroke="#94A3B8" strokeDasharray="2 4" />}
              <Bar dataKey={money ? 'sales' : 'count'} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {days.map((d) => (
                  <Cell key={d.key} fill={best && d.key === best.key ? BRAND : d.weekend ? '#5BBF96' : BRAND_LIGHT} />
                ))}
              </Bar>
              {hasPrev && <Line dataKey={money ? 'prevSales' : 'prevCount'} stroke="#94A3B8" strokeWidth={1.75} strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls />}
              {money && <Line dataKey="profit" stroke={PROFIT} strokeWidth={2} dot={false} isAnimationActive={false} />}
            </ComposedChart>
          ) : activeView === 'cumulative' ? (
            <ComposedChart data={cumulative} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="cumFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={BRAND} stopOpacity={0.16} />
                  <stop offset="95%" stopColor={BRAND} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.18} />
              <XAxis dataKey="label" {...axis} dy={6} minTickGap={14} />
              {yAxis}
              <Tooltip content={<CumTip />} cursor={{ stroke: '#cbd5e1', strokeDasharray: '4 4' }} />
              {hasPrev && <Line dataKey="prev" stroke="#94A3B8" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
              <Area dataKey="cur" type="linear" stroke={BRAND} strokeWidth={2.5} fill="url(#cumFill)" dot={false} isAnimationActive={false} connectNulls={false} />
            </ComposedChart>
          ) : activeView === 'hour' ? (
            <BarChart data={hours} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="14%">
              <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.18} />
              <XAxis dataKey="label" {...axis} dy={6} />
              {yAxis}
              <Tooltip content={<HourTip />} cursor={{ fill: 'rgba(148,163,184,.12)' }} />
              <Bar dataKey={money ? 'sales' : 'count'} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {hours.map((h) => <Cell key={h.hour} fill={peak && h.hour === peak.hour ? BRAND : BRAND_LIGHT} />)}
              </Bar>
            </BarChart>
          ) : (
            <BarChart data={payDays} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="18%">
              <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.18} />
              <XAxis dataKey="label" {...axis} dy={6} minTickGap={14} />
              {yAxis}
              <Tooltip content={<PayTip />} cursor={{ fill: 'rgba(148,163,184,.12)' }} />
              {usedMethods.map((m, i) => (
                <Bar key={m.id} dataKey={m.id} stackId="pay" fill={m.color} isAnimationActive={false}
                  radius={i === usedMethods.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}
