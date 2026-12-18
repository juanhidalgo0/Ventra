// Canales de Conecta. Cada uno exporta la misma forma (ver instagram.js):
//   id, label, windowMs, markdown, comments, handle(cfg)
//   parseEntry(entry) → { account, events }   eventos: message | echo | comment
//   send(secret, peer, text) → { id }          privateReply / replyComment si tiene comentarios
//   identify(token), refuse(db, id), subscribe(token), refresh(secret), newComments(...)
// Etapa 0: Instagram. Etapa 1: Facebook. Después: WhatsApp por Kapso (wa), chat web (web), Telegram (tg).
const CHANNELS = {
  ig: require("./instagram"),
  fb: require("./facebook"),
};

function channel(id) {
  const ch = CHANNELS[id];
  if (!ch) throw Object.assign(new Error(`Canal desconocido: ${id}`), { status: 400 });
  return ch;
}

module.exports = { CHANNELS, channel };
