import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import toast from 'react-hot-toast';
import { MessageCircle, Printer } from 'lucide-react';
import {
  clientKeyOf, daysSince, fetchClientBookings, localNow, markReviewAsked, reviewAskedOn, reviewText, reviewUrlOf, waPhone,
  type AgendaConfig, type Booking,
} from '../../services/agenda';
import { openExternal } from '../../utils/externalLinks';
import { printReport } from '../../utils/ticketPrinter';
import { label } from './agendaUi';

/**
 * Reseñas de Google: el pedido por WhatsApp desde el turno atendido y el cartel con QR. Se piden a todos por igual y sin
 * ofrecer nada a cambio (premios, puntos o descuentos): lo prohíbe Google.
 */

const RECENT_DAYS = 90; // igual que REVIEW_EVERY_DAYS de firebase/functions/agenda-emails.js

/** En el turno atendido: abre el WhatsApp de quien atiende con el pedido ya escrito */
export function AskReview({ storeId, agenda, b, businessName, owner }: { storeId: string; agenda: AgendaConfig; b: Booking; businessName: string; owner: boolean }) {
  const navigate = useNavigate();
  const url = reviewUrlOf(agenda), key = clientKeyOf(b);
  const [before, setBefore] = useState<string | null>(null);
  useEffect(() => {
    setBefore(null);
    if (!url || !key) return;
    let alive = true;
    fetchClientBookings(storeId, key, b.customerName).then((l) => { if (alive) setBefore(l.filter((x) => x.id !== b.id).reduce<string | null>((m, x) => { const d = reviewAskedOn(x); return d && (!m || d > m) ? d : m; }, null)); }).catch(() => {});
    return () => { alive = false; };
  }, [storeId, key, b.id, url]);
  if (!url) return owner ? (
    <p className="text-cuerpo text-slate-600">Para pedirle una reseña en Google, <button onClick={() => navigate('/agenda/avisos')} className="font-semibold text-rose-700 underline underline-offset-2 min-h-[44px]">cargá el link de tu negocio</button>.</p>
  ) : null;
  const last = [reviewAskedOn(b), before].filter(Boolean).sort().pop() as string | undefined;
  const days = last ? daysSince(last, localNow().dateKey) : null;
  const recent = days !== null && days < RECENT_DAYS;
  const ask = () => {
    openExternal(`https://wa.me/${waPhone(b.customerPhone || '')}?text=${encodeURIComponent(reviewText(b.customerName || '', businessName, url))}`);
    markReviewAsked(storeId, b).catch(() => toast.error('No se pudo anotar que ya se la pediste'));
  };
  return (
    <div>
      <p className={label}>Reseña en Google</p>
      {recent && <p className="mb-2 text-cuerpo text-slate-600">Ya se la pidieron {days === 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`}. Mejor no insistir.</p>}
      <button onClick={ask} className={`ag-press w-full h-11 rounded-xl text-cuerpo font-semibold flex items-center justify-center gap-1.5 ${recent ? 'bg-slate-100 text-slate-700' : 'bg-[#1FAF55] text-white'}`}><MessageCircle className="w-4 h-4" /> {recent ? 'Pedírsela igual' : 'Pedirle una reseña'}</button>
    </div>
  );
}

function Poster({ qr, name }: { qr: string; name: string }) {
  return (
    <div style={{ width: '105mm', height: '148.5mm', boxSizing: 'border-box', padding: '9mm 10mm 8mm', background: '#fff', color: '#111', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', textAlign: 'center', fontFamily: 'inherit', overflow: 'hidden' }}>
      <div>
        <div style={{ fontSize: '25pt', fontWeight: 800, lineHeight: 1.05 }}>¿Cómo te fue hoy?</div>
        <div style={{ fontSize: '13pt', marginTop: '2.5mm' }}>Contalo en Google. Tarda 30 segundos.</div>
        <div aria-hidden style={{ fontSize: '25pt', lineHeight: 1, letterSpacing: '1.5mm', marginTop: '3mm', color: '#F5B301' }}>★★★★★</div>
      </div>
      <img src={qr} alt="Código QR para dejar una reseña en Google" style={{ width: '62mm', height: '62mm' }} />
      <div>
        <div style={{ fontSize: '11pt' }}>Apuntá con la cámara de tu celular</div>
        <div style={{ fontSize: '15pt', fontWeight: 700, marginTop: '2mm', maxHeight: '13mm', overflow: 'hidden', overflowWrap: 'anywhere' }}>{name}</div>
      </div>
    </div>
  );
}

/** En Configurar → Avisos: el cartel para el espejo o el mostrador */
export function ReviewPoster({ url, businessName }: { url: string; businessName: string }) {
  const [qr, setQr] = useState('');
  const [size, setSize] = useState<1 | 4>(4);
  useEffect(() => {
    let alive = true;
    setQr('');
    if (url) QRCode.toDataURL(url, { margin: 0, width: 900, errorCorrectionLevel: 'M' }).then((d) => { if (alive) setQr(d); }).catch(() => {});
    return () => { alive = false; };
  }, [url]);
  if (!url) return <p className="text-cuerpo text-slate-600">Cuando cargues el link, acá vas a poder imprimir un cartel con el QR.</p>;
  const print = async () => {
    await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>('#printable-review-qr img')).map((i) => i.decode().catch(() => undefined)));
    await printReport({ width: 210, height: 297 });
  };
  return (
    <div>
      <p className="text-medio font-bold text-slate-900">Cartel con QR</p>
      <p className="mb-3 text-chico text-slate-500">Para el espejo o el mostrador: el cliente lo escanea y deja su reseña ahí mismo.</p>
      <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
        <div className="shrink-0 self-center rounded-xl overflow-hidden ring-1 ring-slate-200 bg-white">{qr ? <div style={{ zoom: 0.45 } as any}><Poster qr={qr} name={businessName} /></div> : <div className="w-[178px] h-[252px]" />}</div>
        <div className="flex-1 space-y-3">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tamaño del cartel">
            {([[4, '4 chicos', 'Cuatro por hoja, para recortar'], [1, '1 grande', 'Hoja A4 entera']] as const).map(([n, t, h]) => (
              <button key={n} role="radio" aria-checked={size === n} onClick={() => setSize(n)} className={`rounded-xl border-2 px-3 py-2.5 text-left ${size === n ? 'border-rose-600 bg-rose-50' : 'border-slate-200 bg-white'}`}>
                <span className="block text-medio font-bold text-slate-900">{t}</span><span className="block text-chico text-slate-500">{h}</span>
              </button>
            ))}
          </div>
          <button disabled={!qr} onClick={print} className="ag-press w-full h-12 rounded-2xl bg-rose-600 text-white text-medio font-semibold flex items-center justify-center gap-2 disabled:opacity-60"><Printer className="w-5 h-5" /> Imprimir</button>
          <p className="text-chico text-slate-500">Antes de pegarlo, escanealo con tu celular para ver que abra tu negocio. No ofrezcas premios ni descuentos por la reseña: Google puede borrarlas.</p>
        </div>
      </div>
      {qr && createPortal(
        <div id="printable-review-qr" style={{ display: 'none' }}>
          <style>{`@media print {
            @page { size: 210mm 297mm; margin: 0 !important; }
            html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; overflow: visible !important; }
            body > *:not(#printable-review-qr) { display: none !important; }
            #printable-review-qr { display: block !important; }
            #printable-review-qr * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          }`}</style>
          {size === 1
            ? <div style={{ width: '210mm', height: '296mm', overflow: 'hidden' }}><div style={{ zoom: 1.99 } as any}><Poster qr={qr} name={businessName} /></div></div>
            : <div style={{ width: '210mm', height: '296mm', overflow: 'hidden', display: 'grid', gridTemplateColumns: '105mm 105mm', gridAutoRows: '148mm' }}>
              {[0, 1, 2, 3].map((i) => <div key={i} style={{ height: '148mm', overflow: 'hidden', boxSizing: 'border-box', borderRight: i % 2 ? 0 : '0.2mm dashed #bbb', borderBottom: i < 2 ? '0.2mm dashed #bbb' : 0 }}><Poster qr={qr} name={businessName} /></div>)}
            </div>}
        </div>, document.body)}
    </div>
  );
}
