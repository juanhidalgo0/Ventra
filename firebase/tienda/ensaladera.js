/* Estilo "La ensaladera" (cfg.skin = 'ensaladera'): casas de ensaladas y bowls. Lo carga index.html solo en esas tiendas;
   si este archivo no llega a bajar, la tienda se ve con el diseño común.
   cfg.ensaladera = {line1, line2, sub, cta, hero:[cut], productId, sandwichId, cuts:[{src,cut}]}
     productId: el producto "Armá tu ensalada" (con agregados): su ficha muestra un bowl que se llena con lo que se elige
     sandwichId: el producto "Armá tu sándwich" (con agregados): su ficha muestra un sándwich que se apila
     Prender/apagar (lo hace el comercio desde el panel → Extras y agregados → "Se ofrece en la tienda"):
     un armador está prendido si su producto está en la tienda y tiene al menos un grupo de ingredientes propio (asignado a
     ese producto, no a toda la categoría) que se ofrece. Apagado, el producto no se muestra y la portada se acomoda sola
     cuts: foto del producto → la misma foto recortada (PNG/WebP sin fondo). Si el comercio cambia la foto, deja de aplicarse sola */
(function(){
  var E=function(){ return (S.cfg&&S.cfg.ensaladera)||{}; };

  /* ───────── estilos ───────── */
  var css=document.createElement('style');
  css.textContent=`
  body.sk-ens{--brand:#3D8A4C;--lima:#fff;--suave:#E2EFD3;--brand-soft:#E2EFD3;--brand-soft-2:#CFE3BA;--brand-ink:#2C6B3A;--bg:#FBF8F1;--line:#ECE6D6;--line-2:#F1ECDF;--ink:#22352A;--ink-2:#5C6A5A;--ink-3:#8C9587;background:var(--bg)}
  html:has(body.sk-ens){background:#FBF8F1}
  .sk-ens .display,.sk-ens .price,.sk-ens .pd-price,.sk-ens .card-name,.sk-ens .btn,.sk-ens .cartbar button{font-family:'Bricolage Grotesque','Plus Jakarta Sans',sans-serif}
  .sk-ens.carta .announce{background:var(--suave);color:var(--brand-ink)}
  .sk-ens .topbar{background:rgba(251,248,241,.94);color:var(--ink)}
  .sk-ens .topbar.scrolled{border-bottom-color:var(--line)}
  .sk-ens .topbar .icon-btn{background:#fff;border-color:var(--line);color:var(--ink)}
  .sk-ens .badge{background:var(--brand);color:#fff;border-color:#fff}
  .sk-ens .tb-logo{border-radius:50%;background:#fff}

  /* Portada: tres bowls sobre manchas de color, fondo claro */
  body.sk-ens.carta:not(.bookonly) .hero-cover{height:auto;max-width:none;border-radius:0;aspect-ratio:auto;overflow:hidden;background:linear-gradient(180deg,#FBF8F1,#F1F5E6)}
  body.sk-ens.carta:not(.bookonly) .hero-cover::after{display:none}
  .en-hero{position:relative;max-width:1288px;margin:0 auto;padding:26px 20px 44px;display:flex;flex-direction:column;color:var(--ink)}
  .en-txt{display:contents}
  .en-tit{margin:0;font:800 clamp(44px,13vw,56px)/.95 'Bricolage Grotesque',sans-serif;letter-spacing:-.045em;color:var(--ink)}
  .en-tit em{display:block;font-style:normal;color:var(--brand)}
  .en-sub{margin:10px 0 0;font:500 15.5px/1.4 'Inter',sans-serif;color:var(--ink-2);max-width:32ch}
  .en-plato{position:relative;height:248px;margin:8px -20px 0}
  .en-mancha{position:absolute;border-radius:50%}
  .en-mancha:nth-child(1){width:230px;height:230px;left:50%;top:14px;translate:-50% 0;background:#F9DCCB}
  .en-mancha:nth-child(2){width:150px;height:150px;left:-30px;top:76px;background:#F6E7B4}
  .en-mancha:nth-child(3){width:150px;height:150px;right:-30px;top:76px;background:#D6E9C6}
  .en-b{position:absolute;margin:0;filter:drop-shadow(0 16px 14px rgba(70,80,40,.22));animation:en-in .8s cubic-bezier(.2,1.2,.3,1) both}
  .en-b img{display:block;width:100%;height:auto;cursor:pointer;transition:transform .35s cubic-bezier(.2,1.4,.4,1)}
  .en-b:hover img{transform:rotate(-6deg) scale(1.03)}
  .en-b.b1{width:min(60vw,244px);left:50%;top:30px;margin-left:min(-30vw,-122px);z-index:2;animation-delay:.05s}
  .en-b.b2{width:min(40vw,168px);left:-7%;top:100px;rotate:-9deg;animation-delay:.2s}
  .en-b.b3{width:min(40vw,168px);right:-7%;top:100px;rotate:9deg;animation-delay:.32s}
  @keyframes en-in{from{transform:translateY(40px) scale(.85);opacity:0}to{transform:none;opacity:1}}
  .en-chip{position:absolute;z-index:3;padding:7px 13px;border-radius:99px;font:700 13px 'Inter',sans-serif;background:#fff;color:var(--ink);box-shadow:0 6px 16px rgba(70,80,40,.16);animation:en-pop .5s cubic-bezier(.2,1.6,.4,1) both,en-flota 5s ease-in-out 1.6s infinite alternate}
  @keyframes en-pop{from{scale:0}to{scale:1}}
  @keyframes en-flota{to{translate:0 -6px}}
  .en-chip.c1{left:16px;top:22px;rotate:-5deg;animation-delay:.7s,1.6s}
  .en-chip.c2{right:18px;top:40px;rotate:5deg;animation-delay:.85s,2.2s}
  .en-chip.c3{left:50%;bottom:-2px;translate:-50% 0;rotate:-2deg;animation-delay:1s,1.9s}
  .en-cta{order:3;margin-top:22px;height:56px;border-radius:99px;background:var(--brand);color:#fff;font:800 17px 'Bricolage Grotesque',sans-serif;letter-spacing:-.01em;box-shadow:0 12px 24px -10px rgba(45,107,58,.6);transition:transform .15s,background .15s}
  .en-cta:hover{background:var(--brand-ink)}
  .en-armas{order:3;display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:22px}
  .en-arma{display:flex;align-items:center;gap:8px;padding:10px 10px 10px 8px;border-radius:22px;color:#fff;text-align:left;box-shadow:0 12px 22px -12px rgba(45,80,40,.7);transition:transform .15s,filter .15s}
  .en-arma.ens{background:var(--brand)}
  .en-arma.san{background:#D9773F;box-shadow:0 12px 22px -12px rgba(160,80,30,.7)}
  .en-arma:hover{filter:brightness(1.06)}.en-arma:active{transform:scale(.97)}
  .en-arma svg{width:46px;height:46px;flex:none;background:rgba(255,255,255,.92);border-radius:16px;padding:3px}
  .en-arma span{display:flex;flex-direction:column;line-height:1.05;min-width:0}
  .en-arma small{font:600 12px 'Inter',sans-serif;opacity:.9}
  .en-arma b{font:800 19px 'Bricolage Grotesque',sans-serif;letter-spacing:-.02em}
  .en-arma em{font:600 12.5px 'Inter',sans-serif;font-style:normal;opacity:.92;margin-top:2px}
  /* Su tarjeta en la lista también se destaca */
  .sk-ens.carta .card.vc.en-armable{box-shadow:0 0 0 2.5px #D9773F}
  .en-armable .card-img::before{content:'Armalo a tu gusto';position:absolute;left:8px;top:8px;z-index:2;padding:4px 9px;border-radius:99px;background:#D9773F;color:#fff;font:700 11.5px 'Inter',sans-serif}
  .en-armable .card-img{position:relative}
  .en-cta:active{transform:scale(.97)}
  body.sk-ens.carta:not(.bookonly) .hero>.wrap{padding:0;max-width:none;background:var(--bg)}
  body.sk-ens.carta:not(.bookonly) .hero-card{display:block;margin:-22px 0 0;padding:22px 16px 0;border-radius:30px 30px 0 0;background:var(--bg);box-shadow:none}
  .sk-ens .hero-logo,.sk-ens .hero-card .nv-gorro,.sk-ens .hero-desc{display:none!important}
  .sk-ens .hero-name{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  body.sk-ens.carta:not(.bookonly) .hero-meta{margin-top:0}
  .sk-ens .hero-meta .chip{background:#fff;border:1px solid var(--line)}
  .sk-ens .hero-meta .chip.open{background:var(--brand-soft);border-color:transparent;color:var(--brand)}
  .sk-ens .hero-meta:has(.en-reloj) .chip.open{display:none}
  body.sk-ens:not(.bookonly) .hero-meta{flex-wrap:wrap;overflow:visible}
  .en-reloj{display:inline-flex;align-items:center;gap:6px;background:#FDE3D9!important;border-color:transparent!important;color:#B4472B!important}
  .sk-ens .hero-actions{margin-top:12px}

  /* Categorías: los bowls sueltos, sin aro */
  .sk-ens .cc-title{display:none}
  .sk-ens .cc-sec .cc-kicker{margin:0 0 4px;text-align:left;font:800 27px 'Bricolage Grotesque',sans-serif;letter-spacing:-.035em;color:var(--brand)}
  body.sk-ens.carta:not(.bookonly) .section h2{font-size:27px;letter-spacing:-.035em;color:var(--brand)}
  .sk-ens .cc{width:92px}
  .sk-ens .cc-pic{width:80px;height:80px;box-shadow:none;background:#DDE9BC}
  .sk-ens .cc:nth-of-type(4n+2) .cc-pic{background:#F6CDBD}.sk-ens .cc:nth-of-type(4n+3) .cc-pic{background:#F5E2A2}.sk-ens .cc:nth-of-type(4n) .cc-pic{background:#C4E0CB}
  .sk-ens .cc-pic.cut{overflow:visible}
  .sk-ens .cc-pic.cut img{width:112%;height:auto;max-width:none;object-fit:contain;filter:drop-shadow(0 6px 6px rgba(30,64,39,.3))}
  .sk-ens .cat{border-color:transparent;background:#fff}
  .sk-ens .cat.on{background:var(--brand);border-color:var(--brand);color:#fff}
  .sk-ens .shop .cat{background:none}.sk-ens .shop .cat.on{background:var(--brand);color:#fff}
  .sk-ens .search input{border-radius:99px}

  /* Tarjetas: color lleno y el bowl asomando por arriba */
  .sk-ens .card.vc{border:0;border-radius:26px;background:#DDE9BC;overflow:hidden}
  .sk-ens .card.vc:nth-of-type(4n+2){background:#F6CDBD}.sk-ens .card.vc:nth-of-type(4n+3){background:#F5E2A2}.sk-ens .card.vc:nth-of-type(4n){background:#C4E0CB}
  .sk-ens .card.vc.cut{overflow:visible;margin-top:46px}
  .sk-ens .vc-row:has(.cut){padding-top:4px}
  .sk-ens.carta .card.vc.cut .card-img{aspect-ratio:auto;height:78px;overflow:visible;background:none;align-items:flex-end}
  .sk-ens.carta .card.vc.cut .card-img img{width:98%;height:auto;max-width:none;object-fit:contain;filter:drop-shadow(0 10px 9px rgba(30,64,39,.32));transition:transform .35s cubic-bezier(.2,1.4,.4,1)}
  .sk-ens.carta .card.vc.cut:hover .card-img img{transform:rotate(-8deg) scale(1.04)}
  .sk-ens.carta .card.vc .card-body{padding:12px 13px 13px}
  .sk-ens.carta .card.vc .card-name{font-size:17px;font-weight:700;letter-spacing:-.02em;line-height:1.1}
  .sk-ens .card.vc .card-desc{color:#1B2A1Ccc}
  .sk-ens .price{font-size:19px;letter-spacing:-.03em}
  .sk-ens.carta .card.vc .fc-btn .add,.sk-ens.carta .card.vc .fc-btn .stepper{border-radius:99px;background:var(--brand);color:var(--lima)}
  .sk-ens.carta .card.vc .fc-btn .add .cnt{background:#fff;color:var(--brand);border-color:var(--brand)}
  .sk-ens .btn-brand,.sk-ens .cartbar button{color:var(--lima);border-radius:99px}
  .sk-ens .cb-total{background:#fff;color:var(--brand)}
  .sk-ens .carta-best .vc-top{display:none}
  .sk-ens.carta .grid > .card.vc:only-child:not(.noimg):not(.cut) .card-img{border-radius:26px 0 0 26px;overflow:hidden}
  .sk-ens .pd-img:has(img.cutimg){background:#DDE9BC;border:0;overflow:visible;aspect-ratio:1.5}
  .sk-ens .pd-img img.cutimg{object-fit:contain;padding:10px;filter:drop-shadow(0 16px 14px rgba(30,64,39,.35))}
  .sk-ens .pd-img:not(:has(img.cutimg)) img{object-fit:cover;padding:0}
  .sk-ens .sheet{background:#FBF9F0}
  .sk-ens .side-cart{border-radius:26px}

  /* El bowl que se llena */
  .sheet:has(.en-armar) .sheet-head{position:absolute;right:0;top:4px;z-index:6}
  .sheet:has(.en-armar) .grab{position:absolute;left:50%;translate:-50% 0;z-index:6}
  .sheet:has(.en-armar) .sheet-body{padding-top:0}
  .en-armar{position:sticky;top:0;z-index:4;margin:0 -18px;padding:14px 0 10px;background:radial-gradient(110% 120% at 50% 40%,#F1F7E8,#DCEBCB 80%);color:var(--ink);border-radius:26px 26px 22px 22px}
  .en-armar svg.en-svg{display:block;width:min(78%,300px);margin:0 auto;overflow:visible;filter:drop-shadow(0 14px 12px rgba(70,80,40,.25))}
  .en-sand .en-svg{margin-top:-8px}
  .en-tapa{transition:transform .45s cubic-bezier(.3,1.3,.45,1)}
  .en-sand .en-hint{top:44%}
  .en-hint{position:absolute;left:0;right:0;top:27%;text-align:center;font:700 16px 'Bricolage Grotesque',sans-serif;color:#7A5A33;pointer-events:none}
  .en-pasos{display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px 0;justify-content:center}
  .en-pasos button{flex:none;padding:6px 11px;border:2px solid transparent;border-radius:99px;transition:background .2s,border-color .2s;background:rgba(255,255,255,.8);font:600 12.5px 'Inter';color:var(--ink);display:flex;align-items:center;gap:5px}
  .en-pasos button.ok{background:var(--brand);color:#fff}
  .en-pasos button.on{border-color:var(--brand);background:#fff;color:var(--brand)}
  .en-pasos button.ok.on{background:var(--brand);color:#fff;box-shadow:0 0 0 2px #fff inset}
  .en-pasos svg.i{width:13px;height:13px;stroke-width:3.2}
  .en-cae{animation:en-cae .55s cubic-bezier(.3,1.25,.45,1) both}
  @keyframes en-cae{0%{transform:translateY(-190px);opacity:0}25%{opacity:1}100%{transform:none}}
  .en-salsa{stroke-dasharray:900;animation:en-salsa 1s ease-out both}
  @keyframes en-salsa{from{stroke-dashoffset:900}to{stroke-dashoffset:0}}
  .sheet:has(.en-armar) .opt-title{font:800 19px 'Bricolage Grotesque',sans-serif;letter-spacing:-.02em;text-transform:none;color:var(--brand);margin-top:20px;scroll-margin-top:270px}
  .sheet:has(.en-armar) .opts{grid-template-columns:repeat(2,minmax(0,1fr));margin-top:10px}
  .sheet:has(.en-armar) .opt-row{padding:9px 12px;min-height:50px;gap:8px;border-radius:16px;flex-wrap:nowrap}
  .sheet:has(.en-armar) .opt-row .p.free,.sheet:has(.en-armar) .opt-row .rad,.sheet:has(.en-armar) .opt-row .chk{display:none}
  .sheet:has(.en-armar) .opt-row b{font-size:14px;line-height:1.15;font-weight:600}
  .sheet:has(.en-armar) .opt-row span.p.extra{font-size:12px;white-space:nowrap}
  .sheet:has(.en-armar) .opt-row.on{background:var(--brand);border-color:var(--brand);color:#fff}
  .sheet:has(.en-armar) .opt-row.on span.p.extra{color:#fff}
  .en-mini{width:30px;height:30px;flex:none;overflow:visible}

  @media(min-width:760px){
    .en-hero{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);align-items:center;padding:40px 40px 64px;min-height:440px}
    .en-txt{display:block}
    .en-tit{font-size:clamp(64px,7.4vw,100px)}
    .en-sub{font-size:18px;margin-top:16px}
    .en-armas{display:inline-grid;grid-template-columns:repeat(2,230px);margin-top:28px}
    .en-arma{padding:12px 14px 12px 10px}.en-arma b{font-size:22px}
    .en-cta{display:inline-block;margin-top:28px;padding:0 34px;height:58px;font-size:19px}
    .en-plato{height:400px;margin:0}
    .en-mancha:nth-child(1){width:380px;height:380px;top:6px}
    .en-mancha:nth-child(2){width:230px;height:230px;left:0;top:150px}
    .en-mancha:nth-child(3){width:230px;height:230px;right:0;top:150px}
    .en-b.b1{width:390px;margin-left:-195px;top:40px}
    .en-b.b2{width:250px;left:-2%;top:170px}
    .en-b.b3{width:250px;right:-2%;top:170px}
    .en-chip{font-size:14.5px}
    .en-chip.c1{left:8%;top:40px}.en-chip.c2{right:6%;top:70px}
    body.sk-ens.carta:not(.bookonly) .hero-card{max-width:none;padding:22px max(20px,calc(50% - 624px)) 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
    .sk-ens .hero-actions{margin-top:0}
    .sk-ens.carta .card.vc.cut{margin-top:66px}
    .sk-ens.carta .card.vc.cut .card-img{height:96px}
    .sk-ens .cc{width:108px}.sk-ens .cc-pic{width:94px;height:94px}
  }
  @media(min-width:760px){.sheet:has(.en-armar){max-height:92vh}}
  `;
  document.head.appendChild(css);
  var f=document.createElement('link'); f.rel='stylesheet'; f.href='https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&display=swap'; document.head.appendChild(f);

  /* ───────── dibujos de los ingredientes (cada uno centrado en 0,0, de unos 40 de ancho) ───────── */
  function rng(seed){ var h=2166136261; for(var i=0;i<seed.length;i++) h=Math.imul(h^seed.charCodeAt(i),16777619); return function(){ h=Math.imul(h^h>>>15,2246822507); h=Math.imul(h^h>>>13,3266489909); return ((h^=h>>>16)>>>0)/4294967296; }; }
  function leaf(c1,c2){ return '<path d="M-22 4C-25-6-16-9-15-14-7-12-5-20 3-17 10-19 13-12 20-10 24-2 19 3 21 9 13 10 11 17 2 15-6 18-10 11-18 12Z" fill="'+c1+'"/><path d="M-17 4C-6 3 6 0 17-5M-4 2-9-7M4 0 2-11M0 2 4 10M9-2 14 5" stroke="'+c2+'" stroke-width="1.6" fill="none" stroke-linecap="round"/>'; }
  var D={
    lechuga:function(r){ return leaf(r()<.5?'#8CC63F':'#A9D65C','#D9EFA6'); },
    rucula:function(r){ return '<path d="M-24 3C-18 0-14 2-12-4-8-9-5-3-2-3 0-11 7-10 8-4 14-9 23-5 23 1 22 8 14 9 8 4 7 12 0 12-2 5-6 9-11 8-13 4-17 6-20 5-24 5Z" fill="'+(r()<.5?'#4E8A2E':'#5F9E3A')+'"/><path d="M-22 4 18 1" stroke="#B5D98A" stroke-width="1.7"/>'; },
    mix:function(r){ var x=r(); return x<.3?leaf('#7B3F61','#C58AA8'):x<.65?D.rucula(r):D.lechuga(r); },
    arroz:function(r){ var h=''; for(var i=0;i<9;i++) h+='<ellipse cx="'+(r()*40-20).toFixed(1)+'" cy="'+(r()*20-10).toFixed(1)+'" rx="5.4" ry="2.3" transform="rotate('+Math.round(r()*180)+' 0 0)" fill="'+(i%3?'#FFFDF4':'#EFE9D6')+'" stroke="#D9D0B4" stroke-width=".6"/>'; return h; },
    fideos:function(r,g){ return '<path d="M-24 5c3-9 7-9 9 0s6 8 8 0 6-8 8 0 6 8 8 0 6-8 9 0" stroke="'+(g?'#6E9A3C':'#D9A94C')+'" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M-24 3c3-9 7-9 9 0s6 8 8 0 6-8 8 0 6 8 8 0 6-8 9 0" stroke="'+(g?'#A5C86B':'#F6D891')+'" stroke-width="4.5" fill="none" stroke-linecap="round"/>'; },
    fverdes:function(r){ return D.fideos(r,1); },
    pollo:function(){ return '<path d="M-17-7C-10-15 8-14 16-8 21 0 18 11 8 13-4 15-17 13-19 4Z" fill="#E9BE83"/><path d="M-17-7C-10-15 8-14 16-8 17-3 6-1-4-2-12-2-18 0-19 3Z" fill="#F8DDB2"/><path d="M-10-10-4-3M0-12 5-4M9-10 13-5" stroke="#A8692F" stroke-width="2.6" stroke-linecap="round"/>'; },
    atun:function(){ return '<path d="M-18 2C-18-9-6-13 2-10 12-13 21-4 18 4 14 13 0 12-6 11-14 12-18 8-18 2Z" fill="#D9A58C"/><path d="M-13-1C-5-8 5-8 14-3M-12 5C-4-1 6 0 14 4" stroke="#F3D2BF" stroke-width="3" fill="none" stroke-linecap="round"/>'; },
    huevo:function(){ return '<ellipse rx="23" ry="17" fill="#E6E1D3" cy="2"/><ellipse rx="23" ry="16" fill="#FFFEF9"/><circle r="9.5" fill="#F6A81C"/><circle r="8" cx="-.8" cy="-.8" fill="#FFC53D"/><ellipse cx="-4" cy="-4" rx="2.6" ry="1.7" fill="#FFE9A8"/>'; },
    jamon:function(){ return '<path d="M-20 6C-18-9-9-12-3-5 2-14 13-12 19-3 21 7 12 12 4 9-4 14-16 13-20 6Z" fill="#F3A3A0"/><path d="M-15 5C-12-4-7-5-3 2 2-6 10-6 14 0" stroke="#FBD0CC" stroke-width="3" fill="none" stroke-linecap="round"/>'; },
    crudo:function(){ return '<path d="M-20 6C-18-9-9-12-3-5 2-14 13-12 19-3 21 7 12 12 4 9-4 14-16 13-20 6Z" fill="#B8383B"/><path d="M-17 7C-13-5-8-7-3 1 2-9 12-8 17-1" stroke="#F8DCD3" stroke-width="3.4" fill="none" stroke-linecap="round"/>'; },
    queso:function(){ return '<path d="M-13-5 0-12 13-5V8L0 15-13 8Z" fill="#F3CC57"/><path d="M-13-5 0-12 13-5 0 2Z" fill="#FFE998"/><path d="M0 2 13-5V8L0 15Z" fill="#E3B43B"/>'; },
    mozza:function(){ return '<ellipse cy="3" rx="15" ry="13" fill="#DDD8C8"/><circle r="14" fill="#FFFEF8"/><ellipse cx="-4" cy="-5" rx="5" ry="3" fill="#fff"/><path d="M4 2l3 1M-5 5l3-1M1-6l2 2" stroke="#6C8F3C" stroke-width="1.8" stroke-linecap="round"/>'; },
    cherry:function(){ return '<circle cy="2" r="15" fill="#A91D18"/><circle r="14.5" fill="#E8382B"/><circle r="11.5" fill="#F4614C"/><path d="M0-10V10M-9-5 9 5M9-5-9 5" stroke="#FBB7A2" stroke-width="2.2"/><g fill="#FFE08A"><circle cx="-6" r="1.6"/><circle cx="6" r="1.6"/><circle cx="-3" cy="-6.5" r="1.6"/><circle cx="3.5" cy="6.5" r="1.6"/></g>'; },
    tomate:function(){ return '<path d="M-22-4C-14 17 14 17 22-4 12-9-12-9-22-4Z" fill="#D52B20"/><path d="M-18-3C-11 11 11 11 18-3 9-6-9-6-18-3Z" fill="#F4705A"/><g fill="#FFE08A"><ellipse cx="-7" cy="1" rx="1.6" ry="2.4"/><ellipse cy="3" rx="1.6" ry="2.4"/><ellipse cx="7" cy="1" rx="1.6" ry="2.4"/></g>'; },
    zanahoria:function(){ return '<g fill="none" stroke-linecap="round" stroke-width="4"><path d="M-22 6C-10-8 4 8 20-7" stroke="#E66A12"/><path d="M-19-6C-6 6 8-10 21 5" stroke="#FF8F2C"/><path d="M-14 10C-2 0 6 10 17 8" stroke="#F77C1C"/></g>'; },
    choclo:function(r){ var h=''; for(var i=0;i<6;i++){ var x=(i%3)*11-11+r()*4,y=(i>2?6:-5)+r()*3; h+='<rect x="'+(x-5).toFixed(1)+'" y="'+(y-4.5).toFixed(1)+'" width="11" height="10" rx="4.5" fill="#F2B31B"/><ellipse cx="'+x.toFixed(1)+'" cy="'+(y-1.5).toFixed(1)+'" rx="3.8" ry="2.4" fill="#FFDB5E"/>'; } return h; },
    pepino:function(){ return '<ellipse cy="2" rx="18" ry="14" fill="#2F6B2C"/><ellipse rx="18" ry="13.5" fill="#4F9140"/><ellipse rx="15" ry="11" fill="#DDF0B8"/><ellipse rx="8" ry="5.6" fill="#C6E495"/><g fill="#F7FBE6"><ellipse cx="-5" rx="2.2" ry="1.2"/><ellipse cx="5" rx="2.2" ry="1.2"/><ellipse cy="-3.4" rx="1.2" ry="1.7"/><ellipse cy="3.4" rx="1.2" ry="1.7"/></g>'; },
    cebolla:function(){ return '<g fill="none"><ellipse rx="19" ry="12" stroke="#8E2C6E" stroke-width="5"/><ellipse rx="18" ry="11" stroke="#E9B9DA" stroke-width="2"/><ellipse cx="3" cy="2" rx="10" ry="6" stroke="#A63C83" stroke-width="3.6"/></g>'; },
    brocoli:function(){ return '<path d="M-4 3-6 16C-2 19 4 19 7 16L5 3Z" fill="#A8C96B"/><g fill="#2F7A35"><circle cx="-11" cy="1" r="9"/><circle cx="11" cy="1" r="9"/><circle cy="-6" r="11"/></g><g fill="#4E9C46"><circle cx="-12" cy="-2" r="5"/><circle cx="10" cy="-2" r="5"/><circle cx="-2" cy="-10" r="6"/><circle cx="3" r="4.5"/></g>'; },
    aceitunas:function(){ return '<ellipse cy="2" rx="13" ry="10" fill="#120E16"/><ellipse rx="13" ry="9.5" fill="#33293A"/><ellipse rx="5.4" ry="3.8" fill="#120E16"/><path d="M-9-3C-6-7 0-8 4-7" stroke="#8B7C96" stroke-width="2" fill="none" stroke-linecap="round"/>'; },
    palta:function(){ return '<path d="M-24 8C-22-13 14-19 25 2 14-5-8-4-13 11-17 14-22 13-24 8Z" fill="#4C7F2B"/><path d="M-21 7C-18-10 12-15 22 0 11-6-9-4-14 9-17 11-20 10-21 7Z" fill="#B9D75B"/><path d="M-17 7C-13-5 8-10 17-3 6-6-9-3-13 7Z" fill="#EEF2AE"/>'; },
    semillas:function(r){ var h=''; for(var i=0;i<4;i++) h+='<ellipse cx="'+(r()*26-13).toFixed(1)+'" cy="'+(r()*14-7).toFixed(1)+'" rx="3.4" ry="1.8" transform="rotate('+Math.round(r()*180)+')" fill="'+['#F7E9C4','#3A2E25','#C79A55','#F1DDA8'][i]+'"/>'; return h; },
    croutones:function(){ return '<path d="M-13-5 0-12 13-5V8L0 15-13 8Z" fill="#C5853C"/><path d="M-13-5 0-12 13-5 0 2Z" fill="#EDC27D"/><path d="M0 2 13-5V8L0 15Z" fill="#A96A2A"/><g fill="#B9772F"><circle cx="-3" cy="-5" r="1.3"/><circle cx="5" cy="-6" r="1.3"/></g>'; },
    parmesano:function(){ return '<path d="M-18 4-9-9 12-8 19 2 6 9Z" fill="#E7CF8D"/><path d="M-17 1-9-10 12-9 17-1 5 5Z" fill="#FFF3C9"/>'; },
    pan:function(){ return '<path d="M-20 12V-3C-22-14-12-19-7-14-3-20 3-20 7-14 12-19 22-14 20-3V12Z" fill="#C98A45"/><path d="M-16 10V-2C-17-11-10-14-6-10-2-15 2-15 6-10 10-14 17-11 16-2V10Z" fill="#F6E2B8"/>'; },
    cheddar:function(){ return '<g fill="none" stroke-linecap="round" stroke-width="4.6"><path d="M-17 5 11-7" stroke="#E98A13"/><path d="M-11-6 16 6" stroke="#FFB037"/></g>'; }
  };
  var QUE=[[/^pan\b|\bpan (integral|blanco|[aá]rabe|de )/,'pan'],[/lechuga/,'lechuga'],[/r[uú]cula|espinaca|kale/,'rucula'],[/mix|verdes? mix|hojas/,'mix'],[/arroz|quinoa|cous/,'arroz'],[/fideos? verdes?|pasta verde/,'fverdes'],[/fideo|pasta/,'fideos'],[/pollo|milanesa/,'pollo'],[/at[uú]n|salm[oó]n/,'atun'],[/huevo/,'huevo'],[/crudo/,'crudo'],[/jam[oó]n/,'jamon'],
    [/parmesano|sardo|reggian/,'parmesano'],[/cheddar/,'cheddar'],[/mozz?arell?a|muzz?arell?a/,'mozza'],[/queso/,'queso'],[/cherry/,'cherry'],[/tomate/,'tomate'],[/zanahoria/,'zanahoria'],[/choclo|ma[ií]z/,'choclo'],[/pepino|zuc?chini/,'pepino'],[/cebolla/,'cebolla'],[/br[oó]coli/,'brocoli'],[/aceituna/,'aceitunas'],[/palta|aguacate/,'palta'],[/semilla|s[eé]samo|frutos? secos|nuez|nueces/,'semillas'],[/crout|crut/,'croutones']];
  function kindOf(name){ var n=String(name).toLowerCase(); for(var i=0;i<QUE.length;i++) if(QUE[i][0].test(n)) return QUE[i][1]; return null; }
  var BASE={lechuga:1,rucula:1,mix:1,arroz:1,fideos:1,fverdes:1}, SUELTO={semillas:26,croutones:9,parmesano:9,cheddar:14};
  var PIEZAS={huevo:3,palta:5,pepino:5,cherry:6,tomate:5,mozza:5,cebolla:5,brocoli:5,aceitunas:7,zanahoria:9,choclo:7,jamon:6,crudo:6,atun:7,pollo:7,queso:7};
  var LUGAR=[[150,86],[252,86],[200,136],[96,104],[304,104],[136,142],[266,142],[200,60]];
  function salsa(name){ var n=String(name).toLowerCase(); return /^sin /.test(n)?null:/c[eé]sar/.test(n)?'#FBF0CF':/oliva|lim[oó]n/.test(n)?'#E2C63B':/mostaza/.test(n)?'#E7B01E':/verde/.test(n)?'#86B93C':'#F6E7B8'; }
  function pieza(k,x,y,s,r,flat){ return '<g transform="translate('+x.toFixed(1)+' '+y.toFixed(1)+') rotate('+Math.round((r()-.5)*(flat?50:360))+') scale('+s.toFixed(2)+')">'+D[k](r)+'</g>'; }
  var FLAT={pan:1,huevo:1,cherry:1,tomate:1,queso:1,croutones:1,pepino:1,brocoli:1,pollo:1,mozza:1,aceitunas:1};
  /* Las piezas de un ingrediente, ya ubicadas. i = cuántos ingredientes hay antes (para el lugar) */
  function capa(k,id,i){
    var r=rng(id+k), list=[], n, j, a, d;
    if(BASE[k]){ n=k==='arroz'?64:46; for(j=0;j<n;j++){ a=r()*6.283; d=Math.sqrt(r()); list.push([200+Math.cos(a)*d*150,100+Math.sin(a)*d*60,k==='arroz'?1:1.05+r()*.3]); } }
    else if(SUELTO[k]){ n=SUELTO[k]; for(j=0;j<n;j++){ a=j/n*6.283*2.4+r(); d=Math.sqrt((j+.5)/n)*.88; list.push([200+Math.cos(a)*d*135,94+Math.sin(a)*d*52,.95]); } }
    else { n=PIEZAS[k]||5; var c=LUGAR[i%LUGAR.length]; for(j=0;j<n;j++){ a=j/n*6.283+r()*.6; d=j?1:0; list.push([c[0]+Math.cos(a)*d*(27+r()*9),c[1]+Math.sin(a)*d*(13+r()*6)-(j?0:8),k==='huevo'?1.3:1.16]); } }
    list.sort(function(x,y){ return x[1]-y[1]; });
    return list.map(function(q){ return pieza(k,q[0],q[1],q[2],r,FLAT[k]); }).join('');
  }
  function mini(name){
    var k=kindOf(name);
    if(!k){ var c=salsa(name); return c?'<svg class="en-mini" viewBox="-24 -24 48 48" aria-hidden="true"><path d="M0-20C9-8 15-1 15 6A15 15 0 0 1-15 6C-15-1-9-8 0-20Z" fill="'+c+'" stroke="#0002" stroke-width="1.5"/></svg>':''; }
    var dib=k==='mix'?'<g transform="translate(-5 -8) scale(.8)">'+leaf('#8CC63F','#D9EFA6')+'</g><g transform="translate(6 9) scale(.8) rotate(160)">'+leaf('#7B3F61','#C58AA8')+'</g>'
      :k==='arroz'||k==='semillas'?D[k](rng(name))+'<g transform="rotate(70)">'+D[k](rng(name+2))+'</g>':D[k](rng(name));
    return '<svg class="en-mini" viewBox="'+(k==='arroz'||k==='semillas'?'-17 -17 34 34':'-24 -24 48 48')+'" aria-hidden="true">'+dib+'</svg>';
  }
  var antes={}, antesDe=null;
  function bowl(p,groups){
    if(E().sandwichId&&p.id===E().sandwichId) return sandwich(p,groups);
    if(antesDe!==p.id||!Object.keys(S.pdExtras||{}).length){ antes={}; antesDe=p.id; }
    var capas={base:'',pro:'',top:'',sal:''}, ahora={}, lugar=0, hay=false;
    var pasos=groups.map(function(g,gi){
      var pk=(S.pdExtras[g.id]||[]), max=Math.max(1,Number(g.max)||1);
      pk.forEach(function(oid){
        var o=(g.options||[]).filter(function(x){ return x.id===oid; })[0]; if(!o) return;
        var key=g.id+':'+oid, k=kindOf(o.name), esSalsa=/aderezo|salsa|dressing/i.test(g.name), nuevo=!antes[key], cls=nuevo?' class="en-cae"':''; hay=true;
        // El lugar de cada ingrediente queda fijo aunque se saque otro
        var i=ahora[key]=antes[key]||0;
        if(esSalsa){ var c=salsa(o.name); ahora[key]=-1; if(c) capas.sal+='<path'+(nuevo?' class="en-salsa"':'')+' d="M72 84C110 60 112 128 146 112S172 48 204 70 206 148 240 130 262 58 290 72 300 118 326 96" stroke="'+c+'" stroke-width="6.5" fill="none" stroke-linecap="round" opacity=".94"/>'; return; }
        if(!k){ ahora[key]=-1; return; }
        if(BASE[k]){ ahora[key]=-1; capas.base+='<g'+cls+'>'+capa(k,oid,0)+'</g>'; }
        else if(SUELTO[k]){ ahora[key]=-1; capas.top+='<g'+cls+'>'+capa(k,oid,0)+'</g>'; }
        else { if(!i){ var usados=Object.keys(antes).concat(Object.keys(ahora)).map(function(q){ return ahora[q]||(S.pdExtras[q.split(':')[0]]||[]).indexOf(q.split(':')[1])>=0&&antes[q]; }); for(i=1;usados.indexOf(i)>=0;i++); ahora[key]=i; } capas.pro+='<g'+cls+'>'+capa(k,oid,i-1)+'</g>'; }
      });
      return '<button class="'+(pk.length?'ok':'')+'" data-en-paso="'+gi+'">'+(pk.length?ic('check'):'')+esc(g.name)+(max>1&&pk.length?' '+pk.length+'/'+max:'')+'</button>';
    }).join('');
    antes=ahora;
    return '<div class="en-armar"><svg class="en-svg" viewBox="0 0 400 232" role="img" aria-label="Tu ensalada"><defs>'
      +'<linearGradient id="enK" x1="0" x2="1"><stop offset="0" stop-color="#B98951"/><stop offset=".35" stop-color="#E0B681"/><stop offset=".7" stop-color="#D2A46C"/><stop offset="1" stop-color="#A97843"/></linearGradient>'
      +'<radialGradient id="enI" cy=".7"><stop offset="0" stop-color="#E7C596"/><stop offset="1" stop-color="#B78A55"/></radialGradient>'
      +'<clipPath id="enC"><path d="M0-260H400V98C392 150 300 178 200 178S8 150 22 98H0Z"/></clipPath></defs>'
      +'<path d="M20 98C26 168 92 226 200 226S374 168 380 98Z" fill="url(#enK)"/>'
      +'<ellipse cx="200" cy="98" rx="184" ry="82" fill="#EBCB9E"/><ellipse cx="200" cy="99" rx="174" ry="75" fill="url(#enI)"/>'
      +'<g clip-path="url(#enC)">'+capas.base+capas.pro+capas.top+capas.sal+'</g>'
      +'<path d="M17 100C22 148 102 180 200 180S378 148 383 100C372 144 292 172 200 172S28 144 17 100Z" fill="#EBCB9E"/>'
      +'</svg>'+(hay?'':'<div class="en-hint">Tu bowl está vacío.<br>Elegí con qué arrancamos</div>')
      +'<div class="en-pasos">'+pasos+'</div></div>';
  }
  /* ───────── El sándwich que se apila ───────── */
  // Orden de abajo hacia arriba, como se arma de verdad: verdes, tomate y compañía, la proteína y el queso arriba
  var ALTURA={lechuga:1,rucula:1,mix:1,tomate:2,cherry:2,pepino:2,palta:2,cebolla:2,zanahoria:2,choclo:2,brocoli:2,aceitunas:2,pollo:3,atun:3,jamon:3,crudo:3,huevo:3,queso:4,mozza:4,parmesano:4,cheddar:4,semillas:5,croutones:5};
  function onda(y,h,amp,fill,stroke,r,x0,x1){ x0=x0||46; x1=x1||354; var d='M'+x0+' '+y, x, n=12, w=(x1-x0)/n;
    for(var i=0;i<=n;i++){ x=x0+i*w; d+=' Q'+(x-w/2).toFixed(1)+' '+(y-h-(i%2?amp:-amp)*(.6+r()*.6)).toFixed(1)+' '+x.toFixed(1)+' '+(y-h+(r()-.5)*2).toFixed(1); }
    d+=' L'+x1+' '+y+'Z'; return '<path d="'+d+'" fill="'+fill+'"'+(stroke?' stroke="'+stroke+'" stroke-width="2" stroke-linejoin="round"':'')+'/>'; }
  function fila(y,n,fn){ var h='', x0=86, x1=314; for(var i=0;i<n;i++) h+=fn(x0+(x1-x0)*(n>1?i/(n-1):.5),y,i); return h; }
  function feta(k,y,r){ // devuelve [svg, alto]
    switch(k){
      case 'lechuga': case 'mix': return [onda(y,13,5,'#8CC63F','#6BA830',r,40,360),11];
      case 'rucula': return [onda(y,10,6,'#4E8A2E','#3D7323',r,44,356),8];
      case 'tomate': case 'cherry': return [fila(y-6,5,function(x,yy){ return '<ellipse cx="'+x+'" cy="'+yy+'" rx="30" ry="7.5" fill="#D52B20"/><ellipse cx="'+x+'" cy="'+(yy-1)+'" rx="25" ry="5" fill="#F4614C"/>'; }),11];
      case 'pepino': return [fila(y-5,6,function(x,yy){ return '<ellipse cx="'+x+'" cy="'+yy+'" rx="23" ry="6" fill="#4F9140"/><ellipse cx="'+x+'" cy="'+(yy-1)+'" rx="19" ry="4.2" fill="#DDF0B8"/>'; }),9];
      case 'palta': return [fila(y-6,5,function(x,yy,i){ return '<path d="M'+(x-30)+' '+(yy+4)+'C'+(x-22)+' '+(yy-10)+' '+(x+22)+' '+(yy-10)+' '+(x+30)+' '+(yy+4)+'Z" fill="#4C7F2B"/><path d="M'+(x-25)+' '+(yy+3)+'C'+(x-18)+' '+(yy-7)+' '+(x+18)+' '+(yy-7)+' '+(x+25)+' '+(yy+3)+'Z" fill="#C5DD6E"/>'; }),10];
      case 'cebolla': return [fila(y-4,6,function(x,yy){ return '<ellipse cx="'+x+'" cy="'+yy+'" rx="22" ry="5" fill="none" stroke="#8E2C6E" stroke-width="3.5"/>'; }),7];
      case 'huevo': return [fila(y-6,4,function(x,yy){ return '<ellipse cx="'+x+'" cy="'+yy+'" rx="34" ry="8" fill="#FFFEF9" stroke="#E6E1D3" stroke-width="1.5"/><ellipse cx="'+x+'" cy="'+(yy-1)+'" rx="13" ry="4.5" fill="#FFC53D"/>'; }),12];
      case 'jamon': return [onda(y,10,4,'#F3A3A0','#E58A86',r,50,350),9];
      case 'crudo': return [onda(y,8,5,'#B8383B','#F3C9C0',r,50,350),7];
      case 'pollo': return [fila(y-7,6,function(x,yy,i){ return '<rect x="'+(x-22)+'" y="'+(yy-7)+'" width="44" height="14" rx="6" fill="'+(i%2?'#E9BE83':'#DDAA6A')+'"/><path d="M'+(x-12)+' '+(yy-3)+'l6 5M'+(x+2)+' '+(yy-4)+'l6 5" stroke="#A8692F" stroke-width="2" stroke-linecap="round"/>'; }),13];
      case 'atun': return [onda(y,11,4,'#D9A58C','#C48C72',r,56,344),10];
      case 'queso': case 'mozza': case 'parmesano': case 'cheddar':
        var c=k==='cheddar'?['#F59E1B','#FFB84A']:k==='mozza'?['#EDE8D8','#FFFEF8']:['#E9BC3A','#F8D65E'];
        return ['<path d="M54 '+y+'H346L338 '+(y-8)+'H62Z" fill="'+c[1]+'"/><path d="M54 '+y+'H346V'+(y+1)+'L318 '+(y+1)+'L310 '+(y+11)+'L302 '+(y+1)+'H122L114 '+(y+9)+'L106 '+(y+1)+'H54Z" fill="'+c[0]+'"/>',8];
      case 'semillas': return [fila(y-2,9,function(x,yy){ return '<ellipse cx="'+x+'" cy="'+yy+'" rx="3" ry="1.6" fill="#F1DDA8"/>'; }),2];
      default: return [onda(y,9,3,'#C9B48A','#B29C6E',r,52,348),8];
    }
  }
  var antesS={}, antesSDe=null;
  function sandwich(p,groups){
    if(antesSDe!==p.id||!Object.keys(S.pdExtras||{}).length){ antesS={}; antesSDe=p.id; }
    var capas=[], ahora={}, pan='#E0A45E', miga='#F7DDAE', integral=false, salsas=[], hay=false;
    var pasos=groups.map(function(g,gi){
      var pk=(S.pdExtras[g.id]||[]), max=Math.max(1,Number(g.max)||1);
      pk.forEach(function(oid){
        var o=(g.options||[]).filter(function(x){ return x.id===oid; })[0]; if(!o) return;
        var key=g.id+':'+oid, k=kindOf(o.name), nuevo=!antesS[key]; ahora[key]=1; hay=true;
        if(k==='pan'){ var n=o.name.toLowerCase(); integral=/integral|salvado|centeno/.test(n); pan=integral?'#A86B35':/blanco|lact/.test(n)?'#E7B76A':'#D29350'; miga=integral?'#E2BF8C':'#FBEACB'; return; }
        if(!k||/aderezo|salsa|dressing/i.test(g.name)&&!/s[eé]samo|semilla/i.test(o.name)){ var c=salsa(o.name); if(c) salsas.push([c,nuevo]); return; }
        capas.push({k:k,id:oid,nuevo:nuevo});
      });
      return '<button class="'+(pk.length?'ok':'')+'" data-en-paso="'+gi+'">'+(pk.length?ic('check'):'')+esc(g.name)+(max>1&&pk.length?' '+pk.length+'/'+max:'')+'</button>';
    }).join('');
    antesS=ahora;
    capas.sort(function(a,b){ return (ALTURA[a.k]||3)-(ALTURA[b.k]||3); });
    var y=186, h='';
    capas.forEach(function(c){ var f=feta(c.k,y,rng(c.id+c.k)); h+='<g'+(c.nuevo?' class="en-cae"':'')+'>'+f[0]+'</g>'; y-=f[1]; });
    var sal=salsas.map(function(x,i){ return '<path'+(x[1]?' class="en-salsa"':'')+' d="M70 '+(y-1-i*2)+'C100 '+(y-9)+' 120 '+(y+6)+' 150 '+(y-3)+'S200 '+(y-10)+' 230 '+(y-2)+' 290 '+(y+5)+' 330 '+(y-3)+'" stroke="'+x[0]+'" stroke-width="5" fill="none" stroke-linecap="round"/>'; }).join('');
    var top=y-(hay&&capas.length?2:8), semillas=integral?fila(top-26,7,function(x,yy,i){ return '<ellipse cx="'+(x+(i%2?6:-4))+'" cy="'+(yy+(i%3)*5)+'" rx="3.2" ry="1.7" fill="#F4E3BC" transform="rotate('+(i*37%60-30)+' '+x+' '+yy+')"/>'; }):'';
    return '<div class="en-armar en-sand"><svg class="en-svg" viewBox="0 0 400 232" role="img" aria-label="Tu sándwich">'
      +'<ellipse cx="200" cy="214" rx="160" ry="10" fill="rgba(70,80,40,.14)"/>'
      +'<path d="M62 186H338C346 186 348 192 346 198 342 208 330 212 318 212H82C70 212 58 208 54 198 52 192 54 186 62 186Z" fill="'+pan+'"/>'
      +'<path d="M64 186H336C340 186 342 189 341 192H59C58 189 60 186 64 186Z" fill="'+miga+'"/>'
      +h+sal
      +'<g class="en-tapa"><path d="M58 '+top+'C54 '+(top-30)+' 110 '+(top-52)+' 200 '+(top-52)+'S346 '+(top-30)+' 342 '+top+'Z" fill="'+pan+'"/>'
      +'<path d="M60 '+top+'H340C341 '+(top-3)+' 339 '+(top-5)+' 336 '+(top-5)+'H64C61 '+(top-5)+' 59 '+(top-3)+' 60 '+top+'Z" fill="'+miga+'"/>'
      +'<path d="M96 '+(top-30)+'C130 '+(top-46)+' 190 '+(top-48)+' 230 '+(top-44)+'" stroke="rgba(255,255,255,.35)" stroke-width="7" fill="none" stroke-linecap="round"/>'+semillas+'</g>'
      +'</svg>'+(hay?'':'<div class="en-hint">Tu sándwich está vacío.<br>Arrancá por el pan</div>')
      +'<div class="en-pasos">'+pasos+'</div></div>';
  }
  /* Los pasos de arriba: llevan a su parte y marcan en cuál estás */
  var fijo=null; // mientras baja solo después de tocar un paso, queda marcado ese
  function marcar(body,i){ var bs=body.querySelectorAll('[data-en-paso]'); for(var j=0;j<bs.length;j++) bs[j].classList.toggle('on',j===i); }
  function dondeEsta(body){
    var top=body.querySelector('.en-armar'); if(!top) return;
    if(fijo!==null) return marcar(body,fijo);
    var ts=body.querySelectorAll('.opt-title'), lim=body.scrollTop+top.offsetHeight+40, i=0;
    for(var j=0;j<ts.length;j++) if(ts[j].offsetTop<=lim) i=j;
    if(body.scrollTop+body.clientHeight>=body.scrollHeight-4) i=ts.length-1;
    marcar(body,i);
  }
  document.addEventListener('scroll',function(e){ var b=e.target; if(b.classList&&b.classList.contains('sheet-body')) dondeEsta(b); },true);
  document.addEventListener('wheel',function(){ fijo=null; },{passive:true,capture:true});
  document.addEventListener('touchstart',function(){ fijo=null; },{passive:true,capture:true});
  document.addEventListener('click',function(e){
    var body=e.target.closest&&e.target.closest('.sheet-body'); if(!body) return;
    var b=e.target.closest('[data-en-paso]');
    if(b){
      var i=Number(b.getAttribute('data-en-paso')), t=body.querySelectorAll('.opt-title')[i], top=body.querySelector('.en-armar');
      fijo=i; marcar(body,i);
      if(t) body.scrollTo({top:t.offsetTop-top.offsetHeight-12,behavior:'smooth'});
      return;
    }
    // Al elegir algo el armador se vuelve a dibujar: se vuelve a marcar dónde está
    requestAnimationFrame(function(){ dondeEsta(body); });
  });
  // Cuando se abre la ficha (o se vuelve a dibujar el armador), marcar dónde está
  new MutationObserver(function(ms){
    for(var i=0;i<ms.length;i++) for(var j=0;j<ms[i].addedNodes.length;j++){ var n=ms[i].addedNodes[j];
      if(n.nodeType===1&&(n.classList.contains('en-armar')||n.querySelector('.en-armar'))){ var body=document.querySelector('.sheet-body'); if(body) requestAnimationFrame(function(){ dondeEsta(body); }); return; } }
  }).observe(document.body,{childList:true,subtree:true});

  /* Cuánto falta para que cierre (solo las últimas 3 horas): es para pedir al mediodía */
  function reloj(){
    var now=new Date(), m=now.getHours()*60+now.getMinutes();
    var r=dayRanges((S.cfg.hours||[])[now.getDay()]).filter(function(x){ return m>=toMin(x.from)&&m<toMin(x.to); })[0]; if(!r) return '';
    var f=toMin(r.to)-m; if(f>180) return '';
    return '<span class="chip en-reloj">'+ic('clock')+'Cierra '+esc(r.to)+' · te '+(f===1?'queda':'quedan')+' '+(f>=60?Math.floor(f/60)+' h'+(f%60?' '+f%60+' min':''):f+' min')+'</span>';
  }
  var ICO_BOWL='<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M13 19c-1-5 3-8 6-6 1-4 7-5 9-1 4-2 8 1 7 6" fill="#8CC63F"/><circle cx="20" cy="17" r="3.4" fill="#F4614C"/><circle cx="30" cy="16" r="3" fill="#FFC53D"/><path d="M5 21h38c0 10-8 17-19 17S5 31 5 21Z" fill="#F6E2B8"/><path d="M5 21h38" stroke="#E0B681" stroke-width="3" stroke-linecap="round"/></svg>',
      ICO_SAND='<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M7 21C6 12 15 8 24 8s18 4 17 13Z" fill="#E7B76A"/><circle cx="17" cy="14" r="1.2" fill="#FFF3D6"/><circle cx="25" cy="12" r="1.2" fill="#FFF3D6"/><circle cx="31" cy="15" r="1.2" fill="#FFF3D6"/><path d="M5 24c3-4 6 0 9-3s6 1 9-2 6 1 9-2 6 1 11 2l-1 3H5Z" fill="#8CC63F"/><rect x="7" y="25" width="34" height="4" rx="2" fill="#F4614C"/><rect x="6" y="29" width="36" height="4" rx="1.5" fill="#F8D65E"/><path d="M7 33h34c0 4-2 6-5 6H12c-3 0-5-2-5-6Z" fill="#E7B76A"/></svg>';
  function builder(p){ return !!p&&(p.id===E().productId||!!E().sandwichId&&p.id===E().sandwichId); }
  /* Un armador se ofrece si su producto está en la tienda, se puede pedir y tiene ingredientes propios prendidos */
  function propios(id){ return (S.cfg.extraGroups||[]).filter(function(g){ return g.active!==false&&(g.options||[]).length&&(g.productIds||[]).indexOf(id)>=0; }); }
  function prod(id){ var p=id&&S.byId[id]; return p&&p.inStock!==false&&propios(id).length?p:null; }

  // Las tarjetas de los armadores llevan su marca (la lista se vuelve a dibujar: se marca cada vez)
  new MutationObserver(function(){ [E().productId,E().sandwichId].forEach(function(id){ if(id) document.querySelectorAll('[id="p-'+id+'"]:not(.en-armable)').forEach(function(el){ el.classList.add('en-armable'); }); }); }).observe(document.documentElement,{childList:true,subtree:true});
  window.VENTRA_SKIN={
    dress:function(){ var b=document.body.classList; b.remove('pt-hojas','pt-puntos'); b.add('sk-ens'); $('#metaTheme').setAttribute('content','#FBF8F1'); },
    hero:function(){
      var c=E(), p=prod(c.productId), sw=prod(c.sandwichId), at=function(q){ return q?' data-act="product" data-id="'+esc(q.id)+'"':''; }, chips=[];
      ['Palta','Huevo','Tomate cherry'].forEach(function(n){ (S.cfg.extraGroups||[]).forEach(function(g){ (g.options||[]).forEach(function(o){ if(o.name===n&&chips.indexOf(n)<0) chips.push(n); }); }); });
      // Los bowls de la portada: los elegidos en cfg.ensaladera.hero (urls de recortes); si no hay, los primeros recortes
      var cuts=(c.hero?c.hero.map(function(u){ return (c.cuts||[]).filter(function(x){ return x.cut===u; })[0]; }).filter(Boolean):(c.cuts||[])).slice(0,3);
      var bowls=cuts.map(function(x,i){ var q=S.products.filter(function(y){ return y.imageUrl===x.src; })[0];
        return '<figure class="en-b b'+(i+1)+'"><img src="'+esc(x.cut)+'" alt="'+(q?esc(q.name):'')+'"'+at(q||p||sw)+'></figure>'; }).join('');
      function boton(q,cl,nom){ return '<button class="en-arma '+cl+'"'+at(q)+'>'+(cl==='ens'?ICO_BOWL:ICO_SAND)+'<span><small>Armá tu</small><b>'+nom+'</b><em>'+money(q.price)+'</em></span></button>'; }
      var arma=p||sw, l1=arma?c.line1||'Armala':'Ensaladas,', l2=arma?c.line2||'como vos quieras':'bowls y más',
        sub=p&&sw?'Ensalada o sándwich: elegí cada ingrediente.':p?c.sub||'Elegí la base, la proteína y los toppings.':sw?'Elegí el pan, la proteína y lo que va adentro.':'Elegí tu favorita y pedila online.';
      return '<div class="en-hero"><div class="en-txt"><p class="en-tit">'+esc(l1)+'<em>'+esc(l2)+'</em></p>'
        +'<p class="en-sub">'+esc(sub)+'</p>'
        +(p&&sw?'<div class="en-armas">'+boton(p,'ens','Ensalada')+boton(sw,'san','Sándwich')+'</div>'
          :p?'<button class="en-cta"'+at(p)+'>'+esc(c.cta||'Empezar mi ensalada')+' · '+money(p.price)+'</button>'
          :sw?'<button class="en-cta"'+at(sw)+'>Armar mi sándwich · '+money(sw.price)+'</button>':'')+'</div>'
        +'<div class="en-plato"><span class="en-mancha"></span><span class="en-mancha"></span><span class="en-mancha"></span>'+bowls
        +chips.map(function(n,i){ return '<span class="en-chip c'+(i+1)+'">+ '+esc(n.replace('Tomate cherry','Cherry'))+'</span>'; }).join('')+'</div></div>';
    },
    reloj:reloj, builder:builder, bowl:bowl, mini:mini,
    cut:function(u){ var x=u&&(E().cuts||[]).filter(function(q){ return q.src===u; })[0]; return x?x.cut:null; },
    /* Primero las categorías con más bowls recortados. "Armá tu ensalada", si es una categoría con ese solo producto, no va: ya está en la portada */
    cats:function(list){
      // Los armadores apagados (sin ingredientes propios prendidos) no se muestran
      [E().productId,E().sandwichId].forEach(function(id){ if(id&&S.byId[id]&&!propios(id).length){ S.products=S.products.filter(function(x){ return x.id!==id; }); delete S.byId[id]; } });
      list=list.filter(function(c){ return S.products.some(function(x){ return x.top===c; }); });
      var self=this, p=prod(E().productId), n={};
      S.products.forEach(function(x){ if(self.cut(x.imageUrl)) n[x.top]=(n[x.top]||0)+1; });
      var sola=p&&p.inStock!==false&&S.products.every(function(x){ return x.top!==p.top||x.id===p.id; })?p.top:null;
      return list.filter(function(c){ return c!==sola; }).map(function(c,i){ return [c,i,n[c]||0]; }).sort(function(a,b){ return b[2]-a[2]||a[1]-b[1]; }).map(function(x){ return x[0]; });
    }
  };
})();
