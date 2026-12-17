import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/**
 * Lista de sugerencias pegada a un campo, dibujada encima de todo (portal). Dentro de una tabla
 * con scroll propio la lista "absolute" quedaba cortada. Se abre para abajo; si abajo no entra y
 * arriba hay más lugar, para arriba. Sigue al campo al hacer scroll o cambiar el tamaño.
 */
export default function FloatingList({ anchorRef, children, maxHeight = 320, className = '' }: {
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  maxHeight?: number;
  className?: string;
}) {
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; max: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const el = anchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const gap = 8;
      const below = window.innerHeight - r.bottom - gap - 8;
      const above = r.top - gap - 8;
      const up = below < Math.min(maxHeight, 200) && above > below;
      const max = Math.max(120, Math.min(maxHeight, up ? above : below));
      // Dentro de la pantalla aunque el campo esté corrido (tabla con scroll de costado)
      let box = { left: 8, right: window.innerWidth - 8 };
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden') { const b = p.getBoundingClientRect(); box = { left: Math.max(box.left, b.left), right: Math.min(box.right, b.right) }; break; }
      }
      const left = Math.max(box.left, r.left);
      const width = Math.max(240, Math.min(r.right, box.right) - left);
      setPos(up
        ? { left, width, bottom: window.innerHeight - r.top + gap, max }
        : { left, width, top: r.bottom + gap, max });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [anchorRef, maxHeight]);

  if (!pos) return null;
  return createPortal(
    <div
      style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.max }}
      className={`z-[400] overflow-y-auto ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
}
