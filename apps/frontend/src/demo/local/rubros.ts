/**
 * DEMO EN EL NAVEGADOR: productos de ejemplo de cada rubro (copia de
 * apps/backend/src/modules/system/demo-rubros.ts, que usa la demo con servidor).
 * Al elegir rubros, los del kiosco de ejemplo y los de otros rubros se apagan (no se borran:
 * las ventas los siguen nombrando) y aparecen los del rubro. Lo que cargó el visitante no se toca.
 */
import type { DemoDb, Row } from './db';
import { KIOSK_BARCODES } from './db';

export const DEMO_PROFILES = ['KIOSKO', 'CARNICERIA', 'FIAMBRERIA', 'VERDULERIA', 'FERRETERIA', 'INDUMENTARIA', 'GASTRONOMIA', 'MULTIRUBRO', 'DISTRIBUIDORA', 'IMPRENTA', 'NUTRICION'] as const;
export type DemoProfile = typeof DEMO_PROFILES[number];

interface Item {
  name: string;
  price: number;
  category: string;
  stock?: number;
  unit?: 'UNIT' | 'KG' | 'MT' | 'L';
  pieceSize?: number;
  unitsPerPack?: number;
  packPrice?: number;
  tradePrice?: number;
  unlimited?: boolean;
  /** Variantes: nombre del modelo y atributos de esta variante */
  baseName?: string;
  attrs?: Record<string, string>;
  /** Carnicería, fiambrería y verdulería: código de la balanza (PLU). Va como código del producto */
  plu?: number;
}

const CATEGORY_COLORS: Record<string, string> = {
  'Tornillería': '#64748b', Electricidad: '#f59e0b', 'Pinturería': '#3b82f6', Herramientas: '#ef4444', Sanitarios: '#06b6d4',
  Remeras: '#ec4899', Pantalones: '#6366f1', Buzos: '#8b5cf6', Accesorios: '#14b8a6',
  Pizzas: '#ef4444', Empanadas: '#f59e0b', Bebidas: '#0ea5e9', Postres: '#ec4899',
  Bazar: '#8b5cf6', Ropa: '#ec4899', 'Por medida': '#64748b', 'Librería': '#10b981',
  Golosinas: '#f59e0b', 'Almacén': '#10b981', Limpieza: '#06b6d4',
  Impresiones: '#3b82f6', 'Gráfica': '#8b5cf6', 'Gran formato': '#f97316', 'Sellos y regalos': '#ec4899',
  Vacuno: '#b91c1c', Cerdo: '#f472b6', Pollo: '#f59e0b', 'Achuras y embutidos': '#7c2d12', Elaborados: '#ea580c',
  Fiambres: '#e11d48', Quesos: '#eab308', Salames: '#9f1239', Fiambrería: '#e11d48',
  Verduras: '#16a34a', Frutas: '#f97316', 'Por unidad': '#65a30d', 'Huevos y almacén': '#ca8a04',
};

/** Todas las combinaciones de los ejes (talle × color, tamaño…) como variantes de un modelo. */
function variants(baseName: string, category: string, axes: Record<string, string[]>, price: (a: Record<string, string>) => number, extra: Partial<Item> = {}): Item[] {
  let combos: Record<string, string>[] = [{}];
  for (const [axis, values] of Object.entries(axes)) combos = combos.flatMap((c) => values.map((v) => ({ ...c, [axis]: v })));
  return combos.map((attrs) => ({ name: `${baseName} ${Object.values(attrs).join(' ')}`, price: price(attrs), category, baseName, attrs, ...extra }));
}

const bulto = (unitsPerPack: number, packPrice: number): Partial<Item> => ({ unitsPerPack, packPrice, stock: unitsPerPack * 40 });

/** Por kilo, con su código de balanza */
const kilo = (plu: number, name: string, price: number, category: string, stock = 15): Item => ({ name, price, category, unit: 'KG', stock, plu });

const CATALOGS: Record<Exclude<DemoProfile, 'KIOSKO'>, Item[]> = {
  CARNICERIA: [
    kilo(10, 'ASADO', 15900, 'Vacuno', 30), kilo(11, 'VACÍO', 17900, 'Vacuno', 20), kilo(12, 'MATAMBRE', 16900, 'Vacuno', 10),
    kilo(13, 'NALGA', 18900, 'Vacuno'), kilo(14, 'CUADRADA', 17500, 'Vacuno'), kilo(15, 'PECETO', 19900, 'Vacuno', 8),
    kilo(16, 'BIFE DE CHORIZO', 21900, 'Vacuno', 12), kilo(17, 'COLITA DE CUADRIL', 19500, 'Vacuno', 8), kilo(18, 'PALETA', 14900, 'Vacuno'),
    kilo(19, 'CARNE PICADA ESPECIAL', 12900, 'Vacuno', 25), kilo(20, 'OSOBUCO', 8900, 'Vacuno'),
    kilo(30, 'BONDIOLA', 11900, 'Cerdo', 10), kilo(31, 'PECHITO DE CERDO', 9900, 'Cerdo', 10), kilo(32, 'CARRÉ DE CERDO', 10900, 'Cerdo', 10),
    kilo(40, 'POLLO ENTERO', 4900, 'Pollo', 30), kilo(41, 'PATA Y MUSLO', 5900, 'Pollo', 20), kilo(42, 'PECHUGA', 8900, 'Pollo', 15),
    kilo(50, 'CHORIZO PURO CERDO', 9500, 'Achuras y embutidos', 12), kilo(51, 'MORCILLA', 7500, 'Achuras y embutidos', 8), kilo(52, 'MOLLEJAS', 22900, 'Achuras y embutidos', 4),
    kilo(60, 'MILANESA DE NALGA', 16900, 'Elaborados', 10), kilo(61, 'MILANESA DE POLLO', 10900, 'Elaborados', 10), kilo(62, 'HAMBURGUESA CASERA', 11900, 'Elaborados', 8),
    { name: 'CARBÓN 4KG', price: 6500, category: 'Elaborados', stock: 20 },
  ],
  FIAMBRERIA: [
    kilo(110, 'JAMÓN COCIDO NATURAL', 18900, 'Fiambres', 8), kilo(111, 'JAMÓN CRUDO', 39900, 'Fiambres', 4), kilo(112, 'PALETA COCIDA', 12900, 'Fiambres', 8),
    kilo(113, 'MORTADELA', 9900, 'Fiambres', 6), kilo(114, 'LOMITO AHUMADO', 34900, 'Fiambres', 3), kilo(115, 'PANCETA AHUMADA', 22900, 'Fiambres', 4),
    kilo(120, 'QUESO DE MÁQUINA', 15900, 'Quesos', 10), kilo(121, 'QUESO CREMOSO', 11900, 'Quesos', 12), kilo(122, 'QUESO TYBO', 14900, 'Quesos', 8),
    kilo(123, 'QUESO SARDO', 21900, 'Quesos', 5), kilo(124, 'QUESO AZUL', 24900, 'Quesos', 3), kilo(125, 'MUZZARELLA', 10900, 'Quesos', 15),
    kilo(130, 'SALAME MILÁN', 24900, 'Salames', 5), kilo(131, 'SALAMÍN PICADO FINO', 26900, 'Salames', 4), kilo(132, 'LONGANIZA', 21900, 'Salames', 4),
    { name: 'ACEITUNAS VERDES 200G', price: 3200, category: 'Fiambrería', stock: 20 },
    { name: 'PAN DE MIGA X8', price: 4500, category: 'Fiambrería', stock: 15 },
  ],
  VERDULERIA: [
    kilo(10, 'PAPA', 1200, 'Verduras', 80), kilo(11, 'PAPA NEGRA', 1500, 'Verduras', 30), kilo(12, 'CEBOLLA', 1100, 'Verduras', 60),
    kilo(13, 'TOMATE REDONDO', 2900, 'Verduras', 25), kilo(14, 'TOMATE PERITA', 2500, 'Verduras', 20), kilo(15, 'ZANAHORIA', 1300, 'Verduras', 30),
    kilo(16, 'ZAPALLO ANCO', 1500, 'Verduras', 25), kilo(17, 'ZAPALLITO REDONDO', 2200, 'Verduras', 12), kilo(18, 'BATATA', 1600, 'Verduras', 30),
    kilo(19, 'MORRÓN ROJO', 5900, 'Verduras', 8), kilo(20, 'BERENJENA', 2400, 'Verduras', 10), kilo(21, 'AJO', 7900, 'Verduras', 4),
    kilo(30, 'BANANA', 2200, 'Frutas', 40), kilo(31, 'MANZANA ROJA', 2600, 'Frutas', 35), kilo(32, 'MANZANA VERDE', 2800, 'Frutas', 20),
    kilo(33, 'NARANJA DE JUGO', 1400, 'Frutas', 50), kilo(34, 'MANDARINA', 1900, 'Frutas', 30), kilo(35, 'LIMÓN', 1800, 'Frutas', 15),
    kilo(36, 'PERA', 2700, 'Frutas', 20), kilo(37, 'FRUTILLA', 6900, 'Frutas', 6), kilo(38, 'PALTA', 8900, 'Frutas', 5),
    { name: 'LECHUGA', price: 1500, category: 'Por unidad', stock: 25, plu: 50 },
    { name: 'ACELGA (ATADO)', price: 1200, category: 'Por unidad', stock: 15, plu: 51 },
    { name: 'PEREJIL (ATADO)', price: 800, category: 'Por unidad', stock: 20, plu: 52 },
    { name: 'VERDEO (ATADO)', price: 900, category: 'Por unidad', stock: 15, plu: 53 },
    { name: 'ANANÁ', price: 4500, category: 'Por unidad', stock: 8, plu: 54 },
    { name: 'HUEVOS (MAPLE X30)', price: 8900, category: 'Huevos y almacén', stock: 12, plu: 60 },
    { name: 'HUEVOS (DOCENA)', price: 3600, category: 'Huevos y almacén', stock: 20, plu: 61 },
    { name: 'BOLSA DE CARBÓN 4KG', price: 6500, category: 'Huevos y almacén', stock: 10 },
  ],
  FERRETERIA: [
    { name: 'TORNILLO AUTOPERFORANTE 8X1"', price: 45, category: 'Tornillería', stock: 800, tradePrice: 40 },
    { name: 'TARUGO FISCHER 8MM', price: 30, category: 'Tornillería', stock: 1200, tradePrice: 26 },
    { name: 'ARANDELA PLANA 1/4"', price: 20, category: 'Tornillería', stock: 600 },
    { name: 'CLAVO PUNTA PARÍS 2" (KG)', price: 4200, category: 'Tornillería', unit: 'KG', stock: 25, pieceSize: 25 },
    { name: 'CABLE UNIPOLAR 2,5MM (METRO)', price: 980, category: 'Electricidad', unit: 'MT', stock: 300, pieceSize: 100, tradePrice: 880 },
    { name: 'LÁMPARA LED 12W', price: 2900, category: 'Electricidad', stock: 40 },
    { name: 'CINTA AISLADORA', price: 1500, category: 'Electricidad', stock: 50 },
    { name: 'TOMACORRIENTE DOBLE', price: 3800, category: 'Electricidad', stock: 20 },
    { name: 'LÁTEX INTERIOR BLANCO 4L', price: 28500, category: 'Pinturería', stock: 12, tradePrice: 25600 },
    { name: 'RODILLO LANA 22CM', price: 7400, category: 'Pinturería', stock: 15 },
    { name: 'PINCEL N° 20', price: 3200, category: 'Pinturería', stock: 18 },
    { name: 'LIJA AL AGUA N° 220', price: 900, category: 'Pinturería', stock: 60 },
    { name: 'MARTILLO CARPINTERO 16OZ', price: 14500, category: 'Herramientas', stock: 6 },
    { name: 'DESTORNILLADOR PHILLIPS 3/16', price: 5200, category: 'Herramientas', stock: 10 },
    { name: 'CINTA MÉTRICA 5M', price: 8900, category: 'Herramientas', stock: 8 },
    { name: 'CAÑO PVC 110MM (METRO)', price: 6800, category: 'Sanitarios', unit: 'MT', stock: 48, pieceSize: 4 },
    { name: 'CINTA DE TEFLÓN', price: 700, category: 'Sanitarios', stock: 80 },
  ],
  INDUMENTARIA: [
    ...variants('REMERA BÁSICA', 'Remeras', { talle: ['S', 'M', 'L'], color: ['Negro', 'Blanco'] }, () => 14900, { stock: 6 }),
    ...variants('JEAN RECTO', 'Pantalones', { talle: ['38', '40', '42', '44'] }, () => 45900, { stock: 4 }),
    ...variants('BUZO CANGURO', 'Buzos', { talle: ['S', 'M', 'L'], color: ['Gris', 'Azul'] }, () => 32900, { stock: 3 }),
    { name: 'GORRA', price: 12500, category: 'Accesorios', stock: 10 },
    { name: 'MEDIAS X3', price: 6900, category: 'Accesorios', stock: 20 },
    { name: 'CINTURÓN DE CUERO', price: 18900, category: 'Accesorios', stock: 7 },
  ],
  GASTRONOMIA: [
    ...variants('PIZZA MUZZARELLA', 'Pizzas', { 'tamaño': ['Chica', 'Grande'] }, (a) => (a['tamaño'] === 'Grande' ? 14500 : 10500), { unlimited: true }),
    ...variants('PIZZA NAPOLITANA', 'Pizzas', { 'tamaño': ['Chica', 'Grande'] }, (a) => (a['tamaño'] === 'Grande' ? 16500 : 12000), { unlimited: true }),
    ...variants('PIZZA FUGAZZETA', 'Pizzas', { 'tamaño': ['Chica', 'Grande'] }, (a) => (a['tamaño'] === 'Grande' ? 15500 : 11500), { unlimited: true }),
    { name: 'EMPANADA DE CARNE', price: 1600, category: 'Empanadas', unlimited: true },
    { name: 'EMPANADA DE JAMÓN Y QUESO', price: 1600, category: 'Empanadas', unlimited: true },
    { name: 'EMPANADA DE POLLO', price: 1600, category: 'Empanadas', unlimited: true },
    { name: 'EMPANADA DE HUMITA', price: 1600, category: 'Empanadas', unlimited: true },
    { name: 'GASEOSA 1,5L', price: 3800, category: 'Bebidas', stock: 30 },
    { name: 'AGUA SIN GAS 500ML', price: 1500, category: 'Bebidas', stock: 40 },
    { name: 'CERVEZA LATA', price: 2600, category: 'Bebidas', stock: 48 },
    { name: 'FLAN CASERO', price: 3500, category: 'Postres', unlimited: true },
  ],
  MULTIRUBRO: [
    { name: 'TAZA DE CERÁMICA', price: 4500, category: 'Bazar', stock: 24 },
    { name: 'SET DE CUBIERTOS X24', price: 18900, category: 'Bazar', stock: 6 },
    { name: 'VASOS DE VIDRIO X6', price: 9800, category: 'Bazar', stock: 10 },
    { name: 'REPASADOR', price: 2500, category: 'Bazar', stock: 30 },
    ...variants('REMERA BÁSICA', 'Ropa', { talle: ['S', 'M', 'L'] }, () => 14900, { stock: 5 }),
    { name: 'CINTA BEBÉ (METRO)', price: 600, category: 'Por medida', unit: 'MT', stock: 200, pieceSize: 50 },
    { name: 'HILO DE ALGODÓN (METRO)', price: 250, category: 'Por medida', unit: 'MT', stock: 500, pieceSize: 100 },
    { name: 'CUADERNO A4 TAPA DURA', price: 5600, category: 'Librería', stock: 25 },
    { name: 'PILAS AA X4', price: 4200, category: 'Librería', stock: 30 },
  ],
  DISTRIBUIDORA: [
    { name: 'GASEOSA COLA 2,25L', price: 2900, category: 'Bebidas', ...bulto(6, 15600) },
    { name: 'AGUA MINERAL 2L', price: 1500, category: 'Bebidas', ...bulto(6, 7800) },
    { name: 'CERVEZA LATA 473ML', price: 2100, category: 'Bebidas', ...bulto(24, 45600) },
    { name: 'JUGO EN POLVO NARANJA', price: 650, category: 'Bebidas', ...bulto(18, 10800) },
    { name: 'ALFAJOR TRIPLE', price: 1100, category: 'Golosinas', ...bulto(24, 22800) },
    { name: 'CARAMELOS MASTICABLES X100', price: 2600, category: 'Golosinas', ...bulto(12, 28800) },
    { name: 'CHICLES X20', price: 3900, category: 'Golosinas', ...bulto(18, 63000) },
    { name: 'YERBA MATE 1KG', price: 5200, category: 'Almacén', ...bulto(10, 47000) },
    { name: 'FIDEOS GUISEROS 500G', price: 1300, category: 'Almacén', ...bulto(20, 23000) },
    { name: 'ACEITE DE GIRASOL 900ML', price: 3100, category: 'Almacén', ...bulto(12, 34800) },
    { name: 'LAVANDINA 1L', price: 1100, category: 'Limpieza', ...bulto(12, 11400) },
    { name: 'PAPEL HIGIÉNICO X4', price: 2400, category: 'Limpieza', ...bulto(12, 26400) },
  ],
  IMPRENTA: [
    { name: 'FOTOCOPIA B/N A4', price: 150, category: 'Impresiones', unlimited: true },
    { name: 'IMPRESIÓN COLOR A4', price: 600, category: 'Impresiones', unlimited: true },
    { name: 'ANILLADO HASTA 100 HOJAS', price: 2500, category: 'Impresiones', unlimited: true },
    { name: 'PLASTIFICADO A4', price: 1200, category: 'Impresiones', unlimited: true },
    { name: 'TARJETAS PERSONALES X100', price: 18000, category: 'Gráfica', unlimited: true },
    { name: 'VOLANTES A5 X1000', price: 65000, category: 'Gráfica', unlimited: true },
    { name: 'TALONARIO X50 DUPLICADO', price: 9500, category: 'Gráfica', unlimited: true },
    { name: 'STICKERS TROQUELADOS X50', price: 14000, category: 'Gráfica', unlimited: true },
    { name: 'LONA FRONT IMPRESA (M²)', price: 16000, category: 'Gran formato', unlimited: true },
    { name: 'VINILO DE CORTE (M²)', price: 22000, category: 'Gran formato', unlimited: true },
    { name: 'BANNER ROLL-UP 85X200', price: 78000, category: 'Gran formato', unlimited: true },
    { name: 'SELLO AUTOMÁTICO 38X14', price: 21000, category: 'Sellos y regalos', unlimited: true },
    { name: 'TAZA SUBLIMADA', price: 9500, category: 'Sellos y regalos', stock: 20 },
    { name: 'REMERA SUBLIMADA', price: 15000, category: 'Sellos y regalos', stock: 15 },
  ],
  // Nutricionista: no vende. Sin productos; los pacientes viven en la nube (en la demo, en el navegador)
  NUTRICION: [],
};

const skuPrefix = (profile: string) => `DEMO-${profile}-`;
const isKiosk = (p: Row) => !!p.imageKey || KIOSK_BARCODES.has(p.barcode);

function ensureCategory(db: DemoDb, name: string, newId: (p: string) => string) {
  let c = db.categories.find((x) => x.name === name);
  if (!c) {
    c = { id: newId('cat'), name, color: CATEGORY_COLORS[name] || '#6366f1', icon: 'Package', displayOrder: db.categories.length, isActive: true, parentCategoryId: null };
    db.categories.push(c);
  }
  c.isActive = true;
  return c.id as string;
}

export function applyRubros(db: DemoDb, list: string[], newId: (p: string) => string) {
  const profiles = [...new Set(list.filter((p) => (DEMO_PROFILES as readonly string[]).includes(p)))];
  if (!profiles.length) profiles.push('KIOSKO');
  const now = new Date().toISOString();
  const shownCats = new Set<string>();

  for (const p of db.products) {
    if (p.sku?.startsWith('DEMO-')) {
      const on = profiles.some((pr) => p.sku.startsWith(skuPrefix(pr)));
      p.isActive = on;
      if (on && p.categoryId) shownCats.add(p.categoryId);
    } else if (isKiosk(p)) {
      p.isActive = profiles.includes('KIOSKO');
      if (p.isActive && p.categoryId) shownCats.add(p.categoryId);
    } else if (p.isActive && p.categoryId) shownCats.add(p.categoryId); // lo del visitante
  }

  for (const profile of profiles) {
    if (profile === 'KIOSKO') continue;
    const items = CATALOGS[profile as Exclude<DemoProfile, 'KIOSKO'>] || [];
    const groups = new Map<string, string>();
    items.forEach((it, i) => {
      const sku = `${skuPrefix(profile)}${String(i + 1).padStart(3, '0')}`;
      const categoryId = ensureCategory(db, it.category, newId);
      shownCats.add(categoryId);
      if (db.products.some((p) => p.sku === sku)) return;
      let variantGroupId: string | null = null;
      if (it.baseName) {
        if (!groups.has(it.baseName)) groups.set(it.baseName, `demo-${profile.toLowerCase()}-${groups.size + 1}`);
        variantGroupId = groups.get(it.baseName)!;
      }
      const plu = it.plu ? String(it.plu) : null;
      const barcode = plu && !db.products.some((p) => p.barcode === plu) ? plu : null;
      const stock = it.unlimited ? 0 : it.stock ?? 20;
      db.products.push({
        id: newId('p'), name: it.name, sku, barcode, description: null, imageUrl: null, brandId: null, supplierId: null,
        salePrice: it.price, costPrice: Math.round(it.price * 0.6), stock,
        minStock: it.unlimited ? 0 : Math.min(5, Math.max(1, Math.floor(stock / 4))),
        unit: it.unit || 'UNIT', presentationType: 'UNIT', unitsPerPack: it.unitsPerPack || 1, location: null,
        wholesalePrice: null, wholesaleMinQty: null, pieceSize: it.pieceSize ?? null, showOnline: false,
        tradePrice: it.tradePrice ?? null, isKit: false, baseName: it.baseName ?? null, variantGroupId,
        variantAttrs: it.attrs ? JSON.stringify(it.attrs) : null, trackExpiry: false, expiryAlertDays: 7, salesChannel: null,
        packPrice: it.packPrice ?? null, packDiscount: null, equivalents: null, taxRate: 0, listPrice: null,
        discount1: 0, discount2: 0, discount3: 0, isActive: true, isFavorite: false, allowCustomPrice: false,
        unlimitedStock: !!it.unlimited, categoryId, createdAt: now, updatedAt: now,
      });
    });
  }

  // Las categorías de ejemplo que quedaron sin nada se esconden (la caja las muestra todas)
  const demoCats = new Set([...Object.keys(CATEGORY_COLORS)]);
  for (const c of db.categories) {
    if (shownCats.has(c.id)) c.isActive = true;
    else if (demoCats.has(c.name) || db.products.some((p) => p.categoryId === c.id && (isKiosk(p) || p.sku?.startsWith('DEMO-')))) c.isActive = false;
  }
}
