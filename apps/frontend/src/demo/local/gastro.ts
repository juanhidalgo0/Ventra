/**
 * DEMO EN EL NAVEGADOR: el salón del restaurante (mesas, comandas, reservas, propinas), con la
 * misma forma que apps/backend/src/modules/gastro. Versión simple: sin impresoras ni QR de la mesa
 * (esas rutas contestan vacío). La venta que cobra una mesa marca lo cobrado con settleDining.
 */
import type { DemoDb, Row } from './db';

type Handler = (req: any, params: string[]) => any;
export interface GastroCtx {
  on: (method: string, pattern: string, h: Handler) => void;
  db: () => DemoDb;
  newId: (p: string) => string;
  bad: (msg: string) => Error;
  notFound: (msg?: string) => Error;
  userOf: (id: string | null | undefined) => Row | null;
}

export interface GastroData {
  config: Row | null;
  orders: Row[];
  items: Row[];
  tickets: Row[];
  reservations: Row[];
  tips: Row[];
  soldOut: Record<string, { at: string; by: string | null }>;
}

const DEFAULT_CONFIG = {
  areas: [], stations: [{ id: 'cocina', name: 'Cocina' }], categoryStation: {}, coverPrice: 0, tipPct: 0, counterComanda: false, voidPin: 'mozo', extraGroups: [], qrAuto: 'manual',
  allergens: {}, autoSoldOut: false, waiters: [], kitchenScreen: false, passScreen: false, courses: false,
};
const COURSES: Record<number, string> = { 1: 'Entrada', 2: 'Principal', 3: 'Postre' };
const TIP_METHODS = ['EFECTIVO', 'TARJETA', 'MP', 'TRANSFERENCIA'];
const BILL_STATION = 'cuenta';
const COVER = 'SERVICIO';
const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;
const r3 = (n: any) => Math.round((Number(n) || 0) * 1000) / 1000;
const clean = (v: any, max: number) => (v === null || v === undefined ? null : String(v).trim().slice(0, max) || null);
const people = (n: any) => Math.max(0, Math.min(99, Math.round(Number(n) || 0)));
const tableLabel = (name: string) => (/^\d+$/.test(name.trim()) ? `Mesa ${name.trim()}` : name.trim());
const courseOf = (v: any) => { const n = Math.round(Number(v) || 0); return n >= 1 && n <= 3 ? n : 0; };
const now = () => new Date().toISOString();
/** Día argentino (UTC-3) */
const arDay = (d = new Date()) => new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Salón de ejemplo: lo arma la demo al elegir Gastronomía, para ver mesas sin configurar nada */
export function demoGastroConfig(db: DemoDb) {
  const cat = (name: string) => db.categories.find((c) => c.name === name)?.id;
  const tables = (prefix: string, names: string[], y: number, round = false) => names.map((n, i) => ({ id: `${prefix}${i + 1}`, name: n, x: 1 + i * 2, y, round, seats: 4 }));
  const categoryStation: Record<string, string> = {};
  const bebidas = cat('Bebidas'); if (bebidas) categoryStation[bebidas] = 'barra';
  return {
    ...DEFAULT_CONFIG,
    areas: [
      { id: 'salon', name: 'Salón', tables: [...tables('s', ['1', '2', '3', '4'], 1), ...tables('t', ['5', '6', '7', '8'], 3, true)] },
      { id: 'vereda', name: 'Vereda', tables: tables('v', ['9', '10', '11'], 1, true) },
    ],
    stations: [{ id: 'cocina', name: 'Cocina' }, { id: 'barra', name: 'Barra' }],
    categoryStation, coverPrice: 1500, tipPct: 10, kitchenScreen: true, waiters: ['Martín', 'Sofía'],
  };
}

function data(db: DemoDb): GastroData {
  const d = db as DemoDb & { gastro?: GastroData };
  if (!d.gastro) d.gastro = { config: null, orders: [], items: [], tickets: [], reservations: [], tips: [], soldOut: {} };
  return d.gastro;
}

/** La venta cobró algo de una mesa: lo marca como cobrado y cierra la mesa si no debe nada */
export function settleDining(db: DemoDb, dining: { orderId: string; items: { id: string; qty: number }[] }) {
  const g = data(db);
  const o = g.orders.find((x) => x.id === String(dining?.orderId));
  if (!o) return;
  let paid = 0;
  for (const want of dining.items || []) {
    const it = g.items.find((i) => i.id === String(want.id));
    if (!it || it.voidedAt) continue;
    const q = r3(Math.min(r3(it.quantity - it.paidQty), Number(want.qty) || 0));
    if (q <= 0) continue;
    it.paidQty = r3(it.paidQty + q);
    paid += q * it.unitPrice;
  }
  o.paidTotal = r2((o.paidTotal || 0) + paid);
  o.updatedAt = now();
  if (g.items.filter((i) => i.orderId === o.id && !i.voidedAt).every((i) => i.paidQty >= i.quantity - 0.001)) { o.status = 'CLOSED'; o.closedAt = now(); }
}

export function registerGastro(c: GastroCtx) {
  const { on, bad, notFound } = c;
  const g = () => data(c.db());
  const cfg = (): Row => {
    const x = { ...DEFAULT_CONFIG, ...(g().config || {}) };
    if (!x.stations?.length) x.stations = DEFAULT_CONFIG.stations;
    return x;
  };
  const allTables = () => (cfg().areas as Row[]).flatMap((a) => a.tables as Row[]);
  const nameOf = (req: any) => { const u = c.userOf(req.userId); return u?.fullName || u?.username || null; };
  const isCook = (req: any) => c.userOf(req.userId)?.workRole === 'COCINA';
  const noCook = (req: any) => { if (isCook(req)) throw bad('Tu usuario es de cocina'); };
  const stationOf = (categoryId?: string | null): string | null => {
    const x = cfg();
    const s = categoryId ? x.categoryStation[categoryId] : null;
    if (s === 'none') return null;
    if (s && x.stations.some((st: Row) => st.id === s)) return s;
    return x.stations[0].id;
  };
  const shape = (o: Row) => {
    const items = g().items.filter((i) => i.orderId === o.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const due = items.filter((i) => !i.voidedAt).reduce((t, i) => t + Math.max(0, i.quantity - i.paidQty) * i.unitPrice, 0);
    return { ...o, items, total: r2(due) };
  };
  const getOrder = (id: string) => { const o = g().orders.find((x) => x.id === id); if (!o) throw notFound('No encontré ese pedido'); return shape(o); };
  const openOne = (id: string): Row => {
    const o = g().orders.find((x) => x.id === id);
    if (!o) throw notFound('No encontré ese pedido');
    if (o.status === 'MERGED' && o.mergedInto) return openOne(o.mergedInto);
    if (o.status !== 'OPEN') throw bad(`${o.label} ya está ${o.status === 'CLOSED' ? 'cobrada' : 'cancelada'}`);
    return o;
  };
  const waiterNames = () => {
    const out: string[] = [];
    const users = c.db().users.filter((u) => u.isActive && u.workRole === 'MOZO').map((u) => u.fullName || u.username);
    for (const n of [...(cfg().waiters || []), ...users]) if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n);
    return out;
  };
  const waiterFor = (body: any, req: any) => {
    const wanted = clean(body?.waiter, 60);
    const me = c.userOf(req.userId);
    if (!wanted || me?.workRole === 'MOZO') return { userId: req.userId, userName: nameOf(req) };
    const name = waiterNames().find((n) => n.toLowerCase() === wanted.toLowerCase());
    if (!name) throw bad(`${wanted} no está en la lista de mozos`);
    const u = c.db().users.find((x) => x.fullName === name || x.username === name);
    return { userId: u?.id || null, userName: name };
  };
  const createTickets = (ref: string, head: Row, lines: Row[]) => {
    const by = new Map<string, Row[]>();
    for (const l of lines) if (l.station) by.set(l.station, [...(by.get(l.station) || []), l]);
    let made = 0;
    const today = arDay();
    for (const [station, list] of by) {
      const id = `${ref}-${station}`.slice(0, 120);
      if (g().tickets.some((t) => t.id === id)) continue;
      const last = g().tickets.filter((t) => arDay(new Date(t.createdAt)) === today).reduce((m, t) => Math.max(m, t.number), 0);
      g().tickets.push({
        id, station, number: last + 1, kind: head.kind || 'NUEVO', title: String(head.title).slice(0, 80), subtitle: head.subtitle || null,
        notes: [head.notes, head.stationNotes?.[station]].filter(Boolean).join('\n') || null, orderId: head.orderId || null, saleId: null,
        lines: list.map(({ station: _s, ...l }) => l), status: 'PENDIENTE', doneAt: null, printedAt: now(), printError: null, copies: 0,
        createdAt: now(), updatedAt: now(),
      });
      made++;
    }
    return made;
  };
  const cover = (o: Row) => {
    const id = `cub-${o.id}`;
    const x = cfg();
    const n = o.type === 'MESA' && x.coverPrice > 0 ? Number(o.guests) || 0 : 0;
    const old = g().items.find((i) => i.id === id);
    if (!old) {
      if (n) g().items.push(item({ id, orderId: o.id, productId: COVER, name: 'Cubierto', quantity: n, unitPrice: x.coverPrice, userName: o.userName }));
      return;
    }
    if (old.voidedAt) return;
    old.orderId = o.id; old.quantity = Math.max(n, old.paidQty);
  };
  const item = (p: Row): Row => ({
    note: null, categoryId: null, station: null, course: 0, held: false, extras: [], half: null, paidQty: 0, voidedAt: null, voidedBy: null, voidReason: null,
    createdAt: now(), updatedAt: now(), ...p,
  });
  const voidQty = (o: Row, it: Row, q: number, reason: string, who: string | null) => {
    const mark = { voidedAt: now(), voidedBy: who, voidReason: reason };
    if (q >= it.quantity - 0.001) Object.assign(it, mark);
    else { it.quantity = r3(it.quantity - q); g().items.push({ ...it, id: c.newId('di'), quantity: q, paidQty: 0, ...mark }); }
    if (it.station && !it.held) createTickets(`anula-${it.id}-${Date.now()}`, { kind: 'ANULA', title: o.label, subtitle: who ? `Anuló: ${who}` : null, notes: reason, orderId: o.id },
      [{ name: it.name, quantity: q, note: it.note, extras: (it.extras || []).map((e: Row) => e.name), station: it.station }]);
  };
  const groupsFor = (p: Row) => (cfg().extraGroups as Row[]).filter((gr) => gr.active !== false && !gr.excludeIds?.includes(p.id)
    && (gr.productIds?.includes(p.id) || gr.categories?.includes(c.db().categories.find((x) => x.id === p.categoryId)?.name)));

  on('get', '/gastro/config', () => cfg());
  on('put', '/gastro/config', (req) => {
    const next = { ...cfg(), ...(req.body && typeof req.body === 'object' ? req.body : {}) };
    if (!Array.isArray(next.areas) || !Array.isArray(next.stations) || !next.stations.length) throw bad('Tiene que haber al menos un sector');
    g().config = next;
    return cfg();
  });
  on('get', '/gastro/state', () => {
    const open = g().orders.filter((o) => o.status === 'OPEN').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return {
      short: {}, restock: [], printFailing: 0, soldOut: Object.keys(g().soldOut), waiters: waiterNames(),
      orders: open.map((o) => ({ ...shape(o), ready: g().tickets.filter((t) => t.orderId === o.id && t.status === 'LISTO').length })),
      reservations: g().reservations.filter((r) => r.date === arDay() && r.status === 'BOOKED').sort((a, b) => a.time - b.time),
    };
  });
  on('get', '/gastro/voids', () => g().items.filter((i) => i.voidedAt).sort((a, b) => b.voidedAt.localeCompare(a.voidedAt)).slice(0, 300)
    .map((i) => ({ id: i.id, at: i.voidedAt, name: i.name, quantity: i.quantity, amount: r2(i.quantity * i.unitPrice), by: i.voidedBy, reason: i.voidReason, label: g().orders.find((o) => o.id === i.orderId)?.label || '' })));

  on('post', '/gastro/orders', (req) => {
    noCook(req);
    const b = req.body || {};
    const id = String(b.id || '');
    if (!id) throw bad('Falta el id');
    const type = ['MESA', 'LLEVAR', 'DELIVERY'].includes(b.type) ? b.type : 'MESA';
    const table = type === 'MESA' ? allTables().find((t) => t.id === b.tableId) : null;
    if (type === 'MESA' && !table) throw bad('Esa mesa no existe');
    const same = g().orders.find((o) => o.id === id);
    if (same) return getOrder(same.id);
    const busy = table && g().orders.find((o) => o.tableId === table.id && o.status === 'OPEN');
    if (busy) return getOrder(busy.id);
    const w = waiterFor(b, req);
    const name = clean(b.clientName, 60);
    const o: Row = {
      id, type, tableId: table?.id || null, userId: w.userId, userName: w.userName, status: 'OPEN', paidTotal: 0, mergedInto: null, billAt: null, closedAt: null,
      label: table ? tableLabel(table.name) : `${type === 'DELIVERY' ? 'Delivery' : 'Para llevar'}${name ? ` · ${name}` : ''}`,
      guests: people(b.guests), clientName: name, phone: clean(b.phone, 40), address: clean(b.address, 160), notes: clean(b.notes, 300), createdAt: now(), updatedAt: now(),
    };
    g().orders.push(o);
    cover(o);
    return getOrder(o.id);
  });
  on('get', '/gastro/orders/:id', (_r, [id]) => getOrder(id));
  on('patch', '/gastro/orders/:id', (req, [id]) => {
    noCook(req);
    const b = req.body || {};
    const o = openOne(id);
    if (b.guests !== undefined) o.guests = people(b.guests);
    for (const [k, max] of [['phone', 40], ['address', 160], ['notes', 300]] as const) if (b[k] !== undefined) o[k] = clean(b[k], max);
    if (b.billAt !== undefined) o.billAt = b.billAt ? now() : null;
    if (b.waiter !== undefined) Object.assign(o, waiterFor(b, req));
    if (b.tableId && b.tableId !== o.tableId) {
      const t = allTables().find((x) => x.id === b.tableId);
      if (!t) throw bad('Esa mesa no existe');
      if (g().orders.some((x) => x.tableId === t.id && x.status === 'OPEN')) throw bad(`${tableLabel(t.name)} está ocupada. Para pasar todo ahí, usá Juntar.`);
      Object.assign(o, { tableId: t.id, type: 'MESA', label: tableLabel(t.name) });
      for (const tk of g().tickets) if (tk.orderId === o.id && ['PENDIENTE', 'LISTO'].includes(tk.status)) tk.title = o.label;
    }
    o.updatedAt = now();
    if (b.guests !== undefined) cover(o);
    if (o.billAt && b.printBill) createTickets(`cuenta-${o.id}-${Date.now()}`, { kind: 'CUENTA', title: o.label, orderId: o.id, subtitle: nameOf(req) }, [{ name: 'Cuenta', quantity: 1, station: BILL_STATION }]);
    return getOrder(o.id);
  });
  on('post', '/gastro/orders/:id/send', (req, [id]) => {
    noCook(req);
    const list: Row[] = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!list.length) throw bad('No hay nada para mandar');
    if (list.every((i) => g().items.some((x) => x.id === String(i.id)))) return { order: getOrder(openOne(id).id), tickets: 0 };
    const o = openOne(id);
    const userName = nameOf(req);
    const lines: Row[] = [], waiting: Row[] = [];
    let ref = '';
    for (const i of list) {
      if (g().items.some((x) => x.id === String(i.id))) continue;
      const p = c.db().products.find((x) => x.id === String(i.productId));
      if (!p || !p.isActive) throw bad('Uno de los productos ya no está en la carta. Sacalo y probá de nuevo.');
      const quantity = r3(i.quantity);
      if (!(quantity > 0) || quantity > 999) throw bad(`Cantidad inválida: ${p.name}`);
      const b = i.halfId ? c.db().products.find((x) => x.id === String(i.halfId)) : null;
      const out = [p, b].find((x) => x && g().soldOut[x.id]);
      if (out) throw bad(`Se agotó: ${out.name}. Sacalo del pedido.`);
      let name = p.name, unitPrice = Number(p.salePrice) || 0, half: Row | null = null;
      if (b) {
        const sa = unitPrice, sb = Number(b.salePrice) || 0;
        unitPrice = Math.ceil(Math.round((sa + sb) / 2) / 1000) * 1000;
        const up = unitPrice - (sa + sb) / 2;
        half = { a: p.id, b: b.id, pa: sa + up, pb: sb + up };
        const short = (x: Row) => String(x.baseName || x.name).replace(/^pizza\s+/i, '');
        let attrs: Row = {}; try { attrs = JSON.parse(p.variantAttrs || '{}'); } catch { /* sin talle */ }
        const size = Object.values(attrs).join(' · ');
        name = `Pizza ½ ${short(p)} ½ ${short(b)}${size ? ` (${size})` : ''}`;
      }
      const chosen = new Set((Array.isArray(i.extras) ? i.extras : []).map(String));
      const extras = half ? [] : groupsFor(p).flatMap((gr) => (gr.options as Row[]).filter((x) => chosen.has(`${gr.id}:${x.id}`)).slice(0, Math.max(1, gr.max || 1))).map((x) => ({ name: x.name, price: Number(x.price) || 0 }));
      unitPrice = r2(unitPrice + extras.reduce((t, e) => t + e.price, 0));
      const note = clean(i.note, 160);
      const station = stationOf(p.categoryId);
      const course = courseOf(i.course);
      const held = !!(i.hold && course && station);
      g().items.push(item({ id: String(i.id), orderId: o.id, productId: p.id, name, quantity, unitPrice, note, categoryId: p.categoryId, station, userName, course, held, extras, half }));
      if (held) { waiting.push({ station, text: `${quantity} ${name} (${COURSES[course]})` }); continue; }
      ref = ref || `com-${i.id}`;
      lines.push({ name, quantity, note, extras: extras.map((e) => e.name), station });
    }
    o.billAt = null; o.updatedAt = now();
    let made = 0;
    if (lines.length) {
      const sub = [userName ? `${o.type === 'MESA' ? 'Mozo' : 'Tomó'}: ${userName}` : '', o.guests ? `${o.guests} pers.` : ''].filter(Boolean).join(' · ');
      const later: Record<string, string> = {};
      for (const s of new Set(waiting.map((w) => w.station))) later[s] = `DESPUÉS (esperan que el mozo los marche): ${waiting.filter((w) => w.station === s).map((w) => w.text).join(', ')}`;
      made = createTickets(ref, { title: o.label, subtitle: sub, orderId: o.id, notes: [clean(req.body?.notes, 300), o.type === 'DELIVERY' ? o.address : null, o.notes].filter(Boolean).join('\n') || null, stationNotes: later }, lines);
    }
    return { order: getOrder(o.id), tickets: made };
  });
  on('post', '/gastro/orders/:id/fire', (req, [id]) => {
    noCook(req);
    const o = openOne(id);
    const course = courseOf(req.body?.course);
    const its = g().items.filter((i) => i.orderId === o.id && i.held && !i.voidedAt && (!course || i.course === course));
    let made = 0;
    if (its.length) {
      its.forEach((i) => { i.held = false; });
      const names = [...new Set(its.map((i) => COURSES[i.course]).filter(Boolean))].join(' y ');
      const who = nameOf(req);
      made = createTickets(`marcha-${its[0].id}`, { title: o.label, subtitle: [`MARCHA ${names.toUpperCase()}`, who ? `Mozo: ${who}` : ''].filter(Boolean).join(' · '), orderId: o.id },
        its.map((i) => ({ name: i.name, quantity: r3(i.quantity - i.paidQty) || i.quantity, note: i.note, extras: (i.extras || []).map((e: Row) => e.name), station: i.station })));
    }
    return { order: getOrder(o.id), tickets: made };
  });
  on('post', '/gastro/orders/:id/items/:itemId/void', (req, [id, itemId]) => {
    noCook(req);
    const o = openOne(id);
    const it = g().items.find((i) => i.id === itemId);
    if (!it || it.orderId !== o.id || it.voidedAt) throw bad('Eso ya no está en la mesa');
    const left = r3(it.quantity - it.paidQty);
    const q = r3(Math.min(left, Number(req.body?.quantity) || left));
    if (q <= 0) throw bad('Eso ya está cobrado');
    voidQty(o, it, q, clean(req.body?.reason, 120) || 'Sin motivo', nameOf(req));
    return getOrder(o.id);
  });
  on('post', '/gastro/orders/:id/cancel', (req, [id]) => {
    noCook(req);
    const o = openOne(id);
    const reason = clean(req.body?.reason, 120) || 'Pedido cancelado';
    for (const i of g().items.filter((x) => x.orderId === o.id && !x.voidedAt)) {
      const left = r3(i.quantity - i.paidQty);
      if (left > 0) voidQty(o, i, left, reason, nameOf(req));
    }
    o.status = o.paidTotal > 0 ? 'CLOSED' : 'CANCELLED'; o.closedAt = now();
    return { ok: true };
  });
  on('post', '/gastro/orders/:id/merge', (req, [id]) => {
    noCook(req);
    const from = openOne(id), into = openOne(String(req.body?.intoId));
    if (from.id === into.id) throw bad('Es la misma mesa');
    for (const i of g().items) if (i.orderId === from.id) i.orderId = into.id;
    for (const t of g().tickets) { if (t.orderId === from.id) t.orderId = into.id; if (t.orderId === into.id && ['PENDIENTE', 'LISTO'].includes(t.status)) t.title = into.label; }
    Object.assign(from, { status: 'MERGED', mergedInto: into.id, closedAt: now(), paidTotal: 0 });
    Object.assign(into, { guests: into.guests + from.guests, paidTotal: r2(into.paidTotal + from.paidTotal), billAt: null });
    return getOrder(into.id);
  });
  on('post', '/gastro/orders/:id/delivered', (_r, [id]) => {
    for (const t of g().tickets) if (t.orderId === id && t.status === 'LISTO') t.status = 'ENTREGADO';
    return { ok: true };
  });

  on('post', '/gastro/sold-out', (req) => {
    const pid = String(req.body?.productId || '');
    const p = c.db().products.find((x) => x.id === pid);
    if (!p) throw bad('No encontré ese plato');
    if (req.body?.on === false) delete g().soldOut[pid]; else g().soldOut[pid] = { at: now(), by: nameOf(req) };
    return { soldOut: Object.keys(g().soldOut), name: p.name };
  });
  on('post', '/gastro/sold-out/clear', () => { g().soldOut = {}; return { soldOut: [] }; });

  // Comandas
  on('get', '/gastro/kitchen', (req) => {
    const since = new Date(Date.now() - 14 * 3600_000).toISOString();
    const station = req.query?.station;
    const mine = g().tickets.filter((t) => t.createdAt > since && (station ? t.station === station : t.station !== BILL_STATION));
    return {
      active: mine.filter((t) => ['PENDIENTE', 'LISTO'].includes(t.status)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      recent: mine.filter((t) => t.status === 'ENTREGADO').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 20),
    };
  });
  on('post', '/gastro/kitchen/:id/status', (req, [id]) => {
    if (c.userOf(req.userId)?.workRole === 'MOZO') throw bad('Lo marca la cocina. Cuando esté listo te avisa.');
    const status = String(req.body?.status || '');
    if (!['PENDIENTE', 'LISTO', 'ENTREGADO'].includes(status)) throw bad('Estado inválido');
    const t = g().tickets.find((x) => x.id === id);
    if (!t) throw notFound('No encontré esa comanda');
    const next = t.kind === 'ANULA' && status === 'LISTO' ? 'ENTREGADO' : status;
    t.status = next; t.updatedAt = now();
    t.doneAt = next === 'PENDIENTE' ? null : t.doneAt || now();
    return { ok: true };
  });
  on('get', '/gastro/print-queue', () => []);
  for (const path of ['/gastro/kitchen/:id/claim', '/gastro/kitchen/:id/printed', '/gastro/kitchen/:id/reprint']) on('post', path, () => ({ ok: true }));

  // Reservas
  on('get', '/gastro/reservations', (req) => {
    const day = DAY_RE.test(String(req.query?.date || '')) ? String(req.query.date) : arDay();
    return g().reservations.filter((r) => r.date === day).sort((a, b) => a.time - b.time);
  });
  on('post', '/gastro/reservations', (req) => {
    noCook(req);
    const b = req.body || {};
    const id = String(b.id || '');
    if (!id) throw bad('Falta el id');
    const name = clean(b.name, 60);
    if (!name) throw bad('Falta el nombre');
    if (!DAY_RE.test(String(b.date || ''))) throw bad('Falta el día');
    const time = Math.round(Number(b.time));
    if (!(time >= 0 && time < 24 * 60)) throw bad('Falta la hora');
    const tableId = b.tableId ? String(b.tableId) : null;
    if (tableId && !allTables().some((t) => t.id === tableId)) throw bad('Esa mesa no existe');
    const fields = { name, phone: clean(b.phone, 40), guests: Math.max(1, Math.min(99, Math.round(Number(b.guests) || 2))), date: String(b.date), time, tableId, notes: clean(b.notes, 300) };
    const old = g().reservations.find((r) => r.id === id);
    if (old) return Object.assign(old, fields);
    const row = { id, ...fields, status: 'BOOKED', orderId: null, userName: nameOf(req), createdAt: now() };
    g().reservations.push(row);
    return row;
  });
  on('post', '/gastro/reservations/:id/status', (req, [id]) => {
    const status = String(req.body?.status || '');
    if (!['BOOKED', 'CANCELLED', 'NOSHOW'].includes(status)) throw bad('Estado inválido');
    const r = g().reservations.find((x) => x.id === id);
    if (!r) throw notFound('No encontré esa reserva');
    r.status = status;
    return r;
  });
  on('post', '/gastro/reservations/:id/seat', (req, [id]) => {
    noCook(req);
    const r = g().reservations.find((x) => x.id === id);
    if (!r) throw notFound('No encontré esa reserva');
    if (r.status === 'SEATED' && r.orderId) return getOrder(r.orderId);
    const tableId = String(req.body?.tableId || r.tableId || '');
    if (!tableId) throw bad('Elegí la mesa');
    const table = allTables().find((t) => t.id === tableId);
    if (!table) throw bad('Esa mesa no existe');
    const busy = g().orders.find((o) => o.tableId === tableId && o.status === 'OPEN');
    if (busy) throw bad(`${busy.label} está ocupada. Elegí otra mesa.`);
    const o: Row = {
      id: `res-${r.id}`.slice(0, 64), type: 'MESA', tableId, userId: req.userId, userName: nameOf(req), status: 'OPEN', paidTotal: 0, mergedInto: null, billAt: null, closedAt: null,
      label: tableLabel(table.name), guests: r.guests, clientName: r.name, phone: r.phone, address: null, notes: [`Reserva de ${r.name}`, r.notes].filter(Boolean).join(' · '), createdAt: now(), updatedAt: now(),
    };
    g().orders.push(o);
    cover(o);
    Object.assign(r, { status: 'SEATED', orderId: o.id, tableId });
    return getOrder(o.id);
  });

  // Propinas y cierre del turno
  on('post', '/gastro/tips', (req) => {
    noCook(req);
    const b = req.body || {};
    const id = String(b.id || '');
    if (!id) throw bad('Falta el id');
    const amount = r2(b.amount);
    if (!(amount > 0)) throw bad('Poné cuánto dejaron');
    const old = g().tips.find((t) => t.id === id);
    if (old) return old;
    const o = b.orderId ? g().orders.find((x) => x.id === String(b.orderId)) : null;
    const row = { id, orderId: o?.id || null, label: o?.label || clean(b.label, 60), waiter: clean(b.waiter, 60) || o?.userName || nameOf(req), userId: o?.userId || null, amount, method: TIP_METHODS.includes(b.method) ? b.method : 'EFECTIVO', by: nameOf(req), createdAt: now() };
    g().tips.push(row);
    return row;
  });
  on('post', '/gastro/tips/:id/delete', (_r, [id]) => { g().tips = g().tips.filter((t) => t.id !== id); return { ok: true }; });
  on('get', '/gastro/shift', (req) => {
    const day = DAY_RE.test(String(req.query?.day || '')) ? String(req.query.day) : arDay();
    const inDay = (iso: string) => arDay(new Date(iso)) === day;
    const orders = g().orders.filter((o) => inDay(o.createdAt) && ['OPEN', 'CLOSED'].includes(o.status));
    const by = new Map<string, Row>();
    const row = (name: string | null) => {
      const k = name || 'Sin nombre';
      if (!by.has(k)) by.set(k, { name: k, userId: c.db().users.find((u) => (u.fullName || u.username) === k)?.id || null, tables: 0, open: 0, guests: 0, sold: 0, voided: 0, voids: 0, tips: Object.fromEntries(TIP_METHODS.map((m) => [m, 0])), tipsTotal: 0, cash: 0, list: [] as Row[], workRole: null });
      return by.get(k)!;
    };
    for (const o of orders) { const r = row(o.userName); r.tables++; r.guests += Number(o.guests) || 0; if (o.status === 'OPEN') r.open++; }
    for (const i of g().items) {
      const o = orders.find((x) => x.id === i.orderId);
      if (!o || i.productId === COVER) continue;
      const r = row(o.userName || i.userName);
      const amount = i.quantity * i.unitPrice;
      if (i.voidedAt) { r.voided += amount; r.voids++; } else r.sold += amount;
    }
    for (const t of g().tips.filter((x) => inDay(x.createdAt))) {
      const r = row(t.waiter);
      r.tips[t.method] += t.amount; r.tipsTotal += t.amount;
      r.list.push({ id: t.id, amount: t.amount, method: t.method, label: t.label, at: t.createdAt });
    }
    const rows = [...by.values()].map((r) => ({ ...r, sold: r2(r.sold), voided: r2(r.voided), tipsTotal: r2(r.tipsTotal), tipsOwed: r2(r.tips.TARJETA + r.tips.MP + r.tips.TRANSFERENCIA) })).sort((a, b) => b.sold - a.sold);
    return { day, rows };
  });
  on('get', '/gastro/report', (req) => {
    const from = DAY_RE.test(String(req.query?.from || '')) ? String(req.query.from) : arDay();
    const to = DAY_RE.test(String(req.query?.to || '')) ? String(req.query.to) : from;
    const inRange = (iso: string) => { const d = arDay(new Date(iso)); return d >= from && d <= to; };
    const by = new Map<string, Row>();
    for (const s of c.db().sales.filter((x) => x.status === 'COMPLETED' && inRange(x.createdAt))) {
      for (const i of s.items) {
        if (['VENTA_RAPIDA', 'SERVICIO', 'PAGO_CTA_CTE'].includes(i.productId)) continue;
        const cur = by.get(i.productId) || { productId: i.productId, name: i.productName, qty: 0, revenue: 0 };
        cur.qty += i.quantity; cur.revenue += i.total;
        by.set(i.productId, cur);
      }
    }
    const dishes: Row[] = [...by.values()].map((d): Row => {
      const p = c.db().products.find((x) => x.id === d.productId);
      const unitCost = p ? Number(p.costPrice) || null : null;
      const cost = unitCost === null ? null : r2(unitCost * d.qty);
      const profit = cost === null ? null : r2(d.revenue - cost);
      return { ...d, revenue: r2(d.revenue), category: c.db().categories.find((x) => x.id === p?.categoryId)?.name || null, unitCost, cost, profit, marginPct: profit === null || !(d.revenue > 0) ? null : Math.round((profit / d.revenue) * 1000) / 10, kind: profit === null ? 'SIN_COSTO' : 'NORMAL' };
    }).sort((a, b) => b.revenue - a.revenue);
    // Estrella, caballito, joya o para revisar: por cuánto se pide y cuánto deja cada plato, dentro de su categoría
    for (const cat of new Set(dishes.map((d) => d.category))) {
      const rows = dishes.filter((d) => d.category === cat && d.kind !== 'SIN_COSTO' && d.qty > 0);
      const units = rows.reduce((t, d) => t + d.qty, 0);
      const avg = units > 0 ? rows.reduce((t, d) => t + d.profit, 0) / units : 0;
      for (const d of rows) {
        const popular = d.qty / units >= 0.7 / rows.length, rich = d.profit / d.qty >= avg;
        d.kind = popular ? (rich ? 'ESTRELLA' : 'CABALLITO') : rich ? 'JOYA' : 'REVISAR';
      }
    }
    for (const d of dishes) if (d.kind === 'NORMAL') d.kind = 'REVISAR';
    const known = dishes.filter((d) => d.profit !== null);
    return {
      from, to, dishes, staff: [], kitchen: [],
      totals: { revenue: r2(dishes.reduce((t, d) => t + d.revenue, 0)), profit: r2(known.reduce((t, d) => t + (d.profit || 0), 0)), revenueWithCost: r2(known.reduce((t, d) => t + d.revenue, 0)), noCost: dishes.length - known.length },
    };
  });
  on('post', '/gastro/translate', () => { throw bad('En la demo no se traduce la carta. En tu Ventra lo hace la IA en un minuto.'); });
  on('post', '/gastro/qr-order', () => { throw bad('Los pedidos del QR de la mesa se prueban con tu Ventra.'); });
  on('post', '/gastro/comanda', () => ({ ok: true, tickets: 0 }));
}
