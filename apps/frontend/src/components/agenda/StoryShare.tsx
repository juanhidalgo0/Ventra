import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, Loader2, Share2 } from 'lucide-react';
import { addDays, dayLabel, fetchBookingsRange, hhmm, localNow, type AgendaConfig, type Booking } from '../../services/agenda';
import { loadStoreConfig } from '../../services/onlineStore';
import { Modal } from './agendaUi';
import { openSlots } from './openings';

const W = 1080, H = 1920;
const FONT = '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif';

/** Achica la letra hasta que entre en el ancho */
function fit(g: CanvasRenderingContext2D, text: string, weight: number, size: number, max: number) {
  do { g.font = `${weight} ${size}px ${FONT}`; size -= 2; } while (g.measureText(text).width > max && size > 24);
}
function pill(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill();
}

function draw(c: HTMLCanvasElement, o: { name: string; link: string; brand: string; day: string; today: string; rows: { name: string; times: string[] }[] }) {
  const g = c.getContext('2d');
  if (!g) return;
  c.width = W; c.height = H;
  const x = 96, w = W - x * 2;
  g.fillStyle = '#10221D'; g.fillRect(0, 0, W, H);
  g.fillStyle = o.brand; g.fillRect(0, 0, W, 28);
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  // Arriba y abajo quedan libres: Instagram pone ahí sus botones
  g.fillStyle = '#FFFFFF'; fit(g, o.name, 700, 52, w); g.fillText(o.name, x, 320);
  fit(g, 'para mañana', 800, 148, w); g.fillText('Lugares', x, 500); g.fillText(o.day === o.today ? 'para hoy' : 'para mañana', x, 650);
  const d = dayLabel(o.day).replace(/^(Hoy|Mañana)[,·\s]*/i, '');
  g.fillStyle = '#C3CFCA'; g.font = `500 42px ${FONT}`; g.fillText(d.charAt(0).toUpperCase() + d.slice(1), x, 722);
  let y = 780;
  const cols = 3, gap = 24, pw = (w - gap * (cols - 1)) / cols, multi = o.rows.length > 1, ph = multi ? 96 : 120;
  for (const r of o.rows) {
    if (multi) { g.fillStyle = '#FFFFFF'; g.textAlign = 'left'; fit(g, r.name, 700, 44, w); y += 48; g.fillText(r.name, x, y); y += 24; }
    r.times.forEach((t, i) => {
      const px = x + (i % cols) * (pw + gap), py = y + Math.floor(i / cols) * (ph + gap);
      g.fillStyle = '#FFFFFF'; pill(g, px, py, pw, ph, 28);
      g.fillStyle = '#10221D'; g.font = `700 54px ${FONT}`; g.textAlign = 'center'; g.fillText(t, px + pw / 2, py + ph / 2 + 19);
    });
    y += Math.ceil(r.times.length / cols) * (ph + gap);
  }
  g.textAlign = 'left'; g.fillStyle = '#C3CFCA'; g.font = `500 42px ${FONT}`; g.fillText('Reservá en', x, 1560);
  g.fillStyle = '#FFFFFF'; fit(g, o.link, 700, 58, w); g.fillText(o.link, x, 1632);
}

/** Historia de Instagram con los horarios libres: una imagen lista para subir. */
export default function StoryShare({ storeId, agenda, publicUrl, onClose }: { storeId: string; agenda: AgendaConfig; publicUrl?: string | null; onClose: () => void }) {
  const today = localNow().dateKey;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [day, setDay] = useState(today);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [store, setStore] = useState<any>(null);
  useEffect(() => { fetchBookingsRange(storeId, today, addDays(today, 1)).then(setBookings).catch(() => setBookings([])); }, [storeId, today]);
  useEffect(() => { loadStoreConfig(storeId).then((c) => setStore(c || {})).catch(() => setStore({})); }, [storeId]);
  const free = bookings ? openSlots(agenda, day, bookings).filter((x) => x.starts.length) : [];
  // Entran hasta 4 personas; con pocas, más horarios de cada una (repartidos en el día)
  const shown = free.slice(0, 4), each = shown.length === 1 ? 12 : shown.length === 2 ? 6 : 3;
  const rows = shown.map(({ staff, starts }) => ({
    name: staff.name,
    times: (starts.length <= each ? starts : Array.from({ length: each }, (_, i) => starts[Math.floor((i * starts.length) / each)])).map((t) => hhmm(t)),
  }));
  const ready = !!bookings && !!store;
  const key = JSON.stringify([ready, day, rows, publicUrl]);
  useEffect(() => {
    if (!ready || !rows.length) return;
    let alive = true;
    const paint = () => {
      if (!alive || !canvas.current) return;
      draw(canvas.current, {
        name: store.businessName || 'Turnos', link: (publicUrl || '').replace(/^https?:\/\//, '').replace(/\/$/, '') || 'el link de mi perfil',
        brand: /^#[0-9a-f]{6}$/i.test(store.brandColor || '') ? store.brandColor : '#167160', day, today, rows,
      });
    };
    paint();
    // La letra puede no estar cargada todavía en ese grosor: se vuelve a dibujar cuando llega
    Promise.all([500, 700, 800].map((n) => document.fonts.load(`${n} 60px ${FONT}`))).then(paint).catch(() => {});
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const canShare = (() => { try { return !!navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] }); } catch { return false; } })();
  const go = async (share: boolean) => {
    try {
      const blob = await new Promise<Blob>((ok, no) => canvas.current!.toBlob((b) => (b ? ok(b) : no(new Error('sin imagen'))), 'image/png'));
      const f = new File([blob], `turnos-libres-${day}.png`, { type: 'image/png' });
      if (share) return await navigator.share({ files: [f] });
      const a = document.createElement('a'), url = URL.createObjectURL(f);
      a.href = url; a.download = f.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.success('Imagen guardada: subila a tu historia');
    } catch (err: any) { if (err?.name !== 'AbortError') toast.error('No se pudo preparar la imagen'); }
  };
  return (
    <Modal title="Historia con los horarios libres" onClose={onClose} footer={ready && rows.length ? (
      <div className={`grid gap-2 ${canShare ? 'grid-cols-2' : ''}`}>
        <button onClick={() => go(false)} className={`ag-press h-12 rounded-2xl font-semibold flex items-center justify-center gap-2 ${canShare ? 'bg-slate-100 text-slate-800' : 'bg-rose-600 text-white'}`}><Download className="w-5 h-5" /> Guardar imagen</button>
        {canShare && <button onClick={() => go(true)} className="ag-press h-12 rounded-2xl bg-rose-600 text-white font-semibold flex items-center justify-center gap-2"><Share2 className="w-5 h-5" /> Compartir</button>}
      </div>
    ) : undefined}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100">
          {[[today, 'Hoy'], [addDays(today, 1), 'Mañana']].map(([k, t]) => (
            <button key={k} aria-pressed={day === k} onClick={() => setDay(k)} className={`h-10 rounded-lg text-cuerpo font-semibold ${day === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{t}</button>
          ))}
        </div>
        {!ready ? <p className="py-8 text-cuerpo text-slate-500 flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Armando la imagen…</p>
          : !rows.length ? <p className="py-8 text-center text-medio text-slate-600">{day === today ? 'Hoy' : 'Mañana'} no quedan horarios para reservar.</p>
          : <canvas ref={canvas} role="img" aria-label={`Horarios libres: ${rows.map((r) => `${r.name} ${r.times.join(', ')}`).join('; ')}`} className="block mx-auto w-full max-w-[260px] rounded-2xl" style={{ aspectRatio: '9 / 16' }} />}
        {ready && rows.length > 0 && <p className="text-cuerpo text-slate-500 text-center">Subila a tu historia y agregale el sticker de enlace con tu link.</p>}
      </div>
    </Modal>
  );
}
