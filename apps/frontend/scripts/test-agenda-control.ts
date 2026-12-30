// Lista de control de la agenda (services/agendaCheck.ts): una agenda bien cargada no dice nada y cada error se detecta.
//   npm run test:agenda-control
import assert from 'assert';
import { checkAgenda, readOk, splitOk, type CheckInput } from '../src/services/agendaCheck';

let ok = 0, bad = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`ok    ${name}`); } catch (e: any) { bad++; console.log(`FALLA ${name}\n      ${e.message}`); } };
const NOW = Date.parse('2027-02-01T12:00:00-03:00'); // lunes, sin feriados fijos en 30 días
const wk = (ranges: [string, string][] = [['09:00', '13:00'], ['15:00', '19:00']], open = [1, 2, 3, 4, 5, 6]) => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: open.includes(d), from: ranges[0][0], to: ranges[0][1], ranges: ranges.map(([from, to]) => ({ from, to })) }));
const good = (): CheckInput => ({
  nowMs: NOW, agendaOnly: true, bookings: [], mp: { connected: true }, wa: { enabled: true, amount: 0, cap: 15000, price: 100 }, access: ['a', 'b'],
  page: { businessName: 'Barbería', subdomain: 'barberia', whatsappNumber: '2215550100', address: 'Calle 1', logoUrl: 'x', isPublished: true },
  agenda: {
    enabled: true, kind: 'barberia', slotStepMin: 30, slotMode: 'auto', bufferMin: 0, minNoticeMin: 60, maxDaysAhead: 30, autoConfirm: true, cancelNoticeMin: 120, reviewUrl: 'https://g.page/r/abc/review', reminders: { enabled: true, when: 'hours3' },
    services: [{ id: 'corte', name: 'Corte', durationMin: 30, price: 18000 }, { id: 'barba', name: 'Barba', durationMin: 20, price: 8000 }, { id: 'cb', name: 'Corte y barba', durationMin: 45, price: 26000 }],
    staff: [{ id: 'a', name: 'Ana', photoUrl: 'x', hours: wk() }, { id: 'b', name: 'Beto', photoUrl: 'x', hours: wk() }],
    gifts: { enabled: true, online: true, items: [{ id: 'g', name: 'Vale corte', price: 18000, includes: [{ serviceId: 'corte', qty: 1 }] }] },
    memberships: [{ id: 'm', name: 'Abono', price: 66000, includes: [{ serviceId: 'corte', qty: 4 }] }],
  } as any,
});
const run = (edit: (x: any) => void) => { const x = good(); edit(x); return checkAgenda(x); };
const has = (name: string, edit: (x: any) => void, id: string, level: string) => t(name, () => {
  const l = run(edit), i = l.find((x) => x.id.startsWith(id));
  assert.ok(i, `no salió ${id}; salió: ${l.map((x) => x.id).join(' | ') || 'nada'}`); assert.strictEqual(i!.level, level);
});
const quiet = (name: string, edit: (x: any) => void, id = '') => t(name, () => { const l = run(edit).filter((x) => x.id.startsWith(id)); assert.deepStrictEqual(l.map((x) => x.id), []); });
const bk = (p: any) => ({ id: 'x', kind: 'booking', status: 'CONFIRMED', dateKey: '2027-02-02', startMin: 600, endMin: 630, staffId: 'a', staffName: 'Ana', ...p });
const block = (staffId: string, dateKey: string) => bk({ id: 'k' + staffId + dateKey, kind: 'block', status: 'BLOCK', startMin: 0, endMin: 1440, staffId, dateKey });

quiet('una agenda bien cargada no marca nada', () => {});
t('una agenda vacía no se rompe', () => assert.ok(checkAgenda({ agenda: { services: [], staff: [] } as any, page: {} }).length >= 3));
has('sin servicios', (x) => { x.agenda.services = []; }, 'sin-servicios', 'error');
has('turnos online apagados', (x) => { x.agenda.enabled = false; }, 'apagada', 'error');
has('tienda sin publicar', (x) => { x.agendaOnly = false; x.page.isPublished = false; }, 'sin-publicar', 'error');
has('servicio sin precio', (x) => { x.agenda.services[0].price = 0; }, 'sin-precio:corte', 'error');
has('precio con un cero menos', (x) => { x.agenda.services[1].price = 80; }, 'precio-bajo:barba', 'aviso');
has('servicio repetido', (x) => { x.agenda.services.push({ id: 'z', name: ' CORTE ', durationMin: 30, price: 18000 }); }, 'repetido', 'aviso');
quiet('un servicio pausado no molesta', (x) => { x.agenda.services.push({ id: 'z', name: 'Corte', durationMin: 30, price: 0, active: false }); });
has('nadie lo hace: lo hacía alguien que se fue', (x) => { x.agenda.services[0].staffIds = ['viejo']; }, 'nadie:corte', 'error');
has('un turno que no entra en ningún horario', (x) => { x.agenda.services[2].durationMin = 300; }, 'no-entra:cb', 'error');
quiet('4 horas justas entran', (x) => { x.agenda.services[2].durationMin = 240; x.agenda.deposit = { enabled: true, mode: 'percent', value: 30 }; });
has('paso fijo que deja ratos sin usar', (x) => { x.agenda.slotMode = undefined; x.agenda.slotStepMin = 45; }, 'paso:45', 'aviso');
has('barba dura igual que corte y barba', (x) => { x.agenda.services[1].durationMin = 45; }, 'dura-igual:barba:cb', 'idea');
has('sin días de atención', (x) => { x.agenda.staff[0].hours = wk(undefined, []); }, 'sin-dias:a', 'error');
has('no hace ningún servicio', (x) => { x.agenda.services.forEach((s: any) => { s.staffIds = ['b']; }); }, 'sin-hacer:a', 'error');
has('horario al revés', (x) => { x.agenda.staff[0].hours = wk([['18:00', '09:00']]); }, 'al-reves:a', 'error');
quiet('cerrar a las 00:00 está bien', (x) => { x.agenda.staff[0].hours = wk([['16:00', '00:00']]); });
has('atiende de madrugada', (x) => { x.agenda.staff[0].hours = wk([['03:00', '09:00']]); }, 'madrugada:a', 'aviso');
has('muchas horas sin corte', (x) => { x.agenda.staff[0].hours = wk([['09:30', '20:45']]); }, 'de-corrido:a', 'aviso');
has('falta la foto de uno', (x) => { delete x.agenda.staff[1].photoUrl; }, 'sin-foto:b', 'aviso');
quiet('falta el acceso de uno solo (el dueño)', (x) => { x.access = ['b']; });
has('faltan accesos', (x) => { x.access = []; }, 'sin-acceso', 'idea');
has('vale con el precio viejo', (x) => { x.agenda.gifts.items[0].price = 16000; }, 'vale:g:16000:18000', 'aviso');
has('vale más caro que el servicio', (x) => { x.agenda.gifts.items[0].price = 20000; }, 'vale:g', 'error');
has('abono más caro que las visitas', (x) => { x.agenda.memberships[0].price = 80000; }, 'vale:m', 'error');
has('vale de un servicio borrado', (x) => { x.agenda.gifts.items[0].includes[0].serviceId = 'no'; }, 'vale-roto:g', 'error');
quiet('gift cards apagadas no molestan', (x) => { x.agenda.gifts.enabled = false; x.agenda.gifts.items[0].price = 1; });
has('gift cards online sin Mercado Pago', (x) => { x.mp.connected = false; }, 'vales-sin-mp', 'error');
quiet('si no se pudo consultar Mercado Pago, no se inventa', (x) => { x.mp = undefined; x.agenda.deposit = { enabled: true, mode: 'percent', value: 30 }; });
has('seña con Mercado Pago caído', (x) => { x.mp = { connected: true, needsReconnect: true }; x.agenda.deposit = { enabled: true, mode: 'percent', value: 30 }; }, 'sena-sin-mp', 'error');
has('seña fija más cara que el servicio', (x) => { x.agenda.deposit = { enabled: true, mode: 'fixed', value: 10000 }; }, 'sena-alta', 'aviso');
has('turno largo sin seña', (x) => { x.agenda.services[2].durationMin = 180; }, 'largos-sin-sena:cb', 'idea');
has('más anticipación que días para reservar', (x) => { x.agenda.minNoticeMin = 10080; x.agenda.maxDaysAhead = 7; }, 'anticipacion', 'error');
has('tarjeta que no suma con nada', (x) => { x.agenda.loyalty = { enabled: true, every: 5, percent: 50, earn: ['no'] }; }, 'tarjeta-suma', 'error');
has('tarifa que deja en cero', (x) => { x.agenda.rates = [{ id: 'r', name: 'Promo', days: [1], from: '09:00', to: '12:00', mode: 'amount', value: -9000 }]; }, 'tarifa:r', 'error');
has('WhatsApp marcado sin activar', (x) => { x.wa.enabled = false; }, 'wa-a-medias', 'aviso');
has('tope de WhatsApp alcanzado', (x) => { x.wa.amount = 15000; }, 'wa-tope', 'error');
has('sin ningún recordatorio', (x) => { x.agenda.reminders.enabled = false; x.agenda.emailReminders = { enabled: false }; }, 'sin-recordatorio', 'aviso');
has('reseñas: búsqueda de Maps', (x) => { x.agenda.reviewUrl = 'https://www.google.com/maps/search/?api=1&query=Barber'; }, 'resenas:', 'error');
has('reseñas: link que no es de Google', (x) => { x.agenda.reviewUrl = 'https://instagram.com/x'; }, 'resenas:', 'error');
has('WhatsApp del local incompleto', (x) => { x.page.whatsappNumber = '15555010'; }, 'whatsapp:', 'error');
has('sin dirección', (x) => { x.page.address = ''; }, 'sin-direccion', 'aviso');
has('turno con alguien que ya no atiende', (x) => { x.bookings = [bk({ staffId: 'viejo' })]; }, 'sin-dueno:x', 'error');
has('turnos pisados', (x) => { x.bookings = [bk({}), bk({ id: 'y', startMin: 615, endMin: 645 })]; }, 'pisados:y', 'aviso');
quiet('uno atrás del otro no se pisan', (x) => { x.bookings = [bk({}), bk({ id: 'y', startMin: 630, endMin: 660 })]; });
quiet('dos personas a la misma hora no se pisan', (x) => { x.bookings = [bk({}), bk({ id: 'y', staffId: 'b' })]; });
has('turno fuera de horario', (x) => { x.bookings = [bk({ startMin: 840, endMin: 870 })]; }, 'fuera:x', 'aviso');
quiet('los cancelados y los de ayer no cuentan', (x) => { x.bookings = [bk({ status: 'CANCELLED', staffId: 'viejo' }), bk({ id: 'y', dateKey: '2027-01-30', staffId: 'viejo' })]; });
has('feriado abierto', (x) => { x.nowMs = Date.parse('2026-12-30T03:00:00-03:00'); }, 'feriado:2027-01-01:a,b', 'aviso');
quiet('feriado ya bloqueado', (x) => { x.nowMs = Date.parse('2026-12-30T03:00:00-03:00'); x.bookings = [block('ALL', '2027-01-01')]; }, 'feriado');
has('todo bloqueado', (x) => { x.bookings = Array.from({ length: 16 }, (_, i) => block('a', new Date(Date.UTC(2027, 1, 1 + i)).toISOString().slice(0, 10))); }, 'bloqueado:a', 'aviso');
quiet('unos días bloqueados no molestan', (x) => { x.bookings = [block('a', '2027-02-01'), block('a', '2027-02-02')]; });
quiet('canchas: cerrar de madrugada está bien', (x) => { x.agenda.kind = 'deportes'; x.agenda.staff.forEach((s: any) => { s.hours = wk([['15:00', '01:00']]); }); });
t('La Barbería tal como estaba el 30/12/2026', () => {
  const x = good(), a = x.agenda as any; x.nowMs = Date.parse('2026-12-30T03:00:00-03:00');
  a.staff = ['Damián', 'Tomás', 'Marcos', 'Lucas'].map((name, i) => ({ id: name, name, hours: wk([['09:30', '20:45']]), ...(i < 2 ? { photoUrl: 'x' } : {}) }));
  a.gifts.items[0].price = 16000; a.slotMode = undefined; a.slotStepMin = 45; a.reviewUrl = 'https://www.google.com/maps/search/?api=1&query=x'; x.wa!.enabled = false; x.access = ['Tomás'];
  a.services.forEach((s: any) => { s.durationMin = 45; }); a.services.push({ id: 'cejas', name: 'Recorte de cejas', durationMin: 15, price: 2000 });
  x.bookings = ['Marcos', 'Lucas'].flatMap((s) => ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'].map((d) => block(s, d)));
  const ids = checkAgenda(x).map((i) => i.id);
  for (const id of ['feriado:2027-01-01:Damián,Tomás', 'vale:g:16000:18000', 'resenas:', 'wa-a-medias', 'sin-foto:Marcos,Lucas', 'de-corrido', 'paso:45', 'dura-igual', 'sin-acceso']) assert.ok(ids.some((i) => i.startsWith(id)), `falta ${id} en ${ids.join(' | ')}`);
});
t('"Está bien así" tapa avisos, nunca errores, y vuelve si cambia el dato', () => {
  const l = run((x) => { x.agenda.gifts.items[0].price = 16000; x.page.subdomain = ''; });
  const okd = splitOk(l, ['vale:g:16000:18000', 'sin-link']);
  assert.deepStrictEqual(okd.open.map((i) => i.id), ['sin-link']); assert.strictEqual(okd.hidden.length, 1);
  assert.strictEqual(splitOk(run((x) => { x.agenda.gifts.items[0].price = 15000; }), ['vale:g:16000:18000']).open.length, 1);
  assert.deepStrictEqual(readOk('no es json'), []);
});
console.log(`\n${ok} bien, ${bad} mal`);
process.exit(bad ? 1 : 0);
