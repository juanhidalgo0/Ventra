import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { dueOf, localNow, phoneKeyOf, type Booking } from '../../services/agenda';
import { applyVoucher, cleanCode, coverFor, showCode, subscribeVouchers, voucherLabel, type Voucher } from '../../services/agendaVouchers';
import { money } from '../mobile/ui';
import { Modal, input, label } from './agendaUi';

/** Pagar un turno con gift card o abono: los del cliente (por su teléfono) a un toque, o el código a mano. */
export default function VoucherPicker({ storeId, booking: b, onClose }: { storeId: string; booking: Booking; onClose: () => void }) {
  const [list, setList] = useState<Voucher[]>([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => subscribeVouchers(storeId, setList), [storeId]);
  const key = b.customerPhoneKey || phoneKeyOf(b.customerPhone);
  const mine = list.filter((v) => key.length >= 8 && v.phoneKey === key && !('error' in coverFor(v, b, dueOf(b), localNow().dateKey)));
  const use = async (c: string) => {
    setBusy(true);
    try {
      const n = await applyVoucher(storeId, c, b);
      toast.success(n ? `Se descontaron ${money(n)}` : 'Abono usado');
      onClose();
    } catch (e: any) {
      // Los errores de Firebase traen code; los nuestros, el motivo
      toast.error(e?.code ? 'No se pudo guardar. Revisá internet.' : e?.message || 'No se pudo usar');
      setBusy(false);
    }
  };
  return (
    <Modal title="Usar gift card o abono" onClose={onClose}>
      <div className="space-y-4">
        {mine.map((v) => (
          <button key={v.code} disabled={busy} onClick={() => use(v.code)} className="w-full rounded-xl border border-rose-600 bg-rose-50 p-3.5 text-left disabled:opacity-60">
            <span className="block text-medio font-semibold text-rose-900">{voucherLabel(v)} de {v.name}</span>
            <span className="block text-chico text-rose-800">{v.kind === 'gift' ? v.title : `Le quedan ${v.credits?.[b.serviceId || ''] || 0} de ${b.serviceName}`}</span>
          </button>
        ))}
        <form onSubmit={(e) => { e.preventDefault(); if (code.length === 8) use(code); else toast.error('El código tiene 8 letras y números'); }}>
          <label className={label} htmlFor="voucher-code">Código</label>
          <div className="flex gap-2">
            <input id="voucher-code" autoFocus value={code.length > 4 ? showCode(code) : code} onChange={(e) => setCode(cleanCode(e.target.value))} placeholder="ABCD-1234" className={`${input} font-mono tracking-wider`} />
            <button disabled={busy} className="h-11 px-5 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">Usar</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
