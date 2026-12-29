/* Estilo "Mostrador de heladería" (cfg.skin = 'heladeria'): heladerías que venden por pote con gustos a elección.
   Lo carga index.html solo en esas tiendas; si este archivo no llega a bajar, la tienda se ve con el diseño común.
   cfg.heladeria = {line1, line2, sub, casa:{gusto:descripción}, combo:{title,productId,text,gustos:[nombres]}, evento:{productId,title,text}}  (todo opcional)
   cfg.topCombo (lo calcula la nube, functions/top-combo.js): la combinación más pedida del último mes; combo.gustos es lo que se muestra hasta tener pedidos
   Los gustos son un grupo de agregados común (cfg.extraGroups) con maxBy {productId: máximo}: una sola lista de gustos y cada pote con su tope.
   - Portada: los potes dibujados en su tamaño real relativo; tocar uno lo empieza a armar.
   - El mostrador: cada gusto es un tacho de acero visto desde arriba; tocar uno arranca un pote con ese gusto.
   - Armar: las bochas caen al pote; al llegar al máximo se tapan los demás tachos. Cambiar de tamaño conserva los gustos.
   Los colores y la textura de cada gusto salen de su nombre (tabla G); uno desconocido se ve como crema. */
(function(){
  var H=function(){ return (S.cfg&&S.cfg.heladeria)||{}; };

  /* ───────── estilos ───────── */
  var css=document.createElement('style');
  css.textContent=`
  body.sk-hel{--azul:#2B4D92;--azul-2:#1D386F;--cono:#F6C39B;--cielo:#8FD4DC;--brand:#2B4D92;--brand-soft:#E1EAF7;--brand-soft-2:#CBDAF0;--brand-ink:#23427F;--bg:#F4F7FB;--line:#DCE4EE;--line-2:#E8EEF5;--ink:#1B2A47;--ink-2:#52617D;--ink-3:#8190A8;background:var(--bg)}
  html:has(body.sk-hel){background:#F4F7FB}
  .sk-hel .display,.sk-hel .sheet-head h3,.lu-h{font-family:'Oleo Script','Plus Jakarta Sans',cursive;font-weight:700;letter-spacing:0}
  .sk-hel .btn,.sk-hel .cartbar button{font-family:'Nunito','Inter',sans-serif;font-weight:800;border-radius:99px}
  .sk-hel .sheet-head h3{font-size:25px;color:var(--azul)}
  .sk-hel.carta .announce{background:var(--cono);color:#5A3214}
  .sk-hel .topbar{background:#fff}
  .sk-hel .topbar.scrolled{box-shadow:0 6px 18px -12px rgba(29,56,111,.4)}
  .sk-hel .tb-logo{border-radius:50%;background:#fff;object-fit:cover}
  .sk-hel .tb-name{font:700 25px 'Oleo Script',cursive;color:var(--azul);letter-spacing:0}
  .sk-hel .badge{background:var(--cono);color:#5A3214}
  .sk-hel .cb-total{background:var(--cono);color:#5A3214}

  /* Portada */
  body.sk-hel.carta:not(.bookonly) .hero-cover{height:auto;max-width:none;border-radius:0;aspect-ratio:auto;background:radial-gradient(90% 70% at 50% 62%,#3F67B5,#2B4D92 75%);overflow:hidden}
  body.sk-hel.carta:not(.bookonly) .hero-cover::after{display:none}
  .lu-gota{position:absolute;left:0;top:-1px;width:100%;height:62px;z-index:1;display:block}
  .lu-hero{position:relative;z-index:2;max-width:1100px;margin:0 auto;padding:78px 16px 0;color:#fff;text-align:center}
  .lu-tit{margin:0;font:700 clamp(44px,13vw,56px)/.98 'Oleo Script',cursive}
  .lu-tit em{display:block;font-style:normal;color:var(--cono)}
  .lu-sub{margin:12px auto 0;font:500 15.5px/1.45 'Inter',sans-serif;color:#D9E4F8;max-width:32ch}
  .lu-potes{position:relative;display:flex;align-items:flex-end;justify-content:center;gap:2px;margin:14px -8px 0;padding-bottom:26px}
  .lu-pt{position:relative;z-index:1;min-width:0;display:flex;flex-direction:column;align-items:center;transition:transform .25s cubic-bezier(.2,1.5,.4,1);animation:lu-sube .6s cubic-bezier(.2,1.2,.4,1) both}
  .lu-pt:nth-child(2){animation-delay:.08s}.lu-pt:nth-child(3){animation-delay:.16s}
  @keyframes lu-sube{from{transform:translateY(50px);opacity:0}to{transform:none;opacity:1}}
  .lu-pt:hover{transform:translateY(-6px)}.lu-pt:active{transform:scale(.97)}
  .lu-pt svg{width:100%;display:block;overflow:visible;filter:drop-shadow(0 12px 10px rgba(12,26,60,.35))}
  .lu-pt b{margin-top:8px;font:700 27px/1 'Oleo Script',cursive;color:#fff}
  .lu-pt small{margin-top:4px;font:600 13px 'Inter',sans-serif;color:#D9E4F8;white-space:nowrap}
  .lu-pt span{margin-top:9px;padding:8px 13px;border-radius:99px;background:#fff;color:var(--azul);font:800 15px 'Nunito',sans-serif;white-space:nowrap}
  .lu-pt:nth-child(2) span{background:var(--cono);color:#5A3214}
  body.sk-hel.carta:not(.bookonly) .hero>.wrap{padding:0;max-width:none;background:var(--bg)}
  body.sk-hel.carta:not(.bookonly) .hero-card{display:block;margin:0;padding:16px 16px 0;border-radius:0;background:none;box-shadow:none;max-width:none}
  .sk-hel .hero-logo,.sk-hel .hero-card .nv-gorro,.sk-hel .hero-desc{display:none!important}
  .sk-hel .hero-name{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  body.sk-hel.carta:not(.bookonly) .hero-meta{margin-top:0}
  .sk-hel .hero-meta .chip{background:#fff;border:1px solid var(--line)}
  .sk-hel .hero-meta .chip.open{background:#DDF3F3;border-color:transparent;color:#145F68}
  .sk-hel .hero-actions{margin-top:12px}

  /* Cuando solo se venden potes, la lista común sobra: ya están en la portada */
  .lu-solo .toolbar,.lu-solo .cc-sec,.lu-solo .section[data-cat-section],.lu-solo .best-sec,.lu-solo .topbar .tb-menu,.lu-solo .topbar [data-act="focus-search"]{display:none!important}
  .lu-solo main{padding-top:8px}

  /* El mostrador de gustos */
  .lu-sec{margin:26px 0 0}
  .lu-h{margin:0;font-size:34px;line-height:1.05;color:var(--azul)}
  .lu-p{margin:6px 0 0;font:500 15px/1.45 'Inter',sans-serif;color:var(--ink-2)}
  .lu-most{margin-top:14px;padding:16px 12px 20px;border-radius:26px;background:repeating-linear-gradient(90deg,rgba(255,255,255,.2) 0 1px,transparent 1px 4px),linear-gradient(178deg,#DCE3EA,#C3CDD8 60%,#D3DBE4);box-shadow:inset 0 1px 0 #fff,inset 0 -3px 0 rgba(60,80,110,.18)}
  /* Las tapas corridas no pueden ensanchar la página */
  .lu-most,.lu-gus{overflow:clip}
  .lu-fam{margin:14px 4px 8px;font:800 15px 'Nunito',sans-serif;color:#34486B}
  .lu-fam:first-child{margin-top:0}
  .lu-tachos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 8px}
  .lu-t{position:relative;display:flex;flex-direction:column;align-items:center;gap:7px;min-width:0;-webkit-tap-highlight-color:transparent}
  .lu-t .ac{position:relative;width:min(100%,104px);aspect-ratio:1;border-radius:50%;padding:6px;background:conic-gradient(from 20deg,#F8FAFC,#A9B4C1 12%,#EEF2F6 24%,#95A1AF 40%,#F6F8FA 52%,#A5B0BD 66%,#EDF1F5 78%,#98A4B2 90%,#F8FAFC);box-shadow:0 5px 9px -3px rgba(40,58,88,.5);transition:transform .2s cubic-bezier(.2,1.5,.4,1),box-shadow .2s}
  .lu-t .ac svg.hl{display:block;width:100%;height:100%;border-radius:50%;box-shadow:inset 0 3px 7px rgba(0,0,0,.4)}
  .lu-t:hover .ac{transform:translateY(-3px)}.lu-t:active .ac{transform:scale(.95)}
  .lu-t b{font:700 13.5px/1.15 'Nunito','Inter',sans-serif;color:#1B2A47;text-align:center;text-wrap:balance;overflow-wrap:anywhere}
  .lu-t .tapa{position:absolute;inset:-2px;border-radius:50%;background:radial-gradient(circle at 50% 50%,#39414D 0 7%,#8C97A5 7.5% 9%,transparent 9.5%),radial-gradient(circle,transparent 56%,rgba(90,104,124,.35) 57% 58.5%,transparent 60%),conic-gradient(from 60deg,#FBFCFD,#B7C1CC 10%,#EDF1F4 22%,#A7B2BF 36%,#F4F6F8 50%,#B1BCC8 62%,#E9EDF1 76%,#A9B4C0 90%,#FBFCFD);box-shadow:0 4px 8px -2px rgba(40,58,88,.55);pointer-events:none}
  .lu-most .tapa{transition:transform .75s cubic-bezier(.5,0,.2,1),opacity .3s ease .5s;transition-delay:calc(var(--i)*55ms),calc(var(--i)*55ms + .45s)}
  .lu-most.ab .tapa{transform:translate(92%,-38%) rotate(70deg);opacity:0}
  .lu-casa{position:absolute;z-index:2;left:50%;bottom:-5px;translate:-50% 0;padding:2px 8px;border-radius:99px;background:var(--cono);color:#5A3214;font:800 11px 'Nunito',sans-serif;white-space:nowrap}

  .lu-chico{margin:16px auto 0;min-height:44px;padding:9px 18px;border-radius:99px;border:2px solid rgba(255,255,255,.45);color:#fff;font:600 14.5px 'Inter',sans-serif}
  .lu-chico b{color:var(--cono);font:800 15.5px 'Nunito',sans-serif;margin-left:3px}
  .lu-chico:focus-visible{outline:3px solid var(--cono);outline-offset:3px}
  /* La combinación y los eventos */
  .lu-combo{display:grid;grid-template-columns:118px minmax(0,1fr);gap:6px 14px;align-items:center;margin-top:26px;padding:16px;border-radius:26px;background:var(--azul);color:#fff;text-align:left;width:100%}
  .lu-combo svg.pt{width:100%;display:block;overflow:visible;filter:drop-shadow(0 8px 8px rgba(0,0,0,.3))}
  .lu-combo .lu-h{font-size:27px;color:#fff}
  .lu-combo p{margin:6px 0 0;font:500 14.5px/1.4 'Inter',sans-serif;color:#D9E4F8}
  .lu-mas{display:inline-flex;align-items:center;gap:5px;margin-bottom:8px;padding:5px 11px;border-radius:99px;background:#fff;color:var(--azul);font:800 13px 'Nunito',sans-serif}
  .lu-mas svg{width:14px;height:14px}
  .lu-combo i{display:inline-block;margin-top:11px;padding:9px 15px;border-radius:99px;background:var(--cono);color:#5A3214;font:800 14.5px 'Nunito',sans-serif}
  .lu-ev{display:grid;gap:8px;margin-top:16px;padding:20px 18px;border-radius:26px;background:#FBE3D0;color:#4A2A12}
  .lu-ev .lu-h{color:#7A3E14;font-size:30px}
  .lu-ev .lu-p{color:#6B4527}
  .lu-ev svg.py{width:min(100%,260px);display:block;margin:4px auto 0;overflow:visible}
  .lu-ev .btn{justify-self:start;margin-top:6px;height:48px;padding:0 20px;background:#7A3E14;color:#fff}

  /* Armar el pote */
  .sheet:has(.lu-arm){background:#F4F7FB}
  .sheet:has(.lu-arm) .sheet-head{position:absolute;right:0;top:4px;z-index:6}
  .sheet:has(.lu-arm) .grab{position:absolute;left:50%;translate:-50% 0;z-index:6;background:rgba(255,255,255,.6)}
  .sheet:has(.lu-arm) .sheet-body{padding-top:0;overflow-anchor:none}
  .sheet:has(.lu-arm.sw) :is(.pd-name,.pd-price,.pd-desc){display:none}
  .sheet:has(.lu-arm) .pd-name{font-size:30px;color:var(--azul);margin-top:16px}
  .lu-arm{position:sticky;top:0;z-index:4;margin:0 -18px;padding:16px 16px 12px;text-align:center;color:#fff;background:radial-gradient(90% 100% at 50% 60%,#3F67B5,#2B4D92 78%);border-radius:26px 26px 22px 22px;box-shadow:0 10px 18px -14px rgba(20,40,85,.8)}
  .lu-arm svg.pt{display:block;height:212px;max-width:100%;margin:0 auto;overflow:visible;filter:drop-shadow(0 12px 10px rgba(12,26,60,.4));transition:height .25s ease}
  .lu-arm.chica svg.pt{height:128px}
  .lu-est{display:inline-flex;align-items:center;min-height:30px;margin-top:8px;padding:4px 13px;border-radius:99px;background:rgba(255,255,255,.16);font:700 14px 'Nunito',sans-serif}
  .lu-est.ok{background:var(--cono);color:#5A3214}
  .lu-azar{position:absolute;left:14px;top:14px;display:flex;align-items:center;gap:6px;height:38px;padding:0 13px;border-radius:99px;background:rgba(255,255,255,.16);color:#fff;font:700 13.5px 'Nunito',sans-serif}
  .lu-azar svg{width:17px;height:17px}
  .lu-bo{cursor:pointer}
  .lu-cae{animation:lu-cae .55s cubic-bezier(.3,1.3,.45,1) both}
  @keyframes lu-cae{0%{transform:translateY(-190px);opacity:0}30%{opacity:1}100%{transform:none}}
  .lu-tam{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px;margin-top:14px}
  .lu-tam button{padding:10px 4px 9px;border-radius:18px;background:#fff;border:2px solid var(--line);color:var(--ink);text-align:center;transition:border-color .15s,background .15s}
  .lu-tam b{display:block;font:700 23px/1 'Oleo Script',cursive;color:var(--azul)}
  .lu-tam small{display:block;margin-top:4px;font:600 12.5px 'Inter',sans-serif;color:var(--ink-2)}
  .lu-tam em{display:block;margin-top:3px;font:800 14.5px 'Nunito',sans-serif}
  .lu-tam.x4{gap:6px}.lu-tam.x4 button{padding:10px 1px 9px}.lu-tam.x4 b{font-size:19px}.lu-tam.x4 small{font-size:11.5px}
  .lu-tam button.on{background:var(--azul);border-color:var(--azul);color:#fff}
  .lu-tam button.on b{color:#fff}.lu-tam button.on small{color:#D9E4F8}
  .lu-gus{margin:16px -6px 0;padding:14px 8px 18px;border-radius:24px;background:repeating-linear-gradient(90deg,rgba(255,255,255,.2) 0 1px,transparent 1px 4px),linear-gradient(178deg,#DCE3EA,#C3CDD8 60%,#D3DBE4);box-shadow:inset 0 1px 0 #fff}
  .lu-gus .tapa{transform:translate(92%,-38%) rotate(70deg);opacity:0}
  .lu-gus.llena .lu-t:not(.on) .tapa{transform:none;opacity:1}
  .lu-gus.cierra .lu-t:not(.on) .tapa{animation:lu-tapa .45s cubic-bezier(.4,0,.2,1) both;animation-delay:calc(var(--i)*14ms)}
  .lu-gus.abre .lu-t:not(.on) .tapa{animation:lu-tapa .4s cubic-bezier(.4,0,.2,1) reverse both;animation-delay:calc(var(--i)*10ms)}
  @keyframes lu-tapa{from{transform:translate(92%,-38%) rotate(70deg);opacity:0}45%{opacity:1}to{transform:none;opacity:1}}
  .lu-gus.llena .lu-t:not(.on) b{color:#5D6C86}
  .lu-t.on .ac{background:var(--azul);box-shadow:0 0 0 3px #fff,0 6px 12px -2px rgba(29,56,111,.6)}
  .lu-t.on b{color:var(--azul)}
  .lu-n{position:absolute;z-index:3;right:-3px;top:-3px;width:27px;height:27px;border-radius:50%;display:grid;place-items:center;background:var(--cono);color:#5A3214;font:800 14px 'Nunito',sans-serif;box-shadow:0 0 0 3px #fff}
  .lu-no{animation:lu-no .35s}
  @keyframes lu-no{25%{transform:translateX(-5px)}60%{transform:translateX(5px)}}
  .lu-info{margin:10px 6px 0;font:500 13.5px/1.4 'Inter',sans-serif;color:#34486B;text-align:center;min-height:19px}

  /* El pote en el carrito */
  .sk-hel .line-img.lu-li{background:var(--azul);overflow:hidden;display:grid;place-items:center}
  .sk-hel .line-img.lu-li svg{width:92%;overflow:visible}
  .sk-hel .side-cart{border-radius:26px}
  .lu-t:focus-visible,.lu-pt:focus-visible,.lu-tam button:focus-visible,.lu-combo:focus-visible,.lu-azar:focus-visible{outline:3px solid var(--cono);outline-offset:3px;border-radius:20px}

  @media(min-width:560px){.lu-most .lu-tachos{grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:18px 10px}.lu-most{padding:22px 22px 26px}}
  @media(min-width:760px){
    .lu-hero{padding-top:92px}
    .lu-tit{font-size:clamp(66px,7vw,88px)}.lu-tit em{display:inline}
    .lu-sub{font-size:18px;max-width:none}
    .lu-potes{gap:26px;margin-top:22px;padding-bottom:34px}
    .lu-pt b{font-size:34px}.lu-pt small{font-size:15px}.lu-pt span{font-size:17px;padding:10px 20px}
    body.sk-hel.carta:not(.bookonly) .hero-card{padding:20px max(20px,calc(50% - 644px)) 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
    .sk-hel .hero-actions{margin-top:0}
    .lu-h{font-size:42px}
    .lu-combo{grid-template-columns:170px minmax(0,1fr);padding:22px 26px;gap:26px}.lu-combo .lu-h{font-size:36px}.lu-combo p{font-size:16px}
    .lu-ev{grid-template-columns:minmax(0,1fr) 280px;align-items:center;padding:28px 32px}.lu-ev .lu-h{font-size:38px}.lu-ev svg.py{grid-column:2;grid-row:1/4}
    .sheet:has(.lu-arm){max-height:92vh}
  }
  @media(min-width:1024px){.lu-solo .shop{grid-template-columns:minmax(0,1fr)!important}}
  @media(min-width:1200px){.lu-solo .shop{grid-template-columns:minmax(0,1fr) 308px!important}}
  @media(prefers-reduced-motion:reduce){.lu-cae,.lu-pt,.lu-gus .tapa,.lu-no{animation:none!important}.lu-most .tapa{transition:none}}
  `;
  document.head.appendChild(css);
  var f=document.createElement('link'); f.rel='stylesheet'; f.href='https://fonts.googleapis.com/css2?family=Nunito:wght@700;800&family=Oleo+Script:wght@700&display=swap'; document.head.appendChild(f);

  /* ───────── los gustos: color y textura según el nombre ─────────
     c color, l luz, d sombra, r ripple (veta), b [tipo de trozo, color, cantidad] */
  var G=[
    [/kindito|kinder/,{c:'#F7EBD3',l:'#FFF8E8',d:'#DCC7A0',r:'#4A2513',r2:1}],
    [/flan/,{c:'#F6DC9A',l:'#FDEBBE',d:'#DDB65E',r:'#A5572A',r2:1}],
    [/marroc/,{c:'#E3BE8B',l:'#F2D8B0',d:'#C0935A',r:'#54301C',r2:1}],
    [/mantecol/,{c:'#E6C48F',l:'#F4DDB5',d:'#C39B60',b:['nuez','#B98345',11]}],
    [/irland[eé]s/,{c:'#4A2A1B',l:'#69422F',d:'#2E170D',r:'#E8D3B2',b:['bombon','#25120A',4]}],
    [/patag[oó]nico/,{c:'#5B3321',l:'#7A4A34',d:'#3A1D11',b:['fruta','#8E1A45',6]}],
    [/reina/,{c:'#FCF1EC',l:'#FFFFFF',d:'#E6CFCB',r:'#E0506B',r2:1,b:['bombon','#4A2614',5]}],
    [/mousse de lim[oó]n/,{c:'#FBF6BE',l:'#FFFDE4',d:'#E2DA86',r:'#FFFFFF'}],
    [/higo/,{c:'#EADCC9',l:'#F8EFE2',d:'#C9B394',r:'#6E2F4F',b:['semilla','#B98345',12]}],
    [/^(sorbete de )?frutos? (del bosque|rojos)/,{c:'#8C1F4D',l:'#B03D6C',d:'#611032',b:['fruta','#4A0D2A',6]}],
    [/rocher|ferrero|avellana/,{c:'#6E4227',l:'#8E5C3A',d:'#472613',r:'#3A1D0E',b:['nuez','#D9A566',9]}],
    [/romanoff/,{c:'#C98B4E',l:'#E0AA6E',d:'#9E6630',r:'#8F5523',b:['bombon','#3B1D10',5]}],
    [/(frutos?|f\.?) (del bosque|rojos)/,{c:'#FAF1E2',l:'#FFFBF2',d:'#E2D0B4',r:'#8E1A45',r2:1,b:['fruta','#5E1236',6]}],
    [/lemon ?pie/,{c:'#FBEFB4',l:'#FFF9DA',d:'#E5CF78',r:'#FFFFFF',b:['nuez','#D8A358',8]}],
    [/cielo/,{c:'#86D2DC',l:'#B5E8EE',d:'#57AEBB'}],
    [/banana/,{c:'#F8E6A8',l:'#FFF4CB',d:'#DFC474',r:'#B4702F',b:['viruta','#3F2012',7]}],
    [/tramontana/,{c:'#FBF1DC',l:'#FFFAEE',d:'#E0CDA6',r:'#B4702F',b:['bombon','#4A2614',8]}],
    [/(dulce de leche|ddl).*(granizado|chip)/,{c:'#C98B4E',l:'#E0AA6E',d:'#9E6630',b:['viruta','#3B1D10',13]}],
    [/(s[uú]per|super).*dulce|dulce de leche.*(doble|brownie|bomb[oó]n)/,{c:'#BE7B3C',l:'#DBA064',d:'#935A25',r:'#7A4216',r2:1,b:['bombon','#3B1D10',4]}],
    [/dulce de leche|ddl|cabsha/,{c:'#C98B4E',l:'#E0AA6E',d:'#9E6630',r:'#A5672F'}],
    [/menta/,{c:'#B5E4CB',l:'#D8F4E4',d:'#84C2A2',b:['viruta','#3B1D10',13]}],
    [/chocolate blanco/,{c:'#F9EFDA',l:'#FFFAED',d:'#E0CFA9',b:['viruta','#FFFFFF',8]}],
    [/chocolate.*(amargo|negro|70)/,{c:'#3F2215',l:'#5E3826',d:'#26120A'}],
    [/chocolate.*almendra/,{c:'#6B4029',l:'#8A593D',d:'#452415',b:['nuez','#E8C08A',10]}],
    [/chocolate/,{c:'#6B4029',l:'#8A593D',d:'#452415'}],
    [/granizado|stracciatella|chip/,{c:'#FCF7EC',l:'#FFFFFF',d:'#E2D8C2',b:['viruta','#3B1D10',13]}],
    [/frutilla.*crema|crema.*frutilla/,{c:'#F7B4C1',l:'#FFD6DD',d:'#DB8397',b:['fruta','#CF3552',6]}],
    [/frutilla/,{c:'#E9506C',l:'#F7849A',d:'#BE2C49',b:['semilla','#FFDDA0',10]}],
    [/frambuesa|cereza|arandano/,{c:'#C62A59',l:'#E25C84',d:'#931941',b:['semilla','#F7A9C0',8]}],
    [/lim[oó]n/,{c:'#F8F6C9',l:'#FFFFEC',d:'#DDDA94',b:['semilla','#CBD46B',8]}],
    [/durazno|mango|maracuy/,{c:'#F9B65C',l:'#FFD391',d:'#DB8F2F'}],
    [/anan[aá]/,{c:'#FBE37A',l:'#FFF2B2',d:'#DDBF45'}],
    [/coco/,{c:'#FDFBF5',l:'#FFFFFF',d:'#DFD9CB',b:['viruta','#EADFC8',12]}],
    [/samb?ay[oó]n|sambay/,{c:'#F3D585',l:'#FCE9B3',d:'#D2AC4C'}],
    [/caf[eé]|capp?uc/,{c:'#B48A62',l:'#D0AB86',d:'#8B6341'}],
    [/pistacho/,{c:'#B9C877',l:'#D6E1A3',d:'#90A04B',b:['nuez','#7C8E35',8]}],
    [/oreo|cookie|galletita/,{c:'#F6F1E6',l:'#FFFFFF',d:'#D9D0BD',b:['bombon','#2A2322',8]}],
    [/mascarpone|queso/,{c:'#FAF1E2',l:'#FFFBF2',d:'#E2D0B4'}],
    [/vainilla/,{c:'#FBEBB5',l:'#FFF7DA',d:'#E2CB82'}]
  ], CREMA={c:'#FCF6E8',l:'#FFFFFF',d:'#E3D8BF'};
  function look(n){ n=String(n).toLowerCase(); for(var i=0;i<G.length;i++) if(G[i][0].test(n)) return G[i][1]; return CREMA; }
  function famOf(nombre){ var n=String(nombre).toLowerCase();
    if((H().casa||{})[nombre]) return 'De la casa';
    if(/^dulce de leche|^s[uú]per dulce|^ddl|romanoff/.test(n)) return 'Dulce de leche';
    if(/chocolate|bomb[oó]n|kindito|marroc/.test(n)) return 'Chocolates';
    if(/^frutos|higo|cereza|lim[oó]n|al agua|durazno|\bananá|\banana|frambuesa|maracuy|mango/.test(n)&&!/pie|crema|mousse/.test(n)) return 'Frutales';
    return 'Cremas'; }
  var FAMS=['De la casa','Dulce de leche','Chocolates','Cremas','Frutales'];
  function rng(seed){ var h=2166136261; for(var i=0;i<seed.length;i++) h=Math.imul(h^seed.charCodeAt(i),16777619); return function(){ h=Math.imul(h^h>>>15,2246822507); h=Math.imul(h^h>>>13,3266489909); return ((h^=h>>>16)>>>0)/4294967296; }; }
  function trozos(b,r,R){
    if(!b) return ''; var h='', n=b[2];
    for(var i=0;i<n;i++){
      var a=i*2.4+r()*.9, d=Math.sqrt((i+.6)/n)*R, x=(Math.cos(a)*d).toFixed(1), y=(Math.sin(a)*d).toFixed(1), g='<g transform="translate('+x+' '+y+') rotate('+Math.round(r()*180)+')">';
      h+=g+(b[0]==='viruta'?'<path d="M-5-1.6 4-2.6 6 .6-3 2.4Z" fill="'+b[1]+'"/>'
        :b[0]==='nuez'?'<path d="M-4.4 1C-5-3 1-5 4-2 6 1 2 4-1 3.6Z" fill="'+b[1]+'"/><path d="M-2.4-.6C-1-2.4 1.6-2.4 3-1" stroke="#fff" stroke-opacity=".5" stroke-width="1" fill="none"/>'
        :b[0]==='bombon'?'<rect x="-6.5" y="-5" width="13" height="10.5" rx="3" fill="'+b[1]+'"/><path d="M-4-2.6H3" stroke="#fff" stroke-opacity=".35" stroke-width="1.6" stroke-linecap="round"/>'
        :b[0]==='fruta'?'<ellipse rx="6" ry="4.8" fill="'+b[1]+'"/><ellipse cx="-1.6" cy="-1.6" rx="2" ry="1.2" fill="#fff" fill-opacity=".45"/>'
        :'<ellipse rx="1.7" ry="1" fill="'+b[1]+'"/>')+'</g>';
    }
    return h;
  }
  /* El tacho visto desde arriba: pasadas de espátula, veta y trozos */
  function tacho(n){
    var k=look(n), r=rng(n), q=Math.round(r()*360);
    return '<svg class="hl" viewBox="-50 -50 100 100" aria-hidden="true"><circle r="51" fill="'+k.c+'"/><g transform="rotate('+q+')" fill="none" stroke-linecap="round">'
      +'<path d="M-46-8C-26-34 16-40 44-18" stroke="'+k.l+'" stroke-width="13"/><path d="M-44 10C-20-14 18-18 46 4" stroke="'+k.d+'" stroke-opacity=".55" stroke-width="5"/>'
      +'<path d="M-40 18C-18-4 20-8 44 14" stroke="'+k.l+'" stroke-width="10"/><path d="M-32 34C-12 14 16 14 38 30" stroke="'+k.d+'" stroke-opacity=".5" stroke-width="5"/><path d="M-24 42C-8 28 12 28 28 40" stroke="'+k.l+'" stroke-width="8"/>'
      +(k.r?'<path d="M-44-20C-22-36-6-4 12-22S34-34 46-26M-42 22C-24 2-8 30 10 12S32 0 44 8" stroke="'+k.r+'" stroke-width="'+(k.r2?9:4.5)+'"/>'+(k.r2?'<path d="M-20-40C-4-26 14-46 30-38M-22 42C-8 30 8 44 24 32" stroke="'+k.r+'" stroke-width="6"/>':''):'')
      +'</g>'+trozos(k.b,r,40)+'<circle r="49" fill="none" stroke="#000" stroke-opacity=".2" stroke-width="5"/></svg>';
  }
  /* Una bocha de costado, centrada en 0,0 y de unos 92 de ancho */
  var BOCHA='M-45 4C-48-27-27-46 0-46S48-27 45 4C53 9 50 21 40 20 35 29 24 23 18 27 10 33 1 25-6 28-14 33-22 25-28 26-37 29-41 21-44 19-53 17-52 8-45 4Z';
  function bocha(n){
    var k=look(n), r=rng(n+'b');
    return '<g clip-path="url(#luB)"><path d="'+BOCHA+'" fill="'+k.c+'"/>'
      +'<path d="M-50 2C-30 16 30 18 52 0V36H-52Z" fill="'+k.d+'" fill-opacity=".5"/>'
      +'<path d="M-40-14C-20-34 14-38 38-22M-46 0C-22-16 20-20 46-4" stroke="'+k.l+'" stroke-width="8" fill="none" stroke-linecap="round"/><path d="M-44-6C-20-24 18-28 44-12M-42 10C-18-2 20-4 44 8" stroke="'+k.d+'" stroke-opacity=".5" stroke-width="3" fill="none" stroke-linecap="round"/>'
      +(k.r?'<path d="M-46-10C-28-28-12 0 6-14S32-28 46-14'+(k.r2?'M-44 14C-26-2-8 20 10 6S34 0 46 10':'')+'" stroke="'+k.r+'" stroke-width="'+(k.r2?8:4.5)+'" fill="none" stroke-linecap="round"/>':'')
      +'<g transform="translate(0 -8)">'+trozos(k.b,r,38)+'</g><ellipse cx="-17" cy="-29" rx="13" ry="6.5" transform="rotate(-28 -17 -29)" fill="#fff" fill-opacity=".42"/></g>';
  }
  /* El pote: de costado, telgopor blanco con el nombre. max define el ancho y dónde va cada bocha */
  var LUG={1:[[0,0]],2:[[-35,0],[35,0]],3:[[-37,0],[37,0],[0,-57]],4:[[-66,0],[0,5],[66,0],[0,-57]],5:[[-66,0],[0,5],[66,0],[-35,-57],[35,-57]],6:[[-66,0],[0,5],[66,0],[-35,-57],[35,-57],[0,-112]]};
  function pote(gustos,max,o){
    o=o||{}; max=Math.max(1,Math.min(6,max)); var L=LUG[max], w=max===1?60:max<4?92:124, h=max===1?84:max<4?104:120, b=w*.8, top=max>5?-178:max>2?-124:-66, pad=w+12, s='';
    L.forEach(function(q,i){
      var n=gustos[i], p='<g transform="translate('+q[0]+' '+(q[1]-18)+')">';
      if(n) s+=p+'<g'+(o.quita?' class="lu-bo" data-lu-quita="'+i+'" role="button" aria-label="Sacar '+esc(n)+'"':'')+'><g'+(o.nuevos&&o.nuevos.indexOf(n)>=0?' class="lu-cae"':'')+'>'+bocha(n)+'</g></g></g>';
      else if(o.huecos) s+=p+'<circle r="31" fill="#fff" fill-opacity=".07" stroke="#fff" stroke-opacity=".55" stroke-width="2.5" stroke-dasharray="7 8" stroke-linecap="round"/></g>';
    });
    return '<svg class="pt" viewBox="'+(-pad)+' '+top+' '+(pad*2)+' '+(h+14-top)+'"'+(o.alt?' role="img" aria-label="'+esc(o.alt)+'"':' aria-hidden="true"')+'>'
      +'<path d="M'+(-w+3)+' 0H'+(w-3)+'L'+(w-8)+' 14H'+(-w+8)+'Z" fill="#AEBBCB"/>'+s
      +'<path d="M'+(-w+3)+' 6 '+(-b)+' '+(h-8)+'Q'+(-b+2)+' '+h+' '+(-b+14)+' '+(h+2)+'Q0 '+(h+10)+' '+(b-14)+' '+(h+2)+'Q'+(b-2)+' '+h+' '+b+' '+(h-8)+'L'+(w-3)+' 6Z" fill="url(#luT)"/>'
      +'<rect x="'+(-w)+'" y="0" width="'+(w*2)+'" height="15" rx="7.5" fill="url(#luT)"/><rect x="'+(-w+4)+'" y="15" width="'+(w*2-8)+'" height="4" fill="#8FA1B8" fill-opacity=".28"/>'
      +(o.mudo?'':'<text x="0" y="'+(h*.67)+'" text-anchor="middle" font-family="Oleo Script,cursive" font-weight="700" font-size="'+(max===1?24:max<4?38:50)+'" fill="#2B4D92">'+esc(o.txt||S.cfg.businessName||'')+'</text>')
      +'</svg>';
  }

  /* ───────── productos ───────── */
  function grupo(p){ return p?extrasFor(p,p).filter(function(g){ return g.maxBy; })[0]:null; }
  function tope(p){ var g=grupo(p); return g?Math.max(1,Number(g.max)||1):0; }
  // todos: también la tacita, que en la portada va aparte
  function potes(todos){ return S.products.filter(function(p){ return grupo(p)&&p.inStock!==false&&(todos||p.id!==(H().evento||{}).productId); }).sort(function(a,b){ return tope(a)-tope(b)||a.price-b.price; }); }
  function gustos(){ var g=(S.cfg.extraGroups||[]).filter(function(x){ return x.maxBy&&x.active!==false; })[0]; return g?g.options||[]:[]; }
  function porFamilia(ops){ return FAMS.map(function(fa){ return [fa,ops.filter(function(o){ return famOf(o.name)===fa; })]; }).filter(function(x){ return x[1].length; }); }
  function abrir(p,ids){
    var g=grupo(p), ex={}; if(!g) return; ex[g.id]=(ids||[]).slice(0,tope(p)); antes=[];
    S.openProduct=p.id; S.pdQty=1; S.pdOpt=null; S.pdExtras=ex; S.pdHalfOn=false; S.pdHalf=null; chica=false; estabaLlena=false;
    renderProductSheet(p.id); openSheet('productSheet');
  }
  function idsDe(nombres){ var ops=gustos(); return (nombres||[]).map(function(n){ return (ops.filter(function(o){ return o.name===n; })[0]||{}).id; }).filter(Boolean); }

  /* La combinación de la tarjeta: la más pedida del mes (si todos sus gustos siguen en la carta) o la elegida por la casa.
     "El más pedido" solo se dice cuando sale de pedidos de verdad; en una tienda de muestra se ve igual, como ejemplo */
  function combo(){
    var cb=H().combo; if(!cb) return null;
    var tc=S.cfg.topCombo, hay=tc&&(tc.ids||[]).length>1&&Date.now()-(Number(tc.atMs)||0)<45*864e5, ops=gustos();
    var nom=hay?tc.ids.map(function(id){ return (ops.filter(function(o){ return o.id===id; })[0]||{}).name; }):[];
    if(hay&&nom.every(Boolean)) return {gustos:nom,mas:true,text:y(nom)+'. '+(tc.kind==='combo'?'La combinación que más se repitió en el último mes.':'Los gustos que más se eligieron en el último mes.')};
    return idsDe(cb.gustos).length?{gustos:cb.gustos,mas:!!S.cfg.isDemo,text:cb.text||y(cb.gustos)+'.'}:null;
  }
  function y(l){ l=l.map(function(n,i){ return i?n.charAt(0).toLowerCase()+n.slice(1):n; }); var u=l[l.length-1]; return l.length<2?l.join(''):l.slice(0,-1).join(', ')+(/^h?i(?![aeou])/i.test(u)?' e ':' y ')+u; }

  /* ───────── armar ───────── */
  var antes=[], chica=false, estabaLlena=false, info='';
  function top(p){
    var g=grupo(p); if(!g) return '';
    var ids=S.pdExtras[g.id]||[], max=tope(p), nom=ids.map(function(id){ return ((g.options||[]).filter(function(o){ return o.id===id; })[0]||{}).name; }).filter(Boolean);
    var nuevos=nom.filter(function(n){ return antes.indexOf(n)<0; }), q=max-nom.length; antes=nom;
    var hnos=potes(true).filter(function(x){ return x.top===p.top; }), sw=hnos.length>1&&hnos.indexOf(p)>=0;
    var est=!nom.length?(max===1?'Elegí tu gusto':'Elegí hasta '+max+' gustos'):q>0?nom.length+' de '+max+' · podés sumar '+q+' más':max===1?'¡Listo!':'¡Pote completo! '+max+' de '+max;
    return '<div class="lu-arm'+(chica?' chica':'')+(sw?' sw':'')+'">'
      +'<button class="lu-azar" data-lu-azar="1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h3.5c5 0 6 10 11 10H21M3 17h3.5c1.8 0 3-1.3 4-3M13.5 10c1-1.7 2.2-3 4-3H21M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5"/></svg>Sorprendeme</button>'
      +pote(nom,max,{huecos:1,quita:1,nuevos:nuevos,alt:p.name+(nom.length?': '+nom.join(', '):' vacío')})
      +'<div><span class="lu-est'+(q<=0?' ok':'')+'" role="status">'+est+'</span></div></div>'
      +(sw?'<div class="lu-tam'+(hnos.length>3?' x4':'')+'" role="group" aria-label="Tamaño">'+hnos.map(function(x){ var m=tope(x); return '<button class="'+(x===p?'on':'')+'" aria-pressed="'+(x===p)+'" data-lu-tam="'+esc(x.id)+'"><b>'+esc(x.name.split(' de ')[0])+'</b><small>hasta '+m+' gusto'+(m===1?'':'s')+'</small><em>'+money(x.price)+'</em></button>'; }).join('')+'</div>':'');
  }
  function boton(o,i,attr,on,num){
    var casa=(H().casa||{})[o.name];
    return '<button class="lu-t'+(on?' on':'')+'" style="--i:'+i+'" '+attr+(on!=null?' aria-pressed="'+!!on+'"':'')+(casa?' title="'+esc(casa)+'"':'')+'><span class="ac">'+tacho(o.name)+'<span class="tapa"></span>'+(on?'<span class="lu-n">'+num+'</span>':'')+'</span><b>'+esc(o.name)+(Number(o.price)>0?' <small>+ '+money(o.price)+'</small>':'')+'</b></button>';
  }
  function lista(p,g,picked){
    if(!g.maxBy) return null;
    var max=tope(p), llena=max>1&&picked.length>=max, cl=llena?(estabaLlena?' llena':' llena cierra'):estabaLlena?' abre':'', i=0; estabaLlena=llena;
    return '<div class="lu-gus'+cl+'">'+porFamilia(g.options||[]).map(function(x){
      return '<p class="lu-fam">'+esc(x[0])+'</p><div class="lu-tachos">'+x[1].map(function(o){ var at=picked.indexOf(o.id); return boton(o,i++,'data-lu-g="'+esc(o.id)+'"',at>=0,at+1); }).join('')+'</div>';
    }).join('')+'<p class="lu-info">'+esc(info||'Tocá un tacho para servirlo. Tocá una bocha para sacarla.')+'</p></div>';
  }
  function dibujar(){ var n=$('#pdNote'); S.pdNote=n?n.value:null; renderProductSheet(S.openProduct); }

  document.addEventListener('click',function(e){
    var t=e.target.closest&&e.target.closest('[data-lu-g],[data-lu-tam],[data-lu-azar],[data-lu-quita],[data-lu-pote],[data-lu-gusto],[data-lu-combo],[data-lu-evento]'); if(!t) return;
    var a=function(k){ return t.getAttribute(k); }, pp=potes();
    if(a('data-lu-pote')) return abrir(S.byId[a('data-lu-pote')]);
    if(a('data-lu-evento')) return abrir(S.byId[a('data-lu-evento')]);
    if(a('data-lu-gusto')) return pp[0]&&abrir(pp[0],[a('data-lu-gusto')]);
    if(a('data-lu-combo')){ var cm=combo(), cp=S.byId[H().combo.productId]; return abrir(cp&&cp.inStock!==false?cp:pp[0],idsDe(cm.gustos)); }
    var p=S.byId[S.openProduct], g=grupo(p); if(!g) return;
    var cur=(S.pdExtras[g.id]||[]).slice(), max=tope(p);
    if(a('data-lu-tam')){
      var q=S.byId[a('data-lu-tam')], m=tope(q); if(q===p) return;
      if(cur.length>m){ toast(q.name+' lleva hasta '+m+' gustos: sacamos '+(cur.length-m===1?'el último':'los últimos '+(cur.length-m))); cur=cur.slice(0,m); }
      S.pdExtras[g.id]=cur; S.openProduct=q.id; return dibujar();
    }
    if(a('data-lu-azar')){
      var ops=(g.options||[]).slice(), el=[]; while(el.length<max&&ops.length) el.push(ops.splice(Math.floor(Math.random()*ops.length),1)[0].id);
      antes=[]; S.pdExtras[g.id]=el; return dibujar();
    }
    if(a('data-lu-quita')!=null) cur.splice(Number(a('data-lu-quita')),1);
    else {
      var id=a('data-lu-g'), at=cur.indexOf(id);
      if(at>=0) cur.splice(at,1);
      else if(max===1) cur=[id];
      else if(cur.length<max) cur.push(id);
      else { t.classList.remove('lu-no'); void t.offsetWidth; t.classList.add('lu-no'); toast(p.name+' lleva hasta '+max+' gustos. Sacá uno para cambiarlo.'); return; }
      try{ if(navigator.vibrate&&at<0) navigator.vibrate(12); }catch(x){}
    }
    S.pdExtras[g.id]=cur; dibujar();
  });
  // Al bajar por los gustos el pote se achica para dejar lugar
  document.addEventListener('scroll',function(e){
    var b=e.target; if(!b.classList||!b.classList.contains('sheet-body')) return;
    var el=b.querySelector('.lu-arm'); if(!el) return;
    var c=chica?b.scrollTop>16:b.scrollTop>110; if(c!==chica){ chica=c; el.classList.toggle('chica',c); }
  },true);

  /* ───────── página ───────── */
  var abierto=false;
  function mostrador(){
    var c=H(), ops=gustos(), pp=potes(), i=0, h=''; if(!ops.length||!pp.length) return '';
    h+='<section class="lu-sec"><h2 class="lu-h">El mostrador</h2><p class="lu-p">'+ops.length+' gustos artesanales. Tocá uno y empezamos tu pote con ese.</p><div class="lu-most'+(abierto?' ab':'')+'" id="luMost">'
      +porFamilia(ops).map(function(x){ var j=0; return '<p class="lu-fam">'+esc(x[0])+'</p><div class="lu-tachos">'+x[1].map(function(o){ return boton(o,Math.min(i++,14)+0*j++,'data-lu-gusto="'+esc(o.id)+'"',null); }).join('')+'</div>'; }).join('')+'</div></section>';
    var cb=c.combo, cm=combo(); if(cm) h='<button class="lu-combo" data-lu-combo="1">'+pote(cm.gustos,Math.max(3,cm.gustos.length),{})+'<span>'+(cm.mas?'<span class="lu-mas">'+ic('flame')+'El más pedido</span>':'')+'<b class="lu-h" style="display:block">'+esc(cb.title)+'</b><p>'+esc(cm.text)+'</p><i>'+esc(cb.cta||'Pedir esta combinación')+'</i></span></button>'+h;
    var ev=c.evento, q=ev&&S.byId[ev.productId];
    if(q&&q.inStock!==false) h+='<section class="lu-ev"><h2 class="lu-h">'+esc(ev.title)+'</h2><p class="lu-p">'+esc(ev.text)+'</p>'+piramide()+'<button class="btn" data-lu-evento="'+esc(q.id)+'">Armar '+esc(q.name.split(' ')[0].toLowerCase())+'s · '+money(q.price)+' c/u</button></section>';
    if(!abierto) setTimeout(function(){
      var m=$('#luMost'); if(!m) return;
      var ver=function(){ abierto=true; m.classList.add('ab'); };
      if(!window.IntersectionObserver) return ver();
      var io=new IntersectionObserver(function(x){ if(x.some(function(y){ return y.isIntersecting; })){ io.disconnect(); ver(); } },{rootMargin:'0px 0px -22% 0px'}); io.observe(m);
    },60);
    return h;
  }
  /* La pirámide de vasitos, como en su foto para eventos */
  function piramide(){
    var h='', sab=['Crema del cielo','Chocolate','Frutilla a la crema','Dulce de leche','Limón','Vainilla'], k=0;
    [[0,[-96,0,96]],[-86,[-48,48]],[-172,[0]]].forEach(function(f){ f[1].forEach(function(x){ h+='<g transform="translate('+x+' '+f[0]+')"><g transform="translate(0 -10) scale(.72)">'+bocha(sab[k++])+'</g><path d="M-40 0-31 50Q0 57 31 50L40 0Z" fill="url(#luT)"/><rect x="-43" y="-4" width="86" height="10" rx="5" fill="url(#luT)"/></g>'; }); });
    return '<svg class="py" viewBox="-145 -228 290 288" aria-hidden="true">'+h+'</svg>';
  }

  window.VENTRA_SKIN={
    dress:function(){
      var b=document.body; b.classList.remove('pt-hojas','pt-puntos'); b.classList.add('sk-hel'); $('#metaTheme').setAttribute('content','#FFFFFF');
      if(!$('#luDefs')){ var d=document.createElement('div'); d.id='luDefs'; d.setAttribute('aria-hidden','true'); d.style.cssText='position:absolute;width:0;height:0;overflow:hidden';
        d.innerHTML='<svg width="0" height="0"><defs><clipPath id="luB"><path d="'+BOCHA+'"/></clipPath><linearGradient id="luT"><stop offset="0" stop-color="#D5DEE9"/><stop offset=".22" stop-color="#FFFFFF"/><stop offset=".62" stop-color="#F8FAFD"/><stop offset="1" stop-color="#C6D1DF"/></linearGradient></defs></svg>'; b.appendChild(d); }
    },
    hero:function(){
      var c=H(), pp=potes(), ch=c.evento&&S.byId[c.evento.productId], muestra=[['Frutilla a la crema','Chocolate','Crema del cielo'],['Dulce de leche','Menta granizada','Kindito','Mascarpone con frutos del bosque'],['Chocolate','Limón','Romanoff','Crema del cielo','Frutilla a la crema','Vainilla']];
      var an=[27,33,40], mx=[150,190,236];
      return '<svg class="lu-gota" viewBox="0 0 400 62" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H400V20C392 20 390 34 380 34S368 16 356 16 344 50 332 50 320 18 306 18 294 28 284 28 272 14 258 14 246 40 234 40 222 16 206 16 194 26 182 26 172 14 158 14 148 56 135 56 122 18 108 18 96 30 84 30 74 14 60 14 50 42 38 42 26 20 14 20 4 26 0 26Z" fill="#fff"/></svg>'
        +'<div class="lu-hero"><p class="lu-tit">'+esc(c.line1||'Elegí tu pote,')+' <em>'+esc(c.line2||'armá tus gustos')+'</em></p><p class="lu-sub">'+esc(c.sub||'Helado artesanal, servido como te gusta.')+'</p>'
        +'<div class="lu-potes">'+pp.slice(0,3).map(function(p,i){ var m=tope(p);
          return '<button class="lu-pt" style="width:min('+an[i]+'%,'+mx[i]+'px)" data-lu-pote="'+esc(p.id)+'" aria-label="Armar '+esc(p.name)+', hasta '+m+' gustos, '+money(p.price)+'">'+pote(muestra[i],m,{})+'<b>'+esc(p.name)+'</b><small>hasta '+m+' gusto'+(m===1?'':'s')+'</small><span>'+money(p.price)+'</span></button>'; }).join('')+'</div>'
        +(ch&&ch.inStock!==false?'<button class="lu-chico" data-lu-evento="'+esc(ch.id)+'">¿Un antojo? '+esc(ch.name)+' <b>'+money(ch.price)+'</b></button>':'')+'</div>';
    },
    reloj:function(){ return ''; },
    builder:function(){ return false; },
    cut:function(){ return null; },
    pdTop:function(p){ return top(p); },
    group:lista,
    /* Lo que dice el botón mientras no se eligió nada */
    falta:function(p){ var g=grupo(p); return g&&!(S.pdExtras[g.id]||[]).length?(tope(p)===1?'Elegí un gusto':'Elegí los gustos'):''; },
    nota:function(p){ return grupo(p)?'Ej: más chocolate que limón':''; },
    /* En el carrito, el pote con sus bochas */
    lineImg:function(x){ var m=tope(x.p); return m?'<div class="line-img lu-li">'+pote(x.extras.map(function(e){ return e.name; }),m,{mudo:1})+'</div>':''; },
    listTop:mostrador,
    cats:function(list){ document.body.classList.toggle('lu-solo',S.products.length>0&&S.products.every(function(p){ return grupo(p); })); return list; }
  };
})();
