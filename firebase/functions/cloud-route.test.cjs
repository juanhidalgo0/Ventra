// Prueba de cloud-route.js (caja web en varias máquinas): a qué máquina va cada comercio, mudanzas
// cuando una máquina se cae, achicar con "draining" y el pulso. Sin la nube (Firestore de mentira).
// Correr: node firebase/functions/cloud-route.test.cjs
const route = require('./cloud-route');
const { createFakeDb } = require('./cloud-route.fakedb.cjs');

let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log('ok    ' + name); } else { bad++; console.log('FALLA ' + name + ' ' + extra); } };
const now = Date.now();
const mach = (id, o = {}) => ({ id, lastBeat: now - 10e3, homes: 0, health: { maxCajas: 7, memoria: { usadaPct: 40, libreMB: 1000 } }, ...o });

(async () => {
  // ── Elegir máquina ──
  check('sin máquinas vivas: null', route.pickMachine([mach('m1', { lastBeat: now - 10 * 60e3 })], now, 'm1') === null);
  check('va a la menos cargada', route.pickMachine([mach('m1', { homes: 30 }), mach('m2', { homes: 5 })], now) === 'm2');
  check('se queda en la que preguntó si está parecida', route.pickMachine([mach('m1', { homes: 11 }), mach('m2', { homes: 10 })], now, 'm1') === 'm1');
  check('no se queda en la que preguntó si está mucho peor', route.pickMachine([mach('m1', { homes: 40 }), mach('m2', { homes: 5 })], now, 'm1') === 'm2');
  check('evita la que tiene la memoria al 90 %', route.pickMachine([mach('m1', { health: { maxCajas: 7, memoria: { usadaPct: 90 } } }), mach('m2', { homes: 10 })], now) === 'm2');
  check('no manda a una máquina draining', route.pickMachine([mach('m1', { draining: true }), mach('m2', { homes: 50 })], now, 'm1') === 'm2');
  check('no manda a una caída', route.pickMachine([mach('m1', { lastBeat: now - 4 * 60e3 }), mach('m2', { homes: 50 })], now, 'm1') === 'm2');
  check('mudar: máquina caída', route.needsMove({ uid: 'u', machine: 'm1' }, mach('m1', { lastBeat: now - 4 * 60e3 }), now) === true);
  check('mudar: draining y apagada', route.needsMove({ uid: 'u', machine: 'm1' }, mach('m1', { draining: true, running: [] }), now) === true);
  check('no mudar: draining pero prendida', route.needsMove({ uid: 'u', machine: 'm1' }, mach('m1', { draining: true, running: ['u'] }), now) === false);

  // ── Resolver con Firestore de mentira ──
  const { db, admin } = createFakeDb();
  const beat = (machine, o = {}) => route.beat(db, admin, { machine, region: 'gru', health: { maxCajas: 7, memoria: { usadaPct: 40, libreMB: 1200 } }, running: [], keepAlive: [], ...o });

  // m1 es la máquina de siempre: al arrancar reclama sus carpetas
  let r = await beat('m1', { claim: ['comercioViejo1', 'comercioViejo2'] });
  check('pulso: reclama sus carpetas', db._get('ventra_cloud_homes/comercioViejo1').machine === 'm1' && db._get('ventra_cloud_homes/comercioViejo2').machine === 'm1');
  check('pulso: anota la máquina con sus comercios', db._get('ventra_cloud_machines/m1').homes === 2 && !!db._get('ventra_cloud_machines/m1').lastBeat);
  await beat('m2');

  r = await route.resolve(db, admin, { uid: 'comercioViejo1', machine: 'm2', local: false });
  check('un comercio de m1 que llega por m2 sigue en m1', r.machine === 'm1' && !r.movedFrom, JSON.stringify(r));
  r = await route.resolve(db, admin, { uid: 'comercioNuevo1', machine: 'm2', local: false });
  check('comercio nuevo por m2 (menos cargada): queda en m2', r.machine === 'm2' && db._get('ventra_cloud_homes/comercioNuevo1').machine === 'm2', JSON.stringify(r));
  r = await route.resolve(db, admin, { uid: 'comercioLocal', machine: 'm1', local: true });
  check('comercio sin casa con su carpeta en m1: se queda en m1', r.machine === 'm1', JSON.stringify(r));

  // Dos pedidos a la vez por máquinas distintas: los dos ven la misma casa
  const [a, b] = await Promise.all([
    route.resolve(db, admin, { uid: 'comercioDoble', machine: 'm1', local: false }),
    route.resolve(db, admin, { uid: 'comercioDoble', machine: 'm2', local: false }),
  ]);
  check('dos pedidos a la vez: una sola casa', a.machine === b.machine, JSON.stringify([a, b]));

  // m1 se cae (sin pulso hace 4 min): sus comercios se mudan al próximo pedido
  db._set('ventra_cloud_machines/m1', { lastBeat: Date.now() - 4 * 60e3 });
  r = await route.resolve(db, admin, { uid: 'comercioViejo1', machine: 'm2', local: false });
  check('máquina caída: el comercio se muda a m2', r.machine === 'm2' && r.movedFrom === 'm1', JSON.stringify(r));
  const h = db._get('ventra_cloud_homes/comercioViejo1');
  check('la mudanza queda anotada (prev, moves)', h.prev === 'm1' && h.moves === 1, JSON.stringify(h));

  // m1 revive con la carpeta vieja y la caja prendida: su pulso le dice que la apague y aparte la otra
  r = await beat('m1', { running: ['comercioViejo1'], claim: ['comercioViejo1', 'comercioViejo2'] });
  check('revive: le dice que apague la caja que ya vive en m2', r.notHome.length === 1 && r.notHome[0].uid === 'comercioViejo1' && r.notHome[0].machine === 'm2', JSON.stringify(r));
  check('revive: no toca la que sigue siendo suya', !r.elsewhere.includes('comercioViejo2') && !r.notHome.some((n) => n.uid === 'comercioViejo2'), JSON.stringify(r));
  r = await beat('m1', { claim: ['comercioViejo1'] });
  check('revive: carpeta vieja de un comercio que vive en otra → apartar', r.elsewhere.includes('comercioViejo1'), JSON.stringify(r));

  // GO (siempre prendida): queda anotada y, si se muda, la máquina nueva la prende sola
  await beat('m1', { running: ['comercioViejo2'], keepAlive: ['comercioViejo2'] });
  check('GO: queda anotada como siempre prendida', db._get('ventra_cloud_homes/comercioViejo2').keepAlive === true);
  db._set('ventra_cloud_machines/m1', { lastBeat: Date.now() - 4 * 60e3 });
  await route.resolve(db, admin, { uid: 'comercioViejo2', machine: 'm2', local: false });
  r = await beat('m2');
  check('GO: la máquina nueva la recibe para prender', r.start.includes('comercioViejo2'), JSON.stringify(r));
  check('GO: sigue anotada después de mudarse', db._get('ventra_cloud_homes/comercioViejo2').keepAlive === true);

  // Achicar: m3 draining no recibe nuevos; uno suyo apagado se muda, uno prendido espera
  await beat('m1');
  await beat('m3', { running: ['enM3Prendido'], claim: ['enM3Prendido', 'enM3Apagado'] });
  db._set('ventra_cloud_machines/m3', { draining: true });
  r = await route.resolve(db, admin, { uid: 'comercioNuevo2', machine: 'm3', local: false });
  check('draining: un comercio nuevo no va a m3', r.machine !== 'm3', JSON.stringify(r));
  r = await route.resolve(db, admin, { uid: 'enM3Apagado', machine: 'm3', local: true });
  check('draining: el apagado se muda', r.machine !== 'm3' && r.movedFrom === 'm3', JSON.stringify(r));
  r = await route.resolve(db, admin, { uid: 'enM3Prendido', machine: 'm3', local: true });
  check('draining: el prendido se queda hasta que se apague', r.machine === 'm3' && !r.movedFrom, JSON.stringify(r));

  // Sin pulsos de nadie: atiende la que preguntó, sin anotarlo
  const fresh = createFakeDb();
  r = await route.resolve(fresh.db, fresh.admin, { uid: 'comercioX1', machine: 'mx', local: false });
  check('sin pulsos: temporal en la que preguntó', r.machine === 'mx' && r.temp === true && !fresh.db._get('ventra_cloud_homes/comercioX1'), JSON.stringify(r));

  // Pedidos inválidos
  let threw = null;
  try { await route.resolve(db, admin, { uid: '../x', machine: 'm1' }); } catch (e) { threw = e; }
  check('uid inválido: 400', threw && threw.status === 400);

  db._set('ventra_cloud_machines/m1', { lastBeat: Date.now() - 4 * 60e3 });
  const list = await route.machines(db);
  check('lista para el admin: m1 caída, m2 y m3 vivas', list.find((m) => m.id === 'm1').alive === false && list.find((m) => m.id === 'm2').alive && list.find((m) => m.id === 'm3').draining, JSON.stringify(list));

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
