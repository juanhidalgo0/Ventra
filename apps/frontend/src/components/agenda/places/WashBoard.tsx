import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Bike, Car, ChevronLeft, Loader2, MessageCircle, Plus, Truck } from 'lucide-react';
import {
  bookingsByPlate, canDo, clashIds, createManualBooking, creditOf, dayLabel, depositPaid, effService, extrasOf, hhmm, localNow, occupies, plateOf, setWashStage, sizesOf,
  whatsappToCustomer, type AgendaConfig, type Booking, type WashStage,
} from '../../../services/agenda';
import { money } from '../../mobile/ui';
import { Modal, input, label } from '../agendaUi';
import { openExternal } from '../../subscription/SubscriptionPanel';

type Col = 'coming' | WashStage;
const COLS: { id: Col; title: string; next: string; nextStage?: WashStage; back?: WashStage | null; empty: string }[] = [
  { id: 'coming', title: 'Por llegar', next: 'Llegó', nextStage: 'arrived', empty: 'Nadie por llegar' },
  { id: 'arrived', title: 'Esperando', next: 'Empezar', nextStage: 'washing', back: null, empty: 'Nadie esperando' },
  { id: 'washing', title: 'Lavando', next: 'Listo', nextStage: 'ready', back: 'arrived', empty: 'Boxes libres' },
  { id: 'ready', title: 'Listos', next: 'Entregar', back: 'washing', empty: 'Nada para entregar' },
];
const carIcon = (size?: string) => (/moto|cuatri/i.test(size || '') ? Bike : /camion|suv|pick|4x4|utilit/i.test(size || '') ? Truck : Car);
/** "AB123CD" → "AB 123 CD" */
const plateText = (p?: string) => {
  const x = plateOf(p);
  if (/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(x)) return `${x.slice(0, 2)} ${x.slice(2, 5)} ${x.slice(5)}`;
  return /^[A-Z]{3}\d{3}$/.test(x) ? `${x.slice(0, 3)} ${x.slice(3)}` : x;
};
const mins = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}`);

export function Plate({ value }: { value?: string }) {
  if (!value) return null;
  return <span className="inline-block rounded-md border-2 border-slate-800 bg-white px-2 text-medio font-bold tracking-wide text-slate-900 tabular-nums leading-7 whitespace-nowrap">{plateText(value)}</span>;
}

/** El playón: cada auto es una tarjeta que pasa de columna en columna hasta que se entrega. */
export default function WashBoard({ storeId, agenda, day, bookings, businessName, slug, loading, mobile, phones, onOpen }: {
  storeId: string; agenda: AgendaConfig; day: string; bookings: Booking[]; businessName: string; slug?: string; loading: boolean; mobile: boolean; phones: boolean;
  onOpen: (b: Booking) => void;
}) {
  const [tab, setTab] = useState<Col>('coming');
  const [walkIn, setWalkIn] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const today = localNow().dateKey;
  const list = bookings.filter((b) => b.dateKey === day && b.kind === 'booking');
  const active = list.filter((b) => b.status === 'PENDING' || b.status === 'CONFIRMED');
  const blocks = bookings.filter((b) => b.dateKey === day && b.kind === 'block');
  const done = list.filter((b) => b.status === 'DONE');
  const inCol = (c: Col) => active.filter((b) => (b.stage || 'coming') === c).sort((a, b) => (c === 'coming' ? a.startMin - b.startMin : (a.stageAt || 0) - (b.stageAt || 0)));

  const move = async (b: Booking, stage: WashStage | null) => {
    try { await setWashStage(storeId, b.id, stage); } catch { toast.error('No se pudo guardar'); }
  };
  const card = (b: Booking, c: (typeof COLS)[number]) => {
    const Icon = carIcon(b.sizeName);
    const since = b.stageAt ? Math.max(0, Math.round((now - b.stageAt) / 60000)) : 0;
    const nowMin = localNow(now).min, dur = b.endMin - b.startMin;
    const late = c.id === 'coming' ? day === today && nowMin > b.startMin + 10 : c.id === 'arrived' ? since > 30 : c.id === 'washing' ? since > dur + 10 : false;
    const info = c.id === 'coming' ? (late ? `${mins(nowMin - b.startMin)} tarde` : `A las ${hhmm(b.startMin)}`)
      : c.id === 'arrived' ? `Hace ${mins(since)}`
        : c.id === 'washing' ? (since > dur ? `Se pasó ${mins(since - dur)}` : `Faltan ${mins(dur - since)}`)
          : `Hace ${mins(since)}`;
    const due = Math.max(0, (Number(b.price) || 0) - depositPaid(b) - creditOf(b));
    const plate = b.vehicle?.plate;
    const foot = [plate && b.customerName !== plate ? b.customerName : '', b.walkIn ? 'sin turno' : c.id !== 'coming' ? `turno ${hhmm(b.startMin)}` : '', due ? money(due) : b.price ? 'pagado' : ''].filter(Boolean).join(' · ');
    return (
      <div key={b.id} className="rounded-2xl bg-white border border-slate-200 p-3.5">
        <button onClick={() => onOpen(b)} className="w-full text-left">
          <span className="flex items-center justify-between gap-2 flex-wrap">
            {plate ? <Plate value={plate} /> : <span className="flex items-center gap-1.5 text-medio font-bold text-slate-900 min-w-0"><Icon className="w-5 h-5 text-slate-500 shrink-0" /><span className="truncate">{b.customerName}</span></span>}
            <span className={`text-chico font-semibold shrink-0 ${late ? 'text-red-700' : 'text-slate-500'}`}>{info}</span>
          </span>
          {plate && b.vehicle?.model && <span className="block mt-2 text-medio font-semibold text-slate-900">{b.vehicle.model}</span>}
          <span className={`block text-cuerpo text-slate-700 ${plate && b.vehicle?.model ? '' : 'mt-2'}`}>{b.serviceName}</span>
          {foot && <span className="block text-chico text-slate-500 mt-0.5 first-letter:uppercase">{foot}</span>}
        </button>
        {c.id === 'ready' && b.customerPhone && phones && <button onClick={() => openExternal(whatsappToCustomer(b, businessName, 'ready', slug, agenda.kind))} className="ag-press mt-3 w-full h-11 rounded-xl bg-[#1FAF55] text-white text-cuerpo font-semibold flex items-center justify-center gap-1.5"><MessageCircle className="w-4 h-4" /> Avisarle que está listo</button>}
        <div className={`flex gap-2 ${c.id === 'ready' && b.customerPhone && phones ? 'mt-2' : 'mt-3'}`}>
          {c.back !== undefined && <button onClick={() => move(b, c.back!)} className="ag-press w-11 h-11 shrink-0 rounded-xl border border-slate-200 text-slate-500 flex items-center justify-center" aria-label="Volver un paso" title="Volver un paso"><ChevronLeft className="w-5 h-5" /></button>}
          <button onClick={() => (c.nextStage ? move(b, c.nextStage) : onOpen(b))} className={`ag-press flex-1 min-w-0 h-11 px-2 rounded-xl text-cuerpo font-semibold truncate ${c.id === 'ready' ? 'bg-rose-600 text-white' : 'bg-slate-900 text-white'}`}>{c.id === 'ready' && due ? `Cobrar ${money(due)}` : c.next}</button>
        </div>
      </div>
    );
  };
  const column = (c: (typeof COLS)[number]) => {
    const l = inCol(c.id);
    return l.length ? l.map((b) => card(b, c)) : <p className="text-cuerpo text-slate-500 text-center py-10">{c.empty}</p>;
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 flex-wrap">
        <p className="flex-1 text-cuerpo text-slate-600 min-w-[180px]">
          <b className="text-slate-900">{active.filter((b) => b.stage).length}</b> en el playón · <b className="text-slate-900">{done.length}</b> entregado{done.length === 1 ? '' : 's'}
          {done.length > 0 && `, ${money(done.reduce((s, b) => s + (b.payment ? b.payment.amount : Number(b.price) || 0), 0))}`}
        </p>
        {day === today && <button onClick={() => setWalkIn(true)} className={`ag-press h-11 px-4 rounded-xl bg-slate-900 text-white text-cuerpo font-semibold flex items-center justify-center gap-1.5 ${mobile ? 'w-full' : ''}`}><Plus className="w-4 h-4" /> Entró sin turno</button>}
      </div>
      {blocks.map((b) => <button key={b.id} onClick={() => onOpen(b)} className="ag-press w-full text-left rounded-xl bg-slate-200/70 px-4 py-3 text-cuerpo font-semibold text-slate-700 flex justify-between gap-3"><span>{b.reason || 'Cerrado'}: {b.startMin ? `desde las ${hhmm(b.startMin)}` : 'todo el día'}{b.endMin < 1440 ? ` hasta las ${hhmm(b.endMin)}` : ''}{b.staffId === 'ALL' ? '' : ` · ${b.staffName}`}</span><span className="font-medium text-slate-500">Ver</span></button>)}
      {loading ? <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 text-rose-600 animate-spin" /></div> : mobile ? (
        <>
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-200/70">
            {COLS.map((c) => <button key={c.id} onClick={() => setTab(c.id)} aria-pressed={tab === c.id} className={`h-14 rounded-lg text-chico font-semibold leading-tight ${tab === c.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>{c.title}<span className="block text-medio font-bold">{inCol(c.id).length}</span></button>)}
          </div>
          <div className="space-y-3">{column(COLS.find((c) => c.id === tab)!)}</div>
        </>
      ) : (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 items-start">
          {COLS.map((c) => (
            <section key={c.id} className="rounded-2xl bg-slate-200/50 p-2.5 min-h-[260px] min-w-0">
              <p className="flex items-center justify-between px-1.5 pb-2.5 pt-1 text-medio font-bold text-slate-900">{c.title}<span className="text-cuerpo font-semibold text-slate-500">{inCol(c.id).length}</span></p>
              <div className="space-y-2.5">{column(c)}</div>
            </section>
          ))}
        </div>
      )}
      {done.length > 0 && (
        <details className="rounded-2xl bg-white border border-slate-200/80 px-4 py-3">
          <summary className="cursor-pointer text-cuerpo font-semibold text-slate-700">Entregados ({done.length})</summary>
          <div className="mt-2 divide-y divide-slate-100">
            {done.map((b) => <button key={b.id} onClick={() => onOpen(b)} className="w-full text-left py-2.5 flex items-center gap-3 text-cuerpo text-slate-700"><Plate value={b.vehicle?.plate} /><span className="flex-1 min-w-0 truncate">{b.vehicle?.plate ? '' : `${b.customerName} · `}{b.serviceName}</span><span className={b.payment ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>{b.payment ? money(b.payment.amount) : 'Sin cobrar'}</span></button>)}
          </div>
        </details>
      )}
      {walkIn && <WalkInSheet storeId={storeId} agenda={agenda} bookings={list} onClose={() => setWalkIn(false)} onDone={() => { setWalkIn(false); setTab('arrived'); }} />}
    </div>
  );
}

const chip = (on: boolean) => `ag-press h-11 px-4 rounded-xl text-cuerpo font-semibold border ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`;

/** El auto que llega sin turno: patente, qué es y qué se le hace. Si ya vino, trae sus datos solo. */
function WalkInSheet({ storeId, agenda, bookings, onClose, onDone }: { storeId: string; agenda: AgendaConfig; bookings: Booking[]; onClose: () => void; onDone: () => void }) {
  const services = agenda.services.filter((s) => s.active !== false);
  const [plate, setPlate] = useState('');
  const [model, setModel] = useState('');
  const [sizeId, setSizeId] = useState<string>(agenda.sizes?.[0]?.id || '');
  const [serviceId, setServiceId] = useState(services[0]?.id || '');
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [known, setKnown] = useState<{ visits: number; last: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const p = plateOf(plate);
  useEffect(() => {
    setKnown(null);
    if (p.length < 6) return;
    let alive = true;
    const t = setTimeout(() => bookingsByPlate(storeId, p).then((l) => {
      if (!alive || !l.length) return;
      const last = l[0];
      const came = l.filter((b) => b.status === 'DONE');
      if (came.length) setKnown({ visits: came.length, last: came[0].dateKey });
      setModel((m) => m || last.vehicle?.model || '');
      setName((n) => n || (last.customerName === p ? '' : last.customerName || ''));
      setPhone((x) => x || last.customerPhone || '');
      if (last.sizeId && agenda.sizes?.some((z) => z.id === last.sizeId)) setSizeId(last.sizeId);
    }).catch(() => {}), 350);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, storeId]);

  const can = services.filter((s) => !Object.keys(s.sizes || {}).length || sizesOf(agenda, s).some((z) => z.id === sizeId));
  const service = can.find((s) => s.id === serviceId) || can[0];
  const extras = service ? extrasOf(agenda, service) : [];
  const now = localNow();
  const start = Math.floor(now.min / 5) * 5;
  const eff = useMemo(() => service && effService(agenda, service, { sizeId, extraIds, dateKey: now.dateKey, startMin: start }), [agenda, service, sizeId, extraIds, now.dateKey, start]);
  const save = async () => {
    if (!service || !eff) return toast.error('Elegí qué se le hace');
    if (!p && !name.trim() && !model.trim()) return toast.error('Poné la patente o el nombre');
    const boxes = agenda.staff.filter((s) => s.active !== false && canDo(s, service));
    const staff = boxes.find((s) => !bookings.some((b) => occupies(b) && clashIds(agenda, s.id).includes(b.staffId) && b.startMin < start + eff.durationMin && start < b.endMin)) || boxes[0];
    if (!staff) return toast.error('Ese servicio no tiene un box: revisalo en Configurar');
    setBusy(true);
    try {
      await createManualBooking(storeId, {
        dateKey: now.dateKey, startMin: start, service: eff, staff, customerName: name.trim() || p || model.trim(), customerPhone: phone,
        more: { sizeId: eff.sizeId || undefined, sizeName: eff.sizeName || undefined, extras: eff.picked.length ? eff.picked : undefined, vehicle: { plate: p, model: model.trim() }, stage: 'arrived', stageAt: Date.now(), walkIn: true },
      });
      toast.success('Anotado en el playón');
      onDone();
    } catch { toast.error('No se pudo anotar'); setBusy(false); }
  };
  return (
    <Modal title="Entró sin turno" onClose={onClose} footer={<button disabled={busy} onClick={save} className="w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Anotando…' : `Anotar${eff?.price ? ` · ${money(eff.price)}` : ''}`}</button>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div><label className={label} htmlFor="wi-plate">Patente</label><input id="wi-plate" autoFocus className={`${input} uppercase font-bold tracking-wide`} value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="AB 123 CD" autoCapitalize="characters" autoComplete="off" /></div>
          <div><label className={label} htmlFor="wi-model">Marca y modelo</label><input id="wi-model" className={input} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Gol gris" /></div>
        </div>
        {known && <p className="anim-rise text-cuerpo font-medium text-emerald-900 bg-emerald-50 rounded-xl px-3.5 py-2.5">Ya vino {known.visits === 1 ? 'una vez' : `${known.visits} veces`}. La última, {dayLabel(known.last).toLowerCase()}.</p>}
        {!!agenda.sizes?.length && <div><span className={label}>¿Qué es?</span><div className="flex flex-wrap gap-2">{agenda.sizes.map((z) => <button key={z.id} aria-pressed={sizeId === z.id} onClick={() => setSizeId(z.id)} className={chip(sizeId === z.id)}>{z.name}</button>)}</div></div>}
        <div><span className={label}>¿Qué se le hace?</span><div className="flex flex-wrap gap-2">{can.map((s) => <button key={s.id} aria-pressed={service?.id === s.id} onClick={() => { setServiceId(s.id); setExtraIds([]); }} className={chip(service?.id === s.id)}>{s.name}</button>)}</div></div>
        {extras.length > 0 && <div><span className={label}>Extras</span><div className="flex flex-wrap gap-2">{extras.map((x) => { const on = extraIds.includes(x.id); return <button key={x.id} aria-pressed={on} onClick={() => setExtraIds(on ? extraIds.filter((i) => i !== x.id) : [...extraIds, x.id])} className={chip(on)}>{x.name}{x.price ? ` +${money(x.price)}` : ''}</button>; })}</div></div>}
        <div className="grid grid-cols-2 gap-3">
          <div><label className={label} htmlFor="wi-name">Nombre (opcional)</label><input id="wi-name" className={input} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><label className={label} htmlFor="wi-tel">WhatsApp (para avisarle)</label><input id="wi-tel" className={input} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="11 5555-5555" /></div>
        </div>
        {eff && <p className="text-chico text-slate-500">Si empieza ahora, estaría a eso de las {hhmm(Math.min(1439, start + eff.durationMin))}.</p>}
      </div>
    </Modal>
  );
}
