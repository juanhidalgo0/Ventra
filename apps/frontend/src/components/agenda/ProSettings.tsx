import { Hourglass, Repeat, Mail, Star, Megaphone } from 'lucide-react';
import type { AgendaConfig } from '../../services/agenda';

/**
 * Configurar → opciones de la agenda Pro: lista de espera en la página, aviso de "te toca volver" y emails a los clientes.
 * Se guardan con el resto de la configuración (botón Guardar de Configurar).
 */

function Row({ icon: Icon, title, hint, on, onChange }: { icon: any; title: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <span className="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center shrink-0"><Icon className="w-[18px] h-[18px] text-rose-600" /></span>
      <span className="flex-1 min-w-0">
        <span className="block text-medio font-bold text-slate-900">{title}</span>
        <span className="block text-chico text-slate-500">{hint}</span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={title} onClick={() => onChange(!on)} className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${on ? 'bg-rose-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform duration-200 ease-out ${on ? 'translate-x-5' : 'translate-x-0'}`} />
      </button>
    </div>
  );
}

export function AgendaProSettings({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const waitOn = a.waitlist?.enabled !== false;
  const autoOn = !!a.comeback?.auto;
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 divide-y divide-slate-100">
      <Row icon={Hourglass} title="Lista de espera" on={waitOn} onChange={(v) => setA({ ...a, waitlist: { enabled: v } })}
        hint="Si un día está lleno, el cliente se anota desde tu página. Cuando alguien cancela, se lo ofrecemos al primero que encaja." />
      <Row icon={Repeat} title="Avisar solo cuando les toca volver" on={autoOn} onChange={(v) => setA({ ...a, comeback: { ...a.comeback, auto: v } })}
        hint="Calculamos cada cuánto viene cada cliente. Prendido, Ventra le escribe por WhatsApp con su barbero de siempre (cuando el aviso automático esté habilitado) o, si no se puede, por email. Siempre podés avisar a mano desde Clientes → Les toca volver." />
    </section>
  );
}

/** Emails a los clientes (firebase/functions/agenda-emails.js). Sin el campo = prendidos. */
export function AgendaEmailSettings({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const em = a.emails || {};
  const setEm = (k: 'booking' | 'review' | 'marketing', v: boolean) => setA({ ...a, emails: { ...em, [k]: v } });
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      <p className="text-medio font-bold text-slate-900">Más emails a tus clientes</p>
      <p className="mb-3 text-chico text-slate-500">Salen con el nombre y el color de tu negocio, gratis. Le llegan al que dejó su email al reservar (o si se lo cargás vos en el turno).</p>
      <div className="divide-y divide-slate-100">
        <Row icon={Mail} title="Avisos del turno" on={em.booking !== false} onChange={(v) => setEm('booking', v)}
          hint="Confirmado (con el turno para el calendario), cambio de horario, cancelado, pago no completado, te esperábamos y lugar libre de la lista de espera." />
        <Row icon={Star} title="Pedir reseña en Google" on={em.review !== false} onChange={(v) => setEm('review', v)}
          hint="2 horas después del turno atendido, con el link de tus reseñas de Google. A todos por igual y como mucho una vez cada 3 meses por cliente." />
        <Row icon={Megaphone} title={'"Te toca volver" por email'} on={em.marketing !== false} onChange={(v) => setEm('marketing', v)}
          hint="Con el aviso automático prendido, si no se le puede escribir por WhatsApp le llega por email. Tiene link para darse de baja." />
      </div>
    </section>
  );
}
