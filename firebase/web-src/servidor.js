// Web de Ventra en esta computadora, con las direcciones de firebase.json. Uso: node firebase/web-src/servidor.js [puerto]
const http = require('http'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', 'web');
const TIPO = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', json: 'application/json', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', xml: 'text/xml', txt: 'text/plain' };
function servidor(puerto = 0) {
  const rw = JSON.parse(fs.readFileSync(path.join(WEB, '..', 'firebase.json'), 'utf8')).hosting.find((h) => h.target === 'web').rewrites;
  const s = http.createServer((q, r) => {
    let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
    const es = (f) => fs.existsSync(f) && fs.statSync(f).isFile();
    let f = path.join(WEB, u); if (!es(f)) { const m = rw.find((x) => x.source === u && x.destination); if (m) f = path.join(WEB, m.destination); }
    if (!f.startsWith(WEB) || !es(f)) { r.writeHead(404); return r.end('No está'); }
    r.writeHead(200, { 'Content-Type': TIPO[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(r);
  });
  return new Promise((si) => s.listen(puerto, '127.0.0.1', () => si({ puerto: s.address().port, cerrar: () => { s.closeAllConnections(); s.close(); } })));
}
module.exports = { servidor };
if (require.main === module) servidor(+process.argv[2] || 8798).then((s) => console.log('http://localhost:' + s.puerto));
