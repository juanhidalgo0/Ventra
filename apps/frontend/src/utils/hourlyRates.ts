/**
 * Valor de la hora para pagar sueldos: uno general del comercio y, si hace falta, uno propio de cada
 * empleado (JSON { idDelUsuario: pesos }). El que no tiene uno propio cobra el general.
 */
export const HOURLY_RATE_KEY = 'hourly_rate';
export const HOURLY_RATES_KEY = 'hourly_rates';
const DEFAULT_RATE = 1500;

export type HourlyRates = Record<string, number>;

/** Lo guardado, sin valores rotos ni en cero (cero = usa el general) */
export function parseHourlyRates(raw: string | null | undefined): HourlyRates {
  try {
    const v = JSON.parse(raw || '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).map(([id, n]) => [id, Number(n)] as const).filter(([, n]) => Number.isFinite(n) && n > 0));
  } catch { return {}; }
}

/** Le pone su valor a un empleado; vacío o cero se lo saca y vuelve al general */
export function withHourlyRate(rates: HourlyRates, userId: string, rate: number | ''): HourlyRates {
  const next = { ...rates };
  if (Number(rate) > 0) next[userId] = Number(rate); else delete next[userId];
  return next;
}

export function generalHourlyRate(): number {
  try { return Number(localStorage.getItem(HOURLY_RATE_KEY) || DEFAULT_RATE) || 0; } catch { return DEFAULT_RATE; }
}

export function readHourlyRates(): HourlyRates {
  try { return parseHourlyRates(localStorage.getItem(HOURLY_RATES_KEY)); } catch { return {}; }
}

/** Lo que cobra la hora este empleado */
export const hourlyRateFor = (rates: HourlyRates, userId: string, general: number): number => rates[userId] ?? general;

/** Horas por valor, redondeado a centavos */
export const wageAmount = (hours: number, rate: number): number => Math.round((Number(hours) || 0) * (Number(rate) || 0) * 100) / 100;
