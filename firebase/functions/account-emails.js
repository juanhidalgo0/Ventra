// ═══════════════════════════════════════════════════
// Mails a los clientes que pagan (los de quienes no tienen plan y los de gracia están en signup-emails.js).
//
// Al momento (disparados por cambios en Firestore):
//   pago        un cobro acreditado (ventra_accounts/{uid}/payments): comprobante; si es el primero,
//               la bienvenida con los primeros pasos de su plan
//   rechazo     Mercado Pago no pudo cobrar (ventra_accounts/{uid}/payment_issues, lo escribe el webhook)
//   pc          se vinculó una PC (ventra_devices)
//   plan        cambió de plan (ventra_accounts)
//   prueba      empezó la prueba gratis (trialStartedAt): los primeros pasos y cuándo es el primer cobro
//   baja        se dio de baja (status → cancelled): constancia, sin más cobros, hasta cuándo anda
// Una vez por día (10 h):
//   aviso       3 días antes del próximo cobro de Mercado Pago (en la prueba gratis: cuándo termina)
//   arranque    a los 3 días del primer pago, si todavía no usó nada (sin caja sincronizada ni tienda/agenda)
//   volve       a los 30 días de quedar en solo lectura, una sola vez
// El 1° de cada mes:
//   resumen     lo que vendió el mes anterior (caja, turnos, pedidos online)
//
// - Cada mail se manda una sola vez: se "reclama" en ventra_signup_emails/{uid}.once[clave] en una transacción.
// - Los de cobro, seguridad y plan no tienen baja (son del servicio). "arranque" y "volve" respetan la baja
//   de promociones; "resumen" tiene su propia baja.
// - Todos quedan en ventra_email_log y se ven en el admin.
// ═══════════════════════════════════════════════════
const kit = require("./mail-kit");
const { esc, ms, money, longDate, shortDate, hola } = kit;
// Clientes que pagan: su WhatsApp va directo a una persona (no al asistente)
const render = (c) => kit.render({ helpHuman: true, ...c });
const { GRACE_DAYS, PURGE_DAYS } = require("./subscription-rules");

const DAY = 24 * 3600 * 1000;
const COLLECTION = "ventra_signup_emails";
const MAX_TRIES = 3;
const APP = "https://web.ventra.store";
const CUENTA = (campaign) => `https://ventra.store/cuenta.html?${kit.utm("cuenta", campaign)}`;
const isAgenda = (plan) => plan === "agenda" || plan === "agenda_pro";
const pct = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const footerAccount = (a) => `Es un aviso sobre tu cuenta de Ventra (${esc(a.email || "")}).`;

// ─── Plantillas (puras) ───

/** Primeros pasos según el plan, para la bienvenida al pagar. */
function firstSteps(plan) {
  if (isAgenda(plan)) {
    return [
      `<b>1. Cargá tus servicios y horarios.</b> Entrá a <a href="${APP}">web.ventra.store</a> desde la compu o el celular: servicios, duración, precio y quién atiende.`,
      "<b>2. Compartí tu link de turnos</b> en Instagram, WhatsApp o Google, así tus clientes reservan solos.",
      plan === "agenda_pro" ? "<b>3. Listo:</b> el recordatorio por WhatsApp sale solo antes de cada turno (200 por mes incluidos)." : "<b>3. Recordá los turnos</b> por WhatsApp con un toque, desde la agenda.",
    ];
  }
  if (plan === "tienda") {
    return [
      `<b>1. Armá tu tienda.</b> En <a href="${APP}">web.ventra.store</a> cargá el logo, los colores y los productos con fotos y precios.`,
      "<b>2. Compartí el link</b> en tu Instagram y tu WhatsApp. Los pedidos te llegan ordenados al celular.",
      "<b>3. Probá un pedido</b> vos mismo para ver cómo lo recibe el cliente.",
    ];
  }
  return [
    `<b>1. Instalá la caja.</b> Bajala desde <a href="${CUENTA("bienvenida_pago")}">Mi cuenta</a> y vinculá la PC con el código de 8 caracteres que muestra. También podés usarla desde el navegador, en <a href="${APP}">web.ventra.store</a>.`,
    "<b>2. Cargá tus productos.</b> Con el lector de código de barras, desde un Excel, o mandanos la lista por WhatsApp y te ayudamos.",
    "<b>3. Abrí la caja y vendé.</b> Tu tienda online usa el mismo stock y los mismos precios: activala cuando quieras.",
  ];
}

/** Comprobante de un pago; el primero es además la bienvenida. */
function paymentEmail(p, a) {
  const plan = a.planName || "Ventra";
  const rows = [
    ["Plan", plan],
    ["Monto", money(p.amount)],
    ["Fecha", shortDate(p.paidAt)],
    ["Medio", p.manual ? (p.method && p.method !== "manual" ? p.method : "Pago directo") : "Mercado Pago"],
    ...(p.months > 1 ? [["Meses", String(p.months)]] : []),
    ["Tu plan sigue hasta", shortDate(p.newPaidUntil)],
  ];
  const first = !p.previousPaidUntil;
  if (first) {
    return render({
      subject: `¡Ya tenés ${plan}! Tus primeros pasos`,
      preheader: "Recibimos tu pago. Así arrancás hoy mismo.",
      badge: ["Pago recibido", "ok"],
      title: `${hola(a.name)} Ya sos parte de Ventra`,
      paras: ["Recibimos tu pago y tu plan ya está activo. Así arrancás hoy mismo:", ...firstSteps(a.plan)],
      rows,
      cta: isAgenda(a.plan) || a.plan === "tienda" ? ["Entrar a Ventra", APP] : ["Ir a Mi cuenta", CUENTA("bienvenida_pago")],
      help: "¿Querés que te ayudemos a cargar todo? Escribinos por WhatsApp y lo hacemos juntos.",
      footer: `${footerAccount(a)} Guardá este mail como comprobante del pago.`,
    });
  }
  return render({
    subject: `Recibimos tu pago de ${plan}`,
    preheader: `Tu plan sigue hasta el ${longDate(p.newPaidUntil)}.`,
    badge: ["Pago recibido", "ok"],
    title: `${hola(a.name)} Recibimos tu pago`,
    paras: [`Gracias por seguir con Ventra. Tu plan <b>${esc(plan)}</b> sigue activo hasta el <b>${esc(longDate(p.newPaidUntil))}</b>.`],
    rows,
    cta: ["Ver mi cuenta", CUENTA("pago")],
    help: "¿Necesitás factura o tenés alguna duda con el pago? Escribinos por WhatsApp.",
    footer: `${footerAccount(a)} Guardá este mail como comprobante del pago.`,
  });
}

/** ¿El próximo cobro es el primero, al terminar la prueba gratis? */
const trialCharge = (a) => !!a.trialEndsAt && ms(a.trialEndsAt) === ms(a.paidUntil);

/** Dónde se deja la tarjeta durante la prueba sin tarjeta (con el plan ya elegido). */
const TARJETA = (campaign) => `https://ventra.store/empezar?tarjeta=1&${kit.utm("prueba", campaign)}`;

/** Empezó la prueba gratis: primeros pasos y cuándo se cobra. */
function trialStartEmail(a, amount) {
  const plan = a.planName || "Ventra";
  if (a.trialNoCard) return trialNoCardStartEmail(a, amount);
  // Reintentó en Mercado Pago después de un rechazo y MP no volvió a dar la prueba (trialMissing): cobra hoy
  const lost = !!a.trialNotInMp;
  return render({
    subject: `Tu prueba gratis de ${plan} ya empezó`,
    preheader: `Usalo completo hasta el ${longDate(a.trialEndsAt)}.${lost ? "" : " Hoy no te cobramos nada."}`,
    badge: ["Prueba gratis", "ok"],
    title: `${hola(a.name)} Ya podés usar ${plan}`,
    paras: [
      `Tenés <b>${esc(plan)}</b> completo, gratis, hasta el <b>${esc(longDate(a.trialEndsAt))}</b>. ${lost ? "" : "Hoy no te cobramos nada. "}Así arrancás:`,
      ...firstSteps(a.plan),
      lost && amount ? `<b>Importante:</b> como hubo un intento de pago rechazado, Mercado Pago te va a cobrar <b>${esc(money(amount))}</b> hoy y no al terminar la prueba. No perdés los días gratis: el mes que pagás se cuenta desde el <b>${esc(longDate(a.trialEndsAt))}</b>. Si preferís no pagar todavía, escribinos y lo resolvemos.` : amount ? `El <b>${esc(longDate(a.trialEndsAt))}</b> Mercado Pago te cobra <b>${esc(money(amount))}</b> y desde ahí empieza tu primer mes. Si no querés seguir, date de baja antes desde Mi cuenta y no se te cobra nada. Te avisamos unos días antes.` : "",
    ].filter(Boolean),
    rows: [["Plan", plan], ["Gratis hasta", shortDate(a.trialEndsAt)], ...(amount ? [["Después", `${money(amount)} por mes`]] : [])],
    cta: isAgenda(a.plan) || a.plan === "tienda" ? ["Entrar a Ventra", APP] : ["Ir a Mi cuenta", CUENTA("prueba")],
    help: "¿Querés que te ayudemos a cargar todo? Escribinos por WhatsApp y lo hacemos juntos.",
    footer: footerAccount(a),
  });
}

/** Prueba sin tarjeta (trial-no-card.js): entró con Google y ya está usando su Ventra. */
function trialNoCardStartEmail(a, amount) {
  const plan = a.planName || "Ventra";
  return render({
    subject: `Ya estás adentro: ${plan} gratis hasta el ${longDate(a.trialEndsAt)}`,
    preheader: "Sin tarjeta y sin compromiso. Así arrancás.",
    badge: ["Prueba gratis", "ok"],
    title: `${hola(a.name)} Ya podés usar ${plan}`,
    paras: [
      `Tenés <b>${esc(plan)}</b> completo, gratis y sin tarjeta, hasta el <b>${esc(longDate(a.trialEndsAt))}</b>. Así arrancás:`,
      // Full: arranca en el navegador (la PC es opcional, se instala cuando quiera)
      ...(isAgenda(a.plan) || a.plan === "tienda" ? firstSteps(a.plan) : [
        `<b>1. Entrá a tu Ventra</b> en <a href="${APP}">web.ventra.store</a> con tu cuenta de Google, desde la compu o el celular. No hay que instalar nada.`,
        "<b>2. Cargá tus productos.</b> Con el lector de código de barras, desde un Excel, con la foto de la boleta del proveedor, o mandanos la lista por WhatsApp y te los cargamos gratis.",
        "<b>3. Hacé tu primera venta.</b> Si querés, después instalás la caja en la PC del mostrador para vender aunque se corte internet.",
      ]),
      `Si te sirve, unos días antes de que termine te pedimos la tarjeta para seguir${amount ? ` (${esc(money(amount))} por mes)` : ""}. No se cobra nada hasta que termine la prueba, y si no la dejás no pasa nada: Ventra queda en solo lectura con tus datos guardados.`,
    ],
    rows: [["Plan", plan], ["Gratis hasta", shortDate(a.trialEndsAt)], ...(amount ? [["Después", `${money(amount)} por mes`]] : [])],
    cta: ["Entrar a mi Ventra", APP],
    help: "¿Querés que te carguemos los productos? Mandanos tu Excel o una foto de la lista por WhatsApp y lo hacemos gratis.",
    footer: footerAccount(a),
  });
}

/** Prueba sin tarjeta: faltan pocos días, que deje la tarjeta para seguir. */
function trialCardAskEmail(a, amount, nowMs = Date.now()) {
  const plan = a.planName || "Ventra";
  const days = Math.max(1, Math.ceil((ms(a.trialEndsAt) - nowMs) / DAY));
  return render({
    subject: days <= 1 ? `Mañana termina tu prueba de ${plan}` : `Te quedan ${days} días gratis de ${plan}`,
    preheader: "Dejá la tarjeta y seguís sin cortes. No se cobra hasta que termine la prueba.",
    badge: ["Prueba gratis", "info"],
    title: `${hola(a.name)} ¿Seguimos?`,
    paras: [
      `Tu prueba gratis de <b>${esc(plan)}</b> termina el <b>${esc(longDate(a.trialEndsAt))}</b>. Para seguir usándolo sin cortes, dejá la tarjeta: <b>no se cobra nada hasta ese día</b>${amount ? ` y después son ${esc(money(amount))} por mes` : ""}.`,
      "Si no la dejás, Ventra queda en solo lectura: no se pierde nada, tus productos y ventas quedan guardados por si volvés.",
    ],
    rows: [["Plan", plan], ["Gratis hasta", shortDate(a.trialEndsAt)], ...(amount ? [["Después", `${money(amount)} por mes`]] : [])],
    cta: ["Dejar la tarjeta", TARJETA("pedido_tarjeta")],
    help: "¿Te quedó algo por probar o preferís pagar por transferencia? Escribinos por WhatsApp.",
    footer: footerAccount(a),
  });
}

/** Prueba sin tarjeta terminada: quedó en solo lectura. */
function trialEndedEmail(a, amount) {
  const plan = a.planName || "Ventra";
  return render({
    subject: `Terminó tu prueba de ${plan}: tus datos siguen ahí`,
    preheader: "Dejá la tarjeta y seguís donde lo dejaste.",
    badge: ["Prueba terminada", "info"],
    title: `${hola(a.name)} Terminó tu prueba gratis`,
    paras: [
      `Tu prueba de <b>${esc(plan)}</b> terminó y Ventra quedó en solo lectura. Todo lo que cargaste queda guardado ${PURGE_DAYS} días.`,
      `Para volver a vender, dejá la tarjeta${amount ? `: son ${esc(money(amount))} por mes` : ""} y el mes empieza hoy. Lo das de baja cuando quieras, desde Mi cuenta.`,
    ],
    cta: ["Seguir con Ventra", TARJETA("fin_prueba")],
    help: "¿Algo no te convenció? Contanos por WhatsApp: lo leemos todo.",
    footer: footerAccount(a),
  });
}

/** Prueba sin tarjeta que terminó hace ~53 días: en una semana se borran sus datos. */
function purgeWarningEmail(a, amount, purgeMs) {
  const plan = a.planName || "Ventra";
  const when = longDate(new Date(purgeMs));
  return render({
    subject: `Tus datos de ${plan} se borran el ${when}`,
    preheader: "Si dejás la tarjeta antes, seguís con todo lo que cargaste.",
    badge: ["Aviso", "warn"],
    title: `${hola(a.name)} Tus datos se borran en una semana`,
    paras: [
      `Tu prueba de <b>${esc(plan)}</b> terminó hace casi dos meses. Como no seguiste, el <b>${esc(when)}</b> borramos lo que cargaste (productos, ventas y clientes).`,
      `Si querés conservarlo, dejá la tarjeta antes de ese día${amount ? `: son ${esc(money(amount))} por mes` : ""} y seguís donde lo dejaste.`,
    ],
    cta: ["Conservar mis datos", TARJETA("aviso_borrado")],
    help: "Si no lo vas a usar, no tenés que hacer nada.",
    footer: footerAccount(a),
  });
}

/** Dejó la tarjeta durante la prueba sin tarjeta: cuándo es el primer cobro. */
function trialCardAddedEmail(a, amount) {
  const plan = a.planName || "Ventra";
  return render({
    subject: `Listo: seguís con ${plan} después de la prueba`,
    preheader: `El primer cobro es el ${longDate(a.paidUntil)}. Hasta ese día, gratis.`,
    badge: ["Tarjeta cargada", "ok"],
    title: `${hola(a.name)} Tu tarjeta quedó cargada`,
    paras: [
      `Seguís usando <b>${esc(plan)}</b> gratis hasta el <b>${esc(longDate(a.paidUntil))}</b>. Ese día Mercado Pago cobra ${amount ? `<b>${esc(money(amount))}</b>` : "el plan"} y empieza tu primer mes. Te avisamos antes.`,
      "Si cambiás de idea, date de baja antes de esa fecha desde Mi cuenta y no se te cobra nada.",
    ],
    rows: [["Plan", plan], ["Primer cobro", shortDate(a.paidUntil)], ...(amount ? [["Monto", money(amount)]] : [])],
    cta: ["Ver mi cuenta", CUENTA("tarjeta_cargada")],
    footer: footerAccount(a),
  });
}

/** Se dio de baja: constancia. */
function cancelEmail(a) {
  const plan = a.planName || "Ventra";
  const until = ms(a.paidUntil);
  const stillOn = until && until > Date.now();
  const inTrial = trialCharge(a);
  return render({
    subject: `Te diste de baja de ${plan}`,
    preheader: "Mercado Pago no te va a cobrar más.",
    badge: ["Baja confirmada", "info"],
    title: `${hola(a.name)} Listo, te diste de baja`,
    paras: [
      `Cancelamos tu suscripción a <b>${esc(plan)}</b> en Mercado Pago: <b>no te vamos a cobrar más</b>.${inTrial ? " Como estabas en la prueba gratis, no se te cobró nada." : ""}`,
      stillOn ? `Podés seguir usando Ventra hasta el <b>${esc(longDate(a.paidUntil))}</b>. Después queda en solo lectura: tus productos, clientes y ventas quedan guardados por si volvés.` : "Tus productos, clientes y ventas quedan guardados por si volvés.",
      "Si te fuiste por algo que no te funcionó, contanos por WhatsApp: lo leemos todo.",
    ],
    rows: [["Plan", plan], ["Baja", shortDate(a.cancelledAt || Date.now())], ...(stillOn ? [["Funciona hasta", shortDate(a.paidUntil)]] : [])],
    cta: ["Ver mi cuenta", CUENTA("baja")],
    footer: `${footerAccount(a)} Guardá este mail como constancia de la baja.`,
  });
}

/** 3 días antes del cobro automático. */
function preChargeEmail(a, amount) {
  const plan = a.planName || "Ventra";
  if (trialCharge(a)) {
    return render({
      subject: `Tu prueba gratis de ${plan} termina el ${longDate(a.paidUntil)}`,
      preheader: `Ese día empieza tu primer mes: ${money(amount)} con Mercado Pago.`,
      badge: ["Fin de la prueba", "info"],
      title: `${hola(a.name)} Se termina tu prueba gratis`,
      paras: [
        `Tu prueba gratis de <b>${esc(plan)}</b> termina el <b>${esc(longDate(a.paidUntil))}</b>. Ese día Mercado Pago te cobra <b>${esc(money(amount))}</b> y empieza tu primer mes. Si querés seguir, no tenés que hacer nada.`,
        "Si no querés seguir, date de baja antes de esa fecha desde Mi cuenta y no se te cobra nada.",
      ],
      rows: [["Plan", plan], ["Monto", money(amount)], ["Primer cobro", shortDate(a.paidUntil)]],
      cta: ["Ver mi cuenta", CUENTA("aviso_prueba")],
      help: "¿Te quedó algo por probar o no sabés si te conviene? Escribinos por WhatsApp.",
      footer: footerAccount(a),
    });
  }
  return render({
    subject: `El ${longDate(a.paidUntil)} se renueva ${plan}`,
    preheader: `Te cobramos ${money(amount)} con Mercado Pago, como todos los meses.`,
    badge: ["Próximo cobro", "info"],
    title: `${hola(a.name)} Se renueva tu plan`,
    paras: [
      `El <b>${esc(longDate(a.paidUntil))}</b> se renueva <b>${esc(plan)}</b> y Mercado Pago te cobra <b>${esc(money(amount))}</b>, como todos los meses. No tenés que hacer nada.`,
      "Para que no falle, fijate que la tarjeta que usás en Mercado Pago no esté vencida y tenga saldo. Si querés cambiar de plan o darte de baja, lo hacés desde Mi cuenta.",
    ],
    rows: [["Plan", plan], ["Monto", money(amount)], ["Fecha", shortDate(a.paidUntil)]],
    cta: ["Ver mi cuenta", CUENTA("aviso_cobro")],
    footer: footerAccount(a),
  });
}

/** Mercado Pago pausó el débito (varios rechazos, o lo pausó el cliente): ya no cobra solo. */
function debitPausedEmail(issue, a, nowMs = Date.now()) {
  const plan = a.planName || "Ventra";
  const due = ms(a.paidUntil) <= nowMs;
  return render({
    subject: `Mercado Pago pausó el débito de ${plan}`,
    preheader: "Ya no se va a cobrar solo: dejalo al día en un minuto.",
    badge: ["Débito pausado", "danger"],
    title: `${hola(a.name)} Tu débito automático quedó pausado`,
    paras: [
      `Mercado Pago pausó el débito de <b>${esc(plan)}</b>${issue.amount ? ` (${esc(money(issue.amount))})` : ""}. Suele pasar después de varios intentos sin poder cobrar. <b>Aunque ahora tengas plata en la cuenta, no lo va a intentar de nuevo.</b>`,
      due
        ? "Entrá a Mi cuenta y tocá <b>Pagar este mes ahora</b>: podés usar el dinero de tu cuenta de Mercado Pago u otra tarjeta. Después reactivás el débito ahí mismo, con un botón."
        : `Tu plan está pago hasta el <b>${esc(longDate(a.paidUntil))}</b>. Para que el próximo mes se cobre solo, entrá a Mi cuenta y tocá <b>Reactivar el débito</b>.`,
    ],
    cta: [due ? "Pagar este mes ahora" : "Reactivar el débito", CUENTA("pausado") + "&pagar=1"],
    help: "¿Preferís pagar por transferencia? Escribinos por WhatsApp.",
    footer: footerAccount(a),
  });
}

/** Mercado Pago no pudo cobrar. */
function paymentFailedEmail(issue, a) {
  const plan = a.planName || "Ventra";
  return render({
    subject: `No pudimos cobrar ${plan}: revisá tu tarjeta`,
    preheader: "Actualizá el medio de pago para que Ventra no se corte.",
    badge: ["Pago rechazado", "danger"],
    title: `${hola(a.name)} No pudimos cobrar tu plan`,
    paras: [
      // high_risk: lo frena el control antifraude de Mercado Pago, no el banco ni la falta de saldo
      /high_risk/.test(String(issue.detail || ""))
        ? `Mercado Pago intentó cobrar <b>${esc(plan)}</b>${issue.amount ? ` (${esc(money(issue.amount))})` : ""} con tu tarjeta y su control de seguridad lo rechazó. No es falta de saldo: a veces Mercado Pago frena cobros con tarjeta por precaución.`
        : `Mercado Pago intentó cobrar <b>${esc(plan)}</b>${issue.amount ? ` (${esc(money(issue.amount))})` : ""} y el pago fue rechazado. Suele pasar con una tarjeta vencida, sin saldo o con un límite.`,
      "<b>Lo más rápido:</b> tocá <b>Pagar este mes ahora</b> y pagalo en Mercado Pago con el dinero de tu cuenta u otra tarjeta. Si después Mercado Pago logra cobrar la tarjeta, ese cobro se te devuelve solo: no pagás dos veces.",
      "<b>Para los meses que vienen:</b> en la app de Mercado Pago entrá a <b>Suscripciones</b>, elegí Ventra y cambiá el medio de pago (otra tarjeta o <b>Dinero disponible</b>).",
      "Mientras tanto Ventra sigue funcionando normal.",
    ],
    cta: ["Pagar este mes ahora", CUENTA("rechazo") + "&pagar=1"],
    help: "¿Preferís pagar por transferencia? Escribinos por WhatsApp.",
    footer: footerAccount(a),
  });
}

/** 30 días después de quedar en solo lectura. */
function winbackEmail(a, { unsubUrl } = {}) {
  const baja = unsubUrl || "#";
  return render({
    subject: "Tus datos siguen en Ventra (y hay cosas nuevas)",
    preheader: "Volvé cuando quieras: todo está como lo dejaste.",
    title: `${hola(a.name)} Tu Ventra te está esperando`,
    paras: [
      "Hace un mes que tu cuenta quedó en solo lectura. Tus productos, clientes y ventas siguen guardados tal cual: si volvés, arrancás donde lo dejaste.",
      "Desde entonces sumamos cosas que ahorran horas:<br>• <b>Boletas con una foto:</b> sacale una foto a la boleta del proveedor y se carga el stock y los costos.<br>• <b>Ventra por WhatsApp:</b> preguntale cuánto vendiste o cambiale un precio con un audio.<br>• <b>Aumentos en un toque:</b> subí los precios por grupos, con deshacer.",
    ],
    cta: ["Volver a Ventra", CUENTA("volve")],
    help: "¿Algo no te convenció? Contanos por WhatsApp: lo leemos todo.",
    footer: `${footerAccount(a)}<br>¿No querés recibir más novedades? <a href="${esc(baja)}" style="color:#8A958F">Darme de baja</a>.`,
    footerText: `Es un aviso sobre tu cuenta de Ventra (${a.email || ""}).\nDarme de baja: ${baja}`,
  });
}

/** A los 3 días de pagar, si todavía no arrancó. */
function nudgeEmail(a, { unsubUrl } = {}) {
  const baja = unsubUrl || "#";
  return render({
    subject: "¿Te ayudamos a arrancar con Ventra?",
    preheader: "En 15 minutos por WhatsApp lo dejamos andando.",
    title: `${hola(a.name)} ¿Arrancamos juntos?`,
    paras: [
      `Vimos que todavía no empezaste a usar <b>${esc(a.planName || "Ventra")}</b>. Es normal: lo que más cuesta es el primer paso.`,
      "Te proponemos algo: escribinos por WhatsApp y en 15 minutos lo dejamos andando con vos. Si tenés tus productos en un Excel o en una lista, mandala y los cargamos.",
      ...firstSteps(a.plan).slice(0, 1),
    ],
    cta: ["Quiero que me ayuden", `https://wa.me/${kit.WA_NUMBER}?text=${encodeURIComponent("Quiero hablar con una persona de Ventra: necesito ayuda para arrancar")}`],
    footer: `${footerAccount(a)}<br>¿No querés recibir más estos mails? <a href="${esc(baja)}" style="color:#8A958F">Darme de baja</a>.`,
    footerText: `Es un aviso sobre tu cuenta de Ventra (${a.email || ""}).\nDarme de baja: ${baja}`,
  });
}

/** Se vinculó una PC a la cuenta. */
function deviceEmail(d, a) {
  return render({
    subject: `Se vinculó una PC a tu cuenta de Ventra: ${d.name || "PC"}`,
    preheader: "Si fuiste vos, no hace falta que hagas nada.",
    badge: ["Seguridad", "info"],
    title: "Se vinculó una PC a tu cuenta",
    paras: [
      `${hola(a.name)} La PC <b>${esc(d.name || "sin nombre")}</b> quedó vinculada a tu cuenta de Ventra el ${esc(longDate(d.linkedAt))}.`,
      "<b>Si fuiste vos (o alguien de tu equipo), no hace falta que hagas nada.</b>",
      "Si no la reconocés, entrá a Mi cuenta y desvinculala, y escribinos por WhatsApp así lo revisamos.",
    ],
    rows: [["PC", d.name || "Sin nombre"], ["Fecha", shortDate(d.linkedAt)]],
    cta: ["Ver mis PCs", CUENTA("pc")],
    footer: footerAccount(a),
  });
}

/** Cambio de plan confirmado. */
function planChangeEmail(before, a, newAmount) {
  return render({
    subject: `Cambiaste a ${a.planName}`,
    preheader: "El plan nuevo ya está activo.",
    badge: ["Cambio de plan", "ok"],
    title: `${hola(a.name)} Ya tenés ${a.planName}`,
    paras: [
      `Cambiaste de <b>${esc(before.planName || "tu plan anterior")}</b> a <b>${esc(a.planName)}</b>. El plan nuevo ya está activo y tus productos, clientes y turnos siguen igual.`,
      newAmount ? `Desde el próximo cobro${a.paidUntil ? `, el ${esc(longDate(a.paidUntil))},` : ""} Mercado Pago te cobra <b>${esc(money(newAmount))}</b> por mes.` : "",
    ].filter(Boolean),
    cta: ["Ver mi cuenta", CUENTA("plan")],
    help: "¿No fuiste vos o tenés dudas? Escribinos por WhatsApp.",
    footer: footerAccount(a),
  });
}

/** Resumen del mes. s = { month: "AAAA-MM", sales: {total,count,prevTotal}, top: [nombres], bookings, orders: {count,total} } */
function summaryEmail(s, a, { unsubUrl } = {}) {
  const baja = unsubUrl || "#";
  const monthName = MONTHS[+s.month.slice(5, 7) - 1];
  const rows = [];
  const sales = s.sales || {};
  if (sales.count) {
    const p = pct(sales.total, sales.prevTotal);
    rows.push(["Ventas en el local", money(sales.total)], ["Cantidad de ventas", Number(sales.count).toLocaleString("es-AR")], ["Ticket promedio", money(sales.total / sales.count)]);
    if (p !== null) rows.push(["Contra el mes anterior", `${p >= 0 ? "+" : ""}${p}%`]);
  }
  if (s.orders && s.orders.count) rows.push(["Pedidos online", `${s.orders.count}${s.orders.total ? ` · ${money(s.orders.total)}` : ""}`]);
  if (s.bookings) rows.push(["Turnos atendidos", String(s.bookings)]);
  const head = sales.count
    ? `En ${monthName} vendiste <b>${esc(money(sales.total))}</b> en el local${pct(sales.total, sales.prevTotal) !== null ? `, un <b>${pct(sales.total, sales.prevTotal) >= 0 ? "+" : ""}${pct(sales.total, sales.prevTotal)}%</b> contra el mes anterior` : ""}.`
    : `Así te fue en ${monthName}.`;
  return render({
    subject: `Tu ${monthName} en Ventra${sales.count ? `: ${money(sales.total)} vendidos` : ""}`,
    preheader: "El resumen de tu negocio del mes pasado.",
    badge: [`Resumen de ${monthName}`, "info"],
    title: `${hola(a.name)} Así te fue en ${monthName}`,
    paras: [head, ...(s.top && s.top.length ? [`<b>Lo más vendido:</b> ${s.top.slice(0, 3).map(esc).join(", ")}.`] : [])],
    rows,
    cta: ["Ver el detalle", APP],
    footer: `Te mandamos este resumen el primer día de cada mes (${esc(a.email || "")}).<br>¿No lo querés recibir más? <a href="${esc(baja)}" style="color:#8A958F">Darme de baja del resumen</a>.`,
    footerText: `Te mandamos este resumen el primer día de cada mes (${a.email || ""}).\nDarme de baja del resumen: ${baja}`,
  });
}

// ─── Envío una sola vez ───

/**
 * Manda un mail una sola vez por clave. build() → { subject, html, text } o null para no mandar.
 * deps: { apiKey, admin, send?, now?, logger?, unsubUrl? }. Devuelve "sent" | "skip" | "failed" | "setup".
 */
async function sendOnce(db, deps, { uid, to, kind, step, key, build, list }) {
  const { admin, apiKey } = deps;
  const send = deps.send || kit.sendEmail;
  const now = deps.now || Date.now();
  if (!kit.keyOk(apiKey) || !to) return "skip";
  const ref = db.collection(COLLECTION).doc(uid);
  const claimed = await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    const st = cur.exists ? cur.data() : {};
    if (list === "promo" && st.unsubscribed) return false;
    if (list === "resumen" && st.unsubscribedSummary) return false;
    const o = (st.once && st.once[key]) || {};
    if (o.sent || (o.tries || 0) >= MAX_TRIES) return false;
    if (o.sending && now - ms(o.sending) < 10 * 60 * 1000) return false;
    tx.set(ref, { once: { [key]: { sending: admin.firestore.Timestamp.fromMillis(now) } } }, { merge: true });
    return true;
  });
  if (!claimed) return "skip";
  const msg = build();
  if (!msg) { await ref.set({ once: { [key]: { sending: admin.firestore.FieldValue.delete() } } }, { merge: true }); return "skip"; }
  try {
    const headers = deps.unsubUrl ? { "List-Unsubscribe": `<${deps.unsubUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined;
    const data = await send(apiKey, { from: kit.FROM, to: [String(to).toLowerCase()], subject: msg.subject, html: msg.html, text: msg.text, ...(headers ? { headers } : {}), tags: [{ name: "kind", value: kind }, { name: "step", value: step }] });
    await ref.set({ once: { [key]: { sent: admin.firestore.Timestamp.fromMillis(now), sending: admin.firestore.FieldValue.delete(), id: data.id || null } } }, { merge: true });
    await kit.logSend(db, admin, now, { kind, step, uid, to, ok: true, id: data.id, msg });
    return "sent";
  } catch (err) {
    const setup = kit.isSetupError(err);
    const fatal = !setup && err.status && err.status < 500 && err.status !== 429;
    await ref.set({ once: { [key]: { sending: admin.firestore.FieldValue.delete(), ...(setup ? {} : { tries: admin.firestore.FieldValue.increment(fatal ? MAX_TRIES : 1) }), error: String(err.message).slice(0, 200) } } }, { merge: true }).catch(() => {});
    await kit.logSend(db, admin, now, { kind, step, uid, to, ok: false, error: err.message, msg });
    if (deps.logger) deps.logger.warn(`Mail ${kind}/${step} a ${uid}: ${err.message}`);
    return setup ? "setup" : "failed";
  }
}

const accountOf = async (db, uid) => {
  const s = await db.collection("ventra_accounts").doc(uid).get();
  return s.exists ? { uid, ...s.data() } : null;
};
const excluded = (deps, a) => (deps.exclude || []).map((e) => String(e).toLowerCase()).includes(String(a.email || "").toLowerCase());

// ─── Disparados por Firestore ───

/** Nuevo cobro acreditado. */
async function onPayment(db, deps, { uid, paymentId, payment }) {
  const a = await accountOf(db, uid);
  if (!a || !a.email || excluded(deps, a)) return "skip";
  const first = !payment.previousPaidUntil;
  const r = await sendOnce(db, deps, { uid, to: a.email, kind: "cuenta", step: first ? "bienvenida_pago" : "pago", key: `pago_${paymentId}`, build: () => paymentEmail(payment, a) });
  if (first && r === "sent") await db.collection(COLLECTION).doc(uid).set({ firstPaidAt: deps.admin.firestore.Timestamp.fromMillis(ms(payment.paidAt) || deps.now || Date.now()) }, { merge: true });
  return r;
}

/** Cobro rechazado por Mercado Pago. */
async function onPaymentIssue(db, deps, { uid, issueId, issue }) {
  const a = await accountOf(db, uid);
  if (!a || !a.email || excluded(deps, a)) return "skip";
  return sendOnce(db, deps, { uid, to: a.email, kind: "cobro", step: issue.status === "paused" ? "pausado" : "rechazo", key: `rechazo_${issueId}`, build: () => (issue.status === "paused" ? debitPausedEmail : paymentFailedEmail)(issue, a) });
}

/** Se vinculó (o se volvió a vincular) una PC. */
async function onDevice(db, deps, { deviceId, before, after }) {
  if (!after || !after.uid || !after.linkedAt) return "skip";
  if (before && before.uid === after.uid && ms(before.linkedAt) === ms(after.linkedAt)) return "skip";
  const a = await accountOf(db, after.uid);
  if (!a || !a.email || excluded(deps, a)) return "skip";
  return sendOnce(db, deps, { uid: after.uid, to: a.email, kind: "seguridad", step: "pc", key: `pc_${deviceId}_${ms(after.linkedAt)}`, build: () => deviceEmail(after, a) });
}

/** Cambios de la cuenta: empezó la prueba, se dio de baja o cambió de plan. */
async function onAccountUpdate(db, deps, { uid, before, after }) {
  if (!before || !after) return "skip";
  const amount = deps.plans && deps.plans[after.plan] ? deps.plans[after.plan].amount : null;
  if (!before.trialStartedAt && after.trialStartedAt && after.trialEndsAt) {
    if (!after.email || excluded(deps, after)) return "skip";
    return sendOnce(db, deps, { uid, to: after.email, kind: "cuenta", step: "prueba", key: `prueba_${ms(after.trialEndsAt)}`, build: () => trialStartEmail({ uid, ...after }, amount) });
  }
  // Prueba sin tarjeta: Mercado Pago confirmó la tarjeta y el primer cobro es al terminar la prueba
  if (before.trialNoCard && !after.trialNoCard && after.trialCardAt && after.paidUntil) {
    if (!after.email || excluded(deps, after)) return "skip";
    return sendOnce(db, deps, { uid, to: after.email, kind: "cuenta", step: "tarjeta_cargada", key: `tarjeta_cargada_${ms(after.paidUntil)}`, build: () => trialCardAddedEmail({ uid, ...after }, amount) });
  }
  if (before.status !== "cancelled" && after.status === "cancelled" && after.cancelledAt) {
    if (!after.email || excluded(deps, after)) return "skip";
    return sendOnce(db, deps, { uid, to: after.email, kind: "cuenta", step: "baja", key: `baja_${ms(after.cancelledAt) || after.mpPreapprovalId}`, build: () => cancelEmail({ uid, ...after }) });
  }
  return onPlanChange(db, deps, { uid, before, after, amount });
}

/** Cambio de plan de una cuenta que ya pagaba (no el alta). */
async function onPlanChange(db, deps, { uid, before, after, amount }) {
  if (!before.plan || !after.plan || before.plan === after.plan) return "skip";
  if (!before.paidUntil || !after.email || excluded(deps, after)) return "skip";
  const day = new Date((deps.now || Date.now()) - 3 * 3600e3).toISOString().slice(0, 10);
  return sendOnce(db, deps, { uid, to: after.email, kind: "cuenta", step: "plan", key: `plan_${after.plan}_${day}`, build: () => planChangeEmail(before, { uid, ...after }, after.mpPreapprovalId ? amount : null) });
}

// ─── Pasada diaria ───

/** ¿Qué toca hoy para esta cuenta? Pura. Devuelve [{ step, key, list? }]. */
function dailySteps(a, state = {}, nowMs = Date.now()) {
  const out = [];
  const until = ms(a.paidUntil);
  // Lo paga otra cuenta de su grupo (store-groups.js): los avisos le llegan a esa
  if (!until || a.coveredBy) return out;
  const key = new Date(until - 3 * 3600e3).toISOString().slice(0, 10);
  // Aviso de cobro: suscripción de Mercado Pago andando y el vencimiento entre 2 y 3 días
  const left = until - nowMs;
  // Prueba sin tarjeta: pedido de tarjeta con 3 días o menos (una vez) y aviso al terminar
  if (a.trialNoCard) {
    if (left > 0 && left <= 3 * DAY) out.push({ step: "pedido_tarjeta", key: `pedido_tarjeta_${key}` });
    if (left <= 0 && left > -3 * DAY) out.push({ step: "fin_prueba", key: `fin_prueba_${key}` });
    // Una semana antes de borrar los datos (a los PURGE_DAYS de terminar sin pagar)
    if (left <= -(PURGE_DAYS - 7) * DAY && left > -PURGE_DAYS * DAY) out.push({ step: "aviso_borrado", key: `aviso_borrado_${key}` });
    return out;
  }
  // (trialNotInMp: Mercado Pago ya intenta cobrar desde el alta, no "ese día")
  if (a.mpPreapprovalId && a.status === "active" && !a.trialNotInMp && left > 2 * DAY && left <= 3 * DAY) out.push({ step: "aviso_cobro", key: `aviso_${key}` });
  // Volvé: entre 30 y 37 días de solo lectura, sin haber vuelto a pagar
  const ro = nowMs - (until + GRACE_DAYS * DAY);
  if (ro >= 30 * DAY && ro < 37 * DAY && !state.unsubscribed) out.push({ step: "volve", key: `volve_${key}`, list: "promo" });
  // Arranque: entre 3 y 6 días del primer pago, con el plan vigente
  const first = ms(state.firstPaidAt);
  if (first && nowMs - first >= 3 * DAY && nowMs - first < 6 * DAY && until > nowMs && !state.unsubscribed) out.push({ step: "arranque", key: "arranque", list: "promo" });
  return out;
}

/**
 * Pasada diaria. deps: { apiKey, admin, plans, unsub(uid, list), used(uid, account) → Promise<bool>, now?, exclude?, logger? }
 * Lee las cuentas con paidUntil en una ventana que cubre todo lo que puede tocar.
 */
async function dailyRun(db, deps) {
  const now = deps.now || Date.now();
  if (!kit.keyOk(deps.apiKey)) return { skipped: "sin configurar" };
  const T = deps.admin.firestore.Timestamp;
  const snap = await db.collection("ventra_accounts")
    .where("paidUntil", ">", T.fromMillis(now - (GRACE_DAYS + 37) * DAY))
    .where("paidUntil", "<", T.fromMillis(now + 40 * DAY)).get();
  const accounts = snap.docs.map((d) => ({ uid: d.id, ...d.data() })).filter((a) => a.email && !excluded(deps, a));
  if (!accounts.length) return { sent: 0, failed: 0 };
  const states = {};
  (await db.getAll(...accounts.map((a) => db.collection(COLLECTION).doc(a.uid)))).forEach((s) => { states[s.id] = s.exists ? s.data() : {}; });
  let sent = 0, failed = 0;
  for (const a of accounts) {
    for (const s of dailySteps(a, states[a.uid], now)) {
      if (s.step === "arranque" && (await deps.used(a.uid, a).catch(() => true))) continue;
      const unsubUrl = s.list ? deps.unsub(a.uid, s.list) : undefined;
      const amount = deps.plans && deps.plans[a.plan] ? deps.plans[a.plan].amount : null;
      const build = s.step === "aviso_cobro" ? () => (amount ? preChargeEmail(a, amount) : null)
        : s.step === "pedido_tarjeta" ? () => trialCardAskEmail(a, amount, now)
        : s.step === "fin_prueba" ? () => trialEndedEmail(a, amount)
        : s.step === "aviso_borrado" ? () => purgeWarningEmail(a, amount, ms(a.paidUntil) + PURGE_DAYS * DAY)
        : s.step === "volve" ? () => winbackEmail(a, { unsubUrl }) : () => nudgeEmail(a, { unsubUrl });
      const r = await sendOnce(db, { ...deps, unsubUrl }, { uid: a.uid, to: a.email, kind: s.step === "aviso_cobro" ? "cobro" : "cuenta", step: s.step, key: s.key, build, list: s.list });
      if (r === "sent") sent++;
      if (r === "failed") failed++;
      if (r === "setup") return { sent, failed: failed + 1, skipped: "Resend rechaza" };
    }
  }
  return { sent, failed };
}

// ─── Resumen mensual ───

/** "AAAA-MM" del mes anterior a nowMs (en Argentina) y sus días. Pura. */
function prevMonth(nowMs) {
  const d = new Date(nowMs - 3 * 3600e3);
  const y = d.getUTCMonth() === 0 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
  const m = d.getUTCMonth() === 0 ? 12 : d.getUTCMonth();
  const month = `${y}-${String(m).padStart(2, "0")}`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { month, from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}
const hasActivity = (s) => !!((s.sales && s.sales.count) || (s.orders && s.orders.count) || s.bookings);

/** deps: { apiKey, admin, unsub, stats(uid, account, range) → Promise<s>, now?, exclude?, logger? } */
async function monthlyRun(db, deps) {
  const now = deps.now || Date.now();
  if (!kit.keyOk(deps.apiKey)) return { skipped: "sin configurar" };
  const range = prevMonth(now);
  const snap = await db.collection("ventra_accounts").where("paidUntil", ">", deps.admin.firestore.Timestamp.fromMillis(now - GRACE_DAYS * DAY)).get();
  let sent = 0, failed = 0, quiet = 0;
  for (const doc of snap.docs) {
    const a = { uid: doc.id, ...doc.data() };
    if (!a.email || excluded(deps, a)) continue;
    let s;
    try { s = { month: range.month, ...(await deps.stats(a.uid, a, range)) }; } catch (err) { if (deps.logger) deps.logger.warn(`Resumen ${a.uid}: ${err.message}`); continue; }
    if (!hasActivity(s)) { quiet++; continue; }
    const unsubUrl = deps.unsub(a.uid, "resumen");
    const r = await sendOnce(db, { ...deps, unsubUrl }, { uid: a.uid, to: a.email, kind: "resumen", step: range.month, key: `resumen_${range.month}`, list: "resumen", build: () => summaryEmail(s, a, { unsubUrl }) });
    if (r === "sent") sent++;
    if (r === "failed") failed++;
    if (r === "setup") return { sent, failed: failed + 1, quiet, skipped: "Resend rechaza" };
  }
  return { sent, failed, quiet, month: range.month };
}

module.exports = {
  paymentEmail, preChargeEmail, trialStartEmail, trialNoCardStartEmail, trialCardAskEmail, trialEndedEmail, trialCardAddedEmail, purgeWarningEmail, cancelEmail, paymentFailedEmail, debitPausedEmail, winbackEmail, nudgeEmail, deviceEmail, planChangeEmail, summaryEmail, firstSteps,
  sendOnce, onPayment, onPaymentIssue, onDevice, onAccountUpdate, dailySteps, dailyRun, prevMonth, monthlyRun, hasActivity,
};
