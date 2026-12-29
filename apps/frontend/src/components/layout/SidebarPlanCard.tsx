import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, AlertTriangle, Lock, Link2, Gift } from 'lucide-react';
import api from '../../services/api';
import { CARD_URL, openExternal, SUBSCRIPTION_CHANGED, type SubscriptionStatus } from '../subscription/SubscriptionPanel';

/**
 * Tarjeta del plan arriba de Configuración, en el lateral verde (prueba 2026-12-02):
 * activo → plan y renovación; gracia → "Tu pago no entró"; vencido → solo lectura; sin vincular → vincular.
 * Sin suscripción que mostrar (equipo exento, demo) no aparece.
 */
export default function SidebarPlanCard({ collapsed }: { collapsed: boolean }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      // Solo para mirar la tarjeta en la vista previa (el equipo de prueba está exento)
      if ((import.meta as any).env?.DEV) {
        try {
          const fake = localStorage.getItem('plan_card_demo');
          if (fake) { setStatus(JSON.parse(fake)); return; }
        } catch { /* sin almacenamiento */ }
      }
      api.get('/subscription/status', { silent: true } as any).then(({ data }) => { if (alive) setStatus(data); }).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 5 * 60 * 1000);
    window.addEventListener(SUBSCRIPTION_CHANGED, load);
    return () => { alive = false; window.clearInterval(t); window.removeEventListener(SUBSCRIPTION_CHANGED, load); };
  }, []);

  if (!status) return null;
  const s: any = status;
  const goAccount = () => navigate('/settings?tab=suscripcion');
  const pay = () => openExternal('https://ventra.store/cuenta.html?pagar=1');
  const name = (s.planName || 'Ventra').replace(/^Ventra\s+/i, '');
  const renew = s.paidUntil ? new Date(s.paidUntil).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' }) : null;

  let v: { tone: 'ok' | 'warn' | 'bad'; icon: any; title: string; detail: string; cta?: string; onCta?: () => void; bar?: number } | null = null;
  const addCard = () => openExternal(CARD_URL);
  if (s.trialNoCard && s.state === 'ACTIVE') {
    // Prueba gratis sin tarjeta: días que quedan y el botón para dejarla
    const days = s.daysLeft ?? 0;
    v = { tone: days <= 3 ? 'warn' : 'ok', icon: Gift, title: 'Prueba gratis', detail: days <= 1 ? 'Hoy es el último día' : `Te quedan ${days} días`, cta: 'Dejar la tarjeta', onCta: addCard, bar: days > 3 ? Math.max(0.06, Math.min(1, days / 7)) : undefined };
  } else if (s.trialNoCard && s.state === 'READ_ONLY') {
    v = { tone: 'bad', icon: Lock, title: 'Terminó la prueba', detail: 'Dejá la tarjeta para seguir', cta: 'Dejar la tarjeta', onCta: addCard };
  } else if (s.state === 'ACTIVE') {
    const days = s.daysLeft ?? 30;
    v = days <= 3
      ? { tone: 'warn', icon: AlertTriangle, title: `Plan ${name}`, detail: days <= 0 ? 'Vence hoy' : `Vence en ${days} ${days === 1 ? 'día' : 'días'}`, cta: 'Revisar pago', onCta: goAccount }
      : { tone: 'ok', icon: Sparkles, title: `Plan ${name}`, detail: renew ? `Renueva el ${renew}` : 'Activo', bar: Math.max(0.06, Math.min(1, days / 30)) };
  } else if (s.state === 'GRACE') {
    v = { tone: 'warn', icon: AlertTriangle, title: 'Tu pago no entró', detail: `Quedan ${s.daysLeft ?? 0} días de gracia`, cta: 'Pagar ahora', onCta: pay };
  } else if (s.state === 'READ_ONLY') {
    v = { tone: 'bad', icon: Lock, title: 'Plan vencido', detail: 'La caja quedó en solo lectura', cta: 'Renovar', onCta: pay };
  } else if (s.state === 'NEEDS_LINK') {
    v = { tone: 'bad', icon: Link2, title: 'PC sin vincular', detail: 'Vinculala para poder vender', cta: 'Vincular', onCta: goAccount };
  }
  if (!v) return null;

  const box = {
    ok: 'bg-white/[0.07] border-white/10 hover:bg-white/[0.11]',
    warn: 'bg-[#F6D34E]/15 border-[#F6D34E]/40 hover:bg-[#F6D34E]/20',
    bad: 'bg-red-500/15 border-red-400/40 hover:bg-red-500/20',
  }[v.tone];
  const iconCls = { ok: 'text-[#9EDDC3]', warn: 'text-[#F6D34E]', bad: 'text-red-300' }[v.tone];

  if (collapsed) {
    return (
      <button onClick={v.onCta || goAccount} title={`${v.title} · ${v.detail}`} className={`w-full h-10 mb-2 rounded-lg border flex items-center justify-center cursor-pointer ${box}`}>
        <v.icon className={`w-[17px] h-[17px] ${iconCls}`} />
      </button>
    );
  }

  // Todo en orden: un renglón, como un ítem más del menú (las alertas sí se muestran grandes)
  if (v.tone === 'ok' && !v.cta) {
    return (
      <button onClick={goAccount} title={`${v.title} · ${v.detail}`}
        className="w-full flex items-center gap-3 px-3 h-8 mb-0.5 rounded-lg text-[#C3E3D5] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer">
        <v.icon className={`w-[17px] h-[17px] shrink-0 ${iconCls}`} />
        <span className="text-[13px] font-semibold text-white truncate">{v.title}</span>
        <span className="ml-auto text-[11.5px] text-[#A9D6C3] truncate">{v.detail}</span>
      </button>
    );
  }

  // Notebook chica: con todo en orden, un renglón (tocarlo lleva a la cuenta, que tiene el botón)
  const slim = v.tone === 'ok';
  return (
    <div role="button" tabIndex={0} onClick={goAccount} onKeyDown={(e) => { if (e.key === 'Enter') goAccount(); }}
      className={`mb-2.5 rounded-xl border px-3 py-2.5 cursor-pointer transition-colors ${slim ? 'bajo:mb-1.5 bajo:px-2.5 bajo:py-2 bajo:flex bajo:items-center bajo:justify-between bajo:gap-2' : ''} ${box}`}>
      <div className="flex items-center gap-2">
        <v.icon className={`w-4 h-4 shrink-0 ${iconCls}`} />
        <span className="text-[13px] font-bold text-white truncate">{v.title}</span>
      </div>
      <p className={`text-[11.5px] text-[#A9D6C3] mt-0.5 pl-6 truncate ${slim ? 'bajo:hidden' : ''}`}>{v.detail}</p>
      {slim && s.trialNoCard && <span className="hidden bajo:inline shrink-0 text-[11.5px] font-semibold text-[#CDEEE0]">{s.daysLeft ?? 0} días</span>}
      {v.bar !== undefined && (
        <div className="bajo:hidden mt-2 ml-6 h-1 rounded-full bg-white/15 overflow-hidden">
          <div className="h-full rounded-full bg-[#67C7A0]" style={{ width: `${v.bar * 100}%` }} />
        </div>
      )}
      {v.cta && (
        <button onClick={(e) => { e.stopPropagation(); v!.onCta?.(); }}
          className={`${slim ? 'bajo:hidden' : ''} mt-2 ml-6 h-7 px-2.5 rounded-lg text-[12px] font-bold cursor-pointer ${v.tone === 'bad' ? 'bg-red-500 hover:bg-red-600 text-white' : 'bg-[#F6D34E] hover:bg-[#EDBE24] text-[#5A4212]'}`}>
          {v.cta}
        </button>
      )}
    </div>
  );
}
