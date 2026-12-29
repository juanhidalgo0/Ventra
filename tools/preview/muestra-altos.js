// Arma la muestra pública del diseño nuevo de Altos Tacos en la carpeta indicada (después se sube a un canal de
// prueba de Firebase Hosting: un link aparte, no toca ventra.store). Lee su tienda real, pero los pedidos no se envían.
// Uso: node tools/preview/muestra-altos.js <carpeta>
//      cd <carpeta> && firebase hosting:channel:deploy altos-tacos-nuevo --expires 30d --project ventra-9cba5 --no-authorized-domains
const fs = require('fs'), path = require('path');
const T = path.join(__dirname, '../../firebase/tienda'), out = path.resolve(process.argv[2]), pub = path.join(out, 'public');
fs.mkdirSync(pub, { recursive: true });
let h = fs.readFileSync(path.join(T, 'index.html'), 'utf8');
const rep = (a, b) => { if (h.split(a).length !== 2) throw new Error('No encontré (una sola vez): ' + a); h = h.replace(a, () => b); };
rep('var db = firebase.firestore();', `var db = firebase.firestore();
  window.__PREVIEW_SLUG='altos-tacos';
  firebase.firestore.CollectionReference.prototype.add=function(){ return Promise.reject(new Error('muestra')); };
  ['set','update','delete'].forEach(function(m){ firebase.firestore.DocumentReference.prototype[m]=function(){ return Promise.reject(new Error('muestra')); }; });`);
rep('var cfg=doc.data();', `var cfg=Object.assign(doc.data(),{skin:'taqueria'}); cfg.announcement='Muestra del diseño nuevo: los pedidos no se envían';`);
rep('async function sendOrder(btn){', `async function sendOrder(btn){ toast('Es una muestra: el pedido no se envía'); return;`);
h = h.replace(/<head>/i, '<head><meta name="robots" content="noindex">');
fs.writeFileSync(path.join(pub, 'index.html'), h);
for (const f of ['taqueria.js', 'navidad.js', 'ventra-logo.png']) fs.copyFileSync(path.join(T, f), path.join(pub, f));
fs.writeFileSync(path.join(out, 'firebase.json'), JSON.stringify({ hosting: { site: 'ventra-9cba5-tienda', public: 'public',
  headers: [{ source: '**', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'X-Robots-Tag', value: 'noindex' }] }],
  rewrites: [{ source: '**', destination: '/index.html' }] } }, null, 2));
console.log('Muestra armada en ' + out);
