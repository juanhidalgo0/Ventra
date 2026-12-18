// ═══════════════════════════════════════════════════
// Ventra Conecta: dónde se guarda cada cosa (ver docs/prompt-ventra-conecta.md, 4.1).
//
//   ventra_conecta/{storeId}                          config visible para el comercio (canales, IA, info). Sin tokens.
//     /conversations/{convId}                         una charla por cliente y canal (convId = "{canal}_{idDelCliente}")
//       /messages/{msgId}                             los mensajes de la charla
//     /contacts/{contactId}                           el contacto, con sus identidades por canal
//     /activity/{id}                                  registro de actividad (quién hizo qué)
//     /usage/{AAAA-MM}                                gasto de la IA y contadores del mes
//     /botsent/{sha1}                                 textos que mandó el bot (para reconocer su eco)
//   ventra_conecta_private/{storeId}                  tokens por canal (nadie lo lee desde la app)
//   ventra_conecta_accounts/{canal}_{idExterno}       de qué comercio es cada cuenta de un canal
//   ventra_conecta_inbox/{id}                         lo que entró de los webhooks, para procesarlo una sola vez
//
// storeId = el de ventra_stores (como la agenda, la tienda y Kapso). La config guarda ownerUid para llegar
// a la cuenta (cobro, avisos), a Neon y a Mercado Pago.
// ═══════════════════════════════════════════════════
const crypto = require("crypto");
const admin = require("firebase-admin");

const ROOT = "ventra_conecta";
const PRIVATE = "ventra_conecta_private";
const ACCOUNTS = "ventra_conecta_accounts";
const INBOX = "ventra_conecta_inbox";
const DAY = 864e5;

const root = (db, sid) => db.collection(ROOT).doc(String(sid));
const priv = (db, sid) => db.collection(PRIVATE).doc(String(sid));
const convRef = (db, sid, cid) => root(db, sid).collection("conversations").doc(String(cid));
const msgsOf = (db, sid, cid) => convRef(db, sid, cid).collection("messages");
const contactRef = (db, sid, id) => root(db, sid).collection("contacts").doc(String(id));
const accountRef = (db, ch, extId) => db.collection(ACCOUNTS).doc(`${ch}_${extId}`);

const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || 0);
const TZ = "America/Argentina/Buenos_Aires";
const monthKey = (at = Date.now()) => new Date(at).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
const dayKey = (at = Date.now()) => new Date(at).toLocaleDateString("en-CA", { timeZone: TZ });
const hash = (s) => crypto.createHash("sha1").update(String(s)).digest("hex");
const TS = () => admin.firestore.Timestamp;
const FV = () => admin.firestore.FieldValue;
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

/** Id de la charla de un cliente en un canal. Los comentarios que esperan a una persona: "{canal}c_{idComentario}". */
const convIdOf = (ch, peer) => `${ch}_${peer}`;
const commentConvId = (ch, commentId) => `${ch}c_${commentId}`;

// ─── De qué comercio es una cuenta de un canal (el webhook lo pide en cada evento: 60 s en memoria) ───
const ownerCache = new Map();
async function storeOfAccount(db, ch, extId) {
  const key = `${ch}_${extId || ""}`;
  if (!extId) return null;
  const hit = ownerCache.get(key);
  if (hit && Date.now() - hit.at < 60e3) return hit.storeId;
  const snap = await accountRef(db, ch, extId).get();
  const storeId = (snap.exists && snap.data().storeId) || null;
  ownerCache.set(key, { storeId, at: Date.now() });
  return storeId;
}
const forgetAccount = (ch, extId) => ownerCache.delete(`${ch}_${extId}`);

/**
 * El comercio (ventra_stores) de una cuenta de Ventra: el mismo criterio que la sesión de la tienda en index.js
 * (primero el que tiene dirección web, después el más reciente). null si todavía no tiene.
 */
async function storeIdForUid(db, uid) {
  if (!uid) return null;
  const snap = await db.collection("ventra_stores").where("ownerUid", "==", String(uid)).get();
  const upd = (d) => ms(d.data().updatedAt);
  const docs = snap.docs.sort((a, b) => (Number(!!b.data().subdomain) - Number(!!a.data().subdomain)) || (upd(b) - upd(a)));
  return docs.length ? docs[0].id : null;
}

/** Anota algo en el registro de actividad. by: correo de quien lo hizo, "bot" o "dueño". */
const logActivity = (db, sid, entry) => root(db, sid).collection("activity").add({ ...entry, at: TS().now() });

/** Gasto del mes (US$) y contadores. */
const usageRef = (db, sid, at) => root(db, sid).collection("usage").doc(monthKey(at));
const addUsage = (db, sid, cost, field) => usageRef(db, sid).set({
  costUsd: FV().increment(cost || 0),
  ...(field ? { [field]: FV().increment(1) } : {}),
  updatedAt: FV().serverTimestamp(),
}, { merge: true });

/** Textos que mandó el bot o un empleado desde Ventra: su eco no se toma como respuesta a mano desde el celular. */
const markSent = (db, sid, text) => root(db, sid).collection("botsent").doc(hash(String(text).trim())).set({ at: TS().now() });
async function wasSent(db, sid, text, withinMs = 10 * 60e3) {
  if (!text) return false;
  const s = await root(db, sid).collection("botsent").doc(hash(String(text).trim())).get();
  return s.exists && Date.now() - ms(s.data().at) < withinMs;
}

module.exports = {
  ROOT, PRIVATE, ACCOUNTS, INBOX, DAY,
  root, priv, convRef, msgsOf, contactRef, accountRef, usageRef,
  ms, monthKey, dayKey, hash, TS, FV, bad, convIdOf, commentConvId,
  storeOfAccount, forgetAccount, storeIdForUid, logActivity, addUsage, markSent, wasSent,
};
