import { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, Compass, Copy, Download, MoreVertical, Share, SquarePlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { isIOS, isStandalone, usePwaInstall } from '../../utils/pwaInstall';
import { useAuthStore } from '../../stores/authStore';
import type { PushState } from '../../services/pushNotifications';

/**
 * Instalar la agenda en el celular del profesional (Android y iPhone) y activarle los avisos.
 * La primera vez que entra es lo primero que ve; después queda el botón "Instalar" arriba.
 */

type Step = 'install' | 'installed' | 'push';

const seen = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const mark = (k: string) => { try { localStorage.setItem(k, '1'); } catch { /* sin memoria */ } };

/** Instagram, Facebook, etc.: su navegador interno no deja instalar nada */
const inAppBrowser = () => /FBAN|FBAV|Instagram|Line\/|; wv\)/i.test(navigator.userAgent);

/**
 * En iPhone la app instalada no comparte la sesión de Safari. Se pide un pase de un solo uso y se pone en la
 * ficha de la app: al abrirla desde la pantalla de inicio entra derecho a su agenda, sin volver a pedir la clave.
 */
async function prepareIphone() {
  const body = { accessToken: localStorage.getItem('accessToken'), refreshToken: localStorage.getItem('refreshToken'), user: JSON.parse(localStorage.getItem('user') || 'null') };
  const res = await fetch('/_ventra/app-pass', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) return;
  const { pass } = await res.json();
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (pass && link) link.href = `/_ventra/app.webmanifest?k=${pass}`;
}

export function useInstallPro(mobile: boolean, push: PushState) {
  const userId = useAuthStore((s) => s.user?.id) || '';
  const { mode, install } = usePwaInstall();
  const installKey = `ventra_pro_install:${userId}`, pushKey = `ventra_pro_push:${userId}`;
  const [step, setStep] = useState<Step | null>(() => {
    if (!mobile) return null;
    if (isStandalone()) return push === 'default' && !seen(pushKey) ? 'push' : null;
    return seen(installKey) ? null : 'install';
  });
  const desktopApp = !!(window as any).__TAURI__;
  const canInstall = !desktopApp && !isStandalone() && (mobile || mode === 'prompt');

  useEffect(() => {
    const on = () => setStep('installed');
    window.addEventListener('appinstalled', on);
    return () => window.removeEventListener('appinstalled', on);
  }, []);
  useEffect(() => { if (step === 'install' && isIOS()) prepareIphone().catch(() => {}); }, [step]);
  // Ya los activó (o los bloqueó): no hay nada más que pedirle
  useEffect(() => { if (step === 'push' && push !== 'default') setStep(null); }, [step, push]);

  const open = useCallback(() => setStep('install'), []);
  const close = useCallback(() => {
    mark(isStandalone() ? pushKey : installKey);
    setStep(null);
  }, [installKey, pushKey]);
  return { step, canInstall, mode, install, push, open, close, setStep };
}

const big = 'ag-press w-full min-h-[56px] px-5 rounded-2xl bg-rose-600 text-white text-[18px] font-semibold flex items-center justify-center gap-2.5';
const quiet = 'ag-press w-full min-h-[48px] mt-1 text-[16px] font-semibold text-slate-600';

function Steps({ list }: { list: React.ReactNode[] }) {
  return (
    <ol className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
      {list.map((t, i) => (
        <li key={i} className="flex items-center gap-3.5 px-4 py-4 text-[17px] leading-snug text-slate-800">
          <span className="w-8 h-8 rounded-full bg-rose-600 text-white text-[16px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
          <span className="flex-1 min-w-0">{t}</span>
        </li>
      ))}
    </ol>
  );
}

const Key = ({ icon: Icon, children }: { icon: typeof Share; children: React.ReactNode }) => (
  <b className="inline-flex items-center gap-1.5 whitespace-nowrap"><Icon className="w-5 h-5 text-sky-700" aria-hidden />{children}</b>
);

export default function InstallPro({ app, onPush }: { app: ReturnType<typeof useInstallPro>; onPush: () => Promise<void> }) {
  const { step, mode, install, push, close } = app;
  const [busy, setBusy] = useState(false);
  const ios = isIOS(), inner = inAppBrowser();

  const doInstall = async () => {
    setBusy(true);
    try { if (await install()) app.setStep('installed'); } finally { setBusy(false); }
  };
  const doPush = async () => { setBusy(true); try { await onPush(); } finally { setBusy(false); } };
  const copy = async () => {
    try { await navigator.clipboard.writeText(location.origin); toast.success('Dirección copiada'); } catch { toast.error('No se pudo copiar'); }
  };

  let title = 'Instalá tu agenda en el celular', text = 'Queda con su ícono, como cualquier app, y te avisa cuando te reservan un turno.';
  let body: React.ReactNode = null, action: React.ReactNode = null;
  if (step === 'push') {
    title = 'Activá los avisos';
    text = 'Te llega una notificación cuando te reservan o te cancelan un turno, aunque tengas la app cerrada.';
    action = <><button disabled={busy} onClick={doPush} className={`${big} disabled:opacity-60`}><BellRing className="w-6 h-6" /> Activar avisos</button><p className="mt-2 text-center text-[15px] text-slate-500">Cuando el celular pregunte, tocá “Permitir”.</p></>;
  } else if (step === 'installed') {
    title = 'Ya casi está';
    text = 'El ícono de Ventra puede tardar unos segundos en aparecer en tu pantalla de inicio. Desde ahora entrá desde ahí.';
    if (push === 'default') action = <button disabled={busy} onClick={doPush} className={`${big} disabled:opacity-60`}><BellRing className="w-6 h-6" /> Activar avisos</button>;
    else if (push === 'granted') body = <p className="flex items-center gap-2.5 text-[17px] font-semibold text-emerald-700"><Check className="w-6 h-6" /> Los avisos están activados</p>;
  } else if (inner) {
    text = ios ? 'Desde acá no se puede: hay que abrirla en Safari.' : 'Desde acá no se puede: hay que abrirla en Chrome.';
    body = <Steps list={[<>Tocá los <Key icon={MoreVertical}>tres puntos</Key> de la pantalla</>, <>Elegí <Key icon={Compass}>{ios ? 'Abrir en Safari' : 'Abrir en Chrome'}</Key></>, 'Entrá con tu usuario y tu clave']} />;
    action = <button onClick={copy} className={big}><Copy className="w-6 h-6" /> Copiar la dirección</button>;
  } else if (mode === 'prompt') {
    action = <button disabled={busy} onClick={doInstall} className={`${big} disabled:opacity-60`}><Download className="w-6 h-6" /> Instalar</button>;
  } else if (ios) {
    body = (
      <>
        <Steps list={[
          <>Tocá <Key icon={Share}>Compartir</Key> en la barra del navegador</>,
          <>Bajá y elegí <Key icon={SquarePlus}>Agregar a inicio</Key></>,
          <>Tocá <b>Agregar</b> y abrí Ventra desde el ícono nuevo</>,
        ]} />
        <p className="mt-3 text-[15px] text-slate-500">¿No ves Compartir? Está adentro de los tres puntitos (•••) de abajo.</p>
      </>
    );
  } else {
    body = <Steps list={[
      <>Tocá los <Key icon={MoreVertical}>tres puntos</Key> del navegador, arriba a la derecha</>,
      <>Elegí <Key icon={Download}>Instalar app</Key> o <b>Agregar a la pantalla principal</b></>,
      <>Abrí Ventra desde el ícono nuevo</>,
    ]} />;
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[90] bg-slate-50 flex flex-col">
      <div className="flex-1 overflow-y-auto px-6 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-6">
        <div className="w-full max-w-md mx-auto">
          <img src="icon-192.png" alt="" className="w-20 h-20 rounded-[22px]" />
          <h1 className="mt-5 text-[27px] leading-tight font-bold text-slate-900">{title}</h1>
          <p className="mt-2 mb-6 text-[17px] leading-relaxed text-slate-600">{text}</p>
          {body}
        </div>
      </div>
      <div className="px-6 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
        <div className="w-full max-w-md mx-auto">
          {action}
          <button onClick={close} className={quiet}>{step === 'installed' ? 'Listo' : 'Ahora no'}</button>
        </div>
      </div>
    </div>
  );
}
