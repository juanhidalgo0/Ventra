/* Estilo "Horno a leña" (cfg.skin = 'horno'): pizzerías con horno a leña y empanadas. Lo carga index.html solo en esas tiendas;
   si este archivo no llega a bajar, la tienda se ve con el diseño común.
   cfg.horno = {line1, line2, sub}  (todo opcional)
   - Portada oscura con brasas y una pizza dibujada que gira; botones "Pedí tu pizza" y "Armá tu docena".
   - Estado del horno: "Horno prendido · hasta 23:30" o "Prendemos el horno a las 19:00".
   - "Armá tu docena": la ficha de la promo de empanadas (de un solo grupo, 24 o menos) muestra una caja que se llena.
     Usa las promos que el comercio ya tiene cargadas en Ventra: no inventa precios.
   - "¿Con fainá?": al sumar una pizza, si el pedido no tiene fainá, se ofrece con un toque.
   - "De la casa": tarjetas grandes para cfg.horno.destacados (ids) o, si no hay, la especial y las rellenas.
   - "¿Lo de siempre?": el último pedido mandado desde ese celular se repite con un toque, a los precios de hoy.
   - Mitad y mitad dibujada: la ficha muestra la pizza partida con la foto de cada gusto (cobra con halfPrice, como siempre). */
(function(){
  var H=function(){ return (S.cfg&&S.cfg.horno)||{}; };

  /* ───────── estilos ───────── */
  var css=document.createElement('style');
  css.textContent=`
  body.sk-horno{--bg:#FFF8F1;--line:#F1E3D5;--line-2:#F6ECE1;--ink:#2A1713;--ink-2:#6B5249;--ink-3:#9A847A;background:var(--bg)}
  html:has(body.sk-horno){background:#FFF8F1}
  .sk-horno .display,.sk-horno .price,.sk-horno .pd-price,.sk-horno .card-name{font-family:'Bricolage Grotesque','Plus Jakarta Sans',sans-serif}

  /* Portada */
  body.sk-horno.carta:not(.bookonly) .hero-cover{height:auto;max-width:none;border-radius:0;aspect-ratio:auto;overflow:hidden;background:radial-gradient(130% 90% at 78% 100%,#6A2A12 0%,#331510 42%,#1A0D0A 100%)}
  body.sk-horno.carta:not(.bookonly) .hero-cover::after{display:none}
  .hn-hero{position:relative;z-index:2;max-width:1288px;margin:0 auto;padding:26px 20px 52px;min-height:470px;color:#FFF3E6;overflow:hidden}
  .hn-txt{position:relative;z-index:3}
  .hn-kick{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:99px;background:rgba(255,160,70,.14);border:1px solid rgba(255,170,90,.3);font:700 12.5px 'Inter',sans-serif;color:#FFC98F;letter-spacing:.02em;text-transform:uppercase}
  .hn-kick svg.i{width:14px;height:14px}
  .hn-tit{margin:14px 0 0;font:800 clamp(48px,14.5vw,60px)/.92 'Bricolage Grotesque',sans-serif;letter-spacing:-.045em}
  .hn-tit em{display:block;font-style:normal;background:linear-gradient(90deg,#FFD27A,#FF7A2F 70%);-webkit-background-clip:text;background-clip:text;color:transparent}
  .hn-sub{margin:12px 0 0;font:500 15px/1.4 'Inter',sans-serif;color:#E9CDBB;max-width:22ch}
  .hn-estado{display:inline-flex;align-items:center;gap:8px;margin-top:16px;padding:7px 12px;border-radius:12px;background:rgba(0,0,0,.28);font:600 13.5px 'Inter',sans-serif;color:#FFE6D2}
  .hn-estado i{width:9px;height:9px;border-radius:50%;background:#FF9A3C;box-shadow:0 0 0 0 rgba(255,154,60,.7);animation:hn-late 1.8s infinite}
  .hn-estado.off i{background:#B9A39A;box-shadow:none;animation:none}
  @keyframes hn-late{70%{box-shadow:0 0 0 9px rgba(255,154,60,0)}100%{box-shadow:0 0 0 0 rgba(255,154,60,0)}}
  .hn-pizza{position:absolute;z-index:1;right:-118px;top:150px;width:330px;pointer-events:none}
  .hn-pizza::before{content:'';position:absolute;inset:8% 8% -4%;border-radius:50%;background:radial-gradient(closest-side,rgba(255,120,40,.55),rgba(255,90,30,0));filter:blur(8px)}
  .hn-pizza svg{position:relative;width:100%;display:block;animation:hn-gira 60s linear infinite;filter:drop-shadow(0 22px 22px rgba(0,0,0,.5))}
  @keyframes hn-gira{to{transform:rotate(360deg)}}
  .hn-btns{position:relative;z-index:3;display:flex;flex-direction:column;gap:10px;margin-top:150px}
  .hn-btn{display:flex;align-items:center;justify-content:center;gap:8px;height:54px;padding:0 22px;border-radius:99px;font:800 16.5px 'Bricolage Grotesque',sans-serif;letter-spacing:-.01em;transition:transform .15s,filter .15s}
  .hn-btn:active{transform:scale(.97)}
  .hn-btn.a{background:var(--brand);color:#fff;box-shadow:0 14px 26px -12px var(--brand)}
  .hn-btn.b{background:#FFF3E6;color:#2A1713}
  .hn-btn.b small{font:600 13px 'Inter',sans-serif;color:#8A5A40;margin-left:2px}
  .hn-btn:hover{filter:brightness(1.07)}
  .sk-horno .hero-cover .embers{z-index:2}
  body.sk-horno.carta:not(.bookonly) .hero-card{margin-top:-26px;position:relative;z-index:3}

  /* La caja de empanadas */
  .sheet:has(.hn-caja) .sheet-head,.sheet:has(.hn-mm) .sheet-head{position:absolute;right:0;top:4px;z-index:6}
  .sheet:has(.hn-caja) .grab,.sheet:has(.hn-mm) .grab{position:absolute;left:50%;translate:-50% 0;z-index:6}
  /* Sin anclaje: si no, al cambiar de tamaño la caja el navegador corre la lista solo y salta */
  .sheet:has(.hn-caja) .sheet-body,.sheet:has(.hn-mm) .sheet-body{padding-top:0;overflow-anchor:none}
  /* Fija arriba mientras se eligen los gustos; al bajar se achica para dejar lugar a la lista */
  .hn-caja{position:sticky;top:0;z-index:4;margin:0 -18px 10px;padding:16px 0 12px;box-shadow:0 10px 18px -16px rgba(60,30,10,.6);background:radial-gradient(120% 100% at 50% 0%,#FFF1E2,#FBE3CC);border-radius:26px 26px 22px 22px;text-align:center}
  .hn-caja svg{display:block;width:min(86%,360px);margin:0 auto;overflow:visible;transition:width .25s ease}
  .hn-caja.chica{padding:10px 0 8px}
  .hn-caja.chica svg{width:min(58%,250px)}
  .hn-caja.chica .hn-falta{margin-top:4px;padding:4px 10px;font-size:12px}
  .hn-falta{display:inline-block;margin-top:6px;padding:6px 12px;border-radius:99px;background:#2A1713;color:#FFE6D2;font:700 13px 'Inter',sans-serif}
  .hn-falta.ok{background:#2E8B57;color:#fff}
  .hn-toca{display:block;margin-top:5px;font:500 11.5px Inter,sans-serif;color:#9A6A4A}
  .hn-caja.chica .hn-toca{display:none}
  .hn-sl{cursor:pointer}
  .hn-sl:hover>g{filter:brightness(.93)}

  /* Botón que se llena a medida que se elige (caja de empanadas y mitad y mitad) */
  .btn.hn-av{position:relative;overflow:hidden;isolation:isolate;opacity:1!important;color:var(--brand-ink,#7A1B47);background:var(--brand-soft,#FCE7F1)!important;transition:color .2s}
  .btn.hn-av::before{content:"";position:absolute;left:0;right:0;bottom:0;height:6px;z-index:-1;background:var(--brand);transform-origin:left;transform:scaleX(var(--av,0));transition:transform .45s cubic-bezier(.2,.9,.3,1)}
  .btn.hn-av.lleno{color:#fff;background:var(--brand)!important}
  .btn.hn-av.lleno::before{display:none}
  .btn.hn-av .cu{margin-left:8px;padding:2px 8px;border-radius:99px;background:var(--brand);color:#fff;font-size:12.5px}
  .btn.hn-av.festeja{animation:hn-fest .55s cubic-bezier(.2,.9,.3,1.4)}
  @keyframes hn-fest{0%{transform:scale(1)}40%{transform:scale(1.05)}100%{transform:scale(1)}}

  /* La mitad elegida se saca tocándola */
  .hn-mm-h.d:not(.vacia){cursor:pointer}
  .hn-mm-x{position:absolute;right:-4px;bottom:6px;border:2px solid #FFF1E2;z-index:2;width:30px;height:30px;border-radius:50%;background:#2A1713;color:#FFE6D2;display:grid;place-items:center;font-size:17px;line-height:1;box-shadow:0 4px 10px rgba(0,0,0,.3)}
  .hn-mm.chica .hn-mm-x{width:24px;height:24px;font-size:14px;bottom:0;right:-8px}
  .hn-cae{animation:hn-cae .5s cubic-bezier(.3,1.3,.45,1) both}
  @keyframes hn-cae{from{transform:translateY(-60px);opacity:0}to{transform:none;opacity:1}}


  /* ¿Con fainá? */
  .hn-fa{position:fixed;left:12px;right:12px;bottom:calc(84px + var(--safe-b,0px));z-index:40;max-width:440px;margin:0 auto;display:flex;align-items:center;gap:12px;
    padding:10px 10px 10px 12px;border-radius:18px;background:#24130E;color:#FFF3E6;box-shadow:0 14px 30px -10px rgba(0,0,0,.55);
    transform:translateY(30px);opacity:0;transition:transform .35s cubic-bezier(.2,.9,.3,1.2),opacity .25s;pointer-events:none}
  .hn-fa.show{transform:none;opacity:1;pointer-events:auto}
  .hn-fa .ic{width:44px;height:44px;border-radius:12px;flex-shrink:0;background:#F3C96A center/cover;display:grid;place-items:center}
  .hn-fa .ic svg{width:34px}
  .hn-fa b{display:block;font:800 15px 'Plus Jakarta Sans',sans-serif}
  .hn-fa small{font:500 12.5px Inter,sans-serif;color:#E9CDBB}
  .hn-fa .tx{flex:1;min-width:0}
  .hn-fa .si{height:40px;padding:0 16px;border-radius:12px;background:var(--brand);color:#fff;font:800 14px 'Plus Jakarta Sans',sans-serif;white-space:nowrap}
  .hn-fa .no{width:30px;height:30px;border-radius:50%;color:#E9CDBB;display:grid;place-items:center;font-size:18px;line-height:1}

  /* ¿Lo de siempre? */
  .hn-otra{display:flex;align-items:center;gap:12px;width:100%;margin:6px 0 18px;padding:12px 12px 12px 14px;border-radius:18px;text-align:left;
    background:#FFF3E6;border:1.5px solid #F1D2B8;color:#2A1712}
  .hn-otra .ic{width:42px;height:42px;border-radius:12px;background:#24130E;color:#FFB45E;display:grid;place-items:center;flex-shrink:0}
  .hn-otra .ic svg{width:22px;height:22px}
  .hn-otra .tx{flex:1;min-width:0}
  .hn-otra small{display:block;font:700 12px Inter,sans-serif;color:#B4532A;text-transform:uppercase;letter-spacing:.05em}
  .hn-otra b{display:block;font:700 14.5px 'Plus Jakarta Sans',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .hn-otra .go{height:38px;padding:0 14px;border-radius:12px;background:var(--brand);color:#fff;font:800 13.5px 'Plus Jakarta Sans',sans-serif;display:grid;place-items:center;white-space:nowrap}

  /* De la casa */
  .hn-casa{margin:0 0 22px}
  .hn-casa h2{display:flex;align-items:center;gap:8px}
  .hn-casa h2 svg{color:#E0612E}
  .hn-casa-row{display:grid;grid-auto-flow:column;grid-auto-columns:min(82%,340px);gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;padding:2px 2px 8px;scrollbar-width:none}
  .hn-casa-row::-webkit-scrollbar{display:none}
  .hn-dc{position:relative;scroll-snap-align:start;height:210px;border-radius:22px;overflow:hidden;text-align:left;color:#fff;background:#24130E}
  .hn-dc img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform .5s}
  .hn-dc:hover img{transform:scale(1.04)}
  .hn-dc::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(20,8,4,0) 30%,rgba(20,8,4,.88))}
  .hn-dc .tg{position:absolute;top:12px;left:12px;z-index:1;padding:5px 10px;border-radius:99px;background:#FFB45E;color:#2A1712;font:800 11.5px Inter,sans-serif;text-transform:uppercase;letter-spacing:.05em}
  .hn-dc .bt{position:absolute;left:14px;right:14px;bottom:12px;z-index:1;display:flex;align-items:flex-end;gap:10px}
  .hn-dc .bt div{flex:1;min-width:0}
  .hn-dc b{display:block;font:800 21px/1.1 'Bricolage Grotesque','Plus Jakarta Sans',sans-serif;letter-spacing:-.02em}
  .hn-dc small{display:block;margin-top:3px;font:500 13px Inter,sans-serif;color:#F3DCCB}
  .hn-dc .pr{padding:7px 11px;border-radius:12px;background:#fff;color:#2A1712;font:800 14px 'Plus Jakarta Sans',sans-serif;white-space:nowrap}
  @media(min-width:760px){.hn-casa-row{grid-auto-columns:minmax(0,1fr);grid-auto-flow:row;grid-template-columns:1fr 1fr}.hn-dc{height:250px}}

  /* Mitad y mitad dibujada */
  /* Fija arriba mientras se elige la otra mitad; al bajar se achica, como la caja de empanadas */
  .hn-mm{position:sticky;top:0;z-index:4;margin:0 -18px 12px;padding:22px 0 14px;text-align:center;border-radius:26px 26px 22px 22px;
    background:radial-gradient(120% 100% at 50% 0%,#FFF1E2,#FBE3CC);box-shadow:0 10px 18px -16px rgba(60,30,10,.6)}
  .hn-mm-pz{transition:width .25s ease,padding .25s ease}
  .hn-mm-n{transition:margin .25s ease}
  .hn-mm.chica{padding:10px 0 8px}
  .hn-mm.chica .hn-mm-pz{width:118px;padding:5px}
  .hn-mm.chica .hn-mm-n{margin-top:6px;font-size:12.5px}
  .hn-mm-pz{position:relative;width:min(68vw,250px);aspect-ratio:1;margin:0 auto;border-radius:50%;padding:9px;background:radial-gradient(circle,#E39A4A 86%,#C9772E 87%);box-shadow:0 18px 30px -16px rgba(60,25,8,.7)}
  .hn-mm-in{position:relative;width:100%;height:100%;border-radius:50%;overflow:hidden;background:#F1D2B8}
  .hn-mm-h{position:absolute;top:0;bottom:0;width:50%;background:center/cover no-repeat;transition:transform .45s cubic-bezier(.2,.9,.3,1.2)}
  .hn-mm-h.i{left:0;background-size:200% 100%;background-position:left center}
  .hn-mm-h.d{right:0;background-size:200% 100%;background-position:right center}
  .hn-mm-h.vacia{background:repeating-linear-gradient(45deg,#F6E3D3 0 10px,#F1D7C2 10px 20px);display:grid;place-items:center;color:#B4532A;font:800 34px 'Plus Jakarta Sans',sans-serif}
  .hn-mm-h.d.entra{animation:hn-mm .5s cubic-bezier(.2,.9,.3,1.2)}
  @keyframes hn-mm{from{transform:translateX(30px) rotate(8deg);opacity:0}}
  .hn-mm-pz::after{content:"";position:absolute;left:50%;top:6px;bottom:6px;width:3px;margin-left:-1.5px;background:#FFF3E6;border-radius:2px;box-shadow:0 0 0 1px rgba(122,52,22,.25)}
  .hn-mm-n{display:flex;justify-content:center;gap:10px;margin-top:12px;font:700 13.5px 'Plus Jakarta Sans',sans-serif;color:var(--ink)}
  .hn-mm-n span{flex:1;max-width:150px}
  .hn-mm-n span:first-child{text-align:right}.hn-mm-n span:last-child{text-align:left}
  .hn-mm-n i{font-style:normal;color:var(--ink-3)}
  .hn-mm-n .vacia{color:#B4532A}

  @media(min-width:760px){
    .hn-hero{min-height:480px;padding:56px 40px 70px}
    .hn-tit{font-size:clamp(72px,8vw,108px)}
    .hn-sub{font-size:18px;max-width:30ch}
    .hn-pizza{right:2%;top:30px;width:min(44vw,520px)}
    .hn-btns{flex-direction:row;margin-top:30px}
    .hn-btn{height:58px;font-size:18px}
  }
  @media(prefers-reduced-motion:reduce){.hn-pizza svg{animation:none}}
  `;
  document.head.appendChild(css);
  var f=document.createElement('link'); f.rel='stylesheet'; f.href='https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&display=swap'; document.head.appendChild(f);

  /* ───────── la pizza dibujada ───────── */
  function sector(a0,a1,r){ var c=Math.cos, s=Math.sin; return 'M0 0L'+(r*c(a0)).toFixed(1)+' '+(r*s(a0)).toFixed(1)+'A'+r+' '+r+' 0 '+(a1-a0>Math.PI?1:0)+' 1 '+(r*c(a1)).toFixed(1)+' '+(r*s(a1)).toFixed(1)+'Z'; }
  function pizza(){
    var h='', i, a, r, x, y, T=Math.PI*2;
    // muzza con manchas, calabresa, aceitunas y morrón: siempre en el mismo lugar
    var queso='M-80 -18C-84 -52 -52 -84 -14 -86 30 -90 70 -64 82 -28 92 8 80 50 48 74 14 94 -34 90 -62 66 -86 44 -78 14 -80 -18Z';
    h+='<circle r="104" fill="#C9772E"/><circle r="100" fill="#E39A4A"/>';
    for(i=0;i<22;i++){ a=i/22*T+.2; r=92+(i%3)*3; h+='<ellipse cx="'+(r*Math.cos(a)).toFixed(1)+'" cy="'+(r*Math.sin(a)).toFixed(1)+'" rx="'+(3+i%3)+'" ry="2.4" fill="#8E4A1C" opacity=".55" transform="rotate('+(a*57.3).toFixed(0)+' '+(r*Math.cos(a)).toFixed(1)+' '+(r*Math.sin(a)).toFixed(1)+')"/>'; }
    h+='<circle r="88" fill="#B8341F"/><path d="'+queso+'" fill="#F6C24F"/><path d="'+queso+'" fill="#FFDC7E" transform="scale(.8) rotate(20)" opacity=".7"/>';
    for(i=0;i<9;i++){ a=i/9*T+.4; r=i%2?52:28; x=r*Math.cos(a); y=r*Math.sin(a); h+='<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="12" fill="#A3261C"/><circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="10" fill="#C7392A"/><circle cx="'+(x-3).toFixed(1)+'" cy="'+(y-2).toFixed(1)+'" r="1.6" fill="#F3B9A0"/><circle cx="'+(x+3).toFixed(1)+'" cy="'+(y+3).toFixed(1)+'" r="1.4" fill="#F3B9A0"/>'; }
    for(i=0;i<7;i++){ a=i/7*T+1.1; r=i%2?68:40; h+='<circle cx="'+(r*Math.cos(a)).toFixed(1)+'" cy="'+(r*Math.sin(a)).toFixed(1)+'" r="5.5" fill="none" stroke="#2B2220" stroke-width="3.6"/>'; }
    for(i=0;i<6;i++){ a=i/6*T+.75; r=i%2?62:72; x=r*Math.cos(a); y=r*Math.sin(a); h+='<path d="M'+(x-9).toFixed(1)+' '+y.toFixed(1)+'q9 -7 18 0" stroke="'+(i%2?'#4E8F3A':'#E14B2E')+'" stroke-width="4.5" fill="none" stroke-linecap="round" transform="rotate('+(i*47)+' '+x.toFixed(1)+' '+y.toFixed(1)+')"/>'; }
    for(i=0;i<8;i++){ a=i/8*T; h+='<path d="M0 0L'+(100*Math.cos(a)).toFixed(1)+' '+(100*Math.sin(a)).toFixed(1)+'" stroke="#7A3416" stroke-width="1.6" opacity=".45"/>'; }
    var d=-Math.PI/8;
    return '<svg viewBox="-125 -125 250 250" aria-hidden="true"><defs><g id="hnP">'+h+'</g>'
      +'<clipPath id="hnC1"><path d="'+sector(d+T/8,d+T,110)+'"/></clipPath><clipPath id="hnC2"><path d="'+sector(d,d+T/8,110)+'"/></clipPath></defs>'
      +'<use href="#hnP" clip-path="url(#hnC1)"/>'
      +'<g transform="translate(16 0)"><path d="M-6 -4C4 -2 8 3 14 2M-6 4C4 2 9 -2 14 -1" stroke="#FFE08A" stroke-width="2.4" fill="none" opacity=".9"/><use href="#hnP" clip-path="url(#hnC2)"/></g></svg>';
  }

  /* ───────── la caja que se llena ───────── */
  // Una empanada centrada en 0,0, de 56 de ancho, con repulgue y su gusto escrito abajo
  function empanada(nom,k){
    var rep=''; for(var i=0;i<9;i++){ var a=Math.PI*(1+i/8), x=27*Math.cos(a), y=6+20*Math.sin(a); rep+='<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="3.6" fill="'+(k%2?'#C27A2C':'#B86E22')+'"/>'; }
    return '<path d="M-29 8C-29 -18 29 -18 29 8Z" fill="#C98232"/><path d="M-27 7C-27 -15 27 -15 27 7Z" fill="'+(['#EDB35A','#E8A84C','#F0BC66'][k%3])+'"/>'+rep
      +'<ellipse cx="-6" cy="-5" rx="9" ry="3" fill="#FFE1A3" opacity=".7"/>'
      +'<text y="24" text-anchor="middle" font-family="Inter,sans-serif" font-size="9.5" font-weight="700" fill="#5A3A28">'+esc(nom)+'</text>';
  }
  function corto(n){ n=String(n).replace(/\(.*?\)/g,'').trim(); var w=n.split(/\s+/); var s=w[0]; if(s.length<4&&w[1]) s+=' '+w[1]; return s.length>10?s.slice(0,9)+'.':s; }
  var antes=0, antesDe=null;
  function esDeEmpanadas(c){
    if(!c||c.groups.length!==1) return false; var g=c.groups[0];
    if(!(g.qty>=2&&g.qty<=24)) return false;
    return g.productIds.some(function(id){ var p=S.byId[id]; return p&&/empanad/i.test(catText(p)); });
  }
  function caja(c,f){
    if(!esDeEmpanadas(c)) return '';
    var q=c.groups[0].qty, pick=S.pmPick[0]||{}, lista=[];
    f.opts[0].forEach(function(p){ for(var i=0;i<(pick[p.id]||0);i++) lista.push({id:p.id,n:corto(p.name)}); });
    guardarCaja(c,q);
    if(antesDe!==c.id){ antes=lista.length; antesDe=c.id; }
    var cols=q<=6?3:q<=12?4:6, filas=Math.ceil(q/cols), W=360, padX=26, cw=(W-padX*2)/cols, ch=50, top=58, H=top+filas*ch+22;
    var nombre=(S.cfg.businessName||'').replace(/'/g,'’');
    var h='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Tu caja: '+lista.length+' de '+q+'">'
      // tapa abierta atrás
      +'<path d="M16 50L36 6H324L344 50Z" fill="#D7A877"/><path d="M36 6H324L330 20H30Z" fill="#E6BE8F"/>'
      +'<text x="180" y="38" text-anchor="middle" font-family="Bricolage Grotesque,Plus Jakarta Sans,sans-serif" font-size="17" font-weight="800" fill="#8A5530" opacity=".75">'+esc(nombre)+'</text>'
      // fondo de la caja
      +'<rect x="10" y="48" width="340" height="'+(H-52)+'" rx="10" fill="#C99360"/><rect x="18" y="54" width="324" height="'+(H-66)+'" rx="7" fill="#F4E3CC"/>';
    for(var i=0;i<q;i++){
      var x=padX+cw*(i%cols)+cw/2, y=top+ch*Math.floor(i/cols)+ch/2-2;
      if(i<lista.length) h+='<g class="hn-sl" data-act="pm-dec" data-g="0" data-id="'+esc(lista[i].id)+'" transform="translate('+x.toFixed(1)+' '+y.toFixed(1)+')"><title>Sacar '+esc(lista[i].n)+'</title><g'+(i>=antes?' class="hn-cae"':'')+'>'+empanada(lista[i].n,i)+'</g></g>';
      else h+='<ellipse cx="'+x.toFixed(1)+'" cy="'+(y+2).toFixed(1)+'" rx="24" ry="13" fill="none" stroke="#D9B996" stroke-width="2" stroke-dasharray="5 4"/>';
    }
    h+='</svg>';
    antes=lista.length;
    var falta=q-lista.length;
    var sueltas=f.opts[0].reduce(function(a,p){ return a+(pick[p.id]||0)*Number(p.price||0); },0);
    avance(lista.length/q, falta?(lista.length?'Agregar '+lista.length+' suelta'+(lista.length>1?'s':'')+' · '+money(sueltas):'Elegí '+q+' empanadas'):null, falta&&lista.length?lista.length+'/'+q:null, falta&&lista.length>0);
    var body=document.querySelector('#productSheet .sheet-body'), chica=body&&body.querySelector('.hn-caja.chica')&&body.scrollTop>=8;
    return '<div class="hn-caja'+(chica?' chica':'')+'">'+h+'<span class="hn-falta'+(falta?'':' ok')+'">'+(falta?(lista.length?'Te '+(falta===1?'falta 1':'faltan '+falta):'Elegí '+q+' empanadas'):'¡Caja completa!')+'</span>'+(lista.length?'<small class="hn-toca">'+(falta?'Completá '+q+' para el precio de promo, o agregalas sueltas':'Tocá una empanada para sacarla')+'</small>':'')+'</div>';
  }

  /* El botón de abajo se llena a medida que se elige: queda a la vista cuánto falta.
     Se pinta después de que la ficha termina de dibujarse (por eso queueMicrotask). */
  var avAntes=0;
  function avance(frac,texto,cuenta,habilitar){
    queueMicrotask(function(){
      var b=document.querySelector('#productSheet .sheet-foot [data-act="pm-add"], #productSheet .sheet-foot [data-act="pd-add"]'); if(!b) return;
      var lleno=frac>=1;
      if(habilitar) b.disabled=false;
      b.classList.add('hn-av'); b.classList.toggle('lleno',lleno); b.style.setProperty('--av',Math.min(1,frac));
      if(texto) b.innerHTML=esc(texto)+(cuenta?'<span class="cu">'+esc(cuenta)+'</span>':'');
      if(lleno&&avAntes<1){ b.classList.remove('festeja'); void b.offsetWidth; b.classList.add('festeja'); if(navigator.vibrate) navigator.vibrate([12,40,12]); }
      avAntes=frac;
    });
  }

  /* La caja a medio armar se guarda en el celular: si cierran la ficha y vuelven, la encuentran como la dejaron (un día). */
  function cajaKey(id){ return cartKey()+'_horno_caja_'+id; }
  function guardarCaja(c,q){
    var o=S.pmPick[0]||{}, n=pmCount(o);
    try{ if(n>0&&n<=q) localStorage.setItem(cajaKey(c.id),JSON.stringify({p:o,t:Date.now()})); else localStorage.removeItem(cajaKey(c.id)); }catch(e){}
  }
  var _start=window.promoStart, _add=window.promoAdd;
  window.promoStart=function(c){
    var f=_start.apply(this,arguments);
    if(f&&esDeEmpanadas(c)){
      var g;
      try{ g=JSON.parse(localStorage.getItem(cajaKey(c.id))||'null'); }catch(e){}
      if(g&&g.p&&Date.now()-g.t<864e5){
        var ok={}, n=0, q=c.groups[0].qty;
        f.opts[0].forEach(function(p){ var k=Math.min(g.p[p.id]||0,q-n); if(k>0&&p.inStock!==false){ ok[p.id]=k; n+=k; } });
        if(n){ S.pmPick[0]=ok; avAntes=n/q; setTimeout(function(){ toast('Te guardamos la caja como la dejaste'); },350); }
      }
      else avAntes=0;
    }
    return f;
  };
  window.promoAdd=function(){
    var id=S.pmId, c=promoById(id), n=pmCount(S.pmPick[0]||{}), q=c&&esDeEmpanadas(c)?c.groups[0].qty:0, r=_add.apply(this,arguments);
    if(r&&q&&n<q) toast(n+' empanada'+(n>1?'s':'')+' agregada'+(n>1?'s':'')+' al pedido');
    if(r&&id) try{ localStorage.removeItem(cajaKey(id)); }catch(e){}
    return r;
  };

  // Se achica pasando los 60 y vuelve a crecer recién arriba de todo: con un solo punto rebotaría entre los dos tamaños
  document.addEventListener('scroll',function(e){ var b=e.target; if(!b.classList||!b.classList.contains('sheet-body')) return; var c=b.querySelector('.hn-caja,.hn-mm'); if(!c) return;
    if(b.scrollTop>60) c.classList.add('chica'); else if(b.scrollTop<8) c.classList.remove('chica'); },true);

  /* ───────── portada ───────── */
  function catDe(re){ return (S.cats||[]).filter(function(c){ return re.test(c); })[0]; }
  function docena(){
    var ps=allCombos().filter(esDeEmpanadas).map(function(c){ return {c:c,f:promoInfo(c)}; }).filter(function(x){ return x.f; });
    ps.sort(function(a,b){ return Math.abs(a.c.groups[0].qty-12)-Math.abs(b.c.groups[0].qty-12); });
    return ps[0]||null;
  }
  function estado(){
    var st=openStatus(S.cfg.hours); if(!st) return '';
    var t=st.text;
    if(st.open) t=t.replace(/^Abierto · cierra /,'Horno prendido · hasta ');
    else t=t.replace(/^Cerrado · abre hoy /,'Prendemos el horno a las ').replace(/^Cerrado · vuelve a abrir /,'Prendemos el horno a las ');
    return '<span class="hn-estado'+(st.open?'':' off')+'"><i></i>'+esc(t)+'</span>';
  }


  /* ───────── ¿Con fainá? ─────────
     Al sumar una pizza, si el pedido todavía no tiene fainá, se ofrece con un toque. Una vez por pizza agregada. */
  function fainas(){ return S.products.filter(function(p){ return /fain/i.test(catText(p)) && p.inStock!==false && !p.isGroup && !hasExtras(p); }); }
  function tieneFaina(){ return Object.keys(S.cart).some(function(k){ var p=S.byId[pidOf(k)]; return p && /fain/i.test(catText(p)); }); }
  function esPizza(id){ var p=S.byId[id]; if(!p) return false; var g=p.groupId&&S.byId[p.groupId]||p; return /pizza/i.test(catText(g)); }
  var fa=null;
  function ofrecerFaina(id){
    if(!esPizza(id) || tieneFaina()) return;
    var f=fainas()[0]; if(!f) return;
    if(!fa){ fa=document.createElement('div'); fa.className='hn-fa'; fa.setAttribute('role','status'); document.body.appendChild(fa);
      fa.addEventListener('click',function(e){
        var b=e.target.closest('button'); if(!b) return;
        if(b.classList.contains('si')){ var fid=b.getAttribute('data-id'); setQty(fid,(S.cart[fid]||0)+1); toast('Fainá agregada'); }
        fa.classList.remove('show');
      });
    }
    fa.innerHTML='<span class="ic"'+(f.imageUrl?' style="background-image:url(\''+esc(f.imageUrl)+'\')"':'')+'>'+(f.imageUrl?'':'<svg viewBox="0 0 40 40"><path d="M6 30 34 30 34 12Z" fill="#E8A84C" stroke="#B86E22" stroke-width="2" stroke-linejoin="round"/><circle cx="26" cy="24" r="1.5" fill="#B86E22"/><circle cx="30" cy="19" r="1.2" fill="#B86E22"/></svg>')+'</span>'
      +'<span class="tx"><b>¿Con fainá?</b><small>'+esc(f.name)+' · '+money(f.price)+'</small></span>'
      +'<button class="si" type="button" data-id="'+esc(f.id)+'">Sumar</button><button class="no" type="button" aria-label="No, gracias">×</button>';
    clearTimeout(fa._t); requestAnimationFrame(function(){ fa.classList.add('show'); });
    fa._t=setTimeout(function(){ fa.classList.remove('show'); },8000);
  }

  /* ───────── ¿Lo de siempre? ─────────
     Al mandar un pedido se guarda en este celular; en la próxima visita se repite con un toque, a los precios de hoy. */
  function lastKey(){ return cartKey()+'_horno_ultimo'; }
  function guardarPedido(){
    try{ localStorage.setItem(lastKey(),JSON.stringify({cart:S.cart,lines:S.lines,notes:S.notes,t:Date.now()})); }catch(e){}
  }
  function ultimo(){
    var o; try{ o=JSON.parse(localStorage.getItem(lastKey())||'null'); }catch(e){} if(!o||!o.cart) return null;
    var keys=Object.keys(o.cart).filter(function(k){
      var p=S.byId[pidOf(k)], l=o.lines&&o.lines[k];
      return p && p.inStock!==false && o.cart[k]>0 && !(l&&l.half&&!S.byId[l.half.id]);
    });
    return keys.length?{o:o,keys:keys}:null;
  }
  function resumen(u){
    var emp=0, partes=[];
    u.keys.forEach(function(k){
      var q=u.o.cart[k], p=S.byId[pidOf(k)], g=p.groupId&&S.byId[p.groupId]||p, l=u.o.lines&&u.o.lines[k];
      if(/empanad/i.test(catText(g))){ emp+=q; return; }
      var pz=/pizza/i.test(catText(g)), n=pz?corto(baseName(p)):String(baseName(p)).replace(/^porci[oó]n de /i,'');
      if(l&&l.half&&S.byId[l.half.id]) n+='/'+corto(baseName(S.byId[l.half.id]));
      if(p.optLabel) n+=' '+String(p.optLabel).toLowerCase();
      partes.push(q+' '+n);
    });
    if(emp) partes.push(emp===12?'docena de empanadas':emp===6?'media docena':emp+' empanadas');
    return partes.join(' + ');
  }
  function otraVez(){
    var u=ultimo(); if(!u) return '';
    return '<button class="hn-otra" type="button" data-hn="otra"><span class="ic">'+ic('flame')+'</span><span class="tx"><small>¿Lo de siempre?</small><b>'+esc(resumen(u))+'</b></span><span class="go">Pedir</span></button>';
  }
  function repetir(){
    var u=ultimo(); if(!u) return;
    u.keys.forEach(function(k){
      var l=u.o.lines&&u.o.lines[k]; if(l) S.lines[k]=l;
      if(u.o.notes&&u.o.notes[k]) S.notes[k]=u.o.notes[k];
      setQty(k,(S.cart[k]||0)+u.o.cart[k]);
    });
    S.step='cart'; renderCartSheet(); openSheet('cartSheet');
  }
  document.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('[data-hn="otra"]'); if(b){ e.preventDefault(); repetir(); } });
  document.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('[data-hn="sin-mitad"]'); if(!b||!S.openProduct) return; e.preventDefault(); S.pdHalf=null; avAntes=0; renderProductSheet(S.openProduct); });

  /* ───────── De la casa ─────────
     cfg.horno.destacados = [ids] o, si no hay, la especial de la casa y las rellenas. */
  function destacados(){
    var ids=H().destacados, ps;
    if(ids&&ids.length) ps=ids.map(function(i){ return S.byId[i]; });
    else ps=S.products.filter(function(p){ return /especial|de la casa|rellen/i.test(p.name); });
    var peso=function(p){ return /especial|de la casa/i.test(p.name)?0:1; };
    ps=ps.filter(Boolean).sort(function(a,b){ return peso(a)-peso(b); });
    return ps.filter(function(p){ return p && p.inStock!==false && !p.groupId && (p.imageUrl||(p.variants&&p.variants[0]&&p.variants[0].imageUrl)); }).slice(0,4);
  }
  function casa(){
    var ps=destacados(); if(!ps.length) return '';
    return '<section class="section hn-casa"><h2 class="display">'+ic('flame')+'De la casa</h2><div class="hn-casa-row">'+ps.map(function(p){
      var vs=p.isGroup?p.variants:[p], min=Math.min.apply(null,vs.map(function(v){ return Number(v.price)||0; }));
      var m=String(p.name).match(/\(([^)]+)\)/), tag=/especial|de la casa/i.test(p.name)?'La especial':/rellen/i.test(p.name)?'Rellena':'Recomendada';
      var sub=m?m[1].charAt(0).toUpperCase()+m[1].slice(1):(p.description||'').split(/[.\n]/)[0];
      var img=p.imageUrl||(vs[0]&&vs[0].imageUrl);
      return '<button class="hn-dc" data-act="product" data-id="'+esc(p.id)+'"><img src="'+esc(img)+'" alt="" loading="lazy"><span class="tg">'+tag+'</span>'
        +'<span class="bt"><div><b>'+esc(String(p.name).replace(/\s*\(.*?\)\s*/g,' ').trim())+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</div><span class="pr">'+(vs.length>1?'desde ':'')+money(min)+'</span></span></button>';
    }).join('')+'</div></section>';
  }

  /* ───────── Mitad y mitad dibujada ─────────
     Con "Mitad y mitad" prendido, arriba de la ficha se ve la pizza partida con la foto de cada gusto. Cobra lo de siempre (halfPrice). */
  var mmAntes=null;
  function fotoDe(v){ var g=v&&v.groupId&&S.byId[v.groupId]||v; return (v&&v.imageUrl)||(g&&g.imageUrl)||''; }
  function mitades(p,sel){
    if(!S.pdHalfOn || typeof halfOk!=='function' || !halfOk(p)) { mmAntes=null; return ''; }
    var o=S.pdHalf?S.byId[S.pdHalf]:null; if(!o) avance(.5,'Elegí la otra mitad','1/2'); else avAntes=1;
    var fi=fotoDe(sel), fd=o?fotoDe(o):'', nueva=o&&mmAntes!==o.id; mmAntes=o?o.id:'';
    var body=document.querySelector('#productSheet .sheet-body'), chica=body&&body.querySelector('.hn-mm.chica')&&body.scrollTop>=8;
    return '<div class="hn-mm'+(chica?' chica':'')+'"><div class="hn-mm-pz"><div class="hn-mm-in">'
      +'<span class="hn-mm-h i"'+(fi?' style="background-image:url(\''+esc(fi)+'\')"':'')+'></span>'
      +(o?'<span class="hn-mm-h d'+(nueva?' entra':'')+'" data-hn="sin-mitad" title="Sacar esta mitad"'+(fd?' style="background-image:url(\''+esc(fd)+'\')"':'')+'></span>':'<span class="hn-mm-h d vacia">?</span>')
      +'</div>'+(o?'<button type="button" class="hn-mm-x" data-hn="sin-mitad" aria-label="Sacar la otra mitad">×</button>':'')+'</div><div class="hn-mm-n"><span>'+esc(baseName(sel))+'</span><i>+</i><span'+(o?'':' class="vacia"')+'>'+(o?esc(baseName(o)):'Elegí la otra mitad')+'</span></div></div>';
  }

  window.VENTRA_SKIN={
    dress:function(){ var b=document.body.classList; b.remove('pt-hojas','pt-puntos'); b.add('sk-horno'); $('#metaTheme').setAttribute('content','#1A0D0A'); },
    hero:function(){
      var c=H(), pz=catDe(/pizza/i), d=docena();
      return '<div class="hn-hero">'+(typeof embersHtml==='function'?embersHtml():'')
        +'<div class="hn-pizza">'+pizza()+'</div>'
        +'<div class="hn-txt"><span class="hn-kick">'+ic('flame')+'Horno a leña</span>'
        +'<p class="hn-tit">'+esc(c.line1||'Pizza')+'<em>'+esc(c.line2||'a la piedra')+'</em></p>'
        +'<p class="hn-sub">'+esc(c.sub||(catDe(/empanad/i)?'Y empanadas rotiseras, del mismo horno.':'Hecha en el momento, en el horno de leña.'))+'</p>'
        +estado()+'</div>'
        +'<div class="hn-btns">'+(pz?'<button class="hn-btn a" data-act="cat" data-cat="'+esc(pz)+'">Pedí tu pizza</button>':'')
        +(d?'<button class="hn-btn b" data-act="promo-open" data-id="'+esc(d.c.id)+'">Armá tu '+(d.c.groups[0].qty===12?'docena':d.c.groups[0].qty===6?'media docena':'caja')+' <small>'+money(d.f.pay)+'</small></button>':'')+'</div></div>';
    },
    reloj:function(){ return ''; },
    builder:function(){ return false; },
    bowl:function(){ return ''; }, mini:function(){ return ''; },
    cut:function(){ return null; },
    promoTop:caja,
    pdTop:mitades,
    afterAdd:ofrecerFaina,
    onOrder:guardarPedido,
    listTop:function(){ return otraVez()+casa(); },
    /* Pizzas primero, después empanadas y fainá; lo demás como venía */
    cats:function(list){
      var peso=function(c){ return /pizza/i.test(c)?0:/empanad/i.test(c)?1:/fain/i.test(c)?2:3; };
      return list.map(function(c,i){ return [c,i]; }).sort(function(a,b){ return peso(a[0])-peso(b[0])||a[1]-b[1]; }).map(function(x){ return x[0]; });
    }
  };
})();
