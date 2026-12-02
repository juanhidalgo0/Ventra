import api from './api';
import { getClientId } from '../utils/clientId';
import { usePOSStore } from '../stores/posStore';

// Los tickets en espera viven en esta caja (posStore.heldCarts). Se los avisamos al servidor para que
// no deje cerrar el turno (X) ni generar el Z con una venta a medio hacer, aunque el cierre se haga
// desde otra PC o desde el celular (ver backend cash-register/held-tickets.ts).

let lastSent = '';
let retry: ReturnType<typeof setTimeout> | null = null;

export function reportHeldTickets(sessionId: string | null | undefined, terminal: string | null | undefined) {
  const held = usePOSStore.getState().heldCarts || [];
  const body = {
    clientId: getClientId(),
    sessionId: sessionId || null,
    terminal: terminal || null,
    count: held.length,
    names: held.map((h) => h.clientName || '').filter(Boolean),
  };
  const key = JSON.stringify(body);
  if (key === lastSent) return;
  lastSent = key;
  if (retry) { clearTimeout(retry); retry = null; }
  api.post('/cash/held-tickets', body, { silent: true } as any).catch(() => {
    // Sin conexión con el servidor: se vuelve a intentar en un rato
    lastSent = '';
    retry = setTimeout(() => reportHeldTickets(sessionId, terminal), 30_000);
  });
}

/** Aviso para mostrar en esta caja antes de cerrar; null si no hay tickets en espera. */
export function localHeldBlock(what: 'X' | 'Z'): string | null {
  const held = usePOSStore.getState().heldCarts || [];
  if (!held.length) return null;
  const n = held.length;
  const names = held.map((h) => h.clientName).filter(Boolean).slice(0, 5).join(', ');
  return `${n === 1 ? 'Hay 1 ticket en espera' : `Hay ${n} tickets en espera`}${names ? ` (${names})` : ''}. Cobralo${n === 1 ? '' : 's'} o borralo${n === 1 ? '' : 's'} antes de ${what === 'Z' ? 'generar el cierre Z' : 'cerrar el turno'}.`;
}
