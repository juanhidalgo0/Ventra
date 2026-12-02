import { forwardRef } from 'react';
import { Loader2, type LucideIcon } from 'lucide-react';
import Kbd from './Kbd';

// Botón de Ventra. Un solo componente para todas las pantallas del panel:
// - principal: verde Ventra, la acción principal de la pantalla (una por zona).
// - secundario: blanco con borde, acciones de apoyo (Cancelar, Exportar…).
// - peligro: rojo, borrar o sacar algo.
// - discreto: sin fondo, acciones de bajo peso dentro de tarjetas o tablas.
// - cobrar: esmeralda, cobrar y la plata que entra.
// Dos tamaños (36 y 44 px de alto), ícono opcional, cargando y apagado.
// Al apretar se achica a 0,97. La rueda de carga va solo acá (acciones cortas);
// las listas y tablas cargan con <Skeleton>.

export type ButtonVariant = 'principal' | 'secundario' | 'peligro' | 'discreto' | 'cobrar';
export type ButtonSize = 'normal' | 'grande';

const VARIANTS: Record<ButtonVariant, string> = {
  principal: 'bg-rose-600 hover:bg-rose-700 text-white border-transparent',
  secundario:
    'bg-white hover:bg-slate-50 text-slate-700 border-slate-300 hover:border-slate-400 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:hover:border-slate-600',
  peligro: 'bg-red-600 hover:bg-red-700 text-white border-transparent',
  discreto:
    'bg-transparent hover:bg-slate-100 text-slate-600 hover:text-slate-900 border-transparent dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white',
  cobrar: 'bg-emerald-600 hover:bg-emerald-700 text-white border-transparent',
};

const SIZES: Record<ButtonSize, string> = {
  normal: 'h-boton px-4 text-medio font-semibold',
  grande: 'h-boton-grande px-5 text-grande font-bold',
};

const BASE = 'inline-flex items-center justify-center gap-2 rounded-xl border select-none whitespace-nowrap cursor-pointer '
  + 'transition-[background-color,border-color,color,transform] duration-fast ease-out-soft active:scale-[0.97] '
  + 'disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100';

/** Forma del botón sin color (la usa `ui.btn` de Page.tsx junto con una variante). */
export function buttonBaseClasses(size: ButtonSize = 'normal') {
  return `${BASE} ${SIZES[size]}`;
}
/** Solo el color de una variante. */
export function buttonVariantClasses(variant: ButtonVariant) {
  return VARIANTS[variant];
}

/** Clases del botón, para un <a> o un <Link> que tiene que verse igual. */
export function buttonClasses(variant: ButtonVariant = 'secundario', size: ButtonSize = 'normal', extra = '') {
  return `${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${extra}`;
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Ícono de lucide a la izquierda del texto (16 px, o 20 px en el grande). */
  icon?: LucideIcon;
  /** Ícono a la derecha (una flecha, un desplegable). */
  iconRight?: LucideIcon;
  /** Muestra la rueda y no deja volver a apretar. */
  loading?: boolean;
  /** Tecla de atajo que se muestra dentro del botón ("Enter", "F4"…). */
  atajo?: string;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secundario', size = 'normal', icon: Icon, iconRight: IconRight, loading = false, atajo, disabled, className = '', children, type = 'button', ...rest },
  ref,
) {
  const iconSize = size === 'grande' ? 'size-5' : 'size-4';
  const filled = variant === 'principal' || variant === 'peligro' || variant === 'cobrar';
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, className)}
      {...rest}
    >
      {loading ? <Loader2 className={`${iconSize} animate-spin shrink-0`} /> : Icon && <Icon className={`${iconSize} shrink-0`} />}
      {children}
      {IconRight && !loading && <IconRight className={`${iconSize} shrink-0`} />}
      {atajo && <Kbd tone={filled ? 'onDark' : 'default'}>{atajo}</Kbd>}
    </button>
  );
});

/** Botón cuadrado solo con ícono (cerrar, editar, más opciones). Siempre con `label` para lectores y tooltip. */
export const IconButton = forwardRef<HTMLButtonElement, Omit<ButtonProps, 'children' | 'iconRight' | 'atajo'> & { icon: LucideIcon; label: string }>(
  function IconButton({ icon: Icon, label, variant = 'discreto', size = 'normal', loading, disabled, className = '', type = 'button', ...rest }, ref) {
    const box = size === 'grande' ? 'size-11' : 'size-9';
    const iconSize = size === 'grande' ? 'size-5' : 'size-4';
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={label}
        disabled={disabled || loading}
        className={`${buttonClasses(variant, size, className)} ${box} !px-0`}
        {...rest}
      >
        {loading ? <Loader2 className={`${iconSize} animate-spin`} /> : <Icon className={iconSize} />}
      </button>
    );
  },
);
