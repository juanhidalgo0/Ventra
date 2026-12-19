// Limpieza de textos común a todos los canales. Las funciones viven en instagram.js (el bot de Ventra) y se piden
// al usarlas: instagram.js también pide Conecta (para repartir el webhook) y así no se arma un círculo al cargar.
const ig = () => require("../instagram");

module.exports = {
  /** Saca el markdown que se le escape a la IA */
  plain: (t) => ig().plain(t),
  /** Corta a cierto tamaño en bytes (Instagram y Messenger miden en bytes UTF-8) */
  clipBytes: (t, max) => ig().clipBytes(t, max),
  /** Solo emojis o signos */
  onlyEmoji: (t) => ig().onlyEmoji(t),
  /** Solo etiquetas a otras cuentas */
  onlyMentions: (t) => ig().onlyMentions(t),
  /** Links de las fotos de un mensaje de Instagram o Messenger (hasta 3) */
  imageUrls: (list) => (Array.isArray(list) ? list : []).filter((a) => a && a.type === "image" && a.payload && /^https:\/\//.test(String(a.payload.url || ""))).map((a) => String(a.payload.url)).slice(0, 3),
};
