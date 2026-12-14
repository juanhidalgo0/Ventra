// Campo de monto con puntos de miles (pedido de Limpissimo 14/12: "741.86" y al tocar el punto se borraba)
import assert from 'node:assert/strict';
import { editMoneyText, parseMoneyText, displayMoneyText, moneyTextOf } from '../src/utils/moneyText';

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; console.log('ok', name); };

/** Tipea carácter por carácter al final, como en el campo. */
const tipear = (keys: string, start = '') => {
  let text = start;
  for (const k of keys) {
    const raw = text + k;
    text = editMoneyText(raw, raw.length, text).text;
  }
  return text;
};

t('741.86 con punto del teclado', () => {
  assert.equal(tipear('741.86'), '741,86');
  assert.equal(parseMoneyText('741,86'), 741.86);
});
t('741,86 con coma', () => assert.equal(tipear('741,86'), '741,86'));
t('puntos de miles solos', () => {
  assert.equal(tipear('1000000'), '1.000.000');
  assert.equal(parseMoneyText('1.000.000'), 1000000);
});
t('miles y decimales', () => {
  assert.equal(tipear('1250000.5'), '1.250.000,5');
  assert.equal(parseMoneyText('1.250.000,5'), 1250000.5);
});
t('solo dos decimales', () => assert.equal(tipear('10.999'), '10,99'));
t('un segundo punto no hace nada', () => assert.equal(tipear('10.5.'), '10,5'));
t('punto al principio', () => assert.equal(tipear('.5'), '0,5'));
t('borrar con retroceso', () => {
  const r = editMoneyText('1.00', 4, '1.000');
  assert.equal(r.text, '100');
});
t('pegar 741.86 y 1.500,50', () => {
  assert.equal(editMoneyText('741.86', 6, '').text, '741,86');
  assert.equal(editMoneyText('1.500,50', 8, '').text, '1.500,50');
  assert.equal(editMoneyText('$ 2.000', 7, '').text, '2.000');
});
t('cursor en el medio', () => {
  // "1.000" y se escribe 5 después del 1 → "15.000"... cursor después del 5
  const r = editMoneyText('15.000', 2, '1.000');
  assert.equal(r.text, '15.000');
  assert.equal(r.caret, 2);
  const r2 = editMoneyText('1.5000', 3, '1.000');
  assert.equal(r2.text, '15.000');
  assert.equal(r2.caret, 2);
});
t('valores que llegan de afuera', () => {
  assert.equal(displayMoneyText(1802.67), '1.802,67');
  assert.equal(displayMoneyText('1802.67'), '1.802,67');
  assert.equal(displayMoneyText('1.500'), '1.500');
  assert.equal(displayMoneyText(0), '');
  assert.equal(moneyTextOf(-2500), '-2.500');
});
t('negativo permitido', () => {
  let text = '';
  for (const k of '-2500') { const raw = text + k; text = editMoneyText(raw, raw.length, text, true).text; }
  assert.equal(text, '-2.500');
  assert.equal(parseMoneyText(text), -2500);
});
console.log(`\n${ok} pruebas OK`);
