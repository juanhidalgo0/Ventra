// ═══════════════════════════════════════════════════
// Ventra Conecta: CRM de WhatsApp, Instagram y Facebook para los comercios (docs/prompt-ventra-conecta.md).
// Etapa 0 (18/12): la base — datos (db.js), canales (channels/), motor (engine.js), IA (ai.js), acciones (actions.js).
// Reemplaza al bot de Instagram por comercio (ig-store.js), que nunca se publicó.
// Prueba: desde firebase/  node test/conecta.test.cjs  (con el emulador de Firestore; ver el archivo)
// ═══════════════════════════════════════════════════
const D = require("./db");
const engine = require("./engine");
const actions = require("./actions");
const ai = require("./ai");
const { CHANNELS, channel } = require("./channels");

module.exports = {
  ...D,
  CHANNELS, channel,
  LIMITS: engine.LIMITS, HANDOFF_NOTICE: engine.HANDOFF_NOTICE, MENTION_THANKS: engine.MENTION_THANKS,
  route: engine.route, processInbox: engine.processInbox, tick: engine.tick, botCan: engine.botCan, active: engine.active,
  connectToken: actions.connectToken, connectLink: actions.connectLink, connectCallback: actions.connectCallback,
  adminAction: actions.adminAction, storeAction: actions.storeAction, view: actions.view,
  systemFor: ai.systemFor, historyFrom: ai.historyFrom,
};
