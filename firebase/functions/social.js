// ═══════════════════════════════════════════════════
// Publicación automática de Ventra en Instagram, Facebook y Threads.
//
// - Plan semanal (planWeek): Claude Opus 5.5 arma la semana con la base de conocimiento
//   (chat/ventra-kb.md), las métricas de Instagram (ventra_ig_media) y lo que ya salió:
//     · carruseles "cómo se hace" (estilo ticket) y consejos para el negocio (estilo libreta),
//       con recortes de capturas reales (social/shots.js, social/designs.js);
//     · el reel que mejor funcionó, otra vez (historia en Instagram, video en Facebook y Threads);
//     · afiches por rubro (social/rubros.js): una imagen para un solo nicho, que va rotando entre
//       todos los rubros y planes, y sale también como historia;
//     · saludos en las fechas especiales (sin hablar nunca de horarios ni de si se trabaja).
//   Cada pieza queda en ventra_ig_posts igual que las de ig-borrador.js: el piloto automático
//   de instagram.js decide si sale sola (aprobada, 12 h de anticipación, hasta 5 por semana)
//   o si espera la aprobación en ventra.store/instagram.
// - Cron diario (dailyPlan): planifica si pasaron 6,5 días del último plan. Si falla, el plan
//   anterior queda como estaba, se guarda el error, avisa al admin y mañana se reintenta.
// - Facebook y Threads (crossPost, cada 5 min desde ventraIgTick): lo aprobado sale también
//   en la Página de Facebook (fotos sueltas, attached_media para carruseles, videos) y en
//   Threads (contenedores IMAGE, CAROUSEL y VIDEO). Cada red va aparte: si una falla, las
//   otras siguen.
//
// Tokens: ventra_private/facebook {token, pageId} (los mismos campos que usa el bot de la página)
// y ventra_private/threads {token, userId, expiresAt}. Las reglas no dejan leer ventra_private.
// ═══════════════════════════════════════════════════
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const admin = require("firebase-admin");
const logger = require("firebase-functions/logger");
const shots = require("./social/shots");
const designs = require("./social/designs");
const rubros = require("./social/rubros");
const grilla = require("./social/grilla");

const MODEL = "claude-opus-5-5";
const USD_IN = 4 / 1e6, USD_OUT = 20 / 1e6; // Opus 5.5, por token
const DAY = 864e5;
const TZ = "America/Argentina/Buenos_Aires";
const FB_GRAPH = "https://graph.facebook.com/v25.0";
const THREADS = "https://graph.threads.net/v1.0";
const PLAN_EVERY = 6.5 * DAY;
const DEFAULTS = { autoPlan: true, carousels: 2, reels: 1, rubros: 3, instructions: "" };
const AUTOPILOT = { leadHours: 12, perWeek: 5 }; // el mismo tope que instagram.js
const AUTOPILOT_BY = "piloto automático";
const STORY_AFTER = 2 * 3600e3; // la historia del afiche sale 2 h después que la publicación
const THREADS_MAX = 500;
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const cfgRef = (db) => db.collection("ventra_social").doc("config");
const priv = (db, name) => db.collection("ventra_private").doc(name);
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || 0);
const ts = (n) => admin.firestore.Timestamp.fromMillis(n);
const cut = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
const sleep = (n) => new Promise((r) => setTimeout(r, n));
/** Día y hora de Argentina de un instante */
function arg(at) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23" })
    .formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
}
/** Lunes 0 h (Argentina) de la semana de ese instante */
function weekStart(at) {
  const a = arg(at);
  const back = (a.weekday + 6) % 7;
  return Date.parse(`${a.day}T00:00:00-03:00`) - back * DAY;
}
const KB = () => fs.readFileSync(path.join(__dirname, "chat", "ventra-kb.md"), "utf8");

// ─── Fechas especiales ─────────────────────────────
function thirdSunday(y, m) { const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + 14; }
function specialDates(y) {
  return [
    [1, 1, "Año Nuevo", true], [12, 24, "Nochebuena", true], [12, 25, "Navidad", true], [12, 31, "Fin de año", true],
    [6, thirdSunday(y, 6), "Día del Padre", false], [7, 20, "Día del Amigo", false], [8, thirdSunday(y, 8), "Día de las Infancias", false],
    [10, thirdSunday(y, 10), "Día de la Madre", false], [9, 21, "Día de la Primavera", false],
  ].map(([m, d, nombre, saludo]) => ({ fecha: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, nombre, saludo }));
}

// ─── Métricas: qué reels funcionaron ───────────────
/** Puntaje de una publicación: compartir, seguir y guardar pesan más; se divide por el alcance */
function scoreOf(m) {
  const x = m.metrics || {};
  const reach = x.reach || x.views || 0;
  if (!reach) return 0;
  return ((x.shares || 0) * 3 + (x.follows || 0) * 4 + (x.saved || 0) * 2 + (m.comments || 0) + (m.likes || 0) * 0.3) / reach;
}
async function mediaStats(db) {
  const snap = await db.collection("ventra_ig_media").orderBy("timestamp", "desc").limit(60).get();
  const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const view = (m) => ({ id: m.id, tipo: m.productType === "REELS" ? "reel" : m.mediaType === "CAROUSEL_ALBUM" ? "carrusel" : "foto",
    fecha: arg(ms(m.timestamp)).day, texto: cut((m.caption || "").split("\n")[0], 120), alcance: (m.metrics || {}).reach || null,
    guardados: (m.metrics || {}).saved || 0, compartidos: (m.metrics || {}).shares || 0, comentarios: m.comments || 0, puntaje: Math.round(scoreOf(m) * 1000) / 1000 });
  const reels = all.filter((m) => m.productType === "REELS" && (m.metrics || {}).reach).sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, 5);
  return { posts: all.slice(0, 25).map(view), reels: reels.map(view) };
}

// ─── Lo que se aprende para el plan siguiente ──────
const avg = (a) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 1000) / 1000 : null);
/** Agrupa piezas por una clave y da el puntaje medio (solo grupos con datos). */
function byKey(rows, key) {
  const m = new Map();
  for (const r of rows) for (const k of [].concat(key(r) || [])) { if (!k) continue; (m.get(k) || m.set(k, []).get(k)).push(r.puntaje); }
  return [...m.entries()].map(([k, v]) => ({ k, piezas: v.length, puntajeMedio: avg(v) })).sort((a, b) => b.puntajeMedio - a.puntajeMedio);
}

/**
 * Todo lo que la IA tiene que saber antes de armar la semana:
 * - cómo rindió cada pieza que armó ella (estilo, focos, gancho, palabra, hora) y el promedio por estilo y por captura;
 * - las que el dueño rechazó y por qué (para no repetir el error);
 * - en qué horarios rinde más la cuenta (todas las publicaciones con métricas);
 * - qué pregunta la gente por privado (temas y rubros que clasifica el bot) y cuántas altas vinieron de Instagram;
 * - cuántos comentarios trajo la palabra del cierre de cada carrusel.
 */
async function learning(db) {
  const now = Date.now();
  const [postsSnap, mediaSnap, inboxSnap, signups] = await Promise.all([
    db.collection("ventra_ig_posts").orderBy("createdAt", "desc").limit(80).get(),
    db.collection("ventra_ig_media").orderBy("timestamp", "desc").limit(80).get(),
    db.collection("ventra_ig_inbox").orderBy("createdAt", "desc").limit(400).get(),
    db.collection("ventra_accounts").where("signupUtm.source", "==", "instagram").limit(500).get().catch(() => null),
  ]);
  const media = new Map(mediaSnap.docs.map((d) => [d.id, d.data()]));
  const inbox = inboxSnap.docs.map((d) => d.data());
  const comments = inbox.filter((i) => i.kind === "comment");
  const posts = postsSnap.docs.map((d) => d.data());

  // Rendimiento de cada pieza planificada que ya salió y tiene métricas
  const rows = [];
  for (const p of posts) {
    if (p.status !== "published" || !p.design || !p.mediaId) continue;
    const m = media.get(String(p.mediaId));
    if (!m || !scoreOf(m)) continue;
    const slides = p.design.slides || [];
    const kw = (slides.find((x) => x.role === "cierre") || {}).keyword || "";
    const delPost = comments.filter((c) => String(c.mediaId) === String(p.mediaId));
    const when = arg(ms(p.publishAt) || ms(m.timestamp));
    rows.push({
      rubro: p.rubro || null, gancho: designs.plainText((slides[0] || {}).title || ""), estilo: p.design.style, focos: slides.map((x) => x.foco).filter(Boolean),
      palabra: kw, dia: WEEKDAYS[when.weekday], hora: when.hour,
      alcance: (m.metrics || {}).reach || (m.metrics || {}).views || 0, guardados: (m.metrics || {}).saved || 0, compartidos: (m.metrics || {}).shares || 0,
      comentarios: m.comments || delPost.length, comentaronLaPalabra: kw ? delPost.filter((c) => String(c.text || "").toUpperCase().includes(kw)).length : 0,
      puntaje: Math.round(scoreOf(m) * 1000) / 1000,
    });
  }

  // Horarios: todas las publicaciones con métricas, en bloques de 3 horas de Argentina
  const slots = new Map();
  for (const m of media.values()) {
    const sc = scoreOf(m);
    if (!sc || !m.timestamp) continue;
    const h = arg(ms(m.timestamp)).hour;
    const b = `${String(h - (h % 3)).padStart(2, "0")}-${String(h - (h % 3) + 3).padStart(2, "0")} h`;
    (slots.get(b) || slots.set(b, []).get(b)).push(sc);
  }
  const horarios = [...slots.entries()].map(([franja, v]) => ({ franja, publicaciones: v.length, puntajeMedio: avg(v) })).sort((a, b) => b.puntajeMedio - a.puntajeMedio);

  // Lo que pregunta la gente por privado (el bot clasifica cada mensaje)
  const count = (key) => {
    const m = new Map();
    for (const i of inbox) {
      if (!i.lead || ms(i.at) < now - 30 * DAY || i.lead.intent === "spam") continue;
      const k = i.lead[key];
      if (k) m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([tema, veces]) => ({ tema, veces }));
  };
  const altas = signups ? signups.docs.map((d) => d.data()) : [];
  const recientes = altas.filter((a) => ms(a.createdAt) > now - 30 * DAY);

  return {
    rendimientoDeLoQueArmaste: rows.slice(0, 20),
    porRubro: byKey(rows, (r) => r.rubro),
    porEstilo: byKey(rows, (r) => r.estilo),
    porCaptura: byKey(rows, (r) => r.focos).slice(0, 12),
    rechazadasPorElDueno: posts.filter((p) => p.status === "rejected" && (p.source === "plan" || p.design)).slice(0, 15).map((p) => ({
      tema: cut(p.title || (p.caption || "").split("\n")[0], 100), estilo: (p.design || {}).style || null,
      focos: ((p.design || {}).slides || []).map((x) => x.foco).filter(Boolean), motivo: cut(p.feedback || "sin motivo escrito", 300),
    })),
    horarios,
    preguntanPorPrivado: { temas: count("topic"), rubros: count("rubro"), intencion: count("intent") },
    altasDesdeInstagram: { ultimos30Dias: recientes.length, porCanal: byCount(recientes.map((a) => (a.signupUtm || {}).medium || "otro")) },
  };
}
const byCount = (arr) => Object.entries(arr.reduce((o, k) => ((o[k] = (o[k] || 0) + 1), o), {})).map(([canal, n]) => ({ canal, n }));

// ─── IA ────────────────────────────────────────────
const SLIDE = {
  type: "object", additionalProperties: false,
  required: ["role", "title", "sub", "foco", "note", "short", "keyword", "antes"],
  properties: {
    role: { type: "string", enum: ["portada", "paso", "cierre"] },
    title: { type: "string" }, sub: { type: "string" }, foco: { type: "string" }, note: { type: "string" }, short: { type: "string" }, keyword: { type: "string" }, antes: { type: "string" },
  },
};
const PLAN_SCHEMA = {
  type: "object", additionalProperties: false, required: ["resumen", "posts"],
  properties: {
    resumen: { type: "string" },
    posts: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["kind", "style", "cover", "coverText", "day", "hour", "kicker", "totalLabel", "totalValue", "slides", "reelId", "rubroId", "caption", "threadsText", "why"],
        properties: {
          kind: { type: "string", enum: ["carousel", "reel", "rubro", "saludo"] },
          style: { type: "string", enum: ["libreta"] },
          cover: { type: "string", enum: designs.COVERS }, coverText: { type: "string" },
          day: { type: "string" }, hour: { type: "integer" },
          kicker: { type: "string" }, totalLabel: { type: "string" }, totalValue: { type: "string" },
          slides: { type: "array", items: SLIDE },
          reelId: { type: "string" }, rubroId: { type: "string" }, caption: { type: "string" }, threadsText: { type: "string" }, why: { type: "string" },
        },
      },
    },
  },
};

const LEARNED = [
  "Lo que se sabe del Instagram de Ventra (cuaderno marketing/instagram/aprendizajes.md):",
  "- Los carruseles con un dolor concreto rindieron más que las fotos sueltas (\"Cargar productos…\" y \"Después te pago\" fueron los mejores; puntaje medio carrusel 0,142 contra foto 0,029).",
  "- Sin publicidad, los carruseles llegan a pocos (alcance 30-50); los reels traen gente nueva. Por eso se reusa el mejor reel.",
  "- H3: \"Comentá PALABRA y te mando la demo\" todavía no tiene datos suficientes contra \"link en la bio\": seguí probándolo en el cierre.",
  "- H4: tarde-noche (19-21 h) rindió más que la mañana en el único informe (0,130 contra 0,052).",
  "- H5: un carrusel que responde una pregunta real se guarda más que uno de funciones (en prueba).",
  "- El dueño solo quiere el estilo libreta (la hoja de cuaderno con las capturas pegadas con cinta): ticket, pantalla y mostrador no le gustan.",
  "- 13/12/2026: el dueño vio que el feed quedó como una pared (6 de 7 posteos con la misma portada de libreta, la lista en la portada) y que esos carruseles llegaron a solo 20-36 personas. Desde ahora las portadas se turnan (cover) y la grilla no puede repetir familia con la anterior ni con la de 3 atrás.",
  "- Lo que dijo el dueño: nada de escenas actuadas ni estética genérica de IA; contenido orgánico con la app real; no cambiar el estilo de la caja; las piezas tienen que ser diseño, no capturas con un título.",
].join("\n");

function systemPrompt() {
  return [
    "Sos el community manager y diseñador de contenidos de Ventra, un sistema para comercios argentinos (caja, stock, tienda online y agenda de turnos). Armás las publicaciones de la semana para Instagram (@ventra.ok), la Página de Facebook y Threads.",
    "Quién mira: dueños y encargados de kioscos, almacenes, despensas, distribuidoras, peluquerías y otros comercios chicos. Pensá como ellos: qué les ahorra plata, tiempo o un dolor de cabeza mañana en el mostrador.",
    "",
    "Formatos:",
    "- carousel (adentro siempre estilo libreta, el único que le gusta al dueño): una hoja de la libreta del mostrador, cuadriculada, con las capturas pegadas con cinta y anotaciones en birome. Sirve para \"cómo se hace\" algo en Ventra (2 a 5 pasos) o para consejos del negocio que sirvan aunque no usen Ventra, donde Ventra aparece como la forma fácil de hacerlo.",
    "- cover: la portada del carousel. En la portada va UNA sola cosa grande (la lista de pasos ya no va en la portada). Elegí la que mejor cuente el gancho y no repitas la portada de las últimas 3 publicaciones de grillaDelPerfil:",
    "  · titulo: la pregunta enorme y sola (hasta 6 palabras). coverText vacío.",
    "  · numero: una cifra grande en birome con un óvalo (fiado, ganancia, caja, faltante). coverText = la cifra, hasta 8 caracteres (\"$25.850\"); note = 2 a 4 palabras a mano debajo (\"y no lo sabías\"). La cifra tiene que ser un ejemplo creíble, nunca una estadística de Ventra.",
    "  · postit: toda la portada es un post-it con la pregunta (hasta 9 palabras). coverText vacío.",
    "  · tachado: lo de antes tachado y lo nuevo a mano. coverText = 1 o 2 cosas viejas separadas por | (\"Cuaderno|Calculadora\", cada una hasta 12 caracteres); title = lo nuevo, corto (\"Un toque y listo\").",
    "  · captura: la captura de la app pegada grande. Va con foco en la portada. coverText vacío.",
    "  · celular: portada verde de la marca con la app real en grande, para mostrar una función del celular (o de la PC). Va con foco de pantalla entera en la portada (cel-inicio-entero, cel-caja-entera o el que corresponda). Es la familia verde: usala cuando la grilla la pida.",
    "- reel: vuelve a publicar uno de los reels que mejor funcionaron (reelId de reelsQueFuncionaron). En Instagram sale como historia; en Facebook y Threads como video. No repitas un reel reusado en las últimas 3 semanas.",
    "- rubro: un afiche (una sola imagen) para un solo rubro. Armá exactamente uno por cada elemento de rubrosDeEstaSemana, con su rubroId. El dibujo, el color, el plan y la palabra a comentar ya están hechos: vos escribís una lámina role portada con title (hasta 34 caracteres, una frase que diría alguien de ese oficio y que combine con dibujo) y sub (hasta 52 caracteres, qué hace Ventra con eso, solo con lo de sirve), y la caption. foco vacío. Podés usar tituloBase si no tenés algo mejor, pero no repitas titulosYaUsados. La caption le habla a ese oficio, nombra las palabras que buscaría (\"sistema para kiosco\", \"turnos para barbería\"), pide comentar exactamente la palabra del rubro y usa hashtags de ese rubro.",
    "- saludo: solo en las fechas especiales con saludo: true (una sola imagen en la hoja de la libreta, una lámina role portada).",
    "- En afiches, reels y saludos: cover titulo y coverText vacío.",
    "",
    "La grilla del perfil (grillaDelPerfil, de la más nueva a la más vieja, con lo ya programado):",
    "- Cada pieza tiene una familia: libreta (carousel con cualquier portada menos celular, y saludos), verde (carousel con portada celular, reels), afiche (rubro), real (fotos reales).",
    "- Regla: ordenadas por día y hora, cada publicación del feed tiene que ser de una familia distinta de la anterior y de la de 3 atrás (la que le queda arriba en la grilla de 3 columnas). Repartí días, horas y portadas para cumplirla, contando lo que ya está en grillaDelPerfil. Lo que la rompa no sale solo: queda esperando al dueño.",
    "- Apuntá a que de cada 9 publicaciones haya unas 3 libretas, 3 verdes y 2 afiches.",
    "",
    "Láminas (slides) de un carousel: la primera role portada, después los pasos (role paso) y la última role cierre. Máximo 7 láminas.",
    "- title: corto (portada hasta 45 caracteres, paso hasta 38). Marcá con *asteriscos* la palabra o frase que va resaltada. Sin emojis en las láminas.",
    "- sub: una línea que complete (hasta 60 caracteres). short: 2 a 4 palabras para el índice de la portada (\"Contá y declará\").",
    "- foco: el id de una captura de capturasDisponibles. En cada paso de un \"cómo se hace\" va una captura que muestre exactamente ese paso; en un consejo, una que lo ilustre (o vacío si el consejo no tiene pantalla). En portada es opcional. Nunca inventes ids. Si no hay captura para lo que querés contar, elegí otro tema.",
    "- Aparato: cada tarea se muestra donde se hace de verdad. Cobrar, arqueo, cierre de caja, cargar productos, precios y reportes del día a día: computadora. Controlar el negocio sin estar en el local (ganancia, preguntale a tu negocio, pedidos): celular. Por eso la mayoría de las piezas van con capturas de computadora.",
    "- antes: siempre vacío.",
    "- note: 1 a 3 palabras escritas a mano junto al óvalo que marca la captura (\"lo calcula solo\"). Vacío si la captura no tiene marca.",
    "- cierre: title tipo \"¿Lo querés probar? Comentá\", keyword una sola palabra en mayúsculas (CAJA, STOCK, DEMO, TURNOS…) que la gente comenta para que el bot le mande la demo por privado, sub \"y te mando la demo por privado.\"",
    "- kicker: arriba de la hoja (\"CÓMO SE HACE\", \"CONSEJO DE MOSTRADOR\"). totalLabel y totalValue: siempre vacíos.",
    "",
    "Textos:",
    "- caption (Instagram y Facebook): español rioplatense con voseo, cálido y directo. 3 a 7 renglones: el gancho, qué van a aprender, el llamado (\"Comentá PALABRA y te mando la demo\", la misma keyword del cierre) y de 3 a 6 hashtags (#Ventra #Kiosco #Almacen #SistemaDeVentas …). Podés usar algún emoji en la caption.",
    "- threadsText: hasta 450 caracteres, sin hashtags o con uno solo, tono de charla, termina con una pregunta o con la invitación a probar la demo gratis en ventra.store.",
    "- why: una oración para el dueño: por qué esta pieza y ese horario.",
    "",
    "Reglas que no se rompen:",
    "- Solo lo que está en la base de conocimiento de abajo. Nada marcado PRÓXIMAMENTE, nada de la sección de lo que Ventra no hace. No inventes funciones, precios, estadísticas, testimonios ni cuántos comercios lo usan.",
    "- No pongas precios de los planes (van a cambiar). Sí podés decir que la demo es gratis y que las cuentas nuevas tienen 7 días gratis.",
    "- Fechas especiales y feriados: nunca hables de horarios, de si alguien trabaja, abre, cierra o atiende, ni de demoras. En los saludos, solo deseos y agradecimiento, sin vender. En las fechas sin saludo (Día de la Madre, del Padre…) podés dar un consejo para que el comercio venda más, sin hablar de horarios.",
    "- No repitas temas de publicacionesRecientes. Variá rubros y funciones. Respetá instruccionesDelDueno.",
    "- Repartí: cada pieza en un día distinto. day YYYY-MM-DD dentro de proximosDias (desde mañana), hour 0-23 de Argentina; preferí 19 a 21 h salvo que los datos digan otra cosa.",
    "- resumen: 2 o 3 oraciones para el dueño sobre la semana que armaste.",
    "",
    "Cómo usar lo aprendido (aprendizaje):",
    "- rechazadasPorElDueno: cada motivo es una regla nueva. No vuelvas a cometer ese error ni a proponer ese mismo tema con el mismo enfoque.",
    "- rendimientoDeLoQueArmaste, porEstilo, porRubro y porCaptura: repetí lo que dio más puntaje (estilo, tipo de gancho, capturas) y probá algo distinto en una de las piezas para seguir aprendiendo. Con menos de 3 piezas en un grupo, no saques conclusiones.",
    "- comentaronLaPalabra: las palabras del cierre que más comentarios trajeron, usalas de nuevo; las que no trajo nadie, cambialas.",
    "- horarios: elegí las franjas con mejor puntajeMedio que tengan al menos 3 publicaciones; si no hay datos suficientes, 19 a 21 h.",
    "- preguntanPorPrivado: los temas que más pregunta la gente por mensaje son el mejor material. Al menos una pieza por semana responde uno de esos temas, y si un rubro aparece mucho, hablale a ese rubro.",
    "- Si una captura dice soloRubros, usala solo en piezas para esos rubros.",
    "",
    LEARNED,
    "",
    "Base de conocimiento de Ventra:",
    KB(),
  ].join("\n");
}

async function askPlan(apiKey, content, { effort = "high" } = {}) {
  if (!apiKey || !apiKey.startsWith("sk-ant-")) throw new Error("Falta la clave de la IA (VENTRA_ANTHROPIC_KEY)");
  const SDK = require("@anthropic-ai/sdk");
  const client = new (SDK.default || SDK)({ apiKey, maxRetries: 2, timeout: 300e3 });
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: systemPrompt(), cache_control: { type: "ephemeral" } }],
    messages: Array.isArray(content) ? content : [{ role: "user", content }],
    output_config: { effort, format: { type: "json_schema", schema: PLAN_SCHEMA } },
  });
  const u = res.usage || {};
  const usd = ((u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * 0.1) * USD_IN + (u.output_tokens || 0) * USD_OUT;
  if (res.stop_reason === "refusal") throw new Error("La IA no quiso armar el plan");
  if (res.stop_reason === "max_tokens") throw new Error("La respuesta de la IA quedó cortada");
  const block = (res.content || []).find((b) => b.type === "text");
  if (!block) throw new Error("La IA no devolvió el plan");
  return { out: JSON.parse(block.text), usd: Math.round(usd * 10000) / 10000, model: res.model || MODEL };
}

const REVIEW = [
  "Ahora revisá este plan como un editor exigente antes de que se publique. Por cada pieza fijate:",
  "1. ¿Cumple todas las reglas que no se rompen (nada inventado, nada PRÓXIMAMENTE, sin precios, sin horarios en fechas especiales)?",
  "2. ¿Cada foco muestra exactamente lo que dice el paso, en el aparato correcto? ¿Los ids existen en capturasDisponibles?",
  "3. ¿Los carruseles son estilo libreta y hay un afiche (kind rubro) por cada rubrosDeEstaSemana, con un título que combina con su dibujo y solo lo que dice sirve? ¿El gancho de la portada se entiende en 2 segundos y habla de un dolor real del mostrador?",
  "4. ¿Repite un tema de publicacionesRecientes o un error de rechazadasPorElDueno?",
  "5. ¿Ordenadas por día y hora junto con grillaDelPerfil, alguna publicación del feed repite la familia de la anterior o de la de 3 atrás? ¿Las portadas (cover) varían y tienen lo que necesitan (coverText en numero y tachado, foco en captura y celular)?",
  "6. ¿Los títulos respetan los largos, la keyword del cierre coincide con la de la caption, el día y la hora siguen lo aprendido?",
  "Corregí todo lo que haga falta (podés reescribir o cambiar una pieza entera) y devolvé el plan completo corregido con el mismo formato. En resumen, agregá al final una oración con lo que corregiste (o \"Revisado sin cambios\").",
].join("\n");

/** Segunda pasada: la misma IA revisa su plan con la conversación en caché y devuelve la versión corregida. */
async function reviewPlan(apiKey, content, plan) {
  return askPlan(apiKey, [
    { role: "user", content },
    { role: "assistant", content: JSON.stringify(plan) },
    { role: "user", content: REVIEW },
  ], { effort: "medium" });
}

// ─── Imágenes ──────────────────────────────────────
async function upload(bucket, buf, dest) {
  const token = crypto.randomUUID();
  await bucket.file(dest).save(buf, { contentType: "image/jpeg", resumable: false, metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}` : "https://firebasestorage.googleapis.com";
  return `${host}/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
}

/** Dibuja las láminas y las sube. Devuelve media para ventra_ig_posts. */
async function renderPost(design, postId, { bucket, render }) {
  const map = new Map();
  for (const s of design.slides) if (s.foco && !map.has(s.foco)) map.set(s.foco, await shots.crop(s.foco));
  const htmls = designs.carouselHtml(design, map);
  const media = [];
  for (let i = 0; i < htmls.length; i++) {
    const buf = await render(htmls[i], { width: designs.W, height: designs.H, quality: 92 });
    media.push({ url: await upload(bucket, buf, `ventra_ig/${postId}/${i + 1}.jpg`), kind: "image" });
  }
  return media;
}

/** Lo que devolvió la IA, limpio: focos que existen, roles en orden, textos con tope */
function cleanDesign(p) {
  const known = new Set(shots.catalog().map((f) => f.id));
  const slide = (s) => ({
    role: s.role, title: cut(s.title, 70), sub: cut(s.sub, 90), foco: known.has(s.foco) ? s.foco : "",
    note: cut(s.note, 26), short: cut(s.short, 26), antes: cut(s.antes, 60), keyword: cut(String(s.keyword || "").replace(/[^\p{L}\p{N}]/gu, "").toUpperCase(), 10),
  });
  if (p.kind === "rubro") {
    const x = rubros.byId.get(p.rubroId);
    if (!x || x.listo === false) return null;
    const s = slide((p.slides || [])[0] || {});
    // Sin título, o uno que no entra en el afiche: va el de siempre
    const title = s.title && designs.plainText(s.title).length <= 40 ? s.title : x.title;
    return { style: "rubro", rubro: x.id, kicker: "", slides: [{ role: "portada", title, sub: s.sub || x.sub, foco: "", keyword: "" }, { role: "cierre", title: "", sub: "", foco: "", keyword: x.key }] };
  }
  if (p.kind === "saludo") {
    const first = (p.slides || [])[0] || {};
    return { style: "libreta", cover: "titulo", coverText: "", kicker: cut(p.kicker || "FELICES FIESTAS", 30), slides: [{ ...slide(first), role: "saludo" }] };
  }
  let slides = (p.slides || []).map(slide);
  const portada = slides.find((s) => s.role === "portada");
  const cierre = slides.filter((s) => s.role === "cierre").pop();
  const pasos = slides.filter((s) => s.role === "paso").slice(0, 5);
  if (!portada || pasos.length < 2) return null;
  slides = [portada, ...pasos, ...(cierre ? [cierre] : [])];
  // Portada: la que pidió la IA si tiene lo que necesita; si no, el título solo
  let cover = designs.COVERS.includes(p.cover) ? p.cover : "titulo";
  const coverText = cut(String(p.coverText || ""), cover === "numero" ? 10 : 40);
  if ((cover === "numero" || cover === "tachado") && !coverText) cover = "titulo";
  if ((cover === "captura" || cover === "celular") && !portada.foco) cover = "titulo";
  return { style: "libreta", cover, coverText: cover === "numero" || cover === "tachado" ? coverText : "", kicker: cut(p.kicker, 30), totalLabel: cut(p.totalLabel, 16), totalValue: cut(p.totalValue, 10), slides };
}

// ─── Plan de la semana ─────────────────────────────
async function planWeek(db, { apiKey, bucket, render, by = "auto", note = "" }) {
  const cfg = { ...DEFAULTS, ...((await cfgRef(db).get()).data() || {}) };
  const ig = (await priv(db, "instagram").get()).data() || {};
  const now = Date.now();
  const stats = await mediaStats(db).catch(() => ({ posts: [], reels: [] }));
  const aprendizaje = await learning(db).catch((err) => { logger.warn("Redes: no se pudo leer lo aprendido", err); return null; });
  const recentSnap = await db.collection("ventra_ig_posts").orderBy("createdAt", "desc").limit(40).get();
  const recent = recentSnap.docs.map((d) => d.data()).filter((p) => p.status !== "rejected" && !p.repeatOf && !p.storyOf && !p.daily);
  const days = Array.from({ length: 8 }, (_, i) => { const a = arg(now + (i + 1) * DAY); return `${WEEKDAYS[a.weekday]} ${a.day}`; });
  const year = Number(arg(now).day.slice(0, 4));
  const fechas = [year, year + 1].flatMap(specialDates).filter((f) => { const t = Date.parse(`${f.fecha}T12:00:00-03:00`); return t > now && t < now + 9 * DAY; });
  // A qué rubros les toca el afiche de esta semana
  const rubroSnap = await db.collection("ventra_ig_posts").orderBy("createdAt", "desc").limit(250).get();
  const afiches = rubroSnap.docs.map((d) => d.data()).filter((p) => p.rubro && p.type !== "story" && p.status !== "rejected");
  const turno = rubros.pick(afiches.map((p) => p.rubro), cfg.rubros);
  // Cómo se ve hoy el perfil (lo archivado no cuenta) y lo que ya está programado
  const grid = await grilla.currentGrid(db, ig, { now }).catch((err) => { logger.warn("Redes: no se pudo leer la grilla", err); return []; });
  const content = JSON.stringify({
    pedido: `Armá ${cfg.carousels} carruseles (todos en estilo libreta: mezclá cómo se hace y consejos) y ${stats.reels.length ? cfg.reels : 0} reel reusado, ${turno.length} afiches por rubro (kind rubro: los de rubrosDeEstaSemana), más un saludo por cada fecha especial con saludo: true.`,
    ahora: `${WEEKDAYS[arg(now).weekday]} ${arg(now).day} ${arg(now).hour} h`,
    proximosDias: days,
    instruccionesDelDueno: [cfg.instructions, note].filter(Boolean).join("\n") || "ninguna",
    capturasDisponibles: shots.catalog(),
    rubrosDeEstaSemana: turno.map((x) => ({ rubroId: x.id, para: x.para, plan: x.plan, palabra: x.key, dibujo: x.dibujo, sirve: x.sirve, tituloBase: x.title, subBase: x.sub, titulosYaUsados: afiches.filter((p) => p.rubro === x.id).slice(0, 6).map((p) => p.title) })),
    reelsQueFuncionaron: stats.reels,
    publicacionesDeInstagram: stats.posts,
    publicacionesRecientes: recent.slice(0, 25).map((p) => ({ tipo: p.type, tema: cut(p.title || (p.caption || "").split("\n")[0], 100), reel: p.reuseOf || null, cuando: ms(p.publishAt) ? arg(ms(p.publishAt)).day : null, estado: p.status })),
    fechasEspeciales: fechas,
    grillaDelPerfil: grid.slice().reverse().map((x) => ({ familia: x.family, cuando: arg(x.at).day, programada: x.at > now })),
    aprendizaje,
  });
  const first = await askPlan(apiKey, content);
  // Revisión antes de guardar: si falla, se usa el primer plan tal cual
  const second = await reviewPlan(apiKey, content, first.out).catch((err) => { logger.warn("Redes: la revisión del plan falló", err); return null; });
  const out = second && Array.isArray(second.out.posts) && second.out.posts.length ? second.out : first.out;
  const usd = Math.round((first.usd + (second ? second.usd : 0)) * 10000) / 10000;
  const model = first.model;

  // Piloto automático: lo mismo que ig-borrador.js (aprobada con 12 h de anticipación, hasta 5 por semana)
  const autopilot = !!(ig.autopilot || {}).enabled;
  const taken = new Map(); // semana → publicaciones del feed ya ocupadas
  const feedIn = async (wk) => {
    if (taken.has(wk)) return taken.get(wk);
    const s = await db.collection("ventra_ig_posts").where("publishAt", ">=", ts(wk)).where("publishAt", "<", ts(wk + 7 * DAY)).get();
    const n = s.docs.map((d) => d.data()).filter((p) => ["approved", "processing", "published"].includes(p.status) && p.type !== "story").length;
    taken.set(wk, n);
    return n;
  };
  const planId = db.collection("ventra_social_plans").doc().id;
  const ids = [];
  const reelIds = new Set(stats.reels.map((r) => r.id));
  // Los afiches van primero: si la semana se llena, lo que espera aprobación es un carrusel
  const pend = new Set(turno.map((x) => x.id));
  const posts = (out.posts || []).filter((p) => p.kind !== "rubro" || pend.delete(p.rubroId));
  posts.sort((a, b) => (b.kind === "rubro") - (a.kind === "rubro"));
  const rubroStory = async (design, { status, when, storyOf }) => {
    const st = db.collection("ventra_ig_posts").doc();
    const x = rubros.byId.get(design.rubro);
    const buf = await render(designs.rubroStoryHtml(design), { width: designs.W, height: designs.STORY_H, quality: 92 });
    await st.set({
      type: "story", caption: "", media: [{ url: await upload(bucket, buf, `ventra_ig/${st.id}/1.jpg`), kind: "image" }], rubro: x.id, storyOf: storyOf || null, daily: !storyOf,
      title: `Historia: ${designs.plainText(design.slides[0].title)}`, note: `Historia para ${x.para.toLowerCase()}`, source: "plan", planId, by, networks: { facebook: { status: "pending" } }, crossPending: true, createdAt: admin.firestore.Timestamp.now(), tries: 0,
      status, publishAt: ts(when),
      ...(status === "approved" ? { approvedBy: AUTOPILOT_BY, approvedAt: admin.firestore.Timestamp.now() } : {}),
    });
    return st.id;
  };
  // Horario pedido por la IA y, para el feed, la familia de cada pieza: la grilla las reacomoda
  // entre esos mismos horarios para no repetir, y lo que igual repite espera al dueño
  const plan = posts.slice(0, 12).map((p, i) => {
    let when = Date.parse(`${String(p.day).slice(0, 10)}T${String(Math.max(0, Math.min(23, p.hour | 0))).padStart(2, "0")}:00:00-03:00`);
    if (!(when > now) || when > now + 9 * DAY) when = now + DAY;
    if (autopilot && when < now + AUTOPILOT.leadHours * 3600e3) when = now + AUTOPILOT.leadHours * 3600e3;
    const design = p.kind === "reel" ? null : cleanDesign(p);
    return { p, key: i, when, design, family: design ? designs.familyOf(design) : null };
  });
  const feed = plan.filter((x) => x.design);
  const arranged = grilla.arrange(grid, feed.map((x) => ({ key: x.key, family: x.family, when: x.when })));
  for (const x of feed) x.when = arranged.when.get(x.key);
  for (const { p, key, when: planned, design: planned_design, family } of plan) {
    try {
      let when = planned;
      const ref = db.collection("ventra_ig_posts").doc();
      const base = {
        caption: cut(p.caption, 2200), why: cut(p.why, 300), source: "plan", planId, by,
        networks: { facebook: { status: "pending" }, threads: { status: "pending", text: cut(p.threadsText || p.caption, THREADS_MAX) } },
        crossPending: true, createdAt: admin.firestore.Timestamp.now(), tries: 0,
      };
      let doc;
      if (p.kind === "reel") {
        if (!reelIds.has(p.reelId)) continue;
        doc = { ...base, type: "story", media: [], reuseOf: p.reelId, title: `Reel reusado ${p.reelId}`, note: `Reel que funcionó, otra vez: ${p.why || ""}`.slice(0, 300) };
      } else {
        const design = planned_design;
        if (!design) continue;
        const media = await renderPost(design, ref.id, { bucket, render });
        if (design.rubro) base.rubro = design.rubro;
        const rompe = arranged.broken.has(key);
        doc = { ...base, type: media.length > 1 ? "carousel" : "image", media, design, family, title: designs.plainText(design.slides[0].title),
          note: cut(`${rompe ? "Repite la familia de la grilla (anterior o de 3 atrás): espera tu aprobación. " : ""}${p.why || ""}`, 300) };
        if (rompe) doc.gridBreak = true;
      }
      // Lo que sale solo (piloto) necesita 12 h de anticipación y lugar en la semana
      let status = "draft";
      if (autopilot && !doc.gridBreak) {
        if (when < now + AUTOPILOT.leadHours * 3600e3) when = now + AUTOPILOT.leadHours * 3600e3;
        const wk = weekStart(when);
        const used = doc.type === "story" ? 0 : await feedIn(wk);
        if (doc.type === "story" || used < AUTOPILOT.perWeek) {
          status = "approved";
          if (doc.type !== "story") taken.set(wk, used + 1);
        }
      }
      await ref.set({
        ...doc, status, publishAt: ts(when),
        ...(status === "approved" ? { approvedBy: AUTOPILOT_BY, approvedAt: admin.firestore.Timestamp.now() } : {}),
      });
      ids.push(ref.id);
      // La historia del afiche. Si el afiche espera aprobación, la historia también
      if (doc.rubro) ids.push(await rubroStory(doc.design, { status, when: when + STORY_AFTER, storyOf: ref.id }));
    } catch (err) {
      logger.error("Redes: no se pudo armar una publicación del plan", err);
    }
  }
  // Una historia por día: los días que quedaron sin ninguna llevan el afiche de otro rubro (sin IA)
  if (ids.length && cfg.dailyStory !== false) {
    const span = Array.from({ length: 7 }, (_, i) => arg(now + (i + 1) * DAY).day);
    const at = (day, h) => Date.parse(`${day}T${h}:00:00-03:00`);
    const snap = await db.collection("ventra_ig_posts").where("publishAt", ">=", ts(at(span[0], "00"))).where("publishAt", "<", ts(at(span[6], "00") + DAY)).get();
    const con = new Set(snap.docs.map((d) => d.data()).filter((p) => p.type === "story" && ["draft", "approved", "processing", "published"].includes(p.status)).map((p) => arg(ms(p.publishAt)).day));
    const libres = span.filter((day) => !con.has(day) && at(day, "12") >= now + (autopilot ? AUTOPILOT.leadHours * 3600e3 : 0));
    const previas = rubroSnap.docs.map((d) => d.data()).filter((p) => p.rubro && p.status !== "rejected").map((p) => p.rubro);
    const elegidos = rubros.pick([...turno.map((x) => x.id), ...previas], libres.length);
    for (let i = 0; i < elegidos.length; i++) {
      try {
        ids.push(await rubroStory(cleanDesign({ kind: "rubro", rubroId: elegidos[i].id, slides: [] }), { status: autopilot ? "approved" : "draft", when: at(libres[i], "12") }));
      } catch (err) {
        logger.error("Redes: no se pudo armar la historia del día", err);
      }
    }
  }
  if (!ids.length) throw new Error("La IA armó el plan pero no salió ninguna publicación válida");
  await db.collection("ventra_social_plans").doc(planId).set({
    at: admin.firestore.Timestamp.now(), by, model, usd, resumen: cut(out.resumen, 800), posts: ids, autopilot, reviewed: !!second, learned: aprendizaje ? { piezas: aprendizaje.rendimientoDeLoQueArmaste.length, rechazadas: aprendizaje.rechazadasPorElDueno.length, temas: aprendizaje.preguntanPorPrivado.temas.length } : null,
  });
  return { planId, created: ids.length, ids, autopilot, usd, resumen: out.resumen || "" };
}

/** Cron diario: arma la semana cuando pasaron 6,5 días. Si falla, deja el plan anterior y mañana reintenta. */
async function dailyPlan(db, deps) {
  const ref = cfgRef(db);
  const cfg = { ...DEFAULTS, ...((await ref.get()).data() || {}) };
  if (!cfg.autoPlan) return { skipped: "apagado" };
  if (cfg.lastPlanAt && Date.now() - ms(cfg.lastPlanAt) < PLAN_EVERY) return { skipped: "ya se armó esta semana" };
  // Se marca antes para que dos corridas no armen dos planes
  await ref.set({ lastPlanAt: admin.firestore.Timestamp.now() }, { merge: true });
  try {
    const r = await planWeek(db, { ...deps, by: "auto" });
    await ref.set({ lastPlanId: r.planId, lastPlanError: null, lastPlanErrorAt: null }, { merge: true });
    if (deps.notify) {
      await deps.notify({
        title: "Redes de Ventra: semana armada",
        body: r.autopilot ? `Se programaron ${r.created} publicaciones para IG, Facebook y Threads.` : `Hay ${r.created} publicaciones para aprobar en ventra.store/instagram.`,
        url: "https://ventra.store/instagram", tag: "social-plan", push: true,
      }).catch(() => null);
    }
    return r;
  } catch (err) {
    await ref.set({ lastPlanAt: cfg.lastPlanAt || null, lastPlanError: cut(err.message || String(err), 300), lastPlanErrorAt: admin.firestore.Timestamp.now() }, { merge: true });
    if (deps.notify) {
      await deps.notify({ title: "Redes de Ventra: no se armó la semana", body: `${cut(err.message, 160)}. Queda el plan anterior y mañana se vuelve a intentar.`, url: "https://ventra.store/instagram", tag: "social-plan-error", push: true }).catch(() => null);
    }
    throw err;
  }
}

// ─── Antes de publicar: el video del reel reusado ──
/**
 * Copia un video a Storage y devuelve su link. Meta no acepta los links de su propio CDN
 * (los de Instagram): los rechaza en Instagram, Facebook y Threads.
 */
async function copyVideo(bucket, url, dest) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120e3) });
  if (!res.ok || !res.body) throw new Error(`Instagram no entregó el video (${res.status})`);
  const token = crypto.randomUUID();
  await pipeline(Readable.fromWeb(res.body), bucket.file(dest).createWriteStream({ resumable: false, metadata: { contentType: "video/mp4", metadata: { firebaseStorageDownloadTokens: token } } }));
  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}` : "https://firebasestorage.googleapis.com";
  return `${host}/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
}

/** El archivo de Instagram vence: se copia a Storage recién cuando le toca salir. */
async function prepareDue(db, { bucket } = {}) {
  const snap = await db.collection("ventra_ig_posts").where("status", "==", "approved").get();
  const due = snap.docs.filter((d) => d.data().reuseOf && !(d.data().media || []).length && ms(d.data().publishAt) <= Date.now() + 10 * 60e3);
  if (!due.length) return "nada";
  const ig = (await priv(db, "instagram").get()).data() || {};
  if (!ig.token) return "instagram sin conectar";
  for (const d of due) {
    const p = d.data();
    try {
      const own = await db.collection("ventra_ig_posts").where("mediaId", "==", p.reuseOf).limit(1).get();
      const file = own.empty ? null : (own.docs[0].data().media || []).find((m) => m.kind === "video");
      const info = await call(`https://graph.instagram.com/v25.0/${p.reuseOf}`, ig.token, "GET", { fields: "media_type,media_url,permalink,caption" });
      if (info.media_type !== "VIDEO" || !(file || info.media_url)) throw new Error("Ese reel ya no tiene video");
      const url = (file && file.url) || await copyVideo(bucket, info.media_url, `ventra_ig/${d.id}/1.mp4`);
      // En Facebook y Threads va con el texto del reel original si la IA no escribió uno
      await d.ref.set({ media: [{ url, kind: "video" }], caption: p.caption || info.caption || "", permalinkOf: info.permalink || null }, { merge: true });
    } catch (err) {
      await d.ref.set({ status: "failed", error: `No se pudo traer el reel: ${err.message}`, crossPending: false }, { merge: true });
    }
  }
  return `${due.length} reels listos`;
}

// ─── Graph API (Facebook y Threads) ────────────────
async function call(url, token, method, params = {}) {
  const u = new URL(url);
  u.searchParams.set("access_token", token);
  const opts = { method, signal: AbortSignal.timeout(60e3) };
  if (method === "GET") for (const [k, v] of Object.entries(params)) { if (v != null) u.searchParams.set(k, String(v)); }
  else { opts.headers = { "Content-Type": "application/json" }; opts.body = JSON.stringify(params); }
  const res = await fetch(u, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data && data.error)) {
    const e = (data && data.error) || {};
    throw Object.assign(new Error(e.error_user_msg || e.message || `Meta respondió ${res.status}`), { status: res.status, code: e.code });
  }
  return data;
}

/** Página de Facebook: historia, foto suelta, carrusel (fotos sin publicar + attached_media) o video. Devuelve el id del post. */
async function publishFacebook(fb, post) {
  const page = fb.pageId, t = fb.token;
  const images = (post.media || []).filter((m) => m.kind === "image");
  const video = (post.media || []).find((m) => m.kind === "video");
  const message = post.caption || "";
  if (video) return (await call(`${FB_GRAPH}/${page}/videos`, t, "POST", { file_url: video.url, description: message })).id;
  // Historia con imagen: la foto se sube sin publicar y sale como historia de la página (Threads no tiene historias)
  if (post.type === "story" && images.length) {
    const photo = await call(`${FB_GRAPH}/${page}/photos`, t, "POST", { url: images[0].url, published: false });
    const r = await call(`${FB_GRAPH}/${page}/photo_stories`, t, "POST", { photo_id: photo.id });
    return r.post_id || photo.id;
  }
  if (images.length === 1) { const r = await call(`${FB_GRAPH}/${page}/photos`, t, "POST", { url: images[0].url, message }); return r.post_id || r.id; }
  if (!images.length) throw Object.assign(new Error("La publicación no tiene archivos"), { final: true });
  const ids = [];
  for (const img of images.slice(0, 10)) ids.push((await call(`${FB_GRAPH}/${page}/photos`, t, "POST", { url: img.url, published: false })).id);
  return (await call(`${FB_GRAPH}/${page}/feed`, t, "POST", { message, attached_media: ids.map((id) => ({ media_fbid: id })) })).id;
}

/**
 * Threads, por pasos (los contenedores tardan en procesarse): crea los contenedores, y en las
 * vueltas siguientes publica cuando están FINISHED. Devuelve el estado nuevo de la red.
 */
async function stepThreads(th, post, net) {
  const t = th.token, me = th.userId;
  const images = (post.media || []).filter((m) => m.kind === "image");
  const video = (post.media || []).find((m) => m.kind === "video");
  const text = cut(net.text || post.caption || "", THREADS_MAX);
  if (!net.containerId) {
    let containerId;
    if (video) containerId = (await call(`${THREADS}/${me}/threads`, t, "POST", { media_type: "VIDEO", video_url: video.url, text })).id;
    else if (images.length === 1) containerId = (await call(`${THREADS}/${me}/threads`, t, "POST", { media_type: "IMAGE", image_url: images[0].url, text })).id;
    else if (images.length > 1) {
      const kids = [];
      for (const img of images.slice(0, 20)) kids.push((await call(`${THREADS}/${me}/threads`, t, "POST", { media_type: "IMAGE", image_url: img.url, is_carousel_item: true })).id);
      await sleep(5000);
      containerId = (await call(`${THREADS}/${me}/threads`, t, "POST", { media_type: "CAROUSEL", children: kids.join(","), text })).id;
    } else throw Object.assign(new Error("La publicación no tiene archivos"), { final: true });
    return { ...net, status: "processing", containerId, since: Date.now() };
  }
  const s = await call(`${THREADS}/${net.containerId}`, t, "GET", { fields: "status,error_message" });
  if (s.status === "ERROR" || s.status === "EXPIRED") throw Object.assign(new Error(`Threads rechazó el archivo: ${s.error_message || s.status}`), { final: true });
  if (s.status === "PUBLISHED") return { ...net, status: "published", at: Date.now() };
  if (s.status !== "FINISHED") {
    if (Date.now() - (net.since || 0) > 60 * 60e3) throw Object.assign(new Error("Threads tardó más de una hora en procesarla"), { final: true });
    return net;
  }
  const pub = await call(`${THREADS}/${me}/threads_publish`, t, "POST", { creation_id: net.containerId });
  const info = await call(`${THREADS}/${pub.id}`, t, "GET", { fields: "permalink" }).catch(() => ({}));
  return { ...net, status: "published", id: pub.id, permalink: info.permalink || null, at: Date.now() };
}

/** Threads: el token dura 60 días; se renueva cuando faltan menos de 20 (una vez por día como mucho). */
async function refreshThreads(db, th) {
  const now = Date.now();
  if (!th.token || ms(th.expiresAt) - now > 20 * DAY || now - ms(th.refreshTriedAt) < DAY) return th;
  await priv(db, "threads").set({ refreshTriedAt: admin.firestore.Timestamp.now() }, { merge: true });
  const r = await call("https://graph.threads.net/refresh_access_token", th.token, "GET", { grant_type: "th_refresh_token" });
  const next = { token: r.access_token, expiresAt: ts(now + (Number(r.expires_in) || 60 * 86400) * 1000) };
  await priv(db, "threads").set(next, { merge: true });
  return { ...th, ...next };
}

const LIVE = ["approved", "processing", "published", "failed"];
/** Lo aprobado cuya hora llegó sale también en Facebook y en Threads (cada 5 min, desde ventraIgTick). */
async function crossPost(db, { notify } = {}) {
  const snap = await db.collection("ventra_ig_posts").where("crossPending", "==", true).limit(20).get();
  if (snap.empty) return "nada";
  const fb = (await priv(db, "facebook").get()).data() || {};
  let th = (await priv(db, "threads").get()).data() || {};
  th = await refreshThreads(db, th).catch((err) => { logger.warn("Threads: no se pudo renovar el token", err.message); return th; });
  const out = [];
  for (const d of snap.docs) {
    const post = d.data();
    if (!LIVE.includes(post.status)) {
      if (["rejected"].includes(post.status)) await d.ref.set({ crossPending: false }, { merge: true });
      continue;
    }
    if (ms(post.publishAt) > Date.now() || !(post.media || []).length) continue;
    const nets = { ...(post.networks || {}) };
    for (const key of ["facebook", "threads"]) {
      const net = { ...(nets[key] || {}) };
      if (!["pending", "processing"].includes(net.status)) continue;
      const conn = key === "facebook" ? fb.token && fb.pageId : th.token && th.userId;
      if (!conn) { nets[key] = { ...net, status: "skipped", error: "Sin conectar" }; continue; }
      try {
        if (key === "facebook") {
          const id = await publishFacebook(fb, post);
          nets[key] = { ...net, status: "published", id, at: Date.now(), error: null };
        } else {
          nets[key] = { ...(await stepThreads(th, post, net)), error: null };
        }
      } catch (err) {
        const tries = (net.tries || 0) + 1;
        const final = tries >= 3 || !!err.final;
        nets[key] = { ...net, status: final ? "failed" : net.status, tries, error: cut(err.message, 300) };
        logger.warn(`Redes: ${key} falló`, d.id, err.message);
        if (final && notify) notify({ title: `${key === "facebook" ? "Facebook" : "Threads"}: no se pudo publicar`, body: cut(err.message, 200), url: "https://ventra.store/instagram", tag: `social-${key}-${d.id}`, push: true }).catch(() => null);
      }
      out.push(`${d.id} ${key}: ${nets[key].status}`);
    }
    const pending = Object.values(nets).some((n) => ["pending", "processing"].includes(n.status));
    await d.ref.set({ networks: nets, crossPending: pending }, { merge: true });
  }
  return out.join(", ") || "esperando";
}

// ─── Panel ─────────────────────────────────────────
async function overview(db) {
  const [cfgSnap, fbSnap, thSnap, lastPlan] = await Promise.all([
    cfgRef(db).get(), priv(db, "facebook").get(), priv(db, "threads").get(),
    db.collection("ventra_social_plans").orderBy("at", "desc").limit(1).get(),
  ]);
  const cfg = { ...DEFAULTS, ...(cfgSnap.data() || {}) };
  const fb = fbSnap.data() || {}, th = thSnap.data() || {};
  const iso = (t) => (ms(t) ? new Date(ms(t)).toISOString() : null);
  const lp = lastPlan.empty ? null : lastPlan.docs[0].data();
  return {
    autoPlan: !!cfg.autoPlan, carousels: cfg.carousels, reels: cfg.reels, rubros: cfg.rubros, instructions: cfg.instructions || "",
    lastPlanAt: iso(cfg.lastPlanAt), nextPlanAt: cfg.lastPlanAt ? new Date(ms(cfg.lastPlanAt) + PLAN_EVERY).toISOString() : null,
    lastPlanError: cfg.lastPlanError || null, lastPlanErrorAt: iso(cfg.lastPlanErrorAt),
    lastPlan: lp ? { at: iso(lp.at), resumen: lp.resumen || "", posts: (lp.posts || []).length, usd: lp.usd || 0 } : null,
    facebook: { connected: !!(fb.token && fb.pageId), name: fb.pageName || null },
    threads: { connected: !!(th.token && th.userId), username: th.username || null, expiresAt: iso(th.expiresAt) },
  };
}

const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
async function adminAction(db, body, user, deps) {
  const { action } = body || {};
  if (action === "socialConnect") {
    const token = String(body.token || "").trim();
    if (token.length < 40) throw bad("Pegá el token completo");
    if (body.network === "facebook") {
      // Sirve el token de la página o uno de usuario con la página (de ahí se saca el de la página, que no vence)
      const me = await call(`${FB_GRAPH}/me`, token, "GET", { fields: "id,name" }).catch((err) => { throw bad(`Facebook no aceptó el token: ${err.message}`); });
      let page = { id: me.id, name: me.name, token };
      const acc = await call(`${FB_GRAPH}/me/accounts`, token, "GET", { fields: "id,name,access_token", limit: 50 }).catch(() => null);
      // Un perfil personal no puede publicar: hace falta que el token incluya la página
      if (acc && !(acc.data || []).length) throw bad(`Ese token es del perfil personal de ${me.name} y no incluye ninguna página. Generalo de nuevo y, cuando Facebook pregunte, elegí la página de Ventra.`);
      if (acc) {
        const p = acc.data.find((x) => /ventra/i.test(x.name)) || acc.data[0];
        page = { id: p.id, name: p.name, token: p.access_token };
      }
      await priv(db, "facebook").set({ token: page.token, pageId: String(page.id), pageName: page.name || null, postsConnectedBy: user.email, postsConnectedAt: admin.firestore.Timestamp.now() }, { merge: true });
      return { name: page.name };
    }
    if (body.network === "threads") {
      const me = await call(`${THREADS}/me`, token, "GET", { fields: "id,username" }).catch((err) => { throw bad(`Threads no aceptó el token: ${err.message}`); });
      let expiresAt = ts(Date.now() + 59 * DAY);
      // Si es de corta duración (1 h), se cambia por uno de 60 días con la clave de la app
      if (body.appSecret) {
        const r = await call("https://graph.threads.net/access_token", token, "GET", { grant_type: "th_exchange_token", client_secret: String(body.appSecret).trim() }).catch(() => null);
        if (r && r.access_token) { await priv(db, "threads").set({ token: r.access_token }, { merge: true }); expiresAt = ts(Date.now() + (Number(r.expires_in) || 60 * 86400) * 1000); }
        else await priv(db, "threads").set({ token }, { merge: true });
      } else await priv(db, "threads").set({ token }, { merge: true });
      await priv(db, "threads").set({ userId: String(me.id), username: me.username || null, expiresAt, refreshTriedAt: null, connectedBy: user.email, connectedAt: admin.firestore.Timestamp.now() }, { merge: true });
      return { username: me.username };
    }
    throw bad("Red desconocida");
  }
  if (action === "socialDisconnect") {
    if (body.network === "threads") await priv(db, "threads").delete();
    // En Facebook solo se borra lo de publicar si el bot de la página no lo usa
    else if (body.network === "facebook") await priv(db, "facebook").set({ token: admin.firestore.FieldValue.delete(), pageId: admin.firestore.FieldValue.delete() }, { merge: true });
    return {};
  }
  if (action === "socialSettings") {
    const n = (v, lo, hi, d) => (v == null || v === "" ? d : Math.max(lo, Math.min(hi, Math.round(Number(v)) || d)));
    const patch = { autoPlan: !!body.autoPlan, carousels: n(body.carousels, 0, 5, DEFAULTS.carousels), reels: n(body.reels, 0, 2, DEFAULTS.reels), rubros: n(body.rubros, 0, 5, DEFAULTS.rubros), instructions: cut(body.instructions, 1000) };
    await cfgRef(db).set(patch, { merge: true });
    return patch;
  }
  if (action === "socialPlanNow") {
    const r = await planWeek(db, { ...deps, by: user.email, note: cut(body.note, 500) });
    await cfgRef(db).set({ lastPlanAt: admin.firestore.Timestamp.now(), lastPlanId: r.planId, lastPlanError: null }, { merge: true });
    return r;
  }
  throw bad("Acción desconocida");
}

module.exports = { renderPost, planWeek, dailyPlan, prepareDue, crossPost, overview, adminAction, cleanDesign, scoreOf, weekStart, specialDates, publishFacebook, stepThreads, PLAN_SCHEMA, systemPrompt, learning };
