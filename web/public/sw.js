const APP_SHELL = self.registration.scope;
const CACHE_PREFIX = `nyan-jan-score-shell-${new URL(APP_SHELL).pathname}-`;
const CACHE_NAME = `${CACHE_PREFIX}v3-__APP_BUILD__`;
const CORE_ASSETS = ['manifest.webmanifest', 'nyan-jan-score.jpg', 'apple-touch-icon.png',
  'Riichi1.mp3', 'Riichi2.mp3', 'Riichi3.mp3', 'Riichi4.mp3', 'Riichi5.mp3']
  .map((path) => new URL(path, APP_SHELL).href);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const shellResponse = await fetch(APP_SHELL, { cache: 'reload' });
    if (!shellResponse.ok) throw new Error(`App shell request failed: ${shellResponse.status}`);
    const shellText = await shellResponse.clone().text();
    await cache.put(APP_SHELL, shellResponse);

    const assetUrls = new Set(CORE_ASSETS);
    const assetPattern = /(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g;
    for (const match of shellText.matchAll(assetPattern)) {
      const url = new URL(match[1], APP_SHELL);
      if (url.origin === self.location.origin) assetUrls.add(url.href);
    }
    await cache.addAll([...assetUrls].map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(APP_SHELL)) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: 'reload' });
        if (!response.ok) {
          const cachedShell = await caches.match(APP_SHELL);
          if (cachedShell) return cachedShell;
        }
        const cache = await caches.open(CACHE_NAME);
        if (response.ok) await cache.put(APP_SHELL, response.clone());
        return response;
      } catch {
        const cachedShell = await caches.match(APP_SHELL);
        if (cachedShell) return cachedShell;
        throw new Error('The application shell is not available offline.');
      }
    })());
    return;
  }

  if (!['script', 'style', 'image', 'font'].includes(request.destination) && !CORE_ASSETS.includes(url.href)) return;
  event.respondWith((async () => {
    const cachedResponse = await caches.match(request);
    if (cachedResponse) return cachedResponse;
    const response = await fetch(request);
    if (response.ok && response.type === 'basic' && response.headers.get('Cache-Control') !== 'no-store') {
      event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone())));
    }
    return response;
  })());
});
