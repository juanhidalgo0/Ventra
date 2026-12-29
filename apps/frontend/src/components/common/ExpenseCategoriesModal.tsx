import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { Check, Lock, Pencil, Plus, Settings2, Trash2, X } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { saveExpenseCategories, useExpenseCategories } from '../../services/expenseCategories';
import { addCategory, cleanCategoryName, editCategory, LOCKED, removeCategory } from '../../utils/expenseCategories';

/** Botón "Editar categorías" con su ventana. Solo lo ve el dueño (o con el candado puesto). */
export default function EditExpenseCategories({ onAdded, onOpenChange, className = '' }: {
  /** Para dejar elegida la que se acaba de agregar */
  onAdded?: (name: string) => void;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const role = useAuthStore((s) => s.user?.role);
  const [open, setOpen] = useState(false);
  if (role !== 'ADMIN' && sessionStorage.getItem('admin_unlocked') !== 'true') return null;
  const toggle = (v: boolean) => { setOpen(v); onOpenChange?.(v); };
  return (
    <>
      <button type="button" onClick={() => toggle(true)} className={`inline-flex items-center gap-1 text-[12.5px] font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer ${className}`}>
        <Settings2 className="w-3.5 h-3.5" /> Editar categorías
      </button>
      {open && <Manager onClose={() => toggle(false)} onAdded={onAdded} />}
    </>
  );
}

const field = 'min-w-0 flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-[14px] text-slate-800 dark:text-slate-100 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-900/40';
const iconBtn = 'w-9 h-9 shrink-0 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer';

function FixedSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="inline-flex shrink-0 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800" role="radiogroup" aria-label="Tipo de gasto">
      {([[false, 'Variable'], [true, 'Fijo']] as const).map(([v, label]) => (
        <button key={label} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`h-8 px-3 rounded-md text-[12.5px] font-medium cursor-pointer ${value === v ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Manager({ onClose, onAdded }: { onClose: () => void; onAdded?: (name: string) => void }) {
  const list = useExpenseCategories();
  const [name, setName] = useState('');
  const [fixed, setFixed] = useState(false);
  const [editing, setEditing] = useState<{ from: string; name: string; fixed: boolean } | null>(null);

  // Esta ventana se abre arriba de otras que guardan con Enter y se cierran con Escape desde
  // `window`: acá se atiende antes (captura) para que no guarden ni cierren nada por detrás
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (editing) setEditing(null); else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [editing, onClose]);

  const add = () => {
    const r = addCategory(list, name, fixed);
    if (r.error) { toast.error(r.error); return; }
    saveExpenseCategories(r.list);
    onAdded?.(cleanCategoryName(name));
    toast.success('Categoría agregada');
    setName(''); setFixed(false);
  };
  const saveEdit = () => {
    if (!editing) return;
    const r = editCategory(list, editing.from, editing.name, editing.fixed);
    if (r.error) { toast.error(r.error); return; }
    saveExpenseCategories(r.list);
    toast.success('Categoría guardada');
    setEditing(null);
  };
  const remove = (n: string) => {
    saveExpenseCategories(removeCategory(list, n));
    toast.success(`"${n}" ya no aparece para elegir. Los gastos que la tienen no cambian.`);
  };
  const onEnter = (fn: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); fn(); }
  };

  return createPortal(
    // Los eventos de React suben a la ventana de abajo aunque sea un portal: se frenan acá
    <div className="fixed inset-0 z-[130] bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.nativeEvent.stopPropagation(); }}>
      <div role="dialog" aria-modal="true" aria-label="Categorías de gastos"
        className="w-full sm:max-w-lg max-h-[88dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden">
        <div className="px-5 pt-5 pb-3 flex items-start gap-3 shrink-0">
          <div className="flex-1 min-w-0">
            <h2 className="text-[17px] font-bold text-slate-900 dark:text-white">Categorías de gastos</h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">Fijo: se paga todos los meses (alquiler, luz). Variable: cambia según el mes (nafta, arreglos).</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className={iconBtn}><X className="w-5 h-5" /></button>
        </div>

        <div className="px-5 pb-4 shrink-0 flex flex-wrap sm:flex-nowrap items-center gap-2 border-b border-slate-200 dark:border-slate-800">
          <input className={`${field} basis-full sm:basis-0`} value={name} maxLength={40} autoFocus placeholder="Nueva categoría (ej: Combustible)" aria-label="Nombre de la categoría nueva"
            onChange={(e) => setName(e.target.value)} onKeyDown={onEnter(add)} />
          <FixedSwitch value={fixed} onChange={setFixed} />
          <button type="button" onClick={add} className="h-10 px-4 ml-auto rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer">
            <Plus className="w-4 h-4" /> Agregar
          </button>
        </div>

        <ul className="flex-1 overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+12px)] divide-y divide-slate-100 dark:divide-slate-800">
          {list.filter((c) => !c.off).map((c) => (editing?.from === c.name ? (
            <li key={c.name} className="py-2 flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input className={`${field} basis-full sm:basis-0`} value={editing.name} maxLength={40} autoFocus aria-label={`Nombre de ${c.name}`}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })} onKeyDown={onEnter(saveEdit)} />
              <FixedSwitch value={editing.fixed} onChange={(v) => setEditing({ ...editing, fixed: v })} />
              <button type="button" onClick={saveEdit} className="h-9 px-3 ml-auto rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer"><Check className="w-4 h-4" /> Guardar</button>
              <button type="button" onClick={() => setEditing(null)} aria-label="Cancelar" className={iconBtn}><X className="w-4 h-4" /></button>
            </li>
          ) : (
            <li key={c.name} className="py-1.5 flex items-center gap-1">
              <span className="flex-1 min-w-0 truncate text-[14px] font-medium text-slate-800 dark:text-slate-100">{c.name}</span>
              <span className="text-[12.5px] text-slate-500 dark:text-slate-400 mr-1">{c.fixed ? 'Fijo' : 'Variable'}</span>
              {LOCKED.includes(c.name) ? (
                <span title="La usa Ventra: no se puede cambiar" className="w-[72px] h-9 flex items-center justify-center text-slate-400"><Lock className="w-3.5 h-3.5" aria-label="La usa Ventra: no se puede cambiar" /></span>
              ) : (
                <>
                  <button type="button" onClick={() => setEditing({ from: c.name, name: c.name, fixed: c.fixed })} aria-label={`Editar ${c.name}`} title="Cambiar el nombre" className={iconBtn}><Pencil className="w-4 h-4" /></button>
                  <button type="button" onClick={() => remove(c.name)} aria-label={`Sacar ${c.name}`} title="Sacar de la lista" className={iconBtn}><Trash2 className="w-4 h-4" /></button>
                </>
              )}
            </li>
          )))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
