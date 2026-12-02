import toast from 'react-hot-toast';

// Avisos de Ventra, con el mismo texto y color en toda la app. Se ven con
// AppToaster (components/common/AppToaster.tsx): siempre en el mismo lugar,
// con ícono, y con una barrita verde, roja o dorada según el tipo.
//
//   aviso.listo('Proveedor guardado');
//   aviso.atencion('Quedan 3 productos sin precio');
//   aviso.conDeshacer('Producto borrado', () => restaurar(id));

export const aviso = {
  /** Salió bien (verde). */
  listo: (mensaje: string) => toast.success(mensaje),
  /** Algo falló (rojo, dura más). */
  error: (mensaje: string) => toast.error(mensaje),
  /** Atención o pendiente (dorado). */
  atencion: (mensaje: string) => toast(mensaje, { icon: '⚠️', duration: 4000 }),
  /** Dato suelto (gris). */
  info: (mensaje: string) => toast(mensaje),
  /**
   * Salió bien y se puede volver atrás: muestra "Deshacer" durante unos
   * segundos. Solo para acciones que ya tienen cómo deshacerse.
   */
  conDeshacer: (mensaje: string, onDeshacer: () => void, { label = 'Deshacer', duration = 6000 }: { label?: string; duration?: number } = {}) =>
    toast.success(
      (t) => (
        <span className="flex items-center gap-3">
          <span className="min-w-0">{mensaje}</span>
          <button
            type="button"
            onClick={() => { toast.dismiss(t.id); onDeshacer(); }}
            className="shrink-0 -my-1 px-2 py-1 rounded-lg text-emerald-300 font-bold hover:text-white hover:bg-white/10 transition-colors duration-fast cursor-pointer"
          >
            {label}
          </button>
        </span>
      ),
      { duration },
    ),
};
