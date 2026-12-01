import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import toast from 'react-hot-toast';
import { Smartphone, QrCode, Copy, Trash2, Loader2, MessageCircle, X, KeyRound, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { Toggle } from './SettingsUI';

interface Access { code: string; users: string[]; link: string }
interface StaffUser { id: string; username: string; fullName: string; role: string; isActive: boolean }

/**
 * Entrada con usuario y clave: el empleado pone el código del comercio + su usuario y clave y entra
 * desde cualquier celular, sin QR ni Google. Si se le borra el navegador, vuelve a entrar solo.
 * El dueño elige quién puede; sacarle el permiso lo saca también de los celulares donde entró así.
 */
function StaffLoginAccess() {
  const [access, setAccess] = useState<Access | null>(null);
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api.get('/staff-devices/access', { silent: true } as any)
      .then(({ data }) => { setAccess(data); setError(''); })
      .catch((e) => setError(e?.response?.data?.message || 'No se pudo cargar'));
    api.get('/users', { silent: true } as any)
      .then(({ data }) => setUsers((Array.isArray(data) ? data : []).filter((u: StaffUser) => u.role !== 'ADMIN' && u.isActive)))
      .catch(() => {});
  }, []);

  const setUser = async (u: StaffUser, allowed: boolean) => {
    setBusy(u.username);
    try {
      const { data } = await api.post('/staff-devices/access/user', { username: u.username, allowed });
      setAccess(data);
      toast.success(allowed ? `${u.fullName || u.username} ya puede entrar desde su celular` : `${u.fullName || u.username} ya no puede entrar desde afuera`);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'No se pudo guardar');
    } finally {
      setBusy(null);
    }
  };
  const newCode = async () => {
    if (!window.confirm('¿Cambiar el código del comercio? El viejo deja de servir para entrar. Los que ya están adentro siguen entrando; a los demás pasales el código nuevo.')) return;
    setBusy('code');
    try {
      const { data } = await api.post('/staff-devices/access/new-code');
      setAccess(data);
      toast.success('Código nuevo listo');
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'No se pudo cambiar el código');
    } finally {
      setBusy(null);
    }
  };
  const copy = async () => {
    if (!access) return;
    try { await navigator.clipboard.writeText(access.link); toast.success('Link copiado'); } catch { toast.error('No se pudo copiar'); }
  };

  if (error) return <p className="text-[12.5px] text-amber-700">{error}</p>;
  if (!access) return <p className="text-[12.5px] text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</p>;
  const message = `Para entrar a la caja de Ventra desde tu celular abrí ${access.link} y poné tu usuario y tu clave. El código del comercio es ${access.code}. Guardalo en Favoritos.`;
  return (
    <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-emerald-50 text-emerald-700"><KeyRound className="w-4 h-4" /></span>
        <div className="min-w-0">
          <p className="text-[13.5px] font-bold text-slate-800">Entrar con usuario y clave</p>
          <p className="text-[12.5px] text-slate-500 leading-snug">El empleado pone el código del comercio, su usuario y su clave, y entra desde cualquier celular. Si se le borra el navegador o cambia de teléfono, vuelve a entrar solo, sin pedirte nada.</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Código del comercio</p>
          <p className="text-[24px] font-extrabold tracking-[0.2em] text-slate-900 tabular-nums leading-tight">{access.code}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={copy} className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer"><Copy className="w-4 h-4" /> Copiar link</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
            className="h-9 px-3 rounded-lg bg-[#25D366] text-white text-[12.5px] font-semibold flex items-center gap-1.5"><MessageCircle className="w-4 h-4" /> Mandar por WhatsApp</a>
          <button onClick={newCode} disabled={busy === 'code'} className="h-9 px-3 rounded-lg text-[12.5px] font-semibold text-slate-600 flex items-center gap-1.5 cursor-pointer disabled:opacity-60">
            {busy === 'code' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Cambiar código
          </button>
        </div>
      </div>
      {users.length === 0 ? (
        <p className="text-[12.5px] text-slate-500">Todavía no tenés empleados. Crealos arriba con "Crear Cajero" y después habilitalos acá.</p>
      ) : (
        <ul className="divide-y divide-slate-200 border-t border-slate-200">
          {users.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-slate-800 truncate">{u.fullName || u.username}</p>
                <p className="text-[11.5px] text-slate-500">Usuario {u.username}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {busy === u.username && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
                <Toggle checked={access.users.includes(u.username.toUpperCase())} onChange={(v) => setUser(u, v)} disabled={!!busy} label={`${u.fullName || u.username} puede entrar desde su celular`} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11.5px] text-slate-500">Para entrar desde afuera la clave tiene que tener <b>6 números o más</b>. Con 5 claves mal seguidas el usuario se traba 15 minutos y te llega un aviso. El administrador entra siempre con Google.</p>
    </div>
  );
}

interface Device { id: string; name: string | null; label: string; createdAt: number | null; lastSeenAt: number | null }

/** "Chrome en Android", "Safari en iPhone": lo que dice el navegador del celular */
function deviceText(ua: string) {
  const os = /iPhone|iPad/i.test(ua) ? 'iPhone' : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : '';
  const br = /SamsungBrowser/i.test(ua) ? 'Samsung Internet' : /EdgA?\//i.test(ua) ? 'Edge' : /CriOS|Chrome/i.test(ua) ? 'Chrome' : /Safari/i.test(ua) ? 'Safari' : /Firefox|FxiOS/i.test(ua) ? 'Firefox' : '';
  return [br, os].filter(Boolean).join(' en ') || 'Navegador';
}
const when = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '');

/**
 * Celulares de empleados: entran a la caja web desde su teléfono sin la cuenta de Google del
 * dueño. El dueño muestra un QR (o manda el link): sirve una vez, por 15 minutos. Después el
 * empleado entra con su usuario y contraseña. Se puede dar de baja cualquier celular.
 */
export default function StaffDevicesCard() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState('');
  const [pairing, setPairing] = useState(false);
  const [link, setLink] = useState<{ url: string; short: string | null; until: number } | null>(null);
  const [name, setName] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, tick] = useState(0);

  const load = () => api.get('/staff-devices', { silent: true } as any)
    .then(({ data }) => { setDevices(Array.isArray(data) ? data : []); setError(''); })
    .catch((e) => { setDevices([]); setError(e?.response?.data?.message || ''); });
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (link && canvas.current) QRCode.toCanvas(canvas.current, link.url, { width: 220, margin: 1 }).catch(() => {});
  }, [link]);
  // Cuenta regresiva del código; al vencer se cierra y se actualiza la lista (por si ya lo usaron)
  useEffect(() => {
    if (!link) return;
    const iv = setInterval(() => {
      if (Date.now() > link.until) { setLink(null); load(); } else tick((n) => n + 1);
    }, 1000);
    return () => clearInterval(iv);
  }, [link]);

  const pair = async () => {
    setPairing(true);
    try {
      const { data } = await api.post('/staff-devices/pair', name.trim() ? { name: name.trim() } : {});
      setLink({ url: data.link, short: data.short || null, until: Date.now() + (data.expiresInSeconds || 900) * 1000 });
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'No se pudo generar el código');
    } finally {
      setPairing(false);
    }
  };
  const revoke = async (d: Device) => {
    if (!window.confirm(`¿Dar de baja ${d.name || deviceText(d.label)}? Ese celular deja de entrar a la caja (en menos de 10 minutos).`)) return;
    try {
      await api.post(`/staff-devices/${d.id}/revoke`);
      toast.success('Celular dado de baja');
      load();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'No se pudo dar de baja');
    }
  };
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); toast.success('Link copiado'); } catch { toast.error('No se pudo copiar'); }
  };
  const left = link ? Math.max(0, Math.round((link.until - Date.now()) / 1000)) : 0;

  return (
    <div className="card p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-rose-50 text-rose-600">
            <Smartphone className="w-[18px] h-[18px]" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold tracking-tight text-slate-900">Celulares de empleados</h3>
            <p className="text-[13px] text-slate-500 mt-0.5 leading-snug">Para que entren a la caja web desde su teléfono <b>sin tu cuenta de Google</b>: con su usuario y clave, o con un QR de un solo uso.</p>
          </div>
        </div>
        {!link && (
          <button onClick={pair} disabled={pairing} className="btn-primary h-9 px-4 text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60">
            {pairing ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />} Sumar con QR
          </button>
        )}
      </div>

      <StaffLoginAccess />

      <p className="text-[13px] font-bold text-slate-800 pt-1">Con QR de un solo uso</p>
      {!link && (
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="De quién es (opcional): Ej. Celular de Mica"
          className="w-full sm:w-80 px-3 py-2 rounded-lg border border-slate-300 text-[13px]" />
      )}

      {link && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4 flex flex-col sm:flex-row gap-4 items-center">
          <canvas ref={canvas} className="rounded-xl bg-white p-2 shrink-0" />
          <div className="flex-1 min-w-0 space-y-2 text-[13px] text-slate-700">
            <p className="font-bold text-slate-800">Que el empleado escanee este QR con la cámara de su celular</p>
            <p>O mandale el link. Sirve <b>una sola vez</b> y vence en <b>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b>.</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={copy} className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer"><Copy className="w-4 h-4" /> Copiar link</button>
              <a href={`https://wa.me/?text=${encodeURIComponent(`Para entrar a la caja de Ventra desde tu celular, abrí este link (sirve una vez, por 15 minutos): ${link.url}`)}`} target="_blank" rel="noreferrer"
                className="h-9 px-3 rounded-lg bg-[#25D366] text-white text-[12.5px] font-semibold flex items-center gap-1.5"><MessageCircle className="w-4 h-4" /> Mandar por WhatsApp</a>
              <button onClick={() => { setLink(null); load(); }} className="h-9 px-3 rounded-lg text-[12.5px] font-semibold text-slate-600 flex items-center gap-1.5 cursor-pointer"><X className="w-4 h-4" /> Listo</button>
            </div>
            {link.short && (
              <p>Si usa Ventra desde el ícono de la pantalla de inicio del iPhone, que toque <b>"Tengo un código de 8 letras"</b> y escriba: <b className="text-[15px] tracking-[0.15em] text-slate-900">{link.short}</b></p>
            )}
            <p className="text-[11.5px] text-slate-500">Si el empleado todavía no tiene usuario, crealo arriba con "Crear Cajero".</p>
          </div>
        </div>
      )}

      {devices === null ? (
        <p className="text-[12.5px] text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</p>
      ) : error ? (
        <p className="text-[12.5px] text-amber-700">{error}</p>
      ) : devices.length === 0 ? (
        <p className="text-[12.5px] text-slate-500">Todavía no hay celulares habilitados.</p>
      ) : (
        <ul className="divide-y divide-slate-200">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-slate-800 truncate">{d.name || deviceText(d.label)}</p>
                <p className="text-[11.5px] text-slate-500">{d.name ? `${deviceText(d.label)} · ` : ''}habilitado el {when(d.createdAt)}{d.lastSeenAt ? ` · último uso ${when(d.lastSeenAt)}` : ''}</p>
              </div>
              <button onClick={() => revoke(d)} className="h-8 px-3 rounded-lg border border-rose-200 text-rose-600 text-[12px] font-semibold flex items-center gap-1.5 hover:bg-rose-50 cursor-pointer shrink-0">
                <Trash2 className="w-3.5 h-3.5" /> Dar de baja
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
