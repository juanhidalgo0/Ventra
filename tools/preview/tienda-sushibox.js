// Vista previa de la tienda de Sushi Box sin nube (datos de firebase/functions/scripts/demo-sushibox.js). Puerto 5244.
const demo = require('../../firebase/functions/scripts/demo-sushibox.js');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/PC/Desktop/Kiosco/firebase/tienda';

const cfg = demo.buildCfg({ logo: '/_f/logo.jpg', box: '/_f/box.jpg', mascota: '/_f/mascota.png' });
const items = demo.ITEMS.map((p) => ({ ...p, imageUrl: '/_f/' + p.foto + '.jpg' }));
const stub = `<script>
(function(){
  var cfg=${JSON.stringify(cfg)}, items=${JSON.stringify(items)};
  function snap(data){ return {exists:!!data,data:function(){ return data; },ref:ref('ventra_stores/s1'),id:'s1'}; }
  function ref(p){ return {
    collection:function(c){ return col(p+'/'+c); },
    get:function(){ var d=null; if(p==='ventra_store_slugs/sushibox') d={storeId:'s1'}; else if(p==='ventra_stores/s1') d=cfg; else if(p==='ventra_stores/s1/catalog/p0') d={items:items}; return Promise.resolve(snap(d)); },
    set:function(){ return Promise.resolve(); }, update:function(){ return Promise.resolve(); },
    onSnapshot:function(){ return function(){}; }
  }; }
  function col(p){ var q={ doc:function(id){ return ref(p+'/'+(id||'nuevo')); }, where:function(){ return q; }, limit:function(){ return q; }, orderBy:function(){ return q; },
    get:function(){ return Promise.resolve({size:0,empty:true,docs:[]}); }, add:function(){ return Promise.resolve(ref(p+'/x')); }, onSnapshot:function(){ return function(){}; } }; return q; }
  var fs={ collection:function(c){ return col(c); }, doc:function(p){ return ref(p); } };
  var fn=function(){ return fs; }; fn.FieldValue={serverTimestamp:function(){ return new Date(); },increment:function(n){ return n; }}; fn.Timestamp={now:function(){ return {toMillis:function(){ return Date.now(); }}; }};
  window.firebase={ initializeApp:function(){ return {}; }, firestore:fn, app:function(){ return {}; } };
  window.__PREVIEW_SLUG='sushibox';
})();
</script>`;

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url.startsWith('/_f/')) { res.writeHead(200, { 'Content-Type': url.endsWith('.png') ? 'image/png' : 'image/jpeg' }); return res.end(fs.readFileSync('C:/Users/PC/Desktop/Kiosco/docs/sushibox-fotos/' + url.slice(4))); }
  const file = path.join(ROOT, url);
  if (url !== '/' && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
    return res.end(fs.readFileSync(file));
  }
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  html = html.replace(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+firebase-app-compat\.js"><\/script>/, stub)
             .replace(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+"><\/script>/g, '');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}).listen(5244, () => console.log('sushibox-preview en http://localhost:5244'));
