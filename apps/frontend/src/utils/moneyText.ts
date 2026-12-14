/**
 * Montos escritos a mano con puntos de miles: "1.250.000,50".
 *
 * Mientras se escribe, los puntos los pone el campo (miles) y la coma es el decimal.
 * Muchos teclados (el numérico de la PC, el del celular) solo tienen punto: un punto
 * que la persona TIPEA se toma como coma decimal. Antes, en los campos type="number",
 * "741." se volvía 741 y el punto desaparecía.
 */

/** Ya está como lo deja el campo: "1.500", "1.500,5", "0,", "-200". */
const OUR_FORMAT = /^-?(\d{1,3}(\.\d{3})*)?(,\d{0,2})?$/;

/** "1.500" → 1500, "1.500,50" → 1500.5, "10,5" → 10.5, "10.50" → 10.5, "1802.6701" → 1802.6701 */
export function parseMoneyText(v: string | number | null | undefined): number {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const s = String(v ?? '').trim().replace(/[$\s]/g, '');
  if (!s) return 0;
  const normalized = s.includes(',')
    ? s.replace(/\./g, '').replace(',', '.')
    : /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '')
    : /^-?\d*\.\d+$/.test(s) ? s : s.replace(/\./g, '');
  const n = parseFloat(normalized);
  return isNaN(n) ? 0 : n;
}

/** 1500.5 → "1.500,5" (hasta 2 decimales); 0 o vacío → "". */
export function moneyTextOf(n: number | string | null | undefined): string {
  const v = typeof n === 'number' ? n : parseMoneyText(n ?? '');
  if (!v) return '';
  const r = Math.round(v * 100) / 100;
  const neg = r < 0;
  const [int, dec] = Math.abs(r).toFixed(2).split('.');
  const d = dec.replace(/0+$/, '');
  return `${neg ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${d ? `,${d}` : ''}`;
}

/** Lo que muestra el campo para un valor que llega de afuera (un número o "1802.67" de una boleta). */
export function displayMoneyText(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') return moneyTextOf(value);
  return OUR_FORMAT.test(value) ? value : moneyTextOf(value);
}

/**
 * Lo que queda después de una tecla. `raw` es el texto del campo con la tecla ya puesta,
 * `caret` dónde quedó el cursor y `prev` lo que mostraba antes. Devuelve el texto con
 * los puntos de miles y en qué posición va el cursor.
 */
export function editMoneyText(raw: string, caret: number, prev: string, allowNegative = false): { text: string; caret: number } {
  let s = raw;
  let c = caret;
  // Un punto recién tipeado es la coma decimal (si todavía no hay una)
  if (s.length > prev.length && c > 0 && s[c - 1] === '.') {
    const sinEse = s.slice(0, c - 1) + s.slice(c);
    s = sinEse.includes(',') ? sinEse : s.slice(0, c - 1) + ',' + s.slice(c);
    if (sinEse.includes(',')) c -= 1;
  }
  // Pegado o autocompletado: no viene de nuestro formato, se lee entero
  if (!OUR_FORMAT.test(s.replace(/[^\d.,-]/g, '')) && Math.abs(s.length - prev.length) > 1) {
    const text = moneyTextOf(parseMoneyText(s));
    return { text, caret: text.length };
  }
  const neg = allowNegative && s.trimStart().startsWith('-');
  // Cuántos dígitos (y coma) hay antes del cursor, para volver a ponerlo en el mismo lugar
  const before = s.slice(0, c).replace(/[^\d,]/g, '').length;
  let body = s.replace(/[^\d,]/g, '');
  const comma = body.indexOf(',');
  let int = comma >= 0 ? body.slice(0, comma) : body;
  let dec = comma >= 0 ? body.slice(comma + 1).replace(/,/g, '').slice(0, 2) : null;
  int = int.replace(/^0+(?=\d)/, '');
  if (dec !== null && !int) int = '0';
  const intFmt = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const text = `${neg ? '-' : ''}${intFmt}${dec !== null ? `,${dec}` : ''}`;
  // Ubicar el cursor después del mismo número de dígitos
  let seen = 0;
  let pos = neg ? 1 : 0;
  if (before > 0) {
    for (let i = pos; i < text.length; i++) {
      if (/[\d,]/.test(text[i])) seen++;
      if (seen >= before) { pos = i + 1; break; }
      pos = i + 1;
    }
  }
  return { text, caret: Math.min(pos, text.length) };
}
