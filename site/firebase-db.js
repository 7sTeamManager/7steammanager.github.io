// Adapts the Firestore web SDK to the small `db` interface store.js uses
// (the same shape as the claude.ai artifact database). The SDK functions are
// passed in, so this file has no network imports and can be tested in Node.

const CODES = {
  'permission-denied': 'invalid_argument',
  unauthenticated: 'invalid_argument',
  'invalid-argument': 'invalid_argument',
  'resource-exhausted': 'quota_exceeded',
};

export function toDbError(e) {
  return { code: CODES[e?.code] ?? 'unavailable', message: String(e?.message ?? e ?? 'Unknown error') };
}

const toDocSnap = (s) => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata });
const toQuerySnap = (s) => ({ docs: s.docs.map(toDocSnap), size: s.size, empty: s.empty, metadata: s.metadata });

export function createFirebaseDb(sdk, firestore) {
  const wrap = (promise) => promise.catch((e) => { throw toDbError(e); });
  const listen = (ref, convert, next, error) =>
    sdk.onSnapshot(ref, (s) => next(convert(s)), (e) => error?.(toDbError(e)));

  const docRef = (path) => {
    const ref = sdk.doc(firestore, path);
    return {
      id: path.split('/').pop(),
      path,
      set: (data) => wrap(sdk.setDoc(ref, data)),
      // Merge, not replace: nested maps such as availability combine.
      update: (data) => wrap(sdk.setDoc(ref, data, { merge: true })),
      merge: (data) => wrap(sdk.setDoc(ref, data, { merge: true })),
      delete: () => wrap(sdk.deleteDoc(ref)),
      onSnapshot: (next, error) => listen(ref, toDocSnap, next, error),
    };
  };

  return {
    doc: docRef,
    collection: (path) => ({
      path,
      doc: (id) => docRef(`${path}/${id}`),
      onSnapshot: (next, error) => listen(sdk.collection(firestore, path), toQuerySnap, next, error),
    }),
  };
}
