// Piezas comunes de los emails de la agenda (agenda-emails.js y email-reminders.js)
const FROM_ADDRESS = "turnos@ventra.store";
const EMAIL_RE = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]{2,}$/;

/**
 * Texto que muestra la notificación del celular. El relleno invisible evita que Gmail la complete con el resto del
 * correo. `text` ya viene escapado.
 */
const preheader = (text) => `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${text}${"&#847;&zwnj;&nbsp;".repeat(100)}</div>`;

/** Remitente: "Barbería vía Ventra". El propio Ventra va sin el "vía". */
function fromFor(store) {
  const name = String(store.businessName || "Turnos").replace(/["<>\r\n]/g, "").slice(0, 60).trim() || "Turnos";
  return `${/^ventra$/i.test(name) ? name : `${name} vía Ventra`} <${FROM_ADDRESS}>`;
}

/** Email del comercio para las respuestas (Agenda → Configurar). turnos@ventra.store no recibe correo. */
function replyOf(store) {
  const e = String((store.agenda || {}).replyEmail || "").trim().toLowerCase();
  return EMAIL_RE.test(e) ? e : "";
}
const replyFields = (store) => (replyOf(store) ? { reply_to: replyOf(store) } : {});
/** Aviso para el pie cuando las respuestas no le llegan a nadie */
const noReplyNote = (store) => (replyOf(store) ? "" : "No respondas este correo: no lo lee nadie. ");

/** Link del turno que abre directo en "cambiar" o "cancelar" (la página lee ?hacer=) */
function actionLink(url, what) {
  const [base, hash] = String(url).split("#");
  return `${base}${base.includes("?") ? "&" : "?"}hacer=${what}${hash ? `#${hash}` : ""}`;
}

const mapsOf = (store) => (store.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.address)}` : "");

/** Dos botones chicos, uno al lado del otro: [[texto, url], [texto, url]] (urls ya escapadas) */
const pairHtml = (pair, color) => `<table role="presentation" width="100%" style="border-collapse:separate;border-spacing:0;margin:10px 0 0"><tr>${pair.map(([t, u], i) =>
  `<td width="50%" style="padding:${i ? "0 0 0 5px" : "0 5px 0 0"}"><a href="${u}" style="display:block;text-align:center;border:1px solid #D9D2C6;border-radius:999px;padding:12px 4px;font-size:14.5px;font-weight:600;text-decoration:none;color:${i ? "#B42318" : color}">${t}</a></td>`).join("")}</tr></table>`;

/** Usuario de Instagram del comercio (lo pueden haber cargado con @ o como link), o "" */
function igOf(store) {
  const u = String(store.instagram || "").trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
  return /^[A-Za-z0-9._]{1,30}$/.test(u) ? u : "";
}
const igHtml = (store, color) => (igOf(store) ? `<a href="https://instagram.com/${igOf(store)}" style="display:block;text-align:center;color:#56655F;text-decoration:none;font-size:13.5px;padding:10px 0 0">Seguinos en <b style="color:${color}">@${igOf(store)}</b></a>` : "");

module.exports = { igOf, igHtml, preheader, fromFor, replyOf, replyFields, noReplyNote, actionLink, mapsOf, pairHtml };
