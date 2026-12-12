/* 돈줄스캐너 — 관리자 설치용 서비스워커 (2026-12-12c)
   ────────────────────────────────────────────────────────────
   일반 사용자용이 아니다. 관리자 모드에서 「📲 관리자용 새 아이콘/앱 설치」를
   눌렀을 때만 등록된다. 하는 일은 하나뿐 — 설치 조건(매니페스트 + 서비스워커)을
   채우기 위해 등록되고, 캐시는 절대 만들지 않는다(모든 요청 그대로 네트워크).

   · 캐시를 만들지 않으므로 초대 게이트·잠금 화면이 캐시로 우회될 수 없다.
   · self-destruct 하지 않는다(설치 상태 유지).
   · sw.js(일반용)는 그대로 자체 해제형으로 남는다.
*/
var SW_ADMIN_VERSION = 'donjul-admin-20261212c';

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil((function () {
    // 관리자 설치본이 남긴 캐시 말고는 건드리지 않는다.
    return self.clients.claim();
  })());
});

/* 네트워크 그대로 통과 — respondWith 를 쓰지 않는다 */
self.addEventListener('fetch', function () {});
