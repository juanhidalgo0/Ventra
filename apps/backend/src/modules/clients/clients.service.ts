import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { normalizeAddresses } from './client-addresses';
import { normalizeDiscounts } from './client-discounts';

/**
 * Cobros por aceptar (pedido de Limpissimo, como en Fidel): con el ajuste `payment_approval`
 * prendido, lo que cobra un empleado (el vendedor en la calle, el mostrador) entra a SU caja
 * enseguida, pero la deuda del cliente baja recién cuando el dueño lo acepta. Mientras tanto
 * el movimiento queda como PENDING_PAYMENT (no mueve el saldo); si el dueño lo rechaza queda
 * REJECTED_PAYMENT y la venta "PAGO CUENTA CORRIENTE" de la caja se anula.
 */
export const PENDING_PAYMENT = 'PENDING_PAYMENT';
export const REJECTED_PAYMENT = 'REJECTED_PAYMENT';

@Injectable()
export class ClientsService {
  constructor(private prisma: PrismaService) {}

  /** Quién pide: para que cada vendedor vea solo sus clientes (ajuste seller_own_clients) */
  async setting(key: string): Promise<boolean> {
    const rows: { value: string }[] = await this.prisma
      .$queryRawUnsafe<{ value: string }[]>(`SELECT value FROM store_settings WHERE id = '${key.replace(/[^a-z_]/g, '')}'`)
      .catch(() => []);
    try { return String(JSON.parse(rows[0]?.value ?? 'null')) === '1'; } catch { return rows[0]?.value === '1'; }
  }

  /**
   * Con "cada vendedor ve solo sus clientes" prendido, el id del vendedor que pide (si es un
   * vendedor); si no, null = ve todos. El dueño y el resto de los empleados ven todos.
   */
  async ownSellerOf(user?: { sub?: string; role?: string; workRole?: string | null }): Promise<string | null> {
    if (!user?.sub || user.role === 'ADMIN' || user.workRole !== 'VENDEDOR') return null;
    return (await this.setting('seller_own_clients')) ? user.sub : null;
  }

  /** Un vendedor con el ajuste prendido no puede ver ni cobrar a un cliente de otro. */
  async assertCanSee(clientId: string, user?: any) {
    const own = await this.ownSellerOf(user);
    if (!own) return;
    const c = await this.prisma.client.findUnique({ where: { id: clientId }, select: { sellerId: true } as any });
    if (c && (c as any).sellerId !== own) throw new ForbiddenException('Ese cliente es de otro vendedor');
  }

  async findAll(user?: any) {
    const own = await this.ownSellerOf(user);
    const clients = await this.prisma.client.findMany({
      where: { isActive: true, ...(own ? { sellerId: own } : {}) } as any,
      orderBy: { name: 'asc' },
    });
    // Cobros por aceptar de cada cliente: la deuda todavía no los descuenta
    const pending = await this.prisma.accountMovement.groupBy({ by: ['clientId'], where: { type: PENDING_PAYMENT }, _sum: { amount: true } }).catch(() => [] as any[]);
    if (!pending.length) return clients;
    const byClient = new Map<string, number>(pending.map((p: any) => [String(p.clientId), Math.round((p._sum.amount || 0) * 100) / 100] as [string, number]));
    return clients.map((c) => (byClient.has(c.id) ? { ...c, pendingPayment: byClient.get(c.id) } : c));
  }

  /**
   * ¿El dueño pidió aceptar los cobros de los empleados antes de que bajen la deuda? Con
   * `payment_approval_free` (lista de ids) algunos cobran directo: Mariana sí, Gabriel no.
   * Con `payment_approval_scope` = 'calle' (Limpissimo, 28/12) esperan solo los de la calle: los
   * hechos desde la app del celular o por un vendedor. Lo del mostrador (la caja) baja en el momento.
   */
  async paymentApprovalEnabled(userId?: string, from?: { counter?: boolean; workRole?: string | null }): Promise<boolean> {
    const rows: { id: string; value: string }[] = await this.prisma
      .$queryRawUnsafe<{ id: string; value: string }[]>(`SELECT id, value FROM store_settings WHERE id IN ('payment_approval', 'payment_approval_free', 'payment_approval_scope')`)
      .catch(() => []);
    const raw = (id: string) => { const v = rows.find((r) => r.id === id)?.value; try { return v == null ? null : JSON.parse(v); } catch { return v; } };
    if (String(raw('payment_approval')) !== '1') return false;
    // Si no se sabe de dónde viene (una caja sin actualizar), espera como siempre
    if (raw('payment_approval_scope') === 'calle' && from?.counter && from.workRole !== 'VENDEDOR') return false;
    if (!userId) return true;
    let free: any = raw('payment_approval_free');
    if (typeof free === 'string') { try { free = JSON.parse(free); } catch { free = []; } }
    return !(Array.isArray(free) && free.map(String).includes(String(userId)));
  }

  /** Cobros que esperan que el dueño los acepte, los más viejos primero. */
  async pendingPayments() {
    const moves = await this.prisma.accountMovement.findMany({
      where: { type: PENDING_PAYMENT },
      orderBy: { createdAt: 'asc' },
      take: 500,
      include: {
        client: { select: { id: true, name: true, balance: true } },
        user: { select: { id: true, fullName: true, username: true } },
        sale: { select: { id: true, saleNumber: true, status: true, payments: { select: { method: true, amount: true } }, session: { select: { terminalName: true, status: true } } } },
      },
    });
    return moves.map((m: any) => ({
      id: m.id, amount: m.amount, createdAt: m.createdAt, description: m.description,
      client: m.client, user: m.user ? { id: m.user.id, name: m.user.fullName || m.user.username } : null,
      saleId: m.saleId, saleNumber: m.sale?.saleNumber ?? null,
      methods: (m.sale?.payments || []).map((p: any) => ({ method: p.method, amount: p.amount })),
      cashRegister: m.sale?.session ? { name: m.sale.session.terminalName, open: m.sale.session.status === 'OPEN' } : null,
    }));
  }

  /** El dueño acepta un cobro: recién ahí baja la deuda del cliente. */
  async acceptPayment(id: string, adminUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.accountMovement.findUnique({ where: { id }, include: { user: { select: { fullName: true, username: true } } } });
      if (!m) throw new NotFoundException('El cobro ya no existe');
      if (m.type !== PENDING_PAYMENT) throw new BadRequestException(m.type === 'PAYMENT' ? 'Ese cobro ya estaba aceptado' : 'Ese cobro fue rechazado');
      const client = await tx.client.findUnique({ where: { id: m.clientId } });
      if (!client) throw new NotFoundException('Cliente no encontrado');
      const when = m.createdAt.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
      const who = (m as any).user?.fullName || (m as any).user?.username || '';
      const balanceAfter = Math.round((client.balance - m.amount) * 100) / 100;
      // Se anota con la fecha en que se aceptó, así el saldo de la cuenta queda en orden
      const updated = await tx.accountMovement.update({
        where: { id },
        data: { type: 'PAYMENT', balanceBefore: client.balance, balanceAfter, createdAt: new Date(), description: `${m.description || 'Pago'} · cobrado el ${when}${who ? ` por ${who}` : ''}, aceptado` },
      });
      await tx.client.update({ where: { id: client.id }, data: { balance: balanceAfter } });
      await tx.auditLog.create({ data: { userId: adminUserId, entityType: 'CLIENT_PAYMENT', entityId: id, action: 'ACCEPT', newValues: JSON.stringify({ amount: m.amount, clientId: client.id }) } }).catch(() => null);
      return updated;
    });
  }

  /** El dueño rechaza un cobro (la plata no llegó): la deuda queda igual y se anula la entrada en la caja. */
  async rejectPayment(id: string, adminUserId: string, reason?: string) {
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.accountMovement.findUnique({ where: { id } });
      if (!m) throw new NotFoundException('El cobro ya no existe');
      if (m.type !== PENDING_PAYMENT) throw new BadRequestException(m.type === 'PAYMENT' ? 'Ese cobro ya estaba aceptado' : 'Ese cobro ya fue rechazado');
      const why = reason ? String(reason).slice(0, 200) : '';
      const updated = await tx.accountMovement.update({ where: { id }, data: { type: REJECTED_PAYMENT, description: `${m.description || 'Pago'} · rechazado${why ? `: ${why}` : ''}` } });
      // La venta "PAGO CUENTA CORRIENTE" solo tiene ese renglón: anularla saca la plata de la caja y nada más.
      // Solo con la caja todavía abierta: cerrada (o con Z) el arqueo ya se hizo y no se toca.
      let cashLeft = false;
      if (m.saleId) {
        const sale = await tx.sale.findUnique({ where: { id: m.saleId }, include: { items: { select: { productId: true } }, session: { select: { status: true } } } });
        if (sale && sale.status === 'COMPLETED' && sale.items.every((i) => i.productId === 'PAGO_CTA_CTE')) {
          if ((sale as any).session?.status === 'OPEN') {
            await tx.sale.update({ where: { id: sale.id }, data: { status: 'CANCELLED' } });
            await tx.auditLog.create({ data: { userId: adminUserId, entityType: 'SALE', entityId: sale.id, action: 'CANCEL', oldValues: JSON.stringify({ status: sale.status }), newValues: JSON.stringify({ status: 'CANCELLED', reason: 'Cobro rechazado' }) } }).catch(() => null);
          } else cashLeft = true;
        }
      }
      return { ...updated, cashLeft };
    });
  }

  /** Engancha el cobro con su venta de la caja (para poder anularla si el dueño lo rechaza). */
  async linkMovementSale(id: string, saleId: string, userId: string) {
    const m = await this.prisma.accountMovement.findUnique({ where: { id } });
    if (!m || m.userId !== userId || m.saleId) return { ok: false };
    const sale = await this.prisma.sale.findUnique({ where: { id: String(saleId) }, select: { id: true, clientId: true } });
    if (!sale || sale.clientId !== m.clientId) return { ok: false };
    await this.prisma.accountMovement.update({ where: { id }, data: { saleId: sale.id } });
    return { ok: true };
  }

  /** Usuarios activos que pueden tener clientes: primero los vendedores, después el resto */
  async sellers() {
    const users = await this.prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true, username: true, workRole: true, role: true },
    });
    const rank = (u: any) => (u.workRole === 'VENDEDOR' ? 0 : u.workRole === 'MOSTRADOR' ? 1 : u.role === 'ADMIN' ? 3 : 2);
    return users
      .map((u: any) => ({ id: u.id, name: u.fullName || u.username, workRole: u.workRole || null }))
      .sort((a, b) => rank(users.find((u) => u.id === a.id)) - rank(users.find((u) => u.id === b.id)) || a.name.localeCompare(b.name));
  }

  async findOne(id: string) {
    const client = await this.prisma.client.findUnique({
      where: { id },
      include: {
        movements: {
          include: {
            sale: {
              include: {
                items: true,
                // A nombre de quién salió la factura (la compra es de Laura, la factura del Ministerio)
                fiscalDocuments: { where: { kind: 'FACTURA', status: { in: ['AUTHORIZED', 'GROUPED', 'PENDING'] } }, select: { id: true, status: true, receptorName: true, receptorDocNro: true, assocDocumentId: true, number: true, pointOfSale: true, invoiceType: true } },
              }
            }
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
      },
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    return client;
  }

  /**
   * Resumen de cuenta del período (por defecto, el mes en curso): el saldo con el que arrancó, cada
   * movimiento con lo que dejó debiendo, y el saldo al cierre. Las devoluciones (cargos negativos)
   * van del lado de los pagos. Si una venta ya tiene factura, lleva su número.
   */
  async statement(id: string, q: { from?: string; to?: string }) {
    const client = await this.prisma.client.findUnique({ where: { id } });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    const now = new Date();
    const from = q.from && !isNaN(Date.parse(q.from)) ? new Date(q.from) : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = q.to && !isNaN(Date.parse(q.to)) ? new Date(q.to) : now;
    const moves = await this.prisma.accountMovement.findMany({
      where: { clientId: id, createdAt: { gte: from, lte: to }, type: { in: ['DEBT', 'PAYMENT'] } },
      orderBy: { createdAt: 'asc' },
      take: 2000,
      include: { sale: { select: { saleNumber: true, items: { select: { productName: true, quantity: true } }, fiscalDocuments: { select: { kind: true, status: true, invoiceType: true, pointOfSale: true, number: true, assocDocumentId: true } } } } },
    });
    const real = { in: ['DEBT', 'PAYMENT'] };
    const before = await this.prisma.accountMovement.findFirst({ where: { clientId: id, createdAt: { lt: from }, type: real }, orderBy: { createdAt: 'desc' } });
    const after = moves.length ? null : await this.prisma.accountMovement.findFirst({ where: { clientId: id, createdAt: { gt: to }, type: real }, orderBy: { createdAt: 'asc' } });
    const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const opening = round2(moves[0]?.balanceBefore ?? before?.balanceAfter ?? after?.balanceBefore ?? (before || after ? 0 : client.balance));
    // Número de la factura (suelta o la del mes) de cada venta
    const groupIds = moves.flatMap((m: any) => (m.sale?.fiscalDocuments || []).filter((d: any) => d.status === 'GROUPED' && d.assocDocumentId).map((d: any) => d.assocDocumentId));
    const groups = groupIds.length ? await this.prisma.fiscalDocument.findMany({ where: { id: { in: groupIds } } }) : [];
    const label = (d: any) => d && d.number ? `${(d.invoiceType || 'FACTURA').replace('FACTURA_', 'Factura ')} ${String(d.pointOfSale).padStart(5, '0')}-${String(d.number).padStart(8, '0')}` : null;
    const rows = moves.map((m: any) => {
      const docs = m.sale?.fiscalDocuments || [];
      const own = docs.find((d: any) => d.kind === 'FACTURA' && d.status === 'AUTHORIZED');
      const grouped = docs.find((d: any) => d.status === 'GROUPED');
      const inv = own || (grouped ? groups.find((g) => g.id === grouped.assocDocumentId && g.status === 'AUTHORIZED') : null);
      const items = (m.sale?.items || []).filter((i: any) => i.productName);
      const detail = items.slice(0, 3).map((i: any) => `${Math.abs(i.quantity)} ${i.productName}`).join(', ') + (items.length > 3 ? ` y ${items.length - 3} más` : '');
      const isReturn = m.type === 'DEBT' && m.amount < 0;
      const concept = m.sale
        ? `${isReturn ? 'Devolución' : 'Compra'} N° ${m.sale.saleNumber}`
        : m.type === 'PAYMENT' ? (m.description || 'Pago') : (m.description || 'Cargo');
      return {
        id: m.id, date: m.createdAt, concept, detail: m.sale ? detail : (m.type === 'PAYMENT' ? '' : ''),
        invoice: label(inv), pickedUpBy: m.pickedUpBy || null,
        charge: m.type === 'DEBT' && m.amount > 0 ? round2(m.amount) : 0,
        credit: m.type === 'PAYMENT' ? round2(m.amount) : isReturn ? round2(-m.amount) : 0,
        balance: round2(m.balanceAfter),
      };
    });
    const charges = round2(rows.reduce((t, r) => t + r.charge, 0));
    const credits = round2(rows.reduce((t, r) => t + r.credit, 0));
    return {
      client: { id: client.id, name: client.name, cuit: client.cuit, dni: client.dni, address: client.address, locality: (client as any).locality, phone: client.phone, ivaCondition: client.ivaCondition },
      from, to, opening, charges, credits,
      closing: rows.length ? rows[rows.length - 1].balance : opening,
      currentBalance: client.balance,
      rows,
    };
  }

  /**
   * El saldo se mueve con cobros y ventas a cuenta (addMovement). Ponerlo a mano (saldo inicial,
   * corregirlo) solo puede el administrador: un empleado no puede borrar una deuda editando.
   */
  private clean(data: any, canSetBalance: boolean) {
    const { id, createdAt, updatedAt, balance, ...rest } = data || {};
    if (rest.addresses !== undefined) rest.addresses = normalizeAddresses(rest.addresses);
    // Los descuentos del cliente los pone solo el administrador (un vendedor no se arma sus precios)
    if (rest.discounts !== undefined) {
      if (canSetBalance) rest.discounts = normalizeDiscounts(rest.discounts);
      else delete rest.discounts;
    }
    // El vendedor del cliente decide de quién es la comisión: lo asigna solo el administrador
    if (rest.sellerId !== undefined) {
      if (canSetBalance) rest.sellerId = rest.sellerId ? String(rest.sellerId).slice(0, 64) : null;
      else delete rest.sellerId;
    }
    return canSetBalance && balance !== undefined ? { ...rest, balance } : rest;
  }

  async create(data: any, canSetBalance = false, user?: any) {
    const clean = this.clean(data, canSetBalance);
    // El vendedor que da de alta un cliente lo tiene como suyo (si no, con el ajuste prendido no lo vería)
    const own = await this.ownSellerOf(user);
    if (own) (clean as any).sellerId = own;
    return this.prisma.client.create({ data: clean });
  }

  async update(id: string, data: any, canSetBalance = false) {
    return this.prisma.client.update({ where: { id }, data: this.clean(data, canSetBalance) });
  }

  async addMovement(clientId: string, data: { type: 'DEBT' | 'PAYMENT', amount: number, description?: string, saleId?: string, userId: string, counter?: boolean }, role?: string, workRole?: string | null) {
    // Antes todo lo que no era DEBT restaba, y un monto negativo o no numérico movía la deuda al revés
    if (data.type !== 'DEBT' && data.type !== 'PAYMENT') throw new BadRequestException('Tipo de movimiento inválido');
    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) throw new BadRequestException('El monto tiene que ser mayor a cero');
    data = { ...data, amount: Math.round(amount * 100) / 100, description: data.description == null ? undefined : String(data.description).slice(0, 500) };
    // Cobro de un empleado con "aceptar cobros" prendido: queda por aceptar y no toca la deuda
    const pending = data.type === 'PAYMENT' && role !== 'ADMIN' && (await this.paymentApprovalEnabled(data.userId, { counter: data.counter === true, workRole }));
    return this.prisma.$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: clientId } });
      if (!client) throw new NotFoundException('Cliente no encontrado');
      if (pending) {
        const movement = await tx.accountMovement.create({
          data: { clientId, saleId: data.saleId, userId: data.userId, type: PENDING_PAYMENT, amount: data.amount, balanceBefore: client.balance, balanceAfter: client.balance, description: data.description },
        });
        return { ...movement, pending: true };
      }

      const balanceBefore = client.balance;
      const balanceAfter = data.type === 'DEBT' ? balanceBefore + data.amount : balanceBefore - data.amount;

      const movement = await tx.accountMovement.create({
        data: {
          clientId,
          saleId: data.saleId,
          userId: data.userId,
          type: data.type,
          amount: data.amount,
          balanceBefore,
          balanceAfter,
          description: data.description,
        },
      });

      await tx.client.update({
        where: { id: clientId },
        data: { balance: balanceAfter },
      });

      return movement;
    });
  }

  async remove(id: string) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Delete all current account movements for this client
      await tx.accountMovement.deleteMany({ where: { clientId: id } });
      // 2. Dissociate the client from sales to preserve sales reports
      await tx.sale.updateMany({ where: { clientId: id }, data: { clientId: null } });
      // 3. Delete the client record
      return tx.client.delete({ where: { id } });
    });
  }
}
