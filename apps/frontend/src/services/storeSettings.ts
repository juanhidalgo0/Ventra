import api from './api';

/**
 * Configuración del COMERCIO (no del equipo) guardada en el servidor (/settings, tabla
 * store_settings). El sync la lleva a las otras cajas, a la nube y al celular: reinstalar o
 * entrar desde otro dispositivo ya no la pierde.
 *
 * Las pantallas la siguen leyendo de localStorage como siempre; acá se baja lo del servidor a
 * localStorage y se sube lo que se cambia con `setStoreSetting`. Lo que es de cada equipo
 * (impresora, modo rendimiento, conexión, vista del POS) se queda solo en el navegador.
 */

/** Ajuste del comercio → clave de localStorage donde lo leen las pantallas. */
const SHARED: Record<string, string> = {
  business_profile: 'business_profile',
  /** Todos los rubros del comercio (JSON), el principal primero: un almacén con carnicería */
  business_profiles: 'business_profiles',
  business_features: 'business_features',
  /** Qué hace el comercio con Ventra (mostrador, online, turnos): ordena el menú */
  business_intents: 'business_intents',
  /** La bienvenida del primer uso ya se hizo (en cualquier equipo del comercio) */
  onboarding_done: 'onboarding_done',
  /** Ya compartió el link de reservas alguna vez (paso de "Primeros pasos") */
  agenda_link_shared: 'agenda_link_shared',
  /** Lista de control de la agenda: lo que el dueño marcó "Está bien así" (JSON de ids, ver services/agendaCheck) */
  agenda_check_ok: 'agenda_check_ok',
  store_name: 'gd_store_name',
  /** Datos del comercio para la nota de venta y el remito (si no, los de facturación) */
  store_address: 'gd_store_address',
  store_phone: 'gd_store_phone',
  store_cuit: 'gd_store_cuit',
  store_iva: 'gd_store_iva',
  store_iibb: 'gd_store_iibb',
  /** Logo para las impresiones (imagen chica en data URL, opcional: ver StoreLogoField) */
  store_logo: 'gd_store_logo',
  /** Color del comercio en el ingreso y la carga (ver utils/storeBrand) */
  store_color: 'gd_store_color',
  /** Ticket: logo arriba ('1' / '0'), QR al pie ('none' | 'store' | 'whatsapp' + su link) y mensaje propio (ver utils/ticketLook) */
  ticket_logo: 'ventra_ticket_logo',
  ticket_qr: 'ventra_ticket_qr',
  ticket_qr_url: 'ventra_ticket_qr_url',
  ticket_footer: 'ventra_ticket_footer',
  /** Inicio de actividades (AAAA-MM-DD), para el encabezado de las hojas */
  store_start_date: 'gd_store_start',
  /** Numeración de las hojas impresas (punto de venta y desde qué número): JSON, ver SalesNoteSheet */
  doc_numbering: 'ventra_doc_numbering',
  allow_negative_stock: 'allow_negative_stock',
  low_stock_alerts: 'low_stock_alerts',
  hourly_rate: 'hourly_rate',
  /** Valor de la hora propio de cada empleado (JSON { id: pesos }, ver utils/hourlyRates) */
  hourly_rates: 'hourly_rates',
  pos_disable_change_calculator: 'pos_disable_change_calculator',
  /** Posnets del comercio (JSON [{ id, name }]): los mismos botones de cobro en todas las cajas */
  posnet_configs: 'posnet_configs',
  virtual1_code: 'virtual1_code',
  virtual2_code: 'virtual2_code',
  virtual1_surcharge: 'virtual1_surcharge',
  virtual2_surcharge: 'virtual2_surcharge',
  purchase_default_margin: 'purchase_default_margin',
  purchase_use_iva: 'purchase_use_iva',
  // Compras: ocultar el margen y el comprobante de siempre de cada proveedor (Factura A, presupuesto…)
  purchase_hide_margin: 'purchase_hide_margin',
  purchase_doc_kinds: 'purchase_doc_kinds',
  /** Boletas escaneadas desde el celular: JSON { enabled, keepMargin, round } (ver PurchasesService.scanSettings) */
  purchase_auto: 'purchase_auto',
  /** Los cobros de los empleados esperan que el dueño los acepte para bajar la deuda ('1' / '0') */
  payment_approval: 'payment_approval',
  seller_own_clients: 'seller_own_clients',
  earnings_division_partners: 'earnings_division_partners',
  /** Los empleados pueden registrar su consumo (sin cargo, solo descuenta stock): '1' / '0' */
  employee_consumption: 'employee_consumption',
  /** Control de anulaciones: '0' = este comercio no lo tiene (lo apaga Ventra; se va a cobrar como extra). Sin valor, prendido */
  void_control: 'void_control',
  /** Por qué está prendido o no y hasta cuándo (JSON { why, until, price }): lo escribe la nube, ver utils/voidControl */
  void_control_info: 'void_control_info',
  /** Descuentos a mano en la caja (por producto y en la Venta rápida): '1' / '0', prendido de entrada (ver utils/posDiscounts) */
  pos_line_discounts: 'pos_line_discounts',
  /** Cambiar el precio en el ticket: '1' / '0', apagado de entrada, y los empleados (ids, JSON) que pueden (ver utils/priceEdit) */
  pos_price_edit: 'pos_price_edit',
  pos_price_edit_users: 'pos_price_edit_users',
  /** Después de cobrar queda el último cliente ('1') o vuelve a Consumidor final (de entrada, ver utils/keepClient) */
  pos_keep_client: 'pos_keep_client',
  /** Con payment_approval prendido: empleados (ids, JSON) cuyos cobros bajan la deuda sin aceptarlos */
  payment_approval_free: 'payment_approval_free',
  /** Con payment_approval prendido: 'calle' = solo lo cobrado desde el celular o por un vendedor; sin valor, todos los empleados */
  payment_approval_scope: 'payment_approval_scope',
  /** Categorías de gastos del comercio (JSON, ver utils/expenseCategories) */
  expense_categories: 'ventra_expense_categories',
  /** Empleados: solo vender y cobrar ('1' / '0', ver utils/staffLimit) */
  staff_limited: 'staff_limited',
  /** Cartel "Cambios de costo" al confirmar una compra ('1' / '0', prendido de entrada; ver products/CostReviewModal) */
  purchase_cost_review: 'purchase_cost_review',
  /** Fondo inicial de la caja en pesos: queda siempre en el cajón (lo carga el dueño) */
    cash_opening_float: 'cash_opening_float',
  /** Cierre de caja a ciegas para los empleados: no ven lo esperado ni la diferencia ('1' / '0', ver utils/blindClose) */
  cash_blind_close: 'cash_blind_close',
  /** Con el cierre a ciegas: los empleados tampoco ven ni imprimen el reporte Z ('1' / '0') */
  cash_blind_close_z: 'cash_blind_close_z',
  /** Distribuidora: qué días se visita cada localidad (JSON, ver services/routeDays) */
  route_days: 'ventra_route_days',
  /** Distribuidora: comisión de los vendedores, en % de lo entregado (Informes) */
  seller_commission_pct: 'seller_commission_pct',
  /** Ventri, la mascota, en la caja: 'todos' (de entrada, también cajeros) | 'equipo' (dueño y encargados) | 'nadie' (ver components/common/Ventri) */
  ventri_caja: 'ventra_ventri_caja',
  /** Balanza: cómo viene armado el código de las etiquetas (JSON, ver utils/scaleLabel) */
  scale_format: 'ventra_scale_format',
  /** Carnicería: cuánto rinde cada corte en el último desposte (JSON, ver carniceria/DesposteScreen) */
  desposte_template: 'ventra_desposte_template',
};

export type StoreSettingKey = keyof typeof SHARED;

/** Avisa qué ajustes cambiaron porque llegaron del servidor (otro equipo los tocó). */
export const STORE_SETTINGS_EVENT = 'ventra:store-settings';

/** Ajustes cambiados en este equipo que todavía no llegaron al servidor (sin conexión, por ejemplo). */
const PENDING_KEY = 'store_settings_pending';

const readPending = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};
const writePending = (keys: string[]) => {
  try {
    if (keys.length) localStorage.setItem(PENDING_KEY, JSON.stringify([...new Set(keys)]));
    else localStorage.removeItem(PENDING_KEY);
  } catch { /* sin espacio */ }
};

const localValue = (key: string) => localStorage.getItem(SHARED[key]);

/** Demo pública: al arrancar una demo nueva, este navegador olvida lo que eligió en la anterior. */
export function forgetStoreSettings() {
  for (const lsKey of Object.values(SHARED)) localStorage.removeItem(lsKey);
  localStorage.removeItem(PENDING_KEY);
  localStorage.removeItem('posnet_configs_merged');
}

/** Solo el dueño guarda la configuración en el servidor (PUT /settings pide ADMIN). */
const isAdmin = () => {
  if (sessionStorage.getItem('admin_unlocked') === 'true') return true;
  try { return JSON.parse(localStorage.getItem('user') || 'null')?.role === 'ADMIN'; } catch { return false; }
};

let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing: Promise<void> | null = null;

/** Sube los ajustes pendientes. Sin permiso (cajero, suscripción vencida) quedan solo en este equipo. */
async function flush(): Promise<void> {
  if (flushing) return flushing;
  const keys = readPending();
  if (!keys.length) return;
  const values: Record<string, string | null> = {};
  for (const k of keys) if (SHARED[k]) values[k] = localValue(k);
  flushing = (async () => {
    try {
      await api.put('/settings', { values });
      // Lo que se cambió mientras subía queda para la próxima
      writePending(readPending().filter((k) => !(k in values) || localValue(k) !== values[k]));
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 401 || status === 403 || status === 400) writePending(readPending().filter((k) => !(k in values)));
      // Sin conexión o servidor caído: se reintenta en la próxima sincronización
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/** Guarda un ajuste del comercio: queda en este equipo al instante y viaja al resto. */
export function setStoreSetting(key: StoreSettingKey, value: string) {
  if (localStorage.getItem(SHARED[key]) === value && !readPending().includes(key)) return; // sin cambios
  try { localStorage.setItem(SHARED[key], value); } catch { /* sin espacio */ }
  writePending([...readPending(), key]);
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 400);
}

/**
 * Baja los ajustes del servidor y los deja en localStorage. Los que el servidor todavía no
 * tiene (primera vez después de actualizar) se suben desde este equipo; si dos equipos los
 * suben a la vez, gana el primero y el otro lo adopta en la vuelta siguiente.
 */
/** Comercio de la caja web (lo pone cloud-host en la página) y si es una entrada de soporte de Ventra. */
const TENANT_KEY = 'store_settings_tenant';
const webTenant = (): string => { try { return String((window as any).__VENTRA_TENANT || ''); } catch { return ''; } };
const isSupport = (): boolean => { try { return (window as any).__VENTRA_SUPPORT === true; } catch { return false; } };

/**
 * La configuración guardada en este navegador es de un comercio: si se entra a otro (todos comparten
 * la dirección de la caja web), se olvida y se baja la del comercio nuevo. Antes se subía como propia
 * (así le aparecieron a un cliente los datos de otro comercio al entrar soporte).
 */
function guardTenant() {
  const tenant = webTenant();
  if (!tenant) return; // app de escritorio: un solo comercio
  let saved: string | null = null;
  try { saved = localStorage.getItem(TENANT_KEY); } catch { return; }
  // Primera vez con la marca: en una entrada normal lo guardado es de este comercio; en soporte nunca
  if (saved === tenant || (saved === null && !isSupport())) {
    if (saved === null) try { localStorage.setItem(TENANT_KEY, tenant); } catch { /* sin espacio */ }
    return;
  }
  forgetStoreSettings();
  try { localStorage.setItem(TENANT_KEY, tenant); } catch { /* sin espacio */ }
}

/**
 * Posnets: antes eran de cada PC. La primera vez que se comparten, cada caja suma los suyos a los del
 * comercio en vez de pisarse (si no, la PC que subía primero borraba los posnets de las otras).
 */
const POSNETS_MERGED = 'posnet_configs_merged';
function mergePosnetsOnce(remote: Record<string, unknown>, pending: Set<string>) {
  try {
    if (localStorage.getItem(POSNETS_MERGED) === '1') return;
    const parse = (v: unknown): { id: string; name: string }[] => {
      try { const l = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(l) ? l.filter((p) => p && p.id && p.name) : []; } catch { return []; }
    };
    const local = parse(localStorage.getItem('posnet_configs'));
    const shared = parse(remote.posnet_configs);
    if (shared.length && local.length) {
      const extra = local.filter((p) => !shared.some((s) => s.id === p.id));
      if (extra.length) {
        localStorage.setItem('posnet_configs', JSON.stringify([...shared, ...extra]));
        if (isAdmin() && !isSupport()) { pending.add('posnet_configs'); writePending([...readPending(), 'posnet_configs']); }
      }
    }
    // Sin lista en el servidor, la de esta PC sube como "faltante" (más abajo)
    if (shared.length || isAdmin()) localStorage.setItem(POSNETS_MERGED, '1');
  } catch { /* sin espacio: se intenta en la próxima */ }
}

export async function syncStoreSettings(): Promise<void> {
  guardTenant();
  let remote: Record<string, unknown>;
  try {
    const { data } = await api.get('/settings', { silent: true } as any);
    remote = data && typeof data === 'object' ? data : {};
  } catch {
    return; // backend viejo o sin conexión: queda lo local
  }
  const pending = new Set(readPending());
  mergePosnetsOnce(remote, pending);
  const changed: string[] = [];
  const missing: string[] = [];
  for (const [key, lsKey] of Object.entries(SHARED)) {
    if (pending.has(key)) continue; // lo cambiado acá y no subido todavía manda
    if (key in remote && remote[key] !== null && remote[key] !== undefined) {
      const value = typeof remote[key] === 'string' ? (remote[key] as string) : JSON.stringify(remote[key]);
      if (localStorage.getItem(lsKey) !== value) {
        try { localStorage.setItem(lsKey, value); changed.push(key); } catch { /* sin espacio */ }
      }
    } else if (localStorage.getItem(lsKey) !== null) {
      missing.push(key);
    }
  }
  // Soporte de Ventra: nunca sube lo de este navegador (es de otro comercio)
  if (missing.length && isAdmin() && !isSupport()) writePending([...readPending(), ...missing]);
  if (changed.length) window.dispatchEvent(new CustomEvent(STORE_SETTINGS_EVENT, { detail: changed }));
  await flush();
}

let started = false;
let lastRun = 0;

/** Primera sincronización de la sesión (haya andado o no): para decidir con los datos del comercio. */
let markReady: () => void = () => {};
const ready = new Promise<void>((resolve) => { markReady = resolve; });
export const whenStoreSettingsReady = () => ready;

/** Sincroniza al entrar, al volver a la ventana (como mucho una vez por minuto) y cada 5 minutos. */
export function startStoreSettingsSync(): () => void {
  if (started) return () => {};
  started = true;
  const run = () => { lastRun = Date.now(); syncStoreSettings().finally(markReady); };
  const onFocus = () => { if (Date.now() - lastRun > 60_000) run(); };
  run();
  const timer = setInterval(run, 5 * 60_000);
  window.addEventListener('focus', onFocus);
  return () => {
    started = false;
    clearInterval(timer);
    window.removeEventListener('focus', onFocus);
  };
}
