import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { X, Loader2, FileText, Check, ChevronLeft, ChevronRight, AlertTriangle, Search, UserRound } from 'lucide-react';
import api from '../../services/api';
import FiscalDocModal from '../fiscal/FiscalDocModal';
import { describeClientAddress, parseClientAddresses } from './clientAddresses';
import MoneyField from '../ui/MoneyField';

const money = (n: number) => `$ ${(Math.round((n || 0) * 100) / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const day = (d: string) => new Date(d).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' });

/** A nombre de quién sale la factura cuando no es el cliente que compró (Laura compra, se factura al Ministerio o a la cooperadora). */
type Receptor = { id: string; name: string; cuit?: string | null; dni?: string | null; ivaCondition?: string | null; address?: string | null; locality?: string | null };
const recentKey = (clientId: string) => `ventra_factura_a_${clientId}`;
const loadRecent = (clientId: string): Receptor[] => { try { return JSON.parse(localStorage.getItem(recentKey(clientId)) || '[]'); } catch { return []; } };
const saveRecent = (clientId: string, r: Receptor) => {
  try { localStorage.setItem(recentKey(clientId), JSON.stringify([r, ...loadRecent(clientId).filter((x) => x.id !== r.id)].slice(0, 4))); } catch { /* sin espacio */ }
};

/**
 * Factura del mes: todas las compras de un cliente (escuela, organismo) que quedaron sin factura
 * en una sola factura de ARCA. Se eligen las ventas del mes; el mismo producto se suma en un
 * renglón y las devoluciones restan. Ninguna de esas ventas se puede facturar después por separado.
 */
export default function MonthlyInvoiceModal({ client, onClose }: { client: any; onClose: () => void }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [data, setData] = useState<any | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [doc, setDoc] = useState<string | null>(null);
  // Cliente con varias escuelas (sucursales): una factura por cada una. 'ALL' = todas juntas, '' = la de la ficha
  const [dir, setDir] = useState<string>('ALL');
  // A nombre de quién: null = el mismo cliente
  const [otro, setOtro] = useState<Receptor | null>(null);
  const [recent, setRecent] = useState<Receptor[]>(() => loadRecent(client.id));
  const [buscando, setBuscando] = useState(false);
  const [todos, setTodos] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!buscando || todos) return;
    api.get('/clients').then((r) => setTodos(r.data || [])).catch(() => setTodos([]));
  }, [buscando]);
  const encontrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (todos || [])
      .filter((c: any) => c.id !== client.id && (c.cuit || c.dni))
      .filter((c: any) => !t || `${c.name} ${c.cuit || ''} ${c.dni || ''}`.toLowerCase().includes(t))
      .slice(0, 8);
  }, [todos, q, client.id]);
  // Pasar la deuda al que recibe la factura (Bach compra, se le cobra a Betsabé)
  const [moverDeuda, setMoverDeuda] = useState(true);
  // Total redondeado a mano ('' = el de las ventas)
  const [totalManual, setTotalManual] = useState<number | ''>('');
  // Dirección impresa escrita o elegida a mano (null = la automática)
  const [dirTexto, setDirTexto] = useState<string | null>(null);
  // Direcciones del que recibe la factura (el Ministerio con sus escuelas)
  const [otroDirs, setOtroDirs] = useState<any[]>([]);
  useEffect(() => {
    setDirTexto(null); setOtroDirs([]);
    if (!otro?.id) return;
    let vivo = true;
    api.get(`/clients/${otro.id}`).then((r) => { if (vivo) setOtroDirs(parseClientAddresses(r.data?.addresses)); }).catch(() => {});
    return () => { vivo = false; };
  }, [otro?.id]);
  const elegirOtro = (c: any) => {
    const r: Receptor = { id: c.id, name: c.name, cuit: c.cuit, dni: c.dni, ivaCondition: c.ivaCondition, address: c.address, locality: c.locality };
    setOtro(r); setBuscando(false); setQ('');
  };

  useEffect(() => {
    setData(null);
    const from = month;
    const to = new Date(Math.min(Date.now(), new Date(month.getFullYear(), month.getMonth() + 1, 1).getTime() - 1));
    api.get(`/fiscal/clients/${client.id}/monthly`, { params: { from: from.toISOString(), to: to.toISOString() } })
      .then((r) => { setData(r.data); setDir('ALL'); setTotalManual(''); setPicked(new Set((r.data.sales || []).map((s: any) => s.id))); })
      .catch((err) => { setData(false); toast.error(err?.response?.data?.message || 'No se pudieron traer las ventas'); });
  }, [month, client.id]);

  const addresses: any[] = data?.client?.addresses || [];
  const sales: any[] = useMemo(() => (data?.sales || []).filter((s: any) => dir === 'ALL' || (s.addressId || '') === dir), [data, dir]);
  const elegirDir = (d: string) => {
    setDir(d);
    setPicked(new Set((data?.sales || []).filter((s: any) => d === 'ALL' || (s.addressId || '') === d).map((s: any) => s.id)));
  };
  const total = useMemo(() => sales.filter((s: any) => picked.has(s.id)).reduce((t: number, s: any) => t + s.amount, 0), [sales, picked]);
  const elegidas = sales.filter((s: any) => picked.has(s.id)).map((s: any) => s.id);
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ajuste = totalManual === '' ? 0 : Math.round((Number(totalManual) - total) * 100) / 100;
  const totalFactura = Math.round((total + ajuste) * 100) / 100;
  // La dirección que sale impresa si no se toca nada
  const dirAuto = otro
    ? (dir !== 'ALL' && dir ? describeClientAddress(addresses.find((a) => a.id === dir)) : [otro.address, otro.locality].filter(Boolean).join(', '))
    : dir === 'ALL' ? '' : dir ? describeClientAddress(addresses.find((a) => a.id === dir)) : [data?.client?.address, data?.client?.locality].filter(Boolean).join(', ');
  const dirsReceptor: any[] = otro ? otroDirs : addresses;
  const isCurrent = month.getFullYear() === new Date().getFullYear() && month.getMonth() === new Date().getMonth();

  const emit = async () => {
    if (!elegidas.length) return;
    setBusy(true);
    try {
      // Domicilio impreso: el de la escuela elegida (o el de la ficha)
      const domicilio = dirTexto !== null ? { address: dirTexto.trim() || null }
        : dir === 'ALL' ? undefined : { address: dir ? describeClientAddress(addresses.find((a) => a.id === dir)) : null };
      // Otro receptor: su CUIT, nombre y condición de IVA; el domicilio, el elegido, el de la escuela o el suyo
      const receptor = otro
        ? { clientId: otro.id, cuit: otro.cuit || null, dni: otro.dni || null, name: otro.name, ivaCondition: otro.ivaCondition || null,
            address: domicilio ? domicilio.address : [otro.address, otro.locality].filter(Boolean).join(', ') || null }
        : domicilio;
      const { data: d } = await api.post(`/fiscal/clients/${client.id}/monthly`, {
        saleIds: elegidas, ...(receptor ? { receptor } : {}),
        ...(ajuste ? { adjustment: ajuste } : {}), ...(otro ? { moveDebt: moverDeuda } : {}),
      });
      if (otro) { saveRecent(client.id, otro); setRecent(loadRecent(client.id)); }
      if (d.status === 'AUTHORIZED') toast.success('Factura del mes emitida');
      else if (d.status === 'REJECTED') toast.error(d.error || 'ARCA rechazó la factura');
      else toast('La factura quedó en cola: sale sola apenas ARCA responda', { icon: '⏳' });
      setDoc(d.id);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'No se pudo emitir la factura');
    } finally {
      setBusy(false);
    }
  };

  if (doc) return <FiscalDocModal docId={doc} onClose={onClose} />;

  return (
    <div className="fixed inset-0 z-[120] bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Factura del mes" className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 pt-5 pb-3 flex items-start gap-3 border-b border-slate-100">
          <div className="flex-1 min-w-0">
            <p className="text-[17px] font-bold text-slate-900">Factura del mes</p>
            <p className="text-[13px] text-slate-500 truncate">{client.name}{client.cuit ? ` · CUIT ${client.cuit}` : ''}</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer" aria-label="Cerrar"><X className="w-4 h-4 text-slate-500" /></button>
        </div>

        <div className="px-5 py-3 flex items-center gap-2 border-b border-slate-100">
          <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="w-9 h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer" aria-label="Mes anterior"><ChevronLeft className="w-5 h-5 text-slate-600" /></button>
          <p className="flex-1 text-center text-[14.5px] font-bold text-slate-800 capitalize">{MONTHS[month.getMonth()]} {month.getFullYear()}</p>
          <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} disabled={isCurrent} className="w-9 h-9 rounded-lg hover:bg-slate-100 disabled:opacity-30 flex items-center justify-center cursor-pointer" aria-label="Mes siguiente"><ChevronRight className="w-5 h-5 text-slate-600" /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-3">
          {data === null ? (
            <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 text-slate-400 animate-spin" /></div>
          ) : data === false ? (
            <p className="text-center text-[14px] text-slate-500 py-10">No se pudieron traer las ventas.</p>
          ) : (
            <>
              {!data.enabled && (
                <div className="flex gap-2 px-3.5 py-3 rounded-xl bg-amber-50 border border-amber-200 text-[13px] text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> La facturación electrónica no está activada. Activala en Facturación para emitir.
                </div>
              )}
              {data.sales.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[13px] font-bold text-slate-700">¿A nombre de quién sale la factura?</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[{ id: '', name: `${client.name} (el que compró)` } as Receptor, ...recent].map((r) => {
                      const on = r.id ? otro?.id === r.id : !otro;
                      return (
                        <button key={r.id || 'mismo'} onClick={() => setOtro(r.id ? r : null)}
                          className={`px-3 py-1.5 rounded-xl text-[12.5px] font-semibold border cursor-pointer ${on ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-rose-400'}`}>
                          {r.name}
                        </button>
                      );
                    })}
                    {otro && !recent.some((r) => r.id === otro.id) && (
                      <span className="px-3 py-1.5 rounded-xl text-[12.5px] font-semibold border bg-rose-600 border-rose-600 text-white">{otro.name}</span>
                    )}
                    <button onClick={() => setBuscando((b) => !b)} className="px-3 py-1.5 rounded-xl text-[12.5px] font-semibold border border-dashed border-slate-400 text-slate-600 hover:border-rose-400 cursor-pointer inline-flex items-center gap-1">
                      <Search className="w-3.5 h-3.5" /> Otro cliente
                    </button>
                  </div>
                  {buscando && (
                    <div className="rounded-xl border border-slate-200 p-2 space-y-1">
                      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar: Ministerio, cooperadora, CUIT…"
                        className="w-full h-9 px-3 rounded-lg border border-slate-300 text-[13px] outline-none focus:border-rose-500" />
                      {todos === null ? <p className="text-[12px] text-slate-400 px-1 py-1">Buscando…</p>
                        : encontrados.length === 0 ? <p className="text-[12px] text-slate-500 px-1 py-1">No hay clientes con CUIT con ese nombre. Cargalo en Clientes (con su CUIT) y volvé.</p>
                        : encontrados.map((c: any) => (
                          <button key={c.id} onClick={() => elegirOtro(c)} className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-50 flex items-center gap-2 cursor-pointer">
                            <UserRound className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="min-w-0 flex-1">
                              <span className="block text-[13px] font-semibold text-slate-800 truncate">{c.name}</span>
                              <span className="block text-[11.5px] text-slate-500">{c.cuit ? `CUIT ${c.cuit}` : `DNI ${c.dni}`}</span>
                            </span>
                          </button>
                        ))}
                    </div>
                  )}
                  {otro && (
                    <>
                      <p className="text-[12px] text-slate-500">La factura sale a nombre de <b>{otro.name}</b>{otro.cuit ? ` (CUIT ${otro.cuit})` : ''}. En el historial de {client.name} queda "Facturado a {otro.name}".</p>
                      <button onClick={() => setMoverDeuda((v) => !v)} aria-pressed={moverDeuda} className="w-full text-left flex items-start gap-2.5 px-3 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                        <span className={`w-5 h-5 mt-0.5 rounded-md border-2 flex items-center justify-center shrink-0 ${moverDeuda ? 'bg-rose-600 border-rose-600' : 'border-slate-300 bg-white'}`}>{moverDeuda && <Check className="w-3.5 h-3.5 text-white" />}</span>
                        <span className="text-[13px] text-slate-700"><b>Pasar la deuda a {otro.name}</b><span className="block text-[12px] text-slate-500">Se descuenta de la cuenta corriente de {client.name} y se suma a la de {otro.name}, así se lo cobrás a quien recibe la factura.</span></span>
                      </button>
                    </>
                  )}
                </div>
              )}
              {!otro && !data.client.cuit && !data.client.dni && (
                <div className="flex gap-2 px-3.5 py-3 rounded-xl bg-amber-50 border border-amber-200 text-[13px] text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> El cliente no tiene CUIT: la factura sale a consumidor final. Cargásela en el cliente si la necesita a su nombre.
                </div>
              )}
              {addresses.length > 0 && data.sales.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[13px] font-bold text-slate-700">¿De qué dirección?</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'ALL', label: 'Todas juntas' },
                      { id: '', label: 'La de la ficha' },
                      ...addresses.map((a: any) => ({ id: a.id, label: a.name || a.address })),
                    ].map((o) => {
                      const n = o.id === 'ALL' ? data.sales.length : data.sales.filter((s: any) => (s.addressId || '') === o.id).length;
                      if (o.id !== 'ALL' && !n) return null;
                      return (
                        <button key={o.id || 'ficha'} onClick={() => elegirDir(o.id)}
                          className={`px-3 py-1.5 rounded-xl text-[12.5px] font-semibold border cursor-pointer ${dir === o.id ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-rose-400'}`}>
                          {o.label} <span className="opacity-75">({n})</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[12px] text-slate-500">
                    {dir === 'ALL' ? 'Una sola factura con todas las direcciones. Elegí una para hacer la factura de esa escuela con su dirección.' : `La factura sale con la dirección: ${dir ? describeClientAddress(addresses.find((a: any) => a.id === dir)) : [data.client.address, data.client.locality].filter(Boolean).join(', ') || 'la de la ficha'}`}
                  </p>
                </div>
              )}
              {data.sales.length > 0 && (otro || dir !== 'ALL' || dirsReceptor.length > 0 || dirTexto !== null) && (
                <div className="space-y-1.5">
                  <p className="text-[13px] font-bold text-slate-700">Dirección en la factura</p>
                  {dirsReceptor.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {dirsReceptor.map((a: any) => {
                        const txt = describeClientAddress(a);
                        const on = (dirTexto ?? dirAuto) === txt;
                        return (
                          <button key={a.id} onClick={() => setDirTexto(txt)}
                            className={`px-3 py-1.5 rounded-xl text-[12.5px] font-semibold border cursor-pointer ${on ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-rose-400'}`}>
                            {a.name || a.address}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <input value={dirTexto ?? dirAuto} onChange={(e) => setDirTexto(e.target.value)} placeholder="Calle, número y localidad (sale impresa, no va a ARCA)"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-[13px] outline-none focus:border-rose-500" />
                </div>
              )}
              {sales.length === 0 ? (
                <p className="text-center text-[14px] text-slate-500 py-10">No hay ventas sin factura en {MONTHS[month.getMonth()]}.</p>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <p className="text-[13px] font-bold text-slate-700">Ventas sin factura ({sales.length})</p>
                    <button onClick={() => setPicked(elegidas.length === sales.length ? new Set() : new Set(sales.map((s: any) => s.id)))} className="text-[12.5px] font-semibold text-rose-700 cursor-pointer">
                      {elegidas.length === sales.length ? 'Sacar todas' : 'Elegir todas'}
                    </button>
                  </div>
                  <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                    {sales.map((s: any) => {
                      const on = picked.has(s.id);
                      return (
                        <button key={s.id} onClick={() => toggle(s.id)} aria-pressed={on} className="w-full text-left px-3.5 py-3 flex items-center gap-3 cursor-pointer hover:bg-slate-50">
                          <span className={`w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0 ${on ? 'bg-rose-600 border-rose-600' : 'border-slate-300 bg-white'}`}>{on && <Check className="w-4 h-4 text-white" />}</span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-[14px] font-semibold text-slate-900">{s.isReturn ? 'Devolución' : 'Venta'} N° {s.saleNumber} · {day(s.createdAt)}</span>
                            <span className="block text-[12px] text-slate-500 truncate">{s.summary}</span>
                            {dir === 'ALL' && s.addressLabel && <span className="block text-[11.5px] text-teal-700 truncate">{s.addressLabel}</span>}
                          </span>
                          <span className={`text-[14.5px] font-bold tabular-nums shrink-0 ${s.amount < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{money(s.amount)}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[12px] text-slate-500">El mismo producto va en un solo renglón y las devoluciones restan. Después ninguna de estas ventas se puede facturar por separado.</p>
                </>
              )}
            </>
          )}
        </div>

        <div className="px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+16px)] border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] text-slate-600">{elegidas.length} {elegidas.length === 1 ? 'venta' : 'ventas'} · {money(total)}</span>
            <label className="flex items-center gap-2">
              <span className="text-[12.5px] font-semibold text-slate-600">Total de la factura</span>
              <MoneyField value={totalManual === '' ? total : totalManual} onChange={(v) => setTotalManual(v === '' || Math.abs(Number(v) - total) < 0.005 ? '' : v)}
                aria-label="Total de la factura" wrapperClassName="w-36" className="text-[16px] font-black text-right tabular-nums" />
            </label>
          </div>
          {ajuste !== 0 && (
            <p className="text-[12px] text-slate-500 text-right">
              {ajuste > 0 ? 'Redondeo' : 'Bonificación por redondeo'} de {money(Math.abs(ajuste))}: va en un renglón de la factura y en la cuenta corriente de {otro && moverDeuda ? otro.name : client.name}.
              <button onClick={() => setTotalManual('')} className="ml-1.5 font-semibold text-rose-700 cursor-pointer">Sacar</button>
            </p>
          )}
          <button onClick={emit} disabled={busy || !elegidas.length || !data?.enabled || totalFactura <= 0} className="w-full h-12 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-[15px] font-bold cursor-pointer flex items-center justify-center gap-2">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />} Emitir una factura por {money(totalFactura)}
          </button>
        </div>
      </div>
    </div>
  );
}
