import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ChevronLeft, Package, Wallet, Receipt, Users, Truck, Search, Calendar, CalendarDays, Star, AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EmptyState as EmptyStatePC, type Dibujo } from '../ui/EmptyState';
import { displayMoneyText, editMoneyText } from '../../utils/moneyText';

/** Piezas compartidas de la app móvil del dueño: mismo look en todas las pestañas. */

export const money = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n || 0);

export const qty = (n: number) => String(Math.round((n || 0) * 1000) / 1000).replace('.', ',');

export const METHOD_LABELS: Record<string, string> = {
  CASH: 'Efectivo', CLOVER: 'Tarjeta', MERCADOPAGO: 'Mercado Pago', DEBT: 'Cuenta corriente',
  TRANSFER: 'Transferencia', TRANSFERENCIA: 'Transferencia', CARD: 'Tarjeta', DEBIT: 'Débito', CREDIT: 'Crédito', MIXED: 'Pago mixto',
};

/**
 * Encabezado verde de cada pestaña, como en una app nativa: se extiende debajo de la
 * barra de estado del celular, título grande en blanco, acción a la derecha y
 * contenido opcional abajo (buscador, filtros).
 */
export function ScreenHeader({ title, subtitle, action, children, back }: { title: string; subtitle?: string; action?: React.ReactNode; children?: React.ReactNode; back?: boolean }) {
  const navigate = useNavigate();
  return (
    <header className="shrink-0 bg-rose-600 text-white px-4 pt-[calc(env(safe-area-inset-top)+0.9rem)] pb-4 rounded-b-[24px] shadow-[0_6px_20px_-12px_rgba(14,110,82,0.8)] relative z-10">
      <div className="flex items-center justify-between gap-3 min-h-[40px]">
        {back && (
          <button onClick={() => navigate(-1)} className="w-10 h-10 -ml-2 -mr-1 rounded-full flex items-center justify-center shrink-0 active:bg-white/15" aria-label="Volver">
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold tracking-tight leading-tight">{title}</h1>
          {subtitle && <p className="text-[12px] text-rose-100 truncate">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children && <div className="mt-3">{children}</div>}
    </header>
  );
}

/** Botón de acción del encabezado verde (lima, el acento de Ventra). */
export function HeaderAction({ icon: Icon, label, onClick }: { icon: any; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="h-10 px-3.5 rounded-full bg-orange-200 text-orange-900 flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform">
      <Icon className="w-[18px] h-[18px]" />
      <span className="text-[13px] font-bold">{label}</span>
    </button>
  );
}

/** Estilo de los buscadores dentro del encabezado verde. */
export const headerInput = 'w-full h-11 rounded-2xl bg-white text-[15px] text-slate-900 placeholder:text-slate-400 outline-none shadow-sm focus:ring-2 focus:ring-orange-200';

/** Píldoras de filtro (van sobre el encabezado verde), con desplazamiento horizontal. */
export function Chips<T extends string>({ options, value, onChange }: { options: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  // Hasta 4: se reparten parejas en todo el ancho (que no quede ninguna cortada); con más, se deslizan
  const fit = options.length <= 4;
  return (
    <div className={fit ? 'flex gap-1.5' : 'flex gap-2 overflow-x-auto scrollbar-hide -mx-4 px-4'}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            onClick={() => onChange(o.id)}
            className={`${fit ? 'flex-auto px-2 text-[12px]' : 'shrink-0 px-3.5 text-[12.5px]'} h-8 rounded-full font-semibold whitespace-nowrap transition-colors ${
              on ? 'bg-white text-rose-700' : 'bg-white/10 text-white active:bg-white/20 ring-1 ring-inset ring-white/20'
            }`}
          >
            {o.label}
            {o.count !== undefined && <span className={`ml-1.5 ${on ? 'text-rose-400' : 'text-rose-100/80'}`}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Hoja que sube desde abajo (estilo app nativa). Se cierra tocando afuera, con la X o arrastrando hacia abajo. */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] keep-animated mobile-app">
          <motion.div
            className="absolute inset-0 bg-slate-900/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            className="absolute inset-x-0 bottom-0 max-h-[92dvh] flex flex-col bg-white rounded-t-[26px] shadow-2xl"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => { if (info.offset.y > 120 || info.velocity.y > 600) onClose(); }}
          >
            <div className="pt-2.5 pb-1 flex justify-center shrink-0">
              <span className="w-10 h-1.5 rounded-full bg-slate-200" />
            </div>
            {title && (
              <div className="flex items-center justify-between px-5 pb-2 shrink-0">
                <h2 className="text-[17px] font-semibold text-slate-900">{title}</h2>
                <button onClick={onClose} className="w-8 h-8 -mr-1 rounded-full bg-slate-100 flex items-center justify-center" aria-label="Cerrar">
                  <X className="w-4 h-4 text-slate-500" />
                </button>
              </div>
            )}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-4" onPointerDownCapture={(e) => e.stopPropagation()}>
              {children}
            </div>
            {footer && <div className="shrink-0 px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.9rem)] border-t border-slate-100">{footer}</div>}
            {!footer && <div className="shrink-0 pb-[env(safe-area-inset-bottom)]" />}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/**
 * Foto de un producto, entera (sin recortar el envase) sobre blanco. Si no tiene o no carga,
 * muestra un ícono neutro en vez de una letra suelta.
 */
export function ProductThumb({ src, className = '', iconClass = 'w-5 h-5' }: { src?: string | null; className?: string; iconClass?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <span className={`bg-white overflow-hidden flex items-center justify-center ${className}`}>
      {src && !failed
        ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="w-full h-full object-contain" />
        : <Package className={`${iconClass} text-slate-300`} strokeWidth={1.6} />}
    </span>
  );
}

export function PrimaryButton({ children, onClick, disabled, loading, tone = 'brand', className = '' }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; loading?: boolean; tone?: 'brand' | 'danger'; className?: string;
}) {
  const colors = tone === 'danger' ? 'bg-red-600 active:bg-red-700' : 'bg-rose-600 active:bg-rose-700';
  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      className={`w-full h-12 rounded-2xl text-white text-[15px] font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-40 ${colors} ${className}`}
    >
      {loading ? <span className="w-5 h-5 border-2 border-white/40 border-t-white rounded-full animate-spin" /> : children}
    </button>
  );
}

/** Campo de monto grande con teclado numérico del celular. Pone los puntos de miles mientras se escribe. */
export function MoneyInput({ value, onChange, autoFocus, placeholder = '0' }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; placeholder?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const shown = displayMoneyText(value);
  useLayoutEffect(() => {
    if (caret.current !== null && ref.current && document.activeElement === ref.current) ref.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [shown]);
  return (
    <div className="flex items-center gap-1 h-16 px-4 rounded-2xl bg-slate-50 border border-slate-200 focus-within:border-rose-500 focus-within:bg-white transition-colors">
      <span className="text-[26px] font-semibold text-slate-400">$</span>
      <input
        ref={ref}
        inputMode="decimal"
        autoFocus={autoFocus}
        value={shown}
        placeholder={placeholder}
        onChange={(e) => {
          const r = editMoneyText(e.target.value, e.target.selectionStart ?? e.target.value.length, shown);
          caret.current = r.caret;
          onChange(r.text);
        }}
        className="flex-1 min-w-0 bg-transparent outline-none text-[28px] font-bold tracking-tight text-slate-900 tabular-nums placeholder:text-slate-300"
      />
    </div>
  );
}

/**
 * "1.500" → 1500, "1.500,50" → 1500.5, "10,5" → 10.5 y también "10.50" → 10.5 (teclados que solo tienen punto).
 * Un solo punto que no arma miles ("1802.6701", el costo que viene de una boleta) es la coma decimal.
 */
export const parseAmount = (v: string) => {
  const s = v.trim();
  const normalized = s.includes(',')
    ? s.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '')
    : /^\d*\.\d+$/.test(s) ? s : s.replace(/\./g, '');
  const n = parseFloat(normalized);
  return isNaN(n) ? 0 : n;
};

// El mismo dibujo que en la PC, elegido por el ícono que ya pasa cada pantalla.
// Si llega un ícono sin dibujo propio (o un aviso), queda el dibujo de lista.
const DIBUJO_POR_ICONO = new Map<any, Dibujo>([
  [Package, 'productos'], [AlertTriangle, 'productos'],
  [Wallet, 'plata'], [Receipt, 'plata'],
  [Users, 'clientes'], [Truck, 'proveedores'],
  [Search, 'busqueda'], [Star, 'busqueda'],
  [Calendar, 'calendario'], [CalendarDays, 'calendario'],
]);

export function EmptyState({ icon, title, text, action }: { icon: any; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <EmptyStatePC
      dibujo={DIBUJO_POR_ICONO.get(icon) ?? 'lista'}
      title={title}
      description={text}
      action={action}
      className="!px-8 !py-14"
    />
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="p-4 space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-16 rounded-2xl bg-white border border-slate-100 animate-pulse" />
      ))}
    </div>
  );
}

/**
 * Deslizar hacia abajo para actualizar (como en las apps nativas). Funciona cuando la lista
 * está arriba de todo; muestra una ruedita que gira y llama a onRefresh.
 */
export function PullToRefresh({ onRefresh, children }: { onRefresh: () => Promise<unknown> | void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef<number | null>(null);
  const LIMIT = 70;

  const scroller = () => {
    let el: HTMLElement | null = ref.current;
    while (el && el !== document.body) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return el;
      el = el.parentElement;
    }
    return null;
  };

  return (
    <div
      ref={ref}
      data-pull-refresh
      onTouchStart={(e) => { start.current = (scroller()?.scrollTop ?? 0) <= 0 && !busy ? e.touches[0].clientY : null; }}
      onTouchMove={(e) => {
        if (start.current === null) return;
        const d = e.touches[0].clientY - start.current;
        setPull(d > 0 ? Math.min(LIMIT + 20, d * 0.5) : 0);
      }}
      onTouchEnd={async () => {
        const go = pull >= LIMIT;
        start.current = null;
        if (!go) { setPull(0); return; }
        setBusy(true); setPull(48);
        try { navigator.vibrate?.(10); } catch { /* */ }
        try { await onRefresh(); } finally { setBusy(false); setPull(0); }
      }}
    >
      <div className="flex justify-center overflow-hidden transition-[height] duration-200" style={{ height: pull }}>
        <span className="mt-3 w-8 h-8 rounded-full bg-white shadow flex items-center justify-center">
          <span
            className={`w-4 h-4 border-2 border-rose-600 border-t-transparent rounded-full ${busy ? 'animate-spin' : ''}`}
            style={busy ? undefined : { transform: `rotate(${pull * 5}deg)`, opacity: Math.min(1, pull / LIMIT) }}
          />
        </span>
      </div>
      {children}
    </div>
  );
}
