/**
 * Otras direcciones de un mismo cliente (cada escuela del Ministerio, cada sucursal): se guardan
 * en clients.addresses como JSON. La venta elige una y la factura la imprime.
 */
export interface ClientAddress {
  id: string;
  name: string;
  address: string;
  locality: string;
}

export function parseClientAddresses(raw: unknown): ClientAddress[] {
  let list: any = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((a) => a && typeof a === 'object' && a.id && (a.name || a.address))
    .map((a) => ({ id: String(a.id), name: String(a.name || ''), address: String(a.address || ''), locality: String(a.locality || '') }));
}

/** "Escuela N° 12 — Belgrano 450, San Jorge" */
export function describeClientAddress(a: Partial<ClientAddress> | null | undefined): string {
  if (!a) return '';
  const lugar = [a.address, a.locality].filter(Boolean).join(', ');
  return [a.name, lugar].filter(Boolean).join(' — ');
}

export const newAddressId = () => `dir_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
