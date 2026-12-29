// ═══════════════════════════════════════════════════
// Capturas reales de Ventra para las publicaciones automáticas (carruseles de redes).
//
// Cada captura vive en social/capturas/<id>.png (tomadas el 05-12-2026 de la app local con datos
// de muestra de "Kiosco Los Primos"; copia en marketing/capturas-app/2026-12). Un "foco" es la parte de una captura que se muestra
// ampliada en una lámina: crop = qué se recorta y mark = qué se marca con el óvalo verde,
// los dos en proporción de la captura entera (0 a 1: x0, y0, x1, y1).
//
// La IA que planifica la semana solo ve id + label + rubros de cada foco: así nunca muestra
// una pantalla que no existe ni inventa dónde está un botón. Para sumar uno nuevo: copiar la
// captura acá, medir el recorte sobre la imagen con una grilla y agregarlo a FOCOS.
// ═══════════════════════════════════════════════════
const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "capturas");

/** device: pc o cel (cambia el marco). rubros vacío = sirve para cualquier comercio. */
const FOCOS = [
  // Caja (PC)
  { id: "pc-ticket", shot: "pc-caja-ticket", device: "pc", crop: [0.61, 0.09, 0.99, 0.97], mark: [0.62, 0.8, 0.985, 0.965],
    label: "Caja en la PC: ticket con 4 productos (Fernet, 2 Quilmes, Papas Lays, alfajor), total $ 17.250 y botón Confirmar venta" },
  { id: "pc-catalogo", shot: "pc-caja-ticket", device: "pc", crop: [0.0, 0.08, 0.6, 0.98], mark: null,
    label: "Caja en la PC: grilla de productos con foto, precio y stock, buscador por nombre o código de barras y categorías" },
  { id: "pc-redondeo", shot: "pc-caja-mixto", device: "pc", crop: [0.27, 0.08, 0.73, 0.36], mark: [0.285, 0.24, 0.715, 0.28],
    label: "Cobro en la PC: total $ 5.050 con botones para redondear a $ 5.000, $ 5.100 o $ 5.500 y agregar recargo" },
  { id: "pc-pago-mixto", shot: "pc-caja-mixto", device: "pc", crop: [0.27, 0.555, 0.73, 0.93], mark: [0.285, 0.585, 0.715, 0.83],
    label: "Cobro en la PC: pago mixto dividido en dos partes ($ 2.000 en efectivo y $ 3.050 con Clover), total completo" },
  { id: "pc-venta-por-plata", shot: "pc-caja-kilo-plata", device: "pc", crop: [0.33, 0.24, 0.67, 0.76], mark: [0.36, 0.45, 0.645, 0.62],
    rubros: ["CARNICERIA", "VERDULERIA", "FIAMBRERIA", "DIETETICA"],
    label: "Venta por peso: 'dame $ 5.000 de picada' y Ventra calcula que hay que cortar 633 g" },
  // Control (PC)
  { id: "pc-anulaciones-resumen", shot: "pc-anulaciones-sospechosas", device: "pc", crop: [0.22, 0.1, 0.98, 0.6], mark: [0.23, 0.4, 0.97, 0.59],
    label: "Control de anulaciones: 3 sospechosas, $ 36.750 quitados de tickets y quién anula más (Matías 3 sospechosas)" },
  { id: "pc-anulaciones-sospechosas", shot: "pc-anulaciones-sospechosas", device: "pc", crop: [0.22, 0.6, 0.98, 0.97], mark: [0.23, 0.685, 0.97, 0.8],
    label: "Control de anulaciones: 'Quitó del ticket' un Fernet después de abrir el cobro, marcado como sospechoso" },
  { id: "pc-control-caja", shot: "pc-control-caja", device: "pc", crop: [0.22, 0.08, 0.98, 0.46], mark: [0.865, 0.28, 0.975, 0.435],
    label: "Control de caja: ventas, gastos y balance del período, con la diferencia de caja (faltante de $ 3.200) marcada en rojo" },
  // Fiado (PC)
  { id: "pc-fiado-resumen", shot: "pc-cuentas-corrientes", device: "pc", crop: [0.22, 0.1, 0.98, 0.4], mark: [0.23, 0.21, 0.405, 0.39],
    label: "Cuentas corrientes: te deben $ 109.300 entre 6 clientes, 1 pasó su límite" },
  { id: "pc-fiado-lista", shot: "pc-cuentas-corrientes", device: "pc", crop: [0.22, 0.59, 0.98, 0.99], mark: null,
    label: "Cuentas corrientes: lista de clientes con lo que debe cada uno y botones Abonar e Historial" },
  { id: "pc-fiado-historial", shot: "pc-cliente-historial", device: "pc", crop: [0.27, 0.19, 0.73, 0.81], mark: [0.3, 0.3, 0.7, 0.355],
    label: "Historial de un cliente: debe $ 18.400, con cada compra a cuenta y cada pago con fecha y saldo" },
  // Números (PC)
  { id: "pc-dashboard-kpis", shot: "pc-dashboard", device: "pc", crop: [0.22, 0.09, 0.98, 0.38], mark: [0.6, 0.19, 0.79, 0.375],
    label: "Dashboard del mes: ventas $ 16.785.250 (+18% contra octubre), 2.571 ventas y ganancia neta $ 5.714.435" },
  { id: "pc-dashboard-grafico", shot: "pc-dashboard", device: "pc", crop: [0.22, 0.39, 0.98, 0.89], mark: null,
    label: "Dashboard: gráfico de ventas por día del mes con la ganancia y el período anterior, más el resumen financiero" },
  { id: "pc-avisos", shot: "pc-notificaciones", device: "pc", crop: [0.572, 0.055, 0.856, 0.735], mark: [0.575, 0.42, 0.85, 0.51],
    label: "Avisos de Ventra: anulaciones sospechosas, 'Distri Sur subió Yerba 22%', productos por vencer y stock bajo" },
  // Compras (PC)
  { id: "pc-boleta-foto", shot: "pc-compras", device: "pc", crop: [0.22, 0.15, 0.98, 0.59], mark: [0.235, 0.305, 0.595, 0.485],
    label: "Compras: cargá la mercadería con una foto de la boleta, por WhatsApp o desde la PC" },
  // Celular
  { id: "cel-ganancia-hoy", shot: "cel-inicio", device: "cel", crop: [0, 0, 1, 0.35], mark: [0.03, 0.15, 0.6, 0.235],
    label: "Inicio del celular: ganancia de hoy $ 36.285 y aviso de 2 productos con stock bajo" },
  { id: "cel-preguntale", shot: "cel-inicio", device: "cel", crop: [0, 0.34, 1, 0.66], mark: [0.08, 0.5, 0.84, 0.61],
    label: "Inicio del celular: Preguntale a tu negocio, con preguntas de ejemplo (cuánto vendí, qué me deja más ganancia, quién me debe más)" },
  { id: "cel-ventas-gastos", shot: "cel-inicio", device: "cel", crop: [0, 0.72, 1, 0.87], mark: null,
    label: "Inicio del celular: ventas del día ($ 253.700, 38 ventas) y gastos ($ 50.500)" },
  { id: "cel-vender", shot: "cel-vender", device: "cel", crop: [0, 0, 1, 0.76], mark: null,
    label: "Vender desde el celular: buscador y productos con foto, precio y stock" },
  { id: "cel-fiado", shot: "cel-clientes", device: "cel", crop: [0, 0, 1, 0.82], mark: [0.04, 0.09, 0.96, 0.2],
    label: "Fiado en el celular: te deben $ 109.300 y la lista de quién debe cuánto" },
  // Pantallas enteras para la portada verde (el celular grande): sin óvalo
  { id: "cel-inicio-entero", shot: "cel-inicio", device: "cel", crop: [0, 0, 1, 0.62], mark: null,
    label: "Inicio del celular entero (para portada verde): ganancia de hoy $ 36.285, aviso de stock bajo y Preguntale a tu negocio" },
  { id: "cel-caja-entera", shot: "cel-caja", device: "cel", crop: [0, 0, 1, 0.62], mark: null,
    label: "Caja del celular entera (para portada verde): ventas, medios de pago y efectivo esperado" },
  { id: "cel-caja", shot: "cel-caja", device: "cel", crop: [0, 0.09, 1, 0.6], mark: [0.37, 0.485, 0.63, 0.575],
    label: "Caja en el celular: ventas, efectivo, Clover, Mercado Pago, gastos y efectivo esperado en el cajón ($ 46.900)" },
];

const byId = new Map(FOCOS.map((f) => [f.id, f]));
const exists = (id) => byId.has(id) && fs.existsSync(path.join(DIR, `${byId.get(id).shot}.png`));

/** Lo que ve la IA: qué focos hay para elegir. */
function catalog() {
  return FOCOS.filter((f) => exists(f.id)).map((f) => ({ id: f.id, pantalla: f.label, aparato: f.device === "pc" ? "computadora" : "celular", ...(f.rubros ? { soloRubros: f.rubros } : {}) }));
}

const sizes = new Map();
/**
 * Recorta el foco y lo devuelve listo para el HTML: data URI + medidas del recorte + óvalo
 * en proporción del recorte (0 a 1). Se agranda hasta maxWidth para que se lea nítido.
 */
async function crop(id, { maxWidth = 1600 } = {}) {
  const f = byId.get(id);
  if (!f) return null;
  const sharp = require("sharp");
  const file = path.join(DIR, `${f.shot}.png`);
  if (!sizes.has(f.shot)) { const m = await sharp(file).metadata(); sizes.set(f.shot, [m.width, m.height]); }
  const [W, H] = sizes.get(f.shot);
  const [x0, y0, x1, y1] = f.crop;
  const left = Math.round(x0 * W), top = Math.round(y0 * H);
  const width = Math.round((x1 - x0) * W), height = Math.round((y1 - y0) * H);
  const out = Math.min(maxWidth, width * 2);
  const buf = await sharp(file).extract({ left, top, width, height }).resize({ width: out, kernel: "lanczos3" }).jpeg({ quality: 90 }).toBuffer();
  const rel = f.mark ? [(f.mark[0] - x0) / (x1 - x0), (f.mark[1] - y0) / (y1 - y0), (f.mark[2] - x0) / (x1 - x0), (f.mark[3] - y0) / (y1 - y0)] : null;
  return { id, device: f.device, uri: `data:image/jpeg;base64,${buf.toString("base64")}`, ratio: width / height, mark: rel };
}

module.exports = { FOCOS, catalog, crop, exists };
