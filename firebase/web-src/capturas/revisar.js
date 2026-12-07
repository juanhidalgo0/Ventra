// Saca la página entera en celular y computadora y avisa si algo se sale de costado o da error.
// Uso: node firebase/web-src/capturas/revisar.js <carpeta> <dirección> [anchos: 390,1280]
const path = require('path'); const { navegador } = require('./cdp'), { servidor } = require('../servidor');
(async () => {
  const [out, dir, anchos = '390,1280'] = process.argv.slice(2), url = '/' + dir; // la dirección va sin la barra de adelante (Git Bash la cambia)
  const s = await servidor(), nav = await navegador();
  try { for (const a of anchos.split(',').map(Number)) {
    const t = await nav.abrir({ ancho: a, alto: a < 700 ? 844 : 860, escala: a < 700 ? 1.5 : 1, celular: a < 800 });
    await t.ir(`http://127.0.0.1:${s.puerto}${url}`, 2500);
    const n = url.split('/').pop();
    await t.foto(path.join(out, `${n}-${a}-arriba.png`));
    const h = await t.entera(path.join(out, `${n}-${a}.png`));
    const ancho = await t.js(`(function(){var w=${a},r=[];document.querySelectorAll('main *').forEach(function(e){var b=e.getBoundingClientRect();if(b.width&&b.right>w+1&&!e.closest('.b-grilla-caja,.r-caps,.r-hero'))r.push((e.className&&e.className.baseVal===undefined?e.className:e.tagName)+' '+Math.round(b.right))});return 'scrollW '+document.documentElement.scrollWidth+' | '+r.slice(0,8).join(' ; ')})()`);
    const chica = await t.js(`(function(){var r={};document.querySelectorAll('main *').forEach(function(e){if(!e.children.length&&e.textContent.trim()){var f=parseFloat(getComputedStyle(e).fontSize);if(f<13)r[e.className||e.parentNode.className||e.tagName]=f}});return JSON.stringify(r)})()`);
    console.log(a, 'alto', h, ancho, chica, t.avisos); await t.cerrar();
  } } finally { await nav.cerrar(); s.cerrar(); }
})();
