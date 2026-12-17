import { usePOSStore } from '../stores/posStore';

/**
 * Después de cobrar, el ticket vuelve a Consumidor final (lo que más se vende en el mostrador;
 * pedido de Limpissimo). Con store_settings.pos_keep_client = '1' queda el último cliente, como antes.
 */
export const KEEP_CLIENT_KEY = 'pos_keep_client';

export function isKeepClientOn(): boolean {
  try { return localStorage.getItem(KEEP_CLIENT_KEY) === '1'; } catch { return false; }
}

/** Llamar al terminar una venta (ya con el ticket vacío) */
export function resetClientAfterSale() {
  if (isKeepClientOn()) return;
  const st = usePOSStore.getState();
  if (st.selectedClient) st.setSelectedClient(null);
}
