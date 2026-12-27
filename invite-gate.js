/* 돈줄스캐너 — 2중 잠금 게이트 (독립 웹 전용)
   ─────────────────────────────────────────────────────────
   1단계 · 카카오톡 인앱 전용
     · 카카오톡 안에서 ?invite=<TOKEN> 링크를 눌렀을 때만 통과
       (주소 invite == DONJUL_INVITE  AND  userAgent 에 KAKAOTALK, 대소문자 무관)
     · 그 밖(일반 브라우저 주소창, 주소 복사, 바탕화면 바로가기, ?invite 없음)은 차단 화면만.
   2단계 · 방 입장 비밀번호
     · 1단계를 통과해도 바로 열리지 않고 "🔒 방 입장 비밀번호를 입력하세요" 화면을 한 번 더 띄운다.
     · 기본 방 비밀번호는 해시(DONJUL_SEC.roomHash)로만 둔다. 관리자 화면에서 이 브라우저 기준으로 바꿀 수 있다.
   3 · 관리자 PIN(해시 검증)은 어느 화면에서든 통과한다(대표님 본인용).
   ※ 통과 기록은 sessionStorage 에만 남는다(창/탭을 닫으면 초기화). localStorage 영구 저장 없음.
   ※ 실명·연락처는 어디에도 넣지 않는다.
*/
(function () {
  'use strict';

  /* ── 설정 (평문 PIN 없음 — 솔트 + 반복 해시로만 비교) ───── */
  var SEC = window.DONJUL_SEC || {};
  var SALT = String(SEC.salt || 'ccv2.donjul.7c1f9a4e5b8d2036');
  var ITER_PBK = parseInt(SEC.iterPbk || 200000, 10) || 200000;
  var ITER_JS = parseInt(SEC.iterJs || 3000, 10) || 3000;
  var ADMIN_H = String(SEC.adminHash || ''), ADMIN_J = String(SEC.adminHashJs || '');
  var ROOM_H = String(SEC.roomHash || ''), ROOM_J = String(SEC.roomHashJs || '');
  var CFG_TOKEN = String(window.DONJUL_INVITE || 'donjul-vip-2026');
  var CFG_ROOM_ON = window.DONJUL_ROOM_ON !== false;
  var MAXFAIL = 5, LOCKMS = 15 * 60 * 1000, IDLEMS = 15 * 60 * 1000;

  /* ── 해시 도구 ─────────────────────────────────────────── */
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var mathPow = Math.pow, maxWord = mathPow(2, 32), result = "", words = [], asciiBitLength = ascii.length * 8;
    var hash = sha256.h = sha256.h || [], k = sha256.k = sha256.k || [], primeCounter = k.length;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (var i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, .5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += "\x80";
    while (ascii.length % 64 - 56) ascii += "\x00";
    for (i = 0; i < ascii.length; i++) {
      var j = ascii.charCodeAt(i);
      if (j >> 8) return "";
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength);
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), oldHash = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var temp1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] +
            (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var temp2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? 0 : "") + b.toString(16);
      }
    }
    return result;
  }
  function hexbuf(buf) {
    var a = new Uint8Array(buf), h = "";
    for (var i = 0; i < a.length; i++) h += ("0" + a[i].toString(16)).slice(-2);
    return h;
  }
  function jsHash(pw) {
    var x = SALT + "|" + String(pw);
    for (var i = 0; i < ITER_JS; i++) x = sha256(x);
    return x;
  }
  function digest(pw, hHex, jHex, cb) {
    var s = String(pw == null ? "" : pw).replace(/\s+/g, "");
    var c = window.crypto && window.crypto.subtle;
    if (c && window.isSecureContext && window.TextEncoder) {
      try {
        c.importKey("raw", new TextEncoder().encode(s), "PBKDF2", false, ["deriveBits"]).then(function (k) {
          return c.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(SALT), iterations: ITER_PBK, hash: "SHA-256" }, k, 256);
        }).then(function (b) { cb(!!hHex && hexbuf(b) === hHex); },
                function () { cb(!!jHex && jsHash(s) === jHex); });
        return;
      } catch (e) {}
    }
    setTimeout(function () { cb(!!jHex && jsHash(s) === jHex); }, 0);
  }
  function pinHash(pw, cb) { digest(pw, ADMIN_H, ADMIN_J, cb); }

  /* ── 무작위 대입 방어 (이 브라우저 · 관리자 PIN) ─────────── */
  var K_SEC = 'djs.sec';
  function secGet() { try { var j = JSON.parse(lsGet(K_SEC) || '{}'); return (j && typeof j === 'object') ? j : {}; } catch (e) { return {}; } }
  function secSet(o) { try { lsSet(K_SEC, JSON.stringify(o)); } catch (e) {} }
  function num(v) { var n = parseInt(v, 10); return isFinite(n) && n > 0 ? n : 0; }
  function lockLeft() { return Math.max(0, num(secGet().u) - Date.now()); }
  function clock(ms) { ms = Math.max(0, ms | 0); var m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000); return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  function pushLog(o, kind, note) {
    var log = Array.isArray(o.log) ? o.log : [];
    log.unshift({ t: new Date().toISOString(), k: kind, f: num(o.f), n: String(note || '') });
    o.log = log.slice(0, 10);
  }
  function secFail() {
    var o = secGet(), f = num(o.f) + 1, ms = 0;
    o.f = f;
    if (f >= MAXFAIL) {
      var r = num(o.r) + 1;
      ms = Math.min(240 * 60000, LOCKMS * Math.pow(2, r - 1));
      o.r = r; o.u = Date.now() + ms; o.f = 0;
      pushLog(o, 'lock', Math.round(ms / 60000) + '분 잠금');
    } else pushLog(o, 'fail', '실패 ' + f + '회');
    secSet(o);
    return ms;
  }
  function secOk() { var o = secGet(); o.f = 0; o.u = 0; pushLog(o, 'ok', '인증'); secSet(o); }
  function secLogText(n) {
    var l = secGet().log;
    if (!Array.isArray(l) || !l.length) return '침입 시도 기록 없음';
    return l.slice(0, n || 3).map(function (e) {
      var d = new Date(String(e.t || '')), when = isNaN(d.getTime()) ? '' : ((d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2));
      var tag = e.k === 'lock' ? '🔒 잠금' : (e.k === 'ok' ? '✅ 인증' : '❌ 실패');
      return when + ' ' + tag + (e.n ? ' · ' + e.n : '');
    }).join('\n');
  }

  /* ── 세션: 통과 표시는 이 창(sessionStorage)에만, 15분이면 만료 ── */
  function sessStamp() { return String(Date.now()); }
  function roomMarker(h) { return 'ok.' + String(h).slice(0, 12); }
  function sessionAlive(k, marker) {
    try {
      var v = sessionStorage.getItem(k);
      if (!v) return false;
      var p = v.split('|');
      if (p[0] !== marker) return false;
      return (Date.now() - num(p[1])) < IDLEMS;
    } catch (e) { return false; }
  }
  function sessionSet(k, marker) { try { sessionStorage.setItem(k, marker + '|' + sessStamp()); } catch (e) {} }
  /* sessionStorage 는 창을 닫으면 브라우저가 비운다(새로고침에는 유지). */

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

  /* 방 비밀번호는 해시만 다룬다. 관리자 화면에서 바꾼 값은 이 브라우저에 해시로 저장. */
  function roomTarget() {
    try {
      var j = JSON.parse(lsGet(K_RPW) || '{}');
      if (j && j.h) return { h: String(j.h), j: String(j.j || '') };
    } catch (e) {}
    return { h: ROOM_H, j: ROOM_J };
  }
  function roomMarkerNow() { return roomMarker(roomTarget().h); }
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
    sessionSet(K_PASS, CFG_TOKEN);     // 이 창(세션)에서만 기억
    cleanUrl();
  }
  var outerOk = sessionAlive(K_PASS, CFG_TOKEN);
  var roomOk = sessionAlive(K_ROOM, roomMarkerNow());
  var needRoom = outerOk && roomOn() && !roomOk;

  if (!outerOk || needRoom) document.documentElement.classList.add('djs-locked');

  /* ── 관리자·앱 화면이 쓰는 도구 ─────────────────────────── */
  /* 다른 스크립트(bridge.js 등)도 같은 해시 규칙으로 관리자 PIN을 확인할 수 있게 열어 둔다 */
  window.DJS_PIN_CHECK = function (pw, cb) { pinHash(pw, cb); };
  window.DJS_INVITE = {
    token: function () { return CFG_TOKEN; },
    url: inviteUrl,
    isOn: function () { return true; },              // 카톡 전용은 항상 켜짐(끄기 없음)
    setToken: function () { return false; },         // 코드는 config.js 에서만 바꾼다
    setOn: function () {},
    unlockStore: function () {},
    configToken: function () { return CFG_TOKEN; },

    /* 2차 잠금(방 입장 비밀번호) — 관리자 화면용 */
    roomPw: function () { return null; },            /* 평문은 보관하지 않는다 */
    roomPwMasked: function () { return '••••'; },
    roomOn: roomOn,
    configRoomPw: function () { return null; },
    setRoomPw: function (v, cb) {
      v = String(v || '').replace(/\D/g, '');
      if (!/^\d{4,8}$/.test(v)) return false;
      try {
        if (window.crypto && window.crypto.subtle && window.isSecureContext) {
          digest(v, null, null, function () {});
        }
      } catch (e) {}
      /* 두 방식의 해시를 함께 저장한다(보안 화면에서 PBKDF2, 미지원 화면에서 반복 SHA-256) */
      var done = function (h, j) {
        try { lsSet(K_RPW, JSON.stringify({ h: h, j: j })); } catch (e) {}
        try { sessionStorage.removeItem(K_ROOM); } catch (e) {}
        if (typeof cb === 'function') cb();
      };
      var c = window.crypto && window.crypto.subtle;
      if (c && window.isSecureContext && window.TextEncoder) {
        c.importKey('raw', new TextEncoder().encode(v), 'PBKDF2', false, ['deriveBits'])
          .then(function (k) { return c.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(SALT), iterations: ITER_PBK, hash: 'SHA-256' }, k, 256); })
          .then(function (b) { done(hexbuf(b), jsHash(v)); }, function () { done('', jsHash(v)); });
      } else done('', jsHash(v));
      return true;
    },
    setRoomOn: function (on) {
      lsSet(K_ROFF, on ? '0' : '1');
      if (!on) sessionSet(K_ROOM, roomMarkerNow()); else { try { sessionStorage.removeItem(K_ROOM); } catch (e) {} }
    }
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
    + '.djs-gate .dg-log{font-size:10px;color:#4d5a68;line-height:1.55;white-space:pre-wrap;text-align:center;margin-top:3px;font-family:ui-monospace,Menlo,monospace}'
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
    if (lockLeft() > 0) {
      var inEl = box.querySelector('input'), btEl = box.querySelector('button');
      /* 첫 버튼은 ✕/입장 등 화면마다 다르므로 입력칸만 잠근다 */
      if (inEl) { inEl.disabled = true; inEl.placeholder = '잠김 ' + clock(lockLeft()); }
      var er = box.querySelector('.dg-err');
      if (er) er.textContent = '보안 잠금 중입니다 · ' + clock(lockLeft()) + ' 후 다시 시도';
      var t = setInterval(function () {
        var l = lockLeft();
        if (!document.getElementById('djsGate')) { clearInterval(t); return; }
        if (l <= 0) { clearInterval(t); location.reload(); return; }
        if (inEl) inEl.placeholder = '잠김 ' + clock(l);
        if (er) er.textContent = '보안 잠금 중입니다 · ' + clock(l) + ' 후 다시 시도';
      }, 1000);
    }
    watchViewport();
    fitGate();
    setTimeout(fitGate, 150);
    return box;
  }

  function lockUI() {
    var box = document.getElementById('djsGate');
    if (!box) return;
    var left = lockLeft();
    var inp = box.querySelector('#djsPin'), er = box.querySelector('.dg-err');
    if (!inp) return;
    if (left > 0) {
      inp.disabled = true;
      inp.placeholder = '잠김 ' + clock(left);
      if (er) er.textContent = '보안 잠금 중입니다 · ' + clock(left) + ' 후 다시 시도';
      if (!box._lockT) {
        box._lockT = setInterval(function () {
          var l = lockLeft();
          if (!document.getElementById('djsGate')) { clearInterval(box._lockT); return; }
          if (l <= 0) { clearInterval(box._lockT); location.reload(); return; }
          inp.placeholder = '잠김 ' + clock(l);
          if (er) er.textContent = '보안 잠금 중입니다 · ' + clock(l) + ' 후 다시 시도';
        }, 1000);
      }
    }
  }

  function answer(box, inputSel, btnSel, check) {
    var err = box.querySelector('.dg-err');
    var input = box.querySelector(inputSel);
    var busy = false;
    function submit() {
      if (busy) return;
      var v = String(input.value || '').trim();
      if (lockLeft() > 0) { err.textContent = '잠겼습니다 · ' + clock(lockLeft()) + ' 후 다시 시도해 주세요.'; return; }
      busy = true;
      check(v, function (r) {
        busy = false;
        if (r === true) { err.textContent = ''; location.reload(); return; }
        err.textContent = r;
        input.value = '';
        try { input.focus(); } catch (e) {}
      });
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

  /* 지인 모드 — 지인 코드는 서버(/api/auth/passcode)가 검증한다. 관리자 권한은 0.
     통과하면 그 기기의 지인(VIP) 계정 세션을 남기고 앱을 연다. (관리자 코드는 위 pinHash 경로 그대로) */
  function friendEnter(v, cb) {
    var E = window.CPT_ADMIN_ENTRY;
    if (!E || !E.passcode) return cb('');
    try {
      E.passcode(v, 'donjul-scanner').then(function (r) {
        var j = (r && r.body) || {};
        if (!(r && r.status === 200 && j.ok && j.mode === 'friend')) return cb('');
        if (E.enterFriend) { try { E.enterFriend(j, { reload: false }); } catch (e) {} }
        try { localStorage.setItem('djs.friend.v1', '1'); } catch (e) {}
        try { document.body.classList.add('vip-mode', 'friend-mode'); } catch (e) {}
        cb('friend');
      }, function () { cb(''); });
    } catch (e) { cb(''); }
  }

  /* ── 관리자 1회 입장 (2026-12-27) ───────────────────────────────────────────
     #djsPin(또는 방 비밀번호 칸)에 관리자 코드를 한 번만 넣으면
       ① 기존 관리자 해시 검증 ② 서버 /api/auth/passcode 로 실제 관리자 세션 토큰 발급·저장
       ③ X-Desk-Token(PIN 서명 토큰) 발급·저장 → 새로고침 뒤 PIN 재입력 없이 관리자 콘솔이 바로 열린다.
     ※ 코드 원문은 어디에도 저장하지 않는다(토큰만 sessionStorage / cpt.admin.token). */
  var K_AUTO = 'djs.adm.auto.v1';   // 새로고침 직후 1회만 관리자 콘솔 자동 열기(3분)
  var K_DESK = 'djs.desk.tok.v1';   // X-Desk-Token(2시간) — 모의투자·8대 교차분석 요청용
  function gateErr(t) { var e = document.querySelector('#djsGate .dg-err'); if (e) e.textContent = t || ''; }
  function apiBase() { try { return String(window.DONJUL_API || '').replace(/\/+$/, ''); } catch (e) { return ''; } }
  function saveAdminToken(code) {
    var p = null;
    try { if (window.CPT_ADMIN_ENTRY && window.CPT_ADMIN_ENTRY.passcode) p = window.CPT_ADMIN_ENTRY.passcode(code, 'donjul-scanner'); } catch (e) { p = null; }
    if (!p || typeof p.then !== 'function') return Promise.resolve(false);
    return p.then(function (r) {
      var j = (r && r.body) || {};
      if (r && r.status === 200 && j.ok && j.mode === 'admin' && j.token) {
        try { localStorage.setItem('cpt.admin.token', String(j.token)); } catch (e) {}
        try { sessionStorage.setItem('cpt.adm.tok.v1', JSON.stringify({ token: String(j.token), exp: Date.now() + (Number(j.expires_in) || 7200) * 1000 })); } catch (e) {}
        return true;
      }
      return false;
    }, function () { return false; });
  }
  function saveDeskToken(code) {
    var b = apiBase();
    if (!b || !window.fetch) return Promise.resolve(false);
    return fetch(b + '/api/desk/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ pin: String(code) })
    }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (d) {
      if (d && d.ok && d.token) {
        try { sessionStorage.setItem(K_DESK, JSON.stringify({ token: String(d.token), exp: Number(d.exp) || 0 })); } catch (e) {}
        return true;
      }
      return false;
    }).catch(function () { return false; });
  }
  function adminPass(code, enter) {
    gateErr('관리자 확인 중…');
    var finished = false;
    function done() {
      if (finished) return; finished = true;
      try { sessionStorage.setItem(K_AUTO, JSON.stringify({ ok: 1, at: Date.now(), exp: Date.now() + 180000 })); } catch (e) {}
      enter();
    }
    try { setTimeout(done, 12000); } catch (e) {}     // 서버가 느리면(콜드스타트) 로컬 해시 검증만으로 진행
    saveAdminToken(code).then(function () { return saveDeskToken(code); }).then(done, done);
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
          '<input id="djsPin" type="password" inputmode="numeric" maxlength="12" autocomplete="off" ' +
            'spellcheck="false" placeholder="관리자 PIN" aria-label="관리자 PIN">' +
          '<button id="djsPinGo" type="button">입장</button>' +
        '</div>' +
        '<div class="dg-err"></div>' +
        '<div class="dg-note">앱 운영자(관리자)만 PIN으로 입장할 수 있습니다 · 5회 틀리면 15분 잠깁니다.</div>' +
        '<div class="dg-log"></div>' +
        '<div class="dg-brand">돈줄스캐너 · DONJULSCANNER</div>' +
      '</div>'
    );
    answer(box, '#djsPin', '#djsPinGo', function (v, done) {
      var d = v.replace(/\D/g, '');
      if (d.length < 4) return done('관리자 PIN을 입력해 주세요.');
      if (lockLeft() > 0) return done('잠겼습니다 · ' + clock(lockLeft()) + ' 후 다시 시도해 주세요.');
      pinHash(d, function (ok) {
        if (lockLeft() > 0) return done('잠겼습니다 · ' + clock(lockLeft()) + ' 후 다시 시도해 주세요.');
        function enter() {
          secOk();
          sessionSet(K_PASS, CFG_TOKEN);
          sessionSet(K_ROOM, roomMarkerNow());
          done(true);
        }
        if (ok) return adminPass(d, enter);
        friendEnter(v, function (mode) {
          if (mode) return enter();
          var ms = secFail();
          if (ms) { done('PIN을 5회 잘못 입력했습니다. ' + Math.round(ms / 60000) + '분 후 다시 시도해 주세요.'); lockUI(); return; }
          var left = MAXFAIL - num(secGet().f);
          return done('PIN이 올바르지 않습니다. (남은 시도 ' + left + '회)');
        });
      });
    });
    var lg = box.querySelector('.dg-log');
    if (lg) lg.textContent = secLogText(2);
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
          '<input id="djsRoom" type="password" inputmode="numeric" maxlength="8" autocomplete="off" ' +
            'spellcheck="false" placeholder="방 비밀번호" aria-label="방 입장 비밀번호">' +
          '<button id="djsRoomGo" type="button">입장</button>' +
        '</div>' +
        '<div class="dg-err"></div>' +
        '<div class="dg-note">비밀번호를 모르시면 방 운영자에게 문의해 주세요.</div>' +
        '<div class="dg-brand">돈줄스캐너 · DONJULSCANNER</div>' +
      '</div>'
    );
    answer(box, '#djsRoom', '#djsRoomGo', function (v, done) {
      var d = v.replace(/\D/g, '');
      if (!d) return done('방 비밀번호를 입력해 주세요.');
      var t = roomTarget();
      digest(d, t.h, t.j, function (ok) {
        if (ok) { sessionSet(K_ROOM, roomMarkerNow()); return done(true); }
        pinHash(d, function (isAdmin) {
          if (isAdmin) return adminPass(d, function () { sessionSet(K_ROOM, roomMarkerNow()); done(true); });
          friendEnter(v, function (mode) {
            if (mode) { sessionSet(K_PASS, CFG_TOKEN); sessionSet(K_ROOM, roomMarkerNow()); return done(true); }
            var o = secGet(), f = num(o.f) + 1;
            o.f = f;
            if (f >= MAXFAIL * 2) {
              o.f = 0;
              o.u = Date.now() + LOCKMS;
              pushLog(o, 'lock', '방 비밀번호 15분 잠금');
              secSet(o);
              return done('여러 번 잘못 입력했습니다. 15분 후 다시 시도해 주세요.');
            }
            pushLog(o, 'fail', '방 비밀번호 ' + f + '회');
            secSet(o);
            done('비밀번호가 올바르지 않습니다.');
          });
        });
      });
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
