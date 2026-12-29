const CACHE_PREFIX = 'kudiba-app-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v3`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      const base = self.registration.scope;
      return cache.addAll([
        new URL('index.html', base).toString(),
        new URL('manifest.webmanifest', base).toString(),
        new URL('favicon-192x192.png', base).toString(),
      ]);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    /\/(?:api|auth|health|ready|metrics|robots\.txt|sitemap\.xml)(?:\/|$)/.test(url.pathname)
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const shellUrl = new URL('index.html', self.registration.scope).toString();
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(shellUrl, clone));
          }
          return response;
        })
        .catch(async () => {
          const shellUrl = new URL('index.html', self.registration.scope).toString();
          const cachedShell = await caches.match(shellUrl);
          if (cachedShell) return cachedShell;
          return Response.error();
        })
    );
    return;
  }

  if (request.destination === 'manifest') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || Response.error();
        })
    );
    return;
  }

  if (!['script', 'style', 'image', 'font'].includes(request.destination)) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      const networkFetch = fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => cached || Response.error());

      return cached || networkFetch;
    })
  );
});
