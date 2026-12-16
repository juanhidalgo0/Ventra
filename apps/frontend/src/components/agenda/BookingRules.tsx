import { Check } from 'lucide-react';
import type { AgendaConfig } from '../../services/agenda';
import { input, label } from './agendaUi';

type Rule = Pick<AgendaConfig, 'minNoticeMin' | 'maxDaysAhead' | 'autoConfirm'> & { noShowRule: NonNullable<AgendaConfig['noShowRule']> };
/** Tres formas de trabajar ya armadas */
const PRESETS: { id: string; name: string; points: string[]; rule: Rule }[] = [
  { id: 'tranquilo', name: 'Tranquilo', points: ['Reservan hasta último momento', 'Hasta 60 días para adelante', 'Si faltan, no pasa nada'], rule: { minNoticeMin: 0, maxDaysAhead: 60, autoConfirm: true, noShowRule: { enabled: false, after: 2, percent: 30 } } },
  { id: 'normal', name: 'Normal', points: ['Reservan hasta 1 hora antes', 'Hasta 30 días para adelante', 'El que faltó 2 veces deja seña del 30%'], rule: { minNoticeMin: 60, maxDaysAhead: 30, autoConfirm: true, noShowRule: { enabled: true, after: 2, percent: 30 } } },
  { id: 'estricto', name: 'Estricto', points: ['Reservan hasta 4 horas antes', 'Hasta 14 días, y vos confirmás cada turno', 'El que faltó 1 vez deja seña del 50%'], rule: { minNoticeMin: 240, maxDaysAhead: 14, autoConfirm: false, noShowRule: { enabled: true, after: 1, percent: 50 } } },
];
const same = (a: AgendaConfig, r: Rule) => a.minNoticeMin === r.minNoticeMin && a.maxDaysAhead === r.maxDaysAhead && (a.autoConfirm !== false) === r.autoConfirm
  && !!a.noShowRule?.enabled === r.noShowRule.enabled && (!r.noShowRule.enabled || (a.noShowRule?.after === r.noShowRule.after && a.noShowRule?.percent === r.noShowRule.percent));

export function RulePresets({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const cur = PRESETS.find((p) => same(a, p.rule))?.id;
  return (
    <div>
      <div role="radiogroup" aria-label="Forma de trabajar" className="grid sm:grid-cols-3 gap-2">
        {PRESETS.map((p) => {
          const on = cur === p.id;
          return (
            <button key={p.id} role="radio" aria-checked={on} onClick={() => setA({ ...a, ...p.rule })} className={`ag-press text-left rounded-xl border p-4 flex flex-col justify-start ${on ? 'border-rose-600 ring-1 ring-rose-600 bg-rose-50/60' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
              <span className="flex items-center justify-between gap-2 text-grande font-bold text-slate-900">{p.name}{on && <Check className="w-5 h-5 text-rose-700" />}</span>
              {p.points.map((t) => <span key={t} className="block mt-1.5 text-cuerpo text-slate-600">{t}</span>)}
            </button>
          );
        })}
      </div>
      {!cur && <p className="mt-2 text-cuerpo text-slate-500">Hoy tenés tus propias reglas. Si elegís una de estas, las reemplaza.</p>}
    </div>
  );
}

/** Seña solo para los que faltan (la cobra agendaBook) */
export function NoShowRule({ a, setA, toggle }: { a: AgendaConfig; setA: (a: AgendaConfig) => void; toggle: (on: boolean, change: (v: boolean) => void) => React.ReactNode }) {
  const r = a.noShowRule || { enabled: false, after: 2, percent: 30 };
  const set = (p: Partial<typeof r>) => setA({ ...a, noShowRule: { ...r, ...p } });
  return (
    <div className="mt-5 pt-5 border-t border-slate-100">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <p className="text-medio font-semibold text-slate-800">Pedir seña a los que faltan</p>
          <p className="text-chico text-slate-500">{r.enabled ? 'Al resto no se le pide nada. Si no conectaste Mercado Pago, el turno queda “Por confirmar” y decidís vos.' : 'Solo a los clientes que reservaron y no vinieron. Al resto no se le pide nada.'}</p>
        </div>
        {toggle(r.enabled, (v) => set({ enabled: v }))}
      </div>
      {r.enabled && (
        <div className="mt-3 grid sm:grid-cols-2 gap-3">
          <label><span className={label}>Desde</span><select className={input} value={r.after} onChange={(e) => set({ after: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n === 1 ? 'La primera falta' : `${n} faltas`}</option>)}</select></label>
          <label><span className={label}>Seña</span><select className={input} value={r.percent} onChange={(e) => set({ percent: Number(e.target.value) })}>{[20, 30, 50, 100].map((n) => <option key={n} value={n}>{n === 100 ? 'El turno completo' : `${n}% del precio`}</option>)}</select></label>
        </div>
      )}
    </div>
  );
}

/** Tarjeta de sellos: opcional, el dueño elige cada cuántos turnos y qué descuento (la aplica agendaBook) */
export function LoyaltyRule({ a, setA, toggle }: { a: AgendaConfig; setA: (a: AgendaConfig) => void; toggle: (on: boolean, change: (v: boolean) => void) => React.ReactNode }) {
  const r = a.loyalty || { enabled: false, every: 5, percent: 50 };
  const set = (p: Partial<typeof r>) => setA({ ...a, loyalty: { ...r, ...p } });
  const prize = r.percent >= 100 ? 'gratis' : `con ${r.percent}% de descuento`;
  return (
    <div className="mt-5 pt-5 border-t border-slate-100">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <p className="text-medio font-semibold text-slate-800">Tarjeta de sellos</p>
          <p className="text-chico text-slate-500">{r.enabled ? `Cada ${r.every} turnos atendidos, el siguiente va ${prize}. El cliente ve su tarjeta en tu página y el descuento se aplica solo al reservar.` : 'Premiá a los que vuelven: cada tantos turnos, uno con descuento. Vos elegís cuántos y cuánto.'}</p>
        </div>
        {toggle(r.enabled, (v) => set({ enabled: v }))}
      </div>
      {r.enabled && (
        <div className="mt-3 grid sm:grid-cols-2 gap-3">
          <label><span className={label}>Cada</span><select className={input} value={r.every} onChange={(e) => set({ every: Number(e.target.value) })}>{[3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n} turnos atendidos</option>)}</select></label>
          <label><span className={label}>El siguiente va</span><select className={input} value={r.percent} onChange={(e) => set({ percent: Number(e.target.value) })}>{[10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n === 100 ? 'Gratis' : `Con ${n}% de descuento`}</option>)}</select></label>
        </div>
      )}
    </div>
  );
}
