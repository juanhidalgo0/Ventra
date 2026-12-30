import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import type { Booking } from '../../services/agenda';

export interface TurnDrag { b: Booking; dur: number; col: number; start: number; bad: string; outside: boolean }

/**
 * Arrastrar un turno por una planilla (las columnas llevan data-col): con el mouse, o en el celular dejándolo apretado
 * un momento (si no, el dedo desplaza la planilla).
 */
export function useTurnDrag({ first, last, snap, why, check, onDrop }: {
  first: number; last: number; snap: number;
  /** Por qué no se puede mover ese turno ('' = se puede) */
  why: (b: Booking) => string;
  check: (b: Booking, col: number, start: number, dur: number) => { bad: string; outside: boolean };
  onDrop: (b: Booking, col: number, start: number, outside: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<TurnDrag | null>(null);
  const justDragged = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  // Siempre lo último que se sabe: puede entrar un turno mientras se arrastra
  const fresh = useRef({ first, last, snap, check, onDrop });
  fresh.current = { first, last, snap, check, onDrop };

  const startDrag = (e: React.PointerEvent, b: Booking, s: number, dur: number, column: number) => {
    const el = box.current;
    if (e.button !== 0 || !el || stop.current) return;
    const touch = e.pointerType === 'touch';
    const no = why(b);
    if (no && touch) return;
    const sc = el.closest<HTMLElement>('[data-scroll]');
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
    const minAt = (y: number) => { const r = el.getBoundingClientRect(), f = fresh.current; return f.first + ((y - r.top) / r.height) * (f.last - f.first); };
    const grab = minAt(y0) - s;
    let cur: TurnDrag | null = null, armed = !touch;
    const at = (x: number, y: number) => {
      const cells = [...el.querySelectorAll<HTMLElement>('[data-col]')], f = fresh.current;
      let col = cells.findIndex((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x < r.right; });
      if (col < 0) col = cur?.col ?? column;
      const start = Math.max(f.first, Math.min(f.last - dur, Math.round((minAt(y) - grab) / f.snap) * f.snap));
      cur = { b, dur, col, start, ...f.check(b, col, start, dur) };
      document.body.style.userSelect = 'none';
      setDrag(cur);
    };
    const timer = touch ? window.setTimeout(() => { armed = true; navigator.vibrate?.(20); at(x0, y0); }, 350) : 0;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const far = Math.hypot(ev.clientX - x0, ev.clientY - y0);
      if (!armed) { if (far > 8) end(); return; }
      if (!cur && far < 6) return;
      if (no) {
        toast.error(no, { id: 'no-drag' });
        end();
        // Al soltar llega un clic: que no abra un turno nuevo en el lugar donde quedó el mouse
        justDragged.current = true;
        window.addEventListener('pointerup', () => setTimeout(() => { justDragged.current = false; }, 50), { once: true });
        return;
      }
      ev.preventDefault();
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (ev.clientY > r.bottom - 40) sc.scrollTop += 14;
        else if (ev.clientY < r.top + 80) sc.scrollTop -= 14;
      }
      at(ev.clientX, ev.clientY);
    };
    const hold = (ev: Event) => { if (armed && touch) ev.preventDefault(); };
    const end = () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', key);
      window.removeEventListener('touchmove', hold); window.removeEventListener('contextmenu', hold);
      document.body.style.userSelect = '';
      // El clic que llega al soltar no abre el turno
      if (cur) { justDragged.current = true; setTimeout(() => { justDragged.current = false; }, 50); }
      stop.current = null; cur = null;
      setDrag(null);
    };
    const up = () => {
      const d = cur;
      end();
      if (!d || (d.start === s && d.col === column)) return;
      const now = fresh.current.check(b, d.col, d.start, dur);
      if (now.bad) { toast.error(now.bad); return; }
      fresh.current.onDrop(b, d.col, d.start, now.outside);
    };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') end(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', end); window.addEventListener('keydown', key);
    window.addEventListener('touchmove', hold, { passive: false }); window.addEventListener('contextmenu', hold);
    stop.current = end;
  };
  return { box, drag, startDrag, justDragged };
}

/** Por qué no se puede mover un turno ('' = se puede) */
export const whyNoMove = (b: Booking) => (b.kind !== 'booking' ? 'Los bloqueos no se mueven'
  : b.payment || b.status === 'DONE' ? 'Este turno ya fue atendido: no se puede mover'
    : b.status === 'CONFIRMED' || b.status === 'PENDING' ? '' : 'Este turno no se puede mover');
