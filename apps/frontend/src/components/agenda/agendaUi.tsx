import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Heart, Repeat, Sparkles, StickyNote, X } from 'lucide-react';
import type { Booking, BookingStatus } from '../../services/agenda';

/** Piezas compartidas por las pantallas de la agenda (turnos, clientes y cobros). */

/** Marcas del turno que se ven de un vistazo en la agenda (con su leyenda abajo) */
const MARKS = [
  { key: 'picked', Icon: Heart, label: 'Te eligió a vos', cls: 'text-pink-500 fill-pink-500', has: (b: Booking) => !!b.staffPicked },
  { key: 'first', Icon: Sparkles, label: 'Primera vez', cls: 'text-amber-500', has: (b: Booking) => !!b.firstTime },
  { key: 'note', Icon: StickyNote, label: 'Tiene nota', cls: 'text-sky-600', has: (b: Booking) => !!(b.customerNote || b.visitNote) },
  { key: 'fixed', Icon: Repeat, label: 'Turno fijo', cls: 'text-violet-600', has: (b: Booking) => !!b.seriesId },
] as const;
const markTitle = (key: string, b: Booking) => (key === 'picked' ? `Eligió a ${b.staffName || 'quien lo atiende'}` : key === 'note' ? `Nota: ${b.customerNote || b.visitNote}` : MARKS.find((m) => m.key === key)!.label);

/** Los íconos del turno. `plain`: del color del texto (sobre un fondo lleno). `max`: en lugares angostos, solo los más importantes */
export function TurnMarks({ b, plain, size = 'w-3.5 h-3.5', max = 4 }: { b: Booking; plain?: boolean; size?: string; max?: number }) {
  const on = MARKS.filter((m) => m.has(b)).slice(0, max);
  if (!on.length) return null;
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      {on.map(({ key, Icon, cls }) => <span key={key} title={markTitle(key, b)} aria-label={markTitle(key, b)} className="inline-flex"><Icon className={`${size} ${plain ? key === 'picked' ? 'fill-current' : '' : cls}`} strokeWidth={2.4} /></span>)}
    </span>
  );
}

/** Qué quiere decir cada ícono (debajo de la agenda) */
export function TurnMarksLegend({ paid, holds, className = '' }: { paid?: boolean; holds?: boolean; className?: string }) {
  return (
    <span className={`flex flex-wrap items-center gap-x-3.5 gap-y-1 text-chico text-slate-500 ${className}`}>
      {MARKS.map(({ key, Icon, cls, label }) => <span key={key} className="inline-flex items-center gap-1"><Icon className={`w-3.5 h-3.5 ${cls}`} strokeWidth={2.4} /> {label}</span>)}
      {paid && <span className="inline-flex items-center gap-1"><span className="w-4 h-4 p-0.5 rounded-full bg-emerald-600 text-white"><Check className="w-3 h-3" strokeWidth={3} /></span> Pagado</span>}
      {holds && <span className="inline-flex items-center gap-1"><span className="w-3.5 h-3 rounded-sm border-2 border-dashed border-amber-400" /> Reservando online</span>}
    </span>
  );
}


export const STATUS: Record<BookingStatus, { label: string; cls: string }> = {
  PENDING: { label: 'Por confirmar', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  CONFIRMED: { label: 'Confirmado', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  DONE: { label: 'Atendido', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  NO_SHOW: { label: 'No vino', cls: 'bg-red-50 text-red-700 ring-red-200' },
  CANCELLED: { label: 'Cancelado', cls: 'bg-slate-100 text-slate-500 ring-slate-200' },
  BLOCK: { label: 'Bloqueado', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
  AWAITING_PAYMENT: { label: 'Esperando pago', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
};

/** Cara de quien atiende: su foto o su inicial, con su color. `size` en clases (w-8 h-8 text-chico). */
export function StaffFace({ name, color, photoUrl, size }: { name?: string; color?: string; photoUrl?: string; size: string }) {
  const c = color || '#64748b';
  return photoUrl
    ? <img src={photoUrl} alt="" className={`${size} rounded-full object-cover shrink-0`} style={{ boxShadow: `0 0 0 2px #fff, 0 0 0 4px ${c}` }} />
    : <span aria-hidden className={`${size} rounded-full shrink-0 inline-flex items-center justify-center font-bold text-white`} style={{ background: c }}>{((name || '').trim()[0] || '?').toUpperCase()}</span>;
}

export const input = 'w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-[14.5px] outline-none focus:border-rose-500 focus:bg-white';
export const label = 'block mb-1.5 text-[12.5px] font-medium text-slate-500';

/** side: en pantallas grandes se abre como panel al costado (la agenda queda a la vista); en el celular, hoja de abajo */
export function Modal({ title, onClose, children, footer, side }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; side?: boolean }) {
  // Al cerrar con la X, el fondo o Esc, la hoja sale animada y recién después se desmonta
  const [closing, setClosing] = useState(false);
  const timer = useRef<number>();
  const close = useCallback(() => {
    if (timer.current) return;
    setClosing(true);
    timer.current = window.setTimeout(onClose, 190);
  }, [onClose]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);
  return (
    <div className={`ag-warm fixed inset-0 z-[70] flex items-end sm:items-center justify-center ${side ? 'lg:items-stretch lg:justify-end' : ''}`}>
      <div className={`absolute inset-0 bg-slate-900/40 anim-veil ${side ? 'lg:bg-slate-900/10' : ''} ${closing ? 'ag-veil-out' : ''}`} onClick={close} />
      <div role="dialog" aria-modal="true" className={`relative w-full sm:max-w-lg max-h-[92dvh] flex flex-col bg-white rounded-t-[26px] sm:rounded-3xl shadow-2xl ag-sheet ${side ? 'ag-side lg:max-w-[440px] lg:h-full lg:max-h-none lg:rounded-none lg:rounded-l-3xl' : ''} ${closing ? 'ag-sheet-out' : ''}`}>
        <div className="sm:hidden mx-auto mt-2 h-1 w-10 rounded-full bg-slate-200" aria-hidden />
        <div className="flex items-center gap-3 px-5 pt-4 pb-2">
          <h3 className="flex-1 text-[18px] font-bold text-slate-900">{title}</h3>
          <button onClick={close} className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center ag-press" aria-label="Cerrar"><X className="w-4 h-4 text-slate-600" /></button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
        {footer && <div className="px-5 pt-3 pb-[calc(14px+env(safe-area-inset-bottom))] border-t border-slate-100">{footer}</div>}
      </div>
    </div>
  );
}
