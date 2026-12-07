// /turnos/unas. Motivo: el abanico de muestras. Pieza: el día es una uña larga y cada turno la pinta.
const pesos = (n) => '$' + String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const dur = (m) => (m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) : ''));
// Una uña: punta almendrada, francesita o con brillo
const FORMA = 'M8 112V50C8 22 20 3 32 3s24 19 24 47v62q-24 9-48 0z';
const una = (c, extra = '') => `<path d="${FORMA}" fill="${c}"/>${extra}<path d="M17 58c0-18 4-30 10-38" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="5" stroke-linecap="round"/>`;
const tip = (c, extra) => `<svg viewBox="0 0 64 118" width="64" height="118" aria-hidden="true">${una(c, extra)}</svg>`;
const FRANCESA = '<path d="M9 42C13 17 22 3 32 3s19 14 23 39q-23-15-46 0z" fill="#fff"/>';
const puntos = (c) => `<g fill="${c}"><circle cx="32" cy="60" r="4"/><circle cx="22" cy="80" r="3"/><circle cx="42" cy="78" r="3"/><circle cx="32" cy="98" r="3"/><circle cx="42" cy="42" r="3"/></g>`;
const FLOR = '<g transform="translate(34 74)" fill="#fff"><circle cx="0" cy="-9" r="7"/><circle cx="9" cy="-2" r="7"/><circle cx="5" cy="8" r="7"/><circle cx="-6" cy="8" r="7"/><circle cx="-9" cy="-2" r="7"/><circle r="5" fill="#E9A23B"/></g>';
const ABANICO = [['#2F6B5B'], ['#F0B9C0', FLOR], ['#7A1841'], ['#E9C9BA', FRANCESA], ['#D3214F'], ['#F4D9D2', puntos('#B4235A')], ['#E4572E'], ['#E9C9BA', FRANCESA], ['#4A0F2B', puntos('#E7B96A')]];
const abanico = `<svg class="u-abanico" viewBox="0 0 500 620" preserveAspectRatio="xMidYMin slice" aria-hidden="true">${ABANICO.map(([c, x], i) => `<g transform="rotate(${(i - 4) * 14.5} 250 486)"><rect x="244" y="150" width="12" height="330" rx="6" fill="#fff" fill-opacity=".75"/><g transform="translate(218 44)">${una(c, x)}</g></g>`).join('')}</svg>`;

// [id, nombre, minutos, precio, color, color de la letra]
const SERV = [['semi', 'Semi', 60, 19000, '#E4572E', '#1F0A05'], ['kap', 'Kapping', 75, 24000, '#B4235A', '#fff'], ['soft', 'Soft gel', 90, 29000, '#F2A7B5', '#3A0E1E'], ['esc', 'Esculpidas', 120, 34000, '#5B1236', '#fff'], ['ret', 'Retiro', 30, 9000, '#C9A08C', '#2A150D'], ['pies', 'Pies', 60, 22000, '#2F6B5B', '#fff']];
const DIA = ['kap', 'semi', 'esc', 'ret'];
let t = 0;
const bloques = DIA.map((id) => { const [, n, m, , c, l] = SERV.find((s) => s[0] === id); const r = `<button type="button" class="u-b" style="left:${t / 6}%;width:${m / 6}%;background:${c};color:${l}" aria-label="Sacar ${n}"><b>${n}</b></button>`; t += m; return r; }).join('');
const carta = (fondo, letra, cuando, h, p, dib) => `<article class="u-carta rv" style="background:${fondo};color:${letra}"><div class="u-dib">${dib}</div><span>${cuando}</span><h3>${h}</h3><p>${p}</p></article>`;

module.exports = {
  producto: 'agenda', url: '/turnos/unas', nombre: 'Uñas', rubro: 'unas', ofertas: ['agenda', 'agenda_pro'],
  titulo: 'Agenda de turnos para uñas y manicura | Ventra',
  desc: 'Turnos online para manicuras: cada servicio con su tiempo, seña con Mercado Pago y recordatorio automático. $9.900 por mes, con 7 días gratis.',
  og: ['Manos ocupadas, agenda llena.', 'La agenda online para manicuras: reservan solas, dejan la seña y vos seguís pintando. $9.900 por mes.'],
  appDesc: 'Agenda de turnos online para manicuras y estudios de uñas: semipermanente, kapping, esculpidas y retiro con su duración real, seña con Mercado Pago, recordatorios y ficha de cada clienta con fotos.',
  dock: ['Ventra Agenda · $9.900 por mes', 'Reservan solas, con seña'],
  faq: [
    ['¿Sirve si atiendo en mi casa?', 'Sí, y todo se maneja desde el celular. En la página ponés la dirección completa o solamente el barrio, y la exacta se la pasás a quien reservó.'],
    ['¿Qué pasa si viene con esmalte de otro lado?', 'Cargás “Retiro y semi” como un servicio aparte, con su tiempo y su precio. La clienta lo elige al reservar y vos no te atrasás con la siguiente.'],
    ['¿Cómo hago para que no me fallen?', 'Pedís una seña con Mercado Pago para confirmar el turno. La plata va directo a tu cuenta y la clienta ve antes de pagar que, si cancela, no se devuelve. Además le llega el recordatorio.'],
    ['¿La página queda con mi estilo?', 'Sí. Le ponés tu logo, una foto de portada, tu color y el link a tu Instagram. La dirección lleva tu nombre.'],
    ['¿Tienen que bajar una aplicación?', 'No. Tocan tu link en Instagram, eligen y listo. No se registran ni ponen contraseña.'],
    ['¿Y si somos varias en el estudio?', 'El precio no cambia: $9.900 por mes para todas. Cada manicura puede entrar con su usuario, ver lo suyo y tener su propio link.'],
    ['¿Cuál es la mejor agenda de turnos para uñas?', 'La que sabe que unas esculpidas no duran lo mismo que un retiro, pide la seña y contesta por vos. Ventra Agenda lo hace por $9.900 por mes y la probás 7 días gratis.'],
    ['¿Me puedo dar de baja?', 'Cuando quieras, con un botón. Los primeros 7 días son gratis y después se paga mes a mes.'],
  ],
  cuerpo: (h) => `
${h.hero({
    kw: `<i class="u-kw" aria-hidden="true">${tip('#B4235A')}</i>Agenda de turnos para uñas`,
    gancho: 'Manos ocupadas, agenda llena.',
    lead: 'Tus clientas eligen el servicio, ven qué horarios tenés y dejan la seña. Vos no soltás el pincel.',
    datos: [['$9.900', 'por mes, precio fijo'], ['$0', 'de comisión por turno'], ['7 días', 'gratis y sin permanencia']],
    escena: `<div class="u-escena"><div class="u-panel">${abanico}${h.fono('unas-pagina', 'Página de turnos de una manicura en el celular', { urgente: true })}</div>${h.aviso('Reserva nueva', 'Jueves 14:00 · Kapping', 'a1')}</div>`,
  })}

<section class="r-osc u-suena">
  <div class="shell u-suena-in">
    <div class="u-chat" role="img" aria-label="Una charla de WhatsApp contestada con los guantes puestos, llena de errores">
      <p class="ella">Hola! Tenés lugar esta semana?</p>
      <p class="yo">Hila hermosa! tenfo lugsr el juebes 15.3o</p>
      <p class="yo">jeuves*</p>
      <p class="yo">JUEVES perdón estoy con gel</p>
      <p class="ella">jajaja a qué hora me dijiste?</p>
      <p class="yo">🎤 Audio · 0:02</p>
      <p class="ella">no se escucha, está el torno prendido</p>
    </div>
    <div>
      <h2 class="r-h2">“Tenfo lugsr el juebes”.</h2>
      <p class="r-p">Así se contesta con los guantes puestos. Tu página, en cambio, contesta sin errores, a cualquier hora y mientras vos limás.</p>
    </div>
  </div>
</section>

<section id="dia">
  <div class="shell">
    <div class="r-cab rv"><h2>Pintá tu día.</h2><p>Esta uña es tu jueves, de 9 a 19. Tocá un servicio y mirá cuánto ocupa.</p></div>
    <div class="u-pieza" id="pieza">
      <div class="u-una"><div class="u-dia" id="unaDia">${bloques}</div></div>
      <div class="u-horas num" aria-hidden="true">${[9, 11, 13, 15, 17, 19].map((x) => `<span>${x} h</span>`).join('')}</div>
      <div class="u-abajo">
        <div class="u-paleta">${SERV.map(([id, n, m, p, c, l]) => `<button type="button" data-id="${id}" data-n="${n}" data-m="${m}" data-p="${p}" data-c="${c}" data-l="${l}">${tip(c)}<span><b>${n}</b><small class="num">${dur(m)} · ${pesos(p)}</small></span></button>`).join('')}</div>
        <div class="u-res" aria-live="polite"><p><b class="num" id="uPlata">$86.000</b><span><span id="uTurnos">4 turnos</span>, <span id="uQueda">quedan 5 h 15</span></span></p><p id="uDice">Tus clientas solo ven los horarios donde entra lo que eligieron.</p><button type="button" class="btn btn-ghost btn-sm" id="uBorrar">Empezar de nuevo</button></div>
      </div>
    </div>
    ${h.tras('Los servicios ya vienen cargados. Vos ponés tus tiempos y tus precios.')}
  </div>
</section>

<section class="u-recorrido">
  <div class="shell"><div class="r-cab rv"><h2>De la story al próximo service.</h2><p>La misma clienta en seis momentos. Los turnos se mueven y vos seguís en la mesa.</p></div></div>
  <div class="shell"><div class="u-cartas">
    ${carta('#B4235A', '#fff', 'Lunes, en tu story', 'Ve el diseño y reserva.', 'Toca el link de tu bio y elige. Aunque sean las once de la noche.', `<div class="u-story">${tip('#F0B9C0', FLOR)}</div>`)}
    ${carta('#F7E4DC', '#2B0E1C', 'Al elegir', 'Cada cosa con su tiempo.', 'Un retiro te ocupa media hora y unas esculpidas, dos. Ventra no te junta turnos.', '<div class="u-tiempos"><i style="width:34%;background:#C9A08C"></i><i style="width:64%;background:#E4572E"></i><i style="width:100%;background:#5B1236"></i></div>')}
    ${carta('#5B1236', '#fff', 'Antes de confirmar', 'Deja la seña.', 'Por Mercado Pago, directo a tu cuenta. El lugar queda para la que de verdad viene.', '<div class="u-sena num"><small>Seña</small>$5.000<em>Pagada</em></div>')}
    ${carta('#E4572E', '#1F0A05', 'El día anterior', 'Le avisa Ventra.', 'Por email sale solo. Por WhatsApp lo mandás con un toque, o sale solo con Agenda Pro.', '<div class="u-burb">Cami, te espero mañana a las 14 💅</div>')}
    ${carta('#2F6B5B', '#fff', 'Cuando se va', 'Anotás qué le hiciste.', 'El color, la forma y una foto quedan en su ficha. La próxima no hay que adivinar.', `<div class="u-ficha">${tip('#D3214F')}<p><b>Cami</b>Rojo 042<br>Almendra, corta</p></div>`)}
    ${carta('#F2A7B5', '#3A0E1E', 'A las tres semanas', 'Le toca el service.', 'Ventra aprende cada cuánto viene y te avisa a quién escribirle, con el mensaje listo.', '<div class="u-sem"><i>1</i><i>2</i><i class="on">3</i></div>')}
  </div></div>
</section>

<section class="u-cuenta">
  <div class="shell">
    <div class="r-cab rv"><h2>¿Cuántas manos se te van contestando?</h2></div>
    <div class="r-calc rv">
      <div>${h.campo('charlas', 'Charlas por día para dar turnos', 1, 40, 1, 12)}${h.campo('mins', 'Minutos que te lleva cada una', 1, 10, 1, 4)}${h.campo('kap', 'Lo que cobrás un kapping', 8000, 50000, 1000, 24000)}</div>
      <div class="r-res" aria-live="polite"><small>Se te van por mes</small><div class="big" id="horas">20 horas</div><p>En ese tiempo entran <b id="manos">16 kappings</b>: son <b id="plata">$384.000</b>.</p><p>Ventra Agenda cuesta <b>$9.900 por mes</b>.</p></div>
    </div>
    <p class="r-fino">Cuenta aproximada: 25 días de trabajo y 75 minutos por kapping. Los turnos que sumes dependen de tu clientela.</p>
  </div>
</section>

${h.equipo({
    titulo: '¿Cuántas mesas tenés?', unidad: ["mesa", "mesas"], max: 6, desde: 3,
    icono: (i) => `<svg viewBox="0 0 90 70" width="90" height="70"><path d="M10 44h70v6H10z" fill="#5B1236"/><path d="M16 50v18M74 50v18" stroke="#5B1236" stroke-width="5"/><path d="M50 44V30q0-12 16-12" fill="none" stroke="#B4235A" stroke-width="4"/><path d="M58 12h18l5 12H53z" fill="#B4235A"/>${['#E4572E', '#F2A7B5', '#2F6B5B'].map((c, k) => `<rect x="${18 + k * 10}" y="${36 - (i + k) % 2 * 2}" width="7" height="${8 + (i + k) % 2 * 2}" rx="2" fill="${c}"/>`).join('')}</svg>`,
    textos: ['Solo vos, en tu casa o alquilando un lugar. Todo desde el celular.', 'Dos mesas y el precio no se mueve. Cada una con su usuario y sus turnos.', 'La clienta elige con quién. Ventra te calcula cuánto le toca a cada una.', 'Cuatro mesas, la misma cuota. Sumá a una persona en recepción si querés.', 'Cinco agendas a la vez y ninguna se pisa.', 'Un estudio entero por lo que cuesta medio semi.'],
  })}

<section class="u-ver">
  <div class="shell">
    <div class="r-cab rv"><h2>Esto es lo que ve ella.</h2><p>Son pantallas de Ventra, con un estudio de ejemplo.</p></div>
    ${h.caps([['unas-pagina', 'Página de turnos de Mimi Nails con los servicios y precios', 'Tu página', 'Con tu nombre, tus colores y tus precios.'], ['unas-horario', 'Horarios libres para un kapping', 'Tus horarios', 'Solo los que alcanzan para lo que eligió.'], ['unas-sena', 'Reserva con seña por Mercado Pago', 'La seña', 'Paga y el turno queda confirmado.']])}
  </div>
</section>

<section>
  <div class="shell">
    <div class="r-cab rv"><h2>Se arma en menos tiempo que unas esculpidas.</h2></div>
    ${h.pasos([['Primero', 'Elegís “Uñas”', 'Ya vienen cargados los servicios con su duración. Retocás lo que quieras.', ['Semi', 'Kapping', 'Esculpidas', 'Retiro', 'Pies']], ['Después', 'Marcás tus horarios', 'Con el corte para comer, los días libres y las vacaciones.'], ['Y listo', 'Lo subís a tu bio', 'Un link con tu nombre. Lo pegás en Instagram y lo mandás por WhatsApp.']])}
  </div>
</section>

${h.precio({
    titulo: 'Sale lo que medio semi.',
    bajada: 'Por mes, y lo recuperás con la primera que no te falla.',
    planes: [
      { id: 'agenda', badge: 'Para arrancar', para: 'Todo lo que necesitás para dejar de contestar turnos.', trae: ['Página de turnos con tu logo, tu portada y tus colores', '<b>Seña con Mercado Pago</b>, directo a tu cuenta', 'Cada servicio con su duración y su precio', 'Confirmación y recordatorio por email, automáticos', 'Recordatorio por WhatsApp con un toque', 'Ficha de cada clienta con notas y fotos', 'Todas las manicuras incluidas'] },
      { id: 'agenda_pro', para: 'Si querés que el WhatsApp también salga solo.', trae: ['Todo lo de Ventra Agenda', '<b>200 recordatorios por WhatsApp por mes</b>, automáticos', 'La clienta confirma o pide cambiarlo con un botón', '¿Te quedás corta? 100 más por $7.500'] },
    ],
  })}

${h.preguntas('Preguntas de manicuras.')}

${h.cierre({
    titulo: 'La próxima mano, sin soltar el pincel.',
    bajada: 'Probala una semana con tus clientas. Si no es para vos, no pagás nada.',
    ventri: 'Vos seguí pintando. **Yo le digo que el jueves hay lugar.**',
    colega: '¿Tenés una colega que contesta con el codo?',
    texto: 'Mirá esto para los turnos de uñas: reservan solas y dejan la seña',
    vecinos: [['Turnos para peluquerías', '/peluquerias'], ['Turnos para barberías', '/turnos/barberias'], ['Agenda para otros negocios', '/turnos']],
  })}
`,
};
