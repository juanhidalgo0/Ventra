/**
 * Recargos por medio de pago, con la misma regla que PaymentModal (POS de PC):
 * cada categoría puede tener un % para ciertos medios; efectivo y cuenta corriente no llevan.
 * El recargo por unidad se redondea al peso, igual que en la PC, para que el total coincida.
 */
export function applySurcharges(
  baseItems: { productId: string; quantity: number; discount: number; price?: number; categoryId?: string }[],
  products: any[],
  surcharges: { categoryId: string; paymentMethods: string[]; percentage: number }[],
  method: string,
) {
  let totalSurcharge = 0;
  const items = baseItems.map((item) => {
    if (method === 'CASH' || method === 'DEBT') return { ...item };
    const product = products.find((p) => p.id === item.productId);
    const categoryId = item.categoryId || product?.categoryId;
    if (!categoryId) return { ...item };
    const match = surcharges.find((s) => s.categoryId === categoryId && s.paymentMethods.includes(method));
    if (!match || !match.percentage) return { ...item };
    const originalPrice = item.price ?? (product ? product.salePrice : 0);
    const perUnit = Math.round(originalPrice * (match.percentage / 100));
    totalSurcharge += perUnit * item.quantity;
    return { ...item, price: originalPrice + perUnit };
  });
  return { items, totalSurcharge };
}

/** Cuenta en partes iguales: el recargo de cada categoría, según cuántos pagan con un medio que lo lleva */
export function splitSurcharges(surcharges: { categoryId: string; paymentMethods: string[]; percentage: number }[], methods: (string | null)[]) {
  const pct = (categoryId: string, m: string | null) => (!m || m === 'CASH' ? 0 : surcharges.find((s) => s.categoryId === categoryId && s.paymentMethods.includes(m))?.percentage || 0);
  return [...new Set(surcharges.map((s) => s.categoryId))].map((categoryId) => ({ categoryId, paymentMethods: ['SPLIT'], percentage: methods.length ? methods.reduce((t, m) => t + pct(categoryId, m), 0) / methods.length : 0 }));
}

/** Medios de cobro configurados en el comercio (los mismos posnets que usa la PC). */
export function getPaymentMethods() {
  let posnets: { id: string; name: string }[] = [
    { id: 'CLOVER', name: 'Clover' },
    { id: 'MERCADOPAGO', name: 'Mercado Pago' },
  ];
  try {
    const stored = localStorage.getItem('posnet_configs');
    if (stored) posnets = JSON.parse(stored);
  } catch { /* se usan los de siempre */ }
  return [{ id: 'CASH', name: 'Efectivo' }, ...posnets, { id: 'DEBT', name: 'Cuenta corriente' }];
}

export type ManualSurcharge = { mode: 'FIXED' | 'PCT'; value: number; reason: string };

/**
 * Recargo puesto a mano al cobrar (barra, servicio, envío): monto fijo o porcentaje sobre el
 * ticket. Se reparte entre los productos según lo que vale cada renglón (sin el recargo por
 * medio de pago), así cada uno queda vendido más caro y la ganancia de los reportes sale bien.
 * Lo usan la caja de la PC (PaymentModal) y la del celular.
 */
export function applyManualSurcharge<T extends { productId: string; quantity: number; discount?: number; price?: number }>(
  baseItems: T[],
  adjustedItems: T[],
  products: any[] | undefined,
  surcharge: ManualSurcharge | null,
) {
  const priceOf = (item: T) => item.price ?? (products?.find((p: any) => p.id === item.productId)?.salePrice || 0);
  // Los cargos por servicio no llevan recargo
  const lineBase = (item: T) => (item.productId === 'SERVICIO' ? 0 : Math.max(0, priceOf(item) * item.quantity - (item.discount || 0)));
  const baseSum = baseItems.reduce((s, it) => s + lineBase(it), 0);
  if (!surcharge || !(surcharge.value > 0) || baseSum <= 0) return { items: adjustedItems, manualTotal: 0 };
  let manualTotal = 0;
  const items = adjustedItems.map((item, index) => {
    const base = lineBase(baseItems[index]);
    if (base <= 0 || !item.quantity) return item;
    const lineExtra = surcharge.mode === 'PCT' ? base * surcharge.value / 100 : surcharge.value * base / baseSum;
    const perUnit = Math.round((lineExtra / item.quantity) * 100) / 100;
    manualTotal += perUnit * item.quantity;
    return { ...item, price: Math.round((priceOf(item) + perUnit) * 100) / 100 };
  });
  // Monto fijo: los centavos que se pierden al redondear por unidad los absorbe el renglón con
  // menos unidades (con uno de 1 unidad queda exacto)
  if (surcharge.mode === 'FIXED') {
    const diff = Math.round((surcharge.value - manualTotal) * 100) / 100;
    const candidates = items.map((it, i) => i).filter((i) => lineBase(baseItems[i]) > 0 && items[i].quantity > 0);
    const idx = candidates.sort((a, b) => items[a].quantity - items[b].quantity)[0];
    if (diff !== 0 && idx !== undefined) {
      // Con varias unidades el centavo no cierra ($380 en 3 = 126,67 c/u): se pasa apenas para
      // arriba y lo que sobra va como descuento del renglón, así el recargo queda justo
      const it = items[idx];
      const fix = Math.ceil((diff / it.quantity) * 100 - 1e-9) / 100;
      items[idx] = { ...it, price: Math.round((priceOf(it) + fix) * 100) / 100 };
      manualTotal += fix * it.quantity;
      const rest = Math.round((surcharge.value - manualTotal) * 100) / 100;
      if (rest < 0) {
        items[idx] = { ...items[idx], discount: Math.round(((items[idx].discount || 0) - rest) * 100) / 100 };
        manualTotal += rest;
      }
    }
  }
  return { items, manualTotal: Math.round(manualTotal * 100) / 100 };
}

/** Redondeo del total: a cuánto se redondea (para abajo o para arriba) al múltiplo elegido */
export type Rounding = { step: number; dir: 'down' | 'up' };

export const roundedTotal = (total: number, r: Rounding) =>
  (r.dir === 'down' ? Math.floor(total / r.step + 1e-9) : Math.ceil(total / r.step - 1e-9)) * r.step;

/**
 * Las opciones de redondeo para un total: las dos más cercanas para abajo y las dos para arriba,
 * a $100, $500 o $1.000. Ej. $12.380 → $12.000, $12.300, $12.400, $12.500.
 */
export function roundingOptions(total: number): (Rounding & { value: number })[] {
  if (!(total > 0)) return [];
  const all = new Map<number, Rounding & { value: number }>();
  for (const step of [100, 500, 1000]) {
    for (const dir of ['down', 'up'] as const) {
      const value = roundedTotal(total, { step, dir });
      if (value > 0 && Math.abs(value - total) >= 0.01 && !all.has(value)) all.set(value, { step, dir, value });
    }
  }
  const list = [...all.values()];
  const below = list.filter((o) => o.value < total).sort((a, b) => b.value - a.value).slice(0, 2).reverse();
  const above = list.filter((o) => o.value > total).sort((a, b) => a.value - b.value).slice(0, 2);
  return [...below, ...above];
}

/**
 * Suma (o resta) un monto al ticket repartido entre los productos según lo que vale cada renglón,
 * así cada uno queda vendido al precio real y la ganancia sale bien. Lo usa el redondeo.
 * Los centavos que se pierden los absorbe el renglón con menos unidades.
 */
export function applyTotalAdjustment<T extends { productId: string; quantity: number; discount?: number; price?: number }>(
  items: T[],
  products: any[] | undefined,
  amount: number,
) {
  const priceOf = (item: T) => item.price ?? (products?.find((p: any) => p.id === item.productId)?.salePrice || 0);
  const lineBase = (item: T) => (item.productId === 'SERVICIO' ? 0 : Math.max(0, priceOf(item) * item.quantity - (item.discount || 0)));
  const baseSum = items.reduce((s, it) => s + lineBase(it), 0);
  // Nunca más de la mitad del ticket (un redondeo no puede dejar productos regalados)
  if (!amount || baseSum <= 0 || Math.abs(amount) > baseSum / 2) return { items, adjusted: 0 };
  let adjusted = 0;
  const out = items.map((item) => {
    const base = lineBase(item);
    if (base <= 0 || !item.quantity) return item;
    const perUnit = Math.round((amount * base / baseSum / item.quantity) * 100) / 100;
    adjusted += perUnit * item.quantity;
    return { ...item, price: Math.round((priceOf(item) + perUnit) * 100) / 100 };
  });
  const idx = out.map((_, i) => i).filter((i) => lineBase(items[i]) > 0 && out[i].quantity > 0)
    .sort((a, b) => out[a].quantity - out[b].quantity)[0];
  const cents = (n: number) => Math.round(n * 100) / 100;
  let diff = cents(amount - adjusted);
  if (diff !== 0 && idx !== undefined) {
    // Con bultos (40 u.) el centavo por unidad no cierra: se pasa apenas para arriba y lo que
    // sobra va como descuento del renglón, así el total queda justo en lo redondeado
    const it = out[idx];
    const perUnit = Math.ceil((diff / it.quantity) * 100 - 1e-9) / 100;
    out[idx] = { ...it, price: cents(priceOf(it) + perUnit) };
    adjusted = cents(adjusted + perUnit * it.quantity);
    diff = cents(amount - adjusted);
    if (diff < 0) {
      out[idx] = { ...out[idx], discount: cents((out[idx].discount || 0) - diff) };
      adjusted = cents(adjusted + diff);
    }
  }
  return { items: out, adjusted: cents(adjusted) };
}

/** Lo que queda escrito en la venta: "Redondeo -$80" */
export const roundingNote = (adjusted: number, money: (n: number) => string) =>
  adjusted ? `Redondeo ${adjusted > 0 ? '+' : '-'}${money(Math.abs(adjusted))}` : undefined;

/** Lo que queda escrito en la venta y sale en el ticket: "Recargo +$40.000 · Barra evento" */
export function manualSurchargeNote(surcharge: ManualSurcharge | null, manualTotal: number, money: (n: number) => string) {
  if (!surcharge || manualTotal <= 0) return undefined;
  const how = surcharge.mode === 'PCT' ? ` (${surcharge.value}%)` : '';
  return `Recargo +${money(manualTotal)}${how}${surcharge.reason ? ` · ${surcharge.reason}` : ''}`;
}

/** Lee lo que se escribió: en pesos el punto separa miles ("40.000"); en %, punto o coma son decimales */
export function parseSurchargeValue(mode: 'FIXED' | 'PCT', raw: string) {
  const s = String(raw || '').trim();
  return Number(mode === 'FIXED' ? s.replace(/\./g, '').replace(',', '.') : s.replace(',', '.'));
}

/** Recargo a mano escrito en las notas de una venta ("Recargo +$ 40.000,00 · Barra"), o null */
export function manualSurchargeOfNotes(notes?: string | null): { amount: number; reason: string } | null {
  const line = String(notes || '').split('\n').find((l) => l.startsWith('Recargo +'));
  if (!line) return null;
  const m = line.match(/^Recargo \+\D*([\d.]+(?:,\d+)?)/);
  if (!m) return null;
  const amount = Number(m[1].replace(/\./g, '').replace(',', '.'));
  const reason = line.includes(' · ') ? line.slice(line.indexOf(' · ') + 3) : '';
  return Number.isFinite(amount) && amount > 0 ? { amount, reason } : null;
}

/** Producto interno de los cargos por servicio (barra, armado, envío): sin stock ni costo */
export const SERVICE_PRODUCT_ID = 'SERVICIO';
export type ServiceCharge = { name: string; amount: number };

/** Los cargos por servicio como renglones del ticket: van aparte de los productos y sin recargos */
export function serviceItems(services: ServiceCharge[]) {
  return services
    .filter((s) => s.amount > 0)
    .map((s) => ({ productId: SERVICE_PRODUCT_ID, productName: s.name.trim() || 'Cargo por servicio', quantity: 1, discount: 0, price: Math.round(s.amount * 100) / 100 }));
}
export const servicesTotal = (services: ServiceCharge[]) =>
  Math.round(services.reduce((t, s) => t + (s.amount > 0 ? s.amount : 0), 0) * 100) / 100;

/** El producto interno de servicio para sumarlo al ticket (al pasar un presupuesto a la caja) */
export function buildServiceProduct(price: number) {
  return { id: SERVICE_PRODUCT_ID, name: 'Cargo por servicio', barcode: null, salePrice: price, categoryId: null, unlimitedStock: true, stock: 999999 };
}
