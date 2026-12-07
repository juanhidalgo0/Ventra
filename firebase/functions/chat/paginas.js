// Páginas por rubro de ventra.store que los bots pueden pasar. Una sola lista: chat/paginas-rubro.json.
// Solo van las publicadas: primero se publica la web y después los bots.
const PAGES = require("./paginas-rubro.json");
const urlOf = (p) => `https://ventra.store${p.url}`;

/** Para los bots que escriben el link (web y WhatsApp) */
const LINKS_NOTE = `Páginas por rubro:
${PAGES.map((p) => `- ${p.dicen} → ${urlOf(p)} (Ventra ${p.plan})`).join("\n")}
- Primero contestá lo que preguntó. Si no sabés qué negocio tiene, terminá preguntándolo (una sola pregunta, abierta). Si ya lo dijo, no lo preguntes.
- Cuando sepas el rubro, pasale solo el link de su página: uno solo, y no lo repitas salvo que te lo pida. Si su rubro no está en la lista, pasale la página general de ese producto. Nunca escribas una dirección que no esté en esta lista o en la base.
- Si vende productos y no dijo dónde, preguntale si vende en un local, por internet o las dos. Si vende comida, si tiene mostrador o solo toma pedidos. En el local va Full; solo por internet o pedidos, Tienda.`;

/** Desde qué página escribe: si es de un rubro, ya se sabe sin preguntar */
const pageNote = (page) => {
  const p = PAGES.find((x) => x.page === page);
  return p ? `La persona escribe desde la página de este rubro: ${p.dicen}. No le preguntes qué negocio tiene ni le pases el link de esa misma página.` : "";
};

/** Para Instagram y Facebook: la IA elige el botón y el link lo pone el código */
const BUTTONS = Object.fromEntries(PAGES.map((p) => [p.id, { title: p.boton, url: urlOf(p) }]));
const BUTTONS_NOTE = PAGES.map((p) => `"${p.id}" (Ventra ${p.plan} para ${p.dicen})`).join(", ");

module.exports = { PAGES, LINKS_NOTE, pageNote, BUTTONS, BUTTONS_NOTE, VIEW_EVENTS: PAGES.map((p) => `view_${p.page}`) };
