/**
 * Modo claro/oscuro del panel (todo menos la caja, que tiene su propio botón y guarda en localStorage.theme).
 * Se guarda por equipo en localStorage.panel_theme: 'light' | 'dark' | 'system' (como la computadora).
 * Los colores oscuros están en index.css ("Modo oscuro del panel"); en /pos se pone html.es-caja y esa capa no aplica.
 */
import { useEffect, useState } from 'react';

export type PanelTheme = 'light' | 'dark' | 'system';
const KEY = 'panel_theme';
const EVT = 'ventra-panel-theme';

export function getPanelTheme(): PanelTheme {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'dark' || v === 'system' ? v : 'light';
  } catch { return 'light'; }
}

const systemDark = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

export function panelIsDark(t: PanelTheme = getPanelTheme()) {
  return t === 'dark' || (t === 'system' && systemDark());
}

/** Aplica el tema según la ruta: en la caja manda su propio botón. */
export function applyTheme(pathname: string) {
  const html = document.documentElement;
  const caja = pathname === '/pos';
  html.classList.toggle('es-caja', caja);
  const dark = caja ? localStorage.getItem('theme') === 'dark' : panelIsDark();
  html.classList.toggle('dark', dark);
}

export function setPanelTheme(t: PanelTheme) {
  try { localStorage.setItem(KEY, t); } catch { /* sin almacenamiento */ }
  window.dispatchEvent(new Event(EVT));
}

// Lo que se imprime sale siempre en claro: con el tema oscuro la letra clara no se vería en el papel
if (typeof window !== 'undefined') {
  let was = false;
  window.addEventListener('beforeprint', () => {
    const c = document.documentElement.classList;
    was = c.contains('dark') && !c.contains('es-caja');
    if (was) c.remove('dark');
  });
  window.addEventListener('afterprint', () => { if (was) document.documentElement.classList.add('dark'); was = false; });
}

/** Vuelve a aplicar cuando cambia la elección o el tema de la computadora. */
export function useApplyTheme(pathname: string) {
  useEffect(() => {
    applyTheme(pathname);
    const re = () => applyTheme(pathname);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    window.addEventListener(EVT, re);
    mq?.addEventListener?.('change', re);
    return () => { window.removeEventListener(EVT, re); mq?.removeEventListener?.('change', re); };
  }, [pathname]);
}

export function usePanelTheme(): [PanelTheme, (t: PanelTheme) => void] {
  const [t, setT] = useState<PanelTheme>(getPanelTheme);
  useEffect(() => {
    const re = () => setT(getPanelTheme());
    window.addEventListener(EVT, re);
    return () => window.removeEventListener(EVT, re);
  }, []);
  return [t, setPanelTheme];
}
