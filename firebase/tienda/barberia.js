/* Estilo "Barbería" (cfg.skin = 'barberia'): barberías con agenda de turnos. Lo carga index.html solo en esas páginas;
   si este archivo no llega a bajar, la página se ve con el diseño común.
   cfg.barberia = {kicker, line2, sub, fotos:{idDeServicio: url}}  (todo opcional)
   - Portada con la foto del local oscurecida y un poste de barbero que gira. Estado del día con los turnos de verdad:
     "Hoy quedan 6 turnos · el próximo 15:45 con Bruno".
   - "Lo antes posible": elegís qué te hacés y te muestra el primer turno libre con cualquier barbero; un toque más y
     queda la reserva lista para poner tu nombre.
   - Barberos en tarjetas grandes con su foto y su próximo turno libre.
   - Servicios con una foto de sus trabajos (cfg.barberia.fotos, o los cortes con fotos de la galería).
   No cambia horarios, precios ni cómo se reserva: usa la misma reserva de siempre. */
(function(){
  var B=function(){ return (S.cfg&&S.cfg.barberia)||{}; };

  /* ───────── estilos ───────── */
  var css=document.createElement('style');
  css.textContent=`
  body.sk-barberia .hero-cover{height:auto;max-width:none;border-radius:0;aspect-ratio:auto;overflow:hidden;background:#0B0B0C}
  body.sk-barberia .hero-cover::after{display:none}
  body.sk-barberia .hero-card{margin-top:-24px;position:relative;z-index:3}
  .bb-hero{position:relative;z-index:2;max-width:1288px;margin:0 auto;padding:28px 20px 48px;min-height:440px;color:#F4F1EC;overflow:hidden}
  .bb-fondo{position:absolute;inset:0;z-index:-1;background:center/cover no-repeat;opacity:.32;filter:grayscale(1) contrast(1.1)}
  .bb-hero::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,#0B0B0C 18%,rgba(11,11,12,.55) 70%,rgba(11,11,12,.2)),linear-gradient(0deg,#0B0B0C,transparent 45%)}
  .bb-poste{position:absolute;right:5%;top:30px;width:46px;filter:drop-shadow(0 18px 24px rgba(0,0,0,.6))}
  .bb-poste svg{display:block;width:100%;overflow:visible}
  .bb-rayas{animation:bbSube 1.4s linear infinite}
  @keyframes bbSube{to{transform:translateY(-48px)}}
  .bb-txt{position:relative;max-width:calc(100% - 70px)}
  .bb-kick{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:99px;border:1px solid rgba(255,255,255,.18);font:700 12px Inter,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#E9E3DA}
  .bb-kick svg{width:15px;height:15px;color:var(--brand)}
  .bb-tit{margin:16px 0 0;font:700 clamp(54px,15vw,96px)/.92 'Oswald','Plus Jakarta Sans',sans-serif;text-transform:uppercase;letter-spacing:-.01em}
  .bb-tit em{display:block;font-style:normal;color:var(--brand);font-size:.5em;letter-spacing:.14em;margin-top:6px}
  .bb-sub{margin:14px 0 0;font:500 15px/1.45 Inter,sans-serif;color:#CFC8BD;max-width:32ch}
  .bb-estado{display:inline-flex;align-items:center;gap:8px;margin-top:16px;padding:8px 13px;border-radius:12px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.1);font:600 13.5px Inter,sans-serif;color:#F4F1EC}
  .bb-estado i{width:8px;height:8px;border-radius:50%;background:#3DDC84;box-shadow:0 0 0 0 rgba(61,220,132,.6);animation:bbLate 1.8s infinite}
  .bb-estado.off i{background:#9A948B;animation:none}
  .bb-estado.mio{cursor:pointer;background:color-mix(in srgb,var(--brand) 26%,transparent);border-color:color-mix(in srgb,var(--brand) 60%,transparent)}
  .bb-estado.mio i{background:#fff}
  .bb-estado.wait i{background:#9A948B}
  @keyframes bbLate{70%{box-shadow:0 0 0 8px rgba(61,220,132,0)}100%{box-shadow:0 0 0 0 rgba(61,220,132,0)}}
  .bb-btns{position:relative;display:flex;flex-direction:column;gap:10px;margin-top:22px}
  .bb-btn{height:54px;border-radius:16px;display:flex;align-items:center;justify-content:center;gap:9px;font:800 16px 'Plus Jakarta Sans',sans-serif}
  .bb-btn svg{width:19px;height:19px}
  .bb-btn.a{background:var(--brand);color:#fff;box-shadow:0 12px 26px -12px var(--brand)}
  .bb-btn.b{background:rgba(255,255,255,.08);color:#F4F1EC;border:1px solid rgba(255,255,255,.16)}

  /* Lo antes posible: ficha que sube con lo que te hacés y el primer turno libre */
  .bb-sh .sheet-head h3{display:flex;align-items:center;gap:8px}
  .bb-sh .sheet-head h3 svg{width:20px;height:20px;color:var(--brand)}
  .bb-sh-sub{margin:0 0 14px;font:500 14px/1.45 Inter,sans-serif;color:var(--ink-2)}
  .bb-ya-l{display:grid;gap:10px;padding-bottom:6px}
  .bb-op{display:flex;align-items:center;gap:12px;width:100%;padding:12px;border-radius:16px;background:var(--surface);color:var(--ink);text-align:left;border:1px solid var(--line);
    opacity:0;transform:translateY(10px);animation:bbEntra .35s cubic-bezier(.2,.9,.3,1.1) forwards;transition:border-color .15s,transform .15s}
  .bb-op:active{transform:scale(.98)}
  .bb-op:hover{border-color:var(--brand)}
  @keyframes bbEntra{to{opacity:1;transform:none}}
  .bb-op .tx{flex:1;min-width:0}
  .bb-op b{display:block;font:700 15px 'Plus Jakarta Sans',sans-serif}
  .bb-op small{display:flex;align-items:center;gap:6px;margin-top:3px;font:600 13px Inter,sans-serif;color:var(--ink-3)}
  .bb-op small.ok{color:var(--ok,#16A34A)}
  .bb-op small.ok::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
  .bb-op small.cargando{display:block;width:62%;height:12px;margin-top:6px;border-radius:6px;background:linear-gradient(90deg,var(--line-2) 0,var(--line) 50%,var(--line-2) 100%);background-size:200% 100%;animation:bbBrilla 1.1s linear infinite}
  @keyframes bbBrilla{to{background-position:-200% 0}}
  .bb-op .pr{font:800 14px 'Plus Jakarta Sans',sans-serif;color:var(--ink);white-space:nowrap}
  .bb-op[disabled]{opacity:.55}

  /* Barberos: tarjetas grandes con la foto */
  .sk-barberia .team{gap:12px}
  .sk-barberia .tm{flex:0 0 172px;padding:0 0 14px;overflow:hidden;border-radius:22px;gap:4px}
  .sk-barberia .tm-av{width:100%;height:auto;aspect-ratio:1;border-radius:0;box-shadow:none;margin:0 0 8px;font-size:54px;position:relative}
  .sk-barberia .tm-av img{border-radius:0}
  .sk-barberia .tm-av::after{content:"";position:absolute;inset:auto 0 0;height:40%;background:linear-gradient(0deg,rgba(0,0,0,.35),transparent)}
  .sk-barberia .tm b{font-size:15.5px;padding:0 10px}
  .sk-barberia .tm .bk-next{font-size:12.5px;padding:3px 9px;border-radius:99px;background:color-mix(in srgb,var(--ok,#16A34A) 14%,transparent)}
  .sk-barberia .tm .bk-next.wait,.sk-barberia .tm .bk-next.none{background:none}

  /* Servicios con foto */
  .sk-barberia .svc-ic,.bb-op .svc-ic{position:relative;width:58px;height:58px;border-radius:14px;overflow:hidden;flex-shrink:0;align-self:center;color:#fff;
    background:repeating-linear-gradient(135deg,transparent 0 9px,color-mix(in srgb,var(--brand) 22%,transparent) 9px 18px),linear-gradient(160deg,#2A2A2E,#111113)}
  .sk-barberia .svc-ic svg.i,.bb-op .svc-ic svg.i{width:26px;height:26px;filter:drop-shadow(0 2px 4px rgba(0,0,0,.5))}
  .svc-ic.ph{padding:0;background:#000}
  .svc-ic.ph img{width:100%;height:100%;object-fit:cover;display:block}

  @media(min-width:760px){
    .bb-hero{min-height:470px;padding:56px 40px 64px}
    .bb-poste{right:12%;top:46px;width:62px}
    .bb-btns{flex-direction:row;max-width:620px}
    .bb-btn{flex:1}
    .bb-sub{font-size:17px}
  }
  @media(prefers-reduced-motion:reduce){.bb-rayas,.bb-estado i{animation:none}}
  `;
  document.head.appendChild(css);
  var f=document.createElement('link'); f.rel='stylesheet'; f.href='https://fonts.googleapis.com/css2?family=Oswald:wght@600;700&display=swap'; document.head.appendChild(f);

  /* ───────── el poste ───────── */
  function poste(){
    var r='', i;
    // Rayas en diagonal rojo / blanco / azul; suben en loop (el dibujo se repite cada 48)
    for(i=-2;i<10;i++){ var y=i*48;
      r+='<path d="M-10 '+(y+16)+'L70 '+(y-14)+'V'+(y+2)+'L-10 '+(y+32)+'Z" style="fill:var(--brand)"/>'
        +'<path d="M-10 '+(y+32)+'L70 '+(y+2)+'V'+(y+18)+'L-10 '+(y+48)+'Z" fill="#1E3A8A"/>'; }
    return '<svg viewBox="0 0 60 330" aria-hidden="true"><defs><clipPath id="bbVidrio"><rect x="8" y="40" width="44" height="250" rx="22"/></clipPath>'
      +'<linearGradient id="bbMetal" x1="0" x2="1"><stop offset="0" stop-color="#8E8E93"/><stop offset=".45" stop-color="#F2F2F2"/><stop offset="1" stop-color="#6B6B70"/></linearGradient>'
      +'<linearGradient id="bbBrillo" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".3" stop-color="#fff" stop-opacity=".35"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></linearGradient></defs>'
      +'<circle cx="30" cy="16" r="13" fill="url(#bbMetal)"/><rect x="4" y="26" width="52" height="16" rx="5" fill="url(#bbMetal)"/>'
      +'<g clip-path="url(#bbVidrio)"><rect x="8" y="40" width="44" height="250" fill="#F7F5F0"/><g class="bb-rayas">'+r+'</g><rect x="8" y="40" width="44" height="250" fill="url(#bbBrillo)"/></g>'
      +'<rect x="4" y="288" width="52" height="16" rx="5" fill="url(#bbMetal)"/><path d="M14 304h32l-4 18H18Z" fill="url(#bbMetal)"/></svg>';
  }

  /* ───────── estado del día (con los turnos de verdad) ───────── */
  function servicioBase(){ var l=agServices(); return l.filter(function(v){ return /corte|pelo|cabello/i.test(v.name); })[0]||l[0]; }
  function conQuien(id){ var st=agStaff().filter(function(x){ return x.id===id; })[0]; return st?' con '+firstName(st.name):''; }
  function llenarEstado(){
    var el=document.getElementById('bbEstado'); if(!el||el._lleno) return; el._lleno=true;
    // Ya tiene turno: en vez de los turnos del día, el suyo (y al tocarlo baja a la tarjeta con cómo llegar y cambiarlo)
    var nx=typeof nextBk==='function'&&nextBk();
    if(nx){ el.className='bb-estado mio'; var dia=shortDay(nx.date); if(!/^(hoy|mañana)$/.test(dia)) dia='el '+dia;
      el.innerHTML='<i></i>Tu turno es '+dia+' a las '+esc(nx.time)+(nx.staffName?' con '+esc(firstName(nx.staffName)):'');
      el.onclick=function(){ var c=document.getElementById('nextBk'); if(c) c.scrollIntoView({behavior:'smooth',block:'center'}); }; return; }
    var sv=servicioBase(); if(!sv){ el.remove(); return; }
    var hoy=localNow().dateKey, min=minStartFor(hoy), staff=bkStaffFor(sv);
    var cuenta=min===Infinity?Promise.resolve(null):loadBusy(hoy).then(function(busy){
      var n=0, best=null;
      staff.forEach(function(st){ var ts=freeStarts(st,sv,hoy,busy,min); n+=ts.length; if(ts.length&&(!best||ts[0]<best.t)) best={t:ts[0],staffId:st.id}; });
      return n?{n:n,best:best}:null;
    });
    cuenta.then(function(h){
      if(h){ el.className='bb-estado'; el.innerHTML='<i></i>Hoy quedan '+h.n+' turno'+(h.n>1?'s':'')+' · el próximo '+hhmm(h.best.t)+esc(conQuien(h.best.staffId)); return; }
      return firstFree(staff,sv).then(function(r){
        el.className='bb-estado off';
        el.innerHTML='<i></i>'+(r?'Hoy no quedan turnos · el próximo: '+esc(nextText(r))+esc(conQuien(r.staffId)):'Por ahora sin turnos libres');
      });
    }).catch(function(){ el.remove(); });
  }

  /* ───────── Lo antes posible ───────── */
  var ya={}, yaListo=null;
  function opciones(){
    // Los servicios cortos primero (lo que se hace "ya"), hasta 4
    return agServices().filter(function(v){ return (Number(v.durationMin)||45)<=60 && bkStaffFor(v).length; }).slice(0,4);
  }
  // Se buscan apenas carga la página: al tocar el botón ya están (y si no, se ven cargando y se completan solos)
  function buscarYa(){
    if(yaListo) return yaListo;
    var chain=Promise.resolve();
    opciones().forEach(function(v){ chain=chain.then(function(){ return firstFree(bkStaffFor(v),v,14).then(function(r){ ya[v.id]=r||false; pintarOp(v.id); }); }); });
    return yaListo=chain;
  }
  function textoOp(id){ var r=ya[id]; return r===undefined?null:r?nextText(r)+conQuien(r.staffId):'Sin lugar por ahora'; }
  function pintarOp(id){
    var b=document.querySelector('#bbSheet [data-id="'+id+'"]'); if(!b) return;
    var t=textoOp(id), sm=b.querySelector('small'); if(t==null) return;
    b.disabled=!ya[id]; sm.className=ya[id]?'ok':''; sm.textContent=t;
  }
  function abrirYa(){
    var el=document.getElementById('bbSheet');
    if(!el){ el=document.createElement('div'); el.id='bbSheet'; el.className='sheet bb-sh'; el.setAttribute('role','dialog'); el.setAttribute('aria-modal','true'); document.body.appendChild(el); }
    el.innerHTML='<div class="grab"></div><div class="sheet-head"><h3>'+ic('clock')+'Lo antes posible</h3><button class="sheet-close" data-act="close" aria-label="Cerrar">'+ic('x')+'</button></div>'
      +'<div class="sheet-body"><p class="bb-sh-sub">Elegí qué te hacés: te damos el primer turno libre, con el barbero que esté.</p><div class="bb-ya-l">'
      +opciones().map(function(v,i){ var t=textoOp(v.id), img=fotoServicio(v);
        return '<button class="bb-op" type="button" data-bb="turno" data-id="'+esc(v.id)+'" style="animation-delay:'+(i*70)+'ms"'+(t!=null&&!ya[v.id]?' disabled':'')+'>'
          +(img?'<span class="svc-ic ph"><img src="'+esc(img)+'" alt=""></span>':'<span class="svc-ic">'+svcIcon(v)+'</span>')
          +'<span class="tx"><b>'+esc(v.name)+'</b>'+(t==null?'<small class="cargando"></small>':'<small class="'+(ya[v.id]?'ok':'')+'">'+esc(t)+'</small>')+'</span>'
          +'<span class="pr">'+money(v.price)+'</span></button>';
      }).join('')+'</div></div>';
    openSheet('bbSheet');
    buscarYa();
  }
  function reservarYa(id){
    var sv=agServices().filter(function(v){ return v.id===id; })[0], r=ya[id]; if(!sv||!r) return;
    // La misma reserva de siempre, con el día y la hora ya elegidos: si siguen libres pasa directo a los datos
    closeSheets();
    S.bk={step:'time',serviceId:sv.id,staffId:r.staffId,day:r.k,time:null,dayPicked:true,want:{day:r.k,t:r.t},sizeId:null};
    S.bkLast=S.bk.step; S.bkProgFrom=0; renderBooking(); openSheet('bookSheet');
  }
  document.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('[data-bb]'); if(!b) return;
    var a=b.getAttribute('data-bb');
    if(a==='ya'){ e.preventDefault(); abrirYa(); }
    else if(a==='turno'){ e.preventDefault(); reservarYa(b.getAttribute('data-id')); }
    else if(a==='equipo'){ e.preventDefault(); var t=document.querySelector('.team'); if(t) window.scrollTo({top:t.getBoundingClientRect().top+scrollY-120,behavior:'smooth'}); }
  });

  /* ───────── servicios con foto ───────── */
  function fotoServicio(v){
    var m=B().fotos; if(m&&m[v.id]) return m[v.id];
    return '';
  }

  window.VENTRA_SKIN={
    agenda:true,
    dress:function(){ document.body.classList.add('sk-barberia'); $('#metaTheme').setAttribute('content','#0B0B0C'); },
    hero:function(){
      var c=S.cfg, b=B(), lugar=(String(c.address||'').split(',')[1]||'').trim();
      setTimeout(function(){ llenarEstado(); setTimeout(buscarYa,400); },0);
      return '<div class="bb-hero">'+(c.bannerUrl?'<div class="bb-fondo" style="background-image:url(\''+esc(c.bannerUrl)+'\')"></div>':'')
        +'<div class="bb-poste">'+poste()+'</div>'
        +'<div class="bb-txt"><span class="bb-kick">'+ic('scissors')+esc(b.kicker||('Barbería'+(lugar?' · '+lugar:'')))+'</span>'
        +'<p class="bb-tit">'+esc(c.businessName||'')+'<em>'+esc(b.line2||'Barber shop')+'</em></p>'
        +(b.sub||c.description?'<p class="bb-sub">'+esc(b.sub||String(c.description).split(/\.\s/)[0].replace(/\.$/,'')+'.')+'</p>':'')
        +'<span class="bb-estado wait" id="bbEstado"><i></i>Buscando turnos…</span></div>'
        +'<div class="bb-btns"><button class="bb-btn a" type="button" data-bb="ya">'+ic('clock')+'Lo antes posible</button>'
        +(agStaff().length>1?'<button class="bb-btn b" type="button" data-bb="equipo">Elegí tu barbero</button>':'')+'</div>'
        +'</div>';
    },
    reloj:function(){ return ''; },
    builder:function(){ return false; },
    bowl:function(){ return ''; }, mini:function(){ return ''; },
    cut:function(){ return null; },
    svcImg:fotoServicio,
    cats:function(list){ return list; }
  };
})();
