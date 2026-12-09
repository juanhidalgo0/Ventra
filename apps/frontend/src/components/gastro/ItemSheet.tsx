import { useMemo, useState } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { usePOSStore } from '../../stores/posStore';
import { money, qty } from '../mobile/ui';
import { variantsOfGroup, parseVariantAttrs, variantLabel } from '../../utils/variants';
import { isPizza, sizeOf, shortName } from '../pos/gastro';
import { extrasFor, useGastroConfig } from './gastroApi';
import { COURSES } from './restaurant';
import { ALLERGY_NOTES, DietChips, allergiesOf, toggleAllergy } from './diet';

export interface Draft { id: string; productId: string; quantity: number; note: string; extras: string[]; halfId?: string; /** Tanda: 0 sale ya, 1 entrada, 2 principal, 3 postre */ course?: number }

/** Precio de un renglón todavía sin mandar (el definitivo lo pone el servidor, con la misma cuenta) */
export function draftPrice(d: Draft): number {
  const products = usePOSStore.getState().products;
  const p = products.find((x: any) => x.id === d.productId);
  if (!p) return 0;
  const b = d.halfId ? products.find((x: any) => x.id === d.halfId) : null;
  if (b) return Math.ceil(Math.round((Number(p.salePrice) + Number(b.salePrice)) / 2) / 1000) * 1000;
  const groups = extrasFor(useGastroConfig.getState().config, p);
  const extra = groups.flatMap((g) => g.options.filter((o) => d.extras.includes(`${g.id}:${o.id}`))).reduce((t, o) => t + (Number(o.price) || 0), 0);
  return Number(p.salePrice) + extra;
}
export function draftLabel(d: Draft): { name: string; extras: string[] } {
  const products = usePOSStore.getState().products;
  const p = products.find((x: any) => x.id === d.productId);
  const b = d.halfId ? products.find((x: any) => x.id === d.halfId) : null;
  if (p && b) return { name: `Pizza ½ ${shortName(p)} ½ ${shortName(b)}${sizeOf(p) ? ` (${sizeOf(p)})` : ''}`, extras: [] };
  const groups = extrasFor(useGastroConfig.getState().config, p);
  return { name: p?.name || 'Producto', extras: groups.flatMap((g) => g.options.filter((o) => d.extras.includes(`${g.id}:${o.id}`))).map((o) => o.name) };
}

const pill = (on: boolean) => `min-h-[44px] px-3.5 py-2 rounded-xl border text-medio font-semibold text-left transition-colors cursor-pointer ${on ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-400'}`;

/** Un plato del pedido: tamaño, extras, mitad y mitad, cantidad y aclaración */
export default function ItemSheet({ draft, isNew, onSave, onRemove, onClose }: { draft: Draft; isNew: boolean; onSave: (d: Draft) => void; onRemove: () => void; onClose: () => void }) {
  const products = usePOSStore((s) => s.products);
  const config = useGastroConfig((s) => s.config);
  const [d, setD] = useState(draft);
  const [showAllergies, setShowAllergies] = useState(false);
  const p = products.find((x: any) => x.id === d.productId);
  const sizes = useMemo(() => (p?.variantGroupId ? variantsOfGroup(products, p.variantGroupId) : []), [products, p?.variantGroupId]);
  const groups = d.halfId ? [] : extrasFor(config, p);
  const halves = p && isPizza(p) ? products.filter((x: any) => x.id !== p.id && isPizza(x) && sizeOf(x) === sizeOf(p) && x.variantGroupId !== (p.variantGroupId || '-')) : [];
  const missing = groups.find((g) => g.options.filter((o) => d.extras.includes(`${g.id}:${o.id}`)).length < (g.min || 0));

  const toggle = (g: (typeof groups)[number], oid: string) => {
    const key = `${g.id}:${oid}`;
    const mine = d.extras.filter((k) => k.startsWith(`${g.id}:`));
    const max = Math.max(1, g.max || 1);
    let next = d.extras;
    if (d.extras.includes(key)) next = d.extras.filter((k) => k !== key);
    else if (mine.length < max) next = [...d.extras, key];
    else if (max === 1) next = [...d.extras.filter((k) => !k.startsWith(`${g.id}:`)), key];
    setD({ ...d, extras: next });
  };
  if (!p) return null;
  const price = draftPrice(d);
  const tags = config.allergens?.[d.productId] || [];
  const allergies = allergiesOf(d.note);
  return (
    <Modal open onClose={onClose} title={p.baseName && sizes.length > 1 ? p.baseName : p.name} size="mediano"
      confirmLabel={`${isNew ? 'Agregar' : 'Guardar'} · ${money(price * d.quantity)}`} confirmDisabled={!!missing} onConfirm={() => onSave(d)}
      cancelLabel={isNew ? 'Cancelar' : 'Volver'}>
      <div className="space-y-5">
        {sizes.length > 1 && (
          <div>
            <p className="text-chico font-semibold text-slate-500 mb-2">Tamaño</p>
            <div className="grid grid-cols-2 gap-2">
              {sizes.map((v: any) => (
                <button key={v.id} type="button" className={pill(v.id === d.productId)} onClick={() => setD({ ...d, productId: v.id, halfId: undefined })}>
                  <span className="flex justify-between gap-2"><span>{variantLabel(parseVariantAttrs(v.variantAttrs)) || v.name}</span><span className="tabular-nums">{money(v.salePrice)}</span></span>
                </button>
              ))}
            </div>
          </div>
        )}
        {groups.map((g) => (
          <div key={g.id}>
            <p className="text-chico font-semibold text-slate-500 mb-2">{g.name} <span className="font-normal">{g.min > 0 ? `(elegí ${g.min === g.max ? g.min : `${g.min} a ${g.max}`})` : g.max > 1 ? `(hasta ${g.max})` : ''}</span></p>
            <div className="grid grid-cols-2 gap-2">
              {g.options.map((o) => {
                const on = d.extras.includes(`${g.id}:${o.id}`);
                return (
                  <button key={o.id} type="button" className={pill(on)} onClick={() => toggle(g, o.id)} aria-pressed={on}>
                    <span className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5">{on && <Check className="size-4" />}{o.name}</span>{o.price > 0 && <span className="tabular-nums">+{money(o.price)}</span>}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {halves.length > 0 && (
          <label className="block">
            <span className="text-chico font-semibold text-slate-500">Mitad y mitad</span>
            <select value={d.halfId || ''} onChange={(e) => setD({ ...d, halfId: e.target.value || undefined, extras: e.target.value ? [] : d.extras })}
              className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-medio">
              <option value="">Entera</option>
              {halves.map((h: any) => <option key={h.id} value={h.id}>½ {shortName(h)}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <span className="text-chico font-semibold text-slate-500">Aclaración para la cocina</span>
          <input autoFocus={!isNew && window.matchMedia('(pointer: fine)').matches} value={d.note} maxLength={120} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="Ej.: sin cebolla, bien cocida"
            className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[16px] outline-none focus:border-rose-500" />
        </label>
        {showAllergies || allergies.length > 0 ? (
          <div>
            <p className="text-chico font-semibold text-slate-500 mb-2">¿Alguna alergia? <span className="font-normal">(sale resaltada en la comanda)</span></p>
            <div className="flex flex-wrap gap-2">
              {ALLERGY_NOTES.map((a) => {
                const on = allergies.includes(a);
                return <button key={a} type="button" aria-pressed={on} onClick={() => setD({ ...d, note: toggleAllergy(d.note, a) })}
                  className={`min-h-[40px] px-3 rounded-xl border text-chico font-bold ${on ? 'bg-red-600 border-red-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>{a}</button>;
              })}
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setShowAllergies(true)} className="-mt-2 text-medio font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer">+ Avisar una alergia</button>
        )}
        {tags.length > 0 && <div ><DietChips tags={tags} /></div>}
        {config.courses && (
          <div>
            <p className="text-chico font-semibold text-slate-500 mb-2">¿Cuándo sale? <span className="font-normal">(el principal espera a que termine la entrada)</span></p>
            <div className="grid grid-cols-4 gap-2">
              {COURSES.map((c) => <button key={c.id} type="button" className={pill((d.course || 0) === c.id)} aria-pressed={(d.course || 0) === c.id} onClick={() => setD({ ...d, course: c.id })}>{c.label}</button>)}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Uno menos" disabled={d.quantity <= 1} onClick={() => setD({ ...d, quantity: d.quantity - 1 })} className="size-11 rounded-xl border border-slate-300 dark:border-slate-700 flex items-center justify-center disabled:opacity-30"><Minus className="size-5" /></button>
            <span className="w-12 text-center text-[20px] font-bold tabular-nums">{qty(d.quantity)}</span>
            <button type="button" aria-label="Uno más" onClick={() => setD({ ...d, quantity: d.quantity + 1 })} className="size-11 rounded-xl border border-slate-300 dark:border-slate-700 flex items-center justify-center"><Plus className="size-5" /></button>
          </div>
          {!isNew && <button type="button" onClick={onRemove} className="h-11 px-3 text-medio font-semibold text-red-600">Quitar</button>}
        </div>
        {missing && <p className="text-chico text-amber-700">Falta elegir: {missing.name}</p>}
      </div>
    </Modal>
  );
}
