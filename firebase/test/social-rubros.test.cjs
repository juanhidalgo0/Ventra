// Afiches por rubro (functions/social/rubros.js): rotación, textos y tamaño de las imágenes.
//   node firebase/test/social-rubros.test.cjs
const assert = require("assert");
const rubros = require("../functions/social/rubros");
const designs = require("../functions/social/designs");
const social = require("../functions/social");

// Rotación: un año de 3 por semana
let history = [];
for (let w = 0; w < 52; w++) {
  const ids = rubros.pick(history, 3).map((x) => x.id);
  assert.strictEqual(new Set(ids).size, 3);
  assert.ok(!ids.some((id) => history.slice(0, 3).includes(id)), "no repite los de la semana anterior");
  history = [...ids, ...history];
  if (w === 9) for (const x of rubros.ready()) if (!history.includes(x.id)) console.log("  a las 10 semanas falta", x.id);
}
const n = Object.fromEntries(rubros.RUBROS.map((x) => [x.id, history.filter((h) => h === x.id).length]));
console.log(n);
assert.ok(rubros.ready().every((x) => n[x.id] > 0), "salen todos");
assert.strictEqual(n.restaurante, 0, "lo que no está publicado no sale");
assert.ok(n.kiosco > n.carniceria, "el peso cuenta");
assert.deepStrictEqual(rubros.pick([], 0), []);

// Lo que devuelve la IA
const d = social.cleanDesign({ kind: "rubro", rubroId: "canchas", slides: [{ role: "portada", title: "¿Hay *a las diez*?", sub: "x" }] });
assert.strictEqual(d.rubro, "canchas");
assert.strictEqual(d.slides[1].keyword, "CANCHA");
assert.strictEqual(social.cleanDesign({ kind: "rubro", rubroId: "restaurante", slides: [] }), null);
assert.strictEqual(social.cleanDesign({ kind: "rubro", rubroId: "nada", slides: [] }), null);
assert.strictEqual(social.cleanDesign({ kind: "rubro", rubroId: "kiosco", slides: [] }).slides[0].title, rubros.byId.get("kiosco").title);
const html = designs.carouselHtml(d, new Map());
assert.strictEqual(html.length, 1);
assert.ok(html[0].includes("CANCHA") && designs.rubroStoryHtml(d).includes("Respondé"));
for (const x of rubros.RUBROS) assert.ok(!/undefined|NaN/.test(designs.carouselHtml({ style: "rubro", rubro: x.id, slides: [{}] }, new Map())[0].replace(/base64,[^"]+/g, "")), x.id);
for (const x of rubros.RUBROS) assert.ok(designs.plainText(x.title).length <= 45 && x.key.length <= 10, x.id);

// Plan entero con IA, base, dibujo y Storage falsos: 3 afiches + 3 historias
(async () => {
  const Module = require("module"), orig = Module._load;
  const ids = rubros.pick([], 3).map((x) => x.id);
  const out = { resumen: "ok", posts: [...ids, ids[0]].map((id, i) => ({ kind: "rubro", rubroId: id, day: new Date(Date.now() - 3 * 36e5 + (i % 3 + 2) * 864e5).toISOString().slice(0, 10), hour: 19, slides: [{ role: "portada", title: "Hola", sub: "chau" }], caption: "c", threadsText: "t", why: "w" })) };
  Module._load = function (name, ...a) {
    if (name === "@anthropic-ai/sdk") return class { constructor() { this.beta = { messages: { create: async () => ({ usage: {}, content: [{ type: "text", text: JSON.stringify(out) }] }) } }; } };
    return orig.call(this, name, ...a);
  };
  const saved = [];
  let k = 0;
  const q = { orderBy: () => q, limit: () => q, where: () => q, get: async () => ({ docs: saved.filter((s) => s.publishAt).map((s) => ({ data: () => s })), empty: !saved.length }) };
  const db = { collection: (c) => ({ ...q, doc: (id) => ({ id: id || `d${++k}`, get: async () => ({ data: () => (id === "instagram" ? { autopilot: { enabled: true } } : {}) }), set: async (v) => { saved.push({ c, ...v }); } }) }) };
  const sizes = [];
  const r = await social.planWeek(db, { apiKey: "sk-ant-x", bucket: { name: "b", file: () => ({ save: async () => {} }) }, render: async (h, o) => { sizes.push(o.height); return Buffer.from("x"); } });
  const posts = saved.filter((s) => s.c === "ventra_ig_posts");
  assert.strictEqual(posts.filter((p) => p.type === "image").length, 3, "un afiche por rubro, sin repetir");
  assert.strictEqual(posts.filter((p) => p.type === "story" && p.storyOf).length, 3);
  const diarias = posts.filter((p) => p.daily);
  const diasHist = posts.filter((p) => p.type === "story").map((p) => new Date(p.publishAt.toMillis() - 3 * 36e5).toISOString().slice(0, 10));
  assert.strictEqual(new Set(diasHist).size, 7, "historia los 7 días");
  assert.strictEqual(new Set(posts.filter((p) => p.type === "story").map((p) => p.rubro)).size, 3 + diarias.length, "cada historia de un rubro distinto");
  assert.ok(posts.every((p) => p.rubro));
  // Tres afiches en días seguidos repiten familia en la grilla: sale uno solo, los otros esperan al dueño
  const afichesFeed = posts.filter((p) => p.type === "image");
  assert.strictEqual(afichesFeed.filter((p) => p.status === "approved").length, 1);
  assert.ok(afichesFeed.filter((p) => p.status === "draft").every((p) => p.gridBreak && p.family === "afiche"));
  assert.ok(posts.filter((p) => p.daily).every((p) => p.status === "approved"));
  assert.deepStrictEqual(sizes.slice(0, 6), [1350, 1920, 1350, 1920, 1350, 1920]);
  assert.strictEqual(r.created, 6 + diarias.length);
  assert.ok(posts.filter((p) => p.type === "story").every((p) => p.crossPending && p.networks.facebook.status === "pending" && !p.networks.threads));

  // Facebook: la historia va a photo_stories y la foto de siempre a photos publicada
  const calls = [];
  global.fetch = async (u, o) => { calls.push([new URL(u).pathname.split("/").pop(), JSON.parse(o.body)]); return { ok: true, json: async () => ({ id: "f1", post_id: "p1" }) }; };
  const media = [{ kind: "image", url: "https://x/1.jpg" }];
  assert.strictEqual(await social.publishFacebook({ pageId: "1", token: "t" }, { type: "story", media }), "p1");
  assert.deepStrictEqual(calls.map((c) => c[0]), ["photos", "photo_stories"]);
  assert.strictEqual(calls[0][1].published, false);
  assert.strictEqual(calls[1][1].photo_id, "f1");
  calls.length = 0;
  await social.publishFacebook({ pageId: "1", token: "t" }, { type: "image", caption: "c", media });
  assert.deepStrictEqual(calls.map((c) => c[0]), ["photos"]);
  console.log("OK");
})().catch((e) => { console.error(e); process.exit(1); });
