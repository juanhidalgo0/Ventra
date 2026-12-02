import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Plus } from 'lucide-react';
import QuickSaleIcon from './QuickSaleIcon';
import { isPosDiscountsOn } from '../../utils/posDiscounts';

/**
 * Venta rápida: productos sin código ni inventario (caramelos, bolsas, propinas).
 * Solo pide precio y cantidad. Se abre con el código "1" o con F1 en el POS.
 * La descripción y el descuento son opcionales y solo aparecen tocando "Agregar descripción" o
 * "Agregar descuento": el Enter (precio → cantidad → al carrito) no pasa por ellos.
 * El descuento ($ sobre el total del renglón o %) baja el precio que entra al carrito y queda
 * escrito en el renglón ("desc. 10%"), así se ve en el ticket.
 */
export const QUICK_SALE_PRODUCT_ID = 'VENTA_RAPIDA';

export function buildQuickSaleProduct(price: number) {
  return {
    id: QUICK_SALE_PRODUCT_ID,
    name: 'VENTA RÁPIDA',
    barcode: QUICK_SALE_PRODUCT_ID,
    salePrice: price,
    categoryId: null,
    unlimitedStock: true,
    stock: 999999,
  };
}

interface Props {
  onClose: () => void;
  onConfirm: (price: number, quantity: number, description?: string) => void;
}

function parseAmount(raw: string) {
  // Acepta "1500", "1.500" (miles), "12,5" y "12.5" (decimales)
  let normalized = raw;
  if (raw.includes(',')) normalized = raw.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{3}$/.test(raw)) normalized = raw.replace(/\./g, '');
  const n = parseFloat(normalized);
  return isNaN(n) ? 0 : n;
}

export default function QuickSaleModal({ onClose, onConfirm }: Props) {
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [showDesc, setShowDesc] = useState(false);
  const [desc, setDesc] = useState('');
  const [showDiscount, setShowDiscount] = useState(false);
  // El dueño puede apagar los descuentos a mano en Configuración
  const discountsOn = isPosDiscountsOn();
  const [discMode, setDiscMode] = useState<'PCT' | 'FIXED'>('PCT');
  const [disc, setDisc] = useState('');
  const priceRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  const priceNum = parseAmount(price);
  const qtyNum = parseAmount(qty) || 0;
  const gross = priceNum * qtyNum;
  const discRaw = showDiscount ? parseAmount(disc) : 0;
  const pct = Math.min(discRaw, 100);
  // Descuento en pesos sobre el renglón entero, o % del precio (nunca más que el total)
  const discAmount = Math.min(gross, discMode === 'PCT' ? gross * pct / 100 : discRaw);
  const net = Math.round((gross - discAmount) * 100) / 100;
  const fmt = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
  const discountNote = discAmount > 0 ? (discMode === 'PCT' ? `desc. ${fmt(pct)}%` : `desc. $${fmt(discAmount)}`) : '';
  const valid = priceNum > 0 && qtyNum > 0 && net > 0;

  useEffect(() => {
    const t = setTimeout(() => priceRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const submit = () => {
    if (!valid) return;
    const unit = discAmount > 0 ? Math.round((net / qtyNum) * 100) / 100 : priceNum;
    // Sin descripción y con descuento: "Venta rápida · desc. 10%" (el renglón dice qué se descontó)
    const label = [desc.trim().slice(0, 80) || (discountNote ? 'Venta rápida' : ''), discountNote].filter(Boolean).join(' · ');
    onConfirm(unit, qtyNum, label || undefined);
  };

  // Enter en precio pasa a cantidad; Enter en cantidad agrega al carrito
  const onPriceKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (priceNum > 0) qtyRef.current?.focus();
    }
  };

  const onFieldKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      submit();
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="keep-style w-full max-w-[400px] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-[0_24px_60px_-16px_rgba(15,23,42,0.45)] p-6"
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-400 to-rose-600 text-white flex items-center justify-center shadow-sm shadow-rose-600/30">
              <QuickSaleIcon className="w-6 h-6" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">Venta Rápida</h2>
              <p className="text-[11.5px] text-slate-500">Productos sin código · <kbd className="font-mono font-bold">F1</kbd> o código <kbd className="font-mono font-bold">1</kbd></p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Cerrar">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Precio <span className="text-rose-600">*</span></span>
            <div className="relative">
              <span className="absolute inset-y-0 left-3.5 flex items-center text-slate-400 font-semibold text-[17px] pointer-events-none">$</span>
              <input
                ref={priceRef}
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ''))}
                onKeyDown={onPriceKey}
                placeholder="0"
                className="w-full h-12 pl-8 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-850 text-[17px] font-semibold text-slate-900 dark:text-white outline-none focus:border-rose-500 focus:ring-4 focus:ring-rose-500/15 transition-all placeholder:text-slate-300"
              />
            </div>
          </label>
          <label className="block">
            <span className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Cantidad</span>
            <input
              ref={qtyRef}
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/[^\d.,]/g, ''))}
              onKeyDown={onFieldKey}
              onFocus={(e) => e.target.select()}
              className="w-full h-12 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-850 text-[17px] font-semibold text-slate-900 dark:text-white outline-none focus:border-rose-500 focus:ring-4 focus:ring-rose-500/15 transition-all"
            />
          </label>
        </div>

        {showDesc ? (
          <label className="block mt-3">
            <span className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Descripción <span className="font-normal text-slate-400">(opcional)</span></span>
            <input
              autoFocus
              value={desc}
              maxLength={80}
              onChange={(e) => setDesc(e.target.value)}
              onKeyDown={onFieldKey}
              placeholder="Ej.: bolsa de regalo"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-850 text-[15px] text-slate-900 dark:text-white outline-none focus:border-rose-500 focus:ring-4 focus:ring-rose-500/15 transition-all placeholder:text-slate-300"
            />
          </label>
        ) : (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowDesc(true)}
            className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-rose-600 hover:text-rose-700 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" /> Agregar descripción
          </button>
        )}

        {showDiscount ? (
          <div className="mt-3">
            <span className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Descuento</span>
            <div className="flex items-center gap-2">
              <div className="flex rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden shrink-0">
                {(['PCT', 'FIXED'] as const).map((m) => (
                  <button key={m} type="button" tabIndex={-1} onClick={() => setDiscMode(m)}
                    className={`w-11 h-11 text-[15px] font-black cursor-pointer ${discMode === m ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-slate-850 text-slate-600 dark:text-slate-300'}`}>
                    {m === 'PCT' ? '%' : '$'}
                  </button>
                ))}
              </div>
              <input
                autoFocus
                inputMode="decimal"
                value={disc}
                onChange={(e) => setDisc(e.target.value.replace(/[^\d.,]/g, ''))}
                onKeyDown={onFieldKey}
                placeholder={discMode === 'PCT' ? 'Ej.: 10' : 'Ej.: 500'}
                aria-label={discMode === 'PCT' ? 'Porcentaje de descuento' : 'Descuento en pesos'}
                className="flex-1 min-w-0 h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-850 text-[15px] font-semibold text-slate-900 dark:text-white outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 transition-all placeholder:text-slate-300"
              />
            </div>
          </div>
        ) : discountsOn && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowDiscount(true)}
            className="mt-2 flex items-center gap-1 text-[12.5px] font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" /> Agregar descuento
          </button>
        )}

        {discAmount > 0 && priceNum > 0 ? (
          <p className="mt-3 text-[13px] text-slate-600 dark:text-slate-300">
            ${fmt(gross)} − {discMode === 'PCT' ? `${fmt(pct)}%` : `$${fmt(discAmount)}`} ={' '}
            <span className="font-bold text-emerald-700 dark:text-emerald-400">${fmt(net)}</span>
          </p>
        ) : valid && qtyNum !== 1 && (
          <p className="mt-3 text-[12.5px] text-slate-500">
            Total: <span className="font-bold text-slate-800 dark:text-slate-200">${(priceNum * qtyNum).toLocaleString('es-AR', { maximumFractionDigits: 2 })}</span>
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 mt-5">
          <button
            onClick={onClose}
            className="h-12 rounded-xl border border-slate-300 dark:border-slate-700 text-[14px] font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={submit}
            disabled={!valid}
            className="h-12 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[14px] font-bold shadow-md shadow-rose-600/25 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none dark:disabled:bg-slate-800 transition-colors"
          >
            Agregar al Carrito
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
