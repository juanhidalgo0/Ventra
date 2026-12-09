import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Ban, Check, ChefHat, Flame, Printer, RotateCcw, TriangleAlert, WifiOff } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { useWorkRole } from '../../services/workRole';
import { canPrintSilently } from '../../utils/ticketPrinter';
import { IconButton } from '../ui/Button';
import { qty } from '../mobile/ui';
import { kitchenBeep } from './beep';
import { getKitchenPrinters, printTicket } from './PrintAgent';
import { errorText, useGastroConfig, useGastroPoll, type KitchenTicket, type SalonState } from './gastroApi';
import { SoldOutSheet } from './restaurant';
import AdminAccessButton from './AdminAccess';

const hour = (d: string) => new Date(d).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

/** Pantalla de la cocina: sirve sola (una tablet colgada) o junto con la impresora */
export default function KitchenScreen() {
  const navigate = useNavigate();
  const role = useWorkRole();
  const { config, load } = useGastroConfig();
  const [station, setStation] = useState(() => localStorage.getItem('ventra_kitchen_station') || '');
  const valid = config.stations.some((s) => s.id === station) ? station : '';
  const { data, offline, refresh } = useGastroPoll<{ active: KitchenTicket[]; recent: KitchenTicket[] }>(`/gastro/kitchen${valid ? `?station=${encodeURIComponent(valid)}` : ''}`, 3000);
  const [, tickClock] = useState(0);
  const [soldOutOpen, setSoldOutOpen] = useState(false);
  const salon = useGastroPoll<SalonState>(soldOutOpen ? '/gastro/state' : null, 5000);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => { load().catch(() => undefined); const t = setInterval(() => tickClock((n) => n + 1), 20_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { seen.current = null; }, [valid]);
  // Suena con cada comanda nueva
  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.active.map((t) => t.id));
    if (seen.current && [...ids].some((id) => !seen.current!.has(id))) kitchenBeep('new');
    seen.current = ids;
  }, [data]);
  // La pantalla de la cocina no se apaga
  useEffect(() => {
    let lock: any;
    const ask = () => { if (!document.hidden) (navigator as any).wakeLock?.request('screen').then((l: any) => { lock = l; }).catch(() => undefined); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { document.removeEventListener('visibilitychange', ask); lock?.release?.().catch(() => undefined); };
  }, []);

  const mark = async (t: KitchenTicket, status: KitchenTicket['status']) => {
    try { await api.post(`/gastro/kitchen/${t.id}/status`, { status }); await refresh(); } catch (err) { toast.error(errorText(err)); }
  };
  const reprint = async (t: KitchenTicket) => {
    try {
      // Si esta PC imprime ese sector, sale por la cola (con control); si no, por la impresora de acá
      if (canPrintSilently() && !getKitchenPrinters()[t.station]) await printTicket({ ...t, copies: t.printedAt ? 1 : 0 });
      else if (canPrintSilently() || config.stations.length) await api.post(`/gastro/kitchen/${t.id}/reprint`);
      toast.success('Mandada a imprimir');
    } catch (err: any) { toast.error(err?.response ? errorText(err) : `No se imprimió: ${err?.message || err}`); }
  };

  const doing = data?.active.filter((t) => t.status === 'PENDIENTE') || [];
  const ready = data?.active.filter((t) => t.status === 'LISTO') || [];
  return (
    <div className="h-full flex flex-col bg-slate-100 dark:bg-slate-950">
      <header className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 py-2.5 pt-[calc(env(safe-area-inset-top)+0.6rem)] flex items-center gap-2 overflow-x-auto scrollbar-hide">
        {role !== 'COCINA' && <IconButton icon={ArrowLeft} label="Volver al salón" size="grande" onClick={() => navigate('/salon')} />}
        <h1 className="text-[20px] font-bold tracking-tight text-slate-900 dark:text-white mr-3">Cocina</h1>
        {config.stations.length > 1 && [{ id: '', name: 'Todo' }, ...config.stations].map((s) => (
          <button key={s.id} onClick={() => { setStation(s.id); localStorage.setItem('ventra_kitchen_station', s.id); }} className={`h-11 px-4 rounded-xl text-medio font-semibold whitespace-nowrap ${valid === s.id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>{s.name}</button>
        ))}
        <button onClick={() => setSoldOutOpen(true)} className="ml-auto h-11 px-4 rounded-xl text-medio font-semibold whitespace-nowrap bg-red-50 text-red-700 flex items-center gap-1.5"><Ban className="size-4" /> Se terminó algo</button>
        {offline && <span className="flex items-center gap-1.5 text-medio font-bold text-red-600 whitespace-nowrap"><WifiOff className="size-5" /> Sin conexión</span>}
        <AdminAccessButton />
      </header>
      {soldOutOpen && <SoldOutSheet soldOut={salon.data?.soldOut || []} short={salon.data?.short} restock={salon.data?.restock} onClose={() => setSoldOutOpen(false)} onChanged={() => salon.refresh()} />}

      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {data && !doing.length && !ready.length && (
          <div className="py-24 text-center text-slate-500"><ChefHat className="size-12 mx-auto mb-3 text-slate-300" /><p className="text-grande">No hay nada para preparar</p></div>
        )}
        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(270px,1fr))] items-start">
          {doing.map((t) => <TicketCard key={t.id} t={t} station={config.stations.length > 1 && !valid ? config.stations.find((s) => s.id === t.station)?.name : undefined} onReprint={() => reprint(t)} onDone={() => mark(t, 'LISTO')} />)}
        </div>
        {ready.length > 0 && (
          <section className="mt-6">
            <h2 className="text-grande font-bold text-slate-900 dark:text-white mb-2">Listo para llevar</h2>
            <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(270px,1fr))]">
              {ready.map((t) => <SmallCard key={t.id} t={t} action="Entregado" onAction={() => mark(t, 'ENTREGADO')} onBack={() => mark(t, 'PENDIENTE')} />)}
            </div>
          </section>
        )}
        {!!data?.recent.length && (
          <details className="mt-6">
            <summary className="text-medio font-semibold text-slate-500 cursor-pointer py-2">Últimas entregadas</summary>
            <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(270px,1fr))] mt-2">
              {data.recent.map((t) => <SmallCard key={t.id} t={t} action="Reimprimir" onAction={() => reprint(t)} onBack={t.kind === 'ANULA' ? undefined : () => mark(t, 'PENDIENTE')} />)}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

function TicketCard({ t, station, onDone, onReprint }: { t: KitchenTicket; station?: string; onDone: () => void; onReprint: () => void }) {
  const [busy, setBusy] = useState(false);
  const m = Math.max(0, Math.floor((Date.now() - new Date(t.createdAt).getTime()) / 60_000));
  const isVoid = t.kind === 'ANULA';
  const head = isVoid ? 'bg-red-600 text-white' : m >= 25 ? 'bg-red-600 text-white' : m >= 15 ? 'bg-amber-500 text-white' : 'bg-slate-900 text-white';
  return (
    <article className={`rounded-2xl bg-white dark:bg-slate-900 overflow-hidden shadow-sm ${isVoid ? 'ring-2 ring-red-600' : ''}`}>
      <header className={`px-4 py-3 flex items-start gap-2 ${head}`}>
        <div className="flex-1 min-w-0">
          <h3 className="text-[22px] font-extrabold leading-tight break-words">{isVoid && 'ANULADO · '}{t.title}</h3>
          {t.subtitle?.startsWith('MARCHA') && <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-orange-500 text-white text-[13px] font-extrabold px-2 py-0.5"><Flame className="size-3.5" /> {t.subtitle.split(' · ')[0]}</p>}
          <p className="text-chico opacity-90">{[station, t.number ? `N° ${t.number}` : '', t.subtitle?.startsWith('MARCHA') ? t.subtitle.split(' · ').slice(1).join(' · ') : t.subtitle].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="text-right shrink-0"><p className="text-[20px] font-bold tabular-nums leading-tight">{m} min</p><p className="text-chico opacity-90">{hour(t.createdAt)}</p></div>
      </header>
      {t.printError && !t.printedAt && <p className="bg-red-50 text-red-800 px-4 py-2 text-chico font-semibold flex items-center gap-1.5"><TriangleAlert className="size-4 shrink-0" /> No salió impresa: {t.printError}</p>}
      <ul className="px-4 py-3 space-y-3">
        {t.lines.map((l, i) => (
          <li key={i} className="flex gap-3">
            <span className="text-[24px] leading-none font-extrabold tabular-nums min-w-[30px] text-slate-900 dark:text-white">{qty(l.quantity)}</span>
            <div className="min-w-0">
              <p className={`text-[19px] leading-tight font-bold text-slate-900 dark:text-white ${isVoid ? 'line-through' : ''}`}>{l.name}</p>
              {l.extras?.map((e) => <p key={e} className="text-[16px] font-semibold text-slate-700 dark:text-slate-300">+ {e}</p>)}
              {l.note && <p className={`mt-1 text-[16px] font-bold px-2 py-0.5 rounded-md inline-block ${l.note.startsWith('ALERGIA') ? 'bg-red-600 text-white' : 'bg-amber-200 text-amber-950'}`}>{l.note}</p>}
            </div>
          </li>
        ))}
      </ul>
      {t.notes && <p className="mx-4 mb-3 text-medio text-slate-700 dark:text-slate-300 whitespace-pre-line border-t border-slate-200 dark:border-slate-700 pt-2">{t.notes}</p>}
      <footer className="flex gap-2 p-3 pt-0">
        <button aria-label="Imprimir otra vez" title="Imprimir otra vez" onClick={onReprint} className="size-14 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"><Printer className="size-5" /></button>
        <button disabled={busy} onClick={async () => { setBusy(true); await onDone(); setBusy(false); }} className={`flex-1 h-14 rounded-xl text-white text-[18px] font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60 ${isVoid ? 'bg-red-600' : 'bg-emerald-600'}`}>
          {isVoid ? <><Ban className="size-5" /> Visto</> : <><Check className="size-6" /> Listo</>}
        </button>
      </footer>
    </article>
  );
}

function SmallCard({ t, action, onAction, onBack }: { t: KitchenTicket; action: string; onAction: () => void; onBack?: () => void }) {
  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 p-3 flex items-center gap-2">
      <div className="flex-1 min-w-0">
        <p className="text-medio font-bold text-slate-900 dark:text-white truncate">{t.kind === 'ANULA' ? 'Anulado · ' : ''}{t.title}</p>
        <p className="text-chico text-slate-500 truncate">{t.lines.map((l) => `${qty(l.quantity)} ${l.name}`).join(', ')}</p>
      </div>
      {onBack && <IconButton icon={RotateCcw} label="Volver a preparar" size="grande" onClick={onBack} />}
      <button onClick={onAction} className="h-11 px-3 rounded-xl bg-emerald-100 text-emerald-900 text-medio font-bold">{action}</button>
    </div>
  );
}
