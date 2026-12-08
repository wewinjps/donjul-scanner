/* 돈줄스캐너 — 홈 화면 설치(PWA) 안내 배너 + 서비스워커 등록 */
(function () {
  'use strict';

  var DISMISS_KEY = 'djs.install.dismissed';
  var promptEvent = null;
  var banner = null;

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }
  function dismissed() {
    try {
      var t = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return t && (Date.now() - t) < 7 * 86400000;   // 닫으면 일주일 뒤 다시
    } catch (e) { return false; }
  }
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function build() {
    if (banner) return banner;
    var el = document.createElement('div');
    el.className = 'djs-install';
    el.innerHTML =
      '<div class="djs-i-ico" aria-hidden="true">📲</div>' +
      '<div class="djs-i-tx"><div class="djs-i-t">앱으로 설치</div>' +
      '<div class="djs-i-s" id="djsInstallSub">홈 화면에 담으면 주소창 없이 전체 화면으로 열립니다.</div></div>' +
      '<button class="djs-i-go" id="djsInstallGo">설치</button>' +
      '<button class="djs-i-x" id="djsInstallX" aria-label="닫기">×</button>';
    document.body.appendChild(el);
    document.body.classList.add('djs-has-install');
    banner = el;

    el.querySelector('#djsInstallX').addEventListener('click', function () {
      try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
      el.remove();
      document.body.classList.remove('djs-has-install');
      banner = null;
    });

    el.querySelector('#djsInstallGo').addEventListener('click', function () {
      if (promptEvent) {
        promptEvent.prompt();
        promptEvent.userChoice && promptEvent.userChoice.then(function () {
          promptEvent = null;
          el.remove();
          banner = null;
        });
      } else if (isIOS()) {
        var sub = el.querySelector('#djsInstallSub');
        if (sub) sub.innerHTML = 'Safari 아래 <b>공유</b> 버튼 → <b>홈 화면에 추가</b>를 누르세요.';
      } else {
        var s2 = el.querySelector('#djsInstallSub');
        if (s2) s2.innerHTML = '브라우저 메뉴 <b>⋮</b> → <b>앱 설치</b>(또는 홈 화면에 추가)를 누르세요.';
      }
    });
    return el;
  }

  function offerWhenReady() {
    if (isStandalone() || dismissed()) return;
    var b = build();
    b.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    promptEvent = e;
    offerWhenReady();
  });

  window.addEventListener('appinstalled', function () {
    if (banner) { banner.remove(); banner = null; }
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
  });

  /* 서비스워커 */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        if (reg && reg.update) reg.update().catch(function () {});   // 배포 직후 새 파일 확인
      }).catch(function () {});
    });
  }

  /* iOS·설치 프롬프트가 없는 브라우저는 잠시 뒤 직접 안내 */
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (!promptEvent && !isStandalone() && !dismissed() && (isIOS() || !window.matchMedia('(display-mode: standalone)').matches)) {
        offerWhenReady();
      }
    }, 2600);
  });
})();
