import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Printer } from 'lucide-react';
import {
  canPrintSilently, listPrinters, getTicketPrinter, setTicketPrinter, getReportPrinter, setReportPrinter,
  getAutoPrintInvoice, setAutoPrintInvoice, getTicketMode, setTicketMode, type TicketMode,
} from '../../utils/ticketPrinter';
import { getTicketWidth, setTicketWidth, widthFromPrinterName } from '../../utils/ticketLook';

/**
 * Impresoras de esta PC: una para tickets y facturas (la térmica) y otra para cierres y reportes
 * (la común). Solo en la app de escritorio, que imprime sin el cuadro de Windows.
 */
export default function TicketPrinterCard() {
  const [printers, setPrinters] = useState<string[]>([]);
  const [printer, setPrinter] = useState(getTicketPrinter());
  const [reportPrinter, setReportPrinterState] = useState(getReportPrinter());
  const [auto, setAuto] = useState(getAutoPrintInvoice());
  const [mode, setMode] = useState<TicketMode>(getTicketMode());

  useEffect(() => { listPrinters().then(setPrinters); }, []);
  if (!canPrintSilently()) return null;

  const select = 'w-full rounded-xl border border-slate-200 px-3 py-2.5 text-medio bg-white';

  return (
    <div className="card p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-rose-50 text-rose-600"><Printer className="w-[18px] h-[18px]" /></span>
          <h3 className="text-medio font-bold text-slate-900 tracking-tight">Impresoras</h3>
        </div>
        <span className="inline-flex items-center h-6 px-2 rounded-md bg-slate-100 text-chico font-medium text-slate-600 whitespace-nowrap">Solo esta PC</span>
      </div>
      <div>
        <label className="block text-chico font-semibold text-slate-600 mb-1.5">Tickets y facturas</label>
        <select
          value={printer}
          onChange={(e) => {
            const name = e.target.value;
            setPrinter(name); setTicketPrinter(name);
            // Si el nombre dice el ancho del rollo (POS-58, XP-80…), el ticket se arma a ese ancho:
            // un ticket de 80 mm en una de 58 sale en blanco o no sale
            const w = widthFromPrinterName(name);
            if (w && w !== getTicketWidth()) {
              setTicketWidth(w);
              toast.success(`Impresora de tickets guardada. El ticket se arma de ${w} mm, como el rollo.`, { duration: 5000 });
            } else toast.success('Impresora de tickets guardada');
          }}
          className={select}
        >
          <option value="">Predeterminada de Windows</option>
          {printers.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <p className="text-chico text-slate-500 mt-1.5">Normalmente la térmica. El ticket sale directo, sin el cuadro de impresión.</p>
      </div>
      <div>
        <label className="block text-chico font-semibold text-slate-600 mb-1.5">Cómo le llega el ticket</label>
        <select
          value={mode}
          onChange={(e) => { const m = e.target.value as TicketMode; setMode(m); setTicketMode(m); toast.success('Guardado. Probalo con "Imprimir prueba" en Cómo sale el ticket.'); }}
          className={select}
        >
          <option value="auto">Automático (recomendado)</option>
          <option value="raw">Directo a la térmica (ESC/POS)</option>
          <option value="windows">Por Windows, como una hoja</option>
        </select>
        <p className="text-chico text-slate-500 mt-1.5">Si el ticket no sale o sale en blanco, probá el otro modo. Automático manda directo a las térmicas y, si falla, prueba por Windows.</p>
      </div>
      <div>
        <label className="block text-chico font-semibold text-slate-600 mb-1.5">Cierres de caja y reportes</label>
        <select
          value={reportPrinter}
          onChange={(e) => { setReportPrinterState(e.target.value); setReportPrinter(e.target.value); toast.success('Impresora de reportes guardada'); }}
          className={select}
        >
          <option value="">Preguntar cada vez</option>
          {printers.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <p className="text-chico text-slate-500 mt-1.5">Normalmente la común (hoja A4). Si elegís una, el arqueo, el cierre del día y los reportes salen directo por ella.</p>
      </div>
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => { setAuto(e.target.checked); setAutoPrintInvoice(e.target.checked); }}
          className="mt-1 w-4 h-4 accent-rose-600"
        />
        <span>
          <span className="block text-medio font-semibold text-slate-800">Imprimir la factura automáticamente</span>
          <span className="block text-chico text-slate-500">Al facturar, el comprobante sale solo por la impresora de tickets, sin tocar nada.</span>
        </span>
      </label>
    </div>
  );
}
