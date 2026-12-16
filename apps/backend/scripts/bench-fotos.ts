/**
 * Mide cuánto pesan las fotos de los productos en las consultas de todos los días, sobre una base
 * armada como la de un kiosco real: miles de productos, cerca de mil con foto base64 de 60-100 KB
 * guardada como antes (en products.image_url), e historia de ventas. No se conecta a nada.
 *
 *   npx tsx scripts/bench-fotos.ts                       (con el código de esta carpeta)
 *   BENCH_ROOT=<otra carpeta apps/backend> npx tsx ...   (con el código de otra copia, p. ej. la de antes)
 *
 * Variables: BENCH_PRODUCTS (4000), BENCH_PHOTOS (900), BENCH_DB (base modelo; se arma si no existe).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import { execSync } from 'child_process';

const ROOT = path.resolve(process.env.BENCH_ROOT || path.resolve(__dirname, '..'));
const N = Number(process.env.BENCH_PRODUCTS || 4000);
const PHOTOS = Number(process.env.BENCH_PHOTOS || 900);
const TEMPLATE = path.resolve(process.env.BENCH_DB || path.join(os.tmpdir(), `ventra-bench-fotos-${N}-${PHOTOS}.db`));
const WORK = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-bench-')), 'bench.db');

process.env.VENTRA_SUBSCRIPTION_EXEMPT = 'true';
process.env.VENTRA_FUNCTIONS_URL = 'http://127.0.0.1:9';
process.env.FIREBASE_CREDENTIALS_JSON = 'x';
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = path.join(os.tmpdir(), 'no-existe-ventra.json');

const mute = (): any => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => Promise.resolve(undefined)) });
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ms = (t0: bigint) => Number(process.hrtime.bigint() - t0) / 1e6;

/** Base modelo con el esquema de ROOT y las fotos dentro de products (como estaban antes) */
function buildTemplate() {
  if (fs.existsSync(TEMPLATE)) return;
  console.log(`Armando la base modelo (${N} productos, ${PHOTOS} con foto) en ${TEMPLATE}...`);
  const tmp = TEMPLATE + '.tmp';
  try { fs.unlinkSync(tmp); } catch { /* no estaba */ }
  execSync('npx prisma db push --skip-generate', { cwd: ROOT, env: { ...process.env, DATABASE_URL: `file:${tmp.replace(/\\/g, '/')}` }, stdio: 'ignore' });
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(tmp);
  // Sin la tabla nueva: la base tiene que ser como la de una PC antes de actualizar
  db.exec(`DROP TABLE IF EXISTS product_images`);
  const now = Date.now();
  db.exec('BEGIN');
  db.prepare(`INSERT INTO users (id, username, password_hash, full_name, role, created_at, updated_at) VALUES ('u1','ADMIN','x','Dueño','ADMIN',?,?)`).run(now, now);
  db.prepare(`INSERT INTO cash_register_sessions (id, user_id, terminal_name, opening_amount, status, opened_at) VALUES ('s1','u1','Caja 1',0,'OPEN',?)`).run(now);
  const cats: string[] = [];
  for (let c = 0; c < 30; c++) {
    const id = `cat${c}`; cats.push(id);
    db.prepare(`INSERT INTO categories (id, name) VALUES (?,?)`).run(id, `RUBRO ${c}`);
  }
  // Las fotos repartidas al azar entre los productos (como se cargan en un kiosco de verdad)
  const withPhoto = new Set<number>();
  while (withPhoto.size < Math.min(PHOTOS, N)) withPhoto.add(Math.floor(Math.random() * N));
  const ins = db.prepare(`INSERT INTO products (id, barcode, name, category_id, sale_price, cost_price, stock, min_stock, image_url, is_active, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`);
  for (let i = 0; i < N; i++) {
    const kb = 60 + Math.floor(Math.random() * 40);
    // JPEG ya comprimido: bytes al azar (no se comprimen más), en base64 como lo guarda la app
    const img = withPhoto.has(i) ? `data:image/jpeg;base64,${crypto.randomBytes(Math.floor(kb * 1024 * 0.75)).toString('base64')}` : null;
    ins.run(`p${String(i).padStart(5, '0')}`, String(7790000000000 + i), `PRODUCTO ${i}`, cats[i % cats.length], 1000 + (i % 50) * 100, 600, 500, 5, img, now - i * 1000, now - i * 1000);
  }
  // Historia: 6000 ventas de los últimos 60 días, de 1 a 4 renglones
  const sale = db.prepare(`INSERT INTO sales (id, sale_number, user_id, session_id, subtotal, total, payment_method_summary, status, created_at) VALUES (?,?,?,?,?,?,'CASH','COMPLETED',?)`);
  const item = db.prepare(`INSERT INTO sale_items (id, sale_id, product_id, product_name, unit_price, quantity, subtotal, total) VALUES (?,?,?,?,1000,1,1000,1000)`);
  for (let s = 0; s < 6000; s++) {
    const id = `sale${s}`;
    sale.run(id, s + 1, 'u1', 's1', 1000, 1000, now - Math.floor(Math.random() * 60 * 86400000));
    for (let k = 0; k < 1 + (s % 4); k++) {
      const p = Math.floor(Math.random() * N);
      item.run(`${id}-${k}`, id, `p${String(p).padStart(5, '0')}`, `PRODUCTO ${p}`);
    }
  }
  db.exec('COMMIT');
  db.exec('VACUUM');
  db.close();
  fs.renameSync(tmp, TEMPLATE);
}

async function main() {
  buildTemplate();
  fs.copyFileSync(TEMPLATE, WORK);
  process.env.DATABASE_URL = `file:${WORK.replace(/\\/g, '/')}`;
  const { PrismaService } = require(path.join(ROOT, 'src/database/prisma.service'));
  const { SalesService } = require(path.join(ROOT, 'src/modules/sales/sales.service'));
  const { ProductsService } = require(path.join(ROOT, 'src/modules/products/products.service'));
  const { CashRegisterService } = require(path.join(ROOT, 'src/modules/cash-register/cash-register.service'));

  const sizeMb = () => (fs.statSync(WORK).size / 1048576).toFixed(1);
  console.log(`Código: ${ROOT}`);
  console.log(`Base: ${sizeMb()} MB`);
  const prisma = new PrismaService();
  let t0 = process.hrtime.bigint();
  await prisma.onModuleInit();
  console.log(`Arranque (con el paso de fotos si lo hay): ${ms(t0).toFixed(0)} ms`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT)`);
  const products = new ProductsService(prisma, mute(), mute(), mute());
  const cash = new CashRegisterService(prisma, mute(), mute(), mute());
  const sales = new SalesService(prisma, mute(), mute(), mute(), cash, mute());

  const withPhoto: string[] = (await prisma.$queryRawUnsafe(
    `SELECT id FROM products WHERE image_url IS NOT NULL AND image_url <> '' ORDER BY id LIMIT 300`) as any[]).map((r: any) => r.id);
  const noPhoto: string[] = (await prisma.$queryRawUnsafe(
    `SELECT id FROM products WHERE image_url IS NULL ORDER BY id LIMIT 300`) as any[]).map((r: any) => r.id);

  const runs = (n: number, fn: (i: number) => Promise<any>) => (async () => {
    const times: number[] = [];
    await fn(-1); // una de calentamiento
    for (let i = 0; i < n; i++) { const t = process.hrtime.bigint(); await fn(i); times.push(ms(t)); }
    return times;
  })();

  const out: Record<string, number> = {};
  const show = (name: string, times: number[]) => {
    out[name] = median(times);
    console.log(`${name.padEnd(42)} mediana ${median(times).toFixed(1).padStart(8)} ms   (mín ${Math.min(...times).toFixed(1)}, máx ${Math.max(...times).toFixed(1)})`);
  };

  show('Cobrar (3 productos con foto, 1 sin)', await runs(40, (i) => {
    const k = (i + 1) * 3;
    const items = [withPhoto[k % 300], withPhoto[(k + 1) % 300], withPhoto[(k + 2) % 300], noPhoto[k % 300]]
      .map((productId) => ({ productId, quantity: 1, price: 1000 }));
    return sales.create('u1', { sessionId: 's1', items, payments: [{ method: 'CASH', amount: 4000 }] });
  }));
  show('GET /products/pos-catalog (entero)', await runs(8, () => products.getPOSCatalog()));
  show('Lista de productos (primera página, 50)', await runs(20, () => products.findAll({ skip: 0, take: 50 })));
  show('Lista de productos (búsqueda "PRODUCTO 1")', await runs(20, () => products.findAll({ search: 'PRODUCTO 1', take: 50 })));
  show('Lista de productos (solo con foto)', await runs(20, () => products.findAll({ hasImage: true, take: 50 })));
  show('Ficha de un producto con foto', await runs(40, (i) => products.findById(withPhoto[(i + 5) % 300])));
  const photoServed = await runs(40, async (i) => {
    const img = await products.getProductImage(withPhoto[(i + 7) % 300]);
    if (!img || !('data' in img) || img.data.length < 40000) throw new Error('la foto no se sirvió entera');
  });
  show('Servir una foto (/api/product-images/:id)', photoServed);
  const [c] = await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM products WHERE substr(image_url,1,5) = 'data:'`) as any[];
  console.log(`Fotos que siguen dentro de products: ${Number(c.n)}`);
  await prisma.$disconnect();
  console.log(JSON.stringify(out));
}

main().catch((e) => { console.error(e); process.exit(1); });
