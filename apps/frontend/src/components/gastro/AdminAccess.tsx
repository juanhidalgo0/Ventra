import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Settings } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { useAuthStore } from '../../stores/authStore';

/** El dueño (con su cuenta o con la clave puesta en este equipo) */
export const useOwnerAccess = () => {
  const admin = useAuthStore((s) => s.user?.role === 'ADMIN');
  return admin || sessionStorage.getItem('admin_unlocked') === 'true';
};

/**
 * Igual que el botón de la caja: el dueño entra al panel con todo; un empleado tiene que poner la
 * clave del administrador. El salón y la cocina se usan en pantalla completa, sin el menú del panel.
 */
export default function AdminAccessButton({ className = '' }: { className?: string }) {
  const navigate = useNavigate();
  const owner = useOwnerAccess();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const unlock = async () => {
    if (!password || busy) return;
    setBusy(true);
    try {
      const { data } = await api.post('/auth/admin-unlock', { password });
      if (data.user.role !== 'ADMIN') { toast.error('El usuario ingresado no es administrador'); return; }
      sessionStorage.setItem('admin_unlocked', 'true');
      localStorage.setItem('admin_unlocked', 'true');
      sessionStorage.setItem('adminAccessToken', data.accessToken);
      sessionStorage.setItem('adminRefreshToken', data.refreshToken);
      setOpen(false);
      setPassword('');
      navigate('/dashboard');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Credenciales incorrectas');
    } finally { setBusy(false); }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => (owner ? navigate('/dashboard') : setOpen(true))}
        title="Panel de administración"
        aria-label="Panel de administración"
        className={`shrink-0 size-11 rounded-xl bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white flex items-center justify-center active:scale-95 transition ${className}`}
      >
        <Settings className="size-5" strokeWidth={2.5} />
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-xl p-6 w-full max-w-sm shadow-xl border border-slate-300 dark:border-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center"><Lock className="w-5 h-5" /></div>
              <div>
                <h3 className="text-lg font-bold text-slate-800 dark:text-white leading-none">Acceso Admin</h3>
                <p className="text-[10px] uppercase font-bold tracking-widest text-slate-500 mt-1">Autorización Requerida</p>
              </div>
            </div>
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') unlock(); if (e.key === 'Escape') setOpen(false); }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-4 py-3 outline-none focus:border-rose-500 mb-6 text-sm font-semibold"
              placeholder="Contraseña"
            />
            <div className="flex gap-3 justify-end">
              <button onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium text-sm">Cancelar</button>
              <button onClick={unlock} disabled={busy} className="px-4 py-2 rounded-lg bg-rose-600 text-white hover:bg-rose-700 font-medium text-sm disabled:opacity-60">Acceder</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
