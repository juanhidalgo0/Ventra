// ═══════════════════════════════════════════════════
// Afiches por rubro: una imagen de 1080×1350 que le habla a un solo nicho (kioscos, canchas, tatuajes…).
//
// Cada rubro tiene su color y su objeto (rubros-dibujos.js): el cuaderno del fiado, la balanza, la cancha…
// El título lo escribe la IA del plan semanal a partir de "sirve" (lo que Ventra hace de verdad en ese
// rubro según chat/ventra-kb.md); si no llega, va el de acá. Como el dibujo es fijo, el título nuevo
// tiene que combinar con él: por eso la IA recibe "dibujo".
//
// peso: cada cuánto sale (3 = el triple de seguido que 1). Pesan más los que más escriben por privado.
// listo: false = no sale nunca (la función todavía no está publicada).
// ═══════════════════════════════════════════════════
const ART = require("./rubros-dibujos");

const RUBROS = [
  { id: "kiosco", para: "KIOSCOS", plan: "Full", key: "KIOSCO", peso: 3, art: "cuaderno", bg: "#f6c945", fg: "#1b1f1d", ac: "#b8260f", dibujo: "cuaderno del fiado con deudas y un cartel que dice Te deben $25.850",
    title: "¿Cuánto suma *el cuaderno* del fiado?", sub: "Con Ventra sabés quién te debe y cuánto.",
    sirve: "cuentas corrientes (fiado) con límite e historial de cada cliente" },
  { id: "almacen", para: "ALMACENES", plan: "Full", key: "ALMACEN", peso: 3, art: "gondola", bg: "#c9502a", fg: "#fff", ac: "#ffe27a", dibujo: "góndola con precios viejos tachados y el precio nuevo",
    title: "Subió todo. ¿*Tus precios* también?", sub: "Foto a la boleta y se actualizan costos y precios.",
    sirve: "foto de la boleta del proveedor que suma stock y actualiza costos y precios cuidando el margen; aumentar precios por grupo" },
  { id: "carniceria", para: "CARNICERÍAS", plan: "Full", key: "CARNE", peso: 1, art: "balanza", bg: "#8e1f22", fg: "#fff", ac: "#ffc98a", dibujo: "balanza con carne picada que dice Cortá 633 g",
    title: "“Dame *cinco mil* de picada”", sub: "Escribís la plata y Ventra te dice cuánto cortar.",
    sirve: "venta por kilo o por plata, lectura de las etiquetas de la balanza" },
  { id: "verduleria", para: "VERDULERÍAS", plan: "Full", key: "VERDULERIA", peso: 1, art: "cajon", bg: "#1f6b3a", fg: "#fff", ac: "#ffec3d", dibujo: "cajones con carteles: papa $2.000 y tomate $3.000",
    title: "Dos mil de papa, *tres mil* de tomate", sub: "Cobrá por kilo, por plata o por unidad, sin sacar cuentas.",
    sirve: "venta por kilo, por plata o por unidad, etiquetas de la balanza" },
  { id: "ferreteria", para: "FERRETERÍAS", plan: "Full", key: "FERRETERIA", peso: 1, art: "tornillos", bg: "#f28c28", fg: "#16242f", ac: "#fff", dibujo: "cajoncitos de tornillos por medida con uno encontrado",
    title: "¿Un tornillo *de cuál*?", sub: "Encontralo, presupuestalo y vendelo por unidad, metro o kilo.",
    sirve: "encontrar el producto y su stock, presupuestos, lista gremio, venta por metro, kilo o litro" },
  { id: "ropa", para: "CASAS DE ROPA", plan: "Full", key: "ROPA", peso: 1, art: "etiquetas", bg: "#a83a61", fg: "#fff", ac: "#ffe27a", dibujo: "etiquetas de talle S, M, L y XL con cuántos quedan",
    title: "“¿Lo tenés *en M*?”", sub: "El stock de cada talle y color, sin ir al depósito.",
    sirve: "cada modelo con talles y colores, cada variante con su stock y código" },
  { id: "distribuidora", para: "DISTRIBUIDORAS", sinPlan: true, plan: "Distribuidora", key: "REPARTO", peso: 1, art: "cajas", bg: "#24527a", fg: "#fff", ac: "#ffd37a", dibujo: "cajas con la zona de reparto y un cartel Remito listo",
    title: "Pedido en la calle, *reparto armado*", sub: "Preventa en el celular, hoja de carga y remito.",
    sirve: "preventa en el celular aunque se corte la señal, venta por bulto, hoja de carga y de ruta, remitos A4" },
  // Salón y cocina todavía no está publicado: pasar a listo cuando esté en la versión de los comercios
  { id: "restaurante", listo: false, para: "RESTAURANTES", plan: "Full", key: "RESTO", peso: 2, art: "comanda", bg: "#1f2a33", fg: "#fff", ac: "#ffb84d", dibujo: "comandas de mesas colgadas",
    title: "Mesa 7: dos milas, *una sin sal*", sub: "El mozo lo anota en el celular y la cocina lo ve.",
    sirve: "mesas abiertas, mozos que piden desde el celular, pantalla de cocina y comandas, cuenta entera o dividida" },
  { id: "comida", para: "CASAS DE COMIDA", plan: "Tienda", key: "CARTA", peso: 2, art: "pizza", bg: "#c62a24", fg: "#fff", ac: "#ffd84d", dibujo: "pizza y un pedido nuevo con el detalle y el total",
    title: "Viernes a la noche y *el pedido* llega armado", sub: "Tu carta online. El cliente elige y te llega por WhatsApp.",
    sirve: "carta online con link propio, pedidos ordenados por WhatsApp y al celular, retiro o envío, sin comisión por venta" },
  { id: "tienda", para: "EMPRENDEDORES", plan: "Tienda", key: "TIENDA", peso: 1, art: "mensajes", bg: "#5f40b5", fg: "#fff", ac: "#ffe27a", dibujo: "mensajes de precio y stock al lado de una tienda en el celular",
    title: "Dejá de contestar *“¿precio?”*", sub: "Tu tienda online con fotos, precios y pedidos por WhatsApp.",
    sirve: "tienda online con link propio para vender por Instagram o WhatsApp, pedido armado, cupones, sin comisión por venta" },
  { id: "barberia", para: "BARBERÍAS", plan: "Agenda", key: "BARBER", peso: 2, art: "poste", bg: "#e9e4d8", fg: "#15181b", ac: "#c62828", dibujo: "poste de barbería con los turnos de la mañana y uno libre",
    title: "Vos cortá. *Los turnos* se piden solos", sub: "Tus clientes reservan online, con cada barbero.",
    sirve: "página de turnos propia, varios profesionales, seña por Mercado Pago, recordatorios" },
  { id: "unas", para: "MANICURAS", plan: "Agenda", key: "UÑAS", peso: 1, art: "unas", bg: "#fbd9e0", fg: "#4a1230", ac: "#c9184a", dibujo: "cinco uñas pintadas, cada una con el horario de un turno",
    title: "Con las manos ocupadas *no se contesta*", sub: "Que reserven online y te dejen la seña.",
    sirve: "página de turnos propia, seña por Mercado Pago, ficha de clientas, recordatorios" },
  { id: "tatuajes", para: "TATUADORES", plan: "Agenda", key: "TATTOO", peso: 1, art: "flash", bg: "#16181a", fg: "#f3e6c8", ac: "#f0604a", dibujo: "lámina flash con una daga, un corazón Sáb 15 h y el sello Seña pagada",
    title: "Sin seña *no hay aguja*", sub: "Reservan online y la seña entra a tu Mercado Pago.",
    sirve: "seña obligatoria por Mercado Pago (porcentaje o fija), varios tatuadores, página de turnos" },
  { id: "canchas", para: "CANCHAS", plan: "Agenda", key: "CANCHA", peso: 2, art: "cancha", bg: "#123d20", fg: "#fff", ac: "#ffe27a", dibujo: "cancha con los turnos de 20 h señado, 21 h pagado y 22 h libre",
    title: "“¿Tenés *a las nueve*?”", sub: "Que lo vean, reserven y señen solos.",
    sirve: "una columna por cancha, precio por día y hora, turnos fijos, seña por Mercado Pago, suspender por lluvia" },
  { id: "lavaderos", para: "LAVADEROS", plan: "Agenda", key: "LAVADERO", peso: 1, art: "autos", bg: "#13658a", fg: "#fff", ac: "#d9f99d", dibujo: "un auto lavándose y otro que ya está",
    title: "“¿Cuánto le falta *al mío*?”", sub: "Seguí cada auto y avisá por WhatsApp con un toque.",
    sirve: "turnos online con precio según el vehículo, pantalla Playón para seguir cada auto, aviso de listo por WhatsApp con un toque" },
  { id: "peluqueria", para: "PELUQUERÍAS", plan: "Agenda", key: "TURNOS", peso: 1, art: "noche", bg: "#e8b7c8", fg: "#3a2140", ac: "#a3204f", dibujo: "reloj a las once de la noche y tres turnos reservados",
    title: "Las once de la noche y *te reservan*", sub: "Tu página de turnos atiende aunque vos no.",
    sirve: "página de turnos propia abierta a toda hora, varios profesionales, seña, recordatorios" },
  { id: "consultorios", para: "CONSULTORIOS", plan: "Agenda", key: "CONSULTA", peso: 1, art: "sillas", bg: "#1c4a5c", fg: "#fff", ac: "#ffe27a", dibujo: "sala de espera con la silla de las 10 vacía",
    title: "El paciente de las diez *no vino*", sub: "Recordatorios y seña para que no te dejen esperando.",
    sirve: "turnos online, emails automáticos de confirmación y recordatorio, seña por Mercado Pago" },
  { id: "mascotas", para: "PELUQUERÍA CANINA", plan: "Agenda", key: "MASCOTA", peso: 1, art: "collar", bg: "#1f7a6f", fg: "#fff", ac: "#ffe27a", dibujo: "collar con la chapita de Toto, baño y corte, jueves 16 h",
    title: "Toto tiene turno *el jueves*", sub: "Y lo reservaron online, sin llamarte.",
    sirve: "página de turnos propia, servicios con su duración, seña, recordatorios" },
];
const byId = new Map(RUBROS.map((x) => [x.id, x]));
const ready = () => RUBROS.filter((x) => x.listo !== false);

/**
 * A qué n rubros les toca. Gana el que lleva menos afiches en relación a su peso; si empatan, el de más
 * peso. No repite los últimos que salieron y, mientras se pueda, no más de dos del mismo plan.
 * history: ids de los afiches publicados o en cola, del más nuevo al más viejo.
 */
function pick(history, n) {
  const all = ready();
  const last = new Set(history.slice(0, Math.min(Math.max(n, 3), Math.max(0, all.length - n))));
  const turn = (x) => (history.filter((id) => id === x.id).length + 1) / x.peso;
  const pool = all.filter((x) => !last.has(x.id)).sort((a, b) => turn(a) - turn(b) || b.peso - a.peso);
  const out = [];
  while (out.length < n && pool.length) {
    const i = pool.findIndex((x) => out.filter((o) => o.plan === x.plan).length < 2);
    out.push(pool.splice(Math.max(0, i), 1)[0]);
  }
  return out;
}

const css = (x) => `body{background:${x.bg};color:${x.fg}}
.top{position:absolute;left:64px;right:64px;top:56px;display:flex;justify-content:space-between;align-items:center;font:800 40px Inter;letter-spacing:-.02em}
.top span{display:flex;align-items:center;gap:16px}.top img{width:62px;height:62px;border-radius:15px}
.top b{font:800 28px Inter;letter-spacing:.05em;border:4px solid ${x.fg};border-radius:99px;padding:10px 26px}
.tit{position:absolute;left:64px;right:40px;top:156px;height:268px;font:900 132px/.97 Inter;letter-spacing:-.05em;display:flex;align-items:center;text-wrap:balance}
.hl{color:${x.ac}}
.sub{position:absolute;left:64px;right:64px;top:462px;font:600 38px/1.2 Inter;max-height:94px;text-wrap:balance}
.art{position:absolute;left:0;top:580px;width:1080px;height:640px;overflow:visible}
.pie{position:absolute;left:0;right:0;bottom:0;height:140px;background:#0b3d2c;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 64px}
.pie div{font:700 40px Inter;display:flex;align-items:center;gap:20px}.pie em{font:normal 900 46px Inter;background:#e3ef9a;color:#0b3d2c;border-radius:16px;padding:12px 26px}
.pie p{font:600 30px/1.3 Inter;text-align:right;color:#c9e2d6}.pie p b{color:#fff;font-weight:800;display:block}`;

// Historia (1080×1920): lo mismo más espaciado, sin nada donde Instagram pone sus botones
const STORY_CSS = `html,body{height:1920px!important}.top{top:260px}.tit{top:380px;height:330px}.sub{top:742px;font-size:44px;max-height:110px}.art{top:910px}.pie{height:364px;align-items:flex-start;padding-top:38px}`;

/** Estilo y cuerpo del afiche. h: { esc, marked, logo } de designs.js */
function poster(slide, id, h, story = false) {
  const x = byId.get(id);
  return {
    css: css(x) + (story ? STORY_CSS : ""),
    body: `<div class="top"><span><img src="${h.logo()}">Ventra</span><b>${h.esc(x.para)}</b></div>
      <div class="tit" data-fit="64"><div>${h.marked(slide.title || x.title)}</div></div><div class="sub" data-fit="26">${h.marked(slide.sub || x.sub)}</div>
      <svg class="art" viewBox="0 0 1080 640"><defs><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="12" stdDeviation="12" flood-color="#000" flood-opacity=".28"/></filter></defs>${ART[x.art]()}</svg>
      <div class="pie"><div>${story ? "Respondé" : "Comentá"} <em>${h.esc(x.key)}</em></div><p>${x.sinPlan ? "<b>Ventra Distribuidora</b>te paso la info" : `<b>Ventra ${x.plan}</b>7 días gratis`}</p></div>`,
  };
}

module.exports = { RUBROS, byId, ready, pick, poster };
