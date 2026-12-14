import { useEffect, useState } from 'react';
import { STORE_SETTINGS_EVENT } from '../services/storeSettings';

/**
 * Control de anulaciones: función premium ($9.900/mes aparte del plan, firebase/functions/extras.js).
 * La nube prende o apaga el ajuste del comercio `void_control` ('1' / '0', store_settings) según la
 * prueba, el pago o lo que decida Ventra, y deja en `void_control_info` el porqué y hasta cuándo.
 * Sin valor (PC sin sincronizar o de antes) queda prendido, como siempre.
 */
export const voidControlOn = () => localStorage.getItem('void_control') !== '0';

export interface PremiumInfo {
  /** gift = regalado · paid = pago · trial = prueba gratis · expired = terminó la prueba · off = apagado por Ventra */
  why: 'gift' | 'paid' | 'trial' | 'expired' | 'off' | null;
  until: string | null;
  price: number;
}

export const VOID_CONTROL_PRICE = 9900;

export function voidControlInfo(): PremiumInfo {
  try {
    const v = JSON.parse(localStorage.getItem('void_control_info') || 'null');
    if (v && typeof v === 'object') return { why: v.why ?? null, until: v.until ?? null, price: Number(v.price) || VOID_CONTROL_PRICE };
  } catch { /* sin dato */ }
  return { why: null, until: null, price: VOID_CONTROL_PRICE };
}

/** Dónde se suma: Mi cuenta en la web (con la cuenta de Google del comercio) */
export const PREMIUM_URL = 'https://ventra.store/cuenta.html#premium';

/** Estado que se actualiza solo cuando la nube cambia el ajuste (empieza o termina la prueba, se paga) */
export function useVoidControl() {
  const read = () => ({ on: voidControlOn(), info: voidControlInfo() });
  const [s, setS] = useState(read);
  useEffect(() => {
    const refresh = () => setS(read());
    window.addEventListener(STORE_SETTINGS_EVENT, refresh);
    return () => window.removeEventListener(STORE_SETTINGS_EVENT, refresh);
  }, []);
  return s;
}
