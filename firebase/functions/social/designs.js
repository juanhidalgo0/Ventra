// ═══════════════════════════════════════════════════
// Láminas de los carruseles automáticos de Ventra (Instagram, Facebook y Threads).
//
// Cada lámina es un HTML de 1080×1350 que dibuja promo-images/render.js con Chromium.
// Nada de plantillas 3D ni fotos de IA: el protagonista es un recorte AMPLIADO de la app real
// (social/shots.js) con un óvalo de fibra y una nota a mano, dentro de un recurso gráfico propio.
//
// Estilos:
//   ticket   → "cómo se hace" paso a paso: ticket térmico colgado del toldo de un negocio, los
//              pasos se van sumando como renglones (el mismo concepto que las destacadas).
//   libreta  → consejos para el negocio: hoja cuadriculada de la libreta del mostrador, resaltador,
//              la captura pegada con cinta y notas en birome.
//   pantalla → una función en grande: verde de la marca, la captura flotando y el detalle marcado.
//
// Roles de lámina: portada, paso (o consejo) y cierre. En los títulos, *palabra* se resalta.
// ═══════════════════════════════════════════════════
const fs = require("fs");
const path = require("path");
const rubros = require("./rubros");

const W = 1080, H = 1350;
const FONTS = "https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800;900&family=Caveat:wght@600;700&family=JetBrains+Mono:wght@500;700;800&display=block";
const C = {
  verde: "#167160", verde2: "#22a574", oscuro: "#0b3d2c", crema: "#f6f2e7", tinta: "#1b1f1d", tinta2: "#4b5b54",
  lima: "#e3ef9a", fibra: "#17a673", birome: "#1d4fbf", resaltador: "#f7e463", madera: "#b47443",
};
let LOGO = "";
function logo() {
  if (!LOGO) LOGO = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, "ventra-icon.png")).toString("base64")}`;
  return LOGO;
}

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Las letras no tienen emojis: se sacan de lo que se dibuja (en el texto de la publicación sí van)
const clean = (s) => String(s || "").replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]/gu, "").replace(/\s+/g, " ").trim();
/** *palabra* → resaltada con la clase del estilo */
const marked = (s, cls = "hl") => esc(clean(s)).replace(/\*([^*]+)\*/g, `<span class="${cls}">$1</span>`);
const plainText = (s) => clean(s).replace(/\*/g, "");

/** Código de barras de adorno, siempre igual para el mismo texto */
function barcode(seed, w = 300, h = 54, color = C.tinta) {
  let x = 0, n = 0, bars = "";
  const str = String(seed || "ventra");
  for (let i = 0; x < w; i++) {
    const c = str.charCodeAt(i % str.length) + i * 7;
    const bw = 2 + (c % 4) * 1.6, gap = 2 + ((c >> 2) % 3) * 1.8;
    if (x + bw > w) break;
    bars += `<rect x="${x.toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${h}"/>`;
    x += bw + gap; n++;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="${color}">${bars}</svg>`;
}

/** Óvalo hecho a mano alrededor de un rectángulo (dos trazos que no cierran igual) */
function oval(x, y, w, h, color, { pad = 18, stroke = 7 } = {}) {
  const cx = x + w / 2, cy = y + h / 2, rx = w / 2 + pad, ry = h / 2 + pad * 0.9;
  const p = (k, r1, r2, a0, a1) => {
    const pts = [];
    for (let i = 0; i <= 48; i++) {
      const t = a0 + (a1 - a0) * (i / 48);
      const wob = 1 + 0.018 * Math.sin(t * 3 + k);
      pts.push(`${(cx + Math.cos(t) * r1 * wob).toFixed(1)},${(cy + Math.sin(t) * r2 * wob).toFixed(1)}`);
    }
    return `<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>`;
  };
  return p(0, rx, ry, -2.9, 3.5) + p(1.7, rx * 1.03, ry * 1.06, -0.4, 1.2).replace(`stroke-width="${stroke}"`, `stroke-width="${stroke * 0.6}" opacity=".75"`);
}

/** Flecha a mano desde (x1,y1) hasta (x2,y2) */
function arrow(x1, y1, x2, y2, color, stroke = 5) {
  const mx = (x1 + x2) / 2 + (y2 - y1) * 0.25, my = (y1 + y2) / 2 - (x2 - x1) * 0.15;
  const ang = Math.atan2(y2 - my, x2 - mx), L = 26;
  const a = (d) => `${(x2 - Math.cos(ang + d) * L).toFixed(1)},${(y2 - Math.sin(ang + d) * L).toFixed(1)}`;
  return `<path d="M${x1},${y1} Q${mx.toFixed(1)},${my.toFixed(1)} ${x2},${y2}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"/>`
    + `<polyline points="${a(0.5)} ${x2},${y2} ${a(-0.5)}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/**
 * La captura recortada dentro de una caja de maxW×maxH: devuelve el HTML (posición relativa) con el
 * óvalo y, si hay nota, la nota a mano con la flecha hacia lo marcado.
 */
function shotBlock(shot, { maxW, maxH, frame = "card", markColor = C.fibra, noteColor = C.fibra, note = "", noteFont = "Caveat", rotate = 0, notePlace = "auto" }) {
  if (!shot) return "";
  let w = maxW, h = Math.round(maxW / shot.ratio);
  if (h > maxH) { h = maxH; w = Math.round(maxH * shot.ratio); }
  const border = frame === "polaroid" ? 18 : 0;
  let svg = "", noteHtml = "";
  if (shot.mark && frame !== "glow") {
    const [a, b, c, d] = shot.mark;
    svg += oval(border + a * w, border + b * h, (c - a) * w, (d - b) * h, markColor);
  } else if (shot.mark) {
    const [a, b, c, d] = shot.mark;
    svg += `<rect x="${(a * w - 10).toFixed(1)}" y="${(b * h - 10).toFixed(1)}" width="${((c - a) * w + 20).toFixed(1)}" height="${((d - b) * h + 20).toFixed(1)}" rx="18" fill="none" stroke="${markColor}" stroke-width="6"/>`;
  }
  const noteText = plainText(note);
  if (noteText && shot.mark) {
    const [a, b, c, d] = shot.mark;
    const mx = border + ((a + c) / 2) * w, below = notePlace === "above" ? false : notePlace === "below" ? true : (d + b) / 2 < 0.62;
    const ny = below ? border * 2 + h + 34 : -34;
    const nx = Math.max(40, Math.min(w - 40, mx + (mx > w / 2 ? -120 : 120)));
    const ty = below ? border + d * h + 22 : border + b * h - 22;
    svg += arrow(nx, below ? ny - 8 : ny + 8, mx + (nx > mx ? 24 : -24), ty, noteColor);
    noteHtml = `<div class="note" style="left:${nx}px;top:${below ? ny : ny - 64}px;color:${noteColor};font-family:${noteFont}">${esc(noteText)}</div>`;
  }
  return `<div class="shot ${frame}" style="width:${w + border * 2}px;height:${h + border * 2}px;transform:rotate(${rotate}deg)">
    <img src="${shot.uri}" style="width:${w}px;height:${h}px;${border ? `left:${border}px;top:${border}px` : ""}">
    <svg class="ink" width="${w + border * 2}" height="${h + border * 2}" style="overflow:visible">${svg}</svg>${noteHtml}</div>`;
}

const BASE_CSS = `*{box-sizing:border-box;margin:0;padding:0}html,body{width:${W}px;height:${H}px;overflow:hidden}
body{font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased;position:relative}
.shot{position:relative;flex:none}.shot img{position:absolute;left:0;top:0;display:block}.shot .ink{position:absolute;left:0;top:0;pointer-events:none}
.note{position:absolute;white-space:nowrap;font-size:46px;font-weight:700;transform:translateX(-50%) rotate(-3deg);line-height:1}
[data-fit]{overflow:hidden}`;

/** Achica la letra de lo marcado con data-fit hasta que entra en su caja (se llama al terminar de cargar las letras) */
// Con interlineado menor a 1 las letras sobresalen un poco de la caja: se tolera hasta 20% del tamaño
const FIT_JS = `<script>window.fitText=function(){document.querySelectorAll('[data-fit]').forEach(function(el){var px=parseFloat(getComputedStyle(el).fontSize),min=+el.dataset.fit||20;while((el.scrollHeight>el.clientHeight+Math.max(2,px*.2)||el.scrollWidth>el.clientWidth+1)&&px>min){px-=2;el.style.fontSize=px+'px';}});};</script>`;

const doc = (css, body) => `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${FONTS}"><style>${BASE_CSS}${css}</style>${FIT_JS}</head><body>${body}</body></html>`;

// ─── Ticket (cómo se hace) ─────────────────────────
const TICKET_CSS = `
body{background:repeating-linear-gradient(90deg,#0c4434 0 118px,#0a3c2e 118px 120px),#0b3d2c}
.toldo{position:absolute;left:0;top:0;z-index:5;filter:drop-shadow(0 10px 8px rgba(0,0,0,.35))}
.mostrador{position:absolute;left:0;right:0;bottom:0;height:120px;z-index:1;background:repeating-linear-gradient(0deg,rgba(0,0,0,.06) 0 3px,transparent 3px 22px),linear-gradient(#c3854f,#a86a3a);border-top:10px solid #8f5a30}
.papel{position:absolute;left:84px;right:84px;top:84px;bottom:92px;z-index:3;filter:drop-shadow(0 26px 30px rgba(0,0,0,.45))}
.papel::before{content:"";position:absolute;inset:0;background:radial-gradient(rgba(120,100,60,.09) 1px,transparent 1px) 0 0/6px 6px,${C.crema};-webkit-mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) 50%/34px 100%}
.ticket{position:absolute;left:84px;right:84px;top:84px;bottom:92px;z-index:4;padding:120px 58px 52px;display:flex;flex-direction:column}
.mono{font-family:"JetBrains Mono",monospace}
.cab{text-align:center;color:${C.tinta}}.cab b{display:block;font:800 34px "JetBrains Mono";letter-spacing:.55em;margin-right:-.55em}
.cab small{display:block;margin-top:8px;font:500 19px "JetBrains Mono";letter-spacing:.22em;color:#6b6556}
.sep{border-top:3px dashed #b9b19c;margin:24px 0}
.paso{display:flex;gap:26px;align-items:flex-start}
.n{font:900 230px/0.78 Inter;color:${C.verde};letter-spacing:-.06em;flex:none;margin-top:4px}
.tit{font:900 62px/1.02 Inter;letter-spacing:-.035em;color:${C.tinta};max-height:196px}
.sub{font:600 31px/1.25 Inter;color:${C.tinta2};margin-top:12px;max-height:120px}
.hl{color:${C.verde}}
.zona{flex:1;display:flex;align-items:center;justify-content:center;margin:12px -130px 0;position:relative}
.shot.card img{border-radius:20px;box-shadow:0 24px 46px -12px rgba(30,25,10,.45),0 0 0 2px rgba(0,0,0,.05)}
.renglones{font:500 27px/1.55 "JetBrains Mono";color:${C.tinta}}
.r{display:flex;align-items:baseline;gap:10px}.r i{flex:1;border-bottom:3px dotted #b9b19c;transform:translateY(-8px)}.r.ok b{color:${C.verde}}
.pie{display:flex;flex-direction:column;align-items:center;gap:8px;margin-top:18px}.pie small{font:600 18px "JetBrains Mono";letter-spacing:.25em;color:#6b6556}
.portada .tit{font-size:122px;line-height:.93;letter-spacing:-.05em;max-height:360px}
.portada .sub{font:700 42px/1.2 Inter;color:${C.verde};max-height:110px}
.lista{margin-top:30px}
.cierre .tit{font-size:110px;line-height:.95;max-height:230px}
.clave{align-self:flex-start;margin:22px 0 10px;background:${C.verde};color:#fff;font:900 128px/1 Inter;letter-spacing:.02em;padding:22px 44px 26px;border-radius:22px;transform:rotate(-3deg);box-shadow:0 18px 30px -12px rgba(0,0,0,.4);max-width:100%}
.portada-shot{display:flex;justify-content:center;margin:26px -110px 0}`;

function ticketSlide(s, ctx, shot) {
  const total = ctx.total, steps = ctx.steps;
  const head = `<div class="cab"><b>VENTRA</b><small>${esc(ctx.kicker || "CÓMO SE HACE")}${s.role === "paso" ? ` · PASO ${s.n} DE ${steps.length}` : ""}</small></div><div class="sep"></div>`;
  const bars = (txt) => `<div class="pie">${barcode(ctx.seed + s.n, 320, 58)}<small>${esc(txt)}</small></div>`;
  let body;
  if (s.role === "portada") {
    body = `${head}<div class="tit" data-fit="70">${marked(s.title)}</div>${s.sub ? `<div class="sub" data-fit="26">${marked(s.sub)}</div>` : ""}
      <div class="renglones lista">${steps.map((p, i) => `<div class="r"><span>${i + 1} ${esc(plainText(p.short || p.title)).slice(0, 26)}</span><i></i><b>✓</b></div>`).join("")}</div>
      <div style="flex:1;display:flex;align-items:center">${shot ? `<div class="portada-shot" style="flex:1">${shotBlock(shot, { maxW: 1000, maxH: 300, rotate: -2.5, markColor: C.fibra })}</div>` : ""}</div>
      <div class="sep"></div><div class="renglones"><div class="r"><b>${esc(ctx.totalLabel || "PASOS")}</b><i></i><b>${esc(ctx.totalValue || String(steps.length))}</b></div></div>${bars("DESLIZÁ PARA EMPEZAR →")}`;
    return frame(`<div class="ticket portada">${body}</div>`);
  }
  if (s.role === "saludo") {
    body = `<div class="cab"><b>VENTRA</b><small>${esc(ctx.kicker || "FELICES FIESTAS")}</small></div><div class="sep"></div><div style="flex:1"></div>
      <div class="tit" style="font-size:132px;line-height:.95;max-height:560px" data-fit="60">${marked(s.title)}</div>${s.sub ? `<div class="sub" style="font:700 42px/1.25 Inter;color:${C.verde};max-height:220px" data-fit="26">${marked(s.sub)}</div>` : ""}
      <div style="flex:1.3"></div><div class="sep"></div><div class="cab"><small style="font-size:22px;color:${C.tinta}">EL EQUIPO DE VENTRA</small></div>${bars("¡GRACIAS POR ESTAR!")}`;
    return frame(`<div class="ticket">${body}</div>`);
  }
  if (s.role === "cierre") {
    body = `${head}<div class="tit" data-fit="60">${marked(s.title || "Comentá")}</div><div class="clave" data-fit="60">${esc(plainText(s.keyword || "CAJA").toUpperCase())}</div>
      ${s.sub ? `<div class="sub" style="font-size:38px;max-height:150px" data-fit="26">${marked(s.sub)}</div>` : ""}
      <div style="flex:1"></div><div class="renglones">${steps.map((p, i) => `<div class="r ok"><span>Paso ${i + 1}</span><i></i><b>✓</b></div>`).join("")}</div>
      <div class="sep"></div><div class="cab"><small style="font-size:22px;color:${C.tinta}">¡GRACIAS POR SU VISITA!</small></div>${bars("PROBALO GRATIS 7 DÍAS")}`;
    return frame(`<div class="ticket cierre">${body}</div>`);
  }
  const done = steps.slice(0, s.n);
  body = `${head}<div class="paso"><div class="n">${s.n}</div><div><div class="tit" data-fit="40">${marked(s.title)}</div>${s.sub ? `<div class="sub" data-fit="22">${marked(s.sub)}</div>` : ""}</div></div>
    <div class="zona">${shotBlock(shot, { maxW: 1040, maxH: 520, note: s.note, rotate: s.n % 2 ? -1.2 : 1.2 })}</div>
    <div class="sep"></div><div class="renglones">${done.map((p, i) => `<div class="r${i === s.n - 1 ? " ok" : ""}"><span>${esc(plainText(p.short || p.title)).slice(0, 24)}</span><i></i><b>${i === s.n - 1 ? "✓" : "✓"}</b></div>`).join("")}</div>
    ${bars(s.n < steps.length ? `SEGUÍ → PASO ${s.n + 1}` : "ÚLTIMO PASO ✓")}`;
  return frame(`<div class="ticket">${body}</div>`);
}

/** Toldo, pared, papel y mostrador alrededor del contenido del ticket */
function frame(inner) {
  const ondas = Array.from({ length: 16 }, (_, i) => `<path d="M${i * 72},104 a36,28 0 0 0 72,0 Z" fill="${i % 2 ? C.crema : C.verde}"/>`).join("");
  const rayas = Array.from({ length: 16 }, (_, i) => `<rect x="${i * 72}" y="0" width="72" height="105" fill="${i % 2 ? C.crema : C.verde}"/>`).join("");
  return `<svg class="toldo" width="${W}" height="134">${rayas}${ondas}<rect x="0" y="0" width="${W}" height="16" fill="rgba(0,0,0,.18)"/></svg><div class="mostrador"></div><div class="papel"></div>${inner}`;
}

// ─── Libreta (consejos) ────────────────────────────
const LIBRETA_CSS = `
body{background:#fbf8f0;background-image:linear-gradient(rgba(70,120,190,.16) 2px,transparent 2px),linear-gradient(90deg,rgba(70,120,190,.16) 2px,transparent 2px);background-size:44px 44px}
body::before{content:"";position:absolute;top:0;bottom:0;left:138px;width:4px;background:rgba(214,72,72,.55)}
body::after{content:"";position:absolute;left:0;top:0;bottom:0;width:100px;background:radial-gradient(circle at 50px 50%,#2b2b2b 13px,#d9d2c0 14px 17px,transparent 18px) 0 0/100px 90px repeat-y,linear-gradient(90deg,rgba(0,0,0,.08),transparent)}
.pag{position:absolute;left:180px;right:70px;top:64px;bottom:60px;display:flex;flex-direction:column}
.cab{display:flex;justify-content:space-between;font:700 22px "JetBrains Mono";letter-spacing:.2em;color:#7a7462}
.cab b{color:${C.verde}}
.num{position:relative;width:170px;height:170px;margin-top:40px;flex:none}
.num span{position:absolute;inset:0;display:grid;place-items:center;font:900 132px/1 Inter;color:${C.verde};letter-spacing:-.05em}
.num svg{position:absolute;inset:-14px;overflow:visible}
.tit{font:900 76px/1.02 Inter;letter-spacing:-.04em;color:${C.tinta};margin-top:24px;max-height:250px}
.hl{background:linear-gradient(176deg,transparent 52%,${C.resaltador} 52% 90%,transparent 90%);padding:0 6px;margin:0 -6px;-webkit-box-decoration-break:clone}
.txt{font:500 34px/1.36 Inter;color:#3c4440;margin-top:22px;max-height:190px}
.txt b{color:${C.tinta}}
.zona{flex:1;display:flex;align-items:center;justify-content:center;position:relative;margin:10px -20px 0}
.shot.polaroid{background:#fff;box-shadow:0 22px 40px -14px rgba(40,30,10,.45)}
.shot.polaroid img{border-radius:4px}
.cinta{position:absolute;top:-26px;left:50%;width:230px;height:56px;transform:translateX(-50%) rotate(-4deg);background:rgba(34,165,116,.42);z-index:3;
  -webkit-mask:linear-gradient(90deg,transparent 0 4px,#000 4px calc(100% - 4px),transparent 0)}
.firma{display:flex;align-items:center;gap:14px;font:800 30px Inter;color:${C.tinta};margin-top:14px}.firma img{width:52px;height:52px;border-radius:13px}
.firma small{font:700 26px Caveat;color:${C.birome};margin-left:auto;font-size:40px}
.postit{position:absolute;background:#fde98a;box-shadow:0 18px 28px -12px rgba(60,40,0,.45);padding:34px 36px;font:700 54px/1.05 Caveat;color:#3b3415;transform:rotate(4deg)}
.portada .tit{font-size:108px;line-height:.98;max-height:440px;margin-top:70px}
.portada .txt{font-size:38px}
.indice{margin-top:56px;font:600 54px/1.45 Caveat;color:#1f4fa3}.indice b{color:#c0392b;margin-right:6px}
.cierre .tit{font-size:96px;margin-top:80px}
.saludo .tit{font-size:124px;line-height:.96;max-height:560px}.saludo .txt{font:700 42px/1.25 Inter;color:${C.verde};max-height:220px}
.clave{display:inline-block;font:900 120px/1 Inter;color:${C.verde};border:8px solid ${C.verde};border-radius:24px;padding:14px 40px 20px;transform:rotate(-3deg);margin:38px 0 0 10px}`;

function circleScribble(color) {
  const pts = [];
  for (let i = 0; i <= 60; i++) { const t = -1.9 + (i / 60) * 7; const r = 92 + 6 * Math.sin(t * 2.3); pts.push(`${(99 + Math.cos(t) * r).toFixed(1)},${(99 + Math.sin(t) * r * 0.94).toFixed(1)}`); }
  return `<svg width="198" height="198"><polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round"/></svg>`;
}

// Portadas de la libreta: una sola cosa grande por portada (la lista de pasos va en la lámina 2).
// Se turnan para que la grilla del perfil no sea siempre la misma hoja. Ver social/grilla.js.
//   titulo   → la pregunta enorme, sola
//   numero   → una cifra en birome con el óvalo de fibra (coverText: "$25.850")
//   postit   → toda la portada es un post-it con la pregunta
//   tachado  → lo de antes tachado (coverText: "Cuaderno|Calculadora") y lo nuevo escrito a mano
//   captura  → la app real pegada con cinta, grande
//   celular  → verde de la marca con el celular o la PC grande (va con otro fondo: ver verdePortada)
const COVERS = ["titulo", "numero", "postit", "tachado", "captura", "celular"];
const COVER_CSS = `
.portada.c-titulo .tit{font-size:150px;line-height:.94;max-height:760px;margin-top:0}
.portada.c-titulo .mid{flex:1;display:flex;flex-direction:column;justify-content:center}
.portada .tit.chica{font-size:92px;max-height:300px;margin-top:56px}
.cifra{position:relative;align-self:flex-start;margin:40px 0 0 30px;padding:40px 60px 50px;font:700 230px/1 Caveat;color:${C.birome};white-space:nowrap}
.cifra svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.cifra-nota{font:700 64px Caveat;color:${C.birome};margin:46px 0 0 40px;transform:rotate(-2deg)}
.gpost{position:absolute;left:190px;right:110px;top:250px;bottom:250px;background:#fde98a;box-shadow:0 40px 60px -24px rgba(60,40,0,.5);transform:rotate(-2.5deg);padding:80px 70px;display:flex;flex-direction:column;justify-content:center}
.gpost::before{content:"";position:absolute;top:-30px;left:50%;width:260px;height:64px;transform:translateX(-50%) rotate(3deg);background:rgba(34,165,116,.42)}
.gpost .t{font:700 128px/1 Caveat;color:#2b2610;max-height:640px}
.gpost .s{font:600 34px/1.3 Inter;color:#5b5124;margin-top:36px}
.viejo{margin-top:90px}
.viejo div{position:relative;display:inline-block;font:900 118px/1.08 Inter;letter-spacing:-.04em;color:#a3aca7}
.viejo svg{position:absolute;left:-14px;top:42%;overflow:visible}
.nuevo{font:700 150px/1 Caveat;color:${C.birome};margin-top:44px;transform:rotate(-3deg);max-height:330px}
.pegada{flex:1;display:flex;align-items:center;justify-content:center;margin:30px -30px 0}`;

function strike(w) {
  return `<svg width="${w + 28}" height="40"><path d="M0 22 C ${w * 0.3} 6, ${w * 0.7} 34, ${w + 28} 14" stroke="#d64545" stroke-width="13" fill="none" stroke-linecap="round"/></svg>`;
}

function libretaPortada(s, ctx, shot, head, firma) {
  let cover = COVERS.includes(ctx.cover) ? ctx.cover : "titulo";
  const extra = plainText(ctx.coverText || "");
  if ((cover === "numero" || cover === "tachado") && !extra) cover = "titulo";
  if (cover === "captura" && !shot) cover = "titulo";
  const sub = s.sub ? `<div class="txt" data-fit="24">${marked(s.sub)}</div>` : "";
  const wrap = (inner, spacer = true) => `<div class="pag portada c-${cover}">${head}${inner}${spacer ? `<div style="flex:1"></div>` : ""}${firma}</div>`;
  if (cover === "numero") {
    const size = Math.max(130, Math.min(230, Math.floor(1500 / Math.max(4, extra.length))));
    return wrap(`<div class="tit chica" data-fit="50">${marked(s.title)}</div>
      <div style="flex:1;display:flex;flex-direction:column;justify-content:center"><div class="cifra" style="font-size:${size}px"><svg viewBox="0 0 200 100" preserveAspectRatio="none"><ellipse cx="100" cy="52" rx="97" ry="46" fill="none" stroke="${C.fibra}" stroke-width="2.4" vector-effect="non-scaling-stroke" style="stroke-width:10px" transform="rotate(-3 100 50)"/></svg>${esc(extra)}</div>
      ${s.note ? `<div class="cifra-nota">${esc(plainText(s.note))}</div>` : ""}</div>`, false);
  }
  if (cover === "postit") {
    return `<div class="pag portada c-postit">${head}<div style="flex:1"></div>${firma}</div>
      <div class="gpost"><div class="t" data-fit="60">${esc(plainText(s.title))}</div>${s.sub ? `<div class="s">${esc(plainText(s.sub))}</div>` : ""}</div>`;
  }
  if (cover === "tachado") {
    const lines = extra.split("|").map((x) => x.trim()).filter(Boolean).slice(0, 2);
    return wrap(`<div style="flex:1;display:flex;flex-direction:column;justify-content:center"><div class="viejo" style="margin-top:0">${lines.map((l) => `<div>${esc(l)}${strike(Math.min(820, l.length * 66))}</div>`).join("<br>")}</div>
      <div class="nuevo" data-fit="70">${esc(plainText(s.title))}</div>${sub}</div>`, false);
  }
  if (cover === "captura") {
    return wrap(`<div class="tit chica" data-fit="50">${marked(s.title)}</div>
      <div class="pegada"><div style="position:relative"><div class="cinta"></div>${shotBlock(shot, { maxW: 800, maxH: 640, frame: "polaroid", markColor: "#d64545", noteColor: C.birome, note: "", rotate: 2 })}</div></div>`);
  }
  return wrap(`<div class="mid"><div class="tit" data-fit="70">${marked(s.title)}</div>${sub}</div>`, false);
}

// ─── Portada verde (celular o PC grande con la app real) ───
const VERDE_CSS = `
body{background:radial-gradient(ellipse 80% 60% at 75% 70%,#1f8a6f,transparent 70%),${C.oscuro};color:#fff}
.pag{position:absolute;inset:64px 70px 60px 80px;display:flex;flex-direction:column}
.marca{display:flex;align-items:center;gap:14px;font:800 34px Inter}.marca img{width:56px;height:56px;border-radius:14px}
.tit{font:900 112px/.96 Inter;letter-spacing:-.045em;margin-top:56px;max-height:440px}
.tit .hl{color:${C.resaltador};background:none;padding:0;margin:0}
.sub{font:600 34px/1.3 Inter;color:#bfe0d2;margin-top:22px;max-height:96px}
.zona{flex:1;display:flex;align-items:flex-end;justify-content:center;margin-bottom:-60px;overflow:hidden}
.tel{background:#0b0f0d;border-radius:70px;padding:20px;box-shadow:0 50px 70px -20px rgba(0,0,0,.7),inset 0 0 0 3px #2c3430;transform:rotate(-4deg) translateY(40px)}
.tel .scr{width:470px;height:760px;border-radius:52px;overflow:hidden;background:#f4f6f5;position:relative}
.tel .scr img{position:absolute;left:0;top:0;width:100%;height:auto}
.mon{background:#16191a;border-radius:24px;padding:20px 20px 26px;box-shadow:0 40px 60px -20px rgba(0,0,0,.7);transform:translateY(20px);margin-bottom:80px}
.mon img{display:block;border-radius:8px;max-width:900px;max-height:520px}`;

function verdePortada(s, shot) {
  const aparato = !shot ? "" : shot.device === "cel"
    ? `<div class="tel"><div class="scr"><img src="${shot.uri}"></div></div>`
    : `<div class="mon"><img src="${shot.uri}"></div>`;
  return `<div class="pag"><div class="marca"><img src="${logo()}">Ventra</div><div class="tit" data-fit="64">${marked(s.title)}</div>
    ${s.sub ? `<div class="sub" data-fit="24">${marked(s.sub)}</div>` : ""}<div class="zona">${aparato}</div></div>`;
}

function libretaSlide(s, ctx, shot) {
  const total = ctx.steps.length;
  const head = `<div class="cab"><span>${esc(ctx.kicker || "CONSEJO DE MOSTRADOR")}</span><b>${s.role === "paso" ? `${s.n}/${total}` : ""}</b></div>`;
  const firma = `<div class="firma"><img src="${logo()}">Ventra<small>${esc(s.role === "cierre" ? "" : "deslizá →")}</small></div>`;
  if (s.role === "portada") return libretaPortada(s, ctx, shot, head, firma);
  if (s.role === "saludo") {
    return `<div class="pag saludo"><div class="cab"><span>${esc(ctx.kicker || "FELICES FIESTAS")}</span><b></b></div><div style="flex:1"></div>
      <div class="tit" data-fit="60">${marked(s.title)}</div>${s.sub ? `<div class="txt" data-fit="26">${marked(s.sub)}</div>` : ""}
      <div style="flex:1.3"></div><div class="firma"><img src="${logo()}">El equipo de Ventra</div></div>
      <div class="postit" style="right:90px;bottom:190px;transform:rotate(-4deg)">¡Gracias por<br>estar!</div>`;
  }
  if (s.role === "cierre") {
    return `<div class="pag cierre">${head}<div class="tit" data-fit="54">${marked(s.title || "Comentá")}</div><div><div class="clave" data-fit="60">${esc(plainText(s.keyword || "CAJA").toUpperCase())}</div></div>
      ${s.sub ? `<div class="txt" style="margin-top:44px" data-fit="24">${marked(s.sub)}</div>` : ""}<div style="flex:1"></div>${firma}</div>
      <div class="postit" style="right:90px;bottom:200px;transform:rotate(-5deg)">Probalo gratis<br>7 días</div>`;
  }
  return `<div class="pag">${head}<div class="num">${circleScribble(C.birome)}<span>${s.n}</span></div>
    <div class="tit" data-fit="40">${marked(s.title)}</div>${s.sub ? `<div class="txt" data-fit="24">${marked(s.sub)}</div>` : ""}
    <div class="zona">${shot ? `<div style="position:relative"><div class="cinta"></div>${shotBlock(shot, { maxW: 760, maxH: 430, frame: "polaroid", markColor: "#d64545", noteColor: C.birome, note: s.note, rotate: s.n % 2 ? 1.6 : -1.6 })}</div>` : ""}</div>
    ${firma}</div>`;
}

// ─── Pantalla (una función en grande) ──────────────
const PANTALLA_CSS = `
body{background:radial-gradient(ellipse 70% 50% at 50% 92%,rgba(34,165,116,.45),transparent 70%),radial-gradient(ellipse 50% 35% at 92% 4%,rgba(227,239,154,.13),transparent 70%),${C.oscuro};color:#fff}
body::before{content:"";position:absolute;inset:0;opacity:.2;background-image:radial-gradient(#6fbf9b 1.4px,transparent 1.4px);background-size:36px 36px;-webkit-mask-image:radial-gradient(ellipse 75% 55% at 50% 28%,#000,transparent 78%)}
.pag{position:absolute;inset:60px 66px 56px;display:flex;flex-direction:column;z-index:2}
.cab{display:flex;justify-content:space-between;align-items:center}
.marca{display:flex;align-items:center;gap:14px;font:800 34px Inter}.marca img{width:56px;height:56px;border-radius:14px}
.pg{font:800 22px Inter;letter-spacing:.14em;color:#7fa895}.pg b{color:#fff}
.chip{align-self:flex-start;margin-top:56px;background:${C.lima};color:${C.oscuro};font:800 22px Inter;letter-spacing:.14em;padding:12px 20px;border-radius:999px}
.tit{font:900 80px/1.02 Inter;letter-spacing:-.04em;margin-top:22px;max-height:250px}
.hl{color:${C.lima}}
.sub{font:500 33px/1.35 Inter;color:#a9c7b9;margin-top:22px;max-height:140px}.sub b{color:#fff}
.zona{flex:1;display:flex;align-items:center;justify-content:center;margin:20px -120px 0;position:relative}
.shot.glow img{border-radius:22px;box-shadow:0 0 0 2px rgba(255,255,255,.08),0 40px 80px -20px rgba(0,0,0,.6),0 0 120px -20px rgba(34,165,116,.6)}
.shot.glow .note{font:800 30px Inter!important;background:${C.lima};color:${C.oscuro}!important;padding:12px 22px;border-radius:999px;transform:translateX(-50%)}
.pie{display:flex;justify-content:space-between;align-items:center;font:600 24px Inter;color:#a9c7b9;margin-top:16px}.pie b{color:#fff}
.portada .tit{font-size:112px;line-height:.96;max-height:440px}
.cierre .tit{font-size:100px;margin-top:90px}
.clave{align-self:flex-start;margin-top:40px;background:${C.lima};color:${C.oscuro};font:900 124px/1 Inter;padding:20px 46px 26px;border-radius:26px;box-shadow:0 0 90px -10px rgba(227,239,154,.55)}`;

function pantallaSlide(s, ctx, shot) {
  const total = ctx.steps.length;
  const head = `<div class="cab"><div class="marca"><img src="${logo()}">Ventra</div><div class="pg">${s.role === "paso" ? `<b>${s.n}</b> / ${total}` : ""}</div></div>`;
  const pie = (t) => `<div class="pie"><span>${t}</span><span>ventra.store</span></div>`;
  if (s.role === "portada") {
    return `<div class="pag portada">${head}<div class="chip">${esc(ctx.kicker || "FUNCIÓN DE VENTRA")}</div><div class="tit" data-fit="60">${marked(s.title)}</div>
      ${s.sub ? `<div class="sub" data-fit="24">${marked(s.sub)}</div>` : ""}<div class="zona">${shotBlock(shot, { maxW: 1060, maxH: 560, frame: "glow", markColor: C.lima })}</div>${pie("<b>Deslizá</b> →")}</div>`;
  }
  if (s.role === "cierre") {
    return `<div class="pag cierre">${head}<div class="tit" data-fit="54">${marked(s.title || "Comentá")}</div><div class="clave" data-fit="60">${esc(plainText(s.keyword || "CAJA").toUpperCase())}</div>
      ${s.sub ? `<div class="sub" style="margin-top:40px" data-fit="24">${marked(s.sub)}</div>` : ""}<div style="flex:1"></div>${pie("Probalo <b>gratis 7 días</b>")}</div>`;
  }
  return `<div class="pag">${head}<div class="chip">${esc(`${ctx.kicker || "PASO"} ${s.n}`)}</div><div class="tit" data-fit="40">${marked(s.title)}</div>
    ${s.sub ? `<div class="sub" data-fit="22">${marked(s.sub)}</div>` : ""}<div class="zona">${shotBlock(shot, { maxW: 1080, maxH: 620, frame: "glow", markColor: C.lima, note: s.note, noteFont: "Inter" })}</div>
    ${pie(s.n < total ? "<b>Seguí</b> →" : "")}</div>`;
}

// ─── Mostrador (la app en el aparato real, sobre el mostrador; con "antes" en papel) ───
const MOSTRADOR_CSS = `
body{background:linear-gradient(#efe9da,#e6dfcb 62%,transparent 62%),linear-gradient(180deg,#a8683a 62%,#8d522a 63%,#7a4522);color:${C.tinta}}
body::before{content:"";position:absolute;left:0;right:0;top:0;height:62%;opacity:.35;background-image:linear-gradient(90deg,rgba(0,0,0,.05) 1px,transparent 1px),linear-gradient(rgba(0,0,0,.05) 1px,transparent 1px);background-size:90px 90px}
body::after{content:"";position:absolute;left:0;right:0;top:62%;bottom:0;opacity:.18;background:repeating-linear-gradient(90deg,transparent 0 46px,rgba(0,0,0,.35) 47px,transparent 49px 130px)}
.pag{position:absolute;inset:58px 64px 54px;display:flex;flex-direction:column;z-index:2}
.cab{display:flex;justify-content:space-between;align-items:center}
.marca{display:flex;align-items:center;gap:14px;font:800 32px Inter;color:${C.oscuro}}.marca img{width:54px;height:54px;border-radius:14px}
.pg{font:800 22px Inter;letter-spacing:.14em;color:${C.tinta2}}.pg b{color:${C.verde}}
.chip{align-self:flex-start;margin-top:40px;background:${C.verde};color:#fff;font:800 21px Inter;letter-spacing:.14em;padding:11px 18px;border-radius:999px}
.tit{font:900 76px/1.02 Inter;letter-spacing:-.04em;margin-top:18px;max-height:240px;color:${C.oscuro}}
.hl{background:linear-gradient(transparent 58%,${C.resaltador} 58% 92%,transparent 92%);padding:0 6px}
.sub{font:600 32px/1.3 Inter;color:${C.tinta2};margin-top:16px;max-height:128px}
.zona{flex:1;position:relative;display:flex;align-items:flex-end;justify-content:center;gap:34px;padding-bottom:40px}
.monitor{position:relative;background:#16191a;border-radius:26px;padding:22px 22px 30px;box-shadow:0 40px 60px -26px rgba(0,0,0,.65)}
.monitor .scr{background:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center}.monitor .shot img{border-radius:8px}
.monitor .note{font:800 30px Inter!important;background:#fff;color:${C.verde}!important;padding:10px 20px;border-radius:999px;transform:translateX(-50%) rotate(-2deg);box-shadow:0 10px 20px -10px rgba(0,0,0,.5);z-index:5}
.monitor::after{content:"";position:absolute;left:50%;bottom:-62px;width:150px;height:64px;transform:translateX(-50%);background:linear-gradient(#2a2e30,#151718);clip-path:polygon(28% 0,72% 0,86% 100%,14% 100%)}
.phone{position:relative;background:#111;border-radius:64px;padding:20px;box-shadow:0 46px 60px -24px rgba(0,0,0,.7),inset 0 0 0 3px #333;transform:rotate(-3deg)}
.phone .scr{width:430px;height:800px;background:#f4f6f5;border-radius:46px;overflow:hidden;display:flex;align-items:center;justify-content:center}
.phone .isla{position:absolute;top:34px;left:50%;width:120px;height:32px;background:#111;border-radius:20px;transform:translateX(-50%);z-index:3}
.ahora{position:absolute;top:-26px;right:-18px;background:${C.lima};color:${C.oscuro};font:900 26px Inter;letter-spacing:.12em;padding:10px 18px;border-radius:12px;transform:rotate(4deg);z-index:4;box-shadow:0 8px 16px -8px rgba(0,0,0,.5)}
.papel{position:absolute;left:-10px;top:0;z-index:6;flex:none;width:290px;min-height:280px;background:#fffdf3;padding:58px 28px 30px;transform:rotate(-6deg);box-shadow:0 22px 30px -16px rgba(0,0,0,.55);background-image:repeating-linear-gradient(transparent 0 47px,#cfe0f1 47px 49px);margin-bottom:24px}
.papel::before{content:"ANTES";position:absolute;top:14px;left:24px;font:900 22px Inter;letter-spacing:.14em;color:#c0392b}
.papel.abajo{top:auto;bottom:40px}.zona.concel .phone{margin-left:250px}
.papel .letra{font:700 46px/1.04 Caveat;color:${C.birome}}
.papel svg{position:absolute;left:10px;top:40%;width:280px;height:80px}
.pie{display:flex;justify-content:space-between;align-items:center;font:700 24px Inter;color:#f3e3d0;margin-top:8px}.pie b{color:#fff}
.portada .tit{font-size:104px;line-height:.98;max-height:400px}
.cartel{align-self:center;width:820px;margin-top:60px;background:#d9b98c;border-radius:10px;padding:34px 70px 44px;transform:rotate(-2deg);box-shadow:0 30px 40px -20px rgba(0,0,0,.6);text-align:center}
.cartel small{display:block;font:700 54px Caveat;color:${C.tinta}}.cartel b{display:block;white-space:nowrap;font:700 170px/1.1 Caveat;color:#b3261e;padding:0 10px}
.cierre .tit{margin-top:70px;text-align:center;font-size:88px}`;

/** El aparato con la captura adentro: monitor para lo de la PC, celular para lo del celular */
function device(shot, s, { big = false } = {}) {
  if (!shot) return "";
  const ink = { markColor: C.fibra, noteColor: C.verde, note: s.note || "", noteFont: "Inter" };
  if (shot.device === "cel") {
    // En el celular la pantalla recorta lo que sobresale: sin nota, solo el óvalo
    return `<div class="phone"><div class="isla"></div>${s.antes ? `<div class="ahora">AHORA</div>` : ""}<div class="scr">${shotBlock(shot, { maxW: 430, maxH: 800, frame: "card", ...ink, note: "" })}</div></div>`;
  }
  const maxW = big ? 900 : 880, maxH = s.antes ? 420 : 560;
  return `<div class="monitor">${s.antes ? `<div class="ahora">AHORA</div>` : ""}<div class="scr">${shotBlock(shot, { maxW, maxH, frame: "card", ...ink, notePlace: "above" })}</div></div>`;
}
function papel(text, shot) {
  return `<div class="papel${shot && shot.device === "cel" ? " abajo" : ""}"><div class="letra">${esc(plainText(text))}</div><svg viewBox="0 0 280 80"><path d="M6 60 C 80 20, 180 70, 274 18" stroke="#c0392b" stroke-width="7" fill="none" stroke-linecap="round"/></svg></div>`;
}

function mostradorSlide(s, ctx, shot) {
  const total = ctx.steps.length;
  const head = `<div class="cab"><div class="marca"><img src="${logo()}">Ventra</div><div class="pg">${s.role === "paso" ? `<b>${s.n}</b> / ${total}` : ""}</div></div>`;
  const pie = (t) => `<div class="pie"><span>${t}</span><span>ventra.store</span></div>`;
  if (s.role === "portada") {
    return `<div class="pag portada">${head}<div class="chip">${esc(ctx.kicker || "EN EL MOSTRADOR")}</div><div class="tit" data-fit="56">${marked(s.title)}</div>
      ${s.sub ? `<div class="sub" data-fit="24">${marked(s.sub)}</div>` : ""}<div class="zona${s.antes && shot && shot.device === "cel" ? " concel" : ""}">${s.antes ? papel(s.antes, shot) : ""}${device(shot, s, { big: true })}</div>${pie("<b>Deslizá</b> →")}</div>`;
  }
  if (s.role === "cierre") {
    return `<div class="pag cierre">${head}<div class="tit" data-fit="50">${marked(s.title || "Comentá")}</div>
      <div class="cartel"><small>comentá</small><b data-fit="80">${esc(plainText(s.keyword || "CAJA").toUpperCase())}</b></div>
      ${s.sub ? `<div class="sub" style="text-align:center;margin-top:44px" data-fit="24">${marked(s.sub)}</div>` : ""}<div style="flex:1"></div>${pie("Probalo <b>gratis 7 días</b>")}</div>`;
  }
  return `<div class="pag">${head}<div class="chip">${esc(`${ctx.kicker || "PASO"} ${s.n}`)}</div><div class="tit" data-fit="40">${marked(s.title)}</div>
    ${s.sub ? `<div class="sub" data-fit="22">${marked(s.sub)}</div>` : ""}<div class="zona${s.antes && shot && shot.device === "cel" ? " concel" : ""}">${s.antes ? papel(s.antes, shot) : ""}${device(shot, s)}</div>
    ${pie(s.n < total ? "<b>Seguí</b> →" : "")}</div>`;
}

const STYLES = {
  ticket: { css: TICKET_CSS, slide: ticketSlide },
  libreta: { css: LIBRETA_CSS + COVER_CSS, slide: libretaSlide },
  pantalla: { css: PANTALLA_CSS, slide: pantallaSlide },
  mostrador: { css: MOSTRADOR_CSS, slide: mostradorSlide },
};

/**
 * HTML de cada lámina de un carrusel.
 * design = { style, kicker, totalLabel, totalValue, slides: [{ role, title, sub, foco, note, short, keyword, antes }] }
 * shots: Map foco → resultado de shots.crop (las que falten salen sin captura)
 */
function carouselHtml(design, shots) {
  // Afiche por rubro: una sola imagen (social/rubros.js)
  if (design.style === "rubro") {
    const p = rubros.poster(design.slides[0] || {}, design.rubro, { esc, marked, logo });
    return [doc(p.css, p.body)];
  }
  const st = STYLES[design.style] || STYLES.ticket;
  const steps = design.slides.filter((s) => s.role === "paso");
  let n = 0;
  const ctx = { kicker: design.kicker, steps, total: design.slides.length, seed: String(design.slides[0] && design.slides[0].title), totalLabel: design.totalLabel, totalValue: design.totalValue, cover: design.cover, coverText: design.coverText };
  return design.slides.map((s) => {
    const slide = { ...s, n: s.role === "paso" ? ++n : 0 };
    const shot = s.foco ? shots.get(s.foco) || null : null;
    if (s.role === "portada" && design.cover === "celular") return doc(VERDE_CSS, verdePortada(slide, shot));
    return doc(st.css, st.slide(slide, ctx, shot));
  });
}

/** El mismo afiche por rubro, en formato historia (1080×1920) */
function rubroStoryHtml(design) {
  const p = rubros.poster(design.slides[0] || {}, design.rubro, { esc, marked, logo }, true);
  return doc(p.css, p.body);
}

/** Familia visual de una pieza para la grilla del perfil (social/grilla.js) */
const familyOf = (design) => !design ? "otro" : design.style === "rubro" ? "afiche" : design.cover === "celular" ? "verde" : "libreta";

module.exports = { familyOf, COVERS, rubroStoryHtml, STORY_H: 1920, carouselHtml, STYLES: Object.keys(STYLES), W, H, plainText };
