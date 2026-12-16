// ═══════════════════════════════════════════════════════════════════
// Anfitrión de cajas en la nube — Ventra en el navegador.
//
// Un solo servidor atiende a todos los comercios. Cada comercio tiene su "caja
// en la nube": la MISMA app de siempre (backend de Ventra con su propia base
// SQLite), que se sincroniza con las PCs del local por el motor de dos sentidos.
//
//  - Entrada con Google: la función ventraCloudAccess verifica la cuenta y, la
//    primera vez, da de alta la caja en la nube del comercio.
//  - Sesión en cookie firmada; cada pedido /api y /socket.io va a la caja del
//    comercio de esa sesión. Nunca a la de otro.
//  - Las cajas se levantan al primer pedido y se apagan tras IDLE_MINUTES sin uso.
//  - El resto (la app web) se sirve desde el build del frontend.
//
// Variables de entorno:
//   PORT, DATA_DIR, BACKEND_MAIN, FRONTEND_DIR, VENTRA_FUNCTIONS_URL,
//   CLOUD_HOST_SECRET (compartido con la función), SESSION_SECRET, IDLE_MINUTES,
//   DEV_TENANT (solo pruebas locales: entra sin Google con ese comercio)
//   Varias máquinas (router.js): FLY_MACHINE_ID / MACHINE_ID, FLY_APP_NAME, FLY_REGION,
//   CLOUD_ROUTING=off para apagarlo, CLOUD_PEERS (solo pruebas: {"id":"http://127.0.0.1:puerto"})
// ═══════════════════════════════════════════════════════════════════
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
// Versión de la caja web (la del package.json raíz que copia el Dockerfile): va al panel de versiones del admin
const APP_VERSION = (() => { try { return require(path.join(ROOT, 'package.json')).version || ''; } catch { return ''; } })();
const CFG = {
  port: Number(process.env.PORT || 8080),
  dataDir: process.env.DATA_DIR || '/data/tenants',
  backendMain: process.env.BACKEND_MAIN || path.join(ROOT, 'apps/backend/dist/main.js'),
  backendCwdFallback: path.join(ROOT, 'apps/backend'),
  frontendDir: process.env.FRONTEND_DIR || path.join(ROOT, 'apps/frontend/dist'),
  functionsUrl: process.env.VENTRA_FUNCTIONS_URL || 'https://us-central1-ventra-9cba5.cloudfunctions.net',
  hostSecret: process.env.CLOUD_HOST_SECRET || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  idleMs: Number(process.env.IDLE_MINUTES || 15) * 60 * 1000,
  devTenant: process.env.DEV_TENANT || '',
  portBase: Number(process.env.TENANT_PORT_BASE || 4100),
};
// El dueño entra una vez con Google en esa computadora y la sesión no se cierra más:
// dura el máximo que permiten los navegadores (400 días) y se renueva sola con el uso.
// Cada cajero después entra con su usuario del POS. Para cerrar todas las sesiones
// abiertas de todos los comercios, se cambia SESSION_SECRET.
const SESSION_DAYS = 400;
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;
const COOKIE = 'ventra_web';
// Soporte desde ventra.store/admin: la sesión dura una jornada y no se renueva sola
const SUPPORT_HOURS = 8;
/** Celular de un empleado (entró con el código del dueño, sin Google): hasta que el dueño lo dé de baja */
const STAFF_DAYS = 400;
/** Cada cuánto se vuelve a preguntar si el celular del empleado sigue habilitado */
const STAFF_CHECK_MS = 10 * 60 * 1000;
// Llave con la que la caja acepta la entrada automática de soporte. Cada caja recibe
// una distinta al arrancar; solo la conoce este anfitrión y nunca llega al navegador.
const SUPPORT_HEADER = 'x-ventra-support-key';
// Ya se entró con la cuenta del comercio (no es el celular de un empleado): el ingreso puede mostrar quiénes entran
const LOGIN_CARDS_HEADER = 'x-ventra-login-cards';
// Lo único que se deja hacer en modo solo mirar fuera de GET: entrar (login) y lo que la caja pide para leer
const READ_ONLY_ALLOWED = /^\/api\/auth\/(login|support-login|admin-unlock|refresh)(\?|$)/;
// Sitios desde los que se puede entrar directo con la sesión de Google ya iniciada
const HANDOFF_ORIGINS = ['https://ventra.store', 'https://www.ventra.store', 'https://ventra-9cba5.web.app', 'https://ventra-9cba5.firebaseapp.com'];

if (!CFG.devTenant && (!CFG.hostSecret || CFG.sessionSecret.length < 32)) {
  console.error('[Host] Faltan CLOUD_HOST_SECRET y/o SESSION_SECRET (32+ caracteres).');
  process.exit(1);
}
const sessionKey = CFG.sessionSecret || crypto.randomBytes(32).toString('hex');
const log = (...a) => console.log(new Date().toISOString(), '[Host]', ...a);

// ── Sesión ─────────────────────────────────────────────
const b64 = (s) => Buffer.from(s).toString('base64url');
function signSession(data) {
  const body = b64(JSON.stringify(data));
  const mac = crypto.createHmac('sha256', sessionKey).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function readSession(req) {
  if (CFG.devTenant) return { uid: CFG.devTenant, email: 'dev@local' };
  const raw = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(COOKIE + '='));
  if (!raw) return null;
  const [body, mac] = raw.slice(COOKIE.length + 1).split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', sessionKey).update(body).digest('base64url');
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString());
    return s.exp > Date.now() && /^[A-Za-z0-9_-]{6,128}$/.test(s.uid) ? s : null;
  } catch { return null; }
}
function setCookie(res, value, maxAgeSec) {
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`);
}

// ── Cajas por comercio ─────────────────────────────────
const tenants = new Map(); // uid -> { proc, port, lastUsed, ready: Promise<number> }
const usedPorts = new Set();
const tenantDir = (uid) => path.join(CFG.dataDir, uid);
const credsFile = (uid) => path.join(tenantDir(uid), 'ventra-subscription.json');
// La caja terminó de bajar los datos del comercio (lo escribe su sincronización)
const isBootstrapped = (uid) => fs.existsSync(path.join(tenantDir(uid), 'ventra-sync.json'));
function tenantStatus(uid) {
  try { return JSON.parse(fs.readFileSync(path.join(tenantDir(uid), 'ventra-sync-status.json'), 'utf8')); } catch { return null; }
}

function freePort() {
  for (let p = CFG.portBase; p < CFG.portBase + 2000; p++) if (!usedPorts.has(p)) { usedPorts.add(p); return p; }
  throw new Error('Sin puertos libres');
}

function waitHttp(port, timeoutMs) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/system/info', timeout: 2000 }, (r) => {
        r.resume();
        if (r.statusCode && r.statusCode < 500) return resolve();
        retry();
      });
      req.on('error', retry);
      req.on('timeout', () => { req.destroy(); retry(); });
    };
    const retry = () => (Date.now() - start > timeoutMs ? reject(new Error('La caja no arrancó a tiempo')) : setTimeout(tryOnce, 500));
    tryOnce();
  });
}

// ── Memoria y disco ────────────────────────────────────
// Todas las cajas comparten una sola máquina. Sin control, con muchas prendidas a la vez la
// máquina se queda sin memoria y Linux mata procesos: se caen TODAS las cajas juntas (la web,
// los celulares de los empleados, el bot del dueño y GO). Por eso:
//  - con poca memoria libre (o con MAX_TENANTS prendidas), antes de prender otra se apagan las
//    que llevan más tiempo sin uso;
//  - si aun así queda menos de MEM_HARD_FREE_MB, la caja nueva no se prende (503 "probá en un
//    minuto"): mejor que un comercio espere a que se caigan todos.
const MB = 1048576;
const TENANT_HEAP_MB = Number(process.env.TENANT_HEAP_MB || 384);
// Memoria "de paso" de cada caja: con 4 MB, bajar el catálogo entero llega a 250 MB en vez de 375 y tarda lo mismo
const TENANT_SEMI_MB = Number(process.env.TENANT_SEMI_MB || 4);
const MEM_SOFT_FREE = Number(process.env.MEM_SOFT_FREE_MB || 450) * MB;
const MEM_HARD_FREE = Number(process.env.MEM_HARD_FREE_MB || 280) * MB;
const EVICT_MIN_IDLE_MS = Number(process.env.EVICT_MIN_IDLE_MINUTES || 5) * 60 * 1000;
const LOG_MAX_BYTES = 20 * MB; // backend.log de cada caja: se rota al prenderla
const hostStats = { since: new Date().toISOString(), refused: 0, evicted: 0, lastRefusedAt: null, lastEvictedAt: null };

function readProc(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } }
/** Memoria de la máquina: MemAvailable de Linux (lo que de verdad se puede usar); fuera de Linux, os.freemem */
function memInfo() {
  const raw = readProc('/proc/meminfo');
  const kb = (k) => { const m = raw && raw.match(new RegExp(`^${k}:\\s+(\\d+) kB`, 'm')); return m ? Number(m[1]) * 1024 : null; };
  const total = kb('MemTotal') || require('os').totalmem();
  const available = kb('MemAvailable') ?? require('os').freemem();
  return { total, available };
}
/** Memoria que ocupa de verdad un proceso (VmRSS), o null si no se puede leer */
function procRss(pid) {
  const m = (readProc(`/proc/${pid}/status`) || '').match(/^VmRSS:\s+(\d+) kB/m);
  return m ? Number(m[1]) * 1024 : null;
}
function diskInfo() {
  try {
    const s = fs.statfsSync(CFG.dataDir);
    return { total: s.blocks * s.bsize, available: s.bavail * s.bsize };
  } catch { return null; }
}
// Tope de cajas prendidas a la vez (además del de memoria). Por defecto, lo que entra en la
// máquina dejando 400 MB para el anfitrión y el sistema, a ~150 MB por caja: en reposo después de
// usarse ocupa unos 140 (eran 175), y los picos de 250 los cubre la memoria libre mínima.
const MAX_TENANTS = Number(process.env.MAX_TENANTS) || Math.max(3, Math.floor((memInfo().total - 400 * MB) / (150 * MB)));

/** Se puede apagar para hacer lugar: sin uso hace un rato, ya arrancada, no publica en GO y no está bajando todo */
function evictable(uid, t, now) {
  if (!t.started || now - t.lastUsed < EVICT_MIN_IDLE_MS || keepsAlive(uid) || isSyncingInFull(uid)) return false;
  const st = tenantStatus(uid);
  // Subiendo o bajando cambios ahora mismo: que termine
  return !(st && st.phase === 'syncing' && now - Date.parse(st.at) < 60 * 1000);
}

/** Apaga cajas sin uso (la que hace más tiempo que no se usa primero) hasta que haya lugar. */
async function makeRoom(forUid) {
  for (;;) {
    const mem = memInfo();
    if (tenants.size < MAX_TENANTS && mem.available >= MEM_SOFT_FREE) return true;
    const now = Date.now();
    const victim = [...tenants.entries()].filter(([uid, t]) => uid !== forUid && evictable(uid, t, now)).sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
    if (!victim) break;
    const [uid, t] = victim;
    log(`Memoria: apago la caja de ${uid} (sin uso hace ${Math.round((now - t.lastUsed) / 60000)} min) para hacer lugar · ${tenants.size} prendidas, ${Math.round(mem.available / MB)} MB libres`);
    hostStats.evicted++; hostStats.lastEvictedAt = new Date().toISOString();
    const gone = new Promise((resolve) => { t.proc.once('exit', resolve); setTimeout(resolve, 5000); });
    stopTenant(uid);
    await gone;
  }
  // No quedó nada para apagar: el tope de cantidad es orientativo, la memoria no
  return memInfo().available >= MEM_HARD_FREE;
}

function rotateLog(file) {
  try { if (fs.statSync(file).size > LOG_MAX_BYTES) fs.renameSync(file, file + '.1'); } catch { /* no existe todavía */ }
}

const starting = new Map(); // uid -> Promise<number> mientras se hace lugar y se prende

/** Devuelve el puerto de la caja del comercio, levantándola si hace falta. */
function ensureTenant(uid) {
  const t = tenants.get(uid);
  if (t) { t.lastUsed = Date.now(); return t.ready; }
  if (starting.has(uid)) return starting.get(uid);
  if (!fs.existsSync(credsFile(uid))) return Promise.reject(Object.assign(new Error('Caja sin dar de alta'), { status: 401 }));
  const p = (async () => {
    if (!(await makeRoom(uid))) {
      hostStats.refused++; hostStats.lastRefusedAt = new Date().toISOString();
      log(`ALERTA memoria: no se prende la caja de ${uid} · ${tenants.size} prendidas, ${Math.round(memInfo().available / MB)} MB libres`);
      throw Object.assign(new Error('Ventra en la nube está con mucha carga en este momento. Probá de nuevo en un minuto.'), { status: 503 });
    }
    return spawnTenant(uid);
  })();
  starting.set(uid, p);
  const done = () => { if (starting.get(uid) === p) starting.delete(uid); };
  p.then(done, done);
  return p;
}

function spawnTenant(uid) {
  const port = freePort();
  const supportKey = crypto.randomBytes(32).toString('hex');
  const dir = tenantDir(uid);
  rotateLog(path.join(dir, 'backend.log'));
  const out = fs.openSync(path.join(dir, 'backend.log'), 'a');
  const proc = spawn(process.execPath, [`--max-old-space-size=${TENANT_HEAP_MB}`, `--max-semi-space-size=${TENANT_SEMI_MB}`, CFG.backendMain], {
    cwd: dir,
    stdio: ['ignore', out, out],
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      DATABASE_URL: 'file:' + path.join(dir, 'dev.db').split(path.sep).join('/'),
      VENTRA_NODE_KIND: 'cloud',
      VENTRA_APP_VERSION: APP_VERSION,
      VENTRA_FUNCTIONS_URL: CFG.functionsUrl,
      VENTRA_SUPPORT_KEY: supportKey,
      // Secretos del anfitrión: la caja no los necesita
      CLOUD_HOST_SECRET: '', SESSION_SECRET: '',
    },
  });
  // El descriptor ya lo heredó el proceso: el anfitrión no lo necesita (si no, quedaba uno abierto por arranque)
  fs.closeSync(out);
  const entry = { proc, port, supportKey, lastUsed: Date.now(), started: false };
  entry.ready = waitHttp(port, 90000).then(() => { entry.started = true; log(`Caja de ${uid} lista en :${port}`); return port; });
  entry.ready.catch((err) => { log(`Caja de ${uid} no arrancó: ${err.message}`); stopTenant(uid); });
  proc.on('exit', (code) => {
    if (tenants.get(uid) === entry) tenants.delete(uid);
    usedPorts.delete(port);
    log(`Caja de ${uid} detenida (código ${code})`);
  });
  tenants.set(uid, entry);
  log(`Levantando la caja de ${uid} en :${port}`);
  return entry.ready;
}

function stopTenant(uid) {
  const t = tenants.get(uid);
  if (!t) return;
  tenants.delete(uid);
  t.proc.kill();
}

// Una caja bajando o subiendo todo no se apaga: cortada a mitad de camino, la próxima vez
// empezaba de cero y una base grande nunca terminaba de alinearse
function isSyncingInFull(uid) {
  const st = tenantStatus(uid);
  return !!st && ['full', 'restoring'].includes(st.phase) && Date.now() - Date.parse(st.at) < 3 * 60 * 1000;
}

// La caja que publica en GO deja la marca go-keepalive (apps/backend/.../go.service.ts): siempre
// prendida, si no los pedidos y los precios no viajan mientras nadie la usa
const keepsAlive = (uid) => fs.existsSync(path.join(tenantDir(uid), 'go-keepalive'));

// Apaga las cajas sin uso. Y si la memoria se achicó con las cajas ya prendidas (una caja crece
// mientras baja datos), apaga antes de tiempo las que llevan un rato sin uso.
setInterval(() => {
  for (const [uid, t] of tenants) {
    if (Date.now() - t.lastUsed <= CFG.idleMs || isSyncingInFull(uid) || keepsAlive(uid)) continue;
    log(`Apagando la caja de ${uid} (sin uso)`);
    stopTenant(uid);
  }
  const mem = memInfo();
  if (mem.available < MEM_SOFT_FREE) {
    log(`ALERTA memoria: quedan ${Math.round(mem.available / MB)} MB libres con ${tenants.size} cajas prendidas`);
    makeRoom(null).catch(() => {});
  }
}, 60 * 1000).unref();

/** Estado de la máquina para /_ventra/health (lo lee el panel de admin y el aviso de cada 15 min). Sin datos de comercios. */
function hostHealth() {
  const mem = memInfo();
  const disk = diskInfo();
  let tenantsRss = 0, measured = 0;
  for (const t of tenants.values()) { const r = t.proc && t.proc.pid ? procRss(t.proc.pid) : null; if (r != null) { tenantsRss += r; measured++; } }
  const keep = [...tenants.keys()].filter(keepsAlive).length;
  return {
    ok: true,
    cajas: tenants.size,
    maxCajas: MAX_TENANTS,
    siemprePrendidas: keep,
    memoria: {
      totalMB: Math.round(mem.total / MB),
      libreMB: Math.round(mem.available / MB),
      usadaPct: Math.round(100 * (1 - mem.available / mem.total)),
      cajasMB: measured ? Math.round(tenantsRss / MB) : null,
      anfitrionMB: Math.round(process.memoryUsage().rss / MB),
      minimaMB: Math.round(MEM_HARD_FREE / MB),
    },
    disco: disk ? { totalMB: Math.round(disk.total / MB), libreMB: Math.round(disk.available / MB), usadoPct: Math.round(100 * (1 - disk.available / disk.total)) } : null,
    rechazadas: hostStats.refused,
    ultimaRechazada: hostStats.lastRefusedAt,
    apagadasPorMemoria: hostStats.evicted,
    ultimaApagada: hostStats.lastEvictedAt,
    desde: hostStats.since,
    version: APP_VERSION,
    maquina: router.self || null,
    region: process.env.FLY_REGION || null,
    ...(router.enabled ? { ruteo: { ...router.stats } } : {}),
  };
}

// Al arrancar (y cada minuto, por si una se cayó) levanta las que publican en GO
async function startKeepAlive() {
  let dirs = [];
  try { dirs = fs.readdirSync(CFG.dataDir); } catch { return; }
  for (const uid of dirs) {
    if (tenants.has(uid) || !/^[A-Za-z0-9_-]{6,128}$/.test(uid) || !keepsAlive(uid)) continue;
    // Con varias máquinas: solo las que viven en esta
    if (router.enabled && !(await router.isHere(uid).catch(() => false))) continue;
    log(`Levantando la caja de ${uid} (publica en GO)`);
    ensureTenant(uid).catch((err) => log(`La caja de ${uid} (GO) no arrancó: ${err.message}`));
  }
}
setTimeout(() => startKeepAlive().catch(() => {}), 5000).unref();
setInterval(() => startKeepAlive().catch(() => {}), 60 * 1000).unref();

// ── Varias máquinas (router.js) ────────────────────────
const UID_RE = /^[A-Za-z0-9_-]{6,128}$/;
const MOVING_MSG = 'Tu caja se está pasando a otra máquina. Probá de nuevo en un minuto.';
const MOVED_KEEP_MS = 7 * 24 * 3600e3;
const hasCreds = (uid) => fs.existsSync(credsFile(uid));
function localUids() {
  try { return fs.readdirSync(CFG.dataDir).filter((d) => UID_RE.test(d) && hasCreds(d)); } catch { return []; }
}
/**
 * La caja de un comercio que ahora vive en otra máquina: se apaga y su carpeta se aparta (no se
 * borra enseguida, por si quedaba algo sin subir). Si vuelve a esta máquina arranca de cero desde
 * la nube: la credencial vieja ya no sirve (la otra máquina dio de alta una nueva).
 */
async function retireTenant(uid) {
  const t = tenants.get(uid);
  if (t) {
    const gone = new Promise((resolve) => { t.proc.once('exit', resolve); setTimeout(resolve, 5000); });
    stopTenant(uid);
    await gone;
  }
  if (tenants.has(uid) || starting.has(uid) || !fs.existsSync(tenantDir(uid))) return;
  try {
    fs.renameSync(tenantDir(uid), `${tenantDir(uid)}.moved-${Date.now()}`);
    log(`Ruteo: carpeta de ${uid} apartada (vive en otra máquina)`);
  } catch (err) { log(`Ruteo: no se pudo apartar la carpeta de ${uid}: ${err.message}`); }
}
/** Carpetas apartadas hace más de una semana: se borran */
function purgeMoved() {
  let dirs = [];
  try { dirs = fs.readdirSync(CFG.dataDir); } catch { return; }
  for (const d of dirs) {
    const m = d.match(/\.moved-(\d+)$/);
    if (m && Date.now() - Number(m[1]) > MOVED_KEEP_MS) fs.rm(path.join(CFG.dataDir, d), { recursive: true, force: true }, () => {});
  }
}
setTimeout(purgeMoved, 30 * 1000).unref();
setInterval(purgeMoved, 6 * 3600e3).unref();

/**
 * Pruebas sin tarjeta que no pagaron en 60 días: la nube ya borró sus datos (trial-purge.js) y acá
 * se aparta su carpeta (purgeMoved la borra a la semana). Se pregunta por tandas cada 12 horas.
 */
async function dropPurged() {
  let uids = [];
  try { uids = fs.readdirSync(CFG.dataDir).filter((d) => /^[A-Za-z0-9_-]{6,128}$/.test(d)); } catch { return; }
  for (let i = 0; i < uids.length; i += 300) {
    try {
      const r = await fetch(`${CFG.functionsUrl}/ventraCloudAccess`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': CFG.hostSecret },
        body: JSON.stringify({ purgedCheck: uids.slice(i, i + 300) }),
      });
      if (!r.ok) return;
      const { purged = [] } = await r.json();
      for (const uid of purged) {
        log(`Borrado: ${uid} no pagó en 60 días, se aparta su carpeta`);
        await retireTenant(uid).catch(() => {});
      }
    } catch (err) { log(`Borrado: no se pudo consultar (${err.message})`); return; }
  }
}
setTimeout(() => { dropPurged().catch(() => {}); }, 2 * 60 * 1000).unref();
setInterval(() => { dropPurged().catch(() => {}); }, 12 * 3600e3).unref();

// Copias viejas de la base que llenan el disco (ver trim-backups.js): al arrancar y cada 6 horas
const { trimBackups } = require('./trim-backups');
function trimAllBackups() {
  let dirs = [];
  try { dirs = fs.readdirSync(CFG.dataDir).filter((d) => UID_RE.test(d)); } catch { return; }
  const total = { files: 0, bytes: 0 };
  for (const d of dirs) {
    const r = trimBackups(path.join(CFG.dataDir, d, 'backups'));
    total.files += r.files; total.bytes += r.bytes;
  }
  if (total.files) log(`Disco: borré ${total.files} copias viejas (${Math.round(total.bytes / MB)} MB)`);
}
setTimeout(trimAllBackups, Number(process.env.TRIM_DELAY_MS) || 60 * 1000).unref();
setInterval(trimAllBackups, 6 * 3600e3).unref();

const router = require('./router').createRouter({
  machineId: process.env.CLOUD_ROUTING === 'off' ? '' : (process.env.MACHINE_ID || process.env.FLY_MACHINE_ID || ''),
  region: process.env.FLY_REGION || null,
  functionsUrl: CFG.functionsUrl,
  hostSecret: CFG.hostSecret,
  appName: process.env.FLY_APP_NAME || 'ventra-cloud',
  port: CFG.port,
  peers: (() => { try { return JSON.parse(process.env.CLOUD_PEERS || 'null'); } catch { return null; } })(),
  mode: process.env.CLOUD_REPLAY || (process.env.FLY_MACHINE_ID ? 'fly' : 'forward'),
  log,
  hasCreds,
  localUids,
  runningUids: () => [...tenants.keys()],
  keepAliveUids: () => [...tenants.keys()].filter(keepsAlive),
  health: () => hostHealth(),
  onNotHome: (uid) => { retireTenant(uid).catch(() => {}); },
  onStart: (uid) => {
    (hasCreds(uid) ? Promise.resolve(true) : setupMovedTenant(uid))
      .then((ok) => ok && ensureTenant(uid))
      .then(() => log(`Ruteo: caja de ${uid} (publica en GO) prendida en esta máquina`))
      .catch((err) => log(`Ruteo: la caja de ${uid} (GO) no arrancó acá: ${err.message}`));
  },
  onElsewhere: (uid) => { if (!tenants.has(uid)) retireTenant(uid).catch(() => {}); },
});
router.startBeats(Number(process.env.ROUTE_BEAT_MS) || 60 * 1000);

const settingUp = new Map();
/**
 * El comercio vive en esta máquina pero su caja no está (se mudó, o entró por otra máquina por
 * primera vez): se da de alta acá y se rearma desde la nube. move=true: solo si ya tenía caja web.
 */
function setupMovedTenant(uid, move = false) {
  if (!router.enabled) return Promise.resolve(false);
  if (hasCreds(uid)) return Promise.resolve(true);
  if (settingUp.has(uid)) return settingUp.get(uid);
  const p = (async () => {
    try {
      const r = await fetch(`${CFG.functionsUrl}/ventraCloudAccess`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': CFG.hostSecret },
        body: JSON.stringify({ hostUid: uid, machine: router.self, needCredentials: true, ...(move ? { move: true } : {}) }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.deviceId || data.uid !== uid) {
        if (r.status === 409) router.forget(uid);
        log(`Ruteo: no se pudo armar la caja de ${uid} en esta máquina: ${data.error || r.status}`);
        return false;
      }
      fs.mkdirSync(tenantDir(uid), { recursive: true });
      fs.writeFileSync(credsFile(uid), JSON.stringify({ deviceId: data.deviceId, deviceSecret: data.deviceSecret }), { mode: 0o600 });
      log(`Ruteo: caja de ${uid} dada de alta en esta máquina; se rearma desde la nube`);
      return true;
    } catch (err) {
      log(`Ruteo: no se pudo armar la caja de ${uid}: ${err.message}`);
      return false;
    }
  })();
  settingUp.set(uid, p);
  const done = () => settingUp.delete(uid);
  p.then(done, done);
  return p;
}

/** ¿Hay que dar de alta la caja acá? Solo si el comercio vive en esta máquina. */
const needsSetupHere = async (uid) => !hasCreds(uid) && (await router.isHere(uid));

// ── Entrada con Google ─────────────────────────────────
/**
 * `auth` es { idToken } (el comercio entra con Google) o { supportTicket } (soporte
 * desde ventra.store/admin, pase de un solo uso).
 */
async function createSession(auth) {
  const cloudAccess = (needCredentials) => fetch(`${CFG.functionsUrl}/ventraCloudAccess`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': CFG.hostSecret },
    body: JSON.stringify({ ...auth, needCredentials }),
  });
  const probe = await cloudAccess(false);
  let data = await probe.json().catch(() => ({}));
  if (!probe.ok) throw Object.assign(new Error(data.error || 'No autorizado'), { status: probe.status });
  const uid = data.uid;
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) throw Object.assign(new Error('Cuenta inválida'), { status: 400 });
  if (auth.staffTicket || auth.staffDevice) {
    const staff = data.staffDevice || auth.staffDevice;
    // Comercio que nunca entró a web.ventra.store: el celular ya habilitado da de alta su caja
    // (con varias máquinas, solo si vive en esta; si no, la arma su máquina al primer pedido)
    if (await needsSetupHere(uid)) {
      const r = await fetch(`${CFG.functionsUrl}/ventraCloudAccess`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': CFG.hostSecret },
        body: JSON.stringify({ staffDevice: staff, needCredentials: true }),
      });
      const setup = await r.json().catch(() => ({}));
      if (!r.ok || !setup.deviceId || setup.uid !== uid) throw Object.assign(new Error(setup.error || 'No se pudo preparar la caja'), { status: r.status || 500 });
      fs.mkdirSync(tenantDir(uid), { recursive: true });
      fs.writeFileSync(credsFile(uid), JSON.stringify({ deviceId: setup.deviceId, deviceSecret: setup.deviceSecret }), { mode: 0o600 });
      log(`Caja en la nube dada de alta para ${uid} (celular de empleado)`);
    }
    staffChecks.set(staff, { ok: true, at: Date.now() });
    log(`Celular de empleado habilitado en la caja de ${uid}`);
    return { uid, email: null, staff, exp: Date.now() + STAFF_DAYS * 864e5 };
  }
  if (auth.groupTicket) {
    // Cambio de comercio dentro de un grupo: el mismo pase (segundo uso, enseguida) da de alta la
    // caja en la nube del comercio de destino si nunca entró nadie a la web
    if (await needsSetupHere(uid)) {
      const r = await cloudAccess(true);
      const setup = await r.json().catch(() => ({}));
      if (!r.ok || !setup.deviceId || setup.uid !== uid) throw Object.assign(new Error(setup.error || 'No se pudo preparar la caja de ese comercio'), { status: r.status || 500 });
      fs.mkdirSync(tenantDir(uid), { recursive: true });
      fs.writeFileSync(credsFile(uid), JSON.stringify({ deviceId: setup.deviceId, deviceSecret: setup.deviceSecret }), { mode: 0o600 });
      log(`Caja en la nube dada de alta para ${uid} (cambio de comercio)`);
    }
    const home = /^[A-Za-z0-9_-]{6,128}$/.test(String(data.groupHome || '')) ? data.groupHome : uid;
    log(`Cambio de comercio: ${home} entra a la caja de ${uid}`);
    return { uid, email: data.email || null, home, glogin: newGroupLogin(), exp: Date.now() + SESSION_DAYS * 864e5 };
  }
  if (auth.supportTicket) {
    // Comercio que nunca entró a web.ventra.store: el mismo pase (segundo y último uso)
    // da de alta su caja en la nube, así soporte puede entrar igual
    if (await needsSetupHere(uid)) {
      const r = await cloudAccess(true);
      const setup = await r.json().catch(() => ({}));
      if (!r.ok || !setup.deviceId || setup.uid !== uid) {
        log(`Soporte: ${data.supportAdmin} no pudo dar de alta la caja de ${uid}: ${setup.error || r.status}`);
        throw Object.assign(new Error(setup.error || 'No se pudo preparar la caja en la nube de este comercio.'), { status: r.status || 500 });
      }
      fs.mkdirSync(tenantDir(uid), { recursive: true });
      fs.writeFileSync(credsFile(uid), JSON.stringify({ deviceId: setup.deviceId, deviceSecret: setup.deviceSecret }), { mode: 0o600 });
      log(`Soporte: ${data.supportAdmin} dio de alta la caja en la nube de ${uid}`);
    }
    log(`Soporte: ${data.supportAdmin} entró a la caja de ${uid}`);
    return { uid, email: data.email || null, support: data.supportAdmin, ...(data.supportReadOnly ? { readOnly: true } : {}), exp: Date.now() + SUPPORT_HOURS * 3600e3 };
  }

  // Primera vez: se da de alta la caja en la nube de este comercio
  if (await needsSetupHere(uid)) {
    const r = await cloudAccess(true);
    data = await r.json().catch(() => ({}));
    if (!r.ok || !data.deviceId) throw Object.assign(new Error(data.error || 'No se pudo preparar tu caja'), { status: r.status || 500 });
    fs.mkdirSync(tenantDir(uid), { recursive: true });
    fs.writeFileSync(credsFile(uid), JSON.stringify({ deviceId: data.deviceId, deviceSecret: data.deviceSecret }), { mode: 0o600 });
    log(`Caja en la nube dada de alta para ${uid}`);
  }
  return { uid, email: data.email || null, exp: Date.now() + SESSION_DAYS * 864e5 };
}

// ── Grupos de comercios (multi-sucursal) ───────────────
// El administrador cambia de comercio desde la caja. Al llegar al otro entra solo como su
// administrador, UNA vez: la sesión trae una marca (glogin) que se gasta en /api/auth/group-login.
// Si después alguien cierra la sesión del POS en ese navegador, aparece la entrada normal.
const GROUP_LOGIN_MS = 10 * 60 * 1000;
const groupLogins = new Map(); // marca -> vence
function newGroupLogin() {
  const id = crypto.randomBytes(18).toString('base64url');
  groupLogins.set(id, Date.now() + GROUP_LOGIN_MS);
  return id;
}
const groupLoginPending = (id) => !!id && (groupLogins.get(id) || 0) > Date.now();
setInterval(() => { const now = Date.now(); for (const [k, v] of groupLogins) if (v < now) groupLogins.delete(k); }, 5 * 60 * 1000).unref();

async function storeGroupCall(body) {
  const r = await fetch(`${CFG.functionsUrl}/ventraStoreGroup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': CFG.hostSecret },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'No se pudo cambiar de comercio'), { status: r.status === 500 ? 503 : r.status });
  return data;
}

/** GET a la caja del comercio con los encabezados del navegador (para saber quién está adentro). */
function tenantGet(port, urlPath, req) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method: 'GET', path: urlPath, timeout: 10000, headers: { authorization: req.headers.authorization || '', 'fly-client-ip': clientIp(req) } }, (up) => {
      const chunks = [];
      up.on('data', (c) => chunks.push(c));
      up.on('end', () => { let data = {}; try { data = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { /* respuesta rara */ } resolve({ status: up.statusCode || 500, data }); });
    });
    r.on('timeout', () => r.destroy(new Error('La caja no respondió')));
    r.on('error', reject);
    r.end();
  });
}

/** Solo el administrador de la caja (o con el candado) cambia de comercio; los cajeros no. */
async function requireTenantAdmin(session, req) {
  if (session.staff || session.support) throw Object.assign(new Error('Desde acá no se puede cambiar de comercio.'), { status: 403 });
  const port = await ensureTenant(session.uid);
  const me = await tenantGet(port, '/api/auth/me', req);
  const role = me.data && (me.data.role || (me.data.user && me.data.user.role));
  if (me.status !== 200 || role !== 'ADMIN') throw Object.assign(new Error('Solo el administrador puede cambiar de comercio.'), { status: 403 });
}

/** Celulares de empleados: si el dueño lo dio de baja, la sesión se corta (se revisa cada 10 min) */
const staffChecks = new Map(); // staffDeviceId -> { ok, at }
async function staffStillOk(id) {
  const c = staffChecks.get(id);
  if (c && Date.now() - c.at < STAFF_CHECK_MS) return c.ok;
  let ok = true;
  try {
    const r = await fetch(`${CFG.functionsUrl}/ventraCloudAccess`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': CFG.hostSecret },
      body: JSON.stringify({ staffDevice: id }), signal: AbortSignal.timeout(5000),
    });
    // Solo un "dado de baja" corta: sin conexión con la nube el cajero sigue trabajando
    if (r.status === 401 || r.status === 403) ok = false;
  } catch { /* la nube no respondió: se vuelve a probar en la próxima */ }
  if (staffChecks.size > 5000) staffChecks.clear();
  staffChecks.set(id, { ok, at: Date.now() });
  return ok;
}

// ── Empleado que entra con el código del comercio + usuario y clave ──
// Sin Google ni QR: si se le borra el navegador o cambia de celular, vuelve a entrar solo.
// El dueño elige quién puede (Configuración → Personal y cajeros); el administrador nunca.
const STAFF_MIN_DIGITS = 6;          // desde afuera, una clave de 4 números se adivina fácil
const STAFF_MAX_FAILS = 5;           // claves mal seguidas para un mismo usuario…
const STAFF_LOCK_MS = 15 * 60 * 1000; // …y cuánto queda trabado
const STAFF_IP_MAX = 30;             // intentos por conexión en esa misma ventana (cualquier usuario)
const staffFails = new Map(); // `${code}:${usuario}` -> { n, until }
const staffIpTries = new Map(); // ip -> { n, since }

const clientIp = (req) => String(req.headers['fly-client-ip'] || req.socket.remoteAddress || '');
function staffIpAllowed(ip) {
  const now = Date.now();
  const e = staffIpTries.get(ip);
  if (!e || now - e.since > STAFF_LOCK_MS) { staffIpTries.set(ip, { n: 1, since: now }); return true; }
  e.n += 1;
  return e.n <= STAFF_IP_MAX;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of staffFails) if (v.until < now && now - (v.at || 0) > STAFF_LOCK_MS) staffFails.delete(k);
  for (const [k, v] of staffIpTries) if (now - v.since > STAFF_LOCK_MS) staffIpTries.delete(k);
}, 5 * 60 * 1000).unref();

async function staffAccessCall(body) {
  const r = await fetch(`${CFG.functionsUrl}/ventraCloudAccess`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': CFG.hostSecret },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'No se pudo validar la entrada'), { status: r.status === 500 ? 503 : r.status });
  return data;
}

/** Prueba usuario y clave contra la caja del comercio (la misma entrada de la app). */
function tenantLogin(port, username, password, ip) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ username, password });
    const req = http.request({
      host: '127.0.0.1', port, method: 'POST', path: '/api/auth/login', timeout: 20000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'fly-client-ip': ip },
    }, (r) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        let data = {};
        try { data = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { /* respuesta rara */ }
        resolve({ status: r.statusCode || 500, data });
      });
    });
    req.on('timeout', () => req.destroy(new Error('La caja no respondió')));
    req.on('error', reject);
    req.end(body);
  });
}

/**
 * Devuelve { session, auth }: la sesión del celular (como la del QR) y la entrada a la app ya hecha,
 * así el empleado no tiene que volver a poner usuario y clave adentro.
 */
async function staffPasswordLogin({ code, username, password }, req, route) {
  const ip = clientIp(req);
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  username = String(username || '').trim().toUpperCase().slice(0, 60);
  password = String(password || '');
  if (!/^[A-Z2-9]{6}$/.test(code)) throw Object.assign(new Error('El código del comercio tiene 6 letras y números. Pedíselo al dueño.'), { status: 400 });
  if (!username || !password) throw Object.assign(new Error('Poné tu usuario y tu clave'), { status: 400 });
  // Si lo pasó otra máquina del ruteo, ya contó el intento
  if (!router.isHop(req.headers) && !staffIpAllowed(ip)) throw Object.assign(new Error('Demasiados intentos desde esta conexión. Esperá 15 minutos.'), { status: 429 });
  const key = `${code}:${username}`;
  const fail = staffFails.get(key);
  if (fail && fail.until > Date.now()) {
    const min = Math.ceil((fail.until - Date.now()) / 60000);
    throw Object.assign(new Error(`Ese usuario quedó trabado por claves incorrectas. Probá de nuevo en ${min} minuto${min === 1 ? '' : 's'}.`), { status: 429 });
  }

  const { uid } = await staffAccessCall({ staffLogin: { code, username } });
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(String(uid))) throw Object.assign(new Error('Comercio inválido'), { status: 400 });
  // El comercio vive en otra máquina: se le pasa el pedido entero
  if (route && (await route(uid))) return null;
  if (!hasCreds(uid) && !(await setupMovedTenant(uid, true))) throw Object.assign(new Error('La caja web de este comercio todavía no está preparada: el dueño tiene que entrar una vez a web.ventra.store con su cuenta.'), { status: 409 });
  if (!isBootstrapped(uid)) {
    ensureTenant(uid).catch(() => {});
    throw Object.assign(new Error('La caja de tu comercio se está preparando. Probá de nuevo en unos minutos.'), { status: 503 });
  }
  const port = await ensureTenant(uid);
  const r = await tenantLogin(port, username, password, ip);
  if (r.status === 401 || r.status === 400) {
    const f = staffFails.get(key);
    // Una traba que ya venció arranca la cuenta de cero
    const n = (f && !f.until ? f.n : 0) + 1;
    const locked = n >= STAFF_MAX_FAILS;
    staffFails.set(key, { n, at: Date.now(), until: locked ? Date.now() + STAFF_LOCK_MS : 0 });
    if (locked) {
      log(`Empleado ${username} trabado 15 min (claves mal) en la caja de ${uid}`);
      staffAccessCall({ staffLogin: { code, username, locked: true } }).catch(() => {});
      throw Object.assign(new Error('Clave incorrecta 5 veces: el usuario quedó trabado 15 minutos y le avisamos al dueño.'), { status: 429 });
    }
    const left = STAFF_MAX_FAILS - n;
    throw Object.assign(new Error(`Usuario o clave incorrectos. Te quedan ${left} intento${left === 1 ? '' : 's'}.`), { status: 401 });
  }
  if (r.status < 200 || r.status >= 300 || !r.data || !r.data.accessToken) {
    throw Object.assign(new Error(r.data && r.data.message ? String(r.data.message) : 'La caja no respondió. Probá de nuevo.'), { status: 503 });
  }
  staffFails.delete(key);
  if (r.data.user && r.data.user.role === 'ADMIN') throw Object.assign(new Error('El administrador entra con la cuenta de Google del comercio.'), { status: 403 });
  if (!/^\d+$/.test(password) || password.length < STAFF_MIN_DIGITS) {
    throw Object.assign(new Error(`Para entrar desde el celular tu clave tiene que tener ${STAFF_MIN_DIGITS} números o más. Pedile al dueño que te la cambie.`), { status: 403 });
  }
  const reg = await staffAccessCall({ staffLogin: { code, username, register: true }, staffLabel: String(req.headers['user-agent'] || '').slice(0, 160) });
  if (!reg.staffDevice || reg.uid !== uid) throw Object.assign(new Error('No se pudo habilitar este celular'), { status: 503 });
  staffChecks.set(reg.staffDevice, { ok: true, at: Date.now() });
  log(`Empleado ${username} entró con usuario y clave a la caja de ${uid}`);
  return {
    session: { uid, email: null, staff: reg.staffDevice, exp: Date.now() + STAFF_DAYS * 864e5 },
    auth: { accessToken: r.data.accessToken, refreshToken: r.data.refreshToken, user: r.data.user },
  };
}

// ── Proxy ──────────────────────────────────────────────
/** Encabezados hacia la caja: la llave de soporte solo la pone el anfitrión, nunca el navegador. */
function upstreamHeaders(req, port, supportKey, loginCards) {
  const headers = { ...req.headers, host: `127.0.0.1:${port}` };
  delete headers[SUPPORT_HEADER];
  delete headers[LOGIN_CARDS_HEADER];
  delete headers[router.HOP_HEADER];
  if (supportKey) headers[SUPPORT_HEADER] = supportKey;
  if (loginCards) headers[LOGIN_CARDS_HEADER] = '1';
  return headers;
}

function proxyHttp(req, res, port, supportKey, loginCards) {
  const upstream = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: upstreamHeaders(req, port, supportKey, loginCards) }, (up) => {
    res.writeHead(up.statusCode || 502, up.headers);
    up.pipe(res);
  });
  upstream.on('error', () => { if (!res.headersSent) sendJson(res, 502, { message: 'Tu caja se está reiniciando, probá de nuevo en unos segundos' }); else res.destroy(); });
  req.pipe(upstream);
}

function proxyUpgrade(req, socket, head, port) {
  const up = net.connect(port, '127.0.0.1', () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(upstreamHeaders(req, port)).map(([k, v]) => `${k}: ${v}`), '', ''];
    up.write(lines.join('\r\n'));
    if (head && head.length) up.write(head);
    up.pipe(socket); socket.pipe(up);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
}

/** Pasa el pedido a la máquina donde vive el comercio, por la red privada (body: si ya se leyó). */
function forwardHttp(req, res, machine, uid, body) {
  const u = router.peerUrl(machine);
  const headers = { ...req.headers, [router.HOP_HEADER]: router.hopValue };
  if (body != null) { headers['content-length'] = String(Buffer.byteLength(body)); delete headers['transfer-encoding']; }
  const up = http.request({ host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port) || 80, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  up.on('error', (err) => {
    router.forget(uid);
    log(`Ruteo: la máquina ${machine} no atendió a ${uid}: ${err.message}`);
    if (!res.headersSent) sendJson(res, 503, { message: MOVING_MSG }); else res.destroy();
  });
  if (body != null) up.end(body); else req.pipe(up);
}

function forwardUpgrade(req, socket, head, machine, uid) {
  const u = router.peerUrl(machine);
  let connected = false;
  const up = net.connect(Number(u.port) || 80, u.hostname.replace(/^\[|\]$/g, ''), () => {
    connected = true;
    const headers = { ...req.headers, [router.HOP_HEADER]: router.hopValue };
    up.write([`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), '', ''].join('\r\n'));
    if (head && head.length) up.write(head);
    up.pipe(socket); socket.pipe(up);
  });
  // Solo si no se pudo conectar (un websocket que se corta después no dice nada de la máquina)
  up.on('error', () => { if (!connected) router.forget(uid); socket.destroy(); });
  socket.on('error', () => up.destroy());
}

/**
 * Si el comercio vive en otra máquina, le pasa el pedido y devuelve true. Pedidos comunes:
 * fly-replay (no pasan por acá). Websockets, cuerpos grandes o ya leídos: por la red privada.
 */
async function sendElsewhere(uid, req, res, body) {
  if (!router.enabled) return false;
  const home = await router.homeOf(uid);
  if (home === router.self) return false;
  if (router.isHop(req.headers)) {
    // Las dos máquinas no coinciden (una se enteró antes de la mudanza): que esta vuelva a preguntar
    router.forget(uid);
    sendJson(res, 503, { message: MOVING_MSG });
    return true;
  }
  if (body == null && router.canReplay(req)) {
    router.stats.replays++;
    res.writeHead(204, { 'fly-replay': `instance=${home}`, 'Cache-Control': 'no-store' });
    res.end();
    return true;
  }
  router.stats.forwards++;
  forwardHttp(req, res, home, uid, body);
  return true;
}

// ── Archivos de la app web ─────────────────────────────
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, session) {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  let file = path.normalize(path.join(CFG.frontendDir, urlPath));
  if (!file.startsWith(path.normalize(CFG.frontendDir))) return sendJson(res, 400, { message: 'Ruta inválida' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(CFG.frontendDir, 'index.html');
  const ext = path.extname(file);
  // La página sabe de qué comercio es (y si es una entrada de soporte): todos los comercios comparten
  // esta dirección y el navegador guarda la configuración del comercio; sin esto, entrar a otra cuenta
  // en el mismo navegador subía la configuración de la anterior (ver storeSettings.ts)
  if (session && ext === '.html') {
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
    const who = `<script>window.__VENTRA_TENANT=${JSON.stringify(String(session.uid || ''))};window.__VENTRA_SUPPORT=${session.support ? 'true' : 'false'};</script>`;
    let html = fs.readFileSync(file, 'utf8').replace('<head>', '<head>' + who);
    if (session.support) html = html.replace('</body>', supportBanner(session) + '</body>');
    return res.end(html);
  }
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    // Los archivos con hash son inmutables; index.html siempre fresco
    'Cache-Control': /\/assets\//.test(urlPath) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

const escHtml = (v) => String(v || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Cartel fijo para que quede claro que se está dentro del sistema de un cliente. */
function supportBanner(session) {
  return `<div id="ventra-support-bar" style="position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom, 0px) + 88px);transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:10px;padding:7px 8px 7px 14px;border-radius:999px;background:#7c2d12;color:#fff;font:600 12px/1.2 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:calc(100vw - 32px)"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Soporte Ventra${session.readOnly ? ' · solo mirar' : ''} · sistema de ${escHtml(session.email || session.uid)}</span><a href="/_ventra/support-exit" style="flex:none;padding:5px 10px;border-radius:999px;background:#fff;color:#7c2d12;text-decoration:none">Salir</a></div>`;
}

/** Página simple para un código de empleado vencido o ya usado. */
function sendStaffError(res, code, message) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ventra</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;font:15px/1.5 system-ui,sans-serif;color:#0f172a;padding:16px;box-sizing:border-box"><div style="max-width:420px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px"><h1 style="margin:0 0 8px;font-size:18px">No se pudo habilitar este celular</h1><p style="margin:0;color:#475569">${escHtml(message)}</p><p style="margin:12px 0 0;color:#64748b;font-size:13px">El dueño lo genera en Ventra: Configuración → Personal y cajeros → Celulares de empleados.</p></div></body></html>`);
}

/** Página simple para un pase de cambio de comercio vencido o sin permiso (ventana de la app instalada). */
function sendGroupError(res, code, message) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ventra</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;font:15px/1.5 system-ui,sans-serif;color:#0f172a;padding:16px;box-sizing:border-box"><div style="max-width:420px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px"><h1 style="margin:0 0 8px;font-size:18px">No se pudo entrar a ese comercio</h1><p style="margin:0;color:#475569">${escHtml(message)}</p><p style="margin:12px 0 0;color:#64748b;font-size:13px">Cerrá esta ventana y elegí el comercio de nuevo desde la caja.</p></div></body></html>`);
}

/** Página simple para los errores de la entrada de soporte (se abre en una pestaña nueva). */
function sendSupportError(res, code, message) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Soporte Ventra</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;font:15px/1.5 system-ui,sans-serif;color:#0f172a;padding:16px;box-sizing:border-box"><div style="max-width:420px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px"><h1 style="margin:0 0 8px;font-size:18px">No se pudo entrar al sistema</h1><p style="margin:0 0 16px;color:#475569">${escHtml(message)}</p><a href="https://ventra.store/admin" style="display:inline-block;padding:10px 16px;border-radius:10px;background:#0E6E52;color:#fff;text-decoration:none;font-weight:600">Volver al panel</a></div></body></html>`);
}

function sameSecret(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return y.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Demasiado grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
    req.on('error', reject);
  });
}

// ── Bot de WhatsApp del dueño (ver bot-gateway.js) ─────
/** Da de alta la caja en la nube de un comercio que nunca entró (lo pide el bot) */
async function provisionForBot(uid) {
  const r = await fetch(`${CFG.functionsUrl}/ventraCloudAccess`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': CFG.hostSecret },
    body: JSON.stringify({ botUid: uid, needCredentials: true }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.deviceId || data.uid !== uid) throw Object.assign(new Error(data.error || 'No se pudo preparar la caja en la nube'), { status: r.status || 500 });
  fs.mkdirSync(tenantDir(uid), { recursive: true });
  fs.writeFileSync(credsFile(uid), JSON.stringify({ deviceId: data.deviceId, deviceSecret: data.deviceSecret }), { mode: 0o600 });
  log(`Bot: caja en la nube dada de alta para ${uid}`);
}
const bot = require('./bot-gateway').createBotGateway({
  hostSecret: CFG.hostSecret,
  ensureTenant,
  supportKey: (uid) => tenants.get(uid)?.supportKey,
  hasCreds: (uid) => fs.existsSync(credsFile(uid)),
  isBootstrapped,
  provision: provisionForBot,
  log,
});

// ── Instalar la app en el iPhone de un empleado ────────
// En iPhone, la app de la pantalla de inicio no comparte la sesión de Safari: arrancaría pidiendo entrar.
// Desde Safari, con la sesión abierta, se pide un pase de un solo uso (1 hora, solo en memoria) que viaja
// en la dirección de inicio de la app. Al abrirla la primera vez se canjea y queda adentro.
const APP_PASS_MS = 60 * 60 * 1000;
const appPasses = new Map(); // pase -> { session, auth, at }
const APP_PASS_RE = /^[a-f0-9]{48}$/;
function newAppPass(session, body) {
  for (const [k, v] of appPasses) if (Date.now() - v.at > APP_PASS_MS) appPasses.delete(k);
  if (appPasses.size >= 2000) throw Object.assign(new Error('Probá de nuevo en un rato'), { status: 503 });
  const jwt = (t) => typeof t === 'string' && t.length < 4000 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(t);
  const auth = jwt(body.accessToken) && jwt(body.refreshToken) && body.user && typeof body.user === 'object'
    ? { accessToken: body.accessToken, refreshToken: body.refreshToken, user: JSON.stringify(body.user) } : null;
  const pass = crypto.randomBytes(24).toString('hex');
  // Dónde abre la app: el profesional, su agenda; el vendedor o cajero, el inicio (la app lo lleva a lo suyo)
  const to = typeof body.to === 'string' && /^\/[a-z0-9/-]{0,40}$/.test(body.to) ? body.to : '/agenda';
  appPasses.set(pass, { session: { uid: session.uid, email: session.email || null, staff: session.staff, exp: session.exp }, auth, to, at: Date.now() });
  return pass;
}
/** La ficha de la app (manifest) con el pase en la dirección de inicio */
function appManifest(pass) {
  const m = JSON.parse(fs.readFileSync(path.join(CFG.frontendDir, 'manifest.json'), 'utf8'));
  return { ...m, id: '/', scope: '/', start_url: `/_ventra/app?k=${pass}`, shortcuts: [], icons: (m.icons || []).map((i) => ({ ...i, src: '/' + String(i.src).replace(/^\.?\//, '') })) };
}
function openApp(req, res, pass) {
  const p = APP_PASS_RE.test(pass) ? appPasses.get(pass) : null;
  appPasses.delete(pass);
  // Ya entró antes (o el pase venció): sigue con la sesión que tenga
  const cur = readSession(req);
  if (!p || Date.now() - p.at > APP_PASS_MS || (cur && cur.uid !== p.session.uid)) { res.writeHead(302, { Location: '/#/agenda', 'Cache-Control': 'no-store' }); return res.end(); }
  setCookie(res, signSession(p.session), Math.max(60, Math.floor((p.session.exp - Date.now()) / 1000)));
  const data = JSON.stringify(p.auth).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  res.end(`<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ventra</title><body style="margin:0;background:#0E6E52"><script>(function(){var a=${data};try{if(a){localStorage.setItem('accessToken',a.accessToken);localStorage.setItem('refreshToken',a.refreshToken);localStorage.setItem('user',a.user);}sessionStorage.setItem('session_initialized','true');}catch(e){}location.replace(${JSON.stringify('/#' + (p.to || '/agenda'))});})();</script></body></html>`);
}

// ── Servidor ───────────────────────────────────────────
const LOGIN_HTML = fs.readFileSync(path.join(__dirname, 'login.html'), 'utf8');
const PREPARING_HTML = fs.readFileSync(path.join(__dirname, 'preparing.html'), 'utf8');

/** Archivo público de la app (JS, CSS, íconos, manifest): se sirve sin sesión. */
function isPublicAsset(url) {
  const p = decodeURIComponent(url.split('?')[0]);
  if (p === '/' || p.endsWith('.html')) return false;
  const file = path.normalize(path.join(CFG.frontendDir, p));
  return file.startsWith(path.normalize(CFG.frontendDir)) && fs.existsSync(file) && fs.statSync(file).isFile();
}

const server = http.createServer(async (req, res) => {
  const url = req.url || '/';
  try {
    if (url === '/_ventra/health') return sendJson(res, 200, hostHealth());
    if (url.startsWith('/_ventra/login')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(LOGIN_HTML); }
    if (url === '/_ventra/session' && req.method === 'POST') {
      const { idToken } = JSON.parse((await readBody(req)) || '{}');
      const session = await createSession({ idToken });
      setCookie(res, signSession(session), SESSION_DAYS * 86400);
      return sendJson(res, 200, { ok: true });
    }
    // Soporte: canjea el pase generado en ventra.store/admin. No se usa Clear-Site-Data:
    // Chrome puede quedarse colgado borrando el service worker y la pestaña no avanza.
    // Cada pestaña nueva de la app ya descarta la sesión anterior al arrancar.
    if (url.startsWith('/_ventra/support?')) {
      const ticket = new URL(url, 'http://x').searchParams.get('t') || '';
      try {
        if (!/^[a-f0-9]{64}$/.test(ticket)) throw Object.assign(new Error('Acceso de soporte inválido.'), { status: 400 });
        const session = await createSession({ supportTicket: ticket });
        setCookie(res, signSession(session), SUPPORT_HOURS * 3600);
        res.writeHead(302, { Location: '/#/login', 'Cache-Control': 'no-store' }); return res.end();
      } catch (err) {
        return sendSupportError(res, err.status || 500, err.message || 'No se pudo entrar al sistema del comercio.');
      }
    }
    // Entrada directa desde ventra.store ("Abrir mi Ventra"): la página, donde el dueño ya
    // entró con Google, manda su token en un formulario (nunca en la URL). Solo se acepta
    // desde ventra.store, así otro sitio no puede meter a alguien en una cuenta ajena.
    if (url === '/_ventra/handoff' && req.method === 'POST') {
      const origin = String(req.headers.origin || '');
      if (!HANDOFF_ORIGINS.includes(origin)) { res.writeHead(302, { Location: '/_ventra/login' }); return res.end(); }
      try {
        const idToken = new URLSearchParams(await readBody(req)).get('idToken') || '';
        const session = await createSession({ idToken });
        setCookie(res, signSession(session), SESSION_DAYS * 86400);
        res.writeHead(303, { Location: '/', 'Cache-Control': 'no-store' }); return res.end();
      } catch (err) {
        log('Entrada desde ventra.store rechazada:', err.message);
        res.writeHead(303, { Location: '/_ventra/login' }); return res.end();
      }
    }
    // Cambio de comercio dentro de un grupo, con el pase que pidió la caja (la app instalada lo abre
    // en una ventana; la web lo canjea sola por /_ventra/group/switch)
    if (url.startsWith('/_ventra/group?')) {
      const ticket = new URL(url, 'http://x').searchParams.get('t') || '';
      try {
        if (!/^[a-f0-9]{64}$/.test(ticket)) throw Object.assign(new Error('El link para cambiar de comercio no es válido.'), { status: 400 });
        const session = await createSession({ groupTicket: ticket });
        setCookie(res, signSession(session), SESSION_DAYS * 86400);
        res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' }); return res.end();
      } catch (err) {
        return sendGroupError(res, err.status || 500, err.message || 'No se pudo entrar a ese comercio.');
      }
    }
    if (url === '/_ventra/support-exit') {
      setCookie(res, '', 0); res.writeHead(302, { Location: 'https://ventra.store/admin' }); return res.end();
    }
    if (url === '/_ventra/logout') { setCookie(res, '', 0); res.writeHead(302, { Location: '/_ventra/login' }); return res.end(); }
    // Celular de un empleado: canjea el código (QR o link) que generó el dueño, sin Google.
    // Después el empleado entra con su usuario y contraseña de Ventra, como en la PC.
    if (url.startsWith('/_ventra/staff?')) {
      const ticket = new URL(url, 'http://x').searchParams.get('t') || '';
      try {
        if (!/^[a-f0-9]{48}$/.test(ticket) && !/^[A-Z2-9]{8}$/.test(ticket)) throw Object.assign(new Error('El link no es válido. Pedile al dueño uno nuevo.'), { status: 400 });
        const session = await createSession({ staffTicket: ticket, staffLabel: String(req.headers['user-agent'] || '').slice(0, 160) });
        setCookie(res, signSession(session), STAFF_DAYS * 86400);
        res.writeHead(302, { Location: '/#/login', 'Cache-Control': 'no-store' }); return res.end();
      } catch (err) {
        return sendStaffError(res, err.status || 500, err.message || 'No se pudo habilitar este celular.');
      }
    }
    // Empleado con el código del comercio + su usuario y clave (pantalla de entrada → "Soy empleado")
    if (url === '/_ventra/staff-login' && req.method === 'POST') {
      try {
        let body = {};
        let raw = '';
        try { raw = await readBody(req, 4096); body = JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('Pedido inválido'), { status: 400 }); }
        const out = await staffPasswordLogin(body, req, (uid) => sendElsewhere(uid, req, res, raw));
        if (!out) return; // lo atendió la máquina del comercio
        const { session, auth } = out;
        setCookie(res, signSession(session), STAFF_DAYS * 86400);
        res.setHeader('Cache-Control', 'no-store');
        return sendJson(res, 200, { ok: true, auth });
      } catch (err) {
        if ((err.status || 500) >= 500) log('Entrada de empleado:', err.message);
        return sendJson(res, err.status || 500, { message: err.message || 'No se pudo entrar' });
      }
    }
    if (url.startsWith('/_ventra/app.webmanifest?')) {
      const k = new URL(url, 'http://x').searchParams.get('k') || '';
      res.writeHead(200, { 'Content-Type': MIME['.webmanifest'], 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(appManifest(APP_PASS_RE.test(k) ? k : '')));
    }
    if (url.startsWith('/_ventra/app?')) return openApp(req, res, new URL(url, 'http://x').searchParams.get('k') || '');
    // El bot de WhatsApp del dueño (solo la función de Ventra, con el secreto compartido)
    if (url === '/_ventra/bot' && req.method === 'POST') {
      // Hasta 12 MB: las fotos de boletas viajan en el cuerpo
      const raw = await readBody(req, 12 * 1024 * 1024);
      if (router.enabled && sameSecret(req.headers['x-cloud-secret'], CFG.hostSecret)) {
        let uid = '';
        try { uid = String(JSON.parse(raw || '{}').uid || ''); } catch { /* lo contesta el bot */ }
        if (UID_RE.test(uid) && (await sendElsewhere(uid, req, res, raw))) return;
      }
      const r = await bot.handle(req.headers, raw);
      return sendJson(res, r.status, r.json);
    }

    if (!url.startsWith('/api/') && isPublicAsset(url)) return serveStatic(req, res);

    const session = readSession(req);
    // Celular de empleado dado de baja por el dueño: se corta la sesión
    if (session && session.staff && !(await staffStillOk(session.staff))) {
      setCookie(res, '', 0);
      if (url.startsWith('/api/') || url.startsWith('/socket.io/')) return sendJson(res, 401, { message: 'Este celular fue dado de baja' });
      res.writeHead(302, { Location: '/_ventra/login?baja=1' }); return res.end();
    }
    // Renovación automática: una vez por día de uso vuelve a durar 400 días (el celular de un empleado sigue siéndolo,
    // y quien entró a otro comercio del grupo sigue recordando su cuenta de origen)
    if (session && !session.support && !CFG.devTenant && session.exp - Date.now() < SESSION_DAYS * 864e5 - RENEW_AFTER_MS) {
      setCookie(res, signSession({ uid: session.uid, email: session.email, ...(session.staff ? { staff: session.staff } : {}), ...(session.home ? { home: session.home } : {}), exp: Date.now() + SESSION_DAYS * 864e5 }), SESSION_DAYS * 86400);
    }
    const isApi = url.startsWith('/api/') || url.startsWith('/socket.io/') || url.startsWith('/uploads/');
    if (!session) {
      if (isApi) return sendJson(res, 401, { message: 'Iniciá sesión con Google' });
      res.writeHead(302, { Location: '/_ventra/login' }); return res.end();
    }
    if (url === '/_ventra/app-pass' && req.method === 'POST') {
      if (!session.staff || session.support || !/^application\/json/.test(String(req.headers['content-type'] || ''))) return sendJson(res, 403, { message: 'No disponible' });
      let body = null;
      try { body = JSON.parse((await readBody(req, 16 * 1024)) || '{}'); } catch { /* inválido */ }
      if (!body || typeof body !== 'object') return sendJson(res, 400, { message: 'Pedido inválido' });
      res.setHeader('Cache-Control', 'no-store');
      return sendJson(res, 200, { pass: newAppPass(session, body) });
    }
    // Con varias máquinas: todo lo del comercio lo atiende la máquina donde vive
    if (await sendElsewhere(session.uid, req, res)) return;
    // Estado de la caja mientras se prepara (lo consulta la pantalla "Preparando tu caja")
    // Sesión válida pero la caja no está dada de alta: si el comercio se mudó a esta máquina, se arma
    // acá sola; si no (por ejemplo, se borró), hay que entrar de nuevo
    if (!hasCreds(session.uid) && !(await setupMovedTenant(session.uid))) {
      if (url === '/_ventra/status') return sendJson(res, 200, { ready: false, needLogin: true });
      if (isApi) return sendJson(res, 401, { message: 'Volvé a entrar con Google' });
      setCookie(res, '', 0); res.writeHead(302, { Location: '/_ventra/login' }); return res.end();
    }
    if (url === '/_ventra/status') {
      ensureTenant(session.uid).catch(() => {});
      const running = tenants.has(session.uid);
      return sendJson(res, 200, { ready: isBootstrapped(session.uid), running, status: tenantStatus(session.uid) });
    }
    if (!isBootstrapped(session.uid)) {
      // Hasta que la caja no tenga los datos del comercio, no se muestra la app
      // (evita, por ejemplo, la pantalla de "crear administrador" de una base vacía)
      ensureTenant(session.uid).catch(() => {});
      if (isApi) return sendJson(res, 503, { message: 'Preparando tu caja en la nube…' });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(PREPARING_HTML);
    }
    // La app pregunta si es una sesión de soporte (o recién llegada de otro comercio del grupo) para entrar sola como administrador
    if (url === '/_ventra/whoami') {
      return sendJson(res, 200, {
        email: session.email || null, support: session.support || null, staff: !!session.staff,
        tenant: session.uid, home: session.home || session.uid, groupLogin: groupLoginPending(session.glogin),
      });
    }
    // Comercios del grupo y cambio de comercio (el selector de la caja)
    if (url === '/_ventra/group/list' && (req.method === 'GET' || req.method === 'POST')) {
      if (session.staff || session.support) return sendJson(res, 200, { ok: true, group: null, stores: [] });
      // POST: la caja manda su logo (chico) para que los otros comercios del grupo lo vean
      let logo;
      if (req.method === 'POST') { try { const b = JSON.parse((await readBody(req, 90000)) || '{}'); if (b.logo === null || typeof b.logo === 'string') logo = b.logo; } catch { /* sin logo */ } }
      try {
        const data = await storeGroupCall({ action: 'list', home: session.home || session.uid, current: session.uid, ...(logo !== undefined ? { logo } : {}) });
        return sendJson(res, 200, data);
      } catch (err) {
        return sendJson(res, err.status || 503, { message: err.message });
      }
    }
    if (url === '/_ventra/group/switch' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse((await readBody(req, 4096)) || '{}'); } catch { return sendJson(res, 400, { message: 'Pedido inválido' }); }
      try {
        await requireTenantAdmin(session, req);
        const to = String(body.to || '');
        if (!/^[A-Za-z0-9_-]{6,128}$/.test(to)) throw Object.assign(new Error('Comercio inválido'), { status: 400 });
        const t = await storeGroupCall({ action: 'switch', home: session.home || session.uid, current: session.uid, to, pin: body.pin == null ? null : String(body.pin).slice(0, 12) });
        const next = await createSession({ groupTicket: t.ticket });
        setCookie(res, signSession(next), SESSION_DAYS * 86400);
        res.setHeader('Cache-Control', 'no-store');
        return sendJson(res, 200, { ok: true, tenant: next.uid, name: t.name || null });
      } catch (err) {
        if ((err.status || 500) >= 500) log('Cambio de comercio:', err.message);
        return sendJson(res, err.status || 500, { message: err.message || 'No se pudo cambiar de comercio' });
      }
    }
    if (isApi) {
      // Entrada automática como administrador al llegar de otro comercio del grupo: una sola vez
      if (url.startsWith('/api/auth/group-login') && req.method === 'POST') {
        if (!groupLoginPending(session.glogin)) return sendJson(res, 401, { message: 'Entrá con tu usuario y clave' });
        groupLogins.delete(session.glogin);
        const port = await ensureTenant(session.uid);
        return proxyHttp(req, res, port, tenants.get(session.uid)?.supportKey);
      }
      // Soporte en modo "solo mirar": se puede navegar todo pero no guardar nada (entrar sí)
      if (session.readOnly && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !READ_ONLY_ALLOWED.test(url)) {
        return sendJson(res, 403, { message: 'Modo solo mirar: desde el soporte no se puede guardar nada en este comercio.' });
      }
      const port = await ensureTenant(session.uid);
      return proxyHttp(req, res, port, session.support ? tenants.get(session.uid)?.supportKey : undefined, !session.staff);
    }
    return serveStatic(req, res, session);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) log('Error:', err.message);
    if (!res.headersSent) sendJson(res, status, { message: err.message || 'Error' });
  }
});

server.on('upgrade', async (req, socket, head) => {
  try {
    const session = readSession(req);
    if (!session || !req.url.startsWith('/socket.io/')) return socket.destroy();
    if (router.enabled) {
      const home = await router.homeOf(session.uid);
      if (home !== router.self) {
        if (router.isHop(req.headers)) { router.forget(session.uid); return socket.destroy(); }
        router.stats.forwards++;
        return forwardUpgrade(req, socket, head, home, session.uid);
      }
    }
    if (!isBootstrapped(session.uid)) return socket.destroy();
    proxyUpgrade(req, socket, head, await ensureTenant(session.uid));
  } catch { socket.destroy(); }
});

fs.mkdirSync(CFG.dataDir, { recursive: true });
server.listen(CFG.port, () => log(`Escuchando en :${CFG.port}${CFG.devTenant ? ` (modo prueba, comercio ${CFG.devTenant})` : ''}${router.enabled ? ` · máquina ${router.self}` : ''} · hasta ${MAX_TENANTS} cajas, ${Math.round(memInfo().total / MB)} MB de memoria`));

const shutdown = () => { for (const uid of [...tenants.keys()]) stopTenant(uid); setTimeout(() => process.exit(0), 1500); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
