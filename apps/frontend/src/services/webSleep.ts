/**
 * Pestaña olvidada de la caja web.
 *
 * Con la caja abierta, la app le pregunta al servidor cada 10 a 60 segundos. En la PC del local no
 * cuesta nada, pero en la web cada comercio tiene su proceso en la nube y con una pestaña olvidada
 * de fondo no se apagaba nunca: memoria ocupada día y noche por alguien que no está.
 *
 * Duerme si la pestaña lleva HIDDEN_MS de fondo, o UNTOUCHED_MS a la vista sin que nadie la toque.
 * Dormida no hace consultas (GET) ni mantiene el websocket: quedan esperando y salen juntas apenas
 * alguien vuelve. Lo que se guarda (POST, PUT…) sale siempre. No duerme nunca si el comercio está
 * vinculado con GO (tiene que sonar el pedido y su caja en la nube va siempre prendida).
 *
 * Solo en la caja web (window.__VENTRA_TENANT): en la PC, el celular en la red del local y la demo
 * no cambia nada.
 */
export const HIDDEN_MS = 10 * 60_000;
export const UNTOUCHED_MS = 3 * 60 * 60_000;

export interface SleeperDeps {
  now: () => number;
  hidden: () => boolean;
  /** Antes de dormir: ¿este comercio tiene que seguir escuchando (GO)? Ante la duda, true. */
  mustStayAwake: () => Promise<boolean>;
  onSleep: () => void;
  onWake: () => void;
}

export function createSleeper(d: SleeperDeps) {
  let asleep = false;
  let checking = false;
  let touchedAt = d.now();
  let hiddenSince = d.hidden() ? d.now() : 0;
  let wake: () => void = () => {};
  let awake: Promise<void> = Promise.resolve();
  const parked = new Map<string, Promise<any>>();

  const due = () => {
    const t = d.now();
    return (hiddenSince > 0 && t - hiddenSince >= HIDDEN_MS) || t - touchedAt >= UNTOUCHED_MS;
  };

  return {
    isAsleep: () => asleep,
    /** Cada minuto: si corresponde, duerme. */
    async tick() {
      if (asleep || checking || !due()) return;
      checking = true;
      try {
        const stay = await d.mustStayAwake().catch(() => true);
        // Mientras se preguntaba pudo volver la persona
        if (stay || !due()) return;
        asleep = true;
        awake = new Promise((r) => { wake = r; });
        d.onSleep();
      } finally { checking = false; }
    },
    /** Alguien tocó la pantalla o volvió a la pestaña. */
    touch() {
      touchedAt = d.now();
      if (d.hidden()) return;
      hiddenSince = 0;
      if (!asleep) return;
      asleep = false;
      parked.clear();
      d.onWake();
      wake();
    },
    visibility() {
      if (d.hidden()) { if (!hiddenSince) hiddenSince = d.now(); } else this.touch();
    },
    /** Una consulta: despierto sale ya; dormido espera, y las repetidas comparten la misma. */
    get<T>(key: string, run: () => Promise<T>): Promise<T> {
      if (!asleep) return run();
      let p = parked.get(key);
      if (!p) { p = awake.then(run); parked.set(key, p); }
      return p as Promise<T>;
    },
  };
}

type Sleeper = ReturnType<typeof createSleeper>;
let sleeper: Sleeper | null = null;

export const isWebAsleep = () => !!sleeper?.isAsleep();

/** Arranca el control (una sola vez, desde services/api). `api.get` pasa a esperar mientras duerme. */
export function installWebSleep(api: any) {
  if (sleeper || typeof window === 'undefined' || !(window as any).__VENTRA_TENANT) return;
  const realGet = api.get.bind(api);
  const ws = () => import('./websocket').then((m) => m.wsService);
  const s = (sleeper = createSleeper({
    now: () => Date.now(),
    hidden: () => document.hidden,
    mustStayAwake: async () => {
      // Sin sesión (pantalla de login) no hay a quién avisarle
      if (!localStorage.getItem('accessToken')) return false;
      const { data } = await realGet('/go/status', { silent: true });
      return data?.linked !== false;
    },
    onSleep: () => { ws().then((w) => { if (s.isAsleep()) w.pause(); }); },
    onWake: () => { ws().then((w) => w.resume()); },
  }));
  api.get = (url: string, cfg?: any) => s.get(`${url}|${JSON.stringify(cfg?.params ?? null)}`, () => realGet(url, cfg));
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel']) window.addEventListener(ev, () => s.touch(), { passive: true, capture: true });
  window.addEventListener('focus', () => s.touch());
  document.addEventListener('visibilitychange', () => s.visibility());
  setInterval(() => { s.tick(); }, 60_000);
}
