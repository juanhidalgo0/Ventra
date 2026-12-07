// /turnos/lavaderos. Motivo: la patente y el asfalto. Pieza: los autos de la semana; la cola del sábado se reparte.
const auto = (c, clase = '') => `<svg class="l-auto ${clase}" viewBox="0 0 250 104" aria-hidden="true"><path d="M8 80c-3-22 4-30 26-34l28-5 28-25c7-6 13-8 22-8h48c10 0 17 3 23 9l26 25 22 5c15 4 19 11 17 33z" fill="${c}"/><path d="M78 42l20-18c5-4 9-5 15-5h14v25H80q-4 0-2-2zM136 19h23c8 0 12 2 17 7l17 18h-57z" fill="#1B2A36"/><path d="M96 28l-12 12M152 22l18 20" stroke="#fff" stroke-opacity=".35" stroke-width="4"/><path d="M131 50v30M144 56h14" stroke="#000" stroke-opacity=".25" stroke-width="3"/><path d="M226 56h12v10h-12z" fill="#FFE27A"/><path d="M10 58h10v10H9z" fill="#D5382B"/><g><circle cx="62" cy="82" r="20" fill="#141B21"/><circle cx="62" cy="82" r="10" fill="#C9D3DB"/><circle cx="188" cy="82" r="20" fill="#141B21"/><circle cx="188" cy="82" r="10" fill="#C9D3DB"/></g></svg>`;
const COL = ['#D5382B', '#F2F5F7', '#0A7FC2', '#8A97A3', '#FFC928', '#2C3944', '#2F8A5B', '#E2E7EB', '#7B2D3B'], CLAROS = ['#D5382B', '#F2F5F7', '#2E9BDD', '#A9B5BF', '#FFC928', '#3FA873', '#E07A3F'];
const espuma = [[150, 96, 34], [196, 72, 30], [238, 62, 36], [286, 60, 32], [328, 72, 30], [366, 98, 30], [116, 128, 26], [408, 132, 26], [86, 146, 20], [448, 150, 20], [210, 104, 24], [300, 100, 26], [256, 96, 22]];
const heroAuto = `<svg class="l-grande" viewBox="0 0 540 330" aria-hidden="true"><g transform="translate(10 84) scale(2.08)">${auto('#D5382B').replace(/<\/?svg[^>]*>/g, '')}</g><g fill="#fff">${espuma.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}<path d="M140 110v66a9 9 0 0 1-18 0v-50zM236 90v80a9 9 0 0 1-18 0V90zM330 90v58a9 9 0 0 1-18 0V90zM420 150v44a8 8 0 0 1-16 0v-40z"/></g><g fill="#DCEEF8">${espuma.slice(0, 8).map(([x, y, r]) => `<circle cx="${x + r * .3}" cy="${y + r * .34}" r="${r * .42}"/>`).join('')}</g></svg>`;
const burbujas = '<svg class="l-burb" viewBox="0 0 520 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="#fff" fill-opacity=".28" stroke="#fff" stroke-opacity=".8" stroke-width="2.5">' + [[60, 90, 30], [120, 190, 14], [40, 260, 18], [470, 70, 22], [440, 180, 38], [492, 300, 16], [90, 380, 24], [420, 420, 18], [30, 480, 12], [480, 500, 26]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/><path d="M${x - r * .5} ${y - r * .3}q${r * .2}-${r * .4} ${r * .5}-${r * .4}" fill="none"/>`).join('') + '</g></svg>';
const patente = (t) => `<span class="l-pat" aria-hidden="true"><i>REPÚBLICA ARGENTINA</i><b>${t}</b></span>`;
const lugar = (p, h, t) => `<li class="rv">${p}<h3>${h}</h3><p>${t}</p></li>`;
const DIAS = ['Mar', 'Mié', 'Jue', 'Vie', 'Sáb'], COLA = [1, 1, 2, 3, 9];

module.exports = {
  producto: 'agenda', url: '/turnos/lavaderos', nombre: 'Lavaderos', rubro: 'lavadero', ofertas: ['agenda', 'agenda_pro'],
  titulo: 'Turnos online para lavaderos de autos | Ventra',
  desc: 'Agenda para lavaderos de autos: reservan día y hora desde tu link, dejan la seña y llegan cuando les toca. $9.900 por mes, con 7 días gratis.',
  og: ['Menos cola, más autos.', 'Turnos online para lavaderos: cada auto llega a su hora y la semana se llena pareja. $9.900 por mes.'],
  appDesc: 'Agenda de turnos online para lavaderos de autos: cada lavado con su duración y precio, varios boxes a la vez, seña con Mercado Pago, cambio de turno por lluvia y recordatorios automáticos.',
  dock: ['Ventra Agenda · $9.900 por mes', 'Todos tus boxes incluidos'],
  faq: [
    ['¿Y los que caen sin turno?', 'Tocás “Entró sin turno”, ponés la patente y queda en la fila con los demás. Si ya vino otra vez, aparecen sus datos solos. Y ese rato deja de ofrecerse en la página.'],
    ['¿Qué hago si llueve?', 'Tocás “Lluvia” y nadie más puede reservar ese rato. A cada cliente le mandás por WhatsApp un mensaje ya escrito, con el link para elegir otro día. La seña le queda.'],
    ['¿Puedo lavar dos o tres autos a la vez?', 'Sí. Cargás cada box por separado, con su nombre y su horario, y se reservan al mismo tiempo. El precio de Ventra no cambia.'],
    ['Una camioneta lleva más que un auto, ¿cómo hago?', 'Cada lavado tiene un precio y un tiempo para auto, otro para camioneta y otro para moto. El cliente elige qué trae y la agenda aparta lo justo.'],
    ['¿Puedo vender extras, como cera o motor?', 'Sí. Los cargás con su precio y el cliente los suma al reservar. La agenda agrega los minutos de más.'],
    ['¿Me dicen qué auto traen?', 'Sí. Al reservar eligen si es auto, camioneta o moto, y ponen el modelo y la patente. La próxima vez ya queda cargado.'],
    ['¿Cómo sé en qué anda cada auto?', 'Con el playón: cuatro columnas, por llegar, esperando, lavando y listos. Pasás cada auto con un toque y, cuando está, le avisás al dueño por WhatsApp con el mensaje ya escrito.'],
    ['¿Es obligatorio pedir seña?', 'No. La prendés si querés. Con seña, el turno se confirma recién cuando pagan por Mercado Pago, y la plata va directo a tu cuenta.'],
    ['¿Cuál es la mejor agenda para un lavadero de autos?', 'La que reparte los autos en la semana, maneja varios boxes y te deja mover todo cuando llueve. Ventra Agenda lo hace por $9.900 por mes y se prueba 7 días gratis.'],
  ],
  cuerpo: (h) => `
${h.hero({
    kw: '<i class="l-kw" aria-hidden="true"></i>Turnos para lavaderos de autos',
    gancho: 'Menos cola, más autos.',
    lead: 'Tus clientes eligen el lavado, el día y la hora desde tu link, y llegan cuando les toca. Vos lavás parejo toda la semana.',
    datos: [['$9.900', 'por mes, todos los boxes'], ['$0', 'de comisión por lavado'], ['7 días', 'gratis y sin permanencia']],
    escena: `<div class="l-escena"><div class="l-panel">${burbujas}</div>${h.fono('lavadero-pagina', 'Página de turnos de un lavadero de autos en el celular', { urgente: true })}${heroAuto}${h.aviso('Reserva nueva', 'Martes 15:30 · Lavado completo', 'a1')}</div>`,
  })}

<section class="l-suena">
  <div class="shell"><h2 class="r-h2 rv">El sábado hacen cola.<br>El martes tomás mate.</h2></div>
  <div class="l-calle" role="img" aria-label="Sábado a las 10:30: nueve autos en fila"><p><b>Sábado</b>10:30</p><div>${COL.map((c, i) => `<span>${i === 1 ? '<em>¿Falta mucho?</em>' : i === 4 ? '<em>Hace una hora que estoy</em>' : i === 6 ? '<em>Me voy</em>' : ''}${auto(c)}</span>`).join('')}</div></div>
  <div class="l-calle vacia" role="img" aria-label="Martes a las 10:30: la calle vacía, una silla y un balde"><p><b>Martes</b>10:30</p><div><svg viewBox="0 0 170 120" aria-hidden="true"><path d="M22 8h46q6 0 6 6v46H16V14q0-6 6-6z" fill="#E2574C"/><path d="M30 18v34M45 18v34M60 18v34" stroke="#12202B" stroke-opacity=".18" stroke-width="5"/><path d="M12 58h66v12H12z" fill="#E2574C"/><path d="M18 70l-6 46M72 70l6 46" stroke="#E2574C" stroke-width="7" stroke-linecap="round"/><path d="M104 76h52l-6 40h-40z" fill="#0A7FC2"/><path d="M106 76c0-26 48-26 48 0" fill="none" stroke="#C9D3DB" stroke-width="4"/><rect x="112" y="64" width="34" height="18" rx="5" fill="#FFC928"/></svg></div></div>
</section>

<section class="l-semana">
  <div class="shell">
    <div class="r-cab rv"><h2>Los mismos autos, sin la cola.</h2><p>Nadie deja el sábado porque sí. Lo deja cuando ve que está lleno y que el viernes hay lugar. Tocá un auto del sábado y mirá.</p></div>
    <div class="l-pieza" id="pieza">
      <div class="l-carriles" id="carriles">
        ${DIAS.map((d) => `<div class="l-carril"><b>${d}</b></div>`).join('')}
        ${COLA.map((n, d) => Array.from({ length: n }, (_, i) => `<button type="button" class="l-coche" data-d="${d}" style="--d:${d};--f:${i}" aria-label="Auto del ${DIAS[d]}">${auto(CLAROS[(i * 2 + d * 3) % 7])}</button>`).join('')).join('')}
      </div>
      <div class="l-lado">
        <div class="l-modo" role="group" aria-label="Cómo trabajás"><button type="button" data-m="0" aria-pressed="true">Por orden de llegada</button><button type="button" data-m="1" aria-pressed="false">Con turno</button></div>
        <div class="l-espera" aria-live="polite"><small>El último del sábado espera</small><b id="lEspera">3 horas</b><p id="lDice">Con dos boxes y 45 minutos por auto, al noveno le toca pasado el mediodía. Si es que se queda.</p></div>
      </div>
    </div>
    ${h.tras('Es una semana de ejemplo. En la tuya, los horarios los ponés vos.')}
  </div>
</section>

<section class="r-osc l-playon">
  <div class="shell">
    <div class="r-cab rv"><h2>De la reserva al secado.</h2></div>
    <ol class="l-lugares">
      ${lugar(patente('LU 22:40'), 'Reserva desde el sillón.', 'Auto, camioneta o moto: ve el precio del suyo y suma cera o motor si quiere. Cada lavado aparta su tiempo.')}
      ${lugar(patente('AB 123 CD'), 'Te dice qué trae.', 'El modelo y la patente vienen anotados en el turno. Ya sabés qué entra al box.')}
      ${lugar(patente('$ 4.000'), 'Deja una seña.', 'Si querés pedirla. Va directo a tu Mercado Pago y el que pagó, aparece.')}
      ${lugar(patente('VI 18:00'), 'No se le pasa.', 'El recordatorio por email sale solo. El de WhatsApp, con un toque o automático con Agenda Pro.')}
      ${lugar(patente('80 MM'), '¿Anuncian lluvia?', 'Tocás “Lluvia” y cada cliente elige otro día. El turno se mueve, no se pierde.')}
      ${lugar(patente('LISTO'), 'Vení a buscarlo.', 'Ves qué auto espera, cuál se está lavando y cuál terminó. Le avisás con un toque y lo cobrás.')}
    </ol>
  </div>
</section>

<section class="l-cuenta">
  <div class="shell">
    <div class="r-cab rv"><h2>¿Cuántos se fueron con el auto sucio?</h2></div>
    <div class="r-calc rv">
      <div>${h.campo('van', 'Los que ven la cola y se van, por sábado', 0, 20, 1, 5)}${h.campo('lav', 'Lo que cobrás el lavado', 5000, 60000, 1000, 16000)}${h.campo('vuelven', 'De cada 10, ¿cuántos reservarían otro día?', 0, 10, 1, 4)}</div>
      <div class="r-res" aria-live="polite"><small>Se te van por mes</small><div class="big" id="pierde">$344.000</div><p>Con los que reserven otro día, recuperás <b id="vuelve">$137.600</b>.</p><p>Ventra Agenda cuesta <b>$9.900 por mes</b>.</p></div>
    </div>
    <p class="r-fino">Cuenta aproximada, con 4,3 sábados por mes y los números que pongas vos.</p>
  </div>
</section>

${h.equipo({
    titulo: '¿Cuántos boxes tenés?', unidad: ['box', 'boxes'], max: 6, desde: 2,
    icono: (i) => `<svg viewBox="0 0 120 92"><path d="M4 90V20L60 4l56 16v70h-12V34H16v56z" fill="#0A7FC2"/><g transform="translate(22 52) scale(.31)">${auto(COL[[0, 4, 6, 3, 8, 5][i]]).replace(/<\/?svg[^>]*>/g, '')}</g></svg>`,
    textos: ['Un box, un auto por vez y ninguno esperando en la vereda.', 'Dos autos a la vez. Al cliente le toca el que esté libre.', 'Tres boxes: dejá uno solo para los completos y los tapizados.', 'Cuatro y la cuota sigue igual.', 'Cinco boxes, cinco horarios distintos si querés.', 'El playón entero por menos que un lavado.'],
  })}

<section class="l-ver">
  <div class="shell">
    <div class="r-cab rv"><h2>Lo que ve el del auto sucio.</h2><p>Pantallas de Ventra, con un lavadero de ejemplo.</p></div>
    ${h.caps([['lavadero-pagina', 'Página de turnos de Brillo Lavadero con los precios', 'Tus lavados', 'Con el precio para cada vehículo.'], ['lavadero-horario', 'Horarios libres para lavar el auto', 'Tus huecos', 'Con la promo del día, si ponés una.'], ['lavadero-sena', 'Reserva de un lavado con la patente y la seña', 'Su auto', 'Modelo, patente y la seña, si la pedís.']])}
  </div>
</section>

<section>
  <div class="shell">
    <div class="r-cab rv"><h2>Lo armás mientras seca el motor.</h2></div>
    ${h.pasos([['Primero', 'Elegís “Lavadero de autos”', 'Los lavados ya vienen con su tiempo. Ponés tus precios y listo.', ['Auto', 'Camioneta', 'Moto']], ['Después', 'Sumás tus boxes', 'Cuántos autos lavás a la vez y a qué hora abrís.'], ['Y listo', 'Colgás el link', 'En Instagram, en el WhatsApp y en un cartel en la entrada: “Sacá turno y no esperes”.']])}
  </div>
</section>

${h.precio({
    titulo: 'Con un lavado ya está pago.',
    bajada: 'El resto del mes, los autos los cobrás vos.',
    planes: [
      { id: 'agenda', badge: 'Para tu lavadero', para: 'Turnos online para todos los boxes.', trae: ['<b>Todos los boxes incluidos</b>', 'Página de turnos con tu nombre y tus precios', 'Precio y tiempo por vehículo, con extras', 'El playón: qué auto está en qué paso', 'Seña con Mercado Pago, si la querés', 'Botón de lluvia con el aviso ya escrito', 'Lista de espera y emails automáticos', 'Recordatorio por WhatsApp con un toque'] },
      { id: 'agenda_pro', para: 'Si querés que el WhatsApp salga solo.', trae: ['Todo lo de Ventra Agenda', '<b>200 recordatorios por WhatsApp por mes</b>, automáticos', 'El cliente confirma o lo cambia con un botón', '¿Lavás más? 100 extra por $7.500'] },
    ],
    alt: '¿Vendés perfumes, ceras o gaseosas? <a href="/sistema-de-ventas" style="text-decoration:underline">Ventra Full</a> suma la caja y el stock.',
  })}

${h.preguntas('Dudas de playón.')}

${h.cierre({
    titulo: 'El próximo sábado, sin fila en la vereda.',
    bajada: 'Probala una semana. Si no te sirve, la das de baja y no pagás nada.',
    ventri: 'El sábado está lleno. **¿Te lo lavo el viernes?**',
    colega: '¿Conocés otro lavadero?',
    texto: 'Mirá esto para el lavadero: sacan turno solos y no hay cola',
    vecinos: [['Agenda para otros negocios', '/turnos'], ['Reservas para canchas', '/turnos/canchas'], ['Caja y stock para tu local', '/sistema-de-ventas']],
  })}
`,
};
