// Saca las capturas reales que usan las páginas por rubro. Uso: node firebase/web-src/capturas/sacar.js [carpeta]
// Después, capturas/a-webp.py las achica y las deja en firebase/web/rubros/img.
const path = require('path');
const { navegador } = require('./cdp'), { servir } = require('./tienda'), C = require('./comercios');
const out = process.argv[2] || path.join(__dirname, 'png'), solo = process.argv[3];
const clic = (sel, i = 0) => `(function(){var e=document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if(!e) throw new Error('no está ${sel.replace(/'/g, '')}'); e.click(); return true})()`;
const bajar = (sel, resto = 8) => `(function(){var e=document.querySelector(${JSON.stringify(sel)}); if(!e) throw new Error('no está'); document.documentElement.style.scrollBehavior='auto'; window.scrollTo(0, e.getBoundingClientRect().top+scrollY-${resto}); return scrollY})()`;
// La página cree que es esa hora (así siempre sale "Abierto" y con los mismos días)
const reloj = (t, iso) => t.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(function(){var D=Date,off=D.parse(${JSON.stringify(iso)})-D.now();function F(){ if(!(this instanceof F)) return new D(D.now()+off).toString(); var a=arguments; return a.length?new (Function.prototype.bind.apply(D,[null].concat([].slice.call(a))))():new D(D.now()+off); } F.prototype=D.prototype; F.now=function(){return D.now()+off}; F.parse=D.parse; F.UTC=D.UTC; window.Date=F; })();` });
(async () => {
  const nav = await navegador();
  const abrir = async (c, iso) => { const s = await servir(c), t = await nav.abrir(); await reloj(t, iso); await t.ir(s.url + '?tienda=' + c.slug, 2800);
    await t.js("var st=document.createElement('style'); st.textContent='.topbar{display:none!important}#toast,.toast{display:none!important}'; document.head.appendChild(st); true");
    return { t, foto: (n) => t.foto(path.join(out, n + '.png')), fin: async () => { if (t.avisos.length) console.log(c.slug, t.avisos); await t.cerrar(); await s.cerrar(); } }; };
  try {
    // Los que dan turnos: su página, los horarios y los datos con la seña. [nombre, comercio, servicio, a quién (-1: hay uno solo), día, hora]
    for (const [n, c, iso, srv, quien, dia, hora, nota] of [['unas', C.unas, '2026-12-09T11:20:00-03:00', 1, -1, 1, 4, 'Quiero francesita en dos dedos'], ['tatuajes', C.tatuajes, '2026-12-09T12:20:00-03:00', 2, 1, 1, 3, 'Una golondrina en el antebrazo'], ['canchas', C.canchas, '2026-12-09T15:20:00-03:00', 0, -1, 1, 6, 'Somos los del trabajo'], ['lavadero', C.lavadero, '2026-12-14T09:20:00-03:00', 0, -1, 1, 2, 'Tiene pelos de perro atrás']]) {
      if (solo && !n.startsWith(solo)) continue;
      const { t, foto, fin } = await abrir(c, iso);
      await foto(n + '-1');
      await t.js(clic('[data-act="book-svc"]', srv)); await t.espera(900);
      // Canchas y lavadero: el vehículo y los extras
      if (n === 'lavadero') { await t.js(clic('[data-act="bk-car"]', 1)); await t.espera(900); await t.js(clic('[data-act="bk-extra"]', 0)); await t.espera(300); }
      if (n === 'canchas' || n === 'lavadero') { await t.js(clic('[data-act="bk-extras-ok"]')); await t.espera(1300); }
      if (quien >= 0) { await t.js(clic('[data-act="bk-pick-staff"]', quien)); await t.espera(1400); }
      await t.js(clic('[data-act="bk-day"]', dia)); await t.espera(1300); await foto(n + '-2');
      await t.js(clic('[data-act="bk-time"]', hora)); await t.espera(1300);
      await t.js("document.querySelector('#bName').value='Cami López';document.querySelector('#bPhone').value='11 2345 6789';document.querySelector('#bNote').value="+JSON.stringify(nota)+";document.querySelector('#bookSheet .sheet-body').scrollTop="+(n==='lavadero'?60:9999)+";true"); await t.espera(500); if(n==='lavadero') await t.js("document.querySelector('#bModel')&&(document.querySelector('#bModel').value='Amarok negra');document.querySelector('#bPlate')&&(document.querySelector('#bPlate').value='AF 102 XT');true"); await foto(n + '-3'); await fin();
    }
    if (solo && !'barberias comida'.includes(solo)) return;
    { const { t, foto, fin } = await abrir(C.barberia, '2026-12-10T11:20:00-03:00');
      await foto('barberias-1');
      await t.js(clic('[data-act="book-svc"]', 1)); await t.espera(900);
      await t.js(clic('[data-act="bk-pick-staff"]', 2)); await t.espera(1500);
      await t.js(clic('[data-act="bk-day"]', 2)).catch(() => {}); await t.espera(1200);
      await foto('barberias-2'); await fin(); }
    { const { t, foto, fin } = await abrir(C.comida, '2026-12-11T21:10:00-03:00');
      await foto('comida-1');
      await t.js(clic('[data-act="product"][data-id="h1"]')); await t.espera(1200); await foto('comida-2');
      await t.js("document.querySelectorAll('[data-act=\"close-sheets\"],[data-act=\"close\"]')[0]?.click(); true"); await t.espera(600);
      await t.js("setQty('p1',1); setQty('b1',2); setQty('e1',1); true"); await t.espera(500);
      await t.js("S.step='cart'; renderCartSheet(); openSheet('cartSheet'); true"); await t.espera(1200); await foto('comida-3'); await fin(); }
  } finally { await nav.cerrar(); }
})().catch((e) => { console.error(e); process.exit(1); });
