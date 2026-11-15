import { useEffect } from 'react';

// Marca html[data-caja] mientras la caja está en pantalla. De ahí cuelgan los
// estilos de la caja que se resuelven solo con CSS ("La caja" en index.css):
// así alcanzan también a sus ventanas (cobro, historial, gastos…), que se
// dibujan fuera de la raíz de la caja, sin tocar el resto del panel.
export function useMarcaCaja() {
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-caja', '');
    return () => html.removeAttribute('data-caja');
  }, []);
}
