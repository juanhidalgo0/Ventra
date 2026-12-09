/**
 * Carta en otros idiomas (tienda del QR de la mesa): nombre y descripción de cada plato en inglés y
 * portugués. La pide el salón de la caja (gastro → "Traducir la carta"); el resultado se guarda en la
 * configuración de la tienda (menuI18n) y el cliente elige el idioma en la carta. Cada plato cuenta 1.
 */
const TRANSLATE_MAX = 80;
const clip = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

const SYSTEM = [
  "Traducís la carta de un restaurante argentino para turistas, al inglés (en) y al portugués de Brasil (pt).",
  "Reglas:",
  "- Nombres propios de platos que el turista busca tal cual (milanesa, empanada, provoleta, choripán, dulce de leche, chimichurri, fernet) se dejan en castellano y se agrega entre paréntesis una explicación muy corta. Ej.: \"Milanesa napolitana (breaded beef with ham, tomato sauce and cheese)\".",
  "- Marcas y nombres de bebidas comerciales no se traducen (Coca-Cola, Quilmes).",
  "- Medidas y tamaños se respetan (1/2 kg, 500 ml, grande).",
  "- Descripción: traducción natural y breve. Si no hay descripción, devolvé cadena vacía.",
  "- No inventes ingredientes que no estén en el nombre o la descripción.",
].join("\n");

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          i: { type: "integer" },
          en: { type: "object", properties: { n: { type: "string" }, d: { type: "string" } }, required: ["n", "d"], additionalProperties: false },
          pt: { type: "object", properties: { n: { type: "string" }, d: { type: "string" } }, required: ["n", "d"], additionalProperties: false },
        },
        required: ["i", "en", "pt"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
};

function translateCount(body) {
  return Math.min(TRANSLATE_MAX, (Array.isArray(body && body.items) ? body.items : []).filter((x) => clip(x && x.name, 120)).length);
}

async function translateMenu(client, body, { jsonCall, AiError, model }) {
  const list = (Array.isArray(body.items) ? body.items : []).slice(0, TRANSLATE_MAX)
    .map((x, i) => ({ i, n: clip(x && x.name, 120), d: clip(x && x.desc, 300), c: clip(x && x.category, 60) })).filter((x) => x.n);
  if (!list.length) throw new AiError(400, "EMPTY", "No hay platos para traducir.");
  const { out, usage } = await jsonCall(client, {
    model, max_tokens: 12000,
    output_config: { format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: "user", content: list.map((x) => `${x.i}. ${x.n}${x.c ? ` [${x.c}]` : ""}${x.d ? ` — ${x.d}` : ""}`).join("\n") }],
  });
  const byI = new Map((out.items || []).map((x) => [x.i, x]));
  const items = list.map((x) => {
    const t = byI.get(x.i);
    const pick = (l) => (t && t[l] && clip(t[l].n, 160) ? { n: clip(t[l].n, 160), d: clip(t[l].d, 400) } : null);
    return { i: x.i, en: pick("en"), pt: pick("pt") };
  });
  return { result: { items }, usage, count: items.filter((x) => x.en || x.pt).length };
}

module.exports = { translateMenu, translateCount, TRANSLATE_MAX };
