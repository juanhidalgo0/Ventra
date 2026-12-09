// ═══════════════════════════════════════════════════
// Emails de la agenda a los clientes del comercio (docs/plan-agenda-pro.md → Emails al cliente).
// Los manda Ventra desde turnos@ventra.store con el nombre y el color del comercio. Gratis en todos los planes.
// El recordatorio sigue en email-reminders.js; acá va todo lo demás:
//
//  Del turno (salen solos al cambiar el turno, ventraBookingWritten → onBookingWritten):
//   confirmed (reservado o confirmado, con .ics) · requested (por confirmar) · moved (cambio de horario, con .ics)
//   cancelled (por el comercio o por el cliente) · expired (no pagó a tiempo) · noshow (te esperábamos)
//   thanks (atendido: gracias por venir, con el pedido de reseña si el comercio cargó su link de Google)
//  Programados (reviewRun, cada 15 minutos): review (¿cómo te fue? → reseña de Google, a todos por igual)
//  Lista de espera: waitlistOffer (se liberó un lugar). Marketing: comeback (te toca volver), con link de baja.
//
// Cada email se marca en el turno (emails.<clave>) en una transacción: nunca sale dos veces.
// El comercio los apaga en Configurar: agenda.emails = { booking, review, marketing } (sin el campo = prendidos).
// Sin la clave de Resend no se manda nada.
// ═══════════════════════════════════════════════════
const crypto = require("crypto");
const admin = require("firebase-admin");
const logger = require("firebase-functions/logger");
const agenda = require("./agenda");
const rubro = require("./agenda-rubro");
const { icsFor, longDay } = require("./email-reminders");
const { waNumber } = require("./whatsapp");
const { publicUrl } = require("./store-slugs");
const kit = require("./mail-kit");
const am = require("./agenda-mail");

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const QUIET_FROM = 22 * 60, QUIET_TO = 8 * 60;
/** El pedido de reseña sale 2 h después de terminado el turno, y como mucho uno cada 90 días por cliente */
const REVIEW_AFTER_MIN = 120, REVIEW_EVERY_DAYS = 90;
const UNSUB_URL = "https://us-central1-ventra-9cba5.cloudfunctions.net/agendaEmailBaja";
const BEAUTY = new Set(["peluqueria", "barberia", "unas", "estetica"]);
const ACTIVE = ["PENDING", "CONFIRMED"];

const esc = kit.esc;
const money = kit.money;
const ms = kit.ms;
const first = (n) => kit.firstName(n);
const okEmail = (e) => EMAIL_RE.test(String(e || ""));
/** La dirección del turno no existe (email-bounces.js) */
const bounced = (b) => !!b.emailBounce && b.emailBounce.email === String(b.customerEmail || "").toLowerCase();
/** Qué grupos de emails tiene prendidos el comercio */
const groupOn = (store, g) => !!(store && store.agenda && store.agenda.enabled) && !((store.agenda.emails || {})[g] === false);

// ─── Qué email corresponde a un cambio del turno ───

/**
 * Email que dispara un cambio del turno (o null). Pura (se prueba sola).
 * Devuelve { kind, key } — key va en emails.<key> para no mandarlo dos veces (el cambio de horario lleva el horario nuevo).
 */
function pickEmail(before, after, nowMs = Date.now()) {
  if (!after || after.kind !== "booking" || !okEmail(after.customerEmail) || bounced(after)) return null;
  const was = before ? before.status : null, now = after.status;
  // Nuevo o recién aceptado: confirmado (con el pago online, cuando se acredita) o pedido por confirmar
  if (now === "CONFIRMED" && was !== "CONFIRMED" && was !== "DONE") return { kind: "confirmed", key: "confirmed" };
  if (now === "PENDING" && !before) return { kind: "requested", key: "requested" };
  if (!before) return null;
  if (ACTIVE.includes(now) && ACTIVE.includes(was) && (before.dateKey !== after.dateKey || before.startMin !== after.startMin)) {
    return { kind: "moved", key: `moved_${after.dateKey}_${after.startMin}` };
  }
  if (now === "CANCELLED" && was !== "CANCELLED") {
    if (was === "AWAITING_PAYMENT") return after.cancelledBy === "expired" ? { kind: "expired", key: "expired" } : null;
    if (ACTIVE.includes(was)) return { kind: "cancelled", key: "cancelled" };
  }
  if (now === "NO_SHOW" && was !== "NO_SHOW") return { kind: "noshow", key: "noshow" };
  // Atendido. Uno de hace días que el comercio recién marca no manda nada
  if (now === "DONE" && ACTIVE.includes(was) && nowMs - agenda.startAtMs(after.dateKey, after.endMin || after.startMin) < 48 * 3600000) return { kind: "thanks", key: "thanks" };
  // El cliente corrigió su email (agenda.js fixEmail): se le manda de nuevo a la dirección buena
  if (ACTIVE.includes(now) && (after.emailFixes || 0) > (before.emailFixes || 0)) return { kind: now === "PENDING" ? "requested" : "confirmed", key: `fix_${after.emailFixes}` };
  return null;
}

// ─── Diseño ───

/** Link para ver, cambiar o cancelar el turno */
const manageOf = (b, store) => (b.code ? agenda.manageLink(store.subdomain, b.id, b) : publicUrl(store.subdomain, "turnos"));
/** "Cambiar" y "Cancelar", si el turno tiene link propio */
const pairOf = (b, store) => (b.code ? { pair: [["Cambiar horario", am.actionLink(manageOf(b, store), "cambiar")], ["Cancelar", am.actionLink(manageOf(b, store), "cancelar")]] } : {});
/** "Corte de pelo con Juan" */
const whatOf = (b, store) => `${b.serviceName || "Turno"}${rubro.withWho((store.agenda || {}).kind, b.staffName)}`;
const bookOf = (store) => publicUrl(store.subdomain, "turnos");
const brandOf = (store) => (/^#[0-9a-f]{6}$/i.test(store.brandColor || "") ? store.brandColor : "#167160");
const whenOf = (dateKey, startMin, nowMs) => `${longDay(dateKey, nowMs)} a las ${agenda.hhmm(startMin)} hs`;

/**
 * Arma el email con el nombre y el color del comercio. c = { subject, preheader, title, paras: [html], rows?: [[k, v]],
 * cta?: [texto, url], cta2?: [texto, url], pair?: dos botones chicos, extra?: html, unsub?: url }. Los párrafos ya vienen escapados.
 */
function render(store, c) {
  const brand = brandOf(store), biz = store.businessName || "Turnos";
  const wa = waNumber(store.whatsappNumber);
  const logo = /^https:\/\//.test(store.logoUrl || "") ? `<img src="${esc(store.logoUrl)}" width="36" height="36" alt="" style="display:block;border-radius:10px;object-fit:cover">` : "";
  const rows = (c.rows || []).filter((r) => r && r[1]);
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(c.subject)}</title></head><body style="margin:0;background:#F6F2EC;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0F1F1A">
${am.preheader(esc(c.preheader || ""))}
<div style="max-width:480px;margin:0 auto;padding:24px 16px 28px">
  <table role="presentation" style="border-collapse:collapse;margin:0 0 14px"><tr>${logo ? `<td style="padding:0 10px 0 0">${logo}</td>` : ""}<td style="font-size:16px;font-weight:700;color:${brand}">${esc(biz)}</td></tr></table>
  <div style="background:#fff;border-radius:20px;padding:26px 22px;border:1px solid #E4DDD1">
    <h1 style="margin:0 0 14px;font-size:21px;line-height:1.3">${esc(c.title)}</h1>
    ${c.paras.map((t) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55">${t}</p>`).join("\n    ")}
    ${rows.length ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:6px 0 4px;font-size:14.5px">${rows.map(([k, v, url]) =>
      `<tr><td style="padding:8px 0;border-bottom:1px solid #EFEAE2;color:#56655F">${esc(k)}</td><td style="padding:8px 0;border-bottom:1px solid #EFEAE2;text-align:right;font-weight:600">${esc(v)}${url ? `<br><a href="${esc(url)}" style="color:${brand};font-weight:600">Cómo llegar</a>` : ""}</td></tr>`).join("")}</table>` : ""}
    ${c.extra || ""}
    ${c.cta ? `<a href="${esc(c.cta[1])}" style="display:block;text-align:center;background:${brand};color:#fff;text-decoration:none;font-weight:600;border-radius:999px;padding:14px;margin:18px 0 0">${esc(c.cta[0])}</a>` : ""}
    ${c.pair ? am.pairHtml(c.pair.map(([t, u]) => [esc(t), esc(u)]), brand) : ""}
    ${c.cta2 ? `<a href="${esc(c.cta2[1])}" style="display:block;text-align:center;color:${brand};text-decoration:none;font-weight:600;padding:12px 0 0">${esc(c.cta2[0])}</a>` : ""}
    ${wa && !c.noWa ? `<a href="https://wa.me/${wa}" style="display:block;text-align:center;color:#56655F;text-decoration:none;font-size:13.5px;padding:12px 0 0">¿Dudas? Escribile a ${esc(biz)} por WhatsApp</a>` : ""}
    ${c.noWa ? "" : am.igHtml(store, brand)}
  </div>
  <p style="margin:16px 0 0;font-size:11.5px;line-height:1.5;color:#8A958F;text-align:center">${am.noReplyNote(store)}Recibís este email por tu turno en ${esc(biz)}.${c.unsub ? ` <a href="${esc(c.unsub)}" style="color:#8A958F">No quiero recibir más avisos como este</a>.` : ""}<br>¿Das turnos? Armá tu agenda con <a href="https://ventra.store/${BEAUTY.has(store.agenda && store.agenda.kind) ? "peluquerias" : "turnos"}?utm_source=email&utm_medium=turno_cliente" style="color:#8A958F">Ventra</a> · <a href="https://ventra.store/privacidad.html#clientes" style="color:#8A958F">Privacidad</a></p>
</div></body></html>`;
  const strip = (s) => String(s).replace(/<br>/g, "\n").replace(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g, "$2 ($1)").replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const text = [c.title, "", ...c.paras.map(strip).flatMap((t) => [t, ""]), ...rows.map(([k, v, url]) => `${k}: ${v}${url ? ` (cómo llegar: ${url})` : ""}`), "",
    ...(c.cta ? [`${c.cta[0]}: ${c.cta[1]}`] : []), ...(c.pair || []).map(([t, u]) => `${t}: ${u}`), ...(c.cta2 ? [`${c.cta2[0]}: ${c.cta2[1]}`] : []),
    ...(wa && !c.noWa ? [`WhatsApp de ${biz}: https://wa.me/${wa}`] : []), ...(am.igOf(store) && !c.noWa ? [`Instagram: https://instagram.com/${am.igOf(store)}`] : []), "", "—", `${am.noReplyNote(store)}Recibís este email por tu turno en ${biz}.`, ...(c.unsub ? [`Para no recibir más avisos como este: ${c.unsub}`] : [])].join("\n");
  return { subject: c.subject, html, text };
}

/** Lo movió el cliente desde su link (y no el comercio después) */
const byClientMove = (b, before) => b.movedBy === "client" && !!b.movedFrom && !!before && b.movedFrom.dateKey === before.dateKey && b.movedFrom.startMin === before.startMin;

/** Filas del turno: servicio, con quién, cuándo, dónde, código */
function bookingRows(b, store, nowMs) {
  return [
    ["Servicio", b.serviceName || "Turno"], whoRow(store, b),
    ["Cuándo", capFirst(whenOf(b.dateKey, b.startMin, nowMs))], ["Dónde", store.address || "", am.mapsOf(store)],
    // Pagado online ya lo dice el texto
    ["Precio", Number(b.price) > 0 && !paidAmount(b) ? money(Number(b.price)) : ""], ["Turno", b.code ? `#${b.code}` : ""],
  ];
}
const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const paidAmount = (b) => (b.deposit && b.deposit.status === "paid" ? Number(b.deposit.paidAmount != null ? b.deposit.paidAmount : b.deposit.amount) || 0 : 0);

/**
 * Asunto, HTML, texto y si va con el turno para el calendario. Pura.
 * kind: confirmed | requested | moved | cancelled | expired | noshow | review | waitlistOffer | comeback
 */
/** Quién atiende, qué cancha o qué vehículo, según el rubro de la agenda */
function whoRow(store, b) {
  const kind = (store.agenda || {}).kind;
  if (kind === "lavadero") return ["Vehículo", [(b.vehicle || {}).model, (b.vehicle || {}).plate].filter(Boolean).join(" · ")];
  return [kind === "deportes" ? "Cancha" : "Con", b.staffName || ""];
}
const whoShort = (store, b) => (rubro.withWho((store.agenda || {}).kind, "x") === " con x" && b.staffName ? ` con ${first(b.staffName) || b.staffName}` : "");

function emailFor(kind, b, store, { nowMs = Date.now(), before = null, offer = null, link = null, unsub = null, reviewUrl = null } = {}) {
  const biz = store.businessName || "el local";
  const hi = first(b.customerName);
  const when = b.dateKey ? whenOf(b.dateKey, b.startMin, nowMs) : "";
  const shortWhen = b.dateKey ? `${longDay(b.dateKey, nowMs).split(",")[0]} ${agenda.hhmm(b.startMin)} hs` : "";
  const paid = paidAmount(b), price = Number(b.price) || 0;
  if (kind === "confirmed") {
    const payLine = paid ? (paid >= price ? `Ya pagaste el turno (${money(paid)}) por Mercado Pago.` : `Pagaste la seña de ${money(paid)}${price > paid ? `; el resto (${money(price - paid)}) lo pagás en el local` : ""}. Si cancelás, la seña no se devuelve.`) : "";
    return { ics: true, ...render(store, {
      subject: `Turno confirmado: ${shortWhen}`, preheader: whatOf(b, store),
      title: `${hi ? `¡Listo ${hi}! ` : "¡Listo! "}Tu turno está confirmado`,
      paras: payLine ? [esc(payLine)] : [],
      rows: bookingRows(b, store, nowMs), cta: ["Ver mi turno", manageOf(b, store)], ...pairOf(b, store),
    }) };
  }
  if (kind === "requested") {
    return render(store, {
      subject: `Pedido de turno: ${shortWhen}`, preheader: `${biz} te lo confirma en breve.`,
      title: `${hi ? `${hi}, r` : "R"}ecibimos tu pedido de turno`,
      paras: [`${esc(biz)} lo tiene que confirmar. Te avisamos por acá apenas lo haga.`],
      rows: bookingRows(b, store, nowMs), cta: ["Ver mi turno", manageOf(b, store)], ...pairOf(b, store),
    });
  }
  if (kind === "moved") {
    const was = before ? capFirst(whenOf(before.dateKey, before.startMin, nowMs)) : "";
    return { ics: true, ...render(store, {
      subject: `Tu turno cambió: ahora es ${shortWhen}`, preheader: whatOf(b, store),
      title: `${hi ? `${hi}, t` : "T"}u turno cambió de horario`,
      paras: [byClientMove(b, before) ? "Listo, cambiamos tu turno como pediste." : `${esc(biz)} cambió el horario de tu turno.`, `Ahora te esperamos <b>${esc(when)}</b>.`],
      rows: [["Antes", was], ["Ahora", capFirst(when)], ["Servicio", b.serviceName || ""], whoRow(store, b)],
      cta: ["Ver mi turno", manageOf(b, store)], ...pairOf(b, store),
    }) };
  }
  if (kind === "cancelled") {
    const byClient = b.cancelledBy === "client";
    const money1 = b.deposit && b.deposit.refundNeeded && paid ? `Pagaste ${money(paid)} por Mercado Pago: ${esc(biz)} te lo devuelve.` : byClient && paid ? `La seña de ${money(paid)} no se devuelve.` : "";
    return render(store, {
      subject: byClient ? `Cancelaste tu turno en ${biz}` : `${biz} canceló tu turno del ${shortWhen}`, preheader: byClient ? "Tu horario quedó libre." : "Elegí otro horario cuando quieras.",
      title: byClient ? `${hi ? `${hi}, c` : "C"}ancelaste tu turno` : `${hi ? `${hi}, ` : ""}tu turno se canceló`,
      paras: [byClient ? `Cancelaste tu turno de ${esc(when)}. ¡Gracias por avisar!` : `${esc(biz)} tuvo que cancelar tu turno de ${esc(when)}. Perdón por las molestias.`,
        ...(money1 ? [money1] : []), "Cuando quieras, elegí otro horario desde la página."],
      rows: [["Servicio", b.serviceName || ""], whoRow(store, b)], cta: ["Sacar otro turno", bookOf(store)],
    });
  }
  if (kind === "expired") {
    return render(store, {
      subject: `No se completó el pago de tu turno en ${biz}`, preheader: "El horario se liberó. Podés elegir otro.",
      title: "No se completó el pago y el horario se liberó",
      paras: [`El turno de ${esc(when)} necesitaba el pago online para quedar reservado y no llegó a tiempo. No se te cobró nada.`, "Si todavía lo querés, elegí un horario de nuevo."],
      cta: ["Elegir otro horario", bookOf(store)],
    });
  }
  if (kind === "noshow") {
    return render(store, {
      subject: `Te esperábamos en ${biz}`, preheader: "Si te surgió algo, reservá otro horario cuando quieras.",
      title: `${hi ? `${hi}, t` : "T"}e esperábamos`,
      paras: [`Tenías turno ${esc(when)} y no llegamos a verte. Si te surgió algo, no pasa nada.`, "La próxima, si no podés ir, cancelalo desde el link del turno así el horario le queda a otra persona."],
      cta: ["Reservar otro horario", bookOf(store)],
    });
  }
  if (kind === "thanks") {
    const total = (b.payment ? Number(b.payment.amount) || 0 : 0) + paid;
    const stars = reviewUrl ? `<p style="margin:14px 0 0;text-align:center;font-size:15px">¿Cómo te fue? Dejanos tu opinión en Google</p><p style="margin:4px 0 0;text-align:center;font-size:30px;letter-spacing:6px">${[1, 2, 3, 4, 5].map(() => `<a href="${esc(reviewUrl)}" style="color:#F5B301;text-decoration:none">★</a>`).join("")}</p>` : "";
    const again = ["Reservar mi próximo turno", bookOf(store)];
    return render(store, {
      subject: `¡Gracias por venir a ${biz}!`, preheader: whatOf(b, store),
      title: `${hi ? `¡Gracias por venir, ${hi}!` : "¡Gracias por venir!"}`,
      paras: ["Te esperamos la próxima."],
      rows: [["Servicio", b.serviceName || "Turno"], whoRow(store, b), ["Pagaste", total ? money(total) : ""]],
      extra: stars, ...(reviewUrl ? { cta: ["Dejar mi reseña en Google", reviewUrl], cta2: again } : { cta: again }),
    });
  }
  if (kind === "review") {
    const stars = `<p style="margin:10px 0 0;text-align:center;font-size:30px;letter-spacing:6px">${[1, 2, 3, 4, 5].map(() => `<a href="${esc(reviewUrl)}" style="color:#F5B301;text-decoration:none">★</a>`).join("")}</p>`;
    return render(store, {
      subject: `¿Cómo te fue${whoShort(store, b)} en ${biz}?`, preheader: "Tu opinión en Google nos ayuda muchísimo. Tarda 30 segundos.",
      title: `${hi ? `${hi}, ¿` : "¿"}cómo te fue${whoShort(store, b)}?`,
      paras: ["¡Gracias por venir! Si nos dejás tu reseña en Google, nos ayudás muchísimo a que más gente nos conozca. Tarda 30 segundos."],
      extra: stars, cta: ["Dejar mi reseña en Google", reviewUrl], cta2: ["Reservar mi próximo turno", bookOf(store)], noWa: true,
    });
  }
  if (kind === "waitlistOffer") {
    return render(store, {
      subject: `Se liberó un turno en ${biz}: ${longDay(offer.dateKey, nowMs).split(",")[0]} ${agenda.hhmm(offer.startMin)} hs`, preheader: "El primero que reserva se lo queda.",
      title: `${hi ? `${hi}, s` : "S"}e liberó un lugar`,
      paras: [`Estabas en la lista de espera: se liberó un turno <b>${esc(whenOf(offer.dateKey, offer.startMin, nowMs))}</b>${esc(rubro.withWho((store.agenda || {}).kind, offer.staffName))}.`, "El primero que reserva se lo queda: si lo querés, no tardes."],
      rows: [["Servicio", b.serviceName || ""]], cta: ["Reservar este turno", link],
    });
  }
  if (kind === "comeback") {
    return render(store, {
      subject: `${hi ? `${hi}, ¿` : "¿"}te reservamos tu turno en ${biz}?`, preheader: "Ya te toca volver. Reservá en un minuto.",
      title: "Ya te toca volver",
      paras: [`Ya pasó un tiempo desde tu último turno${esc(rubro.withWho((store.agenda || {}).kind, b.staffName))}. Si querés, reservá el próximo en un minuto, en el horario que te quede cómodo.`],
      cta: ["Reservar mi turno", link], unsub,
    });
  }
  throw new Error(`Email desconocido: ${kind}`);
}

// ─── Envío ───

async function send(apiKey, store, to, msg, tag, b) {
  return kit.sendEmail(apiKey, {
    from: am.fromFor(store), to: [to], ...am.replyFields(store), subject: msg.subject, html: msg.html, text: msg.text,
    ...(msg.ics && b ? { attachments: [{ filename: "turno.ics", content: Buffer.from(icsFor(b, store)).toString("base64") }] } : {}),
    ...(msg.unsubUrl ? { headers: { "List-Unsubscribe": `<${msg.unsubUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
    // store y booking: para marcar el turno si la dirección no existe (email-bounces.js)
    tags: [{ name: "kind", value: tag }, ...(b && b.id && b.storeId ? [{ name: "store", value: b.storeId }, { name: "booking", value: b.id }] : [])],
  });
}

/**
 * Cambió un turno: si corresponde, manda el email (una sola vez: se reclama en emails.<clave> antes de mandar).
 * Devuelve el tipo mandado o null.
 */
async function onBookingWritten(db, storeId, bookingId, before, after, { apiKey, usage, nowMs = Date.now() }) {
  if (!kit.keyOk(apiKey)) return null;
  const pick = pickEmail(before, after, nowMs);
  if (!pick) return null;
  const storeRef = db.collection("ventra_stores").doc(storeId);
  const store = (await storeRef.get()).data();
  if (!groupOn(store, "booking")) return null;
  const ref = storeRef.collection("bookings").doc(bookingId);
  // El "gracias por venir" ya lleva el pedido de reseña: así no le llegan dos emails (reviewRun)
  const url = pick.kind === "thanks" && groupOn(store, "review") ? reviewUrlOf(store) : "";
  const clientKey = url ? agenda.clientKeyOf(after) : null;
  const clientRef = clientKey ? storeRef.collection("agenda_clients").doc(clientKey) : null;
  let reviewUrl = null;
  const claimed = await db.runTransaction(async (tx) => {
    reviewUrl = null;
    const cur = await tx.get(ref);
    if (!cur.exists || (cur.data().emails || {})[pick.key]) return false;
    if (url && !(cur.data().emails || {}).review) {
      const c = clientRef ? await tx.get(clientRef) : null;
      const last = c && c.exists ? ms(c.data().reviewAskedAt) : 0;
      if (!last || nowMs - last >= REVIEW_EVERY_DAYS * 86400000) {
        reviewUrl = url;
        tx.update(ref, { "emails.review": admin.firestore.Timestamp.fromMillis(nowMs) });
        if (clientRef) tx.set(clientRef, { reviewAskedAt: admin.firestore.Timestamp.fromMillis(nowMs) }, { merge: true });
      }
    }
    tx.update(ref, { [`emails.${pick.key}`]: admin.firestore.Timestamp.fromMillis(nowMs) });
    return true;
  });
  if (!claimed) return null;
  try {
    const b = { ...after, id: bookingId, storeId };
    const msg = emailFor(pick.kind, b, store, { nowMs, before, reviewUrl });
    await send(apiKey, store, after.customerEmail, msg, `turno_${pick.kind}`, b);
    if (usage) usage.track(store.ownerUid, { emailReminders: 1 });
    return pick.kind;
  } catch (err) {
    // No salió: se libera para que otro cambio (o un reintento) lo pueda mandar
    await ref.update({ [`emails.${pick.key}`]: admin.firestore.FieldValue.delete() }).catch(() => {});
    logger.warn("Agenda: no se pudo mandar el email al cliente", { storeId, bookingId, kind: pick.kind, error: err.message });
    return null;
  }
}

/** El link para la reseña de Google del comercio (mismo control que la página) */
function reviewUrlOf(store) {
  const u = String((store.agenda || {}).reviewUrl || store.reviewUrl || store.googleReviewUrl || "").trim();
  return /^https:\/\/([a-z0-9-]+\.)*(google\.[a-z.]+|g\.page|goo\.gl)\//i.test(u) ? u : "";
}

/** Turnos a los que les toca el pedido de reseña ahora. Pura. */
function dueReviews(bookings, nowMs = Date.now()) {
  const local = agenda.localNow(nowMs).min;
  if (local < QUIET_TO || local >= QUIET_FROM) return [];
  return bookings.filter((b) => {
    if (b.kind !== "booking" || !(b.status === "DONE" || b.payment) || !okEmail(b.customerEmail) || bounced(b) || (b.emails || {}).review) return false;
    const end = agenda.startAtMs(b.dateKey, b.endMin || b.startMin + 30);
    return nowMs >= end + REVIEW_AFTER_MIN * 60000 && nowMs - end < 24 * 3600000;
  });
}

/** Cada 15 minutos (con el recordatorio por email): pedidos de reseña de los turnos atendidos hace 2 h. */
async function reviewRun(db, { apiKey, usage, nowMs = Date.now() }) {
  if (!kit.keyOk(apiKey)) return { sent: 0, skipped: "sin configurar" };
  const { dateKey: today } = agenda.localNow(nowMs);
  const stores = await db.collection("ventra_stores").where("agenda.enabled", "==", true).get();
  let sent = 0;
  for (const s of stores.docs) {
    const store = s.data();
    const url = reviewUrlOf(store);
    if (!url || !groupOn(store, "review")) continue;
    const snap = await s.ref.collection("bookings").where("dateKey", "in", [agenda.addDays(today, -1), today]).get();
    for (const d of dueReviews(snap.docs.map((x) => ({ id: x.id, ...x.data() })), nowMs)) {
      const key = agenda.clientKeyOf(d);
      const clientRef = key ? s.ref.collection("agenda_clients").doc(key) : null;
      const ok = await db.runTransaction(async (tx) => {
        const cur = await tx.get(d.ref || s.ref.collection("bookings").doc(d.id));
        if (!cur.exists || (cur.data().emails || {}).review) return false;
        const c = clientRef ? await tx.get(clientRef) : null;
        const last = c && c.exists ? ms(c.data().reviewAskedAt) : 0;
        tx.update(s.ref.collection("bookings").doc(d.id), { "emails.review": admin.firestore.Timestamp.fromMillis(nowMs) });
        if (last && nowMs - last < REVIEW_EVERY_DAYS * 86400000) return false; // ya se le pidió hace poco: no se insiste
        tx.update(s.ref.collection("bookings").doc(d.id), { "emails.reviewSent": admin.firestore.Timestamp.fromMillis(nowMs) });
        if (clientRef) tx.set(clientRef, { reviewAskedAt: admin.firestore.Timestamp.fromMillis(nowMs) }, { merge: true });
        return true;
      });
      if (!ok) continue;
      try {
        await send(apiKey, store, d.customerEmail, emailFor("review", d, store, { nowMs, reviewUrl: url }), "turno_review");
        if (usage) usage.track(store.ownerUid, { emailReminders: 1 });
        sent++;
      } catch (err) { logger.warn("Agenda: no salió el pedido de reseña", { storeId: s.id, error: err.message }); }
    }
  }
  return { sent };
}

// ─── Lista de espera y marketing ───

/** Se liberó un lugar: email al anotado de la lista de espera (si dejó email). */
async function sendWaitlistOffer(apiKey, offer, nowMs = Date.now()) {
  const e = offer.entry;
  if (!kit.keyOk(apiKey) || !okEmail(e.email) || !groupOn(offer.store, "booking")) return false;
  const b = { customerName: e.name, serviceName: offer.service.name, dateKey: offer.entry.dateKey, startMin: offer.startMin };
  const msg = emailFor("waitlistOffer", b, offer.store, { nowMs, link: offer.link, offer: { dateKey: e.dateKey, startMin: offer.startMin, staffName: offer.staff.name } });
  await send(apiKey, offer.store, e.email, msg, "turno_espera");
  return true;
}

/** Baja de los emails de marketing de un comercio: firmada, sin cuenta (agenda_unsubs/{hash del email}) */
const emailHash = (email) => crypto.createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex").slice(0, 40);
const unsubToken = (secret, storeId, email) => crypto.createHmac("sha256", `agenda-baja:${secret}`).update(`${storeId}|${String(email).trim().toLowerCase()}`).digest("base64url").slice(0, 22);
const unsubLink = (secret, storeId, email) => `${UNSUB_URL}?s=${encodeURIComponent(storeId)}&e=${encodeURIComponent(String(email).trim().toLowerCase())}&t=${unsubToken(secret, storeId, email)}`;
async function unsubscribed(db, storeId, email) {
  const d = await db.collection("ventra_stores").doc(storeId).collection("agenda_unsubs").doc(emailHash(email)).get().catch(() => null);
  return !!(d && d.exists);
}

/** "Te toca volver" por email (marketing: con baja). c = cliente de agenda_clients con email. */
async function sendComeback(db, apiKey, secret, storeId, store, c, link, nowMs = Date.now()) {
  if (!kit.keyOk(apiKey) || !okEmail(c.email) || !groupOn(store, "marketing")) return false;
  if (await unsubscribed(db, storeId, c.email)) return false;
  const unsub = unsubLink(secret, storeId, c.email);
  const staff = ((store.agenda && store.agenda.staff) || []).find((x) => x.id === c.lastStaffId && x.active !== false);
  const msg = emailFor("comeback", { customerName: c.name, staffName: staff ? staff.name : "" }, store, { nowMs, link, unsub });
  await send(apiKey, store, c.email, { ...msg, unsubUrl: unsub }, "turno_te_toca");
  return true;
}

/** GET/POST ?s=&e=&t= — baja de los avisos de un comercio (link del pie y List-Unsubscribe en un toque) */
async function handleUnsub(db, req, res, { secret }) {
  const storeId = String(req.query.s || ""), email = String(req.query.e || "").trim().toLowerCase(), token = String(req.query.t || "");
  const page = (title, body) => res.status(200).set("Content-Type", "text/html; charset=utf-8").send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head><body style="margin:0;background:#F6F2EC;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0F1F1A"><div style="max-width:440px;margin:60px auto;padding:28px 24px;background:#fff;border-radius:20px;border:1px solid #E4DDD1"><h1 style="font-size:20px;margin:0 0 10px">${esc(title)}</h1><p style="font-size:15px;line-height:1.5;margin:0">${body}</p></div></body></html>`);
  const want = Buffer.from(unsubToken(secret, storeId, email)), got = Buffer.from(token);
  if (!secret || !storeId || !okEmail(email) || want.length !== got.length || !crypto.timingSafeEqual(want, got)) return page("El link no es válido", "Probá de nuevo desde el último email que te llegó.");
  const storeRef = db.collection("ventra_stores").doc(storeId);
  const store = await storeRef.get();
  if (!store.exists) return page("El link no es válido", "Probá de nuevo desde el último email que te llegó.");
  await storeRef.collection("agenda_unsubs").doc(emailHash(email)).set({ at: admin.firestore.FieldValue.serverTimestamp() });
  return page("Listo, no te mandamos más avisos", `No vas a recibir más avisos como "te toca volver" de ${esc(store.data().businessName || "este comercio")}. Los emails de tus turnos (confirmación y recordatorio) siguen llegando.`);
}

/** El dueño se manda a su email uno como los que reciben sus clientes. */
async function sendTest(apiKey, store, to, nowMs = Date.now()) {
  const a = store.agenda || {};
  const sv = (a.services || []).find((x) => x.active !== false) || {}, st = (a.staff || []).find((x) => x.active !== false) || {};
  const b = { customerName: "Lucas", dateKey: agenda.addDays(agenda.localNow(nowMs).dateKey, 1), startMin: 17 * 60, endMin: 17 * 60 + 30, serviceName: sv.name || "Turno", price: Number(sv.price) || 0, staffName: st.name || "" };
  const msg = emailFor("confirmed", b, store, { nowMs });
  await send(apiKey, store, to, { ...msg, ics: false, subject: `Prueba: ${msg.subject}` }, "turno_prueba");
}

module.exports = { sendTest, pickEmail, emailFor, onBookingWritten, dueReviews, reviewRun, reviewUrlOf, sendWaitlistOffer, sendComeback, handleUnsub, unsubLink, unsubToken, groupOn, render };
