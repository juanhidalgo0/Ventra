// Página que ve el dueño al volver de conectar Instagram o Facebook (ventraIgConnect / ventraFbConnect).
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function page(title, inner) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · Ventra</title>
<style>body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f7f5;color:#13231b;display:grid;place-items:center;min-height:100vh;padding:24px;box-sizing:border-box}
main{background:#fff;border-radius:18px;box-shadow:0 8px 30px rgba(0,0,0,.08);padding:28px 24px;max-width:420px;width:100%;text-align:center}
h1{font-size:21px;margin:8px 0 10px}p{color:#4a5a52;line-height:1.5;margin:0 0 14px}.big{font-size:40px}
a.btn{display:block;background:#16a34a;color:#fff;text-decoration:none;font-weight:600;border-radius:12px;padding:13px 14px;margin:8px 0}a.btn.alt{background:#eef5f0;color:#13231b}</style>
</head><body><main>${inner}</main></body></html>`;
}

/** Resultado de connectCallback → HTML */
function result(chLabel, r) {
  if (r && r.choose) {
    return page(`Elegí tu página`, `<div class="big">📘</div><h1>¿Qué página conectamos?</h1><p>Tenés varias páginas de ${esc(chLabel)}. Tocá la de tu comercio.</p>${r.choose.map((p) => `<a class="btn alt" href="?state=${encodeURIComponent(r.state)}&pick=${encodeURIComponent(p.id)}">${esc(p.name)}</a>`).join("")}`);
  }
  const who = r && r.username ? (chLabel === "Instagram" ? `@${r.username}` : r.username) : `tu cuenta de ${chLabel}`;
  return page("Listo", `<div class="big">✅</div><h1>¡Listo! Conectamos ${esc(who)}</h1><p>Ya podés cerrar esta ventana y volver a Ventra: los mensajes van a aparecer en <b>Mensajes</b>.</p>`);
}

const failure = (chLabel, err) => page("No se pudo conectar", `<div class="big">⚠️</div><h1>No se pudo conectar ${esc(chLabel)}</h1><p>${esc(err && err.status && err.status < 500 ? err.message : "Algo falló de nuestro lado. Probá de nuevo en un rato.")}</p>`);

module.exports = { page, result, failure };
