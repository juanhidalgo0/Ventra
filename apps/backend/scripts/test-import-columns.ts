// Importar productos desde Excel de otros sistemas: títulos traducidos, columnas ignoradas,
// encabezado más abajo, "Sin clasificar" y precios que son códigos de barras.
// Uso: npm run test:importar
import * as XLSX from 'xlsx';
import { parseVentraWorkbook, mapHeader, VENTRA_COLUMNS } from '../src/modules/products/ventra-format';

let fails = 0;
const check = (name: string, cond: boolean, extra?: any) => {
  console.log(`${cond ? 'OK  ' : 'FALLA'} ${name}${!cond && extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''}`);
  if (!cond) fails++;
};
const book = (rows: any[][]) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Artículos (Minorista)');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

// 1) Exportación de otro sistema de kiosco (el caso real del 14/12/2026)
const otro = parseVentraWorkbook(book([
  ['Código de barras', 'Descripción', 'Rubro', 'Precio Costo', '% IVA', '% Utilidad', 'Precio Venta', 'Proveedor', 'Stock', 'Stock mínimo', 'Stock máximo', 'Control Stock', 'Activo'],
  ['7798001563060', 'YOGURT VAINILLA X 1L', 'Lácteos', 1818.18, 21, 0, 2200, '', 3, 1, 0, 'N', 'S'],
  ['070330703629', 'BIC PRESTOBARBA', 'Perfumería', 0, 0, 0, 7792180139320, '', 0, 0, 0, 'N', 'S'],
  ['7790310985137', '3D 143GRS', 'Sin Clasificar', 0, 21, 0, 5500, '', 0, 0, 0, 'N', 'N'],
]));
const [yog, bic, tresd] = otro.rows.map(r => r.data);
check('reconoce nombre, código de barras y precio', yog.nombre === 'YOGURT VAINILLA X 1L' && yog.codigo_barras === '7798001563060' && yog.precio_venta === 2200, yog);
check('"Precio Costo" con columna de IVA = costo sin IVA', yog.precio_lista === 1818.18 && yog.costo === 2200, yog);
check('stock, mínimo, rubro y activo', yog.stock === 3 && yog.stock_minimo === 1 && yog.rubro === 'Lácteos' && tresd.activo === false, { yog, tresd });
check('código de barras con cero adelante', bic.codigo_barras === '070330703629', bic.codigo_barras);
check('precio que es un código de barras queda en 0 con aviso', bic.precio_venta === 0 && otro.rows[1].warnings.some(w => w.includes('código de barras')), otro.rows[1]);
check('"Sin Clasificar" queda sin rubro', tresd.rubro === null, tresd.rubro);
check('sin errores', otro.rows.every(r => r.errors.length === 0), otro.rows.map(r => r.errors));
check('avisa columnas que no usa', ['Stock máximo', 'Control Stock'].every(c => otro.ignoredColumns!.includes(c)) && !otro.ignoredColumns!.includes('Stock') && otro.presentColumns.includes('proveedor'), otro.ignoredColumns);
check('"Proveedor" vacío no cuenta como columna rara', otro.presentColumns.includes('margen') && otro.presentColumns.includes('precio_lista'), otro.presentColumns);

// 2) Archivo en formato Ventra: igual que siempre
const ventra = parseVentraWorkbook(book([
  VENTRA_COLUMNS.map(c => c.key),
  VENTRA_COLUMNS.map(c => ({ codigo: 'A1', codigo_barras: '779123', nombre: 'Producto', descripcion: 'Libre', costo: 100, iva: 21, precio_venta: 150, stock: 5, activo: 'SI', unidad: 'UNIT' } as any)[c.key] ?? null),
]));
const v = ventra.rows[0].data;
check('formato Ventra: nombre y descripción separados', v.nombre === 'Producto' && v.descripcion === 'Libre', v);
check('formato Ventra: costo con IVA tal cual', v.costo === 100 && v.precio_lista === null, v);
check('formato Ventra: nada traducido ni ignorado', ventra.mappedColumns!.length === 0 && ventra.ignoredColumns!.length === 0, ventra);

// 3) Encabezado más abajo, nombres de otra forma, CSV
const csv = Buffer.from('﻿LISTA DE PRECIOS DICIEMBRE\n\nCod;EAN;Producto;Precio;Existencia\n06;0779001;Alfajor;1.500,50;12\n', 'utf-8');
const abajo = parseVentraWorkbook(csv);
check('encuentra el encabezado más abajo', abajo.rows.length === 1 && abajo.rows[0].data.nombre === 'Alfajor', abajo.rows);
check('precio con coma decimal y stock', abajo.rows[0]?.data.precio_venta === 1500.5 && abajo.rows[0]?.data.stock === 12, abajo.rows[0]?.data);
check('CSV conserva los ceros de los códigos', abajo.rows[0]?.data.codigo === '06' && abajo.rows[0]?.data.codigo_barras === '0779001', abajo.rows[0]?.data);

// 4) Columnas repetidas: vale la primera
const rep = mapHeader(['Código de barras', 'EAN', 'Descripción', 'Precio']);
check('columna repetida se ignora', rep.header[1] === '' && rep.ignored[0] === 'EAN (repetida)', rep);

// 5) Sin precio: error claro
let msg = '';
try { parseVentraWorkbook(book([['Código', 'Nombre'], ['1', 'x']])); } catch (e: any) { msg = e.message; }
check('sin columna de precio avisa qué falta', msg.includes('precio de venta') && msg.includes('Código, Nombre'), msg);

console.log(fails ? `\n${fails} FALLAS` : '\nTodo bien');
process.exit(fails ? 1 : 0);
