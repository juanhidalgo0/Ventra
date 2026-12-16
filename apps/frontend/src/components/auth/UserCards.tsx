import { useState, type ReactNode } from 'react';
import { Delete, Keyboard } from 'lucide-react';
import { authLead } from './AuthLayout';

export interface LoginUser { username: string; fullName: string; role: string }

const ROLE: Record<string, string> = { ADMIN: 'Administrador', SUPERVISOR: 'Encargado' };
const initials = (u: LoginUser) => {
  const w = (u.fullName || u.username).trim().split(/\s+/);
  return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : w[0]?.[1] || '')).toUpperCase();
};

// Un color fijo por persona (por orden de usuario, no de ingreso): se encuentra sin leer
const COLORS = ['#0E6E52', '#1D4E89', '#A8400E', '#5B3A8C', '#8A1F3D', '#0F5F6E', '#7A5A00', '#475569'];
export function userColors(users: LoginUser[]): Record<string, string> {
  return Object.fromEntries(users.map((u) => u.username).sort().map((n, i) => [n, COLORS[i % COLORS.length]]));
}

const Avatar = ({ u, color, big }: { u: LoginUser; color: string; big?: boolean }) => (
  <span aria-hidden style={{ backgroundColor: color }} className={`shrink-0 rounded-full text-white grid place-items-center font-bold ${big ? 'w-14 h-14 text-[19px]' : 'w-10 h-10 text-[14px]'}`}>{initials(u)}</span>
);

/**
 * Quién entra: una tarjeta por usuario, el último que entró primero (con Enter alcanza).
 * Al tocar una se abre ahí mismo con la contraseña (children); las demás quedan para cambiar.
 */
export function UserCards({ users, picked, onPick, onBack, onManual, children }: {
  users: LoginUser[]; picked: LoginUser | null; onPick: (u: LoginUser) => void; onBack: () => void; onManual: () => void; children: ReactNode;
}) {
  const colors = userColors(users);
  const big = users.length <= 4;
  const single = users.length === 1;
  const focus = 'focus-visible:border-rose-500 focus-visible:ring-4 focus-visible:ring-rose-500/15 outline-none';
  return (
    <div onKeyDown={(e) => { if (e.key === 'Escape' && picked && !single) { e.stopPropagation(); onBack(); } }}>
      <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em] text-slate-900">{single ? 'Ingresá a la caja' : '¿Quién entra?'}</h2>
      {!picked && <p className={authLead}>Elegí tu nombre, así las ventas quedan a tu cuenta.</p>}
      <div className={`mt-6 bajo:mt-4 grid grid-cols-2 gap-3 ${users.length > 6 ? 'max-h-[62vh] overflow-y-auto custom-scrollbar p-1 -m-1 !mt-5' : ''}`}>
        {users.map((u, i) => {
          const role = ROLE[u.role];
          const label = (
            <span className="min-w-0">
              <span className={`block font-semibold text-slate-900 leading-tight break-words ${big && !picked ? 'text-[16px]' : 'text-[15px]'}`}>{u.fullName || u.username}</span>
              {role && <span className="block text-[13px] text-slate-500 mt-0.5">{role}</span>}
            </span>
          );
          if (picked?.username === u.username) return (
            <section key={u.username} className="col-span-full order-first rounded-2xl border border-rose-500 bg-white p-5 bajo:p-4 shadow-[0_12px_32px_-18px_rgba(15,23,42,0.35)] anim-fade">
              <div className="flex items-center gap-3.5 mb-4"><Avatar u={u} color={colors[u.username]} big />{label}</div>
              {children}
            </section>
          );
          return (
            <button key={u.username} type="button" autoFocus={i === 0 && !picked} onClick={() => onPick(u)}
              className={`min-w-0 rounded-2xl border border-slate-200 bg-white hover:border-slate-400 transition-colors cursor-pointer ${focus} ${big && !picked
                ? 'p-5 bajo:p-4 flex flex-col items-start gap-4 bajo:gap-3 text-left min-h-[140px] bajo:min-h-[120px] justify-between' : 'p-3 flex items-center gap-3 text-left'}`}>
              <Avatar u={u} color={colors[u.username]} big={big && !picked} />
              {label}
            </button>
          );
        })}
      </div>
      <button type="button" onClick={onManual} className="mt-5 bajo:mt-3 w-full py-1 text-center text-[13.5px] text-slate-500 hover:text-slate-900 cursor-pointer">Escribir el usuario</button>
    </div>
  );
}

const PAD_KEY = 'ventra_login_pad';

/** Teclado de números para pantallas táctiles: aparece solo si la pantalla se toca, o si se lo prende */
export function NumberPad({ onDigit, onDelete }: { onDigit: (d: string) => void; onDelete: () => void }) {
  const [on, setOn] = useState(() => {
    const saved = localStorage.getItem(PAD_KEY);
    return saved ? saved === '1' : !!window.matchMedia?.('(pointer: coarse) and (min-width: 768px)').matches;
  });
  const toggle = () => { localStorage.setItem(PAD_KEY, on ? '0' : '1'); setOn(!on); };
  const key = 'h-12 rounded-lg border border-slate-200 bg-white text-[19px] font-semibold text-slate-900 tabular-nums hover:bg-slate-50 active:bg-slate-100 grid place-items-center cursor-pointer';
  return (
    <div>
      {on && (
        <div className="grid grid-cols-3 gap-2 mb-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" tabIndex={-1} onClick={() => onDigit(d)} className={key}>{d}</button>)}
          <span />
          <button type="button" tabIndex={-1} onClick={() => onDigit('0')} className={key}>0</button>
          <button type="button" tabIndex={-1} onClick={onDelete} className={key} aria-label="Borrar el último número"><Delete className="w-5 h-5" /></button>
        </div>
      )}
      <button type="button" onClick={toggle} className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-900 cursor-pointer">
        <Keyboard className="w-4 h-4" /> {on ? 'Ocultar los números' : 'Números en pantalla'}
      </button>
    </div>
  );
}
