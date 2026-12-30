import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

/** Puerto del servidor que arrancó la app de la PC (null fuera de la app o si no contesta). */
async function tauriBackendPort(): Promise<number | null> {
  const tauri = (window as any).__TAURI__;
  const invoke = tauri?.core?.invoke || tauri?.invoke;
  if (!invoke) return null;
  try {
    const port = Number(await invoke('get_backend_port'));
    return port > 0 ? port : null;
  } catch { return null; }
}
import { useAuthStore } from '../../stores/authStore';

import { Eye, EyeOff, Loader2, ArrowLeft, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { forgetStoreSettings } from '../../services/storeSettings';
import AuthLayout, { authCard, authInput, authLabel, authLead, authPrimaryButton, authTitle } from './AuthLayout';
import AdminRecovery from './AdminRecovery';
import FirstLink from './FirstLink';
import OpeningScreen from '../common/OpeningScreen';
import { UserCards, NumberPad, type LoginUser } from './UserCards';
import { usePlanStore, PLANS, SOLD_PLANS, type PlanId } from '../../stores/planStore';
import { startDemo, applyDemoLink } from '../../demo/session';
import { pendingDemoLink } from '../../demo/link';
import { IS_DEMO_LOCAL } from '../../demo/flag';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isInitialized, setIsInitialized] = useState(true);
  const [checkLoading, setCheckLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [demoUserOpen, setDemoUserOpen] = useState(false);
  const [demoLoading, setDemoLoading] = useState<PlanId | null>(null);
  // Las landings por rubro mandan a la demo con ?plan= (ej. /peluquerias → agenda): ese plan va marcado
  const [demoSuggested] = useState<PlanId>(() => {
    const p = new URLSearchParams(window.location.search).get('plan') as PlanId | null;
    return p && SOLD_PLANS.includes(p) ? p : 'full';
  });
  const [showBackToSetup, setShowBackToSetup] = useState(false);
  const [recovering, setRecovering] = useState(false);

  const [loadingMessage, setLoadingMessage] = useState('Abriendo la caja…');

  // Caja adicional que no encuentra a la principal
  const [serverLost, setServerLost] = useState(false);
  // Tarjetas con los usuarios del comercio (solo dentro del local: por internet el servidor no las da)
  const [users, setUsers] = useState<LoginUser[]>([]);
  const [usersTick, setUsersTick] = useState(0);
  const [picked, setPicked] = useState<LoginUser | null>(null);
  const [manual, setManual] = useState(false);
  // Clave mal: se dice ahí mismo, con un temblor corto (el número lo repite si vuelve a fallar)
  const [wrong, setWrong] = useState<{ text: string; n: number } | null>(null);

  const { login, supportLogin, groupLogin, isLoading } = useAuthStore();
  const navigate = useNavigate();
  // Sesión de soporte abierta desde ventra.store/admin en esta pestaña
  const [supportAvailable, setSupportAvailable] = useState(false);
  // Caja web: de qué comercio es esta caja (la sesión del navegador dura 400 días aunque Google ya no esté)
  const [webWho, setWebWho] = useState<{ email: string | null; staff: boolean } | null>(null);

  const enterAsSupport = () => {
    const rawHost = window.location.hostname;
    return supportLogin()
      .then(() => {
        const host = window.location.port ? `${rawHost}:${window.location.port}` : rawHost;
        localStorage.setItem('server_ip', host);
        localStorage.setItem('saved_client_ip', host);
        localStorage.setItem('connection_mode', 'CLIENT');
        navigate('/pos');
      })
      .catch(() => {
        // La entrada de soporte quedó guardada en este navegador (dura 8 horas) pero la caja ya no
        // la acepta: sin esto el dueño quedaba trabado acá, sin forma de entrar con su cuenta.
        // Se borra esa sesión y se va a la entrada con Google (solo en la caja en la nube).
        setSupportAvailable(false);
        toast.error('La entrada de soporte ya no vale. Te llevo a entrar con tu cuenta de Google…', { duration: 3000 });
        setTimeout(() => { window.location.href = '/_ventra/logout'; }, 2500);
      });
  };

  useEffect(() => {
    const rawHost = window.location.hostname;
    // La demo en el navegador nunca es una PC: entra siempre como la web, aunque se abra en localhost
    const isLocalDesktopContext = !IS_DEMO_LOCAL && (!rawHost || rawHost === 'localhost' || rawHost === '127.0.0.1' || rawHost.includes('tauri') || rawHost.endsWith('.localhost'));
    // Only show "back to server selection" when the user actually went through
    // that screen (desktop app choosing Iniciar Servidor / Conectar Cliente) —
    // irrelevant on the public web/demo deployment, which has no /setup flow.
    setShowBackToSetup(isLocalDesktopContext && !!localStorage.getItem('connection_mode'));

    // Deployed as a normal website: the backend is the same origin that served this
    // page (see services/api.ts), so just ask it directly instead of port-scanning
    // http://<domain>:3001-3005 — that scan can never succeed off a real domain and
    // used to leave this screen "loading" for up to 150 seconds before falling back.
    if (!isLocalDesktopContext) {
      // Soporte desde ventra.store/admin: el anfitrión de la nube ya validó el acceso,
      // así que se entra directo como el administrador del comercio, una sola vez por
      // pestaña. Si después se cierra la sesión, el login queda libre para probar otro
      // usuario (antes volvía a entrar solo como administrador y no había forma).
      // Fuera de la caja en la nube (la demo, por ejemplo) esa ruta no existe y vuelve
      // la página de la app en vez de JSON: se ignora sin avisar nada.
      fetch('/_ventra/whoami', { credentials: 'same-origin' })
        .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null))
        .catch(() => null)
        .then((who) => {
          if (who && !who.support) setWebWho({ email: who.email || null, staff: !!who.staff });
          // Recién llegado de otro comercio del grupo: el anfitrión deja entrar como administrador una vez
          if (who && !who.support && who.groupLogin) {
            return groupLogin()
              .then(() => {
                const host = window.location.port ? `${rawHost}:${window.location.port}` : rawHost;
                localStorage.setItem('server_ip', host);
                localStorage.setItem('saved_client_ip', host);
                localStorage.setItem('connection_mode', 'CLIENT');
                navigate('/pos');
              })
              .catch(() => { /* ya se usó o venció: queda la entrada normal */ });
          }
          if (!who?.support) return;
          setSupportAvailable(true);
          try {
            if (sessionStorage.getItem('ventra_support_entered')) return;
            sessionStorage.setItem('ventra_support_entered', '1');
          } catch { /* sin almacenamiento: se entra igual */ }
          return enterAsSupport();
        });

      Promise.all([
        api.get('/auth/init-status').then(({ data }) => setIsInitialized(data.initialized)),
        api.get('/system/info').then(({ data }) => setIsDemo(!!data.isDemo)).catch(() => {}),
      ])
        .catch(() => setIsInitialized(true))
        .finally(() => setCheckLoading(false));
      return;
    }

    let alive = true;
    const started = Date.now();
    const remote = localStorage.getItem('connection_mode') === 'CLIENT';
    const ready = (data: any) => {
      setIsInitialized(data.initialized);
      setCheckLoading(false);
      setServerLost(false);
    };

    /** Puerto del servidor de esta PC: se prueban todos juntos y gana el primero de la lista que contesta */
    const findLocal = async () => {
      // En la app de la PC el puerto lo eligió la propia app: es el único que vale. Si se probaran
      // otros, un programa ajeno en el 3001 (otra instalación, una demo de prueba) se quedaría con
      // la caja y el comercio vería datos o carteles que no son suyos ("Tu demo terminó").
      const tauriPort = await tauriBackendPort();
      if (tauriPort) sessionStorage.setItem('active_backend_port', String(tauriPort));
      const savedPort = Number(sessionStorage.getItem('active_backend_port')) || 0;
      const ports = tauriPort ? [tauriPort] : Array.from(new Set([savedPort, 3001, 3002, 3003, 3004, 3005].filter(Boolean)));
      const answers = await Promise.all(ports.map(async (p) => {
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), 800);
        try {
          const r = await fetch(`http://127.0.0.1:${p}/api/auth/init-status`, { signal: controller.signal });
          return r.ok ? { port: p, data: await r.json() } : null;
        } catch { return null; } finally { clearTimeout(id); }
      }));
      return answers.find(Boolean) || null;
    };

    const check = async () => {
      if (!alive) return;
      try {
        if (remote) {
          // Caja adicional: la que tiene que contestar es la principal, no la de esta PC
          const { data } = await api.get('/auth/init-status', { timeout: 3000, silent: true } as any);
          if (alive) ready(data);
          return;
        }
        const found = await findLocal();
        if (!alive) return;
        if (found) {
          sessionStorage.setItem('active_backend_port', String(found.port));
          ready(found.data);
          return;
        }
      } catch { /* todavía no contesta */ }
      if (!alive) return;
      const secs = (Date.now() - started) / 1000;
      if (remote && secs > 8) setServerLost(true);
      setLoadingMessage(remote ? 'Buscando la caja principal…'
        : secs >= 35 ? 'Sigue cargando. Si pasa más de un minuto, cerrá Ventra y volvé a abrirlo.'
        : secs >= 20 ? 'Ya casi está: cargando tus productos y ventas…'
        : secs >= 5 ? 'La primera vez tarda un poco más: estamos preparando todo.'
        : 'Abriendo la caja…');
      // Seguido al principio, para entrar apenas el servidor está listo
      if (remote || secs < 150) setTimeout(check, secs < 20 ? 300 : 1000);
      else setCheckLoading(false);
    };

    check();
    return () => { alive = false; };
  }, []);

  // Demo: el visitante elige qué plan probar; queda en su navegador. Los datos van en su
  // propia demo en el servidor (cada visitante tiene la suya)
  const handleDemoLogin = async (plan: PlanId) => {
    setDemoLoading(plan);
    try {
      await startDemo();
      usePlanStore.getState().setDemoPlan(plan);
      const link = pendingDemoLink();
      // Otro negocio en el mismo navegador: lo que eligió en la demo anterior no sigue
      if (link) forgetStoreSettings();
      await login('ADMIN', '1234');
      navigate(link ? applyDemoLink(link) : '/pos');
    } catch (err: any) {
      toast.error(err.message || 'No se pudo entrar a la demo');
    } finally {
      setDemoLoading(null);
    }
  };

  // Link del bot con el nombre del negocio: entra solo, sin elegir plan
  const demoLink = isDemo ? pendingDemoLink() : null;
  const demoLinkUsed = useRef(false);
  useEffect(() => {
    if (!demoLink || !isInitialized || demoLinkUsed.current) return;
    demoLinkUsed.current = true;
    handleDemoLogin(SOLD_PLANS.includes(demoLink.plan as PlanId) ? (demoLink.plan as PlanId) : 'full');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, isInitialized]);

  useEffect(() => {
    if (checkLoading || !isInitialized || isDemo || webWho?.staff) return;
    api.get('/auth/login-users', { silent: true } as any)
      .then(({ data }) => { if (Array.isArray(data)) setUsers(data); })
      .catch(() => { /* servidor de una versión anterior: queda el ingreso escribiendo el usuario */ });
  }, [checkLoading, isInitialized, isDemo, webWho, usersTick]);

  const pick = (u: LoginUser) => { setPicked(u); setUsername(u.username); setPassword(''); setWrong(null); };
  const back = () => { setPicked(null); setManual(false); setUsername(users.length === 1 ? users[0].username : ''); setPassword(''); setWrong(null); };
  // Un solo usuario: no hay nada que elegir
  const entering = picked || (users.length === 1 && !manual ? users[0] : null);
  useEffect(() => { if (users.length === 1) setUsername(users[0].username); }, [users]);

  // Después de traer los datos con Google: la PC ya tiene los usuarios del comercio
  const recheckInit = () => {
    setUsersTick((n) => n + 1);
    api.get('/auth/init-status').then(({ data }) => setIsInitialized(data.initialized)).catch(() => {});
    setUsername('');
    setPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (isDemo) await startDemo();
      await login(username, password);
      navigate('/pos');
    } catch (err: any) {
      const text = err.response?.data?.message || err.message;
      if (!entering) { toast.error(text); return; }
      setWrong((w) => ({ text, n: (w?.n || 0) + 1 }));
      setPassword('');
      document.getElementById('login-password')?.focus();
    }
  };

  const handleRegisterFirstAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegistering(true);
    try {
      await api.post('/auth/register-first-admin', { username, password });
      toast.success('¡Administrador creado con éxito!');
      await login(username, password);
      navigate('/pos');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al registrar administrador');
    } finally {
      setRegistering(false);
    }
  };

  const goToSetup = () => { localStorage.removeItem('server_ip'); localStorage.removeItem('connection_mode'); navigate('/setup'); };
  const changeSetup = showBackToSetup ? (
    <button
      type="button"
      onClick={goToSetup}
      className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
    >
      <ArrowLeft className="w-3.5 h-3.5" /> Cambiar cómo se usa esta PC
    </button>
  ) : undefined;

  if (checkLoading) {
    return (
      <OpeningScreen status={loadingMessage}>
        {serverLost && (
          <div className="mt-5">
            <p className="text-[13px] text-slate-600 leading-snug">La PC principal no contesta. Fijate que esté prendida, con Ventra abierto y en la misma red.</p>
            <button type="button" onClick={goToSetup} className="mt-3 h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[13.5px] font-medium cursor-pointer">Cambiar cómo se usa esta PC</button>
          </div>
        )}
      </OpeningScreen>
    );
  }

  const passwordField = (id: string, placeholder: string, autoFocus = false) => (
    <div className="relative">
      <input
        id={id}
        type={showPassword ? 'text' : 'password'}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete={id === 'login-password' ? 'current-password' : 'new-password'}
        className={`${authInput} pr-11`}
        required
      />
      <button
        type="button"
        onClick={() => setShowPassword(!showPassword)}
        aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 grid place-items-center rounded-md text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
      >
        {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
      </button>
    </div>
  );

  const submitButton = (
    <button id="login-submit" type="submit" disabled={isLoading || !username || !password} className={`${authPrimaryButton} !mt-5`}>
      {isLoading ? <><Loader2 className="w-4 h-4 animate-spin" /> Ingresando…</> : 'Iniciar turno'}
    </button>
  );

  // Debajo del ingreso, con o sin tarjetas
  const extras = (
    <>
            {!isDemo && !webWho && <FirstLink onDone={recheckInit} />}
            {webWho && (
              <p className="mt-5 text-center text-[12.5px] text-slate-500 leading-snug">
                {webWho.staff ? 'Este celular está habilitado para la caja del comercio.' : <>Caja de <b className="text-slate-700">{webWho.email || 'tu comercio'}</b>.</>}{' '}
                <a href="/_ventra/logout" className="font-semibold text-slate-700 underline underline-offset-2 hover:text-slate-900">{webWho.staff ? 'Salir' : '¿No es la tuya? Salir'}</a>
              </p>
            )}
            {(!isDemo || supportAvailable) && (
              <div className="mt-5 flex flex-col items-center gap-2 text-[13px]">
                {!isDemo && (
                  <button type="button" onClick={() => setRecovering(true)} className="text-slate-500 hover:text-slate-900 transition-colors cursor-pointer">
                    ¿Olvidaste la contraseña del administrador?
                  </button>
                )}
                {supportAvailable && (
                  <button type="button" onClick={enterAsSupport} disabled={isLoading} className="text-amber-700 hover:text-amber-800 transition-colors cursor-pointer disabled:opacity-50">
                    Volver a entrar como soporte (administrador)
                  </button>
                )}
              </div>
            )}
    </>
  );

  return (
    <AuthLayout topLeft={changeSetup} brand={!isDemo && isInitialized}>
      {isDemo && isInitialized && (
        <div className={`${authCard} mb-3`}>
          <h2 className={authTitle}>{demoLink ? `La demo de ${demoLink.name}` : 'Probá Ventra'}</h2>
          <p className={authLead}>{demoLinkUsed.current && demoLoading ? 'Abriendo…' : 'Elegí un plan y entrás con un clic, sin registrarte. Adentro lo podés cambiar cuando quieras.'}</p>
          <div className="mt-5 rounded-xl border border-slate-200 divide-y divide-slate-200 overflow-hidden">
            {SOLD_PLANS.map((id) => (
              <button key={id} type="button" onClick={() => handleDemoLogin(id)} disabled={!!demoLoading}
                className="group w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors disabled:opacity-60 cursor-pointer">
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold">{PLANS[id].name}</span>
                    {id === demoSuggested && <span className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-100 rounded-full px-2 py-px">Sugerido</span>}
                  </span>
                  <span className="block text-[13px] text-slate-500 leading-snug mt-0.5">{PLANS[id].tagline}</span>
                </span>
                {demoLoading === id
                  ? <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                  : <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-slate-900 transition-colors shrink-0" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* En la demo lo principal son los planes: entrar con usuario queda en un botón, así en el
          celular la pantalla no termina con una tarjeta cortada abajo */}
      {isInitialized && !isDemo && !manual && users.length > 0 ? (
        <>
          <UserCards users={users} picked={entering} onPick={pick} onBack={back} onManual={() => { setPicked(null); setManual(true); setUsername(''); setPassword(''); }}>
            <form onSubmit={handleSubmit} className="space-y-4">
              <input type="text" value={username} readOnly autoComplete="username" className="hidden" tabIndex={-1} />
              <div key={wrong?.n || 0} className={wrong ? 'anim-shake' : undefined}>
                <label htmlFor="login-password" className={authLabel}>Contraseña</label>
                {passwordField('login-password', '', true)}
                {wrong && !password && <p role="alert" className="mt-2 text-[13.5px] font-medium text-red-700">{wrong.text}</p>}
              </div>
              <NumberPad onDigit={(d) => setPassword((v) => v + d)} onDelete={() => setPassword((v) => v.slice(0, -1))} />
              {submitButton}
            </form>
          </UserCards>
          {extras}
        </>
      ) : isDemo && isInitialized && !demoUserOpen ? (
        <button type="button" onClick={() => setDemoUserOpen(true)}
          className="w-full py-3 text-center text-[13.5px] font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-4 decoration-slate-300 cursor-pointer">
          ¿Ya tenés usuario? Entrar con usuario y contraseña
        </button>
      ) : (
      <div className={authCard}>
        {!isInitialized ? (
          <>
            <h2 className={authTitle}>Creá el usuario administrador</h2>
            <p className={authLead}>Es el usuario del dueño: con él se configura todo y se dan de alta los empleados. Hay uno solo por comercio.</p>
            <form onSubmit={handleRegisterFirstAdmin} className="mt-6 space-y-4">
              <div>
                <label htmlFor="admin-username" className={authLabel}>Usuario</label>
                <input id="admin-username" type="text" value={username} onChange={(e) => setUsername(e.target.value.toUpperCase())} placeholder="Por ejemplo, el nombre del comercio" className={authInput} autoFocus required />
              </div>
              <div>
                <label htmlFor="admin-password" className={authLabel}>Contraseña</label>
                {passwordField('admin-password', 'Mejor solo números, así la cargás rápido')}
              </div>
              <button type="submit" disabled={registering || !username || !password} className={`${authPrimaryButton} !mt-6`}>
                {registering ? <><Loader2 className="w-4 h-4 animate-spin" /> Creando…</> : 'Crear y continuar'}
              </button>
            </form>
            {!isDemo && !webWho && <FirstLink onDone={recheckInit} />}
          </>
        ) : (
          <>
            <h2 className={authTitle}>{isDemo ? 'O ingresá con un usuario' : 'Ingresá a la caja'}</h2>
            <p className={authLead}>
              {isDemo ? <>Usuario de prueba: <span className="font-mono">ADMIN</span> · contraseña <span className="font-mono">1234</span></> : 'Con tu usuario y contraseña. Cada uno entra con el suyo, así las ventas quedan a su nombre.'}
            </p>
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="login-username" className={authLabel}>Usuario</label>
                <input id="login-username" type="text" value={username} onChange={(e) => setUsername(e.target.value.toUpperCase())} className={authInput} autoComplete="username" autoFocus={!isDemo || demoUserOpen} required />
              </div>
              <div>
                <label htmlFor="login-password" className={authLabel}>Contraseña</label>
                {passwordField('login-password', '')}
              </div>
              {submitButton}
            </form>
            {manual && users.length > 0 && <button type="button" onClick={back} className="mt-4 w-full text-center text-[13px] text-slate-500 hover:text-slate-900 cursor-pointer">Volver a elegir el nombre</button>}
            {extras}
          </>
        )}
      </div>
      )}
      {recovering && <AdminRecovery onClose={() => setRecovering(false)} onLinked={recheckInit} />}
    </AuthLayout>
  );
}
