// Armá un pedido: lo que se toca en la carta aparece en el WhatsApp del local, con el mismo texto que manda Ventra.
(function(){
  var $ = R.$, filas = [].slice.call(document.querySelectorAll('#carta li')), msj = $('msj');
  var PAN = 1800, ENVIO = 1800, GRATIS = 40000;
  function leer(f){ return { k:f.getAttribute('data-k'), n:f.getAttribute('data-n'), p:+f.getAttribute('data-p'), q:+f.getAttribute('data-q') }; }
  function dibujar(){
    var sub = 0, ren = [];
    filas.forEach(function(f){
      var x = leer(f), b = f.querySelectorAll('button'), o = f.querySelector('output');
      o.textContent = x.q; o.hidden = b[0].hidden = !x.q;
      if (!x.q) return;
      var u = x.p + (x.k === 'doble' && $('oPan').checked ? PAN : 0), t = '<b>' + x.q + 'x</b> ' + x.n + ' — ' + R.money(u * x.q);
      sub += u * x.q;
      if (x.k === 'doble') t += ($('oPan').checked ? '<br><span class="t">+ Panceta</span>' : '') + ($('oCeb').checked ? '<br><i class="t">sin cebolla</i>' : '');
      ren.push(t);
    });
    if (!ren.length) { msj.innerHTML = '<p>Todavía no pediste nada. Tocá un + de la carta.</p>'; return; }
    var lleva = document.querySelector('[name=como]:checked').value === 'e', env = lleva ? (sub >= GRATIS ? 0 : ENVIO) : 0;
    msj.innerHTML = '<p>Hola! Quiero hacer un pedido en <b>Lo de Beto</b></p><p><b>Pedido #4821</b></p><p>' + ren.join('<br>') + '</p><p>' + (lleva ? 'Envío: ' + (env ? R.money(env) : 'gratis') + '<br>' : '') + '<b>Total: ' + R.money(sub + env) + '</b></p><p>' + (lleva ? '<b>Envío a:</b> Lavalle 934' : '<b>Retiro en el local</b>') + '<br><b>Pago:</b> Transferencia<br><b>A nombre de:</b> Cami</p>';
    if (!R.quieto) { msj.classList.remove('late'); void msj.offsetWidth; msj.classList.add('late'); }
  }
  $('carta').addEventListener('click', function(e){
    var b = e.target.closest('button'); if (!b) return; var f = b.closest('li');
    f.setAttribute('data-q', Math.max(0, Math.min(9, +f.getAttribute('data-q') + +b.getAttribute('data-d')))); dibujar();
    if (b.hidden) f.querySelector('[data-d="1"]').focus();
  });
  document.querySelector('.c-ops').addEventListener('change', dibujar);

  R.calc(['peds','tick','comi'], [String, R.money, function(n){ return n + ' %'; }], function(p, t, c){ var s = p * 4.3 * t * c / 100; $('saca').textContent = R.money(s); $('queda').textContent = R.money(s / 2); });
})();
