// In-memory stand-in for the artifact `db` capability, matching the parts of
// its API the store uses: doc/collection refs, set, update (deep merge),
// delete and onSnapshot. Used by the Node store tests and the browser check.
export function createFakeDb() {
  const docs = new Map();
  const listeners = new Set();
  const ctl = { failNext: null, failListen: null, refuse: null, writes: [], batches: [] };
  const meta = { fromCache: false, hasPendingWrites: false };
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const depth = (p) => p.split('/').length;

  const snapDoc = (path) => {
    const d = docs.get(path);
    return { id: path.split('/').pop(), exists: d !== undefined, data: () => (d === undefined ? undefined : clone(d)), metadata: meta };
  };
  const snapCol = (path) => {
    const list = [...docs.keys()]
      .filter((k) => k.startsWith(path + '/') && depth(k) === depth(path) + 1)
      .sort().map(snapDoc);
    return { docs: list, size: list.length, empty: !list.length, metadata: meta, docChanges: () => [] };
  };
  const notify = () => {
    for (const l of listeners) queueMicrotask(() => l.cb(l.kind === 'doc' ? snapDoc(l.path) : snapCol(l.path)));
  };
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const merge = (a, b) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(a[k]) ? merge(a[k], v) : v;
    return out;
  };
  const guard = (op, path) => {
    ctl.writes.push([op, path]);
    if (ctl.failNext) { const e = ctl.failNext; ctl.failNext = null; throw e; }
    if (ctl.refuse?.test(path)) throw { code: 'invalid_argument', message: 'rules refuse this' };
  };
  const listen = (kind, path, cb, error) => {
    if (ctl.failListen) { const e = ctl.failListen; queueMicrotask(() => error?.(e)); return () => {}; }
    if (ctl.refuse?.test(path)) { queueMicrotask(() => error?.({ code: 'invalid_argument', message: 'rules refuse this' })); return () => {}; }
    const l = { kind, path, cb };
    listeners.add(l);
    queueMicrotask(() => cb(kind === 'doc' ? snapDoc(path) : snapCol(path)));
    return () => listeners.delete(l);
  };
  const docRef = (path) => ({
    id: path.split('/').pop(),
    path,
    async get() { return snapDoc(path); },
    async set(data) { guard('set', path); docs.set(path, clone(data)); notify(); },
    async update(data) {
      guard('update', path);
      if (!docs.has(path)) throw { code: 'invalid_argument', message: 'document does not exist' };
      docs.set(path, merge(docs.get(path), clone(data)));
      notify();
    },
    async merge(data) {
      guard('merge', path);
      docs.set(path, docs.has(path) ? merge(docs.get(path), clone(data)) : clone(data));
      notify();
    },
    async delete() { guard('delete', path); docs.delete(path); notify(); },
    onSnapshot(cb, error) { return listen('doc', path, cb, error); },
  });
  const db = {
    // All or nothing, like a Firestore batch. now() stands in for the server's clock.
    async batch(writes) {
      for (const w of writes) guard('batch', w.path);
      ctl.batches.push(clone(writes));
      for (const w of writes) docs.set(w.path, w.merge && docs.has(w.path) ? merge(docs.get(w.path), clone(w.data)) : clone(w.data));
      notify();
    },
    now: () => 'server-time',
    doc: docRef,
    collection: (path) => ({ path, doc: (id) => docRef(`${path}/${id}`), onSnapshot: (cb, error) => listen('col', path, cb, error) }),
  };
  return { db, docs, ctl };
}
