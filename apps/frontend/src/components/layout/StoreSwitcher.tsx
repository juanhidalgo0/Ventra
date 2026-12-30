import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Check, ChevronDown, ChevronRight, LayoutGrid, Lock, Loader2, Store, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { webTenant, pendingOfflineSales } from '../../services/tenantSwap';
import { openExternal } from '../../utils/externalLinks';
import { readStoreLogo } from '../common/StoreLogoField';

/**
 * Grupos de comercios (multi-sucursal): el administrador cambia de comercio desde la caja.
 *
 * - Caja web (web.ventra.store): habla con el anfitrión (/_ventra/group/…), que sabe con qué cuenta
 *   entró la persona. Al cambiar, el anfitrión deja la sesión en el otro comercio y la página se
 *   recarga: tenantSwap guarda lo de este comercio aparte y la caja entra sola como administrador.
 * - App instalada (PC): esta PC sigue siendo de su comercio. El otro se abre con su caja en la nube,
 *   con un pase de un solo uso que pide el backend local (/store-group).
 *
 * Sin grupo, sin permiso, sin internet o para un cajero: no se muestra nada.
 */
export interface GroupStore { uid: string; name: string; current: boolean; home: boolean; payer: boolean; hasPin: boolean; logo?: string | null }
export interface GroupList { group: { id: string; name: string; switchFrom: string } | null; canSwitch?: boolean; stores: GroupStore[] }

const isWeb = () => !!webTenant();

/**
 * El logo de este comercio (el de Configuración, para las impresiones) achicado a 96 px, para que
 * los otros comercios del grupo lo vean en el selector. null = no tiene.
 */
function smallLogo(): Promise<string | null> {
  const src = readStoreLogo();
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, 96 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL('image/png');
        resolve(out.length <= 60000 ? out : c.toDataURL('image/jpeg', 0.8));
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadGroup(): Promise<GroupList | null> {
  const logo = await smallLogo();
  if (isWeb()) {
    const r = await fetch('/_ventra/group/list', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logo }),
    });
    if (!r.ok) return null;
    return r.json();
  }
  const { data } = await api.post('/store-group/list', { logo });
  return data;
}

/** El logo del comercio o, si no tiene, su inicial. */
export function StoreBadge({ store, size, active }: { store?: Pick<GroupStore, 'name' | 'logo'>; size: number; active?: boolean }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size };
  if (store?.logo && !broken) {
    return <img src={store.logo} alt="" style={style} onError={() => setBroken(true)} className="rounded-full object-contain bg-white border border-slate-200 shrink-0" />;
  }
  const initial = (store?.name || '?').trim()[0]?.toUpperCase() || '?';
  return (
    <span style={{ ...style, fontSize: Math.round(size * 0.42) }} className={`rounded-full flex items-center justify-center font-bold shrink-0 ${active ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
      {store ? initial : <Store className="w-3.5 h-3.5" />}
    </span>
  );
}

async function switchTo(to: string, pin: string | null): Promise<{ name: string | null }> {
  try {
    // Con `api` y no con fetch: el anfitrión pide la sesión del administrador (y si venció, se renueva sola)
    const { data } = await api.post(isWeb() ? `${window.location.origin}/_ventra/group/switch` : '/store-group/switch', { to, pin });
    if (!isWeb()) openExternal(data.url);
    return { name: data.name || null };
  } catch (err: any) {
    throw Object.assign(new Error(err?.response?.data?.message || 'No se pudo cambiar de comercio'), { status: err?.response?.status });
  }
}

// Una sola consulta por carga de la página (la barra se arma varias veces)
let cached: Promise<GroupList | null> | null = null;
const getGroup = () => (cached ||= loadGroup().catch(() => null));

export function useStoreGroupState(): { group: GroupList | null; loaded: boolean } {
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const [data, setData] = useState<GroupList | null | undefined>(undefined);
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    getGroup().then((d) => { if (alive) setData(d); });
    return () => { alive = false; };
  }, [isAdmin]);
  const usable = isAdmin && !!data?.group && !!data.canSwitch && (data.stores || []).length > 1;
  return { group: usable ? data! : null, loaded: !isAdmin || data !== undefined };
}

/** El grupo, solo si desde acá se puede ir a los otros comercios. */
export const useStoreGroup = () => useStoreGroupState().group;

/** El botón de la barra (PC y caja web) o el nombre del comercio tocable (celular). */
export default function StoreSwitcher({ variant = 'bar', fallbackName }: { variant?: 'bar' | 'mobile' | 'more'; fallbackName?: string }) {
  const data = useStoreGroup();
  const [open, setOpen] = useState(false);
  if (!data) {
    return variant === 'mobile' ? <h1 className="text-[17px] font-semibold tracking-tight truncate">{fallbackName}</h1> : null;
  }
  const current = data.stores.find((s) => s.current);
  const name = (variant === 'mobile' && fallbackName) || current?.name || 'Mi comercio';
  return (
    <>
      {variant === 'more' ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-4 w-full flex items-center justify-between rounded-2xl bg-white/10 ring-1 ring-inset ring-white/15 px-4 py-3 text-left active:bg-white/15">
          <StoreBadge store={current} size={36} active />
          <span className="min-w-0 flex-1 ml-3">
            <span className="block text-[12px] text-rose-100">Cambiar de comercio</span>
            <span className="block text-[15px] font-semibold truncate">{current?.name || 'Mis comercios'}</span>
          </span>
          <ArrowLeftRight className="w-5 h-5 text-rose-100 shrink-0" />
        </button>
      ) : variant === 'mobile' ? (
        <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1 min-w-0 max-w-full active:opacity-70" aria-label="Cambiar de comercio">
          <span className="text-[17px] font-semibold tracking-tight truncate">{name}</span>
          <ChevronDown className="w-4 h-4 shrink-0 opacity-80" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Cambiar de comercio"
          className="flex items-center gap-1.5 h-8 pl-1.5 pr-2.5 rounded-full whitespace-nowrap shrink-0 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12.5px] font-semibold transition-colors max-w-[180px]"
        >
          <StoreBadge store={current} size={20} active />
          <span className="hidden lg:inline truncate">{current?.name || 'Mis comercios'}</span>
          <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
        </button>
      )}
      {/* Al body: la barra está dentro de una columna con overflow y no taparía el menú lateral */}
      {open && createPortal(<StorePicker data={data} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

/** Elegir a qué comercio entrar. `start`: va directo a ese (la pantalla Sucursales). */
export function StorePicker({ data, onClose, start }: { data: GroupList; onClose: () => void; start?: GroupStore }) {
  const navigate = useNavigate();
  const [askPin, setAskPin] = useState<GroupStore | null>(start?.hasPin ? start : null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const pinRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (askPin) setTimeout(() => pinRef.current?.focus(), 30); }, [askPin]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  // Desde Sucursales ya se eligió a cuál entrar
  const started = useRef(false);
  useEffect(() => { if (start && !start.hasPin && !started.current) { started.current = true; go(start, null); } });

  const go = async (s: GroupStore, withPin: string | null) => {
    if (s.current) return onClose();
    if (isWeb() && pendingOfflineSales() > 0) {
      setError('Hay ventas cobradas sin conexión que todavía no se subieron. Esperá a que vuelva internet y se suban antes de cambiar de comercio.');
      return;
    }
    if (s.hasPin && withPin == null) { setAskPin(s); setPin(''); setError(''); return; }
    setBusy(s.uid); setError('');
    try {
      const r = await switchTo(s.uid, withPin);
      if (isWeb()) {
        // La sesión ya es del otro comercio: al recargar entra solo como su administrador
        window.location.href = '/';
        return;
      }
      toast.success(`Abriendo ${r.name || s.name} en el navegador`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'No se pudo cambiar de comercio');
      if (err.status === 403 && s.hasPin) { setPin(''); setTimeout(() => pinRef.current?.focus(), 30); }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/40 p-0 sm:p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-label="Cambiar de comercio"
        className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] sm:pb-4 text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="min-w-0">
            <p className="text-[15px] font-bold truncate">{askPin ? `PIN de ${askPin.name}` : data.group?.name || 'Mis comercios'}</p>
            <p className="text-[12px] text-slate-500">{askPin ? 'Ese comercio pide PIN para entrar.' : 'Elegí a qué comercio entrar.'}</p>
          </div>
          <button type="button" onClick={() => (askPin && !start ? setAskPin(null) : onClose())} disabled={!!busy} className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100" aria-label="Cerrar">
            <X className="w-4 h-4" />
          </button>
        </div>

        {askPin ? (
          <form onSubmit={(e) => { e.preventDefault(); if (pin.length >= 4) go(askPin, pin); }} className="space-y-3">
            <input
              ref={pinRef}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              className="w-full h-12 text-center tracking-[0.4em] text-lg font-semibold rounded-xl border border-slate-300 focus:border-rose-500 focus:ring-2 focus:ring-rose-100 outline-none"
              placeholder="••••"
              aria-label="PIN"
            />
            {error && <p className="text-[12.5px] text-red-600">{error}</p>}
            <button type="submit" disabled={pin.length < 4 || !!busy} className="w-full h-11 rounded-xl bg-rose-600 text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowLeftRight className="w-4 h-4" />} Entrar
            </button>
          </form>
        ) : (
          <>
            <ul className="space-y-1.5">
              {data.stores.map((s) => (
                <li key={s.uid}>
                  <button
                    type="button"
                    onClick={() => go(s, null)}
                    disabled={!!busy}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-colors ${s.current ? 'border-rose-200 bg-rose-50' : 'border-slate-200 hover:bg-slate-50'}`}
                  >
                    <StoreBadge store={s} size={36} active={s.current} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-semibold truncate">{s.name}</span>
                      <span className="block text-[11.5px] text-slate-500">{s.current ? 'Estás acá' : s.home ? 'Tu cuenta' : s.payer ? 'Cuenta principal' : 'Entrar'}</span>
                    </span>
                    {busy === s.uid ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                      : s.current ? <Check className="w-4 h-4 text-rose-600" />
                      : s.hasPin ? <Lock className="w-4 h-4 text-slate-400" aria-label="Pide PIN" /> : null}
                  </button>
                </li>
              ))}
            </ul>
            {error && <p className="mt-3 text-[12.5px] text-red-600">{error}</p>}
            <button
              type="button"
              onClick={() => { onClose(); navigate('/sucursales'); }}
              disabled={!!busy}
              className="mt-3 w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-left transition-colors"
            >
              <span className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center shrink-0"><LayoutGrid className="w-4 h-4" /></span>
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] font-semibold">Ver todas juntas</span>
                <span className="block text-[11.5px] text-rose-100">Ventas, precios y mercadería de cada una</span>
              </span>
              <ChevronRight className="w-4 h-4 text-rose-100" />
            </button>
            {!isWeb() && <p className="mt-3 text-[11.5px] text-slate-500">Esta PC sigue siendo de este comercio. El otro se abre en el navegador, con su caja en la nube.</p>}
          </>
        )}
      </div>
    </div>
  );
}
