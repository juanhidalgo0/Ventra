import { useEffect, useMemo, useState } from 'react';
import { TrendingDown } from 'lucide-react';
import { addDays, fetchBookingsRange, localNow, type AgendaConfig, type Booking } from '../../services/agenda';
import { SLOW_WEEKS, covered, rateOf, setRatesOn, slowSlots } from '../../services/agendaSlow';
import { RatesEditor } from './places/PlaceConfig';
import { Switch } from './Tips';

/** Configurar → Servicios: precio de horas flojas. Se guarda con el resto (botón Guardar). */
export default function SlowHours({ storeId, a, setA }: { storeId?: string; a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const [on, setOn] = useState(!!a.rates?.length);
  const [list, setList] = useState<Booking[] | null>(null);
  const today = localNow().dateKey;
  useEffect(() => {
    if (!on || !storeId || list) return;
    fetchBookingsRange(storeId, addDays(today, -SLOW_WEEKS * 7), addDays(today, -1)).then(setList).catch(() => setList([]));
  }, [on, storeId, today, list]);
  const slow = useMemo(() => (list ? slowSlots(a, list, today) : null), [a.staff, list, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const ideas = (slow?.slots || []).filter((s) => !covered(a.rates || [], s));
  return (
    <div>
      <Switch title="Usar precios por día y hora" hint={on ? 'El cliente ve el precio en cada horario al reservar. Los turnos ya sacados no cambian.' : 'Apagado: todos los horarios salen lo mismo.'}
        on={on} onChange={(v) => { setOn(v); setA(setRatesOn(a, v)); }} />
      {on && (
        <div className="mt-4 space-y-4">
          {ideas.length > 0 && (
            <div className="rounded-2xl bg-slate-50 p-4" data-testid="horas-flojas">
              <p className="text-medio font-bold text-slate-900 flex items-center gap-2"><TrendingDown className="w-5 h-5 text-rose-600" /> Tus horas flojas</p>
              <p className="text-cuerpo text-slate-600">Según tus turnos de las últimas {SLOW_WEEKS} semanas.</p>
              <ul className="mt-1 divide-y divide-slate-200">
                {ideas.map((s) => (
                  <li key={s.label} className="py-3 last:pb-0 flex items-center gap-3">
                    <span className="flex-1 min-w-0"><span className="block text-medio font-semibold text-slate-900 first-letter:uppercase">{s.label}</span><span className="block text-cuerpo text-slate-600">{s.busy ? `Se ocupa el ${s.busy} %` : 'No viene nadie'}, de {s.from} a {s.to}</span></span>
                    <button onClick={() => setA({ ...a, rates: [...(a.rates || []), rateOf(s)] })} aria-label={`Bajar 15 % el ${s.label}`} className="ag-press h-11 px-4 rounded-xl bg-slate-900 text-white text-cuerpo font-semibold shrink-0">Bajar 15 %</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {slow && !slow.ready && <p className="text-cuerpo text-slate-600">Con un mes de turnos cargados, Ventra te marca acá cuáles son tus horas flojas. Mientras tanto, podés poner los precios vos.</p>}
          {slow?.ready && !slow.slots.length && <p className="text-cuerpo text-slate-600">No vemos horas flojas: tus turnos están bien repartidos.</p>}
          <RatesEditor a={a} setA={setA} />
        </div>
      )}
    </div>
  );
}
