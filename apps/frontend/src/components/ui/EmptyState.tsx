import type { LucideIcon } from 'lucide-react';
import { Button } from './Button';

// Pantalla vacía de Ventra: un dibujo simple de línea en verde, una frase y el
// botón que lo resuelve. Nunca solo "No hay datos": siempre qué hacer.
//
//   <EmptyState dibujo="proveedores" title="Todavía no cargaste proveedores"
//     description="Cargalos para anotar compras y ver cuánto les debés."
//     actionLabel="Agregar proveedor" actionIcon={Plus} onAction={nuevo} />
//
// Los dibujos son SVG propios y livianos (sin imágenes ni animación).
// (Page.tsx tiene un EmptyState anterior, con ícono; las pantallas pasan a
// este a medida que se revisan.)

export type Dibujo = 'productos' | 'proveedores' | 'clientes' | 'plata' | 'lista' | 'busqueda' | 'calendario';

const L = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
// Relleno suave detrás de las líneas (verde muy claro en claro, verde apagado en oscuro)
const SOFT = 'fill-rose-50 dark:fill-rose-500/10';

const DIBUJOS: Record<Dibujo, React.ReactNode> = {
  productos: (
    <>
      <path className={SOFT} d="M30 36h60v38a4 4 0 0 1-4 4H34a4 4 0 0 1-4-4z" />
      <path {...L} d="M30 36h60v38a4 4 0 0 1-4 4H34a4 4 0 0 1-4-4z" />
      <path {...L} d="M26 28h68v8H26z" />
      <path {...L} d="M53 28v20h14V28" />
      <path {...L} d="M40 66h12" />
      <path {...L} d="M98 18v8M94 22h8" />
    </>
  ),
  proveedores: (
    <>
      <path className={SOFT} d="M16 32h52v34H16z" />
      <path {...L} d="M16 32h52v34H16z" />
      <path {...L} d="M68 42h16l12 13v11H68" />
      <path {...L} d="M76 46h7l6 7h-13z" />
      <circle cx="34" cy="68" r="7" className="fill-white dark:fill-slate-900" {...L} />
      <circle cx="84" cy="68" r="7" className="fill-white dark:fill-slate-900" {...L} />
      <path {...L} d="M26 44h16M26 52h24" />
    </>
  ),
  clientes: (
    <>
      <circle cx="48" cy="34" r="11" className={SOFT} />
      <circle cx="48" cy="34" r="11" {...L} />
      <path {...L} d="M28 76c0-15 9-24 20-24s20 9 20 24" />
      <circle cx="78" cy="40" r="8" {...L} />
      <path {...L} d="M70 56c3-2 5-3 8-3 9 0 15 8 15 21" />
    </>
  ),
  plata: (
    <>
      <rect x="20" y="28" width="80" height="44" rx="7" className={SOFT} />
      <rect x="20" y="28" width="80" height="44" rx="7" {...L} />
      <circle cx="60" cy="50" r="11" {...L} />
      <path {...L} d="M60 44v12M57 47.5c0-1.5 1.4-2.5 3-2.5s3 .8 3 2.2M63 52.5c0 1.5-1.4 2.5-3 2.5s-3-.8-3-2.2" />
      <path {...L} d="M30 38h8M82 62h8" />
    </>
  ),
  lista: (
    <>
      <rect x="34" y="20" width="52" height="60" rx="7" className={SOFT} />
      <rect x="34" y="20" width="52" height="60" rx="7" {...L} />
      <rect x="49" y="14" width="22" height="11" rx="4" className="fill-white dark:fill-slate-900" {...L} />
      <path {...L} d="M44 40l3 3 5-6M58 40h18M44 54l3 3 5-6M58 54h18M44 68h8M58 68h12" />
    </>
  ),
  busqueda: (
    <>
      <circle cx="54" cy="44" r="21" className={SOFT} />
      <circle cx="54" cy="44" r="21" {...L} />
      <path {...L} strokeWidth={4} d="M70 60l16 16" />
      <path {...L} d="M46 44h16" />
    </>
  ),
  calendario: (
    <>
      <rect x="26" y="26" width="68" height="52" rx="7" className={SOFT} />
      <rect x="26" y="26" width="68" height="52" rx="7" {...L} />
      <path {...L} d="M26 40h68M44 20v12M76 20v12" />
      <path {...L} d="M40 52h6M57 52h6M74 52h6M40 64h6M57 64h6" />
    </>
  ),
};

export function EmptyState({
  dibujo = 'lista',
  title,
  description,
  action,
  actionLabel,
  actionIcon,
  onAction,
  compacto = false,
  className = '',
}: {
  dibujo?: Dibujo;
  /** La frase principal: "Todavía no cargaste proveedores". */
  title: string;
  /** Una línea que explica para qué sirve o qué hacer. */
  description?: React.ReactNode;
  /** Acción propia (si no alcanza con actionLabel + onAction). */
  action?: React.ReactNode;
  actionLabel?: string;
  actionIcon?: LucideIcon;
  onAction?: () => void;
  /** Para adentro de una tarjeta chica: dibujo y márgenes menores. */
  compacto?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center text-center px-4 ${compacto ? 'py-6' : 'py-10'} ${className}`}>
      <svg
        viewBox="0 0 120 88"
        className={`${compacto ? 'w-[90px]' : 'w-[120px]'} h-auto text-rose-600 dark:text-rose-400 mb-3`}
        aria-hidden="true"
      >
        <path d="M12 82h96" fill="none" strokeWidth={2} strokeLinecap="round" className="stroke-slate-200 dark:stroke-slate-700" />
        {DIBUJOS[dibujo]}
      </svg>
      <p className="text-medio font-semibold text-slate-800 dark:text-slate-100">{title}</p>
      {description && <p className="mt-1 max-w-[320px] text-cuerpo text-slate-500 dark:text-slate-400">{description}</p>}
      {(action || (actionLabel && onAction)) && (
        <div className="mt-4">
          {action ?? <Button variant="principal" icon={actionIcon} onClick={onAction}>{actionLabel}</Button>}
        </div>
      )}
    </div>
  );
}
