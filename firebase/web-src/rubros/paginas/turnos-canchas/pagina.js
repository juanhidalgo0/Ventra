// /turnos/canchas. Motivo: la cancha de noche y el minuto a minuto. Pieza: el complejo; se mueve la hora y las canchas vacías quedan apagadas.
const FUT = [[50, 10], [28, 34], [72, 32], [38, 52], [66, 58], [50, 130], [26, 104], [74, 108], [36, 84], [62, 80]], PAD = [[32, 34], [70, 46], [30, 98], [68, 108]];
const rayas = Array.from({ length: 7 }, (_, i) => `<path d="M0 ${i * 20}h100v10H0z" fill="#fff" fill-opacity=".07"/>`).join('');
const campo = (padel) => padel
  ? '<rect width="100" height="140" fill="#2667B8"/><g fill="none" stroke="#fff" stroke-width="1.6"><path d="M8 8h84v124H8zM8 32h84M8 108h84M50 32v76"/></g><path d="M4 70h92" stroke="#0B1A2A" stroke-width="3.4"/><path d="M4 70h92" stroke="#fff" stroke-width="1.4" stroke-dasharray="3 2"/>'
  : `<rect width="100" height="140" fill="#2F8A3E"/>${rayas}<g fill="none" stroke="#fff" stroke-width="1.6"><path d="M6 6h88v128H6zM6 70h88"/><circle cx="50" cy="70" r="13"/><path d="M28 6c0 26 44 26 44 0M28 134c0-26 44-26 44 0M40 6V2h20v4M40 134v4h20v-4"/></g><circle cx="50" cy="70" r="1.8" fill="#fff"/>`;
const gente = (padel) => (padel ? PAD : FUT).map(([x, y], i, a) => `<g class="p p${i % 5}" style="--d:${i * 45}ms"><circle cx="${x}" cy="${y}" r="4.6" fill="${i < a.length / 2 ? (padel ? '#FFE27A' : '#E63B2E') : '#fff'}" stroke="#0B1A2A" stroke-width="1.2"/></g>`).join('') + `<circle class="pe" cx="56" cy="${padel ? 58 : 64}" r="${padel ? 1.8 : 2.4}" fill="${padel ? '#E6FF4A' : '#fff'}" stroke="#0B1A2A" stroke-width=".8"/>`;
const cancha = (id, n, padel, txt, sub) => `<div class="k-c on" data-c="${id}"><div class="k-luz"><svg viewBox="0 0 100 140" aria-hidden="true">${campo(padel)}${gente(padel)}</svg></div><p class="k-nom">${n}</p><p class="k-quien"><b>${txt}</b><small>${sub}</small></p></div>`;
const pelota = '<svg viewBox="0 0 120 120" aria-hidden="true"><defs><clipPath id="pl"><circle cx="60" cy="60" r="54"/></clipPath></defs><circle cx="60" cy="60" r="54" fill="#fff"/><g clip-path="url(#pl)" fill="#15202B" stroke="#15202B" stroke-width="3" stroke-linejoin="round"><path d="M60 38l21 15-8 25H47l-8-25z"/><path d="M60 38V4M81 53l34-12M73 78l22 30M47 78l-22 30M39 53L5 41" fill="none"/><path d="M44-2h32L60 10zM118 26l4 34-14-18zM104 112l-32 12 18-16zM16 112l32 12-18-16zM2 26l-4 34 14-18z"/></g><circle cx="60" cy="60" r="54" fill="none" stroke="#15202B" stroke-width="4"/></svg>';
const heroCampo = '<svg class="k-campo" viewBox="0 0 520 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="520" height="640" fill="#256F34"/>' + Array.from({ length: 8 }, (_, i) => `<path d="M0 ${i * 80}h520v40H0z" fill="#fff" fill-opacity=".05"/>`).join('') + '<g fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="5"><path d="M36 36h448v568H36zM36 320h448"/><circle cx="260" cy="320" r="76"/><path d="M150 36c0 130 220 130 220 0M150 604c0-130 220-130 220 0"/></g></svg>';
const min = (m, tipo, icono, h, t) => `<li class="k-min rv"><b class="num">${m}</b><span class="k-ic ${tipo}" aria-hidden="true">${icono || ''}</span><div><h3>${h}</h3><p>${t}</p></div></li>`;

module.exports = {
  producto: 'agenda', url: '/turnos/canchas', nombre: 'Canchas', rubro: 'deportes', ofertas: ['agenda', 'agenda_pro'],
  titulo: 'Reservas online para canchas de fútbol y pádel | Ventra',
  desc: 'Sistema de reservas para canchas: los equipos eligen horario y señan con Mercado Pago, las 24 horas. $9.900 por mes, todas las canchas incluidas.',
  og: ['La cancha se alquila sola.', 'Reservas online para fútbol y pádel, con seña y turnos fijos. $9.900 por mes, tengas una cancha o seis.'],
  appDesc: 'Sistema de reservas online para canchas de fútbol 5, pádel y otros deportes: cada cancha con sus horarios, seña con Mercado Pago, turnos fijos semanales, lista de espera y recordatorios.',
  dock: ['Ventra Agenda · $9.900 por mes', 'Todas tus canchas incluidas'],
  faq: [
    ['¿Sirve para pádel, tenis o el quincho?', 'Sí. Sirve para todo lo que alquilás por hora: fútbol, pádel, tenis, vóley, el quincho o el salón de cumpleaños. Cada uno con su horario, su duración y su precio.'],
    ['¿Cómo hago con los turnos fijos?', 'Los cargás una vez y se repiten todas las semanas, hasta un año entero. Si un día el equipo no puede, liberás solamente ese.'],
    ['¿Y si llueve?', 'Tocás “Lluvia” y se cierran las canchas sin techo. A cada equipo le mandás por WhatsApp un mensaje ya escrito, con el link para elegir otro horario. La seña le queda para la nueva fecha.'],
    ['¿Puedo alquilar después de la medianoche?', 'Sí. Ponés que cerrás a las 2 de la mañana y esas horas también se reservan. El cliente las ve aparte, como trasnoche, para que nadie se confunda de día.'],
    ['¿Puedo cobrar distinto de noche?', 'Sí. Ponés desde qué hora sale más y cuánto. También sirve al revés: un precio más bajo a la siesta para llenar las horas flojas. El cliente ve el precio en cada horario.'],
    ['Mi cancha de 8 se arma juntando dos de 5, ¿se puede?', 'Sí. Le decís cuáles junta. Si alguien reserva la grande, las dos chicas quedan ocupadas, y al revés. No se pisan nunca.'],
    ['Tengo buffet, ¿también lo maneja?', 'Con Ventra Full, sí: suma la caja, el stock y los precios del buffet, y la agenda de canchas ya viene incluida. Cuesta $24.900 por mes.'],
    ['¿Cuál es el mejor sistema de reservas para canchas?', 'El que alquila de madrugada, pide la seña, respeta los turnos fijos y no te cobra por cancha. Ventra Agenda hace las cuatro cosas por $9.900 por mes y la probás 7 días gratis.'],
    ['¿Cobran comisión por reserva?', 'No. Pagás la cuota y nada más. Mercado Pago descuenta lo suyo de cada seña, como siempre. Y te das de baja cuando quieras.'],
  ],
  cuerpo: (h) => `
${h.hero({
    kw: `<i class="k-kw" aria-hidden="true">${pelota.replace(/pl"/g, 'pk"').replace('#pl', '#pk')}</i>Sistema de reservas para canchas`,
    gancho: 'La cancha se alquila sola.',
    lead: 'Hasta a la una de la mañana, cuando el grupo por fin se pone de acuerdo. Eligen el horario, dejan la seña y a vos te queda anotado.',
    datos: [['$9.900', 'por mes, todas las canchas'], ['$0', 'de comisión por reserva'], ['7 días', 'gratis y sin permanencia']],
    escena: `<div class="k-escena"><div class="k-panel">${heroCampo}<i class="k-foco a"></i><i class="k-foco b"></i></div>${h.fono('canchas-pagina', 'Página de reservas de un complejo de canchas en el celular', { urgente: true })}<div class="k-pelota">${pelota}</div>${h.aviso('Reserva nueva, 1:14 am', 'Jueves 22:00 en Cancha 2 · seña $12.000', 'a1')}</div>`,
  })}

<section class="r-osc k-suena">
  <div class="shell k-suena-in">
    <div>
      <h2 class="r-h2">“¿Tenés a las nueve?”</h2>
      <p class="r-p">No, a las nueve no. ¿Y a las diez? ¿Y la techada? Esperá que le pregunto a los pibes. Te llamo en cinco.</p>
      <p class="k-remate">No llamó más.</p>
    </div>
    <div class="k-tablero" role="img" aria-label="Tablero de un martes cualquiera: 23 llamadas, 4 canchas alquiladas">
      <p>Martes</p>
      <div><span>Llamadas<b class="num">23</b></span><i>–</i><span>Alquiladas<b class="num">4</b></span></div>
      <p>Final del partido</p>
    </div>
  </div>
</section>

<section class="k-pieza">
  <div class="shell">
    <div class="r-cab rv"><h2>Cancha apagada no factura.</h2><p>Mové la hora y mirá el complejo. Si encontrás una vacía, prendela vos.</p></div>
    <div class="k-complejo noche" id="complejo">
      <div class="k-arriba"><p class="k-reloj num"><b id="kHora">21</b>:00</p><div class="k-rango"><label for="hora">La hora</label><input id="hora" type="range" min="14" max="23" step="1" value="21"><div class="num" aria-hidden="true"><span>14 h</span><span>17 h</span><span>20 h</span><span>23 h</span></div></div><p class="k-caja">Hoy va entrando<b class="num" id="kPlata">$672.000</b></p></div>
      <div class="k-canchas" id="canchas">${cancha('a', 'Cancha 1', 0, 'Los del jueves', 'Turno fijo')}${cancha('b', 'Cancha 2', 0, 'Los primos', 'Reservó a la 1:14 am')}${cancha('c', 'Pádel', 1, 'Vale y Romi', 'Reservó el lunes')}</div>
    </div>
    ${h.tras('Cada cancha con sus horarios. Y de noche, el precio que vos digas.')}
  </div>
</section>

<section class="k-relato">
  <div class="shell">
    <div class="r-cab rv"><h2>El minuto a minuto de una reserva.</h2></div>
    <ol class="k-mins">
      ${min('1’', 'pito', '<svg viewBox="0 0 48 48"><circle cx="18" cy="28" r="12" fill="#0B1A2A"/><path d="M16 16h27v10H28z" fill="#0B1A2A"/><circle cx="18" cy="28" r="4.5" fill="#fff"/></svg>', 'Se armó el partido.', 'Es la una de la mañana y por fin son diez. Entran a tu link, ven qué hay libre y reservan. Vos dormís.')}
      ${min('2’', 'gol', pelota.replace(/pl"/g, 'pg"').replace('#pl', '#pg'), '¡Seña adentro!', 'Pagan con Mercado Pago y la plata va a tu cuenta. Si a último momento son ocho, el problema es de ellos.')}
      ${min('35’', 'cambio', '<svg viewBox="0 0 48 48"><path d="M16 40V10m0 0L6 20M16 10l10 10" stroke="#1B8A42" stroke-width="6" fill="none"/><path d="M34 8v30m0 0l10-10M34 38L24 28" stroke="#D5382B" stroke-width="6" fill="none"/></svg>', 'Cambio: sale uno, entra otro.', 'Un equipo cancela. La hora se libera y Ventra le avisa por email al que estaba en la lista de espera.')}
      ${min('44’', 'amarilla', '', 'Amarilla para el que se olvida.', 'El recordatorio por email sale solo. Por WhatsApp lo mandás con un toque, o sale solo con Agenda Pro.')}
      ${min('60’', 'fijo', '10', 'Los de siempre, titulares.', 'Los del jueves a las nueve quedan cargados por meses. Nadie les pisa el horario.')}
      ${min('90’', 'var', 'VAR', '“Esa hora era nuestra”.', 'Se revisa la jugada: está quién reservó, cuándo y cuánto señó. Fin de la discusión.')}
    </ol>
  </div>
</section>

<section class="k-cuenta">
  <div class="shell">
    <div class="r-cab rv"><h2>¿Cuánto vale la hora que nadie jugó?</h2></div>
    <div class="r-calc rv">
      <div>${h.campo('vacias', 'Horas vacías por semana', 0, 60, 1, 20)}${h.campo('precio', 'Lo que cobrás la hora', 10000, 120000, 1000, 48000)}${h.campo('llenas', 'De cada 10, ¿cuántas llenarías?', 0, 10, 1, 2)}</div>
      <div class="r-res" aria-live="polite"><small>Entrarían por mes</small><div class="big" id="entra">$825.600</div><p>Hoy dejás pasar <b id="deja">$4.128.000</b> en horas vacías.</p><p>Ventra Agenda cuesta <b>$9.900 por mes</b>, todas las canchas.</p></div>
    </div>
    <p class="r-fino">Cuenta aproximada, con 4,3 semanas por mes. Cuántas se llenen depende de tu zona y de que muevas tu link.</p>
  </div>
</section>

${h.equipo({
    titulo: '¿Cuántas canchas tenés?', unidad: ['cancha', 'canchas'], max: 6, desde: 3,
    icono: (i) => `<svg viewBox="0 0 100 70"><g transform="translate(100) rotate(90) scale(.7 .714)">${campo(i === 2 || i === 5)}</g></svg>`,
    textos: ['Una sola, con todos los horarios a la vista.', 'Dos canchas, el mismo precio. Si una está ocupada, el cliente ve la otra.', 'Fútbol y pádel juntos, cada uno con su precio y sus horarios.', 'Cuatro canchas y ni un cuaderno.', 'Sumá el quincho o el salón: también se reservan por hora.', 'El complejo entero por menos que una hora de cancha.'],
  })}

<section class="k-ver">
  <div class="shell">
    <div class="r-cab rv"><h2>Así reservan.</h2><p>Tres pantallas y están jugando. Son de Ventra, con un complejo de ejemplo.</p></div>
    ${h.caps([['canchas-pagina', 'Página de reservas del complejo La Redonda', 'Qué quieren jugar', 'Y cuánto pone cada jugador.'], ['canchas-horario', 'Horarios libres para jugar al fútbol', 'A qué hora', 'Solo las libres, con el precio de esa hora.'], ['canchas-sena', 'Reserva de cancha con seña por Mercado Pago', 'Y la seña', 'Sin seña no hay partido.']])}
  </div>
</section>

<section>
  <div class="shell">
    <div class="r-cab rv"><h2>Lo dejás andando en un entretiempo largo.</h2></div>
    ${h.pasos([['Primero', 'Decís qué canchas tenés', 'Cuántas de cada deporte, cuánto salen y a qué hora abrís. La agenda se arma sola.', ['Fútbol 5', 'Pádel', 'Tenis']], ['Después', 'Anotás los turnos fijos', 'Los equipos de siempre quedan guardados y el resto de las horas, a la venta.'], ['Y listo', 'Pasás el link', 'En Instagram, en el WhatsApp del complejo y en un cartel en la reja.']])}
  </div>
</section>

${h.precio({
    titulo: 'Menos que una hora de cancha.',
    bajada: 'Por mes. Y no importa cuántas tengas.',
    planes: [
      { id: 'agenda', badge: 'Para tu complejo', para: 'Todas las canchas, abiertas a reservas las 24 horas.', trae: ['<b>Todas las canchas incluidas</b>', 'Página de reservas con tu nombre y tu logo', 'Seña o pago completo con Mercado Pago', 'Turnos fijos y precio de noche', 'Botón de lluvia con el aviso ya escrito', 'Lista de espera y emails automáticos', 'Recordatorio por WhatsApp con un toque'] },
      { id: 'agenda_pro', para: 'Si querés que el WhatsApp salga solo.', trae: ['Todo lo de Ventra Agenda', '<b>200 recordatorios por WhatsApp por mes</b>, automáticos', 'El equipo confirma con un botón', '¿Jugaron más? 100 extra por $7.500'] },
    ],
    alt: '¿Tenés buffet? <a href="/sistema-de-ventas" style="text-decoration:underline">Ventra Full</a> suma la caja y el stock, con las canchas incluidas.',
  })}

${h.preguntas('Preguntas antes de salir a la cancha.')}

${h.cierre({
    titulo: 'Esta noche, que no quede una apagada.',
    bajada: 'Probala una semana con tu complejo. Si no suma, te das de baja y no pagás.',
    ventri: 'Tengo a las diez. **Y no me llames: reservá.**',
    colega: '¿Alquilás en un complejo?',
    texto: 'Mirá esto para las canchas: reservan y señan solos desde un link',
    vecinos: [['Agenda para otros negocios', '/turnos'], ['Caja para el buffet', '/sistema-de-ventas'], ['Turnos para lavaderos', '/turnos/lavaderos']],
  })}
`,
};
