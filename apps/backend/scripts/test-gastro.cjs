// Salón y comandas de punta a punta por HTTP, con una base de prueba: reenvíos, cuentas divididas, doble cobro,
// anulaciones, juntar mesas y la cola de impresión.   npm run build && npm run test:gastro
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-gastro-'));
fs.copyFileSync(path.join(root, 'prisma', 'dev.db'), path.join(dir, 'test.db'));
const url = `file:${path.join(dir, 'test.db').replace(/\\/g, '/')}`;
const PORT = String(3700 + Math.floor(Math.random() * 90));
const base = `http://127.0.0.1:${PORT}/api`;
let log = '';
const child = spawn(process.execPath, [path.join(root, 'dist', 'main.js')], {
  cwd: dir, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, PORT, DATABASE_URL: url, VENTRA_SUBSCRIPTION_EXEMPT: 'true', VENTRA_FUNCTIONS_URL: 'http://127.0.0.1:9', FIREBASE_CREDENTIALS_JSON: 'x', FIREBASE_SERVICE_ACCOUNT_PATH: path.join(dir, 'no-existe.json'), DISABLE_TUNNEL: 'true', DEMO_MODE: '' },
});
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
let ok = 0, bad = 0, n = 0;
const check = (name, cond, extra) => { if (cond) { ok++; console.log(`ok    ${name}`); } else { bad++; console.log(`FALLA ${name} ${extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)}`); } };
const id = () => `prueba-${Date.now()}-${++n}`;

(async () => {
  let up = false;
  for (let i = 0; i < 90 && !up; i++) { up = await fetch(`${base}/sync-progress`).then((r) => r.ok).catch(() => false); if (!up) await new Promise((r) => setTimeout(r, 1000)); }
  if (!up) throw new Error('El backend no arrancó:\n' + log.slice(-3000));
  process.env.DATABASE_URL = url;
  const { PrismaClient } = require(path.join(root, 'node_modules', '@prisma', 'client'));
  const bcrypt = require(path.join(root, 'node_modules', 'bcrypt'));
  const prisma = new PrismaClient();
  const hash = await bcrypt.hash('246810', 4);
  const token = {};
  for (const [u, role, workRole] of [['P.ADMIN', 'ADMIN', null], ['P.CAJA', 'CASHIER', null], ['P.MOZO', 'CASHIER', 'MOZO'], ['P.COCINA', 'CASHIER', 'COCINA']]) {
    await prisma.user.upsert({ where: { username: u }, update: {}, create: { username: u, fullName: u, role, workRole, passwordHash: hash } });
    token[u] = (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: '246810' }) }).then((r) => r.json())).accessToken;
  }
  const call = (u, method, p, body) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token[u]}` }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  const comida = await prisma.category.create({ data: { name: 'Prueba comidas' } });
  const bar = await prisma.category.create({ data: { name: 'Prueba tragos' } });
  const gaseosa = await prisma.category.create({ data: { name: 'Prueba gaseosas' } });
  const prod = (name, salePrice, categoryId, more = {}) => prisma.product.create({ data: { name, barcode: id(), salePrice, costPrice: 100, stock: 50, categoryId, ...more } });
  const mila = await prod('Prueba milanesa', 10000, comida.id);
  const trago = await prod('Prueba trago', 5000, bar.id);
  const coca = await prod('Prueba coca', 3000, gaseosa.id);
  const piz1 = await prod('Pizza prueba muzza', 12000, comida.id);
  const piz2 = await prod('Pizza prueba napo', 15500, comida.id);
  const carne = await prod('Prueba carne kg', 0, comida.id, { stock: 10 });
  const guiso = await prod('Prueba guiso', 8000, comida.id, { isKit: true });
  await prisma.productKitItem.create({ data: { parentProductId: guiso.id, childProductId: carne.id, quantity: 0.25 } });

  const cfg = { areas: [{ id: 'a1', name: 'Salón', tables: [1, 2, 3].map((x) => ({ id: `mesa-prueba-${x}`, name: String(x) })) }], stations: [{ id: 'cocina', name: 'Cocina' }, { id: 'barra', name: 'Barra' }], categoryStation: { [bar.id]: 'barra', [gaseosa.id]: 'none' }, coverPrice: 1000, tipPct: 10, counterComanda: true, voidPin: 'mozo', extraGroups: [{ id: 'g1', name: 'Extras', min: 0, max: 2, categories: ['Prueba comidas'], productIds: [], options: [{ id: 'q', name: 'Queso', price: 1500 }] }] };
  check('el cajero no cambia la configuración', (await call('P.CAJA', 'PUT', '/gastro/config', cfg)).status === 403);
  check('el dueño sí', (await call('P.ADMIN', 'PUT', '/gastro/config', cfg)).status === 200);

  const oid = id();
  const o1 = await call('P.MOZO', 'POST', '/gastro/orders', { id: oid, type: 'MESA', tableId: 'mesa-prueba-1', guests: 2 });
  check('el mozo abre la mesa', o1.status === 201 && o1.body.label === 'Mesa 1', o1);
  check('cobra 2 cubiertos', o1.body.total === 2000, o1.body.total);
  const dup = await call('P.CAJA', 'POST', '/gastro/orders', { id: id(), type: 'MESA', tableId: 'mesa-prueba-1' });
  check('otro que abre la misma mesa entra a la misma cuenta', dup.body.id === oid);

  const items = [{ id: id(), productId: mila.id, quantity: 2, note: 'sin sal', extras: ['g1:q'] }, { id: id(), productId: trago.id, quantity: 1 }, { id: id(), productId: coca.id, quantity: 1 }, { id: id(), productId: piz1.id, halfId: piz2.id, quantity: 1 }];
  const s1 = await call('P.MOZO', 'POST', `/gastro/orders/${oid}/send`, { items });
  check('manda a preparar: una comanda en cocina y una en barra', s1.status === 201 && s1.body.tickets === 2, s1);
  check('precios del servidor (extra y mitad y mitad)', s1.body.order.total === 2000 + 23000 + 5000 + 3000 + 14000, s1.body.order?.total);
  const s2 = await call('P.MOZO', 'POST', `/gastro/orders/${oid}/send`, { items });
  check('reenviar lo mismo no duplica nada', s2.body.tickets === 0 && s2.body.order.total === s1.body.order.total, s2.body);
  const more = { id: id(), productId: mila.id, quantity: 1 };
  const s3 = await call('P.MOZO', 'POST', `/gastro/orders/${oid}/send`, { items: [...items, more] });
  check('reenvío con un plato agregado: la cocina recibe solo lo agregado', s3.body.tickets === 1, s3.body.tickets);
  const [r1, r2] = await Promise.all([1, 2].map(() => call('P.MOZO', 'POST', `/gastro/orders/${oid}/send`, { items: [{ id: 'doble-toque-0001', productId: mila.id, quantity: 1 }] })));
  const twice = await prisma.diningItem.count({ where: { id: 'doble-toque-0001' } });
  check('doble toque a la vez: entra una sola vez', twice === 1 && [r1, r2].some((r) => r.status === 201), [r1.status, r2.status]);

  const k = (await call('P.COCINA', 'GET', '/gastro/kitchen?station=cocina')).body.active.filter((t) => t.orderId === oid);
  check('la comanda lleva la aclaración y el extra, y no la gaseosa', k.some((t) => t.lines.some((l) => l.note === 'sin sal' && l.extras.includes('Queso'))) && !JSON.stringify(k).includes('coca'), k);
  check('el que cocina no puede tomar pedidos', (await call('P.COCINA', 'POST', `/gastro/orders/${oid}/send`, { items: [{ id: id(), productId: mila.id, quantity: 1 }] })).status === 403);

  // Impresión
  const since = new Date(Date.now() - 60_000).toISOString();
  const q1 = (await call('P.CAJA', 'GET', `/gastro/print-queue?stations=cocina&since=${since}`)).body;
  check('la cola tiene las de cocina y no las de barra', q1.length >= 3 && q1.every((t) => t.station === 'cocina'), q1.length);
  const t0 = q1[0];
  const claims = await Promise.all([call('P.CAJA', 'POST', `/gastro/kitchen/${t0.id}/claim`, { client: 'a' }), call('P.CAJA', 'POST', `/gastro/kitchen/${t0.id}/claim`, { client: 'b' })]);
  check('dos PCs a la vez: la imprime una sola', claims.filter((c) => c.body.ok).length === 1, claims);
  await call('P.CAJA', 'POST', `/gastro/kitchen/${t0.id}/printed`, { ok: false, error: 'la impresora no tiene papel' });
  check('si falla, se ve el aviso', (await call('P.CAJA', 'GET', '/gastro/state')).body.printFailing === 1);
  await call('P.CAJA', 'POST', `/gastro/kitchen/${t0.id}/reprint`);
  const q2 = (await call('P.CAJA', 'GET', `/gastro/print-queue?stations=cocina&since=${since}`)).body.find((t) => t.id === t0.id);
  check('reintentar la devuelve a la cola, sin decir reimpresión', q2 && q2.copies === 0, q2);
  await call('P.CAJA', 'POST', `/gastro/kitchen/${t0.id}/printed`, { ok: true });
  check('impresa: sale de la cola', !(await call('P.CAJA', 'GET', `/gastro/print-queue?stations=cocina&since=${since}`)).body.some((t) => t.id === t0.id));
  await call('P.CAJA', 'POST', `/gastro/kitchen/${t0.id}/reprint`);
  check('volver a imprimirla: dice reimpresión', (await call('P.CAJA', 'GET', `/gastro/print-queue?stations=cocina&since=${since}`)).body.find((t) => t.id === t0.id)?.copies === 1);

  // Anular
  const itemId = more.id;
  check('el mozo no anula sin la clave', (await call('P.MOZO', 'POST', `/gastro/orders/${oid}/items/${itemId}/void`, { reason: 'x' })).status === 403);
  check('ni con una clave cualquiera', (await call('P.MOZO', 'POST', `/gastro/orders/${oid}/items/${itemId}/void`, { reason: 'x', password: 'no-es' })).status === 403);
  const v = await call('P.MOZO', 'POST', `/gastro/orders/${oid}/items/${itemId}/void`, { reason: 'Vino mal', password: '246810' });
  check('con la del encargado sí, y baja el total', v.status === 201 && v.body.total === s3.body.order.total, v.body.total);
  check('la cocina recibe el aviso de anulado', (await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active.some((t) => t.kind === 'ANULA' && t.orderId === oid));
  check('queda en el listado del dueño', (await call('P.ADMIN', 'GET', '/gastro/voids')).body.some((x) => x.reason === 'Vino mal'));
  const part = await call('P.CAJA', 'POST', `/gastro/orders/${oid}/items/${items[0].id}/void`, { reason: 'x', quantity: 1 });
  check('anular 1 de 2 deja el otro', part.body.items.find((i) => i.id === items[0].id).quantity === 1, part.body);

  // Cobro
  await prisma.cashRegisterSession.updateMany({ where: { status: 'OPEN' }, data: { status: 'CLOSED' } });
  const ses = await call('P.CAJA', 'POST', '/cash/open', { openingAmount: 0, initialAmount: 0, terminalId: 'prueba', terminalName: 'prueba', clientId: 'prueba' });
  const sessionId = ses.body.id || ses.body.session?.id;
  check('abre la caja', !!sessionId, ses);
  const open = (await call('P.CAJA', 'GET', `/gastro/orders/${oid}`)).body;
  const left = open.items.filter((i) => !i.voidedAt && i.quantity > i.paidQty);
  const pay = (list, extra = {}, who = 'P.CAJA') => {
    const total = list.reduce((t, x) => t + x.qty * x.i.unitPrice, 0);
    return call(who, 'POST', '/sales', { clientSaleId: id(), sessionId, payments: [{ method: 'CASH', amount: total }], items: list.flatMap((x) => (x.i.half ? [{ productId: x.i.half.a, quantity: x.qty / 2, price: x.i.half.pa, discount: 0 }, { productId: x.i.half.b, quantity: x.qty / 2, price: x.i.half.pb, discount: 0 }] : [{ productId: x.i.productId, quantity: x.qty, price: x.i.unitPrice, discount: 0, productName: x.i.name }])), dining: { orderId: oid, items: list.map((x) => ({ id: x.i.id, qty: x.qty })) }, ...extra });
  };
  const all = left.map((i) => ({ i, qty: i.quantity - i.paidQty }));
  check('el mozo no puede cobrar', (await pay(all, {}, 'P.MOZO')).status === 403);
  const one = all.filter((x) => x.i.productId === coca.id);
  const p1 = await pay(one);
  check('paga una parte', p1.status === 201 && p1.body.total === 3000, p1.body);
  const mid = (await call('P.CAJA', 'GET', `/gastro/orders/${oid}`)).body;
  check('queda el resto abierto', mid.status === 'OPEN' && mid.total === open.total - 3000, mid.total);
  const again = await pay(one);
  check('no deja cobrar lo mismo dos veces', again.status === 409, again);
  const p2 = await pay(all.filter((x) => x.i.productId !== coca.id));
  check('paga lo demás', p2.status === 201, p2.body);
  const end = (await call('P.CAJA', 'GET', `/gastro/orders/${oid}`)).body;
  check('la mesa se cierra', end.status === 'CLOSED' && end.total === 0, [end.status, end.total]);
  check('total cobrado = total de la mesa', end.paidTotal === open.total, [end.paidTotal, open.total]);
  check('descuenta el stock', (await prisma.product.findUnique({ where: { id: coca.id } })).stock === 49);
  check('a una mesa cobrada no se le suma nada', (await call('P.MOZO', 'POST', `/gastro/orders/${oid}/send`, { items: [{ id: id(), productId: mila.id, quantity: 1 }] })).status === 400);

  // Mover y juntar
  const a = (await call('P.MOZO', 'POST', '/gastro/orders', { id: id(), type: 'MESA', tableId: 'mesa-prueba-1' })).body;
  const b = (await call('P.MOZO', 'POST', '/gastro/orders', { id: id(), type: 'MESA', tableId: 'mesa-prueba-2' })).body;
  await call('P.MOZO', 'POST', `/gastro/orders/${a.id}/send`, { items: [{ id: id(), productId: mila.id, quantity: 1 }] });
  await call('P.MOZO', 'POST', `/gastro/orders/${b.id}/send`, { items: [{ id: id(), productId: trago.id, quantity: 1 }] });
  check('no deja mudarse a una mesa ocupada', (await call('P.MOZO', 'PATCH', `/gastro/orders/${a.id}`, { tableId: 'mesa-prueba-2' })).status === 400);
  const mv = await call('P.MOZO', 'PATCH', `/gastro/orders/${a.id}`, { tableId: 'mesa-prueba-3' });
  check('se muda a una libre y la comanda cambia de mesa', mv.body.label === 'Mesa 3' && (await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active.filter((t) => t.orderId === a.id).every((t) => t.title === 'Mesa 3'));
  const mg = await call('P.MOZO', 'POST', `/gastro/orders/${a.id}/merge`, { intoId: b.id });
  check('juntar suma las dos cuentas', mg.body.total === 15000, mg.body.total);
  const late = await call('P.MOZO', 'POST', `/gastro/orders/${a.id}/send`, { items: [{ id: id(), productId: coca.id, quantity: 1 }] });
  check('lo que se manda a la mesa vieja cae en la junta', late.body.order.id === b.id && late.body.order.total === 18000, late.body);
  await call('P.MOZO', 'PATCH', `/gastro/orders/${b.id}`, { billAt: true, printBill: true });
  check('la cuenta que pide el mozo va a la impresora de la caja', (await call('P.CAJA', 'GET', `/gastro/print-queue?stations=cuenta&since=${since}`)).body.some((t) => t.kind === 'CUENTA' && t.orderId === b.id));
  check('y no aparece en la cocina', !(await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active.some((t) => t.station === 'cuenta'));
  check('cancelar todo', (await call('P.ADMIN', 'POST', `/gastro/orders/${b.id}/cancel`, { reason: 'x' })).status === 201 && !(await call('P.CAJA', 'GET', '/gastro/state')).body.orders.some((o) => o.id === b.id));

  // Dos equipos sin verse abren la misma mesa
  await prisma.diningOrder.createMany({ data: [1, 2].map((x) => ({ id: `partida-${x}-prueba`, type: 'MESA', tableId: 'mesa-prueba-1', label: 'Mesa 1', createdAt: new Date(Date.now() - 60_000 * (3 - x)) })) });
  await prisma.diningItem.createMany({ data: [1, 2].map((x) => ({ id: `it-partida-${x}`, orderId: `partida-${x}-prueba`, productId: mila.id, name: 'x', quantity: 1, unitPrice: 100 })) });
  const st = (await call('P.CAJA', 'GET', '/gastro/state')).body.orders.filter((o) => o.tableId === 'mesa-prueba-1');
  const st2 = (await call('P.CAJA', 'GET', '/gastro/state')).body.orders.filter((o) => o.tableId === 'mesa-prueba-1');
  check('dos cuentas de la misma mesa se juntan solas', st2.length === 1 && st2[0].total === 200, [st.length, st2]);

  // Mostrador y recetas
  const sale = await call('P.CAJA', 'POST', '/sales', { clientSaleId: id(), sessionId, payments: [{ method: 'CASH', amount: 8000 }], items: [{ productId: guiso.id, quantity: 1, price: 8000, discount: 0 }], comanda: { title: 'PARA LLEVAR', lines: [{ productId: guiso.id, name: 'Guiso', quantity: 1, note: 'sin picante' }] } });
  check('venta de mostrador', sale.status === 201, sale.body);
  check('manda la comanda a la cocina', (await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active.some((t) => t.saleId === sale.body.id && t.lines[0].note === 'sin picante'));
  const meat = (await prisma.product.findUnique({ where: { id: carne.id } })).stock;
  check('el plato descuenta 0,25 kg del insumo', Math.abs(meat - 9.75) < 0.001, meat);

  // Pedido desde la mesa con el QR (tienda online)
  const qr = { ref: 'QrPrueba0001abcdEFGH', table: 'Mesa 3', customerName: 'Ana', note: 'somos dos', items: [
    { productId: mila.id, name: 'Prueba milanesa', qty: 1, price: 1, extras: [{ id: 'g1:q', name: 'Queso', price: 0 }, { name: 'Papas aparte', price: 2000 }], note: 'jugosa' },
    { productId: piz1.id, name: 'Pizza', qty: 1, price: 1, half: { productId: piz2.id } },
  ] };
  const qra = await call('P.MOZO', 'POST', '/gastro/qr-order', qr);
  check('QR: entra a la mesa libre y la abre', qra.status === 201 && qra.body.order?.label === 'Mesa 3' && qra.body.tickets === 1, qra.body);
  check('QR: precios del salón, no los del celular (extra cargado + el que no está, y la mitad)', qra.body.order?.total === 10000 + 1500 + 2000 + 14000, qra.body.order?.total);
  const qrb = await call('P.CAJA', 'POST', '/gastro/qr-order', qr);
  check('QR: aceptarlo dos veces no lo duplica', qrb.status === 201 && qrb.body.tickets === 0 && qrb.body.order?.total === qra.body.order?.total, qrb.body);
  check('QR: la comanda dice quién lo pidió', (await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active.some((t) => t.orderId === qra.body.order?.id && /Pedido por QR de Ana/.test(t.notes || '') && t.lines.some((l) => l.note === 'jugosa')));
  const busy1 = (await call('P.CAJA', 'GET', '/gastro/state')).body.orders.find((o) => o.tableId === 'mesa-prueba-1');
  const qrc = await call('P.MOZO', 'POST', '/gastro/qr-order', { ref: 'QrPrueba0002abcdEFGH', table: '1', customerName: 'Beto', items: [{ productId: mila.id, name: 'x', qty: 2, extras: [{ name: 'queso', price: 0 }] }] });
  check('QR: a una mesa ocupada se suma a su cuenta (extra viejo por nombre)', qrc.body.order?.id === busy1.id && qrc.body.order?.total === busy1.total + 2 * 11500, [qrc.status, qrc.body.order?.total, busy1.total]);
  check('QR: una mesa que no existe no se inventa', (await call('P.MOZO', 'POST', '/gastro/qr-order', { ...qr, ref: 'QrPrueba0003abcdEFGH', table: 'Mesa 9' })).status === 400);
  await prisma.product.update({ where: { id: trago.id }, data: { isActive: false } });
  const qrd = await call('P.MOZO', 'POST', '/gastro/qr-order', { ref: 'QrPrueba0004abcdEFGH', table: 'Mesa 2', customerName: 'C', items: [{ productId: trago.id, name: 'Prueba trago', qty: 1 }] });
  check('QR: con algo fuera de la carta avisa y no deja la mesa ocupada', qrd.status === 400 && /Prueba trago/.test(qrd.body.message) && !(await call('P.CAJA', 'GET', '/gastro/state')).body.orders.some((o) => o.tableId === 'mesa-prueba-2'), qrd.body);
  check('QR: el que cocina no lo acepta', (await call('P.COCINA', 'POST', '/gastro/qr-order', { ...qr, ref: 'QrPrueba0005abcdEFGH' })).status === 403);
  // Directo a la cocina (opción del dueño)
  const auto = (ref, table, qty = 1) => call('P.CAJA', 'POST', '/gastro/qr-order', { ref, table, auto: true, customerName: 'D', items: [{ productId: mila.id, name: 'Prueba milanesa', qty }] });
  check('QR solo: con "a mano" no entra solo', (await auto('QrAuto00001abcdEFGH', 'Mesa 3')).status === 409);
  check('QR solo: el dueño elige "si la mesa está abierta"', (await call('P.ADMIN', 'PUT', '/gastro/config', { qrAuto: 'open' })).body?.qrAuto === 'open');
  const qre = await auto('QrAuto00002abcdEFGH', 'Mesa 2');
  check('QR solo: con la mesa libre no entra solo ni la abre', qre.status === 409 && !(await call('P.CAJA', 'GET', '/gastro/state')).body.orders.some((o) => o.tableId === 'mesa-prueba-2'), qre.body);
  const qrf = await auto('QrAuto00003abcdEFGH', 'Mesa 3');
  check('QR solo: con la mesa abierta entra y sale la comanda', qrf.status === 201 && qrf.body.tickets === 1 && qrf.body.order?.id === qra.body.order?.id, qrf.body);
  check('QR solo: un pedido de más de 20 cosas no entra solo', (await auto('QrAuto00004abcdEFGH', 'Mesa 3', 21)).status === 409);
  await call('P.ADMIN', 'PUT', '/gastro/config', { qrAuto: 'always' });
  const qrg = await auto('QrAuto00005abcdEFGH', 'Mesa 2');
  check('QR solo: con "siempre" abre la mesa libre', qrg.status === 201 && qrg.body.order?.label === 'Mesa 2' && qrg.body.tickets === 1, qrg.body);
  check('QR solo: el cocinero no lo hace entrar solo', (await call('P.COCINA', 'POST', '/gastro/qr-order', { ref: 'QrAuto00006abcdEFGH', table: 'Mesa 3', auto: true, items: [{ productId: mila.id, qty: 1 }] })).status === 403);
  check('QR solo: un valor raro queda en "a mano"', (await call('P.ADMIN', 'PUT', '/gastro/config', { qrAuto: 'cualquiera' })).body?.qrAuto === 'manual');

  // Tandas: el principal espera hasta que el mozo lo marcha
  const m3 = qra.body.order.id;
  const vermut = await prod('Prueba vermut', 4000, bar.id);
  const anulas = async () => (await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active.filter((t) => t.kind === 'ANULA').length;
  const t1 = await call('P.MOZO', 'POST', `/gastro/orders/${m3}/send`, { items: [
    { id: id(), productId: piz1.id, quantity: 1, course: 1 },
    { id: id(), productId: vermut.id, quantity: 1 },
    { id: 'tanda-principal-0001', productId: mila.id, quantity: 2, course: 2, hold: true, note: 'a punto' },
  ] });
  const kNow = (await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active;
  const first = kNow.find((t) => t.orderId === m3 && t.lines.some((l) => l.name === 'Pizza prueba muzza'));
  check('tandas: sale la entrada y avisa lo que viene después', t1.status === 201 && t1.body.tickets === 2 && /DESPUÉS.*2 Prueba milanesa \(Principal\)/.test(first?.notes || ''), [t1.body.tickets, first?.notes]);
  check('tandas: el aviso de lo que viene no sale en la barra', kNow.some((t) => t.orderId === m3 && t.station === 'barra') && !kNow.some((t) => t.orderId === m3 && t.station === 'barra' && /DESPUÉS/.test(t.notes || '')));
  check('tandas: el principal no llega a la cocina todavía', !kNow.some((t) => t.orderId === m3 && t.lines.some((l) => l.note === 'a punto')));
  check('tandas: queda en la cuenta, en espera', t1.body.order.items.some((i) => i.id === 'tanda-principal-0001' && i.held && i.course === 2));
  const f1 = await call('P.MOZO', 'POST', `/gastro/orders/${m3}/fire`, { course: 2 });
  const fired = (await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active.find((t) => t.orderId === m3 && /MARCHA PRINCIPAL/.test(t.subtitle || ''));
  check('tandas: al marcharlo sale la comanda del principal', f1.status === 201 && f1.body.tickets === 1 && fired?.lines[0]?.note === 'a punto' && fired.lines[0].quantity === 2, [f1.body, fired]);
  check('tandas: marcharlo dos veces no lo repite', (await call('P.MOZO', 'POST', `/gastro/orders/${m3}/fire`, { course: 2 })).body.tickets === 0);
  check('tandas: la cocina no marcha', (await call('P.COCINA', 'POST', `/gastro/orders/${m3}/fire`, {})).status === 403);
  const before = await anulas();
  await call('P.MOZO', 'POST', `/gastro/orders/${m3}/send`, { items: [{ id: 'tanda-postre-00001', productId: mila.id, quantity: 1, course: 3, hold: true }] });
  const vh = await call('P.ADMIN', 'POST', `/gastro/orders/${m3}/items/tanda-postre-00001/void`, { reason: 'No quiso' });
  check('tandas: anular algo que esperaba no manda aviso a la cocina', vh.status === 201 && (await anulas()) === before, [vh.status, before]);

  // Agotados
  const so = await call('P.COCINA', 'POST', '/gastro/sold-out', { productId: coca.id });
  check('agotar: la cocina puede', so.status === 201 && so.body.soldOut.includes(coca.id), so.body);
  check('agotar: el salón lo ve', (await call('P.MOZO', 'GET', '/gastro/state')).body.soldOut.includes(coca.id));
  const sx = await call('P.MOZO', 'POST', `/gastro/orders/${m3}/send`, { items: [{ id: id(), productId: coca.id, quantity: 1 }] });
  check('agotar: no se puede mandar', sx.status === 400 && /agotó/.test(sx.body.message), sx.body);
  check('agotar: tampoco entra por el QR', (await call('P.CAJA', 'POST', '/gastro/qr-order', { ref: 'QrAgotado01abcdEFGH', table: 'Mesa 3', items: [{ productId: coca.id, name: 'Prueba coca', qty: 1 }] })).status === 400);
  await call('P.MOZO', 'POST', '/gastro/sold-out', { productId: coca.id, on: false });
  check('agotar: al volver a tenerlo se puede mandar', (await call('P.MOZO', 'POST', `/gastro/orders/${m3}/send`, { items: [{ id: id(), productId: coca.id, quantity: 1 }] })).status === 201);
  await call('P.MOZO', 'POST', '/gastro/sold-out', { productId: piz2.id });
  check('agotar: habilitar todo', (await call('P.ADMIN', 'POST', '/gastro/sold-out/clear')).body.soldOut.length === 0);

  // Reservas
  await call('P.ADMIN', 'PUT', '/gastro/config', { areas: [{ id: 'a1', name: 'Salón', tables: [1, 2, 3, 4].map((x) => ({ id: `mesa-prueba-${x}`, name: String(x) })) }] });
  const day = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const res = { id: 'reserva-prueba-0001', name: 'Pérez', phone: '221 555-1234', guests: 4, date: day, time: 21 * 60, tableId: 'mesa-prueba-4', notes: 'cumpleaños' };
  const rs1 = await call("P.MOZO", "POST", "/gastro/reservations", res);
  await call('P.MOZO', 'POST', '/gastro/reservations', { ...res, guests: 5 });
  const today = (await call('P.MOZO', 'GET', `/gastro/reservations?date=${day}`)).body;
  check('reservas: se guarda y guardarla dos veces no la duplica', rs1.status === 201 && today.filter((x) => x.id === res.id).length === 1 && today.find((x) => x.id === res.id).guests === 5, today);
  check('reservas: el salón ve las de hoy', (await call('P.MOZO', 'GET', '/gastro/state')).body.reservations.some((x) => x.id === res.id && x.tableId === 'mesa-prueba-4'));
  check('reservas: la cocina no reserva', (await call('P.COCINA', 'POST', '/gastro/reservations', { ...res, id: 'reserva-prueba-0002' })).status === 403);
  check('reservas: sin nombre no', (await call('P.MOZO', 'POST', '/gastro/reservations', { ...res, id: 'reserva-prueba-0003', name: ' ' })).status === 400);
  const seat = await call('P.MOZO', 'POST', `/gastro/reservations/${res.id}/seat`, {});
  check('reservas: llegaron y se abre su mesa', seat.status === 201 && seat.body.label === 'Mesa 4' && seat.body.guests === 5 && seat.body.clientName === 'Pérez', seat.body);
  check('reservas: sentarlos dos veces no abre otra', (await call('P.MOZO', 'POST', `/gastro/reservations/${res.id}/seat`, {})).body.id === seat.body.id);
  await call('P.MOZO', 'POST', '/gastro/reservations', { ...res, id: 'reserva-prueba-0004', name: 'Gómez', tableId: 'mesa-prueba-4' });
  check('reservas: a una mesa ocupada no los sienta', (await call('P.MOZO', 'POST', '/gastro/reservations/reserva-prueba-0004/seat', {})).status === 400);
  const ns = await call('P.MOZO', 'POST', '/gastro/reservations/reserva-prueba-0004/status', { status: 'NOSHOW' });
  check('reservas: no vinieron', ns.status === 201 && ns.body.status === 'NOSHOW' && !(await call('P.MOZO', 'GET', '/gastro/state')).body.reservations.some((x) => x.id === 'reserva-prueba-0004'));

  // Informe
  check('informe: solo el dueño', (await call('P.CAJA', 'GET', '/gastro/report')).status === 403);
  const rep = await call('P.ADMIN', 'GET', `/gastro/report?from=${day}&to=${day}`);
  const g = rep.body.dishes?.find((d) => d.productId === guiso.id);
  check('informe: el costo del plato sale de la receta', rep.status === 200 && g?.unitCost === 25 && g.profit === 8000 - 25, [rep.status, g]);
  check('informe: lo que vendió cada mozo', rep.body.staff?.some((s) => s.name === 'P.MOZO' && s.sold > 0 && s.tables > 0), rep.body.staff);
  check('informe: cada plato con su clase', rep.body.dishes.every((d) => ['ESTRELLA', 'CABALLITO', 'JOYA', 'REVISAR', 'SIN_COSTO'].includes(d.kind)));
  check('informe: fechas al revés no', (await call('P.ADMIN', 'GET', `/gastro/report?from=${day}&to=2020-01-01`)).status === 400);

  // Opciones obligatorias: el servidor no deja mandar un plato sin elegirlas
  const cfgNow = (await call('P.ADMIN', 'GET', '/gastro/config')).body;
  const putP = await call('P.ADMIN', 'PUT', '/gastro/config', { ...cfgNow, extraGroups: [...cfgNow.extraGroups, { id: 'punto', name: 'Punto de la carne', min: 1, max: 1, categories: [], productIds: [mila.id], options: [{ id: 'jugoso', name: 'Jugoso', price: 0 }, { id: 'cocido', name: 'Bien cocido', price: 0 }] }] });
  const mo0 = id();
  const mo = (await call('P.MOZO', 'POST', '/gastro/orders', { id: mo0, type: 'MESA', tableId: 'mesa-prueba-1', guests: 2 })).body.id;
  const sinPunto = await call('P.MOZO', 'POST', `/gastro/orders/${mo}/send`, { items: [{ id: id(), productId: mila.id, quantity: 1 }] });
  check('obligatorio: se guarda el grupo', putP.status === 200 && putP.body.extraGroups.some((g) => g.id === 'punto'), [putP.status, putP.body.message]);
  check('obligatorio: sin elegir el punto no sale', sinPunto.status === 400 && /Punto de la carne/.test(sinPunto.body.message), sinPunto.body);
  const conPunto = await call('P.MOZO', 'POST', `/gastro/orders/${mo}/send`, { items: [{ id: id(), productId: mila.id, quantity: 1, extras: ['punto:jugoso'] }] });
  check('obligatorio: eligiéndolo sale con la opción en la comanda', conPunto.status === 201 && conPunto.body.order.items.some((i) => i.productId === mila.id && i.extras.some((e) => e.name === 'Jugoso')), conPunto.body);
  check('carta: se guardan los alérgenos válidos', (await call('P.ADMIN', 'PUT', '/gastro/config', { allergens: { [mila.id]: ['SIN_TACC', 'INVENTADO'] } })).body.allergens[mila.id].join() === 'SIN_TACC');

  // Propinas y cierre del mozo
  const tipId = 'propina-prueba-0001';
  const tip = await call('P.CAJA', 'POST', '/gastro/tips', { id: tipId, orderId: mo, amount: 2000, method: 'TARJETA' });
  await call('P.CAJA', 'POST', '/gastro/tips', { id: tipId, orderId: mo, amount: 2000, method: 'TARJETA' });
  await call('P.CAJA', 'POST', '/gastro/tips', { id: 'propina-prueba-0002', orderId: mo, amount: 500, method: 'EFECTIVO' });
  check('propina: queda a nombre del mozo de la mesa', tip.status === 201 && tip.body.waiter === 'P.MOZO', tip.body);
  check('propina: sin monto no', (await call('P.CAJA', 'POST', '/gastro/tips', { id: 'propina-prueba-0003', amount: 0 })).status === 400);
  check('propina: la cocina no', (await call('P.COCINA', 'POST', '/gastro/tips', { id: 'propina-prueba-0004', amount: 100 })).status === 403);
  const sh = await call('P.ADMIN', 'GET', '/gastro/shift');
  const me = sh.body.rows?.find((r) => r.name === 'P.MOZO');
  check('cierre: propinas sin duplicar y lo que le debe el local', me && me.tipsTotal === 2500 && me.tipsOwed === 2000 && me.tips.EFECTIVO === 500, me);
  const mine = await call('P.MOZO', 'GET', '/gastro/shift');
  check('cierre: el mozo ve solo lo suyo', mine.body.rows.length === 1 && mine.body.rows[0].name === 'P.MOZO', mine.body.rows?.map((r) => r.name));
  check('propina: se puede borrar', (await call('P.CAJA', 'POST', '/gastro/tips/propina-prueba-0002/delete')).status === 201 && (await call('P.ADMIN', 'GET', '/gastro/shift')).body.rows.find((r) => r.name === 'P.MOZO').tipsTotal === 2000);

  // Agotado solo por falta de ingredientes
  check('ingredientes: apagado no marca nada', Object.keys((await call('P.MOZO', 'GET', '/gastro/state')).body.short || {}).length === 0);
  await call('P.ADMIN', 'PUT', '/gastro/config', { autoSoldOut: true });
  check('ingredientes: con stock alcanza', !(await call('P.MOZO', 'GET', '/gastro/state')).body.short[guiso.id]);
  await prisma.product.update({ where: { id: carne.id }, data: { stock: 0.1, minStock: 2 } });
  await call('P.ADMIN', 'PUT', '/gastro/config', { autoSoldOut: true }); // guardar borra lo calculado
  const stI = (await call("P.MOZO", "GET", "/gastro/state")).body;
  check('ingredientes: sin carne el guiso sale agotado y la carne en reponer', stI.short[guiso.id] === "Falta Prueba carne kg" && stI.restock.some((r) => r.id === carne.id), [stI.short, stI.restock]);
  check('traducir: solo el dueño', (await call('P.CAJA', 'POST', '/gastro/translate', { ids: [mila.id] })).status === 403);

  // Modo simple: la caja elige el mozo de cada mesa; el mozo no marca lo listo
  const areasW = (await call('P.ADMIN', 'GET', '/gastro/config')).body.areas;
  areasW[0].tables.push({ id: 'mesa-mozo-1', name: '21' }, { id: 'mesa-mozo-2', name: '22' });
  const cw = await call('P.ADMIN', 'PUT', '/gastro/config', { areas: areasW, waiters: ['Juan', ' juan ', 'Ana', ''], kitchenScreen: true, passScreen: false });
  check('mozos: lista sin repetidos ni vacíos', cw.status === 200 && cw.body.waiters.join() === 'Juan,Ana' && cw.body.kitchenScreen === true && cw.body.passScreen === false, cw.body.waiters);
  const stW = (await call('P.CAJA', 'GET', '/gastro/state')).body;
  check('mozos: el salón trae la lista más los usuarios mozo', stW.waiters.includes('Juan') && stW.waiters.includes('P.MOZO'), stW.waiters);
  const wo = await call('P.CAJA', 'POST', '/gastro/orders', { id: id(), type: 'MESA', tableId: 'mesa-mozo-1', guests: 2, waiter: 'juan' });
  check('mozos: la caja abre la mesa a nombre de Juan', wo.status === 201 && wo.body.userName === 'Juan', wo.body);
  await call('P.CAJA', 'POST', `/gastro/orders/${wo.body.id}/send`, { items: [{ id: id(), productId: mila.id, quantity: 1, extras: ['punto:jugoso'] }] });
  check('mozos: uno que no está en la lista no', (await call('P.CAJA', 'POST', '/gastro/orders', { id: id(), type: 'MESA', tableId: 'mesa-mozo-2', waiter: 'Pedro' })).status === 400);
  const mw = await call('P.MOZO', 'POST', '/gastro/orders', { id: id(), type: 'MESA', tableId: 'mesa-mozo-2', waiter: 'Ana' });
  check('mozos: un mozo siempre se anota a sí mismo', mw.status === 201 && mw.body.userName === 'P.MOZO', mw.body.userName);
  check('mozos: el mozo no cambia el de otra mesa', (await call('P.MOZO', 'PATCH', `/gastro/orders/${wo.body.id}`, { waiter: 'Ana' })).status === 403);
  const chW = await call('P.CAJA', 'PATCH', `/gastro/orders/${wo.body.id}`, { waiter: 'Ana' });
  check('mozos: la caja cambia el mozo de la mesa', chW.status === 200 && chW.body.userName === 'Ana', chW.body.userName);
  const shW = (await call('P.ADMIN', 'GET', '/gastro/shift')).body.rows;
  check('cierre: lo que cargó la caja cuenta para el mozo de la mesa', shW.some((r) => r.name === 'Ana' && r.tables === 1 && r.sold > 0), shW.map((r) => [r.name, r.tables, r.sold]));
  const kt = (await call('P.COCINA', 'GET', '/gastro/kitchen')).body.active[0];
  check('cocina: el mozo no marca listo', kt && (await call('P.MOZO', 'POST', `/gastro/kitchen/${kt.id}/status`, { status: 'LISTO' })).status === 403);
  check('cocina: la cocina sí', kt && (await call('P.COCINA', 'POST', `/gastro/kitchen/${kt.id}/status`, { status: 'LISTO' })).status === 201);
  await prisma.$disconnect();
})().catch((e) => { bad++; console.error(e); }).finally(() => {
  child.kill();
  if (bad) console.log(log.slice(-2500));
  console.log(`\n${ok} bien, ${bad} mal`);
  setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* */ } process.exit(bad ? 1 : 0); }, 800);
});
