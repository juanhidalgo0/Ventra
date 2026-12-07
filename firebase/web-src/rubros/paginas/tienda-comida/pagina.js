// /tienda-online/comida. Motivo: el papel cuadrillé y las comandas de la cocina. Pieza: armá un pedido y mirá cómo le llega al local.
const { comida, sinFondo } = require('../../../capturas/comida-svg');
const svg = (k, alt = '') => comida[k].replace('<svg ', `<svg ${alt ? `role="img" aria-label="${alt}"` : 'aria-hidden="true"'} `);
const suelto = (k) => sinFondo(k).replace('<svg ', '<svg aria-hidden="true" ');
const pesos = (n) => '$' + String(n).replace(/\B(?=(\d{3})+$)/g, '.');

// Carta de la pieza (la misma que usa pieza.js: se la pasa la página en data-*)
const CARTA = [['doble', 'Doble cheddar y panceta', 14900, 2], ['muzza', 'Muzzarella', 15500, 0], ['papas', 'Papas con cheddar', 8900, 1], ['empanadas', 'Docena de empanadas', 19800, 0], ['cola', 'Gaseosa 1,5 L', 4200, 1], ['flan', 'Flan con dulce', 4500, 0]];

// Pizza mitad muzza, mitad napo
const mitades = `<svg viewBox="0 0 400 400" aria-hidden="true"><defs><clipPath id="mi"><rect width="196" height="400"/></clipPath><clipPath id="md"><rect x="204" width="196" height="400"/></clipPath></defs><g clip-path="url(#mi)">${sinFondo('muzza')}</g><g clip-path="url(#md)">${sinFondo('napo')}</g></svg>`;
const comanda = (cuando, h, t, dibujo) => `<article class="c-com rv"><div class="c-papel"><span class="c-cuando">${cuando}</span><div class="c-dib">${dibujo}</div><h3>${h}</h3><p>${t}</p></div></article>`;

module.exports = {
  producto: 'tienda', url: '/tienda-online/comida', nombre: 'Comida', rubro: 'gastronomia', ofertas: ['tienda', 'full'],
  titulo: 'Carta digital con pedidos por WhatsApp | Ventra',
  desc: 'Carta digital para tu local de comida: eligen, suman extras y te llega el pedido armado por WhatsApp. Sin comisión: $9.900 por mes, 7 días gratis.',
  og: ['Tu carta toma el pedido sola.', 'La carta digital para hamburgueserías, pizzerías y rotiserías: el pedido te llega armado por WhatsApp, sin comisión.'],
  appDesc: 'Carta digital para locales de comida con pedidos por WhatsApp: fotos, extras con precio, pizza mitad y mitad, envío, horarios y cupones. El pedido llega armado con el total, sin comisión por venta.',
  dock: ['Ventra Tienda · $9.900 por mes', 'Sin comisión por pedido'],
  faq: [
    ['¿Cobran comisión por cada pedido?', 'No. Pagás $9.900 por mes y todo lo que vendés es tuyo, sean diez pedidos o mil.'],
    ['¿Cómo me llega el pedido?', 'Por WhatsApp, ya armado: qué quiere, con qué extras, dónde va, cómo paga y el total. También te avisa el celular y queda guardado en Ventra.'],
    ['¿Me ayudan a cargar la carta?', 'Sí, gratis. Mandanos una foto de la carta o la lista de precios y te la cargamos.'],
    ['¿El cliente puede pagar con tarjeta en la carta?', 'Todavía no. Elige cómo va a pagar (por ejemplo, efectivo o transferencia a tu alias) y lo cobrás como cobrás hoy.'],
    ['¿Puedo seguir con las apps de delivery?', 'Claro. Las apps te traen gente nueva. Los que ya te conocen y te escriben por WhatsApp, que pidan por tu link y te queda todo a vos.'],
    ['¿Qué pasa si alguien entra cuando está cerrado?', 'Ve la carta y a qué hora abrís, pero no puede pedir. No te llegan pedidos a las tres de la mañana.'],
    ['¿Y si tengo mostrador?', 'Con Ventra Full sumás la caja y el stock: lo que entra por la carta y lo que vendés en el local quedan en el mismo lugar. Cuesta $24.900 por mes.'],
    ['¿Cuál es la mejor carta digital para un local de comida?', 'La que, además de mostrar los platos, te toma el pedido: con extras, envío y total, sin sacarte una comisión. Ventra Tienda lo hace por $9.900 por mes y la probás 7 días gratis.'],
    ['¿Hay contrato o permanencia?', 'No. Los primeros 7 días son gratis. Después pagás mes a mes con Mercado Pago y te das de baja cuando quieras desde Mi cuenta.'],
  ],
  cuerpo: (h) => `
${h.hero({
    kw: 'Carta digital con pedidos por WhatsApp',
    gancho: 'Tu carta toma el pedido sola.',
    lead: 'Abren tu link, eligen, le suman panceta y te mandan el pedido completo: qué quieren, dónde va y cómo pagan.',
    datos: [['$9.900', 'por mes, precio fijo'], ['$0', 'de comisión por pedido'], ['7 días', 'gratis y sin permanencia']],
    escena: `<div class="c-escena">
        <div class="c-mantel" aria-hidden="true"></div>
        ${h.fono('comida-carta', 'La carta digital de una hamburguesería en el celular', { urgente: true })}
        <div class="c-burger">${suelto('doble')}</div>
        <div class="c-papas">${suelto('papas')}</div>
        ${h.aviso('Pedido #4821', '2 dobles, papas y gaseosa · $46.500', 'a1')}
      </div>`,
  })}

<section class="c-suena">
  <div class="shell c-suena-in">
    <div class="c-chat" role="img" aria-label="Un pedido por WhatsApp hecho de trece mensajes sueltos">
      <p class="c-dia">Viernes, 21:40</p>
      <p>hola</p><p>me pasás la carta?</p>
      <p class="yo c-img">carta_nueva_FINAL2.jpg</p>
      <p>no se lee</p><p>la doble cuánto está?</p>
      <p class="yo">14.900, con papas</p>
      <p>bueno 2</p><p>ah y una sin cebolla</p><p>llegan hasta Lavalle al 900?</p>
      <p class="yo">sí!! cómo pagás?</p>
      <p>pará que le pregunto a mi novia</p><p>cuánto era todo?</p><p>hola?</p>
      <p class="no">21:58 · No contestó más</p>
    </div>
    <div>
      <h2 class="r-h2">Trece mensajes para dos hamburguesas.</h2>
      <p class="r-p">Y atrás hay otros nueve chats iguales. Mientras contestás, la plancha sola. Mientras estás en la plancha, se va el que no contestaste.</p>
    </div>
  </div>
</section>

<section class="c-pieza" id="pedido">
  <div class="shell">
    <div class="r-cab rv"><h2>Ahora pedí vos.</h2><p>Tocá lo que quieras y mirá lo que le llega al local. Un solo mensaje.</p></div>
    <div class="c-mesa" id="mesa">
      <div class="c-carta">
        <ul id="carta">${CARTA.map(([k, n, p, q]) => `<li data-k="${k}" data-n="${n}" data-p="${p}" data-q="${q}"><span class="c-foto">${svg(k)}</span><span class="c-tx"><b>${n}</b><span class="num">${pesos(p)}</span></span><span class="c-cant"><button type="button" data-d="-1" aria-label="Sacar ${n}"${q ? '' : ' hidden'}>−</button><output class="num"${q ? '' : ' hidden'}>${q}</output><button type="button" data-d="1" aria-label="Agregar ${n}">+</button></span></li>`).join('')}</ul>
        <div class="c-ops">
          <label><input type="checkbox" id="oPan" checked><span>A las dobles, extra panceta <b class="num">+$1.800</b></span></label>
          <label><input type="checkbox" id="oCeb" checked><span>Sin cebolla</span></label>
          <div class="c-como" role="radiogroup" aria-label="Cómo lo recibe"><label><input type="radio" name="como" value="e" checked><span>Me lo llevan</span></label><label><input type="radio" name="como" value="r"><span>Lo paso a buscar</span></label></div>
        </div>
      </div>
      <div class="c-wa">
        <p class="c-wat"><span>LB</span><b>Lo de Beto</b></p>
        <div class="c-msj" id="msj" aria-live="polite">
          <p>Hola! Quiero hacer un pedido en <b>Lo de Beto</b></p><p><b>Pedido #4821</b></p>
          <p><b>2x</b> Doble cheddar y panceta — $33.400<br><span class="t">+ Panceta</span><br><i class="t">sin cebolla</i><br><b>1x</b> Papas con cheddar — $8.900<br><b>1x</b> Gaseosa 1,5 L — $4.200</p>
          <p>Envío: gratis<br><b>Total: $46.500</b></p><p><b>Envío a:</b> Lavalle 934<br><b>Pago:</b> Transferencia<br><b>A nombre de:</b> Cami</p>
        </div>
        <p class="c-resp">¡Listo, Cami! En 40 minutos sale.</p>
        <p class="c-uno">Un mensaje. Ya podés prender la plancha.</p>
      </div>
    </div>
    ${h.tras('Así llega de verdad: es el mismo texto que arma Ventra.')}
  </div>
</section>

<section class="c-cocina">
  <div class="shell">
    <div class="r-cab rv"><h2>Todo lo que ya no tenés que explicar.</h2></div>
    <div class="c-riel">
      ${comanda('Antes de abrir', 'La carta, siempre al día', 'Cambiás un precio desde el celular y listo. ¿Se terminó la muzza? La marcás y nadie te la pide.', `<div class="c-ago">${suelto('muzza')}<span>Agotado</span></div>`)}
      ${comanda('Mientras eligen', 'Con panceta y sin cebolla', 'Cada extra con su precio y la aclaración escrita. La cocina no adivina.', '<ul class="c-ext num"><li><i class="si"></i>Panceta<b>+$1.800</b></li><li><i></i>Huevo<b>+$1.200</b></li><li class="nota">“una sin cebolla, porfa”</li></ul>')}
      ${comanda('Mientras eligen', 'Mitad y mitad', 'Elige dos gustos y Ventra cobra la mitad de cada uno. La cuenta no la hacés vos.', `<div class="c-mit">${mitades}</div>`)}
    </div>
    <div class="c-riel">
      ${comanda('Antes de pagar', '“¿Y algo dulce para el final?”', 'La carta le ofrece la bebida y el postre que le faltan. Vos, por teléfono, siempre te olvidás.', `<div class="c-pos">${suelto('flan')}<p><b>Flan con dulce</b><span class="num">$4.500</span></p><i>+</i></div>`)}
      ${comanda('En la puerta', 'El envío ya está sumado', 'Ponés cuánto sale, desde cuánto llevás y desde cuánto va gratis. El total llega cerrado.', '<ul class="c-env num"><li>Envío<b>$1.800</b></li><li>Pedido mínimo<b>$12.000</b></li><li class="g">Desde $40.000<b>gratis</b></li></ul>')}
      ${comanda('El martes flojo', 'Un cupón y a moverlo', 'Lo mandás al grupo o lo subís a una historia. Elegís cuánto descuenta y hasta cuándo vale.', '<div class="c-cup"><b>MARTES20</b><span>20 % en hamburguesas</span></div>')}
    </div>
  </div>
</section>

<section class="c-cuenta">
  <div class="shell">
    <div class="r-cab rv"><h2>¿Cuánto te saca la comisión?</h2><p>Si hoy vendés por una app de delivery, poné tus números.</p></div>
    <div class="r-calc rv">
      <div>${h.campo('peds', 'Pedidos por semana en la app', 0, 200, 5, 40)}${h.campo('tick', 'Lo que gasta cada uno', 5000, 60000, 1000, 22000)}${h.campo('comi', 'La comisión que te cobran', 5, 40, 1, 20)}</div>
      <div class="r-res" aria-live="polite"><small>De comisión, por mes</small><div class="big" id="saca">$756.800</div><p>Si la mitad de esos te pidiera por tu link, te quedarían <b id="queda">$378.400</b>.</p><p>Ventra Tienda cuesta <b>$9.900 por mes</b>, vendas lo que vendas.</p></div>
    </div>
    <p class="r-fino">Cuenta aproximada, con 4,3 semanas por mes. La comisión depende de cada app.</p>
  </div>
</section>

<section class="c-ver">
  <div class="shell">
    <div class="r-cab rv"><h2>Así lo ve tu cliente.</h2><p>No baja nada ni se registra: toca el link y pide. Son pantallas reales, con un local de ejemplo.</p></div>
    ${h.caps([['comida-carta', 'La carta con lo más pedido arriba', 'Entra y tiene hambre', 'Lo más pedido, arriba de todo.'], ['comida-producto', 'Una hamburguesa con sus extras', 'La arma a su gusto', 'Los extras ya vienen con el precio.'], ['comida-pedido', 'El pedido con el postre sugerido', 'Y se tienta', 'Le ofrece lo que le falta al pedido.']])}
  </div>
</section>

<section>
  <div class="shell">
    <div class="r-cab rv"><h2>Para el viernes ya la tenés.</h2></div>
    ${h.pasos([['Primero', 'Nos mandás la carta', 'Una foto o la lista de precios. Te la cargamos gratis. O la cargás vos desde el celular.'], ['Después', 'Le ponés tus horarios', 'Cuándo abrís, cuánto sale el envío y cómo te pagan.'], ['Y listo', 'Pegás el link', 'En Instagram, en el mensaje automático de WhatsApp y en la heladera, con un imán.']])}
  </div>
</section>

${h.precio({
    titulo: 'Menos que una docena de empanadas.',
    bajada: 'Por mes. Y de cada pedido no te sacamos nada.',
    planes: [
      { id: 'tienda', badge: 'Si vendés por delivery o para llevar', para: 'La carta que toma los pedidos.', trae: ['Tu carta con link propio, fotos y lo más pedido', '<b>Pedidos por WhatsApp, sin comisión</b>', 'Extras, aclaraciones y mitad y mitad', 'Envío, pedido mínimo y horarios', 'Cupones de descuento', 'Aviso en el celular con cada pedido'] },
      { id: 'full', para: 'Si además tenés mostrador.', trae: ['Todo lo de Ventra Tienda', 'La caja, con todas las computadoras que quieras', 'Stock, gastos y cierre de caja', 'Cada venta en el mismo lugar, la del mostrador y la del link'] },
    ],
  })}

${h.preguntas('Antes de prender la plancha.')}

${h.cierre({
    titulo: 'Este viernes, que te escriban solo para pedir.',
    bajada: 'Probala una semana con tu carta. Si no te sirve, te das de baja y no pagás nada.',
    ventri: 'Vos cociná. **Yo tomo el pedido.**',
    colega: '¿Conocés a alguien con un local de comida?',
    texto: 'Mirá esto para los pedidos: los clientes piden solos desde la carta y te llega todo armado por WhatsApp',
    vecinos: [['Tienda online para otros negocios', '/tienda-online'], ['Caja para tu mostrador', '/sistema-de-ventas'], ['Sistema para kioscos', '/sistema-de-ventas/kioscos']],
  })}
`,
};
