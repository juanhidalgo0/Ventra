import { cloneElement, forwardRef, isValidElement, useId } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

// Campos de texto y selectores de Ventra: una sola altura (40 px), un solo
// borde, foco verde (--v-focus), etiqueta arriba en letra chica y el error
// abajo en rojo.
//
//   <Field label="Nombre" error={errors.nombre}>
//     <Input value={nombre} onChange={…} placeholder="Coca-Cola 2,25 L" />
//   </Field>

const BASE =
  'w-full h-campo rounded-xl border bg-white text-medio text-slate-900 placeholder:text-slate-400 outline-none ' +
  'transition-[border-color,box-shadow] duration-fast ease-out-soft ' +
  'disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed ' +
  'dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:disabled:bg-slate-800/60';
const OK =
  'border-slate-300 hover:border-slate-400 focus:border-rose-600 focus:shadow-[var(--v-focus)] ' +
  'dark:border-slate-700 dark:hover:border-slate-600 dark:focus:border-rose-500';
const BAD = 'border-red-500 focus:border-red-600 focus:shadow-[0_0_0_3px_rgba(220,38,38,0.18)] dark:border-red-500/80';

/** Clases de un campo, para un control que no sea <Input> ni <Select> (una fecha, un textarea). */
export function fieldClasses(error?: boolean, extra = '') {
  return `${BASE} ${error ? BAD : OK} ${extra}`;
}

/** Etiqueta arriba, el control, y abajo la ayuda o el error. */
export function Field({ label, error, help, children, className = '', optional = false }: {
  label?: React.ReactNode;
  /** Mensaje de error: se muestra en rojo y el campo se marca. */
  error?: React.ReactNode;
  /** Ayuda corta debajo del campo (si no hay error). */
  help?: React.ReactNode;
  /** "(opcional)" al lado de la etiqueta. */
  optional?: boolean;
  children: React.ReactElement;
  className?: string;
}) {
  const auto = useId();
  const id = (isValidElement(children) && (children.props as any).id) || auto;
  const msgId = `${id}-msg`;
  const control = isValidElement(children)
    ? cloneElement(children as React.ReactElement<any>, {
        id,
        error: (children.props as any).error ?? !!error,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error || help ? msgId : undefined,
      })
    : children;
  return (
    <div className={`flex flex-col min-w-0 ${className}`}>
      {label && (
        <label htmlFor={id} className="mb-1.5 text-chico font-semibold text-slate-600 dark:text-slate-300">
          {label}
          {optional && <span className="font-normal text-slate-400 dark:text-slate-500"> (opcional)</span>}
        </label>
      )}
      {control}
      {error ? (
        <p id={msgId} className="mt-1.5 text-chico font-medium text-red-600 dark:text-red-400">{error}</p>
      ) : help ? (
        <p id={msgId} className="mt-1.5 text-chico text-slate-500 dark:text-slate-400">{help}</p>
      ) : null}
    </div>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Marca el campo en rojo (Field lo pone solo cuando tiene error). */
  error?: boolean;
  /** Ícono a la izquierda (una lupa en los buscadores). */
  icon?: LucideIcon;
  /** Texto fijo a la izquierda: "$" en un precio. */
  prefix?: string;
  /** Texto fijo a la derecha: "%" o "u." */
  suffix?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { error, icon: Icon, prefix, suffix, className = '', ...rest },
  ref,
) {
  const left = Icon || prefix ? 'pl-9' : 'pl-3';
  const right = suffix ? 'pr-9' : 'pr-3';
  if (!Icon && !prefix && !suffix) {
    return <input ref={ref} className={fieldClasses(error, `${left} ${right} ${className}`)} {...rest} />;
  }
  return (
    <div className="relative w-full">
      {Icon && <Icon className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />}
      {prefix && !Icon && (
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-medio font-semibold text-slate-400 pointer-events-none">{prefix}</span>
      )}
      <input ref={ref} className={fieldClasses(error, `${left} ${right} ${className}`)} {...rest} />
      {suffix && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-medio font-semibold text-slate-400 pointer-events-none">{suffix}</span>
      )}
    </div>
  );
});

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  error?: boolean;
}

/** Selector nativo con el mismo aspecto que los campos (y el teclado de siempre). */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ error, className = '', children, ...rest }, ref) {
  return (
    <div className="relative">
      <select ref={ref} className={fieldClasses(error, `appearance-none pl-3 pr-9 cursor-pointer ${className}`)} {...rest}>
        {children}
      </select>
      <ChevronDown className="size-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
    </div>
  );
});

/** Texto largo (notas, descripciones): mismo borde y foco, alto libre. */
export const TextArea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & { error?: boolean }>(
  function TextArea({ error, className = '', rows = 3, ...rest }, ref) {
    return <textarea ref={ref} rows={rows} className={fieldClasses(error, `!h-auto px-3 py-2.5 resize-y ${className}`)} {...rest} />;
  },
);
