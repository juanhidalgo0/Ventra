/**
 * La fecha de navidad para la app, igual que public/navidad.js (mismas claves de prueba:
 * ?navidad=1, ?navidad_fecha=12-24-21, ventraNavidad.apagar()). null fuera de temporada o apagado.
 * Se calcula al dibujar: no hay relojes ni nada corriendo en la caja.
 */
const ss = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ls = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const enTemporada = (d: Date) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);

export function navidadHoy(): Date | null {
  if (ss('navidad_forzar') === '0' || ls('navidad_off') === '1') return null;
  const d = new Date();
  const f = ss('navidad_fecha');
  if (f) { const p = f.split('-'); return new Date(d.getFullYear(), +p[0] - 1, +p[1], +p[2] || 12, d.getMinutes()); }
  if (ss('navidad_forzar') === '1' && !enTemporada(d)) return new Date(d.getFullYear(), 11, 13, d.getHours(), d.getMinutes());
  return enTemporada(d) ? d : null;
}

/** El textito del carrito vacío ("Faltan 23 días para Navidad"), o null fuera de temporada */
export function textoNavidadCorto(): string | null {
  const d = navidadHoy();
  if (!d) return null;
  const m = d.getMonth(), dia = d.getDate();
  const f = Math.round((new Date(d.getFullYear(), 11, 25).getTime() - new Date(d.getFullYear(), m, dia).getTime()) / 864e5);
  if (m === 11 && f > 1) return `🎄 Faltan ${f} días para Navidad`;
  if (m === 11 && f === 1) return '🎄 ¡Hoy es Nochebuena!';
  if (m === 11 && f === 0) return '🎅 ¡Feliz Navidad!';
  if (m === 11 && dia === 31) return '🥂 ¡Último día del año!';
  if (m === 11) return '✨ Felices fiestas';
  return `🎉 ¡Feliz ${d.getFullYear()}!`;
}
