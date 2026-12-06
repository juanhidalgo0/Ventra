// Prueba de humo por HTTP: arranca el backend compilado (dist/main.js) con una base de prueba y
// hace pedidos de verdad. Las demás pruebas llaman a los servicios directo y no pasan por Express:
// así se escapó (2026-11-11) que un lector JSON de una sola ruta dejaba a TODOS los demás pedidos sin
// cuerpo y el login decía "username should not be empty". Correr ANTES de publicar:
//   npm run build && npm run test:http
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const main = path.join(root, 'dist', 'main.js');
if (!fs.existsSync(main)) { console.error('Falta dist/main.js: corré npm run build'); process.exit(1); }
const src = path.join(root, 'prisma', 'dev.db');
if (!fs.existsSync(src)) { console.error('Falta prisma/dev.db (base con el esquema) para copiar'); process.exit(1); }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-http-'));
fs.copyFileSync(src, path.join(dir, 'test.db'));
const PORT = String(3900 + Math.floor(Math.random() * 90));
const base = `http://127.0.0.1:${PORT}/api`;
const child = spawn(process.execPath, [main], {
  cwd: dir,
  env: {
    ...process.env, PORT, DATABASE_URL: `file:${path.join(dir, 'test.db').replace(/\\/g, '/')}`,
    VENTRA_SUBSCRIPTION_EXEMPT: 'true', VENTRA_FUNCTIONS_URL: 'http://127.0.0.1:9', FIREBASE_CREDENTIALS_JSON: 'x',
    FIREBASE_SERVICE_ACCOUNT_PATH: path.join(dir, 'no-existe.json'), DISABLE_TUNNEL: 'true', DEMO_MODE: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });

const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const msg = (r) => [].concat(r.body.message || '').join(' ');

let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log(`ok    ${name}`); } else { bad++; console.log(`FALLA ${name} ${extra}`); } };

(async () => {
  let up = false;
  for (let i = 0; i < 90 && !up; i++) {
    up = await fetch(`${base}/sync-progress`).then((r) => r.ok).catch(() => false);
    if (!up) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!up) { console.error('El backend no arrancó:\n' + log.slice(-3000)); child.kill(); process.exit(1); }

  const login = await post('/auth/login', { username: 'NO.EXISTE', password: 'clave-equivocada' });
  check('el login recibe usuario y contraseña (no "should not be empty")', !/should not be empty|must be a string/.test(msg(login)), JSON.stringify(login));
  check('usuario inexistente: 401', login.status === 401, `status ${login.status}`);

  const empty = await post('/auth/login', {});
  check('login vacío: 400 con el aviso de validación', empty.status === 400 && /should not be empty/.test(msg(empty)), JSON.stringify(empty));

  const extra = await post('/auth/login', { username: 'A', password: 'B', campoQueNoExiste: 1 });
  check('campos de más se rechazan (whitelist)', extra.status === 400, JSON.stringify(extra));

  // La ruta de boletas acepta cuerpos grandes (sin sesión da 401, pero NO 413)
  const big = await post('/purchases/scan-invoice-json', { images: [{ data: 'A'.repeat(3 * 1024 * 1024) }] });
  check('boleta grande por JSON: no la corta el tamaño (401 sin sesión)', big.status === 401, `status ${big.status}`);

  // "Revisar en la PC" (bot de WhatsApp): manda lo leído de una boleta larga, también grande
  const bigPrev = await post('/purchases/pending-from-preview', { preview: { items: [{ name: 'A'.repeat(600 * 1024) }] }, via: 'WhatsApp' });
  check('boleta para revisar en la PC: no la corta el tamaño (401 sin sesión)', bigPrev.status === 401, `status ${bigPrev.status}`);

  // Las demás rutas siguen con el tope normal
  const bigElse = await post('/auth/login', { username: 'A'.repeat(200 * 1024), password: 'x' });
  check('otras rutas mantienen el tope de tamaño (413)', bigElse.status === 413, `status ${bigElse.status}`);

  // ── Permisos y plata, con usuarios de verdad (la base ya quedó con todas sus columnas al arrancar) ──
  process.env.DATABASE_URL = `file:${path.join(dir, 'test.db').replace(/\\/g, '/')}`;
  const { PrismaClient } = require(path.join(root, 'node_modules', '@prisma', 'client'));
  const bcrypt = require(path.join(root, 'node_modules', 'bcrypt'));
  const prisma = new PrismaClient();
  try {
    const users = {};
    for (const [username, role] of [['PRUEBA.CAJERO', 'CASHIER'], ['PRUEBA.ADMIN', 'ADMIN']]) {
      users[role] = await prisma.user.upsert({ where: { username }, update: { passwordHash: await bcrypt.hash('246810', 4), role, isActive: true }, create: { username, fullName: username, role, passwordHash: await bcrypt.hash('246810', 4) } });
    }
    const tokenOf = async (username) => (await post('/auth/login', { username, password: '246810' })).body.accessToken;
    const cajero = await tokenOf('PRUEBA.CAJERO');
    const jefe = await tokenOf('PRUEBA.ADMIN');
    check('entran el cajero y el administrador de prueba', !!cajero && !!jefe);
    const call = (method, p, token, body) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined })
      .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

    // Borrar compras: una boleta "Por revisar" la descarta cualquiera; una compra cargada, solo administrador o encargado
    const sup = await prisma.supplier.create({ data: { name: 'Proveedor de prueba' } });
    const pend = await prisma.purchase.create({ data: { supplierId: sup.id, userId: users.CASHIER.id, total: 100, status: 'PENDING' } });
    const done = await prisma.purchase.create({ data: { supplierId: sup.id, userId: users.CASHIER.id, total: 100, status: 'COMPLETED' } });
    check('cajero descarta una boleta "Por revisar"', (await call('DELETE', `/purchases/${pend.id}`, cajero)).status === 200);
    const r1 = await call('DELETE', `/purchases/${done.id}`, cajero);
    check('cajero NO borra una compra cargada (403)', r1.status === 403 && !!(await prisma.purchase.findUnique({ where: { id: done.id } })), JSON.stringify(r1));
    check('administrador sí la borra', (await call('DELETE', `/purchases/${done.id}`, jefe)).status === 200);

    // Cuenta corriente: el monto y el tipo se validan, y el usuario sale de la sesión
    const cli = await prisma.client.create({ data: { name: 'Cliente de prueba', balance: 1000 } });
    for (const [name, body] of [['monto negativo', { type: 'PAYMENT', amount: -500 }], ['monto en cero', { type: 'PAYMENT', amount: 0 }], ['monto que no es número', { type: 'PAYMENT', amount: 'mucho' }], ['tipo inventado', { type: 'REGALO', amount: 100 }]]) {
      const r = await call('POST', `/clients/${cli.id}/movement`, cajero, body);
      check(`cuenta corriente: ${name} → 400`, r.status === 400, JSON.stringify(r));
    }
    check('cuenta corriente: el saldo no se movió con los pedidos inválidos', (await prisma.client.findUnique({ where: { id: cli.id } })).balance === 1000);
    const pay = await call('POST', `/clients/${cli.id}/movement`, cajero, { type: 'PAYMENT', amount: '300', userId: users.ADMIN.id });
    check('cuenta corriente: un pago válido baja la deuda', pay.status === 201 && (await prisma.client.findUnique({ where: { id: cli.id } })).balance === 700, JSON.stringify(pay));
    check('cuenta corriente: queda a nombre del cajero aunque mande otro userId', pay.body.userId === users.CASHIER.id, JSON.stringify(pay.body));
  } catch (err) {
    check('permisos y plata', false, err.stack || String(err));
  } finally {
    await prisma.$disconnect();
  }

  child.kill();
  console.log(`\n${ok} bien, ${bad} mal`);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows puede tener la base abierta un momento */ }
  process.exit(bad ? 1 : 0);
})().catch((err) => { console.error(err); child.kill(); process.exit(1); });
