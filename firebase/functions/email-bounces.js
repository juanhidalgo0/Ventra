// ═══════════════════════════════════════════════════
// Emails de turnos que no llegan: Resend avisa (webhook) que la dirección no existe y se marca en el turno
// (emailBounce). La agenda lo muestra, ventraBookingWritten le avisa al dueño y no se le manda nada más a esa dirección.
// El turno se encuentra por las etiquetas "store" y "booking" que lleva cada email (agenda-emails.js, email-reminders.js).
// ═══════════════════════════════════════════════════
const crypto = require("crypto");
const admin = require("firebase-admin");

const TOLERANCE_S = 300;

/** Firma de Resend (Svix): HMAC-SHA256 de "<id>.<fecha>.<cuerpo>" con el secreto whsec_… del webhook */
function signed(headers, raw, secret, nowMs = Date.now()) {
  const id = String(headers["svix-id"] || ""), at = String(headers["svix-timestamp"] || ""), given = String(headers["svix-signature"] || "");
  if (!id || !at || !given || !raw || !String(secret || "").startsWith("whsec_")) return false;
  if (!(Math.abs(nowMs / 1000 - Number(at)) <= TOLERANCE_S)) return false;
  const want = crypto.createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${at}.`).update(raw).digest();
  return given.split(" ").some((s) => {
    if (!s.startsWith("v1,")) return false;
    const got = Buffer.from(s.slice(3), "base64");
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}

/** Etiquetas del email: Resend las manda como objeto o como lista */
const tagOf = (tags, name) => String((Array.isArray(tags) ? (tags.find((t) => t && t.name === name) || {}).value : (tags || {})[name]) || "");

/** El turno y la dirección que no existen, o null. Los rebotes pasajeros (casilla llena, servidor caído) no cuentan. Pura. */
function bounceOf(event) {
  const d = (event && event.data) || {};
  const dead = event && ((event.type === "email.bounced" && (d.bounce || {}).type === "Permanent") || event.type === "email.suppressed");
  if (!dead) return null;
  const storeId = tagOf(d.tags, "store"), bookingId = tagOf(d.tags, "booking");
  const email = String((Array.isArray(d.to) ? d.to[0] : d.to) || "").trim().toLowerCase();
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(storeId) || !/^[A-Za-z0-9_-]{2,60}$/.test(bookingId) || !email) return null;
  return { storeId, bookingId, email };
}

async function handle(db, req, res, { secret, nowMs = Date.now() }) {
  if (req.method !== "POST") return res.status(405).send("");
  if (!signed(req.headers || {}, req.rawBody, secret, nowMs)) return res.status(401).send("");
  const x = bounceOf(req.body);
  if (!x) return res.status(200).send("ok");
  const ref = db.collection("ventra_stores").doc(x.storeId).collection("bookings").doc(x.bookingId);
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    const b = cur.exists ? cur.data() : null;
    // Si ya corrigió el email, el rebote del viejo no importa
    if (!b || String(b.customerEmail || "").toLowerCase() !== x.email || (b.emailBounce || {}).email === x.email) return;
    tx.update(ref, { emailBounce: { email: x.email, at: admin.firestore.Timestamp.fromMillis(nowMs) } });
  });
  return res.status(200).send("ok");
}

module.exports = { signed, bounceOf, handle };
