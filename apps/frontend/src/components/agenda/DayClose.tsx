import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, Loader2 } from 'lucide-react';
import { dayLabel, payoutFor, subscribeStaffPrivate, type Booking, type StaffPrivate } from '../../services/agenda';
import { money } from '../mobile/ui';
import { Modal, input, label } from './agendaUi';

/** Cierre del día: cuánta plata tiene que haber, por dónde entró el resto y cuánto le toca a cada uno. */
export default function DayClose({ storeId, dateKey, bookings, methods, tipsTill = 0, total, unpaid, open = [], onClose }: {
  storeId: string; dateKey: string; bookings: Booking[]; methods: (readonly [string, number])[]; /** Propinas en efectivo que quedaron en la caja */ tipsTill?: number; total: number; unpaid: number; /** Profesionales que todavía no cerraron su caja */ open?: string[]; onClose: () => void;
}) {
  const [priv, setPriv] = useState<Record<string, StaffPrivate> | null>(null);
  const [counted, setCounted] = useState('');
  useEffect(() => subscribeStaffPrivate(storeId, null, setPriv), [storeId]);
  const cash = (methods.find(([m]) => m === 'Efectivo')?.[1] || 0) + tipsTill;
  const rest = methods.filter(([m]) => m !== 'Efectivo');
  const staff = useMemo(() => {
    const by = new Map<string, { id: string; name: string; list: Booking[] }>();
    for (const b of bookings) {
      if (b.kind !== 'booking' || !b.staffId || b.staffId === 'ALL') continue;
      const cur = by.get(b.staffId) || { id: b.staffId, name: b.staffName || 'Sin nombre', list: [] };
      cur.list.push(b); by.set(b.staffId, cur);
    }
    return [...by.values()].map((s) => ({ ...s, pay: priv?.[s.id]?.pay, p: payoutFor(priv?.[s.id]?.pay, s.list, dateKey, dateKey) })).filter((s) => s.p.count > 0);
  }, [bookings, priv, dateKey]);
  // Con un alquiler fijo, lo que atendió es todo suyo (el alquiler se paga por semana o por mes)
  const owes = (s: (typeof staff)[number]) => (s.pay?.mode === 'commission' ? s.p.toStaff : s.pay?.mode === 'chair' ? s.p.revenue : null);
  const value = Number(counted) || 0;
  const diff = counted ? value - cash : null;
  const title = `Cierre del ${dayLabel(dateKey, true).toLowerCase()}`;
  const text = [
    title, `Total cobrado: ${money(total)}`, `Efectivo: ${money(cash)}`, ...rest.map(([m, v]) => `${m}: ${money(v)}`),
    ...(diff ? [`${diff > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(diff))} en efectivo`] : []),
    ...(staff.length ? ['', ...staff.map((s) => `${s.name}: ${s.p.count} turno${s.p.count === 1 ? '' : 's'}, ${owes(s) != null ? `le toca ${money(owes(s)!)}` : money(s.p.revenue)}${s.p.tipsHeld ? ` + ${money(s.p.tipsHeld)} de propinas` : ''}`)] : []),
  ].join('\n');
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast.success('Copiado: pegalo donde quieras'); } catch { toast.error('No se pudo copiar'); } };
  const row = 'flex items-baseline justify-between gap-3 py-2.5';
  return (
    <Modal title={title} onClose={onClose} footer={<button onClick={copy} className="ag-press w-full h-12 rounded-2xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Copy className="w-4 h-4" /> Copiar el resumen</button>}>
      <div className="space-y-6">
        {unpaid > 0 && <p className="rounded-xl bg-amber-50 text-amber-900 text-cuerpo px-3.5 py-3"><b>{unpaid === 1 ? 'Queda 1 turno sin cobrar.' : `Quedan ${unpaid} turnos sin cobrar.`}</b> Marcá si los atendiste o si no vinieron antes de cerrar.</p>}
        {open.length > 0 && <p className="rounded-xl bg-amber-50 text-amber-900 text-cuerpo px-3.5 py-3"><b>Falta que cierren su caja:</b> {open.join(', ')}.</p>}
        <div>
          <p className="text-medio text-slate-600">En efectivo tiene que haber</p>
          <p className="text-titulo font-bold text-slate-900 tabular-nums">{money(cash)}</p>
          {tipsTill > 0 && <p className="text-cuerpo text-slate-600">Incluye {money(tipsTill)} de propinas para el equipo.</p>}
          <label className="mt-3 block">
            <span className={label}>¿Cuánto contaste? Sin la plata con la que abriste (opcional)</span>
            <input className={input} inputMode="numeric" value={counted ? Number(counted).toLocaleString('es-AR') : ''} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ''))} placeholder="$" />
          </label>
          {diff != null && <p role="status" className={`mt-2 text-medio font-semibold ${diff === 0 ? 'text-emerald-700' : 'text-red-700'}`}>{diff === 0 ? 'Está justo' : `${diff > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(diff))}`}</p>}
        </div>
        <div className="divide-y divide-slate-100">
          {rest.map(([m, v]) => <p key={m} className={row}><span className="text-medio text-slate-600">{m}</span><span className="text-medio font-semibold text-slate-900 tabular-nums">{money(v)}</span></p>)}
          <p className={row}><span className="text-medio font-bold text-slate-900">Total cobrado</span><span className="text-grande font-bold text-slate-900 tabular-nums">{money(total)}</span></p>
        </div>
        <div>
          <p className="text-medio font-bold text-slate-900">Cuánto le toca a cada uno</p>
          {priv === null ? <p className="mt-1 text-cuerpo text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</p>
            : !staff.length ? <p className="mt-1 text-cuerpo text-slate-500">Todavía no hay turnos atendidos ese día.</p>
            : (
              <div className="divide-y divide-slate-100">
                {staff.map((s) => (
                  <div key={s.id} className={row}>
                    <span className="min-w-0">
                      <span className="block text-medio font-semibold text-slate-900 truncate">{s.name}</span>
                      <span className="block text-chico text-slate-500">{s.p.count} turno{s.p.count === 1 ? '' : 's'} por {money(s.p.revenue)}{s.pay?.mode === 'commission' ? ` · ${s.pay.pct}%` : s.pay?.mode === 'chair' ? ' · alquila el sillón' : ''}</span>
                      {s.p.tipsHeld > 0 && <span className="block text-chico font-semibold text-emerald-700">Más {money(s.p.tipsHeld)} de propinas</span>}
                    </span>
                    {owes(s) != null ? <span className="text-medio font-bold text-emerald-700 tabular-nums shrink-0">{money(owes(s)!)}</span> : <span className="text-chico text-slate-500 shrink-0">Sin comisión cargada</span>}
                  </div>
                ))}
              </div>
            )}
          {staff.length > 0 && <p className="mt-1 text-chico text-slate-500">Por los turnos atendidos ese día. La comisión se carga en Configurar, al editar a cada persona.</p>}
        </div>
      </div>
    </Modal>
  );
}
