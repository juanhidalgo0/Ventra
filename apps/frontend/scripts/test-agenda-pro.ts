// Agenda Pro en la app (services/agendaCore.ts): mismas cuentas que la nube (firebase/functions/agenda.js y agenda-pro.js).
//   npm run test:agenda-pro
import assert from 'assert';
import { createRequire } from 'module';
import { awayDays, compareClients, missRate, cardOf, cardCountsOf, prizePatch, canTakePrize, rhythmOf, comebackDue, atRisk, deepBookingLink, comebackText, freedText, fichaVisitsOf, aggregateClient, birthdayIn, birthdaySoon, isNewClient, parseBirth, duplicateGroups, sameClient, reviewUrlOf, reviewText, reviewAskedOn, type AgendaClient, type Booking } from '../src/services/agendaCore';

const require = createRequire(import.meta.url);
const cloud = require('../../../firebase/functions/agenda.js');
const pro = require('../../../firebase/functions/agenda-pro.js');
let ok = 0, bad = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`ok    ${name}`); } catch (e: any) { bad++; console.log(`FALLA ${name}\n      ${e.message}`); } };

const sets = [['2026-10-01'], ['2026-10-01', '2026-10-22', '2026-11-12', '2026-12-03'], ['2026-10-01', '2026-10-03', '2026-10-29'], ['2026-01-01', '2026-12-01'], ['2026-09-01', '2026-09-15', '2026-10-20', '2026-10-28']];
t('rhythmOf da lo mismo en la app y en la nube', () => { for (const s of sets) assert.strictEqual(rhythmOf(s), cloud.rhythmOf(s)); });

const bk = (d: string, extra: Partial<Booking> = {}): Booking => ({ id: d, kind: 'booking', dateKey: d, startMin: 600, endMin: 645, status: 'DONE', staffId: 'bruno', staffName: 'Tomás', serviceId: 'corte', serviceName: 'Corte', customerName: 'Juan Pérez', customerPhone: '221 555 0101', ...extra });
t('aggregateClient da lo mismo en la app y en la nube', () => {
  const list = [bk('2026-10-20'), bk('2026-11-10', { visitNote: 'fade' }), bk('2026-12-01'), bk('2026-12-20', { status: 'CONFIRMED' })];
  assert.deepStrictEqual(aggregateClient(list, '2026-12-08'), cloud.aggregateClient(list, '2026-12-08'));
  assert.deepStrictEqual(fichaVisitsOf(list), cloud.fichaVisitsOf(list));
});
t('tarjeta de turnos: misma cuenta en la app y en la nube', () => {
  const mk = (n: number, x: Partial<Booking>) => Array.from({ length: n }, (_, i) => bk(`2026-10-${10 + i}`, x));
  const lists = [[], mk(4, { serviceId: 'corte' }), [...mk(5, { serviceId: 'corte' }), ...mk(2, { serviceId: 'color' })], [...mk(7, { serviceId: 'corte' }), bk('2026-12-20', { status: 'CONFIRMED', loyalty: { percent: 100, full: 1 } })],
    [...mk(5, { serviceId: 'corte' }), bk('2026-12-20', { status: 'CANCELLED', loyalty: { percent: 100, full: 1 } })], [...mk(5, {}), bk('2026-12-20', { status: 'NO_SHOW', loyalty: { percent: 50, full: 1 } })], [...mk(3, {}), bk('2026-12-21', { kind: 'block' as any })],
    [...mk(3, { serviceId: 'color' }), ...mk(2, { serviceId: 'color', bonus: 1 })], [bk('2026-12-20', { status: 'CONFIRMED', bonus: 1 }), bk('2026-12-19', { status: 'NO_SHOW', bonus: 1 }), bk('2026-12-18', { bonus: 1, loyalty: { percent: 100, full: 1 } })]];
  for (const l of [{ every: 5, percent: 100 }, { every: 3, percent: 50, earn: ['corte'] }, { every: 5, percent: 100, earn: [] as string[] }, { every: 99, percent: 0 }, { every: 1, percent: 300 }]) for (const list of lists) {
    const agenda = { loyalty: { enabled: true, ...l } } as any;
    assert.deepStrictEqual(cardOf(agenda, cardCountsOf(list)), cloud.stampsOf(agenda, list), JSON.stringify(l));
    assert.deepStrictEqual(cardCountsOf(list), cloud.cardCountsOf(list));
  }
  const card = { loyalty: { enabled: true, every: 5, percent: 100, earn: ['corte'] } } as any;
  assert.strictEqual(cardOf(card, cardCountsOf([...mk(4, { serviceId: 'corte' }), bk('2026-12-01', { serviceId: 'color', bonus: 1 })]))!.got, 5, 'el punto de regalo completa la tarjeta');
  assert.strictEqual(cardOf({ loyalty: { enabled: false, every: 5, percent: 100 } } as any, { stamps: [], prizes: 0 }), null);
  for (const [p, d] of [[15000, 100], [15001, 50], [0, 30], [19990, 30]]) assert.deepStrictEqual(prizePatch(p, d), cloud.prizePatch({ price: p }, d));
  for (const x of [{}, { loyalty: { percent: 1, full: 1 } }, { deposit: { amount: 1 } }, { payment: { amount: 1 } }, { credit: { amount: 1 } }, { serviceId: 'color' }]) for (const free of [undefined, ['corte'], []]) {
    const a = { loyalty: { enabled: true, every: 5, percent: 100, free } } as any, b = bk('2026-12-20', { serviceId: 'corte', ...x } as any);
    assert.strictEqual(!!canTakePrize(a, b), !!cloud.canTakePrize(a, b), JSON.stringify([x, free]));
  }
});
t('comebackDue igual que la nube', () => {
  const cases: Partial<AgendaClient>[] = [{ rhythmDays: 21, dueDate: '2026-12-09' }, { rhythmDays: 21, dueDate: '2026-12-11' }, { rhythmDays: 21, dueDate: '2026-11-01' }, { rhythmDays: 21, dueDate: '2026-12-09', dueNotifiedFor: '2026-12-09' }, { rhythmDays: 21, dueDate: '2026-12-09', upcoming: [{ dateKey: '2026-12-10', startMin: 0, serviceName: '' }] }];
  for (const c of cases) assert.strictEqual(comebackDue(c as AgendaClient, '2026-12-08'), pro.comebackDue(c, '2026-12-08'), JSON.stringify(c));
});
t('atRisk: habitual que no viene hace 60 días o dos ritmos', () => {
  const c = { key: 'p1', name: 'Ana', phone: '1', visits: 4, noShows: 0, cancelled: 0, spent: 0, next: null, rhythmDays: 21, lastVisit: '2026-10-15' } as AgendaClient;
  assert.strictEqual(atRisk(c, '2026-12-08'), true);
  assert.strictEqual(atRisk({ ...c, lastVisit: '2026-11-25' }, '2026-12-08'), false);
  assert.strictEqual(atRisk({ ...c, visits: 2 }, '2026-12-08'), false);
});
t('deepBookingLink igual que bookLink de la nube', () => {
  assert.strictEqual(deepBookingLink('https://ventra.store/lossantos/turnos', { staffId: 'bruno', serviceId: 'corte', dateKey: '2026-12-09', startMin: 1035 }), pro.bookLink('lossantos', { staffId: 'bruno', serviceId: 'corte', dateKey: '2026-12-09', startMin: 1035 }));
  assert.strictEqual(deepBookingLink('https://tienda.ventra.store/turnos#turnos', { serviceId: 'corte' }), 'https://tienda.ventra.store/turnos?s=corte#turnos');
});
t('mensajes de WhatsApp', () => {
  const c = { name: 'Juan Pérez', lastVisit: '2026-11-17', lastStaffName: 'Tomás Díaz' } as AgendaClient;
  assert.match(comebackText(c, 'La Barbería', 'L', '2026-12-08'), /^Hola Juan! Ya pasaron 3 semanas de tu último turno con Tomás en La Barbería\. ¿Te reservo\? .* L$/);
  assert.match(freedText({ name: 'Ana Gil', serviceName: 'Corte' } as any, 'La Barbería', 'L', { dateKey: '2030-01-10', startMin: 1035, staffName: 'Tomás Díaz' }), /a las 17:15 con Tomás \(Corte\)\. ¿Lo tomás\? Reservalo acá: L$/);
});
const cli = (key: string, name: string, phone: string, x: Partial<AgendaClient> = {}) => ({ key, name, phone, visits: 1, noShows: 0, cancelled: 0, spent: 0, lastVisit: null, next: null, ...x }) as AgendaClient;
t('cumpleaños: hoy, fin de año, 29 de febrero y saludado una sola vez', () => {
  assert.deepStrictEqual(birthdayIn('1990-12-28', '2026-12-28'), { days: 0, date: '2026-12-28', age: 36 });
  assert.deepStrictEqual(birthdayIn('1990-01-02', '2026-12-28'), { days: 5, date: '2027-01-02', age: 37 });
  assert.strictEqual(birthdayIn('2000-02-29', '2027-02-01')!.date, '2027-02-28');
  assert.strictEqual(birthdayIn('2000-02-29', '2028-02-01')!.date, '2028-02-29');
  assert.strictEqual(birthdayIn(undefined, '2026-12-28'), null);
  const c = cli('p1', 'Ana', '1', { birth: '1990-01-02' });
  assert.ok(birthdaySoon(c, '2026-12-28')); assert.ok(!birthdaySoon({ ...c, birthGreeted: '2027' }, '2026-12-28')); assert.ok(birthdaySoon({ ...c, birthGreeted: '2026' }, '2026-12-28'));
});
t('fecha de nacimiento escrita: misma regla que la nube', () => {
  for (const v of ['20/3/1990', '20-03-1990', '31/2/1990', '1/1/2030', '1/1/1850', '20/3/90', 'x']) {
    const m = v.match(/^(\d+)\D(\d+)\D(\d{4})$/);
    assert.strictEqual(parseBirth(v, '2026-12-28'), m ? cloud.birthOf(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, '2026-12-28') : '', v);
  }
});
t('reseña: link igual que la nube, mensaje sin nada a cambio y cuándo se pidió', () => {
  const mail = require('../../../firebase/functions/agenda-emails.js');
  for (const u of ['https://g.page/r/abc/review', 'https://maps.app.goo.gl/x', 'https://search.google.com/local/writereview?placeid=1', 'http://g.page/r/a', 'https://google.com.evil.com/x', 'https://evilg.page/', '', ' https://g.page/r/a ']) assert.strictEqual(reviewUrlOf({ reviewUrl: u } as any), mail.reviewUrlOf({ agenda: { reviewUrl: u } }), u);
  const m = reviewText('Juan Pérez', 'La Barbería', 'L');
  assert.match(m, /^¡Hola Juan! Gracias por venir a La Barbería\. .* L$/); assert.doesNotMatch(m, /premio|punto|descuento|estrella/i);
  assert.match(reviewText('', '', 'L'), /^¡Hola! Gracias por venir\. /);
  assert.strictEqual(reviewAskedOn(bk('2026-12-01', {})), null);
  assert.strictEqual(reviewAskedOn(bk('2026-12-01', { emails: { review: Date.parse('2026-12-02T15:00:00Z') }, reviewWaAt: Date.parse('2026-12-05T15:00:00Z') } as any)), '2026-12-05');
});
t('clientes nuevos: primer turno en los últimos 30 días, no a futuro', () => {
  assert.ok(isNewClient(cli('a', 'A', '', { firstDate: '2026-12-01' }), '2026-12-28'));
  assert.ok(!isNewClient(cli('a', 'A', '', { firstDate: '2026-11-01' }), '2026-12-28'));
  assert.ok(!isNewClient(cli('a', 'A', '', { firstDate: '2027-01-05' }), '2026-12-28'));
});
t('clientes repetidos: nombre y apellido iguales; dos Juanes con teléfono no', () => {
  const list = [cli('p1', 'Juan Pérez', '2215550101'), cli('p2', 'juan perez', '2215550102', { visits: 5 }), cli('p3', 'Juan', '2215550103'), cli('p4', 'Juan', '2215550104'), cli('p5', 'Mia', '2215550105'), cli('n_mia', 'Mía', '')];
  assert.deepStrictEqual(duplicateGroups(list).map((g) => g.map((c) => c.key)), [['p2', 'p1'], ['p5', 'n_mia']]);
  assert.strictEqual(sameClient(list, 'Pedro Gil', '0221 15 555-0101')!.why, 'phone');
  assert.strictEqual(sameClient(list, 'JUAN PEREZ', '2215550101'), null);
  assert.strictEqual(sameClient(list, 'Juan Perez', '')!.why, 'name');
  assert.strictEqual(sameClient(list, 'Juan', ''), null);
});
t('ordenar clientes: por faltas y por hace cuánto no vienen', () => {
  const today = '2026-12-30', next = { dateKey: '2027-01-05', startMin: 600, serviceName: '' };
  const l = [cli('a', 'Ana', '', { visits: 8, noShows: 2, lastVisit: '2026-12-20' }), cli('b', 'Beto', '', { visits: 1, noShows: 2, lastVisit: '2026-09-01' }), cli('c', 'Caro', '', { visits: 9, noShows: 5, noShowForgiven: 5, lastVisit: '2026-06-01', next }), cli('d', 'Dani', '', { visits: 0, noShows: 1, lastVisit: null })];
  const keys = (o: any) => [...l].sort(compareClients(o, today)).map((c) => c.key).join('');
  assert.ok(keys('misses').startsWith('bad'), 'mismas faltas: primero el que falta más seguido; las perdonadas no cuentan');
  assert.ok(keys('away').startsWith('ba'), 'el que ya tiene turno o nunca vino no va arriba');
  assert.strictEqual(awayDays(l[0], today), 10); assert.strictEqual(awayDays(l[2], today), null); assert.strictEqual(awayDays(l[3], today), null);
  assert.deepStrictEqual(l.map(missRate), [20, 67, 0, 100]);
});
console.log(`\n${ok} ok, ${bad} con falla`);
process.exit(bad ? 1 : 0);
