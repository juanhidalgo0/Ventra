import React from 'react';
import { useLocation } from 'react-router-dom';
import { reportError } from '../../services/errorReport';

interface GuardProps { pathname: string; children: React.ReactNode }

/** Si una pantalla falla, se avisa ahí mismo: el menú, la caja y el ticket armado siguen. */
class Guard extends React.Component<GuardProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  // React no manda a window los errores atrapados acá: se reportan a mano (admin, pestaña Cajas)
  componentDidCatch(error: unknown) { reportError(error, `Pantalla ${this.props.pathname}`); }

  componentDidUpdate(prev: GuardProps) {
    if (this.state.failed && prev.pathname !== this.props.pathname) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="h-full min-h-[50vh] flex flex-col items-center justify-center text-center p-8">
        <p className="text-[18px] font-bold text-slate-900 dark:text-slate-100">Esta pantalla no se pudo abrir</p>
        <p className="mt-1.5 max-w-sm text-[14px] text-slate-600 dark:text-slate-300">El resto de Ventra sigue funcionando. Probá de nuevo o entrá a otra pantalla.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button onClick={() => this.setState({ failed: false })} className="btn-primary h-10 px-4">Probar de nuevo</button>
          <button onClick={() => window.location.reload()} className="btn-secondary h-10 px-4">Recargar Ventra</button>
        </div>
      </div>
    );
  }
}

export default function ScreenGuard({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return <Guard pathname={pathname}>{children}</Guard>;
}
