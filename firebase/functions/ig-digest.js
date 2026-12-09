// Resumen de cada mañana para el dueño: los interesados más calientes del Instagram, qué negocio
// tienen y qué les falta para decidirse. Va por WhatsApp si el dueño le escribió al número de Ventra
// en las últimas 24 h (regla de Meta) o si hay una plantilla aprobada; si no, aviso al celular y mail.
const admin = require("firebase-admin");
const flow = require("./ig-flow");

const HOUR = 3600e3;
const TOP = 5;
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || 0);
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trim() + "…" : t; };
const cap = (s) => s && s[0].toUpperCase() + s.slice(1);

/** Qué tan caliente está, y qué falta. null si no hay nada para hacer. Pura. */
function heat(t) {
  if (!t || (t.signup && t.signup.done)) return null;
  const intent = (t.lead && t.lead.intent) || "";
  if (["spam", "soporte"].includes(intent)) return null;
  if (t.leadPhone) return { score: 100, todo: `Escribile: te dejó su WhatsApp https://wa.me/${waNumber(t.leadPhone)}` };
  if (t.signup) return { score: 90, todo: `Empezó a crear la cuenta y quedó ${flow.signupWhere(t.signup.step || 0)}` };
  if (intent === "listo_para_comprar") return { score: 80, todo: "Quiere comprar: escribile hoy" };
  if (intent !== "interesado") return null;
  // Le dijo "Ahora no" al bot: no se insiste
  if (ms(t.noFollowUntil) > Date.now()) return null;
  const bot = (t.messages || []).filter((m) => m.by === "bot").map((m) => m.text || "").join(" ");
  const wait = t.needsHuman && t.needsHumanWhy !== "Posible venta";
  return { score: wait ? 70 : t.lead.negocio ? 60 : 40, todo: wait ? `Espera que le contestes (${clip(t.needsHumanWhy, 50).toLowerCase()})` : /\[botón:/.test(bot) ? "Ya tiene el link, falta que lo pruebe" : "Todavía no probó la demo" };
}

/** Número para wa.me: con 549 adelante si vino sin código de país. */
function waNumber(d) {
  const n = String(d || "").replace(/\D/g, "").replace(/^0/, "");
  return n.startsWith("54") ? n : `549${n}`;
}

/** threads: [{ id, ...datos }] → los más calientes primero. Pura. */
function pick(threads, nowMs = Date.now()) {
  return threads.filter((t) => nowMs - ms(t.lastInboundAt) < 36 * HOUR)
    .map((t) => ({ t, h: heat(t) })).filter((x) => x.h)
    .sort((a, b) => b.h.score - a.h.score || ms(b.t.lastInboundAt) - ms(a.t.lastInboundAt));
}

function textFor(list) {
  const people = list.slice(0, TOP).map(({ t, h }, i) => {
    const lead = t.lead || {};
    const who = t.username ? `@${t.username}` : clip(t.name, 30) || "Alguien de Instagram";
    const what = [lead.negocio, lead.rubro && cap(lead.rubro)].filter(Boolean).join(", ");
    const last = (t.messages || []).filter((m) => m.by === "user" && m.text && !m.text.startsWith("(mandó")).slice(-1)[0];
    return `${i + 1}. ${who}${what ? ` · ${what}` : ""}\n${last ? `Dijo: "${clip(last.text, 90)}"\n` : ""}${h.todo}`;
  });
  const more = list.length - people.length;
  return `☀️ Interesados de Instagram: ${list.length}\n\n${people.join("\n\n")}${more > 0 ? `\n\nY ${more} más en ventra.store/instagram` : ""}`;
}

async function run(db, { ownerUids = [], notify, sendText, sendTemplate, logger }, nowMs = Date.now()) {
  const T = admin.firestore.Timestamp;
  const cfgRef = db.collection("ventra_private").doc("instagram");
  const cfg = (await cfgRef.get()).data() || {};
  if (!cfg.token || cfg.digest === false) return "apagado";
  // Una vez por día, aunque la tarea se repita
  if (nowMs - ms(cfg.digestAt) < 12 * HOUR) return "ya salió";
  const snap = await db.collection("ventra_ig_threads").where("lastInboundAt", ">=", T.fromMillis(nowMs - 36 * HOUR)).limit(400).get();
  const list = pick(snap.docs.map((d) => ({ id: d.id, ...d.data() })), nowMs);
  await cfgRef.set({ digestAt: T.fromMillis(nowMs) }, { merge: true });
  if (!list.length) return "sin interesados";
  const text = textFor(list);

  // Los WhatsApp del dueño vinculados a sus cuentas de Ventra
  const phones = ownerUids.length && sendText ? (await db.collection("ventra_wa_owners").where("uid", "in", ownerUids).get()).docs.filter((d) => (d.data().role || "ADMIN") === "ADMIN") : [];
  let sent = 0;
  for (const p of phones) {
    try {
      if (nowMs - ms(p.data().lastInboundAt) < 23.5 * HOUR) { await sendText(p.id, text); sent++; }
      else if (cfg.digestTemplate && sendTemplate) {
        // Plantilla: {{1}} cuántos, {{2}} el primero de la lista (sin saltos de línea)
        await sendTemplate(p.id, cfg.digestTemplate, [String(list.length), clip(textFor(list.slice(0, 1)).split("\n").slice(2).join(" · "), 300)]);
        sent++;
      }
    } catch (err) { if (logger) logger.warn("Instagram: no salió el resumen por WhatsApp", err.message); }
  }
  if (sent) return `${list.length} interesado(s), por WhatsApp`;
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  await notify({
    title: `Interesados de Instagram: ${list.length}`, body: clip(textFor(list).split("\n").slice(2, 5).join(" · "), 160),
    html: text.split("\n\n").slice(1).map((p) => esc(p).replace(/\n/g, "<br>")),
    url: "https://ventra.store/instagram", tag: "ig-resumen", badge: ["Instagram", "ok"],
  });
  return `${list.length} interesado(s), por aviso y mail`;
}

module.exports = { run, pick, heat, textFor, waNumber };
