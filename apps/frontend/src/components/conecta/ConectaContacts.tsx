import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, Download } from 'lucide-react';
import type { ConectaBackend, ConectaContact } from '../../services/conecta';
import { CHANNEL_LABEL, displayName } from '../../services/conecta';
import { Avatar, ChannelBadge, when } from './common';

/** Contactos: cada persona que escribió, por cualquier canal. */
export default function ConectaContacts({ b, storeId, onOpen }: { b: ConectaBackend; storeId: string; onOpen: (convId: string) => void }) {
  const [list, setList] = useState<ConectaContact[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => b.contacts(storeId, setList), [b, storeId]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (list || []).filter((c) => !t || displayName(c).toLowerCase().includes(t) || (c.username || '').toLowerCase().includes(t));
  }, [list, q]);

  const exportCsv = () => {
    const rows = [['Nombre', 'Usuario', 'Canales', 'Última vez'], ...shown.map((c) => [displayName(c), c.username || '', c.channels.map((k) => CHANNEL_LABEL[k]).join(' + '), new Date(c.lastActivityAt).toLocaleString('es-AR')])];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'contactos-ventra-conecta.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto p-3 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar contacto" className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[14px] outline-none focus:ring-2 focus:ring-emerald-500/30" />
          </div>
          <span className="text-[13px] text-slate-500">{list ? `${shown.length} contacto${shown.length === 1 ? '' : 's'}` : ''}</span>
          {shown.length > 0 && <button onClick={exportCsv} className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"><Download className="w-4 h-4" /> Excel</button>}
        </div>
        {list == null ? (
          <div className="grid place-items-center py-16 text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : shown.length === 0 ? (
          <p className="text-center text-[13.5px] text-slate-500 py-16">{list.length ? 'Nadie con ese nombre.' : 'Cuando alguien te escriba, queda guardado acá.'}</p>
        ) : (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {shown.map((c) => {
              const name = displayName(c);
              const ch = c.channels[0] || 'ig';
              return (
                <button key={c.id} onClick={() => onOpen(c.id)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <Avatar name={name} pic={c.pic} size={40} />
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold text-[14.5px] text-slate-900 dark:text-white truncate">{name}</span>
                    {c.username && c.name && <span className="block text-[12.5px] text-slate-500 truncate">@{c.username}</span>}
                  </span>
                  <span className="flex -space-x-1">{(c.channels.length ? c.channels : [ch]).map((k) => <ChannelBadge key={k} ch={k} size={20} />)}</span>
                  <span className="w-20 text-right text-[12px] text-slate-400">{when(c.lastActivityAt)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
