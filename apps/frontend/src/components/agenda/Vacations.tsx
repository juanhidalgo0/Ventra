import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CalendarClock, MessageCircle, Palmtree, Trash2 } from 'lucide-react';
import { addDays, createDaysOff, dayLabel, deleteBooking, hhmm, localNow, subscribeBookings, whatsappToCustomer, type AgendaConfig, type AgendaStaff, type Booking } from '../../services/agenda';
import { openExternal } from '../subscription/SubscriptionPanel';
import { Modal, input, label } from './agendaUi';

type RenderMove = (b: Booking, close: () => void, done: (nb: Booking) => void) => React.ReactNode;
const pendingTurn = (b: Booking) => b.kind === 'booking' && (b.status === 'PENDING' || b.status === 'CONFIRMED');

/** Turnos que quedaron adentro de un horario bloqueado (vacaciones, día libre): hay que moverlos. */
export function turnsToMove(bookings: Booking[], today: string, nowMin: number) {
  const blocks = bookings.filter((b) => b.kind === 'block');
  return bookings.filter((b) => pendingTurn(b) && (b.dateKey > today || (b.dateKey === today && b.startMin > nowMin))
    && blocks.some((k) => k.dateKey === b.dateKey && (k.staffId === 'ALL' || k.staffId === b.staffId) && k.startMin < b.endMin && b.startMin < k.endMin))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
}

function MoveList({ list, onMove }: { list: Booking[]; onMove: (b: Booking) => void }) {
  return (
    <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
      {list.map((b) => (
        <div key={b.id} className="flex items-center gap-3 px-3.5 py-3">
          <span className="flex-1 min-w-0">
            <span className="block text-medio font-semibold text-slate-900 truncate">{b.customerName || 'Cliente'}</span>
            <span className="block text-cuerpo text-slate-500">{dayLabel(b.dateKey, true)} {hhmm(b.startMin)} · {b.serviceName}{b.staffName ? ` · ${b.staffName}` : ''}</span>
          </span>
          <button onClick={() => onMove(b)} aria-label={`Mover el turno de ${b.customerName || 'cliente'}`} className="ag-press h-11 px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold flex items-center gap-1.5 shrink-0"><CalendarClock className="w-4 h-4" /> Mover</button>
        </div>
      ))}
    </div>
  );
}

/** Se acaba de mover: se ofrece avisarle al cliente */
function MovedNotice({ b, businessName, slug, kind, phones, onDone }: { b: Booking; businessName: string; slug?: string; kind?: string; phones: boolean; onDone: () => void }) {
  return (
    <div className="rounded-2xl bg-emerald-50 px-3.5 py-3">
      <p className="text-medio text-emerald-900"><b>{b.customerName || 'El turno'}</b> quedó {dayLabel(b.dateKey, true).toLowerCase()} a las {hhmm(b.startMin)}.</p>
      {phones && b.customerPhone && <button onClick={() => { openExternal(whatsappToCustomer(b, businessName, 'moved', slug, kind)); onDone(); }} className="ag-press mt-2 h-11 px-4 rounded-xl bg-[#14803C] text-white text-cuerpo font-semibold inline-flex items-center gap-1.5"><MessageCircle className="w-4 h-4" /> Avisarle por WhatsApp</button>}
    </div>
  );
}

/** Hoja con los turnos que quedaron en un horario bloqueado (aviso de la agenda). */
export function TurnsToMove({ list, businessName, slug, kind, phones, onClose, renderMove }: {
  list: Booking[]; businessName: string; slug?: string; kind?: string; phones: boolean; onClose: () => void; renderMove: RenderMove;
}) {
  const [moving, setMoving] = useState<Booking | null>(null);
  const [moved, setMoved] = useState<Booking | null>(null);
  if (moving) return <>{renderMove(moving, () => setMoving(null), (nb) => { setMoving(null); setMoved(nb); })}</>;
  return (
    <Modal title="Turnos para mover" onClose={onClose}>
      <div className="space-y-4">
        {moved && <MovedNotice b={moved} businessName={businessName} slug={slug} kind={kind} phones={phones} onDone={() => setMoved(null)} />}
        {list.length
          ? <><p className="text-cuerpo text-slate-600">Quedaron en un horario que después se bloqueó. Cambiales el día o dáselos a otra persona.</p><MoveList list={list} onMove={setMoving} /></>
          : <p className="py-6 text-center text-medio text-emerald-700 font-semibold">Listo, no queda ninguno.</p>}
      </div>
    </Modal>
  );
}

/** Vacaciones de una persona: se cargan los días y se ve qué turnos hay que mover. */
export default function Vacations({ storeId, agenda, staff, businessName, slug, onClose, renderMove }: {
  storeId: string; agenda: AgendaConfig; staff: AgendaStaff; businessName: string; slug?: string; onClose: () => void; renderMove: RenderMove;
}) {
  const { dateKey: today, min: nowMin } = localNow();
  const [from, setFrom] = useState(addDays(today, 1));
  const [to, setTo] = useState(addDays(today, 7));
  const [list, setList] = useState<Booking[]>([]);
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState<Booking | null>(null);
  const [moved, setMoved] = useState<Booking | null>(null);
  useEffect(() => subscribeBookings(storeId, today, addDays(today, 180), (l) => setList(l.filter((b) => b.staffId === staff.id))), [storeId, staff.id, today]);
  const days = from && to && to >= from ? Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1 : 0;
  // Las que ya están cargadas, juntando los días seguidos
  const loaded = useMemo(() => {
    const off = list.filter((b) => b.kind === 'block' && b.startMin === 0 && b.endMin >= 1440).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    const out: { from: string; to: string; ids: string[] }[] = [];
    for (const b of off) {
      const last = out[out.length - 1];
      if (last && b.dateKey <= addDays(last.to, 1)) { last.to = b.dateKey; last.ids.push(b.id); } else out.push({ from: b.dateKey, to: b.dateKey, ids: [b.id] });
    }
    return out;
  }, [list]);
  const inside = list.filter((b) => pendingTurn(b) && days > 0 && b.dateKey >= from && b.dateKey <= to);
  const toMove = turnsToMove(list, today, nowMin);
  const overlap = loaded.some((v) => v.from <= to && from <= v.to);
  const save = async () => {
    if (!days) return toast.error('El último día tiene que ser después del primero');
    if (days > 62) return toast.error('Se pueden cargar hasta 62 días de una vez');
    if (overlap) return toast.error('Algunos de esos días ya están cargados');
    setBusy(true);
    try {
      await createDaysOff(storeId, { fromKey: from, toKey: to, staffId: staff.id, staffName: staff.name, reason: 'Vacaciones' });
      toast.success(`Listo: nadie puede reservar con ${staff.name} esos días`);
    } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); }
  };
  const remove = async (ids: string[]) => {
    setBusy(true);
    try { await Promise.all(ids.map((id) => deleteBooking(storeId, id))); toast.success(`${staff.name} vuelve a atender esos días`); } catch { toast.error('No se pudo quitar'); } finally { setBusy(false); }
  };
  if (moving) return <>{renderMove(moving, () => setMoving(null), (nb) => { setMoving(null); setMoved(nb); })}</>;
  return (
    <Modal title={`Vacaciones de ${staff.name}`} onClose={onClose} footer={<button disabled={busy || !days || overlap} onClick={save} className="ag-press w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Guardando…' : days === 1 ? 'Cargar 1 día' : `Cargar ${days || ''} días`}</button>}>
      <div className="space-y-5">
        {moved && <MovedNotice b={moved} businessName={businessName} slug={slug} kind={agenda.kind} phones onDone={() => setMoved(null)} />}
        {toMove.length > 0 && (
          <div>
            <p className="mb-2 text-medio font-bold text-amber-800">{toMove.length === 1 ? 'Hay 1 turno para mover' : `Hay ${toMove.length} turnos para mover`}</p>
            <MoveList list={toMove} onMove={setMoving} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label><span className={label}>Primer día</span><input type="date" className={input} min={today} value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label>
          <label><span className={label}>Último día</span><input type="date" className={input} min={from || today} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        {inside.length > 0 && !overlap && <p className="rounded-xl bg-amber-50 text-amber-900 text-cuerpo px-3.5 py-3"><b>{inside.length === 1 ? 'Hay 1 turno dado en esos días.' : `Hay ${inside.length} turnos dados en esos días.`}</b> No se cancelan: al cargar las vacaciones te los mostramos para moverlos.</p>}
        {loaded.length > 0 && (
          <div>
            <p className="mb-1 text-medio font-bold text-slate-900">Ya cargadas</p>
            <div className="divide-y divide-slate-100">
              {loaded.map((v) => (
                <div key={v.from} className="flex items-center gap-3 py-2">
                  <Palmtree className="w-5 h-5 text-slate-400 shrink-0" />
                  <span className="flex-1 text-medio text-slate-700">{dayLabel(v.from, true)}{v.to !== v.from ? ` al ${dayLabel(v.to, true).toLowerCase()}` : ''}</span>
                  <button disabled={busy} onClick={() => remove(v.ids)} className="h-11 px-3 text-cuerpo font-semibold text-red-600 flex items-center gap-1.5"><Trash2 className="w-4 h-4" /> Quitar</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
