// "Tamaño de letra" (Configuración > Sistema): Normal o Grande, guardado por PC.
//
// En la app de escritorio se usa el zoom propio de la ventana (comando set_zoom de
// src-tauri): todo se agranda un 15% y la pantalla se reacomoda sola; al imprimir,
// la ventana vuelve al 100% para que el ticket salga igual.
// En el navegador (caja web) no se aplica nada: el zoom de CSS agranda también los
// altos de pantalla completa y deja barras de desplazamiento, así que ahí se usa el
// zoom del navegador (Ctrl y +), que además cada navegador recuerda solo.
// La app del celular no lo usa.

const KEY = 'letra_grande';
export const ZOOM_GRANDE = 1.15;

const tauriInvoke = (): ((cmd: string, args?: any) => Promise<any>) | null => {
  const t = (window as any).__TAURI__;
  return t ? (t.core?.invoke || t.invoke || null) : null;
};

/** true en la app de escritorio (ahí la opción funciona). */
export const letraDisponible = () => !!tauriInvoke();

export function isLetraGrande(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

/** Aplica el tamaño guardado. Se llama al arrancar y al cambiarlo. */
export async function aplicarLetra(): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke('set_zoom', { factor: isLetraGrande() ? ZOOM_GRANDE : 1 });
  } catch {
    // Versión de escritorio anterior (sin set_zoom): queda en tamaño normal
  }
}

export async function setLetraGrande(on: boolean): Promise<void> {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* sin almacenamiento */ }
  await aplicarLetra();
}
