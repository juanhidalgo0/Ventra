/**
 * Impresión directa en la app de escritorio: el ticket y la factura salen solos por la impresora
 * de tickets (la térmica), y los cierres y reportes por la impresora de reportes si se eligió una
 * (la común, A4). Cada PC elige las suyas. En el navegador no se puede imprimir sin preguntar,
 * así que ahí se sigue usando window.print().
 */
import { getTicketWidth } from './ticketLook';
import { markSilentPrint } from './printing';

const invoke = () => {
  const t = (window as any).__TAURI__;
  return (t?.core?.invoke || t?.invoke) as ((cmd: string, args?: any) => Promise<any>) | undefined;
};

const KEY = 'ventra_ticket_printer';
const AUTO_KEY = 'ventra_auto_print_invoice';
const REPORT_KEY = 'ventra_report_printer';

export const canPrintSilently = () => !!invoke();

export const getTicketPrinter = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
export const setTicketPrinter = (name: string) => { try { localStorage.setItem(KEY, name); } catch { /* sin espacio */ } };

/** Impresora de cierres y reportes. Vacía = se abre el cuadro de impresión para elegir */
export const getReportPrinter = () => { try { return localStorage.getItem(REPORT_KEY) || ''; } catch { return ''; } };
export const setReportPrinter = (name: string) => { try { localStorage.setItem(REPORT_KEY, name); } catch { /* sin espacio */ } };

/** Encendido salvo que se haya apagado a mano */
export const getAutoPrintInvoice = () => { try { return localStorage.getItem(AUTO_KEY) !== '0'; } catch { return true; } };
export const setAutoPrintInvoice = (on: boolean) => { try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch { /* sin espacio */ } };

export async function listPrinters(): Promise<string[]> {
  const inv = invoke();
  if (!inv) return [];
  try { return (await inv('list_printers')) || []; } catch { return []; }
}

/**
 * Imprime la pantalla actual (con su CSS de impresión) sin preguntar: los tickets por la impresora
 * de tickets y los reportes por la de reportes. Tira error si no salió.
 */
export async function printSilently(kind: 'ticket' | 'report' = 'ticket', reportPage?: { width: number; height: number }): Promise<void> {
  const inv = invoke();
  if (!inv) throw new Error('Solo en la app de escritorio');
  const printer = (kind === 'report' ? getReportPrinter() : getTicketPrinter()) || null;
  if (kind === 'report') {
    // Hoja A5: se le dice el tamaño (sin esto WebView2 usa su hoja de siempre)
    await inv('silent_print', reportPage ? { printer, pageWidthMm: reportPage.width, pageHeightMm: reportPage.height } : { printer });
    return;
  }
  // Ticket: la hoja es del ancho del rollo y del largo del ticket, sin márgenes. Si no se le
  // dice, WebView2 usa hoja carta con 1 cm de margen y en la térmica salía achicado o en blanco.
  const page = await ticketPageSize();
  const style = document.createElement('style');
  style.textContent = `@media print { @page { size: ${page.width}mm ${page.height}mm; margin: 0 !important; } }`;
  document.head.appendChild(style);
  markSilentPrint(true);
  try {
    await inv('silent_print', { printer, pageWidthMm: page.width, pageHeightMm: page.height });
  } finally {
    markSilentPrint(false);
    style.remove();
  }
}

/** Lo que puede estar por imprimirse como ticket (ver ticketPrintCss) */
const TICKET_SELECTORS = ['#printable-receipt', '#printable-receipt-test', '#printable-quote'];
const PX_TO_MM = 25.4 / 96;

/**
 * Ancho del rollo y largo del ticket en mm. El ticket está oculto en pantalla, así que se mide
 * una copia fuera de la vista con la misma letra y márgenes que al imprimir. Si no se puede
 * medir, va el largo de siempre (297 mm).
 */
async function ticketPageSize(): Promise<{ width: number; height: number }> {
  const width = getTicketWidth();
  const narrow = width === 58;
  let tallest = 0;
  const els = TICKET_SELECTORS.flatMap((s) => Array.from(document.querySelectorAll<HTMLElement>(s)));
  for (const el of els) {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.removeAttribute('id');
    copy.style.cssText = `display:block;position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;
      width:${width}mm;box-sizing:border-box;padding:${narrow ? '2mm 2mm 10mm 2mm' : '4mm 4mm 12mm 4mm'};
      font-family:'Courier New',Courier,monospace;font-size:${narrow ? '7.5pt' : '8.5pt'};line-height:1.4`;
    document.body.appendChild(copy);
    try {
      // El logo y los QR tienen que estar cargados para medir su alto
      await Promise.race([
        Promise.all(Array.from(copy.querySelectorAll('img')).map((img) => img.decode().catch(() => undefined))),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
      tallest = Math.max(tallest, copy.getBoundingClientRect().height * PX_TO_MM);
    } finally {
      copy.remove();
    }
  }
  if (!tallest) return { width, height: 297 };
  // Un margen de seguridad para que nunca se parta en dos hojas
  return { width, height: Math.ceil(Math.max(60, tallest * 1.05 + 8)) };
}

/** Aviso cuando el ticket no salió: qué pasó y dónde se arregla */
export const printFailMessage = (err: any) =>
  `No se imprimió el ticket: ${err?.message || err || 'la impresora no respondió'}. Revisá que la impresora térmica esté prendida y elegida en Configuración → Impresoras de esta PC, y volvé a imprimir.`;

/**
 * Cierres, arqueos y reportes: directo a la impresora de reportes si esta PC tiene una elegida;
 * si no (o si falla), el cuadro de impresión de siempre para elegir dónde.
 */
export async function printReport(reportPage?: { width: number; height: number }): Promise<void> {
  if (canPrintSilently() && getReportPrinter()) {
    const { default: toast } = await import('react-hot-toast');
    const aviso = toast.loading('Imprimiendo...');
    try {
      await printSilently('report', reportPage);
      toast.success(`Impreso en ${getReportPrinter()}`, { id: aviso, duration: 3000 });
      return;
    } catch (err: any) {
      toast.error(`${err?.message || err || 'No se pudo imprimir'}. Elegí la impresora en el cuadro.`, { id: aviso, duration: 6000 });
    }
  }
  window.print();
}
