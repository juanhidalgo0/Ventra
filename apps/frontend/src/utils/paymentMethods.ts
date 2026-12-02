/**
 * Nombre legible de un medio de pago guardado en una venta.
 *
 * Los posnets que agrega el comercio (Configuración → Posnets) se guardan con un código armado con
 * el nombre: "Tarjeta de credito" → TARJETA_DE_CREDITO. Antes los historiales mostraban ese código, o
 * directamente "MP" para cualquier medio que no conocían. Ahora: el nombre del posnet configurado (la
 * lista es del comercio y viaja a todas sus cajas) y, si ya no está, el código escrito en palabras.
 */

const BASE: Record<string, string> = {
  CASH: 'Efectivo',
  CLOVER: 'Clover',
  MERCADOPAGO: 'Mercado Pago',
  DEBT: 'Cuenta corriente',
  MIXED: 'Mixto',
  TRANSFER: 'Transferencia',
  TRANSFERENCIA: 'Transferencia',
};

export type Posnet = { id: string; name: string };

/** Posnets del comercio (los mismos en todas sus cajas, ver storeSettings: posnet_configs) */
export function readPosnets(): Posnet[] {
  try {
    const list = JSON.parse(localStorage.getItem('posnet_configs') || 'null');
    if (Array.isArray(list)) return list.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string');
  } catch { /* lista rota: van los de siempre */ }
  return [{ id: 'CLOVER', name: 'Clover' }, { id: 'MERCADOPAGO', name: 'MercadoPago' }];
}

/** "TARJETA_DE_CREDITO" → "Tarjeta de credito" */
const humanize = (code: string) => {
  const t = code.replace(/_+/g, ' ').trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : code;
};

/**
 * Nombre para mostrar. `labels` permite que cada pantalla use sus palabras para los conocidos
 * (por ejemplo "Tarjeta" para Clover); lo que no esté ahí sale del posnet o del código.
 */
export function methodLabel(method: string | null | undefined, labels?: Record<string, string>): string {
  const m = String(method || '');
  if (!m) return '';
  if (labels && labels[m]) return labels[m];
  const posnet = readPosnets().find((p) => p.id === m);
  if (posnet && !BASE[m]) return posnet.name;
  return BASE[m] || posnet?.name || humanize(m);
}
