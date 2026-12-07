// La página pública de Ventra (tienda y turnos: firebase/tienda/index.html) con un comercio inventado y sin nube.
// servir(comercio) → { url, cerrar }. comercio = { slug, cfg, items?, ocupado?(fecha) }
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', 'tienda');

function stub({ slug, cfg, items = [], ocupado }) {
  return `<script>
(function(){
  var cfg=${JSON.stringify(cfg)}, items=${JSON.stringify(items)}, busy=${ocupado ? String(ocupado) : 'function(){return []}'}, slug=${JSON.stringify(slug)};
  function snap(d){ return {exists:!!d,data:function(){return d},ref:ref('ventra_stores/s1'),id:'s1'}; }
  function ref(p){ return {
    collection:function(c){ return col(p+'/'+c); },
    get:function(){ var d=null,m;
      if(p==='ventra_store_slugs/'+slug) d={storeId:'s1'};
      else if(p==='ventra_stores/s1') d=cfg;
      else if(p==='ventra_stores/s1/catalog/p0') d={items:items};
      else if((m=p.match(/agenda_busy[/]([0-9-]{10})$/))) d={items:busy(m[1])};
      return Promise.resolve(snap(d)); },
    set:function(){return Promise.resolve()}, update:function(){return Promise.resolve()}, onSnapshot:function(){return function(){}} }; }
  function col(p){ var q={ doc:function(id){return ref(p+'/'+(id||'x'))}, where:function(){return q}, limit:function(){return q}, orderBy:function(){return q},
    get:function(){return Promise.resolve({size:0,empty:true,docs:[]})}, add:function(){return Promise.resolve(ref(p+'/x'))}, onSnapshot:function(){return function(){}} }; return q; }
  var fs={ collection:function(c){return col(c)}, doc:function(p){return ref(p)} }, fn=function(){return fs};
  fn.FieldValue={serverTimestamp:function(){return new Date()},increment:function(n){return n}}; fn.Timestamp={now:function(){return {toMillis:function(){return Date.now()}}}};
  window.firebase={ initializeApp:function(){return {}}, firestore:fn, app:function(){return {}}, auth:function(){return {signInAnonymously:function(){return Promise.resolve()},onAuthStateChanged:function(){}}} };
  window.__PREVIEW_SLUG=slug;
})();
</script>`;
}

async function servir(comercio) {
  const srv = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const img = url.match(/^\/img\/([\w-]+)\.svg$/);
    if (img && comercio.imagenes && comercio.imagenes[img[1]]) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(comercio.imagenes[img[1]]); }
    const file = path.join(ROOT, url);
    if (url !== '/' && fs.existsSync(file) && fs.statSync(file).isFile()) { res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(file)); }
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
      .replace(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+firebase-app-compat\.js"><\/script>/, () => stub(comercio))
      .replace(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+"><\/script>/g, '')
      .replace(/<script src="\/navidad\.js[^>]*><\/script>/, '');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  return { url: `http://127.0.0.1:${port}/`, port, cerrar: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(r); }) };
}
module.exports = { servir };
