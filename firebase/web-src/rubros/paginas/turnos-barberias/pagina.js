// /turnos/barberias. Motivo: el poste de barbero. Pieza: los sillones del sábado que se llenan.
const HORAS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
const BARBEROS = ['Tomi', 'Nico', 'Fede'];
// El tablero ya viene lleno en el HTML (así se entiende sin JavaScript); pieza.js lo vacía y lo vuelve a llenar
const LLENO = {
  '10-0': ['Lucas', 'Corte'], '10-1': ['Bruno', 'Barba'], '10-2': ['Iván', 'Corte y barba'], '11-0': ['Enzo', 'Corte'], '11-1': ['Santi', 'Corte'], '12-0': ['Mateo', 'Corte y barba'], '12-2': ['Joaco', 'Corte'],
  '13-1': ['Dylan', 'Corte'], '13-2': ['Ramiro', 'Barba'], '14-0': ['Facu', 'Corte'], '14-1': ['Gonza', 'Corte y barba'], '15-0': ['Nahuel', 'Corte'], '15-1': ['Thiago', 'Corte'], '15-2': ['Lauti', 'Corte'],
  '16-0': ['Agus', 'Corte y barba'], '16-1': ['Maxi', 'Corte'], '16-2': ['Pipe', 'Corte'], '17-0': ['Benja', 'Corte'], '17-2': ['Kevin', 'Corte y barba'], '18-0': ['Rama', 'Corte'], '18-1': ['Juli', 'Barba'], '18-2': ['Axel', 'Corte'], '19-1': ['Seba', 'Corte'], '19-2': ['Mirko', 'Corte'],
};
const sillon = (n) => `<svg viewBox="0 0 ${n * 120} 170" width="${n * 120}" height="170" fill="none" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<g transform="translate(${i * 120 + 10} 4)"><rect x="36" y="4" width="30" height="20" rx="9" fill="#B3261E"/><path d="M30 30h42l6 58H24z" fill="#23272F"/><path d="M34 44h34M33 58h36M32 72h38" stroke="#4A515C" stroke-width="3" stroke-linecap="round"/><path d="M10 70c0-8 12-8 12 0v18h58V70c0-8 12-8 12 0v34H10z" fill="#B3261E"/><path d="M14 104h74v8H14z" fill="#8E1C16"/><rect x="45" y="112" width="12" height="32" fill="#B9C0C9"/><path d="M60 120h30l10 12" stroke="#B9C0C9" stroke-width="6" stroke-linecap="round"/><rect x="22" y="144" width="58" height="10" rx="5" fill="#8B939E"/></g>`).join('')}</svg>`;

const hito = (hora, dia, h, t, dibujo) => `<li class="b-hito rv"><div class="b-tx"><p class="b-hora"><b>${hora}</b>${dia}</p><h3>${h}</h3><p>${t}</p></div><div class="b-dib">${dibujo}</div></li>`;

module.exports = {
  producto: 'agenda', url: '/turnos/barberias', nombre: 'Barberías', rubro: 'barberia', ofertas: ['agenda', 'agenda_pro'],
  titulo: 'Agenda de turnos para barberías desde $9.900 | Ventra',
  desc: 'Turnos online para tu barbería: reservan solos, dejan la seña con Mercado Pago y no pagás por barbero. $9.900 por mes, con 7 días gratis.',
  og: ['Vos cortá. Los turnos se sacan solos.', 'La agenda online para barberías: eligen barbero, reservan y dejan la seña. $9.900 por mes, sean los que sean.'],
  appDesc: 'Agenda de turnos online para barberías: cada cliente elige barbero, día y hora desde un link propio, deja la seña con Mercado Pago y recibe el recordatorio. Con comisiones y alquiler de sillón, sin costo por barbero.',
  dock: ['Ventra Agenda · $9.900 por mes', 'El mismo precio para todo el equipo'],
  faq: [
    ['¿Se paga por barbero?', 'No. Ventra Agenda cuesta $9.900 por mes para toda la barbería. Si hoy están de a uno y mañana suman dos sillones, el precio es el mismo.'],
    ['¿Cómo funciona la seña?', 'Conectás tu Mercado Pago y elegís si pedís un porcentaje, un monto fijo o el corte entero. El turno queda confirmado cuando el cliente paga y la plata va directo a tu cuenta. Ventra no cobra comisión; Mercado Pago cobra la suya.'],
    ['¿Qué pasa si el cliente deja la seña y no viene?', 'La seña queda para vos. Si en algún caso se la querés devolver, lo decidís vos desde tu Mercado Pago.'],
    ['¿Cada barbero puede ver solamente sus turnos?', 'Sí. Cada uno entra con su usuario, ve y carga lo suyo y tiene su propio link para pasarle a sus clientes. Vos ves todo.'],
    ['¿Sirve si trabajo a comisión o alquilo el sillón?', 'Sí. Ponés el porcentaje o el alquiler de cada barbero y Ventra te arma la liquidación con los turnos que hizo.'],
    ['¿Y los clientes que me siguen escribiendo por WhatsApp?', 'Les pasás el link y lo sacan solos. A los que no se dan maña los anotás vos en la agenda, en un toque, y ese horario deja de estar libre para los demás.'],
    ['¿Puedo tener clientes con turno fijo?', 'Sí. Lo cargás una vez, por ejemplo todos los viernes a las 18, y queda reservado.'],
    ['¿Cuál es la mejor agenda de turnos para una barbería?', 'La que te saca el celular de la mano: que el cliente reserve solo, que deje la seña y que no te cobre más por tener equipo. Ventra Agenda hace las tres cosas por $9.900 por mes y la probás 7 días gratis.'],
    ['¿Hay contrato o permanencia?', 'No. Los primeros 7 días son gratis. Después pagás mes a mes con Mercado Pago y te das de baja cuando quieras desde Mi cuenta.'],
  ],
  cuerpo: (h) => `
${h.hero({
    kw: '<i class="b-kw" aria-hidden="true"></i>Agenda de turnos para barberías',
    gancho: 'Vos cortá. Los turnos se sacan solos.',
    lead: 'Tus clientes eligen barbero, día y hora desde tu link, y dejan la seña. Vos te enterás cuando ya está reservado.',
    datos: [['$9.900', 'por mes, sean uno o seis barberos'], ['$0', 'de comisión por turno'], ['7 días', 'gratis y sin permanencia']],
    escena: `<div class="b-escena">
        <div class="b-pared" aria-hidden="true"><span class="b-espejo"></span></div>
        <div class="b-poste" aria-hidden="true"><i></i></div>
        ${h.fono('barberias-pagina', 'Página de turnos de una barbería: el cliente elige barbero y reserva', { urgente: true })}
        ${h.aviso('Reserva nueva', 'Sábado 16:30 · Corte y barba con Nico', 'a1')}
        ${h.aviso('Seña de $5.000', 'Bruno ya pagó con Mercado Pago', 'a2')}
      </div>`,
  })}
<div class="b-franja" aria-hidden="true"></div>

<section class="r-osc b-suena">
  <div class="shell b-suena-in">
    <div>
      <h2 class="r-h2">Sábado, 11:40. La máquina en una mano y el celular en la otra.</h2>
      <p class="r-p">El que pregunta el precio lo puede ver en tu página. El que quiere turno lo puede sacar. Y el que no va a venir, por lo menos te dejó la seña.</p>
    </div>
    <div class="b-chats">
      <ul class="b-pila" aria-label="Los mensajes de un sábado sin agenda">
        <li><b>Lucas</b><span>Amigo, tenés algo para hoy?</span><time>11:31</time></li>
        <li><b>+54 9 11 5···</b><span>Hola, precio del corte?</span><time>11:34</time></li>
        <li><b>Santi (12 hs)</b><span>Uh no llego, perdón</span><time>11:38</time></li>
        <li><b>Barbería, el grupo</b><span>Fede: quién tenía a las 12??</span><time>11:39</time></li>
        <li><b>Lucas</b><span>??</span><time>11:40</time></li>
      </ul>
      <div class="b-calma">
        <p>El mismo sábado, con Ventra</p>
        ${h.aviso('3 reservas nuevas para hoy', '12:30 Lucas con Fede · 15:00 Bruno con Tomi · 18:30 Enzo con Nico')}
        <p class="b-nada">No contestaste ningún mensaje.</p>
      </div>
    </div>
  </div>
</section>

<section id="sabado">
  <div class="shell">
    <div class="r-cab rv"><h2>Mirá cómo se llena el sábado.</h2><p>Cada turno que entra acá, nadie lo tuvo que atender. Cuando quede un lugar libre, tocalo y reservá vos.</p></div>
    <div class="b-tablero" id="tablero">
      <div class="b-agenda">
        <div class="b-cab"><b>Sábado 12</b><span><b class="num" id="tTomados">24</b> de <span class="num" id="tTotal">30</span> turnos</span><i class="b-barra"><i id="tBarra" style="width:80%"></i></i></div>
        <div class="b-grilla-caja"><div class="b-grilla" id="grilla" style="--n:3">
          <span></span>${BARBEROS.map((b) => `<b class="b-nom">${b}</b>`).join('')}
          ${HORAS.map((hr) => `<span class="b-hr num">${hr}:00</span>${BARBEROS.map((b, i) => { const x = LLENO[hr + '-' + i]; return x ? `<span class="b-t on"><b>${x[0]}</b><small>${x[1]}</small></span>` : `<button type="button" class="b-t" data-h="${hr}" data-b="${i}" aria-label="Reservar a las ${hr} con ${b}">Libre</button>`; }).join('')}`).join('\n          ')}
        </div></div>
      </div>
      <div class="b-lado">
        <div class="b-cuantos">
          <p>¿Cuántos barberos son?</p>
          <div class="r-mm"><button type="button" id="menos" aria-label="Uno menos">−</button><output id="cuantos" aria-live="polite">3</output><button type="button" id="mas" aria-label="Uno más">+</button></div>
          <p class="b-precio"><b>$9.900</b> por mes</p>
          <p class="b-igual" id="igual" aria-live="polite">Lo mismo que si fueras uno solo.</p>
        </div>
        <div class="b-feed">
          <p>Lo que va pasando</p>
          <ul id="feed">
            <li><b>Kevin</b> reservó 17:00 con Fede<small>Viernes, 23:48</small></li>
            <li><b>Agus</b> reservó 16:00 con Tomi<small>Viernes, 23:12</small></li>
            <li><b>Seba</b> dejó la seña de $5.000<small>Viernes, 22:40</small></li>
          </ul>
          <button type="button" class="btn btn-ghost btn-sm" id="cancela">¿Y si alguien cancela?</button>
        </div>
      </div>
    </div>
    ${h.tras('Cargás tus horarios y en un rato tenés la página andando.')}
  </div>
</section>

<section class="b-linea">
  <div class="shell">
    <div class="r-cab rv"><h2>Un turno, de punta a punta.</h2><p>Desde que se le ocurre cortarse el pelo hasta que vuelve.</p></div>
    <ol class="b-hitos">
      ${hito('23:48', 'Jueves', 'Reserva desde la cama.', 'Entra por el link de tu Instagram, ve los precios y elige con quién y a qué hora. No tiene que bajar ninguna app.', '<div class="b-ig"><span class="b-ig-f">BN</span><div><b>barberia.navaja</b><p>Cortes, degradé y barba<br>Quilmes</p><u>ventra.store/barberia-navaja</u></div></div>')}
      ${hito('23:49', 'Un minuto después', 'Deja la seña.', 'Con Mercado Pago y directo a tu cuenta. El que paga algo, viene.', '<div class="b-comp"><span>Seña del turno</span><b class="num">$5.000</b><p>Corte y barba · sábado 16:30</p><i>Pagado</i></div>')}
      ${hito('18:00', 'Viernes', 'Le llega el recordatorio.', 'Por email sale solo. Por WhatsApp lo mandás con un toque, o sale solo con Agenda Pro.', '<div class="b-wa"><p>Hola <b>Bruno</b>, te recordamos tu turno en <b>Barbería Navaja</b>: corte y barba con Nico, mañana 16:30.</p><span>Confirmo</span><span>Necesito cambiarlo</span></div>')}
      ${hito('15:20', 'Sábado', 'Uno cancela y no te quedás con el sillón vacío.', 'El horario se libera y Ventra le avisa por email al que se había anotado en la lista de espera.', '<div class="b-esp"><p class="x"><s class="num">16:00</s> Santi canceló</p><p class="v"><b class="num">16:00</b> Mirko, de la lista de espera</p></div>')}
      ${hito('20:10', 'Cerrás', 'Sabés cuánto le toca a cada uno.', 'A comisión o con alquiler de sillón: Ventra suma los cortes y te arma la liquidación. Sin cuaderno y sin discutir.', '<table class="b-liq num"><tbody><tr><td>Tomi<small>9 turnos · 50 %</small></td><td>$84.500</td></tr><tr><td>Nico<small>8 turnos · 50 %</small></td><td>$76.000</td></tr><tr><td>Fede<small>alquila el sillón</small></td><td>paga él</td></tr></tbody></table>')}
      ${hito('21 días', 'Después', 'Te toca volver.', 'Ventra sabe quién no viene hace tres semanas. Le mandás el aviso con el link y la rueda arranca de nuevo.', '<div class="b-wa"><p>¡Hola Bruno! Ya pasaron tres semanas de tu último corte. ¿Te guardo un lugar?</p><u>ventra.store/barberia-navaja</u></div>')}
    </ol>
  </div>
</section>

<section class="b-cuenta">
  <div class="shell">
    <div class="r-cab rv"><h2>¿Cuánto te cuestan los que no vienen?</h2></div>
    <div class="r-calc rv">
      <div>${h.campo('faltas', 'Los que fallan por semana', 0, 20, 1, 4)}${h.campo('corte', 'Lo que cobrás el corte', 5000, 40000, 1000, 18000)}${h.campo('sena', 'La seña que pedirías', 0, 15000, 500, 5000)}</div>
      <div class="r-res" aria-live="polite"><small>Se te van por mes</small><div class="big" id="pierde">$309.600</div><p>Con la seña, aunque fallen igual, te quedan <b id="queda">$86.000</b>.</p><p>Ventra Agenda cuesta <b>$9.900 por mes</b>.</p></div>
    </div>
    <p class="r-fino">Cuenta aproximada: los que fallan por semana, por 4,3 semanas. Lo que recuperes depende de tu barbería.</p>
  </div>
</section>

<section class="b-equipo">
  <div class="shell b-eq-in">
    <div class="b-eq rv"><div class="b-sillas">${sillon(1)}</div><h3>Si estás solo</h3><ul><li>Todo desde el celular, sin computadora</li><li>Bloqueás el almuerzo, el feriado o las vacaciones en dos toques</li><li>Turno fijo para los de siempre</li><li>Notas y fotos del corte que le hiciste a cada uno</li></ul></div>
    <div class="b-eq rv"><div class="b-sillas">${sillon(3)}</div><h3>Si son varios</h3><ul><li>Cada barbero con su usuario y sus turnos</li><li>Cada uno con su link para su Instagram</li><li>El cliente elige barbero, o el primero que esté libre</li><li>Comisiones y alquiler de sillón ya sacados</li></ul></div>
  </div>
</section>

<section class="b-ver">
  <div class="shell">
    <div class="r-cab rv"><h2>Así se ve de verdad.</h2><p>Son pantallas de Ventra con una barbería de ejemplo.</p></div>
    ${h.caps([['barberias-pagina', 'La página de turnos de una barbería vista desde el celular', 'Tu página', 'Con tu nombre, tus barberos y tus precios.'], ['barberias-horario', 'El cliente elige el día y el horario libre', 'El cliente elige', 'Solo ve los horarios que tenés libres.'], ['agenda-hoy', 'La agenda del día con todos los turnos confirmados', 'Tu día', 'Quién viene, a qué hora y con quién.']])}
  </div>
</section>

<section style="padding-top:0">
  <div class="shell">
    <div class="r-cab rv"><h2>Arrancás esta tarde.</h2></div>
    ${h.pasos([['Primero', 'Elegís “Barbería”', 'Los servicios ya vienen cargados con su duración. Vos ponés los precios.', ['Corte', 'Barba', 'Corte y barba', 'Cejas']], ['Después', 'Sumás a tu equipo', 'Cada uno con sus días y sus horarios. Si estás solo, salteás este paso.'], ['Y listo', 'Pegás el link', 'En la bio de Instagram, en el WhatsApp y en Google. Desde ahí, reservan solos.']])}
  </div>
</section>

${h.precio({
    titulo: 'Con un corte al mes ya está pago.',
    bajada: 'Y no importa cuántos sillones tengas.',
    planes: [
      { id: 'agenda', badge: 'Para la mayoría de las barberías', para: 'La agenda completa para toda la barbería.', trae: ['<b>Todos los barberos incluidos</b>, cada uno con su usuario', 'Página de turnos con tu nombre, abierta las 24 horas', 'Seña o pago con Mercado Pago', 'Confirmación y recordatorio por email, automáticos', 'Recordatorio por WhatsApp con un toque', 'Lista de espera, turnos fijos y “te toca volver”', 'Comisiones y alquiler de sillón'] },
      { id: 'agenda_pro', para: 'Si querés que el WhatsApp salga solo.', trae: ['Todo lo de Ventra Agenda', '<b>200 recordatorios por WhatsApp por mes</b>, automáticos', 'El cliente confirma o pide cambiarlo con un botón', '¿Te quedás corto? 100 más por $7.500'] },
    ],
    alt: '¿Vendés ceras, pomadas o bebidas? <a href="/sistema-de-ventas" style="text-decoration:underline">Ventra Full</a> le suma la caja y el stock.',
  })}

${h.preguntas('Lo que preguntan los barberos.')}

${h.cierre({
    titulo: 'El próximo sábado, que el celular no te corte el corte.',
    bajada: 'Probalo una semana. Si no te sirve, te das de baja y no pagás nada.',
    ventri: 'Vos seguí con la máquina. **Yo anoto el turno.**',
    colega: '¿Conocés a otro barbero?',
    texto: 'Mirá esto para la barbería: los clientes sacan turno solos y dejan la seña',
    vecinos: [['Turnos para peluquerías', '/peluquerias'], ['Agenda para otros negocios', '/turnos'], ['Caja y stock para tu local', '/sistema-de-ventas']],
  })}
`,
};
