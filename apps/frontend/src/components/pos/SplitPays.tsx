import { money } from '../mobile/ui';

/** Cuánto pone cada uno, en pesos enteros. Lo que no da justo lo ponen los primeros: siempre suma el total. */
export function splitAmounts(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  const rest = Math.floor(total - base * parts);
  const cents = Math.round((total - base * parts - rest) * 100) / 100;
  return Array.from({ length: parts }, (_, i) => Math.round((base + (i < rest ? 1 : 0) + (i === 0 ? cents : 0)) * 100) / 100);
}

/** Los pagos de la venta: lo que pusieron todos, sumado por medio */
export function splitPayments(total: number, methods: (string | null)[]): { method: string; amount: number }[] {
  const map = new Map<string, number>();
  splitAmounts(total, methods.length).forEach((a, i) => { const m = methods[i] || 'CASH'; map.set(m, Math.round(((map.get(m) || 0) + a) * 100) / 100); });
  return [...map].map(([method, amount]) => ({ method, amount })).filter((p) => p.amount > 0);
}

/** Cuenta en partes iguales: se marca con qué paga cada uno y se cobra todo en una sola venta */
export default function SplitPays({ total, value, options, onChange }: { total: number; value: (string | null)[]; options: { id: string; name: string }[]; onChange: (fn: (v: (string | null)[]) => (string | null)[]) => void }) {
  const amounts = splitAmounts(total, value.length);
  const cols = { gridTemplateColumns: `repeat(${Math.min(3, options.length)}, minmax(0, 1fr))` };
  const btn = (on: boolean) => `min-h-[44px] px-2 rounded-xl border-2 text-[13px] font-bold leading-tight cursor-pointer transition-colors ${on ? 'border-rose-600 bg-rose-600 text-white' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-rose-400'}`;
  return (
    <div>
      <div className="flex items-center gap-3 pb-2.5">
        <span className="w-[96px] shrink-0 text-[13px] font-semibold text-slate-600 dark:text-slate-300">Todos con</span>
        <div className="flex-1 grid gap-1.5" style={cols}>
          {options.map((o) => <button key={o.id} type="button" onClick={() => onChange((v) => v.map(() => o.id))} className={btn(false)}>{o.name}</button>)}
        </div>
      </div>
      <ul className="border-t border-slate-200 dark:border-slate-700">
        {value.map((m, i) => (
          <li key={i} className="flex items-center gap-3 py-2 border-b border-slate-100 dark:border-slate-800">
            <span className="w-[96px] shrink-0">
              <span className="block text-[12px] text-slate-500">Persona {i + 1}</span>
              <span className="block text-[16px] font-bold tabular-nums text-slate-900 dark:text-white">{money(amounts[i])}</span>
            </span>
            <div className="flex-1 grid gap-1.5" style={cols}>
              {options.map((o) => <button key={o.id} type="button" aria-pressed={m === o.id} aria-label={`Persona ${i + 1}: ${o.name}`} onClick={() => onChange((v) => v.map((x, n) => (n === i ? o.id : x)))} className={btn(m === o.id)}>{o.name}</button>)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
