// ═══════════════════════════════════════════════════
// Conecta · lo que la IA sabe sola de cada comercio (sin que el dueño cargue nada).
//
// Junta lo que el comercio ya tiene en Ventra y dice qué usa:
//   - caja: productos con precio de la caja (Neon, promo-images.listProducts)
//   - tienda online: ventra_stores/{storeId} publicada, con su catálogo (catalog/p{i}.items), envíos, pagos y promos
//   - agenda de turnos: ventra_stores/{storeId}.agenda (servicios con precio y duración, profesionales, horarios, seña)
//   - datos del comercio: nombre, rubro, descripción, dirección, horario, WhatsApp e Instagram
//
// Se guarda armado en ventra_conecta/{storeId}.profile = { text, modes, primary, builtAt } (lo arma la tarea de
// cada 5 min cada 6 h, o el dueño con "Actualizar") y la IA lo lee en cada respuesta sin otra lectura.
// Las publicaciones automáticas también lo usan para elegir qué mostrar: servicios si toma turnos, productos de la
// tienda (con link para pedir) o productos de la caja (para pasar por el local).
// ═══════════════════════════════════════════════════
const storeSlugs = require("../store-slugs");
const { CAJA_PLANS } = require("../extras");

const REFRESH_MS = 6 * 3600e3;
const MAX_ITEMS = 80;
const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const str = (v, n = 200) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const pesos = (n) => `$${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;
const yes = (v) => v === true || v === "true" || v === "1" || v === 1 || v == null;

/** Horario de la semana en una línea por día ("lunes: 9:30 a 20:45"). hours = [domingo..sábado]. Pura. */
function hoursText(hours) {
  if (!Array.isArray(hours) || hours.length !== 7) return "";
  const day = (h) => {
    if (!h || !h.open) return "cerrado";
    const r = (h.ranges && h.ranges.length ? h.ranges : [{ from: h.from, to: h.to }]).filter((x) => x && x.from && x.to);
    if (!r.length) return "cerrado";
    if (r.length === 1 && r[0].from === "00:00" && /^23:5/.test(r[0].to)) return "las 24 horas";
    return r.map((x) => `${x.from} a ${x.to}`).join(" y ");
  };
  const lines = [1, 2, 3, 4, 5, 6, 0].map((i) => [DAYS[i], day(hours[i])]);
  if (lines.every((l) => l[1] === lines[0][1])) return `todos los días: ${lines[0][1]}`;
  return lines.map(([d, t]) => `${d}: ${t}`).join("; ");
}

/** Horario de la agenda: por día, el rango más amplio entre los profesionales activos. Pura. */
function agendaHours(staff) {
  const act = (staff || []).filter((s) => s && s.active !== false && Array.isArray(s.hours) && s.hours.length === 7);
  if (!act.length) return "";
  const merged = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const open = act.map((s) => s.hours[i]).filter((h) => h && h.open);
    if (!open.length) return { open: false };
    const rs = open.flatMap((h) => (h.ranges && h.ranges.length ? h.ranges : [{ from: h.from, to: h.to }])).filter((x) => x && x.from && x.to);
    if (!rs.length) return { open: false };
    const from = rs.map((x) => x.from).sort()[0];
    const to = rs.map((x) => x.to).sort().slice(-1)[0];
    return { open: true, ranges: [{ from, to }] };
  });
  return hoursText(merged);
}

/** Qué usa el comercio y cuál manda para Instagram. Pura. */
function modesOf({ store, acc, cajaItems, tiendaItems }) {
  const s = store || {};
  const agenda = !!(s.agenda && s.agenda.enabled && (s.agenda.services || []).some((x) => x && x.active !== false));
  const tienda = !!(s.isPublished && s.subdomain && (tiendaItems || []).length);
  const caja = !!((acc && CAJA_PLANS.has(acc.plan)) || (cajaItems || []).length);
  // Para las publicaciones: los turnos mandan (no vende productos), después la tienda (tiene fotos y link), después la caja
  const primary = agenda ? "agenda" : tienda ? "tienda" : caja ? "caja" : null;
  return { modes: { caja, tienda, agenda }, primary };
}

/**
 * Arma el perfil con los datos ya leídos. Pura (se prueba sola).
 * input: { name, store, acc, cajaItems: [{ id, name, price, active, image_url, category? }], tiendaItems: [{ productId, name, price, category, imageUrl, inStock }] }
 */
function compose({ name, store, acc, cajaItems = [], tiendaItems = [] }) {
  const s = store || {};
  const { modes, primary } = modesOf({ store: s, acc, cajaItems, tiendaItems });
  const L = [];
  const what = [modes.caja && "vende en su local (con la caja de Ventra)", modes.tienda && "tiene tienda online para hacer pedidos", modes.agenda && "toma turnos online"].filter(Boolean);
  L.push(`Nombre: ${str(name || s.businessName || s.storeName, 80) || "el comercio"}`);
  if (s.rubro || (s.agenda && s.agenda.kind)) L.push(`Rubro: ${str(String((s.agenda && s.agenda.enabled && s.agenda.kind) || s.rubro).toLowerCase(), 40)}`);
  if (what.length) L.push(`Qué hace: ${what.join(", ")}.`);
  if (s.description) L.push(`Sobre el comercio: ${str(s.description, 400)}`);
  if (s.address) L.push(`Dirección: ${str(s.address, 160)}`);
  const h = hoursText(s.hours);
  if (h) L.push(`Horario de atención: ${h}`);
  if (s.whatsappNumber) L.push(`WhatsApp del comercio: ${str(s.whatsappNumber, 30)}`);

  const links = {};
  if (modes.tienda) {
    links.tienda = storeSlugs.publicUrl(s.subdomain);
    L.push("");
    L.push(`TIENDA ONLINE (para pedidos): ${links.tienda}`);
    const how = [s.pickupEnabled && "retiro en el local", s.deliveryEnabled && `envío a domicilio${s.deliveryZone ? ` (${str(s.deliveryZone, 80)})` : ""}${Number(s.deliveryCost) > 0 ? ` por ${pesos(s.deliveryCost)}` : ""}`].filter(Boolean);
    if (how.length) L.push(`Entrega: ${how.join(" o ")}.`);
    if (Number(s.minOrder) > 0) L.push(`Pedido mínimo: ${pesos(s.minOrder)}.`);
    if ((s.paymentMethods || []).length) L.push(`Medios de pago: ${s.paymentMethods.map((x) => str(x, 30)).join(", ")}.`);
    const promos = (s.onlinePromos || []).filter((p) => p && p.name && p.active !== false).slice(0, 10);
    const combos = (s.onlineCombos || []).filter((p) => p && p.name && p.active !== false).slice(0, 10);
    if (promos.length || combos.length) L.push(`Promos de la tienda: ${[...promos.map((p) => `${str(p.name, 60)}${Number(p.price) > 0 ? ` ${pesos(p.price)}` : p.label ? ` (${str(p.label, 20)})` : ""}`), ...combos.map((c) => `${str(c.name, 60)}${Number(c.price) > 0 ? ` ${pesos(c.price)}` : ""}`)].join("; ")}.`);
  }

  if (modes.agenda) {
    const a = s.agenda;
    links.turnos = s.subdomain ? storeSlugs.publicUrl(s.subdomain, "turnos") : null;
    L.push("");
    L.push(`TURNOS ONLINE${links.turnos ? `: ${links.turnos}` : ""}`);
    const sv = (a.services || []).filter((x) => x && x.active !== false && x.name).slice(0, 40);
    L.push(`Servicios: ${sv.map((x) => `${str(x.name, 60)}${Number(x.price) > 0 ? ` ${pesos(x.price)}` : ""}${Number(x.durationMin) > 0 ? ` (${x.durationMin} min)` : ""}`).join("; ")}.`);
    const st = (a.staff || []).filter((x) => x && x.active !== false && x.name).slice(0, 15);
    if (st.length > 1 || (st[0] && st[0].role)) L.push(`Atienden: ${st.map((x) => `${str(x.name, 40)}${x.role ? ` (${str(x.role, 30)})` : ""}`).join(", ")}.`);
    const ah = agendaHours(a.staff);
    if (ah) L.push(`Horario de turnos: ${ah}`);
    if (a.deposit && a.deposit.enabled) L.push(`Para reservar se paga una seña${a.deposit.mode === "percent" ? ` del ${a.deposit.value}%` : Number(a.deposit.value) > 0 ? ` de ${pesos(a.deposit.value)}` : ""} (no se devuelve si cancelan).`);
  }

  // Precios: los de la tienda si la tiene (son los que se ven online); si no, los de la caja
  const list = modes.tienda
    ? tiendaItems.filter((x) => x && x.name && Number(x.price) > 0 && x.inStock !== false).map((x) => ({ name: x.name, price: x.price, category: x.category }))
    : cajaItems.filter((x) => x && x.name && Number(x.price) > 0 && yes(x.active)).map((x) => ({ name: x.name, price: x.price, category: x.category }));
  if (list.length) {
    L.push("");
    L.push(`PRECIOS (${modes.tienda ? "de la tienda online" : "del local"}, ${list.length > MAX_ITEMS ? `los primeros ${MAX_ITEMS} de ${list.length}` : "todos"}):`);
    for (const x of list.slice(0, MAX_ITEMS)) L.push(`- ${str(x.name, 70)}: ${pesos(x.price)}${x.category ? ` (${str(x.category, 30)})` : ""}`);
  }
  return { text: L.join("\n").slice(0, 9000), modes, primary, links };
}

/** Lee todo y arma el perfil. deps: { sql, listProducts } (la caja es opcional). */
async function build(db, storeId, cfg, deps = {}) {
  const ref = db.collection("ventra_stores").doc(storeId);
  const [snap, accSnap] = await Promise.all([ref.get(), cfg.ownerUid ? db.collection("ventra_accounts").doc(cfg.ownerUid).get() : null]);
  const store = snap.exists ? snap.data() : {};
  const acc = accSnap && accSnap.exists ? accSnap.data() : null;
  let tiendaItems = [];
  for (let i = 0; i < Math.min(Number(store.catalogParts) || 0, 10); i++) {
    const p = await ref.collection("catalog").doc(`p${i}`).get().catch(() => null);
    tiendaItems.push(...((p && p.exists && p.data().items) || []));
  }
  let cajaItems = [];
  if (deps.listProducts && cfg.ownerUid) cajaItems = await deps.listProducts(deps.sql, cfg.ownerUid).catch(() => []);
  return { ...compose({ name: cfg.businessName, store, acc, cajaItems, tiendaItems }), store, tiendaItems, cajaItems };
}

/** Arma y guarda el perfil (sin las listas: solo el texto, qué usa y los links). */
async function refresh(db, storeId, cfg, deps = {}) {
  const p = await build(db, storeId, cfg, deps);
  const saved = { text: p.text, modes: p.modes, primary: p.primary, links: p.links, builtAt: Date.now() };
  await db.collection("ventra_conecta").doc(storeId).set({ profile: saved }, { merge: true });
  return { ...p, saved };
}

const stale = (cfg, now = Date.now()) => !(cfg.profile && cfg.profile.builtAt && now - cfg.profile.builtAt < REFRESH_MS);

module.exports = { REFRESH_MS, hoursText, agendaHours, modesOf, compose, build, refresh, stale };
