// Offline start for the installed app. Own files: network first (so updates
// arrive straight away), cached copy when offline. Firebase's library files are
// versioned, so they are cached once. Database and sign-in traffic is untouched.
const CACHE = 'team-manager-v3';
const SHELL = [
  './', 'index.html', 'app.js', 'store.js', 'logic.js', 'auto.js', 'panels.js', 'player.js', 'teams.js', 'home.js', 'badge.js',
  'firebase-db.js', 'firebase-connect.js', 'firebase-config.js', 'sign-in.js', 'league.json', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  // Cache each file on its own, so one missing file can't stop the app installing.
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.allSettled(SHELL.map((f) => c.add(f))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const keep = (req, res) => {
  if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
  return res;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => keep(req, res))));
    return;
  }
  if (url.origin !== self.location.origin || url.pathname.includes('/__/')) return; // leave sign-in pages alone
  // Ask the server each time (a quick "not changed" when it hasn't), so an update never mixes old and new files.
  const fresh = req.mode === 'navigate' ? fetch(req) : fetch(req, { cache: 'no-cache' });
  e.respondWith(fresh.then((res) => keep(req, res)).catch(() => caches.match(req, { ignoreSearch: true })
    .then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
