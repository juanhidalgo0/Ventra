/**
 * Ticket en ESC/POS, el idioma de las térmicas: el ticket que se ve en pantalla se dibuja como
 * imagen en blanco y negro al ancho exacto del cabezal y se manda tal cual a la impresora
 * (comando print_raw de la app de escritorio). No pasa por la hoja del driver de Windows, que
 * con algunas Xprinter de 58 mm no sacaba nada aunque otras apps imprimían bien.
 */
import { TICKET_FONT, type TicketWidth } from './ticketLook';

/** Puntos por línea del cabezal (203 dpi): 48 mm útiles en el rollo de 58 y 72 mm en el de 80 */
export const DOTS: Record<TicketWidth, number> = { 58: 384, 80: 576 };
const PRINTABLE_MM: Record<TicketWidth, number> = { 58: 48, 80: 72 };

const SELECTORS = ['#printable-receipt', '#printable-receipt-test', '#printable-quote', '#printable-receipt-history'];

/**
 * El ticket que se está por imprimir: el que tiene montado su CSS de impresión (ticketPrintCss)
 * y algo adentro. Si hay más de uno, el más largo (como al medir la hoja).
 */
export function findTicketToPrint(): HTMLElement | null {
  const css = Array.from(document.querySelectorAll('style')).map((s) => s.textContent || '').join('\n');
  const active = SELECTORS.filter((sel) => css.includes(`${sel}, ${sel} * { visibility: visible`));
  const els = (active.length ? active : SELECTORS)
    .flatMap((s) => Array.from(document.querySelectorAll<HTMLElement>(s)))
    .filter((el) => (el.textContent || '').trim().length > 0);
  if (!els.length) return null;
  if (els.length === 1) return els[0];
  // Sin medir (están ocultos): el de más contenido
  return els.reduce((a, b) => ((b.textContent || '').length > (a.textContent || '').length ? b : a));
}

/** Dibuja el ticket a 1 bit y lo arma en ESC/POS (raster GS v 0), con avance y corte al final */
export async function ticketToEscPos(el: HTMLElement, width: TicketWidth): Promise<Uint8Array> {
  const dots = DOTS[width];
  const narrow = width === 58;
  const copy = el.cloneNode(true) as HTMLElement;
  copy.removeAttribute('id');
  copy.querySelectorAll('style').forEach((s) => s.remove());
  copy.style.cssText = `display:block;position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;z-index:-1;
    width:${PRINTABLE_MM[width]}mm;box-sizing:border-box;padding:0 0.5mm 3mm;margin:0;background:#fff;color:#000;
    font-family:${TICKET_FONT};font-size:${narrow ? '7.5pt' : '8.5pt'};line-height:1.3`;
  document.body.appendChild(copy);
  // html2canvas mide la altura de la letra con una imagen de 1x1 en línea; Tailwind pone las imágenes en
  // bloque y la medida sale mal: el texto quedaba corrido hacia abajo, pisando recuadros y cortado al pie
  const fix = document.createElement('style');
  fix.textContent = 'body > div > img[width="1"][height="1"]{display:inline !important}';
  document.head.appendChild(fix);
  let canvas: HTMLCanvasElement;
  try {
    await Promise.race([
      Promise.all(Array.from(copy.querySelectorAll('img')).map((img) => img.decode().catch(() => undefined))),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
    const { default: html2canvas } = await import('html2canvas');
    const cssWidth = copy.getBoundingClientRect().width || 1;
    canvas = await html2canvas(copy, {
      backgroundColor: '#ffffff',
      scale: dots / cssWidth,
      logging: false,
      useCORS: true,
      onclone: (_doc, clone) => { clone.style.visibility = 'visible'; },
    });
  } finally {
    copy.remove();
    fix.remove();
  }
  return canvasToEscPos(canvas, width);
}

/** Un dibujo cualquiera (ticket, comanda, cuenta) en ESC/POS al ancho del cabezal */
export function canvasToEscPos(canvas: HTMLCanvasElement, width: TicketWidth): Uint8Array {
  const dots = DOTS[width];
  // A exactamente `dots` de ancho
  const w = dots;
  const h = Math.max(1, Math.round(canvas.height * (w / canvas.width)));
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(canvas, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;

  // 1 bit: la térmica no hace grises; el corte alto engrosa los trazos finos. Se corta el blanco de abajo.
  const rowBytes = w / 8;
  const bits = new Uint8Array(rowBytes * h);
  let lastInk = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      if (px[i + 3] > 0 && lum < 185) {
        bits[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
        lastInk = y;
      }
    }
  }
  const rows = Math.min(h, lastInk + 8);

  const parts: number[] = [0x1b, 0x40]; // ESC @: reinicia la impresora
  // De a franjas de 128 líneas: hay térmicas con poca memoria que cortan imágenes largas
  for (let y0 = 0; y0 < rows; y0 += 128) {
    const n = Math.min(128, rows - y0);
    parts.push(0x1d, 0x76, 0x30, 0x00, rowBytes & 0xff, rowBytes >> 8, n & 0xff, n >> 8);
    const band = bits.subarray(y0 * rowBytes, (y0 + n) * rowBytes);
    for (let i = 0; i < band.length; i++) parts.push(band[i]);
  }
  parts.push(0x1b, 0x64, 0x05); // ESC d 5: avanza para cortar a mano
  parts.push(0x1d, 0x56, 0x42, 0x00); // GS V B: corte (las que no tienen cuchilla lo ignoran)
  return Uint8Array.from(parts);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
