/**
 * Varios comercios en el mismo navegador (grupos de comercios / multi-sucursal).
 *
 * Todos los comercios comparten la dirección de la caja web (web.ventra.store), así que comparten
 * el localStorage: la sesión del POS, las ventas sin conexión que esperan subirse, el borrador de
 * una compra, la configuración del comercio… Al arrancar, si la página es de otro comercio que el
 * de la última vez (lo dice el anfitrión en window.__VENTRA_TENANT), se guarda todo lo del anterior
 * aparte y se trae lo que este comercio había dejado. Volver al primero lo deja como estaba,
 * incluidas sus ventas pendientes, que nunca viajan a otro comercio.
 *
 * Queda de este equipo (no se separa): tema, modo rendimiento, conexión, recorridos vistos y la
 * identidad del navegador. En la app de escritorio no hay __VENTRA_TENANT: no hace nada.
 *
 * Se importa primero en main.tsx: antes que cualquier store lea el navegador.
 */
const ACTIVE = 'ventra_active_tenant';
const SNAP = 'ventra_tenant_snap:';
const DEVICE_KEYS = new Set([
  ACTIVE, 'theme', 'performance_mode', 'connection_mode', 'server_ip', 'saved_client_ip', 'pwa_install_dismissed', 'terminal_uuid', 'demo_plan',
]);
const isDeviceKey = (k: string) => DEVICE_KEYS.has(k) || k.startsWith(SNAP) || k.startsWith('ventra_tours_seen') || k.startsWith('ventra_demo');
/** Lo de la pestaña que es de un comercio (candado de administrador, entrada de soporte) */
const SESSION_KEYS = ['admin_unlocked', 'adminAccessToken', 'adminRefreshToken', 'ventra_support_entered', 'active_backend_port'];

export const webTenant = (): string => { try { return String((window as any).__VENTRA_TENANT || ''); } catch { return ''; } };

function storeKeys(): string[] {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && !isDeviceKey(k)) out.push(k);
  }
  return out;
}

/** Ventas cobradas sin conexión que todavía no subieron (no se cambia de comercio con eso pendiente) */
export function pendingOfflineSales(): number {
  try { const q = JSON.parse(localStorage.getItem('pos_offline_sales_queue') || '[]'); return Array.isArray(q) ? q.length : 0; } catch { return 0; }
}

/** Guarda lo del comercio `from` aparte y deja el navegador con lo de `to`. */
export function swapTenant(from: string | null, to: string) {
  if (from) {
    const snap: Record<string, string> = {};
    for (const k of storeKeys()) snap[k] = localStorage.getItem(k) as string;
    try { localStorage.setItem(SNAP + from, JSON.stringify(snap)); } catch { /* sin espacio: lo del anterior se pierde, nunca se mezcla */ }
  }
  for (const k of storeKeys()) localStorage.removeItem(k);
  try { SESSION_KEYS.forEach((k) => sessionStorage.removeItem(k)); } catch { /* sin almacenamiento */ }
  try {
    const saved = JSON.parse(localStorage.getItem(SNAP + to) || 'null');
    if (saved && typeof saved === 'object') for (const [k, v] of Object.entries(saved)) if (!isDeviceKey(k)) localStorage.setItem(k, String(v));
    localStorage.removeItem(SNAP + to);
  } catch { /* copia rota: arranca limpio */ }
  localStorage.setItem(ACTIVE, to);
}

function guard() {
  const tenant = webTenant();
  if (!tenant) return;
  let active: string | null = null;
  try { active = localStorage.getItem(ACTIVE); } catch { return; }
  if (active === tenant) return;
  // Primera vez con esta marca: lo que hay es de este comercio (o de soporte, que ya se cuida solo)
  if (active === null) { try { localStorage.setItem(ACTIVE, tenant); } catch { /* sin espacio */ } return; }
  swapTenant(active, tenant);
}

guard();
