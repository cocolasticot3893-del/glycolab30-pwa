const CACHE_NAME = 'glycolab30-v2.7.0';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icon.svg',
  './js/profiles.js',
  './js/help-data.js',
  './js/engine-cgm.js',
  './js/engine-ride.js',
  './js/engine-fuel.js',
  './js/engine-evo.js',
  './js/api-clients.js',
  './js/charts.js',
  './js/day-export.js',
  './js/curves.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// Le cache est commun à toutes les PWA de cette origine : ne purger que les nôtres
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('glycolab30-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Mesures Juggluco et requêtes non GET : jamais interceptées
  if (event.request.method !== 'GET' || /\/x\/stream$/.test(url.pathname)) return;
  // Never cache live API calls
  if (
    url.hostname.includes('intervals.icu') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('api.github.com')
  ) {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(event.request))
  );
});


