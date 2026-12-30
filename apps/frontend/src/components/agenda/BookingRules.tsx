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

/** Datos obligatorios de la reserva online (los controla agendaBook) */
export function RequiredData({ a, setA, toggle }: { a: AgendaConfig; setA: (a: AgendaConfig) => void; toggle: (on: boolean, change: (v: boolean) => void) => React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <p className="text-medio font-semibold text-slate-800">Exigir nombre y apellido</p>
          <p className="text-chico text-slate-500">{a.fullName ? 'Con el nombre solo no se puede reservar.' : 'Hoy alcanza con el nombre. El WhatsApp y el email se piden siempre.'}</p>
        </div>
        {toggle(!!a.fullName, (v) => setA({ ...a, fullName: v }))}
      </div>
      <label className="block mt-4"><span className={label}>Fecha de nacimiento</span>
        <select className={input} value={a.askBirth || ''} onChange={(e) => { const { askBirth: _, ...rest } = a; setA(e.target.value ? { ...rest, askBirth: e.target.value as 'optional' | 'required' } : rest); }}>
          <option value="">No pedirla</option><option value="optional">Pedirla, sin obligar</option><option value="required">Obligatoria para reservar</option>
        </select>
      </label>
      <p className="mt-1 text-chico text-slate-500">{a.askBirth ? 'Se la pedimos una sola vez en cada celular. Los próximos cumpleaños aparecen en Clientes.' : 'Sirve para saludar a tus clientes en su cumpleaños.'}</p>
    </div>
  );
}

const NOTICE: [number, string][] = [[0, 'Hasta la hora del turno'], [60, 'Hasta 1 hora antes'], [120, 'Hasta 2 horas antes'], [240, 'Hasta 4 horas antes'], [720, 'Hasta 12 horas antes'], [1440, 'Hasta 1 día antes'], [2880, 'Hasta 2 días antes']];
export const POLICY_MAX = 500;
/** Límite para cancelar (lo aplica agendaManage) y el texto del comercio */
export function BookingPolicy({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const min = a.cancelNoticeMin || 0;
  return (
    <div className="mt-5 pt-5 border-t border-slate-100 space-y-4">
      <div>
        <label><span className={label}>El cliente puede cancelar o cambiar su turno</span>
          <select className={input} value={min} onChange={(e) => setA({ ...a, cancelNoticeMin: Number(e.target.value) })}>
            {!NOTICE.some(([m]) => m === min) && <option value={min}>Hasta {min} minutos antes</option>}
            {NOTICE.map(([m, t]) => <option key={m} value={m}>{t}</option>)}
          </select></label>
        <p className="mt-1 text-chico text-slate-500">{min ? 'Después de ese momento tiene que escribirte. Vos podés cancelar o cambiar siempre. El que recién reservó tiene 15 minutos para arrepentirse.' : 'Lo hace solo desde el link de su turno.'}</p>
      </div>
      <div>
        <label><span className={label}>Política de reservas</span>
          <textarea className={`${input} h-auto py-2.5 resize-none`} rows={3} maxLength={POLICY_MAX} value={a.policy || ''} onChange={(e) => setA({ ...a, policy: e.target.value })} placeholder="Ej.: Te esperamos 10 minutos. Si llegás más tarde, el turno se pierde." /></label>
        <p className="mt-1 text-chico text-slate-500">El cliente lo lee antes de confirmar{min ? ', junto con el límite para cancelar' : ''}.</p>
      </div>
    </div>
  );
}
