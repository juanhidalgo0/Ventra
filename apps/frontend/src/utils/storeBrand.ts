import { IS_DEMO_BUILD } from '../demo/flag';

/** Colores sugeridos para el ingreso; se puede elegir cualquier otro (ColorSpectrum) */
export const ENTRY_COLORS = [
  { id: '#0E6E52', label: 'Verde' }, { id: '#0F5F6E', label: 'Petróleo' }, { id: '#1D4E89', label: 'Azul' },
  { id: '#5B3A8C', label: 'Violeta' }, { id: '#8A1F3D', label: 'Bordó' }, { id: '#A8400E', label: 'Ladrillo' },
  { id: '#6B4226', label: 'Marrón' }, { id: '#1F2328', label: 'Negro' },
];
export const DEFAULT_COLOR = ENTRY_COLORS[0].id;
const COLOR_KEY = 'gd_store_color';

export const isHex = (c: string) => /^#[0-9A-F]{6}$/i.test(c);
export const hexToRgb = (c: string): number[] => (isHex(c) ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : [0, 0, 0]);
export const rgbToHex = (...n: number[]) => `#${n.map((x) => x.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
/** Color claro (amarillo, celeste…): encima va letra oscura. La misma cuenta está en index.html (#boot) */
export const isLight = (c: string) => { const [r, g, b] = hexToRgb(c); return r * 0.299 + g * 0.587 + b * 0.114 > 150; };

/** Foto del local: queda solo en esta PC (no viaja con los ajustes del comercio) */
const PHOTO_KEY = 'ventra_entry_photo';

export interface StoreBrand { name: string; logo: string; color: string; photo: string }

/** Cómo se presenta el comercio en las pantallas de entrada (queda en el equipo desde la última vez) */
export function storeBrand(): StoreBrand {
  const none = { name: '', logo: '', color: DEFAULT_COLOR, photo: '' };
  if (IS_DEMO_BUILD) return none;
  try {
    const color = localStorage.getItem(COLOR_KEY) || '';
    return {
      name: (localStorage.getItem('gd_store_name') || '').trim(),
      logo: localStorage.getItem('gd_store_logo') || '',
      color: isHex(color) ? color : DEFAULT_COLOR,
      photo: localStorage.getItem(PHOTO_KEY) || '',
    };
  } catch { return none; }
}

export function setEntryPhoto(data: string) {
  if (data) localStorage.setItem(PHOTO_KEY, data); else localStorage.removeItem(PHOTO_KEY);
}

/** La foto se achica a lo que ocupa el costado del ingreso (entra cómoda en el equipo) */
export async function fileToEntryPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error('El archivo no es una imagen')); img.src = url; });
    const k = Math.min(1, 1200 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * k)); canvas.height = Math.max(1, Math.round(img.height * k));
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    let out = canvas.toDataURL('image/jpeg', 0.8);
    if (out.length > 600_000) out = canvas.toDataURL('image/jpeg', 0.55);
    return out;
  } finally { URL.revokeObjectURL(url); }
}

/** "Buen día" / "Buenas tardes" / "Buenas noches" según la hora */
export function greeting(d = new Date()) {
  const h = d.getHours();
  return h >= 5 && h < 13 ? 'Buen día' : h >= 13 && h < 20 ? 'Buenas tardes' : 'Buenas noches';
}

/** La entrada (baja el toldo, se dibuja la V) se ve una sola vez por apertura. En la app de escritorio ya la hizo index.html (#boot). */
let played = typeof document !== 'undefined' && document.documentElement.classList.contains('escritorio');
export const entryPlayed = () => played;
export const markEntryPlayed = () => { played = true; };
