/**
 * DEMO EN EL NAVEGADOR: distribuidora (preventa y reparto), con la misma forma que
 * apps/backend/src/modules/preorders. Versión simple: los precios salen de la ficha del producto
 * (sin combos, listas por cliente ni facturas), y la rendición pasa lo cobrado a la cuenta del cliente.
 */
import type { DemoDb, Row } from './db';

type Handler = (req: any, params: string[]) => any;
export interface DistribCtx {
  on: (method: string, pattern: string, h: Handler) => void;
  db: () => DemoDb;
  newId: (p: string) => string;
  bad: (msg: string) => Error;
  notFound: (msg?: string) => Error;
  userOf: (id: string | null | undefined) => Row | null;
}
interface DistribData { orders: Row[]; runs: Row[]; seq: number; runSeq: number }

const r2 = (n: any) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
const now = () => new Date().toISOString();
const day = (d: number, hour = 8) => { const t = new Date(); t.setDate(t.getDate() + d); t.setHours(hour, 0, 0, 0); return t.toISOString(); };
const bultosOf = (items: Row[]) => items.reduce((s, i) => s + (Number(i.packSize) > 1 ? i.quantity / i.packSize : 0), 0);

function data(db: DemoDb): DistribData {
  const d = db as DemoDb & { distrib?: DistribData };
  if (!d.distrib) d.distrib = { orders: [], runs: [], seq: 1, runSeq: 1 };
  return d.distrib;
}

/** Lo entregado de cada renglón (todo, salvo una entrega parcial o no entregado) */
function delivered(o: Row) {
  if (!o.deliveryStatus || o.deliveryStatus === 'NOT_DELIVERED') return [];
  const ch: Record<string, number> = o.deliveredItems || {};
  return o.items.map((it: Row) => ({ ...it, quantity: o.deliveryStatus === 'PARTIAL' && ch[it.id] !== undefined ? Math.max(0, Math.min(Number(ch[it.id]) || 0, it.quantity)) : it.quantity }))
    .filter((it: Row) => it.quantity > 0);
}
const deliveredTotal = (o: Row) => r2(delivered(o).reduce((s: number, it: Row) => s + it.quantity * it.unitPrice, 0));

/** Vendedor, chofer, comercios por localidad, cinco pedidos y un reparto armado para mañana */
export function seedDistribuidora(db: DemoDb, newId: (p: string) => string) {
  const g = data(db);
  if (g.orders.length) return;
  const user = (username: string, fullName: string, workRole: string) => {
    let u = db.users.find((x) => x.username === username);
    if (!u) { u = { id: newId('u'), username, password: '1234', fullName, role: 'CASHIER', workRole, avatarUrl: null, isActive: true, createdAt: now() }; db.users.push(u); }
    u.isActive = true;
    return u;
  };
  const seller = user('CARLOS', 'Carlos Gómez', 'VENDEDOR');
  const driver = user('DIEGO', 'Diego Ruiz', 'CHOFER');
  const shop = (name: string, phone: string, address: string, locality: string) => {
    let c = db.clients.find((x) => x.name === name);
    if (!c) {
      c = { id: newId('cl'), name, businessName: null, dni: null, cuit: null, ivaCondition: 'CONSUMIDOR_FINAL', phone, address, locality, email: null, balance: 0, creditLimit: 300000,
        monthlyInvoice: false, printA5: false, addresses: null, authorizedPickups: null, priceList: 'RETAIL', tradeDiscountPercentage: null, discounts: null, sellerId: seller.id, isActive: true, createdAt: now(), updatedAt: now() };
      db.clients.push(c);
    }
    return c;
  };
  const shops = [
    shop('Almacén Don José', '1155550201', 'Mitre 845', 'Quilmes'), shop('Kiosco El Paso', '1155550202', 'Rivadavia 120', 'Quilmes'),
    shop('Autoservicio Mari', '1155550203', 'Zapiola 560', 'Bernal'), shop('Despensa La Esquina', '1155550204', 'Belgrano 77', 'Bernal'),
    shop('Maxikiosco 24 hs', '1155550205', 'Av. Las Flores 1200', 'Wilde'),
  ];
  const catalog = db.products.filter((p) => p.sku?.startsWith('DEMO-DISTRIBUIDORA-'));
  const byName = (n: string) => catalog.find((p) => p.name === n);
  const orders: [number, [string, number][]][] = [
    [0, [['GASEOSA COLA 2,25L', 4], ['YERBA MATE 1KG', 2], ['FIDEOS GUISEROS 500G', 1]]],
    [1, [['ALFAJOR TRIPLE', 3], ['CHICLES X20', 1], ['AGUA MINERAL 2L', 2]]],
    [2, [['CERVEZA LATA 473ML', 2], ['ACEITE DE GIRASOL 900ML', 1], ['LAVANDINA 1L', 2]]],
    [3, [['PAPEL HIGIÉNICO X4', 1], ['CARAMELOS MASTICABLES X100', 1], ['GASEOSA COLA 2,25L', 2]]],
    [4, [['ALFAJOR TRIPLE', 2], ['JUGO EN POLVO NARANJA', 1], ['CERVEZA LATA 473ML', 1]]],
  ];
  const run: Row = { id: newId('run'), runNumber: g.runSeq++, date: day(1), driverName: driver.fullName, driverUserId: driver.id, vehicle: 'Kangoo AB 123 CD', notes: null, status: 'ARMANDO', settledAt: null, expectedCash: null, cashReceived: null, createdAt: now(), updatedAt: now() };
  g.runs.push(run);
  orders.forEach(([s, lines], i) => {
    const items = lines.map(([name, packs]) => {
      const p = byName(name);
      if (!p) return null;
      const size = p.unitsPerPack > 1 ? p.unitsPerPack : null;
      const quantity = packs * (size || 1);
      const unitPrice = size && p.packPrice ? r2(p.packPrice / size) : p.salePrice;
      return { id: newId('poi'), productId: p.id, productName: p.name, quantity, packSize: size, unitPrice, total: r2(quantity * unitPrice) };
    }).filter(Boolean) as Row[];
    const onRun = i < 3;
    g.orders.push(order({
      id: newId('po'), orderNumber: g.seq++, clientId: shops[s].id, userId: seller.id, deliveryDate: day(onRun ? 1 : 2), items,
      total: r2(items.reduce((t, it) => t + it.total, 0)), runId: onRun ? run.id : null, stopOrder: onRun ? i + 1 : null, createdAt: day(0, 9 + i),
    }));
  });
}

const order = (o: Row): Row => ({
  status: 'PENDING', notes: null, saleId: null, deliveryStatus: null, deliveryReason: null, deliveredItems: null, paidCash: 0, paidTransfer: 0, prevCash: 0, prevTransfer: 0,
  deliveredAt: null, transferCheckedAt: null, transferCheckedBy: null, updatedAt: now(), ...o,
});

export function registerDistrib(c: DistribCtx) {
  const { on, bad, notFound } = c;
  const g = () => data(c.db());
  const clientOut = (id: string | null) => {
    const cl = id ? c.db().clients.find((x) => x.id === id) : null;
    return cl ? { id: cl.id, name: cl.name, address: cl.address, locality: cl.locality, phone: cl.phone, cuit: cl.cuit, dni: cl.dni, ivaCondition: cl.ivaCondition, balance: cl.balance, creditLimit: cl.creditLimit } : null;
  };
  const orderOut = (o: Row): Row => {
    const u = c.userOf(o.userId);
    return { ...o, deliveredItems: o.deliveredItems ? JSON.stringify(o.deliveredItems) : null, client: clientOut(o.clientId), user: u ? { fullName: u.fullName, username: u.username } : null };
  };
  const getOrder = (id: string) => { const o = g().orders.find((x) => x.id === id); if (!o) throw notFound('Pedido no encontrado'); return o; };

  // ── Preventa ──
  on('get', '/preorders', (req) => {
    const q = req.query || {};
    let list = g().orders.filter((o) => (!q.status || q.status === 'ALL' || o.status === q.status) && (!q.unassigned || !o.runId)
      && (!q.from || o.createdAt >= new Date(q.from).toISOString()) && (!q.to || o.createdAt <= new Date(q.to).toISOString())
      && (!q.clientId || o.clientId === q.clientId) && (!q.userId || o.userId === q.userId));
    if (q.locality && !q.clientId) list = list.filter((o) => clientOut(o.clientId)?.locality === q.locality);
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 500).map(orderOut);
  });
  on('get', '/preorders/committed', () => {
    const out: Record<string, number> = {};
    for (const o of g().orders) if (o.status === 'PENDING') for (const it of o.items) out[it.productId] = Math.round(((out[it.productId] || 0) + it.quantity) * 1000) / 1000;
    return out;
  });
  on('get', '/preorders/last-by-client', () => {
    const out: Record<string, Row> = {};
    for (const o of [...g().orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      if (o.clientId && !out[o.clientId] && ['PENDING', 'BILLED'].includes(o.status)) out[o.clientId] = { id: o.id, orderNumber: o.orderNumber, date: o.createdAt, items: o.items };
    }
    return out;
  });
  on('get', '/preorders/report', (req) => {
    const { from, to } = req.query || {};
    const list = g().orders.filter((o) => o.status !== 'CANCELLED' && (!from || o.createdAt >= from) && (!to || o.createdAt <= to));
    const sellers = new Map<string, Row>(), zones = new Map<string, Row>(), products = new Map<string, Row>(), reasons = new Map<string, Row>();
    const totals = { orders: list.length, ordered: 0, delivered: 0, rejected: 0 };
    const add = (map: Map<string, Row>, key: string, base: Row, o: Row, got: number, lost: number) => {
      const x = map.get(key) || { ...base, orders: 0, clients: new Set<string>(), ordered: 0, delivered: 0, rejected: 0, pending: 0 };
      x.orders++; x.ordered += o.total; x.delivered += got; x.rejected += lost;
      if (!o.deliveryStatus) x.pending += o.total;
      if (o.clientId) x.clients.add(o.clientId);
      map.set(key, x);
    };
    for (const o of list) {
      const done = !!o.deliveryStatus;
      const got = done ? deliveredTotal(o) : 0;
      const lost = done ? r2(o.total - got) : 0;
      totals.ordered += o.total; totals.delivered += got; totals.rejected += lost;
      const u = c.userOf(o.userId);
      add(sellers, o.userId, { userId: o.userId, name: u?.fullName || u?.username || 'Sin nombre' }, o, got, lost);
      const zone = clientOut(o.clientId)?.locality || 'Sin localidad';
      add(zones, zone, { zone }, o, got, lost);
      for (const it of done ? delivered(o) : o.items) {
        const p = products.get(it.productId) || { productId: it.productId, name: it.productName, units: 0, bultos: 0, amount: 0 };
        p.units += it.quantity; p.bultos += it.packSize > 1 ? it.quantity / it.packSize : 0; p.amount += it.quantity * it.unitPrice;
        products.set(it.productId, p);
      }
      if (lost > 0.009 || o.deliveryStatus === 'NOT_DELIVERED') {
        const reason = o.deliveryReason || 'Sin motivo';
        const r = reasons.get(reason) || { reason, count: 0, amount: 0 };
        r.count++; r.amount += lost; reasons.set(reason, r);
      }
    }
    const fin = (m: Map<string, Row>) => [...m.values()].map((x) => ({ ...x, clients: x.clients.size })).sort((a: Row, b: Row) => b.ordered - a.ordered);
    const debt = new Map<string, Row>();
    for (const cl of c.db().clients) {
      if (!cl.isActive || !(cl.balance > 0.009)) continue;
      const zone = cl.locality || 'Sin localidad';
      const z = debt.get(zone) || { zone, total: 0, clients: [] };
      z.total += cl.balance; z.clients.push({ id: cl.id, name: cl.name, balance: cl.balance, overLimit: cl.creditLimit > 0 && cl.balance > cl.creditLimit });
      debt.set(zone, z);
    }
    return {
      from, to, totals, sellers: fin(sellers), zones: fin(zones), products: [...products.values()].sort((a, b) => b.amount - a.amount),
      reasons: [...reasons.values()].sort((a, b) => b.count - a.count), lostClients: [], debtByZone: [...debt.values()].sort((a, b) => b.total - a.total),
    };
  });
  on('get', '/preorders/commissions', () => ({ sellers: [], month: new Date().toISOString().slice(0, 7) }));
  on('get', '/preorders/purchase-suggestion', () => []);
  on('get', '/preorders/:id', (_r, [id]) => orderOut(getOrder(id)));
  on('put', '/preorders/:id', (req, [id]) => {
    const b = req.body || {};
    const items: Row[] = [];
    for (const i of Array.isArray(b.items) ? b.items : []) {
      const p = c.db().products.find((x) => x.id === String(i.productId));
      const quantity = Number(i.quantity);
      if (!p || !(quantity > 0)) continue;
      const packSize = Number(i.packSize) > 1 && Number(p.unitsPerPack) === Math.round(Number(i.packSize)) ? Math.round(Number(i.packSize)) : null;
      const unitPrice = packSize ? r2((Number(p.packPrice) || p.salePrice * packSize) / packSize) : p.salePrice;
      const same = items.find((x) => x.productId === p.id && x.packSize === packSize);
      if (same) { same.quantity += quantity; same.total = r2(same.quantity * same.unitPrice); continue; }
      items.push({ id: c.newId('poi'), productId: p.id, productName: p.name, quantity, packSize, unitPrice, total: r2(quantity * unitPrice) });
    }
    if (!items.length) throw bad('El pedido no tiene productos');
    const clientId = b.clientId ? String(b.clientId) : null;
    if (clientId && !c.db().clients.some((x) => x.id === clientId)) throw bad('El cliente del pedido no existe');
    const fields = { clientId, notes: b.notes ? String(b.notes).slice(0, 500) : null, deliveryDate: b.deliveryDate || null, items, total: r2(items.reduce((s, i) => s + i.total, 0)), updatedAt: now() };
    const old = g().orders.find((x) => x.id === id);
    if (old) {
      if (b.fromOnline) return orderOut(old);
      if (old.status !== 'PENDING') throw bad(old.status === 'BILLED' ? 'Este pedido ya se cobró en la caja: no se puede cambiar' : 'Este pedido está cancelado');
      Object.assign(old, fields);
      return orderOut(old);
    }
    const o = order({ id, orderNumber: g().seq++, userId: req.userId, runId: null, stopOrder: null, createdAt: now(), ...fields });
    g().orders.push(o);
    return orderOut(o);
  });
  on('post', '/preorders/:id/cancel', (_r, [id]) => {
    const o = getOrder(id);
    if (o.status === 'BILLED') throw bad('Este pedido ya se cobró: para devolverlo, anulá la venta');
    o.status = 'CANCELLED';
    return orderOut(o);
  });

  // ── Reparto ──
  const runOut = (r: Row) => {
    const orders = g().orders.filter((o) => o.runId === r.id).sort((a, b) => (a.stopOrder ?? 999) - (b.stopOrder ?? 999) || a.createdAt.localeCompare(b.createdAt)).map(orderOut);
    const onRoute = new Map<string, number>();
    if (r.status === 'EN_REPARTO') for (const o of orders) if (o.status === 'BILLED' && o.clientId) onRoute.set(o.clientId, (onRoute.get(o.clientId) || 0) + o.total);
    for (const o of orders) (o as Row).prevDebt = o.clientId ? r2(Math.max(0, (Number(o.client?.balance) || 0) - (onRoute.get(o.clientId) || 0))) : 0;
    const shortages: Row[] = [];
    if (r.status === 'ARMANDO') {
      const need = new Map<string, number>();
      for (const o of orders) if (o.status === 'PENDING') for (const it of o.items) need.set(it.productId, (need.get(it.productId) || 0) + it.quantity);
      for (const [pid, units] of need) {
        const p = c.db().products.find((x) => x.id === pid);
        if (p && (p.stock || 0) < units - 1e-9) shortages.push({ productId: p.id, name: p.name, needed: units, stock: p.stock || 0, packSize: p.unitsPerPack > 1 ? p.unitsPerPack : null });
      }
    }
    return { ...r, orders, shortages };
  };
  const getRun = (id: string) => { const r = g().runs.find((x) => x.id === id); if (!r) throw notFound('Reparto no encontrado'); return r; };
  const driverFields = (b: Row) => {
    if (b?.driverUserId === undefined) return {};
    if (!b.driverUserId) return { driverUserId: null };
    const u = c.userOf(String(b.driverUserId));
    if (!u) throw bad('Ese chofer ya no existe');
    return { driverUserId: u.id, driverName: b.driverName ? String(b.driverName).slice(0, 80) : u.fullName || u.username };
  };
  const assign = (runId: string, ids: string[]) => ids.forEach((id, i) => { const o = g().orders.find((x) => x.id === id && x.status === 'PENDING'); if (o) { o.runId = runId; o.stopOrder = i + 1; } });

  on('get', '/delivery-runs/today', () => {
    const since = new Date(); since.setHours(0, 0, 0, 0);
    const pending = g().orders.filter((o) => o.status === 'PENDING' && !o.runId);
    const zones = new Map<string, Row>();
    for (const o of pending) {
      const zone = (clientOut(o.clientId)?.locality || '').trim() || 'Sin localidad';
      const z = zones.get(zone) || { zone, count: 0, bultos: 0, total: 0 };
      z.count++; z.bultos += bultosOf(o.items); z.total = r2(z.total + o.total);
      zones.set(zone, z);
    }
    const runs = g().runs.filter((r) => ['ARMANDO', 'EN_REPARTO'].includes(r.status) || (r.status === 'CERRADO' && r.settledAt >= since.toISOString())).map((r) => {
      const live = g().orders.filter((o) => o.runId === r.id && o.status !== 'CANCELLED');
      const onRoute = live.filter((o) => o.status === 'BILLED');
      return {
        id: r.id, runNumber: r.runNumber, status: r.status, date: r.date, driverName: r.driverName, stops: live.length, registered: onRoute.filter((o) => o.deliveryStatus).length,
        bultos: r2(live.reduce((s, o) => s + bultosOf(o.items), 0)), total: r2(live.reduce((s, o) => s + o.total, 0)),
        cashSoFar: r2(onRoute.reduce((s, o) => s + o.paidCash + o.prevCash, 0)), transferSoFar: r2(onRoute.reduce((s, o) => s + o.paidTransfer + o.prevTransfer, 0)),
        expectedCash: r.expectedCash, cashReceived: r.cashReceived, zones: [...new Set(live.map((o) => clientOut(o.clientId)?.locality).filter(Boolean))].sort(),
      };
    });
    const sales = c.db().sales.filter((s) => s.status === 'COMPLETED' && s.createdAt >= since.toISOString());
    const byMethod: Record<string, number> = {};
    let sold = 0, soldCount = 0;
    for (const s of sales) {
      for (const p of s.payments) if (p.method !== 'DEBT') byMethod[p.method] = r2((byMethod[p.method] || 0) + p.amount);
      if (!s.items.some((i: Row) => i.productId === 'PAGO_CTA_CTE')) { sold += s.total; if (s.total > 0) soldCount++; }
    }
    const collected = r2(Object.values(byMethod).reduce((a, b) => a + b, 0));
    const debtors = c.db().clients.filter((x) => x.isActive && x.balance > 0.009).sort((a, b) => b.balance - a.balance)
      .map((x) => ({ id: x.id, name: x.name, locality: x.locality, balance: x.balance, creditLimit: x.creditLimit, phone: x.phone }));
    const overLimit = debtors.filter((x) => x.creditLimit > 0 && x.balance > x.creditLimit);
    const zl = [...zones.values()];
    return {
      orders: { pending: pending.length, newToday: pending.filter((o) => o.createdAt >= since.toISOString()).length, zones: zl, bultos: r2(zl.reduce((s, z) => s + z.bultos, 0)), total: r2(zl.reduce((s, z) => s + z.total, 0)) },
      runs,
      money: {
        collected, cash: byMethod.CASH || 0, transfer: byMethod.TRANSFERENCIA || 0, other: r2(collected - (byMethod.CASH || 0) - (byMethod.TRANSFERENCIA || 0)),
        sold: r2(sold), soldCount, onStreet: r2(runs.filter((r) => r.status === 'EN_REPARTO').reduce((s, r) => s + r.total, 0)),
        owed: r2(debtors.reduce((s, x) => s + x.balance, 0)), debtorsCount: debtors.length, topDebtors: debtors.slice(0, 5), overLimit: overLimit.slice(0, 5), overLimitCount: overLimit.length,
      },
    };
  });
  on('get', '/delivery-runs', (req) => {
    const q = req.query || {};
    return g().runs.filter((r) => (!q.status || q.status === 'ALL' || r.status === q.status) && (q.driver !== 'me' || r.driverUserId === req.userId))
      .sort((a, b) => b.date.localeCompare(a.date) || b.runNumber - a.runNumber).map((r) => {
        const live = g().orders.filter((o) => o.runId === r.id && o.status !== 'CANCELLED');
        return { ...r, stops: live.length, bultos: bultosOf(live.flatMap((o) => o.items)), total: r2(live.reduce((s, o) => s + o.total, 0)), zones: [...new Set(live.map((o) => clientOut(o.clientId)?.locality).filter(Boolean))].sort() };
      });
  });
  on('get', '/delivery-runs/drivers', () => {
    const rank = (u: Row) => (u.workRole === 'CHOFER' ? 0 : u.role === 'ADMIN' ? 1 : 2);
    return c.db().users.filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.fullName || u.username, role: u.role, workRole: u.workRole }))
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'es'));
  });
  on('get', '/delivery-runs/:id', (_r, [id]) => runOut(getRun(id)));
  on('post', '/delivery-runs', (req) => {
    const b = req.body || {};
    const ids: string[] = Array.isArray(b.orderIds) ? b.orderIds.map(String) : [];
    if (!ids.length) throw bad('Elegí al menos un pedido para el reparto');
    const r: Row = { id: c.newId('run'), runNumber: g().runSeq++, date: b.date || now(), driverName: b.driverName ? String(b.driverName).slice(0, 80) : null, driverUserId: null,
      vehicle: b.vehicle ? String(b.vehicle).slice(0, 80) : null, notes: b.notes || null, status: 'ARMANDO', settledAt: null, expectedCash: null, cashReceived: null, createdAt: now(), updatedAt: now(), ...driverFields(b) };
    g().runs.push(r);
    assign(r.id, ids);
    return runOut(r);
  });
  on('patch', '/delivery-runs/:id', (req, [id]) => {
    const r = getRun(id), b = req.body || {};
    if (b.status !== undefined && b.status !== r.status) throw bad(b.status === 'EN_REPARTO' ? 'Usá "Salió a reparto"' : 'El reparto se cierra rindiéndolo');
    for (const k of ['driverName', 'vehicle', 'notes']) if (b[k] !== undefined) r[k] = b[k] ? String(b[k]).slice(0, 500) : null;
    if (b.date) r.date = b.date;
    if (b.driverName !== undefined && b.driverUserId === undefined) r.driverUserId = null;
    Object.assign(r, driverFields(b));
    return runOut(r);
  });
  on('put', '/delivery-runs/:id/stops', (req, [id]) => {
    const r = getRun(id);
    if (r.status !== 'ARMANDO') throw bad('El reparto ya salió: no se pueden cambiar las paradas');
    const ids: string[] = (req.body?.orderIds || []).map(String);
    for (const o of g().orders) if (o.runId === id && !ids.includes(o.id)) { o.runId = null; o.stopOrder = null; }
    assign(id, ids);
    return runOut(r);
  });
  on('delete', '/delivery-runs/:id', (_r, [id]) => {
    const r = getRun(id);
    if (r.status !== 'ARMANDO') throw bad('El reparto ya salió: no se puede deshacer');
    for (const o of g().orders) if (o.runId === id) { o.runId = null; o.stopOrder = null; }
    g().runs = g().runs.filter((x) => x.id !== id);
    return { ok: true };
  });
  // Salió a reparto: cada pedido queda como venta a la cuenta corriente del cliente y el stock sale
  on('post', '/delivery-runs/:id/dispatch', (req, [id]) => {
    const r = getRun(id);
    if (r.status !== 'ARMANDO') throw bad('El reparto ya salió');
    const live = g().orders.filter((o) => o.runId === id && o.status === 'PENDING');
    if (!live.length) throw bad('El reparto no tiene pedidos');
    const db = c.db();
    const t = now();
    for (const o of live) {
      const saleId = c.newId('sale');
      const saleNumber = db.seq.sale++;
      const items = o.items.map((it: Row) => ({ id: c.newId('si'), saleId, productId: it.productId, productName: it.productName, unitPrice: it.unitPrice, quantity: it.quantity, subtotal: it.total, discount: 0, total: it.total, packSize: it.packSize }));
      db.sales.push({ id: saleId, saleNumber, userId: req.userId, sessionId: null, clientId: o.clientId, subtotal: o.total, discount: 0, total: o.total, paymentMethodSummary: 'DEBT', status: 'COMPLETED',
        notes: `Pedido N° ${o.orderNumber} (reparto ${r.runNumber})`, pickedUpBy: null, clientAddress: null, isAcopio: false, acopioStatus: 'NONE', createdAt: t, updatedAt: t, items,
        payments: [{ id: c.newId('pay'), saleId, method: 'DEBT', amount: o.total, reference: null, createdAt: t }] });
      for (const it of o.items) {
        const p = db.products.find((x) => x.id === it.productId);
        if (!p || p.unlimitedStock) continue;
        const before = p.stock; p.stock = before - it.quantity;
        db.inventoryMovements.push({ id: c.newId('im'), productId: p.id, userId: req.userId, type: 'SALE', quantity: -it.quantity, stockBefore: before, stockAfter: p.stock, reason: null, reference: `Reparto ${r.runNumber}`, createdAt: t });
      }
      const cl = db.clients.find((x) => x.id === o.clientId);
      if (cl) {
        const before = cl.balance; cl.balance = r2(before + o.total);
        db.accountMovements.push({ id: c.newId('am'), clientId: cl.id, saleId, userId: req.userId, type: 'DEBT', amount: o.total, balanceBefore: before, balanceAfter: cl.balance, description: `Venta #${saleNumber} (reparto ${r.runNumber})`, pickedUpBy: null, createdAt: t });
      }
      Object.assign(o, { status: 'BILLED', saleId });
    }
    r.status = 'EN_REPARTO';
    return { created: live.length, errors: [], warnings: [], invoiced: false, run: runOut(r) };
  });
  const saveDelivery = (r: Row, o: Row, b: Row) => {
    if (r.status !== 'EN_REPARTO') throw bad(r.status === 'ARMANDO' ? 'Primero marcá que el reparto salió' : 'El reparto ya se rindió');
    if (o.runId !== r.id || o.status !== 'BILLED') throw bad('Este pedido no salió en el reparto');
    const status = String(b?.status || '');
    if (!['DELIVERED', 'PARTIAL', 'NOT_DELIVERED'].includes(status)) throw bad('Elegí qué pasó con la entrega');
    let deliveredItems: Record<string, number> | null = null;
    if (status === 'PARTIAL') {
      deliveredItems = {};
      for (const it of o.items) { const q = Number(b?.items?.[it.id]); deliveredItems[it.id] = Number.isFinite(q) ? Math.max(0, Math.min(q, it.quantity)) : it.quantity; }
    }
    const total = deliveredTotal({ ...o, deliveryStatus: status, deliveredItems });
    if (status === 'PARTIAL' && total <= 0) throw bad('Si no se entregó nada, elegí "No se entregó"');
    const cash = status === 'NOT_DELIVERED' ? 0 : r2(Math.max(0, Number(b?.cash) || 0));
    const transfer = status === 'NOT_DELIVERED' ? 0 : r2(Math.max(0, Number(b?.transfer) || 0));
    if (cash + transfer > total + 0.01) throw bad(`Se cobró más de lo entregado (${total})`);
    Object.assign(o, { deliveryStatus: status, deliveryReason: b?.reason ? String(b.reason).slice(0, 200) : null, deliveredItems, paidCash: cash, paidTransfer: transfer, deliveredAt: now(),
      prevCash: r2(Math.max(0, Number(b?.prevCash) || 0)), prevTransfer: r2(Math.max(0, Number(b?.prevTransfer) || 0)) });
  };
  on('put', '/delivery-runs/:id/stops/:orderId/delivery', (req, [id, orderId]) => { const r = getRun(id); saveDelivery(r, getOrder(orderId), req.body || {}); return runOut(r); });
  on('put', '/delivery-runs/:id/stops/:orderId/transfer-check', (req, [id, orderId]) => {
    const o = getOrder(orderId);
    const u = c.userOf(req.userId);
    Object.assign(o, req.body?.checked ? { transferCheckedAt: now(), transferCheckedBy: u?.fullName || u?.username || null } : { transferCheckedAt: null, transferCheckedBy: null });
    return runOut(getRun(id));
  });
  on('put', '/delivery-runs/:id/deliveries', (req, [id]) => {
    const r = getRun(id), b = req.body || {};
    const payment = String(b.payment || '');
    if (!['cash', 'transfer', 'debt'].includes(payment)) throw bad('Elegí cómo pagaron');
    for (const oid of (b.orderIds || []).map(String)) {
      const o = g().orders.find((x) => x.id === oid && x.runId === id);
      if (!o || o.status !== 'BILLED') continue;
      const total = deliveredTotal({ ...o, deliveryStatus: 'DELIVERED', deliveredItems: null });
      saveDelivery(r, o, { status: 'DELIVERED', cash: payment === 'cash' ? total : 0, transfer: payment === 'transfer' ? total : 0 });
    }
    return runOut(r);
  });
  // Rendición: lo cobrado baja la deuda; lo no entregado vuelve al stock y queda pendiente para otro reparto
  on('post', '/delivery-runs/:id/settle', (req, [id]) => {
    const r = getRun(id);
    if (r.status !== 'EN_REPARTO') throw bad(r.status === 'ARMANDO' ? 'Primero marcá que el reparto salió' : 'El reparto ya se rindió');
    const onRoute = g().orders.filter((o) => o.runId === id && o.status === 'BILLED');
    const missing = onRoute.filter((o) => !o.deliveryStatus);
    if (missing.length) throw bad(`Falta anotar ${missing.length} parada${missing.length === 1 ? '' : 's'}`);
    const db = c.db(), t = now();
    let cash = 0;
    for (const o of onRoute) {
      const cl = db.clients.find((x) => x.id === o.clientId);
      const back = r2(o.total - deliveredTotal(o));
      const paid = r2(o.paidCash + o.paidTransfer + o.prevCash + o.prevTransfer);
      cash += o.paidCash + o.prevCash;
      if (cl && back > 0) { const before = cl.balance; cl.balance = r2(before - back); db.accountMovements.push({ id: c.newId('am'), clientId: cl.id, saleId: o.saleId, userId: req.userId, type: 'PAYMENT', amount: back, balanceBefore: before, balanceAfter: cl.balance, description: `Devolución del reparto ${r.runNumber}`, createdAt: t }); }
      if (cl && paid > 0) { const before = cl.balance; cl.balance = r2(before - paid); db.accountMovements.push({ id: c.newId('am'), clientId: cl.id, saleId: null, userId: req.userId, type: 'PAYMENT', amount: paid, balanceBefore: before, balanceAfter: cl.balance, description: `Cobrado en el reparto ${r.runNumber}`, createdAt: t }); }
      // Lo que volvió en el camión entra al stock
      const left = new Map(delivered(o).map((it: Row) => [it.id, it.quantity]));
      const rest: Row[] = [];
      for (const it of o.items) {
        const q = it.quantity - Number(left.get(it.id) || 0);
        if (q <= 0) continue;
        rest.push({ ...it, id: c.newId('poi'), quantity: q, total: r2(q * it.unitPrice) });
        const p = db.products.find((x) => x.id === it.productId);
        if (p && !p.unlimitedStock) { const before = p.stock; p.stock = before + q; db.inventoryMovements.push({ id: c.newId('im'), productId: p.id, userId: req.userId, type: 'RETURN', quantity: q, stockBefore: before, stockAfter: p.stock, reason: 'Volvió del reparto', reference: `Reparto ${r.runNumber}`, createdAt: t }); }
      }
      o.status = 'DELIVERED';
      if (o.deliveryStatus === 'NOT_DELIVERED' && rest.length) {
        g().orders.push(order({ id: c.newId('po'), orderNumber: g().seq++, clientId: o.clientId, userId: o.userId, deliveryDate: null, items: rest, total: r2(rest.reduce((s, i) => s + i.total, 0)), runId: null, stopOrder: null, createdAt: t, notes: `No se entregó en el reparto ${r.runNumber}` }));
      }
    }
    const received = Number(req.body?.cashReceived);
    Object.assign(r, { status: 'CERRADO', settledAt: t, expectedCash: r2(cash), cashReceived: Number.isFinite(received) ? received : r2(cash) });
    return { errors: [], warnings: [], expectedCash: r2(cash), run: runOut(r) };
  });
  on('get', '/delivery-runs/:id/invoices', () => ({ enabled: false, invoices: [] }));
  on('post', '/delivery-runs/:id/invoices', () => ({ queued: 0, warnings: ['En la demo no se factura. En tu Ventra sale la factura de ARCA de cada pedido.'] }));
}
