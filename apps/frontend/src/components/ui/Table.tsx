import { createContext, useContext } from 'react';

// Tabla de Ventra: encabezado fijo en letra chica gris, la fila se marca
// suave al pasar el mouse y los números van a la derecha (con <Money>).
// `compacta` achica el alto de las filas para listas largas.
//
//   <Table>
//     <thead><tr><Th>Producto</Th><Th align="right">Precio</Th></tr></thead>
//     <tbody>{items.map(p => (
//       <Tr key={p.id} onClick={() => abrir(p)}>
//         <Td>{p.name}</Td><Td align="right"><Money value={p.price} /></Td>
//       </Tr>))}</tbody>
//   </Table>

const Compact = createContext(false);

/**
 * Las mismas clases, para tablas que se arman a mano (selección con casilla, carga infinita,
 * filas que se abren en grilla): Productos e Historial de ventas.
 */
export const tbl = {
  wrap: 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden',
  thead: 'sticky top-0 z-20 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800',
  th: 'px-4 py-2.5 text-chico font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap',
  tr: 'border-b border-slate-100 dark:border-slate-800 last:border-b-0 transition-colors duration-fast hover:bg-slate-50 dark:hover:bg-slate-800/50',
  td: 'px-4 py-3 text-cuerpo text-slate-700 dark:text-slate-300 align-middle',
  num: 'text-right tabular-nums whitespace-nowrap',
};

type Align = 'left' | 'right' | 'center';
const ALIGN: Record<Align, string> = { left: 'text-left', right: 'text-right', center: 'text-center' };

export function Table({ children, compacta = false, className = '', maxHeight }: {
  children: React.ReactNode;
  compacta?: boolean;
  className?: string;
  /** Alto máximo con desplazamiento (el encabezado queda fijo arriba). */
  maxHeight?: number | string;
}) {
  return (
    <Compact.Provider value={compacta}>
      <div
        className={`overflow-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${className}`}
        style={maxHeight !== undefined ? { maxHeight } : undefined}
      >
        <table className="w-full border-collapse text-cuerpo text-slate-700 dark:text-slate-300 tabular-nums">{children}</table>
      </div>
    </Compact.Provider>
  );
}

export function Th({ children, align = 'left', className = '', ...rest }: React.ThHTMLAttributes<HTMLTableCellElement> & { align?: Align }) {
  const compacta = useContext(Compact);
  return (
    <th
      scope="col"
      className={`sticky top-0 z-[1] bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 px-4 ${compacta ? 'py-2' : 'py-2.5'} text-chico font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap ${ALIGN[align]} ${className}`}
      {...rest}
    >
      {children}
    </th>
  );
}

export function Tr({ children, onClick, selected = false, className = '', ...rest }: React.HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return (
    <tr
      onClick={onClick}
      aria-selected={selected || undefined}
      className={`border-b border-slate-100 dark:border-slate-800 last:border-b-0 transition-colors duration-fast
        ${selected ? 'bg-rose-50 dark:bg-rose-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}
        ${onClick ? 'cursor-pointer' : ''} ${className}`}
      {...rest}
    >
      {children}
    </tr>
  );
}

export function Td({ children, align = 'left', className = '', ...rest }: React.TdHTMLAttributes<HTMLTableCellElement> & { align?: Align }) {
  const compacta = useContext(Compact);
  return (
    <td className={`px-4 ${compacta ? 'py-2' : 'py-3'} align-middle ${ALIGN[align]} ${className}`} {...rest}>
      {children}
    </td>
  );
}
