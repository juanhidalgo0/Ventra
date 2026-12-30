/**
 * DEMO EN EL NAVEGADOR (sin servidor). Contesta en el navegador los pedidos que la app le
 * hace a la API (/api/...), con la misma forma que el backend real (apps/backend/src/modules).
 * Solo lo que usa una demo de kiosco: entrar, productos, caja, ventas, cierres X/Z, panel,
 * clientes y cuenta corriente. Cualquier otra lectura devuelve "vacío" y cualquier otra
 * escritura avisa que en la demo no está disponible (ver boot.ts).
 */
import { applyRubros } from './rubros';
import { registerGastro, settleDining, demoGastroConfig } from './gastro';
import { registerDistrib, seedDistribuidora } from './distrib';
import { registerWorkOrders, seedImprenta } from './workorders';
import { DemoDb, Row, buildZReport, saveDbSoon, sessionSummary, zSummaryOf, paymentBreakdownOf } from './db';

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra: Row = {}) { super(message); }
}
/** No hay ruta simulada: boot.ts decide qué contestar */
export class NotSimulated extends Error {}

const bad = (msg: string) => new HttpError(400, msg);
const notFound = (msg = 'No encontrado') => new HttpError(404, msg);

export interface Req {
  method: string;
  path: string; // sin /api ni query: "/products/123"
  query: Record<string, string>;
  body: any;
  userId: string | null;
}

// ---------------------------------------------------------------------------------------------

let db!: DemoDb;
let images: Record<string, string> = {};
export function attachDb(d: DemoDb, imgs: Record<string, string>) { db = d; images = imgs; }

const nowIso = () => new Date().toISOString();
const newId = (p: string) => `${p}_${(db.seq.id++).toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const num = (v: any) => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
const norm = (s: string) => (s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
const inRange = (iso: string, from?: string, to?: string) => (!from || iso >= new Date(from).toISOString()) && (!to || iso <= new Date(to).toISOString());
const VIRTUAL: Record<string, string> = { VENTA_RAPIDA: 'Venta Rápida', SERVICIO: 'Cargo por servicio', PAGO_CTA_CTE: 'PAGO CUENTA CORRIENTE', VIRTUAL_LOAD_1: 'Carga Virtual 1', VIRTUAL_LOAD_2: 'Carga Virtual 2' };

/** Pasa por la caja sin ser venta de mercadería */
const NOT_SALES = ['PAGO_CTA_CTE', 'VIRTUAL_LOAD_1', 'VIRTUAL_LOAD_2'];

function userOf(id: string | null | undefined) { return db.users.find((u) => u.id === id) || null; }
function publicUser(u: Row | null) {
  if (!u) return null;
  const { password: _p, ...rest } = u;
  return { ...rest, agendaStaffId: null };
}
const userRef = (id: string) => { const u = userOf(id); return u ? { id: u.id, fullName: u.fullName, username: u.username, role: u.role } : null; };
const isAdmin = (req: Req) => userOf(req.userId)?.role === 'ADMIN';
function needUser(req: Req) { if (!userOf(req.userId)) throw new HttpError(401, 'Sesión vencida'); return req.userId!; }

function category(id?: string | null) {
  const c = db.categories.find((x) => x.id === id);
  return c ? { id: c.id, name: c.name, color: c.color, icon: c.icon, parentCategory: null } : null;
}

/** Un producto como lo devuelve el servidor (con su categoría y la foto como enlace) */
function productOut(p: Row): Row {
  const { imageKey, ...rest } = p;
  return {
    ...rest,
    imageUrl: p.imageUrl || (imageKey ? images[imageKey] || null : null),
    category: category(p.categoryId),
    brand: null, supplier: null, additionalBarcodes: p.additionalBarcodes || [], kitItems: [], parentKits: [],
  };
}

function soldUnits(days: number) {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const map = new Map<string, number>();
  for (const s of db.sales) {
    if (s.status !== 'COMPLETED' || s.createdAt < since) continue;
    for (const i of s.items) map.set(i.productId, (map.get(i.productId) || 0) + i.quantity);
  }
  return map;
}

function saleOut(s: Row, opts: { product?: boolean } = {}): Row {
  const client = s.clientId ? db.clients.find((c) => c.id === s.clientId) : null;
  const session = db.sessions.find((x) => x.id === s.sessionId);
  return {
    ...s,
    items: s.items.map((i: Row) => {
      if (!opts.product) return i;
      const p = db.products.find((x) => x.id === i.productId);
      return { ...i, product: p ? { id: p.id, name: p.name, barcode: p.barcode, costPrice: p.costPrice, salePrice: p.salePrice, imageUrl: p.imageKey ? images[p.imageKey] || null : null } : null };
    }),
    user: userRef(s.userId),
    client: client ? { id: client.id, name: client.name, dni: client.dni, cuit: client.cuit, ivaCondition: client.ivaCondition, phone: client.phone, address: client.address, locality: client.locality } : null,
    session: session ? { terminalName: session.terminalName } : null,
  };
}

const sessionSales = (id: string) => db.sales.filter((s) => s.sessionId === id);
const sessionMovs = (id: string) => db.cashMovements.filter((m) => m.sessionId === id);
const movOut = (m: Row): Row => ({ ...m, user: userRef(m.userId), session: { terminalName: db.sessions.find((s) => s.id === m.sessionId)?.terminalName || 'Caja' } });

function sessionFull(s: Row) {
  return {
    ...s,
    user: userRef(s.userId),
    sales: sessionSales(s.id).filter((x) => x.status === 'COMPLETED').map((x) => saleOut(x, { product: true })),
    cashMovements: sessionMovs(s.id).map(movOut).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

function recalc(sessionId: string) {
  const s = db.sessions.find((x) => x.id === sessionId);
  if (!s || s.status !== 'CLOSED') return;
  let prev: Row = {};
  try { prev = JSON.parse(s.closingSummary || '{}'); } catch { /* nada */ }
  const sum = { ...prev, ...sessionSummary(s, sessionSales(s.id), sessionMovs(s.id), employeeConsumptionOf(s.id)) };
  if (prev.posnetDeclarations) (sum as Row).posnetDeclarations = prev.posnetDeclarations;
  s.closingAmountExpected = sum.expectedCash;
  s.difference = s.closingAmountCounted == null ? null : s.closingAmountCounted - sum.expectedCash;
  s.closingSummary = JSON.stringify(sum);
}

function employeeConsumptionOf(sessionId: string) {
  const by = new Map<string, { name: string; units: number; items: Map<string, number> }>();
  for (const s of sessionSales(sessionId).filter((x) => x.status === 'INTERNAL')) {
    const name = userOf(s.userId)?.fullName || 'Usuario';
    const e = by.get(s.userId) || { name, units: 0, items: new Map() };
    for (const i of s.items) { e.units += i.quantity; e.items.set(i.productName, (e.items.get(i.productName) || 0) + i.quantity); }
    by.set(s.userId, e);
  }
  return [...by.values()].map((e) => ({ name: e.name, units: e.units, items: [...e.items].map(([name, quantity]) => ({ name, quantity })) }));
}

// ---------------------------------------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------------------------------------

type Handler = (req: Req, params: string[]) => any;
const routes: [string, RegExp, Handler][] = [];
const on = (method: string, pattern: string, h: Handler) => {
  const re = new RegExp('^' + pattern.replace(/:[a-zA-Z]+/g, '([^/]+)') + '$');
  routes.push([method, re, h]);
};

export function handle(req: Req): any {
  for (const [method, re, h] of routes) {
    if (method !== req.method) continue;
    const m = re.exec(req.path);
    if (!m) continue;
    const out = h(req, m.slice(1).map(decodeURIComponent));
    if (req.method !== 'get') saveDbSoon(db);
    return out;
  }
  throw new NotSimulated(req.path);
}

// ---- Sistema, entrada y suscripción ----
on('get', '/system/info', () => ({ localIp: 'demo', tailscaleIp: null, uiPort: 0, serverTime: nowIso(), platform: 'browser', arch: '', isDemo: true }));
on('get', '/auth/init-status', () => ({ initialized: true }));
on('post', '/demo/start', () => { const created = !db.started; db.started = true; return { created }; });
on('post', '/demo/rubro', (req) => {
  const list: string[] = Array.isArray(req.body?.profiles) && req.body.profiles.length ? req.body.profiles : [req.body?.profile || 'KIOSKO'];
  const profiles = list.map((p) => String(p).toUpperCase());
  applyRubros(db, profiles, newId);
  // Restaurante: el salón de ejemplo armado, para ver las mesas sin configurar nada
  const g = (db as any).gastro;
  if (profiles.includes('DISTRIBUIDORA')) seedDistribuidora(db, newId);
  if (profiles.includes('IMPRENTA')) seedImprenta(db, newId);
  if (profiles.includes('GASTRONOMIA') && !g?.config) (db as any).gastro = { ...(g || { orders: [], items: [], tickets: [], reservations: [], tips: [], soldOut: {} }), config: demoGastroConfig(db) };
  saveDbSoon(db);
  return { ok: true };
});
const tokensFor = (u: Row) => ({ accessToken: `demo.${u.id}`, refreshToken: `demo.${u.id}`, user: publicUser(u) });
on('post', '/auth/login', (req) => {
  const u = db.users.find((x) => x.isActive && x.username === String(req.body?.username || '').toUpperCase());
  if (!u || u.password !== String(req.body?.password || '')) throw new HttpError(401, 'Usuario o contraseña incorrectos');
  return tokensFor(u);
});
on('post', '/auth/admin-unlock', (req) => {
  const u = db.users.find((x) => x.isActive && x.role === 'ADMIN' && x.password === String(req.body?.password || ''));
  if (!u) throw new HttpError(401, 'Contraseña incorrecta (en la demo es 1234)');
  return tokensFor(u);
});
on('post', '/auth/refresh', (req) => { const id = String(req.body?.refreshToken || '').replace(/^demo\./, ''); const u = userOf(id) || db.users[0]; return { accessToken: `demo.${u.id}`, refreshToken: `demo.${u.id}` }; });
on('get', '/auth/me', (req) => publicUser(userOf(needUser(req))));
on('post', '/auth/change-password', () => { throw bad('En la demo la contraseña queda en 1234'); });
on('get', '/subscription/status', () => ({ state: 'ACTIVE', enforced: false, plan: 'full', planName: 'Ventra Full', features: { caja: true, tienda: true, agenda: true, reminders: true }, daysLeft: 30, demo: true }));
// La tienda y la agenda de la demo usan el Firebase local (src/demo/firebase): sin sesión de la cuenta
on('post', '/subscription/store-session', () => ({ linked: false, demo: true }));
on('get', '/subscription/referral', () => ({ linked: false }));
on('get', '/sync/status', () => ({ enabled: false, linked: false, lastError: null }));
on('get', '/sync-progress', () => ({ downloading: false, background: false }));
on('get', '/notifications', () => ({ items: [], unread: 0, live: { expired: 0, soon: 0, lowStock: lowStockCount() } }));
on('post', '/notifications/read-all', () => ({ ok: true }));
on('get', '/fiscal/config', () => ({ enabled: false }));
on('get', '/fiscal/sales/:id/invoice', () => null);
on('get', '/mercadopago/status', () => ({ connected: false }));
on('get', '/system/backup/list', () => []);
on('get', '/system/backup/settings', () => null);
// Un comercio suelto, sin grupo de sucursales (se pide con POST pero es una lectura)
on('post', '/store-group/list', () => ({ group: null, canSwitch: false, stores: [] }));

// ---- Ajustes del comercio ----
on('get', '/settings', () => ({ ...db.settings }));
on('put', '/settings', (req) => {
  for (const [k, v] of Object.entries(req.body?.values || {})) { if (v === null) delete db.settings[k]; else db.settings[k] = v; }
  return { ...db.settings };
});
on('get', '/settings/activation', () => ({ products: db.products.filter((p) => p.isActive).length, users: db.users.filter((u) => u.isActive).length, hasSales: db.sales.length > 0 }));

// ---- Usuarios ----
on('get', '/users', () => db.users.map((u) => publicUser(u)));
on('post', '/users', (req) => {
  const username = String(req.body?.username || '').toUpperCase().trim();
  if (!username) throw bad('Falta el usuario');
  if (db.users.some((u) => u.username === username)) throw bad('Ese usuario ya existe');
  const u = { id: newId('u'), username, password: String(req.body?.password || '1234'), fullName: req.body?.fullName || username, role: req.body?.role || 'CASHIER', workRole: req.body?.workRole || null, avatarUrl: null, isActive: true, createdAt: nowIso() };
  db.users.push(u);
  return publicUser(u);
});
on('patch', '/users/:id', (req, [id]) => {
  const u = userOf(id); if (!u) throw notFound('Usuario no encontrado');
  const { password, id: _i, ...rest } = req.body || {};
  Object.assign(u, rest, password ? { password: String(password) } : {});
  return publicUser(u);
});
on('delete', '/users/:id', (_r, [id]) => {
  if (id === 'u_admin') throw bad('El administrador de la demo no se puede borrar');
  const u = userOf(id); if (u) u.isActive = false;
  return { ok: true };
});

// ---- Categorías, marcas, proveedores, recargos ----
on('get', '/categories', () => db.categories.filter((c) => c.isActive !== false).map((c) => ({ ...c, parentCategory: null, _count: { products: db.products.filter((p) => p.isActive && p.categoryId === c.id).length } })));
on('get', '/categories/top', (req) => {
  const sold = soldUnits(Number(req.query.days) || 30);
  const by = new Map<string, number>();
  for (const [pid, q] of sold) { const c = db.products.find((p) => p.id === pid)?.categoryId; if (c) by.set(c, (by.get(c) || 0) + q); }
  return [...by].sort((a, b) => b[1] - a[1]).slice(0, Number(req.query.limit) || 10).map(([categoryId, s]) => ({ categoryId, sold: s }));
});
on('post', '/categories', (req) => {
  const name = String(req.body?.name || '').trim();
  if (!name) throw bad('Falta el nombre');
  const existing = db.categories.find((c) => norm(c.name) === norm(name));
  if (existing) { existing.isActive = true; return existing; }
  const c = { id: newId('cat'), name, color: req.body?.color || '#6366f1', icon: req.body?.icon || 'Package', displayOrder: db.categories.length, isActive: true, parentCategoryId: req.body?.parentCategoryId || null };
  db.categories.push(c);
  return c;
});
on('patch', '/categories/:id', (req, [id]) => { const c = db.categories.find((x) => x.id === id); if (!c) throw notFound(); Object.assign(c, req.body || {}); return c; });
on('delete', '/categories/:id', (_r, [id]) => { const c = db.categories.find((x) => x.id === id); if (c) c.isActive = false; return c || {}; });
on('get', '/brands', () => []);
on('get', '/suppliers', () => []);
on('get', '/surcharges', () => db.surcharges);
on('post', '/surcharges', (req) => { const s = { id: newId('sur'), ...req.body }; db.surcharges.push(s); return s; });
on('delete', '/surcharges/:id', (_r, [id]) => { db.surcharges = db.surcharges.filter((s) => s.id !== id); return { ok: true }; });

// ---- Productos ----
function lowStockCount() { return db.products.filter((p) => p.isActive && !p.unlimitedStock && !p.isKit && p.stock <= p.minStock).length; }
function searchProducts(q: Row) {
  let list = db.products.filter((p) => !VIRTUAL[p.id]);
  const active = q.isActive === 'false' ? false : q.isActive === 'true' || q.isActive === undefined ? true : undefined;
  if (active !== undefined) list = list.filter((p) => !!p.isActive === active);
  if (q.categoryId) list = list.filter((p) => p.categoryId === q.categoryId);
  if (q.isFavorite === 'true') list = list.filter((p) => p.isFavorite);
  if (q.hasImage === 'true') list = list.filter((p) => p.imageKey || p.imageUrl);
  if (q.hasImage === 'false') list = list.filter((p) => !p.imageKey && !p.imageUrl);
  if (q.noBarcode === 'true') list = list.filter((p) => !p.barcode);
  if (q.lowStock === 'true') list = list.filter((p) => !p.isKit && !p.unlimitedStock && p.stock <= p.minStock);
  const search = String(q.search || '').trim();
  if (search) {
    const tokens = norm(search).split(' ');
    const up = search.toUpperCase();
    const isCode = (p: Row) => p.barcode === up || p.sku === up || (p.additionalBarcodes || []).some((b: Row) => b.barcode === up);
    list = list.filter((p) => isCode(p) || tokens.every((t) => norm(p.name).includes(t) || String(p.barcode || '').includes(t)));
    list.sort((a, b) => Number(isCode(b)) - Number(isCode(a)) || Number(norm(b.name).startsWith(tokens[0])) - Number(norm(a.name).startsWith(tokens[0])) || a.name.localeCompare(b.name, 'es'));
  } else {
    list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }
  return list;
}
on('get', '/products', (req) => {
  const list = searchProducts(req.query);
  const skip = Number(req.query.skip) || 0;
  const take = Number(req.query.take) || 50;
  return list.slice(skip, skip + take).map(productOut);
});
on('get', '/products/count', (req) => searchProducts(req.query).length);
on('get', '/products/pos-catalog', () => {
  const sold = soldUnits(60);
  const products = db.products
    .filter((p) => p.isActive && !['VENTA_RAPIDA', 'SERVICIO', 'PAGO_CTA_CTE'].includes(p.id))
    .map((p): Row => {
      const o = productOut(p);
      return { ...o, category: o.category ? { id: o.category.id, name: o.category.name, color: o.category.color } : null, salesCount: sold.get(p.id) || 0 };
    })
    .sort((a, b) => b.salesCount - a.salesCount || a.name.localeCompare(b.name, 'es'));
  return { serverTime: nowIso(), products };
});
on('get', '/products/low-stock-ids', () => db.products.filter((p) => p.isActive && !p.unlimitedStock && !p.isKit && p.stock <= p.minStock).map((p) => ({ id: p.id, stock: p.stock, minStock: p.minStock })));
on('get', '/products/barcode/:code', (_r, [code]) => {
  const up = code.trim().toUpperCase();
  const p = db.products.find((x) => x.isActive && (x.barcode === up || x.sku === up || (x.additionalBarcodes || []).some((b: Row) => b.barcode === up)));
  if (!p) throw notFound('Producto no encontrado');
  return productOut(p);
});
// Datos del código en internet: en la demo no se busca afuera
on('get', '/products/barcode-info/:code', () => { throw notFound('Sin datos para ese código'); });
on('get', '/products/search-external-image/:code', () => ({ imageUrl: null }));
on('get', '/products/images/search', () => Object.values(images).slice(0, 8).map((url, i) => ({ url, thumb: url, title: `Foto de ejemplo ${i + 1}`, source: 'Catálogo de ejemplo' })));
on('get', '/products/recent-without-barcode', () => db.products.filter((p) => p.isActive && !p.barcode && !VIRTUAL[p.id]).slice(-10).map(productOut));
on('get', '/products/internal-barcode/next', () => {
  let seq = 0;
  for (const p of db.products) if (/^20\d{11}$/.test(p.barcode || '')) seq = Math.max(seq, Number(p.barcode.slice(2, 12)));
  const body = '20' + String(seq + 1).padStart(10, '0');
  const check = (10 - (body.split('').reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
  return { barcode: body + check };
});
on('get', '/products/price-changes', () => db.products.filter((p) => p.prevSalePrice && p.priceChangedAt && Date.now() - p.priceChangedAt < 864e5)
  .map((p) => ({ id: p.id, name: p.name, salePrice: p.salePrice, prevSalePrice: p.prevSalePrice, changedAt: p.priceChangedAt, barcode: p.barcode })));
on('get', '/products/movements/all', (req) => db.inventoryMovements
  .filter((m) => (!req.query.productId || m.productId === req.query.productId) && inRange(m.createdAt, req.query.from, req.query.to))
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, Number(req.query.limit) || 50)
  .map((m) => { const p = db.products.find((x) => x.id === m.productId); return { ...m, product: { name: p?.name || '', barcode: p?.barcode || null }, user: { fullName: userOf(m.userId)?.fullName || '' } }; }));
on('get', '/products/reviews/pending', () => []);
on('get', '/products/expiring', () => []);
on('get', '/products/duplicates', () => []);
on('get', '/products/variant-group/:id', (_r, [id]) => db.products.filter((p) => p.isActive && p.variantGroupId === id).map(productOut));
on('get', '/products/initial-catalog/:rubro', () => ({ products: [], categories: [] }));
// Aumentar precios
on('get', '/products/price-editor/last', () => null);
on('get', '/products/price-editor', (req) => {
  const q = norm(req.query.search || ''), cat = req.query.categoryId || '';
  return {
    truncated: false,
    products: db.products.filter((p) => p.isActive && !VIRTUAL[p.id] && (!q || norm(p.name).includes(q) || String(p.barcode || '').includes(q)) && (!cat || p.categoryId === cat))
      .map((p) => ({ id: p.id, name: p.name, barcode: p.barcode, sku: p.sku, brand: null, category: category(p.categoryId)?.name || null, supplier: null,
        costPrice: p.costPrice, salePrice: p.salePrice, wholesalePrice: p.wholesalePrice, tradePrice: p.tradePrice, packPrice: p.packPrice, unitsPerPack: p.unitsPerPack, priceChangedAt: p.priceChangedAt || Date.now() - 40 * 864e5 })),
  };
});
on('post', '/products/price-editor/apply', (req) => {
  const items: { id: string; prices: Record<string, number> }[] = req.body?.items || [];
  for (const it of items) {
    const p = db.products.find((x) => x.id === it.id);
    if (!p) continue;
    if (it.prices.salePrice !== undefined && it.prices.salePrice !== p.salePrice) { p.prevSalePrice = p.salePrice; p.priceChangedAt = Date.now(); }
    Object.assign(p, it.prices, { updatedAt: nowIso() });
  }
  return { updated: items.length, batchId: null };
});
on('post', '/products/bulk-round-prices', (req) => {
  const mult = Number(req.body?.multiple) || 10;
  let updated = 0;
  for (const p of db.products) { const r = Math.ceil(p.salePrice / mult) * mult; if (r !== p.salePrice) { p.prevSalePrice = p.salePrice; p.priceChangedAt = Date.now(); p.salePrice = r; updated++; } }
  return { updated };
});
on('post', '/products/bulk-update-category-subset', (req) => {
  const ids: string[] = req.body?.ids || [];
  for (const p of db.products) if (ids.includes(p.id)) p.categoryId = req.body?.categoryId || null;
  return { updated: ids.length };
});
on('post', '/products/bulk-delete-subset', (req) => {
  const ids: string[] = req.body?.ids || [];
  for (const p of db.products) if (ids.includes(p.id)) p.isActive = false;
  return { deleted: ids.length };
});
on('post', '/products/bulk-set-show-online', (req) => {
  const ids: string[] | undefined = req.body?.ids;
  for (const p of db.products) if (!ids || ids.includes(p.id)) p.showOnline = !!req.body?.showOnline;
  return { updated: ids ? ids.length : db.products.length };
});
on('get', '/products/online-summary', () => db.products.filter((p) => p.isActive && !VIRTUAL[p.id]).map((p) => ({ id: p.id, name: p.name, salePrice: p.salePrice, stock: p.stock, showOnline: !!p.showOnline, hasImage: !!(p.imageKey || p.imageUrl), categoryId: p.categoryId })));
on('post', '/products/costs', (req) => Object.fromEntries((req.body?.ids || []).map((id: string) => [id, db.products.find((p) => p.id === id)?.costPrice || 0])));

const PRODUCT_FIELDS = ['name', 'barcode', 'sku', 'description', 'imageUrl', 'costPrice', 'salePrice', 'stock', 'minStock', 'unit', 'presentationType', 'unitsPerPack',
  'taxRate', 'isActive', 'isFavorite', 'allowCustomPrice', 'unlimitedStock', 'categoryId', 'brandId', 'supplierId', 'wholesalePrice', 'wholesaleMinQty', 'tradePrice',
  'equivalents', 'location', 'pieceSize', 'showOnline', 'listPrice', 'discount1', 'discount2', 'discount3', 'baseName', 'trackExpiry', 'expiryAlertDays',
  'packPrice', 'packDiscount', 'salesChannel'];
function cleanProduct(data: Row) {
  const out: Row = {};
  for (const k of PRODUCT_FIELDS) {
    if (data[k] === undefined) continue;
    let v = data[k];
    if (['categoryId', 'brandId', 'supplierId', 'barcode', 'sku'].includes(k) && v === '') v = null;
    else if (['name', 'baseName'].includes(k) && typeof v === 'string') v = v.toUpperCase();
    else if (['barcode', 'sku'].includes(k) && typeof v === 'string') v = v.trim().toUpperCase();
    out[k] = v;
  }
  return out;
}
function assertFreeCode(code: string | null | undefined, selfId?: string) {
  if (!code) return;
  const other = db.products.find((p) => p.isActive && p.id !== selfId && (p.barcode === code || p.sku === code));
  if (other) throw new HttpError(409, `El código ${code} ya lo usa "${other.name}"`);
}
on('post', '/products', (req) => {
  const data = cleanProduct(req.body || {});
  if (!data.name) throw bad('Falta el nombre del producto');
  assertFreeCode(data.barcode); assertFreeCode(data.sku);
  const t = nowIso();
  const p: Row = {
    id: newId('p'), sku: null, barcode: null, description: null, imageUrl: null, costPrice: 0, salePrice: 0, stock: 0, minStock: 0, unit: 'UNIT',
    presentationType: 'UNIT', unitsPerPack: 1, categoryId: null, brandId: null, supplierId: null, isActive: true, isFavorite: false, allowCustomPrice: false,
    unlimitedStock: false, isKit: false, showOnline: false, taxRate: 0, discount1: 0, discount2: 0, discount3: 0, trackExpiry: false, expiryAlertDays: 7,
    createdAt: t, updatedAt: t, ...data,
    additionalBarcodes: (req.body?.additionalBarcodes || []).map((b: any) => ({ id: newId('pb'), barcode: String(b?.barcode ?? b).toUpperCase() })),
  };
  db.products.push(p);
  if (p.stock) db.inventoryMovements.push({ id: newId('im'), productId: p.id, userId: req.userId || 'u_admin', type: 'ENTRY', quantity: p.stock, stockBefore: 0, stockAfter: p.stock, reason: 'Alta del producto', reference: null, createdAt: t });
  return productOut(p);
});
on('get', '/products/:id', (_r, [id]) => { const p = db.products.find((x) => x.id === id); if (!p) throw notFound('Producto no encontrado'); return productOut(p); });
on('patch', '/products/:id', (req, [id]) => {
  const p = db.products.find((x) => x.id === id); if (!p) throw notFound('Producto no encontrado');
  const data = cleanProduct(req.body || {});
  assertFreeCode(data.barcode, id); assertFreeCode(data.sku, id);
  if (data.salePrice !== undefined && Number(data.salePrice) !== p.salePrice) { p.prevSalePrice = p.salePrice; p.priceChangedAt = Date.now(); }
  if (data.stock !== undefined && Number(data.stock) !== p.stock) {
    db.inventoryMovements.push({ id: newId('im'), productId: p.id, userId: req.userId || 'u_admin', type: 'ADJUSTMENT', quantity: Number(data.stock) - p.stock, stockBefore: p.stock, stockAfter: Number(data.stock), reason: 'Edición del producto', reference: null, createdAt: nowIso() });
  }
  // Foto sacada a mano: deja de usar la de ejemplo
  if (data.imageUrl !== undefined) delete p.imageKey;
  if (req.body?.additionalBarcodes) p.additionalBarcodes = req.body.additionalBarcodes.map((b: any) => ({ id: newId('pb'), barcode: String(b?.barcode ?? b).toUpperCase() }));
  Object.assign(p, data, { updatedAt: nowIso() });
  return productOut(p);
});
on('patch', '/products/:id/favorite', (_r, [id]) => { const p = db.products.find((x) => x.id === id); if (!p) throw notFound(); p.isFavorite = !p.isFavorite; return productOut(p); });
on('delete', '/products/:id', (_r, [id]) => { const p = db.products.find((x) => x.id === id); if (!p) throw notFound(); p.isActive = false; return productOut(p); });
on('post', '/products/:id/movement', (req, [id]) => {
  const p = db.products.find((x) => x.id === id); if (!p) throw notFound('Producto no encontrado');
  const qty = Number(req.body?.quantity);
  if (!Number.isFinite(qty) || qty === 0) throw bad('La cantidad tiene que ser un número distinto de cero');
  const type = req.body?.type || 'ADJUSTMENT';
  const q = type === 'EXIT' ? -Math.abs(qty) : Math.abs(qty);
  const before = p.stock; p.stock = before + q; p.updatedAt = nowIso();
  const m = { id: newId('im'), productId: id, userId: req.userId || 'u_admin', type, quantity: q, stockBefore: before, stockAfter: p.stock, reason: req.body?.reason || null, reference: req.body?.note || null, createdAt: nowIso() };
  db.inventoryMovements.push(m);
  return m;
});
on('post', '/products/:id/assign-barcode', (req, [id]) => {
  const p = db.products.find((x) => x.id === id); if (!p) throw notFound();
  const code = String(req.body?.barcode || '').trim().toUpperCase();
  assertFreeCode(code, id);
  if (!p.barcode) p.barcode = code; else p.additionalBarcodes = [...(p.additionalBarcodes || []), { id: newId('pb'), barcode: code }];
  return productOut(p);
});

// ---- Promociones ----
const promoOut = (pr: Row) => ({
  ...pr,
  products: pr.products.map((pp: Row) => { const p = db.products.find((x) => x.id === pp.productId); return { ...pp, product: p ? { id: p.id, name: p.name, barcode: p.barcode, salePrice: p.salePrice, stock: p.stock, unlimitedStock: p.unlimitedStock } : null }; }),
});
function cleanPromo(data: Row) {
  return {
    name: String(data.name || '').trim() || 'Promoción', code: String(data.code || '').trim() || null, type: data.type,
    nValue: num(data.nValue) === null ? null : Math.round(num(data.nValue)!), mValue: num(data.mValue) === null ? null : Math.round(num(data.mValue)!),
    fixedPrice: num(data.fixedPrice), discountPercentage: num(data.discountPercentage), tradeFixedPrice: num(data.tradeFixedPrice),
    tradeDiscountPercentage: num(data.tradeDiscountPercentage), limitType: data.limitType || 'NONE', limitStock: num(data.limitStock),
    endDate: data.endDate ? String(data.endDate).slice(0, 10) + 'T23:59:59.999Z' : null,
  };
}
const promoProducts = (promotionId: string, data: Row) => (Array.isArray(data.products) ? data.products : []).map((p: Row) => ({ id: newId('pp'), promotionId, productId: p.productId, quantity: Math.max(1, Math.round(Number(p.quantity) || 1)), groupId: p.groupId || null }));
// Una promo con productos apagados (los del kiosco al elegir otro rubro) no se muestra
const promoOn = (pr: Row) => pr.isActive && (pr.products || []).every((pp: Row) => db.products.find((x) => x.id === pp.productId)?.isActive !== false);
on('get', '/promotions', () => db.promotions.filter(promoOn).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(promoOut));
on('post', '/promotions', (req) => {
  const id = newId('promo');
  const pr = { id, ...cleanPromo(req.body || {}), isActive: true, soldStock: 0, startDate: null, createdAt: nowIso(), updatedAt: nowIso(), products: promoProducts(id, req.body || {}) };
  db.promotions.push(pr);
  return pr;
});
on('patch', '/promotions/:id', (req, [id]) => {
  const pr = db.promotions.find((x) => x.id === id); if (!pr) throw notFound('Promoción no encontrada');
  Object.assign(pr, cleanPromo(req.body || {}), { products: promoProducts(id, req.body || {}), updatedAt: nowIso() });
  return pr;
});
on('delete', '/promotions/:id', (_r, [id]) => { const pr = db.promotions.find((x) => x.id === id); if (pr) pr.isActive = false; return pr || {}; });

// ---- Clientes y cuenta corriente ----
const CLIENT_FIELDS = ['name', 'businessName', 'dni', 'cuit', 'ivaCondition', 'phone', 'address', 'locality', 'email', 'creditLimit', 'monthlyInvoice', 'printA5', 'addresses', 'authorizedPickups', 'priceList', 'tradeDiscountPercentage', 'discounts', 'sellerId'];
const pickClient = (data: Row, admin: boolean) => {
  const out: Row = {};
  for (const k of CLIENT_FIELDS) if (data[k] !== undefined) out[k] = data[k];
  if (admin && data.balance !== undefined) out.balance = Number(data.balance) || 0;
  return out;
};
on('get', '/clients', () => db.clients.filter((c) => c.isActive).sort((a, b) => a.name.localeCompare(b.name, 'es')));
on('get', '/clients/sellers', () => db.users.filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.fullName || u.username, workRole: u.workRole || null })));
on('get', '/clients/:id', (_r, [id]) => {
  const c = db.clients.find((x) => x.id === id); if (!c) throw notFound('Cliente no encontrado');
  const movements = db.accountMovements.filter((m) => m.clientId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50)
    .map((m) => { const s = m.saleId ? db.sales.find((x) => x.id === m.saleId) : null; return { ...m, sale: s ? { ...s } : null }; });
  return { ...c, movements };
});
on('get', '/clients/:id/statement', (req, [id]) => {
  const c = db.clients.find((x) => x.id === id); if (!c) throw notFound('Cliente no encontrado');
  const now = new Date();
  const from = req.query.from ? new Date(req.query.from) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = req.query.to ? new Date(req.query.to) : now;
  const all = db.accountMovements.filter((m) => m.clientId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const moves = all.filter((m) => inRange(m.createdAt, from.toISOString(), to.toISOString()));
  const before = [...all].reverse().find((m) => m.createdAt < from.toISOString());
  const opening = moves[0]?.balanceBefore ?? before?.balanceAfter ?? (before ? 0 : c.balance);
  const rows = moves.map((m) => {
    const s = m.saleId ? db.sales.find((x) => x.id === m.saleId) : null;
    const items = (s?.items || []) as Row[];
    const isReturn = m.type === 'DEBT' && m.amount < 0;
    return {
      id: m.id, date: m.createdAt,
      concept: s ? `${isReturn ? 'Devolución' : 'Compra'} N° ${s.saleNumber}` : m.description || (m.type === 'PAYMENT' ? 'Pago' : 'Cargo'),
      detail: s ? items.slice(0, 3).map((i) => `${Math.abs(i.quantity)} ${i.productName}`).join(', ') + (items.length > 3 ? ` y ${items.length - 3} más` : '') : '',
      invoice: null, pickedUpBy: m.pickedUpBy || null,
      charge: m.type === 'DEBT' && m.amount > 0 ? m.amount : 0,
      credit: m.type === 'PAYMENT' ? m.amount : isReturn ? -m.amount : 0,
      balance: m.balanceAfter,
    };
  });
  return {
    client: { id: c.id, name: c.name, cuit: c.cuit, dni: c.dni, address: c.address, locality: c.locality, phone: c.phone, ivaCondition: c.ivaCondition },
    from, to, opening, charges: rows.reduce((t, r) => t + r.charge, 0), credits: rows.reduce((t, r) => t + r.credit, 0),
    closing: rows.length ? rows[rows.length - 1].balance : opening, currentBalance: c.balance, rows,
  };
});
on('post', '/clients', (req) => {
  const data = pickClient(req.body || {}, isAdmin(req));
  if (!String(data.name || '').trim()) throw bad('Falta el nombre del cliente');
  if (data.dni && db.clients.some((c) => c.isActive && c.dni === data.dni)) throw new HttpError(409, 'Ya hay un cliente con ese DNI');
  const c = { id: newId('cl'), businessName: null, dni: null, cuit: null, ivaCondition: 'CONSUMIDOR_FINAL', phone: null, address: null, locality: null, email: null, balance: 0, creditLimit: null, monthlyInvoice: false, printA5: false, addresses: null, authorizedPickups: null, priceList: 'RETAIL', tradeDiscountPercentage: null, discounts: null, sellerId: null, isActive: true, createdAt: nowIso(), updatedAt: nowIso(), ...data };
  db.clients.push(c);
  return c;
});
on('patch', '/clients/:id', (req, [id]) => { const c = db.clients.find((x) => x.id === id); if (!c) throw notFound('Cliente no encontrado'); Object.assign(c, pickClient(req.body || {}, isAdmin(req)), { updatedAt: nowIso() }); return c; });
on('delete', '/clients/:id', (_r, [id]) => {
  db.accountMovements = db.accountMovements.filter((m) => m.clientId !== id);
  for (const s of db.sales) if (s.clientId === id) s.clientId = null;
  const c = db.clients.find((x) => x.id === id);
  db.clients = db.clients.filter((x) => x.id !== id);
  return c || {};
});
function clientMovement(req: Req, id: string) {
  const type = req.body?.type;
  if (type !== 'DEBT' && type !== 'PAYMENT') throw bad('Tipo de movimiento inválido');
  const amount = Math.round(Number(req.body?.amount) * 100) / 100;
  if (!(amount > 0)) throw bad('El monto tiene que ser mayor a cero');
  const c = db.clients.find((x) => x.id === id); if (!c) throw notFound('Cliente no encontrado');
  const before = c.balance;
  c.balance = type === 'DEBT' ? before + amount : before - amount;
  const m = { id: newId('am'), clientId: id, saleId: req.body?.saleId || null, userId: req.userId || 'u_admin', type, amount, balanceBefore: before, balanceAfter: c.balance, description: req.body?.description ? String(req.body.description).slice(0, 500) : null, pickedUpBy: null, createdAt: nowIso() };
  db.accountMovements.push(m);
  return m;
}
on('post', '/clients/:id/movement', (req, [id]) => clientMovement(req, id));
on('post', '/clients/:id/movements', (req, [id]) => clientMovement(req, id));

// ---- Caja ----
on('get', '/cash/terminal-name', () => ({ terminalName: 'Caja 1' }));
on('get', '/cash/server-ip', () => ({ ip: 'demo' }));
on('post', '/cash/held-tickets', () => ({ ok: true }));
on('post', '/cash/open', (req) => {
  const userId = needUser(req);
  const open = db.sessions.find((s) => s.userId === userId && s.status === 'OPEN');
  if (open) throw bad(`Ya tenés una caja abierta en terminal "${open.terminalName}". Cerrala antes de abrir una nueva.`);
  const pending = db.sessions.find((s) => s.userId === userId && s.status === 'CLOSED' && s.closingAmountCounted == null);
  if (pending) throw bad(`Tenés un arqueo pendiente en la terminal "${pending.terminalName}". Completá el arqueo antes de abrir una nueva caja.`);
  const s = { id: newId('ses'), userId, terminalName: req.body?.terminalName || 'Caja 1', openingAmount: 0, openingNotes: req.body?.openingNotes || null, status: 'OPEN', openedAt: nowIso(), closedAt: null, closingAmountExpected: null, closingAmountCounted: null, difference: null, closingNotes: null, closingSummary: null, zReportId: null };
  db.sessions.push(s);
  return { ...s, user: userRef(userId) };
});
on('get', '/cash/current', (req) => {
  const userId = needUser(req);
  const s = db.sessions.find((x) => x.userId === userId && x.status === 'OPEN');
  if (!s) return null;
  const completed = sessionSales(s.id).filter((x) => x.status === 'COMPLETED');
  const paymentBreakdown = paymentBreakdownOf(completed);
  const salesTotal = completed.reduce((t, x) => t + x.total, 0);
  return {
    ...s, user: userRef(s.userId),
    cashMovements: sessionMovs(s.id).map(movOut).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    salesCount: completed.length, salesTotal,
    cashSales: paymentBreakdown.CASH, cloverSales: paymentBreakdown.CLOVER, mpSales: paymentBreakdown.MERCADOPAGO, paymentBreakdown,
    sales: [{ total: salesTotal, payments: ['CASH', 'CLOVER', 'MERCADOPAGO', 'DEBT'].map((method) => ({ method, amount: paymentBreakdown[method] || 0 })) }],
  };
});
on('get', '/cash/session/current', (req) => db.sessions.find((x) => x.userId === req.userId && x.status === 'OPEN') || null);
on('get', '/cash/active', () => db.sessions.filter((s) => s.status === 'OPEN').sort((a, b) => b.openedAt.localeCompare(a.openedAt)).map((s) => {
  const full = sessionFull(s);
  const pb = paymentBreakdownOf(full.sales);
  let movs = 0;
  for (const m of full.cashMovements) movs += m.type === 'INCOME' ? m.amount : -m.amount;
  return { ...full, expectedAmount: s.openingAmount + pb.CASH + movs, cashSales: pb.CASH, cloverSales: pb.CLOVER, mpSales: pb.MERCADOPAGO, debtSales: pb.DEBT, paymentsBreakdown: pb, virtual1Sales: 0, virtual2Sales: 0 };
}));
on('get', '/cash/session/:id', (_r, [id]) => { const s = db.sessions.find((x) => x.id === id); return s ? sessionFull(s) : null; });
on('post', '/cash/:id/close', (req, [id]) => {
  const userId = needUser(req);
  const s = db.sessions.find((x) => x.id === id);
  if (!s) throw notFound('Sesión de caja no encontrada');
  if (s.status !== 'OPEN') throw bad('Esta caja ya está cerrada');
  const counted = req.body?.closingAmountCounted;
  s.closingAmountCounted = counted === undefined || counted === null ? null : Number(counted);
  const sum = sessionSummary(s, sessionSales(id), sessionMovs(id), employeeConsumptionOf(id));
  Object.assign(s, { status: 'CLOSED', closingAmountExpected: sum.expectedCash, difference: sum.difference, closingNotes: req.body?.closingNotes || null, closingSummary: JSON.stringify(sum), closedAt: nowIso() });
  void userId;
  return { ...s, user: userRef(s.userId), closingSummaryParsed: sum };
});
on('post', '/cash/:id/arqueo', (req, [id]) => {
  const s = db.sessions.find((x) => x.id === id);
  if (!s) throw notFound('Sesión de caja no encontrada');
  if (s.status !== 'CLOSED') throw bad('La caja debe estar cerrada para realizar el arqueo');
  if (s.closingAmountCounted !== null && s.closingAmountCounted !== undefined) throw bad('El arqueo para esta caja ya fue completado');
  const counted = Number(req.body?.closingAmountCounted) || 0;
  let sum: Row = {};
  try { sum = JSON.parse(s.closingSummary || '{}'); } catch { /* nada */ }
  sum.countedCash = counted;
  sum.difference = counted - (s.closingAmountExpected || 0);
  if (req.body?.posnetDeclarations) sum.posnetDeclarations = req.body.posnetDeclarations;
  Object.assign(s, { closingAmountCounted: counted, difference: sum.difference, closingNotes: req.body?.closingNotes || s.closingNotes, closingSummary: JSON.stringify(sum) });
  return { ...s, user: userRef(s.userId), closingSummaryParsed: sum };
});
const pendingArqueos = (userId?: string) => db.sessions
  .filter((s) => s.status === 'CLOSED' && s.closingAmountCounted == null && (!userId || s.userId === userId))
  .sort((a, b) => b.openedAt.localeCompare(a.openedAt)).map(sessionFull);
on('get', '/cash/pending-arqueos', (req) => pendingArqueos(req.userId || undefined));
on('get', '/cash/pending-arqueos/all', () => pendingArqueos());
on('get', '/cash/history', (req) => {
  const skip = Number(req.query.skip) || 0, limit = Number(req.query.limit) || 40;
  return db.sessions.filter((s) => s.status === 'CLOSED' && (!req.query.userId || s.userId === req.query.userId) && inRange(s.openedAt, req.query.from, req.query.to))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt)).slice(skip, skip + limit)
    .map((s) => ({ ...s, user: userRef(s.userId), cashMovements: sessionMovs(s.id) }));
});
on('get', '/cash/movements', (req) => db.cashMovements
  .filter((m) => (!req.query.type || m.type === req.query.type) && inRange(m.createdAt, req.query.from, req.query.to))
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(movOut));
on('post', '/cash/:id/movement', (req, [id]) => {
  const s = db.sessions.find((x) => x.id === id);
  if (!s) throw bad('Sesión de caja no encontrada');
  if (s.status !== 'OPEN' && !isAdmin(req)) throw new HttpError(403, 'Esta caja ya está cerrada: solo el administrador puede modificar sus movimientos.');
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount)) throw bad('El monto no es válido');
  const m = { id: newId('cm'), sessionId: id, userId: req.userId || 'u_admin', type: req.body?.type || 'EXPENSE', amount, description: req.body?.description || null, createdAt: nowIso() };
  db.cashMovements.push(m);
  recalc(id);
  return m;
});
on('put', '/cash/movement/:id', (req, [id]) => {
  const m = db.cashMovements.find((x) => x.id === id); if (!m) throw notFound('Movimiento de caja no encontrado');
  for (const k of ['type', 'amount', 'description']) if (req.body?.[k] !== undefined) m[k] = req.body[k];
  recalc(m.sessionId);
  return m;
});
on('delete', '/cash/movement/:id', (_r, [id]) => {
  const m = db.cashMovements.find((x) => x.id === id); if (!m) throw notFound('Movimiento de caja no encontrado');
  db.cashMovements = db.cashMovements.filter((x) => x.id !== id);
  recalc(m.sessionId);
  return { ...m, supplierPaymentsRemoved: 0 };
});
on('get', '/cash/pay-sources', (req) => ({
  sessions: db.sessions.filter((s) => s.status === 'OPEN').map((s) => ({ id: s.id, terminalName: s.terminalName, user: userOf(s.userId)?.fullName || '', mine: s.userId === req.userId })),
  fund: null,
}));
function zPendingSessions() {
  return db.sessions.filter((s) => s.status === 'CLOSED' && !s.zReportId).sort((a, b) => a.openedAt.localeCompare(b.openedAt));
}
on('get', '/cash/z-report/pending', () => {
  const all = zPendingSessions();
  if (!all.length) return null;
  const sessions = all.filter((s) => sessionSales(s.id).length || sessionMovs(s.id).length || s.closingAmountExpected || s.closingAmountCounted || s.difference);
  const full = (list: Row[]) => list.map((s) => ({ ...s, user: userRef(s.userId), cashMovements: sessionMovs(s.id).map(movOut), sales: sessionSales(s.id) }));
  return { ...zSummaryOf(sessions, db.cashMovements), sessions: full(sessions), allSessions: full(all) };
});
on('post', '/cash/z-report/generate', (req) => {
  const all = zPendingSessions();
  if (!all.length) throw bad('No hay turnos pendientes de liquidar (Reportes X huérfanos).');
  if (all.some((s) => s.closingAmountCounted == null)) throw bad('Hay turnos cerrados pendientes de arqueo. Todos los turnos activos deben estar arqueados antes de generar el Reporte Z.');
  const z = buildZReport(newId('z'), req.userId || 'u_admin', nowIso(), all, db.cashMovements);
  for (const s of all) s.zReportId = z.id;
  db.zReports.push(z);
  return zOut(z);
});
const zOut = (z: Row) => {
  const { sessionIds, ...rest } = z;
  return {
    ...rest, generatedBy: userRef(z.generatedById),
    sessions: (sessionIds as string[]).map((id) => db.sessions.find((s) => s.id === id)).filter(Boolean).map((s: any) => ({ ...s, user: userRef(s.userId), cashMovements: sessionMovs(s.id).map(movOut) })),
  };
};
on('get', '/cash/z-reports', (req) => {
  const skip = Number(req.query.skip) || 0, limit = Number(req.query.limit) || 40;
  return [...db.zReports].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt)).slice(skip, skip + limit).map(zOut);
});
on('get', '/cash/fund', () => ({ month: new Date().toISOString().slice(0, 7), balance: 0, opening: 0, movements: [], closed: false }));

// ---- Ventas ----
on('post', '/sales', (req) => {
  const userId = needUser(req);
  const dto = req.body || {};
  if (dto.clientSaleId) { const existing = db.sales.find((s) => s.id === dto.clientSaleId); if (existing) return saleOut(existing); }
  const session = db.sessions.find((s) => s.id === dto.sessionId);
  if (!session || session.status !== 'OPEN') throw bad('No hay una caja abierta para esta sesión');
  const consumption = !!dto.employeeConsumption;
  if (!Array.isArray(dto.items) || !dto.items.length) throw bad('La venta no tiene productos');
  const t = nowIso();
  const saleId = typeof dto.clientSaleId === 'string' && dto.clientSaleId ? dto.clientSaleId : newId('sale');
  let subtotal = 0;
  const items: Row[] = [];
  for (const it of dto.items) {
    let p = db.products.find((x) => x.id === it.productId);
    if (!p && VIRTUAL[it.productId]) {
      p = { id: it.productId, name: VIRTUAL[it.productId], barcode: null, salePrice: 0, costPrice: 0, stock: 999999, unlimitedStock: true, isActive: true, minStock: 0, categoryId: null, createdAt: t, updatedAt: t };
      db.products.push(p);
    }
    if (!p) throw bad(`Producto no encontrado: ${it.productId}`);
    const qty = Number(it.quantity);
    if (!Number.isFinite(qty)) throw bad('Hay un producto con una cantidad inválida');
    const unitPrice = consumption ? 0 : it.price !== undefined && it.price !== null ? Number(it.price) : p.salePrice;
    const itemSubtotal = unitPrice * qty;
    const discount = consumption ? 0 : Number(it.discount) || 0;
    const total = itemSubtotal - discount;
    items.push({ id: newId('si'), saleId, productId: p.id, productName: it.productName || p.name, unitPrice, quantity: qty, subtotal: itemSubtotal, discount, total, packSize: Number(it.packSize) > 1 ? Math.round(Number(it.packSize)) : null });
    subtotal += total;
    if (!p.unlimitedStock) {
      const before = p.stock; p.stock = before - qty; p.updatedAt = t;
      db.inventoryMovements.push({ id: newId('im'), productId: p.id, userId, type: qty < 0 ? 'RETURN' : 'SALE', quantity: -qty, stockBefore: before, stockAfter: p.stock, reason: null, reference: consumption ? 'Consumo de empleado' : qty < 0 ? 'Devolución en Venta POS' : 'Venta POS', createdAt: t });
    }
  }
  const payments: Row[] = consumption ? [{ method: 'INTERNAL', amount: 0 }] : (dto.payments || []).map((p: Row) => ({ method: p.method, amount: Number(p.amount), reference: p.reference || null }));
  const paid = payments.reduce((tt, p) => tt + p.amount, 0);
  if (Math.abs(paid - subtotal) > 0.01) throw bad(`El total de pagos (${paid}) no coincide con el total de la venta (${subtotal})`);
  const debt = payments.filter((p) => p.method === 'DEBT').reduce((tt, p) => tt + p.amount, 0);
  const client = dto.clientId ? db.clients.find((c) => c.id === dto.clientId) : null;
  if (debt !== 0 && !client) throw bad('Se requiere un cliente para ventas a crédito o saldos a favor');
  const saleNumber = db.seq.sale++;
  const sale: Row = {
    id: saleId, saleNumber, userId, sessionId: session.id, clientId: client?.id || null, subtotal, discount: 0, total: subtotal,
    paymentMethodSummary: payments.length === 1 ? payments[0].method : 'MIXED', status: consumption ? 'INTERNAL' : 'COMPLETED',
    notes: consumption ? 'Consumo de empleado (sin cargo)' : dto.notes || null, pickedUpBy: dto.pickedUpBy || null, clientAddress: null,
    isAcopio: false, acopioStatus: 'NONE', createdAt: t, updatedAt: t, items,
    payments: payments.map((p) => ({ id: newId('pay'), saleId, ...p, createdAt: t })),
  };
  db.sales.push(sale);
  if (debt !== 0 && client) {
    const before = client.balance; client.balance = before + debt;
    db.accountMovements.push({ id: newId('am'), clientId: client.id, saleId, userId, type: 'DEBT', amount: debt, balanceBefore: before, balanceAfter: client.balance, description: dto.pickedUpBy ? `Venta #${saleNumber} (Retiró: ${dto.pickedUpBy})` : `Venta #${saleNumber}`, pickedUpBy: dto.pickedUpBy || null, createdAt: t });
  }
  for (const ap of dto.appliedPromotions || []) {
    const pr = db.promotions.find((x) => x.id === (ap.promotionId || ap.id));
    if (!pr) continue;
    pr.soldStock = (pr.soldStock || 0) + (Number(ap.quantitySold) || 0);
    if (pr.limitType === 'STOCK' && pr.limitStock != null && pr.soldStock >= pr.limitStock) pr.isActive = false;
  }
  if (dto.dining && !consumption) settleDining(db, dto.dining);
  return { ...saleOut(sale), client: client || null };
});
on('get', '/sales', (req) => {
  const q = req.query;
  let list = db.sales.filter((s) => (!q.sessionId || s.sessionId === q.sessionId) && (!q.userId || s.userId === q.userId)
    && (!q.paymentMethod || s.paymentMethodSummary === q.paymentMethod) && (!q.clientId || s.clientId === q.clientId) && inRange(s.createdAt, q.from, q.to));
  const search = String(q.search || '').trim();
  if (search) {
    if (/^\d+$/.test(search)) list = list.filter((s) => s.saleNumber === Number(search));
    else {
      const n = norm(search);
      list = list.filter((s) => s.items.some((i: Row) => norm(i.productName).includes(n)) || norm(db.clients.find((c) => c.id === s.clientId)?.name || '').includes(n));
    }
  }
  list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const take = Number(q.limit) || (!q.from && !q.to ? 100 : 2500);
  return list.slice(0, take).map((s) => saleOut(s, { product: true }));
});
on('get', '/sales/next-number', () => ({ index: 0, from: 1, next: db.seq.sale }));
on('get', '/sales/history-summary', (req) => {
  const period = db.sales.filter((s) => inRange(s.createdAt, req.query.from, req.query.to));
  const done = period.filter((s) => s.status === 'COMPLETED');
  const payments: Record<string, number> = {};
  const salesByMethod: Record<string, { count: number; total: number }> = {};
  let totalCost = 0;
  for (const s of done) {
    for (const p of s.payments) payments[p.method] = (payments[p.method] || 0) + p.amount;
    const m = (salesByMethod[s.paymentMethodSummary] ||= { count: 0, total: 0 }); m.count++; m.total += s.total;
    for (const i of s.items) totalCost += i.quantity * (db.products.find((p) => p.id === i.productId)?.costPrice || 0);
  }
  return { completedCount: done.length, cancelledCount: period.filter((s) => s.status === 'CANCELLED').length, totalSold: done.reduce((t, s) => t + s.total, 0), totalCost, payments, salesByMethod };
});
on('post', '/sales/:id/cancel', (req, [id]) => {
  const userId = needUser(req);
  const s = db.sales.find((x) => x.id === id); if (!s) throw notFound('Venta no encontrada');
  if (s.status !== 'COMPLETED' && s.status !== 'INTERNAL') throw bad('Solo se pueden cancelar ventas completadas');
  const ses = db.sessions.find((x) => x.id === s.sessionId);
  if (ses?.zReportId) throw bad('Esta venta es de un turno que ya entró en un Cierre Z: no se puede anular.');
  s.status = 'CANCELLED'; s.updatedAt = nowIso();
  for (const i of s.items) {
    const p = db.products.find((x) => x.id === i.productId);
    if (!p || p.unlimitedStock) continue;
    const before = p.stock; p.stock = before + i.quantity;
    db.inventoryMovements.push({ id: newId('im'), productId: p.id, userId, type: 'RETURN', quantity: i.quantity, stockBefore: before, stockAfter: p.stock, reason: null, reference: `Cancelación venta #${s.saleNumber}`, createdAt: nowIso() });
  }
  const debt = s.payments.filter((p: Row) => p.method === 'DEBT').reduce((t: number, p: Row) => t + p.amount, 0);
  const c = s.clientId ? db.clients.find((x) => x.id === s.clientId) : null;
  if (debt !== 0 && c) {
    const before = c.balance; c.balance = before - debt;
    db.accountMovements.push({ id: newId('am'), clientId: c.id, saleId: s.id, userId, type: debt > 0 ? 'PAYMENT' : 'DEBT', amount: Math.abs(debt), balanceBefore: before, balanceAfter: c.balance, description: `Cancelación Venta #${s.saleNumber}`, pickedUpBy: null, createdAt: nowIso() });
  }
  if (ses?.status === 'CLOSED') recalc(ses.id);
  return saleOut(s);
});
on('get', '/sales/today-summary', (req) => {
  const start = req.query.from ? new Date(req.query.from) : (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })();
  const end = req.query.to ? new Date(req.query.to) : (() => { const d = new Date(); d.setHours(23, 59, 59, 999); return d; })();
  const lastWeek = new Date(start); lastWeek.setDate(lastWeek.getDate() - 7);
  const month = new Date(start); month.setDate(1); month.setHours(0, 0, 0, 0);
  const done = (from: Date) => db.sales.filter((s) => s.status === 'COMPLETED' && s.createdAt >= from.toISOString() && s.createdAt <= end.toISOString());
  const period = done(start);
  const revenue = period.reduce((t, s) => t + s.total, 0);
  const cost = period.reduce((t, s) => t + s.items.reduce((tt: number, i: Row) => tt + i.quantity * (db.products.find((p) => p.id === i.productId)?.costPrice || 0), 0), 0);
  const paymentBreakdown: Record<string, number> = { CASH: 0 };
  for (const s of period) for (const p of s.payments) paymentBreakdown[p.method] = (paymentBreakdown[p.method] || 0) + p.amount;
  const monthSales = done(month);
  const open = db.sessions.filter((s) => s.status === 'OPEN');
  let activeCash = 0;
  for (const s of open) {
    activeCash += s.openingAmount + paymentBreakdownOf(sessionSales(s.id).filter((x) => x.status === 'COMPLETED')).CASH;
    for (const m of sessionMovs(s.id)) activeCash += m.type === 'INCOME' ? m.amount : -m.amount;
  }
  return {
    totalSales: period.length, totalRevenue: revenue, totalCost: cost, netProfit: revenue - cost,
    weeklyTotal: done(lastWeek).reduce((t, s) => t + s.total, 0), paymentBreakdown,
    averageTicket: period.length ? revenue / period.length : 0,
    totalProducts: db.products.filter((p) => p.isActive).length, lowStockCount: lowStockCount(),
    expenses: db.cashMovements.filter((m) => m.type === 'EXPENSE' && inRange(m.createdAt, start.toISOString(), end.toISOString())).reduce((t, m) => t + m.amount, 0),
    totalClientBalance: db.clients.filter((c) => c.isActive).reduce((t, c) => t + c.balance, 0), totalSupplierDebt: 0,
    activeSessionsCash: activeCash, activeSessionsCount: open.length, latestMovements: [],
    monthlyStats: {
      revenue: monthSales.reduce((t, s) => t + s.total, 0),
      cash: monthSales.reduce((t, s) => t + s.payments.filter((p: Row) => p.method === 'CASH').reduce((tt: number, p: Row) => tt + p.amount, 0), 0),
      purchases: 0, supplierPayments: 0, boxSales: monthSales.reduce((t, s) => t + s.total, 0), internalConsumption: 0,
    },
  };
});
const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const costOf = (i: Row) => i.quantity * (db.products.find((p) => p.id === i.productId)?.costPrice || 0);
on('get', '/sales/dashboard', (req) => {
  const q = req.query;
  let from = q.from, to = q.to;
  if (!from && !to) {
    const d = new Date();
    if (q.period === 'week') d.setDate(d.getDate() - 7); else if (q.period === 'month') d.setMonth(d.getMonth() - 1); else d.setHours(0, 0, 0, 0);
    from = d.toISOString();
  }
  const list = db.sales.filter((s) => s.status === 'COMPLETED' && inRange(s.createdAt, from, to));
  const stats: Record<string, Row> = {};
  const prods = new Map<string, Row>();
  const clients = new Map<string, Row>();
  const hours = new Map<number, Row>();
  const payDay = new Map<string, Row>();
  for (const s of list) {
    const k = dayKey(s.createdAt);
    const st = (stats[k] ||= { date: k, sales: 0, profit: 0, count: 0 });
    st.sales += s.total; st.count++;
    st.profit += s.total - s.items.reduce((t: number, i: Row) => t + costOf(i), 0);
    for (const i of s.items) {
      const r = prods.get(i.productId) || { id: i.productId, name: i.productName, quantity: 0, revenue: 0, stock: db.products.find((p) => p.id === i.productId)?.stock || 0 };
      r.quantity += i.quantity; r.revenue += i.total; prods.set(i.productId, r);
    }
    if (s.clientId) {
      const c = db.clients.find((x) => x.id === s.clientId);
      if (c) { const r = clients.get(c.id) || { id: c.id, name: c.name, dni: c.dni, phone: c.phone, salesCount: 0, totalSpent: 0 }; r.salesCount++; r.totalSpent += s.total; clients.set(c.id, r); }
    }
    const h = new Date(s.createdAt).getHours();
    const hr = hours.get(h) || { hour: h, sales: 0, count: 0 }; hr.sales += s.total; hr.count++; hours.set(h, hr);
    for (const p of s.payments) { const key = k + p.method; const r = payDay.get(key) || { date: k, method: p.method, amount: 0 }; r.amount += p.amount; payDay.set(key, r); }
  }
  const top = Math.min(50, Math.max(1, Number(q.top) || 10));
  const history = Object.values(stats).sort((a, b) => a.date.localeCompare(b.date));
  return {
    stats, history,
    topProducts: [...prods.values()].sort((a, b) => b.quantity - a.quantity).slice(0, top),
    topClients: [...clients.values()].sort((a, b) => b.totalSpent - a.totalSpent).slice(0, 10),
    byHour: [...hours.values()].sort((a, b) => a.hour - b.hour),
    payByDay: [...payDay.values()],
  };
});
on('get', '/sales/owner-summary', (req) => {
  const period = req.query.period === 'week' || req.query.period === 'month' ? req.query.period : 'day';
  const now = new Date();
  const from = new Date(now); from.setHours(0, 0, 0, 0);
  if (period === 'week') from.setDate(from.getDate() - 6);
  if (period === 'month') from.setDate(1);
  const prevFrom = new Date(from);
  if (period === 'month') prevFrom.setMonth(prevFrom.getMonth() - 1); else prevFrom.setDate(prevFrom.getDate() - 7);
  const prevTo = new Date(prevFrom.getTime() + (now.getTime() - from.getTime()));
  const totals = (a: Date, b: Date) => {
    const sales = db.sales.filter((s) => s.status === 'COMPLETED' && inRange(s.createdAt, a.toISOString(), b.toISOString()));
    const revenue = sales.reduce((t, s) => t + s.total, 0);
    const cost = sales.reduce((t, s) => t + s.items.reduce((tt: number, i: Row) => tt + costOf(i), 0), 0);
    const expenses = db.cashMovements.filter((m) => m.type === 'EXPENSE' && inRange(m.createdAt, a.toISOString(), b.toISOString())).reduce((t, m) => t + m.amount, 0);
    return { sales, revenue, cost, expenses, profit: revenue - cost - expenses, tickets: sales.length };
  };
  const cur = totals(from, now), prev = totals(prevFrom, prevTo);
  const buckets: { key: string; label: string; revenue: number }[] = [];
  if (period === 'day') for (let h = 0; h < 24; h++) buckets.push({ key: String(h), label: `${h} h`, revenue: 0 });
  else { const d = new Date(from); while (d <= now) { buckets.push({ key: dayKey(d.toISOString()), label: period === 'week' ? d.toLocaleDateString('es-AR', { weekday: 'short' }) : String(d.getDate()), revenue: 0 }); d.setDate(d.getDate() + 1); } }
  const paymentBreakdown: Record<string, number> = {};
  const top: Record<string, Row> = {};
  for (const s of cur.sales) {
    const key = period === 'day' ? String(new Date(s.createdAt).getHours()) : dayKey(s.createdAt);
    const b = buckets.find((x) => x.key === key); if (b) b.revenue += s.total;
    for (const p of s.payments) paymentBreakdown[p.method] = (paymentBreakdown[p.method] || 0) + p.amount;
    for (const i of s.items) { const r = (top[i.productId] ||= { name: i.productName, quantity: 0, revenue: 0 }); r.quantity += i.quantity; r.revenue += i.total; }
  }
  const low = db.products.filter((p) => p.isActive && !p.unlimitedStock && p.stock <= p.minStock).sort((a, b) => a.stock - b.stock);
  return {
    period, from: from.toISOString(), to: now.toISOString(), revenue: cur.revenue, cost: cur.cost, grossProfit: cur.revenue - cur.cost,
    expenses: cur.expenses, profit: cur.profit, tickets: cur.tickets, averageTicket: cur.tickets ? cur.revenue / cur.tickets : 0,
    previous: { revenue: prev.revenue, profit: prev.profit, tickets: prev.tickets },
    buckets: buckets.map(({ label, revenue }) => ({ label, revenue })), paymentBreakdown,
    topProducts: Object.values(top).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    lowStock: { count: low.length, items: low.slice(0, 5).map((p) => ({ id: p.id, name: p.name, stock: p.stock, minStock: p.minStock })) },
    openSessions: db.sessions.filter((s) => s.status === 'OPEN').map((s) => {
      let cash = s.openingAmount;
      for (const x of sessionSales(s.id).filter((y) => y.status === 'COMPLETED')) for (const p of x.payments) if (p.method === 'CASH') cash += p.amount;
      for (const m of sessionMovs(s.id)) cash += m.type === 'INCOME' ? m.amount : -m.amount;
      return { id: s.id, terminalName: s.terminalName, userName: userOf(s.userId)?.fullName || '', openedAt: s.openedAt, expectedCash: cash };
    }),
  };
});
on('get', '/sales/reports/:type', (req, [type]) => {
  const list = db.sales.filter((s) => s.status === 'COMPLETED' && inRange(s.createdAt, req.query.from, req.query.to));
  const items = list.flatMap((s) => s.items.map((i: Row) => ({ ...i, createdAt: s.createdAt })));
  if (type === 'rentabilidad') {
    const totalSales = list.reduce((t, s) => t + s.total, 0);
    const totalCost = items.reduce((t, i) => t + costOf(i), 0);
    const byP = new Map<string, Row>(); const byDay = new Map<number, Row>();
    for (const i of items) {
      const r = byP.get(i.productId) || { name: i.productName, qty: 0, revenue: 0, cost: 0 }; r.qty += i.quantity; r.revenue += i.total; r.cost += costOf(i); byP.set(i.productId, r);
      const d = new Date(i.createdAt).getDate(); const dr = byDay.get(d) || { day: d, revenue: 0, cost: 0, profit: 0 }; dr.revenue += i.total; dr.cost += costOf(i); dr.profit += i.total - costOf(i); byDay.set(d, dr);
    }
    return { totalSales, totalCost, netProfit: totalSales - totalCost, margin: totalSales ? ((totalSales - totalCost) / totalSales) * 100 : 0,
      topProfitable: [...byP.values()].map((r) => ({ ...r, profit: r.revenue - r.cost })).sort((a, b) => b.profit - a.profit).slice(0, 10), daily: [...byDay.values()] };
  }
  if (type === 'rentabilidad_categoria') {
    const by = new Map<string, Row>();
    for (const i of items) {
      const c = category(db.products.find((p) => p.id === i.productId)?.categoryId);
      const k = c?.name || 'Otro';
      const r = by.get(k) || { name: k, color: c?.color || '#64748b', sales: 0, cost: 0 }; r.sales += i.total; r.cost += costOf(i); by.set(k, r);
    }
    return [...by.values()].map((r) => ({ ...r, profit: r.sales - r.cost }));
  }
  if (type === 'rotacion_inventario') {
    const by = new Map<string, Row>();
    for (const i of items) { const r = by.get(i.productId) || { id: i.productId, name: i.productName, qty: 0, revenue: 0 }; r.qty += i.quantity; r.revenue += i.total; by.set(i.productId, r); }
    const rows = [...by.values()].sort((a, b) => b.revenue - a.revenue);
    const total = rows.reduce((t, r) => t + r.revenue, 0);
    let run = 0;
    return rows.map((r) => { run += r.revenue; const ratio = total ? run / total : 0; return { ...r, classification: ratio <= 0.8 ? 'A' : ratio <= 0.95 ? 'B' : 'C' }; });
  }
  if (type === 'devoluciones') {
    const ls = db.sales.filter((s) => inRange(s.createdAt, req.query.from, req.query.to) && (s.status === 'CANCELLED' || (s.status === 'COMPLETED' && s.items.some((i: Row) => i.quantity < 0))))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((s) => saleOut(s));
    return { list: ls, totalRefunded: ls.reduce((t, s) => t + (s.status === 'CANCELLED' ? s.total : s.items.filter((i: Row) => i.quantity < 0).reduce((tt: number, i: Row) => tt + Math.abs(i.total), 0)), 0) };
  }
  if (type === 'valorizacion') {
    const ps = db.products.filter((p) => p.isActive && !VIRTUAL[p.id] && p.stock > 0);
    const totalCost = ps.reduce((t, p) => t + p.costPrice * p.stock, 0), totalSale = ps.reduce((t, p) => t + p.salePrice * p.stock, 0);
    return { totalCost, totalSale, potentialProfit: totalSale - totalCost, margin: totalSale ? ((totalSale - totalCost) / totalSale) * 100 : 0, itemCount: ps.reduce((t, p) => t + p.stock, 0) };
  }
  throw bad('Reporte desconocido');
});
on('get', '/sales/milestones', (req) => {
  const done = db.sales.filter((s) => s.status === 'COMPLETED');
  const sum = (a?: string, b?: string) => done.filter((s) => (!a || s.createdAt >= new Date(a).toISOString()) && (!b || s.createdAt < new Date(b).toISOString()));
  const y = sum(req.query.yesterday, req.query.today);
  const days = new Map<string, number>();
  for (const s of sum(undefined, req.query.yesterday)) days.set(dayKey(s.createdAt), (days.get(dayKey(s.createdAt)) || 0) + s.total);
  const best = [...days].sort((a, b) => b[1] - a[1])[0];
  return {
    salesCount: done.length, daysWithSales: new Set(done.map((s) => dayKey(s.createdAt))).size, firstSaleAt: done[0]?.createdAt || null,
    yesterday: { total: y.reduce((t, s) => t + s.total, 0), tickets: y.length },
    bestDayBefore: best ? { day: best[0], total: best[1] } : null,
    lastMonth: { total: sum(req.query.lastMonth, req.query.thisMonth).reduce((t, s) => t + s.total, 0) }, bestMonthBefore: null,
  };
});
on('get', '/sales/virtual-metrics', () => ({ totalVirtual1: 0, totalVirtual2: 0, totalVirtualAmount: 0, items: [], salesCount: 0 }));
// Consumo de empleados del mes, por empleado y valuado al costo
on('get', '/sales/employee-consumption', (req) => {
  const month = req.query.month || dayKey(nowIso()).slice(0, 7);
  const by = new Map<string, Row>();
  for (const s of db.sales) {
    if (s.status !== 'INTERNAL' || dayKey(s.createdAt).slice(0, 7) !== month) continue;
    const u = userOf(s.userId);
    const e = by.get(s.userId) || { userId: s.userId, name: u?.fullName || u?.username || 'Usuario', username: u?.username || '', count: 0, units: 0, cost: 0, products: [] as Row[], sales: [] as Row[] };
    const items = s.items.map((i: Row) => ({ name: i.productName, quantity: i.quantity, cost: costOf(i) }));
    const cost = items.reduce((t: number, i: Row) => t + i.cost, 0);
    for (const i of items) {
      const p = e.products.find((x: Row) => x.name === i.name);
      if (p) { p.quantity += i.quantity; p.cost += i.cost; } else e.products.push({ ...i });
      e.units += i.quantity;
    }
    e.count++; e.cost += cost; e.sales.push({ id: s.id, saleNumber: s.saleNumber, createdAt: s.createdAt, cost, items });
    by.set(s.userId, e);
  }
  const employees = [...by.values()].sort((a, b) => b.cost - a.cost);
  return { month, employees, count: employees.reduce((t, e) => t + e.count, 0), totalCost: employees.reduce((t, e) => t + e.cost, 0) };
});

// Reparto de ganancias: ventas − costo − gastos (pagar mercadería no es un gasto)
on('get', '/sales/profit-split', (req) => {
  const { from, to } = req.query;
  let revenue = 0, cost = 0, salesCount = 0, noCostRevenue = 0;
  const noCost = new Set<string>();
  for (const s of db.sales) {
    if (s.status !== 'COMPLETED' || !inRange(s.createdAt, from, to)) continue;
    const items = s.items.filter((i: Row) => !NOT_SALES.includes(i.productId));
    if (!items.length) continue;
    salesCount++;
    revenue += s.total - s.items.filter((i: Row) => NOT_SALES.includes(i.productId)).reduce((t: number, i: Row) => t + i.total, 0);
    for (const i of items) { const c = costOf(i); cost += c; if (c === 0 && i.total > 0) { noCostRevenue += i.total; noCost.add(i.productId); } }
  }
  let expenses = 0, goodsPayments = 0;
  for (const m of db.cashMovements) {
    if (m.type !== 'EXPENSE' || !inRange(m.createdAt, from, to)) continue;
    if (/^\[Mercader|PAGO PROVEEDOR/i.test(m.description || '')) goodsPayments += m.amount; else expenses += m.amount;
  }
  return { revenue, cost, expenses, goodsPayments, profit: revenue - cost - expenses, salesCount, noCostRevenue, noCostProducts: noCost.size };
});

// Tesorería: la plata que no está en el cajón, por medio de pago
function payAccounts(month: string) {
  const accs = new Map<string, Row>();
  const acc = (code: string) => { let a = accs.get(code); if (!a) { a = { code, opening: 0, income: 0, out: 0, adjustments: 0, balance: 0, lastAdjustAt: null, lines: [] }; accs.set(code, a); } return a; };
  for (const s of db.sales) {
    const m = dayKey(s.createdAt).slice(0, 7);
    if (s.status !== 'COMPLETED' || m > month) continue;
    for (const p of s.payments) {
      if (['CASH', 'DEBT', 'INTERNAL', 'MIXED'].includes(p.method) || !p.amount) continue;
      const a = acc(p.method);
      if (m < month) a.opening += p.amount; else if (p.amount > 0) a.income += p.amount; else a.out -= p.amount;
    }
  }
  for (const j of ((db as Row).payAdjustments || []) as Row[]) {
    const m = dayKey(j.at).slice(0, 7);
    if (m > month) continue;
    const a = acc(j.code);
    if (m < month) a.opening += j.amount; else { a.adjustments += j.amount; a.lastAdjustAt = j.at; a.lines.push({ kind: 'adj', text: j.notes || 'Ajuste al saldo real', amount: j.amount, at: j.at }); }
  }
  const accounts = [...accs.values()];
  for (const a of accounts) {
    if (a.income) a.lines.unshift({ kind: 'in', text: 'Ventas y cobros del mes', amount: a.income });
    if (a.out) a.lines.push({ kind: 'out', text: 'Devoluciones', amount: -a.out });
    a.balance = a.opening + a.income - a.out + a.adjustments;
  }
  accounts.sort((a, b) => b.balance - a.balance);
  return { accounts, total: accounts.reduce((t, a) => t + a.balance, 0) };
}
const thisMonth = () => dayKey(nowIso()).slice(0, 7);
on('get', '/cash/accounts', (req) => payAccounts(req.query.month || thisMonth()));
on('get', '/cash/accounts/balance', (req) => { const a = payAccounts(thisMonth()).accounts.find((x) => x.code === req.query.method); return { code: req.query.method, balance: a?.balance || 0 }; });
on('post', '/cash/accounts/balance', (req) => {
  const { method, real, notes } = req.body || {};
  const now = payAccounts(thisMonth()).accounts.find((x) => x.code === method)?.balance || 0;
  ((db as Row).payAdjustments ||= []).push({ code: method, amount: (Number(real) || 0) - now, notes: notes || null, at: nowIso() });
  return { ok: true };
});

// Control de anulaciones: la demo no guarda las quitas del ticket, así que el informe sale vacío
on('get', '/pos-trail', () => ({ bigAmount: 10000, totals: { count: 0, amount: 0, suspicious: 0, review: 0 }, cashiers: [], events: [] }));
on('post', '/pos-trail', () => ({ ok: true }));
on('get', '/sales/:id', (_r, [id]) => { const s = db.sales.find((x) => x.id === id); if (!s) throw notFound('Venta no encontrada'); return saleOut(s, { product: true }); });

registerGastro({ on, db: () => db, newId, bad, notFound, userOf });
registerDistrib({ on, db: () => db, newId, bad, notFound, userOf });
registerWorkOrders({ on, db: () => db, newId, bad, notFound, userOf, sale: (userId, body) => handle({ method: 'post', path: '/sales', query: {}, body, userId }) });
