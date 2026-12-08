/* 돈줄스캐너 — 서비스워커 (앱 셸 캐시 · 오프라인에서도 화면이 열린다)
   화면 우선(network-first): 인터넷이 되면 항상 새 파일을 받고, 끊겼을 때만 캐시를 쓴다.
   그래서 배포 후 첫 방문에 곧바로 새 화면이 뜬다(예전 캐시가 화면을 붙잡지 않는다). */
var CACHE = 'donjul-scanner-v2.0.1';
var SHELL = [
  './',
  './index.html',
  './styles.css',
  './standalone.css',
  './config.js',
  './app.js',
  './bridge.js',
  './invite-gate.js',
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
    fetch(new Request(req, { cache: 'no-store' })).then(function (res) {
      if (res && res.status === 200 && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (hit) {
        return hit || caches.match('./index.html');
      });
    })
  );
});
