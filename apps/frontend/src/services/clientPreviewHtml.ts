/** Arma la página de la "Vista del cliente" (sin dependencias: se prueba con npm run test:vista-cliente). */
export type PreviewSection = 'tienda' | 'turnos';

/**
 * La página pública con el puente en lugar de Firebase. Si la página cambia y alguna pieza
 * no se encuentra, devuelve null (la vista previa avisa en vez de mostrar algo roto).
 */
export function buildPreviewHtml(raw: string, section: PreviewSection): string | null {
  let html = raw;
  const swap = (from: string | RegExp, to: string) => {
    const next = html.replace(from, to);
    if (next === html) throw new Error(`Vista del cliente: no se encontró ${String(from).slice(0, 60)}`);
    html = next;
  };
  try {
    swap(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+\/firebase-app-compat\.js"><\/script>\s*<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+\/firebase-firestore-compat\.js"><\/script>/,
      `<script>${PREVIEW_SHIM}</script><script>window.__PREVIEW_HASH=${JSON.stringify(section === 'turnos' ? '#turnos' : '')};</script>`);
    // La dirección del comercio la toma la página de window.__PREVIEW_SLUG (lo pone PREVIEW_SHIM): ver pathSlug()
    swap("location.hash==='#turnos'", "window.__PREVIEW_HASH==='#turnos'");
    // El salto a WhatsApp al terminar el pedido, con la condición que tenga la tienda
    swap(/if\((!viaApp[^\n;{}]*)\)\s*window\.location\.href\s*=\s*url;/, 'if($1) window.__previewWhatsApp(url);');
    // Imágenes propias de la página (logo de Ventra) desde el sitio real
    swap('<head>', '<head><base href="https://tienda.ventra.store/">');
    return html;
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** Reemplaza al SDK compat de Firebase dentro de la página: todo pasa por el puente del marco padre. */
const PREVIEW_SHIM = `(function(){
var P=parent.__ventraClientPreview;
window.__PREVIEW_SLUG=P.slug;
function snap(path,r){ return {id:path.split('/').pop(),exists:r!=null,ref:docRef(path),data:function(){ return r==null?undefined:JSON.parse(JSON.stringify(r)); }}; }
function docRef(path){ return {id:path.split('/').pop(),path:path,
  get:function(){ return P.get(path).then(function(j){ return snap(path,JSON.parse(j)); }); },
  collection:function(c){ return colRef(path+'/'+c); }}; }
function q(path,w,l){ return {
  where:function(f,o,v){ return q(path,w.concat([[f,o,v]]),l); },
  limit:function(n){ return q(path,w,n); },
  get:function(){ return P.list(path,w,l||0).then(function(j){ var docs=JSON.parse(j).map(function(x){ return snap(path+'/'+x.id,x.data); }); return {docs:docs,size:docs.length,empty:!docs.length,forEach:function(f){ docs.forEach(f); }}; }); }}; }
function colRef(path){ var r=q(path,[],0); r.doc=function(id){ return docRef(path+'/'+id); }; r.add=function(){ return P.add(path).then(function(id){ return docRef(path+'/'+id); }); }; return r; }
var fs=function(){ return {collection:colRef}; };
fs.FieldValue={serverTimestamp:function(){ return null; }};
window.firebase={initializeApp:function(){},firestore:fs};
var realFetch=window.fetch.bind(window);
window.fetch=function(u,o){
  if(String(u).indexOf('/agendaManage')>=0){ var mb=JSON.parse(o.body); return P.manage(JSON.stringify(mb)).then(function(j){ var r=JSON.parse(j); return new Response(JSON.stringify(r.body),{status:r.status,headers:{'Content-Type':'application/json'}}); }); }
  if(String(u).indexOf('/agendaBook')>=0) return P.book(o.body).then(function(j){ var r=JSON.parse(j); return new Response(JSON.stringify(r.body),{status:r.status,headers:{'Content-Type':'application/json'}}); });
  return realFetch(u,o);
};
document.addEventListener('click',function(e){
  var a=e.target&&e.target.closest?e.target.closest('a[href*="#turno="]'):null; if(!a) return;
  var m=a.getAttribute('href').match(/#turno=([A-Za-z0-9_]+)\\.([A-Za-z0-9]{4})/); if(!m||!window.openManage) return;
  e.preventDefault(); if(window.closeSheets) window.closeSheets(); setTimeout(function(){ window.openManage(m[1],m[2].toUpperCase()); },150);
},true);
window.__previewWhatsApp=function(){ if(window.toast) window.toast('Vista previa: el pedido no se envía de verdad'); };
})();`;
