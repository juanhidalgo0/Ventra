const KEY = 'ventra_client_id';

/**
 * Identificador de esta terminal (pestaña/ventana). Sirve para que, cuando el
 * servidor pide cerrar sesión en todas las terminales de un usuario, la terminal
 * que originó el cierre no se cierre de golpe y pueda terminar su flujo
 * (imprimir el comprobante X, por ejemplo).
 */
export function getClientId(): string {
  try {
    let id = sessionStorage.getItem(KEY);
    if (!id) {
      id = (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      sessionStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'sin-id';
  }
}

const DEVICE_KEY = 'ventra_device_id';

/**
 * Identificador de esta PC o navegador: es el mismo aunque se cierre y se vuelva a abrir el programa,
 * igual que los tickets en espera (los dos viven en localStorage). getClientId() cambia en cada apertura:
 * con ese, el aviso de un ticket en espera quedaba pegado y no dejaba cerrar la caja (Paulos, 25/12).
 */
export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = `caja-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'caja-sin-id';
  }
}
