import api from './api';
import { webTenant } from './tenantSwap';

/**
 * Sucursales: todos los comercios del grupo juntos (firebase/functions/branches.js).
 * En la caja web habla con el anfitrión y en la PC con su servidor: los dos revisan que sea el
 * administrador y le agregan de qué cuenta es. Siempre necesita internet.
 */
export type Period = 'today' | 'yesterday' | 'week' | 'month' | 'lastmonth';

export interface StoreNumbers {
  uid: string;
  error?: boolean;
  revenue: number; tickets: number; cost: number; expenses: number; profit: number;
  prevRevenue: number; prevTickets: number;
  methods: Record<string, number>;
  sessions: { id: string; terminal: string; who: string | null; openedAt: string | null; cash: number }[];
  /** null: esa caja todavía no subió su stock */
  lowStock: number | null; stockValue: number | null;
  debt: { clients: number; total: number };
  lastSyncAt: string | null;
}
export interface PanelData {
  period: Period; from: string; to: string;
  stores: StoreNumbers[];
  top: { name: string; qty: number; total: number; by: Record<string, number> }[];
  /** Comercios que piden PIN y todavía no se puso */
  locked: string[];
}

/** Un producto en una sucursal: [id, precio, costo, stock, mínimo, banderas (1 activo, 2 stock ilimitado, 4 pack)] */
export type InStore = [string, number, number, number, number, number];
export interface CatalogRow { n: string; u: string; c: string | null; by: Record<string, InStore> }
export interface CatalogData { products: CatalogRow[]; noStock: string[]; locked: string[] }

export interface Transfer {
  id: string; from: string; to: string; fromName: string; toName: string; by: string | null; note: string | null; at: string;
  status: 'done' | 'voided' | 'voiding'; voidedAt: string | null; voidedBy: string | null;
  items: { name: string; unit: string; qty: number; cost: number; created: boolean }[];
}

export const isActive = (p?: InStore) => !!p && (p[5] & 1) === 1;
export const isUnlimited = (p?: InStore) => !!p && (p[5] & 2) === 2;
export const isPack = (p?: InStore) => !!p && (p[5] & 4) === 4;

// Las llaves de los comercios con PIN: solo mientras está abierta la app
const KEY = 'ventra_branch_unlocks';
const unlocks = (): string[] => { try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { return []; } };

async function call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const url = webTenant() ? `${window.location.origin}/_ventra/group/branches` : '/store-group/branches';
  try {
    const { data } = await api.post(url, { ...body, action, unlocks: unlocks() }, { timeout: 70000 });
    return data as T;
  } catch (e: any) {
    throw new Error(e?.response?.data?.message || 'No se pudo conectar con la nube. Revisá internet y probá de nuevo.');
  }
}

export const branchesApi = {
  panel: (period: Period) => call<PanelData>('panel', { period }),
  catalog: () => call<CatalogData>('catalog'),
  transfers: () => call<{ transfers: Transfer[] }>('transfers').then((r) => r.transfers),
  transfer: (t: { id: string; from: string; to: string; items: { id: string; qty: number }[]; note?: string }) => call<{ transfer: Transfer }>('transfer', t).then((r) => r.transfer),
  voidTransfer: (id: string) => call<{ transfer: Transfer }>('voidTransfer', { id }).then((r) => r.transfer),
  async unlock(to: string, pin: string) {
    const r = await call<{ unlock: string }>('unlock', { to, pin });
    try { sessionStorage.setItem(KEY, JSON.stringify([...unlocks(), r.unlock].slice(-20))); } catch { /* sin lugar: lo vuelve a pedir */ }
  },
  /** De a 300: un cambio grande no se corta a la mitad por tardar */
  async setPrices(changes: { uid: string; id: string; from: number; to: number }[]) {
    const changed: { uid: string; id: string; price: number }[] = [];
    const skipped: { uid: string; id: string }[] = [];
    for (let i = 0; i < changes.length; i += 300) {
      try {
        const r = await call<{ changed: typeof changed; skipped: typeof skipped }>('setPrices', { changes: changes.slice(i, i + 300) });
        changed.push(...r.changed); skipped.push(...r.skipped);
      } catch (e: any) {
        if (!changed.length) throw e;
        return { changed, skipped, error: e.message as string };
      }
    }
    return { changed, skipped, error: null as string | null };
  },
};
