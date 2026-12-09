/** "Hamburguesa (+ cheddar, panceta)" */
export const fullName = (i: { name: string; extras?: { name: string }[] }) => (i.extras?.length ? `${i.name} (+ ${i.extras.map((e) => e.name).join(', ')})` : i.name);
/** Lo que se compra para cocinar no va en la carta */
export const isSupply = (name?: string | null) => /^(insumos?|materias? primas?)\b/i.test(String(name || '').trim());
