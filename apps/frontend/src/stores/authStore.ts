import { create } from 'zustand';
import api from '../services/api';
import { wsService } from '../services/websocket';

// Versiones anteriores guardaban la clave de administrador en texto plano: se borra al abrir
try { localStorage.removeItem('admin_password'); } catch { /* sin almacenamiento */ }

interface User { id: string; username: string; fullName: string; role: string; /** Distribuidora: VENDEDOR | CHOFER | MOSTRADOR */ workRole?: string | null; avatarUrl?: string; /** Profesional de la agenda con usuario propio: ve solo sus turnos */ agendaStaffId?: string | null; }

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  /** Soporte de Ventra en la caja en la nube: entra como el administrador del comercio */
  supportLogin: () => Promise<void>;
  /** Recién llegado de otro comercio del grupo (caja web): entra como administrador, una sola vez */
  groupLogin: () => Promise<void>;
  logout: () => void;
  checkAuth: () => void;
  autoLoginAdmin: () => Promise<void>;
  resetAdminUnlock: () => void;
  setUser: (user: User) => void;
}

let groupLoginOnce: Promise<any> | null = null;

export const useAuthStore = create<AuthState>((set) => ({
  user: JSON.parse(localStorage.getItem('user') || 'null'),
  isAuthenticated: !!localStorage.getItem('accessToken'),
  isLoading: false,

  login: async (username, password) => {
    set({ isLoading: true });
    try {
      // Instalada como app (PWA): sesión larga, para que el dueño no tenga que volver a entrar
      const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
      const { data } = await api.post('/auth/login', { username, password, ...(installed ? { longSession: true } : {}) });
      localStorage.setItem('accessToken', data.accessToken);
      localStorage.setItem('refreshToken', data.refreshToken);
      localStorage.setItem('user', JSON.stringify(data.user));
      set({ user: data.user, isAuthenticated: true, isLoading: false });
      wsService.connect();
    } catch (error: any) {
      set({ isLoading: false });
      throw new Error(error.response?.data?.message || 'Error al iniciar sesión');
    }
  },

  groupLogin: async () => {
    set({ isLoading: true });
    try {
      // El anfitrión deja entrar una sola vez: un segundo pedido (la pantalla montada dos veces)
      // volvería con 401 y cerraría la sesión recién abierta. Todos esperan el mismo pedido.
      groupLoginOnce ||= api.post('/auth/group-login');
      const { data } = await groupLoginOnce;
      localStorage.setItem('accessToken', data.accessToken);
      localStorage.setItem('refreshToken', data.refreshToken);
      localStorage.setItem('user', JSON.stringify(data.user));
      set({ user: data.user, isAuthenticated: true, isLoading: false });
      wsService.connect();
    } catch (error: any) {
      set({ isLoading: false });
      throw new Error(error.response?.data?.message || 'Entrá con tu usuario y clave');
    }
  },

  supportLogin: async () => {
    set({ isLoading: true });
    try {
      const { data } = await api.post('/auth/support-login');
      localStorage.setItem('accessToken', data.accessToken);
      localStorage.setItem('refreshToken', data.refreshToken);
      localStorage.setItem('user', JSON.stringify(data.user));
      set({ user: data.user, isAuthenticated: true, isLoading: false });
      wsService.connect();
    } catch (error: any) {
      set({ isLoading: false });
      throw new Error(error.response?.data?.message || 'No se pudo entrar como soporte');
    }
  },

  logout: () => {
    // Clear admin unlock flag and tokens on logout
    sessionStorage.removeItem('admin_unlocked');
    sessionStorage.removeItem('adminAccessToken');
    sessionStorage.removeItem('adminRefreshToken');
    localStorage.removeItem('admin_unlocked');
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
    wsService.disconnect();
    set({ user: null, isAuthenticated: false });
    set({ user: null, isAuthenticated: false });
  },

  checkAuth: () => {
    const token = localStorage.getItem('accessToken');
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    if (token && user) { set({ user, isAuthenticated: true }); wsService.connect(); }
  },
  // Clear accessToken to ensure credentials are requested on every fresh app run
  autoLoginAdmin: async () => {
    // Disabled to always prompt for credentials (username/password) on app startup
  },
  // Reset admin unlock flag after password change
  resetAdminUnlock: () => {
    sessionStorage.setItem('admin_unlocked', 'true');
  },
  setUser: (user) => {
    localStorage.setItem('user', JSON.stringify(user));
    set({ user });
  }
}));
