// Loads the Firebase web SDK and returns the shared database plus coach sign-in.
import { FIREBASE_CONFIG, FIREBASE_SDK, authDomainFor } from './firebase-config.js';
import { createFirebaseDb } from './firebase-db.js';

export async function connectFirebase() {
  const [appSdk, fsSdk, authSdk] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-firestore.js`),
    import(`${FIREBASE_SDK}/firebase-auth.js`),
  ]);
  const authDomain = authDomainFor(location.hostname);
  const app = appSdk.initializeApp({ ...FIREBASE_CONFIG, authDomain });
  // A full-page sign-in only works through the site's own address: Safari and iPhones
  // block the storage it needs on any other, and leave people on an error page.
  const fullPage = authDomain === location.hostname && Boolean(authSdk.signInWithRedirect);
  const auth = authSdk.getAuth(app);
  return {
    db: createFirebaseDb(fsSdk, fsSdk.getFirestore(app)),
    onUser: (cb) => authSdk.onAuthStateChanged(auth, cb),
    // Installed app: sign in on the same screen if we can. Otherwise a pop-up first, and
    // a full-page sign-in if the browser won't open one.
    signIn: async () => {
      const provider = new authSdk.GoogleAuthProvider();
      const installed = globalThis.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
      if (installed && fullPage) return authSdk.signInWithRedirect(auth, provider);
      try {
        return await authSdk.signInWithPopup(auth, provider);
      } catch (err) {
        if (/popup-blocked|operation-not-supported-in-this-environment/.test(err?.code ?? '') && fullPage) {
          return authSdk.signInWithRedirect(auth, provider);
        }
        throw err;
      }
    },
    signOut: () => authSdk.signOut(auth),
  };
}
