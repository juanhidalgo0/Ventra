import toast from 'react-hot-toast';

/** Copia como se hacía antes de navigator.clipboard: anda cuando el navegador niega ese permiso. */
function legacyCopy(text: string): boolean {
  const focused = document.activeElement as HTMLElement | null;
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    focused?.focus?.();
  }
}

/** true solo si de verdad quedó copiado. Nunca falla. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return legacyCopy(text);
  }
}

/** Copia y avisa. Si el navegador no deja, muestra el texto para copiarlo a mano. */
export async function copyWithToast(text: string, done: string): Promise<boolean> {
  const ok = await copyText(text);
  if (ok) toast.success(done);
  else toast.error(`No se pudo copiar. Copialo a mano:\n${text}`, { duration: 15000, style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', userSelect: 'text' } });
  return ok;
}
