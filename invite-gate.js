/* 돈줄스캐너 — 2중 잠금 게이트 (독립 웹 전용)
   ─────────────────────────────────────────────────────────
   1단계 · 카카오톡 인앱 전용
     · 카카오톡 안에서 ?invite=<TOKEN> 링크를 눌렀을 때만 통과
       (주소 invite == DONJUL_INVITE  AND  userAgent 에 KAKAOTALK, 대소문자 무관)
     · 그 밖(일반 브라우저 주소창, 주소 복사, 바탕화면 바로가기, ?invite 없음)은 차단 화면만.
   2단계 · 방 입장 비밀번호
     · 1단계를 통과해도 바로 열리지 않고 "🔒 방 입장 비밀번호를 입력하세요" 화면을 한 번 더 띄운다.
     · 기본값 DONJUL_ROOM_PW(1004). 관리자 화면에서 이 브라우저 기준으로 바꿀 수 있다.
   3 · 관리자 PIN(기본 100458)은 어느 화면에서든 통과한다(대표님 본인용).
   ※ 통과 기록은 sessionStorage 에만 남는다(창/탭을 닫으면 초기화). localStorage 영구 저장 없음.
   ※ 실명·연락처는 어디에도 넣지 않는다.
*/
(function () {
  'use strict';

  /* ── 설정 ─────────────────────────────────────────────── */
  var CFG_TOKEN = String(window.DONJUL_INVITE || 'donjul-vip-2026');
  var CFG_PW = String(window.DONJUL_ROOM_PW || '1004');
  var CFG_ROOM_ON = window.DONJUL_ROOM_ON !== false;
  var PIN = String(window.DONJUL_ADMIN_PIN || '100458').replace(/\D/g, '');

  var K_PASS = 'djs.gate.pass';    // 1단계 통과(카톡 인앱) — sessionStorage
  var K_ROOM = 'djs.room.pass';    // 2단계 통과(방 비밀번호) — sessionStorage
  var K_RPW = 'djs.room.pw';       // 관리자 화면에서 바꾼 방 비밀번호(이 브라우저)
  var K_ROFF = 'djs.room.off';     // 관리자 화면에서 2차 잠금 끔(이 브라우저)
  var LEGACY = ['djs.invite.ok', 'djs.invite.token', 'djs.invite.off'];

  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* 예전 버전이 localStorage 에 남긴 '영구 입장' 기록을 지운다 */
  try { LEGACY.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}

  function roomPw() {
    var v = lsGet(K_RPW);
    return (v && String(v).length >= 4) ? String(v) : CFG_PW;
  }
  function roomOn() {
    if (!CFG_ROOM_ON) return false;
    return lsGet(K_ROFF) !== '1';
  }

  function fromUrl() {
    var m = /[?&]invite=([^&#]+)/.exec(location.search + location.hash);
    return m ? decodeURIComponent(m[1]) : '';
  }
  function isKakaoTalk() { return /kakaotalk/i.test(String(navigator.userAgent || '')); }
  function cleanUrl() {
    try {
      var q = location.search.replace(/([?&])invite=[^&]*&?/, function (all, lead) {
        return lead === '?' ? (all.charAt(all.length - 1) === '&' ? '?' : '') : '';
      }).replace(/[?&]$/, '');
      history.replaceState(null, '', location.pathname + q + location.hash);
    } catch (e) {}
  }
  function inviteUrl() {
    return location.origin + location.pathname + '?invite=' + encodeURIComponent(CFG_TOKEN);
  }

  /* ── 통과 판정 ──────────────────────────────────────────── */
  var urlToken = fromUrl();
  var tokenOk = !!urlToken && urlToken === CFG_TOKEN;
  var kakao = isKakaoTalk();
  if (tokenOk && kakao) {
    ssSet(K_PASS, CFG_TOKEN);          // 이 창(세션)에서만 기억
    cleanUrl();
  }
  var outerOk = ssGet(K_PASS) === CFG_TOKEN;
  var roomOk = ssGet(K_ROOM) === roomPw();
  var needRoom = outerOk && roomOn() && !roomOk;

  if (!outerOk || needRoom) document.documentElement.classList.add('djs-locked');

  /* ── 관리자·앱 화면이 쓰는 도구 ─────────────────────────── */
  window.DJS_INVITE = {
    token: function () { return CFG_TOKEN; },
    url: inviteUrl,
    isOn: function () { return true; },              // 카톡 전용은 항상 켜짐(끄기 없음)
    setToken: function () { return false; },         // 코드는 config.js 에서만 바꾼다
    setOn: function () {},
    unlockStore: function () {},
    configToken: function () { return CFG_TOKEN; },

    /* 2차 잠금(방 입장 비밀번호) — 관리자 화면용 */
    roomPw: roomPw,
    roomOn: roomOn,
    configRoomPw: function () { return CFG_PW; },
    setRoomPw: function (v) {
      v = String(v || '').replace(/\D/g, '');
      if (!/^\d{4,8}$/.test(v)) return false;
      lsSet(K_RPW, v); ssSet(K_ROOM, ''); return true;
    },
    setRoomOn: function (on) { lsSet(K_ROFF, on ? '0' : '1'); if (!on) ssSet(K_ROOM, roomPw()); }
  };

  if (outerOk && !needRoom) return;

  /* 비밀번호를 넣기 전에 반드시 보이는 경고 문구 */
  var LEGAL_COPY = '<b>⚠️ 무단 복제·배포 및 유출 금지</b><br>' +
    '본 서비스의 화면·데이터·초대 링크를 운영자 허가 없이 외부(타 채팅방·SNS 등)로 ' +
    '무단 복제, 배포, 캡처 유출할 경우 <b>저작권법 및 관련 법령에 따라 민·형사상 법적 책임</b>을 ' +
    '물을 수 있습니다.';

  /* ── 화면 ──────────────────────────────────────────────── */
  var CSS = ''
    + 'html.djs-locked,html.djs-locked body{overflow:hidden!important;background:#05070a!important}'
    + 'html.djs-locked body > *:not(.djs-gate){display:none!important}'
    + '.djs-gate{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;'
    + 'align-items:center;justify-content:space-between;text-align:center;color:#e9eef4;'
    + 'padding:calc(30px + env(safe-area-inset-top)) 22px calc(22px + env(safe-area-inset-bottom));'
    + 'background:radial-gradient(88% 58% at 50% 16%,rgba(247,179,43,.13),transparent 64%),'
    + 'radial-gradient(120% 60% at 50% 110%,rgba(80,120,255,.10),transparent 60%),#05070a;'
    + 'font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;'
    + '-webkit-user-select:none;user-select:none}'
    + '.djs-gate .dg-top{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;padding-top:5vh}'
    + '.djs-gate .dg-mark{width:86px;height:86px;border-radius:26px;display:grid;place-items:center;font-size:38px;'
    + 'border:1px solid rgba(247,179,43,.45);background:linear-gradient(160deg,rgba(247,179,43,.16),transparent 74%);'
    + 'box-shadow:0 26px 70px -38px #f7b32b}'
    + '.djs-gate h1{margin:22px 0 0;font-size:19.5px;font-weight:800;line-height:1.55;letter-spacing:-.035em;'
    + 'word-break:keep-all;max-width:340px}'
    + '.djs-gate .dg-sub{margin:14px 0 0;font-size:13px;line-height:1.8;color:#93a2b2;word-break:keep-all;max-width:320px}'
    + '.djs-gate .dg-sub b{color:#f7b32b;font-weight:700}'
    + '.djs-gate .dg-tag{margin-top:22px;font-size:10px;letter-spacing:.18em;color:#4d5a68;'
    + 'font-family:ui-monospace,Menlo,monospace}'
    + '.djs-gate .dg-foot{width:100%;max-width:330px;display:flex;flex-direction:column;align-items:center;gap:8px}'
    + '.djs-gate .dg-admin{display:flex;gap:7px;width:100%}'
    + '.djs-gate .dg-admin input{flex:1;min-width:0;background:#101822;border:1px solid #26333f;border-radius:11px;'
    + 'padding:11px 10px;color:#e9eef4;font-family:ui-monospace,Menlo,monospace;font-size:14px;text-align:center;'
    + 'letter-spacing:.3em}'
    + '.djs-gate .dg-admin input::placeholder{letter-spacing:.02em;color:#5c6a78;font-family:inherit}'
    + '.djs-gate .dg-admin button{flex:0 0 auto;padding:11px 16px;border-radius:11px;border:1px solid rgba(247,179,43,.5);'
    + 'background:linear-gradient(180deg,#f7b32b,#e39c12);color:#0a0e13;font-size:13px;font-weight:800;'
    + 'font-family:inherit;cursor:pointer}'
    + '.djs-gate .dg-admin button:active{transform:translateY(1px)}'
    + '.djs-gate .dg-err{min-height:15px;font-size:11.5px;color:#ff5d6c}'
    + '.djs-gate .dg-brand{font-size:10px;color:#39434f;font-family:ui-monospace,Menlo,monospace;letter-spacing:.14em}'
    + '.djs-gate .dg-note{font-size:10.5px;color:#4d5a68;line-height:1.6}'
    /* ── 무단 복제·배포 금지 경고 (비밀번호 입력 전에 항상 보이게) ── */
    + '.djs-gate .dg-legal{width:100%;max-width:342px;margin:16px auto 0;text-align:left;'
    + 'border:1px solid rgba(255,93,108,.55);border-left:3px solid #ff5d6c;border-radius:11px;'
    + 'background:linear-gradient(180deg,rgba(255,93,108,.13),rgba(255,93,108,.05));'
    + 'padding:11px 13px;font-size:11.5px;line-height:1.7;color:#ffc9ce;font-weight:600;word-break:keep-all}'
    + '.djs-gate .dg-legal b{color:#fff;font-weight:900}'
    + '.djs-gate .dg-foot .dg-legal{margin:0 0 2px}'
    /* ── 모바일 소프트 키보드 대응 ──────────────────────────────
       .djs-gate 는 position:fixed;inset:0 이라 키보드가 올라와도 레이아웃 뷰포트에 붙어 있고,
       맨 아래(.dg-foot)에 붙은 비밀번호 입력칸·입장 버튼이 키보드 뒤로 숨는다.
       visualViewport 높이·오프셋에 맞춰 상자 크기를 줄이고(스크롤 허용), 키보드가 올라오면
       상단 큰 로고·설명을 접어 입력칸과 버튼을 항상 보이는 영역 안에 둔다. */
    + 'html.djs-locked .djs-gate{top:var(--djs-vtop,0px)!important;bottom:auto!important;box-sizing:border-box!important;'
    + 'height:var(--djs-vh,100%)!important;overflow-y:auto;overflow-x:hidden;'
    + '-webkit-overflow-scrolling:touch;overscroll-behavior:contain;scrollbar-width:none}'
    + 'html.djs-locked .djs-gate::-webkit-scrollbar{width:0;height:0}'
    + '.djs-gate .dg-top{min-height:0}'
    + '.djs-gate.is-kb{justify-content:flex-start;gap:8px;'
    + 'padding-top:calc(10px + env(safe-area-inset-top));padding-bottom:calc(10px + env(safe-area-inset-bottom))}'
    + '.djs-gate.is-kb .dg-top{flex:0 0 auto;justify-content:flex-start;padding-top:0}'
    + '.djs-gate.is-kb .dg-mark{width:46px;height:46px;border-radius:15px;font-size:21px}'
    + '.djs-gate.is-kb h1{margin-top:8px;font-size:14.5px;line-height:1.45;max-width:330px}'
    + '.djs-gate.is-kb .dg-sub,.djs-gate.is-kb .dg-tag{display:none}'
    + '.djs-gate.is-kb .dg-note,.djs-gate.is-kb .dg-brand{display:none}'
    + '.djs-gate.is-kb .dg-foot{margin-top:auto}'
    + '.djs-gate .dg-admin input:focus{outline:2px solid rgba(247,179,43,.55);outline-offset:1px}'
    + '@media (max-height:520px){.djs-gate .dg-top{padding-top:0}'
    + '.djs-gate .dg-mark{width:56px;height:56px;border-radius:18px;font-size:26px}'
    + '.djs-gate h1{margin-top:12px;font-size:16px}'
    + '.djs-gate .dg-sub{margin-top:8px;font-size:12px}'
    + '.djs-gate .dg-tag{display:none}}';

  /* ── 소프트 키보드: 게이트 상자를 visualViewport 에 맞춘다 ───────
     키보드가 올라오면 visualViewport.height 가 줄어든다. 그 높이·오프셋을 --djs-vh/--djs-vtop
     로 넣어 게이트 상자를 "지금 보이는 영역"으로 줄이고, 높이가 작아지면(is-kb) 상단 큰
     설명을 접어 비밀번호 입력칸과 입장 버튼을 항상 눈에 보이게 둔다. */
  function fitGate() {
    var v = window.visualViewport;
    var h = v ? v.height : window.innerHeight;
    var top = v ? v.offsetTop : 0;
    var st = document.documentElement.style;
    st.setProperty('--djs-vh', Math.max(1, Math.round(h)) + 'px');
    st.setProperty('--djs-vtop', Math.max(0, Math.round(top)) + 'px');
    var box = document.getElementById('djsGate');
    if (!box) return;
    var kbOpen = !!v && h < (window.innerHeight - 120);
    box.classList.toggle('is-kb', kbOpen || h < 430);
  }
  var watchBound = false;
  function watchViewport() {
    if (watchBound) return;
    watchBound = true;
    fitGate();
    try {
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', fitGate);
        window.visualViewport.addEventListener('scroll', fitGate);
      }
    } catch (e) {}
    window.addEventListener('resize', fitGate);
    window.addEventListener('orientationchange', function () { setTimeout(fitGate, 250); });
  }
  window.__DJS_FIT__ = fitGate;

  function useCss() {
    if (document.getElementById('djs-gate-css')) return;
    var st = document.createElement('style');
    st.id = 'djs-gate-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function shell(inner) {
    var box = document.createElement('div');
    box.className = 'djs-gate';
    box.id = 'djsGate';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = inner;
    document.body.appendChild(box);
    watchViewport();
    fitGate();
    setTimeout(fitGate, 150);
    return box;
  }

  function answer(box, inputSel, btnSel, check) {
    var err = box.querySelector('.dg-err');
    var input = box.querySelector(inputSel);
    function submit() {
      var v = String(input.value || '').trim();
      var r = check(v);
      if (r === true) { err.textContent = ''; location.reload(); return; }
      err.textContent = r;
      input.value = '';
      try { input.focus(); } catch (e) {}
    }
    box.querySelector(btnSel).addEventListener('click', submit);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    });
    /* 키보드가 올라오는 순간 입력칸이 가려지지 않게 보이는 영역 가운데로 당긴다 */
    input.addEventListener('focus', function () {
      fitGate();
      setTimeout(function () {
        try { input.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        catch (e) { try { input.scrollIntoView(); } catch (e2) {} }
      }, 280);
    });
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 80);
  }

  /* 1단계 차단 — 카카오톡 전용 */
  function mountBlocked() {
    useCss();
    var box = shell(
      '<div class="dg-top">' +
        '<div class="dg-mark" aria-hidden="true">🔒</div>' +
        '<h1>🔒 카카오톡 전용 링크로만 접속할 수 있는 비공개 앱입니다.</h1>' +
        '<p class="dg-sub">공유받은 <b>카카오톡 링크</b>를 눌러 들어와 주세요.<br>' +
          '일반 브라우저 주소창이나 바탕화면 바로가기로는 열리지 않습니다.</p>' +
        '<div class="dg-legal">' + LEGAL_COPY + '</div>' +
        '<div class="dg-tag">PRIVATE · KAKAOTALK ONLY</div>' +
      '</div>' +
      '<div class="dg-foot">' +
        '<div class="dg-admin">' +
          '<input id="dgPin" type="password" inputmode="numeric" maxlength="6" autocomplete="off" ' +
            'spellcheck="false" placeholder="관리자 PIN" aria-label="관리자 PIN">' +
          '<button id="dgGo" type="button">입장</button>' +
        '</div>' +
        '<div class="dg-err"></div>' +
        '<div class="dg-note">앱 운영자(관리자)만 PIN으로 입장할 수 있습니다.</div>' +
        '<div class="dg-brand">돈줄스캐너 · DONJULSCANNER</div>' +
      '</div>'
    );
    answer(box, '#dgPin', '#dgGo', function (v) {
      var d = v.replace(/\D/g, '');
      if (d.length < 4) return '관리자 PIN을 입력해 주세요.';
      if (d !== PIN) return 'PIN이 올바르지 않습니다.';
      ssSet(K_PASS, CFG_TOKEN);          // 이 창(세션)에서만
      ssSet(K_ROOM, roomPw());           // 관리자는 2차 잠금도 함께 통과
      return true;
    });
  }

  /* 2단계 차단 — 방 입장 비밀번호 */
  function mountRoom() {
    useCss();
    var box = shell(
      '<div class="dg-top">' +
        '<div class="dg-mark" aria-hidden="true">🔐</div>' +
        '<h1>🔒 방 입장 비밀번호를 입력하세요</h1>' +
        '<p class="dg-sub">방 공지에 있는 <b>비밀번호</b>를 넣으면 앱이 열립니다.<br>' +
          '비밀번호는 이 창을 닫으면 다시 물어봅니다.</p>' +
        '<div class="dg-tag">ROOM LOCK · STEP 2 / 2</div>' +
      '</div>' +
      '<div class="dg-foot">' +
        '<div class="dg-legal">' + LEGAL_COPY + '</div>' +
        '<div class="dg-admin">' +
          '<input id="dgRoom" type="password" inputmode="numeric" maxlength="8" autocomplete="off" ' +
            'spellcheck="false" placeholder="방 비밀번호" aria-label="방 입장 비밀번호">' +
          '<button id="dgRoomGo" type="button">입장</button>' +
        '</div>' +
        '<div class="dg-err"></div>' +
        '<div class="dg-note">비밀번호를 모르시면 방 운영자에게 문의해 주세요.</div>' +
        '<div class="dg-brand">돈줄스캐너 · DONJULSCANNER</div>' +
      '</div>'
    );
    answer(box, '#dgRoom', '#dgRoomGo', function (v) {
      var d = v.replace(/\D/g, '');
      if (!d) return '방 비밀번호를 입력해 주세요.';
      if (d === PIN) { ssSet(K_ROOM, roomPw()); return true; }   // 관리자 PIN
      if (d === roomPw()) { ssSet(K_ROOM, roomPw()); return true; }
      return '비밀번호가 올바르지 않습니다.';
    });
  }

  function mount() {
    if (document.getElementById('djsGate')) return;
    if (!outerOk) mountBlocked();
    else if (needRoom) mountRoom();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
