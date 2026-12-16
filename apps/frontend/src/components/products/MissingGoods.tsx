/**
 * Mercadería que el proveedor cobró y no llegó (2026-12-16).
 * - MissingField: en la revisión de la boleta, cuántas faltaron de un renglón. La cantidad del renglón sigue
 *   siendo la facturada (así el total cierra con el papel); al confirmar entra al stock solo lo que llegó.
 * - OwedGoods: en Compras (PC y celular), el aviso "Te deben mercadería" y la ventana para reclamarla por
 *   WhatsApp y cerrarla cuando la traen, la descuentan o no se reclama.
 */
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { MessageCircle, PackageX, Phone } from 'lucide-react';
import api from '../../services/api';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { waPhone } from '../../services/agendaCore';
import { openExternal } from '../../utils/externalLinks';
import { useManagerAccess } from '../../utils/managerAccess';

const num = (n: number) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('es-AR');
const pesos = (n: number) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;

/** Lo que faltó de un renglón, nunca más que lo facturado */
export const missingOf = (i: { quantity: any; missing?: any }) => Math.max(0, Math.min(Number(i.quantity) || 0, Number(i.missing) || 0));
/** Lo que se manda al confirmar: entra lo que llegó, se reclama el resto (el regalo va en proporción) */
export function splitMissing(quantity: number, missing: any, freeUnits: any) {
  const miss = missingOf({ quantity, missing });
  const got = Math.round((quantity - miss) * 1000) / 1000;
  const free = Number(freeUnits) || 0;
  return {
    quantity: got,
    missing: miss > 0 ? miss : undefined,
    freeUnits: free > 0 && quantity > free && got > 0 ? (free * got) / quantity : undefined,
  };
}

export function MissingField({ quantity, missing, pack, big, onChange }: {
  quantity: number; missing?: number; pack?: boolean; big?: boolean; onChange: (n: number | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const billed = Number(quantity) || 0;
  const miss = missingOf({ quantity: billed, missing });
  if (!open && !miss) {
    if (!(billed > 0)) return null;
    return (
      <button type="button" onClick={() => setOpen(true)}
        className={big
          ? 'w-full h-11 rounded-xl border border-slate-300 text-slate-700 font-semibold text-[14px] flex items-center justify-center gap-2'
          : 'mt-1 h-6 px-2 rounded-full border border-slate-300 bg-white text-nota font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer inline-flex items-center gap-1'}>
        <PackageX className={big ? 'w-4 h-4' : 'w-3.5 h-3.5'} /> Faltó mercadería
      </button>
    );
  }
  return (
    <div className={`rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-900 ${big ? 'text-[14px]' : 'mt-1 text-chico'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-2 font-semibold">Faltaron
          <input type="number" min={0} max={billed} step="any" inputMode="decimal" autoFocus={open && !miss} value={missing || ''}
            onChange={(e) => { const v = parseFloat(e.target.value); onChange(v > 0 ? Math.min(billed, v) : undefined); }}
            className={`${big ? 'h-10 w-20 text-[16px]' : 'h-8 w-16'} rounded-lg border border-red-300 bg-white px-2 text-center font-bold text-slate-900 outline-none focus:border-red-500 tabular-nums`} />
        </label>
        <span>de {num(billed)}{pack ? ' bultos' : ''}</span>
        <button type="button" onClick={() => onChange(billed)} className="font-semibold underline cursor-pointer">No llegó nada</button>
        <button type="button" onClick={() => { onChange(undefined); setOpen(false); }} className="ml-auto font-semibold text-slate-600 hover:underline cursor-pointer">Quitar</button>
      </div>
      <p className="mt-1">{miss > 0 ? `Entran ${num(billed - miss)} al stock y queda anotado para reclamar.` : 'Para lo que te cobraron y no llegó. Si ya te lo descontaron en la boleta, corregí la cantidad.'}</p>
    </div>
  );
}

type Claim = {
  id: string; supplierId: string; supplierName: string; supplierPhone?: string | null; productId?: string | null; productName: string;
  invoiceNumber?: string | null; quantity: number; unitCost: number; amount: number; createdAt: number; sentAt?: number | null;
};
type How = 'RECEIVED' | 'CREDITED' | 'SETTLED' | 'CANCELLED';
const day = (ms: number) => new Date(Number(ms)).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' });

export function claimMessage(rows: Claim[], storeName: string) {
  const many = new Set(rows.map((r) => r.invoiceNumber || '')).size > 1;
  const one = !many && rows[0]?.invoiceNumber ? ` ${rows[0].invoiceNumber}` : '';
  return [
    `Hola${rows[0]?.supplierName ? ` ${rows[0].supplierName}` : ''}${storeName ? `, te escribo de ${storeName}` : ''}. ${many ? 'En las últimas boletas' : `En la boleta${one} (${day(rows[0].createdAt)})`} nos cobraron mercadería que no llegó:`,
    '',
    ...rows.map((r) => `- ${num(r.quantity)} × ${r.productName}${many && r.invoiceNumber ? ` (boleta ${r.invoiceNumber})` : ''}${r.amount > 0 ? `: ${pesos(r.amount)}` : ''}`),
    '',
    `Total: ${pesos(rows.reduce((s, r) => s + r.amount, 0))}`,
    '¿Nos lo traen en la próxima entrega o nos hacen la nota de crédito? ¡Gracias!',
  ].join('\n');
}

const DONE: Record<How, (c: Claim, q: number) => string> = {
  RECEIVED: (c, q) => `Entraron ${num(q)} de ${c.productName} al stock`,
  CREDITED: (c, q) => `Le debés ${pesos(q * c.unitCost)} menos a ${c.supplierName}`,
  SETTLED: () => 'Reclamo cerrado',
  CANCELLED: () => 'Reclamo descartado',
};

/** Aviso en Compras + ventana de reclamos. Sin reclamos abiertos no muestra nada. */
export function OwedGoods({ refreshKey, onChanged, className = '' }: { refreshKey?: unknown; onChanged?: () => void; className?: string }) {
  const [rows, setRows] = useState<Claim[]>([]);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);
  const [qtyText, setQtyText] = useState('');
  const [busy, setBusy] = useState(false);
  const canManage = useManagerAccess();

  const load = useCallback(() => api.get('/purchases/claims', { silent: true } as any)
    .then((r) => setRows(Array.isArray(r.data) ? r.data : [])).catch(() => { /* la lista de compras ya avisa si no hay conexión */ }), []);
  useEffect(() => { load(); }, [load, refreshKey]);

  if (!rows.length && !open) return null;
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const groups = [...rows.reduce((m, r) => m.set(r.supplierId, [...(m.get(r.supplierId) || []), r]), new Map<string, Claim[]>()).values()];

  const send = (g: Claim[]) => {
    const phone = g[0].supplierPhone ? waPhone(g[0].supplierPhone) : '';
    openExternal(`https://wa.me/${phone}?text=${encodeURIComponent(claimMessage(g, (localStorage.getItem('gd_store_name') || '').trim()))}`);
    api.post('/purchases/claims/sent', { ids: g.map((r) => r.id) }).then(load).catch(() => { /* solo es la marca de "reclamado" */ });
  };
  const finish = async (c: Claim, how: How) => {
    const q = Number(qtyText.replace(',', '.'));
    if (!(q > 0) || q > c.quantity) return toast.error(`La cantidad tiene que ser hasta ${num(c.quantity)}`);
    setBusy(true);
    try {
      const body = { quantity: q < c.quantity ? q : undefined };
      if (how === 'RECEIVED') await api.post(`/purchases/claims/${c.id}/received`, body);
      else await api.post(`/purchases/claims/${c.id}/close`, { ...body, how });
      toast.success(DONE[how](c, q));
      setClosing(null);
      await load();
      onChanged?.();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo cerrar el reclamo');
    } finally {
      setBusy(false);
    }
  };

  const option = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left hover:bg-slate-50 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed';
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={`w-full flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-left hover:bg-red-100/70 cursor-pointer ${className}`}>
        <PackageX className="w-5 h-5 text-red-700 shrink-0" />
        <span className="flex-1 min-w-0 text-cuerpo text-red-900">
          <b>Te deben mercadería por {pesos(total)}</b>
          <span className="block text-chico text-red-800 truncate">{groups.map((g) => `${g[0].supplierName} ${pesos(g.reduce((s, r) => s + r.amount, 0))}`).join(' · ')}</span>
        </span>
        <span className="text-cuerpo font-semibold text-red-800 shrink-0">Reclamar</span>
      </button>

      <Modal open={open} onClose={() => { setOpen(false); setClosing(null); }} title="Mercadería que te deben" icon={PackageX} size="mediano"
        description="Te la cobraron en la boleta y no llegó." actions={<Button onClick={() => { setOpen(false); setClosing(null); }}>Cerrar</Button>}>
        {!rows.length && <p className="py-8 text-center text-cuerpo text-emerald-700 font-semibold">Listo: nadie te debe mercadería.</p>}
        <div className="space-y-5">
          {groups.map((g) => {
            const sent = Math.max(0, ...g.map((r) => Number(r.sentAt) || 0));
            return (
              <section key={g[0].supplierId}>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[150px]">
                    <h4 className="text-medio font-bold text-slate-900">{g[0].supplierName} · {pesos(g.reduce((s, r) => s + r.amount, 0))}</h4>
                    <p className="text-chico text-slate-500">{sent ? `Reclamado el ${day(sent)}` : g[0].supplierPhone ? 'Sin reclamar todavía' : <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" /> Sin teléfono cargado: elegís el contacto en WhatsApp</span>}</p>
                  </div>
                  <Button variant="principal" icon={MessageCircle} onClick={() => send(g)}>{sent ? 'Reclamar de nuevo' : 'Reclamar por WhatsApp'}</Button>
                </div>
                <div className="mt-2 rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {g.map((c) => (
                    <div key={c.id} className="px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-cuerpo font-semibold text-slate-800 break-words">{num(c.quantity)} × {c.productName}</p>
                          <p className="text-chico text-slate-500">{c.invoiceNumber ? `Boleta ${c.invoiceNumber} · ` : ''}{day(c.createdAt)}{c.amount > 0 ? ` · ${pesos(c.amount)}` : ''}</p>
                        </div>
                        {closing !== c.id && <Button onClick={() => { setClosing(c.id); setQtyText(String(c.quantity).replace('.', ',')); }}>Resolver</Button>}
                      </div>
                      {closing === c.id && (
                        <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-3">
                          {c.quantity > 1 && (
                            <label className="flex items-center gap-2 text-cuerpo text-slate-700">Cantidad
                              <input value={qtyText} onChange={(e) => setQtyText(e.target.value)} inputMode="decimal" className="h-9 w-20 rounded-lg border border-slate-300 bg-white px-2 text-center font-bold outline-none focus:border-emerald-500" />
                              de {num(c.quantity)}
                            </label>
                          )}
                          <button type="button" disabled={busy || !c.productId} onClick={() => finish(c, 'RECEIVED')} className={option}>
                            <b className="block text-cuerpo text-slate-900">Me lo trajeron</b>
                            <span className="text-chico text-slate-600">{c.productId ? 'Suma el stock.' : 'Este producto no está cargado: dalo de alta con su stock y después elegí "Ya lo arreglamos".'}</span>
                          </button>
                          {canManage ? <>
                            <button type="button" disabled={busy || !(c.amount > 0)} onClick={() => finish(c, 'CREDITED')} className={option}>
                              <b className="block text-cuerpo text-slate-900">Queda a mi favor</b>
                              <span className="text-chico text-slate-600">Baja lo que le debés. Si te dan la nota de crédito en papel, cargala como boleta y cerralo desde ahí: así no se descuenta dos veces.</span>
                            </button>
                            <button type="button" disabled={busy} onClick={() => finish(c, 'SETTLED')} className={option}>
                              <b className="block text-cuerpo text-slate-900">Ya lo arreglamos</b>
                              <span className="text-chico text-slate-600">Te devolvieron la plata o lo descontaron en otra boleta. No cambia stock ni deuda.</span>
                            </button>
                            <button type="button" disabled={busy} onClick={() => finish(c, 'CANCELLED')} className={option}>
                              <b className="block text-cuerpo text-slate-900">No lo reclamo</b>
                              <span className="text-chico text-slate-600">Lo saca de la lista.</span>
                            </button>
                          </> : <p className="text-chico text-slate-500">Lo demás (crédito, arreglos) lo cierra el dueño o un encargado.</p>}
                          <button type="button" onClick={() => setClosing(null)} className="text-chico font-semibold text-slate-600 hover:underline cursor-pointer">Volver</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </Modal>
    </>
  );
}
