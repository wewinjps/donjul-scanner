/* 돈줄스캐너 — 바탕화면 앱 설치 차단용 정리 스크립트
   ─────────────────────────────────────────────────────────
   이전 버전(pwa-install.js)은 홈 화면 설치 배너를 띄우고 sw.js 를 등록했다.
   이제는 설치를 돕지 않고, 이미 깔린 기기에 남아 있는 서비스워커·캐시만 지운다.
   (혹시 예전 index.html 이 캐시에서 열리더라도 이 파일이 등록 대신 해제를 한다.)
   ※ 설치 배너·beforeinstallprompt·서비스워커 등록 코드는 없다.
*/
(function () {
  'use strict';

  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
      navigator.serviceWorker.getRegistrations().then(function (regs) {
        (regs || []).forEach(function (r) { try { r.unregister(); } catch (e) {} });
      }).catch(function () {});
    }
  } catch (e) {}

  try {
    if (window.caches && caches.keys) {
      caches.keys().then(function (keys) {
        (keys || []).forEach(function (k) { try { caches.delete(k); } catch (e) {} });
      }).catch(function () {});
    }
  } catch (e) {}

  /* 예전 배너가 남긴 '닫기' 기록도 지운다 */
  try { localStorage.removeItem('djs.install.dismissed'); } catch (e) {}
})();
