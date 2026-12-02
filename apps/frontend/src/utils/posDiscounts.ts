/**
 * Descuentos a mano en la caja: el link "Descuento" de cada producto del ticket y el
 * "Agregar descuento" de la Venta rápida. Lo prende o apaga el dueño en Configuración
 * (store_settings.pos_line_discounts, '1' / '0'); de entrada está prendido.
 */
export const POS_DISCOUNTS_KEY = 'pos_line_discounts';

export function isPosDiscountsOn(): boolean {
  try { return localStorage.getItem(POS_DISCOUNTS_KEY) !== '0'; } catch { return true; }
}
