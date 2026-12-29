// Cambiar el precio en el ticket (pedido de un cliente, 28/12): npx tsx scripts/test-precio-caja.ts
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
  const { usePOSStore } = await import('../src/stores/posStore');
  const { canEditPrice } = await import('../src/utils/priceEdit');
  const st = () => usePOSStore.getState();
  const prod = { id: 'p', name: 'Producto', salePrice: 1500, tradePrice: 1300, wholesalePrice: 1200, wholesaleMinQty: 10, stock: 50, unitsPerPack: 6, packPrice: 8400 };
  const nuevo = (promos: any[] = []) => { st().clearCart(); st().setSelectedClient(null); st().setPromotions(promos); st().setProducts([prod]); };
  const linea = () => st().cart[0];

  await t('de $1.500 a $1.400: se cobra y se manda $1.400, sin descuento', () => {
    nuevo(); st().addToCart(prod); st().setLinePrice('p_std', 1400);
    assert.strictEqual(st().getFinalTotal(), 1400);
    const [i] = st().getCheckoutPayload();
    assert.deepStrictEqual([i.price, i.quantity, i.discount], [1400, 1, 0]);
  });
  await t('volver a escanear, cambiar la cantidad o el cliente no lo pisa', () => {
    st().addToCart(prod);
    assert.strictEqual(st().cart.length, 1);
    st().updateQuantity('p_std', 12);
    st().setSelectedClient({ id: 'c', name: 'Mayorista', priceList: 'TRADE' });
    assert.strictEqual(st().getFinalTotal(), 1400 * 12);
  });
  await t('volver al precio de siempre: el del cliente y la cantidad de ahora', () => {
    st().setLinePrice('p_std', null);
    assert.strictEqual(linea().price, 1200, 'la oferta por cantidad');
    st().updateQuantity('p_std', 1);
    assert.strictEqual(linea().price, 1300, 'mayorista');
    assert.strictEqual(linea().priceBefore, undefined);
  });
  await t('cambiarlo dos veces recuerda el original, y saca el descuento a mano', () => {
    nuevo(); st().addToCart(prod); st().setLineDiscount('p_std', { mode: 'PCT', value: 10 });
    st().setLinePrice('p_std', 1400); st().setLinePrice('p_std', 1600);
    assert.strictEqual(st().getFinalTotal(), 1600);
    st().setLinePrice('p_std', null);
    assert.strictEqual(st().getFinalTotal(), 1500);
  });
  await t('las promos y combos no tocan el precio puesto a mano', () => {
    const otro = { id: 'q', name: 'Otro', salePrice: 500 };
    nuevo([{ id: 'x', type: 'DISCOUNT_PERCENT', isActive: true, discountPercentage: 50, products: [{ productId: 'p', quantity: 1 }] },
      { id: 'y', type: 'FIXED_COMBO', isActive: true, fixedPrice: 900, products: [{ productId: 'p', quantity: 1 }, { productId: 'q', quantity: 1 }] }]);
    st().addToCart(prod);
    assert.strictEqual(st().getFinalTotal(), 750, 'sin tocar, la promo vale');
    st().setLinePrice('p_std', 1400);
    st().addToCart(otro);
    assert.strictEqual(st().getFinalTotal(), 1900);
    assert.strictEqual(st().getDiscounts(), 0);
    assert.strictEqual(st().getCheckoutPayload().reduce((s, i) => s + i.price! * i.quantity - i.discount, 0), 1900);
  });
  await t('bulto: se escribe el precio del bulto y al volver queda como estaba', () => {
    nuevo(); st().addPackToCart(prod, { size: 6, price: 8400 }, 2); st().setLinePrice('p_pack', 8000);
    assert.strictEqual(st().getFinalTotal(), 16000);
    assert.strictEqual(linea().packPrice, 8000);
    st().setLinePrice('p_pack', null);
    assert.strictEqual(st().getFinalTotal(), 16800);
  });
  await t('precio en cero o devolución: no se cambia', () => {
    nuevo(); st().addToCart(prod); st().setLinePrice('p_std', 0);
    assert.strictEqual(st().getFinalTotal(), 1500);
    st().addToCart(prod, undefined, 1, true); st().setLinePrice('p_return', 10);
    assert.strictEqual(st().cart.find((i) => i.isReturn)!.price, 1500);
  });
  await t('permiso: apagado nadie; prendido el dueño, el candado y los marcados', () => {
    const duenio = { id: 'a', role: 'ADMIN' }, ana = { id: 'b', role: 'CASHIER' }, leo = { id: 'c', role: 'CASHIER' };
    assert.strictEqual(canEditPrice(duenio), false);
    localStorage.setItem('pos_price_edit', '1');
    localStorage.setItem('pos_price_edit_users', '["b"]');
    assert.deepStrictEqual([duenio, ana, leo, null].map((u) => canEditPrice(u)), [true, true, false, false]);
    sessionStorage.setItem('admin_unlocked', 'true');
    assert.strictEqual(canEditPrice(leo), true);
  });

  console.log(`\n${ok} bien, ${bad} con falla`);
  process.exit(bad ? 1 : 0);
})();
