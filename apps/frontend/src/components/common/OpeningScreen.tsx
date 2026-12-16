import { useEffect, useState, type ReactNode } from 'react';
import BrandPanel from '../auth/BrandPanel';
import { entryPlayed, markEntryPlayed, storeBrand } from '../../utils/storeBrand';

/**
 * La única pantalla de carga de Ventra: se ve igual mientras arranca el servidor, se preparan los
 * productos y se conecta la caja, así abrir es una sola espera y no tres carteles distintos.
 * Es la misma pantalla del ingreso (BrandPanel a la izquierda) con la V dibujándose a la derecha.
 * En la app de escritorio sigue a la carga de index.html (#boot), que tiene estas mismas medidas.
 * Solo CSS (framer-motion está apagado en la PC): se mueve en cualquier equipo.
 */
export default function OpeningScreen({ status, progress, error, children }: {
  status: string;
  /** 0 a 100; sin valor, la barra va y viene */
  progress?: number;
  error?: string | null;
  children?: ReactNode;
}) {
  const [first] = useState(() => !entryPlayed());
  useEffect(markEntryPlayed, []);
  return (
    <div className="entry fixed inset-0 z-50 select-none text-slate-900 dark:text-slate-100" role="status">
      <BrandPanel brand={storeBrand()} animate={first} />
      <div className="entry-main items-center justify-center p-6">
        <div className="w-full max-w-[280px] text-center">
          <span className={`entry-v ${first ? 'entry-v-draw' : ''}`}><img src="./ventra-logo-256.png" alt="Ventra" /></span>
          {/* La barra aparece solo si la espera se nota */}
          <div className={first ? 'entry-wait' : ''}>
            <div className="mt-7 relative h-[4px] w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              {progress !== undefined
                ? <div className="h-full w-full rounded-full bg-rose-600 dark:bg-rose-400 origin-left transition-transform duration-500 ease-out" style={{ transform: `scaleX(${Math.max(0.04, progress / 100)})` }} />
                : <div className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-rose-600 dark:bg-rose-400 anim-indeterminate" />}
            </div>
            <p className="mt-3 text-[14px] text-slate-600 dark:text-slate-300 leading-snug min-h-[1.4em]">{status}</p>
          </div>
          {error && <p className="mt-4 text-[13px] text-red-700 bg-red-50 border border-red-100 dark:text-red-300 dark:bg-red-500/10 dark:border-red-500/30 rounded-lg px-3 py-2 text-left">{error}</p>}
          {children}
        </div>
      </div>
    </div>
  );
}
