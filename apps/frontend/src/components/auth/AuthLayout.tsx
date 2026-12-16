import { type ReactNode } from 'react';
import BrandPanel from './BrandPanel';
import { DEFAULT_COLOR, storeBrand } from '../../utils/storeBrand';

/**
 * Marco de las pantallas de entrada (configuración inicial e ingreso): a la izquierda el comercio
 * (BrandPanel) y a la derecha lo que hay que hacer. La carga (OpeningScreen) usa el mismo costado,
 * así abrir Ventra es una sola pantalla que se completa.
 */
export default function AuthLayout({ topLeft, children, wide = false, brand = false }: {
  /** Acción chica arriba (ej. "Cambiar cómo se usa esta PC") */
  topLeft?: ReactNode;
  /** Ancho para dos tarjetas lado a lado (configuración inicial) */
  wide?: boolean;
  /** Ingreso: el nombre, el logo y el color del comercio (si ya se conocen) */
  brand?: boolean;
  children: ReactNode;
}) {
  const store = brand ? storeBrand() : { name: '', logo: '', color: DEFAULT_COLOR, photo: '' };
  return (
    <div className="entry text-slate-900">
      <BrandPanel brand={store} />
      <div className="entry-main custom-scrollbar">
        {topLeft && <div className="px-5 sm:px-6 pt-5">{topLeft}</div>}
        <main className="flex-1 flex items-center justify-center px-4 sm:px-8 py-8 bajo:py-4">
          <div className={`anim-fade w-full ${wide ? 'max-w-[600px]' : 'max-w-[460px]'}`}>{children}</div>
        </main>
        <footer className="flex items-center justify-end px-5 sm:px-6 h-12 shrink-0 text-[12.5px] text-slate-500 select-none">
          <a href="https://ventra.store" target="_blank" rel="noreferrer" className="hover:text-slate-900 transition-colors">¿Necesitás ayuda? ventra.store</a>
        </footer>
      </div>
    </div>
  );
}

/** Tarjeta blanca de borde fino */
export const authCard = 'bg-white border border-slate-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6 sm:p-7';
/** Título dentro de una tarjeta */
export const authTitle = 'text-[20px] leading-tight font-semibold tracking-[-0.02em] text-slate-900';
export const authLead = 'mt-1.5 text-[14px] text-slate-600 leading-relaxed';
/** Estilos compartidos de los formularios de entrada */
export const authLabel = 'block text-[13px] font-medium text-slate-700 mb-2';
export const authInput = 'w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-[15px] text-slate-900 placeholder:text-slate-400 outline-none focus:border-rose-600 focus:ring-4 focus:ring-rose-600/10 transition';
export const authPrimaryButton = 'w-full h-11 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer';
export const authSecondaryButton = 'w-full h-11 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-[14px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer';
/** Ícono en un cuadrado de borde fino */
export const authIconBox = 'w-9 h-9 shrink-0 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-600';
