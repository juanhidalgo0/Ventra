import { useState } from 'react';
import { X } from 'lucide-react';
import toast from 'react-hot-toast';
import { usePOSStore, priceEditable, type CartItem } from '../../stores/posStore';
import MoneyField from '../ui/MoneyField';

/**
 * Precio a mano de un producto del ticket: "$1.500, pero a esta persona se lo dejo a $1.400".
 * Vale para ese renglón de esta venta; la ficha del producto no cambia. En un bulto se escribe el precio del bulto.
 */
export default function LinePrice({ item, allowed, open, onOpen, onClose, format }: {
  item: CartItem;
  /** Quien está en la caja puede cambiar precios (sin permiso, un precio ya cambiado se ve igual) */
  allowed: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  format: (n: number) => string;
}) {
  const now = item.packSize ? item.packPrice ?? item.price * item.packSize : item.price;
  const [value, setValue] = useState<number | ''>('');
  if (!priceEditable(item)) return null;

  const start = () => { setValue(Math.round(now * 100) / 100); onOpen(); };
  const apply = () => {
    if (!(Number(value) > 0)) { toast.error('Escribí el precio nuevo'); return; }
    usePOSStore.getState().setLinePrice(item.cartKey, Number(value));
    onClose();
  };

  if (open && allowed) return (
    <div className="mt-1.5 flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
      <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400">$</span>
      <MoneyField autoFocus bare value={value}
        onFocus={(e) => e.target.select()}
        onChange={setValue}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply(); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
        }}
        aria-label={`Precio nuevo de ${item.name}`}
        className="w-[66px] h-7 px-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-[13px] font-bold tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-400" />
      <button type="button" onClick={apply} className="h-7 px-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-bold cursor-pointer">Aplicar</button>
      <button type="button" onClick={onClose} className="py-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer" aria-label="Cancelar"><X className="w-3.5 h-3.5" /></button>
    </div>
  );

  if (item.priceBefore) return (
    <div className="mt-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap" onPointerDown={(e) => e.stopPropagation()}>
      <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50" title={`Antes ${format(item.priceBefore.packPrice ?? item.priceBefore.price)}`}>Precio {format(now)}</span>
      {allowed && (
        <>
          <button type="button" onClick={start} className="hover:underline cursor-pointer">Cambiar</button>
          <button type="button" onClick={() => { usePOSStore.getState().setLinePrice(item.cartKey, null); onClose(); }} className="p-0.5 rounded text-emerald-700/70 hover:text-rose-600 cursor-pointer" title="Volver al precio de siempre" aria-label={`Volver al precio de siempre de ${item.name}`}><X className="w-3 h-3" /></button>
        </>
      )}
    </div>
  );

  if (!allowed) return null;
  return (
    <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={start}
      className="mt-1 mr-3 text-[11px] font-semibold text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline cursor-pointer leading-none opacity-70 group-hover:opacity-100">
      Precio
    </button>
  );
}
