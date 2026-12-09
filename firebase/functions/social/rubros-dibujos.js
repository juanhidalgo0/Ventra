// Dibujos de los afiches por rubro (social/rubros.js): un objeto del oficio por rubro, en SVG de 1080×640.
const F = { m: "font-family='JetBrains Mono'", c: "font-family='Caveat'" };
const t = (x, y, s, size, fill, extra = "") => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${/font-family/.test(extra) ? "" : "font-family='Inter'"} ${/font-weight/.test(extra) ? "" : 'font-weight="800"'} ${extra}>${s}</text>`;
const r = (x, y, w, h, fill, rx = 0, extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
const mid = 'text-anchor="middle"';
const SH = 'filter="url(#sh)"';
const tag = (x, y, s, bg, fg, rot = -4, size = 40) => {
  const w = s.length * size * 0.58 + 60;
  return `<g transform="translate(${x} ${y}) rotate(${rot})" ${SH}>${r(0, 0, w, size * 1.9, bg, 16)}${t(w / 2, size * 1.3, s, size, fg, mid)}</g>`;
};

module.exports = {
  cuaderno: () => {
    const rows = [["Marta", "4.200"], ["El de la moto", "11.500"], ["Cacho", "7.800"], ["Romi, vuelve el lunes", "2.350"]];
    return `<g transform="translate(150 20) rotate(-3)">${r(0, 0, 760, 680, "#fffdf4", 10, SH)}${Array.from({ length: 6 }, (_, i) => r(0, 142 + i * 104, 760, 3, "#bcd5ea")).join("")}${r(96, 0, 4, 680, "#e58a8a")}
    ${rows.map(([a, b], i) => t(130, 128 + i * 104, a, 66, "#1d4fbf", `${F.c} font-weight="700"`) + t(720, 128 + i * 104, b, 66, "#1d4fbf", `${F.c} font-weight="700" text-anchor="end"`)).join("")}</g>${tag(470, 455, "Te deben $25.850", "#0b3d2c", "#e3ef9a", 4, 50)}`;
  },

  gondola: () => {
    const it = [["YERBA 1 KG", "4.350", "4.890", "#3f8f4a"], ["ACEITE 900", "2.700", "3.120", "#e7b92f"], ["FIDEOS 500", "1.250", "1.390", "#2f6fb3"]];
    return it.map(([, , , c], i) => [0, 1, 2].map((k) => {
      const x = 60 + i * 335 + k * 100;
      return r(x, 20, 92, 270, c, 12) + r(x, 100, 92, 90, "#fff", 0, 'opacity=".88"') + r(x + 20, 128, 52, 10, c, 5) + r(x + 20, 152, 34, 10, c, 5);
    }).join("")).join("") + r(0, 288, 1080, 66, "#5b2416") + r(0, 288, 1080, 14, "#7d3826")
      + it.map(([n, a, b], i) => {
        const x = 45 + i * 340;
        return `<g transform="rotate(${[-2, 1.5, -1][i]} ${x + 155} 440)">${r(x, 320, 310, 240, "#fff", 12, SH)}${t(x + 155, 376, n, 32, "#222", mid)}${t(x + 155, 432, "$" + a, 42, "#8a8a8a", mid)}<path d="M${x + 85} 420 l140 -4" stroke="#d63a3a" stroke-width="7"/>${t(x + 155, 526, "$" + b, 76, "#167160", mid + ' font-weight="900" letter-spacing="-3"')}</g>`;
      }).join("");
  },

  balanza: () => `${r(150, 440, 780, 140, "#d8dde0", 24, SH)}${r(110, 250, 860, 34, "#f4f6f7", 17, SH)}<path d="M490 284h100v156h-100z" fill="#b9c1c6"/>
    <path d="M240 250c-20-70 60-120 150-104 50-60 180-50 210 10 90-30 190 20 180 94z" fill="#cf4a3f"/><path d="M300 212c40-30 70 20 120-6s80 10 130-8 90 14 160-10M380 178c30 10 60-10 90 4M590 172c30 6 60-6 90 8" stroke="#f9ddd2" stroke-width="13" fill="none" stroke-linecap="round"/>
    ${r(310, 330, 460, 210, "#10241d", 20, SH)}${t(540, 406, "CORTÁ", 36, "#7fb59b", mid + " " + F.m)}${t(540, 506, "633 g", 104, "#d9f99d", mid + " " + F.m)}`,

  cajon: () => {
    const veg = (x, y, c) => Array.from({ length: 12 }, (_, i) => {
      const cx = x + (i % 6) * 72, cy = y - 50 + Math.floor(i / 6) * 50 - (i % 2) * 22;
      return `<circle cx="${cx}" cy="${cy}" r="48" fill="${c}" stroke="rgba(0,0,0,.12)" stroke-width="4"/><ellipse cx="${cx - 14}" cy="${cy - 16}" rx="12" ry="8" fill="#fff" opacity=".35"/>`;
    }).join("");
    const box = (x) => [0, 1, 2].map((k) => r(x, 360 + k * 82, 470, 68, k % 2 ? "#c99a5f" : "#d6aa70", 6, 'stroke="#a67a43" stroke-width="3"')).join("") + r(x + 10, 340, 30, 270, "#b58449") + r(x + 430, 340, 30, 270, "#b58449");
    const sign = (x, n, p, rot) => `<g transform="rotate(${rot} ${x} 200)">${r(x - 7, 120, 14, 260, "#8b6234")}${r(x - 160, 10, 320, 200, "#ffec3d", 8, SH)}${t(x, 88, n, 70, "#111", mid + ` ${F.c} font-weight="700"`)}${t(x, 178, p, 100, "#d1172d", mid + ` ${F.c} font-weight="700"`)}</g>`;
    return sign(280, "papa", "$2.000", -4) + sign(800, "tomate", "$3.000", 3) + veg(100, 340, "#c9a063") + veg(620, 340, "#e0412e") + box(45) + box(565);
  },

  tornillos: () => ["8×1", "8×1½", "8×2", "10×1", "10×1½", "10×2", "6×1", "6×¾", "T1", "T2", "Fix 6", "Fix 8"].map((l, i) => {
    const x = 60 + (i % 4) * 245, y = 10 + Math.floor(i / 4) * 195, on = i === 5;
    return r(x, y, 225, 178, on ? "#ffd84d" : "#2b4458", 14, on ? SH : "") + r(x + 14, y + 16, 197, 66, "#fff", 8) + t(x + 112, y + 64, l, 42, "#16242f", mid) + r(x + 72, y + 112, 80, 24, on ? "#8a6a00" : "#16242f", 12);
  }).join("") + tag(330, 350, "Este: quedan 340", "#fff", "#16242f", -3, 46),

  etiquetas: () => [["S", 3, -8], ["M", 1, -2], ["L", 5, 4], ["XL", 2, 8]].map(([s, n, rot], i) => {
    const x = 62 + i * 246, on = s === "M";
    return `<path d="M${x + 110} 130 C${x + 80} 60 ${x + 150} 30 ${x + 120} -10" stroke="#fff" stroke-width="5" fill="none"/><g transform="rotate(${rot} ${x + 110} 120)"><path d="M${x + 40} 90h140l40 50v390a18 18 0 0 1-18 18H${x + 18}a18 18 0 0 1-18-18V140z" fill="${on ? "#ffe27a" : "#fffaf0"}" ${SH}/><circle cx="${x + 110}" cy="136" r="18" fill="#7a2f4b"/>${t(x + 110, 330, s, s.length > 1 ? 120 : 150, "#2a1620", mid + ' font-weight="900"')}${r(x + 30, 380, 160, 4, "#2a1620")}${t(x + 110, 446, n === 1 ? "queda 1" : "quedan " + n, 38, "#2a1620", mid)}</g>`;
  }).join(""),

  cajas: () => {
    const b = (x, y, l, n) => `${r(x, y, 460, 270, "#cf9f63", 8, SH)}${r(x + 90, y, 68, 270, "#e4c08c")}${r(x + 200, y + 110, 240, 136, "#fff", 6)}${t(x + 320, y + 168, l, 32, "#222", mid)}${t(x + 320, y + 222, n, 38, "#167160", mid)}`;
    return b(60, 330, "ZONA NORTE", "12 bultos") + b(550, 330, "CENTRO", "30 bultos") + b(310, 50, "ZONA SUR", "8 bultos") + tag(650, 10, "Remito listo", "#e3ef9a", "#0b3d2c", 5, 44);
  },

  comanda: () => `${[[90, "MESA 4", ["2 ñoquis", "1 flan"], -2], [395, "MESA 7", ["2 milas", "1 SIN SAL", "1 vino"], 1.5], [700, "MESA 12", ["1 bife", "1 ensal."], -1]].map(([x, m, l, rot]) => `<g transform="rotate(${rot} ${x + 140} 40)">${r(x, 24, 290, 540, "#fffdf6", 4, SH)}${t(x + 145, 130, m, 56, "#111", mid + " " + F.m)}${r(x + 24, 156, 242, 4, "#111")}${l.map((z, i) => t(x + 28, 236 + i * 76, z, 42, z === "1 SIN SAL" ? "#d1172d" : "#333", F.m)).join("")}</g>`).join("")}${r(40, 4, 1000, 56, "#c7ccd0", 10, SH)}`,

  pizza: () => `<g transform="rotate(-4 340 320)">${r(40, 40, 600, 570, "#f0d3a2", 18, SH)}<circle cx="340" cy="320" r="250" fill="#d48a3a"/><circle cx="340" cy="320" r="222" fill="#f6cc5c"/>${[[240, 200], [415, 190], [480, 320], [300, 360], [200, 360], [390, 460], [270, 470]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="38" fill="#c8362b"/><circle cx="${x - 8}" cy="${y - 8}" r="10" fill="#e36a52"/>`).join("")}<path d="M340 70V570M123 195l434 250M123 445l434-250" stroke="#b9772c" stroke-width="5"/></g>
    <g transform="rotate(3 800 300)">${r(580, 20, 450, 560, "#fff", 28, SH)}<path d="M580 110V48a28 28 0 0 1 28-28h394a28 28 0 0 1 28 28v62z" fill="#1faa59"/>${t(612, 82, "Pedido nuevo", 44, "#fff")}${[["1 Muzza grande", 184], ["6 empanadas", 242], ["1 Coca 1,5", 300]].map(([s, y]) => t(612, y, s, 42, "#222", 'font-weight="600"')).join("")}${r(612, 332, 386, 4, "#ddd")}${t(612, 392, "Envío: Belgrano 450", 35, "#555", 'font-weight="600"')}${t(612, 446, "Paga en efectivo", 35, "#555", 'font-weight="600"')}${t(612, 534, "$24.300", 70, "#111", 'font-weight="900"')}</g>`,

  mensajes: () => [["precio?", 60, 10, -2], ["hola, hay stock?", 90, 120, 1], ["info", 60, 230, -1], ["en qué colores?", 80, 340, 2], ["precio x favor", 60, 470, -2]].map(([s, x, y, rot]) => `<g transform="rotate(${rot} ${x} ${y})">${r(x, y, s.length * 23 + 70, 86, "#fff", 40, SH)}${t(x + 34, y + 57, s, 42, "#333", 'font-weight="600"')}</g>`).join("")
    + `<g transform="rotate(4 790 300)">${r(590, 10, 400, 600, "#111", 54, SH)}${r(608, 28, 364, 564, "#fff", 40)}${t(640, 100, "Tu tienda", 42, "#111")}${["#f4a6b8", "#9ac7e8", "#f3d27a", "#a8d5a2"].map((c, k) => { const x = 634 + (k % 2) * 162, y = 128 + (k >> 1) * 178; return r(x, y, 150, 114, c, 16) + t(x, y + 150, ["$18.500", "$22.000", "$9.900", "$31.000"][k], 32, "#111"); }).join("")}${r(634, 494, 312, 72, "#167160", 36)}${t(790, 543, "Hacer pedido", 36, "#fff", mid)}</g>`,

  poste: () => `<defs><pattern id="pl" width="120" height="120" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">${r(0, 0, 120, 120, "#fff")}${r(0, 0, 120, 40, "#c62828")}${r(0, 60, 120, 40, "#1c4f9c")}</pattern></defs>${r(130, 50, 160, 500, "url(#pl)")}${r(130, 50, 40, 500, "#fff", 0, 'opacity=".28"')}${r(110, 0, 200, 60, "#9aa3a9", 30, SH)}${r(110, 540, 200, 60, "#9aa3a9", 30, SH)}`
    + [["10:00", "Nico", 1], ["10:45", "Tomi", 1], ["11:30", "Libre", 0], ["12:15", "Fede", 1]].map(([h, n, on], i) => `${r(390, 4 + i * 152, 630, 130, on ? "#22262b" : "#ffd84d", 22, SH)}${t(424, 90 + i * 152, h, 58, on ? "#fff" : "#22262b", F.m)}${t(660, 90 + i * 152, n, 54, on ? "#cfd5da" : "#22262b")}${on ? `<path d="M930 ${70 + i * 152}l18 18 36-40" stroke="#7bd88f" stroke-width="10" fill="none" stroke-linecap="round"/>` : ""}`).join(""),

  unas: () => [["9:00", "#e4395f", 220], ["10:30", "#d6336c", 100], ["12:00", "#7a1f4d", 40], ["14:00", "#ef6f8e", 95], ["16:30", "#a4133c", 250]].map(([h, c, y], i) => {
    const x = 50 + i * 198;
    return `<path d="M${x} 660V${y + 140}a92 92 0 0 1 184 0V660z" fill="${i % 2 ? "#e3ae89" : "#e9b996"}"/><path d="M${x + 22} ${y + 190}V${y + 70}c0-70 38-110 70-110s70 40 70 110v120a70 40 0 0 1-140 0z" fill="${c}" ${SH}/><path d="M${x + 46} ${y + 30}v70" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity=".5"/>${t(x + 92, y + 172, h, 44, "#fff", mid)}`;
  }).join(""),

  flash: () => `<g transform="rotate(-2 540 300)">${r(90, 0, 900, 600, "#f3e6c8", 6, SH)}${r(112, 22, 856, 556, "none", 0, 'stroke="#1a1a1a" stroke-width="6"')}
    <g transform="translate(250 62)" stroke="#1a1a1a" stroke-width="9" stroke-linejoin="round"><path d="M40 150h80l-12 250-28 70-28-70z" fill="#cfd8d6"/><path d="M80 160v270"/><path d="M-30 120q110 34 220 0v36q-110 34-220 0z" fill="#e0a526"/><path d="M56 10h48v115H56z" fill="#b3261e"/><circle cx="80" cy="2" r="24" fill="#e0a526"/><path d="M-20 290c60-60 140 60 200 0v60c-60 60-140-60-200 0z" fill="#b3261e"/></g>
    <g transform="translate(690 210)" stroke="#1a1a1a" stroke-width="9" stroke-linejoin="round"><path d="M0 190C-230 50-150-160 0-60 150-160 230 50 0 190z" fill="#b3261e"/><path d="M-230 0h460l-44 46 44 46h-460l44-46z" fill="#f3e6c8"/></g>${t(690, 275, "SÁB 15 H", 56, "#1a1a1a", mid + ' font-weight="900"')}</g>
    <g transform="translate(470 490) rotate(-7)">${r(0, 0, 490, 124, "#f3e6c8", 12, 'stroke="#17734a" stroke-width="10"')}${t(245, 85, "SEÑA PAGADA", 62, "#17734a", mid + ' font-weight="900"')}</g>`,

  cancha: () => `${r(40, 10, 1000, 590, "#2c8a43", 10, SH)}${Array.from({ length: 5 }, (_, i) => r(40 + i * 200, 10, 100, 590, "#349a4e")).join("")}<g fill="none" stroke="#fff" stroke-width="7">${r(64, 34, 952, 542, "none")}<path d="M540 34v542M64 170h130v270H64M1016 170H886v270h130"/><circle cx="540" cy="305" r="112"/></g>
    ${[["20 h", "Vecinos FC", "SEÑADO", 75], ["21 h", "Los del jueves", "PAGADO", 390], ["22 h", "Reservá", "LIBRE", 705]].map(([h, n, e, x], i) => `${r(x, 145, 300, 320, i === 2 ? "#ffe27a" : "#fff", 26, SH)}${t(x + 150, 258, h, 108, "#123d20", mid + ' font-weight="900" letter-spacing="-4"')}${t(x + 150, 328, n, 38, "#33503c", mid)}${r(x + 50, 362, 200, 66, i === 2 ? "#123d20" : "#dff3e3", 33)}${t(x + 150, 407, e, 34, i === 2 ? "#ffe27a" : "#1b7a3a", mid)}`).join("")}`,

  autos: () => {
    const car = (y, c, p, e, ec) => `<g transform="translate(40 ${y})"><path d="M30 130c4-34 20-42 60-50l80-62c12-10 24-14 44-14h130c30 0 44 8 62 28l44 46c60 8 80 16 84 60v36H30z" fill="${c}" ${SH}/><path d="M184 74l54-42c6-5 12-7 22-7h24v49zM300 25h46c18 0 26 6 34 16l30 33H300z" fill="#17323f"/><circle cx="140" cy="176" r="46" fill="#1a1a1a"/><circle cx="140" cy="176" r="20" fill="#ccc"/><circle cx="424" cy="176" r="46" fill="#1a1a1a"/><circle cx="424" cy="176" r="20" fill="#ccc"/>${r(206, 104, 160, 56, "#fff", 8)}${t(286, 144, p, 34, "#111", mid + " " + F.m)}</g>${r(640, y + 60, 360, 110, ec, 55, SH)}${t(820, y + 133, e, 50, "#0f2b38", mid)}`;
    return car(30, "#e8503a", "AC 482", "Lavando", "#bfe6f5") + [[90, 90, 30], [130, 50, 38], [200, 34, 26], [440, 50, 32], [520, 100, 40], [330, 22, 28], [70, 190, 34], [560, 190, 30]].map(([x, y, s]) => `<circle cx="${x}" cy="${y + 20}" r="${s}" fill="#fff" opacity=".94"/>`).join("") + car(330, "#f3c236", "AF 119", "¡Ya está!", "#d9f99d");
  },

  noche: () => `<circle cx="300" cy="300" r="260" fill="#fffaf2" stroke="#3a2140" stroke-width="16" ${SH}/>${Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6, p = (k) => `${(300 + Math.sin(a) * k).toFixed(0)} ${(300 - Math.cos(a) * k).toFixed(0)}`; return `<path d="M${p(212)}L${p(234)}" stroke="#3a2140" stroke-width="10" stroke-linecap="round"/>`; }).join("")}<path d="M300 300L228 176M300 300V110" stroke="#3a2140" stroke-width="18" stroke-linecap="round"/><circle cx="300" cy="300" r="18" fill="#e4572e"/>
    ${[["Color y corte", "Vie 10:00"], ["Brushing", "Vie 14:30"], ["Alisado", "Sáb 9:00"]].map(([a, b], i) => r(480, 30 + i * 190, 540, 164, "#fff", 28, SH) + t(516, 102 + i * 190, a, 52, "#3a2140") + t(516, 160 + i * 190, b + " · reservado", 38, "#8a3a68", 'font-weight="600"')).join("")}`,

  sillas: () => [0, 1, 2, 3].map((i) => {
    const x = 55 + i * 250, e = i === 2, c = e ? "none" : "#f4f1e8", st = e ? 'stroke="#f4f1e8" stroke-width="6" stroke-dasharray="18 14"' : SH;
    return `<path d="M${x + 30} 395v170M${x + 190} 395v170" stroke="${e ? "#f4f1e8" : "#c9b37e"}" stroke-width="${e ? 6 : 16}" ${e ? 'stroke-dasharray="18 14"' : ""}/>${r(x + 10, 70, 200, 240, c, 30, st)}${r(x, 325, 220, 74, c, 24, st)}${t(x + 110, 212, ["9:00", "9:30", "10:00", "10:30"][i], 54, e ? "#ffe27a" : "#1c4a5c", mid)}`;
  }).join("") + tag(460, 460, "¿Dónde está?", "#ffe27a", "#16303c", -5, 46),

  collar: () => `<path d="M-20 10C200 240 880 240 1100 10" fill="none" stroke="#d8483f" stroke-width="72"/><path d="M-20 10C200 240 880 240 1100 10" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="16 14" opacity=".7"/><circle cx="540" cy="226" r="36" fill="none" stroke="#e8e8e8" stroke-width="16"/>${r(300, 250, 480, 360, "#f0c64a", 180, SH)}${r(322, 272, 436, 316, "none", 158, 'stroke="#c99a22" stroke-width="6"')}${t(540, 400, "TOTO", 110, "#5a3d00", mid + ' font-weight="900"')}${t(540, 476, "Baño y corte", 46, "#5a3d00", mid)}${t(540, 540, "Jue 16:00", 52, "#5a3d00", mid)}`,
};
