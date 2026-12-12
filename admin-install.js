/* 돈줄스캐너 — 관리자 전용 설치 모듈 (2026-12-12c)
   ────────────────────────────────────────────────────────────────
   일반 화면·비인증 상태에서는 아무것도 하지 않는다.
   · 매니페스트(manifest-admin.json) 연결은 관리자 패널이 열린 뒤에만 심는다.
   · 서비스워커(sw-admin.js) 등록도 관리자 설치 버튼을 누를 때만 한다.
   · beforeinstallprompt 는 잡아만 두고, 관리자 버튼에서만 prompt() 를 부른다.
   · 설치가 끝나면 localStorage 에 'djs.adm.inst'=1 만 남긴다(설치본 재실행 시
     index.html 의 일반용 설치차단 스크립트가 이 기기만 건너뛰게 하는 표식).
*/
(function () {
  'use strict';

  var V = '20261212c';
  var FLAG = 'djs.adm.inst';
  var deferred = null;
  var box = null, out = null, btn = null;

  function $(s, r) { return (r || document).querySelector(s); }
  function el(t, c, h) {
    var n = document.createElement(t);
    if (c) n.className = c;
    if (h != null) n.innerHTML = h;
    return n;
  }
  function note(msg, bad) {
    if (!out) return;
    out.hidden = !msg;
    out.textContent = msg || '';
    out.className = 'form-note' + (bad ? ' bad' : ' good');
    out.style.cssText = 'margin-top:8px;white-space:pre-wrap;line-height:1.6;font-size:12px';
  }
  function standalone() {
    try {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        window.navigator.standalone === true;
    } catch (e) { return false; }
  }
  function adminUrl() {
    try {
      var u = new URL(location.href);
      u.searchParams.set('adm', '1');
      return u.toString();
    } catch (e) { return location.href; }
  }

  /* ── 매니페스트 연결(관리자 상태에서만 호출된다) ── */
  function addManifest() {
    if (document.getElementById('djsAdmManifest')) return;
    var l = document.createElement('link');
    l.id = 'djsAdmManifest';
    l.rel = 'manifest';
    l.href = 'manifest-admin.json?v=' + V;
    document.head.appendChild(l);
  }

  /* ── 관리자 전용 서비스워커 등록 ── */
  function regSW() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(false);
    return navigator.serviceWorker.register('sw-admin.js?v=' + V, { scope: './' })
      .then(function (r) { return !!(r); })
      .catch(function () { return false; });
  }

  /* ── 설치 실행 ── */
  function install() {
    addManifest();
    try { localStorage.setItem(FLAG, '1'); } catch (e) {}
    note('설치 준비 중…', false);
    regSW().then(function (swOk) {
      if (standalone()) {
        note('이미 앱으로 열려 있습니다. 홈 화면 아이콘은 삭제 후 다시 설치하면 새 아이콘으로 바뀝니다.', false);
        return;
      }
      if (deferred && deferred.prompt) {
        var p = deferred;
        deferred = null;
        p.prompt();
        (p.userChoice || Promise.resolve()).then(function (r) {
          var ok = r && (r.outcome === 'accepted' || r.outcome === 'dismissed' ? r.outcome === 'accepted' : true);
          note(ok ? '설치를 시작했습니다. 홈 화면에서 «돈줄스캐너»를 확인하세요.' : '설치를 취소했습니다.', !ok);
        }).catch(function () {});
        return;
      }
      /* 아직 프롬프트가 없으면 안내 */
      showGuide(swOk);
    });
  }

  function showGuide(swOk) {
    if (box.querySelector('#djsAdmGuide')) return;
    var g = el('div', 'form-note');
    g.id = 'djsAdmGuide';
    g.style.cssText = 'margin-top:8px;padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.06);' +
      'line-height:1.75;font-size:12px;white-space:pre-wrap';
    g.textContent =
      '설치 준비 완료 · 매니페스트 연결됨' + (swOk ? ' · 서비스워커 등록됨' : '') + '\n' +
      '잠시 뒤 설치 창이 자동으로 뜹니다. 안 뜨면 아래 방법으로 설치하세요.\n' +
      '· 안드로이드 크롬: 우측 상단 ⋮ → [앱 설치] 또는 [홈 화면에 추가]\n' +
      '· 아이폰 사파리: 공유 □↑ → [홈 화면에 추가]\n' +
      '· PC 크롬: 주소창 오른쪽 설치 아이콘 또는 ⋮ → [앱 설치]\n' +
      '※ 예전 아이콘이 있으면 길게 눌러 삭제한 뒤 다시 설치하면 새 아이콘으로 바뀝니다.';
    box.appendChild(g);
    var row = el('div', 'row');
    row.style.cssText = 'gap:8px;margin-top:8px';
    var again = el('button', 'btn ghost grow', '설치 창 다시 시도');
    again.type = 'button';
    again.addEventListener('click', function () { install(); });
    var howto = el('button', 'btn ghost grow', '앱 주소 복사');
    howto.type = 'button';
    howto.addEventListener('click', function () {
      var u = adminUrl();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(u).then(function () { note('주소를 복사했습니다: ' + u, false); },
            function () { note('주소: ' + u, false); });
          return;
        }
      } catch (e) {}
      note('주소: ' + u, false);
    });
    row.appendChild(again);
    row.appendChild(howto);
    box.appendChild(row);
  }

  /* ── 관리자 패널 안에 설치 칸을 붙인다 ── */
  function attach(view, sec) {
    if (!sec || sec.querySelector('#djsAdmInstall')) return;
    // 패널이 열린 = 관리자 세션 통과. 이때만 매니페스트를 심는다.
    addManifest();
    box = el('div', 'ccs-admsec2');
    box.id = 'djsAdmInstall';
    box.innerHTML =
      '<div class="ccs-admh">📲 관리자용 새 아이콘 / 앱 설치</div>' +
      '<div style="font-size:12px;line-height:1.7;opacity:.85;margin:2px 0 8px">' +
      '이 칸은 <b>관리자 인증을 통과한 이 화면에서만</b> 보입니다. 일반 화면·비인증 상태에서는 ' +
      '설치 버튼도 매니페스트도 나타나지 않습니다.</div>';
    btn = el('button', 'btn ghost', '📲 관리자용 새 아이콘/앱 설치');
    btn.type = 'button';
    btn.id = 'djsAdmInstallBtn';
    btn.style.cssText = 'width:100%';
    btn.addEventListener('click', function () { install(); });
    box.appendChild(btn);
    out = el('div', 'form-note');
    out.id = 'djsAdmInstallOut';
    out.hidden = true;
    box.appendChild(out);
    sec.insertBefore(box, sec.firstChild);

    if (standalone()) {
      btn.textContent = '📲 설치됨 · 새 아이콘 새로고침';
      note('이미 앱으로 열려 있습니다. 새 아이콘은 삭제 후 재설치하면 적용됩니다.', false);
    }
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    // 일반 홈페이지에서는 설치 안내를 띄우지 않는다 — 관리자 버튼에서만 쓴다.
    e.preventDefault();
    deferred = e;
    if (btn && !standalone()) btn.textContent = '📲 지금 설치 (준비 완료)';
  });
  window.addEventListener('appinstalled', function () {
    try { localStorage.setItem(FLAG, '1'); } catch (e) {}
    note('설치 완료 — 홈 화면의 «돈줄스캐너»를 확인하세요.', false);
  });

  /* ?adm=1 로 열린 관리자 설치본이면 매니페스트를 유지한다(설치 상태 갱신용).
     일반 방문(?adm 없음)에는 절대 심지 않는다. */
  try {
    var q = String(location.search || '');
    var flag = false;
    try { flag = localStorage.getItem(FLAG) === '1'; } catch (e) {}
    if (/[?&]adm=1(?:&|$)/.test(q) && flag) addManifest();
  } catch (e) {}

  window.DJS_ADMIN_INSTALL = { attach: attach, install: install };
})();
