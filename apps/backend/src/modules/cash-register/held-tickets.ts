// Tickets en espera de cada caja. Viven en el navegador o la PC de cada caja (posStore.heldCarts),
// así que cada una avisa acá cuántos tiene. Con eso no se cierra un turno (X) ni se genera el Z
// con una venta a medio hacer, aunque el cierre se haga desde otra PC o desde el celular.
//
// Una fila de store_settings por caja ("held_tickets:<clientId>"): se sincroniza con las demás cajas
// y con la nube sin que una pise lo de otra.

const PREFIX = 'held_tickets:';
/** Un aviso de hace más de esto ya no frena: esa caja no volvió a abrir el sistema (se formateó, se cambió…). */
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Las cajas se identifican con un id fijo del equipo ("caja-…"). Hasta la 1.0.154 mandaban uno que cambiaba
 * al reabrir el programa: ese aviso no lo podía borrar nadie y trababa el cierre siete días. Esos no frenan.
 */
const DEVICE_PREFIX = 'caja-';

export interface HeldReport {
  clientId: string;
  sessionId?: string | null;
  terminal?: string | null;
  count: number;
  /** Nombres de los tickets ("Cliente 1", "Mesa 4"), para el aviso */
  names?: string[];
  at?: string;
}

export async function reportHeldTickets(prisma: any, r: HeldReport) {
  const clientId = String(r?.clientId || '').trim().slice(0, 80);
  if (!clientId) return { ok: false };
  const id = PREFIX + clientId;
  const count = Math.max(0, Math.floor(Number(r.count) || 0));
  if (!count) {
    await prisma.storeSetting.deleteMany({ where: { id } });
    return { ok: true };
  }
  const value = JSON.stringify({
    clientId,
    sessionId: r.sessionId || null,
    terminal: r.terminal ? String(r.terminal).slice(0, 60) : null,
    count,
    names: (Array.isArray(r.names) ? r.names : []).slice(0, 10).map((n) => String(n).slice(0, 40)),
    at: new Date().toISOString(),
  });
  await prisma.storeSetting.upsert({ where: { id }, create: { id, value }, update: { value } });
  return { ok: true };
}

async function readAll(prisma: any): Promise<HeldReport[]> {
  const rows = await prisma.storeSetting.findMany({ where: { id: { startsWith: PREFIX } } });
  const now = Date.now();
  const out: HeldReport[] = [];
  for (const row of rows) {
    try {
      const v = JSON.parse(row.value);
      if (!(v?.count > 0)) continue;
      if (!String(v.clientId || '').startsWith(DEVICE_PREFIX)) continue;
      if (now - (Date.parse(v.at) || 0) > STALE_MS) continue;
      out.push(v);
    } catch { /* fila rota: no frena */ }
  }
  return out;
}

const describe = (list: HeldReport[]) => {
  const total = list.reduce((s, x) => s + x.count, 0);
  const where = list.map((x) => {
    const names = (x.names || []).filter(Boolean);
    return `${x.terminal || 'una caja'}${names.length ? ` (${names.join(', ')})` : ''}`;
  }).join('; ');
  return { total, where };
};

/** Mensaje si el turno tiene tickets en espera; null si se puede cerrar. */
export async function heldBlockForSession(prisma: any, session: { id: string; terminalName?: string | null }): Promise<string | null> {
  const list = (await readAll(prisma)).filter((x) =>
    x.sessionId ? x.sessionId === session.id : !!x.terminal && x.terminal === session.terminalName);
  if (!list.length) return null;
  const { total, where } = describe(list);
  return `No se puede cerrar el turno: hay ${total === 1 ? '1 ticket en espera' : `${total} tickets en espera`} en ${where}. Cobralo${total === 1 ? '' : 's'} o borralo${total === 1 ? '' : 's'} antes de cerrar.`;
}

/** Mensaje si alguna caja tiene tickets en espera; null si se puede generar el Z. */
export async function heldBlockForZ(prisma: any): Promise<string | null> {
  const list = await readAll(prisma);
  if (!list.length) return null;
  const { total, where } = describe(list);
  return `No se puede generar el cierre Z: hay ${total === 1 ? '1 ticket en espera' : `${total} tickets en espera`} en ${where}. Cobralo${total === 1 ? '' : 's'} o borralo${total === 1 ? '' : 's'} antes del cierre.`;
}
