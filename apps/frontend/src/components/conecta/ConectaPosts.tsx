import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  AlertTriangle, CalendarClock, Check, CheckCheck, ExternalLink, Eye, Image as ImageIcon, Loader2, Minus, Pencil, Plus,
  RefreshCw, Rocket, Save, Send, Sparkles, Trash2, Wand2, X, Clapperboard, Instagram,
} from 'lucide-react';
import type { ConectaBackend, ConectaConfig } from '../../services/conecta';
import { Toggle } from './common';
import { Composer, StyleCard } from './ConectaStudio';

// ─── Tipos (lo que devuelve la nube: firebase/functions/conecta/posts.js) ───
export interface AutopostSettings {
  on: boolean;
  postsPerWeek: number;
  postDays: number[]; // 0 = domingo
  postHour: string;
  storiesPerDay: number;
  storyHour: string;
  approve: boolean;
  withPrice: boolean;
  focus: string;
}
export type PostStatus = 'draft' | 'approved' | 'processing' | 'published' | 'failed';
export interface AutoPost {
  id: string;
  type: 'post' | 'story' | 'carousel';
  status: PostStatus;
  publishAt: number | null;
  publishedAt: number | null;
  caption: string;
  image: string | null;
  products: { name: string; price: number }[];
  permalink: string | null;
  error: string | null;
  auto: boolean;
  /** La armó el dueño a mano (studio.js) */
  manual?: boolean;
  images?: number;
}
interface PostsState { settings: AutopostSettings; issue: string | null; lastRunAt: number | null; planning: boolean; posts: AutoPost[] }

const DAYS = [{ d: 1, l: 'L' }, { d: 2, l: 'M' }, { d: 3, l: 'M' }, { d: 4, l: 'J' }, { d: 5, l: 'V' }, { d: 6, l: 'S' }, { d: 0, l: 'D' }];
const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const STATUS: Record<PostStatus, { label: string; cls: string }> = {
  draft: { label: 'Para aprobar', cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900' },
  approved: { label: 'Programada', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900' },
  processing: { label: 'Publicando…', cls: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900' },
  published: { label: 'Publicada', cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
  failed: { label: 'No salió', cls: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900' },
};
type Filter = 'aprobar' | 'programadas' | 'publicadas' | 'todas';

const money = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function dayTitle(t: number, now = Date.now()) {
  const d = new Date(t); const today = new Date(now); today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - today.getTime()) / 864e5);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  if (diff === -1) return 'Ayer';
  const s = `${DAY_NAMES[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
  return s[0].toUpperCase() + s.slice(1);
}
const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
const toLocalInput = (t: number) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60e3); return d.toISOString().slice(0, 16); };

/**
 * Mensajes → Publicaciones: el piloto que arma y publica solo las publicaciones y las historias del Instagram del
 * comercio con sus productos, su logo y sus colores. El dueño elige cuánto, cuándo y si aprueba antes.
 */
export default function ConectaPosts({ b, storeId, config }: { b: ConectaBackend; storeId: string; config: ConectaConfig }) {
  const [st, setSt] = useState<PostsState | null>(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<Filter>('aprobar');
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<AutoPost | null>(null);
  const [composing, setComposing] = useState(false);
  const igOn = !!config.channels?.ig?.connected;
  const handle = config.channels?.ig?.username || 'tu_comercio';

  const load = useCallback(async () => {
    try { setSt(await b.call<PostsState>(storeId, 'posts')); setErr(''); } catch (e: any) { setErr(e?.message || 'No se pudo cargar'); }
  }, [b, storeId]);
  useEffect(() => { load(); }, [load]);
  // Mientras arma (o hay algo publicándose) se actualiza solo
  useEffect(() => {
    if (!st) return;
    const live = st.planning || st.posts.some((p) => p.status === 'processing');
    const t = setInterval(load, live ? 8000 : 45000);
    return () => clearInterval(t);
  }, [st, load]);

  const act = async (key: string, action: string, body: Record<string, unknown> = {}, ok?: string) => {
    setBusy(key);
    try { await b.call(storeId, action, body); if (ok) toast.success(ok); await load(); return true; } catch (e: any) { toast.error(e?.message || 'No se pudo'); return false; } finally { setBusy(null); }
  };

  const counts = useMemo(() => {
    const p = st?.posts || [];
    const weekAgo = Date.now() - 7 * 864e5;
    return {
      aprobar: p.filter((x) => x.status === 'draft').length,
      programadas: p.filter((x) => x.status === 'approved' || x.status === 'processing').length,
      publicadas: p.filter((x) => x.status === 'published' && (x.publishedAt || 0) > weekAgo).length,
      fallidas: p.filter((x) => x.status === 'failed').length,
    };
  }, [st]);
  // La primera vez muestra lo que más importa
  useEffect(() => { if (st && filter === 'aprobar' && !counts.aprobar && st.posts.length) setFilter(counts.programadas ? 'programadas' : 'todas'); }, [st]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const p = [...(st?.posts || [])];
    const f = p.filter((x) => filter === 'todas' ? true : filter === 'aprobar' ? x.status === 'draft' || x.status === 'failed' : filter === 'programadas' ? x.status === 'approved' || x.status === 'processing' : x.status === 'published');
    f.sort((a, z) => (filter === 'publicadas' ? (z.publishAt || 0) - (a.publishAt || 0) : (a.publishAt || 0) - (z.publishAt || 0)));
    const groups: { key: string; title: string; items: AutoPost[] }[] = [];
    for (const x of f) {
      const k = dayKey(x.publishAt || 0);
      let g = groups.find((y) => y.key === k);
      if (!g) groups.push(g = { key: k, title: dayTitle(x.publishAt || 0), items: [] });
      g.items.push(x);
    }
    return groups;
  }, [st, filter]);

  const approveAll = async () => {
    const drafts = (st?.posts || []).filter((x) => x.status === 'draft');
    setBusy('all');
    let n = 0;
    for (const d of drafts) { try { await b.call(storeId, 'postApprove', { id: d.id }); n++; } catch { /* sigue con las demás */ } }
    setBusy(null);
    toast.success(n === 1 ? 'Aprobada' : `${n} aprobadas`);
    load();
  };

  if (!st) {
    return (
      <div className="h-full grid place-items-center text-slate-400">
        {err ? <div className="text-center"><p className="text-slate-600 dark:text-slate-300 mb-3">{err}</p><button onClick={load} className="h-9 px-4 rounded-xl bg-emerald-600 text-white font-semibold">Reintentar</button></div> : <Loader2 className="w-7 h-7 animate-spin" />}
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#F6F8F7] dark:bg-slate-950">
      <div className="max-w-6xl mx-auto p-3 sm:p-6 grid xl:grid-cols-[370px_1fr] gap-4 items-start pb-24">
        <div className="space-y-4 xl:sticky xl:top-0">
          <Pilot b={b} storeId={storeId} st={st} igOn={igOn} onSaved={load} />
          <StyleCard b={b} storeId={storeId} />
        </div>

        <div className="space-y-4 min-w-0">
          {/* Resumen */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <Stat n={counts.aprobar} label="Para aprobar" tone="amber" onClick={() => setFilter('aprobar')} active={filter === 'aprobar'} />
            <Stat n={counts.programadas} label="Programadas" tone="emerald" onClick={() => setFilter('programadas')} active={filter === 'programadas'} />
            <Stat n={counts.publicadas} label="Publicadas en 7 días" tone="slate" onClick={() => setFilter('publicadas')} active={filter === 'publicadas'} />
          </div>

          {st.issue && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-200 text-[13.5px]">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> <span>{st.issue}</span>
            </div>
          )}
          {st.planning && (
            <div className="flex items-center gap-2.5 p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-200 text-[13.5px]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" /> La IA está armando tus piezas con tus productos, tu logo y tus colores. Aparecen acá en unos minutos.
            </div>
          )}

          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 p-3 sm:px-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1 overflow-x-auto max-w-full">
                {([['aprobar', 'Para aprobar', counts.aprobar + counts.fallidas], ['programadas', 'Programadas', counts.programadas], ['publicadas', 'Publicadas', 0], ['todas', 'Todas', 0]] as [Filter, string, number][]).map(([id, label, n]) => (
                  <button key={id} onClick={() => setFilter(id)}
                    className={`h-8 px-3 rounded-lg text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${filter === id ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                    {label}{n > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[11px] grid place-items-center">{n}</span>}
                  </button>
                ))}
              </div>
              <div className="flex-1" />
              {filter === 'aprobar' && counts.aprobar > 1 && (
                <button disabled={busy === 'all'} onClick={approveAll} className="h-8 px-3 rounded-lg text-[13px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 disabled:opacity-60">
                  {busy === 'all' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCheck className="w-4 h-4" />} Aprobar todas
                </button>
              )}
              <button onClick={load} title="Actualizar" className="h-8 w-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><RefreshCw className="w-4 h-4" /></button>
              <button onClick={() => setComposing(true)} title="Armá una con tus fotos, tu texto y tu horario"
                className="h-8 px-3 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 text-white flex items-center gap-1.5"><Plus className="w-4 h-4" /> Nueva publicación</button>
            </div>

            {shown.length === 0 ? (
              <Empty filter={filter} on={st.settings.on} igOn={igOn} />
            ) : (
              <div className="p-3 sm:p-4 space-y-5">
                {shown.map((g) => (
                  <div key={g.key}>
                    <h3 className="text-[12.5px] font-bold uppercase tracking-wide text-slate-500 mb-2 flex items-center gap-2"><CalendarClock className="w-3.5 h-3.5" /> {g.title}</h3>
                    <div className="space-y-2.5">
                      {g.items.map((p) => <PostRow key={p.id} p={p} busy={busy} act={act} onPreview={() => setPreview(p)} />)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
      {preview && <PhonePreview p={preview} handle={handle} onClose={() => setPreview(null)} />}
      {composing && <Composer b={b} storeId={storeId} igOn={igOn} onClose={() => setComposing(false)} onDone={load} />}
    </div>
  );
}

function Stat({ n, label, tone, onClick, active }: { n: number; label: string; tone: 'amber' | 'emerald' | 'slate'; onClick: () => void; active: boolean }) {
  const c = { amber: 'text-amber-600', emerald: 'text-emerald-600', slate: 'text-slate-700 dark:text-slate-200' }[tone];
  return (
    <button onClick={onClick} className={`text-left bg-white dark:bg-slate-900 rounded-2xl border p-3 sm:p-4 transition ${active ? 'border-emerald-400 ring-2 ring-emerald-100 dark:ring-emerald-900/50' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'}`}>
      <div className={`text-[26px] sm:text-[30px] font-extrabold leading-none ${c}`}>{n}</div>
      <div className="text-[12px] sm:text-[13px] text-slate-500 mt-1.5 font-medium leading-tight">{label}</div>
    </button>
  );
}

function Empty({ filter, on, igOn }: { filter: Filter; on: boolean; igOn: boolean }) {
  const msg = !igOn ? 'Conectá tu Instagram en Ajustes para empezar.'
    : !on ? 'Prendé el piloto a la izquierda para que la IA arme la semana con tus productos, o armá una vos con "Nueva publicación".'
      : filter === 'aprobar' ? 'Nada para aprobar. ¡Al día!'
        : filter === 'programadas' ? 'No hay nada programado todavía.'
          : filter === 'publicadas' ? 'Todavía no salió ninguna.' : 'Todavía no hay piezas.';
  return (
    <div className="py-14 px-6 text-center">
      <span className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-fuchsia-500 via-pink-500 to-amber-400 text-white grid place-items-center mb-3"><Instagram className="w-7 h-7" /></span>
      <p className="text-slate-600 dark:text-slate-300 text-[14px] max-w-sm mx-auto">{msg}</p>
    </div>
  );
}

// ─── Una pieza ───
function PostRow({ p, busy, act, onPreview }: { p: AutoPost; busy: string | null; act: (k: string, a: string, b?: Record<string, unknown>, ok?: string) => Promise<boolean>; onPreview: () => void }) {
  const [edit, setEdit] = useState(false);
  const [caption, setCaption] = useState(p.caption);
  const [at, setAt] = useState(p.publishAt ? toLocalInput(p.publishAt) : '');
  useEffect(() => { if (!edit) { setCaption(p.caption); setAt(p.publishAt ? toLocalInput(p.publishAt) : ''); } }, [p, edit]);
  const s = STATUS[p.status];
  const canEdit = p.status === 'draft' || p.status === 'approved' || p.status === 'failed';
  const k = (x: string) => `${x}_${p.id}`;
  const save = async () => {
    const body: Record<string, unknown> = { id: p.id };
    if (caption !== p.caption) body.caption = caption;
    const t = at ? new Date(at).getTime() : 0;
    if (t && t !== p.publishAt) body.publishAt = t;
    if (Object.keys(body).length === 1) { setEdit(false); return; }
    if (await act(k('save'), 'postEdit', body, 'Guardado')) setEdit(false);
  };
  const product = p.products[0];

  return (
    <div className={`flex gap-3 p-2.5 sm:p-3 rounded-xl border bg-white dark:bg-slate-900 ${p.status === 'draft' ? 'border-amber-200 dark:border-amber-900/60' : 'border-slate-200 dark:border-slate-800'}`}>
      <button onClick={onPreview} title="Ver cómo queda" className={`relative shrink-0 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 group ${p.type === 'story' ? 'w-[68px] h-[120px]' : 'w-[104px] h-[104px] sm:w-[120px] sm:h-[120px]'}`}>
        {p.image ? <img src={p.image} alt="" className="w-full h-full object-cover" /> : <ImageIcon className="w-6 h-6 text-slate-400 m-auto" />}
        <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 grid place-items-center transition"><Eye className="w-5 h-5 text-white opacity-0 group-hover:opacity-100" /></span>
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 mb-1">
          <span className="text-[12px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
            {p.type === 'story' ? <Clapperboard className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
            {p.type === 'story' ? 'Historia' : p.type === 'carousel' ? `Carrusel de ${p.images || 2}` : 'Publicación'}
          </span>
          {p.publishAt && <span className="text-[12px] text-slate-500">· {p.status === 'published' ? 'salió' : 'sale'} {hhmm(p.publishedAt || p.publishAt)}</span>}
          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${s.cls}`}>{s.label}</span>
          {p.auto && <span className="text-[11px] text-violet-700 dark:text-violet-300 flex items-center gap-0.5"><Sparkles className="w-3 h-3" /> IA</span>}
          {p.manual && <span className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-0.5"><Pencil className="w-3 h-3" /> Tuya</span>}
        </div>
        {product && <div className="text-[13px] text-slate-600 dark:text-slate-300 truncate">{product.name}{product.price ? ` · ${money(product.price)}` : ''}</div>}

        {edit ? (
          <div className="mt-2 space-y-2">
            {p.type !== 'story' && (
              <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={4} maxLength={2200}
                className="w-full text-[13.5px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)}
                className="h-8 text-[13px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2" />
              <button disabled={busy === k('save')} onClick={save} className="h-8 px-3 rounded-lg bg-emerald-600 text-white text-[13px] font-semibold flex items-center gap-1 disabled:opacity-60">
                {busy === k('save') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Guardar
              </button>
              <button onClick={() => setEdit(false)} className="h-8 px-3 rounded-lg text-[13px] font-semibold text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800">Cancelar</button>
            </div>
          </div>
        ) : (
          p.caption ? <p className="text-[13px] text-slate-500 mt-1 line-clamp-2 whitespace-pre-line">{p.caption}</p> : null
        )}
        {p.error && p.status === 'failed' && <p className="text-[12.5px] text-rose-600 mt-1">{p.error}</p>}

        {!edit && (
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {(p.status === 'draft' || p.status === 'failed') && (
              <button disabled={!!busy} onClick={() => act(k('ok'), 'postApprove', { id: p.id }, p.status === 'failed' ? 'Se vuelve a intentar a su hora' : 'Aprobada: sale sola a su hora')}
                className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold flex items-center gap-1 disabled:opacity-60">
                {busy === k('ok') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} {p.status === 'failed' ? 'Reintentar' : 'Aprobar'}
              </button>
            )}
            {canEdit && (
              <>
                <button disabled={!!busy} onClick={() => act(k('now'), 'postNow', { id: p.id }, 'Sale en los próximos minutos')}
                  className="h-8 px-2.5 rounded-lg text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 disabled:opacity-60">
                  {busy === k('now') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Publicar ya
                </button>
                <button onClick={() => setEdit(true)} className="h-8 px-2.5 rounded-lg text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1">
                  <Pencil className="w-3.5 h-3.5" /> Editar
                </button>
                <button disabled={!!busy} onClick={() => act(k('del'), 'postDiscard', { id: p.id }, 'Descartada')}
                  className="h-8 px-2.5 rounded-lg text-[13px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1 disabled:opacity-60">
                  {busy === k('del') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />} Descartar
                </button>
              </>
            )}
            {p.permalink && (
              <a href={p.permalink} target="_blank" rel="noreferrer" className="h-8 px-2.5 rounded-lg text-[13px] font-semibold text-pink-700 hover:bg-pink-50 flex items-center gap-1">
                <ExternalLink className="w-3.5 h-3.5" /> Ver en Instagram
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── El piloto: cuánto, cuándo y cómo ───
function Pilot({ b, storeId, st, igOn, onSaved }: { b: ConectaBackend; storeId: string; st: PostsState; igOn: boolean; onSaved: () => void }) {
  const [s, setS] = useState<AutopostSettings>(st.settings);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { setS(st.settings); }, [st.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(st.settings);
  const set = (patch: Partial<AutopostSettings>) => setS((x) => ({ ...x, ...patch }));

  const save = async (next = s, msg = 'Guardado') => {
    setBusy('save');
    try { await b.call(storeId, 'postsSettings', { settings: next }); toast.success(msg); onSaved(); } catch (e: any) { toast.error(e?.message || 'No se pudo'); } finally { setBusy(null); }
  };
  const toggle = (on: boolean) => {
    if (on && !igOn) { toast.error('Primero conectá tu Instagram en Ajustes'); return; }
    const next = { ...s, on };
    setS(next);
    save(next, on ? 'Listo: la IA arma tus primeras piezas' : 'Apagado: no se arma ni se publica nada nuevo');
  };
  const planNow = async () => {
    setBusy('plan');
    try { await b.call(storeId, 'postsPlanNow'); toast.success('Armando: aparecen en unos minutos'); onSaved(); } catch (e: any) { toast.error(e?.message || 'No se pudo'); } finally { setBusy(null); }
  };
  const perWeek = s.postsPerWeek + s.storiesPerDay * 7;

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="p-4 sm:p-5 bg-gradient-to-br from-fuchsia-500 via-pink-500 to-amber-400 text-white">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-white/20 grid place-items-center"><Wand2 className="w-5 h-5" /></span>
          <div className="flex-1 min-w-0">
            <h2 className="font-extrabold text-[16.5px] leading-tight">Piloto de Instagram</h2>
            <p className="text-[12.5px] text-white/90">Publicaciones e historias que se arman solas</p>
          </div>
          <Toggle on={s.on} onChange={toggle} disabled={busy === 'save'} label="Prender el piloto" />
        </div>
        <p className="text-[12.5px] text-white/90 mt-3 leading-snug">
          Elige productos de tu caja, escribe los textos y arma las imágenes con tu logo y tus colores.
          {s.on ? ` Son ${perWeek} piezas por semana.` : ''}
        </p>
      </div>

      <div className={`p-4 sm:p-5 space-y-5 ${s.on ? '' : 'opacity-60'}`}>
        <Block title="Publicaciones en el feed">
          <Stepper value={s.postsPerWeek} min={0} max={7} onChange={(v) => set({ postsPerWeek: v })} suffix={s.postsPerWeek === 1 ? 'por semana' : 'por semana'} />
          <div className="flex gap-1 mt-2.5">
            {DAYS.map(({ d, l }) => {
              const on = s.postDays.includes(d);
              return (
                <button key={d} title={DAY_NAMES[d]} onClick={() => set({ postDays: on ? s.postDays.filter((x) => x !== d) : [...s.postDays, d].sort() })}
                  className={`w-9 h-9 rounded-full text-[13px] font-bold transition ${on ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-slate-200'}`}>{l}</button>
              );
            })}
          </div>
          <Hour label="A las" value={s.postHour} onChange={(v) => set({ postHour: v })} />
        </Block>

        <Block title="Historias">
          <Stepper value={s.storiesPerDay} min={0} max={3} onChange={(v) => set({ storiesPerDay: v })} suffix="por día" />
          <Hour label={s.storiesPerDay > 1 ? 'La primera a las' : 'A las'} value={s.storyHour} onChange={(v) => set({ storyHour: v })} hint={s.storiesPerDay > 1 ? 'las demás, cada 3 horas' : undefined} />
        </Block>

        <Block title="Antes de publicar">
          <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1">
            {([[true, 'Las apruebo yo'], [false, 'Salen solas']] as [boolean, string][]).map(([v, l]) => (
              <button key={String(v)} onClick={() => set({ approve: v })}
                className={`h-9 rounded-lg text-[13px] font-semibold transition ${s.approve === v ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'}`}>{l}</button>
            ))}
          </div>
          <p className="text-[12px] text-slate-500 mt-1.5">{s.approve ? 'Quedan en "Para aprobar". Si no las aprobás, no salen.' : 'Piloto automático: salen a su hora sin que hagas nada. Igual podés editarlas o descartarlas antes.'}</p>
          <label className="flex items-center justify-between gap-3 mt-3">
            <span className="text-[13.5px] text-slate-700 dark:text-slate-200">Mostrar el precio</span>
            <Toggle on={s.withPrice} onChange={(v) => set({ withPrice: v })} label="Mostrar el precio" />
          </label>
        </Block>

        <Block title="¿Qué querés destacar?">
          <textarea value={s.focus} onChange={(e) => set({ focus: e.target.value })} rows={3} maxLength={400}
            placeholder="Ej.: somos el kiosco 24 h del barrio, hacemos envíos, tenemos la bebida más fría. Nada de cigarrillos."
            className="w-full text-[13.5px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
        </Block>

        <div className="flex gap-2">
          <button disabled={!dirty || busy === 'save'} onClick={() => save()}
            className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[14px] flex items-center justify-center gap-1.5 disabled:opacity-50">
            {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar
          </button>
          <button disabled={!st.settings.on || busy === 'plan' || st.planning} onClick={planNow} title="Arma ya lo que falta de los próximos 7 días"
            className="h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold text-[14px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50">
            {busy === 'plan' || st.planning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />} Armar ahora
          </button>
        </div>
        {st.lastRunAt && <p className="text-[11.5px] text-slate-400 text-center">Última vuelta de la IA: {new Date(st.lastRunAt).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>}
      </div>
    </section>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><h3 className="text-[13px] font-bold text-slate-800 dark:text-slate-100 mb-2">{title}</h3>{children}</div>;
}

function Stepper({ value, min, max, onChange, suffix }: { value: number; min: number; max: number; onChange: (v: number) => void; suffix: string }) {
  return (
    <div className="flex items-center gap-2">
      <button onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} className="w-9 h-9 rounded-xl border border-slate-300 dark:border-slate-700 grid place-items-center disabled:opacity-40"><Minus className="w-4 h-4" /></button>
      <span className="w-8 text-center text-[18px] font-extrabold text-slate-900 dark:text-white">{value}</span>
      <button onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} className="w-9 h-9 rounded-xl border border-slate-300 dark:border-slate-700 grid place-items-center disabled:opacity-40"><Plus className="w-4 h-4" /></button>
      <span className="text-[13.5px] text-slate-600 dark:text-slate-300">{value === 0 ? 'ninguna' : suffix}</span>
    </div>
  );
}

function Hour({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <label className="flex items-center gap-2 mt-2.5 text-[13.5px] text-slate-600 dark:text-slate-300">
      {label}
      <input type="time" value={value} onChange={(e) => e.target.value && onChange(e.target.value)}
        className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-slate-900 dark:text-white" />
      {hint && <span className="text-[12px] text-slate-400">{hint}</span>}
    </label>
  );
}

// ─── Cómo se ve en el celular ───
function PhonePreview({ p, handle, onClose }: { p: AutoPost; handle: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const avatar = <span className="w-8 h-8 rounded-full bg-gradient-to-br from-fuchsia-500 via-pink-500 to-amber-400 p-[2px] shrink-0"><span className="w-full h-full rounded-full bg-white grid place-items-center text-[11px] font-bold text-slate-700">{handle[0]?.toUpperCase()}</span></span>;
  return (
    <div className="fixed inset-0 z-50 bg-black/60 grid place-items-center p-4" onClick={onClose}>
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} className="absolute -top-3 -right-3 z-10 w-9 h-9 rounded-full bg-white shadow grid place-items-center"><X className="w-4 h-4" /></button>
        <div className="w-[320px] max-w-[88vw] rounded-[36px] bg-black p-2.5 shadow-2xl">
          <div className="rounded-[28px] overflow-hidden bg-white">
            {p.type === 'story' ? (
              <div className="relative aspect-[9/16] bg-slate-900">
                {p.image && <img src={p.image} alt="" className="w-full h-full object-cover" />}
                <div className="absolute top-0 inset-x-0 p-3 bg-gradient-to-b from-black/50 to-transparent">
                  <div className="h-0.5 rounded bg-white/40 mb-2.5"><div className="h-full w-1/3 bg-white rounded" /></div>
                  <div className="flex items-center gap-2 text-white text-[12.5px] font-semibold">{avatar} {handle} <span className="text-white/70 font-normal">· ahora</span></div>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-2 px-3 py-2.5 text-[13px] font-semibold text-slate-900">{avatar} {handle}</div>
                <div className="aspect-square bg-slate-100">{p.image && <img src={p.image} alt="" className="w-full h-full object-cover" />}</div>
                <div className="px-3 py-2.5 text-[12.5px] text-slate-800 max-h-40 overflow-y-auto whitespace-pre-line"><b>{handle}</b> {p.caption}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
