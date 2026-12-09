import { useState } from 'react';
import toast from 'react-hot-toast';
import { HandCoins } from 'lucide-react';
import api from '../../services/api';
import { Modal } from '../ui/Modal';
import { money } from '../mobile/ui';
import { errorText, newId, type DiningOrder } from './gastroApi';

export const TIP_METHODS = [
  { id: 'EFECTIVO', label: 'Efectivo' },
  { id: 'TARJETA', label: 'Tarjeta' },
  { id: 'MP', label: 'Mercado Pago' },
  { id: 'TRANSFERENCIA', label: 'Transferencia' },
] as const;

/**
 * Anotar la propina de una mesa: queda a nombre del mozo que la atendió. Las que no le dan en mano
 * (tarjeta, MP) se las paga el local al cerrar el turno (ver ShiftScreen).
 */
export default function TipModal({ order, waiter, onClose, onDone }: { order?: DiningOrder | null; waiter?: string; onClose: () => void; onDone?: () => void }) {
  const [id] = useState(newId);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<string>('EFECTIVO');
  const [busy, setBusy] = useState(false);
  const due = order ? order.items.filter((i) => !i.voidedAt).reduce((t, i) => t + i.quantity * i.unitPrice, 0) : 0;
  const value = Number(amount.replace(/\D/g, '')) || 0;
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/gastro/tips', { id, orderId: order?.id, waiter, amount: value, method });
      toast.success(`Propina de ${money(value)} anotada`);
      onDone?.();
      onClose();
    } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Anotar propina" icon={HandCoins} size="chico"
      description={order ? `${order.label}${order.userName ? ` · la atendió ${order.userName}` : ''}` : waiter ? `Para ${waiter}` : undefined}
      confirmLabel={value ? `Anotar ${money(value)}` : 'Anotar'} confirmDisabled={!value} confirmLoading={busy} onConfirm={save} cancelLabel="Volver">
      <div className="space-y-4">
        <div className="relative">
          <span className="absolute left-3 inset-y-0 flex items-center text-slate-400 text-[18px]">$</span>
          <input autoFocus inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 8))} aria-label="Cuánto dejaron"
            className="w-full h-14 pl-8 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[24px] font-bold tabular-nums outline-none focus:border-rose-500" />
        </div>
        {due > 0 && (
          <div className="flex gap-2">
            {[10, 15].map((pct) => {
              const v = Math.round((due * pct) / 100 / 100) * 100;
              return <button key={pct} type="button" onClick={() => setAmount(String(v))} className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-chico font-semibold text-slate-600 dark:text-slate-300">{pct} % · {money(v)}</button>;
            })}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {TIP_METHODS.map((m) => (
            <button key={m.id} type="button" aria-pressed={method === m.id} onClick={() => setMethod(m.id)}
              className={`h-12 rounded-xl border text-medio font-semibold ${method === m.id ? 'bg-slate-900 border-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}`}>{m.label}</button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
