import { useLayoutEffect, useMemo, useState } from 'react';

/** El contenedor que desplaza la pantalla */
function scrollerOf(el: HTMLElement) {
  for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  return document.documentElement;
}

/**
 * Cuánto alto queda en la pantalla desde donde empieza el elemento hasta abajo: para que la agenda
 * entre entera, sin desplazar la página. `bottom`: lo que hay que dejar libre abajo.
 */
export function useFitHeight<T extends HTMLElement>(bottom: number, min = 260) {
  const [el, setEl] = useState<T | null>(null);
  // Sirve de ref aunque el elemento aparezca después (al terminar de cargar, al cambiar de vista)
  const ref = useMemo(() => { const f = ((node: T | null) => { f.current = node; setEl(node); }) as ((node: T | null) => void) & { current: T | null }; f.current = null; return f; }, []);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!el) return;
    const sc = scrollerOf(el);
    const calc = () => {
      const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
      const h = Math.floor(Math.max(min, sc.clientHeight - top - bottom));
      setHeight((cur) => (cur !== null && Math.abs(cur - h) < 2 ? cur : h));
    };
    calc();
    // Cambia el tamaño de la ventana, o aparece o se va un cartel arriba de la planilla
    const ro = new ResizeObserver(calc);
    ro.observe(sc);
    for (let p: HTMLElement | null = el; p && p !== sc; p = p.parentElement) for (const c of Array.from(p.parentElement?.children || [])) if (c !== p) ro.observe(c);
    const mo = new MutationObserver(calc);
    if (el.parentElement?.parentElement) mo.observe(el.parentElement.parentElement, { childList: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [el, bottom, min]);
  return [ref, height] as const;
}
