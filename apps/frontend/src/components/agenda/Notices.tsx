import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCheck, Loader2, Mail, MessageCircle } from 'lucide-react';
import { addDays, dayLabel, fetchBookingsRange, hhmm, localNow, type Booking } from '../../services/agenda';
import { Modal } from './agendaUi';

/** Los avisos que ya salieron (solos o a mano) de cada turno, para que el dueño vea que funcionan. */

export interface Notice { channel: 'whatsapp' | 'email'; text: string; at: number; state: 'ok' | 'seen' | 'bad' }

const msOf = (t: any) => (t?.toMillis ? t.toMillis() : typeof t === 'number' ? t : 0);
const EMAILS: [RegExp, string][] = [
  [/^confirmed$/, 'Confirmación del turno'], [/^requested$/, 'Pedido de turno recibido'], [/^moved_/, 'Cambio de horario'], [/^fix_/, 'Confirmación (a su email corregido)'],
  [/^cancelled$/, 'Aviso de cancelación'], [/^expired$/, 'No se completó el pago'], [/^noshow$/, '“Te esperábamos”'], [/^thanks$/, 'Gracias por venir'], [/^reviewSent$/, 'Pedido de reseña'],
];

export function noticesOf(b: Booking): Notice[] {
  if (b.kind !== 'booking') return [];
  const out: Notice[] = [];
  const bounced = !!b.emailBounce && b.emailBounce.email === String(b.customerEmail || '').toLowerCase();
  for (const [k, at] of Object.entries(b.emails || {})) {
    const text = EMAILS.find(([re]) => re.test(k))?.[1];
    if (text && msOf(at)) out.push({ channel: 'email', text: bounced ? `${text}: no le llegó, el email no existe` : text, at: msOf(at), state: bounced ? 'bad' : 'ok' });
  }
  const er = b.emailReminder;
  if (b.emailRemindedAt) out.push({ channel: 'email', text: bounced ? 'Recordatorio: no le llegó, el email no existe' : 'Recordatorio', at: msOf(b.emailRemindedAt), state: bounced ? 'bad' : 'ok' });
  else if (er?.status === 'failed') out.push({ channel: 'email', text: 'Recordatorio: no salió', at: msOf(er.at), state: 'bad' });
  const s = b.reminder?.status, rAt = msOf(b.reminder?.at) || msOf(b.remindedAt);
  if (s === 'failed') out.push({ channel: 'whatsapp', text: 'Recordatorio: no le llegó', at: rAt, state: 'bad' });
  else if (s === 'noquota') out.push({ channel: 'whatsapp', text: 'Recordatorio: no salió, se terminaron los del mes', at: rAt, state: 'bad' });
  else if (s === 'sent' || s === 'delivered' || s === 'read') out.push({ channel: 'whatsapp', text: s === 'read' ? 'Recordatorio: lo leyó' : s === 'delivered' ? 'Recordatorio: le llegó' : 'Recordatorio enviado', at: rAt, state: s === 'read' ? 'seen' : 'ok' });
  if (b.remindedAt && b.remindedBy !== 'auto') out.push({ channel: 'whatsapp', text: 'Recordatorio que mandaste vos', at: msOf(b.remindedAt), state: 'ok' });
  if (b.reviewWaAt) out.push({ channel: 'whatsapp', text: 'Pedido de reseña que mandaste vos', at: msOf(b.reviewWaAt), state: 'ok' });
  if (b.clientConfirmedAt) out.push({ channel: 'whatsapp', text: 'Respondió que viene', at: msOf(b.clientConfirmedAt), state: 'seen' });
  return out.sort((x, y) => x.at - y.at);
}

/** En una línea: "Avisado por WhatsApp y email" */
export function noticeSummary(b: Booking): { text: string; cls: string; bad: boolean } | null {
  const list = noticesOf(b);
  if (!list.length) return null;
  if (b.clientConfirmedAt && b.status === 'CONFIRMED') return { text: 'Confirmó por WhatsApp', cls: 'text-emerald-700', bad: false };
  const ok = list.filter((n) => n.state !== 'bad'), bad = list.filter((n) => n.state === 'bad');
  if (!ok.length) return { text: bad[bad.length - 1].text.startsWith('Recordatorio') && bad[bad.length - 1].channel === 'whatsapp' ? 'No le llegó el WhatsApp' : 'No le llegó el email', cls: 'text-red-700', bad: true };
  const wa = ok.some((n) => n.channel === 'whatsapp'), em = ok.some((n) => n.channel === 'email');
  return { text: `${ok.some((n) => /^Recordatorio/.test(n.text)) ? 'Recordado' : 'Avisado'} por ${wa && em ? 'WhatsApp y email' : wa ? 'WhatsApp' : 'email'}`, cls: 'text-emerald-700', bad: false };
}

const whenOf = (ms: number) => {
  if (!ms) return '';
  const { dateKey, min } = localNow(ms), today = localNow().dateKey;
  return `${dateKey === today ? 'hoy' : dateKey === addDays(today, -1) ? 'ayer' : dayLabel(dateKey, true).toLowerCase()} ${hhmm(min)}`;
};

function Line({ n, who }: { n: Notice; who?: string }) {
  const Icon = n.state === 'bad' ? AlertTriangle : n.state === 'seen' ? CheckCheck : Check;
  const Ch = n.channel === 'email' ? Mail : MessageCircle;
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Ch className="w-5 h-5 mt-0.5 text-slate-400 shrink-0" aria-hidden />
      <span className="flex-1 min-w-0">
        {who && <span className="block text-medio font-semibold text-slate-900 truncate">{who}</span>}
        <span className={`block text-cuerpo ${n.state === 'bad' ? 'text-red-700 font-semibold' : 'text-slate-700'}`}>{n.text}</span>
        <span className="block text-chico text-slate-500">{n.channel === 'email' ? 'Email' : 'WhatsApp'}{n.at ? `, ${whenOf(n.at)}` : ''}</span>
      </span>
      <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${n.state === 'bad' ? 'text-red-600' : 'text-emerald-600'}`} aria-label={n.state === 'bad' ? 'No llegó' : 'Enviado'} />
    </li>
  );
}

/** Los avisos de un turno, en su detalle */
export function BookingNotices({ b }: { b: Booking }) {
  const list = noticesOf(b);
  return list.length
    ? <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 px-3.5">{list.map((n, i) => <Line key={i} n={n} />)}</ul>
    : <p className="text-cuerpo text-slate-500">{b.customerEmail ? 'Todavía no salió ninguno.' : 'Todavía no salió ninguno. No dejó email: por ahí no le llegan avisos.'}</p>;
}

/** Cómo vienen funcionando los avisos: los de la última semana, con lo que falló primero. */
export function NoticesStatus({ storeId, limit = 8 }: { storeId: string; limit?: number }) {
  const today = localNow().dateKey;
  const [list, setList] = useState<Booking[] | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => { fetchBookingsRange(storeId, addDays(today, -7), addDays(today, 30)).then(setList).catch(() => setList([])); }, [storeId, today]);
  const rows = useMemo(() => {
    const since = Date.now() - 7 * 86400000;
    return (list || []).flatMap((b) => noticesOf(b).map((n) => ({ n, b }))).filter((x) => (x.n.at ? x.n.at >= since : x.b.dateKey <= addDays(today, 2)))
      .sort((x, y) => y.n.at - x.n.at);
  }, [list, today]);
  if (!list) return <p className="text-cuerpo text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</p>;
  const ok = rows.filter((x) => x.n.state !== 'bad'), bad = rows.length - ok.length;
  const tile = (ch: Notice['channel'], name: string) => {
    const l = ok.filter((x) => x.n.channel === ch);
    return (
      <div className="rounded-2xl bg-slate-50 px-4 py-3">
        <p className="text-cuerpo text-slate-600 flex items-center gap-2"><span className={`w-2.5 h-2.5 rounded-full ${l.length ? 'bg-emerald-500' : 'bg-slate-300'}`} /> {name}</p>
        <p className="text-grande font-bold text-slate-900">{l.length === 1 ? '1 enviado' : l.length ? `${l.length} enviados` : 'Ninguno todavía'}</p>
        <p className="text-chico text-slate-500">{l.length ? `El último, ${whenOf(l[0].n.at)}` : 'En los últimos 7 días'}</p>
      </div>
    );
  };
  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-2">{tile('whatsapp', 'WhatsApp')}{tile('email', 'Email')}</div>
      {bad > 0 && <p className="rounded-xl bg-amber-50 text-amber-900 text-cuerpo px-3.5 py-3"><b>{bad === 1 ? '1 aviso no llegó.' : `${bad} avisos no llegaron.`}</b> Están marcados en rojo: escribiles vos por WhatsApp.</p>}
      {rows.length > 0 ? (
        <ul className="divide-y divide-slate-100">{[...rows].sort((x, y) => Number(y.n.state === 'bad') - Number(x.n.state === 'bad')).slice(0, all ? 200 : limit).map((x, i) => <Line key={i} n={x.n} who={x.b.customerName || 'Cliente'} />)}</ul>
      ) : <p className="text-cuerpo text-slate-500">Cuando un cliente reserve, acá vas a ver cada aviso que le mandamos.</p>}
      {!all && rows.length > limit && <button onClick={() => setAll(true)} className="h-11 text-cuerpo font-semibold text-rose-700">Ver los {rows.length}</button>}
    </div>
  );
}

export function NoticesSheet({ storeId, onClose }: { storeId: string; onClose: () => void }) {
  return <Modal title="Avisos a tus clientes" onClose={onClose}><NoticesStatus storeId={storeId} limit={30} /></Modal>;
}
