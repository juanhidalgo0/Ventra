/**
 * Cambiar el precio de un producto en el ticket (Configuración → Caja y cobro). Apagado de entrada:
 * al prenderlo puede el dueño y los empleados que él marque. Con el candado puesto, también.
 */
export const PRICE_EDIT_KEY = 'pos_price_edit';
export const PRICE_EDIT_USERS_KEY = 'pos_price_edit_users';

export function isPriceEditOn(): boolean {
  try { return localStorage.getItem(PRICE_EDIT_KEY) === '1'; } catch { return false; }
}

/** Empleados (ids) que pueden cambiar precios en la caja */
export function priceEditUsers(): string[] {
  try { const v = JSON.parse(localStorage.getItem(PRICE_EDIT_USERS_KEY) || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

/** ¿Quien está usando la caja puede cambiar el precio en el ticket? */
export function canEditPrice(user?: { id: string; role: string } | null): boolean {
  if (!isPriceEditOn() || !user) return false;
  if (user.role === 'ADMIN') return true;
  try { if (sessionStorage.getItem('admin_unlocked') === 'true') return true; } catch { /* sin almacenamiento */ }
  return priceEditUsers().includes(String(user.id));
}
