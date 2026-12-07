// /turnos/tatuajes. Motivo: la lámina de flash. Pieza: la regla; el dibujo crece y con él las horas y la seña.
const pesos = (n) => '$' + String(n).replace(/\B(?=(\d{3})+$)/g, '.');
// Dibujos de flash tradicional, en un cuadrado de 120. rj rojo, mz mostaza, vd verde, ng negro, bl papel (los colores están en estilo.css)
const estrella = (() => { const pt = (r, g) => [60 + r * Math.sin(g * Math.PI / 180), 62 - r * Math.cos(g * Math.PI / 180)].map((x) => x.toFixed(1)).join(' '); let s = ''; for (let i = 0; i < 5; i++) { const a = i * 72; s += `<path class="ng" d="M60 62L${pt(54, a)}L${pt(21, a + 36)}z"/><path class="mz" d="M60 62L${pt(54, a)}L${pt(21, a - 36)}z"/>`; } return s; })();
const D = {
  corazon: (cinta = 'SEÑA') => `<path class="rj" d="M60 110C20 82 8 60 8 41 8 23 22 13 36 13c11 0 19 6 24 15 5-9 13-15 24-15 14 0 28 10 28 28 0 19-12 41-52 69z"/><path class="luz" d="M22 42c0-10 6-16 14-16"/><path class="bl" d="M-4 50l20-3h88l20 3-9 13 9 14-20-4H16l-20 4 9-14z"/><text x="60" y="68" text-anchor="middle">${cinta}</text>`,
  daga: () => `<g transform="rotate(28 60 60)"><path class="bl" d="M51 38h18v54l-9 24-9-24z"/><path d="M60 40v66"/><path class="ng" d="M60 40h9v52l-9 24z"/><path class="mz" d="M30 28q30 8 60 0v10q-30 8-60 0z"/><path class="rj" d="M53 6h14v24H53z"/><path d="M53 13h14M53 20h14"/><circle class="mz" cx="60" cy="1" r="8"/></g>`,
  golondrina: () => `<path class="ng" d="M62 58C44 46 22 28 6 4c30 4 56 20 72 46z"/><path class="ng" d="M72 58c14-8 30-24 44-50 4 30-8 54-32 66z"/><path class="luz" d="M28 22c14 6 26 16 34 27M104 30c-4 12-10 20-18 28"/><path class="vd" d="M42 78c-12 8-24 20-30 36 14-6 28-16 42-26zM38 74c-14 0-26 4-36 14 14 0 26 0 40-4z"/><path class="vd" d="M88 56c8 3 12 10 9 17-6 15-30 24-58 13 4-12 14-18 24-22 8-4 16-11 25-8z"/><path class="rj" d="M96 74c-6 15-30 23-56 12 22 0 40-4 50-18z"/><path class="mz" d="M96 60l14 5-13 4z"/><circle class="ng" cx="87" cy="64" r="2.5"/>`,
  ancla: () => `<circle class="bl" cx="60" cy="14" r="10"/><path class="ng" d="M55 24h10v80H55z"/><path class="mz" d="M32 36h56v10H32z"/><path class="ng" d="M10 70c4 28 26 44 50 44s46-16 50-44l-18 12 6 4c-6 10-20 16-38 16s-32-6-38-16l6-4z"/><path class="rj" d="M38 28c10 26 44 24 44 44S40 84 46 104l8 2c-6-16 38-12 38-34S56 48 48 26z"/>`,
  serpiente: () => `<path class="s1" d="M34 22c32-20 66-2 54 22-12 22-60 14-62 38-2 22 34 28 60 20 14-4 20-12 24-22"/><path class="s2" d="M34 22c32-20 66-2 54 22-12 22-60 14-62 38-2 22 34 28 60 20 14-4 20-12 24-22"/><path class="s3" d="M44 18c30-14 54 4 44 26-12 22-60 14-62 38-2 22 34 28 60 20"/><path class="vd" d="M44 12c-10-6-26-2-32 10 2 12 20 16 32 10z"/><circle class="mz" cx="27" cy="18" r="3.5"/><path d="M12 24L0 30m6-3l-2 9"/>`,
  rosa: () => `<path class="vd" d="M30 84c-14-2-24 4-28 18 14 4 28 0 34-10zM90 84c14-2 24 4 28 18-14 4-28 0-34-10z"/><path class="rj" d="M60 8c20-4 34 8 34 22 14 6 18 26 6 38-2 18-22 30-40 26-18 4-38-8-40-26-12-12-8-32 6-38C26 16 40 4 60 8z"/><path d="M60 34c12-6 24 4 20 18-3 12-20 16-30 8-12-10-6-32 12-36 18-3 34 12 30 32-3 16-18 26-34 24-18-2-30-18-28-36"/>`,
  ojo: () => `<path d="M60 4v16M30 12l8 14M90 12l-8 14M8 30l14 10M112 30L98 40"/><path class="bl" d="M4 68q56-48 112 0-56 48-112 0z"/><circle class="vd" cx="60" cy="68" r="24"/><circle class="ng" cx="60" cy="68" r="11"/><circle class="bl" cx="67" cy="61" r="4"/>`,
  estrella: () => estrella,
};
const dib = (k, clase = '', x) => `<svg class="t-f ${clase}" viewBox="-6 -10 132 134" aria-hidden="true">${D[k](x)}</svg>`;
const celda = (k, h, t, x) => `<li class="rv">${dib(k, '', x)}<h3>${h}</h3><p>${t}</p></li>`;

module.exports = {
  producto: 'agenda', url: '/turnos/tatuajes', nombre: 'Tatuajes', rubro: 'tatuajes', ofertas: ['agenda', 'agenda_pro'],
  titulo: 'Agenda de turnos para tatuadores y estudios | Ventra',
  desc: 'Turnos online para tatuadores: consulta, sesiones por tamaño y seña en porcentaje con Mercado Pago. $9.900 por mes para todo el estudio.',
  og: ['Dibujá sin miedo. Ya está señado.', 'La agenda online para estudios de tatuajes: cada sesión con sus horas y su seña. $9.900 por mes, sean los que sean.'],
  appDesc: 'Agenda de turnos online para tatuadores y estudios de tatuajes: consulta previa, sesiones según el tamaño, seña en porcentaje con Mercado Pago, ficha con fotos de cada tatuaje y liquidación por artista.',
  dock: ['Ventra Agenda · $9.900 por mes', 'La sesión, siempre señada'],
  faq: [
    ['¿Puedo hablar con la persona antes de darle la sesión?', 'Sí. Cargás una consulta corta, con o sin costo, y recién después le das la sesión. Al reservar también puede contarte la idea. Y si no pedís seña, podés hacer que cada reserva quede por confirmar hasta que la aceptes.'],
    ['¿La seña cambia según el tatuaje?', 'Sí, si la pedís en porcentaje. Con un 30 %, un tatuaje de $60.000 se seña con $18.000 y uno de $240.000, con $72.000. Va directo a tu Mercado Pago.'],
    ['¿Qué pasa si cancela o no viene?', 'La seña queda para vos. La persona lo lee antes de pagar, así que no hay discusión. El horario se libera y se le avisa a quien está en la lista de espera.'],
    ['¿Cómo hago con los trabajos de varias sesiones?', 'Antes de que se vaya le anotás la próxima, con la fecha que le dé tiempo a cicatrizar. Queda reservada y le llega el recordatorio. Lo que hicieron en cada sesión se guarda en su ficha, con fotos.'],
    ['¿Sirve para un estudio con varios artistas?', 'Sí, por el mismo precio. Cada artista entra con su usuario, ve lo suyo y tiene su link para la bio. Ventra calcula la comisión o el alquiler de la camilla.'],
    ['¿Y cuando viene un artista invitado?', 'Lo sumás con los días que va a estar, le pasás su link y cuando se va lo desactivás. No pagás más.'],
    ['¿Cuál es la mejor agenda para un estudio de tatuajes?', 'La que bloquea las horas de verdad de cada pieza, cobra la seña sola y no te suma un costo por artista. Ventra Agenda hace eso por $9.900 por mes, con 7 días gratis para probarla.'],
    ['¿Hay permanencia?', 'No. Se paga mes a mes y te das de baja con un botón. Los primeros 7 días no pagás nada.'],
  ],
  cuerpo: (h) => `
${h.hero({
    kw: `<i class="t-kw" aria-hidden="true">${dib('estrella')}</i>Agenda de turnos para tatuadores`,
    gancho: 'Dibujá sin miedo. Ya está señado.',
    lead: 'Eligen el tamaño, la fecha y dejan la seña desde tu link. Vos agarrás el lápiz cuando la sesión está confirmada.',
    datos: [['$9.900', 'por mes, todo el estudio'], ['$0', 'de comisión por sesión'], ['7 días', 'gratis y sin permanencia']],
    escena: `<div class="t-escena"><div class="t-lamina" aria-hidden="true">${['golondrina', 'rosa', 'ancla', 'serpiente', 'ojo', 'daga', 'estrella', 'corazon', 'golondrina'].map((k) => `<span>${dib(k, '', 'AMOR')}</span>`).join('')}</div><div class="t-regla" aria-hidden="true">${[5, 10, 15, 20].map((n) => `<b>${n}</b>`).join('')}</div>${h.fono('tatuajes-pagina', 'Página de turnos de un estudio de tatuajes en el celular', { urgente: true })}${h.aviso('Seña de $42.000', 'Sesión del jueves 15:00, con Vera', 'a1')}</div>`,
  })}

<section class="t-suena">
  <div class="shell">
    <h2 class="r-h2 rv">Tres noches dibujando.<br>Y el jueves no vino.</h2>
    <ol class="t-hojas">
      <li class="rv"><div>${dib('daga', 'lapiz')}</div><b>Lunes, 23:10</b><p>“Quiero una daga, algo simple.”</p></li>
      <li class="rv"><div>${dib('daga', 'lapiz')}${dib('rosa', 'lapiz t-mas')}</div><b>Martes, 00:40</b><p>“¿Y si le agregás una rosa?”</p></li>
      <li class="rv"><div>${dib('daga', 'lapiz')}${dib('rosa', 'lapiz t-mas')}${dib('serpiente', 'lapiz t-mas2')}</div><b>Miércoles, 01:15</b><p>“Ay, y una serpiente. ¡Me encanta!”</p></li>
      <li class="rv"><div class="vacia"><span>15:00</span><span>15:20</span><span>15:40</span></div><b>Jueves</b><p>Te dejó el visto.</p></li>
    </ol>
    <p class="t-remate rv">Con la seña puesta, el lápiz se apoya después. No antes.</p>
  </div>
</section>

<section class="r-osc t-medir">
  <div class="shell">
    <div class="r-cab rv"><h2>Mové la regla.</h2><p>El dibujo crece. Las horas y la seña crecen con él.</p></div>
    <div class="t-mesa" id="mesa" style="--cm:9">
      <div class="t-calco">
        <div class="t-cinta" aria-hidden="true">${[0, 5, 10, 15, 20, 25].map((n) => `<b style="--n:${n}">${n}</b>`).join('')}</div>
        <div class="t-papel">${['golondrina', 'daga', 'serpiente', 'rosa'].map((k, i) => `<svg class="t-f calco" data-dib="${k}"${i ? ' hidden' : ''} viewBox="-6 -10 132 134" aria-hidden="true">${D[k]()}</svg>`).join('')}<span class="t-med"><b id="tCm">9</b> cm</span></div>
      </div>
      <div class="t-panel">
        <div class="t-elegir" role="group" aria-label="Elegí el dibujo">${[['golondrina', 'Golondrina'], ['daga', 'Daga'], ['serpiente', 'Serpiente'], ['rosa', 'Rosa']].map(([k, n], i) => `<button type="button" data-k="${k}" aria-pressed="${!i}" aria-label="${n}">${dib(k)}</button>`).join('')}</div>
        <div class="field"><label for="cm">¿De qué tamaño? <output id="cmOut" for="cm"></output></label><input id="cm" type="range" min="3" max="26" step="1" value="9"></div>
        <div class="t-cuenta" aria-live="polite">
          <p class="t-nom" id="tNom">Mediano, hasta 12 cm</p>
          <dl><div><dt>Te ocupa</dt><dd id="tHoras">2 h 30</dd></div><div><dt>Cobrás</dt><dd id="tPrecio">$140.000</dd></div><div class="on"><dt>Seña del 30 %</dt><dd id="tSena">$42.000</dd></div></dl>
        </div>
        <div class="t-diahora"><p>Tu jueves</p><div class="t-tira"><i id="tBloque" style="width:27.8%"><span id="tRango">11 a 13:30</span></i></div><div class="t-hs num" aria-hidden="true"><span>11 h</span><span>14 h</span><span>17 h</span><span>20 h</span></div></div>
      </div>
    </div>
    <p class="t-nota">Es un estudio de ejemplo. Los tamaños, las horas y los precios los ponés vos.</p>
    <div class="r-tras rv">${h.empezar('start_pieza')}<span>Siete días gratis para probarlo con tus clientes.</span></div>
  </div>
</section>

<section class="t-flash">
  <div class="shell">
    <div class="r-cab rv"><h2>De la idea a la piel.</h2><p>Seis cosas que Ventra hace mientras vos tatuás.</p></div>
    <ol class="t-hoja">
      ${celda('ojo', 'Primero, la charla.', 'Cargás una consulta de media hora. La persona reserva, te cuenta la idea y llega con la referencia.')}
      ${celda('daga', 'Cada pieza, sus horas.', 'Un chico te lleva una hora y una sesión completa, la tarde. Nadie te reserva encima.')}
      ${celda('corazon', 'Con la seña adentro.', 'En porcentaje: cuanto más grande el tatuaje, más grande el compromiso. Directo a tu Mercado Pago.', 'SEÑA')}
      ${celda('ancla', 'Que no se mueva.', 'El recordatorio por email sale solo. El de WhatsApp, con un toque o automático con Agenda Pro.')}
      ${celda('rosa', 'Queda registrado.', 'En su ficha guardás la foto y las notas: tinta, agujas, cómo cicatrizó. Para el retoque, ya sabés todo.')}
      ${celda('golondrina', 'Y vuelve.', 'La próxima sesión se agenda antes de que se baje de la camilla. Y si alguien dejó de venir, Ventra te lo muestra.')}
    </ol>
  </div>
</section>

<section class="t-plata">
  <div class="shell">
    <div class="r-cab rv"><h2>¿Cuánto te cuesta un “no llego”?</h2></div>
    <div class="r-calc rv">
      <div>${h.campo('caen', 'Sesiones que se caen por mes', 0, 12, 1, 3)}${h.campo('vale', 'Lo que cobrás la sesión', 30000, 500000, 10000, 150000)}${h.campo('dibujo', 'Horas dibujando cada una', 0, 10, 1, 3)}</div>
      <div class="r-res" aria-live="polite"><small>Perdés por mes</small><div class="big" id="pierde">$450.000</div><p>Y <b id="dibujando">9 horas</b> de dibujo que no pagó nadie.</p><p>Con una seña del 30 %, aunque se caigan igual, te quedan <b id="salva">$135.000</b>.</p></div>
    </div>
    <p class="r-fino">Cuenta aproximada, con los números que pongas vos.</p>
  </div>
</section>

${h.equipo({
    titulo: '¿Cuántas camillas?', unidad: ['camilla', 'camillas'], max: 6, desde: 2,
    icono: (i) => `<svg viewBox="0 0 120 80"><path d="M6 40q0-8 8-8h62l26-18q8-5 12 2t-4 12L88 46H14q-8 0-8-6z" fill="${['#171412', '#B8322A', '#3E7A5E', '#171412', '#C98A12', '#B8322A'][i]}"/><path d="M24 46v26M74 46v26M12 72h24M62 72h24" stroke="#171412" stroke-width="5" stroke-linecap="round"/></svg>`,
    textos: ['Tu cabina, tus horarios. Todo desde el celular.', 'Dos artistas, la misma cuota. Cada uno con su usuario y su link en la bio.', 'Tres camillas. El cliente elige artista y Ventra calcula las comisiones.', '¿Vino un invitado por una semana? Lo sumás, le pasás su link y después lo sacás.', 'Cinco agendas abiertas y ningún “¿quién tenía a las cuatro?”.', 'El estudio entero por menos que el tatuaje más chico que hacen.'],
  })}

<section class="t-ver">
  <div class="shell">
    <div class="r-cab rv"><h2>Lo que ve el que te sigue.</h2><p>Toca el link de tu bio y aparece esto. Son pantallas de Ventra con un estudio de ejemplo.</p></div>
    ${h.caps([['tatuajes-pagina', 'Página de turnos de un estudio con consulta y tatuajes por tamaño', 'Elige el tamaño', 'Con tus precios a la vista, si querés mostrarlos.'], ['tatuajes-horario', 'Horarios libres para un tatuaje mediano con una artista', 'Elige el día', 'Solo donde entra la sesión completa.'], ['tatuajes-sena', 'Reserva de una sesión con seña por Mercado Pago', 'Te cuenta y seña', 'La idea en el mensaje y la seña en tu cuenta.']])}
  </div>
</section>

<section>
  <div class="shell">
    <div class="r-cab rv"><h2>Se arma entre turno y turno.</h2></div>
    ${h.pasos([['Primero', 'Elegís “Tatuajes”', 'Los servicios ya vienen con sus horas. Les ponés precio y cambiás lo que quieras.', ['Consulta', 'Chico', 'Mediano', 'Sesión completa', 'Retoque']], ['Después', 'Conectás Mercado Pago', 'Y decidís cuánto pedís de seña: un porcentaje, un monto fijo o nada.'], ['Y listo', 'Cambiás el link de tu bio', 'El “turnos por DM” pasa a ser “reservá acá”.']])}
  </div>
</section>

${h.precio({
    titulo: 'Una sola seña lo paga.',
    bajada: 'El precio es el mismo con una camilla o con seis.',
    planes: [
      { id: 'agenda', badge: 'Para vos o para el estudio', para: 'La agenda completa, con todos los artistas.', trae: ['<b>Seña en porcentaje o fija</b>, por Mercado Pago', 'Consultas y sesiones por tamaño, con sus horas', 'Cada artista con su usuario y su link', 'Comisiones y alquiler de camilla calculados', 'Ficha de cada cliente con notas y fotos', 'Lista de espera y emails automáticos', 'Recordatorio por WhatsApp con un toque'] },
      { id: 'agenda_pro', para: 'Si querés que el WhatsApp salga solo.', trae: ['Todo lo de Ventra Agenda', '<b>200 recordatorios por WhatsApp por mes</b>, automáticos', 'Con botón para confirmar o cambiar', '¿No alcanza? 100 más por $7.500'] },
    ],
    alt: '¿Vendés joyería o cremas? <a href="/sistema-de-ventas" style="text-decoration:underline">Ventra Full</a> suma la caja y el stock.',
  })}

${h.preguntas('Antes de la primera aguja.')}

${h.cierre({
    titulo: 'El próximo dibujo, que termine en la piel.',
    bajada: 'Probala una semana. Si no te sirve, la das de baja y no pagás nada.',
    ventri: 'Vos dibujá. **Yo no apoyo el lápiz sin seña.**',
    colega: '¿Compartís estudio?',
    texto: 'Mirá esto para los turnos del estudio: piden la sesión solos y dejan la seña',
    vecinos: [['Turnos para barberías', '/turnos/barberias'], ['Turnos para uñas', '/turnos/unas'], ['Agenda para otros negocios', '/turnos']],
  })}
`,
};
