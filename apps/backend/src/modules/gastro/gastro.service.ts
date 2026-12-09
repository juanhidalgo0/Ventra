import { Injectable, BadRequestException, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../database/prisma.service';
import { EventsGateway } from '../../websockets/events.gateway';
import { AiService } from '../ai/ai.service';
import { COVER_PRODUCT, createTickets, readConfig, r2, r3, stationResolver, type ComandaLine, type GastroConfig } from './dining';
import { COURSES, DAY_RE, RES_STATUS, TIP_METHODS, arDay, buildReport, buildShift, cleanAllergens, cleanWaiters, courseOf, ingredientShortage, readSoldOut, writeSoldOut } from './restaurant';

export interface Actor { sub: string; username?: string; role?: string; workRole?: string | null }
/** Sector aparte: las cuentas que piden los mozos, por la impresora de la caja */
const BILL_STATION = 'cuenta';
const ID_RE = /^[\w-]{8,64}$/;
/** Más que esto, un pedido del QR no entra solo aunque esté elegido */
const QR_AUTO_MAX = 20;
const clean = (v: any, max: number) => (v === null || v === undefined ? null : String(v).trim().slice(0, max) || null);
const parse = (raw: any, fallback: any) => { try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; } };
const people = (n: any) => Math.max(0, Math.min(99, Math.round(Number(n) || 0)));
const tableLabel = (name: string) => (/^\d+$/.test(name.trim()) ? `Mesa ${name.trim()}` : name.trim());

const groupsFor = (cfg: GastroConfig, product: any) =>
  cfg.extraGroups.filter((g) => g.active !== false && !g.excludeIds?.includes(product.id) && (g.productIds?.includes(product.id) || g.categories?.includes(product.category?.name)));

/** Extras elegidos, con el precio de la configuración (nunca el que manda la pantalla) */
function pickExtras(cfg: GastroConfig, product: any, chosen: any): { name: string; price: number }[] {
  if (!Array.isArray(chosen) || !chosen.length) return [];
  const want = new Set(chosen.map(String));
  return groupsFor(cfg, product)
    .flatMap((g) => g.options.filter((o) => want.has(`${g.id}:${o.id}`)).slice(0, Math.max(1, g.max || 1)))
    .map((o) => ({ name: o.name, price: Number(o.price) || 0 }));
}

/** Para comparar nombres de mesa: sin tildes, mayúsculas ni signos (la tienda saca los signos del link) */
export const tableKey = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w -]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** La mesa del QR: "Mesa 4" o el nombre ("Barra 2"). Pedidos de antes cortaban el nombre en 12 letras. */
export function findQrTable(cfg: GastroConfig, raw: string) {
  const want = tableKey(String(raw || '').replace(/^mesa\s+/i, ''));
  if (!want) return null;
  const all = cfg.areas.flatMap((a) => a.tables);
  const exact = all.find((t) => tableKey(t.name) === want || tableKey(tableLabel(t.name)) === want);
  if (exact) return exact;
  const cut = all.filter((t) => want.length >= 12 && tableKey(t.name).slice(0, 12) === want.slice(0, 12));
  return cut.length === 1 ? cut[0] : null;
}

/**
 * Agregados de un pedido de la tienda, como los entiende el salón: por su id y, en pedidos sin id,
 * por el nombre. Lo que el salón no tiene cargado va aparte con el precio que vio el cliente.
 */
export function matchStoreExtras(cfg: GastroConfig, product: any, extras: any): { keys: string[]; custom: { name: string; price: number }[] } {
  const keys: string[] = [], custom: { name: string; price: number }[] = [];
  if (!Array.isArray(extras)) return { keys, custom };
  const groups = groupsFor(cfg, product);
  for (const e of extras.slice(0, 20)) {
    const name = String(e?.name || '').trim().slice(0, 80);
    const byId = typeof e?.id === 'string' && groups.some((g) => g.options.some((o) => `${g.id}:${o.id}` === e.id)) ? e.id : null;
    const g = byId ? null : groups.find((x) => x.options.some((o) => tableKey(o.name) === tableKey(name)));
    const key = byId || (g ? `${g.id}:${g.options.find((o) => tableKey(o.name) === tableKey(name))!.id}` : null);
    if (key) { if (!keys.includes(key)) keys.push(key); } else if (name) custom.push({ name, price: Math.min(1_000_000, Math.max(0, r2(e?.price))) });
  }
  return { keys, custom };
}

/**
 * Salón de restaurantes: mesas abiertas, pedidos para llevar o delivery sin cobrar y las comandas.
 *
 * El mozo carga desde su celular y la caja cobra la misma mesa. Cada cosa pedida es una fila
 * propia, así dos que cargan a la vez (aun desde equipos distintos) no se pisan. Los ids los pone la
 * pantalla: si el wifi corta y se reenvía, no se duplica. Los precios los pone el servidor.
 */
@Injectable()
export class GastroService {
  constructor(private prisma: PrismaService, private events: EventsGateway, private ai: AiService) {}
  /** Lo que falta de ingredientes: se calcula cada 30 s como mucho (el salón pregunta cada 4) */
  private shortCache: { at: number; value: Awaited<ReturnType<typeof ingredientShortage>> } | null = null;
  private get db(): any { return this.prisma as any; }

  config() { return readConfig(this.db); }

  async saveConfig(patch: Partial<GastroConfig>) {
    const cfg = { ...(await readConfig(this.db)), ...(patch && typeof patch === 'object' ? patch : {}) };
    if (!Array.isArray(cfg.areas) || !Array.isArray(cfg.stations) || !cfg.stations.length) throw new BadRequestException('Tiene que haber al menos un sector');
    const value = JSON.stringify({
      areas: cfg.areas, stations: cfg.stations, categoryStation: cfg.categoryStation || {}, coverPrice: Math.max(0, Number(cfg.coverPrice) || 0),
      tipPct: Math.min(100, Math.max(0, Number(cfg.tipPct) || 0)), counterComanda: !!cfg.counterComanda,
      voidPin: ['mozo', 'all', 'none'].includes(cfg.voidPin) ? cfg.voidPin : 'mozo', extraGroups: Array.isArray(cfg.extraGroups) ? cfg.extraGroups : [],
      qrAuto: ['manual', 'open', 'always'].includes(cfg.qrAuto) ? cfg.qrAuto : 'manual',
      allergens: cleanAllergens(cfg.allergens), autoSoldOut: !!cfg.autoSoldOut,
      waiters: cleanWaiters(cfg.waiters), kitchenScreen: !!cfg.kitchenScreen, passScreen: !!cfg.passScreen, courses: !!cfg.courses,
    });
    this.shortCache = null;
    if (value.length > 200_000) throw new BadRequestException('La configuración es demasiado grande');
    await this.db.storeSetting.upsert({ where: { id: 'gastro' }, create: { id: 'gastro', value }, update: { value } });
    this.changed('order');
    return this.config();
  }

  private changed(kind: 'order' | 'kitchen', id?: string) { try { this.events.emitGastro({ kind, id }); } catch { /* sin pantallas */ } }

  // ── Mesas ──

  private shape(o: any, items: any[]) {
    const its = items.map((i) => ({ ...i, extras: parse(i.extras, []), half: parse(i.half, null) }));
    const due = its.filter((i) => !i.voidedAt).reduce((t, i) => t + Math.max(0, i.quantity - i.paidQty) * i.unitPrice, 0);
    return { ...o, items: its, total: r2(due) };
  }

  /** Todo lo abierto, con lo pedido y las comandas listas para llevar a la mesa */
  async state() {
    await this.heal();
    const orders: any[] = await this.db.diningOrder.findMany({ where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' } });
    const ids = orders.map((o) => o.id);
    const items: any[] = ids.length ? await this.db.diningItem.findMany({ where: { orderId: { in: ids } }, orderBy: { createdAt: 'asc' } }) : [];
    const ready: any[] = ids.length ? await this.db.kitchenTicket.findMany({ where: { orderId: { in: ids }, status: 'LISTO' }, select: { id: true, orderId: true } }) : [];
    const failing = await this.db.kitchenTicket.count({ where: { printedAt: null, printError: { not: null }, status: 'PENDIENTE', createdAt: { gt: new Date(Date.now() - 3 * 3600_000) } } });
    const reservations: any[] = await this.db.tableReservation.findMany({ where: { date: arDay(), status: 'BOOKED' }, orderBy: { time: 'asc' } });
    const short = await this.shortage();
    return {
      /** Platos con receta a los que no les alcanzan los ingredientes, y qué reponer */
      short: short?.short || {}, restock: short?.restock || [],
      orders: orders.map((o) => ({ ...this.shape(o, items.filter((i) => i.orderId === o.id)), ready: ready.filter((t) => t.orderId === o.id).length })),
      printFailing: failing,
      soldOut: Object.keys(await readSoldOut(this.db)),
      reservations,
      /** Quiénes pueden atender una mesa: los de la lista y los usuarios con puesto Mozo */
      waiters: await this.waiterNames(),
    };
  }

  private async waiterNames(cfg?: GastroConfig): Promise<string[]> {
    const list = (cfg || (await this.config())).waiters || [];
    const users: any[] = await this.db.user.findMany({ where: { workRole: 'MOZO', isActive: true }, select: { fullName: true, username: true } });
    const out: string[] = [];
    for (const n of [...list, ...users.map((u) => u.fullName || u.username)]) if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n);
    return out;
  }

  /** El mozo que atiende: el que eligió la caja (de la lista) o el que abrió la mesa. Un mozo siempre se anota a sí mismo */
  private async waiterFor(data: any, user: Actor, cfg: GastroConfig): Promise<{ userId: string | null; userName: string | null }> {
    const wanted = clean(data?.waiter, 60);
    if (!wanted || user.workRole === 'MOZO') return { userId: user.sub, userName: await this.nameOf(user) };
    const name = (await this.waiterNames(cfg)).find((n) => n.toLowerCase() === wanted.toLowerCase());
    if (!name) throw new BadRequestException(`${wanted} no está en la lista de mozos`);
    const u = await this.db.user.findFirst({ where: { OR: [{ fullName: name }, { username: name }] }, select: { id: true } });
    return { userId: u?.id || null, userName: name };
  }

  private async shortage() {
    if (!(await this.config()).autoSoldOut) return null;
    if (this.shortCache && Date.now() - this.shortCache.at < 30_000) return this.shortCache.value;
    const value = await ingredientShortage(this.db);
    this.shortCache = { at: Date.now(), value };
    return value;
  }

  /**
   * Dos equipos sin verse (uno sin internet) pueden abrir la misma mesa, o uno cobrarla mientras el
   * otro le agrega algo. Nada se pierde: las mesas repetidas se juntan en la más vieja, lo que quedó
   * en una mesa ya juntada o cobrada vuelve a aparecer, y la que no debe nada se cierra.
   */
  private async heal() {
    const settled = new Date(Date.now() - 20_000), recent = new Date(Date.now() - 24 * 3600_000);
    const open: any[] = await this.db.diningOrder.findMany({ where: { status: 'OPEN' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const first = new Map<string, any>();
    for (const o of open) {
      if (!o.tableId) continue;
      const keep = first.get(o.tableId);
      if (!keep) first.set(o.tableId, o);
      else await this.prisma.$transaction((tx: any) => this.join(tx, o, keep));
    }
    const gone: any[] = await this.db.diningOrder.findMany({ where: { status: { in: ['MERGED', 'CLOSED'] }, updatedAt: { gt: recent, lt: settled } } });
    if (gone.length) {
      const items: any[] = await this.db.diningItem.findMany({ where: { orderId: { in: gone.map((o) => o.id) }, voidedAt: null } });
      for (const o of gone) {
        const left = items.filter((i) => i.orderId === o.id && i.paidQty < i.quantity - 0.001);
        if (!left.length) continue;
        if (o.status === 'MERGED' && o.mergedInto) await this.db.diningItem.updateMany({ where: { id: { in: left.map((i) => i.id) } }, data: { orderId: o.mergedInto } });
        else await this.db.diningOrder.update({ where: { id: o.id }, data: { status: 'OPEN', closedAt: null } });
      }
    }
    for (const o of open) {
      if (!(o.paidTotal > 0) || new Date(o.updatedAt) > settled) continue;
      const items: any[] = await this.db.diningItem.findMany({ where: { orderId: o.id, voidedAt: null } });
      if (items.length && items.every((i) => i.paidQty >= i.quantity - 0.001)) await this.db.diningOrder.updateMany({ where: { id: o.id, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date() } });
    }
  }

  async getOrder(id: string) {
    const o = await this.db.diningOrder.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('No encontré ese pedido');
    return this.shape(o, await this.db.diningItem.findMany({ where: { orderId: id }, orderBy: { createdAt: 'asc' } }));
  }

  private async openOne(tx: any, id: string): Promise<any> {
    const o = await tx.diningOrder.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('No encontré ese pedido');
    if (o.status === 'MERGED' && o.mergedInto) return this.openOne(tx, o.mergedInto);
    if (o.status !== 'OPEN') throw new BadRequestException(`${o.label} ya está ${o.status === 'CLOSED' ? 'cobrada' : 'cancelada'}`);
    return o;
  }

  private noCook(u: Actor) { if (u.workRole === 'COCINA') throw new ForbiddenException('Tu usuario es de cocina'); }
  private async nameOf(u: Actor): Promise<string | null> {
    const x = await this.db.user.findUnique({ where: { id: u.sub }, select: { fullName: true, username: true } });
    return x?.fullName || x?.username || null;
  }

  async open(data: any, user: Actor) {
    this.noCook(user);
    const id = String(data?.id || '');
    if (!ID_RE.test(id)) throw new BadRequestException('Falta el id');
    const cfg = await this.config();
    const type = ['MESA', 'LLEVAR', 'DELIVERY'].includes(data.type) ? data.type : 'MESA';
    const table = type === 'MESA' ? cfg.areas.flatMap((a) => a.tables).find((t) => t.id === data.tableId) : null;
    if (type === 'MESA' && !table) throw new BadRequestException('Esa mesa no existe');
    const waiter = await this.waiterFor(data, user, cfg);
    const userName = await this.nameOf(user);
    const order = await this.prisma.$transaction(async (tx: any) => {
      const same = await tx.diningOrder.findUnique({ where: { id } });
      if (same) return same;
      // Otro mozo la abrió recién: se sigue en la misma
      const busy = table && await tx.diningOrder.findFirst({ where: { tableId: table.id, status: 'OPEN' } });
      if (busy) return busy;
      const name = clean(data.clientName, 60);
      const o = await tx.diningOrder.create({ data: {
        id, type, tableId: table?.id || null, userId: waiter.userId, userName: waiter.userName,
        label: table ? tableLabel(table.name) : `${type === 'DELIVERY' ? 'Delivery' : 'Para llevar'}${name ? ` · ${name}` : ''}`,
        guests: people(data.guests), clientName: name, phone: clean(data.phone, 40), address: clean(data.address, 160), notes: clean(data.notes, 300),
      } });
      await this.cover(tx, o, cfg, userName);
      return o;
    });
    this.changed('order', order.id);
    return this.getOrder(order.id);
  }

  /** Cubiertos: uno por persona, mientras no estén cobrados */
  private async cover(tx: any, o: any, cfg: GastroConfig, userName: string | null) {
    const id = `cub-${o.id}`;
    const old = await tx.diningItem.findUnique({ where: { id } });
    const n = o.type === 'MESA' && cfg.coverPrice > 0 ? Number(o.guests) || 0 : 0;
    if (!old) {
      if (n) await tx.diningItem.create({ data: { id, orderId: o.id, productId: COVER_PRODUCT, name: 'Cubierto', quantity: n, unitPrice: cfg.coverPrice, userName } });
      return;
    }
    // Sacado a mano: no vuelve solo
    if (old.voidedAt) return;
    await tx.diningItem.update({ where: { id }, data: { orderId: o.id, quantity: Math.max(n, old.paidQty) } });
  }

  async patch(id: string, data: any, user: Actor) {
    this.noCook(user);
    const cfg = await this.config();
    // Cambiar quién atiende: lo hace la caja o el encargado, no otro mozo
    if (data?.waiter !== undefined && user.workRole === 'MOZO') throw new ForbiddenException('El mozo de la mesa lo cambia la caja');
    const waiter = data?.waiter !== undefined ? await this.waiterFor(data, user, cfg) : null;
    const userName = await this.nameOf(user);
    let realId = id;
    await this.prisma.$transaction(async (tx: any) => {
      const o = await this.openOne(tx, id);
      realId = o.id;
      const up: any = {};
      if (data.guests !== undefined) up.guests = people(data.guests);
      if (data.phone !== undefined) up.phone = clean(data.phone, 40);
      if (data.address !== undefined) up.address = clean(data.address, 160);
      if (data.notes !== undefined) up.notes = clean(data.notes, 300);
      if (data.billAt !== undefined) up.billAt = data.billAt ? new Date() : null;
      if (waiter) Object.assign(up, waiter);
      if (data.tableId && data.tableId !== o.tableId) {
        const t = cfg.areas.flatMap((a) => a.tables).find((x) => x.id === data.tableId);
        if (!t) throw new BadRequestException('Esa mesa no existe');
        if (await tx.diningOrder.findFirst({ where: { tableId: t.id, status: 'OPEN' } })) throw new BadRequestException(`${tableLabel(t.name)} está ocupada. Para pasar todo ahí, usá Juntar.`);
        Object.assign(up, { tableId: t.id, type: 'MESA', label: tableLabel(t.name) });
        await tx.kitchenTicket.updateMany({ where: { orderId: o.id, status: { in: ['PENDIENTE', 'LISTO'] } }, data: { title: up.label } });
      }
      const next = await tx.diningOrder.update({ where: { id: o.id }, data: up });
      if (up.guests !== undefined) await this.cover(tx, next, cfg, o.userName);
      // El mozo pide la cuenta desde el celular: sale por la impresora de la caja
      if (up.billAt && data.printBill) await createTickets(tx, `cuenta-${o.id}-${Date.now()}`, { kind: 'CUENTA', title: o.label, orderId: o.id, subtitle: userName }, [{ name: 'Cuenta', quantity: 1, station: BILL_STATION }]);
    });
    this.changed('order', realId);
    if (data.printBill) this.changed('kitchen');
    return this.getOrder(realId);
  }

  /** Suma lo pedido y lo manda a preparar */
  async send(id: string, data: any, user: Actor, fromStore = false) {
    this.noCook(user);
    const list: any[] = Array.isArray(data?.items) ? data.items : [];
    if (!list.length || list.length > 200) throw new BadRequestException('No hay nada para mandar');
    const cfg = await this.config();
    const stationOf = await stationResolver(this.db, cfg);
    const userName = await this.nameOf(user);
    const soldOut = await readSoldOut(this.db);
    let realId = id, made = 0;
    await this.prisma.$transaction(async (tx: any) => {
      // Reenvío por un corte de wifi: si ya entró todo, no importa que la mesa se haya cobrado
      const already = await tx.diningItem.count({ where: { id: { in: list.map((i) => String(i.id)) } } });
      if (already === list.length) return;
      const o = await this.openOne(tx, id);
      realId = o.id;
      const pids = [...new Set(list.flatMap((i) => [i.productId, i.halfId]).filter(Boolean).map(String))];
      const products = new Map<string, any>((await tx.product.findMany({ where: { id: { in: pids } }, include: { category: { select: { name: true } } } })).map((p: any) => [p.id, p]));
      const lines: ComandaLine[] = [];
      const waiting: { station: string; text: string }[] = [];
      let ref = '';
      for (const i of list) {
        if (!ID_RE.test(String(i.id))) throw new BadRequestException('Falta el id de un producto');
        const p = products.get(String(i.productId));
        if (!p || !p.isActive) throw new BadRequestException('Uno de los productos ya no está en la carta. Sacalo y probá de nuevo.');
        const quantity = r3(i.quantity);
        if (!(quantity > 0) || quantity > 999) throw new BadRequestException(`Cantidad inválida: ${p.name}`);
        if (await tx.diningItem.findUnique({ where: { id: String(i.id) }, select: { id: true } })) continue;
        const out = [p, i.halfId ? products.get(String(i.halfId)) : null].find((x) => x && soldOut[x.id]);
        if (out) throw new BadRequestException(`Se agotó: ${out.name}. Sacalo del pedido.`);
        let name = p.name, unitPrice = Number(p.salePrice) || 0, half: any = null;
        const b = i.halfId ? products.get(String(i.halfId)) : null;
        if (b) {
          // Misma cuenta que la caja (makeHalf en gastro.tsx): la mitad de cada una, redondeado a $1.000
          const sa = unitPrice, sb = Number(b.salePrice) || 0;
          unitPrice = Math.ceil(Math.round((sa + sb) / 2) / 1000) * 1000;
          const up = unitPrice - (sa + sb) / 2;
          half = { a: p.id, b: b.id, pa: sa + up, pb: sb + up };
          const short = (x: any) => String(x.baseName || x.name).replace(/^pizza\s+/i, '');
          const size = Object.values(parse(p.variantAttrs, {})).join(' · ');
          name = `Pizza ½ ${short(p)} ½ ${short(b)}${size ? ` (${size})` : ''}`;
        }
        if (!half && !fromStore) {
          const chosen = new Set((Array.isArray(i.extras) ? i.extras : []).map(String));
          const miss = groupsFor(cfg, p).find((g) => (g.min || 0) > 0 && g.options.filter((x) => chosen.has(`${g.id}:${x.id}`)).length < g.min);
          if (miss) throw new BadRequestException(`Falta elegir ${miss.name} en ${p.name}`);
        }
        // Del QR de la mesa: lo que el salón no tiene cargado viene ya resuelto por qrOrder
        const extras = half ? [] : [...pickExtras(cfg, p, i.extras), ...(fromStore && Array.isArray(i.customExtras) ? i.customExtras : [])];
        unitPrice = r2(unitPrice + extras.reduce((t, e) => t + e.price, 0));
        const note = clean(i.note, 160);
        const station = stationOf(p.categoryId);
        // Tandas: lo que espera (el principal mientras comen la entrada) sale cuando el mozo lo marcha
        const course = fromStore ? 0 : courseOf(i.course);
        const held = !!(i.hold && course && station);
        await tx.diningItem.create({ data: {
          id: String(i.id), orderId: o.id, productId: p.id, name, quantity, unitPrice, note, categoryId: p.categoryId, station, userName, course, held,
          extras: extras.length ? JSON.stringify(extras) : null, half: half ? JSON.stringify(half) : null,
        } });
        if (held) { waiting.push({ station: station!, text: `${quantity} ${name} (${COURSES[course]})` }); continue; }
        // El id de la comanda sale del primer plato nuevo: un reenvío con algo agregado imprime lo agregado
        ref = ref || `com-${i.id}`;
        lines.push({ name, quantity, note, extras: extras.map((e) => e.name), station });
      }
      if (!lines.length && !waiting.length) return;
      await tx.diningOrder.update({ where: { id: o.id }, data: { billAt: null } });
      if (!lines.length) return;
      const sub = [userName ? `${o.type === 'MESA' ? 'Mozo' : 'Tomó'}: ${userName}` : '', o.guests ? `${o.guests} pers.` : ''].filter(Boolean).join(' · ');
      // Lo que espera se avisa solo al sector que lo va a preparar
      const later: Record<string, string> = {};
      for (const s of new Set(waiting.map((w) => w.station))) later[s] = `DESPUÉS (esperan que el mozo los marche): ${waiting.filter((w) => w.station === s).map((w) => w.text).join(', ')}`;
      made = await createTickets(tx, ref, { title: o.label, subtitle: sub, orderId: o.id, notes: [clean(data.notes, 300), o.type === 'DELIVERY' ? o.address : null, o.notes].filter(Boolean).join('\n') || null, stationNotes: later }, lines);
    }, { timeout: 20_000 });
    this.changed('order', realId);
    if (made) this.changed('kitchen');
    return { order: await this.getOrder(realId), tickets: made };
  }

  /** "Marchar": manda a la cocina lo que esperaba (una tanda, o todo lo que espera) */
  async fire(id: string, data: any, user: Actor) {
    this.noCook(user);
    const course = courseOf(data?.course);
    const userName = await this.nameOf(user);
    let realId = id, made = 0;
    await this.prisma.$transaction(async (tx: any) => {
      const o = await this.openOne(tx, id);
      realId = o.id;
      const items: any[] = await tx.diningItem.findMany({ where: { orderId: o.id, held: true, voidedAt: null, ...(course ? { course } : {}) }, orderBy: { createdAt: 'asc' } });
      if (!items.length) return;
      await tx.diningItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: { held: false } });
      const names = [...new Set(items.map((i) => COURSES[i.course]).filter(Boolean))].join(' y ');
      made = await createTickets(tx, `marcha-${items[0].id}`, { title: o.label, subtitle: [`MARCHA ${names.toUpperCase()}`, userName ? `Mozo: ${userName}` : ''].filter(Boolean).join(' · '), orderId: o.id },
        items.map((i) => ({ name: i.name, quantity: r3(i.quantity - i.paidQty) || i.quantity, note: i.note, extras: parse(i.extras, []).map((e: any) => e.name), station: i.station })));
    });
    this.changed('order', realId);
    if (made) this.changed('kitchen');
    return { order: await this.getOrder(realId), tickets: made };
  }

  // ── Agotados ──

  /** Agotar un plato (o volver a tenerlo). Lo puede hacer la cocina, que es la que se entera primero */
  async setSoldOut(data: any, user: Actor) {
    const pid = String(data?.productId || '');
    const p = pid && await this.db.product.findUnique({ where: { id: pid }, select: { id: true, name: true } });
    if (!p) throw new BadRequestException('No encontré ese plato');
    const list = await readSoldOut(this.db);
    if (data.on === false) delete list[pid];
    else list[pid] = { at: new Date().toISOString(), by: await this.nameOf(user) };
    await writeSoldOut(this.db, list);
    this.changed('order');
    return { soldOut: Object.keys(list), name: p.name };
  }

  /** Vuelve a habilitar todo lo agotado (al empezar el día) */
  async clearSoldOut() {
    await writeSoldOut(this.db, {});
    this.changed('order');
    return { soldOut: [] };
  }

  // ── Reservas ──

  async reservations(date?: string) {
    const day = DAY_RE.test(String(date || '')) ? String(date) : arDay();
    return this.db.tableReservation.findMany({ where: { date: day }, orderBy: [{ time: 'asc' }, { createdAt: 'asc' }] });
  }

  /** Crea o cambia una reserva. El id lo pone la pantalla: guardarla dos veces no la duplica */
  async saveReservation(data: any, user: Actor) {
    this.noCook(user);
    const id = String(data?.id || '');
    if (!ID_RE.test(id)) throw new BadRequestException('Falta el id');
    const name = clean(data.name, 60);
    if (!name) throw new BadRequestException('Falta el nombre');
    const date = String(data.date || '');
    if (!DAY_RE.test(date)) throw new BadRequestException('Falta el día');
    const time = Math.round(Number(data.time));
    if (!(time >= 0 && time < 24 * 60)) throw new BadRequestException('Falta la hora');
    const cfg = await this.config();
    const tableId = data.tableId ? String(data.tableId) : null;
    if (tableId && !cfg.areas.some((a) => a.tables.some((t) => t.id === tableId))) throw new BadRequestException('Esa mesa no existe');
    const fields = { name, phone: clean(data.phone, 40), guests: Math.max(1, Math.min(99, Math.round(Number(data.guests) || 2))), date, time, tableId, notes: clean(data.notes, 300) };
    const old = await this.db.tableReservation.findUnique({ where: { id } });
    const row = old ? await this.db.tableReservation.update({ where: { id }, data: fields })
      : await this.db.tableReservation.create({ data: { id, ...fields, userName: await this.nameOf(user) } });
    this.changed('order');
    return row;
  }

  async reservationStatus(id: string, status: string, user: Actor) {
    this.noCook(user);
    if (!RES_STATUS.includes(status) || status === 'SEATED') throw new BadRequestException('Estado inválido');
    const r = await this.db.tableReservation.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('No encontré esa reserva');
    const row = await this.db.tableReservation.update({ where: { id }, data: { status } });
    this.changed('order');
    return row;
  }

  /** Llegaron: abre la mesa con su nombre y las personas */
  async seatReservation(id: string, data: any, user: Actor) {
    this.noCook(user);
    const r = await this.db.tableReservation.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('No encontré esa reserva');
    if (r.status === 'SEATED' && r.orderId) return this.getOrder(r.orderId).catch(() => ({ id: r.orderId }));
    const tableId = String(data?.tableId || r.tableId || '');
    if (!tableId) throw new BadRequestException('Elegí la mesa');
    const busy = await this.db.diningOrder.findFirst({ where: { tableId, status: 'OPEN' } });
    if (busy) throw new BadRequestException(`${busy.label} está ocupada. Elegí otra mesa.`);
    const order = await this.open({ id: `res-${r.id}`.slice(0, 64), type: 'MESA', tableId, guests: r.guests, clientName: r.name, phone: r.phone, notes: [`Reserva de ${r.name}`, r.notes].filter(Boolean).join(' · ') }, user);
    await this.db.tableReservation.update({ where: { id }, data: { status: 'SEATED', orderId: order.id, tableId } });
    this.changed('order');
    return order;
  }

  // ── Propinas y cierre de cada mozo ──

  /** Anota una propina. El id lo pone la pantalla: anotarla dos veces no la duplica */
  async addTip(data: any, user: Actor) {
    this.noCook(user);
    const id = String(data?.id || '');
    if (!ID_RE.test(id)) throw new BadRequestException('Falta el id');
    const amount = r2(data?.amount);
    if (!(amount > 0) || amount > 10_000_000) throw new BadRequestException('Poné cuánto dejaron');
    const method = TIP_METHODS.includes(data?.method) ? data.method : 'EFECTIVO';
    const old = await this.db.diningTip.findUnique({ where: { id } });
    if (old) return old;
    const o = data.orderId ? await this.db.diningOrder.findUnique({ where: { id: String(data.orderId) } }) : null;
    const by = await this.nameOf(user);
    // El mozo es el que abrió la mesa; si no se sabe (mesa del QR), el que cargó más cosas
    let loader: string | null = null;
    if (o && !o.userName) {
      const its: any[] = await this.db.diningItem.findMany({ where: { orderId: o.id, userName: { not: null } }, select: { userName: true } });
      const count = new Map<string, number>();
      for (const i of its) count.set(i.userName, (count.get(i.userName) || 0) + 1);
      loader = [...count.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || null;
    }
    const waiter = clean(data.waiter, 60) || o?.userName || loader || by;
    const row = await this.db.diningTip.create({ data: { id, orderId: o?.id || null, label: o?.label || clean(data.label, 60), waiter, userId: o?.userId || null, amount, method, by } });
    this.changed('order');
    return row;
  }

  async deleteTip(id: string, user: Actor) {
    this.noCook(user);
    const t = await this.db.diningTip.findUnique({ where: { id } });
    if (!t) return { ok: true };
    if (user.role !== 'ADMIN' && Date.now() - new Date(t.createdAt).getTime() > 30 * 60_000) throw new ForbiddenException('Pasó más de media hora: la borra el encargado');
    await this.db.diningTip.delete({ where: { id } });
    this.changed('order');
    return { ok: true };
  }

  /** Cierre del turno: el dueño ve a todos; cada mozo, solo lo suyo */
  async shift(day: string | undefined, user: Actor) {
    this.noCook(user);
    const d = DAY_RE.test(String(day || '')) ? String(day) : arDay();
    const rows = await buildShift(this.db, d);
    if (user.role === 'ADMIN' || user.role === 'SUPERVISOR') return { day: d, rows };
    const me = await this.nameOf(user);
    return { day: d, rows: rows.filter((r) => r.name === me) };
  }

  // ── Carta en otros idiomas (para la tienda del QR) ──

  /** Traduce con la IA de Ventra nombre y descripción de hasta 80 platos */
  async translate(ids: any) {
    const list = (Array.isArray(ids) ? ids : []).map(String).slice(0, 80);
    if (!list.length) throw new BadRequestException('Elegí los platos');
    const products: any[] = await this.db.product.findMany({ where: { id: { in: list } }, select: { id: true, name: true, description: true, category: { select: { name: true } } } });
    const { result, left } = await this.ai.call('translate', { items: products.map((p) => ({ name: p.name, desc: p.description || '', category: p.category?.name || '' })) }, { timeoutMs: 170_000 });
    const items = (result?.items || []).map((t: any) => ({ id: products[t.i]?.id, en: t.en, pt: t.pt })).filter((t: any) => t.id && (t.en || t.pt));
    return { items, left };
  }

  // ── Informe ──

  async report(from?: string, to?: string) {
    const today = arDay();
    const f = DAY_RE.test(String(from || '')) ? String(from) : today;
    const t = DAY_RE.test(String(to || '')) ? String(to) : f;
    if (t < f) throw new BadRequestException('El día de inicio es después del último');
    if ((Date.parse(t) - Date.parse(f)) / 86400_000 > 370) throw new BadRequestException('Elegí hasta un año');
    return buildReport(this.db, f, t);
  }

  /** Anular algo ya pedido: queda registrado quién y por qué, y la cocina recibe el aviso */
  private async allowVoid(user: Actor, password: any) {
    this.noCook(user);
    if (user.role === 'ADMIN') return;
    const { voidPin } = await this.config();
    if (voidPin === 'none' || (voidPin === 'mozo' && user.workRole !== 'MOZO')) return;
    const pass = String(password || '');
    if (pass) {
      const admins: any[] = await this.db.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { passwordHash: true } });
      for (const a of admins) if (await bcrypt.compare(pass, a.passwordHash)) return;
    }
    throw new ForbiddenException(pass ? 'Clave incorrecta' : 'Para anular hace falta la clave del encargado');
  }

  async voidItem(id: string, itemId: string, data: any, user: Actor) {
    await this.allowVoid(user, data?.password);
    const reason = clean(data?.reason, 120) || 'Sin motivo';
    const who = await this.nameOf(user);
    let realId = id;
    await this.prisma.$transaction(async (tx: any) => {
      const o = await this.openOne(tx, id);
      realId = o.id;
      const item = await tx.diningItem.findUnique({ where: { id: itemId } });
      if (!item || item.orderId !== o.id || item.voidedAt) throw new BadRequestException('Eso ya no está en la mesa');
      const left = r3(item.quantity - item.paidQty);
      const q = r3(Math.min(left, Number(data?.quantity) || left));
      if (q <= 0) throw new BadRequestException('Eso ya está cobrado');
      await this.voidQty(tx, o, item, q, reason, who, user);
    });
    this.changed('order', realId);
    this.changed('kitchen');
    return this.getOrder(realId);
  }

  private async voidQty(tx: any, o: any, item: any, q: number, reason: string, who: string | null, user: Actor) {
    const mark = { voidedAt: new Date(), voidedBy: who, voidReason: reason };
    if (q >= item.quantity - 0.001) await tx.diningItem.update({ where: { id: item.id }, data: mark });
    else {
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = item;
      await tx.diningItem.update({ where: { id: item.id }, data: { quantity: r3(item.quantity - q) } });
      await tx.diningItem.create({ data: { ...rest, quantity: q, paidQty: 0, ...mark } });
    }
    await tx.auditLog.create({ data: { userId: user.sub, entityType: 'DINING', entityId: o.id, action: 'VOID', newValues: JSON.stringify({ mesa: o.label, producto: item.name, cantidad: q, monto: r2(q * item.unitPrice), motivo: reason }) } });
    if (item.station && !item.held) {
      await createTickets(tx, `anula-${item.id}-${Date.now()}`, { kind: 'ANULA', title: o.label, subtitle: who ? `Anuló: ${who}` : null, notes: reason, orderId: o.id },
        [{ name: item.name, quantity: q, note: item.note, extras: parse(item.extras, []).map((e: any) => e.name), station: item.station }]);
    }
  }

  async cancel(id: string, data: any, user: Actor) {
    const before: any = await this.getOrder(id);
    const pending = before.items.filter((i: any) => !i.voidedAt && i.paidQty < i.quantity && i.productId !== COVER_PRODUCT);
    // Una mesa abierta sin querer, sin nada pedido, la cierra cualquiera
    if (pending.length) await this.allowVoid(user, data?.password); else this.noCook(user);
    const reason = clean(data?.reason, 120) || 'Pedido cancelado';
    const who = await this.nameOf(user);
    await this.prisma.$transaction(async (tx: any) => {
      const o = await this.openOne(tx, id);
      for (const i of await tx.diningItem.findMany({ where: { orderId: o.id, voidedAt: null } })) {
        const left = r3(i.quantity - i.paidQty);
        if (left > 0) await this.voidQty(tx, o, i, left, reason, who, user);
      }
      await tx.diningOrder.update({ where: { id: o.id }, data: { status: o.paidTotal > 0 ? 'CLOSED' : 'CANCELLED', closedAt: new Date() } });
    }, { timeout: 20_000 });
    this.changed('order', id);
    this.changed('kitchen');
    return { ok: true };
  }

  private async join(tx: any, from: any, into: any) {
    await tx.diningItem.updateMany({ where: { orderId: from.id }, data: { orderId: into.id } });
    await tx.kitchenTicket.updateMany({ where: { orderId: from.id }, data: { orderId: into.id } });
    await tx.kitchenTicket.updateMany({ where: { orderId: into.id, status: { in: ['PENDIENTE', 'LISTO'] } }, data: { title: into.label } });
    await tx.diningOrder.update({ where: { id: from.id }, data: { status: 'MERGED', mergedInto: into.id, closedAt: new Date(), paidTotal: 0 } });
    await tx.diningOrder.update({ where: { id: into.id }, data: { guests: into.guests + from.guests, paidTotal: r2(into.paidTotal + from.paidTotal), billAt: null } });
  }

  async merge(id: string, intoId: string, user: Actor) {
    this.noCook(user);
    await this.prisma.$transaction(async (tx: any) => {
      const from = await this.openOne(tx, id), into = await this.openOne(tx, String(intoId));
      if (from.id === into.id) throw new BadRequestException('Es la misma mesa');
      await this.join(tx, from, into);
    });
    this.changed('order', intoId);
    return this.getOrder(intoId);
  }

  /** Lo anulado en los últimos 30 días, para el dueño */
  async voids() {
    const items: any[] = await this.db.diningItem.findMany({ where: { voidedAt: { gt: new Date(Date.now() - 30 * 86400_000) } }, orderBy: { voidedAt: 'desc' }, take: 300 });
    const orders = new Map<string, any>((await this.db.diningOrder.findMany({ where: { id: { in: [...new Set(items.map((i) => i.orderId))] } } })).map((o: any) => [o.id, o]));
    return items.map((i) => ({ id: i.id, at: i.voidedAt, name: i.name, quantity: i.quantity, amount: r2(i.quantity * i.unitPrice), by: i.voidedBy, reason: i.voidReason, label: orders.get(i.orderId)?.label || '' }));
  }

  // ── Comandas ──

  private ticket = (t: any) => ({ ...t, lines: parse(t.lines, []) });

  async kitchen(station?: string) {
    const where = { createdAt: { gt: new Date(Date.now() - 14 * 3600_000) }, station: station || { not: BILL_STATION } };
    const active: any[] = await this.db.kitchenTicket.findMany({ where: { ...where, status: { in: ['PENDIENTE', 'LISTO'] } }, orderBy: { createdAt: 'asc' }, take: 200 });
    const recent: any[] = await this.db.kitchenTicket.findMany({ where: { ...where, status: 'ENTREGADO' }, orderBy: { updatedAt: 'desc' }, take: 20 });
    return { active: active.map(this.ticket), recent: recent.map(this.ticket) };
  }

  async ticketStatus(id: string, status: string, user?: Actor) {
    // Lo listo lo marca la cocina (o la caja/el pase): el mozo recibe el aviso y dice "Ya lo llevé"
    if (user?.workRole === 'MOZO') throw new ForbiddenException('Lo marca la cocina. Cuando esté listo te avisa.');
    if (!['PENDIENTE', 'LISTO', 'ENTREGADO'].includes(status)) throw new BadRequestException('Estado inválido');
    const t = await this.db.kitchenTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('No encontré esa comanda');
    // Un aviso de anulación no se prepara: al verlo, listo
    const next = t.kind === 'ANULA' && status === 'LISTO' ? 'ENTREGADO' : status;
    await this.db.kitchenTicket.update({ where: { id }, data: { status: next, ...(next === 'PENDIENTE' ? { doneAt: null } : t.doneAt ? {} : { doneAt: new Date() }) } });
    this.changed('kitchen', id);
    return { ok: true };
  }

  async delivered(orderId: string) {
    await this.db.kitchenTicket.updateMany({ where: { orderId, status: 'LISTO' }, data: { status: 'ENTREGADO' } });
    this.changed('kitchen');
    this.changed('order', orderId);
    return { ok: true };
  }

  /** Las que faltan imprimir en los sectores de una PC. Las que fallaron se reintentan cada vez más espaciado. */
  async printQueue(stations: string[], since?: string) {
    const now = Date.now();
    const from = Math.max(now - 3 * 3600_000, Date.parse(since || '') || 0);
    const rows: any[] = await this.db.kitchenTicket.findMany({
      where: { station: { in: stations }, printedAt: null, createdAt: { gt: new Date(now - 24 * 3600_000) }, OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(now - 120_000) } }] },
      orderBy: { createdAt: 'asc' }, take: 100,
    });
    return rows
      .filter((t) => t.copies > 0 || (t.status === 'PENDIENTE' && new Date(t.createdAt).getTime() >= from))
      .filter((t) => !t.printAttempts || now - new Date(t.updatedAt).getTime() > Math.min(60, t.printAttempts * 8) * 1000)
      .slice(0, 20).map(this.ticket);
  }

  /** Una sola PC se queda con cada comanda: si dos la ven a la vez, imprime una */
  async claim(id: string, client: string) {
    const { count } = await this.db.kitchenTicket.updateMany({
      where: { id, printedAt: null, OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(Date.now() - 120_000) } }] },
      data: { claimedAt: new Date(), claimedBy: String(client || '').slice(0, 80) },
    });
    return { ok: count === 1 };
  }

  async printed(id: string, ok: boolean, error?: string) {
    await this.db.kitchenTicket.updateMany({
      where: { id },
      data: ok ? { printedAt: new Date(), printError: null, claimedAt: null } : { claimedAt: null, printError: String(error || 'No se imprimió').slice(0, 200), printAttempts: { increment: 1 } },
    });
    this.changed('kitchen', id);
    return { ok: true };
  }

  async reprint(id: string) {
    const t = await this.db.kitchenTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('No encontré esa comanda');
    // copies > 0 imprime "REIMPRESIÓN": si nunca había salido no se marca, para que la cocina no la saltee
    await this.db.kitchenTicket.update({ where: { id }, data: { printedAt: null, claimedAt: null, printAttempts: 0, printError: null, copies: t.printedAt ? t.copies + 1 : t.copies } });
    this.changed('kitchen', id);
    return { ok: true };
  }

  /** Comanda de un pedido que entró por otro lado (tienda online) */
  async external(data: any, user: Actor) {
    this.noCook(user);
    const ref = String(data?.ref || '');
    if (!ID_RE.test(ref) || !Array.isArray(data.lines) || !data.lines.length) throw new BadRequestException('Faltan datos de la comanda');
    const cfg = await this.config();
    const stationOf = await stationResolver(this.db, cfg);
    const pids = data.lines.map((l: any) => String(l.productId || ''));
    const cats = new Map<string, string | null>((await this.db.product.findMany({ where: { id: { in: pids } }, select: { id: true, categoryId: true } })).map((p: any) => [p.id, p.categoryId]));
    const lines: ComandaLine[] = data.lines.slice(0, 100).map((l: any) => ({ name: String(l.name || '').slice(0, 160), quantity: r3(l.quantity) || 1, note: clean(l.note, 160), extras: (Array.isArray(l.extras) ? l.extras : []).map(String), station: stationOf(cats.get(String(l.productId || ''))) }));
    const made = await this.prisma.$transaction((tx: any) => createTickets(tx, `ext-${ref}`, { title: String(data.title || 'Pedido'), subtitle: clean(data.subtitle, 120), notes: clean(data.notes, 400) }, lines));
    if (made) this.changed('kitchen');
    return { tickets: made };
  }

  /**
   * Pedido que hizo el cliente desde la mesa con el QR (tienda online, ?mesa=4). Lo acepta alguien
   * del local: entra a la cuenta de esa mesa (la abre si estaba libre) y sale la comanda. Los ids
   * salen del número del pedido de la tienda, así aceptarlo dos veces no lo duplica.
   */
  async qrOrder(data: any, user: Actor) {
    this.noCook(user);
    const ref = String(data?.ref || '');
    if (!/^[\w-]{6,50}$/.test(ref)) throw new BadRequestException('Falta el número del pedido');
    const list: any[] = Array.isArray(data.items) ? data.items.slice(0, 100) : [];
    if (!list.length) throw new BadRequestException('El pedido no tiene productos');
    const cfg = await this.config();
    const table = findQrTable(cfg, String(data.table || ''));
    if (!table) throw new BadRequestException(`"${clean(data.table, 30) || 'Esa mesa'}" no está en el salón. Revisá el nombre de la mesa en Configurar el salón y pasalo a mano.`);
    // Ya entró (otro equipo lo aceptó recién): no se suma de nuevo aunque la mesa se haya cobrado
    const ids = list.map((_, n) => `qr-${ref}-${n}`);
    if ((await this.db.diningItem.count({ where: { id: { in: ids } } })) === ids.length) {
      const first = await this.db.diningItem.findUnique({ where: { id: ids[0] }, select: { orderId: true } });
      return { order: await this.getOrder(first.orderId), tickets: 0, table: tableLabel(table.name) };
    }
    // Entra solo (sin que nadie lo acepte) solo si el dueño lo eligió. Si no corresponde, queda para aceptarlo a mano
    if (data.auto) {
      if (cfg.qrAuto !== 'open' && cfg.qrAuto !== 'always') throw new ConflictException('Los pedidos de las mesas se aceptan a mano');
      if (cfg.qrAuto === 'open' && !(await this.db.diningOrder.findFirst({ where: { tableId: table.id, status: 'OPEN' }, select: { id: true } }))) {
        throw new ConflictException(`${tableLabel(table.name)} no está abierta: aceptalo a mano`);
      }
      // Un pedido enorme (o una broma) no sale solo a la cocina
      if (list.reduce((s, l) => s + Math.max(0, Number(l?.qty) || 1), 0) > QR_AUTO_MAX) throw new ConflictException('Es un pedido grande: revisalo y aceptalo a mano');
    }
    const pids = [...new Set(list.flatMap((l) => [l?.productId, l?.half?.productId]).filter(Boolean).map(String))];
    const products = new Map<string, any>((await this.db.product.findMany({ where: { id: { in: pids } }, include: { category: { select: { name: true } } } })).map((p: any) => [p.id, p]));
    // Antes de abrir la mesa: si falta algo, que no quede ocupada y vacía
    const soldOut = await readSoldOut(this.db);
    const gone = list.filter((l) => !products.get(String(l?.productId || ''))?.isActive || soldOut[String(l?.productId || '')] || (l.half?.productId && (!products.has(String(l.half.productId)) || soldOut[String(l.half.productId)])));
    if (gone.length) throw new BadRequestException(`Ya no están en la carta: ${gone.map((l) => clean(l.name, 60) || 'un producto').join(', ')}. Cargá el pedido a mano en la mesa.`);
    const order = await this.open({ id: `qr-${ref}`, type: 'MESA', tableId: table.id }, user);
    const items = list.map((l, n) => {
      const p = products.get(String(l?.productId || ''));
      const { keys, custom } = p ? matchStoreExtras(cfg, p, l.extras) : { keys: [], custom: [] };
      const size = Number(l.packSize) > 1 ? Number(l.packSize) : 1;
      return { id: ids[n], productId: String(l?.productId || ''), halfId: l.half?.productId || null, quantity: r3((Number(l.qty) || 1) * size), extras: keys, customExtras: custom, note: l.note };
    });
    const who = clean(data.customerName, 60);
    const res = await this.send(order.id, { items, notes: [`Pedido por QR${who ? ` de ${who}` : ''}`, clean(data.note, 300)].filter(Boolean).join('\n') }, user, true);
    return { ...res, table: tableLabel(table.name) };
  }
}
