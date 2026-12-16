import { hasFeature, useBusinessStore, usedFeatures, type BusinessFeature } from '../stores/businessStore';
import { usePlanStore, type PlanFeatures } from '../stores/planStore';

/**
 * Con qué pantalla abre Ventra en ESTA PC (Configuración → Esta PC). "auto" es lo de siempre: el
 * salón en un restaurante, "Hoy" en una distribuidora, los turnos si solo hay agenda; si no, la caja.
 */
export type StartScreen = 'auto' | 'caja' | 'salon' | 'agenda' | 'encargos' | 'resumen';

const KEY = 'ventra_start_screen';

const SCREENS: { id: StartScreen; label: string; path: string; feature?: BusinessFeature; area?: 'caja' | 'tienda' | 'agenda'; adminOnly?: boolean }[] = [
  { id: 'auto', label: 'Automática, según el rubro', path: '' },
  { id: 'caja', label: 'La caja', path: '/pos', area: 'caja' },
  { id: 'salon', label: 'El salón', path: '/salon', feature: 'tables' },
  { id: 'agenda', label: 'Los turnos', path: '/agenda', area: 'agenda' },
  { id: 'encargos', label: 'Los encargos', path: '/encargos', feature: 'workorders' },
  { id: 'resumen', label: 'El resumen (solo el dueño)', path: '/dashboard', area: 'caja', adminOnly: true },
];

const available = (s: (typeof SCREENS)[number]) => {
  const used: PlanFeatures = usedFeatures(usePlanStore.getState().features, useBusinessStore.getState().intents);
  return (!s.feature || hasFeature(s.feature)) && (!s.area || used[s.area]);
};

export const startScreenOptions = () => SCREENS.filter(available);

export function getStartScreen(): StartScreen {
  try {
    const v = localStorage.getItem(KEY);
    return SCREENS.some((s) => s.id === v) ? (v as StartScreen) : 'auto';
  } catch { return 'auto'; }
}

export function setStartScreen(v: StartScreen) {
  if (v === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, v);
}

/** La pantalla elegida en esta PC, o null para seguir con la automática (también si ya no está disponible) */
export function chosenStartPath(isAdmin: boolean): string | null {
  const s = SCREENS.find((x) => x.id === getStartScreen());
  if (!s || s.id === 'auto' || !available(s)) return null;
  return s.adminOnly && !isAdmin ? '/pos' : s.path;
}
