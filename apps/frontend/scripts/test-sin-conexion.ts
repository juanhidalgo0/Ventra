// Ventas sin conexión y cobros cortados del celular: npm run test:sin-conexion
import { strict as assert } from 'assert';
import { OFFLINE_QUEUE, RETRY_REJECTED_MS, drainQueue, dropSale, maybeSaved, nextAttempt, readQueue, shouldWait } from '../src/services/offlineSales';

let ok = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); ok++; console.log(`ok    ${name}`); };
const box = (list: any[]) => {
  const m = new Map<string, string>([[OFFLINE_QUEUE, JSON.stringify(list)]]);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const http = (status: number, data: any = {}) => Object.assign(new Error(String(status)), { response: { status, data } });
const ids = (s: any) => readQueue(s).map((q) => q.clientSaleId);
const venta = (id: string) => ({ clientSaleId: id, sessionId: 's1', payments: [{ method: 'CASH', amount: 100 }], items: [{}] });

(async () => {
  await t('lo registrado sale de la cola', async () => {
    const s = box([venta('a'), venta('b')]);
    assert.deepEqual(await drainQueue(async () => {}, { store: s }), { sent: 2, rejected: 0 });
    assert.deepEqual(ids(s), []);
  });
  await t('una venta rechazada no se pierde ni frena a las demás', async () => {
    const s = box([venta('a'), venta('b')]);
    const r = await drainQueue(async (v) => { if (v.clientSaleId === 'a') throw http(400, { message: 'Producto inactivo' }); }, { store: s });
    assert.deepEqual(r, { sent: 1, rejected: 1 });
    assert.deepEqual(ids(s), ['a']);
    assert.equal(readQueue(s)[0].rejected, 'Producto inactivo');
  });
  await t('sin servidor, sesión o plan vencidos: espera sin marcar nada', async () => {
    for (const e of [new Error('red'), http(401), http(503), http(429), http(403, { code: 'SUBSCRIPTION_READ_ONLY' })]) {
      assert.ok(shouldWait(e));
      const s = box([venta('a'), venta('b')]);
      let n = 0;
      await drainQueue(async () => { n++; throw e; }, { store: s });
      assert.equal(n, 1);
      assert.deepEqual(readQueue(s), [venta('a'), venta('b')]);
    }
    assert.ok(!shouldWait(http(400)) && !shouldWait(http(403)) && !shouldWait(http(500)));
  });
  await t('la rechazada se reintenta cada tanto, o a mano, y viaja limpia', async () => {
    const s = box([{ ...venta('a'), rejected: 'x', rejectedAt: 1000 }]);
    let got: any[] = [];
    const send = async (v: any) => { got.push(v); };
    await drainQueue(send, { store: s, now: () => 2000 });
    assert.equal(got.length, 0);
    await drainQueue(send, { store: s, now: () => 1000 + RETRY_REJECTED_MS });
    assert.deepEqual(got, [venta('a')]);
    const s2 = box([{ ...venta('a'), rejected: 'x', rejectedAt: 1000 }]);
    assert.equal((await drainQueue(send, { store: s2, now: () => 2000, force: true })).sent, 1);
  });
  await t('una venta que entra mientras se manda la cola no se pisa', async () => {
    const s = box([venta('a')]);
    await drainQueue(async () => { s.setItem(OFFLINE_QUEUE, JSON.stringify([...readQueue(s), venta('nueva')])); }, { store: s });
    assert.deepEqual(ids(s), ['nueva']);
    dropSale(venta('nueva'), s);
    assert.deepEqual(ids(s), []);
  });
  await t('celular: el mismo cobro reintentado lleva el mismo id', () => {
    const a = nextAttempt(null, 'x', 'mostrador');
    assert.equal(a.check, null);
    assert.equal(nextAttempt(a.attempt, 'x', 'mostrador').attempt.id, a.attempt.id);
  });
  await t('celular: si el ticket cambió, id nuevo y primero se pregunta por el anterior', () => {
    const a = nextAttempt(null, 'x', 'mostrador').attempt;
    const b = nextAttempt(a, 'y', 'mostrador');
    assert.notEqual(b.attempt.id, a.id);
    assert.equal(b.check, a);
    assert.equal(nextAttempt(a, 'x', 'mesa-1').check, null, 'otra mesa no tiene nada que ver');
    assert.ok(maybeSaved(new Error('red')) && maybeSaved(http(504)) && !maybeSaved(http(400)));
  });
  console.log(`\n${ok} pruebas OK`);
})().catch((e) => { console.error('FALLA', e); process.exit(1); });
