// ═══════════════════════════════════════════════════════════════════
// Acceso gratis permanente (ventra_accounts.freeAccess)
// Cuentas que no pagan a propósito: la del dueño de Ventra, las de Kiosco Paulos y alguna
// que se regala. En el admin van aparte ("Gratis"): no son clientes que pagan, ni morosos,
// ni "probó y no pagó", y lo que tengan registrado no suma en lo cobrado.
//
//   freeAccess: { since, by, note, prevPaidUntil }
//
// Marcarla deja paidUntil en FREE_UNTIL para que la caja, la factura y la agenda (que miran
// paidUntil) no la corten nunca. prevPaidUntil guarda el vencimiento de antes: al desmarcarla
// vuelve a ese (si ya pasó, queda en gracia o en solo lectura como cualquier otra).
// Todo es puro salvo los valores de Firestore que recibe, para probarlo con node
// (test/free-access.test.cjs).
// ═══════════════════════════════════════════════════════════════════

const FREE_UNTIL = new Date("2099-12-31T23:59:59-03:00");

const isFree = (a) => !!(a && a.freeAccess && a.freeAccess.since);

/** Campos para marcarla. current: Timestamp de paidUntil (o null). T: admin.firestore.Timestamp. */
function markFields({ current, by, note, now = new Date(), T, prev }) {
  // Si ya estaba marcada se conserva el vencimiento de antes, no el de 2099
  const keep = prev !== undefined ? prev : current && current.toMillis && current.toMillis() < FREE_UNTIL.getTime() - 1000 ? current : null;
  return {
    freeAccess: { since: T.fromDate(now), by: String(by || ""), note: String(note || "").slice(0, 200), prevPaidUntil: keep || null },
    paidUntil: T.fromDate(FREE_UNTIL),
  };
}

/** Campos para desmarcarla: vuelve al vencimiento de antes (o lo deja sin fecha si no tenía). */
function unmarkFields(account, del) {
  const prev = account && account.freeAccess ? account.freeAccess.prevPaidUntil || null : null;
  return { freeAccess: del, paidUntil: prev || del };
}

/** Lo que devuelve el admin de cada cuenta (null si no es gratis). */
function view(a, tsToIso) {
  if (!isFree(a)) return null;
  const f = a.freeAccess;
  return { since: tsToIso(f.since), by: f.by || null, note: f.note || "", prevPaidUntil: tsToIso(f.prevPaidUntil) };
}

module.exports = { FREE_UNTIL, isFree, markFields, unmarkFields, view };
