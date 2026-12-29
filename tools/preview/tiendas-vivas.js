// Vista previa de cualquier tienda publicada: datos reales (solo lectura) con el firebase/tienda/index.html local.
// http://localhost:5246/<dirección>  ·  NO confirmar pedidos: llegarían de verdad (por eso acá .add y .set no hacen nada).
// Para probar campos nuevos antes de escribirlos en la nube: editar EXTRA.
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '../../firebase/tienda');
const RC = path.join(__dirname, '../../docs/puroverde-fotos/recortes');
const EXTRA = {
  'danys-pizza': { skin: 'horno' },
  'altos-tacos': { skin: 'taqueria' },
  puroverde: { skin: 'ensaladera', ensaladera: { line1: 'Armala', line2: 'como vos quieras', cta: 'Empezar mi ensalada', hero: ['23.webp', '04.webp', '10.webp'].map((f) => '/_d/puroverde-fotos/recortes/' + f),
    productId: '95341ad5-603b-43d8-843f-c47c089ada61',
    sandwichId: '48e249bb-2ab5-4114-8b3a-b0c1ddedd106',
    cuts: JSON.parse(fs.readFileSync(RC + '/recortes.json', 'utf8')).map((x) => ({ src: x.src, cut: '/_d/puroverde-fotos/recortes/' + x.file })) },
    _addGroups: JSON.parse(fs.readFileSync(path.join(RC, '../sandwich-grupos.json'), 'utf8')) },
};
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url.startsWith('/_d/')) { res.writeHead(200, { 'Content-Type': url.endsWith('.webp') ? 'image/webp' : 'image/jpeg' }); return res.end(fs.readFileSync(path.join(__dirname, '../../docs', url.slice(4)))); }
  const file = path.join(ROOT, url);
  if (url !== '/' && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    return res.end(fs.readFileSync(file));
  }
  const extra = /[?&]hoy=1/.test(req.url) ? {} : EXTRA[url.slice(1)] || {};
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    .replace('var db = firebase.firestore();', `var db = firebase.firestore();
      ['add'].forEach(function(m){ firebase.firestore.CollectionReference.prototype[m]=function(){ return Promise.reject(new Error('vista previa')); }; });
      ['set','update'].forEach(function(m){ firebase.firestore.DocumentReference.prototype[m]=function(){ return Promise.reject(new Error('vista previa')); }; });`)
    .replace('var cfg=doc.data();', `var cfg=Object.assign(doc.data(),${JSON.stringify(extra)});
      if(cfg._addGroups){ var gs=(cfg.extraGroups||[]).filter(function(g){ return !cfg._addGroups.some(function(n){ return n.id===g.id; }); }), at=gs.findIndex(function(g){ return g.id==='aderezo-sand'; }); gs.splice(at<0?gs.length:at,0,...cfg._addGroups); cfg.extraGroups=gs; delete cfg._addGroups; }`);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}).listen(process.env.PORT || 5246, () => console.log('tiendas en http://localhost:' + (process.env.PORT || 5246) + '/<dirección>'));
