// "El cuarto perfecto": la combinación más pedida del último mes.   node firebase/test/top-combo.test.cjs   (no toca la nube)
const assert = require("assert");
const { pickCombo, refresh } = require("../functions/top-combo");
let ok = 0, bad = 0;
const t = async (n, f) => { try { await f(); ok++; console.log("ok    " + n); } catch (e) { bad++; console.log("FALLA " + n + "\n" + e.stack); } };
const names = new Map(["a", "b", "c", "d", "e"].map((x) => [x, x.toUpperCase()])), opt = { productId: "q", size: 3, names };
const o = (ids, x = {}) => ({ status: "PENDING", items: [{ productId: "q", qty: 1, extras: ids.map((id) => ({ id: "gustos:" + id })) }], ...x });
const rep = (n, f) => Array.from({ length: n }, f);
(async () => {
  await t("con menos de 5 pedidos no dice nada", () => assert.equal(pickCombo(rep(4, () => o(["a", "b", "c"])), opt), null));
  await t("gana la combinación más repetida, sin importar el orden", () => {
    const r = pickCombo([o(["a", "b", "c"]), o(["c", "b", "a"]), o(["b", "a", "c"]), o(["d", "e", "a"]), o(["d", "e", "a"])], opt);
    assert.deepEqual([r.ids, r.orders, r.total, r.kind], [["a", "b", "c"], 3, 5, "combo"]);
  });
  await t("sin repeticiones, los gustos más elegidos", () => {
    const r = pickCombo([o(["a", "b", "c"]), o(["a", "b", "d"]), o(["a", "d", "e"]), o(["a", "d"]), o(["a"])], opt);
    assert.deepEqual([r.ids, r.kind], [["a", "d", "b"], "gustos"]);
  });
  await t("no cuentan cancelados, otros potes ni gustos que ya no están", () => {
    const otros = [...rep(9, () => o(["d", "e", "a"], { status: "CANCELLED" })), ...rep(9, () => ({ items: [{ productId: "kilo", extras: [{ id: "gustos:e" }] }] })), ...rep(9, () => o(["zz"]))];
    assert.deepEqual(pickCombo([...otros, ...rep(5, () => o(["a", "b", "c"]))], opt).total, 5);
  });
  await t("un pedido repetido adentro vale uno", () => {
    const uno = o([]); uno.items = rep(50, () => o(["d", "e", "a"]).items[0]);
    assert.deepEqual(pickCombo([uno, ...rep(4, () => o(["a", "b", "c"]))], opt).ids, ["a", "b", "c"]);
  });
  await t("pedidos con datos raros no lo rompen", () => assert.equal(pickCombo([null, {}, { items: "x" }, { items: [null, { productId: "q", extras: [null, {}] }] }], opt), null));
  const cfg = { skin: "heladeria", heladeria: { combo: { productId: "q" } }, extraGroups: [{ id: "gustos", maxBy: { q: 3 }, options: [...names].map(([id, name]) => ({ id, name })) }] };
  const ref = (docs) => { const r = { saved: null, desde: null, update: async (x) => { r.saved = x; }, collection: () => ({ where: (f, op, v) => { r.desde = v; return { select: () => ({ get: async () => ({ docs: docs.map((d) => ({ data: () => d })) }) }) }; } }) }; return r; };
  const NOW = Date.parse("2026-12-17T15:00:00Z");
  await t("guarda el resultado mirando 30 días", async () => {
    const r = ref(rep(5, () => o(["a", "b", "c"]))); await refresh(r, cfg, NOW);
    assert.equal(r.desde.toISOString(), "2026-11-17T15:00:00.000Z"); assert.deepEqual(r.saved.topCombo.names, ["A", "B", "C"]); assert.equal(r.saved.topCombo.atMs, NOW);
  });
  await t("no recalcula antes de 6 horas ni en otras tiendas", async () => {
    const r = ref([]); assert.equal(await refresh(r, { ...cfg, topCombo: { atMs: NOW - 3600e3 } }, NOW), null); assert.equal(await refresh(r, { skin: "horno" }, NOW), null); assert.equal(r.saved, null);
  });
  console.log(`\n${ok} bien, ${bad} con falla`); process.exit(bad ? 1 : 0);
})();
