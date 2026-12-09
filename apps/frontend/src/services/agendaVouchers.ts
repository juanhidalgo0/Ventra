import { collection, doc, onSnapshot, runTransaction, setDoc, deleteField } from 'firebase/firestore';
import { ensureVentraSession, getVentraDb } from './ventraFirebase';
import { claimStore } from './onlineStore';
import { dueOf, localNow, type Booking } from './agendaCore';
import { backPatch, coverFor, newVoucherCode, renewPatch, takePatch, voucherLabel, type Voucher } from './voucherCore';

export * from './voucherCore';

/** Gift cards y abonos (ventra_stores/{id}/agenda_vouchers/{código}): los vende y los ve solo el dueño. */
const col = (storeId: string) => collection(getVentraDb(), 'ventra_stores', storeId, 'agenda_vouchers');
const bookingRef = (storeId: string, id: string) => doc(getVentraDb(), 'ventra_stores', storeId, 'bookings', id);

export function subscribeVouchers(storeId: string, onChange: (list: Voucher[]) => void, onError?: () => void) {
  let off = () => {}, dead = false;
  ensureVentraSession().then(() => {
    if (dead) return;
    off = onSnapshot(col(storeId), (s) => onChange(s.docs.map((d) => ({ ...(d.data() as Voucher), code: d.id })).sort((a, b) => b.createdAt - a.createdAt)), () => onError?.());
  }).catch(() => onError?.());
  return () => { dead = true; off(); };
}

export async function createVoucher(storeId: string, v: Omit<Voucher, 'code' | 'createdAt' | 'active'>): Promise<Voucher> {
  await claimStore(storeId);
  const full = { ...v, code: newVoucherCode(), active: true, createdAt: Date.now(), uses: {} } as Voucher;
  await setDoc(doc(col(storeId), full.code), JSON.parse(JSON.stringify(full)));
  return full;
}

async function change(storeId: string, code: string, fn: (v: Voucher) => Partial<Voucher>) {
  await ensureVentraSession();
  await runTransaction(getVentraDb(), async (tx) => {
    const ref = doc(col(storeId), code);
    const s = await tx.get(ref);
    if (!s.exists()) throw new Error('Ya no existe');
    tx.update(ref, fn({ ...(s.data() as Voucher), code }) as any);
  });
}
export const renewMember = (storeId: string, code: string, method: string) => change(storeId, code, (v) => renewPatch(v, method, localNow().dateKey));
/** Anular: deja de servir. Si nunca se usó, la plata de la venta deja de contar en Cobros. */
export const voidVoucher = (storeId: string, code: string) => change(storeId, code, (v) => ({ active: false, ...(Object.keys(v.uses || {}).length ? {} : { sales: [] }) }));

/** Paga un turno con una gift card o un abono. Lanza un Error con el motivo si no sirve. */
export async function applyVoucher(storeId: string, code: string, b: Booking): Promise<number> {
  await ensureVentraSession();
  return runTransaction(getVentraDb(), async (tx) => {
    const ref = doc(col(storeId), code), bRef = bookingRef(storeId, b.id);
    const vs = await tx.get(ref), bs = await tx.get(bRef);
    if (!bs.exists()) throw new Error('Ese turno ya no existe');
    const live = { ...(bs.data() as Booking), id: b.id };
    if (live.credit?.status === 'used') throw new Error('Ese turno ya tiene una gift card o un abono');
    const v = vs.exists() ? { ...(vs.data() as Voucher), code } : null;
    const c = coverFor(v, live, dueOf(live), localNow().dateKey);
    if ('error' in c) throw new Error(c.error);
    tx.update(ref, takePatch(v!, live, c.amount) as any);
    tx.update(bRef, { credit: { code, kind: v!.kind, label: voucherLabel(v!), amount: c.amount, status: 'used' } });
    return c.amount;
  });
}

/** Se lo saca al turno: el saldo o la visita vuelve */
export async function removeVoucher(storeId: string, b: Booking) {
  if (!b.credit) return;
  await ensureVentraSession();
  await runTransaction(getVentraDb(), async (tx) => {
    const ref = doc(col(storeId), b.credit!.code);
    const s = await tx.get(ref);
    const patch = s.exists() ? backPatch({ ...(s.data() as Voucher), code: ref.id }, b.id) : null;
    if (patch) tx.update(ref, patch as any);
    tx.update(bookingRef(storeId, b.id), { credit: deleteField() });
  });
}
