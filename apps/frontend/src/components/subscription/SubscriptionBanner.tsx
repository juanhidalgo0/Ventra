import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Gift, Lock } from 'lucide-react';
import api from '../../services/api';
import { usePlanStore } from '../../stores/planStore';
import { CARD_URL, GUIA_VINCULAR_URL, LOAD_HELP_URL, openExternal, SUBSCRIPTION_CHANGED, type SubscriptionStatus } from './SubscriptionPanel';

/** Franja superior cuando la suscripción está en gracia o en solo lectura. */
export default function SubscriptionBanner({ menuShowsTrial = false }: { /** El menú lateral ya muestra los días de prueba: en una notebook chica la franja no se repite */ menuShowsTrial?: boolean }) {
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    const load = () => api.get('/subscription/status').then(({ data }) => {
      if (!alive) return;
      setStatus(data);
      // Le cambiaron el plan (desde el admin o al pagar otro): el menú se actualiza sin reiniciar la app
      const ps = usePlanStore.getState();
      if (ps.loaded && !ps.isDemo && data?.plan !== undefined && data.plan !== ps.plan) ps.load();
    }).catch(() => {});
    load();
    const interval = window.setInterval(load, 5 * 60 * 1000);
    window.addEventListener(SUBSCRIPTION_CHANGED, load);
    return () => {
      alive = false;
      window.clearInterval(interval);
      window.removeEventListener(SUBSCRIPTION_CHANGED, load);
    };
  }, []);

  // Prueba gratis sin tarjeta: los días que quedan y, al final, pedir la tarjeta (sin gracia: al terminar, solo lectura)
  if (status?.trialNoCard && (status.state === 'ACTIVE' || status.state === 'READ_ONLY')) {
    const ended = status.state === 'READ_ONLY';
    const days = status.daysLeft ?? 0;
    const end = status.trialEndsAt ? new Date(status.trialEndsAt).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' }) : null;
    const ask = ended || days <= 3;
    const text = ended
      ? 'Terminó tu prueba gratis: Ventra quedó en solo lectura. Dejá la tarjeta y seguís vendiendo; tus datos están guardados.'
      : ask
        ? `${days <= 1 ? 'Hoy es tu último día gratis' : `Te quedan ${days} días gratis`}. Dejá la tarjeta para seguir sin cortes: no se cobra nada${end ? ` hasta el ${end}` : ''}.`
        : `Prueba gratis: te quedan ${days} días. ¿Te cargamos los productos? Mandanos tu lista o tu Excel y lo hacemos gratis.`;
    const tone = ended ? 'bg-red-50 border-red-200 text-red-800' : ask ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900';
    const btn = ended ? 'bg-red-600 hover:bg-red-700' : ask ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-700 hover:bg-emerald-800';
    return (
      <div role={ask ? 'alert' : 'status'} className={`keep-style mx-2 md:mx-0 mb-3 px-4 py-2.5 bajo:mb-2 bajo:py-1 rounded-xl border flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] font-semibold ${menuShowsTrial && !ask ? 'bajo:hidden' : ''} ${tone}`}>
        {ended ? <Lock className="w-4 h-4 shrink-0" /> : <Gift className="w-4 h-4 shrink-0" />}
        <span className="flex-1 min-w-[200px]">{text}</span>
        {!ask && (
          <button onClick={() => openExternal(LOAD_HELP_URL)} className={`h-8 bajo:h-7 px-3 rounded-lg text-white text-[12px] font-bold ${btn}`}>
            Que me ayuden
          </button>
        )}
        <button onClick={() => openExternal(CARD_URL)} className={ask ? `h-8 bajo:h-7 px-3 rounded-lg text-white text-[12px] font-bold ${btn}` : 'h-8 bajo:h-7 px-3 rounded-lg border border-current/30 text-[12px] font-bold hover:bg-white/60'}>
          Dejar la tarjeta
        </button>
      </div>
    );
  }

  if (!status || !['GRACE', 'READ_ONLY', 'NEEDS_LINK'].includes(status.state)) return null;

  if (status.state === 'NEEDS_LINK') {
    return (
      <div role="alert" className="keep-style mx-2 md:mx-0 mb-3 px-4 py-2.5 bajo:mb-2 bajo:py-1 rounded-xl border bg-red-50 border-red-200 text-red-800 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] font-semibold">
        <Lock className="w-4 h-4 shrink-0" />
        <span className="flex-1 min-w-[200px]">Esta PC no está vinculada a una suscripción: no se puede vender hasta vincularla con tu cuenta de Ventra.</span>
        <button onClick={() => openExternal(GUIA_VINCULAR_URL)} className="h-8 bajo:h-7 px-2 text-[12px] font-bold underline underline-offset-2 hover:text-red-900">
          ¿Cómo se hace?
        </button>
        <button onClick={() => navigate('/settings?tab=suscripcion')} className="h-8 bajo:h-7 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[12px] font-bold">
          Vincular esta PC
        </button>
      </div>
    );
  }

  const readOnly = status.state === 'READ_ONLY';
  const days = status.daysLeft ?? 0;
  const text = readOnly
    ? 'Suscripción vencida: Ventra está en modo solo lectura. No se pueden hacer ventas ni registrar cambios.'
    : days === 0
      ? 'Tu suscripción venció: hoy es el último día de gracia.'
      : `Tu suscripción venció: ${days === 1 ? 'queda 1 día' : `quedan ${days} días`} de gracia.`;

  return (
    <div
      role="alert"
      className={`keep-style mx-2 md:mx-0 mb-3 px-4 py-2.5 bajo:mb-2 bajo:py-1 rounded-xl border flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] font-semibold ${
        readOnly ? 'bg-red-50 border-red-200 text-red-800' : 'bg-amber-50 border-amber-200 text-amber-900'
      }`}
    >
      {readOnly ? <Lock className="w-4 h-4 shrink-0" /> : <Clock className="w-4 h-4 shrink-0" />}
      <span className="flex-1 min-w-[200px]">{text}</span>
      <button onClick={() => openExternal('https://ventra.store/cuenta.html?pagar=1')} className={`h-8 bajo:h-7 px-3 rounded-lg text-white text-[12px] font-bold ${readOnly ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'}`}>
        Renovar
      </button>
      <button onClick={() => navigate('/settings?tab=suscripcion')} className="h-8 bajo:h-7 px-3 rounded-lg border border-current/30 text-[12px] font-bold hover:bg-white/60">
        Ver suscripción
      </button>
    </div>
  );
}
