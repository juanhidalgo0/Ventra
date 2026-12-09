import { useEffect, useRef, useState } from 'react';
import { Sun, Moon, Monitor, Check } from 'lucide-react';
import { usePanelTheme, panelIsDark, type PanelTheme } from '../../utils/panelTheme';

const OPTS: { id: PanelTheme; label: string; icon: any }[] = [
  { id: 'light', label: 'Claro', icon: Sun },
  { id: 'dark', label: 'Oscuro', icon: Moon },
  { id: 'system', label: 'Como la computadora', icon: Monitor },
];

/** Sol/luna de la barra de arriba: elige claro, oscuro o como la computadora (se guarda en este equipo). */
export default function ThemeToggle() {
  const [theme, setTheme] = usePanelTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const Icon = panelIsDark(theme) ? Moon : Sun;
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open}
        title="Modo claro u oscuro"
        className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors">
        <Icon className="w-[18px] h-[18px]" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-[42px] z-50 w-56 rounded-xl bg-white border border-slate-200 shadow-lg p-1.5">
          <p className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-semibold text-slate-500">Colores del panel</p>
          {OPTS.map(o => (
            <button key={o.id} type="button" role="menuitemradio" aria-checked={theme === o.id}
              onClick={() => { setTheme(o.id); setOpen(false); }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors ${theme === o.id ? 'bg-rose-50 text-rose-700' : 'text-slate-700 hover:bg-slate-50'}`}>
              <o.icon className="w-4 h-4 shrink-0" />
              <span className="flex-1 text-left">{o.label}</span>
              {theme === o.id && <Check className="w-4 h-4" />}
            </button>
          ))}
          <p className="px-2.5 pt-1.5 pb-1 text-[11px] text-slate-400">La caja tiene su propio botón.</p>
        </div>
      )}
    </div>
  );
}
