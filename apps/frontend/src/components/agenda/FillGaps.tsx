import { useEffect, useMemo, useState } from 'react';
import { Check, Image as ImageIcon, Loader2, MessageCircle } from 'lucide-react';
import { addDays, daysSince, deepBookingLink, fetchBookingsRange, hhmm, localNow, subscribeClients, waPhone, type AgendaClient, type AgendaConfig, type Booking } from '../../services/agenda';
import { markComebackSent } from '../../services/agendaPro';
import { publicStoreUrl } from '../../utils/storeLinks';
import { openExternal } from '../subscription/SubscriptionPanel';
import { Modal } from './agendaUi';
import { gapOffers, openSlots, type GapOffer } from './openings';

/** Llenar huecos: a quién escribirle por los lugares libres de hoy o de mañana, con el WhatsApp ya escrito. */
export default function FillGaps({ storeId, agenda, businessName, slug, page, onStory, onClose }: {
  storeId: string; agenda: AgendaConfig; businessName: string; slug?: string;
  /** Dónde se reserva dentro de la dirección del comercio ('' o 'turnos') */
  page: string; onStory?: () => void; onClose: () => void;
}) {
  const today = localNow().dateKey;
  const [day, setDay] = useState(today);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [clients, setClients] = useState<AgendaClient[] | null>(null);
  // Se arma al abrir y al cambiar de día: si cambiara con cada aviso, la fila que se acaba de tocar desaparecería
  const [offers, setOffers] = useState<GapOffer[] | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  useEffect(() => { fetchBookingsRange(storeId, today, addDays(today, 1)).then(setBookings).catch(() => setBookings([])); }, [storeId, today]);
  useEffect(() => subscribeClients(storeId, setClients, () => setClients([])), [storeId]);
  const ready = !!bookings && !!clients;
  useEffect(() => { if (ready) setOffers(gapOffers(agenda, day, bookings!, clients!.filter((c) => !sent.has(c.key)), today)); }, [ready, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const free = useMemo(() => (bookings ? openSlots(agenda, day, bookings).filter((x) => x.starts.length) : []), [agenda, bookings, day]);
  const when = day === today ? 'Hoy' : 'Mañana';
  const send = (o: GapOffer) => {
    const base = publicStoreUrl(slug, page);
    const link = base && agenda.enabled ? deepBookingLink(base, { staffId: o.staff.id, serviceId: o.service.id, dateKey: day, startMin: o.start }) : '';
    const who = agenda.staff.filter((s) => s.active !== false).length > 1 ? ` con ${o.staff.name.split(' ')[0]}` : '';
    const text = `Hola ${o.client.name.split(' ')[0]}! ${when} tenemos un lugar a las ${hhmm(o.start)}${who}${businessName ? ` en ${businessName}` : ''}. ¿Lo querés?${link ? ` Reservalo acá: ${link}` : ' Contestame y te lo guardo.'}`;
    openExternal(`https://wa.me/${waPhone(o.client.phone)}?text=${encodeURIComponent(text)}`);
    setSent((s) => new Set(s).add(o.client.key));
    markComebackSent(storeId, o.client).catch(() => {});
  };
  return (
    <Modal title="Llenar huecos" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100">
          {[[today, 'Hoy'], [addDays(today, 1), 'Mañana']].map(([k, t]) => (
            <button key={k} aria-pressed={day === k} onClick={() => setDay(k)} className={`h-10 rounded-lg text-cuerpo font-semibold ${day === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{t}</button>
          ))}
        </div>
        {!ready || !offers ? <p className="py-8 text-cuerpo text-slate-500 flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Buscando lugares…</p>
          : !free.length ? <p className="py-8 text-center text-medio text-slate-600">{when} no quedan horarios para reservar.</p>
          : (
            <>
              <div className="space-y-1.5">
                {free.map(({ staff, starts }) => (
                  <p key={staff.id} className="text-cuerpo text-slate-600 tabular-nums"><b className="text-slate-900">{staff.name}</b>: {starts.slice(0, 6).map((t) => hhmm(t)).join(', ')}{starts.length > 6 ? ` y ${starts.length - 6} más` : ''}</p>
                ))}
              </div>
              {onStory && <button onClick={onStory} className="ag-press w-full h-11 rounded-xl bg-slate-100 text-slate-800 text-cuerpo font-semibold flex items-center justify-center gap-2"><ImageIcon className="w-4 h-4" /> Historia de Instagram con estos horarios</button>}
              <div>
                <p className="text-medio font-bold text-slate-900">{offers.length ? 'Escribiles a estos clientes' : 'No hay a quién escribirle'}</p>
                <p className="text-cuerpo text-slate-500">{offers.length ? 'Hace rato que no vienen y no tienen turno. El mensaje ya sale con un horario.' : 'Acá aparecen los clientes con teléfono que hace rato no vienen y no tienen turno.'}</p>
              </div>
              {offers.length > 0 && (
                <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                  {offers.map((o) => (
                    <div key={o.client.key} className="flex items-center gap-3 px-3.5 py-3">
                      <span className="flex-1 min-w-0">
                        <span className="block text-medio font-semibold text-slate-900 truncate">{o.client.name}</span>
                        <span className="block text-cuerpo text-slate-600 truncate">{hhmm(o.start)} · {o.service.name} · {o.staff.name.split(' ')[0]}</span>
                        <span className="block text-chico text-slate-500">Vino hace {daysSince(o.client.lastVisit!, today)} días</span>
                      </span>
                      {sent.has(o.client.key)
                        ? <span className="h-11 px-2 text-cuerpo font-semibold text-emerald-700 flex items-center gap-1.5"><Check className="w-4 h-4" /> Avisado</span>
                        : <button onClick={() => send(o)} aria-label={`Avisarle a ${o.client.name}`} className="ag-press h-11 px-4 rounded-xl bg-[#14803C] text-white text-cuerpo font-semibold flex items-center gap-1.5 shrink-0"><MessageCircle className="w-4 h-4" /> Avisar</button>}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
      </div>
    </Modal>
  );
}
