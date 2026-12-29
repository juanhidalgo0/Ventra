/* Ayuda de Ventra: la lista de guías y el menú que comparten la portada y cada guía.
   Para sumar una guía: agregala acá (sin "pronto") y creá /guia/<slug>/index.html con el mismo esqueleto. */
(function () {
  var CATS = [
    { id: 'empezar', nombre: 'Primeros pasos', icon: '<path d="M5 12h14M13 6l6 6-6 6"/>' },
    { id: 'cuenta', nombre: 'Cuenta y plan', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>' },
    { id: 'caja', nombre: 'Caja y ventas', icon: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3M3 12h18"/>' },
    { id: 'productos', nombre: 'Productos y stock', icon: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>' },
    { id: 'agenda', nombre: 'Agenda de turnos', icon: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>' },
    { id: 'tienda', nombre: 'Tienda online', icon: '<path d="M4 7h16l-1 13H5z"/><path d="M9 7a3 3 0 0 1 6 0"/>' }
  ];
  var GUIAS = [
    { slug: 'vincular-pc', cat: 'cuenta', titulo: 'Vincular la PC a tu cuenta', resumen: 'Conectá la caja con tu plan para poder vender. Con el código de 8 caracteres y tu cuenta de Google.', min: 2, img: '/guia/vincular-pc/img/03-codigo.png' },
    { slug: 'instalar-pc', cat: 'empezar', titulo: 'Instalar Ventra en la PC', resumen: 'Descargá el instalador, elegí si es la caja principal o una adicional y creá el usuario administrador.', min: 5, img: '/guia/instalar-pc/img/02-setup.png' },
    { slug: 'sumar-empleados', cat: 'empezar', titulo: 'Sumar empleados con su usuario', resumen: 'Un usuario y contraseña para cada uno, así las ventas quedan a su nombre. También cómo entran desde el celular.', min: 3, img: '/guia/sumar-empleados/img/02-sumar-usuario.png' },
    { slug: 'abrir-cerrar-caja', cat: 'caja', titulo: 'Abrir y cerrar la caja', resumen: 'Abrí el turno, hacé el arqueo contando la plata y cerrá con cierre X (cambio de turno) o cierre Z (fin del día).', min: 4, img: '/guia/abrir-cerrar-caja/img/09-arqueo-revision.png' },
    { slug: 'cobrar-mercado-pago', cat: 'caja', titulo: 'Cobrar con Mercado Pago', resumen: 'Conectá tu cuenta y la maquinita Point: el monto aparece solo en la Point y la venta se registra cuando se aprueba.', min: 5, img: '/guia/cobrar-mercado-pago/img/06-maquinita-cobrando.png' },
    { slug: 'cargar-productos', cat: 'productos', titulo: 'Cargar tus productos', resumen: 'Uno por uno, de a muchos con una planilla de Excel o con la boleta del proveedor, que además suma el stock.', min: 5, img: '/guia/cargar-productos/img/11-revision-boleta.png' },
    { slug: 'aumentar-precios', cat: 'productos', titulo: 'Aumentar precios de a muchos', resumen: 'Por categoría, marca o proveedor: un % distinto a cada grupo, con redondeo. Se guarda todo junto y se puede deshacer.', min: 3, img: '/guia/aumentar-precios/img/04-con-cambios.png' },
    { slug: 'agenda-turnos', cat: 'agenda', titulo: 'Armar tu agenda de turnos', resumen: 'Servicios y precios, quién atiende y sus horarios, cómo te reservan y el link para que tus clientes saquen turno solos.', min: 6, img: '/guia/agenda-turnos/img/08-dia.png' },
    { slug: 'tienda-online', cat: 'tienda', titulo: 'Abrir tu tienda online', resumen: 'Dirección web, WhatsApp para los pedidos, qué productos se venden, entregas y pagos. Se hace visible con un toque.', min: 5, img: '/guia/tienda-online/img/06-como-cliente.png' }
  ];
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var svg = function (p, s) { return '<svg width="' + (s || 18) + '" height="' + (s || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var url = function (g) { return '/guia/' + g.slug + '/'; };
  var listas = GUIAS.filter(function (g) { return !g.pronto; });

  /* Menú de una guía: todas las guías por categoría, la actual marcada */
  function menu(actual) {
    return CATS.map(function (c) {
      var gs = GUIAS.filter(function (g) { return g.cat === c.id; });
      if (!gs.length) return '';
      return '<div class="navcat">' + esc(c.nombre) + '</div><ul>' + gs.map(function (g) {
        if (g.pronto) return '<li><span>' + esc(g.titulo) + ' <small>· muy pronto</small></span></li>';
        return '<li><a href="' + url(g) + '"' + (g.slug === actual ? ' aria-current="page"' : '') + '>' + esc(g.titulo) + '</a></li>';
      }).join('') + '</ul>';
    }).join('');
  }

  function guia(actual) {
    // Tocar una captura la abre en grande (en el celular se ven chicas)
    Array.prototype.forEach.call(document.querySelectorAll('.shot img'), function (im) {
      var a = document.createElement('a'); a.href = im.getAttribute('src'); a.target = '_blank'; a.rel = 'noopener'; a.title = 'Ver en grande';
      im.parentNode.insertBefore(a, im); a.appendChild(im);
    });
    var inicio = '<a class="home" href="/guia/">' + svg('<path d="M3 11l9-8 9 8M5 10v10h14V10"/>') + 'Inicio de la ayuda</a>';
    var side = document.getElementById('side');
    if (side) side.innerHTML = inicio + menu(actual);
    var m = document.getElementById('mnav');
    if (m) m.innerHTML = '<summary>Todas las guías</summary><div class="in side" style="display:block;position:static;padding:0 8px;max-height:none">' + inicio + menu(actual) + '</div>';
    var i = listas.findIndex(function (g) { return g.slug === actual; });
    var sig = listas[i + 1];
    var nx = document.getElementById('next');
    if (nx) nx.innerHTML = '<a href="/guia/"><small>Volver</small><b>← Inicio de la ayuda</b></a>' +
      (sig ? '<a href="' + url(sig) + '"><small>Siguiente guía</small><b>' + esc(sig.titulo) + ' →</b></a>' : '');
  }

  function portada() {
    var cats = document.getElementById('cats'), q = document.getElementById('q'), vacio = document.getElementById('empty');
    var norm = function (s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };
    function dibujar() {
      var t = norm(q ? q.value.trim() : ''), total = 0;
      cats.innerHTML = CATS.map(function (c) {
        var gs = GUIAS.filter(function (g) { return g.cat === c.id && (!t || norm(g.titulo + ' ' + (g.resumen || '') + ' ' + c.nombre).indexOf(t) >= 0); });
        total += gs.length;
        if (!gs.length) return '';
        return '<div class="cat"><h3><i>' + svg(c.icon) + '</i>' + esc(c.nombre) + '</h3><ul>' + gs.map(function (g) {
          if (g.pronto) return '<li><span>' + esc(g.titulo) + '<small>Muy pronto</small></span></li>';
          return '<li><a href="' + url(g) + '">' + esc(g.titulo) + '<small>' + g.min + ' min</small></a></li>';
        }).join('') + '</ul></div>';
      }).join('');
      if (vacio) vacio.style.display = total ? 'none' : 'block';
    }
    if (q) q.addEventListener('input', dibujar);
    dibujar();
  }

  window.VentraAyuda = { guia: guia, portada: portada, GUIAS: GUIAS };
})();
