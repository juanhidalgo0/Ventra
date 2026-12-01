/**
 * Otras direcciones de un mismo cliente: el Ministerio de Educación es un solo cliente (una CUIT,
 * una cuenta) pero compra para muchas escuelas, y cada factura tiene que salir con la dirección de
 * la escuela. Se guardan en clients.addresses como JSON; la venta copia la que se eligió
 * (sales.client_address) y la factura imprime esa (fiscal_documents.receptor_address).
 */
export interface ClientAddress {
  id: string;
  /** Cómo se la reconoce: "Escuela N° 12", "Sucursal centro" */
  name: string;
  address: string;
  locality: string;
}

export const MAX_ADDRESSES = 100;

const text = (v: any, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const newId = () => `dir_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Lee lo guardado (JSON) sin tirar error: un dato roto es una lista vacía. */
export function parseAddresses(raw: unknown): ClientAddress[] {
  let list: any = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((a) => a && typeof a === 'object')
    .map((a) => ({ id: text(a.id, 40), name: text(a.name, 80), address: text(a.address, 160), locality: text(a.locality, 80) }))
    .filter((a) => a.id && (a.name || a.address));
}

/** Lo que llega de la pantalla, limpio y con id para cada una. null = sin direcciones extra. */
export function normalizeAddresses(input: unknown): string | null {
  let list: any = input;
  if (typeof input === 'string') {
    try { list = JSON.parse(input); } catch { return null; }
  }
  if (!Array.isArray(list)) return null;
  const seen = new Set<string>();
  const out: ClientAddress[] = [];
  for (const a of list) {
    if (!a || typeof a !== 'object') continue;
    const item = { id: text(a.id, 40) || newId(), name: text(a.name, 80), address: text(a.address, 160), locality: text(a.locality, 80) };
    if (!item.name && !item.address) continue;
    if (seen.has(item.id)) item.id = newId();
    seen.add(item.id);
    out.push(item);
    if (out.length >= MAX_ADDRESSES) break;
  }
  return out.length ? JSON.stringify(out) : null;
}

/** "Escuela N° 12 — Belgrano 450, San Jorge": como va impresa en la factura. */
export function describeAddress(a: Partial<ClientAddress> | null | undefined): string | null {
  if (!a) return null;
  const lugar = [a.address, a.locality].filter(Boolean).join(', ');
  const s = [a.name, lugar].filter(Boolean).join(' — ');
  return s || null;
}

/** La dirección que la venta copió al cobrarse, si fue a una de las del cliente. */
export function saleAddress(raw: unknown): ClientAddress | null {
  if (!raw) return null;
  try {
    const a = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return a && typeof a === 'object' && (a.name || a.address) ? { id: text(a.id, 40), name: text(a.name, 80), address: text(a.address, 160), locality: text(a.locality, 80) } : null;
  } catch {
    return null;
  }
}
