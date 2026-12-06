// Vigilancia de la caja web (apps/cloud-host en fly.io): los comercios comparten una o varias
// máquinas, y si una se queda sin memoria o sin disco se caen todas sus cajas web juntas. Cada 15
// minutos se lee el pulso de cada máquina (cloud-route.js) y /_ventra/health, y se avisa al admin
// antes de que pase (ventraCloudWatch).
// Acá está solo la decisión (pura, con prueba en cloud-watch.test.cjs).

const LIMITS = { memWarn: 75, memBad: 85, diskWarn: 80, diskBad: 90, evictedWarn: 3, downChecks: 2 };

/**
 * health: lo que devolvió /_ventra/health, o null si no respondió.
 * prev: lo guardado en la vuelta anterior ({ refused, evicted, since, fails }).
 * Devuelve { alerts: [{ key, level, title, body }], state } (state se guarda para la próxima).
 */
function cloudAlerts(health, prev = {}, error = null) {
  const alerts = [];
  if (!health) {
    const fails = (prev.fails || 0) + 1;
    if (fails >= LIMITS.downChecks) {
      alerts.push({ key: "cloud:down", level: "bad", title: "La caja web no responde", body: `web.ventra.store no contesta hace ${fails * 15} minutos${error ? ` (${error})` : ""}. Las cajas web, los celulares de empleados y el bot del dueño están caídos. Mirá fly logs -a ventra-cloud.` });
    }
    return { alerts, state: { ...prev, fails } };
  }
  // Si el anfitrión se reinició, los contadores vuelven a cero
  const restarted = !prev.since || prev.since !== health.desde;
  const refusedNew = (health.rechazadas || 0) - (restarted ? 0 : prev.refused || 0);
  const evictedNew = (health.apagadasPorMemoria || 0) - (restarted ? 0 : prev.evicted || 0);
  const m = health.memoria || {};
  const d = health.disco || {};
  const boxes = `${health.cajas} caja${health.cajas === 1 ? "" : "s"} prendida${health.cajas === 1 ? "" : "s"}${health.maxCajas ? ` (tope ${health.maxCajas})` : ""}`;

  if (refusedNew > 0) {
    alerts.push({ key: "cloud:refused", level: "bad", title: "Caja web: no entra un comercio más", body: `En los últimos 15 minutos ${refusedNew} comercio${refusedNew === 1 ? " no pudo" : "s no pudieron"} abrir su caja web por falta de memoria (${boxes}, ${m.libreMB} MB libres). Hay que agrandar la máquina o sumar otra.` });
  } else if (m.usadaPct >= LIMITS.memBad) {
    alerts.push({ key: "cloud:mem", level: "bad", title: `Caja web: memoria al ${m.usadaPct}%`, body: `${boxes}, quedan ${m.libreMB} MB de ${m.totalMB} MB. Si se llena se caen todas las cajas web juntas: agrandá la máquina (fly scale memory) o sumá otra.` });
  } else if (m.usadaPct >= LIMITS.memWarn || evictedNew >= LIMITS.evictedWarn) {
    alerts.push({ key: "cloud:mem", level: "warn", title: `Caja web: memoria al ${m.usadaPct}%`, body: `${boxes}, quedan ${m.libreMB} MB de ${m.totalMB} MB${evictedNew ? `; se apagaron ${evictedNew} caja(s) sin uso para hacer lugar` : ""}. Todavía anda, pero conviene agrandar la máquina pronto.` });
  }
  if (d.usadoPct >= LIMITS.diskBad || d.usadoPct >= LIMITS.diskWarn) {
    alerts.push({ key: "cloud:disk", level: d.usadoPct >= LIMITS.diskBad ? "bad" : "warn", title: `Caja web: disco al ${d.usadoPct}%`, body: `Quedan ${d.libreMB} MB de ${d.totalMB} MB en el volumen de las bases de los comercios. Si se llena, las cajas web no pueden guardar ventas: agrandalo con fly volumes extend.` });
  }
  return { alerts, state: { fails: 0, refused: health.rechazadas || 0, evicted: health.apagadasPorMemoria || 0, since: health.desde || null } };
}

/**
 * Con varias máquinas (cloud-route.js): cada una manda su pulso con su health. Se avisa por máquina
 * (memoria, disco, rechazadas, sin pulso), si la dirección pública no responde y si TODAS están cargadas.
 * machines: lista de cloud-route.machines(). web: health de la dirección pública (o null) y webError.
 * prev/state: { webFails, machines: { id: estado de cloudAlerts } }.
 */
function fleetAlerts(machines, prev = {}, web = null, webError = null) {
  const alerts = [];
  const state = { webFails: web ? 0 : (prev.webFails || 0) + 1, machines: {} };
  if (!web && state.webFails >= LIMITS.downChecks) {
    alerts.push({ key: "cloud:down", level: "bad", title: "La caja web no responde", body: `web.ventra.store no contesta hace ${state.webFails * 15} minutos${webError ? ` (${webError})` : ""}. Las cajas web, los celulares de empleados y el bot del dueño están caídos. Mirá fly logs -a ventra-cloud.` });
  }
  const many = machines.length > 1;
  for (const m of machines) {
    if (!m.alive) {
      const min = Math.round((Date.now() - m.lastBeat) / 60000);
      alerts.push({ key: `cloud:machine:${m.id}`, level: "bad", title: `Caja web: la máquina ${m.id} no responde`, body: `Sin pulso hace ${min} minutos. Sus ${m.homes || 0} comercios se pasan solos a otra máquina al próximo pedido (se rearman desde la nube, unos minutos). Si la borraste a propósito, ignoralo; si no: fly machine list -a ventra-cloud.` });
      continue;
    }
    if (!m.health) continue;
    const r = cloudAlerts(m.health, (prev.machines || {})[m.id] || {});
    state.machines[m.id] = r.state;
    for (const a of r.alerts) alerts.push(many ? { ...a, key: `${a.key}:${m.id}`, title: a.title.replace(/^Caja web/, `Caja web (máquina ${m.id})`) } : a);
  }
  const live = machines.filter((m) => m.alive && !m.draining && m.health);
  if (many && live.length && live.every((m) => ((m.health.memoria || {}).usadaPct || 0) >= LIMITS.memWarn)) {
    alerts.push({ key: "cloud:fleet", level: "warn", title: "Caja web: todas las máquinas están cargadas", body: `Las ${live.length} máquinas pasan el ${LIMITS.memWarn} % de memoria. Sumá una: fly scale count ${live.length + 1} -c fly.cloud.toml (los comercios nuevos van solos a la menos cargada).` });
  }
  return { alerts, state };
}

module.exports = { cloudAlerts, fleetAlerts, LIMITS, REPEAT_MS: 3 * 60 * 60 * 1000 };
