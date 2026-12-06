// Prueba de la caja web en varias máquinas, de punta a punta: dos anfitriones de verdad (m1 y m2,
// cada uno con su carpeta), un "fly" de mentira que reparte los pedidos y respeta fly-replay, y las
// funciones de la nube de mentira (ventraCloudRoute con cloud-route.js real sobre una Firestore en
// memoria, y ventraCloudAccess para dar de alta la caja en la máquina nueva).
// Correr: node apps/cloud-host/routing.test.cjs
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const route = require('../../firebase/functions/cloud-route');
const { createFakeDb } = require('../../firebase/functions/cloud-route.fakedb.cjs');

const SESSION = 'y'.repeat(40);
const SECRET = 'secreto-de-prueba';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-route-'));
const dirs = { m1: path.join(root, 'm1'), m2: path.join(root, 'm2') };
const PORTS = { m1: 18610, m2: 18620, fly: 18630, fn: 18640 };
fs.mkdirSync(dirs.m1); fs.mkdirSync(dirs.m2);

// Caja falsa: contesta su puerto y anota cada pedido en hits.log de su carpeta; acepta websockets (eco)
const fakeBackend = path.join(root, 'fake-backend.js');
fs.writeFileSync(fakeBackend, `
const fs = require('fs');
const srv = require('http').createServer((q, r) => {
  fs.appendFileSync('hits.log', q.method + ' ' + q.url + '\\n');
  let n = 0; q.on('data', (c) => (n += c.length));
  q.on('end', () => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ port: process.env.PORT, url: q.url, bytes: n })); });
});
srv.on('upgrade', (q, s) => {
  s.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nX-Port: ' + process.env.PORT + '\\r\\n\\r\\n');
  s.on('data', (d) => s.write(d));
});
srv.listen(Number(process.env.PORT), '127.0.0.1');
`);
const mkStore = (machine, uid, ready = true) => {
  const d = path.join(dirs[machine], uid);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'ventra-subscription.json'), '{"deviceId":"viejo","deviceSecret":"s"}');
  if (ready) fs.writeFileSync(path.join(d, 'ventra-sync.json'), '{}');
};
mkStore('m1', 'comercioA1'); // ya vivía en la máquina de siempre
mkStore('m1', 'comercioB2');

const cookie = (uid) => {
  const body = Buffer.from(JSON.stringify({ uid, email: null, exp: Date.now() + 3600e3 })).toString('base64url');
  return `ventra_web=${body}.${crypto.createHmac('sha256', SESSION).update(body).digest('base64url')}`;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log('ok    ' + name); } else { bad++; console.log('FALLA ' + name + ' ' + extra); } };

// ── Funciones de la nube de mentira ──
const { db, admin } = createFakeDb();
const accessCalls = [];
const fnServer = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c));
  req.on('end', async () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers['x-cloud-secret'] !== SECRET) return send(401, { error: 'no' });
    const body = JSON.parse(b || '{}');
    try {
      if (req.url === '/ventraCloudRoute') {
        if (body.action === 'resolve') return send(200, await route.resolve(db, admin, body));
        if (body.action === 'beat') return send(200, await route.beat(db, admin, body));
      }
      if (req.url === '/ventraCloudAccess' && body.hostUid) {
        accessCalls.push(body);
        const home = db._get(`ventra_cloud_homes/${body.hostUid}`);
        if (!home || home.machine !== body.machine) return send(409, { error: 'otra máquina' });
        return send(200, { ok: true, uid: body.hostUid, deviceId: 'nuevo-' + body.machine, deviceSecret: 'x' });
      }
      send(404, { error: 'no existe' });
    } catch (err) { send(err.status || 500, { error: err.message }); }
  });
});

// ── "fly" de mentira: reparte (o manda a la que se pide con x-test-machine) y repite con fly-replay ──
const flyLog = [];
function sendTo(machine, req, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const up = http.request({ host: '127.0.0.1', port: PORTS[machine], method: req.method, path: req.url, headers: { ...req.headers, ...extraHeaders } }, (r) => {
      const chunks = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) }));
    });
    up.on('error', reject);
    up.end(body);
  });
}
let rr = 0;
const fly = http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const body = Buffer.concat(chunks);
    const first = req.headers['x-test-machine'] || (rr++ % 2 ? 'm2' : 'm1');
    try {
      let r = await sendTo(first, req, body);
      const replay = r.headers['fly-replay'];
      if (replay) {
        const to = /instance=([^;]+)/.exec(replay)[1];
        flyLog.push(`${first}->${to}`);
        if (body.length > 1024 * 1024) { res.writeHead(500); return res.end('fly no repite más de 1 MB'); }
        r = await sendTo(to, req, body, { 'fly-replay-src': `instance=${first};region=gru` });
      }
      res.writeHead(r.status, r.headers); res.end(r.body);
    } catch (err) { res.writeHead(502); res.end('fly: ' + err.message); }
  });
});
fly.on('upgrade', (req, socket, head) => {
  const target = req.headers['x-test-machine'] || 'm1';
  const up = net.connect(PORTS[target], '127.0.0.1', () => {
    up.write([`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`), '', ''].join('\r\n'));
    if (head.length) up.write(head);
    up.pipe(socket); socket.pipe(up);
  });
  up.on('error', () => socket.destroy());
});

function startHost(machine) {
  const p = spawn(process.execPath, [path.join(__dirname, 'host.js')], {
    env: {
      ...process.env, PORT: String(PORTS[machine]), DATA_DIR: dirs[machine], BACKEND_MAIN: fakeBackend,
      CLOUD_HOST_SECRET: SECRET, SESSION_SECRET: SESSION, VENTRA_FUNCTIONS_URL: `http://127.0.0.1:${PORTS.fn}`,
      TENANT_PORT_BASE: String(PORTS[machine] * 2 + 1000), MACHINE_ID: machine, CLOUD_REPLAY: 'fly', ROUTE_BEAT_MS: '400',
      CLOUD_PEERS: JSON.stringify({ m1: `http://127.0.0.1:${PORTS.m1}`, m2: `http://127.0.0.1:${PORTS.m2}` }),
      MEM_SOFT_FREE_MB: '1', MEM_HARD_FREE_MB: '1', FLY_MACHINE_ID: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  p.stdout.on('data', (c) => (out += c)); p.stderr.on('data', (c) => (out += c));
  p.log = () => out;
  return new Promise((resolve) => { const t = setInterval(() => { if (out.includes('Escuchando')) { clearInterval(t); resolve(p); } }, 50); });
}
const tenantPortOf = (machine) => (port) => Number(port) >= PORTS[machine] * 2 + 1000 && Number(port) < PORTS[machine] * 2 + 3000;

function req(machine, method, url, uid, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const h = { ...(uid ? { cookie: cookie(uid) } : {}), ...(machine ? { 'x-test-machine': machine } : {}), ...headers };
    if (body != null && !h['transfer-encoding']) h['content-length'] = Buffer.byteLength(body);
    const r = http.request({ host: '127.0.0.1', port: PORTS.fly, method, path: url, headers: h }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* html */ } resolve({ status: res.statusCode, json: j, text: b }); });
    });
    r.on('error', reject);
    r.end(body);
  });
}
async function waitFor(fn, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; }

(async () => {
  await new Promise((r) => fnServer.listen(PORTS.fn, '127.0.0.1', r));
  await new Promise((r) => fly.listen(PORTS.fly, '127.0.0.1', r));
  let m1 = await startHost('m1');
  const m2 = await startHost('m2');
  try {
    check('m1 reclama sus comercios con el primer pulso', await waitFor(() => (db._get('ventra_cloud_homes/comercioA1') || {}).machine === 'm1' && (db._get('ventra_cloud_homes/comercioB2') || {}).machine === 'm1'));
    await waitFor(() => !!db._get('ventra_cloud_machines/m2'));

    // 1) Pedido común que entra por m2 de un comercio de m1: fly-replay, lo atiende m1
    let r = await req('m2', 'GET', '/api/productos', 'comercioA1');
    check('GET por m2 de un comercio de m1: lo atiende la caja de m1', r.status === 200 && tenantPortOf('m1')(r.json && r.json.port), JSON.stringify(r));
    check('… pasando por fly-replay (no por m2)', flyLog.includes('m2->m1'), JSON.stringify(flyLog));
    r = await req('m1', 'GET', '/api/productos', 'comercioA1');
    check('GET directo a m1: sin replay', r.status === 200 && tenantPortOf('m1')(r.json.port));

    // 2) Cuerpo grande (boleta de 2 MB): por la red privada, no por fly-replay
    const before = flyLog.length;
    r = await req('m2', 'POST', '/api/purchases/scan-invoice-json', 'comercioA1', 'A'.repeat(2 * 1024 * 1024), { 'content-type': 'application/json' });
    check('boleta de 2 MB por m2: llega entera a la caja de m1', r.status === 200 && tenantPortOf('m1')(r.json.port) && r.json.bytes === 2 * 1024 * 1024, JSON.stringify(r).slice(0, 300));
    check('… sin fly-replay', flyLog.length === before);

    // 3) Websocket por m2: se pasa a m1 por la red privada
    const ws = await new Promise((resolve) => {
      const s = net.connect(PORTS.fly, '127.0.0.1', () => {
        s.write(`GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nx-test-machine: m2\r\ncookie: ${cookie('comercioA1')}\r\n\r\n`);
      });
      let got = '';
      s.on('data', (d) => { got += d; if (/\r\n\r\n/.test(got) && !got.includes('hola')) s.write('hola'); if (got.includes('hola')) { s.destroy(); resolve(got); } });
      s.on('error', () => resolve(got)); setTimeout(() => { s.destroy(); resolve(got); }, 4000);
    });
    const wsPort = (/X-Port: (\d+)/i.exec(ws) || [])[1];
    check('websocket por m2: lo atiende la caja de m1 y hace eco', /101/.test(ws) && tenantPortOf('m1')(wsPort) && ws.includes('hola'), ws);

    // 4) Comercio nuevo que entra por m2: vive en m2 y su caja se arma ahí
    r = await req('m2', 'GET', '/api/x', 'comercioNuevo9');
    check('comercio nuevo por m2: vive en m2', (db._get('ventra_cloud_homes/comercioNuevo9') || {}).machine === 'm2');
    check('… m2 da de alta su caja (credencial nueva) y muestra "preparando"', r.status === 503 && /Preparando/.test(r.json && r.json.message) && fs.existsSync(path.join(dirs.m2, 'comercioNuevo9', 'ventra-subscription.json')) && accessCalls.some((c) => c.hostUid === 'comercioNuevo9' && c.machine === 'm2'), JSON.stringify(r));
    check('… y m1 no tiene nada de ese comercio', !fs.existsSync(path.join(dirs.m1, 'comercioNuevo9')));

    // 5) El bot (de la función, con el secreto) para un comercio de m1 que entra por m2
    r = await req('m2', 'POST', '/_ventra/bot', null, JSON.stringify({ uid: 'comercioA1', calls: [{ method: 'GET', path: '/api/products' }] }), { 'x-cloud-secret': SECRET, 'content-type': 'application/json' });
    const hitsA = () => { try { return fs.readFileSync(path.join(dirs.m1, 'comercioA1', 'hits.log'), 'utf8'); } catch { return ''; } };
    check('bot por m2: lo atiende m1', /support-login/.test(hitsA()), `status ${r.status} ${r.text.slice(0, 200)}`);
    r = await req('m2', 'POST', '/_ventra/bot', null, JSON.stringify({ uid: 'comercioA1', calls: [] }), { 'x-cloud-secret': 'mal', 'content-type': 'application/json' });
    check('bot sin el secreto: 401 y no se pasa', r.status === 401);

    // 6) Un pedido con la marca de reenvío falsa no se atiende fuera de su casa
    r = await req('m2', 'GET', '/api/x', 'comercioA1', null, { 'x-ventra-hop': 'inventada' });
    check('marca de reenvío inventada: no cambia nada (replay normal a m1)', r.status === 200 && tenantPortOf('m1')(r.json.port));

    // 7) Mudanza en caliente: comercioB2 pasa a m2 (como si m1 se hubiera caído y vuelto)
    await req('m1', 'GET', '/api/x', 'comercioB2');
    check('B prendido en m1', /Caja de comercioB2 lista/.test(m1.log()));
    db._set('ventra_cloud_homes/comercioB2', { machine: 'm2' });
    check('pulso de m1: apaga la caja de B (vive en m2)', await waitFor(() => /comercioB2 ahora vive en m2/.test(m1.log()) && /Caja de comercioB2 detenida/.test(m1.log())), m1.log().slice(-1500));
    check('… y aparta su carpeta', await waitFor(() => fs.readdirSync(dirs.m1).some((d) => d.startsWith('comercioB2.moved-'))), fs.readdirSync(dirs.m1).join(','));

    // 8) m1 se cae: sus comercios pasan a m2 y se rearman ahí
    m1.kill(); await sleep(300);
    db._set('ventra_cloud_machines/m1', { lastBeat: Date.now() - 4 * 60e3 });
    // fly todavía no sabe: un pedido chunked (no se puede repetir) va por la red privada, falla y m2 vuelve a preguntar
    r = await req('m2', 'POST', '/api/x', 'comercioA1', 'hola', { 'transfer-encoding': 'chunked' });
    check('m1 caída: primer pedido → "se está pasando a otra máquina"', r.status === 503 && /otra máquina/.test(r.json && r.json.message), JSON.stringify(r) + '\n' + m2.log().split('\n').filter((l) => /Ruteo|comercioA1/.test(l)).join('\n'));
    r = await req('m2', 'GET', '/api/x', 'comercioA1');
    check('m1 caída: A se muda a m2', (db._get('ventra_cloud_homes/comercioA1') || {}).machine === 'm2' && db._get('ventra_cloud_homes/comercioA1').prev === 'm1');
    check('… m2 la da de alta y se rearma desde la nube', r.status === 503 && /Preparando/.test(r.json && r.json.message) && fs.existsSync(path.join(dirs.m2, 'comercioA1', 'ventra-subscription.json')), JSON.stringify(r));

    // 9) m1 vuelve con la carpeta vieja de A: la aparta (su credencial ya no sirve)
    m1 = await startHost('m1');
    check('m1 vuelve: aparta la carpeta vieja de A', await waitFor(() => fs.readdirSync(dirs.m1).some((d) => d.startsWith('comercioA1.moved-')) && !fs.existsSync(path.join(dirs.m1, 'comercioA1'))), fs.readdirSync(dirs.m1).join(',') + '\n' + m1.log().slice(-800));
    r = await req('m1', 'GET', '/api/x', 'comercioA1');
    check('m1 vuelve: un pedido de A por m1 va a m2', r.status === 503 && /Preparando/.test(r.json && r.json.message) && flyLog.includes('m1->m2'), JSON.stringify(r) + JSON.stringify(flyLog));

    // 10) health dice qué máquina es y cuenta el ruteo
    const h = (await req('m2', 'GET', '/_ventra/health')).json;
    check('health: máquina y ruteo', h.maquina === 'm2' && h.ruteo && h.ruteo.replays >= 1 && h.ruteo.forwards >= 1 && h.ruteo.beats >= 1, JSON.stringify(h));
  } finally {
    m1.kill(); m2.kill(); fly.close(); fnServer.close();
    await sleep(400);
  }
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ }
  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
