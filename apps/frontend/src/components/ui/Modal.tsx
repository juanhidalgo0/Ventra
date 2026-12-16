import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, type LucideIcon } from 'lucide-react';
import { Button, type ButtonVariant } from './Button';
import Kbd from './Kbd';

// Ventana de Ventra: título y X arriba, el contenido, y las acciones abajo a la
// derecha (la principal a la derecha de todo). Tres anchos fijos.
// Teclado: Esc cierra y Enter confirma (si hay onConfirm), y las dos teclas se
// ven en pantalla con <Kbd>.
// Entra con un fundido (.anim-veil) y el panel con un leve ascenso (.anim-pop);
// cerrar es instantáneo (se desmonta), así nunca queda una capa invisible que
// se coma los clics (ver utils/overlayWatchdog).
//
//   <Modal open={abierto} onClose={cerrar} title="Nuevo proveedor"
//     confirmLabel="Guardar" onConfirm={guardar} confirmLoading={guardando}>
//     …campos…
//   </Modal>

export type ModalSize = 'chico' | 'mediano' | 'grande' | 'enorme';

const WIDTHS: Record<ModalSize, string> = {
  // En pantallas grandes (Full HD) un poco más anchas: con el ancho de una notebook se veían chicas
  chico: 'max-w-[420px] 2xl:max-w-[460px]',
  mediano: 'max-w-[560px] 2xl:max-w-[640px]',
  grande: 'max-w-[820px] 2xl:max-w-[980px]',
  // Catálogos y grillas de fotos
  enorme: 'max-w-[1080px] 2xl:max-w-[1280px]',
};

// Solo la ventana de más arriba atiende Esc y Enter (una ventana puede abrir otra).
const stack: string[] = [];

export function Modal({
  open,
  onClose,
  title,
  description,
  icon: Icon,
  size = 'mediano',
  children,
  actions,
  cancelLabel = 'Cancelar',
  confirmLabel,
  onConfirm,
  confirmVariant = 'principal',
  confirmLoading = false,
  confirmDisabled = false,
  closeOnBackdrop = true,
  bodyClassName = '',
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** Una línea debajo del título. */
  description?: React.ReactNode;
  icon?: LucideIcon;
  size?: ModalSize;
  children?: React.ReactNode;
  /** Acciones propias. Si no se pasan, se arma Cancelar + confirmLabel. */
  actions?: React.ReactNode;
  cancelLabel?: string;
  confirmLabel?: string;
  /** Lo que hace el botón principal; Enter también lo dispara. */
  onConfirm?: () => void;
  confirmVariant?: ButtonVariant;
  confirmLoading?: boolean;
  confirmDisabled?: boolean;
  /** Clic afuera cierra (no conviene en formularios largos). */
  closeOnBackdrop?: boolean;
  bodyClassName?: string;
}) {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onClose, onConfirm, confirmDisabled, confirmLoading });
  handlers.current = { onClose, onConfirm, confirmDisabled, confirmLoading };

  useEffect(() => {
    if (!open) return;
    stack.push(id);
    const before = document.activeElement as HTMLElement | null;
    // Si nadie pidió el foco (autoFocus), queda en la ventana para que Esc y Tab anden
    requestAnimationFrame(() => {
      if (panelRef.current && !panelRef.current.contains(document.activeElement)) panelRef.current.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      // Una vista previa de hojas abierta encima (DocumentPreview) atiende sus propias teclas
      if (document.querySelector('[data-above-modals]')) return;
      const h = handlers.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        h.onClose();
        return;
      }
      if (e.key === 'Enter' && h.onConfirm && !e.shiftKey && !e.isComposing) {
        const t = e.target as HTMLElement | null;
        // En un texto largo, un selector o un botón, Enter hace lo suyo
        if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.tagName === 'BUTTON' || t.isContentEditable)) return;
        if (h.confirmDisabled || h.confirmLoading) return;
        e.preventDefault();
        h.onConfirm();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      const i = stack.lastIndexOf(id);
      if (i >= 0) stack.splice(i, 1);
      if (before && document.contains(before)) before.focus();
    };
  }, [open, id]);

  if (!open) return null;

  const footer =
    actions ??
    (confirmLabel || onConfirm ? (
      <>
        <Button variant="secundario" onClick={onClose}>{cancelLabel}</Button>
        <Button variant={confirmVariant} onClick={onConfirm} loading={confirmLoading} disabled={confirmDisabled} atajo="Enter">
          {confirmLabel || 'Aceptar'}
        </Button>
      </>
    ) : null);

  return createPortal(
    <div
      className="anim-veil fixed inset-0 z-[9000] bg-slate-900/45 flex items-center justify-center p-4"
      onMouseDown={(e) => { if (closeOnBackdrop && e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        tabIndex={-1}
        className={`anim-pop w-full ${WIDTHS[size]} max-h-[calc(100vh-32px)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-[0_16px_40px_-16px_rgba(15,23,42,0.35)] outline-none`}
      >
        <header className="flex items-start gap-3 px-5 pt-4 pb-3">
          {Icon && (
            <span className="size-9 rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Icon className="size-5" />
            </span>
          )}
          <div className="flex-1 min-w-0 pt-1.5">
            <h2 id={`${id}-t`} className="text-grande font-bold text-slate-900 dark:text-white tracking-[-0.01em]">{title}</h2>
            {description && <p className="mt-0.5 text-cuerpo text-slate-500 dark:text-slate-400">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            title="Cerrar (Esc)"
            className="shrink-0 inline-flex items-center gap-1.5 h-9 pl-2 pr-1.5 -mr-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800 transition-colors duration-fast cursor-pointer"
          >
            <Kbd>Esc</Kbd>
            <X className="size-5" />
          </button>
        </header>
        <div className={`px-5 pb-5 overflow-y-auto text-cuerpo text-slate-700 dark:text-slate-300 ${bodyClassName}`}>{children}</div>
        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 rounded-b-2xl">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}
