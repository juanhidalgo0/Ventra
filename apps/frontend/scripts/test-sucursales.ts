// npm run test:sucursales
import assert from 'node:assert';
import { filterCatalog, matchPrices, missingSomewhere, priceDiffers, suggestMove } from '../src/utils/branchCatalog';
import type { CatalogRow, InStore } from '../src/services/branches';

const U = ['A', 'B'];
const row = (n: string, a?: InStore, b?: InStore, u = 'UNIT', c: string | null = null): CatalogRow => ({ n, u, c, by: { ...(a ? { A: a } : {}), ...(b ? { B: b } : {}) } });
const p = (id: string, price: number, stock = 10, min = 2, flags = 1): InStore => [id, price, price / 2, stock, min, flags];

const coca = row('Coca Cola 1.5', p('a1', 1000, 24, 6), p('b1', 1200, 1, 6), 'UNIT', '7790895000997');
const solo = row('Jamón', p('a2', 9000));
const baja = row('Vino', p('a3', 100), p('b3', 200, 5, 2, 0));
const igual = row('Agua', p('a4', 500), p('b4', 500));

assert(priceDiffers(coca, U)); assert(!priceDiffers(igual, U)); assert(!priceDiffers(solo, U));
assert(!priceDiffers(baja, U), 'dado de baja en una: no cuenta como precio distinto');
assert(missingSomewhere(solo, U)); assert(missingSomewhere(baja, U)); assert(!missingSomewhere(coca, U));

// Le falta a B (1 de mínimo 6): lleva a 12 = 11, y a A le sobran 18
assert.deepStrictEqual(suggestMove(coca, U), { from: 'A', to: 'B', qty: 11 });
assert.strictEqual(suggestMove(igual, U), null, 'ninguna está justa');
assert.strictEqual(suggestMove(coca, U, ['B']), null, 'sin stock conocido no se sugiere');
assert.deepStrictEqual(suggestMove(row('Pan', p('a', 1, 4, 2), p('b', 1, 0, 9)), U), { from: 'A', to: 'B', qty: 2 }, 'no deja a la otra por debajo de su mínimo');
assert.strictEqual(suggestMove(row('Pan', p('a', 1, 2, 2), p('b', 1, 0, 9)), U), null, 'a la otra tampoco le sobra');
assert.strictEqual(suggestMove(row('Pack', p('a', 1, 50, 2, 5), p('b', 1, 0, 9, 5)), U), null, 'los packs no se pasan');
assert.deepStrictEqual(suggestMove(row('Queso', p('a', 1, 5.555, 1), p('b', 1, 0.2, 1), 'KG'), U), { from: 'A', to: 'B', qty: 1.8 });
assert.deepStrictEqual(suggestMove(row('Negativo', p('a', 1, 50, 0), p('b', 1, -3, 0)), U), { from: 'A', to: 'B', qty: 1 });

const all = [coca, solo, baja, igual];
assert.deepStrictEqual(filterCatalog(all, 'jamon', 'all', U), [solo], 'sin acentos');
assert.deepStrictEqual(filterCatalog(all, '1.5 coca', 'all', U), [coca]);
assert.deepStrictEqual(filterCatalog(all, '779089', 'all', U), [coca]);
assert.deepStrictEqual(filterCatalog(all, '', 'price', U), [coca]);
assert.deepStrictEqual(filterCatalog(all, '', 'move', U), [coca]);

assert.deepStrictEqual(matchPrices(all, 'A', U), [{ uid: 'B', id: 'b1', from: 1200, to: 1000 }]);
assert.deepStrictEqual(matchPrices([row('X', p('a', 0), p('b', 5))], 'A', U), [], 'un precio en cero no se copia');
console.log('sucursales: ok');
