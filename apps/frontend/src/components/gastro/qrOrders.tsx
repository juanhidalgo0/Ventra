import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import toast from 'react-hot-toast';
import { Check, Hand, Printer, QrCode, Receipt, Smartphone, X } from 'lucide-react';
import api from '../../services/api';
import { useOnlineOrders, isNewOrder, watchTableCalls } from '../../services/onlineStoreOrders';
import { STORE_ID_KEY, loadStoreConfig, lockOrderForCharge, releaseOrderLock, updateOrderStage, closeTableCall, type StoreOrder, type TableCall } from '../../services/onlineStore';
import { myWorkRole } from '../../services/workRole';
import { ensureVentraSession } from '../../services/ventraFirebase';
import { publicStoreUrl } from '../../utils/storeLinks';
import { printReport } from '../../utils/ticketPrinter';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { money } from '../mobile/ui';
import { errorText, useGastroConfig, type DiningOrder, type GastroConfig } from './gastroApi';

/**
 * Pedidos desde la mesa: cada mesa tiene un QR que abre la tienda online con ?mesa=<nombre>. El
 * cliente pide desde su celular, alguien del local lo acepta y entra a la cuenta de esa mesa con
 * su comanda (POST /gastro/qr-order). Por defecto nada entra solo: así nadie desde afuera carga una
 * mesa. En Configurar el salón se puede elegir que entren solos (siempre, o solo con la mesa abierta).
 */

/** Pedido de la tienda hecho desde una mesa: el nombre de la mesa ("4", "Barra 2") */
export const tableOfOrder = (o: StoreOrder) => (o.delivery === 'TABLE' ? String(o.address || '').replace(/^mesa\s+/i, '').trim() : '');

/** Sin tildes ni signos, como lo lee la tienda (firebase/tienda: parámetro mesa) */
const urlName = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w -]/g, '').trim();

export function tableQrUrl(slug: string, tableName: string) {
  return `${publicStoreUrl(slug)}?mesa=${encodeURIComponent(urlName(tableName))}`;
}

/**
 * Lo pasa a la cuenta de la mesa y lo saca de los pedidos online. Devuelve "Mesa 4" o null si no se pudo.
 * `auto`: lo hace solo este equipo al llegar (si el dueño lo eligió). Si no corresponde, queda para aceptarlo a mano.
 */
export async function passToTable(storeId: string, o: StoreOrder, auto = false): Promise<string | null> {
  // Un pedido termina en un solo lado: si otro equipo lo pasó a Pedidos o lo está aceptando, acá no
  const free = await lockOrderForCharge(storeId, o.id).catch(() => undefined);
  if (auto && !free) return null;
  if (free === undefined) { toast.error('No se pudo tomar el pedido: revisá la conexión.'); return null; }
  if (!free) { toast.error('Este pedido lo está tomando otro equipo.'); return null; }
  try {
    const { data } = await api.post('/gastro/qr-order', {
      ref: o.id, table: tableOfOrder(o), customerName: o.customerName, note: o.customerNote, auto: auto || undefined,
      items: o.items.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, packSize: i.packSize, extras: i.extras, half: i.half, note: i.note })),
    }, { silent: true } as any);
    await updateOrderStage(storeId, o.id, 'DELIVERED').catch(() => undefined);
    if (o.discount || o.coupon) toast(`El pedido traía ${o.coupon ? 'un cupón' : 'una promo'} de la tienda: descontalo al cobrar la mesa.`, { duration: 8000 });
    if (auto) toast.success(data.tickets ? `📲 ${data.table} pidió desde el QR: entró a la mesa y salió la comanda` : `Ya estaba en ${data.table}`, { duration: 8000 });
    else toast.success(data.tickets ? `Listo: está en ${data.table} y salió la comanda` : `Ya estaba en ${data.table}`);
    return data.table;
  } catch (err) {
    // Que vuelva a aparecer en el aviso del Salón para aceptarlo o rechazarlo a mano
    await releaseOrderLock(storeId, o.id).catch(() => undefined);
    const status = (err as any)?.response?.status;
    if (auto) toast(`${mesa(tableOfOrder(o))} pidió desde el QR. ${status === 409 ? errorText(err) : `No entró solo (${errorText(err)}): aceptalo en el Salón.`}`, { icon: '📲', duration: 10000 });
    else toast.error(errorText(err), { duration: 8000 });
    return null;
  }
}

/** Pedidos del QR que este equipo ya intentó pasar solo (uno por pedido: si no entró, queda a mano) */
const autoTried = new Set<string>();
/** Más viejo que esto no entra solo: al prender la caja a la mañana no salen comandas de anoche */
const AUTO_MAX_AGE_MS = 15 * 60_000;
const createdMs = (v: any) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : 0);

/** Llamado con cada cambio de los pedidos online. Solo hace algo si el dueño eligió que entren solos. */
export async function autoAcceptTableOrders(storeId: string, orders: StoreOrder[]) {
  const now = Date.now();
  const todo = orders.filter((o) => o.delivery === 'TABLE' && (!o.stage || o.stage === 'NEW') && !o.chargedAt && !o.preorderId
    && !autoTried.has(o.id) && now - createdMs(o.createdAt) < AUTO_MAX_AGE_MS);
  // La cocina no carga mesas: lo hace la caja o un mozo
  if (!todo.length || myWorkRole() === 'COCINA') return;
  // Se pregunta cada vez: el dueño pudo cambiarlo desde otro equipo
  await useGastroConfig.getState().load().catch(() => undefined);
  const { config, loaded } = useGastroConfig.getState();
  if (!loaded || (config.qrAuto !== 'open' && config.qrAuto !== 'always')) return;
  for (const o of todo) {
    if (autoTried.has(o.id)) continue;
    autoTried.add(o.id);
    await passToTable(storeId, o, true);
  }
}

/** Para encontrar la mesa de un aviso: sin tildes, mayúsculas ni signos (igual que tableKey del servidor) */
const tableKey = (s: string) => urlName(String(s || '').replace(/^mesa\s+/i, '')).replace(/\s+/g, ' ').toLowerCase();
const mesa = (name: string) => (/^\d+$/.test(name) ? `Mesa ${name}` : name);

/**
 * En el Salón: los pedidos que hicieron desde las mesas y nadie aceptó todavía, y los avisos de
 * "pide la cuenta" o "llama al mozo". Se ven en todos los equipos y salen al atenderlos en uno.
 */
export function QrOrdersBar({ tables, orders, refresh }: { tables: { id: string; name: string }[]; orders: DiningOrder[]; refresh: () => Promise<unknown> }) {
  const storeId = useOnlineOrders((s) => s.storeId);
  const pending = useOnlineOrders((s) => s.orders.filter((o) => o.delivery === 'TABLE' && isNewOrder(o)));
  const calls = useOnlineOrders((s) => s.calls);
  const [busy, setBusy] = useState('');
  useEffect(() => { watchTableCalls(); }, [storeId]);
  if (!storeId || (!pending.length && !calls.length)) return null;
  const accept = async (o: StoreOrder) => { setBusy(o.id); await passToTable(storeId, o); setBusy(''); };
  const reject = async (o: StoreOrder) => {
    if (!window.confirm(`¿Rechazar el pedido de ${o.customerName} (${mesa(tableOfOrder(o))})? No va a la cocina.`)) return;
    setBusy(o.id);
    try { await updateOrderStage(storeId, o.id, 'CANCELLED'); } catch { toast.error('No se pudo rechazar: revisá la conexión.'); } finally { setBusy(''); }
  };
  const openOf = (c: TableCall) => {
    const t = tables.find((x) => tableKey(x.name) === tableKey(c.table));
    return t ? orders.find((o) => o.tableId === t.id) : undefined;
  };
  const attend = async (c: TableCall, printBill: boolean) => {
    setBusy(c.id);
    try {
      const open = printBill ? openOf(c) : undefined;
      // Igual que cuando la pide el mozo: la mesa queda "pidió la cuenta" y sale por la impresora de la caja
      if (open) { await api.patch(`/gastro/orders/${open.id}`, { billAt: true, printBill: true }); refresh().catch(() => undefined); }
      await closeTableCall(storeId, c.id);
      if (printBill) toast.success(open ? `Salió la cuenta de ${open.label}` : 'Listo');
    } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); }
  };
  const title = [pending.length ? (pending.length === 1 ? 'Pidieron desde una mesa' : `${pending.length} pedidos desde las mesas`) : '', calls.length ? (calls.length === 1 ? 'Una mesa te llama' : `${calls.length} mesas te llaman`) : ''].filter(Boolean).join(' · ');
  return (
    <section className="mb-4 rounded-2xl border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/40 p-3 space-y-2" aria-live="polite">
      <h2 className="flex items-center gap-2 text-medio font-bold text-rose-800 dark:text-rose-200 px-1"><Smartphone className="size-5" /> {title}</h2>
      {calls.map((c) => {
        const open = c.kind === 'BILL' ? openOf(c) : undefined;
        return (
          <div key={c.id} className="rounded-xl bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center gap-3">
            <span className={`min-w-[64px] h-12 px-2 rounded-xl text-white flex items-center justify-center text-[20px] font-extrabold ${c.kind === 'BILL' ? 'bg-sky-600' : 'bg-amber-500'}`}>{c.table}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-medio font-semibold text-slate-900 dark:text-white">
                {c.kind === 'BILL' ? <><Receipt className="size-4 shrink-0" /> Pide la cuenta{c.payMethod ? `: paga con ${c.payMethod.toLowerCase()}` : ''}</> : <><Hand className="size-4 shrink-0" /> Llama al mozo</>}
              </span>
              <span className="block text-chico text-slate-600 dark:text-slate-300 truncate">
                {[mesa(c.table), c.name, c.kind === 'BILL' ? (open ? money(open.total) : 'No tiene nada abierto') : ''].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className="flex gap-2 ml-auto">
              {c.kind === 'BILL' && open && <Button icon={Printer} variant="principal" loading={busy === c.id} disabled={!!busy} onClick={() => attend(c, true)}>Imprimir la cuenta</Button>}
              <Button icon={Check} variant={c.kind === 'BILL' && open ? 'secundario' : 'principal'} loading={busy === c.id && !(c.kind === 'BILL' && open)} disabled={!!busy} onClick={() => attend(c, false)}>{c.kind === 'WAITER' ? 'Voy' : 'Listo'}</Button>
            </span>
          </div>
        );
      })}
      {pending.map((o) => (
        <div key={o.id} className="rounded-xl bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center gap-3">
          <span className="min-w-[64px] h-12 px-2 rounded-xl bg-rose-600 text-white flex items-center justify-center text-[20px] font-extrabold">{tableOfOrder(o)}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-medio font-semibold text-slate-900 dark:text-white truncate">{o.customerName} · {money(o.total)}</span>
            <span className="block text-chico text-slate-600 dark:text-slate-300 line-clamp-2">
              {o.items.map((i) => `${i.qty} ${i.name}${i.note ? ` (${i.note})` : ''}`).join(', ')}{o.customerNote ? ` — “${o.customerNote}”` : ''}
            </span>
          </span>
          <span className="flex gap-2 ml-auto">
            <Button icon={X} disabled={!!busy} onClick={() => reject(o)} aria-label="Rechazar el pedido">Rechazar</Button>
            <Button icon={Check} variant="principal" loading={busy === o.id} disabled={!!busy} onClick={() => accept(o)}>A la mesa y cocina</Button>
          </span>
        </div>
      ))}
    </section>
  );
}


type Card = { name: string; url: string; img: string };
type Brand = { store: string; logo: string; color: string };
export type QrStyle = 'clasico' | 'color' | 'pizarra';
const STYLE_KEY = 'ventra_qr_style';
const STYLES: { id: QrStyle; label: string; help: string }[] = [
  { id: 'clasico', label: 'Clásico', help: 'Sale perfecto en blanco y negro' },
  { id: 'color', label: 'Color', help: 'Franja con el color de tu marca' },
  { id: 'pizarra', label: 'Pizarra', help: 'Fondo oscuro. Gasta más tinta' },
];
const readStyle = (): QrStyle => { try { const v = localStorage.getItem(STYLE_KEY); return v === 'color' || v === 'pizarra' ? v : 'clasico'; } catch { return 'clasico'; } };

/** Hoja con el QR de cada mesa (A4, cuatro por hoja) para imprimir y poner en las mesas */
export function TableQrSheet({ config, onClose }: { config: GastroConfig; onClose: () => void }) {
  const [state, setState] = useState<{ cards: Card[]; brand: Brand } | { error: string } | null>(null);
  const [style, setStyle] = useState<QrStyle>(readStyle);
  const pick = (s: QrStyle) => { setStyle(s); try { localStorage.setItem(STYLE_KEY, s); } catch { /* sin espacio */ } };
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        await ensureVentraSession();
        const storeId = localStorage.getItem(STORE_ID_KEY);
        const cfg = storeId ? await loadStoreConfig(storeId) : null;
        if (!cfg?.subdomain || !cfg.isPublished) { if (!off) setState({ error: 'Para pedir desde la mesa hace falta la tienda online publicada, con la carta. Publicala en Configuración → Tienda online y volvé.' }); return; }
        const tables = config.areas.flatMap((a) => a.tables).filter((t) => t.name.trim());
        const cards = await Promise.all(tables.map(async (t) => {
          const url = tableQrUrl(cfg.subdomain, t.name);
          return { name: t.name, url, img: await QRCode.toDataURL(url, { margin: 0, width: 600, errorCorrectionLevel: 'M' }) };
        }));
        const brand = { store: cfg.businessName || localStorage.getItem('gd_store_name') || '', logo: cfg.logoUrl || '', color: /^#[0-9a-f]{6}$/i.test(cfg.primaryColor || '') ? cfg.primaryColor : '#0f172a' };
        if (!off) setState({ cards, brand });
      } catch { if (!off) setState({ error: 'No se pudo leer la tienda online. Revisá la conexión.' }); }
    })();
    return () => { off = true; };
  }, [config]);
  const ok = state && 'cards' in state ? state : null;
  const print = async () => {
    const t = toast.loading('Preparando la hoja…');
    // Que estén dibujados los QR y el logo antes de imprimir
    await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>('#printable-table-qr img')).map((i) => i.decode().catch(() => undefined)));
    toast.dismiss(t);
    await printReport({ width: 210, height: 297 });
  };
  return (
    <Modal open onClose={onClose} title="QR para pedir desde la mesa" icon={QrCode} size="grande"
      description="El cliente lo escanea, ve la carta y pide desde su celular. Te llega un aviso en el Salón y con un toque va a la cuenta de la mesa y a la cocina."
      actions={ok?.cards.length ? <Button icon={Printer} variant="principal" onClick={print}>Imprimir ({ok.cards.length} {ok.cards.length === 1 ? 'mesa' : 'mesas'})</Button> : undefined}>
      {!state && <p className="text-medio text-slate-500">Armando los QR…</p>}
      {state && 'error' in state && <p className="rounded-xl bg-amber-50 text-amber-900 px-4 py-3 text-medio">{state.error}</p>}
      {ok && !ok.cards.length && <p className="text-medio text-slate-500">Primero cargá las mesas.</p>}
      {ok && !!ok.cards.length && (
        <>
          <div className="grid grid-cols-3 gap-2 mb-4" role="radiogroup" aria-label="Estilo de la tarjeta">
            {STYLES.map((s) => (
              <button key={s.id} role="radio" aria-checked={style === s.id} onClick={() => pick(s.id)}
                className={`rounded-xl border-2 px-3 py-2 text-left transition ${style === s.id ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-slate-800' : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'}`}>
                <span className="block text-medio font-bold text-slate-900 dark:text-white">{s.label}</span>
                <span className="block text-chico text-slate-500">{s.help}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {ok.cards.slice(0, 4).map((c) => (
              <a key={c.url} href={c.url} target="_blank" rel="noopener noreferrer" title="Abrir para probar" className="block rounded-lg overflow-hidden shadow-sm ring-1 ring-slate-200 dark:ring-slate-700 hover:ring-slate-400">
                {/* La misma tarjeta que se imprime, achicada */}
                <div style={{ width: '95mm', height: '136mm', zoom: 0.4 }}><TableCard card={c} brand={ok.brand} style={style} /></div>
              </a>
            ))}
          </div>
          <p className="text-chico text-slate-500 mt-3">
            {ok.cards.length > 4 ? `Y ${ok.cards.length - 4} más. ` : ''}Tocá una tarjeta para probar el QR. El logo y el color salen de tu tienda online. Si cambiás el nombre de una mesa, volvé a imprimir la suya.
          </p>
          {createPortal(<PrintSheet cards={ok.cards} brand={ok.brand} style={style} />, document.body)}
        </>
      )}
    </Modal>
  );
}

function PrintSheet({ cards, brand, style }: { cards: Card[]; brand: Brand; style: QrStyle }) {
  return (
    <div id="printable-table-qr" style={{ display: 'none' }}>
      <style>{`@media print {
        @page { size: 210mm 297mm; margin: 0 !important; }
        html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; overflow: visible !important; }
        body > *:not(#printable-table-qr) { display: none !important; }
        #printable-table-qr { display: block !important; }
        #printable-table-qr * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      }`}</style>
      {Array.from({ length: Math.ceil(cards.length / 4) }, (_, p) => (
        <div key={p} style={{ width: '210mm', height: '297mm', boxSizing: 'border-box', padding: '8mm 7mm', display: 'grid', gridTemplateColumns: '95mm 95mm', gridTemplateRows: '136mm 136mm', gap: '7mm 6mm', justifyContent: 'center', alignContent: 'center', breakAfter: 'page', pageBreakAfter: 'always' }}>
          {cards.slice(p * 4, p * 4 + 4).map((c) => <TableCard key={c.url} card={c} brand={brand} style={style} />)}
        </div>
      ))}
    </div>
  );
}

/** Blanco o negro, lo que se lea mejor sobre el color de la marca */
function inkOn(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111' : '#fff';
}

const Phone = ({ color }: { color: string }) => (
  <svg width="5mm" height="5mm" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden>
    <rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18.5h2" />
  </svg>
);

/** Una tarjeta de mesa: 95 × 136 mm. El QR va siempre negro sobre blanco (es lo que asegura que se lea). */
function TableCard({ card, brand, style }: { card: Card; brand: Brand; style: QrStyle }) {
  const label = /^\d+$/.test(card.name) ? `Mesa ${card.name}` : card.name;
  const big = label.length <= 8 ? '42pt' : label.length <= 12 ? '32pt' : '24pt';
  const dark = style === 'pizarra';
  const ink = dark ? '#fff' : '#111';
  const soft = dark ? 'rgba(255,255,255,.75)' : '#444';
  const font = 'Arial, Helvetica, sans-serif';
  const head = style === 'pizarra' ? 'Georgia, "Times New Roman", serif' : font;
  const logo = brand.logo ? <img src={brand.logo} alt="" style={{ maxHeight: style === 'color' ? '15mm' : '13mm', maxWidth: '45mm', objectFit: 'contain', display: 'block', margin: '0 auto' }} /> : null;
  const qr = (
    <div style={{ background: '#fff', padding: '3.5mm', borderRadius: '3mm', lineHeight: 0, border: style === 'clasico' ? '0.3mm solid #ddd' : 'none' }}>
      <img src={card.img} alt="" style={{ width: '56mm', height: '56mm', display: 'block' }} />
    </div>
  );
  const foot = (
    <div style={{ textAlign: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1.5mm', fontSize: '12pt', fontWeight: 800, whiteSpace: 'nowrap', color: ink, fontFamily: font }}>
        <Phone color={style === 'pizarra' ? '#fff' : brand.color} /> Escaneá y pedí desde tu celular
      </div>
      <div style={{ fontSize: '10pt', lineHeight: 1.35, marginTop: '1.5mm', color: soft, fontFamily: font }}>Te lo traemos a la mesa.<br />Pagás al final, con la cuenta.</div>
    </div>
  );
  const box: React.CSSProperties = { width: '95mm', height: '136mm', boxSizing: 'border-box', borderRadius: '5mm', overflow: 'hidden', display: 'flex', flexDirection: 'column', alignItems: 'center', color: ink, fontFamily: font, position: 'relative' };

  if (style === 'color') {
    const on = inkOn(brand.color);
    return (
      <div style={{ ...box, background: '#fff', border: '0.3mm dashed #bbb' }}>
        <div style={{ width: '100%', background: brand.color, color: on, padding: '6mm 4mm 5mm', boxSizing: 'border-box', textAlign: 'center' }}>
          {logo ? <div style={{ background: '#fff', borderRadius: '3mm', padding: '2mm 3mm', display: 'inline-block' }}>{logo}</div>
            : <div style={{ fontSize: '13pt', fontWeight: 700, letterSpacing: '1.5pt', textTransform: 'uppercase' }}>{brand.store}</div>}
          <div style={{ fontSize: big, fontWeight: 900, lineHeight: 1, marginTop: '3mm', letterSpacing: '-0.5pt' }}>{label}</div>
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-evenly', width: '100%' }}>{qr}{foot}</div>
      </div>
    );
  }
  return (
    <div style={{ ...box, background: dark ? '#1f2421' : '#fff', border: dark ? 'none' : `0.9mm solid ${brand.color}`, padding: '6mm 4mm 6mm', justifyContent: 'space-between' }}>
      {dark && <div style={{ position: 'absolute', inset: '3mm', border: '0.35mm solid rgba(255,255,255,.35)', borderRadius: '3mm', pointerEvents: 'none' }} />}
      <div style={{ textAlign: 'center' }}>
        {logo && !dark ? logo : <div style={{ fontSize: '12pt', fontWeight: 700, letterSpacing: '2pt', textTransform: 'uppercase', fontFamily: head, color: dark ? '#fff' : brand.color }}>{brand.store}</div>}
        <div style={{ fontSize: big, fontWeight: dark ? 700 : 900, lineHeight: 1, marginTop: '2.5mm', fontFamily: head, letterSpacing: dark ? 0 : '-0.5pt' }}>{label}</div>
      </div>
      {qr}
      {foot}
    </div>
  );
}
