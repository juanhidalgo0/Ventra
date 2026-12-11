// Partes comunes de las páginas por rubro. La barra, el menú y el pie salen de web/turnos.html:
// si cambian ahí, se vuelve a correr generar.js y cambian en todas.
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', 'web');
const leer = (f) => fs.readFileSync(path.join(WEB, f), 'utf8').replace(/\r\n/g, '\n');
const madre = leer('turnos.html');
const entre = (a, b) => { const i = madre.indexOf(a), j = madre.indexOf(b, i); if (i < 0 || j < 0) throw new Error('turnos.html cambió: no encuentro ' + a); return madre.slice(i, j + b.length); };

const PRODUCTO = {
  agenda: { madre: ['Agenda de turnos', '/turnos'], need: 'turnos', demo: 'https://ventra.store/demo/?plan=agenda', planes: 'Ventra Agenda', cat: 'Agenda de turnos online', so: 'Web, Android, iOS' },
  full: { madre: ['Sistema de ventas', '/sistema-de-ventas'], need: 'local', demo: 'https://ventra.store/demo/', planes: 'Ventra Full', cat: 'Sistema de ventas y stock', so: 'Windows, Web, Android, iOS' },
  tienda: { madre: ['Tienda online', '/tienda-online'], need: 'online', demo: 'https://ventra.store/demo/', planes: 'Ventra Tienda', cat: 'Tienda online con pedidos por WhatsApp', so: 'Web, Android, iOS' },
};
// Los precios se comparan con VENTRA_PLANS (functions/index.js) al generar
const PLANES = { agenda: ['Ventra Agenda', 9900], agenda_pro: ['Ventra Agenda Pro', 19900], tienda: ['Ventra Tienda', 9900], full: ['Ventra Full', 24900] };
const pesos = (n) => '$' + String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const sinHtml = (t) => String(t).replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const flecha = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const tilde = '<span class="ck"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></span>';

const ayudas = (p) => {
  const P = PRODUCTO[p.producto];
  const empezar = (track, texto = 'Probalo 7 días gratis', clase = 'btn') => `<a href="/empezar?need=${P.need}" data-start data-track="${track}" class="${clase}">${texto} ${flecha}</a>`;
  const demo = (texto = 'Ver la demo') => `<a href="${P.demo}" target="_blank" rel="noopener" data-track="demo" class="btn btn-ghost">${texto}</a>`;
  return {
    P, empezar, demo, pesos, esc,
    fono: (img, alt, { urgente, clase = '' } = {}) => `<div class="r-fono ${clase}"><img src="/rubros/img/${img}.webp" width="560" height="1154" alt="${esc(alt)}" ${urgente ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></div>`,
    aviso: (t, s, clase = '') => `<div class="r-aviso ${clase}"><img src="/ventra-icon-192.png" alt="" width="38" height="38"><b>${t}</b><span>${s}</span></div>`,
    hero: ({ kw, gancho, lead, datos, escena }) => `<section class="r-hero">
  <div class="shell">
    <nav class="r-migas" aria-label="Estás en"><a href="/">Ventra</a><span aria-hidden="true">/</span><a href="${P.madre[1]}">${P.madre[0]}</a><span aria-hidden="true">/</span>${p.nombre}</nav>
    <div class="r-hero-in">
      <div>
        <h1><span class="r-kw">${kw}</span> ${gancho}</h1>
        <p class="r-lead">${lead}</p>
        <div class="r-cta">${empezar('start_hero')}${demo()}</div>
        <ul class="r-datos">${datos.map(([b, s]) => `<li><b>${b}</b><span>${s}</span></li>`).join('')}</ul>
      </div>
      ${escena}
    </div>
  </div>
</section>`,
    tras: (texto) => `<div class="r-tras rv">${empezar('start_pieza')}<span>${texto}</span></div>`,
    campo: (id, label, min, max, step, value) => `<div class="field"><label for="${id}">${label} <output id="${id}Out" for="${id}"></output></label><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"></div>`,
    caps: (l) => `<div class="r-caps">${l.map(([img, alt, t, s]) => `<figure class="rv">${ayudas(p).fono(img, alt)}<figcaption><b>${t}</b>${s}</figcaption></figure>`).join('')}</div>`,
    pasos: (l) => `<ol class="r-pasos rv">${l.map(([i, h, t, lista]) => `<li><i>${i}</i><h3>${h}</h3><p>${t}</p>${lista ? `<div class="r-lista">${lista.map((x) => `<span>${x}</span>`).join('')}</div>` : ''}</li>`).join('')}</ol>`,
    // "¿Cuántos son?": el equipo sube y el precio no. textos: uno por cantidad
    equipo: ({ titulo, unidad, max, icono, textos, desde = 1 }) => `<section class="r-eqs">
  <div class="shell r-eq rv" data-equipo data-max="${max}" data-textos="${esc(JSON.stringify(textos))}">
    <div><h2 class="r-h2">${titulo}</h2><div class="r-eq-n"><div class="r-mm"><button type="button" data-d="-1" aria-label="Menos ${unidad[1]}">−</button><output aria-live="polite">${desde}</output><button type="button" data-d="1" aria-label="Más ${unidad[1]}">+</button></div><p class="r-eq-p"><b>$9.900</b> por mes</p></div></div>
    <div class="r-eq-d"><div class="r-eq-ic" aria-hidden="true">${Array.from({ length: max }, (_, i) => `<i${i < desde ? ' class="on"' : ''}>${icono(i)}</i>`).join('')}</div><p aria-live="polite">${textos[desde - 1]}</p></div>
  </div>
</section>`,
    // El recomendado va primero
    precio: ({ titulo, bajada, planes, alt }) => `<section id="plan">
  <div class="shell">
    <div class="r-cab rv"><h2>${titulo}</h2><p>${bajada}</p></div>
    <div class="plans">${planes.map((x, i) => { const [n, m] = PLANES[x.id]; return `
      <div class="plan-box ${i ? 'lado' : 'featured'} rv">${i ? '' : `<span class="badge">${x.badge}</span>`}
        <div class="pname">${n}</div><div class="pfor">${x.para}</div>
        <div class="price"><span class="amt">${pesos(m)}</span><span class="per">/ mes</span></div>
        <div class="perday"><b>7 días gratis, sin tarjeta</b> · después mes a mes</div>
        <ul>${x.trae.map((t) => `<li>${tilde}<span>${t}</span></li>`).join('')}</ul>
        <button type="button" class="btn ${i ? 'btn-ghost ' : ''}btn-block plan-btn" data-plan="${x.id}" aria-label="Probar ${n} 7 días gratis">Probalo 7 días gratis</button>
      </div>`; }).join('')}
    </div>
    <p class="r-fino">Sin permanencia: lo das de baja con un botón desde Mi cuenta. ${alt || ''}</p>
  </div>
</section>`,
    preguntas: (titulo) => `<section id="preguntas" style="padding-top:0">
  <div class="shell r-preg">
    <h2 class="r-h2 rv">${titulo}</h2>
    <div class="faq rv">${p.faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('\n')}</div>
  </div>
</section>`,
    cierre: ({ titulo, bajada, ventri, colega, texto, vecinos }) => `<section class="final dark">
  <div class="shell">
    <h2>${titulo}</h2>
    <p>${bajada}</p>
    <div data-ventri="picara" data-gesto="saluda" data-pos="final" data-dice="${esc(ventri)}"></div>
    <div class="hero-cta">${empezar('start_final', 'Probalo 7 días gratis', 'btn btn-cream')}${demo()}</div>
    <p class="share">${colega} <a id="shareLink" href="${p.url}" data-url="${p.url}" data-texto="${esc(texto)}" target="_blank" rel="noopener">Pasale esta página por WhatsApp</a></p>
  </div>
</section>
<section class="r-vec"><div class="shell"><b>También te puede servir</b>${vecinos.map(([t, u]) => `<a href="${u}">${t}</a>`).join('')}</div></section>`,
  };
};

function datosEstructurados(p) {
  const P = PRODUCTO[p.producto], u = 'https://ventra.store' + p.url, app = PLANES[p.ofertas[0]][0];
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': 'https://ventra.store/#org', name: 'Ventra', url: 'https://ventra.store/', logo: 'https://ventra.store/ventra-logo.png' },
    { '@type': 'WebPage', '@id': u + '#page', url: u, name: p.titulo, description: p.desc, inLanguage: 'es-AR', isPartOf: { '@type': 'WebSite', name: 'Ventra', url: 'https://ventra.store/' }, about: { '@id': u + '#app' }, breadcrumb: { '@id': u + '#breadcrumb' } },
    { '@type': 'BreadcrumbList', '@id': u + '#breadcrumb', itemListElement: [['Ventra', 'https://ventra.store/'], [P.madre[0], 'https://ventra.store' + P.madre[1]], [p.nombre, u]].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) },
    { '@type': 'SoftwareApplication', '@id': u + '#app', name: app, url: u, applicationCategory: 'BusinessApplication', applicationSubCategory: P.cat, operatingSystem: P.so, inLanguage: 'es-AR', description: p.appDesc, image: `https://ventra.store/og/${p.id}.jpg`, publisher: { '@id': 'https://ventra.store/#org' },
      offers: p.ofertas.map((o) => ({ '@type': 'Offer', name: PLANES[o][0], price: String(PLANES[o][1]), priceCurrency: 'ARS', url: u + '#plan', availability: 'https://schema.org/InStock' })) },
    { '@type': 'FAQPage', '@id': u + '#faq', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: sinHtml(q), acceptedAnswer: { '@type': 'Answer', text: sinHtml(a) } })) },
  ] };
}

function pagina(p, { css, js, vCss, vJs }) {
  const P = PRODUCTO[p.producto], u = 'https://ventra.store' + p.url, img = `https://ventra.store/og/${p.id}.jpg`;
  const barra = entre('<header class="topbar"', '</header>').replace('/empezar?need=turnos', '/empezar?need=' + P.need);
  const menu = entre('<nav class="mnav"', '</nav>').replace('href="https://ventra.store/demo/"', `href="${P.demo}"`);
  const pie = entre('<footer>', '</footer>');
  const guiones = entre('<script src="/landing.js', '</body>').replace('</body>', '').trim();
  const h = ayudas(p);
  return `<!doctype html>
<!-- Se arma con: node firebase/web-src/rubros/generar.js (no editar a mano) -->
<html lang="es-AR" data-rubro="${p.rubro}" data-page="${p.id}">
<head>
<meta charset="utf-8">
<script>document.documentElement.classList.add("js")</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.titulo)}</title>
<meta name="description" content="${esc(p.desc)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#08362A">
<link rel="canonical" href="${u}">
<link rel="alternate" hreflang="es-AR" href="${u}">
<link rel="alternate" hreflang="x-default" href="${u}">
<meta property="og:site_name" content="Ventra">
<meta property="og:title" content="${esc(p.og[0])}">
<meta property="og:description" content="${esc(p.og[1])}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="${u}">
<meta property="og:type" content="website">
<meta property="og:locale" content="es_AR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(p.og[0])}">
<meta name="twitter:description" content="${esc(p.og[1])}">
<meta name="twitter:image" content="${img}">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/ventra-icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
${entre('<link rel="preconnect" href="https://fonts.googleapis.com">', 'rel="stylesheet">')}
<script type="application/ld+json">${JSON.stringify(datosEstructurados(p)).replace(/</g, '\\u003c')}</script>
${entre('<link rel="stylesheet" href="/landing.css', '>')}
${entre('<link rel="stylesheet" href="/estilo.css', '>')}
<link rel="stylesheet" href="/rubros/rubros.css?v=${vCss}">
<style>
${css.trim()}
</style>
${entre("<script>try{if(localStorage.getItem('ventra_cliente')", '</script>')}
${entre('<script src="/medicion.js', '</script>')}
</head>
<body class="r">

${barra}
${menu}

<main>
${p.cuerpo(h).trim()}
</main>

${pie}

<div class="dock" id="dock">
  <span><b>${p.dock[0]}</b><small>${p.dock[1]}</small></span>
  <a href="/empezar?need=${P.need}" data-start data-track="start_dock" class="btn btn-cream btn-sm">Empezar</a>
</div>

<script src="/rubros/rubros.js?v=${vJs}"></script>
<script>
${js.trim()}
</script>
${guiones}
</body>
</html>
`;
}
module.exports = { pagina, PLANES, PRODUCTO, WEB, sinHtml };
