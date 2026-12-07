// El día es una uña de 9 a 19: cada servicio la pinta lo que dura, y lo que ya no entra deja de ofrecerse.
(function(){
  var $ = R.$, TOTAL = 600, dia = $('unaDia'), bots = [].slice.call(document.querySelectorAll('.u-paleta button'));
  var S = {}; bots.forEach(function(b){ var g = function(k){ return b.getAttribute('data-' + k); }; S[g('id')] = { n:g('n'), m:+g('m'), p:+g('p'), c:g('c'), l:g('l'), b:b, chico:b.querySelector('small').textContent }; });
  var hoy = ['kap','semi','esc','ret'];
  var dur = function(m){ return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 : ''); };
  function dibujar(nuevo){
    var t = 0, plata = 0; dia.innerHTML = '';
    hoy.forEach(function(id, i){
      var s = S[id], e = document.createElement('button'); e.type = 'button'; e.className = 'u-b' + (nuevo && i === hoy.length - 1 ? ' entra' : '');
      e.style.cssText = 'left:' + t / 6 + '%;width:' + s.m / 6 + '%;background:' + s.c + ';color:' + s.l; e.setAttribute('aria-label', 'Sacar ' + s.n);
      if (s.m >= 60) { var b = document.createElement('b'); b.textContent = s.n; e.appendChild(b); }
      e.onclick = function(){ hoy.splice(i, 1); dibujar(); }; dia.appendChild(e); t += s.m; plata += s.p;
    });
    var queda = TOTAL - t, no = [];
    Object.keys(S).forEach(function(id){ var s = S[id], entra = s.m <= queda; s.b.disabled = !entra; s.b.querySelector('small').textContent = entra ? s.chico : 'Hoy ya no entra'; if (!entra) no.push(s.n.toLowerCase()); });
    $('uPlata').textContent = R.money(plata); $('uTurnos').textContent = hoy.length + (hoy.length === 1 ? ' turno' : ' turnos'); $('uQueda').textContent = queda ? (queda === 60 || queda < 60 ? 'queda ' : 'quedan ') + dur(queda) : 'día completo';
    $('uDice').textContent = !queda ? 'Se llenó el jueves. El que entre ahora a tu página ve el viernes.' : no.length ? (no.length === 1 ? 'Para ' + no[0] + ' ya no hay tiempo' : 'Para ' + no.slice(0, -1).join(', ') + ' y ' + no[no.length - 1] + ' ya no hay tiempo') + ': tu página tampoco lo ofrece.' : 'Tus clientas solo ven los horarios donde entra lo que eligieron.';
  }
  bots.forEach(function(b){ b.onclick = function(){ hoy.push(b.getAttribute('data-id')); dibujar(true); }; });
  $('uBorrar').onclick = function(){ hoy = []; dibujar(); };
  dibujar();

  R.calc(['charlas','mins','kap'], [String, String, R.money], function(c, m, k){ var h = c * m * 25 / 60, n = Math.floor(h / 1.25); $('horas').textContent = Math.round(h) + (Math.round(h) === 1 ? ' hora' : ' horas'); $('manos').textContent = n + (n === 1 ? ' kapping' : ' kappings'); $('plata').textContent = R.money(n * k); });
})();
