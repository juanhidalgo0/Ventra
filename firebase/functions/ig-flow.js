// ═══════════════════════════════════════════════════
// Cómo lleva la charla el bot de Instagram (instagram.js): respuestas para tocar,
// seguimientos y la prueba de dos primeros mensajes. Todo puro: se prueba solo.
// ═══════════════════════════════════════════════════
const crypto = require("crypto");

const HOUR = 3600e3, DAY = 864e5;
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || 0);

// ─── Rubros ───────────────────────────────────────
const TURNOS_RE = /pelu|barber|uñas|manicur|est[ée]tic|belleza|spa\b|masaj|tatu|consult|nutri|psic|kine|odont|turno|clases?\b|gimnas|entrenad|veterin|cancha|lavadero/i;
const ROPA_RE = /ropa|indument|moda\b|calzado|zapat|lencer|boutique|tienda online|vent.* online/i;
const COMIDA_RE = /comida|pizz|hambur|rotis|resto|restau|\bbar\b|caf[eé]|panader|pastel|helad|sushi|vianda|gastro|parrilla|empanad/i;
/** A qué grupo pertenece: 'turnos' | 'ropa' | 'comida' | 'caja' (todo lo demás) */
const kindOf = (rubro) => {
  const r = String(rubro || "");
  return TURNOS_RE.test(r) ? "turnos" : ROPA_RE.test(r) ? "ropa" : COMIDA_RE.test(r) ? "comida" : "caja";
};
const PLACES = ["kiosco", "maxikiosco", "almacén", "despensa", "barbería", "peluquería", "carnicería", "verdulería", "ferretería", "panadería", "pizzería", "librería", "dietética", "farmacia", "veterinaria", "distribuidora", "fiambrería"];
/** "tu kiosco", o "tu negocio" si no hay una palabra que quede bien */
const placeOf = (rubro) => {
  const r = String(rubro || "").toLowerCase().trim();
  return `tu ${PLACES.includes(r) ? r : "negocio"}`;
};

// ─── Respuestas para tocar ────────────────────────
// Instagram: hasta 13 por mensaje y 20 letras cada una. Desaparecen cuando la persona contesta.
const RUBROS = ["Kiosco", "Almacén", "Ropa", "Comida", "Turnos", "Otro"];
const PROBLEMAS = {
  caja: ["Cambiar precios", "Controlar el stock", "Los fiados", "Cerrar la caja"],
  turnos: ["Que falten", "Contestar mensajes", "Ordenar los turnos", "Cobrar señas"],
  ropa: ["Vender online", "Talles y colores", "Controlar el stock", "Cerrar la caja"],
  comida: ["Tomar pedidos", "Cambiar precios", "Costos y ganancia", "Cerrar la caja"],
  nose: ["Cambiar precios", "Controlar el stock", "Los fiados", "Ordenar los turnos"],
};
const SETS = ["ninguna", "rubro", "problema"];

/** Botones de respuesta listos para la API ([] si no van). */
function repliesFor(set, rubro) {
  const q = (title, payload) => ({ content_type: "text", title, payload });
  if (set === "rubro") return RUBROS.map((t) => q(t, `rubro:${t === "Otro" ? "" : t.toLowerCase()}`));
  if (set === "problema") return PROBLEMAS[rubro ? kindOf(rubro) : "nose"].map((t) => q(t, "problema")).concat(q("Otra pregunta", "pregunta"));
  return [];
}

/**
 * Qué botones lleva la respuesta. Un link y las respuestas para tocar no van juntos (Instagram no
 * deja), y sin una pregunta en el texto no tienen sentido.
 */
function pickSet({ action, text, opciones, botones, rubro, intent, variant }) {
  if (action !== "reply" || (botones || []).length || !/\?/.test(text || "")) return "ninguna";
  if (["soporte", "spam"].includes(intent)) return "ninguna";
  // Los botones tienen que contestar la pregunta que hace el texto (pasó: "¿Qué negocio tenés?" con
  // botones de problemas): manda la pregunta, no la variante ni lo que dijo la IA
  const asked = askedSet(text);
  if (asked) return asked;
  let set = variant ? (variant === "A" && !rubro ? "rubro" : "problema") : SETS.includes(opciones) ? opciones : "ninguna";
  if (set === "rubro" && rubro) set = "problema";
  return set;
}

/** Qué pregunta hace la última oración con "?": 'rubro', 'problema' o null si es otra. */
function askedSet(text) {
  const qs = String(text || "").match(/¿[^?]*\?/g) || [];
  const q = qs[qs.length - 1] || "";
  if (/(negocio|comercio|rubro|local)\s+(ten[eé]s|tienen|manej[aá]s)|a qu[eé] te dedic|qu[eé] (vend[eé]s|tipo de)/i.test(q)) return "rubro";
  if (/complica|cuesta m[aá]s|problema|dolor de cabeza/i.test(q)) return "problema";
  return null;
}

/**
 * Primer mensaje: sin botón con link, así quedan las respuestas para tocar (Instagram no deja las dos
 * cosas juntas) y la persona contesta. El link va igual si lo pidió o ya quiere comprar.
 */
const ASKS_LINK = /link|enlace|p[aá]s(a|ame)lo|mand(a|á)me|d[oó]nde (me )?(registro|entro|descargo)|empezar|registr|comprar|contratar|suscrib|pagar/i;
function linkOnFirst(userText, intent) {
  return intent === "listo_para_comprar" || ASKS_LINK.test(String(userText || ""));
}

/** El texto dice que el botón o el link están abajo (te dejo, ya la tenés abajo…) */
const PROMISES_BUTTON = /(abajo|ac[aá] (abajo|te dejo)|te dejo (el|la) (bot[oó]n|link|demo)|bot[oó]n de abajo)/i;

// ─── Prueba de dos primeros mensajes ──────────────
// A: termina preguntando qué negocio tiene. B: qué es lo que más le complica. Se reparten a medias;
// con 60 de cada uno y 10 puntos de diferencia, queda el que más contestan.
const AB = { min: 60, gap: 0.1 };
const rate = (x) => (x && x.n ? (x.r || 0) / x.n : 0);
function variantFor(threadId, ab) {
  const a = (ab || {}).A || {}, b = (ab || {}).B || {};
  if ((a.n || 0) >= AB.min && (b.n || 0) >= AB.min && Math.abs(rate(a) - rate(b)) >= AB.gap) return rate(a) > rate(b) ? "A" : "B";
  return crypto.createHash("sha1").update(`ab1:${threadId}`).digest()[0] % 2 ? "A" : "B";
}
/** Lo que se le pide a la IA para ese primer mensaje */
// Común a las dos: el primer mensaje es lo que decide si la persona contesta. Los cortos (menos de 200
// letras) se contestan bastante más que los largos (59 % contra 42 %, 30 días hasta el 9/12).
const FIRST = "primer mensaje, lo más corto posible: una oración con lo que preguntó (menos de 140 caracteres) y la pregunta del final, nada más; sin listar funciones. Si preguntó el precio: solo \"$24.900 por mes con todo incluido y 7 días gratis\" (los $9.900 solo si dijo que es de turnos o que vende solo online). Si el mensaje es \"(mandó ig_post)\" (compartió una publicación sin escribir nada), no hables de precio ni de funciones: saludalo corto y preguntale qué negocio tiene. Si pidió probar o la demo, decile que sí y preguntale qué negocio tiene para abrirle la demo con ejemplos de su rubro. Sin botones con link, salvo que te pida el link o quiera comprar ya (ahí va el botón \"empezar\"); si pasa a una persona, no preguntes nada. La persona contesta tocando un botón.";
const VARIANT_NOTE = {
  A: `[${FIRST} Terminá preguntando qué negocio tiene; si ya lo contó, preguntale qué es lo que más le complica hoy.]\n`,
  B: `[${FIRST} Terminá preguntando qué es lo que más le complica hoy en su negocio (si compartió una publicación sin escribir nada, igual preguntale qué negocio tiene).]\n`,
};

// ─── Seguimientos ─────────────────────────────────
// Uno solo (2): a las 20 h, con los links, de 9 a 22 h. Instagram deja escribir hasta 24 h después del último
// mensaje de la persona.
const FOLLOW_UP = { afterMs: 20 * HOUR, beforeMs: 23 * HOUR, everyMs: 7 * DAY, perRun: 20, fromHour: 9, toHour: 22, noMs: 30 * DAY };
const INTENTS = ["consulta", "interesado", "listo_para_comprar"];

/** Qué seguimiento le toca a la conversación: 0 (ninguno) o 2. */
function followUpDue(thread, nowMs = Date.now()) {
  if (!thread || thread.leadPhone) return 0;
  const lastIn = ms(thread.lastInboundAt);
  if (!lastIn) return 0;
  const hour = (new Date(nowMs).getUTCHours() + 21) % 24; // Argentina
  if (hour < FOLLOW_UP.fromHour || hour >= FOLLOW_UP.toHour) return 0;
  const age = nowMs - lastIn;
  const stage = age >= FOLLOW_UP.afterMs && age <= FOLLOW_UP.beforeMs ? 2 : 0;
  if (!stage) return 0;
  if (ms(thread.pausedUntil) > nowMs || ms(thread.noFollowUntil) > nowMs) return 0;
  // Esperando a una persona (queja, adjunto, pedido del bot): no se mete el bot. "Posible venta" sí.
  if (thread.needsHuman && thread.needsHumanWhy !== "Posible venta") return 0;
  const prev = ms(thread.followUpAt);
  if (prev && nowMs - prev < FOLLOW_UP.everyMs) return 0;
  if (!INTENTS.includes(thread.lead && thread.lead.intent)) return 0;
  // Lo último lo dijo el bot (si contestó el dueño a mano, la charla es suya) y la persona no volvió
  const msgs = (thread.messages || []).filter((m) => m.by !== "auto");
  const last = msgs[msgs.length - 1];
  return last && last.by === "bot" && ms(last.at) >= lastIn ? stage : 0;
}

function followUpText(thread) {
  const rubro = (thread && thread.lead && thread.lead.rubro) || "";
  return kindOf(rubro) === "turnos"
    ? "Última y no te molesto más 😊 Si querés probarlo, te ayudamos a dejar tu agenda lista y tenés 7 días gratis. ¿Arrancamos?"
    : "Última y no te molesto más 😊 Si querés probarlo, te pasamos tus productos sin costo y tenés 7 días gratis. ¿Arrancamos?";
}

// ─── Demo con el nombre del negocio ───────────────
/** Nombre de negocio o de persona, limpio para mostrar (sin links ni símbolos raros). "" si no sirve. */
function cleanName(s, max = 40) {
  const t = String(s || "").replace(/[\p{Cc}\p{Cf}<>{}\[\]"]/gu, " ").replace(/\s+/g, " ").trim();
  return !t || t.length > max || /https?:|www\.|\.com|@/i.test(t) || !/\p{L}/u.test(t) ? "" : t;
}
// Qué ejemplos se cargan en la demo (los de apps/backend/.../demo-rubros.ts)
const DEMO_PROFILES = [
  [/carnic/i, "CARNICERIA"], [/fiambr|queser/i, "FIAMBRERIA"], [/verdul|fruter/i, "VERDULERIA"], [/ferret|corral[oó]n|pinturer/i, "FERRETERIA"],
  [/distribuid|mayorist/i, "DISTRIBUIDORA"], [/imprenta|gr[aá]fica|sublim/i, "IMPRENTA"], [/nutric/i, "NUTRICION"], [/bazar|multirubro|polirubro|librer|regaler/i, "MULTIRUBRO"],
];
// Y qué servicios trae la agenda de ejemplo (los de agendaTemplates.ts)
const DEMO_AGENDAS = [
  [/barber/i, "barberia"], [/uñas|manicur|nails/i, "unas"], [/pelu/i, "peluqueria"], [/tatu/i, "tatuajes"], [/lavadero/i, "lavadero"], [/cancha|p[aá]del|f[uú]tbol/i, "deportes"],
  [/veterin|mascota/i, "mascotas"], [/clase|gimnas|entrenad/i, "clases"], [/est[eé]tic|belleza|spa\b|masaj/i, "estetica"], [/consult|psic|kine|odont/i, "salud"],
];
const find = (list, rubro) => (list.find(([re]) => re.test(String(rubro || ""))) || [])[1];
/** La demo que se abre sola, con su nombre y los ejemplos de su rubro. null si no se sabe el nombre. */
function demoUrl({ negocio, rubro } = {}) {
  const name = cleanName(negocio);
  if (!name) return null;
  const kind = kindOf(rubro);
  const q = new URLSearchParams({ negocio: name });
  const profile = find(DEMO_PROFILES, rubro) || { ropa: "INDUMENTARIA", comida: "GASTRONOMIA", caja: "KIOSKO" }[kind];
  if (kind === "turnos" && profile !== "NUTRICION") { q.set("plan", "agenda_pro"); q.set("agenda", find(DEMO_AGENDAS, rubro) || "otro"); }
  else q.set("perfil", profile);
  return `https://app.ventra.store/?${q}`;
}

// ─── El que vuelve ────────────────────────────────
const BACK_MS = 20 * HOUR;
const firstName = (name) => {
  const t = String(name || "").trim().split(/\s+/)[0] || "";
  return /^\p{L}{3,14}$/u.test(t) ? t[0].toUpperCase() + t.slice(1).toLowerCase() : "";
};
/** Lo que se le cuenta a la IA de alguien que vuelve después de un tiempo ("" si no vuelve). */
function backNote(t, nowMs = Date.now()) {
  if (!t || !t.back || nowMs - ms(t.back.at) > HOUR) return "";
  const name = firstName(t.name), lead = t.lead || {};
  const bot = (t.messages || []).filter((m) => m.by === "bot").map((m) => m.text || "");
  const parts = [
    `vuelve a escribir después de ${t.back.days <= 1 ? "un día" : `${t.back.days} días`}`,
    name ? `se llama ${name}` : "",
    (lead.topics || []).length ? `la otra vez hablaron de: ${lead.topics.slice(-4).join(", ")}` : "",
    t.signup && !t.signup.done ? "empezó a crear su cuenta y no la terminó"
      : bot.some((x) => /\[botón:[^\]]*demo/i.test(x)) ? "ya le pasaste la demo: si viene al caso, preguntale si pudo probarla" : "",
  ].filter(Boolean);
  return `[${parts.join("; ")}. Saludalo en pocas palabras${name ? " por su nombre" : ""} y seguí desde donde quedaron: no arranques de cero ni repitas preguntas. Si hace una pregunta, contestala primero]\n`;
}

// ─── El que empezó el alta y no la terminó ────────
// La página /empezar avisa hasta dónde llegó (el link del bot lleva un código de la conversación)
const SIGNUP_STEPS = ["view_empezar", "signup_negocio", "signup_plan", "signup_google", "signup_pago"];
const SIGNUP = { waitMs: 40 * 60e3 };
function signupDue(t, nowMs = Date.now()) {
  if (!t || !t.signup || t.signup.done || t.signupAskedAt || t.leadPhone) return false;
  const hour = (new Date(nowMs).getUTCHours() + 21) % 24;
  if (hour < FOLLOW_UP.fromHour || hour >= FOLLOW_UP.toHour) return false;
  const last = Math.max(ms(t.signup.at), ms(t.lastInboundAt), ms(t.lastBotAt));
  if (nowMs - last < SIGNUP.waitMs || nowMs - ms(t.lastInboundAt) > FOLLOW_UP.beforeMs) return false;
  if (ms(t.pausedUntil) > nowMs || ms(t.noFollowUntil) > nowMs) return false;
  return !(t.needsHuman && t.needsHumanWhy !== "Posible venta");
}
/** Para el resumen y el mensaje: dónde quedó */
const signupWhere = (step) => (step >= 4 ? "en el pago" : step === 3 ? "al entrar con Google" : step >= 1 ? "eligiendo el plan" : "en la primera pantalla");
function signupText(t) {
  const step = (t.signup && t.signup.step) || 0;
  return step >= 3
    ? `¿Pudiste terminar tu cuenta? Si te trabaste ${signupWhere(step)}, contame qué te apareció y lo resolvemos 🙌`
    : "¿Pudiste crear tu cuenta? Si te quedó alguna duda o te trabaste en algo, te ayudo 🙌";
}
const signupReplies = () => [["Ya la creé", "alta:ok"], ["Me trabé", "alta:trabe"], ["Dudas con el pago", "alta:pago"], ["Después lo hago", "no"]]
  .map(([title, payload]) => ({ content_type: "text", title, payload }));
const SIGNUP_OK_TEXT = "¡Qué bueno! Cualquier cosa que necesites para arrancar, preguntame por acá 💚";

const ASK_TEXT = "Dale, preguntame lo que quieras: precios, cómo funciona, si te sirve para tu negocio… Te contesto al toque 🙌";
const NO_TEXT = "Dale, sin problema. Cuando quieras me escribís por acá 💚";
const SHOW_TEXT = { demo: "Dale, probalo gratis acá, o decime cómo se llama tu negocio y te armo la demo con tu nombre 👇",
  mine: (n) => `Te preparé la demo de ${n} 👇 Entrás sin registrarte.` };

module.exports = { kindOf, placeOf, RUBROS, PROBLEMAS, SETS, repliesFor, pickSet, askedSet, linkOnFirst, PROMISES_BUTTON, AB, variantFor, VARIANT_NOTE, FOLLOW_UP, followUpDue, followUpText, ASK_TEXT, NO_TEXT, SHOW_TEXT, cleanName, demoUrl, BACK_MS, firstName, backNote, SIGNUP_STEPS, SIGNUP, signupDue, signupWhere, signupText, signupReplies, SIGNUP_OK_TEXT };
