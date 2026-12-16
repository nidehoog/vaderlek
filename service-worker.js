const cacheName = 'vaderlek-2.21.0-shell-v8';
const files = [
  'index.html',
  'nearest.js?v=2.21.0',
  'influencer-tools.js?v=2.21.0',
  'mandelbrot.js?v=2.21.0',
  'outfit.js?v=2.21.0',
  'converter.js?v=2.21.0',
  'gta-weather.js?v=2.21.0',
  'svt-tv.js?v=2.21.0',
  'outfit.css?v=2.21.0',
  'gta-weather.css?v=2.21.0',
  'converter.json',
  'manifest.webmanifest',
  'vadergungan-180.png',
  'vadergungan-192.png',
  'vadergungan-512.png',
];
const assets = files.map(file => new URL(file, self.registration.scope).href);
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map(url => new Request(url, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.delete('vaderlek-2.20.0-shell-v7')
  ]));
});
async function freshFile(request, key) {
  const cache = await caches.open(cacheName);
  let response;
  try {
    response = await fetch(request, {cache: 'no-cache'});
  } catch (error) {
    const saved = await cache.match(key);
    if (saved) return saved;
    throw error;
  }
  if (response.ok) {
    try { await cache.put(key, response.clone()); } catch { /* Storage may be full. */ }
  } else if (response.status >= 500) {
    return (await cache.match(key)) || response;
  }
  return response;
}
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  if (event.request.mode === 'navigate' &&
      [self.registration.scope, assets[0]].includes(url.href)) {
    event.respondWith(freshFile(event.request, assets[0]));
  } else if (assets.includes(event.request.url)) {
    event.respondWith(freshFile(event.request, event.request.url));
  }
});
