/* Service Worker —— 拆词
 *
 * 缓存策略（按你的架构要求）：
 *   导航请求（打开/刷新页面） → 网络优先，失败回落缓存
 *   .js / .css               → 网络优先，保证改版能拿到新版
 *   图标等静态资源            → 缓存优先
 *
 * 改版流程：把下面的 VERSION 加一，同时把 index.html 里的 ?v=N 加一。
 * activate 时会删掉所有旧缓存。
 */
const VERSION = 'v3.0.11';
const CACHE = 'chaici-' + VERSION;

const PRECACHE = [
  './',
  './index.html',
  './styles.css?v=14',
  './app.js?v=14',
  './data/words.js?v=14',
  './data/stories.js?v=14',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 逐个加，某个文件 404 不至于让整个安装失败
    await Promise.all(PRECACHE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res);
      } catch (e) { /* 单个失败忽略 */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => (k !== CACHE ? caches.delete(k) : Promise.resolve())));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  // 1) 导航：网络优先，失败回落缓存里的 index.html
  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, './index.html'));
    return;
  }
  // 2) JS / CSS：网络优先
  if (/\.(?:js|css)$/i.test(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }
  // 3) 其它（图标、manifest、数据文件等）：缓存优先
  event.respondWith(cacheFirst(req));
});

async function networkFirst(req, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetchWithTimeout(req, 3500);
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (fallbackUrl) {
      const fb = await cache.match(fallbackUrl, { ignoreSearch: true });
      if (fb) return fb;
    }
    return new Response('当前处于离线状态，而且这个文件没有缓存。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

/* 断网时 fetch 可能长时间挂着，加个超时，超时就回落缓存 */
function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then(
      (res) => { clearTimeout(timer); resolve(res); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'offline' });
  }
}
