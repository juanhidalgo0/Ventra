import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../ui/Page';
import toast from 'react-hot-toast';
import { Search, Users, Phone, MessageCircle, CalendarDays, AlertTriangle, StickyNote, Repeat, Check } from 'lucide-react';
import { loadStoreConfig } from '../../services/onlineStore';
import { markComebackSent, markBirthGreeted } from '../../services/agendaPro';
import { BirthField, birthdayLabel, DuplicatesBanner } from './ClientTools';
import { FichaPanel } from './ClientFicha';
import { ChannelStats } from './ChannelInsights';
import { openExternal } from '../subscription/SubscriptionPanel';
import { publicStoreUrl } from '../../utils/storeLinks';
import { useOnlineOrders, startOnlineOrdersSync } from '../../services/onlineStoreOrders';
import {
  subscribeClients, noShowsOf, forgiveNoShows, rebuildClients, fetchClientBookings, saveClientNote, localNow, dayLabel, hhmm, waPhone, nextOf,
  comebackDue, atRisk, comebackText, missYouText, deepBookingLink, daysSince,
  awayDays, compareClients, type ClientOrder,
  birthdayIn, birthdaySoon, birthdayText, isNewClient, welcomeText,
  type AgendaClient, type Booking,
} from '../../services/agenda';
import { usePlanStore, isAgendaOnly } from '../../stores/planStore';
import { useOwnerMobile } from '../../utils/ownerMobile';
import { ScreenHeader, money } from '../mobile/ui';
import { Modal, STATUS, label } from './agendaUi';

type Filter = 'ALL' | 'AWAY' | 'NEXT' | 'NO_SHOW' | 'DUE' | 'RISK' | 'NEW' | 'BIRTH';

// Números argentinos en cualquier formato (0, 15, +54 9…): ver waPhone en agendaCore
const waLink = (phone: string, text: string) => `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}`;
const ORDERS: [ClientOrder, string][] = [['recent', 'Los más recientes'], ['away', 'Hace más que no vienen'], ['misses', 'Los que más faltan'], ['visits', 'Los que más vienen'], ['spent', 'Los que más gastaron']];
const AWAY = [30, 60, 90, 180];
const ago = (n: number) => (n === 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`);

/**
 * Clientes de la agenda: se arman solos con los turnos (por teléfono, o por nombre si no
 * dejaron teléfono). Visitas, faltas, cuánto gastó, próximo turno y una nota del dueño.
 */
export default function AgendaClientsScreen() {
  const mobile = useOwnerMobile().active;
  const agendaOnly = usePlanStore((s) => isAgendaOnly(s.features));
  const { storeId } = useOnlineOrders();
  const [clients, setClients] = useState<AgendaClient[] | null>(null);
  const [q, setQ] = useState('');
  // ?ver=due|away|no_show y ?dias=60: links del resumen del lunes
  const [params] = useSearchParams();
  const asked = (params.get('ver') || '').toUpperCase();
  const [filter, setFilter] = useState<Filter>(['DUE', 'AWAY', 'NO_SHOW'].includes(asked) ? (asked as Filter) : 'ALL');
  const [order, setOrder] = useState<ClientOrder>('recent');
  const [minAway, setMinAway] = useState(AWAY.includes(Number(params.get('dias'))) ? Number(params.get('dias')) : 30);
  const [open, setOpen] = useState<AgendaClient | null>(null);
  // Para los links de "te toca" (su servicio y su barbero de siempre, si sigue atendiendo)
  const [store, setStore] = useState<{ slug?: string; staffIds: string[]; services: string[] }>({ staffIds: [], services: [] });
  useEffect(() => {
    if (!storeId) return;
    loadStoreConfig(storeId).then((c: any) => setStore({ slug: c?.subdomain, staffIds: (c?.agenda?.staff || []).filter((x: any) => x.active !== false).map((x: any) => x.id), services: (c?.agenda?.services || []).filter((x: any) => x.active !== false).map((x: any) => x.id) })).catch(() => {});
  }, [storeId]);

  useEffect(() => { startOnlineOrdersSync(); }, []);
  useEffect(() => {
    if (!storeId) return;
    return subscribeClients(storeId, (list) => {
      setClients(list);
      // La lista nació después que la agenda: la primera vez se arma con los turnos guardados
      const flag = `agenda_clients_built:${storeId}`;
      if (!list.length && !localStorage.getItem(flag)) {
        localStorage.setItem(flag, '1');
        rebuildClients(storeId).catch((err) => { console.warn('[Agenda] No se pudieron armar los clientes', err); localStorage.removeItem(flag); });
      }
    }, () => setClients([]));
  }, [storeId]);

  const today = localNow().dateKey;
  const month = today.slice(0, 7);
  const all = clients || [];
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const digits = term.replace(/\D/g, '');
    const cmp = compareClients(filter === 'NO_SHOW' ? 'misses' : filter === 'AWAY' || filter === 'RISK' ? 'away' : filter === 'ALL' ? order : 'recent', today);
    return all
      .filter((c) => (c.visits || 0) + (c.noShows || 0) + (c.next ? 1 : 0) > 0 || c.note)
      .filter((c) => filter === 'ALL' || (filter === 'NEXT' ? !!nextOf(c, today) : filter === 'AWAY' ? (awayDays(c, today) ?? -1) >= minAway : filter === 'DUE' ? comebackDue(c, today) && !!c.phone : filter === 'RISK' ? atRisk(c, today) && !!c.phone : filter === 'NEW' ? isNewClient(c, today) : filter === 'BIRTH' ? birthdaySoon(c, today) : noShowsOf(c) > 0))
      .filter((c) => !term || c.name.toLowerCase().includes(term) || (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits)))
      .sort((a, b) => (filter === 'BIRTH' ? (birthdayIn(a.birth, today)?.days ?? 0) - (birthdayIn(b.birth, today)?.days ?? 0) : 0) || cmp(a, b));
  }, [all, q, filter, today, order, minAway]);
  const fresh = all.filter((c) => c.firstDate?.startsWith(month)).length;
  const withNext = all.filter((c) => !!nextOf(c, today)).length;
  const due = all.filter((c) => comebackDue(c, today) && c.phone).length;
  const risk = all.filter((c) => atRisk(c, today) && c.phone).length;
  const fresh30 = all.filter((c) => isNewClient(c, today)).length;
  const missed = all.filter((c) => noShowsOf(c) > 0).length;
  const births = all.filter((c) => birthdaySoon(c, today)).length;
  const businessName = localStorage.getItem('gd_store_name') || '';
  const linkFor = (c: AgendaClient) => deepBookingLink(publicStoreUrl(store.slug, 'turnos'), {
    staffId: c.lastStaffId && store.staffIds.includes(c.lastStaffId) ? c.lastStaffId : null,
    serviceId: c.lastServiceId && store.services.includes(c.lastServiceId) ? c.lastServiceId : null,
  });
  const sendComeback = (c: AgendaClient, kind: 'due' | 'risk' | 'new' | 'birth') => {
    if (kind === 'new' || kind === 'birth') {
      const b = birthdayIn(c.birth, today);
      openExternal(`https://wa.me/${waPhone(c.phone)}?text=${encodeURIComponent(kind === 'new' ? welcomeText(c, businessName, linkFor(c)) : birthdayText(c, businessName, linkFor(c), b?.days ?? 0))}`);
      if (kind === 'birth' && b && storeId) markBirthGreeted(storeId, c, b.date.slice(0, 4)).catch(() => {});
      return;
    }
    const text = kind === 'due' ? comebackText(c, businessName, linkFor(c), today) : missYouText(c, businessName, linkFor(c));
    openExternal(`https://wa.me/${waPhone(c.phone)}?text=${encodeURIComponent(text)}`);
    if (storeId) markComebackSent(storeId, c).catch(() => {});
  };

  const byMiss = filter === 'NO_SHOW' || (filter === 'ALL' && order === 'misses');
  const subtitle = clients === null ? 'Cargando…' : `${all.length} cliente${all.length === 1 ? '' : 's'}${fresh ? ` · ${fresh} nuevo${fresh === 1 ? '' : 's'} este mes` : ''}`;

  const body = !storeId ? (
    <p className="p-10 text-center text-medio text-slate-500">Primero armá tu página de turnos en Agenda.</p>
  ) : (
    <div className={`${mobile ? 'px-4 py-4 pb-24' : 'p-6 ancho-pagina w-full mx-auto'} space-y-3`}>
      <div className="flex items-center gap-2 h-12 px-3.5 rounded-2xl bg-white border border-slate-200 focus-within:border-rose-500">
        <Search className="w-4.5 h-4.5 text-slate-400 shrink-0" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o teléfono" className="flex-1 min-w-0 bg-transparent text-medio outline-none" />
      </div>
      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
        {([['ALL', 'Todos'], ['DUE', `Les toca volver${due ? ` (${due})` : ''}`], ['AWAY', 'Hace rato que no vienen'], ['NO_SHOW', `Faltaron${missed ? ` (${missed})` : ''}`], ['RISK', `En riesgo${risk ? ` (${risk})` : ''}`], ['NEW', `Nuevos${fresh30 ? ` (${fresh30})` : ''}`], ['BIRTH', `Cumpleaños${births ? ` (${births})` : ''}`], ['NEXT', `Con turno${withNext ? ` (${withNext})` : ''}`]] as const).map(([id, text]) => (
          <button key={id} onClick={() => setFilter(id)} className={`h-9 px-3.5 rounded-full text-cuerpo font-semibold border shrink-0 ${filter === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{text}</button>
        ))}
      </div>

      {filter === 'ALL' && all.length > 1 && (
        <label className="flex items-center gap-2 px-1 text-cuerpo text-slate-600">Ordenar por
          <select value={order} onChange={(e) => setOrder(e.target.value as ClientOrder)} className="h-11 flex-1 sm:flex-none min-w-0 px-3 rounded-xl bg-white border border-slate-200 text-cuerpo font-semibold text-slate-900">
            {ORDERS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
          </select>
        </label>
      )}
      {filter === 'AWAY' && (
        <div role="radiogroup" aria-label="Hace cuánto no vienen" className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 max-w-md">
          {AWAY.map((n) => <button key={n} role="radio" aria-checked={minAway === n} onClick={() => setMinAway(n)} className={`h-11 rounded-lg text-cuerpo font-semibold ${minAway === n ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>{n === 180 ? '6 meses' : `${n} días`}</button>)}
        </div>
      )}
      {filter === 'AWAY' && <p className="px-1 text-chico text-slate-500">{shown.length ? `${shown.length === 1 ? '1 cliente no viene' : `${shown.length} clientes no vienen`} hace ${minAway === 180 ? '6 meses' : `${minAway} días`} o más y no ${shown.length === 1 ? 'tiene' : 'tienen'} turno. Arriba, el que hace más. ` : ''}Cuenta los turnos que marcaste como atendidos o cobrados.</p>}
      {filter === 'NO_SHOW' && missed > 0 && <p className="px-1 text-chico text-slate-500">Arriba, los que más faltaron. Cuenta los turnos que marcaste como “No vino”; las faltas que perdonaste no suman.</p>}
      {filter === 'ALL' && !q && <DuplicatesBanner storeId={storeId} clients={all} />}
      {filter === 'ALL' && !q && order === 'recent' && <ChannelStats storeId={storeId} />}
      {filter === 'DUE' && <p className="px-1 text-chico text-slate-500">Clientes a los que, por cada cuánto vienen, ya les toca volver y no tienen turno. Mandales el link con su servicio y su barbero de siempre.</p>}
      {filter === 'RISK' && <p className="px-1 text-chico text-slate-500">Venían seguido y hace rato que no vienen (60 días o el doble de lo que tardaban). Un mensaje a tiempo los recupera.</p>}
      {filter === 'NEW' && <p className="px-1 text-chico text-slate-500">Sacaron su primer turno en los últimos 30 días. Un mensaje después de la primera visita ayuda a que vuelvan.</p>}
      {filter === 'BIRTH' && <p className="px-1 text-chico text-slate-500">Cumplen en los próximos 30 días. Al que ya saludaste no te lo volvemos a mostrar hasta el año que viene.</p>}
      <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
        {clients === null ? (
          <p className="px-4 py-10 text-center text-cuerpo text-slate-400">Cargando…</p>
        ) : shown.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <Users className="w-9 h-9 text-slate-300 mx-auto" />
            <p className="mt-2 text-cuerpo text-slate-500">{filter === 'AWAY' && !q ? 'Nadie lleva tanto tiempo sin venir.' : filter === 'NO_SHOW' && !q ? 'Nadie faltó. ¡Bien ahí!' : filter === 'DUE' ? 'Hoy no le toca volver a nadie. Se arma solo con cada cuánto viene cada cliente.' : filter === 'RISK' ? 'Ningún cliente habitual dejó de venir. ¡Bien ahí!' : filter === 'NEW' ? 'No hubo clientes nuevos en los últimos 30 días.' : filter === 'BIRTH' ? (all.some((c) => c.birth) ? 'Nadie cumple en los próximos 30 días.' : 'Todavía no tenés cumpleaños cargados. Podés pedir la fecha al reservar, en Reservas y señas, o cargarla en la ficha de cada cliente.') : all.length ? 'Ningún cliente coincide con la búsqueda.' : 'Tus clientes aparecen acá solos a medida que reservan o cargás turnos.'}</p>
          </div>
        ) : (filter === 'AWAY' || filter === 'DUE' || filter === 'RISK' || filter === 'NEW' || filter === 'BIRTH') ? shown.map((c) => (
          <div key={c.key} className="flex items-center gap-3 px-4 py-3">
            <button onClick={() => setOpen(c)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
              <span className="w-10 h-10 rounded-full bg-rose-50 text-rose-700 flex items-center justify-center text-medio font-bold shrink-0">{(c.name || '?')[0].toUpperCase()}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-medio font-semibold text-slate-900 truncate">{c.name || 'Sin nombre'}</span>
                <span className="block text-chico text-slate-500 truncate">
                  {filter === 'BIRTH' ? birthdayLabel(c, today) : c.lastVisit ? `Vino ${ago(daysSince(c.lastVisit, today))}` : filter === 'NEW' ? (nextOf(c, today) ? `Viene ${dayLabel(nextOf(c, today)!.dateKey, true).toLowerCase()} por primera vez` : 'Todavía no vino') : ''}{filter !== 'BIRTH' && c.rhythmDays ? ` · suele venir cada ${c.rhythmDays} días` : ''}{filter !== 'BIRTH' && c.lastStaffName ? ` · con ${c.lastStaffName.split(' ')[0]}` : ''}
                </span>
              </span>
            </button>
            {!!c.phone && <button onClick={() => sendComeback(c, filter === 'DUE' ? 'due' : filter === 'NEW' ? 'new' : filter === 'BIRTH' ? 'birth' : 'risk')} className="h-10 px-3.5 rounded-xl bg-[#1FAF55] text-white text-cuerpo font-semibold flex items-center gap-1.5 shrink-0"><MessageCircle className="w-4 h-4" /> {filter === 'BIRTH' ? 'Saludar' : filter === 'NEW' || filter === 'AWAY' ? 'Escribirle' : 'Avisar'}</button>}
          </div>
        )) : shown.map((c) => (
          <button key={c.key} onClick={() => setOpen(c)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 active:bg-slate-50">
            <span className="w-10 h-10 rounded-full bg-rose-50 text-rose-700 flex items-center justify-center text-medio font-bold shrink-0">{(c.name || '?')[0].toUpperCase()}</span>
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-1.5">
                <span className="text-medio font-semibold text-slate-900 truncate">{c.name || 'Sin nombre'}</span>
                {c.note && <StickyNote className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
              </span>
              <span className="block text-chico text-slate-500 truncate">
                {/* Mirando las faltas, van primero: en el celular el final del renglón se corta */}
                {byMiss && noShowsOf(c) > 0 && <span className="text-red-600 font-medium">Faltó a {noShowsOf(c)} de {noShowsOf(c) + (c.visits || 0)} · </span>}
                {nextOf(c, today)
                  ? <span className="text-emerald-700 font-medium">Próximo: {dayLabel(nextOf(c, today)!.dateKey, true)} {hhmm(nextOf(c, today)!.startMin)}</span>
                  : `${c.visits || 0} visita${c.visits === 1 ? '' : 's'}${c.lastVisit ? ` · vino ${ago(daysSince(c.lastVisit, today))}` : ''}`}
                {!byMiss && noShowsOf(c) > 0 && <span className="text-red-600">{noShowsOf(c) >= 2 ? ` · falta seguido (${noShowsOf(c)})` : ' · faltó 1 vez'}</span>}
              </span>
            </span>
            {(c.spent || 0) > 0 && <span className="text-cuerpo font-semibold text-slate-700 tabular-nums shrink-0">{money(c.spent)}</span>}
          </button>
        ))}
      </div>
      {open && storeId && <ClientDetail storeId={storeId} client={all.find((c) => c.key === open.key) || open} onClose={() => setOpen(null)} />}
    </div>
  );

  if (mobile) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <ScreenHeader back={!agendaOnly} title="Clientes" subtitle={subtitle} />
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{body}</div>
      </div>
    );
  }
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50">
      <div className="ancho-pagina w-full mx-auto px-6 pt-6">
        <PageHeader eyebrow="Agenda" title="Clientes" description={subtitle} />
      </div>
      {body}
    </div>
  );
}

function ClientDetail({ storeId, client: c, onClose }: { storeId: string; client: AgendaClient; onClose: () => void }) {
  const navigate = useNavigate();
  const [history, setHistory] = useState<Booking[] | null>(null);
  const [note, setNote] = useState(c.note || '');
  const [saving, setSaving] = useState(false);
  const today = localNow().dateKey;
  const businessName = localStorage.getItem('gd_store_name') || '';

  useEffect(() => {
    fetchClientBookings(storeId, c.key, c.name).then(setHistory).catch(() => setHistory([]));
  }, [storeId, c.key, c.name, c.visits, c.noShows, c.next?.dateKey]);

  const saveNote = async () => {
    setSaving(true);
    try { await saveClientNote(storeId, c, note); toast.success('Nota guardada'); } catch { toast.error('No se pudo guardar la nota'); } finally { setSaving(false); }
  };
  const hello = `Hola ${c.name.split(' ')[0]}!${businessName ? ` Te escribimos de *${businessName}*.` : ''} `;

  return (
    <Modal title={c.name || 'Cliente'} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {[['Visitas', String(c.visits || 0)], ['Faltas', String(c.noShows || 0)], ['Gastó', money(c.spent || 0)]].map(([t, v]) => (
            <div key={t} className="rounded-2xl bg-slate-50 px-3 py-3 text-center">
              <p className="text-grande font-bold text-slate-900 tabular-nums truncate">{v}</p>
              <p className="text-chico font-medium text-slate-500">{t}</p>
            </div>
          ))}
        </div>

        {c.rhythmDays ? (
          <p className="flex items-start gap-2 rounded-xl bg-slate-50 text-slate-700 text-cuerpo px-3 py-2.5"><Repeat className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
            <span>Suele venir cada <b>{c.rhythmDays} días</b>{c.lastStaffName ? `, con ${c.lastStaffName}` : ''}.{c.dueDate && !nextOf(c, today) ? <> Le toca volver {c.dueDate <= today ? 'desde el' : 'el'} <b>{dayLabel(c.dueDate, true).toLowerCase()}</b>.</> : ''}{c.dueNotifiedFor && c.dueNotifiedFor === c.dueDate ? <span className="text-emerald-700"> <Check className="inline w-3.5 h-3.5" /> Ya le avisaste.</span> : ''}</span>
          </p>
        ) : null}
        {noShowsOf(c) > 0 && (
          <div className="rounded-xl bg-red-50 text-red-900 text-cuerpo px-3.5 py-3">
            <p className="flex items-start gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {noShowsOf(c) === 1 ? 'Faltó 1 vez.' : `Faltó ${noShowsOf(c)} veces: conviene confirmarle el turno el día anterior.`}</p>
            <div className="mt-1 flex flex-wrap gap-x-4">
              <button onClick={() => navigate('/agenda/reservas')} className="h-11 font-semibold text-red-800 underline underline-offset-2">Pedirles seña a los que faltan</button>
              <button onClick={async () => { try { await forgiveNoShows(storeId, c); toast.success('Faltas perdonadas'); } catch { toast.error('No se pudo guardar'); } }} className="h-11 font-semibold text-red-800 underline underline-offset-2">Perdonarle las faltas</button>
            </div>
          </div>
        )}

        {c.phone && (
          <div className="grid grid-cols-2 gap-2">
            <a href={waLink(c.phone, hello)} target="_blank" rel="noopener" className="h-11 rounded-xl bg-[#1FAF55] text-white text-cuerpo font-semibold flex items-center justify-center gap-1.5"><MessageCircle className="w-4 h-4" /> WhatsApp</a>
            <a href={`tel:${c.phone}`} className="h-11 rounded-xl bg-slate-100 text-slate-700 text-cuerpo font-semibold flex items-center justify-center gap-1.5"><Phone className="w-4 h-4" /> {c.phone}</a>
          </div>
        )}

        <BirthField key={c.birth || ''} storeId={storeId} client={c} />

        <FichaPanel storeId={storeId} clientKey={c.key} byName={businessName || 'El dueño'} />

        <div>
          <label className={label}>Nota (solo la ves vos)</label>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} placeholder="Ej.: prefiere a Mía, alérgica a la tintura X"
            className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-medio outline-none focus:border-rose-500 focus:bg-white resize-none" />
          {note !== (c.note || '') && (
            <button disabled={saving} onClick={saveNote} className="mt-2 h-10 px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">{saving ? 'Guardando…' : 'Guardar nota'}</button>
          )}
        </div>

        <div>
          <p className={label}>Turnos</p>
          <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {history === null ? <p className="px-3 py-6 text-center text-cuerpo text-slate-400">Cargando…</p>
              : history.length === 0 ? <p className="px-3 py-6 text-center text-cuerpo text-slate-400">Sin turnos.</p>
              : history.map((b) => {
                const st = b.payment ? { label: `Cobrado ${money(b.payment.amount)}`, cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' } : STATUS[b.status];
                return (
                  <div key={b.id} className="flex items-center gap-3 px-3 py-2.5">
                    <CalendarDays className={`w-4 h-4 shrink-0 ${b.dateKey >= today && (b.status === 'PENDING' || b.status === 'CONFIRMED') ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-cuerpo font-semibold text-slate-800 truncate">{b.serviceName}{b.staffName ? ` · ${b.staffName}` : ''}</span>
                      <span className="block text-chico text-slate-500">{dayLabel(b.dateKey, true)} · {hhmm(b.startMin)}</span>
                    </span>
                    <span className={`text-nota font-semibold px-2 py-1 rounded-full ring-1 ring-inset shrink-0 ${st.cls}`}>{st.label}</span>
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
