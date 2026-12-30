import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ChevronRight, Loader2 } from 'lucide-react';
import { PAY_METHODS, addDays, chargeBooking, dayLabel, deleteCashClosing, dueOf, hhmm, localNow, saveCashClosing, setBookingStatus, startAtMs, subscribeBookings, subscribeCashClosings, subscribePaidBetween, type AgendaStaff, type Booking } from '../../services/agenda';
import { cashGeneral, cashRows, toResolve, type CashClosing, type CashRow } from '../../services/agendaCash';
import { money } from '../mobile/ui';
import { Modal, input, label } from './agendaUi';

const emptyRow = (staffId: string, name: string): CashRow => ({ staffId, name, turns: 0, total: 0, cash: 0, tips: 0, tipsTill: 0, other: [], closing: null, diff: null, changed: 0 });
const turnsText = (n: number) => `${n} turno${n === 1 ? '' : 's'} cobrado${n === 1 ? '' : 's'}`;
export const diffText = (d: number) => (d === 0 ? 'Justo' : `${d > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(d))}`);
const diffColor = (d: number) => (d === 0 ? 'text-emerald-700' : 'text-red-700');
const timeOf = (t: any) => (t?.toMillis ? new Date(t.toMillis()).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
const big = 'ag-press w-full h-12 rounded-2xl bg-slate-900 text-white font-semibold disabled:opacity-50';
const line = 'flex items-baseline justify-between gap-3 py-2.5';

/** Los turnos que quedaron sin marcar, para resolverlos ahí mismo: vino (y cómo pagó) o no vino. */
function PendingTurns({ storeId, list, showMoney, onBusy }: { storeId: string; list: Booking[]; showMoney: boolean; onBusy: (v: boolean) => void }) {
  const [sel, setSel] = useState<{ id: string; what: 'came' | 'missed' } | null>(null);
  const [saving, setSaving] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setSaving(true); onBusy(true);
    try { await fn(); setSel(null); toast.success(ok); } catch { toast.error('No se pudo guardar. Revisá que tengas internet y probá de nuevo.'); } finally { setSaving(false); onBusy(false); }
  };
  // Cerrando la caja de ayer, la plata es de ayer: si no, caería en la caja de hoy
  const when = (b: Booking) => (b.dateKey < localNow().dateKey ? new Date(startAtMs(b.dateKey, Math.min(b.endMin || b.startMin, 24 * 60 - 1))) : undefined);
  const came = (b: Booking) => (dueOf(b) > 0 ? setSel({ id: b.id, what: 'came' }) : run(() => setBookingStatus(storeId, b.id, 'DONE', b), 'Marcado como atendido'));
  const btn = 'ag-press h-11 px-3 rounded-xl text-cuerpo font-semibold border disabled:opacity-50';
  const white = `${btn} bg-white border-slate-200 text-slate-800`;
  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4" data-testid="turnos-sin-marcar">
      <p className="text-medio font-bold text-slate-900">{list.length === 1 ? 'Te quedó 1 turno sin marcar' : `Te quedaron ${list.length} turnos sin marcar`}</p>
      <p className="mt-0.5 text-cuerpo text-amber-900">Marcá si vinieron antes de contar la plata.</p>
      <ul className="mt-2 divide-y divide-amber-200/70">
        {list.map((b) => {
          const what = sel?.id === b.id ? sel.what : null;
          return (
            <li key={b.id} className="py-3 last:pb-0">
              <p className="text-medio font-semibold text-slate-900">{hhmm(b.startMin)} · {b.customerName || 'Sin nombre'}</p>
              <p className="text-cuerpo text-slate-600">{b.serviceName || 'Turno'}{showMoney && dueOf(b) > 0 ? ` · ${money(dueOf(b))}` : ''}{b.status === 'DONE' ? ' · atendido, sin cobrar' : ''}</p>
              {what === 'came' ? (
                <div className="mt-2">
                  <p className="text-cuerpo font-semibold text-slate-700">¿Cómo pagó?</p>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {PAY_METHODS.map((m) => <button key={m} disabled={saving} onClick={() => run(() => chargeBooking(storeId, b, { method: m, amount: dueOf(b) }, when(b)), `Cobrado · ${m}`)} className={white}>{m}</button>)}
                    <button disabled={saving} onClick={() => setSel(null)} className={`${btn} border-transparent text-slate-600`}>Volver</button>
                  </div>
                </div>
              ) : what === 'missed' ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button disabled={saving} onClick={() => setSel(null)} className={white}>Volver</button>
                  <button disabled={saving} onClick={() => run(() => setBookingStatus(storeId, b.id, 'NO_SHOW', b), 'Falta anotada')} className={`${btn} bg-red-600 border-red-600 text-white`}>Sí, no vino</button>
                </div>
              ) : (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button disabled={saving} onClick={() => came(b)} aria-label={`Vino ${b.customerName || ''}`} className={`${btn} bg-slate-900 border-slate-900 text-white`}>{b.status === 'DONE' ? 'Cobrar' : 'Vino'}</button>
                  <button disabled={saving} onClick={() => setSel({ id: b.id, what: 'missed' })} aria-label={`No vino ${b.customerName || ''}`} className={white}>No vino</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Contar y cerrar la caja de un profesional. La usa él desde su celular y el dueño, por quien no tiene usuario. */
function CashBody({ storeId, dateKey, row, pending, by, showMoney, days }: {
  storeId: string; dateKey: string; row: CashRow; pending: Booking[]; by: 'pro' | 'owner'; showMoney: boolean; days?: React.ReactNode;
}) {
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [marking, setMarking] = useState(false);
  const c = row.closing;
  const mine = by === 'pro';
  const diff = counted === '' ? null : Number(counted) - row.cash;

  const close = async () => {
    setBusy(true);
    try {
      await saveCashClosing(storeId, { dateKey, staffId: row.staffId, staffName: row.name, expected: row.cash, counted: Number(counted) || 0, note: note.trim(), by });
      toast.success(mine ? 'Caja cerrada' : `Caja de ${row.name} cerrada`);
    } catch { toast.error('No se pudo cerrar la caja. Revisá que tengas internet y probá de nuevo.'); } finally { setBusy(false); }
  };
  const reopen = async () => {
    setBusy(true);
    try { await deleteCashClosing(storeId, c!); setAsking(false); setCounted(''); setNote(''); toast.success('Caja abierta de nuevo'); } catch { toast.error('No se pudo reabrir'); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      {days}
      {!c && pending.length > 0 && <PendingTurns storeId={storeId} list={pending} showMoney={showMoney} onBusy={setMarking} />}
      {showMoney && (
        <div>
          <p className="text-medio text-slate-600">En efectivo tiene que haber</p>
          <p className="text-titulo font-bold text-slate-900 tabular-nums">{money(c ? c.expected : row.cash)}</p>
          <div className="mt-2 divide-y divide-slate-100">
            {row.other.map(([m, v]) => <p key={m} className={line}><span className="text-medio text-slate-600">{m}</span><span className="text-medio font-semibold text-slate-900 tabular-nums">{money(v)}</span></p>)}
            <p className={line}><span className="text-medio font-bold text-slate-900">Total · {turnsText(row.turns)}</span><span className="text-medio font-bold text-slate-900 tabular-nums">{money(row.total)}</span></p>
            {row.tips > 0 && <p className={line}><span className="text-medio text-slate-600">Propinas, aparte{row.tipsTill > 0 ? ` (${money(row.tipsTill)} están en el efectivo)` : ''}</span><span className="text-medio font-semibold text-emerald-700 tabular-nums">{money(row.tips)}</span></p>}
          </div>
        </div>
      )}

      {c ? (
        <div className="rounded-2xl bg-slate-50 p-4 space-y-1" data-testid="caja-cerrada">
          <p className="text-medio font-bold text-slate-900 flex items-center gap-2"><Check className="w-5 h-5 text-emerald-700" /> Caja cerrada{timeOf(c.closedAt) ? ` a las ${timeOf(c.closedAt)}` : ''}</p>
          <p className="text-medio text-slate-700">Contado: <b className="tabular-nums">{money(c.counted)}</b>{showMoney && <> · <b className={diffColor(row.diff!)}>{diffText(row.diff!)}</b></>}</p>
          {c.note && <p className="text-cuerpo text-slate-600">“{c.note}”</p>}
          {showMoney && row.changed !== 0 && <p className="text-cuerpo font-semibold text-amber-800">Después de cerrar, el efectivo {row.changed > 0 ? 'subió' : 'bajó'} {money(Math.abs(row.changed))}.</p>}
          {mine && <p className="text-chico text-slate-500">Si te equivocaste o cobraste algo después, pedile al dueño que te la reabra.</p>}
        </div>
      ) : (
        <>
          <div>
            <label className="block">
              <span className={label}>¿Cuánto efectivo contaste? Sin el cambio con el que {mine ? 'empezaste' : 'empezó'}</span>
              <input className={input} inputMode="numeric" value={counted === '' ? '' : Number(counted).toLocaleString('es-AR')} onChange={(e) => setCounted(e.target.value.replace(/\D/g, '').slice(0, 9))} placeholder="$ (si no hay nada, poné 0)" />
            </label>
            {showMoney && diff != null && <p role="status" className={`mt-2 text-medio font-semibold ${diffColor(diff)}`}>{diff === 0 ? 'Está justo' : diffText(diff)}</p>}
            <label className="mt-3 block">
              <span className={label}>Nota (opcional)</span>
              <input className={input} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej: saqué $5.000 para toallas" />
            </label>
          </div>
        </>
      )}

      {!c && <button disabled={busy || marking || counted === ''} onClick={close} className={big}>{busy ? 'Cerrando…' : pending.length ? `Cerrar igual, con ${pending.length} sin marcar` : mine ? 'Cerrar mi caja' : `Cerrar la caja de ${row.name}`}</button>}
      {c && !mine && (asking ? (
        <div className="space-y-2">
          <p className="text-cuerpo text-slate-600">Se borra este cierre y hay que contar de nuevo.</p>
          <div className="flex gap-2">
            <button onClick={() => setAsking(false)} className="ag-press flex-1 h-12 rounded-2xl bg-white border border-slate-200 font-semibold text-slate-700">Dejarla cerrada</button>
            <button disabled={busy} onClick={reopen} className="ag-press flex-1 h-12 rounded-2xl bg-red-600 text-white font-semibold disabled:opacity-60">Sí, reabrir</button>
          </div>
        </div>
      ) : <button onClick={() => setAsking(true)} className="ag-press w-full h-12 rounded-2xl bg-white border border-slate-200 font-semibold text-slate-700">Reabrir la caja</button>)}
    </div>
  );
}

/** "Cerrar mi caja" del profesional: solo lo que cobró él, hoy o ayer si se olvidó */
export function MyCashSheet({ storeId, staff, showMoney, onClose }: { storeId: string; staff: AgendaStaff; showMoney: boolean; onClose: () => void }) {
  const now = localNow();
  const [day, setDay] = useState(now.dateKey);
  const [paid, setPaid] = useState<Booking[] | null>(null);
  const [closings, setClosings] = useState<CashClosing[] | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [failed, setFailed] = useState(false);
  const fromMs = startAtMs(day, 0), toMs = startAtMs(day, 24 * 60);
  useEffect(() => {
    setPaid(null); setClosings(null); setFailed(false);
    const fail = () => setFailed(true);
    const offs = [
      subscribePaidBetween(storeId, fromMs, toMs, setPaid, fail, staff.id),
      subscribeCashClosings(storeId, day, setClosings, fail, staff.id),
      subscribeBookings(storeId, day, day, setBookings),
    ];
    return () => offs.forEach((f) => f());
  }, [storeId, staff.id, day, fromMs, toMs]);
  const row = useMemo(() => (paid && closings ? cashRows(paid, closings, fromMs, toMs).find((r) => r.staffId === staff.id) || emptyRow(staff.id, staff.name) : null), [paid, closings, fromMs, toMs, staff.id, staff.name]);
  const days = (
    <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100">
      {[['Hoy', now.dateKey], ['Ayer', addDays(now.dateKey, -1)]].map(([t, k]) => <button key={k} aria-pressed={day === k} onClick={() => setDay(k)} className={`h-10 rounded-lg text-cuerpo font-semibold ${day === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{t}</button>)}
    </div>
  );
  return (
    <Modal title="Mi caja" onClose={onClose}>
      {failed ? <p className="text-cuerpo text-red-700">No pudimos leer tus cobros. Revisá que tengas internet y volvé a abrir.</p>
        : !row ? <p className="text-cuerpo text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</p>
        : <CashBody key={day} storeId={storeId} dateKey={day} row={row} by="pro" showMoney={showMoney} days={days} pending={toResolve(bookings.filter((b) => b.staffId === staff.id && b.dateKey === day), now.dateKey, now.min)} />}
    </Modal>
  );
}

/** Caja general del día para el dueño: la de cada profesional, quién falta cerrar y si sobra o falta */
export function CashGeneral({ storeId, dateKey, rows, bookings, shopCash, onPayouts }: { storeId: string; dateKey: string; rows: CashRow[]; bookings: Booking[]; shopCash: number; onPayouts: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const now = localNow();
  const g = cashGeneral(rows, shopCash);
  const sel = rows.find((r) => r.staffId === open);
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-4" data-testid="caja-general">
      <div className="flex items-center justify-between gap-3">
        <p className="text-medio font-bold text-slate-900">Caja general</p>
        <button onClick={onPayouts} className="text-chico font-semibold text-rose-700">Liquidación</button>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <Figure name="Efectivo cobrado" value={money(g.cash)} />
        <Figure name="Ya contado" value={g.closed ? money(g.counted) : '—'} />
        <Figure name="Diferencia" value={g.closed ? diffText(g.diff) : '—'} cls={g.closed ? diffColor(g.diff) : undefined} />
      </div>
      <p className={`mt-3 text-cuerpo ${g.open.length ? 'text-amber-800' : 'text-emerald-700'}`}>{!rows.length ? '' : g.open.length ? `Falta cerrar: ${g.open.join(', ')}` : 'Cerraron todos'}</p>
      <div className="mt-1 divide-y divide-slate-100">
        {rows.map((r) => (
          <button key={r.staffId} onClick={() => setOpen(r.staffId)} className="w-full py-3 flex items-center gap-3 text-left">
            <span className="flex-1 min-w-0">
              <span className="block text-medio font-semibold text-slate-900 truncate">{r.name}</span>
              <span className="block text-chico text-slate-500">{turnsText(r.turns)} · efectivo {money(r.cash)}{r.tips > 0 ? ` · propinas ${money(r.tips)}` : ''}</span>
              {r.changed !== 0 && <span className="block text-chico font-semibold text-amber-800">Cambió {money(Math.abs(r.changed))} después de cerrar</span>}
            </span>
            <span className="text-right shrink-0">
              <span className="block text-medio font-bold text-slate-900 tabular-nums">{money(r.total)}</span>
              <span className={`block text-chico font-semibold ${r.diff === null ? 'text-slate-500' : diffColor(r.diff)}`}>{r.diff === null ? 'Sin cerrar' : r.diff === 0 ? 'Cerró justo' : diffText(r.diff)}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        ))}
        {!rows.length && <p className="py-3 text-cuerpo text-slate-500">Todavía nadie cobró turnos este día.</p>}
        {shopCash > 0 && <p className={line}><span className="text-cuerpo text-slate-600">Gift cards y abonos en efectivo (del local)</span><span className="text-medio font-semibold text-slate-900 tabular-nums">{money(shopCash)}</span></p>}
      </div>
      {sel && (
        <Modal title={`Caja de ${sel.name} · ${dayLabel(dateKey, true).toLowerCase()}`} onClose={() => setOpen(null)}>
          <CashBody storeId={storeId} dateKey={dateKey} row={sel} by="owner" showMoney pending={toResolve(bookings.filter((b) => b.staffId === sel.staffId && b.dateKey === dateKey), now.dateKey, now.min)} />
        </Modal>
      )}
    </section>
  );
}

function Figure({ name, value, cls = 'text-slate-900' }: { name: string; value: string; cls?: string }) {
  return <div className="min-w-0"><p className="text-chico text-slate-500">{name}</p><p className={`text-medio font-bold tabular-nums ${cls}`}>{value}</p></div>;
}
