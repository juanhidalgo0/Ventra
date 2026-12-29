import { useEffect, useState } from 'react';
import { setStoreSetting, STORE_SETTINGS_EVENT } from './storeSettings';
import { parseCategories, type ExpenseCategory } from '../utils/expenseCategories';

/** Dónde queda en este equipo (ver SHARED en storeSettings: viaja a las otras cajas y al celular) */
const LS_KEY = 'ventra_expense_categories';
const CHANGED = 'ventra:expense-categories';

export const readExpenseCategories = () => parseCategories(localStorage.getItem(LS_KEY));

export function saveExpenseCategories(list: ExpenseCategory[]) {
  setStoreSetting('expense_categories', JSON.stringify(list));
  window.dispatchEvent(new Event(CHANGED));
}

/** Las categorías del comercio, al día si el dueño las cambia acá o en otro equipo. */
export function useExpenseCategories(): ExpenseCategory[] {
  const [list, setList] = useState(readExpenseCategories);
  useEffect(() => {
    const refresh = () => setList(readExpenseCategories());
    window.addEventListener(CHANGED, refresh);
    window.addEventListener(STORE_SETTINGS_EVENT, refresh);
    return () => { window.removeEventListener(CHANGED, refresh); window.removeEventListener(STORE_SETTINGS_EVENT, refresh); };
  }, []);
  return list;
}
