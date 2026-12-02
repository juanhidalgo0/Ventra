// La plata, siempre igual en toda la app.
// Mismo formato que la caja: "$ 3.564" si es entero y "$ 3.564,60" si tiene
// centavos (con decimales se muestran siempre los dos, como en modpresup).
// Las pantallas lo van adoptando de a una; la pieza visual es <Money>
// (components/ui/Money.tsx).

const FMT_ENTERO = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const FMT_CENTAVOS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Cuándo mostrar los centavos: solo si hay, siempre o nunca. */
export type Centavos = 'auto' | 'siempre' | 'nunca';

/** Redondea a centavos y evita el "-$ 0" de un -0,001. */
export function roundMoney(value: number): number {
  const r = Math.round((Number(value) || 0) * 100) / 100;
  return r === 0 ? 0 : r;
}

function pick(r: number, centavos: Centavos) {
  if (centavos === 'siempre') return FMT_CENTAVOS;
  if (centavos === 'nunca') return FMT_ENTERO;
  return r % 1 === 0 ? FMT_ENTERO : FMT_CENTAVOS;
}

/** "$ 3.564" o "$ 3.564,60". */
export function formatPrice(value: number, centavos: Centavos = 'auto'): string {
  const r = roundMoney(value);
  const shown = centavos === 'nunca' ? Math.round(r) : r;
  return pick(r, centavos).format(shown === 0 ? 0 : shown);
}

export interface MoneyParts {
  negativo: boolean;
  /** "$" */
  simbolo: string;
  /** "3.564" (con separador de miles) */
  entero: string;
  /** ",60" o "" si no se muestran centavos */
  decimales: string;
}

/** El importe en partes, para dibujar el "$" y los centavos más chicos. */
export function moneyParts(value: number, centavos: Centavos = 'auto'): MoneyParts {
  const r = roundMoney(value);
  const shown = centavos === 'nunca' ? Math.round(r) : r;
  const abs = Math.abs(shown);
  let simbolo = '$';
  let entero = '';
  let decimales = '';
  for (const p of pick(r, centavos).formatToParts(abs)) {
    if (p.type === 'currency') simbolo = p.value;
    else if (p.type === 'integer' || p.type === 'group') entero += p.value;
    else if (p.type === 'decimal' || p.type === 'fraction') decimales += p.value;
  }
  return { negativo: shown < 0, simbolo, entero, decimales };
}
