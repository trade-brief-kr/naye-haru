const CACHE = 'selfapp-v3-20';
const COMPANIONS = ['puppy', 'bunny', 'cat', 'hamster', 'penguin', 'otter', 'fox', 'bear', 'hedgehog', 'dragon']
  .map(id => './assets/companions/comp-' + id + '.png');
const MOOD_ICONS = ['energetic', 'calm', 'spacey', 'drained', 'overwhelmed']
  .map(name => './assets/icons/mood-' + name + '.png');
const PLANT_ICONS = ['seed', 'sprout', 'flower', 'tree']
  .map(name => './assets/icons/plant-' + name + '.png');
const RPG_PATH = new URL('./assets/rpg/', self.registration.scope).href;
const RPG_IDS = ['novice', ...['warrior', 'mage', 'archer', 'healer'].flatMap(job =>
  ['1', '2a', '2b', '3a', '3b', '4a', '4b'].map(tier => job + '_' + tier)
)];
const ASSETS = ['./index.html', './assets/fonts/NanumDaSiSiJagHae.ttf', './assets/fonts/NanumBaReunHiPi.woff2', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './assets/char/front.png', ...MOOD_ICONS, ...PLANT_ICONS, ...COMPANIONS];
const INDEX = new URL(ASSETS[0], self.registration.scope).href;
const urls = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(ASSETS);
    await Promise.allSettled(RPG_IDS.map(id => cache.add(RPG_PATH + id + '.png')));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('selfapp-') && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

// Probe in the worker so missing optional art never produces a page resource error.
self.addEventListener('message', event => {
  if (event.data?.type !== 'rpg-art') return;
  const artCheck = caches.open(CACHE).then(async cache => {
    const found = await Promise.all(RPG_IDS.map(async id => {
      const url = RPG_PATH + id + '.png';
      try {
        const response = await fetch(url, {method: 'HEAD'});
        if (response.ok && response.headers.get('Content-Type')?.startsWith('image/')) return id;
      } catch (error) { /* Use cached art offline. */ }
      return (await cache.match(url)) ? id : null;
    }));
    return found.filter(Boolean);
  });
  event.waitUntil(artCheck.then(ids => event.source?.postMessage({type: 'rpg-art', ids})).catch(() => {}));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  // Keep controlled pages usable offline when the external stylesheets are unavailable.
  if (request.destination === 'style' &&
      (request.url.startsWith('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/') ||
       request.url.startsWith('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:'))) {
    event.respondWith(fetch(request).catch(() => new Response('', {
      headers: {'Content-Type': 'text/css'},
    })));
    return;
  }
  if (new URL(request.url).origin !== self.location.origin) return;
  const navigation = request.mode === 'navigate' && request.url.startsWith(self.registration.scope);
  if (navigation || request.url === INDEX) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) {
          try { await cache.put(INDEX, response.clone()); } catch (error) { /* Online response is still usable. */ }
          return response;
        }
        return (await cache.match(INDEX)) || response;
      } catch (error) {
        return (await cache.match(INDEX)) || Response.error();
      }
    })());
  } else if (request.url.startsWith(RPG_PATH)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        try { await cache.put(request, response.clone()); } catch (error) { /* Online art is still usable. */ }
      }
      return response;
    })());
  } else if (urls.has(request.url)) {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(request)) || fetch(request)));
  }
});
