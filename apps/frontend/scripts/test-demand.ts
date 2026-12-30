// "Lo que más piden" de la tienda y los talles del celular
import assert from 'node:assert/strict';
import { demandByModel, demandBySize, readSearch, searchedTerms } from '../src/utils/demand';
import { boardModels, filterBoard } from '../src/utils/stockBoard';
import { compareSizes, modelOf, newSizeBody } from '../src/utils/sizes';

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; console.log('ok', name); };
const p = (id: string, g: string, talle: string, stock: number, extra = {}) => ({ id, name: `${g} ${talle}`, baseName: g, variantGroupId: g, variantAttrs: JSON.stringify({ talle }), stock, ...extra });
const products = [p('r8', 'RIVER', '8', 0), p('r10', 'RIVER', '10', 0), p('a10', 'ARGENTINA', '10', 3), p('a12', 'ARGENTINA', '12', 0), { id: 'gorra', name: 'GORRA', stock: 5 }];
const orders = [
  { items: [{ productId: 'r10', name: 'x', qty: 2 }, { productId: 'a10', name: 'x', qty: 1 }] },
  { items: [{ productId: 'r8', name: 'x', qty: 1 }, { productId: 'a12', name: 'x', qty: 1 }, { productId: 'gorra', name: 'GORRA', qty: 1 }] },
  { stage: 'CANCELLED', items: [{ productId: 'a10', name: 'x', qty: 50 }] },
  { items: [{ productId: 'borrado', name: 'BOCA 10', qty: 1 }] },
];

t('modelos más pedidos, con sus talles, sin contar lo cancelado', () => {
  const m = demandByModel(orders, products);
  assert.deepEqual(m.map((x) => [x.name, x.units]), [['RIVER', 3], ['ARGENTINA', 2], ['BOCA 10', 1], ['GORRA', 1]]);
  assert.deepEqual(m[0].sizes, [{ size: '10', units: 2, inStock: false }, { size: '8', units: 1, inStock: false }]);
});
t('con stock: solo los talles que hay ahora', () => {
  assert.deepEqual(demandByModel(orders, products, 'stock').map((x) => [x.name, x.units]), [['ARGENTINA', 1], ['GORRA', 1]]);
});
t('solo por encargue: lo que hoy no tiene stock', () => {
  assert.deepEqual(demandByModel(orders, products, 'order').map((x) => [x.name, x.units]), [['RIVER', 3], ['ARGENTINA', 1], ['BOCA 10', 1]]);
});
t('talles más pedidos sumando todos los modelos', () => {
  assert.deepEqual(demandBySize(demandByModel(orders, products)), [{ size: '10', units: 3 }, { size: '8', units: 1 }, { size: '12', units: 1 }]);
});
t('el pedido por bulto cuenta las unidades', () => assert.equal(demandByModel([{ items: [{ productId: 'gorra', name: '', qty: 2, packSize: 6 }] }], products)[0].units, 12));
t('se saca el talle de lo que escriben', () => {
  assert.deepEqual(readSearch('Camiseta de Boca talle 12'), { term: 'boca', size: '12' });
  assert.deepEqual(readSearch('river xl'), { term: 'river', size: 'XL' });
  assert.deepEqual(readSearch('Barcelona 2009'), { term: 'barcelona 2009', size: '' });
  assert.deepEqual(readSearch('conjunto de yamal m'), { term: 'conjunto yamal', size: 'M' });
});
t('búsquedas iguales se juntan y se marca lo que no hay', () => {
  const s = searchedTerms([{ q: 'boca', found: 0 }, { q: 'camiseta boca talle 10', found: 0 }, { q: 'Bocá talle 8', found: 0 }, { q: 'river', found: 2 }, { q: 'x', found: 0 }]);
  assert.deepEqual(s, [{ term: 'boca', times: 3, sizes: ['8', '10'], found: false }, { term: 'river', times: 1, sizes: [], found: true }]);
});
t('orden de talles', () => assert.deepEqual(['XL', '10', 'S', '8', 'UNICO', 'M', '12'].sort(compareSizes), ['8', '10', '12', 'S', 'M', 'XL', 'UNICO']));
t('los talles de un modelo, en orden y sin mezclar colores', () => {
  const c = (id: string, talle: string, color: string) => ({ id, variantGroupId: 'g', variantAttrs: JSON.stringify({ talle, color }), stock: 1 });
  assert.deepEqual(modelOf([c('1', 'M', 'ROJO'), c('2', 'S', 'ROJO'), c('3', 'S', 'AZUL')], 'g').map((x) => x.id), ['3', '2', '1']);
});
t('talle nuevo: copia precio y foto del hermano, sin su código ni su stock', () => {
  const b = newSizeBody({ ...p('a10', 'ARGENTINA', '10', 3), barcode: '779', sku: 'X', salePrice: 30000, costPrice: 0, imageUrl: '/api/product-images/a10?v=1', categoryId: null }, 'XL', 0);
  assert.equal(b.name, 'ARGENTINA XL'); assert.equal(b.variantAttrs, '{"talle":"XL"}'); assert.equal(b.salePrice, 30000); assert.equal(b.stock, 0);
  assert.ok(!('barcode' in b) && !('sku' in b) && !('id' in b) && !('categoryId' in b));
});
t('qué tengo en stock: modelos con sus talles en orden, sin packs ni stock infinito', () => {
  const b = boardModels([...products, p('a8', 'ARGENTINA', '8', -2), { id: 'carga', name: 'CARGA', stock: 99999 }, { id: 'pack', name: 'PACK', stock: 1, isKit: true }]);
  assert.deepEqual(b.map((m) => [m.name, m.units, m.sizes.map((s) => s.label).join()]), [['ARGENTINA', 3, '8,10,12'], ['GORRA', 5, ''], ['RIVER', 0, '8,10']]);
  assert.deepEqual(filterBoard(b, 'have', '').map((m) => m.name), ['ARGENTINA', 'GORRA']);
  assert.deepEqual(filterBoard(b, 'order', '').map((m) => m.name), ['RIVER']);
  assert.deepEqual(filterBoard(b, 'all', 'argén').map((m) => m.name), ['ARGENTINA']);
});

console.log(`${ok} pruebas bien`);
