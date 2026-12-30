import { ensureVentraSession } from './ventraFirebase';

/**
 * Sacar el fondo de la foto de un producto: la foto viaja a la función ventraRecorte (firebase/recorte),
 * que devuelve la prenda sola en WebP con transparencia, lista para guardar en la ficha. No se guarda en la nube.
 */
const URL_CUTOUT = (import.meta as any).env?.VITE_RECORTE_URL || 'https://us-central1-ventra-9cba5.cloudfunctions.net/ventraRecorte';

export type Cutout = { image: string; cropped: boolean };

/** Foto liviana para mandar: hasta 1400 px, que es lo que usa el recorte. */
async function forUpload(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('No pudimos leer esa foto. Probá con otra.')); img.src = url; });
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.9);
  } finally { URL.revokeObjectURL(url); }
}

export async function cutoutPhoto(file: File): Promise<Cutout> {
  const image = await forUpload(file);
  const user = await ensureVentraSession();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 60000);
  try {
    const res = await fetch(URL_CUTOUT, {
      method: 'POST', signal: stop.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ image }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.image) throw new Error(data.error || 'No pudimos sacar el fondo. Probá de nuevo en un rato.');
    return { image: data.image, cropped: !!data.cropped };
  } catch (err: any) {
    if (err?.name === 'AbortError' || err instanceof TypeError) throw new Error('No pudimos sacar el fondo. Revisá internet y probá de nuevo.');
    throw err;
  } finally { clearTimeout(timer); }
}
