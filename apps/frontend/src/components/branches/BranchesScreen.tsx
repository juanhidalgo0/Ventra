import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { useStoreGroupState, StoreBadge, StorePicker, type GroupStore } from '../layout/StoreSwitcher';
import { useOwnerMobile } from '../../utils/ownerMobile';
import { branchesApi, type CatalogData, type CatalogRow } from '../../services/branches';
import { PageHeader, Segmented } from '../ui/Page';
import { ScreenHeader } from '../mobile/ui';
import { EmptyState } from '../ui/EmptyState';
import { SkeletonList } from '../ui/Skeleton';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import toast from 'react-hot-toast';
import BranchSummary from './BranchSummary';
import BranchProducts from './BranchProducts';
import BranchTransfers from './BranchTransfers';

/**
 * Sucursales: el dueño maneja todos los comercios de su grupo desde una pantalla, en la PC y en el celular.
 * Resumen (cómo viene cada una), Productos y precios (comparar e igualar) y Pases (mercadería de una a otra).
 * Lo demás de cada comercio (cerrar caja, empleados, compras) se hace entrando a ese comercio.
 */
type Tab = 'summary' | 'products' | 'transfers';
const TABS: { id: Tab; label: string }[] = [
  { id: 'summary', label: 'Resumen' },
  { id: 'products', label: 'Precios y stock' },
  { id: 'transfers', label: 'Pases' },
];

/** El pase que se está armando. Vive acá para poder ir sumando productos desde la otra pestaña. */
export interface Draft { id: string; from: string; to: string; note: string; items: { row: CatalogRow; qty: string }[] }
export const newDraft = (from: string, to: string): Draft => ({ id: crypto.randomUUID(), from, to, note: '', items: [] });

export interface Catalog { data: CatalogData | null; error: string; loading: boolean; reload: () => void; setData: (f: (d: CatalogData) => CatalogData) => void }

export default function BranchesScreen() {
  const { group, loaded } = useStoreGroupState();
  const mobile = useOwnerMobile().active;
  const [tab, setTab] = useState<Tab>('summary');
  const [enter, setEnter] = useState<GroupStore | null>(null);
  const [pinFor, setPinFor] = useState<GroupStore | null>(null);
  const [epoch, setEpoch] = useState(0); // al poner un PIN se vuelve a cargar todo

  const stores = useMemo(() => group?.stores || [], [group]);
  const [draft, setDraft] = useState<Draft | null>(null);

  const [data, setData] = useState<CatalogData | null>(null);
  const [catError, setCatError] = useState('');
  const [catLoading, setCatLoading] = useState(false);
  const run = useRef(0);
  const reload = useCallback(() => {
    const mine = ++run.current;
    setCatLoading(true); setCatError('');
    branchesApi.catalog()
      .then((d) => { if (mine === run.current) setData(d); }, (e) => { if (mine === run.current) setCatError(e.message); })
      .finally(() => { if (mine === run.current) setCatLoading(false); });
  }, []);
  // Los productos se piden recién al entrar a esas pestañas
  const needsCatalog = tab !== 'summary' && !!group;
  useEffect(() => { if (needsCatalog) reload(); }, [needsCatalog, epoch, reload]);
  const catalog: Catalog = { data, error: catError, loading: catLoading, reload, setData: (f) => setData((d) => (d ? f(d) : d)) };

  // Las que se ven en precios y pases: sin las que todavía piden PIN
  const locked = data?.locked || [];
  const open = stores.filter((s) => !locked.includes(s.uid));

  if (!loaded || !group) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        {!loaded ? <SkeletonList rows={6} /> : (
          <EmptyState dibujo="lista" title="Acá ves todas tus sucursales juntas"
            description="Aparecen cuando tus comercios están en un mismo grupo. Si tenés más de uno, escribinos y los juntamos. Si ya los tenés juntos, revisá que haya internet." />
        )}
      </div>
    );
  }

  const tabs = mobile
    ? (
      <div className="flex gap-1.5" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`flex-auto h-9 px-2 rounded-full text-[13px] font-semibold ${tab === t.id ? 'bg-white text-rose-700' : 'bg-white/10 text-white ring-1 ring-inset ring-white/20'}`}>
            {t.label}{t.id === 'transfers' && draft?.items.length ? ` (${draft.items.length})` : ''}
          </button>
        ))}
      </div>
    )
    : <Segmented<Tab> options={TABS.map((t) => (t.id === 'transfers' && draft?.items.length ? { ...t, label: `Pases (${draft.items.length})` } : t))} value={tab} onChange={(t: Tab) => setTab(t)} />;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {mobile && <ScreenHeader title="Sucursales" subtitle={group.group?.name} back>{tabs}</ScreenHeader>}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="p-4 sm:p-6 ancho-pagina w-full mx-auto space-y-4 pb-24">
          {!mobile && <PageHeader title="Sucursales" description={`${group.group?.name || 'Mis comercios'} · ${stores.length} comercios`} actions={tabs} />}
          {tab === 'summary' && <BranchSummary key={epoch} stores={stores} onEnter={setEnter} onPin={setPinFor} />}
          {tab !== 'summary' && locked.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {stores.filter((s) => locked.includes(s.uid)).map((s) => <Button key={s.uid} icon={Lock} onClick={() => setPinFor(s)}>Poner el PIN de {s.name}</Button>)}
            </div>
          )}
          {tab === 'products' && <BranchProducts stores={open} catalog={catalog} draft={draft} setDraft={setDraft} onGoTransfers={() => setTab('transfers')} />}
          {tab === 'transfers' && <BranchTransfers stores={open} catalog={catalog} draft={draft} setDraft={setDraft} />}
        </div>
      </div>
      {enter && <StorePicker data={group} start={enter} onClose={() => setEnter(null)} />}
      {pinFor && <PinModal store={pinFor} onClose={() => setPinFor(null)} onDone={() => { setPinFor(null); setEpoch((e) => e + 1); }} />}
    </div>
  );
}

function PinModal({ store, onClose, onDone }: { store: GroupStore; onClose: () => void; onDone: () => void }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true); setError('');
    try { await branchesApi.unlock(store.uid, pin); toast.success(`Ya ves ${store.name}`); onDone(); } catch (e: any) { setError(e.message); setPin(''); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="chico" icon={Lock} title={`PIN de ${store.name}`} description="Ese comercio pide PIN para verlo desde acá." confirmLabel="Entrar" onConfirm={go} confirmLoading={busy} confirmDisabled={pin.length < 4}>
      <input type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} aria-label="PIN" placeholder="••••"
        className="w-full h-12 text-center tracking-[0.4em] text-lg font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-white focus:border-rose-500 outline-none" />
      {error && <p className="mt-2 text-[13px] text-red-600">{error}</p>}
    </Modal>
  );
}

/** Nombre de una sucursal con su logo o inicial. */
export function BranchName({ store, className = '' }: { store?: Pick<GroupStore, 'name' | 'logo'>; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 min-w-0 ${className}`}>
      <StoreBadge store={store || { name: '?' }} size={22} />
      <span className="truncate">{store?.name || 'Comercio'}</span>
    </span>
  );
}
