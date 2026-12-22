// Firebase web settings for the GitHub Pages site. These are public by design
// (every Firebase website ships them); the database rules in firestore.rules
// decide who may read and write.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBLs691AlQeVMXX0m0jNd-s3lldfRdc1Oo',
  authDomain: 'fir-team-manager.firebaseapp.com',
  projectId: 'fir-team-manager',
  storageBucket: 'fir-team-manager.firebasestorage.app',
  messagingSenderId: '275567892179',
  appId: '1:275567892179:web:a7f77400a858a4de842626',
};

// Sites that use Firebase. Anywhere else the page uses the claude.ai artifact
// database or, failing that, this browser's storage.
export const FIREBASE_HOSTS = ['7s-team-manager.github.io', '7steammanager.github.io', 'agzzgaara.github.io'];

export const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.5.1';

// Sites that host Firebase's sign-in helper files themselves (copied in at deploy
// by .github/workflows/pages.yml). Signing in through the site's own domain
// avoids the cross-site storage that Safari and iPhones block.
// Each site here must have https://<site>/__/auth/handler as an authorised redirect URI on the
// Web client in Google Cloud, or Google refuses the sign-in.
// Checked 22 Dec 2026: Google still answers redirect_uri_mismatch for 7steammanager.github.io.
export const SELF_HOSTED_AUTH = [];
export const authDomainFor = (hostname, selfHosted = SELF_HOSTED_AUTH) => (selfHosted.includes(hostname) ? hostname : FIREBASE_CONFIG.authDomain);
