/* FirstK Service Worker — offline app shell + network-first JSON data.
 * No external CDN: every precached URL is same-origin and relative to the
 * registration scope, so it works on GitHub Pages sub-paths (e.g. /firstk/).
 *
 * Strategy
 *   - navigations (HTML)           : network-first, fallback cached ./index.html
 *   - ./data/*.json + ./feed.xml   : network-first (4s timeout), cache fallback
 *   - shell (html/manifest/icons/css/js/i18n.json/og-image) : stale-while-revalidate
 *   - cross-origin / non-GET       : untouched (browser default)
 */
'use strict';

const SW_VERSION = 'v22.0-2027-01-01';
const SHELL_CACHE = 'firstk-shell-' + SW_VERSION;
const DATA_CACHE = 'firstk-data-' + SW_VERSION;
const DATA_TIMEOUT_MS = 4000;

const SHELL_FILES = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './assets/styles.css',
  './assets/app.js',
  './assets/i18n.json',
  './og-image.png'
];

/* v2.2: data/translation_cache.json is backend-only (never fetched by the
 * front end — translations are embedded in data/live_feed.json), so it is
 * intentionally NOT precached or cached here. */
const DATA_FILES = [
  './data/live_feed.json',
  './data/interviews_live_real.json',
  './data/official_schedules_real.json',
  './data/schedules_status.json',
  './data/live_feed_sample.json',
  './feed.xml'
];

function absUrl(path) {
  return new URL(path, self.registration.scope).href;
}

function isUnderScope(url) {
  const scope = new URL(self.registration.scope);
  return url.origin === scope.origin && url.pathname.indexOf(scope.pathname) === 0;
}

function isDataJson(url) {
  return /\/data\/[^/]+\.json$/.test(url.pathname);
}

function isFeedXml(url) {
  return /\/feed\.xml$/.test(url.pathname);
}

function isNetworkFirstData(url) {
  return isDataJson(url) || isFeedXml(url);
}

function isSwScript(url) {
  return /\/sw\.js$/.test(url.pathname);
}

/* ---------- install: best-effort precache ---------- */
self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const shell = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_FILES.map(async function (path) {
      const url = absUrl(path);
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await shell.put(url, res);
      } catch (e) { /* missing optional asset: keep installing */ }
    }));

    const data = await caches.open(DATA_CACHE);
    await Promise.all(DATA_FILES.map(async function (path) {
      const url = absUrl(path);
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await data.put(url, res);
      } catch (e) { /* data snapshot unavailable at install: fetch later */ }
    }));

    await self.skipWaiting();
  })());
});

/* ---------- activate: prune old versions + take control ---------- */
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keep = [SHELL_CACHE, DATA_CACHE];
    const keys = await caches.keys();
    await Promise.all(keys.map(function (key) {
      if (key.indexOf('firstk-') === 0 && keep.indexOf(key) === -1) {
        return caches.delete(key);
      }
      return Promise.resolve(false);
    }));
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.disable(); } catch (e) {}
    }
    await self.clients.claim();
  })());
});

/* ---------- helpers ---------- */
function fetchWithTimeout(request, ms) {
  return new Promise(function (resolve, reject) {
    let settled = false;
    const timer = setTimeout(function () {
      if (!settled) { settled = true; reject(new Error('network-timeout')); }
    }, ms);
    fetch(request).then(function (res) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    }, function (err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

function offlineResponse(message) {
  return new Response(
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>FirstK — Offline</title>' +
    '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
    'background:#101014;color:#F5F5F7;font:600 16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:center;padding:24px}' +
    'small{display:block;margin-top:8px;color:#A1A1A6;font-weight:400}</style></head>' +
    '<body><div><b>FirstK</b><small>' + message + '</small></div></body></html>',
    { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

/* ---------- navigations: network-first, cached shell fallback ---------- */
async function handleNavigation(request) {
  const shell = await caches.open(SHELL_CACHE);
  const indexUrl = absUrl('./index.html');
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
      shell.put(indexUrl, fresh.clone()).catch(function () {});
    }
    return fresh;
  } catch (e) {
    const cached = (await shell.match(indexUrl, { ignoreSearch: true })) ||
                   (await shell.match(absUrl('./'), { ignoreSearch: true }));
    if (cached) return cached;
    return offlineResponse('You are offline and no cached page is available yet.');
  }
}

/* ---------- data JSON: network-first with timeout + cache fallback ---------- */
async function handleData(request, url) {
  const cache = await caches.open(DATA_CACHE);
  const key = url.origin + url.pathname;
  try {
    const fresh = await fetchWithTimeout(request, DATA_TIMEOUT_MS);
    if (fresh && fresh.ok) {
      cache.put(key, fresh.clone()).catch(function () {});
    }
    return fresh;
  } catch (e) {
    const cached = (await cache.match(key, { ignoreSearch: true })) ||
                   (await caches.match(key, { ignoreSearch: true }));
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-FirstK-Cache', 'hit');
      return new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers: headers });
    }
    if (isFeedXml(url)) {
      return new Response('', {
        status: 503,
        headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' }
      });
    }
    return new Response(JSON.stringify({ error: 'offline', cached: false }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }
}

/* ---------- shell assets: stale-while-revalidate ---------- */
async function handleStaleWhileRevalidate(event, request) {
  const shell = await caches.open(SHELL_CACHE);
  const cached = await shell.match(request, { ignoreSearch: true });

  const network = fetch(request).then(function (res) {
    if (res && res.ok && res.type === 'basic') {
      shell.put(request, res.clone()).catch(function () {});
    }
    return res;
  }).catch(function () { return null; });

  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const fresh = await network;
  if (fresh) return fresh;
  return new Response('Offline', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

/* ---------- fetch router ---------- */
self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (!isUnderScope(url)) return;          // external origins / other paths: browser default
  if (isSwScript(url)) return;             // let the browser check sw.js updates itself

  if (isNetworkFirstData(url)) {
    event.respondWith(handleData(request, url));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }
  event.respondWith(handleStaleWhileRevalidate(event, request));
});

/* ---------- optional page-driven update ---------- */
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
