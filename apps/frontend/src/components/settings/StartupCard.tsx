import { useEffect, useState } from 'react';
import { Power } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { SettingsCard, SettingRow, ToggleRow, inputCls, toastSaved } from './SettingsUI';
import { getStartScreen, setStartScreen, startScreenOptions, type StartScreen } from '../../utils/startScreen';

const tauriInvoke = () => {
  const t = (window as any).__TAURI__;
  return (t?.core?.invoke || t?.invoke) as ((cmd: string, args?: any) => Promise<any>) | undefined;
};

/** Cómo abre Ventra en esta PC: con Windows, en qué pantalla, y la dirección para sumar otra caja */
export default function StartupCard() {
  const [screen, setScreen] = useState<StartScreen>(getStartScreen);
  // null: la versión instalada todavía no lo sabe hacer (o es la caja web) y no se muestra
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [ip, setIp] = useState('');
  const isServer = localStorage.getItem('connection_mode') === 'SERVER';

  useEffect(() => {
    tauriInvoke()?.('get_autostart').then((v) => setAutostart(!!v)).catch(() => {});
    if (isServer) api.get('/cash/server-ip', { silent: true } as any).then(({ data }) => setIp(data?.ip || '')).catch(() => {});
  }, [isServer]);

  const changeAutostart = async (on: boolean) => {
    try {
      await tauriInvoke()?.('set_autostart', { enabled: on });
      setAutostart(on);
      toastSaved();
    } catch { toast.error('Windows no dejó guardar el cambio'); }
  };

  return (
    <SettingsCard icon={Power} title="Al abrir Ventra" scope="pc">
      <SettingRow first stack title="Pantalla con la que abre" description="Lo primero que se ve al entrar en esta PC.">
        <select value={screen} aria-label="Pantalla con la que abre"
          onChange={(e) => { const v = e.target.value as StartScreen; setStartScreen(v); setScreen(v); toastSaved(); }}
          className={`${inputCls} w-full sm:w-60 cursor-pointer`}>
          {startScreenOptions().map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </SettingRow>
      {autostart !== null && (
        <ToggleRow title="Abrir al prender la PC" description="Ventra se abre solo cuando arranca Windows." checked={autostart} onChange={changeAutostart} />
      )}
      {isServer && ip && (
        <SettingRow stack title="Dirección de esta PC" description="Para sumar otra PC del local: en la otra, elegí caja adicional y escribí esta dirección.">
          <span className="inline-flex items-center h-9 px-3 rounded-lg bg-slate-100 font-mono text-medio text-slate-800 select-all">{ip}</span>
        </SettingRow>
      )}
    </SettingsCard>
  );
}
