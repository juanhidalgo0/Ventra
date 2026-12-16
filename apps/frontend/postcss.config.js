import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

/**
 * Monitores grandes (2560×1440 al 100 %): index.css agranda la letra base del html y todo lo que está en rem crece junto.
 * Las clases con medida a mano (text-[13px], w-[300px]) se pasan acá a rem: con la base normal (16 px) miden exactamente igual.
 */
const PROPS = /^(font-size|line-height|(min-|max-)?(width|height)|padding(-.+)?|margin(-.+)?|gap|row-gap|column-gap|grid-template-(columns|rows)|top|right|bottom|left|inset(-.+)?|border-radius)$/;
const pxToRem = () => ({
  postcssPlugin: 'ventra-px-a-rem',
  OnceExit(root) {
    root.walkRules((rule) => {
      if (!rule.selector.includes('\[')) return;
      rule.walkDecls(PROPS, (d) => {
        d.value = d.value.replace(/(-?\d*\.?\d+)px/g, (m, n) => (Math.abs(+n) <= 2 ? m : `${+(+n / 16).toFixed(5)}rem`));
        // En notebooks chicas la base baja a 14 px (index.css): la letra que ya era mínima no se achica más
        const px = d.prop === 'font-size' && /^([\d.]+)rem$/.exec(d.value);
        if (px && px[1] * 16 < 12) d.value = `max(${d.value}, ${Math.min(px[1] * 16, 10.5).toFixed(2)}px)`;
      });
    });
  },
});
pxToRem.postcss = true;

export default {
  plugins: [tailwindcss(), pxToRem(), autoprefixer()],
};
