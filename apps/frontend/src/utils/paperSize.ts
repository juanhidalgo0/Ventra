import { useEffect, useState } from 'react';

/**
 * Tamaño de las hojas que se imprimen en la impresora común (notas de venta, remitos, pedidos,
 * hojas de carga y de ruta, resúmenes, presupuestos): A4 o A5. Se elige en la vista previa
 * de la hoja y queda guardado en esta PC (cada PC puede tener otra impresora o papel).
 * En A5 sale la misma hoja achicada en proporción (A5 = A4 al 70,7 %): nada se corta ni se desarma.
 */
export type PaperSize = 'A4' | 'A5';
/** Además de A4/A5: la media hoja (A5) de las notas de venta: una A4 con la nota en la mitad de arriba */
export type SheetSize = PaperSize | 'A5L';

const KEY = 'ventra_sheet_size';
const EVENT = 'ventra:sheet-size';

export function getPaperSize(): PaperSize {
  try { return localStorage.getItem(KEY) === 'A5' ? 'A5' : 'A4'; } catch { return 'A4'; }
}

export function setPaperSize(size: PaperSize) {
  try { localStorage.setItem(KEY, size); } catch { /* sin guardado: queda A4 */ }
  window.dispatchEvent(new Event(EVENT));
}

export function usePaperSize(): [PaperSize, (s: PaperSize) => void] {
  const [size, setSize] = useState<PaperSize>(getPaperSize);
  useEffect(() => {
    const on = () => setSize(getPaperSize());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return [size, setPaperSize];
}

/** Medidas de la hoja en mm (vertical) y el margen que usamos al imprimir */
export const PAPER = {
  A4: { w: 210, h: 297, margin: 10, scale: 1 },
  A5: { w: 148, h: 210, margin: 7, scale: 0.705 },
  A5L: { w: 210, h: 148, margin: 6, scale: 1 },
} as const;
