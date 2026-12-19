import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeft, Bot, Check, CheckCheck, Clock, Loader2, Lock, MessageSquareQuote, RotateCcw, Send, Sparkles, StickyNote, UserRound, XCircle, BotOff, AlertTriangle, GraduationCap, X } from 'lucide-react';
import type { ConectaBackend, ConectaConv, ConectaMsg, QuickReply, Assignee } from '../../services/conecta';
import { CHANNEL_LABEL, displayName, windowLeft } from '../../services/conecta';
import { Avatar, ChannelBadge, left, when } from './common';

interface Props {
  b: ConectaBackend; storeId: string; conv: ConectaConv; quick: QuickReply[]; team: Assignee[];
  me: Assignee; owner?: boolean; onBack?: () => void; onToggleContact: () => void;
}

/** Lo que preguntó el cliente antes del mensaje idx (sus mensajes seguidos, sin los avisos de adjuntos). */
function questionBefore(msgs: ConectaMsg[], idx: number): string {
  const out: string[] = [];
  let i = idx - 1;
  while (i >= 0 && msgs[i].by !== 'user') i--;
  for (; i >= 0 && (msgs[i].by === 'user' || msgs[i].by === 'note'); i--) {
    if (msgs[i].by !== 'user') continue;
    const t = msgs[i].text.replace(/^\((respondió una historia|comentó en una publicación)\)\s*/, '').replace(/^\(mandó (una foto|fotos|un adjunto)\)$/, '').trim();
    if (t) out.unshift(t);
  }
  return out.join(' ').slice(0, 300);
}
/** Saca el saludo con nombre del principio ("¡Hola Lucía! ", "Buenas Marcelo, "): lo aprendido es para todos. */
const noGreeting = (t: string) => t.replace(/^\s*¡?\s*(hola|buenas( tardes| noches| días)?|buen día)\b[^!.,\n]{0,30}[!.,]+\s*/i, '').replace(/^./, (c) => c.toUpperCase()).trim() || t;
const MEDIA_LABEL: Record<string, string> = { image: 'una foto', video: 'un video', audio: 'un audio', file: 'un archivo', sticker: 'un sticker', share: 'una publicación', reel: 'un reel', ig_reel: 'un reel', story_mention: 'una mención en su historia', fallback: 'un adjunto' };

const BOT_PAUSED = (c: ConectaConv) => c.botOff || (c.pausedUntil != null && c.pausedUntil > Date.now());

/** Una charla: los mensajes, quién la atiende y la caja para contestar (o dejar una nota interna). */
export default function ConectaThread({ b, storeId, conv, quick, team, me, owner = false, onBack, onToggleContact }: Props) {
  const [msgs, setMsgs] = useState<ConectaMsg[] | null>(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const [busy, setBusy] = useState<string | null>(null);
  const [pickIdx, setPickIdx] = useState(0);
  // "Enseñáselo a la IA": la barra que aparece después de contestar algo que la IA no sabía, y el editor
  const [offer, setOffer] = useState<{ q: string; a: string } | null>(null);
  const [lesson, setLesson] = useState<{ q: string; a: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const name = displayName(conv);

  useEffect(() => {
    setMsgs(null); setText(''); setMode('reply'); setOffer(null); setLesson(null);
    const off = b.messages(storeId, conv.id, setMsgs);
    return off;
  }, [b, storeId, conv.id]);

  // Al abrirla queda leída
  useEffect(() => {
    if (conv.unread > 0) b.call(storeId, 'read', { id: conv.id }).catch(() => {});
  }, [b, storeId, conv.id, conv.unread]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs?.length]);

  const run = async (key: string, action: string, body: Record<string, unknown> = {}, okMsg?: string) => {
    setBusy(key);
    try {
      const r = await b.call(storeId, action, { id: conv.id, ...body });
      if (okMsg) toast.success(okMsg);
      return r;
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo');
      return null;
    } finally {
      setBusy(null);
    }
  };

  // Ventana de 24 h del canal
  const wl = windowLeft(conv);
  const closedWindow = wl != null && wl <= 0;
  const commentOnly = !!conv.comment;
  const canReply = !commentOnly && !closedWindow;

  // Respuestas rápidas: escribir "/" y el atajo
  const slash = mode === 'reply' && /^\/\S*$/.test(text) ? text.slice(1).toLowerCase() : null;
  const picks = useMemo(() => (slash == null ? [] : quick.filter((q) => q.shortcut.startsWith(slash) || q.text.toLowerCase().includes(slash)).slice(0, 6)), [slash, quick]);
  useEffect(() => setPickIdx(0), [slash]);
  const usePick = (q: QuickReply) => { setText(q.text); setTimeout(() => inputRef.current?.focus(), 0); };

  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    if (mode === 'note') {
      if (await run('send', 'note', { text: t })) setText('');
      return;
    }
    if (!canReply) return;
    const waiting = conv.needsHuman;
    if (await run('send', 'reply', { text: t })) {
      setText('');
      // La IA no lo sabía: que el dueño se lo enseñe con un toque
      const q = msgs ? questionBefore(msgs, msgs.length) : '';
      if (owner && waiting && q) setOffer({ q: noGreeting(q), a: noGreeting(t) });
    }
  };
  const teachFrom = (idx: number) => {
    if (!msgs) return;
    setLesson({ q: noGreeting(questionBefore(msgs, idx)), a: noGreeting(msgs[idx].text) });
  };

  const suggest = async () => {
    const r = await run('suggest', 'suggest');
    if (r?.text) { setMode('reply'); setText(r.text); setTimeout(() => inputRef.current?.focus(), 0); }
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (picks.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setPickIdx((i) => (i + 1) % picks.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setPickIdx((i) => (i - 1 + picks.length) % picks.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); usePick(picks[pickIdx]); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  const assignTo = (id: string) => {
    const to = id === '' ? null : team.find((t) => t.id === id) || null;
    run('assign', 'assign', { to }, to ? `Asignada a ${to.name}` : 'Sin asignar');
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#F6F8F7] dark:bg-slate-950">
      {/* Encabezado */}
      <div className="flex items-center gap-3 px-3 sm:px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        {onBack && <button onClick={onBack} aria-label="Volver" className="md:hidden w-9 h-9 -ml-1 grid place-items-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"><ArrowLeft className="w-5 h-5" /></button>}
        <button onClick={onToggleContact} className="flex items-center gap-3 min-w-0 text-left">
          <Avatar name={name} pic={conv.pic} ch={conv.channel} size={38} />
          <span className="min-w-0">
            <span className="block font-bold text-[15px] text-slate-900 dark:text-white truncate">{name}</span>
            <span className="block text-[12px] text-slate-500 truncate">
              {CHANNEL_LABEL[conv.channel]}{conv.comment ? ' · comentario' : conv.fromComment ? ' · vino de un comentario' : ''}
              {conv.status === 'closed' ? ' · cerrada' : conv.needsHuman ? ' · espera a una persona' : BOT_PAUSED(conv) ? ' · IA en pausa' : ' · contesta la IA'}
            </span>
          </span>
        </button>
        <div className="ml-auto flex items-center gap-1.5">
          <label className={`relative h-9 rounded-xl border flex items-center gap-1.5 pl-2.5 pr-2.5 text-[13px] font-semibold cursor-pointer ${conv.assignee ? 'border-sky-200 bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200 dark:border-sky-900' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`} title="Quién la atiende">
            <UserRound className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline max-w-[110px] truncate">{conv.assignee ? (conv.assignee.id === me.id ? 'Yo' : conv.assignee.name) : 'Asignar'}</span>
            <select value={conv.assignee?.id || ''} onChange={(e) => assignTo(e.target.value)} disabled={busy === 'assign'} aria-label="Quién la atiende" className="absolute inset-0 opacity-0 cursor-pointer">
              <option value="">Sin asignar</option>
              {team.map((t) => <option key={t.id} value={t.id}>{t.id === me.id ? `${t.name} (yo)` : t.name}</option>)}
            </select>
          </label>
          {conv.status === 'closed'
            ? <button onClick={() => run('close', 'reopen', {}, 'Charla abierta')} title="Volver a abrir la charla" className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"><RotateCcw className="w-4 h-4" /> <span className="hidden sm:inline">Reabrir</span></button>
            : <button onClick={() => run('close', 'close', {}, 'Charla terminada')} title="Ya está resuelta: pasa a Cerradas" className="h-9 px-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-[13px] font-semibold flex items-center gap-1.5 hover:bg-emerald-100"><CheckCheck className="w-4 h-4" /> <span className="hidden sm:inline">Terminar</span></button>}
        </div>
      </div>

      {/* Avisos */}
      {conv.needsHuman && conv.status !== 'closed' && (
        <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-[13px] border-b border-amber-200/70">
          <UserRound className="w-4 h-4 shrink-0" />
          <span className="flex-1">La IA te la pasó{conv.needsHumanWhy ? ` (${conv.needsHumanWhy})` : ''}: espera que le conteste una persona.</span>
          <button onClick={() => run('done', 'state', { done: true }, 'Marcada como atendida')} className="font-semibold underline underline-offset-2 shrink-0">Ya está</button>
        </div>
      )}
      {wl != null && wl > 0 && wl < 3 * 3600e3 && (
        <div className="flex items-center gap-2 px-4 py-2 bg-orange-50 dark:bg-orange-950/40 text-orange-900 dark:text-orange-200 text-[13px] border-b border-orange-200/70">
          <Clock className="w-4 h-4 shrink-0" /> Quedan {left(wl)} para contestarle por {CHANNEL_LABEL[conv.channel]}.
        </div>
      )}

      {/* Mensajes */}
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4 space-y-2">
        {msgs == null && <div className="grid place-items-center h-full text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>}
        {msgs?.map((m, i) => {
          const prev = msgs[i - 1];
          const gap = !prev || m.at - prev.at > 30 * 60e3;
          return (
            <div key={m.id}>
              {gap && <p className="text-center text-[11.5px] text-slate-400 my-3">{new Date(m.at).toLocaleString('es-AR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>}
              <Bubble m={m} onTeach={owner && m.by === 'human' && m.text ? () => teachFrom(i) : undefined} />
            </div>
          );
        })}
      </div>

      {offer && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-violet-50 dark:bg-violet-950/40 border-t border-violet-200 dark:border-violet-900 text-[13px] text-violet-950 dark:text-violet-100">
          <GraduationCap className="w-4 h-4 shrink-0 text-violet-600" />
          <span className="flex-1 min-w-[200px]">La IA no sabía esto. <b>¿Que lo conteste sola la próxima vez?</b></span>
          <button onClick={() => { setLesson(offer); setOffer(null); }} className="h-8 px-3 rounded-lg bg-violet-600 text-white font-semibold hover:bg-violet-700">Enseñáselo</button>
          <button onClick={() => setOffer(null)} aria-label="Ahora no" className="h-8 w-8 grid place-items-center rounded-lg hover:bg-violet-100 dark:hover:bg-violet-900/50"><X className="w-4 h-4" /></button>
        </div>
      )}
      {lesson && <TeachModal b={b} storeId={storeId} initial={lesson} onClose={() => setLesson(null)} />}

      {/* Para contestar */}
      <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-3 sm:px-4 pt-2 pb-3">
        <div className="flex items-center gap-2 mb-2">
          <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button onClick={() => setMode('reply')} className={`h-8 px-3 rounded-[10px] text-[13px] font-semibold flex items-center gap-1.5 transition-all ${mode === 'reply' ? 'bg-white dark:bg-slate-900 shadow-sm text-emerald-700 dark:text-emerald-300' : 'text-slate-500'}`}><Send className="w-3.5 h-3.5" /> Responder</button>
            <button onClick={() => setMode('note')} className={`h-8 px-3 rounded-[10px] text-[13px] font-semibold flex items-center gap-1.5 transition-all ${mode === 'note' ? 'bg-white dark:bg-slate-900 shadow-sm text-yellow-700 dark:text-yellow-300' : 'text-slate-500'}`}><StickyNote className="w-3.5 h-3.5" /> Nota</button>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            {canReply && mode === 'reply' && (
              <button onClick={suggest} disabled={!!busy} className="h-8 px-3 rounded-xl whitespace-nowrap text-[13px] font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100 flex items-center gap-1.5">
                {busy === 'suggest' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Sugerir
              </button>
            )}
            {!commentOnly && (BOT_PAUSED(conv)
              ? <button onClick={() => run('bot', 'state', { toBot: true }, 'La IA vuelve a contestar')} title="Que la IA vuelva a contestar esta charla" className="h-8 px-3 rounded-xl whitespace-nowrap text-[13px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 flex items-center gap-1.5"><Bot className="w-4 h-4" /> <span className="hidden md:inline">Que siga la IA</span></button>
              : <button onClick={() => run('bot', 'state', { botOff: true }, 'La IA no contesta más esta charla')} title="Que la IA no conteste más esta charla" className="h-8 px-3 rounded-xl whitespace-nowrap text-[13px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 flex items-center gap-1.5"><BotOff className="w-4 h-4" /> <span className="hidden md:inline">Pausar IA</span></button>)}
          </div>
        </div>
        {mode === 'reply' && commentOnly ? (
          <p className="flex items-center gap-2 text-[13px] text-slate-500 bg-slate-50 dark:bg-slate-800 rounded-xl px-3 py-3"><Lock className="w-4 h-4 shrink-0" /> Es un comentario público: contestalo desde {CHANNEL_LABEL[conv.channel]}. Si te escribe por privado, la charla aparece acá.</p>
        ) : mode === 'reply' && closedWindow ? (
          <p className="flex items-center gap-2 text-[13px] text-slate-600 bg-slate-50 dark:bg-slate-800 rounded-xl px-3 py-3"><AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" /> Pasaron más de 24 h desde su último mensaje: {CHANNEL_LABEL[conv.channel]} no deja escribirle hasta que vuelva a escribir. Podés dejar una nota interna.</p>
        ) : (
          <div className="relative">
            {picks.length > 0 && (
              <div className="absolute bottom-full mb-2 left-0 right-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg overflow-hidden z-10">
                <p className="px-3 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">Respuestas rápidas</p>
                {picks.map((q, i) => (
                  <button key={q.id} onMouseDown={(e) => { e.preventDefault(); usePick(q); }} className={`w-full text-left px-3 py-2 text-[13px] ${i === pickIdx ? 'bg-emerald-50 dark:bg-emerald-900/30' : ''}`}>
                    <b className="text-emerald-700 dark:text-emerald-300">/{q.shortcut}</b> <span className="text-slate-600 dark:text-slate-300">{q.text.slice(0, 90)}</span>
                  </button>
                ))}
              </div>
            )}
            <div className={`flex items-end gap-2 rounded-2xl border px-3 py-2 ${mode === 'note' ? 'bg-yellow-50 border-yellow-300 dark:bg-yellow-950/30 dark:border-yellow-800' : 'bg-white border-slate-300 dark:bg-slate-900 dark:border-slate-700'} focus-within:ring-2 focus-within:ring-emerald-500/30`}>
              <textarea ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} rows={Math.min(5, Math.max(1, text.split('\n').length + Math.floor(text.length / 48)))}
                placeholder={mode === 'note' ? 'Nota para tu equipo (el cliente no la ve)…' : quick.length ? 'Escribí tu respuesta… (con / elegís una respuesta rápida)' : 'Escribí tu respuesta…'}
                className="flex-1 resize-none bg-transparent outline-none text-[14.5px] leading-snug py-1 max-h-32" />
              <button onClick={send} disabled={!text.trim() || !!busy} aria-label={mode === 'note' ? 'Guardar nota' : 'Enviar'}
                className={`w-10 h-10 rounded-xl grid place-items-center text-white shrink-0 disabled:opacity-40 ${mode === 'note' ? 'bg-yellow-500 hover:bg-yellow-600' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
                {busy === 'send' ? <Loader2 className="w-5 h-5 animate-spin" /> : mode === 'note' ? <Check className="w-5 h-5" /> : <Send className="w-[18px] h-[18px]" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Editor de "Enseñáselo a la IA": la pregunta del cliente y la respuesta del comercio, editables antes de guardar. */
function TeachModal({ b, storeId, initial, onClose }: { b: ConectaBackend; storeId: string; initial: { q: string; a: string }; onClose: () => void }) {
  const [q, setQ] = useState(initial.q);
  const [a, setA] = useState(initial.a);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await b.call(storeId, 'teach', { q, a });
      toast.success('Listo: la próxima la contesta la IA');
      onClose();
    } catch (e: any) { toast.error(e?.message || 'No se pudo'); }
    finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4 bg-slate-900/40" onClick={onClose}>
      <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 shadow-2xl p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-2xl bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 grid place-items-center shrink-0"><GraduationCap className="w-5 h-5" /></span>
          <div className="flex-1 min-w-0">
            <h2 className="font-bold text-[17px] text-slate-900 dark:text-white">Enseñáselo a la IA</h2>
            <p className="text-[13px] text-slate-500">Si otro cliente pregunta lo mismo, contesta así sola. Lo podés borrar en Ajustes.</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-4 h-4" /></button>
        </div>
        <label className="block mt-4">
          <span className="text-[12.5px] font-semibold text-slate-600 dark:text-slate-300">Cuando pregunten</span>
          <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2} maxLength={300} placeholder="¿Tienen cargador de iPhone?"
            className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-[14px] outline-none focus:ring-2 focus:ring-violet-500/30" />
        </label>
        <label className="block mt-3">
          <span className="text-[12.5px] font-semibold text-slate-600 dark:text-slate-300">Que conteste</span>
          <textarea value={a} onChange={(e) => setA(e.target.value)} rows={3} maxLength={800}
            className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-[14px] outline-none focus:ring-2 focus:ring-violet-500/30" />
          <span className="block mt-1 text-[12px] text-slate-500">Sacá lo que sea solo para este cliente (su nombre, su pedido).</span>
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="h-10 px-4 rounded-xl text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800">Cancelar</button>
          <button onClick={save} disabled={busy || !q.trim() || !a.trim()} className="h-10 px-5 rounded-xl bg-violet-600 text-white text-[13.5px] font-semibold hover:bg-violet-700 disabled:opacity-40 flex items-center gap-1.5">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GraduationCap className="w-4 h-4" />} Enseñar
          </button>
        </div>
      </div>
    </div>
  );
}

function Bubble({ m, onTeach }: { m: ConectaMsg; onTeach?: () => void }) {
  const time = new Date(m.at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  if (m.by === 'note') {
    return (
      <div className="mx-auto max-w-[85%] sm:max-w-[70%] rounded-xl bg-yellow-100 dark:bg-yellow-900/40 border border-yellow-200 dark:border-yellow-800 px-3 py-2 text-[13.5px] text-yellow-950 dark:text-yellow-100">
        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-yellow-700 dark:text-yellow-300 mb-0.5"><StickyNote className="w-3 h-3" /> Nota interna{m.who ? ` · ${m.who}` : ''}</p>
        <p className="whitespace-pre-wrap break-words">{m.text}</p>
        <p className="text-[10.5px] text-yellow-700/70 text-right mt-0.5">{time}</p>
      </div>
    );
  }
  const mine = m.by !== 'user';
  const pics = m.images || [];
  // Lo que no se puede mostrar acá (audios, videos, archivos; las fotos que no se guardaron)
  const others = (m.attachments || []).filter((a) => !(a === 'image' && pics.length));
  const tag = m.by === 'bot' ? 'IA' : m.by === 'auto' ? 'Automático' : m.by === 'human' ? m.who || (m.via ? `desde ${m.via}` : 'Vos') : null;
  return (
    <div className={`group flex items-center gap-1.5 ${mine ? 'justify-end' : 'justify-start'}`}>
      {onTeach && (
        <button onClick={onTeach} title="Enseñáselo a la IA: que lo conteste sola la próxima" aria-label="Enseñáselo a la IA"
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity w-8 h-8 rounded-full grid place-items-center text-violet-600 bg-white dark:bg-slate-900 shadow-sm border border-violet-100 dark:border-violet-900 hover:bg-violet-50 shrink-0">
          <GraduationCap className="w-4 h-4" />
        </button>
      )}
      <div className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2 text-[14.5px] leading-snug shadow-sm ${mine
        ? m.by === 'bot' ? 'bg-emerald-50 dark:bg-emerald-950/50 text-slate-900 dark:text-emerald-50 border border-emerald-200/70 dark:border-emerald-900 rounded-br-md' : 'bg-emerald-600 text-white rounded-br-md'
        : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-md'}`}>
        {tag && <p className={`flex items-center gap-1 text-[11px] font-bold mb-0.5 ${m.by === 'human' ? 'text-emerald-100' : 'text-emerald-700 dark:text-emerald-300'}`}>{m.by === 'bot' ? <Bot className="w-3 h-3" /> : m.by === 'auto' ? <MessageSquareQuote className="w-3 h-3" /> : null}{tag}</p>}
        {pics.length > 0 && (
          <div className={`grid gap-1.5 mb-1.5 -mx-1 ${pics.length > 1 ? 'grid-cols-2' : ''}`}>
            {pics.map((u) => (
              <a key={u} href={u} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-700">
                <img src={u} alt="Foto que mandó" loading="lazy" className="w-full max-h-64 object-cover hover:opacity-90" />
              </a>
            ))}
          </div>
        )}
        {m.text && !(pics.length && /^\(mandó (una foto|fotos)\)$/.test(m.text)) ? <p className="whitespace-pre-wrap break-words">{m.text}</p> : null}
        {others.length > 0 && <p className={`text-[12.5px] italic ${mine ? '' : 'text-slate-500'}`}>📎 Mandó {others.map((a) => MEDIA_LABEL[a] || 'un adjunto').join(', ')} (miralo en {m.by === 'user' ? 'la app del canal' : 'el canal'})</p>}
        <p className={`text-[10.5px] text-right mt-0.5 ${m.by === 'human' ? 'text-emerald-100/80' : 'text-slate-400'}`}>{time}</p>
      </div>
    </div>
  );
}

/** Ficha del cliente (columna derecha en la PC) */
export function ContactCard({ conv, onClose, msgs }: { conv: ConectaConv; onClose?: () => void; msgs?: number }) {
  const name = displayName(conv);
  return (
    <div className="h-full overflow-y-auto p-4 space-y-4 bg-white dark:bg-slate-900">
      <div className="flex items-start justify-between">
        <span className="text-[12px] font-bold uppercase tracking-wide text-slate-400">Cliente</span>
        {onClose && <button onClick={onClose} aria-label="Cerrar ficha" className="text-slate-400 hover:text-slate-600"><XCircle className="w-5 h-5" /></button>}
      </div>
      <div className="flex flex-col items-center text-center gap-2">
        <Avatar name={name} pic={conv.pic} size={72} />
        <div>
          <p className="font-bold text-[16px] text-slate-900 dark:text-white">{name}</p>
          {conv.username && conv.name && <p className="text-[13px] text-slate-500">@{conv.username}</p>}
        </div>
      </div>
      <dl className="text-[13px] divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl">
        <Row k="Canal"><span className="inline-flex items-center gap-1.5"><ChannelBadge ch={conv.channel} size={16} /> {CHANNEL_LABEL[conv.channel]}</span></Row>
        <Row k="Último mensaje">{conv.last ? when(conv.last.at) : '—'}</Row>
        {conv.lastInboundAt && <Row k="Escribió por última vez">{when(conv.lastInboundAt)}</Row>}
        {conv.lastIntent && <Row k="Quería">{({ consulta: 'Preguntar algo', pedido: 'Hacer un pedido', reclamo: 'Un reclamo', elogio: 'Felicitar', turno: 'Un turno', precio: 'Saber un precio' } as Record<string, string>)[conv.lastIntent] || conv.lastIntent}</Row>}
        <Row k="La atiende">{conv.assignee?.name || 'Nadie todavía'}</Row>
        {conv.fromComment && <Row k="Origen">Comentó en una publicación</Row>}
        {msgs != null && <Row k="Mensajes">{msgs}</Row>}
      </dl>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3 px-3 py-2"><dt className="text-slate-500">{k}</dt><dd className="font-medium text-slate-800 dark:text-slate-200 text-right">{children}</dd></div>;
}
