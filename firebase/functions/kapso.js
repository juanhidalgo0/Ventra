// ═══════════════════════════════════════════════════
// Kapso (proveedor aprobado por Meta): conecta el WhatsApp propio de cada comercio para el bot de turnos
// (agenda-bot.js) sin que Ventra tenga que ser proveedor de Meta.
//
// - Cada comercio es un "customer" de Kapso con external_customer_id = storeId.
// - connect() arma el link donde el comercio conecta su WhatsApp Business (coexistencia: sigue en su celular).
// - hook() recibe los avisos firmados: mensajes, respuestas del dueño a mano, número conectado o desconectado.
// Mandar mensajes usa el mismo formato que Meta, por api.kapso.ai.
// ═══════════════════════════════════════════════════
const crypto = require("crypto");
const bot = require("./agenda-bot");
const billing = require("./bot-billing");

const API = "https://api.kapso.ai/platform/v1";
const SEND = "https://api.kapso.ai/meta/whatsapp/v24.0";
const EVENTS = ["whatsapp.message.received", "whatsapp.message.sent"];

async function call(key, method, url, body, fetchImpl = fetch) {
  const r = await fetchImpl(url, { method, headers: { "X-API-Key": key, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Kapso respondió ${r.status}: ${JSON.stringify(data).slice(0, 300)}`), { kapso: r.status });
  return data;
}

/** Envíos desde un número */
function sender(key, phoneId, fetchImpl) {
  const post = (b) => call(key, "POST", `${SEND}/${encodeURIComponent(phoneId)}/messages`, { messaging_product: "whatsapp", ...b }, fetchImpl);
  return {
    sendText: (to, text) => post({ to, type: "text", text: { body: text, preview_url: false } }),
    sendButtons: (to, text, buttons) => post({ to, type: "interactive", interactive: { type: "button", body: { text }, action: { buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) } } }),
    sendList: (to, text, button, sections) => post({ to, type: "interactive", interactive: { type: "list", body: { text }, action: { button, sections } } }),
    typing: (id) => post({ status: "read", message_id: id, typing_indicator: { type: "text" } }),
  };
}

const ref = (db, storeId) => db.collection(bot.STORES).doc(storeId);

/** Lo que ve el dueño en Configurar */
async function status(db, storeId, now = Date.now()) {
  const d = (await ref(db, storeId).get()).data() || {};
  return {
    allowed: billing.botAllowed(d, now), connected: d.status === "connected", lost: d.status === "lost", released: d.status === "released",
    enabled: !!d.enabled, display: d.display || "", billing: billing.view(d, await billing.priceOf(db), now),
  };
}

/** Link para que el comercio conecte su WhatsApp Business. Solo con el bot pago o habilitado a mano. */
async function connect(db, key, storeId, name, fetchImpl) {
  const d = (await ref(db, storeId).get()).data() || {};
  if (!billing.botAllowed(d)) throw Object.assign(new Error("Primero sumá el bot a tu plan"), { status: 402 });
  let customerId = d.customerId;
  if (!customerId) {
    const c = await call(key, "POST", `${API}/customers`, { customer: { name: String(name || storeId).slice(0, 80), external_customer_id: storeId } }, fetchImpl);
    customerId = c.data.id;
    await ref(db, storeId).set({ customerId }, { merge: true });
  }
  const link = await call(key, "POST", `${API}/customers/${customerId}/setup_links`, { setup_link: { allowed_connection_types: ["coexistence"], meta_billing_mode: "customer_managed", language: "es" } }, fetchImpl);
  return { url: link.data.url };
}

/** Se conectó un número: queda apuntado al comercio y se piden sus mensajes */
async function onConnected(db, { key, secret, url, fetchImpl }, p) {
  const storeId = p.customer && (p.customer.external_id || p.customer.external_customer_id);
  const phoneId = String(p.phone_number_id || "");
  if (!storeId || !phoneId) return "ignored";
  const cur = (await ref(db, storeId).get()).data();
  if (!cur || cur.customerId !== p.customer.id) return "ignored";
  const hooks = await call(key, "GET", `${API}/whatsapp/phone_numbers/${encodeURIComponent(phoneId)}/webhooks`, null, fetchImpl);
  if (!(hooks.data || []).some((h) => h.url === url)) {
    await call(key, "POST", `${API}/whatsapp/phone_numbers/${encodeURIComponent(phoneId)}/webhooks`, { whatsapp_webhook: { kind: "kapso", url, secret_key: secret, events: EVENTS, active: true } }, fetchImpl);
  }
  const info = await call(key, "GET", `${API}/whatsapp/phone_numbers/${encodeURIComponent(phoneId)}`, null, fetchImpl).catch(() => ({}));
  if (cur.phoneNumberId && cur.phoneNumberId !== phoneId) await db.collection(bot.NUMBERS).doc(cur.phoneNumberId).delete();
  await db.collection(bot.NUMBERS).doc(phoneId).set({ storeId });
  // Arranca apagado: lo prende el dueño cuando está listo. Si Kapso repite el aviso, no se lo apaga
  await ref(db, storeId).set({
    phoneNumberId: phoneId, status: "connected", enabled: cur.phoneNumberId === phoneId ? !!cur.enabled : false,
    display: String((info.data && (info.data.display_phone_number || info.data.phone_number)) || ""),
  }, { merge: true });
  return "connected";
}

/** Saca el número de Kapso (deja de costar). Si ya no estaba, no es error. */
async function release(key, phoneId, fetchImpl) {
  try {
    await call(key, "DELETE", `${API}/whatsapp/phone_numbers/${encodeURIComponent(phoneId)}`, null, fetchImpl);
  } catch (err) {
    if (err.kapso !== 404) throw err;
  }
  return true;
}

function validSignature(raw, given, secret) {
  if (!secret || !raw || typeof given !== "string") return false;
  const want = Buffer.from(crypto.createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(given.replace(/^sha256=/, ""));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/** Webhook. Los avisos del proyecto y los de cada número usan la misma dirección y el mismo secreto. */
async function hook(db, rq, res, opts) {
  if (rq.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!validSignature(rq.rawBody, rq.get("x-webhook-signature"), opts.secret)) return res.status(401).send("Firma inválida");
  const event = rq.get("x-webhook-event") || (rq.body && rq.body.event) || "";
  const items = rq.body && rq.body.batch && Array.isArray(rq.body.data) ? rq.body.data : [rq.body || {}];
  for (const p of items) {
    const m = p.message || {}, k = m.kapso || {}, conv = p.conversation || {};
    if (event === "whatsapp.message.received") {
      // Historial importado al conectar: no se contesta
      if (k.origin && k.origin !== "cloud_api") continue;
      await bot.onInbound(db, p.phone_number_id, { ...m, from: m.from || conv.phone_number }, conv.contact_name);
    } else if (event === "whatsapp.message.sent") {
      if (k.origin === "business_app") await bot.onOwnerReply(db, p.phone_number_id, m.to || conv.phone_number);
    } else if (event === "whatsapp.phone_number.created") {
      await onConnected(db, opts, p);
    } else if (/^whatsapp\.phone_number\.(deleted|disconnected|offboarded|reconnected)$/.test(event)) {
      const n = await db.collection(bot.NUMBERS).doc(String(p.phone_number_id)).get();
      if (n.exists) await ref(db, n.data().storeId).set({ status: event.endsWith("reconnected") ? "connected" : "lost" }, { merge: true });
    }
  }
  return res.status(200).send("OK");
}

module.exports = { sender, status, connect, release, onConnected, hook, validSignature, ref };
