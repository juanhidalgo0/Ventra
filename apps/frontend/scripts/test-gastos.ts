/** Categorías de gastos editables: agregar, renombrar sin perder los gastos viejos y sacar. */
import assert from 'node:assert';
import { activeNames, addCategory, currentName, DEFAULT_CATEGORIES, editCategory, isFixedCategory, parseCategories, removeCategory } from '../src/utils/expenseCategories';

const reload = (l: any) => parseCategories(JSON.stringify(l));
assert.deepStrictEqual(parseCategories(null), DEFAULT_CATEGORIES);
assert.deepStrictEqual(parseCategories('{roto'), DEFAULT_CATEGORIES);

let l = reload(addCategory(DEFAULT_CATEGORIES, '  Combustible [camioneta] | ', true).list);
assert.ok(activeNames(l).includes('Combustible camioneta'), 'sin los signos que separan el texto del gasto');
assert.strictEqual(activeNames(l).at(-1), 'Otro', '"Otro" queda último');
assert.ok(isFixedCategory(l, 'Combustible camioneta'));
assert.ok(addCategory(l, 'combustible CAMIONETA', false).error, 'no repite');
assert.ok(addCategory(l, '  ', false).error);

// Renombrar: los gastos viejos pasan a verse con el nombre nuevo
l = reload(editCategory(l, 'Combustible camioneta', 'Nafta', false).list);
l = reload(editCategory(l, 'Nafta', 'Nafta y peajes', false).list);
assert.strictEqual(currentName(l, 'Combustible camioneta'), 'Nafta y peajes');
assert.strictEqual(currentName(l, 'Nafta'), 'Nafta y peajes');
assert.ok(editCategory(l, 'Nafta y peajes', 'Impuestos', true).error);

// Sacar: no se ofrece, pero lo viejo sigue siendo fijo; agregarla de nuevo la trae
l = reload(removeCategory(l, 'Servicios (Luz, Agua, etc)'));
assert.ok(!activeNames(l).includes('Servicios (Luz, Agua, etc)'));
assert.ok(isFixedCategory(l, 'Servicios (Luz, Agua, etc)'));
l = reload(addCategory(l, 'Servicios (Luz, Agua, etc)', true).list);
assert.strictEqual(l.filter((c) => c.name.startsWith('Servicios')).length, 1);

// Las que usa Ventra no se tocan
assert.ok(editCategory(l, 'Otro', 'Varios', false).error);
assert.ok(activeNames(removeCategory(l, 'Sueldos / Adelantos')).includes('Sueldos / Adelantos'));
assert.ok(activeNames(parseCategories('[]')).includes('Otro'));
assert.strictEqual(currentName(l, 'Una que nunca existió'), 'Una que nunca existió');
console.log('OK: categorías de gastos');
