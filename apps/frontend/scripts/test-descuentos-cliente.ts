// Descuentos propios del cliente en la caja y Preventa: npx tsx scripts/test-descuentos-cliente.ts
// (la misma cuenta que el servidor prueba en apps/backend/scripts/test-stock.ts)
import assert from 'node:assert';

const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0 };
(globalThis as any).sessionStorage = (globalThis as any).localStorage;
(globalThis as any).window = globalThis;
(globalThis as any).location = { protocol: 'http:', hostname: 'localhost', port: '5173', origin: 'http://localhost:5173', href: 'http://localhost:5173/', search: '', hash: '' };
(globalThis as any).document = { addEventListener() {}, removeEventListener() {}, createElement: () => ({}), documentElement: { style: {} } };
(globalThis as any).addEventListener = () => {};

let ok = 0, bad = 0;
const t = async (name: string, fn: () => void | Promise<void>) => {
  try { await fn(); ok++; console.log('ok    ' + name); } catch (e: any) { bad++; console.log('FALLA ' + name + '\n      ' + (e?.message || e)); }
};

(async () => {
  const { clientPctFor, withClientPct, parseClientDiscounts, rememberCategoryParents } = await import('../src/services/clientDiscounts');
  const { usePOSStore } = await import('../src/stores/posStore');
  const { priceFor } = await import('../src/services/preorders');

  rememberCategoryParents([{ id: 'limpieza', parentCategoryId: null }, { id: 'lavandinas', parentCategoryId: 'limpieza' }]);
  const reglas = [
    { id: 'a', kind: 'CATEGORY', ref: 'limpieza', label: 'Limpieza', pct: 10 },
    { id: 'b', kind: 'BRAND', ref: 'ayudin', label: 'Ayudín', pct: 5 },
    { id: 'c', kind: 'PRODUCT', ref: 'galle', label: 'Galletitas', pct: 20 },
  ];
  const cliente = { id: 'c1', name: 'Almacén', priceList: 'RETAIL', discounts: JSON.stringify(reglas) };
  const mayorista = { id: 'c2', name: 'Mayorista', priceList: 'TRADE', discounts: reglas };
  const lav = { id: 'lav', name: 'Lavandina', salePrice: 1000, categoryId: 'lavandinas', brandId: 'ayudin', unitsPerPack: 12, packPrice: 10800 };
  const det = { id: 'det', name: 'Detergente', salePrice: 2000, tradePrice: 1500, brandId: 'ayudin' };
  const galle = { id: 'galle', name: 'Galletitas', salePrice: 500 };
  const fideos = { id: 'fid', name: 'Fideos', salePrice: 800 };

  await t('regla: subcategoría + marca, vale el más alto', () => {
    assert.strictEqual(clientPctFor(lav, cliente), 10);
    assert.strictEqual(clientPctFor(det, cliente), 5);
    assert.strictEqual(clientPctFor(galle, cliente), 20);
    assert.strictEqual(clientPctFor(fideos, cliente), 0);
    assert.strictEqual(clientPctFor(lav, { discounts: null }), 0);
    assert.strictEqual(withClientPct(1000, 10), 900);
    assert.strictEqual(parseClientDiscounts('[{"id":"x","kind":"OTRO","ref":"a","pct":5}]').length, 0, 'tipos raros afuera');
  });

  await t('Preventa: la unidad y el bulto con el % del cliente; mayorista sobre su precio', () => {
    assert.strictEqual(priceFor(lav, false, cliente).unitPrice, 900);
    const bulto = priceFor({ ...lav }, true, cliente);
    assert.strictEqual(Math.round(bulto.unitPrice * 12), 9720);
    assert.strictEqual(priceFor(det, false, mayorista).unitPrice, 1425);
    assert.strictEqual(priceFor(fideos, false, cliente).unitPrice, 800);
  });

  await t('Caja: al agregar con el cliente elegido sale con su descuento', () => {
    const st = usePOSStore.getState();
    st.clearCart?.();
    st.setProducts([lav, det, galle, fideos] as any);
    st.setSelectedClient(cliente);
    usePOSStore.getState().addToCart(lav as any);
    usePOSStore.getState().addToCart(fideos as any);
    const cart = usePOSStore.getState().cart;
    assert.strictEqual(cart.find((i) => i.productId === 'lav')!.price, 900);
    assert.strictEqual(cart.find((i) => i.productId === 'lav')!.clientPct, 10);
    assert.strictEqual(cart.find((i) => i.productId === 'fid')!.price, 800);
  });

  await t('Caja: elegir el cliente después recalcula el ticket, y sacarlo vuelve al precio de siempre', () => {
    const st = usePOSStore.getState();
    st.clearCart?.();
    st.setSelectedClient(null);
    usePOSStore.getState().addToCart(galle as any, undefined, 2);
    usePOSStore.getState().addPackToCart(lav as any, { size: 12, price: 10800 });
    usePOSStore.getState().setSelectedClient(cliente);
    let cart = usePOSStore.getState().cart;
    assert.strictEqual(cart.find((i) => i.productId === 'galle')!.price, 400);
    assert.strictEqual(Math.round(cart.find((i) => i.productId === 'lav')!.packPrice!), 9720);
    usePOSStore.getState().setSelectedClient(null);
    cart = usePOSStore.getState().cart;
    assert.strictEqual(cart.find((i) => i.productId === 'galle')!.price, 500);
    assert.strictEqual(Math.round(cart.find((i) => i.productId === 'lav')!.packPrice!), 10800);
  });

  await t('Caja: la oferta por cantidad solo si es más barata que su precio con descuento', () => {
    const st = usePOSStore.getState();
    st.clearCart?.();
    st.setSelectedClient(cliente);
    const oferta = { id: 'galle', name: 'Galletitas', salePrice: 500, wholesalePrice: 450, wholesaleMinQty: 10 };
    usePOSStore.getState().addToCart(oferta as any, undefined, 12);
    assert.strictEqual(usePOSStore.getState().cart[0].price, 400, 'con el 20% (400) la oferta de 450 no le conviene');
  });

  console.log(`\n${ok} bien, ${bad} con falla`);
  process.exit(bad ? 1 : 0);
})();
