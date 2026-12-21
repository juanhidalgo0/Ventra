// Fotos de productos entre cajas, con la foto en su propia tabla (product_images). Nube falsa (PGlite +
// sync.js real) y cajas con el SyncService real sobre bases armadas de cero. Nada toca la nube real.
//   npm run fotos             -> todas las cajas con esta versión
//   npm run fotos -- --vieja  -> la caja B con la versión anterior (foto adentro de products)
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { execSync } from 'child_process';

const ROOT = path.resolve(__dirname, '../..');
const BACK = path.join(ROOT, 'apps/backend');
const { PrismaClient } = require(path.join(BACK, 'node_modules/@prisma/client'));
const { DatabaseSync } = require('node:sqlite');
const { PGlite } = require('@electric-sql/pglite');
const cs = require(`${ROOT}/firebase/functions/sync`);
const ar = require(`${ROOT}/firebase/functions/archive`);
const { SyncService } = require(`${BACK}/src/modules/sync/sync.service`);
const { ensureProductImages } = require(`${BACK}/src/database/product-images`);

const VIEJA = process.argv.includes('--vieja');
/** Último commit con la foto adentro de products */
const COMMIT_VIEJO = '10b8d86';
const DIR = path.join(__dirname, 'tmp', process.env.SIM_DIR || 'fotos');
const T = 'tenant-fotos';
let fallas = 0;
const ok = (cond: boolean, msg: string) => { console.log(`${cond ? 'ok   ' : 'FALLA'} ${msg}`); if (!cond) fallas++; };
const foto = (nombre: string) => `data:image/jpeg;base64,${Buffer.from(nombre + ':' + crypto.createHash('sha512').update(nombre).digest('hex').repeat(400)).toString('base64')}`;

async function main() {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  execSync('npx prisma db push --skip-generate', { cwd: BACK, env: { ...process.env, DATABASE_URL: `file:${DIR}/base.db` }, stdio: 'ignore' });
  const open = (f: string) => new DatabaseSync(path.join(DIR, f));
  {
    const db = open('base.db');
    // Como en las cajas ya instaladas: la tabla la arma ensureProductImages con INTEGER (Prisma la lee como
    // Int32), no el esquema de Prisma con BIGINT. Con BIGINT esta prueba no veía el error de la v1.0.149.
    db.exec('DROP TABLE product_images');
    db.exec(`CREATE TABLE product_images (product_id TEXT NOT NULL PRIMARY KEY, data TEXT NOT NULL, hash TEXT, updated_at INTEGER NOT NULL)`);
    const now = Date.now();
    db.prepare(`INSERT INTO users (id, username, password_hash, full_name, role, created_at, updated_at) VALUES ('u1','ADMIN','x','Dueño','ADMIN',?,?)`).run(now, now);
    const ins = db.prepare(`INSERT INTO products (id, name, barcode, sale_price, cost_price, stock, image_url, created_at, updated_at) VALUES (?,?,?,100,50,50,?,?,?)`);
    ins.run('p1', 'CON FOTO 1', '7790000000011', foto('p1'), now, now);
    ins.run('p2', 'CON FOTO 2', '7790000000028', foto('p2'), now, now);
    ins.run('p3', 'FOTO DE INTERNET', '7790000000035', 'https://ejemplo.test/p3.jpg', now, now);
    ins.run('p4', 'SIN FOTO', '7790000000042', null, now, now);
    ins.run('raro /?#&%1', 'ID RARO', '7790000000059', foto('raro'), now, now);
    db.close();
  }
  const vacia = (f: string) => {
    fs.copyFileSync(path.join(DIR, 'base.db'), path.join(DIR, f));
    const db = open(f);
    db.exec('PRAGMA foreign_keys = OFF');
    for (const r of db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma%'`).all()) db.exec(`DELETE FROM "${r.name}"`);
    db.close();
  };
  fs.copyFileSync(path.join(DIR, 'base.db'), path.join(DIR, 'a.db'));
  vacia('b.db'); vacia('c.db');

  const pg = new PGlite();
  const sql = { query: async (t: string, p: any[]) => (await pg.query(t, p)).rows };
  await cs.ensureSchema(sql);
  const images: Record<string, string> = {};
  const n: Record<string, number> = {};
  const fail = (status: number, error: string) => Object.assign(new Error(error), { response: { status, data: { error } } });
  const cloudCall = (dev: string) => async (action: string, body: any = {}) => {
    n[`${dev}.${action}`] = (n[`${dev}.${action}`] || 0) + 1;
    let r: any;
    if (action === 'register') r = await cs.register(sql, T, dev, body.kind || 'pc', body.v);
    else if (action === 'report') r = await cs.report(sql, T, dev, body.status);
    else if (action === 'claimLedger') r = await cs.claimLedger(sql, T);
    else if (action === 'push') { if (!cs.validRows(body.rows)) throw fail(400, 'Filas inválidas'); r = await cs.push(sql, T, dev, body.rows, body.gen); }
    else if (action === 'pull') r = await cs.pull(sql, T, dev, body.after, !!body.all, !!body.fresh, body.limit, body.part, body.cut, body.until);
    else if (action === 'fullStart') r = await cs.fullStart(sql, T);
    else if (action === 'pullTable') r = await cs.pullTable(sql, T, body);
    else if (action === 'archives') r = await ar.list(sql, T);
    else if (action === 'archiveDeletes') r = await ar.deletes(sql, T, body.after);
    else if (action === 'putImage') { images[body.productId] = body.dataUrl; r = { ok: true }; }
    else if (action === 'getImage') { if (!images[body.productId]) throw fail(404, 'Sin foto'); r = { ok: true, dataUrl: images[body.productId] }; }
    else throw fail(400, 'Acción desconocida');
    return JSON.parse(JSON.stringify(r));
  };
  const mk = (name: string, Svc: any = SyncService) => {
    const dir = path.join(DIR, name); fs.mkdirSync(dir, { recursive: true });
    const prisma = new PrismaClient({ datasourceUrl: `file:${DIR}/${name}.db` });
    const cwd = process.cwd(); process.chdir(dir);
    const svc: any = new Svc(prisma, { getDeviceCredentials: () => ({ deviceId: name, deviceSecret: 'x' }) });
    process.chdir(cwd);
    svc.call = cloudCall(name);
    const cycle = async () => { svc.nextPullAt = 0; svc.retryAt = 0; svc.historyRetryAt = 0; await svc.cycle(); if (svc.lastError) { ok(false, `${name}: ${svc.lastError}`); } };
    return { svc, prisma, cycle, name };
  };
  const q = async (c: any, s: string, ...p: any[]) => (await c.prisma.$queryRawUnsafe(s, ...p)) as any[];
  const x = async (c: any, s: string, ...p: any[]) => c.prisma.$executeRawUnsafe(s, ...p);
  const setFoto = async (c: any, id: string, v: string | null) => { await new Promise((r) => setTimeout(r, 15)); await x(c, `UPDATE products SET image_url = ?, updated_at = ? WHERE id = ?`, v, Date.now(), id); };
  /** La foto que muestra la caja: la de la tabla si hay enlace; si no, lo que diga products */
  const ver = async (c: any, id: string): Promise<string | null> => {
    const [p] = await q(c, `SELECT image_url AS u FROM products WHERE id = ?`, id);
    if (!p) return 'NO EXISTE';
    if (!p.u || !String(p.u).startsWith('/api/product-images/')) return p.u ?? null;
    const [i] = await q(c, `SELECT data FROM product_images WHERE product_id = ?`, id);
    return i?.data ?? 'ENLACE ROTO';
  };
  const cnt = async (c: any, t: string, w = '1=1') => Number((await q(c, `SELECT count(*) AS n FROM ${t} WHERE ${w}`))[0].n);
  const settle = async (cs_: any[]) => { for (let i = 0; i < 4; i++) for (const c of cs_) await c.cycle(); };
  const bajar = async (c: any) => { for (let i = 0; i < 12; i++) await c.cycle(); };
  const IDS = ['p1', 'p2', 'p3', 'p4', 'raro /?#&%1'];
  const iguales = async (c1: any, c2: any, ids = IDS) => { for (const id of ids) if (await ver(c1, id) !== await ver(c2, id)) return `${id}: ${String(await ver(c1, id)).slice(0, 50)} / ${String(await ver(c2, id)).slice(0, 50)}`; return ''; };

  // ── La caja A ya sincronizaba y se actualiza: las fotos pasan a la tabla ──
  const A = mk('a');
  for (let i = 0; i < 3; i++) await A.cycle();
  const antes = { put: n['a.putImage'] || 0, push: n['a.push'] || 0 };
  ok(antes.put === 3, `A sube sus 3 fotos (${antes.put})`);
  const m1 = await ensureProductImages(A.prisma);
  const m2 = await ensureProductImages(A.prisma);
  ok(m1.moved === 3 && m2.moved === 0 && await cnt(A, 'products', `image_url LIKE 'data:%'`) === 0, `la actualización pasa las 3 fotos, y volver a arrancar no hace nada (${m1.moved}, ${m2.moved})`);
  ok(await ver(A, 'p1') === foto('p1') && await ver(A, 'raro /?#&%1') === foto('raro') && await ver(A, 'p3') === 'https://ejemplo.test/p3.jpg', 'A sigue mostrando las mismas fotos');
  ok(await cnt(A, 'sync_outbox') === 0, 'pasar las fotos no deja nada pendiente de subir');
  await A.cycle();
  ok((n['a.putImage'] || 0) === antes.put, 'ninguna foto se vuelve a subir');

  // ── Caja B ──
  let viejo = '';
  let SvcB: any = SyncService;
  if (VIEJA) {
    viejo = `${BACK}/src/modules/sync/sync.service.sim-viejo.ts`;
    fs.writeFileSync(viejo, execSync(`git -C "${ROOT}" show ${COMMIT_VIEJO}:apps/backend/src/modules/sync/sync.service.ts`, { maxBuffer: 1e8 }).toString());
    try { SvcB = require(viejo).SyncService; } finally { fs.unlinkSync(viejo); }
  }
  const B = mk('b', SvcB);
  const actualizarB = async () => { if (!VIEJA) await ensureProductImages(B.prisma); };
  if (VIEJA) await x(B, `DROP TABLE product_images`); else await actualizarB();
  await bajar(B);
  ok(!(await iguales(A, B)), `B baja todas las fotos de A ${await iguales(A, B)}`);
  ok(!(n['b.putImage']), 'B no vuelve a subir lo que bajó');

  // ── Cambios en los dos sentidos ──
  await setFoto(A, 'p1', foto('p1-nueva')); await settle([A, B]);
  ok(await ver(B, 'p1') === foto('p1-nueva'), 'foto cambiada en A llega a B');
  await setFoto(B, 'p2', foto('p2-desde-b')); await settle([B, A]);
  ok(await ver(A, 'p2') === foto('p2-desde-b'), 'foto cambiada en B llega a A');
  await setFoto(A, 'p4', foto('p4')); await settle([A, B]);
  ok(await ver(B, 'p4') === foto('p4'), 'foto puesta a un producto que no tenía llega a B');
  await setFoto(A, 'p4', null); await settle([A, B]);
  ok(await ver(B, 'p4') === null && await cnt(A, 'product_images', `product_id = 'p4'`) === 0, 'foto quitada en A se quita en B');
  await setFoto(B, 'p4', foto('p4')); await settle([B, A]);
  ok(await ver(A, 'p4') === foto('p4'), 'la misma foto vuelta a poner (en B) llega a A');
  await setFoto(A, 'p4', 'https://ejemplo.test/p4.jpg'); await settle([A, B]);
  ok(await ver(B, 'p4') === 'https://ejemplo.test/p4.jpg', 'foto cambiada por una de internet llega a B');
  await setFoto(A, 'p3', foto('p3')); await settle([A, B]);
  ok(await ver(B, 'p3') === foto('p3'), 'de internet a foto propia llega a B');

  // Quitar la foto en A cuando B todavía no la terminó de bajar: no reaparece
  const dl = B.svc.downloadImages; B.svc.downloadImages = async () => 0;
  await setFoto(A, 'p4', foto('p4-fugaz')); await A.cycle(); await B.cycle();
  await setFoto(A, 'p4', null); await A.cycle(); await B.cycle();
  B.svc.downloadImages = dl; await settle([B, A]);
  if (!VIEJA) ok(await ver(B, 'p4') === null && await ver(A, 'p4') === null, 'foto quitada antes de que B la baje: no reaparece');
  else if (await ver(B, 'p4') !== null) { await setFoto(A, 'p4', 'https://ejemplo.test/x.jpg'); await settle([A, B]); }

  // ── Vender o cambiar el precio no mueve fotos ──
  const p0 = [n['a.putImage'] || 0, n['b.putImage'] || 0, n['a.getImage'] || 0, n['b.getImage'] || 0].join();
  await x(B, `UPDATE products SET stock = stock - 1, updated_at = ? WHERE id = 'p1'`, Date.now());
  await x(A, `UPDATE products SET sale_price = 321, updated_at = ? WHERE id = 'p2'`, Date.now());
  await settle([A, B]);
  ok([n['a.putImage'] || 0, n['b.putImage'] || 0, n['a.getImage'] || 0, n['b.getImage'] || 0].join() === p0 && !(await iguales(A, B)), 'vender y cambiar precios no sube ni baja fotos');

  // ── Las dos cajas sin internet cambian la misma foto ──
  await setFoto(A, 'p1', foto('p1-a')); await setFoto(B, 'p1', foto('p1-b'));
  await A.cycle(); await B.cycle(); await settle([A, B]);
  const fin = await ver(A, 'p1');
  ok(fin === await ver(B, 'p1') && (fin === foto('p1-a') || fin === foto('p1-b')), `las dos cambian la misma foto: terminan iguales (A=${fin === foto('p1-a') ? 'la de A' : fin === foto('p1-b') ? 'la de B' : 'otra'} B=${await ver(B, 'p1') === foto('p1-a') ? 'la de A' : 'la de B'})`);

  // ── Fila apartada: el producto llega antes que su categoría ──
  {
    const db = open('a.db'); db.exec('PRAGMA foreign_keys = OFF'); db.exec('PRAGMA busy_timeout = 5000');
    db.prepare(`UPDATE products SET category_id = 'cat9', updated_at = ? WHERE id = 'p2'`).run(Date.now()); db.close();
    const g0 = n['b.getImage'] || 0;
    await A.cycle(); await B.cycle();
    const apartado = await cnt(B, 'sync_parked', `tbl = 'products' AND id = 'p2'`);
    await actualizarB(); // B se reinicia con el producto apartado: la limpieza no se lleva su foto
    await x(A, `INSERT INTO categories (id, name) VALUES ('cat9','NUEVE')`);
    await settle([A, B]);
    ok(apartado === 1 && await ver(B, 'p2') === foto('p2-desde-b'), `producto apartado (${apartado}) vuelve con su foto`);
    if (!VIEJA) ok((n['b.getImage'] || 0) === g0, 'y sin volver a bajarla');
  }

  // ── Borrar un producto ──
  await x(A, `INSERT INTO products (id, name, sale_price, cost_price, stock, image_url, created_at, updated_at) VALUES ('p9','BORRAR',1,1,1,?,?,?)`, foto('p9'), Date.now(), Date.now());
  await settle([A, B]);
  ok(await ver(B, 'p9') === foto('p9'), 'producto nuevo con foto llega a B');
  await x(A, `DELETE FROM products WHERE id = 'p9'`); await settle([A, B]);
  await ensureProductImages(A.prisma); await actualizarB();
  ok(await ver(B, 'p9') === 'NO EXISTE' && await cnt(A, 'product_images', `product_id = 'p9'`) === 0 && (VIEJA || await cnt(B, 'product_images', `product_id = 'p9'`) === 0), 'producto borrado: no quedan fotos sueltas');

  // ── Recuperar desde la nube: reusa las fotos que ya tiene ──
  const g1 = n['a.getImage'] || 0;
  await A.svc.restoreFromCloud(); await bajar(A);
  ok(!(await iguales(A, B)) && (n['a.getImage'] || 0) === g1, `A recupera todo desde la nube con sus fotos, sin bajarlas de nuevo (${(n['a.getImage'] || 0) - g1} bajadas) ${await iguales(A, B)}`);

  // ── Caja nueva ──
  const C = mk('c'); await ensureProductImages(C.prisma); await bajar(C);
  ok(!(await iguales(A, C)), `una caja nueva baja todas las fotos ${await iguales(A, C)}`);
  await settle([A, B, C]);
  for (const c of [A, B, C]) ok(await cnt(c, 'sync_outbox') === 0 && await cnt(c, 'sync_img_fetch') === 0 && await cnt(c, 'sync_images', 'uploaded = 0') === 0, `${c.name}: nada pendiente`);
  const enNube = (await pg.query(`SELECT count(*)::int n FROM sync_rows WHERE tbl = 'product_images' OR (tbl = 'products' AND (data->>'image_url' LIKE '/api/%' OR data->>'image_url' LIKE 'data:%'))`)).rows[0].n;
  ok(enNube === 0, 'a la nube nunca viajan enlaces locales ni la foto adentro de la fila');

  for (const c of [A, B, C]) await c.prisma.$disconnect();
  console.log(`\n${VIEJA ? '[B con la versión anterior] ' : ''}${fallas ? `${fallas} con falla` : 'todo bien'}`);
  process.exit(fallas ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
