/**
 * Impresión directa en la app de escritorio: el ticket y la factura salen solos por la impresora
 * de tickets (la térmica), y los cierres y reportes por la impresora de reportes si se eligió una
 * (la común, A4). Cada PC elige las suyas. En el navegador no se puede imprimir sin preguntar,
 * así que ahí se sigue usando window.print().
 */
import { TICKET_FONT, getTicketWidth, widthFromPrinterName, type TicketWidth } from './ticketLook';
import { markSilentPrint } from './printing';
import { findTicketToPrint, ticketToEscPos, canvasToEscPos, bytesToBase64 } from './escposTicket';

const invoke = () => {
  const t = (window as any).__TAURI__;
  return (t?.core?.invoke || t?.invoke) as ((cmd: string, args?: any) => Promise<any>) | undefined;
};

const KEY = 'ventra_ticket_printer';
const AUTO_KEY = 'ventra_auto_print_invoice';
const REPORT_KEY = 'ventra_report_printer';
const MODE_KEY = 'ventra_ticket_mode';
const WIDTH_KEY = 'ventra_ticket_width';

/**
 * Cómo le llega el ticket a la impresora:
 * - directo: dibujado en ESC/POS y mandado tal cual (no depende del driver ni del papel de Windows)
 * - windows: como una hoja, por el driver (sirve para impresoras que no son térmicas)
 * - auto: directo si la impresora tiene nombre de térmica; si no, por Windows. Si uno falla, el otro.
 */
export type TicketMode = 'auto' | 'raw' | 'windows';
export const getTicketMode = (): TicketMode => {
  try { const m = localStorage.getItem(MODE_KEY); return m === 'raw' || m === 'windows' ? m : 'auto'; } catch { return 'auto'; }
};
export const setTicketMode = (m: TicketMode) => { try { localStorage.setItem(MODE_KEY, m); } catch { /* sin espacio */ } };

/** Nombres de las térmicas de siempre: genéricas chinas, Xprinter, Epson TM, 3nStar, Bixolon, Star… */
export const looksThermal = (name: string) =>
  widthFromPrinterName(name) !== null ||
  /(^|[^a-z])(pos|tm-?[a-z]?\d+|tsp|srp|ct-s|thermal|t[eé]rmica|receipt|ticket|xprinter|3nstar|gadnic|bixolon|sewoo|citizen|hasar|nictom|zjiang|gprinter|rongta|star)([^a-z]|$)/i.test(name) ||
  /^(pos|xp|tm|tsp|srp)[-\s]?\d/i.test(name);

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
export function printSilently(kind: 'ticket' | 'report' = 'ticket', reportPage?: { width: number; height: number }): Promise<void> {
  return inLine(() => printNow(kind, reportPage));
}

/**
 * De a una impresión por vez: si el ticket y una comanda salen juntos, la segunda espera. Por
 * Windows se imprime "la pantalla", y dos a la vez se mezclaban en la misma hoja.
 */
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(job: () => Promise<T>): Promise<T> {
  const next = line.then(job, job);
  line = next.catch(() => undefined);
  return next;
}

/** Ancho del rollo de una impresora: el que dice su nombre y, si no lo dice, el de Configuración */
export const rollWidth = (name: string): TicketWidth => widthFromPrinterName(name) || getTicketWidth();

/**
 * Imprime un dibujo (comanda, cuenta de la mesa) por una impresora puntual. Igual que el ticket:
 * directo a la térmica, por Windows a las demás, y si un camino falla prueba el otro.
 * En el navegador abre el cuadro de impresión. Tira error si no salió.
 */
export function printDrawing(draw: (width: TicketWidth) => HTMLCanvasElement, printer = getTicketPrinter()): Promise<void> {
  return inLine(async () => {
    const inv = invoke();
    const name = printer || (inv ? await inv('default_printer').catch(() => '') : '') || '';
    const width = printer && printer !== getTicketPrinter() ? rollWidth(name) : ticketWidthFor(name);
    const canvas = draw(width);
    if (!inv) { await sheetOf(canvas, width, async () => { window.print(); }); return; }
    const raw = () => inv('print_raw', { printer: printer || null, data: bytesToBase64(canvasToEscPos(canvas, width)) });
    const sheet = () => sheetOf(canvas, width, async (h) => {
      markSilentPrint(true);
      try { await inv('silent_print', { printer: printer || null, pageWidthMm: width, pageHeightMm: h }); } finally { markSilentPrint(false); }
    });
    const mode = getTicketMode();
    const rawFirst = mode === 'raw' || (mode === 'auto' && looksThermal(name));
    try {
      await (rawFirst ? raw() : sheet());
    } catch (err) {
      if (isPrinterDown(err) || (!rawFirst && !looksThermal(name))) throw err;
      try { await (rawFirst ? sheet() : raw()); } catch { throw err; }
    }
  });
}

/**
 * La impresora está apagada, sin papel o trabada (lo dice la app de escritorio, que ya sacó el
 * trabajo de la cola): mandarlo por el otro camino lo dejaría en la misma cola y saldría después.
 */
const isPrinterDown = (err: any) => /^la impresora (no tiene papel|está apagada|tiene la cola|dio error)/.test(String(err?.message || err || ''));

/** Muestra solo el dibujo en la hoja (todo lo demás escondido) mientras dura la impresión */
async function sheetOf(canvas: HTMLCanvasElement, width: TicketWidth, print: (heightMm: number) => Promise<void>) {
  const printable = width - (width === 58 ? 8 : 6);
  const height = Math.ceil(Math.max(40, (canvas.height / canvas.width) * printable + 10));
  const host = document.createElement('div');
  host.id = 'printable-drawing';
  host.style.display = 'none';
  const img = new Image();
  img.src = canvas.toDataURL('image/png');
  img.style.cssText = `display:block;width:${printable}mm;height:auto;margin:2mm auto 0`;
  host.appendChild(img);
  const style = document.createElement('style');
  style.textContent = `@media print {
    @page { size: ${width}mm ${height}mm; margin: 0 !important; }
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; width: ${width}mm !important; overflow: hidden !important; }
    body > *:not(#printable-drawing) { display: none !important; }
    #printable-drawing, #printable-drawing * { display: block !important; visibility: visible !important; }
  }`;
  document.body.appendChild(host);
  document.head.appendChild(style);
  const clean = () => { host.remove(); style.remove(); };
  try {
    await img.decode().catch(() => undefined);
    if (invoke()) { await print(height); clean(); return; }
    // Navegador: en tablets y celulares window.print() vuelve antes de armar la hoja
    await new Promise<void>((resolve) => {
      const end = () => { window.removeEventListener('afterprint', end); clearTimeout(t); resolve(); };
      const t = setTimeout(end, 60_000);
      window.addEventListener('afterprint', end);
      print(height).catch(end);
    });
    clean();
  } catch (err) { clean(); throw err; }
}

async function printNow(kind: 'ticket' | 'report' = 'ticket', reportPage?: { width: number; height: number }): Promise<void> {
  const inv = invoke();
  if (!inv) throw new Error('Solo en la app de escritorio');
  const printer = (kind === 'report' ? getReportPrinter() : getTicketPrinter()) || null;
  if (kind === 'report') {
    // Hoja A5: se le dice el tamaño (sin esto WebView2 usa su hoja de siempre)
    await inv('silent_print', reportPage ? { printer, pageWidthMm: reportPage.width, pageHeightMm: reportPage.height } : { printer });
    return;
  }
  // Ticket: el nombre de verdad (la predeterminada de Windows si no se eligió) para saber
  // el ancho del rollo y si es térmica
  const name = printer || (await inv('default_printer').catch(() => '')) || '';
  const width = ticketWidthFor(name);
  const mode = getTicketMode();
  const rawFirst = mode === 'raw' || (mode === 'auto' && looksThermal(name));
  const first = rawFirst ? () => printRaw(inv, printer, width) : () => printWithSheet(inv, printer, width);
  const second = rawFirst ? () => printWithSheet(inv, printer, width) : () => printRaw(inv, printer, width);
  try {
    await first();
  } catch (err) {
    // A prueba de fallas: si un camino da error se prueba el otro antes de avisar
    console.warn('[ticket] falló la impresión, pruebo el otro modo', err);
    if (isPrinterDown(err)) throw err;
    // (a una impresora común no se le manda ESC/POS: sacaría hojas con símbolos)
    if (!rawFirst && !looksThermal(name)) throw err;
    try { await second(); } catch { throw err; }
  }
}

/** Ancho elegido en Configuración; si nunca se eligió, el que dice el nombre de la impresora */
function ticketWidthFor(name: string): TicketWidth {
  try {
    const saved = localStorage.getItem(WIDTH_KEY);
    if (saved === '58' || saved === '80') return Number(saved) as TicketWidth;
  } catch { /* sin acceso */ }
  return widthFromPrinterName(name) || getTicketWidth();
}

type Invoke = (cmd: string, args?: any) => Promise<any>;

/** Directo en ESC/POS, sin el driver de Windows */
async function printRaw(inv: Invoke, printer: string | null, width: TicketWidth) {
  const el = findTicketToPrint();
  if (!el) throw new Error('No encontré el ticket para imprimir');
  const bytes = await ticketToEscPos(el, width);
  await inv('print_raw', { printer, data: bytesToBase64(bytes) });
}

/**
 * Como hoja por el driver: del ancho del rollo y del largo del ticket, sin márgenes. Si no se le
 * dice, WebView2 usa hoja carta con 1 cm de margen y en la térmica salía achicado o en blanco.
 */
async function printWithSheet(inv: Invoke, printer: string | null, width: TicketWidth) {
  const page = await ticketPageSize(width);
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
const TICKET_SELECTORS = ['#printable-receipt', '#printable-receipt-test', '#printable-quote', '#printable-receipt-history'];
const PX_TO_MM = 25.4 / 96;

/**
 * Ancho del rollo y largo del ticket en mm. El ticket está oculto en pantalla, así que se mide
 * una copia fuera de la vista con la misma letra y márgenes que al imprimir. Si no se puede
 * medir, va el largo de siempre (297 mm).
 */
async function ticketPageSize(width: TicketWidth = getTicketWidth()): Promise<{ width: number; height: number }> {
  const narrow = width === 58;
  let tallest = 0;
  const els = TICKET_SELECTORS.flatMap((s) => Array.from(document.querySelectorAll<HTMLElement>(s)));
  for (const el of els) {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.removeAttribute('id');
    copy.style.cssText = `display:block;position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;
      width:${width}mm;box-sizing:border-box;padding:${narrow ? '2mm 2mm 10mm 2mm' : '4mm 4mm 12mm 4mm'};
      font-family:${TICKET_FONT};font-size:${narrow ? '7.5pt' : '8.5pt'};line-height:1.3`;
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
