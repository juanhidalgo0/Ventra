// Precio de horas flojas de la agenda (services/agendaSlow.ts)
//   npm run test:agenda-flojas
import assert from 'assert';
import { addDays, weekday, type AgendaConfig, type Booking } from '../src/services/agendaCore';
import { effService } from '../src/services/agendaRubro';
import { covered, rateOf, setRatesOn, slowSlots } from '../src/services/agendaSlow';

let ok = 0, bad = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`ok    ${name}`); } catch (e: any) { bad++; console.log(`FALLA ${name}\n      ${e.message}`); } };
const priceAt = (a: AgendaConfig, dateKey: string, startMin: number) => effService(a, a.services[0], { dateKey, startMin }).price;
const today = '2026-12-30', off = { open: false, from: '', to: '' }, h = { open: true, from: '09:00', to: '19:00' };
const agenda = { services: [{ id: 'corte', name: 'Corte', durationMin: 60, price: 10000 }], staff: [{ id: 'a', name: 'Ana', hours: [off, off, h, h, h, h, h] }] } as unknown as AgendaConfig;
const mk = (d: string, min: number, x: Partial<Booking> = {}) => ({ id: d + min, kind: 'booking', dateKey: d, startMin: min, endMin: min + 60, staffId: 'a', status: 'DONE', ...x } as Booking);
/** Todo ocupado salvo los martes a la mañana */
const weeks = (n: number) => { const l: Booking[] = []; for (let i = 1; i <= n * 7; i++) { const d = addDays(today, -i), w = weekday(d); if (w < 2) continue; for (let m = 540; m < 1140; m += 60) if (!(w === 2 && m < 780)) l.push(mk(d, m)); } return l; };

t('encuentra el martes a la mañana y nada más', () => {
  const r = slowSlots(agenda, weeks(8), today);
  assert.ok(r.ready); assert.deepStrictEqual(r.slots.map((s) => [s.label, s.from, s.to, s.busy]), [['martes a la mañana', '09:00', '13:00', 0]]);
});
t('con poca historia no sugiere nada', () => { assert.strictEqual(slowSlots(agenda, weeks(2), today).ready, false); assert.strictEqual(slowSlots(agenda, [], today).ready, false); });
t('un horario bloqueado (franco, feriado) no es una hora floja', () => {
  const l = weeks(8), blocks = l.filter((b) => weekday(b.dateKey) === 2 && b.startMin === 780).map((b) => mk(b.dateKey, 540, { kind: 'block', endMin: 780, staffId: 'ALL' }));
  assert.deepStrictEqual(slowSlots(agenda, [...l, ...blocks], today).slots, []);
});
t('todo parejo, aunque sea poco: no sugiere', () => { assert.deepStrictEqual(slowSlots(agenda, weeks(8).filter((b) => b.startMin === 600 || b.startMin === 900).concat(weeks(8).filter((b) => b.startMin === 780 && weekday(b.dateKey) === 2).map((b) => mk(b.dateKey, 600))), today).slots, []); });
t('la sugerencia baja el precio solo en ese día y horario, y después no se repite', () => {
  const s = slowSlots(agenda, weeks(8), today).slots[0], r = rateOf(s), a = { ...agenda, rates: [r] } as AgendaConfig;
  assert.strictEqual(priceAt(a, '2027-01-05', 600), 8500); assert.strictEqual(priceAt(a, '2027-01-05', 780), 10000); assert.strictEqual(priceAt(a, '2027-01-06', 600), 10000);
  assert.ok(covered([r], s)); assert.ok(!covered([{ ...r, days: [3] }], s)); assert.ok(!covered([{ ...r, value: 10 }], s));
});
t('apagar guarda los precios y no los usa nadie; prender los devuelve', () => {
  const r = rateOf(slowSlots(agenda, weeks(8), today).slots[0]), offA = setRatesOn({ ...agenda, rates: [r] }, false);
  assert.deepStrictEqual([offA.rates, offA.ratesOff], [[], [r]]); assert.strictEqual(priceAt(offA, '2027-01-05', 600), 10000);
  assert.deepStrictEqual(setRatesOn(offA, true).rates, [r]);
});
console.log(`\n${ok} bien, ${bad} mal`);
process.exit(bad ? 1 : 0);
