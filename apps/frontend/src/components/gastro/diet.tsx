/**
 * Marcas de la carta (sin TACC, vegano, picante…). Las elige el dueño por plato en Configurar el
 * salón → Carta; se ven en la carta del mozo, en la del QR (firebase/tienda, mismos ids) y el mozo
 * puede marcar una alergia del cliente en el plato, que sale resaltada en la comanda.
 */
export const DIET = [
  { id: 'SIN_TACC', label: 'Sin TACC', short: 'Sin TACC', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100' },
  { id: 'VEGANO', label: 'Vegano', short: 'Vegano', cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100' },
  { id: 'VEGETARIANO', label: 'Vegetariano', short: 'Veggie', cls: 'bg-lime-100 text-lime-900 dark:bg-lime-900/40 dark:text-lime-100' },
  { id: 'SIN_LACTOSA', label: 'Sin lactosa', short: 'S/lactosa', cls: 'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100' },
  { id: 'PICANTE', label: 'Picante', short: 'Picante', cls: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-100' },
  { id: 'FRUTOS_SECOS', label: 'Tiene frutos secos', short: 'Frutos secos', cls: 'bg-orange-100 text-orange-900 dark:bg-orange-900/40 dark:text-orange-100' },
] as const;

export function DietChips({ tags, small }: { tags: string[]; small?: boolean }) {
  const list = DIET.filter((d) => tags.includes(d.id));
  if (!list.length) return null;
  return (
    <span className="flex flex-wrap gap-1 mt-1">
      {list.map((d) => <span key={d.id} className={`rounded-md font-semibold ${small ? 'text-[10.5px] px-1.5 py-px' : 'text-chico px-2 py-0.5'} ${d.cls}`}>{small ? d.short : d.label}</span>)}
    </span>
  );
}

/** Alergias del cliente que el mozo marca con un toque: van al principio de la aclaración, en mayúsculas */
export const ALLERGY_NOTES = ['CELÍACO', 'VEGANO', 'SIN LACTOSA', 'MANÍ', 'MARISCOS'];
export const ALLERGY_MARK = 'ALERGIA: ';

/** Suma o saca una alergia de la aclaración ("ALERGIA: CELÍACO, MANÍ · sin cebolla") */
export function toggleAllergy(note: string, a: string): string {
  const [head, ...rest] = note.startsWith(ALLERGY_MARK) ? note.slice(ALLERGY_MARK.length).split(' · ') : ['', note];
  const list = head ? head.split(', ').filter(Boolean) : [];
  const next = list.includes(a) ? list.filter((x) => x !== a) : [...list, a];
  const tail = (head ? rest : [note]).join(' · ').trim();
  return [next.length ? `${ALLERGY_MARK}${next.join(', ')}` : '', tail].filter(Boolean).join(' · ').slice(0, 120);
}
export function allergiesOf(note: string): string[] {
  if (!note.startsWith(ALLERGY_MARK)) return [];
  return note.slice(ALLERGY_MARK.length).split(' · ')[0].split(', ').filter(Boolean);
}
