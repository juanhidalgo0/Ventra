import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { CloudOff } from 'lucide-react';
import api from '../../services/api';
import { drainQueue, dropSale, patchSale, readQueue, saleTotal, type QueuedSale } from '../../services/offlineSales';
import { useConfirm } from '../common/ConfirmDialog';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

const money = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(n || 0);
const when = (iso?: string) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

/**
 * Ventas hechas sin conexión: se mandan solas cuando vuelve el servidor (al abrir, cada 20 s y al
 * volver internet; un solo envío a la vez). Las que el servidor rechaza quedan guardadas y se
 * avisan acá hasta que alguien las resuelva.
 */
export default function OfflineSales({ sessionId, isAdmin }: { /** Caja abierta de verdad (no la de práctica) */ sessionId?: string; isAdmin: boolean }) {
  const [stuck, setStuck] = useState<QueuedSale[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const refresh = useCallback(() => {
    const list = readQueue().filter((s) => s.rejected);
    setStuck((prev) => (JSON.stringify(prev) === JSON.stringify(list) ? prev : list));
    if (!list.length) setOpen(false);
  }, []);

  const sync = useCallback(async (force = false) => {
    if ((window as any).__ventraOfflineSync) return;
    if (!readQueue().length) return refresh();
    (window as any).__ventraOfflineSync = true;
    try {
      const { sent } = await drainQueue((sale) => api.post('/sales', sale), { force });
      if (sent > 0) toast.success(sent === 1 ? 'Se registró 1 venta hecha sin conexión' : `Se registraron ${sent} ventas hechas sin conexión`);
    } finally {
      (window as any).__ventraOfflineSync = false;
      refresh();
    }
  }, [refresh]);

  useEffect(() => {
    const run = () => { void sync(); };
    window.addEventListener('online', run);
    const interval = setInterval(run, 20000);
    run();
    return () => { window.removeEventListener('online', run); clearInterval(interval); };
  }, [sync]);

  const retry = async (sale?: QueuedSale) => {
    setBusy(true);
    try {
      // En la caja abierta ahora: el turno en el que se cobró ya no la puede recibir
      if (sale && sessionId) patchSale(sale, { sessionId, rejectedAt: 0 });
      await sync(!sale);
    } finally { setBusy(false); }
  };

  const discard = async (sale: QueuedSale) => {
    if (!(await confirm({ title: `¿Descartar la venta de ${money(saleTotal(sale))}?`, message: 'No queda registrada ni descuenta stock. Hacelo solo si ya la cargaste a mano.', confirmLabel: 'Descartar', danger: true }))) return;
    dropSale(sale);
    refresh();
  };

  if (!stuck.length) return confirmDialog;
  return (
    <>
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 shrink-0">
        <CloudOff className="w-5 h-5 text-red-600 shrink-0" />
        <p className="flex-1 min-w-[200px] text-[14px] text-red-900">
          <b>{stuck.length === 1 ? '1 venta hecha sin conexión no se pudo registrar.' : `${stuck.length} ventas hechas sin conexión no se pudieron registrar.`}</b>{' '}
          Siguen guardadas en esta caja.
        </p>
        <Button variant="secundario" onClick={() => setOpen(true)}>Revisar</Button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Ventas sin registrar" icon={CloudOff}
        description="Se cobraron sin conexión y el servidor no las aceptó. No se borran solas."
        cancelLabel="Cerrar" confirmLabel="Reintentar todas" onConfirm={() => retry()} confirmLoading={busy}>
        <ul className="space-y-3">
          {stuck.map((s) => (
            <li key={s.clientSaleId || s.queuedAt} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] text-slate-500">{when(s.queuedAt)} · {(s.items || []).length} {(s.items || []).length === 1 ? 'producto' : 'productos'}</span>
                <b className="text-[16px] tabular-nums text-slate-900">{money(saleTotal(s))}</b>
              </div>
              <p className="mt-1 text-[14px] text-red-700">{s.rejected}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {sessionId && s.sessionId !== sessionId && <Button variant="secundario" disabled={busy} onClick={() => retry(s)}>Registrar en esta caja</Button>}
                {isAdmin && <Button variant="discreto" disabled={busy} onClick={() => discard(s)}>Descartar</Button>}
              </div>
            </li>
          ))}
        </ul>
      </Modal>
      {confirmDialog}
    </>
  );
}
