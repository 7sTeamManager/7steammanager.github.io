// Loads the Firebase web SDK and returns the shared database plus coach sign-in.
import { FIREBASE_CONFIG, FIREBASE_SDK } from './firebase-config.js';
import { createFirebaseDb } from './firebase-db.js';

export async function connectFirebase() {
  const [appSdk, fsSdk, authSdk] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-firestore.js`),
    import(`${FIREBASE_SDK}/firebase-auth.js`),
  ]);
  const app = appSdk.initializeApp(FIREBASE_CONFIG);
  const auth = authSdk.getAuth(app);
  return {
    db: createFirebaseDb(fsSdk, fsSdk.getFirestore(app)),
    onUser: (cb) => authSdk.onAuthStateChanged(auth, cb),
    signIn: () => authSdk.signInWithPopup(auth, new authSdk.GoogleAuthProvider()),
    signOut: () => authSdk.signOut(auth),
  };
}
