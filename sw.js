/* 돈줄스캐너 — 서비스워커 자체 해제(self-destruct)
   ─────────────────────────────────────────────────────────
   바탕화면 앱 설치를 막기 위해 서비스워커는 더 이상 쓰지 않는다.
   예전 버전을 쓰던 기기에 남아 있는 등록이 살아나도, 활성화되는 즉시
   캐시를 모두 지우고 스스로 등록을 해제한다. (오프라인 캐시 없음)
*/
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil((function () {
    var jobs = [];
    jobs.push(caches.keys().then(function (keys) {
      return Promise.all((keys || []).map(function (k) {
        try { return caches.delete(k); } catch (err) { return null; }
      }));
    }).catch(function () {}));
    jobs.push(self.registration.unregister().catch(function () {}));
    return Promise.all(jobs).then(function () {
      return self.clients.claim();
    }).catch(function () {});
  })());
});

/* 캐시 대신 항상 네트워크 — respondWith 을 쓰지 않으므로 브라우저 기본 동작 */
self.addEventListener('fetch', function () {});

/* 버전 표식 — 2026-12-12c (관리자 설치용 sw-admin.js 와 별개, 이 파일은 자체 해제형 그대로) */
var DJS_SW_VERSION = "20261212c";
