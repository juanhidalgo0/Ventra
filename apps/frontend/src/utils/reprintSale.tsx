import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import toast from 'react-hot-toast';
import api from '../services/api';
import TicketReceipt from '../components/pos/TicketReceipt';
import { qrImagen } from '../components/pos/InvoiceModal';
import { canPrintSilently, printSilently, printFailMessage } from './ticketPrinter';
import { ticketPrintCss } from './ticketLook';

const formatPrice = (p: number) => {
  const rounded = Math.round((Number(p) || 0) * 100) / 100;
  return new Intl.NumberFormat('es-AR', {
    style: 'currency', currency: 'ARS',
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 2, maximumFractionDigits: rounded % 1 === 0 ? 0 : 2,
  }).format(rounded);
};

let cleanupPrev: (() => void) | null = null;

/**
 * Reimprime el ticket de cualquier venta (Historial de ventas y el historial de la caja), igual que
 * "Reimprimir el último ticket": si la venta se facturó sale la factura con su CAE y QR, si no el
 * ticket con "REIMPRESIÓN". La hoja se arma aparte del resto de la pantalla y se saca al terminar.
 */
export async function reprintSaleTicket(sale: any): Promise<void> {
  if (!sale) return;
  // Una reimpresión anterior todavía esperando el cuadro del navegador
  cleanupPrev?.();
  // Hace falta la venta con sus renglones (la lista a veces viene sin ellos)
  let full = sale;
  if (!Array.isArray(sale.items) || !sale.items.length) {
    try { full = (await api.get(`/sales/${sale.id}`)).data || sale; } catch { /* va lo que hay */ }
  }
  let factura: { doc: any; qr: string | null } | null = null;
  if (full.id && !full.isOffline) {
    try {
      const { data } = await api.get(`/fiscal/sales/${full.id}/invoice`, { timeout: 3000 });
      if (data?.invoice?.status === 'AUTHORIZED') factura = { doc: data.invoice, qr: await qrImagen(data.invoice.qrUrl) };
    } catch { /* sin facturación o sin respuesta: va el ticket común */ }
  }

  // Si la caja tiene su propia hoja de reimpresión montada, esta va con otro id para no mezclarse
  const id = document.getElementById('printable-receipt') ? 'printable-receipt-history' : 'printable-receipt';
  const host = document.createElement('div');
  host.id = id;
  host.style.display = 'none';
  document.body.appendChild(host);
  const root = createRoot(host);
  const storeName = (localStorage.getItem('gd_store_name') || 'Ventra POS').toUpperCase();
  flushSync(() => root.render(
    <>
      <style>{ticketPrintCss(`#${id}`)}</style>
      <TicketReceipt createdSale={full} storeName={storeName} invoice={factura?.doc} invoiceQr={factura?.qr} reprint formatPrice={formatPrice} />
    </>,
  ));
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    if (cleanupPrev === cleanup) cleanupPrev = null;
    window.removeEventListener('afterprint', cleanup);
    setTimeout(() => { root.unmount(); host.remove(); }, 0);
  };
  cleanupPrev = cleanup;
  toast.success(`🖨️ Imprimiendo ${factura ? 'la factura' : 'el ticket'} #${full.saleNumber || ''}`);

  // El logo del ticket se carga aparte: un momento antes de imprimir
  await new Promise((r) => setTimeout(r, 350));
  if (canPrintSilently()) {
    try { await printSilently('ticket'); } catch (err) { toast.error(printFailMessage(err), { duration: 8000 }); } finally { cleanup(); }
    return;
  }
  // Navegador: en tablets window.print() vuelve antes de armar la hoja; se saca después de imprimir
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 120_000);
}
