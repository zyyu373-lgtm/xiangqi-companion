/* 伴弈 · 离线应用外壳（Service Worker）
 *
 * 首次在线打开后，把界面、规则库、共享计算模块与随身 WASM 引擎完整缓存到设备。
 * 之后即使断网或关闭电脑上的 Node 服务，浏览器也能以设备内 WASM 启动并支招。
 * 升级应用时同步修改 VERSION，旧缓存在 activate 时清理，避免新旧文件混用。
 */
const VERSION = '1.0.0-r1';
const CACHE_NAME = `banyi-shell-${VERSION}`;
const PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/engine-client.js',
  './js/engine-worker.js',
  './shared/policy.mjs',
  './shared/notation.mjs',
  './shared/gamestatus.mjs',
  './shared/uci.mjs',
  './shared/rules-factory.mjs',
  './shared/advisor.mjs',
  './vendor/xiangqi.js',
  './vendor/kuihuafish/kuihuafish.js',
  './vendor/kuihuafish/kuihuafish.wasm',
  './vendor/kuihuafish/kuihuafish-nosimd.js',
  './vendor/kuihuafish/kuihuafish-nosimd.wasm',
  './vendor/kuihuafish/xiangqi-net.data',
  './assets/favicon.svg',
  './assets/favicon.ico',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PRECACHE.map((path) => new Request(new URL(path, self.registration.scope).href, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('banyi-shell-') && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Node 后端接口保持实时网络语义，绝不缓存计算结果或把旧响应当作离线数据。
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const shell = await cache.match(new URL('index.html', self.registration.scope).href);
      return shell || fetch(request);
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  })());
});
