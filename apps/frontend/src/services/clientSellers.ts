import { useEffect, useState } from 'react';
import api from './api';

/** Un usuario que puede ser el vendedor de un cliente (GET /clients/sellers) */
export interface ClientSeller {
  id: string;
  name: string;
  workRole: string | null;
}

let cache: Promise<ClientSeller[]> | null = null;

/** Los vendedores posibles (una sola consulta por pantalla abierta; reload la repite) */
export function loadClientSellers(reload = false): Promise<ClientSeller[]> {
  if (!cache || reload) {
    cache = api.get('/clients/sellers', { silent: true } as any)
      .then((r) => (Array.isArray(r.data) ? r.data : []))
      .catch(() => { cache = null; return []; });
  }
  return cache;
}

export function useClientSellers(enabled = true): ClientSeller[] {
  const [list, setList] = useState<ClientSeller[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadClientSellers(true).then((l) => { if (alive) setList(l); });
    return () => { alive = false; };
  }, [enabled]);
  return list;
}

/** El nombre del vendedor del cliente ('' si no tiene o ya no está) */
export function sellerName(sellers: ClientSeller[], id: string | null | undefined): string {
  if (!id) return '';
  return sellers.find((s) => s.id === id)?.name || '';
}
