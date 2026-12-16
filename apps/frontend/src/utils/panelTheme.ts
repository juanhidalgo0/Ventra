/**
 * Modo claro/oscuro del panel (todo menos la caja, que tiene su propio botón y guarda en localStorage.theme).
 * Se guarda por equipo en localStorage.panel_theme: 'light' | 'dark'.
 * Siempre manual: nunca cambia solo, ni por la hora ni por el tema de la computadora (pedido del dueño).
 * Los colores oscuros están en index.css ("Modo oscuro del panel"); en /pos se pone html.es-caja: ahí solo aplica la capa base y la caja conserva sus tonos.
 */
import { useEffect, useState } from 'react';

export type PanelTheme = 'light' | 'dark';
const KEY = 'panel_theme';
const EVT = 'ventra-panel-theme';

export function getPanelTheme(): PanelTheme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch { return 'light'; }
}

export const panelIsDark = () => getPanelTheme() === 'dark';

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
    was = c.contains('dark');
    if (was) c.remove('dark');
  });
  window.addEventListener('afterprint', () => { if (was) document.documentElement.classList.add('dark'); was = false; });
}

/** App de escritorio: la ventana se abre con este fondo antes de cargar nada (sin destello blanco). */
let sentDark: boolean | null = null;
function saveWindowTheme() {
  const dark = panelIsDark();
  if (dark === sentDark) return;
  sentDark = dark;
  const w = window as any;
  const invoke = w.__TAURI__?.core?.invoke || w.__TAURI_INTERNALS__?.invoke;
  invoke?.('save_window_theme', { dark })?.catch(() => { /* versión instalada anterior */ });
}

/** Vuelve a aplicar cuando cambia la elección. */
export function useApplyTheme(pathname: string) {
  useEffect(() => {
    const re = () => { applyTheme(pathname); saveWindowTheme(); };
    re();
    window.addEventListener(EVT, re);
    return () => { window.removeEventListener(EVT, re); };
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
