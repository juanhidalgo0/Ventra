// node firebase/functions/cloud-watch.test.cjs
const { cloudAlerts, fleetAlerts } = require("./cloud-watch");
let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log("ok    " + name); } else { bad++; console.log("FALLA " + name + " " + extra); } };
const h = (o = {}) => ({ ok: true, cajas: 3, maxCajas: 7, memoria: { totalMB: 2048, libreMB: 1200, usadaPct: 40 }, disco: { totalMB: 3000, libreMB: 2000, usadoPct: 33 }, rechazadas: 0, apagadasPorMemoria: 0, desde: "t1", ...o });

let r = cloudAlerts(h(), {});
check("todo bien: sin avisos", r.alerts.length === 0 && r.state.since === "t1" && r.state.fails === 0);
r = cloudAlerts(h({ memoria: { totalMB: 2048, libreMB: 400, usadaPct: 80 } }), { since: "t1" });
check("memoria 80%: aviso amarillo", r.alerts.length === 1 && r.alerts[0].key === "cloud:mem" && r.alerts[0].level === "warn");
r = cloudAlerts(h({ memoria: { totalMB: 2048, libreMB: 200, usadaPct: 90 } }), { since: "t1" });
check("memoria 90%: aviso rojo", r.alerts[0].level === "bad");
r = cloudAlerts(h({ rechazadas: 5 }), { since: "t1", refused: 3 });
check("2 rechazadas nuevas: aviso rojo que dice 2", r.alerts[0].key === "cloud:refused" && /2 comercios no pudieron/.test(r.alerts[0].body), JSON.stringify(r.alerts));
r = cloudAlerts(h({ rechazadas: 3 }), { since: "t1", refused: 3 });
check("rechazadas viejas: sin aviso", r.alerts.length === 0);
r = cloudAlerts(h({ rechazadas: 1, desde: "t2" }), { since: "t1", refused: 9 });
check("se reinició el anfitrión: cuenta desde cero", r.alerts.length === 1 && /1 comercio no pudo/.test(r.alerts[0].body));
r = cloudAlerts(h({ apagadasPorMemoria: 4 }), { since: "t1", evicted: 0 });
check("se apagaron 4 cajas para hacer lugar: aviso amarillo", r.alerts[0].level === "warn" && /se apagaron 4/.test(r.alerts[0].body));
r = cloudAlerts(h({ disco: { totalMB: 3000, libreMB: 200, usadoPct: 93 } }), { since: "t1" });
check("disco 93%: aviso rojo de disco", r.alerts.length === 1 && r.alerts[0].key === "cloud:disk" && r.alerts[0].level === "bad");
r = cloudAlerts(null, {}, "timeout");
check("no responde una vez: todavía no avisa", r.alerts.length === 0 && r.state.fails === 1);
r = cloudAlerts(null, r.state, "timeout");
check("no responde dos veces: aviso rojo", r.alerts.length === 1 && r.alerts[0].key === "cloud:down" && /30 minutos/.test(r.alerts[0].body));
r = cloudAlerts(h(), r.state);
check("vuelve a responder: se reinicia la cuenta", r.state.fails === 0 && r.alerts.length === 0);

// Varias máquinas
const m = (id, o = {}) => ({ id, alive: true, draining: false, homes: 10, lastBeat: Date.now() - 30e3, health: h(), ...o });
r = fleetAlerts([m("m1"), m("m2")], {}, h());
check("varias máquinas, todo bien: sin avisos", r.alerts.length === 0 && r.state.webFails === 0 && r.state.machines.m1.since === "t1");
r = fleetAlerts([m("m1"), m("m2", { alive: false, lastBeat: Date.now() - 10 * 60e3, homes: 42 })], {}, h());
check("máquina sin pulso: aviso rojo con sus comercios", r.alerts.length === 1 && r.alerts[0].key === "cloud:machine:m2" && /42 comercios/.test(r.alerts[0].body), JSON.stringify(r.alerts));
r = fleetAlerts([m("m1", { health: h({ memoria: { totalMB: 2048, libreMB: 200, usadaPct: 90 } }) }), m("m2")], {}, h());
check("memoria alta en una: aviso con el nombre de la máquina", r.alerts.length === 1 && r.alerts[0].key === "cloud:mem:m1" && /máquina m1/.test(r.alerts[0].title), JSON.stringify(r.alerts));
r = fleetAlerts([m("m1", { health: h({ memoria: { totalMB: 2048, libreMB: 400, usadaPct: 80 } }) }), m("m2", { health: h({ memoria: { totalMB: 2048, libreMB: 400, usadaPct: 78 } }) })], {}, h());
check("todas cargadas: sugiere sumar una máquina", r.alerts.some((a) => a.key === "cloud:fleet" && /fly scale count 3/.test(a.body)), JSON.stringify(r.alerts));
r = fleetAlerts([m("m1")], {}, h());
check("una sola máquina: sin avisos", r.alerts.length === 0);
r = fleetAlerts([m("m1", { health: h({ rechazadas: 2 }) })], { machines: { m1: { since: "t1", refused: 0 } } }, h());
check("una sola máquina: rechazadas con la clave de siempre", r.alerts[0] && r.alerts[0].key === "cloud:refused", JSON.stringify(r.alerts));
r = fleetAlerts([m("m1"), m("m2")], { webFails: 1 }, null, "timeout");
check("la dirección pública no responde 2 veces: aviso", r.alerts.some((a) => a.key === "cloud:down"));
console.log(`\n${ok} bien, ${bad} mal`);
process.exit(bad ? 1 : 0);
