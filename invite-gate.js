/* 돈줄스캐너 — 카톡 전용 초대 게이트 (독립 웹 전용)
   ─────────────────────────────────────────────────────────
   · ?invite=<TOKEN> 로 들어오면 유효 토큰을 확인하고 이 브라우저에 입장을 기억한다.
   · 유효한 초대가 없으면 앱·설치 배너를 완전히 가리고 차단 화면만 보여 준다.
   · 관리자 PIN(기본 100458)으로는 언제든 들어올 수 있다(대표님 본인용).
   · 초대 코드·켜기/끄기는 관리자 화면(🔒)에서 바꾼다. 값은 이 브라우저 localStorage 에 남는다.
   ※ 실명·연락처는 어디에도 넣지 않는다.
*/
(function () {
  'use strict';
  var CFG_TOKEN = String(window.DONJUL_INVITE || 'donjul-vip-2026');
  var CFG_ON = window.DONJUL_INVITE_ON !== false;
  var K_OK = 'djs.invite.ok', K_TOKEN = 'djs.invite.token', K_OFF = 'djs.invite.off';
  var PIN = String(window.DONJUL_ADMIN_PIN || '100458');

  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function currentToken() {
    var t = ls(K_TOKEN);
    return (t && t.length >= 4) ? t : CFG_TOKEN;
  }
  function isOn() { return CFG_ON && ls(K_OFF) !== '1'; }
  function selfUrl() {
    return location.origin + location.pathname;
  }
  function inviteUrl() {
    return selfUrl() + '?invite=' + encodeURIComponent(currentToken());
  }
  function fromUrl() {
    var m = /[?&]invite=([^&#]+)/.exec(location.search + location.hash);
    return m ? decodeURIComponent(m[1]) : '';
  }
  function cleanUrl() {
    try {
      var q = location.search.replace(/([?&])invite=[^&]*&?/, function (all, lead) {
        return lead === '?' ? (all.charAt(all.length - 1) === '&' ? '?' : '') : '';
      }).replace(/[?&]$/, '');
      history.replaceState(null, '', location.pathname + q + location.hash);
    } catch (e) {}
  }
  function unlocked() { return ls(K_OK) === currentToken(); }

  /* ── 1) 입장 판정 (head 에서 즉시) ─────────────────────── */
  var allow = false;
  if (!isOn()) {
    allow = true;
  } else {
    var t = fromUrl();
    if (t && t === currentToken()) { lsSet(K_OK, t); cleanUrl(); allow = true; }
    else if (unlocked()) allow = true;
  }
  if (!allow) {
    document.documentElement.classList.add('invite-locked');
  }

  /* ── 2) 관리자·화면에서 쓰는 도구 ─────────────────────── */
  window.DJS_INVITE = {
    token: currentToken, url: inviteUrl, isOn: isOn,
    setToken: function (t) { t = String(t || '').trim(); if (t.length >= 4) { lsSet(K_TOKEN, t); lsSet(K_OK, ''); return true; } return false; },
    setOn: function (on) { lsSet(K_OFF, on ? '0' : '1'); },
    unlockStore: function (tok) { lsSet(K_OK, tok || currentToken()); },
    configToken: function () { return CFG_TOKEN; }
  };

  if (allow) return;

  /* ── 3) 차단 화면 ─────────────────────────────────────── */
  var CSS = ''
    + 'html.invite-locked .app,html.invite-locked .tabs,html.invite-locked .foot{display:none!important}'
    + 'html.invite-locked .djs-install,html.invite-locked .preview-note{display:none!important}'
    + 'html.invite-locked body{overflow:hidden}'
    + '.ivg{position:fixed;inset:0;z-index:600;display:flex;flex-direction:column;align-items:center;justify-content:center;'
    + 'padding:calc(34px + env(safe-area-inset-top)) 24px calc(30px + env(safe-area-inset-bottom));text-align:center;'
    + 'background:radial-gradient(85% 55% at 50% 18%,rgba(247,179,43,.12),transparent 62%),#05070a;color:#e9eef4;'
    + 'font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}'
    + '.ivg-mark{width:78px;height:78px;border-radius:22px;display:grid;place-items:center;font-size:34px;'
    + 'border:1px solid rgba(247,179,43,.45);background:linear-gradient(160deg,rgba(247,179,43,.14),transparent 72%);'
    + 'box-shadow:0 24px 60px -34px #f7b32b}'
    + '.ivg h1{font-size:21px;font-weight:800;letter-spacing:-.03em;margin:20px 0 0;line-height:1.45;word-break:keep-all}'
    + '.ivg p{margin:12px 0 0;font-size:13.5px;line-height:1.75;color:#94a3b3;word-break:keep-all;max-width:340px}'
    + '.ivg-note{margin-top:8px;font-size:11px;color:#5f6d7c;font-family:ui-monospace,Menlo,monospace}'
    + '.ivg-admin{margin-top:26px;display:flex;gap:6px;justify-content:center;width:100%;max-width:290px}'
    + '.ivg-admin input{flex:1;min-width:0;background:#111821;border:1px solid #27343f;border-radius:9px;'
    + 'padding:9px 10px;color:#e9eef4;font-family:ui-monospace,Menlo,monospace;font-size:13px;text-align:center;letter-spacing:.28em}'
    + '.ivg-admin button{padding:9px 13px;border-radius:9px;border:1px solid #27343f;background:#0c1117;color:#94a3b3;font-size:12px}'
    + '.ivg-admin button:active{background:#16202b}'
    + '.ivg-err{margin-top:8px;font-size:11.5px;color:#ff5d6c;min-height:14px}'
    + '.ivg-foot{position:absolute;bottom:calc(18px + env(safe-area-inset-bottom));font-size:10px;color:#3d4854;'
    + 'font-family:ui-monospace,Menlo,monospace;letter-spacing:.12em}';

  function mount() {
    var st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);

    var box = document.createElement('div');
    box.className = 'ivg';
    box.innerHTML =
      '<div class="ivg-mark">🔒</div>' +
      '<h1>비공개 초대 전용 앱입니다</h1>' +
      '<p>공유받은 <b style="color:#f7b32b">카톡 전용 링크</b>로 접속해 주세요.<br>' +
      '초대 링크에는 고유 코드가 들어 있어, 그 링크로 들어오면 바로 열립니다.</p>' +
      '<div class="ivg-note">INVITE ONLY · DONJULSCANNER</div>' +
      '<div class="ivg-admin">' +
        '<input id="ivgPin" type="password" inputmode="numeric" maxlength="6" placeholder="관리자 PIN" autocomplete="off">' +
        '<button id="ivgGo">열기</button>' +
      '</div>' +
      '<div class="ivg-err" id="ivgErr"></div>' +
      '<div class="ivg-foot">돈줄스캐너 · 0원 무료 앱</div>';
    document.body.appendChild(box);

    var err = box.querySelector('#ivgErr');
    function go() {
      var v = String(box.querySelector('#ivgPin').value || '').replace(/\D/g, '');
      if (v.length < 4) { err.textContent = '관리자 PIN을 입력해 주세요.'; return; }
      if (v === PIN) {
        lsSet(K_OK, currentToken());
        lsSet(K_OFF, '0');
        document.documentElement.classList.remove('invite-locked');
        box.remove();
        try { window.dispatchEvent(new Event('djs-invite-passed')); } catch (e) {}
      } else {
        err.textContent = 'PIN이 올바르지 않습니다.';
      }
    }
    box.querySelector('#ivgGo').addEventListener('click', go);
    box.querySelector('#ivgPin').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); go(); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
