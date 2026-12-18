import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bot, Inbox, Loader2, MessagesSquare, Search, Settings2, Users, UserRound, Instagram, Facebook, MessageCircle, Sparkles, CheckCircle2 } from 'lucide-react';
import api from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { useOwnerAccess } from '../../utils/managerAccess';
import { openExternal } from '../../utils/externalLinks';
import type { Assignee, ChannelId, ConectaBackend, ConectaConfig, ConectaConv, QuickReply } from '../../services/conecta';
import { getBackend, currentActor, displayName, needsAnswer, rememberConectaOn, CHANNEL_LABEL } from '../../services/conecta';
import { Avatar, CHANNEL_STYLE, when } from './common';
import ConectaThread, { ContactCard } from './ConectaThread';

const ConectaSettings = lazy(() => import('./ConectaSettings'));
const ConectaContacts = lazy(() => import('./ConectaContacts'));

type Filter = 'todas' | 'contestar' | 'mias' | 'sinasignar' | 'ia' | 'persona' | 'cerradas';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'contestar', label: 'Sin contestar' },
  { id: 'todas', label: 'Abiertas' },
  { id: 'mias', label: 'Mías' },
  { id: 'sinasignar', label: 'Sin asignar' },
  { id: 'persona', label: 'Esperan persona' },
  { id: 'ia', label: 'Las atiende la IA' },
  { id: 'cerradas', label: 'Cerradas' },
];
const botActive = (c: ConectaConv) => !c.botOff && !(c.pausedUntil && c.pausedUntil > Date.now()) && !c.needsHuman;

function matches(c: ConectaConv, f: Filter, me: string): boolean {
  if (f === 'cerradas') return c.status === 'closed';
  if (c.status === 'closed') return false;
  if (f === 'contestar') return needsAnswer(c);
  if (f === 'mias') return c.assignee?.id === me;
  if (f === 'sinasignar') return !c.assignee;
  if (f === 'persona') return c.needsHuman;
  if (f === 'ia') return botActive(c);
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
  const tab: 'charlas' | 'contactos' | 'ajustes' = pathname.startsWith('/mensajes/contactos') ? 'contactos' : pathname.startsWith('/mensajes/ajustes') && owner ? 'ajustes' : 'charlas';

  const [b, setB] = useState<ConectaBackend | null>(null);
  const [storeId, setStoreId] = useState('');
  const [config, setConfig] = useState<ConectaConfig | null | undefined>(undefined);
  const [error, setError] = useState('');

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

  const me: Assignee = { id: currentActor().id, name: currentActor().name };
  const Tabs = (
    <div className="flex items-center gap-1 px-3 sm:px-5 pt-3 pb-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
      <h1 className="text-[19px] font-bold text-slate-900 dark:text-white mr-3 flex items-center gap-2"><MessagesSquare className="w-5 h-5 text-emerald-600" /> Mensajes</h1>
      {[
        { id: 'charlas', label: 'Charlas', icon: Inbox, path: '/mensajes' },
        { id: 'contactos', label: 'Contactos', icon: Users, path: '/mensajes/contactos' },
        ...(owner ? [{ id: 'ajustes', label: 'Ajustes', icon: Settings2, path: '/mensajes/ajustes' }] : []),
      ].map((t) => (
        <button key={t.id} onClick={() => navigate(t.path)}
          className={`h-9 px-3 rounded-xl text-[13.5px] font-semibold flex items-center gap-1.5 ${tab === t.id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
          <t.icon className="w-4 h-4" /> <span className={t.id === 'charlas' ? '' : 'hidden sm:inline'}>{t.label}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col h-full min-h-0 w-full">
      {Tabs}
      <div className="flex-1 min-h-0">
        {tab === 'charlas' && <Inbox_ b={b} storeId={storeId} config={config} me={me} owner={owner} userRole={user?.role} />}
        <Suspense fallback={<div className="h-full grid place-items-center text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
          {tab === 'contactos' && <ConectaContacts b={b} storeId={storeId} onOpen={(id) => navigate(`/mensajes?c=${encodeURIComponent(id)}`)} />}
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
  const [filter, setFilter] = useState<Filter>('contestar');
  const [chFilter, setChFilter] = useState<ChannelId | null>(null);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(search).get('c'));
  const [showContact, setShowContact] = useState(true);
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
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, visible.filter((c) => matches(c, f.id, me.id)).length])), [visible, me.id]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return visible
      .filter((c) => matches(c, filter, me.id) && (!chFilter || c.channel === chFilter))
      .filter((c) => !t || displayName(c).toLowerCase().includes(t) || (c.username || '').toLowerCase().includes(t) || (c.last?.text || '').toLowerCase().includes(t));
  }, [visible, filter, chFilter, q, me.id]);
  const channelsOn = (Object.keys(config.channels) as ChannelId[]).filter((k) => config.channels[k]?.connected);
  const open = visible.find((c) => c.id === openId) || null;

  return (
    <div className="flex h-full min-h-0">
      {/* Lista */}
      <div className={`${open ? 'hidden md:flex' : 'flex'} flex-col w-full md:w-[340px] lg:w-[360px] shrink-0 min-h-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900`}>
        <div className="p-3 space-y-2 border-b border-slate-100 dark:border-slate-800">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o mensaje" className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[14px] outline-none focus:ring-2 focus:ring-emerald-500/30" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button key={f.id} onClick={() => setFilter(f.id)}
                className={`h-7 px-2.5 rounded-full text-[12px] font-semibold whitespace-nowrap border ${filter === f.id ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
                {f.label}{counts[f.id] ? <span className={`ml-1.5 ${filter === f.id ? 'text-emerald-100' : 'text-slate-400'}`}>{counts[f.id]}</span> : null}
              </button>
            ))}
          </div>
          {channelsOn.length > 1 && (
            <div className="flex gap-1.5">
              {channelsOn.map((ch) => {
                const s = CHANNEL_STYLE[ch];
                const on = chFilter === ch;
                return (
                  <button key={ch} onClick={() => setChFilter(on ? null : ch)} className={`h-7 px-2.5 rounded-lg text-[12px] font-semibold border flex items-center gap-1.5 ${on ? s.chip : 'border-slate-200 dark:border-slate-700 text-slate-500'}`}>
                    <s.icon className="w-3.5 h-3.5" /> {CHANNEL_LABEL[ch]}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">
          {convs == null && !loadError && <div className="grid place-items-center py-16 text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>}
          {loadError && <p className="p-4 text-[13px] text-red-600">No se pudieron traer las charlas: {loadError}</p>}
          {convs != null && list.length === 0 && <Empty filter={filter} any={visible.length > 0} />}
          {list.map((c) => <Row key={c.id} c={c} active={c.id === openId} me={me.id} onClick={() => setOpenId(c.id)} />)}
          {convs != null && convs.length >= max && (
            <button onClick={() => setMax((m) => m + 30)} className="w-full py-3 text-[13px] font-semibold text-emerald-700 hover:bg-slate-50 dark:hover:bg-slate-800">Ver más charlas</button>
          )}
        </div>
      </div>

      {/* Charla */}
      <div className={`${open ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 min-h-0 flex-col`}>
        {open
          ? <ConectaThread b={b} storeId={storeId} conv={open} quick={quick} team={team} me={me} onBack={() => setOpenId(null)} onToggleContact={() => setShowContact((v) => !v)} />
          : <NoneOpen config={config} pending={counts.contestar || 0} />}
      </div>

      {/* Ficha del cliente */}
      {open && showContact && (
        <div className="hidden xl:block w-[300px] shrink-0 border-l border-slate-200 dark:border-slate-800">
          <ContactCard conv={open} onClose={() => setShowContact(false)} />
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

function Empty({ filter, any }: { filter: Filter; any: boolean }) {
  if (filter === 'contestar' && any) {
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

function NoneOpen({ config, pending }: { config: ConectaConfig; pending: number }) {
  const on = (Object.keys(config.channels) as ChannelId[]).filter((k) => config.channels[k]?.connected);
  return (
    <div className="h-full grid place-items-center p-8 bg-[#F6F8F7] dark:bg-slate-950">
      <div className="text-center max-w-sm">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-white dark:bg-slate-900 shadow-sm grid place-items-center"><MessagesSquare className="w-8 h-8 text-emerald-600" /></div>
        <p className="mt-4 font-bold text-[17px] text-slate-900 dark:text-white">{pending ? `${pending} ${pending === 1 ? 'charla espera' : 'charlas esperan'} respuesta` : 'Elegí una charla'}</p>
        <p className="mt-1 text-[13.5px] text-slate-500">
          {on.length ? `Conectado: ${on.map((k) => CHANNEL_LABEL[k]).join(' y ')}. ` : 'No hay ninguna cuenta conectada: andá a Ajustes. '}
          La IA contesta sola lo que sabe y te pasa el resto.
        </p>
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
