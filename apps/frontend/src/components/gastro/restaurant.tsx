import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, CalendarClock, Check, MessageCircle, Pencil, Plus, Search, UserX, Users, X } from 'lucide-react';
import api from '../../services/api';
import { usePOSStore } from '../../stores/posStore';
import { useAuthStore } from '../../stores/authStore';
import { waPhone } from '../../services/agendaCore';
import { STORE_ID_KEY, setStorePaused } from '../../services/onlineStore';
import { Button, IconButton } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Field, Input, Select } from '../ui/Field';
import { isSupply } from './names';
import { kitchenBeep } from './beep';
import { errorText, newId, useGastroConfig, type DiningOrder, type Reservation } from './gastroApi';

/** Tandas de un plato: 0 = sale ya */
export const COURSES = [
  { id: 0, label: 'Ya' },
  { id: 1, label: 'Entrada' },
  { id: 2, label: 'Principal' },
  { id: 3, label: 'Postre' },
] as const;
export const courseName = (n?: number) => COURSES.find((c) => c.id === n)?.label || '';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const NOT_MENU = ['VENTA_RAPIDA', 'SERVICIO', 'PAGO_CTA_CTE', 'VIRTUAL_LOAD_1', 'VIRTUAL_LOAD_2'];
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** Día y minutos de Argentina, como los guarda el servidor */
export const arToday = (offsetDays = 0) => new Date(Date.now() - 3 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10);
const arNowMin = () => { const d = new Date(Date.now() - 3 * 3600_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

// ── Agotados ──

/**
 * Agotar un plato: deja de aparecer para pedir en el celular de los mozos y en la carta del QR. Lo
 * guarda el servidor del local (lo ven todos los equipos) y, si hay tienda online, la pausa ahí también.
 */
export async function toggleSoldOut(productId: string, on: boolean) {
  const { data } = await api.post('/gastro/sold-out', { productId, on });
  const storeId = localStorage.getItem(STORE_ID_KEY);
  if (storeId) setStorePaused(storeId, [productId], on).catch(() => toast('En la tienda online no se pudo marcar. Revisá internet.', { icon: '⚠️' }));
  toast.success(on ? `${data.name}: agotado` : `${data.name}: hay de nuevo`);
  return data.soldOut as string[];
}

export function SoldOutSheet({ soldOut, short = {}, restock = [], onClose, onChanged }: { soldOut: string[]; short?: Record<string, string>; restock?: { id: string; name: string; stock: number; minStock: number }[]; onClose: () => void; onChanged: () => void }) {
  const products = usePOSStore((s) => s.products);
  const categories = usePOSStore((s) => s.categories);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const menu = useMemo(() => {
    const cat = new Map(categories.map((c: any) => [c.id, c.name]));
    return products.filter((p: any) => p.isActive !== false && !NOT_MENU.includes(p.id) && !isSupply(cat.get(p.categoryId)));
  }, [products, categories]);
  const out = menu.filter((p: any) => soldOut.includes(p.id));
  const term = norm(q.trim());
  const found = term ? menu.filter((p: any) => !soldOut.includes(p.id) && norm(p.name).includes(term)).slice(0, 30) : [];
  const flip = async (p: any, on: boolean) => {
    setBusy(p.id);
    try { await toggleSoldOut(p.id, on); onChanged(); } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); }
  };
  const clearAll = async () => {
    setBusy('all');
    try {
      await api.post('/gastro/sold-out/clear');
      const storeId = localStorage.getItem(STORE_ID_KEY);
      if (storeId && out.length) setStorePaused(storeId, out.map((p: any) => p.id), false).catch(() => undefined);
      toast.success('Todo habilitado de nuevo');
      onChanged();
    } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); }
  };
  return (
    <Modal open onClose={onClose} title="Platos agotados" icon={Ban} size="mediano" cancelLabel="Listo"
      description="Lo agotado no se puede pedir desde el celular de los mozos ni desde el QR de la mesa.">
      <div className="space-y-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-slate-400" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="¿Qué se terminó? Buscalo" className="w-full h-12 pl-10 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[16px] outline-none focus:border-rose-500" />
        </div>
        {found.length > 0 && (
          <ul className="space-y-1.5">
            {found.map((p: any) => (
              <li key={p.id} className="flex items-center gap-2">
                <span className="flex-1 min-w-0 text-medio text-slate-900 dark:text-white truncate">{p.name}</span>
                <Button icon={Ban} variant="peligro" loading={busy === p.id} disabled={!!busy} onClick={() => flip(p, true)}>Agotar</Button>
              </li>
            ))}
          </ul>
        )}
        {term && !found.length && <p className="text-medio text-slate-500">No hay platos con ese nombre.</p>}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-medio font-bold text-slate-900 dark:text-white">Agotados ahora {out.length > 0 && <span className="font-normal text-slate-500">({out.length})</span>}</h3>
            {out.length > 1 && <Button size="normal" loading={busy === 'all'} disabled={!!busy} onClick={clearAll}>Hay de todo</Button>}
          </div>
          {!out.length && <p className="text-medio text-slate-500">Nada agotado.</p>}
          <ul className="space-y-1.5">
            {out.map((p: any) => (
              <li key={p.id} className="flex items-center gap-2 rounded-xl bg-red-50 dark:bg-red-950/30 px-3 py-2">
                <Ban className="size-4 text-red-600 shrink-0" />
                <span className="flex-1 min-w-0 text-medio font-semibold text-red-900 dark:text-red-200 truncate">{p.name}</span>
                <Button icon={Check} loading={busy === p.id} disabled={!!busy} onClick={() => flip(p, false)}>Hay de nuevo</Button>
              </li>
            ))}
          </ul>
        </div>
        {Object.keys(short).length > 0 && (
          <div>
            <h3 className="text-medio font-bold text-slate-900 dark:text-white mb-1">No alcanzan los ingredientes</h3>
            <p className="text-chico text-slate-500 mb-2">Según el stock. Si cargás la compra, vuelven solos.</p>
            <ul className="space-y-1.5">
              {menu.filter((p: any) => short[p.id] && !soldOut.includes(p.id)).map((p: any) => (
                <li key={p.id} className="flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-medio">
                  <span className="flex-1 min-w-0 font-semibold text-amber-950 dark:text-amber-100 truncate">{p.name}</span>
                  <span className="text-chico text-amber-800 dark:text-amber-200 shrink-0">{short[p.id]}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {restock.length > 0 && (
          <div>
            <h3 className="text-medio font-bold text-slate-900 dark:text-white mb-2">Para reponer</h3>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {restock.map((r) => (
                <li key={r.id} className="py-2 flex justify-between gap-2 text-medio">
                  <span className="truncate text-slate-800 dark:text-slate-100">{r.name}</span>
                  <span className={`tabular-nums shrink-0 ${r.stock <= 0 ? 'text-red-600 font-bold' : 'text-slate-500'}`}>quedan {qtyText(r.stock)} (mínimo {qtyText(r.minStock)})</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
const qtyText = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

// ── Aviso al mozo: la cocina terminó ──

/**
 * Cuando la cocina marca "Listo", suena y vibra el celular del mozo que atiende la mesa (y los
 * pedidos del QR, que no tienen mozo). En la caja no suena: ahí la mesa se pone verde.
 */
export function useReadyAlerts(orders: DiningOrder[] | undefined, isWaiter: boolean) {
  const me = useAuthStore((s) => s.user?.id);
  const last = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    if (!orders) return;
    const now = new Map(orders.map((o) => [o.id, o.ready || 0]));
    const prev = last.current;
    last.current = now;
    if (!prev || !isWaiter) return;
    const fresh = orders.filter((o) => (o.ready || 0) > (prev.get(o.id) || 0) && (o.userId === me || o.id.startsWith('qr-')));
    if (!fresh.length) return;
    kitchenBeep('new');
    navigator.vibrate?.([120, 80, 120, 80, 240]);
    toast.success(fresh.length === 1 ? `🔔 ${fresh[0].label}: está listo, llevalo` : `🔔 Listo para llevar: ${fresh.map((o) => o.label).join(', ')}`, { duration: 10000, id: 'ready' });
  }, [orders, isWaiter, me]);
}

// ── Reservas ──

/** La reserva que tiene una mesa ahora: desde 90 minutos antes hasta 30 después de la hora */
export function reservationNow(list: Reservation[] | undefined, tableId: string) {
  const m = arNowMin();
  return (list || []).find((r) => r.status === 'BOOKED' && r.tableId === tableId && r.date === arToday() && m >= r.time - 90 && m <= r.time + 30);
}

function waText(r: Reservation, kind: 'confirm' | 'remind') {
  const store = localStorage.getItem('gd_store_name') || '';
  const day = r.date === arToday() ? 'hoy' : r.date === arToday(1) ? 'mañana' : `el ${r.date.slice(8, 10)}/${r.date.slice(5, 7)}`;
  const who = `${r.guests} ${r.guests === 1 ? 'persona' : 'personas'}`;
  return kind === 'confirm'
    ? `¡Hola ${r.name}! Te confirmamos la reserva ${day} a las ${hhmm(r.time)} para ${who}${store ? ` en ${store}` : ''}. Si cambia algo, avisanos por acá.`
    : `¡Hola ${r.name}! Te esperamos ${day} a las ${hhmm(r.time)} para ${who}${store ? ` en ${store}` : ''}. ¿Siguen viniendo?`;
}
export const waReservation = (r: Reservation, kind: 'confirm' | 'remind') => `https://wa.me/${waPhone(r.phone || '')}?text=${encodeURIComponent(waText(r, kind))}`;

export function ReservationsSheet({ onClose, onSeated, busyTables }: { onClose: () => void; onSeated: (order: DiningOrder) => void; busyTables: string[] }) {
  const config = useGastroConfig((s) => s.config);
  const tables = config.areas.flatMap((a) => a.tables.map((t) => ({ ...t, area: a.name })));
  const [day, setDay] = useState(arToday());
  const [list, setList] = useState<Reservation[] | null>(null);
  const [editing, setEditing] = useState<Reservation | null>(null);
  const [seating, setSeating] = useState<Reservation | null>(null);
  const [busy, setBusy] = useState('');
  const load = async () => { try { setList((await api.get(`/gastro/reservations?date=${day}`)).data); } catch (err) { toast.error(errorText(err)); } };
  useEffect(() => { setList(null); load(); }, [day]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = async (r: Reservation, s: 'CANCELLED' | 'NOSHOW' | 'BOOKED') => {
    setBusy(r.id);
    try { await api.post(`/gastro/reservations/${r.id}/status`, { status: s }); await load(); } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); }
  };
  const seat = async (r: Reservation, tableId: string) => {
    setBusy(r.id);
    try {
      const { data } = await api.post(`/gastro/reservations/${r.id}/seat`, { tableId });
      toast.success(`${r.name} en ${data.label}`);
      setSeating(null);
      onSeated(data);
    } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); }
  };
  const tableName = (id: string | null) => { const t = tables.find((x) => x.id === id); return t ? (/^\d+$/.test(t.name) ? `Mesa ${t.name}` : t.name) : ''; };
  const active = (list || []).filter((r) => r.status === 'BOOKED');
  const done = (list || []).filter((r) => r.status !== 'BOOKED');
  const people = active.reduce((t, r) => t + r.guests, 0);
  const days = [{ id: arToday(), label: 'Hoy' }, { id: arToday(1), label: 'Mañana' }];

  return (
    <Modal open onClose={onClose} title="Reservas" icon={CalendarClock} size="grande" cancelLabel="Cerrar">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {days.map((d) => (
            <button key={d.id} onClick={() => setDay(d.id)} className={`h-11 px-4 rounded-xl text-medio font-semibold ${day === d.id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>{d.label}</button>
          ))}
          <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Otro día" className="h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-medio" />
          <Button icon={Plus} variant="principal" size="grande" className="ml-auto" onClick={() => setEditing({ id: newId(), name: '', phone: '', guests: 2, date: day, time: 21 * 60, tableId: null, notes: '', status: 'BOOKED', orderId: null } as Reservation)}>Nueva reserva</Button>
        </div>
        {list && <p className="text-medio text-slate-600 dark:text-slate-300">{active.length ? `${active.length} ${active.length === 1 ? 'reserva' : 'reservas'} · ${people} personas` : 'No hay reservas para este día.'}</p>}
        <ul className="space-y-2">
          {active.map((r) => (
            <li key={r.id} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap items-center gap-3">
              <span className="w-16 text-center"><span className="block text-[22px] font-extrabold tabular-nums text-slate-900 dark:text-white leading-none">{hhmm(r.time)}</span></span>
              <span className="min-w-0 flex-1">
                <span className="block text-medio font-bold text-slate-900 dark:text-white truncate">{r.name} <span className="font-normal text-slate-500 inline-flex items-center gap-0.5"><Users className="size-3.5" />{r.guests}</span></span>
                <span className="block text-chico text-slate-500 truncate">{[tableName(r.tableId) || 'Sin mesa elegida', r.phone, r.notes].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="flex flex-wrap gap-1.5 ml-auto">
                {r.phone && <a href={waReservation(r, day === arToday() ? 'remind' : 'confirm')} target="_blank" rel="noreferrer" aria-label={`WhatsApp a ${r.name}`} title="Mandarle un WhatsApp" className="size-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center"><MessageCircle className="size-5" /></a>}
                <IconButton icon={Pencil} label="Cambiar la reserva" variant="secundario" size="grande" onClick={() => setEditing(r)} />
                <IconButton icon={UserX} label="No vinieron" variant="secundario" size="grande" disabled={busy === r.id} onClick={() => status(r, 'NOSHOW')} />
                {day === arToday() && <Button icon={Check} variant="principal" size="grande" loading={busy === r.id} onClick={() => (r.tableId && !busyTables.includes(r.tableId) ? seat(r, r.tableId) : setSeating(r))}>Llegaron</Button>}
              </span>
            </li>
          ))}
        </ul>
        {done.length > 0 && (
          <details>
            <summary className="text-medio font-semibold text-slate-500 cursor-pointer py-1">Sentadas, canceladas y las que no vinieron ({done.length})</summary>
            <ul className="mt-2 space-y-1">
              {done.map((r) => (
                <li key={r.id} className="flex items-center gap-2 text-medio text-slate-600 dark:text-slate-300">
                  <span className="tabular-nums w-12">{hhmm(r.time)}</span><span className="flex-1 truncate">{r.name} · {r.guests}</span>
                  <span className="text-chico">{r.status === 'SEATED' ? `Se sentó${r.tableId ? ` en ${tableName(r.tableId)}` : ''}` : r.status === 'NOSHOW' ? 'No vino' : 'Cancelada'}</span>
                  {r.status !== 'SEATED' && <button className="text-chico underline" onClick={() => status(r, 'BOOKED')}>Volver a reservar</button>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {editing && <ReservationForm r={editing} tables={tables} onClose={() => setEditing(null)} onSaved={async (saved) => { setEditing(null); if (saved.date !== day) setDay(saved.date); else await load(); }} onCancelled={async () => { setEditing(null); await load(); }} />}
      {seating && (
        <Modal open onClose={() => setSeating(null)} title={`¿En qué mesa se sientan ${seating.name}?`} size="mediano" cancelLabel="Volver">
          {config.areas.map((a) => {
            const free = a.tables.filter((t) => !busyTables.includes(t.id));
            return free.length > 0 && (
              <div key={a.id} className="mb-4">
                {config.areas.length > 1 && <p className="text-chico font-semibold text-slate-500 mb-2">{a.name}</p>}
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {free.map((t) => <Button key={t.id} size="grande" disabled={!!busy} className="!px-1" onClick={() => seat(seating, t.id)}>{t.name}</Button>)}
                </div>
              </div>
            );
          })}
        </Modal>
      )}
    </Modal>
  );
}

function ReservationForm({ r, tables, onClose, onSaved, onCancelled }: { r: Reservation; tables: { id: string; name: string; area: string }[]; onClose: () => void; onSaved: (r: Reservation) => void; onCancelled: () => void }) {
  const [f, setF] = useState({ ...r, phone: r.phone || '', notes: r.notes || '' });
  const [time, setTime] = useState(hhmm(r.time));
  const [busy, setBusy] = useState(false);
  const isNew = !r.name;
  const minutes = (() => { const m = /^(\d{1,2}):(\d{2})$/.exec(time); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; })();
  const save = async () => {
    setBusy(true);
    try { onSaved((await api.post('/gastro/reservations', { ...f, time: minutes })).data); } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  const cancel = async () => {
    if (!window.confirm(`¿Cancelar la reserva de ${r.name}?`)) return;
    setBusy(true);
    try { await api.post(`/gastro/reservations/${r.id}/status`, { status: 'CANCELLED' }); onCancelled(); } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={isNew ? 'Nueva reserva' : `Reserva de ${r.name}`} icon={CalendarClock} size="chico"
      confirmLabel="Guardar" confirmLoading={busy} confirmDisabled={!f.name.trim() || !(minutes >= 0 && minutes < 1440) || !f.date} onConfirm={save} cancelLabel="Volver">
      <div className="space-y-3">
        <Field label="Nombre"><Input autoFocus={isNew} value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Día" className="col-span-2"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Hora"><Input type="time" value={time} step={900} onChange={(e) => setTime(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Personas"><Input inputMode="numeric" value={String(f.guests || '')} onChange={(e) => setF({ ...f, guests: Math.min(99, Number(e.target.value.replace(/\D/g, '')) || 0) })} /></Field>
          <Field label="Mesa" className="col-span-2" optional>
            <Select value={f.tableId || ''} onChange={(e) => setF({ ...f, tableId: e.target.value || null })}>
              <option value="">La elijo cuando lleguen</option>
              {tables.map((t) => <option key={t.id} value={t.id}>{/^\d+$/.test(t.name) ? `Mesa ${t.name}` : t.name}{tables.some((x) => x.area !== t.area) ? ` (${t.area})` : ''}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="WhatsApp" optional><Input inputMode="tel" value={f.phone} placeholder="221 555-1234" onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Aclaración" optional><Input value={f.notes} maxLength={300} placeholder="Ej.: cumpleaños, silla para bebé" onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        {!isNew && <button type="button" onClick={cancel} disabled={busy} className="h-11 text-medio font-semibold text-red-600 inline-flex items-center gap-1.5"><X className="size-4" /> Cancelar la reserva</button>}
      </div>
    </Modal>
  );
}
