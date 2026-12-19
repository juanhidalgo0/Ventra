import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Clapperboard, ImagePlus, Image as ImageIcon, Loader2, Palette, Send, Sparkles, Trash2, X, CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ConectaBackend } from '../../services/conecta';

// ─── Lo que devuelve la nube (firebase/functions/conecta/studio.js) ───
export interface LearnedStyle {
  resumen: string;
  diseno: 'nocturno' | 'precio' | 'invitacion' | null;
  fondoClaro: boolean | null;
  colorAcento: string | null;
  precioGrande: boolean;
  tono: string;
  emojis: 'nada' | 'pocos' | 'muchos';
  hashtags: string[];
  frases: string[];
  examples: number;
  learnedAt: number;
}

const DESIGN_NAME: Record<string, string> = { nocturno: 'Oscuro, de noche', precio: 'Claro, de oferta', invitacion: 'Tranquilo, que invita' };
const EMOJI_NAME: Record<string, string> = { nada: 'Sin emojis', pocos: 'Pocos emojis', muchos: 'Muchos emojis' };

/**
 * Foto del celular o la PC → JPEG liviano (máx. 1600 px) como data URL. La nube la termina de acomodar a la medida
 * de Instagram (studio.js): así no viajan fotos de 10 MB.
 */
export function prepImage(file: File, max = 1600): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) { reject(new Error('Eso no es una imagen')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No pude abrir esa imagen')); };
    img.src = url;
  });
}

async function pickFiles(files: FileList | null, room: number): Promise<string[]> {
  const list = Array.from(files || []).slice(0, Math.max(0, room));
  const out: string[] = [];
  for (const f of list) { try { out.push(await prepImage(f)); } catch (e: any) { toast.error(e?.message || 'No pude abrir una imagen'); } }
  return out;
}

// ─── Publicación hecha a mano ───
export function Composer({ b, storeId, igOn, onClose, onDone }: { b: ConectaBackend; storeId: string; igOn: boolean; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<'post' | 'story'>('post');
  const [images, setImages] = useState<string[]>([]);
  const [caption, setCaption] = useState('');
  const [hint, setHint] = useState('');
  const [when, setWhen] = useState<'now' | 'later'>('later');
  const [at, setAt] = useState(() => {
    const d = new Date(Date.now() + 2 * 3600e3); d.setMinutes(0, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const max = type === 'story' ? 1 : 10;
  useEffect(() => { if (type === 'story' && images.length > 1) setImages((l) => l.slice(0, 1)); }, [type]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const add = async (files: FileList | null) => {
    setLoading(true);
    const more = await pickFiles(files, max - images.length);
    setImages((l) => [...l, ...more].slice(0, max));
    setLoading(false);
  };
  const move = (i: number, d: number) => setImages((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const write = async () => {
    if (!images.length) { toast.error('Primero poné una imagen'); return; }
    setBusy('ai');
    try { const r = await b.call<{ caption: string }>(storeId, 'postCaption', { images: [images[0]], type, hint }); setCaption(r.caption); }
    catch (e: any) { toast.error(e?.message || 'No se pudo'); } finally { setBusy(null); }
  };
  const save = async () => {
    if (!images.length) { toast.error('Poné al menos una imagen'); return; }
    const t = when === 'now' ? 'now' : new Date(at).getTime();
    if (t !== 'now' && !(t > Date.now() + 60e3)) { toast.error('Elegí un horario que todavía no pasó'); return; }
    setBusy('save');
    try {
      const r = await b.call<{ id: string; ig: boolean }>(storeId, 'postCreate', { type, images, caption, publishAt: t });
      toast.success(when === 'now' ? 'Sale en los próximos minutos' : 'Programada');
      if (!r.ig) toast('Conectá tu Instagram en Ajustes para que salga', { icon: '⚠️' });
      onDone(); onClose();
    } catch (e: any) { toast.error(e?.message || 'No se pudo'); } finally { setBusy(null); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-3 sm:p-6" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 p-4 border-b border-slate-100 dark:border-slate-800 sticky top-0 bg-white dark:bg-slate-900 z-10">
          <h2 className="flex-1 font-extrabold text-[16.5px] text-slate-900 dark:text-white">Nueva publicación</h2>
          <button onClick={onClose} title="Cerrar" className="w-9 h-9 rounded-xl grid place-items-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1">
            {([['post', 'Publicación', ImageIcon], ['story', 'Historia', Clapperboard]] as const).map(([v, l, Icon]) => (
              <button key={v} onClick={() => setType(v)}
                className={`h-10 rounded-lg text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition ${type === v ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'}`}><Icon className="w-4 h-4" /> {l}</button>
            ))}
          </div>

          <div>
            <h3 className="text-[13px] font-bold text-slate-800 dark:text-slate-100 mb-1">{type === 'story' ? 'La imagen' : 'Las imágenes'}</h3>
            <p className="text-[12px] text-slate-500 mb-2">{type === 'story' ? 'Una foto. Si no es vertical, la ponemos entera sobre un fondo de la misma foto.' : 'Hasta 10: con más de una sale como carrusel, en este orden. Se recortan al centro con la medida de la primera.'}</p>
            <div className="flex flex-wrap gap-2">
              {images.map((src, i) => (
                <div key={i} className={`relative rounded-xl overflow-hidden bg-slate-100 border border-slate-200 dark:border-slate-700 ${type === 'story' ? 'w-[90px] h-[160px]' : 'w-[110px] h-[110px]'}`}>
                  <img src={src} alt="" className="w-full h-full object-cover" />
                  <button onClick={() => setImages((l) => l.filter((_, j) => j !== i))} title="Sacar" className="absolute top-1 right-1 w-7 h-7 rounded-full bg-black/60 text-white grid place-items-center"><X className="w-4 h-4" /></button>
                  {images.length > 1 && (
                    <div className="absolute bottom-1 inset-x-1 flex justify-between">
                      <button onClick={() => move(i, -1)} disabled={i === 0} title="Antes" className="w-6 h-6 rounded-full bg-black/60 text-white grid place-items-center disabled:opacity-0"><ChevronLeft className="w-4 h-4" /></button>
                      <span className="text-[11px] font-bold text-white bg-black/60 rounded-full px-1.5 leading-6">{i + 1}</span>
                      <button onClick={() => move(i, 1)} disabled={i === images.length - 1} title="Después" className="w-6 h-6 rounded-full bg-black/60 text-white grid place-items-center disabled:opacity-0"><ChevronRight className="w-4 h-4" /></button>
                    </div>
                  )}
                </div>
              ))}
              {images.length < max && (
                <button onClick={() => file.current?.click()} disabled={loading}
                  className={`rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 text-slate-500 hover:border-emerald-500 hover:text-emerald-600 flex flex-col items-center justify-center gap-1 text-[12.5px] font-semibold ${type === 'story' ? 'w-[90px] h-[160px]' : 'w-[110px] h-[110px]'}`}>
                  {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-6 h-6" />} {images.length ? 'Agregar' : 'Elegir'}
                </button>
              )}
              <input ref={file} type="file" accept="image/*" multiple={type === 'post'} className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
            </div>
          </div>

          {type === 'post' && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="text-[13px] font-bold text-slate-800 dark:text-slate-100">El texto</h3>
                <button onClick={write} disabled={busy === 'ai' || !images.length} title="La IA mira la foto y escribe el texto"
                  className="h-8 px-3 rounded-lg text-[12.5px] font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100 flex items-center gap-1.5 disabled:opacity-50">
                  {busy === 'ai' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Que lo escriba la IA
                </button>
              </div>
              <input value={hint} onChange={(e) => setHint(e.target.value)} maxLength={300} placeholder="Opcional, para la IA: qué querés contar (ej.: llegó el fernet, 2x1 hasta el domingo)"
                className="w-full h-9 mb-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-[13px] outline-none focus:ring-2 focus:ring-violet-400/40" />
              <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={5} maxLength={2200} placeholder="Lo que va abajo de la foto, con tus hashtags."
                className="w-full text-[14px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
              <p className="text-[11.5px] text-slate-400 text-right">{caption.length} / 2200</p>
            </div>
          )}

          <div>
            <h3 className="text-[13px] font-bold text-slate-800 dark:text-slate-100 mb-2">¿Cuándo sale?</h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1">
                {([['now', 'Ahora'], ['later', 'Programar']] as const).map(([v, l]) => (
                  <button key={v} onClick={() => setWhen(v)} className={`h-9 px-4 rounded-lg text-[13px] font-semibold transition ${when === v ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'}`}>{l}</button>
                ))}
              </div>
              {when === 'later' && (
                <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)}
                  className="h-10 text-[14px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5" />
              )}
            </div>
            {!igOn && <p className="text-[12.5px] text-amber-700 mt-2">Tu Instagram no está conectado: queda programada y sale cuando lo conectes en Ajustes.</p>}
          </div>
        </div>

        <div className="flex gap-2 p-4 border-t border-slate-100 dark:border-slate-800 sticky bottom-0 bg-white dark:bg-slate-900">
          <button onClick={onClose} className="h-11 px-4 rounded-xl font-semibold text-[14px] text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800">Cancelar</button>
          <button onClick={save} disabled={busy === 'save' || !images.length}
            className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[14.5px] flex items-center justify-center gap-1.5 disabled:opacity-50">
            {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : when === 'now' ? <Send className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />} {when === 'now' ? 'Publicar ahora' : 'Programar'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Estilo propio: la IA aprende de publicaciones de ejemplo ───
export function StyleCard({ b, storeId }: { b: ConectaBackend; storeId: string }) {
  const [style, setStyle] = useState<LearnedStyle | null | undefined>(undefined);
  const [examples, setExamples] = useState<string[]>([]);
  const [pending, setPending] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    b.call<{ style: LearnedStyle | null; examples: string[] }>(storeId, 'style').then((r) => { setStyle(r.style); setExamples(r.examples || []); }).catch(() => setStyle(null));
  }, [b, storeId]);

  const add = async (files: FileList | null) => {
    setBusy('pick');
    const more = await pickFiles(files, 6 - pending.length);
    setPending((l) => [...l, ...more].slice(0, 6));
    setBusy(null);
  };
  const learn = async () => {
    setBusy('learn');
    try {
      const r = await b.call<{ style: LearnedStyle; examples: string[] }>(storeId, 'styleLearn', { images: pending });
      setStyle(r.style); setExamples(r.examples); setPending([]);
      toast.success('Listo: tus próximas publicaciones salen con este estilo');
    } catch (e: any) { toast.error(e?.message || 'No se pudo'); } finally { setBusy(null); }
  };
  const clear = async () => {
    setBusy('clear');
    try { await b.call(storeId, 'styleClear'); setStyle(null); setExamples([]); toast.success('Volvió al estilo de Ventra'); } catch (e: any) { toast.error(e?.message || 'No se pudo'); } finally { setBusy(null); }
  };

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
      <div className="flex items-start gap-3 mb-3">
        <span className="w-9 h-9 rounded-xl bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 grid place-items-center shrink-0"><Palette className="w-[18px] h-[18px]" /></span>
        <div className="flex-1 min-w-0">
          <h2 className="font-bold text-[15.5px] text-slate-900 dark:text-white">Tu estilo</h2>
          <p className="text-[12.5px] text-slate-500 mt-0.5">Subí publicaciones que te gusten (tuyas o de otros). La IA aprende los colores, el diseño y cómo escriben, y arma las tuyas así.</p>
        </div>
      </div>

      {style === undefined ? <div className="py-4 grid place-items-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div> : (
        <>
          {style && !pending.length && (
            <div className="rounded-xl bg-violet-50/60 dark:bg-violet-950/30 border border-violet-100 dark:border-violet-900 p-3 mb-3">
              {examples.length > 0 && <div className="flex gap-1.5 mb-2.5 overflow-x-auto">{examples.map((src, i) => <img key={i} src={src} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" />)}</div>}
              <p className="text-[13px] text-slate-700 dark:text-slate-200">{style.resumen}</p>
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {style.diseno && <Chip>{DESIGN_NAME[style.diseno]}</Chip>}
                {style.colorAcento && <Chip><span className="w-3.5 h-3.5 rounded-full border border-black/10" style={{ background: style.colorAcento }} /> Color de acento</Chip>}
                {style.precioGrande && <Chip>Precio grande</Chip>}
                <Chip>{EMOJI_NAME[style.emojis]}</Chip>
                {style.tono && <Chip>{style.tono}</Chip>}
              </div>
              {style.hashtags.length > 0 && <p className="text-[12px] text-violet-700 dark:text-violet-300 mt-2 break-words">{style.hashtags.join(' ')}</p>}
            </div>
          )}

          {pending.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {pending.map((src, i) => (
                <div key={i} className="relative w-[72px] h-[72px] rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                  <img src={src} alt="" className="w-full h-full object-cover" />
                  <button onClick={() => setPending((l) => l.filter((_, j) => j !== i))} title="Sacar" className="absolute top-0.5 right-0.5 w-6 h-6 rounded-full bg-black/60 text-white grid place-items-center"><X className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {pending.length < 6 && (
              <button onClick={() => file.current?.click()} disabled={!!busy}
                className="h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold text-[13.5px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50">
                {busy === 'pick' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />} {pending.length ? 'Agregar más' : style ? 'Cambiar ejemplos' : 'Subir ejemplos'}
              </button>
            )}
            {pending.length > 0 && (
              <button onClick={learn} disabled={busy === 'learn'}
                className="flex-1 h-10 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-semibold text-[13.5px] flex items-center justify-center gap-1.5 disabled:opacity-60">
                {busy === 'learn' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {busy === 'learn' ? 'Mirando…' : `Aprender de ${pending.length === 1 ? 'esta' : `estas ${pending.length}`}`}
              </button>
            )}
            {style && !pending.length && (
              <button onClick={clear} disabled={!!busy} className="h-10 px-3 rounded-xl text-[13px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1.5 disabled:opacity-50">
                {busy === 'clear' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Borrar estilo
              </button>
            )}
            <input ref={file} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
          </div>
          {!style && !pending.length && <p className="text-[12px] text-slate-400 mt-2">De 1 a 6 imágenes. Capturas de pantalla de Instagram sirven.</p>}
        </>
      )}
    </section>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-white dark:bg-slate-800 border border-violet-100 dark:border-violet-900 text-[12px] font-semibold text-slate-700 dark:text-slate-200">{children}</span>;
}
