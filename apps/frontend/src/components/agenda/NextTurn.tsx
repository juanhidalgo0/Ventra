import { useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ChevronRight, DoorOpen, UserX } from 'lucide-react';
import { clientKeyOf, localTip, tipsOf, type AgendaConfig, changePayment, dueOf, hhmm, occupies, setArrived, setBookingStatus, PAY_METHODS, type Booking } from '../../services/agenda';
import { money } from '../mobile/ui';
import { LoyaltyBox, useLoyaltyCard } from './Loyalty';
import { TipPicker } from './Tips';

/** El turno del que hay que ocuparse: el primero del día que no terminó. */
export const currentTurn = (list: Booking[], skipped: Set<string>) => list
  .filter((b) => b.kind === 'booking' && occupies(b) && b.status !== 'AWAITING_PAYMENT' && b.status !== 'DONE' && !b.payment && !skipped.has(b.id))
  .sort((a, b) => a.startMin - b.startMin)[0] as Booking | undefined;

/** Con qué pagó: queda cobrado solo y acá se corrige el medio con un toque. */
export function PayMethods({ storeId, b, agenda }: { storeId: string; b: Booking; agenda: AgendaConfig }) {
  const [busy, setBusy] = useState(false);
  if (!b.payment) return null;
  const list = PAY_METHODS.includes(b.payment.method) ? PAY_METHODS : [b.payment.method, ...PAY_METHODS];
  const set = async (method: string) => {
    if (busy || method === b.payment!.method) return;
    setBusy(true);
    try { await changePayment(storeId, b, { method, amount: b.payment!.amount }); } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); }
  };
  const tips = tipsOf(agenda);
  const setTip = async (tip: number) => {
    if (busy) return;
    setBusy(true);
    try { await changePayment(storeId, b, { method: b.payment!.method, amount: b.payment!.amount, tip, tipCash: tips?.cash }); toast.success(tip ? `Propina anotada: ${money(tip)}` : 'Sin propina'); } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); }
  };
  return (<>
    <div role="radiogroup" aria-label="Con qué pagó" className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1">
      {list.map((m) => {
        const on = b.payment!.method === m;
        return <button key={m} role="radio" aria-checked={on} disabled={busy} onClick={() => set(m)} className={`ag-press shrink-0 h-10 px-3.5 rounded-full border text-cuerpo font-semibold ${on ? 'bg-emerald-700 border-emerald-700 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>{m}</button>;
      })}
    </div>
    {tips && <div className="mt-3"><p className="mb-1.5 text-cuerpo font-semibold text-slate-700">¿Dejó propina?</p><TipPicker tips={tips} base={b.payment.amount || b.loyalty?.full || 0} value={localTip(b)} onChange={setTip} disabled={busy} /></div>}
  </>);
}

/**
 * Un turno por vez, sin abrir nada: Llegó y Terminé (que además lo deja cobrado). Para quien atiende
 * solo lo suyo: el barbero con su celular, o un local de una persona.
 */
export default function NextTurn({ storeId, agenda, bookings, nowMin, showMoney, onOpen, onFinish }: {
  storeId: string; agenda: AgendaConfig; bookings: Booking[]; nowMin: number; showMoney: boolean;
  onOpen: (b: Booking) => void;
  /** Atendido (y cobrado, si corresponde) */
  onFinish: (b: Booking) => Promise<unknown>;
}) {
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  const last = bookings.find((x) => x.id === lastId && x.payment);
  const b = currentTurn(bookings, skipped);
  const card = useLoyaltyCard(storeId, agenda, b ? clientKeyOf(b) : null);
  if (!b && !last) return null;
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try { await fn(); toast.success(msg); } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); }
  };
  const here = !!b?.arrivedAt;
  const late = !!b && !here && nowMin - b.startMin >= 10;
  const due = b ? dueOf(b) : 0;
  const big = 'ag-press w-full h-14 rounded-2xl bg-rose-600 text-white text-grande font-bold flex items-center justify-center gap-2.5 disabled:opacity-60';
  const small = 'h-11 px-4 text-cuerpo font-semibold flex items-center gap-1.5';
  return (
    <section aria-label="Turno de ahora" className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      {last && (
        <div className={b ? 'pb-4 mb-4 border-b border-slate-100' : ''}>
          <p className="mb-2 text-medio text-slate-700 flex items-center gap-2"><Check className="w-5 h-5 text-emerald-700 shrink-0" /><span><b>{last.customerName || 'El turno'}</b> quedó cobrado{showMoney ? <>: <b>{money(last.payment!.amount)}</b></> : ''}</span></p>
          <PayMethods storeId={storeId} b={last} agenda={agenda} />
        </div>
      )}
      {b && (<>
        <button onClick={() => onOpen(b)} className="w-full flex items-center gap-4 text-left">
          <span className="text-titulo font-bold tabular-nums text-rose-700 shrink-0">{hhmm(b.startMin)}</span>
          <span className="flex-1 min-w-0">
            <span className="block text-grande font-bold text-slate-900 truncate">{b.customerName || 'Cliente'}</span>
            <span className="block text-cuerpo text-slate-500 truncate">{b.serviceName}{late ? <b className="text-amber-700"> · {nowMin >= b.endMin ? 'ya pasó su hora: ¿vino?' : `${nowMin - b.startMin} min tarde`}</b> : here ? <b className="text-emerald-700"> · ya llegó</b> : null}</span>
          </span>
          <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
        </button>
        {b.loyalty ? <p className="ag-gold mt-3 rounded-xl px-4 py-3 text-medio font-bold">{due <= 0 ? 'Gratis, no cobrar' : `Con el premio de su tarjeta${showMoney ? `: cobrar ${money(due)}` : ''}`}</p>
          : card?.reward ? <div className="mt-3"><LoyaltyBox storeId={storeId} agenda={agenda} b={b} /></div> : null}
        <div className="mt-4">
          {!here
            ? <button disabled={busy} onClick={() => run(() => setArrived(storeId, b.id, true), 'Anotado: ya llegó')} className={big}><DoorOpen className="w-6 h-6" /> Llegó</button>
            : <button disabled={busy} onClick={() => run(async () => { await onFinish(b); setLastId(b.id); }, due ? 'Terminado y cobrado' : 'Turno terminado')} className={big}><Check className="w-6 h-6" /> Terminé{showMoney && due ? ` y cobré ${money(due)}` : ''}</button>}
        </div>
        <div className="mt-1 flex items-center justify-center gap-1">
          {late && <button disabled={busy} onClick={() => run(() => setBookingStatus(storeId, b.id, 'NO_SHOW', b), 'Marcado: no vino')} className={`${small} text-red-700`}><UserX className="w-4 h-4" /> No vino</button>}
          {here
            ? <button disabled={busy} onClick={() => run(() => setArrived(storeId, b.id, false), 'Listo: todavía no llegó')} className={`${small} text-slate-500`}>Todavía no llegó</button>
            : <button onClick={() => setSkipped((s) => new Set(s).add(b.id))} className={`${small} text-slate-500`}>Ver el siguiente</button>}
        </div>
      </>)}
    </section>
  );
}
