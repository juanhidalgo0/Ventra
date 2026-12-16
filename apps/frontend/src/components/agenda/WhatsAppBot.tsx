import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { IS_DEMO_BUILD } from '../../demo/flag';
import { waBotBuy, waBotCancel, waBotConnect, waBotStatus, waBotToggle, type WaBot } from '../../services/agenda';
import { openExternal } from '../../utils/externalLinks';

const money = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
const day = (t: number) => new Date(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });

/**
 * Configurar → Avisos: el bot que toma turnos en el WhatsApp del comercio.
 * Es un extra mensual aparte del plan (firebase/functions/bot-billing.js): sin contratar se ofrece con su precio;
 * contratado (o habilitado a mano por Ventra) se conecta y se prende. Solo lo ve el dueño.
 */
export default function WhatsAppBot({ storeId }: { storeId: string }) {
  const [bot, setBot] = useState<WaBot | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (IS_DEMO_BUILD) return;
    let alive = true;
    const load = () => { waBotStatus(storeId).then((b) => { if (alive) setBot(b); }).catch(() => {}); };
    load();
    // Vuelve de pagar o de conectar su WhatsApp en la otra ventana
    window.addEventListener('focus', load);
    return () => { alive = false; window.removeEventListener('focus', load); };
  }, [storeId]);
  if (!bot || (!bot.allowed && !bot.billing)) return null; // sin precio de la nube todavía no se vende
  const bill = bot.billing;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (err: any) { toast.error(err.message || 'No se pudo completar'); } finally { setBusy(false); }
  };
  const buy = () => run(async () => openExternal(bill?.pendingUrl || await waBotBuy(storeId)));
  const connect = () => run(async () => openExternal(await waBotConnect(storeId)));
  const toggle = () => run(async () => setBot(await waBotToggle(storeId, !bot.enabled)));
  const cancel = () => {
    if (!bill?.paidUntil || !window.confirm(`¿Dar de baja el bot? No se te cobra más y sigue contestando hasta el ${day(bill.paidUntil)}.`)) return;
    run(async () => { setBot(await waBotCancel(storeId)); toast.success('Listo, no se te cobra más'); });
  };

  const icon = <span className="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center shrink-0"><MessageCircle className="w-[18px] h-[18px] text-rose-600" /></span>;

  // Sin contratar: se ofrece
  if (!bot.allowed) {
    return (
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          {icon}
          <div className="flex-1 min-w-0">
            <p className="text-medio font-bold text-slate-900">Bot de turnos en tu WhatsApp</p>
            <p className="text-chico text-slate-500">Contesta a toda hora desde tu mismo número y da turnos solo en los horarios libres. Vos seguís usando WhatsApp en tu celular.</p>
          </div>
        </div>
        <ul className="mt-3 space-y-1 text-chico text-slate-600">
          <li>• Hasta 900 respuestas por mes, también audios.</li>
          <li>• Si contestás vos en un chat, el bot se calla ahí.</li>
          <li>• Lo das de baja cuando quieras desde acá.</li>
        </ul>
        {bot.released && <p className="mt-3 text-chico font-semibold text-amber-700">El bot se desconectó porque no se pagó el mes. Sumalo de nuevo para volver a conectarlo.</p>}
        {bill && (
          <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            <button type="button" onClick={buy} disabled={busy} className="h-10 w-full sm:w-auto px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">
              {busy ? 'Abriendo…' : bill.pendingUrl ? 'Terminar el pago' : `Sumarlo por ${money(bill.price)} por mes`}
            </button>
            <p className="text-chico text-slate-500">Se cobra aparte de tu plan, por Mercado Pago. El primer mes se paga al sumarlo.</p>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        {icon}
        <div className="flex-1 min-w-0">
          <p className="text-medio font-bold text-slate-900">Bot de turnos en tu WhatsApp</p>
          <p className="text-chico text-slate-500">
            {bot.connected
              ? `${bot.display ? `Conectado: ${bot.display}. ` : ''}${bot.enabled ? 'Contesta y da turnos solo. Si respondés vos en un chat, el bot se calla ahí por 12 horas.' : 'Está apagado: prendelo cuando quieras que empiece a contestar.'}`
              : 'Tus clientes te escriben como siempre y el bot les da turno en los horarios libres. Vos seguís usando WhatsApp en tu celular.'}
          </p>
        </div>
        {bot.connected && (
          <button type="button" role="switch" aria-checked={bot.enabled} aria-label="Bot de turnos" disabled={busy} onClick={toggle} className={`relative w-12 h-7 rounded-full transition-colors shrink-0 disabled:opacity-60 ${bot.enabled ? 'bg-rose-600' : 'bg-slate-300'}`}>
            <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform duration-200 ease-out ${bot.enabled ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        )}
      </div>
      {!bot.connected && (
        <div className="mt-3">
          {bot.lost && <p className="mb-2 text-chico font-semibold text-amber-700">Tu WhatsApp se desconectó. Volvé a conectarlo para que el bot siga dando turnos.</p>}
          <ul className="mb-3 space-y-1 text-chico text-slate-500">
            <li>Necesitás WhatsApp Business en el celular y tu cuenta de Facebook.</li>
            <li>Al conectar se cierran tus sesiones de WhatsApp en la computadora.</li>
          </ul>
          <button type="button" onClick={connect} disabled={busy} className="h-10 w-full sm:w-auto px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">
            {busy ? 'Abriendo…' : 'Conectar mi WhatsApp'}
          </button>
        </div>
      )}
      {bill && !bill.gift && bill.paidUntil && (
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-chico text-slate-500">
          <span>
            {bill.renews
              ? `${money(bill.amount || bill.price)} por mes · se renueva el ${day(bill.paidUntil)}`
              : `Dado de baja · contesta hasta el ${day(bill.paidUntil)}`}
          </span>
          {bill.renews
            ? <button type="button" onClick={cancel} disabled={busy} className="font-semibold text-slate-500 underline disabled:opacity-60">Dar de baja</button>
            : <button type="button" onClick={buy} disabled={busy} className="font-semibold text-rose-600 underline disabled:opacity-60">Volver a sumarlo</button>}
        </div>
      )}
    </section>
  );
}
