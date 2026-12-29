// La grilla del perfil (functions/social/grilla.js) y las portadas de la libreta.
//   node firebase/test/social-grilla.test.cjs
const assert = require("assert");
const g = require("../functions/social/grilla");
const designs = require("../functions/social/designs");
const social = require("../functions/social");

// Familias
assert.strictEqual(g.familyOfPost({ rubro: "kiosco", design: { style: "rubro" } }), "afiche");
assert.strictEqual(g.familyOfPost({ design: { style: "libreta", cover: "numero" } }), "libreta");
assert.strictEqual(g.familyOfPost({ design: { style: "libreta", cover: "celular" } }), "verde");
assert.strictEqual(g.familyOfPost({ type: "reel" }), "verde");
assert.strictEqual(g.familyOfPost({ type: "image" }), "otro");

// La regla: distinta de la anterior y de la de 3 atrás; "otro" no cuenta
assert.ok(g.breaks(["libreta", "libreta"], 1));
assert.ok(g.breaks(["libreta", "verde", "afiche", "libreta"], 3));
assert.ok(!g.breaks(["libreta", "verde", "libreta"], 2));
assert.ok(!g.breaks(["otro", "otro"], 1));

// Acomoda: la pared de libretas de diciembre + cola. Dos libretas nuevas y un afiche
const t0 = Date.UTC(2026, 11, 1);
const H = 3600e3, D = 24 * H;
const existing = ["libreta", "otro", "libreta", "afiche"].map((family, i) => ({ id: `e${i}`, family, at: t0 + i * D }));
const pieces = [
  { key: "a", family: "libreta", when: t0 + 4 * D },
  { key: "b", family: "libreta", when: t0 + 5 * D },
  { key: "c", family: "afiche", when: t0 + 6 * D },
];
let r = g.arrange(existing, pieces);
const order = [...r.when.entries()].sort((x, y) => x[1] - y[1]).map(([k]) => k);
// a en el 4: anterior afiche, 3 atrás "otro" → bien. b no puede ir en el 5 (después de libreta)
assert.deepStrictEqual(order, ["a", "c", "b"]);
assert.strictEqual(r.broken.size, 0);
// Sin forma de cumplir: dos afiches nuevos detrás de un afiche → el que repite queda marcado
r = g.arrange([{ id: "x", family: "afiche", at: t0 }], [{ key: "p", family: "afiche", when: t0 + D }, { key: "q", family: "afiche", when: t0 + 2 * D }]);
assert.ok(r.broken.size >= 1);
// Lo que ya estaba programado y repite no culpa a una nueva de otra familia
r = g.arrange([{ id: "x", family: "libreta", at: t0 }, { id: "y", family: "libreta", at: t0 + D }], [{ key: "v", family: "verde", when: t0 + 2 * D }]);
assert.strictEqual(r.broken.size, 0);

// Portadas: cleanDesign valida lo que pide cada una
const base = (extra) => ({ kind: "carousel", kicker: "CONSEJO", slides: [{ role: "portada", title: "¿Cuánto te *deben*?", sub: "" }, { role: "paso", title: "Uno" }, { role: "paso", title: "Dos" }, { role: "cierre", title: "Comentá", keyword: "FIADO" }], ...extra });
assert.strictEqual(social.cleanDesign(base({ cover: "numero", coverText: "$25.850" })).cover, "numero");
assert.strictEqual(social.cleanDesign(base({ cover: "numero", coverText: "" })).cover, "titulo");
assert.strictEqual(social.cleanDesign(base({ cover: "celular", coverText: "" })).cover, "titulo", "celular sin foco");
assert.strictEqual(social.cleanDesign(base({ cover: "inventada" })).cover, "titulo");
const cel = base({ cover: "celular" }); cel.slides[0].foco = "cel-inicio-entero";
assert.strictEqual(social.cleanDesign(cel).cover, "celular");
assert.strictEqual(designs.familyOf(social.cleanDesign(cel)), "verde");
// Ninguna portada lleva la lista de pasos ni deja "undefined"
for (const cover of designs.COVERS) {
  const d = social.cleanDesign(base({ cover, coverText: cover === "tachado" ? "Cuaderno|Calculadora" : "$9.900" }));
  const html = designs.carouselHtml(d, new Map())[0].replace(/base64,[^"]+/g, "");
  assert.ok(!/undefined|NaN/.test(html), cover);
  assert.ok(!html.includes('class="indice"'), `${cover} sin índice`);
}
assert.ok(social.PLAN_SCHEMA.properties.posts.items.required.includes("cover"));
console.log("grilla y portadas: ok");
