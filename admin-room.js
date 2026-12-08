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

  var PIN = String(window.DONJUL_ADMIN_PIN || '100458').replace(/\D/g, '');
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
  function pinOk() {
    var v = digits($('#roomAdminPin') && $('#roomAdminPin').value);
    if (v.length < 4) { note('관리자 PIN을 입력해 주세요.', 'bad'); return false; }
    if (v !== PIN) { note('관리자 PIN이 올바르지 않습니다.', 'bad'); return false; }
    return true;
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
    if (!a || !pinOk()) return;
    var now = $('#roomPwNow');
    if (now) now.textContent = a.roomPw();
    note('방 비밀번호를 표시했습니다.', 'good');
  }

  function save() {
    var a = api();
    if (!a || !pinOk()) return;
    var v = digits($('#roomNewPw') && $('#roomNewPw').value);
    if (!/^\d{4,8}$/.test(v)) { note('새 방 비밀번호는 숫자 4~8자리로 정해 주세요.', 'bad'); return; }
    if (!a.setRoomPw(v)) { note('저장하지 못했습니다.', 'bad'); return; }
    a.setRoomOn(true);
    if ($('#roomNewPw')) $('#roomNewPw').value = '';
    var now = $('#roomPwNow');
    if (now) now.textContent = v;      // 바뀐 값을 바로 보여 준다
    render(false);
    note('방 비밀번호를 ' + v + ' 로 바꿨습니다. 이 브라우저에서는 다음 접속부터 새 비밀번호를 물어봅니다.\n' +
      '방 사람 전부에게 적용하려면 config.js 의 DONJUL_ROOM_PW 값도 ' + v + ' 로 바꿔 다시 올려 주세요.', 'good');
  }

  function toggle() {
    var a = api();
    if (!a || !pinOk()) return;
    var on = !a.roomOn();
    a.setRoomOn(on);
    render(false);
    note(on ? '2차 잠금을 켰습니다. 이제 방 비밀번호를 한 번 더 확인합니다.'
            : '2차 잠금을 껐습니다. (이 브라우저 기준)', on ? 'good' : 'bad');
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
