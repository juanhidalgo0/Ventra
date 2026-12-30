import { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../ui/Page';
import { ChevronLeft, ChevronRight, Banknote, Clock, Gift, Package } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useOnlineOrders, startOnlineOrdersSync } from '../../services/onlineStoreOrders';
import { subscribeBookings, subscribeCashClosings, subscribePaidBetween, isPlaceKind, type AgendaConfig, localNow, addDays, weekday, dayLabel, hhmm, startAtMs, PAY_METHODS, type Booking } from '../../services/agenda';
import { usePlanStore, isAgendaOnly } from '../../stores/planStore';
import { useOwnerMobile } from '../../utils/ownerMobile';
import { ScreenHeader, money } from '../mobile/ui';
import { dueOf, paidInFull } from '../../services/agendaCore';
import { CASH, ONLINE_METHOD as DEPOSIT_METHOD, cashGeneral, cashRows, moneyIn, type CashClosing } from '../../services/agendaCash';
import { subscribeVouchers, type Voucher } from '../../services/agendaVouchers';
import DayClose from './DayClose';
import { loadStoreConfig } from '../../services/onlineStore';
import { CashGeneral } from './CashClose';
import { subscribeNutriPayments, type NutriPayment } from '../../services/nutri';
import { useBusinessStore, isConsultorio } from '../../stores/businessStore';
import ExportButtons from '../common/ExportButtons';
import type { Report } from '../../utils/report';


export type Period = 'day' | 'week' | 'month';
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Primer y último día del período que contiene `anchor`. La semana va de lunes a domingo. */
export function rangeOf(period: Period, anchor: string): [string, string] {
  if (period === 'day') return [anchor, anchor];
  if (period === 'week') {
    const from = addDays(anchor, -((weekday(anchor) + 6) % 7));
    return [from, addDays(from, 6)];
  }
  const [y, m] = anchor.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${anchor.slice(0, 7)}-01`, `${anchor.slice(0, 7)}-${String(last).padStart(2, '0')}`];
}

export function shift(period: Period, anchor: string, dir: number) {
  if (period === 'day') return addDays(anchor, dir);
  if (period === 'week') return addDays(anchor, 7 * dir);
  const [y, m] = anchor.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + dir, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function periodLabel(period: Period, from: string, to: string, today: string) {
  if (period === 'day') return from === today ? 'Hoy' : dayLabel(from);
  if (period === 'week') {
    const f = (k: string) => `${+k.slice(8)}/${+k.slice(5, 7)}`;
    return `${f(from)} al ${f(to)}`;
  }
  return `${MONTHS[+from.slice(5, 7) - 1]} ${from.slice(0, 4)}`;
}

/**
 * Cobros de turnos (planes sin caja): cuánto entró en el día, la semana o el mes, por medio
 * de pago y por profesional, y qué quedó atendido sin cobrar.
 */
export default function AgendaPaymentsScreen() {
  const mobile = useOwnerMobile().active;
  const navigate = useNavigate();
  const agendaOnly = usePlanStore((s) => isAgendaOnly(s.features));
  const { storeId } = useOnlineOrders();
  const today = localNow().dateKey;
  const [period, setPeriod] = useState<Period>('day');
  const [closing, setClosing] = useState(false);
  const [anchor, setAnchor] = useState(today);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [paidList, setPaidList] = useState<Booking[] | null>(null);
  // Consultorio: los packs de consultas se cobran en la ficha del paciente y suman acá
  const consultorio = useBusinessStore((s) => isConsultorio(s.profile));
  const [packs, setPacks] = useState<NutriPayment[]>([]);
  // Gift cards y abonos: la plata entra cuando se venden, no cuando se usan en un turno
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [from, to] = rangeOf(period, anchor);
  // La plata cuenta el día que entró (cobro o pago online), no el día del turno: así cuadra con la caja y con Mercado Pago
  const fromMs = startAtMs(from, 0), toMs = startAtMs(to, 24 * 60);

  useEffect(() => { startOnlineOrdersSync(); }, []);
  useEffect(() => {
    if (!storeId) return;
    setBookings(null);
    return subscribeBookings(storeId, from, to, setBookings, () => setBookings([]));
  }, [storeId, from, to]);
  useEffect(() => {
    if (!storeId) return;
    setPaidList(null);
    return subscribePaidBetween(storeId, fromMs, toMs, setPaidList, () => setPaidList([]));
  }, [storeId, fromMs, toMs]);
  useEffect(() => (storeId ? subscribeVouchers(storeId, setVouchers) : undefined), [storeId]);
  useEffect(() => {
    if (!storeId || !consultorio) return setPacks([]);
    return subscribeNutriPayments(storeId, from, to, setPacks);
  }, [storeId, consultorio, from, to]);

  const data = useMemo(() => {
    // Lo que entró en el período de cada turno: el cobro y lo pagado online por Mercado Pago. Lo pagado online que hay
    // que devolver (el comercio canceló, o el turno completo que canceló el cliente) va aparte: no es plata del comercio.
    const rows = (paidList || []).filter((b) => b.kind === 'booking').map((b) => {
      return { b, ...moneyIn(b, fromMs, toMs) };
    });
    const paid = rows.filter((r) => r.pay !== null || r.online > 0).sort((x, y) => x.b.dateKey.localeCompare(y.b.dateKey) || x.b.startMin - y.b.startMin);
    const refunds = rows.filter((r) => r.refund > 0);
    const packTotal = packs.reduce((s, k) => s + (Number(k.amount) || 0), 0);
    const sales = vouchers.flatMap((v) => (v.sales || []).map((x) => ({ ...x, name: v.name }))).filter((x) => x.dateKey >= from && x.dateKey <= to).sort((a, b) => b.at - a.at);
    const tips = paid.reduce((s, r) => s + r.tip + r.tipOnline, 0), tipsTill = paid.reduce((s, r) => s + r.tipTill, 0);
    const turnosTotal = paid.reduce((s, r) => s + r.amount, 0);
    const total = turnosTotal + packTotal + sales.reduce((s, x) => s + x.amount, 0);
    const byMethod = new Map<string, number>();
    for (const k of packs) byMethod.set(k.method, (byMethod.get(k.method) || 0) + (Number(k.amount) || 0));
    for (const x of sales) byMethod.set(x.method, (byMethod.get(x.method) || 0) + x.amount);
    const byStaff = new Map<string, number>();
    for (const r of paid) {
      if (r.pay !== null && r.b.payment) byMethod.set(r.b.payment.method, (byMethod.get(r.b.payment.method) || 0) + r.pay);
      if (r.online) byMethod.set(DEPOSIT_METHOD, (byMethod.get(DEPOSIT_METHOD) || 0) + r.online);
      const who = r.b.staffName || 'Sin asignar';
      byStaff.set(who, (byStaff.get(who) || 0) + r.amount);
    }
    // Atendidos sin cobrar, y turnos ya pasados que siguen confirmados (¿vinieron?), con lo que les falta pagar
    const unpaid = (bookings || []).filter((b) => b.kind === 'booking' && !b.payment && !paidInFull(b) && (b.status === 'DONE' || ((b.status === 'CONFIRMED' || b.status === 'PENDING') && b.dateKey < today)));
    const methods = [...PAY_METHODS, ...[...byMethod.keys()].filter((m) => !PAY_METHODS.includes(m))]
      .map((m) => [m, byMethod.get(m) || 0] as const).filter(([, v]) => v > 0);
    return { tips, tipsTill, paid, sales, turnosTotal, refunds, total, methods, staff: [...byStaff].sort((a, b) => b[1] - a[1]), unpaid, packs: [...packs].sort((a, b) => b.paidAt - a.paidAt) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookings, paidList, packs, vouchers, today, fromMs, toMs]);
  const loading = bookings === null || paidList === null;

  // Caja general: con dos profesionales o más, la caja de cada uno (en canchas y lavaderos no hay una por lugar)
  const [agenda, setAgenda] = useState<Partial<AgendaConfig> | null>(null);
  useEffect(() => { if (storeId) loadStoreConfig(storeId).then((c) => setAgenda((c as any).agenda || null)).catch(() => {}); }, [storeId]);
  const team = period === 'day' && !isPlaceKind(agenda?.kind) && (agenda?.staff || []).filter((s) => s.active !== false).length > 1;
  const [closings, setClosings] = useState<CashClosing[] | null>(null);
  useEffect(() => {
    setClosings(null);
    return storeId && team ? subscribeCashClosings(storeId, from, setClosings, () => setClosings([])) : undefined;
  }, [storeId, team, from]);
  const rows = useMemo(() => (team && closings && paidList ? cashRows(paidList, closings, fromMs, toMs) : null), [team, closings, paidList, fromMs, toMs]);
  const turnCash = rows ? cashGeneral(rows).cash - rows.reduce((s, r) => s + r.tipsTill, 0) : 0;
  const allCash = data.methods.find(([m]) => m === CASH)?.[1] || 0;

  const subtitle = loading ? 'Cargando…' : `${money(data.total)} cobrado · ${data.paid.length} turno${data.paid.length === 1 ? '' : 's'}`;
  const isCurrent = from <= today && today <= to;

  /** Los cobros del período en Excel o PDF */
  const buildReport = (): Report | null => {
    if (loading) return null;
    const label = periodLabel(period, from, to, today);
    const at = (b: Booking) => new Date(new Date(`${b.dateKey}T00:00:00`).getTime() + (b.startMin || 0) * 60000);
    return {
      title: 'Cobros de turnos',
      subtitle: label.charAt(0).toUpperCase() + label.slice(1),
      fileName: `Cobros de turnos ${label}`,
      summary: [
        { label: 'Cobrado', value: data.total, type: 'money', tone: 'good' },
        { label: 'Turnos cobrados', value: data.paid.length, type: 'int' },
        { label: 'Promedio por turno', value: data.paid.length ? data.turnosTotal / data.paid.length : 0, type: 'money' },
        { label: 'Sin cobrar', value: data.unpaid.length, type: 'int', tone: data.unpaid.length ? 'warn' : undefined },
        ...(data.refunds.length ? [{ label: 'Para devolver', value: data.refunds.reduce((t, r) => t + r.refund, 0), type: 'money' as const, tone: 'bad' as const }] : []),
      ],
      tables: [
        {
          title: 'Por medio de pago',
          columns: [{ header: 'Medio de pago' }, { header: 'Cobrado', type: 'money' }, { header: '% del total', type: 'percent' }],
          rows: data.methods.map(([m, v]) => [m, v, data.total ? (v / data.total) * 100 : 0]),
          totals: ['Total', data.total, 100],
          emptyText: 'Sin cobros en el período',
        },
        {
          title: 'Por profesional',
          columns: [{ header: 'Profesional' }, { header: 'Cobrado', type: 'money' }, { header: '% del total', type: 'percent' }],
          rows: data.staff.map(([w, v]) => [w, v, data.total ? (v / data.total) * 100 : 0]),
          emptyText: 'Sin cobros en el período',
        },
        {
          title: 'Cobros',
          columns: [{ header: 'Turno', type: 'datetime' }, { header: 'Cliente' }, { header: 'Servicio' }, { header: 'Profesional' }, { header: 'Medio de pago' }, { header: 'Cobrado en el local', type: 'money' }, { header: 'Pagado online', type: 'money' }, { header: 'Total', type: 'money' }, ...(data.tips ? [{ header: 'Propina (aparte)', type: 'money' as const }] : [])],
          rows: data.paid.map(({ b, pay, online, amount, tip, tipOnline }) => [at(b), b.customerName || '', b.serviceName || '', b.staffName || '', pay !== null ? b.payment?.method || '' : '', pay, online || null, amount, ...(data.tips ? [tip + tipOnline || null] : [])]),
          totals: ['Total', '', '', '', '', data.paid.reduce((t, r) => t + (r.pay || 0), 0), data.paid.reduce((t, r) => t + (r.online || 0), 0), data.paid.reduce((t, r) => t + r.amount, 0), ...(data.tips ? [data.tips] : [])],
          emptyText: 'Sin cobros en el período',
        },
        ...(data.packs.length ? [{
          title: 'Packs de consultas',
          columns: [{ header: 'Fecha', type: 'date' as const }, { header: 'Paciente' }, { header: 'Concepto' }, { header: 'Medio de pago' }, { header: 'Importe', type: 'money' as const }],
          rows: data.packs.map((k) => [`${k.dateKey}T12:00:00`, k.patientName, k.concept, k.method, k.amount]),
        }] : []),
        ...(data.sales.length ? [{
          title: 'Gift cards y abonos',
          columns: [{ header: 'Fecha', type: 'date' as const }, { header: 'Cliente' }, { header: 'Concepto' }, { header: 'Medio de pago' }, { header: 'Importe', type: 'money' as const }],
          rows: data.sales.map((x) => [`${x.dateKey}T12:00:00`, x.name, x.concept, x.method, x.amount]),
        }] : []),
        ...(data.unpaid.length ? [{
          title: 'Sin cobrar',
          columns: [{ header: 'Turno', type: 'datetime' as const }, { header: 'Cliente' }, { header: 'Servicio' }, { header: 'Profesional' }, { header: 'Falta cobrar', type: 'money' as const }],
          rows: data.unpaid.map((b) => [at(b), b.customerName || '', b.serviceName || '', b.staffName || '', b.price ? dueOf(b) : null]),
        }] : []),
        ...(data.refunds.length ? [{
          title: 'Para devolver',
          columns: [{ header: 'Turno', type: 'datetime' as const }, { header: 'Cliente' }, { header: 'Servicio' }, { header: 'Importe', type: 'money' as const }],
          rows: data.refunds.map(({ b, refund }) => [at(b), b.customerName || '', b.serviceName || '', refund]),
        }] : []),
      ],
      notes: ['La plata cuenta el día que entró (cobro o pago online), no el día del turno.'],
    };
  };

  const body = !storeId ? (
    <p className="p-10 text-center text-medio text-slate-500">Primero armá tu página de turnos en Agenda.</p>
  ) : (
    <div className={`${mobile ? 'px-4 py-4 pb-24' : 'p-6 ancho-pagina w-full mx-auto'} space-y-4`}>
      <div className="grid grid-cols-3 p-1 rounded-xl bg-slate-100">
        {([['day', 'Día'], ['week', 'Semana'], ['month', 'Mes']] as const).map(([id, text]) => (
          <button key={id} onClick={() => { setPeriod(id); setAnchor(today); }} className={`h-9 rounded-lg text-cuerpo font-semibold ${period === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{text}</button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <button onClick={() => setAnchor(shift(period, anchor, -1))} className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600" aria-label="Anterior"><ChevronLeft className="w-5 h-5" /></button>
        <div className="flex-1 text-center">
          <p className="text-medio font-bold text-slate-900 first-letter:uppercase">{periodLabel(period, from, to, today)}</p>
          {!isCurrent && <button onClick={() => setAnchor(today)} className="text-chico font-semibold text-rose-700">Volver a hoy</button>}
        </div>
        <button onClick={() => setAnchor(shift(period, anchor, 1))} className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600" aria-label="Siguiente"><ChevronRight className="w-5 h-5" /></button>
      </div>

      <section className="rounded-2xl bg-rose-600 text-white p-5">
        <p className="text-cuerpo font-medium text-white/80">Cobrado</p>
        <p className="text-[34px] font-bold tracking-tight tabular-nums leading-tight">{loading ? '…' : money(data.total)}</p>
        <p className="text-cuerpo text-white/80">{data.paid.length} turno{data.paid.length === 1 ? '' : 's'} cobrado{data.paid.length === 1 ? '' : 's'}{data.paid.length ? ` · promedio ${money(Math.round(data.turnosTotal / data.paid.length))}` : ''}</p>
      </section>

      {period === 'day' && !loading && <button onClick={() => setClosing(true)} className="ag-press w-full sm:w-auto h-12 px-6 rounded-2xl bg-slate-900 text-white text-medio font-semibold">Cerrar el día</button>}
      {closing && period === 'day' && !loading && <DayClose storeId={storeId} dateKey={from} bookings={bookings || []} methods={data.methods} tipsTill={data.tipsTill} total={data.total} unpaid={data.unpaid.length} open={rows ? cashGeneral(rows).open : []} onClose={() => setClosing(false)} />}

      {rows && <CashGeneral storeId={storeId} dateKey={from} rows={rows} bookings={bookings || []} shopCash={allCash - turnCash} onPayouts={() => navigate('/agenda/liquidacion')} />}

      <div className={`grid gap-4 ${mobile ? '' : 'md:grid-cols-2'}`}>
        <section className="bg-white rounded-2xl border border-slate-200/80 p-4">
          <p className="text-medio font-bold text-slate-900 mb-3">Por medio de pago</p>
          {data.tips > 0 && <p className="-mt-1 mb-3 text-cuerpo text-slate-600">Además, <b className="text-emerald-700">{money(data.tips)} de propinas</b> para el equipo. No están sumadas acá.</p>}
          {data.methods.length === 0 ? <p className="text-cuerpo text-slate-400">Todavía no hay cobros en este período.</p> : (
            <div className="space-y-3">
              {data.methods.map(([m, v]) => (
                <div key={m}>
                  <div className="flex justify-between text-cuerpo"><span className="text-slate-700">{m}</span><span className="font-semibold text-slate-900 tabular-nums">{money(v)}</span></div>
                  <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-rose-500" style={{ width: `${data.total ? Math.max(3, (v / data.total) * 100) : 0}%` }} /></div>
                </div>
              ))}
            </div>
          )}
        </section>

        {data.staff.length > 1 && !rows && (
          <section className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <div className="flex items-center justify-between mb-3">
              <p className="text-medio font-bold text-slate-900">Por profesional</p>
              <button onClick={() => navigate('/agenda/liquidacion')} className="text-chico font-semibold text-rose-700">Liquidación</button>
            </div>
            <div className="space-y-2.5">
              {data.staff.map(([who, v]) => (
                <div key={who} className="flex justify-between text-cuerpo"><span className="text-slate-700">{who}</span><span className="font-semibold text-slate-900 tabular-nums">{money(v)}</span></div>
              ))}
            </div>
          </section>
        )}
      </div>

      {data.unpaid.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
          <p className="text-medio font-bold text-amber-900 flex items-center gap-2"><Clock className="w-4 h-4" /> Sin cobrar ({data.unpaid.length})</p>
          <p className="text-chico text-amber-800 mt-0.5 mb-2">Turnos atendidos o ya pasados que no tienen cobro. Abrilos en Agenda para cobrarlos o marcar si no vinieron.</p>
          <div className="divide-y divide-amber-200/70">
            {data.unpaid.slice(0, 20).map((b) => (
              <div key={b.id} className="flex items-center gap-3 py-2 text-cuerpo">
                <span className="w-24 shrink-0 text-amber-800 tabular-nums">{period === 'day' ? hhmm(b.startMin) : `${dayLabel(b.dateKey, true)}`}</span>
                <span className="flex-1 min-w-0 truncate text-amber-950 font-medium">{b.customerName} · {b.serviceName}</span>
                {b.price ? <span className="shrink-0 tabular-nums text-amber-900">{money(dueOf(b))}</span> : null}
              </div>
            ))}
          </div>
        </section>
      )}

      {data.refunds.length > 0 && (
        <section className="bg-red-50 border border-red-200 rounded-2xl p-4">
          <p className="text-medio font-bold text-red-900">Para devolver ({data.refunds.length})</p>
          <p className="text-chico text-red-800 mt-0.5 mb-2">Pagaron online un turno que se canceló o que no se pudo dar, o pagaron dos veces. No suma en lo cobrado: devolvelo desde tu cuenta de Mercado Pago y se borra solo de esta lista.</p>
          <div className="divide-y divide-red-200/70">
            {data.refunds.map(({ b, refund }) => (
              <div key={b.id} className="flex items-center gap-3 py-2 text-cuerpo">
                <span className="w-24 shrink-0 text-red-800 tabular-nums">{dayLabel(b.dateKey, true)}</span>
                <span className="flex-1 min-w-0 truncate text-red-950 font-medium">{b.customerName} · {b.serviceName}</span>
                <span className="shrink-0 tabular-nums text-red-900">{money(refund)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {data.packs.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
          <p className="px-4 pt-4 pb-2 text-medio font-bold text-slate-900">Packs de consultas</p>
          <div className="divide-y divide-slate-100">
            {data.packs.map((k) => (
              <div key={k.id} className="flex items-center gap-3 px-4 py-3">
                <span className="w-9 h-9 rounded-full bg-rose-50 text-rose-700 flex items-center justify-center shrink-0"><Package className="w-4 h-4" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block text-medio font-semibold text-slate-900 truncate">{k.patientName}</span>
                  <span className="block text-chico text-slate-500 truncate">{dayLabel(k.dateKey, true)} · {k.concept}</span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-medio font-bold text-slate-900 tabular-nums">{money(k.amount)}</span>
                  <span className="block text-chico text-slate-500">{k.method}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {data.sales.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
          <p className="px-4 pt-4 pb-2 text-medio font-bold text-slate-900">Gift cards y abonos</p>
          <div className="divide-y divide-slate-100">
            {data.sales.map((x) => (
              <div key={x.id} className="flex items-center gap-3 px-4 py-3">
                <span className="w-9 h-9 rounded-full bg-rose-50 text-rose-700 flex items-center justify-center shrink-0"><Gift className="w-4 h-4" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block text-medio font-semibold text-slate-900 truncate">{x.name}</span>
                  <span className="block text-chico text-slate-500 truncate">{dayLabel(x.dateKey, true)} · {x.concept}</span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-medio font-bold text-slate-900 tabular-nums">{money(x.amount)}</span>
                  <span className="block text-chico text-slate-500">{x.method}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <p className="px-4 pt-4 pb-2 text-medio font-bold text-slate-900">Cobros</p>
        {loading ? <p className="px-4 pb-6 text-cuerpo text-slate-400">Cargando…</p>
          : data.paid.length === 0 ? <p className="px-4 pb-6 text-cuerpo text-slate-400">Cuando cobres un turno desde la agenda, aparece acá.</p>
          : (
            <div className="divide-y divide-slate-100">
              {[...data.paid].reverse().map(({ b, pay, online, amount }) => (
                <div key={b.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0"><Banknote className="w-4 h-4" /></span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-medio font-semibold text-slate-900 truncate">{b.customerName}</span>
                    <span className="block text-chico text-slate-500 truncate">{period === 'day' ? hhmm(b.startMin) : dayLabel(b.dateKey, true)} · {b.serviceName}{b.staffName ? ` · ${b.staffName}` : ''}</span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-medio font-bold text-slate-900 tabular-nums">{money(amount)}</span>
                    <span className="block text-chico text-slate-500">{[pay !== null ? b.payment?.method : '', online ? `${b.deposit?.full === false ? 'Seña' : 'Mercado Pago'} online ${money(online)}` : ''].filter(Boolean).join(' + ')}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
      </section>
    </div>
  );

  if (mobile) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <ScreenHeader back={!agendaOnly} title="Cobros" subtitle={subtitle} action={<ExportButtons variant="header" build={buildReport} disabled={loading} />} />
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{body}</div>
      </div>
    );
  }
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50">
      <div className="ancho-pagina w-full mx-auto px-6 pt-6">
        <PageHeader eyebrow="Agenda" title="Cobros" description={subtitle} actions={<ExportButtons build={buildReport} disabled={loading} />} />
      </div>
      {body}
    </div>
  );
}
