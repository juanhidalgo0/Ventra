import { useEffect, useRef, useState } from 'react';
import { hexToRgb, isHex, rgbToHex } from '../../utils/storeBrand';

type Hsv = { h: number; s: number; v: number };

function toHsv(hex: string): Hsv {
  const [r, g, b] = hexToRgb(hex).map((n) => n / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max ? d / max : 0, v: max };
}
function toHex({ h, s, v }: Hsv) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255); };
  return rgbToHex(f(5), f(3), f(1));
}
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const field = 'w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 text-center text-[13px] font-semibold tabular-nums text-slate-800 dark:text-slate-100 outline-none focus:border-rose-600';

/**
 * Cualquier color del espectro: cuadro de intensidad, barra de tonos y los números (R, G, B o código).
 * `onChange` avisa mientras se mueve (vista previa); `onCommit`, al soltar (para guardar una sola vez).
 */
export default function ColorSpectrum({ value, onChange, onCommit }: { value: string; onChange: (c: string) => void; onCommit?: (c: string) => void }) {
  const [hsv, setHsv] = useState(() => toHsv(value));
  const [code, setCode] = useState(value);
  const last = useRef(value);
  // Cambió desde afuera (un color de la lista). Si vino de acá no se recalcula: en gris o negro se perdería el tono
  useEffect(() => { setCode(value); if (value !== last.current) { last.current = value; setHsv(toHsv(value)); } }, [value]);

  const set = (next: Hsv) => { setHsv(next); const c = toHex(next); last.current = c; onChange(c); };
  const done = () => onCommit?.(last.current);
  const typed = (c: string) => { last.current = c; setHsv(toHsv(c)); onChange(c); onCommit?.(c); };

  const drag = (apply: (x: number, y: number) => void) => {
    const at = (e: React.PointerEvent<HTMLDivElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      apply(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height));
    };
    return {
      onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); at(e); },
      onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e); },
      onPointerUp: done,
      onPointerCancel: done,
    };
  };
  const keys = (apply: (dx: number, dy: number) => void) => (e: React.KeyboardEvent) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    apply(d[0], d[1]);
  };
  const rgb = hexToRgb(value);
  const knob = 'absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgba(0,0,0,.35)] pointer-events-none';

  return (
    <div className="w-full max-w-[320px]">
      <div {...drag((x, y) => set({ ...hsv, s: x, v: 1 - y }))} onKeyDown={keys((x, y) => set({ ...hsv, s: clamp(hsv.s + x * 0.02), v: clamp(hsv.v - y * 0.02) }))} onKeyUp={done}
        tabIndex={0} role="slider" aria-label="Intensidad del color" aria-valuenow={Math.round(hsv.s * 100)} aria-valuetext={value}
        className="relative h-36 rounded-xl cursor-crosshair touch-none outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-rose-600"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}>
        <span className={knob} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: value }} />
      </div>
      <div {...drag((x) => set({ ...hsv, h: x * 359.9 }))} onKeyDown={keys((x, y) => set({ ...hsv, h: Math.min(359.9, Math.max(0, hsv.h + (x - y) * 3)) }))} onKeyUp={done}
        tabIndex={0} role="slider" aria-label="Tono" aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(hsv.h)}
        className="relative mt-3 h-4 rounded-full cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-rose-600"
        style={{ background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}>
        <span className={`${knob} top-1/2`} style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="mt-3 grid grid-cols-[1fr_1fr_1fr_1.6fr] gap-2">
        {(['R', 'G', 'B'] as const).map((n, i) => (
          <label key={n} className="text-center text-[12px] font-semibold text-slate-500">
            <input inputMode="numeric" className={field} value={rgb[i]} onChange={(e) => {
              const c = [...rgb]; c[i] = Math.min(255, Number(e.target.value.replace(/\D/g, '').slice(0, 3)) || 0);
              typed(rgbToHex(c[0], c[1], c[2]));
            }} />
            {n}
          </label>
        ))}
        <label className="text-center text-[12px] font-semibold text-slate-500">
          <input className={field} value={code} maxLength={7} spellCheck={false} onBlur={() => setCode(value)} onChange={(e) => {
            setCode(e.target.value);
            const c = `#${e.target.value.replace('#', '').trim()}`.toUpperCase();
            if (isHex(c)) typed(c);
          }} />
          Código
        </label>
      </div>
    </div>
  );
}
