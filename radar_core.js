/* 🛰️ 돈줄스캐너 — 독립 레이더 코어 엔진 (브라우저·앱 공용 · 외부 라이브러리 0)
   ══════════════════════════════════════════════════════════════════════════
   engine/radar_runner.py 와 같은 공식·같은 규칙의 JS 판.
   · 실돈 0원 · 계좌 연동 0건 · 출금 권한 0건 · 투자권유 문구 0건(빨강/파랑/회색 + 수치만)
   · 원장(ledger)은 실행할 때마다 덮어쓰지 않고 누적 append/갱신 (리셋 금지)
   · 공개 시세 스냅샷(data/market_snapshot.json, GitHub Actions 가 30분마다 갱신)을 받아 스캔
   · window.DJR_CORE 로 노출
*/
(function (global) {
  'use strict';

  var ENGINE_VERSION = '1.0.0';
  var SCHEMA_LEDGER = 'donjul-radar-ledger-v2';
  var SCHEMA_SNAPSHOT = 'donjul-radar-snapshot-v1';
  var CAPITAL_KRW = 10000000;
  var START_DATE = '2026-12-28';
  var BUY_FEE_PCT = 0.03;
  var SELL_FEE_PCT_KR = 0.23;
  var SELL_FEE_PCT_US = 0.03;
  var LEGAL = '점검용 · 투자 권유 아님 · 가상 모의 기록(실거래 0건 · 계좌 연동 없음)';

  var FORBIDDEN_WORDS = [
    '매수하세요', '매도하세요', '매수 추천', '매도 추천', '강력 추천', '강력추천',
    '수익 보장', '수익보장', '원금 보장', '원금보장', '확정 수익', '확정수익',
    '투자 권유합니다', '투자권유합니다', '무조건 오릅니다', '급등 확실',
    '매수 신호', '매도 신호', '지금 사세요', '풀매수'
  ];

  var ROLE_META = [
    ['MACRO', '시장·거시 스캐너'],
    ['CHART', '차트·추세 분석가'],
    ['FLOW', '수급·변동성 체크'],
    ['TIMEMACHINE', '10,000회 타임머신 확률 검증기'],
    ['RISK', '리스크·하단 한도 감시자'],
    ['EXECUTOR', '모의 포지션 집행기'],
    ['AUDITOR', '성과·승률 복기 감사관']
  ];
  var ROLE_FULL = {};
  ROLE_META.forEach(function (r) { ROLE_FULL[r[0]] = r[1]; });

  var DEFAULT_SETTINGS = {
    target_runs: 0,
    interval_seconds: 300,       // 실행 간격(초) — 3초=고속 버스트 · 300초(5분)=24시간 상시 권장
    interval_minutes: 5,         // 표시용(서버 엔진 schema 호환)
    upper_pct: 5,
    lower_pct: -5,
    trail_pct: 3,
    candidate_count: 6,
    market_scope: 'ALL',
    capital_krw: 10000000,        // 시작 자본금(원)
    order_mode: 'equal',          // equal(자동 균등) | amount(1회 매수 금액) | pct(자본 대비 %)
    order_amount_krw: 1000000,    // 1회 매수 금액(원) — order_mode='amount'
    order_pct: 10,                // 1회 매수 비중(%) — order_mode='pct'
    strategy_mode: 'scalp_flow'   // scalp_flow(⚡ 단타 수급 우선 · 기본) | balanced(기존 균형)
  };
  var STRATEGY_MODES = ['scalp_flow', 'balanced'];
  function normStrategySettings(s) {
    if (!s) return s;
    s.strategy_mode = (STRATEGY_MODES.indexOf(s.strategy_mode) >= 0) ? s.strategy_mode : 'scalp_flow';
    return s;
  }
  function normMoneySettings(s) {
    if (!s) return s;
    normStrategySettings(s);
    var cap = num(s.capital_krw);
    s.capital_krw = (cap != null && cap > 0) ? Math.min(1000000000000, Math.round(cap)) : 10000000;
    s.order_mode = (s.order_mode === 'amount' || s.order_mode === 'pct') ? s.order_mode : 'equal';
    var amt = num(s.order_amount_krw);
    s.order_amount_krw = (amt != null && amt > 0) ? Math.min(1000000000000, Math.round(amt)) : 1000000;
    var op = num(s.order_pct);
    s.order_pct = (op != null && op > 0) ? Math.min(100, Math.round(op * 100) / 100) : 10;
    return s;
  }
  /* 간격(초) 정규화: 2 ~ 21600 (6시간). 잘못된 값이면 300 */
  function clampIntervalSec(v) {
    var n = num(v); if (n == null) return 300;
    n = Math.round(n);
    if (n < 2) n = 2; if (n > 21600) n = 21600;
    return n;
  }
  function syncIntervalMinutes(s) {
    if (!s) return s;
    s.interval_seconds = clampIntervalSec(s.interval_seconds != null ? s.interval_seconds : 300);
    s.interval_minutes = Math.max(1, Math.round(s.interval_seconds / 60));
    return s;
  }

  var KEYS = {
    LEDGER: 'donjul_radar_ledger_v2',
    SETTINGS: 'donjul_radar_settings_v2',
    RUNTIME: 'donjul_radar_runtime_v1',        // 홈피·앱 공통 런타임(같은 브라우저 같은 origin → 실시간 storage 동기화)
    SYNC_TOKEN: 'donjul_radar_sync_token',     // 선택형 양방향 sync 토큰 — 이 기기 브라우저에만 저장(기본 빈값)
    SYNC_META: 'donjul_radar_sync_meta_v1'     // 마지막 동기화 상태(토큰은 절대 저장하지 않음)
  };
  var SERVER_URLS = {
    ledger: 'https://wewinjps.github.io/donjul-radar-engine/data/ledger.json',
    rawLedger: 'https://raw.githubusercontent.com/wewinjps/donjul-radar-engine/main/data/ledger.json',
    snapshot: 'https://wewinjps.github.io/donjul-radar-engine/data/market_snapshot.json',
    rawSnapshot: 'https://raw.githubusercontent.com/wewinjps/donjul-radar-engine/main/data/market_snapshot.json',
    home: 'https://wewinjps.github.io/donjul-radar-engine/',
    repo: 'https://github.com/wewinjps/donjul-radar-engine'
  };

  /* ── 유틸 ─────────────────────────────────────────────────────────── */
  function num(v) { var n = Number(v); return (v === null || v === undefined || v === '' || isNaN(n)) ? null : n; }
  function cap(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function r2(v) { return v == null ? null : Math.round(v * 100) / 100; }
  function r4(v) { return v == null ? null : Math.round(v * 10000) / 10000; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function nowKst() { return new Date(Date.now() + 9 * 3600 * 1000); }
  function isoNow() {
    var d = nowKst();
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + 'T' +
      pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) + '+09:00';
  }
  function todayKst() { var d = nowKst(); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function dayNumberSinceStart() {
    var sd = Date.parse(START_DATE + 'T00:00:00+09:00');
    var now = Date.now();
    return Math.max(1, Math.floor((now - sd) / 86400000) + 1);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function shortAt(iso) { return String(iso || '').slice(0, 16); }   // 'YYYY-MM-DDTHH:MM' — 용량 절약(배열 항목용)
  function sum(arr) { var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return s; }
  function sma(arr, n) { if (!arr || arr.length < n || n <= 0) return null; return sum(arr.slice(-n)) / n; }
  function stdev(xs) {
    if (!xs || xs.length < 2) return 0;
    var m = sum(xs) / xs.length, v = 0;
    for (var i = 0; i < xs.length; i++) v += (xs[i] - m) * (xs[i] - m);
    return Math.sqrt(v / (xs.length - 1));
  }
  function rsi(closes, n) {
    n = n || 14;
    if (!closes || closes.length < n + 1) return null;
    var gains = 0, losses = 0;
    for (var i = closes.length - n; i < closes.length; i++) {
      var d = closes[i] - closes[i - 1];
      if (d >= 0) gains += d; else losses -= d;
    }
    var ag = gains / n, al = losses / n;
    if (al === 0) return ag > 0 ? 100 : 50;
    return 100 - (100 / (1 + ag / al));
  }
  function dailyReturns(closes, n) {
    n = n || 60;
    var arr = closes.length > n ? closes.slice(-n) : closes.slice();
    var out = [];
    for (var i = 1; i < arr.length; i++) {
      if (arr[i - 1]) {
        var r = arr[i] / arr[i - 1] - 1;
        if (r > -0.5 && r < 0.5) out.push(r);
      }
    }
    return out;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function symSeed(sym) { var s = 0; for (var i = 0; i < sym.length; i++) s += sym.charCodeAt(i); return s % 997; }

  /* ── 30일×24시간 무중단 용량 안전 상한 (localStorage 5MB 절대 초과 불가) ── */
  var CAPS = {
    EQUITY: 500,        // equity_curve 최대 500포인트 (자동 다운샘플링 · 첫/최근 유지)
    TRADES: 300,        // trades 최근 300건 롤링 (통계는 stats/daily_summary 에 100% 누적 보존)
    RUN_LOG: 100,       // logs/run_log 최근 100줄 롤링
    DAILY: 365,         // daily_summary 하루 1행 · 최대 365행 (초과분은 monthly_summary 로 무손실 승격)
    MONTHLY: 120,       // monthly_summary 월 1행 · 최대 120행(10년 ≈ 15 KB)
    CAP_HISTORY: 50,    // capital_history 최대 50건
    WARN_RATIO: 0.7     // 70% 이상이면 경고 배지
  };

  function defaultStats(led) {
    var cap = Number((led && led.capital_krw) || CAPITAL_KRW) || CAPITAL_KRW;
    return {
      total_runs: Number((led && led.total_runs) || 0),
      first_started_at: (led && led.created_at) || null,
      active_days: 0,
      wins: 0, losses: 0, closed_trades: 0,
      realized_pnl_krw: 0, total_fees_krw: 0,
      peak_equity_krw: cap, max_drawdown_pct: 0,
      archived_trade_count: 0
    };
  }
  function ensureStats(led) {
    led.stats = led.stats || defaultStats(led);
    var d = defaultStats(led);
    Object.keys(d).forEach(function (k) { if (led.stats[k] == null) led.stats[k] = d[k]; });
    if (!Array.isArray(led.daily_summary)) {
      // 이전 daily_equity → daily_summary 이관
      led.daily_summary = (led.daily_equity || []).map(function (e) {
        var eq = Number(e.equityKrw) || 0;
        return { date: e.date, runs: Number(e.runs) || 0, trades: 0, wins: 0, losses: 0,
          open: eq, close: eq, high: eq, low: eq, pnl_krw: 0 };
      });
    }
    if (!Array.isArray(led.monthly_summary)) led.monthly_summary = [];
    led.stats.active_days = led.daily_summary.length;
    return led.stats;
  }
  function compactEquityCurve(curve, maxPoints) {
    maxPoints = maxPoints || CAPS.EQUITY;
    if (!curve || curve.length <= maxPoints) return curve;
    var out = [], n = curve.length, last = n - 1;
    for (var i = 0; i < maxPoints; i++) {
      var idx = Math.round(i * last / (maxPoints - 1));
      out.push(curve[idx]);
    }
    return out;
  }
  function promoteDailyToMonthly(led) {
    var ds = led.daily_summary || [];
    if (ds.length <= CAPS.DAILY) return ds;
    led.monthly_summary = led.monthly_summary || [];
    while (ds.length > CAPS.DAILY) {
      var firstMonth = String(ds[0].date || '').slice(0, 7);
      var i = 0;
      while (i < ds.length && String(ds[i].date || '').slice(0, 7) === firstMonth) i++;
      if (i === 0) i = 1;
      var rows = ds.splice(0, i);
      var agg = {
        month: firstMonth,
        open_equity: Math.round(Number(rows[0].open) || 0),
        close_equity: Math.round(Number(rows[rows.length - 1].close) || 0),
        high: 0, low: Infinity,
        runs: 0, trades: 0, wins: 0, losses: 0, realized_pnl_krw: 0
      };
      rows.forEach(function (r) {
        agg.high = Math.max(agg.high, Number(r.high) || 0);
        agg.low = Math.min(agg.low, Number(r.low != null ? r.low : r.open) || 0);
        agg.runs += Number(r.runs) || 0; agg.trades += Number(r.trades) || 0;
        agg.wins += Number(r.wins) || 0; agg.losses += Number(r.losses) || 0;
        agg.realized_pnl_krw += Number(r.pnl_krw) || 0;
      });
      if (!isFinite(agg.low)) agg.low = agg.open_equity;
      agg.realized_pnl_krw = Math.round(agg.realized_pnl_krw);
      var ex = null;
      for (var j = 0; j < led.monthly_summary.length; j++) {
        if (led.monthly_summary[j].month === firstMonth) { ex = led.monthly_summary[j]; break; }
      }
      if (ex) {
        ex.close_equity = agg.close_equity;
        ex.high = Math.max(Number(ex.high) || 0, agg.high);
        ex.low = Math.min(Number(ex.low) || agg.low, agg.low);
        ex.runs += agg.runs; ex.trades += agg.trades; ex.wins += agg.wins; ex.losses += agg.losses;
        ex.realized_pnl_krw = Math.round((Number(ex.realized_pnl_krw) || 0) + agg.realized_pnl_krw);
      } else {
        led.monthly_summary.push(agg);
      }
      if (led.monthly_summary.length > CAPS.MONTHLY) led.monthly_summary = led.monthly_summary.slice(-CAPS.MONTHLY);
    }
    led.daily_summary = ds;
    return ds;
  }

  /* ── 외부 시세 429 차단 방어 — 지수 백오프(60→120→300→900초) + 장중/장외 TTL ── */
  var NET_KEY = 'donjul_radar_net_v1';
  var BACKOFF_STEPS = [60, 120, 300, 900];
  function loadNetState() {
    var n = lsGet(NET_KEY, null) || {};
    return {
      consecutive_errors: Number(n.consecutive_errors || 0),
      backoff_until: n.backoff_until || null,
      backoff_seconds: Number(n.backoff_seconds || 0),
      last_429_at: n.last_429_at || null,
      last_ok_at: n.last_ok_at || null,
      last_error: n.last_error || null
    };
  }
  function saveNetState(n) { return lsSet(NET_KEY, n); }
  function noteNetFailure(status, msg) {
    var n = loadNetState();
    n.consecutive_errors = Number(n.consecutive_errors || 0) + 1;
    var idx = Math.min(n.consecutive_errors - 1, BACKOFF_STEPS.length - 1);
    var secs = BACKOFF_STEPS[idx];
    n.backoff_seconds = secs;
    n.backoff_until = new Date(Date.now() + secs * 1000).toISOString();
    if (status === 429) n.last_429_at = isoNow();
    n.last_error = String(status || '') + (msg ? ' ' + String(msg).slice(0, 80) : '');
    saveNetState(n);
    return n;
  }
  function noteNetSuccess() {
    var n = loadNetState();
    n.consecutive_errors = 0; n.backoff_until = null; n.backoff_seconds = 0;
    n.last_ok_at = isoNow(); n.last_error = null;
    saveNetState(n);
    return n;
  }
  function backoffRemainSec() {
    var n = loadNetState();
    if (!n.backoff_until) return 0;
    var t = Date.parse(n.backoff_until);
    if (!t || Date.now() >= t) return 0;
    return Math.ceil((t - Date.now()) / 1000);
  }
  function marketOpenNow() {
    var k = nowKst(), day = k.getUTCDay(), m = k.getUTCHours() * 60 + k.getUTCMinutes();
    if (day < 1 || day > 5) return false;          // 주말
    if (m >= 540 && m < 930) return true;          // 🇰🇷 한국장 09:00~15:30 KST
    if (m >= 1350 || m < 300) return true;         // 🇺🇸 미국장 22:30~05:00 KST
    return false;
  }
  function effectiveSnapshotTtlMs() {
    if (backoffRemainSec() > 0) return Infinity;   // 백오프 중 — 외부 호출 생략(캐시 사용)
    return marketOpenNow() ? 60000 : 600000;       // 장중 60초 · 장외/주말 10분
  }

  function compactLedger(led, caps) {
    caps = caps || CAPS;
    led.trades = led.trades || [];
    if (led.trades.length > caps.TRADES) {
      var drop = led.trades.length - caps.TRADES;
      led.trades.splice(0, drop);
      ensureStats(led).archived_trade_count = Number(led.stats.archived_trade_count || 0) + drop;
    }
    led.equity_curve = compactEquityCurve(led.equity_curve || [], caps.EQUITY);
    led.run_log = (led.run_log || []).slice(-caps.RUN_LOG);
    if (led.daily_summary && led.daily_summary.length > caps.DAILY) { promoteDailyToMonthly(led); }
    if (led.monthly_summary && led.monthly_summary.length > (caps.MONTHLY || CAPS.MONTHLY)) led.monthly_summary = led.monthly_summary.slice(-(caps.MONTHLY || CAPS.MONTHLY));
    if (led.capital_history && led.capital_history.length > caps.CAP_HISTORY) led.capital_history = led.capital_history.slice(-caps.CAP_HISTORY);
    led.stats = ensureStats(led);
    led.stats.active_days = (led.daily_summary || []).length;
    led.stats.total_runs = Number(led.total_runs) || 0;
    return led;
  }
  function jsonBytes(obj) {
    var str;
    try { str = JSON.stringify(obj); } catch (e) { return 0; }
    try { if (typeof Blob !== 'undefined') return new Blob([str]).size; } catch (e1) {}
    try { return unescape(encodeURIComponent(str)).length; } catch (e2) {}
    return str.length;
  }

  /* ── 지표 ─────────────────────────────────────────────────────────── */
  function indicators(q) {
    var closes = (q.closes || []).filter(function (x) { return x != null; }).map(Number);
    var vols = (q.volumes || []).filter(function (x) { return x != null; }).map(Number);
    var price = num(q.price); if (price == null) price = closes.length ? closes[closes.length - 1] : 0;
    var s5 = sma(closes, 5), s20 = sma(closes, 20), s60 = sma(closes, 60);
    var cPrev = closes.length >= 2 ? closes.slice(0, -1) : closes;
    var s20p = sma(cPrev, 20) || s20;
    var s60p = sma(cPrev, 60) || s60;
    var chg = num(q.changePct);
    if (chg == null) {
      var prev = closes.length >= 2 ? closes[closes.length - 2] : price;
      chg = prev ? (price - prev) / prev * 100 : 0;
    }
    var ret5 = closes.length >= 6 ? (price / closes[closes.length - 6] - 1) * 100 : chg;
    var ret20 = closes.length >= 21 ? (price / closes[closes.length - 21] - 1) * 100 : ret5;
    var hi20 = closes.length >= 2 ? Math.max.apply(null, closes.slice(-20)) : price;
    var lo20 = closes.length >= 2 ? Math.min.apply(null, closes.slice(-20)) : price;
    var vols20 = vols.slice(-20);
    var avgVol = vols20.length ? sum(vols20) / vols20.length : 0;
    var volRatio = (vols.length && avgVol > 0) ? vols[vols.length - 1] / avgVol : 1;
    var rets = dailyReturns(closes, 60);
    var volPct = stdev(rets) * 100 * Math.sqrt(252);
    var rsiV = rsi(closes, 14);
    return {
      price: price, sma5: s5, sma20: s20, sma60: s60, sma20_prev: s20p, sma60_prev: s60p,
      rsi14: rsiV, changePct: chg, ret5: ret5, ret20: ret20, high20: hi20, low20: lo20,
      vol_ratio: volRatio, vol_pct: volPct, vol_of_day: stdev(rets.slice(-20)) * 100,
      overheated: !!(chg >= 12 || (rsiV != null && rsiV >= 78) || (s20 && price > s20 * 1.25))
    };
  }

  /* ── 타임머신 10,000회 ────────────────────────────────────────────── */
  function timemachine(closes, price, upperPct, lowerPct, horizon, nSims, seed) {
    horizon = horizon || 10; nSims = nSims || 10000;
    var rets = dailyReturns(closes, 60);
    if (rets.length < 10 || !price) {
      return { ok: false, nSims: 0, horizonDays: horizon, probTargetPct: null, probLowerPct: null, probNeitherPct: null };
    }
    var upPx = price * (1 + upperPct / 100), loPx = price * (1 + lowerPct / 100);
    var rng = mulberry32(seed || 1), n = rets.length, hitUp = 0, hitLo = 0;
    for (var s = 0; s < nSims; s++) {
      var p = price, done = false;
      for (var d = 0; d < horizon; d++) {
        p *= (1 + rets[Math.floor(rng() * n)]);
        if (p >= upPx) { hitUp++; done = true; break; }
        if (p <= loPx) { hitLo++; done = true; break; }
      }
    }
    return {
      ok: true, nSims: nSims, horizonDays: horizon,
      probTargetPct: Math.round(hitUp / nSims * 10000) / 100,
      probLowerPct: Math.round(hitLo / nSims * 10000) / 100,
      probNeitherPct: Math.round((nSims - hitUp - hitLo) / nSims * 10000) / 100,
      sampleReturns: n
    };
  }

  /* ── 7역할 ────────────────────────────────────────────────────────── */
  function stateOf(score) { return score >= 12 ? 'red' : (score <= -12 ? 'blue' : 'gray'); }
  function colorLabel(state) { return state === 'red' ? '빨강' : (state === 'blue' ? '파랑' : '중립'); }
  function makeRole(id, state, score, headline, note) {
    return {
      id: id, full: ROLE_FULL[id], state: state, colorLabel: colorLabel(state),
      score: Math.round(score * 10) / 10, headline: headline || '',
      note: note || (colorLabel(state) + ' · ' + (Math.round(score * 10) / 10).toFixed(1))
    };
  }
  function idxScore(idx) {
    if (!idx) return { score: 0, text: '지수 데이터 없음' };
    var closes = (idx.closes || []).filter(function (x) { return x != null; }).map(Number);
    var price = num(idx.price); if (price == null) price = closes.length ? closes[closes.length - 1] : 0;
    if (!closes.length || !price) return { score: 0, text: '지수 데이터 없음' };
    var s20 = sma(closes, 20), s60 = sma(closes, 60);
    var chg = num(idx.changePct) || 0, sc = 0;
    if (s20) sc += price >= s20 ? 30 : -30;
    if (s20 && s60) sc += s20 >= s60 ? 20 : -20;
    sc += cap(chg * 8, -25, 25);
    if (closes.length >= 6) sc += cap((price / closes[closes.length - 6] - 1) * 100 * 3, -20, 20);
    sc = cap(sc, -100, 100);
    return {
      score: sc,
      text: (idx.name || '지수') + ' ' + (s20 && price >= s20 ? '20일선 위' : '20일선 아래') + ' · 일 ' +
        (chg >= 0 ? '+' : '') + chg.toFixed(2) + '%'
    };
  }
  function roleMacro(snapshot, market) {
    var idxs = snapshot.indices || {};
    var parts = market === 'KR' ? [idxs['^KS11'], idxs['^KQ11']] : [idxs['^GSPC'], idxs['^IXIC']];
    var scores = [], texts = [];
    parts.forEach(function (p) { if (p) { var r = idxScore(p); scores.push(r.score); texts.push(r.text); } });
    if (!scores.length) return makeRole('MACRO', 'gray', 0, '시장 지수 데이터 없음');
    var sc = sum(scores) / scores.length;
    return makeRole('MACRO', stateOf(sc), sc, texts.slice(0, 2).join(' · '));
  }
  function roleChart(ind) {
    var price = ind.price, s20 = ind.sma20, s60 = ind.sma60, sc = 0;
    if (s20) sc += price >= s20 ? 30 : -30;
    if (s20 && s60) sc += s20 >= s60 ? 25 : -25;
    sc += cap(ind.ret5 * 2.5, -25, 25);
    sc += cap(ind.ret20 * 1.5, -20, 20);
    if (ind.rsi14 != null) { if (ind.rsi14 >= 78) sc -= 15; else if (ind.rsi14 <= 30) sc += 10; }
    sc = cap(sc, -100, 100);
    var hl = '5일 ' + (ind.ret5 >= 0 ? '+' : '') + ind.ret5.toFixed(2) + '% · 20일 ' + (ind.ret20 >= 0 ? '+' : '') +
      ind.ret20.toFixed(2) + '% · RSI ' + (ind.rsi14 != null ? ind.rsi14.toFixed(1) : '–') +
      ' · 20일선 ' + (s20 && price >= s20 ? '위' : '아래');
    return makeRole('CHART', stateOf(sc), sc, hl);
  }
  function roleFlow(ind) {
    var sc = 0, vr = ind.vol_ratio;
    sc += cap((vr - 1) * 40, -30, 30) * (ind.changePct >= 0 ? 1 : -1);
    sc += cap(ind.changePct * 4, -25, 25);
    sc -= cap(ind.vol_of_day - 2, 0, 20);
    if (ind.high20 && ind.price >= ind.high20 * 0.97) sc += 10;
    else if (ind.low20 && ind.price <= ind.low20 * 1.03) sc -= 10;
    sc = cap(sc, -100, 100);
    var hl = '거래량 배수 ' + vr.toFixed(2) + ' · 일변동성 ' + ind.vol_of_day.toFixed(2) + '% · 하루 ' +
      (ind.changePct >= 0 ? '+' : '') + ind.changePct.toFixed(2) + '%';
    return makeRole('FLOW', stateOf(sc), sc, hl);
  }
  function roleTimemachine(tm, upperPct, lowerPct) {
    if (!tm || !tm.ok) return makeRole('TIMEMACHINE', 'gray', 0, '타임머신 표본 부족');
    var diff = (tm.probTargetPct || 0) - (tm.probLowerPct || 0);
    var sc = cap(diff, -100, 100);
    var hl = '10,000회 시뮬 · 상단(+' + upperPct.toFixed(1) + '%) ' + tm.probTargetPct.toFixed(2) +
      '% vs 하단(' + lowerPct.toFixed(1) + '%) ' + tm.probLowerPct.toFixed(2) + '%';
    return makeRole('TIMEMACHINE', stateOf(sc), sc, hl);
  }
  function roleRisk(pf, ind) {
    var pc = Number(pf.positionsCount || 0), mp = Number(pf.maxPositions || 5);
    if (pf.haltedEntries) return makeRole('RISK', 'blue', -40, '일일 손실 한도 도달 — 당일 가상 진입 중단', '파랑 · -40.0');
    if (ind.overheated) return makeRole('RISK', 'blue', -30, '과열 구간 — 가상 진입 보류', '파랑 · -30.0');
    if (pc >= mp) return makeRole('RISK', 'gray', 0, '최대 가상 포지션 ' + pc + '/' + mp + ' 도달', '중립 · 0.0');
    return makeRole('RISK', 'red', 25, '리스크 한도 통과 (' + pc + '/' + mp + ')', '빨강 · 25.0');
  }
  function buildEntryGuide(ind, upperPct, lowerPct) {
    var price = ind.price;
    var hi = ind.high20 || price;
    var s20 = ind.sma20 || price;
    var lowZ = Math.min(price, s20) * 0.985;
    var highZ = Math.max(Math.min(price, s20) * 1.005, lowZ * 1.005);
    return {
      pullbackZone: { low: r2(lowZ), high: r2(highZ) },
      breakoutPrice: r2(Math.max(price, hi) * 1.002),
      targetPrice: r2(price * (1 + upperPct / 100)),
      stopPrice: r2(price * (1 + lowerPct / 100)),
      rrRatio: (upperPct > 0 && lowerPct < 0) ? (Math.abs(upperPct / lowerPct)).toFixed(2) : '–',
      supportBasis: '20일선 ' + (s20 ? ((price / s20 - 1) * 100).toFixed(1) : '0.0') + '% 이격'
    };
  }
  function auditWords(payload) {
    var blob;
    try { blob = JSON.stringify(payload); } catch (e) { blob = String(payload); }
    var hits = FORBIDDEN_WORDS.filter(function (w) { return blob.indexOf(w) >= 0; });
    return { ok: hits.length === 0, hits: hits, checked: FORBIDDEN_WORDS.length };
  }

  /* ── 원장 ─────────────────────────────────────────────────────────── */
  function freshLedger(settings) {
    var st = clone(DEFAULT_SETTINGS);
    if (settings) Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (settings[k] != null) st[k] = settings[k]; });
    normMoneySettings(st);
    var cap = Number(st.capital_krw) || CAPITAL_KRW;
    var t = isoNow();
    return {
      schema: SCHEMA_LEDGER, app: 'donjul-radar-engine', engine_version: ENGINE_VERSION,
      capital_krw: cap, start_date: START_DATE, created_at: t, updated_at: t,
      total_runs: 0, run_log: [], settings: st, cash_krw: cap,
      positions: [], trades: [], equity_curve: [], daily_equity: [], daily_summary: [], monthly_summary: [], capital_history: [],
      portfolio: {
        capitalKrw: cap, equityKrw: cap, cashKrw: cap, investedKrw: 0,
        exposurePct: 0, netPnlKrw: 0, netPnlPct: 0, winRatePct: null, mddPct: 0, roundCount: 0,
        maxPositions: Number(st.candidate_count) || 6, haltedEntries: false, positionsCount: 0, tradesCount: 0
      },
      last_radar: null, candidates: [], last_run_at: null, last_run_status: 'never',
      data_freshness: 'UNKNOWN', data_source: 'Yahoo Finance 공개 chart API (무료 · API 키 0)',
      fx_usdkrw: 1400, trade_cost_note: '가상 체결 비용: 매수 0.03% / 매도 KR 0.23%(수수료+거래세) · US 0.03%',
      guards: { realOrders: 0, brokerLinked: false, withdrawAllowed: false, realMoneyKrw: 0 },
      word_audit: { ok: true, hits: [], checked: FORBIDDEN_WORDS.length },
      legal: LEGAL, reset_at: null, reset_history: []
    };
  }
  function normalizeLedger(led) {
    if (!led || typeof led !== 'object') return freshLedger();
    var base = freshLedger(led.settings);
    Object.keys(base).forEach(function (k) { if (led[k] === undefined || led[k] === null) led[k] = base[k]; });
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (led.settings[k] == null) led.settings[k] = DEFAULT_SETTINGS[k]; });
    if (led.settings.interval_seconds == null) led.settings.interval_seconds = 300;
    syncIntervalMinutes(led.settings);
    normMoneySettings(led.settings);
    if (!Array.isArray(led.capital_history)) led.capital_history = [];
    led.schema = SCHEMA_LEDGER;
    if (!Array.isArray(led.run_log)) led.run_log = [];
    if (!Array.isArray(led.positions)) led.positions = [];
    if (!Array.isArray(led.trades)) led.trades = [];
    if (!Array.isArray(led.equity_curve)) led.equity_curve = [];
    if (!Array.isArray(led.daily_equity)) led.daily_equity = [];
    ensureStats(led);
    if (led.daily_equity_summary_only) { try { delete led.daily_equity; } catch (e) {} }
    return compactLedger(led, CAPS);
  }

  function computeMdd(curve, capital) {
    // 곡선 자체의 고점 기준으로 낙폭 계산 (시작 자본금이 아니라) — 자본금 차액 반영 후 MDD 왜곡 방지
    var peak = null, mdd = 0;
    (curve || []).forEach(function (e) {
      var v = num(e && e.equityKrw); if (v == null) return;
      if (peak == null) peak = v;
      if (v > peak) peak = v;
      if (peak > 0) { var dd = (peak - v) / peak * 100; if (dd > mdd) mdd = dd; }
    });
    return Math.round(mdd * 100) / 100;
  }
  function refreshPortfolio(led, fx) {
    var positions = led.positions || [];
    positions.forEach(function (p) {
      var lp = num(p.lastPx), ep = num(p.entryPx);
      var mm = p.market === 'US' ? fx : 1;
      if (lp == null || ep == null) return;
      p.unrealPct = Math.round((lp - ep) / ep * 10000) / 100;
      p.unrealKrw = Math.round((Number(p.qty) || 0) * (lp - ep) * mm);
    });
    var invested = 0;
    positions.forEach(function (p) {
      var lp = num(p.lastPx); if (lp == null) lp = num(p.entryPx) || 0;
      invested += (Number(p.qty) || 0) * lp * (p.market === 'US' ? fx : 1);
    });
    var cash = Number(led.cash_krw) || 0;
    var capital = Number(led.capital_krw) || CAPITAL_KRW;
    var equity = cash + invested;
    var trades = led.trades || [];
    var st = led.stats || {};
    var closed = Number(st.closed_trades != null ? st.closed_trades : trades.length);
    var wins = Number(st.wins != null ? st.wins : trades.filter(function (t) { return (num(t.netPnlPct) || 0) > 0; }).length);
    var losses = Number(st.losses != null ? st.losses : (closed - wins));
    var grossWin = 0, grossLoss = 0;
    trades.forEach(function (t) {
      var v = num(t.netPnlKrw) || 0;
      if (v > 0) grossWin += v; else if (v < 0) grossLoss += -v;
    });
    var curveMdd = computeMdd(led.equity_curve, capital);
    if (led.stats && Number(led.stats.max_drawdown_pct || 0) > curveMdd) led.stats.max_drawdown_pct = curveMdd;
    var pf = {
      capitalKrw: Math.round(capital), equityKrw: Math.round(equity), cashKrw: Math.round(cash),
      investedKrw: Math.round(invested), exposurePct: equity > 0 ? Math.round(invested / equity * 1000) / 10 : 0,
      netPnlKrw: Math.round(equity - capital), netPnlPct: capital ? Math.round((equity - capital) / capital * 10000) / 100 : 0,
      winRatePct: closed > 0 ? Math.round(wins / closed * 1000) / 10 : null,
      mddPct: Math.max(curveMdd, Number(st.max_drawdown_pct || 0)),
      roundCount: Number(led.total_runs) || 0,
      maxPositions: Number(led.settings.candidate_count) || 6, haltedEntries: !!led.halted_entries,
      positionsCount: positions.length, tradesCount: closed,
      wins: wins, losses: losses, feesKrw: Math.round(Number(st.total_fees_krw || 0)),
      realizedPnlKrw: Math.round(Number(st.realized_pnl_krw || 0)), archivedTrades: Number(st.archived_trade_count || 0),
      profitFactor: grossLoss > 0 ? Math.round(grossWin / grossLoss * 100) / 100 : null
    };
    led.portfolio = pf;
    return pf;
  }
  function startOfDayEquity(led) {
    var today = todayKst();
    var ds = led.daily_summary || [], prev = null;
    for (var i = 0; i < ds.length; i++) if (ds[i].date && ds[i].date < today) prev = ds[i];
    if (prev && num(prev.close) != null) return Number(prev.close);
    for (var j = ds.length - 1; j >= 0; j--) {
      if (ds[j].date === today && num(ds[j].open) != null) return Number(ds[j].open);
    }
    return Number(led.capital_krw) || CAPITAL_KRW;
  }
  function scanScore(q, ind, strategyMode) {
    if (strategyMode === 'scalp_flow') return scanScoreScalpFlow(q, ind);
    var sc = 0;
    sc += cap(ind.changePct, -15, 15) * 0.8;
    sc += cap(ind.ret5, -20, 20) * 0.55;
    sc += cap(ind.ret20, -40, 40) * 0.35;
    sc += (ind.sma20 && ind.price >= ind.sma20) ? 8 : -5;
    sc += (ind.sma20 && ind.sma60 && ind.sma20 >= ind.sma60) ? 5 : -3;
    sc -= cap(ind.vol_pct - 25, 0, 60) * 0.25;
    return Math.round(sc * 100) / 100;
  }
  /* ⚡ 단타 수급 우선 점수 — FLOW(거래량 배수·일변동성·당일 등락률) 비중 확대
     + 동적 수급 편입(source=dynamic_kr|dynamic_us · 매 회차 거래대금/거래량/상승률 TOP) +15 가산
     + 과열(당일 +12%·RSI 78·20일선 +25% 이격)은 정렬 상한 25점 → 7역할 RISK 보류 유지 + 비과열 수급주가 TOP 6 로
     (radar_runner.py scan_score_scalp_flow 와 동일 공식) */
  function scanScoreScalpFlow(q, ind) {
    var sc = 0;
    var chg = ind.changePct;
    var vr = ind.vol_ratio || 1;
    sc += cap(chg, -15, 15) * 1.10;
    sc += cap(ind.ret5, -20, 20) * 0.30;
    sc += cap(ind.ret20, -40, 40) * 0.12;
    sc += (ind.sma20 && ind.price >= ind.sma20) ? 6 : -6;
    sc += (ind.sma20 && ind.sma60 && ind.sma20 >= ind.sma60) ? 3 : -3;
    sc += cap((vr - 1) * 14, -14, 42);
    sc += cap(chg, -12, 12) * 1.25;
    sc += cap(ind.vol_of_day || 0, 0, 12) * 0.9;
    if (chg > 0 && vr >= 1.5) sc += 10;
    sc -= cap(ind.vol_pct - 25, 0, 60) * 0.08;
    var src = String((q && q.source) || '');
    if (src === 'dynamic_kr' || src === 'dynamic_us') sc += 15;
    if (ind.overheated) sc = Math.min(sc, 25);
    return Math.round(sc * 100) / 100;
  }
  function kindOf(q, ind) {
    if (ind.changePct >= 5) return '당일 급등';
    if (ind.sma20 && ind.sma60 && ind.price > ind.sma20 && ind.sma20 > ind.sma60) return '우상향 추세';
    return '관찰 후보';
  }

  /* ── 한 회차 실행 (ledger 제자리 누적 갱신) ───────────────────────── */
  function runCycle(led, snapshot, source) {
    var t0 = Date.now();
    led = normalizeLedger(led);
    var settings = led.settings;
    var upper = Number(settings.upper_pct), lower = Number(settings.lower_pct), trail = Number(settings.trail_pct);
    var maxPick = Math.max(1, Number(settings.candidate_count) || 6);
    var scope = String(settings.market_scope || 'ALL').toUpperCase();
    var strategyMode = (settings.strategy_mode === 'balanced') ? 'balanced' : 'scalp_flow';
    settings.strategy_mode = strategyMode;
    var fx = Number(snapshot.fx_usdkrw) || Number(led.fx_usdkrw) || 1400;
    led.fx_usdkrw = Math.round(fx * 100) / 100;

    var runNo = (Number(led.total_runs) || 0) + 1;
    var at = isoNow();
    led.total_runs = runNo;

    var quotes = snapshot.quotes || [];
    var qBySym = {}, indBySym = {};
    quotes.forEach(function (q) {
      qBySym[q.symbol] = q;
      try { indBySym[q.symbol] = indicators(q); } catch (e) {}
    });
    var fresh = quotes.length ? 'LIVE' : 'STALE';
    if (snapshot.data_freshness === 'STALE') fresh = 'STALE';
    led.data_freshness = fresh;
    led.snapshot_at = snapshot.at || null;
    led.last_run_at = at;

    if (!quotes.length) {
      led.halted_entries = false;
      var pf0 = refreshPortfolio(led, fx);
      led.last_run_status = 'stale';
      var rec0 = {
        run: runNo, at: shortAt(at), source: source || 'pc-browser', status: 'stale', data_freshness: 'STALE',
        scanCount: 0, candidates: 0, entered: 0, exited: 0, equityKrw: pf0.equityKrw, pnlPct: pf0.netPnlPct
      };
      led.run_log.push(rec0); led.run_log = led.run_log.slice(-CAPS.RUN_LOG);
      led.equity_curve.push({ run: runNo, at: shortAt(at), equityKrw: pf0.equityKrw, pnlPct: pf0.netPnlPct });
      led.equity_curve = compactEquityCurve(led.equity_curve, CAPS.EQUITY);
      var st0 = ensureStats(led); st0.total_runs = runNo; if (!st0.first_started_at) st0.first_started_at = at;
      led.updated_at = at;
      return rec0;
    }

    // 1) 보유 포지션 갱신 · 자동 가상 정리
    var autoClosed = [], still = [];
    (led.positions || []).forEach(function (p) {
      var q = qBySym[p.ySymbol], ind = q ? indBySym[p.ySymbol] : null;
      if (q && ind) {
        var px = Number(ind.price);
        p.lastPx = r2(px);
        p.lastPxKrw = Math.round(px * (p.market === 'US' ? fx : 1));
        p.lastAt = at;
        p.peakPx = r2(Math.max(Number(p.peakPx) || px, px));
        p.unrealPct = Math.round((px - Number(p.entryPx)) / Number(p.entryPx) * 10000) / 100;
      }
      var exitReason = null, lp = num(p.lastPx);
      if (lp != null) {
        if (lp >= Number(p.targetPx)) exitReason = '상단 목표 도달';
        else if (lp <= Number(p.stopPx)) exitReason = '하단 기준 도달';
        else if (Number(p.peakPx || 0) > Number(p.entryPx)) {
          var dd = (Number(p.peakPx) - lp) / Number(p.peakPx) * 100;
          if (dd >= trail) exitReason = '고점 대비 추적 정리';
        }
      }
      if (exitReason && lp != null) {
        var mult = p.market === 'US' ? fx : 1;
        var qty = Number(p.qty), ep = Number(p.entryPx);
        var buyFee = qty * ep * mult * (BUY_FEE_PCT / 100);
        var sellFeePct = p.market === 'KR' ? SELL_FEE_PCT_KR : SELL_FEE_PCT_US;
        var sellFee = qty * lp * mult * (sellFeePct / 100);
        var gross = qty * (lp - ep) * mult;
        var net = gross - buyFee - sellFee;
        var cost = qty * ep * mult;
        var netPct = cost ? net / cost * 100 : 0;
        led.cash_krw = Number(led.cash_krw) + qty * lp * mult - sellFee;
        var stX = ensureStats(led);
        stX.closed_trades = Number(stX.closed_trades || 0) + 1;
        if (netPct > 0) stX.wins = Number(stX.wins || 0) + 1; else if (netPct < 0) stX.losses = Number(stX.losses || 0) + 1;
        stX.realized_pnl_krw = Math.round(Number(stX.realized_pnl_krw || 0) + net);
        stX.total_fees_krw = Math.round(Number(stX.total_fees_krw || 0) + sellFee + buyFee);
        var tr = {
          id: 'T' + runNo + '-' + p.code, symbol: p.symbol, code: p.code, name: p.name,
          market: p.market, kind: p.kind, qty: qty, entryPx: r2(ep), exitPx: r2(lp),
          entryPxKrw: r2(p.entryPxKrw), exitPxKrw: Math.round(lp * mult),
          entryAt: shortAt(p.entryAt), exitAt: shortAt(at), entryRound: p.entryRound, exitRound: runNo,
          holdRuns: runNo - Number(p.entryRound || runNo),
          netPnlPct: Math.round(netPct * 100) / 100, netPnlKrw: Math.round(net),
          result: netPct > 0 ? '익' : (netPct < 0 ? '손' : '본전'), reason: exitReason
        };
        led.trades.push(tr); autoClosed.push(tr);
        if (led.trades.length > CAPS.TRADES) {
          var dropN = led.trades.length - CAPS.TRADES;
          led.trades.splice(0, dropN);
          ensureStats(led).archived_trade_count = Number(led.stats.archived_trade_count || 0) + dropN;
        }
      } else {
        if (lp == null) { p.lastPx = p.lastPx != null ? p.lastPx : p.entryPx; p.lastPxKrw = p.lastPxKrw != null ? p.lastPxKrw : p.entryPxKrw; }
        still.push(p);
      }
    });
    led.positions = still;

    // 2) 일일 손실 한도
    var sod = startOfDayEquity(led);
    var pfPre = refreshPortfolio(led, fx);
    var dayPnl = sod ? (pfPre.equityKrw - sod) / sod * 100 : 0;
    var halted = dayPnl <= -3;
    led.halted_entries = halted;

    // 3) 스캔
    var scopeQuotes = [];
    quotes.forEach(function (q) {
      if (scope === 'KR' && q.market !== 'KR') return;
      if (scope === 'US' && q.market !== 'US') return;
      var ind = indBySym[q.symbol]; if (!ind) return;
      scopeQuotes.push({ q: q, ind: ind, score: scanScore(q, ind, strategyMode) });
    });
    scopeQuotes.sort(function (a, b) { return b.score - a.score; });
    var picked = scopeQuotes.slice(0, maxPick);
    var heldSyms = {};
    led.positions.forEach(function (p) { heldSyms[p.ySymbol] = true; });

    // 4) 7역할
    var candidates = [], opened = [];
    picked.forEach(function (it) {
      var q = it.q, ind = it.ind, sscore = it.score;
      var kind = kindOf(q, ind);
      var tm = timemachine(q.closes || [], ind.price, upper, lower, 10, (global.__DJR_SIM_N__ || 10000), 1000 * runNo + symSeed(q.symbol));
      var rMacro = roleMacro(snapshot, q.market), rChart = roleChart(ind), rFlow = roleFlow(ind), rTm = roleTimemachine(tm, upper, lower);
      var rRisk = roleRisk(pfPre, ind);
      var signal = [rMacro, rChart, rFlow, rTm];
      var votes = { red: 0, blue: 0, gray: 0 };
      signal.forEach(function (r) { votes[r.state]++; });
      var cons = Math.round(sum(signal.map(function (r) { return r.score; })) / signal.length * 10) / 10;
      var verdict = (cons >= 12 && votes.red >= 2) ? 'red' : ((cons <= -12 && votes.blue >= 2) ? 'blue' : 'gray');
      var vlabel = verdict === 'red' ? '빨강 우위' : (verdict === 'blue' ? '파랑 우위' : '중립');
      var overheated = !!ind.overheated;
      var eligible = verdict === 'red' && !overheated && !halted && ((tm.probTargetPct || 0) >= (tm.probLowerPct || 0));
      var action, actionLabel, reason;
      if (halted) { action = 'blocked'; actionLabel = '가상 진입 중단'; reason = '일일 손실 한도 도달'; }
      else if (overheated) { action = 'blocked'; actionLabel = '가상 진입 보류'; reason = '과열 구간 — 관찰'; }
      else if (verdict !== 'red') { action = 'watch'; actionLabel = '가상 진입 보류'; reason = vlabel + ' — 관찰'; }
      else if (heldSyms[q.symbol]) { action = 'holding'; actionLabel = '가상 보유 유지'; reason = '이미 가상 보유 중'; }
      else if (led.positions.length + opened.length >= maxPick) { action = 'blocked'; actionLabel = '가상 진입 보류'; reason = '최대 가상 포지션 ' + (led.positions.length + opened.length) + '/' + maxPick + ' 도달'; }
      else if (eligible) { action = 'eligible'; actionLabel = '가상 진입 조건 충족'; reason = '빨강 우위 · 리스크 한도 통과'; }
      else { action = 'watch'; actionLabel = '가상 진입 보류'; reason = '확률 검증 대기'; }

      var cand = {
        symbol: q.code, ySymbol: q.symbol, name: q.name, market: q.market, kind: kind,
        price: r2(ind.price), changePct: r2(ind.changePct), currency: q.currency,
        verdict: verdict, verdictLabel: vlabel, colorLabel: colorLabel(verdict),
        consensusScore: cons, votes: votes, scanScore: sscore,
        eligible: eligible, overheated: overheated, entered: false,
        action: action, actionLabel: actionLabel, reason: reason,
        roles: [rMacro, rChart, rFlow, rTm, rRisk],
        timemachine: tm, entryGuide: buildEntryGuide(ind, upper, lower),
        rsi14: r4(ind.rsi14), sma20: r2(ind.sma20), ret5: r2(ind.ret5), ret20: r2(ind.ret20),
        source: q.source || 'core', flowTag: q.flow_tag || null, flowRank: q.flow_rank != null ? q.flow_rank : null,
        volRatio: r2(ind.vol_ratio)
      };

      // 5) 가상 진입
      if (action === 'eligible') {
        var mm = q.market === 'US' ? fx : 1;
        var px = Number(ind.price);
        var cashAvail = Number(led.cash_krw);
        var eqNow = Number(pfPre.equityKrw) || Number(led.capital_krw) || CAPITAL_KRW;
        var alloc;
        if (settings.order_mode === 'amount' && Number(settings.order_amount_krw) > 0) {
          alloc = Math.min(cashAvail, Number(settings.order_amount_krw));
        } else if (settings.order_mode === 'pct' && Number(settings.order_pct) > 0) {
          alloc = Math.min(cashAvail, eqNow * Number(settings.order_pct) / 100);
        } else {
          alloc = Math.min(cashAvail, (eqNow / maxPick) * 0.98);
        }
        var qty = Math.floor(px * mm > 0 ? alloc / (px * mm) : 0);
        var notional = qty * px * mm, fee = notional * (BUY_FEE_PCT / 100);
        while (qty >= 1 && notional + fee > cashAvail) {
          qty -= 1; notional = qty * px * mm; fee = notional * (BUY_FEE_PCT / 100);
        }
        if (qty >= 1) {
          led.cash_krw = cashAvail - notional - fee;
          var stE = ensureStats(led);
          stE.total_fees_krw = Math.round(Number(stE.total_fees_krw || 0) + fee);
          if (!stE.first_started_at) stE.first_started_at = at;
          var pos = {
            id: 'P' + runNo + '-' + q.code, symbol: q.symbol, ySymbol: q.symbol, code: q.code,
            name: q.name, market: q.market, kind: kind, qty: qty,
            entryPx: r2(px), entryPxKrw: Math.round(px * mm), entryAt: shortAt(at), entryRound: runNo,
            entryFx: Math.round(fx * 100) / 100, targetPct: upper, stopPct: lower, trailPct: trail,
            targetPx: r2(px * (1 + upper / 100)), stopPx: r2(px * (1 + lower / 100)), peakPx: r2(px),
            lastPx: r2(px), lastPxKrw: Math.round(px * mm), lastAt: at, unrealPct: 0, unrealKrw: 0,
            entryGuide: clone(cand.entryGuide),
            timemachine: { probTargetPct: tm.probTargetPct, probLowerPct: tm.probLowerPct },
            roles: cand.roles.map(function (r) { return { id: r.id, state: r.state, score: r.score }; }),
            consensusScore: cons
          };
          led.positions.push(pos); opened.push(pos);
          cand.entered = true; cand.action = 'entered'; cand.actionLabel = '가상 진입 실행';
          cand.reason = '7역할 합의 빨강 우위 — 가상 자금 ' + Math.round(qty * px * mm).toLocaleString('ko-KR') + '원 투입';
        }
      }
      candidates.push(cand);
    });

    // 6) 포트폴리오
    var pf = refreshPortfolio(led, fx);
    var wa = auditWords({ candidates: candidates, last_radar: { roles: candidates.length ? candidates[0].roles : [] } });
    var rAuditor = makeRole(
      'AUDITOR', wa.ok ? 'red' : 'blue', wa.ok ? 30 : -30,
      '금지 단어 ' + wa.hits.length + '건 · 원장 누적 ' + runNo + '회 · 가상 청산 ' + led.trades.length + '건 · 승률 ' +
        (pf.winRatePct != null ? pf.winRatePct.toFixed(1) + '%' : '–'),
      (wa.ok ? '통과 · ' : '주의 · ') + '금지 단어 ' + wa.hits.length + '/' + wa.checked
    );

    var focus = null;
    candidates.forEach(function (c) { if (!focus && c.entered) focus = c; });
    if (!focus && candidates.length) {
      focus = candidates.slice().sort(function (a, b) { return b.consensusScore - a.consensusScore; })[0];
    }

    function withExecutor(c) {
      var cc = clone(c);
      var eSt, eSc;
      if (cc.entered) { eSt = 'red'; eSc = 30; }
      else if (cc.action === 'eligible') { eSt = 'red'; eSc = 20; }
      else if (cc.action === 'blocked') { eSt = 'blue'; eSc = -20; }
      else { eSt = 'gray'; eSc = 0; }
      var ex = makeRole('EXECUTOR', eSt, eSc, cc.actionLabel + (cc.reason ? ' — ' + cc.reason : ''));
      var ordered = [];
      ROLE_META.forEach(function (rm) {
        var rid = rm[0];
        if (rid === 'EXECUTOR') ordered.push(ex);
        else if (rid === 'AUDITOR') ordered.push(rAuditor);
        else {
          for (var i = 0; i < cc.roles.length; i++) if (cc.roles[i].id === rid) { ordered.push(cc.roles[i]); break; }
        }
      });
      cc.roles = ordered;
      return cc;
    }

    candidates = candidates.map(withExecutor);
    if (focus) focus = withExecutor(focus);

    led.candidates = candidates;
    led.last_radar = {
      at: at, run: runNo,
      symbol: focus ? focus.symbol : null, name: focus ? focus.name : null, market: focus ? focus.market : null,
      price: focus ? focus.price : null, changePct: focus ? focus.changePct : null,
      verdict: focus ? focus.verdict : 'gray', verdictLabel: focus ? focus.verdictLabel : '중립',
      consensusScore: focus ? focus.consensusScore : 0, votes: focus ? focus.votes : { red: 0, blue: 0, gray: 0 },
      roles: focus ? focus.roles : [], timemachine: focus ? focus.timemachine : null,
      entryGuide: focus ? focus.entryGuide : null, eligible: focus ? focus.eligible : false,
      entered: focus ? focus.entered : false, overheated: focus ? focus.overheated : false,
      action: focus ? focus.action : 'watch', actionLabel: focus ? focus.actionLabel : '관찰',
      reason: focus ? focus.reason : '', scanCount: scopeQuotes.length, candidateCount: candidates.length,
      strategyMode: strategyMode,
      source: focus ? focus.source : null, flowTag: focus ? focus.flowTag : null,
      volRatio: focus ? focus.volRatio : null,
      focus: focus
    };
    led.word_audit = wa;
    led.last_run_status = 'ok';
    led.last_run_at = at;

    var elapsedMs = Date.now() - t0;
    var rec = {
      run: runNo, at: shortAt(at), source: source || 'pc-browser', status: 'ok', data_freshness: fresh,
      scanCount: scopeQuotes.length, candidates: candidates.length,
      strategy: strategyMode,
      entered: opened.length, exited: autoClosed.length,
      equityKrw: pf.equityKrw, pnlPct: pf.netPnlPct,
      focus: focus ? { symbol: focus.symbol, name: focus.name, verdict: focus.verdict } : null
    };
    led.run_log.push(rec); led.run_log = led.run_log.slice(-CAPS.RUN_LOG);
    led.equity_curve.push({ run: runNo, at: shortAt(at), equityKrw: pf.equityKrw, pnlPct: pf.netPnlPct });
    led.equity_curve = compactEquityCurve(led.equity_curve, CAPS.EQUITY);

    // 일별 롤업(daily_summary) 1일 1행 — 최대 365행
    var today = todayKst();
    var st = ensureStats(led);
    var ds = led.daily_summary || (led.daily_summary = []);
    var row = (ds.length && ds[ds.length - 1].date === today) ? ds[ds.length - 1] : null;
    if (!row) {
      row = { date: today, runs: 0, trades: 0, wins: 0, losses: 0,
        open: Math.round(sod), close: pf.equityKrw,
        high: pf.equityKrw, low: pf.equityKrw, pnl_krw: 0 };
      ds.push(row);
    }
    row.runs = Number(row.runs || 0) + 1;
    row.close = pf.equityKrw;
    row.high = Math.max(Number(row.high || pf.equityKrw), pf.equityKrw);
    row.low = Math.min(Number(row.low || pf.equityKrw), pf.equityKrw);
    row.trades = Number(row.trades || 0) + autoClosed.length;
    autoClosed.forEach(function (t) {
      if ((num(t.netPnlPct) || 0) > 0) row.wins = Number(row.wins || 0) + 1;
      else if ((num(t.netPnlPct) || 0) < 0) row.losses = Number(row.losses || 0) + 1;
      row.pnl_krw = Math.round(Number(row.pnl_krw || 0) + (Number(t.netPnlKrw) || 0));
    });
    promoteDailyToMonthly(led);

    // 누적 통계(영구 카운터) — peak equity · MDD 갱신
    st.total_runs = runNo;
    if (!st.first_started_at) st.first_started_at = at;
    st.peak_equity_krw = Math.max(Number(st.peak_equity_krw || 0), pf.equityKrw);
    if (st.peak_equity_krw > 0) {
      var curDd = Math.round((st.peak_equity_krw - pf.equityKrw) / st.peak_equity_krw * 10000) / 100;
      if (curDd > Number(st.max_drawdown_pct || 0)) st.max_drawdown_pct = curDd;
    }
    st.active_days = led.daily_summary.length;
    led.stats = st;
    led.daily_equity_summary_only = true;
    pf.mddPct = Math.max(Number(pf.mddPct || 0), Number(st.max_drawdown_pct || 0));
    pf.archivedTrades = Number(st.archived_trade_count || 0);
    pf.feesKrw = Math.round(Number(st.total_fees_krw || 0));
    led.updated_at = at;
    return rec;
  }

  /* ── 시작 자본금 변경(차액만 안전 가감 · 기존 포지션/체결/자산곡선 보존) ──
     현금 부족 감액(cash + diff < 0)은 절대 부분 반영하지 않는다 — capital_krw 만 줄여 두면
     총자산(cash + invested) 대비 누적 수익률이 가짜로 폭등(예: +462%)하므로 ok:false 로 안전 거부한다.
     (현금 부족 시 UI 는 초기화·새로 시작(resetLedgerWithCapital)을 안내한다) */
  function applyCapitalChange(led, newCapital) {
    led = normalizeLedger(led);
    var nc = num(newCapital);
    if (nc == null || nc <= 0) return { ok: false, reason: 'invalid_capital', error: '시작 자본금은 1원 이상으로 입력해 주세요.' };
    nc = Math.min(1000000000000, Math.round(nc));
    var old = Number(led.capital_krw) || CAPITAL_KRW;
    var diff = nc - old;
    var cash = Number(led.cash_krw) || 0;
    if (diff === 0) return { ok: true, from: old, to: old, diff: 0, partial: false, unchanged: true };
    if (diff < 0 && cash + diff < 0) {
      // 보유 평가액은 원장을 건드리지 않고 계산만 한다 (거부 시 capital_krw·cash_krw·portfolio 모두 무변경)
      var fxNow = Number(led.fx_usdkrw) || 1400, invested = 0;
      (led.positions || []).forEach(function (p) {
        var lp = num(p.lastPx); if (lp == null) lp = num(p.entryPx) || 0;
        invested += (Number(p.qty) || 0) * lp * (p.market === 'US' ? fxNow : 1);
      });
      var minCapital = Math.max(1, old - cash);
      return {
        ok: false, reason: 'insufficient_cash',
        error: '현금(' + Math.round(cash).toLocaleString('ko-KR') + '원)이 부족해 이 금액으로는 차액 감액이 불가합니다 — 최소 ' + minCapital.toLocaleString('ko-KR') + '원 이상만 가능합니다.',
        from: old, requested: nc, diff: diff, cashKrw: Math.round(cash),
        investedKrw: Math.round(invested), minCapital: minCapital
      };
    }
    var applied = diff, partial = false;
    led.cash_krw = cash + applied;
    led.capital_krw = nc;
    led.settings = led.settings || clone(DEFAULT_SETTINGS);
    led.settings.capital_krw = nc;
    led.capital_history = led.capital_history || [];
    led.capital_history.push({ at: isoNow(), from: old, to: nc, diff: applied, partial: partial });
    led.capital_history = led.capital_history.slice(-50);
    // 자본금 차액 반영에 맞춰 고점(peak)도 같은 폭으로 이동 — MDD 왜곡 방지
    try {
      var stc = ensureStats(led);
      stc.peak_equity_krw = Math.max(Number(stc.peak_equity_krw || 0) + applied, Number(led.cash_krw) || 0);
    } catch (e1) {}
    refreshPortfolio(led, Number(led.fx_usdkrw) || 1400);
    led.updated_at = isoNow();
    return { ok: true, from: old, to: nc, diff: applied, partial: partial };
  }

  /* ── 입력 설정 그대로 새 원장으로 초기화(0회 · 현금 100% · 수익률 0.00%) ──
     · settings(설정 객체) 또는 시작 자본금(숫자)으로 freshLedger 생성
     · capital_krw = cash_krw = 시작 자본금 · positions/trades/equity_curve 0건 · netPnlPct 0.00%
     · reset_at 타임스탬프를 남긴다 — 서버 원장(ledger.json) 재시드가 초기화된 원장을 도로 덮어쓰지 않게 하는 가드 */
  function resetLedgerWithCapital(settings, previousLedger) {
    var st = clone(DEFAULT_SETTINGS);
    if (typeof settings === 'number') { st.capital_krw = settings; }
    else if (settings && typeof settings === 'object') {
      Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (settings[k] != null) st[k] = settings[k]; });
    }
    st = syncIntervalMinutes(normMoneySettings(st));
    var fresh = freshLedger(st);
    fresh.reset_at = isoNow();
    var hist = (previousLedger && Array.isArray(previousLedger.reset_history)) ? previousLedger.reset_history.slice(-19) : [];
    var prevInfo = previousLedger ? {
      total_runs: Number(previousLedger.total_runs) || 0,
      positions: (previousLedger.positions || []).length,
      trades: (previousLedger.trades || []).length,
      capital_krw: Number(previousLedger.capital_krw) || null
    } : null;
    hist.push({ at: fresh.reset_at, type: 'fresh_start_with_capital', capital_krw: fresh.capital_krw, previous: prevInfo, backup: 'auto-download-before-reset' });
    fresh.reset_history = hist.slice(-20);
    return fresh;
  }

  /* ── 저장소 헬퍼 ──────────────────────────────────────────────────── */
  function lsGet(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function lsSet(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); return true; } catch (e) { return false; }
  }
  function loadLocalLedger() {
    var led = lsGet(KEYS.LEDGER, null);
    return led && led.schema ? normalizeLedger(led) : null;
  }
  function saveLocalLedger(led) {
    led.updated_at = isoNow();
    ensureStats(led);
    compactLedger(led, CAPS);
    if (lsSet(KEYS.LEDGER, led)) return true;
    // QuotaExceededError 방어: 단계적 축소 재시도 — 통계·포지션·설정은 절대 보존
    var steps = [{ EQUITY: 250, TRADES: 150, RUN_LOG: 40, DAILY: CAPS.DAILY, CAP_HISTORY: 20 },
                 { EQUITY: 120, TRADES: 80, RUN_LOG: 20, DAILY: 180, CAP_HISTORY: 10 },
                 { EQUITY: 60, TRADES: 30, RUN_LOG: 10, DAILY: 60, CAP_HISTORY: 5 }];
    for (var i = 0; i < steps.length; i++) {
      var shrunk = clone(led);
      compactLedger(shrunk, steps[i]);
      if (lsSet(KEYS.LEDGER, shrunk)) {
        // 성공한 축소본을 원본에 반영
        led.trades = shrunk.trades; led.equity_curve = shrunk.equity_curve; led.run_log = shrunk.run_log;
        led.daily_summary = shrunk.daily_summary; led.capital_history = shrunk.capital_history; led.stats = shrunk.stats;
        return true;
      }
    }
    return false;
  }
  function loadSettings() {
    var s = lsGet(KEYS.SETTINGS, null) || {};
    var out = clone(DEFAULT_SETTINGS);
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (s[k] != null) out[k] = s[k]; });
    // 2026-12-28 이전 저장값(간격 '분' 30분 고정)은 초 단위 없음 → 5분(300초) 기본으로 단축
    if (s.interval_seconds == null) out.interval_seconds = 300;
    out.target_runs = Math.max(0, Math.min(9999, parseInt(out.target_runs, 10) || 0));
    out.candidate_count = Math.max(1, Math.min(20, parseInt(out.candidate_count, 10) || 6));
    out.upper_pct = num(out.upper_pct) > 0 ? num(out.upper_pct) : 5;
    out.lower_pct = num(out.lower_pct) < 0 ? num(out.lower_pct) : -5;
    out.trail_pct = num(out.trail_pct) > 0 ? num(out.trail_pct) : 3;
    if (out.market_scope !== 'KR' && out.market_scope !== 'US') out.market_scope = 'ALL';
    normMoneySettings(out);
    return syncIntervalMinutes(out);
  }
  function saveSettings(s) { return lsSet(KEYS.SETTINGS, s); }
  function loadRuntime() {
    var r = lsGet(KEYS.RUNTIME, null) || {};
    return {
      auto_running: !!r.auto_running, next_run_at: r.next_run_at || null,
      cycle_started_at: r.cycle_started_at || null, cycle_done: Number(r.cycle_done || 0),
      cycle_target: Number(r.cycle_target || 0), heartbeat_at: r.heartbeat_at || null,
      wake_lock: !!r.wake_lock, last_trigger: r.last_trigger || null,
      mode: r.mode || ((Number(r.cycle_target || 0) > 0) ? 'burst' : 'infinite'),
      last_completed: r.last_completed || null,
      owner_id: r.owner_id || null,      // 자동 실행을 실제로 돌리는 탭 1개(중복 실행 방지)
      owner_at: r.owner_at || null
    };
  }
  function saveRuntime(r) { return lsSet(KEYS.RUNTIME, r); }

  /* 탭(세션) 고유 id — 같은 브라우저라도 탭마다 다름(sessionStorage) */
  function tabId() {
    try {
      var k = 'donjul_radar_tab_id_v1';
      var v = sessionStorage.getItem(k);
      if (!v) { v = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); sessionStorage.setItem(k, v); }
      return v;
    } catch (e) { return 't' + Math.random().toString(36).slice(2, 12); }
  }

  /* 서버 원장(ledger.json) 재시드 가드:
     · 로컬에 reset_at 이 있으면 서버 원장 updated_at 이 더 최신일 때만 받아들인다(초기화 상태 보호)
     · 로컬에 이미 기록(가동·포지션·체결)이 있으면 서버 원장으로 덮어쓰지 않는다 */
  function shouldAdoptServerLedger(local, srv) {
    if (!srv || !srv.schema) return false;
    if (!local) return true;
    var lr = Date.parse(local.reset_at || 0) || 0;
    if (local.reset_at) {
      var su = Date.parse(srv.updated_at || 0) || 0;
      if (lr >= su) return false;   // 로컬 초기화가 서버 원장보다 최신 → 옛 서버 원장이 덮어쓰지 못함
    }
    if (Number(local.total_runs) > 0 || (local.trades || []).length || (local.positions || []).length) return false;
    return true;
  }

  function applySettingsToLedger(led, s) {
    led.settings = led.settings || clone(DEFAULT_SETTINGS);
    syncIntervalMinutes(s);
    normStrategySettings(s);
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (s[k] != null) led.settings[k] = s[k]; });
    led.settings.strategy_mode = (STRATEGY_MODES.indexOf(led.settings.strategy_mode) >= 0) ? led.settings.strategy_mode : 'scalp_flow';
    led.portfolio = led.portfolio || {};
    led.portfolio.maxPositions = Number(s.candidate_count) || 6;
    return led;
  }

  /* ── 원격 fetch (독립 서버 원장·시세 스냅샷 · cache no-store) ─────── */
  function fetchJsonNoStore(url) {
    return fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'ts=' + Date.now(), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) { var err = new Error('HTTP ' + r.status); err.status = r.status; throw err; }
        return r.json();
      });
  }
  function fetchServerLedger() {
    return fetchJsonNoStore(SERVER_URLS.ledger).catch(function () { return fetchJsonNoStore(SERVER_URLS.rawLedger); });
  }
  function fetchSnapshot() {
    return fetchJsonNoStore(SERVER_URLS.snapshot).catch(function (e1) {
      return fetchJsonNoStore(SERVER_URLS.rawSnapshot).catch(function (e2) {
        throw (e2 && e2.status === 429) ? e2 : (e1 || e2);
      });
    });
  }

  global.DJR_CORE = {
    ENGINE_VERSION: ENGINE_VERSION, SCHEMA_LEDGER: SCHEMA_LEDGER, SCHEMA_SNAPSHOT: SCHEMA_SNAPSHOT,
    CAPITAL_KRW: CAPITAL_KRW, START_DATE: START_DATE, LEGAL: LEGAL, DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    ROLE_META: ROLE_META, KEYS: KEYS, SERVER_URLS: SERVER_URLS, FORBIDDEN_WORDS: FORBIDDEN_WORDS,
    num: num, r2: r2, r4: r4, isoNow: isoNow, todayKst: todayKst, dayNumberSinceStart: dayNumberSinceStart,
    clone: clone, indicators: indicators, timemachine: timemachine, computeMdd: computeMdd,
    scanScore: scanScore, scanScoreScalpFlow: scanScoreScalpFlow, STRATEGY_MODES: STRATEGY_MODES,
    normStrategySettings: normStrategySettings,
    refreshPortfolio: refreshPortfolio, freshLedger: freshLedger, normalizeLedger: normalizeLedger,
    runCycle: runCycle, lsGet: lsGet, lsSet: lsSet, loadLocalLedger: loadLocalLedger,
    saveLocalLedger: saveLocalLedger, loadSettings: loadSettings, saveSettings: saveSettings,
    loadRuntime: loadRuntime, saveRuntime: saveRuntime, applySettingsToLedger: applySettingsToLedger,
    tabId: tabId, shouldAdoptServerLedger: shouldAdoptServerLedger,
    fetchJsonNoStore: fetchJsonNoStore, fetchServerLedger: fetchServerLedger, fetchSnapshot: fetchSnapshot,
    clampIntervalSec: clampIntervalSec, syncIntervalMinutes: syncIntervalMinutes,
    normMoneySettings: normMoneySettings, applyCapitalChange: applyCapitalChange,
    resetLedgerWithCapital: resetLedgerWithCapital,
    CAPS: CAPS, ensureStats: ensureStats, compactLedger: compactLedger, compactEquityCurve: compactEquityCurve,
    jsonBytes: jsonBytes, promoteDailyToMonthly: promoteDailyToMonthly,
    loadNetState: loadNetState, saveNetState: saveNetState, noteNetFailure: noteNetFailure, noteNetSuccess: noteNetSuccess,
    backoffRemainSec: backoffRemainSec, marketOpenNow: marketOpenNow, effectiveSnapshotTtlMs: effectiveSnapshotTtlMs,
    NET_KEY: NET_KEY, BACKOFF_STEPS: BACKOFF_STEPS
  };
})(typeof window !== 'undefined' ? window : globalThis);
