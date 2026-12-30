// SOLO DESARROLLO: reemplaza a services/agenda en /reel-tienda.html (ver vite.reel.config.ts).
// Los turnos viven en memoria, con algunos de ejemplo para hoy y mañana.
import { dueOf, prizePatch } from '../services/agendaCore';
import { localNow, addDays, weekday, startAtMs, dayLabel, hhmm, clientKeyOf, aggregateClient, type AgendaService, type AgendaStaff, type Booking, type BookingStatus, type AgendaClient, type StaffPrivate, type AgendaHold } from '../services/agendaCore';

export * from '../services/agendaCore';

const today = localNow().dateKey;
// ?rubro=pelu: un estudio de peluquería y barbería ("Estudio Norte") con los recordatorios automáticos funcionando
export const PELU = new URLSearchParams(location.search).get('rubro') === 'pelu';
const t = (id: string, day: number, hora: string, dur: number, staff: 'm' | 's', svc: [string, string, number], name: string, phone: string, extra: Partial<Booking> = {}): Booking => {
  const [h, m] = hora.split(':').map(Number);
  const startMin = h * 60 + m;
  return { id, kind: 'booking', dateKey: addDays(today, day), startMin, endMin: startMin + dur, staffId: staff, staffName: staff === 'm' ? 'Diego' : 'Sofi',
    serviceId: svc[0], serviceName: svc[1], price: svc[2], customerName: name, customerPhone: phone, status: 'CONFIRMED', source: 'online', code: id.toUpperCase().padEnd(4, 'X'), ...extra };
};
const CORTE: [string, string, number] = ['corte', 'Corte', 15000], COLOR: [string, string, number] = ['color', 'Color', 38000];
const BARBA: [string, string, number] = ['barba', 'Corte y barba', 19000];
const confirmo = { remindedAt: 1, remindedBy: 'auto' as const, reminder: { status: 'read' as const }, clientConfirmedAt: 1 };
const PELU_LIST: Booking[] = [
  t('p1', 0, '09:30', 45, 'm', CORTE, 'Nicolás Díaz', '221 555-0101', { ...confirmo, staffPicked: true, channel: 'instagram' }),
  t('p2', 0, '10:30', 90, 's', COLOR, 'Flor Ríos', '221 555-0102', confirmo),
  t('p3', 0, '11:00', 45, 'm', BARBA, 'Juan Paz', '221 555-0103', { ...confirmo, firstTime: true, channel: 'google' }),
  { id: 'pb', kind: 'block', dateKey: today, startMin: 780, endMin: 840, staffId: 'ALL', status: 'BLOCK', reason: 'Almuerzo' },
  t('p4', 0, '14:00', 45, 'm', CORTE, 'Valentina Medina', '221 555-0104', { ...confirmo, seriesId: 'sv' }),
  t('p5', 0, '15:00', 45, 's', CORTE, 'Matías Gómez', '221 555-0105', { remindedAt: 1, remindedBy: 'auto', reminder: { status: 'read' } }),
  t('p6', 0, '17:00', 45, 'm', BARBA, 'Lucas Torres', '221 555-0106', { ...confirmo, customerNote: 'Viene con el hijo', staffPicked: true }),
  t('p7', 0, '18:00', 90, 's', COLOR, 'Caro Sosa', '221 555-0107', confirmo),
  t('p8', 1, '10:00', 45, 'm', CORTE, 'Julián Herrera', '221 555-0108', { remindedAt: 1, remindedBy: 'auto', reminder: { status: 'delivered' } }),
  t('p9', 1, '12:00', 90, 's', COLOR, 'Pau Acosta', '221 555-0109', confirmo),
  t('h1', -7, '10:00', 45, 'm', CORTE, 'Nicolás Díaz', '221 555-0101', { status: 'DONE', payment: { method: 'Mercado Pago', amount: 15000 } }),
  t('h2', -3, '16:00', 90, 's', COLOR, 'Caro Sosa', '221 555-0107', { status: 'DONE', payment: { method: 'Transferencia', amount: 38000 }, firstTime: true, channel: 'whatsapp' }),
  t('h3', -1, '11:00', 45, 'm', BARBA, 'Lucas Torres', '221 555-0106', { status: 'DONE', payment: { method: 'Efectivo', amount: 12000 } }),
  // Agenda Pro: historia para "te toca", "en riesgo" y la ficha
  t('h4', -28, '10:00', 45, 'm', CORTE, 'Nicolás Díaz', '221 555-0101', { status: 'DONE', payment: { method: 'Efectivo', amount: 15000 }, visitNote: 'Degradé en 1 a los costados, arriba tijera 3 cm. Raya al costado izquierdo.' }),
  t('h5', -49, '10:00', 45, 'm', CORTE, 'Nicolás Díaz', '221 555-0101', { status: 'DONE', payment: { method: 'Efectivo', amount: 15000 }, firstTime: true, channel: 'instagram' }),
  t('h6', -44, '18:00', 45, 'm', CORTE, 'Tomás Ríos', '221 555-0110', { status: 'DONE', payment: { method: 'Efectivo', amount: 15000 }, firstTime: true, channel: 'instagram' }),
  t('h7', -23, '18:00', 45, 'm', CORTE, 'Tomás Ríos', '221 555-0110', { status: 'DONE', payment: { method: 'Mercado Pago', amount: 15000 }, visitNote: 'Fade alto, línea marcada. Pide que no le toquen la barba.' }),
  // El mismo cliente cargado a mano sin teléfono: para "clientes repetidos"
  t('dup', -12, '10:00', 45, 's', CORTE, 'Martina Gil', '', { status: 'DONE', source: 'manual', payment: { method: 'Efectivo', amount: 15000 } }),
  t('h8', -150, '12:00', 45, 's', CORTE, 'Martina Gil', '221 555-0111', { status: 'DONE', payment: { method: 'Efectivo', amount: 15000 } }),
  t('h9', -120, '12:00', 45, 's', CORTE, 'Martina Gil', '221 555-0111', { status: 'DONE', payment: { method: 'Efectivo', amount: 15000 } }),
  t('h10', -90, '12:00', 90, 's', COLOR, 'Martina Gil', '221 555-0111', { status: 'DONE', payment: { method: 'Transferencia', amount: 38000 } }),
];
// Tarjeta de turnos: Lucas la completó y hoy usa el premio, Valentina lo tiene ganado sin usar, Juan la completa hoy
const vino = (id: string, n: number, staff: 'm' | 's', name: string, phone: string) => Array.from({ length: n }, (_, i) => t(`${id}${i}`, -14 * (i + 1) - 4, '12:00', 45, staff, CORTE, name, phone, { status: 'DONE', payment: { method: 'Efectivo', amount: 15000 } }));
PELU_LIST.push(...vino('lt', 4, 'm', 'Lucas Torres', '221 555-0106'), ...vino('vm', 5, 'm', 'Valentina Medina', '221 555-0104'), ...vino('jp', 4, 'm', 'Juan Paz', '221 555-0103'));
{ const x = PELU_LIST.find((b) => b.id === 'p6')!; Object.assign(x, { price: 0, loyalty: { percent: 100, full: 19000 } }); Object.assign(PELU_LIST.find((b) => b.id === 'p5')!, { firstTime: true }); }
let list: Booking[] = [
  { id: 'b1', kind: 'booking', dateKey: today, startMin: 600, endMin: 660, staffId: 'a', staffName: 'Mía', serviceId: 's1', serviceName: 'Asesoría de imagen', price: 25000, customerName: 'Carla Gómez', customerPhone: '11 5555-0004', status: 'CONFIRMED', source: 'online', code: 'K7PZ', remindedAt: 1, remindedBy: 'auto', reminder: { status: 'read' }, clientConfirmedAt: 1 },
  { id: 'b2', kind: 'booking', dateKey: today, startMin: 690, endMin: 720, staffId: 'a', staffName: 'Mía', serviceId: 's2', serviceName: 'Arreglo de ruedo', price: 6000, customerName: 'Lucía Fernández', customerPhone: '11 4444-1234', status: 'PENDING', source: 'online', code: 'Q2M8', customerNote: 'Son dos jeans' },
  { id: 'b3', kind: 'block', dateKey: today, startMin: 780, endMin: 840, staffId: 'ALL', status: 'BLOCK', reason: 'Almuerzo' },
  { id: 'b4', kind: 'booking', dateKey: today, startMin: 900, endMin: 960, staffId: 'b', staffName: 'Lucía', serviceId: 's1', serviceName: 'Asesoría de imagen', price: 25000, customerName: 'Sofía Ruiz', customerPhone: '11 3333-9876', status: 'CONFIRMED', source: 'manual', code: 'AB12', remindedAt: 1, remindedBy: 'auto', reminder: { status: 'read' } },
  { id: 'h1', kind: 'booking', dateKey: addDays(today, -6), startMin: 600, endMin: 660, staffId: 'a', staffName: 'Mía', serviceId: 's1', serviceName: 'Asesoría de imagen', price: 25000, customerName: 'Carla Gómez', customerPhone: '11 5555-0004', status: 'DONE', source: 'online', code: 'H1H1', payment: { method: 'Transferencia', amount: 25000 } },
  { id: 'h2', kind: 'booking', dateKey: addDays(today, -2), startMin: 720, endMin: 750, staffId: 'b', staffName: 'Lucía', serviceId: 's2', serviceName: 'Arreglo de ruedo', price: 6000, customerName: 'Sofía Ruiz', customerPhone: '11 3333-9876', status: 'DONE', source: 'manual', code: 'H2H2', payment: { method: 'Efectivo', amount: 6000 } },
  { id: 'h3', kind: 'booking', dateKey: addDays(today, -1), startMin: 660, endMin: 720, staffId: 'a', staffName: 'Mía', serviceId: 's1', serviceName: 'Asesoría de imagen', price: 25000, customerName: 'Martina López', customerPhone: '11 7777-2020', status: 'NO_SHOW', source: 'online', code: 'H3H3' },
  { id: 'b5', kind: 'booking', dateKey: addDays(today, 1), startMin: 630, endMin: 690, staffId: 'b', staffName: 'Lucía', serviceId: 's1', serviceName: 'Asesoría de imagen', price: 25000, customerName: 'Valentina Paz', customerPhone: '11 2222-1111', status: 'CONFIRMED', source: 'online', code: 'ZX45' },
];
// ?cobrado=1: la barbería al final del día, con cobros de los dos profesionales
if (new URLSearchParams(location.search).get('cobrado')) for (const [id, method] of [['p1', 'Efectivo'], ['p2', 'Efectivo'], ['p3', 'Efectivo'], ['p4', 'Transferencia'], ['p5', 'Mercado Pago']] as const) {
  const b = PELU_LIST.find((x) => x.id === id)!; Object.assign(b, { status: 'DONE', payment: { method, amount: b.price } });
}
if (PELU) list = PELU_LIST;
// ?rubro=canchas | ?rubro=lavadero
const RUBRO = new URLSearchParams(location.search).get('rubro');
const bk = (id: string, day: number, hora: string, dur: number, staff: [string, string], svc: [string, string, number], name: string, extra: Partial<Booking> = {}): Booking => {
  const [h, m] = hora.split(':').map(Number); const s = h * 60 + m;
  return { id, kind: 'booking', dateKey: addDays(today, day), startMin: s, endMin: s + dur, staffId: staff[0], staffName: staff[1], serviceId: svc[0], serviceName: svc[1], price: svc[2], customerName: name, customerPhone: '11 5555-01' + id.slice(-2).replace(/\D/g, '1'), status: 'CONFIRMED', source: 'online', code: id.toUpperCase().padEnd(4, 'X'), ...extra };
};
const sena = (n: number): Partial<Booking> => ({ deposit: { status: 'paid', amount: n, paidAmount: n } as any });
if (RUBRO === 'canchas') {
  const c1: [string, string] = ['c1', 'Cancha 1'], c2: [string, string] = ['c2', 'Cancha 2'], g: [string, string] = ['g', 'Cancha grande'], p: [string, string] = ['p', 'Pádel'];
  const f5: [string, string, number] = ['f5', 'Fútbol 5', 40000], n5: [string, string, number] = ['f5', 'Fútbol 5', 48000], f8: [string, string, number] = ['f8', 'Fútbol 8', 84000], pd: [string, string, number] = ['pd', 'Pádel', 28000];
  const pago = (amount: number): Partial<Booking> => ({ status: 'DONE', payment: { method: 'Transferencia', amount } });
  list = [
    bk('x01', 0, '16:00', 60, c1, f5, 'Escuelita Los Pibes', { seriesId: 's', ...pago(40000) }), bk('x02', 0, '17:00', 60, c1, f5, 'Escuelita Los Pibes', { seriesId: 's', ...pago(40000) }),
    bk('x03', 0, '18:00', 60, c2, f5, 'Nico Díaz', sena(10000)), bk('x04', 0, '19:00', 60, c1, f5, 'Leandro Paz', sena(10000)), bk('x05', 0, '19:00', 60, c2, f5, 'Los del laburo', { seriesId: 's2' }),
    bk('x06', 0, '20:00', 60, g, f8, 'Torneo de veteranos', { seriesId: 's3', ...sena(21000) }), bk('x07', 0, '21:00', 60, c1, n5, 'Fede Sosa', sena(12000)), bk('x08', 0, '22:00', 60, c2, n5, 'Matías Gil'),
    bk('x09', 0, '18:00', 90, p, pd, 'Caro y Juli', sena(7000)), bk('x10', 0, '19:30', 90, p, pd, 'Tomás Ríos', { seriesId: 's4' }), bk('x11', 1, '00:00', 60, c1, n5, 'Los de la trasnoche'),
    bk('x12', 1, '20:00', 60, c1, n5, 'Pablo Núñez', sena(12000)), bk('x13', 2, '20:00', 60, c2, n5, 'Rama Vega', sena(12000)),
  ];
} else if (RUBRO === 'lavadero') {
  const b1: [string, string] = ['b1', 'Box 1'], b2: [string, string] = ['b2', 'Box 2'], ago = (m: number) => Date.now() - m * 60000;
  const car = (plate: string, model: string, sizeId: string, sizeName: string): Partial<Booking> => ({ vehicle: { plate, model }, sizeId, sizeName });
  const now = localNow().min, at = (d: number) => hhmm(Math.max(0, Math.min(1380, Math.round((now + d) / 30) * 30)));
  const la: [string, string, number] = ['lav', 'Lavado · Auto', 18000], lc: [string, string, number] = ['lav', 'Lavado · Camioneta o SUV + Cera', 34000], co: [string, string, number] = ['com', 'Lavado completo · Auto', 32000], mo: [string, string, number] = ['lav', 'Lavado · Moto', 12000];
  list = [
    bk('w01', 0, at(-150), 45, b1, la, 'Marcela Ortiz', { ...car('AC456BD', 'Peugeot 208 blanco', 'auto', 'Auto'), status: 'DONE', payment: { method: 'Efectivo', amount: 18000 } }),
    bk('w02', 0, at(-120), 45, b2, la, 'Hugo Ferreyra', { ...car('KJM234', 'Corsa verde', 'auto', 'Auto'), status: 'DONE', payment: { method: 'Transferencia', amount: 18000 } }),
    bk('w03', 0, at(-90), 90, b1, co, 'Silvina Toledo', { ...car('AE781KP', 'Cronos gris', 'auto', 'Auto'), stage: 'ready', stageAt: ago(6), ...sena(8000) }),
    bk('w04', 0, at(-30), 80, b2, lc, 'Ramiro Castro', { ...car('AF102XT', 'Amarok negra', 'cam', 'Camioneta o SUV'), stage: 'washing', stageAt: ago(34) }),
    bk('w05', 0, at(-30), 30, b1, mo, 'Lucas Ibarra', { ...car('A123BCD', 'Tornado roja', 'moto', 'Moto'), stage: 'washing', stageAt: ago(41) }),
    bk('w06', 0, at(0), 45, b1, la, 'AB890GH', { ...car('AB890GH', 'Gol Trend gris', 'auto', 'Auto'), customerPhone: '', stage: 'arrived', stageAt: ago(9), walkIn: true, source: 'manual' }),
    bk('w07', 0, at(30), 45, b2, la, 'Natalia Bravo', car('AD345LM', 'Onix azul', 'auto', 'Auto')), bk('w08', 0, at(60), 60, b1, lc, 'Esteban Luna', { ...car('AG667RW', 'Taos blanca', 'cam', 'Camioneta o SUV'), ...sena(8000) }), bk('w09', 0, at(90), 45, b2, la, 'Pilar Giménez'),
    bk('w10', 1, '09:00', 45, b1, la, 'Jorge Molina', car('OPQ543', 'Focus gris', 'auto', 'Auto')), bk('w11', -14, '10:00', 45, b1, la, 'Natalia Bravo', { ...car('AD345LM', 'Onix azul', 'auto', 'Auto'), status: 'DONE', payment: { method: 'Efectivo', amount: 18000 } }),
  ];
}
// ?pagos=1: un turno pagado dos veces y otro con el pago desconocido, para revisar cómo se ven
if (PELU && /[?&]pagos=1/.test(location.search)) {
  const ms = Date.now() - 3600000, at = { toMillis: () => ms } as any, now = list.filter((b) => b.dateKey === today && b.kind === 'booking');
  if (now[0]) now[0].deposit = { status: 'paid', amount: now[0].price || 0, paidAmount: now[0].price || 0, paidAt: at, extraPayments: [{ id: '2', amount: now[0].price || 0, at: ms + 60000 }] };
  if (now[1]) now[1].deposit = { status: 'refunded', amount: now[1].price || 0, paidAt: at, refundedAmount: now[1].price || 0, refundedAt: at, refundReason: 'charged_back' };
}
const subs = new Set<() => void>();
const notes: Record<string, string> = {};
const clientPatch: Record<string, Partial<AgendaClient>> = PELU ? { p2215550101: { birth: `1994${today.slice(4)}` }, p2215550107: { birth: `1988${addDays(today, 6).slice(4)}` } } : {};
// Lo que en producción hace la función ventraBookingWritten: el resumen de cada cliente
const clientsNow = (): AgendaClient[] => {
  const groups = new Map<string, Booking[]>();
  for (const b of list) { const k = clientKeyOf(b); if (k) groups.set(k, [...(groups.get(k) || []), b]); }
  return [...groups].map(([key, l]) => ({ key, note: notes[key] || '', ...aggregateClient(l, today)!, ...clientPatch[key] }));
};
const emit = () => subs.forEach((f) => f());

// ?pro=<id>: como la nube con un profesional, solo sus turnos y los bloqueos de todo el local
const PRO = new URLSearchParams(location.search).get('pro');
const mine = (b: Booking) => !PRO || PRO.startsWith('desk-') || b.staffId === PRO || b.staffId === 'ALL';
export function subscribeBookings(_storeId: string, fromKey: string, toKey: string, onChange: (l: Booking[]) => void) {
  const f = () => onChange(list.filter((b) => mine(b) && b.dateKey >= fromKey && b.dateKey <= toKey).sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin));
  subs.add(f); setTimeout(f, 50);
  return () => { subs.delete(f); };
}
// Un cliente reservando ahora en la página (se vence en 4 minutos, como en la nube)
export function subscribeHolds(_storeId: string, fromKey: string, toKey: string, onChange: (l: AgendaHold[]) => void) {
  const until = { toMillis: () => HOLD_AT + 4 * 60000 };
  const l: AgendaHold[] = PELU ? [{ id: 'hold1', dateKey: today, startMin: 960, endMin: 1005, staffId: 's', staffName: 'Sofi', serviceName: 'Corte', until }] : [];
  setTimeout(() => onChange(l.filter((h) => h.dateKey >= fromKey && h.dateKey <= toKey)), 60);
  return () => {};
}
const HOLD_AT = Date.now();
export function subscribePending(_storeId: string, onChange: (l: Booking[]) => void) {
  const f = () => onChange(list.filter((b) => mine(b) && b.status === 'PENDING' && b.dateKey >= today).sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin));
  subs.add(f); setTimeout(f, 50);
  return () => { subs.delete(f); };
}
/** Cobros por el momento en que entró la plata: los de prueba sin fecha cuentan al terminar el turno (y la seña, el día antes) */
export function subscribePaidBetween(_storeId: string, fromMs: number, toMs: number, onChange: (l: Booking[]) => void, _e?: any, staffId?: string) {
  const ts = (ms: number) => ({ toMillis: () => ms });
  const f = () => onChange(list.filter((b) => b.kind === 'booking' && (!staffId || b.staffId === staffId) && (b.payment || b.deposit?.status === 'paid')).map((b) => ({
    ...b,
    ...(b.payment ? { payment: { ...b.payment, at: b.payment.at || ts(startAtMs(b.dateKey, b.endMin)) } } : {}),
    ...(b.deposit ? { deposit: { ...b.deposit, paidAt: b.deposit.paidAt || ts(startAtMs(b.dateKey, b.startMin) - 86400000) } } : {}),
  } as Booking)).filter((b) => {
    const p = b.payment?.at?.toMillis(), d = b.deposit?.status === 'paid' ? b.deposit.paidAt?.toMillis() : undefined;
    return (p != null && p >= fromMs && p < toMs) || (d != null && d >= fromMs && d < toMs);
  }));
  subs.add(f); setTimeout(f, 50);
  return () => { subs.delete(f); };
}
// Cierres de caja: en localStorage, para probar el del profesional y verlo como dueño
const CK = 'reel_closings';
const closingsNow = (): any[] => JSON.parse(localStorage.getItem(CK) || '[]').map((c: any) => ({ ...c, closedAt: { toMillis: () => c.closedAt } }));
const putClosings = (l: any[]) => { localStorage.setItem(CK, JSON.stringify(l.map((c) => ({ ...c, closedAt: c.closedAt.toMillis() })))); emit(); };
export function subscribeCashClosings(_s: string, dateKey: string, onChange: (l: any[]) => void, _e?: any, staffId?: string) {
  const f = () => onChange(closingsNow().filter((c) => c.dateKey === dateKey && (!staffId || c.staffId === staffId)));
  subs.add(f); setTimeout(f, 50);
  return () => { subs.delete(f); };
}
export async function saveCashClosing(_s: string, c: any) { putClosings([...closingsNow(), { ...c, id: `${c.dateKey}_${c.staffId}`, closedAt: { toMillis: () => Date.now() } }]); }
export async function deleteCashClosing(_s: string, c: any) { putClosings(closingsNow().filter((x) => x.id !== c.id)); }
export async function createManualBooking(_s: string, b: { dateKey: string; startMin: number; service: AgendaService; staff: AgendaStaff; customerName: string; customerPhone?: string; customerNote?: string; more?: Partial<Booking> }) {
  list = [...list, { id: 'm' + Date.now() + list.length, ...JSON.parse(JSON.stringify(b.more || {})), kind: 'booking', dateKey: b.dateKey, startMin: b.startMin, endMin: b.startMin + b.service.durationMin, staffId: b.staff.id, staffName: b.staff.name, serviceId: b.service.id, serviceName: b.service.name, price: b.service.price, customerName: b.customerName, customerPhone: b.customerPhone, customerNote: b.customerNote, status: 'CONFIRMED', source: 'manual', code: 'NEW1', ...((b as any).channel ? { channel: (b as any).channel } : {}), ...((b as any).firstTime ? { firstTime: true } : {}), ...((b as any).prize ? prizePatch(b.service.price, (b as any).prize) : {}) }];
  emit(); void startAtMs;
}
export async function createBlock(_s: string, b: { dateKey: string; startMin: number; endMin: number; staffId: string; staffName?: string; reason?: string }) {
  list = [...list, { id: 'k' + Date.now() + list.length, kind: 'block', status: 'BLOCK', ...b }]; emit();
}
export async function setBookingStatus(_s: string, id: string, status: BookingStatus) { list = list.map((b) => (b.id === id ? { ...b, status } : b)); emit(); }
export async function chargeBooking(_s: string, b: Booking, payment: { method: string; amount: number }, when?: Date) { const at = { toMillis: () => (when ? when.getTime() : Date.now()) }; list = list.map((x) => (x.id === b.id ? { ...x, status: 'DONE', payment: { ...payment, at } } : x)); emit(); }
export async function applyPrize(_s: string, b: Booking, percent: number) { list = list.map((x) => (x.id === b.id ? { ...x, ...prizePatch(x.price, percent) } : x)); emit(); }
export async function markReviewAsked(_s: string, b: Booking) { list = list.map((x) => (x.id === b.id ? { ...x, reviewWaAt: Date.now() } : x)); emit(); }
export async function setBonus(_s: string, b: Booking, on: boolean) { list = list.map((x) => (x.id === b.id ? { ...x, bonus: on ? 1 : undefined } : x)); emit(); }
export async function removePrize(_s: string, b: Booking) { list = list.map((x) => (x.id === b.id ? { ...x, price: x.loyalty?.full ?? x.price, loyalty: undefined } : x)); emit(); }
export async function waBotBuy(_s: string) { return 'https://www.mercadopago.com.ar'; }
export async function waBotCancel(_s: string): Promise<WaBot> { return waBotStatus(_s); }
export async function unchargeBooking(_s: string, b: Booking) { list = list.map((x) => (x.id === b.id ? { ...x, payment: undefined } : x)); emit(); }
export function subscribeClients(_s: string, onChange: (l: AgendaClient[]) => void) {
  // En Números: clientes con más historia, para que se vea un logro
  const f = () => onChange(NUMEROS() ? clientsNow().map((c) => ({ ...c, visits: (c.visits || 0) + 14 })) : clientsNow());
  subs.add(f); setTimeout(f, 50);
  return () => { subs.delete(f); };
}
export async function fetchClientBookings(_s: string, key: string) {
  return list.filter((b) => clientKeyOf(b) === key).sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.startMin - a.startMin);
}
export async function saveClientNote(_s: string, c: AgendaClient, note: string) { notes[c.key] = note; emit(); }
export async function hasAnyBooking() { return list.some((b) => b.kind === 'booking'); }
export async function rebuildClients() { return clientsNow().length; }
export async function fetchBookingsRange(_s: string, fromKey: string, toKey: string) {
  const all = [...list, ...(NUMEROS() ? history() : [])];
  return all.filter((b) => mine(b) && b.dateKey >= fromKey && b.dateKey <= toKey).sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
}
// Pantalla Números: 90 días de turnos viejos inventados (más jueves y viernes a la tarde), solo ahí
const NUMEROS = () => location.hash.includes('/agenda/numeros') || location.search.includes('historia=1');
let past: Booking[] | null = null;
function history(): Booking[] {
  if (past) return past;
  const today = localNow().dateKey, out: Booking[] = [];
  let seed = 7; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const names = ['Nico', 'Juan', 'Fede', 'Tomi', 'Lucas', 'Martín', 'Seba', 'Agus', 'Pablo', 'Leo', 'Bruno', 'Facu', 'Mati', 'Santi', 'Gonza'];
  for (let i = 1; i <= 90; i++) {
    const d = addDays(today, -i), wd = weekday(d);
    if (wd === 0) continue;
    const n = (wd === 4 || wd === 5 ? 9 : wd === 1 ? 3 : 6) + Math.floor(rnd() * 3) - (i > 40 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const h = wd === 1 ? 15 + Math.floor(rnd() * 5) : rnd() < 0.6 ? 16 + Math.floor(rnd() * 4) : 10 + Math.floor(rnd() * 6);
      const st = rnd() < 0.55 ? { id: 'm', name: 'Diego' } : { id: 's', name: 'Sofi' };
      const svc = rnd() < 0.6 ? ['Corte', 15000] as const : rnd() < 0.5 ? ['Corte y barba', 19000] as const : ['Color', 38000] as const;
      const who = names[Math.floor(rnd() * names.length)] + ' ' + String.fromCharCode(65 + Math.floor(rnd() * 20)) + '.';
      out.push({ id: `h${i}-${k}`, kind: 'booking', dateKey: d, startMin: h * 60, endMin: h * 60 + 45, status: rnd() < 0.05 ? 'NO_SHOW' : 'DONE', staffId: st.id, staffName: st.name, serviceId: svc[0], serviceName: svc[0], price: svc[1], customerName: who, customerPhone: '221555' + String(Math.floor(rnd() * 9000) + 1000) } as Booking);
    }
  }
  return (past = out);
}
export async function waRemindersAvailable() { return true; }
export async function markReminded(_s: string, id: string) { list = list.map((b) => (b.id === id ? { ...b, remindedAt: Date.now() } : b)); emit(); }
export async function rescheduleBooking(_s: string, b: Booking, to: { dateKey: string; startMin: number; staff: AgendaStaff; price?: number }) {
  list = list.map((x) => (x.id === b.id ? { ...x, dateKey: to.dateKey, startMin: to.startMin, endMin: to.startMin + (x.endMin - x.startMin), staffId: to.staff.id, staffName: to.staff.name, movedFrom: { dateKey: x.dateKey, startMin: x.startMin }, ...(to.price != null ? { price: to.price } : {}) } : x));
  emit();
  return list.find((x) => x.id === b.id)!;
}
export async function deleteBooking(_s: string, id: string) { list = list.filter((b) => b.id !== id); emit(); }
export function whatsappToCustomer(b: Booking, businessName: string, kind: string) {
  return `https://wa.me/549${(b.customerPhone || '').replace(/\D/g, '')}?text=${encodeURIComponent(`${kind} ${businessName} ${dayLabel(b.dateKey)} ${hhmm(b.startMin)}`)}`;
}

// Lo que el servicio real tiene y esta vista no necesita simular de verdad
export type { WaUsage } from '../services/agenda';
let waDemo = {
  enabled: false, used: 0, amount: 0, cap: 15000, balance: 0, overdue: false, price: 100,
  caps: [5000, 10000, 15000, 20000, 30000, 50000], defaultCap: 15000, whyNot: '', byDebit: true, planAmount: 19900 as number | null, paidUntil: new Date(Date.now() + 12 * 864e5).toISOString(),
};
export async function waUsage(action = 'status', cap?: number) {
  if (action !== 'status') waDemo = { ...waDemo, enabled: action === 'enable', cap: cap || waDemo.cap, ...(action === 'enable' ? { used: 37, amount: 3700, balance: 3700 } : {}) };
  return waDemo;
}
export async function payWaUsage(): Promise<string> { return 'https://www.mercadopago.com.ar'; }
export function seriesDates(b: { dateKey: string }, everyWeeks: number, times: number) {
  return { ok: Array.from({ length: times }, (_, i) => addDays(b.dateKey, i * 7 * everyWeeks)), taken: [] as string[] };
}
export async function createSeries(s: string, b: Parameters<typeof createManualBooking>[1], days: string[]) {
  for (const dateKey of days) await createManualBooking(s, { ...b, dateKey });
  return 's_reel';
}
export async function seriesUpcoming(): Promise<Booking[]> { return []; }
export async function cancelBookings(_s: string, l: Booking[]) { const ids = new Set(l.map((x) => x.id)); list = list.map((b) => (ids.has(b.id) ? { ...b, status: 'CANCELLED' } : b)); emit(); }
export async function setWashStage(_s: string, id: string, stage: any) { list = list.map((b) => (b.id === id ? { ...b, stage: stage || undefined, stageAt: stage ? Date.now() : undefined } : b)); emit(); }
export async function setArrived(_s: string, id: string, on: boolean) { list = list.map((b) => (b.id === id ? { ...b, arrivedAt: on ? Date.now() : undefined } : b)); emit(); }
export async function attendBooking(s: string, b: Booking) { const due = dueOf(b); return due > 0 ? chargeBooking(s, b, { method: 'Efectivo', amount: due }) : setBookingStatus(s, b.id, 'DONE'); }
export async function changePayment(_s: string, b: Booking, p: { method: string; amount: number }) { list = list.map((x) => (x.id === b.id ? { ...x, payment: { ...x.payment, ...p } } : x)); emit(); }
export async function forgiveNoShows(_s: string, c: AgendaClient) { __patchClient(c.key, { noShowForgiven: c.noShows || 0 }); emit(); }
export async function saveMyGoal(goal: number) { await saveStaffPrivate('', PRO || 'm', { goal }); }
export async function sendTestEmail() { await new Promise((r) => setTimeout(r, 500)); return 'hola@ejemplo.com'; }
export async function markRain(_s: string, id: string) { list = list.map((b) => (b.id === id ? { ...b, rainAt: Date.now() as any } : b)); emit(); }
export async function bookingsByPlate(_s: string, plate: string) { return list.filter((b) => b.vehicle?.plate === plate).sort((a, b) => b.dateKey.localeCompare(a.dateKey)); }
export async function fetchBooking(_s: string, id: string) { return list.find((b) => b.id === id) || null; }

// Permisos y forma de cobro de cada profesional (en memoria)
let staffPriv: Record<string, StaffPrivate> = {
  s: { perms: { hours: true, phones: true, earnings: true }, pay: { mode: 'commission', pct: 50 } },
  m: { pay: { mode: 'chair', amount: 60000, every: 'week' } },
};
const privSubs = new Set<() => void>();
export function subscribeStaffPrivate(_s: string, staffId: string | null, onChange: (m: Record<string, StaffPrivate>) => void) {
  const f = () => onChange(staffId ? (staffPriv[staffId] ? { [staffId]: staffPriv[staffId] } : {}) : { ...staffPriv });
  privSubs.add(f); setTimeout(f, 30);
  return () => { privSubs.delete(f); };
}
export async function saveStaffPrivate(_s: string, staffId: string, data: StaffPrivate) {
  staffPriv = { ...staffPriv, [staffId]: { ...staffPriv[staffId], ...data } };
  privSubs.forEach((f) => f());
}
export async function saveMyHours() { await new Promise((r) => setTimeout(r, 300)); }
export async function createDaysOff(_s: string, b: { fromKey: string; toKey: string; staffId: string; staffName?: string; reason?: string }) {
  let n = 0;
  for (let k = b.fromKey; k <= b.toKey && n < 62; k = addDays(k, 1), n++) {
    list = [...list, { id: 'off' + k + b.staffId, kind: 'block', dateKey: k, startMin: 0, endMin: 1440, staffId: b.staffId, staffName: b.staffName, reason: b.reason, status: 'BLOCK' } as any];
  }
  emit();
  return n;
}

// Agenda Pro (reelAgendaProMock.ts): leer y cambiar los turnos de prueba
export const __bookings = () => list;
export function __patchBooking(id: string, patch: Partial<Booking>) { list = list.map((b) => (b.id === id ? { ...b, ...patch } : b)); emit(); }
export function __onChange(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
export function __patchClient(key: string, patch: Partial<AgendaClient>) { clientPatch[key] = { ...clientPatch[key], ...patch }; emit(); }
// Bot de turnos por WhatsApp: sin conectar
export interface WaBot { allowed: boolean; connected: boolean; lost: boolean; enabled: boolean; display: string }
export async function waBotStatus(_s: string): Promise<WaBot> { return { allowed: true, connected: false, lost: false, enabled: false, display: '' }; }
export async function waBotConnect(_s: string) { return 'https://wa.me'; }
export async function waBotToggle(_s: string, enabled: boolean): Promise<WaBot> { return { allowed: true, connected: true, lost: false, enabled, display: '221 555-0000' }; }
export const bookingManageUrl = (b: Booking) => `https://ventra.store/turno/${b.id}`;
