// Service worker: lets the installed app open without internet.
// It only runs when the app is served over https (like GitHub Pages).
const CACHE = 'bossfight-v11';
const FILES = ['./', 'index.html', 'privacy.html', 'style.css', 'progress.js', 'alerts.js', 'config.js', 'cloud.js', 'native.js', 'storage.js', 'game.js', 'render.js', 'extras.js', 'app.js',
               'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Delete the saved files of older versions, then take over the open pages
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

// Network first, so you get updates; the saved copy is only for offline
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        // Do not keep addresses with ?code=... from signing in
        if (response.ok && !new URL(request.url).search) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true }))
  );
});

// Tapping a notification brings the app back
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((windows) =>
      windows.length ? windows[0].focus() : self.clients.openWindow('./'))
  );
});
