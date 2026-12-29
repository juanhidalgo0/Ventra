/** Lo que pasa por la caja sin ser venta de mercadería: cobros de fiado y cargas virtuales */
export const NOT_SALES = ['PAGO_CTA_CTE', 'VIRTUAL_LOAD_1', 'VIRTUAL_LOAD_2'];

/**
 * Lo mismo que soldTotal y goodsPayments, para sumar en la base (ventas con alias `s`, renglones con alias `si`).
 * Si cambia una regla, va en los dos lados: test:stock compara el Dashboard con la app del dueño.
 */
const NOT_SALES_SQL = NOT_SALES.map((id) => `'${id}'`).join(', ');
export const SOLD_ITEM_SQL = `si.product_id NOT IN (${NOT_SALES_SQL})`;
export const SOLD_SALE_SQL = `EXISTS (SELECT 1 FROM sale_items sx WHERE sx.sale_id = s.id AND sx.product_id NOT IN (${NOT_SALES_SQL}))`;
export const SOLD_TOTAL_SQL = `(s.total - COALESCE((SELECT SUM(sx.total) FROM sale_items sx WHERE sx.sale_id = s.id AND sx.product_id IN (${NOT_SALES_SQL})), 0))`;
/** Egreso de caja que paga mercadería (no es un gasto: se descuenta como costo al venderla) */
export const GOODS_PAYMENT_SQL = `(COALESCE(description, '') LIKE '[Mercader%' OR COALESCE(description, '') LIKE '%PAGO PROVEEDOR%')`;

type ProfitSale = { total: number; items: { productId: string; quantity: number; total: number; product?: { costPrice: number } | null }[] };

/** Lo que vale como venta de un ticket (0 si solo es un cobro de fiado o una carga virtual) */
export function soldTotal(sale: ProfitSale): number {
  if (!sale.items.some((i) => !NOT_SALES.includes(i.productId))) return 0;
  // El total de la venta, para que cuente el descuento general del ticket
  return sale.total - sale.items.filter((i) => NOT_SALES.includes(i.productId)).reduce((s, i) => s + i.total, 0);
}

/**
 * Ganancia real: ventas − costo de lo vendido − gastos. La usan el reparto de ganancias, la app
 * del dueño y (en SQL) el Dashboard, así dan siempre lo mismo. Pagar mercadería no es un gasto: ya se descuenta como costo al
 * venderla. Cobrar un fiado no es una venta nueva: ya se contó cuando se fió.
 */
export function profitSplit(sales: ProfitSale[], movements: { amount: number; description: string | null }[]) {
  let revenue = 0;
  let cost = 0;
  let salesCount = 0;
  let noCostRevenue = 0;
  const noCostProducts = new Set<string>();
  for (const sale of sales) {
    const counted = sale.items.filter((i) => !NOT_SALES.includes(i.productId));
    if (!counted.length) continue;
    salesCount++;
    revenue += soldTotal(sale);
    for (const item of counted) {
      const unitCost = item.product?.costPrice || 0;
      cost += unitCost * item.quantity;
      if (unitCost <= 0 && item.total > 0) {
        noCostRevenue += item.total;
        noCostProducts.add(item.productId);
      }
    }
  }

  let expenses = 0;
  let goodsPayments = 0;
  for (const m of movements) {
    if (/^\[Mercader|PAGO PROVEEDOR/i.test(m.description || '')) goodsPayments += m.amount;
    else expenses += m.amount;
  }

  return { revenue, cost, expenses, goodsPayments, profit: revenue - cost - expenses, salesCount, noCostRevenue, noCostProducts: noCostProducts.size };
}
