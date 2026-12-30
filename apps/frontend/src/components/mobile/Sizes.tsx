import { useState } from 'react';
import toast from 'react-hot-toast';
import { Minus, Plus, X } from 'lucide-react';
import api from '../../services/api';
import { PrimaryButton, qty } from './ui';
import { SIZE_AXIS, SIZE_LISTS, attrsLabel, cleanSize, compareSizes, newSizeBody } from '../../utils/sizes';

export type SizeRow = { size: string; stock: number };

function Stepper({ value, onChange, min = 0, label }: { value: number; onChange: (n: number) => void; min?: number; label: string }) {
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center active:scale-90 disabled:opacity-40" aria-label={`Restar al talle ${label}`}>
        <Minus className="w-5 h-5 text-slate-700" />
      </button>
      <input inputMode="numeric" value={String(value)} onFocus={(e) => e.target.select()} onChange={(e) => onChange(Math.max(min, Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0))}
        aria-label={`Stock del talle ${label}`} className="w-12 h-11 rounded-xl bg-white border border-slate-200 text-center text-[17px] font-bold tabular-nums outline-none focus:border-rose-500" />
      <button type="button" onClick={() => onChange(value + 1)} className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center active:scale-90" aria-label={`Sumar al talle ${label}`}>
        <Plus className="w-5 h-5 text-slate-700" />
      </button>
    </div>
  );
}

/** Botones para elegir talles de un toque: niños, adultos o calzado, y uno escrito a mano. */
function SizeButtons({ used, onToggle, disabled }: { used: string[]; onToggle: (size: string) => void; disabled?: boolean }) {
  const [list, setList] = useState(() => SIZE_LISTS.find((l) => l.sizes.some((s) => used.includes(s)))?.id || SIZE_LISTS[0].id);
  const [other, setOther] = useState('');
  const addOther = () => { const s = cleanSize(other); if (s && !used.includes(s)) onToggle(s); setOther(''); };
  return (
    <div className={disabled ? 'opacity-60 pointer-events-none' : ''}>
      <div className="flex gap-1 p-1 rounded-xl bg-slate-100">
        {SIZE_LISTS.map((l) => (
          <button key={l.id} type="button" onClick={() => setList(l.id)} aria-pressed={list === l.id}
            className={`flex-1 h-9 rounded-lg text-[13px] font-semibold ${list === l.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{l.label}</button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {SIZE_LISTS.find((l) => l.id === list)!.sizes.map((s) => {
          const on = used.includes(s);
          return (
            <button key={s} type="button" onClick={() => onToggle(s)} aria-pressed={on}
              className={`min-w-[46px] h-11 px-3 rounded-xl border text-[15px] font-bold ${on ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>{s}</button>
          );
        })}
        <input value={other} onChange={(e) => setOther(e.target.value)} onBlur={addOther} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOther(); } }}
          placeholder="Otro" aria-label="Otro talle" className="w-20 h-11 px-3 rounded-xl bg-white border border-dashed border-slate-300 text-[15px] font-semibold outline-none focus:border-rose-500" />
      </div>
    </div>
  );
}

/** Producto nuevo: qué talles tiene y cuántas unidades hay de cada uno. */
export function SizePicker({ rows, onChange }: { rows: SizeRow[]; onChange: (rows: SizeRow[]) => void }) {
  const toggle = (size: string) => onChange(rows.some((r) => r.size === size)
    ? rows.filter((r) => r.size !== size)
    : [...rows, { size, stock: 1 }].sort((a, b) => compareSizes(a.size, b.size)));
  return (
    <div className="space-y-3">
      <SizeButtons used={rows.map((r) => r.size)} onToggle={toggle} />
      {rows.length > 0 && (
        <div className="rounded-2xl bg-slate-50 px-3 py-1 divide-y divide-slate-200/70">
          {rows.map((r) => (
            <div key={r.size} className="flex items-center gap-2 py-2">
              <span className="flex-1 min-w-0 truncate text-[16px] font-bold text-slate-900">{r.size}</span>
              <Stepper label={r.size} value={r.stock} onChange={(stock) => onChange(rows.map((x) => (x.size === r.size ? { ...x, stock } : x)))} />
              <button type="button" onClick={() => toggle(r.size)} className="w-9 h-11 flex items-center justify-center" aria-label={`Quitar el talle ${r.size}`}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
          ))}
        </div>
      )}
      <p className="text-[12.5px] text-slate-500">Dejá en 0 los que todavía no tenés. En tu tienda salen agotados, o por encargue si lo activaste.</p>
    </div>
  );
}

/** Ficha de un modelo: el stock de todos sus talles juntos, y agregar uno nuevo. */
export function ModelSizes({ current, model, onStock, onCreated }: {
  current: any; model: any[]; onStock: (id: string, stock: number) => void; onCreated: (p: any) => void;
}) {
  const [edits, setEdits] = useState<Record<string, number>>({});
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const rows = model.filter((p) => !p.unlimitedStock);
  const changed = rows.filter((p) => edits[p.id] !== undefined && edits[p.id] !== p.stock);
  // Se agregan talles a los modelos que se separan por talle (con color, el talle nuevo es del color abierto)
  const currentAttrs = model.find((p) => p.id === current.id)?.attrs || {};
  const canAdd = !!currentAttrs[SIZE_AXIS];
  const sameLine = model.filter((p) => Object.keys(currentAttrs).every((k) => k === SIZE_AXIS || p.attrs[k] === currentAttrs[k]));

  const save = async () => {
    setBusy(true);
    let done = 0;
    try {
      for (const p of changed) {
        const delta = edits[p.id] - p.stock;
        await api.post(`/products/${p.id}/movement`, { type: delta > 0 ? 'ENTRY' : 'EXIT', quantity: Math.abs(delta), reason: delta > 0 ? 'Ingreso desde el celular' : 'Ajuste desde el celular' });
        onStock(p.id, p.stock + delta);
        setEdits((e) => { const { [p.id]: _, ...rest } = e; return rest; });
        done++;
      }
      toast.success('Stock guardado');
    } catch (err: any) {
      toast.error(err.response?.data?.message || (done ? 'Se guardaron algunos talles. Revisá los que faltan.' : 'No se pudo guardar el stock'));
    } finally { setBusy(false); }
  };

  const add = async (size: string) => {
    if (sameLine.some((p) => p.attrs[SIZE_AXIS] === size)) return;
    setBusy(true);
    try {
      const { data } = await api.post('/products', newSizeBody(current, size, 0));
      onCreated(data);
      setAdding(false);
      toast.success(`Talle ${size} agregado. Cargale el stock.`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo agregar el talle');
    } finally { setBusy(false); }
  };

  return (
    <section className="rounded-2xl bg-slate-50 p-4">
      <p className="text-[14px] font-semibold text-slate-800">{canAdd ? 'Stock por talle' : 'Stock de cada opción'}</p>
      <div className="mt-1 divide-y divide-slate-200/70">
        {rows.map((p) => {
          const value = edits[p.id] ?? p.stock;
          return (
            <div key={p.id} className="flex items-center gap-2 py-2">
              <span className="flex-1 min-w-0">
                <span className="block truncate text-[16px] font-bold text-slate-900">{attrsLabel(p.attrs) || p.name}</span>
                {value !== p.stock && <span className="block text-[12px] text-rose-700 font-medium">Había {qty(p.stock)}</span>}
              </span>
              <Stepper label={attrsLabel(p.attrs)} min={Math.min(0, p.stock)} value={value} onChange={(n) => setEdits({ ...edits, [p.id]: n })} />
            </div>
          );
        })}
      </div>
      {changed.length > 0 && <PrimaryButton className="mt-3" onClick={save} loading={busy}>Guardar stock</PrimaryButton>}
      {canAdd && (adding
        ? <div className="mt-3 pt-3 border-t border-slate-200/70"><SizeButtons used={sameLine.map((p) => p.attrs[SIZE_AXIS])} onToggle={add} disabled={busy} /></div>
        : <button type="button" onClick={() => setAdding(true)} className="mt-2 h-11 text-[14px] font-semibold text-rose-700">+ Agregar talle</button>)}
    </section>
  );
}
