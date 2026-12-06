/**
 * Promociones y Combos en GO, de punta a punta: GoService real sobre una base SQLite temporal, el
 * puente real de GoDelivery (functions/ventra-bridge.js) y Firestore en el emulador. No toca producción.
 *
 *   npx firebase-tools emulators:exec --only firestore --project demo-godelivery "npm run test:go-promos"
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import { createRequire } from 'module';
import { execSync } from 'child_process';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Falta el emulador de Firestore');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-go-promos-'));
process.env.DATABASE_URL = `file:${path.join(DIR, 'test.db').replace(/\\/g, '/')}`;
process.env.VENTRA_SUBSCRIPTION_EXEMPT = 'true';
process.env.VENTRA_FUNCTIONS_URL = 'http://127.0.0.1:9';
process.env.GO_FUNCTIONS_URL = 'http://127.0.0.1:5991';
execSync('npx prisma db push --skip-generate', { cwd: path.resolve(__dirname, '..'), env: process.env, stdio: 'ignore' });

const GO_REPO = process.env.GO_REPO || path.resolve(__dirname, '../../../../GoDelivery');
const goRequire = createRequire(path.join(GO_REPO, 'functions/package.json'));
const { initializeApp } = goRequire('firebase-admin/app');
const { getFirestore } = goRequire('firebase-admin/firestore');
const bridge = goRequire('./ventra-bridge.js');
initializeApp({ projectId: 'demo-godelivery' });
const db = getFirestore();

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaService } = require('../src/database/prisma.service');
const { GoService } = require('../src/modules/go/go.service');
const { PromotionsController } = require('../src/modules/promotions/promotions.controller');
const mute = (): any => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => Promise.resolve(undefined)) });

let ok = 0, fallas = 0;
const t = async (n: string, fn: () => Promise<void>) => {
  try { await fn(); ok++; console.log(`ok    ${n}`); } catch (e: any) { fallas++; console.log(`FALLA ${n}\n      ${e.message}`); }
};

async function main() {
  const calls: any[] = [];
  const server = http.createServer((req, res: any) => {
    let raw = '';
    req.on('data', (d) => (raw += d)).on('end', () => {
      const body = JSON.parse(raw || '{}');
      if (body.action === 'catalog') calls.push(body);
      res.status = (c: number) => { res.statusCode = c; return res; };
      res.json = (j: any) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(j)); };
      bridge.handle(db, {}, { method: req.method, body, get: (h: string) => req.headers[h] }, res, console);
    });
  }).listen(5991);

  const prisma = new PrismaService();
  await prisma.onModuleInit();
  const go: any = new GoService(prisma, mute(), mute());
  await go.ensureTables();
  go.classifyForGo = async () => {};
  const promosApi = new PromotionsController(prisma, { touch() {} });

  const CID = `c${Date.now()}`;
  await db.collection('comercios').doc(CID).set({ name: 'Escabiados', isActive: true });
  await db.collection('ventra_links').doc('ABCD1234').set({ comercioId: CID, createdAt: new Date() });
  const col = db.collection(`comercios/${CID}/products`);
  const combos = async () => (await col.where('isCombo', '==', true).get()).docs.map((d: any) => ({ id: d.id, ...d.data() }));
  const offers = async () => (await db.collection('offers').where('comercioId', '==', CID).get()).docs.map((d: any) => ({ id: d.id, ...d.data() }));

  const P = (name: string, salePrice: number) => prisma.product.create({ data: { name, salePrice, costPrice: 1, stock: 10 } });
  const fernet = await P('FERNET BRANCA LITRO', 27700);
  const coca = await P('COCA COLA 2.25', 5200);
  const vino = await P('VINO', 4000);
  const promo = (o: any) => promosApi.create({ limitType: 'NONE', ...o });
  const fc = { name: 'PROMO FERNET', type: 'FIXED_COMBO', fixedPrice: 35000, products: [{ productId: fernet.id, quantity: 1, groupId: 'a' }, { productId: coca.id, quantity: 2, groupId: 'b' }] };
  const p1: any = await promo(fc);

  await go.linkWithCode('ABCD1234');
  await go.reconcile();
  await t('sin los productos publicados, el combo no sale y dice por qué', async () => {
    assert.strictEqual((await combos()).length, 0);
    assert.match((await go.listPromos())[0].reason, /no está publicado/);
  });
  await go.updateSettings({ publishMode: 'all' });
  await go.reconcile();
  await t('el combo aparece solo, con precio, lo que incluye y en Promos', async () => {
    const [c] = await combos();
    assert.ok(c, 'no está');
    assert.strictEqual(c.price, 35000);
    assert.strictEqual(c.comboRegularPrice, 38100);
    assert.strictEqual(c.isAvailable, true);
    assert.strictEqual(c.ventraId, `promo:${p1.id}`);
    assert.deepStrictEqual(c.comboItems.map((x: any) => [x.qty, x.name]), [[1, 'FERNET BRANCA LITRO'], [2, 'COCA COLA 2.25']]);
    for (const it of c.comboItems) assert.ok((await col.doc(it.productId).get()).exists);
    const cat = (await db.doc(`comercios/${CID}/categories/${c.categoryId}`).get()).data();
    assert.strictEqual(cat.name, 'Promos');
    assert.strictEqual(cat.order, -1);
    assert.ok((await go.listPromos())[0].inGo);
  });
  await t('sin cambios no se manda nada', async () => {
    calls.length = 0;
    await go.reconcile();
    assert.strictEqual(calls.length, 0);
  });
  await t('cambia el precio en la caja y cambia en GO, sin duplicarse', async () => {
    await promosApi.update(p1.id, { ...fc, fixedPrice: 33000 });
    await go.reconcile();
    const all = await combos();
    assert.strictEqual(all.length, 1);
    assert.strictEqual(all[0].price, 33000);
  });
  await t('las veces que se vendió llegan a GO (sin reenviar en cada venta)', async () => {
    await prisma.promotion.update({ where: { id: p1.id }, data: { soldStock: 270 } });
    await go.reconcile();
    assert.strictEqual((await combos())[0].popularity, 90);
    calls.length = 0;
    await prisma.promotion.update({ where: { id: p1.id }, data: { soldStock: 273 } });
    await go.reconcile();
    assert.strictEqual(calls.length, 0);
  });
  await t('oculto desde el panel de GO, la caja no lo vuelve a mostrar', async () => {
    const [c] = await combos();
    await col.doc(c.id).update({ hiddenInGo: true, isAvailable: false });
    await promosApi.update(p1.id, { ...fc, fixedPrice: 34000 });
    await go.reconcile();
    assert.strictEqual((await combos())[0].isAvailable, false);
    await col.doc(c.id).update({ hiddenInGo: false, isAvailable: true });
  });
  await t('la publicación completa no lo oculta', async () => {
    go.lastFullAt = 0;
    await go.reconcile();
    assert.strictEqual((await combos())[0].isAvailable, true);
  });
  await t('una caja sin actualizar (no conoce las promos) no oculta los combos', async () => {
    const [l]: any[] = await prisma.$queryRawUnsafe('SELECT api_key FROM go_link');
    await go.bridge('catalog', { upserts: [], publishedIds: [fernet.id, coca.id, vino.id] }, l.api_key);
    assert.strictEqual((await combos())[0].isAvailable, true);
  });
  let p2x1: any;
  await t('2x1 y % salen como ofertas; 3x2 y productos a elegir no, con motivo', async () => {
    p2x1 = await promo({ name: 'VINO 2X1', type: 'NX_M', nValue: 2, mValue: 1, products: [{ productId: vino.id }] });
    await promo({ name: 'COCA -10', type: 'DISCOUNT_PERCENT', discountPercentage: 10, products: [{ productId: coca.id }] });
    await promo({ name: '3X2', type: 'NX_M', nValue: 3, mValue: 2, products: [{ productId: vino.id }] });
    await promo({ name: 'A ELEGIR', type: 'FIXED_COMBO', fixedPrice: 9000, products: [{ productId: vino.id, groupId: 'g' }, { productId: coca.id, groupId: 'g' }] });
    await promo({ name: 'VENCIDA', type: 'FIXED_COMBO', fixedPrice: 9000, endDate: '2020-01-01', products: [{ productId: vino.id, quantity: 2 }] });
    await go.reconcile();
    assert.strictEqual((await combos()).length, 1);
    const os = await offers();
    assert.deepStrictEqual(os.map((o: any) => [o.title, o.type, o.value, o.active, o.productIds.length]).sort(), [['COCA -10', 'percentage', 10, true, 1], ['VINO 2X1', '2x1', null, true, 1]]);
    const st = Object.fromEntries((await go.listPromos()).map((x: any) => [x.name, x.reason]));
    assert.match(st['3X2'], /2x1/); assert.match(st['A ELEGIR'], /a elegir/); assert.match(st['VENCIDA'], /venci/);
  });
  await t('oferta pausada en GO queda pausada; borrada en la caja se apaga', async () => {
    const coca10 = (await offers()).find((o: any) => o.title === 'COCA -10');
    await db.collection('offers').doc(coca10.id).update({ active: false });
    await promosApi.delete(p2x1.id);
    await go.reconcile();
    assert.ok((await offers()).every((o: any) => o.active === false));
    await promosApi.update(p2x1.id, { name: 'VINO 2X1', type: 'NX_M', nValue: 2, mValue: 1, products: [{ productId: vino.id }] });
    await prisma.promotion.update({ where: { id: p2x1.id }, data: { isActive: true } });
    await go.reconcile();
    assert.deepStrictEqual((await offers()).map((o: any) => [o.title, o.active]).sort(), [['COCA -10', false], ['VINO 2X1', true]]);
  });
  await t('una oferta hecha a mano en GO no se toca', async () => {
    await db.collection('offers').doc('mia' + CID).set({ comercioId: CID, title: 'MIA', active: true, type: '2x1', productIds: [] });
    go.lastFullAt = 0;
    await go.reconcile();
    assert.strictEqual((await db.collection('offers').doc('mia' + CID).get()).data().active, true);
  });
  await t('con stock: el combo se agota cuando falta algo de lo que incluye', async () => {
    await go.updateSettings({ syncStock: true });
    await prisma.product.update({ where: { id: coca.id }, data: { stock: 1 } });
    await go.reconcile(); await go.reconcile();
    assert.strictEqual((await combos())[0].isAvailable, false);
    await prisma.product.update({ where: { id: coca.id }, data: { stock: 9 } });
    await go.reconcile();
    assert.strictEqual((await combos())[0].stockQuantity, 4);
  });
  await t('borrado en la caja, sale de la tienda', async () => {
    await promosApi.delete(p1.id);
    await go.reconcile();
    assert.strictEqual((await combos())[0].isAvailable, false);
  });
  console.log(`\n${ok} bien, ${fallas} mal`);
  server.close();
  process.exit(fallas ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
