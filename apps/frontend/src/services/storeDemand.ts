import { collection, getDocs, limit, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { getVentraDb } from './ventraFirebase';
import { claimStore, type StoreOrder } from './onlineStore';

export type StoreSearch = { q: string; found: number };

/** Los pedidos y las búsquedas de la tienda de los últimos días (solo el dueño los puede leer). */
export async function loadStoreDemand(storeId: string, days: number): Promise<{ orders: StoreOrder[]; searches: StoreSearch[] }> {
  await claimStore(storeId);
  const from = Timestamp.fromMillis(Date.now() - days * 86400000);
  const last = (name: string, field: string, max: number) =>
    getDocs(query(collection(getVentraDb(), 'ventra_stores', storeId, name), where(field, '>=', from), orderBy(field, 'desc'), limit(max)));
  const [orders, searches] = await Promise.all([
    last('orders', 'createdAt', 500),
    // Sin permiso todavía (reglas viejas) o sin búsquedas: se muestran los pedidos igual
    last('searches', 'at', 1000).catch(() => null),
  ]);
  return {
    orders: orders.docs.map((d) => ({ id: d.id, ...d.data() }) as StoreOrder),
    searches: searches ? searches.docs.map((d) => d.data() as StoreSearch) : [],
  };
}
