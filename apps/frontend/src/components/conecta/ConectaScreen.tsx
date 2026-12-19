import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bot, ChevronDown, Inbox, Loader2, SlidersHorizontal, MessagesSquare, Search, Settings2, Users, UserRound, Instagram, Facebook, MessageCircle, Sparkles, CheckCircle2, CalendarDays, Crown, Megaphone, Clock, ShoppingBag, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { PREMIUM_URL } from '../../utils/voidControl';
import api from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { useOwnerAccess } from '../../utils/managerAccess';
import { openExternal } from '../../utils/externalLinks';
import type { Assignee, ChannelId, ConectaBackend, ConectaConfig, ConectaConv, QuickReply, WeekStats } from '../../services/conecta';
import { getBackend, currentActor, displayName, needsAnswer, rememberConectaOn, CHANNEL_LABEL } from '../../services/conecta';
import { Avatar, ChannelBadge, CHANNEL_STYLE, when } from './common';
import ConectaThread, { ContactCard } from './ConectaThread';

const ConectaSettings = lazy(() => import('./ConectaSettings'));
const ConectaContacts = lazy(() => import('./ConectaContacts'));
const ConectaPosts = lazy(() => import('./ConectaPosts'));

type Status = 'contestar' | 'abiertas' | 'cerradas';
type Who = 'todas' | 'mias' | 'sinasignar' | 'persona' | 'ia';
const STATUSES: { id: Status; label: string }[] = [
  { id: 'contestar', label: 'Por contestar' },
  { id: 'abiertas', label: 'Abiertas' },
  { id: 'cerradas', label: 'Cerradas' },
];
const WHO: { id: Who; label: string }[] = [
  { id: 'todas', label: 'Todas' },
  { id: 'mias', label: 'Solo mías' },
  { id: 'sinasignar', label: 'Sin asignar' },
  { id: 'persona', label: 'Esperan a una persona' },
  { id: 'ia', label: 'Las atiende la IA' },
];
const botActive = (c: ConectaConv) => !c.botOff && !(c.pausedUntil && c.pausedUntil > Date.now()) && !c.needsHuman;

function byStatus(c: ConectaConv, f: Status): boolean {
  if (f === 'cerradas') return c.status === 'closed';
  if (c.status === 'closed') return false;
  return f === 'contestar' ? needsAnswer(c) : true;
}
function byWho(c: ConectaConv, w: Who, me: string): boolean {
  if (w === 'mias') return c.assignee?.id === me;
  if (w === 'sinasignar') return !c.assignee;
  if (w === 'persona') return c.needsHuman;
  if (w === 'ia') return botActive(c);
  return true;
}

/**
 * Mensajes (Ventra Conecta): todas las charlas de Instagram y Facebook (y después WhatsApp) en un solo lugar,
 * con la IA que contesta sola y pasa a una persona lo que no sabe. Ver services/conecta.ts.
 */
export default function ConectaScreen() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const owner = useOwnerAccess();
  const user = useAuthStore((s) => s.user);
  const tab: 'charlas' | 'contactos' | 'publicaciones' | 'ajustes' = pathname.startsWith('/mensajes/contactos') ? 'contactos' : pathname.startsWith('/mensajes/publicaciones') && owner ? 'publicaciones' : pathname.startsWith('/mensajes/ajustes') && owner ? 'ajustes' : 'charlas';

  const [b, setB] = useState<ConectaBackend | null>(null);
  const [storeId, setStoreId] = useState('');
  const [config, setConfig] = useState<ConectaConfig | null | undefined>(undefined);
  const [error, setError] = useState('');
  // Todo Conecta es premium (firebase/functions/conecta/premium.js). null: la nube no lo informa (se deja usar)
  const [prem, setPrem] = useState<ConectaPremium | null | undefined>(undefined);
  const [trialBusy, setTrialBusy] = useState(false);
  const allowed = !!config?.allowed;
  useEffect(() => {
    if (!b || !storeId || !allowed) return;
    b.call<{ premium?: ConectaPremium | null }>(storeId, 'status').then((r) => setPrem(r?.premium ?? null)).catch(() => setPrem(null));
  }, [b, storeId, allowed]);
  const startTrial = async () => {
    if (!b) return;
    setTrialBusy(true);
    try { const r = await b.call<{ premium: ConectaPremium }>(storeId, 'premiumTrial'); setPrem(r.premium); toast.success('¡Listo! Tenés 7 días gratis'); }
    catch (e: any) { toast.error(e?.message || 'No se pudo'); }
    finally { setTrialBusy(false); }
  };

  useEffect(() => {
    let off = () => {};
    (async () => {
      const be = await getBackend();
      const id = await be.storeId();
      setB(be); setStoreId(id);
      off = be.config(id, (c) => { setConfig(c); rememberConectaOn(!!(c && c.allowed)); });
    })().catch((e) => { setError(e?.message || 'No se pudo abrir'); setConfig(null); });
    return () => off();
  }, []);

  if (config === undefined) return <div className="h-full grid place-items-center text-slate-400"><Loader2 className="w-7 h-7 animate-spin" /></div>;
  if (!b || !config || !config.allowed) return <Locked error={error} />;
  if (prem === undefined) return <div className="h-full grid place-items-center text-slate-400"><Loader2 className="w-7 h-7 animate-spin" /></div>;
  if (prem && !prem.on) return <PremiumLocked premium={prem} owner={owner} busy={trialBusy} onTrial={startTrial} />;
  const trialUntil = prem?.why === 'trial' ? prem.until : null;

  const me: Assignee = { id: currentActor().id, name: currentActor().name };
  const Tabs = (
    <div className="flex items-center gap-1 sm:gap-2 px-3 sm:px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 overflow-x-auto [scrollbar-width:none]">
      <h1 className="text-[18px] font-bold text-slate-900 dark:text-white mr-2 sm:mr-4 flex items-center gap-2 py-3 shrink-0"><span className="w-8 h-8 rounded-xl bg-emerald-600 text-white grid place-items-center"><MessagesSquare className="w-[18px] h-[18px]" /></span> <span className="hidden sm:inline">Ventra Conecta</span></h1>
      {[
        { id: 'charlas', label: 'Charlas', icon: Inbox, path: '/mensajes' },
        { id: 'contactos', label: 'Contactos', icon: Users, path: '/mensajes/contactos' },
        ...(owner ? [{ id: 'publicaciones', label: 'Publicaciones', icon: CalendarDays, path: '/mensajes/publicaciones' }, { id: 'ajustes', label: 'Ajustes', icon: Settings2, path: '/mensajes/ajustes' }] : []),
      ].map((t) => (
        <button key={t.id} onClick={() => navigate(t.path)}
          className={`relative h-14 px-2.5 sm:px-3 text-[14px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${tab === t.id ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}>
          <t.icon className="w-4 h-4 hidden sm:block" /> {t.label}
          {tab === t.id && <span className="absolute left-2 right-2 bottom-0 h-[3px] rounded-t-full bg-emerald-600" />}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col h-full min-h-0 w-full">
      {Tabs}
      {trialUntil && owner && (
        <div className="flex flex-wrap items-center gap-3 px-4 sm:px-5 py-2.5 border-b border-amber-200 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-900">
          <Crown className="w-4 h-4 text-amber-600 shrink-0" />
          <p className="flex-1 min-w-[220px] text-[13px] text-amber-900 dark:text-amber-200"><b>Función premium.</b> La tenés gratis hasta el {fday(trialUntil)}. Para seguir usándola, sumala por {pesos(prem!.price)} por mes.</p>
          <button onClick={() => openExternal(PREMIUM_URL)} className="h-8 px-3.5 rounded-xl bg-slate-900 text-white text-[12.5px] font-semibold">Sumarla</button>
        </div>
      )}
      <div className="flex-1 min-h-0">
        {tab === 'charlas' && <Inbox_ b={b} storeId={storeId} config={config} me={me} owner={owner} userRole={user?.role} />}
        <Suspense fallback={<div className="h-full grid place-items-center text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
          {tab === 'contactos' && <ConectaContacts b={b} storeId={storeId} onOpen={(id) => navigate(`/mensajes?c=${encodeURIComponent(id)}`)} />}
          {tab === 'publicaciones' && <ConectaPosts b={b} storeId={storeId} config={config} />}
          {tab === 'ajustes' && <ConectaSettings b={b} storeId={storeId} config={config} />}
        </Suspense>
      </div>
    </div>
  );
}

function Inbox_({ b, storeId, config, me, owner }: { b: ConectaBackend; storeId: string; config: ConectaConfig; me: Assignee; owner: boolean; userRole?: string }) {
  const { search } = useLocation();
  const [convs, setConvs] = useState<ConectaConv[] | null>(null);
  const [max, setMax] = useState(30);
  const [status, setStatus] = useState<Status>('contestar');
  const [who, setWho] = useState<Who>('todas');
  const [chFilter, setChFilter] = useState<ChannelId | null>(null);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(search).get('c'));
  const [showContact, setShowContact] = useState(true);
  // En pantallas más chicas la ficha se abre encima, tocando el nombre
  const [peek, setPeek] = useState(false);
  const [quick, setQuick] = useState<QuickReply[]>([]);
  const [team, setTeam] = useState<Assignee[]>([]);
  const [loadError, setLoadError] = useState('');

  useEffect(() => b.conversations(storeId, max, setConvs, (e) => setLoadError(e.message)), [b, storeId, max]);
  useEffect(() => b.quickReplies(storeId, setQuick), [b, storeId]);
  useEffect(() => {
    api.get('/users').then((r) => {
      const list = (r.data || []).filter((u: any) => u.isActive !== false).map((u: any) => ({ id: String(u.id), name: u.fullName || u.username }));
      setTeam(list.some((u: Assignee) => u.id === me.id) ? list : [me, ...list]);
    }).catch(() => setTeam([me]));
  }, [me.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Con "ver solo lo mío", cada empleado ve las suyas y las que no tienen a nadie
  const visible = useMemo(() => (convs || []).filter((c) => owner || config.team.seeAll !== false || !c.assignee || c.assignee.id === me.id), [convs, owner, config.team.seeAll, me.id]);
  const channelsOn = (Object.keys(config.channels) as ChannelId[]).filter((k) => config.channels[k]?.connected);
  // Lo que queda después de elegir canal y "quién": de ahí salen los números de cada pestaña
  const base = useMemo(() => visible.filter((c) => (!chFilter || c.channel === chFilter) && byWho(c, who, me.id)), [visible, chFilter, who, me.id]);
  const statusCount = useMemo(() => Object.fromEntries(STATUSES.map((f) => [f.id, base.filter((c) => byStatus(c, f.id)).length])) as Record<Status, number>, [base]);
  const pendingBy = (ch: ChannelId | null) => visible.filter((c) => (!ch || c.channel === ch) && needsAnswer(c)).length;
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return base
      .filter((c) => byStatus(c, status))
      .filter((c) => !t || displayName(c).toLowerCase().includes(t) || (c.username || '').toLowerCase().includes(t) || (c.last?.text || '').toLowerCase().includes(t));
  }, [base, status, q]);
  const open = visible.find((c) => c.id === openId) || null;

  return (
    <div className="flex h-full min-h-0">
      {/* Lista */}
      <div className={`${open ? 'hidden md:flex' : 'flex'} flex-col w-full md:w-[340px] xl:w-[380px] shrink-0 min-h-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900`}>
        <div className="px-3 pt-3 space-y-2.5">
          {/* Canal: Todos / Instagram / Facebook */}
          {channelsOn.length > 1 && (
            <div className="flex p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
              {[null, ...channelsOn].map((ch) => {
                const on = chFilter === ch;
                const n = pendingBy(ch);
                return (
                  <button key={ch || 'all'} onClick={() => setChFilter(ch)}
                    className={`flex-1 min-w-0 h-10 px-1.5 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-semibold transition-all ${on ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                    {ch ? <ChannelBadge ch={ch} size={20} /> : <Inbox className="w-[18px] h-[18px]" />}
                    <span className={ch ? 'md:hidden xl:inline' : ''}>{ch ? CHANNEL_LABEL[ch] : 'Todos'}</span>
                    {n > 0 && <span className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold grid place-items-center ${on ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}>{n}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {/* Buscar + quién */}
          <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[14px] outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20" />
            </div>
            <label className={`relative h-10 rounded-xl border flex items-center gap-1.5 pl-3 pr-7 text-[13px] font-semibold cursor-pointer ${who !== 'todas' ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span className="max-w-[92px] truncate">{who === 'todas' ? 'Filtrar' : WHO.find((w) => w.id === who)?.label}</span>
              <ChevronDown className="w-4 h-4 absolute right-2 opacity-60" />
              <select value={who} onChange={(e) => setWho(e.target.value as Who)} aria-label="Filtrar charlas" className="absolute inset-0 opacity-0 cursor-pointer">
                {WHO.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
              </select>
            </label>
          </div>
        </div>
        {/* Estado */}
        <div className="flex px-3 mt-1 border-b border-slate-200 dark:border-slate-800">
          {STATUSES.map((f) => {
            const on = status === f.id;
            return (
              <button key={f.id} onClick={() => setStatus(f.id)}
                className={`relative flex-1 h-11 text-[13.5px] font-semibold flex items-center justify-center gap-1.5 ${on ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                {f.label}
                {f.id !== 'cerradas' && statusCount[f.id] > 0 && <span className={`text-[12px] ${on ? 'text-emerald-600' : 'text-slate-400'}`}>{statusCount[f.id]}</span>}
                {on && <span className="absolute left-3 right-3 bottom-0 h-[3px] rounded-t-full bg-emerald-600" />}
              </button>
            );
          })}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">
          {convs == null && !loadError && <div className="grid place-items-center py-16 text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>}
          {loadError && <p className="p-4 text-[13px] text-red-600">No se pudieron traer las charlas: {loadError}</p>}
          {convs != null && list.length === 0 && <Empty status={status} any={base.length > 0} />}
          {list.map((c) => <Row key={c.id} c={c} active={c.id === openId} me={me.id} onClick={() => setOpenId(c.id)} />)}
          {convs != null && convs.length >= max && (
            <button onClick={() => setMax((m) => m + 30)} className="w-full py-3 text-[13px] font-semibold text-emerald-700 hover:bg-slate-50 dark:hover:bg-slate-800">Ver más charlas</button>
          )}
        </div>
      </div>

      {/* Charla */}
      <div className={`${open ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 min-h-0 flex-col`}>
        {open
          ? <ConectaThread b={b} storeId={storeId} conv={open} quick={quick} team={team} me={me} owner={owner} onBack={() => setOpenId(null)} onToggleContact={() => { if (window.matchMedia('(min-width: 1536px)').matches) setShowContact((v) => !v); else setPeek((v) => !v); }} />
          : <Week b={b} storeId={storeId} config={config} pending={pendingBy(null)} onPending={() => { setStatus('contestar'); setWho('todas'); setChFilter(null); }} />}
      </div>

      {/* Ficha del cliente: columna fija en pantallas grandes, encima en las demás */}
      {open && showContact && (
        <div className="hidden 2xl:block w-[300px] shrink-0 border-l border-slate-200 dark:border-slate-800">
          <ContactCard conv={open} onClose={() => setShowContact(false)} />
        </div>
      )}
      {open && peek && (
        <div className="2xl:hidden fixed inset-0 z-40 flex justify-end bg-slate-900/20" onClick={() => setPeek(false)}>
          <div className="w-[300px] max-w-[85vw] h-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <ContactCard conv={open} onClose={() => setPeek(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ c, active, me, onClick }: { c: ConectaConv; active: boolean; me: string; onClick: () => void }) {
  const name = displayName(c);
  const pending = needsAnswer(c);
  const lastBy = c.last?.by === 'bot' ? 'IA: ' : c.last?.by === 'human' ? 'Vos: ' : c.last?.by === 'note' ? 'Nota: ' : '';
  return (
    <button onClick={onClick} className={`w-full flex items-start gap-3 px-3 py-3 text-left border-b border-slate-100 dark:border-slate-800 ${active ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}>
      <Avatar name={name} pic={c.pic} ch={c.channel} size={42} />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <span className={`flex-1 truncate text-[14.5px] ${pending ? 'font-bold text-slate-900 dark:text-white' : 'font-semibold text-slate-700 dark:text-slate-200'}`}>{name}</span>
          <span className={`text-[11.5px] shrink-0 ${pending ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>{when(c.last?.at || c.updatedAt)}</span>
        </span>
        <span className="flex items-center gap-2 mt-0.5">
          <span className={`flex-1 truncate text-[13px] ${pending ? 'text-slate-700 dark:text-slate-200' : 'text-slate-500'}`}>{lastBy}{c.last?.text || ''}</span>
          {c.unread > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-600 text-white text-[11px] font-bold grid place-items-center">{c.unread}</span>}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 mt-1.5 empty:hidden">
          {c.needsHuman && c.status !== 'closed' && <Tag className="bg-amber-100 text-amber-800"><UserRound className="w-3 h-3" /> Espera persona</Tag>}
          {botActive(c) && c.status !== 'closed' && <Tag className="bg-emerald-50 text-emerald-700"><Bot className="w-3 h-3" /> IA</Tag>}
          {c.assignee && <Tag className={c.assignee.id === me ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-600'}>{c.assignee.id === me ? 'Mía' : c.assignee.name}</Tag>}
          {c.comment && <Tag className="bg-slate-100 text-slate-600">Comentario</Tag>}
        </span>
      </span>
    </button>
  );
}

const Tag = ({ className, children }: { className: string; children: React.ReactNode }) => <span className={`inline-flex items-center gap-1 h-5 px-1.5 rounded-md text-[11px] font-semibold ${className}`}>{children}</span>;

function Empty({ status, any }: { status: Status; any: boolean }) {
  if (status === 'contestar' && any) {
    return (
      <div className="px-6 py-14 text-center">
        <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500" />
        <p className="mt-3 font-bold text-slate-800 dark:text-slate-100">Está todo contestado</p>
        <p className="mt-1 text-[13px] text-slate-500">Cuando alguien escriba y la IA no sepa qué decir, aparece acá.</p>
      </div>
    );
  }
  return <p className="px-6 py-14 text-center text-[13.5px] text-slate-500">{any ? 'No hay charlas con este filtro.' : 'Todavía no escribió nadie. Cuando te escriban por Instagram o Facebook, las charlas aparecen acá.'}</p>;
}

const DAY_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/**
 * Sin charla abierta: el resumen de la semana. Lo que contestó la IA, lo que te pasó, cuántos querían comprar y el
 * tiempo que te ahorró (stats/{día} en la nube, ver conecta/engine.js).
 */
function Week({ b, storeId, config, pending, onPending }: { b: ConectaBackend; storeId: string; config: ConectaConfig; pending: number; onPending: () => void }) {
  const [w, setW] = useState<WeekStats | null | undefined>(undefined);
  useEffect(() => { b.call<WeekStats>(storeId, 'stats').then(setW).catch(() => setW(null)); }, [b, storeId]);
  const on = (Object.keys(config.channels) as ChannelId[]).filter((k) => config.channels[k]?.connected);
  const t = w?.total;
  const pct = t && t.in ? Math.round((t.ai / t.in) * 100) : 0;
  const top = w ? Math.max(1, ...w.days.map((d) => d.in)) : 1;
  const saved = w ? (w.savedMin >= 90 ? `${(Math.round(w.savedMin / 6) / 10).toLocaleString('es-AR')} horas` : `${w.savedMin} minutos`) : '';
  return (
    <div className="h-full overflow-y-auto bg-[#F6F8F7] dark:bg-slate-950">
      <div className="max-w-2xl mx-auto p-5 sm:p-8 space-y-4">
        {pending > 0 ? (
          <button onClick={onPending} className="w-full flex items-center gap-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-4 py-3.5 text-left hover:bg-amber-100/70">
            <span className="w-10 h-10 rounded-xl bg-amber-400 text-white grid place-items-center shrink-0"><UserRound className="w-5 h-5" /></span>
            <span className="flex-1"><b className="block text-[15px] text-amber-950 dark:text-amber-100">{pending} {pending === 1 ? 'charla espera' : 'charlas esperan'} tu respuesta</b><span className="text-[12.5px] text-amber-800 dark:text-amber-300">La IA te las pasó porque necesitan a una persona.</span></span>
            <ArrowRight className="w-5 h-5 text-amber-700" />
          </button>
        ) : (
          <div className="flex items-center gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3.5">
            <span className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-600 grid place-items-center shrink-0"><CheckCircle2 className="w-5 h-5" /></span>
            <span><b className="block text-[15px] text-slate-900 dark:text-white">Está todo contestado</b><span className="text-[12.5px] text-slate-500">{on.length ? `La IA atiende ${on.map((k) => CHANNEL_LABEL[k]).join(' y ')}.` : 'No hay ninguna cuenta conectada: andá a Ajustes.'}</span></span>
          </div>
        )}

        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-bold text-[17px] text-slate-900 dark:text-white">Tus últimos 7 días</h2>
            {t && t.ai > 0 && <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-300"><Clock className="w-3.5 h-3.5" /> Te ahorró ~{saved}</span>}
          </div>
          {w === undefined ? (
            <div className="grid place-items-center py-14 text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>
          ) : !w || !t || t.in === 0 ? (
            <p className="py-10 text-center text-[13.5px] text-slate-500">Cuando te empiecen a escribir, acá ves cuántos mensajes contestó la IA, cuántos te pasó y cuántos querían comprar.</p>
          ) : (
            <>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <Kpi icon={MessageCircle} label="Mensajes" value={t.in} tone="slate" />
                <Kpi icon={Bot} label="Contestó la IA" value={t.ai} sub={`${pct}%`} tone="emerald" />
                <Kpi icon={UserRound} label="Te pasó a vos" value={t.toYou} tone="amber" />
                <Kpi icon={ShoppingBag} label="Querían comprar" value={t.orders} tone="sky" />
              </div>
              <div className="mt-6 flex items-end gap-2 h-32" aria-label="Mensajes por día">
                {w.days.map((d) => {
                  const date = new Date(d.day + 'T12:00:00');
                  const other = Math.max(0, d.in - d.ai - d.toYou);
                  return (
                    <div key={d.day} className="flex-1 h-full flex flex-col items-center gap-1.5" title={`${d.in} mensajes: ${d.ai} la IA, ${d.toYou} para vos`}>
                      <div className="w-full max-w-[34px] flex-1 flex flex-col justify-end">
                        <div className="w-full flex flex-col-reverse rounded-lg overflow-hidden" style={{ height: `${Math.max(d.in ? 6 : 2, (d.in / top) * 100)}%` }}>
                          <span className="bg-emerald-500" style={{ flexGrow: d.ai || (d.in ? 0 : 1) }} />
                          <span className="bg-amber-400" style={{ flexGrow: d.toYou }} />
                          <span className={d.in ? 'bg-slate-200 dark:bg-slate-700' : 'bg-slate-100 dark:bg-slate-800'} style={{ flexGrow: other }} />
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-400">{DAY_SHORT[date.getDay()]}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-500">
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Contestó la IA</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Te pasó a vos</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-200 dark:bg-slate-700" /> Otros (saludos, ráfagas)</span>
              </div>
              {w.topics.length > 0 && (
                <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-[12.5px] font-semibold text-slate-600 dark:text-slate-300 mb-2">Lo que más te preguntaron</p>
                  <div className="flex flex-wrap gap-1.5">
                    {w.topics.map((x) => <span key={x.t} className="h-7 px-2.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[12.5px] text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">{x.t} <b className="text-slate-400 font-semibold">{x.n}</b></span>)}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

const KPI_TONE = {
  slate: 'bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  sky: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
};
function Kpi({ icon: Icon, label, value, sub, tone }: { icon: any; label: string; value: number; sub?: string; tone: keyof typeof KPI_TONE }) {
  return (
    <div className="rounded-2xl border border-slate-100 dark:border-slate-800 p-3">
      <span className={`w-8 h-8 rounded-xl grid place-items-center ${KPI_TONE[tone]}`}><Icon className="w-4 h-4" /></span>
      <p className="mt-2 text-[22px] leading-none font-bold text-slate-900 dark:text-white tabular-nums">{value.toLocaleString('es-AR')}{sub && <span className="ml-1.5 text-[12.5px] font-semibold text-emerald-600">{sub}</span>}</p>
      <p className="mt-1 text-[12px] text-slate-500">{label}</p>
    </div>
  );
}

interface ConectaPremium { on: boolean; why: string | null; until: number | null; price: number; name: string }
const fday = (t: number) => new Date(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });
const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;

/** Habilitado por Ventra pero sin la premium: qué trae, la prueba gratis o el botón para sumarla (igual que Control de anulaciones) */
function PremiumLocked({ premium, owner, busy, onTrial }: { premium: ConectaPremium; owner: boolean; busy: boolean; onTrial: () => void }) {
  const points = [
    { icon: Inbox, t: 'Todos tus mensajes juntos', d: 'Instagram y Facebook (y pronto WhatsApp) en una sola bandeja, desde la PC o el celular.' },
    { icon: Sparkles, t: 'La IA contesta sola', d: 'Precios, horarios y envíos al instante, a cualquier hora. Lo difícil te lo pasa.' },
    { icon: Megaphone, t: 'Publicaciones automáticas', d: 'Arma y publica sola las publicaciones y las historias de tu Instagram.' },
    { icon: Users, t: 'Con tu equipo', d: 'Asigná charlas, dejá notas internas y usá respuestas rápidas.' },
  ];
  const trial = premium.why === 'available';
  return (
    <div className="h-full overflow-y-auto">
      <div className="p-4 sm:p-6 max-w-2xl w-full mx-auto pb-24">
        <div className="rounded-3xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/30 dark:to-slate-900 dark:border-amber-900 p-6 sm:p-8">
          <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-gradient-to-br from-[#F6D77A] to-[#E0A93B] text-[#4A3305] text-[12px] font-extrabold uppercase tracking-wide"><Crown className="w-3.5 h-3.5" /> Premium</span>
          <h1 className="mt-3 text-titulo font-bold text-slate-900 dark:text-white tracking-tight">{premium.name || 'Ventra Conecta'}</h1>
          <p className="mt-1 text-[14px] text-slate-600 dark:text-slate-300">
            {premium.why === 'expired' ? 'Terminó tu prueba gratis. ' : premium.why === 'off' ? 'Está apagado en este comercio. ' : ''}Tus clientes te escriben a toda hora: Conecta les contesta al toque, te deja a vos lo que necesita una persona y te mantiene el Instagram al día.
          </p>
          <div className="mt-5 grid sm:grid-cols-2 gap-3">
            {points.map((p) => (
              <div key={p.t} className="flex gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
                <p.icon className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div><p className="text-[13.5px] font-bold text-slate-900 dark:text-white">{p.t}</p><p className="text-[12.5px] text-slate-500 dark:text-slate-400">{p.d}</p></div>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {!owner ? (
              <p className="text-[13.5px] text-slate-600 dark:text-slate-300">Pedíle al dueño del comercio que lo active.</p>
            ) : trial ? (
              <>
                <button disabled={busy} onClick={onTrial} className="h-12 px-6 rounded-2xl bg-slate-900 text-white text-[15px] font-bold hover:bg-slate-800 disabled:opacity-60 inline-flex items-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Probarlo gratis 7 días</button>
                <p className="text-[12.5px] text-slate-500 dark:text-slate-400">Después sale {pesos(premium.price)} por mes, aparte del plan. No se cobra nada si no lo sumás.</p>
              </>
            ) : premium.why !== 'off' ? (
              <>
                <button onClick={() => openExternal(PREMIUM_URL)} className="h-12 px-6 rounded-2xl bg-slate-900 text-white text-[15px] font-bold hover:bg-slate-800">Sumarlo por {pesos(premium.price)} / mes</button>
                <p className="text-[12.5px] text-slate-500 dark:text-slate-400">Se paga aparte con Mercado Pago, en Mi cuenta. Lo das de baja cuando quieras.</p>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Sin Conecta: qué hace y cómo sumarlo */
function Locked({ error }: { error: string }) {
  const points = [
    { icon: Inbox, t: 'Todo en un solo lugar', d: 'Los mensajes de Instagram y Facebook (y pronto WhatsApp) en una sola bandeja, desde la PC o el celular.' },
    { icon: Sparkles, t: 'La IA contesta sola', d: 'Horarios, precios, envíos: contesta al instante con lo que vos le cargás, a cualquier hora.' },
    { icon: UserRound, t: 'Lo difícil te lo pasa', d: 'Si no sabe o quieren comprar, te avisa al celular y la charla te espera.' },
    { icon: Users, t: 'Con tu equipo', d: 'Asigná charlas, dejá notas internas y usá respuestas rápidas con "/".' },
  ];
  return (
    <div className="p-4 sm:p-6 max-w-2xl w-full mx-auto pb-24">
      <div className="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/40 dark:to-slate-900 dark:border-emerald-900 p-6 sm:p-8">
        <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-emerald-600 text-white text-[12px] font-extrabold uppercase tracking-wide"><MessagesSquare className="w-3.5 h-3.5" /> Ventra Conecta</span>
        <h1 className="mt-3 text-titulo font-bold text-slate-900 dark:text-white tracking-tight">Todos tus mensajes, contestados</h1>
        <p className="mt-1 text-[14px] text-slate-600 dark:text-slate-300">Tus clientes te escriben por Instagram y Facebook a toda hora. Conecta les contesta al toque y te deja a vos lo que necesita una persona.</p>
        <div className="mt-5 flex gap-2">
          {[Instagram, Facebook, MessageCircle].map((I, i) => <span key={i} className={`w-9 h-9 rounded-xl grid place-items-center ${[CHANNEL_STYLE.ig.dot, CHANNEL_STYLE.fb.dot, CHANNEL_STYLE.wa.dot][i]}`}><I className="w-5 h-5" /></span>)}
        </div>
        <div className="mt-5 grid sm:grid-cols-2 gap-3">
          {points.map((p) => (
            <div key={p.t} className="flex gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3.5">
              <p.icon className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div><p className="text-[13.5px] font-bold text-slate-900 dark:text-white">{p.t}</p><p className="text-[12.5px] text-slate-500">{p.d}</p></div>
            </div>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button onClick={() => openExternal(`https://wa.me/5492212048533?text=${encodeURIComponent('Hola, quiero sumar Ventra Conecta (los mensajes de Instagram y Facebook con IA)')}`)}
            className="h-12 px-6 rounded-2xl bg-slate-900 text-white text-[15px] font-bold hover:bg-slate-800">Quiero sumarlo</button>
          <p className="text-[12.5px] text-slate-500">$24.900 por mes aparte del plan. WhatsApp se suma por $15.000 más.</p>
        </div>
        {error && <p className="mt-4 text-[12.5px] text-slate-400">{error}</p>}
      </div>
    </div>
  );
}
