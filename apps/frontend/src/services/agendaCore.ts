import type { DayHours } from './onlineStore';
import { clashIds, isPlaceKind, withSpill, withWho, type AgendaRate, type AgendaSize, type AgendaExtra, type SizePrice, type WashStage } from './agendaRubro';

export * from './agendaRubro';

/**
 * Agenda de turnos: tipos y cuentas de horarios, sin Firebase (lo usan la app y el
 * entorno de prueba). Misma lógica que firebase/functions/agenda.js y la tienda.
 * Horario de Argentina (UTC-3): las horas se guardan como minutos del día.
 */

export interface AgendaService {
  id: string;
  name: string;
  durationMin: number;
  price: number;
  description?: string;
  /** Profesionales que lo hacen (vacío = todos) */
  staffIds?: string[];
  active?: boolean;
}

export interface AgendaStaff {
  id: string;
  name: string;
  color?: string;
  /** Horario semanal (0 = domingo), mismo formato que el horario de la tienda */
  hours: DayHours[];
  active?: boolean;
}

export interface AgendaConfig {
  enabled: boolean;
  services: AgendaService[];
  staff: AgendaStaff[];
  /** Cada cuántos minutos se ofrecen horarios */
  slotStepMin: number;
  /** 'fixed': los horarios van cada slotStepMin. Sin el campo, ver stepByService */
  slotMode?: 'auto' | 'fixed';
  /** Minutos libres entre un turno y el siguiente */
  bufferMin: number;
  /** Anticipación mínima para reservar online (minutos) */
  minNoticeMin: number;
  /** Hasta cuántos días para adelante se puede reservar */
  maxDaysAhead: number;
  /** Si es false, los turnos online quedan "Por confirmar" */
  autoConfirm: boolean;
  /**
   * Pago online con Mercado Pago al reservar (lo cobra la función agendaBook con la cuenta de MP
   * conectada del comercio). full: el turno completo, al precio del servicio (lo único que ofrece
   * la app). percent / fixed: señas de configuraciones viejas.
   */
  /** newOnly: la seña solo a clientes que nunca vinieron (solo con seña en % o fija; ver agenda.js) */
  deposit?: { enabled: boolean; mode: 'full' | 'percent' | 'fixed'; value?: number; newOnly?: boolean };
  /** Tipo de servicio (plantilla con la que arrancó: peluqueria, salud...). Adapta textos y recorridos. */
  kind?: string;
  /** Recordatorio automático por WhatsApp desde el número de Ventra (firebase/functions/whatsapp.js) */
  reminders?: { enabled: boolean; when: ReminderWhen };
  /** Recordatorio por email, gratis en todos los planes. Sin el campo = prendido. */
  emailReminders?: { enabled: boolean };
}

/** Cuándo sale el recordatorio automático (mismas claves que WHEN en whatsapp.js) */
export type ReminderWhen = 'dayBefore18' | 'dayBefore20' | 'hours3' | 'hours2' | 'hours1';
export const REMINDER_WHEN: [ReminderWhen, string][] = [
  ['dayBefore18', 'El día anterior a las 18 h'],
  ['dayBefore20', 'El día anterior a las 20 h'],
  ['hours3', '3 horas antes'],
  ['hours2', '2 horas antes'],
  ['hours1', '1 hora antes'],
];

/** Recordatorio automático de un turno: lo escribe la nube */
export interface BookingReminder {
  /** noquota: la cuenta se quedó sin recordatorios automáticos este mes (reminder-quota.js) */
  status: 'sending' | 'retry' | 'sent' | 'delivered' | 'read' | 'failed' | 'noquota';
  tries?: number;
  error?: string;
  at?: any;
}

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'DONE' | 'NO_SHOW' | 'CANCELLED' | 'BLOCK' | 'AWAITING_PAYMENT';

export interface Booking {
  id: string;
  kind: 'booking' | 'block';
  dateKey: string;
  startMin: number;
  endMin: number;
  staffId: string;
  staffName?: string;
  serviceId?: string;
  serviceName?: string;
  durationMin?: number;
  price?: number;
  customerName?: string;
  /** 'client': lo canceló el cliente con el link de su turno */
  /** expired: no pagó a tiempo; unpaid: volvió de Mercado Pago sin pagar */
  /** owner: lo canceló el comercio desde la app */
  cancelledBy?: 'client' | 'expired' | 'unpaid' | 'owner';
  /** Cuándo se le mandó el recordatorio por WhatsApp */
  remindedAt?: any;
  /** 'auto': lo mandó Ventra solo (ver reminder) */
  remindedBy?: 'auto';
  reminder?: BookingReminder;
  /** Tocó "Confirmo" en el recordatorio */
  clientConfirmedAt?: any;
  cancelVia?: 'whatsapp';
  /** Esperando el pago online: hasta cuándo se aparta el horario */
  holdUntil?: any;
  /** Con el cobro online prendido, el cliente eligió pagar en el local (en efectivo) */
  payAt?: 'local';
  /** Pago online pedido al reservar (el turno completo; en turnos viejos, una seña) */
  deposit?: { amount: number; /** refunded: se devolvió o lo desconocieron; ya no cuenta como pagado (lo escribe agenda.js payHook) */ status: 'pending' | 'paid' | 'refunded'; full?: boolean; paidAmount?: number; paymentId?: string; refundNeeded?: boolean; paidAt?: any; /** Propina que pagó junto con el turno (paidAmount no la incluye) */ tip?: number;
    refundedAmount?: number; refundedAt?: any; refundReason?: 'refunded' | 'charged_back'; /** Pagó más de una vez: lo que hay que devolverle */ extraPayments?: { id: string; amount: number; at: number }[] };
  /** Día y hora anteriores, si se reprogramó */
  movedFrom?: { dateKey: string; startMin: number };
  /** Quién lo cambió de horario: el cliente desde su link o el comercio */
  movedBy?: 'client' | 'owner';
  /** Turno fijo: los de la misma serie comparten el id */
  seriesId?: string;
  customerPhone?: string;
  /** Opcional en la reserva online: para el recordatorio por email */
  customerEmail?: string;
  /** La dirección no existe: no le llegan los emails (lo marca la nube, email-bounces.js) */
  emailBounce?: { email: string; at?: any };
  customerNote?: string;
  customerPhoneKey?: string;
  /** Clave del nombre (nameKeyOf): agrupa los clientes sin teléfono aunque escriban el nombre distinto */
  customerNameKey?: string;
  code?: string;
  /** Código del link corto del turno: ventra.store/<comercio>/turno/<shortCode> */
  shortCode?: string;
  status: BookingStatus;
  /** Cobro del turno (planes sin caja): queda como atendido */
  payment?: BookingPayment;
  source?: 'online' | 'manual';
  /** De dónde llegó el cliente (CHANNEL_LABEL): online lo detecta la página; a mano lo elige el comercio */
  channel?: BookingChannel;
  /** Online: el cliente eligió a este profesional (no "cualquiera") */
  staffPicked?: boolean;
  /** Primera vez que reserva en el comercio */
  firstTime?: boolean;
  reason?: string;
  createdAt?: any;
}

/** De dónde llegan los clientes. Los cinco primeros los detecta la página; los demás, solo a mano. Misma lista que CHANNELS en agenda.js */
export const CHANNEL_LABEL = {
  instagram: 'Instagram', facebook: 'Facebook', google: 'Google', tiktok: 'TikTok', whatsapp: 'WhatsApp', link: 'Link directo',
  llamada: 'Llamó', local: 'Vino al local', recomendacion: 'Recomendación', otro: 'Otro',
} as const;
export type BookingChannel = keyof typeof CHANNEL_LABEL;
/** Lo que se le ofrece al comercio al cargar un turno a mano */
export const MANUAL_CHANNELS: BookingChannel[] = ['whatsapp', 'instagram', 'llamada', 'local', 'recomendacion', 'google', 'otro'];

/** Links por red: la marca (?utm_source) que la página reconoce (BK_CHANNEL en firebase/tienda/index.html) */
export const CHANNEL_LINKS: { ch: BookingChannel; src: string; where: string; hint: string }[] = [
  { ch: 'instagram', src: 'ig', where: 'Bio de Instagram', hint: 'En tu perfil y en las historias' },
  { ch: 'whatsapp', src: 'wa', where: 'WhatsApp', hint: 'En tu estado, el perfil del negocio y los mensajes' },
  { ch: 'google', src: 'google', where: 'Google Maps', hint: 'En "Sitio web" o "Reservas" de tu perfil de Google' },
  { ch: 'facebook', src: 'fb', where: 'Facebook', hint: 'En tu página y en las publicaciones' },
  { ch: 'tiktok', src: 'tiktok', where: 'TikTok', hint: 'En la bio de tu perfil' },
];
export function channelLink(url: string, src: string) {
  try { const u = new URL(url); u.searchParams.set('utm_source', src); return u.toString(); } catch { return url; }
}

/** De dónde vienen los clientes, por red: nuevos, turnos, lo cobrado y cuántos de los nuevos volvieron */
export interface ChannelRow { ch: BookingChannel; fresh: number; turns: number; money: number; back: number }
export function channelStats(list: Booking[], today: string): { rows: ChannelRow[]; unknown: number; since: string | null } {
  const live = list.filter((b) => b.kind === 'booking' && b.status !== 'CANCELLED');
  const by = new Map<BookingChannel, ChannelRow>();
  // Cada cliente nuevo queda de la red por la que llegó: todo lo que gastó después cuenta para esa red
  const origin = new Map<string, BookingChannel>();
  for (const b of live) { const k = b.firstTime && b.channel && clientKeyOf(b); if (k && !origin.has(k)) origin.set(k, b.channel!); }
  let since: string | null = null;
  for (const b of live) {
    const k = clientKeyOf(b);
    const ch = (k && origin.get(k)) || b.channel;
    if (!ch || !(ch in CHANNEL_LABEL)) continue;
    if (!since || b.dateKey < since) since = b.dateKey;
    const r = by.get(ch) || { ch, fresh: 0, turns: 0, money: 0, back: 0 };
    r.turns++;
    if (b.status === 'DONE') r.money += bookingRevenue(b);
    if (b.channel !== ch) { by.set(ch, r); continue; }
    if (b.firstTime) {
      r.fresh++;
      if (k && live.some((x) => x.id !== b.id && x.status === 'DONE' && x.dateKey > b.dateKey && x.dateKey <= today && clientKeyOf(x) === k)) r.back++;
    }
    by.set(ch, r);
  }
  // Clientes nuevos sin dato desde que se empezó a anotar (cargados a mano sin elegir de dónde vino)
  const unknown = since ? live.filter((b) => !b.channel && b.firstTime && b.dateKey >= since!).length : 0;
  return { rows: [...by.values()].sort((a, b) => b.fresh - a.fresh || b.turns - a.turns || b.money - a.money), unknown, since };
}
/** Horario apartado mientras un cliente completa sus datos en la página (agenda_holds, ver pickHold en agenda.js) */
export interface AgendaHold { id: string; dateKey: string; startMin: number; endMin: number; staffId: string; staffName?: string; serviceName?: string; until: any }
export const holdLive = (h: AgendaHold, now = Date.now()) => !!h.until?.toMillis && h.until.toMillis() > now;

/** amount: el servicio, sin la propina. tip: propina con el mismo medio. tipCash: qué se hacía con la propina en efectivo al cobrar */
export interface BookingPayment { method: string; amount: number; at?: any; tip?: number; tipCash?: 'staff' | 'till' }

/** Medios de cobro de un turno. */
export const PAY_METHODS = ['Efectivo', 'Transferencia', 'Mercado Pago', 'Débito', 'Crédito'];

/** Resumen de un cliente de la agenda (ventra_stores/{id}/agenda_clients/{key}). */
export interface AgendaClient {
  key: string;
  name: string;
  phone: string;
  visits: number;
  noShows: number;
  cancelled: number;
  spent: number;
  firstDate?: string;
  lastVisit: string | null;
  lastService?: string;
  next: { dateKey: string; startMin: number; serviceName: string } | null;
  /** Los próximos turnos (hasta 5), para mostrar el siguiente cuando pasa el primero */
  upcoming?: { dateKey: string; startMin: number; serviceName: string }[];
  note?: string;
}

// Misma lógica que clientKeyOf / aggregateClient / arNational de firebase/functions/agenda.js: mantener iguales.

/**
 * Número argentino sin país, sin 0 y sin 15 (10 dígitos: código de área + número). Los clientes lo escriben de mil
 * maneras: "+54 9 11 2345-6789", "011 15 2345 6789", "0351 15 234 5678". Si no parece argentino, quedan los dígitos.
 */
export function arNational(phone?: string) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('54') && d.length >= 12) { d = d.slice(2); if (d.startsWith('9') && d.length === 11) d = d.slice(1); }
  if (d.startsWith('0')) d = d.slice(1);
  // Código de área de 2 a 4 dígitos y el 15 de los celulares en el medio
  if (d.length === 12) for (const p of [2, 3, 4]) if (d.substr(p, 2) === '15') { d = d.slice(0, p) + d.slice(p + 2); break; }
  return d;
}
/** Clave del teléfono del cliente (customerPhoneKey) */
export const phoneKeyOf = (phone?: string) => arNational(phone).slice(-10);
/** Número para wa.me: 549 + código de área + número si es argentino; si no, los dígitos con su país */
export function waPhone(phone?: string) {
  const ar = arNational(phone);
  if (ar.length === 10) return '549' + ar;
  const d = String(phone || '').replace(/\D/g, '');
  return d.startsWith('00') ? d.slice(2) : d;
}
export const nameKeyOf = (name?: string) => String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** Clave del cliente de un turno: el teléfono si tiene, si no el nombre. null para bloqueos. */
export function clientKeyOf(b: Partial<Booking> | null | undefined): string | null {
  if (!b || b.kind !== 'booking') return null;
  const phone = b.customerPhoneKey || phoneKeyOf(b.customerPhone);
  if (phone.length >= 6) return 'p' + phone;
  const name = nameKeyOf(b.customerName);
  return name ? 'n_' + name : null;
}

export function aggregateClient(bookings: Booking[], todayKey: string): Omit<AgendaClient, 'key' | 'note'> | null {
  const list = bookings.filter((b) => b.kind === 'booking').sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
  if (!list.length) return null;
  const last = list[list.length - 1];
  const withPhone = list.filter((b) => b.customerPhone).pop();
  const done = list.filter((b) => b.status === 'DONE' || b.payment);
  const coming = list.filter((b) => (b.status === 'PENDING' || b.status === 'CONFIRMED') && b.dateKey >= todayKey)
    .slice(0, 5).map((b) => ({ dateKey: b.dateKey, startMin: b.startMin, serviceName: b.serviceName || '' }));
  return {
    name: last.customerName || '',
    phone: withPhone ? withPhone.customerPhone || '' : '',
    visits: done.length,
    noShows: list.filter((b) => b.status === 'NO_SHOW').length,
    cancelled: list.filter((b) => b.status === 'CANCELLED').length,
    // Lo cobrado más lo pagado online que quedó para el comercio (una seña de un cancelado también)
    spent: list.reduce((s, b) => s + (b.payment ? Number(b.payment.amount) || 0 : 0) + depositKept(b), 0),
    firstDate: list[0].dateKey,
    lastVisit: done.length ? done[done.length - 1].dateKey : null,
    lastService: (done.length ? done[done.length - 1] : last).serviceName || '',
    // El último email que dejó (para el "te toca volver" por email)
    email: list.filter((b) => b.customerEmail).pop()?.customerEmail || '',
    next: coming[0] || null,
    upcoming: coming,
    ...comebackOf(done),
  };
}

/** Pagos repetidos del mismo turno: plata del cliente que hay que devolver */
export const extraPaid = (b: Partial<Booking>) => (b.deposit?.extraPayments || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);

/** Lo pagado online por Mercado Pago que quedó para el comercio (sin lo que hay que devolver) */
export const depositKept = (b: Partial<Booking>) => (b.deposit?.status === 'paid' && !b.deposit.refundNeeded ? Number(b.deposit.paidAmount ?? b.deposit.amount) || 0 : 0);

/** El próximo turno del cliente desde hoy (el resumen se arma al escribir: si ya pasó el primero, el siguiente) */
export const nextOf = (c: AgendaClient, todayKey: string) => (c.upcoming || (c.next ? [c.next] : [])).find((x) => x.dateKey >= todayKey) || null;

export const STAFF_COLORS = ['#0D9488', '#4F46E5', '#EA580C', '#DB2777', '#0284C7', '#CA8A04', '#9333EA', '#475569'];

export const newId = () => Math.random().toString(36).slice(2, 10);

export function defaultAgenda(): AgendaConfig {
  return {
    enabled: false,
    services: [],
    staff: [],
    slotStepMin: 30,
    bufferMin: 0,
    minNoticeMin: 60,
    maxDaysAhead: 30,
    autoConfirm: true,
  };
}

export const fullAgenda = (a?: Partial<AgendaConfig> | null): AgendaConfig => ({ ...defaultAgenda(), ...(a || {}) }) as AgendaConfig;

const TZ_OFFSET_MIN = -180;
const pad = (n: number) => String(n).padStart(2, '0');
export const toMin = (hhmm: string) => { const p = String(hhmm || '0:0').split(':'); return (+p[0]) * 60 + (+p[1] || 0); };
export const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

export function localNow(ms = Date.now()) {
  const d = new Date(ms + TZ_OFFSET_MIN * 60000);
  return { dateKey: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
export function addDays(dateKey: string, n: number) {
  const d = new Date(`${dateKey}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const weekday = (dateKey: string) => new Date(`${dateKey}T12:00:00Z`).getUTCDay();
export const startAtMs = (dateKey: string, min: number) => Date.parse(`${dateKey}T00:00:00Z`) + (min - TZ_OFFSET_MIN) * 60000;

const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function dayLabel(dateKey: string, short = false) {
  const [, m, d] = dateKey.split('-').map(Number);
  const today = localNow().dateKey;
  if (dateKey === today) return short ? 'Hoy' : `Hoy, ${d} de ${MONTHS[m - 1]}`;
  if (dateKey === addDays(today, 1)) return short ? 'Mañana' : `Mañana, ${d} de ${MONTHS[m - 1]}`;
  const w = DAYS[weekday(dateKey)];
  return short ? `${w.slice(0, 3)} ${d}/${m}` : `${w} ${d} de ${MONTHS[m - 1]}`;
}

/**
 * Rangos de atención del día en minutos (igual que dayRanges en firebase/functions/agenda.js): un rango que termina a
 * las 00:00 (o antes de empezar) va hasta la medianoche, y los que se pisan o se tocan se juntan.
 */
export function staffRanges(h?: DayHours) {
  if (!h || !h.open) return [] as { s: number; e: number }[];
  const r = h.ranges && h.ranges.length ? h.ranges : [{ from: h.from, to: h.to }];
  const list = r.filter((x) => x && x.from && x.to).map((x) => { const s = toMin(x.from), e = toMin(x.to); return { s, e: e <= s ? 24 * 60 : e }; })
    .filter((x) => x.s < 24 * 60).sort((a, b) => a.s - b.s);
  const out: { s: number; e: number }[] = [];
  for (const x of list) {
    const last = out[out.length - 1];
    if (last && x.s <= last.e) last.e = Math.max(last.e, x.e);
    else out.push({ ...x });
  }
  return out;
}

export const canDo = (staff: AgendaStaff, service: AgendaService) => !service.staffIds?.length || service.staffIds.includes(staff.id);
const OCCUPIES = new Set<BookingStatus>(['PENDING', 'CONFIRMED', 'DONE', 'BLOCK', 'AWAITING_PAYMENT']);
const holdMs = (b: Booking) => (b.holdUntil?.toMillis ? b.holdUntil.toMillis() : null);
/** Ocupa el horario. Esperando el pago ocupa solo mientras no venza el plazo para pagar (sin plazo, ocupa: igual que la nube). */
export const occupies = (b: Booking) => { const h = holdMs(b); return OCCUPIES.has(b.status) && (b.status !== 'AWAITING_PAYMENT' || h == null || h > Date.now()); };
/** Lo que ya pagó online por Mercado Pago (0 si no pagó) */
export const depositPaid = (b: Partial<Booking>) => (b.deposit?.status === 'paid' ? Number(b.deposit.paidAmount ?? b.deposit.amount) || 0 : 0);
/** Pagó el turno completo online: no queda nada por cobrar */
export const paidInFull = (b: Partial<Booking>) => (depositPaid(b) > 0 || b.credit?.status === 'used') && depositPaid(b) + creditOf(b) >= (Number(b.price) || 0);
/** Lo que cubre la gift card o el abono con el que lo pagó */
export const creditOf = (b: Partial<Booking>) => (b.credit?.status === 'used' ? Number(b.credit.amount) || 0 : 0);
/** Pago online de un servicio según la agenda: seña ('percent' | 'fixed', obligatoria) o turno completo ('full').
 *  Misma cuenta que depositFor en firebase/functions/agenda.js y depositOf en la tienda. */
export function depositFor(agenda: AgendaConfig, service: { price?: number }) {
  const d = agenda.deposit;
  if (!d?.enabled) return 0;
  const price = Number(service.price) || 0;
  if (d.mode !== 'percent' && d.mode !== 'fixed') return price >= 1 ? Math.round(price) : 0;
  let amount = d.mode === 'fixed' ? Number(d.value) || 0 : Math.round(price * (Number(d.value) || 0) / 100);
  if (price > 0) amount = Math.min(amount, price);
  return amount >= 1 ? Math.round(amount) : 0;
}

/** Los horarios se ofrecen uno atrás del otro según lo que dura el servicio (45 min: 9:00, 9:45, 10:30…). Salvo que se haya elegido un paso fijo. */
export const stepByService = (a: AgendaConfig) => (a.slotMode ? a.slotMode === 'auto' : !isPlaceKind(a.kind) && (Number(a.slotStepMin) || 30) === 30);

/** ¿Entra ese turno a esa hora, sin pisar a otro ni salirse del horario? */
export function fitsAt(agenda: AgendaConfig, staff: AgendaStaff, service: AgendaService, dateKey: string, bookings: Booking[], t: number, ignoreId?: string) {
  const buf = Math.max(0, Number(agenda.bufferMin) || 0), dur = Math.max(5, Number(service.durationMin) || 30);
  const mine = clashIds(agenda, staff.id);
  return withSpill(agenda, staff, weekday(dateKey), staffRanges(staff.hours?.[weekday(dateKey)])).some((r) => t >= r.s && t + dur <= r.e)
    && !bookings.some((b) => b.dateKey === dateKey && occupies(b) && b.id !== ignoreId && (b.staffId === 'ALL' || mine.includes(b.staffId)) && t < b.endMin + buf && b.startMin < t + dur + buf);
}

/** Horarios de inicio libres (misma lógica que la función agendaBook y la tienda). */
export function freeStarts(agenda: AgendaConfig, staff: AgendaStaff, service: AgendaService, dateKey: string, bookings: Booking[], minStart = 0, ignoreId?: string) {
  const step = Math.max(5, Number(agenda.slotStepMin) || 15);
  const buf = Math.max(0, Number(agenda.bufferMin) || 0);
  const dur = Math.max(5, Number(service.durationMin) || 30);
  const busy = bookings.filter((b) => b.dateKey === dateKey && occupies(b) && b.id !== ignoreId);
  const out: number[] = [];
  // Canchas: las que se arman juntando otras se ocupan entre sí, y la madrugada sale del horario del día anterior
  const mine = clashIds(agenda, staff.id);
  for (const r of withSpill(agenda, staff, weekday(dateKey), staffRanges(staff.hours?.[weekday(dateKey)]))) {
    if (stepByService(agenda)) {
      for (let t = r.s; t + dur <= r.e;) {
        const hit = busy.find((b) => (b.staffId === 'ALL' || mine.includes(b.staffId)) && t < b.endMin + buf && b.startMin < t + dur + buf);
        if (hit) { t = Math.ceil((hit.endMin + buf) / 5) * 5; continue; }
        if (t >= minStart) out.push(t);
        t += dur + buf;
      }
      continue;
    }
    for (let t = r.s; t + dur <= r.e; t += step) {
      if (t < minStart) continue;
      const clash = busy.some((b) => (b.staffId === 'ALL' || mine.includes(b.staffId)) && t < b.endMin + buf && b.startMin < t + dur + buf);
      if (!clash) out.push(t);
    }
  }
  return out;
}

// ─── Profesionales con usuario propio: permisos, cómo cobran y liquidación ───

/** Mesa de recepción: un usuario que maneja la agenda de todos (sin la configuración ni la plata) */
export const isDeskKey = (k?: string | null) => !!k && k.startsWith('desk-');

/** Qué puede hacer cada profesional desde su celular (lo elige el dueño) */
export interface StaffPerms {
  /** Cambiar su propio horario semanal */
  hours?: boolean;
  /** Ver el teléfono de sus clientes (y escribirles por WhatsApp) */
  phones?: boolean;
  /** Ver sus números: turnos atendidos, lo facturado y lo que le toca */
  earnings?: boolean;
}
export const DEFAULT_STAFF_PERMS: Required<StaffPerms> = { hours: false, phones: true, earnings: true };
export const permsOf = (p?: StaffPerms | null): Required<StaffPerms> => ({ ...DEFAULT_STAFF_PERMS, ...(p || {}) });

/** Cómo cobra: comisión sobre lo que atiende, o alquila el sillón (se queda con todo y paga un fijo) */
export type StaffPay =
  | { mode: 'commission'; pct: number }
  | { mode: 'chair'; amount: number; every: 'week' | 'month' };

/** Datos privados de cada profesional (ventra_stores/{id}/agenda_staff/{staffId}): no van en la página pública */
/** goal: cuánto se propuso juntar por mes (la pone cada uno en Mis números) */
export interface StaffPrivate { perms?: StaffPerms; pay?: StaffPay | null; goal?: number }

// ─── Propinas ───
/** Son de quien atendió: no entran en lo facturado, la comisión ni lo que gastó el cliente. online: también al pagar el turno completo */
export interface TipsConfig { enabled: boolean; options: number[]; cash: 'staff' | 'till'; online?: boolean }
export const TIP_DEFAULT: TipsConfig = { enabled: false, options: [10, 15, 20], cash: 'staff', online: false };
/** Lo configurado, limpio; null si están apagadas */
export function tipsOf(agenda?: Pick<AgendaConfig, 'tips'> | null): TipsConfig | null {
  const t = agenda?.tips;
  if (!t?.enabled) return null;
  return { ...TIP_DEFAULT, ...t, options: [...new Set((t.options || []).map(Number).filter((p) => p > 0 && p <= 50))] };
}
/** Redondeada a $100. Misma cuenta que tipAmt en la página de reservas */
export const tipAmount = (base: number, pct: number) => Math.round((base * pct) / 100 / 100) * 100;
/** La propina en el local de un turno cobrado */
export const localTip = (b: Partial<Booking>) => Math.max(0, Number(b.payment?.tip) || 0);
/** La propina pagada online (si hay que devolver el pago, se devuelve también) */
export const onlineTip = (b: Partial<Booking>) => (b.deposit?.status === 'paid' && !b.deposit.refundNeeded ? Math.max(0, Number(b.deposit.tip) || 0) : 0);
/** De la propina en el local, la que quedó en manos del comercio: todo lo que no es efectivo, y el efectivo que fue a la caja */
export const heldTip = (b: Partial<Booking>) => (b.payment && (b.payment.method !== PAY_METHODS[0] || b.payment.tipCash === 'till') ? localTip(b) : 0);
/** Todo lo que pagó online, con la propina: lo que hay que devolver */
export const paidOnlineAll = (b: Partial<Booking>) => depositPaid(b) + (b.deposit?.status === 'paid' ? Number(b.deposit.tip) || 0 : 0);

/** Lo que dejó un turno atendido: lo cobrado (en la agenda o pagado online) o, si no se registró, el precio */
export const bookingRevenue = (b: Booking) =>
  b.payment ? (Number(b.payment.amount) || 0) + creditOf(b) : paidInFull(b) ? depositPaid(b) + creditOf(b) : Math.max(Number(b.price) || 0, depositPaid(b));

/** Turnos que cuentan para la liquidación: atendidos o cobrados */
export const countsForPayout = (b: Booking) => b.kind === 'booking' && (b.status === 'DONE' || !!b.payment);

export interface Payout {
  /** Turnos atendidos en el período */
  count: number;
  /** Lo que facturaron esos turnos */
  revenue: number;
  /** Lo que le toca al profesional */
  toStaff: number;
  /** Lo que queda para el local (con alquiler: lo que paga el profesional) */
  toStore: number;
  /** Con alquiler: el fijo del período (proporcional a los días si el período no coincide) */
  rent: number;
  /** Propinas que le dejaron (aparte de lo facturado y de lo que le toca) */
  tips: number;
  /** De esas, las que tiene el local y hay que darle */
  tipsHeld: number;
}

/** Liquidación de un profesional entre dos días (inclusive). Sin forma de cobro: todo queda para el local. */
export function payoutFor(pay: StaffPay | null | undefined, bookings: Booking[], fromKey: string, toKey: string): Payout {
  const list = bookings.filter((b) => countsForPayout(b) && b.dateKey >= fromKey && b.dateKey <= toKey);
  const revenue = list.reduce((s, b) => s + bookingRevenue(b), 0);
  const tips = list.reduce((s, b) => s + localTip(b) + onlineTip(b), 0), tipsHeld = list.reduce((s, b) => s + heldTip(b) + onlineTip(b), 0);
  const days = Math.round((startAtMs(toKey, 0) - startAtMs(fromKey, 0)) / 86400000) + 1;
  if (pay?.mode === 'commission') {
    const toStaff = Math.round(revenue * Math.min(100, Math.max(0, Number(pay.pct) || 0)) / 100);
    return { count: list.length, revenue, toStaff, toStore: revenue - toStaff, rent: 0, tips, tipsHeld };
  }
  if (pay?.mode === 'chair') {
    const base = pay.every === 'week' ? 7 : 30;
    const whole = (pay.every === 'week' && days === 7) || (pay.every === 'month' && days >= 28);
    const rent = Math.round((Number(pay.amount) || 0) * (whole ? 1 : days / base));
    return { count: list.length, revenue, toStaff: revenue - rent, toStore: rent, rent, tips, tipsHeld };
  }
  return { count: list.length, revenue, toStaff: 0, toStore: revenue, rent: 0, tips, tipsHeld };
}

/** Link de reservas que abre directo con un profesional (para que lo comparta en su Instagram) */
export function staffBookingLink(storeUrl: string, staffId: string) {
  if (!storeUrl) return '';
  const [base, hash] = storeUrl.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}con=${encodeURIComponent(staffId)}${hash ? `#${hash}` : ''}`;
}

// ─── Canchas y lavaderos (agendaRubro.ts) ───

export interface AgendaConfig { rates?: AgendaRate[]; sizes?: AgendaSize[]; extras?: AgendaExtra[] }
export interface AgendaService {
  /** Precio y minutos por tamaño de vehículo */
  sizes?: Record<string, SizePrice>;
  /** Canchas: cuántos juegan (para decir cuánto sale por persona) */
  players?: number;
}
export interface AgendaStaff {
  /** Foto que ve el cliente al reservar */
  photoUrl?: string;
  /** Cancha armada juntando estas otras */
  uses?: string[];
  /** Techada: no se suspende por lluvia */
  roof?: boolean;
  /** Detalle que ve el cliente ("Césped sintético, techada") */
  role?: string;
}
export interface Booking {
  sizeId?: string; sizeName?: string;
  extras?: { id: string; name: string; price: number }[];
  vehicle?: { plate?: string; model?: string };
  stage?: WashStage;
  /** Cuándo entró en cada estado (milisegundos) */
  stageAt?: number;
  /** Entró sin turno */
  walkIn?: boolean;
  /** Se le avisó que se suspendía por lluvia */
  rainAt?: any;
}

/** Faltas que cuentan: las que el dueño perdonó no */
export const noShowsOf = (c: AgendaClient) => Math.max(0, (c.noShows || 0) - (c.noShowForgiven || 0));
export interface AgendaClient {
  /** Cuántas faltas le perdonó el dueño */
  noShowForgiven?: number;
}
/** Lo que falta pagar de un turno: el precio menos lo pagado online */
export const dueOf = (b: Partial<Booking>) => (b.payment ? 0 : Math.max(0, (Number(b.price) || 0) - depositPaid(b) - creditOf(b)));

// ─── Gift cards y abonos (services/agendaVouchers.ts) ───
/** Un abono (por mes) o una gift card ("Vale por 1 corte") de las que ofrece el comercio */
export interface Membership { id: string; name: string; price: number; includes: { serviceId: string; qty: number }[]; active?: boolean }
export interface AgendaConfig {
  /** online: se compran en la página con Mercado Pago (firebase/functions/agenda-gifts.js); si no, se piden por WhatsApp */
  gifts?: { enabled: boolean; items: Membership[]; online?: boolean };
  memberships?: Membership[];
}
export interface Booking {
  /** Pagado (entero o en parte) con una gift card o un abono. returned: se canceló y volvió el saldo */
  credit?: { code: string; kind: 'gift' | 'member'; label: string; amount: number; status: 'used' | 'returned' };
  /** Premio de la tarjeta de turnos: el precio ya va con el descuento; full es el de lista */
  loyalty?: { percent: number; full: number };
  /** Punto de regalo para la tarjeta de turnos: lo suma a mano quien atiende, uno por turno atendido */
  bonus?: 1;
  /** Reservó en la página: ¿confirmó por WhatsApp que el número es suyo? Solo con la tarjeta prendida (agenda-identity.js) */
  phoneVerified?: boolean;
}

// ─── Tarjeta de turnos ───
// Misma cuenta que stampsOf / cardCountsOf / prizePatch de firebase/functions/agenda.js: mantener las dos iguales.
export interface LoyaltyCard { every: number; percent: number; got: number; reward: boolean }
const inList = (list: string[] | undefined, id?: string) => !Array.isArray(list) || list.includes(id || '');
/** ¿El premio se puede usar en ese servicio? */
export const prizeFits = (agenda: AgendaConfig, serviceId?: string) => inList(agenda.loyalty?.free, serviceId);
/** ¿A este turno ya reservado se le puede poner el premio? No si ya lo tiene o si hay plata o un código de por medio */
export const canTakePrize = (agenda: AgendaConfig, b: Booking) => !b.loyalty && !b.deposit && !b.payment && !b.credit && prizeFits(agenda, b.serviceId);
export const prizePatch = (price: number | undefined, percent: number) => {
  const full = Number(price) || 0;
  return { price: Math.max(0, Math.round(full * (100 - percent) / 100)), loyalty: { percent, full } };
};
/** "gratis" o "con 50% de descuento" */
export const prizeWord = (percent: number) => (percent >= 100 ? 'gratis' : `con ${percent}% de descuento`);
/** Turnos atendidos por servicio y premios usados, sin aplicar la configuración */
export function cardCountsOf(bookings: Booking[]): { stamps: { serviceId: string; n: number }[]; prizes: number } {
  const list = bookings.filter((b) => b.kind === 'booking'), by = new Map<string, number>();
  for (const b of list) if (b.status === 'DONE' && !b.loyalty) by.set(b.serviceId || '', (by.get(b.serviceId || '') || 0) + 1);
  const extra = list.filter((b) => b.status === 'DONE' && b.bonus === 1).length;
  if (extra) by.set('+', extra); // puntos de regalo: suman siempre
  const used = ['PENDING', 'CONFIRMED', 'AWAITING_PAYMENT', 'DONE', 'NO_SHOW'];
  return { stamps: [...by].map(([serviceId, n]) => ({ serviceId, n })), prizes: list.filter((b) => b.loyalty && used.includes(b.status)).length };
}
export function cardOf(agenda: AgendaConfig, c: { stamps: { serviceId: string; n: number }[]; prizes: number }): LoyaltyCard | null {
  const l = agenda.loyalty;
  if (!l?.enabled) return null;
  const every = Math.min(20, Math.max(2, Math.round(Number(l.every) || 5)));
  const percent = Math.min(100, Math.max(5, Math.round(Number(l.percent) || 50)));
  const done = c.stamps.reduce((s, x) => s + (x.serviceId === '+' || inList(l.earn, x.serviceId) ? x.n : 0), 0);
  const got = Math.max(0, done - every * (c.prizes || 0));
  return { every, percent, got, reward: got >= every };
}

// ─── Agenda Pro (docs/plan-agenda-pro.md) ───
// Va en un bloque aparte: las interfaces de arriba se completan acá (TypeScript junta las del mismo nombre).

export interface AgendaConfig {
  tips?: TipsConfig;
  /** Precios por día y hora guardados pero apagados (agendaSlow.ts): nadie los usa */
  ratesOff?: AgendaRate[];
  /** A los que faltan se les pide seña al reservar (agendaBook): desde cuántas faltas y qué % */
  noShowRule?: { enabled: boolean; after: number; percent: number };
  /** Tarjeta de turnos: cada `every` atendidos, el siguiente con `percent`% de descuento (100 = gratis). earn: servicios que
   *  suman; free: en cuáles se usa el premio (sin la lista, todos). Sin el campo, apagada */
  loyalty?: { enabled: boolean; every: number; percent: number; earn?: string[]; free?: string[]; /** Exigir que confirme su número por WhatsApp (apagado) */ verify?: boolean };
  /** Hasta cuántos minutos antes el cliente puede cancelar o cambiar solo su turno (0 o sin el campo = hasta la hora del turno) */
  cancelNoticeMin?: number;
  /** Política de reservas: el texto del comercio que el cliente lee antes de confirmar */
  policy?: string;
  /** Pedir nombre Y apellido al reservar online */
  fullName?: boolean;
  /** Pedir la fecha de nacimiento al reservar online (sin el campo = no se pide) */
  askBirth?: 'optional' | 'required';
  /** Lista de espera en la página (sin el campo = prendida) */
  waitlist?: { enabled: boolean };
  /** "Te toca": aviso a los clientes a los que les toca volver. auto = lo manda Ventra (con la plantilla aprobada) */
  comeback?: { auto?: boolean };
  /** Emails a los clientes (los manda Ventra, gratis). Sin el campo = prendidos.
   *  booking: confirmación, cambios, cancelación, lugar libre · review: pedido de reseña de Google · marketing: "te toca volver" */
  emails?: { booking?: boolean; review?: boolean; marketing?: boolean };
  /** Resumen de la semana al email del dueño, los lunes (firebase/functions/agenda-weekly.js). Sin el campo = prendido */
  ownerWeekly?: boolean;
  /** Link de reseñas de Google: sale en el pedido de reseña y en el link del turno atendido */
  reviewUrl?: string;
  /** A dónde llegan las respuestas de los clientes a los emails (lo ve el cliente al responder) */
  replyEmail?: string;
}

export interface Booking {
  /** Cuándo llegó el cliente (milisegundos) */
  arrivedAt?: number;
  /** Se le pidió la reseña de Google por WhatsApp desde el turno */
  reviewWaAt?: any;
  /** Emails que ya le mandó Ventra (agenda-emails.js): clave → cuándo */
  emails?: Record<string, any>;
  /** Recordatorio por email (email-reminders.js) */
  emailRemindedAt?: any;
  emailReminder?: { status: string; at?: any };
  /** Ficha: cómo se lo cortó / qué se hizo en esta visita (la ve todo el equipo) */
  visitNote?: string;
  /** Ficha: rutas de Storage (privadas) de las fotos de esta visita, hasta 3 */
  visitPhotos?: string[];
}

export interface AgendaClient {
  /** Cada cuántos días viene (mediana entre visitas atendidas); null con menos de 2 */
  rhythmDays?: number | null;
  /** Cuándo le tocaría volver (última visita + ritmo) */
  dueDate?: string | null;
  lastStaffId?: string | null;
  lastStaffName?: string;
  lastServiceId?: string | null;
  /** Ya se le avisó que le tocaba volver para este dueDate */
  dueNotifiedFor?: string;
  /** El último email que dejó en un turno */
  email?: string;
  /** Fecha de nacimiento 'YYYY-MM-DD': la deja al reservar o la carga el comercio */
  birth?: string;
  /** Año en que se le mandó el saludo de cumpleaños (para no saludarlo dos veces) */
  birthGreeted?: string;
}

/** Anotado en la lista de espera (ventra_stores/{id}/agenda_waitlist): lo escribe la función agendaWaitlist */
export interface WaitlistEntry {
  id: string;
  serviceId: string;
  serviceName?: string;
  staffId: string;
  staffName?: string;
  dateKey: string;
  part: 'any' | 'morning' | 'afternoon' | 'evening';
  name: string;
  phone: string;
  status: 'waiting' | 'offered' | 'booked' | 'gone';
  offer?: { dateKey: string; startMin: number; staffId: string; staffName?: string; at?: any; via?: 'auto' | 'owner' };
  createdAt?: any;
}
export const WAIT_PARTS: Record<WaitlistEntry['part'], string> = { any: 'Cualquier hora', morning: 'Mañana', afternoon: 'Tarde', evening: 'Noche' };

/** Una visita en la ficha del cliente (agenda_fichas/{clave}.visits): la arma la nube con las notas de los turnos */
export interface FichaVisit { bookingId: string; dateKey: string; staffId?: string; staffName?: string; serviceName?: string; note?: string; photos?: string[] }
export interface ClientFicha { key: string; name?: string; note?: string; noteBy?: string; visits?: FichaVisit[]; stamps?: { serviceId: string; n: number }[]; prizes?: number }

// Misma lógica que rhythmOf / comebackOf / fichaVisitsOf de firebase/functions/agenda.js y comebackDue de agenda-pro.js.
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
export function rhythmOf(doneKeys: string[]): number | null {
  const days = [...new Set(doneKeys)].sort();
  const gaps: number[] = [];
  for (let i = 1; i < days.length; i++) { const g = daysBetween(days[i - 1], days[i]); if (g >= 5) gaps.push(g); }
  if (!gaps.length) return null;
  const last = gaps.slice(-5).sort((a, b) => a - b);
  const mid = last.length >> 1;
  const med = last.length % 2 ? last[mid] : Math.round((last[mid - 1] + last[mid]) / 2);
  return Math.min(120, Math.max(7, med));
}
export function comebackOf(done: Booking[]) {
  const lastDone = done[done.length - 1];
  const rhythmDays = rhythmOf(done.map((b) => b.dateKey));
  return {
    rhythmDays,
    dueDate: rhythmDays && lastDone ? addDays(lastDone.dateKey, rhythmDays) : null,
    lastStaffId: lastDone ? lastDone.staffId || null : null,
    lastStaffName: lastDone ? lastDone.staffName || '' : '',
    lastServiceId: lastDone ? lastDone.serviceId || null : null,
  };
}
/** Le toca volver: en 2 días o ya venció (hasta 2 ritmos o 14 días), sin turno y sin aviso en este ciclo */
export function comebackDue(c: AgendaClient, today: string) {
  if (!c.dueDate || !c.rhythmDays || nextOf(c, today) || c.dueNotifiedFor === c.dueDate) return false;
  return c.dueDate <= addDays(today, 2) && c.dueDate >= addDays(today, -Math.max(14, c.rhythmDays));
}
/** En riesgo: venía seguido (3+ visitas con ritmo) y pasaron 60 días o dos ritmos sin venir, sin turno */
export function atRisk(c: AgendaClient, today: string) {
  if (!c.lastVisit || (c.visits || 0) < 3 || !c.rhythmDays || nextOf(c, today)) return false;
  return daysBetween(c.lastVisit, today) >= Math.min(60, c.rhythmDays * 2);
}
/** Días sin venir de quien ya vino alguna vez y no tiene turno; null si no corresponde */
export const awayDays = (c: AgendaClient, today: string) => (!c.lastVisit || nextOf(c, today) ? null : Math.max(0, daysBetween(c.lastVisit, today)));
/** De cada 100 turnos que terminaron en venir o faltar, a cuántos faltó (sin las faltas perdonadas) */
export const missRate = (c: AgendaClient) => { const n = noShowsOf(c), t = n + (c.visits || 0); return t ? Math.round((n / t) * 100) : 0; };
export type ClientOrder = 'recent' | 'away' | 'misses' | 'visits' | 'spent';
/** Más faltas primero (a igual cantidad, el que falta más seguido) · más días sin venir primero, al final los que nunca vinieron */
export function compareClients(order: ClientOrder, today: string) {
  const last = (c: AgendaClient) => [nextOf(c, today)?.dateKey, c.lastVisit, c.firstDate].filter(Boolean).sort().pop() || '';
  const by: Record<ClientOrder, (a: AgendaClient, b: AgendaClient) => number> = {
    recent: () => 0,
    away: (a, b) => (awayDays(b, today) ?? -1) - (awayDays(a, today) ?? -1),
    misses: (a, b) => noShowsOf(b) - noShowsOf(a) || missRate(b) - missRate(a),
    visits: (a, b) => (b.visits || 0) - (a.visits || 0),
    spent: (a, b) => (b.spent || 0) - (a.spent || 0),
  };
  return (a: AgendaClient, b: AgendaClient) => by[order](a, b) || last(b).localeCompare(last(a)) || a.name.localeCompare(b.name);
}
/** Días que faltan para su cumpleaños (0 = hoy) y cuántos cumple. El 29/2 se festeja el 28 en los años comunes. null sin fecha. */
export function birthdayIn(birth: string | undefined, today: string): { days: number; date: string; age: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth || '');
  if (!m) return null;
  for (const y of [+today.slice(0, 4), +today.slice(0, 4) + 1]) {
    const leap = new Date(Date.UTC(y, 1, 29)).getUTCMonth() === 1;
    const date = `${y}-${m[2]}-${m[2] === '02' && m[3] === '29' && !leap ? '28' : m[3]}`;
    if (date >= today) return { days: daysBetween(today, date), date, age: y - +m[1] };
  }
  return null;
}
/** Cumple en los próximos 30 días y todavía no se lo saludó este año */
export const birthdaySoon = (c: AgendaClient, today: string) => { const b = birthdayIn(c.birth, today); return !!b && b.days <= 30 && c.birthGreeted !== b.date.slice(0, 4); };
/** Cliente nuevo: su primer turno fue en los últimos 30 días */
export const isNewClient = (c: AgendaClient, today: string) => !!c.firstDate && c.firstDate <= today && daysBetween(c.firstDate, today) <= 30;
/** "20/3/1990" → "1990-03-20"; '' si no es una fecha posible. Misma regla que birthOf en agenda.js */
export function parseBirth(v: string, today: string): string {
  const m = /^\s*(\d{1,2})\D(\d{1,2})\D(\d{4})\s*$/.exec(v);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])), key = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[1] && key <= today && +m[3] > +today.slice(0, 4) - 110 ? key : '';
}

/**
 * Posibles repetidos: el mismo nombre y apellido con dos teléfonos, o el mismo nombre una vez con teléfono y otra sin.
 * Solo con el nombre de pila ("Juan") no alcanza si los dos tienen teléfono: son dos Juanes.
 */
export function duplicateGroups(clients: AgendaClient[]): AgendaClient[][] {
  const by = new Map<string, AgendaClient[]>();
  for (const c of clients) {
    const k = nameKeyOf(c.name);
    if (k.length < 3 || !((c.visits || 0) + (c.noShows || 0) + (c.cancelled || 0) || c.next)) continue;
    by.set(k, [...(by.get(k) || []), c]);
  }
  return [...by].filter(([k, l]) => l.length > 1 && (k.includes('-') || l.some((c) => !c.phone))).map(([, l]) => l.sort((a, b) => (b.visits || 0) - (a.visits || 0) || Number(!!b.phone) - Number(!!a.phone)));
}
/** Al cargar un turno: el cliente que ya está cargado y parece ser este. phone: ese WhatsApp ya es de alguien con otro nombre */
export function sameClient(clients: AgendaClient[], name: string, phone: string): { client: AgendaClient; why: 'phone' | 'name' } | null {
  const pk = phoneKeyOf(phone), nk = nameKeyOf(name);
  if (pk.length >= 8) {
    const c = clients.find((x) => x.name && phoneKeyOf(x.phone) === pk);
    if (c) return nk && nk !== nameKeyOf(c.name) ? { client: c, why: 'phone' } : null;
  }
  // Con nombre y apellido iguales, y sin teléfono o con otro
  const c = nk.includes('-') ? clients.find((x) => x.phone && nameKeyOf(x.name) === nk) : undefined;
  return c ? { client: c, why: 'name' } : null;
}

/** Movimiento de un turno (agenda_log): lo escribe la nube (firebase/functions/agenda-log.js) */
export interface AgendaMove {
  /** En un payfix: lo que cambió, si no fue el cobro */
  what?: 'price' | 'tip';
  id: string; type: 'created' | 'moved' | 'cancelled' | 'noshow' | 'done' | 'confirmed' | 'restored' | 'deleted' | 'paid' | 'unpaid' | 'payfix' | 'block' | 'unblock' | 'bonus' | 'unbonus';
  by: 'client' | 'staff' | 'owner' | 'system' | 'app'; byName?: string; via?: string;
  bookingId: string; kind: 'booking' | 'block'; dateKey: string; startMin: number; staffId?: string; staffName?: string; serviceName?: string; customerName?: string; reason?: string;
  from?: { dateKey: string; startMin: number; staffName?: string }; amount?: number; method?: string; was?: number; wasMethod?: string; at: any;
}

export const daysSince = (dateKey: string, today: string) => daysBetween(dateKey, today);

const FICHA_MAX = 12;
export function fichaVisitsOf(bookings: Booking[]): FichaVisit[] {
  return bookings
    .filter((b) => b.kind === 'booking' && (String(b.visitNote || '').trim() || (b.visitPhotos || []).length))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.startMin - a.startMin)
    .slice(0, FICHA_MAX)
    .map((b) => ({
      bookingId: b.id || '', dateKey: b.dateKey, staffId: b.staffId || '', staffName: b.staffName || '', serviceName: b.serviceName || '',
      note: String(b.visitNote || '').slice(0, 600), photos: (b.visitPhotos || []).slice(0, 3),
    }));
}

/** Link de la página que abre la reserva con servicio, profesional y (si se pasa) día y hora: igual que bookLink en agenda-pro.js */
export function deepBookingLink(storeUrl: string, o: { staffId?: string | null; serviceId?: string | null; dateKey?: string; startMin?: number }) {
  if (!storeUrl) return '';
  const q = [o.staffId && o.staffId !== 'ANY' ? 'con=' + encodeURIComponent(o.staffId) : '', o.serviceId ? 's=' + encodeURIComponent(o.serviceId) : '',
    o.dateKey ? 'd=' + o.dateKey : '', o.startMin != null && o.dateKey ? 't=' + hhmm(o.startMin) : ''].filter(Boolean).join('&');
  if (!q) return storeUrl;
  const [base, hash] = storeUrl.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}${q}${hash ? '#' + hash : ''}`;
}

const first = (n?: string) => String(n || '').trim().split(/\s+/)[0] || '';
const dayWord = (dateKey: string) => { const l = dayLabel(dateKey); return l.startsWith('Hoy') ? 'hoy' : l.startsWith('Mañana') ? 'mañana' : 'el ' + l.toLowerCase(); };

/** Mensaje "te toca" para mandar a mano por WhatsApp */
export function comebackText(c: AgendaClient, businessName: string, link: string, today: string) {
  const weeks = c.lastVisit ? Math.round(daysSince(c.lastVisit, today) / 7) : 0;
  const ago = weeks >= 2 ? `Ya pasaron ${weeks} semanas de tu último ${c.lastStaffName ? `turno con ${first(c.lastStaffName)}` : 'turno'}` : 'Ya te toca volver';
  return `Hola ${first(c.name)}! ${ago}${businessName ? ` en ${businessName}` : ''}. ¿Te reservo? Elegí el horario acá 👉 ${link}`;
}
/** Mensaje de lugar libre para un anotado de la lista de espera (igual que freedText en agenda-pro.js) */
export function freedText(e: WaitlistEntry, businessName: string, link: string, offer: { dateKey: string; startMin: number; staffName?: string }, kind?: string | null) {
  return `Hola ${first(e.name)}! Se liberó un turno en ${businessName || 'el local'}: ${dayWord(offer.dateKey)} a las ${hhmm(offer.startMin)}${kind ? withWho(kind, offer.staffName) : offer.staffName ? ` con ${first(offer.staffName)}` : ''} (${e.serviceName || 'turno'}). ¿Lo tomás? Reservalo acá: ${link}`;
}
/** Mensaje para el que vino seguido y dejó de venir */
export function missYouText(c: AgendaClient, businessName: string, link: string) {
  return `Hola ${first(c.name)}! Hace un tiempo que no te vemos${businessName ? ` por ${businessName}` : ''}. ¿Te reservamos un turno? 👉 ${link}`;
}
/** Saludo de cumpleaños, para mandar a mano por WhatsApp */
export function birthdayText(c: AgendaClient, businessName: string, link: string, days: number) {
  return `${days === 0 ? `¡Feliz cumple, ${first(c.name)}! 🎂` : `¡Hola ${first(c.name)}! Se viene tu cumple 🎂`}${businessName ? ` Te saluda el equipo de ${businessName}.` : ''}${link ? ` Si querés venir a festejarlo con un turno, reservá acá 👉 ${link}` : ''}`;
}
/** El link de reseñas de Google del comercio, si sirve (mismo control que reviewUrlOf de firebase/functions/agenda-emails.js) */
export function reviewUrlOf(agenda: AgendaConfig) {
  const u = String(agenda.reviewUrl || '').trim();
  return /^https:\/\/([a-z0-9-]+\.)*(google\.[a-z.]+|g\.page|goo\.gl)\//i.test(u) ? u : '';
}
/** Pedido de reseña: sin ofrecer nada a cambio ni sugerir cuántas estrellas (reglas de Google) */
export function reviewText(name: string, businessName: string, url: string) {
  return `¡Hola${name.trim() ? ` ${first(name)}` : ''}! Gracias por venir${businessName ? ` a ${businessName}` : ''}. Si tenés 30 segundos, tu reseña en Google nos ayuda un montón 👉 ${url}`;
}
/** Qué día se le pidió la reseña por este turno (WhatsApp o email), o null */
export function reviewAskedOn(b: Booking): string | null {
  const ms = (v: any) => v?.toMillis?.() ?? (Number(v) || 0), at = Math.max(ms(b.reviewWaAt), ms(b.emails?.review));
  return at ? localNow(at).dateKey : null;
}
/** Para el que vino hace poco por primera vez */
export function welcomeText(c: AgendaClient, businessName: string, link: string) {
  return `¡Hola ${first(c.name)}! Gracias por elegirnos${businessName ? `, te escribimos de ${businessName}` : ''}. ¿Cómo te fue?${link ? ` Cuando quieras volver, reservá acá 👉 ${link}` : ''}`;
}
