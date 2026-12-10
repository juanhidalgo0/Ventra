import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, Check, Facebook, Instagram, MapPin, MessageCircle, Music2, Megaphone } from 'lucide-react';
import {
  CHANNEL_LABEL, CHANNEL_LINKS, addDays, channelLink, channelStats, fetchBookingsRange, localNow,
  type Booking, type BookingChannel,
} from '../../services/agenda';
import { demoShareInstead } from '../../services/clientPreview';
import { money } from '../mobile/ui';

/** De dónde llegan los clientes: un link para cada red y, en Clientes, cuántos trae cada una. */

const ICON: Partial<Record<BookingChannel, any>> = { instagram: Instagram, whatsapp: MessageCircle, google: MapPin, facebook: Facebook, tiktok: Music2 };
const COLOR: Partial<Record<BookingChannel, string>> = {
  instagram: 'bg-pink-50 text-pink-600', whatsapp: 'bg-emerald-50 text-emerald-700', google: 'bg-sky-50 text-sky-700',
  facebook: 'bg-blue-50 text-blue-700', tiktok: 'bg-slate-100 text-slate-800',
};
const BAR: Partial<Record<BookingChannel, string>> = { instagram: 'bg-pink-500', whatsapp: 'bg-emerald-500', google: 'bg-sky-500', facebook: 'bg-blue-600', tiktok: 'bg-slate-800' };

/** Un link para cada red: así la agenda sabe exacto de dónde vino cada reserva */
export function ChannelLinks({ publicUrl, storeId }: { publicUrl: string; storeId?: string | null }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (src: string) => {
    if (demoShareInstead(storeId || null, 'turnos')) return;
    try {
      await navigator.clipboard.writeText(channelLink(publicUrl, src));
      setCopied(src); setTimeout(() => setCopied((c) => (c === src ? null : c)), 2200);
      toast.success('Link copiado');
    } catch { toast.error('No se pudo copiar'); }
  };
  return (
    <div className="divide-y divide-slate-100 -my-1">
      {CHANNEL_LINKS.map(({ ch, src, where, hint }) => {
        const Icon = ICON[ch] || Megaphone;
        const done = copied === src;
        return (
          <div key={src} className="flex items-center gap-3 py-2.5">
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${COLOR[ch] || 'bg-slate-100 text-slate-700'}`}><Icon className="w-5 h-5" /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-medio font-semibold text-slate-800">{where}</span>
              <span className="block text-chico text-slate-500 line-clamp-2">{hint}</span>
            </span>
            <button onClick={() => copy(src)} aria-label={`Copiar el link para ${where}`}
              className={`ag-press h-10 px-3.5 rounded-xl text-cuerpo font-semibold flex items-center gap-1.5 shrink-0 border ${done ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'}`}>
              {done ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {done ? 'Copiado' : 'Copiar'}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** "De dónde vienen tus clientes" (últimos 90 días), arriba de la lista de clientes */
export function ChannelStats({ storeId }: { storeId: string }) {
  const today = localNow().dateKey;
  const [list, setList] = useState<Booking[] | null>(null);
  useEffect(() => {
    let off = false;
    fetchBookingsRange(storeId, addDays(today, -90), addDays(today, 60)).then((l) => { if (!off) setList(l); }).catch(() => { if (!off) setList([]); });
    return () => { off = true; };
  }, [storeId, today]);
  if (!list) return null;
  const { rows, unknown } = channelStats(list, today);
  const fresh = rows.reduce((s, r) => s + r.fresh, 0);
  const top = rows[0];
  const max = Math.max(1, ...rows.map((r) => r.fresh || r.turns));

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      <p className="text-medio font-bold text-slate-900">De dónde vienen tus clientes</p>
      {!rows.length ? (
        <p className="mt-1 text-cuerpo text-slate-500">
          Desde ahora cada reserva anota si llegó por Instagram, WhatsApp, Google u otro lado. En unos días vas a ver acá qué red te trae más clientes.
          Para que sea exacto, usá un link para cada red (en <a href="#/agenda/pagina" className="font-semibold text-slate-700 underline underline-offset-2">Mi página y link</a>).
        </p>
      ) : (
        <>
          <p className="mt-0.5 text-cuerpo text-slate-500">
            {top && top.fresh > 0
              ? <><b className="text-slate-800">{CHANNEL_LABEL[top.ch]}</b> te trajo {top.fresh === 1 ? '1 cliente nuevo' : `${top.fresh} clientes nuevos`}{top.money > 0 ? <> y <b className="text-slate-800">{money(top.money)}</b></> : ''}.</>
              : 'Últimos 90 días, por red.'}
          </p>
          <div className="mt-3 space-y-2.5">
            {rows.map((r) => {
              const Icon = ICON[r.ch] || Megaphone;
              return (
                <div key={r.ch} className="flex items-center gap-3">
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${COLOR[r.ch] || 'bg-slate-100 text-slate-700'}`}><Icon className="w-4 h-4" /></span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-cuerpo font-semibold text-slate-800 truncate">{CHANNEL_LABEL[r.ch]}</span>
                      <span className="text-chico text-slate-500 tabular-nums shrink-0">
                        {r.fresh > 0 ? `${r.fresh} nuevo${r.fresh === 1 ? '' : 's'}` : `${r.turns} turno${r.turns === 1 ? '' : 's'}`}
                        {r.fresh > 0 && r.back > 0 ? ` · ${r.back} volvi${r.back === 1 ? 'ó' : 'eron'}` : ''}
                        {r.money > 0 ? ` · ${money(r.money)}` : ''}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className={`h-full rounded-full ${BAR[r.ch] || 'bg-slate-400'}`} style={{ width: `${Math.max(4, ((r.fresh || r.turns) / max) * 100)}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-chico text-slate-400">
            Últimos 90 días{fresh ? ` · ${fresh} cliente${fresh === 1 ? '' : 's'} nuevo${fresh === 1 ? '' : 's'} con dato` : ''}{unknown ? ` · ${unknown} nuevo${unknown === 1 ? '' : 's'} sin dato: al cargar un turno a mano, tocá "¿Cómo llegó?"` : ''}.
          </p>
        </>
      )}
    </section>
  );
}
