// Borrado de los datos de las pruebas sin tarjeta que terminaron hace PURGE_DAYS (60) días sin pagar.
// Pedido del dueño el 2026-12-10: que el admin no se llene de cuentas que nunca pagaron.
//
// Qué se borra (todo lo del comercio): sus tiendas en ventra_stores (con subcolecciones: productos,
// pedidos, turnos...) y sus archivos en Storage, la copia de ventas en Neon (sync_*), los archivos de
// historia, las fotos de productos, los equipos vinculados (así ninguna caja vuelve a subir nada) y
// los documentos sueltos por uid. La carpeta de la caja web la borra el anfitrión (ventraCloudAccess
// con purgedCheck). La cuenta queda como lápida mínima (status "purged"): sin eso, la misma cuenta de
// Google podría volver a pedir otra prueba gratis y el admin no sabría que existió.
// La cuenta de Google (Firebase Auth) no se toca: si vuelve, entra a un Ventra vacío y paga.
const { noCardPurgeDue, PURGE_DAYS } = require("./subscription-rules");
const runSql = (sql, text, params) => (typeof sql.query === "function" ? sql.query(text, params) : sql(text, params));

const UID_DOCS = ["ventra_push", "ventra_staff_access", "ventra_fiscal_keys", "pin_fails", "logos", "ventra_cloud_homes"];
const KEEP_FIELDS = ["email", "name", "plan", "planName", "trialUsed", "trialNoCardAt", "trialEndsAt", "trialDays", "createdAt",
  "signupRubro", "signupUtm", "referredBy", "referralCode"];

/** Cuentas a borrar entre las que siguen con trialNoCard (puro, se prueba solo). */
function dueAccounts(docs, nowMs, adminEmails = []) {
  const admins = new Set(adminEmails.map((e) => String(e).toLowerCase()));
  return docs.filter((d) => {
    const a = d.data || {};
    return !admins.has(String(a.email || "").toLowerCase()) && noCardPurgeDue(a, nowMs);
  });
}

/** Lápida: lo mínimo para saber que existió y que ya usó la prueba (puro). */
function tombstone(a, FieldValue) {
  const out = { status: "purged", purgedAt: FieldValue.serverTimestamp(), trialUsed: true };
  for (const k of KEEP_FIELDS) if (a[k] !== undefined && a[k] !== null) out[k] = a[k];
  return out;
}

/**
 * Borra todo lo de un comercio. deps: { db, admin, bucket, sql (opcional, Neon), logger }.
 * Vuelve a leer la cuenta adentro de una transacción antes de dejar la lápida: si justo dejó la
 * tarjeta o pagó, no se borra nada.
 */
async function purgeAccount(deps, uid, nowMs = Date.now()) {
  const { db, admin, bucket, sql, logger } = deps;
  const ref = db.collection("ventra_accounts").doc(uid);
  const snap = await ref.get();
  if (!snap.exists || !noCardPurgeDue(snap.data(), nowMs)) return { skipped: "ya no corresponde" };
  // Un cobro acreditado (aunque la cuenta diga otra cosa) frena el borrado
  const paid = await ref.collection("payments").limit(1).get();
  if (!paid.empty) return { skipped: "tiene pagos" };

  // 1) Primero la lápida, con la condición re-chequeada: desde acá la cuenta ya no está en prueba
  const ok = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || !noCardPurgeDue(s.data(), nowMs)) return false;
    tx.set(ref, tombstone(s.data(), admin.firestore.FieldValue));
    return true;
  });
  if (!ok) return { skipped: "cambió al borrar" };

  const done = { stores: 0, devices: 0 };
  // 2) Equipos vinculados: ninguna caja (PC, celular o caja web) vuelve a sincronizar
  const devices = await db.collection("ventra_devices").where("uid", "==", uid).get();
  for (const d of devices.docs) { await d.ref.delete(); done.devices++; }
  const staff = await db.collection("ventra_staff_devices").where("uid", "==", uid).get().catch(() => ({ docs: [] }));
  for (const d of staff.docs) await d.ref.delete();
  // Código de empleados del comercio
  const access = await db.collection("ventra_staff_access").doc(uid).get();
  const code = access.exists && access.data().code;
  if (code) await db.collection("ventra_store_codes").doc(String(code)).delete().catch(() => {});

  // 3) Tiendas del comercio (con todo lo de adentro) y sus archivos
  const stores = await db.collection("ventra_stores").where("ownerUid", "==", uid).get();
  for (const st of stores.docs) {
    await db.recursiveDelete(st.ref);
    if (bucket) {
      await bucket.deleteFiles({ prefix: `ventra_stores/${st.id}/` }).catch(() => {});
      await bucket.deleteFiles({ prefix: `ventra_private/${st.id}/` }).catch(() => {});
    }
    done.stores++;
  }

  // 4) Sueltos por uid
  for (const c of UID_DOCS) await db.collection(c).doc(uid).delete().catch(() => {});
  if (bucket) {
    await bucket.deleteFiles({ prefix: `tenants/${uid}/` }).catch(() => {});
    await bucket.deleteFiles({ prefix: `sync-archive/${uid}/` }).catch(() => {});
  }

  // 5) Copia de ventas en Neon
  if (sql) {
    for (const t of ["sync_rows", "sync_nodes", "sync_archives", "sync_tenants"]) {
      await runSql(sql, `DELETE FROM ${t} WHERE tenant_id = $1`, [uid]).catch((err) => logger && logger.warn(`Borrado: ${t} de ${uid}`, err.message));
    }
  }
  if (logger) logger.info(`Ventra: datos de ${uid} borrados (prueba sin tarjeta, ${PURGE_DAYS} días sin pagar)`, done);
  return { purged: true, ...done };
}

/** Corrida diaria: hasta `limit` cuentas por vez. */
async function run(deps, { nowMs = Date.now(), limit = 40, adminEmails = [] } = {}) {
  const snap = await deps.db.collection("ventra_accounts").where("trialNoCard", "==", true).get();
  const due = dueAccounts(snap.docs.map((d) => ({ id: d.id, data: d.data() })), nowMs, adminEmails).slice(0, limit);
  const out = { due: due.length, purged: [], skipped: 0, failed: 0 };
  for (const d of due) {
    try {
      const r = await purgeAccount(deps, d.id, nowMs);
      if (r.purged) out.purged.push({ uid: d.id, email: d.data.email || null });
      else out.skipped++;
    } catch (err) {
      out.failed++;
      if (deps.logger) deps.logger.error(`Ventra: no se pudo borrar ${d.id}`, err);
    }
  }
  return out;
}

module.exports = { PURGE_DAYS, UID_DOCS, KEEP_FIELDS, dueAccounts, tombstone, purgeAccount, run };
