import { useState } from 'react';
import { money } from '../mobile/ui';
import { TIP_DEFAULT, tipAmount, type AgendaConfig, type TipsConfig } from '../../services/agenda';
import { input, label } from './agendaUi';

export function Switch({ title, hint, on, onChange, disabled }: { title: string; hint?: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex-1 min-w-0"><span className="block text-medio font-bold text-slate-900">{title}</span>{hint && <span className="block text-chico text-slate-500">{hint}</span>}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={title} disabled={disabled} onClick={() => onChange(!on)} className={`relative w-12 h-7 rounded-full transition-colors shrink-0 disabled:opacity-40 ${on ? 'bg-rose-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform duration-200 ease-out ${on ? 'translate-x-5' : 'translate-x-0'}`} />
      </button>
    </div>
  );
}

const pill = (on: boolean) => `ag-press shrink-0 h-11 px-3.5 rounded-full border text-cuerpo font-semibold disabled:opacity-50 ${on ? 'bg-emerald-700 border-emerald-700 text-white' : 'bg-white border-slate-200 text-slate-700'}`;

/** Elegir la propina: sin propina, los porcentajes del comercio u otro monto. base: sobre cuánto se calcula. */
export function TipPicker({ tips, base, value, onChange, disabled }: { tips: TipsConfig; base: number; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const opts = base > 0 ? tips.options.map((p) => [p, tipAmount(base, p)] as const).filter(([, v]) => v > 0) : [];
  const [other, setOther] = useState<string | null>(null);
  const custom = value > 0 && !opts.some(([, v]) => v === value);
  return (
    <div>
      <div role="group" aria-label="Propina" className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={!value} disabled={disabled} onClick={() => { setOther(null); if (value) onChange(0); }} className={pill(!value)}>Sin propina</button>
        {opts.map(([p, v]) => <button key={p} type="button" aria-pressed={value === v} disabled={disabled} onClick={() => { setOther(null); if (value !== v) onChange(v); }} className={pill(value === v)}>{p} % · {money(v)}</button>)}
        <button type="button" aria-pressed={custom} disabled={disabled} onClick={() => setOther(custom ? String(value) : '')} className={pill(custom)}>{custom ? money(value) : 'Otra'}</button>
      </div>
      {other !== null && (
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); onChange(Number(other) || 0); setOther(null); }}>
          <input autoFocus aria-label="Cuánto dejó de propina" inputMode="numeric" className={input} value={other ? Number(other).toLocaleString('es-AR') : ''} onChange={(e) => setOther(e.target.value.replace(/\D/g, '').slice(0, 7))} placeholder="$ de propina" />
          <button disabled={disabled} className="ag-press h-11 px-4 rounded-xl bg-slate-900 text-white text-cuerpo font-semibold shrink-0">Listo</button>
        </form>
      )}
    </div>
  );
}

/** Configurar → Reservas y señas: propinas. Se guarda con el resto (botón Guardar). */
export function TipsSettings({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const t: TipsConfig = { ...TIP_DEFAULT, ...a.tips };
  const set = (p: Partial<TipsConfig>) => setA({ ...a, tips: { ...t, ...p } });
  const full = !!a.deposit?.enabled && a.deposit.mode !== 'percent' && a.deposit.mode !== 'fixed';
  return (
    <div>
      <Switch title="Anotar propinas" hint="Al cobrar un turno se puede sumar la propina. Es toda de quien atendió: no entra en lo facturado ni en su comisión." on={t.enabled} onChange={(v) => set({ enabled: v })} />
      {t.enabled && (
        <div className="mt-4 space-y-5">
          <div>
            <span className={label}>Porcentajes que se ofrecen</span>
            <div className="flex gap-2">
              {[0, 1, 2].map((i) => (
                <span key={i} className="relative flex-1 max-w-[110px]">
                  <input className={`${input} pr-8`} aria-label={`Porcentaje ${i + 1}`} inputMode="numeric" value={t.options[i] || ''} onChange={(e) => { const o = [...t.options]; o[i] = Math.min(50, Number(e.target.value.replace(/\D/g, '')) || 0); set({ options: o }); }} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-cuerpo text-slate-500">%</span>
                </span>
              ))}
            </div>
            <p className="mt-1 text-chico text-slate-500">Vacío: ese no aparece. Siempre se puede poner otro monto.</p>
          </div>
          <div>
            <span className={label}>La propina en efectivo</span>
            <div className="grid sm:grid-cols-2 gap-2" role="radiogroup" aria-label="La propina en efectivo">
              {([['staff', 'Se la lleva en el momento', 'No se cuenta en la caja.'], ['till', 'Queda en la caja', 'Se suma a su efectivo y se la das en la liquidación.']] as const).map(([v, name, hint]) => (
                <button key={v} type="button" role="radio" aria-checked={t.cash === v} onClick={() => set({ cash: v })} className={`ag-press text-left rounded-xl border p-3 ${t.cash === v ? 'border-rose-600 bg-rose-50' : 'border-slate-200 bg-white'}`}>
                  <span className="block text-medio font-semibold text-slate-900">{name}</span><span className="block text-chico text-slate-500">{hint}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-chico text-slate-500">Por transferencia, tarjeta o Mercado Pago le llega al local: la liquidación te dice cuánto darle a cada uno.</p>
          </div>
          <Switch title="Ofrecer propina al pagar online" disabled={!full && !t.online} on={!!t.online && full} onChange={(v) => set({ online: v })}
            hint={full ? 'El que paga el turno completo con Mercado Pago puede sumar una propina. Viene elegido “Sin propina”.' : 'Funciona cuando el cliente paga el turno completo con Mercado Pago. Con seña no se ofrece.'} />
        </div>
      )}
    </div>
  );
}
