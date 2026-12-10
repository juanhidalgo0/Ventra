/**
 * Convierte una hoja de impresión de la app (las mismas que imprime la PC, montadas ocultas
 * con "hidden print:block") en un PDF A4 que se descarga. Se usa en el celular, donde no hay
 * impresora: la hoja se copia fuera de pantalla con el ancho de una A4, se fotografía con
 * html2canvas y se reparte en páginas con jsPDF.
 */
const A4_WIDTH_PX = 794; // 210 mm a 96 ppp
const PAGE_W_MM = 210;
const PAGE_H_MM = 297;
const MARGIN_MM = 4; // igual que @page { margin: 4mm } de las hojas

/** Fotografía una hoja de impresión con el ancho de una A4 (ver downloadPrintableAsPdf) */
export async function printableToCanvas(source: HTMLElement, opts: { remove?: string[] } = {}): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import('html2canvas');
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${A4_WIDTH_PX}px;background:#ffffff;color:#000000;pointer-events:none;`;
  const clone = source.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.className = '';
  // Las hojas que acomodan las firmas al pie (flex) lo conservan; el resto se muestra como bloque
  if (clone.style.display !== 'flex') clone.style.display = 'block';
  // La hoja de la vista previa lleva sombra de papel: en el archivo no
  clone.style.boxShadow = 'none';
  for (const sel of opts.remove || []) clone.querySelectorAll(sel).forEach((el) => el.remove());
  host.appendChild(clone);
  document.body.appendChild(host);
  try {
    return await html2canvas(host, {
      scale: 2, backgroundColor: '#ffffff', windowWidth: A4_WIDTH_PX, logging: false,
      onclone: (doc) => {
        const st = doc.createElement('style');
        st.textContent = 'td, th { position: relative; top: -2px; }';
        doc.head.appendChild(st);
      },
    });
  } finally {
    host.remove();
  }
}

/**
 * PDF A4 con una o más hojas: cada una empieza en una página nueva (si es más larga que una
 * página, sigue en la próxima).
 */
export async function sheetsToPdfBlob(sheets: HTMLElement[], size: 'A4' | 'A5' | 'A5L' = 'A4'): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: size === 'A5' ? 'a5' : 'a4', orientation: 'portrait' });
  // A5: la misma hoja achicada (mismo margen proporcional)
  const PAGE_W_MM = size === 'A5' ? 148 : 210;
  const PAGE_H_MM = size === 'A5' ? 210 : 297;
  const MARGIN_MM = size === 'A5' ? 3 : 4;
  let first = true;
  for (const sheet of sheets) {
    const canvas = await printableToCanvas(sheet);
    const imgW = PAGE_W_MM - MARGIN_MM * 2;
    const pxPerMm = canvas.width / imgW;
    const pagePx = Math.floor((PAGE_H_MM - MARGIN_MM * 2) * pxPerMm);
    for (let y = 0; y < canvas.height; y += pagePx) {
      const h = Math.min(pagePx, canvas.height - y);
      if (h < 4) break;
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = h;
      slice.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      if (!first) pdf.addPage();
      first = false;
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', MARGIN_MM, MARGIN_MM, imgW, h / pxPerMm);
    }
  }
  return pdf.output('blob');
}

export async function downloadPrintableAsPdf(source: HTMLElement, filename: string, opts: { remove?: string[] } = {}) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);

  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${A4_WIDTH_PX}px;background:#ffffff;color:#000000;pointer-events:none;`;
  const clone = source.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.className = '';
  // Las hojas que acomodan las firmas al pie (flex) lo conservan; el resto se muestra como bloque
  if (clone.style.display !== 'flex') clone.style.display = 'block';
  for (const sel of opts.remove || []) clone.querySelectorAll(sel).forEach((el) => el.remove());
  host.appendChild(clone);
  document.body.appendChild(host);

  try {
    const canvas = await html2canvas(host, {
      scale: 2, backgroundColor: '#ffffff', windowWidth: A4_WIDTH_PX, logging: false,
      // html2canvas dibuja el texto de las celdas de tabla unos píxeles más abajo que el
      // navegador y la línea de cada fila lo tacha: en la copia se sube el texto de las celdas.
      onclone: (doc) => {
        const st = doc.createElement('style');
        st.textContent = 'td, th { position: relative; top: -2px; }';
        doc.head.appendChild(st);
      },
    });
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const imgW = PAGE_W_MM - MARGIN_MM * 2;
    const pxPerMm = canvas.width / imgW;
    const pagePx = Math.floor((PAGE_H_MM - MARGIN_MM * 2) * pxPerMm);
    for (let y = 0, page = 0; y < canvas.height; y += pagePx, page++) {
      const h = Math.min(pagePx, canvas.height - y);
      if (h < 4) break;
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = h;
      slice.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      if (page > 0) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', MARGIN_MM, MARGIN_MM, imgW, h / pxPerMm);
    }
    pdf.save(filename);
  } finally {
    host.remove();
  }
}

/**
 * Espera a que React pinte la hoja recién montada (dos cuadros) y a que carguen las fuentes.
 * Con la pestaña en segundo plano los cuadros no llegan: a los 400 ms se sigue igual.
 */
export const afterPaint = () =>
  new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      const fonts = (document as any).fonts;
      Promise.race([fonts?.ready || Promise.resolve(), new Promise((r) => setTimeout(r, 1500))]).then(() => resolve());
    };
    requestAnimationFrame(() => requestAnimationFrame(finish));
    setTimeout(finish, 400);
  });
