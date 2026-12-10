// Números de la agenda (services/agendaNumbers.ts)
//   npm run test:agenda-numeros
import assert from 'assert';
import { agendaNumbers } from '../src/services/agendaNumbers';
import { addDays, weekday, type AgendaConfig, type Booking } from '../src/services/agendaCore';

let ok = 0, bad = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`ok    ${name}`); } catch (e: any) { bad++; console.log(`FALLA ${name}\n      ${e.message}`); } };
let n = 0;
const bk = (d: string, min: number, extra: Partial<Booking> = {}): Booking => ({ id: String(++n), kind: 'booking', dateKey: d, startMin: min, endMin: min + 45, status: 'DONE', staffId: 'diego', staffName: 'Diego', serviceId: 'corte', serviceName: 'Corte', customerName: `Cliente ${n}`, customerPhone: `221555${String(n).padStart(4, '0')}`, price: 10000, ...extra } as Booking);
const hours = Array.from({ length: 7 }, (_, d) => (d === 0 ? { open: false } : { open: true, from: '09:00', to: '20:00' }));
const agenda = { staff: [{ id: 'diego', name: 'Diego', active: true, hours }] } as unknown as AgendaConfig;
const today = '2026-12-10';

// Noviembre hasta el 10: 10 turnos. Diciembre hasta hoy: 13 turnos.
const list: Booking[] = [];
for (let i = 1; i <= 10; i++) list.push(bk(`2026-11-${String(i).padStart(2, '0')}`, 17 * 60));
for (let i = 1; i <= 9; i++) list.push(bk(`2026-12-${String(i).padStart(2, '0')}`, 17 * 60));
for (let i = 0; i < 4; i++) list.push(bk('2026-12-04', (16 + i % 3) * 60));
// Más de noviembre (después del 10): no cuenta para la comparación
for (let i = 11; i <= 28; i++) list.push(bk(`2026-11-${i}`, 17 * 60));
// Jueves y viernes cargados a la tarde las últimas semanas
for (let w = 1; w <= 8; w++) for (const off of [0, 1]) { const thu = addDays('2026-12-03', -7 * w + off); if (thu >= '2026-11-01' && thu <= '2026-11-10') continue; for (let k = 0; k < 4; k++) list.push(bk(thu, (16 + (k % 3)) * 60)); }
list.push(bk('2026-12-11', 600, { status: 'CONFIRMED' })); // futuro: no cuenta
list.push(bk('2026-12-05', 600, { status: 'CANCELLED' }));

const r = agendaNumbers(list, today, agenda);
t('compara el mes con el anterior hasta el mismo día', () => {
  assert.strictEqual(r.now.turns, 13); assert.strictEqual(r.prev.turns, 10);
  assert.strictEqual(r.now.money, 130000);
  assert.ok(r.phrases.some((p) => p.text === 'Vas 30 % arriba de noviembre a esta altura del mes.'), JSON.stringify(r.phrases));
});
t('los días fuertes son jueves y viernes', () => assert.ok(r.phrases.some((p) => /jueves y viernes/.test(p.text)), JSON.stringify(r.phrases)));
t('dice la franja de horas pico', () => assert.ok(r.phrases.some((p) => /entre las 16 y las 19/.test(p.text)), JSON.stringify(r.phrases)));
t('encuentra el momento flojo dentro del horario', () => assert.ok(r.phrases.some((p) => /a la mañana casi no viene nadie/.test(p.text)), JSON.stringify(r.phrases)));
t('el mapa de calor no cuenta cancelados ni futuros', () => {
  const total = r.heat.flat().reduce((a, b) => a + b, 0);
  const since = addDays(today, -84);
  assert.strictEqual(total, list.filter((b) => b.status !== 'CANCELLED' && b.dateKey >= since && b.dateKey < today).length);
  assert.strictEqual(r.open[0].some(Boolean), false); assert.strictEqual(r.open[1][9], true); assert.strictEqual(r.open[1][20], false);
  assert.strictEqual(weekday('2026-12-03'), 4);
});
t('logros: turnos atendidos y el próximo', () => {
  assert.strictEqual(r.totalTurns, 13 + 10 + 18 + 56);
  assert.strictEqual(r.reached?.value, 50);
  assert.deepStrictEqual(r.next, { label: '100 turnos atendidos', left: 3 });
});
t('con pocos datos no inventa frases', () => {
  const few = agendaNumbers([bk('2026-12-02', 600)], today, agenda);
  assert.deepStrictEqual(few.phrases, []); assert.strictEqual(few.reached, null);
});
t('va abajo: avisa con una idea', () => {
  const l = [...Array(10)].map((_, i) => bk(`2026-11-0${(i % 9) + 1}`, 600)).concat([bk('2026-12-02', 600), bk('2026-12-03', 600)]);
  const x = agendaNumbers(l, today, agenda);
  const p = x.phrases.find((y) => /abajo de noviembre/.test(y.text));
  assert.ok(p && p.tone === 'bad' && p.hint, JSON.stringify(x.phrases));
});

console.log(`\n${ok} bien, ${bad} mal`);
if (bad) process.exit(1);
