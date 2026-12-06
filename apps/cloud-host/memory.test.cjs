// Prueba del control de memoria del anfitrión: tope de cajas prendidas, apagar la que hace más
// tiempo que no se usa, no apagar las que publican en GO, negarse a prender una caja si no hay
// memoria y lo que informa /_ventra/health. Usa una caja falsa (no hace falta compilar el backend).
// Correr: node apps/cloud-host/memory.test.cjs
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const SESSION = 'x'.repeat(40);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-mem-'));
const fakeBackend = path.join(dataDir, 'fake-backend.js');
fs.writeFileSync(fakeBackend, "require('http').createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ port: process.env.PORT, url: q.url })); }).listen(Number(process.env.PORT), '127.0.0.1');");
for (const uid of ['comercioA1', 'comercioB2', 'comercioC3', 'comercioGO']) {
  const d = path.join(dataDir, uid);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'ventra-subscription.json'), '{"deviceId":"d","deviceSecret":"s"}');
  fs.writeFileSync(path.join(d, 'ventra-sync.json'), '{}');
}
// Un backend.log grande se rota al prender la caja
fs.writeFileSync(path.join(dataDir, 'comercioA1', 'backend.log'), Buffer.alloc(21 * 1048576, 97));

const cookie = (uid) => {
  const body = Buffer.from(JSON.stringify({ uid, email: null, exp: Date.now() + 3600e3 })).toString('base64url');
  return `ventra_web=${body}.${crypto.createHmac('sha256', SESSION).update(body).digest('base64url')}`;
};
const get = (port, url, uid) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: url, headers: uid ? { cookie: cookie(uid) } : {} }, (r) => {
    let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* html */ } resolve({ status: r.statusCode, json: j }); });
  }).on('error', reject);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log('ok    ' + name); } else { bad++; console.log('FALLA ' + name + ' ' + extra); } };

function startHost(port, env) {
  const p = spawn(process.execPath, [path.join(__dirname, 'host.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, BACKEND_MAIN: fakeBackend, CLOUD_HOST_SECRET: 's', SESSION_SECRET: SESSION, VENTRA_FUNCTIONS_URL: 'http://127.0.0.1:9', TENANT_PORT_BASE: String(port + 100), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  p.stdout.on('data', (c) => (out += c)); p.stderr.on('data', (c) => (out += c));
  p.log = () => out;
  return new Promise((resolve) => { const t = setInterval(() => { if (out.includes('Escuchando')) { clearInterval(t); resolve(p); } }, 50); });
}

(async () => {
  // 1) Tope de 2 cajas, sin espera mínima de uso para apagar, memoria "de sobra"
  let host = await startHost(18450, { MAX_TENANTS: '2', EVICT_MIN_IDLE_MINUTES: '0', MEM_SOFT_FREE_MB: '1', MEM_HARD_FREE_MB: '1' });
  try {
    check('A responde', (await get(18450, '/api/x', 'comercioA1')).status === 200);
    check('el log grande de A se rotó', fs.existsSync(path.join(dataDir, 'comercioA1', 'backend.log.1')) && fs.statSync(path.join(dataDir, 'comercioA1', 'backend.log')).size < 1048576);
    await sleep(20);
    check('B responde', (await get(18450, '/api/x', 'comercioB2')).status === 200);
    let h = (await get(18450, '/_ventra/health')).json;
    check('health: 2 cajas, tope 2', h.cajas === 2 && h.maxCajas === 2, JSON.stringify(h));
    check('health: memoria y disco', h.memoria && h.memoria.totalMB > 0 && h.memoria.libreMB > 0 && h.disco && h.disco.totalMB > 0, JSON.stringify(h));
    await sleep(20);
    // C pide lugar: se apaga A (la que hace más tiempo que no se usa), B sigue
    check('C responde', (await get(18450, '/api/x', 'comercioC3')).status === 200);
    h = (await get(18450, '/_ventra/health')).json;
    check('con C: siguen 2 cajas y se apagó 1', h.cajas === 2 && h.apagadasPorMemoria === 1, JSON.stringify(h));
    check('se apagó A, no B', /apago la caja de comercioA1/.test(host.log()) && !/apago la caja de comercioB2/.test(host.log()), host.log());
    // Pedidos simultáneos de la misma caja: se prende una sola vez
    const many = await Promise.all([1, 2, 3, 4].map(() => get(18450, '/api/x', 'comercioA1')));
    check('4 pedidos a la vez de A: todos 200', many.every((r) => r.status === 200));
    check('4 pedidos a la vez de A: una sola caja nueva', (host.log().match(/Levantando la caja de comercioA1/g) || []).length === 2, host.log());
    // La que publica en GO no se apaga para hacer lugar
    fs.writeFileSync(path.join(dataDir, 'comercioGO', 'go-keepalive'), '');
    check('GO responde', (await get(18450, '/api/x', 'comercioGO')).status === 200);
    await sleep(20);
    check('B vuelve', (await get(18450, '/api/x', 'comercioB2')).status === 200);
    check('GO sigue prendida', !/apago la caja de comercioGO/.test(host.log()), host.log());
  } finally { host.kill(); await sleep(300); }

  // 2) Sin memoria suficiente (mínimo imposible): la caja nueva no se prende y se avisa
  fs.rmSync(path.join(dataDir, 'comercioGO', 'go-keepalive'));
  host = await startHost(18550, { MEM_HARD_FREE_MB: '99999999', MEM_SOFT_FREE_MB: '99999999' });
  try {
    const r = await get(18550, '/api/x', 'comercioA1');
    check('sin memoria: 503 con mensaje claro', r.status === 503 && /mucha carga/.test(r.json && r.json.message), JSON.stringify(r));
    const h = (await get(18550, '/_ventra/health')).json;
    check('sin memoria: health cuenta la rechazada y no hay cajas', h.rechazadas === 1 && h.cajas === 0 && !!h.ultimaRechazada, JSON.stringify(h));
    check('sin memoria: queda en el registro', /ALERTA memoria: no se prende la caja de comercioA1/.test(host.log()), host.log());
  } finally { host.kill(); await sleep(300); }

  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
