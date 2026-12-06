// Copias de la base que sobran en las cajas web: cada arqueo y Cierre Z deja una copia entera en el
// disco compartido, y acá los datos ya están en Neon. Se dejan las últimas de cada tipo. Las que hizo
// o subió el comercio a mano (manual, uploaded) no se tocan. Solo corre en la nube, nunca en las PCs.
const fs = require('fs');
const path = require('path');

const KEEP = { automatic: 2, preupdate: 1, safety: 2 };
const MIN_AGE_MS = 60 * 60 * 1000; // se está escribiendo o recién se hizo
const SAFETY_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000; // permite volver atrás una unión o una recuperación
const NAME_RE = /^backup_(automatic|preupdate|safety)_\d{8}_\d{6}\.db$/;

/** Borra las copias de más de una carpeta `backups`. Devuelve { files, bytes }. */
function trimBackups(dir, now = Date.now()) {
  const out = { files: 0, bytes: 0 };
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  for (const type of Object.keys(KEEP)) {
    // El nombre lleva la fecha: ordenar por nombre es ordenar por fecha
    const list = names.filter((n) => (n.match(NAME_RE) || [])[1] === type).sort().reverse();
    for (const n of list.slice(KEEP[type])) {
      try {
        const st = fs.lstatSync(path.join(dir, n));
        if (!st.isFile() || now - st.mtimeMs < (type === 'safety' ? SAFETY_MIN_AGE_MS : MIN_AGE_MS)) continue;
        fs.unlinkSync(path.join(dir, n));
        out.files++; out.bytes += st.size;
      } catch { /* ya no está o no se puede: se reintenta en la próxima pasada */ }
    }
  }
  return out;
}

module.exports = { trimBackups };
