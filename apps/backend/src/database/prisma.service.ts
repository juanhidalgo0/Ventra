import { ensureProductImages } from './product-images';
import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { isDemoMode, demoVisitors, routeToVisitor } from '../modules/system/demo-visitors';

// Subir este valor cada vez que se agreguen tablas/columnas al esquema. Al arrancar con
// una versión distinta a la última aplicada, se hace una copia completa de la base
// ANTES de tocar el esquema (queda en backups/ como "backup_preupdate_*.db").
const SCHEMA_VERSION = '2026-12-16'; // fotos de productos a product_images

/** Cada cuánto se vuelca el WAL al archivo principal. */
const CHECKPOINT_MS = 3 * 60 * 1000;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });

    // Prisma reconnects lazily on ANY query after $disconnect(). During a restore that
    // re-opens (and re-maps) dev.db-shm, so the stale -wal/-shm can never be deleted.
    // While the gate is closed, every query (HTTP polling, license heartbeat, crons)
    // waits here instead of touching the database file.
    this.$use(async (params, next) => {
      while (this.maintenanceGate) {
        await this.maintenanceGate;
      }
      return next(params);
    });

    // Demo pública: cada visitante tiene su propia base (ver demo-visitors.ts)
    if (isDemoMode()) {
      demoVisitors.configure(PrismaService.resolveDbPath());
      return routeToVisitor(this);
    }
  }

  private checkpointTimer: NodeJS.Timeout | null = null;
  private initPromise: Promise<void> | null = null;
  private maintenanceGate: Promise<void> | null = null;
  private releaseMaintenanceGate: (() => void) | null = null;

  /** Ruta absoluta del archivo SQLite, tal como la interpreta Prisma. */
  static resolveDbPath(): string {
    const path = require('path');
    const dbUrl = process.env.DATABASE_URL || 'file:./dev.db';
    let cleanPath = dbUrl.split('?')[0].replace('file:', '');
    if (!path.isAbsolute(cleanPath)) {
      cleanPath = path.resolve(__dirname, '../../prisma', cleanPath);
    }
    return path.normalize(cleanPath);
  }

  /** Blocks all queries until endMaintenance() is called. */
  beginMaintenance() {
    if (this.maintenanceGate) return;
    this.maintenanceGate = new Promise<void>((resolve) => {
      this.releaseMaintenanceGate = resolve;
    });
  }

  endMaintenance() {
    const release = this.releaseMaintenanceGate;
    this.maintenanceGate = null;
    this.releaseMaintenanceGate = null;
    release?.();
  }

  async onModuleInit() {
    await this.ensureInitialized();
  }

  async ensureInitialized() {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        /*
         * Conexión con reintentos.
         *
         * NUNCA se borra el -wal. El WAL no es un archivo de bloqueo: guarda las
         * transacciones ya confirmadas que todavía no bajaron al archivo principal.
         * Borrarlo no libera el lock (el proceso que lo tiene conserva su handle) y
         * tira a la basura todo lo vendido desde el último checkpoint. Una base
         * tomada es una condición pasajera: se espera, no se "repara".
         */
        let connected = false;
        let lastErr: any = null;
        for (let attempt = 1; attempt <= 8; attempt++) {
          try {
            await this.$connect();
            connected = true;
            break;
          } catch (err) {
            lastErr = err;
            console.warn(`[PrismaService] Conexión fallida (intento ${attempt}/8):`, err);
            if (attempt < 8) await new Promise(r => setTimeout(r, Math.min(500 * 2 ** attempt, 8000)));
          }
        }

        if (!connected) {
          // Último recurso: apartar los archivos de transacción SIN borrarlos, para
          // que sigan siendo recuperables a mano si hiciera falta.
          try {
            const dbPath = PrismaService.resolveDbPath();
            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            const fs = require('fs');
            for (const suffix of ['-wal', '-shm', '-journal']) {
              const file = `${dbPath}${suffix}`;
              if (fs.existsSync(file)) {
                const aside = `${file}.bloqueado-${stamp}`;
                fs.renameSync(file, aside);
                console.warn(`[PrismaService] ${suffix} apartado (NO borrado) en ${aside}`);
              }
            }
            await this.$connect();
            connected = true;
            console.warn('[PrismaService] Conectado tras apartar los archivos de transacción. ' +
              'Si faltan datos recientes, están en los archivos .bloqueado-* junto a la base.');
          } catch (asideError) {
            console.error('[PrismaService] No se pudo conectar ni apartando los archivos:', asideError);
          }
        }

        if (!connected) {
          console.error('[PrismaService] CRÍTICO: no se pudo abrir la base. Último error:', lastErr);
          return; // Exit early to prevent fatal crashes during schema checks
        }

        // Apply SQLite High Performance Pragmas (WAL mode, cache in RAM, normal sync, busy timeout)
        try {
          await this.$queryRawUnsafe(`PRAGMA journal_mode = WAL;`);
          await this.$queryRawUnsafe(`PRAGMA synchronous = NORMAL;`);
          await this.$queryRawUnsafe(`PRAGMA busy_timeout = 5000;`);
          await this.$queryRawUnsafe(`PRAGMA cache_size = -64000;`);
          await this.$queryRawUnsafe(`PRAGMA temp_store = MEMORY;`);
          console.log('[PrismaService] SQLite optimizado con éxito (WAL mode + 64MB RAM Cache).');
        } catch (pragmaErr) {
          console.warn('[PrismaService] Could not apply SQLite PRAGMAs:', pragmaErr);
        }

        // Automatically sync schema on startup only if it's a fresh database without tables
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='users';`);
          const isFreshDb = !tableCheck || tableCheck.length === 0;

          if (isFreshDb) {
            const path = require('path');
            const fs = require('fs');
            const parts = ['..', '..', 'node_modules', 'prisma', 'build', 'index.js'];
            const prismaCliPath = path.resolve(__dirname, ...parts);
            // App instalada: no trae la CLI de prisma, trae el esquema completo en SQL
            // (generado al compilar por scripts/gen-init-schema.js).
            const initSql = path.join(__dirname, 'init-schema.sql');

            if (fs.existsSync(initSql)) {
              console.log('[PrismaService] Base de datos vacía detectada. Creando las tablas...');
              const statements = fs.readFileSync(initSql, 'utf8')
                .split(/;\s*(?:\r?\n|$)/)
                .map((st: string) => st.replace(/^\s*--.*$/gm, '').trim())
                .filter(Boolean);
              for (const st of statements) {
                try {
                  await this.$executeRawUnsafe(st);
                } catch (e: any) {
                  // Las tablas que ya existan (creadas en un arranque anterior) no frenan el resto
                  if (!/already exists/i.test(e.message)) console.warn('[PrismaService] Esquema:', e.message);
                }
              }
              console.log(`[PrismaService] Esquema inicial creado (${statements.length} sentencias).`);
            } else if (fs.existsSync(prismaCliPath)) {
              const { execSync } = require('child_process');
              console.log('[PrismaService] Base de datos vacía detectada. Inicializando esquema...');
              execSync(`node "${prismaCliPath}" db push --accept-data-loss --skip-generate`, {
                cwd: path.resolve(__dirname, '../..'),
                stdio: 'inherit'
              });
              console.log('[PrismaService] Sincronización de esquema inicial finalizada con éxito.');
            }
          }
        } catch (err: any) {
          console.error('[PrismaService] Error al verificar esquema en inicio:', err.message);
        }

        // Copia de seguridad previa a la actualización del esquema (una vez por versión)
        const markerFile = require('path').join(process.cwd(), 'backups', '.schema-version');
        try {
          const path = require('path');
          const fs = require('fs');
          const lastVersion = fs.existsSync(markerFile) ? fs.readFileSync(markerFile, 'utf8').trim() : '';
          const hasData: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='users';`);
          if (lastVersion !== SCHEMA_VERSION && hasData.length > 0) {
            const dir = path.dirname(markerFile);
            fs.mkdirSync(dir, { recursive: true });
            const d = new Date();
            const pad = (n: number) => String(n).padStart(2, '0');
            const ts = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
            const dest = path.join(dir, `backup_preupdate_${ts}.db`).split(path.sep).join('/').replace(/'/g, "''");
            await this.$executeRawUnsafe(`VACUUM INTO '${dest}';`);
            console.log(`[PrismaService] Copia de seguridad previa a la actualización creada: ${dest}`);
          }
        } catch (err: any) {
          console.error('[PrismaService] No se pudo crear la copia previa a la actualización:', err.message);
        }

        // 1. Ensure app_licenses table exists first (for license status checks on start)
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "app_licenses" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "licenseKey" TEXT NOT NULL DEFAULT '',
              "machineUuid" TEXT NOT NULL DEFAULT '',
              "expiresAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "lastCheckedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `);
        } catch (err) {
          console.error('[PrismaService] Failed to ensure app_licenses table:', err);
        }

        // 1.1 Tabla de fotos sugeridas (buscador de imágenes para ferretería)
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "image_suggestions" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "family_key" TEXT NOT NULL,
              "display_name" TEXT NOT NULL,
              "brand" TEXT,
              "product_ids" TEXT NOT NULL,
              "query" TEXT NOT NULL,
              "candidates" TEXT NOT NULL,
              "best_score" REAL NOT NULL DEFAULT 0,
              "confidence" TEXT NOT NULL,
              "status" TEXT NOT NULL DEFAULT 'PENDING',
              "chosen_url" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `);
          await this.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "image_suggestions_family_key_key" ON "image_suggestions"("family_key");`);
          await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "image_suggestions_status_idx" ON "image_suggestions"("status");`);
        } catch (err) {
          console.error('[PrismaService] Failed to ensure image_suggestions table:', err);
        }

        // 2. Auto-migrate products table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='products';`);
          if (tableCheck.length > 0) {
            const productColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(products);`);
            const hasPresentationType = productColumns.some(c => c.name === 'presentation_type');
            if (!hasPresentationType) {
              console.log('[PrismaService] Auto-migrating products table: adding presentation_type...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN presentation_type TEXT NOT NULL DEFAULT 'UNIT';`);
            }
            const hasUnitsPerPack = productColumns.some(c => c.name === 'units_per_pack');
            if (!hasUnitsPerPack) {
              console.log('[PrismaService] Auto-migrating products table: adding units_per_pack...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN units_per_pack INTEGER NOT NULL DEFAULT 1;`);
            }
            const hasUnlimitedStock = productColumns.some(c => c.name === 'unlimited_stock');
            if (!hasUnlimitedStock) {
              console.log('[PrismaService] Auto-migrating products table: adding unlimited_stock...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN unlimited_stock INTEGER NOT NULL DEFAULT 0;`);
            }
            const hasAllowCustomPrice = productColumns.some(c => c.name === 'allow_custom_price');
            if (!hasAllowCustomPrice) {
              console.log('[PrismaService] Auto-migrating products table: adding allow_custom_price...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN allow_custom_price INTEGER NOT NULL DEFAULT 0;`);
            }
            const hasLocation = productColumns.some(c => c.name === 'location');
            if (!hasLocation) {
              console.log('[PrismaService] Auto-migrating products table: adding location...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN location TEXT DEFAULT NULL;`);
            }
            const hasWholesalePrice = productColumns.some(c => c.name === 'wholesale_price');
            if (!hasWholesalePrice) {
              console.log('[PrismaService] Auto-migrating products table: adding wholesale_price...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN wholesale_price REAL DEFAULT NULL;`);
            }
            const hasWholesaleMinQty = productColumns.some(c => c.name === 'wholesale_min_qty');
            if (!hasWholesaleMinQty) {
              console.log('[PrismaService] Auto-migrating products table: adding wholesale_min_qty...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN wholesale_min_qty REAL DEFAULT NULL;`);
            }
            const hasTradePrice = productColumns.some(c => c.name === 'trade_price');
            if (!hasTradePrice) {
              console.log('[PrismaService] Auto-migrating products table: adding trade_price...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN trade_price REAL DEFAULT NULL;`);
            }
            const hasIsKit = productColumns.some(c => c.name === 'is_kit');
            if (!hasIsKit) {
              console.log('[PrismaService] Auto-migrating products table: adding is_kit...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN is_kit INTEGER NOT NULL DEFAULT 0;`);
            }
            const hasEquivalents = productColumns.some(c => c.name === 'equivalents');
            if (!hasEquivalents) {
              console.log('[PrismaService] Auto-migrating products table: adding equivalents...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN equivalents TEXT DEFAULT NULL;`);
            }
            const hasPieceSize = productColumns.some(c => c.name === 'piece_size');
            if (!hasPieceSize) {
              console.log('[PrismaService] Auto-migrating products table: adding piece_size...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN piece_size REAL DEFAULT NULL;`);
            }
            const hasShowOnline = productColumns.some(c => c.name === 'show_online');
            if (!hasShowOnline) {
              console.log('[PrismaService] Auto-migrating products table: adding show_online...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN show_online INTEGER NOT NULL DEFAULT 0;`);
            }
            const hasTaxRate = productColumns.some(c => c.name === 'tax_rate');
            if (!hasTaxRate) {
              console.log('[PrismaService] Auto-migrating products table: adding tax_rate...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN tax_rate REAL NOT NULL DEFAULT 0;`);
            }
            const hasListPrice = productColumns.some(c => c.name === 'list_price');
            if (!hasListPrice) {
              console.log('[PrismaService] Auto-migrating products table: adding list_price and discounts...');
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN list_price REAL DEFAULT NULL;`);
            }
            for (const col of ['discount1', 'discount2', 'discount3']) {
              if (!productColumns.some(c => c.name === col)) {
                await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN ${col} REAL NOT NULL DEFAULT 0;`);
              }
            }
            // Indumentaria: variantes (talle / color) de un mismo modelo
            for (const col of ['base_name', 'variant_group_id', 'variant_attrs']) {
              if (!productColumns.some(c => c.name === col)) {
                console.log(`[PrismaService] Auto-migrating products table: adding ${col}...`);
                await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN ${col} TEXT DEFAULT NULL;`);
              }
            }
            // Vencimientos por lote
            if (!productColumns.some(c => c.name === 'track_expiry')) {
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN track_expiry INTEGER NOT NULL DEFAULT 0;`);
            }
            if (!productColumns.some(c => c.name === 'expiry_alert_days')) {
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN expiry_alert_days INTEGER NOT NULL DEFAULT 7;`);
            }
            // Distribuidora: precio del bulto entero (las unidades por bulto son units_per_pack)
            if (!productColumns.some(c => c.name === 'pack_price')) {
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN pack_price REAL DEFAULT NULL;`);
            }
            // Distribuidora: el bulto con un % de descuento sobre el precio de cada lista (en vez de un precio fijo)
            if (!productColumns.some(c => c.name === 'pack_discount')) {
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN pack_discount REAL DEFAULT NULL;`);
            }
            // Compras: el costo con el que se calculó el precio de venta cuando una oferta bajó el costo y
            // el precio quedó igual. La compra siguiente mantiene el margen contra este costo (sin saltos)
            if (!productColumns.some(c => c.name === 'margin_cost')) {
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN margin_cost REAL DEFAULT NULL;`);
            }
            // Dónde se vende el producto: mostrador, reparto (mayorista) o los dos (null)
            if (!productColumns.some(c => c.name === 'sales_channel')) {
              await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN sales_channel TEXT DEFAULT NULL;`);
            }
            // Preventa: el precio que tenía el producto antes del último cambio. Un pedido tomado sin
            // señal entra con el precio del momento en que se hizo (ver preorders.service). Lo anota
            // un trigger, así lo cubre cualquier camino: la ficha, el aumento masivo, la planilla o
            // un cambio que llega de otra caja.
            for (const [col, type] of [['prev_sale_price', 'REAL'], ['prev_pack_price', 'REAL'], ['price_changed_at', 'INTEGER']]) {
              if (!productColumns.some(c => c.name === col)) await this.$executeRawUnsafe(`ALTER TABLE products ADD COLUMN ${col} ${type} DEFAULT NULL;`);
            }
            await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "ventra_price_prev" AFTER UPDATE OF sale_price, pack_price ON products
              WHEN OLD.sale_price IS NOT NEW.sale_price OR OLD.pack_price IS NOT NEW.pack_price
              BEGIN UPDATE products SET prev_sale_price = OLD.sale_price, prev_pack_price = OLD.pack_price,
                price_changed_at = CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER) WHERE id = NEW.id; END`);
            // Productos que un empleado dio de alta desde la caja (código no registrado): el dueño
            // los revisa y decide si los deja así, los edita o los borra. id = el del producto.
            // Tabla aparte (no una columna de products): se sincroniza sola entre las cajas.
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "product_reviews" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "product_name" TEXT NOT NULL,
              "user_name" TEXT,
              "image_source" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            // Aumentar precios por grupos: cada guardado con los precios de antes, para "Deshacer
            // último aumento" (ver price-editor.service). Se sincroniza sola: se puede deshacer
            // desde otra caja.
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "price_batches" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "created_at" INTEGER NOT NULL,
              "user_id" TEXT,
              "user_name" TEXT,
              "label" TEXT,
              "count" INTEGER NOT NULL DEFAULT 0,
              "items" TEXT NOT NULL,
              "undone_at" INTEGER
            );`);
            // La foto de dónde salió (enlace): al confirmarlo el dueño, va al catálogo compartido
            const reviewCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(product_reviews)`);
            if (!reviewCols.some((c) => c.name === 'image_source')) await this.$executeRawUnsafe(`ALTER TABLE product_reviews ADD COLUMN image_source TEXT DEFAULT NULL;`);
            // Qué producto es cada renglón de las boletas y listas de cada proveedor (su código o su
            // nombre): se aprende al confirmar una compra, y la próxima boleta lo encuentra directo.
            // id = proveedor|c:código o proveedor|n:nombre (tabla aparte: se sincroniza sola).
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "supplier_codes" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "supplier_id" TEXT NOT NULL,
              "product_id" TEXT NOT NULL,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            // Compras escaneadas que esperan revisión: los renglones tal como se leyeron (con los
            // productos que todavía no existen), para no crear nada antes de confirmar.
            // Proveedores: CUIT (para reconocerlo en las boletas) y plazo de pago en días (vencimientos)
            const supplierCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(suppliers)`);
            if (!supplierCols.some((c) => c.name === 'cuit')) await this.$executeRawUnsafe(`ALTER TABLE suppliers ADD COLUMN cuit TEXT DEFAULT NULL;`);
            if (!supplierCols.some((c) => c.name === 'payment_days')) await this.$executeRawUnsafe(`ALTER TABLE suppliers ADD COLUMN payment_days INTEGER DEFAULT NULL;`);
            // Boletas que se cargan solas por proveedor (tanda 6.2): prendido, racha de boletas sin tocar y si el dueño dijo que no
            if (!supplierCols.some((c) => c.name === 'scan_auto')) await this.$executeRawUnsafe(`ALTER TABLE suppliers ADD COLUMN scan_auto INTEGER DEFAULT 0;`);
            if (!supplierCols.some((c) => c.name === 'scan_streak')) await this.$executeRawUnsafe(`ALTER TABLE suppliers ADD COLUMN scan_streak INTEGER DEFAULT 0;`);
            if (!supplierCols.some((c) => c.name === 'scan_auto_declined')) await this.$executeRawUnsafe(`ALTER TABLE suppliers ADD COLUMN scan_auto_declined INTEGER DEFAULT 0;`);
            // Pago a proveedor ↔ su salida de caja: borrar uno anula el otro (antes borrar el gasto en
            // Tesorería dejaba el pago descontando la deuda)
            const payCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(supplier_payments)`);
            if (!payCols.some((c) => c.name === 'cash_movement_id')) await this.$executeRawUnsafe(`ALTER TABLE supplier_payments ADD COLUMN cash_movement_id TEXT DEFAULT NULL;`);
            const purchaseCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(purchases)`);
            if (!purchaseCols.some((c) => c.name === 'draft')) await this.$executeRawUnsafe(`ALTER TABLE purchases ADD COLUMN draft TEXT DEFAULT NULL;`);
            // Fecha de la boleta (AAAA-MM-DD): una boleta más vieja que la última compra no pisa costos ni precios
            if (!purchaseCols.some((c) => c.name === 'invoice_date')) await this.$executeRawUnsafe(`ALTER TABLE purchases ADD COLUMN invoice_date TEXT DEFAULT NULL;`);
            // "Deshacer boleta": cómo estaba cada producto antes de confirmar la compra (costo, precios, si era nuevo)
            if (!purchaseCols.some((c) => c.name === 'undo_info')) await this.$executeRawUnsafe(`ALTER TABLE purchases ADD COLUMN undo_info TEXT DEFAULT NULL;`);
            // Tipo de comprobante (factura, remito, nota de credito): la factura que llega después de su remito no vuelve a sumar stock
            if (!purchaseCols.some((c) => c.name === 'doc_type')) await this.$executeRawUnsafe(`ALTER TABLE purchases ADD COLUMN doc_type TEXT DEFAULT NULL;`);
            // Comprobante fiscal (Factura A/B/C o presupuesto en negro), IVA por alícuota y percepciones, en JSON
            if (!purchaseCols.some((c) => c.name === 'fiscal')) await this.$executeRawUnsafe(`ALTER TABLE purchases ADD COLUMN fiscal TEXT DEFAULT NULL;`);
            // Mercadería facturada que no llegó: reclamos abiertos al proveedor (ver SupplierClaimsService). Fechas en milisegundos.
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "supplier_claims" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "supplier_id" TEXT NOT NULL,
              "purchase_id" TEXT NOT NULL,
              "product_id" TEXT,
              "product_name" TEXT NOT NULL,
              "invoice_number" TEXT,
              "quantity" REAL NOT NULL,
              "unit_cost" REAL NOT NULL DEFAULT 0,
              "status" TEXT NOT NULL DEFAULT 'OPEN',
              "sent_at" INTEGER,
              "resolved_ref" TEXT,
              "resolved_at" INTEGER,
              "created_at" INTEGER NOT NULL,
              "updated_at" INTEGER NOT NULL
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "supplier_claims_status_idx" ON "supplier_claims"("status", "supplier_id");`);
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "product_lots" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "product_id" TEXT NOT NULL,
              "expires_at" DATETIME NOT NULL,
              "quantity" REAL NOT NULL DEFAULT 0,
              "purchase_id" TEXT,
              "status" TEXT NOT NULL DEFAULT 'ACTIVE',
              "note" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              CONSTRAINT "product_lots_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE CASCADE ON UPDATE CASCADE
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "product_lots_product_id_idx" ON "product_lots"("product_id");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "product_lots_status_expires_at_idx" ON "product_lots"("status", "expires_at");`);
            // Historial de avisos de la campanita
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "app_notifications" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "type" TEXT NOT NULL,
              "title" TEXT NOT NULL,
              "body" TEXT NOT NULL DEFAULT '',
              "url" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "read_at" DATETIME
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "app_notifications_created_at_idx" ON "app_notifications"("created_at");`);
            // Preventa: pedidos que toman los vendedores (ver PreOrder)
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "pre_orders" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "order_number" INTEGER NOT NULL,
              "client_id" TEXT,
              "user_id" TEXT NOT NULL,
              "status" TEXT NOT NULL DEFAULT 'PENDING',
              "notes" TEXT,
              "delivery_date" DATETIME,
              "total" REAL NOT NULL DEFAULT 0,
              "sale_id" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              CONSTRAINT "pre_orders_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
              CONSTRAINT "pre_orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "pre_orders_status_idx" ON "pre_orders"("status");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "pre_orders_created_at_idx" ON "pre_orders"("created_at");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "pre_orders_client_id_idx" ON "pre_orders"("client_id");`);
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "pre_order_items" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "order_id" TEXT NOT NULL,
              "product_id" TEXT NOT NULL,
              "product_name" TEXT NOT NULL,
              "quantity" REAL NOT NULL,
              "pack_size" INTEGER,
              "unit_price" REAL NOT NULL,
              "total" REAL NOT NULL,
              CONSTRAINT "pre_order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "pre_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "pre_order_items_order_id_idx" ON "pre_order_items"("order_id");`);
            // Combos en los pedidos (ver preorders/combos.ts)
            const preItemCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(pre_order_items);`);
            for (const [col, type] of [['promo_id', 'TEXT'], ['promo_name', 'TEXT'], ['regular_price', 'REAL']]) {
              if (!preItemCols.some(c => c.name === col)) await this.$executeRawUnsafe(`ALTER TABLE pre_order_items ADD COLUMN ${col} ${type} DEFAULT NULL;`);
            }
            // Encargos (imprenta, trabajos a pedido): ver WorkOrder
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "work_orders" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "number" INTEGER NOT NULL,
              "client_id" TEXT,
              "user_id" TEXT NOT NULL,
              "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
              "priority" TEXT NOT NULL DEFAULT 'MEDIA',
              "received_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "due_at" DATETIME,
              "notes" TEXT,
              "total" REAL NOT NULL DEFAULT 0,
              "deposit" REAL NOT NULL DEFAULT 0,
              "source" TEXT NOT NULL DEFAULT 'LOCAL',
              "online_order_id" TEXT,
              "sale_id" TEXT,
              "ready_at" DATETIME,
              "delivered_at" DATETIME,
              "notified_at" DATETIME,
              "reminded_at" DATETIME,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              CONSTRAINT "work_orders_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
              CONSTRAINT "work_orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "work_orders_status_idx" ON "work_orders"("status");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "work_orders_due_at_idx" ON "work_orders"("due_at");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "work_orders_client_id_idx" ON "work_orders"("client_id");`);
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "work_order_items" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "order_id" TEXT NOT NULL,
              "product_id" TEXT,
              "description" TEXT NOT NULL,
              "specs" TEXT,
              "quantity" REAL NOT NULL,
              "unit_price" REAL NOT NULL,
              "total" REAL NOT NULL,
              CONSTRAINT "work_order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "work_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "work_order_items_order_id_idx" ON "work_order_items"("order_id");`);
            // Salón de restaurantes: mesas, lo pedido y las comandas (ver GastroService)
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "dining_orders" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "type" TEXT NOT NULL DEFAULT 'MESA',
              "table_id" TEXT,
              "label" TEXT NOT NULL,
              "status" TEXT NOT NULL DEFAULT 'OPEN',
              "guests" INTEGER NOT NULL DEFAULT 0,
              "client_name" TEXT,
              "phone" TEXT,
              "address" TEXT,
              "notes" TEXT,
              "user_id" TEXT,
              "user_name" TEXT,
              "bill_at" DATETIME,
              "closed_at" DATETIME,
              "merged_into" TEXT,
              "paid_total" REAL NOT NULL DEFAULT 0,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "dining_orders_status_idx" ON "dining_orders"("status");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "dining_orders_table_id_idx" ON "dining_orders"("table_id");`);
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "dining_items" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "order_id" TEXT NOT NULL,
              "product_id" TEXT NOT NULL,
              "name" TEXT NOT NULL,
              "quantity" REAL NOT NULL,
              "unit_price" REAL NOT NULL,
              "note" TEXT,
              "extras" TEXT,
              "half" TEXT,
              "category_id" TEXT,
              "station" TEXT,
              "paid_qty" REAL NOT NULL DEFAULT 0,
              "user_name" TEXT,
              "voided_at" DATETIME,
              "voided_by" TEXT,
              "void_reason" TEXT,
              "course" INTEGER NOT NULL DEFAULT 0,
              "held" BOOLEAN NOT NULL DEFAULT false,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "dining_items_order_id_idx" ON "dining_items"("order_id");`);
            // Tandas (entrada, principal, postre): bases creadas antes de que existieran
            const diningCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(dining_items);`);
            if (!diningCols.some((c) => c.name === 'course')) await this.$executeRawUnsafe(`ALTER TABLE dining_items ADD COLUMN course INTEGER NOT NULL DEFAULT 0;`);
            if (!diningCols.some((c) => c.name === 'held')) await this.$executeRawUnsafe(`ALTER TABLE dining_items ADD COLUMN held BOOLEAN NOT NULL DEFAULT false;`);
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "table_reservations" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "name" TEXT NOT NULL,
              "phone" TEXT,
              "guests" INTEGER NOT NULL DEFAULT 2,
              "date" TEXT NOT NULL,
              "time" INTEGER NOT NULL,
              "table_id" TEXT,
              "notes" TEXT,
              "status" TEXT NOT NULL DEFAULT 'BOOKED',
              "order_id" TEXT,
              "user_name" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "table_reservations_date_idx" ON "table_reservations"("date");`);
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "dining_tips" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "order_id" TEXT,
              "label" TEXT,
              "user_id" TEXT,
              "waiter" TEXT,
              "amount" REAL NOT NULL,
              "method" TEXT NOT NULL DEFAULT 'EFECTIVO',
              "by" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "dining_tips_created_at_idx" ON "dining_tips"("created_at");`);
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "kitchen_tickets" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "number" INTEGER NOT NULL DEFAULT 0,
              "kind" TEXT NOT NULL DEFAULT 'NUEVO',
              "order_id" TEXT,
              "sale_id" TEXT,
              "station" TEXT NOT NULL,
              "title" TEXT NOT NULL,
              "subtitle" TEXT,
              "notes" TEXT,
              "lines" TEXT NOT NULL,
              "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
              "copies" INTEGER NOT NULL DEFAULT 0,
              "printed_at" DATETIME,
              "print_attempts" INTEGER NOT NULL DEFAULT 0,
              "print_error" TEXT,
              "claimed_at" DATETIME,
              "claimed_by" TEXT,
              "done_at" DATETIME,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "kitchen_tickets_status_idx" ON "kitchen_tickets"("status");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "kitchen_tickets_created_at_idx" ON "kitchen_tickets"("created_at");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "kitchen_tickets_order_id_idx" ON "kitchen_tickets"("order_id");`);
            // Reparto: hoja de carga y de ruta (ver DeliveryRun)
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "delivery_runs" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "run_number" INTEGER NOT NULL,
              "date" DATETIME NOT NULL,
              "driver_name" TEXT,
              "vehicle" TEXT,
              "status" TEXT NOT NULL DEFAULT 'ARMANDO',
              "notes" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "delivery_runs_date_idx" ON "delivery_runs"("date");`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "delivery_runs_status_idx" ON "delivery_runs"("status");`);
            const preOrderCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(pre_orders);`);
            if (!preOrderCols.some(c => c.name === 'run_id')) {
              await this.$executeRawUnsafe(`ALTER TABLE pre_orders ADD COLUMN run_id TEXT DEFAULT NULL;`);
            }
            if (!preOrderCols.some(c => c.name === 'stop_order')) {
              await this.$executeRawUnsafe(`ALTER TABLE pre_orders ADD COLUMN stop_order INTEGER DEFAULT NULL;`);
            }
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "pre_orders_run_id_idx" ON "pre_orders"("run_id");`);
            // Entrega y rendición del reparto
                        for (const [col, type] of [['delivery_status', 'TEXT'], ['delivery_reason', 'TEXT'], ['delivered_items', 'TEXT'], ['paid_cash', 'REAL'], ['paid_transfer', 'REAL'], ['delivered_at', 'DATETIME'], ['prev_cash', 'REAL'], ['prev_transfer', 'REAL'], ['transfer_checked_at', 'DATETIME'], ['transfer_checked_by', 'TEXT']]) {
              if (!preOrderCols.some(c => c.name === col)) await this.$executeRawUnsafe(`ALTER TABLE pre_orders ADD COLUMN ${col} ${type} DEFAULT NULL;`);
            }
            const runCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(delivery_runs);`);
                        for (const [col, type] of [['settled_at', 'DATETIME'], ['expected_cash', 'REAL'], ['cash_received', 'REAL'], ['settled_by', 'TEXT'], ['driver_user_id', 'TEXT'], ['expenses', 'TEXT'], ['expenses_total', 'REAL']]) {
              if (!runCols.some(c => c.name === col)) await this.$executeRawUnsafe(`ALTER TABLE delivery_runs ADD COLUMN ${col} ${type} DEFAULT NULL;`);
            }
                        // Qué hace cada usuario en la distribuidora (vendedor, chofer, mostrador)
            const workCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(users);`);
            if (!workCols.some(c => c.name === 'work_role')) await this.$executeRawUnsafe(`ALTER TABLE users ADD COLUMN work_role TEXT DEFAULT NULL;`);
            if (!workCols.some(c => c.name === 'commission_pct')) await this.$executeRawUnsafe(`ALTER TABLE users ADD COLUMN commission_pct REAL DEFAULT NULL;`);
            // Pagos de comisión a los vendedores (ver CommissionsService)
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "seller_commission_payments" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "user_id" TEXT NOT NULL,
              "month" TEXT NOT NULL,
              "amount" REAL NOT NULL,
              "source" TEXT NOT NULL,
              "session_id" TEXT,
              "movement_id" TEXT,
              "notes" TEXT,
              "created_by" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "seller_commission_payments_user_id_month_idx" ON "seller_commission_payments"("user_id", "month");`);
            // Configuración del comercio compartida entre equipos (ver StoreSetting)
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "store_settings" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "value" TEXT NOT NULL,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );`);
            const variantIdx: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='index' AND name='products_variant_group_id_idx';`);
            if (variantIdx.length === 0) {
              await this.$executeRawUnsafe(`CREATE INDEX "products_variant_group_id_idx" ON "products"("variant_group_id");`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate products table:', err);
        }

        // 1.9 Productos tocados (para la caja): cada alta, cambio o baja de un producto o de sus
        //     códigos deja su id acá, venga de una venta, de otra caja por la sincronización (el stock
        //     llega como una suma, sin tocar updated_at), del admin o de una carga masiva. Así la caja,
        //     después de cobrar, pide solo esos productos y no el catálogo entero. No se sincroniza.
        try {
          const hasProducts: any[] = await this.$queryRawUnsafe(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='products'`);
          if (hasProducts.length) {
            await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "pos_catalog_changes" ("seq" INTEGER PRIMARY KEY AUTOINCREMENT, "product_id" TEXT NOT NULL)`);
            const log = (v: string) => `BEGIN INSERT INTO pos_catalog_changes (product_id) VALUES (${v}); END`;
            await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "pos_catalog_products_ins" AFTER INSERT ON "products" ${log('NEW.id')}`);
            await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "pos_catalog_products_upd" AFTER UPDATE ON "products" ${log('NEW.id')}`);
            await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "pos_catalog_products_del" AFTER DELETE ON "products" ${log('OLD.id')}`);
            const hasBarcodes: any[] = await this.$queryRawUnsafe(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_barcodes'`);
            if (hasBarcodes.length) {
              await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "pos_catalog_barcodes_ins" AFTER INSERT ON "product_barcodes" ${log('NEW.product_id')}`);
              await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "pos_catalog_barcodes_upd" AFTER UPDATE ON "product_barcodes" ${log('NEW.product_id')}`);
              await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "pos_catalog_barcodes_del" AFTER DELETE ON "product_barcodes" ${log('OLD.product_id')}`);
            }
          }
        } catch (err) {
          console.warn('[PrismaService] No se pudo preparar el registro de productos tocados:', err);
        }

        // 1.10 Fotos de productos en su propia tabla (product_images): las que siguen en
        //      products.image_url (base64) se pasan de a tandas y ahí queda solo el enlace. Ver
        //      database/product-images.ts. Seguro de repetir: si no hay nada que pasar no hace nada.
        try {
          await ensureProductImages(this, (m) => console.log(`[PrismaService] ${m}`));
        } catch (err) {
          console.error('[PrismaService] No se pudieron pasar las fotos a product_images (siguen en products, se reintenta al arrancar):', err);
        }

        // 2.0 Usuarios: hora del último cambio de clave (la usa el sync para no volver a una clave vieja)
        try {
          const userColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(users);`);
          if (userColumns.length && !userColumns.some(c => c.name === 'password_changed_at')) {
            console.log('[PrismaService] Auto-migrating users table: adding password_changed_at...');
            await this.$executeRawUnsafe(`ALTER TABLE users ADD COLUMN password_changed_at DATETIME DEFAULT NULL;`);
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate users table:', err);
        }

        // 2.1 Auto-migrate sales table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='sales';`);
          if (tableCheck.length > 0) {
            const saleColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(sales);`);
            const hasPickedUpBy = saleColumns.some(c => c.name === 'picked_up_by');
            if (!hasPickedUpBy) {
              console.log('[PrismaService] Auto-migrating sales table: adding picked_up_by...');
              await this.$executeRawUnsafe(`ALTER TABLE sales ADD COLUMN picked_up_by TEXT DEFAULT NULL;`);
            }
            const hasIsAcopio = saleColumns.some(c => c.name === 'is_acopio');
            if (!hasIsAcopio) {
              console.log('[PrismaService] Auto-migrating sales table: adding is_acopio...');
              await this.$executeRawUnsafe(`ALTER TABLE sales ADD COLUMN is_acopio INTEGER NOT NULL DEFAULT 0;`);
            }
            const hasAcopioStatus = saleColumns.some(c => c.name === 'acopio_status');
            if (!hasAcopioStatus) {
              console.log('[PrismaService] Auto-migrating sales table: adding acopio_status...');
              await this.$executeRawUnsafe(`ALTER TABLE sales ADD COLUMN acopio_status TEXT NOT NULL DEFAULT 'NONE';`);
            }
            // Facturación electrónica (ARCA): datos del comprobante de cada venta
            const fiscalSaleColumns: [string, string][] = [
              ['invoice_status', "TEXT NOT NULL DEFAULT 'NONE'"],
              ['invoice_type', 'TEXT DEFAULT NULL'],
              ['invoice_cbte_tipo', 'INTEGER DEFAULT NULL'],
              ['invoice_point_of_sale', 'INTEGER DEFAULT NULL'],
              ['invoice_number', 'INTEGER DEFAULT NULL'],
              ['cae', 'TEXT DEFAULT NULL'],
              ['cae_expires_at', 'DATETIME DEFAULT NULL'],
              ['invoice_date', 'DATETIME DEFAULT NULL'],
              ['invoice_requested_at', 'DATETIME DEFAULT NULL'],
              ['invoice_attempts', 'INTEGER NOT NULL DEFAULT 0'],
              ['invoice_error', 'TEXT DEFAULT NULL'],
              ['receptor_doc_tipo', 'INTEGER DEFAULT NULL'],
              ['receptor_doc_nro', 'TEXT DEFAULT NULL'],
              ['receptor_name', 'TEXT DEFAULT NULL'],
              ['receptor_iva_condition', 'TEXT DEFAULT NULL'],
              ['invoice_neto', 'REAL DEFAULT NULL'],
              ['invoice_iva', 'REAL DEFAULT NULL'],
              // A cuál de las direcciones del cliente fue la venta (escuelas del ministerio), JSON
              ['client_address', 'TEXT DEFAULT NULL'],
            ];
            for (const [col, tipo] of fiscalSaleColumns) {
              if (!saleColumns.some(c => c.name === col)) {
                console.log(`[PrismaService] Auto-migrating sales table: adding ${col}...`);
                await this.$executeRawUnsafe(`ALTER TABLE sales ADD COLUMN ${col} ${tipo};`);
              }
            }
            const invoiceIdx: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='index' AND name='sales_invoice_status_idx';`);
            if (invoiceIdx.length === 0) {
              await this.$executeRawUnsafe(`CREATE INDEX "sales_invoice_status_idx" ON "sales"("invoice_status");`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate sales table:', err);
        }

        // 2.1.b Tablas del módulo fiscal (ARCA)
        try {
          await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "fiscal_config" (
            "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'fiscal_config',
            "enabled" BOOLEAN NOT NULL DEFAULT false,
            "cuit" TEXT NOT NULL DEFAULT '',
            "razon_social" TEXT NOT NULL DEFAULT '',
            "iva_condition" TEXT NOT NULL DEFAULT 'MONOTRIBUTO',
            "point_of_sale" INTEGER NOT NULL DEFAULT 1,
            "environment" TEXT NOT NULL DEFAULT 'HOMOLOGACION',
            "cert_source" TEXT NOT NULL DEFAULT 'DELEGATED',
            "cert_pem" TEXT,
            "key_pem" TEXT,
            "cert_expires_at" DATETIME,
            "auto_invoice" BOOLEAN NOT NULL DEFAULT false,
            "start_date" DATETIME,
            "last_error" TEXT,
            "updated_at" DATETIME NOT NULL
          );`);
          await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "fiscal_tokens" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "cuit" TEXT NOT NULL,
            "service" TEXT NOT NULL DEFAULT 'wsfe',
            "environment" TEXT NOT NULL,
            "token" TEXT NOT NULL,
            "sign" TEXT NOT NULL,
            "expires_at" DATETIME NOT NULL,
            "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
          );`);
          await this.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "fiscal_tokens_cuit_service_environment_key" ON "fiscal_tokens"("cuit", "service", "environment");`);

          // 1.0.43: datos del comprobante impreso, factura automática y tabla de comprobantes
          const fiscalConfigColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(fiscal_config);`);
          const fiscalConfigNew: [string, string][] = [
            ['auto_invoice_since', 'DATETIME DEFAULT NULL'],
            ['domicilio', "TEXT NOT NULL DEFAULT ''"],
            ['iibb', "TEXT NOT NULL DEFAULT ''"],
            ['inicio_actividades', 'DATETIME DEFAULT NULL'],
                        ['default_iva_rate', 'REAL NOT NULL DEFAULT 21'],
            // Certificado propio: pedido en curso
            ['pending_key_pem', 'TEXT DEFAULT NULL'],
            ['pending_csr', 'TEXT DEFAULT NULL'],
            ['pending_at', 'DATETIME DEFAULT NULL'],
            // Factura automática: ALL = todas las ventas · NO_CASH = solo transferencia, tarjeta y QR
            ['auto_invoice_scope', "TEXT NOT NULL DEFAULT 'ALL'"],
          ];
          for (const [col, tipo] of fiscalConfigNew) {
            if (!fiscalConfigColumns.some(c => c.name === col)) {
              console.log(`[PrismaService] Auto-migrating fiscal_config: adding ${col}...`);
              await this.$executeRawUnsafe(`ALTER TABLE fiscal_config ADD COLUMN ${col} ${tipo};`);
            }
          }
          await this.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "fiscal_documents" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "sale_id" TEXT NOT NULL,
            "kind" TEXT NOT NULL,
            "status" TEXT NOT NULL DEFAULT 'PENDING',
            "environment" TEXT NOT NULL,
            "emisor_cuit" TEXT NOT NULL,
            "cbte_tipo" INTEGER,
            "invoice_type" TEXT,
            "point_of_sale" INTEGER NOT NULL,
            "number" INTEGER,
            "reserved_number" INTEGER,
            "cae" TEXT,
            "cae_expires_at" DATETIME,
            "issue_date" TEXT,
            "total" REAL NOT NULL DEFAULT 0,
            "neto" REAL NOT NULL DEFAULT 0,
            "iva" REAL NOT NULL DEFAULT 0,
            "iva_detail" TEXT,
            "receptor_doc_tipo" INTEGER NOT NULL DEFAULT 99,
            "receptor_doc_nro" TEXT NOT NULL DEFAULT '0',
            "receptor_name" TEXT,
            "receptor_iva_condition" TEXT NOT NULL DEFAULT 'CONSUMIDOR_FINAL',
            "assoc_document_id" TEXT,
            "reason" TEXT,
            "owner_node" INTEGER NOT NULL DEFAULT 0,
            "attempts" INTEGER NOT NULL DEFAULT 0,
            "last_attempt_at" DATETIME,
            "next_attempt_at" DATETIME,
            "error" TEXT,
            "error_kind" TEXT,
            "observations" TEXT,
            "created_by_id" TEXT,
            "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updated_at" DATETIME NOT NULL,
            CONSTRAINT "fiscal_documents_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
          );`);
          await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "fiscal_documents_sale_id_idx" ON "fiscal_documents"("sale_id");`);
          await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "fiscal_documents_status_idx" ON "fiscal_documents"("status");`);
          await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "fiscal_documents_created_at_idx" ON "fiscal_documents"("created_at");`);
          // Factura del mes: las ventas que junta
          const fiscalCols: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(fiscal_documents);`);
          if (!fiscalCols.some((c) => c.name === 'group_sale_ids')) await this.$executeRawUnsafe(`ALTER TABLE fiscal_documents ADD COLUMN group_sale_ids TEXT DEFAULT NULL;`);
          // Domicilio impreso del receptor (la escuela a la que fue): ARCA no lo pide, va en el papel
          if (!fiscalCols.some((c) => c.name === 'receptor_address')) await this.$executeRawUnsafe(`ALTER TABLE fiscal_documents ADD COLUMN receptor_address TEXT DEFAULT NULL;`);
          // Factura del mes con el total redondeado a mano (la diferencia va en un renglón)
          if (!fiscalCols.some((c) => c.name === 'adjustment')) await this.$executeRawUnsafe(`ALTER TABLE fiscal_documents ADD COLUMN adjustment REAL DEFAULT NULL;`);
        } catch (err) {
          console.error('[PrismaService] Failed to create fiscal tables:', err);
        }

        // 2.2 Auto-migrate sale_items table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='sale_items';`);
          if (tableCheck.length > 0) {
            const saleItemColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(sale_items);`);
            const hasDeliveredQuantity = saleItemColumns.some(c => c.name === 'delivered_quantity');
            if (!hasDeliveredQuantity) {
              console.log('[PrismaService] Auto-migrating sale_items table: adding delivered_quantity...');
              await this.$executeRawUnsafe(`ALTER TABLE sale_items ADD COLUMN delivered_quantity REAL NOT NULL DEFAULT 0;`);
            }
            // Distribuidora: el renglón se vendió por bulto (unidades por bulto de ese momento)
            if (!saleItemColumns.some(c => c.name === 'pack_size')) {
              await this.$executeRawUnsafe(`ALTER TABLE sale_items ADD COLUMN pack_size INTEGER DEFAULT NULL;`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate sale_items table:', err);
        }

        // 2.3 Auto-migrate clients table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='clients';`);
          if (tableCheck.length > 0) {
            const clientColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(clients);`);
            const hasCreditLimit = clientColumns.some(c => c.name === 'credit_limit');
            if (!hasCreditLimit) {
              console.log('[PrismaService] Auto-migrating clients table: adding credit_limit...');
              await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN credit_limit REAL DEFAULT NULL;`);
            }
            const hasAuthorizedPickups = clientColumns.some(c => c.name === 'authorized_pickups');
            if (!hasAuthorizedPickups) {
              console.log('[PrismaService] Auto-migrating clients table: adding authorized_pickups...');
              await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN authorized_pickups TEXT DEFAULT NULL;`);
            }
            const hasPriceList = clientColumns.some(c => c.name === 'price_list');
            if (!hasPriceList) {
              console.log('[PrismaService] Auto-migrating clients table: adding price_list...');
              await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN price_list TEXT NOT NULL DEFAULT 'RETAIL';`);
            }
            // Facturación: sin CUIT y condición frente al IVA no se puede emitir el comprobante
            if (!clientColumns.some(c => c.name === 'cuit')) {
              console.log('[PrismaService] Auto-migrating clients table: adding cuit...');
              await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN cuit TEXT DEFAULT NULL;`);
            }
            if (!clientColumns.some(c => c.name === 'iva_condition')) {
              console.log('[PrismaService] Auto-migrating clients table: adding iva_condition...');
              await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN iva_condition TEXT NOT NULL DEFAULT 'CONSUMIDOR_FINAL';`);
            }
            const hasTradeDiscountPercentage = clientColumns.some(c => c.name === 'trade_discount_percentage');
            if (!hasTradeDiscountPercentage) {
              console.log('[PrismaService] Auto-migrating clients table: adding trade_discount_percentage...');
              await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN trade_discount_percentage REAL DEFAULT NULL;`);
            }
            // Distribuidora: localidad del cliente, para el reparto y la nota de venta
            // Factura a fin de mes (escuelas, organismos)
            if (!clientColumns.some(c => c.name === 'monthly_invoice')) await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN monthly_invoice BOOLEAN NOT NULL DEFAULT false;`);
            // Revendedores: al cobrarle sale la hoja A5 (precios grandes) en vez de esperar el ticket
            if (!clientColumns.some(c => c.name === 'print_a5')) await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN print_a5 BOOLEAN NOT NULL DEFAULT false;`);
            // Otras direcciones del mismo cliente (cada escuela del ministerio), JSON [{ id, name, address, locality }]
            if (!clientColumns.some(c => c.name === 'addresses')) await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN addresses TEXT DEFAULT NULL;`);
            // Descuentos propios del cliente (10% en una categoría, marca o producto), JSON
            if (!clientColumns.some(c => c.name === 'discounts')) await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN discounts TEXT DEFAULT NULL;`);
            // Vendedor del cliente (comisiones de la distribuidora)
            if (!clientColumns.some(c => c.name === 'seller_id')) await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN seller_id TEXT DEFAULT NULL;`);
            // Nombre del comercio (autoservicio, almacén), aparte del nombre de la persona
            if (!clientColumns.some(c => c.name === 'business_name')) await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN business_name TEXT DEFAULT NULL;`);
            if (!clientColumns.some(c => c.name === 'locality')) {
              await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN locality TEXT DEFAULT NULL;`);
            }
            // Distribuidora: en qué orden se lo visita dentro de su localidad (lo recuerda el reparto)
            if (!clientColumns.some(c => c.name === 'visit_order')) {
              await this.$executeRawUnsafe(`ALTER TABLE clients ADD COLUMN visit_order REAL DEFAULT NULL;`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate clients table:', err);
        }

        // 2.4 Auto-migrate account_movements table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='account_movements';`);
          if (tableCheck.length > 0) {
            const movementColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(account_movements);`);
            const hasPickedUpBy = movementColumns.some(c => c.name === 'picked_up_by');
            if (!hasPickedUpBy) {
              console.log('[PrismaService] Auto-migrating account_movements table: adding picked_up_by...');
              await this.$executeRawUnsafe(`ALTER TABLE account_movements ADD COLUMN picked_up_by TEXT DEFAULT NULL;`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate account_movements table:', err);
        }

        // 2.5 Ensure quotes / quote_items tables exist
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "quotes" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "quote_number" TEXT,
              "client_name" TEXT,
              "client_phone" TEXT,
              "user_id" TEXT NOT NULL,
              "total" REAL NOT NULL,
              "status" TEXT NOT NULL DEFAULT 'PENDING',
              "valid_until" DATETIME,
              "notes" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL,
              CONSTRAINT "quotes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
            );
          `);
          await this.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "quotes_quote_number_key" ON "quotes"("quote_number");`);
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "quote_items" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "quote_id" TEXT NOT NULL,
              "product_id" TEXT,
              "product_name" TEXT NOT NULL,
              "unit_price" REAL NOT NULL,
              "quantity" REAL NOT NULL,
              "subtotal" REAL NOT NULL,
              CONSTRAINT "quote_items_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
              CONSTRAINT "quote_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE SET NULL ON UPDATE CASCADE
            );
          `);
          const quoteColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info("quotes");`);
          if (!quoteColumns.some(c => c.name === 'discount')) {
            await this.$executeRawUnsafe(`ALTER TABLE "quotes" ADD COLUMN "discount" REAL NOT NULL DEFAULT 0;`);
          }
          const quoteItemColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info("quote_items");`);
          if (!quoteItemColumns.some(c => c.name === 'specs')) {
            await this.$executeRawUnsafe(`ALTER TABLE "quote_items" ADD COLUMN "specs" TEXT;`);
          }
        } catch (err) {
          console.error('[PrismaService] Failed to ensure quotes tables:', err);
        }

        // 2.6 Ensure product_kit_items table exists
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "product_kit_items" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "parent_product_id" TEXT NOT NULL,
              "child_product_id" TEXT NOT NULL,
              "quantity" REAL NOT NULL DEFAULT 1,
              CONSTRAINT "product_kit_items_parent_product_id_fkey" FOREIGN KEY ("parent_product_id") REFERENCES "products" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
              CONSTRAINT "product_kit_items_child_product_id_fkey" FOREIGN KEY ("child_product_id") REFERENCES "products" ("id") ON DELETE CASCADE ON UPDATE CASCADE
            );
          `);
        } catch (err) {
          console.error('[PrismaService] Failed to ensure product_kit_items table:', err);
        }

        // 2.6b Costo de packs y kits = suma del costo de sus piezas (pack de 6 latas = 6 × costo de
        // la lata). Lo usan los informes de ganancia. Triggers, así lo cubre cualquier camino que
        // cambie un costo: la ficha, una boleta, un aumento masivo o un cambio que llega de otra caja.
        // Si las piezas no tienen costo cargado (suma 0), queda el que tenía el kit. Ver kit-stock.ts
        try {
          const kitCost = (kit: string) => `ROUND((SELECT SUM(COALESCE(c.cost_price, 0) * k.quantity) FROM product_kit_items k JOIN products c ON c.id = k.child_product_id WHERE k.parent_product_id = ${kit}), 2)`;
          const refresh = (where: string) => `UPDATE products SET cost_price = ${kitCost('products.id')}
            WHERE ${where} AND is_kit = 1 AND ${kitCost('products.id')} > 0 AND cost_price IS NOT ${kitCost('products.id')};`;
          await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "ventra_kit_cost_piece" AFTER UPDATE OF cost_price ON products
            WHEN OLD.cost_price IS NOT NEW.cost_price
            BEGIN ${refresh('id IN (SELECT parent_product_id FROM product_kit_items WHERE child_product_id = NEW.id)')} END`);
          await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "ventra_kit_cost_add" AFTER INSERT ON product_kit_items
            BEGIN ${refresh('id = NEW.parent_product_id')} END`);
          await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "ventra_kit_cost_edit" AFTER UPDATE ON product_kit_items
            BEGIN ${refresh('id = NEW.parent_product_id')} END`);
          await this.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "ventra_kit_cost_remove" AFTER DELETE ON product_kit_items
            BEGIN ${refresh('id = OLD.parent_product_id')} END`);
          // Los kits que ya existían antes de los triggers (solo toca los que difieren)
          await this.$executeRawUnsafe(refresh('id IN (SELECT parent_product_id FROM product_kit_items)'));
        } catch (err) {
          console.error('[PrismaService] Failed to ensure kit cost triggers:', err);
        }

        // 2.7 Ensure delivery_receipts / delivery_receipt_items tables exist
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "delivery_receipts" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "remito_number" INTEGER NOT NULL,
              "sale_id" TEXT NOT NULL,
              "client_id" TEXT,
              "receiver_name" TEXT,
              "driver_name" TEXT,
              "delivery_address" TEXT,
              "notes" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              CONSTRAINT "delivery_receipts_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
              CONSTRAINT "delivery_receipts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE SET NULL ON UPDATE CASCADE
            );
          `);
          await this.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "delivery_receipts_remito_number_key" ON "delivery_receipts"("remito_number");`);
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "delivery_receipt_items" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "delivery_receipt_id" TEXT NOT NULL,
              "product_id" TEXT NOT NULL,
              "product_name" TEXT NOT NULL,
              "quantity" REAL NOT NULL,
              CONSTRAINT "delivery_receipt_items_delivery_receipt_id_fkey" FOREIGN KEY ("delivery_receipt_id") REFERENCES "delivery_receipts" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
              CONSTRAINT "delivery_receipt_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
            );
          `);
        } catch (err) {
          console.error('[PrismaService] Failed to ensure delivery_receipts tables:', err);
        }

        // 3. Auto-migrate purchase_items table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='purchase_items';`);
          if (tableCheck.length > 0) {
            const purchaseItemColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(purchase_items);`);
            const hasBuyFormat = purchaseItemColumns.some(c => c.name === 'buy_format');
            if (!hasBuyFormat) {
              console.log('[PrismaService] Auto-migrating purchase_items table: adding buy_format...');
              await this.$executeRawUnsafe(`ALTER TABLE purchase_items ADD COLUMN buy_format TEXT NOT NULL DEFAULT 'UNIT';`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate purchase_items table:', err);
        }

        // 4. Auto-migrate categories table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='categories';`);
          if (tableCheck.length > 0) {
            const categoryColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(categories);`);
            const hasParentCategoryId = categoryColumns.some(c => c.name === 'parent_category_id');
            if (!hasParentCategoryId) {
              console.log('[PrismaService] Auto-migrating categories table: adding parent_category_id...');
              await this.$executeRawUnsafe(`ALTER TABLE categories ADD COLUMN parent_category_id TEXT DEFAULT NULL;`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate categories table:', err);
        }

        // 5. Ensure daily_z_reports table exists
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "daily_z_reports" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "generated_by_id" TEXT NOT NULL,
              "generated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "total_expected" REAL NOT NULL,
              "total_declared" REAL NOT NULL,
              "difference_total" REAL NOT NULL,
              "summary" TEXT,
              CONSTRAINT "daily_z_reports_generated_by_id_fkey" FOREIGN KEY ("generated_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
            );
          `);
        } catch (err) {
          console.error('[PrismaService] Failed to ensure daily_z_reports table:', err);
        }

        // 6. Ensure surcharges table exists
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "surcharges" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "category_id" TEXT NOT NULL UNIQUE,
              "percentage" REAL NOT NULL DEFAULT 0,
              "payment_methods" TEXT NOT NULL,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL,
              CONSTRAINT "surcharges_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories" ("id") ON DELETE CASCADE ON UPDATE CASCADE
            );
          `);
        } catch (err) {
          console.error('[PrismaService] Failed to ensure surcharges table:', err);
        }

        // 7. Auto-migrate cash_register_sessions table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='cash_register_sessions';`);
          if (tableCheck.length > 0) {
            const sessionColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(cash_register_sessions);`);
            const hasZReportId = sessionColumns.some(c => c.name === 'z_report_id');
            if (!hasZReportId) {
              console.log('[PrismaService] Auto-migrating cash_register_sessions table: adding z_report_id...');
              await this.$executeRawUnsafe(`ALTER TABLE cash_register_sessions ADD COLUMN z_report_id TEXT DEFAULT NULL;`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate cash_register_sessions table:', err);
        }

        // 8. Auto-migrate promotion_products table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='promotion_products';`);
          if (tableCheck.length > 0) {
            const promoProdColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(promotion_products);`);
            const hasGroupId = promoProdColumns.some(c => c.name === 'group_id');
            if (!hasGroupId) {
              console.log('[PrismaService] Auto-migrating promotion_products table: adding group_id...');
              await this.$executeRawUnsafe(`ALTER TABLE promotion_products ADD COLUMN group_id TEXT DEFAULT NULL;`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate promotion_products table:', err);
        }

        // 8.1 Auto-migrate promotions table if it exists
        try {
          const tableCheck: any[] = await this.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type='table' AND name='promotions';`);
          if (tableCheck.length > 0) {
            const promoColumns: any[] = await this.$queryRawUnsafe(`PRAGMA table_info(promotions);`);
            const hasCode = promoColumns.some(c => c.name === 'code');
            if (!hasCode) {
              console.log('[PrismaService] Auto-migrating promotions table: adding code...');
              await this.$executeRawUnsafe(`ALTER TABLE promotions ADD COLUMN code TEXT DEFAULT NULL;`);
              await this.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "promotions_code_key" ON "promotions"("code");`);
            }
            const hasLimitType = promoColumns.some(c => c.name === 'limit_type');
            if (!hasLimitType) {
              await this.$executeRawUnsafe(`ALTER TABLE promotions ADD COLUMN limit_type TEXT NOT NULL DEFAULT 'NONE';`);
            }
            const hasLimitStock = promoColumns.some(c => c.name === 'limit_stock');
            if (!hasLimitStock) {
              await this.$executeRawUnsafe(`ALTER TABLE promotions ADD COLUMN limit_stock REAL DEFAULT NULL;`);
            }
            const hasSoldStock = promoColumns.some(c => c.name === 'sold_stock');
            if (!hasSoldStock) {
              await this.$executeRawUnsafe(`ALTER TABLE promotions ADD COLUMN sold_stock REAL NOT NULL DEFAULT 0;`);
            }
            const hasStartDate = promoColumns.some(c => c.name === 'start_date');
            if (!hasStartDate) {
              await this.$executeRawUnsafe(`ALTER TABLE promotions ADD COLUMN start_date DATETIME DEFAULT NULL;`);
            }
            const hasEndDate = promoColumns.some(c => c.name === 'end_date');
            if (!hasEndDate) {
              await this.$executeRawUnsafe(`ALTER TABLE promotions ADD COLUMN end_date DATETIME DEFAULT NULL;`);
            }
            if (!promoColumns.some(c => c.name === 'trade_fixed_price')) {
              await this.$executeRawUnsafe(`ALTER TABLE promotions ADD COLUMN trade_fixed_price REAL DEFAULT NULL;`);
            }
            if (!promoColumns.some(c => c.name === 'trade_discount_percentage')) {
              await this.$executeRawUnsafe(`ALTER TABLE promotions ADD COLUMN trade_discount_percentage REAL DEFAULT NULL;`);
            }
          }
        } catch (err) {
          console.error('[PrismaService] Failed to auto-migrate promotions table:', err);
        }

        // 9. Ensure marketing_groups table exists
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "marketing_groups" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "name" TEXT NOT NULL,
              "description" TEXT,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
          `);
        } catch (err) {
          console.error('[PrismaService] Failed to ensure marketing_groups table:', err);
        }

        // 10. Ensure marketing_group_items table exists
        try {
          await this.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "marketing_group_items" (
              "id" TEXT NOT NULL PRIMARY KEY,
              "marketing_group_id" TEXT NOT NULL,
              "product_id" TEXT NOT NULL,
              "order" INTEGER NOT NULL DEFAULT 0,
              "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              CONSTRAINT "marketing_group_items_marketing_group_id_fkey" FOREIGN KEY ("marketing_group_id") REFERENCES "marketing_groups" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
              CONSTRAINT "marketing_group_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
            );
          `);
          await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "marketing_group_items_marketing_group_id_idx" ON "marketing_group_items"("marketing_group_id");`);
          await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "marketing_group_items_product_id_idx" ON "marketing_group_items"("product_id");`);
        } catch (err) {
          console.error('[PrismaService] Failed to ensure marketing_group_items table:', err);
        }

        // 11. Ensure critical indexes exist for fast queries and joins (isolated so each is guaranteed)
        const indexStatements = [
          `CREATE INDEX IF NOT EXISTS "sale_items_product_id_idx" ON "sale_items"("product_id");`,
          `CREATE INDEX IF NOT EXISTS "sale_items_sale_id_idx" ON "sale_items"("sale_id");`,
          `CREATE INDEX IF NOT EXISTS "payments_sale_id_idx" ON "payments"("sale_id");`,
          `CREATE INDEX IF NOT EXISTS "cash_movements_session_id_idx" ON "cash_movements"("session_id");`,
          `CREATE INDEX IF NOT EXISTS "cash_sessions_status_idx" ON "cash_register_sessions"("status");`,
          `CREATE INDEX IF NOT EXISTS "sales_status_idx" ON "sales"("status");`,
          `CREATE INDEX IF NOT EXISTS "sales_client_id_idx" ON "sales"("client_id");`,
          `CREATE INDEX IF NOT EXISTS "products_stock_min_idx" ON "products"("stock", "min_stock");`,
          `CREATE INDEX IF NOT EXISTS "product_barcodes_product_id_idx" ON "product_barcodes"("product_id");`,
          `CREATE INDEX IF NOT EXISTS "purchase_items_purchase_id_idx" ON "purchase_items"("purchase_id");`,
          `CREATE INDEX IF NOT EXISTS "purchase_items_product_id_idx" ON "purchase_items"("product_id");`,
          `CREATE INDEX IF NOT EXISTS "purchases_supplier_id_idx" ON "purchases"("supplier_id");`,
          `CREATE INDEX IF NOT EXISTS "purchases_created_at_idx" ON "purchases"("created_at");`,
          `CREATE INDEX IF NOT EXISTS "price_history_product_id_idx" ON "price_history"("product_id");`,
          `CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx" ON "audit_logs"("created_at");`,
          `CREATE INDEX IF NOT EXISTS "audit_logs_entity_type_idx" ON "audit_logs"("entity_type");`,
          `CREATE INDEX IF NOT EXISTS "sales_client_id_idx" ON "sales"("client_id");`,
          `CREATE INDEX IF NOT EXISTS "quotes_status_idx" ON "quotes"("status");`,
          `CREATE INDEX IF NOT EXISTS "quotes_created_at_idx" ON "quotes"("created_at");`,
          `CREATE INDEX IF NOT EXISTS "quote_items_quote_id_idx" ON "quote_items"("quote_id");`,
          `CREATE INDEX IF NOT EXISTS "product_kit_items_parent_product_id_idx" ON "product_kit_items"("parent_product_id");`,
          `CREATE INDEX IF NOT EXISTS "product_kit_items_child_product_id_idx" ON "product_kit_items"("child_product_id");`,
          `CREATE INDEX IF NOT EXISTS "delivery_receipts_sale_id_idx" ON "delivery_receipts"("sale_id");`,
          `CREATE INDEX IF NOT EXISTS "delivery_receipts_client_id_idx" ON "delivery_receipts"("client_id");`,
          `CREATE INDEX IF NOT EXISTS "delivery_receipts_created_at_idx" ON "delivery_receipts"("created_at");`,
          `CREATE INDEX IF NOT EXISTS "delivery_receipt_items_delivery_receipt_id_idx" ON "delivery_receipt_items"("delivery_receipt_id");`,
          `CREATE INDEX IF NOT EXISTS "delivery_receipt_items_product_id_idx" ON "delivery_receipt_items"("product_id");`
        ];
        for (const sql of indexStatements) {
          try {
            await this.$executeRawUnsafe(sql);
          } catch (indexErr) {
            console.warn('[PrismaService] Index notice:', indexErr);
          }
        }

        // Compactar la base si quedó mucho espacio vacío (datos borrados, fotos quitadas): SQLite no
        // achica el archivo solo. Corre antes de que el servidor atienda pedidos, y solo cuando vale la pena.
        try {
          const pragma = async (name: string) => Number(Object.values((await this.$queryRawUnsafe<any[]>(`PRAGMA ${name};`))[0] || {})[0] || 0);
          const [pages, free, pageSize] = [await pragma('page_count'), await pragma('freelist_count'), await pragma('page_size')];
          const freeMb = (free * pageSize) / 1e6;
          if (freeMb > 20 && free / Math.max(pages, 1) > 0.25) {
            const t = Date.now();
            await this.$executeRawUnsafe(`VACUUM;`);
            console.log(`[PrismaService] Base compactada: ${freeMb.toFixed(0)} MB de espacio vacío liberados en ${Date.now() - t} ms.`);
          }
        } catch (err: any) {
          console.warn('[PrismaService] No se pudo compactar la base:', err.message);
        }

        try {
          // Optimize SQLite performance for low-end machines (WAL mode, cache size, synchronous normal, temp store memory)
          await this.$queryRawUnsafe(`PRAGMA journal_mode = WAL;`);
          await this.$queryRawUnsafe(`PRAGMA synchronous = NORMAL;`);
          await this.$queryRawUnsafe(`PRAGMA busy_timeout = 5000;`);
          await this.$queryRawUnsafe(`PRAGMA cache_size = -64000;`); // 64MB Cache in RAM
          await this.$queryRawUnsafe(`PRAGMA temp_store = MEMORY;`);
          await this.$queryRawUnsafe(`PRAGMA wal_autocheckpoint = 1000;`); // Auto-checkpoint every 4MB
          
          // Truncate any bloated WAL logs back to 0 bytes on boot (instant, non-locking)
          await this.$queryRawUnsafe(`PRAGMA wal_checkpoint(TRUNCATE);`);
          
          // Optimize index stats without locking the database file
          this.$executeRawUnsafe(`ANALYZE;`).catch((e) => console.error('Error running ANALYZE:', e));
        } catch (err) {
          console.error('Failed to apply SQLite PRAGMAs:', err);
        }

        try {
          require('fs').writeFileSync(markerFile, SCHEMA_VERSION);
        } catch {}

        this.startWalCheckpoints();
      })();
    }
    await this.initPromise;
  }

  /**
   * Vuelca el WAL al archivo principal cada pocos minutos.
   *
   * `wal_autocheckpoint` es pasivo: no puede volcar mientras una transacción larga
   * (una sincronización completa, una importación) mantiene la base tomada, así que
   * el WAL puede crecer hasta contener el negocio entero mientras dev.db queda casi
   * vacío. Si ese archivo se pierde, se pierde todo lo que no bajó. Con un volcado
   * periódico, lo peor que se pierde son los últimos minutos.
   */
  private startWalCheckpoints() {
    if (this.checkpointTimer) return;
    const run = async () => {
      if (this.maintenanceGate) return;
      try {
        await this.$queryRawUnsafe(`PRAGMA wal_checkpoint(PASSIVE);`);
      } catch (err: any) {
        // Que esté tomada es normal: se reintenta en el próximo ciclo.
        if (process.env.NODE_ENV === 'development') {
          console.warn('[PrismaService] Checkpoint del WAL pospuesto:', err.message);
        }
      }
    };
    this.checkpointTimer = setInterval(run, CHECKPOINT_MS);
    this.checkpointTimer.unref?.();
  }

  async onModuleDestroy() {
    if (this.checkpointTimer) clearInterval(this.checkpointTimer);
    // Apagado ordenado: se vuelca todo para que dev.db quede completo por sí solo.
    try {
      await this.$queryRawUnsafe(`PRAGMA wal_checkpoint(TRUNCATE);`);
    } catch (err: any) {
      console.warn('[PrismaService] No se pudo volcar el WAL al cerrar:', err.message);
    }
    await this.$disconnect();
  }
}
