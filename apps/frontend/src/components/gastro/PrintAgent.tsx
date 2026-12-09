import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, RotateCw } from 'lucide-react';
import api from '../../services/api';
import { useFeature } from '../../stores/businessStore';
import { canPrintSilently, getTicketPrinter, printDrawing } from '../../utils/ticketPrinter';
import { printBill } from './OrderPanel';
import { drawComanda } from './prints';
import { kitchenBeep } from './beep';
import { errorText, onGastroChange, useGastroConfig, type KitchenTicket } from './gastroApi';

/**
 * Impresoras de cocina de ESTA PC: qué sector imprime por cuál. Vacía ('') = la de tickets.
 * `since`: desde cuándo, para que al elegirla no salgan de golpe las comandas viejas.
 */
export type KitchenPrinters = Record<string, { printer: string; since: string }>;
const KEY = 'ventra_kitchen_printers';
export const BILL_STATION = 'cuenta';
export const getKitchenPrinters = (): KitchenPrinters => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
export function setKitchenPrinter(station: string, printer: string | null) {
  const map = getKitchenPrinters();
  if (printer === null) delete map[station];
  else map[station] = { printer, since: map[station]?.since || new Date().toISOString() };
  localStorage.setItem(KEY, JSON.stringify(map));
}
const clientId = () => {
  let id = localStorage.getItem('ventra_print_client');
  if (!id) { id = Math.random().toString(36).slice(2); localStorage.setItem('ventra_print_client', id); }
  return id;
};

// Ya salieron por la impresora pero todavía no se le pudo avisar al servidor: no se repiten
const DONE = 'ventra_kitchen_printed';
const doneList = (): string[] => { try { return JSON.parse(localStorage.getItem(DONE) || '[]'); } catch { return []; } };
const markDone = (k: string) => { try { localStorage.setItem(DONE, JSON.stringify([...doneList(), k].slice(-200))); } catch { /* sin espacio */ } };
const keyOf = (t: KitchenTicket) => `${t.id}#${t.copies}`;

/** Imprime una comanda (o la cuenta que pidió un mozo) por la impresora de su sector en esta PC */
export async function printTicket(t: KitchenTicket, printer?: string) {
  if ((t.kind as string) === 'CUENTA') {
    const { data } = await api.get(`/gastro/orders/${t.orderId}`, { silent: true } as any);
    // Se cobró o se juntó mientras esperaba: ya no hace falta
    if (data.status === 'OPEN' && data.total > 0) await printBill(data);
    return;
  }
  const station = useGastroConfig.getState().config.stations.find((s) => s.id === t.station)?.name;
  await printDrawing((w) => drawComanda(t, w, station), printer || getTicketPrinter() || undefined);
}

/**
 * Corre en la PC con las impresoras: busca las comandas que faltan y las imprime. Una comanda que no
 * sale nunca se pierde en silencio: cartel rojo fijo, sonido, y se reintenta sola hasta que salga.
 */
export default function PrintAgent() {
  const on = useFeature('tables');
  const navigate = useNavigate();
  const [failed, setFailed] = useState<Record<string, { title: string; error: string }>>({});
  const running = useRef(false);

  useEffect(() => {
    if (!on || !canPrintSilently()) return;
    useGastroConfig.getState().load().catch(() => undefined);
    let alive = true;
    const tick = async () => {
      const map = getKitchenPrinters();
      const stations = Object.keys(map);
      if (running.current || !stations.length) return;
      running.current = true;
      try {
        const oldest = stations.map((s) => map[s].since).sort()[0];
        const { data } = await api.get('/gastro/print-queue', { params: { stations: stations.join(','), since: oldest }, silent: true, timeout: 10_000 } as any);
        const queue: KitchenTicket[] = (data || []).filter((t: KitchenTicket) => map[t.station] && (t.copies > 0 || t.createdAt >= map[t.station].since));
        const down = new Set<string>();
        for (const t of queue) {
          if (!alive) return;
          const { printer } = map[t.station];
          // Una impresora trabada no frena a las otras
          if (down.has(printer)) continue;
          const already = doneList().includes(keyOf(t));
          if (!already) {
            const { data: c } = await api.post(`/gastro/kitchen/${t.id}/claim`, { client: clientId() }, { silent: true } as any);
            if (!c.ok) continue;
          }
          try {
            if (!already) { await printTicket(t, printer); markDone(keyOf(t)); }
            await api.post(`/gastro/kitchen/${t.id}/printed`, { ok: true }, { silent: true } as any).catch(() => undefined);
            setFailed((f) => { if (!f[t.id]) return f; const { [t.id]: _ok, ...rest } = f; return rest; });
          } catch (err: any) {
            down.add(printer);
            const error = typeof err === 'string' ? err : err?.response ? errorText(err) : err?.message || 'la impresora no respondió';
            await api.post(`/gastro/kitchen/${t.id}/printed`, { ok: false, error }, { silent: true } as any).catch(() => undefined);
            kitchenBeep('error');
            setFailed((f) => ({ ...f, [t.id]: { title: t.title, error } }));
          }
        }
      } catch { /* sin servidor: se reintenta */ } finally { running.current = false; }
    };
    tick();
    const timer = setInterval(tick, 3000);
    const off = onGastroChange(tick);
    // Lo que falló y otra PC imprimió, o ya se entregó, deja de avisar
    const check = setInterval(async () => {
      setFailed((f) => {
        const ids = Object.keys(f);
        if (ids.length) {
          api.get('/gastro/kitchen', { silent: true } as any).then(({ data }) => {
            const still = new Set((data.active as KitchenTicket[]).filter((t) => !t.printedAt && t.status === 'PENDIENTE').map((t) => t.id));
            setFailed((cur) => Object.fromEntries(Object.entries(cur).filter(([id]) => still.has(id) || id.startsWith('cuenta-'))));
          }).catch(() => undefined);
        }
        return f;
      });
    }, 15_000);
    return () => { alive = false; clearInterval(timer); clearInterval(check); off(); };
  }, [on]);

  const list = Object.entries(failed);
  if (!list.length) return null;
  const retry = () => Promise.all(list.map(([id]) => api.post(`/gastro/kitchen/${id}/reprint`).catch(() => undefined)));
  return (
    <div role="alert" className="fixed inset-x-0 bottom-0 z-[90] bg-red-600 text-white px-5 py-3 flex items-center gap-3 shadow-2xl">
      <Printer className="size-6 shrink-0" />
      <p className="flex-1 min-w-0 text-medio">
        <b>{list.length === 1 ? `No salió la comanda de ${list[0][1].title}` : `No salieron ${list.length} comandas`}</b>: {list[0][1].error}. Se vuelve a probar sola; mientras tanto avisá a la cocina.
      </p>
      <button onClick={() => navigate('/cocina')} className="h-10 px-4 rounded-xl bg-white/15 text-medio font-semibold">Ver cocina</button>
      <button onClick={retry} className="h-10 px-4 rounded-xl bg-white text-red-700 text-medio font-bold flex items-center gap-2"><RotateCw className="size-4" /> Reintentar</button>
      <button onClick={() => setFailed({})} className="h-10 px-3 rounded-xl text-medio underline">Ocultar</button>
    </div>
  );
}
