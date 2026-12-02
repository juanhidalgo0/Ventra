// Chip de estado: cada estado tiene siempre el mismo color y el mismo texto en
// toda la app (Pagado, Pendiente, Vencido…). Los colores siguen el papel fijo
// de index.css: esmeralda = plata que entra, dorado = pendiente, rojo =
// vencido o error, verde Ventra = hecho/abierto, gris = apagado.
//
//   <StatusChip estado="pendiente" />
//   <Chip tono="dorado">3 sin revisar</Chip>

export type ChipTone = 'gris' | 'marca' | 'esmeralda' | 'dorado' | 'rojo' | 'promo' | 'azul' | 'violeta';

const TONES: Record<ChipTone, string> = {
  gris: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  marca: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300',
  esmeralda: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  dorado: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  rojo: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
  promo: 'bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300',
  // Medios de pago: Mercado Pago / transferencia y tarjeta
  azul: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
  violeta: 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300',
};

const DOTS: Record<ChipTone, string> = {
  gris: 'bg-slate-400',
  marca: 'bg-rose-500',
  esmeralda: 'bg-emerald-500',
  dorado: 'bg-amber-500',
  rojo: 'bg-red-500',
  promo: 'bg-teal-500',
  azul: 'bg-sky-500',
  violeta: 'bg-violet-500',
};

/** Los estados de toda la app, con su texto y su color. */
export const ESTADOS = {
  pagado: { texto: 'Pagado', tono: 'esmeralda' },
  cobrado: { texto: 'Cobrado', tono: 'esmeralda' },
  parcial: { texto: 'Pago parcial', tono: 'dorado' },
  pendiente: { texto: 'Pendiente', tono: 'dorado' },
  porRevisar: { texto: 'Por revisar', tono: 'dorado' },
  enCamino: { texto: 'En camino', tono: 'dorado' },
  vencido: { texto: 'Vencido', tono: 'rojo' },
  conDeuda: { texto: 'Con deuda', tono: 'rojo' },
  anulado: { texto: 'Anulado', tono: 'gris' },
  cancelado: { texto: 'Cancelado', tono: 'gris' },
  borrador: { texto: 'Borrador', tono: 'gris' },
  cerrada: { texto: 'Cerrada', tono: 'gris' },
  confirmado: { texto: 'Confirmado', tono: 'marca' },
  entregado: { texto: 'Entregado', tono: 'marca' },
  abierta: { texto: 'Abierta', tono: 'marca' },
  activo: { texto: 'Activo', tono: 'marca' },
  promo: { texto: 'Promo', tono: 'promo' },
} as const satisfies Record<string, { texto: string; tono: ChipTone }>;

export type Estado = keyof typeof ESTADOS;

/** Chip libre, para un texto propio con uno de los tonos. */
export function Chip({ tono = 'gris', dot = true, children, className = '', title }: {
  tono?: ChipTone;
  title?: string;
  /** Puntito de color a la izquierda. */
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-lg text-nota font-semibold whitespace-nowrap ${TONES[tono]} ${className}`}>
      {dot && <span className={`size-1.5 rounded-full shrink-0 ${DOTS[tono]}`} aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Chip de un estado conocido: mismo texto y color en todas las pantallas. */
export function StatusChip({ estado, texto, className = '' }: {
  estado: Estado;
  /** Para agregar un dato: "Pago parcial · $ 2.000". Si no, va el texto de siempre. */
  texto?: React.ReactNode;
  className?: string;
}) {
  const e = ESTADOS[estado];
  return <Chip tono={e.tono} className={className}>{texto ?? e.texto}</Chip>;
}
