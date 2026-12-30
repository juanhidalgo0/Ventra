import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Equal, Pencil, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import type { GroupStore } from '../layout/StoreSwitcher';
import { branchesApi, isActive, isPack, isUnlimited, type CatalogRow, type InStore } from '../../services/branches';
import { filterCatalog, matchPrices, priceDiffers, suggestMove, type BranchFilter } from '../../utils/branchCatalog';
import { useSmallScreen } from '../../utils/ownerMobile';
import { fieldClasses } from '../ui/Field';
import MoneyField from '../ui/MoneyField';
import { Money } from '../ui/Money';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { EmptyState } from '../ui/EmptyState';
import { SkeletonList } from '../ui/Skeleton';
import { tbl } from '../ui/Table';
import { qty } from '../mobile/ui';
import { BranchName, newDraft, type Catalog, type Draft } from './BranchesScreen';

const FILTERS: { id: BranchFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'price', label: 'Precio distinto' },
  { id: 'move', label: 'Conviene pasar' },
  { id: 'missing', label: 'Falta en alguna' },
];
const PAGE = 60;
const unitOf = (u: string) => (['KG', 'L', 'MT'].includes(u) ? ` ${u.toLowerCase()}` : '');

export default function BranchProducts({ stores, catalog, draft, setDraft, onGoTransfers }: {
  stores: GroupStore[]; catalog: Catalog; draft: Draft | null; setDraft: (d: Draft | null) => void; onGoTransfers: () => void;
}) {
  const small = useSmallScreen();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<BranchFilter>('all');
  const [shown, setShown] = useState(PAGE);
  const [edit, setEdit] = useState<CatalogRow | null>(null);
  const [matching, setMatching] = useState(false);
  const search = useDeferredValue(q);
  const uids = useMemo(() => stores.map((s) => s.uid), [stores]);
  const data = catalog.data;
  const noStock = data?.noStock || [];
  const rows = useMemo(() => (data ? filterCatalog(data.products, search, filter, uids, data.noStock) : []), [data, search, filter, uids]);
  const counts = useMemo(() => (data ? { price: filterCatalog(data.products, '', 'price', uids).length, move: filterCatalog(data.products, '', 'move', uids, data.noStock).length } : null), [data, uids]);
  useEffect(() => setShown(PAGE), [search, filter]);

  /** Los precios que se guardaron, sin volver a pedir todo */
  const applyPrices = (changed: { uid: string; id: string; price: number }[]) => {
    const m = new Map(changed.map((c) => [`${c.uid}|${c.id}`, c.price]));
    catalog.setData((d) => ({ ...d, products: d.products.map((r) => {
      if (!Object.entries(r.by).some(([u, p]) => m.has(`${u}|${p[0]}`))) return r;
      return { ...r, by: Object.fromEntries(Object.entries(r.by).map(([u, p]) => [u, m.has(`${u}|${p[0]}`) ? ([p[0], m.get(`${u}|${p[0]}`)!, ...p.slice(2)] as InStore) : p])) };
    }) }));
  };

  const addToTransfer = (r: CatalogRow, from: string, to: string, n: number) => {
    const base = draft && draft.items.length ? draft : { ...newDraft(from, to), note: draft?.note || '' };
    if (base.from !== from || base.to !== to) { toast.error('Tenés un pase a medio armar en la otra dirección. Terminalo o vacialo en Pases.'); return; }
    if (base.items.some((i) => i.row.by[from]?.[0] === r.by[from][0])) { toast('Ya está en el pase'); return; }
    setDraft({ ...base, items: [...base.items, { row: r, qty: String(n).replace('.', ',') }] });
    toast.success(`${r.n}: ${qty(n)} para pasar a ${stores.find((s) => s.uid === to)?.name}`);
  };

  const stockText = (uid: string, p: InStore, unit: string) => noStock.includes(uid) ? '—' : isPack(p) ? 'Pack' : isUnlimited(p) ? 'Sin límite' : `${qty(p[3])}${unitOf(unit)}`;
  const Cell = ({ r, s }: { r: CatalogRow; s: GroupStore }) => {
    const p = r.by[s.uid];
    if (!isActive(p)) return <span className="text-[13px] text-slate-400">{p ? 'Dado de baja' : 'No lo tiene'}</span>;
    const low = !noStock.includes(s.uid) && !isPack(p) && !isUnlimited(p) && p![3] <= p![4];
    return (
      <span className="inline-flex flex-col items-end">
        <span className="font-semibold text-slate-900 dark:text-white"><Money value={p![1]} /></span>
        <span className={`text-[12px] tabular-nums ${low ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>{stockText(s.uid, p!, r.u)}{!noStock.includes(s.uid) && !isPack(p) && !isUnlimited(p) ? ' en stock' : ''}</span>
      </span>
    );
  };
  const Move = ({ r }: { r: CatalogRow }) => {
    const m = suggestMove(r, uids, noStock);
    if (!m) return null;
    return <Button icon={ArrowLeftRight} onClick={(e) => { e.stopPropagation(); addToTransfer(r, m.from, m.to, m.qty); }}>Pasar {qty(m.qty)} a {stores.find((s) => s.uid === m.to)?.name}</Button>;
  };

  if (!data) {
    return catalog.error
      ? <EmptyState dibujo="productos" title="No se pudieron cargar los productos" description={catalog.error} actionLabel="Reintentar" onAction={catalog.reload} />
      : <SkeletonList rows={8} foto={false} />;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o código" aria-label="Buscar producto" className={fieldClasses(false, 'pl-10 pr-3')} />
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide" role="group" aria-label="Filtro">
          {FILTERS.map((f) => {
            const c = counts && (f.id === 'price' ? counts.price : f.id === 'move' ? counts.move : 0);
            return (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
                className={`h-9 px-3.5 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 ${filter === f.id ? 'bg-rose-600 text-white' : 'bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'}`}>
                {f.label}{c ? ` (${c.toLocaleString('es-AR')})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 min-h-9">
        <p className="text-[13px] text-slate-500 dark:text-slate-400">{rows.length.toLocaleString('es-AR')} {rows.length === 1 ? 'producto' : 'productos'}</p>
        <div className="flex flex-wrap gap-2">
          {filter === 'price' && rows.length > 0 && <Button icon={Equal} onClick={() => setMatching(true)}>Igualar estos precios</Button>}
          {!!draft?.items.length && <Button variant="principal" icon={ArrowLeftRight} onClick={onGoTransfers}>Ver el pase ({draft.items.length})</Button>}
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState dibujo="busqueda" title={search ? `Nada con "${search}"` : filter === 'price' ? 'Todo está al mismo precio' : filter === 'move' ? 'No hace falta pasar nada' : filter === 'missing' ? 'Todas tienen los mismos productos' : 'Todavía no hay productos'}
          description={search ? 'Probá con otra palabra o con el código de barras.' : filter === 'move' ? 'Aparecen acá cuando en una falta y a la otra le sobra.' : undefined} />
      ) : small ? (
        <ul className="space-y-2.5">
          {rows.slice(0, shown).map((r) => (
            <li key={Object.values(r.by)[0][0]} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <button type="button" onClick={() => setEdit(r)} className="w-full flex items-start justify-between gap-3 text-left">
                <span className="min-w-0"><span className="block text-[14.5px] font-semibold text-slate-900 dark:text-white">{r.n}</span>{r.c && <span className="block text-[12px] text-slate-500 tabular-nums">{r.c}</span>}</span>
                <Pencil className="w-4 h-4 text-slate-400 shrink-0 mt-1" aria-label="Cambiar precios" />
              </button>
              <div className="mt-3 space-y-2">
                {stores.map((s) => <div key={s.uid} className="flex items-center justify-between gap-3 text-[13px] text-slate-600 dark:text-slate-300"><BranchName store={s} /><Cell r={r} s={s} /></div>)}
              </div>
              {filter === 'move' && <div className="mt-3"><Move r={r} /></div>}
            </li>
          ))}
        </ul>
      ) : (
        <div className={`${tbl.wrap} !overflow-x-auto`}>
          <table className="w-full">
            <thead className={tbl.thead}>
              <tr>
                <th className={`${tbl.th} text-left`}>Producto</th>
                {stores.map((s) => <th key={s.uid} className={`${tbl.th} text-right`}><BranchName store={s} className="max-w-[180px]" /></th>)}
                <th className={tbl.th}><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((r) => (
                <tr key={Object.values(r.by)[0][0]} className={`${tbl.tr} cursor-pointer`} onClick={() => setEdit(r)}>
                  <td className={tbl.td}>
                    <span className="block font-medium text-slate-900 dark:text-white">{r.n}{priceDiffers(r, uids) && filter !== 'price' && <span className="ml-2 text-[12px] font-semibold text-amber-700 dark:text-amber-400">Precio distinto</span>}</span>
                    {r.c && <span className="block text-[12px] text-slate-500 tabular-nums">{r.c}</span>}
                  </td>
                  {stores.map((s) => <td key={s.uid} className={`${tbl.td} text-right`}><Cell r={r} s={s} /></td>)}
                  <td className={`${tbl.td} text-right whitespace-nowrap`}>{filter === 'move' ? <Move r={r} /> : <Button variant="discreto" icon={Pencil} onClick={(e) => { e.stopPropagation(); setEdit(r); }}>Precios</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > shown && <div className="flex justify-center"><Button onClick={() => setShown((n) => n + PAGE)}>Mostrar más</Button></div>}

      {edit && <PricesModal row={edit} stores={stores} onClose={() => setEdit(null)} onSaved={applyPrices} onStale={catalog.reload} />}
      {matching && <MatchModal rows={rows} stores={stores} onClose={() => setMatching(false)} onSaved={applyPrices} onStale={catalog.reload} />}
    </div>
  );
}

type Saved = { onSaved: (c: { uid: string; id: string; price: number }[]) => void; onStale: () => void; onClose: () => void };

/** El precio de un producto en cada sucursal. */
function PricesModal({ row, stores, onClose, onSaved, onStale }: { row: CatalogRow; stores: GroupStore[] } & Saved) {
  const list = stores.filter((s) => isActive(row.by[s.uid]));
  const [prices, setPrices] = useState<Record<string, number | ''>>(() => Object.fromEntries(list.map((s) => [s.uid, row.by[s.uid][1]])));
  const [busy, setBusy] = useState(false);
  const changes = list.filter((s) => prices[s.uid] !== '' && Math.abs(Number(prices[s.uid]) - row.by[s.uid][1]) >= 0.01).map((s) => ({ uid: s.uid, id: row.by[s.uid][0], from: row.by[s.uid][1], to: Number(prices[s.uid]) }));
  const invalid = list.some((s) => prices[s.uid] === '' || !(Number(prices[s.uid]) > 0)) && changes.some((c) => !(c.to > 0));
  const save = async () => {
    setBusy(true);
    try {
      const r = await branchesApi.setPrices(changes);
      onSaved(r.changed);
      if (r.skipped.length) { toast.error('Ese precio cambió mientras lo editabas. Lo actualizo para que lo revises.'); onStale(); }
      else toast.success('Listo. Las cajas lo toman en unos segundos.');
      onClose();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="chico" title={row.n} description="Precio de venta en cada sucursal" confirmLabel="Guardar" onConfirm={save} confirmLoading={busy} confirmDisabled={!changes.length || invalid}>
      <div className="space-y-4">
        {list.map((s) => {
          const p = row.by[s.uid], v = Number(prices[s.uid]) || 0;
          return (
            <div key={s.uid}>
              <label htmlFor={`precio-${s.uid}`} className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{s.name}</label>
              <MoneyField id={`precio-${s.uid}`} value={prices[s.uid]} onChange={(n) => setPrices((x) => ({ ...x, [s.uid]: n }))} />
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-500 dark:text-slate-400">
                <span>Costo <Money value={p[2]} />{p[2] > 0 && v > 0 && v < p[2] ? <b className="ml-1.5 text-red-600 dark:text-red-400">Queda por debajo del costo</b> : null}</span>
                {list.length > 1 && v > 0 && list.some((o) => o.uid !== s.uid && Number(prices[o.uid]) !== v) && (
                  <button type="button" className="font-semibold text-rose-700 dark:text-rose-400 hover:underline" onClick={() => setPrices(Object.fromEntries(list.map((o) => [o.uid, v])))}>Usar este en todas</button>
                )}
              </div>
            </div>
          );
        })}
        {list.length < stores.length && <p className="text-[12.5px] text-slate-500 dark:text-slate-400">{stores.filter((s) => !list.includes(s)).map((s) => s.name).join(' y ')} no lo vende. Si le pasás mercadería desde Pases, se crea solo.</p>}
      </div>
    </Modal>
  );
}

/** Copiar los precios de una sucursal a las demás, para los productos que se están viendo. */
function MatchModal({ rows, stores, onClose, onSaved, onStale }: { rows: CatalogRow[]; stores: GroupStore[] } & Saved) {
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const uids = stores.map((s) => s.uid);
  const changes = source ? matchPrices(rows, source, uids) : [];
  const up = changes.filter((c) => c.to > c.from).length;
  const save = async () => {
    setBusy(true);
    try {
      const r = await branchesApi.setPrices(changes);
      onSaved(r.changed);
      if (r.error) toast.error(`Cambié ${r.changed.length} precios y se cortó: ${r.error}`);
      else toast.success(`Listo, cambié ${r.changed.length} ${r.changed.length === 1 ? 'precio' : 'precios'}.${r.skipped.length ? ` ${r.skipped.length} no: los cambiaron mientras tanto.` : ''}`);
      if (r.skipped.length || r.error) onStale();
      onClose();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Igualar precios" description={`Los ${rows.length} productos que estás viendo`} confirmLabel={changes.length ? `Cambiar ${changes.length} ${changes.length === 1 ? 'precio' : 'precios'}` : 'Cambiar precios'} onConfirm={save} confirmLoading={busy} confirmDisabled={!changes.length}>
      <p className="text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-2">¿Qué precios quedan?</p>
      <div className="space-y-2" role="radiogroup">
        {stores.map((s) => (
          <button key={s.uid} type="button" role="radio" aria-checked={source === s.uid} onClick={() => setSource(s.uid)}
            className={`w-full flex items-center px-4 h-12 rounded-xl border text-[14px] font-semibold text-left text-slate-900 dark:text-white ${source === s.uid ? 'border-rose-600 bg-rose-50 dark:bg-rose-500/10' : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'}`}>
            <BranchName store={{ ...s, name: `Los de ${s.name}` }} />
          </button>
        ))}
      </div>
      {source && (changes.length
        ? <p className="mt-4 text-[13px] text-slate-600 dark:text-slate-300">{up} {up === 1 ? 'sube' : 'suben'} y {changes.length - up} {changes.length - up === 1 ? 'baja' : 'bajan'} en {stores.filter((s) => s.uid !== source).map((s) => s.name).join(' y ')}. Queda en el historial de precios de cada producto.</p>
        : <p className="mt-4 text-[13px] text-slate-500">No hay nada para cambiar con esos precios.</p>)}
    </Modal>
  );
}
