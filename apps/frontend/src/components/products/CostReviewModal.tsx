import { useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { setStoreSetting } from '../../services/storeSettings';

/**
 * "Cambios de costo": al confirmar una compra, los productos que ya existían y cambiaron de
 * costo, todos juntos, para elegir en cuáles cambia el precio de venta sin revisar renglón por
 * renglón. Si subió viene tildado (el precio sube y mantiene la ganancia); si bajó, destildado
 * (una oferta: el precio queda igual, la ganancia sale con el costo real).
 * Se apaga en Configuración → Caja y cobro → Compras, o desde el mismo cartel.
 */
export const COST_REVIEW_KEY = 'purchase_cost_review';
export const isCostReviewOn = () => localStorage.getItem(COST_REVIEW_KEY) !== '0';
export const setCostReview = (on: boolean) => setStoreSetting(COST_REVIEW_KEY, on ? '1' : '0');

export type CostChange = {
  id: string;
  name: string;
  oldCost: number;
  newCost: number;
  /** Precio de venta que tenía el producto */
  oldPrice: number;
  /** Precio que queda si se tilda */
  newPrice: number;
  /** Tildado de entrada */
  checked: boolean;
};

const money = (n: number) => `$ ${(Math.round(n * 100) / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
const pctText = (n: number) => `${n > 0 ? '+' : ''}${String(Math.round(n * 10) / 10).replace('.', ',')}%`;
const gain = (price: number, cost: number) => (cost > 0 ? ((price - cost) / cost) * 100 : 0);

export default function CostReviewModal({ rows, onCancel, onConfirm, saving }: {
  rows: CostChange[];
  onCancel: () => void;
  /** ids de los productos a los que se les cambia el precio */
  onConfirm: (changeIds: Set<string>) => void;
  saving?: boolean;
}) {
  const [on, setOn] = useState<Set<string>>(() => new Set(rows.filter((r) => r.checked).map((r) => r.id)));
  const [dontAsk, setDontAsk] = useState(false);
  const allOn = rows.every((r) => on.has(r.id));
  const toggle = (id: string) => setOn((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const up = rows.filter((r) => r.newCost > r.oldCost).length;
  const down = rows.length - up;

  return (
    <Modal
      open
      onClose={onCancel}
      title="Cambios de costo"
      description={`${up ? `${up} subi${up === 1 ? 'ó' : 'eron'}` : ''}${up && down ? ' y ' : ''}${down ? `${down} baj${down === 1 ? 'ó' : 'aron'}` : ''}. Tildá a cuáles les cambiás el precio de venta; el costo se actualiza igual en todos.`}
      icon={TrendingUp}
      size="enorme"
      closeOnBackdrop={false}
      cancelLabel="Volver a la boleta"
      confirmLabel="Confirmar compra"
      confirmLoading={saving}
      onConfirm={() => { if (dontAsk) setCostReview(false); onConfirm(on); }}
    >
      <div className="overflow-x-auto -mx-1">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[11.5px] font-bold uppercase tracking-wide text-slate-500">
              <th className="px-2 py-2 w-10">
                <input type="checkbox" checked={allOn} aria-label="Tildar todos" className="w-4 h-4 accent-emerald-600 cursor-pointer"
                  onChange={() => setOn(allOn ? new Set() : new Set(rows.map((r) => r.id)))} />
              </th>
              <th className="px-2 py-2">Producto</th>
              <th className="px-2 py-2 text-right">Costo antes</th>
              <th className="px-2 py-2 text-right">Diferencia</th>
              <th className="px-2 py-2 text-right">Costo nuevo</th>
              <th className="px-2 py-2 text-right">Precio de venta</th>
              <th className="px-2 py-2 text-right">Ganancia</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const diff = (r.newCost / r.oldCost - 1) * 100;
              const checked = on.has(r.id);
              const price = checked ? r.newPrice : r.oldPrice;
              const g = gain(price, r.newCost);
              return (
                <tr key={r.id} onClick={() => toggle(r.id)} className={`border-b border-slate-100 cursor-pointer ${checked ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}`}>
                  <td className="px-2 py-2.5">
                    <input type="checkbox" checked={checked} readOnly aria-label={`Cambiar el precio de ${r.name}`} className="w-4 h-4 accent-emerald-600 pointer-events-none" />
                  </td>
                  <td className="px-2 py-2.5 font-semibold text-slate-800">{r.name}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-slate-500">{money(r.oldCost)}</td>
                  <td className="px-2 py-2.5 text-right">
                    <span className={`inline-block px-1.5 py-0.5 rounded-md text-[12px] font-bold tabular-nums ${diff > 0 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{diff > 0 ? '▲' : '▼'} {pctText(diff)}</span>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums font-semibold text-slate-800">{money(r.newCost)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">
                    {checked && Math.abs(r.newPrice - r.oldPrice) >= 0.01
                      ? <><span className="text-slate-400 line-through mr-1.5">{money(r.oldPrice)}</span><b className="text-emerald-800">{money(r.newPrice)}</b></>
                      : <span className="text-slate-700">{money(r.oldPrice)} <span className="text-[11.5px] text-slate-400">(queda igual)</span></span>}
                  </td>
                  <td className={`px-2 py-2.5 text-right tabular-nums font-semibold ${g < 0 ? 'text-rose-700' : 'text-slate-600'}`}>{pctText(g)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <label className="mt-4 flex items-center gap-2 text-[12.5px] text-slate-500 cursor-pointer w-fit">
        <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} className="w-3.5 h-3.5 accent-slate-500" />
        No mostrar más este cartel (se vuelve a prender en Configuración → Caja y cobro)
      </label>
    </Modal>
  );
}
