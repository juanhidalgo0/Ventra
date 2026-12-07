import { useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, Mail, MessageCircle } from 'lucide-react';
import { addDays, localNow, sendTestEmail, whatsappToCustomer, withWho, type AgendaConfig, type Booking } from '../../services/agenda';
import { openExternal } from '../subscription/SubscriptionPanel';

type Kind = 'confirm' | 'remind' | 'moved' | 'cancel';
const KINDS: [Kind, string][] = [['remind', 'Recordatorio'], ['confirm', 'Confirmación'], ['moved', 'Cambio'], ['cancel', 'Cancelación']];

/** *negrita* de WhatsApp */
const bold = (t: string) => t.split(/(\*[^*\n]+\*)/g).map((p, i) => (/^\*.+\*$/.test(p) ? <b key={i}>{p.slice(1, -1)}</b> : p));

/** Así le llega al cliente: el mensaje de verdad, con un turno de ejemplo, y mandarse uno de prueba. */
export default function NoticePreview({ storeId, a, businessName, slug, whatsapp, auto }: {
  storeId: string; a: AgendaConfig; businessName: string; slug?: string; whatsapp?: string;
  /** Los recordatorios salen solos */ auto: boolean;
}) {
  const [kind, setKind] = useState<Kind>('remind');
  const [sending, setSending] = useState(false);
  const sv = a.services.find((s) => s.active !== false), st = a.staff.find((s) => s.active !== false);
  const biz = businessName || 'Tu negocio';
  const b = {
    id: 'ejemplo', kind: 'booking', status: 'CONFIRMED', dateKey: addDays(localNow().dateKey, 1), startMin: 17 * 60, endMin: 17 * 60 + 30,
    staffId: st?.id || '', staffName: st?.name || '', serviceName: sv?.name || 'Turno', customerName: 'Lucas', customerPhone: whatsapp || '',
  } as Booking;
  const url = whatsappToCustomer(b, biz, kind, slug, a.kind);
  const template = auto && kind === 'remind';
  const text = template
    ? `Hola Lucas! Te recordamos tu turno en *${biz}*: *${b.serviceName}*${withWho(a.kind, b.staffName)}, mañana a las 17:00.`
    : decodeURIComponent(url.split('?text=')[1] || '');
  const email = async () => {
    setSending(true);
    try { toast.success(`Te mandamos uno a ${await sendTestEmail(storeId)}`); } catch (e: any) { toast.error(e?.message || 'No se pudo mandar la prueba'); } finally { setSending(false); }
  };
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px] items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap gap-2">
          {KINDS.map(([k, t]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)} className={`ag-press h-11 px-4 rounded-full text-cuerpo font-semibold border ${kind === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{t}</button>)}
        </div>
        <p className="mt-3 text-cuerpo text-slate-500">{template ? 'Sale solo, desde el número de Ventra, con un texto como este y los dos botones.' : 'Lo mandás vos con un toque, desde tu WhatsApp. Le sumamos el link de su turno.'}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {whatsapp && !template && <button onClick={() => openExternal(url)} className="ag-press h-11 px-4 rounded-xl bg-[#14803C] text-white text-cuerpo font-semibold flex items-center gap-2"><MessageCircle className="w-4 h-4" /> Probarlo en mi WhatsApp</button>}
          <button disabled={sending} onClick={email} className="ag-press h-11 px-4 rounded-xl bg-slate-100 text-slate-800 text-cuerpo font-semibold flex items-center gap-2 disabled:opacity-60">{sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />} Mandarme el email</button>
        </div>
      </div>
      <div className="rounded-2xl bg-[#E9E3DA] p-4" aria-label="Así se ve el mensaje">
        <div className="rounded-xl rounded-tl-sm bg-white px-3.5 py-2.5 text-medio text-slate-900 whitespace-pre-line break-words">{bold(text)}</div>
        {template && <div className="mt-1 grid gap-1">{['Confirmo', 'Necesito cambiarlo'].map((t) => <span key={t} className="rounded-xl bg-white py-2.5 text-center text-medio font-semibold text-[#0B6BB5]">{t}</span>)}</div>}
      </div>
    </div>
  );
}
