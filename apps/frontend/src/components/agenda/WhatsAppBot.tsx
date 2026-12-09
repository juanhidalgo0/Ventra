import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { IS_DEMO_BUILD } from '../../demo/flag';
import { waBotConnect, waBotStatus, waBotToggle, type WaBot } from '../../services/agenda';
import { openExternal } from '../../utils/externalLinks';

/**
 * Configurar → Avisos: el bot que toma turnos en el WhatsApp del comercio.
 * Solo se ve en los comercios que Ventra habilitó (prueba): para el resto no aparece nada.
 */
export default function WhatsAppBot({ storeId }: { storeId: string }) {
  const [bot, setBot] = useState<WaBot | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (IS_DEMO_BUILD) return;
    let alive = true;
    const load = () => { waBotStatus(storeId).then((b) => { if (alive) setBot(b); }).catch(() => {}); };
    load();
    // Vuelve de conectar su WhatsApp en la otra ventana
    window.addEventListener('focus', load);
    return () => { alive = false; window.removeEventListener('focus', load); };
  }, [storeId]);
  if (!bot?.allowed) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (err: any) { toast.error(err.message || 'No se pudo completar'); } finally { setBusy(false); }
  };
  const connect = () => run(async () => openExternal(await waBotConnect(storeId)));
  const toggle = () => run(async () => setBot(await waBotToggle(storeId, !bot.enabled)));

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center shrink-0"><MessageCircle className="w-[18px] h-[18px] text-rose-600" /></span>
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
    </section>
  );
}
