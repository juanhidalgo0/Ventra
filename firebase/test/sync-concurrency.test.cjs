// ventraSync atiende hasta 80 pedidos a la vez por instancia (lo que da Firebase con 1 CPU; docs/plan-escalar.md,
// fase 3). Esta prueba mezcla muchos pedidos a la vez sobre lo que SÍ
// comparten en la instancia: el contador de uso, la creación de tablas en Neon y los archivos de historia.
// Sin la nube (Firestore, Neon y Storage de mentira).
//   node firebase/test/sync-concurrency.test.cjs
const path = require("path");
const zlib = require("zlib");

// firebase-admin falso con lo que usa usage.js: batch().set(merge con increment).commit() lento
const store = {};
const inc = (n) => ({ _inc: n });
const fakeFirestore = () => ({
  collection: (c) => ({ doc: (id) => ({ path: `${c}/${id}` }) }),
  batch: () => {
    const ops = [];
    return {
      set: (ref, data) => ops.push([ref.path, data]),
      commit: async () => {
        await new Promise((r) => setTimeout(r, 5 + Math.random() * 15)); // mientras tanto llegan más pedidos
        for (const [p, data] of ops) {
          const cur = (store[p] = store[p] || {});
          for (const [k, v] of Object.entries(data)) if (v && v._inc !== undefined) cur[k] = (cur[k] || 0) + v._inc;
        }
      },
    };
  },
});
fakeFirestore.FieldValue = { increment: inc, serverTimestamp: () => ({ _ts: true }) };
const adminPath = require.resolve("firebase-admin", { paths: [path.join(__dirname, "../functions")] });
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { firestore: fakeFirestore } };

const usage = require("../functions/usage");
const sync = require("../functions/sync");
const archive = require("../functions/archive");

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log("ok    " + name); } else { bad++; console.log("FALLA " + name + " " + extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // 1) Contador de uso: 200 pedidos de 5 comercios mezclados, cada uno suma y vuelca mientras otros suman
  const uids = ["comercioA1", "comercioB2", "comercioC3", "comercioD4", "comercioE5"];
  await Promise.all(Array.from({ length: 200 }, async (_, i) => {
    const uid = uids[i % uids.length];
    usage.track(uid, { syncCalls: 1 });
    await sleep(Math.random() * 20);
    usage.track(uid, { pullRows: 10 });
    await usage.flush(true);
  }));
  await usage.flush(true);
  const tot = (k) => Object.values(store).reduce((t, d) => t + (d[k] || 0), 0);
  check("uso: no se pierde ni se duplica ningún pedido (200 llamadas)", tot("syncCalls") === 200, JSON.stringify(store));
  check("uso: las filas también cuadran (2.000)", tot("pullRows") === 2000);
  check("uso: cada comercio con lo suyo (40 cada uno)", uids.every((u) => Object.entries(store).filter(([p]) => p.endsWith("_" + u)).reduce((t, [, d]) => t + (d.syncCalls || 0), 0) === 40));

  // 2) Tablas de Neon: 40 pedidos a la vez al arrancar la instancia crean las tablas UNA vez
  let ddl = 0, failFirst = true;
  const slowSql = { query: async (text) => { if (/CREATE|ALTER|UPDATE sync_rows SET seq/.test(text)) { ddl++; await sleep(2); } return []; } };
  const failingSql = { query: async () => { if (failFirst) { failFirst = false; throw new Error("Neon dormida"); } return []; } };
  // Si la primera vez Neon falla, todos los que esperaban reciben el error y el próximo pedido reintenta
  const first = await Promise.allSettled(Array.from({ length: 10 }, () => sync.ensureSchema(failingSql)));
  check("tablas: si Neon falla, los pedidos que esperaban reciben el error", first.every((r) => r.status === "rejected"));
  await Promise.all(Array.from({ length: 40 }, () => sync.ensureSchema(slowSql)));
  const once = ddl;
  await Promise.all(Array.from({ length: 40 }, () => sync.ensureSchema(slowSql)));
  check("tablas: después de un error se reintenta, y 80 pedidos crean las tablas una sola vez", once > 5 && ddl === once, `ddl ${ddl}, primera ${once}`);

  // 3) Archivos de historia: 30 pedidos a la vez de cajas distintas, cada uno recibe lo suyo
  const files = {};
  for (let m = 1; m <= 6; m++) {
    const rows = Array.from({ length: 2000 }, (_, i) => ({ t: "sales", id: `m${m}-${i}`, d: { total: i } }));
    files[`arch/m${m}.json.gz`] = zlib.gzipSync(JSON.stringify({ month: `2026-0${m}`, rows }));
  }
  const bucket = { file: (p) => ({ download: async () => { await sleep(Math.random() * 10); return [files[p]]; } }) };
  const archSql = {
    query: async (text, params) => {
      if (/FROM sync_archives WHERE tenant_id = \$1 AND id = \$2/.test(text)) return [{ path: `arch/${params[1]}.json.gz` }];
      // En Neon quedaron (más nuevas) las filas terminadas en 7 de cada mes
      if (/unnest/.test(text)) { await sleep(Math.random() * 10); return params[2].filter((id) => id.endsWith("7")).map((id) => ({ k: `sales|${id}` })); }
      return [];
    },
  };
  let ticks = 0;
  const timer = setInterval(() => ticks++, 1);
  const t0 = Date.now();
  const outs = await Promise.all(Array.from({ length: 30 }, (_, i) => archive.read(archSql, bucket, "comercioA1", `m${(i % 6) + 1}`).then((gz) => ({ i, gz }))));
  clearInterval(timer);
  const good = outs.every(({ i, gz }) => {
    const f = JSON.parse(zlib.gunzipSync(gz).toString("utf8"));
    const m = (i % 6) + 1;
    return f.month === `2026-0${m}` && f.rows.length === 1800 && f.rows.every((r) => r.id.startsWith(`m${m}-`) && !r.id.endsWith("7"));
  });
  check("archivos: 30 a la vez, cada caja recibe su mes sin las filas que están en Neon", good);
  check("archivos: comprimir no frena a los demás pedidos (el reloj siguió andando)", ticks >= Math.min(5, (Date.now() - t0) / 10), `ticks ${ticks} en ${Date.now() - t0} ms`);

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
