import axios from 'axios';
import { installWebSleep, isWebAsleep } from './webSleep';

const getBaseUrl = () => {
  const savedIp = localStorage.getItem('server_ip');
  const activePort = sessionStorage.getItem('active_backend_port') || '3001';
  // A saved server_ip that IS this page's own host means we're deployed on a
  // real domain and already talking to the right server — no LAN IP or extra
  // port involved, so keep it relative (same origin, same HTTPS). Only an ip
  // pointing at a DIFFERENT machine (an actual LAN "Conectar Cliente" setup)
  // needs the explicit http://ip:3001 form.
  if (savedIp && savedIp !== 'localhost' && savedIp !== '127.0.0.1' && savedIp !== window.location.host && savedIp !== window.location.hostname) {
    const hasPort = savedIp.includes(':');
    return `http://${savedIp}${hasPort ? '' : ':3001'}/api`;
  }
  if (window.location.protocol === 'file:' || window.location.protocol.startsWith('tauri') || window.location.hostname.includes('tauri')) {
    return `http://127.0.0.1:${activePort}/api`;
  }
  return '/api'; // Default proxy
};

/** Convierte una ruta del servidor ("/api/...") en una URL que una etiqueta <img> pueda cargar. */
export const resolveServerUrl = (url?: string | null) => {
  if (!url || !url.startsWith('/api/')) return url || undefined;
  return getBaseUrl().replace(/\/api$/, '') + url;
};

const api = axios.create({ 
  baseURL: getBaseUrl(), 
  timeout: 60000, // 60 seconds
});

/**
 * Cuántas lecturas (GET) están en curso: el aviso "Cargando datos…" de GlobalLoadingBar las
 * muestra, para que una pantalla que todavía espera no parezca vacía.
 */
let pendingGets = 0;
const pendingListeners = new Set<(n: number) => void>();
const setPending = (delta: number) => {
  pendingGets = Math.max(0, pendingGets + delta);
  pendingListeners.forEach((l) => l(pendingGets));
};
export const onPendingRequests = (l: (n: number) => void) => {
  pendingListeners.add(l);
  l(pendingGets);
  return () => { pendingListeners.delete(l); };
};

api.interceptors.request.use((config) => {
  if ((config.method || 'get').toLowerCase() === 'get' && !(config as any)._counted && !(config as any).silent && !isWebAsleep()) {
    (config as any)._counted = true;
    setPending(1);
  }
  // Dynamically update baseURL in case it changed in localStorage
  config.baseURL = getBaseUrl();
  
  // Use admin token if admin mode is unlocked and an admin token exists
  const isAdminUnlocked = sessionStorage.getItem('admin_unlocked') === 'true';
  const adminToken = sessionStorage.getItem('adminAccessToken');
  const token = (isAdminUnlocked && adminToken) ? adminToken : localStorage.getItem('accessToken');
  
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/**
 * Renueva la sesión una sola vez aunque fallen varios pedidos juntos, y reintenta unos
 * segundos si el servidor no responde (la caja en la nube tarda en despertar).
 */
let refreshing: Promise<string> | null = null;
function refreshSession(refreshToken: string): Promise<string> {
  if (!refreshing) {
    refreshing = (async () => {
      for (let i = 0; ; i++) {
        try {
          const { data } = await axios.post(`${getBaseUrl()}/auth/refresh`, { refreshToken }, { timeout: 20000 });
          localStorage.setItem('accessToken', data.accessToken);
          localStorage.setItem('refreshToken', data.refreshToken);
          return data.accessToken as string;
        } catch (e: any) {
          const st = e?.response?.status;
          if (st === 401 || st === 403 || i >= 4) throw e;
          await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
        }
      }
    })().finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  }
  return refreshing;
}

const doneCounting = (config: any) => {
  if (config?._counted) { config._counted = false; setPending(-1); }
};

api.interceptors.response.use(
  (response) => {
    doneCounting(response.config);
    // La lista de productos trae la foto como enlace "/api/product-images/..." (no la foto en
    // sí): se completa acá para que cualquier <img> la pueda cargar, también en la app de escritorio.
    if (/^\/?products(\?|$)/.test(response.config.url || '') && Array.isArray(response.data)) {
      for (const p of response.data) if (p && typeof p.imageUrl === 'string') p.imageUrl = resolveServerUrl(p.imageUrl) ?? null;
    }
    return response;
  },
  async (error) => {
    const cfg: any = error.config;
    // El servidor todavía arranca, o está ocupado bajando datos de la nube (503): las lecturas se
    // reintentan solas unos segundos en lugar de dejar la pantalla vacía.
    const status = error.response?.status;
    const transient = !error.response || status === 502 || status === 503 || status === 504;
    if (cfg && !cfg.silent && (cfg.method || 'get').toLowerCase() === 'get' && transient && error.code !== 'ERR_CANCELED' && (cfg._tries || 0) < 6) {
      cfg._tries = (cfg._tries || 0) + 1;
      await new Promise((r) => setTimeout(r, Math.min(1000 * cfg._tries, 4000)));
      return api(cfg);
    }
    doneCounting(cfg);
    // Suscripción vencida (pasada la gracia): el servidor rechaza cualquier registro
    if (error.response?.status === 403 && error.response?.data?.code === 'SUBSCRIPTION_READ_ONLY') {
      import('react-hot-toast').then(({ default: toast }) =>
        toast.error(error.response.data.message, { id: 'subscription-read-only', duration: 8000 }));
      doneCounting(cfg);
      return Promise.reject(error);
    }
    const originalRequest = error.config;
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      
      const isAdminUnlocked = sessionStorage.getItem('admin_unlocked') === 'true';
      const adminRefreshToken = sessionStorage.getItem('adminRefreshToken');
      
      if (isAdminUnlocked && adminRefreshToken) {
        try {
          const { data } = await axios.post(`${getBaseUrl()}/auth/refresh`, { refreshToken: adminRefreshToken });
          sessionStorage.setItem('adminAccessToken', data.accessToken);
          sessionStorage.setItem('adminRefreshToken', data.refreshToken);
          originalRequest.headers.Authorization = `Bearer ${data.accessToken}`;
          return api(originalRequest);
        } catch {
          // If refresh fails, lock admin mode
          sessionStorage.removeItem('admin_unlocked');
          sessionStorage.removeItem('adminAccessToken');
          sessionStorage.removeItem('adminRefreshToken');
        }
      }
      
      const refreshToken = localStorage.getItem('refreshToken');
      if (refreshToken) {
        try {
          const accessToken = await refreshSession(refreshToken);
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          return api(originalRequest);
        } catch (refreshError: any) {
          // Solo se cierra la sesión si el servidor la rechazó. Si no respondió (sin internet,
          // o la caja en la nube todavía arrancando) se deja como está y se reintenta después.
          const st = refreshError?.response?.status;
          if (st !== 401 && st !== 403) { doneCounting(originalRequest); return Promise.reject(error); }
          import('../stores/authStore').then(({ useAuthStore }) => {
            useAuthStore.getState().logout();
          }).catch(() => {
            localStorage.clear();
          }).finally(() => {
            goToLogin();
          });
        }
      } else {
        import('../stores/authStore').then(({ useAuthStore }) => {
          useAuthStore.getState().logout();
        }).catch(() => {
          localStorage.clear();
        }).finally(() => {
          goToLogin();
        });
      }
    }
    doneCounting(originalRequest);
    return Promise.reject(error);
  }
);

// Si el usuario ya está en la pantalla de conexión o de login no lo movemos:
// un 401 de un pedido en segundo plano lo sacaba de "Conectar Cliente" a los 1-2 s.
function goToLogin() {
  const hash = window.location.hash;
  if (hash.startsWith('#/setup') || hash.startsWith('#/login')) return;
  window.location.hash = '#/login';
}

// Caja web: una pestaña olvidada deja de consultar, así la caja de la nube se puede apagar
installWebSleep(api);

export default api;
