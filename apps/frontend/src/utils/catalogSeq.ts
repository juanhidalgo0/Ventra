/**
 * Hasta qué cambio del registro de productos tocados del servidor (pos_catalog_changes) está el
 * catálogo que tiene la caja en memoria, y cuándo se bajó entero. Lo anota quien baja el catálogo
 * completo (el arranque de la app o la caja) y la caja lo usa para pedir solo lo que cambió después.
 */
export const catalogSync: { seq: number | null; fullAt: number } = { seq: null, fullAt: 0 };

/** Anotar una respuesta de `/products/pos-catalog` completa (sin changesAfter ni updatedAfter) */
export function noteFullCatalog(data: any) {
  const seq = Number(data?.changeSeq);
  catalogSync.seq = data && data.changeSeq != null && Number.isFinite(seq) ? seq : null;
  catalogSync.fullAt = Date.now();
}
