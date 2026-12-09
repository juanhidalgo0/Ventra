import { DOTS } from './escposTicket';
import type { TicketWidth } from './ticketLook';

/**
 * Papel de la térmica dibujado a mano, punto por punto: letra grande y negra, sin depender del
 * HTML de la pantalla. Se usa para las comandas y la cuenta de la mesa: salen iguales en
 * cualquier PC e impresora, y las eñes y los acentos siempre bien.
 */
type Op = { h: number; draw: (ctx: CanvasRenderingContext2D, y: number) => void };
export type Size = 'chica' | 'normal' | 'media' | 'grande' | 'gigante';

/** Alto de la letra en puntos del cabezal (203 por pulgada: 24 puntos = 3 mm) */
const SIZES: Record<TicketWidth, Record<Size, number>> = {
  80: { chica: 22, normal: 26, media: 32, grande: 42, gigante: 72 },
  58: { chica: 20, normal: 24, media: 28, grande: 36, gigante: 56 },
};
const FONT = `Arial, "Helvetica Neue", Helvetica, sans-serif`;
const INK = '#000';

interface Style { size?: Size; bold?: boolean; align?: 'left' | 'center' | 'right'; indent?: number; strike?: boolean }

export class ThermalPaper {
  readonly w: number;
  private ops: Op[] = [];
  private measure = document.createElement('canvas').getContext('2d')!;
  constructor(readonly width: TicketWidth) { this.w = DOTS[width]; }

  private font(s: Style) { return `${s.bold === false ? 600 : 800} ${SIZES[this.width][s.size || 'normal']}px ${FONT}`; }
  private px(s: Style) { return SIZES[this.width][s.size || 'normal']; }

  /** Parte el texto para que entre en `max` puntos; una palabra larguísima se corta */
  private wrap(text: string, font: string, max: number): string[] {
    this.measure.font = font;
    const fits = (t: string) => this.measure.measureText(t).width <= max;
    const out: string[] = [];
    for (const para of String(text ?? '').split('\n')) {
      let line = '';
      for (let word of para.split(/[ \t]+/).filter(Boolean)) {
        if (fits(line ? `${line} ${word}` : word)) { line = line ? `${line} ${word}` : word; continue; }
        if (line) out.push(line);
        while (!fits(word) && word.length > 1) {
          let n = word.length - 1;
          while (n > 1 && !fits(word.slice(0, n))) n--;
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        line = word;
      }
      if (line) out.push(line);
    }
    return out;
  }

  text(text: string, s: Style = {}) {
    const font = this.font(s), px = this.px(s), x0 = s.indent || 0;
    for (const line of this.wrap(text, font, this.w - x0)) {
      const h = Math.round(px * 1.22);
      this.ops.push({ h, draw: (ctx, y) => {
        ctx.font = font; ctx.fillStyle = INK; ctx.textBaseline = 'middle';
        ctx.textAlign = s.align || 'left';
        const x = s.align === 'center' ? this.w / 2 : s.align === 'right' ? this.w : x0;
        ctx.fillText(line, x, y + h / 2);
        if (s.strike) ctx.fillRect(x0, y + h / 2 - 2, ctx.measureText(line).width, 4);
      } });
    }
    return this;
  }

  /** Franja negra con letra blanca (el título de la comanda) */
  banner(text: string, s: Style = {}) {
    const font = this.font(s), px = this.px(s), pad = Math.round(px * 0.28);
    const lines = this.wrap(text, font, this.w - 24);
    const lh = Math.round(px * 1.12), h = lines.length * lh + pad * 2;
    this.ops.push({ h, draw: (ctx, y) => {
      ctx.fillStyle = INK; ctx.fillRect(0, y, this.w, h);
      ctx.font = font; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      lines.forEach((l, i) => ctx.fillText(l, this.w / 2, y + pad + lh * i + lh / 2));
    } });
    return this;
  }

  /** Dos puntas: a la izquierda el nombre (sigue abajo si no entra) y a la derecha el importe */
  row(left: string, right: string, s: Style = {}) {
    const font = this.font(s), px = this.px(s), h = Math.round(px * 1.25), x0 = s.indent || 0;
    this.measure.font = font;
    const rw = right ? this.measure.measureText(right).width + 16 : 0;
    const lines = this.wrap(left, font, Math.max(this.w * 0.35, this.w - rw - x0));
    (lines.length ? lines : ['']).forEach((l, i) => this.ops.push({ h, draw: (ctx, y) => {
      ctx.font = font; ctx.fillStyle = INK; ctx.textBaseline = 'middle';
      ctx.textAlign = 'left'; ctx.fillText(l, x0, y + h / 2);
      if (i === 0 && right) { ctx.textAlign = 'right'; ctx.fillText(right, this.w, y + h / 2); }
    } }));
    return this;
  }

  /** Cantidad grande a la izquierda y el plato al lado, alineado aunque ocupe varios renglones */
  item(qty: string, name: string, s: Style = {}) {
    const font = this.font(s), px = this.px(s), h = Math.round(px * 1.16);
    this.measure.font = font;
    const x0 = Math.max(Math.round(px * 1.5), Math.ceil(this.measure.measureText(qty).width + px * 0.4));
    this.wrap(name, font, this.w - x0).forEach((l, i) => this.ops.push({ h, draw: (ctx, y) => {
      ctx.font = font; ctx.fillStyle = INK; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      if (i === 0) ctx.fillText(qty, 0, y + h / 2);
      ctx.fillText(l, x0, y + h / 2);
      if (s.strike) ctx.fillRect(x0, y + h / 2 - 2, ctx.measureText(l).width, 4);
    } }));
    return x0;
  }

  /** Aclaración del plato con una barra al costado, para que el cocinero no se la saltee */
  note(text: string, x0: number, s: Style = {}) {
    const st: Style = { size: 'media', ...s };
    const font = this.font(st), h = Math.round(this.px(st) * 1.2);
    for (const l of this.wrap(text, font, this.w - x0 - 18)) this.ops.push({ h, draw: (ctx, y) => {
      ctx.fillStyle = INK; ctx.fillRect(x0, y, 6, h);
      ctx.font = font; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(l, x0 + 18, y + h / 2);
    } });
    return this;
  }

  line(dashed = false) {
    this.ops.push({ h: 18, draw: (ctx, y) => {
      ctx.fillStyle = INK;
      if (!dashed) { ctx.fillRect(0, y + 8, this.w, 3); return; }
      for (let x = 0; x < this.w; x += 16) ctx.fillRect(x, y + 8, 9, 2);
    } });
    return this;
  }

  space(h = 12) { this.ops.push({ h, draw: () => undefined }); return this; }

  image(img: CanvasImageSource, iw: number, ih: number, maxW: number, maxH: number) {
    const k = Math.min(maxW / iw, maxH / ih, 1), w = Math.round(iw * k), h = Math.round(ih * k);
    this.ops.push({ h: h + 8, draw: (ctx, y) => ctx.drawImage(img, (this.w - w) / 2, y, w, h) });
    return this;
  }

  toCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.w;
    c.height = Math.max(1, this.ops.reduce((t, o) => t + o.h, 0) + 8);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    let y = 4;
    for (const o of this.ops) { o.draw(ctx, y); y += o.h; }
    return c;
  }
}
