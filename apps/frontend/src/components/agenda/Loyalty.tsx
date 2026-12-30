import { useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  applyPrize, canTakePrize, cardCountsOf, cardOf, clientKeyOf, fetchClientBookings, phoneKeyOf, prizeFits, prizeWord, removePrize, setBonus,
  type AgendaConfig, type Booking, type LoyaltyCard,
} from '../../services/agenda';
import { subscribeFicha } from '../../services/agendaPro';
import { money } from '../mobile/ui';
import { input, label } from './agendaUi';

/** Tarjeta de turnos: cada tantos turnos, el siguiente va gratis o con descuento (la cuenta: cardOf en agendaCore.ts). */

/**
 * La tarjeta de un cliente, en vivo. Sale de la ficha del equipo (la lee cualquier profesional); si todavía no la tiene
 * (un cliente que no volvió desde que existe), el dueño y la recepción la arman con sus turnos.
 */
export function useLoyaltyCard(storeId: string, agenda: AgendaConfig, key: string | null): LoyaltyCard | null {
  const [counts, setCounts] = useState<{ key: string; c: ReturnType<typeof cardCountsOf> } | null>(null);
  const on = !!agenda.loyalty?.enabled && !!key?.startsWith('p') && key.length >= 9;
  useEffect(() => {
    setCounts(null);
    if (!on || !key) return;
    let alive = true;
    const off = subscribeFicha(storeId, key, (f) => {
      if (!alive) return;
      if (f?.stamps) return setCounts({ key, c: { stamps: f.stamps, prizes: f.prizes || 0 } });
      fetchClientBookings(storeId, key).then((l) => { if (alive) setCounts({ key, c: cardCountsOf(l) }); }).catch(() => {});
    });
    return () => { alive = false; off(); };
  }, [storeId, key, on]);
  return on && counts?.key === key ? cardOf(agenda, counts!.c) : null;
}
export const cardKeyOfPhone = (phone: string) => { const k = phoneKeyOf(phone); return k.length >= 8 ? 'p' + k : null; };

/** Los sellos: llenos los que tiene, punteados los que faltan y el premio al final */
export function Stamps({ card }: { card: LoyaltyCard }) {
  const n = Math.min(card.got, card.every);
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="img" aria-label={`${n} de ${card.every} turnos`}>
      {Array.from({ length: card.every }, (_, i) => (
        <span key={i} className={`w-7 h-7 rounded-full flex items-center justify-center text-chico font-semibold ${i < n ? 'bg-rose-600 text-white' : 'border border-dashed border-slate-300 text-slate-400'}`}>{i < n ? <Check className="w-4 h-4" strokeWidth={3} /> : i + 1}</span>
      ))}
      <span className={`h-7 px-2.5 rounded-full flex items-center text-chico font-bold ag-gold ${card.reward ? '' : 'opacity-60'}`}>{card.percent >= 100 ? 'Gratis' : `${card.percent}% menos`}</span>
    </div>
  );
}

/** En el panel del turno: cómo va la tarjeta y, si ganó el premio, usarlo acá (o sacarlo) */
export function LoyaltyBox({ storeId, agenda, b }: { storeId: string; agenda: AgendaConfig; b: Booking }) {
  const card = useLoyaltyCard(storeId, agenda, clientKeyOf(b));
  const [busy, setBusy] = useState(false);
  if (!card || b.status === 'CANCELLED') return null;
  const who = (b.customerName || 'El cliente').split(' ')[0];
  const upcoming = b.status === 'PENDING' || b.status === 'CONFIRMED';
  const usable = upcoming && card.reward && canTakePrize(agenda, b);
  const left = card.every - card.got;
  const run = async (f: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await f(); toast.success(ok); } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
      <p className="flex items-baseline justify-between gap-3"><span className="text-medio font-semibold text-slate-900">Tarjeta de turnos</span><span className="text-chico text-slate-500 tabular-nums">{Math.min(card.got, card.every)} de {card.every}</span></p>
      <Stamps card={card} />
      <p className="text-cuerpo text-slate-600">
        {b.loyalty ? `${who} usa su premio en este turno.`
          : card.reward ? (prizeFits(agenda, b.serviceId) ? `${who} tiene un turno ${prizeWord(card.percent)} para usar.` : `${who} tiene un premio, pero no vale para ${b.serviceName || 'este servicio'}.`)
            : left === 1 ? 'Con un turno más gana el premio.' : `Le faltan ${left} turnos para el premio.`}
      </p>
      {usable && <button disabled={busy} onClick={() => run(() => applyPrize(storeId, b, card.percent), `Listo: este turno va ${prizeWord(card.percent)}`)} className="ag-press w-full h-11 rounded-xl ag-gold text-cuerpo font-bold">Usar el premio en este turno</button>}
      {b.loyalty && upcoming && <button disabled={busy} onClick={() => run(() => removePrize(storeId, b), 'El premio volvió a su tarjeta')} className="h-10 text-cuerpo font-semibold text-slate-600 underline underline-offset-2">Guardarlo para otro turno</button>}
      {b.status === 'DONE' && (b.bonus === 1
        ? <p className="flex items-center justify-between gap-3 text-cuerpo text-slate-600"><span>Le regalaste un punto en este turno.</span><button disabled={busy} onClick={() => run(() => setBonus(storeId, b, false), 'Punto quitado')} className="h-10 font-semibold underline underline-offset-2">Quitar</button></p>
        : <button disabled={busy} onClick={() => run(() => setBonus(storeId, b, true), `${who} tiene un punto más`)} className="ag-press w-full h-11 rounded-xl border border-slate-200 text-cuerpo font-semibold text-slate-800 flex items-center justify-center gap-2"><Plus className="w-4 h-4" /> Regalarle un punto</button>)}
    </div>
  );
}

/** Al cargar un turno: ese teléfono tiene un premio ganado */
export function PrizeOffer({ card, fits, price, on, onChange, serviceName }: { card: LoyaltyCard; fits: boolean; price: number; serviceName: string; on: boolean; onChange: (v: boolean) => void }) {
  if (!card.reward) return <p className="text-cuerpo text-slate-500">Tarjeta de turnos: tiene {card.got} de {card.every}.</p>;
  if (!fits) return <p className="rounded-xl bg-slate-50 px-3.5 py-3 text-cuerpo text-slate-600">Tiene un premio de su tarjeta, pero no vale para {serviceName}.</p>;
  const pay = Math.round(price * (100 - card.percent) / 100);
  return (
    <label className="ag-gold rounded-xl px-3.5 min-h-[52px] py-2.5 flex items-center gap-3 cursor-pointer">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="w-5 h-5 accent-slate-900 shrink-0" />
      <span className="text-cuerpo font-bold">Usar su premio: va {prizeWord(card.percent)}{pay > 0 ? ` (paga ${money(pay)})` : ''}</span>
    </label>
  );
}

type Toggle = (on: boolean, change: (v: boolean) => void) => React.ReactNode;
/** En Configurar: opcional, el dueño elige cada cuántos turnos, qué premio y con qué servicios */
export function LoyaltyRule({ a, setA, toggle }: { a: AgendaConfig; setA: (a: AgendaConfig) => void; toggle: Toggle }) {
  const r = a.loyalty || { enabled: false, every: 5, percent: 100 };
  const set = (p: Partial<typeof r>) => setA({ ...a, loyalty: { ...r, ...p } });
  const services = a.services.filter((s) => s.active !== false);
  const chips = (field: 'earn' | 'free', title: string, none: string) => {
    const on = (id: string) => !r[field] || r[field]!.includes(id);
    const flip = (id: string) => {
      const next = services.map((s) => s.id).filter((x) => (x === id ? !on(x) : on(x)));
      const { [field]: _old, ...rest } = r;
      // Todos marcados = sin lista: un servicio nuevo también cuenta
      setA({ ...a, loyalty: next.length === services.length ? rest : { ...rest, [field]: next } });
    };
    return (
      <div>
        <span className={label}>{title}</span>
        <div className="flex flex-wrap gap-1.5">
          {services.map((s) => (
            <button key={s.id} type="button" aria-pressed={on(s.id)} onClick={() => flip(s.id)} className={`ag-press min-h-[40px] px-3.5 rounded-full text-cuerpo font-semibold border flex items-center gap-1.5 ${on(s.id) ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{on(s.id) && <Check className="w-4 h-4" />}{s.name}</button>
          ))}
        </div>
        {!services.some((s) => on(s.id)) && <p className="mt-1.5 text-chico font-semibold text-red-700">{none}</p>}
      </div>
    );
  };
  return (
    <div className="mt-5 pt-5 border-t border-slate-100">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <p className="text-medio font-semibold text-slate-800">Tarjeta de turnos</p>
          <p className="text-chico text-slate-500">{r.enabled ? `Cada ${r.every} turnos atendidos, el siguiente va ${prizeWord(r.percent)}. En la agenda sale en amarillo, así quien atiende sabe qué cobrar.` : 'Premiá a los que vuelven: cada tantos turnos, uno gratis o con descuento. Vos elegís cuántos y cuánto.'}</p>
        </div>
        {toggle(r.enabled, (v) => set({ enabled: v }))}
      </div>
      {r.enabled && (
        <div className="mt-3 space-y-3.5">
          <div className="grid sm:grid-cols-2 gap-3">
            <label><span className={label}>Cada</span><select className={input} value={r.every} onChange={(e) => set({ every: Number(e.target.value) })}>{[...new Set([3, 4, 5, 6, 7, 8, 10, 12, r.every])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n} turnos atendidos</option>)}</select></label>
            <label><span className={label}>El siguiente va</span><select className={input} value={r.percent} onChange={(e) => set({ percent: Number(e.target.value) })}>{[...new Set([10, 20, 30, 50, 100, r.percent])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n >= 100 ? 'Gratis' : `Con ${n}% de descuento`}</option>)}</select></label>
          </div>
          {services.length > 1 && chips('earn', 'Qué servicios suman', 'Elegí al menos uno: si no, nadie junta turnos.')}
          {services.length > 1 && chips('free', 'En cuáles se puede usar el premio', 'Elegí al menos uno: si no, nadie puede usar el premio.')}
          <p className="text-chico text-slate-500">Cuentan los turnos atendidos de clientes con WhatsApp cargado, también los que ya vinieron. Si faltan, no suman. Se suman con el teléfono, sin que el cliente se registre, y el premio se aplica solo cuando reserva. Si alguien usó un número que no es suyo, se lo sacás desde el turno. En un turno atendido también podés regalarle un punto.</p>
        </div>
      )}
    </div>
  );
}
