import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useSearchParams } from 'react-router-dom';
import { Hourglass, ChevronRight, MessageCircle, X, Sparkles } from 'lucide-react';
import { dayLabel, hhmm, waPhone, deepBookingLink, freedText, withWho, isPlaceKind, WAIT_PARTS, type WaitlistEntry, type AgendaConfig } from '../../services/agenda';
import { subscribeWaitlist, removeFromWaitlist, markWaitlistNotified } from '../../services/agendaPro';
import { publicStoreUrl } from '../../utils/storeLinks';
import { openExternal } from '../subscription/SubscriptionPanel';
import { Modal } from './agendaUi';

/**
 * Lista de espera (agenda-pro.js): los clientes que se anotaron desde la página porque no había lugar.
 * Cuando se libera un horario la nube se lo ofrece al primero que encaja; si el aviso automático por WhatsApp
 * todavía no está, acá queda el botón para mandárselo a mano.
 */
export function WaitlistBanner({ storeId, agenda, businessName, slug }: { storeId: string; agenda: AgendaConfig; businessName: string; slug?: string }) {
  const [list, setList] = useState<WaitlistEntry[]>([]);
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get('ver') === 'espera');
  useEffect(() => subscribeWaitlist(storeId, setList), [storeId]);
  useEffect(() => {
    if (params.get('ver') !== 'espera') return;
    setOpen(true); params.delete('ver'); setParams(params, { replace: true });
  }, [params]);
  if (agenda.waitlist?.enabled === false && !list.length) return null;
  const offers = list.filter((e) => e.status === 'offered' && e.offer?.via !== 'auto');
  return (
    <>
      {list.length > 0 && (
        <button onClick={() => setOpen(true)} className={`anim-rise ag-press w-full text-left rounded-2xl p-4 flex items-center gap-3 border ${offers.length ? 'bg-violet-50 border-violet-200' : 'bg-white border-slate-200'}`}>
          <Hourglass className={`w-5 h-5 shrink-0 ${offers.length ? 'text-violet-700' : 'text-slate-500'}`} />
          <span className={`flex-1 text-cuerpo ${offers.length ? 'text-violet-900' : 'text-slate-700'}`}>
            {offers.length
              ? <><b>Se liberó un lugar.</b> {offers.length === 1 ? `Avisale a ${first(offers[0].name)}` : `Avisales a ${offers.length} de la lista de espera`} por WhatsApp.</>
              : <><b>Lista de espera: {list.length}</b> {list.length === 1 ? 'cliente espera' : 'clientes esperan'} que se libere un lugar.</>}
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      )}
      {open && <WaitlistSheet kind={agenda.kind} storeId={storeId} list={list} businessName={businessName} slug={slug} onClose={() => setOpen(false)} />}
    </>
  );
}

const first = (n?: string) => String(n || '').trim().split(/\s+/)[0];

function WaitlistSheet({ storeId, list, businessName, slug, kind, onClose }: { kind?: string; storeId: string; list: WaitlistEntry[]; businessName: string; slug?: string; onClose: () => void }) {
  const days = [...new Set(list.map((e) => e.dateKey))].sort();
  const storeUrl = publicStoreUrl(slug, 'turnos');
  const avisar = (e: WaitlistEntry) => {
    const o = e.offer;
    const link = deepBookingLink(storeUrl, o ? { staffId: o.staffId, serviceId: e.serviceId, dateKey: o.dateKey, startMin: o.startMin } : { staffId: e.staffId, serviceId: e.serviceId, dateKey: e.dateKey });
    const text = o ? freedText(e, businessName, link, o, kind) : `Hola ${first(e.name)}! Te escribimos de ${businessName || 'la agenda'} por tu lugar en la lista de espera para ${dayLabel(e.dateKey, true).toLowerCase()}. Mirá los horarios que hay acá: ${link}`;
    openExternal(`https://wa.me/${waPhone(e.phone)}?text=${encodeURIComponent(text)}`);
    if (o) markWaitlistNotified(storeId, e.id);
  };
  const quitar = async (e: WaitlistEntry) => {
    try { await removeFromWaitlist(storeId, e.id); toast.success(`${first(e.name)} salió de la lista`); } catch { toast.error('No se pudo sacar de la lista'); }
  };
  return (
    <Modal title="Lista de espera" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-cuerpo text-slate-500">Se anotan desde tu página cuando no hay lugar. Si alguien cancela, se lo ofrecemos al primero que encaja: el primero que reserva se lo queda.</p>
        {!list.length && <p className="py-8 text-center text-cuerpo text-slate-400">Nadie en espera por ahora.</p>}
        {days.map((k) => (
          <div key={k}>
            <p className="mb-1.5 text-[12.5px] font-semibold text-slate-500">{dayLabel(k)}</p>
            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {list.filter((e) => e.dateKey === k).map((e) => (
                <div key={e.id} className={`px-3.5 py-3 ${e.status === 'offered' ? 'bg-violet-50/60' : ''}`}>
                  <div className="flex items-start gap-3">
                    <span className="flex-1 min-w-0">
                      <span className="block text-medio font-semibold text-slate-900 truncate">{e.name}</span>
                      <span className="block text-chico text-slate-500">{e.serviceName}{e.staffName ? (withWho(kind, e.staffName) && ` ·${withWho(kind, e.staffName)}`) : isPlaceKind(kind) ? '' : ' · con cualquiera'} · {WAIT_PARTS[e.part] || 'Cualquier hora'}</span>
                      {e.status === 'offered' && e.offer && (
                        <span className="mt-1 flex items-center gap-1 text-chico font-semibold text-violet-700"><Sparkles className="w-3.5 h-3.5" /> Se liberó {hhmm(e.offer.startMin)}{e.offer.staffName ? withWho(kind, isPlaceKind(kind) ? e.offer.staffName : first(e.offer.staffName)) : ''}{e.offer.via === 'auto' ? ' · le avisamos por WhatsApp' : ''}</span>
                      )}
                    </span>
                    <button onClick={() => quitar(e)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center shrink-0" aria-label={`Sacar a ${e.name} de la lista`}><X className="w-4 h-4 text-slate-500" /></button>
                  </div>
                  <button onClick={() => avisar(e)} className={`mt-2.5 w-full h-10 rounded-xl text-cuerpo font-semibold flex items-center justify-center gap-1.5 ${e.status === 'offered' ? 'bg-[#1FAF55] text-white' : 'bg-emerald-50 text-emerald-800'}`}>
                    <MessageCircle className="w-4 h-4" /> {e.status === 'offered' ? `Avisarle que se liberó ${e.offer ? hhmm(e.offer.startMin) : ''}` : 'Escribirle'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
