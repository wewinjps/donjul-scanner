/* 돈줄스캐너 — 서비스워커 (앱 셸 캐시 · 오프라인에서도 화면이 열린다)
   캐시 버전을 올리면 다음 방문 때 새 파일로 교체된다. */
var CACHE = 'donjul-scanner-v1.1.0';
var SHELL = [
  './',
  './index.html',
  './styles.css',
  './standalone.css',
  './config.js',
  './app.js',
  './bridge.js',
  './pwa-install.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png'
];

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).catch(function () {}));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;            // 외부(백엔드) 요청은 그대로
  if (/\/api\//.test(url.pathname)) return;              // API 는 캐시하지 않는다(브리지가 처리)

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;                                  // 캐시 우선, 없으면 네트워크
    })
  );
});
