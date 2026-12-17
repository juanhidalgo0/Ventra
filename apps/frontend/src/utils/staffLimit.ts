/**
 * "Empleados: solo vender y cobrar" (store_settings.staff_limited = '1', pedido de Limpissimo):
 * quien no es el dueño ni supervisor no ve proveedores, compras, tesorería ni control de stock,
 * y los productos y la tienda online los puede mirar pero no cambiar. El servidor lo hace
 * cumplir (StaffLimitGuard); acá solo se ocultan los botones. Con el candado puesto, todo.
 */
export const STAFF_LIMIT_KEY = 'staff_limited';

/** Las pantallas que no ve un empleado con el ajuste prendido */
export const STAFF_HIDDEN_PATHS = ['/suppliers', '/purchases', '/desposte', '/stock-control', '/stock-audit', '/treasury', '/promos', '/earnings-division'];

export function isStaffLimitOn(): boolean {
  try { return localStorage.getItem(STAFF_LIMIT_KEY) === '1'; } catch { return false; }
}

/** ¿El que usa este equipo está limitado a vender y cobrar? */
export function isStaffLimited(): boolean {
  if (!isStaffLimitOn()) return false;
  if (sessionStorage.getItem('admin_unlocked') === 'true') return false;
  try {
    const role = JSON.parse(localStorage.getItem('user') || 'null')?.role;
    return role !== 'ADMIN' && role !== 'SUPERVISOR';
  } catch { return false; }
}

export const STAFF_LIMIT_MSG = 'Tu usuario es para vender y cobrar: esto lo cambia el dueño';
