// Firestore de mentira, en memoria, para probar cloud-route.js (y el ruteo del anfitrión) sin la nube.
// Alcanza lo que usa cloud-route.js: doc get/set(merge), colección entera, where(==), limit,
// count(), getAll, batch y transacciones (de a una, como si Firestore las reintentara).
function createFakeDb() {
  const data = new Map(); // "colección/id" -> objeto
  class Inc { constructor(n) { this.n = n; } }
  const admin = { firestore: { FieldValue: { serverTimestamp: () => ({ __serverTs: true }), increment: (n) => new Inc(n) } } };

  function applySet(path, val, merge) {
    const prev = data.get(path) || {};
    const out = merge ? { ...prev } : {};
    for (const [k, v] of Object.entries(val)) {
      if (v && v.__serverTs) out[k] = Date.now();
      else if (v instanceof Inc) out[k] = (Number(prev[k]) || 0) + v.n;
      else out[k] = v;
    }
    data.set(path, out);
  }
  function snap(path) {
    const d = data.get(path);
    const [col, id] = path.split('/');
    return { id, exists: !!d, data: () => (d ? { ...d } : undefined), ref: docRef(col, id) };
  }
  function docRef(col, id) {
    const path = `${col}/${id}`;
    return { id, path, _isDoc: true, get: async () => snap(path), set: async (v, o) => applySet(path, v, o && o.merge), update: async (v) => applySet(path, v, true) };
  }
  function query(col, filters = [], lim = Infinity) {
    const docs = () => [...data.keys()].filter((k) => k.startsWith(col + '/')).sort().map(snap)
      .filter((s) => filters.every(([f, , v]) => s.data()[f] === v)).slice(0, lim);
    return {
      _isQuery: true,
      where: (f, op, v) => query(col, [...filters, [f, op, v]], lim),
      limit: (n) => query(col, filters, n),
      get: async () => { const d = docs(); return { docs: d, empty: !d.length, size: d.length }; },
      count: () => ({ get: async () => ({ data: () => ({ count: docs().length }) }) }),
    };
  }
  let lock = Promise.resolve();
  const db = {
    collection: (col) => Object.assign(query(col), { doc: (id) => docRef(col, id || Math.random().toString(36).slice(2)) }),
    getAll: async (...refs) => refs.map((r) => snap(r.path)),
    batch: () => { const ops = []; return { set: (r, v, o) => ops.push(() => applySet(r.path, v, o && o.merge)), commit: async () => ops.forEach((f) => f()) }; },
    runTransaction: (fn) => {
      const run = lock.then(async () => {
        const ops = [];
        const tx = {
          get: async (r) => (r._isDoc ? snap(r.path) : r.get()),
          set: (r, v, o) => ops.push(() => applySet(r.path, v, o && o.merge)),
          update: (r, v) => ops.push(() => applySet(r.path, v, true)),
        };
        const out = await fn(tx);
        ops.forEach((f) => f());
        return out;
      });
      lock = run.catch(() => {});
      return run;
    },
    _data: data,
    _set: (path, val) => applySet(path, val, true),
    _get: (path) => data.get(path),
  };
  return { db, admin };
}

module.exports = { createFakeDb };
