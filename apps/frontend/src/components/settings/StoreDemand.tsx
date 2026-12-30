import { useEffect, useMemo, useState } from 'react';
import { loadStoreDemand, type StoreSearch } from '../../services/storeDemand';
import type { StoreOrder } from '../../services/onlineStore';
import { demandByModel, demandBySize, searchedTerms, type DemandFilter } from '../../utils/demand';
import { ProductThumb, qty } from '../mobile/ui';

const PERIODS = [{ days: 7, label: '7 días' }, { days: 30, label: '30 días' }, { days: 90, label: '90 días' }];
const FILTERS: { id: DemandFilter; label: string }[] = [{ id: 'all', label: 'Todas' }, { id: 'stock', label: 'Con stock' }, { id: 'order', label: 'Solo por encargue' }];

function Segments<T extends string | number>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 p-1 rounded-xl bg-slate-100">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}
          className={`flex-1 min-h-[40px] px-2 rounded-lg text-[13px] leading-tight font-semibold ${value === o.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{o.label}</button>
      ))}
    </div>
  );
}

/** Qué piden los clientes en la tienda: modelos y talles según los pedidos, y lo que escriben en el buscador. */
export default function StoreDemand({ storeId, products, onlyWhatsApp }: { storeId: string; products: any[]; onlyWhatsApp?: boolean }) {
  const [days, setDays] = useState(30);
  const [filter, setFilter] = useState<DemandFilter>('all');
  const [data, setData] = useState<{ orders: StoreOrder[]; searches: StoreSearch[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [allModels, setAllModels] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null); setFailed(false);
    loadStoreDemand(storeId, days).then((d) => { if (alive) setData(d); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [storeId, days]);

  const models = useMemo(() => (data ? demandByModel(data.orders, products, filter) : []), [data, products, filter]);
  const sizes = useMemo(() => demandBySize(models).slice(0, 6), [models]);
  const terms = useMemo(() => (data ? searchedTerms(data.searches).slice(0, 15) : []), [data]);
  const shown = allModels ? models : models.slice(0, 10);

  return (
    <div className="space-y-4">
      <Segments<number> label="Período" options={PERIODS.map((p) => ({ id: p.days, label: p.label }))} value={days} onChange={setDays} />
      {failed ? <p className="py-6 text-center text-[14px] text-slate-600">No pudimos leer los pedidos. Revisá internet y volvé a entrar.</p>
        : !data ? <div className="py-10 flex justify-center"><span className="w-6 h-6 border-2 border-rose-200 border-t-rose-600 rounded-full animate-spin" /></div>
          : (
            <>
              <section>
                <p className="text-[15px] font-semibold text-slate-900">Lo más pedido</p>
                <p className="mb-2 text-[12.5px] text-slate-500">Según los pedidos de la tienda. El stock es el de ahora.</p>
                <Segments<DemandFilter> label="Mostrar" options={FILTERS} value={filter} onChange={setFilter} />
                {onlyWhatsApp && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800">Tus pedidos llegan solo por WhatsApp y no quedan guardados, así que no se pueden contar. Cambialo en Pedidos, entregas y pagos.</p>}
                {sizes.length > 0 && (
                  <p className="mt-3 text-[13px] text-slate-600">Talles más pedidos: {sizes.map((s, i) => <span key={s.size}>{i > 0 && ', '}<b className="text-slate-900">{s.size}</b> ({qty(s.units)})</span>)}</p>
                )}
                {models.length === 0 ? (
                  <p className="py-6 text-center text-[14px] text-slate-500">{filter === 'all' ? 'Todavía no hay pedidos en estos días.' : filter === 'stock' ? 'Nada de lo pedido tiene stock ahora.' : 'Todo lo pedido tiene stock ahora.'}</p>
                ) : (
                  <ol className="mt-2 divide-y divide-slate-100">
                    {shown.map((m, i) => (
                      <li key={m.key} className="flex items-center gap-3 py-2.5">
                        <span className="w-5 shrink-0 text-right text-[13px] font-semibold text-slate-400 tabular-nums">{i + 1}</span>
                        <ProductThumb src={m.imageUrl} className="w-12 h-12 rounded-xl border border-slate-100 p-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[14px] font-semibold text-slate-900 leading-snug">{m.name}</p>
                          {m.sizes.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {m.sizes.map((s) => (
                                <span key={s.size} title={s.inStock ? 'Con stock' : 'Sin stock: por encargue'} className={`px-2 py-0.5 rounded-lg border text-[12.5px] text-slate-700 ${s.inStock ? 'border-slate-200 bg-slate-50' : 'border-dashed border-slate-400 bg-white'}`}>
                                  <b className="text-slate-900">{s.size}</b> × {qty(s.units)}{!s.inStock && ' · encargue'}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 text-right text-[17px] font-bold text-slate-900 tabular-nums">{qty(m.units)}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {models.length > 10 && <button type="button" onClick={() => setAllModels(!allModels)} className="h-11 text-[14px] font-semibold text-rose-700">{allModels ? 'Ver menos' : `Ver los ${models.length}`}</button>}
              </section>
              <section className="pt-4 border-t border-slate-100">
                <p className="text-[15px] font-semibold text-slate-900">Lo que escriben en el buscador</p>
                <p className="text-[12.5px] text-slate-500">También lo que buscan y no tenés cargado.</p>
                {terms.length === 0 ? <p className="py-6 text-center text-[14px] text-slate-500">Todavía nadie usó el buscador en estos días.</p> : (
                  <ul className="mt-1 divide-y divide-slate-100">
                    {terms.map((t) => (
                      <li key={t.term} className="flex items-center gap-3 py-2.5">
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-[14px] font-semibold text-slate-900 first-letter:uppercase">{t.term}</span>
                          {t.sizes.length > 0 && <span className="block text-[12.5px] text-slate-500">Talle {t.sizes.join(', ')}</span>}
                        </span>
                        {!t.found && <span className="shrink-0 px-2 py-0.5 rounded-lg bg-amber-50 text-[12.5px] font-semibold text-amber-800">No la tenés</span>}
                        <span className="shrink-0 text-[14px] text-slate-600 tabular-nums">{t.times} {t.times === 1 ? 'vez' : 'veces'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
    </div>
  );
}
