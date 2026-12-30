import { useState, useLayoutEffect, useRef } from 'react';
import { methodLabel } from '../../utils/paymentMethods';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { 
  DollarSign, 
  ShoppingCart, 
  TrendingUp, 
  AlertTriangle, 
  ArrowUpRight,
  ArrowDownRight,
  Package,
  Calendar,
  ChevronDown,
  PieChart,
  Users,
  Wallet,
  Truck,
  CheckCircle2,
  Clock,
  ArrowRight,
  FileText,
  Calculator,
  Eye,
  EyeOff
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import LowStockAlertsModal from './LowStockAlertsModal';
import { PageHeader, Panel, StatCard, Segmented, ui } from '../ui/Page';
import { YearReviewBanner } from '../yearReview/YearReview';
import { EmptyState } from '../ui/EmptyState';
import { Button } from '../ui/Button';
import { Select, fieldClasses } from '../ui/Field';
import { Money } from '../ui/Money';
import { SkeletonCards, Skeleton } from '../ui/Skeleton';
import ExportButtons from '../common/ExportButtons';
import DashboardChart from './DashboardChart';
import DayTicket from './DayTicket';
import { getSeen, saveSeen, seenOwner } from './lastSeen';
import { HIDDEN_MONEY, HideMoney, useHideMoney } from '../../utils/hideMoney';
import type { Report } from '../../utils/report';

export default function DashboardScreen() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<any>(null);
  // El mismo resumen del período anterior, para las comparaciones de las tarjetas
  const [prevSummary, setPrevSummary] = useState<any>(null);
  // Días del período anterior para el gráfico (línea punteada y acumulado)
  const [prevHistory, setPrevHistory] = useState<any[]>([]);
  const [dashboardData, setDashboardData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  // Mostrando lo último visto: 'loading' mientras llegan los números nuevos, 'failed' si no llegaron
  const [refresh, setRefresh] = useState<'loading' | 'failed' | null>(null);
  const [shownAt, setShownAt] = useState(0);
  const [showLowStock, setShowLowStock] = useState(false);
  const [hidden, toggleHidden] = useHideMoney();

  // Filters State
  const [filterMode, setFilterMode] = useState<'month' | 'day' | 'range'>('month');
  // Los primeros 3 días del mes casi no hay ventas: arranca en el mes anterior completo
  const [selectedMonth, setSelectedMonth] = useState<number>(() => {
    const d = new Date(); return d.getDate() <= 3 ? (d.getMonth() + 11) % 12 : d.getMonth();
  });
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const d = new Date(); return d.getDate() <= 3 && d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear();
  });
  const [selectedDay, setSelectedDay] = useState<string>(new Date().toISOString().split('T')[0]);
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState<string>(new Date().toISOString().split('T')[0]);

  const months = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const years = [2025, 2026, 2027, 2028];

  const getDateRange = () => {
    let from: string = '';
    let to: string = '';
    
    if (filterMode === 'month') {
      const fromDate = new Date(selectedYear, selectedMonth, 1);
      const toDate = new Date(selectedYear, selectedMonth + 1, 0, 23, 59, 59, 999);
      from = fromDate.toISOString();
      to = toDate.toISOString();
    } else if (filterMode === 'day') {
      const fromDate = new Date(selectedDay + 'T00:00:00');
      const toDate = new Date(selectedDay + 'T23:59:59.999');
      from = fromDate.toISOString();
      to = toDate.toISOString();
    } else if (filterMode === 'range') {
      const fromDate = new Date(startDate + 'T00:00:00');
      const toDate = new Date(endDate + 'T23:59:59.999');
      from = fromDate.toISOString();
      to = toDate.toISOString();
    }
    return { from, to };
  };

  /** El período anterior equivalente: el mes anterior (hasta el mismo día si el mes está en curso),
   *  el mismo día de la semana pasada, o un rango del mismo largo justo antes */
  const getPrevRange = () => {
    if (filterMode === 'month') {
      const now = new Date();
      const current = selectedYear === now.getFullYear() && selectedMonth === now.getMonth();
      const from = new Date(selectedYear, selectedMonth - 1, 1);
      const endPrev = new Date(selectedYear, selectedMonth, 0, 23, 59, 59, 999);
      let to = endPrev;
      if (current) {
        to = new Date(selectedYear, selectedMonth - 1, now.getDate(), now.getHours(), now.getMinutes(), 59, 999);
        if (to > endPrev) to = endPrev;
      }
      const name = months[from.getMonth()].toLowerCase();
      // Mes en curso: contra los mismos días del mes anterior ("vs. 1–2 nov")
      return { from: from.toISOString(), to: to.toISOString(), label: current ? `vs. 1–${to.getDate()} ${name.slice(0, 3)}` : `vs. ${name}` };
    }
    if (filterMode === 'day') {
      const from = new Date(selectedDay + 'T00:00:00'); from.setDate(from.getDate() - 7);
      const to = new Date(selectedDay + 'T23:59:59.999'); to.setDate(to.getDate() - 7);
      return { from: from.toISOString(), to: to.toISOString(), label: `vs. el ${from.toLocaleDateString('es-AR', { weekday: 'long' })} pasado` };
    }
    const start = new Date(startDate + 'T00:00:00');
    const end = new Date(endDate + 'T23:59:59.999');
    const len = end.getTime() - start.getTime();
    return { from: new Date(start.getTime() - len - 1).toISOString(), to: new Date(start.getTime() - 1).toISOString(), label: 'vs. el período anterior' };
  };

  /** El período anterior entero (para el gráfico): el mes anterior completo, o el rango anterior */
  const prevFull = () => {
    const p = getPrevRange();
    if (filterMode !== 'month') return { from: p.from, to: p.to };
    return { from: p.from, to: new Date(selectedYear, selectedMonth, 0, 23, 59, 59, 999).toISOString() };
  };
  /** Los días del período anterior en orden y con los vacíos en 0, para alinearlos día 1 con día 1 */
  const prevDays = (hist: any[]) => {
    const { from, to } = prevFull();
    const m = new Map(hist.map((h) => [h.date, h]));
    const out: any[] = [];
    const d = new Date(from); const end = new Date(to);
    d.setHours(0, 0, 0, 0);
    for (let i = 0; d <= end && i < 400; i++, d.setDate(d.getDate() + 1)) {
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const h = m.get(k);
      out.push({ date: k, sales: h?.sales || 0, count: h?.count || 0 });
    }
    return hist.length ? out : [];
  };

  // Antes de pintar: si el período ya se vio, no llega a verse la pantalla gris
  useLayoutEffect(() => {
    loadData();
  }, [filterMode, selectedMonth, selectedYear, selectedDay, startDate, endDate]);

  // Si se cambia de período antes de que termine, la respuesta vieja no pisa a la nueva
  const loadSeq = useRef(0);
  const loadData = async () => {
    const seq = ++loadSeq.current;
    const stale = () => seq !== loadSeq.current;
    const { from, to } = getDateRange();
    const key = `${from}|${to}`;
    const who = seenOwner();
    const last = getSeen(key);
    setSummary(last?.summary ?? null);
    setDashboardData(last?.dashboard ?? null);
    setPrevSummary(last?.prevSummary ?? null);
    setPrevHistory(last?.prevHistory ?? []);
    setShownAt(last?.at ?? 0);
    setIsLoading(!last);
    setRefresh(last ? 'loading' : null);
    // tz: los días y el mes en la hora del comercio, no en UTC
    const tz = new Date().getTimezoneOffset();
    let summaryNow: any = {}, dashboardNow: any = {};
    try {
      const [resSummary, resDashboard] = await Promise.all([
        api.get('/sales/today-summary', { params: { from, to, tz } }),
        api.get('/sales/dashboard', { params: { from, to, tz } }),
      ]);
      if (stale()) return;
      summaryNow = resSummary.data || {};
      dashboardNow = resDashboard.data || {};
      setSummary(summaryNow);
      setDashboardData(dashboardNow);
    } catch {
      if (stale()) return;
      // Con números a la vista no se pisan con ceros: se avisa de qué hora son
      if (last) { setRefresh('failed'); return; }
      setSummary({});
      setDashboardData({});
      setIsLoading(false);
      return;
    }
    setIsLoading(false);
    setRefresh(null);
    const at = Date.now();
    saveSeen(who, key, { summary: summaryNow, dashboard: dashboardNow, prevSummary: last?.prevSummary ?? null, prevHistory: last?.prevHistory ?? [], at });

    // Las comparaciones llegan después, sin demorar la pantalla
    const prev = getPrevRange();
    const quiet = (url: string, params: any) => api.get(url, { params, silent: true } as any).catch(() => ({ data: null }));
    const [resPrev, resPrevDays] = await Promise.all([
      quiet('/sales/today-summary', { from: prev.from, to: prev.to, tz, lite: 1 }),
      // Mes en curso: el anterior completo, así la línea punteada y el acumulado muestran todo el mes
      quiet('/sales/dashboard', { ...prevFull(), tz, lite: 1 }),
    ]);
    if (stale()) return;
    const prevHist = prevDays(resPrevDays.data?.history || []);
    setPrevSummary(resPrev.data || null);
    setPrevHistory(prevHist);
    saveSeen(who, key, { summary: summaryNow, dashboard: dashboardNow, prevSummary: resPrev.data || null, prevHistory: prevHist, at });
  };

  const fmt = (p: number) => hidden ? HIDDEN_MONEY : new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(p || 0);
  /** "2026-11-02" → "2 nov" en el eje; con día de la semana en el cartelito */
  const fmtDay = (d: any, long = false) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))
    ? new Date(`${d}T12:00:00`).toLocaleDateString('es-AR', long ? { weekday: 'long', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' }).replace('.', '')
    : String(d ?? '');

  /** El tablero del período en Excel o PDF: indicadores, resumen del mes, día por día y rankings */
  const buildReport = (): Report | null => {
    if (!summary || !dashboardData) return null;
    const rev = summary.totalRevenue || 0;
    const net = rev - (summary.totalCost || 0) - (summary.expenses || 0);
    const ms = summary.monthlyStats || {};
    const history: any[] = dashboardData.history || [];
    return {
      title: 'Dashboard del negocio',
      subtitle: periodLabel.charAt(0).toUpperCase() + periodLabel.slice(1),
      fileName: `Dashboard ${periodLabel}`,
      summary: [
        { label: 'Ventas', value: rev, type: 'money' },
        { label: 'Costo de mercadería', value: summary.totalCost || 0, type: 'money' },
        { label: 'Egresos operativos', value: summary.expenses || 0, type: 'money', tone: summary.expenses > 0 ? 'bad' : undefined },
        { label: 'Ganancia neta', value: net, type: 'money', tone: net >= 0 ? 'good' : 'bad' },
        { label: 'Rendimiento neto', value: rev > 0 ? (net / rev) * 100 : 0, type: 'percent' },
        { label: 'Transacciones', value: summary.totalSales || 0, type: 'int' },
        { label: 'Ticket promedio', value: summary.totalSales > 0 ? rev / summary.totalSales : 0, type: 'money' },
        { label: 'Productos activos', value: summary.totalProducts || 0, type: 'int' },
        { label: 'Alertas de stock', value: summary.lowStockCount || 0, type: 'int', tone: summary.lowStockCount > 0 ? 'warn' : undefined },
        { label: 'Saldo de cuentas corrientes', value: summary.totalClientBalance || 0, type: 'money' },
        { label: 'Efectivo en cajas abiertas', value: summary.activeSessionsCash || 0, type: 'money' },
        { label: 'Deuda con proveedores', value: summary.totalSupplierDebt || 0, type: 'money', tone: summary.totalSupplierDebt > 0 ? 'bad' : undefined },
      ],
      tables: [
        {
          title: 'Resumen del mes',
          columns: [{ header: 'Concepto' }, { header: 'Importe', type: 'money' }],
          rows: [
            ['Facturación', ms.revenue || 0],
            ['Compras del mes', ms.purchases || 0],
            ['Pagos a proveedores', ms.supplierPayments || 0],
            ['Consumo interno', ms.internalConsumption || 0],
            ...Object.entries((summary.paymentBreakdown || {}) as Record<string, number>)
              .filter(([m, v]) => m === 'CASH' || v > 0)
              .map(([m, v]) => [`Cobrado: ${({ CASH: 'Efectivo', MERCADOPAGO: 'Mercado Pago', CLOVER: 'Tarjeta', TRANSFER: 'Transferencia', DEBT: 'Cuenta corriente' } as Record<string, string>)[m] || methodLabel(m)}`, v || 0]),
          ],
        },
        {
          title: 'Ingresos y ganancia por día',
          columns: [{ header: 'Fecha', type: 'date' }, { header: 'Ingresos', type: 'money' }, { header: 'Ganancia neta', type: 'money' }],
          rows: history.map((h) => [/^\d{4}-\d{2}-\d{2}$/.test(h.date) ? `${h.date}T12:00:00` : h.date, h.sales || 0, h.profit || 0]),
          totals: history.length ? ['Total', history.reduce((s, h) => s + (h.sales || 0), 0), history.reduce((s, h) => s + (h.profit || 0), 0)] : undefined,
          emptyText: 'Sin ventas en el período',
        },
        {
          title: 'Productos más vendidos',
          columns: [{ header: '#', type: 'int' }, { header: 'Producto' }, { header: 'Unidades vendidas', type: 'number' }, { header: 'Ingresos', type: 'money' }, { header: 'Stock actual', type: 'number' }],
          rows: (dashboardData.topProducts || []).map((p: any, i: number) => [i + 1, p.name, p.quantity, p.revenue, p.stock]),
          emptyText: 'Sin ventas en el período',
        },
        {
          title: 'Mejores clientes',
          columns: [{ header: '#', type: 'int' }, { header: 'Cliente' }, { header: 'Compras', type: 'int' }, { header: 'Total comprado', type: 'money' }],
          rows: (dashboardData.topClients || []).map((c: any, i: number) => [i + 1, c.name, c.salesCount, c.totalSpent]),
          emptyText: 'Sin ventas a cuenta corriente en el período',
        },
      ],
    };
  };

  const periodLabel = filterMode === 'month'
    ? `${months[selectedMonth]} ${selectedYear}`
    : filterMode === 'day'
      ? new Date(`${selectedDay}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
      : `Del ${new Date(`${startDate}T12:00:00`).toLocaleDateString('es-AR')} al ${new Date(`${endDate}T12:00:00`).toLocaleDateString('es-AR')}`;

  if (isLoading) {
    // Esqueleto con la forma de la pantalla: se nota que carga sin un spinner suelto
    return (
      <div className="h-full overflow-hidden p-2 sm:p-3 space-y-5">
        <Skeleton className="h-12 w-64" />
        <SkeletonCards />
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <Skeleton className="lg:col-span-3 h-[360px] rounded-2xl" />
          <Skeleton className="h-[360px] rounded-2xl" />
        </div>
      </div>
    );
  }

  const revenue = summary?.totalRevenue || 0;
  const netProfit = (summary?.totalRevenue || 0) - (summary?.totalCost || 0) - (summary?.expenses || 0);
  const netYield = revenue > 0 ? Math.round((netProfit / revenue) * 100) : 0;
  const lowStock = summary?.lowStockCount || 0;

  // Comparación con el período anterior (misma cuenta de ganancia que arriba)
  const prevLabel = getPrevRange().label;
  const prevRevenue = prevSummary?.totalRevenue || 0;
  const prevNet = prevRevenue - (prevSummary?.totalCost || 0) - (prevSummary?.expenses || 0);
  const Delta = ({ cur, prev }: { cur: number; prev: number }) => {
    if (!prevSummary || !prev || prev <= 0) return null;
    const pct = ((cur - prev) / prev) * 100;
    const up = pct >= 0;
    return (
      <span className={`inline-flex items-center gap-0.5 px-1.5 py-px rounded-full text-[11.5px] font-bold mr-1.5 ${up ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400'}`}>
        {up ? <ArrowUpRight className="w-3 h-3" strokeWidth={2.6} /> : <ArrowDownRight className="w-3 h-3" strokeWidth={2.6} />}
        {Math.abs(pct).toLocaleString('es-AR', { maximumFractionDigits: Math.abs(pct) < 10 ? 1 : 0 })}%
      </span>
    );
  };

  // Cómo te pagaron en el período (los medios con plata, efectivo siempre)
  const METHOD: Record<string, { label: string; dot: string }> = {
    CASH: { label: 'Efectivo', dot: 'bg-[#0E6E52]' },
    MERCADOPAGO: { label: 'Mercado Pago', dot: 'bg-sky-500' },
    CLOVER: { label: 'Tarjeta', dot: 'bg-violet-500' },
    TRANSFER: { label: 'Transferencia', dot: 'bg-indigo-500' },
    DEBT: { label: 'Cuenta corriente', dot: 'bg-amber-400' },
  };
  const payRows = Object.entries((summary?.paymentBreakdown || {}) as Record<string, number>)
    .filter(([m, v]) => m === 'CASH' || v > 0)
    .sort((a, b) => b[1] - a[1]);
  const payTotal = payRows.reduce((t, [, v]) => t + (v || 0), 0);
  const nowD = new Date();
  const viewingOtherMonth = filterMode === 'month' && (selectedMonth !== nowD.getMonth() || selectedYear !== nowD.getFullYear());

  // Una frase antes de los números: cómo venís contra el período anterior y si hay que reponer
  const diff = revenue - prevRevenue;
  const pctDiff = prevRevenue > 0 ? Math.abs(Math.round((diff / prevRevenue) * 100)) : 0;
  const against = prevLabel.replace(/^vs\. /, '').replace(/^1–(\d+) (\S+)$/, 'los mismos días del mes pasado');
  const headline = revenue <= 0 ? 'Todavía no hay ventas en este período.'
    : !(prevRevenue > 0) ? `${summary?.totalSales === 1 ? 'Una venta' : `${(summary?.totalSales || 0).toLocaleString('es-AR')} ventas`} en este período.`
    : pctDiff < 1 ? `Vendiste casi lo mismo que ${against}.`
    : `Vendiste ${hidden ? `${pctDiff}%` : fmt(Math.abs(Math.round(diff)))} ${diff > 0 ? 'más' : 'menos'} que ${/^(el |los )/.test(against) ? '' : 'en '}${against}.`;

  const activityDot: Record<string, string> = {
    SALE: 'bg-rose-500',
    CASH_REGISTER: 'bg-slate-400',
    PRODUCT: 'bg-slate-600',
    PURCHASE: 'bg-amber-500',
  };

  return (
    <HideMoney.Provider value={hidden}>
    <div className="h-full overflow-y-auto custom-scrollbar">
      <div className="max-w-[1480px] mx-auto p-2 sm:p-3 space-y-5 anim-fade">
        <PageHeader
          title="Dashboard"
          description={
            <span className="inline-flex items-center gap-2 flex-wrap">
              <span className="first-letter:uppercase inline-block">{periodLabel}</span>
              {viewingOtherMonth && (
                <button
                  onClick={() => { setSelectedMonth(nowD.getMonth()); setSelectedYear(nowD.getFullYear()); }}
                  className="text-[12px] font-semibold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 rounded-full cursor-pointer"
                >
                  Ver {months[nowD.getMonth()].toLowerCase()} (en curso) →
                </button>
              )}
            </span>
          }
          actions={
            <>
              <Segmented
                options={[{ id: 'month', label: 'Mes' }, { id: 'day', label: 'Día' }, { id: 'range', label: 'Rango' }]}
                value={filterMode}
                onChange={(v) => setFilterMode(v)}
              />
              {filterMode === 'month' && (
                <>
                  <Select value={selectedMonth} onChange={(e) => setSelectedMonth(Number(e.target.value))} className="w-[150px]" aria-label="Mes">
                    {months.map((m, idx) => <option key={m} value={idx}>{m}</option>)}
                  </Select>
                  <Select value={selectedYear} onChange={(e) => setSelectedYear(Number(e.target.value))} className="w-[104px]" aria-label="Año">
                    {years.map((y) => <option key={y} value={y}>{y}</option>)}
                  </Select>
                </>
              )}
              {filterMode === 'day' && (
                <input type="date" value={selectedDay} onChange={(e) => setSelectedDay(e.target.value)} className={fieldClasses(false, 'px-3 w-auto')} />
              )}
              {filterMode === 'range' && (
                <>
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={fieldClasses(false, 'px-3 w-auto')} aria-label="Desde" />
                  <span className="text-cuerpo text-slate-400">a</span>
                  <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={fieldClasses(false, 'px-3 w-auto')} aria-label="Hasta" />
                </>
              )}
              <span className="hidden sm:block w-px h-6 bg-slate-200 dark:bg-slate-700 mx-1" />
              <Button variant="secundario" onClick={toggleHidden} aria-pressed={hidden} title={hidden ? 'Mostrar los importes' : 'Tapar los importes'} aria-label={hidden ? 'Mostrar los importes' : 'Tapar los importes'}>
                {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </Button>
              <ExportButtons build={buildReport} disabled={refresh === 'loading'} />
            </>
          }
        />
        <p className="text-[19px] sm:text-[21px] leading-snug font-semibold tracking-[-0.02em] text-slate-900 dark:text-white">
          {headline}
          {lowStock > 0 && <>{' '}<button type="button" onClick={() => setShowLowStock(true)} className="text-left text-amber-700 dark:text-amber-400 underline underline-offset-4 decoration-1 hover:decoration-2 cursor-pointer">{lowStock === 1 ? 'Falta reponer 1 producto' : `Faltan reponer ${lowStock.toLocaleString('es-AR')} productos`}</button>.</>}
          {refresh === 'loading' && (
            <span role="status" className="ml-3 inline-flex items-center gap-1.5 align-middle whitespace-nowrap text-[12px] font-medium tracking-normal text-slate-500 dark:text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />Actualizando…
            </span>
          )}
          {refresh === 'failed' && (
            <button type="button" onClick={loadData} className="ml-3 align-middle text-left text-[12px] font-semibold tracking-normal text-amber-800 bg-amber-50 hover:bg-amber-100 dark:text-amber-300 dark:bg-amber-500/10 px-2 py-0.5 rounded-full cursor-pointer">
              Sin actualizar: datos de las {new Date(shownAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })} · Reintentar
            </button>
          )}
        </p>
        {/* Tu año en Ventra: en enero y febrero, hasta que el dueño lo abre */}
        <YearReviewBanner onlyUnseen />

        {/* Indicadores principales */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label={filterMode === 'month' ? 'Ventas del mes' : filterMode === 'day' ? 'Ventas del día' : 'Ventas del período'}
            value={<Money value={revenue} />}
            hint={<><Delta cur={revenue} prev={prevRevenue} />{prevSummary && prevRevenue > 0 ? prevLabel : <>Ganancia neta <Money value={netProfit} /></>}</>}
            icon={TrendingUp}
            tone="brand"
          />
          <StatCard
            label="Transacciones"
            value={(summary?.totalSales || 0).toLocaleString('es-AR')}
            hint={<><Delta cur={summary?.totalSales || 0} prev={prevSummary?.totalSales || 0} />{summary?.totalSales > 0 ? `Promedio ${fmt(Math.round(revenue / summary.totalSales))}` : 'Todavía sin ventas'}</>}
            icon={ShoppingCart}
          />
          <StatCard
            label="Efectivo en cajas"
            value={<Money value={summary?.activeSessionsCash || 0} />}
            hint="Ahora, en las cajas abiertas"
            icon={Wallet}
            tone="success"
          />
          <StatCard
            label="Alertas de stock"
            value={lowStock}
            valueTone={lowStock > 0 ? 'warning' : 'neutral'}
            hint={lowStock > 0 ? 'Tocá para ver y reponer' : 'Todo en orden'}
            icon={lowStock > 0 ? AlertTriangle : CheckCircle2}
            tone={lowStock > 0 ? 'warning' : 'success'}
            onClick={() => setShowLowStock(true)}
          />
        </div>

        {/* Gráfico + resumen financiero */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <DashboardChart
            history={dashboardData?.history || []}
            prevHistory={prevHistory}
            byHour={dashboardData?.byHour || []}
            payByDay={dashboardData?.payByDay || []}
            from={new Date(getDateRange().from)}
            to={new Date(getDateRange().to)}
            filterMode={filterMode}
            prevLabel={prevLabel}
            prevSameSpan={prevSummary ? { sales: prevSummary.totalRevenue || 0, count: prevSummary.totalSales || 0 } : null}
          />

          <DayTicket
            title={periodLabel}
            sales={revenue} cost={summary?.totalCost || 0} expenses={summary?.expenses || 0} net={netProfit}
            count={summary?.totalSales || 0}
            delta={prevSummary && prevNet > 0 ? <><Delta cur={netProfit} prev={prevNet} />{prevLabel}</> : undefined}
          />
        </div>

        {/* Resumen del mes + rankings */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Panel title="Resumen del mes">
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {[
                { label: 'Facturación', icon: FileText, value: <Money value={summary?.monthlyStats?.revenue || 0} /> },
                { label: 'Compras del mes', icon: Package, value: <Money value={summary?.monthlyStats?.purchases || 0} /> },
                { label: 'Pagos a proveedores', icon: Truck, value: <Money value={summary?.monthlyStats?.supplierPayments || 0} /> },
                { label: 'Consumo interno', icon: ShoppingCart, value: <Money value={summary?.monthlyStats?.internalConsumption || 0} /> },
              ].map((item) => (
                <li key={item.label} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-cuerpo">
                  <span className="flex items-center gap-2.5 text-slate-600 dark:text-slate-300 min-w-0">
                    <item.icon className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={2} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white shrink-0">{item.value}</span>
                </li>
              ))}
            </ul>
            {/* Cómo te pagaron: lo que hay que cuadrar con la caja, MP y el posnet */}
            <p className="mt-4 mb-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-slate-400">
              Cómo te pagaron{filterMode === 'day' ? ' en el día' : filterMode === 'range' ? ' en el período' : ''}
            </p>
            {payTotal > 0 && (
              <div className="flex h-2 rounded-full overflow-hidden gap-0.5 mb-2">
                {payRows.filter(([, v]) => v > 0).map(([m, v]) => (
                  <span key={m} className={METHOD[m]?.dot || 'bg-slate-300'} style={{ flex: v }} />
                ))}
              </div>
            )}
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {payRows.map(([m, v]) => (
                <li key={m} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                  <span className="flex items-center gap-2.5 text-slate-600 dark:text-slate-300 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-[3px] shrink-0 ${METHOD[m]?.dot || 'bg-slate-300'}`} />
                    <span className="truncate">{METHOD[m]?.label || m}</span>
                  </span>
                  <span className="flex items-baseline gap-2 shrink-0">
                    <span className="font-semibold text-slate-900 dark:text-white">{fmt(v)}</span>
                    <span className="w-9 text-right text-[12px] text-slate-400">{payTotal > 0 ? `${Math.round((v / payTotal) * 100)}%` : ''}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel
            title="Mejores clientes"
            action={dashboardData?.topClients?.length > 5 ? <button onClick={() => navigate('/clients')} className="text-[12.5px] font-semibold text-rose-700 hover:text-rose-800 cursor-pointer">Ver todos →</button> : undefined}
          >
            {(!dashboardData?.topClients || dashboardData.topClients.length === 0) ? (
              <EmptyState compacto dibujo="clientes" title="Sin ventas a cuenta corriente" description="Cuando vendas a clientes con cuenta corriente, los que más compran aparecen acá." />
            ) : (
              <ol className="divide-y divide-slate-100 dark:divide-slate-800">
                {dashboardData.topClients.slice(0, 5).map((client: any, i: number) => (
                  <li key={client.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="size-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 text-chico font-semibold flex items-center justify-center shrink-0">{i + 1}</span>
                      <div className="min-w-0">
                        <p className="text-cuerpo font-semibold text-slate-800 dark:text-slate-100 truncate">{client.name}</p>
                        <p className="text-chico text-slate-500">{client.salesCount} {client.salesCount === 1 ? 'compra' : 'compras'}</p>
                      </div>
                    </div>
                    <Money value={client.totalSpent} className="text-cuerpo font-semibold text-slate-900 dark:text-white shrink-0" />
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel
            title="Productos más vendidos"
            action={dashboardData?.topProducts?.length > 5 ? <button onClick={() => navigate('/reports')} className="text-[12.5px] font-semibold text-rose-700 hover:text-rose-800 cursor-pointer">Ver todos →</button> : undefined}
          >
            {(!dashboardData?.topProducts || dashboardData.topProducts.length === 0) ? (
              <EmptyState compacto dibujo="productos" title="Sin ventas en el período" description="Los productos que más salen van a aparecer acá, con su stock actual." />
            ) : (
              <ol className="divide-y divide-slate-100 dark:divide-slate-800">
                {dashboardData.topProducts.slice(0, 5).map((p: any, i: number) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="size-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 text-chico font-semibold flex items-center justify-center shrink-0">{i + 1}</span>
                      <div className="min-w-0">
                        <p className="text-cuerpo font-semibold text-slate-800 dark:text-slate-100 truncate" title={p.name}>{p.name}</p>
                        <p className="text-chico text-slate-500">{p.quantity} vendidos · stock {p.stock}</p>
                      </div>
                    </div>
                    <Money value={p.revenue} className="text-cuerpo font-semibold text-slate-900 dark:text-white shrink-0" />
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>

        {/* Salud del negocio */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Margen operativo"
            value={`${netYield}%`}
            hint="Ganancia neta sobre lo facturado"
            icon={PieChart}
            tone="success"
          />
          <StatCard
            label="Saldo de cuentas corrientes"
            value={<Money value={summary?.totalClientBalance || 0} />}
            valueTone={summary?.totalClientBalance > 0 ? 'danger' : 'neutral'}
            hint="Lo que te deben tus clientes"
            icon={Users}
            tone="brand"
          />
          <StatCard
            label="Efectivo en caja"
            value={<Money value={summary?.activeSessionsCash || 0} />}
            hint={summary?.activeSessionsCount > 0
              ? <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />{summary.activeSessionsCount} {summary.activeSessionsCount === 1 ? 'caja abierta' : 'cajas abiertas'}</span>
              : 'Caja cerrada'}
            icon={Wallet}
          />
          <StatCard
            label="Deuda con proveedores"
            value={<Money value={summary?.totalSupplierDebt || 0} />}
            valueTone={summary?.totalSupplierDebt > 0 ? 'danger' : 'neutral'}
            hint="Saldos pendientes de compras"
            icon={Truck}
            tone="warning"
          />
        </div>

        {/* Actividad reciente */}
        <Panel title="Actividad reciente" icon={Clock}>
          {(!summary?.latestMovements || summary.latestMovements.length === 0) ? (
            <EmptyState compacto dibujo="lista" title="Sin movimientos hoy" description="Ventas, aperturas de caja y cambios de productos se registran acá a medida que ocurren." />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.latestMovements.map((log: any) => {
                const time = new Date(log.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
                const date = new Date(log.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });

                let desc = `${log.action} ${log.entityType}`;
                if (log.entityType === 'SALE') {
                  desc = log.action === 'CREATE' ? 'Venta en la caja' : 'Venta anulada o devuelta';
                } else if (log.entityType === 'CASH_REGISTER') {
                  desc = log.action === 'OPEN' ? 'Abrió la caja' : 'Cerró la caja';
                } else if (log.entityType === 'PRODUCT') {
                  desc = log.action === 'CREATE' ? 'Producto nuevo' : log.action === 'UPDATE' ? 'Producto modificado' : 'Producto borrado';
                } else if (log.entityType === 'PURCHASE') {
                  desc = 'Compra a un proveedor';
                } else if (log.entityType === 'AUTH') {
                  desc = log.action === 'LOGIN' ? 'Entró a Ventra' : log.action === 'LOGOUT' ? 'Salió de Ventra' : 'Cambio de usuario';
                }

                return (
                  <li key={log.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${activityDot[log.entityType] || 'bg-slate-300'}`} />
                      <div className="min-w-0">
                        <p className="text-cuerpo font-medium text-slate-800 dark:text-slate-100 truncate">{desc}</p>
                        <p className="text-chico text-slate-500">{log.user?.fullName || log.user?.username || 'Sistema'}</p>
                      </div>
                    </div>
                    <span className="text-chico text-slate-400 shrink-0 tabular-nums">{date} · {time}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      {/* Stock Alerts Panel */}
      <AnimatePresence>
        {showLowStock && (
          <LowStockAlertsModal
            key="low-stock-modal"
            onClose={() => {
              setShowLowStock(false);
              loadData();
            }}
          />
        )}
      </AnimatePresence>
    </div>
    </HideMoney.Provider>
  );
}
