import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Ban, CalendarPlus, Check, Gift, ListChecks, Trash2, Undo2, UserX, Wallet, X, type LucideIcon } from 'lucide-react';
import { PageHeader } from '../ui/Page';
import { useOnlineOrders, startOnlineOrdersSync } from '../../services/onlineStoreOrders';
import { dayLabel, hhmm, localNow, type AgendaMove } from '../../services/agenda';
import { subscribeMoves } from '../../services/agendaPro';
import { useOwnerMobile } from '../../utils/ownerMobile';
import { ScreenHeader, money } from '../mobile/ui';

/**
 * Movimientos de los turnos: quién reservó, cambió, canceló o cobró, y cuándo. Los anota la nube con el usuario que hizo
 * cada cambio (firebase/functions/agenda-log.js): desde la app no se pueden tocar. Solo los ve el dueño.
 */
const LOOK: Record<AgendaMove['type'], { word: string; icon: LucideIcon; cls: string; group: Group }> = {
  created: { word: 'Reservó', icon: CalendarPlus, cls: 'bg-emerald-50 text-emerald-700', group: 'new' },
  confirmed: { word: 'Confirmó', icon: Check, cls: 'bg-emerald-50 text-emerald-700', group: 'new' },
  moved: { word: 'Cambió', icon: ArrowRight, cls: 'bg-sky-50 text-sky-700', group: 'moved' },
  restored: { word: 'Volvió a dar', icon: Undo2, cls: 'bg-sky-50 text-sky-700', group: 'moved' },
  cancelled: { word: 'Canceló', icon: X, cls: 'bg-red-50 text-red-700', group: 'off' },
  deleted: { word: 'Borró', icon: Trash2, cls: 'bg-red-50 text-red-700', group: 'off' },
  noshow: { word: 'Marcó que faltó', icon: UserX, cls: 'bg-red-50 text-red-700', group: 'off' },
  done: { word: 'Marcó atendido', icon: Check, cls: 'bg-slate-100 text-slate-700', group: 'pay' },
  paid: { word: 'Cobró', icon: Wallet, cls: 'bg-amber-50 text-amber-800', group: 'pay' },
  unpaid: { word: 'Deshizo el cobro', icon: Undo2, cls: 'bg-red-50 text-red-700', group: 'pay' },
  payfix: { word: 'Corrigió el cobro', icon: Wallet, cls: 'bg-amber-50 text-amber-800', group: 'pay' },
  bonus: { word: 'Regaló un punto', icon: Gift, cls: 'bg-amber-50 text-amber-800', group: 'pay' },
  unbonus: { word: 'Quitó un punto regalado', icon: Undo2, cls: 'bg-red-50 text-red-700', group: 'pay' },
  block: { word: 'Bloqueó', icon: Ban, cls: 'bg-slate-100 text-slate-700', group: 'block' },
  unblock: { word: 'Sacó el bloqueo', icon: Undo2, cls: 'bg-slate-100 text-slate-700', group: 'block' },
};
/** El cambio de precio o de propina llega como "payfix" con `what` (así también lo muestran las apps sin actualizar). Un tipo que esta versión no conoce no se muestra. */
const lookOf = (m: AgendaMove) => { const l = LOOK[m.type]; return l && m.what ? { ...l, word: m.what === 'tip' ? 'Cambió la propina' : 'Cambió el precio' } : l; };
type Group = 'new' | 'moved' | 'off' | 'pay' | 'block';
const FILTERS: ['all' | Group, string][] = [['all', 'Todos'], ['new', 'Reservas'], ['moved', 'Cambios'], ['off', 'Cancelados y faltas'], ['pay', 'Cobros y puntos'], ['block', 'Bloqueos']];
const PAGE = 100;

const whoText = (m: AgendaMove) => (m.by === 'client' ? 'El cliente' : m.by === 'staff' ? m.byName || 'Un profesional' : m.by === 'owner' ? 'La cuenta del local' : m.by === 'system' ? 'Ventra' : 'Desde la app');
/** "de hoy 09:30", "de mañana 10:00", "del mié 30/12 10:00" · a: "a mañana", "al mié 30/12" */
const slotDe = (s: { dateKey: string; startMin: number }, prep: 'de' | 'a' = 'de') => { const t = slot(s); return `${prep}${/^(hoy|mañana)/.test(t) ? ' ' : 'l '}${t}`; };
const slot = (s: { dateKey: string; startMin: number }) => `${dayLabel(s.dateKey, true).toLowerCase()} ${hhmm(s.startMin)}`;
const msOf = (m: AgendaMove) => (m.at?.toMillis ? m.at.toMillis() : Number(m.at) || 0);
const localDay = (ms: number) => new Date(ms - 3 * 3600000).toISOString();

/** Vacaciones: un bloqueo por día cargados juntos se muestran en un solo renglón */
function grouped(list: AgendaMove[]) {
  const out: (AgendaMove & { more: number })[] = [];
  for (const m of list) {
    const p = out[out.length - 1];
    if (p && m.type === p.type && (m.type === 'block' || m.type === 'unblock') && m.by === p.by && m.byName === p.byName && m.staffId === p.staffId && Math.abs(msOf(m) - msOf(p)) < 10000) { p.more++; continue; }
    out.push({ ...m, more: 0 });
  }
  return out;
}

export default function AgendaMovesScreen() {
  const mobile = useOwnerMobile().active;
  const navigate = useNavigate();
  const { storeId } = useOnlineOrders();
  const [list, setList] = useState<AgendaMove[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [max, setMax] = useState(PAGE);
  const [filter, setFilter] = useState<'all' | Group>('all');
  const [who, setWho] = useState('');
  useEffect(() => { startOnlineOrdersSync(); }, []);
  useEffect(() => { if (!storeId) return; setFailed(false); return subscribeMoves(storeId, max, setList, () => setFailed(true)); }, [storeId, max]);

  const people = useMemo(() => [...new Set((list || []).map(whoText))].sort(), [list]);
  const today = localNow().dateKey;
  const days = useMemo(() => {
    const by = new Map<string, ReturnType<typeof grouped>>();
    for (const m of grouped((list || []).filter((x) => LOOK[x.type] && (filter === 'all' || LOOK[x.type].group === filter) && (!who || whoText(x) === who)))) {
      const k = localDay(msOf(m)).slice(0, 10);
      by.set(k, [...(by.get(k) || []), m]);
    }
    return [...by];
  }, [list, filter, who]);

  const body = (
    <div className={`${mobile ? 'px-4 py-4 pb-24' : 'p-6 ancho-pagina w-full mx-auto'} space-y-4`}>
      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
        {FILTERS.map(([id, text]) => (
          <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)} className={`h-10 px-3.5 rounded-full text-cuerpo font-semibold border shrink-0 ${filter === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{text}</button>
        ))}
        {people.length > 1 && (
          <select aria-label="Quién lo hizo" value={who} onChange={(e) => setWho(e.target.value)} className="h-10 px-3 rounded-full bg-white border border-slate-200 text-cuerpo font-semibold text-slate-700 shrink-0">
            <option value="">Cualquiera</option>{people.map((p) => <option key={p}>{p}</option>)}
          </select>
        )}
      </div>
      {!storeId ? <p className="py-10 text-center text-medio text-slate-500">Primero armá tu página de turnos en Agenda.</p>
        : failed ? <p className="py-10 text-center text-cuerpo text-slate-500">No se pudieron cargar los movimientos. Revisá la conexión y volvé a entrar.</p>
        : list === null ? <p className="py-10 text-center text-cuerpo text-slate-400">Cargando…</p>
        : days.length === 0 ? (
          <div className="py-10 text-center">
            <ListChecks className="w-9 h-9 text-slate-300 mx-auto" />
            <p className="mt-2 text-cuerpo text-slate-500">{list.length ? 'No hay movimientos de ese tipo entre los últimos.' : 'Desde ahora, cada turno que se reserve, cambie, cancele o cobre queda anotado acá.'}</p>
          </div>
        ) : days.map(([day, moves]) => (
          <section key={day}>
            <h2 className="px-1 mb-2 text-cuerpo font-bold text-slate-900">{day === today ? 'Hoy' : dayLabel(day)}</h2>
            <ul className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
              {moves.map((m) => {
                const L = lookOf(m), Icon = L.icon, turn = m.kind === 'booking';
                const what = turn ? [m.customerName || 'Sin nombre', m.serviceName].filter(Boolean).join(', ') : [m.staffName || 'Todo el local', m.reason].filter(Boolean).join(', ');
                const row = (
                  <>
                    <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${L.cls}`}><Icon className="w-4.5 h-4.5" /></span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-medio text-slate-900"><b>{whoText(m)}</b> {L.word.toLowerCase()}{m.type === 'paid' ? ` ${money(m.amount || 0)}${m.method ? ` en ${m.method.toLowerCase()}` : ''}` : m.type === 'unpaid' ? ` de ${money(m.amount || 0)}` : ''}{m.via === 'whatsapp' ? ' por WhatsApp' : ''}</span>
                      <span className="block text-cuerpo text-slate-600">{what}</span>
                      <span className="block text-chico text-slate-500">
                        {m.type === 'moved' && m.from ? <>{slotDe(m.from).replace(/^d/, 'D')}{m.from.staffName !== m.staffName ? ` con ${m.from.staffName}` : ''} <b className="text-slate-700">{slotDe(m, 'a')}{m.from.staffName !== m.staffName ? ` con ${m.staffName}` : ''}</b></>
                          : m.type === 'payfix' && !m.what ? `Antes: ${money(m.was || 0)} ${m.wasMethod || ''}. Ahora: ${money(m.amount || 0)} ${m.method || ''}`
                          : m.type === 'payfix' ? `Antes: ${money(m.was || 0)}. Ahora: ${money(m.amount || 0)}`
                          : <>{turn ? 'Turno' : 'Horario'} {slotDe(m)}{turn && m.staffName ? ` con ${m.staffName}` : ''}{m.more ? ` y ${m.more} día${m.more === 1 ? '' : 's'} más` : ''}</>}
                      </span>
                    </span>
                    <span className="text-chico text-slate-500 tabular-nums shrink-0">{localDay(msOf(m)).slice(11, 16)}</span>
                  </>
                );
                const cls = 'w-full flex items-start gap-3 px-4 py-3 text-left';
                return <li key={m.id}>{turn && m.type !== 'deleted' ? <button onClick={() => navigate(`/agenda?turno=${encodeURIComponent(m.bookingId)}`)} className={`${cls} hover:bg-slate-50 active:bg-slate-50`}>{row}</button> : <div className={cls}>{row}</div>}</li>;
              })}
            </ul>
          </section>
        ))}
      {!!list && list.length >= max && <button onClick={() => setMax((n) => n + PAGE)} className="ag-press w-full h-11 rounded-xl bg-white border border-slate-200 text-cuerpo font-semibold text-slate-700">Ver más</button>}
      {!!list?.length && <p className="px-1 text-chico text-slate-500">Se guardan los últimos 6 meses.</p>}
    </div>
  );
  if (mobile) return <div className="flex-1 min-h-0 flex flex-col"><ScreenHeader back title="Movimientos" subtitle="Quién tocó cada turno" /><div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{body}</div></div>;
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50">
      <div className="ancho-pagina w-full mx-auto px-6 pt-6"><PageHeader eyebrow="Agenda" title="Movimientos" description="Quién reservó, cambió, canceló o cobró cada turno" /></div>
      {body}
    </div>
  );
}
