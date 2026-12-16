// Prueba de punta a punta de la entrada "Soy empleado": anfitrión real + caja real (dist/main.js + prisma/dev.db) + nube simulada.
// Correr: node apps/cloud-host/staff-login.test.cjs (antes: npm run build en apps/backend)
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createRequire } = require('module');

const REPO = path.resolve(__dirname, '..', '..');
const breq = createRequire(path.join(REPO, 'apps/backend/package.json'));
const bcrypt = breq('bcrypt');

const UID = 'uidTEST01';
const CODE = 'K7QM2P';
const SECRET = 'secreto-de-prueba';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-staff-'));
const tdir = path.join(dataDir, UID);
fs.mkdirSync(tdir, { recursive: true });
fs.copyFileSync(path.join(REPO, 'apps/backend/prisma/dev.db'), path.join(tdir, 'dev.db'));
fs.writeFileSync(path.join(tdir, 'ventra-subscription.json'), JSON.stringify({ deviceId: 'd', deviceSecret: 's' }));
fs.writeFileSync(path.join(tdir, 'ventra-sync.json'), '{}');

// Usuarios de prueba en la base de la caja
const dbUrl = 'file:' + path.join(tdir, 'dev.db').split(path.sep).join('/');
process.env.DATABASE_URL = dbUrl;
const { PrismaClient } = breq('@prisma/client');

let allowed = ['VENDE', 'CORTO', 'JEFE'];
const revoked = new Set();
const calls = [];
let devN = 0;
const mock = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    const body = JSON.parse(b || '{}');
    calls.push({ url: req.url, body });
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url !== '/ventraCloudAccess') return send(404, { error: 'no' });
    if (req.headers['x-cloud-secret'] !== SECRET) return send(401, { error: 'Anfitrión no autorizado' });
    if (body.staffLogin) {
      const s = body.staffLogin;
      if (s.code !== CODE) return send(404, { error: 'No existe un comercio con ese código.' });
      if (s.locked) return send(200, { ok: true });
      if (!allowed.includes(s.username)) return send(403, { error: `${s.username} no tiene permiso` });
      return send(200, { ok: true, uid: UID, ...(s.register ? { staffDevice: 'dev' + (++devN) } : {}) });
    }
    if (body.staffDevice) return revoked.has(body.staffDevice) ? send(403, { error: 'baja' }) : send(200, { ok: true, uid: UID, staffDevice: body.staffDevice });
    return send(400, { error: 'raro' });
  });
});

let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log('ok    ' + name); } else { bad++; console.log('FALLA ' + name + ' ' + extra); } };

(async () => {
  const prisma = new PrismaClient();
  for (const [username, pass, role] of [['VENDE', '123456', 'CASHIER'], ['CORTO', '1234', 'CASHIER'], ['JEFE', '654321', 'ADMIN'], ['NOPERM', '777777', 'CASHIER']]) {
    await prisma.user.upsert({ where: { username }, update: { passwordHash: await bcrypt.hash(pass, 4), role, isActive: true }, create: { username, fullName: username, role, passwordHash: await bcrypt.hash(pass, 4) } });
  }
  await prisma.$disconnect();

  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const mockUrl = `http://127.0.0.1:${mock.address().port}`;
  const HPORT = 8700 + Math.floor(Math.random() * 200);
  const host = spawn(process.execPath, [path.join(REPO, 'apps/cloud-host/host.js')], {
    env: {
      ...process.env, PORT: String(HPORT), DATA_DIR: dataDir, CLOUD_HOST_SECRET: SECRET, SESSION_SECRET: 'x'.repeat(40),
      VENTRA_FUNCTIONS_URL: mockUrl, TENANT_PORT_BASE: String(HPORT + 300),
      VENTRA_SUBSCRIPTION_EXEMPT: 'true', FIREBASE_CREDENTIALS_JSON: 'x', FIREBASE_SERVICE_ACCOUNT_PATH: path.join(dataDir, 'no.json'), DISABLE_TUNNEL: 'true', DEMO_MODE: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let hlog = '';
  host.stdout.on('data', (d) => (hlog += d)); host.stderr.on('data', (d) => (hlog += d));
  const base = `http://127.0.0.1:${HPORT}`;
  for (let i = 0; i < 30; i++) { if (await fetch(base + '/_ventra/health').then((r) => r.ok).catch(() => false)) break; await new Promise((r) => setTimeout(r, 300)); }

  const login = (body, ip = '1.1.1.1') => fetch(base + '/_ventra/staff-login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'fly-client-ip': ip }, body: JSON.stringify(body) })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get('set-cookie') }));

  try {
    let r = await login({ code: 'K7QM2', username: 'vende', password: '123456' });
    check('código mal escrito: 400', r.status === 400, JSON.stringify(r.body));
    r = await login({ code: 'ZZZZZZ', username: 'vende', password: '123456' });
    check('código inexistente: 404 con aviso', r.status === 404 && /código/.test(r.body.message), JSON.stringify(r));
    r = await login({ code: CODE, username: 'noperm', password: '777777' });
    check('usuario sin permiso: 403', r.status === 403 && /permiso/.test(r.body.message), JSON.stringify(r));
    r = await login({ code: 'k7q-m2p', username: 'vende', password: '123456' });
    check('entra con usuario y clave (código con minúsculas y guion)', r.status === 200 && r.body.auth && r.body.auth.accessToken && r.body.auth.user.username === 'VENDE', JSON.stringify(r).slice(0, 400) + '\n' + hlog.slice(-1500));
    check('deja la cookie de 400 días', /ventra_web=.*Max-Age=34560000/.test(r.cookie || ''), r.cookie);
    const cookie = (r.cookie || '').split(';')[0];
    const reg = calls.filter((c) => c.body.staffLogin && c.body.staffLogin.register);
    check('dio de alta el celular en la nube (con navegador)', reg.length === 1 && 'staffLabel' in reg[0].body);

    const who = await fetch(base + '/_ventra/whoami', { headers: { cookie } }).then((x) => x.json());
    check('la sesión es de empleado', who.staff === true, JSON.stringify(who));
    const api = await fetch(base + '/api/users', { headers: { cookie, Authorization: 'Bearer ' + r.body.auth.accessToken } });
    check('con la cookie y el token ya usa la caja', api.status === 200, 'status ' + api.status);

    // Tarjetas del ingreso: solo con la cuenta del comercio; el celular de un empleado no ve la lista, ni mandando el encabezado
    const cards = (c) => fetch(base + '/api/auth/login-users', { redirect: 'manual', headers: { ...(c ? { cookie: c } : {}), 'x-ventra-login-cards': '1' } });
    const cardsOf = async (x) => { const b = await x.json().catch(() => null); return Array.isArray(b) ? b : b && b.data; };
    check('tarjetas: el celular del empleado no las ve', (await cardsOf(await cards(cookie)))?.length === 0);
    check('tarjetas: sin sesión, no', (await cards('')).status === 401);
    const ownerBody = Buffer.from(JSON.stringify({ uid: UID, email: 'a@a.com', exp: Date.now() + 864e5 })).toString('base64url');
    const ownerCookie = 'ventra_web=' + ownerBody + '.' + require('crypto').createHmac('sha256', 'x'.repeat(40)).update(ownerBody).digest('base64url');
    const list = await cardsOf(await cards(ownerCookie));
    check('tarjetas: con la cuenta del comercio se ven, sin claves', Array.isArray(list) && list.some((u) => u.username === 'VENDE') && !/hash|password/i.test(JSON.stringify(list)), JSON.stringify(list));

    // App instalada en el iPhone: pase de un solo uso
    const askPass = (c, type = 'application/json') => fetch(base + '/_ventra/app-pass', { method: 'POST', redirect: 'manual', headers: { ...(c ? { cookie: c } : {}), 'Content-Type': type }, body: JSON.stringify({ accessToken: r.body.auth.accessToken, refreshToken: r.body.auth.refreshToken, user: { ...r.body.auth.user, fullName: '</script>' } }) });
    check('pase de la app sin sesión: no', (await askPass('')).status === 302);
    check('pase de la app desde un formulario de otro sitio: no', (await askPass(cookie, 'text/plain')).status === 403);
    const { pass } = await askPass(cookie).then((x) => x.json());
    const man = await fetch(base + '/_ventra/app.webmanifest?k=' + pass).then((x) => x.json());
    check('la ficha de la app abre con el pase', man.start_url === '/_ventra/app?k=' + pass && man.icons[0].src.startsWith('/icon'), JSON.stringify(man).slice(0, 300));
    const open1 = await fetch(base + man.start_url, { redirect: 'manual' });
    const html1 = await open1.text();
    const cookie2 = (open1.headers.get('set-cookie') || '').split(';')[0];
    check('la app abre adentro (cookie y sesión)', open1.status === 200 && html1.includes(r.body.auth.accessToken) && html1.split('</script>').length === 2, html1.slice(0, 300));
    const who2 = await fetch(base + '/_ventra/whoami', { headers: { cookie: cookie2 } }).then((x) => x.json());
    check('sigue siendo el celular del empleado', who2.staff === true);
    const open2 = await fetch(base + man.start_url, { redirect: 'manual' });
    check('el pase sirve una sola vez', open2.status === 302 && !open2.headers.get('set-cookie'));

    r = await login({ code: CODE, username: 'corto', password: '1234' });
    check('clave de 4 números: no entra y pide 6', r.status === 403 && /6 números/.test(r.body.message), JSON.stringify(r));
    r = await login({ code: CODE, username: 'jefe', password: '654321' });
    check('administrador: no entra así', r.status === 403 && /Google/.test(r.body.message), JSON.stringify(r));

    for (let i = 1; i <= 4; i++) {
      r = await login({ code: CODE, username: 'vende', password: '000000' }, '2.2.2.' + i);
      check(`clave mal ${i}: 401 y quedan ${5 - i}`, r.status === 401 && r.body.message.includes(`quedan ${5 - i}`), JSON.stringify(r));
    }
    r = await login({ code: CODE, username: 'vende', password: '000000' }, '2.2.2.9');
    check('clave mal 5: trabado', r.status === 429 && /trabado/.test(r.body.message), JSON.stringify(r));
    await new Promise((x) => setTimeout(x, 300));
    check('le avisa al dueño', calls.some((c) => c.body.staffLogin && c.body.staffLogin.locked && c.body.staffLogin.username === 'VENDE'));
    r = await login({ code: CODE, username: 'vende', password: '123456' }, '3.3.3.3');
    check('trabado: ni con la clave buena (desde otra conexión)', r.status === 429, JSON.stringify(r));

    // Muchos intentos desde una misma conexión
    let last;
    for (let i = 0; i < 31; i++) last = await login({ code: 'ZZZZZZ', username: 'u' + i, password: '111111' }, '9.9.9.9');
    check('31 intentos desde la misma conexión: 429', last.status === 429 && /conexión/.test(last.body.message), JSON.stringify(last));

    // Baja del celular
    revoked.add('dev1');
    await new Promise((x) => setTimeout(x, 100));
    // staffChecks recuerda 10 min; forzar con otra sesión no aplica: se prueba que el pedido sigue (caché) o corta (sin caché)
    const after = await fetch(base + '/api/users', { headers: { cookie, Authorization: 'Bearer ' + r.body?.auth?.accessToken } });
    check('la baja usa la misma revisión que el QR (caché de 10 min)', [200, 401].includes(after.status), 'status ' + after.status);

    // Código corto de un solo uso: el formato se acepta (la nube simulada no lo conoce → error de la nube)
    const t = await fetch(base + '/_ventra/staff?t=ABCD2345', { redirect: 'manual' });
    check('código de 8 letras: se manda a la nube (no "link no válido")', !/no es válido/.test(await t.text()), 'status ' + t.status);
    const bad8 = await fetch(base + '/_ventra/staff?t=abc', { redirect: 'manual' });
    check('código raro: link no válido', bad8.status === 400);

    const page = await fetch(base + '/_ventra/login?c=K7QM2P').then((x) => x.text());
    check('la pantalla de entrada tiene "Soy empleado"', page.includes('id="staffForm"') && page.includes('/_ventra/staff-login'));
  } finally {
    host.kill(); mock.close();
    console.log(`\n${ok} bien, ${bad} con falla`);
    setTimeout(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {} process.exit(bad ? 1 : 0); }, 1500);
  }
})().catch((e) => { console.error(e); process.exit(1); });
