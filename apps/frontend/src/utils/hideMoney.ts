import { createContext, useContext, useState } from 'react';

/** Ojito del panel: tapa los importes para que no los lea quien pasa. Queda como se dejó en esta PC. */
const KEY = 'ventra_hide_money';
export const HIDDEN_MONEY = '$ ••••';
export const HideMoney = createContext(false);
export const useMoneyHidden = () => useContext(HideMoney);

export function useHideMoney(): [boolean, () => void] {
  const [on, setOn] = useState(() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } });
  return [on, () => { const v = !on; setOn(v); try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* sin almacenamiento */ } }];
}
