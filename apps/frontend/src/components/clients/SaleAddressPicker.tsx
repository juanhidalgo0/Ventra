import { MapPin } from 'lucide-react';
import { describeClientAddress, parseClientAddresses } from './clientAddresses';

/**
 * A cuál de las direcciones del cliente va la venta (cada escuela del Ministerio). Solo aparece si
 * el cliente tiene otras direcciones cargadas. '' = la dirección de la ficha.
 */
export default function SaleAddressPicker({ client, value, onChange, boxed = false }: { client: any; value: string; onChange: (id: string) => void; boxed?: boolean }) {
  const list = parseClientAddresses(client?.addresses);
  if (!client || !list.length) return null;
  const principal = [client.address, client.locality].filter(Boolean).join(', ');
  const chip = (active: boolean) =>
    `px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer text-left ${
      active ? 'bg-teal-700 border-teal-700 text-white shadow-xs' : 'bg-white dark:bg-slate-800 border-slate-300 text-slate-700 dark:text-slate-300 hover:border-teal-400'
    }`;
  const body = (
    <div className="space-y-1.5">
      <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1">
        <MapPin className="w-3 h-3" /> ¿A qué dirección va? <span className="normal-case tracking-normal font-semibold text-slate-500">(sale en la factura)</span>
      </label>
      <div className="flex flex-wrap gap-1.5 max-h-[120px] overflow-y-auto custom-scrollbar">
        <button type="button" onClick={() => onChange('')} className={chip(!value)} title={principal || 'Sin dirección en la ficha'}>
          {principal ? `La de la ficha (${principal})` : 'La de la ficha'}
        </button>
        {list.map((a) => (
          <button key={a.id} type="button" onClick={() => onChange(a.id)} className={chip(value === a.id)} title={describeClientAddress(a)}>
            {a.name || a.address}
            {a.name && a.address && <span className="font-semibold opacity-75"> · {a.address}</span>}
          </button>
        ))}
      </div>
    </div>
  );
  return boxed ? <div className="p-4 rounded-2xl border bg-teal-50 dark:bg-teal-900/10 border-teal-100 dark:border-teal-800/50">{body}</div> : body;
}
