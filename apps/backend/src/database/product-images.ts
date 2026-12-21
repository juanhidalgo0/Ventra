import * as crypto from 'crypto';
import { productIdFromImageLink, productImageLink } from './product-select';

/**
 * Fotos de los productos en su propia tabla.
 *
 * Antes la foto (base64, 60-100 KB cada una) vivía en `products.image_url`: SQLite recorre esas
 * páginas de desbordamiento aunque la consulta no pida la foto, y en un kiosco con fotos todas las
 * consultas de productos (cobrar incluido) salían varias veces más lentas.
 *
 * Ahora:
 *  - `product_images (product_id, data, hash, updated_at)` guarda la foto (el data: URL tal cual).
 *  - `products.image_url` queda solo con un enlace a la propia foto (`/api/product-images/<id>?v=<updated_at>`),
 *    con una URL externa (https://...) o vacío. El `?v=` cambia con cada foto nueva, así que la fila del
 *    producto cambia (y se sincroniza) cuando cambia la foto.
 *  - Cualquier código que todavía escriba un data: en `products.image_url` (altas, importaciones, fotos
 *    automáticas, la sincronización...) no hace falta tocarlo: un trigger la pasa a la tabla y deja el enlace.
 *  - `hash` es el sha1 del data: URL entero, el mismo que usa la sincronización (`ventra-img:<sha1>`).
 *    Puede quedar NULL (lo escribió el trigger): se calcula cuando se necesita (`imageHashes`).
 *
 * Las funciones reciben cualquier cliente de Prisma (el servicio o la transacción).
 */
type Db = { $queryRawUnsafe: <T = any>(q: string, ...v: any[]) => Promise<T>; $executeRawUnsafe: (q: string, ...v: any[]) => Promise<number> };

export const IMAGE_LINK_PREFIX = '/api/product-images/';
/** Milisegundos de ahora en SQL (para updated_at desde los triggers) */
const NOW_MS = `CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)`;
/** encodeURIComponent en SQL para los caracteres que pueden romper el enlace (los ids suelen ser uuid) */
const encId = (col: string) =>
  `replace(replace(replace(replace(replace(replace(${col}, '%', '%25'), '/', '%2F'), '?', '%3F'), '#', '%23'), ' ', '%20'), '&', '%26')`;
/** El enlace a la propia foto, armado en SQL igual que productImageLink */
const linkSql = (idCol: string, tsExpr: string) => `'${IMAGE_LINK_PREFIX}' || ${encId(idCol)} || '?v=' || (${tsExpr})`;
/** ¿`url` es el enlace a la foto del mismo producto? (SQL) */
const isOwnLinkSql = (urlCol: string, idCol: string) =>
  `(substr(${urlCol}, 1, length('${IMAGE_LINK_PREFIX}' || ${encId(idCol)} || '?')) = '${IMAGE_LINK_PREFIX}' || ${encId(idCol)} || '?')`;

export const imageHash = (dataUrl: string) => crypto.createHash('sha1').update(dataUrl).digest('hex');
export const isDataUrl = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:');

/**
 * Tabla, triggers y paso de las fotos viejas. Seguro de correr en cada arranque: si no hay nada
 * que pasar no hace nada. Las fotos se pasan de a tandas, cada tanda en una transacción
 * (copiar a la tabla y recién entonces dejar el enlace): si se corta en el medio, lo que faltó
 * sigue en products y se pasa en el próximo arranque. Nunca se borra una foto sin haberla copiado.
 */
export async function ensureProductImages(db: Db & { $transaction?: any }, log: (m: string) => void = () => {}): Promise<{ moved: number }> {
  const hasProducts: any[] = await db.$queryRawUnsafe(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='products'`);
  if (!hasProducts.length) return { moved: 0 };
  // Sin clave foránea: una fila de producto que la sincronización aparta un rato (sync_parked) o que
  // la carga total borra y vuelve a escribir conserva su foto. Las huérfanas se limpian al arrancar.
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "product_images" (
    "product_id" TEXT NOT NULL PRIMARY KEY,
    "data" TEXT NOT NULL,
    "hash" TEXT,
    "updated_at" INTEGER NOT NULL
  )`);

  // Un data: escrito en products pasa a la tabla. Si es la misma foto que ya estaba, no cambia la
  // fecha (el enlace queda igual y no se vuelve a sincronizar nada).
  const absorb = (ev: 'INSERT' | 'UPDATE') => `CREATE TRIGGER IF NOT EXISTS "product_images_absorb_${ev === 'INSERT' ? 'ins' : 'upd'}"
    AFTER ${ev} ${ev === 'UPDATE' ? 'OF image_url ' : ''}ON "products"
    WHEN substr(NEW.image_url, 1, 5) = 'data:'
    BEGIN
      INSERT INTO product_images (product_id, data, hash, updated_at) VALUES (NEW.id, NEW.image_url, NULL, ${NOW_MS})
        ON CONFLICT(product_id) DO UPDATE SET data = excluded.data, hash = NULL,
          updated_at = MAX(excluded.updated_at, product_images.updated_at + 1)
        WHERE product_images.data IS NOT excluded.data;
      UPDATE products SET image_url = ${linkSql('NEW.id', `SELECT updated_at FROM product_images WHERE product_id = NEW.id`)} WHERE id = NEW.id;
    END`;
  await db.$executeRawUnsafe(absorb('INSERT'));
  await db.$executeRawUnsafe(absorb('UPDATE'));
  // Foto quitada o cambiada por una URL externa: la guardada ya no sirve
  await db.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "product_images_drop_upd"
    AFTER UPDATE OF image_url ON "products"
    WHEN (NEW.image_url IS NULL OR (substr(NEW.image_url, 1, 5) <> 'data:' AND NOT ${isOwnLinkSql('NEW.image_url', 'NEW.id')}))
    BEGIN
      DELETE FROM product_images WHERE product_id = NEW.id;
    END`);

  // Huérfanas (producto borrado), salvo las de productos apartados por la sincronización
  const hasParked: any[] = await db.$queryRawUnsafe(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_parked'`);
  await db.$executeRawUnsafe(`DELETE FROM product_images WHERE product_id NOT IN (SELECT id FROM products)
    ${hasParked.length ? `AND product_id NOT IN (SELECT id FROM sync_parked WHERE tbl = 'products')` : ''}`);

  // Paso de las fotos que siguen en products. El índice rowid hace que cada tanda empiece donde terminó
  // la anterior sin volver a leer las que ya se pasaron.
  const hasSyncState = (await db.$queryRawUnsafe<any[]>(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_state'`)).length > 0;
  let moved = 0;
  let lastRowid = 0;
  for (;;) {
    const batch: { rid: number; id: string }[] = await db.$queryRawUnsafe(
      `SELECT rowid AS rid, id FROM products WHERE rowid > ? AND substr(image_url, 1, 5) = 'data:' ORDER BY rowid LIMIT 200`, lastRowid);
    if (!batch.length) break;
    lastRowid = Number(batch[batch.length - 1].rid);
    const ids = JSON.stringify(batch.map((b) => String(b.id)));
    const step = async (tx: Db) => {
      // La foto es la misma (la nube ya la tiene con el mismo sha1): pasarla a la tabla no es un cambio
      // para sincronizar. La marca 'applying' calla los triggers de la sincronización dentro de esta
      // transacción y se borra al final de la misma (si se corta, no queda puesta).
      if (hasSyncState) await tx.$executeRawUnsafe(`INSERT INTO sync_state (key, value) VALUES ('applying', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
      // 1) copiar (si ya estaba la misma, no se toca); 2) solo las copiadas quedan con el enlace
      await tx.$executeRawUnsafe(`INSERT INTO product_images (product_id, data, hash, updated_at)
        SELECT id, image_url, NULL, COALESCE(CAST(updated_at AS INTEGER), ${NOW_MS}) FROM products
        WHERE id IN (SELECT value FROM json_each(?)) AND substr(image_url, 1, 5) = 'data:'
        ON CONFLICT(product_id) DO UPDATE SET data = excluded.data, hash = NULL,
          updated_at = MAX(excluded.updated_at, product_images.updated_at + 1)
        WHERE product_images.data IS NOT excluded.data`, ids);
      const n = await tx.$executeRawUnsafe(`UPDATE products SET image_url = ${linkSql('products.id',
        `SELECT pi.updated_at FROM product_images pi WHERE pi.product_id = products.id`)}
        WHERE id IN (SELECT value FROM json_each(?)) AND substr(image_url, 1, 5) = 'data:'
          AND EXISTS (SELECT 1 FROM product_images pi WHERE pi.product_id = products.id AND pi.data = products.image_url)`, ids);
      if (hasSyncState) await tx.$executeRawUnsafe(`DELETE FROM sync_state WHERE key = 'applying'`);
      return n;
    };
    moved += Number(db.$transaction ? await db.$transaction((tx: Db) => step(tx), { timeout: 60000 }) : await step(db)) || 0;
  }
  if (moved) log(`${moved} fotos pasadas a product_images`);

  // Enlaces a la foto de OTRO producto (una variante que usaba la del modelo): cada uno con su copia
  const foreign: { id: string; image_url: string }[] = await db.$queryRawUnsafe(
    `SELECT id, image_url FROM products WHERE image_url LIKE '%${IMAGE_LINK_PREFIX}%' AND NOT ${isOwnLinkSql('image_url', 'id')}`);
  for (const f of foreign) {
    const src = productIdFromImageLink(f.image_url);
    const data = src ? await readImageData(db, src) : null;
    // Con foto: el trigger la copia a la tabla. Sin foto (la otra ya no está): sin foto, no un enlace roto.
    await db.$executeRawUnsafe(`UPDATE products SET image_url = ? WHERE id = ?`, data, f.id);
  }
  // Enlace propio sin foto en la tabla (no debería pasar): sin foto
  await db.$executeRawUnsafe(`UPDATE products SET image_url = NULL
    WHERE image_url LIKE '${IMAGE_LINK_PREFIX}%' AND NOT EXISTS (SELECT 1 FROM product_images pi WHERE pi.product_id = products.id)`);
  return { moved };
}

/** El data: URL de la foto guardada de un producto, o null */
export async function readImageData(db: Db, productId: string): Promise<string | null> {
  const rows: any[] = await db.$queryRawUnsafe(`SELECT data FROM product_images WHERE product_id = ?`, productId);
  return rows[0]?.data ?? null;
}

/**
 * Lo que hay que mandar afuera (la nube, GO, Firestore) en lugar de `image_url`: si es un enlace a
 * una foto guardada, la foto (data:); si no, el valor tal cual (URL externa, vacío).
 */
export async function resolveProductImage(db: Db, imageUrl: string | null | undefined): Promise<string | null> {
  const src = productIdFromImageLink(imageUrl);
  if (!src) return imageUrl ?? null;
  return readImageData(db, src);
}

/**
 * Sha1 de la foto guardada de cada producto pedido (ver `hash`). Los que faltan se calculan y se guardan.
 * Devuelve solo los que tienen foto en la tabla.
 */
export async function imageHashes(db: Db, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const json = JSON.stringify(ids);
  const rows: { id: string; hash: string | null }[] = await db.$queryRawUnsafe(
    `SELECT product_id AS id, hash FROM product_images WHERE product_id IN (SELECT value FROM json_each(?))`, json);
  const missing: string[] = [];
  for (const r of rows) (r.hash ? out.set(String(r.id), r.hash) : missing.push(String(r.id)));
  for (const id of missing) {
    const [r]: any[] = await db.$queryRawUnsafe(`SELECT data FROM product_images WHERE product_id = ?`, id);
    if (!r?.data) continue;
    const h = imageHash(r.data);
    await db.$executeRawUnsafe(`UPDATE product_images SET hash = ? WHERE product_id = ? AND data = ?`, h, id, r.data);
    out.set(id, h);
  }
  return out;
}

/**
 * Guarda una foto (data:) para un producto y devuelve el enlace que queda en `products.image_url`.
 * Lo usa la sincronización al bajar una foto: deja también el hash, que ya conoce.
 */
export async function storeProductImage(db: Db, productId: string, dataUrl: string, hash = imageHash(dataUrl)): Promise<string> {
  await db.$executeRawUnsafe(`INSERT INTO product_images (product_id, data, hash, updated_at) VALUES (?, ?, ?, ${NOW_MS})
    ON CONFLICT(product_id) DO UPDATE SET data = excluded.data, hash = excluded.hash,
      updated_at = CASE WHEN product_images.data IS excluded.data THEN product_images.updated_at ELSE MAX(excluded.updated_at, product_images.updated_at + 1) END`,
    productId, dataUrl, hash);
  // CAST: Prisma lee una columna INTEGER como Int32 y la fecha en milisegundos no entra (la consulta falla)
  const [r]: any[] = await db.$queryRawUnsafe(`SELECT CAST(updated_at AS REAL) AS updated_at FROM product_images WHERE product_id = ?`, productId);
  const link = productImageLink(productId, Number(r.updated_at));
  await db.$executeRawUnsafe(`UPDATE products SET image_url = ? WHERE id = ? AND image_url IS NOT ?`, link, productId, link);
  return link;
}
