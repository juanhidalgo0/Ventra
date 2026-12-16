import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface BarMenuItem { icon: LucideIcon; label: string; keys?: string; onClick: () => void; danger?: boolean }

/**
 * Menú desplegable de la barra de arriba de la caja: junta lo que se usa cada tanto.
 * No saca el cursor del buscador (preventDefault al apretar), así después se puede escanear directo.
 */
export default function BarMenu({ items, tour, title, className, children, heading }: {
  items: BarMenuItem[]; tour?: string; title: string; className: string; children: ReactNode; heading?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    // Cualquier tecla cierra; Escape además no sigue de largo (en la caja haría otra cosa)
    const onKey = (e: KeyboardEvent) => {
      if (ref.current?.contains(document.activeElement) && ['Tab', 'Enter', ' ', 'Shift'].includes(e.key)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); }
      setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true); };
  }, [open]);

  return (
    <div ref={ref} className="relative min-w-0 flex" onMouseDown={(e) => e.preventDefault()}>
      <button type="button" data-tour={tour} onClick={() => setOpen((o) => !o)} title={title} aria-label={title} aria-haspopup="menu" aria-expanded={open}
        className={`${className} ${open ? 'bg-slate-100 dark:bg-slate-800' : ''}`}>
        {children}
      </button>
      {open && (
        <div role="menu" className={`absolute top-[42px] ${heading ? 'left-0' : 'right-0'} z-50 w-[250px] p-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl`}>
          {heading && <div className="px-3 pt-2 pb-2.5 mb-1 border-b border-slate-100 dark:border-slate-800">{heading}</div>}
          {items.map((i) => (
            <button key={i.label} type="button" role="menuitem" onClick={() => { setOpen(false); i.onClick(); }}
              className={`w-full flex items-center gap-3 h-10 px-3 rounded-lg text-left text-[13px] font-semibold transition-colors cursor-pointer ${i.danger
                ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
              <i.icon strokeWidth={2.3} className="w-4 h-4 shrink-0" />
              <span className="flex-1">{i.label}</span>
              {i.keys && <kbd className="text-[10.5px] font-mono font-semibold text-slate-400">{i.keys}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
