// Los sillones del sábado: se llenan solos mientras se los mira; se puede reservar, sumar barberos y hacer que uno cancele.
(function(){
  var $ = R.$, HORAS = [10,11,12,13,14,15,16,17,18,19], NOMBRES = ['Tomi','Nico','Fede','Lauta','Cris','Uriel'];
  var GENTE = ['Lucas','Bruno','Iván','Enzo','Santi','Mateo','Joaco','Dylan','Ramiro','Facu','Gonza','Nahuel','Thiago','Lauti','Agus','Maxi','Pipe','Benja','Kevin','Rama','Juli','Axel','Seba','Mirko','Ciro','Alan','Beni','Tobi','Gino','Elías','Ulises','Franco'];
  var SERV = ['Corte','Corte y barba','Corte','Barba','Corte'];
  var n = 3, ocup = {}, orden = [], gi = 0, reloj = null, aVista = false, minuto = 21 * 60 + 4, cancelando = false;
  var grilla = $('grilla'), feed = $('feed');
  var hm = function(m){ return (Math.floor(m / 60) % 24) + ':' + ('0' + m % 60).slice(-2); };
  function cuando(){ minuto += 3 + (gi * 7) % 11; return (minuto >= 1440 ? 'Sábado, ' : 'Viernes, ') + hm(minuto); }
  // Quedan unos pocos libres para que el que mira toque uno
  function sortear(){ orden = []; HORAS.forEach(function(h, i){ for (var b = 0; b < n; b++) if ((i * 5 + b * 3 + 2) % 6) orden.push(h + '-' + b); }); orden.sort(function(a, b){ return (a.charCodeAt(1) * 31 + a.charCodeAt(3) * 17) % 13 - (b.charCodeAt(1) * 31 + b.charCodeAt(3) * 17) % 13; }); }
  function celda(h, b){
    var x = ocup[h + '-' + b], e = document.createElement(x ? 'span' : 'button');
    e.className = 'b-t' + (x ? ' on' : ''); e.setAttribute('data-k', h + '-' + b);
    if (x) { e.innerHTML = '<b></b><small></small>'; e.firstChild.textContent = x[0]; e.lastChild.textContent = x[1]; if (x[2]) e.classList.add('vos'); }
    else { e.type = 'button'; e.textContent = 'Libre'; e.setAttribute('aria-label', 'Reservar a las ' + h + ' con ' + NOMBRES[b]); e.onclick = function(){ if (ocup[h + '-' + b]) return; ocup[h + '-' + b] = ['Vos', 'Reservado', 1]; poner(h, b); contar(); decir('<b>Vos</b> reservaste ' + h + ':00 con ' + NOMBRES[b], 'Recién, sin escribirle a nadie', 1); }; }
    return e;
  }
  function poner(h, b){ var v = grilla.querySelector('[data-k="' + h + '-' + b + '"]'), e = celda(h, b); if (v) { v.replaceWith(e); e.classList.add('entra'); } return e; }
  function dibujar(){
    grilla.style.setProperty('--n', n); grilla.innerHTML = '<span></span>';
    for (var b = 0; b < n; b++) { var t = document.createElement('b'); t.className = 'b-nom'; t.textContent = NOMBRES[b]; grilla.appendChild(t); }
    HORAS.forEach(function(h){ var s = document.createElement('span'); s.className = 'b-hr num'; s.textContent = h + ':00'; grilla.appendChild(s); for (var b = 0; b < n; b++) grilla.appendChild(celda(h, b)); });
    contar();
  }
  function contar(){ var t = Object.keys(ocup).length, tot = n * HORAS.length; $('tTomados').textContent = t; $('tTotal').textContent = tot; $('tBarra').style.width = t / tot * 100 + '%'; }
  function decir(html, chico, ok){ var li = document.createElement('li'); li.className = 'nuevo' + (ok ? ' ok' : ''); li.innerHTML = html + '<small>' + chico + '</small>'; feed.insertBefore(li, feed.firstChild); while (feed.children.length > 4) feed.removeChild(feed.lastChild); }
  function entra(mudo){
    var k; do { k = orden.shift(); } while (k && ocup[k]);
    if (!k) return false;
    var p = k.split('-'), g = GENTE[gi % GENTE.length], s = SERV[gi % SERV.length]; gi++;
    ocup[k] = [g, s];
    if (!mudo) { poner(p[0], p[1]); contar(); decir(gi % 4 ? '<b>' + g + '</b> reservó ' + p[0] + ':00 con ' + NOMBRES[p[1]] : '<b>' + g + '</b> dejó la seña de $5.000', cuando()); }
    return true;
  }
  function andar(){ clearInterval(reloj); reloj = null; if (aVista && !R.quieto) reloj = setInterval(function(){ if (cancelando) return; if (!entra()) { clearInterval(reloj); reloj = null; } }, 420); }
  function cambiar(d){
    n = Math.max(1, Math.min(6, n + d));
    Object.keys(ocup).forEach(function(k){ if (+k.split('-')[1] >= n) delete ocup[k]; });
    sortear(); if (R.quieto) while (entra(true)); dibujar(); andar();
    $('cuantos').textContent = n; $('menos').disabled = n === 1; $('mas').disabled = n === 6;
    $('igual').textContent = n === 1 ? 'Y si mañana sumás otro sillón, sigue igual.' : n === 6 ? 'Seis barberos y el precio no se movió.' : 'Lo mismo que si fueras uno solo.';
  }
  $('menos').onclick = function(){ cambiar(-1); }; $('mas').onclick = function(){ cambiar(1); };
  $('cancela').onclick = function(){
    if (cancelando) return; var ks = Object.keys(ocup).filter(function(k){ return !ocup[k][2]; }); if (!ks.length) return;
    var k = ks[Math.floor(ks.length / 2)], p = k.split('-'), q = ocup[k][0], nuevo = GENTE[(gi + 9) % GENTE.length]; if (nuevo === q) nuevo = 'Ciro';
    cancelando = true; this.disabled = true; var btn = this;
    delete ocup[k]; var e = poner(p[0], p[1]); e.classList.add('libera'); e.textContent = 'Se liberó'; contar(); decir('<b>' + q + '</b> canceló las ' + p[0] + ':00', 'Ventra le avisa a la lista de espera');
    setTimeout(function(){ ocup[k] = [nuevo, 'Lista de espera', 1]; poner(p[0], p[1]); contar(); decir('<b>' + nuevo + '</b> tomó las ' + p[0] + ':00', 'Estaba en la lista de espera', 1); cancelando = false; btn.disabled = false; }, R.quieto ? 600 : 2200);
  };
  sortear(); if (R.quieto) while (entra(true)); else { for (var i = 0; i < 5; i++) entra(true); feed.innerHTML = ''; decir('<b>Bruno</b> reservó 19:00 con Nico', 'Viernes, 20:51'); decir('<b>Lucas</b> dejó la seña de $5.000', 'Viernes, 21:02'); }
  dibujar();
  R.alVer($('tablero'), function(){ aVista = true; andar(); }, function(){ aVista = false; andar(); });

  R.calc(['faltas','corte','sena'], [String, R.money, R.money], function(f, c, s){ $('pierde').textContent = R.money(f * 4.3 * c); $('queda').textContent = R.money(f * 4.3 * Math.min(s, c)); });
})();
