import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fieldClasses } from './Field';
import { displayMoneyText, editMoneyText, parseMoneyText } from '../../utils/moneyText';

export interface MoneyFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'prefix'> {
  /** El monto (número) o vacío. */
  value: number | string | null | undefined;
  /** Devuelve el número, o '' si el campo quedó vacío. */
  onChange: (value: number | '') => void;
  error?: boolean;
  /** Saldo anterior, ajustes: deja escribir el signo menos. */
  allowNegative?: boolean;
  /** "$" a la izquierda (por defecto). `false` para no mostrarlo. */
  prefix?: string | false;
  /** Clases del <input> (tamaño de letra, negrita). */
  className?: string;
  /** Clases del contenedor. */
  wrapperClassName?: string;
  /** Usa las clases de `className` tal cual, sin el estilo de campo de Ventra. */
  bare?: boolean;
}

/**
 * Campo de plata con puntos de miles mientras se escribe ("1.250.000,50").
 * El punto del teclado numérico es la coma decimal: "741.86" queda "741,86".
 */
const MoneyField = forwardRef<HTMLInputElement, MoneyFieldProps>(function MoneyField(
  { value, onChange, error, allowNegative = false, prefix = '$', className = '', wrapperClassName = '', bare = false, ...rest },
  ref,
) {
  const inner = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState(() => displayMoneyText(value as any));
  const caret = useRef<number | null>(null);

  // Si el monto cambia desde afuera (se limpió el formulario, se eligió una factura), se muestra ese
  useEffect(() => {
    const n = value === '' || value === null || value === undefined ? 0 : parseMoneyText(value as any);
    if (Math.abs(n - parseMoneyText(text)) > 0.0001) setText(displayMoneyText(value as any));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useLayoutEffect(() => {
    if (caret.current !== null && inner.current && document.activeElement === inner.current) {
      inner.current.setSelectionRange(caret.current, caret.current);
    }
    caret.current = null;
  }, [text]);

  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const r = editMoneyText(e.target.value, e.target.selectionStart ?? e.target.value.length, text, allowNegative);
    caret.current = r.caret;
    setText(r.text);
    onChange(r.text === '' || r.text === '-' ? '' : parseMoneyText(r.text));
  };

  const input = (
    <input
      ref={(el) => { inner.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el; }}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onChange={handle}
      className={bare ? className : fieldClasses(error, `${prefix ? 'pl-8' : 'pl-3'} pr-3 tabular-nums ${className}`)}
      {...rest}
    />
  );
  if (!prefix || bare) return input;
  return (
    <div className={`relative w-full ${wrapperClassName}`}>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-semibold text-slate-400 pointer-events-none">{prefix}</span>
      {input}
    </div>
  );
});

export default MoneyField;
