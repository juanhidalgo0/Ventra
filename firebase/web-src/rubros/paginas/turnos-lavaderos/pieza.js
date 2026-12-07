// La semana del lavadero: los autos hacen cola el sábado; con turno se reparten. También se pueden mover de a uno.
(function(){
  var $ = R.$, cs = [].slice.call(document.querySelectorAll('.l-coche')), ms = [].slice.call(document.querySelectorAll('.l-modo button')), DIAS = ['martes','miércoles','jueves','viernes','sábado'], TOPE = 4;
  cs.forEach(function(c){ c.ini = c.dia = +c.getAttribute('data-d'); });
  function en(d){ return cs.filter(function(c){ return c.dia === d; }); }
  function libre(){ var m = 0; for (var d = 1; d < 4; d++) if (en(d).length < en(m).length) m = d; return m; }
  function dibujar(ultimo){
    for (var d = 0; d < 5; d++) en(d).forEach(function(c, i){ c.style.setProperty('--d', d); c.style.setProperty('--f', i); var t = d === 4 && en(4).length > TOPE; c.classList.toggle('toca', t); c.tabIndex = t ? 0 : -1; c.setAttribute('aria-label', t ? 'Mover este auto del sábado a otro día' : 'Auto del ' + DIAS[d]); });
    var n = en(4).length, m = Math.floor((n - 1) / 2) * 45, bien = n <= TOPE;
    document.querySelector('.l-espera').classList.toggle('bien', bien);
    $('lEspera').textContent = bien ? 'Nada' : (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 : '') : m + ' min').replace(/^(\d) h$/, '$1 horas').replace(/^1 horas/, '1 hora');
    $('lDice').textContent = bien ? 'Los mismos 16 autos. Cada uno llega a su hora y el martes ya no tomás tanto mate.' : ultimo != null ? 'Ese vio el sábado lleno y reservó el ' + DIAS[ultimo] + '. Seguí moviendo.' : 'Con dos boxes y 45 minutos por auto, al noveno le toca pasado el mediodía. Si es que se queda.';
    ms.forEach(function(b){ b.setAttribute('aria-pressed', (b.getAttribute('data-m') === '1') === bien); });
  }
  cs.forEach(function(c){ c.onclick = function(){ if (c.dia !== 4 || en(4).length <= TOPE) return; c.style.setProperty('--t', '0ms'); c.dia = libre(); dibujar(c.dia); }; });
  function modo(turno){ if (turno) { var k = 0; while (en(4).length > TOPE) { var l = en(4), c = l[l.length - 1]; c.style.setProperty('--t', k++ * 90 + 'ms'); c.dia = libre(); } } else cs.forEach(function(c, i){ c.style.setProperty('--t', i * 20 + 'ms'); c.dia = c.ini; }); dibujar(); }
  ms.forEach(function(b){ b.onclick = function(){ modo(b.getAttribute('data-m') === '1'); }; });
  dibujar();

  R.calc(['van','lav','vuelven'], [String, R.money, String], function(v, l, q){ var t = v * l * 4.3; $('pierde').textContent = R.money(t); $('vuelve').textContent = R.money(t * q / 10); });
})();
