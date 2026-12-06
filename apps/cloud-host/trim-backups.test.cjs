// Prueba del recorte de copias viejas en las cajas web.  node apps/cloud-host/trim-backups.test.cjs
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-trim-'));
const bk = path.join(root, 'comercioA1', 'backups');
fs.mkdirSync(bk, { recursive: true });
const DAY = 864e5, now = Date.now();
const mk = (dir, n, ageDays) => { fs.writeFileSync(path.join(dir, n), Buffer.alloc(1000)); const t = (now - ageDays * DAY) / 1000; fs.utimesSync(path.join(dir, n), t, t); };
for (let i = 1; i <= 15; i++) mk(bk, `backup_automatic_202611${String(i).padStart(2, '0')}_220000.db`, 40 - i);
for (let i = 1; i <= 4; i++) mk(bk, `backup_preupdate_2026110${i}_100000.db`, 40 - i);
for (let i = 1; i <= 4; i++) mk(bk, `backup_safety_2026110${i}_100000.db`, 40 - i);
mk(bk, 'backup_safety_20261030_100000.db', 2); // reciente: no se toca
mk(bk, 'backup_automatic_20261029_100000.db', 0); // se está escribiendo
for (const n of ['backup_manual_20260101_100000.db', 'backup_manual_20260102_100000.db', 'backup_manual_20260103_100000.db', 'backup_uploaded_20260101_100000.db', 'backup-settings.json', '.schema-version', 'otra.db', 'backup_automatic_raro.db']) mk(bk, n, 300);
mk(path.join(root, 'comercioA1'), 'dev.db', 300);
// Comercio sin carpeta de copias
fs.mkdirSync(path.join(root, 'comercioB2'));
let ok = 0, bad = 0;
const check = (name, c) => { c ? ok++ : bad++; console.log((c ? 'ok    ' : 'FALLA ') + name); };
const p = spawn(process.execPath, [path.join(__dirname, 'host.js')], { env: { ...process.env, PORT: '18977', DATA_DIR: root, CLOUD_HOST_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), VENTRA_FUNCTIONS_URL: 'http://127.0.0.1:9', CLOUD_ROUTING: 'off', TRIM_DELAY_MS: '300' } });
let out = ''; p.stdout.on('data', (c) => (out += c)); p.stderr.on('data', (c) => (out += c));
setTimeout(() => {
  const left = fs.readdirSync(bk).sort();
  const of = (t) => left.filter((n) => n.startsWith(`backup_${t}_`));
  check('automáticas: quedan las 2 últimas y la recién hecha', of('automatic').join() === 'backup_automatic_20261029_100000.db,backup_automatic_20261114_220000.db,backup_automatic_20261115_220000.db,backup_automatic_raro.db');
  check('previas a actualizar: queda la última', of('preupdate').join() === 'backup_preupdate_20261104_100000.db');
  check('seguridad: las 2 últimas y las de menos de 7 días', of('safety').join() === 'backup_safety_20261030_100000.db,backup_safety_20261103_100000.db,backup_safety_20261104_100000.db');
  check('las manuales y subidas no se tocan', of('manual').length === 3 && of('uploaded').length === 1);
  check('no toca la base ni otros archivos', fs.existsSync(path.join(root, 'comercioA1', 'dev.db')) && ['otra.db', '.schema-version', 'backup-settings.json'].every((n) => left.includes(n)));
  check('avisa en el registro lo que borró', /borré 18 copias viejas/.test(out));
  if (bad) console.log(left, out);
  p.kill();
  p.once('exit', () => { fs.rmSync(root, { recursive: true, force: true }); console.log(`\n${ok} bien, ${bad} mal`); process.exit(bad ? 1 : 0); });
}, 2500);
