// Vista previa de la agenda de Los Santos sin nube: la página de la tienda con la config de
// firebase/functions/scripts/demo-lossantos.js y las fotos de docs/lossantos-fotos.
// ?ocupado=1 simula turnos tomados; ?nodemo=1 la muestra como agenda real (sin cartel de muestra).
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/PC/Desktop/Kiosco/firebase/tienda';
const FOTOS = 'C:/Users/PC/Desktop/Kiosco/docs/lossantos-fotos';
const PORT = 5243;
const { buildCfg } = require('C:/Users/PC/Desktop/Kiosco/firebase/functions/scripts/demo-lossantos.js');

function stub(q) {
  const urls = {};
  for (const f of fs.readdirSync(FOTOS)) urls[f.replace(/\.jpg$/, '')] = `http://localhost:${PORT}/fotos/${f}`;
  const cfg = buildCfg(urls);
  if (q.get('nodemo')) { delete cfg.announcement; cfg.isDemo = false; }
  if (q.get('claro')) cfg.agenda.theme = '';
  // Estilo "Barbería" (firebase/tienda/barberia.js); ?sinestilo=1 la muestra con el diseño común
  if (!q.get('sinestilo')) {
    cfg.skin = 'barberia';
    cfg.barberia = { fotos: { corte: urls['work-03'], 'corte-barba': urls['work-10'], largo: urls['work-02'] } };
  }
  // Tarjeta de sellos de muestra (en la tienda real la prende el dueño desde la app); ?sinsellos=1 la apaga
  if (!q.get('sinsellos')) cfg.agenda.loyalty = { enabled: true, every: 5, percent: 50 };
  return `<script>
(function(){
  var cfg=${JSON.stringify(cfg)}, busyOn=${q.get('ocupado') ? 'true' : 'false'};
  // Turnos tomados de mentira: hoy y mañana casi todo con Ezequiel, algo con Bruno
  function busyFor(k){ if(!busyOn) return []; var out=[]; for(var t=570;t<1200;t+=45){ out.push({staffId:'ezequiel',s:t,e:t+45}); if(t%90===0) out.push({staffId:'bruno',s:t,e:t+45}); } return out; }
  function snap(data,id){ return {exists:!!data,data:function(){ return data; },ref:ref('x'),id:id||'s1'}; }
  function ref(p){ return {
    collection:function(c){ return col(p+'/'+c); },
    get:function(){ var d=null, m;
      if(p==='ventra_store_slugs/lossantos') d={storeId:'demo_lossantos'};
      else if(p==='ventra_stores/demo_lossantos') d=cfg;
      else if((m=p.match(/agenda_busy[/]([0-9-]{10})$/))) d={items:busyFor(m[1])};
      return Promise.resolve(snap(d)); },
    set:function(){ return Promise.resolve(); }, update:function(){ return Promise.resolve(); },
    onSnapshot:function(){ return function(){}; }
  }; }
  function col(p){ var q={ doc:function(id){ return ref(p+'/'+(id||'nuevo')); }, where:function(){ return q; }, limit:function(){ return q; }, orderBy:function(){ return q; },
    get:function(){ return Promise.resolve({size:0,empty:true,docs:[]}); }, add:function(){ return Promise.resolve(ref(p+'/x')); }, onSnapshot:function(){ return function(){}; } }; return q; }
  var fs={ collection:function(c){ return col(c); }, doc:function(p){ return ref(p); } };
  var fn=function(){ return fs; }; fn.FieldValue={serverTimestamp:function(){ return new Date(); },increment:function(n){ return n; }}; fn.Timestamp={now:function(){ return {toMillis:function(){ return Date.now(); }}; }};
  window.firebase={ initializeApp:function(){ return {}; }, firestore:fn, app:function(){ return {}; }, auth:function(){ return {signInAnonymously:function(){ return Promise.resolve(); },onAuthStateChanged:function(){}}; } };
  window.__PREVIEW_SLUG='lossantos';
})();
</script>`;
}

http.createServer((req, res) => {
  const [p, qs] = req.url.split('?');
  const url = decodeURIComponent(p);
  if (url.startsWith('/fotos/')) {
    const f = path.join(FOTOS, path.basename(url));
    if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(fs.readFileSync(f)); }
  }
  const file = path.join(ROOT, url);
  if (url !== '/' && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.png') ? 'image/png' : 'application/octet-stream' });
    return res.end(fs.readFileSync(file));
  }
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  html = html.replace(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+firebase-app-compat\.js"><\/script>/, () => stub(new URLSearchParams(qs || '')))
             .replace(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+"><\/script>/g, '');
  // ?limpio=1: sin el modo navidad (para capturas de la guía)
  if (new URLSearchParams(qs || '').get('limpio')) html = html.replace(/<script src="\/navidad\.js[^>]*><\/script>/, '');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}).listen(PORT, () => console.log('agenda Los Santos en http://localhost:' + PORT));
