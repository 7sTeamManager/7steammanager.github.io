import { OWN_SIGN_IN } from './sign-in.js';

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

// Signing in through the site's own address avoids the cross-site storage that Safari and
// iPhones block. It needs Firebase's helper files (copied in by .github/workflows/pages.yml)
// and Google's agreement, which sign-in.js records.
export const LIVE_HOST = '7steammanager.github.io';
export const authDomainFor = (hostname, own = OWN_SIGN_IN) => (own && hostname === LIVE_HOST ? hostname : FIREBASE_CONFIG.authDomain);
