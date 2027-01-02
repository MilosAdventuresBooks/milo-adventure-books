// Keeps the app itself on the iPad so it opens with no internet. Books live in IndexedDB, not here.
const CACHE = 'bookshelf-v11'; // bump with the version in index.html when any app file changes
const FILES = ['./', 'index.html', 'reader.css', 'reader.js', 'colouring.js', 'safe-gestures.js', 'paint-strokes.js', 'cell-fill.js', 'blend-fill.js', 'paint-undo.js', 'paint-tools.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bookshelf-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  event.respondWith(caches.match(event.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(event.request)));
});
