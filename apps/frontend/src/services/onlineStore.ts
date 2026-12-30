import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  getDocs,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  orderBy,
  runTransaction,
  deleteField,
  Timestamp,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { getVentraDb, getVentraStorage, ensureVentraSession, sessionProStaffId, STORE_ID_KEY } from './ventraFirebase';
import { resolveServerUrl } from './api';

import { IS_DEMO_BUILD } from '../demo/flag';
import { RESERVED_SLUGS, publicStoreUrl } from '../utils/storeLinks';
// Proyecto Firebase propio de Ventra (ver ventraFirebase.ts).
const getDb = getVentraDb;

export class StoreOwnedElsewhereError extends Error {
  constructor(message = 'Esta tienda online está vinculada a otra instalación de Ventra.') {
    super(message);
  }
}

/**
 * Se asegura de que esta instalación sea la dueña de su tienda: si la tienda no
 * existe la crea, y si viene de la migración (sin dueño) la reclama. Las reglas
 * de Firestore solo dejan escribir a la sesión dueña.
 */
export async function claimStore(storeId: string): Promise<void> {
  const user = await ensureVentraSession();
  // Un profesional de la agenda usa la tienda del dueño: no la reclama (ni podría)
  if (sessionProStaffId()) return;
  const db = getDb();
  const ref = doc(db, 'ventra_stores', storeId);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, { ...DEFAULT_CONFIG, ownerUid: user.uid, claimed: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return;
  }
  const owner = snap.data().ownerUid;
  if (!owner) {
    await updateDoc(ref, { ownerUid: user.uid, claimed: true, updatedAt: serverTimestamp() });
  } else if (owner !== user.uid) {
    // La pantalla tenía la tienda de otra cuenta (quedó guardada en el navegador) y la sesión ya
    // trajo la de esta: se vuelve a cargar la correcta en vez de quedar trabado sin poder guardar.
    const current = localStorage.getItem(STORE_ID_KEY);
    if (current && current !== storeId) {
      import('./onlineStoreOrders').then((m) => { m.stopOnlineOrdersSync(); m.startOnlineOrdersSync(); }).catch(() => {});
      throw new StoreOwnedElsewhereError('Se actualizó la tienda de tu cuenta. Revisá los datos y guardá de nuevo.');
    }
    throw new StoreOwnedElsewhereError();
  }
}

export { STORE_ID_KEY };

/**
 * Id de la tienda online del comercio. Primero se abre la sesión (que, con la PC
 * vinculada, trae la tienda de la cuenta); si todavía no existe ninguna, se crea
 * un id nuevo y la tienda nace a nombre de esa sesión.
 */
export async function resolveStoreId(): Promise<string> {
  await ensureVentraSession();
  let id = localStorage.getItem(STORE_ID_KEY);
  if (!id) {
    id = `store_${crypto.randomUUID().replace(/-/g, '')}`;
    localStorage.setItem(STORE_ID_KEY, id);
  }
  return id;
}

/**
 * Horario de un día (índice 0 = domingo). Puede tener varios turnos, por ejemplo
 * 9 a 13 y 17 a 21 ("cortado"). from/to repiten el primer turno para las tiendas
 * publicadas con la versión anterior, que solo conocen un horario.
 */
export interface TimeRange { from: string; to: string }
export interface DayHours { open: boolean; from: string; to: string; ranges?: TimeRange[] }

export const dayRanges = (h?: DayHours): TimeRange[] =>
  !h ? [] : h.ranges && h.ranges.length ? h.ranges : [{ from: h.from, to: h.to }];

export const withRanges = (h: DayHours, ranges: TimeRange[]): DayHours => ({
  ...h,
  ranges,
  from: ranges[0]?.from ?? h.from,
  to: ranges[0]?.to ?? h.to,
});

export const PAYMENT_OPTIONS = ['Efectivo', 'Transferencia', 'Mercado Pago', 'Tarjeta de débito', 'Tarjeta de crédito'];

export const ORDER_CHANNELS: { id: 'BOTH' | 'APP' | 'WHATSAPP'; title: string; text: string }[] = [
  { id: 'BOTH', title: 'App y WhatsApp', text: 'El pedido te llega a la app y el cliente además te lo manda por WhatsApp.' },
  { id: 'APP', title: 'Solo la app', text: 'Te llega a la app con aviso al celular. El cliente no tiene que pasar por WhatsApp.' },
  { id: 'WHATSAPP', title: 'Solo WhatsApp', text: 'El cliente te lo manda por WhatsApp. No queda guardado en la app.' },
];


export interface StoreConfig {
  storeId: string;
  businessName: string;
  rubro: string; // KIOSKO | FERRETERIA | INDUMENTARIA | GASTRONOMIA | OTRO
  subdomain: string;
  whatsappNumber: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string;
  bannerUrl?: string;
  address?: string;
  instagram?: string;
  /** Página de Facebook: el nombre (mi.negocio) o el link entero */
  facebook?: string;
  isPublished: boolean;
  /** Frase corta bajo el nombre ("Todo para tu casa, envíos en el día") */
  description?: string;
  /** Aviso destacado arriba de la tienda ("Envío gratis desde $30.000") */
  announcement?: string;
  hours?: DayHours[];
  pickupEnabled?: boolean;
  deliveryEnabled?: boolean;
  /** Envío con GoDelivery: empresa independiente, el cliente le paga el envío a ella (no se informan precios). */
  goDeliveryEnabled?: boolean;
  deliveryCost?: number;
  /** Desde este monto el envío es gratis (0 = nunca) */
  freeDeliveryFrom?: number;
  /** Zona de entrega, texto libre ("Centro y barrios cercanos") */
  deliveryZone?: string;
  /** Tiempo estimado que ve el cliente ("30-45 min") */
  deliveryEta?: string;
  pickupEta?: string;
  minOrder?: number;
  /** Venta a comercios (distribuidora): bultos, link personal por cliente y pedidos al reparto */
  wholesale?: WholesaleConfig;
  paymentMethods?: string[];
  transferAlias?: string;
  showOutOfStock?: boolean;
  /** Todos los productos se venden como disponibles, aunque figuren sin stock (apagado por defecto) */
  alwaysInStock?: boolean;
  /** Lo que no tiene stock se puede encargar: sale "Por encargue" y el pedido lo avisa (apagado por defecto) */
  madeToOrder?: boolean;
  /** Demora del encargue, como la ve el cliente ("Demora entre 10 y 15 días") */
  madeToOrderNote?: string;
  /**
   * Cómo llegan los pedidos: BOTH = a la app y además el cliente lo manda por WhatsApp (lo de siempre),
   * APP = solo a la app (aviso al celular, sin pasar por WhatsApp), WHATSAPP = solo por WhatsApp (no queda en la app).
   */
  orderChannel?: 'BOTH' | 'APP' | 'WHATSAPP';
  /** Extras con precio (borde relleno, agregados) que el cliente elige en la ficha del producto */
  extraGroups?: ExtraGroup[];
  /** Hay algún cupón activo: la tienda muestra el campo del cupón (lo mantiene saveCoupon) */
  couponsEnabled?: boolean;
  /** Productos pausados ("hoy no hay"): se ven como no disponibles sin volver a publicar */
  pausedIds?: string[];
  /** Restaurantes: sin TACC, vegano… por plato (ids de components/gastro/diet.tsx) */
  dietTags?: Record<string, string[]>;
  /** Carta traducida: idioma → plato → [nombre, descripción] (la hace gastro → Traducir la carta) */
  menuI18n?: Record<string, Record<string, [string, string]>>;
  /** Muestra en la carta el botón de idioma (Español / English / Português) */
  menuLangs?: boolean;
  /** Link para dejar reseña en Google: se ofrece a los que puntúan bien la visita */
  reviewUrl?: string;
  /** Promos por cantidad publicadas desde Promociones (ej. docena de empanadas de cualquier gusto) */
  onlinePromos?: OnlinePromo[];
  /**
   * Combos de varios productos distintos (lavandina + detergente a precio fijo). Van aparte de
   * onlinePromos para que una tienda que todavía no los entiende no los cuente mal.
   */
  onlineCombos?: OnlineCombo[];
  /** Cuántas partes tiene el catálogo agrupado publicado (catalog/p0, p1...) */
  catalogParts?: number;
  ownerUid?: string;
  claimed?: boolean;
  updatedAt?: any;
  createdAt?: any;
}

const DEFAULT_CONFIG: Omit<StoreConfig, 'storeId'> = {
  businessName: 'Mi Tienda',
  rubro: 'KIOSKO',
  subdomain: '',
  whatsappNumber: '',
  // Mismo naranja "Mango" que ya es la identidad de marca de todo el POS
  // (ver tailwind.config.js) — así una tienda nueva arranca coherente con la
  // app en vez de heredar un rojo genérico sin relación con Ventra.
  primaryColor: '#0E6E52',
  secondaryColor: '#1e293b',
  logoUrl: '',
  bannerUrl: '',
  address: '',
  instagram: '',
  facebook: '',
  isPublished: false,
  description: '',
  announcement: '',
  hours: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: d !== 0, from: '09:00', to: '20:00' })),
  pickupEnabled: true,
  deliveryEnabled: false,
  goDeliveryEnabled: false,
  deliveryCost: 0,
  freeDeliveryFrom: 0,
  deliveryZone: '',
  minOrder: 0,
  paymentMethods: ['Efectivo', 'Transferencia'],
  transferAlias: '',
  showOutOfStock: true,
};

export async function loadStoreConfig(storeId: string): Promise<StoreConfig> {
  const db = getDb();
  const ref = doc(db, 'ventra_stores', storeId);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    return { storeId, ...DEFAULT_CONFIG, ...snap.data() } as StoreConfig;
  }
  return { storeId, ...DEFAULT_CONFIG };
}

/**
 * Logo y portada se suben a Storage: embebidos (base64) agrandaban el documento de la
 * tienda, que se lee en cada visita. Si la subida falla, quedan embebidos como antes.
 */
async function uploadInlineImage(storeId: string, name: string, src: string): Promise<string> {
  if (!src.startsWith('data:')) return src;
  try {
    const key = await fingerprint(src.length > 4000 ? src.slice(0, 2000) + src.length + src.slice(-2000) : src);
    const blob = await (await fetch(src)).blob();
    const ref = storageRef(getVentraStorage(), `ventra_stores/${storeId}/${name}_${key}.jpg`);
    await uploadBytes(ref, blob, { contentType: blob.type || 'image/jpeg', cacheControl: 'public,max-age=31536000,immutable' });
    return await getDownloadURL(ref);
  } catch (err) {
    console.warn('[OnlineStore] No se pudo subir la imagen de la tienda', name, err);
    return src;
  }
}

/** Foto de quien atiende (agenda): se sube y devuelve su dirección. Nunca queda embebida. */
export async function uploadStaffPhoto(storeId: string, staffId: string, src: string): Promise<string> {
  await claimStore(storeId);
  const url = await uploadInlineImage(storeId, `staff_${staffId}`, src);
  if (url.startsWith('data:') && !IS_DEMO_BUILD) throw new Error('No se pudo subir la foto');
  return url;
}

export async function saveStoreConfig(storeId: string, config: Partial<StoreConfig>): Promise<void> {
  await claimStore(storeId);
  // El catálogo agrupado (catalogParts) y las fechas los escribe solo la publicación: nunca se mandan desde acá
  const { ownerUid: _o, claimed: _c, storeId: _s, catalogParts: _p, catalogAt: _a, createdAt: _ca, updatedAt: _u, ...editable } = config as any;
  for (const field of ['logoUrl', 'bannerUrl'] as const) {
    if (typeof editable[field] === 'string') editable[field] = await uploadInlineImage(storeId, field, editable[field]);
  }
  await updateDoc(doc(getDb(), 'ventra_stores', storeId), { ...editable, updatedAt: serverTimestamp() });
  if (config.rubro === 'GASTRONOMIA') {
    import('../stores/businessStore').then(({ useBusinessStore }) => {
      const b = useBusinessStore.getState();
      // Solo un kiosco "de fábrica": si ya marcó otros rubros (almacén + carnicería), no se los pisa
      if (b.profiles.length === 1 && b.profile === 'KIOSKO') b.setProfile('GASTRONOMIA');
    }).catch(() => {});
  }
  // Avisa a la barra lateral y a la caja si la tienda quedó publicada o no
  if (typeof config.isPublished === 'boolean') {
    import('./onlineStoreOrders').then((m) => m.setStorePublished(!!config.isPublished)).catch(() => {});
  }
}

// Verifica si un subdominio está disponible (o pertenece a esta misma tienda).
export async function isSubdomainAvailable(subdomain: string, storeId: string): Promise<boolean> {
  if (!subdomain) return false;
  // Las direcciones del sitio de Ventra (ventra.store/turnos, /admin…) no se le dan a ningún comercio
  if (RESERVED_SLUGS.has(subdomain)) return false;
  const db = getDb();
  // Registro de direcciones (lo mantiene Ventra): si está registrada, es de esa tienda
  if (/^[a-z0-9-]{2,60}$/.test(subdomain)) {
    const reg = await getDoc(doc(db, 'ventra_store_slugs', subdomain)).catch(() => null);
    if (reg?.exists()) return reg.data().storeId === storeId;
  }
  // Solo las tiendas ya reclamadas son visibles (ver reglas de Firestore)
  const q = query(collection(db, 'ventra_stores'), where('claimed', '==', true), where('subdomain', '==', subdomain), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return true;
  return snap.docs[0].id === storeId;
}

export interface OnlineProduct {
  productId: string;
  name: string;
  description?: string;
  price: number;
  imageUrl?: string;
  category?: string;
  /** Categoría principal cuando category es una subcategoría (Bebidas > Cerveza) */
  parentCategory?: string;
  brand?: string;
  unit?: string;
  inStock: boolean;
  /** Opciones de un mismo producto (tamaño, talle): la tienda las muestra juntas en una ficha */
  variantGroupId?: string;
  baseName?: string;
  /** "GRANDE", "M · NEGRO" */
  variantLabel?: string;
  /** Las opciones por separado ({ talle: 'M', color: 'NEGRO' }): la tienda arma un selector por cada una */
  variantAttrs?: Record<string, string>;
  /** Venta por bulto (distribuidora): unidades del bulto y precio del bulto entero */
  pack?: { size: number; price: number; discount?: number };
  /** Oferta por cantidad: desde minQty unidades, cada una a price */
  wholesale?: { price: number; minQty: number };
  /**
   * Precio mayorista de la unidad. Solo en la PC: NO va al catálogo público, se publica aparte
   * en tradePrices/{clave}, que leen solo los clientes mayoristas con su link (ver publishTradePrices).
   */
  tradePrice?: number;
  /** Puesto en ventas de los últimos 90 días (1 = el más vendido); la tienda arma "Lo más pedido" */
  rank?: number;
}

/** Venta a comercios (distribuidora): la tienda muestra bultos y los pedidos van al reparto */
export interface WholesaleConfig {
  enabled: boolean;
  /** Toma pedidos de quien entra sin link personal (si no, se le pide el link) */
  publicOrders?: boolean;
  /** Aviso arriba de la tienda para los que entran sin link */
  note?: string;
  /** Qué días se visita cada localidad (lo publica Ventra desde Pedidos → Días) */
  routeDays?: Record<string, number[]>;
}

/** Grupo de extras: min 0 = opcional, 1 = obligatorio; max = cuántas opciones puede elegir. Se ofrece en categorías o productos. */
export interface ExtraGroup {
  id: string;
  name: string;
  min: number;
  max: number;
  options: { id: string; name: string; price: number }[];
  categories: string[];
  productIds: string[];
  /** Productos de esas categorías que no lo llevan (ej. las pizzas rellenas no llevan borde relleno) */
  excludeIds?: string[];
  active?: boolean;
}

/** Combo "N unidades de estos productos (mezclados) a precio fijo", para aplicar en la tienda. */
/**
 * Promo de un grupo: qty unidades de cualquiera de sus productos a price. "Llevá 3, pagá 2" y "15%"
 * no tienen precio fijo (price 0): pagan `ratio` de lo que valen (2/3, 0,85) y `label` es el texto.
 */
export interface OnlinePromo { id: string; name: string; qty: number; price: number; productIds: string[]; ratio?: number; label?: string }
/** Combo de varios grupos: de cada grupo, qty unidades de cualquiera de sus productos; todo junto a price. */
export interface OnlineCombo { id: string; name: string; price: number; groups: { qty: number; productIds: string[] }[] }

/** Atributos de la variante sin vacíos ({ talle: 'M', color: 'NEGRO' }) */
function cleanAttrs(attrs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs || {})) if (String(v || '').trim()) out[String(k)] = String(v).trim();
  return out;
}

/** Un producto del sistema tal como se publica en la tienda. */
export function toOnlineProduct(p: any, imageUrl = ''): OnlineProduct {
  let attrs: Record<string, string> = {};
  try { attrs = p.variantAttrs ? (typeof p.variantAttrs === 'string' ? JSON.parse(p.variantAttrs) : p.variantAttrs) : {}; } catch { /* sin opciones */ }
  const variantLabel = Object.values(attrs || {}).map((v) => String(v || '').trim()).filter(Boolean).join(' · ');
  return {
    productId: p.id,
    name: p.name,
    description: p.description || '',
    price: p.salePrice,
    imageUrl,
    category: p.category?.name || 'Varios',
    parentCategory: p.category?.parentCategory?.name || '',
    brand: p.brand?.name || '',
    unit: p.unit || 'UNIT',
    inStock: !!p.unlimitedStock || p.stock > 0,
    // Mismo precio del bulto que los pedidos (preorders.service): el de bulto o, si no tiene, la unidad por el tamaño
    // Con % de descuento por bulto, `discount` va también: la tienda lo aplica sobre el precio mayorista del cliente con link
    ...(Number(p.unitsPerPack) > 1 ? { pack: (() => {
      const size = Number(p.unitsPerPack), d = Number(p.packDiscount) > 0 && Number(p.packDiscount) < 100 ? Number(p.packDiscount) : 0;
      const price = d ? Number(p.salePrice) * size * (1 - d / 100) : Number(p.packPrice) > 0 ? Number(p.packPrice) : Number(p.salePrice) * size;
      return { size, price: Math.round(price * 100) / 100, ...(d ? { discount: d } : {}) };
    })() } : {}),
    ...(Number(p.wholesalePrice) > 0 && Number(p.wholesaleMinQty) > 0 ? { wholesale: { price: Number(p.wholesalePrice), minQty: Number(p.wholesaleMinQty) } } : {}),
    ...(Number(p.tradePrice) > 0 ? { tradePrice: Number(p.tradePrice) } : {}),
    ...(p.variantGroupId ? { variantGroupId: p.variantGroupId, baseName: p.baseName || p.name, variantLabel, ...(variantLabel ? { variantAttrs: cleanAttrs(attrs) } : {}) } : {}),
  };
}

/**
 * Publica en la tienda los combos de Promociones: los de un solo grupo ("12 empanadas de cualquier
 * gusto a $12.000") en onlinePromos y los de varios productos ("lavandina + detergente a $5.000")
 * en onlineCombos. La tienda los arma con la misma cuenta que los pedidos (ver services/combos.ts).
 * El precio mayorista de cada combo no es público: va en tradePrices/{clave}.combos.
 */
export async function publishOnlinePromos(storeId: string, onlineIds: Set<string>): Promise<number> {
  const { default: api } = await import('./api');
  // Si no se pudieron leer las promociones, se deja la tienda como estaba (nunca se borran por un error)
  const { data } = await api.get('/promotions');
  if (!Array.isArray(data)) throw new Error('Respuesta inválida de promociones');
  const { promos, combos, tradeCombos, tradeRatios } = onlinePromosFrom(data, onlineIds);
  await claimStore(storeId);
  await updateDoc(doc(getDb(), 'ventra_stores', storeId), { onlinePromos: promos, onlineCombos: combos, updatedAt: serverTimestamp() });
  // El precio mayorista de los combos tampoco es público: va con los precios mayoristas
  await publishTradePrices(storeId, { combos: tradeCombos, ratios: tradeRatios }).catch((e) => console.warn('[OnlineStore] Combos mayoristas sin publicar', e));
  return promos.length + combos.length;
}

/** Lo que se publica de cada combo de Promociones (solo con los productos que están a la venta online) */
export function onlinePromosFrom(data: any[], onlineIds: Set<string>, now = Date.now()) {
  const promos: OnlinePromo[] = [];
  const combos: OnlineCombo[] = [];
  const tradeCombos: Record<string, number> = {};
  const tradeRatios: Record<string, number> = {};
  for (const pr of (data || []) as any[]) {
    if (!pr.isActive) continue;
    if (pr.endDate && new Date(pr.endDate).getTime() < now) continue;
    if (pr.startDate && new Date(pr.startDate).getTime() > now) continue;
    if (pr.limitType === 'STOCK' && pr.limitStock != null && Number(pr.soldStock) >= Number(pr.limitStock)) continue;
    const ids = [...new Set(((pr.products || []) as any[]).map((x) => String(x.productId)))].filter((id) => onlineIds.has(id));
    // Llevá N, pagá M: de cada producto por separado (como en la caja), un id por producto
    if (pr.type === 'NX_M') {
      const n = Math.round(Number(pr.nValue) || 0), m = Math.round(Number(pr.mValue) || 0);
      if (!(n >= 2) || !(m >= 0) || m >= n) continue;
      for (const id of ids) promos.push({ id: `${pr.id}~${id}`, name: pr.name || `${n}x${m}`, qty: n, price: 0, productIds: [id], ratio: m / n, label: `Llevá ${n}, pagá ${m}` });
      continue;
    }
    // % de descuento: cada unidad de esos productos
    if (pr.type === 'DISCOUNT_PERCENT') {
      const pct = Number(pr.discountPercentage) || 0;
      if (!(pct > 0 && pct < 100) || !ids.length) continue;
      promos.push({ id: String(pr.id), name: pr.name || `${pct}% off`, qty: 1, price: 0, productIds: ids, ratio: 1 - pct / 100, label: `${pct}% off` });
      const tp = Number(pr.tradeDiscountPercentage) || 0;
      if (tp > 0 && tp < 100) tradeRatios[String(pr.id)] = 1 - tp / 100;
      continue;
    }
    if (pr.type !== 'FIXED_COMBO' || !(pr.fixedPrice > 0)) continue;
    const items = (pr.products || []) as any[];
    const groups = new Set(items.map((x) => x.groupId || `single_${x.productId}`));
    if (!items.length) continue;
    if (groups.size > 1) {
      // Mismos grupos que arma la caja (combosFromPromotions): por groupId o cada producto suelto
      const byGroup = new Map<string, { qty: number; productIds: string[] }>();
      items.forEach((x, idx) => {
        const gid = x.groupId || `single_${x.productId}_${idx}`;
        if (!byGroup.has(gid)) byGroup.set(gid, { qty: Math.max(1, Math.round(Number(x.quantity) || 1)), productIds: [] });
        byGroup.get(gid)!.productIds.push(String(x.productId));
      });
      // Solo si de cada grupo hay algún producto publicado (si no, en la tienda no se puede armar)
      const list = [...byGroup.values()].map((g) => ({ qty: g.qty, productIds: g.productIds.filter((id) => onlineIds.has(id)) }));
      if (list.some((g) => !g.productIds.length)) continue;
      combos.push({ id: pr.id, name: pr.name, price: Number(pr.fixedPrice), groups: list });
      if (Number(pr.tradeFixedPrice) > 0) tradeCombos[pr.id] = Number(pr.tradeFixedPrice);
      continue;
    }
    const qty = Math.max(1, Number(items[0].quantity) || 1);
    // Un combo de un solo producto sin cantidad no es una promo por cantidad
    if (qty < 2) continue;
    const productIds = items.map((x) => String(x.productId)).filter((id) => onlineIds.has(id));
    if (!productIds.length) continue;
    promos.push({ id: pr.id, name: pr.name, qty, price: Number(pr.fixedPrice), productIds });
    if (Number(pr.tradeFixedPrice) > 0) tradeCombos[pr.id] = Number(pr.tradeFixedPrice);
  }
  return { promos, combos, tradeCombos, tradeRatios };
}

/**
 * Al guardar o borrar una promo en Promociones: si el comercio tiene tienda, sus combos se
 * vuelven a publicar con los productos que ya están a la venta online. Sin tienda o sin
 * conexión no hace nada (se publican la próxima vez que se publique el catálogo).
 */
export async function refreshOnlinePromos(): Promise<void> {
  const storeId = localStorage.getItem(STORE_ID_KEY);
  if (!storeId) return;
  await ensureVentraSession();
  const ids = new Set((await fetchOnlineSummary()).map((p) => String(p.productId)));
  if (!ids.size) return;
  await publishOnlinePromos(storeId, ids);
}

/**
 * Las fotos del POS viven en la PC (base64 en la base o enlaces /api/... del backend
 * local): desde internet no se pueden ver. Antes de publicar, cada foto se achica
 * y se sube a Firebase Storage; la tienda usa ese enlace público.
 * Se recuerda qué se subió (por huella de la foto) para no volver a subir lo mismo.
 */
const imageCacheKey = (storeId: string) => `ventra_store_images_${storeId}`;

async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function shrinkToJpeg(blob: Blob, maxSide = 700, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) { URL.revokeObjectURL(url); return reject(new Error('Sin canvas')); }
      // Fondo blanco: las fotos con transparencia (PNG) no quedan negras en JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((out) => (out ? resolve(out) : reject(new Error('No se pudo convertir la foto'))), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Foto inválida')); };
    img.src = url;
  });
}

export async function publishProductImages(
  storeId: string,
  products: { id: string; imageUrl?: string | null }[],
  onProgress?: (done: number, total: number) => void,
): Promise<Map<string, string>> {
  await claimStore(storeId);
  let cache: Record<string, { key: string; url: string }> = {};
  try { cache = JSON.parse(localStorage.getItem(imageCacheKey(storeId)) || '{}'); } catch { /* caché vacía */ }

  const result = new Map<string, string>();
  const pending: { id: string; src: string }[] = [];
  for (const p of products) {
    const src = p.imageUrl || '';
    if (!src) continue;
    // Fotos que ya están en internet (enlaces https de terceros) se usan tal cual
    if (/^https?:\/\//.test(src) && !src.includes('/api/')) { result.set(p.id, src); continue; }
    pending.push({ id: p.id, src });
  }

  let done = 0;
  onProgress?.(0, pending.length);
  const storage = getVentraStorage();
  const queue = [...pending];
  const worker = async () => {
    while (queue.length) {
      const { id, src } = queue.shift()!;
      try {
        const key = await fingerprint(src.length > 4000 ? src.slice(0, 2000) + src.length + src.slice(-2000) : src);
        if (cache[id]?.key === key) {
          result.set(id, cache[id].url);
        } else {
          const res = await fetch(src.startsWith('data:') ? src : resolveServerUrl(src) || src);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const original = await res.blob();
          // Foto sin fondo (WebP liviano, ver photoCutout): se sube tal cual para no perder la transparencia
          const asIs = original.type === 'image/webp' && original.size <= 150_000;
          const photo = asIs ? original : await shrinkToJpeg(original);
          const ref = storageRef(storage, `ventra_stores/${storeId}/products/${id}_${key}.${asIs ? 'webp' : 'jpg'}`);
          await uploadBytes(ref, photo, { contentType: asIs ? 'image/webp' : 'image/jpeg', cacheControl: 'public,max-age=31536000,immutable' });
          const url = await getDownloadURL(ref);
          cache[id] = { key, url };
          result.set(id, url);
        }
      } catch (err) {
        console.warn('[OnlineStore] No se pudo publicar la foto de', id, err);
      }
      done++;
      onProgress?.(done, pending.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  try { localStorage.setItem(imageCacheKey(storeId), JSON.stringify(cache)); } catch { /* sin espacio: se resube la próxima */ }
  return result;
}

// Sube (o reemplaza) el catálogo completo visible en la tienda online. Se usa
// batch writes para mantenerlo rápido incluso con cientos de productos.
/** Los más vendidos de los últimos 90 días (id → puesto). Si no se pueden leer, la tienda no muestra "Lo más pedido". */
async function bestSellerRanks(): Promise<Map<string, number>> {
  try {
    const { default: api } = await import('./api');
    const from = new Date(Date.now() - 90 * 86400000).toISOString();
    const { data } = await api.get('/sales/dashboard', { params: { from, top: 30 } });
    const top: { id: string }[] = data?.topProducts || [];
    return new Map(top.filter((t) => t?.id).map((t, i) => [String(t.id), i + 1]));
  } catch {
    return new Map();
  }
}

export async function syncCatalogToStore(storeId: string, products: OnlineProduct[]): Promise<void> {
  const ranks = await bestSellerRanks();
  // El precio mayorista no se publica en el catálogo (lo vería cualquiera): va aparte
  const tradePrices: Record<string, number> = {};
  for (const p of products) if (Number(p.tradePrice) > 0) tradePrices[p.productId] = Number(p.tradePrice);
  products = products.map(({ rank: _old, tradePrice: _tp, ...p }) => (ranks.has(p.productId) ? { ...p, rank: ranks.get(p.productId) } : p));
  await claimStore(storeId);
  const db = getDb();
  const productsRef = collection(db, 'ventra_stores', storeId, 'products');

  // Limpiar productos que ya no deben mostrarse
  const existingSnap = await getDocs(productsRef);
  const incomingIds = new Set(products.map(p => p.productId));
  const toDelete = existingSnap.docs.filter(d => !incomingIds.has(d.id));

  const chunks: any[][] = [];
  const allOps = [
    ...products.map(p => ({ type: 'set' as const, id: p.productId, data: p })),
    ...toDelete.map(d => ({ type: 'delete' as const, id: d.id })),
  ];
  for (let i = 0; i < allOps.length; i += 400) {
    chunks.push(allOps.slice(i, i + 400));
  }

  for (const chunk of chunks) {
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(productsRef, op.id);
      if (op.type === 'set') {
        batch.set(ref, { ...op.data, updatedAt: serverTimestamp() });
      } else {
        batch.delete(ref);
      }
    }
    await batch.commit();
  }
  await publishCatalogParts(storeId, products);
  await publishTradePrices(storeId, { prices: tradePrices }).catch((e) => console.warn('[OnlineStore] Precios mayoristas sin publicar', e));
}

// ─── Precios mayoristas en la tienda (venta a comercios) ──────────────
//
// El público ve el precio minorista. Los clientes con lista Mayorista entran con su link (?c=…):
// su documento (clients/{token}) dice priceList TRADE y trae priceKey, la clave del documento
// tradePrices/{priceKey} con los precios mayoristas. Ese documento se puede leer solo sabiendo la
// clave (las reglas no dejan listarlos), así que un consumidor final no ve los precios mayoristas.

/** La clave del documento de precios mayoristas (se crea la primera vez). Solo el dueño puede listarlos. */
async function tradeKeyOf(storeId: string): Promise<string> {
  const found = await getDocs(query(collection(getDb(), 'ventra_stores', storeId, 'tradePrices'), limit(1)));
  if (found.docs[0]) return found.docs[0].id;
  // La primera vez se crea vacío: así la clave que reciben los links no cambia al publicar
  const key = randomToken();
  await setDoc(doc(getDb(), 'ventra_stores', storeId, 'tradePrices', key), { prices: {}, combos: {}, updatedAt: serverTimestamp() });
  return key;
}

/**
 * Publica los precios mayoristas (los de los productos, los de los combos, o los dos) y deja al día
 * la lista de precios de cada cliente con link. Solo si la tienda tiene la venta a comercios.
 */
export async function publishTradePrices(storeId: string, data: { prices?: Record<string, number>; combos?: Record<string, number>; ratios?: Record<string, number> }): Promise<void> {
  const cfg = await loadStoreConfig(storeId);
  if (!cfg.wholesale?.enabled) return;
  const key = await tradeKeyOf(storeId);
  const fields = Object.keys(data);
  await setDoc(doc(getDb(), 'ventra_stores', storeId, 'tradePrices', key), { ...data, updatedAt: serverTimestamp() }, { mergeFields: [...fields, 'updatedAt'] });
  await syncClientPriceLists(storeId, key);
}

/** Lo que la tienda tiene que saber del precio de un cliente con link */
function priceListFields(client: any, key: string, own: Record<string, number> | null = null) {
  const trade = client?.priceList === 'TRADE';
  return {
    priceList: (trade ? 'TRADE' : 'RETAIL') as 'TRADE' | 'RETAIL',
    tradeDiscount: trade && Number(client?.tradeDiscountPercentage) > 0 ? Number(client.tradeDiscountPercentage) : null,
    priceKey: trade ? key : null,
    // Descuentos propios del cliente, resueltos por producto ({ productId: % }): la tienda y
    // order-check.js no conocen las categorías ni las marcas
    discounts: own,
  };
}

/** Los descuentos propios del cliente (por categoría, marca o producto) como { productId: % }, o null */
async function ownDiscountsOf(client: any, getProducts: () => Promise<any[]>): Promise<Record<string, number> | null> {
  const { parseClientDiscounts, clientPctFor } = await import('./clientDiscounts');
  if (!parseClientDiscounts(client?.discounts).length) return null;
  const out: Record<string, number> = {};
  for (const p of await getProducts()) {
    const pct = clientPctFor(p, client);
    if (pct > 0) out[String(p.id)] = pct;
  }
  return Object.keys(out).length ? out : null;
}

/** El catálogo de la caja (el que ya cargó), o el del servidor si todavía no hay */
function catalogLoader(): () => Promise<any[]> {
  let cache: any[] | null = null;
  return async () => {
    if (cache) return cache;
    const { usePOSStore } = await import('../stores/posStore');
    const local = usePOSStore.getState().products || [];
    if (local.length) return (cache = local);
    const { default: api } = await import('./api');
    const { data } = await api.get('/products', { silent: true } as any);
    return (cache = Array.isArray(data) ? data : data?.products || []);
  };
}

/** Si en Ventra un cliente pasó a Mayorista (o volvió a Minorista), su link lo sigue */
async function syncClientPriceLists(storeId: string, key: string): Promise<void> {
  const snap = await getDocs(collection(getDb(), 'ventra_stores', storeId, 'clients'));
  if (snap.empty) return;
  const { default: api } = await import('./api');
  const { data } = await api.get('/clients', { silent: true } as any);
  const byId = new Map(((Array.isArray(data) ? data : data?.clients) || []).map((c: any) => [String(c.id), c]));
  const batch = writeBatch(getDb());
  const products = catalogLoader();
  let n = 0;
  for (const d of snap.docs) {
    const c = byId.get(String((d.data() as any).clientId));
    if (!c) continue;
    const want = priceListFields(c, key, await ownDiscountsOf(c, products));
    const has = d.data() as any;
    if (has.priceList === want.priceList && (has.tradeDiscount ?? null) === want.tradeDiscount && (has.priceKey ?? null) === want.priceKey
      && JSON.stringify(has.discounts ?? null) === JSON.stringify(want.discounts)) continue;
    batch.update(d.ref, want);
    n++;
  }
  if (n) await batch.commit();
}

/** Al guardar un cliente en Ventra: si tiene link de la tienda, su lista de precios queda al día. Sin tienda o sin conexión no hace nada. */
export async function refreshClientPriceList(client: any): Promise<void> {
  const storeId = localStorage.getItem(STORE_ID_KEY);
  if (!storeId || !client?.id) return;
  await ensureVentraSession();
  const cfg = await loadStoreConfig(storeId);
  if (!cfg.wholesale?.enabled) return;
  const found = await getDocs(query(collection(getDb(), 'ventra_stores', storeId, 'clients'), where('clientId', '==', String(client.id)), limit(1)));
  if (!found.docs[0]) return;
  const key = client.priceList === 'TRADE' ? await tradeKeyOf(storeId) : '';
  await updateDoc(found.docs[0].ref, priceListFields(client, key, await ownDiscountsOf(client, catalogLoader())));
}

/** Los precios mayoristas publicados (null si todavía no hay) */
async function loadPublishedTradePrices(storeId: string): Promise<Record<string, number> | null> {
  const found = await getDocs(query(collection(getDb(), 'ventra_stores', storeId, 'tradePrices'), limit(1)));
  return found.docs[0] ? (((found.docs[0].data() as any).prices || {}) as Record<string, number>) : null;
}

/**
 * La tienda lee el catálogo de unos pocos documentos grandes (catalog/p0, p1...) en vez
 * de un documento por producto: una visita pasa de cientos de lecturas a 1-3.
 * Las partes y el aviso en la tienda (catalogParts) se escriben juntos, así nunca se
 * lee una mezcla de catálogo viejo y nuevo. Si no se puede, la tienda vuelve a leer
 * los productos sueltos (que se siguen publicando igual).
 */
const CATALOG_PART_BYTES = 600_000;

async function publishCatalogParts(storeId: string, products: OnlineProduct[]): Promise<void> {
  const db = getDb();
  const storeRef = doc(db, 'ventra_stores', storeId);
  const parts: OnlineProduct[][] = [];
  let current: OnlineProduct[] = [];
  let size = 0;
  for (const p of products) {
    const bytes = JSON.stringify(p).length + 50;
    if (current.length && size + bytes > CATALOG_PART_BYTES) { parts.push(current); current = []; size = 0; }
    current.push(p);
    size += bytes;
  }
  if (current.length || !parts.length) parts.push(current);

  try {
    const before = Number((await getDoc(storeRef)).data()?.catalogParts) || 0;
    const batch = writeBatch(db);
    parts.forEach((items, i) => batch.set(doc(storeRef, 'catalog', `p${i}`), { items }));
    for (let i = parts.length; i < before; i++) batch.delete(doc(storeRef, 'catalog', `p${i}`));
    batch.update(storeRef, { catalogParts: parts.length, catalogAt: serverTimestamp() });
    await batch.commit();
  } catch (err) {
    console.warn('[OnlineStore] No se pudo publicar el catálogo agrupado; la tienda lee los productos sueltos', err);
    await updateDoc(storeRef, { catalogParts: deleteField() }).catch(() => {});
  }
}

export interface StoreOrderItem {
  productId: string;
  name: string;
  price: number;
  qty: number;
  /** Aclaración del cliente ("sin aceitunas") */
  note?: string;
  /** Por bulto (venta a comercios): price es el del bulto y qty la cantidad de bultos */
  packSize?: number;
  /** Agregados elegidos (id "grupo:opción", desde 12/2026) */
  extras?: { id?: string; name: string; price: number }[];
  /** Pizza mitad y mitad: la otra mitad */
  half?: { productId: string; name?: string };
}

export type OrderStage = 'NEW' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';

export interface StoreOrder {
  id: string;
  items: StoreOrderItem[];
  total: number;
  customerName: string;
  customerPhone: string;
  customerNote?: string;
  /** Código corto que ve el cliente en WhatsApp (ej. "K7P2") */
  orderCode?: string;
  delivery?: 'PICKUP' | 'DELIVERY' | 'GODELIVERY' | 'TABLE' | 'REPARTO';
  /** Link personal del cliente de la distribuidora (ventra_stores/{id}/clients/{token}) */
  clientToken?: string;
  /** Ya se aceptó: el pedido de preventa que se armó con él (no se vuelve a cargar ni a cobrar) */
  preorderId?: string;
  /** Un equipo lo está pasando a Pedidos ahora (ver lockOrderForReview) */
  reviewing?: boolean;
  reviewAt?: any;
  /** Se cargó en la caja para cobrarlo como venta: ya no se puede pasar a Pedidos */
  chargedAt?: any;
  address?: string;
  paymentMethod?: string;
  deliveryCost?: number;
  /** Descuento de promos por cantidad (docena de empanadas) */
  discount?: number;
  /** Cupón que usó el cliente; valid lo marca la nube al validarlo (ver functions/coupons.js) */
  coupon?: { code: string; discount: number; type?: CouponType; valid?: boolean };
  /** El cupón no correspondía (vencido, agotado, descuento distinto): revisar antes de cobrar */
  couponProblem?: string;
  /** Algún renglón vino más barato que lo publicado (lo marca la nube, ver functions/order-check.js) */
  priceProblem?: string;
  status: 'PENDING' | 'SYNCED';
  /** Seguimiento del pedido en el local (sin valor = recién llegado) */
  stage?: OrderStage;
  stageAt?: any;
  syncedLocal?: boolean;
  createdAt?: any;
}

// ─── Cupones de descuento ───
// En ventra_stores/{id}/coupons/{CÓDIGO}, solo el dueño los ve: la tienda los valida con la función
// storeCouponCheck y la nube cuenta los usos al llegar cada pedido (firebase/functions/coupons.js).
export type CouponType = 'percent' | 'fixed' | 'shipping';

export interface StoreCoupon {
  code: string;
  type: CouponType;
  /** % o $ según el tipo (en envío gratis no se usa) */
  value: number;
  /** Compra mínima en productos (0 = sin mínimo) */
  minOrder?: number;
  /** Tope del descuento para los de % (0 = sin tope) */
  maxDiscount?: number;
  /** Cuántas veces se puede usar en total (0 = sin límite) */
  maxUses?: number;
  uses?: number;
  /** Una vez por cliente (por teléfono) */
  oncePerCustomer?: boolean;
  /** Días 'AAAA-MM-DD' de Argentina, inclusive */
  validFrom?: string;
  validUntil?: string;
  active: boolean;
  createdAt?: any;
  lastUsedAt?: any;
}

export const normCouponCode = (c: string) => c.toUpperCase().replace(/\s+/g, '').replace(/[^A-Z0-9_-]/g, '').slice(0, 20);

const couponsCol = (storeId: string) => collection(getDb(), 'ventra_stores', storeId, 'coupons');

export async function fetchCoupons(storeId: string): Promise<StoreCoupon[]> {
  await claimStore(storeId);
  const snap = await getDocs(couponsCol(storeId));
  return snap.docs.map((d) => ({ ...(d.data() as any), code: d.id }) as StoreCoupon)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.code.localeCompare(b.code));
}

/** La tienda muestra el campo del cupón solo si hay alguno activo (dato público, sin los códigos). */
async function syncCouponsFlag(storeId: string) {
  const snap = await getDocs(couponsCol(storeId));
  const any = snap.docs.some((d) => d.data().active !== false);
  await updateDoc(doc(getDb(), 'ventra_stores', storeId), { couponsEnabled: any });
}

/** Crea o actualiza un cupón. isNew: falla si ese código ya existe. */
export async function saveCoupon(storeId: string, c: StoreCoupon, isNew: boolean) {
  await claimStore(storeId);
  const code = normCouponCode(c.code);
  if (!/^[A-Z0-9_-]{3,20}$/.test(code)) throw new Error('El código va de 3 a 20 letras o números, sin espacios');
  const ref = doc(couponsCol(storeId), code);
  if (isNew && (await getDoc(ref)).exists()) throw new Error('Ya tenés un cupón con ese código');
  const { code: _c, uses: _u, createdAt: _ca, lastUsedAt: _l, ...rest } = c as any;
  await setDoc(ref, { ...rest, code, ...(isNew ? { uses: 0, createdAt: serverTimestamp() } : {}), updatedAt: serverTimestamp() }, { merge: true });
  await syncCouponsFlag(storeId);
}

export async function deleteCoupon(storeId: string, code: string) {
  await claimStore(storeId);
  await deleteDoc(doc(couponsCol(storeId), code));
  await syncCouponsFlag(storeId);
}

/** Pedidos de la tienda entre dos fechas (más nuevos primero), para las métricas. */
export async function fetchStoreOrders(storeId: string, from: Date, to: Date): Promise<StoreOrder[]> {
  await claimStore(storeId);
  const q = query(
    collection(getDb(), 'ventra_stores', storeId, 'orders'),
    where('createdAt', '>=', Timestamp.fromDate(from)),
    where('createdAt', '<', Timestamp.fromDate(to)),
    orderBy('createdAt', 'desc'),
    limit(3000),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }) as StoreOrder);
}

/** Costo actual de cada producto (id → costo), sin traer el resto de los datos. */
export async function fetchProductCosts(ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {};
  const { default: api } = await import('./api');
  const { data } = await api.post('/products/costs', { ids });
  return data || {};
}

// Escucha en tiempo real los pedidos de la tienda, más nuevos primero.
export function subscribeToStoreOrders(storeId: string, onChange: (orders: StoreOrder[]) => void): () => void {
  // Leer pedidos requiere ser el dueño: primero la sesión/reclamo, después el listener.
  let unsub: (() => void) | null = null;
  let cancelled = false;
  claimStore(storeId)
    .then(() => {
      if (cancelled) return;
      const q = query(collection(getDb(), 'ventra_stores', storeId, 'orders'), orderBy('createdAt', 'desc'), limit(50));
      unsub = onSnapshot(
        q,
        (snap) => {
          const orders = snap.docs.map(d => ({ id: d.id, ...d.data() })) as StoreOrder[];
          onChange(orders);
        },
        (err) => console.warn('[OnlineStore] Error escuchando pedidos:', err.message)
      );
    })
    .catch((err) => console.warn('[OnlineStore] No se pudo acceder a la tienda:', err.message));
  return () => {
    cancelled = true;
    unsub?.();
  };
}

/** Aviso desde el QR de una mesa: pide la cuenta (con cómo paga) o llama al mozo */
export interface TableCall { id: string; table: string; kind: 'BILL' | 'WAITER'; payMethod?: string; name?: string; createdAt?: any; done?: boolean }

/** Los avisos de las mesas sin atender de las últimas 3 horas, en vivo (solo restaurantes) */
export function subscribeToTableCalls(storeId: string, onChange: (calls: TableCall[]) => void): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  claimStore(storeId)
    .then(() => {
      if (cancelled) return;
      const q = query(collection(getDb(), 'ventra_stores', storeId, 'table_calls'), orderBy('createdAt', 'desc'), limit(40));
      unsub = onSnapshot(q, (snap) => {
        const since = Date.now() - 3 * 3600_000;
        // Recién creado todavía sin hora del servidor: cuenta como de ahora
        onChange((snap.docs.map((d) => ({ id: d.id, ...d.data() })) as TableCall[]).filter((c) => !c.done && (c.createdAt?.toMillis ? c.createdAt.toMillis() : Date.now()) > since));
      }, (err) => console.warn('[OnlineStore] Error escuchando avisos de mesas:', err.message));
    })
    .catch(() => undefined);
  return () => { cancelled = true; unsub?.(); };
}

/** Aviso de mesa atendido: sale del Salón en todos los equipos */
export async function closeTableCall(storeId: string, id: string): Promise<void> {
  await ensureVentraSession();
  await updateDoc(doc(getDb(), 'ventra_stores', storeId, 'table_calls', id), { done: true, doneAt: serverTimestamp() });
}

/** Opinión de una mesa (la deja el cliente desde el QR después de pedir la cuenta) */
export interface TableFeedback { id: string; table: string; stars: number; comment?: string; name?: string; createdAt?: any }

/** Las opiniones de las mesas de los últimos días, más nuevas primero */
export async function loadTableFeedback(storeId: string, days = 30): Promise<TableFeedback[]> {
  await claimStore(storeId);
  const since = Timestamp.fromMillis(Date.now() - days * 86400_000);
  const q = query(collection(getDb(), 'ventra_stores', storeId, 'table_feedback'), where('createdAt', '>=', since), orderBy('createdAt', 'desc'), limit(300));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })) as TableFeedback[];
}

/**
 * Toma un pedido para pasarlo a presupuesto. Como la tienda es de la cuenta, varios
 * equipos pueden estar escuchando: la transacción asegura que lo tome uno solo.
 * Devuelve false si otro equipo ya lo tomó.
 */
export async function claimOrder(storeId: string, orderId: string): Promise<boolean> {
  await ensureVentraSession();
  const ref = doc(getDb(), 'ventra_stores', storeId, 'orders', orderId);
  return runTransaction(getDb(), async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists() || snap.data().syncedLocal) return false;
    tx.update(ref, { syncedLocal: true, syncedLocalAt: serverTimestamp() });
    return true;
  });
}

/** Si no se pudo crear el presupuesto, el pedido vuelve a quedar pendiente. */
export async function releaseOrder(storeId: string, orderId: string): Promise<void> {
  await updateDoc(doc(getDb(), 'ventra_stores', storeId, 'orders', orderId), { syncedLocal: false });
}

export async function markOrderSyncedLocally(storeId: string, orderId: string): Promise<void> {
  await ensureVentraSession();
  const db = getDb();
  await updateDoc(doc(db, 'ventra_stores', storeId, 'orders', orderId), {
    syncedLocal: true,
    syncedLocalAt: serverTimestamp(),
  });
}

// Comprime una imagen a un data URL liviano (JPEG), manteniendo proporción.
export function compressImageFile(file: File, maxWidth: number, maxHeight: number, quality = 0.6): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.onload = (event) => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo procesar la imagen'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height *= maxWidth / width;
          width = maxWidth;
        }
        if (height > maxHeight) {
          width *= maxHeight / height;
          height = maxHeight;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo generar el canvas'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Publica en la tienda los productos marcados "mostrar en la tienda" (con sus
 * fotos subidas a la nube). Es lo mismo que "Sincronizar" en la PC, usado desde el celular.
 */
/** Todos los productos del POS, en tandas (con miles de productos un solo pedido quedaba corto). */
export async function fetchAllProducts(): Promise<any[]> {
  const { default: api } = await import('./api');
  const PAGE = 2000;
  const all: any[] = [];
  const seen = new Set<string>();
  for (let skip = 0; ; skip += PAGE) {
    const { data } = await api.get('/products', { params: { skip, take: PAGE } });
    const page = (data?.products || data || []) as any[];
    for (const p of page) if (!seen.has(p.id)) { seen.add(p.id); all.push(p); }
    if (page.length < PAGE) break;
  }
  return all;
}

/** Los productos de la tienda como se publicarían, sin fotos (solo si tienen): liviano para el celular. */
export async function fetchOnlineSummary(): Promise<OnlineProduct[]> {
  const { default: api } = await import('./api');
  const { data } = await api.get('/products/online-summary');
  return ((data || []) as any[]).map((p) => toOnlineProduct(p, p.hasImage ? 'x' : ''));
}

/**
 * Cuántos productos tienen cambios sin publicar (marcados, quitados o con precio/stock/foto distintos).
 * -1: hay productos pero la tienda todavía no tiene el catálogo agrupado (no se sabe cuántos).
 */
export async function countPendingCatalog(storeId: string, config: StoreConfig): Promise<number> {
  const [local, published] = await Promise.all([fetchOnlineSummary(), loadPublishedCatalog(storeId, config.catalogParts)]);
  const d = diffCatalog(local, published, !!config.alwaysInStock || config.rubro === 'GASTRONOMIA');
  if (d.unknown) return local.length ? -1 : 0;
  // Venta a comercios: un precio mayorista que cambió también hay que publicarlo
  if (config.wholesale?.enabled) {
    const trade = await loadPublishedTradePrices(storeId).catch(() => undefined);
    if (trade !== undefined) {
      for (const p of local) {
        if (d.added.has(p.productId)) continue;
        if (Math.abs((Number(p.tradePrice) || 0) - (Number(trade?.[p.productId]) || 0)) >= 0.01) d.changed.add(p.productId);
      }
    }
  }
  return d.added.size + d.removed.size + d.changed.size;
}

/** Lo que hoy ve el público. null si la tienda todavía no publicó el catálogo agrupado. */
export async function loadPublishedCatalog(storeId: string, parts?: number): Promise<OnlineProduct[] | null> {
  if (!parts) return null;
  const snaps = await Promise.all(Array.from({ length: parts }, (_, i) => getDoc(doc(getDb(), 'ventra_stores', storeId, 'catalog', `p${i}`))));
  if (snaps.some((s) => !s.exists())) return null;
  return snaps.flatMap((s) => ((s.data() as any).items || []) as OnlineProduct[]);
}

export type CatalogDiff = { added: Set<string>; removed: Set<string>; changed: Set<string>; unknown: boolean };

/**
 * Qué cambió en los productos respecto de lo publicado: marcados nuevos, quitados y con
 * precio, nombre, categoría, foto o stock distintos. Las fotos se comparan por "tiene o no"
 * (la publicada es un enlace de la nube y la local una foto embebida).
 */
export function diffCatalog(local: OnlineProduct[], published: OnlineProduct[] | null, ignoreStock: boolean): CatalogDiff {
  const diff: CatalogDiff = { added: new Set(), removed: new Set(), changed: new Set(), unknown: published === null };
  if (published === null) {
    local.forEach((p) => diff.added.add(p.productId));
    return diff;
  }
  const sig = (p: OnlineProduct) => [p.name, Number(p.price) || 0, p.category || '', p.parentCategory || '', p.brand || '', p.unit || '',
    p.description || '', ignoreStock ? '' : !!p.inStock, !!p.imageUrl, p.variantGroupId || '', p.variantLabel || '', p.variantAttrs ? JSON.stringify(p.variantAttrs) : '',
    p.pack ? `${p.pack.size}x${p.pack.price}` : '', p.wholesale ? `${p.wholesale.minQty}@${p.wholesale.price}` : ''].join('|');
  const pub = new Map(published.map((p) => [p.productId, sig(p)]));
  const localIds = new Set<string>();
  for (const p of local) {
    localIds.add(p.productId);
    const before = pub.get(p.productId);
    if (before === undefined) diff.added.add(p.productId);
    else if (before !== sig(p)) diff.changed.add(p.productId);
  }
  published.forEach((p) => { if (!localIds.has(p.productId)) diff.removed.add(p.productId); });
  return diff;
}

export async function publishOnlineCatalog(storeId: string, onProgress?: (done: number, total: number) => void): Promise<number> {
  const all = await fetchAllProducts();
  let online = all.filter((p) => p.showOnline);
  // Igual que "Sincronizar" en la PC: si todavía no se marcó ninguno, se publica todo el inventario
  if (online.length === 0 && all.length > 0) {
    const { default: api } = await import('./api');
    await api.post('/products/bulk-set-show-online', { showOnline: true });
    online = all;
  }
  const images = await publishProductImages(storeId, online, onProgress);
  await syncCatalogToStore(storeId, online.map((p) => toOnlineProduct(p, images.get(p.id) || '')));
  await publishOnlinePromos(storeId, new Set(online.map((p) => String(p.id)))).catch((e) => console.warn('[OnlineStore] Promos sin publicar', e));
  refreshWholesaleStock(0);
  return online.length;
}

/** Cambia el estado de un pedido (Nuevo → Preparando → Listo → Entregado, o Cancelado). */
export async function updateOrderStage(storeId: string, orderId: string, stage: OrderStage): Promise<void> {
  await ensureVentraSession();
  await updateDoc(doc(getDb(), 'ventra_stores', storeId, 'orders', orderId), { stage, stageAt: serverTimestamp() });
}

// ─── Venta a comercios: link personal de cada cliente ──────────────

/** Lo que la tienda sabe de un cliente con link (ventra_stores/{id}/clients/{token}) */
export interface WholesaleClientDoc {
  clientId: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  locality?: string | null;
  /** Su último pedido, para "Repetir último pedido" en la tienda (cantidades en unidades) */
  lastItems?: { productId: string; qty: number; packSize?: number | null }[];
  active: boolean;
  /** Lista de precios del cliente: con TRADE la tienda le muestra los precios mayoristas */
  priceList?: 'RETAIL' | 'TRADE';
  /** % de descuento mayorista para los productos sin precio mayorista propio */
  tradeDiscount?: number | null;
  /** Descuentos propios del cliente por producto: { productId: % } */
  discounts?: Record<string, number> | null;
  /** Clave de tradePrices/{priceKey} (solo para mayoristas) */
  priceKey?: string | null;
}

function randomToken() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const b = new Uint32Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => a[x % a.length]).join('');
}

/** El último pedido de cada cliente, como lo guarda la tienda */
async function lastItemsOf(clientId: string) {
  try {
    const { default: api } = await import('./api');
    const { data } = await api.get('/preorders/last-by-client', { silent: true } as any);
    return ((data?.[clientId]?.items || []) as any[]).slice(0, 60).map((i) => ({ productId: String(i.productId), qty: Number(i.quantity) || 0, packSize: Number(i.packSize) > 1 ? Number(i.packSize) : null }));
  } catch {
    return [];
  }
}

/**
 * Link de pedidos del cliente: usa el que ya tiene (o crea uno) y le deja al día sus datos y su
 * último pedido. Errores: WHOLESALE_OFF (la venta a comercios está apagada), STORE_OFF (la tienda
 * no está publicada).
 */
export async function clientOrderLink(client: { id: string; name: string; phone?: string | null; address?: string | null; locality?: string | null; priceList?: string | null; tradeDiscountPercentage?: number | null }): Promise<string> {
  await ensureVentraSession();
  const storeId = await resolveStoreId();
  const cfg = await loadStoreConfig(storeId);
  if (!cfg.wholesale?.enabled) throw new Error('WHOLESALE_OFF');
  if (!cfg.subdomain || !cfg.isPublished) throw new Error('STORE_OFF');
  await claimStore(storeId);
  const col = collection(getDb(), 'ventra_stores', storeId, 'clients');
  const found = await getDocs(query(col, where('clientId', '==', String(client.id)), limit(1)));
  const token = found.docs[0]?.id || randomToken();
  const trade = (client as any).priceList === 'TRADE';
  const data: WholesaleClientDoc & { updatedAt: any } = {
    clientId: String(client.id), name: client.name, phone: client.phone || null, address: client.address || null,
    locality: client.locality || null, lastItems: await lastItemsOf(String(client.id)), active: true, updatedAt: serverTimestamp(),
    ...priceListFields(client, trade ? await tradeKeyOf(storeId) : '', await ownDiscountsOf(client, catalogLoader())),
  };
  await setDoc(doc(col, token), data, { merge: true });
  const url = publicStoreUrl(cfg.subdomain);
  return `${url}${url.includes('?') ? '&' : '?'}c=${token}`;
}

/** El cliente de un pedido hecho con link personal (null si el link ya no existe) */
export async function wholesaleClientOf(storeId: string, token: string): Promise<WholesaleClientDoc | null> {
  await ensureVentraSession();
  const snap = await getDoc(doc(getDb(), 'ventra_stores', storeId, 'clients', token));
  return snap.exists() ? (snap.data() as WholesaleClientDoc) : null;
}

/** Después de aceptar un pedido: el último pedido del cliente queda listo para repetirlo */
export async function refreshWholesaleClient(storeId: string, clientId: string) {
  const col = collection(getDb(), 'ventra_stores', storeId, 'clients');
  const found = await getDocs(query(col, where('clientId', '==', clientId), limit(1)));
  if (!found.docs[0]) return;
  await updateDoc(found.docs[0].ref, { lastItems: await lastItemsOf(clientId), updatedAt: serverTimestamp() });
}

// Un pedido de la tienda termina en UN solo lado: en Pedidos (preventa: el stock sale cuando sale
// el reparto) o cobrado en la caja (sale al cobrar). Varios equipos ven los mismos pedidos, así que
// la nube decide con una transacción quién lo toma. Si el equipo que lo estaba aceptando se apaga a
// mitad de camino, a los 2 minutos se puede volver a aceptar (el pedido de preventa usa el mismo id,
// así que no se duplica).
const REVIEW_LOCK_MS = 2 * 60000;
const tsMs = (v: any) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : 0);

/** Se puede pasar a Pedidos (o rechazar): no se aceptó, no se cargó en la caja ni está terminado */
export function canAcceptOrder(o: Partial<StoreOrder>, now = Date.now()) {
  if (o.preorderId || o.chargedAt || o.stage === 'CANCELLED' || o.stage === 'DELIVERED') return false;
  return !o.reviewing || now - tsMs(o.reviewAt) > REVIEW_LOCK_MS;
}

/** Otro equipo lo está pasando a Pedidos en este momento */
export const reviewInProgress = (o: Partial<StoreOrder>, now = Date.now()) => !!o.reviewing && !o.preorderId && now - tsMs(o.reviewAt) <= REVIEW_LOCK_MS;

/** Toma el pedido para aceptarlo o rechazarlo. Devuelve el pedido como está en la nube, o null si ya lo tomó otro. */
export async function lockOrderForReview(storeId: string, orderId: string): Promise<StoreOrder | null> {
  await ensureVentraSession();
  const ref = doc(getDb(), 'ventra_stores', storeId, 'orders', orderId);
  return runTransaction(getDb(), async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists() || !canAcceptOrder(snap.data() as StoreOrder)) return null;
    tx.update(ref, { reviewing: true, reviewAt: serverTimestamp() });
    return { id: snap.id, ...(snap.data() as any) } as StoreOrder;
  });
}

/** Cierra lo que empezó lockOrderForReview: aceptado (pasó a Pedidos), rechazado o falló (se suelta) */
export async function finishOrderReview(storeId: string, orderId: string, result: { preorderId: string } | { rejected: true } | { failed: true }) {
  await ensureVentraSession();
  const ref = doc(getDb(), 'ventra_stores', storeId, 'orders', orderId);
  if ('failed' in result) return updateDoc(ref, { reviewing: false });
  return updateDoc(ref, 'preorderId' in result
    ? { preorderId: result.preorderId, reviewing: false, stage: 'PREPARING', syncedLocal: true, stageAt: serverTimestamp() }
    : { reviewing: false, stage: 'CANCELLED', syncedLocal: true, stageAt: serverTimestamp() });
}

/** Antes de cargarlo en la caja: false si ya está en Pedidos o lo está aceptando otro equipo */
export async function lockOrderForCharge(storeId: string, orderId: string): Promise<boolean> {
  await ensureVentraSession();
  const ref = doc(getDb(), 'ventra_stores', storeId, 'orders', orderId);
  return runTransaction(getDb(), async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return false;
    const o = snap.data() as StoreOrder;
    if (o.preorderId || (o.reviewing && Date.now() - tsMs(o.reviewAt) <= REVIEW_LOCK_MS)) return false;
    tx.update(ref, { chargedAt: serverTimestamp(), ...(!o.stage || o.stage === 'NEW' ? { stage: 'PREPARING', stageAt: serverTimestamp() } : {}) });
    return true;
  });
}

/** Restaurantes: un plato agotado se ve en la tienda pero no se puede pedir (pausedIds, como "hoy no hay") */
export async function setStorePaused(storeId: string, productIds: string[], paused: boolean): Promise<void> {
  if (!productIds.length) return;
  await ensureVentraSession();
  await updateDoc(doc(getDb(), 'ventra_stores', storeId), { pausedIds: paused ? arrayUnion(...productIds) : arrayRemove(...productIds) });
}

/** Devuelve a "nuevo" un pedido que se tomó con lockOrderForCharge y no se pudo pasar: que se vea de nuevo para aceptarlo */
export async function releaseOrderLock(storeId: string, orderId: string): Promise<void> {
  await ensureVentraSession();
  const ref = doc(getDb(), 'ventra_stores', storeId, 'orders', orderId);
  await runTransaction(getDb(), async (tx) => {
    const snap = await tx.get(ref);
    const o = snap.data() as StoreOrder | undefined;
    if (!o || o.stage === 'DELIVERED' || o.stage === 'CANCELLED') return;
    tx.update(ref, { chargedAt: deleteField(), stage: 'NEW', stageAt: serverTimestamp() });
  });
}

/** Pasa los días de reparto a la tienda, solo si la venta a comercios está activa. Sin conexión no hace nada. */
export async function syncWholesaleRouteDays(routeDays: Record<string, number[]>): Promise<void> {
  const storeId = localStorage.getItem(STORE_ID_KEY);
  if (!storeId) return;
  try {
    await ensureVentraSession();
    const ref = doc(getDb(), 'ventra_stores', storeId);
    const snap = await getDoc(ref);
    if (!snap.exists() || !(snap.data() as any)?.wholesale?.enabled) return;
    await updateDoc(ref, { 'wholesale.routeDays': routeDays, updatedAt: serverTimestamp() });
  } catch (err) {
    console.warn('[OnlineStore] No se pudieron pasar los días de reparto a la tienda', err);
  }
}

// ─── Venta a comercios: stock libre en la tienda ───────────────────
// La tienda le muestra a cada comercio lo que de verdad se puede pedir: el stock menos lo que ya
// está en otros pedidos sin salir (comprometido). Va en un documento aparte (stock/free) para no
// republicar el catálogo con cada pedido; se actualiza solo al aceptar, guardar o cancelar pedidos,
// al rendir un reparto y cada pocos minutos (compras y ventas del mostrador). Arriba de 999 no se
// informa el número exacto: alcanza para pedir y no muestra cuánto hay en el depósito.
const FREE_CAP = 999;
let freeLast = '';
let freeTimer: ReturnType<typeof setTimeout> | null = null;
let freeRunning: Promise<void> | null = null;

async function publishFreeStock(): Promise<void> {
  const storeId = localStorage.getItem(STORE_ID_KEY);
  if (!storeId) return;
  await ensureVentraSession();
  const cfg = await loadStoreConfig(storeId);
  if (!cfg.wholesale?.enabled || !cfg.isPublished || cfg.alwaysInStock) return;
  const { default: api } = await import('./api');
  const [{ data: cat }, { data: committed }] = await Promise.all([
    api.get('/products/pos-catalog', { silent: true } as any),
    api.get('/preorders/committed', { silent: true } as any),
  ]);
  const units: Record<string, number> = {};
  for (const p of ((cat?.products || []) as any[]).slice(0, 12000)) {
    if (p.unlimitedStock) continue;
    const free = (Number(p.stock) || 0) - (Number(committed?.[p.id]) || 0);
    units[p.id] = Math.min(FREE_CAP, Math.max(0, Math.round(free * 1000) / 1000));
  }
  const key = storeId + JSON.stringify(units);
  if (key === freeLast) return;
  await setDoc(doc(getDb(), 'ventra_stores', storeId, 'stock', 'free'), { units, updatedAt: serverTimestamp() });
  freeLast = key;
}

/**
 * Al activar la venta a comercios: la tienda y sus pedidos vuelven al menú si en la bienvenida no se
 * eligió "Vender por internet" (ver INTENT_PATHS en businessStore), y la pantalla de Pedidos lo sabe.
 */
export function wholesaleTurnedOn(enabled: boolean) {
  import('./onlineStoreOrders').then((m) => m.useOnlineOrders.setState({ wholesale: enabled })).catch(() => {});
  if (!enabled) return;
  import('../stores/businessStore').then(({ useBusinessStore }) => {
    const { intents, setIntents } = useBusinessStore.getState();
    if (intents && !intents.includes('online')) setIntents([...intents, 'online']);
  }).catch(() => {});
}

/** Pide actualizar el stock libre de la tienda (se juntan los pedidos de unos segundos). Nunca falla. */
export function refreshWholesaleStock(delayMs = 2500) {
  if (freeTimer) clearTimeout(freeTimer);
  freeTimer = setTimeout(() => {
    freeTimer = null;
    const run = () => publishFreeStock().catch((err) => console.warn('[OnlineStore] No se pudo actualizar el stock libre', err?.message || err));
    freeRunning = (freeRunning || Promise.resolve()).then(run).finally(() => { freeRunning = null; });
  }, delayMs);
}
