import { BarChart3, Hourglass, Repeat, Mail, Star } from 'lucide-react';
import { reviewUrlOf, type AgendaConfig } from '../../services/agenda';
import { ReviewPoster } from './Reviews';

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
      <Row icon={Repeat} title="Avisar solo cuando les toca volver" on={autoOn && a.emails?.marketing !== false} onChange={(v) => setA({ ...a, comeback: { ...a.comeback, auto: v }, ...(v ? { emails: { ...a.emails, marketing: true } } : {}) })}
        hint="Calculamos cada cuánto viene cada cliente. Prendido, Ventra le manda un email gratis con el link para reservar, si te dejó su correo. Por WhatsApp le avisás vos con un toque, desde Clientes → Les toca volver." />
    </section>
  );
}

function TextField({ id, type, label, hint, placeholder, value, bad, onChange }: { id: string; type: string; label: string; hint: string; placeholder: string; value: string; bad: string; onChange: (v: string) => void }) {
  return (
    <div className="py-3 last:pb-0">
      <label htmlFor={id} className="block text-medio font-bold text-slate-900">{label}</label>
      <p className="text-chico text-slate-500 mb-2">{hint}</p>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-invalid={!!bad}
        className={`w-full h-11 px-3.5 rounded-xl border bg-white text-medio text-slate-900 outline-none focus:ring-2 focus:ring-rose-100 ${bad ? 'border-amber-500' : 'border-slate-200 focus:border-rose-400'}`} />
      {bad && <p className="mt-1.5 text-chico font-semibold text-amber-700">{bad}</p>}
    </div>
  );
}
// Mismos controles que la nube (agenda-emails.js reviewUrlOf, agenda-mail.js replyOf): lo que no pasa, no se usa
const EMAIL_RE = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]{2,}$/;

/** Reseñas de Google: el link (email, página, WhatsApp y cartel) y el cartel con QR */
export function ReviewSettings({ a, setA, businessName }: { a: AgendaConfig; setA: (a: AgendaConfig) => void; businessName: string }) {
  const url = reviewUrlOf(a);
  return (
    <div className="space-y-4">
      <TextField id="ag-review" type="url" label="Link de tus reseñas" placeholder="https://g.page/r/…" value={a.reviewUrl || ''} onChange={(v) => setA({ ...a, reviewUrl: v.trim() })}
        hint="Buscá tu negocio en Google con tu cuenta, tocá Pedir opiniones y copiá el link. Sin él no se piden reseñas."
        bad={a.reviewUrl && !url ? 'No es un link de Google: tiene que empezar con https://g.page o https://maps.app.goo.gl' : ''} />
      <ReviewPoster url={url} businessName={businessName} />
    </div>
  );
}

/** El mail de los lunes para el dueño (firebase/functions/agenda-weekly.js). Sin el campo = prendido. */
export function WeeklySummarySetting({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      <Row icon={BarChart3} title="Resumen de los lunes para vos" on={a.ownerWeekly !== false} onChange={(v) => setA({ ...a, ownerWeekly: v })}
        hint="Cada lunes a las 9 te llega un email con los turnos, lo cobrado y las faltas de la semana, y a cuántos clientes conviene escribirles. Va al correo de tu cuenta." />
    </section>
  );
}

/** Emails a los clientes (firebase/functions/agenda-emails.js). Sin el campo = prendidos. */
export function AgendaEmailSettings({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const em = a.emails || {};
  const reply = a.replyEmail || '';
  const setEm = (k: 'booking' | 'review', v: boolean) => setA({ ...a, emails: { ...em, [k]: v } });
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      <p className="text-medio font-bold text-slate-900">Más emails a tus clientes</p>
      <p className="mb-3 text-chico text-slate-500">Salen con el nombre y el color de tu negocio, gratis. Le llegan al que dejó su email al reservar (o si se lo cargás vos en el turno).</p>
      <div className="divide-y divide-slate-100">
        <Row icon={Mail} title="Avisos del turno" on={em.booking !== false} onChange={(v) => setEm('booking', v)}
          hint="Confirmado (con el turno para el calendario), cambio de horario, cancelado, pago no completado, te esperábamos y lugar libre de la lista de espera." />
        <Row icon={Star} title="Pedir reseña en Google" on={em.review !== false} onChange={(v) => setEm('review', v)}
          hint="2 horas después del turno atendido, con tu link de Reseñas en Google (más abajo). A todos por igual y como mucho una vez cada 3 meses por cliente." />
        <TextField id="ag-reply" type="email" label="Tu email para las respuestas" placeholder="tunegocio@gmail.com" value={reply} onChange={(v) => setA({ ...a, replyEmail: v.trim() })}
          hint="Si un cliente responde un aviso, te llega acá. El cliente ve esta dirección. Vacío: le avisamos que no responda."
          bad={reply && !EMAIL_RE.test(reply) ? 'Revisá el email' : ''} />
      </div>
    </section>
  );
}
