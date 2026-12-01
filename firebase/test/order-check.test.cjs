// Control de precios de los pedidos online (functions/order-check.js), con un catálogo falso en memoria.
//   node firebase/test/order-check.test.cjs
const assert = require("assert");
const { priceProblem } = require("../functions/order-check");

const fakeStore = (catalogItems, legacyDocs = null) => {
  const doc = (exists, data) => ({ exists, data: () => data });
  return {
    collection: (name) => ({
      doc: (id) => ({
        get: async () => {
          if (name === "catalog") {
            const i = Number(id.slice(1));
            return catalogItems && i < catalogItems.length ? doc(true, { items: catalogItems[i] }) : doc(false);
          }
          const d = legacyDocs && legacyDocs[id];
          return Object.assign(doc(!!d, d), { id });
        },
      }),
    }),
  };
};

const catalog = [[{ productId: "coca", price: 1500 }, { productId: "muzza", price: 9000 }], [{ productId: "napo", price: 12000 }]];
const ref = fakeStore(catalog);
const store = { catalogParts: 2 };

let ok = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); ok++; console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FALLA ${name}\n      ${e.message}`); }
};

(async () => {
  await t("precios iguales a lo publicado: sin problema", async () => {
    assert.strictEqual(await priceProblem(ref, store, { items: [{ productId: "coca", name: "Coca", price: 1500, qty: 2 }] }), null);
  });
  await t("más barato que lo publicado: se marca", async () => {
    const p = await priceProblem(ref, store, { items: [{ productId: "coca", name: "Coca", price: 1, qty: 10 }] });
    assert.ok(p && p.includes("Coca") && p.includes("$1 ") && p.includes("1.500"), p);
  });
  await t("con agregados (más caro que el producto): sin problema", async () => {
    assert.strictEqual(await priceProblem(ref, store, { items: [{ productId: "muzza", name: "Muzza + borde", price: 10500, qty: 1, extras: [{ name: "borde", price: 1500 }] }] }), null);
  });
  await t("mitad y mitad: la mitad de cada una, redondeado para arriba a $1.000", async () => {
    // 9.000 y 12.000 → 10.500 → 11.000
    assert.strictEqual(await priceProblem(ref, store, { items: [{ productId: "muzza", half: { productId: "napo" }, name: "Mitad", price: 11000, qty: 1 }] }), null);
    assert.ok(await priceProblem(ref, store, { items: [{ productId: "muzza", half: { productId: "napo" }, name: "Mitad", price: 10500, qty: 1 }] }));
    assert.strictEqual(await priceProblem(ref, store, { items: [{ productId: "muzza", half: { productId: "viejo" }, name: "Mitad", price: 1, qty: 1 }] }), null);
  });
  await t("producto que ya no está publicado: no se marca", async () => {
    assert.strictEqual(await priceProblem(ref, store, { items: [{ productId: "viejo", name: "Viejo", price: 1, qty: 1 }] }), null);
  });
  await t("diferencia de redondeo de $1 o menos: no se marca", async () => {
    assert.strictEqual(await priceProblem(ref, store, { items: [{ productId: "coca", name: "Coca", price: 1499.5, qty: 1 }] }), null);
  });
  await t("precio que no es número: se marca", async () => {
    assert.ok(await priceProblem(ref, store, { items: [{ productId: "coca", name: "Coca", price: "gratis", qty: 1 }] }));
  });
  await t("tienda vieja sin catálogo agrupado: compara con sus productos sueltos", async () => {
    const legacy = fakeStore(null, { coca: { price: 1500 } });
    assert.ok(await priceProblem(legacy, {}, { items: [{ productId: "coca", name: "Coca", price: 100, qty: 1 }] }));
    assert.strictEqual(await priceProblem(legacy, {}, { items: [{ productId: "coca", name: "Coca", price: 1500, qty: 1 }] }), null);
  });
  // Venta a comercios: bulto x12 a $36.000 ($3.000 la unidad), suelta $3.600, oferta $2.800 llevando 48
  const ws = fakeStore([[{ productId: "galle", price: 3600, pack: { size: 12, price: 36000 }, wholesale: { price: 2800, minQty: 48 } }]]);
  const wsStore = { catalogParts: 1, wholesale: { enabled: true } };
  await t("comercios: el bulto vale lo publicado del bulto; una suelta, el precio de la unidad", async () => {
    assert.strictEqual(await priceProblem(ws, wsStore, { items: [{ productId: "galle", name: "Galletitas", price: 36000, qty: 2, packSize: 12 }] }), null);
    assert.strictEqual(await priceProblem(ws, wsStore, { items: [{ productId: "galle", name: "Galletitas", price: 3600, qty: 3 }] }), null);
    assert.ok(await priceProblem(ws, wsStore, { items: [{ productId: "galle", name: "Galletitas", price: 3000, qty: 3 }] }), "la suelta no va a precio de bulto");
    assert.ok(await priceProblem(ws, wsStore, { items: [{ productId: "galle", name: "Galletitas", price: 3600, qty: 1, packSize: 12 }] }), "un bulto a precio de una unidad");
  });
  await t("comercios: la oferta por cantidad vale solo llegando al mínimo entre bultos y sueltas", async () => {
    assert.strictEqual(await priceProblem(ws, wsStore, { items: [
      { productId: "galle", name: "Galletitas", price: 33600, qty: 3, packSize: 12 },
      { productId: "galle", name: "Galletitas", price: 2800, qty: 12 },
    ] }), null);
    assert.ok(await priceProblem(ws, wsStore, { items: [{ productId: "galle", name: "Galletitas", price: 33600, qty: 3, packSize: 12 }] }), "36 unidades no llegan a 48");
  });
  // Cliente mayorista con link: lavandina $800 al público, $650 mayorista; detergente sin precio mayorista (10 % del cliente)
  const trade = fakeStore([[{ productId: "lav", price: 800 }, { productId: "det", price: 1100 }]], {
    TOKMAY: { clientId: "c1", priceList: "TRADE", tradeDiscount: 10, priceKey: "KEY1", active: true },
    TOKMIN: { clientId: "c2", priceList: "RETAIL", active: true },
    KEY1: { prices: { lav: 650 }, combos: { cmb: 1300 } },
  });
  const tStore = { catalogParts: 1, wholesale: { enabled: true } };
  await t("mayorista con link: su precio mayorista y su % no se marcan como más baratos", async () => {
    assert.strictEqual(await priceProblem(trade, tStore, { clientToken: "TOKMAY", items: [
      { productId: "lav", name: "Lavandina", price: 650, qty: 2 },
      { productId: "det", name: "Detergente", price: 990, qty: 1 },
    ] }), null);
  });
  await t("mayorista con link: más barato que su precio mayorista sí se marca", async () => {
    assert.ok(await priceProblem(trade, tStore, { clientToken: "TOKMAY", items: [{ productId: "lav", name: "Lavandina", price: 500, qty: 1 }] }));
  });
  await t("minorista o sin link: el precio mayorista se marca (no le corresponde)", async () => {
    assert.ok(await priceProblem(trade, tStore, { clientToken: "TOKMIN", items: [{ productId: "lav", name: "Lavandina", price: 650, qty: 1 }] }));
    assert.ok(await priceProblem(trade, tStore, { items: [{ productId: "lav", name: "Lavandina", price: 650, qty: 1 }] }));
    assert.ok(await priceProblem(trade, tStore, { clientToken: "NOEXISTE", items: [{ productId: "lav", name: "Lavandina", price: 650, qty: 1 }] }));
  });
  // Combos: lavandina + detergente a $1.500 (sueltos $1.900); mayorista a $1.300. Docena de empanadas a $9.000.
  const comboStore = { catalogParts: 1, wholesale: { enabled: true }, onlineCombos: [{ id: "cmb", name: "Limpieza", price: 1500, groups: [{ qty: 1, productIds: ["lav"] }, { qty: 1, productIds: ["det"] }] }] };
  const par = (lav, det) => [{ productId: "lav", name: "Lavandina", price: lav, qty: 2 }, { productId: "det", name: "Detergente", price: det, qty: 3 }];
  await t("combo de varios productos: el descuento de los combos que se arman no se marca", async () => {
    assert.strictEqual(await priceProblem(trade, comboStore, { discount: 800, items: par(800, 1100) }), null);
    assert.strictEqual(await priceProblem(trade, comboStore, { discount: 400, items: par(800, 1100) }), null, "menos descuento, nunca es problema");
  });
  await t("combo de varios productos: más descuento que el de los combos se marca", async () => {
    const p = await priceProblem(trade, comboStore, { discount: 1200, items: par(800, 1100) });
    assert.ok(p && /promos/.test(p) && p.includes("800"), p);
    assert.ok(await priceProblem(trade, { catalogParts: 1 }, { discount: 100, items: par(800, 1100) }), "sin combos publicados no hay descuento");
  });
  await t("combo mayorista: con su link vale el precio mayorista del combo; sin link, el de siempre", async () => {
    // Mayorista: lavandina 650 + detergente 990 = 1.640, combo 1.300 → 340 cada uno
    assert.strictEqual(await priceProblem(trade, comboStore, { clientToken: "TOKMAY", discount: 680, items: par(650, 990) }), null);
    assert.ok(await priceProblem(trade, comboStore, { clientToken: "TOKMAY", discount: 800, items: par(650, 990) }), "el ahorro minorista no le corresponde");
  });
  await t("combo de un grupo (docena de cualquier gusto) y el bulto que no cuenta", async () => {
    const emp = fakeStore([[{ productId: "e1", price: 900 }, { productId: "e2", price: 1000, pack: { size: 12, price: 10000 } }]]);
    const st = { catalogParts: 1, onlinePromos: [{ id: "doc", name: "Docena", qty: 12, price: 9000, productIds: ["e1", "e2"] }] };
    const items = [{ productId: "e1", name: "Carne", price: 900, qty: 6 }, { productId: "e2", name: "Pollo", price: 1000, qty: 6 }];
    assert.strictEqual(await priceProblem(emp, st, { discount: 2400, items }), null);
    assert.ok(await priceProblem(emp, st, { discount: 2500, items }));
    assert.ok(await priceProblem(emp, Object.assign({ wholesale: { enabled: true } }, st), { discount: 1000, items: [{ productId: "e2", name: "Pollo", price: 10000, qty: 1, packSize: 12 }] }), "el bulto no arma combos");
  });
  // Descuentos propios del cliente (ya resueltos por producto): 10% en lavandina
  const own = fakeStore([[{ productId: "lav", price: 800, pack: { size: 12, price: 9000 } }, { productId: "det", price: 1100 }]], {
    TOKDESC: { clientId: "c3", priceList: "RETAIL", discounts: { lav: 10 }, active: true },
    TOKMAYDESC: { clientId: "c4", priceList: "TRADE", tradeDiscount: 0, priceKey: "KEY2", discounts: { lav: 10 }, active: true },
    KEY2: { prices: { lav: 650 } },
  });
  await t("descuento propio (minorista): 10% en lavandina no se marca; en el detergente sí", async () => {
    assert.strictEqual(await priceProblem(own, tStore, { clientToken: "TOKDESC", items: [{ productId: "lav", name: "Lavandina", price: 720, qty: 2 }] }), null);
    assert.strictEqual(await priceProblem(own, tStore, { clientToken: "TOKDESC", items: [{ productId: "lav", name: "Lavandina", price: 8100, qty: 1, packSize: 12 }] }), null, "el bulto con el 10%");
    assert.ok(await priceProblem(own, tStore, { clientToken: "TOKDESC", items: [{ productId: "det", name: "Detergente", price: 990, qty: 1 }] }), "el detergente no tiene descuento");
    assert.ok(await priceProblem(own, tStore, { clientToken: "TOKDESC", items: [{ productId: "lav", name: "Lavandina", price: 600, qty: 1 }] }), "más que el 10% se marca");
    assert.ok(await priceProblem(own, tStore, { items: [{ productId: "lav", name: "Lavandina", price: 720, qty: 1 }] }), "sin su link no le toca");
  });
  await t("descuento propio sobre el precio mayorista: 650 menos 10% = 585", async () => {
    assert.strictEqual(await priceProblem(own, tStore, { clientToken: "TOKMAYDESC", items: [{ productId: "lav", name: "Lavandina", price: 585, qty: 1 }] }), null);
    assert.ok(await priceProblem(own, tStore, { clientToken: "TOKMAYDESC", items: [{ productId: "lav", name: "Lavandina", price: 500, qty: 1 }] }));
  });
  await t("pedido sin renglones válidos: sin problema", async () => {
    assert.strictEqual(await priceProblem(ref, store, { items: [] }), null);
    assert.strictEqual(await priceProblem(ref, store, {}), null);
  });
  console.log(`\n${ok} bien, ${bad} con falla`);
  process.exit(bad ? 1 : 0);
})();
