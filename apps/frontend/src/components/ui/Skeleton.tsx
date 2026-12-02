// Esqueletos de carga: la forma gris de lo que va a aparecer, en lugar de la
// rueda. Solo CSS: un parpadeo suave de opacidad (animate-pulse), que se apaga
// si Windows pide menos movimiento. La rueda queda para botones y acciones
// cortas.

export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`block rounded-lg bg-slate-200/80 dark:bg-slate-800 motion-safe:animate-pulse ${className}`} />;
}

function Loading({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">Cargando…</span>
      {children}
    </div>
  );
}

/** Lista: filas con un cuadradito (foto o ícono), dos renglones y un número a la derecha. */
export function SkeletonList({ rows = 5, foto = true, className = '' }: { rows?: number; foto?: boolean; className?: string }) {
  return (
    <Loading className={`divide-y divide-slate-100 dark:divide-slate-800 ${className}`}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 py-3">
          {foto && <Skeleton className="size-10 rounded-xl shrink-0" />}
          <div className="flex-1 min-w-0 space-y-2">
            <Skeleton className={`h-3.5 ${i % 3 === 0 ? 'w-2/3' : i % 3 === 1 ? 'w-1/2' : 'w-3/5'}`} />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-4 w-16 shrink-0" />
        </div>
      ))}
    </Loading>
  );
}

/** Tabla: encabezado y filas con la cantidad de columnas que va a tener. */
export function SkeletonTable({ rows = 6, cols = 4, className = '' }: { rows?: number; cols?: number; className?: string }) {
  return (
    <Loading className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${className}`}>
      <div className="flex gap-4 px-4 py-3 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800">
        {Array.from({ length: cols }, (_, c) => (
          <Skeleton key={c} className={`h-3 ${c === 0 ? 'flex-[2]' : 'flex-1'}`} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex gap-4 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0">
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} className={`h-3.5 ${c === 0 ? 'flex-[2]' : 'flex-1'} ${c === cols - 1 ? 'ml-auto max-w-[80px]' : ''}`} />
          ))}
        </div>
      ))}
    </Loading>
  );
}

/** Tarjetas de números (indicadores) mientras cargan. */
export function SkeletonCards({ count = 4, className = '' }: { count?: number; className?: string }) {
  return (
    <Loading className={`grid grid-cols-2 lg:grid-cols-4 gap-4 ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
    </Loading>
  );
}
