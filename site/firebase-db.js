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
    // Several documents in one all-or-nothing save.
    batch: (writes) => {
      const b = sdk.writeBatch(firestore);
      for (const w of writes) b.set(sdk.doc(firestore, w.path), w.data, w.merge ? { merge: true } : {});
      return wrap(b.commit());
    },
    now: () => sdk.serverTimestamp(),
    doc: docRef,
    collection: (path) => ({
      path,
      doc: (id) => docRef(`${path}/${id}`),
      onSnapshot: (next, error) => listen(sdk.collection(firestore, path), toQuerySnap, next, error),
    }),
  };
}

// Plain-English reasons for Google sign-in failures ('' when the person just closed the window).
const AUTH_REASONS = {
  'auth/unauthorized-domain': 'This web address isn’t allowed to sign in yet. In Firebase, add it under Authentication → Settings → Authorised domains.',
  'auth/operation-not-allowed': 'Google sign-in is switched off. In Firebase, turn on Google under Authentication → Sign-in method.',
  'auth/popup-blocked': 'The sign-in pop-up was blocked. Open this page in Safari or Chrome itself, not inside another app, and try again.',
  'auth/network-request-failed': 'Sign-in couldn’t reach Google. Check your connection and try again.',
  'auth/web-storage-unsupported': 'This browser is blocking the storage sign-in needs. Try Chrome or Safari, outside private browsing.',
  'auth/operation-not-supported-in-this-environment': 'This browser can’t open the sign-in window. Open the site in Chrome or Safari.',
};
export function authErrorMessage(err) {
  const code = String(err?.code ?? '');
  if (/popup-closed-by-user|cancelled-popup-request|redirect-cancelled-by-user/.test(code)) return '';
  return AUTH_REASONS[code] ?? `Sign-in didn’t work (${code || 'unknown error'}). Try again, or send this message to the site owner.`;
}
