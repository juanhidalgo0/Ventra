// Arma las páginas por rubro en firebase/web/rubros. Uso: node firebase/web-src/rubros/generar.js
// Cada carpeta de paginas/ es una página: pagina.js (textos y partes), estilo.css (color y motivo) y pieza.js (lo que se toca).
// Frena si falta un dato, un título es largo o está repetido, un precio no coincide, hay una frase prohibida
// o falta la dirección en firebase.json.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { pagina, PLANES, PRODUCTO, WEB, sinHtml } = require('./base');
const DIR = path.join(__dirname, 'paginas'), OUT = path.join(WEB, 'rubros');
const FB = path.join(WEB, '..');
const hash = (t) => crypto.createHash('md5').update(t).digest('hex').slice(0, 6);
const errores = [];
const exigir = (ok, msg) => { if (!ok) errores.push(msg); };

const fns = fs.readFileSync(path.join(FB, 'functions', 'index.js'), 'utf8');
for (const [id, [nombre, monto]] of Object.entries(PLANES)) {
  const m = fns.match(new RegExp('\\b' + id + ': \\{ name: "([^"]+)", amount: (\\d+)'));
  exigir(m && m[1] === nombre && +m[2] === monto, `El precio de ${nombre} no coincide con VENTRA_PLANS (${m ? m[2] : 'no está'})`);
}
const hosting = JSON.parse(fs.readFileSync(path.join(FB, 'firebase.json'), 'utf8')).hosting.find((h) => h.target === 'web');
const PROHIBIDO = [/pr[oó]ximamente/i, /muy pronto/i, /l[ií]der(es)? (en|del)/i, /revolucion/i, /n[uú]mero uno/i, /soluci[oó]n integral/i, /potenci[aá] tu/i, /lleva tu negocio/i, /\bmiles de\b/i, /lorem/i, /undefined|\[object/];
const PRECIOS_OK = new Set(Object.values(PLANES).map(([, n]) => n));

const css = fs.readFileSync(path.join(__dirname, 'rubros.css'), 'utf8'), jsComun = fs.readFileSync(path.join(__dirname, 'rubros.js'), 'utf8');
const salida = [], vistos = { titulo: {}, desc: {}, url: {} };
for (const id of fs.readdirSync(DIR).sort()) {
  const d = path.join(DIR, id);
  const arch = (f) => fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8') : '';
  if (!arch('pagina.js')) continue;
  const p = { id, ...require(path.join(d, 'pagina.js')) };
  for (const k of ['producto', 'url', 'nombre', 'rubro', 'titulo', 'desc', 'og', 'appDesc', 'ofertas', 'faq', 'dock', 'cuerpo']) exigir(p[k] && p[k].length !== 0, `${id}: falta ${k}`);
  exigir(PRODUCTO[p.producto] && p.url.startsWith(PRODUCTO[p.producto].madre[1] + '/'), `${id}: la dirección no cuelga de su página madre`);
  exigir(p.titulo.length <= 60, `${id}: título de ${p.titulo.length} letras (máximo 60)`);
  exigir(p.desc.length >= 90 && p.desc.length <= 155, `${id}: descripción de ${p.desc.length} letras (90 a 155)`);
  exigir(/^[a-z]{2,20}$/.test(p.rubro), `${id}: rubro del alta inválido`);
  exigir(/^[a-z-]{2,30}$/.test(id), `${id}: el nombre de la carpeta va como "desde" a /empezar (letras y guiones)`);
  exigir(p.faq.length >= 6 && p.faq.length <= 9, `${id}: ${p.faq.length} preguntas (6 a 9)`);
  for (const k of ['titulo', 'desc', 'url']) { exigir(!vistos[k][p[k]], `${id}: ${k} repetido con ${vistos[k][p[k]]}`); vistos[k][p[k]] = id; }
  const html = pagina(p, { css: arch('estilo.css'), js: arch('pieza.js'), vCss: hash(css), vJs: hash(jsComun) });
  const texto = sinHtml(html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' '));
  for (const re of PROHIBIDO) { const m = texto.match(re); exigir(!m, `${id}: dice "${m && m[0]}"`); }
  for (const m of texto.matchAll(/\$([\d.]+)(?=\s*(?:por mes|\/ mes))/g)) exigir(PRECIOS_OK.has(+m[1].replace(/\./g, '')), `${id}: "${m[0]} por mes" no es un precio de Ventra`);
  exigir((html.match(/<h1/g) || []).length === 1, `${id}: tiene que haber un solo H1`);
  for (const m of html.matchAll(/src="(\/rubros\/img\/[^"]+)"/g)) exigir(fs.existsSync(path.join(WEB, m[1])), `${id}: no está la imagen ${m[1]}`);
  exigir(fs.existsSync(path.join(WEB, 'og', id + '.jpg')), `${id}: falta la imagen para compartir web/og/${id}.jpg`);
  const i = hosting.rewrites.findIndex((r) => r.source === p.url && r.destination === `/rubros/${id}.html`), todo = hosting.rewrites.findIndex((r) => r.source === '**');
  exigir(i >= 0 && i < todo, `${id}: falta ${p.url} → /rubros/${id}.html en firebase.json, antes de "**"`);
  salida.push([id + '.html', html, `${p.url}  ${Math.round(html.length / 1024)} KB`]);
}
if (errores.length) { console.error('No se generó nada:\n - ' + errores.join('\n - ')); if (!process.argv.includes('--igual')) process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'rubros.css'), css); fs.writeFileSync(path.join(OUT, 'rubros.js'), jsComun);
for (const [f, html, log] of salida) { fs.writeFileSync(path.join(OUT, f), html); console.log(log); }
