import { useAuthStore } from '../../stores/authStore';

/**
 * Lo último que se vio en el Dashboard, por período: al volver aparece al instante mientras llegan los
 * números nuevos. Solo en memoria (nunca en el disco: son las cuentas del negocio) y se borra apenas
 * cambia el usuario o se cierra la sesión. Cambiar de comercio recarga la página, así que también se va.
 */
export interface Seen { summary: any; dashboard: any; prevSummary: any; prevHistory: any[]; at: number }

const MAX = 12;
const seen = new Map<string, Seen>();
let owner: string | null = null;

const currentOwner = () => {
  const { user, isAuthenticated } = useAuthStore.getState();
  return isAuthenticated && user ? `${localStorage.getItem('server_ip') || ''}|${user.id}` : null;
};
/** Si ya no es el mismo usuario, no queda nada del anterior */
const sameOwner = () => {
  const now = currentOwner();
  if (now !== owner) { seen.clear(); owner = now; }
  return now !== null;
};
useAuthStore.subscribe(sameOwner);

export const getSeen = (key: string): Seen | undefined => (sameOwner() ? seen.get(key) : undefined);

/** `who`: de quién eran los números al pedirlos (ver seenOwner); si cambió mientras llegaban, no se guardan */
export function saveSeen(who: string | null, key: string, value: Seen) {
  if (!sameOwner() || who !== owner) return;
  seen.delete(key);
  seen.set(key, value);
  if (seen.size > MAX) seen.delete(seen.keys().next().value as string);
}
export const seenOwner = currentOwner;
