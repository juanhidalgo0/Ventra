/**
 * Gift cards compradas en la página del comercio: el cliente paga con Mercado Pago (a la cuenta del comercio) y la tarjeta
 * le llega a su WhatsApp y a su email. La tarjeta en sí es un voucher (agenda-vouchers.js), el mismo que se vende en el local.
 *   POST agendaGift { storeId, item, buyer, phone, email, name, message } → { order, payUrl }
 *   POST agendaGift { storeId, order } → { status: 'pending' | 'paid', code? }  (la página pregunta al volver de pagar)
 *   agendaGiftHook ?s=<storeId>: aviso de Mercado Pago
 * El pedido vive en ventra_stores/{id}/agenda_gift_orders/{id} (solo la nube). Su id no se adivina: hace de clave.
 * WhatsApp: necesita la plantilla gift_card_lista (es_AR, utilidad) aprobada por Meta. Mientras tanto llega por email.
 * Prueba: node firebase/test/agenda-gifts.test.cjs
 */
const crypto = require("crypto");
const admin = require("firebase-admin");
const logger = require("firebase-functions/logger");
const agenda = require("./agenda");
const am = require("./agenda-mail");
const { sendEmail, keyOk, esc } = require("./mail-kit");
const { publicUrl } = require("./store-slugs");
const vouchers = require("./agenda-vouchers");

const WA_TEMPLATE = { name: "gift_card_lista", lang: "es_AR" };
const METHOD = "Mercado Pago (online)";
const EMAIL_RE = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]{2,}$/;
const STORE_RE = /^[A-Za-z0-9_-]{6,80}$/;
const ORDER_RE = /^[a-f0-9]{32}$/;
const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max);
const pesos = (n) => "$" + Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from(crypto.randomBytes(8), (n) => ABC[n % 32]).join("");
const showCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
const storeRefOf = (db, id) => db.collection("ventra_stores").doc(id);
const orderRefOf = (db, id, order) => storeRefOf(db, id).collection("agenda_gift_orders").doc(order);
const cardUrl = (store, code) => `${publicUrl(store.subdomain)}?regalo=${code}`;

/** io = { tokenFor(uid) → token de Mercado Pago del comercio } */
async function request(db, req, res, { tokenFor }) {
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });
  const b = req.body || {};
  const storeId = clean(b.storeId, 80);
  if (!STORE_RE.test(storeId)) return res.status(400).json({ error: "Comercio inválido" });

  if (b.order) {
    const id = clean(b.order, 40);
    const snap = ORDER_RE.test(id) ? await orderRefOf(db, storeId, id).get() : null;
    if (!snap || !snap.exists) return res.status(404).json({ error: "No encontramos esa compra" });
    const o = snap.data();
    return res.json({ status: o.status, ...(o.status === "paid" ? { code: o.code, phone: !!o.phone, email: !!o.email } : {}) });
  }

  const buyer = clean(b.buyer, 60), phone = clean(b.phone, 30), email = clean(b.email, 120).toLowerCase();
  const digits = phone.replace(/\D/g, "");
  if (buyer.length < 2) return res.status(400).json({ error: "Escribí tu nombre" });
  if (phone && (digits.length < 8 || digits.length > 15)) return res.status(400).json({ error: "Revisá tu WhatsApp" });
  if (email && !EMAIL_RE.test(email)) return res.status(400).json({ error: "Revisá tu email" });
  if (!phone && !email) return res.status(400).json({ error: "Dejanos tu WhatsApp o tu email para mandártela" });

  const snap = await storeRefOf(db, storeId).get();
  const store = snap.exists ? snap.data() : null;
  const gifts = store && store.agenda && store.agenda.gifts;
  if (!store || !store.claimed || !store.isPublished || !store.ownerUid || !store.agenda.enabled || !gifts || !gifts.enabled || !gifts.online) return res.status(404).json({ error: "Este comercio no está vendiendo gift cards online" });
  const acc = await db.collection("ventra_accounts").doc(store.ownerUid).get();
  if (acc.exists && acc.data().plan === "caja") return res.status(404).json({ error: "Este comercio no está vendiendo gift cards online" });
  const item = (gifts.items || []).find((x) => x.id === clean(b.item, 60) && x.active !== false);
  const amount = item ? Math.round(Number(item.price) || 0) : 0;
  // Los servicios y el precio salen siempre de la agenda del comercio, nunca de lo que manda la página
  const includes = ((item && item.includes) || []).map((i) => {
    const sv = (store.agenda.services || []).find((x) => x.id === i.serviceId && x.active !== false);
    return sv && i.qty > 0 ? { serviceId: i.serviceId, serviceName: sv.name || "", qty: Number(i.qty), price: Number(sv.price) || 0 } : null;
  });
  if (!(amount > 0) || !includes.length || includes.includes(null)) return res.status(400).json({ error: "Esa gift card ya no está disponible. Elegí otra." });

  const rate = db.collection("ventra_agenda_rate").doc("g_" + crypto.createHash("sha256").update(storeId + "|" + agenda.clientIp(req)).digest("hex").slice(0, 38));
  const hourAgo = Date.now() - 3600000;
  const recent = (((await rate.get()).data() || {}).at || []).filter((t) => t > hourAgo);
  if (recent.length >= 10) return res.status(429).json({ error: "Probaste muchas veces seguidas. Esperá un rato." });
  await rate.set({ at: recent.concat(Date.now()) });

  const token = await tokenFor(store.ownerUid).catch(() => null);
  if (!token) return res.status(409).json({ error: "El comercio no puede cobrar online ahora. Escribile por WhatsApp.", noMp: true });

  const order = crypto.randomBytes(16).toString("hex");
  const back = `https://tienda.ventra.store/${encodeURIComponent(store.subdomain || "")}?compra=${order}&mp=`;
  const ref = orderRefOf(db, storeId, order);
  await ref.set({
    status: "pending", amount, title: clean(item.name, 80) || "Gift card", includes, buyer, phone, email, name: clean(b.name, 60), message: clean(b.message, 160),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  try {
    const pref = await agenda.mpPreference(token, {
      items: [{ title: `Gift card: ${item.name} · ${store.businessName || ""}`.slice(0, 250), quantity: 1, unit_price: amount, currency_id: "ARS" }],
      external_reference: `gift|${storeId}|${order}`,
      notification_url: `https://us-central1-ventra-9cba5.cloudfunctions.net/agendaGiftHook?s=${encodeURIComponent(storeId)}`,
      back_urls: { success: `${back}ok`, pending: `${back}pending`, failure: `${back}fail` },
      auto_return: "approved",
      // Solo medios que se acreditan al momento: la tarjeta llega apenas paga
      payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "atm" }] },
      expires: true,
      expiration_date_to: new Date(Date.now() + 3600000).toISOString(),
      statement_descriptor: String(store.businessName || "VENTRA").slice(0, 22),
    });
    return res.json({ order, payUrl: pref.init_point });
  } catch (err) {
    logger.warn("Gift card: no se pudo crear el link de pago", { storeId, err: err.message });
    await ref.delete().catch(() => {});
    return res.status(503).json({ error: "No se pudo abrir Mercado Pago. Probá de nuevo en un momento." });
  }
}

/**
 * Aviso de Mercado Pago. No se le cree: se consulta el pago con el token del comercio. Se puede repetir sin crear dos tarjetas.
 * Devuelve { outcome: 'sold' | 'double' | 'voided', ... } o null si no hay nada para hacer.
 */
async function payHook(db, req, { tokenFor }) {
  const q = req.query || {}, b = req.body || {};
  const storeId = clean(q.s, 80);
  const topic = q.type || q.topic || b.type || b.topic;
  const paymentId = clean(q["data.id"] || (b.data && b.data.id) || (topic === "payment" ? q.id : ""), 40);
  if (!STORE_RE.test(storeId) || topic !== "payment" || !/^\d+$/.test(paymentId)) return null;
  const snap = await storeRefOf(db, storeId).get();
  const store = snap.exists ? snap.data() : null;
  const token = store && store.ownerUid ? await tokenFor(store.ownerUid) : null;
  if (!token) return null;
  const r = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Mercado Pago respondió ${r.status} al consultar el pago ${paymentId}`);
  const p = await r.json();
  const [tag, refStore, orderId] = String(p.external_reference || "").split("|");
  if (tag !== "gift" || refStore !== storeId || !ORDER_RE.test(orderId || "")) return null;
  const ref = orderRefOf(db, storeId, orderId);
  const today = agenda.localNow().dateKey;
  return db.runTransaction(async (tx) => {
    const os = await tx.get(ref);
    if (!os.exists) return null;
    const o = os.data();
    // Se devolvió la plata o el banco la desconoció: la tarjeta deja de servir
    if (p.status === "refunded" || p.status === "charged_back") {
      if (o.status !== "paid" || o.paymentId !== String(p.id) || o.refunded) return null;
      tx.update(vouchers.refOf(db, storeId, o.code), { active: false, sales: [] });
      tx.update(ref, { refunded: true });
      return { outcome: "voided", ownerUid: store.ownerUid, store, order: o };
    }
    if (p.status !== "approved" || p.currency_id !== "ARS" || !(Number(p.transaction_amount) >= o.amount)) return null;
    if (o.status === "paid") {
      if (o.paymentId === String(p.id) || (o.extra || []).includes(String(p.id))) return null; // aviso repetido
      tx.update(ref, { extra: [...(o.extra || []), String(p.id)] });
      return { outcome: "double", ownerUid: store.ownerUid, store, order: o };
    }
    const code = newCode();
    tx.set(vouchers.refOf(db, storeId, code), {
      code, kind: "gift", active: true, online: true, createdAt: Date.now(), uses: {},
      title: o.title, price: o.amount, includes: o.includes, credits: Object.fromEntries(o.includes.map((i) => [i.serviceId, i.qty])), period: 1, name: o.name || o.buyer, from: o.name ? o.buyer : "", message: o.message || "",
      phone: o.phone, phoneKey: "", validUntil: agenda.addDays(today, 365),
      sales: [{ id: `mp${p.id}`, dateKey: today, at: Date.now(), amount: o.amount, method: METHOD, concept: `Gift card ${o.title}` }],
    });
    tx.update(ref, { status: "paid", code, paymentId: String(p.id), paidAt: admin.firestore.FieldValue.serverTimestamp() });
    return { outcome: "sold", ownerUid: store.ownerUid, storeId, orderId, store, order: { ...o, code } };
  });
}

/** El email con la tarjeta, para quien la compró */
function mailFor(store, o) {
  const biz = store.businessName || "el comercio";
  const color = /^#[0-9a-f]{6}$/i.test(store.brandColor || store.primaryColor || "") ? store.brandColor || store.primaryColor : "#167160";
  const url = cardUrl(store, o.code);
  const gift = !!o.name;
  const share = `https://wa.me/?text=${encodeURIComponent(`¡Te hago un regalo! 🎁 ${o.title} en ${biz}\n${url}`)}`;
  const subject = `Tu gift card de ${biz}: ${o.title}`;
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;background:#F6F2EC;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1C2723">
${am.preheader(esc(`Código ${showCode(o.code)}. Ya la podés ${gift ? "regalar" : "usar"}.`))}
<div style="max-width:480px;margin:0 auto;padding:28px 16px">
  <div style="background:#fff;border-radius:20px;padding:28px 24px;border:1px solid #E4DDD1">
    <h1 style="margin:0 0 18px;font-size:22px;line-height:1.25">${esc(o.buyer.split(" ")[0])}, acá está tu gift card</h1>
    <div style="background:${color};border-radius:18px;padding:22px;color:#fff">
      <p style="margin:0;font-size:14px;font-weight:600">${esc(biz)}</p>
      <p style="margin:22px 0 0;font-size:27px;font-weight:800;line-height:1.15">${esc(o.title)}</p>
      ${gift ? `<p style="margin:4px 0 0;font-size:14px">Para ${esc(o.name)}</p>` : ""}
      <p style="margin:14px 0 0;font-size:19px;font-weight:700;letter-spacing:2px;font-family:Menlo,Consolas,monospace">${showCode(o.code)}</p>
    </div>
    ${o.message ? `<p style="margin:16px 0 0;font-size:16px;line-height:1.5">“${esc(o.message)}”</p>` : ""}
    <a href="${esc(url)}" style="display:block;text-align:center;background:${color};color:#fff;text-decoration:none;font-weight:600;border-radius:999px;padding:14px;margin-top:20px">Ver la tarjeta</a>
    ${gift ? `<a href="${esc(share)}" style="display:block;text-align:center;border:1px solid #D9D2C6;color:${color};text-decoration:none;font-weight:600;border-radius:999px;padding:13px;margin-top:10px">Enviársela por WhatsApp</a>` : ""}
    <p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:#56655F">Al reservar el turno se pone el código y ya figura pago. Vale por un año.</p>
  </div>
  <p style="margin:16px 0 0;font-size:11.5px;color:#8A958F;text-align:center">${am.noReplyNote(store)}Recibís este email porque compraste una gift card en ${esc(biz)}.</p>
</div></body></html>`;
  const text = `${o.buyer.split(" ")[0]}, acá está tu gift card de ${biz}: ${o.title}.\n\nCódigo: ${showCode(o.code)}\n${o.message ? `"${o.message}"\n` : ""}\nVerla o compartirla: ${url}\n\nAl reservar el turno se pone el código y ya figura pago. Vale por un año.`;
  return { from: am.fromFor(store), to: o.email, subject, html, text, ...am.replyFields(store) };
}

/** Manda la tarjeta por lo que dejó (email, WhatsApp o los dos). Si uno falla, el otro sale igual. */
async function deliver(db, sold, { resendKey, waToken, whatsapp, send = sendEmail }) {
  const { store, storeId, orderId, order: o } = sold;
  const out = {};
  const jobs = [];
  if (o.email && keyOk(resendKey)) {
    const msg = mailFor(store, o);
    jobs.push(send(resendKey, msg).catch(() => send(resendKey, msg)).then(() => { out.mail = "sent"; }).catch((err) => { out.mail = "failed"; logger.error("Gift card: no salió el email", { storeId, orderId, err: err.message }); }));
  }
  const to = o.phone && whatsapp.waNumber(o.phone);
  if (to && whatsapp.configured(waToken)) {
    const params = [o.buyer.split(" ")[0], o.title, store.businessName || "el comercio", showCode(o.code), cardUrl(store, o.code)];
    jobs.push(whatsapp.sendTemplate(waToken, to, WA_TEMPLATE, params).then(() => { out.wa = "sent"; }).catch((err) => { out.wa = "failed"; logger.warn("Gift card: no salió el WhatsApp", { storeId, orderId, err: err.message }); }));
  }
  await Promise.all(jobs);
  if (jobs.length) await orderRefOf(db, storeId, orderId).update({ delivery: out }).catch(() => {});
  return out;
}

module.exports = { request, payHook, deliver, mailFor, pesos, WA_TEMPLATE };
