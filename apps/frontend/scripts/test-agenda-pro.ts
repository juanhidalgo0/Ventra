// Agenda Pro en la app (services/agendaCore.ts): mismas cuentas que la nube (firebase/functions/agenda.js y agenda-pro.js).
//   npm run test:agenda-pro
import assert from 'assert';
import { createRequire } from 'module';
import { rhythmOf, comebackDue, atRisk, deepBookingLink, comebackText, freedText, fichaVisitsOf, aggregateClient, type AgendaClient, type Booking } from '../src/services/agendaCore';

const require = createRequire(import.meta.url);
const cloud = require('../../../firebase/functions/agenda.js');
const pro = require('../../../firebase/functions/agenda-pro.js');
let ok = 0, bad = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`ok    ${name}`); } catch (e: any) { bad++; console.log(`FALLA ${name}\n      ${e.message}`); } };

const sets = [['2026-10-01'], ['2026-10-01', '2026-10-22', '2026-11-12', '2026-12-03'], ['2026-10-01', '2026-10-03', '2026-10-29'], ['2026-01-01', '2026-12-01'], ['2026-09-01', '2026-09-15', '2026-10-20', '2026-10-28']];
t('rhythmOf da lo mismo en la app y en la nube', () => { for (const s of sets) assert.strictEqual(rhythmOf(s), cloud.rhythmOf(s)); });

const bk = (d: string, extra: Partial<Booking> = {}): Booking => ({ id: d, kind: 'booking', dateKey: d, startMin: 600, endMin: 645, status: 'DONE', staffId: 'bruno', staffName: 'Bruno', serviceId: 'corte', serviceName: 'Corte', customerName: 'Juan Pérez', customerPhone: '221 555 0101', ...extra });
t('aggregateClient da lo mismo en la app y en la nube', () => {
  const list = [bk('2026-10-20'), bk('2026-11-10', { visitNote: 'fade' }), bk('2026-12-01'), bk('2026-12-20', { status: 'CONFIRMED' })];
  assert.deepStrictEqual(aggregateClient(list, '2026-12-08'), cloud.aggregateClient(list, '2026-12-08'));
  assert.deepStrictEqual(fichaVisitsOf(list), cloud.fichaVisitsOf(list));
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
  const c = { name: 'Juan Pérez', lastVisit: '2026-11-17', lastStaffName: 'Bruno Díaz' } as AgendaClient;
  assert.match(comebackText(c, 'Los Santos', 'L', '2026-12-08'), /^Hola Juan! Ya pasaron 3 semanas de tu último turno con Bruno en Los Santos\. ¿Te reservo\? .* L$/);
  assert.match(freedText({ name: 'Ana Gil', serviceName: 'Corte' } as any, 'Los Santos', 'L', { dateKey: '2030-01-10', startMin: 1035, staffName: 'Bruno Díaz' }), /a las 17:15 con Bruno \(Corte\)\. ¿Lo tomás\? Reservalo acá: L$/);
});
console.log(`\n${ok} ok, ${bad} con falla`);
process.exit(bad ? 1 : 0);
