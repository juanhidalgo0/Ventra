// Caja web en varias máquinas (apps/cloud-host en fly.io, docs/plan-escalar.md fase 2).
//
// Cada comercio tiene UNA máquina "de casa" (ventra_cloud_homes/{uid}). Cualquier máquina que
// recibe un pedido pregunta acá (con caché) y, si el comercio vive en otra, se lo pasa. Cada
// máquina manda su pulso cada minuto (ventra_cloud_machines/{id}) con su memoria y las cajas
// que tiene prendidas.
//
//  - Comercio nuevo: a la máquina menos cargada (la que pregunta, si no está mucho peor).
//  - Comercio que ya tenía su carpeta en una máquina (antes de que hubiera varias): se queda ahí.
//  - Máquina sin pulso hace DEAD_MS (caída o borrada): sus comercios se mudan al próximo pedido.
//    La máquina nueva da de alta la caja otra vez, lo que da de baja la credencial anterior: si
//    la vieja revive, ya no puede sincronizar, y su pulso le dice que la apague.
//  - Máquina "draining" (para achicar): no recibe comercios nuevos y los suyos se mudan cuando
//    no están prendidos.
//  - Las cajas que publican en GO (siempre prendidas) se prenden solas en la máquina nueva.
//
// La parte pura (elegir máquina) tiene prueba en cloud-route.test.cjs.

const MACHINES = "ventra_cloud_machines";
const HOMES = "ventra_cloud_homes";
const DEAD_MS = 3 * 60 * 1000;
const ID_RE = /^[A-Za-z0-9_-]{6,128}$/;
const MACHINE_RE = /^[A-Za-z0-9_-]{2,64}$/;

const ms = (t) => (!t ? 0 : typeof t === "number" ? t : t.toMillis ? t.toMillis() : Date.parse(t) || 0);
const alive = (m, now) => !!m && now - ms(m.lastBeat) < DEAD_MS;

/** Carga de una máquina: comercios de casa por caja que entra, castigada si la memoria está alta o rechazó cajas. */
function load(m) {
  const h = m.health || {};
  const cap = Math.max(1, Number(h.maxCajas) || 1);
  const mem = (h.memoria && Number(h.memoria.usadaPct)) || 0;
  return (Number(m.homes) || 0) / cap + (mem >= 85 ? 5 : mem >= 75 ? 1 : 0) + (m.recentRefused ? 3 : 0);
}

/**
 * Elige la máquina para un comercio que no tiene casa (o cuya casa no sirve).
 * machines: [{ id, lastBeat, homes, draining, health }]. prefer: la que preguntó.
 * Devuelve el id o null si no hay ninguna viva.
 */
function pickMachine(machines, now, prefer) {
  const live = machines.filter((m) => alive(m, now) && !m.draining);
  if (!live.length) return null;
  const free = (m) => (m.health && m.health.memoria && Number(m.health.memoria.libreMB)) || 0;
  live.sort((a, b) => load(a) - load(b) || free(b) - free(a) || String(a.id).localeCompare(String(b.id)));
  const best = live[0];
  const p = prefer && live.find((m) => m.id === prefer);
  // La que recibió el pedido se ahorra un salto: se queda si no está bastante más cargada
  if (p && load(p) <= load(best) * 1.15 + 0.25) return p.id;
  return best.id;
}

/**
 * ¿Hay que mudar al comercio? home: su doc de casa (o null). machine: el doc de esa máquina.
 * running: si está prendido ahora en esa máquina.
 */
function needsMove(home, machine, now) {
  if (!home || !home.machine) return true;
  if (!alive(machine, now)) return true;
  // Achicando: se muda cuando no está prendido (el pulso dice cuáles lo están)
  if (machine.draining && !(machine.running || []).includes(home.uid)) return true;
  return false;
}

function machineDoc(snap) {
  const d = snap.data() || {};
  return { id: snap.id, ...d, lastBeat: ms(d.lastBeat), recentRefused: !!(d.health && d.health.ultimaRechazada && Date.now() - Date.parse(d.health.ultimaRechazada) < 30 * 60 * 1000) };
}

/** ¿En qué máquina vive el comercio? La asigna (o la muda) si hace falta. */
async function resolve(db, admin, { uid, machine, local }) {
  if (!ID_RE.test(String(uid)) || !MACHINE_RE.test(String(machine))) throw Object.assign(new Error("Pedido inválido"), { status: 400 });
  const homeRef = db.collection(HOMES).doc(uid);
  return db.runTransaction(async (tx) => {
    const now = Date.now();
    const homeSnap = await tx.get(homeRef);
    const home = homeSnap.exists ? { uid, ...homeSnap.data() } : null;
    let current = null;
    if (home && home.machine) {
      const s = await tx.get(db.collection(MACHINES).doc(home.machine));
      current = s.exists ? machineDoc(s) : null;
      if (!needsMove(home, current, now)) return { machine: home.machine };
    }
    const all = (await tx.get(db.collection(MACHINES))).docs.map(machineDoc);
    let to;
    // Ya tenía su carpeta en la máquina que pregunta (de antes de que hubiera varias) y nadie lo reclamó
    const caller = all.find((m) => m.id === machine);
    if (!home && local && (!caller || (alive(caller, now) && !caller.draining))) to = machine;
    else to = pickMachine(all, now, machine);
    // Sin pulsos de ninguna máquina (la función no los recibe): que atienda la que preguntó, sin anotarlo
    if (!to) return { machine, temp: true };
    if (home && home.machine === to) return { machine: to };
    const inc = admin.firestore.FieldValue.increment;
    tx.set(homeRef, {
      machine: to,
      since: admin.firestore.FieldValue.serverTimestamp(),
      ...(home && home.machine ? { prev: home.machine, moves: inc(1), movedAt: admin.firestore.FieldValue.serverTimestamp() } : {}),
      ...(home && home.keepAlive ? { keepAlive: true } : {}),
    }, { merge: true });
    if (all.some((m) => m.id === to)) tx.set(db.collection(MACHINES).doc(to), { homes: inc(1) }, { merge: true });
    if (home && home.machine && all.some((m) => m.id === home.machine)) tx.set(db.collection(MACHINES).doc(home.machine), { homes: inc(-1) }, { merge: true });
    return { machine: to, ...(home && home.machine ? { movedFrom: home.machine } : {}) };
  });
}

async function getAllIn(db, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const refs = ids.slice(i, i + 200).map((id) => db.collection(HOMES).doc(id));
    if (!refs.length) continue;
    for (const s of await db.getAll(...refs)) out.set(s.id, s.exists ? s.data() : null);
  }
  return out;
}

/**
 * Pulso de una máquina, cada minuto. body: { machine, region, health, running: [uid], keepAlive: [uid], claim?: [uid] }
 * Devuelve { notHome: [{ uid, machine }], start: [uid], elsewhere: [uid] }:
 *  - notHome: cajas prendidas acá que ya viven en otra máquina (hay que apagarlas);
 *  - start: cajas siempre prendidas (GO) que se mudaron acá y todavía no están prendidas;
 *  - elsewhere: carpetas que tenía esta máquina (claim) de comercios que viven en otra.
 */
async function beat(db, admin, body) {
  const machine = String(body.machine || "");
  if (!MACHINE_RE.test(machine)) throw Object.assign(new Error("Máquina inválida"), { status: 400 });
  const clean = (a) => (Array.isArray(a) ? a.map(String).filter((u) => ID_RE.test(u)).slice(0, 5000) : []);
  const running = clean(body.running);
  const keepAlive = clean(body.keepAlive);
  const claim = clean(body.claim);
  const ref = db.collection(MACHINES).doc(machine);

  // Las carpetas que ya tenía esta máquina (al arrancar) y nadie reclamó: viven acá
  const mine = [...new Set([...claim, ...running])];
  const homes = await getAllIn(db, mine);
  let batch = db.batch(), n = 0;
  const flush = async () => { if (n) { await batch.commit(); batch = db.batch(); n = 0; } };
  for (const uid of mine) {
    if (homes.get(uid)) continue;
    batch.set(db.collection(HOMES).doc(uid), { machine, since: admin.firestore.FieldValue.serverTimestamp(), claimed: true }, { merge: true });
    homes.set(uid, { machine });
    if (++n >= 400) await flush();
  }
  // Las que publican en GO quedan anotadas: si esta máquina se cae, la nueva las prende sola
  for (const uid of keepAlive) {
    const h = homes.get(uid);
    if (h && h.machine === machine && !h.keepAlive) { batch.set(db.collection(HOMES).doc(uid), { keepAlive: true }, { merge: true }); if (++n >= 400) await flush(); }
  }
  await flush();

  const notHome = running.filter((uid) => homes.get(uid) && homes.get(uid).machine !== machine).map((uid) => ({ uid, machine: homes.get(uid).machine }));
  // Carpetas de esta máquina de comercios que viven en otra (quedaron de antes de una mudanza): se apartan
  const elsewhere = claim.filter((uid) => !running.includes(uid) && homes.get(uid) && homes.get(uid).machine !== machine);
  const count = await db.collection(HOMES).where("machine", "==", machine).count().get().then((s) => s.data().count).catch(() => null);
  const startSnap = await db.collection(HOMES).where("machine", "==", machine).where("keepAlive", "==", true).limit(200).get().catch(() => null);
  const start = startSnap ? startSnap.docs.map((d) => d.id).filter((uid) => !running.includes(uid)) : [];

  await ref.set({
    region: String(body.region || "").slice(0, 16) || null,
    lastBeat: admin.firestore.FieldValue.serverTimestamp(),
    health: body.health && typeof body.health === "object" ? body.health : null,
    running,
    ...(count != null ? { homes: count } : {}),
  }, { merge: true });
  return { notHome, start, elsewhere };
}

/** Lista para el panel de admin y la vigilancia: máquinas con pulso en el último día. */
async function machines(db) {
  const now = Date.now();
  const snap = await db.collection(MACHINES).get();
  return snap.docs.map(machineDoc)
    .filter((m) => now - m.lastBeat < 24 * 3600e3)
    .map((m) => ({ id: m.id, region: m.region || null, alive: alive(m, now), draining: !!m.draining, homes: m.homes || 0, lastBeat: m.lastBeat, health: m.health || null, running: (m.running || []).length }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

module.exports = { resolve, beat, machines, pickMachine, needsMove, load, alive, DEAD_MS, HOMES, MACHINES };
