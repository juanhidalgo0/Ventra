import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { NotifyService } from '../subscription/notify.service';
import { PrismaService } from '../../database/prisma.service';
import { EventsGateway } from '../../websockets/events.gateway';
import { FirebaseSyncService } from '../products/firebase-sync.service';
import { nextDocNumber, numberRange } from '../sync/numbering';
import { CashRegisterService } from '../cash-register/cash-register.service';
import { PRODUCT_WITHOUT_IMAGE } from '../../database/product-select';
import { FiscalService } from '../fiscal/fiscal.service';
import { consumeLotsFefo, restoreLots } from '../products/lots.util';
import { GoService } from '../go/go.service';
import { GOODS_PAYMENT_SQL, profitSplit, SOLD_ITEM_SQL } from './profit';
import { isDemoMode } from '../system/demo-visitors';
import { settleDining, counterComanda } from '../gastro/dining';
import { parseAddresses } from '../clients/client-addresses';

interface CreateSaleDto {
  sessionId: string;
  items: { productId: string; quantity: number; discount?: number; price?: number; packSize?: number }[];
  payments: { method: string; amount: number; reference?: string }[];
  notes?: string;
  clientId?: string;
  pickedUpBy?: string;
  /** A cuál de las direcciones del cliente va (cada escuela del ministerio) */
  clientAddressId?: string;
  appliedPromotions?: { promotionId: string; quantitySold: number }[];
  isAcopio?: boolean;
  /** Consumo propio del empleado logueado: ver createEmployeeConsumption */
  employeeConsumption?: boolean;
}

/**
 * Consumo de empleados, SIN CARGO: el empleado arma el ticket con su usuario y lo registra como
 * consumo propio. Queda como venta a $0 con estado INTERNAL: descuenta el stock y nada más. No
 * suma a las ventas, a la caja ni a la facturación (todo eso cuenta solo ventas COMPLETED).
 * El dueño lo activa en Configuración (store_settings.employee_consumption) y lo ve por empleado,
 * valuado al costo, en /sales/employee-consumption.
 */
export const CONSUMPTION_METHOD = 'CONSUMO';

@Injectable()
export class SalesService {
  constructor(
    private prisma: PrismaService,
    private events: EventsGateway,
    private firebaseSync: FirebaseSyncService,
    private notify: NotifyService,
    private cashRegister: CashRegisterService,
    private fiscal: FiscalService,
    private go: GoService,
  ) {}

  /** ¿El dueño activó el consumo de empleados? */
  async employeeConsumptionEnabled(): Promise<boolean> {
    type Row = { value: string };
    const rows: Row[] = await this.prisma
      .$queryRawUnsafe<Row[]>(`SELECT value FROM store_settings WHERE id = 'employee_consumption'`)
      .catch(() => [] as Row[]);
    try { return String(JSON.parse(rows[0]?.value ?? 'null')) === '1'; } catch { return false; }
  }

  /** Consumo de empleados de un mes (AAAA-MM, por defecto el actual): por empleado, valuado al costo de hoy. */
  async employeeConsumptionReport(month?: string) {
    const now = new Date();
    const [y, m] = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month).split('-').map(Number) : [now.getFullYear(), now.getMonth() + 1];
    const from = new Date(y, m - 1, 1), to = new Date(y, m, 1);
    const sales = await this.prisma.sale.findMany({
      where: { status: 'INTERNAL', createdAt: { gte: from, lt: to } },
      include: { items: { include: { product: { select: { costPrice: true } } } }, user: { select: { id: true, fullName: true, username: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    const byUser = new Map<string, any>();
    let totalCost = 0;
    for (const s of sales) {
      const key = s.userId;
      if (!byUser.has(key)) byUser.set(key, { userId: key, name: s.user?.fullName || s.user?.username || 'Usuario', username: s.user?.username || '', count: 0, units: 0, cost: 0, products: new Map(), sales: [] });
      const e = byUser.get(key);
      let saleCost = 0;
      const items = s.items.map((i) => {
        const cost = (Number(i.product?.costPrice) || 0) * i.quantity;
        saleCost += cost; e.units += i.quantity;
        const p = e.products.get(i.productName) || { name: i.productName, quantity: 0, cost: 0 };
        p.quantity += i.quantity; p.cost += cost; e.products.set(i.productName, p);
        return { name: i.productName, quantity: i.quantity, cost };
      });
      e.count += 1; e.cost += saleCost; totalCost += saleCost;
      e.sales.push({ id: s.id, saleNumber: s.saleNumber, createdAt: s.createdAt, cost: saleCost, items });
    }
    const employees = [...byUser.values()]
      .map((e) => ({ ...e, products: [...e.products.values()].sort((a: any, b: any) => b.cost - a.cost) }))
      .sort((a, b) => b.cost - a.cost);
    return { month: `${y}-${String(m).padStart(2, '0')}`, totalCost, count: sales.length, employees };
  }

  async create(userId: string, dto: CreateSaleDto) {
    // Venta hecha sin conexión: trae su id desde la caja. Si llega dos veces (reintento, o la
    // respuesta se perdió), se devuelve la que ya está en vez de registrar otra.
    const clientSaleId = typeof (dto as any).clientSaleId === 'string' && /^[\w-]{8,64}$/.test((dto as any).clientSaleId) ? (dto as any).clientSaleId as string : null;
    const findExisting = () => clientSaleId
      ? this.prisma.sale.findUnique({ where: { id: clientSaleId }, include: { items: true, payments: true, client: true, user: { select: { fullName: true, username: true } } } })
      : Promise.resolve(null);
    const already = await findExisting();
    if (already) return already;

    const session = await this.prisma.cashRegisterSession.findUnique({ where: { id: dto.sessionId } });
    // REPARTO: la cuenta fija del reparto (delivery-runs), que no se abre ni se cierra
    // Cobrada sin conexión y subida después del cierre: la plata entró en ese turno, así que la venta va
    // ahí y se recalcula su resumen (abajo). Antes se rechazaba y la venta se perdía.
    const queued = !!clientSaleId && typeof (dto as any).queuedAt === 'string' && Number.isFinite(Date.parse((dto as any).queuedAt));
    const lateForSession = queued && session?.status === 'CLOSED' && !!session.closedAt && Date.parse((dto as any).queuedAt) <= session.closedAt.getTime();
    if (!session || (session.status !== 'OPEN' && session.status !== 'REPARTO' && !lateForSession)) throw new BadRequestException('No hay una caja abierta para esta sesión');

    const consumption = !!dto.employeeConsumption;
    // Valor al costo de lo consumido (para el aviso al dueño)
    let consumedCost = 0;
    if (consumption) {
      if (!(await this.employeeConsumptionEnabled())) throw new BadRequestException('El consumo de empleados no está activado. Lo activa el dueño en Configuración.');
      if (dto.clientId || dto.isAcopio || dto.appliedPromotions?.length) throw new BadRequestException('Un consumo propio no lleva cliente, acopio ni promos');
      if (!dto.items?.length || dto.items.some((i) => !(Number(i.quantity) > 0))) throw new BadRequestException('El consumo tiene que tener productos');
    }

    if (dto.items?.some((i) => !Number.isFinite(Number(i.quantity)))) {
      throw new BadRequestException('Hay un producto con una cantidad inválida');
    }
    // Precios, descuentos y pagos: números de verdad (un texto o un NaN sumaba mal el total de la venta)
    for (const i of dto.items || []) {
      i.quantity = Number(i.quantity);
      if (i.price === null) delete i.price;
      if (i.price !== undefined && !Number.isFinite(Number(i.price))) throw new BadRequestException('Hay un producto con un precio inválido');
      if (i.price !== undefined) i.price = Number(i.price);
      if (i.discount != null && !Number.isFinite(Number(i.discount))) throw new BadRequestException('Hay un producto con un descuento inválido');
      if (i.discount != null) i.discount = Number(i.discount);
    }
    if (!consumption && (!Array.isArray(dto.payments) || dto.payments.some((p) => !p || !Number.isFinite(Number(p.amount))))) {
      throw new BadRequestException('Hay un pago con un monto inválido');
    }
    if (!consumption) dto.payments.forEach((p) => { p.amount = Number(p.amount); });

    const productsToSync: { barcode: string; newStock: number; salePrice: number }[] = [];
    // Cuánto se descontó de cada producto (para el aviso de stock mínimo)
    const sold = new Map<string, number>();

    // Pedido de GO cobrado en el mostrador (el repartidor compra como cualquier cliente)
    const goOrderId = typeof (dto as any).goOrderId === 'string' && (dto as any).goOrderId ? String((dto as any).goOrderId) : null;
    const goOrder: any = goOrderId
      ? (await this.prisma.$queryRawUnsafe<any[]>(`SELECT number FROM go_orders WHERE id = ?`, goOrderId).catch(() => [] as any[]))[0] || null
      : null;
    const goNote = goOrder ? `Pedido GO${goOrder.number ? ` #${goOrder.number}` : ''}` : '';

    let sale: any;
    try {
    sale = await this.prisma.$transaction(async (tx) => {
      let subtotal = 0;
      const saleItems: any[] = [];

      const productIds = dto.items.map((i) => i.productId);
      
      // Ensure virtual products exist in the database
      for (const id of productIds) {
        if (id === 'VIRTUAL_LOAD_1' || id === 'VIRTUAL_LOAD_2' || id === 'PAGO_CTA_CTE' || id === 'VENTA_RAPIDA' || id === 'SERVICIO') {
          const exists = await tx.product.findUnique({ where: { id }, select: { id: true, isActive: true } });
          if (exists && !exists.isActive) {
            await tx.product.update({ where: { id }, data: { isActive: true } });
          }
          if (!exists) {
            let virtualName = 'Carga Virtual 1';
            if (id === 'VIRTUAL_LOAD_2') virtualName = 'Carga Virtual 2';
            else if (id === 'PAGO_CTA_CTE') virtualName = 'PAGO CUENTA CORRIENTE';
            // Venta rápida (código "1" / F1 en el POS): precio libre, sin stock.
            // Se recrea sola si se borra la base, así el atajo nunca deja de andar.
            else if (id === 'VENTA_RAPIDA') virtualName = 'Venta Rápida';
            // Cargo por servicio (barra, armado, envío): nombre y precio los pone el cajero, sin stock ni costo
            else if (id === 'SERVICIO') virtualName = 'Cargo por servicio';

            await tx.product.create({
              data: {
                id,
                name: virtualName,
                // Sin código si otro producto ya lo usa (ej. uno creado a mano como parche)
                barcode: (await tx.product.findUnique({ where: { barcode: id }, select: { id: true } })) ? null : id,
                salePrice: 0,
                costPrice: 0,
                stock: 999999,
                unlimitedStock: true,
                isActive: true
              }
            });
          }
        }
      }

      // Sin la foto: guardada en la base pesa cientos de KB por producto y se leía en cada venta,
      // con la base bloqueada para escribir (cobrar se volvía más lento a medida que se cargaban fotos)
      const dbProducts = await tx.product.findMany({
        where: { id: { in: productIds } },
        select: PRODUCT_WITHOUT_IMAGE,
      });

      for (const item of dto.items) {
        const product = dbProducts.find((p) => p.id === item.productId);
        if (!product) throw new BadRequestException(`Producto no encontrado: ${item.productId}`);
        if (!product.isActive) throw new BadRequestException(`Producto inactivo: ${product.name}`);
        // Removed stock check to allow negative stock sales as per user request

        // Consumo de empleado: sin cargo
        const unitPrice = consumption ? 0 : item.price !== undefined ? item.price : product.salePrice;
        if (consumption) consumedCost += (Number(product.costPrice) || 0) * item.quantity;
        const itemSubtotal = unitPrice * item.quantity;
        const itemDiscount = consumption ? 0 : item.discount || 0;
        const itemTotal = itemSubtotal - itemDiscount;
        // Vendido por bulto: quantity sigue en unidades (el stock no cambia); packSize es para mostrarlo
        const packSize = Number(item.packSize) > 1 ? Math.round(Number(item.packSize)) : null;
        saleItems.push({ productId: product.id, productName: (item as any).productName || product.name, unitPrice, quantity: item.quantity, subtotal: itemSubtotal, discount: itemDiscount, total: itemTotal, packSize });
        subtotal += itemTotal;

        // Deduct stock for product (or kit components if product.isKit)
        if (product.isKit) {
          const kitComponents = await tx.productKitItem.findMany({
            where: { parentProductId: product.id },
            include: { childProduct: { select: PRODUCT_WITHOUT_IMAGE } }
          });
          for (const kitComp of kitComponents) {
            const childQty = kitComp.quantity * item.quantity;
            if (!kitComp.childProduct.unlimitedStock) {
              const { stock: childNewStock } = await tx.product.update({
                where: { id: kitComp.childProductId },
                data: { stock: { decrement: childQty } },
                select: { stock: true },
              });
              const childStockBefore = childNewStock + childQty;
              sold.set(kitComp.childProductId, (sold.get(kitComp.childProductId) || 0) + childQty);
              if (kitComp.childProduct.trackExpiry) {
                if (childQty > 0) await consumeLotsFefo(tx, kitComp.childProductId, childQty);
                else await restoreLots(tx, kitComp.childProductId, -childQty);
              }
              const isItemReturn = item.quantity < 0;
              await tx.inventoryMovement.create({
                data: {
                  productId: kitComp.childProductId,
                  userId,
                  type: isItemReturn ? 'RETURN' : 'SALE',
                  quantity: -childQty,
                  stockBefore: childStockBefore,
                  stockAfter: childNewStock,
                  reference: consumption ? `Consumo de empleado (kit: ${product.name})` : isItemReturn ? `Devolución Kit: ${product.name}` : `Despiece Kit: ${product.name}`
                }
              });
              productsToSync.push({
                barcode: kitComp.childProduct.barcode || kitComp.childProduct.id,
                newStock: childNewStock,
                salePrice: kitComp.childProduct.salePrice
              });
            }
          }
        } else if (!product.unlimitedStock) {
          const { stock: newStock } = await tx.product.update({ where: { id: product.id }, data: { stock: { decrement: item.quantity } }, select: { stock: true } });
          const stockBefore = newStock + item.quantity;
          sold.set(product.id, (sold.get(product.id) || 0) + item.quantity);
          if (product.trackExpiry) {
            if (item.quantity > 0) await consumeLotsFefo(tx, product.id, item.quantity);
            else await restoreLots(tx, product.id, -item.quantity);
          }

          const isItemReturn = item.quantity < 0;
          await tx.inventoryMovement.create({ 
            data: { 
              productId: product.id, 
              userId, 
              type: isItemReturn ? 'RETURN' : 'SALE', 
              quantity: -item.quantity, 
              stockBefore, 
              stockAfter: newStock, 
              reference: consumption ? 'Consumo de empleado' : isItemReturn ? 'Devolución en Venta POS' : 'Venta POS' 
            } 
          });

          productsToSync.push({
            barcode: product.barcode || product.id,
            newStock,
            salePrice: product.salePrice,
          });
        }
      }

      // El consumo no se cobra: un solo "pago" interno de $0 que no toca la caja
      const payments: { method: string; amount: number; reference?: string }[] = consumption ? [{ method: CONSUMPTION_METHOD, amount: 0 }] : dto.payments;
      if (!consumption && payments.some((p) => p.method === CONSUMPTION_METHOD)) throw new BadRequestException('Forma de pago inválida');
      const totalPayments = payments.reduce((sum, p) => sum + p.amount, 0);
      if (Math.abs(totalPayments - subtotal) > 0.01) throw new BadRequestException(`El total de pagos (${totalPayments}) no coincide con el total de la venta (${subtotal})`);

      const paymentMethodSummary = payments.length === 1 ? payments[0].method : 'MIXED';
      // Cada caja numera en su propio rango (ver sync/numbering). La venta de un pedido de
      // preventa lleva el número del pedido: pedido, remito y venta son el mismo N°.
      let saleNumber = 0;
      const fromOrder = typeof (dto as any).orderId === 'string' && (dto as any).orderId
        ? await (tx as any).preOrder.findUnique({ where: { id: (dto as any).orderId }, select: { orderNumber: true, status: true } })
        : null;
      // Un pedido de preventa se cobra una sola vez: en el mostrador o en el reparto
      const orderTaken = !!fromOrder && fromOrder.status !== 'PENDING';
      if (orderTaken && !queued) {
        throw new ConflictException(fromOrder.status === 'CANCELLED'
          ? `El pedido N° ${fromOrder.orderNumber} está anulado. Vaciá el ticket y, si se lo lleva igual, cargalo como una venta nueva.`
          : `El pedido N° ${fromOrder.orderNumber} ya se cobró o salió a reparto. Vaciá el ticket y revisalo en Pedidos.`);
      }
      // Cobrado sin conexión: la plata ya entró, la venta se guarda igual y queda avisado para revisarla
      const orderNote = orderTaken ? `REVISAR: el pedido N° ${fromOrder.orderNumber} ya estaba ${fromOrder.status === 'CANCELLED' ? 'anulado' : 'cobrado'}` : '';
      if (fromOrder?.orderNumber && !(await tx.sale.findUnique({ where: { saleNumber: fromOrder.orderNumber }, select: { id: true } }))) {
        saleNumber = fromOrder.orderNumber;
      } else {
        saleNumber = await nextDocNumber(tx);
      }

      // La escuela (o sucursal) del cliente a la que fue: se copia, así la factura la imprime aunque después cambie
      let clientAddress: string | null = null;
      if (dto.clientId && dto.clientAddressId) {
        const c = await tx.client.findUnique({ where: { id: dto.clientId }, select: { addresses: true } });
        const a = parseAddresses(c?.addresses).find((x) => x.id === String(dto.clientAddressId));
        if (a) clientAddress = JSON.stringify(a);
      }

      const newSale = await tx.sale.create({
        data: {
          ...(clientSaleId ? { id: clientSaleId } : {}),
          saleNumber, userId, sessionId: dto.sessionId, subtotal, total: subtotal, paymentMethodSummary,
          notes: consumption ? 'Consumo de empleado (sin cargo)' : ([dto.notes, goNote, orderNote].filter(Boolean).join(' · ') || undefined),
          ...(consumption ? { status: 'INTERNAL' } : {}),
          clientId: dto.clientId, pickedUpBy: dto.pickedUpBy || null, clientAddress,
          isAcopio: dto.isAcopio ? true : false,
          acopioStatus: dto.isAcopio ? 'PENDING' : 'NONE',
          items: { create: saleItems },
          payments: { create: payments.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference })) },
        },
        include: { items: true, payments: true, client: true, user: { select: { fullName: true, username: true } } },
      });

      // Handle Credit Account (DEBT)
      const debtAmount = payments.filter(p => p.method === 'DEBT').reduce((sum, p) => sum + p.amount, 0);
      if (debtAmount !== 0) {
        if (!dto.clientId) throw new BadRequestException('Se requiere un cliente para ventas a crédito o saldos a favor');
        const client = await tx.client.findUnique({ where: { id: dto.clientId } });
        if (!client) throw new BadRequestException('Cliente no encontrado');

        const balanceBefore = client.balance;
        const balanceAfter = balanceBefore + debtAmount;

        await tx.accountMovement.create({
          data: {
            clientId: dto.clientId,
            saleId: newSale.id,
            userId,
            type: 'DEBT',
            amount: debtAmount,
            balanceBefore,
            balanceAfter,
            description: dto.pickedUpBy ? `Venta #${saleNumber} (Retiró: ${dto.pickedUpBy})` : `Venta #${saleNumber}`,
            pickedUpBy: dto.pickedUpBy || null,
          },
        });

        await tx.client.update({ where: { id: dto.clientId }, data: { balance: balanceAfter } });
      }

      // Process applied promotions to increment soldStock and check limits
      if (dto.appliedPromotions && dto.appliedPromotions.length > 0) {
        for (const ap of dto.appliedPromotions) {
          const promoId = ap.promotionId || (ap as any).id;
          if (!promoId) continue;
          const promo = await tx.promotion.findUnique({ where: { id: promoId } });
          if (promo) {
            const newSoldStock = promo.soldStock + ap.quantitySold;
            const updates: any = { soldStock: newSoldStock };
            if (promo.limitType === 'STOCK' && promo.limitStock !== null && newSoldStock >= promo.limitStock) {
              updates.isActive = false;
            }
            await tx.promotion.update({
              where: { id: promo.id },
              data: updates
            });
          }
        }
      }

      // Salón: lo cobrado de la mesa (si ya lo había cobrado otra caja, la venta no se hace)
      if ((dto as any).dining && !consumption) await settleDining(tx, (dto as any).dining, !!(dto as any).queuedAt);

      // Pedido de preventa cobrado en la caja: queda como venta (una sola vez)
      // Si estaba en un reparto que se arma, sale de ahí: ya se cobró en el mostrador
      const orderId = (dto as any).orderId;
      if (typeof orderId === 'string' && orderId) {
        // Si su número ya estaba usado, el pedido toma el de la venta: siempre un solo número
        await (tx as any).preOrder.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'BILLED', saleId: newSale.id, orderNumber: newSale.saleNumber, ...((dto as any).fromRun ? {} : { runId: null, stopOrder: null }) } });
      }

      // Venta de un presupuesto cargado al carrito: queda aceptado (si seguía pendiente o vencido)
      const quoteId = (dto as any).quoteId;
      if (typeof quoteId === 'string' && quoteId) {
        await (tx as any).quote.updateMany({ where: { id: quoteId, status: { in: ['PENDING', 'EXPIRED'] } }, data: { status: 'CONVERTED' } });
      }

      await tx.auditLog.create({ data: { userId, entityType: 'SALE', entityId: newSale.id, action: 'CREATE', newValues: JSON.stringify({ saleNumber: newSale.saleNumber, total: newSale.total, paymentMethodSummary, itemCount: saleItems.length }) } });

      this.events.emitSaleCreated(newSale);
      this.events.emitStockUpdated(saleItems.map((i) => ({ productId: i.productId, newStock: 0 })));

      return newSale;
    });
    } catch (err: any) {
      // Dos envíos de la misma venta a la vez: el segundo choca con el id y no descuenta nada
      if (clientSaleId && err?.code === 'P2002') {
        const existing = await findExisting();
        if (existing) return existing;
      }
      throw err;
    }

    if (lateForSession) {
      await this.cashRegister.recalculateSessionSummary(dto.sessionId).catch((err) => {
        console.error(`[Sales] No se pudo recalcular el cierre ${dto.sessionId} con la venta sin conexión #${sale.saleNumber}:`, err);
      });
      this.events.emitCashUpdated({ action: 'SALE_LATE', sessionId: dto.sessionId });
    }

    if ((dto as any).dining) this.events.emitGastro({ kind: 'order' });
    // Venta de mostrador de un local de comidas: la comanda sale sola a la cocina
    if ((dto as any).comanda && !consumption) {
      await counterComanda(this.prisma, (dto as any).comanda, sale)
        .then((n) => { if (n) this.events.emitGastro({ kind: 'kitchen' }); })
        .catch((err) => console.error('[Comanda] no se pudo crear', err));
    }

    // GO en "Lo que se vende": lo que se vendió y no estaba en la tienda se publica en unos segundos
    if (!consumption) this.go?.onSale().catch(() => { /* la venta ya está hecha */ });

    // El pedido de GO queda cobrado con esta venta (una sola vez) y las otras cajas lo sacan de la lista
    if (goOrder && !consumption) {
      await this.prisma.$executeRawUnsafe(`UPDATE go_orders SET sale_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND sale_id IS NULL`, sale.id, goOrderId)
        .then(() => { try { this.events.server?.emit('go:order', { type: 'charged', id: goOrderId, number: goOrder.number }); } catch { /* sin pantallas */ } })
        .catch(() => { /* la venta ya está hecha */ });
    }

    // Sync to Firestore outside transaction to avoid blocking SQLite writer lock
    for (const p of productsToSync) {
      this.firebaseSync.syncProductToFirestore(p.barcode, p.newStock, p.salePrice).catch(err => {
        console.error(`Error syncing product ${p.barcode} to Firestore after sale:`, err);
      });
    }

    // Aviso al dueño si algún producto llegó a su stock mínimo con esta venta
    const soldIds = [...sold.keys()].filter((id) => (sold.get(id) || 0) > 0);
    if (soldIds.length) {
      this.prisma.product.findMany({ where: { id: { in: soldIds } }, select: { id: true, name: true, stock: true, minStock: true, unlimitedStock: true } })
        .then((ps) => this.notify.checkLowStock(ps, sold))
        .catch(() => { /* el aviso no puede frenar la venta */ });
    }

    if (consumption) {
      // Aviso al dueño: quién consumió qué. No se factura ni entra a la caja.
      this.notify.enqueue('employeeConsumption', {
        user: sale.user?.fullName || sale.user?.username || 'Un empleado',
        total: Math.round(consumedCost), saleId: sale.id, count: sale.items.length,
        items: sale.items.slice(0, 6).map((i) => `${i.quantity} ${i.productName}`),
      });
      return sale;
    }

    // Con factura automática la venta entra a la cola de comprobantes (no la frena: ARCA va aparte)
    this.fiscal.onSaleCreated(sale.id);

    return sale;
  }

  async findAll(params?: { sessionId?: string; userId?: string; from?: string; to?: string; paymentMethod?: string; limit?: number; search?: string; withCost?: string | boolean; clientId?: string; locality?: string }) {
    const where: any = {};
    // Historial: las ventas de un cliente, o de los clientes de una localidad (reparto)
    if (params?.clientId) where.clientId = params.clientId;
    else if (params?.locality) where.client = { locality: params.locality };
    if (params?.sessionId) where.sessionId = params.sessionId;
    if (params?.userId) where.userId = params.userId;
    if (params?.paymentMethod) where.paymentMethodSummary = params.paymentMethod;
    if (params?.from || params?.to) {
      where.createdAt = {};
      if (params.from) where.createdAt.gte = new Date(params.from);
      if (params.to) where.createdAt.lte = new Date(params.to);
    }
    if (params?.search) {
      const searchVal = params.search.trim().toLowerCase();
      if (/^\d+$/.test(searchVal)) {
        where.saleNumber = parseInt(searchVal);
      } else {
        // Por producto o por el nombre del cliente (para reimprimirle el ticket a alguien que lo perdió)
        where.OR = [
          { items: { some: { productName: { contains: searchVal } } } },
          { client: { name: { contains: params.search.trim() } } },
        ];
      }
    }
    try {
      const includeCost = params?.withCost === true || params?.withCost === 'true';
      const queryOptions: any = {
        where,
        include: {
          items: includeCost ? {
            include: {
              product: {
                select: {
                  costPrice: true
                }
              }
            }
          } : true,
          payments: true,
          user: { select: { fullName: true, username: true } },
          client: { select: { id: true, name: true, dni: true, cuit: true, ivaCondition: true, phone: true, address: true, locality: true } },
        },
        orderBy: { createdAt: 'desc' },
      };

      if (params?.limit && !isNaN(params.limit)) {
        queryOptions.take = params.limit;
      } else if (!params?.from && !params?.to) {
        queryOptions.take = 100;
      } else {
        // Safe upper bound for date ranges (prevents Node.js OOM if kiosk has 10,000+ sales)
        queryOptions.take = 2500;
      }

      return await this.prisma.sale.findMany(queryOptions);
    } catch (err) {
      console.error('Error in findAll sales:', err);
      return [];
    }
  }

  async nextNumberInfo() {
    const range = await numberRange(this.prisma as any);
    return { index: range.index, from: range.from, next: await nextDocNumber(this.prisma as any) };
  }

  async findById(id: string) {
    const sale = await this.prisma.sale.findUnique({
      where: { id },
      include: { items: { include: { product: { select: { barcode: true, imageUrl: true } } } }, payments: true, user: { select: { fullName: true, username: true } }, session: { select: { terminalName: true } } },
    });
    if (!sale) throw new NotFoundException('Venta no encontrada');
    return sale;
  }

  async cancel(id: string, userId: string) {
    const sale = await this.prisma.sale.findUnique({ where: { id }, include: { items: true, payments: true } });
    if (!sale) throw new NotFoundException('Venta no encontrada');
    if (sale.status !== 'COMPLETED' && sale.status !== 'INTERNAL') throw new BadRequestException('Solo se pueden cancelar ventas completadas');

    // El Cierre Z es el cierre definitivo del día: si la venta ya entró en uno, anularla
    // dejaría el Z con números que no coinciden con la caja.
    const session = await this.prisma.cashRegisterSession.findUnique({ where: { id: sale.sessionId }, select: { status: true, zReportId: true } });
    if (session?.zReportId) {
      throw new BadRequestException('Esta venta es de un turno que ya entró en un Cierre Z: no se puede anular.');
    }

    const productsToSync: { barcode: string; newStock: number; salePrice: number }[] = [];

    const updatedSale = await this.prisma.$transaction(async (tx) => {
      // 0. Se marca anulada primero y solo si sigue como estaba: dos anulaciones a la vez (doble
      //    clic, dos cajas) devolvían el stock y revertían la cuenta corriente dos veces.
      const claimed = await tx.sale.updateMany({ where: { id, status: sale.status }, data: { status: 'CANCELLED' } });
      if (claimed.count !== 1) throw new BadRequestException('Esta venta ya fue anulada.');

      // 1. Devolver al stock exactamente lo que descontó la venta: un kit devuelve sus
      //    componentes (no el kit), un producto con stock ilimitado no se toca y uno borrado se saltea.
      const toRestore = new Map<string, number>();
      for (const item of sale.items) {
        const product = await tx.product.findUnique({ where: { id: item.productId }, select: { isKit: true, unlimitedStock: true } });
        if (!product) continue; // producto borrado del todo: no hay stock que devolver
        if (product.isKit) {
          const comps = await tx.productKitItem.findMany({ where: { parentProductId: item.productId }, include: { childProduct: { select: { unlimitedStock: true } } } });
          for (const c of comps) {
            if (!c.childProduct || c.childProduct.unlimitedStock) continue;
            toRestore.set(c.childProductId, (toRestore.get(c.childProductId) || 0) + c.quantity * item.quantity);
          }
        } else if (!product.unlimitedStock) {
          toRestore.set(item.productId, (toRestore.get(item.productId) || 0) + item.quantity);
        }
      }
      for (const [productId, qty] of toRestore) {
        if (!qty) continue;
        const restored = await tx.product.update({ where: { id: productId }, data: { stock: { increment: qty } }, select: { stock: true, barcode: true, id: true, salePrice: true, trackExpiry: true } });
        if (restored.trackExpiry) {
          if (qty > 0) await restoreLots(tx, productId, qty);
          else await consumeLotsFefo(tx, productId, -qty);
        }
        await tx.inventoryMovement.create({ data: { productId, userId, type: 'RETURN', quantity: qty, stockBefore: restored.stock - qty, stockAfter: restored.stock, reference: `Cancelación venta #${sale.saleNumber}` } });
        productsToSync.push({ barcode: restored.barcode || restored.id, newStock: restored.stock, salePrice: restored.salePrice });
      }

      // 2. Revertir la cuenta corriente: lo que se fió (DEBT positivo) y también el saldo a favor
      //    que dejó la venta (DEBT negativo, ej. una devolución acreditada), que antes quedaba.
      const debtAmount = sale.payments.filter(p => p.method === 'DEBT').reduce((sum, p) => sum + p.amount, 0);
      if (debtAmount !== 0 && sale.clientId) {
        const client = await tx.client.findUnique({ where: { id: sale.clientId } });
        if (client) {
          const balanceBefore = client.balance;
          const balanceAfter = balanceBefore - debtAmount;

          await tx.accountMovement.create({
            data: {
              clientId: sale.clientId,
              saleId: sale.id,
              userId,
              // PAYMENT revierte una deuda; DEBT vuelve a cobrar un saldo a favor
              type: debtAmount > 0 ? 'PAYMENT' : 'DEBT',
              amount: Math.abs(debtAmount),
              balanceBefore,
              balanceAfter,
              description: `Cancelación Venta #${sale.saleNumber}`,
            },
          });

          await tx.client.update({
            where: { id: sale.clientId },
            data: { balance: balanceAfter },
          });
        }
      }

      const updated = await tx.sale.update({ where: { id }, data: { status: 'CANCELLED' }, include: { items: true, payments: true } });
      await tx.auditLog.create({ data: { userId, entityType: 'SALE', entityId: sale.id, action: 'CANCEL', oldValues: JSON.stringify({ status: sale.status }), newValues: JSON.stringify({ status: 'CANCELLED' }) } });
      return updated;
    });

    this.events.emitStockUpdated([]);

    // La venta sale de la caja. Con la caja abierta ya no cuenta (los totales solo suman
    // ventas COMPLETED); si el turno ya se cerró (Cierre X), se recalcula su resumen:
    // ventas, efectivo esperado y diferencia, sin la venta anulada.
    if (session?.status === 'CLOSED') {
      await this.cashRegister.recalculateSessionSummary(sale.sessionId).catch((err) => {
        console.error(`[Sales] No se pudo recalcular el cierre ${sale.sessionId} tras anular la venta #${sale.saleNumber}:`, err);
      });
    }
    this.events.emitCashUpdated({ action: 'SALE_CANCEL', sessionId: sale.sessionId });

    // Si estaba facturada, la anulación fiscal es la nota de crédito: sale sola por la cola
    this.fiscal.onSaleCancelled(sale.id, userId);

    // Aviso al dueño de anulaciones grandes (el umbral evita avisar por errores de tipeo chicos)
    if (Math.abs(sale.total) >= 20000) {
      this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true, username: true } })
        .then((u) => this.notify.enqueue('saleCancel', { saleId: sale.id, saleNumber: sale.saleNumber, total: sale.total, user: u?.fullName || u?.username }))
        .catch(() => {});
    }

    // Sync to Firestore outside transaction
    for (const p of productsToSync) {
      this.firebaseSync.syncProductToFirestore(p.barcode, p.newStock, p.salePrice).catch(err => {
        console.error(`Error syncing product ${p.barcode} to Firestore after cancel:`, err);
      });
    }

    return updatedSale;
  }

  async getVirtualMetrics(from?: string, to?: string) {
    const where: any = {
      status: 'COMPLETED',
      items: {
        some: {
          OR: [
            { productId: 'VIRTUAL_LOAD_1' },
            { productId: 'VIRTUAL_LOAD_2' },
            { product: { barcode: { in: ['VIRTUAL1', 'VIRTUAL2'] } } }
          ]
        }
      }
    };
    
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) where.createdAt.lte = new Date(to);
    }
    
    const sales = await this.prisma.sale.findMany({
      where,
      include: {
        items: {
          include: { product: { select: PRODUCT_WITHOUT_IMAGE } }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    
    let totalVirtual1 = 0;
    let totalVirtual2 = 0;
    const itemsList: any[] = [];
    
    for (const sale of sales) {
      for (const item of sale.items) {
        if (item.productId === 'VIRTUAL_LOAD_1' || item.product?.barcode === 'VIRTUAL1') {
          const amt = item.total;
          totalVirtual1 += amt;
          itemsList.push({
            id: sale.id,
            createdAt: sale.createdAt,
            type: 'Carga Virtual 1',
            amount: amt,
            quantity: item.quantity
          });
        } else if (item.productId === 'VIRTUAL_LOAD_2' || item.product?.barcode === 'VIRTUAL2') {
          const amt = item.total;
          totalVirtual2 += amt;
          itemsList.push({
            id: sale.id,
            createdAt: sale.createdAt,
            type: 'Carga Virtual 2',
            amount: amt,
            quantity: item.quantity
          });
        }
      }
    }
    
    return {
      totalVirtual1,
      totalVirtual2,
      totalVirtualAmount: totalVirtual1 + totalVirtual2,
      items: itemsList,
      salesCount: sales.length
    };
  }

  // Totales del Historial de Caja calculados sobre TODAS las ventas del período
  // (la lista de la pantalla viene recortada, así que no sirve para sumar).
  async getHistorySummary(from?: string, to?: string) {
    const createdAt: any = {};
    if (from) createdAt.gte = new Date(from);
    if (to) createdAt.lte = new Date(to);
    const period: any = from || to ? { createdAt } : {};
    const completed = { ...period, status: 'COMPLETED' };

    const [totals, cancelledCount, bySummary, byMethod, costItems] = await Promise.all([
      this.prisma.sale.aggregate({ where: completed, _sum: { total: true }, _count: { _all: true } }),
      this.prisma.sale.count({ where: { ...period, status: 'CANCELLED' } }),
      this.prisma.sale.groupBy({ by: ['paymentMethodSummary'], where: completed, _sum: { total: true }, _count: { _all: true } }),
      this.prisma.payment.groupBy({ by: ['method'], where: { sale: completed }, _sum: { amount: true } }),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COALESCE(SUM(si.quantity * COALESCE(p.cost_price, 0)), 0) AS cost
        FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN products p ON p.id = si.product_id
        WHERE s.status = 'COMPLETED' ${from ? 'AND s.created_at >= ?' : ''} ${to ? 'AND s.created_at <= ?' : ''}`,
        ...[from && createdAt.gte, to && createdAt.lte].filter(Boolean)),
    ]);

    const totalCost = Number(costItems[0]?.cost || 0);

    const payments: Record<string, number> = {};
    for (const p of byMethod) payments[p.method] = p._sum.amount || 0;

    const salesByMethod: Record<string, { count: number; total: number }> = {};
    for (const s of bySummary) salesByMethod[s.paymentMethodSummary] = { count: s._count._all, total: s._sum.total || 0 };

    return {
      completedCount: totals._count._all,
      cancelledCount,
      totalSold: totals._sum.total || 0,
      totalCost,
      payments,
      salesByMethod,
    };
  }

  /**
   * Reportes del mes calculados en la base, sobre TODAS las ventas del período (antes la
   * pantalla bajaba hasta 2500 ventas con sus ítems y sumaba ahí). `tzOffset` son los
   * minutos de getTimezoneOffset() del navegador: los días se cuentan en su hora local.
   */
  async getReport(type: string, from: string, to: string, tzOffset = 0) {
    const num = (v: any) => Number(v || 0);
    const range = [new Date(from), new Date(to)];
    const completedIn = `s.status = 'COMPLETED' AND s.created_at >= ? AND s.created_at <= ?`;
    const itemsJoin = `FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN products p ON p.id = si.product_id`;
    const itemCost = `si.quantity * COALESCE(p.cost_price, 0)`;

    if (type === 'rentabilidad') {
      const localDay = `CAST(strftime('%d', s.created_at / 1000 - ${Math.trunc(Number(tzOffset) || 0) * 60}, 'unixepoch') AS INTEGER)`;
      const [totals, products, daySales, dayItems] = await Promise.all([
        this.prisma.$queryRawUnsafe<any[]>(`
          SELECT (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE ${completedIn}) AS sales,
                 (SELECT COALESCE(SUM(${itemCost}), 0) ${itemsJoin} WHERE ${completedIn}) AS cost`, ...range, ...range),
        this.prisma.$queryRawUnsafe<any[]>(`
          SELECT MAX(si.product_name) AS name, SUM(si.quantity) AS qty, SUM(si.total) AS revenue, SUM(${itemCost}) AS cost
          ${itemsJoin} WHERE ${completedIn} GROUP BY si.product_id ORDER BY SUM(si.total) - SUM(${itemCost}) DESC LIMIT 10`, ...range),
        this.prisma.$queryRawUnsafe<any[]>(`SELECT ${localDay} AS day, SUM(s.total) AS revenue FROM sales s WHERE ${completedIn} GROUP BY 1`, ...range),
        this.prisma.$queryRawUnsafe<any[]>(`
          SELECT ${localDay} AS day, SUM(${itemCost}) AS cost, SUM(si.total - ${itemCost}) AS profit
          ${itemsJoin} WHERE ${completedIn} GROUP BY 1`, ...range),
      ]);
      const totalSales = num(totals[0]?.sales);
      const totalCost = num(totals[0]?.cost);
      const byDay = new Map<number, { day: number; revenue: number; cost: number; profit: number }>();
      const dayRow = (d: any) => {
        const day = num(d);
        if (!byDay.has(day)) byDay.set(day, { day, revenue: 0, cost: 0, profit: 0 });
        return byDay.get(day)!;
      };
      for (const r of daySales) dayRow(r.day).revenue = num(r.revenue);
      for (const r of dayItems) Object.assign(dayRow(r.day), { cost: num(r.cost), profit: num(r.profit) });
      return {
        totalSales,
        totalCost,
        netProfit: totalSales - totalCost,
        margin: totalSales > 0 ? ((totalSales - totalCost) / totalSales) * 100 : 0,
        topProfitable: products.map((r) => ({
          name: r.name, qty: num(r.qty), revenue: num(r.revenue), cost: num(r.cost), profit: num(r.revenue) - num(r.cost),
        })),
        daily: [...byDay.values()],
      };
    }

    if (type === 'rentabilidad_categoria') {
      const rows = await this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COALESCE(c.name, 'Otro') AS name, COALESCE(MAX(c.color), '#64748b') AS color,
               SUM(si.total) AS sales, SUM(${itemCost}) AS cost
        ${itemsJoin} LEFT JOIN categories c ON c.id = p.category_id
        WHERE ${completedIn} GROUP BY 1`, ...range);
      return rows.map((r) => ({ name: r.name, color: r.color, sales: num(r.sales), cost: num(r.cost), profit: num(r.sales) - num(r.cost) }));
    }

    if (type === 'rotacion_inventario') {
      const rows = await this.prisma.$queryRawUnsafe<any[]>(`
        SELECT si.product_id AS id, MAX(si.product_name) AS name, SUM(si.quantity) AS qty, SUM(si.total) AS revenue
        FROM sale_items si JOIN sales s ON s.id = si.sale_id
        WHERE ${completedIn} GROUP BY si.product_id ORDER BY revenue DESC`, ...range);
      const cumulativeSales = rows.reduce((sum, r) => sum + num(r.revenue), 0);
      let runningTotal = 0;
      return rows.map((r) => {
        runningTotal += num(r.revenue);
        const ratio = cumulativeSales > 0 ? runningTotal / cumulativeSales : 0;
        return { id: r.id, name: r.name, qty: num(r.qty), revenue: num(r.revenue), classification: ratio <= 0.8 ? 'A' : ratio <= 0.95 ? 'B' : 'C' };
      });
    }

    if (type === 'devoluciones') {
      const sales = await this.prisma.sale.findMany({
        where: {
          createdAt: { gte: range[0], lte: range[1] },
          OR: [{ status: 'CANCELLED' }, { status: 'COMPLETED', items: { some: { quantity: { lt: 0 } } } }],
        },
        include: { items: true, user: { select: { fullName: true, username: true } } },
        orderBy: { createdAt: 'desc' },
      });
      const totalRefunded = sales.reduce((sum, s) => sum + (s.status === 'CANCELLED'
        ? s.total || 0
        : s.items.filter((i) => i.quantity < 0).reduce((isum, i) => isum + Math.abs(i.total), 0)), 0);
      return { list: sales, totalRefunded };
    }

    if (type === 'valorizacion') {
      const [r] = await this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COALESCE(SUM(cost_price * stock), 0) AS cost, COALESCE(SUM(sale_price * stock), 0) AS sale, COALESCE(SUM(stock), 0) AS items
        FROM products WHERE is_active = 1 AND id NOT IN ('VENTA_RAPIDA', 'SERVICIO') AND stock > 0`);
      const totalCost = num(r?.cost), totalSale = num(r?.sale);
      return {
        totalCost,
        totalSale,
        potentialProfit: totalSale - totalCost,
        margin: totalSale > 0 ? ((totalSale - totalCost) / totalSale) * 100 : 0,
        itemCount: num(r?.items),
      };
    }

    throw new BadRequestException('Reporte desconocido');
  }

  /**
   * Ventas por proveedor: unidades vendidas de cada producto en el período y el stock de ahora, para armar
   * el pedido. El proveedor es el del producto o, si no tiene, el de su última compra (igual que en la
   * reposición sugerida). Un combo o pack suma las unidades de sus componentes, que son las que salen de stock.
   */
  async getSupplierSales(from: string, to: string, supplierId?: string) {
    const start = new Date(from), end = new Date(to);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new BadRequestException('Fechas inválidas');
    const num = (v: any) => Number(v || 0);
    const round = (n: number) => Math.round(n * 1000) / 1000;
    const owner = `COALESCE(p.supplier_id, (
      SELECT pu.supplier_id FROM purchase_items pi JOIN purchases pu ON pu.id = pi.purchase_id
      WHERE pi.product_id = p.id AND pu.status = 'COMPLETED' ORDER BY pu.created_at DESC LIMIT 1))`;
    const own = `p.is_active = 1 AND p.is_kit = 0 AND ${SOLD_ITEM_SQL.replace('si.product_id', 'p.id')} AND p.id NOT IN ('VENTA_RAPIDA', 'SERVICIO')`;
    const suppliers = await this.prisma.$queryRawUnsafe<any[]>(`
      SELECT s.id AS id, s.name AS name, COUNT(*) AS products
      FROM (SELECT ${owner} AS supplier_id FROM products p WHERE ${own}) x JOIN suppliers s ON s.id = x.supplier_id
      GROUP BY s.id ORDER BY s.name COLLATE NOCASE`);
    const list = suppliers.map((s) => ({ id: s.id, name: s.name, products: num(s.products) }));
    if (!supplierId) return { suppliers: list, rows: [] };

    const [products, direct, inKits] = await Promise.all([
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT p.id AS id, p.name AS name, p.barcode AS barcode, p.sku AS sku, p.unit AS unit, p.stock AS stock, p.min_stock AS minStock, p.unlimited_stock AS unlimited
        FROM products p WHERE ${own} AND ${owner} = ?`, supplierId),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT si.product_id AS id, SUM(si.quantity) AS qty FROM sale_items si JOIN sales s ON s.id = si.sale_id
        WHERE s.status = 'COMPLETED' AND s.created_at >= ? AND s.created_at <= ? GROUP BY 1`, start, end),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT k.child_product_id AS id, SUM(si.quantity * k.quantity) AS qty
        FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products kp ON kp.id = si.product_id AND kp.is_kit = 1
        JOIN product_kit_items k ON k.parent_product_id = kp.id
        WHERE s.status = 'COMPLETED' AND s.created_at >= ? AND s.created_at <= ? GROUP BY 1`, start, end),
    ]);
    const sold = new Map<string, number>();
    for (const r of [...direct, ...inKits]) sold.set(r.id, (sold.get(r.id) || 0) + num(r.qty));
    const days = Math.max(1, Math.ceil((Math.min(end.getTime(), Date.now()) - start.getTime()) / 864e5));
    const rows = products.map((p) => {
      const qty = round(sold.get(p.id) || 0);
      const stock = p.unlimited ? null : round(num(p.stock));
      return {
        id: p.id, name: p.name, code: p.barcode || p.sku || '', unit: p.unit, sold: qty, stock, minStock: num(p.minStock),
        daysLeft: stock !== null && qty > 0 ? Math.floor((Math.max(0, stock) * days) / qty) : null,
      };
    });
    rows.sort((a, b) => b.sold - a.sold || String(a.name).localeCompare(String(b.name), 'es'));
    return { suppliers: list, rows };
  }

  /**
   * Logros del negocio: ventas totales, desde cuándo vende con Ventra, cómo le fue ayer contra su
   * mejor día y el mes pasado contra su mejor mes. El navegador manda los límites en su hora local.
   */
  async getMilestones(q: { today: string; yesterday: string; thisMonth: string; lastMonth: string; tzOffset?: number }) {
    const num = (v: any) => Number(v || 0);
    const d = (s: string) => { const x = new Date(s); if (Number.isNaN(x.getTime())) throw new BadRequestException('Fechas inválidas'); return x; };
    const today = d(q.today), yesterday = d(q.yesterday), thisMonth = d(q.thisMonth), lastMonth = d(q.lastMonth);
    const tzMs = Math.trunc(Number(q.tzOffset) || 0) * 60000;
    // Una sola pasada por la historia: los días ya sumados alcanzan para todos los récords
    const days = (await this.prisma.$queryRawUnsafe<any[]>(`
      SELECT strftime('%Y-%m-%d', s.created_at / 1000 - ${tzMs / 1000}, 'unixepoch') AS day, SUM(s.total) AS total, COUNT(*) AS n, MIN(s.created_at) AS first
      FROM sales s WHERE s.status = 'COMPLETED' GROUP BY 1 ORDER BY 1`)).map((x) => ({ day: String(x.day), total: num(x.total), n: num(x.n), first: x.first }));
    const localDay = (x: Date) => new Date(x.getTime() - tzMs).toISOString().slice(0, 10);
    const [dToday, dYesterday, dThisMonth, dLastMonth] = [today, yesterday, thisMonth, lastMonth].map(localDay);
    const sumOf = (list: typeof days) => ({ total: list.reduce((t, x) => t + x.total, 0), n: list.reduce((t, x) => t + x.n, 0) });
    const between = (a: string, b: string) => sumOf(days.filter((x) => x.day >= a && x.day < b));
    const months = new Map<string, number>();
    for (const x of days) if (x.day < dLastMonth) months.set(x.day.slice(0, 7), (months.get(x.day.slice(0, 7)) || 0) + x.total);
    const top = <T extends { total: number }>(list: T[]): T[] => (list.length ? [list.reduce((a, b) => (b.total > a.total ? b : a))] : []);
    const all = sumOf(days);
    const totals = [{ n: all.n, days: days.length, first: days[0]?.first }];
    const firstRaw = totals[0].first;
    const yest = [between(dYesterday, dToday)];
    const lastMonthRow = [between(dLastMonth, dThisMonth)];
    const bestDayBefore = top(days.filter((x) => x.day < dYesterday));
    const bestMonthBefore = top([...months].map(([month, total]) => ({ month, total })));
    return {
      salesCount: num(totals[0]?.n),
      daysWithSales: num(totals[0]?.days),
      firstSaleAt: firstRaw == null ? null : new Date(typeof firstRaw === 'number' || typeof firstRaw === 'bigint' ? Number(firstRaw) : firstRaw).toISOString(),
      yesterday: { total: num(yest[0]?.total), tickets: num(yest[0]?.n) },
      bestDayBefore: bestDayBefore[0] ? { day: String(bestDayBefore[0].day), total: num(bestDayBefore[0].total) } : null,
      lastMonth: { total: num(lastMonthRow[0]?.total) },
      bestMonthBefore: bestMonthBefore[0] ? { month: String(bestMonthBefore[0].month), total: num(bestMonthBefore[0].total) } : null,
    };
  }

  /**
   * "Tu año en Ventra": el resumen del año para mostrar en historias y compartir.
   * `from`/`to`: el año en hora local del navegador (o hasta hoy, si el año no terminó);
   * `tzOffset`: minutos de getTimezoneOffset(), para contar días y horas en hora local.
   * Todo se calcula en la base (un kiosco hace cientos de miles de renglones por año).
   */
  async getYearReview(from: string, to: string, tzOffset = 0) {
    const num = (v: any) => Number(v || 0);
    const start = new Date(from), end = new Date(to);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new BadRequestException('Fechas inválidas');
    const range = [start, end];
    const shift = Math.trunc(Number(tzOffset) || 0) * 60;
    const local = (fmt: string) => `strftime('${fmt}', s.created_at / 1000 - ${shift}, 'unixepoch')`;
    const done = `s.status = 'COMPLETED' AND s.created_at >= ? AND s.created_at <= ?`;
    const notGeneric = `si.product_id NOT IN ('VENTA_RAPIDA', 'SERVICIO')`;

    // El mismo tramo del año anterior, para comparar parejo (si el año todavía no terminó)
    const prevStart = new Date(start); prevStart.setFullYear(prevStart.getFullYear() - 1);
    const prevEnd = new Date(end); prevEnd.setFullYear(prevEnd.getFullYear() - 1);

    const [totals, days, months, hours, weekdays, products, units, distinct, payments, client, biggest, prev, first] = await Promise.all([
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COALESCE(SUM(s.total), 0) AS total, COUNT(*) AS tickets, COUNT(DISTINCT ${local('%Y-%m-%d')}) AS days
        FROM sales s WHERE ${done}`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT ${local('%Y-%m-%d')} AS day, SUM(s.total) AS total, COUNT(*) AS tickets
        FROM sales s WHERE ${done} GROUP BY 1 ORDER BY SUM(s.total) DESC LIMIT 1`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT CAST(${local('%m')} AS INTEGER) AS month, SUM(s.total) AS total, COUNT(*) AS tickets
        FROM sales s WHERE ${done} GROUP BY 1 ORDER BY 1`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT CAST(${local('%H')} AS INTEGER) AS hour, COUNT(*) AS tickets
        FROM sales s WHERE ${done} GROUP BY 1 ORDER BY 1`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT CAST(${local('%w')} AS INTEGER) AS weekday, SUM(s.total) AS total, COUNT(*) AS tickets
        FROM sales s WHERE ${done} GROUP BY 1 ORDER BY 1`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT si.product_id AS id, MAX(si.product_name) AS name, SUM(si.quantity) AS qty, SUM(si.total) AS revenue,
               MAX(p.unit) AS unit, MAX(p.image_url) AS image
        FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN products p ON p.id = si.product_id
        WHERE ${done} AND ${notGeneric} GROUP BY si.product_id ORDER BY SUM(si.quantity) DESC LIMIT 5`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COALESCE(SUM(si.quantity), 0) AS units
        FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN products p ON p.id = si.product_id
        WHERE ${done} AND si.quantity > 0 AND COALESCE(p.unit, 'UNIT') IN ('UNIT', 'PACK')`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COUNT(DISTINCT si.product_id) AS products
        FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE ${done} AND ${notGeneric}`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT pm.method AS method, SUM(pm.amount) AS amount
        FROM payments pm JOIN sales s ON s.id = pm.sale_id WHERE ${done} GROUP BY pm.method`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT c.name AS name, COUNT(*) AS tickets, SUM(s.total) AS total
        FROM sales s JOIN clients c ON c.id = s.client_id WHERE ${done} GROUP BY s.client_id ORDER BY COUNT(*) DESC LIMIT 1`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`SELECT MAX(s.total) AS total FROM sales s WHERE ${done}`, ...range),
      this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COALESCE(SUM(s.total), 0) AS total, COUNT(*) AS tickets FROM sales s WHERE ${done}`, prevStart, prevEnd),
      this.prisma.$queryRawUnsafe<any[]>(`SELECT MIN(s.created_at) AS first FROM sales s WHERE s.status = 'COMPLETED'`),
    ]);

    const tickets = num(totals[0]?.tickets);
    const total = num(totals[0]?.total);
    const firstRaw = first[0]?.first;
    const firstSaleAt = firstRaw == null ? null : new Date(typeof firstRaw === 'number' || typeof firstRaw === 'bigint' ? Number(firstRaw) : firstRaw).toISOString();
    const prevTotal = num(prev[0]?.total);
    // Comparar solo si el año anterior ya se usaba Ventra desde el principio del tramo
    const comparable = !!firstSaleAt && new Date(firstSaleAt) <= new Date(prevStart.getTime() + 31 * 86400000) && prevTotal > 0;
    const best = days[0];

    return {
      from: start.toISOString(),
      to: end.toISOString(),
      total,
      tickets,
      daysOpen: num(totals[0]?.days),
      avgTicket: tickets ? total / tickets : 0,
      bestDay: best ? { day: String(best.day), total: num(best.total), tickets: num(best.tickets) } : null,
      months: months.map((m) => ({ month: num(m.month), total: num(m.total), tickets: num(m.tickets) })),
      hours: hours.map((h) => ({ hour: num(h.hour), tickets: num(h.tickets) })),
      weekdays: weekdays.map((w) => ({ weekday: num(w.weekday), total: num(w.total), tickets: num(w.tickets) })),
      topProducts: products.map((p) => ({ id: p.id, name: p.name, qty: num(p.qty), revenue: num(p.revenue), unit: p.unit || 'UNIT', image: typeof p.image === 'string' && p.image.startsWith('http') ? p.image : null })),
      unitsSold: num(units[0]?.units),
      distinctProducts: num(distinct[0]?.products),
      payments: Object.fromEntries(payments.map((p) => [String(p.method), num(p.amount)])),
      topClient: client[0] ? { name: String(client[0].name), tickets: num(client[0].tickets), total: num(client[0].total) } : null,
      biggestTicket: num(biggest[0]?.total),
      previous: comparable ? { total: prevTotal, tickets: num(prev[0]?.tickets) } : null,
      firstSaleAt,
    };
  }

  /** Consultas del período en curso, para no repetirlas (el Dashboard pide resumen y gráfico a la vez) */
  private periodInFlight = new Map<string, Promise<any[]>>();
  private sharePeriod<T>(key: string, run: () => Promise<T[]>): Promise<T[]> {
    // En la demo cada visitante tiene su base: ahí no se comparte nada
    if (isDemoMode()) return run();
    const running = this.periodInFlight.get(key);
    if (running) return running;
    const p = run().finally(() => this.periodInFlight.delete(key));
    this.periodInFlight.set(key, p);
    return p;
  }

  /**
   * Lo vendido en un período, por día, hora y cliente, con su costo. Una sola pasada por las ventas:
   * de acá salen los totales, el gráfico, las horas y los mejores clientes (el "+" del GROUP BY
   * obliga a SQLite a entrar por la fecha y no a recorrer toda la historia por la clave). Antes cada número volvía
   * a recorrer todas las ventas del mes. Las reglas son las de soldTotal y profitSplit (profit.ts).
   */
  private periodSales(gte: Date, lte: Date | null, tzMin = 0) {
    return this.sharePeriod(`ventas|${+gte}|${lte ? +lte : ''}|${tzMin}`, async () => {
      const at = `s.created_at / 1000 - ${Math.round(tzMin * 60)}`;
      const rows = await this.prisma.$queryRawUnsafe<any[]>(`
        SELECT strftime('%Y-%m-%d %H', at, 'unixepoch') AS slot, client_id AS clientId,
               SUM(sold) AS sales, SUM(cost) AS cost, COUNT(*) AS count
        FROM (
          SELECT ${at} AS at, s.client_id AS client_id,
                 s.total - SUM(CASE WHEN ${SOLD_ITEM_SQL} THEN 0 ELSE si.total END) AS sold,
                 SUM(CASE WHEN ${SOLD_ITEM_SQL} THEN si.quantity * COALESCE(p.cost_price, 0) ELSE 0 END) AS cost
          FROM sales s JOIN sale_items si ON si.sale_id = s.id LEFT JOIN products p ON p.id = si.product_id
          WHERE s.status = 'COMPLETED' AND s.created_at >= ?${lte ? ' AND s.created_at <= ?' : ''}
          GROUP BY +s.id HAVING MAX(${SOLD_ITEM_SQL}) = 1
        ) GROUP BY 1, 2`, gte, ...(lte ? [lte] : []));
      return rows.map((x) => ({
        day: String(x.slot).slice(0, 10), hour: Number(String(x.slot).slice(11)), clientId: x.clientId as string | null,
        sales: Number(x.sales || 0), cost: Number(x.cost || 0), count: Number(x.count || 0),
      }));
    });
  }

  /** Cómo pagaron en un período, por día y medio */
  private periodPayments(gte: Date, lte: Date | null, tzMin = 0) {
    return this.sharePeriod(`pagos|${+gte}|${lte ? +lte : ''}|${tzMin}`, async () => {
      const rows = await this.prisma.$queryRawUnsafe<any[]>(`
        SELECT strftime('%Y-%m-%d', s.created_at / 1000 - ${Math.round(tzMin * 60)}, 'unixepoch') AS date, pay.method AS method, SUM(pay.amount) AS amount
        FROM payments pay JOIN sales s ON s.id = pay.sale_id
        WHERE s.status = 'COMPLETED' AND s.created_at >= ?${lte ? ' AND s.created_at <= ?' : ''} GROUP BY 1, 2`, gte, ...(lte ? [lte] : []));
      return rows.map((x) => ({ date: x.date as string, method: x.method as string, amount: Number(x.amount || 0) }));
    });
  }

  /** Los más vendidos de un período. El producto se busca solo para los que quedan en la lista */
  private async periodTop(gte: Date, lte: Date | null, by: 'quantity' | 'revenue', limit: number) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(`
      SELECT t.*, COALESCE(p.stock, 0) AS stock FROM (
        SELECT si.product_id AS id, MAX(si.product_name) AS name, SUM(si.quantity) AS quantity, SUM(si.total) AS revenue
        FROM sale_items si JOIN sales s ON s.id = si.sale_id
        WHERE s.status = 'COMPLETED' AND s.created_at >= ?${lte ? ' AND s.created_at <= ?' : ''} AND ${SOLD_ITEM_SQL}
        GROUP BY si.product_id ORDER BY ${by} DESC LIMIT ${limit}
      ) t LEFT JOIN products p ON p.id = t.id ORDER BY t.${by} DESC`, gte, ...(lte ? [lte] : []));
    return rows.map((x) => ({ id: x.id, name: x.name, quantity: Number(x.quantity || 0), revenue: Number(x.revenue || 0), stock: Number(x.stock || 0) }));
  }

  /** Minutos de diferencia con UTC que mandó la pantalla, o null si no mandó nada razonable */
  private static validTz(tz?: number): number | null {
    return Number.isFinite(tz) && Math.abs(tz as number) <= 14 * 60 ? (tz as number) : null;
  }

  /** `lite`: solo ventas, costo, gastos y tickets (el período anterior, para comparar) */
  async getTodaySummary(from?: string, to?: string, tzOffsetMin?: number, lite = false) {
    let today = new Date();
    today.setHours(0, 0, 0, 0);
    let endOfPeriod = new Date();
    endOfPeriod.setHours(23, 59, 59, 999);

    if (from) {
      today = new Date(from);
    }
    if (to) {
      endOfPeriod = new Date(to);
    }

    // El mes empieza a las 0 h del comercio. Sin tz, con la hora del servidor (en la nube es UTC)
    const tz = SalesService.validTz(tzOffsetMin);
    let startOfMonth = new Date(today);
    if (tz !== null) {
      const local = new Date(today.getTime() - tz * 60000);
      startOfMonth = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) + tz * 60000);
    } else {
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);
    }

    // Todo se suma en la base: traer las ventas para sumarlas acá tardaba cada vez más
    const num = (v: any) => Number(v || 0);
    const sum = (rows: any[], k: string) => rows.reduce((t, x) => t + x[k], 0);
    // Gastos del período. Las compras y los pagos a proveedores no van: la mercadería ya se
    // descuenta como costo al venderla (antes una compra en efectivo se restaba hasta tres veces)
    const expensesQuery = () => this.prisma.$queryRawUnsafe<any[]>(`
        SELECT COALESCE(SUM(amount), 0) AS total FROM cash_movements
        WHERE type = 'EXPENSE' AND created_at >= ? AND created_at <= ? AND NOT ${GOODS_PAYMENT_SQL}`, today, endOfPeriod);
    if (lite) {
      const [sold, exp] = await Promise.all([this.periodSales(today, endOfPeriod, tz ?? 0), expensesQuery()]);
      return { totalSales: sum(sold, 'count'), totalRevenue: sum(sold, 'sales'), totalCost: sum(sold, 'cost'), expenses: num(exp[0]?.total) };
    }
    const wholeMonth = +startOfMonth === +today;
    const [
      soldRows, paymentRows, monthSoldRows, monthPaymentRows,
      monthlyPurchasesAgg, monthlySuppPaymentsAgg, totalProducts, lowStockRaw,
      expenseRows, clientBalanceAgg, purchaseDebtAgg,
      openSessions, latestMovements,
    ] = await Promise.all([
      this.periodSales(today, endOfPeriod, tz ?? 0),
      this.periodPayments(today, endOfPeriod, tz ?? 0),
      // Viendo un mes entero, el resumen del mes es lo mismo que el período
      wholeMonth ? null : this.periodSales(startOfMonth, endOfPeriod, tz ?? 0),
      wholeMonth ? null : this.periodPayments(startOfMonth, endOfPeriod, tz ?? 0),
      this.prisma.purchase.aggregate({
        _sum: { total: true },
        where: { createdAt: { gte: startOfMonth, lte: endOfPeriod }, status: 'COMPLETED' }
      }),
      this.prisma.supplierPayment.aggregate({
        _sum: { amount: true },
        where: { createdAt: { gte: startOfMonth, lte: endOfPeriod } }
      }),
      this.prisma.product.count({ where: { isActive: true } }),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT COUNT(*) as count FROM products WHERE is_active = 1 AND stock <= min_stock;`
      ).catch(() => [{ count: 0 }]),
      expensesQuery(),
      // Sum of all active client debt balances
      this.prisma.client.aggregate({ _sum: { balance: true }, where: { isActive: true } }),
      // Lo que se debe a proveedores: sin las anuladas ni las boletas que todavía no se confirmaron
      this.prisma.purchase.aggregate({
        _sum: { total: true },
        where: { paymentStatus: 'OWED', status: { notIn: ['CANCELLED', 'PENDING'] } }
      }),
      this.prisma.cashRegisterSession.findMany({ where: { status: 'OPEN' }, select: { id: true, openingAmount: true } }),
      // Latest system audit movements
      this.prisma.auditLog.findMany({
        where: { entityType: { not: 'POS_VOID' } },
        take: 6,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { fullName: true, username: true } } }
      }),
    ]);

    // Consumo de empleados del mes, valuado al costo (las ventas INTERNAL son sin cargo)
    const internalRows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT COALESCE(SUM(si.quantity * COALESCE(p.cost_price, 0)), 0) AS total
       FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN products p ON p.id = si.product_id
       WHERE s.status = 'INTERNAL' AND s.created_at >= ? AND s.created_at <= ?`, startOfMonth, endOfPeriod,
    ).catch(() => [{ total: 0 }]);
    const totalSales = sum(soldRows, 'count');
    const totalRevenue = sum(soldRows, 'sales');
    const totalCost = sum(soldRows, 'cost');
    const netProfit = totalRevenue - totalCost;

    const paymentBreakdown: Record<string, number> = { CASH: 0 };
    for (const row of paymentRows) paymentBreakdown[row.method] = (paymentBreakdown[row.method] || 0) + row.amount;

    const monthlyRevenue = sum(monthSoldRows || soldRows, 'sales');
    const monthlyCash = sum((monthPaymentRows || paymentRows).filter((x) => x.method === 'CASH'), 'amount');
    const monthlyPurchaseTotal = monthlyPurchasesAgg._sum?.total || 0;
    const monthlySuppPaymentTotal = monthlySuppPaymentsAgg._sum?.amount || 0;
    const lowStockCount = num(lowStockRaw[0]?.count);

    const expenses = num(expenseRows[0]?.total);
    const totalClientBalance = clientBalanceAgg._sum?.balance || 0;
    const totalSupplierDebt = purchaseDebtAgg._sum?.total || 0;

    // Sum of all expected cash in drawers currently open
    let activeSessionsCash = 0;
    if (openSessions.length > 0) {
      const sessionIds = openSessions.map((s) => s.id);
      const [cashAgg, movementsByType] = await Promise.all([
        this.prisma.payment.aggregate({
          _sum: { amount: true },
          where: { method: 'CASH', sale: { status: 'COMPLETED', sessionId: { in: sessionIds } } },
        }),
        this.prisma.cashMovement.groupBy({ by: ['type'], _sum: { amount: true }, where: { sessionId: { in: sessionIds } } }),
      ]);
      let movementsSum = 0;
      for (const m of movementsByType) {
        if (m.type === 'INCOME') movementsSum += m._sum.amount || 0;
        else if (m.type === 'EXPENSE' || m.type === 'WITHDRAWAL') movementsSum -= m._sum.amount || 0;
      }
      activeSessionsCash = openSessions.reduce((sum, s) => sum + s.openingAmount, 0) + (cashAgg._sum.amount || 0) + movementsSum;
    }

    return {
      totalSales,
      totalRevenue,
      totalCost,
      netProfit,
      paymentBreakdown,
      averageTicket: totalSales > 0 ? totalRevenue / totalSales : 0,
      totalProducts,
      lowStockCount,
      expenses,
      totalClientBalance,
      totalSupplierDebt,
      activeSessionsCash,
      activeSessionsCount: openSessions.length,
      latestMovements,
      monthlyStats: {
        revenue: monthlyRevenue,
        cash: monthlyCash,
        purchases: monthlyPurchaseTotal,
        supplierPayments: monthlySuppPaymentTotal,
        boxSales: monthlyRevenue,
        internalConsumption: num(internalRows[0]?.total)
      }
    };
  }

  /**
   * Resumen para la app móvil del dueño: ventas, ganancia real (ventas − costo − gastos
   * de caja), comparación con el período anterior equivalente y el estado del local.
   * La comparación usa el mismo tramo de tiempo transcurrido (hoy hasta ahora vs. el
   * mismo día de la semana pasada hasta la misma hora), para que sea justa a media jornada.
   */
  async getOwnerSummary(period: 'day' | 'week' | 'month' = 'day') {
    const now = new Date();
    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    if (period === 'week') from.setDate(from.getDate() - 6);
    if (period === 'month') from.setDate(1);

    const prevFrom = new Date(from);
    if (period === 'month') prevFrom.setMonth(prevFrom.getMonth() - 1);
    else prevFrom.setDate(prevFrom.getDate() - 7);
    const prevTo = new Date(prevFrom.getTime() + (now.getTime() - from.getTime()));

    const tz = now.getTimezoneOffset();
    const periodTotals = async (gte: Date, lte: Date) => {
      const [rows, movements] = await Promise.all([
        this.periodSales(gte, lte, tz),
        this.prisma.cashMovement.findMany({ where: { createdAt: { gte, lte }, type: 'EXPENSE' }, select: { amount: true, description: true } }),
      ]);
      const revenue = rows.reduce((t, x) => t + x.sales, 0);
      const cost = rows.reduce((t, x) => t + x.cost, 0);
      const { expenses } = profitSplit([], movements);
      return { rows, revenue, cost, expenses, profit: revenue - cost - expenses, tickets: rows.reduce((t, x) => t + x.count, 0) };
    };

    const [cur, prev, paymentRows, topProducts] = await Promise.all([
      periodTotals(from, now),
      periodTotals(prevFrom, prevTo),
      this.periodPayments(from, now, tz),
      this.periodTop(from, now, 'revenue', 5),
    ]);

    // Por hora en el día; por día en semana y mes
    const buckets: { key: string; label: string; revenue: number }[] = [];
    if (period === 'day') {
      for (let h = 0; h < 24; h++) buckets.push({ key: String(h), label: `${h} h`, revenue: 0 });
    } else {
      const d = new Date(from);
      while (d <= now) {
        buckets.push({
          key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
          label: period === 'week' ? d.toLocaleDateString('es-AR', { weekday: 'short' }) : String(d.getDate()),
          revenue: 0,
        });
        d.setDate(d.getDate() + 1);
      }
    }
    const bucketIndex = new Map(buckets.map((b, i) => [b.key, i]));

    const paymentBreakdown: Record<string, number> = {};
    for (const p of paymentRows) paymentBreakdown[p.method] = (paymentBreakdown[p.method] || 0) + p.amount;
    for (const x of cur.rows) {
      const idx = bucketIndex.get(period === 'day' ? String(x.hour) : x.day);
      if (idx !== undefined) buckets[idx].revenue += x.sales;
    }

    const [lowStockItems, lowStockCountRaw, openSessions] = await Promise.all([
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT id, name, stock, min_stock AS minStock FROM products
         WHERE is_active = 1 AND unlimited_stock = 0 AND stock <= min_stock
         ORDER BY stock ASC LIMIT 5;`
      ).catch(() => []),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT COUNT(*) AS count FROM products WHERE is_active = 1 AND unlimited_stock = 0 AND stock <= min_stock;`
      ).catch(() => [{ count: 0 }]),
      this.prisma.cashRegisterSession.findMany({
        where: { status: 'OPEN' },
        select: {
          id: true,
          terminalName: true,
          openingAmount: true,
          openedAt: true,
          user: { select: { fullName: true } },
          sales: { where: { status: 'COMPLETED' }, select: { payments: { where: { method: 'CASH' }, select: { amount: true } } } },
          cashMovements: { select: { type: true, amount: true } },
        },
      }),
    ]);

    return {
      period,
      from: from.toISOString(),
      to: now.toISOString(),
      revenue: cur.revenue,
      cost: cur.cost,
      grossProfit: cur.revenue - cur.cost,
      expenses: cur.expenses,
      profit: cur.profit,
      tickets: cur.tickets,
      averageTicket: cur.tickets > 0 ? cur.revenue / cur.tickets : 0,
      previous: { revenue: prev.revenue, profit: prev.profit, tickets: prev.tickets },
      buckets: buckets.map(({ label, revenue }) => ({ label, revenue })),
      paymentBreakdown,
      topProducts: topProducts.map(({ name, quantity, revenue }) => ({ name, quantity, revenue })),
      lowStock: {
        count: Number(lowStockCountRaw[0]?.count || 0),
        items: lowStockItems.map((p) => ({ id: p.id, name: p.name, stock: Number(p.stock), minStock: Number(p.minStock) })),
      },
      openSessions: openSessions.map((s) => {
        let cash = s.openingAmount;
        for (const sale of s.sales) for (const p of sale.payments) cash += p.amount;
        for (const m of s.cashMovements) cash += m.type === 'INCOME' ? m.amount : -m.amount;
        return { id: s.id, terminalName: s.terminalName, userName: s.user?.fullName || '', openedAt: s.openedAt, expectedCash: cash };
      }),
    };
  }

  async getDashboardData(period: 'day' | 'week' | 'month' = 'day', from?: string, to?: string, top?: number, tzOffsetMin?: number, lite = false) {
    // Cuántos más vendidos (la tienda online pide más para armar "Lo más pedido" sin bebidas)
    const topLimit = Math.min(50, Math.max(1, Math.floor(top || 10)));
    let gte = from ? new Date(from) : new Date(0);
    const lte = to ? new Date(to) : null;
    if (!from && !to) {
      gte = new Date();
      if (period === 'day') gte.setHours(0, 0, 0, 0);
      else if (period === 'week') gte.setDate(gte.getDate() - 7);
      else if (period === 'month') gte.setMonth(gte.getMonth() - 1);
    }
    // Día del comercio: con tz (minutos, como getTimezoneOffset) la venta de las 22 h del 30 queda
    // en el 30 y no en el 1 del mes siguiente. Sin tz, en UTC como siempre (otros que lo piden)
    const tz = SalesService.validTz(tzOffsetMin) ?? 0;
    const [rows, productRows, payRows] = await Promise.all([
      this.periodSales(gte, lte, tz),
      lite ? [] : this.periodTop(gte, lte, 'quantity', topLimit),
      lite ? [] : this.periodPayments(gte, lte, tz),
    ]);

    type Acc = { sales: number; cost: number; count: number };
    const groupBy = <K>(list: typeof rows, key: (x: (typeof rows)[number]) => K) => {
      const m = new Map<K, Acc>();
      for (const x of list) {
        const a = m.get(key(x)) || { sales: 0, cost: 0, count: 0 };
        a.sales += x.sales; a.cost += x.cost; a.count += x.count;
        m.set(key(x), a);
      }
      return m;
    };
    const history = [...groupBy(rows, (x) => x.day)].sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([date, a]) => ({ date, sales: a.sales, profit: a.sales - a.cost, count: a.count }));
    const best = lite ? [] : [...groupBy(rows.filter((x) => x.clientId), (x) => x.clientId as string)].sort((a, b) => b[1].sales - a[1].sales).slice(0, 10);
    const clients = best.length
      ? await this.prisma.client.findMany({ where: { id: { in: best.map(([id]) => id) } }, select: { id: true, name: true, dni: true, phone: true } })
      : [];
    const clientById = new Map(clients.map((c) => [c.id, c]));

    return {
      stats: Object.fromEntries(history.map((h) => [h.date, h])),
      history,
      topProducts: productRows,
      topClients: best.filter(([id]) => clientById.has(id)).map(([id, a]) => ({ ...clientById.get(id), salesCount: a.count, totalSpent: a.sales })),
      byHour: lite ? [] : [...groupBy(rows, (x) => x.hour)].sort((a, b) => a[0] - b[0]).map(([hour, a]) => ({ hour, sales: a.sales, count: a.count })),
      payByDay: payRows,
    };
  }

  async getGoDeliveryMetrics(email: string, from?: string, to?: string) {
    const rawOrders = (await this.firebaseSync.getRawOrders(email)) as any[];
    
    // Filter by completed/delivered status
    let filteredOrders = rawOrders.filter(o => 
      o.status === 'completed' || o.status === 'delivered' || o.status === 'entregado'
    );

    // Filter by date range if provided
    if (from) {
      const fromDate = new Date(from);
      filteredOrders = filteredOrders.filter(o => new Date(o.createdAt) >= fromDate);
    }
    if (to) {
      const toDate = new Date(to);
      filteredOrders = filteredOrders.filter(o => new Date(o.createdAt) <= toDate);
    }

    let totalRevenue = 0;
    let totalCost = 0;
    let totalCommissions = 0;
    let totalDelivery = 0;
    const chartData: Record<string, { date: string; sales: number; profit: number; count: number }> = {};
    const detailedOrders: any[] = [];

    // Pre-cache local products cost price for faster matching
    const localProducts = await this.prisma.product.findMany({
      where: { isActive: true },
      include: { additionalBarcodes: true }
    });

    for (const order of filteredOrders) {
      const subtotal = order.subtotal || (order.total - (order.deliveryCost || 0) - (order.appUsageFee || 0));
      totalRevenue += subtotal;
      totalCommissions += order.appUsageFee || 0;
      totalDelivery += order.deliveryCost || 0;

      let orderCost = 0;
      const parsedItems = (order.items || []).map((item: any) => {
        // Match product in cache
        const matchedProduct = localProducts.find(p => 
          p.id === item.barcode ||
          p.barcode === item.barcode || 
          p.name === item.name?.toUpperCase() ||
          p.additionalBarcodes?.some(ab => ab.barcode === item.barcode)
        );

        const costPrice = matchedProduct ? matchedProduct.costPrice : 0;
        const itemQty = item.qty || item.quantity || 1;
        const itemPrice = item.price || 0;
        const itemCost = costPrice * itemQty;
        orderCost += itemCost;

        return {
          name: item.name,
          qty: itemQty,
          price: itemPrice,
          cost: costPrice,
          total: itemPrice * itemQty,
          profit: (itemPrice - costPrice) * itemQty
        };
      });

      totalCost += orderCost;
      const orderProfit = subtotal - orderCost;

      const dateKey = order.createdAt.split('T')[0];
      if (!chartData[dateKey]) {
        chartData[dateKey] = { date: dateKey, sales: 0, profit: 0, count: 0 };
      }
      chartData[dateKey].sales += subtotal;
      chartData[dateKey].profit += orderProfit;
      chartData[dateKey].count += 1;

      detailedOrders.push({
        id: order.id,
        orderId: order.orderId,
        clientName: order.clientName || order.userName || 'Cliente Web',
        total: order.total,
        subtotal: subtotal,
        profit: orderProfit,
        status: order.status,
        createdAt: order.createdAt,
        items: parsedItems
      });
    }

    // Sort history chronologically
    const history = Object.values(chartData).sort((a, b) => a.date.localeCompare(b.date));

    return {
      totalRevenue,
      totalCost,
      netProfit: totalRevenue - totalCost,
      totalCommissions,
      totalDelivery,
      totalOrders: filteredOrders.length,
      orders: detailedOrders.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      history
    };
  }

  /**
   * Ganancia a repartir entre los socios: ventas menos costo de lo vendido menos gastos.
   * No entra lo que no es venta (cobros de cuenta corriente y señas: lo vendido ya se contó,
   * y las cargas virtuales). Pagar mercadería tampoco es gasto acá: ya está en el costo.
   */
  async getProfitSplit(from?: string, to?: string) {
    const createdAt: any = {};
    if (from) createdAt.gte = new Date(from);
    if (to) createdAt.lte = new Date(to);

    const [sales, movements] = await Promise.all([
      this.prisma.sale.findMany({
        where: { status: 'COMPLETED', createdAt },
        select: { total: true, items: { select: { productId: true, quantity: true, total: true, product: { select: { costPrice: true } } } } },
      }),
      this.prisma.cashMovement.findMany({ where: { type: 'EXPENSE', createdAt }, select: { amount: true, description: true } }),
    ]);

    return profitSplit(sales, movements);
  }
}

