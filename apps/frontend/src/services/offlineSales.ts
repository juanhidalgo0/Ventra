// Ventas cobradas que todavía no están en el servidor.
//  - Cola de la PC: lo cobrado sin conexión se manda solo cuando vuelve. Una venta sale de la cola
//    únicamente si el servidor la registró o si el administrador la descarta: nunca por un error.
//  - Intento del celular: si la respuesta se corta, el reintento lleva el mismo id y no se duplica.
// Sin React ni api acá adentro: se prueba con `npm run test:sin-conexion`.

export const OFFLINE_QUEUE = 'pos_offline_sales_queue';

export type QueuedSale = {
  clientSaleId?: string; queuedAt?: string; sessionId?: string; items?: any[]; payments?: { method: string; amount: number }[];
  /** Por qué la rechazó el servidor: espera que alguien la revise */
  rejected?: string; rejectedAt?: number;
  [k: string]: any;
};

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Una venta rechazada se vuelve a probar sola cada tanto (pudo arreglarse la causa) */
export const RETRY_REJECTED_MS = 10 * 60 * 1000;

// Por wifi (http) el navegador no trae randomUUID
export const newSaleId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `pos-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export function readQueue(store: Store = localStorage): QueuedSale[] {
  try { const q = JSON.parse(store.getItem(OFFLINE_QUEUE) || '[]'); return Array.isArray(q) ? q : []; } catch { return []; }
}

function writeQueue(list: QueuedSale[], store: Store) {
  if (list.length) store.setItem(OFFLINE_QUEUE, JSON.stringify(list));
  else store.removeItem(OFFLINE_QUEUE);
}

export const sameSale = (a: QueuedSale, b: QueuedSale) => (a.clientSaleId ? a.clientSaleId === b.clientSaleId : a.queuedAt === b.queuedAt);

/** Siempre se relee antes de guardar: una venta puede haber entrado a la cola mientras tanto */
export const dropSale = (sale: QueuedSale, store: Store = localStorage) => writeQueue(readQueue(store).filter((q) => !sameSale(sale, q)), store);
export const patchSale = (sale: QueuedSale, patch: Partial<QueuedSale>, store: Store = localStorage) =>
  writeQueue(readQueue(store).map((q) => (sameSale(sale, q) ? { ...q, ...patch } : q)), store);

export const saleTotal = (sale: QueuedSale) => (sale.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);

/** El problema no es la venta (sin servidor, sesión o plan vencidos): se espera y se reintenta */
export function shouldWait(err: any): boolean {
  const res = err?.response;
  if (!res) return true;
  if ([401, 408, 429, 502, 503, 504].includes(res.status)) return true;
  return res.status === 403 && res.data?.code === 'SUBSCRIPTION_READ_ONLY';
}

/** Manda la cola de a una. `force` reintenta también las rechazadas hace poco. */
export async function drainQueue(send: (sale: any) => Promise<unknown>, opts: { store?: Store; now?: () => number; force?: boolean } = {}) {
  const store = opts.store || localStorage;
  const now = opts.now || Date.now;
  let sent = 0;
  let rejected = 0;
  for (const sale of readQueue(store)) {
    if (sale.rejected && !opts.force && now() - (sale.rejectedAt || 0) < RETRY_REJECTED_MS) continue;
    const { rejected: _r, rejectedAt: _a, ...payload } = sale;
    try {
      await send(payload);
      dropSale(sale, store);
      sent++;
    } catch (err: any) {
      if (shouldWait(err)) break;
      const msg = err.response?.data?.message;
      patchSale(sale, { rejected: String((Array.isArray(msg) ? msg.join('. ') : msg) || 'El servidor no la aceptó'), rejectedAt: now() }, store);
      rejected++;
    }
  }
  return { sent, rejected };
}

// ─── Celular ───────────────────────────────────────────────────────────────

export type SaleAttempt = { id: string; sig: string; scope: string };

/**
 * Id con el que se manda este cobro. El mismo cobro reintentado lleva el mismo id. Si cambió algo
 * (otro medio de pago, un producto más), `check` es el intento anterior: antes de cobrar de nuevo
 * hay que preguntarle al servidor si llegó a guardarlo.
 */
export function nextAttempt(prev: SaleAttempt | null, sig: string, scope: string): { attempt: SaleAttempt; check: SaleAttempt | null } {
  if (prev && prev.scope === scope && prev.sig === sig) return { attempt: prev, check: null };
  return { attempt: { id: newSaleId(), sig, scope }, check: prev && prev.scope === scope ? prev : null };
}

/** Sin respuesta clara, la venta pudo haberse guardado igual */
export const maybeSaved = (err: any) => !err?.response || [408, 500, 502, 503, 504].includes(err.response.status);
