/* 🛰️ 돈줄스캐너 — 독립 24시간 레이더 로컬 엔진 (앱용 · donjul-api 호출 0회)
   ══════════════════════════════════════════════════════════════════════════
   · 데이터: 독립 엔진(donjul-radar-engine)의 data/ledger.json · data/market_snapshot.json 만 읽는다
     (기존 donjul-api · Render · Aiven · nighthawk-command 호출 0회 · 수정 0회)
   · 영구 보존(이중 안전망): localStorage["donjul_radar_ledger_v2"] + 서버 원장 병합 표시
   · 3트랙: [🟢 24시간 상시 가동] / [🔁 N회 연속 가동] / [⏸ 일시정지] + [⚡ 지금 1회]
   · 빠른 간격 프리셋: 즉시(3초) · 10초 · 30초 · 1분 · 5분 · 30분 + 초 단위 직접 입력(2초~360분)
   · 스냅샷 캐시 TTL 25초 — 고속 버스트에서도 외부 시세 폭주 0 · 로컬 시뮬 틱 · 정직한 신선도 표시
   · progress bar · 30일 성과 카드 · JSON 백업/복원 · CSV · 초기화 2중 확인 + 자동 백업
   · 실돈 0원 · 계좌 연동 0건 · 출금 권한 0건 · 투자권유 문구 0건
*/
(function () {
  'use strict';
  var C = window.DJR_CORE;
  if (!C) { try { console.warn('DJR_CORE 없음 — radar_core.js 확인'); } catch (e) {} return; }

  var RUNTIME_KEY = C.KEYS.RUNTIME;              // 홈피·앱 공통 런타임 키(같은 브라우저 같은 origin → 실시간 storage 동기화)
  var TAB_ID = C.tabId();                        // 탭 고유 id — 자동 실행 탭 1개만(중복 실행 방지)
  var SNAP_CACHE_KEY = 'donjul_radar_snapshot_cache_v1';
  var SNAP_TTL_MS = 25000;                         // 스냅샷 캐시 TTL 25초
  var HOME_URL = C.SERVER_URLS.home;

  var S = {
    ledger: null, settings: null, runtime: null, snapshot: null, snapshotFetchedAt: 0, serverLedger: null,
    busy: false, bound: false, initAt: 0, seeded: false, syncer: null
  };

  function $(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function num(v) { var n = Number(v); return (v === null || v === undefined || v === '' || isNaN(n)) ? null : n; }
  function won(v) { var n = num(v); return n == null ? '–' : (Math.round(n).toLocaleString('ko-KR') + '원'); }
  /* 자본금 한국어 표기: 1,000,000 → '100만 원' · 10,000,000 → '1,000만 원' · 100,000,000 → '1억 원' */
  function capKo(v) {
    var n = Math.round(Number(v) || 0);
    if (n <= 0) return '0원';
    if (n % 10000 !== 0) return n.toLocaleString('ko-KR') + '원';
    var eok = Math.floor(n / 100000000), man = Math.round((n % 100000000) / 10000);
    if (eok > 0 && man === 0) return eok.toLocaleString('ko-KR') + '억 원';
    if (eok > 0) return eok.toLocaleString('ko-KR') + '억 ' + man.toLocaleString('ko-KR') + '만 원';
    return man.toLocaleString('ko-KR') + '만 원';
  }
  function pct(v, d) { var n = num(v); return n == null ? '–' : ((n > 0 ? '+' : '') + n.toFixed(d == null ? 2 : d) + '%'); }
  function signCls(v) { var n = num(v); return (n != null && n > 0) ? 'sa-up' : (n != null && n < 0) ? 'sa-down' : 'sa-flat'; }
  function hhmm(iso) { var t = String(iso || ''); return t.length >= 16 ? t.slice(11, 16) : (t || '–'); }
  function mmddhhmm(iso) { var t = String(iso || ''); return t.length >= 16 ? t.slice(5, 10) + ' ' + t.slice(11, 16) : (t || '–'); }
  function fmtInterval(sec) {
    sec = Math.max(2, Math.round(Number(sec) || 0));
    if (sec < 60) return sec + '초';
    var m = Math.floor(sec / 60), r = sec % 60;
    return r ? (m + '분 ' + r + '초') : (m + '분');
  }

  /* ── 앱 전용 가동 상태 저장 ─────────────────────────────────────────── */
  function loadRuntime() {
    var r = C.lsGet(RUNTIME_KEY, null) || {};
    return {
      auto_running: !!r.auto_running, next_run_at: r.next_run_at || null,
      cycle_started_at: r.cycle_started_at || null, cycle_done: Number(r.cycle_done || 0),
      cycle_target: Number(r.cycle_target || 0), heartbeat_at: r.heartbeat_at || null,
      last_trigger: r.last_trigger || null,
      mode: r.mode || ((Number(r.cycle_target || 0) > 0) ? 'burst' : 'infinite'),
      last_completed: r.last_completed || null,
      owner_id: r.owner_id || null, owner_at: r.owner_at || null
    };
  }
  function saveRuntime() { C.lsSet(RUNTIME_KEY, S.runtime); }

  /* ── 설정 ──────────────────────────────────────────────────────────── */
  function settingsFromInputs() {
    var s = C.clone(C.DEFAULT_SETTINGS);
    var runs = parseInt(($('saRuns') || {}).value, 10);
    var intv = parseInt(($('saInterval') || {}).value, 10);
    var pick = parseInt(($('ptMaxPick') || {}).value, 10);
    var up = parseFloat(($('ptTopPct') || {}).value);
    var lo = parseFloat(($('ptStopPct') || {}).value);
    var tr = parseFloat(($('ptTrailPct') || {}).value);
    var mk = ($('ptMarket') || {}).value || 'ALL';
    s.target_runs = (isFinite(runs) && runs >= 0) ? Math.min(9999, runs) : 0;
    s.interval_seconds = (isFinite(intv) && intv >= 2) ? Math.min(21600, intv) : 300;
    s.candidate_count = (isFinite(pick) && pick >= 1) ? Math.min(20, pick) : 6;
    s.upper_pct = (isFinite(up) && up > 0) ? Math.min(30, up) : 5;
    s.lower_pct = (isFinite(lo) && lo < 0) ? Math.max(-30, lo) : -5;
    s.trail_pct = (isFinite(tr) && tr > 0) ? Math.min(20, tr) : 3;
    s.market_scope = (mk === 'KR' || mk === 'US') ? mk : 'ALL';
    var cap = parseFloat(($('saCapital') || {}).value);
    var amt = parseFloat(($('saOrderAmount') || {}).value);
    var op = parseFloat(($('saOrderPct') || {}).value);
    var om = ($('saOrderMode') || {}).value || 'equal';
    s.capital_krw = (isFinite(cap) && cap > 0) ? Math.min(1000000000000, Math.round(cap)) : 10000000;
    s.order_mode = (om === 'amount' || om === 'pct') ? om : 'equal';
    s.order_amount_krw = (isFinite(amt) && amt > 0) ? Math.min(1000000000000, Math.round(amt)) : 1000000;
    s.order_pct = (isFinite(op) && op > 0) ? Math.min(100, Math.round(op * 100) / 100) : 10;
    s.strategy_mode = (($('ptStrategy') || {}).value === 'balanced') ? 'balanced' : 'scalp_flow';
    return C.syncIntervalMinutes(C.normMoneySettings(s));
  }
  function strategyModeText(s) {
    return (s && s.strategy_mode === 'balanced') ? '균형' : '⚡ 단타 수급 우선';
  }
  function applySettingsToInputs(s) {
    if ($('saRuns')) $('saRuns').value = s.target_runs;
    if ($('saInterval')) $('saInterval').value = s.interval_seconds != null ? s.interval_seconds : 300;
    if ($('ptMarket')) $('ptMarket').value = s.market_scope;
    if ($('ptMaxPick')) $('ptMaxPick').value = s.candidate_count;
    if ($('ptTopPct')) $('ptTopPct').value = s.upper_pct;
    if ($('ptStopPct')) $('ptStopPct').value = s.lower_pct;
    if ($('ptTrailPct')) $('ptTrailPct').value = s.trail_pct;
    if ($('saCapital')) $('saCapital').value = s.capital_krw != null ? s.capital_krw : 10000000;
    if ($('saOrderMode')) $('saOrderMode').value = s.order_mode || 'equal';
    if ($('saOrderAmount')) $('saOrderAmount').value = s.order_amount_krw != null ? s.order_amount_krw : 1000000;
    if ($('saOrderPct')) $('saOrderPct').value = s.order_pct != null ? s.order_pct : 10;
    if ($('ptStrategy')) $('ptStrategy').value = (s.strategy_mode === 'balanced') ? 'balanced' : 'scalp_flow';
    renderPresets();
  }
  function renderPresets() {
    var cur = parseInt(($('saInterval') || {}).value, 10);
    document.querySelectorAll('#saPresets [data-sec]').forEach(function (b) {
      b.classList.toggle('on', Number(b.getAttribute('data-sec')) === cur);
    });
    if ($('saIntHint')) $('saIntHint').textContent = fmtInterval(cur || 300);
    var capCur = Math.round(Number(($('saCapital') || {}).value) || 0);
    document.querySelectorAll('#saCapPresets [data-krw]').forEach(function (b) {
      b.classList.toggle('on', Number(b.getAttribute('data-krw')) === capCur);
    });
    var stratCur = ($('ptStrategy') || {}).value === 'balanced' ? 'balanced' : 'scalp_flow';
    document.querySelectorAll('#ptStrategyBtns [data-strategy]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-strategy') === stratCur);
    });
    var upCur = Number(($('ptTopPct') || {}).value), loCur = Number(($('ptStopPct') || {}).value), trCur = Number(($('ptTrailPct') || {}).value);
    document.querySelectorAll('#ptStrategyPresets [data-upper]').forEach(function (b) {
      b.classList.toggle('on', Math.abs(Number(b.getAttribute('data-upper')) - upCur) < 1e-9 &&
        Math.abs(Number(b.getAttribute('data-lower')) - loCur) < 1e-9 && Math.abs(Number(b.getAttribute('data-trail')) - trCur) < 1e-9);
    });
    if ($('ptStrategyHint')) $('ptStrategyHint').textContent = strategyModeText({ strategy_mode: stratCur }) + ' · FLOW(거래량 배수·일변동성·당일 등락률) 비중 확대' + (stratCur === 'scalp_flow' ? ' + 🔥 수급TOP +15점' : '');
    renderCapNote();
  }
  function renderCapNote() {
    var ledCap = S.ledger ? Math.round(Number(S.ledger.capital_krw) || 0) : null;
    var inpCap = Math.round(Number(($('saCapital') || {}).value) || 0);
    var pending = !!(ledCap != null && ledCap > 0 && inpCap > 0 && inpCap !== ledCap);
    var actions = $('saCapActions'), btnA = $('saApplyCapital'), hint = $('saCapHint');
    if (actions) actions.classList.toggle('pending', pending);
    if (btnA) {
      btnA.classList.toggle('hot', pending);
      btnA.classList.toggle('idle', !pending);
      btnA.textContent = pending ? ('💰 ' + capKo(inpCap) + ' 반영하기') : '💰 자본금 반영';
      btnA.setAttribute('aria-label', pending ? ('입력한 시작 자본금 ' + won(inpCap) + ' 반영하기') : '자본금 반영');
    }
    if (hint) {
      if (pending) {
        hint.hidden = false;
        hint.textContent = '⚠️ 아직 반영 전 — 위 [💰 ' + capKo(inpCap) + ' 반영하기]를 눌러야 원장 시작 자본금이 ' + capKo(inpCap) + '으로 바뀝니다. (또는 아래 [🔄 초기화·새로 시작]으로 0회 새 원장)';
      } else { hint.hidden = true; hint.textContent = ''; }
    }
    if ($('saCapNote')) {
      $('saCapNote').style.color = '';
      if (ledCap == null || ledCap <= 0) $('saCapNote').textContent = '원장 시작 자본 –';
      else if (!pending) $('saCapNote').textContent = '✅ 원장 시작 자본 ' + capKo(ledCap) + ' (' + won(ledCap) + ')';
      else {
        $('saCapNote').style.color = 'var(--amber)';
        $('saCapNote').textContent = '반영 대기: ' + capKo(inpCap) + ' (' + won(inpCap) + ') · 차액 ' + ((inpCap - ledCap) > 0 ? '+' : '') + won(inpCap - ledCap);
      }
    }
    if ($('saTopNote')) {
      var topCap = (ledCap && ledCap > 0) ? ledCap : (inpCap > 0 ? inpCap : 10000000);
      $('saTopNote').textContent = '가상 ' + capKo(topCap) + ' · 주문 0건 · 계좌 연동 0건 · 빨강 상승 우위 / 파랑 하락 우위 / 중립 · 진입·정리는 모두 가상 · 점검용(투자 권유 아님)';
    }
    if ($('saCapUsage')) {
      var used = 0;
      try { used = C.jsonBytes(S.ledger || {}) + C.jsonBytes(S.settings || {}) + C.jsonBytes(S.runtime || {}); } catch (e) {}
      var pctv = Math.round(used / (5000 * 1024) * 1000) / 10;
      $('saCapUsage').textContent = '저장 용량 ' + (used / 1024).toFixed(1) + ' KB / 5,000 KB (' + pctv.toFixed(1) + '%) · 자동 압축 ON · 365일 무제한';
    }
  }

  /* ── 입력 설정 그대로 새로 시작(0회 · 현금 100% · 수익률 0.00%) ───────── */
  function orderModeText(s) {
    if (s.order_mode === 'amount') return '1회 매수 금액 ' + won(s.order_amount_krw);
    if (s.order_mode === 'pct') return '자본 대비 ' + s.order_pct + '%';
    return '자동 균등 (자본÷후보 ' + s.candidate_count + ') · 금액 ' + won(s.order_amount_krw) + ' / 비중 ' + s.order_pct + '%';
  }
  function freshSummaryText(s, nc) {
    return '아래 입력 설정 그대로 새로 시작합니다:\n' +
      '· 시작 자본금: ' + won(nc) + ' (' + capKo(nc) + ') — 현금 100%\n' +
      '· 1회 매수: ' + orderModeText(s) + '\n' +
      '· 가동 횟수: ' + (s.target_runs > 0 ? (s.target_runs + '회') : '무한(24시간 상시)') + ' · 실행 간격: ' + fmtInterval(s.interval_seconds) + '\n' +
      '· 시장 범위: ' + (s.market_scope === 'KR' ? '한국장' : s.market_scope === 'US' ? '미국장' : '전체(한국+미국)') + ' · 상단 ' + s.upper_pct + '% / 하단 ' + s.lower_pct + '% / 추적 ' + s.trail_pct + '%';
  }
  function confirmFreshStartSecond(s, nc) {
    var led = S.ledger || {};
    var runs = Number(led.total_runs) || 0, poss = (led.positions || []).length, trades = (led.trades || []).length;
    var second = '⚠️ 마지막 확인입니다. (2/2)\n\n' +
      '새 시작 자본금 ' + won(nc) + ' (' + capKo(nc) + ') · 누적 0회 · 현금 100% · 수익률 0.00%로 초기화합니다.\n' +
      '기존 누적 ' + runs + '회 · 보유 ' + poss + '건 · 체결 ' + trades + '건은 되돌릴 수 없습니다.\n계속할까요?';
    if (!window.confirm(second)) return;
    commitFreshStart(s, nc);
  }
  function commitFreshStart(s, nc) {
    var prev = S.ledger || null;
    var had = !!(prev && ((Number(prev.total_runs) || 0) > 0 || (prev.positions || []).length || (prev.trades || []).length));
    if (had) backupJson();   // 2중 안전 — 초기화 직전 현재 원장 JSON 자동 백업
    var fresh = C.resetLedgerWithCapital(s, prev);
    S.ledger = fresh;
    S.settings = s;
    C.saveSettings(s);
    C.applySettingsToLedger(S.ledger, s);
    C.saveLocalLedger(S.ledger);
    if (S.runtime) { S.runtime.cycle_done = 0; saveRuntime(); }
    refreshFromLedger(); renderCapNote();
    try { if (window.DJS_DESK && window.DJS_DESK.ptLoad) window.DJS_DESK.ptLoad(); } catch (e) {}
    toast('🔄 ' + capKo(nc) + '으로 새로 시작 완료 — 누적 0회 · 현금 100% · 수익률 0.00% (새로고침해도 유지 · reset_at 가드 ON)');
    pushSync('now');
  }
  function resetFreshNow() {
    var s = settingsFromInputs();
    var nc = s.capital_krw;
    var led = S.ledger || {};
    var runs = Number(led.total_runs) || 0, poss = (led.positions || []).length, trades = (led.trades || []).length;
    var first = '⚠️ 입력한 금액으로 초기화하고 새로 시작할까요? (1/2)\n\n' +
      '지금까지 누적 ' + runs + '회 · 보유 종목 ' + poss + '건 · 체결 기록 ' + trades + '건이 모두 초기화되고,\n' +
      '새 원장은 누적 0회 · 현금 100% · 수익률 0.00% 로 새로 시작됩니다.\n\n' +
      freshSummaryText(s, nc) + '\n\n' +
      '기존 기록이 필요하면 먼저 [⬇ JSON 백업]으로 저장해 두세요.\n(확인하면 현재 원장을 JSON으로 자동 백업한 뒤 한 번 더 확인합니다.)';
    if (!window.confirm(first)) return;
    confirmFreshStartSecond(s, nc);
  }
  function offerFreshStartFromShortfall(s, nc, cash, minCapital, holdVal) {
    var led = S.ledger || {};
    var runs = Number(led.total_runs) || 0, poss = (led.positions || []).length, trades = (led.trades || []).length;
    var msg = '⚠️ 현금 부족 — 차액만으로는 감액할 수 없습니다.\n\n' +
      '지금 보유 종목에 약 ' + won(holdVal) + '이(가) 묶여 있고 현금은 ' + won(cash) + '뿐이라(누적 ' + runs + '회 · 보유 ' + poss + '건 · 체결 ' + trades + '건),\n' +
      '기존 기록을 그대로 둔 채 차액만 줄이는 감액은 최소 ' + won(minCapital) + '까지만 가능합니다.\n' +
      '(그대로 줄이면 현금만 0원이 되고 시작 자본금이 작아져 수익률이 가짜로 폭등하므로 차단했습니다)\n\n' +
      '기존 기록을 초기화하고 새 자본금 ' + won(nc) + ' (' + capKo(nc) + ')으로 새로 시작할까요?\n' +
      '· 확인하면 현재 원장을 JSON으로 자동 백업한 뒤 한 번 더 확인을 받습니다.\n' +
      '· 새 원장: 누적 0회 · 현금 100% · 수익률 0.00% · 입력한 설정 그대로 유지';
    if (!window.confirm(msg)) return;
    confirmFreshStartSecond(s, nc);
  }
  function applyCapitalNow() {
    if (!S.ledger) return;
    var s = settingsFromInputs();
    var nc = s.capital_krw;
    var old = Math.round(Number(S.ledger.capital_krw) || 0);
    if (nc === old) { toast('시작 자본금이 이미 ' + capKo(old) + '과 같습니다 — 아래 [🔄 입력 금액으로 초기화·새로 시작]으로 0회 새 원장을 시작할 수 있어요'); return; }
    var diff = nc - old;
    var cash = Math.round(Number(S.ledger.cash_krw) || 0);
    var minCapital = Math.max(1, old - cash);
    if (diff < 0 && nc < minCapital) {
      var holdVal = Math.round(Number((S.ledger.portfolio || {}).investedKrw) || 0);
      offerFreshStartFromShortfall(s, nc, cash, minCapital, holdVal);
      return;
    }
    if (!window.confirm('시작 자본금을 ' + won(old) + ' (' + capKo(old) + ') → ' + won(nc) + ' (' + capKo(nc) + ') 로 반영할까요?\n\n' +
      '기존 현금에 차액(' + (diff > 0 ? '+' : '') + won(diff) + ')만 안전하게 가감합니다.\n보유 포지션·체결 로그·자산곡선은 그대로 보존됩니다.')) return;
    var res = C.applyCapitalChange(S.ledger, nc);
    if (!res.ok) {
      if (res.reason === 'insufficient_cash') { offerFreshStartFromShortfall(s, nc, res.cashKrw, res.minCapital, res.investedKrw); return; }
      toast('자본금 반영 실패: ' + (res.error || res.reason || '알 수 없는 오류')); return;
    }
    C.saveSettings(s);
    C.saveLocalLedger(S.ledger);
    refreshFromLedger();
    renderCapNote();
    try { if (window.DJS_DESK && window.DJS_DESK.ptLoad) window.DJS_DESK.ptLoad(); } catch (e) {}
    toast('💰 자본금 반영 완료 — ' + capKo(res.from) + ' → ' + capKo(res.to) + ' (현금 ' + (res.diff > 0 ? '+' : '') + won(res.diff) + ' · 포지션 보존)');
    pushSync('now');
  }
  function setIntervalSec(sec, why) {
    if ($('saInterval')) $('saInterval').value = sec;
    onSettingsChanged();
    if (S.runtime && S.runtime.auto_running) {
      S.runtime.next_run_at = new Date(Date.now() + sec * 1000).toISOString();
      saveRuntime();
    }
    renderProgress();
    if (why) toast(why);
  }
  function onSettingsChanged() {
    var s = settingsFromInputs();
    S.settings = s;
    C.saveSettings(s);
    var didApply = false;
    if (S.ledger) {
      C.applySettingsToLedger(S.ledger, s);
      if (s.capital_krw !== Math.round(Number(S.ledger.capital_krw) || 0) && !(Number(S.ledger.total_runs) > 0)) {
        var rr = C.applyCapitalChange(S.ledger, s.capital_krw);
        didApply = !!(rr && rr.ok);
      }
      C.saveLocalLedger(S.ledger);
    }
    renderPresets(); renderCapNote(); renderProgress(); renderControl();
    try { renderPerf(); } catch (eP) {}
    if (didApply) { try { refreshFromLedger(); } catch (eR) {} }
    try { if (S.syncer) S.syncer.schedule('debounce'); } catch (eS) {}
  }

  /* ── 스냅샷·서버 원장 (독립 엔진 GitHub Pages JSON · cache no-store) ── */
  function loadSnapshot(force) {
    if (S.snapshot && !force && S.snapshot.quotes && S.snapshot.quotes.length) return Promise.resolve(S.snapshot);
    return C.fetchSnapshot().then(function (snap) {
      if (snap && snap.quotes && snap.quotes.length) {
        S.snapshot = snap; S.snapshotFetchedAt = Date.now(); C.lsSet(SNAP_CACHE_KEY, snap);
        try { C.noteNetSuccess(); } catch (e1) {}
        return snap;
      }
      throw new Error('빈 스냅샷');
    }).catch(function (e) {
      try { C.noteNetFailure(e && e.status, e && e.message); } catch (e0) {}
      var cached = C.lsGet(SNAP_CACHE_KEY, null);
      if (cached && cached.quotes && cached.quotes.length) { S.snapshot = cached; S.snapshotFetchedAt = Date.now(); return cached; }
      return null;
    });
  }
  function loadServerLedger() {
    return C.fetchServerLedger().then(function (led) {
      if (led && led.schema) { S.serverLedger = led; renderProgress(); }
      return led;
    }).catch(function () { return null; });
  }

  /* ── 원장 → 기존 ptAutoRender 페이로드 ─────────────────────────────── */
  function toPayload(led) {
    led = C.normalizeLedger(led || C.freshLedger(S.settings));
    var lr = led.last_radar || {};
    var cands = led.candidates || [];
    var surges = cands.filter(function (c) { return c.kind === '당일 급등'; });
    var trends = cands.filter(function (c) { return c.kind === '우상향 추세'; });
    var trades = (led.trades || []).slice().reverse();
    var logs = led.run_log || [];
    var lastRec = logs.length ? logs[logs.length - 1] : null;
    var fx = Number(led.fx_usdkrw) || 1400;
    var pf = C.clone(led.portfolio || {});
    var positions = (led.positions || []).map(function (p) {
      var q = C.clone(p);
      var mm = p.market === 'US' ? fx : 1;
      q.stopPxKrw = q.stopPxKrw != null ? q.stopPxKrw : Math.round((Number(p.stopPx) || 0) * mm);
      q.takePxKrw = q.takePxKrw != null ? q.takePxKrw : Math.round((Number(p.targetPx) || 0) * mm);
      q.targetPxKrw = q.takePxKrw;
      return q;
    });
    var recentRounds = (led.equity_curve || []).map(function (e) {
      var log = null;
      for (var i = logs.length - 1; i >= 0; i--) { if (logs[i].run === e.run) { log = logs[i]; break; } }
      var f = (log && log.focus) || {};
      return {
        id: e.run, at: e.at, equityKrw: e.equityKrw,
        name: f.name || '', symbol: f.symbol || '',
        verdict: f.verdict || 'gray', verdictLabel: f.verdict === 'red' ? '빨강 우위' : (f.verdict === 'blue' ? '파랑 우위' : '중립'),
        actionLabel: log ? ('진입 ' + (log.entered || 0) + ' · 청산 ' + (log.exited || 0)) : ''
      };
    });
    var settings = led.settings || {};
    var dynSummary = (S.snapshot && S.snapshot.dynamic_summary) || null;
    return {
      ok: true,
      dynamic: dynSummary,
      scanTotal: (S.snapshot && S.snapshot.quotes && S.snapshot.quotes.length) || 0,
      strategyMode: (settings.strategy_mode === 'balanced') ? 'balanced' : 'scalp_flow',
      lastCycle: {
        at: lr.at || led.last_run_at || '–',
        market: settings.market_scope || 'ALL',
        strategyMode: (settings.strategy_mode === 'balanced') ? 'balanced' : 'scalp_flow',
        scanCount: lr.scanCount != null ? lr.scanCount : (lastRec ? lastRec.scanCount : 0),
        candidates: cands, surge_candidates: surges, trend_candidates: trends,
        autoClosed: [], autoOpened: [],
        autoClosedCount: lastRec ? (lastRec.exited || 0) : 0,
        autoOpenedCount: lastRec ? (lastRec.entered || 0) : 0,
        enteredKrw: lastRec ? (lastRec.enteredKrw || 0) : 0,
        checkedPositions: positions.length,
        evaluatedCount: cands.length,
        params: { topPct: settings.upper_pct, stopPct: settings.lower_pct, trailPct: settings.trail_pct, maxPick: settings.candidate_count },
        countsByKind: { '당일 급등': surges.length, '우상향 추세': trends.length }
      },
      portfolio: pf, positions: positions, records: trades,
      candidates: cands, surge_candidates: surges, trend_candidates: trends,
      recentRounds: recentRounds.slice(-60),
      total_runs: led.total_runs || 0,
      legal: led.legal || C.LEGAL, word_audit: led.word_audit || { ok: true },
      elapsedMs: lastRec ? lastRec.elapsedMs : 0,
      data_freshness: led.data_freshness || 'UNKNOWN'
    };
  }

  /* ── 원장 초기화(로컬 없으면 서버 원장에서 이어받기) ─────────────────── */
  function ensureLedger() {
    if (S.ledger) return Promise.resolve(S.ledger);
    var local = C.loadLocalLedger();
    if (local) {
      S.ledger = local;
      var beforeSt = JSON.stringify(S.ledger.settings || {});
      C.applySettingsToLedger(S.ledger, S.settings);
      if (JSON.stringify(S.ledger.settings || {}) !== beforeSt) C.saveLocalLedger(S.ledger);   // 변경 있을 때만 저장(타 탭 소음 방지)
      return Promise.resolve(S.ledger);
    }
    S.ledger = C.freshLedger(S.settings);
    C.saveLocalLedger(S.ledger);
    return C.fetchServerLedger().then(function (srv) {
      // reset_at 가드: 초기화한 원장(reset_at 최신)이나 이미 기록이 있는 원장은 서버 원장으로 절대 덮어쓰지 않는다
      if (!C.shouldAdoptServerLedger(S.ledger, srv)) return S.ledger;
      S.serverLedger = srv;
      if (!S.seeded) {
        S.seeded = true;
        var seeded = C.normalizeLedger(C.clone(srv));
        seeded.local_seeded_from_server = { at: C.isoNow(), server_total_runs: srv.total_runs || 0 };
        S.ledger = seeded;
        C.applySettingsToLedger(S.ledger, S.settings);
        C.saveLocalLedger(S.ledger);
      }
      return S.ledger;
    }).catch(function () { return S.ledger; });
  }

  /* ── 1회 스캔 (독립 엔진) ──────────────────────────────────────────── */
  function runOnce(trigger, onlySymbol) {
    if (S.busy) return Promise.resolve(null);
    S.busy = true; renderControl();
    try { if (window.DJS_RADAR && window.DJS_RADAR.scanStart) window.DJS_RADAR.scanStart((S.settings || {}).market_scope || 'ALL'); } catch (e) {}
    return ensureLedger().then(function () {
      // 스냅샷 캐시 TTL: 장중 60초 · 장외/주말 10분 · 429 백오프 중이면 외부 호출 생략
      var ttl = C.effectiveSnapshotTtlMs();
      var stale = !S.snapshot || !S.snapshot.quotes || !S.snapshot.quotes.length || (ttl !== Infinity && (Date.now() - (S.snapshotFetchedAt || 0) > ttl));
      var force = (trigger !== 'auto' && ttl !== Infinity) || stale;
      return loadSnapshot(force);
    }).then(function () {
      if (!S.snapshot || !S.snapshot.quotes || !S.snapshot.quotes.length) {
        return { ok: false, error: '독립 시세 스냅샷을 불러오지 못했습니다 — 인터넷 연결 후 다시 시도해 주세요.' };
      }
      var s = settingsFromInputs(); S.settings = s; C.saveSettings(s);
      C.applySettingsToLedger(S.ledger, s);
      var snap = S.snapshot;
      if (onlySymbol) {
        var want = String(onlySymbol).toUpperCase().replace(/\.(KS|KQ)$/, '');
        var q = (snap.quotes || []).filter(function (x) {
          return String(x.code || '').toUpperCase() === want || String(x.symbol || '').toUpperCase().indexOf(want) === 0 || String(x.symbol || '').toUpperCase() === want;
        })[0];
        if (!q) return { ok: false, error: '독립 스냅샷(코어 100종목 KR 50 + US 50 · 동적 수급 최대 20종목)에 없는 종목입니다: ' + onlySymbol };
        snap = C.clone(snap); snap.quotes = [q];
      }
      var rec = C.runCycle(S.ledger, snap, trigger === 'auto' ? 'app-auto' : (onlySymbol ? 'app-symbol' : 'app-manual'));
      C.saveLocalLedger(S.ledger);
      S.runtime.heartbeat_at = C.isoNow(); S.runtime.last_trigger = C.isoNow();
      if (trigger === 'auto') {
        S.runtime.cycle_done = (Number(S.runtime.cycle_done) || 0) + 1;
        var iv = Math.max(2, Number(s.interval_seconds) || 300) * 1000;
        if (S.runtime.mode === 'burst' && S.runtime.cycle_target > 0 && S.runtime.cycle_done >= S.runtime.cycle_target) {
          S.runtime.auto_running = false;
          S.runtime.next_run_at = null;
          S.runtime.last_completed = { target: S.runtime.cycle_target, at: C.isoNow() };
          toast('✅ ' + S.runtime.cycle_target + '회 연속 가동 완료 — 누적 ' + (S.ledger.total_runs || 0) + '회 · 자동 정지');
        } else {
          S.runtime.next_run_at = new Date(Date.now() + iv).toISOString();
        }
      } else if (S.runtime.auto_running) {
        S.runtime.next_run_at = new Date(Date.now() + Math.max(2, Number(s.interval_seconds) || 300) * 1000).toISOString();
      }
      saveRuntime();
      return rec;
    }).catch(function (e) {
      return { ok: false, error: (e && e.message) || '실행 오류' };
    }).then(function (res) {
      S.busy = false; renderControl(); renderProgress(); renderPerf();
      try { if (res && res.ok) pushSync('debounce'); } catch (eS) {}
      return res;
    });
  }

  /* ── 3트랙 자동 순환 ───────────────────────────────────────────────── */
  function startInfinite() {
    var s = settingsFromInputs();
    if (s.interval_seconds <= 3) {
      if ($('saInterval')) $('saInterval').value = 300;
      s = settingsFromInputs();
      toast('🟢 24시간 상시 가동은 5분 간격을 권장 — 5분으로 맞췄어요 (빠른 간격에서 변경 가능)');
    }
    S.settings = s; C.saveSettings(s);
    S.runtime.auto_running = true; S.runtime.mode = 'infinite';
    S.runtime.owner_id = TAB_ID; S.runtime.owner_at = C.isoNow();
    S.runtime.cycle_started_at = C.isoNow(); S.runtime.cycle_done = 0; S.runtime.cycle_target = 0;
    S.runtime.next_run_at = new Date().toISOString(); S.runtime.heartbeat_at = C.isoNow();
    saveRuntime(); renderPresets(); renderProgress(); renderControl();
    toast('🟢 24시간 상시 가동 시작 — 간격 ' + fmtInterval(s.interval_seconds) + ' · 첫 회차를 지금 실행합니다');
    checkAuto();
  }
  function startBurst() {
    var n = parseInt(($('saRuns') || {}).value, 10);
    if (!(n >= 1)) { toast('가동 횟수에 1 이상 숫자를 입력해 주세요 (예: 5 · 10 · 100 · 1000)'); return; }
    var s = settingsFromInputs();
    if (s.interval_seconds >= 300) {
      if ($('saInterval')) $('saInterval').value = 3;
      s = settingsFromInputs();
      toast('🔁 ' + n + '회 연속 가동 — 고속 버스트를 위해 간격을 3초로 맞췄어요 (빠른 간격에서 변경 가능)');
    }
    S.settings = s; C.saveSettings(s);
    S.runtime.auto_running = true; S.runtime.mode = 'burst';
    S.runtime.owner_id = TAB_ID; S.runtime.owner_at = C.isoNow();
    S.runtime.cycle_started_at = C.isoNow(); S.runtime.cycle_done = 0; S.runtime.cycle_target = n;
    S.runtime.next_run_at = new Date().toISOString(); S.runtime.heartbeat_at = C.isoNow();
    saveRuntime(); renderPresets(); renderProgress(); renderControl();
    toast('🔁 ' + n + '회 연속 가동 시작 — 간격 ' + fmtInterval(s.interval_seconds) + ' · 완료되면 자동 정지합니다');
    checkAuto();
  }
  function pauseAuto() {
    S.runtime.auto_running = false; S.runtime.next_run_at = null;
    saveRuntime(); renderProgress(); renderControl();
  }
  function canRunAuto() {
    var rt = S.runtime || {};
    if (!rt.auto_running) return false;
    if (!rt.owner_id || rt.owner_id === TAB_ID) {
      if (!rt.owner_id) { rt.owner_id = TAB_ID; rt.owner_at = C.isoNow(); saveRuntime(); }
      return true;
    }
    var hb = Date.parse(rt.heartbeat_at || rt.owner_at || 0) || 0;
    if (!hb || (Date.now() - hb > 90000)) {
      rt.owner_id = TAB_ID; rt.owner_at = C.isoNow(); rt.heartbeat_at = C.isoNow(); saveRuntime();
      return true;
    }
    return false;
  }
  function checkAuto() {
    if (!S.runtime || !S.runtime.auto_running || S.busy) return;
    if (!canRunAuto()) return;
    var due = S.runtime.next_run_at ? Date.parse(S.runtime.next_run_at) : 0;
    if (!due || Date.now() >= due) {
      runOnce('auto').then(function (rec) {
        if (rec && rec.ok === false && rec.error) toast(rec.error);
        refreshFromLedger();
      });
    }
  }

  function refreshFromLedger() {
    if (!S.ledger) return;
    try { if (window.DJS_RADAR && window.DJS_RADAR.ingest) window.DJS_RADAR.ingest(toPayload(S.ledger), 'cycle'); } catch (e) {}
    renderProgress(); renderPerf(); renderControl();
  }

  /* ── 렌더: 진행 현황 ────────────────────────────────────────────────── */
  function countdownText(rt) {
    if (!rt.auto_running || !rt.next_run_at) return '다음까지 –';
    var remain = Math.max(0, Math.round((Date.parse(rt.next_run_at) - Date.now()) / 1000));
    if (remain < 60) return '다음까지 ' + remain + '초';
    return '다음까지 ' + pad2(Math.floor(remain / 60)) + ':' + pad2(remain % 60);
  }
  function renderProgress() {
    var led = S.ledger || {};
    var rt = S.runtime || {};
    var total = led.total_runs || 0;
    var bar = $('saBar');
    var txt;
    if (rt.auto_running && rt.mode === 'burst') {
      var tgt = Math.max(1, Number(rt.cycle_target) || 0);
      var done = Math.min(tgt, Number(rt.cycle_done) || 0);
      txt = '🔁 ' + tgt + '회 연속 진행 중: ' + done + ' / ' + tgt + '회 · 누적 ' + total + '회';
      if (bar) { bar.parentElement.className = 'sa-bar'; bar.style.width = Math.min(100, done / tgt * 100) + '%'; }
    } else if (rt.auto_running) {
      txt = '🟢 24시간 상시 중 · 누적 ' + total + '회';
      if (bar) { bar.parentElement.className = 'sa-bar inf'; bar.style.width = '35%'; }
    } else {
      txt = '⏸ 정지 · 누적 ' + total + '회';
      if (rt.last_completed) txt += ' · ✅ 최근 ' + rt.last_completed.target + '회 연속 완료(' + hhmm(rt.last_completed.at) + ')';
      if (bar) { bar.parentElement.className = 'sa-bar'; bar.style.width = '0%'; }
    }
    if ($('saCount')) $('saCount').textContent = txt;
    if ($('saNext')) $('saNext').textContent = countdownText(rt);
    if ($('saDay')) $('saDay').textContent = '가동 ' + C.dayNumberSinceStart() + '일차 (' + (led.start_date || C.START_DATE) + ' 시작 · 30일 성과 추적 중)';
    if ($('saState')) $('saState').textContent = '가동 상태: ' + (rt.auto_running ? (rt.mode === 'burst' ? '🔁 N회 연속' : '🟢 24시간 상시') : '⏸ 정지') + (rt.heartbeat_at ? ' · 최근 하트비트 ' + hhmm(rt.heartbeat_at) : '');
    if ($('saSnap')) {
      var age = S.snapshotFetchedAt ? Math.max(0, Math.round((Date.now() - S.snapshotFetchedAt) / 1000)) : null;
      var bo = 0; try { bo = C.backoffRemainSec(); } catch (eB) {}
      var boTx = bo > 0 ? (' · ⏳ 429 백오프 ' + bo + '초') : '';
      var dsP = (S.snapshot && S.snapshot.dynamic_summary) || null;
      var dynTx = dsP ? (' · 스캔 ' + ((S.snapshot.quotes || []).length) + '종목(고정 ' + (dsP.base_count || 100) + ' + 동적 KR ' + (dsP.dynamic_kr || 0) + '·US ' + (dsP.dynamic_us || 0) + ' · 준실시간 30분)') : '';
      $('saSnap').textContent = (S.snapshot && S.snapshot.at ? ('시세 스냅샷 ' + mmddhhmm(S.snapshot.at) + ' · ' + (S.snapshot.data_freshness || '') + (age != null ? ' · 캐시 ' + age + '초' : '')) : '시세 스냅샷 –') + dynTx + boTx;
    }
    renderCapNote();
    if ($('saSrc')) {
      var srv = S.serverLedger;
      $('saSrc').textContent = '독립 원장 누적 ' + total + '회' + (srv ? (' · 서버 원장 ' + (srv.total_runs || 0) + '회') : '') + ' · 로컬 병합';
    }
    if ($('saFresh')) {
      var f = (S.snapshot && S.snapshot.data_freshness) || led.data_freshness || 'UNKNOWN';
      $('saFresh').textContent = '신선도 ' + f;
      $('saFresh').className = 'sa-badge ' + (f === 'LIVE' ? 'live' : (f === 'STALE' ? 'stale' : ''));
    }
    if ($('saBeat')) $('saBeat').textContent = '하트비트 ' + (rt.heartbeat_at ? hhmm(rt.heartbeat_at) : '–');
  }
  function renderControl() {
    var rt = S.runtime || {};
    if ($('saStartBtn')) $('saStartBtn').textContent = (rt.auto_running && rt.mode !== 'burst') ? '🟢 24시간 상시 가동 중' : '🟢 24시간 상시 가동';
    if ($('saBurstBtn')) {
      var n = parseInt(($('saRuns') || {}).value, 10);
      if (rt.auto_running && rt.mode === 'burst') $('saBurstBtn').textContent = '🔁 ' + (rt.cycle_done || 0) + ' / ' + rt.cycle_target + '회 진행 중';
      else $('saBurstBtn').textContent = (n >= 1) ? ('🔁 ' + n + '회 연속 가동') : '🔁 N회 연속 가동 (횟수 입력)';
    }
    if ($('saPauseBtn')) $('saPauseBtn').disabled = !rt.auto_running;
    if ($('ptAutoRun')) { $('ptAutoRun').disabled = S.busy; $('ptAutoRun').textContent = S.busy ? '⏳ 독립 엔진 스캔 중…' : '⚡ 지금 1회 스캔 + 자동 정리 실행'; }
  }
  function spark(points, capital) {
    var W = 300, H = 56, pl = 2, pr = 2, pt = 4, pb = 4;
    var pts = (points || []).filter(function (v) { return v != null; }).map(Number);
    if (!pts.length) pts = [capital, capital];
    if (pts.length === 1) pts = [capital, pts[0]];
    var mn = Math.min.apply(null, pts.concat([capital])), mx = Math.max.apply(null, pts.concat([capital]));
    if (mn === mx) { mn -= 1; mx += 1; }
    function X(i) { return pl + (W - pl - pr) * (pts.length <= 1 ? 0.5 : i / (pts.length - 1)); }
    function Y(v) { return pt + (H - pt - pb) * (1 - (v - mn) / (mx - mn)); }
    var last = pts[pts.length - 1];
    var col = last >= capital ? 'var(--up)' : 'var(--down)';
    var d = pts.map(function (v, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); }).join(' ');
    var area = d + ' L' + X(pts.length - 1).toFixed(1) + ' ' + (H - pb) + ' L' + X(0).toFixed(1) + ' ' + (H - pb) + ' Z';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true" style="width:100%;height:56px;display:block">' +
      '<line x1="0" y1="' + Y(capital).toFixed(1) + '" x2="' + W + '" y2="' + Y(capital).toFixed(1) + '" stroke="var(--line-2)" stroke-width="1" stroke-dasharray="3 4"/>' +
      '<path d="' + area + '" fill="' + col + '" opacity="0.10"/>' +
      '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<circle cx="' + X(pts.length - 1).toFixed(1) + '" cy="' + Y(last).toFixed(1) + '" r="3" fill="' + col + '"/></svg>';
  }
  function renderPerf() {
    var box = $('saPerf'); if (!box) return;
    var led = S.ledger || {};
    var pf = led.portfolio || {};
    var curve = (led.equity_curve || []).map(function (e) { return num(e.equityKrw); }).filter(function (v) { return v != null; });
    var cap = num(led.capital_krw) || C.CAPITAL_KRW;
    var trades = led.trades || [];
    var day = C.dayNumberSinceStart();
    box.innerHTML =
      '<div class="sa-perf-grid">' +
        '<div class="sa-k"><em>30일 성과 추적</em><b>' + day + '일차</b><small>' + String(led.start_date || C.START_DATE).replace(/[<>&]/g, '') + ' 시작 · 누적 ' + (led.total_runs || 0) + '회</small></div>' +
        '<div class="sa-k"><em>가상 자산</em><b>' + won(pf.equityKrw) + '</b><small class="' + signCls(pf.netPnlPct) + '">' + pct(pf.netPnlPct, 2) + ' (' + won(pf.netPnlKrw) + ')</small></div>' +
        '<div class="sa-k"><em>승률 · MDD</em><b>' + (pf.winRatePct != null ? Number(pf.winRatePct).toFixed(1) + '%' : '–') + '</b><small>MDD ' + (pf.mddPct != null ? Number(pf.mddPct).toFixed(2) + '%' : '–') + ' · 체결 ' + trades.length + '건</small></div>' +
        '<div class="sa-k"><em>보유 · 현금</em><b>' + (pf.positionsCount || 0) + ' / ' + (pf.maxPositions || 6) + '</b><small>현금 ' + won(pf.cashKrw) + ' · 투입 ' + (pf.exposurePct != null ? Number(pf.exposurePct).toFixed(1) : '0.0') + '%</small></div>' +
      '</div>' +
      '<div class="sa-spark" title="가상 자산곡선 (기준 ' + won(cap) + ')">' + spark(curve, cap) + '</div>';
  }

  function toast(msg) {
    try { if (typeof window.toast === 'function') { window.toast(msg); return; } } catch (e) {}
    var el = $('saToast');
    if (!el) {
      el = document.createElement('div'); el.id = 'saToast'; el.className = 'sa-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg; el.classList.add('on');
    clearTimeout(S._tt); S._tt = setTimeout(function () { el.classList.remove('on'); }, 2600);
  }

  /* ── 백업 / CSV / 복원 / 초기화 ──────────────────────────────────────── */
  function download(name, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'application/json;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
      return true;
    } catch (e) { toast('다운로드 실패: ' + ((e && e.message) || e)); return false; }
  }
  function stamp() {
    var d = new Date(Date.now() + 9 * 3600 * 1000);
    return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + '-' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds());
  }
  function backupJson() {
    if (!S.ledger) return;
    download('donjul_radar_ledger_' + stamp() + '.json', JSON.stringify(S.ledger, null, 1), 'application/json;charset=utf-8');
    toast('⬇ 로컬 원장 JSON 백업을 내려받았습니다');
  }
  function exportCsv() {
    var trades = (S.ledger && S.ledger.trades) || [];
    if (!trades.length) { toast('내보낼 체결 기록이 아직 없습니다'); return; }
    var head = ['run', 'id', 'code', 'name', 'market', 'qty', 'entryPx', 'exitPx', 'entryPxKrw', 'exitPxKrw', 'entryAt', 'exitAt', 'entryRound', 'exitRound', 'holdRuns', 'netPnlPct', 'netPnlKrw', 'result', 'reason'];
    var lines = [head.join(',')];
    trades.forEach(function (t) {
      lines.push(head.map(function (k) {
        var v = t[k]; if (v == null) return '';
        var s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(','));
    });
    download('donjul_radar_trades_' + stamp() + '.csv', '\ufeff' + lines.join('\n'), 'text/csv;charset=utf-8');
    toast('⬇ 거래 로그 CSV(' + trades.length + '건)를 내보냈습니다');
  }
  function restoreFromFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var led = JSON.parse(String(reader.result));
        if (!led || led.schema !== C.SCHEMA_LEDGER) throw new Error('원장 스키마가 아닙니다');
        if (!window.confirm('이 JSON 백업으로 원장을 복원할까요?\n(복원 전 현재 원장은 자동으로 JSON 백업을 내려받습니다)')) return;
        backupJson();
        S.ledger = C.normalizeLedger(led);
        C.applySettingsToLedger(S.ledger, S.settings);
        C.saveLocalLedger(S.ledger);
        refreshFromLedger();
        try { if (window.DJS_DESK && window.DJS_DESK.ptLoad) window.DJS_DESK.ptLoad(); } catch (e) {}
        toast('⬆ 복원 완료 — 누적 ' + (S.ledger.total_runs || 0) + '회 원장을 불러왔습니다');
        pushSync('now');
      } catch (e) { toast('복원 실패: ' + ((e && e.message) || e)); }
    };
    reader.readAsText(file);
  }
  function resetLedger() {
    var capNow = Math.round(Number(((S.settings || {}).capital_krw) || 10000000));
    if (!window.confirm('⚠️ 정말 가상 원장을 초기화할까요? (1/2)\n\n누적 횟수·포지션·체결 로그·자산곡선이 모두 새로 시작됩니다.\n복원용 JSON 백업을 자동으로 내려받습니다.')) return;
    if (!window.confirm('⚠️ 마지막 확인입니다. (2/2)\n가상 원장을 현재 시작 자본금 ' + won(capNow) + ' (' + capKo(capNow) + ') · 0회 · 수익률 0.00%로 초기화합니다. 계속할까요?')) return;
    backupJson();
    S.ledger = C.resetLedgerWithCapital(S.settings, S.ledger || null);
    C.saveLocalLedger(S.ledger);
    S.runtime.cycle_done = 0;
    saveRuntime();
    refreshFromLedger();
    try { if (window.DJS_DESK && window.DJS_DESK.ptLoad) window.DJS_DESK.ptLoad(); } catch (e) {}
    toast('🗑 가상 원장을 초기화했습니다 — ' + capKo(capNow) + ' · 0회 · 0.00% (백업 JSON 내려받음)');
    pushSync('now');
  }

  /* ── 이벤트 ─────────────────────────────────────────────────────────── */
  function bind() {
    if (S.bound) return; S.bound = true;
    ['saRuns', 'saInterval', 'ptMarket', 'ptMaxPick', 'ptTopPct', 'ptStopPct', 'ptTrailPct', 'saCapital', 'saOrderMode', 'saOrderAmount', 'saOrderPct'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.addEventListener('change', onSettingsChanged);
      el.addEventListener('input', function () { clearTimeout(S._st); S._st = setTimeout(onSettingsChanged, 250); });
    });
    if ($('saRuns')) $('saRuns').addEventListener('input', function () { renderControl(); });
    if ($('saStartBtn')) $('saStartBtn').addEventListener('click', startInfinite);
    if ($('saBurstBtn')) $('saBurstBtn').addEventListener('click', startBurst);
    if ($('saPauseBtn')) $('saPauseBtn').addEventListener('click', pauseAuto);
    document.querySelectorAll('#saPresets [data-sec]').forEach(function (b) {
      b.addEventListener('click', function () {
        var sec = Number(b.getAttribute('data-sec')) || 300;
        setIntervalSec(sec, '⏱ 간격 ' + fmtInterval(sec) + '로 변경 — 저장 완료' + (S.runtime && S.runtime.auto_running ? ' · 카운트다운 재계산' : ''));
      });
    });
    document.querySelectorAll('#saCapPresets [data-krw]').forEach(function (b) {
      b.addEventListener('click', function () {
        var krw = Number(b.getAttribute('data-krw')) || 10000000;
        if ($('saCapital')) $('saCapital').value = krw;
        onSettingsChanged();
        var ledCap = S.ledger ? Math.round(Number(S.ledger.capital_krw) || 0) : 0;
        toast(ledCap === krw ? ('💰 시작 자본금 ' + won(krw) + ' (' + capKo(krw) + ') 선택 — 저장 완료')
          : ('💰 ' + capKo(krw) + ' 입력됨 — 바로 아래 [💰 ' + capKo(krw) + ' 반영하기]를 누르면 기존 기록을 보존한 채 차액만 반영, [🔄 초기화·새로 시작]은 0회 새 원장으로 시작합니다'));
      });
    });
    document.querySelectorAll('#ptStrategyBtns [data-strategy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var mode = b.getAttribute('data-strategy') === 'balanced' ? 'balanced' : 'scalp_flow';
        if ($('ptStrategy')) $('ptStrategy').value = mode;
        onSettingsChanged();
        toast(mode === 'scalp_flow'
          ? '⚡ 단타 수급 우선 모드 — FLOW 비중 확대 + 🔥 수급TOP +15점 · 과열 종목은 정렬 상한 25점(RISK 보류 유지)'
          : '균형 모드 — 기존 점수 가중치 그대로');
      });
    });
    document.querySelectorAll('#ptStrategyPresets [data-upper]').forEach(function (b) {
      b.addEventListener('click', function () {
        if ($('ptTopPct')) $('ptTopPct').value = b.getAttribute('data-upper');
        if ($('ptStopPct')) $('ptStopPct').value = b.getAttribute('data-lower');
        if ($('ptTrailPct')) $('ptTrailPct').value = b.getAttribute('data-trail');
        onSettingsChanged();
        toast('🎯 상단 ' + b.getAttribute('data-upper') + '% / 하단 ' + b.getAttribute('data-lower') + '% / 추적 ' + b.getAttribute('data-trail') + '% 적용 — 저장 완료');
      });
    });
    if ($('saApplyCapital')) $('saApplyCapital').addEventListener('click', applyCapitalNow);
    if ($('saResetFresh')) $('saResetFresh').addEventListener('click', resetFreshNow);
    if ($('saBackup')) $('saBackup').addEventListener('click', backupJson);
    if ($('saCsv')) $('saCsv').addEventListener('click', exportCsv);
    if ($('saReset')) $('saReset').addEventListener('click', resetLedger);
    if ($('saRestore')) $('saRestore').addEventListener('click', function () { var f = $('saFile'); if (f) { f.value = ''; f.click(); } });
    if ($('saFile')) $('saFile').addEventListener('change', function (e) { restoreFromFile(e.target.files && e.target.files[0]); });
  }

  var tickTimer = 0;
  function tick() {
    if (!S.runtime) return;
    if (S.runtime.auto_running) {
      if ($('saNext')) $('saNext').textContent = countdownText(S.runtime);
      if (!S.busy && S.runtime.next_run_at && Date.now() >= Date.parse(S.runtime.next_run_at)) checkAuto();
    }
    if (Date.now() - (S._beat || 0) >= 15000) {
      S._beat = Date.now();
      if (!S.runtime.auto_running || !S.runtime.owner_id || S.runtime.owner_id === TAB_ID) {
        S.runtime.heartbeat_at = C.isoNow();
        saveRuntime();
      }
      if ($('saBeat')) $('saBeat').textContent = '하트비트 ' + hhmm(S.runtime.heartbeat_at);
    }
  }

  /* ── ☁️ 양방향 sync + 같은 기기 실시간 storage 동기화 ─────────────────── */
  function pushSync(mode) {
    try { if (S.syncer) S.syncer.schedule(mode || 'now'); } catch (e) {}
  }
  function syncStateNow(meta, hasTok, extra) {
    var el = $('saSyncState');
    if (el && window.DJR_SYNC) el.textContent = window.DJR_SYNC.stateText(meta, hasTok, extra);
    var b = $('saSyncNow');
    if (b) { b.disabled = !hasTok; b.textContent = extra === 'syncing' ? '☁️ 동기화 중…' : '☁️ 지금 양방향 동기화'; }
  }
  function applyRemoteLedger(rem) {
    if (!rem || !rem.schema) return;
    var led = C.normalizeLedger(C.clone(rem));
    S.ledger = led;
    var st = C.clone(C.DEFAULT_SETTINGS);
    if (led.settings) Object.keys(C.DEFAULT_SETTINGS).forEach(function (k) { if (led.settings[k] != null) st[k] = led.settings[k]; });
    C.normMoneySettings(st); C.syncIntervalMinutes(st);
    S.settings = st;
    C.saveSettings(S.settings);
    applySettingsToInputs(S.settings);
    C.saveLocalLedger(S.ledger);
    refreshFromLedger(); renderCapNote();
    try { if (window.DJS_DESK && window.DJS_DESK.ptLoad) window.DJS_DESK.ptLoad(); } catch (e) {}
  }
  function ledgerSig(l) {
    if (!l) return '';
    return [l.updated_at || '', l.reset_at || '', l.total_runs || 0, l.capital_krw || 0, l.cash_krw || 0,
      (l.trades || []).length, (l.positions || []).length, (l.equity_curve || []).length].join('|');
  }
  function editingInputs() {
    var a = document.activeElement;
    return !!(a && a.tagName === 'INPUT' && a.closest && a.closest('.sa-money, #ptPanel'));
  }
  function rtKey(r) {
    r = r || {};
    return [r.auto_running ? 1 : 0, r.mode || '', Number(r.cycle_done) || 0, Number(r.cycle_target) || 0, r.owner_id || ''].join('|');
  }
  function syncFromStorage() {
    if (!S.ledger) return;
    var s = C.loadSettings();
    var led = C.loadLocalLedger();
    var dataChanged = false, rtChanged = false;
    if (led && ledgerSig(led) !== ledgerSig(S.ledger)) {
      S.ledger = led;
      C.applySettingsToLedger(S.ledger, s);
      dataChanged = true;
    }
    if (JSON.stringify(s) !== JSON.stringify(S.settings)) {
      S.settings = s;
      if (!editingInputs()) applySettingsToInputs(s);
      dataChanged = true;
    }
    var rt = loadRuntime();
    if (rtKey(rt) !== rtKey(S.runtime)) rtChanged = true;
    if (JSON.stringify(rt) !== JSON.stringify(S.runtime)) S.runtime = rt;
    if (dataChanged) {
      refreshFromLedger(); renderPresets(); renderCapNote();
      toast('🔄 다른 탭(홈피↔앱) 변경을 즉시 반영했습니다 — 시작 자본 ' + capKo((S.ledger || {}).capital_krw) + ' · 누적 ' + ((S.ledger || {}).total_runs || 0) + '회');
    } else if (rtChanged) {
      renderProgress(); renderControl();
    } else {
      renderProgress(); renderControl(); renderCapNote();
    }
  }
  function initSync() {
    var SY = window.DJR_SYNC;
    if (!SY) return;
    S.syncer = SY.createSyncer({
      getLedger: function () { return S.ledger; },
      applyPulled: applyRemoteLedger,
      notify: function (m) { toast(m); },
      onState: syncStateNow
    });
    SY.bindPanel({
      tokenInput: 'saSyncToken', saveBtn: 'saSyncSaveToken', clearBtn: 'saSyncClearToken', nowBtn: 'saSyncNow',
      syncer: S.syncer, notify: function (m) { toast(m); }, onState: syncStateNow
    });
  }

  function init() {
    if (S.initAt) return; S.initAt = Date.now();
    S.settings = C.loadSettings();
    S.runtime = loadRuntime();
    applySettingsToInputs(S.settings);
    bind();
    initSync();
    ensureLedger().then(function () {
      return loadSnapshot(false);
    }).then(function () {
      loadServerLedger();
      var led = S.ledger;
      // 사용자 입력값(S.settings)이 원장 설정보다 우선 — 입력을 되돌리지 않는다
      if (led) {
        var beforeSt = JSON.stringify(led.settings || {});
        C.applySettingsToLedger(led, S.settings);
        if (JSON.stringify(led.settings || {}) !== beforeSt) C.saveLocalLedger(led);
      }
      applySettingsToInputs(S.settings);
      refreshFromLedger();
      if (S.runtime.auto_running) {
        toast('↻ 자동 가동 상태(' + (S.runtime.mode === 'burst' ? ('🔁 ' + (S.runtime.cycle_done || 0) + '/' + S.runtime.cycle_target + '회') : '🟢 24시간 상시') + ')를 복구했습니다 (누적 ' + (led.total_runs || 0) + '회)');
        checkAuto();
      }
      if (!tickTimer) tickTimer = setInterval(tick, 500);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') { syncFromStorage(); if (S.runtime && S.runtime.auto_running) checkAuto(); }
      });
      window.addEventListener('focus', function () { syncFromStorage(); });
      window.addEventListener('storage', function (e) {
        if (!e || !e.key) return;
        if (e.key.indexOf('donjul_radar_') !== 0 && e.key !== C.KEYS.RUNTIME) return;
        if (e.key === C.KEYS.SYNC_TOKEN || e.key === C.KEYS.SYNC_META) { if (S.syncer) S.syncer.refreshState(); return; }
        syncFromStorage();
      });
    });
  }

  /* app.js(DESK)에서 호출하는 진입 API */
  function loadInitial() {
    init();
    return ensureLedger().then(function () {
      return loadSnapshot(false);
    }).then(function () {
      loadServerLedger();
      refreshFromLedger();
      return toPayload(S.ledger);
    });
  }

  window.DJS_STANDALONE = {
    init: init,
    isReady: function () { return !!C; },
    loadInitial: loadInitial,
    runOnce: runOnce,
    runSymbol: function (sym) { return runOnce('manual', sym); },
    reset: resetLedger,
    getLedger: function () { return S.ledger; },
    getPayload: function () { return toPayload(S.ledger); },
    toPayload: toPayload,
    startInfinite: startInfinite,
    startBurst: startBurst,
    pauseAuto: pauseAuto,
    backupJson: backupJson,
    exportCsv: exportCsv,
    toast: toast,
    refresh: function () { init(); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { try { init(); } catch (e) {} });
  else { try { init(); } catch (e) {} }
})();
