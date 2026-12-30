// Caja por profesional y caja general de la agenda (services/agendaCash.ts)
//   npm run test:agenda-caja
import assert from 'assert';
import { cashGeneral, cashRows, moneyIn, toResolve, unpaidSoFar, type CashClosing } from '../src/services/agendaCash';
import { heldTip, onlineTip, paidOnlineAll, payoutFor, startAtMs, tipAmount, tipsOf, type Booking } from '../src/services/agendaCore';

let ok = 0, bad = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`ok    ${name}`); } catch (e: any) { bad++; console.log(`FALLA ${name}\n      ${e.message}`); } };
const day = '2026-12-24', from = startAtMs(day, 0), to = startAtMs(day, 1440);
const at = (ms: number) => ({ toMillis: () => ms });
let n = 0;
const bk = (staffId: string, extra: Partial<Booking>): Booking => ({ id: String(++n), kind: 'booking', dateKey: day, startMin: 600, endMin: 645, staffId, staffName: staffId, price: 10000, status: 'DONE', ...extra } as Booking);
const paid = (staffId: string, method: string, amount: number, min = 700) => bk(staffId, { payment: { method, amount, at: at(startAtMs(day, min)) } });
const list = [
  paid('Diego', 'Efectivo', 10000), paid('Diego', 'Efectivo', 5000), paid('Diego', 'Transferencia', 8000),
  paid('Sofi', 'Efectivo', 12000), bk('Sofi', { deposit: { status: 'paid', amount: 7000, paidAt: at(from + 1) } }),
  bk('Sofi', { deposit: { status: 'paid', amount: 9000, paidAt: at(from + 1), refundNeeded: true }, status: 'CANCELLED' }),
  bk('Diego', { payment: { method: 'Efectivo', amount: 99999, at: at(to) } }), // las 0 h del día siguiente
];
const cl = (staffId: string, expected: number, counted: number): CashClosing => ({ id: `${day}_${staffId}`, dateKey: day, staffId, staffName: staffId, expected, counted, by: 'pro' });
const of = (rows: ReturnType<typeof cashRows>, id: string) => rows.find((r) => r.staffId === id)!;

t('cada uno con su efectivo, sin mezclar', () => {
  const r = cashRows(list, [], from, to);
  assert.deepStrictEqual([of(r, 'Diego').cash, of(r, 'Diego').total, of(r, 'Diego').turns], [15000, 23000, 3]);
  assert.deepStrictEqual([of(r, 'Sofi').cash, of(r, 'Sofi').total], [12000, 19000]);
});
t('lo online para devolver no suma, y la medianoche es del día siguiente', () => {
  assert.strictEqual(moneyIn(list[5], from, to).refund, 9000);
  assert.strictEqual(moneyIn(list[6], from, to).pay, null);
});
t('sin cerrar no hay diferencia; cerrar uno no cierra al otro', () => {
  const r = cashRows(list, [cl('Diego', 15000, 14000)], from, to);
  assert.strictEqual(of(r, 'Diego').diff, -1000);
  assert.strictEqual(of(r, 'Sofi').diff, null);
  assert.deepStrictEqual(cashGeneral(r).open, ['Sofi']);
});
t('la general suma lo de todos y el efectivo del local', () => {
  const g = cashGeneral(cashRows(list, [cl('Diego', 15000, 14000), cl('Sofi', 12000, 12500)], from, to), 3000);
  assert.deepStrictEqual([g.cash, g.counted, g.diff, g.closed, g.open.length], [30000, 26500, -500, 2, 0]);
});
t('un cobro después de cerrar se avisa y no cambia lo que contó', () => {
  const r = of(cashRows([...list, paid('Diego', 'Efectivo', 4000, 1300)], [cl('Diego', 15000, 15000)], from, to), 'Diego');
  assert.deepStrictEqual([r.diff, r.changed], [0, 4000]);
});
t('pasar un cobro de efectivo a transferencia después de cerrar también se avisa', () => {
  const moved = list.map((b, i) => (i === 0 ? { ...b, payment: { ...b.payment!, method: 'Transferencia' } } : b));
  assert.strictEqual(of(cashRows(moved, [cl('Diego', 15000, 15000)], from, to), 'Diego').changed, -10000);
});
t('quien cerró sin cobrar nada igual aparece', () => assert.strictEqual(of(cashRows([], [cl('Leo', 0, 0)], from, to), 'Leo').diff, 0));
t('sin cobrar: los ya empezados, no los que faltan ni los cancelados', () => {
  const u = [bk('Diego', {}), bk('Diego', { status: 'CONFIRMED', startMin: 900 }), bk('Diego', { status: 'CONFIRMED', startMin: 500 }), bk('Diego', { status: 'CANCELLED' }), bk('Diego', { status: 'NO_SHOW' })];
  assert.strictEqual(unpaidSoFar(u, day, 800).length, 2);
});
t('para resolver al cerrar: sin marcar (aunque ya esté pago online) o atendido sin cobrar, por hora', () => {
  const u = [
    bk('Diego', { id: 'tarde', status: 'CONFIRMED', startMin: 700 }), bk('Diego', { id: 'sin-cobrar', status: 'DONE', startMin: 540 }), bk('Diego', { id: 'futuro', status: 'CONFIRMED', startMin: 900 }),
    bk('Diego', { id: 'pago-online', status: 'CONFIRMED', startMin: 600, deposit: { status: 'paid', amount: 99999999 } as any }), bk('Diego', { id: 'falto', status: 'NO_SHOW', startMin: 500 }),
    bk('Diego', { id: 'cancelo', status: 'CANCELLED', startMin: 500 }), bk('Diego', { id: 'gratis', status: 'DONE', price: 0, startMin: 500 }), bk('Diego', { id: 'bloqueo', kind: 'block', startMin: 500 } as any),
  ];
  assert.deepStrictEqual(toResolve(u, day, 800).map((b) => b.id), ['sin-cobrar', 'pago-online', 'tarde']);
});
// ── Propinas ──
const tipped = (staffId: string, method: string, tip: number, tipCash?: 'staff' | 'till') => bk(staffId, { payment: { method, amount: 10000, tip, tipCash, at: at(startAtMs(day, 700)) } });
t('propina: la que se lleva no va a la caja; la que queda sí; nunca suma a lo cobrado', () => {
  const r = of(cashRows([tipped('Diego', 'Efectivo', 1000, 'staff'), tipped('Diego', 'Efectivo', 2000, 'till'), tipped('Diego', 'Transferencia', 3000, 'staff')], [], from, to), 'Diego');
  assert.deepStrictEqual([r.total, r.cash, r.tips, r.tipsTill], [30000, 22000, 6000, 2000]);
});
t('propina: si se corrige el medio de pago, cambia quién la tiene', () => {
  const b = tipped('Diego', 'Efectivo', 1000, 'staff');
  assert.strictEqual(heldTip(b), 0);
  assert.strictEqual(heldTip({ ...b, payment: { ...b.payment!, method: 'Débito' } }), 1000);
});
t('propina: entera para el profesional, sin tocar la comisión ni el alquiler', () => {
  const l = [tipped('Diego', 'Efectivo', 1000, 'staff'), tipped('Diego', 'Débito', 2000), bk('Diego', { deposit: { status: 'paid', amount: 10000, paidAmount: 10000, tip: 1500 } })];
  const p = payoutFor({ mode: 'commission', pct: 50 }, l, day, day), sin = payoutFor({ mode: 'commission', pct: 50 }, l.map((b) => ({ ...b, payment: b.payment && { ...b.payment, tip: 0 }, deposit: b.deposit && { ...b.deposit, tip: 0 } })), day, day);
  assert.deepStrictEqual([p.revenue, p.toStaff, p.tips, p.tipsHeld], [sin.revenue, sin.toStaff, 4500, 3500]);
});
t('propina online: si hay que devolver el turno, se devuelve con la propina', () => {
  const b = bk('Diego', { status: 'CANCELLED', deposit: { status: 'paid', amount: 10000, paidAmount: 10000, tip: 1500, refundNeeded: true, paidAt: at(from + 1) } });
  assert.deepStrictEqual([onlineTip(b), paidOnlineAll(b), moneyIn(b, from, to).refund, moneyIn(b, from, to).tipOnline], [0, 11500, 11500, 0]);
});
t('pagó dos veces: el turno sigue cobrado y lo repetido va a devolver; devuelto o desconocido no suma', () => {
  const dep = { status: 'paid', amount: 10000, paidAmount: 10000, paidAt: at(from + 1) };
  const dos = moneyIn(bk('Diego', { status: 'DONE', deposit: { ...dep, extraPayments: [{ id: '2', amount: 10000, at: from + 2 }] } }), from, to);
  assert.deepStrictEqual([dos.online, dos.refund, dos.amount], [10000, 10000, 10000]);
  const cancelado = moneyIn(bk('Diego', { status: 'CANCELLED', deposit: { ...dep, refundNeeded: true, extraPayments: [{ id: '2', amount: 10000, at: from + 2 }] } }), from, to);
  assert.deepStrictEqual([cancelado.online, cancelado.refund, cancelado.amount], [0, 20000, 0]);
  const devuelto = moneyIn(bk('Diego', { status: 'CANCELLED', deposit: { ...dep, status: 'refunded', refundedAmount: 10000 } }), from, to);
  assert.deepStrictEqual([devuelto.online, devuelto.refund, devuelto.amount], [0, 0, 0]);
});
t('propinas apagadas de entrada; porcentajes vacíos o repetidos no aparecen', () => {
  assert.strictEqual(tipsOf({}), null); assert.strictEqual(tipsOf({ tips: { enabled: false, options: [10], cash: 'staff' } }), null);
  assert.deepStrictEqual(tipsOf({ tips: { enabled: true, options: [10, 0, 10, 80], cash: 'till' } })!.options, [10]);
  assert.strictEqual(tipAmount(18000, 15), 2700);
});
console.log(`\n${ok} bien, ${bad} mal`);
process.exit(bad ? 1 : 0);
