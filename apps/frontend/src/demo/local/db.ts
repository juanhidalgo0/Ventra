/**
 * DEMO EN EL NAVEGADOR (sin servidor). La "base" del visitante: productos, ventas, cajas,
 * clientes… guardada en el localStorage de su navegador. Arranca con un kiosco de ejemplo y
 * dos semanas de ventas, así el panel y las estadísticas no se ven vacíos.
 * Mismos nombres de campos que la base real (prisma/schema.prisma), para que las pantallas
 * reciban lo mismo que del servidor.
 */

export const DB_KEY = 'ventra_demo_local_db_v1';

export type Row = Record<string, any>;

export interface DemoDb {
  version: 1;
  /** Ya se entró alguna vez (POST /demo/start contesta created: false) */
  started: boolean;
  seq: { sale: number; id: number };
  users: Row[];
  categories: Row[];
  products: Row[];
  promotions: Row[];
  clients: Row[];
  accountMovements: Row[];
  sales: Row[];
  sessions: Row[];
  cashMovements: Row[];
  zReports: Row[];
  inventoryMovements: Row[];
  surcharges: Row[];
  settings: Record<string, unknown>;
  notifications: Row[];
}

// ---------------------------------------------------------------------------------------------
// Catálogo de ejemplo
// ---------------------------------------------------------------------------------------------

const CATEGORY_COLORS: Record<string, string> = {
  Bebidas: '#3b82f6', Snacks: '#f59e0b', 'Lácteos': '#10b981', 'Panadería': '#f97316',
  Limpieza: '#06b6d4', Golosinas: '#ec4899', 'Fiambrería': '#ef4444', 'Almacén': '#8b5cf6',
  Cigarrillos: '#475569', 'Perfumería': '#d946ef', Mascotas: '#a16207', 'Librería': '#14b8a6',
};

/** Los mismos del kiosco de la demo del servidor (apps/backend/.../demo-reset.service.ts) */
const BASIC: [string, string, number, number, string][] = [
  ['COCA-COLA 1,5L', '7790895000997', 3200, 40, 'Bebidas'],
  ['CERVEZA QUILMES CLÁSICA 1L', '7792798007387', 2650, 36, 'Bebidas'],
  ['AGUA MINERAL VILLAVICENCIO 2L', '7790315000422', 1450, 50, 'Bebidas'],
  ['FERNET BRANCA 750ML', '7790290101602', 8900, 14, 'Bebidas'],
  ['PAN LACTAL BIMBO', '7796989008542', 2850, 8, 'Panadería'],
  ['YERBA MATE PLAYADITO 500G', '7793704000232', 5100, 25, 'Almacén'],
  ['FIDEOS MATARAZZO', '7790070320018', 1450, 6, 'Almacén'],
  ['ARROZ ORO SELECCIÓN 1KG', '7790070433091', 2200, 30, 'Almacén'],
  ['ACEITE DE GIRASOL 900ML', '7790272001005', 3400, 18, 'Almacén'],
  ['QUESO CREMOSO', '7790080040142', 3950, 10, 'Lácteos'],
  ['YOGUR BEBIBLE VAINILLA', '7790787100415', 2300, 15, 'Lácteos'],
  ['ALFAJOR DE DULCE DE LECHE', '77980229', 650, 60, 'Golosinas'],
  ['CHOCOLATE MILKA 55G', '7622210953681', 1650, 28, 'Golosinas'],
  ['BON O BON', '77958921', 550, 45, 'Golosinas'],
  ['PAPAS LAYS JAMÓN SERRANO', '7790310985618', 2400, 20, 'Snacks'],
  ['LAVANDINA AYUDÍN 1L', '7790132098459', 1200, 24, 'Limpieza'],
  ['JAMÓN COCIDO FETEADO', '7798105711701', 3600, 3, 'Fiambrería'],
];

/** Productos con foto (src/dev/reelCatalog.json): categoría y, si hace falta, un precio más real */
const PHOTO_CATALOG: Record<string, [string, number?]> = {
  demo0: ['Lácteos'], demo1: ['Golosinas'], demo2: ['Limpieza'], demo3: ['Mascotas'], demo4: ['Almacén'],
  demo5: ['Cigarrillos'], demo6: ['Perfumería', 2900], demo7: ['Limpieza', 2600], demo8: ['Golosinas', 1500], demo9: ['Golosinas'],
  demo10: ['Limpieza'], demo11: ['Limpieza'], demo12: ['Lácteos'], demo13: ['Golosinas', 26500], demo14: ['Librería'],
  demo15: ['Cigarrillos'], demo16: ['Golosinas'], demo17: ['Bebidas'], demo18: ['Limpieza'], demo19: ['Mascotas'],
  demo20: ['Bebidas'], demo21: ['Almacén'], demo22: ['Perfumería'], demo23: ['Perfumería'], demo24: ['Almacén'],
  demo25: ['Golosinas'], demo26: ['Almacén'], demo27: ['Snacks'],
};

/** Productos del kiosco de ejemplo sin foto (los con foto se reconocen por imageKey) */
export const KIOSK_BARCODES = new Set(BASIC.map((b) => b[1]));

export interface CatalogItem { id: string; name: string; barcode: string; salePrice: number }

// ---------------------------------------------------------------------------------------------

/** Números al azar siempre iguales (así todos los visitantes ven la misma historia) */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

export function seedDb(photoCatalog: CatalogItem[]): DemoDb {
  const now = Date.now();
  const rand = rng(20261210);
  let idn = 0;
  const id = (p: string) => `${p}_${(++idn).toString(36)}`;

  const users: Row[] = [
    { id: 'u_admin', username: 'ADMIN', password: '1234', fullName: 'Administrador Demo', role: 'ADMIN', workRole: null, avatarUrl: null, isActive: true, createdAt: iso(now - 30 * 864e5) },
    { id: 'u_caja', username: 'CAJERO', password: '1234', fullName: 'Lucía (cajera)', role: 'CASHIER', workRole: 'MOSTRADOR', avatarUrl: null, isActive: true, createdAt: iso(now - 30 * 864e5) },
  ];

  const categories: Row[] = Object.entries(CATEGORY_COLORS).map(([name, color], i) => ({
    id: `cat_${i + 1}`, name, color, icon: 'Package', displayOrder: i, isActive: true, parentCategoryId: null,
  }));
  const catId = (name: string) => categories.find((c) => c.name === name)!.id;

  const baseProduct = (p: Partial<Row>): Row => ({
    sku: null, description: null, imageUrl: null, brandId: null, supplierId: null, minStock: 5, unit: 'UNIT',
    presentationType: 'UNIT', unitsPerPack: 1, location: null, wholesalePrice: null, wholesaleMinQty: null, pieceSize: null,
    showOnline: false, tradePrice: null, isKit: false, baseName: null, variantGroupId: null, variantAttrs: null, trackExpiry: false,
    expiryAlertDays: 7, salesChannel: null, packPrice: null, packDiscount: null, equivalents: null, taxRate: 0, listPrice: null,
    discount1: 0, discount2: 0, discount3: 0, isActive: true, isFavorite: false, allowCustomPrice: false, unlimitedStock: false,
    createdAt: iso(now - 30 * 864e5), updatedAt: iso(now - 30 * 864e5), ...p,
  });

  const products: Row[] = [];
  for (const [name, barcode, price, stock, cat] of BASIC) {
    products.push(baseProduct({ id: id('p'), name, barcode, salePrice: price, costPrice: Math.round(price * 0.65), stock, categoryId: catId(cat) }));
  }
  photoCatalog.forEach((p, i) => {
    const [cat, price] = PHOTO_CATALOG[p.id] || ['Almacén'];
    const salePrice = price ?? p.salePrice;
    products.push(baseProduct({
      id: `p_${p.id}`, name: p.name.replace(/\s+/g, ' ').trim(), barcode: p.barcode, salePrice, costPrice: Math.round(salePrice * 0.68),
      stock: [4, 2, 0].includes(i % 9) ? 3 + (i % 3) : 12 + ((i * 7) % 40), categoryId: catId(cat), imageKey: p.id,
    }));
  });
  // Favoritos de la caja (botones rápidos)
  for (const n of ['COCA-COLA 1,5L', 'ALFAJOR DE DULCE DE LECHE', 'CERVEZA QUILMES CLÁSICA 1L', 'BON O BON']) {
    const p = products.find((x) => x.name === n); if (p) p.isFavorite = true;
  }

  const byName = (n: string) => products.find((p) => p.name.startsWith(n))!;
  const promotions: Row[] = [
    {
      id: 'promo_1', name: '2 COCA-COLA 1,5L', code: null, type: 'FIXED_COMBO', nValue: null, mValue: null, fixedPrice: 5800,
      discountPercentage: null, tradeFixedPrice: null, tradeDiscountPercentage: null, isActive: true, limitType: 'NONE', limitStock: null,
      soldStock: 0, startDate: null, endDate: null, createdAt: iso(now - 9 * 864e5), updatedAt: iso(now - 9 * 864e5),
      products: [{ id: 'pp_1', promotionId: 'promo_1', productId: byName('COCA-COLA').id, quantity: 2, groupId: null }],
    },
    {
      id: 'promo_2', name: '3x2 ALFAJORES', code: null, type: 'NX_M', nValue: 3, mValue: 2, fixedPrice: null,
      discountPercentage: null, tradeFixedPrice: null, tradeDiscountPercentage: null, isActive: true, limitType: 'NONE', limitStock: null,
      soldStock: 0, startDate: null, endDate: null, createdAt: iso(now - 6 * 864e5), updatedAt: iso(now - 6 * 864e5),
      products: [{ id: 'pp_2', promotionId: 'promo_2', productId: byName('ALFAJOR').id, quantity: 1, groupId: null }],
    },
  ];

  const client = (name: string, phone: string, extra: Partial<Row> = {}): Row => ({
    id: id('cl'), name, businessName: null, dni: null, cuit: null, ivaCondition: 'CONSUMIDOR_FINAL', phone, address: null, locality: null,
    email: null, balance: 0, creditLimit: null, monthlyInvoice: false, printA5: false, addresses: null, authorizedPickups: null,
    priceList: 'RETAIL', tradeDiscountPercentage: null, discounts: null, sellerId: null, isActive: true,
    createdAt: iso(now - 25 * 864e5), updatedAt: iso(now - 25 * 864e5), ...extra,
  });
  const clients: Row[] = [
    client('MARTA GÓMEZ', '11 5555-0101', { address: 'Belgrano 340', creditLimit: 30000 }),
    client('JORGE "EL TANO" RUIZ', '11 5555-0102', { creditLimit: 20000 }),
    client('VECINA DEL 3° B', '11 5555-0103'),
    client('TALLER MECÁNICO DÍAZ', '11 5555-0104', { cuit: '20-28456123-4', ivaCondition: 'MONOTRIBUTO', address: 'Av. San Martín 1220' }),
  ];

  // ---- Dos semanas de ventas, cada día con su caja cerrada, arqueada y su Cierre Z ----
  const sales: Row[] = [];
  const sessions: Row[] = [];
  const cashMovements: Row[] = [];
  const zReports: Row[] = [];
  const accountMovements: Row[] = [];
  let saleNumber = 1000;
  const sellable = products.filter((p) => p.salePrice > 0);
  const weights = sellable.map((p) => (p.salePrice < 2000 ? 5 : p.salePrice < 5000 ? 3 : 1) * (p.isFavorite ? 3 : 1));
  const totalW = weights.reduce((a, b) => a + b, 0);
  const pick = () => { let r = rand() * totalW; for (let i = 0; i < sellable.length; i++) { r -= weights[i]; if (r <= 0) return sellable[i]; } return sellable[0]; };

  const today0 = new Date(); today0.setHours(0, 0, 0, 0);
  for (let d = 13; d >= 1; d--) {
    const day = new Date(today0); day.setDate(day.getDate() - d);
    const dow = day.getDay();
    const opened = new Date(day); opened.setHours(8, 2, 0, 0);
    const closed = new Date(day); closed.setHours(21, 10, 0, 0);
    const user = d % 3 === 0 ? users[1] : users[0];
    const sessionId = id('ses');
    const count = Math.round((dow === 0 ? 14 : dow === 6 ? 30 : 22) + rand() * 10);
    const daySales: Row[] = [];
    for (let k = 0; k < count; k++) {
      // Más ventas a la mañana y a la tarde-noche
      const hour = [8, 9, 10, 11, 12, 13, 17, 18, 19, 19, 20, 20][Math.floor(rand() * 12)];
      const at = new Date(day); at.setHours(hour, Math.floor(rand() * 60), Math.floor(rand() * 60), 0);
      const n = 1 + Math.floor(rand() * rand() * 4);
      const items: Row[] = [];
      for (let j = 0; j < n; j++) {
        const p = pick();
        if (items.some((it) => it.productId === p.id)) continue;
        const qty = p.salePrice < 1000 ? 1 + Math.floor(rand() * 3) : 1;
        const total = p.salePrice * qty;
        items.push({ id: id('si'), productId: p.id, productName: p.name, unitPrice: p.salePrice, quantity: qty, subtotal: total, discount: 0, total, packSize: null });
      }
      const total = items.reduce((t, i) => t + i.total, 0);
      const r = rand();
      const debtClient = r > 0.97 ? clients[k % 2] : null;
      const method = debtClient ? 'DEBT' : r < 0.58 ? 'CASH' : r < 0.83 ? 'MERCADOPAGO' : 'CLOVER';
      const saleId = id('sale');
      saleNumber++;
      const sale: Row = {
        id: saleId, saleNumber, userId: user.id, sessionId, clientId: debtClient?.id || null, subtotal: total, discount: 0, total,
        paymentMethodSummary: method, status: 'COMPLETED', notes: null, pickedUpBy: null, clientAddress: null, isAcopio: false, acopioStatus: 'NONE',
        createdAt: iso(at.getTime()), updatedAt: iso(at.getTime()),
        items: items.map((i) => ({ ...i, saleId })),
        payments: [{ id: id('pay'), saleId, method, amount: total, reference: null, createdAt: iso(at.getTime()) }],
      };
      if (debtClient) {
        const before = debtClient.balance;
        debtClient.balance = before + total;
        accountMovements.push({ id: id('am'), clientId: debtClient.id, saleId, userId: user.id, type: 'DEBT', amount: total, balanceBefore: before, balanceAfter: debtClient.balance, description: `Venta #${saleNumber}`, pickedUpBy: null, createdAt: sale.createdAt });
      }
      daySales.push(sale);
    }
    daySales.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    sales.push(...daySales);

    const movs: Row[] = [];
    if (d % 2 === 0) movs.push({ id: id('cm'), sessionId, userId: user.id, type: 'EXPENSE', amount: 4500 + Math.round(rand() * 6) * 1000, description: 'ARTÍCULOS DE LIMPIEZA | METODO: CASH', createdAt: iso(day.getTime() + 11 * 36e5) });
    if (d % 4 === 1) movs.push({ id: id('cm'), sessionId, userId: user.id, type: 'EXPENSE', amount: 38000, description: 'PAGO PROVEEDOR COCA-COLA | METODO: CASH', createdAt: iso(day.getTime() + 10 * 36e5) });
    if (d % 5 === 0) movs.push({ id: id('cm'), sessionId, userId: user.id, type: 'WITHDRAWAL', amount: 50000, description: 'RETIRO A CAJA FUERTE', createdAt: iso(day.getTime() + 19 * 36e5) });
    cashMovements.push(...movs);

    const session: Row = {
      id: sessionId, userId: user.id, terminalName: 'Caja 1', openingAmount: 0, openingNotes: null, status: 'CLOSED',
      openedAt: iso(opened.getTime()), closedAt: iso(closed.getTime()), closingAmountExpected: 0, closingAmountCounted: 0,
      difference: 0, closingNotes: null, closingSummary: null, zReportId: null,
    };
    const summary = sessionSummary(session, daySales, movs);
    const counted = summary.expectedCash + (d % 6 === 2 ? -300 : 0);
    Object.assign(summary, { countedCash: counted, difference: counted - summary.expectedCash });
    Object.assign(session, { closingAmountExpected: summary.expectedCash, closingAmountCounted: counted, difference: counted - summary.expectedCash, closingSummary: JSON.stringify(summary) });
    sessions.push(session);

    const zId = id('z');
    session.zReportId = zId;
    const generatedAt = new Date(day); generatedAt.setHours(21, 15, 0, 0);
    zReports.push(buildZReport(zId, users[0].id, iso(generatedAt.getTime()), [session], cashMovements));
  }

  // Un pago a cuenta de Marta
  {
    const c = clients[0];
    if (c.balance > 0) {
      const amount = Math.min(c.balance, 5000);
      const before = c.balance; c.balance -= amount;
      accountMovements.push({ id: id('am'), clientId: c.id, saleId: null, userId: 'u_admin', type: 'PAYMENT', amount, balanceBefore: before, balanceAfter: c.balance, description: 'Pago en efectivo', pickedUpBy: null, createdAt: iso(now - 2 * 864e5) });
    }
    // Saldo inicial del taller (sin ventas en la historia)
    clients[3].balance = 18500;
    accountMovements.push({ id: id('am'), clientId: clients[3].id, saleId: null, userId: 'u_admin', type: 'DEBT', amount: 18500, balanceBefore: 0, balanceAfter: 18500, description: 'Saldo inicial', pickedUpBy: null, createdAt: iso(now - 20 * 864e5) });
  }

  return {
    version: 1, started: false, seq: { sale: saleNumber + 1, id: idn + 1 },
    users, categories, products, promotions, clients, accountMovements, sales, sessions, cashMovements, zReports,
    inventoryMovements: [], surcharges: [],
    // Etapa 1 es solo kiosco: el rubro ya viene elegido, así no se pregunta al entrar
    settings: { business_profile: 'KIOSKO', business_profiles: '["KIOSKO"]', onboarding_done: '1', store_name: 'Kiosco de prueba' },
    notifications: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Cálculos de caja (los mismos que cash-register.service.ts)
// ---------------------------------------------------------------------------------------------

export function paymentBreakdownOf(sales: Row[]) {
  const breakdown: Record<string, number> = { CASH: 0, CLOVER: 0, MERCADOPAGO: 0, DEBT: 0 };
  for (const s of sales) for (const p of s.payments || []) breakdown[p.method] = (breakdown[p.method] || 0) + Number(p.amount || 0);
  return breakdown;
}

export function sessionSummary(session: Row, sales: Row[], movements: Row[], employeeConsumption: any[] = []) {
  const completed = sales.filter((s) => s.status === 'COMPLETED');
  const paymentBreakdown = paymentBreakdownOf(completed);
  let cashIncome = 0, cashExpense = 0, cashWithdrawal = 0;
  for (const m of movements) {
    if (m.type === 'INCOME') cashIncome += m.amount;
    else if (m.type === 'EXPENSE') cashExpense += m.amount;
    else if (m.type === 'WITHDRAWAL') cashWithdrawal += m.amount;
  }
  const expectedCash = (session.openingAmount || 0) + paymentBreakdown.CASH + cashIncome - cashExpense - cashWithdrawal;
  return {
    totalSales: completed.length,
    totalRevenue: completed.reduce((t, s) => t + s.total, 0),
    paymentBreakdown, cashIncome, cashExpense, cashWithdrawal,
    openingAmount: session.openingAmount || 0,
    expectedCash,
    countedCash: session.closingAmountCounted ?? null as number | null,
    difference: session.closingAmountCounted == null ? null as number | null : session.closingAmountCounted - expectedCash,
    virtual1Sales: 0, virtual1Base: 0, virtual1Surcharge: 0, virtual2Sales: 0, virtual2Base: 0, virtual2Surcharge: 0,
    employeeConsumption,
  };
}

/** El resumen del Cierre Z con las cajas que entran (getPendingZReportSummary + generateZReport) */
export function zSummaryOf(sessions: Row[], allMovements: Row[]) {
  let totalCashExpected = 0, totalCashCounted = 0, totalCashDifference = 0;
  const paymentBreakdown: Record<string, number> = { CASH: 0, DEBT: 0 };
  const posnetDeclarations: Record<string, number> = {};
  const cashMovements: Row[] = [];
  let cashIncome = 0, cashExpense = 0, cashWithdrawal = 0;
  const openingAmount = sessions[0]?.openingAmount || 0;
  for (const s of sessions) {
    totalCashExpected += s.closingAmountExpected || 0;
    totalCashCounted += s.closingAmountCounted || 0;
    totalCashDifference += s.difference || 0;
    cashMovements.push(...allMovements.filter((m) => m.sessionId === s.id));
    let sum: any = {};
    try { sum = JSON.parse(s.closingSummary || '{}'); } catch { /* resumen roto */ }
    cashIncome += sum.cashIncome || 0;
    cashExpense += sum.cashExpense || 0;
    cashWithdrawal += sum.cashWithdrawal || 0;
    for (const [k, v] of Object.entries(sum.paymentBreakdown || {})) paymentBreakdown[k] = (paymentBreakdown[k] || 0) + (Number(v) || 0);
    for (const [k, v] of Object.entries(sum.posnetDeclarations || {})) posnetDeclarations[k] = (posnetDeclarations[k] || 0) + (Number(v) || 0);
  }
  let totalPosnetExpected = 0, totalPosnetDeclared = 0;
  for (const [method, exp] of Object.entries(paymentBreakdown)) {
    if (method === 'CASH' || method === 'DEBT') continue;
    totalPosnetExpected += Number(exp) || 0;
    // En la demo lo cobrado con posnet se da por declarado igual (no hay posnet de verdad)
    if (posnetDeclarations[method] === undefined) posnetDeclarations[method] = Number(exp) || 0;
    totalPosnetDeclared += Number(posnetDeclarations[method]) || 0;
  }
  const totalExpected = totalCashExpected + totalPosnetExpected;
  const totalDeclared = totalCashCounted + totalPosnetDeclared;
  return {
    sessionCount: sessions.length, totalExpected, totalDeclared, differenceTotal: totalDeclared - totalExpected,
    totalCashExpected, totalCashCounted, totalCashDifference, totalPosnetExpected, totalPosnetDeclared,
    cashIncome, cashExpense, cashWithdrawal, paymentBreakdown, posnetDeclarations, cashMovements, openingAmount,
  };
}

export function buildZReport(id: string, userId: string, generatedAt: string, sessions: Row[], allMovements: Row[]): Row {
  const { sessionCount, totalExpected, totalDeclared, differenceTotal, ...rest } = zSummaryOf(sessions, allMovements);
  return {
    id, generatedAt, generatedById: userId, totalExpected, totalDeclared, differenceTotal,
    summary: JSON.stringify({
      ...rest, sessionCount,
      sessions: sessions.map((s) => ({
        id: s.id, terminalName: s.terminalName, openedAt: s.openedAt, closedAt: s.closedAt, closingAmountCounted: s.closingAmountCounted,
        closingAmountExpected: s.closingAmountExpected, difference: s.difference, closingSummary: s.closingSummary, closingNotes: s.closingNotes,
        user: { fullName: s.userId === 'u_caja' ? 'Lucía (cajera)' : 'Administrador Demo' },
      })),
    }),
    sessionIds: sessions.map((s) => s.id),
  };
}

// ---------------------------------------------------------------------------------------------
// Guardado en el navegador
// ---------------------------------------------------------------------------------------------

export function loadDb(): DemoDb | null {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return null;
    const db = JSON.parse(raw);
    return db && db.version === 1 ? db : null;
  } catch { return null; }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
export function saveDbSoon(db: DemoDb) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveDbNow(db), 150);
}
export function saveDbNow(db: DemoDb) {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    // Sin lugar (o modo privado): se recorta la historia más vieja y se reintenta una vez
    try {
      db.sales = db.sales.slice(-400);
      db.inventoryMovements = db.inventoryMovements.slice(-300);
      localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch { /* la demo sigue en memoria: se pierde al recargar */ }
  }
}
