import { clientPctFor, withClientPct, rememberCategoryParents } from '../services/clientDiscounts';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { resolveServerUrl } from '../services/api';

export interface CartItem { 
  productId: string;
  cartKey: string;
  name: string; 
  price: number; 
  regularPrice?: number;
  originalSalePrice?: number;
  tradePrice?: number;
  wholesalePrice?: number;
  wholesaleMinQty?: number;
  isCustomPrice?: boolean;
  /** Precio cambiado a mano en el ticket (ver setLinePrice): lo que valía antes, para poder volver. Las promos no lo tocan. */
  priceBefore?: { price: number; regularPrice?: number; isCustomPrice?: boolean; packPrice?: number };
  quantity: number; 
  barcode?: string; 
  maxStock: number; 
  isPromo?: boolean;
  isReturn?: boolean;
  promoId?: string;
  /** Unidades que ya vienen dentro de un combo de un pedido (con su precio): no entran en otras promos */
  comboOf?: string;
  categoryId?: string;
  brandId?: string;
  /** % del descuento propio del cliente que ya lleva el precio (por categoría, marca o producto) */
  clientPct?: number;
  productsMetadata?: { productId: string; name: string; price: number; quantity: number }[];
  imageUrl?: string;
  /** Salón: viene de la cuenta de una mesa. No se edita acá (se edita en el Salón). */
  dining?: boolean;
  /** Cuánto de este renglón ya se mandó a la cocina (pedido de la tienda): al cobrar no se repite */
  comandaSent?: number;
  /** Extras elegidos ("+ cheddar"): su precio ya está en `price` (ver setItemExtras) */
  extras?: { key: string; name: string; price: number }[];
  /** Nombre con el que queda en la venta, si no es el del producto (con sus extras) */
  saleName?: string;
  /** Gastronomía: aclaración del ítem ("sin cebolla"), va en la comanda y en el ticket */
  note?: string;
  /** Descuento puesto a mano a este producto: % de su precio o $ sobre el renglón (ver lineDiscountAmount) */
  lineDiscount?: { mode: 'PCT' | 'FIXED'; value: number };
  /** Gastronomía: pizza mitad y mitad (cada mitad, con el precio entero de su pizza) */
  half?: { a: string; b: string; pa: number; pb: number };
  /**
   * Distribuidora: renglón vendido por bulto. `quantity` sigue en UNIDADES (así el stock, el
   * cobro y la factura no cambian) y `price` es el precio del bulto repartido por unidad.
   */
  packSize?: number;
  packPrice?: number;
  /** Precio del bulto de la ficha (sin la lista del cliente): para volver a calcularlo al cambiar de cliente */
  listPackPrice?: number;
  /** % de descuento del bulto sobre la lista del cliente (en vez de un precio fijo de bulto) */
  packDiscount?: number;
}

/** % de descuento del bulto (0 si el bulto tiene precio fijo o vale lo mismo que sus unidades) */
export const packDiscountOf = (product: any) => {
  const d = Number(product?.packDiscount) || 0;
  return d > 0 && d < 100 ? d : 0;
};

/**
 * Bulto del producto, si el comercio vende por bulto (función `bulk`) y el producto tiene más de
 * una unidad por bulto. El precio: con % de descuento, sus unidades con el %; si no, el precio del
 * bulto; sin ninguno, lo mismo que sus unidades sueltas. (Precio minorista: el del cliente, packForClient.)
 */
/**
 * Cuánto se descuenta de un renglón con descuento a mano: % de su precio o $ sobre el renglón
 * entero (nunca más que lo que vale). Va como descuento del renglón, igual que una promo: el ticket
 * lo muestra tachado y la venta lo guarda en sale_items.discount.
 */
export function lineDiscountAmount(item: { price: number; quantity: number; lineDiscount?: { mode: 'PCT' | 'FIXED'; value: number }; isReturn?: boolean }): number {
  const d = item.lineDiscount;
  if (!d || !(d.value > 0) || item.isReturn) return 0;
  const gross = Math.max(0, (Number(item.price) || 0) * (Number(item.quantity) || 0));
  const amount = d.mode === 'PCT' ? gross * Math.min(d.value, 100) / 100 : Math.min(d.value, gross);
  return Math.round(amount * 100) / 100;
}

/** Renglones a los que se les puede poner otro precio (los demás tienen su propia cuenta) */
export const priceEditable = (i: CartItem) => !i.isPromo && !i.isReturn && !i.half && !i.comboOf && !i.dining && !i.extras?.length
  && !['PAGO_CTA_CTE', 'VIRTUAL_LOAD_1', 'VIRTUAL_LOAD_2'].includes(i.productId);

export function packOf(product: any, bulkEnabled: boolean): { size: number; price: number } | null {
  const size = Math.round(Number(product?.unitsPerPack) || 1);
  if (!bulkEnabled || size <= 1) return null;
  const d = packDiscountOf(product);
  const price = d ? Number(product?.salePrice || 0) * size * (1 - d / 100)
    : Number(product?.packPrice) > 0 ? Number(product.packPrice) : Number(product?.salePrice || 0) * size;
  return { size, price: Math.round(price * 100) / 100 };
}

/**
 * Unidad suelta del cliente de lista Mayorista: su precio mayorista o, si el producto no tiene,
 * el de venta con el % del cliente. null si el cliente no es mayorista o no le baja el precio.
 */
export function tradeUnitOf(product: { salePrice?: any; tradePrice?: any }, client?: any): number | null {
  if (client?.priceList !== 'TRADE') return null;
  if (Number(product?.tradePrice) > 0) return Number(product.tradePrice);
  const off = Number(client?.tradeDiscountPercentage) || 0;
  return off > 0 ? Math.round(Number(product?.salePrice || 0) * (1 - off / 100) * 100) / 100 : null;
}

/**
 * Bulto para el cliente: al mayorista cada unidad del bulto no le sale más cara que su unidad
 * suelta (si el bulto no tiene precio propio, vale sus unidades a precio mayorista). Misma cuenta
 * en preorders.service (servidor) y en la tienda.
 */
export function packForClient(pack: { size: number; price: number }, product: any, client?: any): { size: number; price: number } {
  const t = tradeUnitOf(product, client);
  // Bulto con % de descuento: las unidades de la lista del cliente con el mismo %
  const d = packDiscountOf(product);
  if (d && t !== null) return { size: pack.size, price: Math.round(t * pack.size * (1 - d / 100) * 100) / 100 };
  if (t === null || t * pack.size >= pack.price - 0.005) return pack;
  return { size: pack.size, price: Math.round(t * pack.size * 100) / 100 };
}

/** Presupuesto cargado al carrito: al cobrar esa venta, el presupuesto queda aceptado */
export interface ActiveQuote { id: string; quoteNumber: string; clientName: string }
/** Pedido de preventa cargado al carrito: al cobrarlo queda como venta */
export interface ActiveOrder { id: string; number: number; clientName: string }
/** Pedido de GO cargado al carrito (el repartidor compra en el mostrador): al cobrarlo queda unido a la venta */
export interface ActiveGoOrder { id: string; number: string | null; driverName: string | null }

/** Mesa (o pedido del Salón) cargada al carrito: al cobrar queda pago lo que se listó en items */
export interface ActiveDining { orderId: string; label: string; items: { id: string; qty: number }[]; openPay?: boolean }

/** La mesa que se está cobrando, solo si su cuenta sigue en el ticket (si no, se cerraría sin cobrarla) */
export const diningInCart = (st: { activeDining: ActiveDining | null; cart: CartItem[] }) => (st.activeDining && st.cart.some((i) => i.dining) ? st.activeDining : null);

interface POSState {
  cart: CartItem[];
  activeQuote: ActiveQuote | null;
  setActiveQuote: (quote: ActiveQuote | null) => void;
  activeOrder: ActiveOrder | null;
  setActiveOrder: (order: ActiveOrder | null) => void;
  activeGoOrder: ActiveGoOrder | null;
  activeDining: ActiveDining | null;
  /** Carga la cuenta de una mesa para cobrarla. Lo que hubiera en el ticket queda en espera. */
  loadDining: (dining: ActiveDining, cart: CartItem[], table: { type: 'LLEVAR' | 'MESA' | 'DELIVERY'; table: string; address: string }) => void;
  setActiveGoOrder: (order: ActiveGoOrder | null) => void;
  /** Las promos para el cliente elegido: con la lista Comercio, el combo y el % mayorista (ver promosForClient) */
  promotions: any[];
  /** Las promos como vienen del servidor (con los dos precios) */
  rawPromotions: any[];
  setPromotions: (promos: any[]) => void;
  /** exactPrice: el precio a mano no se redondea a centavos (etiqueta de balanza: el renglón suma justo lo impreso) */
  addToCart: (product: any, customPrice?: number, quantity?: number, isReturn?: boolean, exactPrice?: boolean) => void;
  /** Distribuidora: suma `packs` bultos del producto (ver packOf) */
  addPackToCart: (product: any, pack: { size: number; price: number }, packs?: number) => void;
  /** Distribuidora: pasa un renglón de bultos a unidades sueltas o al revés, con la misma cantidad */
  switchPackMode: (cartKey: string, pack: { size: number; price: number } | null) => void;
  /** Descuento a mano de un solo producto del ticket (null lo saca) */
  setLineDiscount: (cartKey: string, discount: { mode: 'PCT' | 'FIXED'; value: number } | null) => void;
  /** Cambia el precio de un renglón solo en esta venta (en un bulto, el del bulto). null vuelve al de siempre */
  setLinePrice: (cartKey: string, price: number | null) => void;
  addPromoToCart: (promo: any, productsList?: any[], customSelectedMetadata?: { productId: string; name: string; price: number; quantity: number }[]) => void;
  applySuggestedPromo: (promo: any, productsList?: any[]) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  getTotal: () => number;
  getDiscounts: () => number;
  /** Con un carrito aparte (la cuenta de una mesa) calcula las promos que llevaría al cobrarla */
  getAppliedPromotions: (cart?: CartItem[]) => { name: string; discount: number }[];
  getCartItemsWithDiscounts: () => { discountsMap: { [productId: string]: number }; appliedPromosInfo: { id: string; quantitySold: number }[] };
  getCheckoutPayload: () => { productId: string; quantity: number; discount: number; price?: number; categoryId?: string; packSize?: number; productName?: string }[];
  getFinalTotal: () => number;
  getItemCount: () => number;

  // Cache System for offline-first and cache warming
  products: any[];
  categories: any[];
  clients: any[];
  selectedClient: any | null;
  setSelectedClient: (client: any | null) => void;
  isWarmed: boolean;
  /** Se abrió con el catálogo guardado y llegó el nuevo: pasa al ticket los precios que cambiaron. Devuelve cuántos. */
  refreshCartPrices: (before: any[]) => number;
  setProducts: (products: any[]) => void;
  setCategories: (categories: any[]) => void;
  setClients: (clients: any[]) => void;
  setIsWarmed: (isWarmed: boolean) => void;

  heldCarts: { id: string; cart: CartItem[]; createdAt: string; clientName?: string; quote?: ActiveQuote | null; order?: ActiveOrder | null; goOrder?: ActiveGoOrder | null }[];
  holdCart: (clientName?: string) => void;
  resumeCart: (id: string) => void;
  deleteHeldCart: (id: string) => void;

  lastSale: any | null;
  setLastSale: (sale: any) => void;

  /** Gastronomía: cómo es el pedido en curso (ver components/pos/gastro.tsx). No se guarda entre sesiones. */
  order: { type: 'LLEVAR' | 'MESA' | 'DELIVERY'; table: string; address: string };
  setOrder: (patch: Partial<{ type: 'LLEVAR' | 'MESA' | 'DELIVERY'; table: string; address: string }>) => void;
  resetOrder: () => void;
}

/**
 * Lista Mayorista: la misma promo con el precio para comercios. El combo usa su precio mayorista y
 * el descuento su % mayorista; si la promo no tiene uno cargado, queda el de siempre.
 */
/**
 * Consumidor final con precio mayorista: para el que viene a revender una vez y no se registra.
 * Es un "cliente" sin id: la venta no queda a nombre de nadie, solo cambia la lista de precios.
 */
export const WALK_IN_TRADE = Object.freeze({ id: '', name: 'Consumidor final', priceList: 'TRADE', tradeDiscountPercentage: null, walkIn: true });
export const isWalkInTrade = (c: any) => !!c?.walkIn;

export function promoForClient(promo: any, client: any): any {
  if (!promo || client?.priceList !== 'TRADE') return promo;
  const trade = Number(promo.tradeFixedPrice);
  const tradePct = Number(promo.tradeDiscountPercentage);
  if (!(trade > 0) && !(tradePct > 0)) return promo;
  return {
    ...promo,
    ...(trade > 0 ? { fixedPrice: trade } : {}),
    ...(tradePct > 0 ? { discountPercentage: tradePct } : {}),
    forTrade: true,
  };
}
export const promosForClient = (promos: any[], client: any) => (promos || []).map((p) => promoForClient(p, client));

/** Precio de un combo ya en el ticket con la promo dada (al cambiar de cliente se vuelve a calcular) */
function promoLinePrice(item: CartItem, promo: any): number {
  const original = (item.productsMetadata || []).reduce((s, m) => s + (Number(m.price) || 0) * (Number(m.quantity) || 0), 0);
  if (promo.type === 'FIXED_COMBO') return promo.fixedPrice ?? item.price;
  if (promo.type === 'DISCOUNT_PERCENT' && original > 0) return Math.round(original * (1 - (promo.discountPercentage || 0) / 100) * 100) / 100;
  return item.price;
}

function autoCombineCombos(cart: CartItem[], promotions: any[], productsList: any[] = []): CartItem[] {
  let newCart = [...cart];
  let changed = true;

  const allProds = productsList.length > 0 ? productsList : (usePOSStore.getState()?.products || []);
  const productsMap = new Map<string, any>(allProds.map(p => [p.id, p]));

  while (changed) {
    changed = false;
    // Only look at active FIXED_COMBO promotions
    const fixedCombos = promotions.filter(p => p.type === 'FIXED_COMBO' && p.isActive);

    for (const promo of fixedCombos) {
      if (!promo.products || promo.products.length === 0) continue;

      // Group the promo products by groupId or by index/id for backwards compatibility
      const groupsMap = new Map<string, { groupId: string; quantity: number; productIds: string[] }>();
      promo.products.forEach((pp: any, idx: number) => {
        const gId = pp.groupId || `single_${pp.productId}_${idx}`;
        if (!groupsMap.has(gId)) {
          groupsMap.set(gId, {
            groupId: gId,
            quantity: pp.quantity || 1,
            productIds: []
          });
        }
        groupsMap.get(gId)!.productIds.push(pp.productId);
      });

      const groups = Array.from(groupsMap.values());
      if (groups.length === 0) continue;

      const normalItems = newCart.filter(item => !item.priceBefore && !item.isPromo && !item.isReturn && !item.comboOf && !item.dining && !item.extras?.length);
      const tempAvailable = new Map<string, number>();
      normalItems.forEach(item => {
        tempAvailable.set(item.productId, (tempAvailable.get(item.productId) || 0) + item.quantity);
      });

      const itemsToDeduct: { productId: string; quantity: number }[] = [];
      let canCombine = true;

      for (const g of groups) {
        let needed = g.quantity;
        const matchedForGroup: { productId: string; quantity: number }[] = [];

        for (const pid of g.productIds) {
          const avail = tempAvailable.get(pid) || 0;
          if (avail > 0) {
            const take = Math.min(avail, needed);
            matchedForGroup.push({ productId: pid, quantity: take });
            tempAvailable.set(pid, avail - take);
            needed -= take;
            if (needed <= 0) break;
          }
        }

        if (needed > 0) {
          canCombine = false;
          break;
        }

        itemsToDeduct.push(...matchedForGroup);
      }

      if (canCombine && itemsToDeduct.length > 0) {
        // Deduct combined items from newCart
        for (const deduction of itemsToDeduct) {
          let toRemove = deduction.quantity;
          newCart = newCart.map(item => {
            if (!item.priceBefore && !item.isPromo && !item.isReturn && !item.comboOf && !item.dining && !item.extras?.length && item.productId === deduction.productId && toRemove > 0) {
              const reduceBy = Math.min(item.quantity, toRemove);
              toRemove -= reduceBy;
              return { ...item, quantity: item.quantity - reduceBy };
            }
            return item;
          }).filter(item => item.quantity > 0 || item.isReturn);
        }

        // Build metadata for products used in this specific combo instance
        let originalPrice = 0;
        const productsMetadata: { productId: string; name: string; price: number; quantity: number }[] = [];

        itemsToDeduct.forEach((d) => {
          const prod = productsMap.get(d.productId);
          const price = prod ? prod.salePrice : 0;
          const name = prod ? prod.name : 'Producto';
          originalPrice += price * d.quantity;
          productsMetadata.push({
            productId: d.productId,
            name,
            price,
            quantity: d.quantity,
          });
        });

        const promoPrice = promo.fixedPrice ?? originalPrice;
        const comboVariantKey = `PROMO_${promo.id}_` + itemsToDeduct.map(d => `${d.productId}_${d.quantity}`).sort().join('_');

        const existingPromo = newCart.find(i => i.cartKey === comboVariantKey);
        if (existingPromo) {
          newCart = newCart.map(i =>
            i.cartKey === comboVariantKey
              ? {
                  ...i,
                  quantity: i.quantity + 1,
                }
              : i
          );
        } else {
          newCart.push({
            productId: `PROMO_${promo.id}`,
            cartKey: comboVariantKey,
            name: promo.name,
            price: promoPrice,
            quantity: 1,
            maxStock: 999999,
            isPromo: true,
            promoId: promo.id,
            productsMetadata,
          });
        }

        changed = true;
        break;
      }
    }
  }

  return newCart;
}

export const usePOSStore = create<POSState>()(
  persist(
    (set, get) => ({
      cart: [],
      activeQuote: null,
      activeDining: null,
      loadDining: (dining, cart, order) => {
        if (get().cart.length && !get().activeDining) get().holdCart('Antes de la mesa');
        get().clearCart();
        if (get().selectedClient) get().setSelectedClient(null);
        set({ cart, activeDining: dining, order });
      },
      setActiveQuote: (activeQuote) => set({ activeQuote }),
      activeOrder: null,
      setActiveOrder: (activeOrder) => set({ activeOrder }),
      activeGoOrder: null,
      setActiveGoOrder: (activeGoOrder) => set({ activeGoOrder }),
      promotions: [],
      rawPromotions: [],
      products: [],
      categories: [],
      clients: [],
      isWarmed: false,
      heldCarts: [],

      holdCart: (clientName) => {
        const currentCart = get().cart;
        if (currentCart.length === 0) return;
        // La cuenta de una mesa no va a espera: ya está guardada en el Salón
        if (get().activeDining) { get().clearCart(); return; }
        
        const newHeldCart = {
          id: Math.random().toString(36).substr(2, 9),
          cart: currentCart,
          createdAt: new Date().toISOString(),
          clientName: clientName || `Cliente ${get().heldCarts.length + 1}`,
          // El presupuesto (o el pedido) viaja con su ticket en espera y vuelve al retomarlo
          quote: get().activeQuote,
          order: get().activeOrder,
          goOrder: get().activeGoOrder,
        };

        set({
          heldCarts: [newHeldCart, ...get().heldCarts],
          cart: [],
          activeQuote: null,
          activeOrder: null,
          activeGoOrder: null,
        });
      },

      resumeCart: (id) => {
        const target = get().heldCarts.find(h => h.id === id);
        if (!target) return;
        
        const currentCart = get().cart;
        let newHeldCarts = get().heldCarts.filter(h => h.id !== id);
        
        // La mesa que se estaba cobrando queda en el Salón, no en espera
        if (currentCart.length > 0 && !get().activeDining) {
          const autoHeld = {
            id: Math.random().toString(36).substr(2, 9),
            cart: currentCart,
            createdAt: new Date().toISOString(),
            clientName: `Sesión Anterior (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
            quote: get().activeQuote,
            order: get().activeOrder,
            goOrder: get().activeGoOrder,
          };
          newHeldCarts = [autoHeld, ...newHeldCarts];
        }
        
        set({
          cart: target.cart,
          heldCarts: newHeldCarts,
          activeDining: null,
          activeQuote: target.quote || null,
          activeOrder: target.order || null,
          activeGoOrder: target.goOrder || null,
        });
      },

      deleteHeldCart: (id) => {
        set({
          heldCarts: get().heldCarts.filter(h => h.id !== id)
        });
      },

      setPromotions: (promos) => set((state) => ({ rawPromotions: promos || [], promotions: promosForClient(promos, state.selectedClient) })),
      // Las fotos del catálogo vienen como ruta del servidor ("/api/product-images/..."):
      // acá se convierten a la dirección completa, para que se vean tanto en la app de
      // escritorio (que sirve la pantalla desde otro origen) como en la web.
      setProducts: (products) => set({
        products: (products || []).map((p: any) => (p && typeof p.imageUrl === 'string' && p.imageUrl.startsWith('/api/')
          ? { ...p, imageUrl: resolveServerUrl(p.imageUrl) }
          : p)),
      }),
      setCategories: (categories) => { rememberCategoryParents(categories); set({ categories }); },
      setClients: (clients) => set({ clients }),
      selectedClient: null,
      setSelectedClient: (client) => {
        set((state) => {
          const isTrade = client?.priceList === 'TRADE';
          const tradeDiscount = Number(client?.tradeDiscountPercentage) || 0;

          // Las promos con precio mayorista cambian con el cliente (y los combos que ya están en el ticket)
          const promotions = promosForClient(state.rawPromotions?.length ? state.rawPromotions : state.promotions, client);
          const promoById = new Map(promotions.map((p: any) => [p.id, p]));

          // El producto del renglón (categoría y marca) para los descuentos propios del cliente
          const byId = new Map((state.products || []).map((p: any) => [p.id, p]));
          const productOf = (item: any) => byId.get(item.productId) || { id: item.productId, categoryId: item.categoryId, brandId: item.brandId };
          const updatedCart = state.cart.map((item) => {
            if (item.isPromo && !item.isReturn && item.promoId && promoById.has(item.promoId)) {
              return { ...item, price: promoLinePrice(item, promoById.get(item.promoId)) };
            }
            // Bulto: su precio, salvo que al mayorista le salga más barato por unidad suelta
            if (item.packSize && !item.isCustomPrice && !item.isPromo && !item.isReturn) {
              const listPack = item.listPackPrice ?? item.packPrice ?? item.price * item.packSize;
              const pack = packForClient({ size: item.packSize, price: listPack }, { salePrice: item.originalSalePrice, tradePrice: item.tradePrice, packDiscount: item.packDiscount }, client);
              // Descuento propio del cliente (por categoría, marca o producto) sobre el bulto de su lista
              const pct = clientPctFor(productOf(item), client);
              const packPrice = withClientPct(pack.price, pct);
              const unit = packPrice / pack.size;
              return { ...item, price: unit, regularPrice: unit, packPrice, listPackPrice: listPack, clientPct: pct || undefined };
            }
            if (item.isCustomPrice || item.isPromo || item.isReturn || item.packSize) return item;

            const basePrice = item.originalSalePrice ?? item.regularPrice ?? item.price;
            let effectiveRegularPrice = basePrice;

            if (isTrade) {
              if (item.tradePrice && Number(item.tradePrice) > 0) {
                effectiveRegularPrice = Number(item.tradePrice);
              } else if (tradeDiscount > 0) {
                effectiveRegularPrice = Math.round(basePrice * (1 - tradeDiscount / 100) * 100) / 100;
              }
            }

            // Descuento propio del cliente (por categoría, marca o producto) sobre el precio de su lista
            const pct = clientPctFor(productOf(item), client);
            effectiveRegularPrice = withClientPct(effectiveRegularPrice, pct);

            const effectivePrice = (!item.isCustomPrice && item.wholesalePrice && item.wholesaleMinQty && item.quantity >= item.wholesaleMinQty)
              ? Math.min(item.wholesalePrice, effectiveRegularPrice)
              : effectiveRegularPrice;

            return {
              ...item,
              regularPrice: effectiveRegularPrice,
              price: effectivePrice,
              originalSalePrice: basePrice,
              clientPct: pct || undefined,
            };
          });

          return { selectedClient: client, cart: updatedCart, promotions };
        });
      },
      setIsWarmed: (isWarmed) => set({ isWarmed }),
      refreshCartPrices: (before) => {
        const { cart, products, selectedClient } = get();
        if (!cart.length) return 0;
        const old = new Map(before.map((p: any) => [p.id, p]));
        const now = new Map(products.map((p: any) => [p.id, p]));
        const num = (v: any) => Number(v) || 0;
        let changed = 0;
        const next = cart.map((item) => {
          // Solo lo que se agregó con el precio de la ficha: lo puesto a mano, las promos, las mesas
          // y los renglones con su propia cuenta (extras, mitades, bultos) quedan como están
          if (item.isCustomPrice || item.isPromo || item.isReturn || item.comboOf || item.dining || item.extras?.length || item.half || item.packSize) return item;
          const a = old.get(item.productId);
          const b = now.get(item.productId);
          if (!a || !b || num(item.originalSalePrice ?? item.regularPrice ?? item.price) !== num(a.salePrice)) return item;
          if (['salePrice', 'tradePrice', 'wholesalePrice', 'wholesaleMinQty'].every((k) => num(a[k]) === num(b[k]))) return item;
          changed++;
          const wholesale = num(b.wholesalePrice) > 0 && num(b.wholesalePrice) < num(b.salePrice);
          return {
            ...item,
            originalSalePrice: num(b.salePrice),
            tradePrice: num(b.tradePrice) || undefined,
            wholesalePrice: wholesale ? num(b.wholesalePrice) : undefined,
            wholesaleMinQty: wholesale ? num(b.wholesaleMinQty) : undefined,
          };
        });
        if (changed) {
          set({ cart: next });
          get().setSelectedClient(selectedClient); // recalcula cada renglón con la lista del cliente
        }
        return changed;
      },

  addToCart: (product, customPrice?, quantity = 1, isReturn = false, exactPrice = false) => {
    set((state) => {
      const isCustom = customPrice !== undefined;
      const baseSalePrice = Number(product.salePrice);
      let calculatedRegularPrice = Number(isCustom ? customPrice : product.salePrice);

      const isTrade = !isCustom && state.selectedClient?.priceList === 'TRADE';
      if (isTrade) {
        if (product.tradePrice && Number(product.tradePrice) > 0) {
          calculatedRegularPrice = Number(product.tradePrice);
        } else if (state.selectedClient.tradeDiscountPercentage && Number(state.selectedClient.tradeDiscountPercentage) > 0) {
          calculatedRegularPrice = Math.round(baseSalePrice * (1 - Number(state.selectedClient.tradeDiscountPercentage) / 100) * 100) / 100;
        }
      }

      // Descuento propio del cliente (por categoría, marca o producto) sobre el precio de su lista
      const clientPct = !isCustom && !isReturn ? clientPctFor(product, state.selectedClient) : 0;
      if (clientPct) calculatedRegularPrice = withClientPct(calculatedRegularPrice, clientPct);

      const regularPrice = exactPrice && isCustom ? calculatedRegularPrice : Math.round(calculatedRegularPrice * 100) / 100;
      // La oferta por cantidad solo si le sale más barata que su precio con descuento
      const wholesalePrice = (!isCustom && product.wholesalePrice && Number(product.wholesalePrice) > 0 && Number(product.wholesalePrice) < regularPrice)
        ? Math.round(Number(product.wholesalePrice) * 100) / 100
        : undefined;
      const wholesaleMinQty = (!isCustom && product.wholesaleMinQty && Number(product.wholesaleMinQty) > 0)
        ? Number(product.wholesaleMinQty)
        : undefined;

      // lineTag: renglones aparte aunque compartan producto y precio (artículos sin cargar en la caja)
      const cartKey = isReturn 
        ? `${product.id}_return` 
        : (isCustom ? `${product.id}_custom_${regularPrice}${product.lineTag ? `_${product.lineTag}` : ''}` : `${product.id}_std`);

      const existing = state.cart.find((i) => i.cartKey === cartKey);
      let updatedCart;
      
      const qtyToAdd = isReturn ? -Math.abs(quantity) : quantity;
      
      if (existing) {
        const newQty = parseFloat((existing.quantity + qtyToAdd).toFixed(3));
        const effectivePrice = (!existing.isCustomPrice && existing.wholesalePrice && existing.wholesaleMinQty && newQty >= existing.wholesaleMinQty)
          ? existing.wholesalePrice
          : (existing.regularPrice ?? existing.price);

        updatedCart = state.cart.map((i) => 
          i.cartKey === cartKey 
            ? { ...i, quantity: newQty, price: effectivePrice } 
            : i
        );
      } else {
        const initialQty = parseFloat(Number(qtyToAdd).toFixed(3));
        const effectivePrice = (!isCustom && wholesalePrice && wholesaleMinQty && initialQty >= wholesaleMinQty)
          ? wholesalePrice
          : regularPrice;

        updatedCart = [...state.cart, { 
          cartKey, 
          productId: product.id, 
          name: product.name + (isReturn ? ' (DEVOLUCIÓN)' : ''), 
          price: effectivePrice, 
          regularPrice,
          originalSalePrice: baseSalePrice,
          tradePrice: product.tradePrice ? Number(product.tradePrice) : undefined,
          wholesalePrice,
          wholesaleMinQty,
          isCustomPrice: isCustom,
          quantity: initialQty, 
          barcode: product.barcode, 
          maxStock: product.unlimitedStock ? 999999 : (product.stock ?? 999999), 
          categoryId: product.categoryId,
          brandId: product.brandId,
          ...(clientPct ? { clientPct } : {}),
          isReturn,
          imageUrl: product.imageUrl
        }];
      }
      
      const combinedCart = autoCombineCombos(updatedCart, state.promotions, [product]);
      return { cart: combinedCart };
    });
  },

  addPackToCart: (product, listPack, packs = 1) => {
    set((state) => {
      const listForClient = packForClient(listPack, product, state.selectedClient);
      // Descuento propio del cliente (por categoría, marca o producto) sobre el bulto de su lista
      const clientPct = clientPctFor(product, state.selectedClient);
      const pack = { size: listForClient.size, price: withClientPct(listForClient.price, clientPct) };
      const cartKey = `${product.id}_pack`;
      const unitPrice = pack.price / pack.size; // sin redondear: el bulto suma justo pack.price
      const addUnits = pack.size * packs;
      const existing = state.cart.find((i) => i.cartKey === cartKey);
      const cart = existing
        ? state.cart.map((i) => (i.cartKey === cartKey ? { ...i, quantity: i.quantity + addUnits } : i))
        : [...state.cart, {
            cartKey,
            productId: product.id,
            name: product.name,
            price: unitPrice,
            regularPrice: unitPrice,
            originalSalePrice: Number(product.salePrice),
            quantity: addUnits,
            barcode: product.barcode,
            maxStock: product.unlimitedStock ? 999999 : (product.stock ?? 999999),
            categoryId: product.categoryId,
            brandId: product.brandId,
            ...(clientPct ? { clientPct } : {}),
            imageUrl: product.imageUrl,
            packSize: pack.size,
            packPrice: pack.price,
            listPackPrice: listPack.price,
            ...(packDiscountOf(product) ? { packDiscount: packDiscountOf(product) } : {}),
            tradePrice: Number(product.tradePrice) > 0 ? Number(product.tradePrice) : undefined,
          }];
      return { cart: autoCombineCombos(cart, state.promotions, [product]) };
    });
  },

  switchPackMode: (cartKey, pack) => {
    const { cart, products, removeFromCart, addToCart, addPackToCart } = get();
    const item = cart.find((i) => i.cartKey === cartKey);
    const product = item && products.find((p: any) => p.id === item.productId);
    if (!item || !product) return;
    if (item.packSize) {
      removeFromCart(cartKey);
      addToCart(product, undefined, Math.round(item.quantity / item.packSize));
    } else if (pack) {
      removeFromCart(cartKey);
      addPackToCart(product, pack, Math.max(1, Math.round(item.quantity)));
    }
  },

  addPromoToCart: (promoArg, productsList = [], customSelectedMetadata) => {
    set((state) => {
      // Con el precio del cliente elegido ahora (la promo pudo quedar guardada con la otra lista)
      const promo = state.promotions.find((p: any) => p.id === promoArg?.id) || promoArg;
      const pList = productsList.length > 0 ? productsList : state.products;
      const productsMap = new Map<string, any>(pList.map(p => [p.id, p]));
      let originalPrice = 0;
      let productsMetadata: { productId: string; name: string; price: number; quantity: number }[] = [];

      if (customSelectedMetadata && customSelectedMetadata.length > 0) {
        productsMetadata = customSelectedMetadata;
        originalPrice = customSelectedMetadata.reduce((sum, item) => sum + item.price * item.quantity, 0);
      } else if (promo.type === 'FIXED_COMBO') {
        const groupMap = new Map<string, any[]>();
        promo.products.forEach((pp: any, idx: number) => {
          const gId = pp.groupId || `single_${pp.productId}_${idx}`;
          if (!groupMap.has(gId)) groupMap.set(gId, []);
          groupMap.get(gId)!.push(pp);
        });

        groupMap.forEach((gItems) => {
          // Select only the first/primary option of each group
          const primary = gItems[0];
          const prod = primary.product || productsMap.get(primary.productId);
          const price = prod ? prod.salePrice : 0;
          const name = prod ? prod.name : 'Producto';
          originalPrice += price * primary.quantity;
          productsMetadata.push({
            productId: primary.productId,
            name,
            price,
            quantity: primary.quantity,
          });
        });
      } else {
        promo.products.forEach((pp: any) => {
          const prod = pp.product || productsMap.get(pp.productId);
          const price = prod ? prod.salePrice : 0;
          const name = prod ? prod.name : 'Producto';
          originalPrice += price * pp.quantity;
          productsMetadata.push({
            productId: pp.productId,
            name,
            price,
            quantity: pp.quantity,
          });
        });
      }

      let promoPrice = originalPrice;
      if (promo.type === 'FIXED_COMBO') {
        promoPrice = promo.fixedPrice ?? originalPrice;
      } else if (promo.type === 'DISCOUNT_PERCENT') {
        promoPrice = originalPrice * (1 - (promo.discountPercentage || 0) / 100);
      } else if (promo.type === 'NX_M') {
        const factor = promo.nValue ? (promo.mValue || 0) / promo.nValue : 1;
        promoPrice = originalPrice * factor;
      }

      let calculatedMaxStock = 999999;
      if (promo.type === 'FIXED_COMBO') {
        const groupMap = new Map<string, any[]>();
        promo.products.forEach((pp: any, idx: number) => {
          const gId = pp.groupId || `single_${pp.productId}_${idx}`;
          if (!groupMap.has(gId)) groupMap.set(gId, []);
          groupMap.get(gId)!.push(pp);
        });
        const groupLimits = Array.from(groupMap.values()).map(gItems => {
          const totalGroupStock = gItems.reduce((acc, pp) => {
            const prod = pp.product || productsMap.get(pp.productId);
            return acc + (prod ? (prod.stock ?? 0) : 0);
          }, 0);
          const reqQty = gItems[0].quantity || 1;
          return Math.floor(totalGroupStock / reqQty);
        });
        calculatedMaxStock = groupLimits.length > 0 ? Math.min(...groupLimits) : 999999;
      } else {
        const stockLimits = promo.products.map((pp: any) => {
          const prod = pp.product || productsMap.get(pp.productId);
          const prodStock = prod ? (prod.stock ?? 0) : 0;
          return Math.floor(prodStock / pp.quantity);
        });
        calculatedMaxStock = stockLimits.length > 0 ? Math.min(...stockLimits) : 999999;
      }
      const maxStock = calculatedMaxStock > 0 ? calculatedMaxStock : 999999;

      const comboVariantKey = `PROMO_${promo.id}_` + productsMetadata.map(d => `${d.productId}_${d.quantity}`).sort().join('_');

      const existing = state.cart.find((i) => i.cartKey === comboVariantKey);
      if (existing) {
        return {
          cart: state.cart.map((i) =>
            i.cartKey === comboVariantKey ? { ...i, quantity: i.quantity + 1 } : i
          ),
        };
      }

      const newPromoItem: CartItem = {
        productId: `PROMO_${promo.id}`,
        cartKey: comboVariantKey,
        name: promo.name,
        price: promoPrice,
        quantity: 1,
        maxStock,
        isPromo: true,
        promoId: promo.id,
        productsMetadata,
      };

      return { cart: [...state.cart, newPromoItem] };
    });
  },

  applySuggestedPromo: (promoArg, productsList = []) => {
    set((state) => {
      // Con el precio del cliente elegido ahora (la promo pudo quedar guardada con la otra lista)
      const promo = state.promotions.find((p: any) => p.id === promoArg?.id) || promoArg;
      let newCart = [...state.cart];
      const pList = productsList.length > 0 ? productsList : state.products;
      const productsMap = new Map<string, any>(pList.map(p => [p.id, p]));

      // 1. Group promo products to identify items to remove from cart
      const groupsMap = new Map<string, { groupId: string; quantity: number; productIds: string[] }>();
      promo.products.forEach((pp: any, idx: number) => {
        const gId = pp.groupId || `single_${pp.productId}_${idx}`;
        if (!groupsMap.has(gId)) {
          groupsMap.set(gId, {
            groupId: gId,
            quantity: pp.quantity || 1,
            productIds: []
          });
        }
        groupsMap.get(gId)!.productIds.push(pp.productId);
      });

      const groups = Array.from(groupsMap.values());
      const itemsToDeduct: { productId: string; quantity: number }[] = [];

      for (const g of groups) {
        let needed = g.quantity;
        for (const pid of g.productIds) {
          const inCartItem = newCart.find(i => !i.priceBefore && !i.isPromo && !i.isReturn && !i.dining && !i.extras?.length && i.productId === pid);
          if (inCartItem && inCartItem.quantity > 0) {
            const take = Math.min(inCartItem.quantity, needed);
            itemsToDeduct.push({ productId: pid, quantity: take });
            needed -= take;
            if (needed <= 0) break;
          }
        }
      }

      // Deduct matched items
      for (const deduction of itemsToDeduct) {
        let toRemove = deduction.quantity;
        newCart = newCart.map(item => {
          if (!item.priceBefore && !item.isPromo && !item.isReturn && !item.dining && !item.extras?.length && item.productId === deduction.productId && toRemove > 0) {
            const reduceBy = Math.min(item.quantity, toRemove);
            toRemove -= reduceBy;
            return { ...item, quantity: item.quantity - reduceBy };
          }
          return item;
        }).filter(item => item.quantity > 0 || item.isReturn);
      }

      // 2. Build metadata for combo
      let originalPrice = 0;
      const productsMetadata: { productId: string; name: string; price: number; quantity: number }[] = [];

      if (itemsToDeduct.length > 0) {
        itemsToDeduct.forEach((d) => {
          const prod = productsMap.get(d.productId);
          const price = prod ? prod.salePrice : 0;
          const name = prod ? prod.name : 'Producto';
          originalPrice += price * d.quantity;
          productsMetadata.push({
            productId: d.productId,
            name,
            price,
            quantity: d.quantity,
          });
        });
      } else {
        // Fallback: take first item per group
        groups.forEach((g) => {
          const firstPid = g.productIds[0];
          const prod = productsMap.get(firstPid);
          const price = prod ? prod.salePrice : 0;
          const name = prod ? prod.name : 'Producto';
          originalPrice += price * g.quantity;
          productsMetadata.push({
            productId: firstPid,
            name,
            price,
            quantity: g.quantity,
          });
        });
      }

      const promoPrice = promo.fixedPrice ?? originalPrice;
      const comboVariantKey = `PROMO_${promo.id}_` + productsMetadata.map(d => `${d.productId}_${d.quantity}`).sort().join('_');

      const existingPromo = newCart.find(i => i.cartKey === comboVariantKey);
      if (existingPromo) {
        newCart = newCart.map(i =>
          i.cartKey === comboVariantKey ? { ...i, quantity: i.quantity + 1 } : i
        );
      } else {
        newCart.push({
          productId: `PROMO_${promo.id}`,
          cartKey: comboVariantKey,
          name: promo.name,
          price: promoPrice,
          quantity: 1,
          maxStock: 999999,
          isPromo: true,
          promoId: promo.id,
          productsMetadata,
        });
      }

      return { cart: newCart };
    });
  },

  // Lo de una mesa se cobra entero: para sacar algo se anula en el Salón (con motivo y aviso a la cocina)
  removeFromCart: (cartKey) => set((state) => ({ cart: state.cart.filter((i) => i.cartKey !== cartKey || i.dining) })),
  setLineDiscount: (cartKey, discount) => set((state) => ({
    cart: state.cart.map((i) => {
      if (i.cartKey !== cartKey) return i;
      const { lineDiscount: _drop, ...rest } = i;
      return discount && discount.value > 0 ? { ...rest, lineDiscount: { mode: discount.mode, value: discount.value } } : rest;
    }),
  })),

  setLinePrice: (cartKey, value) => {
    let back = false;
    set((state) => ({
      cart: state.cart.map((i) => {
        if (i.cartKey !== cartKey || !priceEditable(i)) return i;
        if (value === null) {
          if (!i.priceBefore) return i;
          back = !i.priceBefore.isCustomPrice;
          const { priceBefore, ...rest } = i;
          return { ...rest, ...priceBefore };
        }
        if (!(value > 0)) return i;
        // El precio escrito es el final: el descuento a mano que tuviera se saca
        const { lineDiscount: _drop, ...rest } = i;
        const unit = i.packSize ? value / i.packSize : value;
        return {
          ...rest, price: unit, regularPrice: unit, isCustomPrice: true, ...(i.packSize ? { packPrice: value } : {}),
          priceBefore: i.priceBefore || { price: i.price, regularPrice: i.regularPrice, isCustomPrice: i.isCustomPrice, ...(i.packSize ? { packPrice: i.packPrice } : {}) },
        };
      }),
    }));
    // Al volver, se recalcula por si cambió el cliente o la cantidad mientras tenía el precio a mano
    if (back) get().setSelectedClient(get().selectedClient);
  },

  updateQuantity: (cartKey, quantity) => set((state) => {
    const roundedQty = parseFloat(Number(quantity).toFixed(3));
    const updatedCart = state.cart.map((i) => {
      if (i.cartKey !== cartKey || i.dining) return i;
      const effectivePrice = (!i.isCustomPrice && i.wholesalePrice && i.wholesaleMinQty && roundedQty >= i.wholesaleMinQty)
        ? i.wholesalePrice
        : (i.regularPrice ?? i.price);
      return { ...i, quantity: Math.max(0, roundedQty), price: effectivePrice };
    }).filter((i) => i.quantity > 0);
    const combinedCart = autoCombineCombos(updatedCart, state.promotions, []);
    return { cart: combinedCart };
  }),

  // Vaciar el ticket también lo desvincula del presupuesto
  // El precio mayorista sin cliente vale para ese ticket: el próximo arranca en minorista
  clearCart: () => {
    if (isWalkInTrade(get().selectedClient)) get().setSelectedClient(null);
    // La mesa no se pierde: sigue abierta en el Salón
    if (get().activeDining) get().resetOrder();
    set({ cart: [], activeQuote: null, activeOrder: null, activeGoOrder: null, activeDining: null });
  },
  
  getTotal: () => {
    const total = get().cart.reduce((sum, item) => {
      if (item.isPromo && item.productsMetadata) {
        const originalPrice = item.productsMetadata.reduce((s, p) => s + p.price * p.quantity, 0);
        return sum + Math.max(originalPrice, item.price) * item.quantity;
      }
      return sum + item.price * item.quantity;
    }, 0);
    return Math.round(total * 100) / 100;
  },

  getCartItemsWithDiscounts: () => {
    const { cart, promotions } = get();
    const discountsMap: { [productId: string]: number } = {};
    const appliedPromosInfo: { id: string; quantitySold: number }[] = [];

    const isPromoActive = (promo: any) => {
      if (!promo.isActive) return false;
      if (promo.limitType === 'DATE' && promo.endDate) {
        if (new Date() > new Date(promo.endDate)) return false;
      }
      if (promo.limitType === 'STOCK' && promo.limitStock !== null && promo.limitStock !== undefined) {
        if (promo.soldStock >= promo.limitStock) return false;
      }
      return true;
    };

    const normalCart = cart.filter(item => !item.isPromo && !item.comboOf && !item.priceBefore);

    // 1. NX_M Promotions
    promotions.filter(p => p.type === 'NX_M' && isPromoActive(p)).forEach(promo => {
      const promoProductIds = promo.products.map((pp: any) => pp.productId);
      const cartItemsInPromo = normalCart.filter(item => promoProductIds.includes(item.productId));
      
      if (cartItemsInPromo.length > 0) {
        cartItemsInPromo.forEach(item => {
          const timesApplied = Math.floor(item.quantity / promo.nValue);
          let unitsForPromo = timesApplied * promo.nValue;
          
          if (promo.limitType === 'STOCK' && promo.limitStock !== null && promo.limitStock !== undefined) {
            const remainingPromoStock = Math.max(0, promo.limitStock - promo.soldStock);
            if (unitsForPromo > remainingPromoStock) {
              const maxTimes = Math.floor(remainingPromoStock / promo.nValue);
              unitsForPromo = maxTimes * promo.nValue;
            }
          }

          if (unitsForPromo > 0) {
            const freeUnits = (unitsForPromo / promo.nValue) * (promo.nValue - promo.mValue);
            const promoDiscount = freeUnits * item.price;
            discountsMap[item.productId] = (discountsMap[item.productId] || 0) + promoDiscount;
            appliedPromosInfo.push({
              id: promo.id,
              quantitySold: unitsForPromo
            });
          }
        });
      }
    });

    // 2. FIXED_COMBO Promotions
    promotions.filter(p => p.type === 'FIXED_COMBO' && isPromoActive(p)).forEach(promo => {
      let maxCombos = Infinity;
      let originalComboPrice = 0;
      
      promo.products.forEach((pp: any) => {
        const itemInCart = normalCart.find(i => i.productId === pp.productId);
        if (!itemInCart || itemInCart.quantity < pp.quantity) {
          maxCombos = 0;
        } else {
          maxCombos = Math.min(maxCombos, Math.floor(itemInCart.quantity / pp.quantity));
          originalComboPrice += itemInCart.price * pp.quantity;
        }
      });

      if (maxCombos > 0 && maxCombos !== Infinity) {
        if (promo.limitType === 'STOCK' && promo.limitStock !== null && promo.limitStock !== undefined) {
          const remainingPromoStock = Math.max(0, promo.limitStock - promo.soldStock);
          const itemsPerCombo = promo.products.reduce((acc: number, pp: any) => acc + pp.quantity, 0);
          const maxCombosAllowed = Math.floor(remainingPromoStock / itemsPerCombo);
          maxCombos = Math.min(maxCombos, maxCombosAllowed);
        }

        if (maxCombos > 0) {
          const discountPerCombo = originalComboPrice - (promo.fixedPrice || 0);
          const totalPromoDiscount = discountPerCombo * maxCombos;
          
          promo.products.forEach((pp: any) => {
            const itemInCart = normalCart.find(i => i.productId === pp.productId);
            if (itemInCart) {
              const itemOriginalPrice = itemInCart.price * pp.quantity * maxCombos;
              const proportion = itemOriginalPrice / (originalComboPrice * maxCombos);
              const itemShare = totalPromoDiscount * proportion;
              discountsMap[pp.productId] = (discountsMap[pp.productId] || 0) + itemShare;
            }
          });

          const totalItemsSoldInCombo = maxCombos * promo.products.reduce((acc: number, pp: any) => acc + pp.quantity, 0);
          appliedPromosInfo.push({
            id: promo.id,
            quantitySold: totalItemsSoldInCombo
          });
        }
      }
    });

    // 3. DISCOUNT_PERCENT Promotions (Oferta %)
    promotions.filter(p => p.type === 'DISCOUNT_PERCENT' && isPromoActive(p)).forEach(promo => {
      const promoProductIds = promo.products.map((pp: any) => pp.productId);
      const cartItemsInPromo = normalCart.filter(item => promoProductIds.includes(item.productId));

      cartItemsInPromo.forEach(item => {
        let quantityToDiscount = item.quantity;

        if (promo.limitType === 'STOCK' && promo.limitStock !== null && promo.limitStock !== undefined) {
          const remainingPromoStock = Math.max(0, promo.limitStock - promo.soldStock);
          quantityToDiscount = Math.min(quantityToDiscount, remainingPromoStock);
        }

        if (quantityToDiscount > 0) {
          const promoDiscount = item.price * (promo.discountPercentage / 100) * quantityToDiscount;
          discountsMap[item.productId] = (discountsMap[item.productId] || 0) + promoDiscount;
          appliedPromosInfo.push({
            id: promo.id,
            quantitySold: quantityToDiscount
          });
        }
      });
    });

    // 4. Manual / Merged promo items from cart
    const promoCart = cart.filter(item => item.isPromo);
    promoCart.forEach((item) => {
      if (item.promoId) {
        const promo = promotions.find(p => p.id === item.promoId);
        if (promo) {
          const itemsPerCombo = promo.products.reduce((acc: number, pp: any) => acc + pp.quantity, 0);
          appliedPromosInfo.push({
            id: promo.id,
            quantitySold: item.quantity * itemsPerCombo
          });
        }
      }
    });

    return { discountsMap, appliedPromosInfo };
  },

  getAppliedPromotions: (cartArg) => {
    const { promotions } = get();
    const cart = cartArg ?? get().cart;
    const applied: { name: string; discount: number }[] = [];

    const isPromoActive = (promo: any) => {
      if (!promo.isActive) return false;
      if (promo.limitType === 'DATE' && promo.endDate) {
        if (new Date() > new Date(promo.endDate)) return false;
      }
      if (promo.limitType === 'STOCK' && promo.limitStock !== null && promo.limitStock !== undefined) {
        if (promo.soldStock >= promo.limitStock) return false;
      }
      return true;
    };

    const normalCart = cart.filter(item => !item.isPromo && !item.comboOf && !item.priceBefore);

    promotions.filter(isPromoActive).forEach(promo => {
      let promoDiscount = 0;
      
      if (promo.type === 'NX_M') {
        const promoProductIds = promo.products.map((pp: any) => pp.productId);
        const cartItemsInPromo = normalCart.filter(item => promoProductIds.includes(item.productId));
        cartItemsInPromo.forEach(item => {
          const timesApplied = Math.floor(item.quantity / promo.nValue);
          let unitsForPromo = timesApplied * promo.nValue;
          if (promo.limitType === 'STOCK' && promo.limitStock !== null && promo.limitStock !== undefined) {
            const remainingPromoStock = Math.max(0, promo.limitStock - promo.soldStock);
            if (unitsForPromo > remainingPromoStock) {
              const maxTimes = Math.floor(remainingPromoStock / promo.nValue);
              unitsForPromo = maxTimes * promo.nValue;
            }
          }
          if (unitsForPromo > 0) {
            const freeUnits = (unitsForPromo / promo.nValue) * (promo.nValue - promo.mValue);
            promoDiscount += freeUnits * item.price;
          }
        });
      } else if (promo.type === 'FIXED_COMBO') {
        let maxCombos = Infinity;
        let originalComboPrice = 0;
        promo.products.forEach((pp: any) => {
          const itemInCart = normalCart.find(i => i.productId === pp.productId);
          if (!itemInCart || itemInCart.quantity < pp.quantity) {
            maxCombos = 0;
          } else {
            maxCombos = Math.min(maxCombos, Math.floor(itemInCart.quantity / pp.quantity));
            originalComboPrice += itemInCart.price * pp.quantity;
          }
        });
        if (maxCombos > 0 && maxCombos !== Infinity) {
          if (promo.limitType === 'STOCK' && promo.limitStock !== null && promo.limitStock !== undefined) {
            const remainingPromoStock = Math.max(0, promo.limitStock - promo.soldStock);
            const itemsPerCombo = promo.products.reduce((acc: number, pp: any) => acc + pp.quantity, 0);
            const maxCombosAllowed = Math.floor(remainingPromoStock / itemsPerCombo);
            maxCombos = Math.min(maxCombos, maxCombosAllowed);
          }
          if (maxCombos > 0) {
            const discountPerCombo = originalComboPrice - (promo.fixedPrice || 0);
            promoDiscount = discountPerCombo * maxCombos;
          }
        }
      } else if (promo.type === 'DISCOUNT_PERCENT') {
        const promoProductIds = promo.products.map((pp: any) => pp.productId);
        const cartItemsInPromo = normalCart.filter(item => promoProductIds.includes(item.productId));
        cartItemsInPromo.forEach(item => {
          let quantityToDiscount = item.quantity;
          if (promo.limitType === 'STOCK' && promo.limitStock !== null && promo.limitStock !== undefined) {
            const remainingPromoStock = Math.max(0, promo.limitStock - promo.soldStock);
            quantityToDiscount = Math.min(quantityToDiscount, remainingPromoStock);
          }
          if (quantityToDiscount > 0) {
            promoDiscount += item.price * (promo.discountPercentage / 100) * quantityToDiscount;
          }
        });
      }

      if (promoDiscount > 0) {
        applied.push({ name: promo.name || `${promo.nValue}x${promo.mValue}`, discount: promoDiscount });
      }
    });

    // 2. Add merged promo items as applied promotions
    cart.filter(item => item.isPromo).forEach(item => {
      if (item.productsMetadata) {
        const originalPrice = item.productsMetadata.reduce((s, p) => s + p.price * p.quantity, 0);
        const promoDiscount = (originalPrice - item.price) * item.quantity;
        if (promoDiscount > 0) {
          applied.push({ name: item.name, discount: promoDiscount });
        }
      }
    });

    // 3. Descuentos puestos a mano a un producto
    cart.filter(item => !item.isPromo && !item.half).forEach(item => {
      const d = lineDiscountAmount(item);
      if (d > 0) applied.push({ name: `Descuento ${item.name}${item.lineDiscount?.mode === 'PCT' ? ` (${item.lineDiscount.value}%)` : ''}`, discount: d });
    });

    return applied;
  },

  getCheckoutPayload: () => {
    const { cart, getCartItemsWithDiscounts } = get();
    const { discountsMap: found } = getCartItemsWithDiscounts();
    // El descuento es del producto: si está en dos renglones (con y sin extras) se aplica una sola vez
    const discountsMap = { ...found };
    const exploded: { productId: string; quantity: number; discount: number; price?: number; categoryId?: string; packSize?: number; productName?: string }[] = [];

    const addExplodedItem = (productId: string, qty: number, disc: number, price?: number, categoryId?: string, packSize?: number, productName?: string) => {
      const existing = exploded.find(item => item.productId === productId && item.price === price && item.packSize === packSize && item.productName === productName);
      if (existing) {
        existing.quantity += qty;
        existing.discount += disc;
      } else {
        exploded.push({ productId, quantity: qty, discount: disc, price, categoryId, ...(packSize ? { packSize } : {}), ...(productName ? { productName } : {}) });
      }
    };

    cart.forEach(item => {
      if (item.isPromo && item.productsMetadata) {
        const originalPrice = item.productsMetadata.reduce((s, p) => s + p.price * p.quantity, 0);
        const totalDiscount = (originalPrice - item.price) * item.quantity;

        item.productsMetadata.forEach(pp => {
          const itemOriginalSubtotal = pp.price * pp.quantity * item.quantity;
          const proportion = originalPrice > 0 ? (itemOriginalSubtotal / (originalPrice * item.quantity)) : 0;
          const itemShareDiscount = totalDiscount * proportion;

          addExplodedItem(pp.productId, pp.quantity * item.quantity, itemShareDiscount, pp.price);
        });
      } else if (item.half) {
        // Mitad y mitad: se registra media pizza de cada una a su precio (así suman bien el
        // total y los reportes de lo más vendido)
        addExplodedItem(item.half.a, item.quantity * 0.5, 0, item.half.pa, item.categoryId);
        addExplodedItem(item.half.b, item.quantity * 0.5, 0, item.half.pb, item.categoryId);
      } else {
        // Venta rápida con nombre propio (código escaneado que no estaba cargado) y cargos por servicio: la venta los guarda así
        const named = item.saleName || (item.productId === 'VENTA_RAPIDA' && item.name && item.name !== 'VENTA RÁPIDA') || (item.productId === 'SERVICIO' && item.name) ? (item.saleName || item.name) : undefined;
        addExplodedItem(item.productId, item.quantity, (discountsMap[item.productId] || 0) + lineDiscountAmount(item), item.price, item.categoryId, item.packSize, named);
        delete discountsMap[item.productId];
      }
    });

    return exploded;
  },

  getDiscounts: () => get().getAppliedPromotions().reduce((sum, p) => sum + p.discount, 0),

  getFinalTotal: () => Math.round((get().getTotal() - get().getDiscounts()) * 100) / 100,

  getItemCount: () => get().cart.reduce((sum, item) => sum + item.quantity, 0),

  lastSale: null,
  setLastSale: (sale: any) => set({ lastSale: sale }),
  order: { type: 'LLEVAR', table: '', address: '' },
  setOrder: (patch) => set((st) => ({ order: { ...st.order, ...patch } })),
  resetOrder: () => set({ order: { type: 'LLEVAR', table: '', address: '' } }),
    }),
    {
      name: 'paulos-pos-cache',
      partialize: (state) => ({
        // We persist categories and heldCarts (tickets en espera)
        // Products and clients are loaded from SQLite to avoid localStorage 5MB quota
        categories: state.categories,
        heldCarts: state.heldCarts,
        lastSale: state.lastSale,
      }),
    }
  )
);

