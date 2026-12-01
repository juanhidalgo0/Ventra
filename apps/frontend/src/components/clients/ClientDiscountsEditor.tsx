import { useEffect, useMemo, useState } from 'react';
import { BadgePercent, Plus, Trash2 } from 'lucide-react';
import api from '../../services/api';
import { usePOSStore } from '../../stores/posStore';
import { ClientDiscount, ClientDiscountKind, parseClientDiscounts } from '../../services/clientDiscounts';

const KIND_LABEL: Record<ClientDiscountKind, string> = { CATEGORY: 'Categoría', BRAND: 'Marca', PRODUCT: 'Producto' };
const newId = () => Math.random().toString(36).slice(2, 10);

/**
 * Descuentos de este cliente: "10% en Lavandinas", "5% en Ayudín", "15% en Detergente 750".
 * Se aplican solos cada vez que se le carga una venta o un pedido (caja, Preventa, tienda con su link),
 * sobre el precio de su lista. Si un producto entra en varios, vale el más alto. Solo el administrador.
 */
export default function ClientDiscountsEditor({ value, onChange, mobile = false }: { value: unknown; onChange: (list: ClientDiscount[]) => void; mobile?: boolean }) {
  const rules = parseClientDiscounts(value);
  const products = usePOSStore((s) => s.products);
  const [kind, setKind] = useState<ClientDiscountKind>('CATEGORY');
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState<{ id: string; name: string } | null>(null);
  const [pct, setPct] = useState('');
  const [categories, setCategories] = useState<{ id: string; name: string; parent?: string | null }[]>([]);
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  // Plegado: el formulario ya es largo; el buscador aparece solo al agregar uno
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!adding) return;
    if (categories.length || brands.length) return;
    api.get('/categories', { silent: true } as any).then(({ data }) => {
      const list = Array.isArray(data) ? data : [];
      setCategories(list.filter((c: any) => c.isActive !== false).map((c: any) => ({ id: c.id, name: c.parentCategory?.name ? `${c.parentCategory.name} › ${c.name}` : c.name })));
    }).catch(() => {});
    api.get('/brands', { silent: true } as any).then(({ data }) => setBrands((Array.isArray(data) ? data : []).map((b: any) => ({ id: b.id, name: b.name })))).catch(() => {});
  }, [adding]);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const src = kind === 'CATEGORY' ? categories : kind === 'BRAND' ? brands : (products || []).map((p: any) => ({ id: p.id, name: p.name }));
    const found = q ? src.filter((o) => o.name.toLowerCase().includes(q)) : kind === 'PRODUCT' ? [] : src;
    return found.slice(0, 30);
  }, [kind, query, categories, brands, products]);

  const add = () => {
    const n = Math.round(Number(String(pct).replace(',', '.')) * 100) / 100;
    if (!pick || !(n > 0 && n < 100)) return;
    const rest = rules.filter((r) => !(r.kind === kind && r.ref === pick.id));
    onChange([...rest, { id: newId(), kind, ref: pick.id, label: pick.name, pct: n }]);
    setPick(null); setQuery(''); setPct(''); setAdding(false);
  };
  const remove = (id: string) => onChange(rules.filter((r) => r.id !== id));

  const cls = mobile
    ? 'w-full h-11 rounded-xl border border-slate-300 bg-white px-3 text-[15px] outline-none focus:border-emerald-500'
    : 'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500 text-[13px] font-semibold text-slate-700';
  const pctNum = Number(String(pct).replace(',', '.'));
  const canAdd = !!pick && pctNum > 0 && pctNum < 100;

  return (
    <div className="rounded-xl bg-slate-50 border border-slate-300 px-4 py-3 space-y-2.5">
      <div className="flex items-center gap-2.5">
        <BadgePercent className="w-4 h-4 text-slate-500 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold text-slate-800">Descuentos de este cliente</span>
          {!rules.length && !adding && <span className="block text-[12px] text-slate-500 leading-snug">Ej.: 10% en Lavandinas. Se aplica solo en cada venta o pedido.</span>}
        </span>
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} className="shrink-0 text-[12.5px] font-semibold text-emerald-700 flex items-center gap-1 cursor-pointer hover:underline">
            <Plus className="w-3.5 h-3.5" /> Agregar descuento
          </button>
        )}
      </div>

      {rules.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {rules.map((r) => (
            <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full bg-white border border-slate-200 pl-2.5 pr-1 py-1 text-[12.5px] max-w-full" title={`${r.pct}% en ${r.label} (${KIND_LABEL[r.kind].toLowerCase()})`}>
              <b className="text-emerald-700 tabular-nums">{r.pct}%</b>
              <span className="text-slate-700 truncate">{r.label}</span>
              <button type="button" onClick={() => remove(r.id)} aria-label={`Quitar el descuento en ${r.label}`} title="Quitar"
                className="w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer shrink-0">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {adding && (
      <div className="rounded-xl bg-white border border-slate-200 p-2.5 space-y-2">
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Descuento por">
          {(Object.keys(KIND_LABEL) as ClientDiscountKind[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setPick(null); setQuery(''); }}
              className={`${mobile ? 'h-10 text-[14px]' : 'h-8 text-[12px]'} rounded-lg border font-semibold cursor-pointer ${kind === k ? 'bg-emerald-50 border-emerald-400 text-emerald-800' : 'bg-white border-slate-200 text-slate-500'}`}>
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        {pick ? (
          <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2">
            <span className="flex-1 min-w-0 text-[13px] font-semibold text-emerald-900 truncate">{pick.name}</span>
            <button type="button" onClick={() => setPick(null)} className="text-[12px] font-semibold text-emerald-700 underline cursor-pointer">Cambiar</button>
          </div>
        ) : (
          <div className="space-y-1">
            <input value={query} onChange={(e) => setQuery(e.target.value)} className={cls}
              placeholder={kind === 'CATEGORY' ? 'Buscá la categoría' : kind === 'BRAND' ? 'Buscá la marca' : 'Escribí el nombre del producto'} />
            {options.length > 0 && (
              <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                {options.map((o) => (
                  <button key={o.id} type="button" onClick={() => { setPick(o); setQuery(''); }}
                    className="w-full text-left px-3 py-2 text-[13px] text-slate-700 hover:bg-slate-50 cursor-pointer truncate">{o.name}</button>
                ))}
              </div>
            )}
            {query.trim() && options.length === 0 && <p className="text-[12px] text-slate-500 px-1">No encontramos nada con "{query.trim()}".</p>}
          </div>
        )}
        <div className="flex gap-2">
          <div className="relative w-28 shrink-0">
            <input value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d.,]/g, '').slice(0, 5))} inputMode="decimal" placeholder="10"
              aria-label="Porcentaje de descuento" className={`${cls} pr-8`} />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-slate-400">%</span>
          </div>
          <button type="button" onClick={add} disabled={!canAdd}
            className={`flex-1 ${mobile ? 'h-11 text-[14px]' : 'h-9 text-[13px]'} rounded-lg bg-emerald-600 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed`}>
            <Plus className="w-4 h-4" /> Agregar
          </button>
          <button type="button" onClick={() => { setAdding(false); setPick(null); setQuery(''); setPct(''); }}
            className={`${mobile ? 'h-11 text-[14px]' : 'h-9 text-[13px]'} px-3 rounded-lg text-slate-500 font-semibold cursor-pointer`}>Cancelar</button>
        </div>
        <p className="text-[11px] text-slate-500">Sobre el precio de su lista. Si un producto entra en más de uno, vale el más alto; los combos mantienen su precio.</p>
      </div>
      )}
    </div>
  );
}
