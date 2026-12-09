import { useState } from 'react';
import toast from 'react-hot-toast';
import { MessageCircle } from 'lucide-react';
import { money } from '../mobile/ui';
import { publicStoreUrl } from '../../utils/storeLinks';
import { openExternal } from '../subscription/SubscriptionPanel';
import { dayLabel, localNow, phoneKeyOf, waPhone, PAY_METHODS, type AgendaConfig, type Membership } from '../../services/agenda';
import { createVoucher, renewMember, voidVoucher, creditsLeft, fullCredits, giftTitle, isExpired, monthEnd, newVoucherCode, plusMonths, renewedUntil, showCode, voucherLabel, type Voucher } from '../../services/agendaVouchers';
import { useConfirm } from '../common/ConfirmDialog';
import { Modal, input, label } from './agendaUi';

/** Ventanas de la pantalla Gift cards y abonos: vender, ver una y editar un abono. */

export const num = (s: string) => Number(s.replace(/\D/g, '')) || 0;
export const primary = 'ag-press h-12 px-5 rounded-2xl bg-rose-600 text-white text-medio font-semibold flex items-center justify-center gap-2 disabled:opacity-60';
export const soft = 'ag-press h-11 px-4 rounded-xl bg-slate-100 text-slate-700 text-cuerpo font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60';
export const shortDate = (k: string) => `${+k.slice(8)}/${+k.slice(5, 7)}/${k.slice(2, 4)}`;
const OFFLINE = 'No se pudo guardar. Revisá internet.';

/** El link trae la tarjeta con el nombre y la dedicatoria, y deja el código puesto para reservar */
function sendWa(slug: string, business: string, v: Voucher) {
  const first = v.name.split(' ')[0];
  const link = `${publicStoreUrl(slug)}?${v.kind === 'gift' ? 'regalo' : 'abono'}=${v.code}`;
  const text = v.kind === 'gift'
    ? `¡Hola ${first}! ${v.from ? `${v.from} te hizo` : 'Tenés'} un regalo en ${business} 🎁\n*${v.title}*\n\nMirala y reservá tu turno acá:\n${link}\n\nTu código: ${showCode(v.code)}`
    : `¡Hola ${first}! Tu abono ${v.planName} de ${business} está al día hasta el ${shortDate(v.validUntil || '')}.\n\nReservá desde acá, sin pagar en el momento:\n${link}\n\nTu código: ${showCode(v.code)}`;
  openExternal(`https://wa.me/${v.phone ? waPhone(v.phone) : ''}?text=${encodeURIComponent(text)}`);
}

function Methods({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <div>
      <p className={label}>Cómo te paga</p>
      <div className="grid grid-cols-2 gap-2">
        {PAY_METHODS.map((m) => (
          <button key={m} aria-pressed={value === m} onClick={() => onChange(m)} className={`h-11 rounded-xl text-cuerpo font-semibold border ${value === m ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-200'}`}>{m}</button>
        ))}
      </div>
    </div>
  );
}

export function Sell({ storeId, kind, agenda, plans, onClose, onSold }: { storeId: string; kind: 'gift' | 'member'; agenda: AgendaConfig; plans: Membership[]; onClose: () => void; onSold: (v: Voucher) => void }) {
  const today = localNow().dateKey;
  const [planId, setPlanId] = useState(plans[0]?.id || '');
  const [f, setF] = useState({ name: '', phone: '', from: '', message: '' });
  const [months, setMonths] = useState(12);
  const [method, setMethod] = useState(PAY_METHODS[0]);
  const [busy, setBusy] = useState(false);
  const plan = plans.find((p) => p.id === planId);
  const total = plan?.price || 0;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (!plan) return toast.error('Elegí cuál');
    if (!f.name.trim()) return toast.error(kind === 'gift' ? 'Poné para quién es' : 'Poné el nombre del cliente');
    setBusy(true);
    const sales = [{ id: newVoucherCode(), dateKey: today, at: Date.now(), amount: total, method, concept: `${kind === 'gift' ? 'Gift card' : 'Abono'} ${plan.name}` }];
    const who = { kind, name: f.name.trim(), phone: f.phone.trim(), phoneKey: phoneKeyOf(f.phone), sales };
    const includes = plan.includes.map((i) => { const sv = agenda.services.find((s) => s.id === i.serviceId); return { ...i, serviceName: sv?.name || '', price: Number(sv?.price) || 0 }; });
    const pack = { price: total, includes, credits: fullCredits(includes), period: 1 };
    try {
      const v = await createVoucher(storeId, kind === 'gift'
        ? { ...who, ...pack, title: plan.name, from: f.from.trim(), message: f.message.trim(), ...(months ? { validUntil: plusMonths(today, months) } : {}) }
        : { ...who, ...pack, planId: plan.id, planName: plan.name, validUntil: monthEnd(today) });
      toast.success(`Vendido: ${money(total)}`);
      onSold(v);
    } catch { toast.error(OFFLINE); setBusy(false); }
  };

  return (
    <Modal title={kind === 'gift' ? 'Vender gift card' : 'Vender abono'} onClose={onClose}
      footer={<button disabled={busy} onClick={save} className={`${primary} w-full`}>{busy ? 'Guardando…' : `Cobrar ${money(total)}`}</button>}>
      <div className="space-y-4">
        <div>
          <p className={label}>{kind === 'gift' ? 'Gift card' : 'Abono'}</p>
          <div className="space-y-2">
            {plans.map((p) => <button key={p.id} onClick={() => setPlanId(p.id)} aria-pressed={planId === p.id} className={`w-full px-3.5 py-3 rounded-xl text-medio font-semibold border flex justify-between gap-3 text-left ${planId === p.id ? 'bg-rose-50 border-rose-600 text-rose-900' : 'bg-white border-slate-200 text-slate-700'}`}><span>{p.name}</span><span className="tabular-nums">{money(p.price)}</span></button>)}
          </div>
        </div>
        <label className="block"><span className={label}>{kind === 'gift' ? 'Para quién es' : 'Cliente'}</span><input value={f.name} onChange={set('name')} placeholder="Nombre y apellido" className={input} /></label>
        {kind === 'gift' && <label className="block"><span className={label}>De parte de (opcional)</span><input value={f.from} onChange={set('from')} className={input} /></label>}
        <label className="block"><span className={label}>WhatsApp {kind === 'gift' ? 'para mandársela' : 'del cliente'} (opcional)</span><input value={f.phone} onChange={set('phone')} inputMode="tel" className={input} /></label>
        {kind === 'gift' && (
          <>
            <label className="block"><span className={label}>Dedicatoria (opcional)</span><textarea value={f.message} onChange={set('message')} maxLength={160} rows={2} placeholder="¡Feliz cumple! Date un gusto." className={`${input} !h-auto py-2.5`} /></label>
            <label className="block">
              <span className={label}>Vence</span>
              <select value={months} onChange={(e) => setMonths(+e.target.value)} className={input}><option value={3}>En 3 meses</option><option value={6}>En 6 meses</option><option value={12}>En un año</option><option value={0}>No vence</option></select>
            </label>
          </>
        )}
        <Methods value={method} onChange={setMethod} />
      </div>
    </Modal>
  );
}

export function Detail({ storeId, v, slug, business, onClose }: { storeId: string; v?: Voucher; slug: string; business: string; onClose: () => void }) {
  const today = localNow().dateKey;
  const [ask, askDialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [method, setMethod] = useState(PAY_METHODS[0]);
  if (!v) return null;
  const uses = Object.entries(v.uses || {}).sort((a, b) => b[1].at - a[1].at);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try { await fn(); toast.success(msg); setRenewing(false); } catch { toast.error(OFFLINE); } finally { setBusy(false); }
  };

  if (renewing) {
    return (
      <Modal title={`Renovar a ${v.name.split(' ')[0]}`} onClose={() => setRenewing(false)}
        footer={<button disabled={busy} onClick={() => run(() => renewMember(storeId, v.code, method), 'Abono renovado')} className={`${primary} w-full`}>{busy ? 'Guardando…' : `Cobrar ${money(v.price || 0)}`}</button>}>
        <div className="space-y-4">
          <p className="text-medio text-slate-700">Queda al día hasta el <b>{shortDate(renewedUntil(v, today))}</b> con todas las visitas de nuevo.{!isExpired(v, today) && creditsLeft(v) > 0 ? ` Las ${creditsLeft(v)} que no usó no se suman.` : ''}</p>
          <Methods value={method} onChange={setMethod} />
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={voucherLabel(v)} onClose={onClose}
      footer={v.active ? (
        <div className="flex gap-2">
          {v.kind === 'member' && <button onClick={() => setRenewing(true)} className={`${primary} flex-1`}>Renovar</button>}
          <button onClick={() => sendWa(slug, business, v)} className="ag-press flex-1 h-12 rounded-2xl bg-[#1FAF55] text-white text-medio font-semibold flex items-center justify-center gap-2"><MessageCircle className="w-5 h-5" /> Enviar</button>
        </div>
      ) : undefined}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-rose-600 text-white p-5">
          <p className="text-cuerpo text-white/85">{v.name}{v.from ? ` · de ${v.from}` : ''}</p>
          <p className="mt-1 text-[26px] font-bold leading-tight">{v.kind === 'gift' ? v.title : v.planName}</p>
          <p className="mt-3 font-mono text-[20px] font-bold tracking-[0.12em]">{showCode(v.code)}</p>
          <p className="text-chico text-white/85">{!v.active ? 'El código ya no sirve' : v.validUntil ? `${isExpired(v, today) ? 'Venció' : 'Vale hasta'} el ${shortDate(v.validUntil)}` : 'No vence'}</p>
        </div>
        {v.message && <p className="text-cuerpo text-slate-500">“{v.message}”</p>}
        {(v.includes || []).map((i) => (
          <p key={i.serviceId} className="flex justify-between text-medio text-slate-700"><span>{i.serviceName}</span><span className="font-semibold">{v.kind === 'gift' && i.qty === 1 ? (v.credits?.[i.serviceId] ? 'sin usar' : 'ya se usó') : `quedan ${Math.max(0, v.credits?.[i.serviceId] || 0)} de ${i.qty}`}</span></p>
        ))}
        {uses.length > 0 && (
          <div>
            <p className={label}>Turnos que pagó</p>
            <div className="divide-y divide-slate-100">
              {uses.slice(0, 30).map(([id, u]) => <p key={id} className="flex justify-between gap-3 py-2 text-cuerpo text-slate-700"><span className="truncate">{dayLabel(u.dateKey, true)} · {u.name}</span><span className="tabular-nums shrink-0">{money(u.amount)}</span></p>)}
            </div>
          </div>
        )}
        {!!v.sales?.length && (
          <div>
            <p className={label}>Lo que cobraste</p>
            {v.sales.map((s) => <p key={s.id} className="flex justify-between py-1.5 text-cuerpo text-slate-700"><span>{shortDate(s.dateKey)} · {s.method}</span><span className="tabular-nums">{money(s.amount)}</span></p>)}
          </div>
        )}
        {v.active && (
          <button disabled={busy} className="h-11 text-cuerpo font-semibold text-red-700" onClick={async () => {
            const message = `El código deja de servir y no se puede volver atrás. ${uses.length ? 'Como ya se usó, lo cobrado sigue contando en Cobros.' : 'Como no se usó, lo cobrado deja de contar en Cobros: si hay que devolver la plata, la devolvés vos.'}`;
            if (await ask({ title: v.kind === 'gift' ? '¿Anular la gift card?' : '¿Anular el abono?', message, confirmLabel: 'Anular', cancelLabel: 'Volver', danger: true })) run(() => voidVoucher(storeId, v.code), 'Listo, ya no sirve');
          }}>Anular</button>
        )}
      </div>
      {askDialog}
    </Modal>
  );
}

export function PlanSheet({ kind, plan, agenda, isNew, onClose, onSave, onDelete }: { kind: 'gift' | 'member'; plan: Membership; agenda: AgendaConfig; isNew: boolean; onClose: () => void; onSave: (p: Membership) => Promise<void>; onDelete: () => Promise<void> }) {
  const [p, setP] = useState(plan);
  const [price, setPrice] = useState(plan.price ? String(plan.price) : '');
  const [busy, setBusy] = useState(false);
  const [ask, askDialog] = useConfirm();
  const qty = (id: string) => p.includes.find((i) => i.serviceId === id)?.qty || 0;
  const setQty = (id: string, n: number) => setP({
    ...p,
    includes: n <= 0 ? p.includes.filter((i) => i.serviceId !== id) : qty(id) ? p.includes.map((i) => (i.serviceId === id ? { ...i, qty: n } : i)) : [...p.includes, { serviceId: id, qty: n }],
  });
  const loose = p.includes.reduce((s, i) => s + i.qty * (Number(agenda.services.find((x) => x.id === i.serviceId)?.price) || 0), 0);
  // Gift card: si no escribe nada, se llama como el servicio y sale lo mismo
  const gift = kind === 'gift';
  const autoName = gift ? giftTitle(p.includes.map((i) => ({ qty: i.qty, name: agenda.services.find((x) => x.id === i.serviceId)?.name || 'servicio' }))) : '';
  const month = num(price) || (gift ? loose : 0);
  const name = p.name.trim() || autoName;
  const save = async () => {
    if (!p.includes.length) return toast.error('Elegí qué incluye');
    if (!name) return toast.error('Ponele un nombre');
    if (!month) return toast.error('Poné el precio');
    setBusy(true);
    await onSave({ ...p, name, price: month });
    setBusy(false);
  };
  return (
    <Modal title={gift ? (isNew ? 'Nueva gift card' : 'Editar gift card') : isNew ? 'Nuevo abono' : 'Editar abono'} onClose={onClose} footer={<button disabled={busy} onClick={save} className={`${primary} w-full`}>Guardar</button>}>
      <div className="space-y-4">
        <div>
          <p className={label}>{gift ? 'Por qué servicio es el vale' : 'Qué incluye por mes'}</p>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {agenda.services.filter((s) => s.active !== false || qty(s.id)).map((s) => (
              <div key={s.id} className="flex items-center gap-2 px-3 py-2">
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-medio text-slate-800">{s.name}</span>
                  {s.price ? <span className="block text-chico text-slate-500 tabular-nums">{money(s.price)}</span> : null}
                </span>
                <button onClick={() => setQty(s.id, qty(s.id) - 1)} disabled={!qty(s.id)} aria-label={`Menos ${s.name}`} className="w-11 h-11 rounded-xl bg-slate-100 text-medio font-bold disabled:opacity-40">−</button>
                <span className="w-7 text-center text-medio font-bold tabular-nums">{qty(s.id)}</span>
                <button onClick={() => setQty(s.id, Math.min(31, qty(s.id) + 1))} aria-label={`Más ${s.name}`} className="w-11 h-11 rounded-xl bg-slate-100 text-medio font-bold">+</button>
              </div>
            ))}
          </div>
        </div>
        <label className="block"><span className={label}>{gift ? 'Qué dice la tarjeta' : 'Nombre'}</span><input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} placeholder={gift ? autoName || 'Vale por 1 corte de pelo' : 'Siempre prolijo'} maxLength={60} className={input} /></label>
        <label className="block">
          <span className={label}>{gift ? 'Precio' : 'Precio por mes'}</span>
          <input placeholder={gift && loose ? money(loose) : ''} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" className={input} />
          {loose > 0 && !(gift && month >= loose) && <span className="block mt-1.5 text-chico text-slate-500">Suelto sale {money(loose)}.{!month ? '' : month < loose ? ` El cliente ahorra ${money(loose - month)}.` : ' Así no le conviene al cliente.'}</span>}
        </label>
        <label className="flex items-center gap-3 cursor-pointer"><span className="flex-1 text-medio text-slate-800">Ofrecerlo</span><input type="checkbox" className="w-6 h-6 accent-rose-600" checked={p.active !== false} onChange={(e) => setP({ ...p, active: e.target.checked })} /></label>
        {!isNew && (
          <button className="h-11 text-cuerpo font-semibold text-red-700" onClick={async () => {
            if (await ask({ title: gift ? '¿Borrar esta gift card?' : '¿Borrar este abono?', message: `${gift ? 'Las' : 'Los'} que ya vendiste siguen sirviendo.`, confirmLabel: 'Borrar', cancelLabel: 'Volver', danger: true })) onDelete();
          }}>Borrar</button>
        )}
      </div>
      {askDialog}
    </Modal>
  );
}
