import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { FirebaseSyncService } from '../products/firebase-sync.service';

/**
 * Mercadería que el proveedor facturó y no entregó. Al confirmar la boleta entra al stock solo lo que
 * llegó, la deuda queda por lo facturado y la diferencia queda acá como reclamo abierto hasta que:
 *  - RECEIVED: la trajeron (suma stock, no cambia costos ni deuda)
 *  - CREDITED: queda a favor (nota de crédito cargada, o un crédito que baja la deuda)
 *  - SETTLED: ya lo arreglaron por afuera (otra boleta más barata, efectivo): solo se cierra
 *  - CANCELLED: no se reclama, o la compra se borró
 * Tabla supplier_claims (ver prisma.service): se sincroniza sola. Las cantidades van en unidades.
 */
export type ClaimClose = 'RECEIVED' | 'CREDITED' | 'SETTLED' | 'CANCELLED';
export const AUTO_CREDIT = 'credito por faltante';
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export interface NewClaim {
  supplierId: string; purchaseId: string; productId: string | null; productName: string;
  invoiceNumber?: string | null; quantity: number; unitCost: number;
}

export async function addClaim(tx: any, c: NewClaim) {
  const now = Date.now();
  await tx.$executeRawUnsafe(
    `INSERT INTO supplier_claims (id, supplier_id, purchase_id, product_id, product_name, invoice_number, quantity, unit_cost, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)`,
    randomUUID(), c.supplierId, c.purchaseId, c.productId, String(c.productName || 'Producto').slice(0, 200), c.invoiceNumber || null, c.quantity, c.unitCost, now, now,
  );
}

/**
 * Una compra se borró o se deshizo: sus reclamos abiertos se caen y el crédito que generaron también.
 * Si lo que se borró es el crédito (o la nota de crédito) que cerró un reclamo, el reclamo se reabre.
 */
export async function dropPurchaseClaims(tx: any, purchaseId: string) {
  const now = Date.now();
  const auto: { ref: string }[] = await tx.$queryRawUnsafe(
    `SELECT c.resolved_ref AS ref FROM supplier_claims c JOIN purchases p ON p.id = c.resolved_ref
     WHERE c.purchase_id = ? AND c.status = 'CREDITED' AND p.doc_type = ?`, purchaseId, AUTO_CREDIT,
  );
  for (const { ref } of auto) await tx.purchase.delete({ where: { id: ref } });
  if (auto.length) {
    await tx.$executeRawUnsafe(
      `UPDATE supplier_claims SET status = 'CANCELLED', resolved_ref = NULL, resolved_at = ?, updated_at = ? WHERE resolved_ref IN (${auto.map(() => '?').join(',')})`,
      now, now, ...auto.map((a) => a.ref),
    );
  }
  await tx.$executeRawUnsafe(`UPDATE supplier_claims SET status = 'CANCELLED', resolved_at = ?, updated_at = ? WHERE purchase_id = ? AND status = 'OPEN'`, now, now, purchaseId);
  await tx.$executeRawUnsafe(`UPDATE supplier_claims SET status = 'OPEN', resolved_ref = NULL, resolved_at = NULL, updated_at = ? WHERE resolved_ref = ? AND status = 'CREDITED'`, now, purchaseId);
}

/** La nota de crédito confirmada cierra los reclamos elegidos (solo los abiertos de ese proveedor) */
export async function creditClaims(tx: any, ids: unknown, supplierId: string, ref: string): Promise<number> {
  const list = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean).slice(0, 200);
  if (!list.length) return 0;
  const now = Date.now();
  return tx.$executeRawUnsafe(
    `UPDATE supplier_claims SET status = 'CREDITED', resolved_ref = ?, resolved_at = ?, updated_at = ?
     WHERE status = 'OPEN' AND supplier_id = ? AND id IN (${list.map(() => '?').join(',')})`, ref, now, now, supplierId, ...list,
  );
}

@Injectable()
export class SupplierClaimsService {
  constructor(private prisma: PrismaService, private firebaseSync: FirebaseSyncService) {}

  /** Reclamos abiertos, los más viejos primero, con el proveedor y su teléfono */
  async open(supplierId?: string) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT c.id, c.supplier_id AS supplierId, s.name AS supplierName, s.phone AS supplierPhone, c.purchase_id AS purchaseId, c.product_id AS productId,
              COALESCE(p.name, c.product_name) AS productName, c.invoice_number AS invoiceNumber, CAST(c.quantity AS REAL) AS quantity,
              CAST(c.unit_cost AS REAL) AS unitCost, CAST(c.created_at AS REAL) AS createdAt, CAST(c.sent_at AS REAL) AS sentAt
       FROM supplier_claims c LEFT JOIN suppliers s ON s.id = c.supplier_id LEFT JOIN products p ON p.id = c.product_id
       WHERE c.status = 'OPEN' ${supplierId ? 'AND c.supplier_id = ?' : ''} ORDER BY c.created_at ASC LIMIT 500`, ...(supplierId ? [supplierId] : []),
    );
    return rows.map((r) => ({ ...r, supplierName: r.supplierName || 'Proveedor', quantity: Number(r.quantity), unitCost: Number(r.unitCost), amount: r2(r.quantity * r.unitCost) }));
  }

  /** Se abrió el WhatsApp con el reclamo: queda la fecha, para saber cuáles ya se pidieron */
  async markSent(ids: unknown) {
    const list = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean).slice(0, 200);
    if (list.length) await this.prisma.$executeRawUnsafe(`UPDATE supplier_claims SET sent_at = ?, updated_at = ? WHERE status = 'OPEN' AND id IN (${list.map(() => '?').join(',')})`, Date.now(), Date.now(), ...list);
    return { ok: true };
  }

  /** Cierra un reclamo, entero o una parte (trajeron 1 de los 2): el resto sigue abierto */
  async close(id: string, how: ClaimClose, userId: string, quantity?: number) {
    if (!['RECEIVED', 'CREDITED', 'SETTLED', 'CANCELLED'].includes(how)) throw new BadRequestException('No se entendió cómo se resolvió el reclamo.');
    let synced: any = null;
    const out = await this.prisma.$transaction(async (tx) => {
      const [c] = await tx.$queryRawUnsafe<any[]>(
        `SELECT id, supplier_id AS supplierId, purchase_id AS purchaseId, product_id AS productId, product_name AS productName, invoice_number AS invoiceNumber,
                CAST(quantity AS REAL) AS quantity, CAST(unit_cost AS REAL) AS unitCost, CAST(created_at AS REAL) AS createdAt, status FROM supplier_claims WHERE id = ?`, id);
      if (!c) throw new NotFoundException('Ese reclamo ya no está.');
      if (c.status !== 'OPEN') throw new BadRequestException('Ese reclamo ya estaba resuelto.');
      const all = Number(c.quantity);
      const qty = quantity === undefined || quantity === null ? all : Number(quantity);
      if (!(qty > 0) || qty > all + 1e-9) throw new BadRequestException(`La cantidad tiene que ser entre 1 y ${all}.`);
      const now = Date.now();
      let ref: string | null = null;

      if (how === 'RECEIVED') {
        const p: any = c.productId ? await tx.product.findUnique({ where: { id: c.productId }, include: { category: true } }) : null;
        if (!p) throw new BadRequestException('Este producto no está cargado en Ventra: dalo de alta con su stock y después cerrá el reclamo con "Ya lo arreglamos".');
        const { stock: after } = await tx.product.update({ where: { id: p.id }, data: { stock: { increment: qty } }, select: { stock: true } });
        // Misma referencia que la compra: si después se deshace o se borra, también saca estas unidades
        await tx.inventoryMovement.create({ data: { productId: p.id, userId, type: 'ENTRY', quantity: qty, stockBefore: after - qty, stockAfter: after, reason: 'Llegó lo que faltaba de una boleta', reference: `Compra #${c.purchaseId}` } });
        synced = { ...p, stock: after };
      } else if (how === 'CREDITED') {
        const amount = r2(qty * Number(c.unitCost));
        if (!(amount > 0)) throw new BadRequestException('Este renglón no tenía precio: no hay importe para descontar.');
        const credit = await (tx as any).purchase.create({ data: {
          supplierId: c.supplierId, userId, total: -amount, status: 'COMPLETED', paymentStatus: 'OWED',
          notes: `Crédito por mercadería que no llegó: ${qty} × ${c.productName}${c.invoiceNumber ? ` (boleta ${c.invoiceNumber})` : ''}.`,
        } });
        await tx.$executeRawUnsafe(`UPDATE purchases SET doc_type = ? WHERE id = ?`, AUTO_CREDIT, credit.id);
        ref = credit.id;
      }

      if (qty < all - 1e-9) {
        // Una parte: lo resuelto queda en un renglón propio y el reclamo sigue por lo que resta
        await tx.$executeRawUnsafe(
          `INSERT INTO supplier_claims (id, supplier_id, purchase_id, product_id, product_name, invoice_number, quantity, unit_cost, status, resolved_ref, resolved_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          randomUUID(), c.supplierId, c.purchaseId, c.productId, c.productName, c.invoiceNumber, qty, Number(c.unitCost), how, ref, now, Number(c.createdAt), now,
        );
        await tx.$executeRawUnsafe(`UPDATE supplier_claims SET quantity = ?, updated_at = ? WHERE id = ?`, Math.round((all - qty) * 1000) / 1000, now, id);
      } else {
        await tx.$executeRawUnsafe(`UPDATE supplier_claims SET status = ?, resolved_ref = ?, resolved_at = ?, updated_at = ? WHERE id = ?`, how, ref, now, now, id);
      }
      return { ok: true, remaining: Math.max(0, Math.round((all - qty) * 1000) / 1000) };
    });
    if (synced) {
      this.firebaseSync?.syncProductToFirestore(synced.barcode || synced.id, synced.stock, synced.salePrice, {
        name: synced.name, description: synced.description || '', categoryName: synced.category?.name || 'Varios', minStock: synced.minStock, imageUrl: synced.imageUrl || '',
      })?.catch?.(() => {});
    }
    return out;
  }
}
