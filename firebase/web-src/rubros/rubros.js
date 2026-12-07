// Páginas por rubro: lo común (barra de abajo en el celular, compartir, calculadora y ayudas para las piezas).
(function(){
  var $ = function(id){ return document.getElementById(id); };
  var R = window.R = {
    $: $,
    quieto: !!(window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches),
    money: function(n){ return '$' + Math.round(n).toLocaleString('es-AR'); },
    // Avisa cuando algo entra y sale de la pantalla: la pieza se mueve solo mientras se la ve
    alVer: function(el, entra, sale){
      if (!('IntersectionObserver' in window)) return entra();
      new IntersectionObserver(function(es){ es[es.length - 1].isIntersecting ? entra() : sale && sale(); }, { threshold:.3 }).observe(el);
    },
    // Calculadora: ids de los deslizables y una cuenta que escribe el resultado
    calc: function(ids, formato, cuenta){
      var ins = ids.map($);
      function ir(){ var v = ins.map(function(i, k){ var n = +i.value; $(ids[k] + 'Out').textContent = formato[k](n); return n; }); cuenta.apply(null, v); }
      ins.forEach(function(i){ i.addEventListener('input', ir); }); ir();
    }
  };
  // "¿Cuántos son?"
  [].forEach.call(document.querySelectorAll('[data-equipo]'), function(eq){
    var max = +eq.getAttribute('data-max'), textos = JSON.parse(eq.getAttribute('data-textos')), out = eq.querySelector('output'), n = +out.textContent, ics = eq.querySelectorAll('.r-eq-ic i'), bs = eq.querySelectorAll('[data-d]');
    function ir(d){ n = Math.max(1, Math.min(max, n + d)); out.textContent = n; [].forEach.call(ics, function(i, k){ i.classList.toggle('on', k < n); }); eq.querySelector('.r-eq-d p').textContent = textos[n - 1]; bs[0].disabled = n === 1; bs[1].disabled = n === max; }
    [].forEach.call(bs, function(b){ b.onclick = function(){ ir(+b.getAttribute('data-d')); }; }); ir(0);
  });
  var dock = $('dock'), hero = document.querySelector('.r-hero'), plan = $('plan');
  function alBajar(){
    var r = plan.getBoundingClientRect();
    dock.classList.toggle('show', window.scrollY > hero.offsetHeight - 120 && !(r.top < innerHeight && r.bottom > 0));
  }
  addEventListener('scroll', alBajar, { passive:true }); alBajar();
  var sh = $('shareLink');
  if (sh) sh.href = 'https://wa.me/?text=' + encodeURIComponent(sh.getAttribute('data-texto') + ' ' + location.origin.replace(/^http:.*/, 'https://ventra.store') + sh.getAttribute('data-url') + '?utm_source=share&utm_medium=whatsapp');
  var y = $('year'); if (y) y.textContent = new Date().getFullYear();
})();
