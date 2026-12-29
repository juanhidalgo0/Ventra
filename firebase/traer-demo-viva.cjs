// Antes de publicar la web (hosting:web), baja a web/demo/ la demo del navegador que está en vivo
// en ventra.store/demo/. Así publicar la web desde firebase/web no borra la demo (pasó el 12/12).
// Se corre solo como "predeploy" del sitio web en firebase.json. Para probar: node traer-demo-viva.cjs
// La demo nueva se sigue publicando con scripts/publicar-demo-navegador.cjs (rama demo-navegador).
const path = require("path"), fs = require("fs");
const { GoogleAuth } = require(path.join(__dirname, "functions/node_modules/google-auth-library"));
const API = "https://firebasehosting.googleapis.com/v1beta1", SITE = "sites/ventra-9cba5", P = "ventra-9cba5";
const DEST = path.join(__dirname, "web", "demo");

(async () => {
  const token = (await (await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"], projectId: P }).getClient()).getAccessToken()).token;
  const rq = async (u) => {
    const r = await fetch(`${API}/${u}`, { headers: { Authorization: `Bearer ${token}`, "x-goog-user-project": P } });
    const j = await r.json(); if (!r.ok) throw new Error(u + " " + JSON.stringify(j).slice(0, 300)); return j;
  };
  const live = (await rq(`${SITE}/channels/live`)).release.version.name;
  const rutas = []; let pt = "";
  do {
    const p = await rq(`${live}/files?pageSize=1000&status=ACTIVE${pt ? "&pageToken=" + pt : ""}`);
    for (const f of p.files || []) if (f.path.startsWith("/demo/")) rutas.push(f.path);
    pt = p.nextPageToken;
  } while (pt);

  if (!rutas.length) {
    // Sin demo en vivo no hay qué conservar. Si quedó una copia local de antes, se publica esa.
    const hay = fs.existsSync(path.join(DEST, "index.html"));
    console.warn(`[demo] No hay demo en vivo en ventra.store/demo/. ${hay ? "Se publica la copia local de web/demo/." : "Volver a subirla con scripts/publicar-demo-navegador.cjs después de publicar."}`);
    return;
  }

  // Bajar a una carpeta aparte y recién al final reemplazar web/demo, así un corte a mitad no deja la demo rota.
  const tmp = DEST + ".bajando";
  fs.rmSync(tmp, { recursive: true, force: true });
  const v = Date.now(); let i = 0;
  const bajar = async (r) => {
    for (let intento = 1; ; intento++) {
      const res = await fetch(`https://ventra.store${r}?v=${v}`, { redirect: "manual" });
      if (res.ok) {
        const f = path.join(tmp, r.slice("/demo/".length));
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
        return;
      }
      if (intento >= 3) throw new Error(`${r} respondió ${res.status}`);
    }
  };
  const cola = [...rutas];
  await Promise.all(Array.from({ length: 12 }, async () => { while (cola.length) { await bajar(cola.shift()); i++; } }));
  fs.rmSync(DEST, { recursive: true, force: true });
  fs.renameSync(tmp, DEST);
  console.log(`[demo] ${i} archivos de la demo en vivo copiados a web/demo/ (se publican igual que estaban).`);
})().catch((e) => {
  console.error("[demo] No se pudo traer la demo en vivo:", e.message);
  console.error("[demo] Se corta la publicación para no borrar ventra.store/demo/.");
  process.exit(1);
});
