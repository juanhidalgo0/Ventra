import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { afterPaint } from './printToPdf';
import { printReport } from './ticketPrinter';
import { getPaperSize, PAPER, type SheetSize } from './paperSize';

/**
 * Imprime hojas A4 (notas de venta, remitos, hojas de carga y de ruta) sin tocar la pantalla:
 * se dibujan aparte, se imprime solo eso y se borran. Va por la impresora de reportes (la A4)
 * si la PC tiene una elegida; si no, abre el cuadro de impresión. Cada hoja que tenga que
 * empezar en una página nueva lleva `breakBefore: 'page'`.
 */
const printCss = (size: SheetSize) => `
  @media print {
    @page { size: ${size === 'A5L' ? 'A4' : size} portrait !important; margin: ${PAPER[size].margin}mm !important; }
    html, body, #root { width: auto !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
    body * { visibility: hidden !important; }
    #printable-receipt { display: none !important; }
    #ventra-a4-print, #ventra-a4-print * { visibility: visible !important; }
    #ventra-a4-print { display: block !important; position: absolute !important; left: 0 !important; top: 0 !important; width: ${size === 'A5' ? '190mm' : '100%'} !important; ${size === 'A5' ? `zoom: ${PAPER.A5.scale} !important;` : ''} }
  }
`;

/** `size`: A4 o A5 (por defecto, el elegido en esta PC; ver utils/paperSize) */
export async function printA4(content: ReactNode, sheet: SheetSize = getPaperSize()) {
  // Media hoja: va en una A4 y cada nota ocupa solo la mitad de arriba (como los sistemas de pedidos)
  const size = sheet === 'A5L' ? 'A4' : sheet;
  const host = document.createElement('div');
  host.id = 'ventra-a4-print';
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:190mm;background:#fff;';
  const style = document.createElement('style');
  style.textContent = printCss(size);
  document.body.append(host, style);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(content));
    await afterPaint();
    await printReport(size === 'A5' ? { width: PAPER.A5.w, height: PAPER.A5.h } : undefined);
  } finally {
    root.unmount();
    host.remove();
    style.remove();
  }
}
