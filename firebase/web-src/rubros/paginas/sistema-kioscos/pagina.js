// /sistema-de-ventas/kioscos. Motivo: la góndola y las etiquetas de precio. Pieza: la foto de la boleta que se vuelve stock y precios.
const { pesos } = { pesos: (n) => '$' + String(n).replace(/\B(?=(\d{3})+$)/g, '.') };

// Productos dibujados (sin marcas). Todos apoyan abajo: alto 150.
const dib = {
  botella: (a, b) => `<path d="M24 6h16v22c0 8 14 14 14 34v76c0 6-4 10-10 10H20c-6 0-10-4-10-10V62c0-20 14-26 14-34z" fill="${a}"/><rect x="22" y="0" width="20" height="12" rx="3" fill="${b}"/><rect x="10" y="74" width="44" height="40" fill="${b}"/><path d="M18 88h28M18 98h18" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".85"/>`,
  lata: (a, b) => `<rect x="8" y="68" width="48" height="80" rx="7" fill="${a}"/><rect x="13" y="62" width="38" height="8" rx="3" fill="#C9D0D6"/><path d="M8 98h48v26H8z" fill="${b}"/>`,
  bolsa: (a, b) => `<path d="M6 52l6-8h64l6 8-4 46 6 50H4l6-50z" fill="${a}"/><path d="M6 52h76M4 140h80" stroke="#fff" stroke-width="3" stroke-dasharray="3 4" opacity=".7"/><ellipse cx="44" cy="96" rx="26" ry="22" fill="${b}"/>`,
  paquete: (a, b) => `<rect x="4" y="56" width="62" height="92" rx="6" fill="${a}"/><rect x="4" y="56" width="62" height="26" rx="6" fill="${b}"/><circle cx="35" cy="112" r="17" fill="#fff" opacity=".9"/>`,
  alfajor: (a, b) => `<path d="M4 118l8-6h64l8 6-6 14 6 14H4l6-14z" fill="${a}"/><circle cx="44" cy="130" r="13" fill="${b}"/>`,
  caja: (a, b) => `<rect x="4" y="88" width="84" height="60" rx="4" fill="${a}"/><path d="M4 106h84" stroke="${b}" stroke-width="10"/><rect x="18" y="120" width="40" height="8" rx="4" fill="#fff" opacity=".85"/>`,
};
const ANCHO = { botella: 64, lata: 64, bolsa: 88, paquete: 70, alfajor: 88, caja: 92 };
const prod = (k, a, b, n = 1) => `<svg class="k-prod" viewBox="0 0 ${ANCHO[k] * n} 150" width="${ANCHO[k] * n}" height="150" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<g transform="translate(${i * ANCHO[k]} 0)">${dib[k](a, b)}</g>`).join('')}</svg>`;
const etiqueta = (n, p, clase = '', extra = '') => `<div class="k-et ${clase}"><span>${n}</span><b class="num">${p}</b>${extra}</div>`;

// La boleta: cantidad, detalle, costo viejo, costo nuevo, stock que quedaba
const BOLETA = [[24, 'Alfajor triple', 780, 860, 3], [12, 'Gaseosa cola 2,25 L', 2350, 2590, 5], [10, 'Yerba 500 g', 2900, 3250, 2], [20, 'Papas fritas 85 g', 1250, 1380, 6], [12, 'Galletitas 400 g', 1650, 1790, 4]];
const precio = (c, g) => Math.ceil(c * (1 + g / 100) / 50) * 50;

const carta = (h, t, dibujo, clase = '') => `<article class="k-carta ${clase} rv"><div class="k-dib">${dibujo}</div><h3>${h}</h3><p>${t}</p></article>`;
const estante = (titulo, cartas) => `<div class="k-estante"><div class="k-cartas n${cartas.length}">${cartas.join('')}</div><div class="k-tabla"><span>${titulo}</span></div></div>`;

module.exports = {
  producto: 'full', url: '/sistema-de-ventas/kioscos', nombre: 'Kioscos', rubro: 'kiosco', ofertas: ['full'],
  titulo: 'Sistema para kioscos: caja, stock y precios | Ventra',
  desc: 'Sistema para kioscos con caja, stock y fiado: le sacás una foto a la boleta y se actualizan los precios. $24.900 por mes, con 7 días gratis.',
  og: ['La boleta entra por foto. Los precios, al día.', 'El sistema para kioscos que suma el stock y actualiza los precios con una foto. Caja, fiado y cierre en el mismo lugar.'],
  appDesc: 'Sistema para kioscos y maxikioscos: caja con lector de código de barras, stock, fiado, vencimientos y cierre de caja. La boleta del proveedor se carga con una foto y actualiza costos y precios. Funciona sin internet y sin límite de cajas.',
  dock: ['Ventra Full · $24.900 por mes', 'Con todas las cajas que tengas'],
  faq: [
    ['¿Funciona si se corta internet?', 'Sí. En la computadora del kiosco, Ventra sigue vendiendo sin internet. Cuando vuelve, se pone al día solo y lo ves desde el celular.'],
    ['¿Tengo que cargar todos los productos a mano?', 'No. Podés arrancar con una lista de los productos más vendidos en kioscos, ya con nombre y código: vos ponés los precios. Si tenés un Excel o una lista, mandala y te la cargamos gratis. Y el producto que falte se agrega al escanearlo.'],
    ['¿Qué necesito para usarlo?', 'Una computadora con Windows y un lector de código de barras común, de los que se enchufan. La impresora de tickets es opcional. También podés vender desde el celular.'],
    ['¿Cómo es lo de la foto de la boleta?', 'Le sacás una foto desde el celular o la mandás por WhatsApp. Ventra lee los productos, las cantidades y los costos; vos revisás y confirmás. Están incluidas 60 boletas por mes.'],
    ['¿Puedo anotar el fiado?', 'Sí. Cada cliente tiene su cuenta, con un límite si querés. Ves cuánto te debe cada uno, qué se llevó y cuándo pagó.'],
    ['¿Sirve para controlar la caja con empleados?', 'Sí. Cada uno entra con su usuario, la caja se cierra con su diferencia y ves lo que se anuló o se sacó de un ticket. Si querés, el empleado cuenta la plata sin ver cuánto tendría que haber.'],
    ['¿Puedo hacer facturas?', 'Sí, con ARCA (la ex AFIP): A, B y C desde la misma caja, cuando el cliente la pide o siempre.'],
    ['¿Cuál es el mejor sistema para un kiosco?', 'El que te mantiene los precios al día sin que te sientes a remarcar, anda aunque se corte internet y no te cobra por cada caja. Ventra Full hace las tres cosas por $24.900 por mes, y lo probás 7 días gratis.'],
    ['¿Hay contrato o permanencia?', 'No. Los primeros 7 días son gratis. Después pagás mes a mes con Mercado Pago y te das de baja cuando quieras desde Mi cuenta.'],
  ],
  cuerpo: (h) => `
${h.hero({
    kw: 'Sistema para kioscos y maxikioscos',
    gancho: 'La boleta entra por foto. Los precios, al día.',
    lead: 'Le sacás una foto y Ventra suma el stock, anota lo que subió y te deja el precio nuevo con tu ganancia. Vos mirás y confirmás.',
    datos: [['$24.900', 'por mes, con todas tus cajas'], ['Sin internet', 'también vende'], ['7 días', 'gratis y sin permanencia']],
    escena: `<div class="k-escena">
        <div class="k-gondola" aria-hidden="true">
          <div class="k-fila">${prod('botella', '#5A1F17', '#C8321F', 2)}${prod('lata', '#1F6FB2', '#fff', 2)}${prod('botella', '#1E7A4C', '#F2F2EA', 2)}${prod('lata', '#E06A1B', '#fff', 2)}${prod('botella', '#6FB6D9', '#1F5E9A', 2)}</div>
          <div class="k-tab">${etiqueta('Gaseosa cola', '$3.650')}${etiqueta('Cerveza lata', '$2.100')}${etiqueta('Lima limón', '$3.500')}${etiqueta('Naranja lata', '$1.900')}</div>
          <div class="k-fila">${prod('bolsa', '#C8321F', '#F7C948', 2)}${prod('paquete', '#1E7A4C', '#14532F', 2)}${prod('bolsa', '#E9A100', '#fff', 2)}${prod('paquete', '#7A3E9D', '#54276F', 2)}</div>
          <div class="k-tab">${etiqueta('Papas fritas', '$1.950')}${etiqueta('Yerba 500 g', '$4.550')}${etiqueta('Palitos', '$1.600')}${etiqueta('Galletitas', '$2.550')}</div>
          <div class="k-fila">${prod('alfajor', '#2B2118', '#B98246', 2)}${prod('caja', '#1F6FB2', '#fff')}${prod('alfajor', '#F2F2EA', '#C8321F', 2)}${prod('caja', '#C8321F', '#F7C948')}</div>
          <div class="k-tab">${etiqueta('Alfajor triple', '$1.250')}${etiqueta('Chicles', '$500')}${etiqueta('Alfajor blanco', '$1.250')}</div>
        </div>
        ${h.fono('kiosco-inicio', 'La app de Ventra en el celular del dueño: ganancia de hoy, ventas y stock bajo', { urgente: true })}
        ${h.aviso('La boleta ya está', '78 unidades y 5 precios nuevos', 'a1')}
      </div>`,
  })}

<section class="k-suena">
  <div class="shell">
    <div class="r-cab rv"><h2>El alfajor lo vendés a $850. Ayer te lo cobraron $860.</h2><p>No es que vendas poco. Es que nadie se sienta un martes a la noche a remarcar cuarenta precios.</p></div>
    <div class="k-estan" role="img" aria-label="Cuatro productos en el estante: dos se venden por menos de lo que costaron">
      <div class="k-ex">${prod('alfajor', '#2B2118', '#B98246', 2)}${etiqueta('Alfajor triple', '$850', 'mal', '<i>Te costó $860</i><em>Perdés $10</em>')}</div>
      <div class="k-ex">${prod('botella', '#5A1F17', '#C8321F', 2)}${etiqueta('Gaseosa cola', '$2.550', 'mal', '<i>Te costó $2.590</i><em>Perdés $40</em>')}</div>
      <div class="k-ex">${prod('bolsa', '#C8321F', '#F7C948', 2)}${etiqueta('Papas fritas', '$1.450', 'masomenos', '<i>Te costó $1.380</i><em>Ganás $70</em>')}</div>
      <div class="k-ex">${prod('paquete', '#1E7A4C', '#14532F', 2)}${etiqueta('Yerba 500 g', '$4.550', 'bien', '<i>Te costó $3.250</i><em>Ganás $1.300</em>')}</div>
    </div>
  </div>
</section>

<section class="k-pieza" id="boleta">
  <div class="shell">
    <div class="r-cab rv"><h2>Una foto y se acomoda todo.</h2><p>Elegí cuánto le querés ganar y sacale la foto a la boleta.</p></div>
    <div class="k-foto" id="foto">
      <div class="k-visor">
        <div class="k-papel" id="papel">
          <p class="k-pcab"><b>DISTRIBUIDORA EL TRÉBOL</b>Remito 0003-00128</p>
          <table class="num"><thead><tr><th>Cant.</th><th>Detalle</th><th>Precio</th></tr></thead><tbody>${BOLETA.map(([c, d, v, n]) => `<tr><td>${c}</td><td>${d}</td><td>${pesos(n)}</td></tr>`).join('')}</tbody><tfoot><tr><td></td><td>Total</td><td>${pesos(BOLETA.reduce((s, [c, , , n]) => s + c * n, 0))}</td></tr></tfoot></table>
          <i class="k-luz" aria-hidden="true"></i>
        </div>
        <span class="k-esq e1"></span><span class="k-esq e2"></span><span class="k-esq e3"></span><span class="k-esq e4"></span>
        <button type="button" class="k-disp" id="disparo"><i></i><span>Sacar la foto</span></button>
      </div>
      <div class="k-lista">
        <div class="k-gana"><label for="gana">Le quiero ganar <output id="ganaOut" for="gana" class="num">45 %</output></label><input id="gana" type="range" min="20" max="80" step="5" value="45"></div>
        <table class="k-res num" id="res">
          <thead><tr><th>Producto</th><th>Stock</th><th>Costo</th><th>Tu precio</th></tr></thead>
          <tbody>${BOLETA.map(([c, d, v, n, s]) => `<tr data-c="${c}" data-v="${v}" data-n="${n}"><td>${d}</td><td><s>${s}</s> <b>${s + c}</b></td><td><s>${pesos(v)}</s> ${pesos(n)}<small>+${Math.round((n / v - 1) * 100)} %</small></td><td><s class="pv">${pesos(precio(v, 45))}</s> <b class="pn">${pesos(precio(n, 45))}</b></td></tr>`).join('')}</tbody>
        </table>
        <p class="k-pie" aria-live="polite">Con los precios viejos, en esta boleta dejabas de ganar <b class="num" id="deja">$0</b>.</p>
      </div>
    </div>
    ${h.tras('Ejemplo con productos y precios inventados. En tu kiosco, siempre revisás antes de confirmar.')}
  </div>
</section>

<section class="k-dia">
  <div class="shell">
    <div class="r-cab rv"><h2>Todo lo que pasa en un día de kiosco.</h2></div>
    ${estante('Antes de abrir', [
      carta('El catálogo ya viene armado', 'Unos 800 productos de los más vendidos en kioscos, con nombre y código. Elegís los tuyos y les ponés precio.', `<div class="k-mini">${prod('lata', '#1F6FB2', '#fff')}${prod('alfajor', '#2B2118', '#B98246')}${prod('paquete', '#7A3E9D', '#54276F')}${prod('botella', '#1E7A4C', '#F2F2EA')}${prod('bolsa', '#E9A100', '#fff')}</div>`, 'ancha'),
      carta('Lo que vence, adelante', 'Anotás el vencimiento y Ventra te avisa con tiempo de ponerlo en oferta.', '<div class="k-venc"><p><b>Yogur vainilla</b><span class="u">vence mañana</span></p><p><b>Pan lactal</b><span>en 4 días</span></p><p><b>Alfajor triple</b><span>en 60 días</span></p></div>'),
    ])}
    ${estante('Con la fila adelante', [
      carta('Escaneás y cobrás', '¿Un código que no tenías? Lo cargás ahí mismo, con el nombre y la foto ya puestos, sin frenar la fila.', '<div class="k-cod"><svg viewBox="0 0 180 70" width="180" height="70" aria-hidden="true"><path d="M4 0v70M12 0v70M18 0v70M30 0v70M36 0v70M48 0v70M60 0v70M66 0v70M78 0v70M88 0v70M94 0v70M108 0v70M120 0v70M126 0v70M138 0v70M150 0v70M156 0v70M172 0v70" stroke="#1B1A14" stroke-width="5"/></svg><i></i></div>'),
      carta('Se cortó internet', 'Y seguís cobrando. Cuando vuelve, se pone al día solo.', '<div class="k-sin"><svg viewBox="0 0 48 48" width="64" height="64" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" aria-hidden="true"><path d="M6 18a26 26 0 0 1 36 0M13 26a16 16 0 0 1 22 0M20 34a6 6 0 0 1 8 0M6 6l36 36"/></svg><b class="num">Venta 214<br>$6.350</b></div>', 'negra'),
      carta('Fiado, pero con límite', 'Sabés cuánto te debe cada vecino y hasta cuánto le das.', '<div class="k-fia"><p><b>Carlos, de enfrente</b><span class="num">$18.400 de $20.000</span></p><i><i style="width:92%"></i></i></div>'),
    ])}
    ${estante('Cuando cerrás', [
      carta('La plata se cuenta a ciegas', 'Si tenés empleados, cuentan el cajón sin ver cuánto tendría que haber. La diferencia la ves vos.', '<div class="k-cie num"><p><span>Contó</span><b>$182.500</b></p><p><span>Tenía que haber</span><b>$184.000</b></p><p class="d"><span>Falta</span><b>$1.500</b></p></div>'),
      carta('Le preguntás al kiosco por WhatsApp', 'Desde tu casa, con tus palabras. También cambiás un precio con un mensaje.', '<div class="k-wa"><p class="yo">cuánto gané hoy?</p><p>Hoy ganaste <b>$96.300</b> en 214 ventas. Lo que más dejó: las bebidas.</p></div>', 'ancha'),
    ])}
  </div>
</section>

<section class="k-cuenta">
  <div class="shell">
    <div class="r-cab rv"><h2>¿Cuánto se te va en precios viejos?</h2></div>
    <div class="r-calc rv">
      <div>${h.campo('vende', 'Lo que vendés por día', 50000, 1500000, 10000, 350000)}${h.campo('viejos', 'Sin remarcar, de cada 100', 0, 50, 1, 12)}${h.campo('subio', 'Lo que les subió el costo', 1, 30, 1, 8)}</div>
      <div class="r-res" aria-live="polite"><small>Se te van por mes</small><div class="big" id="pierde">$72.000</div><p>Sin que falte nada en la caja: se va en cada venta.</p><p>Ventra Full cuesta <b>$24.900 por mes</b>.</p></div>
    </div>
    <p class="r-fino">Cuenta aproximada, pensando que a lo que comprás le sumás un 40 %. Cada kiosco es distinto.</p>
  </div>
</section>

<section class="k-ver">
  <div class="shell k-ver-in">
    <div><h2 class="r-h2 rv">Una caja o cinco.<br>El precio no cambia.</h2><p class="r-p rv">Todas las computadoras y celulares que quieras, con los empleados que tengas. Vos mirás todo desde tu casa.</p></div>
    <div class="k-pant rv">
      <div class="k-moni"><img src="/rubros/img/kiosco-caja.webp" width="1280" height="800" alt="La caja de Ventra en la computadora, con los productos y el ticket de una venta" loading="lazy" decoding="async"></div>
      ${h.fono('kiosco-vender', 'La caja de Ventra en el celular')}
    </div>
    <p class="r-fino">Son pantallas de Ventra con un kiosco de ejemplo.</p>
  </div>
</section>

<section>
  <div class="shell">
    <div class="r-cab rv"><h2>No tenés que cerrar un día para arrancar.</h2></div>
    ${h.pasos([['Primero', 'Elegís tus productos', 'De la lista que ya viene, de tu Excel o de una foto. Si te da fiaca, la mandás y te la cargamos gratis.'], ['Después', 'Enchufás el lector', 'El que ya tenés sirve. Y si no tenés, vendés con el celular.'], ['Y listo', 'Vendés', 'Lo que falte se carga solo a medida que lo escaneás o entra en una boleta.']])}
  </div>
</section>

${h.precio({
    titulo: 'Un precio por todo el kiosco.',
    bajada: 'Sin pagar por caja, por empleado ni por la instalación.',
    planes: [
      { id: 'full', badge: 'Para kioscos y maxikioscos', para: 'La caja, el stock, los precios y las cuentas del kiosco.', trae: ['<b>Todas las cajas y los empleados que quieras</b>', 'Boletas por foto: stock, costos y precios al día', 'Anda sin internet', 'Fiado, vencimientos, promos y packs', 'Cierre de caja y control de lo que se anula', 'Preguntas por WhatsApp y factura de ARCA', 'Tu tienda online, con el mismo stock'] },
      { id: 'tienda', para: 'Si por ahora solo querés tomar pedidos por WhatsApp, sin caja ni stock.', trae: ['Tu tienda con link propio', 'Pedidos por WhatsApp, sin comisión', 'Cuando quieras te pasás a Full y no perdés nada'] },
    ],
  })}

${h.preguntas('Lo que preguntan los kiosqueros.')}

${h.cierre({
    titulo: 'La próxima boleta, sacale una foto.',
    bajada: 'Lo probás una semana con tus productos. Si no te sirve, te das de baja y no pagás nada.',
    ventri: 'Pasame la boleta, que **yo remarco.**',
    colega: '¿Conocés a otro kiosquero?',
    texto: 'Mirá esto para el kiosco: le sacás una foto a la boleta y te actualiza el stock y los precios',
    vecinos: [['Sistema de ventas para otros comercios', '/sistema-de-ventas'], ['Vender por internet', '/tienda-online'], ['Preguntale a tu negocio por WhatsApp', '/#whatsapp']],
  })}
`,
};
