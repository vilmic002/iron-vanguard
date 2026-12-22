// Pages are network-first so a new deploy shows up at once; hashed assets are cache-first.
const CACHE = 'iron-vanguard-v1';

/** Cache a page together with the assets it references; drop hashed assets of older builds. */
async function storePage(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const base = self.registration.scope;
  const urls = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => new URL(m[1], base).href);
  await Promise.all(
    urls.map(async (url) => {
      if (!(await cache.match(url))) await cache.add(url);
    }),
  );
  await cache.put(base, response);
  for (const request of await cache.keys()) {
    if (request.url.includes('/assets/') && !urls.includes(request.url)) await cache.delete(request);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch(self.registration.scope, { cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return storePage(r);
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { scope } = self.registration;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  // Test versions of branches live below the published game but must not get into its cache.
  if (request.url.startsWith(`${scope}preview/`)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response.ok) event.waitUntil(storePage(response.clone()).catch(() => {}));
          return response;
        })
        .catch(async () => (await caches.match(self.registration.scope)) ?? Response.error()),
    );
    return;
  }
  event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request)));
});
