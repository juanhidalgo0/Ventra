import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import type { AgendaConfig, AgendaService } from '../../services/agenda';
import { money } from '../mobile/ui';
import { Modal, input, label } from './agendaUi';

const chip = (on: boolean) => `ag-press h-11 px-4 rounded-full text-cuerpo font-semibold border ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`;

/** El precio con el aumento, redondeado para que quede un número lindo */
const raised = (price: number, pct: number, round: number) => (price > 0 ? Math.max(round, Math.round((price * (1 + pct / 100)) / round) * round) : price);
/** El precio que se muestra: el del servicio o, con tamaños de vehículo, el primero */
const priceOf = (s: AgendaService) => Number(s.price) || Number(Object.values(s.sizes || {})[0]?.price) || 0;

/** Subir (o bajar) los precios de una vez */
export function RaisePrices({ a, busy, onClose, onApply }: { a: AgendaConfig; busy: boolean; onClose: () => void; onApply: (next: AgendaConfig) => void }) {
  const list = a.services.filter((s) => s.name.trim() && priceOf(s) > 0);
  const [pct, setPct] = useState('10');
  const [round, setRound] = useState(100);
  const [off, setOff] = useState<Set<string>>(new Set());
  const n = Number(pct.replace(',', '.')) || 0;
  const valid = n !== 0 && n >= -90 && n <= 500;
  const up = (s: AgendaService): AgendaService => (off.has(s.id) || !valid ? s : {
    ...s, price: raised(Number(s.price) || 0, n, round),
    ...(s.sizes ? { sizes: Object.fromEntries(Object.entries(s.sizes).map(([k, z]) => [k, { ...z, price: raised(Number(z.price) || 0, n, round) }])) } : {}),
  });
  const count = list.filter((s) => !off.has(s.id)).length;
  return (
    <Modal title="Cambiar precios" onClose={onClose} footer={<button disabled={busy || !valid || !count} onClick={() => onApply({ ...a, services: a.services.map((s) => (list.some((x) => x.id === s.id) ? up(s) : s)) })} className="ag-press w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Guardando…' : `${n < 0 ? 'Bajar' : 'Subir'} ${count} precio${count === 1 ? '' : 's'}`}</button>}>
      <div className="space-y-5">
        <div>
          <span className={label}>¿Cuánto los subís?</span>
          <div className="flex flex-wrap gap-2">
            {[5, 10, 15, 20].map((v) => <button key={v} aria-pressed={n === v} onClick={() => setPct(String(v))} className={chip(n === v)}>{v}%</button>)}
            <span className="relative w-24"><input aria-label="Otro porcentaje" className={`${input} pr-8`} inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d,.-]/g, ''))} /><span className="absolute right-3 inset-y-0 flex items-center text-slate-500">%</span></span>
          </div>
        </div>
        <div>
          <span className={label}>Redondear a</span>
          <div className="flex flex-wrap gap-2">{[100, 500, 1000].map((v) => <button key={v} aria-pressed={round === v} onClick={() => setRound(v)} className={chip(round === v)}>{money(v)}</button>)}</div>
        </div>
        <div className="divide-y divide-slate-100">
          {list.map((s) => {
            const on = !off.has(s.id);
            return (
              <label key={s.id} className="flex items-center gap-3 py-3 cursor-pointer">
                <input type="checkbox" className="w-5 h-5 accent-rose-600" checked={on} onChange={() => setOff((o) => { const x = new Set(o); if (on) x.add(s.id); else x.delete(s.id); return x; })} />
                <span className="flex-1 min-w-0 text-medio text-slate-800 truncate">{s.name}</span>
                <span className="text-cuerpo text-slate-500 tabular-nums">{money(priceOf(s))}</span>
                <span className={`w-24 text-right text-medio font-bold tabular-nums ${on ? 'text-slate-900' : 'text-slate-300'}`}>{money(priceOf(up(s)))}</span>
              </label>
            );
          })}
          {!list.length && <p className="py-6 text-center text-cuerpo text-slate-500">Todavía no hay servicios con precio.</p>}
        </div>
      </div>
    </Modal>
  );
}

const ROW = 60;

/** Ordenar los servicios arrastrando (o con las flechas): es el orden en que los ve el cliente */
export function SortServices({ a, busy, onClose, onApply }: { a: AgendaConfig; busy: boolean; onClose: () => void; onApply: (next: AgendaConfig) => void }) {
  const [list, setList] = useState(a.services);
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const from = useRef({ y: 0, index: 0 });
  const move = (i: number, j: number) => setList((l) => { if (j < 0 || j >= l.length) return l; const x = [...l]; const [it] = x.splice(i, 1); x.splice(j, 0, it); return x; });
  // Mientras se arrastra se escucha la ventana: la fila cambia de lugar y el puntero puede salirse de ella
  const start = (e: React.PointerEvent, id: string, index: number) => {
    e.preventDefault();
    from.current = { y: e.clientY, index };
    setDrag({ id, dy: 0 });
    const onMove = (ev: PointerEvent) => {
      const { y, index: i } = from.current;
      const j = Math.min(list.length - 1, Math.max(0, i + Math.round((ev.clientY - y) / ROW)));
      if (j !== i) { move(i, j); from.current = { y: y + (j - i) * ROW, index: j }; }
      setDrag({ id, dy: ev.clientY - from.current.y });
    };
    const end = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); setDrag(null); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  return (
    <Modal title="Ordenar servicios" onClose={onClose} footer={<button disabled={busy} onClick={() => onApply({ ...a, services: list })} className="ag-press w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Guardando…' : 'Guardar este orden'}</button>}>
      <p className="mb-3 text-cuerpo text-slate-500">Arrastralos desde los puntitos. Tus clientes los ven en este orden.</p>
      <ul>
        {list.map((s, i) => (
          <li key={s.id} style={{ height: ROW, transform: drag?.id === s.id ? `translateY(${drag.dy}px)` : undefined, zIndex: drag?.id === s.id ? 1 : undefined }}
            className={`relative flex items-center gap-1 border-b border-slate-100 ${drag?.id === s.id ? 'bg-rose-50 rounded-xl' : 'bg-white'}`}>
            <span data-grip onPointerDown={(e) => start(e, s.id, i)} className="w-11 h-11 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none text-slate-400"><GripVertical className="w-5 h-5" /></span>
            <span className="flex-1 min-w-0 text-medio font-semibold text-slate-800 truncate select-none">{s.name || 'Sin nombre'}</span>
            <button aria-label={`Subir ${s.name}`} disabled={i === 0} onClick={() => move(i, i - 1)} className="w-11 h-11 flex items-center justify-center text-slate-500 disabled:opacity-25"><ArrowUp className="w-4 h-4" /></button>
            <button aria-label={`Bajar ${s.name}`} disabled={i === list.length - 1} onClick={() => move(i, i + 1)} className="w-11 h-11 flex items-center justify-center text-slate-500 disabled:opacity-25"><ArrowDown className="w-4 h-4" /></button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
