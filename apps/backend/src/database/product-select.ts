import { Prisma } from '@prisma/client';

/**
 * Todas las columnas del producto menos la foto. Las fotos guardadas en la base (base64)
 * pesan decenas de MB en total: cualquier consulta que traiga "el producto completo"
 * las arrastra aunque la pantalla no las muestre. Usar esto en los `include` / `select`
 * y, si hace falta mostrar la foto, pedir un enlace liviano con ProductsService.
 */
export const PRODUCT_WITHOUT_IMAGE = Object.fromEntries(
  Object.keys(Prisma.ProductScalarFieldEnum)
    .filter((field) => field !== 'imageUrl')
    .map((field) => [field, true]),
) as { [K in Exclude<keyof typeof Prisma.ProductScalarFieldEnum, 'imageUrl'>]: true };

/** Enlace liviano a una foto guardada en la base; lo sirve ProductImagesController. */
export const productImageLink = (id: string, updatedAt: Date | string | number) =>
  `/api/product-images/${linkId(id)}?v=${new Date(updatedAt).getTime() || 0}`;

/**
 * El id dentro del enlace. Se escapan solo los caracteres que lo romperían: es el mismo escape que
 * arman en SQL los triggers de product_images (ver database/product-images.ts), y así el enlace guardado
 * en products.image_url se reconoce como "la foto de este producto" en los dos lados.
 */
const linkId = (id: string) =>
  id.replace(/%/g, '%25').replace(/\//g, '%2F').replace(/\?/g, '%3F').replace(/#/g, '%23').replace(/ /g, '%20').replace(/&/g, '%26');

/** Id del producto si `url` es uno de esos enlaces (relativo o absoluto), si no null. */
export const productIdFromImageLink = (url: unknown): string | null => {
  if (typeof url !== 'string') return null;
  const m = /\/api\/product-images\/([^/?#]+)/.exec(url);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
};
