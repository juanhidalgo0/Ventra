import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Bot, History, KeyRound, Loader2, Plus, Save, Send, Trash2, Zap, Link2, Unplug, RotateCcw, Sparkles, Brain, RefreshCw, Store, CalendarDays, ShoppingBag, ChevronDown, GraduationCap } from 'lucide-react';
import { openExternal } from '../../utils/externalLinks';
import type { Activity, ChannelId, ConectaBackend, ConectaConfig, Keyword, Lesson, QuickReply } from '../../services/conecta';
import { CHANNEL_LABEL } from '../../services/conecta';
import { CHANNEL_STYLE, Toggle, when } from './common';

/** Canales que se pueden conectar hoy (WhatsApp: en la próxima etapa) */
const READY: ChannelId[] = ['ig', 'fb'];

/** Ajustes de Conecta (solo el dueño): cuentas, qué sabe la IA, palabras clave, respuestas rápidas, ensayo y registro. */
export default function ConectaSettings({ b, storeId, config }: { b: ConectaBackend; storeId: string; config: ConectaConfig }) {
  return (
    <div className="h-full overflow-y-auto bg-[#F6F8F7] dark:bg-slate-950">
      <div className="max-w-5xl mx-auto p-3 sm:p-6 grid lg:grid-cols-2 gap-4 items-start pb-24">
        <div className="space-y-4">
          <AiMonth b={b} storeId={storeId} />
          <Channels b={b} storeId={storeId} config={config} />
          <AutoKnowledge b={b} storeId={storeId} />
          <Knowledge b={b} storeId={storeId} config={config} />
          <Learned b={b} storeId={storeId} config={config} />
          <Keywords b={b} storeId={storeId} config={config} />
        </div>
        <div className="space-y-4">
          <TestChat b={b} storeId={storeId} config={config} />
          <QuickReplies b={b} storeId={storeId} />
          <ActivityLog b={b} storeId={storeId} />
        </div>
      </div>
    </div>
  );
}

function Card({ icon: Icon, title, hint, children, right }: { icon: any; title: string; hint?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
      <div className="flex items-start gap-3 mb-3">
        <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 grid place-items-center shrink-0"><Icon className="w-[18px] h-[18px]" /></span>
        <div className="flex-1 min-w-0">
          <h2 className="font-bold text-[15.5px] text-slate-900 dark:text-white">{title}</h2>
          {hint && <p className="text-[12.5px] text-slate-500 mt-0.5">{hint}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

const useCall = (b: ConectaBackend, storeId: string) => {
  const [busy, setBusy] = useState<string | null>(null);
  const call = async (key: string, action: string, body: Record<string, unknown> = {}, ok?: string) => {
    setBusy(key);
    try {
      const r = await b.call(storeId, action, body);
      if (ok) toast.success(ok);
      return r;
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo');
      return null;
    } finally {
      setBusy(null);
    }
  };
  return { busy, call };
};

function Channels({ b, storeId, config }: { b: ConectaBackend; storeId: string; config: ConectaConfig }) {
  const { busy, call } = useCall(b, storeId);
  const connect = async (ch: ChannelId) => {
    const r = await call(`c_${ch}`, 'connectLink', { channel: ch });
    if (r?.url && r.url !== '#') { openExternal(r.url); toast(`Seguí los pasos en ${CHANNEL_LABEL[ch]} y volvé acá`, { icon: '👉' }); }
    else if (r?.url === '#') toast('En la demo no se conectan cuentas reales', { icon: 'ℹ️' });
  };
  return (
    <Card icon={Link2} title="Cuentas conectadas" hint="Con un toque: entrás con tu cuenta y listo. Tu contraseña nunca pasa por Ventra.">
      <div className="space-y-2.5">
        {READY.map((ch) => {
          const st = config.channels[ch];
          const s = CHANNEL_STYLE[ch];
          const on = !!st?.connected;
          return (
            <div key={ch} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
              <div className="flex items-center gap-3">
                <span className={`w-10 h-10 rounded-xl grid place-items-center ${s.dot}`}><s.icon className="w-5 h-5" /></span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-[14px] text-slate-900 dark:text-white">{CHANNEL_LABEL[ch]}</p>
                  <p className={`text-[12.5px] truncate ${on ? 'text-emerald-700' : 'text-slate-500'}`}>{on ? `Conectado${st?.username ? ` · ${ch === 'ig' ? '@' : ''}${st.username}` : ''}` : 'Sin conectar'}</p>
                </div>
                {on
                  ? <button onClick={() => { if (confirm(`¿Desconectar ${CHANNEL_LABEL[ch]}? La IA deja de contestar por ahí.`)) call(`c_${ch}`, 'disconnect', { channel: ch }, 'Desconectado'); }} disabled={!!busy} className="h-9 px-3 rounded-xl text-[12.5px] font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"><Unplug className="w-4 h-4" /> Desconectar</button>
                  : <button onClick={() => connect(ch)} disabled={!!busy} className="h-9 px-4 rounded-xl bg-slate-900 text-white text-[13px] font-semibold hover:bg-slate-800 flex items-center gap-1.5">{busy === `c_${ch}` ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Conectar</button>}
              </div>
              {on && st?.lastError && <p className="mt-2 text-[12px] text-red-600">Último problema: {st.lastError}</p>}
              {on && (
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <label className="flex items-center gap-3 text-[13.5px]">
                    <span className="flex-1"><b className="font-semibold">La IA contesta los mensajes</b><span className="block text-[12px] text-slate-500">Lo que no sabe te lo pasa.</span></span>
                    <Toggle on={st!.bots.dm} label="La IA contesta los mensajes" disabled={!!busy} onChange={(v) => call(`b_${ch}`, 'settings', { channel: ch, bots: { ...st!.bots, dm: v } }, v ? 'La IA contesta los mensajes' : 'La IA no contesta más los mensajes')} />
                  </label>
                  <label className="flex items-center gap-3 text-[13.5px]">
                    <span className="flex-1"><b className="font-semibold">La IA contesta los comentarios</b><span className="block text-[12px] text-slate-500">Corto y en público; lo largo, por privado.</span></span>
                    <Toggle on={st!.bots.comments} label="La IA contesta los comentarios" disabled={!!busy} onChange={(v) => call(`b_${ch}`, 'settings', { channel: ch, bots: { ...st!.bots, comments: v } }, v ? 'La IA contesta los comentarios' : 'La IA no contesta más los comentarios')} />
                  </label>
                </div>
              )}
            </div>
          );
        })}
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 flex items-center gap-3 opacity-70">
          <span className={`w-10 h-10 rounded-xl grid place-items-center ${CHANNEL_STYLE.wa.dot}`}><CHANNEL_STYLE.wa.icon className="w-5 h-5" /></span>
          <div className="flex-1"><p className="font-semibold text-[14px]">WhatsApp</p><p className="text-[12.5px] text-slate-500">Muy pronto · $15.000 por mes aparte</p></div>
        </div>
      </div>
    </Card>
  );
}

interface AutoProfile { text: string; modes: { caja: boolean; tienda: boolean; agenda: boolean }; primary: 'caja' | 'tienda' | 'agenda' | null; builtAt: number }

/** Lo que la IA sabe sola (firebase/functions/conecta/profile.js): sale de la caja, la tienda online y la agenda */
/** Cuánto usó la IA del cupo del mes (conecta/budget.js). Aparece recién desde la mitad, para no molestar. */
function AiMonth({ b, storeId }: { b: ConectaBackend; storeId: string }) {
  const [m, setM] = useState<{ pct: number; full: boolean } | null>(null);
  useEffect(() => {
    b.call<{ aiMonth?: { pct: number; full: boolean } | null }>(storeId, 'status').then((r) => setM(r?.aiMonth || null)).catch(() => setM(null));
  }, [b, storeId]);
  if (!m || (m.pct < 50 && !m.full)) return null;
  const warn = m.full || m.pct >= 80;
  return (
    <section className={`rounded-2xl border p-4 ${warn ? 'bg-amber-50 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900' : 'bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-800'}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold text-[14.5px] text-slate-900 dark:text-white">Uso de la IA este mes</h2>
        <span className={`text-[13px] font-bold ${warn ? 'text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300'}`}>{m.full ? 'Completo' : `${m.pct}%`}</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-slate-200/70 dark:bg-slate-800 overflow-hidden"><div className={`h-full rounded-full ${warn ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${m.full ? 100 : m.pct}%` }} /></div>
      <p className="mt-2 text-[12.5px] text-slate-600 dark:text-slate-300">
        {m.full ? 'Llegó al tope de este mes: hasta fin de mes los mensajes te llegan a vos para que los contestes. El mes que viene vuelve a contestar sola.'
          : 'Cuando llegue al tope, los mensajes te llegan a vos para que los contestes. El mes que viene arranca de cero.'}
      </p>
    </section>
  );
}

function AutoKnowledge({ b, storeId }: { b: ConectaBackend; storeId: string }) {
  const { busy, call } = useCall(b, storeId);
  const [p, setP] = useState<AutoProfile | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    (async () => {
      const r = await b.call<{ profile: AutoProfile | null }>(storeId, 'profile').catch(() => null);
      if (r?.profile) { setP(r.profile); return; }
      // La primera vez se arma enseguida
      const n = await b.call<{ profile: AutoProfile }>(storeId, 'profileRefresh').catch(() => null);
      setP(n?.profile || null);
    })();
  }, [b, storeId]);
  const refresh = async () => { const r = await call('p', 'profileRefresh', {}, 'Listo: la IA ya sabe lo último'); if (r?.profile) setP(r.profile); };
  const chips = p ? ([
    p.modes.caja && { icon: Store, label: 'Caja del local' },
    p.modes.tienda && { icon: ShoppingBag, label: 'Tienda online' },
    p.modes.agenda && { icon: CalendarDays, label: 'Turnos online' },
  ].filter(Boolean) as { icon: any; label: string }[]) : [];
  const how = p?.modes.agenda ? 'Si te piden un turno, les pasa el link para reservar y nunca promete un horario.'
    : p?.modes.tienda ? 'Si quieren comprar, les pasa el link de tu tienda online para que hagan el pedido.'
      : p?.modes.caja ? 'Contesta precios del local e invita a pasar; si quieren encargar, te lo pasa.' : '';
  return (
    <Card icon={Brain} title="Lo que la IA ya sabe sola" hint="Lo toma de Ventra y se actualiza solo: tus productos y precios, tu tienda, tu agenda, horarios y dirección."
      right={<button onClick={refresh} disabled={!!busy || p === undefined} title="Actualizar" className="h-9 px-3 rounded-xl text-[12.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50"><RefreshCw className={`w-4 h-4 ${busy === 'p' ? 'animate-spin' : ''}`} /> Actualizar</button>}>
      {p === undefined ? <div className="py-6 grid place-items-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
        : !p || !p.text ? <p className="text-[13.5px] text-slate-500">Todavía no encontré datos de tu comercio en Ventra. Cargá tus productos, tu tienda o tu agenda, o contale abajo.</p>
          : (
            <>
              <div className="flex flex-wrap gap-2">
                {chips.map((c) => <span key={c.label} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-[12.5px] font-semibold"><c.icon className="w-3.5 h-3.5" /> {c.label}</span>)}
              </div>
              {how && <p className="mt-2.5 text-[13px] text-slate-600 dark:text-slate-300">{how}</p>}
              <button onClick={() => setOpen((v) => !v)} className="mt-3 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} /> {open ? 'Ocultar' : 'Ver todo lo que sabe'}
              </button>
              {open && <pre className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 text-[12.5px] leading-relaxed text-slate-700 dark:text-slate-200 font-sans">{p.text}</pre>}
              <p className="mt-2 text-[11.5px] text-slate-400">Actualizado {when(p.builtAt)}</p>
            </>
          )}
    </Card>
  );
}

/** "Enseñáselo a la IA": lo que el dueño le enseñó desde las charlas (y lo puede sumar o borrar acá). */
function Learned({ b, storeId, config }: { b: ConectaBackend; storeId: string; config: ConectaConfig }) {
  const { busy, call } = useCall(b, storeId);
  const [list, setList] = useState<Lesson[]>(config.learned || []);
  useEffect(() => setList(config.learned || []), [config.learned]);
  const [add, setAdd] = useState<{ q: string; a: string } | null>(null);
  const [open, setOpen] = useState(false);
  const shown = open ? [...list].reverse() : [...list].reverse().slice(0, 4);
  const save = async () => {
    if (!add) return;
    const r = await call('add', 'teach', add, 'La IA ya lo sabe');
    if (r) { setList(r.learned); setAdd(null); }
  };
  const del = async (x: Lesson) => {
    const r = await call(`d${x.at}`, 'learnedDelete', { at: x.at, q: x.q });
    if (r) setList(r.learned);
  };
  return (
    <Card icon={GraduationCap} title="Lo que aprendió de vos" hint="Cuando contestás algo que la IA no sabía, tocá el birrete y lo aprende: la próxima lo contesta sola."
      right={!add ? <button onClick={() => setAdd({ q: '', a: '' })} className="h-8 px-2.5 rounded-lg text-[12.5px] font-semibold text-violet-700 hover:bg-violet-50 dark:hover:bg-violet-950/40 flex items-center gap-1"><Plus className="w-4 h-4" /> Sumar</button> : null}>
      {add && (
        <div className="mb-3 rounded-xl border border-violet-200 dark:border-violet-900 bg-violet-50/50 dark:bg-violet-950/20 p-3 space-y-2">
          <input value={add.q} onChange={(e) => setAdd({ ...add, q: e.target.value })} maxLength={300} placeholder="Cuando pregunten… (ej.: ¿Tienen cargador de iPhone?)" className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-[13.5px] outline-none focus:ring-2 focus:ring-violet-500/30" />
          <textarea value={add.a} onChange={(e) => setAdd({ ...add, a: e.target.value })} maxLength={800} rows={2} placeholder="Que conteste… (ej.: Sí, tipo C a $8.000)" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-[13.5px] outline-none focus:ring-2 focus:ring-violet-500/30" />
          <div className="flex justify-end gap-2">
            <button onClick={() => setAdd(null)} className="h-9 px-3 rounded-lg text-[13px] font-semibold text-slate-600 hover:bg-white dark:hover:bg-slate-800">Cancelar</button>
            <button onClick={save} disabled={!add.q.trim() || !add.a.trim() || !!busy} className="h-9 px-4 rounded-lg bg-violet-600 text-white text-[13px] font-semibold hover:bg-violet-700 disabled:opacity-40 flex items-center gap-1.5">{busy === 'add' ? <Loader2 className="w-4 h-4 animate-spin" /> : <GraduationCap className="w-4 h-4" />} Enseñar</button>
          </div>
        </div>
      )}
      {list.length === 0 && !add ? (
        <p className="text-[13px] text-slate-500 bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-3">Todavía nada. Cuando la IA te pase una charla y la contestes, te va a ofrecer aprenderlo.</p>
      ) : (
        <ul className="space-y-2">
          {shown.map((x) => (
            <li key={`${x.at}-${x.q}`} className="group rounded-xl border border-slate-100 dark:border-slate-800 px-3 py-2.5 flex gap-3">
              <div className="flex-1 min-w-0 text-[13px]">
                <p className="font-semibold text-slate-800 dark:text-slate-100">{x.q}</p>
                <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words mt-0.5">{x.a}</p>
                {(x.by || x.at) && <p className="text-[11.5px] text-slate-400 mt-1">{x.by ? `${x.by} · ` : ''}{x.at ? when(x.at) : ''}</p>}
              </div>
              <button onClick={() => del(x)} disabled={!!busy} aria-label="Borrar" title="Que no lo use más" className="w-8 h-8 shrink-0 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">{busy === `d${x.at}` ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}</button>
            </li>
          ))}
        </ul>
      )}
      {list.length > 4 && <button onClick={() => setOpen(!open)} className="mt-2 text-[12.5px] font-semibold text-violet-700 hover:underline">{open ? 'Ver menos' : `Ver las ${list.length}`}</button>}
    </Card>
  );
}

function Knowledge({ b, storeId, config }: { b: ConectaBackend; storeId: string; config: ConectaConfig }) {
  const { busy, call } = useCall(b, storeId);
  const [info, setInfo] = useState(config.info || '');
  const [name, setName] = useState(config.ai?.name || '');
  const [seeAll, setSeeAll] = useState(config.team?.seeAll !== false);
  const dirty = info !== (config.info || '') || name !== (config.ai?.name || '');
  return (
    <Card icon={Bot} title="Lo que le contás vos" hint="Lo que no está en Ventra, como se lo contarías a un empleado nuevo. Si dice otra cosa que lo automático, vale esto.">
      <textarea value={info} onChange={(e) => setInfo(e.target.value)} rows={8} maxLength={6000}
        placeholder={'Horario: lunes a sábado de 8 a 22.\nEnvíos: por GO, a todo el barrio.\nPagos: efectivo, transferencia (alias …) y Mercado Pago.'}
        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-[14px] leading-relaxed outline-none focus:ring-2 focus:ring-emerald-500/30" />
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[180px]">
          <span className="text-[12.5px] font-semibold text-slate-600 dark:text-slate-300">Nombre de la asistente (opcional)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="Ej.: Pauli" className="mt-1 w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-[14px] outline-none focus:ring-2 focus:ring-emerald-500/30" />
        </label>
        <button onClick={() => call('k', 'settings', { info, ai: { name } }, 'Guardado: la IA ya lo sabe')} disabled={!dirty || !!busy}
          className="h-10 px-4 rounded-xl bg-emerald-600 text-white text-[13.5px] font-semibold hover:bg-emerald-700 disabled:opacity-40 flex items-center gap-1.5">{busy === 'k' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar</button>
      </div>
      <label className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3 text-[13.5px]">
        <span className="flex-1"><b className="font-semibold">Los empleados ven todas las charlas</b><span className="block text-[12px] text-slate-500">Apagado: cada uno ve las suyas y las que no tienen a nadie.</span></span>
        <Toggle on={seeAll} label="Los empleados ven todas las charlas" onChange={(v) => { setSeeAll(v); call('t', 'settings', { team: { seeAll: v } }, 'Guardado'); }} />
      </label>
    </Card>
  );
}

function Keywords({ b, storeId, config }: { b: ConectaBackend; storeId: string; config: ConectaConfig }) {
  const { busy, call } = useCall(b, storeId);
  const [list, setList] = useState<Keyword[]>(config.keywords || []);
  const set = (i: number, patch: Partial<Keyword>) => setList((l) => l.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const dirty = JSON.stringify(list) !== JSON.stringify(config.keywords || []);
  return (
    <Card icon={KeyRound} title="Palabras clave en comentarios" hint='"Comentá PRECIO y te lo mando por privado": cuando alguien comenta la palabra, le contesta en público y le manda el mensaje por privado. Sin IA.'>
      <div className="space-y-3">
        {list.map((k, i) => (
          <div key={i} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <input value={k.word} onChange={(e) => set(i, { word: e.target.value.toUpperCase().slice(0, 30) })} placeholder="PALABRA" className="flex-1 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-[14px] font-bold tracking-wide outline-none" />
              <Toggle on={k.on !== false} label="Activa" onChange={(v) => set(i, { on: v })} />
              <button onClick={() => setList((l) => l.filter((_, j) => j !== i))} aria-label="Borrar" className="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"><Trash2 className="w-4 h-4" /></button>
            </div>
            <input value={k.reply} onChange={(e) => set(i, { reply: e.target.value.slice(0, 300) })} placeholder="Respuesta pública (ej.: ¡Te escribí por privado! 🙌)" className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-[13.5px] outline-none" />
            <textarea value={k.dm} onChange={(e) => set(i, { dm: e.target.value.slice(0, 900) })} rows={2} placeholder="Mensaje por privado (lo que le querés mandar)" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-[13.5px] outline-none" />
          </div>
        ))}
        <div className="flex gap-2">
          {list.length < 20 && <button onClick={() => setList((l) => [...l, { word: '', reply: '', dm: '', on: true }])} className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"><Plus className="w-4 h-4" /> Agregar palabra</button>}
          {dirty && <button onClick={() => call('kw', 'settings', { keywords: list.filter((k) => k.word.trim() && k.dm.trim()) }, 'Palabras clave guardadas')} disabled={!!busy} className="h-10 px-4 rounded-xl bg-emerald-600 text-white text-[13.5px] font-semibold hover:bg-emerald-700 flex items-center gap-1.5">{busy === 'kw' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar</button>}
        </div>
      </div>
    </Card>
  );
}

interface TestMsg { by: 'user' | 'bot'; text: string; handoff?: boolean }
function TestChat({ b, storeId, config }: { b: ConectaBackend; storeId: string; config: ConectaConfig }) {
  const [msgs, setMsgs] = useState<TestMsg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [msgs.length, busy]);
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    const next = [...msgs, { by: 'user' as const, text: t }];
    setMsgs(next); setText(''); setBusy(true);
    try {
      const r = await b.call(storeId, 'testChat', { messages: next.map((m) => ({ by: m.by, text: m.text })) });
      setMsgs((m) => [...m, { by: 'bot', text: r.text || '(no contestaría)', handoff: r.action === 'handoff' }]);
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card icon={Sparkles} title="Probá la IA" hint="Escribile como si fueras un cliente. No se le manda nada a nadie." right={msgs.length ? <button onClick={() => setMsgs([])} className="text-[12.5px] font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1"><RotateCcw className="w-3.5 h-3.5" /> De nuevo</button> : null}>
      <div ref={listRef} className="h-64 overflow-y-auto rounded-xl bg-[#F6F8F7] dark:bg-slate-950 p-3 space-y-2">
        {msgs.length === 0 && <p className="text-center text-[13px] text-slate-400 pt-20">Probá: “¿hasta qué hora abren?”{config.ai?.name ? ` · contesta ${config.ai.name}` : ''}</p>}
        {msgs.map((m, i) => (
          <div key={i} className={`flex ${m.by === 'user' ? 'justify-start' : 'justify-end'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-[14px] ${m.by === 'user' ? 'bg-white dark:bg-slate-800' : 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-900'}`}>
              {m.text}
              {m.handoff && <p className="mt-1 text-[11.5px] font-semibold text-amber-700">→ Acá te la pasaría a vos (te avisa al celular)</p>}
            </div>
          </div>
        ))}
        {busy && <div className="flex justify-end"><span className="rounded-2xl px-3 py-2 bg-emerald-50 dark:bg-emerald-950/50"><Loader2 className="w-4 h-4 animate-spin text-emerald-600" /></span></div>}
      </div>
      <div className="mt-2 flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} placeholder="Escribí como un cliente…" className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-[14px] outline-none focus:ring-2 focus:ring-emerald-500/30" />
        <button onClick={send} disabled={!text.trim() || busy} aria-label="Enviar" className="w-10 h-10 rounded-xl bg-emerald-600 text-white grid place-items-center disabled:opacity-40"><Send className="w-[18px] h-[18px]" /></button>
      </div>
    </Card>
  );
}

function QuickReplies({ b, storeId }: { b: ConectaBackend; storeId: string }) {
  const { busy, call } = useCall(b, storeId);
  const [list, setList] = useState<QuickReply[]>([]);
  const [edit, setEdit] = useState<{ id?: string; shortcut: string; text: string } | null>(null);
  useEffect(() => b.quickReplies(storeId, setList), [b, storeId]);
  const save = async () => {
    if (!edit) return;
    if (await call('q', 'quickSave', edit, 'Respuesta rápida guardada')) setEdit(null);
  };
  return (
    <Card icon={Zap} title="Respuestas rápidas" hint='Al contestar, escribí "/" y el atajo para pegarla.' right={!edit ? <button onClick={() => setEdit({ shortcut: '', text: '' })} className="h-8 px-2.5 rounded-lg text-[12.5px] font-semibold text-emerald-700 hover:bg-emerald-50 flex items-center gap-1"><Plus className="w-4 h-4" /> Nueva</button> : null}>
      {edit && (
        <div className="mb-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/30 p-3 space-y-2">
          <div className="flex items-center gap-1"><span className="font-bold text-emerald-700">/</span>
            <input value={edit.shortcut} onChange={(e) => setEdit({ ...edit, shortcut: e.target.value.replace(/^\//, '').toLowerCase().replace(/\s+/g, '').slice(0, 20) })} placeholder="alias" className="flex-1 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[14px] outline-none" /></div>
          <textarea value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value.slice(0, 1000) })} rows={3} placeholder="Nuestro alias es …" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-[13.5px] outline-none" />
          <div className="flex justify-end gap-2">
            <button onClick={() => setEdit(null)} className="h-9 px-3 rounded-lg text-[13px] font-semibold text-slate-500">Cancelar</button>
            <button onClick={save} disabled={!edit.shortcut || !edit.text.trim() || !!busy} className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-[13px] font-semibold disabled:opacity-40">{busy === 'q' ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </div>
      )}
      {list.length === 0 && !edit && <p className="text-[13px] text-slate-500">Todavía no hay. Sumá las que más repetís: alias, horario, envíos.</p>}
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {list.map((q) => (
          <div key={q.id} className="py-2.5 flex items-start gap-2">
            <button onClick={() => setEdit({ id: q.id, shortcut: q.shortcut, text: q.text })} className="flex-1 text-left text-[13.5px]"><b className="text-emerald-700 dark:text-emerald-300">/{q.shortcut}</b> <span className="text-slate-600 dark:text-slate-300">{q.text}</span></button>
            <button onClick={() => call('qd', 'quickDelete', { id: q.id }, 'Borrada')} aria-label="Borrar" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
    </Card>
  );
}

function ActivityLog({ b, storeId }: { b: ConectaBackend; storeId: string }) {
  const [list, setList] = useState<Activity[] | null>(null);
  const load = () => b.call<{ activity: Activity[] }>(storeId, 'activity').then((r) => setList(r.activity || [])).catch(() => setList([]));
  useEffect(() => { load(); }, [b, storeId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card icon={History} title="Quién hizo qué" hint="Lo que hicieron vos, tu equipo y la IA.">
      {list == null ? <Loader2 className="w-5 h-5 animate-spin text-slate-400" /> : list.length === 0 ? <p className="text-[13px] text-slate-500">Todavía no hay movimientos.</p> : (
        <ul className="space-y-1.5 max-h-72 overflow-y-auto">
          {list.map((a, i) => (
            <li key={i} className="flex gap-2 text-[13px]">
              <span className="text-slate-400 w-16 shrink-0">{when(a.at)}</span>
              <span className="text-slate-700 dark:text-slate-200"><b className="font-semibold">{a.by === 'bot' ? 'La IA' : a.by}</b> {a.action}{a.detail ? ` (${a.detail})` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
