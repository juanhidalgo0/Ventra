import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { usePOSStore } from '../../stores/posStore';
import { useOwnerMobile, useStaffMobile } from '../../utils/ownerMobile';
import { sendToCheckout, type DiningOrder } from './gastroApi';

const PaymentModal = lazy(() => import('../pos/PaymentModal'));
const CheckoutSheet = lazy(() => import('../mobile/MobileSellScreen').then((m) => ({ default: m.CheckoutSheet })));

export interface TableCharge { orderId: string; sessionId: string; full: boolean; held?: string; /** En partes iguales: entre cuántos */ parts?: number }

/** La caja abierta en este equipo, o null */
async function openSession(): Promise<{ id: string } | null> {
  const uuid = localStorage.getItem('terminal_uuid');
  if (!uuid) return null;
  const { data: t } = await api.get(`/cash/terminal-name?terminalId=${uuid}`);
  const { data } = await api.get('/cash/current', { params: { terminalName: t.terminalName } });
  return data || null;
}

/**
 * Prepara el cobro de una mesa sin salir del Salón. Devuelve null si acá no hay caja abierta (o no se pudo
 * saber): en ese caso la cuenta queda en el mostrador, que pide abrir la caja y sigue con el cobro.
 */
export async function startTableCharge(order: DiningOrder, picks?: Record<string, number>, parts?: number): Promise<TableCharge | 'mostrador' | null> {
  const session = await openSession().catch(() => null);
  const before = new Set(usePOSStore.getState().heldCarts.map((h) => h.id));
  if (!sendToCheckout(order, picks)) return null;
  const st = usePOSStore.getState();
  if (!session) return 'mostrador';
  // Sin esto, el mostrador abriría el cobro por su cuenta
  usePOSStore.setState({ activeDining: st.activeDining && { ...st.activeDining, openPay: false } });
  const left = order.items.filter((i) => !i.voidedAt && i.quantity - i.paidQty > 0.001);
  const full = !picks || left.every((i) => (picks[i.id] || 0) >= i.quantity - i.paidQty - 0.001);
  return { orderId: order.id, sessionId: session.id, full, parts, held: st.heldCarts.find((h) => !before.has(h.id))?.id };
}

/** El cobro de siempre, abierto encima del Salón */
export default function TableCheckout({ charge, onEnd }: { charge: TableCharge; onEnd: (paid: boolean) => void }) {
  const navigate = useNavigate();
  const st = usePOSStore();
  const ownerMobile = useOwnerMobile();
  const staffMobile = useStaffMobile();
  const phone = ownerMobile.active || staffMobile.active;
  const sale = useRef<any>(null);
  const ended = useRef(false);
  const [open, setOpen] = useState(true);

  const end = () => {
    if (ended.current) return;
    ended.current = true;
    const pos = usePOSStore.getState();
    if (pos.activeDining?.orderId === charge.orderId) pos.clearCart();
    // El ticket que estaba armado en el mostrador vuelve a su lugar
    if (charge.held && !usePOSStore.getState().cart.length) usePOSStore.getState().resumeCart(charge.held);
    onEnd(!!sale.current);
    // Se guardó sin conexión: la manda el mostrador
    if (sale.current?.isOffline) navigate('/pos');
  };
  // Ya cobrada y se salió por otro lado (se cerró la sesión): que la cuenta no quede armada para cobrarla de nuevo
  useEffect(() => () => { if (sale.current && !ended.current) { const pos = usePOSStore.getState(); if (pos.activeDining?.orderId === charge.orderId) pos.clearCart(); } }, [charge.orderId]);

  return createPortal(
    <Suspense fallback={null}>
      {phone ? (
        <CheckoutSheet splitParts={charge.parts} doneLabel="Volver al salón" open={open} onClose={() => { setOpen(false); end(); }} sessionId={charge.sessionId} total={st.getFinalTotal()} clients={st.clients} buildItems={st.getCheckoutPayload}
          appliedPromos={() => st.getCartItemsWithDiscounts().appliedPromosInfo} products={st.products}
          onDone={() => { sale.current = {}; usePOSStore.getState().clearCart(); }} />
      ) : (
        <div className="fixed inset-0 z-[8500]">
          <PaymentModal splitParts={charge.parts} total={st.getFinalTotal()} sessionId={charge.sessionId} onClose={end} onSaleRegistered={(s) => { sale.current = s; }} onSuccess={() => { sale.current = sale.current || {}; end(); }} />
        </div>
      )}
    </Suspense>,
    document.body,
  );
}
