import { BadRequestException } from '@nestjs/common';
import { monthRange } from './month-fund';

/**
 * La plata que no está en el cajón: lo cobrado por transferencia, Mercado Pago, tarjeta o QR
 * (pedido de Limpissimo 14/12: "en Tesorería veo el efectivo pero no las transferencias").
 *
 * Cada medio es una "cuenta". Entra lo cobrado con ese medio (ventas y cobros de cuenta corriente
 * COMPLETED, las devoluciones restan) y los ingresos a caja anotados con ese medio; sale lo pagado
 * a proveedores con ese medio, los gastos anotados con ese medio ("| METODO: TRANSFER") y las
 * comisiones pagadas por transferencia. El dueño ajusta el saldo al real (el del homebanking):
 * eso queda como un movimiento BALANCE en la fila fija `cuentas-medios` (estado FONDO, como la
 * caja del mes), con la etiqueta [cuenta:CODIGO]. La primera vez, ese ajuste es el saldo inicial.
 */
export const PAY_ACCOUNTS_ID = 'cuentas-medios';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Medio de pago → cuenta. null = efectivo, cuenta corriente u otra cosa que no es plata en una cuenta. */
export function accountOf(method?: string | null): string | null {
  const s = String(method || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  if (!s) return null;
  if (/EFECTIVO|^CASH$|^DEBT$|CUENTA ?CORRIENTE|^SALDO$|CONSUMO|^MIXED$|^MIXTO$|PUNTO|POINT|GIFT|^VALE|ACOPIO|^INTERNAL$/.test(s)) return null;
  if (/TRANSF|BANCO/.test(s)) return 'TRANSFER';
  if (/MERCADO ?PAGO|^MP$/.test(s)) return 'MERCADOPAGO';
  if (/CHEQUE|ECHEQ/.test(s)) return 'CHEQUE';
  return s.replace(/\s+/g, '_').slice(0, 40);
}

/** Medio anotado al final de la descripción de un gasto o ingreso: "… | METODO: TRANSFER" */
const methodInDescription = (d?: string | null) => /\|\s*METODO:\s*([^|]+)$/i.exec(d || '')?.[1]?.trim() || null;
const tagOf = (d?: string | null) => /^\[cuenta:([^\]]+)\]/.exec(d || '')?.[1] || null;

type Acc = { code: string; opening: number; income: number; out: number; adjustments: number; balance: number; lastAdjustAt: string | null; lines: any[] };

async function ensureRow(db: any, userId: string) {
  const found = await db.cashRegisterSession.findUnique({ where: { id: PAY_ACCOUNTS_ID }, select: { id: true, status: true } });
  if (found) {
    if (found.status !== 'FONDO') await db.cashRegisterSession.update({ where: { id: PAY_ACCOUNTS_ID }, data: { status: 'FONDO' } });
    return;
  }
  await db.cashRegisterSession.create({
    data: { id: PAY_ACCOUNTS_ID, userId, terminalName: 'Transferencias y tarjetas', openingAmount: 0, status: 'FONDO', openingNotes: 'Saldos de los medios de pago: no se abre ni se cierra' },
  }).catch(async (err: any) => {
    if (!(await db.cashRegisterSession.findUnique({ where: { id: PAY_ACCOUNTS_ID } }))) throw err;
  });
}

/** Todo lo que movió cada cuenta hasta `to` (sin incluir), separado en antes de `from` y dentro del período. */
async function flows(db: any, from: Date, to: Date) {
  const accs = new Map<string, Acc>();
  const acc = (code: string) => {
    let a = accs.get(code);
    if (!a) { a = { code, opening: 0, income: 0, out: 0, adjustments: 0, balance: 0, lastAdjustAt: null, lines: [] }; accs.set(code, a); }
    return a;
  };
  /** + entra, − sale. `line` solo para lo del período (el detalle del mes). */
  const add = (code: string | null, amount: number, at: Date, kind: 'in' | 'out' | 'adj', line?: any) => {
    if (!code || !amount) return;
    const a = acc(code);
    if (at < from) { a.opening += amount; return; }
    if (kind === 'adj') a.adjustments += amount;
    else if (amount >= 0) a.income += amount;
    else a.out += -amount;
    if (line) a.lines.push({ ...line, amount: round2(amount), at });
  };

  // 1. Cobrado (ventas y cobros de cuenta corriente). Agrupado por medio y por día para no traer todo.
  const before = await db.payment.groupBy({ by: ['method'], where: { sale: { status: 'COMPLETED', createdAt: { lt: from } } }, _sum: { amount: true } });
  for (const p of before) add(accountOf(p.method), Number(p._sum.amount) || 0, new Date(0), 'in');
  const inMonth = await db.payment.findMany({
    where: { sale: { status: 'COMPLETED', createdAt: { gte: from, lt: to } } },
    select: { method: true, amount: true, sale: { select: { createdAt: true, items: { select: { productId: true }, take: 1 } } } },
  });
  const sold = new Map<string, { code: string; sales: number; collections: number; refunds: number }>();
  for (const p of inMonth) {
    const code = accountOf(p.method);
    if (!code || !p.amount) continue;
    const a = acc(code);
    const cobro = p.sale?.items?.[0]?.productId === 'PAGO_CTA_CTE';
    if (p.amount >= 0) a.income += p.amount; else a.out += -p.amount;
    const s = sold.get(code) || { code, sales: 0, collections: 0, refunds: 0 };
    if (p.amount < 0) s.refunds += -p.amount; else if (cobro) s.collections += p.amount; else s.sales += p.amount;
    sold.set(code, s);
  }

  // 2. Pagos a proveedores con ese medio
  const sp = await db.supplierPayment.findMany({
    where: { createdAt: { lt: to }, NOT: { method: 'SALDO' } },
    select: { amount: true, method: true, createdAt: true, reference: true, supplier: { select: { name: true } } },
  });
  for (const p of sp) add(accountOf(p.method), -(Number(p.amount) || 0), p.createdAt, 'out', { kind: 'PROVEEDOR', text: `Pago a ${p.supplier?.name || 'proveedor'}${p.reference ? ` (${p.reference})` : ''}` });

  // 3. Gastos, retiros e ingresos anotados con un medio que no es efectivo (fuera de esta fila)
  const cm = await db.cashMovement.findMany({
    where: { createdAt: { lt: to }, description: { contains: 'METODO:' }, sessionId: { not: PAY_ACCOUNTS_ID } },
    select: { type: true, amount: true, description: true, createdAt: true },
  });
  for (const m of cm) {
    const code = accountOf(methodInDescription(m.description));
    if (!code) continue;
    const sign = m.type === 'INCOME' ? 1 : m.type === 'EXPENSE' || m.type === 'WITHDRAWAL' ? -1 : 0;
    if (!sign) continue;
    const text = String(m.description || '').split(' | METODO:')[0].replace(/^\[([^\]]+)\]\s*/, '$1: ');
    add(code, sign * (Number(m.amount) || 0), m.createdAt, sign > 0 ? 'in' : 'out', { kind: m.type === 'INCOME' ? 'INGRESO' : 'GASTO', text });
  }

  // 4. Comisiones pagadas por transferencia
  const cp = await db.sellerCommissionPayment.findMany({ where: { createdAt: { lt: to }, source: 'TRANSFER' }, select: { amount: true, createdAt: true } }).catch(() => []);
  for (const p of cp) add('TRANSFER', -(Number(p.amount) || 0), p.createdAt, 'out', { kind: 'COMISION', text: 'Comisión de vendedor' });

  // 5. Ajustes al saldo real
  const adj = await db.cashMovement.findMany({
    where: { sessionId: PAY_ACCOUNTS_ID, createdAt: { lt: to } },
    select: { type: true, amount: true, description: true, createdAt: true, user: { select: { fullName: true, username: true } } },
    orderBy: { createdAt: 'asc' },
  });
  for (const m of adj) {
    const code = tagOf(m.description);
    if (!code || m.type !== 'BALANCE') continue;
    add(code, Number(m.amount) || 0, m.createdAt, 'adj', { kind: 'AJUSTE', text: String(m.description || '').replace(/^\[cuenta:[^\]]+\]\s*/, ''), by: m.user?.fullName || m.user?.username || null });
    const a = acc(code);
    if (!a.lastAdjustAt || m.createdAt > new Date(a.lastAdjustAt)) a.lastAdjustAt = m.createdAt.toISOString();
  }

  return { accs, sold };
}

/** Saldo de cada medio en un mes ("2026-12"): con qué arrancó, qué entró, qué salió y cuánto hay. */
export async function readPayAccounts(db: any, month?: string) {
  const { from, to, key } = monthRange(month);
  const now = new Date();
  const { accs, sold } = await flows(db, from, to < now ? to : new Date(now.getTime() + 1000));
  const accounts = [...accs.values()]
    .map((a) => {
      const s = sold.get(a.code);
      const lines = [
        ...(s && s.sales ? [{ kind: 'VENTAS', text: 'Ventas cobradas con este medio', amount: round2(s.sales) }] : []),
        ...(s && s.collections ? [{ kind: 'COBROS', text: 'Cobros de cuentas corrientes', amount: round2(s.collections) }] : []),
        ...(s && s.refunds ? [{ kind: 'DEVOLUCIONES', text: 'Devoluciones', amount: round2(-s.refunds) }] : []),
        ...a.lines.sort((x, y) => +new Date(y.at) - +new Date(x.at)),
      ];
      return {
        code: a.code,
        opening: round2(a.opening), income: round2(a.income), out: round2(a.out), adjustments: round2(a.adjustments),
        balance: round2(a.opening + a.income - a.out + a.adjustments),
        lastAdjustAt: a.lastAdjustAt, lines,
      };
    })
    .filter((a) => a.opening || a.income || a.out || a.adjustments)
    .sort((x, y) => Math.abs(y.balance) - Math.abs(x.balance));
  return { month: key, accounts, total: round2(accounts.reduce((t, a) => t + a.balance, 0)) };
}

/** Saldo de hoy de una cuenta (para mostrarlo al pagar a un proveedor con ese medio). */
export async function payAccountBalance(db: any, method: string) {
  const code = accountOf(method);
  if (!code) return null;
  const { accounts } = await readPayAccounts(db);
  const a = accounts.find((x) => x.code === code);
  return { code, balance: a ? a.balance : 0, lastAdjustAt: a?.lastAdjustAt || null };
}

/** El dueño pone el saldo real de una cuenta (lo que dice el homebanking o Mercado Pago). */
export async function setPayAccountBalance(db: any, userId: string, method: string, real: number, notes?: string) {
  const code = accountOf(method);
  if (!code) throw new BadRequestException('Ese medio de pago no es una cuenta (el efectivo está en las cajas)');
  const value = Number(real);
  if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new BadRequestException('Monto inválido');
  const current = (await payAccountBalance(db, code))?.balance || 0;
  const diff = round2(value - current);
  if (Math.abs(diff) < 0.005) return { code, balance: current, diff: 0 };
  await ensureRow(db, userId);
  const fmt = (n: number) => `$${round2(n).toLocaleString('es-AR')}`;
  const extra = notes ? ` · ${String(notes).slice(0, 200)}` : '';
  await db.cashMovement.create({
    data: { sessionId: PAY_ACCOUNTS_ID, userId, type: 'BALANCE', amount: diff, description: `[cuenta:${code}] Saldo real ${fmt(value)} (el sistema decía ${fmt(current)})${extra}` },
  });
  return { code, balance: round2(value), diff };
}
