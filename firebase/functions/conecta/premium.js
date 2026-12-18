// ═══════════════════════════════════════════════════
// Conecta es una función premium (extras.js, clave "conecta"): todo junto, la bandeja de mensajes, los bots de
// Instagram, Facebook y el chat web, y las publicaciones automáticas. Anda si Ventra lo habilitó al comercio
// (ventra_conecta/{storeId}.allowed) Y la cuenta del dueño la tiene: prueba gratis de 7 días que empieza el dueño
// desde la app, paga o regalada por Ventra (extras.{conecta}.manual = "on").
// ═══════════════════════════════════════════════════
const extras = require("../extras");

const KEY = "conecta";
const base = () => ({ name: extras.EXTRAS[KEY].name, price: extras.EXTRAS[KEY].price });

/** Estado premium (lo que ve el dueño): { on, why, until, price, name }. Sin cuenta: apagado. */
async function of(db, cfg, now = Date.now()) {
  const uid = cfg && cfg.ownerUid;
  const acc = uid ? (await db.collection("ventra_accounts").doc(uid).get()).data() : null;
  if (!acc) return { on: false, why: null, until: null, ...base() };
  const v = extras.view(acc, KEY, now);
  return { on: v.on, why: v.why, until: v.until || null, price: v.price, name: v.name };
}

/** Empieza la prueba de 7 días (una sola vez por cuenta). */
async function startTrial(db, cfg, now = Date.now()) {
  if (!cfg || !cfg.ownerUid) throw Object.assign(new Error("No encontramos la cuenta del comercio"), { status: 404 });
  await extras.startTrial(db, cfg.ownerUid, KEY, now);
  return of(db, cfg, now);
}

const lockedMessage = (p) => `${p.name} es una función premium. Sumala para seguir usándola.`;

module.exports = { KEY, of, startTrial, lockedMessage };
