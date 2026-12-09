import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, Check, CheckCheck, Clock, WifiOff } from 'lucide-react';
import api from '../../services/api';
import { IconButton } from '../ui/Button';
import { qty } from '../mobile/ui';
import { kitchenBeep } from './beep';
import { errorText, useGastroConfig, useGastroPoll, type KitchenTicket } from './gastroApi';

const mins = (d: string) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 60_000));

interface Group { key: string; orderId: string | null; title: string; tickets: KitchenTicket[]; complete: boolean; since: string }

/**
 * El pase: el encargado ve cada mesa con lo que prepara cada sector (cocina, barra) y la saca
 * completa, así los platos de los cuatro salen juntos. Cuando todo lo de una mesa está listo, suena.
 */
export default function PassScreen() {
  const navigate = useNavigate();
  const { config, load } = useGastroConfig();
  const { data, offline, refresh } = useGastroPoll<{ active: KitchenTicket[] }>('/gastro/kitchen', 3000);
  const [, tick] = useState(0);
  const [busy, setBusy] = useState('');
  const done = useRef<Set<string> | null>(null);
  useEffect(() => { load().catch(() => undefined); const t = setInterval(() => tick((n) => n + 1), 20_000); return () => clearInterval(t); }, [load]);
  const stationName = (id: string) => config.stations.find((s) => s.id === id)?.name || id;

  const groups = useMemo<Group[]>(() => {
    const map = new Map<string, Group>();
    for (const t of (data?.active || []).filter((x) => x.kind === 'NUEVO')) {
      const key = t.orderId || t.id;
      const g = map.get(key) || { key, orderId: t.orderId || null, title: t.title, tickets: [], complete: false, since: t.createdAt };
      g.tickets.push(t);
      if (t.createdAt < g.since) g.since = t.createdAt;
      map.set(key, g);
    }
    const list = [...map.values()].map((g) => ({ ...g, complete: g.tickets.every((t) => t.status === 'LISTO') }));
    // Lo completo primero (hay que sacarlo ya); después lo que lleva más tiempo
    return list.sort((a, b) => Number(b.complete) - Number(a.complete) || a.since.localeCompare(b.since));
  }, [data]);

  // Suena cuando una mesa queda completa
  useEffect(() => {
    if (!data) return;
    const now = new Set(groups.filter((g) => g.complete).map((g) => g.key));
    if (done.current && [...now].some((k) => !done.current!.has(k))) kitchenBeep('new');
    done.current = now;
  }, [groups, data]);

  const out = async (g: Group) => {
    setBusy(g.key);
    try {
      if (g.orderId) await api.post(`/gastro/orders/${g.orderId}/delivered`);
      else await Promise.all(g.tickets.filter((t) => t.status === 'LISTO').map((t) => api.post(`/gastro/kitchen/${t.id}/status`, { status: 'ENTREGADO' })));
      await refresh();
    } catch (err) { toast.error(errorText(err)); } finally { setBusy(''); }
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-100 dark:bg-slate-950">
      <div className="p-4 md:p-6 pt-[calc(env(safe-area-inset-top)+1rem)]">
        <div className="flex items-center gap-2 mb-4">
          <IconButton icon={ArrowLeft} label="Volver al salón" onClick={() => navigate('/salon')} />
          <h1 className="text-[22px] font-bold tracking-tight text-slate-900 dark:text-white mr-auto">Pase</h1>
          <span className="text-chico text-slate-500">{groups.filter((g) => g.complete).length} para sacar · {groups.filter((g) => !g.complete).length} preparándose</span>
        </div>
        {offline && <p className="mb-4 flex items-center gap-2 rounded-xl bg-red-50 text-red-800 px-4 py-3 text-medio font-medium"><WifiOff className="size-5" /> Sin conexión con la caja.</p>}
        {data && !groups.length && <p className="py-20 text-center text-grande text-slate-500">No hay nada en preparación.</p>}
        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
          {groups.map((g) => {
            const m = mins(g.since);
            return (
              <section key={g.key} className={`rounded-2xl border-2 bg-white dark:bg-slate-900 flex flex-col ${g.complete ? 'border-emerald-500' : m >= 25 ? 'border-red-400' : 'border-transparent'}`}>
                <header className={`px-4 py-3 rounded-t-2xl flex items-center gap-2 ${g.complete ? 'bg-emerald-600 text-white' : 'bg-slate-50 dark:bg-slate-800'}`}>
                  <span className="text-[22px] font-extrabold tracking-tight mr-auto truncate">{g.title}</span>
                  <span className={`flex items-center gap-1 text-chico font-semibold ${!g.complete && m >= 25 ? 'text-red-600' : ''}`}><Clock className="size-4" /> {m} min</span>
                </header>
                <div className="p-3 space-y-3 flex-1">
                  {g.tickets.map((t) => (
                    <div key={t.id}>
                      <p className={`flex items-center gap-1.5 text-chico font-bold uppercase tracking-wide ${t.status === 'LISTO' ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {t.status === 'LISTO' ? <Check className="size-4" /> : <Clock className="size-4" />} {stationName(t.station)} · {t.status === 'LISTO' ? 'listo' : 'preparando'}
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {t.lines.map((l, n) => (
                          <li key={n} className={`text-medio ${t.status === 'LISTO' ? 'text-slate-500 line-through decoration-emerald-500/60' : 'text-slate-900 dark:text-white'}`}>
                            <b className="tabular-nums">{qty(l.quantity)}</b> {l.name}{l.note ? <span className={`ml-1 text-chico font-semibold ${l.note.startsWith('ALERGIA') ? 'text-red-600' : 'text-amber-700'}`}>({l.note})</span> : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                <button disabled={busy === g.key || !g.tickets.some((t) => t.status === 'LISTO')} onClick={() => out(g)}
                  className={`m-3 mt-0 h-12 rounded-xl text-medio font-bold flex items-center justify-center gap-2 disabled:opacity-60 ${g.complete ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                  <CheckCheck className="size-5" /> {g.complete ? 'Salió completa' : g.tickets.some((t) => t.status === 'LISTO') ? 'Sacar lo que está listo' : 'Esperando a la cocina'}
                </button>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
