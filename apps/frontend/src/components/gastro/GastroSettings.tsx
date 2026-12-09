import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ArrowLeft, Plus, Printer, QrCode, Trash2, X } from 'lucide-react';
import { TableQrSheet } from './qrOrders';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { usePOSStore } from '../../stores/posStore';
import { canPrintSilently, getTicketPrinter, listPrinters, printDrawing } from '../../utils/ticketPrinter';
import { Button, IconButton } from '../ui/Button';
import { Field, Input, Select } from '../ui/Field';
import { Panel } from '../ui/Page';
import { money, qty } from '../mobile/ui';
import ExtrasEditor from '../store/ExtrasEditor';
import { resolveStoreId, loadStoreConfig } from '../../services/onlineStore';
import { drawComanda } from './prints';
import { BILL_STATION, getKitchenPrinters, setKitchenPrinter } from './PrintAgent';
import { errorText, newId, useGastroConfig, type GastroConfig, type KitchenTicket } from './gastroApi';
import { isSupply } from './names';
import MenuSettings from './MenuSettings';
import { STORE_ID_KEY, saveStoreConfig } from '../../services/onlineStore';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** Todo lo del salón en un lugar: mesas, impresoras de cocina, sectores, cubierto y extras */
const QR_AUTO_HELP: Record<string, string> = {
  manual: 'Suena un aviso en el Salón y lo pasás a la mesa con un toque. Lo más seguro.',
  open: 'Recomendado: si un mozo ya sentó a la mesa, el pedido va solo a la cuenta y a la cocina. Si la mesa está libre, lo aceptás a mano.',
  always: 'Va solo a la mesa y a la cocina aunque esté libre. Cualquiera con el QR puede mandar un pedido.',
};
const QR_NOTE = 'Hace falta una caja o un celular del local con Ventra abierto. Los pedidos de más de 20 cosas siempre se aceptan a mano.';

export default function GastroSettings() {
  const navigate = useNavigate();
  const { config, loaded, load, save } = useGastroConfig();
  const [d, setD] = useState<GastroConfig>(() => clone(config));
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => { load().catch((e) => toast.error(errorText(e))); }, [load]);
  useEffect(() => { if (loaded) setD(clone(config)); }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const { extraGroups: _a, ...mine } = d;
  const { extraGroups: _b, ...saved } = config;
  const dirty = loaded && JSON.stringify(mine) !== JSON.stringify(saved);
  const store = async () => {
    setBusy(true);
    try {
      const clean = { ...mine, areas: mine.areas.map((a) => ({ ...a, name: a.name.trim() || 'Salón', tables: a.tables.map((t) => ({ ...t, name: t.name.trim() })).filter((t) => t.name) })), stations: mine.stations.map((s) => ({ ...s, name: s.name.trim() || 'Cocina' })) };
      const tagsChanged = JSON.stringify(clean.allergens || {}) !== JSON.stringify(config.allergens || {});
      await save(clean);
      // Las marcas de la carta también se ven en la carta del QR (tienda online)
      const sid = localStorage.getItem(STORE_ID_KEY);
      if (tagsChanged && sid) saveStoreConfig(sid, { dietTags: useGastroConfig.getState().config.allergens }).catch(() => toast.error('Se guardó, pero no se pudo actualizar la carta del QR. Probá de nuevo.'));
      setD(clone(useGastroConfig.getState().config));
      toast.success('Guardado');
    } catch (err) { toast.error(errorText(err)); } finally { setBusy(false); }
  };

  if (!loaded) return <div className="h-full flex items-center justify-center text-medio text-slate-500">Cargando…</div>;
  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-[860px] mx-auto p-4 md:p-6 pb-28 space-y-5 pt-[calc(env(safe-area-inset-top)+1rem)]">
        <div className="flex items-center gap-2">
          <IconButton icon={ArrowLeft} label="Volver al salón" size="grande" onClick={() => navigate('/salon')} />
          <h1 className="text-[22px] font-bold tracking-tight text-slate-900 dark:text-white">Configurar el salón</h1>
        </div>
        <Tables d={d} setD={setD} />
        <Printers config={config} />
        <Panel title="Cubierto y propina">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Cubierto por persona" help="0 si no cobrás cubierto."><Input inputMode="decimal" value={String(d.coverPrice || '')} placeholder="0" onChange={(e) => setD({ ...d, coverPrice: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
            <Field label="Propina sugerida (%)" help="Se imprime en la cuenta. No se suma al total."><Input inputMode="numeric" value={String(d.tipPct || '')} placeholder="0" onChange={(e) => setD({ ...d, tipPct: Math.min(100, Number(e.target.value.replace(/\D/g, '')) || 0) })} /></Field>
          </div>
        </Panel>
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
          <span className="flex-1 min-w-0">
            <span className="block text-grande font-bold text-slate-900 dark:text-white">Más opciones</span>
            <span className="block text-chico text-slate-500">Mozos, cocina, tandas, extras con precio, carta, pedidos por QR y anulaciones. Podés empezar sin tocar nada de esto.</span>
          </span>
          <ChevronDown className={`size-5 shrink-0 text-slate-500 transition-transform ${more ? 'rotate-180' : ''}`} />
        </button>
        {more && (
          <>
            <Team d={d} setD={setD} />
            <Stations d={d} setD={setD} />
            <Panel title="Extras con precio"><Extras /></Panel>
            <MenuSettings d={d} setD={setD} />
            <Panel title="Anulaciones, QR y mostrador">
              <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Para anular algo ya pedido, piden la clave del encargado">
              <Select value={d.voidPin} onChange={(e) => setD({ ...d, voidPin: e.target.value as GastroConfig['voidPin'] })}>
                <option value="mozo">Los mozos</option><option value="all">Todos los empleados</option><option value="none">Nadie</option>
              </Select>
            </Field>
            <Field label="Pedidos desde el QR de la mesa" help={`${QR_AUTO_HELP[d.qrAuto] || QR_AUTO_HELP.manual}${d.qrAuto && d.qrAuto !== 'manual' ? ` ${QR_NOTE}` : ''}`}>
              <Select value={d.qrAuto || 'manual'} onChange={(e) => setD({ ...d, qrAuto: e.target.value as GastroConfig['qrAuto'] })}>
                <option value="manual">Los acepta alguien del local</option>
                <option value="open">Directo a la cocina si la mesa ya está abierta</option>
                <option value="always">Siempre directo a la cocina</option>
              </Select>
            </Field>
            <label className="flex items-start gap-3 pt-6 cursor-pointer">
              <input type="checkbox" className="size-5 mt-0.5 accent-rose-600" checked={d.counterComanda} onChange={(e) => setD({ ...d, counterComanda: e.target.checked })} />
              <span className="text-medio"><b>Comanda de lo que se vende en la caja</b><span className="block text-chico text-slate-500">Al cobrar en el mostrador, sale la comanda en la cocina.</span></span>
            </label>
              </div>
            </Panel>
            <Voids />
          </>
        )}
      </div>
      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-40 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] flex justify-end gap-2">
          <Button onClick={() => setD(clone(config))}>Descartar</Button>
          <Button variant="principal" loading={busy} onClick={store}>Guardar cambios</Button>
        </div>
      )}
    </div>
  );
}

type Edit = { d: GastroConfig; setD: (d: GastroConfig) => void };

/** Cómo trabaja el equipo: quiénes atienden y si hay pantalla en la cocina o pase */
function Team({ d, setD }: Edit) {
  const [name, setName] = useState('');
  const list = d.waiters || [];
  const add = () => {
    const n = name.replace(/\s+/g, ' ').trim();
    if (!n) return;
    if (list.some((x) => x.toLowerCase() === n.toLowerCase())) { toast.error(`${n} ya está`); return; }
    setD({ ...d, waiters: [...list, n] });
    setName('');
  };
  return (
    <Panel title="Equipo">
      <div className="space-y-5">
        <div>
          <p className="text-medio font-bold text-slate-900 dark:text-white">Mozos <span className="font-normal text-slate-500">(opcional)</span></p>
          <p className="text-chico text-slate-500 mb-3">Cargalos solo si querés saber cuánto vendió y cuánta propina le toca a cada uno. No necesitan usuario: dentro de la mesa, tocá los tres puntos y después Anotar el mozo.</p>
          <div className="flex flex-wrap gap-2 mb-3">
            {list.map((w) => (
              <span key={w} className="h-10 pl-3.5 pr-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-medio font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1">
                {w}
                <button type="button" aria-label={`Quitar a ${w}`} onClick={() => setD({ ...d, waiters: list.filter((x) => x !== w) })} className="size-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-white dark:hover:bg-slate-700"><X className="size-4" /></button>
              </span>
            ))}
            {!list.length && <span className="text-chico text-slate-400 py-2">Todavía no cargaste mozos.</span>}
          </div>
          <div className="flex gap-2 max-w-sm">
            <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="Nombre del mozo" aria-label="Nombre del mozo" />
            <Button icon={Plus} disabled={!name.trim()} onClick={add}>Sumar</Button>
          </div>
        </div>
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="size-5 mt-0.5 accent-rose-600" checked={!!d.kitchenScreen} onChange={(e) => setD({ ...d, kitchenScreen: e.target.checked })} />
          <span className="text-medio"><b>Pantalla en la cocina</b><span className="block text-chico text-slate-500">Para una tablet o tele en la cocina que muestre las comandas y avise lo listo. Si no la prendés, las comandas solo salen impresas.</span></span>
        </label>
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="size-5 mt-0.5 accent-rose-600" checked={!!d.passScreen} onChange={(e) => setD({ ...d, passScreen: e.target.checked })} />
          <span className="text-medio"><b>Pase</b><span className="block text-chico text-slate-500">Para locales grandes: alguien controla que cada mesa salga completa antes de llevarla.</span></span>
        </label>
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="size-5 mt-0.5 accent-rose-600" checked={!!d.courses} onChange={(e) => setD({ ...d, courses: e.target.checked })} />
          <span className="text-medio"><b>Pedir por tandas</b><span className="block text-chico text-slate-500">Para tomar entrada, principal y postre juntos, y que cada cosa salga cuando vos avisás. Si no la prendés, todo sale en el momento.</span></span>
        </label>
      </div>
    </Panel>
  );
}

function Tables({ d, setD }: Edit) {
  const saved = useGastroConfig((s) => s.config);
  const [qr, setQr] = useState(false);
  const set =(i: number, patch: Partial<GastroConfig['areas'][number]>) => setD({ ...d, areas: d.areas.map((a, n) => (n === i ? { ...a, ...patch } : a)) });
  const nextName = () => String(Math.max(0, ...d.areas.flatMap((a) => a.tables.map((t) => (/^\d+$/.test(t.name) ? Number(t.name) : 0)))) + 1);
  return (
    <Panel title="Mesas" action={<div className="flex gap-2">
      {/* Con las mesas guardadas: el QR lleva el nombre que ya conoce el servidor */}
      {saved.areas.some((a) => a.tables.length) && <Button icon={QrCode} onClick={() => setQr(true)}>QR de las mesas</Button>}
      <Button icon={Plus} onClick={() => setD({ ...d, areas: [...d.areas, { id: newId(), name: d.areas.length ? 'Patio' : 'Salón', tables: [] }] })}>Sumar un sector</Button>
    </div>}>
      {qr && <TableQrSheet config={saved} onClose={() => setQr(false)} />}
      {!d.areas.length && <p className="text-medio text-slate-500">Sumá un sector (Salón, Patio, Vereda) y después sus mesas.</p>}
      <div className="space-y-6">
        {d.areas.map((a, i) => (
          <div key={a.id}>
            <div className="flex items-center gap-2 mb-2">
              <Input value={a.name} aria-label="Nombre del sector" className="!w-48" onChange={(e) => set(i, { name: e.target.value })} />
              <IconButton icon={Trash2} label={`Borrar ${a.name}`} onClick={() => setD({ ...d, areas: d.areas.filter((_, n) => n !== i) })} />
            </div>
            <div className="flex flex-wrap gap-2">
              {a.tables.map((t) => (
                <span key={t.id} className="h-11 pl-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center">
                  <input value={t.name} aria-label="Nombre de la mesa" maxLength={14} style={{ width: `${Math.max(3, t.name.length + 2)}ch` }} onChange={(e) => set(i, { tables: a.tables.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)) })} className="h-9 text-center text-medio font-bold bg-transparent outline-none focus:ring-2 focus:ring-rose-500 rounded-lg" />
                  <button aria-label={`Quitar mesa ${t.name}`} onClick={() => set(i, { tables: a.tables.filter((x) => x.id !== t.id) })} className="px-2 h-full text-slate-400 hover:text-red-600"><X className="size-4" /></button>
                </span>
              ))}
              <Button icon={Plus} size="grande" onClick={() => set(i, { tables: [...a.tables, { id: newId(), name: nextName() }] })}>Mesa</Button>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Printers({ config }: { config: GastroConfig }) {
  const [list, setList] = useState<string[] | null>(null);
  const [map, setMap] = useState(getKitchenPrinters);
  const [testing, setTesting] = useState('');
  useEffect(() => { if (canPrintSilently()) listPrinters().then(setList); }, []);
  if (!canPrintSilently()) {
    return <Panel title="Impresoras de cocina"><p className="text-medio text-slate-600 dark:text-slate-300">Se eligen desde Ventra instalado en la PC que tiene las impresoras. En un celular o tablet, la pantalla Cocina muestra las comandas sin imprimir.</p></Panel>;
  }
  const rows = [...config.stations, { id: BILL_STATION, name: 'Cuentas que piden los mozos' }];
  const choose = (id: string, v: string) => { setKitchenPrinter(id, v === 'no' ? null : v === 'ticket' ? '' : v); setMap(getKitchenPrinters()); };
  const test = async (s: { id: string; name: string }) => {
    setTesting(s.id);
    const t: KitchenTicket = {
      id: 'test', number: 0, kind: 'TEST', station: s.id, title: 'Mesa 4', subtitle: 'Mozo: Ventra · 2 pers.', notes: null, status: 'PENDIENTE', copies: 0, createdAt: new Date().toISOString(), printedAt: null, printError: null,
      lines: [{ name: 'Milanesa napolitana con papas fritas', quantity: 2, note: 'una sin jamón' }, { name: 'Ñoquis de papa', quantity: 1, extras: ['Salsa bolognesa'] }],
    };
    try { await printDrawing((w) => drawComanda(t, w, s.name), map[s.id]?.printer || getTicketPrinter() || undefined); toast.success('Salió la prueba'); } catch (err: any) { toast.error(`No se imprimió: ${err?.message || err}`, { duration: 8000 }); } finally { setTesting(''); }
  };
  return (
    <Panel title="Impresoras de esta PC">
      <p className="text-medio text-slate-500 mb-4">Elegí por dónde sale cada comanda. Solo imprime la PC donde lo elijas: hacelo en una sola y dejá Ventra abierto ahí.</p>
      <div className="space-y-3">
        {rows.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-2">
            <span className="w-52 text-medio font-semibold">{s.name}</span>
            <Select className="!w-64" value={!map[s.id] ? 'no' : map[s.id].printer || 'ticket'} onChange={(e) => choose(s.id, e.target.value)}>
              <option value="no">No imprime en esta PC</option>
              <option value="ticket">La impresora de tickets</option>
              {map[s.id]?.printer && list && !list.includes(map[s.id].printer) && <option value={map[s.id].printer}>{map[s.id].printer} (no conectada)</option>}
              {(list || []).map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
            {map[s.id] && <Button icon={Printer} loading={testing === s.id} onClick={() => test(s)}>Probar</Button>}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Stations({ d, setD }: Edit) {
  const cats = usePOSStore((s) => s.categories).filter((c: any) => !c.parentCategoryId && !isSupply(c.name));
  return (
    <Panel title="Dónde se prepara cada cosa" action={<Button icon={Plus} onClick={() => setD({ ...d, stations: [...d.stations, { id: newId().slice(0, 12), name: d.stations.length === 1 ? 'Barra' : 'Parrilla' }] })}>Sumar un sector</Button>}>
      <div className="flex flex-wrap gap-2 mb-5">
        {d.stations.map((s, i) => (
          <span key={s.id} className="flex items-center gap-1">
            <Input value={s.name} aria-label="Nombre del sector" className="!w-40" onChange={(e) => setD({ ...d, stations: d.stations.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)) })} />
            {i > 0 && <IconButton icon={Trash2} label={`Borrar ${s.name}`} onClick={() => setD({ ...d, stations: d.stations.filter((x) => x.id !== s.id), categoryStation: Object.fromEntries(Object.entries(d.categoryStation).filter(([, v]) => v !== s.id)) })} />}
          </span>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
        {cats.map((c: any) => (
          <label key={c.id} className="flex items-center justify-between gap-3">
            <span className="text-medio truncate">{c.name}</span>
            <Select className="!w-40" value={d.categoryStation[c.id] === 'none' ? 'none' : d.stations.some((s) => s.id === d.categoryStation[c.id]) ? d.categoryStation[c.id] : d.stations[0].id} onChange={(e) => setD({ ...d, categoryStation: { ...d.categoryStation, [c.id]: e.target.value } })}>
              {d.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="none">Sin comanda</option>
            </Select>
          </label>
        ))}
      </div>
      <p className="text-chico text-slate-500 mt-4">Usá Sin comanda para lo que sirve el mozo, como las gaseosas.</p>
    </Panel>
  );
}

function Extras() {
  const { config, save } = useGastroConfig();
  const [busy, setBusy] = useState(false);
  const bring = async () => {
    setBusy(true);
    try {
      const groups = (await loadStoreConfig(await resolveStoreId())).extraGroups || [];
      if (!groups.length) { toast('Tu tienda online no tiene extras cargados'); return; }
      const ids = new Set(groups.map((g) => g.id));
      await save({ extraGroups: [...config.extraGroups.filter((g) => !ids.has(g.id)), ...groups] as GastroConfig['extraGroups'] });
      toast.success('Extras traídos de la tienda');
    } catch { toast.error('No se pudo leer la tienda online'); } finally { setBusy(false); }
  };
  return (
    <>
      <p className="text-medio text-slate-500 mb-4">Agregados que se cobran aparte (cheddar, porción de papas) y opciones para elegir (salsa, guarnición). Se usan en el salón y en la caja.</p>
      <ExtrasEditor initial={config.extraGroups as any} allProducts onSave={async (g) => { await save({ extraGroups: g as GastroConfig['extraGroups'] }); }} />
      <Button className="mt-3" loading={busy} onClick={bring}>Traer los de la tienda online</Button>
    </>
  );
}

function Voids() {
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { api.get('/gastro/voids').then(({ data }) => setList(data)).catch(() => undefined); }, []);
  if (!list?.length) return null;
  return (
    <Panel title="Anulado en los últimos 30 días">
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {list.slice(0, 60).map((v) => (
          <li key={v.id} className="py-2 flex gap-3 text-medio">
            <span className="flex-1 min-w-0"><b>{qty(v.quantity)} {v.name}</b> · {v.label}<span className="block text-chico text-slate-500">{new Date(v.at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {v.by} · {v.reason}</span></span>
            <span className="font-semibold tabular-nums">{money(v.amount)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
