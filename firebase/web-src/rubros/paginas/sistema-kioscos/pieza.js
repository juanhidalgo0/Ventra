// La foto de la boleta: pasa la luz por el papel y cada renglón aparece del otro lado con stock, costo y precio nuevo.
(function(){
  var $ = R.$, filas = [].slice.call(document.querySelectorAll('#res tbody tr')), papel = [].slice.call(document.querySelectorAll('#papel tbody tr'));
  var visor = document.querySelector('.k-visor'), luz = document.querySelector('.k-luz'), boton = $('disparo'), ts = [], yaFue = false;
  var precio = function(c, g){ return Math.ceil(c * (1 + g / 100) / 50) * 50; };
  function cuentas(){
    var g = +$('gana').value, dif = 0;
    $('ganaOut').textContent = g + ' %';
    filas.forEach(function(f){
      var v = precio(+f.getAttribute('data-v'), g), n = precio(+f.getAttribute('data-n'), g);
      f.querySelector('.pv').textContent = R.money(v); f.querySelector('.pn').textContent = R.money(n);
      dif += (n - v) * +f.getAttribute('data-c');
    });
    $('deja').textContent = R.money(dif);
  }
  $('gana').addEventListener('input', cuentas); cuentas();

  function parar(){ ts.forEach(clearTimeout); ts = []; luz.classList.remove('va'); papel.forEach(function(f){ f.classList.remove('lee'); }); }
  function todo(){ filas.forEach(function(f){ f.classList.remove('falta', 'llega'); }); }
  function foto(){
    parar(); if (R.quieto) return todo();
    boton.disabled = true; filas.forEach(function(f){ f.classList.remove('llega'); f.classList.add('falta'); });
    visor.classList.remove('flash'); void visor.offsetWidth; visor.classList.add('flash');
    ts.push(setTimeout(function(){ luz.classList.add('va'); }, 350));
    filas.forEach(function(f, i){ ts.push(setTimeout(function(){ papel[i].classList.add('lee'); f.classList.remove('falta'); f.classList.add('llega'); }, 1300 + i * 330)); });
    ts.push(setTimeout(function(){ parar(); visor.classList.remove('flash'); boton.disabled = false; boton.querySelector('span').textContent = 'Sacarla de nuevo'; }, 3500));
  }
  boton.onclick = foto;
  // La primera se saca sola al llegar; si uno se va de la pantalla, queda terminada
  R.alVer($('foto'), function(){ if (!yaFue) { yaFue = true; foto(); } }, function(){ if (ts.length) { parar(); todo(); boton.disabled = false; } });

  // Ventas de esos productos × lo que subió el costo (el costo es la venta / 1,4)
  R.calc(['vende','viejos','subio'], [R.money, String, function(n){ return n + ' %'; }], function(v, p, s){ $('pierde').textContent = R.money(Math.round(v * 30 * p / 100 * s / 100 / 1.4 / 100) * 100); });
})();
