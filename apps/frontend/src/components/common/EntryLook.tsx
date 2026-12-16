import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import BrandPanel from '../auth/BrandPanel';
import ColorSpectrum from './ColorSpectrum';
import { ENTRY_COLORS, fileToEntryPhoto, setEntryPhoto, storeBrand, type StoreBrand } from '../../utils/storeBrand';
import { setStoreSetting } from '../../services/storeSettings';

/** Así queda el ingreso, en chico: el costado es el de verdad (BrandPanel) */
export function EntryPreview({ brand, className = '' }: { brand: StoreBrand; className?: string }) {
  return (
    <div className={`relative w-full max-w-[400px] aspect-[16/10] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 ${className}`} role="img" aria-label="Vista previa del ingreso" style={{ containerType: 'inline-size' }}>
      <div className="absolute left-0 top-0 flex bg-slate-50 dark:bg-[#101318]" style={{ width: 1120, height: 700, transformOrigin: '0 0', transform: 'scale(calc(100cqw / 1120px))' }} aria-hidden="true">
        <BrandPanel brand={brand} fixed />
        <div className="flex-1 flex flex-col justify-center px-16">
          <p className="text-[34px] font-bold tracking-[-0.025em] text-slate-900 dark:text-slate-100">¿Quién entra?</p>
          <div className="mt-8 grid grid-cols-2 gap-5">
            {['#0E6E52', '#1D4E89', '#A8400E', '#5B3A8C'].map((c) => (
              <div key={c} className="h-[160px] rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14181E] p-6">
                <div className="w-14 h-14 rounded-full" style={{ background: c }} />
                <div className="mt-6 h-4 w-32 rounded bg-slate-200 dark:bg-slate-700" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Colores sugeridos y, en el último botón, cualquiera del espectro. `onCommit` es para guardar (una sola vez, al soltar). */
export function ColorPicker({ value, onChange, onCommit }: { value: string; onChange: (c: string) => void; onCommit?: (c: string) => void }) {
  const own = !ENTRY_COLORS.some((c) => c.id === value);
  const [open, setOpen] = useState(own);
  const ring = 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900';
  const dot = 'w-9 h-9 shrink-0 rounded-full grid place-items-center text-white cursor-pointer transition-transform active:scale-95';
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Color del comercio" className="flex flex-wrap gap-2.5">
        {ENTRY_COLORS.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={value === c.id} aria-label={c.label} title={c.label}
            onClick={() => { onChange(c.id); onCommit?.(c.id); }} style={{ backgroundColor: c.id }}
            className={`${dot} ${value === c.id ? ring : 'dark:ring-1 dark:ring-white/25'}`}>
            {value === c.id && <Check className="w-4 h-4" strokeWidth={3} />}
          </button>
        ))}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Elegir otro color"
          className={`h-9 shrink-0 pl-1 pr-3 rounded-full border border-slate-300 dark:border-slate-600 inline-flex items-center gap-2 text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${own ? ring : ''}`}>
          <span className="w-7 h-7 rounded-full" style={{ background: own ? value : 'conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }} /> Otro color
        </button>
      </div>
      {open && <ColorSpectrum value={value} onChange={onChange} onCommit={onCommit} />}
    </div>
  );
}

/** Configuración → Comercio: color y foto del ingreso, con la vista previa arriba. Se guarda al elegir. */
export default function EntryLook({ name, logo }: { name: string; logo: string }) {
  const [look, setLook] = useState(storeBrand);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const pick = async (file?: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      setEntryPhoto(await fileToEntryPhoto(file));
      setLook(storeBrand());
      toast.success('Foto guardada en esta PC');
    } catch { toast.error('No se pudo usar esa foto. Probá con otra, en JPG o PNG.'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  };

  return (
    <div className="space-y-5">
      <EntryPreview brand={{ ...look, logo, name: name.trim() }} className="!max-w-[460px]" />
      <div className="space-y-5">
        <div>
          <p className="text-cuerpo font-semibold text-slate-800 dark:text-slate-200 mb-2.5">Color</p>
          <ColorPicker value={look.color} onChange={(c) => setLook((l) => ({ ...l, color: c }))} onCommit={(c) => setStoreSetting('store_color', c)} />
        </div>
        <div>
          <p className="text-cuerpo font-semibold text-slate-800 dark:text-slate-200">Foto del local</p>
          <p className="text-chico text-slate-500 mt-0.5 mb-2.5">Opcional, del frente o del mostrador. Queda en esta PC.</p>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => input.current?.click()} disabled={busy} className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer inline-flex items-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />} {look.photo ? 'Cambiar foto' : 'Subir foto'}
            </button>
            {look.photo && <button type="button" onClick={() => { setEntryPhoto(''); setLook(storeBrand()); }} className="h-10 px-3 rounded-lg text-[13.5px] font-semibold text-slate-500 hover:text-red-600 cursor-pointer inline-flex items-center gap-2"><Trash2 className="w-4 h-4" /> Quitar</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
