import { Instagram, Facebook, MessageCircle, Globe, Send } from 'lucide-react';
import type { ChannelId } from '../../services/conecta';
import { CHANNEL_LABEL } from '../../services/conecta';

/** Ícono y color de cada canal */
export const CHANNEL_STYLE: Record<ChannelId, { icon: any; dot: string; chip: string }> = {
  ig: { icon: Instagram, dot: 'bg-gradient-to-br from-fuchsia-500 via-pink-500 to-amber-400 text-white', chip: 'bg-pink-50 text-pink-700 border-pink-200' },
  fb: { icon: Facebook, dot: 'bg-[#1877F2] text-white', chip: 'bg-blue-50 text-blue-700 border-blue-200' },
  wa: { icon: MessageCircle, dot: 'bg-[#25D366] text-white', chip: 'bg-green-50 text-green-700 border-green-200' },
  web: { icon: Globe, dot: 'bg-slate-700 text-white', chip: 'bg-slate-50 text-slate-700 border-slate-200' },
  tg: { icon: Send, dot: 'bg-sky-500 text-white', chip: 'bg-sky-50 text-sky-700 border-sky-200' },
};

export function ChannelBadge({ ch, size = 16 }: { ch: ChannelId; size?: number }) {
  const s = CHANNEL_STYLE[ch] || CHANNEL_STYLE.web;
  const Icon = s.icon;
  return (
    <span title={CHANNEL_LABEL[ch]} className={`inline-grid place-items-center rounded-full ring-2 ring-white dark:ring-slate-900 ${s.dot}`} style={{ width: size, height: size }}>
      <Icon style={{ width: size * 0.62, height: size * 0.62 }} />
    </span>
  );
}

const PALETTE = ['bg-emerald-100 text-emerald-800', 'bg-amber-100 text-amber-800', 'bg-sky-100 text-sky-800', 'bg-violet-100 text-violet-800', 'bg-rose-100 text-rose-800', 'bg-teal-100 text-teal-800'];
/** Foto del cliente o sus iniciales, con el canal en la esquina */
export function Avatar({ name, pic, ch, size = 40 }: { name: string; pic?: string | null; ch?: ChannelId; size?: number }) {
  const clean = name.replace(/^@/, '');
  const initials = clean.split(/[\s._]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
  const color = PALETTE[[...clean].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {pic
        ? <img src={pic} alt="" className="w-full h-full rounded-full object-cover" referrerPolicy="no-referrer" />
        : <span className={`w-full h-full rounded-full grid place-items-center font-bold ${color}`} style={{ fontSize: size * 0.36 }}>{initials}</span>}
      {ch && <span className="absolute -right-0.5 -bottom-0.5"><ChannelBadge ch={ch} size={Math.max(14, size * 0.4)} /></span>}
    </span>
  );
}

/** "hace 5 min", "14:32", "ayer", "12 dic" */
export function when(at: number, now = Date.now()): string {
  if (!at) return '';
  const d = new Date(at);
  const diff = now - at;
  if (diff < 60e3) return 'recién';
  if (diff < 3600e3) return `hace ${Math.floor(diff / 60e3)} min`;
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  if (at >= today.getTime()) return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  if (at >= today.getTime() - 86400e3) return 'ayer';
  return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
}

/** Horas y minutos que faltan: "3 h 20 min" */
export function left(msLeft: number): string {
  const m = Math.max(0, Math.round(msLeft / 60e3));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-40 ${on ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}>
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}
