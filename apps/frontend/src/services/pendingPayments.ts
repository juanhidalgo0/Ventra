import api from './api';

/**
 * Cobros por aceptar (Configuración → "Aceptar los cobros de los empleados"): lo que cobra un
 * empleado entra a su caja enseguida, pero la deuda del cliente baja cuando el dueño lo acepta.
 */
export type PendingPayment = {
  id: string; amount: number; createdAt: string; description?: string | null;
  client: { id: string; name: string; balance: number };
  user: { id: string; name: string } | null;
  saleId: string | null; saleNumber: number | null;
  methods: { method: string; amount: number }[];
  cashRegister: { name: string; open: boolean } | null;
};

export const fetchPendingPayments = () => api.get<PendingPayment[]>('/clients/payments/pending').then((r) => r.data || []);
export const acceptPendingPayment = (id: string) => api.post(`/clients/payments/${id}/accept`);
export const rejectPendingPayment = (id: string, reason?: string) => api.post(`/clients/payments/${id}/reject`, { reason });

/**
 * Después de registrar el cobro y su venta en la caja: si quedó por aceptar, los engancha
 * (así, si el dueño lo rechaza, se anula la entrada en la caja). Devuelve si quedó por aceptar.
 */
export async function linkPendingPayment(movement: any, sale: any): Promise<boolean> {
  if (!movement?.pending) return false;
  if (movement.id && sale?.id) await api.post(`/clients/payments/${movement.id}/sale`, { saleId: sale.id }).catch(() => null);
  return true;
}

export const PENDING_TOAST = 'Cobro registrado. La deuda del cliente baja cuando el dueño lo acepte.';
