import { ThermalPaper } from '../../utils/thermalPaper';
import type { TicketWidth } from '../../utils/ticketLook';
import { money, qty } from '../mobile/ui';
import type { KitchenTicket, DiningOrder } from './gastroApi';
import { fullName } from './names';

const hour = (d: string | Date) => new Date(d).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

/** La comanda: lo que lee el cocinero a un metro. Mesa enorme, cantidad y plato grandes, aclaraciones marcadas. */
export function drawComanda(t: KitchenTicket, width: TicketWidth, stationName?: string): HTMLCanvasElement {
  const p = new ThermalPaper(width);
  if (t.kind === 'ANULA') p.banner('ANULADO', { size: 'gigante' }).space(6);
  if (t.kind === 'TEST') p.banner('PRUEBA', { size: 'grande' }).space(6);
  if (t.copies > 0) p.banner('REIMPRESIÓN', { size: 'media' }).space(6);
  p.text(t.title.toUpperCase(), { size: 'gigante', align: 'center' });
  p.space(4).row(`${stationName || 'Comanda'}${t.number ? ` N° ${t.number}` : ''}`, hour(t.createdAt), { size: 'media' });
  if (t.subtitle) p.text(t.subtitle, { size: 'normal' });
  p.line();
  t.lines.forEach((l, i) => {
    if (i) p.space(10);
    const x0 = p.item(qty(l.quantity), l.name, { size: 'grande', strike: t.kind === 'ANULA' });
    for (const e of l.extras || []) p.note(`+ ${e}`, x0);
    if (l.note) p.note(l.note.toUpperCase(), x0);
  });
  p.line();
  if (t.notes) p.text(t.notes, { size: 'media' }).line();
  const total = t.lines.reduce((s, l) => s + l.quantity, 0);
  if (t.lines.length > 1) p.text(`${qty(total)} en total`, { size: 'normal', align: 'right' });
  return p.toCanvas();
}

/** La cuenta que se lleva a la mesa. No es factura: lo dice. */
export function drawBill(o: DiningOrder, width: TicketWidth, opts: { storeName: string; address?: string; tipPct?: number; split?: number; promos?: { name: string; discount: number }[] }): HTMLCanvasElement {
  const p = new ThermalPaper(width);
  p.text(opts.storeName.toUpperCase(), { size: 'grande', align: 'center' });
  if (opts.address) p.text(opts.address, { size: 'chica', align: 'center', bold: false });
  p.space(6).text(o.label, { size: 'grande', align: 'center' });
  p.row(new Date().toLocaleDateString('es-AR'), hour(new Date()), { size: 'chica', bold: false });
  const who = [o.guests ? `${o.guests} ${o.guests === 1 ? 'persona' : 'personas'}` : '', o.userName ? `Atendió ${o.userName}` : ''].filter(Boolean).join(' · ');
  if (who) p.text(who, { size: 'chica', bold: false });
  if (o.address) p.text(`Entregar en: ${o.address}`, { size: 'normal' });
  p.line(true);
  for (const g of groupItems(o)) {
    p.row(`${qty(g.quantity)} x ${g.name}`, money(g.quantity * g.unitPrice), { size: 'normal' });
    if (g.quantity !== 1) p.text(`${money(g.unitPrice)} c/u`, { size: 'chica', bold: false, indent: 28 });
  }
  for (const d of opts.promos || []) p.row(d.name, `-${money(d.discount)}`, { size: 'normal' });
  p.line();
  const total = Math.max(0, o.total - (opts.promos || []).reduce((t, d) => t + d.discount, 0));
  p.row('TOTAL', money(total), { size: 'grande' });
  if (o.paidTotal > 0) p.text(`Ya pagado: ${money(o.paidTotal)}`, { size: 'normal', align: 'right' });
  if (opts.split && opts.split > 1) p.row(`Entre ${opts.split}`, `${money(Math.ceil(total / opts.split))} c/u`, { size: 'media' });
  if (opts.tipPct) {
    // Con la propina ya sumada: el cliente no tiene que hacer la cuenta
    const withTip = total + Math.round(total * opts.tipPct / 100);
    p.line();
    p.row(`Propina sugerida (${opts.tipPct}%)`, money(withTip - total), { size: 'normal' });
    p.row('Total con propina', money(withTip), { size: 'media' });
    if (opts.split && opts.split > 1) p.row(`Entre ${opts.split}, con propina`, `${money(Math.ceil(withTip / opts.split))} c/u`, { size: 'normal' });
    p.text('La propina es voluntaria', { size: 'chica', align: 'center', bold: false });
  }
  p.space(8).text('Documento no válido como factura', { size: 'chica', align: 'center', bold: false });
  p.text('¡Gracias por venir!', { size: 'normal', align: 'center' });
  return p.toCanvas();
}

/** Lo que falta cobrar, junto por producto y precio (dos cafés pedidos en dos veces = 2 cafés) */
export function groupItems(o: Pick<DiningOrder, 'items'>) {
  const map = new Map<string, { productId: string; name: string; unitPrice: number; quantity: number; ids: { id: string; qty: number }[]; categoryId?: string | null; item: DiningOrder['items'][number] }>();
  for (const i of o.items) {
    const left = Math.round((i.quantity - i.paidQty) * 1000) / 1000;
    if (i.voidedAt || left <= 0) continue;
    const name = fullName(i);
    const key = `${i.productId}|${i.unitPrice}|${name}`;
    const g = map.get(key) || { productId: i.productId, name, unitPrice: i.unitPrice, quantity: 0, ids: [], categoryId: i.categoryId, item: i };
    g.quantity = Math.round((g.quantity + left) * 1000) / 1000;
    g.ids.push({ id: i.id, qty: left });
    map.set(key, g);
  }
  return [...map.values()];
}

/** El cierre del turno de un mozo, para firmar */
export function drawShift(r: { name: string; tables: number; guests: number; sold: number; voided: number; voids: number; tips: Record<string, number>; tipsTotal: number; tipsOwed: number; cash: number }, day: string, width: TicketWidth, methods: readonly { id: string; label: string }[]): HTMLCanvasElement {
  const p = new ThermalPaper(width);
  p.text(`CIERRE DE ${r.name.toUpperCase()}`, { size: 'grande', align: 'center' });
  p.text(day.split('-').reverse().join('/'), { size: 'normal', align: 'center', bold: false }).line();
  p.row('Mesas', String(r.tables), { size: 'normal' }).row('Personas', String(r.guests), { size: 'normal' }).row('Cargó', money(r.sold), { size: 'normal' });
  if (r.voids) p.row(`Anulado (${r.voids})`, money(r.voided), { size: 'normal' });
  p.line();
  for (const m of methods) if (r.tips[m.id]) p.row(`Propinas ${m.label.toLowerCase()}`, money(r.tips[m.id]), { size: 'normal' });
  p.row('Propinas en total', money(r.tipsTotal), { size: 'media' });
  if (r.tipsOwed) p.row('El local le paga', money(r.tipsOwed), { size: 'media' });
  if (r.cash) p.row('Efectivo que rinde', money(r.cash), { size: 'media' });
  p.space(30).text('Firma: ______________________', { size: 'normal' });
  return p.toCanvas();
}
