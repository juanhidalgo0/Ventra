/**
 * Agenda de canchas y de lavaderos: cuentas puras (sin base de datos).
 *  - agenda.rates: precio según el día y la hora [{ id, name, days: [0..6], from, to, mode: 'percent'|'amount', value, serviceIds? }]
 *    (gana la primera que coincide; 'value' puede ser negativo: promo). Con "hasta" menor que "desde" sigue después de medianoche.
 *  - agenda.sizes: [{ id, name }] y service.sizes: { [id]: { price, durationMin, off? } }: precio y tiempo por vehículo.
 *  - agenda.extras: [{ id, name, price, durationMin, serviceIds?, active? }]: lo que se suma a un turno (cera, paletas).
 *  - staff.uses: [ids]: una cancha grande armada juntando otras. Ocupada la grande, se ocupan las chicas, y al revés.
 *  - kind 'deportes': un horario que cierra después de las 00 se reserva también a la madrugada (con la fecha del día siguiente).
 *
 * Repetida en firebase/tienda/index.html y en apps/frontend/src/services/agendaRubro.ts: si se cambia acá, cambiarla allá.
 * Prueba: node firebase/test/agenda-rubro.test.cjs (compara las tres).
 */
const toMin = (hhmm) => { const p = String(hhmm || "0:0").split(":"); return (+p[0]) * 60 + (+p[1] || 0); };
const weekday = (dateKey) => new Date(`${dateKey}T12:00:00Z`).getUTCDay();

/** Horas de la madrugada que corresponden al día anterior (viernes de 18 a 2: el sábado de 0 a 2) */
function spillRanges(agenda, staff, wd) {
  if (!agenda || agenda.kind !== "deportes") return [];
  const h = (staff.hours || [])[(wd + 6) % 7];
  if (!h || !h.open) return [];
  const r = h.ranges && h.ranges.length ? h.ranges : [{ from: h.from, to: h.to }];
  return r.filter((x) => x && x.from && x.to && toMin(x.to) > 0 && toMin(x.to) <= Math.min(360, toMin(x.from))).map((x) => ({ s: 0, e: toMin(x.to) }));
}
/** El día de la semana más la madrugada del anterior, sin pisarse */
function withSpill(agenda, staff, wd, ranges) {
  const out = [];
  for (const x of spillRanges(agenda, staff, wd).concat(ranges).sort((a, b) => a.s - b.s)) {
    const l = out[out.length - 1];
    if (l && x.s <= l.e) l.e = Math.max(l.e, x.e); else out.push({ s: x.s, e: x.e });
  }
  return out;
}

/** Con qué canchas choca una: ella, las que la forman y las que comparten alguna parte */
function clashIds(agenda, staffId) {
  const staff = (agenda && agenda.staff) || [];
  const parts = (s) => [s.id].concat(s.uses || []);
  const me = staff.find((s) => s.id === staffId);
  const mine = me ? parts(me) : [staffId];
  return [staffId].concat(staff.filter((s) => s.id !== staffId && parts(s).some((p) => mine.indexOf(p) >= 0)).map((s) => s.id));
}

function rateFor(agenda, service, dateKey, startMin) {
  if (!dateKey || startMin == null) return null;
  const wd = weekday(dateKey), prev = (wd + 6) % 7;
  return ((agenda && agenda.rates) || []).find((r) => {
    if (!r || !Number(r.value) || (r.serviceIds && r.serviceIds.length && r.serviceIds.indexOf(service.id) < 0)) return false;
    const days = r.days || [], f = toMin(r.from), t = toMin(r.to), night = t <= f;
    return (days.indexOf(wd) >= 0 && startMin >= f && startMin < (night ? 1440 : t)) || (night && days.indexOf(prev) >= 0 && startMin < t);
  }) || null;
}
/** Precio base con la regla del día y la hora. Porcentajes redondeados a $100. Nunca menos de 0; sin precio, sin regla. */
function ratedPrice(price, rate) {
  if (!rate || !(price > 0)) return price;
  const v = rate.mode === "amount" ? price + Number(rate.value) : Math.round(price * (1 + Number(rate.value) / 100) / 100) * 100;
  return Math.max(0, Math.round(v));
}

/** Vehículos que hace un servicio (vacío = no depende del vehículo) */
const sizesOf = (agenda, service) => ((agenda && agenda.sizes) || []).filter((z) => service.sizes && service.sizes[z.id] && !service.sizes[z.id].off);
const extrasOf = (agenda, service) => ((agenda && agenda.extras) || []).filter((x) => x && x.active !== false && x.name && (!x.serviceIds || !x.serviceIds.length || x.serviceIds.indexOf(service.id) >= 0));

/** El servicio tal como se reserva: nombre, minutos y precio ya con el vehículo, los extras y el día y la hora. */
function effService(agenda, service, o) {
  const opt = o || {};
  const sizes = sizesOf(agenda, service), size = sizes.find((z) => z.id === opt.sizeId) || sizes[0] || null;
  const v = size ? service.sizes[size.id] : null;
  const extras = extrasOf(agenda, service).filter((x) => (opt.extraIds || []).indexOf(x.id) >= 0);
  const base = Number(v && v.price != null ? v.price : service.price) || 0;
  const rate = rateFor(agenda, service, opt.dateKey, opt.startMin);
  return Object.assign({}, service, {
    name: (service.name || "") + (size ? " · " + size.name : "") + extras.map((x) => " + " + x.name).join(""),
    durationMin: Math.max(5, (Number(v && v.durationMin) || Number(service.durationMin) || 30) + extras.reduce((s, x) => s + (Number(x.durationMin) || 0), 0)),
    price: ratedPrice(base, rate) + extras.reduce((s, x) => s + (Number(x.price) || 0), 0),
    sizeId: size ? size.id : null, sizeName: size ? size.name : "",
    picked: extras.map((x) => ({ id: x.id, name: x.name, price: Number(x.price) || 0 })),
    rateName: rate && base > 0 ? rate.name || "" : "",
  });
}
/** Precio de un turno al cambiarlo de día u hora: se recalcula solo si valía lo que dice la lista (no si el dueño lo tocó) */
function movedPrice(agenda, service, b, to) {
  const o = { sizeId: b.sizeId, extraIds: (b.extras || []).map((x) => x.id) };
  const before = effService(agenda, service, Object.assign({ dateKey: b.dateKey, startMin: b.startMin }, o)).price;
  return before === (Number(b.price) || 0) ? effService(agenda, service, Object.assign({ dateKey: to.dateKey, startMin: to.startMin }, o)).price : Number(b.price) || 0;
}
/** "con Sofi", "en Cancha 2" o nada (al cliente del lavadero no le importa el box) */
const withWho = (kind, name) => (!name || kind === "lavadero" ? "" : kind === "deportes" ? ` en ${name}` : ` con ${name}`);
/** Patente como la escribe cualquiera: "ab 123 cd" → "AB123CD" */
const plateOf = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);

module.exports = { withSpill, clashIds, rateFor, ratedPrice, sizesOf, extrasOf, effService, movedPrice, withWho, plateOf };
