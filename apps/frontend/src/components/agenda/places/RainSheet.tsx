import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Loader2, MessageCircle } from 'lucide-react';
import { addDays, createBlock, dayLabel, fetchBookingsRange, hhmm, localNow, markRain, occupies, toMin, whatsappToCustomer, type AgendaConfig, type Booking } from '../../../services/agenda';
import { Modal, input, label } from '../agendaUi';
import { openExternal } from '../../subscription/SubscriptionPanel';

const nowHalf = () => hhmm(Math.floor(localNow().min / 30) * 30);

/**
 * Se larga a llover: cierra las canchas sin techo (o el lavadero) desde una hora, para que nadie más reserve, y deja a mano
 * el mensaje para cada cliente con su link, donde elige otro horario. El turno no se cancela: la seña sigue valiendo.
 */
export default function RainSheet({ storeId, agenda, businessName, slug, initialDay, phones, onClose }: {
  storeId: string; agenda: AgendaConfig; businessName: string; slug?: string; initialDay: string; phones: boolean; onClose: () => void;
}) {
  const today = localNow().dateKey;
  const days = [0, 1, 2, 3].map((n) => addDays(today, n));
  const [day, setDay] = useState(days.includes(initialDay) ? initialDay : today);
  const courts = agenda.staff.filter((s) => s.active !== false);
  const [sel, setSel] = useState<string[]>(courts.filter((c) => !c.roof).map((c) => c.id));
  const [from, setFrom] = useState(day === today ? nowHalf() : '00:00');
  const [list, setList] = useState<Booking[] | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    setList(null);
    fetchBookingsRange(storeId, day, day).then((l) => alive && setList(l)).catch(() => { if (alive) { setList([]); toast.error('No se pudieron leer los turnos'); } });
    return () => { alive = false; };
  }, [storeId, day]);
  const start = toMin(from);
  const hit = (list || []).filter((b) => b.kind === 'booking' && (b.status === 'PENDING' || b.status === 'CONFIRMED') && occupies(b) && sel.includes(b.staffId) && b.endMin > start && !b.stage);
  const close = async () => {
    if (!sel.length) return toast.error('Elegí qué se cierra');
    setBusy(true);
    try {
      const at = { dateKey: day, startMin: start, endMin: 1440, reason: 'Lluvia' };
      if (sel.length === courts.length) await createBlock(storeId, { ...at, staffId: 'ALL' });
      else for (const c of courts.filter((x) => sel.includes(x.id))) await createBlock(storeId, { ...at, staffId: c.id, staffName: c.name });
      setClosed(true);
      toast.success('Listo: nadie más puede reservar ese rato');
    } catch { toast.error('No se pudo cerrar'); } finally { setBusy(false); }
  };
  const warn = (b: Booking) => {
    openExternal(whatsappToCustomer(b, businessName, 'rain', slug, agenda.kind));
    setSent(new Set([...sent, b.id]));
    markRain(storeId, b.id).catch(() => {});
  };
  return (
    <Modal title="Suspender por lluvia" onClose={onClose}
      footer={closed
        ? <button onClick={onClose} className="w-full h-12 rounded-2xl bg-slate-900 text-white font-semibold">Terminé</button>
        : <button disabled={busy} onClick={close} className="w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Cerrando…' : `Cerrar ${start ? `desde las ${from}` : 'todo el día'}`}</button>}>
      <div className="space-y-4">
        {closed ? <p className="text-cuerpo font-medium text-emerald-900 bg-emerald-50 rounded-xl px-3.5 py-3">Cerrado. Si para de llover, tocá el recuadro gris “Lluvia” en la agenda y liberá el horario.</p> : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={label} htmlFor="rain-day">Día</label><select id="rain-day" className={input} value={day} onChange={(e) => { setDay(e.target.value); setFrom(e.target.value === today ? nowHalf() : '00:00'); }}>{days.map((k) => <option key={k} value={k}>{dayLabel(k)}</option>)}</select></div>
              <div><label className={label} htmlFor="rain-from">Desde las</label><input id="rain-from" type="time" step={1800} className={input} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
            </div>
            {courts.length > 1 && (
              <div>
                <span className={label}>{agenda.kind === 'deportes' ? 'Qué canchas se cierran' : 'Qué boxes se cierran'}</span>
                <div className="flex flex-wrap gap-2">
                  {courts.map((c) => { const on = sel.includes(c.id); return <button key={c.id} aria-pressed={on} onClick={() => setSel(on ? sel.filter((x) => x !== c.id) : [...sel, c.id])} className={`ag-press h-11 px-4 rounded-xl text-cuerpo font-semibold border ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{c.name}</button>; })}
                </div>
              </div>
            )}
          </>
        )}
        <div>
          <p className="text-medio font-bold text-slate-900">{!list ? 'Buscando turnos…' : hit.length ? `${hit.length === 1 ? 'Hay 1 turno' : `Hay ${hit.length} turnos`} en ese rato` : 'No hay turnos en ese rato'}</p>
          {hit.length > 0 && <p className="text-cuerpo text-slate-500 mt-0.5">Mandale a cada uno su mensaje: va con el link para elegir otro horario. Si pagó seña, le sigue valiendo.</p>}
          {!list ? <Loader2 className="w-5 h-5 mt-4 text-rose-600 animate-spin" /> : (
            <div className="mt-2 divide-y divide-slate-100">
              {hit.map((b) => {
                const ok = sent.has(b.id) || !!b.rainAt;
                return (
                  <div key={b.id} className="py-3 flex items-center gap-3">
                    <span className="w-12 text-medio font-bold tabular-nums text-slate-900">{hhmm(b.startMin)}</span>
                    <span className="flex-1 min-w-0"><span className="block text-medio font-semibold text-slate-900 truncate">{b.customerName}</span><span className="block text-chico text-slate-500 truncate">{[b.serviceName, agenda.kind === 'deportes' ? b.staffName : ''].filter(Boolean).join(' · ')}</span></span>
                    {b.customerPhone && phones
                      ? <button onClick={() => warn(b)} className={`ag-press h-11 px-3.5 rounded-xl text-cuerpo font-semibold flex items-center gap-1.5 ${ok ? 'bg-slate-100 text-slate-600' : 'bg-[#1FAF55] text-white'}`}>{ok ? <><Check className="w-4 h-4" /> Avisado</> : <><MessageCircle className="w-4 h-4" /> Avisar</>}</button>
                      : <span className="text-chico text-slate-500">Sin teléfono</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
