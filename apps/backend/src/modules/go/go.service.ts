import { Injectable, Logger, OnModuleInit, OnModuleDestroy, BadRequestException } from '@nestjs/common';
import { resolveProductImage } from '../../database/product-images';
import axios from 'axios';
import * as crypto from 'crypto';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../../database/prisma.service';
import { EventsGateway } from '../../websockets/events.gateway';
import { AiService } from '../ai/ai.service';
import { promosForGo, PROMO_PREFIX, type GoCombo } from './go-promos';

/**
 * GO Delivery: el catálogo de la caja publicado en la app de GO y los pedidos que llegan de ahí.
 *
 * Se vincula con un código que da GO (functions/ventra-bridge.js en el repo de GoDelivery) y la
 * caja recibe una clave propia del comercio (no la del administrador de GO, como la conexión vieja
 * de FirebaseSyncService, que con el puente vinculado no arranca).
 *
 * Una sola caja publica el catálogo (go_link.poller_host), para no mandar todo dos veces; los
 * cambios hechos en las otras le llegan por el sync y los publica en la próxima comparación. Esa
 * caja da señales (poller_seen_ms): si deja de darlas 10 minutos, la primera que esté prendida
 * toma su lugar, y una PC siempre se lo toma a la caja web (que se apaga sin uso). Los pedidos
 * los consultan todas.
 *
 *   go_link        (sync)  la vinculación y qué se publica
 *   go_products    (sync)  producto por producto: publicar sí/no (por encima de la regla general),
 *                          su rubro en GO (lo elige la IA si no tiene rubro en la caja) y cuándo faltó
 *   go_orders      (sync)  los pedidos de GO, para la pantalla y las estadísticas
 *   go_published   (local) lo último que esta PC mandó de cada producto (para mandar solo cambios)
 *
 * En los comercios donde "lo compra el repartidor", el repartidor paga en el mostrador como
 * cualquier cliente: la venta se cobra en la caja como siempre y el stock baja por esa venta.
 */
const GO_URL = process.env.GO_FUNCTIONS_URL || 'https://us-central1-godelivery-magdalena.cloudfunctions.net';
/** La app GO (para abrir el panel del comercio y la tienda) */
const GO_APP_URL = (process.env.GO_APP_URL || 'https://godelivery-magdalena.web.app').replace(/\/+$/, '');
const POLL_MS = 30_000;
const RECONCILE_MS = 3 * 60_000;
const FULL_MS = 6 * 60 * 60_000;
const MAX_BATCH = 200;
const MAX_BATCH_BYTES = 4_000_000;
const FINAL = ['completed', 'delivered', 'cancelled'];
/** Los productos sin rubro se eligen como si fueran un rubro más */
export const NO_CATEGORY = '__none__';

type Link = {
  id: string; comercio_id: string; store_name: string; api_key: string;
  fulfillment_mode: string | null; shopper_max_total: number | null;
  publish_mode: string; publish_categories: string | null; sync_stock: number;
  poller_host: string | null; linked_at: string | null;
  poller_kind?: string | null; poller_seen_ms?: number | null;
};

/** Sin señales de la caja que publica en este tiempo, otra toma su lugar */
const PUBLISHER_STALE_MS = 10 * 60_000;
const IS_CLOUD = process.env.VENTRA_NODE_KIND === 'cloud';

// SQLite devuelve algunos enteros (COUNT, length) como BigInt
const fp = (v: unknown) => crypto.createHash('sha1').update(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x))).digest('hex');
const num = (v: any) => Number(v) || 0;

@Injectable()
export class GoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('GO');
  private timers: NodeJS.Timeout[] = [];
  private link: Link | null = null;
  private linkReadAt = 0;
  private touchTimer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;
  private lastFullAt = 0;
  private lastPushAt = 0;
  private lastPollAt = 0;
  private lastError = '';
  /** Huella de las ofertas (2x1 y %) que ya se mandaron: al arrancar la caja se mandan una vez */
  private offersFp = '';

  private classifyPausedUntil = 0;

  constructor(private prisma: PrismaService, private events: EventsGateway, private ai: AiService) {}

  private get host() { return os.hostname(); }

  /**
   * ¿Esta caja es la que publica? En la nube hay UNA sola caja web por comercio (al darla de alta la
   * anterior se da de baja), pero puede mudarse de máquina (apps/cloud-host): la que publicaba en la
   * nube sigue siendo esta aunque el nombre de la máquina cambió. Si no, GO quedaba 10 min sin publicar.
   */
  private isMine(l: { poller_host: string | null; poller_kind?: string | null }) {
    return l.poller_host === this.host || (IS_CLOUD && l.poller_kind === 'cloud');
  }

  async onModuleInit() {
    await this.prisma.ensureInitialized();
    await this.ensureTables();
    const every = (ms: number, fn: () => Promise<unknown>) => {
      const t = setInterval(() => fn().catch(() => {}), ms);
      t.unref?.();
      this.timers.push(t);
    };
    every(POLL_MS, () => this.pollOrders());
    every(RECONCILE_MS, () => this.reconcile());
    setTimeout(() => this.reconcile().catch(() => {}), 20_000).unref?.();
  }

  onModuleDestroy() {
    this.timers.forEach(clearInterval);
  }

  private async ensureTables() {
    const run = (sql: string) => this.prisma.$executeRawUnsafe(sql);
    await run(`CREATE TABLE IF NOT EXISTS "go_link" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "comercio_id" TEXT NOT NULL,
      "store_name" TEXT,
      "api_key" TEXT NOT NULL,
      "fulfillment_mode" TEXT,
      "shopper_max_total" REAL,
      "publish_mode" TEXT NOT NULL DEFAULT 'selected',
      "publish_categories" TEXT,
      "sync_stock" INTEGER NOT NULL DEFAULT 0,
      "poller_host" TEXT,
      "linked_at" DATETIME DEFAULT CURRENT_TIMESTAMP,
      "updated_at" DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);
    await run(`CREATE TABLE IF NOT EXISTS "go_products" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "publish" INTEGER,
      "updated_at" DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);
    // Rubro de la tienda de GO ("Rubro › Subrubro", de la IA) y cuándo el repartidor no lo encontró
    await run(`ALTER TABLE "go_products" ADD COLUMN "go_category" TEXT`).catch(() => { /* ya estaba */ });
    // Qué caja publica (pc / cloud) y su última señal
    await run(`ALTER TABLE "go_link" ADD COLUMN "poller_kind" TEXT`).catch(() => { /* ya estaba */ });
    await run(`ALTER TABLE "go_link" ADD COLUMN "poller_seen_ms" REAL`).catch(() => { /* ya estaba */ });
    await run(`ALTER TABLE "go_products" ADD COLUMN "missing_at" REAL`).catch(() => { /* ya estaba */ });
    await run(`CREATE TABLE IF NOT EXISTS "go_orders" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "number" TEXT,
      "status" TEXT,
      "is_shopper" INTEGER NOT NULL DEFAULT 0,
      "shop_pending" INTEGER NOT NULL DEFAULT 0,
      "created_ms" REAL,
      "completed_ms" REAL,
      "cancelled_ms" REAL,
      "cancel_reason" TEXT,
      "customer" TEXT,
      "driver_name" TEXT,
      "payment_method" TEXT,
      "subtotal" REAL NOT NULL DEFAULT 0,
      "estimated_subtotal" REAL NOT NULL DEFAULT 0,
      "total" REAL NOT NULL DEFAULT 0,
      "delivery_cost" REAL NOT NULL DEFAULT 0,
      "items" TEXT,
      "fingerprint" TEXT,
      "updated_at" DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);
    await run(`CREATE INDEX IF NOT EXISTS "go_orders_created_idx" ON "go_orders"("created_ms");`);
    // La venta de la caja con la que se cobró el pedido (Cobrar pedido GO): una sola por pedido
    await run(`ALTER TABLE "go_orders" ADD COLUMN "sale_id" TEXT`).catch(() => { /* ya estaba */ });
    // Estado propio de esta PC (no viaja por el sync: ver EXCLUDED en SyncService)
    await run(`CREATE TABLE IF NOT EXISTS "go_published" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "data_fp" TEXT NOT NULL,
      "image_fp" TEXT,
      "pushed_at" DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);
  }

  // ───────────────────────────────────────────── vinculación

  async getLink(fresh = false): Promise<Link | null> {
    if (!fresh && Date.now() - this.linkReadAt < 15_000) return this.link;
    const rows = await this.prisma.$queryRawUnsafe<Link[]>(`SELECT * FROM go_link WHERE id = 'main'`).catch(() => [] as Link[]);
    this.link = rows[0] || null;
    this.linkReadAt = Date.now();
    return this.link;
  }

  /** ¿Esta caja usa el puente nuevo? (la conexión vieja no arranca) */
  async isLinked() {
    return !!(await this.getLink());
  }

  private async isMainPc() {
    const l = await this.getLink();
    return !!l && this.isMine(l);
  }

  private async bridge(action: string, body: Record<string, unknown> = {}, key?: string) {
    try {
      const { data } = await axios.post(`${GO_URL}/ventraBridge`, { action, ...body }, {
        headers: key ? { 'x-ventra-key': key } : {},
        timeout: 60_000,
        maxBodyLength: 12_000_000,
      });
      return data;
    } catch (e: any) {
      const msg = e?.response?.data?.error || (e?.code === 'ECONNABORTED' ? 'GO no respondió a tiempo' : 'Sin conexión con GO');
      const err: any = new Error(msg);
      err.status = e?.response?.status || 0;
      throw err;
    }
  }

  async linkWithCode(code: string, storeName = '') {
    const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 8) throw new BadRequestException('El código de GO tiene 8 letras y números');
    let r: any;
    try {
      r = await this.bridge('link', { code: clean, storeName });
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }
    // Al vincular no se publica nada: el dueño elige qué (uno por uno o por rubros). Los rubros
    // quedan todos marcados para cuando elija "Por rubros".
    const cats: { id: string; name: string }[] = await this.prisma.$queryRawUnsafe(`SELECT id FROM categories WHERE is_active = 1`);
    const allowed = [NO_CATEGORY, ...cats.map((c) => c.id)];
    await this.prisma.$executeRawUnsafe(`DELETE FROM go_link`);
    await this.prisma.$executeRawUnsafe(`DELETE FROM go_published`);
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO go_link (id, comercio_id, store_name, api_key, fulfillment_mode, shopper_max_total, publish_mode, publish_categories, sync_stock, poller_host, linked_at, updated_at)
       VALUES ('main', ?, ?, ?, ?, ?, 'selected', ?, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      r.store.comercioId, r.store.name || '', r.key, r.store.fulfillmentMode || null, r.store.shopperMaxTotal ?? null,
      JSON.stringify(allowed), this.host,
    );
    await this.getLink(true);
    this.lastFullAt = 0;
    this.reconcile().catch(() => {});
    return this.status();
  }

  async unlink() {
    const l = await this.getLink(true);
    if (!l) return { linked: false };
    await this.bridge('unlink', {}, l.api_key).catch(() => {}); // si GO no responde, igual se desvincula acá
    await this.prisma.$executeRawUnsafe(`DELETE FROM go_link`);
    await this.prisma.$executeRawUnsafe(`DELETE FROM go_published`);
    await this.getLink(true);
    return { linked: false };
  }

  /**
   * Link para entrar al panel del comercio en la app GO (fotos, datos, horarios y todo el modo
   * comercio) sin iniciar sesión en GO: el puente da un código de un solo uso que vence en 2 minutos.
   */
  async panelLink(section = 'settings') {
    const l = await this.getLink(true);
    if (!l) throw new BadRequestException('La caja no está vinculada con GO');
    let r: any;
    try {
      r = await this.bridge('panelLink', {}, l.api_key);
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }
    const s = ['panel', 'settings', 'products', 'promos', 'metrics', 'orders'].includes(section) ? section : 'settings';
    return { url: `${GO_APP_URL}/#/ventra/${encodeURIComponent(r.code)}?s=${s}` };
  }

  /** Esta PC pasa a ser la que publica y recibe los pedidos */
  async makeMainPc() {
    await this.prisma.$executeRawUnsafe(`UPDATE go_link SET poller_host = ?, poller_kind = ?, poller_seen_ms = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'main'`, this.host, IS_CLOUD ? 'cloud' : 'pc', Date.now());
    await this.prisma.$executeRawUnsafe(`DELETE FROM go_published`); // no sabe qué mandó la otra: compara todo de nuevo
    await this.getLink(true);
    this.lastFullAt = 0;
    this.reconcile().catch(() => {});
    return this.status();
  }

  async status() {
    const l = await this.getLink(true);
    if (!l) return { linked: false };
    const [pub]: any[] = await this.prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM go_published`);
    let store: any = null;
    if (this.isMine(l)) {
      try {
        store = (await this.bridge('status', {}, l.api_key)).store;
        // GO puede cambiar el modo o el nombre: se guardan para mostrarlos en todas las cajas
        if (store && (store.fulfillmentMode !== l.fulfillment_mode || store.name !== l.store_name)) {
          await this.prisma.$executeRawUnsafe(`UPDATE go_link SET fulfillment_mode = ?, store_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'main'`,
            store.fulfillmentMode || null, store.name || l.store_name);
        }
      } catch (e: any) {
        if (e.status === 401) store = { unlinked: true };
      }
    }
    return {
      linked: true,
      comercioId: l.comercio_id,
      storeName: store?.name || l.store_name,
      fulfillmentMode: store?.fulfillmentMode || l.fulfillment_mode,
      storeActive: store ? store.isActive !== false && store.approved !== false : null,
      storePaused: store?.isPaused === true,
      unlinkedInGo: store?.unlinked === true,
      publishMode: l.publish_mode,
      publishCategories: safeJson(l.publish_categories, []),
      syncStock: !!l.sync_stock,
      isMainPc: this.isMine(l),
      mainPc: l.poller_host,
      thisPc: this.host,
      linkedAt: l.linked_at,
      publishedCount: Number(pub?.n) || 0,
      lastPushAt: this.lastPushAt || null,
      lastPollAt: this.lastPollAt || null,
      lastError: this.lastError || null,
    };
  }

  async updateSettings(body: { publishMode?: string; publishCategories?: string[]; syncStock?: boolean }) {
    const l = await this.getLink(true);
    if (!l) throw new BadRequestException('La caja no está vinculada con GO');
    const mode = ['all', 'categories', 'selected', 'sold'].includes(String(body.publishMode)) ? String(body.publishMode) : l.publish_mode;
    const cats = Array.isArray(body.publishCategories) ? body.publishCategories.map(String).slice(0, 500) : safeJson(l.publish_categories, []);
    const stock = body.syncStock === undefined ? l.sync_stock : (body.syncStock ? 1 : 0);
    await this.prisma.$executeRawUnsafe(`UPDATE go_link SET publish_mode = ?, publish_categories = ?, sync_stock = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'main'`,
      mode, JSON.stringify(cats), stock);
    await this.getLink(true);
    this.lastFullAt = 0; // cambió qué se publica: publicación completa
    this.reconcile().catch(() => {});
    return this.status();
  }

  // ───────────────────────────────────────────── qué se publica

  /** Productos con su estado en GO: para la pantalla de elegir qué publicar */
  async listProducts(q: { search?: string; categoryId?: string; only?: string }) {
    const l = await this.getLink();
    const rows = await this.candidates(l);
    const s = String(q.search || '').trim().toLowerCase();
    return rows
      .filter((r) => (!q.categoryId || r.category_id === q.categoryId) && (!s || r.name.toLowerCase().includes(s) || String(r.barcode || '').includes(s)))
      .filter((r) => (q.only === 'published' ? r.published : q.only === 'hidden' ? !r.published : true))
      .slice(0, 300)
      .map((r) => ({ id: r.id, name: r.name, barcode: r.barcode, price: r.sale_price, category: r.go_category && !realCategory(r.category) ? `En GO: ${r.go_category}` : (r.category || null), categoryId: r.category_id, published: r.published, override: r.override, reason: r.reason }));
  }

  /**
   * Saca todos los productos de la tienda de GO: "Solo los que elijo" sin nada elegido (también
   * se olvidan los elegidos a mano). GO los oculta en la próxima publicación, en unos segundos.
   */
  async unpublishAll() {
    const l = await this.getLink(true);
    if (!l) throw new BadRequestException('La caja no está vinculada con GO');
    await this.prisma.$executeRawUnsafe(`UPDATE go_link SET publish_mode = 'selected', updated_at = CURRENT_TIMESTAMP WHERE id = 'main'`);
    await this.prisma.$executeRawUnsafe(`UPDATE go_products SET publish = NULL, updated_at = CURRENT_TIMESTAMP WHERE publish = 1`);
    await this.getLink(true);
    this.lastFullAt = 0; // publicación completa: GO oculta todo lo que tenía
    this.reconcile().catch(() => {});
    return this.status();
  }

  /** publish: true / false fija el producto; null vuelve a la regla general */
  async setProductsPublish(ids: string[], publish: boolean | null) {
    const list = (Array.isArray(ids) ? ids : []).map(String).slice(0, 1000);
    for (const id of list) {
      if (publish === null) await this.prisma.$executeRawUnsafe(`UPDATE go_products SET publish = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND publish IS NOT NULL`, id);
      else await this.prisma.$executeRawUnsafe(
        `INSERT INTO go_products (id, publish, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(id) DO UPDATE SET publish = excluded.publish, updated_at = CURRENT_TIMESTAMP WHERE go_products.publish IS NOT excluded.publish`,
        id, publish ? 1 : 0);
    }
    this.touch();
    return { ok: true, count: list.length };
  }

  private activePromos() {
    return this.prisma.promotion.findMany({ where: { isActive: true }, include: { products: true } });
  }

  /** Las promos de la caja y si se ven en GO (o por qué no) */
  async listPromos() {
    return promosForGo(await this.activePromos(), await this.candidates(await this.getLink())).states;
  }

  /**
   * Todos los productos activos con su motivo de publicarse o no. La foto no se lee entera:
   * alcanza con una huella (largo, principio y final) para saber si cambió.
   */
  private async candidates(l: Link | null) {
    const mode = l?.publish_mode || 'selected';
    // "Lo que se vende": la última venta de cada producto (solo en ese modo: recorre las ventas)
    const sold = mode === 'sold';
    // La huella de la foto sale de la foto en sí (product_images), como cuando vivía en products:
    // así el paso de las fotos a su tabla no hace que se vuelvan a subir todas
    const IMG = `CASE WHEN pi.data IS NOT NULL THEN pi.data ELSE p.image_url END`;
    const rows: any[] = await this.prisma.$queryRawUnsafe(`
      SELECT p.id, p.barcode, p.name, p.description, CAST(p.sale_price AS REAL) AS sale_price, CAST(p.stock AS REAL) AS stock,
             p.unlimited_stock, p.unit, p.category_id, c.name AS category,
             length(${IMG}) AS img_len, substr(${IMG}, 1, 40) AS img_head, substr(${IMG}, -40) AS img_tail,
             g.publish AS override, g.go_category, g.missing_at, sc.percentage AS sc_pct, sc.payment_methods AS sc_pm${sold ? ', ls.last_sold' : ''}
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN go_products g ON g.id = p.id
      LEFT JOIN product_images pi ON pi.product_id = p.id
      LEFT JOIN surcharges sc ON sc.category_id = p.category_id
      ${sold ? `LEFT JOIN (SELECT si.product_id AS pid, MAX(s.created_at) AS last_sold FROM sale_items si JOIN sales s ON s.id = si.sale_id
                 WHERE s.status = 'COMPLETED' GROUP BY si.product_id) ls ON ls.pid = p.id` : ''}
      WHERE p.is_active = 1`);
    const cats = new Set(safeJson<string[]>(l?.publish_categories, []));
    return rows.map((r) => {
      const override = r.override === null || r.override === undefined ? null : Number(r.override) === 1;
      let published: boolean;
      let reason = '';
      if (!(num(r.sale_price) > 0)) { published = false; reason = 'Sin precio'; }
      else if (r.unit && !['UNIT', 'PACK'].includes(String(r.unit))) { published = false; reason = 'Por peso o medida: todavía no se publica'; }
      else if (override !== null) { published = override; reason = override ? 'Elegido a mano' : 'Sacado a mano'; }
      else if (mode === 'all') published = true;
      else if (mode === 'selected') { published = false; reason = 'No elegido'; }
      else if (mode === 'sold') {
        const lastSold = toMs(r.last_sold);
        const missingAt = num(r.missing_at);
        if (!lastSold) { published = false; reason = 'Todavía no se vendió'; }
        // Lo que el repartidor no encontró vuelve cuando se vende de nuevo en la caja
        else if (missingAt && missingAt >= lastSold) { published = false; reason = 'El repartidor no lo encontró: vuelve cuando se venda'; }
        else published = true;
      }
      else { published = cats.has(r.category_id || NO_CATEGORY); if (!published) reason = 'Rubro sin publicar'; }
      // Recargo del rubro al pagar con transferencia (en la caja: Mercado Pago o transferencia)
      const pms = String(r.sc_pm || '').split(',').map((x) => x.trim().toUpperCase());
      const transferSurcharge = num(r.sc_pct) > 0 && (pms.includes('MERCADOPAGO') || pms.includes('TRANSFER')) ? num(r.sc_pct) : 0;
      return { ...r, name: String(r.name || ''), override, published, reason, transferSurcharge };
    });
  }

  // ───────────────────────────────────────────── rubros de GO (IA)

  /**
   * Lo que se publica sin rubro en la caja recibe un "Rubro › Subrubro" de la tienda de GO,
   * elegido por la IA de Ventra de una lista fija (functions/ai.js, GO_TAXONOMY). Una tanda de
   * hasta 150 por publicación; queda guardado y no se vuelve a pedir. Los rubros de la caja no se tocan.
   */
  private async classifyForGo(wanted: any[]) {
    if (Date.now() < this.classifyPausedUntil) return;
    const todo = wanted.filter((r) => !realCategory(r.category) && !r.go_category).slice(0, 150);
    if (!todo.length) return;
    let items: { i: number; rubro: string }[] = [];
    try {
      const out = await this.ai.call('gocats', { names: todo.map((r) => r.name) });
      items = Array.isArray(out?.result?.items) ? out.result.items : [];
    } catch (e: any) {
      // Se publica igual sin rubro. Tope del mes o del día (429): se reintenta en una hora; cualquier
      // otra falla (sin internet, la IA no respondió) en 10 minutos, para no frenar el ordenado
      this.classifyPausedUntil = Date.now() + (e?.getStatus?.() === 429 ? 60 : 10) * 60_000;
      this.logger.warn(`No se pudieron ordenar los productos de GO: ${e?.message || e}`);
      return;
    }
    for (const it of items) {
      const r = todo[it.i];
      const rubro = String(it.rubro || '').slice(0, 80);
      if (!r || !rubro) continue;
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO go_products (id, publish, go_category, updated_at) VALUES (?, NULL, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(id) DO UPDATE SET go_category = excluded.go_category, updated_at = CURRENT_TIMESTAMP`,
        r.id, rubro);
      r.go_category = rubro;
    }
  }

  private saleStats: Map<string, { sold: number; pairs: string[] }> = new Map();
  private saleStatsAt = 0;

  /**
   * Ventas de los últimos 90 días, una vez cada 6 horas: en cuántos tickets aparece cada producto
   * ("Lo más vendido" en GO) y con qué otros productos se compra más ("Combiná con…").
   */
  private async salesStats() {
    if (Date.now() - this.saleStatsAt < FULL_MS) return this.saleStats;
    this.saleStatsAt = Date.now();
    try {
      const since = Date.now() - 90 * 86_400_000;
      const rows: any[] = await this.prisma.$queryRawUnsafe(
        `SELECT si.sale_id AS s, si.product_id AS p FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'COMPLETED' AND ((typeof(s.created_at) = 'integer' AND s.created_at >= ?) OR (typeof(s.created_at) = 'text' AND s.created_at >= ?))`,
        since, new Date(since).toISOString());
      const bySale = new Map<string, Set<string>>();
      for (const x of rows) {
        if (!bySale.has(x.s)) bySale.set(x.s, new Set());
        bySale.get(x.s)!.add(String(x.p));
      }
      const sold = new Map<string, number>();
      const co = new Map<string, Map<string, number>>();
      for (const set of bySale.values()) {
        const arr = [...set];
        for (const a of arr) sold.set(a, (sold.get(a) || 0) + 1);
        // Tickets grandes (compras del mes) no dicen qué se lleva junto
        if (arr.length < 2 || arr.length > 15) continue;
        for (const a of arr) {
          const m = co.get(a) || new Map<string, number>();
          for (const b of arr) if (a !== b) m.set(b, (m.get(b) || 0) + 1);
          co.set(a, m);
        }
      }
      const out = new Map<string, { sold: number; pairs: string[] }>();
      for (const [p, n] of sold) {
        // Por afinidad, no por cantidad: lo que se lleva con todo (pan, cigarrillos) no es "combiná con"
        const pairs = [...(co.get(p) || new Map<string, number>())].filter(([, c]) => c >= 3)
          .map(([id, c]) => [id, c / Math.sqrt(sold.get(id) || 1)] as [string, number])
          .sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => id);
        out.set(p, { sold: n, pairs });
      }
      this.saleStats = out;
    } catch (e: any) {
      this.logger.warn(`No se pudieron calcular las ventas para GO: ${e?.message || e}`);
    }
    return this.saleStats;
  }

  /** Venta en la caja: en "Lo que se vende" se publica en unos segundos lo que todavía no estaba */
  async onSale() {
    const l = await this.getLink();
    if (l && l.publish_mode === 'sold') this.touch();
  }

  // ───────────────────────────────────────────── publicar

  /** Un producto cambió en esta caja: se publica en unos segundos (si esta es la PC de GO) */
  touch() {
    if (this.touchTimer) clearTimeout(this.touchTimer);
    this.touchTimer = setTimeout(() => { this.touchTimer = null; this.reconcile().catch(() => {}); }, 3000);
    this.touchTimer.unref?.();
  }

  async syncNow() {
    this.lastFullAt = 0;
    await this.reconcile();
    await this.pollOrders();
    return this.status();
  }

  /**
   * Compara lo que hay en la caja con lo último que se mandó a GO y manda solo lo distinto.
   * Cada 6 horas (o si cambió qué se publica) manda además la lista completa de lo publicado,
   * así GO oculta lo que quedó afuera aunque se haya perdido algún aviso.
   */
  reconcile(): Promise<unknown> {
    if (this.running) return this.running;
    this.running = this.doReconcile().finally(() => { this.running = null; });
    return this.running;
  }

  /**
   * ¿Esta caja publica el catálogo? La que publica deja su señal cada 2 minutos. Si no hay señal
   * hace 10 minutos (apagada), toma el lugar la primera que esté prendida; una PC además se lo
   * toma a la caja web, que se apaga sin uso: así publica la PC del kiosco, siempre prendida.
   */
  private async claimPublisher(l: Link): Promise<boolean> {
    const now = Date.now();
    const seen = num(l.poller_seen_ms);
    if (this.isMine(l)) {
      // La caja web que se mudó de máquina anota el nombre nuevo
      if (now - seen > 2 * 60_000 || l.poller_host !== this.host) {
        await this.prisma.$executeRawUnsafe(`UPDATE go_link SET poller_host = ?, poller_seen_ms = ?, poller_kind = ? WHERE id = 'main'`, this.host, now, IS_CLOUD ? 'cloud' : 'pc');
        await this.getLink(true);
      }
      return true;
    }
    const stale = now - seen > PUBLISHER_STALE_MS;
    if (!stale && (IS_CLOUD || l.poller_kind !== 'cloud')) return false;
    this.logger.log(`GO: esta caja publica el catálogo desde ahora (antes ${l.poller_host}${stale ? ', sin señales' : ', la caja web'})`);
    await this.prisma.$executeRawUnsafe(`UPDATE go_link SET poller_host = ?, poller_kind = ?, poller_seen_ms = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'main'`,
      this.host, IS_CLOUD ? 'cloud' : 'pc', now);
    await this.getLink(true);
    this.lastFullAt = 0; // la primera vez compara y manda todo
    return true;
  }

  private async doReconcile() {
    const l = await this.getLink();
    if (!l || !(await this.claimPublisher(l))) return;
    const syncStock = !!l.sync_stock;
    const all = await this.candidates(l);
    const wanted = all.filter((r) => r.published);
    await this.classifyForGo(wanted);
    const stats = await this.salesStats();
    const sent: any[] = await this.prisma.$queryRawUnsafe(`SELECT id, data_fp, image_fp FROM go_published`);
    const sentMap = new Map(sent.map((s) => [s.id, s]));
    const changed: { r: any; dataFp: string; imageFp: string | null; withImage: boolean; combo?: GoCombo }[] = [];
    for (const r of wanted) {
      const st = stats.get(r.id);
      r.sold = st?.sold || 0;
      r.pairs = st?.pairs || [];
      // Las ventas van por escalón (1, 2, 4, 8…): así no se reenvía el producto en cada venta
      const dataFp = fp([r.name, num(r.sale_price), r.barcode || '', r.category || '', r.go_category || '', r.description || '', syncStock ? (r.unlimited_stock ? 'inf' : Math.max(0, Math.floor(num(r.stock)))) : '',
        Math.round(Math.log2(r.sold + 1)), r.pairs.join('|'), r.transferSurcharge || 0]);
      const imageFp = r.img_len ? fp([r.img_len, r.img_head, r.img_tail]) : null;
      const prev = sentMap.get(r.id);
      if (!prev || prev.data_fp !== dataFp || (prev.image_fp || null) !== imageFp) {
        changed.push({ r, dataFp, imageFp, withImage: !!imageFp && (!prev || (prev.image_fp || null) !== imageFp) });
      }
    }
    // Promociones y Combos de la caja (go-promos.ts). Los combos van últimos: GO ya tiene lo que incluyen
    const promos = promosForGo(await this.activePromos(), all);
    for (const c of promos.combos) {
      const dataFp = fp([c.name, c.price, c.regular, c.items, syncStock ? c.stock : '', Math.round(Math.log2(c.sold + 1) * 2)]);
      if (sentMap.get(c.id)?.data_fp !== dataFp) changed.push({ r: { id: c.id }, dataFp, imageFp: null, withImage: false, combo: c });
    }
    const offersFp = fp([l.comercio_id, promos.offers]);
    const sendOffers = offersFp !== this.offersFp || Date.now() - this.lastFullAt > FULL_MS;
    const wantedIds = new Set([...wanted.map((r) => r.id), ...promos.combos.map((c) => c.id)]);
    const deletes = sent.filter((s) => !wantedIds.has(s.id)).map((s) => s.id);
    const full = Date.now() - this.lastFullAt > FULL_MS;
    if (!changed.length && !deletes.length && !full && !sendOffers) return;

    try {
      // Tandas de hasta 200 productos y ~4 MB (las fotos van incrustadas)
      let batch: typeof changed = [];
      let bytes = 0;
      const send = async (last: boolean) => {
        const upserts: any[] = [];
        for (const c of batch) {
          if (c.combo) {
            const { id, name, price, items, regular, stock, sold } = c.combo;
            upserts.push({ ventraId: id, name, price, sold, combo: { items, regular }, ...(syncStock ? { stock } : {}) });
            continue;
          }
          let image: string | undefined;
          if (c.withImage) {
            const [row]: any[] = await this.prisma.$queryRawUnsafe(`SELECT image_url FROM products WHERE id = ?`, c.r.id);
            const url = String((await resolveProductImage(this.prisma, row?.image_url)) || '');
            if (url.startsWith('data:image/') || /^https:\/\//.test(url)) image = url;
          }
          upserts.push({
            ventraId: c.r.id, barcode: c.r.barcode || '', name: c.r.name, price: num(c.r.sale_price),
            category: realCategory(c.r.category), description: c.r.description || '',
            // Sin rubro en la caja: el de GO que eligió la IA ("Rubro › Subrubro")
            ...(!realCategory(c.r.category) && c.r.go_category ? { goCategory: c.r.go_category } : {}),
            // "Lo más vendido" y "Combiná con…" de la tienda
            sold: c.r.sold, pairs: c.r.pairs,
            // % que se suma si el cliente paga con transferencia (Configuración → Recargos de la caja)
            transferSurcharge: c.r.transferSurcharge || 0,
            ...(syncStock ? { stock: c.r.unlimited_stock ? 9999 : Math.max(0, Math.floor(num(c.r.stock))) } : {}),
            ...(image ? { image } : {}),
          });
        }
        const body: any = { upserts, syncStock };
        if (last) {
          body.deletes = deletes;
          if (full) body.publishedIds = [...wantedIds];
          if (sendOffers) body.offers = promos.offers;
        }
        const r = await this.bridge('catalog', body, l.api_key);
        const failed = new Set((r?.errors || []).map((e: any) => e.ventraId));
        for (const c of batch) {
          if (failed.has(c.r.id)) continue;
          await this.prisma.$executeRawUnsafe(
            `INSERT INTO go_published (id, data_fp, image_fp, pushed_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(id) DO UPDATE SET data_fp = excluded.data_fp, image_fp = excluded.image_fp, pushed_at = CURRENT_TIMESTAMP`,
            c.r.id, c.dataFp, c.imageFp);
        }
        batch = [];
        bytes = 0;
      };
      for (const c of changed) {
        const size = c.withImage ? num(c.r.img_len) + 400 : 400;
        if (batch.length && (batch.length >= MAX_BATCH || bytes + size > MAX_BATCH_BYTES)) await send(false);
        batch.push(c);
        bytes += size;
      }
      await send(true);
      if (deletes.length) {
        for (const id of deletes) await this.prisma.$executeRawUnsafe(`DELETE FROM go_published WHERE id = ?`, id);
      }
      if (full) this.lastFullAt = Date.now();
      this.offersFp = offersFp;
      this.lastPushAt = Date.now();
      this.lastError = '';
      if (changed.length || deletes.length) this.logger.log(`Catálogo publicado en GO: ${changed.length} cambios, ${deletes.length} sacados`);
    } catch (e: any) {
      this.lastError = e.message || 'No se pudo publicar en GO';
      this.logger.warn(`No se pudo publicar en GO: ${this.lastError}`);
    }
  }

  // ───────────────────────────────────────────── pedidos

  // Avisos ya dados en esta caja (el pedido puede llegar por la sincronización antes de consultarlo)
  private alerted = new Set<string>();
  private seenStatus = new Map<string, string>();

  /**
   * En la nube, la caja que publica en GO deja una marca en su carpeta: el anfitrión
   * (apps/cloud-host/host.js) no la apaga por falta de uso y la vuelve a levantar si se reinicia.
   * Si no, mientras nadie la usaba no viajaban ni los pedidos ni los precios.
   */
  private keepAlive(l: Link | null) {
    if (process.env.VENTRA_NODE_KIND !== 'cloud') return;
    const file = path.join(process.cwd(), 'go-keepalive');
    try {
      if (l && this.isMine(l)) fs.writeFileSync(file, String(Date.now()));
      else if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch { /* sin disco: el anfitrión la apaga como antes */ }
  }

  /**
   * Pedidos de GO. Los consultan todas las cajas vinculadas (no solo la que publica el catálogo):
   * así la PC del kiosco, que está siempre prendida, avisa y tiene sus números aunque la caja
   * web esté apagada. Escribir el mismo pedido desde dos cajas no hace daño: si no cambió
   * (misma huella) no se escribe.
   */
  async pollOrders() {
    const l = await this.getLink();
    this.keepAlive(l);
    if (!l) return;
    const [last]: any[] = await this.prisma.$queryRawUnsafe(`SELECT MAX(created_ms) AS m FROM go_orders`);
    const open: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT id, number FROM go_orders WHERE status NOT IN ('completed','delivered','cancelled') AND created_ms > ? ORDER BY created_ms DESC LIMIT 100`,
      Date.now() - 4 * 864e5);
    let r: any;
    try {
      r = await this.bridge('orders', { since: Number(last?.m) || 0, openIds: open.map((o) => o.id) }, l.api_key);
    } catch (e: any) {
      this.lastError = e.message;
      return;
    }
    this.lastPollAt = Date.now();
    const known: any[] = await this.prisma.$queryRawUnsafe(`SELECT id, fingerprint, status FROM go_orders WHERE id IN (${(r.orders || []).map(() => '?').join(',') || "''"})`, ...(r.orders || []).map((o: any) => o.id));
    const knownMap = new Map(known.map((k) => [k.id, k]));
    for (const o of r.orders || []) {
      // "No había": en "Lo que se vende" sale de la tienda hasta que se vuelva a vender en la caja
      for (const it of Array.isArray(o.items) ? o.items : []) {
        if (it?.shopStatus !== 'missing' || !it.ventraId || String(it.ventraId).startsWith(PROMO_PREFIX)) continue;
        const at = num(o.completedAt) || num(o.createdAt) || Date.now();
        await this.prisma.$executeRawUnsafe(
          `INSERT INTO go_products (id, publish, missing_at, updated_at) VALUES (?, NULL, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(id) DO UPDATE SET missing_at = MAX(COALESCE(go_products.missing_at, 0), excluded.missing_at), updated_at = CURRENT_TIMESTAMP
           WHERE COALESCE(go_products.missing_at, 0) < excluded.missing_at`,
          String(it.ventraId), at);
      }
      const f = fp(o);
      const prev = knownMap.get(o.id);
      if (prev && prev.fingerprint === f) continue; // sin cambios: no se escribe (cada escritura viaja por el sync)
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO go_orders (id, number, status, is_shopper, shop_pending, created_ms, completed_ms, cancelled_ms, cancel_reason, customer, driver_name, payment_method, subtotal, estimated_subtotal, total, delivery_cost, items, fingerprint, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(id) DO UPDATE SET number = excluded.number, status = excluded.status, is_shopper = excluded.is_shopper, shop_pending = excluded.shop_pending,
           created_ms = excluded.created_ms, completed_ms = excluded.completed_ms, cancelled_ms = excluded.cancelled_ms, cancel_reason = excluded.cancel_reason,
           customer = excluded.customer, driver_name = excluded.driver_name, payment_method = excluded.payment_method, subtotal = excluded.subtotal,
           estimated_subtotal = excluded.estimated_subtotal, total = excluded.total, delivery_cost = excluded.delivery_cost, items = excluded.items,
           fingerprint = excluded.fingerprint, updated_at = CURRENT_TIMESTAMP`,
        o.id, o.number != null ? String(o.number) : null, o.status, o.isShopper ? 1 : 0, o.shopPending ? 1 : 0,
        num(o.createdAt), o.completedAt || null, o.cancelledAt || null, o.cancelReason || null,
        o.customer || null, o.driverName || null, o.paymentMethod || null,
        num(o.subtotal), num(o.estimatedSubtotal), num(o.total), num(o.deliveryCost), JSON.stringify(o.items || []), f,
      );
    }
    // Los abiertos que pedimos por id y GO no devolvió ya no existen (se borraron desde GO, por
    // ejemplo con "eliminar pedido de la base"): se cierran acá, si no quedaban "en curso" para siempre
    const returned = new Set((r.orders || []).map((o: any) => o.id));
    for (const g of open.filter((o) => !returned.has(o.id))) {
      const n = await this.prisma.$executeRawUnsafe(
        `UPDATE go_orders SET status = 'cancelled', cancelled_ms = ?, cancel_reason = 'Eliminado en GO', fingerprint = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status NOT IN ('completed','delivered','cancelled')`, Date.now(), g.id);
      if (n) try { this.events.server?.emit('go:order', { type: 'status', id: g.id, number: g.number, status: 'cancelled' }); } catch { /* sin pantallas conectadas */ }
    }
    // Avisos en esta caja: pedido nuevo (de los últimos 30 minutos) o cambio de estado
    for (const o of r.orders || []) {
      try {
        const fresh = num(o.createdAt) > Date.now() - 30 * 60_000;
        if (!this.alerted.has(o.id)) {
          this.alerted.add(o.id);
          if (fresh && !FINAL.includes(o.status)) this.events.server?.emit('go:order', { type: 'new', id: o.id, number: o.number, count: (o.items || []).length, isShopper: o.isShopper, status: o.status });
        } else if (this.seenStatus.get(o.id) !== o.status) {
          this.events.server?.emit('go:order', { type: 'status', id: o.id, number: o.number, status: o.status, isShopper: o.isShopper });
        }
        this.seenStatus.set(o.id, o.status);
      } catch { /* sin pantallas conectadas */ }
    }
    this.lastError = '';
  }

  async listOrders(q: { from?: string; to?: string; status?: string }) {
    const { from, to } = range(q.from, q.to);
    const rows: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT * FROM go_orders WHERE created_ms >= ? AND created_ms < ? ORDER BY created_ms DESC LIMIT 1000`, from, to);
    return rows
      .filter((r) => !q.status || (q.status === 'open' ? !FINAL.includes(r.status) : q.status === 'delivered' ? ['completed', 'delivered'].includes(r.status) : r.status === q.status))
      .map(toOrder);
  }

  /** Estadísticas de los pedidos de GO en un período (fechas YYYY-MM-DD, hora local) */
  async stats(q: { from?: string; to?: string }) {
    const { from, to } = range(q.from, q.to);
    const rows: any[] = await this.prisma.$queryRawUnsafe(`SELECT * FROM go_orders WHERE created_ms >= ? AND created_ms < ?`, from, to);
    const orders = rows.map(toOrder);
    const delivered = orders.filter((o) => ['completed', 'delivered'].includes(o.status));
    const cancelled = orders.filter((o) => o.status === 'cancelled');
    const open = orders.filter((o) => !FINAL.includes(o.status));
    const revenue = delivered.reduce((s, o) => s + o.subtotal, 0);
    const products = new Map<string, { name: string; qty: number; amount: number }>();
    const missing = new Map<string, { name: string; times: number }>();
    const byHour = Array(24).fill(0);
    const byWeekday = Array(7).fill(0);
    const byDay = new Map<string, { orders: number; amount: number }>();
    let minutes = 0;
    let timed = 0;
    for (const o of delivered) {
      const d = new Date(o.createdMs);
      byHour[d.getHours()]++;
      byWeekday[d.getDay()]++;
      const day = ymd(d);
      const cur = byDay.get(day) || { orders: 0, amount: 0 };
      byDay.set(day, { orders: cur.orders + 1, amount: cur.amount + o.subtotal });
      if (o.completedMs && o.completedMs > o.createdMs) { minutes += (o.completedMs - o.createdMs) / 60000; timed++; }
      for (const it of o.items) {
        const key = it.ventraId || it.name;
        if (it.shopStatus === 'missing') {
          const m = missing.get(key) || { name: it.name, times: 0 };
          m.times++;
          missing.set(key, m);
          continue;
        }
        const name = it.replacement?.name || it.name;
        const p = products.get(it.replacement ? `r:${name}` : key) || { name, qty: 0, amount: 0 };
        p.qty += num(it.qty);
        p.amount += num(it.qty) * num(it.price);
        products.set(it.replacement ? `r:${name}` : key, p);
      }
    }
    // Lo que faltó también en pedidos cancelados porque no había nada
    for (const o of cancelled) for (const it of o.items) if (it.shopStatus === 'missing') {
      const key = it.ventraId || it.name;
      const m = missing.get(key) || { name: it.name, times: 0 };
      m.times++;
      missing.set(key, m);
    }
    const reasons = new Map<string, number>();
    for (const o of cancelled) reasons.set(o.cancelReason || 'Sin motivo', (reasons.get(o.cancelReason || 'Sin motivo') || 0) + 1);
    return {
      from, to,
      orders: orders.length,
      delivered: delivered.length,
      cancelled: cancelled.length,
      open: open.length,
      revenue: Math.round(revenue),
      avgTicket: delivered.length ? Math.round(revenue / delivered.length) : 0,
      avgMinutes: timed ? Math.round(minutes / timed) : null,
      itemsSold: [...products.values()].reduce((s, p) => s + p.qty, 0),
      topProducts: [...products.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount).slice(0, 15),
      missing: [...missing.values()].sort((a, b) => b.times - a.times).slice(0, 15),
      cancelReasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
      byHour,
      byWeekday,
      byDay: [...byDay.entries()].map(([day, v]) => ({ day, ...v, amount: Math.round(v.amount) })).sort((a, b) => a.day.localeCompare(b.day)),
    };
  }
}

function safeJson<T>(s: string | null | undefined, fallback: T): T {
  try { return s ? JSON.parse(s) : fallback; } catch { return fallback; }
}

/** "Varios", "Otros", "General"…: para GO es como no tener rubro (lo ordena la IA) */
const realCategory = (name: any) => {
  const n = String(name || '').trim();
  return n && !/^(varios|otros|general|sin rubro|sin categor[ií]a|-)$/i.test(n) ? n : '';
};

/** Fecha de SQLite (número en ms o texto) → ms */
const toMs = (v: any) => (v === null || v === undefined || v === '' ? 0 : typeof v === 'number' || typeof v === 'bigint' ? Number(v) : (Date.parse(String(v)) || Number(v) || 0));

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Fechas YYYY-MM-DD (hora local, "to" incluido). Sin fechas: los últimos 30 días. */
function range(fromS?: string, toS?: string) {
  const parse = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : null);
  const toD = parse(toS) || new Date(new Date().setHours(0, 0, 0, 0));
  const fromD = parse(fromS) || new Date(toD.getTime() - 29 * 864e5);
  return { from: fromD.getTime(), to: toD.getTime() + 864e5 };
}

function toOrder(r: any) {
  return {
    id: r.id,
    number: r.number,
    status: r.status,
    isShopper: !!Number(r.is_shopper),
    shopPending: !!Number(r.shop_pending),
    createdMs: Number(r.created_ms) || 0,
    completedMs: Number(r.completed_ms) || null,
    cancelledMs: Number(r.cancelled_ms) || null,
    cancelReason: r.cancel_reason,
    customer: r.customer,
    driverName: r.driver_name,
    paymentMethod: r.payment_method,
    subtotal: Number(r.subtotal) || 0,
    estimatedSubtotal: Number(r.estimated_subtotal) || 0,
    total: Number(r.total) || 0,
    deliveryCost: Number(r.delivery_cost) || 0,
    items: safeJson<any[]>(r.items, []),
    saleId: r.sale_id || null,
  };
}
