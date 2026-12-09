import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Languages, Search, Star } from 'lucide-react';
import api from '../../services/api';
import { usePOSStore } from '../../stores/posStore';
import { STORE_ID_KEY, loadStoreConfig, saveStoreConfig } from '../../services/onlineStore';
import { Button } from '../ui/Button';
import { Field, Input } from '../ui/Field';
import { Panel } from '../ui/Page';
import { errorText, type GastroConfig } from './gastroApi';
import { DIET } from './diet';
import { isSupply } from './names';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const NOT_MENU = ['VENTA_RAPIDA', 'SERVICIO', 'PAGO_CTA_CTE', 'VIRTUAL_LOAD_1', 'VIRTUAL_LOAD_2'];
const BATCH = 80;

/**
 * La carta: marcas por plato (sin TACC, vegano…), agotar solo cuando faltan ingredientes, la carta
 * del QR en inglés y portugués, y el link de reseñas de Google para los que puntúan bien.
 */
export default function MenuSettings({ d, setD }: { d: GastroConfig; setD: (d: GastroConfig) => void }) {
  const products = usePOSStore((s) => s.products);
  const categories = usePOSStore((s) => s.categories);
  const [q, setQ] = useState('');
  const [onlyTagged, setOnlyTagged] = useState(false);
  const menu = useMemo(() => {
    const cat = new Map(categories.map((c: any) => [c.id, c.name]));
    return products.filter((p: any) => p.isActive !== false && !NOT_MENU.includes(p.id) && !isSupply(cat.get(p.categoryId)));
  }, [products, categories]);
  const allergens = d.allergens || {};
  const term = norm(q.trim());
  const shown = menu.filter((p: any) => (!term || norm(p.name).includes(term)) && (!onlyTagged || allergens[p.id]?.length)).slice(0, 60);
  const flip = (pid: string, tag: string) => {
    const cur = allergens[pid] || [];
    const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
    const all = { ...allergens };
    if (next.length) all[pid] = next; else delete all[pid];
    setD({ ...d, allergens: all });
  };
  const tagged = Object.keys(allergens).length;

  return (
    <Panel title="Carta">
      <div className="space-y-5">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="size-5 mt-0.5 accent-rose-600" checked={!!d.autoSoldOut} onChange={(e) => setD({ ...d, autoSoldOut: e.target.checked })} />
          <span className="text-medio"><b>Agotar solo cuando no alcanzan los ingredientes</b><span className="block text-chico text-slate-500">Para los platos con receta: si según el stock falta un ingrediente, el plato se ve "Falta…" en la carta del mozo y te avisa qué reponer. Conviene si cargás las compras en Ventra.</span></span>
        </label>

        <div>
          <p className="text-medio font-bold text-slate-900 dark:text-white">Sin TACC, vegano, picante… <span className="font-normal text-slate-500">{tagged ? `(${tagged} platos marcados)` : ''}</span></p>
          <p className="text-chico text-slate-500 mb-2">Se ven en la carta de los mozos y en la del QR de la mesa.</p>
          <div className="flex gap-2 mb-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar plato" className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[15px] outline-none focus:border-rose-500" />
            </div>
            {tagged > 0 && <Button onClick={() => setOnlyTagged(!onlyTagged)} aria-pressed={onlyTagged}>{onlyTagged ? 'Ver todos' : 'Solo marcados'}</Button>}
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
            {shown.map((p: any) => (
              <li key={p.id} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center gap-1.5">
                <span className="flex-1 min-w-0 text-medio text-slate-900 dark:text-white truncate">{p.name}</span>
                <span className="flex flex-wrap gap-1">
                  {DIET.map((t) => {
                    const on = (allergens[p.id] || []).includes(t.id);
                    return <button key={t.id} type="button" aria-pressed={on} onClick={() => flip(p.id, t.id)} className={`h-8 px-2 rounded-lg text-[12px] font-semibold border ${on ? `${t.cls} border-transparent` : 'border-slate-200 dark:border-slate-700 text-slate-400'}`}>{t.short}</button>;
                  })}
                </span>
              </li>
            ))}
            {!shown.length && <li className="px-3 py-6 text-center text-medio text-slate-500">{term ? 'No hay platos con ese nombre.' : 'Todavía no cargaste platos.'}</li>}
          </ul>
        </div>

        <QrMenuOptions menu={menu} />
      </div>
    </Panel>
  );
}

/** Lo de la carta del QR que vive en la tienda online: idiomas y reseñas */
function QrMenuOptions({ menu }: { menu: any[] }) {
  const storeId = localStorage.getItem(STORE_ID_KEY);
  const [cfg, setCfg] = useState<{ menuI18n?: Record<string, Record<string, [string, string]>>; menuLangs?: boolean; reviewUrl?: string } | null>(null);
  const [review, setReview] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  useEffect(() => {
    if (!storeId) return;
    loadStoreConfig(storeId).then((c) => { setCfg(c); setReview(c.reviewUrl || ''); }).catch(() => setCfg({}));
  }, [storeId]);
  if (!storeId) return <p className="text-chico text-slate-500">La carta en otros idiomas y las reseñas se activan cuando publicás tu tienda online (es la carta del QR de la mesa).</p>;
  if (!cfg) return null;

  const online = menu.filter((p) => p.showOnline);
  const done = cfg.menuI18n?.en ? online.filter((p) => cfg.menuI18n!.en[p.id]).length : 0;
  const translate = async (all: boolean) => {
    const todo = online.filter((p) => all || !cfg.menuI18n?.en?.[p.id]);
    if (!todo.length) return toast.success('Ya está toda la carta traducida');
    setBusy('tr');
    const i18n = { en: { ...(cfg.menuI18n?.en || {}) }, pt: { ...(cfg.menuI18n?.pt || {}) } } as Record<string, Record<string, [string, string]>>;
    try {
      for (let n = 0; n < todo.length; n += BATCH) {
        setProgress(`Traduciendo ${Math.min(n + BATCH, todo.length)} de ${todo.length}…`);
        const { data } = await api.post('/gastro/translate', { ids: todo.slice(n, n + BATCH).map((p) => p.id) }, { timeout: 180_000 } as any);
        for (const t of data.items || []) {
          if (t.en) i18n.en[t.id] = [t.en.n, t.en.d || ''];
          if (t.pt) i18n.pt[t.id] = [t.pt.n, t.pt.d || ''];
        }
      }
      await saveStoreConfig(storeId, { menuI18n: i18n, menuLangs: true });
      setCfg({ ...cfg, menuI18n: i18n, menuLangs: true });
      toast.success('Carta traducida. Ya se ve en el QR de las mesas.');
    } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); setProgress(''); }
  };
  const setLangs = async (on: boolean) => {
    setBusy('langs');
    try { await saveStoreConfig(storeId, { menuLangs: on }); setCfg({ ...cfg, menuLangs: on }); } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); }
  };
  const saveReview = async () => {
    const url = review.trim();
    if (url && !/^https:\/\/(g\.page|maps\.app\.goo\.gl|(www\.)?google\.[a-z.]+|search\.google\.com|goo\.gl)\//i.test(url)) return toast.error('Pegá el link de reseñas de Google de tu local (empieza con https://g.page/ o https://maps.app.goo.gl/)');
    setBusy('review');
    try { await saveStoreConfig(storeId, { reviewUrl: url }); setCfg({ ...cfg, reviewUrl: url }); toast.success(url ? 'Listo: los que puntúan bien van a ver tu link' : 'Link quitado'); } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
        <p className="flex items-center gap-2 text-medio font-bold text-slate-900 dark:text-white"><Languages className="size-5 text-slate-500" /> Carta del QR en inglés y portugués</p>
        <p className="text-chico text-slate-500 mt-1 mb-3">La IA traduce el nombre y la descripción de cada plato publicado. El turista elige el idioma arriba de la carta. {online.length ? `${done} de ${online.length} platos traducidos.` : 'Primero publicá platos en la tienda.'}</p>
        <div className="flex flex-wrap gap-2 items-center">
          <Button variant="principal" icon={Languages} loading={busy === 'tr'} disabled={!online.length || !!busy} onClick={() => translate(false)}>{done ? 'Traducir los que faltan' : 'Traducir la carta'}</Button>
          {done > 0 && <Button disabled={!!busy} onClick={() => { if (window.confirm('¿Traducir de nuevo toda la carta? Usa tu cupo de IA.')) translate(true); }}>Traducir todo de nuevo</Button>}
          {done > 0 && (
            <label className="flex items-center gap-2 text-medio cursor-pointer ml-auto">
              <input type="checkbox" className="size-5 accent-rose-600" checked={cfg.menuLangs !== false} disabled={busy === 'langs'} onChange={(e) => setLangs(e.target.checked)} /> Mostrar el botón de idioma
            </label>
          )}
        </div>
        {progress && <p className="mt-2 text-chico text-slate-600">{progress}</p>}
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
        <p className="flex items-center gap-2 text-medio font-bold text-slate-900 dark:text-white"><Star className="size-5 text-amber-500" /> Opiniones de las mesas</p>
        <p className="text-chico text-slate-500 mt-1 mb-3">Cuando el cliente pide la cuenta desde el QR, le preguntamos qué tal estuvo (de 1 a 5). A los que ponen 4 o 5 les ofrecemos dejarte una reseña en Google; lo de 1 a 3 te llega solo a vos, en Salón → Informe.</p>
        <Field label="Link de reseñas de Google" optional help="En Google Maps, buscá tu local → Pedir opiniones → copiar el link.">
          <div className="flex gap-2">
            <Input value={review} onChange={(e) => setReview(e.target.value)} placeholder="https://g.page/r/…/review" />
            <Button loading={busy === 'review'} disabled={review.trim() === (cfg.reviewUrl || '')} onClick={saveReview}>Guardar</Button>
          </div>
        </Field>
      </div>
    </div>
  );
}
