import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ArrowRight, Search, Trash2, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import type { GroupStore } from '../layout/StoreSwitcher';
import { branchesApi, isActive, isPack, isUnlimited, type CatalogRow, type Transfer } from '../../services/branches';
import { filterCatalog } from '../../utils/branchCatalog';
import { fieldClasses } from '../ui/Field';
import { Panel } from '../ui/Page';
import { Money } from '../ui/Money';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { EmptyState } from '../ui/EmptyState';
import { StatusChip } from '../ui/StatusChip';
import { SkeletonList } from '../ui/Skeleton';
import { qty, parseAmount } from '../mobile/ui';
import { newDraft, type Catalog, type Draft } from './BranchesScreen';

const when = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const unitOf = (u: string) => (['KG', 'L', 'MT'].includes(u) ? ` ${u.toLowerCase()}` : '');

/** Pasar mercadería de una sucursal a otra, y lo que ya se pasó. */
export default function BranchTransfers({ stores, catalog, draft, setDraft }: { stores: GroupStore[]; catalog: Catalog; draft: Draft | null; setDraft: (d: Draft | null) => void }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<Transfer[] | null>(null);
  const [listError, setListError] = useState('');
  const [toVoid, setToVoid] = useState<Transfer | null>(null);
  const [voiding, setVoiding] = useState(false);
  const data = catalog.data;
  const nameOf = (uid: string) => stores.find((s) => s.uid === uid)?.name || 'Comercio';

  const loadList = useCallback(() => {
    setListError('');
    branchesApi.transfers().then(setList, (e) => setListError(e.message));
  }, []);
  useEffect(loadList, [loadList]);

  const here = stores.find((s) => s.current) || stores[0];
  const d = draft || (stores.length > 1 ? { ...newDraft(here.uid, stores.find((s) => s.uid !== here.uid)!.uid) } : null);
  const found = useMemo(() => {
    if (!data || !d || !q.trim()) return [];
    return filterCatalog(data.products, q, 'all', []).filter((r) => isActive(r.by[d.from])).slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, q, d?.from]);

  if (!d) return <EmptyState dibujo="lista" title="Hacen falta dos sucursales" description="Poné el PIN de la otra para poder pasarle mercadería." />;

  const patch = (x: Partial<Draft>) => setDraft({ ...d, ...x });
  const setSide = (side: 'from' | 'to', uid: string) => {
    const other = side === 'from' ? 'to' : 'from';
    const next = { ...d, [side]: uid, ...(d[other] === uid ? { [other]: d[side] } : {}) };
    // Los productos son los de la sucursal que manda: si cambia, se arma de nuevo
    setDraft(next.from !== d.from ? { ...next, items: [] } : next);
  };
  const add = (r: CatalogRow) => {
    setQ('');
    if (isPack(r.by[d.from])) { toast.error('Es un pack: pasá el producto suelto, que es el que tiene stock.'); return; }
    if (d.items.some((i) => i.row.by[d.from]?.[0] === r.by[d.from][0])) { toast('Ya está en la lista'); return; }
    patch({ items: [...d.items, { row: r, qty: '1' }] });
  };
  const amounts = d.items.map((i) => parseAmount(i.qty));
  const bad = amounts.some((a) => !(a > 0));
  const value = d.items.reduce((t, i, k) => t + amounts[k] * (i.row.by[d.from]?.[2] || 0), 0);
  const noStock = data?.noStock || [];
  const short = (i: Draft['items'][number], a: number) => { const p = i.row.by[d.from]; return !!p && !isUnlimited(p) && !noStock.includes(d.from) && a > p[3]; };

  const send = async () => {
    setBusy(true);
    try {
      // El mismo id si se reintenta: el pase no se hace dos veces
      const t = await branchesApi.transfer({ id: d.id, from: d.from, to: d.to, note: d.note, items: d.items.map((i, k) => ({ id: i.row.by[d.from][0], qty: amounts[k] })) });
      toast.success(`Listo: ${t.items.length} ${t.items.length === 1 ? 'producto pasó' : 'productos pasaron'} a ${t.toName}`);
      setDraft(newDraft(d.from, d.to));
      setList((l) => [t, ...(l || []).filter((x) => x.id !== t.id)]);
      catalog.reload();
    } catch (e: any) {
      if (!draft) setDraft(d);
      toast.error(e.message, { duration: 7000 });
    } finally { setBusy(false); }
  };
  const doVoid = async () => {
    if (!toVoid) return;
    setVoiding(true);
    try {
      const t = await branchesApi.voidTransfer(toVoid.id);
      setList((l) => (l || []).map((x) => (x.id === t.id ? t : x)));
      toast.success('Pase anulado: la mercadería volvió');
      setToVoid(null);
      catalog.reload();
    } catch (e: any) { toast.error(e.message, { duration: 7000 }); } finally { setVoiding(false); }
  };

  return (
    <div className="space-y-4">
      <Panel title="Pasar mercadería">
        <div className="flex items-end gap-2 sm:gap-3">
          {(['from', 'to'] as const).map((side, i) => (
            <div key={side} className="contents">
              {i === 1 && <ArrowRight className="w-5 h-5 text-slate-400 shrink-0 mb-3" aria-hidden="true" />}
              <label className="flex-1 min-w-0">
                <span className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{side === 'from' ? 'Sale de' : 'Llega a'}</span>
                <select value={d[side]} onChange={(e) => setSide(side, e.target.value)} className={fieldClasses(false, 'px-3')}>
                  {stores.map((s) => <option key={s.uid} value={s.uid}>{s.name}</option>)}
                </select>
              </label>
            </div>
          ))}
        </div>

        <div className="relative mt-4">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); add(found[0]); } }}
            disabled={!data} placeholder={data ? `Buscar o escanear un producto de ${nameOf(d.from)}` : catalog.error || 'Cargando productos…'} aria-label="Agregar producto" className={fieldClasses(false, 'pl-10 pr-3')} />
        </div>
        {catalog.error && !data && <Button className="mt-2" onClick={catalog.reload}>Reintentar</Button>}
        {q.trim() && data && (
          <ul className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {found.length === 0 && <li className="px-4 py-3 text-[13px] text-slate-500">{nameOf(d.from)} no tiene nada con ese nombre o código.</li>}
            {found.map((r) => (
              <li key={r.by[d.from][0]}>
                <button type="button" onClick={() => add(r)} className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
                  <span className="min-w-0 text-[13.5px] font-medium text-slate-900 dark:text-white truncate">{r.n}</span>
                  <span className="text-[12.5px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">{isPack(r.by[d.from]) ? 'Pack' : isUnlimited(r.by[d.from]) ? 'Sin límite' : `Hay ${qty(r.by[d.from][3])}${unitOf(r.u)}`}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {d.items.length > 0 && (
          <>
            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800">
              {d.items.map((i, k) => {
                const p = i.row.by[d.from], o = i.row.by[d.to];
                return (
                  <li key={p[0]} className="py-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-[13.5px] font-medium text-slate-900 dark:text-white">{i.row.n}</p>
                      <p className="text-[12px] text-slate-500 dark:text-slate-400">
                        {isUnlimited(p) ? 'Sin límite de stock' : `Quedan ${qty(Math.round((p[3] - amounts[k]) * 1000) / 1000)}${unitOf(i.row.u)} en ${nameOf(d.from)}`}
                        {!o && ` · ${nameOf(d.to)} no lo tiene: se crea con el mismo precio`}
                        {o && !isActive(o) && ` · En ${nameOf(d.to)} está dado de baja: se vuelve a activar`}
                      </p>
                      {short(i, amounts[k]) && <p className="text-[12px] font-semibold text-amber-700 dark:text-amber-400">Es más de lo que figura en stock ({qty(p[3])})</p>}
                    </div>
                    <input value={i.qty} inputMode="decimal" aria-label={`Cantidad de ${i.row.n}`} onFocus={(e) => e.target.select()}
                      onChange={(e) => patch({ items: d.items.map((x, n) => (n === k ? { ...x, qty: e.target.value.replace(/[^\d.,]/g, '') } : x)) })}
                      className={fieldClasses(!(amounts[k] > 0), '!w-20 px-2 text-center font-semibold tabular-nums shrink-0')} />
                    <button type="button" onClick={() => patch({ items: d.items.filter((_, n) => n !== k) })} aria-label={`Sacar ${i.row.n}`} className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"><Trash2 className="w-4 h-4" /></button>
                  </li>
                );
              })}
            </ul>
            <input value={d.note} maxLength={140} onChange={(e) => patch({ note: e.target.value })} placeholder="Nota (opcional): quién lo lleva, para qué…" aria-label="Nota" className={fieldClasses(false, 'mt-3 px-3.5')} />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[13px] text-slate-500 dark:text-slate-400">{d.items.length} {d.items.length === 1 ? 'producto' : 'productos'} · <Money value={value} /> al costo</p>
              <div className="flex gap-2">
                <Button variant="discreto" onClick={() => setDraft(newDraft(d.from, d.to))} disabled={busy}>Vaciar</Button>
                <Button variant="principal" icon={ArrowLeftRight} onClick={send} loading={busy} disabled={bad}>Pasar a {nameOf(d.to)}</Button>
              </div>
            </div>
          </>
        )}
        {d.items.length === 0 && !q.trim() && <p className="mt-3 text-[13px] text-slate-500 dark:text-slate-400">Baja el stock de una y sube el de la otra en el momento. Queda anotado en los movimientos de cada producto.</p>}
      </Panel>

      <Panel title="Últimos pases">
        {listError ? <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-red-600"><span>{listError}</span><Button onClick={loadList}>Reintentar</Button></div>
          : !list ? <SkeletonList rows={3} foto={false} />
          : list.length === 0 ? <p className="text-[13px] text-slate-500 dark:text-slate-400">Todavía no pasaste mercadería.</p> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((t) => (
                <li key={t.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-2 gap-y-1">{t.fromName} <ArrowRight className="w-3.5 h-3.5 text-slate-400" aria-label="a" /> {t.toName} {t.status === 'voided' && <StatusChip estado="anulado" />}</p>
                    <p className="text-[12.5px] text-slate-600 dark:text-slate-300">{t.items.slice(0, 4).map((i) => `${qty(i.qty)}${unitOf(i.unit)} ${i.name}`).join(', ')}{t.items.length > 4 ? ` y ${t.items.length - 4} más` : ''}</p>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400">{when(t.at)}{t.by ? ` · ${t.by}` : ''}{t.note ? ` · ${t.note}` : ''}{t.status === 'voided' && t.voidedAt ? ` · Anulado ${when(t.voidedAt)}${t.voidedBy ? ` por ${t.voidedBy}` : ''}` : ''}</p>
                  </div>
                  {t.status === 'done' && <Button variant="discreto" icon={Undo2} onClick={() => setToVoid(t)}>Anular</Button>}
                </li>
              ))}
            </ul>
          )}
      </Panel>

      <Modal open={!!toVoid} onClose={() => !voiding && setToVoid(null)} size="chico" title="¿Anular este pase?" confirmLabel="Anular pase" confirmVariant="peligro" onConfirm={doVoid} confirmLoading={voiding}>
        {toVoid && <p className="text-[13.5px] text-slate-600 dark:text-slate-300">{toVoid.items.length === 1 ? 'El producto vuelve' : `Los ${toVoid.items.length} productos vuelven`} de {toVoid.toName} a {toVoid.fromName}.{toVoid.items.some((i) => i.created) ? ` Lo que se creó en ${toVoid.toName} queda cargado, sin stock.` : ''}</p>}
      </Modal>
    </div>
  );
}
