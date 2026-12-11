import { useEffect, useRef, useState } from 'react';
import { Cloud, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { openExternal } from '../subscription/SubscriptionPanel';

interface FirstLinkState {
  available: boolean;
  linked: boolean;
  pending: { url: string; expiresAt: string } | null;
  sync: { phase: string; progress: { label: string; done: number; total: number } | null; lastError: string | null; lastSyncAt: string | null };
}

/**
 * "¿Ya usás Ventra?" en la entrada de una PC nueva y vacía: entra con Google en el navegador,
 * vincula la PC y baja los datos del comercio (usuarios incluidos). Sin esto, una PC con un
 * administrador creado a mano no tenía forma de traer la cuenta (ver first-link.controller.ts).
 * Solo aparece si el servidor dice que se puede: PC sin vincular, sin productos ni ventas.
 */
export default function FirstLink({ onDone }: { onDone: () => void }) {
  const [state, setState] = useState<FirstLinkState | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const doneRef = useRef(false);

  useEffect(() => {
    api.get('/subscription/first-link').then(({ data }) => setState(data)).catch(() => setState(null));
  }, []);

  // Esperando que entre con Google y después que baje todo
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(async () => {
      try {
        const { data } = await api.post('/subscription/first-link/check');
        setState(data);
        const ready = data.linked && data.sync.lastSyncAt && ['idle', 'offline'].includes(data.sync.phase) && !data.sync.progress;
        if (ready && !doneRef.current) {
          doneRef.current = true;
          setWaiting(false);
          toast.success('¡Listo! Ya están los datos de tu comercio. Entrá con tu usuario de siempre.', { duration: 7000 });
          onDone();
        }
      } catch { /* reintenta en el próximo ciclo */ }
    }, 3000);
    return () => window.clearInterval(id);
  }, [waiting, onDone]);

  if (!state || (!state.available && !waiting)) return null;

  const start = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/subscription/first-link/start');
      setState(data);
      if (data.pending?.url) openExternal(data.pending.url);
      setWaiting(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo empezar. Revisá internet y probá de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const p = state.sync.progress;
  const pct = p && p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : null;

  return (
    <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-[13px] text-slate-700">
      {!waiting ? (
        <>
          <p className="font-semibold text-slate-900 flex items-center gap-2"><Cloud className="w-4 h-4 text-emerald-600" /> ¿Ya usás Ventra en otra PC o en la web?</p>
          <p className="mt-1 leading-snug">Entrá con la cuenta de Google de tu suscripción y esta PC trae tus productos, ventas y usuarios. Después entrás con tu usuario de siempre.</p>
          <button type="button" onClick={start} disabled={busy}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 transition-colors cursor-pointer disabled:opacity-60">
            {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Abriendo…</> : 'Entrar con Google y traer mis datos'}
          </button>
        </>
      ) : !state.linked ? (
        <>
          <p className="font-semibold text-slate-900 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-emerald-600" /> Esperando que entres con Google…</p>
          <p className="mt-1 leading-snug">Se abrió el navegador. Entrá con la cuenta de tu suscripción y confirmá esta PC; acá sigue solo.</p>
          {state.pending?.url && (
            <button type="button" onClick={() => openExternal(state.pending!.url)} className="mt-2 font-semibold text-emerald-700 underline underline-offset-2 cursor-pointer">
              No se abrió, abrir de nuevo
            </button>
          )}
        </>
      ) : (
        <>
          <p className="font-semibold text-slate-900 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-emerald-600" /> {p?.label || 'Bajando los datos de tu comercio'}…</p>
          {pct !== null && (
            <div className="mt-2 h-2 rounded-full bg-emerald-100 overflow-hidden"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} /></div>
          )}
          <p className="mt-2 leading-snug">{state.sync.lastError || 'No cierres Ventra. Cuando termine, entrás con tu usuario de siempre.'}</p>
        </>
      )}
    </div>
  );
}
