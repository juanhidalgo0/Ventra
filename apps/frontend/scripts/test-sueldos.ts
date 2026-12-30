/** Valor de la hora: general del comercio y propio de cada empleado. */
import assert from 'node:assert';
import { hourlyRateFor, parseHourlyRates, wageAmount, withHourlyRate } from '../src/utils/hourlyRates';

for (const roto of [null, undefined, '', '{roto', '[]', 'null', '5']) assert.deepStrictEqual(parseHourlyRates(roto), {});
assert.deepStrictEqual(parseHourlyRates('{"a":3000,"b":0,"c":"2500","d":"x","e":-5}'), { a: 3000, c: 2500 });

// Cada uno el suyo; el que no tiene, el general (y lo sigue si el general cambia)
let r = withHourlyRate({}, 'ana', 3000);
assert.strictEqual(hourlyRateFor(r, 'ana', 1500), 3000);
assert.strictEqual(hourlyRateFor(r, 'beto', 1500), 1500);
assert.strictEqual(hourlyRateFor(r, 'beto', 1800), 1800);

// Cambiar uno no toca a los demás ni al original
const r2 = withHourlyRate(r, 'beto', 2000);
assert.deepStrictEqual(r2, { ana: 3000, beto: 2000 });
assert.deepStrictEqual(r, { ana: 3000 });

// Vacío o cero: vuelve al general
r = withHourlyRate(withHourlyRate(r2, 'ana', ''), 'beto', 0);
assert.deepStrictEqual(r, {});
assert.deepStrictEqual(parseHourlyRates(JSON.stringify(r2)), r2);

assert.strictEqual(wageAmount(7.5, 3000), 22500);
assert.strictEqual(wageAmount(1.1, 1500.1), 1650.11);
assert.strictEqual(wageAmount(NaN, 3000), 0);
console.log('sueldos OK');
