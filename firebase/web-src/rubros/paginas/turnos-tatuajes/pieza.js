// La regla: el dibujo crece en el calco y cambian las horas que ocupa y la seña.
(function(){
  var $ = R.$, mesa = $('mesa');
  var T = [[5,'Chico, hasta 5 cm',60,60000],[12,'Mediano, hasta 12 cm',150,140000],[20,'Grande, hasta 20 cm',240,240000],[99,'Sesión completa',420,380000]];
  var hm = function(m){ var h = Math.floor(m / 60); return m % 60 ? h + ':' + ('0' + m % 60).slice(-2) : String(h); };
  R.calc(['cm'], [function(n){ return n + ' cm'; }], function(n){
    var t = T.filter(function(x){ return n <= x[0]; })[0], m = t[2];
    mesa.style.setProperty('--cm', n); $('tCm').textContent = n; $('tNom').textContent = t[1];
    $('tHoras').textContent = Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 : ''); $('tPrecio').textContent = R.money(t[3]); $('tSena').textContent = R.money(t[3] * .3);
    $('tBloque').style.width = m / 5.4 + '%'; $('tRango').textContent = m < 90 ? '11 a 12' : '11 a ' + hm(660 + m);
  });
  var bs = [].slice.call(document.querySelectorAll('.t-elegir button')), ds = [].slice.call(document.querySelectorAll('[data-dib]'));
  bs.forEach(function(b){ b.onclick = function(){ bs.forEach(function(x){ x.setAttribute('aria-pressed', x === b); }); ds.forEach(function(d){ d.toggleAttribute('hidden', d.getAttribute('data-dib') !== b.getAttribute('data-k')); }); }; });
  // La primera vez que se la ve, la regla se mueve sola para mostrar que se mueve
  var cm = $('cm'), hecho = R.quieto;
  R.alVer(mesa, function(){ if (hecho) return; hecho = true; var i = 0, ps = [9,10,11,12,13,14,15,16,17,18,17,16]; var r = setInterval(function(){ if (i >= ps.length || document.activeElement === cm) return clearInterval(r); cm.value = ps[i++]; cm.dispatchEvent(new Event('input')); }, 130); });

  R.calc(['caen','vale','dibujo'], [String, R.money, String], function(c, v, d){ $('pierde').textContent = R.money(c * v); $('dibujando').textContent = c * d + (c * d === 1 ? ' hora' : ' horas'); $('salva').textContent = R.money(c * v * .3); });
})();
