/* Estilo "Taco bien alto" (cfg.skin = 'taqueria'): taquerías donde cada taco se arma con toppings y salsas.
   Lo carga index.html solo en esas tiendas; si este archivo no llega a bajar, la tienda se ve con el diseño común.
   cfg.taqueria = {line1, line2, sub}  (todo opcional)
   - La idea: cada ingrediente es un piso. El taco dibujado crece con cada topping y un medidor en la pared marca la altura.
   - Los pisos de cada taco salen de su descripción ("bola de lomo… cebolla y morrón… jamón y queso"), y los que se eligen
     (lechuga o rúcula, toppings, salsas) de sus grupos de agregados. Si cambian la descripción o los grupos, cambia el dibujo.
   - Un producto que nombra a los otros en su descripción (los surtidos) se dibuja como la tabla con uno de cada uno.
   - "Armá tu taco" (portada): arranca con la tortilla vacía, se elige la base (uno de sus tacos, a su precio) y se apila.
   - Promos "4 por": la bandeja se llena con los que ya están en el pedido.
   El dibujo de cada ingrediente sale de su nombre (tabla ING); uno desconocido se ve como bolitas. */
(function(){
  var C=function(){ return (S.cfg&&S.cfg.taqueria)||{}; };
  var INK='#26130B';

  /* ───────── estilos ───────── */
  var css=document.createElement('style');
  css.textContent=`
  body.sk-taq{--maiz:#FFBE1F;--maiz-2:#FFD668;--tinta:#26130B;--chile:#CF3416;--brand:#CF3416;--brand-soft:#FFE6B0;--brand-soft-2:#FFD98A;--brand-ink:#A32608;--bg:#FFF0C9;--line:#EBD39B;--line-2:#F3E2B8;--ink:#26130B;--ink-2:#674C3B;--ink-3:#8A705C;background:var(--bg)}
  html:has(body.sk-taq){background:#FFF0C9}
  .sk-taq .display,.sk-taq .sheet-head h3,.at-h{font-family:'Rubik','Plus Jakarta Sans',sans-serif;font-style:italic;font-weight:900;letter-spacing:-.025em;word-spacing:.05em}
  .sk-taq .btn,.sk-taq .cartbar button{font-family:'Rubik','Inter',sans-serif;font-weight:700;border-radius:16px}
  .sk-taq .sheet-head h3{font-size:27px}
  .sk-taq.carta .announce{background:var(--tinta);color:var(--maiz-2)}
  .sk-taq .topbar{background:#fff}
  .sk-taq .tb-logo{border-radius:50%;background:#fff;object-fit:cover}
  .sk-taq .tb-name{font:italic 900 21px 'Rubik','Plus Jakarta Sans',sans-serif;letter-spacing:-.01em}
  .sk-taq .cartbar button{background:var(--tinta);color:#fff}
  .sk-taq .badge,.sk-taq .cb-total{background:var(--maiz);color:var(--tinta)}

  /* Portada: la pared con las marcas de altura y la barra donde esperan los tacos */
  body.sk-taq.carta:not(.bookonly) .hero-cover{height:auto;max-width:none;border-radius:0;aspect-ratio:auto;overflow:hidden;background:var(--maiz)}
  body.sk-taq.carta:not(.bookonly) .hero-cover::after{display:none}
  .at-hero{position:relative;max-width:1120px;margin:0 auto;padding:26px 16px 0;color:var(--tinta)}
  .at-pared{position:absolute;inset:0 -100vw;background:repeating-linear-gradient(0deg,rgba(38,19,11,.13) 0 2px,transparent 2px 30px);pointer-events:none}
  .at-cab{position:relative;min-height:296px}
  .at-txt{position:relative;z-index:1}
  .at-tit{margin:0 0 4px;font:italic 900 clamp(38px,12.6vw,50px)/.98 'Rubik','Plus Jakarta Sans',sans-serif;letter-spacing:-.035em;word-spacing:.07em}
  .at-sub{margin:12px 0 16px;font:500 15.5px/1.4 'Rubik','Inter',sans-serif;max-width:19ch}
  .at-cta{display:inline-flex;align-items:center;justify-content:center;height:54px;margin:0 0 20px;padding:0 22px;border-radius:17px;background:var(--chile);color:#fff;font:700 18px 'Rubik',sans-serif;white-space:nowrap;transition:transform .2s cubic-bezier(.2,1.6,.4,1)}
  .at-cta:hover{transform:translateY(-2px)}.at-cta:active{transform:scale(.96)}
  .at-torre{position:absolute;right:-20px;bottom:0;width:186px;height:250px;overflow:visible}
  .at-barra{position:relative;margin:0 -16px;padding:0 8px 18px}
  .at-barra::before{content:"";position:absolute;inset:88px -100vw 0;background:var(--tinta)}
  .at-fila{position:relative;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0}
  .at-tc{display:flex;flex-direction:column;align-items:center;min-width:0;color:#fff;-webkit-tap-highlight-color:transparent}
  .at-tc svg{display:block;width:100%;height:118px;overflow:visible;transform-origin:50% 100%;transition:transform .25s cubic-bezier(.2,1.6,.4,1)}
  .at-tc:hover svg{transform:translateY(-5px) rotate(-2deg)}.at-tc:active svg{transform:scale(.95,.9)}
  .at-tc b{display:flex;align-items:center;min-height:36px;font:700 14.5px/1.1 'Rubik',sans-serif;text-align:center;text-wrap:balance}
  .at-tc span{margin-top:4px;padding:7px 10px;border-radius:12px;background:var(--maiz);color:var(--tinta);font:700 15px 'Rubik',sans-serif;white-space:nowrap}
  .at-tc[disabled]{opacity:.45}
  body.sk-taq.carta:not(.bookonly) .hero>.wrap{padding:0;max-width:none;background:var(--bg)}
  body.sk-taq.carta:not(.bookonly) .hero-card{display:block;margin:0;padding:16px 16px 0;border-radius:0;background:none;box-shadow:none;max-width:none}
  .sk-taq .hero-logo,.sk-taq .hero-card .nv-gorro,.sk-taq .hero-desc{display:none!important}
  .sk-taq .hero-name{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  body.sk-taq.carta:not(.bookonly) .hero-meta{margin-top:0}
  .sk-taq .hero-meta .chip{background:#fff;border:1px solid var(--line)}
  .sk-taq .hero-actions{margin-top:12px}

  /* Con tan pocos productos, el buscador y las categorías sobran */
  .at-corta .toolbar,.at-corta .topbar [data-act="focus-search"]{display:none!important}
  .sk-taq .cc-sec{display:none}
  .at-corta main{padding-top:6px}
  /* Las promos de 4 van en bandejas: las comunes se esconden solo si todas se pueden mostrar así */
  .at-band .abanner,.at-band .section:has(>.promo-strip){display:none}

  /* Tarjetas de la carta: la foto manda */
  .sk-taq .section>h2.display{font-size:32px}
  .sk-taq .card.vc{border:2.5px solid var(--tinta);border-radius:20px;background:#fff}
  .sk-taq .card.vc .card-img{border-bottom:2.5px solid var(--tinta)}
  .sk-taq .card.vc .card-name{font:700 16.5px/1.2 'Rubik',sans-serif}
  .sk-taq .card.vc .price{font:700 18px 'Rubik',sans-serif}
  .sk-taq .card.vc .fc-btn .add{background:var(--chile);color:#fff;font-family:'Rubik',sans-serif}
  .sk-taq .card.vc .fc-btn .add::after{content:"Armalo"}

  /* La tabla con uno de cada */
  .at-sec{margin:24px 0 0}
  .at-h{margin:0;font-size:32px;line-height:1.08}
  .at-p{margin:6px 0 0;font:500 15px/1.45 'Rubik','Inter',sans-serif;color:var(--ink-2)}
  .at-mix{display:grid;gap:4px;width:100%;margin-top:22px;padding:20px 16px 18px;border-radius:24px;background:var(--chile);color:#fff;text-align:left;overflow:hidden}
  .at-mix svg{display:block;width:100%;height:auto;overflow:visible}
  .at-mix p{margin:6px 0 0;font:500 15px/1.4 'Rubik',sans-serif;color:#FFE9DE}
  .at-mix .pie{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px}
  .at-mix .pie b{font:700 25px 'Rubik',sans-serif}
  .at-mix .pie i{padding:12px 18px;border-radius:16px;background:var(--maiz);color:var(--tinta);font:700 15.5px 'Rubik',sans-serif}

  /* Bandejas de 4 */
  .at-bj{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}
  .at-b{display:flex;flex-direction:column;min-width:0;padding:12px 10px 12px;border-radius:20px;background:#fff;border:2.5px solid var(--tinta);text-align:left;color:var(--tinta);transition:transform .2s cubic-bezier(.2,1.5,.4,1)}
  .at-b:hover{transform:translateY(-3px)}.at-b:active{transform:scale(.98)}
  .at-b svg{display:block;width:100%;height:auto;overflow:visible}
  .at-b b{margin-top:8px;font:700 16.5px/1.15 'Rubik',sans-serif}
  .at-b .pr{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 7px;margin-top:3px;font:700 20px 'Rubik',sans-serif}
  .at-b s{font-size:14px;font-weight:500;color:var(--ink-3)}
  .at-b small{margin-top:6px;font:600 13.5px/1.25 'Rubik',sans-serif;color:#1C6B34}
  .at-b.va{background:var(--maiz-2)}.at-b.va small{color:var(--tinta)}

  /* Armar el taco */
  .sheet:has(.at-arm) .sheet-head{position:absolute;right:0;top:4px;z-index:6}
  .sheet:has(.at-arm) .grab{position:absolute;left:50%;translate:-50% 0;z-index:6;background:rgba(38,19,11,.35)}
  .sheet:has(.at-arm) .sheet-body{padding-top:0;overflow-anchor:none}
  .sheet:has(.at-arm) .pd-name{font-size:29px;line-height:1.1;margin-top:16px}
  .sheet:has(.at-arm) .opt-title{display:block;font:700 19px/1.2 'Rubik',sans-serif;letter-spacing:0;text-transform:none;color:var(--tinta);margin-top:24px}
  .at-arm{position:sticky;top:0;z-index:4;margin:0 -18px;padding:18px 0 0;text-align:center;border-radius:26px 26px 0 0;background:repeating-linear-gradient(0deg,rgba(38,19,11,.1) 0 2px,transparent 2px 30px),var(--maiz);overflow:clip;box-shadow:0 10px 18px -14px rgba(38,19,11,.8)}
  .at-arm svg.tw{display:block;width:100%;height:252px;margin:0 auto;transition:height .25s ease}
  .at-arm.chica svg.tw{height:158px}
  .at-arm.mix svg.tw,.at-arm.mix.chica svg.tw{height:128px;margin-top:16px}
  .at-est{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:54px;padding:7px 8px 7px 16px;text-align:left;background:var(--tinta);color:#fff;font:500 15px/1.25 'Rubik',sans-serif}
  .at-est b{margin-right:8px;color:var(--maiz);font-weight:700}
  .at-azar{flex:none;display:flex;align-items:center;gap:6px;height:40px;padding:0 12px;border-radius:13px;background:#fff;color:var(--tinta);font:700 13.5px 'Rubik',sans-serif}
  .at-azar svg{width:17px;height:17px}
  .at-q{cursor:pointer}
  .at-cae{animation:at-cae .5s cubic-bezier(.35,1.35,.5,1) both}
  @keyframes at-cae{0%{transform:translateY(-190px) rotate(-9deg);opacity:0}25%{opacity:1}100%{transform:none}}
  .at-tiem{animation:at-tiem .5s .16s cubic-bezier(.3,1.4,.5,1);transform-origin:50% 100%;transform-box:fill-box}
  @keyframes at-tiem{30%{transform:scale(1.03,.955)}65%{transform:scale(.99,1.012)}100%{transform:none}}
  .at-cual{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:7px;margin-top:14px}
  .at-cual button{min-width:0;padding:10px 2px;border-radius:15px;background:#fff;border:2px solid var(--line);color:var(--tinta);font:700 13.5px/1.1 'Rubik',sans-serif}
  .at-cual em{display:block;margin-top:4px;font:500 13px 'Rubik',sans-serif;color:var(--ink-2)}
  .at-cual button.on{background:var(--tinta);border-color:var(--tinta);color:#fff}.at-cual button.on em{color:var(--maiz-2)}
  .at-pro{display:flex;align-items:center;gap:10px;width:100%;margin-top:14px;padding:11px 12px 11px 14px;border-radius:17px;background:#DDF0D6;color:#174A26;text-align:left;font:500 14.5px/1.3 'Rubik',sans-serif}
  .at-pro b{font-weight:700}.at-pro span{flex:1}
  .at-pro button{flex:none;padding:10px 13px;border-radius:12px;background:#1C6B34;color:#fff;font:700 14px 'Rubik',sans-serif}
  .at-cu{float:right;margin-top:1px;font:500 14px 'Rubik',sans-serif;color:var(--ink-2)}
  .at-ops{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin-top:11px}
  .at-ops.dos{grid-template-columns:repeat(2,minmax(0,1fr))}
  .at-ops.pomos{grid-template-columns:repeat(4,minmax(0,1fr))}
  .at-o{position:relative;display:flex;flex-direction:column;align-items:center;min-width:0;padding:10px 5px 9px;border-radius:17px;background:#fff;border:2px solid var(--line);color:var(--tinta);text-align:center;-webkit-tap-highlight-color:transparent;transition:transform .18s cubic-bezier(.2,1.6,.4,1),background .15s,border-color .15s}
  .at-o:active{transform:scale(.95)}
  .at-o svg.in{display:block;width:100%;height:46px;overflow:visible}
  .at-o b{display:flex;align-items:center;flex:1;margin-top:6px;font:600 13.5px/1.15 'Rubik',sans-serif;text-wrap:balance;overflow-wrap:anywhere}
  .at-o em{margin-top:4px;font:500 13px 'Rubik',sans-serif;color:var(--ink-2)}
  .at-o.on{background:var(--maiz-2);border-color:var(--tinta)}.at-o.on em{color:var(--tinta)}
  .at-o .ok{position:absolute;right:-5px;top:-7px;display:grid;place-items:center;width:25px;height:25px;border-radius:50%;background:var(--tinta);color:var(--maiz)}
  .at-o .ok svg{width:14px;height:14px}
  .dos .at-o{padding:12px 8px 11px}.dos .at-o b{font-size:15.5px}
  .pomos{gap:7px!important}.pomos .at-o{padding-inline:1px}.pomos .at-o b{font-size:13px;letter-spacing:-.01em}
  .pomos .at-o svg.in{height:84px;transform-origin:50% 55%;transition:transform .3s cubic-bezier(.2,1.5,.4,1)}
  .pomos .at-o.on svg.in{transform:rotate(-14deg)}
  .at-lt{margin-top:18px;text-align:left}
  .sheet:has(.at-lt) :is(.pd-name,.pd-price,.pd-desc){display:none}
  .sheet:has(.at-lt) .at-lt+.at-g .opt-title{margin-top:12px}
  .bases .at-o svg{height:112px;width:100%}.bases .at-o .ok svg{height:14px;width:14px}
  .bases .at-o small{margin-top:4px;font:500 13px/1.3 'Rubik',sans-serif;color:var(--ink-2);text-wrap:balance}.bases .at-o.on small{color:var(--tinta)}
  .bases .at-o b{flex:none}.bases .at-o em{margin-top:auto;padding-top:6px;font-size:15px;font-weight:700;color:var(--tinta)}
  .llena .at-o:not(.on){opacity:.5}
  .at-no{animation:at-no .4s 2}
  @keyframes at-no{25%{transform:translateX(-6px)}70%{transform:translateX(6px)}}
  .sheet-foot:has(.at-pago) .btn.av,.sk-taq .sheet:has(.at-arm) .btn.av{color:var(--brand-ink)}
  .sk-taq .sheet:has(.at-pro.si) .btn.av{color:#fff;background:var(--chile)!important}
  .sk-taq .sheet:has(.at-pro.si) .btn.av::before{display:none}

  /* El taco en el carrito */
  .sk-taq .line-img.at-li{background:var(--maiz);overflow:hidden;display:grid;place-items:end center}
  .sk-taq .line-img.at-li svg{width:100%;height:100%}
  .at-cta:focus-visible,.at-tc:focus-visible,.at-b:focus-visible,.at-mix:focus-visible,.at-o:focus-visible,.at-cual button:focus-visible,.at-azar:focus-visible,.at-pro button:focus-visible{outline:3px solid var(--chile);outline-offset:3px}
  .at-tc:focus-visible,.at-mix:focus-visible{outline-color:#fff;outline-offset:-3px;border-radius:16px}

  @media(min-width:760px){
    .at-hero{padding:44px 24px 0;display:grid;grid-template-columns:minmax(0,1fr) 330px;column-gap:30px}
    .at-cab{display:contents}
    .at-txt{position:relative;grid-column:1;grid-row:1}
    .at-tit{font-size:clamp(58px,7.6vw,98px)}
    .at-sub{font-size:19px;margin:18px 0 26px;max-width:36ch}
    .at-torre{position:relative;z-index:1;right:auto;grid-column:2;grid-row:1/3;align-self:end;width:330px;height:470px;margin:0 0 76px}
    .at-barra{grid-column:1;grid-row:2;margin:0;padding:0 0 24px}
    .at-barra::before{inset:142px -100vw 0}
    .at-tc svg{height:176px}.at-tc b{font-size:18px;min-height:40px}.at-tc span{font-size:17.5px;padding:8px 15px}
    body.sk-taq.carta:not(.bookonly) .hero-card{padding:20px max(20px,calc(50% - 644px)) 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
    .sk-taq .hero-actions{margin-top:0}
    .at-h,.sk-taq .section>h2.display{font-size:40px}
    .at-mix{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);align-items:center;gap:26px;padding:26px 30px}
    .at-mix svg{grid-column:2;grid-row:1}
    .at-bj{grid-template-columns:repeat(4,minmax(0,1fr))}
    .sheet:has(.at-arm){max-height:92vh}
  }
  @media(min-width:1024px){.at-corta .shop{grid-template-columns:minmax(0,1fr)!important}}
  @media(min-width:1200px){.at-corta .shop{grid-template-columns:minmax(0,1fr) 308px!important}}
  @media(min-width:760px) and (max-width:1199px){.at-corta .at-bj{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(prefers-reduced-motion:reduce){.at-cae,.at-tiem,.at-no{animation:none!important}.at-tc svg,.at-o,.at-o svg.in,.at-b,.at-arm svg.tw{transition:none!important}}
  `;
  document.head.appendChild(css);
  var f=document.createElement('link'); f.rel='stylesheet'; f.href='https://fonts.googleapis.com/css2?family=Rubik:ital,wght@0,500;0,600;0,700;1,900&display=swap'; document.head.appendChild(f);

  /* ───────── los ingredientes ─────────
     Cada uno es un piso: dibuja de y=0 para arriba, centrado en x=0, con w de medio ancho. h es cuánto sube el piso. */
  function rng(seed){ var h=2166136261; for(var i=0;i<seed.length;i++) h=Math.imul(h^seed.charCodeAt(i),16777619); return function(){ h=Math.imul(h^h>>>15,2246822507); h=Math.imul(h^h>>>13,3266489909); return ((h^=h>>>16)>>>0)/4294967296; }; }
  var K=' stroke="'+INK+'" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"';
  function n1(x){ return Math.round(x*10)/10; }
  /* Piezas repartidas a lo ancho, en dos filas: fn(r,i) dibuja cada una centrada en 0,0 */
  function reparte(w,paso,h,r,fn,fila2){
    var n=Math.max(2,Math.round(w*2/paso)), s='', i, x;
    if(fila2!==0) for(i=0;i<n-1;i++){ x=-w+w*2*(i+1)/n; s+='<g transform="translate('+n1(x+(r()-.5)*5)+' '+n1(-h*.72+(r()-.5)*4)+') rotate('+Math.round((r()-.5)*44)+')">'+fn(r,i+9)+'</g>'; }
    for(i=0;i<n;i++){ x=-w+w*2*(i+.5)/n; s+='<g transform="translate('+n1(x+(r()-.5)*5)+' '+n1(-h*.3+(r()-.5)*4)+') rotate('+Math.round((r()-.5)*40)+')">'+fn(r,i)+'</g>'; }
    return s;
  }
  function trozo(c,l){ return function(r){ return '<path d="M-13-5C-9-12 8-12 13-6 16 1 12 10 4 10-5 12-14 9-14 3Z" fill="'+c+'"'+K+'/><path d="M-8-5C-3-8 3-8 8-5" stroke="'+l+'" stroke-width="2.6" fill="none" stroke-linecap="round"/>'; }; }
  function cubo(c,l,extra){ return function(r){ return '<path d="M-10-4-4-10H10V5L4 10H-10Z" fill="'+c+'"'+K+'/><path d="M-9-4H4L9-9" stroke="'+l+'" stroke-width="2.4" fill="none" stroke-linecap="round"/>'+(extra||''); }; }
  /* Una feta o salsa que se derrite: banda con gotas */
  function derrite(w,c,l,r,largo){
    var d='M'+(-w)+'-14Q0-21 '+w+'-14', n=5, i, x0, x1, y;
    d+='V-3';
    for(i=n;i>0;i--){ x0=-w+w*2*i/n; x1=-w+w*2*(i-1)/n; y=(i%2?largo:2)+r()*5; d+='C'+n1(x0-2)+' '+n1(y)+' '+n1(x1+7)+' '+n1(y)+' '+n1((x0+x1)/2-4)+' '+(i%2?0:-5)+'S'+n1(x1+4)+' -7 '+n1(x1)+'-4'; }
    return '<path d="'+d+'Z" fill="'+c+'"'+K+'/><path d="M'+(-w+9)+'-12Q'+(-w*.4)+'-16 '+n1(w*.15)+'-15" stroke="'+l+'" stroke-width="3.2" fill="none" stroke-linecap="round"/>';
  }
  function chorro(w,c,l,pintas,r){
    w=w-5; var d='M'+(-w)+'-5C'+n1(-w*.85)+'-19 '+n1(-w*.62)+'-17 '+n1(-w*.5)+'-5S'+n1(-w*.12)+' 5 0-8 '+n1(w*.4)+'-18 '+n1(w*.52)+'-4 '+n1(w*.85)+' 2 '+w+'-10M'+n1(-w*.5)+'-5V7M'+n1(w*.55)+'-4V11', s='<path d="'+d+'" fill="none" stroke="'+INK+'" stroke-width="14.5" stroke-linecap="round" stroke-linejoin="round"/><path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M'+(-w+2)+'-8C'+n1(-w*.83)+'-18 '+n1(-w*.7)+'-17 '+n1(-w*.6)+'-11M'+n1(w*.12)+'-13C'+n1(w*.25)+'-17 '+n1(w*.36)+'-15 '+n1(w*.42)+'-10" fill="none" stroke="'+l+'" stroke-width="2.6" stroke-linecap="round"/>';
    if(pintas) [[-.86,-11],[-.5,-2],[-.5,5],[-.14,-3],[.1,-11],[.5,-9],[.55,7],[.8,-4]].forEach(function(q){ s+='<circle cx="'+n1(w*q[0])+'" cy="'+q[1]+'" r="1.5" fill="'+pintas+'"/>'; });
    return s;
  }
  function hoja(r){ return '<path d="M-19 4C-21-2-15-6-12-3-13-10-5-12-2-6 0-13 9-12 9-5 14-9 21-4 18 2 12 9-11 10-19 4Z" fill="#3D8B37"'+K+'/><path d="M-14 3C-4 1 6 1 14 1" stroke="#8CCB6A" stroke-width="2.2" fill="none" stroke-linecap="round"/>'; }
  var ING={
    lomo:{h:21,d:function(w,r){ return reparte(w,25,21,r,trozo('#6F3A21','#B5714A')); }},
    pollo:{h:21,d:function(w,r){ return reparte(w,25,21,r,trozo('#E7A13C','#FFD98F')); }},
    cerdo:{h:21,d:function(w,r){ return reparte(w,25,21,r,trozo('#C9783F','#F0B27E')); }},
    calabaza:{h:21,d:function(w,r){ return reparte(w,23,21,r,cubo('#F07E1B','#FFC079')); }},
    papa:{h:19,d:function(w,r){ return reparte(w,23,19,r,cubo('#F4CE68','#FFF1BF')); }},
    tomate:{h:17,d:function(w,r){ return reparte(w,22,17,r,cubo('#E3331D','#FF9C83')); }},
    azul:{h:18,d:function(w,r){ return reparte(w,22,18,r,cubo('#FAF7EA','#fff','<circle cx="-4" cy="3" r="2.2" fill="#4D7FB8"/><circle cx="4" cy="-1" r="1.7" fill="#4D7FB8"/><circle cx="2" cy="6" r="1.2" fill="#4D7FB8"/>')); }},
    salteado:{h:17,d:function(w,r){ return reparte(w,24,17,r,function(q,i){ var c=i%2?['#D9321C','#FF8D74']:['#F4DFAE','#FFF6DC']; return '<path d="M-15 5C-9-8 9-8 15 4" fill="none" stroke="'+INK+'" stroke-width="10.5" stroke-linecap="round"/><path d="M-15 5C-9-8 9-8 15 4" fill="none" stroke="'+c[0]+'" stroke-width="5.8" stroke-linecap="round"/><path d="M-9-1C-4-5 2-5 6-3" fill="none" stroke="'+c[1]+'" stroke-width="1.8" stroke-linecap="round"/>'; }); }},
    cheddar:{h:13,d:function(w,r){ return derrite(w,'#FF9F1C','#FFD08A',r,15); }},
    queso:{h:13,d:function(w,r){ return derrite(w,'#FFE48A','#FFF8DC',r,11); }},
    lechuga:{h:17,d:function(w){ var d='M'+(-w-6)+'-2', i, n=7, p=(w*2+12)/n; for(i=0;i<n;i++) d+='c'+n1(p*.05)+'-'+(i%2?17:22)+' '+n1(p*.95)+'-'+(i%2?17:22)+' '+n1(p)+' 0'; d+='C'+n1(w*.7)+' 8 '+n1(w*.45)+' 1 '+n1(w*.2)+' 6S'+n1(-w*.3)+' 1 '+n1(-w*.55)+' 6 '+(-w)+' 3 '+(-w-6)+'-2Z'; return '<path d="'+d+'" fill="#8ECB3D"'+K+'/><path d="M'+(-w+6)+'-5q8-6 15 0t15 0 15 0 15 0 15 0 15 0" stroke="#D3F09A" stroke-width="2.6" fill="none" stroke-linecap="round"/>'; }},
    rucula:{h:17,d:function(w,r){ return reparte(w,30,17,r,hoja); }},
    jamon:{h:16,d:function(w,r){ return reparte(w,32,15,r,function(){ return '<path d="M-18 5C-21-5-12-11-2-9 10-12 20-6 18 4 12 9-10 10-18 5Z" fill="#F4919B"'+K+'/><path d="M-11 2C-8-5 4-6 6 0 5 4-1 4-1 0" stroke="#FFD3D6" stroke-width="2.6" fill="none" stroke-linecap="round"/>'; },0); }},
    huevoduro:{h:19,d:function(w,r){ return reparte(w,32,18,r,function(){ return '<ellipse rx="15" ry="11" fill="#fff"'+K+'/><circle cx="1" cy=".5" r="6.4" fill="#FFB81F"/><path d="M-2-3.5C0-5 2-5 4-4" stroke="#FFE7A0" stroke-width="2" fill="none" stroke-linecap="round"/>'; },0); }},
    huevoplancha:{h:15,d:function(w){ return '<path d="M'+(-w-2)+'-6C'+(-w+6)+'-17 '+n1(-w*.4)+'-12 '+n1(-w*.2)+'-15S'+n1(w*.5)+'-17 '+(w-4)+'-12 '+(w+8)+'-2 '+n1(w*.7)+' 1 '+n1(w*.4)+' 9 '+n1(w*.1)+' 3 '+n1(-w*.4)+' 7 '+n1(-w*.6)+' 1 '+(-w-4)+' 2 '+(-w-2)+'-6Z" fill="#fff"'+K+'/><path d="M-19-9C-18-23 18-23 19-9 12-5-12-5-19-9Z" fill="#FFB01A"'+K+'/><path d="M-9-15C-5-18 0-18 3-17" stroke="#FFEBAF" stroke-width="2.8" fill="none" stroke-linecap="round"/>'; }},
    panceta:{h:17,d:function(w,r){ return reparte(w,38,15,r,function(){ return '<path d="M-22 3C-16-8-11 8-4-1S8 7 13-2 20-4 22-3" fill="none" stroke="'+INK+'" stroke-width="14" stroke-linecap="round"/><path d="M-22 3C-16-8-11 8-4-1S8 7 13-2 20-4 22-3" fill="none" stroke="#B02E22" stroke-width="9" stroke-linecap="round"/><path d="M-21 2C-15-8-11 7-4-2S8 6 13-3 20-5 21-4" fill="none" stroke="#FFC7A6" stroke-width="2.8" stroke-linecap="round"/>'; }); }},
    nachos:{h:22,d:function(w,r){ return reparte(w,27,22,r,function(q){ return '<path d="M-14 9-1-13 14 7Q0 12-14 9Z" fill="#FFC531"'+K+'/><circle cx="-3" cy="3" r="1.5" fill="#C77A12"/><circle cx="4" cy="2" r="1.3" fill="#C77A12"/><circle cx="0" cy="-4" r="1.3" fill="#C77A12"/>'; }); }},
    parmesano:{h:14,d:function(w,r){ return reparte(w,27,14,r,function(){ return '<path d="M-15 5C-14-8 10-12 16-2 14 5 4 0-3 3-8 8-13 9-15 5Z" fill="#FFEFAE"'+K+'/><path d="M-8-1C-3-5 5-6 9-3" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/>'; }); }},
    ajo:{h:13,s:1,c:'#FFF8E6',d:function(w,r){ return chorro(w,'#FFF6DF','#fff','#4E9A3C',r); }},
    picante:{h:13,s:1,c:'#D92A14',d:function(w,r){ return chorro(w,'#D92A14','#FF9078','#FFC531',r); }},
    honey:{h:13,s:1,c:'#F5A21B',d:function(w,r){ return chorro(w,'#F5A21B','#FFE3A0','',r); }},
    guaca:{h:15,s:1,c:'#8DB92F',d:function(w,r){ return derrite(w-2,'#8DB92F','#D5EC8F',r,9)+'<circle cx="-30" cy="-8" r="2.6" fill="#5F8A1D"/><circle cx="6" cy="-7" r="2.6" fill="#E3331D"/><circle cx="32" cy="-9" r="2.4" fill="#5F8A1D"/>'; }},
    salsa:{h:13,s:1,c:'#E8703A',d:function(w,r){ return chorro(w,'#E8703A','#FFC3A1','',r); }},
    otro:{h:17,d:function(w,r){ return reparte(w,22,17,r,function(){ return '<circle r="10" fill="#E9B872"'+K+'/><path d="M-4-4C-1-6 2-6 4-4" stroke="#FFE8C4" stroke-width="2.2" fill="none" stroke-linecap="round"/>'; }); }}
  };
  /* Nombre → dibujo. El orden es también el de los pisos: primero la carne, al final la salsa */
  var RE=[
    [/(bola de )?lomo|carne|ternera|bondiola desmechada/,'lomo'],[/pechuga|pollo/,'pollo'],[/cerdo|bondiola|carnitas/,'cerdo'],[/calabaza|zapallo|batata/,'calabaza'],
    [/cebolla|morron|salteado/,'salteado'],[/cheddar/,'cheddar'],[/queso azul|roquefort/,'azul'],[/parmesano/,'parmesano'],[/queso|muzza|tybo/,'queso'],
    [/lechuga/,'lechuga'],[/rucula/,'rucula'],[/tomate/,'tomate'],[/huevo a la plancha|huevo frito/,'huevoplancha'],[/huevo/,'huevoduro'],[/jamon/,'jamon'],
    [/papa/,'papa'],[/panceta|bacon/,'panceta'],[/nacho/,'nachos'],
    [/salsa de ajo|alioli/,'ajo'],[/salsa picante/,'picante'],[/salsa honey|salsa de miel/,'honey'],[/guacamole|palta/,'guaca']
  ], ORDEN={}; RE.forEach(function(x,i){ ORDEN[x[1]]=i; });
  ORDEN.queso=5.5; ORDEN.azul=12.5; ORDEN.parmesano=12.6; ORDEN.salsa=19;
  function pl(t){ return String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,''); }
  function ingDe(nombre){ var n=pl(nombre); for(var i=0;i<RE.length;i++) if(RE[i][0].test(n)) return RE[i][1]; return /salsa|aderezo/.test(n)?'salsa':'otro'; }
  function ingDeTexto(t){ var n=pl(t), out=[]; RE.forEach(function(x){
    var m=x[1]==='queso'?n.replace(/queso azul/g,''):n; if(x[1]==='huevoduro') m=m.replace(/huevo (a la plancha|frito)/g,'');
    if(x[0].test(m)&&out.indexOf(x[1])<0) out.push(x[1]); }); return out; }

  /* ───────── productos ───────── */
  function corto(n){ var t=String(n||'').replace(/^tacos?\s+(de\s+)?/i,'').trim()||String(n||''); return t.charAt(0).toUpperCase()+t.slice(1); }
  function dice(p){ return pl((p.name||'')+' '+(p.top||'')+' '+(p.category||'')); }
  /* Los que trae un surtido: los otros tacos que nombra su descripción */
  function surtidoDe(p){
    if(!p||!/taco/.test(dice(p))) return null;
    var d=pl(p.description), l=S.products.filter(function(x){ return x!==p&&/taco/.test(dice(x))&&corto(x.name).length>3&&d.indexOf(pl(corto(x.name)))>=0; });
    return l.length>1?l.sort(function(a,b){ return d.indexOf(pl(corto(a.name)))-d.indexOf(pl(corto(b.name))); }):null;
  }
  function esTaco(p){ return !!p&&!p.isGroup&&/taco/.test(dice(p))&&!surtidoDe(p); }
  function tacos(){ return S.products.filter(esTaco); }
  function surtido(){ return S.products.filter(function(p){ return !p.isGroup&&surtidoDe(p); })[0]; }
  function fijo(g){ return Number(g.min)>0&&(Number(g.max)||1)===1; }
  function esSalsas(g){ return (g.options||[]).length>0&&g.options.every(function(o){ return ING[ingDe(o.name)].s; }); }
  function opc(g,id){ return (g.options||[]).filter(function(o){ return o.id===id; })[0]; }

  /* Los pisos de un taco, de abajo para arriba. elegidos: {grupo:[opciones]}; huecos: marca lo que falta elegir */
  function pisos(p,elegidos,o){
    o=o||{}; elegidos=elegidos||{}; var gs=extrasFor(p,p), fijos=gs.filter(fijo), dep={}, l=[];
    fijos.forEach(function(g){ g.options.forEach(function(x){ dep[ingDe(x.name)]=1; }); });
    ingDeTexto(p.description).forEach(function(k){ if(!dep[k]) l.push({k:k,t:'',ord:ORDEN[k]}); });
    if(!l.length) l.push({k:'otro',t:'',ord:0});
    fijos.forEach(function(g){
      var id=(elegidos[g.id]||[])[0], x=opc(g,id), ord=ORDEN[ingDe(g.options[0].name)]||9;
      if(x) l.push({k:ingDe(x.name),t:x.name,g:g.id,id:x.id,ord:ord});
      else if(o.huecos) l.push({k:'?',t:String(g.name).replace(/[¿?]/g,''),ord:ord});
      else if(o.muestra) l.push({k:ingDe(g.options[0].name),t:'',ord:ord});
    });
    l.sort(function(a,b){ return a.ord-b.ord; });
    if(o.sinSalsa) l=l.filter(function(x){ return !ING[x.k]||!ING[x.k].s; });
    // Los toppings, uno arriba del otro en el orden en que se eligieron
    var pila=[]; gs.forEach(function(g){ if(!fijo(g)) (elegidos[g.id]||[]).forEach(function(id){ var x=opc(g,id); if(x) pila.push({k:ingDe(x.name),t:x.name,g:g.id,id:x.id,extra:1}); }); });
    var orden=o.orden||[]; pila.sort(function(a,b){ var i=orden.indexOf(a.g+':'+a.id), j=orden.indexOf(b.g+':'+b.id); return (i<0?99:i)-(j<0?99:j); });
    return l.concat(pila);
  }

  /* ───────── el taco ─────────
     Visto de frente, como en sus fotos: la tortilla en U y los pisos adentro. Lo que no entra, sigue para arriba. */
  var U='M-60-124C-60-58-48 0 0 0S60-58 60-124', BORDE=-124, uid=0;
  function medio(y){ return y<-104?56:Math.min(56,19+39*Math.sqrt(Math.max(0,1-Math.pow((104+y)/104,2)))); }
  /* Devuelve {s, alto, marcas}: el dibujo con el piso en y=0 */
  function taco(l,o){
    o=o||{}; var id='atc'+(++uid), y=-9, dentro='', arriba='', marcas=[], ex=0;
    l.forEach(function(x,i){
      var fx=ING[x.k], h=fx?fx.h:19, fuera=y-h*.5<BORDE+8, alto=Math.max(0,-y+BORDE), w=fuera?Math.max(42,57-alto*.06):medio(y), sway=x.extra&&fuera?Math.sin(ex*1.35+.5)*Math.min(6,1.5+ex*.6):0; if(x.extra) ex++;
      var s=fx?fx.d(w,rng(x.k+i%3)):'<rect x="'+(-w+5)+'" y="-18" width="'+(w*2-10)+'" height="16" rx="8" fill="#fff" fill-opacity=".9" stroke="'+INK+'" stroke-width="2.4" stroke-dasharray="6 5"/><text y="-5.5" text-anchor="middle" font-family="Rubik,sans-serif" font-size="13" font-weight="700" fill="'+INK+'">?</text>';
      var nuevo=o.nuevos&&o.nuevos.indexOf(x.g+':'+x.id)>=0;
      s='<g transform="translate('+n1(sway)+' '+n1(y)+')"'+(o.quita&&x.g?' class="at-q" data-act="pd-extra" data-g="'+esc(x.g)+'" data-id="'+esc(x.id)+'"':o.quita&&fx?' data-at-base="1"':'')+'>'+(o.quita&&x.g?'<title>Sacar '+esc(x.t)+'</title>':'')+'<g'+(nuevo||o.entra?' class="at-cae"'+(o.entra?' style="animation-delay:'+(i*45)+'ms"':''):'')+'>'+s+'</g></g>';
      // Las salsas caen sobre el piso de abajo; lo demás se apila
      if(fuera) arriba+=s; else dentro+=s;
      y-=h; marcas.push(y);
    });
    var top=Math.min(y,BORDE);
    var s='<clipPath id="'+id+'"><path d="'+U+'V-400H-60Z"/></clipPath>'
      // La pared de atrás de la tortilla, redonda como en sus fotos
      +'<path d="M-60-124C-50-148 4-158 46-148 82-142 98-122 97-98 95-56 72-18 30-7L0 0Z" fill="#E39A22"'+K+'/><path d="M-60-124C-48-142 4-150 44-140L60-124V-90H-60Z" fill="#A8620F"/>'
      +'<path d="'+U+'Z" fill="#7B3F14"/>'
      +'<g class="'+(o.nuevos&&o.nuevos.length&&!o.entra?'at-tiem':'')+'"><g clip-path="url(#'+id+')">'+dentro+'</g>'+arriba+'</g>'
      +'<path d="'+U+'" fill="none" stroke="'+INK+'" stroke-width="17.5" stroke-linecap="round"/><path d="'+U+'" fill="none" stroke="#FFC13B" stroke-width="12" stroke-linecap="round"/>'
      +'<path d="M-62-114C-61-57-49-3-2-3" fill="none" stroke="#FFE08E" stroke-width="2.6" stroke-linecap="round"/>'
      +[[-60,-105],[-58,-80],[-54,-54],[-45,-29],[-27,-9],[2,1],[30,-11],[45,-31],[54,-56],[59,-82],[60,-106]].map(function(q,i){ return '<ellipse cx="'+q[0]+'" cy="'+q[1]+'" rx="'+(i%2?2.4:1.7)+'" ry="1.6" fill="#B9660D"/>'; }).join('')
      +[[75,-121],[84,-101],[74,-86],[80,-67],[68,-53],[66,-33]].map(function(q){ return '<circle cx="'+q[0]+'" cy="'+q[1]+'" r="1.9" fill="#A35F0B"/>'; }).join('');
    return {s:s,alto:-top,marcas:marcas};
  }
  function vacio(){ return '<path d="'+U+'" fill="none" stroke="'+INK+'" stroke-opacity=".38" stroke-width="5" stroke-dasharray="9 10" stroke-linecap="round"/>'; }
  function svg(t,vb,cls,alt){ return '<svg'+(cls?' class="'+cls+'"':'')+' viewBox="'+vb+'" preserveAspectRatio="xMidYMax meet"'+(alt?' role="img" aria-label="'+esc(alt)+'"':' aria-hidden="true"')+'>'+t+'</svg>'; }
  function solo(p,alto){ var t=taco(pisos(p,{},{muestra:1})); return svg(t.s,'-72 '+(-(alto||Math.max(172,t.alto+22)))+' 176 '+((alto||Math.max(172,t.alto+22))+10)); }
  /* El medidor de la pared: una rayita por piso y la línea que marca hasta dónde llega */
  function medidor(t,x,n){
    var s='<path d="M'+x+' 0V'+n1(-t.alto-4)+'" stroke="'+INK+'" stroke-width="3" stroke-linecap="round"/>';
    t.marcas.forEach(function(y,i){ s+='<path d="M'+x+' '+n1(y)+'h'+((i+1)%5?9:17)+'" stroke="'+INK+'" stroke-width="3" stroke-linecap="round"/>'; });
    return s+'<path d="M'+(x+4)+' '+n1(-t.alto-4)+'H100" stroke="'+INK+'" stroke-width="2.6" stroke-dasharray="3 7" stroke-linecap="round"/>'
      +'<g transform="translate('+x+' '+n1(-t.alto-4)+')"><path d="M-46-17H2L13 0 2 17H-46Q-52 17-52 11V-11Q-52-17-46-17Z" fill="'+INK+'"/><text x="-21" y="7" text-anchor="middle" font-family="Rubik,sans-serif" font-style="italic" font-weight="900" font-size="21" fill="#FFD668">'+n+'</text></g>';
  }

  /* ───────── armar ───────── */
  var antes=[], orden=[], chica=false, deQuien='', mandoAzar=0;
  /* "Armá tu taco": la ficha que arranca sin base elegida. Vale mientras S.pdExtras sea el mismo objeto con que se abrió */
  var marca=null;
  function libre(){ return marca&&marca.ex===S.pdExtras?marca:null; }
  function abrirLibre(){ var l=disponibles(); if(!l.length) return; abrir(l[0],1,{base:false}); }
  function disponibles(){ return tacos().filter(function(x){ return x.inStock!==false; }); }
  function extras(ex){ var m=libre(); S.pdExtras=ex; if(m) m.ex=ex; }
  function abierta(){ return $('#productSheet').classList.contains('show'); }
  function elegidas(p){ var l=[]; extrasFor(p,p).forEach(function(g){ (S.pdExtras[g.id]||[]).forEach(function(id){ l.push(g.id+':'+id); }); }); return l; }
  function total(u,q){ return money(u*q); }
  function promoDe(p){ return allCombos().filter(function(c){ return c.ratio===undefined&&c.groups.length===1&&c.groups[0].productIds.length===1&&c.groups[0].productIds[0]===p.id&&c.groups[0].qty>1&&promoSaves(c); })[0]; }
  function enPedido(p,c){ var l=promoLines().filter(function(x){ return x.name===c.name&&x.price===c.price; })[0]; return l&&l.missing?c.groups[0].qty-l.missing:0; }
  /* Cuánto baja el pedido si se agregan estos: la misma cuenta del carrito */
  function baja(p){ return Math.max(0,applyCombos(comboLines().concat([{key:'~nuevo',productId:p.id,quantity:S.pdQty,price:Number(p.price)}]),allCombos()).uses.reduce(function(a,u){ return a+u.discount; },0)-promoDiscount()); }

  function top(p){
    var mix=surtidoDe(p); if(!mix&&!esTaco(p)) return '';
    var nuevo=!abierta()||deQuien!==p.id&&deQuien==='', ahora=elegidas(p);
    if(!abierta()){ antes=ahora.slice(); orden=[]; chica=false; nuevo=true; }
    deQuien=p.id; var lb=mix?null:libre(), sin=lb&&!lb.base;
    orden=orden.filter(function(k){ return ahora.indexOf(k)>=0; }); ahora.forEach(function(k){ if(orden.indexOf(k)<0) orden.push(k); });
    var caen=ahora.filter(function(k){ return antes.indexOf(k)<0; }); antes=ahora;
    var cuerpo, est;
    if(sin){
      cuerpo=svg(taco([],{}).s+tabla(-600,1200),'-176 -210 352 222','tw','Tortilla vacía');
      est='<b>Tortilla lista</b>¿Con qué la llenamos?';
    } else if(mix){
      var gs=extrasFor(p,p), verde=gs.filter(function(g){ return fijo(g)&&!esSalsas(g); }), sal=gs.filter(esSalsas)[0], salsa=sal&&opc(sal,(S.pdExtras[sal.id]||[])[0]);
      cuerpo=svg(mix.map(function(x,i){
        // Cada taco del surtido lleva lo que se eligió, si ese taco también lo ofrece
        var el={}; extrasFor(x,x).filter(fijo).forEach(function(g){ if(S.pdExtras[g.id]) el[g.id]=S.pdExtras[g.id]; else if(!verde.some(function(v){ return v.id===g.id; })) el[g.id]=[g.options[0].id]; });
        var l=pisos(x,el,{sinSalsa:!!sal,huecos:0}), nv=[];
        extrasFor(x,x).filter(fijo).forEach(function(g){ if(verde.some(function(v){ return v.id===g.id; })&&!el[g.id]) l.splice(Math.min(l.length,2),0,{k:'?',t:g.name}); });
        if(salsa) l.push({k:ingDe(salsa.name),t:salsa.name,g:sal.id,id:salsa.id,ord:99});
        return '<g transform="translate('+(i*150-(mix.length-1)*75-12)+' 0)">'+taco(l,{nuevos:caen,quita:1,entra:nuevo}).s+'</g>'; }).join('')+tabla(-330,660),'-320 -186 640 210','tw',p.name);
      var f=faltan(p); est='<b>'+mix.length+' tacos</b>'+(f.length?'uno de cada. Te queda'+(f.length>1?'n '+f.length+' cosas':' una cosa')+' por elegir':'¡Surtido listo!');
    } else {
      var l=pisos(p,S.pdExtras,{huecos:1,orden:orden}), n=l.filter(function(x){ return x.k!=='?'; }).length, ex=l.filter(function(x){ return x.extra; }).length, t=taco(l,{nuevos:caen,quita:1,entra:nuevo}), H=Math.max(214,t.alto+34);
      cuerpo=svg(medidor(t,-118,n)+t.s+tabla(-600,1200),'-176 '+(-H)+' 352 '+(H+12),'tw',p.name+', '+n+' pisos');
      var gr=extrasFor(p,p).filter(function(g){ return !fijo(g); }), lleno=gr.length&&gr.every(function(g){ return (S.pdExtras[g.id]||[]).length>=Math.min(Number(g.max)||1,g.options.length); });
      est='<b>'+n+' pisos</b>'+(faltan(p).length&&!ex?'y te falta elegir '+esc(nombreG(faltan(p)[0])):!ex?(gr.length?'¿Lo hacemos más alto?':''):lleno?'¡No entra nada más!':ex<3?'Va creciendo…':ex<6?'¡Alto taco!':'¡Altísimo! Abrí grande la boca');
    }
    var h='<div class="at-arm'+(mix?' mix':'')+(chica?' chica':'')+'">'
      +cuerpo+'<div class="at-est" role="status"><span>'+est+'</span>'
      +'<button class="at-azar" data-at-azar="1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="3"/></svg>Sorprendeme</button>'+'</div></div>';
    var hnos=mix?[]:tacos().filter(function(x){ return x.inStock!==false; });
    if(lb) h+='<h2 class="at-h at-lt">Armá tu taco</h2><div class="at-g" data-at-g="~base"><p class="opt-title"><span class="at-cu">'+(sin?'Elegí 1':'')+'</span>La base</p><div class="at-ops dos bases">'+hnos.map(function(x){ var on=!sin&&x===p;
        return '<button class="at-o'+(on?' on':'')+'" aria-pressed="'+on+'" data-at-cual="'+esc(x.id)+'">'+solo(x)+'<b>'+esc(corto(x.name))+'</b><small>'+esc(lleva(x))+'</small><em>'+money(x.price)+'</em>'+(on?'<span class="ok">'+ic('check')+'</span>':'')+'</button>'; }).join('')+'</div></div>';
    else if(hnos.length>1&&hnos.length<6) h+='<div class="at-cual" role="group" aria-label="Qué taco">'+hnos.map(function(x){ return '<button class="'+(x===p?'on':'')+'" aria-pressed="'+(x===p)+'" data-at-cual="'+esc(x.id)+'">'+esc(corto(x.name))+'<em>'+money(x.price)+'</em></button>'; }).join('')+'</div>';
    var c=mix||sin?null:promoDe(p);
    if(c){ var q=c.groups[0].qty, hay=enPedido(p,c), fa=q-hay, b=baja(p);
      h+=b>0.005?'<div class="at-pro si"><span><b>'+esc(nice(c.name))+' por '+money(c.price)+'</b> Ahorrás '+money(b)+'.</span></div>'
        :'<div class="at-pro"><span>'+(hay?'Ya tenés '+hay+'. Con '+fa+' más, los '+q+' salen <b>'+money(c.price)+'</b>':'Los '+q+' te salen <b>'+money(c.price)+'</b>, ahorrás '+money(q*p.price-c.price))+'</span><button data-at-promo="'+fa+'">Llevar '+fa+'</button></div>'; }
    return h;
  }
  /* Los dos o tres ingredientes que definen una base, sacados de su descripción */
  var DICE={lomo:'lomo',pollo:'pollo',cerdo:'cerdo',calabaza:'calabaza',salteado:'salteado de verduras',cheddar:'cheddar',queso:'queso',tomate:'tomate',huevoduro:'huevo',jamon:'jamón',panceta:'panceta',nachos:'nachos',ajo:'salsa de ajo',picante:'salsa picante',honey:'salsa honey',guaca:'guacamole'};
  function lleva(p){ var l=pisos(p,{},{}).map(function(x){ return x.k; }), f=l.filter(function(k){ return DICE[k]; }), sal=f.filter(function(k){ return ING[k].s; }).slice(0,1), r=f.filter(function(k){ return !ING[k].s&&k!=='salteado'; }); r=r.slice(0,1).concat(r.slice(1).reverse().slice(0,2)); if(r.length<2&&f.indexOf('salteado')>=0) r.push('salteado'); return r.concat(sal).map(function(k,i){ return i?DICE[k]:DICE[k].charAt(0).toUpperCase()+DICE[k].slice(1); }).join(', ').replace(/, ([^,]*)$/,' y $1'); }
  function tabla(x,w,h){ return '<rect x="'+x+'" y="4" width="'+w+'" height="'+(h||40)+'" fill="'+INK+'"/>'; }
  function nombreG(g){ return String(g.name).replace(/[¿?]/g,'').replace(/ a elecci[oó]n/i,'').trim().toLowerCase(); }
  function faltan(p){ return extrasFor(p,p).filter(function(g){ return Number(g.min)>0&&!(S.pdExtras[g.id]||[]).length; }); }

  /* El pomo de cada salsa */
  function pomo(k,nom){ var c=(ING[k]&&ING[k].c)||'#E8703A';
    return '<svg class="in" viewBox="-30 -92 60 94" aria-hidden="true"><path d="M-5-74-3-90H3L5-74Z" fill="'+c+'"'+K+'/><path d="M-15-62C-15-74 15-74 15-62Z" fill="'+c+'"'+K+'/><path d="M-19-56Q-19-62-13-62H13Q19-62 19-56V-6Q19 0 13 0H-13Q-19 0-19-6Z" fill="'+c+'"'+K+'/><path d="M-12-54V-8" stroke="#fff" stroke-opacity=".55" stroke-width="4" stroke-linecap="round"/><rect x="-19" y="-42" width="38" height="24" fill="#fff"'+K+'/>'
      +(k==='picante'?'<path d="M-9-35C-4-33 4-33 8-27 1-24-8-27-9-35Z" fill="#D92A14"/><path d="M-9-35-12-38" stroke="#3D8B37" stroke-width="3" stroke-linecap="round"/>':k==='honey'?'<path d="M0-38C6-31 7-29 7-27A7 6 0 0 1-7-27C-7-29-6-31 0-38Z" fill="#F5A21B"/>':k==='guaca'?'<ellipse cy="-30" rx="7" ry="9" fill="#5F8A1D"/><ellipse cy="-29" rx="5" ry="7" fill="#D5EC8F"/><circle cy="-27" r="3" fill="#7B4A1E"/>':k==='ajo'?'<path d="M0-39C1-35 8-32 7-27 6-22-6-22-7-27-8-32-1-35 0-39Z" fill="#FFF3D6" stroke="'+INK+'" stroke-width="1.8"/><path d="M0-35V-23" stroke="'+INK+'" stroke-width="1.2"/>':'<circle cy="-30" r="6" fill="'+c+'"/>')+'</svg>'; }
  function muestra(k){ return '<svg class="in" viewBox="-52 -38 104 46" aria-hidden="true">'+(ING[k]||ING.otro).d(42,rng(k))+'</svg>'; }
  function grupo(p,g,picked){
    if(!esTaco(p)&&!surtidoDe(p)) return null;
    if(libre()&&!libre().base) return '';
    var max=Math.max(1,Number(g.max)||1), sal=esSalsas(g), req=Number(g.min)>0, ops=g.options||[], llena=max>1&&picked.length>=max;
    return '<div class="at-g" data-at-g="'+esc(g.id)+'"><p class="opt-title"><span class="at-cu">'+(max===1?(req?(picked.length?'':'Elegí 1'):'Opcional'):picked.length?picked.length+' de '+Math.min(max,ops.length):'Hasta '+Math.min(max,ops.length))+'</span>'+esc(g.name)+'</p>'
      +'<div class="at-ops'+(sal?' pomos':ops.length===2?' dos':'')+(llena?' llena':'')+'">'+ops.map(function(o){
        var on=picked.indexOf(o.id)>=0, k=ingDe(o.name);
        return '<button class="at-o'+(on?' on':'')+'" aria-pressed="'+on+'" data-act="pd-extra" data-g="'+esc(g.id)+'" data-id="'+esc(o.id)+'">'+(sal?pomo(k):muestra(k))+'<b>'+esc(o.name)+'</b>'+(Number(o.price)>0?'<em>+ '+money(o.price)+'</em>':'')+(on?'<span class="ok">'+ic('check')+'</span>':'')+'</button>';
      }).join('')+'</div></div>';
  }
  function guardaNota(){ var n=$('#pdNote'); S.pdNote=n?n.value:null; }
  /* Volver a dibujar la ficha sin perder el lugar de la lista */
  function dibujar(){ guardaNota(); renderProductSheet(S.openProduct); }
  function abrir(p,q,m){
    if(!p) return; S.openProduct=p.id; S.pdQty=q||1; S.pdOpt=null; S.pdExtras={}; marca=m?{ex:S.pdExtras,base:m.base}:null; S.pdHalfOn=false; S.pdHalf=null; renderProductSheet(p.id); openSheet('productSheet');
  }
  function azar(p){
    var ex={};
    extrasFor(p,p).forEach(function(g){
      var ops=g.options.slice(), n=fijo(g)?1:esSalsas(g)?1:2+Math.floor(Math.random()*2), el=[];
      n=Math.min(n,Math.max(1,Number(g.max)||1),ops.length);
      while(el.length<n) el.push(ops.splice(Math.floor(Math.random()*ops.length),1)[0].id);
      ex[g.id]=el;
    });
    antes=[]; orden=[]; extras(ex);
  }

  /* Lleva la ficha hasta un grupo de opciones */
  function alPaso(g,sacude){
    var el=g&&document.querySelector('[data-at-g="'+g.id+'"]'); if(!el) return false;
    // Se descuenta el taco fijo de arriba (al achicarse corre la lista lo mismo que se achica)
    var b=el.closest('.sheet-body'), arm=b.querySelector('.at-arm');
    b.scrollTo({top:b.scrollTop+el.getBoundingClientRect().top-b.getBoundingClientRect().top-arm.offsetHeight-8,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
    if(sacude){ el.classList.remove('at-no'); void el.offsetWidth; el.classList.add('at-no'); }
    return true;
  }
  // En captura: si falta elegir algo obligatorio, se muestra dónde en vez de un cartel
  document.addEventListener('click',function(e){
    var t=e.target.closest&&e.target.closest('[data-act="pd-add"]'), p=t&&S.byId[S.openProduct]; if(!p||!esTaco(p)&&!surtidoDe(p)) return;
    if(alPaso(libre()&&!libre().base?{id:'~base'}:faltan(p)[0],true)){ e.stopPropagation(); e.preventDefault(); }
  },true);
  document.addEventListener('click',function(e){
    var t=e.target.closest&&e.target.closest('[data-at-cual],[data-at-azar],[data-at-promo],[data-at-base],[data-at-bandeja],[data-at-libre]'); if(!t) return;
    var a=function(k){ return t.getAttribute(k); }, primera=false;
    if(a('data-at-bandeja')) return abrir(S.byId[a('data-at-bandeja')],Number(a('data-at-q')));
    if(a('data-at-libre')) return abrirLibre();
    var p=S.byId[S.openProduct]; if(!p) return;
    if(a('data-at-base')) return toast('Si no lo querés, avisanos en la aclaración');
    if(a('data-at-promo')) S.pdQty=Number(a('data-at-promo'))||1;
    if(a('data-at-azar')){ if(libre()&&!libre().base){ var ds=disponibles(); p=ds[Math.floor(Math.random()*ds.length)]; S.openProduct=p.id; libre().base=true; } azar(p); }
    if(a('data-at-cual')){
      // Cambiar de taco conserva lo elegido que el otro también ofrece
      var q=S.byId[a('data-at-cual')], ex={}; if(!q||q===p&&!(libre()&&!libre().base)) return; if(libre()&&!libre().base){ libre().base=true; primera=true; }
      extrasFor(q,q).forEach(function(g){ if(S.pdExtras[g.id]) ex[g.id]=S.pdExtras[g.id].filter(function(id){ return opc(g,id); }); });
      extras(ex); S.openProduct=q.id;
    }
    dibujar();
    if(primera) alPaso(extrasFor(q,q)[0]);
  });
  // Al bajar por los toppings el taco se achica para dejar lugar
  document.addEventListener('scroll',function(e){
    var b=e.target; if(!b.classList||!b.classList.contains('sheet-body')) return;
    var el=b.querySelector('.at-arm'); if(!el) return;
    var c=chica?b.scrollTop>16:b.scrollTop>110; if(c!==chica){ chica=c; el.classList.toggle('chica',c); }
  },true);

  /* ───────── página ───────── */
  function bandejas(){
    return allCombos().filter(promoSaves).map(function(c){ var p=c.ratio===undefined&&c.groups.length===1&&c.groups[0].productIds.length===1&&S.byId[c.groups[0].productIds[0]]; return p&&esTaco(p)&&c.groups[0].qty<=6?{c:c,p:p}:null; });
  }
  function bandeja(x){
    var c=x.c, p=x.p, q=c.groups[0].qty, hay=enPedido(p,c), lleva=promoLines().filter(function(l){ return l.name===c.name&&l.price===c.price; })[0], veces=lleva?lleva.times:0, s='', i, paso=102, W=(q-1)*paso+178;
    var t=taco(pisos(p,{},{muestra:1})).s;
    for(i=0;i<q;i++) s+='<g transform="translate('+(70+i*paso)+' 0)">'+(hay&&i>=hay?vacio():t)+'</g>';
    s+='<path d="M2 12H'+(W-2)+'" stroke="'+INK+'" stroke-width="9" stroke-linecap="round"/>';
    return '<button class="at-b'+(hay||veces?' va':'')+'" data-at-bandeja="'+esc(p.id)+'" data-at-q="'+(hay?q-hay:q)+'"'+(p.inStock===false?' disabled':'')+'>'+svg(s,'0 -174 '+W+' 194')
      +'<b>'+esc(nice(c.name))+'</b><span class="pr">'+money(c.price)+' <s>'+money(q*p.price)+'</s></span><small>'+(hay?'Tenés '+hay+', sumá '+(q-hay)+' más':veces?'¡Ya la tenés en tu pedido!':'Ahorrás '+money(q*p.price-c.price))+'</small></button>';
  }
  function bloqueBandejas(){
    var b=bandejas().filter(Boolean); if(!b.length) return '';
    return '<h2 class="at-h">Bandeja de '+(b.every(function(x){ return x.c.groups[0].qty===b[0].c.groups[0].qty; })?b[0].c.groups[0].qty:'tacos')+'</h2><p class="at-p">Del mismo taco, y a cada uno le ponés los toppings que quieras.</p><div class="at-bj">'+b.map(bandeja).join('')+'</div>';
  }
  function lista(){
    var todas=bandejas(), h='', m=surtido(), mix=m&&m.inStock!==false&&surtidoDe(m);
    document.body.classList.toggle('at-band',todas.length>0&&todas.every(Boolean));
    if(todas.length&&todas.every(Boolean)) h+='<section class="at-sec" id="atBj">'+bloqueBandejas()+'</section>';
    if(mix) h+='<button class="at-mix" data-act="product" data-id="'+esc(m.id)+'">'+svg(mix.map(function(x,i){ return '<g transform="translate('+(74+i*112)+' 0)">'+taco(pisos(x,{},{muestra:1})).s+'</g>'; }).join('')+'<path d="M-4 12H'+(mix.length*112+60)+'" stroke="'+INK+'" stroke-width="11" stroke-linecap="round"/>','-4 -174 '+(mix.length*112+70)+' 196')
      +'<span><b class="at-h" style="display:block">¿No podés elegir?</b><p>'+mix.length+' tacos, uno de cada: '+esc(mix.map(function(x){ return corto(x.name).toLowerCase(); }).join(', ').replace(/, ([^,]*)$/,' y $1'))+'.</p><span class="pie"><b>'+money(m.price)+'</b><i>Probar todos</i></span></span></button>';
    return h;
  }
  // Las bandejas muestran lo que ya está en el pedido: se actualizan con cada cambio del carrito
  if(typeof window.setQty==='function'){ var orig=window.setQty; window.setQty=function(){ var r=orig.apply(this,arguments), el=$('#atBj'); if(el) el.innerHTML=bloqueBandejas(); return r; }; }

  /* La torre de la portada: el primer taco con toppings de su propia carta */
  function torre(){
    var p=tacos().filter(function(x){ return extrasFor(x,x).some(function(g){ return !fijo(g); }); })[0]; if(!p) return '';
    var ex={}; extrasFor(p,p).forEach(function(g){ ex[g.id]=fijo(g)?[g.options[0].id]:g.options.filter(function(o){ return !/azul|papa/i.test(o.name); }).slice(0,esSalsas(g)?2:6).map(function(o){ return o.id; }); });
    var ord=[]; Object.keys(ex).forEach(function(g){ ex[g].forEach(function(id){ ord.push(g+':'+id); }); });
    var l=pisos(p,ex,{orden:ord}), t=taco(l,{entra:1});
    return svg(medidor(t,-112,l.length)+t.s+tabla(-124,2000,11),'-168 '+n1(-t.alto-26)+' 280 '+n1(t.alto+40),'at-torre');
  }
  function frase(){
    var tp=0, sa=0; tacos().forEach(function(p){ var a=0,b=0; extrasFor(p,p).forEach(function(g){ if(fijo(g)) return; var m=Math.min(Number(g.max)||1,g.options.length); if(esSalsas(g)) b+=m; else a+=m; }); tp=Math.max(tp,a); sa=Math.max(sa,b); });
    return 'Elegí tu taco'+(tp||sa?' y apilale '+(tp?'hasta '+tp+' toppings':'')+(tp&&sa?' y ':'')+(sa?sa+' salsas':''):'')+'.';
  }

  window.VENTRA_SKIN={
    dress:function(){ var b=document.body; b.classList.remove('pt-hojas','pt-puntos'); b.classList.add('sk-taq'); b.classList.toggle('at-corta',S.products.length<=10); $('#metaTheme').setAttribute('content','#FFFFFF'); },
    hero:function(){
      var c=C(), l=tacos().slice(0,4);
      return '<div class="at-hero"><div class="at-pared"></div><div class="at-cab"><div class="at-txt"><p class="at-tit">'+esc(c.line1||'¿Qué tan alto')+' '+esc(c.line2||'lo querés?')+'</p><p class="at-sub">'+esc(c.sub||frase())+'</p>'+(l.length?'<button class="at-cta" data-at-libre="1">Armá tu taco</button>':'')+'</div>'+torre()+'</div>'
        +(l.length?'<div class="at-barra"><div class="at-fila" style="grid-template-columns:repeat('+l.length+',minmax(0,1fr))">'+l.map(function(p){
          return '<button class="at-tc" data-act="product" data-id="'+esc(p.id)+'"'+(p.inStock===false?' disabled':'')+' aria-label="Armar '+esc(p.name)+', '+money(p.price)+'">'+solo(p,178)+'<b>'+esc(corto(p.name))+'</b><span>'+(p.inStock===false?'Hoy no hay':money(p.price))+'</span></button>'; }).join('')+'</div></div>':'')+'</div>';
    },
    reloj:function(){ return ''; },
    builder:function(){ return false; }, bowl:function(){ return ''; }, mini:function(){ return ''; },
    cut:function(){ return null; },
    pdTop:function(p){ return top(p); },
    group:grupo,
    /* Lo que dice el botón: qué falta elegir o, con la promo, el precio ya descontado */
    falta:function(p){
      if(!esTaco(p)&&!surtidoDe(p)) return '';
      if(libre()&&!libre().base) return 'Elegí la base';
      var f=faltan(p)[0]; if(f) return 'Elegí '+nombreG(f);
      var b=baja(p); if(!(b>0.005)) return '';
      var u=Number(p.price); extrasFor(p,p).forEach(function(g){ (S.pdExtras[g.id]||[]).forEach(function(id){ var o=opc(g,id); if(o) u+=Number(o.price)||0; }); });
      return 'Agregar '+money(u*S.pdQty-b);
    },
    nota:function(p){ return esTaco(p)||surtidoDe(p)?'Ej: uno sin cebolla':''; },
    /* En el carrito, el taco tal como lo armaron */
    lineImg:function(x){
      var mix=surtidoDe(x.p); if(!mix&&!esTaco(x.p)) return '';
      var ex={}, ord=[]; x.extras.forEach(function(e){ var i=String(e.id).indexOf(':'), g=String(e.id).slice(0,i), id=String(e.id).slice(i+1); (ex[g]=ex[g]||[]).push(id); ord.push(g+':'+id); });
      if(mix) return '<div class="line-img at-li">'+svg(mix.slice(0,4).map(function(y,i){ return '<g transform="translate('+(i%2?84:-96)+' '+(i<2?-186:0)+')">'+taco(pisos(y,ex,{muestra:1})).s+'</g>'; }).join(''),'-200 -376 404 394')+'</div>';
      var t=taco(pisos(x.p,ex,{orden:ord})), H=Math.max(166,t.alto+20);
      return '<div class="line-img at-li">'+svg(t.s,'-86 '+(-H)+' 204 '+(H+8))+'</div>';
    },
    listTop:lista,
    /* Los tacos primero, después lo demás como venía */
    cats:function(list){ var de=function(c){ return S.products.some(function(p){ return p.top===c&&esTaco(p); })?0:1; }; return list.map(function(c,i){ return [c,i]; }).sort(function(a,b){ return de(a[0])-de(b[0])||a[1]-b[1]; }).map(function(x){ return x[0]; }); }
  };
})();
