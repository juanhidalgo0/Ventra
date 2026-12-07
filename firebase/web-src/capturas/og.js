// La imagen para compartir de cada página por rubro (1200×630): la parte de arriba de la página, sin menú ni botones.
// Uso: node firebase/web-src/capturas/og.js <carpeta> y después: python -X utf8 firebase/web-src/capturas/og-jpg.py <carpeta>
const path = require('path'), fs = require('fs'); const { navegador } = require('./cdp'), { servidor } = require('../servidor');
const DIR = path.join(__dirname, '..', 'rubros', 'paginas');
const CSS = `.topbar,.mnav,.r-migas,.r-cta,.r-datos,.dock,main>*:not(.r-hero),footer,body>*:not(main){display:none!important}
html,body{background:#fff;overflow:hidden!important}.r .r-hero{padding:0!important;height:630px;overflow:hidden}.r-hero .shell{max-width:none;padding:0 0 0 64px;height:630px}.r-hero-in{grid-template-columns:600px 1fr;gap:56px;height:630px;align-items:center}
.r-hero h1{font-size:74px}.r-kw{font-size:22px}.r-lead{font-size:23px;margin-top:22px}.r-hero-in>div:last-child{top:24px}
.b-escena .a2{right:40px!important}
.og-m{display:flex;align-items:center;gap:14px;font-size:30px;font-weight:800;letter-spacing:-.03em;margin-top:36px}.og-m img{width:46px;height:46px;border-radius:12px}.og-m span{font-size:20px;font-weight:600;color:#4F5E58;letter-spacing:0}`;
(async () => {
  const out = process.argv[2], s = await servidor(), nav = await navegador();
  try { for (const id of fs.readdirSync(DIR)) {
    const p = require(path.join(DIR, id, 'pagina.js'));
    const t = await nav.abrir({ ancho: 1200, alto: 630, escala: 1, celular: false, quieto: true });
    await t.ir(`http://127.0.0.1:${s.puerto}/rubros/${id}.html`, 2200);
    await t.js(`var st=document.createElement('style');st.textContent=${JSON.stringify(CSS)};document.head.appendChild(st);document.querySelector('.r-lead').insertAdjacentHTML('afterend','<p class="og-m"><img src="/ventra-logo.png">Ventra<span>${p.dock[0].split('· ')[1]} · 7 días gratis</span></p>');document.querySelector('.r-lead').style.display='none';true`);
    await t.espera(600); await t.foto(path.join(out, id + '.png')); await t.cerrar();
  } } finally { await nav.cerrar(); s.cerrar(); }
})();
