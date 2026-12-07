// El complejo: se mueve la hora, se hace de noche y las canchas vacías quedan apagadas hasta que alguien reserva.
(function(){
  var $ = R.$, com = $('complejo'), hora = $('hora'), PRECIO = { a:48000, b:48000, c:30000 };
  var F = 'Turno fijo', U = {
    a:{ 17:['Escuelita',F], 18:['Escuelita',F], 19:['Los del laburo','Reservó anoche, 23:50'], 20:['Vecinos FC',F], 21:['Los del jueves',F], 22:['Facu y los pibes','Reservó el martes'] },
    b:{ 18:['Las del barrio',F], 19:['Cumple de Beni','Pagó completo'], 20:['Quinto B','Reservó en el recreo'], 21:['Los primos','Reservó a la 1:14 am'] },
    c:{ 16:['Nora y Susi',F], 18:['Clase con Ema',F], 19:['Clase con Ema',F], 20:['Dobles mixtos','Reservó el domingo'], 21:['Vale y Romi','Reservó el lunes'] }
  };
  var tocado = false, reloj = null;
  function dibujar(cual){
    var h = +hora.value, plata = 0;
    $('kHora').textContent = h; hora.setAttribute('aria-valuetext', h + ' horas');
    com.classList.toggle('dia', h < 18); com.classList.toggle('tarde', h === 18 || h === 19); com.classList.toggle('noche', h > 19);
    [].forEach.call(document.querySelectorAll('.k-c'), function(c){
      var k = c.getAttribute('data-c'), x = U[k][h], q = c.querySelector('.k-quien');
      c.classList.toggle('on', !!x); c.classList.toggle('prende', cual === k);
      if (x) { q.innerHTML = '<b></b><small></small>'; q.firstChild.textContent = x[0]; q.lastChild.textContent = x[1]; }
      else { q.innerHTML = '<b>Libre</b><button type="button">Reservar</button>'; var b = q.querySelector('button'); b.setAttribute('aria-label', 'Reservar ' + c.querySelector('.k-nom').textContent + ' a las ' + h); b.onclick = function(){ parar(); U[k][h] = ['Tu equipo', 'Reservaste recién']; dibujar(k); }; }
      Object.keys(U[k]).forEach(function(t){ if (+t <= h) plata += PRECIO[k]; });
    });
    $('kPlata').textContent = R.money(plata);
  }
  function parar(){ tocado = true; clearInterval(reloj); reloj = null; }
  hora.addEventListener('input', function(){ parar(); dibujar(); });
  if (!R.quieto) { hora.value = 18; R.alVer(com, function(){ com.classList.add('anda'); if (!tocado && !reloj) reloj = setInterval(function(){ if (+hora.value >= 22) return parar(); hora.value = +hora.value + 1; dibujar(); }, 1500); }, function(){ com.classList.remove('anda'); clearInterval(reloj); reloj = null; }); }
  dibujar();

  R.calc(['vacias','precio','llenas'], [String, R.money, String], function(v, p, l){ $('deja').textContent = R.money(v * p * 4.3); $('entra').textContent = R.money(v * p * 4.3 * l / 10); });
})();
