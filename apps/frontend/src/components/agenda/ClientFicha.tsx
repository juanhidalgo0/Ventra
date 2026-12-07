import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, Scissors, X, ImageOff } from 'lucide-react';
import { clientKeyOf, dayLabel, type Booking, type ClientFicha } from '../../services/agenda';
import { subscribeFicha, saveFichaNote, saveVisit, uploadFichaPhoto, fichaPhotoUrl, shrinkFichaPhoto } from '../../services/agendaPro';
import { label } from './agendaUi';

/**
 * Ficha del cliente para todo el equipo: nota general y cómo se lo cortaron cada vez (nota y fotos).
 * Las notas de cada visita van en el turno (visitNote / visitPhotos) y la nube arma la ficha (agenda_fichas).
 * Las fotos son privadas: solo las ven el dueño y los profesionales del comercio.
 */

/** Foto privada de la ficha (se baja con la sesión) */
function FichaPhoto({ path, onOpen, onRemove }: { path: string; onOpen?: (url: string) => void; onRemove?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { let on = true; fichaPhotoUrl(path).then((u) => on && setUrl(u)).catch(() => on && setErr(true)); return () => { on = false; }; }, [path]);
  return (
    <span className="relative w-20 h-20 rounded-xl overflow-hidden bg-slate-100 shrink-0 flex items-center justify-center">
      {url ? <button onClick={() => onOpen?.(url)} className="w-full h-full"><img src={url} alt="" className="w-full h-full object-cover" /></button>
        : err ? <ImageOff className="w-5 h-5 text-slate-300" /> : <span className="w-5 h-5 rounded-full border-2 border-slate-300 border-t-transparent animate-spin" />}
      {onRemove && <button onClick={onRemove} className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 flex items-center justify-center" aria-label="Quitar foto"><X className="w-3.5 h-3.5 text-white" /></button>}
    </span>
  );
}

function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[90] bg-black/90 flex items-center justify-center p-4" onClick={onClose}>
      <img src={url} alt="" className="max-w-full max-h-full rounded-xl" />
      <button className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 flex items-center justify-center" aria-label="Cerrar"><X className="w-5 h-5 text-white" /></button>
    </div>
  );
}

/** Lo que se ve de la ficha: nota general (editable) y las visitas anteriores. exceptId: la visita que se está editando. */
export function FichaPanel({ storeId, clientKey, byName, exceptId, compact }: { storeId: string; clientKey: string; byName: string; exceptId?: string; compact?: boolean }) {
  const [ficha, setFicha] = useState<ClientFicha | null | undefined>(undefined);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  useEffect(() => subscribeFicha(storeId, clientKey, (f) => { setFicha(f); setNote(f?.note || ''); }), [storeId, clientKey]);
  const visits = (ficha?.visits || []).filter((v) => v.bookingId !== exceptId);
  const save = async () => {
    setSaving(true);
    try { await saveFichaNote(storeId, clientKey, note, byName); toast.success('Ficha guardada'); } catch { toast.error('No se pudo guardar'); } finally { setSaving(false); }
  };
  if (ficha === undefined) return null;
  return (
    <div className="space-y-3">
      <div>
        <label className={label}>Ficha (la ve todo el equipo)</label>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Ej.: siempre degradé bajo, no le gusta la máquina en la nuca"
          className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-medio outline-none focus:border-rose-500 focus:bg-white resize-none" />
        {note !== (ficha?.note || '') && <button disabled={saving} onClick={save} className="mt-2 h-10 px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">{saving ? 'Guardando…' : 'Guardar ficha'}</button>}
        {ficha?.noteBy && note === (ficha.note || '') && ficha.note && <p className="mt-1 text-nota text-slate-400">Escrita por {ficha.noteBy}</p>}
      </div>
      {visits.length > 0 && (
        <div>
          <p className={label}>Cómo se lo hicieron antes</p>
          <div className="space-y-2">
            {visits.slice(0, compact ? 3 : 12).map((v) => (
              <div key={v.bookingId + v.dateKey} className="rounded-2xl bg-amber-50/70 border border-amber-100 p-3">
                <p className="text-chico font-semibold text-amber-900 flex items-center gap-1.5"><Scissors className="w-3.5 h-3.5" /> {dayLabel(v.dateKey, true)} · {v.serviceName}{v.staffName ? ` · ${v.staffName}` : ''}</p>
                {v.note && <p className="mt-1 text-cuerpo text-slate-800 whitespace-pre-line">{v.note}</p>}
                {!!v.photos?.length && <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">{v.photos.map((p) => <FichaPhoto key={p} path={p} onOpen={setZoom} />)}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
      {zoom && <Lightbox url={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

/** En el detalle del turno: la ficha y la nota/fotos de esta visita */
export function VisitFicha({ storeId, booking: b, byName }: { storeId: string; booking: Booking; byName: string }) {
  const key = clientKeyOf(b);
  const [note, setNote] = useState(b.visitNote || '');
  const [photos, setPhotos] = useState<string[]>(b.visitPhotos || []);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setNote(b.visitNote || ''); setPhotos(b.visitPhotos || []); }, [b.id, b.visitNote, (b.visitPhotos || []).join('|')]);
  if (!key) return null;
  const dirty = note.trim() !== (b.visitNote || '').trim() || photos.join('|') !== (b.visitPhotos || []).join('|');
  const save = async (nextPhotos = photos) => {
    setSaving(true);
    try { await saveVisit(storeId, b, { visitNote: note, visitPhotos: nextPhotos }); toast.success('Guardado en la ficha'); } catch { toast.error('No se pudo guardar'); } finally { setSaving(false); }
  };
  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const room = Math.max(0, 3 - photos.length);
      const added: string[] = [];
      for (const f of Array.from(files).slice(0, room)) added.push(await uploadFichaPhoto(storeId, key, await shrinkFichaPhoto(f)));
      const next = [...photos, ...added];
      setPhotos(next);
      await save(next);
    } catch { toast.error('No se pudo subir la foto'); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const past = b.status === 'DONE' || !!b.payment;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 p-3.5">
        <label className={label}>{past ? 'Cómo se lo hiciste hoy' : 'Nota de este turno'}</label>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={600} placeholder="Ej.: degradé en 1, arriba tijera 3 cm"
          className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-medio outline-none focus:border-rose-500 focus:bg-white resize-none" />
        <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">
          {photos.map((p) => <FichaPhoto key={p} path={p} onOpen={setZoom} onRemove={() => setPhotos(photos.filter((x) => x !== p))} />)}
          {photos.length < 3 && (
            <button disabled={uploading} onClick={() => fileRef.current?.click()} className="w-20 h-20 rounded-xl border-2 border-dashed border-slate-300 text-slate-500 flex flex-col items-center justify-center gap-1 text-nota font-semibold shrink-0 disabled:opacity-60">
              {uploading ? <span className="w-5 h-5 rounded-full border-2 border-slate-300 border-t-transparent animate-spin" /> : <><Camera className="w-5 h-5" /> Foto</>}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => addPhotos(e.target.files)} />
        </div>
        {dirty && <button disabled={saving} onClick={() => save()} className="mt-2.5 h-10 px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">{saving ? 'Guardando…' : 'Guardar en la ficha'}</button>}
      </div>
      <FichaPanel storeId={storeId} clientKey={key} byName={byName} exceptId={b.id} compact />
      {zoom && <Lightbox url={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}
