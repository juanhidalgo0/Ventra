import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import type { Report } from '../../utils/report';
import { Field, Input, Select } from '../ui/Field';
import { Segmented } from '../ui/Page';
import { SkeletonTable } from '../ui/Skeleton';
import { Table, Td, Th, Tr } from '../ui/Table';

interface Row { id: string; name: string; code: string; unit: string; sold: number; stock: number | null; minStock: number; daysLeft: number | null }
interface Data { suppliers: { id: string; name: string; products: number }[]; rows: Row[] }
type Period = 'today' | 'week' | 'month' | 'custom';

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const UNITS: Record<string, string> = { KG: ' kg', L: ' l' };
const qty = (n: number, unit: string) => `${nf.format(n)}${UNITS[unit] || ''}`;
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const localDay = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDay(d); };
const lasts = (r: Row) => r.daysLeft === null ? '' : r.daysLeft === 0 ? 'Menos de 1 día' : `${r.daysLeft} ${r.daysLeft === 1 ? 'día' : 'días'}`;

/**
 * Reportes → Ventas por proveedor: lo que se vendió de cada producto de un proveedor en el período
 * y cuánto stock queda, para armar el pedido. `onReport` deja listo lo que bajan los botones Excel y PDF.
 */
export default function SupplierSalesReport({ onReport }: { onReport: (r: Report | null) => void }) {
  const [params] = useSearchParams();
  const [supplierId, setSupplierId] = useState(params.get('proveedor') || '');
  const [period, setPeriod] = useState<Period>('week');
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(daysAgo(0));
  const [onlySold, setOnlySold] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const first = period === 'custom' ? from : daysAgo(period === 'today' ? 0 : period === 'week' ? 6 : 29);
  const last = period === 'custom' ? to : daysAgo(0);
  const badRange = !first || !last || first > last;

  useEffect(() => {
    if (badRange) return;
    let alive = true;
    setLoading(true);
    setFailed(false);
    const end = localDay(last);
    end.setHours(23, 59, 59, 999);
    api.get('/sales/reports/ventas_proveedor', { params: { from: localDay(first).toISOString(), to: end.toISOString(), supplierId } })
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) { setData((d) => d && { ...d, rows: [] }); setFailed(true); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [supplierId, first, last, badRange]);

  const supplier = data?.suppliers.find((s) => s.id === supplierId);
  const rows = useMemo(() => (data?.rows || []).filter((r) => !onlySold || r.sold > 0), [data, onlySold]);
  const ready = !!supplier && !loading && !failed && !badRange;

  useEffect(() => {
    if (!ready || !supplier) { onReport(null); return; }
    const day = (iso: string) => localDay(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const range = first === last ? day(first) : `${day(first)} al ${day(last)}`;
    onReport({
      title: `Ventas por proveedor: ${supplier.name}`,
      subtitle: `Período: ${range} · Stock al ${new Date().toLocaleDateString('es-AR')}`,
      fileName: `Ventas ${supplier.name} ${range}`.replace(/\//g, '-'),
      tables: [{
        title: 'Productos',
        columns: [{ header: 'Producto' }, { header: 'Código' }, { header: 'Vendidas', type: 'number' }, { header: 'Stock que queda', type: 'number' }, { header: 'Mínimo', type: 'number' }, { header: 'Alcanza para' }],
        rows: rows.map((r) => [r.name, r.code, r.sold, r.stock, r.minStock || null, lasts(r)]),
        emptyText: 'No hay productos para mostrar',
      }],
      notes: ['"Alcanza para" se calcula con el ritmo de venta del período elegido. Lo vendido en packs y combos se cuenta en las unidades de cada producto.'],
    });
  }, [ready, supplier, rows, first, last, onReport]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Proveedor" className="w-full sm:w-72">
          <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">Elegí un proveedor</option>
            {data?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.products})</option>)}
          </Select>
        </Field>
        <Segmented<Period>
          options={[{ id: 'today', label: 'Hoy' }, { id: 'week', label: '7 días' }, { id: 'month', label: '30 días' }, { id: 'custom', label: 'Fechas' }]}
          value={period}
          onChange={setPeriod}
        />
        {period === 'custom' && (
          <>
            <Field label="Desde"><Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="Hasta"><Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Field>
          </>
        )}
      </div>

      {badRange ? (
        <p className="text-cuerpo text-slate-600 text-center py-10">Revisá las fechas: "Desde" tiene que ser anterior a "Hasta".</p>
      ) : loading ? (
        <SkeletonTable rows={8} cols={4} />
      ) : failed ? (
        <p className="text-cuerpo text-slate-600 text-center py-10">No se pudieron cargar los datos. Probá de nuevo en un momento.</p>
      ) : !supplier ? (
        <p className="text-cuerpo text-slate-600 text-center py-10">
          {data?.suppliers.length ? 'Elegí un proveedor para ver qué vendiste de sus productos y cuánto stock te queda.' : 'Todavía no hay productos con proveedor. Se asigna en la ficha del producto o al cargar una compra.'}
        </p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-cuerpo text-slate-700 cursor-pointer w-fit">
            <input type="checkbox" checked={onlySold} onChange={(e) => setOnlySold(e.target.checked)} className="size-4 accent-rose-600" />
            Solo los que se vendieron
          </label>
          {rows.length === 0 ? (
            <p className="text-cuerpo text-slate-600 text-center py-10">No se vendió ningún producto de este proveedor en el período.</p>
          ) : (
            <Table>
              <thead><tr><Th>Producto</Th><Th align="right">Vendidas</Th><Th align="right">Stock que queda</Th><Th align="right">Alcanza para</Th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const low = r.stock !== null && (r.stock <= 0 || r.stock <= r.minStock || (r.daysLeft !== null && r.daysLeft < 7));
                  return (
                    <Tr key={r.id}>
                      <Td><span className="font-semibold text-slate-900">{r.name}</span>{r.code && <span className="block text-chico text-slate-500">{r.code}</span>}</Td>
                      <Td align="right" className="font-semibold">{qty(r.sold, r.unit)}</Td>
                      <Td align="right" className={`font-semibold ${low ? '!text-red-600' : ''}`}>{r.stock === null ? 'Sin límite' : qty(r.stock, r.unit)}</Td>
                      <Td align="right" className="text-slate-600">{lasts(r) || '—'}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
          <p className="text-chico text-slate-500">El stock es el de ahora. "Alcanza para" usa el ritmo de venta del período. En rojo, lo que conviene pedir: llegó al mínimo o dura menos de una semana.</p>
        </>
      )}
    </div>
  );
}
