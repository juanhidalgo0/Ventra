import type { CSSProperties, ReactNode } from 'react';
import { Check, Smartphone } from 'lucide-react';
import type { TourDemoId } from './tours';
import type { TourCtx } from './tourContext';

/**
 * Dibujos de ejemplo de la guía de la agenda: muestran cómo se ve cada cosa con el rubro, los servicios y
 * el equipo del propio comercio. Son de mentira: no tocan ningún dato.
 */
const d = (n: number) => ({ '--d': n } as CSSProperties);
const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;

function Row({ n, children, ok }: { n: number; children: ReactNode; ok?: boolean }) {
  return <div style={d(n)} className={`flex items-center gap-2 rounded-lg px-3 py-2 ${ok ? 'bg-emerald-600 text-white font-semibold' : 'bg-white border border-slate-200 text-slate-700'}`}>{children}</div>;
}
const Dot = ({ c }: { c: string }) => <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: c }} />;
const COLORS = ['#0E7A5A', '#D97757'];
const CLIENTES = ['Mateo', 'Valentina', 'Juan'];

export default function TourDemo({ id, ctx }: { id: TourDemoId; ctx: TourCtx }) {
  const { w, ej } = ctx;
  const [uno, dos] = ej.staff;
  const place = ctx.agendaKind === 'deportes' || ctx.agendaKind === 'lavadero';
  const body: Record<TourDemoId, ReactNode> = {
    reserva: <>
      <Row n={0}><span className="flex-1 truncate">{ej.servicio}</span><b>{pesos(ej.precio)}</b></Row>
      <Row n={1}><Dot c={COLORS[0]} /><span className="truncate">{place ? uno : `Con ${uno}`}</span></Row>
      <div style={d(2)} className="grid grid-cols-3 gap-1.5 text-center font-semibold tabular-nums">
        {['10:00', '10:45', '11:30'].map((h, i) => <span key={h} className={`rounded-lg py-1.5 border ${i === 1 ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-200 text-slate-600'}`}>{h}</span>)}
      </div>
      <Row n={3} ok><Check className="w-4 h-4" /> Reservado, y ya lo ves en tu agenda</Row>
    </>,
    servicios: <>
      <Row n={0}><span className="flex-1 truncate">{ej.servicio}</span><b>{pesos(ej.precio)}</b></Row>
      <p style={d(1)} className="text-slate-500 px-1">↑ El nombre, cuánto dura y el precio: es lo que ve el {w.cliente}.</p>
    </>,
    equipo: <>
      {[uno, dos].map((n, i) => <Row key={n} n={i}><Dot c={COLORS[i]} /><b className="flex-1 truncate">{n}</b><span className="text-slate-500">{i ? 'Mar a Sáb 13–20' : 'Lun a Vie 9–18'}</span></Row>)}
    </>,
    celular: <div style={d(0)} className="mx-auto w-56 rounded-2xl border-4 border-slate-800 bg-white overflow-hidden">
      <p className="bg-rose-600 text-white font-bold px-3 py-2 flex items-center gap-1.5"><Smartphone className="w-4 h-4" /> Agenda de {uno}</p>
      {CLIENTES.map((x, i) => <p key={x} className="flex gap-2 px-3 py-1.5 border-t border-slate-100 text-slate-700"><b className="tabular-nums">{['10:00', '10:45', '12:00'][i]}</b><span className="truncate">{x} · {ej.servicio}</span></p>)}
    </div>,
    aviso: <>
      <div style={d(0)} className="rounded-xl rounded-tl-sm bg-white border border-slate-200 px-3 py-2 text-slate-700 mr-8">¡Hola Mateo! Te recordamos tu turno de mañana a las <b>10:45</b>: {ej.servicio}{place ? '' : ` con ${uno}`}.</div>
      <div style={d(1)} className="rounded-xl rounded-tr-sm bg-emerald-100 text-emerald-950 px-3 py-2 ml-auto w-fit">Ahí estoy 👍</div>
    </>,
    planilla: <div style={d(0)} className="grid grid-cols-2 gap-1.5">
      {[uno, dos].map((n, i) => (
        <div key={n} className="space-y-1.5">
          <p className="font-bold text-slate-800 flex items-center gap-1.5"><Dot c={COLORS[i]} /><span className="truncate">{n}</span></p>
          <p className="rounded-lg bg-amber-50 border-l-4 border-amber-500 px-2 py-1.5 text-slate-800 truncate">{i ? '10:45' : '10:00'} {CLIENTES[i]}</p>
          <p className="rounded-lg border border-dashed border-slate-300 px-2 py-1.5 text-slate-400">+ Libre</p>
        </div>
      ))}
    </div>,
    turno: <>
      <Row n={0}><b className="tabular-nums">10:45</b><span className="flex-1 truncate">Mateo · {ej.servicio}</span></Row>
      <Row n={1} ok><Check className="w-4 h-4" /> Atendido</Row>
    </>,
    cobro: <>
      <Row n={0}><b className="tabular-nums">10:45</b><span className="flex-1 truncate">Mateo · {ej.servicio}</span><b>{pesos(ej.precio)}</b></Row>
      <div style={d(1)} className="grid grid-cols-2 gap-1.5 text-center font-semibold"><span className="rounded-lg py-1.5 bg-rose-600 text-white">Efectivo</span><span className="rounded-lg py-1.5 bg-white border border-slate-200 text-slate-600">Transferencia</span></div>
      <Row n={2} ok><Check className="w-4 h-4" /> Cobrado</Row>
    </>,
    link: <div style={d(0)} className="rounded-xl bg-white border border-slate-200 px-3 py-2.5">
      <p className="text-slate-500">Tu bio de Instagram</p>
      <p className="font-semibold text-slate-800">📅 Reservá tu turno acá 👇</p>
      <p className="font-semibold text-sky-700 truncate">{ej.link}</p>
    </div>,
  };
  return (
    <div aria-hidden className="mt-3 rounded-xl bg-slate-50 border border-slate-100 p-3 text-chico">
      <p className="mb-2 text-nota font-semibold text-slate-400">Ejemplo</p>
      <div className="tour-demo space-y-1.5">{body[id]}</div>
    </div>
  );
}
