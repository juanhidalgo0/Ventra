import { useEffect, useState } from 'react';

// "Caja con estilo nuevo": interruptor por PC (como el tema y el modo rendimiento).
// Arranca APAGADO: con el interruptor apagado la caja tiene que verse exactamente
// igual que antes. Lo que se resuelve solo con CSS cuelga de
// html[data-caja="nueva"] (ver "Caja con estilo nuevo" en index.css); la caja pone
// ese atributo mientras está abierta en pantalla, así también alcanza a sus
// ventanas (que se dibujan fuera de la raíz de la caja).

const KEY = 'caja_nueva';
const EVENTO = 'ventra:caja-nueva';

export function isCajaNueva(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setCajaNueva(on: boolean) {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* sin almacenamiento: queda como estaba */ }
  window.dispatchEvent(new Event(EVENTO));
}

/** true si esta PC tiene prendida la caja con estilo nuevo. Se actualiza al cambiarlo. */
export function useCajaNueva(): boolean {
  const [on, setOn] = useState(isCajaNueva);
  useEffect(() => {
    const leer = () => setOn(isCajaNueva());
    window.addEventListener(EVENTO, leer);
    window.addEventListener('storage', leer);
    return () => { window.removeEventListener(EVENTO, leer); window.removeEventListener('storage', leer); };
  }, []);
  return on;
}

/** Pone html[data-caja="nueva"] mientras la caja está en pantalla con el estilo nuevo. */
export function useMarcaCajaNueva(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const html = document.documentElement;
    html.setAttribute('data-caja', 'nueva');
    return () => html.removeAttribute('data-caja');
  }, [on]);
}
