import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Minus, Plus, Search } from 'lucide-react';
import api from '../../services/api';
import { ProductThumb, qty } from '../mobile/ui';
import { boardModels, filterBoard, type BoardFilter } from '../../utils/stockBoard';

const PAGE = 30;
const FILTERS: { id: BoardFilter; label: string }[] = [{ id: 'all', label: 'Todas' }, { id: 'have', label: 'Tengo' }, { id: 'order', label: 'No tengo' }];

/**
 * Marcar qué hay en stock, modelo por modelo: un toque en el talle suma una unidad; si ya hay, se ajusta la cantidad.
 * Se guarda solo, como movimiento de stock (se suma o resta, nunca se pisa lo que vendió otra caja mientras tanto).
 */
export default function StockBoard({ products, madeToOrder, onStock }: {
  products: any[]; madeToOrder: boolean; onStock: (id: string, stock: number) => void;
}) {
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<BoardFilter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  /** Lo que se ve mientras se guarda */
  const [want, setWant] = useState<Record<string, number>>({});
  const target = useRef<Record<string, number>>({});
  const real = useRef<Record<string, number>>({});
  const saving = useRef(new Set<string>());

  const models = useMemo(() => boardModels(products), [products]);
  // La lista no se mueve al tocar: un modelo que pasa a tener stock sigue en su lugar hasta que se cambia de filtro o se busca
  const frozen = useRef(models);
  frozen.current = models;
  const [keys, setKeys] = useState<string[]>([]);
  const amount = models.length;
  useEffect(() => { setKeys(filterBoard(frozen.current, filter, text).map((m) => m.key)); setLimit(PAGE); }, [filter, text, amount]);
  const byKey = useMemo(() => new Map(models.map((m) => [m.key, m])), [models]);
  const shown = keys.slice(0, limit).map((k) => byKey.get(k)).filter((m): m is NonNullable<typeof m> => !!m);
  const have = models.filter((m) => m.units > 0).length;

  const flush = async (id: string) => {
    if (saving.current.has(id)) return;
    saving.current.add(id);
    try {
      while (target.current[id] !== undefined && target.current[id] !== real.current[id]) {
        const goal = target.current[id], delta = goal - real.current[id];
        await api.post(`/products/${id}/movement`, { type: delta > 0 ? 'ENTRY' : 'EXIT', quantity: Math.abs(delta), reason: delta > 0 ? 'Marcado en stock' : 'Ajuste de stock' });
        real.current[id] = goal;
        onStock(id, goal);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo guardar el stock. Probá de nuevo.');
    } finally {
      saving.current.delete(id);
      delete target.current[id];
      delete real.current[id];
      setWant(({ [id]: _, ...rest }) => rest);
    }
  };

  const change = (id: string, saved: number, next: number) => {
    if (real.current[id] === undefined) real.current[id] = saved;
    target.current[id] = next;
    setWant((w) => ({ ...w, [id]: next }));
    void flush(id);
  };

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-slate-600">Tocá los talles que tenés. {madeToOrder ? 'Los demás salen en tu tienda por encargue.' : 'Los demás salen agotados en tu tienda.'}</p>
      <label className="relative block">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar un modelo" aria-label="Buscar un modelo"
          className="w-full h-12 pl-10 pr-3 rounded-xl bg-slate-50 border border-slate-200 text-[15px] outline-none focus:border-rose-500 focus:bg-white" />
      </label>
      <div role="group" aria-label="Mostrar" className="flex gap-1 p-1 rounded-xl bg-slate-100">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
            className={`flex-1 h-10 rounded-lg text-[13px] font-semibold ${filter === f.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
            {f.label} {f.id === 'all' ? models.length : f.id === 'have' ? have : models.length - have}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="py-8 text-center text-[14px] text-slate-500">{text ? 'No encontramos ese modelo.' : filter === 'have' ? 'Todavía no marcaste nada en stock.' : 'No hay modelos para mostrar.'}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {shown.map((m) => {
            const current = m.sizes.find((s) => s.id === open);
            const value = current ? want[current.id] ?? current.stock : 0;
            return (
              <li key={m.key} className="py-3">
                <div className="flex gap-3">
                  <ProductThumb src={m.imageUrl} className="w-14 h-[68px] rounded-xl shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[14.5px] leading-tight font-semibold text-slate-900">{m.name}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.sizes.map((s) => {
                        const n = want[s.id] ?? s.stock, on = n > 0;
                        return (
                          <button key={s.id} type="button" aria-pressed={on}
                            aria-label={`${s.label ? `Talle ${s.label}` : m.name}: ${on ? `${qty(n)} en stock` : 'no tengo'}`}
                            onClick={() => { if (on) setOpen(open === s.id ? null : s.id); else { change(s.id, s.stock, 1); setOpen(s.id); } }}
                            className={`min-w-[52px] min-h-[48px] px-2.5 rounded-xl border flex flex-col items-center justify-center leading-none ${on ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-dashed border-slate-300 text-slate-600'} ${open === s.id ? 'ring-2 ring-emerald-200' : ''}`}>
                            <span className="text-[15px] font-bold">{s.label || (on ? 'Tengo' : 'No tengo')}</span>
                            <span className="mt-1 text-[11.5px] font-medium">{on ? `hay ${qty(n)}` : madeToOrder ? 'encargue' : 'agotado'}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                {current && (
                  <div className="mt-2 flex items-center gap-2 rounded-xl bg-slate-50 pl-3 pr-1.5 py-1.5">
                    <span className="flex-1 min-w-0 text-[13.5px] text-slate-700">{current.label ? <>¿Cuántas hay del <b>{current.label}</b>?</> : '¿Cuántas hay?'}</span>
                    <button type="button" disabled={value <= 0} onClick={() => change(current.id, current.stock, Math.max(0, value - 1))} aria-label="Una menos" className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center disabled:opacity-40"><Minus className="w-5 h-5 text-slate-700" /></button>
                    <span className="w-8 text-center text-[17px] font-bold tabular-nums">{qty(Math.max(0, value))}</span>
                    <button type="button" onClick={() => change(current.id, current.stock, Math.max(0, value) + 1)} aria-label="Una más" className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center"><Plus className="w-5 h-5 text-slate-700" /></button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {keys.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)} className="w-full h-12 rounded-xl bg-slate-100 text-[14px] font-semibold text-slate-700">Ver más ({keys.length - limit})</button>}
    </div>
  );
}
