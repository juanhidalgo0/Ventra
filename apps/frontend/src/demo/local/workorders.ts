/**
 * DEMO EN EL NAVEGADOR: encargos de la imprenta (con seña), con la misma forma que
 * apps/backend/src/modules/workorders. Seña y entrega se cobran como ventas de la caja.
 */
import type { DemoDb, Row } from './db';

type Handler = (req: any, params: string[]) => any;
export interface WorkOrdersCtx {
  on: (method: string, pattern: string, h: Handler) => void;
  db: () => DemoDb;
  newId: (p: string) => string;
  bad: (msg: string) => Error;
  notFound: (msg?: string) => Error;
  userOf: (id: string | null | undefined) => Row | null;
  /** Registra una venta como POST /sales */
  sale: (userId: string, body: Row) => Row;
}
interface WoData { orders: Row[]; logs: Row[]; seq: number }

const r2 = (n: any) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
const now = () => new Date().toISOString();
const OPEN = ['PENDIENTE', 'EN_PROCESO', 'LISTO'];
const LABEL: Record<string, string> = { CREATE: 'Tomó el encargo', EDIT: 'Editó el encargo', STATUS: 'Cambió el estado', NOTES: 'Corrigió las notas', NOTIFIED: 'Avisó por WhatsApp', COLLECT: 'Cobró una seña', DELIVER: 'Entregó', CANCEL: 'Canceló' };
const daysFromNow = (d: number, hour = 12) => { const t = new Date(); t.setDate(t.getDate() + d); t.setHours(hour, 0, 0, 0); return t.toISOString(); };

function data(db: DemoDb): WoData {
  const d = db as DemoDb & { workOrders?: WoData };
  if (!d.workOrders) d.workOrders = { orders: [], logs: [], seq: 1 };
  return d.workOrders;
}

/** Imprenta: clientes y encargos en todos los estados, con seña y uno atrasado (como la demo con servidor) */
export function seedImprenta(db: DemoDb, newId: (p: string) => string) {
  const g = data(db);
  if (g.orders.length) return;
  const admin = db.users.find((u) => u.username === 'ADMIN');
  const client = (name: string, phone: string, extra: Row = {}) => {
    let c = db.clients.find((x) => x.name === name);
    if (!c) {
      c = { id: newId('cl'), name, businessName: null, dni: null, cuit: null, ivaCondition: 'CONSUMIDOR_FINAL', phone, address: null, locality: null, email: null, balance: 0, creditLimit: null,
        monthlyInvoice: false, printA5: false, addresses: null, authorizedPickups: null, priceList: 'RETAIL', tradeDiscountPercentage: null, discounts: null, sellerId: null, isActive: true, createdAt: now(), updatedAt: now(), ...extra };
      db.clients.push(c);
    }
    return c;
  };
  const espiga = client('Panadería La Espiga', '1155550123', { address: 'Av. San Martín 1450' });
  const rios = client('Estudio Contable Ríos', '1155550188', { cuit: '30-71234567-8', ivaCondition: 'RESPONSABLE_INSCRIPTO' });
  const laura = client('Laura Méndez', '1155550142');
  const escuela = client('Escuela N° 12', '1155550170', { address: 'Belgrano 320' });
  const product = (name: string) => db.products.find((p) => p.name === name && p.sku?.startsWith('DEMO-IMPRENTA-'));
  const orders: [Row, string, string, string, number, Row[], string?][] = [
    [espiga, 'EN_PROCESO', 'ALTA', daysFromNow(1, 10), 30000, [{ product: 'VOLANTES A5 X1000', specs: 'Ilustración 115 g, frente y dorso. Diseño enviado por WhatsApp.', quantity: 1 }]],
    [rios, 'PENDIENTE', 'MEDIA', daysFromNow(3, 18), 20000, [{ product: 'TARJETAS PERSONALES X100', specs: 'Tres nombres distintos. Papel 300 g mate con laminado.', quantity: 3 }, { product: 'SELLO AUTOMÁTICO 38X14', specs: 'Razón social y CUIT', quantity: 1 }]],
    [laura, 'LISTO', 'MEDIA', new Date(Date.now() + 3 * 3600e3).toISOString(), 9500, [{ product: 'TAZA SUBLIMADA', specs: 'Foto del cumpleaños y el nombre "Sofi"', quantity: 2 }]],
    [escuela, 'EN_PROCESO', 'ALTA', daysFromNow(-1, 12), 0, [{ product: 'ANILLADO HASTA 100 HOJAS', specs: 'Apuntes de 5° grado, tapa transparente', quantity: 12 }], 'Lo retira la secretaria'],
    [escuela, 'PENDIENTE', 'BAJA', daysFromNow(6, 12), 0, [{ description: 'Lona para el acto', specs: 'Lona front 3 x 2 m con ojales, archivo de la escuela', quantity: 6, price: 16000 }]],
  ];
  for (const [cl, status, priority, dueAt, dep, lines, notes] of orders) {
    const items = lines.map((it) => {
      const p = it.product ? product(it.product) : null;
      const unitPrice = it.price ?? p?.salePrice ?? 0;
      return { id: newId('woi'), productId: p?.id ?? null, description: p?.name ?? it.description, specs: it.specs, quantity: it.quantity, unitPrice, total: r2(unitPrice * it.quantity) };
    });
    const total = r2(items.reduce((s, i) => s + i.total, 0));
    const deposit = Math.min(dep, total);
    const id = newId('wo');
    const number = g.seq++;
    g.orders.push({ id, number, clientId: cl.id, userId: admin?.id || null, status, priority, receivedAt: daysFromNow(-2, 11), dueAt, notes: notes || null, total, deposit,
      readyAt: status === 'LISTO' ? now() : null, notifiedAt: null, deliveredAt: null, saleId: null, source: 'LOCAL', items, createdAt: daysFromNow(-2, 11), updatedAt: now() });
    g.logs.push({ id: newId('log'), orderId: id, userId: admin?.id, action: 'CREATE', detail: `Total ${total}`, at: daysFromNow(-2, 11) });
    if (deposit > 0) {
      const before = cl.balance; cl.balance = r2(before - deposit);
      db.accountMovements.push({ id: newId('am'), clientId: cl.id, saleId: null, userId: admin?.id, type: 'PAYMENT', amount: deposit, balanceBefore: before, balanceAfter: cl.balance, description: `Seña del encargo N° ${number}`, createdAt: daysFromNow(-2, 11) });
    }
  }
}

export function registerWorkOrders(c: WorkOrdersCtx) {
  const { on, bad, notFound } = c;
  const g = () => data(c.db());
  const out = (o: Row): Row => {
    const cl = o.clientId ? c.db().clients.find((x) => x.id === o.clientId) : null;
    const u = c.userOf(o.userId);
    return { ...o, client: cl ? { id: cl.id, name: cl.name, phone: cl.phone, address: cl.address, locality: cl.locality, cuit: cl.cuit, balance: cl.balance } : null, user: u ? { fullName: u.fullName, username: u.username } : null };
  };
  const withHistory = (o: Row) => ({
    ...out(o),
    history: g().logs.filter((l) => l.orderId === o.id).map((l) => { const u = c.userOf(l.userId); return { at: l.at, who: u?.fullName || u?.username || 'Alguien', action: l.action, label: LABEL[l.action] || l.action, detail: l.detail || null, byOwner: false }; }),
  });
  const find = (id: string) => { const o = g().orders.find((x) => x.id === id); if (!o) throw notFound('Encargo no encontrado'); return o; };
  const log = (req: any, id: string, action: string, detail: string | null = null) => g().logs.push({ id: c.newId('log'), orderId: id, userId: req.userId, action, detail, at: now() });

  on('get', '/work-orders', (req) => {
    const q = req.query || {};
    let list = g().orders.filter((o) => (!q.status || q.status === 'ACTIVOS' ? OPEN.includes(o.status) : q.status === 'TODOS' || o.status === q.status) && (!q.clientId || o.clientId === q.clientId));
    const s = String(q.search || '').trim().toLowerCase();
    if (s) list = list.filter((o) => String(o.number) === s || (o.notes || '').toLowerCase().includes(s) || o.items.some((i: Row) => i.description.toLowerCase().includes(s)) || (c.db().clients.find((x) => x.id === o.clientId)?.name || '').toLowerCase().includes(s));
    return list.sort((a, b) => (a.dueAt || '9').localeCompare(b.dueAt || '9') || a.createdAt.localeCompare(b.createdAt)).map(out);
  });
  on('get', '/work-orders/:id', (_r, [id]) => withHistory(find(id)));
  on('put', '/work-orders/:id', (req, [id]) => {
    const b = req.body || {};
    const items = (Array.isArray(b.items) ? b.items : []).map((i: Row) => {
      const quantity = Number(i.quantity), unitPrice = Number(i.unitPrice);
      return { id: c.newId('woi'), productId: i.productId ? String(i.productId) : null, description: String(i.description || '').trim().slice(0, 200), specs: i.specs ? String(i.specs).trim().slice(0, 1000) : null, quantity, unitPrice, total: r2(quantity * unitPrice) };
    }).filter((i: Row) => i.description && i.quantity > 0 && i.unitPrice >= 0);
    if (!items.length) throw bad('Cargá al menos un trabajo');
    const total = r2(items.reduce((s: number, i: Row) => s + i.total, 0));
    let clientId: string | null = b.clientId ? String(b.clientId) : null;
    if (clientId && !c.db().clients.some((x) => x.id === clientId)) throw bad('El cliente del encargo no existe');
    if (!clientId && String(b.clientName || '').trim()) {
      const cl = { id: c.newId('cl'), name: String(b.clientName).trim().slice(0, 120), businessName: null, dni: null, cuit: null, ivaCondition: 'CONSUMIDOR_FINAL', phone: String(b.clientPhone || '').replace(/[^\d+]/g, '') || null, address: null, locality: null, email: null, balance: 0, creditLimit: null,
        monthlyInvoice: false, printA5: false, addresses: null, authorizedPickups: null, priceList: 'RETAIL', tradeDiscountPercentage: null, discounts: null, sellerId: null, isActive: true, createdAt: now(), updatedAt: now() };
      c.db().clients.push(cl); clientId = cl.id;
    }
    const fields = { clientId, priority: ['ALTA', 'MEDIA', 'BAJA'].includes(b.priority) ? b.priority : 'MEDIA', dueAt: b.dueAt || null, notes: b.notes ? String(b.notes).slice(0, 2000) : null, total, items, updatedAt: now() };
    const old = g().orders.find((x) => x.id === id);
    if (old) {
      if (!OPEN.includes(old.status)) throw bad(old.status === 'ENTREGADO' ? 'Este encargo ya se entregó: no se puede cambiar' : 'Este encargo está cancelado');
      if (total + 0.009 < old.deposit) throw bad(`El total no puede ser menor que la seña cobrada (${old.deposit})`);
      const was = old.total;
      Object.assign(old, fields);
      log(req, id, 'EDIT', Math.abs(total - was) > 0.009 ? `Total ${was} → ${total}` : null);
      return out(old);
    }
    const o = { id, number: g().seq++, userId: req.userId, status: 'PENDIENTE', receivedAt: b.receivedAt || now(), deposit: 0, readyAt: null, notifiedAt: null, deliveredAt: null, saleId: null, source: 'LOCAL', createdAt: now(), ...fields };
    g().orders.push(o);
    log(req, id, 'CREATE', `Total ${total}`);
    return out(o);
  });
  on('post', '/work-orders/:id/status', (req, [id]) => {
    const status = String(req.body?.status || '');
    if (!OPEN.includes(status)) throw bad('Estado inválido');
    const o = find(id);
    if (!OPEN.includes(o.status)) throw bad('Este encargo ya está cerrado');
    if (o.status !== status) log(req, id, 'STATUS', status);
    Object.assign(o, { status, readyAt: status === 'LISTO' ? o.readyAt || now() : null });
    return withHistory(o);
  });
  on('post', '/work-orders/:id/notes', (req, [id]) => {
    const o = find(id), b = req.body || {};
    if (!OPEN.includes(o.status)) throw bad('Este encargo ya está cerrado');
    if (b.notes !== undefined) o.notes = b.notes ? String(b.notes).slice(0, 2000) : null;
    for (const it of o.items) if (b.specs?.[it.id] !== undefined) it.specs = b.specs[it.id] ? String(b.specs[it.id]).slice(0, 1000) : null;
    log(req, id, 'NOTES');
    return withHistory(o);
  });
  on('post', '/work-orders/:id/notified', (req, [id]) => { const o = find(id); o.notifiedAt = now(); log(req, id, 'NOTIFIED'); return withHistory(o); });
  on('post', '/work-orders/:id/collect', (req, [id]) => {
    const o = find(id), b = req.body || {};
    if (!OPEN.includes(o.status)) throw bad('Este encargo ya está cerrado');
    if (!o.clientId) throw bad('Para cobrar una seña, el encargo tiene que tener cliente');
    const amount = r2(b.amount);
    if (!(amount > 0)) throw bad('Poné cuánto deja de seña');
    if (o.total > 0 && amount > r2(o.total - o.deposit) + 0.009) throw bad('La seña no puede ser mayor que lo que falta pagar');
    const cl = c.db().clients.find((x) => x.id === o.clientId)!;
    const method = String(b.method || 'CASH');
    const saleId = `sena-${id}-${String(b.key || Date.now()).replace(/[^\w-]/g, '').slice(0, 40)}`;
    if (c.db().sales.some((s) => s.id === saleId)) return withHistory(o);
    c.sale(req.userId, { clientSaleId: saleId, sessionId: b.sessionId, clientId: o.clientId, notes: `Seña del encargo N° ${o.number}`,
      items: [{ productId: 'PAGO_CTA_CTE', productName: `SEÑA ENCARGO N° ${o.number} - ${cl.name}`, quantity: 1, price: amount }], payments: [{ method, amount }] });
    const before = cl.balance; cl.balance = r2(before - amount);
    c.db().accountMovements.push({ id: c.newId('am'), clientId: cl.id, saleId, userId: req.userId, type: 'PAYMENT', amount, balanceBefore: before, balanceAfter: cl.balance, description: `Seña del encargo N° ${o.number}`, createdAt: now() });
    o.deposit = r2(o.deposit + amount);
    log(req, id, 'COLLECT', `${amount} (${method})`);
    return withHistory(o);
  });
  on('post', '/work-orders/:id/deliver', (req, [id]) => {
    const o = find(id), b = req.body || {};
    if (o.status === 'ENTREGADO') return withHistory(o);
    if (!OPEN.includes(o.status)) throw bad('Este encargo está cancelado');
    const rest = r2(o.total - o.deposit);
    const payments = (Array.isArray(b.payments) ? b.payments : []).map((p: Row) => ({ method: String(p.method || 'CASH'), amount: r2(p.amount) })).filter((p: Row) => p.amount > 0);
    const paid = r2(payments.reduce((s: number, p: Row) => s + p.amount, 0));
    if (Math.abs(paid - rest) > 0.009) throw bad(`Falta cobrar ${rest}: lo que se pagó no coincide`);
    const saleId = `enc-${id}`;
    if (!c.db().sales.some((s) => s.id === saleId)) {
      c.sale(req.userId, { clientSaleId: saleId, sessionId: b.sessionId, clientId: o.clientId || undefined, notes: `Encargo N° ${o.number}`,
        items: o.items.map((it: Row) => ({ productId: it.productId || 'VENTA_RAPIDA', productName: it.productId ? it.description : `${it.description}${it.specs ? ` (${String(it.specs).slice(0, 80)})` : ''}`, quantity: it.quantity, price: it.unitPrice })),
        payments: [...(o.deposit > 0 ? [{ method: 'DEBT', amount: r2(o.deposit) }] : []), ...payments] });
    }
    Object.assign(o, { status: 'ENTREGADO', saleId, deliveredAt: now(), readyAt: o.readyAt || now() });
    log(req, id, 'DELIVER', rest > 0 ? `Cobró ${rest}` : null);
    return withHistory(o);
  });
  on('post', '/work-orders/:id/cancel', (req, [id]) => {
    const o = find(id);
    if (o.status === 'ENTREGADO') throw bad('Este encargo ya se entregó: para devolverlo, anulá la venta');
    if (o.status !== 'CANCELADO') { o.status = 'CANCELADO'; log(req, id, 'CANCEL', o.deposit > 0 ? `Seña de ${o.deposit} a favor del cliente` : null); }
    return withHistory(o);
  });
}
