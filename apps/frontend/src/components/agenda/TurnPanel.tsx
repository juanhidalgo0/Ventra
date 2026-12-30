import { useEffect, useState } from 'react';
import { Check, UserX } from 'lucide-react';
import toast from 'react-hot-toast';
import { bookingRevenue, clientKeyOf, dayLabel, daysSince, fetchClientBookings, hhmm, localNow, setArrived, type Booking } from '../../services/agenda';
import { money } from '../mobile/ui';

/** Partes del panel del turno: quién es el cliente, si vino y qué pasó con el turno. */

const msOf = (v: any): number | null => {
  const n = typeof v === 'number' ? v : v?.toMillis?.() ?? (v?.seconds ? v.seconds * 1000 : null);
  return n && n > 1e11 ? n : null; // los ejemplos viejos guardaban 1
};
const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const when = (ms: number) => { const d = new Date(ms); return `${DAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const initials = (n?: string) => (n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** Arriba del panel: el cliente con sus visitas, lo que gastó y hace cuánto no viene (antes de este turno) */
export function ClientSummary({ storeId, b }: { storeId: string; b: Booking }) {
  const key = clientKeyOf(b);
  const [past, setPast] = useState<Booking[] | null>(null);
  useEffect(() => {
    if (!key) { setPast([]); return; }
    let off = false;
    fetchClientBookings(storeId, key, b.customerName).then((l) => { if (!off) setPast(l); }).catch(() => { if (!off) setPast(null); });
    return () => { off = true; };
  }, [storeId, key, b.customerName]);
  const prev = (past || []).filter((x) => x.id !== b.id && x.status === 'DONE' && x.dateKey <= b.dateKey);
  const visits = prev.length;
  const spent = prev.reduce((s, x) => s + bookingRevenue(x), 0);
  const last = prev.reduce<string | null>((m, x) => (!m || x.dateKey > m ? x.dateKey : m), null);
  const ago = last ? daysSince(last, localNow().dateKey) : null;
  const tag = past === null ? '' : visits === 0 ? 'Primera vez' : visits === 1 ? 'Volvió: segunda visita' : `Cliente de la casa: ${visits + 1}ª visita`;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 rounded-full bg-rose-50 text-rose-700 flex items-center justify-center text-medio font-bold shrink-0">{initials(b.customerName)}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-medio font-semibold text-slate-800">{tag || ' '}</span>
        </span>
      </div>
      {past !== null && visits > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {[[String(visits), visits === 1 ? 'Visita' : 'Visitas'], [money(spent), 'Gastó'], [ago === null ? '—' : ago === 0 ? 'Hoy' : ago === 1 ? 'Ayer' : `${ago} días`, 'Última vez']].map(([v, t]) => (
            <div key={t} className="rounded-xl bg-slate-50 px-2 py-2.5 text-center">
              <p className="text-medio font-bold text-slate-900 tabular-nums truncate">{v}</p>
              <p className="text-chico text-slate-500">{t}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Vino / Faltó con dos botones grandes (desde el día del turno) */
export function CameOrNot({ storeId, b, busy, onNoShow }: { storeId: string; b: Booking; busy: boolean; onNoShow: () => void }) {
  const here = !!b.arrivedAt;
  const toggle = async () => {
    try { await setArrived(storeId, b.id, !here); toast.success(here ? 'Listo, quedó como que todavía no llegó' : 'Llegó'); } catch { toast.error('No se pudo guardar'); }
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <button disabled={busy} onClick={toggle} aria-pressed={here}
        className={`ag-press h-12 rounded-xl text-medio font-semibold flex items-center justify-center gap-1.5 border ${here ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200'}`}>
        <Check className="w-5 h-5" /> {here ? 'Llegó' : 'Vino'}
      </button>
      <button disabled={busy} onClick={onNoShow} className="ag-press h-12 rounded-xl bg-white text-slate-700 border border-slate-200 text-medio font-semibold flex items-center justify-center gap-1.5">
        <UserX className="w-5 h-5" /> Faltó
      </button>
    </div>
  );
}

/** Qué pasó con el turno, en orden (los avisos van aparte, en "Avisos que ya le llegaron") */
export function TurnHistory({ b, title }: { b: Booking; title: string }) {
  const items: { at: number; text: string; ok?: boolean }[] = [];
  const add = (v: any, text: string, ok?: boolean) => { const at = msOf(v); if (at) items.push({ at, text, ok }); };
  add(b.createdAt, b.source === 'online' ? 'Reservó online' : 'Se cargó a mano');
  add(b.clientConfirmedAt, 'Confirmó por WhatsApp', true);
  if (b.deposit?.status === 'paid') add(b.deposit.paidAt, `Pagó ${money(Number(b.deposit.paidAmount ?? b.deposit.amount) || 0)} por Mercado Pago`, true);
  if (b.deposit?.status === 'refunded') add(b.deposit.refundedAt, `${b.deposit.refundReason === 'charged_back' ? 'Desconoció el pago' : 'Se le devolvió el pago'}: ${money(b.deposit.refundedAmount || 0)}`);
  for (const x of b.deposit?.extraPayments || []) items.push({ at: x.at, text: `Pagó otra vez ${money(x.amount)}: hay que devolverlo` });
  add(b.arrivedAt, 'Llegó', true);
  if (b.payment) add(b.payment.at, `Cobrado ${money(b.payment.amount)} · ${b.payment.method}`, true);
  if (b.movedFrom) add((b as any).movedAt, `${b.movedBy === 'client' ? 'El cliente lo cambió' : 'Se cambió'}: antes era ${dayLabel(b.movedFrom.dateKey, true).toLowerCase()} ${hhmm(b.movedFrom.startMin)}`);
  if (b.status === 'CANCELLED') add((b as any).statusAt, b.cancelledBy === 'client' ? 'Lo canceló el cliente' : b.cancelledBy === 'owner' ? 'Lo canceló el local' : 'Se canceló');
  if (!items.length) return null;
  items.sort((x, y) => x.at - y.at);
  return (
    <div>
    <p className={title}>Historial del turno</p>
    <ol className="border-l-2 border-slate-200 ml-1.5 pl-3.5 space-y-1.5">
      {items.map((it, i) => (
        <li key={i} className={`text-cuerpo ${it.ok ? 'text-emerald-700' : 'text-slate-600'}`}>{it.text} <span className="text-chico text-slate-400">· {when(it.at)}</span></li>
      ))}
    </ol>
    </div>
  );
}
