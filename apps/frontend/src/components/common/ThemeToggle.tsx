import { Sun, Moon } from 'lucide-react';
import { usePanelTheme } from '../../utils/panelTheme';

/** Sol/luna de la barra de arriba: un clic pasa de claro a oscuro y al revés, igual que en la caja (se guarda en este equipo). */
export default function ThemeToggle() {
  const [theme, setTheme] = usePanelTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Pasar a modo claro' : 'Pasar a modo oscuro';
  return (
    <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} title={label} aria-label={label}
      className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors">
      {dark ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
    </button>
  );
}
