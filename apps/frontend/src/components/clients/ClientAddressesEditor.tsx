import { MapPin, Plus, Trash2 } from 'lucide-react';
import { ClientAddress, newAddressId, parseClientAddresses } from './clientAddresses';

/**
 * Otras direcciones del cliente: el Ministerio de Educación es un solo cliente pero compra para
 * muchas escuelas, y cada factura sale con la dirección de la escuela que eligió el cajero.
 */
export default function ClientAddressesEditor({ value, onChange, mobile = false }: { value: unknown; onChange: (list: ClientAddress[]) => void; mobile?: boolean }) {
  const list = parseClientAddresses(value);
  // Las filas recién agregadas todavía vacías también se muestran
  const rows: ClientAddress[] = Array.isArray(value) ? (value as ClientAddress[]) : list;
  const set = (i: number, patch: Partial<ClientAddress>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => onChange([...rows, { id: newAddressId(), name: '', address: '', locality: '' }]);
  const remove = (i: number) => onChange(rows.filter((_, j) => j !== i));
  const cls = mobile
    ? 'w-full h-11 rounded-xl border border-slate-300 bg-white px-3 text-[15px] outline-none focus:border-emerald-500'
    : 'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500 text-[13px] font-semibold text-slate-700';

  return (
    <div className="rounded-xl bg-slate-50 border border-slate-300 px-4 py-3 space-y-2.5">
      <div className="flex items-start gap-2.5">
        <MapPin className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
        <span className="min-w-0">
          <span className="block text-[13px] font-bold text-slate-800">Otras direcciones (escuelas, sucursales)</span>
          <span className="block text-[12px] text-slate-500 leading-snug">
            Mismo cliente y misma CUIT, distinta dirección. En la caja elegís a cuál va la venta y la factura sale con esa dirección.
          </span>
        </span>
      </div>
      {rows.map((r, i) => (
        <div key={r.id} className={`space-y-2 rounded-xl bg-white border border-slate-200 ${mobile ? 'p-3' : 'p-2.5'}`}>
          <div className="flex gap-2 items-center">
            <input value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Nombre (ej. Escuela N° 12)" className={cls} />
            <button type="button" onClick={() => remove(i)} title="Quitar esta dirección" aria-label="Quitar esta dirección"
              className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
          <div className={mobile ? 'space-y-2' : 'grid grid-cols-[1.5fr_1fr] gap-2'}>
            <input value={r.address} onChange={(e) => set(i, { address: e.target.value })} placeholder="Dirección" className={cls} />
            <input value={r.locality} onChange={(e) => set(i, { locality: e.target.value })} placeholder="Localidad" className={cls} />
          </div>
        </div>
      ))}
      <button type="button" onClick={add}
        className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer">
        <Plus className="w-4 h-4" /> Agregar dirección
      </button>
    </div>
  );
}
