import { useState } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { newId, toMin, hhmm, STAFF_COLORS, type AgendaConfig, type AgendaExtra, type AgendaRate, type AgendaService, type AgendaStaff, type SizePrice } from '../../../services/agenda';
import type { DayHours } from '../../../services/onlineStore';
import { Modal, input, label } from '../agendaUi';
import { money } from '../../mobile/ui';

/** Lo que se configura solo en canchas y lavaderos: el arranque en un minuto, precios por horario, extras y vehículos. */

const num = (v: string) => Number(v.replace(/\D/g, '')) || 0;
const DOW: [number, string][] = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [0, 'Dom']];
const chip = (on: boolean) => `ag-press h-9 px-3 rounded-full text-cuerpo font-semibold border ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`;
const del = 'w-11 h-11 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0';
const addBtn = 'mt-3 ag-press h-10 px-3.5 rounded-xl bg-rose-50 text-rose-700 text-cuerpo font-semibold inline-flex items-center gap-1.5';

function Money({ value, onChange, placeholder = 'Precio', aria }: { value: number; onChange: (n: number) => void; placeholder?: string; aria?: string }) {
  return (
    <div className="relative"><span className="absolute left-3 inset-y-0 flex items-center text-slate-400">$</span>
      <input className={`${input} pl-7`} inputMode="numeric" aria-label={aria || placeholder} value={value ? value.toLocaleString('es-AR') : ''} onChange={(e) => onChange(num(e.target.value))} placeholder={placeholder} /></div>
  );
}
function Count({ value, onChange, max = 12, aria }: { value: number; onChange: (n: number) => void; max?: number; aria: string }) {
  const b = 'ag-press w-11 h-11 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-700 disabled:opacity-40';
  return (
    <div className="flex items-center gap-2" role="group" aria-label={aria}>
      <button className={b} disabled={value <= 0} onClick={() => onChange(value - 1)} aria-label="Uno menos"><Minus className="w-4 h-4" /></button>
      <b className="w-6 text-center text-grande tabular-nums">{value}</b>
      <button className={b} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label="Uno más"><Plus className="w-4 h-4" /></button>
    </div>
  );
}

const SPORTS = [
  { id: 'f5', name: 'Fútbol 5', min: 60, players: 10 }, { id: 'f7', name: 'Fútbol 7', min: 60, players: 14 }, { id: 'f8', name: 'Fútbol 8', min: 60, players: 16 }, { id: 'f11', name: 'Fútbol 11', min: 120, players: 22 },
  { id: 'padel', name: 'Pádel', min: 90, players: 4 }, { id: 'tenis', name: 'Tenis', min: 60, players: 2 }, { id: 'basquet', name: 'Básquet', min: 60, players: 10 }, { id: 'voley', name: 'Vóley', min: 60, players: 12 },
];
const CARS = [{ id: 'auto', name: 'Auto' }, { id: 'camioneta', name: 'Camioneta o SUV' }, { id: 'moto', name: 'Moto' }];
const WASHES: { name: string; min: Record<string, number>; hint: string }[] = [
  { name: 'Lavado', min: { auto: 45, camioneta: 60, moto: 30 }, hint: 'Por fuera y aspirado' },
  { name: 'Lavado completo', min: { auto: 90, camioneta: 120 }, hint: 'Por dentro y por fuera' },
  { name: 'Limpieza de tapizado', min: { auto: 180, camioneta: 240 }, hint: 'Butacas y alfombras' },
];
const week = (from: string, to: string, closed: number[]): DayHours[] => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: !closed.includes(d), from, to, ranges: [{ from, to }] }));

/** Arranque en un minuto: unas pocas preguntas y queda la agenda armada (después se retoca todo). */
export function PlaceStart({ kind, agenda, onClose, onDone }: { kind: 'deportes' | 'lavadero'; agenda: AgendaConfig; onClose: () => void; onDone: (a: AgendaConfig) => void }) {
  const court = kind === 'deportes';
  const [n, setN] = useState<Record<string, number>>({ f5: 2 });
  const [price, setPrice] = useState<Record<string, number>>({});
  const [boxes, setBoxes] = useState(2);
  const [from, setFrom] = useState(court ? '14:00' : '08:00');
  const [to, setTo] = useState(court ? '00:00' : '18:00');
  const [night, setNight] = useState(false);
  const [nightFrom, setNightFrom] = useState('20:00');
  const [nightPct, setNightPct] = useState(20);
  const picked = SPORTS.filter((s) => n[s.id] > 0);

  const build = (): AgendaConfig => {
    const hours = week(from, to, court ? [] : [0]);
    const staff: AgendaStaff[] = [];
    const add = (name: string) => { const id = newId(); staff.push({ id, name, color: STAFF_COLORS[staff.length % STAFF_COLORS.length], hours: hours.map((h) => ({ ...h })), active: true }); return id; };
    if (court) {
      const services: AgendaService[] = picked.map((s) => {
        const ids = Array.from({ length: n[s.id] }, (_, i) => add(picked.length === 1 ? `Cancha ${i + 1}` : n[s.id] === 1 ? s.name : `${s.name} · ${i + 1}`));
        return { id: newId(), name: s.name, durationMin: s.min, price: price[s.id] || 0, players: s.players, staffIds: picked.length > 1 ? ids : [], active: true };
      });
      return {
        ...agenda, kind, services, staff, slotStepMin: picked.some((s) => s.min % 60) ? 30 : 60, bufferMin: 0, minNoticeMin: 30,
        rates: night && nightPct ? [{ id: newId(), name: 'Precio de noche, con luz', days: [0, 1, 2, 3, 4, 5, 6], from: nightFrom, to: toMin(to) && toMin(to) <= 360 ? to : '00:00', mode: 'percent', value: nightPct }] : [],
      };
    }
    for (let i = 0; i < boxes; i++) add(`Box ${i + 1}`);
    const services: AgendaService[] = WASHES.map((w, i) => {
      const sizes: Record<string, SizePrice> = {};
      for (const c of CARS) { const p = price[`${i}-${c.id}`] || 0; sizes[c.id] = { price: p, durationMin: w.min[c.id] || 60, ...(!p || !w.min[c.id] ? { off: true } : {}) }; }
      const firstOn = CARS.find((c) => !sizes[c.id].off);
      return { id: newId(), name: w.name, description: w.hint, durationMin: firstOn ? sizes[firstOn.id].durationMin : 60, price: firstOn ? sizes[firstOn.id].price : 0, sizes, active: true };
    }).filter((s) => Object.values(s.sizes || {}).some((z) => !z.off));
    return { ...agenda, kind, services, staff, sizes: CARS.map((c) => ({ ...c })), slotStepMin: 30, bufferMin: 0, minNoticeMin: 60 };
  };
  const save = () => {
    if (court && !picked.length) return toast.error('Poné al menos una cancha');
    if (!court && !boxes) return toast.error('Poné al menos un box');
    const a = build();
    if (!a.services.length) return toast.error('Poné el precio de al menos un lavado');
    onDone(a);
  };
  return (
    <Modal title={court ? 'Armemos tus canchas' : 'Armemos tu lavadero'} onClose={onClose} footer={<button onClick={save} className="w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold">Armar mi agenda</button>}>
      <div className="space-y-6">
        {court ? (
          <section>
            <p className="text-medio font-bold text-slate-900">¿Cuántas canchas tenés y cuánto salen?</p>
            <div className="mt-1 divide-y divide-slate-100">
              {SPORTS.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center gap-2.5">
                  <span className="flex-1 min-w-0 text-medio font-medium text-slate-800">{s.name}</span>
                  {n[s.id] > 0 && <div className="w-[108px]"><Money value={price[s.id] || 0} onChange={(v) => setPrice({ ...price, [s.id]: v })} placeholder={s.min === 60 ? 'La hora' : s.min === 90 ? '90 min' : '2 horas'} aria={`Precio de ${s.name}`} /></div>}
                  <Count value={n[s.id] || 0} onChange={(v) => setN({ ...n, [s.id]: v })} aria={`Canchas de ${s.name}`} />
                </div>
              ))}
            </div>
          </section>
        ) : (
          <>
            <section className="flex items-center gap-3"><p className="flex-1 text-medio font-bold text-slate-900">¿Cuántos autos lavás a la vez?</p><Count value={boxes} onChange={setBoxes} aria="Boxes" /></section>
            <section>
              <p className="text-medio font-bold text-slate-900">Tus precios</p>
              <p className="text-chico text-slate-500">Lo que no hacés, dejalo vacío.</p>
              {WASHES.map((w, i) => (
                <div key={w.name} className="mt-3">
                  <p className="text-cuerpo font-semibold text-slate-700 mb-1.5">{w.name}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{CARS.filter((c) => w.min[c.id]).map((c) => <Money key={c.id} value={price[`${i}-${c.id}`] || 0} onChange={(v) => setPrice({ ...price, [`${i}-${c.id}`]: v })} placeholder={c.id === 'camioneta' ? 'Camioneta' : c.name} aria={`${w.name}, ${c.name}`} />)}</div>
                </div>
              ))}
            </section>
          </>
        )}
        <section>
          <p className="text-medio font-bold text-slate-900 mb-2">¿En qué horario abrís?</p>
          <div className="flex items-center gap-2 text-cuerpo text-slate-600">
            <input type="time" aria-label="Abre" className={input} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /> a <input type="time" aria-label="Cierra" className={input} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
          </div>
          <p className="text-chico text-slate-500 mt-1.5">{court ? 'Todos los días. Podés cerrar después de medianoche, por ejemplo a las 02:00.' : 'De lunes a sábado.'} Los días los cambiás después.</p>
        </section>
        {court && (
          <section>
            <label className="flex items-center gap-2.5 text-medio font-bold text-slate-900"><input type="checkbox" className="w-5 h-5 accent-rose-600" checked={night} onChange={(e) => setNight(e.target.checked)} /> De noche sale más</label>
            {night && (
              <div className="mt-2.5 flex items-center gap-2 flex-wrap text-cuerpo text-slate-600 anim-rise">Desde las <input type="time" aria-label="Desde qué hora sale más" className={`${input} !w-32`} value={nightFrom} onChange={(e) => e.target.value && setNightFrom(e.target.value)} /> un <input inputMode="numeric" aria-label="Porcentaje" className={`${input} !w-20`} value={nightPct || ''} onChange={(e) => setNightPct(Math.min(200, num(e.target.value)))} /> % más</div>
            )}
          </section>
        )}
      </div>
    </Modal>
  );
}

/** Precios según el día y la hora: de noche, fin de semana, promo del martes. */
export function RatesEditor({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const rates = a.rates || [];
  const set = (id: string, p: Partial<AgendaRate>) => setA({ ...a, rates: rates.map((r) => (r.id === id ? { ...r, ...p } : r)) });
  const base = a.services.find((s) => s.active !== false && s.price > 0)?.price || 0;
  const preset = a.kind === 'deportes'
    ? [['De noche', { days: [0, 1, 2, 3, 4, 5, 6], from: '20:00', to: '00:00', value: 20 }], ['Fin de semana', { days: [6, 0], from: '08:00', to: '00:00', value: 15 }], ['Promo de la siesta', { days: [1, 2, 3, 4, 5], from: '13:00', to: '17:00', value: -25 }]]
    : [['Promo de días flojos', { days: [1, 2], from: '08:00', to: '20:00', value: -15 }], ['Sábado', { days: [6], from: '08:00', to: '20:00', value: 10 }]];
  return (
    <div>
      <div className="space-y-3">
        {rates.map((r) => (
          <div key={r.id} className="rounded-xl border border-slate-200 p-3 space-y-2.5">
            <div className="flex gap-2"><input className={input} aria-label="Nombre que ve el cliente" value={r.name} onChange={(e) => set(r.id, { name: e.target.value })} placeholder="Nombre que ve el cliente" /><button onClick={() => setA({ ...a, rates: rates.filter((x) => x.id !== r.id) })} className={del} aria-label="Borrar"><Trash2 className="w-4 h-4 text-slate-500" /></button></div>
            <div className="flex flex-wrap gap-1.5">{DOW.map(([d, t]) => { const on = r.days.includes(d); return <button key={d} aria-pressed={on} onClick={() => set(r.id, { days: on ? r.days.filter((x) => x !== d) : [...r.days, d] })} className={chip(on)}>{t}</button>; })}</div>
            <div className="flex items-center gap-2 flex-wrap text-cuerpo text-slate-600">
              De <input type="time" aria-label="Desde" className={`${input} !w-[118px]`} value={r.from} onChange={(e) => e.target.value && set(r.id, { from: e.target.value })} /> a <input type="time" aria-label="Hasta" className={`${input} !w-[118px]`} value={r.to} onChange={(e) => e.target.value && set(r.id, { to: e.target.value })} />
              <select aria-label="Sube o baja" className={`${input} !w-auto`} value={r.value < 0 ? '-' : '+'} onChange={(e) => set(r.id, { value: (e.target.value === '-' ? -1 : 1) * Math.abs(r.value) })}><option value="+">sale más</option><option value="-">sale menos</option></select>
              <input inputMode="numeric" aria-label="Cuánto" className={`${input} !w-24`} value={Math.abs(r.value) || ''} onChange={(e) => set(r.id, { value: (r.value < 0 ? -1 : 1) * (r.mode === 'percent' ? Math.min(r.value < 0 ? 90 : 200, num(e.target.value)) : num(e.target.value)) })} />
              <select aria-label="En porcentaje o en pesos" className={`${input} !w-auto`} value={r.mode} onChange={(e) => set(r.id, { mode: e.target.value as AgendaRate['mode'], value: (r.value < 0 ? -1 : 1) * (e.target.value === 'percent' ? Math.min(90, Math.abs(r.value)) : Math.abs(r.value)) })}><option value="percent">%</option><option value="amount">pesos</option></select>
            </div>
            {a.services.length > 1 && <div className="flex flex-wrap gap-1.5 items-center"><span className="text-chico text-slate-500">{r.serviceIds?.length ? 'Solo en:' : 'En todo. Si es solo en algunos, tocalos:'}</span>{a.services.map((s) => { const on = !!r.serviceIds?.includes(s.id); return <button key={s.id} aria-pressed={on} onClick={() => set(r.id, { serviceIds: on ? r.serviceIds!.filter((x) => x !== s.id) : [...(r.serviceIds || []), s.id] })} className={chip(on)}>{s.name || 'Sin nombre'}</button>; })}</div>}
            {base > 0 && r.value !== 0 && <p className="text-chico text-slate-500">Lo que sale {money(base)} pasa a {money(Math.max(0, r.mode === 'amount' ? base + r.value : Math.round(base * (1 + r.value / 100) / 100) * 100))}.</p>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {preset.filter(([t]) => !rates.some((r) => r.name === t)).map(([t, p]) => <button key={t as string} onClick={() => setA({ ...a, rates: [...rates, { id: newId(), name: t as string, mode: 'percent', ...(p as any) }] })} className={addBtn}><Plus className="w-4 h-4" /> {t as string}</button>)}
      </div>
    </div>
  );
}

/** Lo que se suma al turno: cera, motor, paletas, pecheras. */
export function ExtrasEditor({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const list = a.extras || [];
  const set = (id: string, p: Partial<AgendaExtra>) => setA({ ...a, extras: list.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const ideas: [string, number][] = a.kind === 'deportes' ? [['Pecheras', 0], ['Paletas y pelotas', 0], ['Parrilla', 0]] : [['Cera', 20], ['Lavado de motor', 20], ['Perfumado', 0], ['Sacar pelos de mascota', 20]];
  const add = (name: string, durationMin = 0) => setA({ ...a, extras: [...list, { id: newId(), name, price: 0, durationMin, active: true }] });
  return (
    <div>
      <div className="space-y-2">
        {list.map((x) => (
          <div key={x.id} className="grid grid-cols-[1fr_1fr_44px] sm:grid-cols-[1.4fr_1fr_1fr_44px] gap-2">
            <input className={`${input} col-span-2 sm:col-span-1`} aria-label="Nombre del extra" value={x.name} onChange={(e) => set(x.id, { name: e.target.value })} placeholder="Nombre" />
            <button onClick={() => setA({ ...a, extras: list.filter((y) => y.id !== x.id) })} className={`${del} sm:order-last`} aria-label={`Borrar ${x.name}`}><Trash2 className="w-4 h-4 text-slate-500" /></button>
            <Money value={x.price} onChange={(v) => set(x.id, { price: v })} />
            <select className={input} aria-label="Cuánto tiempo suma" value={x.durationMin || 0} onChange={(e) => set(x.id, { durationMin: Number(e.target.value) })}>{[0, 5, 10, 15, 20, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m ? `+ ${m} min` : 'Sin más tiempo'}</option>)}</select>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {ideas.filter(([t]) => !list.some((x) => x.name === t)).map(([t, m]) => <button key={t} onClick={() => add(t, m)} className={addBtn}><Plus className="w-4 h-4" /> {t}</button>)}
        <button onClick={() => add('')} className={addBtn}><Plus className="w-4 h-4" /> Otro</button>
      </div>
    </div>
  );
}

/** Los vehículos que atiende el lavadero. */
export function SizesEditor({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const list = a.sizes || [];
  return (
    <div>
      <div className="space-y-2">
        {list.map((z) => (
          <div key={z.id} className="flex gap-2">
            <input className={input} aria-label="Vehículo" value={z.name} onChange={(e) => setA({ ...a, sizes: list.map((x) => (x.id === z.id ? { ...x, name: e.target.value } : x)) })} placeholder="Ej.: Utilitario" />
            <button onClick={() => setA({ ...a, sizes: list.filter((x) => x.id !== z.id), services: a.services.map((s) => { const m = { ...(s.sizes || {}) }; delete m[z.id]; return { ...s, sizes: m }; }) })} className={del} aria-label={`Borrar ${z.name}`}><Trash2 className="w-4 h-4 text-slate-500" /></button>
          </div>
        ))}
      </div>
      <button onClick={() => setA({ ...a, sizes: [...list, ...(list.length ? [{ id: newId(), name: '' }] : CARS.map((c) => ({ ...c })))] })} className={addBtn}><Plus className="w-4 h-4" /> {list.length ? 'Otro vehículo' : 'Auto, camioneta y moto'}</button>
    </div>
  );
}

/** Precio y tiempo de un servicio según el vehículo. El precio y la duración del servicio quedan con los del primero. */
export function ServiceSizes({ a, service, onChange, durations }: { a: AgendaConfig; service: AgendaService; onChange: (p: Partial<AgendaService>) => void; durations: number[] }) {
  const set = (id: string, p: Partial<SizePrice>) => {
    const cur = service.sizes?.[id] || { price: 0, durationMin: service.durationMin, off: true };
    const sizes = { ...(service.sizes || {}), [id]: { ...cur, ...p } };
    const firstOn = (a.sizes || []).map((z) => sizes[z.id]).find((z) => z && !z.off);
    onChange({ sizes, ...(firstOn ? { price: firstOn.price, durationMin: firstOn.durationMin } : {}) });
  };
  return (
    <div className="mt-2 rounded-xl bg-slate-50 divide-y divide-slate-200/70">
      {(a.sizes || []).map((z) => {
        const v = service.sizes?.[z.id], on = !!v && !v.off;
        return (
          <div key={z.id} className="px-3 py-2.5 grid grid-cols-2 sm:grid-cols-[1.2fr_1fr_1fr] gap-2 items-center">
            <label className="col-span-2 sm:col-span-1 flex items-center gap-2 text-cuerpo font-medium text-slate-700"><input type="checkbox" className="w-4 h-4 accent-rose-600" checked={on} onChange={(e) => set(z.id, { off: !e.target.checked })} /> {z.name || 'Sin nombre'}</label>
            {on && <><Money value={v!.price} onChange={(p) => set(z.id, { price: p })} aria={`Precio para ${z.name}`} />
              <select className={input} aria-label={`Tiempo para ${z.name}`} value={v!.durationMin} onChange={(e) => set(z.id, { durationMin: Number(e.target.value) })}>{Array.from(new Set([...durations, v!.durationMin])).sort((x, y) => x - y).map((d) => <option key={d} value={d}>{d < 60 ? `${d} min` : `${Math.floor(d / 60)} h${d % 60 ? ` ${d % 60} min` : ''}`}</option>)}</select></>}
          </div>
        );
      })}
    </div>
  );
}

/** Detalle de cada cancha: qué tiene, si es techada y si se arma juntando otras. */
export function CourtFields({ a, court, onChange }: { a: AgendaConfig; court: AgendaStaff; onChange: (p: Partial<AgendaStaff>) => void }) {
  const others = a.staff.filter((s) => s.id !== court.id && !s.uses?.length && s.name.trim());
  return (
    <div className="mt-3 space-y-3">
      <div><label className={label} htmlFor={`cf-${court.id}`}>Detalle que ve el cliente</label><input id={`cf-${court.id}`} className={input} value={court.role || ''} onChange={(e) => onChange({ role: e.target.value.slice(0, 60) })} placeholder="Ej.: Césped sintético, con luz" /></div>
      <label className="flex items-center gap-2 text-cuerpo text-slate-600"><input type="checkbox" className="w-4 h-4 accent-rose-600" checked={!!court.roof} onChange={(e) => onChange({ roof: e.target.checked })} /> Es techada (no se suspende por lluvia)</label>
      {others.length > 1 && !a.staff.some((s) => s.uses?.includes(court.id)) && (
        <div>
          <span className={label}>¿Se arma juntando otras canchas? Tocá cuáles. Al reservarla se ocupan todas.</span>
          <div className="flex flex-wrap gap-1.5">{others.map((o) => { const on = !!court.uses?.includes(o.id); return <button key={o.id} aria-pressed={on} onClick={() => onChange({ uses: on ? court.uses!.filter((x) => x !== o.id) : [...(court.uses || []), o.id] })} className={chip(on)}>{o.name}</button>; })}</div>
        </div>
      )}
    </div>
  );
}

/** Para el título de la planilla: cuánto se alquiló. */
export const hoursText = (min: number) => (min % 60 ? hhmm(min) : `${min / 60}`);
