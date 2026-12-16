import { HIDDEN_MONEY, useMoneyHidden } from '../../utils/hideMoney';
import { moneyParts, formatPrice, type Centavos } from '../../utils/money';

// La plata, siempre igual en toda la app:
// - números de ancho fijo (no "bailan" al cambiar);
// - el "$" y los centavos a 0,75 del tamaño, para que resalte el número;
// - los negativos en rojo;
// - los totales con la letra de títulos (Bricolage Grotesque).
// El tamaño lo pone quien la usa (text-grande, text-cifra, text-total…).
// En tablas, la celda va alineada a la derecha (text-right).

export function Money({
  value,
  total = false,
  centavos = 'auto',
  negativoRojo = true,
  conSigno = false,
  className = '',
}: {
  value: number;
  /** Total o cifra grande: con la letra de títulos. */
  total?: boolean;
  /** Centavos: solo si hay (por defecto), siempre o nunca. */
  centavos?: Centavos;
  /** Pintar de rojo los negativos (por defecto sí). */
  negativoRojo?: boolean;
  /** "+" adelante de los positivos (plata que entra). */
  conSigno?: boolean;
  className?: string;
}) {
  const hidden = useMoneyHidden();
  if (hidden) return <span className={`whitespace-nowrap ${className}`} aria-label="Importe tapado">{HIDDEN_MONEY}</span>;
  const p = moneyParts(value, centavos);
  const signo = p.negativo ? '-' : conSigno && p.entero !== '0' ? '+' : '';
  const color = p.negativo && negativoRojo ? 'text-red-600 dark:text-red-400' : '';
  return (
    <span
      className={`tabular-nums whitespace-nowrap ${total ? 'font-outfit tracking-[-0.02em]' : ''} ${color} ${className}`}
      aria-label={signo === '+' ? `+${formatPrice(value, centavos)}` : formatPrice(value, centavos)}
    >
      <span aria-hidden="true">
        {signo}
        <span className="text-[0.75em] mr-[0.2em]">{p.simbolo}</span>
        {p.entero}
        {p.decimales && <span className="text-[0.75em]">{p.decimales}</span>}
      </span>
    </span>
  );
}
