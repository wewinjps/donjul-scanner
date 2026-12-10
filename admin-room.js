/* 돈줄스캐너 — 관리자 화면: 방 입장 비밀번호(2차 잠금) 제어
   ─────────────────────────────────────────────────────────
   · 현재 방 비밀번호 보기(관리자 PIN 필요 · 기본은 가림)
   · 방 비밀번호 변경(숫자 4~8자리)
   · 2차 잠금 켜기/끄기
   여기서 바꾼 값은 이 브라우저에만 적용된다. 모두에게 적용하려면 config.js 의
   DONJUL_ROOM_PW 값을 바꿔 다시 배포한다.
*/
(function () {
  'use strict';

  var SEC = window.DONJUL_SEC || {};
  var SALT = String(SEC.salt || 'ccv2.donjul.7c1f9a4e5b8d2036');
  var ITER_PBK = parseInt(SEC.iterPbk || 200000, 10) || 200000;
  var ITER_JS = parseInt(SEC.iterJs || 3000, 10) || 3000;
  var ADMIN_H = String(SEC.adminHash || ''), ADMIN_J = String(SEC.adminHashJs || '');
  var MASK = '••••';

  function api() { return window.DJS_INVITE || null; }
  function $(s) { return document.querySelector(s); }
  function digits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }

  function note(msg, kind) {
    var el = $('#roomOut');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
    el.className = 'form-note' + (kind ? ' ' + kind : '');
  }
  /* 솔트 + 반복 해시 비교 (평문 PIN 없음) */
  function digest(pw, cb) {
    var s = String(pw == null ? '' : pw).replace(/\s+/g, '');
    var c = window.crypto && window.crypto.subtle;
    function jsHash() {
      var x = SALT + '|' + s;
      for (var i = 0; i < ITER_JS; i++) x = sha256(x);
      return x;
    }
    if (c && window.isSecureContext && window.TextEncoder) {
      c.importKey('raw', new TextEncoder().encode(s), 'PBKDF2', false, ['deriveBits'])
        .then(function (k) { return c.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(SALT), iterations: ITER_PBK, hash: 'SHA-256' }, k, 256); })
        .then(function (b) {
          var a = new Uint8Array(b), h = '';
          for (var i = 0; i < a.length; i++) h += ('0' + a[i].toString(16)).slice(-2);
          cb(!!ADMIN_H && h === ADMIN_H);
        }, function () { cb(!!ADMIN_J && jsHash() === ADMIN_J); });
      return;
    }
    setTimeout(function () { cb(!!ADMIN_J && jsHash() === ADMIN_J); }, 0);
  }
  function pinOk(cb) {
    var v = digits($('#roomAdminPin') && $('#roomAdminPin').value);
    if (v.length < 4) { note('관리자 PIN을 입력해 주세요.', 'bad'); return cb(false); }
    digest(v, function (ok) {
      if (!ok) { note('관리자 PIN이 올바르지 않습니다.', 'bad'); return cb(false); }
      cb(true);
    });
  }
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var mathPow = Math.pow, maxWord = mathPow(2, 32), result = '', words = [], asciiBitLength = ascii.length * 8;
    var hash = sha256.h = sha256.h || [], k = sha256.k = sha256.k || [], primeCounter = k.length;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (var i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, .5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) {
      var j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength);
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), oldHash = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2], a = hash[0], e = hash[4];
        var temp1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var temp2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? 0 : '') + b.toString(16);
      }
    }
    return result;
  }

  function render(mask) {
    var a = api();
    var now = $('#roomPwNow'), st = $('#roomState'), tg = $('#roomToggle');
    if (!now || !a) return;
    if (mask !== false) now.textContent = MASK;
    var on = a.roomOn();
    if (st) {
      st.textContent = on ? '켜짐' : '꺼짐';
      st.className = 'chip ' + (on ? 'on-state' : '');
    }
    if (tg) tg.textContent = on ? '2차 잠금 끄기' : '2차 잠금 켜기';
  }

  function reveal() {
    var a = api();
    if (!a) return;
    pinOk(function (ok) {
      if (!ok) return;
      var now = $('#roomPwNow');
      if (now) now.textContent = a.roomPwMasked ? a.roomPwMasked() : '••••';
      note('보안을 위해 비밀번호는 화면에 표시하지 않습니다. 바꾸려면 새 비밀번호를 입력하세요.', 'good');
    });
  }

  function save() {
    var a = api();
    if (!a) return;
    pinOk(function (ok) {
      if (!ok) return;
      var v = digits($('#roomNewPw') && $('#roomNewPw').value);
      if (!/^\d{4,8}$/.test(v)) { note('새 방 비밀번호는 숫자 4~8자리로 정해 주세요.', 'bad'); return; }
      if (!a.setRoomPw(v, function () {
        a.setRoomOn(true);
        if ($('#roomNewPw')) $('#roomNewPw').value = '';
        var now = $('#roomPwNow');
        if (now) now.textContent = '••••';
        render(true);
        note('방 비밀번호를 바꿨습니다(해시로만 저장). 이 브라우저에서는 다음 접속부터 새 비밀번호를 물어봅니다.\n' +
          '방 사람 전부에게 적용하려면 config.js 의 DONJUL_SEC.roomHash 값을 새 비밀번호의 해시로 바꿔 다시 올려 주세요.', 'good');
      })) { note('저장하지 못했습니다.', 'bad'); return; }
    });
  }

  function toggle() {
    var a = api();
    if (!a) return;
    pinOk(function (ok) {
      if (!ok) return;
      var on = !a.roomOn();
      a.setRoomOn(on);
      render(true);
      note(on ? '2차 잠금을 켰습니다. 이제 방 비밀번호를 한 번 더 확인합니다.'
              : '2차 잠금을 껐습니다. (이 브라우저 기준)', on ? 'good' : 'bad');
    });
  }

  function mount() {
    var b;
    if (!api()) return;
    /* 이 화면(2차 잠금 설정)은 독립 웹 빌드에서만 보인다 — 피클 미니앱에서는 숨김 유지 */
    if ((b = document.getElementById('roomBlock'))) b.hidden = false;
    if ((b = $('#roomReveal'))) b.addEventListener('click', reveal);
    if ((b = $('#roomSave'))) b.addEventListener('click', save);
    if ((b = $('#roomToggle'))) b.addEventListener('click', toggle);
    if ((b = $('#roomNewPw'))) b.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); save(); }
    });
    if ((b = $('#roomAdminPin'))) b.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); reveal(); }
    });
    /* 관리자 창을 열 때마다 비밀번호는 다시 가린다 */
    if ((b = $('#btnLock'))) b.addEventListener('click', function () { setTimeout(function () { render(true); }, 50); });
    if ((b = $('#adminClose'))) b.addEventListener('click', function () { render(true); });
    if ((b = $('#adminModal'))) b.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'adminModal') render(true);
    });
    render(true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
