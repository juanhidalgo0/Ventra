// SOLO DESARROLLO: la pantalla Mensajes (Ventra Conecta) con charlas de ejemplo, sin backend, nube ni login.
// Se abre con `npm run dev` en /conecta-preview.html (no forma parte del build).
// ?rol=cajera muestra lo que ve un empleado (sin Ajustes) · ?sin=1 muestra la pantalla para sumarlo.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes, Navigate } from 'react-router-dom';
import '../index.css';
import { useAuthStore } from '../stores/authStore';
import { useExampleData } from '../services/conecta';
import { exampleBackend } from '../services/conectaExample';
import AppToaster from '../components/common/AppToaster';
import ConectaScreen from '../components/conecta/ConectaScreen';

const params = new URLSearchParams(location.search);
const cajera = params.get('rol') === 'cajera';
useAuthStore.setState({ user: cajera ? { id: 'u7', username: 'caro', fullName: 'Caro', role: 'CASHIER' } : { id: 'u1', username: 'admin', fullName: 'Juan', role: 'ADMIN' }, isAuthenticated: true } as any);
const b = exampleBackend();
if (params.get('sin') === '1') {
  const config = b.config.bind(b);
  b.config = (id, on) => config(id, () => on(null));
}
useExampleData(b);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <div className="h-screen flex flex-col bg-slate-50 dark:bg-slate-950">
        <Routes>
          <Route path="/mensajes/*" element={<ConectaScreen />} />
          <Route path="*" element={<Navigate to="/mensajes" replace />} />
        </Routes>
      </div>
      <AppToaster />
    </HashRouter>
  </StrictMode>,
);
