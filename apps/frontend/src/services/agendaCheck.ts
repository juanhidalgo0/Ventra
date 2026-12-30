import {
  addDays, canDo, clashIds, dayLabel, depositFor, effService, freeStarts, hhmm, isPlaceKind, localNow, occupies, reviewUrlOf, sizesOf,
  staffRanges, stepByService, toMin, weekday, type AgendaConfig, type AgendaService, type Booking, type Membership,
} from './agendaCore';

/**
 * Lista de control de la agenda: busca lo que está mal cargado o quedó a medias, y dice dónde se corrige. Solo mira, no cambia nada.
 * Sin Firebase ni pantalla (prueba: npm run test:agenda-control). Lo que no se pudo consultar (undefined) no se informa.
 */
export type CheckLevel = 'error' | 'aviso' | 'idea';
export type CheckSection = 'servicios' | 'equipo' | 'reservas' | 'avisos' | 'pagina' | 'regalos' | 'agenda';
export interface CheckIssue {
  /** Lleva los datos del problema: si el dueño lo dio por bueno y después cambia algo, vuelve a salir */
  id: string;
  level: CheckLevel;
  title: string;
  detail: string;
  to: CheckSection;
  /** Día a mirar (solo con to: 'agenda') */
  day?: string;
}
export interface CheckInput {
  agenda: AgendaConfig;
  page: { businessName?: string; subdomain?: string; whatsappNumber?: string; address?: string; logoUrl?: string; isPublished?: boolean };
  /** El plan es solo de turnos (la página se publica junto con la agenda) */
  agendaOnly?: boolean;
  /** Turnos y bloqueos desde hoy hasta CHECK_DAYS días */
  bookings?: Booking[];
  mp?: { connected: boolean; needsReconnect?: boolean };
  wa?: { enabled: boolean; overdue?: boolean; amount: number; cap: number; price: number };
  /** Ids del equipo con usuario propio activo */
  access?: string[];
  nowMs?: number;
}
/** Cuántos días para adelante se miran */
export const CHECK_DAYS = 30;

/** Solo los de fecha fija: los que se corren cambian cada año por decreto */
const HOLIDAYS: Record<string, string> = {
  '01-01': 'Año Nuevo', '03-24': 'Día de la Memoria', '04-02': 'Día de Malvinas', '05-01': 'Día del Trabajador', '05-25': '25 de Mayo',
  '06-20': 'Día de la Bandera', '07-09': '9 de Julio', '12-08': 'Inmaculada Concepción', '12-25': 'Navidad',
};
const DAY = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['con', 'para', 'por', 'los', 'las', 'del', 'una'].includes(w));
const names = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}`);
const n1 = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const EMAIL_RE = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]{2,}$/; // igual que ProSettings

export function checkAgenda({ agenda: a, page, agendaOnly, bookings, mp, wa, access, nowMs = Date.now() }: CheckInput): CheckIssue[] {
  const out: CheckIssue[] = [];
  const add = (level: CheckLevel, id: string, to: CheckSection, title: string, detail: string, day?: string) => out.push({ level, id, to, title, detail, ...(day ? { day } : {}) });
  const place = isPlaceKind(a.kind);
  const { dateKey: today, min: nowMin } = localNow(nowMs);
  const services = (a.services || []).filter((s) => s.active !== false);
  const staff = (a.staff || []).filter((p) => p.active !== false);
  const live = new Map(services.map((s) => [s.id, s]));
  const mpOk = mp ? mp.connected && !mp.needsReconnect : undefined;
  /** Todas las formas en que se puede reservar un servicio (en el lavadero, una por vehículo) */
  const forms = (s: AgendaService) => { const z = sizesOf(a, s); return z.length ? z.map((x) => effService(a, s, { sizeId: x.id })) : [effService(a, s)]; };

  // ── Lo básico ──
  if (!services.length) add('error', 'sin-servicios', 'servicios', 'No hay ningún servicio para reservar', 'Cargá al menos uno, con su precio y cuánto dura.');
  if (!staff.length) add('error', 'sin-equipo', 'equipo', place ? 'No hay ningún lugar para reservar' : 'No hay nadie atendiendo', 'Sin eso tu página no puede ofrecer horarios.');
  if (services.length && staff.length) {
    if (!a.enabled) add('error', 'apagada', 'pagina', 'Los turnos online están apagados', 'Tus clientes no pueden reservar. Prendé “Tomar turnos online” cuando estés listo.');
    else if (page.isPublished === false) add('error', 'sin-publicar', 'pagina', agendaOnly ? 'Tu página no está publicada' : 'Tu tienda no está publicada', agendaOnly ? 'Apagá y volvé a prender “Tomar turnos online”, y guardá.' : 'Los turnos se reservan ahí: hasta que publiques la Tienda online, nadie puede sacar uno.');
  }

  // ── Servicios ──
  const seen = new Map<string, string>();
  for (const s of services) {
    const name = s.name.trim() || 'Un servicio', k = plain(s.name), fs = forms(s), prices = fs.map((f) => Number(f.price) || 0);
    if (seen.has(k)) add('aviso', `repetido:${k}`, 'servicios', `“${name}” está cargado dos veces`, 'Al cliente le aparecen los dos y no sabe cuál elegir. Dejá uno solo.');
    seen.set(k, s.id);
    if (prices.some((p) => !(p > 0))) add('error', `sin-precio:${s.id}`, 'servicios', `“${name}” no tiene precio`, fs.length > 1 ? 'Falta el precio de al menos un vehículo.' : 'El cliente lo ve sin precio y el turno entra en $0.');
    else if (Math.min(...prices) < 500) add('aviso', `precio-bajo:${s.id}:${Math.min(...prices)}`, 'servicios', `“${name}” sale ${pesos(Math.min(...prices))}`, '¿Le falta un cero al precio?');
    const doers = staff.filter((p) => canDo(p, s));
    if (staff.length && !doers.length) add('error', `nadie:${s.id}`, 'servicios', `Nadie hace “${name}”`, 'Quienes lo hacían ya no están o no atienden. Elegí quién lo hace, o sacalo de la lista.');
    // Con días de atención cargados, pero en ninguno entra un turno tan largo
    const open = doers.filter((p) => p.hours?.some((h) => staffRanges(h).length));
    if (open.length) {
      const bad = fs.filter((f) => !open.some((p) => [0, 1, 2, 3, 4, 5, 6].some((i) => freeStarts(a, p, f, addDays(today, i), []).length)));
      if (bad.length) add('error', `no-entra:${s.id}:${bad[0].durationMin}`, 'servicios', `“${bad[0].name}” no entra en ningún horario`, `Dura ${bad[0].durationMin} minutos y nadie que lo haga tiene un rato tan largo. Achicá la duración o ampliá el horario.`);
    }
  }
  if (!stepByService(a) && !place) {
    const step = Number(a.slotStepMin) || 30;
    const lose = services.filter((s) => { const d = Number(s.durationMin) || 30; return d % step !== 0 && step - (d % step) >= 15; });
    if (lose.length) add('aviso', `paso:${step}:${lose.map((s) => s.id + s.durationMin).join()}`, 'reservas', 'Te quedan ratos sin usar entre turnos', `Los horarios se ofrecen cada ${step} minutos, pero ${names(lose.slice(0, 3).map((s) => `“${s.name}” dura ${s.durationMin}`))}. En “Horarios que se ofrecen” elegí que vayan según cada servicio.`);
  }
  if (!place) {
    // "Arreglo de barba" y "Corte y barba" con la misma duración: o sobra tiempo en uno o falta en el otro
    const pair = services.flatMap((x) => services.filter((y) => x !== y && x.durationMin === y.durationMin && / y | \+ |\+/.test(plain(y.name)) && !/ y | \+ |\+/.test(plain(x.name))
      && words(x.name).length > 0 && words(y.name).length > words(x.name).length && words(x.name).some((w) => words(y.name.split(/ y |\+/i).pop() || '').includes(w))).map((y) => [x, y] as const))[0];
    if (pair) add('idea', `dura-igual:${pair[0].id}:${pair[1].id}:${pair[0].durationMin}`, 'servicios', `“${pair[0].name}” dura lo mismo que “${pair[1].name}”`, `Los dos están en ${pair[0].durationMin} minutos. Si uno solo lleva menos, bajalo y te entran más turnos.`);
  }

  // ── Equipo ──
  const people = new Set<string>();
  for (const p of staff) {
    const name = p.name.trim() || 'Alguien del equipo', k = plain(p.name);
    if (people.has(k)) add('aviso', `persona-repetida:${k}`, 'equipo', `“${name}” está dos veces en el equipo`, 'El cliente ve dos iguales. Dejá uno, o agregá el apellido.');
    people.add(k);
    const days = (p.hours || []).map((h, d) => ({ d, h, r: staffRanges(h) })).filter((x) => x.r.length);
    if (!days.length) { add('error', `sin-dias:${p.id}`, 'equipo', `${name} no tiene ningún día de atención`, 'Aparece en tu página, pero nadie puede reservarle. Cargale los horarios, o desmarcá que atiende.'); continue; }
    if (services.length && !services.some((s) => canDo(p, s))) add('error', `sin-hacer:${p.id}`, 'servicios', `${name} no tiene servicios asignados`, 'Ningún servicio lo incluye, así que nadie puede reservarle.');
    if (a.kind !== 'deportes') {
      const back = days.find(({ h }) => (h.ranges?.length ? h.ranges : [{ from: h.from, to: h.to }]).some((r) => r.from && r.to && toMin(r.to) !== 0 && toMin(r.to) <= toMin(r.from)));
      if (back) add('error', `al-reves:${p.id}:${back.d}`, 'equipo', `El horario de ${name} del ${DAY[back.d]} está al revés`, 'La hora de cierre es anterior a la de apertura, y así ofrece turnos hasta la medianoche.');
      const early = days.find(({ r }) => r[0].s < 300);
      if (early && !back) add('aviso', `madrugada:${p.id}:${early.d}:${early.r[0].s}`, 'equipo', `${name} atiende desde las ${hhmm(early.r[0].s)} el ${DAY[early.d]}`, '¿Es así, o quisiste poner la tarde?');
    }
  }
  if (!place && staff.length) {
    const long = staff.filter((p) => (p.hours || []).some((h) => staffRanges(h).some((r) => r.e - r.s >= 600)));
    if (long.length) add('aviso', `de-corrido:${long.map((p) => p.id).join()}`, 'equipo', long.length === 1 ? `${long[0].name} atiende 10 horas o más sin corte` : `${names(long.map((p) => p.name))} atienden 10 horas o más sin corte`, 'Si paran a comer, agregá el corte: si no, alguien les puede reservar en ese rato.');
    const noPic = staff.filter((p) => !p.photoUrl);
    if (noPic.length && noPic.length < staff.length) add('aviso', `sin-foto:${noPic.map((p) => p.id).join()}`, 'equipo', `Falta la foto de ${names(noPic.map((p) => p.name))}`, 'El resto del equipo la tiene: en tu página se nota la diferencia.');
    else if (noPic.length) add('idea', 'sin-fotos', 'equipo', staff.length === 1 ? 'Poné tu foto' : 'Poné las fotos del equipo', 'El cliente elige con más confianza cuando ve quién lo atiende.');
    if (access && staff.length > 1) {
      const out2 = staff.filter((p) => !access.includes(p.id));
      // Si falta uno solo, suele ser el dueño, que entra con su cuenta
      if (out2.length > 1) add('idea', `sin-acceso:${out2.map((p) => p.id).join()}`, 'equipo', `${names(out2.map((p) => p.name))} no tienen usuario propio`, 'Con su usuario, cada uno ve sus turnos desde su celular. Si uno sos vos, no te hace falta.');
    }
  }

  // ── Gift cards y abonos ──
  const items: [Membership, 'gift' | 'member'][] = [...(a.gifts?.enabled ? a.gifts.items || [] : []).map((x) => [x, 'gift'] as [Membership, 'gift']), ...(a.memberships || []).map((x) => [x, 'member'] as [Membership, 'member'])].filter(([x]) => x.active !== false);
  for (const [it, kind] of items) {
    const name = it.name?.trim() || (kind === 'gift' ? 'Una gift card' : 'Un abono'), inc = it.includes || [], price = Number(it.price) || 0;
    if (!inc.length || inc.some((i) => !live.has(i.serviceId))) { add('error', `vale-roto:${it.id}`, 'regalos', `“${name}” incluye un servicio que ya no está`, 'Quien lo compre no lo va a poder usar. Editalo y elegí los servicios de nuevo.'); continue; }
    if (!(price > 0)) { add('error', `vale-sin-precio:${it.id}`, 'regalos', `“${name}” no tiene precio`, 'Ponele el precio antes de ofrecerlo.'); continue; }
    if (inc.some((i) => sizesOf(a, live.get(i.serviceId)!).length)) continue; // el precio depende del vehículo
    const list = inc.reduce((t, i) => t + (Number(live.get(i.serviceId)!.price) || 0) * (Number(i.qty) || 1), 0);
    if (!list) continue;
    const id = `vale:${it.id}:${price}:${list}`;
    if (price > list) add('error', id, 'regalos', `“${name}” sale más caro que pagar suelto`, `Cuesta ${pesos(price)} y lo que incluye suma ${pesos(list)}.`);
    else if (kind === 'gift' && price < list) add('aviso', id, 'regalos', `“${name}” sale menos que el servicio`, `Cuesta ${pesos(price)} y lo que incluye hoy vale ${pesos(list)}. Si subiste los precios, actualizala. Si es una promo, está bien.`);
    else if (kind === 'member' && price === list) add('aviso', id, 'regalos', `“${name}” no tiene ningún descuento`, `Sale lo mismo que pagar cada visita (${pesos(list)}).`);
    else if (kind === 'member' && price < list * 0.5) add('aviso', id, 'regalos', `“${name}” tiene más de la mitad de descuento`, `Cuesta ${pesos(price)} y lo que incluye vale ${pesos(list)}. Revisá que esté bien.`);
  }
  if (a.gifts?.enabled && a.gifts.online && mpOk === false && items.some(([, k]) => k === 'gift')) add('error', 'vales-sin-mp', 'reservas', 'Las gift cards no se pueden pagar', 'Están para comprar en tu página, pero tu Mercado Pago no está conectado.');

  // ── Señas y reglas ──
  const dep = a.deposit;
  if (dep?.enabled) {
    if (mpOk === false) add('error', 'sena-sin-mp', 'reservas', mp!.connected ? 'Tu Mercado Pago se desconectó' : 'Pedís un pago al reservar sin Mercado Pago', 'Conectalo de nuevo en “Cobro online con Mercado Pago”. Hasta entonces no se puede cobrar.');
    if (dep.mode === 'fixed') {
      const low = services.filter((s) => Number(s.price) > 0 && Number(s.price) <= (Number(dep.value) || 0));
      if (low.length) add('aviso', `sena-alta:${dep.value}:${low.map((s) => s.id + s.price).join()}`, 'reservas', `La seña de ${pesos(Number(dep.value))} cubre el servicio entero`, `Pasa con ${names(low.slice(0, 3).map((s) => `“${s.name}”`))}. Con un porcentaje se acomoda sola a cada precio.`);
    }
    if (services.length && !services.some((s) => depositFor(a, s) > 0)) add('error', 'sena-cero', 'reservas', 'La seña quedó en $0', 'Está prendida, pero no le cobra nada a nadie. Revisá el valor.');
  } else {
    const big = services.filter((s) => (Number(s.durationMin) || 0) >= 120);
    if (big.length && !place) add('idea', `largos-sin-sena:${big.map((s) => s.id).join()}`, 'reservas', 'Tenés turnos largos sin seña', `${names(big.slice(0, 3).map((s) => `“${s.name}”`))} ${big.length === 1 ? 'ocupa' : 'ocupan'} 2 horas o más. Si el cliente falta, perdés todo ese rato.`);
  }
  if (a.noShowRule?.enabled && mpOk === false) add('aviso', 'faltas-sin-mp', 'reservas', 'La seña a los que faltan no se cobra', 'Falta conectar tu Mercado Pago. Mientras tanto, esos turnos quedan “Por confirmar”.');
  const maxDays = Number(a.maxDaysAhead) || 30, notice = Number(a.minNoticeMin) || 0;
  if (notice >= maxDays * 1440) add('error', `anticipacion:${notice}:${maxDays}`, 'reservas', 'Nadie llega a reservar', `Pedís ${Math.round(notice / 1440)} días de anticipación, pero solo se puede reservar hasta ${maxDays} días para adelante.`);
  if (!notice && a.autoConfirm !== false) add('idea', 'sin-anticipacion', 'reservas', 'Te pueden reservar para dentro de un minuto', 'Con 30 minutos o 1 hora de anticipación, ningún turno te agarra desprevenido.');
  if (!a.cancelNoticeMin) add('idea', 'cancelar', 'reservas', 'El cliente puede cancelar hasta la hora del turno', 'Con un límite, por ejemplo 2 horas antes, te queda tiempo para ofrecer ese lugar.');
  const l = a.loyalty;
  if (l?.enabled) {
    if (Array.isArray(l.earn) && !l.earn.some((x) => live.has(x))) add('error', 'tarjeta-suma', 'reservas', 'La tarjeta de turnos no suma con nada', 'Los servicios que sumaban ya no están. Elegí cuáles suman.');
    if (Array.isArray(l.free) && !l.free.some((x) => live.has(x))) add('error', 'tarjeta-premio', 'reservas', 'El premio de la tarjeta no se puede usar', 'Los servicios donde se usaba ya no están. Elegilos de nuevo.');
  }
  for (const r of a.rates || []) {
    const hit = services.filter((s) => (!r.serviceIds?.length || r.serviceIds.includes(s.id)) && forms(s).some((f) => f.price > 0 && (r.mode === 'amount' ? f.price + Number(r.value) <= 0 : Number(r.value) <= -100)));
    if (hit.length) add('error', `tarifa:${r.id}:${r.value}`, 'servicios', `“${r.name || 'Una tarifa'}” deja el precio en $0`, `Pasa con ${names(hit.slice(0, 3).map((s) => `“${s.name}”`))}. Revisá el descuento.`);
  }

  // ── Avisos ──
  if (a.reminders?.enabled && wa) {
    if (!wa.enabled) add('aviso', 'wa-a-medias', 'avisos', 'Los recordatorios por WhatsApp no están saliendo', 'Quedaron marcados, pero falta activarlos: aceptá el precio y elegí un tope por mes. O apagalos.');
    else if (wa.overdue) add('error', 'wa-deuda', 'avisos', 'Los recordatorios por WhatsApp se frenaron', 'Hay un saldo sin pagar. Pagalo y vuelven a salir.');
    else if (wa.amount + wa.price > wa.cap) add('error', `wa-tope:${wa.cap}`, 'avisos', 'Llegaste al tope de WhatsApp de este mes', `Tu tope es ${pesos(wa.cap)}. Subilo, o vuelven a salir el mes que viene.`);
  }
  if (a.emailReminders?.enabled === false && !(a.reminders?.enabled && wa?.enabled !== false)) add('aviso', 'sin-recordatorio', 'avisos', 'Nadie recibe recordatorio de su turno', 'El de email es gratis y ayuda a que no falten. Prendelo.');
  if (a.emails?.booking === false) add('aviso', 'sin-confirmacion', 'avisos', 'El cliente no recibe la confirmación', 'Los avisos del turno por email están apagados: no se entera si se lo cambian o cancelan.');
  if (a.replyEmail && !EMAIL_RE.test(a.replyEmail)) add('error', `responder:${a.replyEmail}`, 'avisos', 'Tu email para las respuestas está mal escrito', `Dice “${a.replyEmail}”.`);
  const review = String(a.reviewUrl || '').trim();
  if (!place && !review) add('idea', 'sin-resenas', 'avisos', 'Falta tu link de reseñas de Google', 'Con el link, Ventra les pide la opinión a tus clientes después del turno, gratis.');
  else if (review && !reviewUrlOf(a)) add('error', `resenas:${review}`, 'avisos', 'El link de reseñas no es de Google', 'Así no se le pide la reseña a nadie. Pegá el que te da “Pedir opiniones”.');
  else if (/\/maps\/search|\/search\?/i.test(review)) add('error', `resenas:${review}`, 'avisos', 'El link de reseñas abre una búsqueda', 'El cliente cae en el mapa y no en las estrellas. Buscá tu negocio en Google, tocá “Pedir opiniones” y pegá ese link.');

  // ── Página ──
  const phone = String(page.whatsappNumber || '').replace(/\D/g, '');
  if (!page.subdomain) add('error', 'sin-link', 'pagina', 'Tu página no tiene link', 'Elegí la dirección para poder compartirla.');
  if (phone.length < 10) add('error', `whatsapp:${phone}`, 'pagina', phone ? 'Tu WhatsApp está incompleto' : 'Falta tu WhatsApp', 'Los clientes no te pueden escribir desde la página. Ponelo con el código de área.');
  if (!page.businessName?.trim() || plain(page.businessName) === 'mi tienda') add('aviso', 'sin-nombre', 'pagina', 'Tu página no tiene el nombre de tu negocio', 'Es lo primero que ve el cliente, y también sale en los emails.');
  if (!page.address?.trim()) add('aviso', 'sin-direccion', 'pagina', 'Falta la dirección', 'El cliente nuevo no sabe a dónde ir.');
  if (!page.logoUrl) add('idea', 'sin-logo', 'pagina', 'Subí tu logo', 'Sale en tu página y en los emails a tus clientes.');

  // ── Calendario: lo que ya está cargado de hoy en adelante ──
  if (bookings) {
    const next = bookings.filter((b) => b.kind === 'booking' && b.dateKey >= today && ['PENDING', 'CONFIRMED', 'AWAITING_PAYMENT'].includes(b.status) && occupies(b) && !(b.dateKey === today && b.endMin <= nowMin));
    const gone = next.filter((b) => b.staffId !== 'ALL' && !staff.some((p) => p.id === b.staffId));
    if (gone.length) add('error', `sin-dueno:${gone.map((b) => b.id).join()}`, 'agenda', `${n1(gone.length, 'turno quedó', 'turnos quedaron')} con alguien que ya no atiende`, `El primero es ${dayLabel(gone[0].dateKey, true).toLowerCase()} a las ${hhmm(gone[0].startMin)} con ${gone[0].staffName || 'alguien que sacaste'}. Pasalo a otra persona o avisale al cliente.`, gone[0].dateKey);
    const clash = next.filter((b, i) => next.some((c, j) => j < i && c.dateKey === b.dateKey && clashIds(a, b.staffId).includes(c.staffId) && b.startMin < c.endMin && c.startMin < b.endMin));
    if (clash.length) add('aviso', `pisados:${clash.map((b) => b.id).join()}`, 'agenda', `${n1(clash.length, 'turno se pisa', 'turnos se pisan')} con otro`, `El primero es ${dayLabel(clash[0].dateKey, true).toLowerCase()} a las ${hhmm(clash[0].startMin)}${clash[0].staffName ? ` con ${clash[0].staffName}` : ''}. Si fue a propósito, está bien.`, clash[0].dateKey);
    const outside = next.filter((b) => { const p = staff.find((x) => x.id === b.staffId); return p && a.kind !== 'deportes' && !staffRanges(p.hours?.[weekday(b.dateKey)]).some((r) => b.startMin >= r.s && b.startMin < r.e); });
    if (outside.length) add('aviso', `fuera:${outside.map((b) => b.id).join()}`, 'agenda', `${n1(outside.length, 'turno está', 'turnos están')} fuera del horario de atención`, `El primero es ${dayLabel(outside[0].dateKey, true).toLowerCase()} a las ${hhmm(outside[0].startMin)} con ${outside[0].staffName}. ¿Cambiaste los horarios después?`, outside[0].dateKey);

    if (a.enabled && services.length) {
      const span = Math.min(14, maxDays);
      const freeOn = (id: string, d: string) => { const p = staff.find((x) => x.id === id)!; return services.some((s) => canDo(p, s) && forms(s).some((f) => freeStarts(a, p, f, d, bookings, d === today ? nowMin + notice : 0).length)); };
      const shut = staff.filter((p) => (p.hours || []).some((h) => staffRanges(h).length) && services.some((s) => canDo(p, s)) && !next.some((b) => b.staffId === p.id)
        && bookings.some((b) => b.status === 'BLOCK' && (b.staffId === p.id || b.staffId === 'ALL')) && !Array.from({ length: span + 1 }, (_, i) => addDays(today, i)).some((d) => freeOn(p.id, d)));
      if (shut.length) add('aviso', `bloqueado:${shut.map((p) => p.id).join()}`, 'agenda', `${names(shut.map((p) => p.name))} no ${shut.length === 1 ? 'tiene' : 'tienen'} lugar en los próximos ${span} días`, 'Está todo bloqueado y sin turnos. Si ya volvió, sacá el bloqueo.');
      for (let i = 0; i <= Math.min(CHECK_DAYS, maxDays); i++) {
        const d = addDays(today, i), h = HOLIDAYS[d.slice(5)];
        const who = h ? staff.filter((p) => freeOn(p.id, d)) : [];
        if (who.length) add('aviso', `feriado:${d}:${who.map((p) => p.id).join()}`, 'agenda', `Se puede reservar en ${h}`, `${i < 2 ? dayLabel(d, true) : `El ${DAY[weekday(d)]} ${+d.slice(8)}/${+d.slice(5, 7)}`} es feriado y ${who.length === staff.length ? 'la agenda está abierta' : `${names(who.map((p) => p.name))} ${who.length === 1 ? 'figura' : 'figuran'} con lugar`}. Si no ${who.length === 1 && staff.length === 1 ? 'abrís' : 'abren'}, bloqueá el día.`, d);
      }
    }
  }

  const order: Record<CheckLevel, number> = { error: 0, aviso: 1, idea: 2 };
  return out.sort((x, y) => order[x.level] - order[y.level]);
}

/** Los que el dueño dio por buenos ("Está bien así"). Un error de verdad no se puede tapar. */
export const readOk = (raw: string | null): string[] => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
export const splitOk = (issues: CheckIssue[], ok: string[]) => ({
  open: issues.filter((i) => i.level === 'error' || !ok.includes(i.id)),
  hidden: issues.filter((i) => i.level !== 'error' && ok.includes(i.id)),
});
