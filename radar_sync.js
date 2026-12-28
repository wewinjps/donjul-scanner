/* ☁️ 돈줄스캐너 레이더 — 선택형(opt-in) 폰 ↔ PC 양방향 원장 동기화 (0원 · 타 앱 영향 0% · 공개 코드 비밀값 0건)
   ══════════════════════════════════════════════════════════════════════════
   · 토큰: localStorage['donjul_radar_sync_token'] 에만 저장(사용자가 직접 붙여넣기/삭제 · 비밀번호형 입력칸)
     → 코드·콘솔·로그·에러·JSON 백업 파일에 토큰을 절대 포함하거나 출력하지 않는다.
   · 원격 파일: GitHub REST contents API 로 wewinjps/donjul-radar-engine 의 data/ledger.json 단일 원장만 읽기/쓰기
     → 타 저장소·타 앱·donjul-api·Render·Aiven 은 절대 건드리지 않는다.
   · 양방향 충돌 안전 규칙:
       ① reset_at 이 더 최신인 쪽이 이긴다 (초기화 전파 / 타 기기 초기화 수신)
       ② reset_at 이 같거나 없으면 updated_at 이 더 최신인 쪽
       ③ 그것도 같으면 total_runs 가 큰 쪽 · 완전히 같으면 none
   · PUT 커밋 메시지: 'chore: sync radar ledger [skip ci]' — Actions 30분 크론 중복 트리거 방지(0원 절약)
   · 409 SHA 충돌 → 자동 재조회 1회 후 재시도 · 401/403 → 한글 권한 안내
   · 자동 푸시: 자본금 반영·초기화·설정 저장 등은 즉시, 연속 가동 중엔 최소 60초 간격 · 수동 버튼은 즉시
   · 토큰이 비어 있으면 아무 요청도 하지 않고 읽기 전용 모드(같은 기기 storage 실시간 동기화 + JSON 백업/복원)로만 동작
*/
(function (global) {
  'use strict';

  var OWNER = 'wewinjps', REPO = 'donjul-radar-engine', FILE = 'data/ledger.json';
  var API_URL = 'https://api.github.com/repos/' + OWNER + '/' + REPO + '/contents/' + FILE;
  var TOKEN_KEY = 'donjul_radar_sync_token';       // 기기 브라우저 전용 키(기본 비어 있음)
  var META_KEY = 'donjul_radar_sync_meta_v1';      // 마지막 동기화 상태 — 토큰은 저장하지 않음
  var COMMIT_MSG = 'chore: sync radar ledger [skip ci]';
  var MIN_PUSH_GAP_MS = 60000;
  var ISSUE_URL = 'https://github.com/settings/personal-access-tokens/new';

  function lsGetJson(k, fb) { try { var v = global.localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } }
  function lsSetJson(k, v) { try { global.localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

  /* ── 토큰 (이 기기 브라우저에만 · 평문 하드코딩 0건) ───────────────────── */
  function getToken() { try { return String(global.localStorage.getItem(TOKEN_KEY) || '').trim(); } catch (e) { return ''; } }
  function setToken(t) {
    var v = String(t == null ? '' : t).trim();
    if (!v) return false;
    try { global.localStorage.setItem(TOKEN_KEY, v); return true; } catch (e) { return false; }
  }
  function clearToken() { try { global.localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  function hasToken() { return !!getToken(); }

  /* ── 마지막 동기화 상태 (토큰 절대 미포함) ─────────────────────────────── */
  function getMeta() { return lsGetJson(META_KEY, {}) || {}; }
  function setMeta(m) { lsSetJson(META_KEY, m || {}); }

  /* ── base64 (UTF-8 한글 안전) ──────────────────────────────────────────── */
  function b64Encode(str) {
    str = String(str == null ? '' : str);
    if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
      var bytes = new TextEncoder().encode(str), bin = '', CH = 0x8000;
      for (var i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
      return btoa(bin);
    }
    return btoa(unescape(encodeURIComponent(str)));
  }
  function b64Decode(b64) {
    var s = String(b64 || '').replace(/\s+/g, '');
    if (typeof TextDecoder !== 'undefined' && typeof atob === 'function') {
      var bin = atob(s), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder('utf-8').decode(bytes);
    }
    return decodeURIComponent(escape(atob(s)));
  }

  function ts(v) { var t = Date.parse(v || 0); return isNaN(t) ? 0 : t; }

  /* ── 충돌 판정: 'push' | 'pull' | 'none' ──────────────────────────────── */
  function decide(local, remote) {
    var hasR = !!(remote && remote.schema), hasL = !!(local && local.schema);
    if (!hasR && !hasL) return 'none';
    if (!hasR) return 'push';
    if (!hasL) return 'pull';
    var lr = ts(local.reset_at), rr = ts(remote.reset_at);
    if (lr > rr) return 'push';       // ① 로컬 초기화가 더 최신 → 초기화를 원격에 전파
    if (rr > lr) return 'pull';       // ① 타 기기 초기화가 더 최신 → 로컬을 초기화 상태로 교체
    var lu = ts(local.updated_at), ru = ts(remote.updated_at);
    if (lu > ru) return 'push';
    if (ru > lu) return 'pull';
    var lc = Number(local.total_runs) || 0, rc = Number(remote.total_runs) || 0;
    if (lc > rc) return 'push';
    if (rc > lc) return 'pull';
    return 'none';
  }

  /* ── HTTP ──────────────────────────────────────────────────────────────── */
  function headers(token) {
    return {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json'
    };
  }
  function httpError(status) {
    var msg;
    if (status === 401 || status === 403) msg = '토큰 권한 또는 만료를 확인해 주세요 (HTTP ' + status + ' · Repository Contents: Read and write 필요)';
    else if (status === 404) msg = '저장소의 data/ledger.json 을 찾을 수 없습니다 (HTTP 404) — 토큰 Repository access 를 확인해 주세요';
    else if (status === 409) msg = '원격 파일이 그 사이 바뀌었습니다 (HTTP 409 SHA 충돌)';
    else if (status === 422) msg = '원격 파일 형식 오류 (HTTP 422)';
    else msg = 'GitHub 요청 실패 (HTTP ' + status + ')';
    var e = new Error(msg); e.status = status; return e;
  }
  function getRemote(token, fetchImpl) {
    var f = fetchImpl || (typeof global.fetch === 'function' ? global.fetch : null);
    if (!f) return Promise.reject(new Error('fetch 를 사용할 수 없습니다'));
    return f(API_URL + '?ref=main&ts=' + Date.now(), { method: 'GET', headers: headers(token), cache: 'no-store' })
      .then(function (r) {
        if (r.status === 404) return { sha: null, ledger: null, missing: true };
        if (!r.ok) throw httpError(r.status);
        return r.json().then(function (j) {
          var led = null;
          try { led = JSON.parse(b64Decode(j && j.content)); } catch (e) { led = null; }
          return { sha: (j && j.sha) || null, ledger: led };
        });
      });
  }
  function putRemote(token, ledgerObj, sha, fetchImpl) {
    var f = fetchImpl || (typeof global.fetch === 'function' ? global.fetch : null);
    if (!f) return Promise.reject(new Error('fetch 를 사용할 수 없습니다'));
    var body = { message: COMMIT_MSG, content: b64Encode(JSON.stringify(ledgerObj, null, 1)), branch: 'main' };
    if (sha) body.sha = sha;
    return f(API_URL, { method: 'PUT', headers: headers(token), body: JSON.stringify(body) })
      .then(function (r) {
        if (!r.ok) throw httpError(r.status);
        return r.json().catch(function () { return {}; }).then(function (j) {
          return { sha: (j && j.content && j.content.sha) || null, commit: (j && j.commit && j.commit.sha) || null };
        });
      });
  }

  function writeMeta(action, res, err, token) {
    var m = getMeta();
    m.last_attempt_at = new Date().toISOString();
    m.last_action = action;
    if (err) {
      var msg = String((err && err.message) || err);
      if (token) msg = msg.split(token).join('***');   // 토큰이 메시지에 섞여도 절대 저장/노출 0
      m.last_status = 'error'; m.last_error = msg.slice(0, 160);
    } else {
      m.last_status = 'ok'; m.last_error = null; m.last_ok_at = m.last_attempt_at;
      m.last_done_action = (res && res.action) || action;
    }
    setMeta(m);
    return m;
  }

  /* ── 핵심: 한 번 동기화 (GET → decide → PUT 또는 pull) ─────────────────── */
  function syncNow(opts) {
    opts = opts || {};
    var token = String(opts.token || '').trim();
    if (!token) return Promise.resolve({ ok: false, skipped: true, reason: 'no_token', action: 'none' });
    var local = opts.localLedger || null;
    var attempt = 0;
    function once() {
      attempt++;
      return getRemote(token, opts.fetchImpl).then(function (rem) {
        var action = decide(local, rem.ledger);
        if (action === 'pull') {
          var r = { ok: true, action: 'pull', ledger: rem.ledger, sha: rem.sha, attempts: attempt };
          writeMeta('pull', r, null, token); return r;
        }
        if (action === 'push') {
          return putRemote(token, local, rem.sha, opts.fetchImpl).then(function (res) {
            var r2 = { ok: true, action: 'push', sha: res.sha, commit: res.commit, attempts: attempt };
            writeMeta('push', r2, null, token); return r2;
          });
        }
        var r3 = { ok: true, action: 'none', sha: rem.sha, attempts: attempt };
        writeMeta('none', r3, null, token); return r3;
      }).catch(function (e) {
        if (e && e.status === 409 && attempt < 2) return once();   // SHA 충돌 → 1회 자동 재조회 후 재시도
        writeMeta('error', null, e, token);
        throw e;
      });
    }
    return once();
  }

  /* ── 상태 문구 ─────────────────────────────────────────────────────────── */
  function stateText(meta, hasTok, extra) {
    if (extra === 'syncing') return '☁️ 동기화 중…';
    if (!hasTok) return '○ 토큰 없음 — 읽기 전용 모드 (같은 기기 실시간 동기화 · JSON 백업/복원 사용 가능)';
    var m = meta || {};
    if (m.last_status === 'error') return '⚠️ 토큰 저장됨 · 마지막 동기화 실패: ' + (m.last_error || '오류');
    if (m.last_ok_at) {
      var when = String(m.last_ok_at).replace('T', ' ').slice(0, 19);
      var act = m.last_done_action === 'push' ? '푸시(원격 저장)' : m.last_done_action === 'pull' ? '풀(원격 받기)' : '변경 없음';
      return '✅ 토큰 저장됨 · 마지막 동기화 ' + when + ' (' + act + ')';
    }
    return '✅ 토큰 저장됨 · 아직 동기화 전 — [☁️ 지금 양방향 동기화]를 누르면 바로 맞춥니다';
  }

  /* ── Syncer: 자동 푸시(즉시 / 60초 디바운스) + 수동 실행 ──────────────── */
  function createSyncer(opts) {
    opts = opts || {};
    var busy = false, timer = null, lastPushAt = Number(opts.lastPushAt || 0), lastTryAt = 0;
    function notify(msg) { try { if (typeof opts.notify === 'function') opts.notify(msg); } catch (e) {} }
    function refreshState(extra) { try { if (typeof opts.onState === 'function') opts.onState(getMeta(), hasToken(), extra); } catch (e) {} }
    function run(manual) {
      var token = getToken();
      if (!token) {
        if (manual) notify('☁️ 토큰이 없어 읽기 전용 모드입니다 — 같은 기기(같은 브라우저)는 실시간 자동 동기화, 다른 기기는 JSON 백업/복원 또는 토큰 등록 후 양방향 동기화');
        refreshState();
        return Promise.resolve({ ok: false, skipped: true, reason: 'no_token', action: 'none' });
      }
      if (busy) { if (manual) notify('☁️ 동기화가 이미 진행 중입니다…'); return Promise.resolve({ ok: false, busy: true }); }
      busy = true; lastTryAt = Date.now(); refreshState('syncing');
      return syncNow({ token: token, localLedger: opts.getLedger ? opts.getLedger() : null, fetchImpl: opts.fetchImpl })
        .then(function (res) {
          busy = false;
          if (res.action === 'pull' && res.ledger && opts.applyPulled) opts.applyPulled(res.ledger, res);
          if (res.action === 'push') lastPushAt = Date.now();
          var tx = res.action === 'push' ? '☁️ 양방향 동기화 — 이 기기 원장을 원격에 저장(푸시)했습니다 [skip ci]'
            : res.action === 'pull' ? '☁️ 양방향 동기화 — 원격 원장을 이 기기로 받아 화면을 갱신했습니다(풀)'
            : '☁️ 양방향 동기화 — 원격과 이 기기 원장이 이미 같습니다';
          notify(tx); refreshState();
          try { if (typeof opts.onSynced === 'function') opts.onSynced(res); } catch (e0) {}
          return res;
        }, function (e) {
          busy = false;
          notify('☁️ 동기화 실패: ' + String((e && e.message) || e));
          refreshState();
          try { if (typeof opts.onError === 'function') opts.onError(e); } catch (e0) {}
          return { ok: false, action: 'error', error: String((e && e.message) || e) };
        });
    }
    /* mode: 'now' = 의미 있는 변경 즉시 1회(3초 내 연속은 병합) · 'debounce' = 최소 60초 간격 */
    function schedule(mode) {
      if (!getToken()) return null;
      clearTimeout(timer); timer = null;
      if (mode === 'now') {
        var waitNow = Math.max(0, 3000 - (Date.now() - lastTryAt));
        timer = setTimeout(function () { timer = null; run(false); }, waitNow);
        return null;
      }
      var wait = Math.max(0, (Number(opts.minGapMs) || MIN_PUSH_GAP_MS) - (Date.now() - lastPushAt));
      timer = setTimeout(function () { timer = null; run(false); }, wait);
      return null;
    }
    return { run: run, runNow: function () { return run(true); }, schedule: schedule, refreshState: refreshState, isBusy: function () { return busy; } };
  }

  /* ── UI 패널 바인딩 (토큰 입력칸은 비밀번호형 · 값은 절대 로그/토스트에 안 찍음) ── */
  function byId(id) { return (global.document && global.document.getElementById) ? global.document.getElementById(id) : null; }
  function el(x) { return (typeof x === 'string') ? byId(x) : x; }
  function bindPanel(opts) {
    opts = opts || {};
    var elT = opts.tokenInput ? el(opts.tokenInput) : byId('syncToken');
    var elSave = opts.saveBtn ? el(opts.saveBtn) : byId('syncSaveToken');
    var elClear = opts.clearBtn ? el(opts.clearBtn) : byId('syncClearToken');
    var elNow = opts.nowBtn ? el(opts.nowBtn) : byId('btnSyncNow');
    function notify(m) { try { if (typeof opts.notify === 'function') opts.notify(m); } catch (e) {} }
    function state() { try { if (typeof opts.onState === 'function') opts.onState(getMeta(), hasToken()); } catch (e) {} }
    if (elSave) elSave.addEventListener('click', function () {
      var v = String((elT && elT.value) || '').trim();
      if (!v) { notify('토큰 입력칸이 비어 있습니다'); return; }
      if (/\s/.test(v) || v.length < 20) { notify('토큰 형식이 올바르지 않습니다 — 붙여넣은 값을 확인해 주세요'); return; }
      if (!setToken(v)) { notify('토큰을 저장하지 못했습니다 (브라우저 저장소 차단)'); return; }
      if (elT) elT.value = '';   // 화면에 토큰을 남기지 않는다
      notify('🔐 토큰을 이 기기 브라우저에만 저장했습니다 — 곧 바로 양방향 동기화를 시작합니다');
      state();
      if (opts.syncer) opts.syncer.run(false);
    });
    if (elClear) elClear.addEventListener('click', function () {
      if (!global.confirm('이 기기에 저장된 동기화 토큰을 삭제할까요?\n(원격 원장·다른 기기는 그대로 · 이후 이 기기는 읽기 전용 모드)')) return;
      clearToken();
      if (elT) elT.value = '';
      notify('토큰을 삭제했습니다 — 이 기기는 서버 원장 읽기 전용 모드입니다');
      state();
    });
    if (elNow) elNow.addEventListener('click', function () { if (opts.syncer) opts.syncer.runNow(); });
    state();
  }

  var API = {
    OWNER: OWNER, REPO: REPO, FILE: FILE, API_URL: API_URL, TOKEN_KEY: TOKEN_KEY, META_KEY: META_KEY,
    COMMIT_MSG: COMMIT_MSG, MIN_PUSH_GAP_MS: MIN_PUSH_GAP_MS, ISSUE_URL: ISSUE_URL,
    getToken: getToken, setToken: setToken, clearToken: clearToken, hasToken: hasToken,
    getMeta: getMeta, setMeta: setMeta,
    b64Encode: b64Encode, b64Decode: b64Decode,
    decide: decide, getRemote: getRemote, putRemote: putRemote, syncNow: syncNow, stateText: stateText,
    createSyncer: createSyncer, bindPanel: bindPanel
  };
  global.DJR_SYNC = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
