import { useCallback, useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import api from '../../services/api';
import { wsService } from '../../services/websocket';
import { usePOSStore, type CartItem } from '../../stores/posStore';
import { fullName } from './names';

/** Salón y comandas: tipos, llamadas al servidor y lo que usan todas las pantallas (ver GastroService). */

export interface ExtraGroup { id: string; name: string; min: number; max: number; categories: string[]; productIds: string[]; excludeIds?: string[]; options: { id: string; name: string; price: number }[]; active?: boolean }
/** Una mesa. x/y: lugar en el plano del salón (casilleros); round: redonda; seats: lugares */
export interface GastroTable { id: string; name: string; x?: number; y?: number; round?: boolean; seats?: number }
export interface GastroConfig {
  areas: { id: string; name: string; tables: GastroTable[] }[];
  stations: { id: string; name: string }[];
  categoryStation: Record<string, string>;
  coverPrice: number;
  tipPct: number;
  counterComanda: boolean;
  voidPin: 'mozo' | 'all' | 'none';
  extraGroups: ExtraGroup[];
  /** Pedidos del QR de la mesa: a mano, solos si la mesa ya está abierta, o siempre solos */
  qrAuto: 'manual' | 'open' | 'always';
  /** Sin TACC, vegano, picante… por plato (ver diet.ts) */
  allergens: Record<string, string[]>;
  /** Un plato con receta se agota solo cuando no alcanzan los ingredientes */
  autoSoldOut: boolean;
  /** Mozos sin usuario: en la caja se elige quién atiende cada mesa */
  waiters: string[];
  /** Hay pantalla en la cocina (si no, las comandas solo se imprimen) */
  kitchenScreen: boolean;
  /** Pase: alguien controla que cada mesa salga completa */
  passScreen: boolean;
  /** Pedir por tandas (entrada, principal, postre). Apagado: todo sale junto */
  courses: boolean;
}
export interface DiningItem {
  id: string; orderId: string; productId: string; name: string; quantity: number; unitPrice: number; note: string | null;
  extras: { name: string; price: number }[]; half: CartItem['half'] | null; categoryId: string | null; station: string | null;
  paidQty: number; userName: string | null; voidedAt: string | null; voidReason: string | null; createdAt: string;
  /** Tanda (1 entrada, 2 principal, 3 postre) y si todavía espera que el mozo la marche */
  course?: number; held?: boolean;
}
export interface Reservation {
  id: string; name: string; phone: string | null; guests: number; date: string; time: number; tableId: string | null;
  notes: string | null; status: 'BOOKED' | 'SEATED' | 'CANCELLED' | 'NOSHOW'; orderId: string | null;
}
/** Lo que devuelve /gastro/state */
export interface SalonState {
  orders: DiningOrder[]; printFailing: number; soldOut?: string[]; reservations?: Reservation[];
  /** Platos con receta sin ingredientes suficientes: id → "Falta carne" */
  short?: Record<string, string>;
  /** Ingredientes en el mínimo, para reponer */
  restock?: { id: string; name: string; stock: number; minStock: number }[];
  /** Quiénes atienden mesas: la lista del dueño y los usuarios con puesto Mozo */
  waiters?: string[];
}
export interface DiningOrder {
  id: string; type: 'MESA' | 'LLEVAR' | 'DELIVERY'; tableId: string | null; label: string; status: string; guests: number; userId?: string | null;
  clientName: string | null; phone: string | null; address: string | null; notes: string | null; userName: string | null;
  billAt: string | null; createdAt: string; updatedAt: string; paidTotal: number; total: number; ready?: number; items: DiningItem[];
}
export interface KitchenTicket {
  id: string; number: number; kind: 'NUEVO' | 'ANULA' | 'TEST'; orderId?: string | null; station: string; title: string; subtitle: string | null; notes: string | null;
  lines: { name: string; quantity: number; note?: string | null; extras?: string[] }[];
  status: 'PENDIENTE' | 'LISTO' | 'ENTREGADO'; copies: number; createdAt: string; doneAt?: string | null; printedAt: string | null; printError: string | null;
}

const EMPTY: GastroConfig = { areas: [], stations: [{ id: 'cocina', name: 'Cocina' }], categoryStation: {}, coverPrice: 0, tipPct: 0, counterComanda: false, voidPin: 'mozo', extraGroups: [], qrAuto: 'manual', allergens: {}, autoSoldOut: false, waiters: [], kitchenScreen: false, passScreen: false, courses: false };

/** Configuración del salón. Se pide una vez y se comparte entre pantallas. */
export const useGastroConfig = create<{ config: GastroConfig; loaded: boolean; load: () => Promise<void>; save: (patch: Partial<GastroConfig>) => Promise<void> }>((set) => ({
  config: EMPTY,
  loaded: false,
  load: async () => {
    const { data } = await api.get('/gastro/config', { silent: true } as any);
    set({ config: { ...EMPTY, ...data }, loaded: true });
  },
  save: async (patch) => {
    const { data } = await api.put('/gastro/config', patch);
    set({ config: { ...EMPTY, ...data }, loaded: true });
  },
}));

// Por wifi (http) el navegador no trae randomUUID
export const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`);

/**
 * Consulta algo del salón cada pocos segundos y al instante cuando el servidor avisa. Con la
 * pantalla oculta descansa. `offline`: hace más de un intento que no hay respuesta.
 */
export function useGastroPoll<T>(url: string | null, everyMs = 4000) {
  const [data, setData] = useState<T | null>(null);
  const [offline, setOffline] = useState(false);
  const fails = useRef(0);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    if (!url) return;
    const n = ++seq.current;
    try {
      const res = await api.get(url, { silent: true, timeout: 10_000 } as any);
      if (n !== seq.current) return; // llegó tarde: ya hay un pedido más nuevo
      fails.current = 0;
      setOffline(false);
      setData(res.data);
    } catch (err: any) {
      if (n !== seq.current) return;
      if (++fails.current > 1 && !err?.response) setOffline(true);
    }
  }, [url]);
  useEffect(() => {
    if (!url) return;
    setData(null);
    refresh();
    const t = setInterval(() => { if (!document.hidden) refresh(); }, everyMs);
    const onShow = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onShow);
    const off = onGastroChange(refresh);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onShow); off(); };
  }, [url, everyMs, refresh]);
  return { data, offline, refresh, setData };
}

/** Avisos en vivo del servidor (juntados: un envío dispara varios) */
export function onGastroChange(fn: () => void) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const h = () => { clearTimeout(t); t = setTimeout(fn, 120); };
  wsService.connect();
  wsService.on('gastro:changed', h);
  return () => { clearTimeout(t); wsService.off('gastro:changed', h); };
}

export const errorText = (err: any, fallback = 'No hay conexión. Probá de nuevo.') => {
  const m = err?.response?.data?.message;
  return Array.isArray(m) ? m[0] : m || fallback;
};

/** Grupos de extras que lleva un producto */
export function extrasFor(config: GastroConfig, product: any): ExtraGroup[] {
  if (!product) return [];
  const cat = product.category?.name ?? usePOSStore.getState().categories.find((c: any) => c.id === product.categoryId)?.name;
  return config.extraGroups.filter((g) => g.active !== false && g.options.length > 0 && !g.excludeIds?.includes(product.id) && (g.productIds?.includes(product.id) || (cat && g.categories?.includes(cat))));
}

/** Arma los renglones del cobro con lo que se eligió pagar (por defecto, todo lo que falta) */
export function cartOfOrder(order: DiningOrder, picks?: Record<string, number>): { cart: CartItem[]; items: { id: string; qty: number }[] } {
  const map = new Map<string, CartItem>();
  const items: { id: string; qty: number }[] = [];
  for (const i of order.items) {
    if (i.voidedAt) continue;
    const left = Math.round((i.quantity - i.paidQty) * 1000) / 1000;
    const q = picks ? Math.min(left, picks[i.id] || 0) : left;
    if (!(q > 0)) continue;
    items.push({ id: i.id, qty: q });
    const name = fullName(i);
    const key = `${i.productId}|${i.unitPrice}|${name}`;
    const old = map.get(key);
    if (old) { old.quantity = Math.round((old.quantity + q) * 1000) / 1000; continue; }
    const p = usePOSStore.getState().products.find((x: any) => x.id === i.productId);
    map.set(key, {
      productId: i.productId, cartKey: `mesa_${i.id}`, name, saleName: i.extras?.length || i.productId === 'SERVICIO' ? name : undefined,
      price: i.unitPrice, regularPrice: i.unitPrice, originalSalePrice: i.unitPrice, isCustomPrice: true, quantity: q, maxStock: 999999,
      categoryId: i.categoryId || undefined, brandId: p?.brandId, imageUrl: p?.imageUrl, dining: true, half: i.half || undefined,
    });
  }
  return { cart: [...map.values()], items };
}

/** Manda la cuenta a la caja para cobrarla */
export function sendToCheckout(order: DiningOrder, picks?: Record<string, number>) {
  const { cart, items } = cartOfOrder(order, picks);
  if (!cart.length) return false;
  usePOSStore.getState().loadDining(
    { orderId: order.id, label: order.label, items, openPay: true },
    cart,
    { type: order.type, table: order.type === 'MESA' ? order.label.replace(/^mesa\s+/i, '') : '', address: order.address || '' },
  );
  return true;
}

/** Promos que llevaría la cuenta al cobrarla (2x1, % de la promo), para que la cuenta impresa diga lo mismo que la caja */
export function promosOfOrder(order: DiningOrder) {
  const st = usePOSStore.getState();
  return st.getAppliedPromotions(cartOfOrder(order).cart).filter((p) => p.discount > 0);
}
