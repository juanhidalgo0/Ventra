import { collection, doc, query, where, orderBy, limit, onSnapshot, addDoc, updateDoc, deleteDoc, setDoc, getDoc, getDocs, writeBatch, deleteField, serverTimestamp, Timestamp } from 'firebase/firestore';
import { getVentraDb, ensureVentraSession, sessionProStaffId } from './ventraFirebase';
import { IS_DEMO_BUILD } from '../demo/flag';
import { publicStoreUrl, RESERVED_SLUGS } from '../utils/storeLinks';
import { claimStore } from './onlineStore';
import { startAtMs, dayLabel, hhmm, localNow, clientKeyOf, aggregateClient, addDays, occupies, phoneKeyOf, nameKeyOf, waPhone, clashIds, withWho, isDeskKey, dueOf, prizePatch, PAY_METHODS, type AgendaHold, type BookingChannel, type AgendaConfig, type AgendaService, type AgendaStaff, type Booking, type BookingStatus, type BookingPayment, type AgendaClient, type StaffPrivate, type WashStage } from './agendaCore';
import type { DayHours } from './onlineStore';

export * from './agendaCore';
import { closingId, type CashClosing } from './agendaCash';

/**
 * Agenda de turnos de la tienda online (planes Tienda y Full).
 * La configuración va en ventra_stores/{id}.agenda (pública, sin datos de clientes) y los
 * turnos en ventra_stores/{id}/bookings (solo el dueño). Los clientes reservan por la
 * función agendaBook, que evita superposiciones. Ver firebase/functions/agenda.js.
 * Horario de Argentina (UTC-3): las horas se guardan como minutos del día.
 */

/**
 * Si Ventra ya manda recordatorios automáticos por WhatsApp: lo marca la nube (whatsapp.js) cuando
 * el número de Ventra está configurado. Hasta entonces la opción se muestra como "Muy pronto".
 * En la demo se muestra activa, para que se vea cómo funciona.
 */
export async function waRemindersAvailable(): Promise<boolean> {
  if (IS_DEMO_BUILD) return true;
  try {
    const snap = await getDoc(doc(getVentraDb(), 'ventra_desktop', 'whatsapp'));
    return !!(snap.exists() && snap.data().reminders);
  } catch {
    return false;
  }
}

/**
 * Avisos automáticos por WhatsApp, pagados por uso: la cuenta y el cobro los lleva la nube
 * (firebase/functions/reminder-quota.js, función ventraWaUsage).
 */
export interface WaUsage {
  enabled: boolean;
  /** Este mes: cuántos salieron y cuánta plata */
  used: number; amount: number;
  /** Tope por mes que eligió el dueño */
  cap: number;
  /** Lo que todavía no se cobró (negativo = a favor) */
  balance: number;
  overdue: boolean;
  /** Pesos por aviso */
  price: number;
  caps: number[]; defaultCap: number;
  /** Por qué no lo puede prender ("" = puede) */
  whyNot: string;
  /** Se suma solo a la suscripción de Mercado Pago; si no, se paga con un link */
  byDebit: boolean;
  planAmount: number | null;
  paidUntil: string | null;
}

let demoUsage: WaUsage = {
  enabled: true, used: 37, amount: 3700, cap: 15000, balance: 3700, overdue: false, price: 100,
  caps: [5000, 10000, 15000, 20000, 30000, 50000], defaultCap: 15000, whyNot: '', byDebit: true, planAmount: 19900, paidUntil: new Date(Date.now() + 12 * 864e5).toISOString(),
};

async function waUsageCall(body: object): Promise<any> {
  const user = await ensureVentraSession();
  const res = await fetch('https://us-central1-ventra-9cba5.cloudfunctions.net/ventraWaUsage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo completar. Probá de nuevo.');
  return data;
}

export async function waUsage(action: 'status' | 'enable' | 'disable' = 'status', cap?: number): Promise<WaUsage> {
  if (IS_DEMO_BUILD) {
    if (action !== 'status') demoUsage = { ...demoUsage, enabled: action === 'enable', cap: cap || demoUsage.cap };
    return demoUsage;
  }
  return waUsageCall({ action, cap });
}

/** Link para pagar el saldo (cuentas sin débito automático). */
export async function payWaUsage(): Promise<string> {
  return (await waUsageCall({ action: 'pay' })).initPoint;
}

const bookingsCol = (storeId: string) => collection(getVentraDb(), 'ventra_stores', storeId, 'bookings');
const clientsCol = (storeId: string) => collection(getVentraDb(), 'ventra_stores', storeId, 'agenda_clients');
const docsOf = (snap: any): Booking[] => snap.docs.map((d: any) => ({ id: d.id, ...(d.data() as any) }));
/**
 * Profesional con usuario propio: la nube solo le deja leer sus turnos y los bloqueos de todo el
 * local, así que cada consulta tiene que pedir eso (si no, Firestore rechaza la consulta entera).
 */
const scoped = () => { const id = sessionProStaffId(); return id && !isDeskKey(id) ? [where('staffId', 'in', [id, 'ALL'])] : []; };

/** Permisos y forma de cobro de cada profesional (privado). Con staffId, solo ese (lo que lee el profesional). */
export function subscribeStaffPrivate(storeId: string, staffId: string | null, onChange: (map: Record<string, StaffPrivate>) => void) {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  ensureVentraSession().then(() => {
    if (cancelled) return;
    const col = collection(getVentraDb(), 'ventra_stores', storeId, 'agenda_staff');
    unsub = staffId
      ? onSnapshot(doc(col, staffId), (d) => onChange(d.exists() ? { [d.id]: d.data() as StaffPrivate } : {}), () => onChange({}))
      : onSnapshot(col, (snap) => onChange(Object.fromEntries(snap.docs.map((d) => [d.id, d.data() as StaffPrivate]))), () => onChange({}));
  }).catch(() => onChange({}));
  return () => { cancelled = true; unsub?.(); };
}

export async function saveStaffPrivate(storeId: string, staffId: string, data: StaffPrivate) {
  await ensureVentraSession();
  await setDoc(doc(getVentraDb(), 'ventra_stores', storeId, 'agenda_staff', staffId), { ...data, updatedAt: serverTimestamp() }, { merge: true });
}

/** El profesional cambia su propio horario (si el dueño se lo permite): lo guarda la nube en la página de turnos */
export async function saveMyHours(hours: DayHours[]) {
  const user = await ensureVentraSession();
  const res = await fetch('https://us-central1-ventra-9cba5.cloudfunctions.net/agendaProEdit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ hours }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo guardar tu horario');
}

/** La meta del mes del profesional que entró (0 = sin meta) */
export async function saveMyGoal(goal: number) {
  const user = await ensureVentraSession();
  const res = await fetch('https://us-central1-ventra-9cba5.cloudfunctions.net/agendaProEdit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ goal }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo guardar tu meta');
}

/** Le manda al dueño, a su propio email, uno de los avisos que reciben sus clientes. Devuelve a qué dirección salió. */
export async function sendTestEmail(storeId: string): Promise<string> {
  const user = await ensureVentraSession();
  const res = await fetch('https://us-central1-ventra-9cba5.cloudfunctions.net/agendaTestEmail', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ storeId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo mandar la prueba');
  return data.email;
}

/** Bot de turnos por WhatsApp desde el número del comercio (firebase/functions/agenda-bot.js) */
export interface WaBotBilling { price: number; amount: number; paid: boolean; gift: boolean; paidUntil: number | null; renews: boolean; cancelled: boolean; pendingUrl: string | null }
export interface WaBot { allowed: boolean; connected: boolean; lost: boolean; released?: boolean; enabled: boolean; display: string; billing?: WaBotBilling }
async function botCall(storeId: string, body: Record<string, unknown>) {
  const user = await ensureVentraSession();
  const res = await fetch('https://us-central1-ventra-9cba5.cloudfunctions.net/agendaBot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ storeId, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo completar');
  return data;
}
export const waBotStatus = (storeId: string): Promise<WaBot> => botCall(storeId, { action: 'status' });
export const waBotConnect = async (storeId: string): Promise<string> => (await botCall(storeId, { action: 'connect' })).url;
export const waBotToggle = (storeId: string, enabled: boolean): Promise<WaBot> => botCall(storeId, { action: 'toggle', enabled });
/** Contratar el bot (extra mensual aparte del plan): devuelve el link de pago de Mercado Pago */
export const waBotBuy = async (storeId: string): Promise<string> => (await botCall(storeId, { action: 'buy' })).initPoint;
export const waBotCancel = (storeId: string): Promise<WaBot> => botCall(storeId, { action: 'cancel' });

/** Días libres o vacaciones: un bloqueo de día entero por cada día (hasta 62) */
export async function createDaysOff(storeId: string, b: { fromKey: string; toKey: string; staffId: string; staffName?: string; reason?: string }) {
  await ensureVentraSession();
  const batch = writeBatch(getVentraDb());
  let n = 0;
  for (let k = b.fromKey; k <= b.toKey && n < 62; k = addDays(k, 1), n++) {
    batch.set(doc(bookingsCol(storeId)), {
      kind: 'block', dateKey: k, startMin: 0, endMin: 24 * 60, startAt: Timestamp.fromMillis(startAtMs(k, 0)),
      staffId: b.staffId, staffName: b.staffName || '', reason: (b.reason || '').trim(), status: 'BLOCK', source: 'manual', createdAt: serverTimestamp(),
    });
  }
  await batch.commit();
  return n;
}

/** Turnos y bloqueos entre dos días (inclusive), en vivo. */
export function subscribeBookings(storeId: string, fromKey: string, toKey: string, onChange: (list: Booking[]) => void, onError?: (e: Error) => void) {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  claimStore(storeId).then(() => {
    if (cancelled) return;
    const q = query(bookingsCol(storeId), ...scoped(), where('dateKey', '>=', fromKey), where('dateKey', '<=', toKey), orderBy('dateKey'));
    unsub = onSnapshot(q, (snap) => {
      onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).sort((a: Booking, b: Booking) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin));
    }, (err) => { console.warn('[Agenda] Error escuchando turnos:', err.message); onError?.(err); });
  }).catch((err) => onError?.(err));
  return () => { cancelled = true; unsub?.(); };
}

/** Horarios que un cliente tiene apartados mientras completa sus datos en la página, en vivo (vencidos incluidos: filtrar con holdLive) */
export function subscribeHolds(storeId: string, fromKey: string, toKey: string, onChange: (list: AgendaHold[]) => void) {
  if (IS_DEMO_BUILD) { onChange([]); return () => {}; }
  let unsub: (() => void) | null = null;
  let cancelled = false;
  claimStore(storeId).then(() => {
    if (cancelled) return;
    const q = query(collection(getVentraDb(), 'ventra_stores', storeId, 'agenda_holds'), ...scoped(), where('dateKey', '>=', fromKey), where('dateKey', '<=', toKey));
    unsub = onSnapshot(q, (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))), () => onChange([]));
  }).catch(() => onChange([]));
  return () => { cancelled = true; unsub?.(); };
}

function code(n = 4) {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint32Array(n));
  let s = ''; for (let i = 0; i < n; i++) s += a[r[i] % a.length];
  return s;
}

/** Turno cargado por el comercio (alguien que llamó o vino al local). */
export async function createManualBooking(storeId: string, b: {
  dateKey: string; startMin: number; service: AgendaService; staff: AgendaStaff;
  customerName: string; customerPhone?: string; customerNote?: string;
  /** Opcional: le llegan la confirmación y el recordatorio por email (agenda-emails.js) */
  customerEmail?: string;
  /** Turno fijo: todos los de la serie comparten este id (ver createSeries) */
  seriesId?: string;
  /** Sin email de "turno confirmado" (los turnos de una serie después del primero) */
  quiet?: boolean;
  /** Canchas y lavaderos: vehículo, extras, estado en el playón */
  more?: Partial<Pick<Booking, 'sizeId' | 'sizeName' | 'extras' | 'vehicle' | 'stage' | 'stageAt' | 'walkIn'>>;
  /** Cómo llegó (lo elige el comercio) y si es la primera vez que viene */
  channel?: BookingChannel | null;
  firstTime?: boolean;
  /** Usa el premio de su tarjeta de turnos: qué descuento (100 = gratis) */
  prize?: number;
}) {
  await ensureVentraSession();
  const dur = Math.max(5, Number(b.service.durationMin) || 30);
  const phone = (b.customerPhone || '').trim();
  const email = (b.customerEmail || '').trim().toLowerCase();
  const data = {
    kind: 'booking' as const,
    dateKey: b.dateKey, startMin: b.startMin, endMin: b.startMin + dur,
    startAt: Timestamp.fromMillis(startAtMs(b.dateKey, b.startMin)),
    staffId: b.staff.id, staffName: b.staff.name,
    serviceId: b.service.id, serviceName: b.service.name, durationMin: dur, price: Number(b.service.price) || 0,
    customerName: b.customerName.trim(), customerNameKey: nameKeyOf(b.customerName), customerPhone: phone, customerPhoneKey: phoneKeyOf(phone), customerNote: (b.customerNote || '').trim(),
    code: code(), shortCode: code(8), status: 'CONFIRMED' as const, source: 'manual' as const,
    ...(b.seriesId ? { seriesId: b.seriesId } : {}),
    ...(b.channel ? { channel: b.channel } : {}),
    // En un turno fijo, "primera vez" es solo el primero
    ...(b.firstTime && !b.quiet ? { firstTime: true } : {}),
    ...Object.fromEntries(Object.entries(b.more || {}).filter(([, v]) => v !== undefined && v !== null)),
    ...(b.prize ? prizePatch(b.service.price, b.prize) : {}),
    ...(/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email) ? { customerEmail: email, ...(b.quiet ? { emails: { confirmed: true } } : {}) } : {}),
  };
  const ref = await addDoc(bookingsCol(storeId), { ...data, createdAt: serverTimestamp() });
  refreshClientOf(storeId, data as any);
  return ref;
}

/**
 * Turno fijo (el cliente que viene "todos los martes a las 18"): la fecha elegida y las siguientes cada
 * `everyWeeks` semanas, `times` veces en total. Las fechas en las que ese horario ya está ocupado (otro turno
 * o un bloqueo) no se cargan y se devuelven para avisarle al comercio.
 */
export function seriesDates(b: { dateKey: string; startMin: number; service: AgendaService; staff: AgendaStaff }, everyWeeks: number, times: number, existing: Booking[], agenda: AgendaConfig) {
  const dur = Math.max(5, Number(b.service.durationMin) || 30);
  const buf = Math.max(0, Number(agenda.bufferMin) || 0);
  const ok: string[] = [], taken: string[] = [];
  for (let i = 0; i < times; i++) {
    const day = addDays(b.dateKey, i * 7 * everyWeeks);
    const clash = existing.some((x) => x.dateKey === day && occupies(x) && (x.staffId === 'ALL' || clashIds(agenda, b.staff.id).includes(x.staffId)) && b.startMin < x.endMin + buf && x.startMin < b.startMin + dur + buf);
    (i === 0 || !clash ? ok : taken).push(day);
  }
  return { ok, taken };
}

export async function createSeries(storeId: string, b: Parameters<typeof createManualBooking>[1], days: string[]) {
  const seriesId = `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // Un solo email de confirmación: el del primer turno (los demás le llegan con el recordatorio)
  for (const [i, dateKey] of days.entries()) await createManualBooking(storeId, { ...b, dateKey, seriesId, quiet: i > 0, prize: i ? undefined : b.prize });
  return seriesId;
}

/** Turnos de la misma serie desde un día (sin contar uno), que todavía están por venir. */
export async function seriesUpcoming(storeId: string, seriesId: string, fromKey: string, exceptId?: string): Promise<Booking[]> {
  await ensureVentraSession();
  const snap = await getDocs(query(bookingsCol(storeId), ...scoped(), where('seriesId', '==', seriesId)));
  return docsOf(snap).filter((x) => x.id !== exceptId && x.dateKey >= fromKey && (x.status === 'CONFIRMED' || x.status === 'PENDING')).sort((x, y) => x.dateKey.localeCompare(y.dateKey));
}

export async function cancelBookings(storeId: string, list: Booking[]) {
  await ensureVentraSession();
  const batch = writeBatch(getVentraDb());
  list.forEach((x) => batch.update(doc(bookingsCol(storeId), x.id), { status: 'CANCELLED', cancelledBy: 'owner', statusAt: serverTimestamp() }));
  await batch.commit();
  if (list[0]) refreshClientOf(storeId, { ...list[0], status: 'CANCELLED' });
}

/** Horario bloqueado (almuerzo, un día libre). staffId 'ALL' = todo el local. */
export async function createBlock(storeId: string, b: { dateKey: string; startMin: number; endMin: number; staffId: string; staffName?: string; reason?: string }) {
  await ensureVentraSession();
  return addDoc(bookingsCol(storeId), {
    kind: 'block', status: 'BLOCK',
    dateKey: b.dateKey, startMin: b.startMin, endMin: b.endMin,
    startAt: Timestamp.fromMillis(startAtMs(b.dateKey, b.startMin)),
    staffId: b.staffId, staffName: b.staffName || '', reason: (b.reason || '').trim(),
    source: 'manual', createdAt: serverTimestamp(),
  });
}

/**
 * Cambia el estado de un turno desde la app. Cancelarlo lo marca como cancelado por el comercio (no por el cliente) y,
 * si pagó online, queda para devolver: lo canceló el comercio, así que la seña también se devuelve.
 * Volver a dar un turno cancelado borra quién lo canceló y lo que había que devolver.
 */
export async function setBookingStatus(storeId: string, id: string, status: BookingStatus, booking?: Booking) {
  await ensureVentraSession();
  const del = deleteField();
  const patch: Record<string, any> = { status, statusAt: serverTimestamp() };
  if (status === 'CANCELLED') {
    patch.cancelledBy = 'owner';
    patch.cancelVia = del;
    if (booking?.deposit?.status === 'paid') patch['deposit.refundNeeded'] = true;
  } else if (booking && (booking.status === 'CANCELLED' || booking.cancelledBy)) {
    Object.assign(patch, revivePatch(booking));
  }
  await updateDoc(doc(bookingsCol(storeId), id), patch);
  if (booking) refreshClientOf(storeId, { ...booking, status });
}

/** Un turno cancelado que vuelve a estar en pie: ya no lo canceló nadie ni hay nada que devolver */
function revivePatch(b: Booking): Record<string, any> {
  const del = deleteField();
  return { cancelledBy: del, cancelVia: del, ...(b.deposit ? { 'deposit.refundNeeded': del } : {}) };
}

/**
 * Mueve un turno a otro día, horario o profesional. Si estaba "no vino" o cancelado, vuelve a
 * quedar confirmado. La función ventraBookingWritten libera el horario viejo y ocupa el nuevo.
 */
export async function rescheduleBooking(storeId: string, b: Booking, to: { dateKey: string; startMin: number; staff: AgendaStaff; price?: number }) {
  await ensureVentraSession();
  const dur = Math.max(5, (b.endMin - b.startMin) || Number(b.durationMin) || 30);
  const status = b.status === 'PENDING' ? 'PENDING' : 'CONFIRMED';
  const revived = b.status === 'CANCELLED' || b.status === 'NO_SHOW' || !!b.cancelledBy ? revivePatch(b) : {};
  const patch = {
    dateKey: to.dateKey, startMin: to.startMin, endMin: to.startMin + dur,
    startAt: Timestamp.fromMillis(startAtMs(to.dateKey, to.startMin)),
    staffId: to.staff.id, staffName: to.staff.name, status, ...(to.price != null ? { price: to.price } : {}),
    movedFrom: { dateKey: b.dateKey, startMin: b.startMin }, movedBy: 'owner', movedAt: serverTimestamp(), statusAt: serverTimestamp(),
  };
  // El recordatorio automático (WhatsApp y email) vuelve a salir para el horario nuevo
  const del = deleteField();
  await updateDoc(doc(bookingsCol(storeId), b.id), { ...patch, ...revived, remindedAt: del, reminder: del, emailRemindedAt: del, emailReminder: del, clientConfirmedAt: del });
  refreshClientOf(storeId, { ...b, ...patch } as any);
  return { ...b, ...patch } as Booking;
}

/** Lavadero: en qué anda el auto. null = volvió a "por llegar". */
export async function setWashStage(storeId: string, id: string, stage: WashStage | null) {
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), id), stage ? { stage, stageAt: Date.now() } : { stage: deleteField(), stageAt: deleteField() });
}

/** Llegó el cliente (false: se tocó por error) */
export async function setArrived(storeId: string, id: string, on: boolean) {
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), id), { arrivedAt: on ? Date.now() : deleteField() });
}

/** Atendido: lo que falta del servicio queda cobrado, sin otro paso (en efectivo; el medio se corrige después) */
export async function attendBooking(storeId: string, b: Booking) {
  const due = dueOf(b);
  return due > 0 ? chargeBooking(storeId, b, { method: PAY_METHODS[0], amount: due }) : setBookingStatus(storeId, b.id, 'DONE', b);
}

/** Corrige el medio o el monto de un cobro: sigue contando el día en que se cobró */
export async function changePayment(storeId: string, b: Booking, p: { method: string; amount: number; /** Sin este dato, la propina queda como estaba */ tip?: number; tipCash?: 'staff' | 'till' }) {
  await ensureVentraSession();
  const amount = Math.max(0, Number(p.amount) || 0);
  await updateDoc(doc(bookingsCol(storeId), b.id), { 'payment.method': p.method, 'payment.amount': amount,
    ...(p.tip === undefined ? {} : p.tip > 0 ? { 'payment.tip': Math.round(p.tip), 'payment.tipCash': p.tipCash || 'staff' } : { 'payment.tip': deleteField(), 'payment.tipCash': deleteField() }) });
  refreshClientOf(storeId, { ...b, payment: { ...b.payment, method: p.method, amount } });
}

/** El dueño le perdona las faltas que tiene hasta hoy: deja de pedirle seña */
export async function forgiveNoShows(storeId: string, client: AgendaClient) {
  await ensureVentraSession();
  await setDoc(doc(clientsCol(storeId), client.key), { noShowForgiven: client.noShows || 0, key: client.key }, { merge: true });
}

/** Se le avisó que su turno se suspende por lluvia */
export async function markRain(storeId: string, id: string) {
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), id), { rainAt: serverTimestamp() });
}

/** Cobra el turno: queda como atendido con el medio y el monto (con caja, lo hace la venta del POS). */
export async function chargeBooking(storeId: string, b: Booking, payment: { method: string; amount: number; tip?: number; tipCash?: 'staff' | 'till' }, /** Cuándo entró la plata, si no es ahora (cierre de ayer) */ at?: Date) {
  await ensureVentraSession();
  const p: BookingPayment = { method: payment.method, amount: Math.max(0, Number(payment.amount) || 0), ...(payment.tip && payment.tip > 0 ? { tip: Math.round(payment.tip), tipCash: payment.tipCash || 'staff' } : {}) };
  await updateDoc(doc(bookingsCol(storeId), b.id), { status: 'DONE', statusAt: serverTimestamp(), payment: { ...p, at: at || serverTimestamp() } });
  refreshClientOf(storeId, { ...b, status: 'DONE', payment: p });
}

/** Premio de la tarjeta de turnos: el turno queda gratis o rebajado, o vuelve a su precio */
export async function applyPrize(storeId: string, b: Booking, percent: number) {
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), b.id), prizePatch(b.price, percent));
}
export async function removePrize(storeId: string, b: Booking) {
  if (!b.loyalty) return;
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), b.id), { price: b.loyalty.full, loyalty: deleteField() });
}

/** Se le pidió la reseña por WhatsApp: con emails.review no se la vuelve a pedir el email. La ficha la anota la nube */
export async function markReviewAsked(storeId: string, b: Booking) {
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), b.id), { reviewWaAt: Date.now(), 'emails.review': Date.now() });
}

/** Punto de regalo en la tarjeta del cliente (uno por turno atendido) */
export async function setBonus(storeId: string, b: Booking, on: boolean) {
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), b.id), { bonus: on ? 1 : deleteField() });
}

/** Deshace un cobro cargado por error (el turno sigue como atendido). */
export async function unchargeBooking(storeId: string, b: Booking) {
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), b.id), { payment: deleteField() });
  refreshClientOf(storeId, { ...b, payment: undefined });
}

// ─── Clientes de la agenda ───
// El resumen de cada cliente lo mantiene la función ventraBookingWritten (también para las
// reservas online). La app lo recalcula además después de sus propios cambios, así se ve al
// instante y funciona aunque la función todavía no esté actualizada.

/** Turnos de un cliente (todos, de cualquier fecha). */
export async function fetchClientBookings(storeId: string, key: string, sampleName?: string): Promise<Booking[]> {
  // Sin teléfono: por la clave del nombre ("Ana Pérez" y "ana perez" son la misma) y, para los turnos de antes
  // de customerNameKey, por el nombre tal cual
  const qs = key.startsWith('p')
    ? [query(bookingsCol(storeId), where('customerPhoneKey', '==', key.slice(1)))]
    : [query(bookingsCol(storeId), where('customerNameKey', '==', key.slice(2))), query(bookingsCol(storeId), where('customerName', '==', sampleName || ''))];
  const byId = new Map<string, Booking>();
  for (const snap of await Promise.all(qs.map((q) => getDocs(q)))) for (const b of docsOf(snap)) byId.set(b.id, b);
  const list = [...byId.values()].filter((b) => clientKeyOf(b) === key);
  return list.sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.startMin - a.startMin);
}

async function refreshClient(storeId: string, key: string, sample?: Partial<Booking>) {
  const list = await fetchClientBookings(storeId, key, sample?.customerName);
  const agg = aggregateClient(list, localNow().dateKey);
  if (agg) await setDoc(doc(clientsCol(storeId), key), { ...agg, key, updatedAt: serverTimestamp() }, { merge: true });
}

function refreshClientOf(storeId: string, b: Partial<Booking>) {
  // Los clientes son del dueño: para los turnos de un profesional los actualiza la nube (ventraBookingWritten)
  if (sessionProStaffId()) return;
  const key = clientKeyOf(b);
  if (key) refreshClient(storeId, key, b).catch((err) => console.warn('[Agenda] No se pudo actualizar el cliente', err?.message));
}

/** Clientes de la agenda, en vivo. */
export function subscribeClients(storeId: string, onChange: (list: AgendaClient[]) => void, onError?: (e: Error) => void) {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  claimStore(storeId).then(() => {
    if (cancelled) return;
    unsub = onSnapshot(clientsCol(storeId), (snap) => {
      onChange(snap.docs.map((d) => ({ key: d.id, ...(d.data() as any) })));
    }, (err) => { console.warn('[Agenda] Error escuchando clientes:', err.message); onError?.(err); });
  }).catch((err) => onError?.(err));
  return () => { cancelled = true; unsub?.(); };
}

export async function saveClientNote(storeId: string, client: AgendaClient, note: string) {
  await ensureVentraSession();
  await setDoc(doc(clientsCol(storeId), client.key), { note: note.trim().slice(0, 1000), key: client.key, updatedAt: serverTimestamp() }, { merge: true });
}

/**
 * Arma los clientes con todos los turnos guardados. Una sola vez por comercio: la lista
 * de clientes nació después que la agenda, y los turnos viejos no tenían resumen.
 */
export async function rebuildClients(storeId: string): Promise<number> {
  await claimStore(storeId);
  const all = docsOf(await getDocs(bookingsCol(storeId)));
  const groups = new Map<string, Booking[]>();
  for (const b of all) {
    const k = clientKeyOf(b);
    if (k) groups.set(k, [...(groups.get(k) || []), b]);
  }
  const today = localNow().dateKey;
  const entries = [...groups];
  for (let i = 0; i < entries.length; i += 400) {
    const batch = writeBatch(getVentraDb());
    for (const [k, list] of entries.slice(i, i + 400)) {
      const agg = aggregateClient(list, today);
      if (agg) batch.set(doc(clientsCol(storeId), k), { ...agg, key: k, updatedAt: serverTimestamp() }, { merge: true });
    }
    await batch.commit();
  }
  return entries.length;
}

/** Si el comercio ya tiene algún turno (para "Primeros pasos"): lee un solo documento. */
export async function hasAnyBooking(storeId: string): Promise<boolean> {
  await claimStore(storeId);
  const snap = await getDocs(query(bookingsCol(storeId), where('kind', '==', 'booking'), limit(1)));
  return !snap.empty;
}

/** Un turno por su id (para abrirlo desde un aviso). null si no existe. */
export async function fetchBooking(storeId: string, id: string): Promise<Booking | null> {
  await claimStore(storeId);
  const snap = await getDoc(doc(bookingsCol(storeId), id));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as any) } as Booking) : null;
}

/** Turnos por confirmar de hoy en adelante, en vivo (para el aviso de la agenda, aunque estén lejos del día que se mira). */
export function subscribePending(storeId: string, onChange: (list: Booking[]) => void) {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  claimStore(storeId).then(() => {
    if (cancelled) return;
    unsub = onSnapshot(query(bookingsCol(storeId), ...scoped(), where('status', '==', 'PENDING')), (snap) => {
      const today = localNow().dateKey;
      onChange(docsOf(snap).filter((b) => b.dateKey >= today).sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin));
    }, (err) => console.warn('[Agenda] Error escuchando los turnos por confirmar:', err.message));
  }).catch(() => {});
  return () => { cancelled = true; unsub?.(); };
}

/**
 * Turnos con plata que entró entre dos momentos (ms), en vivo: cobrados (payment.at) o pagados online (deposit.paidAt).
 * Para los cobros del período: cuentan el día que entró la plata, no el día del turno (así cuadra con Mercado Pago).
 */
export function subscribePaidBetween(storeId: string, fromMs: number, toMs: number, onChange: (list: Booking[]) => void, onError?: (e: Error) => void, /** Solo los de un profesional (lo único que la nube le deja leer a él) */ staffId?: string) {
  const unsubs: (() => void)[] = [];
  let cancelled = false;
  const parts: Record<string, Booking[] | null> = { payment: null, deposit: null };
  const emit = () => {
    if (parts.payment === null || parts.deposit === null) return;
    const byId = new Map<string, Booking>();
    for (const b of [...parts.payment, ...parts.deposit]) byId.set(b.id, b);
    onChange([...byId.values()]);
  };
  claimStore(storeId).then(() => {
    if (cancelled) return;
    const from = Timestamp.fromMillis(fromMs), to = Timestamp.fromMillis(toMs);
    for (const [k, field] of [['payment', 'payment.at'], ['deposit', 'deposit.paidAt']] as const) {
      unsubs.push(onSnapshot(query(bookingsCol(storeId), ...(staffId ? [where('staffId', '==', staffId)] : []), where(field, '>=', from), where(field, '<', to)),
        (snap) => { parts[k] = docsOf(snap); emit(); },
        (err) => { console.warn('[Agenda] Error escuchando cobros:', err.message); onError?.(err); }));
    }
  }).catch((err) => onError?.(err));
  return () => { cancelled = true; unsubs.forEach((u) => u()); };
}

const closingsCol = (storeId: string) => collection(getVentraDb(), 'ventra_stores', storeId, 'agenda_closings');

/** Cierres de caja de un día, en vivo: todos (dueño) o los de un profesional */
export function subscribeCashClosings(storeId: string, dateKey: string, onChange: (list: CashClosing[]) => void, onError?: (e: Error) => void, staffId?: string) {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  ensureVentraSession().then(() => {
    if (cancelled) return;
    unsub = onSnapshot(query(closingsCol(storeId), where('dateKey', '==', dateKey), ...(staffId ? [where('staffId', '==', staffId)] : [])),
      (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))),
      (err) => { console.warn('[Agenda] Error escuchando cierres:', err.message); onError?.(err); });
  }).catch((err) => onError?.(err));
  return () => { cancelled = true; unsub?.(); };
}

/** Cierra la caja de un profesional ese día. Él no la puede volver a tocar (firestore.rules): la reabre el dueño. */
export async function saveCashClosing(storeId: string, c: Omit<CashClosing, 'id' | 'closedAt'>) {
  await ensureVentraSession();
  await setDoc(doc(closingsCol(storeId), closingId(c.dateKey, c.staffId)), { ...c, closedAt: serverTimestamp() });
}
export async function deleteCashClosing(storeId: string, c: CashClosing) {
  await ensureVentraSession();
  await deleteDoc(doc(closingsCol(storeId), c.id));
}

/** Turnos entre dos días (inclusive), una sola lectura: para los cobros del período. */
export async function fetchBookingsRange(storeId: string, fromKey: string, toKey: string): Promise<Booking[]> {
  await claimStore(storeId);
  const q = query(bookingsCol(storeId), ...scoped(), where('dateKey', '>=', fromKey), where('dateKey', '<=', toKey), orderBy('dateKey'));
  return docsOf(await getDocs(q)).sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
}

/** Los turnos de una patente, del más nuevo al más viejo (lavadero: "ya vino 4 veces"). */
export async function bookingsByPlate(storeId: string, plate: string): Promise<Booking[]> {
  await ensureVentraSession();
  const snap = await getDocs(query(bookingsCol(storeId), ...scoped(), where('vehicle.plate', '==', plate), limit(60)));
  return docsOf(snap).sort((x, y) => (y.dateKey + String(y.startMin).padStart(4, '0')).localeCompare(x.dateKey + String(x.startMin).padStart(4, '0')));
}

export async function deleteBooking(storeId: string, id: string) {
  await ensureVentraSession();
  await deleteDoc(doc(bookingsCol(storeId), id));
}

// Números argentinos en cualquier formato (0, 15, +54 9…): ver waPhone en agendaCore
const waDigits = (phone: string) => waPhone(phone);

/** Marca que ya se le mandó el recordatorio por WhatsApp (para la lista de recordatorios de mañana). */
export async function markReminded(storeId: string, id: string) {
  await ensureVentraSession();
  await updateDoc(doc(bookingsCol(storeId), id), { remindedAt: serverTimestamp() });
}

/** Link del turno para el cliente: lo ve y lo puede cancelar (función agendaManage). */
export const bookingManageUrl = (b: Booking, slug?: string | null) =>
  !slug || !b.id || !b.code ? ''
    // El corto (ventra.store/<comercio>/turno/<código>) si el turno lo tiene; los viejos, con el link de siempre
    : b.shortCode && !RESERVED_SLUGS.has(slug) ? publicStoreUrl(slug, `turno/${b.shortCode}`)
      : `https://tienda.ventra.store/${encodeURIComponent(slug)}#turno=${b.id}.${b.code}`;

/** Link de WhatsApp al cliente con el mensaje ya escrito (con el link del turno, si la página tiene dirección). */
export function whatsappToCustomer(b: Booking, businessName: string, kind: 'confirm' | 'remind' | 'cancel' | 'moved' | 'rain' | 'ready' | 'bounced', slug?: string | null, agendaKind?: string | null) {
  const when = `${dayLabel(b.dateKey).toLowerCase()} a las ${hhmm(b.startMin)}`;
  const who = withWho(agendaKind, b.staffName);
  const hi = `Hola ${String(b.customerName || '').split(' ')[0]}!`;
  const wa = (t: string) => `https://wa.me/${waDigits(b.customerPhone || '')}?text=${encodeURIComponent(t)}`;
  if (kind === 'ready') return wa(`${hi} Ya está ${b.vehicle?.model ? `tu ${b.vehicle.model}` : 'tu auto'} en *${businessName}*: quedó impecable. Podés pasar a buscarlo.${b.price && !b.payment ? ` Son $${Math.max(0, b.price - (b.deposit?.status === 'paid' ? Number(b.deposit.paidAmount ?? b.deposit.amount) || 0 : 0)).toLocaleString('es-AR')}.` : ''}`);
  if (kind === 'rain') {
    const l = bookingManageUrl(b, slug);
    return wa(`${hi} Por la lluvia tenemos que suspender tu turno en *${businessName}* (${b.serviceName}, ${when}). ${l ? `Elegí otro día y horario acá, sin perder nada: ${l}` : 'Decinos qué otro día te queda bien y te lo cambiamos.'}`);
  }
  const text = kind === 'bounced'
    ? `${hi} Te escribo de *${businessName}* por tu turno de *${b.serviceName}*${who}, ${when}. El email que dejaste (${b.customerEmail}) no existe, así que los avisos te los paso por acá.`
    : kind === 'confirm'
    ? `${hi} Te confirmamos tu turno en *${businessName}*: *${b.serviceName}*${who}, ${when}. ¡Te esperamos!`
    : kind === 'remind'
      ? `${hi} Te recordamos tu turno en *${businessName}*: *${b.serviceName}*${who}, ${when}. Si no podés venir, avisanos por acá. ¡Gracias!`
      : kind === 'moved'
        ? `${hi} Te cambiamos el turno en *${businessName}*: *${b.serviceName}*${who}, ahora es ${when}. Si no te queda bien, avisanos por acá.`
        : `${hi} Lamentablemente tuvimos que cancelar tu turno en *${businessName}* (${b.serviceName}, ${when}). Escribinos y te damos otro horario.`;
  const link = kind !== 'cancel' ? bookingManageUrl(b, slug) : '';
  if (link) return `https://wa.me/${waDigits(b.customerPhone || '')}?text=${encodeURIComponent(`${text}

Tu turno (para verlo o cancelarlo): ${link}`)}`;
  return `https://wa.me/${waDigits(b.customerPhone || '')}?text=${encodeURIComponent(text)}`;
}
