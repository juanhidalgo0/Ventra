import { useEffect, useState } from 'react';
import { textoNavidadCorto } from '../../utils/navidad';

/** Milisegundos hasta las 00:00:01 de mañana */
function hastaMedianoche() {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1).getTime() - n.getTime();
}

/**
 * "Faltan X días para Navidad" del carrito vacío. Se actualiza solo al cambiar el día con UN
 * temporizador que despierta una vez a la medianoche (no un reloj que corre todo el tiempo):
 * entre medianoche y medianoche no gasta nada. Solo se redibuja este cartelito, no la caja.
 */
export default function CuentaNavidad({ className = '' }: { className?: string }) {
  const [texto, setTexto] = useState(textoNavidadCorto);

  useEffect(() => {
    let t: number;
    const programar = () => {
      t = window.setTimeout(() => { setTexto(textoNavidadCorto()); programar(); }, hastaMedianoche());
    };
    programar();
    // Si la PC estuvo suspendida, al volver puede haber cambiado el día: se revisa una vez al volver
    const alVolver = () => { if (!document.hidden) { setTexto(textoNavidadCorto()); window.clearTimeout(t); programar(); } };
    document.addEventListener('visibilitychange', alVolver);
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', alVolver); };
  }, []);

  if (!texto) return null;
  return <p className={className}>{texto}</p>;
}
