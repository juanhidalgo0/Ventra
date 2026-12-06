// Caja web en varias máquinas: ¿en qué máquina vive cada comercio? (docs/plan-escalar.md, fase 2)
//
// Cada máquina fly corre este anfitrión con su propio volumen. Un comercio vive en UNA máquina
// (la decide la función ventraCloudRoute, ver firebase/functions/cloud-route.js). Si un pedido
// llega a otra, se lo pasa:
//  - pedidos comunes: respuesta con `fly-replay: instance=<máquina>` y fly lo repite allá
//    (no pasa por esta máquina; fly solo repite cuerpos de hasta 1 MB);
//  - websockets, cuerpos grandes (boletas) y el bot: por la red privada de fly
//    (<máquina>.vm.<app>.internal), con una marca para que la otra no lo vuelva a pasar.
//
// Sin MACHINE_ID / FLY_MACHINE_ID (la PC, las pruebas de siempre) o con CLOUD_ROUTING=off, todo
// queda como antes: cada comercio vive en esta máquina.
const crypto = require('crypto');

const HOP_HEADER = 'x-ventra-hop';
const REMOTE_TTL_MS = 60 * 1000;      // dónde vive un comercio de otra máquina: se vuelve a preguntar al minuto
const LOCAL_TTL_MS = 10 * 60 * 1000;  // uno de esta: el pulso avisa antes si se mudó
const TEMP_TTL_MS = 15 * 1000;        // respuesta de emergencia (la función no contestó)
const REPLAY_MAX_BYTES = 900 * 1024;  // fly repite hasta 1 MB

/**
 * deps: { machineId, region, functionsUrl, hostSecret, appName, port, peers (objeto id → url, pruebas),
 *         mode ('fly' | 'forward'), log, hasCreds(uid), localUids(), runningUids(), keepAliveUids(),
 *         health(), onNotHome(uid), onStart(uid), onElsewhere(uid), fetch? }
 */
function createRouter(deps) {
  const self = deps.machineId || '';
  const enabled = !!self;
  const doFetch = deps.fetch || fetch;
  const cache = new Map(); // uid -> { machine, until }
  const inflight = new Map();
  const hopValue = crypto.createHash('sha256').update('ventra-hop:' + (deps.hostSecret || '')).digest('hex');
  const stats = { resolves: 0, resolveErrors: 0, replays: 0, forwards: 0, moved: 0, beats: 0, beatErrors: 0, lastBeatAt: null };

  async function call(body, timeoutMs) {
    const r = await doFetch(`${deps.functionsUrl}/ventraCloudRoute`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cloud-secret': deps.hostSecret },
      body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || `ruteo respondió ${r.status}`), { status: r.status });
    return data;
  }

  function remember(uid, machine, ttl) {
    if (cache.size > 20000) cache.clear();
    cache.set(uid, { machine, until: Date.now() + ttl });
  }

  /** Máquina donde vive el comercio (la propia si el ruteo está apagado). */
  function homeOf(uid) {
    if (!enabled) return Promise.resolve(self);
    const c = cache.get(uid);
    if (c && c.until > Date.now()) return Promise.resolve(c.machine);
    if (inflight.has(uid)) return inflight.get(uid);
    const p = (async () => {
      stats.resolves++;
      try {
        const r = await call({ action: 'resolve', uid, machine: self, local: deps.hasCreds(uid) }, 8000);
        const machine = String(r.machine || self);
        if (r.movedFrom) { stats.moved++; deps.log(`Ruteo: ${uid} se mudó de ${r.movedFrom} a ${machine}`); }
        remember(uid, machine, r.temp ? TEMP_TTL_MS : machine === self ? LOCAL_TTL_MS : REMOTE_TTL_MS);
        return machine;
      } catch (err) {
        stats.resolveErrors++;
        // La función no contestó: lo último que se sabía; si no, acá si tiene su carpeta
        if (c) { remember(uid, c.machine, TEMP_TTL_MS); return c.machine; }
        deps.log(`Ruteo: no se pudo saber dónde vive ${uid} (${err.message}); lo atiende esta máquina`);
        remember(uid, self, TEMP_TTL_MS);
        return self;
      }
    })();
    inflight.set(uid, p);
    const done = () => inflight.delete(uid);
    p.then(done, done);
    return p;
  }

  const isHere = async (uid) => (await homeOf(uid)) === self;
  const forget = (uid) => cache.delete(uid);

  /** El pedido ya lo pasó otra máquina del ruteo (no se vuelve a pasar). */
  function isHop(headers) {
    const v = String(headers[HOP_HEADER] || '');
    return v.length === hopValue.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(hopValue));
  }

  /** ¿Se puede pasar con fly-replay? Solo en fly, una vez, y con cuerpo chico conocido. */
  function canReplay(req) {
    if (deps.mode !== 'fly' || req.headers['fly-replay-src'] || isHop(req.headers)) return false;
    if (req.headers['transfer-encoding']) return false;
    const len = Number(req.headers['content-length'] || 0);
    return Number.isFinite(len) && len <= REPLAY_MAX_BYTES;
  }

  /** Dirección de otra máquina en la red privada */
  function peerUrl(machine) {
    if (deps.peers && deps.peers[machine]) return new URL(deps.peers[machine]);
    return new URL(`http://${machine}.vm.${deps.appName}.internal:${deps.port}`);
  }

  // ── Pulso ──
  let claimed = false;
  async function beatOnce() {
    if (!enabled) return;
    const body = {
      action: 'beat', machine: self, region: deps.region || null, health: deps.health(),
      running: deps.runningUids(), keepAlive: deps.keepAliveUids(),
      ...(!claimed ? { claim: deps.localUids() } : {}),
    };
    try {
      const r = await call(body, 20000);
      claimed = true;
      stats.beats++; stats.lastBeatAt = new Date().toISOString();
      for (const n of r.notHome || []) {
        if (!n || !n.uid) continue;
        remember(n.uid, String(n.machine), REMOTE_TTL_MS);
        deps.log(`Ruteo: ${n.uid} ahora vive en ${n.machine}; apago su caja acá`);
        deps.onNotHome(n.uid);
      }
      for (const uid of r.start || []) { remember(uid, self, LOCAL_TTL_MS); deps.onStart(uid); }
      for (const uid of r.elsewhere || []) { forget(uid); if (deps.onElsewhere) deps.onElsewhere(uid); }
    } catch (err) {
      stats.beatErrors++;
      if (stats.beatErrors % 10 === 1) deps.log(`Ruteo: no se pudo mandar el pulso (${err.message})`);
    }
  }
  function startBeats(everyMs = 60 * 1000) {
    if (!enabled) return;
    setTimeout(beatOnce, 1500).unref();
    setInterval(beatOnce, everyMs).unref();
  }

  return { enabled, self, homeOf, isHere, forget, isHop, canReplay, peerUrl, beatOnce, startBeats, stats, HOP_HEADER, hopValue };
}

module.exports = { createRouter, HOP_HEADER };
