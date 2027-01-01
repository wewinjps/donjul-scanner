/* 🌐 돈줄스캐너 — 24시간 실측 원장 대시보드 (2027-01-01 · 관리자 '모의투자' 기본 뷰)
   ══════════════════════════════════════════════════════════════════════════
   · 데이터: https://wewinjps.github.io/donjul-radar-engine/data/ledger.json (cache no-store · ?t=분)
     — GitHub Actions 가 30분마다 무인 갱신하는 '가상 모의' 원장을 읽기 전용으로 그대로 표시한다.
     — 원장 데이터는 절대 수정·전송하지 않는다 (GET 만 · PUT/POST/PATCH 0회).
   · 표시: KPI 4칸 · 상태 배지(보유 X/6 · 최근 실행 KST · 오류 0 정상 가동 · 신규 매수 대기 이유)
     · 30일 검증 진행 바 · SVG 자산 곡선 · 일별/월별 요약 · 보유 종목 · 청산 거래 · 법적 문구.
   · 실패 시에만 안내 + [🧪 로컬 빠른 테스트] 보조 토글 (기본 [🌐 24시간 원장]).
   · 실돈 0원 · 실주문 0건 · 계좌 연동 0건 · 투자 권유 아님(점검용) · 외부 라이브러리 0 · 공개 코드 비밀값 0.
*/
(function () {
  'use strict';

  var LEDGER_URL = 'https://wewinjps.github.io/donjul-radar-engine/data/ledger.json';
  var RAW_URL = 'https://raw.githubusercontent.com/wewinjps/donjul-radar-engine/main/data/ledger.json';
  var LEGAL = '점검용 · 투자 권유 아님 · 가상 모의 기록(실거래 0건 · 계좌 연동 없음)';

  var ST = { busy: false, loadedAt: 0, data: null, mode: 'live', timer: null };

  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) {
    var n = Number(v);
    return (v === null || v === undefined || v === '' || isNaN(n)) ? null : n;
  }
  function won(v) { var n = num(v); return n == null ? '–' : (Math.round(n).toLocaleString('ko-KR') + '원'); }
  function wonSigned(v) {
    var n = num(v); if (n == null) return '–';
    var r = Math.round(n);
    return (r > 0 ? '+' : '') + r.toLocaleString('ko-KR') + '원';
  }
  function pct(v, d) {
    var n = num(v); if (n == null) return '–';
    return (n > 0 ? '+' : '') + n.toFixed(d == null ? 2 : d) + '%';
  }
  function sgnCls(v) {
    var n = num(v);
    return (n != null && n > 0) ? 'dlv-up' : (n != null && n < 0) ? 'dlv-down' : 'dlv-flat';
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtKst(iso) {
    var t = String(iso == null ? '' : iso).replace('T', ' ');
    if (!t) return '–';
    if (t.length >= 19) return t.slice(0, 19) + ' KST';
    if (t.length >= 16) return t.slice(0, 16) + ' KST';
    return t + ' KST';
  }
  function shortAt(iso) {
    var t = String(iso == null ? '' : iso).replace('T', ' ');
    return t.length >= 16 ? t.slice(5, 16) : t;
  }
  /* KST 벽시계 — getUTC* 가 한국 시간이 되는 Date */
  function kstNow() {
    var d = new Date();
    return new Date(d.getTime() + d.getTimezoneOffset() * 60000 + 9 * 3600000);
  }
  function kstToday() {
    var k = kstNow();
    return k.getUTCFullYear() + '-' + pad2(k.getUTCMonth() + 1) + '-' + pad2(k.getUTCDate());
  }
  function kstNowStr() {
    var k = kstNow();
    return k.getUTCFullYear() + '-' + pad2(k.getUTCMonth() + 1) + '-' + pad2(k.getUTCDate()) + ' ' +
      pad2(k.getUTCHours()) + ':' + pad2(k.getUTCMinutes()) + ':' + pad2(k.getUTCSeconds());
  }
  function pxNative(v, market) {
    var n = num(v); if (n == null) return '';
    if (market === 'US') return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return Math.round(n).toLocaleString('ko-KR') + '원';
  }

  /* ── 30일 검증 경과일 ─────────────────────────────────────────────── */
  function dayInfo(startDate) {
    var sd = String(startDate || '').slice(0, 10);
    var today = kstToday();
    function utc(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }
    var a = utc(sd), b = utc(today);
    if (a == null || b == null) return { elapsed: 1, today: today, pct: (1 / 30 * 100), left: 29, start: sd || today };
    var elapsed = Math.floor((b - a) / 86400000) + 1;
    if (elapsed < 1) elapsed = 1;
    return {
      elapsed: elapsed, today: today,
      pct: Math.min(100, Math.max(0, elapsed / 30 * 100)),
      left: Math.max(0, 30 - elapsed), start: sd
    };
  }

  /* ── 정규장 시간 여부 (KST · 표시용 근사) ─────────────────────────── */
  function isUsDst(k) {
    var y = k.getUTCFullYear(), mo = k.getUTCMonth() + 1, d = k.getUTCDate();
    if (mo > 3 && mo < 11) return true;
    if (mo < 3 || mo > 11) return false;
    if (mo === 3) {
      var dow = new Date(Date.UTC(y, 2, 1)).getUTCDay();
      var secondSun = 1 + ((7 - dow) % 7) + 7;
      return d >= secondSun;
    }
    var dowN = new Date(Date.UTC(y, 10, 1)).getUTCDay();
    var firstSun = 1 + ((7 - dowN) % 7);
    return d < firstSun;
  }
  function marketOpenNow() {
    var k = kstNow();
    var day = k.getUTCDay();                       // 0 일 … 6 토
    var m = k.getUTCHours() * 60 + k.getUTCMinutes();
    /* 한국 정규장 09:00~15:30 KST (평일) */
    if (day >= 1 && day <= 5 && m >= 9 * 60 && m < 15 * 60 + 30) return true;
    /* 미국 정규장 (KST): 서머타임 22:30~05:00 · 표준시 23:30~06:00 */
    var dst = isUsDst(k);
    var openM = dst ? (22 * 60 + 30) : (23 * 60 + 30);
    var closeM = dst ? (5 * 60) : (6 * 60);
    if (day >= 1 && day <= 5 && m >= openM) return true;
    if (day >= 2 && day <= 6 && m < closeM) return true;
    return false;
  }

  /* ── 신규 매수 대기 이유 한 줄 ───────────────────────────────────── */
  function waitReason(led) {
    var pf = led.portfolio || {};
    var max = num(pf.maxPositions) || 6;
    var pos = num(pf.positionsCount);
    if (pos == null) pos = (led.positions || []).length;
    var parts = [];
    if (led.halted_entries) parts.push('신규 매수 중지 상태(원장 halted)');
    if (pos >= max) {
      parts.push('보유 슬롯 가득(' + pos + '/' + max + ') — 청산 발생 시 신규 매수 재개');
    } else {
      var c = null;
      (led.candidates || []).forEach(function (x) {
        if (!c && x && (x.action === 'blocked' || x.entered === false) && x.reason) c = x;
      });
      if (c && c.reason) parts.push(String(c.reason));
    }
    if (!marketOpenNow()) parts.push('현재 정규장 시간 아님 — 다음 정규장 개장 후 스캔·매수 재개');
    if (!parts.length) parts.push('신규 매수 조건 충족 후보 대기 중 (마지막 스캔 ' + shortAt(led.last_run_at) + ')');
    return parts.join(' · ');
  }

  /* ── 일별 / 월별 집계 ────────────────────────────────────────────── */
  function dailyRows(led) {
    var ds = (led.daily_summary || []).slice();
    var prevClose = null, out = [];
    ds.forEach(function (r0) {
      var r = r0 || {};
      var close = num(r.close);
      var delta = null;
      if (close != null) {
        if (prevClose == null) {
          var op = num(r.open);
          delta = (op != null) ? close - op : null;
        } else {
          delta = close - prevClose;
        }
        prevClose = close;
      }
      out.push({
        date: String(r.date || ''),
        runs: num(r.runs) || 0, trades: num(r.trades) || 0,
        wins: num(r.wins) || 0, losses: num(r.losses) || 0,
        open: num(r.open), close: close, high: num(r.high), low: num(r.low),
        pnl: num(r.pnl_krw) || 0, delta: delta
      });
    });
    return out;
  }
  function monthlyRows(led) {
    var out = {};
    (led.monthly_summary || []).forEach(function (m0) {
      var m = m0 || {};
      var k = String(m.month || '').slice(0, 7);
      if (!k) return;
      out[k] = {
        month: k, runs: num(m.runs) || 0, trades: num(m.trades) || 0,
        wins: num(m.wins) || 0, losses: num(m.losses) || 0,
        open: num(m.open_equity), close: num(m.close_equity),
        realized: num(m.realized_pnl_krw) || 0, high: num(m.high), low: num(m.low)
      };
    });
    var byM = {};
    (led.daily_summary || []).forEach(function (r) {
      var k = String((r && r.date) || '').slice(0, 7);
      if (!k) return;
      (byM[k] = byM[k] || []).push(r);
    });
    Object.keys(byM).forEach(function (k) {
      if (out[k]) return;
      var rows = byM[k];
      var agg = {
        month: k, runs: 0, trades: 0, wins: 0, losses: 0,
        open: num(rows[0].open), close: num(rows[rows.length - 1].close),
        realized: 0, high: null, low: null
      };
      rows.forEach(function (r) {
        agg.runs += num(r.runs) || 0;
        agg.trades += num(r.trades) || 0;
        agg.wins += num(r.wins) || 0;
        agg.losses += num(r.losses) || 0;
        agg.realized += num(r.pnl_krw) || 0;
      });
      out[k] = agg;
    });
    return Object.keys(out).sort().map(function (k) { return out[k]; });
  }

  /* ── 청산 거래 왕복 수수료 추정 (원장 체결 규칙: 매수 0.03% · 매도 US 0.03% / KR 0.23%) ── */
  function estFee(t) {
    var qty = num(t && t.qty), epx = num(t && t.entryPx), lpx = num(t && t.exitPx);
    var ek = num(t && t.entryPxKrw), xk = num(t && t.exitPxKrw);
    if (!qty || !epx || !lpx || ek == null || xk == null) return null;
    var efx = ek / epx, xfx = xk / lpx;
    var sellPct = (t.market === 'KR') ? 0.23 : 0.03;
    var buyFee = qty * epx * efx * 0.03 / 100;
    var sellFee = qty * lpx * xfx * sellPct / 100;
    return Math.round(buyFee + sellFee);
  }

  /* ── 순수 SVG 자산 곡선 ──────────────────────────────────────────── */
  function curveSvg(vals, cap) {
    var W = 320, H = 104, pl = 3, pr = 3, pt = 7, pb = 7;
    var pts = (vals || []).filter(function (v) { return v != null; });
    if (!pts.length) return '<div class="dlv-note">자산 곡선 데이터가 아직 없습니다.</div>';
    if (pts.length === 1) pts = [pts[0], pts[0]];
    var base = (cap != null) ? cap : pts[0];
    var mn = Math.min.apply(null, pts.concat([base]));
    var mx = Math.max.apply(null, pts.concat([base]));
    if (mn === mx) { mn -= 1; mx += 1; }
    var pd = (mx - mn) * 0.10; mn -= pd; mx += pd;
    function X(i) { return pl + (W - pl - pr) * (i / (pts.length - 1)); }
    function Y(v) { return pt + (H - pt - pb) * (1 - (v - mn) / (mx - mn)); }
    var last = pts[pts.length - 1];
    var col = last >= base ? '#d92b3c' : '#1f66d6';
    var d = pts.map(function (v, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); }).join(' ');
    var area = d + ' L' + X(pts.length - 1).toFixed(1) + ' ' + (H - pb) + ' L' + X(0).toFixed(1) + ' ' + (H - pb) + ' Z';
    var yc = Y(base).toFixed(1);
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="가상 자산 곡선">' +
      '<line x1="0" y1="' + yc + '" x2="' + W + '" y2="' + yc + '" stroke="#b9ac8e" stroke-width="1" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>' +
      '<path d="' + area + '" fill="' + col + '" opacity="0.10"/>' +
      '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
      '<circle cx="' + X(pts.length - 1).toFixed(1) + '" cy="' + Y(last).toFixed(1) + '" r="2.6" fill="' + col + '"/>' +
      '</svg>';
  }

  /* ── 표 ──────────────────────────────────────────────────────────── */
  function dailyTable(ds) {
    if (!ds.length) return '<div class="dlv-note">일별 요약이 아직 없습니다.</div>';
    var today = kstToday();
    var rows = ds.slice().reverse().map(function (r) {
      var isToday = (r.date === today);
      return '<tr' + (isToday ? ' class="today"' : '') + '>' +
        '<td><b>' + esc(r.date) + '</b>' + (isToday ? '<small>오늘</small>' : '') + '</td>' +
        '<td>' + r.runs + '</td>' +
        '<td>' + r.trades + '</td>' +
        '<td>' + r.wins + '/' + r.losses + '</td>' +
        '<td>' + esc(won(r.close)) + '</td>' +
        '<td><b class="' + sgnCls(r.pnl) + '">' + esc(wonSigned(r.pnl)) + '</b>' +
          '<small>자산 Δ ' + esc(wonSigned(r.delta)) + '</small></td>' +
      '</tr>';
    }).join('');
    return '<div class="dlv-tw"><table class="dlv-tbl dlv-sum">' +
      '<colgroup><col style="width:20%"><col style="width:10%"><col style="width:9%"><col style="width:11%"><col style="width:25%"><col style="width:25%"></colgroup>' +
      '<thead><tr><th>날짜</th><th>실행</th><th>거래</th><th>승/패</th><th>마감 자산</th><th>일 손익</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="dlv-note">일 손익 = 그날 실현 손익(pnl_krw) · 자산 Δ = 전일 마감 대비 가상 평가자산 변화(첫날은 시작자본 대비).</div>';
  }
  function monthlyTable(ms) {
    if (!ms.length) return '<div class="dlv-note">월별 요약이 아직 없습니다.</div>';
    var rows = ms.slice().reverse().map(function (m) {
      var dEq = (m.close != null && m.open != null) ? (m.close - m.open) : null;
      var dPct = (dEq != null && m.open) ? (dEq / m.open * 100) : null;
      return '<tr>' +
        '<td><b>' + esc(m.month) + '</b></td>' +
        '<td>' + m.runs + '</td>' +
        '<td>' + m.trades + '</td>' +
        '<td>' + m.wins + '/' + m.losses + '</td>' +
        '<td>' + esc(won(m.close)) + '</td>' +
        '<td><b class="' + sgnCls(m.realized) + '">' + esc(wonSigned(m.realized)) + '</b>' +
          '<small class="' + sgnCls(dEq) + '">자산 Δ ' + esc(wonSigned(dEq)) + (dPct != null ? ' (' + esc(pct(dPct, 2)) + ')' : '') + '</small></td>' +
      '</tr>';
    }).join('');
    return '<div class="dlv-tw"><table class="dlv-tbl dlv-sum">' +
      '<colgroup><col style="width:17%"><col style="width:10%"><col style="width:9%"><col style="width:11%"><col style="width:25%"><col style="width:28%"></colgroup>' +
      '<thead><tr><th>월</th><th>실행</th><th>거래</th><th>승/패</th><th>마감 자산</th><th>월 손익</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="dlv-note">월 손익 = 월 실현 손익 합계 · 자산 Δ = 월 시작 자산 대비 월 마감 자산 변화.</div>';
  }
  function positionsTable(ps) {
    if (!ps.length) return '<div class="dlv-note">보유 중인 가상 포지션이 없습니다.</div>';
    var rows = ps.map(function (p) {
      var mk = (p.market === 'US') ? 'US' : 'KR';
      var cur = num(p.unrealPct), uk = num(p.unrealKrw);
      return '<tr>' +
        '<td class="dlv-name"><b>' + esc(p.name || p.symbol || '') + '</b><small>' + esc(p.code || p.symbol || '') + '</small></td>' +
        '<td><span class="dlv-mk ' + mk.toLowerCase() + '">' + mk + '</span></td>' +
        '<td>' + esc(won(p.entryPxKrw)) + (mk === 'US' ? '<small>' + esc(pxNative(p.entryPx, mk)) + '</small>' : '') + '</td>' +
        '<td>' + esc(p.qty) + '주</td>' +
        '<td>' + esc(won(p.lastPxKrw)) + (mk === 'US' ? '<small>' + esc(pxNative(p.lastPx, mk)) + '</small>' : '') + '</td>' +
        '<td><b class="' + sgnCls(cur) + '">' + esc(pct(cur, 2)) + '</b>' +
          '<small class="' + sgnCls(uk) + '">' + esc(wonSigned(uk)) + '</small></td>' +
      '</tr>';
    }).join('');
    return '<div class="dlv-tw"><table class="dlv-tbl dlv-pos">' +
      '<colgroup><col style="width:24%"><col style="width:9%"><col style="width:18%"><col style="width:9%"><col style="width:18%"><col style="width:22%"></colgroup>' +
      '<thead><tr><th>종목명</th><th>시장</th><th>진입가</th><th>수량</th><th>현재가</th><th>평가</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="dlv-note">진입가·현재가 = 주당 원화 환산(작은 글씨는 현지 통화) · 평가 = 현재가 기준 평가손익(가상).</div>';
  }
  function tradesTable(ts, feesKrw) {
    if (!ts.length) return '<div class="dlv-note">아직 청산 완료된 가상 거래가 없습니다.</div>';
    var rows = ts.slice().reverse().map(function (t) {
      var mk = (t.market === 'US') ? 'US' : 'KR';
      var pnl = num(t.netPnlPct), pk = num(t.netPnlKrw);
      var fee = estFee(t);
      return '<tr>' +
        '<td class="dlv-name"><b>' + esc(t.name || t.symbol || '') + '</b><small>' + esc(t.code || t.symbol || '') + ' · ' + mk + ' · ' + esc(t.qty) + '주</small></td>' +
        '<td class="dlv-io"><b>' + esc(shortAt(t.entryAt)) + ' →</b>' +
          '<small>' + esc(shortAt(t.exitAt)) + ' · ' + esc(pxNative(t.entryPx, mk)) + '→' + esc(pxNative(t.exitPx, mk)) + '</small>' +
          '<small>' + esc(t.reason || '') + (t.holdRuns != null ? ' · ' + esc(t.holdRuns) + '회 보유' : '') + '</small></td>' +
        '<td><b class="' + sgnCls(pnl) + '">' + esc(pct(pnl, 2)) + '</b>' +
          '<small class="' + sgnCls(pk) + '">' + esc(wonSigned(pk)) + '</small></td>' +
        '<td>' + (fee != null ? ('≈' + fee.toLocaleString('ko-KR') + '원') : '–') + '<small>왕복 추정</small></td>' +
      '</tr>';
    }).join('');
    return '<div class="dlv-tw"><table class="dlv-tbl dlv-trades">' +
      '<colgroup><col style="width:20%"><col style="width:36%"><col style="width:22%"><col style="width:22%"></colgroup>' +
      '<thead><tr><th>종목</th><th>진입 → 청산</th><th>수익/손실</th><th>수수료</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="dlv-note">수수료 = 원장 체결 규칙(매수 0.03% · 매도 US 0.03% / KR 0.23%)으로 계산한 왕복 추정치 · 누적 수수료 ' +
      esc(won(feesKrw)) + '(보유 종목 매수분 포함).</div>';
  }

  /* ── 원장 렌더 ───────────────────────────────────────────────────── */
  function render(led) {
    var box = byId('dlvLive'); if (!box) return;
    var pf = led.portfolio || {};
    var st = led.stats || {};
    var ns = led.net_state || {};
    var ds = dailyRows(led);
    var ms = monthlyRows(led);
    var cap = num(led.capital_krw); if (cap == null) cap = num(pf.capitalKrw); if (cap == null) cap = 10000000;
    var equity = num(pf.equityKrw); if (equity == null) equity = num(led.equity_krw);
    var pnlPct = num(pf.netPnlPct), pnlKrw = num(pf.netPnlKrw);
    var runs = num(led.total_runs); if (runs == null) runs = num(st.total_runs); if (runs == null) runs = 0;
    var day = dayInfo(led.start_date);
    var activeDays = num(st.active_days); if (activeDays == null) activeDays = ds.length || day.elapsed;
    var winRate = num(pf.winRatePct), mdd = num(pf.mddPct);
    var positions = led.positions || [], trades = led.trades || [];
    var maxPos = num(pf.maxPositions) || 6;
    var posCount = num(pf.positionsCount); if (posCount == null) posCount = positions.length;
    var errN = num(ns.consecutive_errors) || 0;
    var okRun = (String(led.last_run_status || '') === 'ok') && errN === 0 && !ns.last_error;
    var curve = (led.equity_curve || []).map(function (e) { return num(e && e.equityKrw); }).filter(function (v) { return v != null; });
    var cHi = curve.length ? Math.max.apply(null, curve) : null;
    var cLo = curve.length ? Math.min.apply(null, curve) : null;
    var feesVal = num(pf.feesKrw); if (feesVal == null) feesVal = num(st.total_fees_krw); if (feesVal == null) feesVal = 0;

    var html = '';
    /* 헤더 */
    html += '<div class="dlv-head">' +
      '<div class="dlv-h-l"><b>🌐 24시간 실측 원장</b><small>GitHub Actions 무인 가동 · donjul-radar-engine</small></div>' +
      (okRun ? '<span class="dlv-pill ok">● 정상 가동</span>' : '<span class="dlv-pill warn">▲ 오류 ' + esc(errN) + '회</span>') +
    '</div>';

    /* 상태 배지 */
    html += '<div class="dlv-badges">' +
      '<span class="dlv-pill">보유 ' + esc(posCount) + '/' + esc(maxPos) + '</span>' +
      '<span class="dlv-pill">최근 실행 ' + esc(fmtKst(led.last_run_at || led.updated_at)) + '</span>' +
      '<span class="dlv-pill ' + (errN === 0 && !ns.last_error ? 'ok' : 'warn') + '">오류 ' + esc(errN) + (errN === 0 && !ns.last_error ? ' · 정상 가동' : '') + '</span>' +
      '<span class="dlv-pill">신선도 ' + esc(led.data_freshness || '–') + '</span>' +
    '</div>';

    /* 신규 매수 대기 이유 */
    html += '<div class="dlv-wait">⏳ <b>신규 매수 대기 이유</b> · ' + esc(waitReason(led)) + '</div>';

    /* KPI 4칸 */
    html += '<div class="dlv-kpis">' +
      '<div class="dlv-k"><em>총 자산</em><b>' + esc(won(equity)) + '</b>' +
        '<small>시작 ' + esc(won(cap)) + ' · 현금 ' + esc(won(pf.cashKrw)) + '</small></div>' +
      '<div class="dlv-k"><em>누적 수익률</em><b class="' + sgnCls(pnlPct) + '">' + esc(pct(pnlPct, 2)) + '</b>' +
        '<small>' + esc(wonSigned(pnlKrw)) + ' · 평가손익 포함</small></div>' +
      '<div class="dlv-k"><em>누적 실행 회차</em><b>' + runs.toLocaleString('ko-KR') + '회</b>' +
        '<small>가동 ' + esc(activeDays) + '일 · ' + esc(led.start_date || '–') + ' 시작</small></div>' +
      '<div class="dlv-k"><em>승률 / MDD</em><b>' + (winRate != null ? winRate.toFixed(1) + '%' : '–') + '</b>' +
        '<small>MDD ' + (mdd != null ? mdd.toFixed(2) + '%' : '–') + ' · 청산 ' + trades.length + '건(' +
        esc(num(pf.wins) || 0) + '승 ' + esc(num(pf.losses) || 0) + '패)</small></div>' +
    '</div>';

    /* 30일 검증 진행 바 */
    html += '<div class="dlv-prog">' +
      '<div class="dlv-prog-h"><b>📅 30일 검증 진행</b><span>' + esc(day.start) + ' → ' + esc(day.today) +
        ' · ' + day.elapsed + '일차 / 30일 (' + day.pct.toFixed(1) + '%)</span></div>' +
      '<div class="dlv-bar"><i style="width:' + day.pct.toFixed(1) + '%"></i></div>' +
      '<div class="dlv-prog-f"><span>시작일 ' + esc(day.start) + '</span><span>' +
        (day.left > 0 ? ('남은 ' + day.left + '일') : '30일 검증 기간 도달') + '</span></div>' +
    '</div>';

    /* 자산 곡선 */
    html += '<div class="dlv-sec">' +
      '<div class="dlv-sec-h"><b>💹 가상 자산 곡선</b><span>equity_curve ' + curve.length + '회 · 전 구간</span></div>' +
      '<div class="dlv-curve">' + curveSvg(curve, cap) + '</div>' +
      '<div class="dlv-curve-meta">' +
        '<span>시작 <b>' + esc(won(curve.length ? curve[0] : cap)) + '</b></span>' +
        '<span>최고 <b>' + esc(won(cHi)) + '</b></span>' +
        '<span>최저 <b>' + esc(won(cLo)) + '</b></span>' +
        '<span>현재 <b>' + esc(won(curve.length ? curve[curve.length - 1] : equity)) + '</b></span>' +
      '</div>' +
    '</div>';

    /* 일별 요약 */
    html += '<div class="dlv-sec">' +
      '<div class="dlv-sec-h"><b>📅 일별 손익 요약</b><span>daily_summary ' + ds.length + '일 전체</span></div>' +
      dailyTable(ds) +
    '</div>';

    /* 월별 요약 */
    html += '<div class="dlv-sec">' +
      '<div class="dlv-sec-h"><b>🗓️ 월별 요약</b><span>' +
        ((led.monthly_summary || []).length ? ('monthly_summary ' + ms.length + '개월') : ('daily_summary에서 자동 집계 · ' + ms.length + '개월')) +
      '</span></div>' +
      monthlyTable(ms) +
    '</div>';

    /* 보유 종목 */
    html += '<div class="dlv-sec">' +
      '<div class="dlv-sec-h"><b>📌 보유 중인 종목</b><span>' + positions.length + ' / ' + esc(maxPos) + ' 종목 · 가상 · 투입 ' +
        (num(pf.exposurePct) != null ? Number(pf.exposurePct).toFixed(1) + '%' : '–') + '</span></div>' +
      positionsTable(positions) +
    '</div>';

    /* 청산 완료 거래 */
    html += '<div class="dlv-sec">' +
      '<div class="dlv-sec-h"><b>🧾 청산 완료 거래</b><span>trades ' + trades.length + '건 · ' +
        (num(pf.wins) || 0) + '승 ' + (num(pf.losses) || 0) + '패 · 누적 수수료 ' + esc(won(feesVal)) + '</span></div>' +
      tradesTable(trades, feesVal) +
    '</div>';

    /* 출처 · 법적 문구 */
    html += '<div class="dlv-foot">' +
      '<div>📡 원장 출처 <b>wewinjps.github.io/donjul-radar-engine/data/ledger.json</b> · ' + esc(String(led.schema || 'ledger')) +
        ' · GitHub Actions 30분 자동 갱신 · 원장 갱신 ' + esc(fmtKst(led.updated_at || led.last_run_at)) + ' · 화면 조회 ' + esc(fmtKst(kstNowStr())) + '</div>' +
      '<div class="dlv-legal">' + esc(led.legal || LEGAL) + '</div>' +
    '</div>';

    box.innerHTML = html;
  }

  function renderError(msg) {
    var box = byId('dlvLive'); if (!box) return;
    box.innerHTML = '<div class="dlv-err">' +
      '<b>⚠️ 24시간 실측 원장을 불러오지 못했습니다</b>' +
      '<p>' + esc(msg || '인터넷 연결 또는 GitHub Pages 응답을 확인해 주세요.') +
      '<br>이 기기의 <b>🧪 로컬 빠른 테스트</b>로는 계속 쓸 수 있습니다.</p>' +
      '<button type="button" data-dlv-retry="1">🔄 다시 불러오기</button>' +
      '<div class="dlv-legal">' + esc(LEGAL) + '</div>' +
    '</div>';
  }

  /* ── 불러오기 ───────────────────────────────────────────────────── */
  function fetchJson(url) {
    return fetch(url, { cache: 'no-store', headers: { 'Accept': 'application/json' } }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function fetchLedger() {
    var minute = Math.floor(Date.now() / 60000);
    return fetchJson(LEDGER_URL + '?t=' + minute).catch(function () {
      return fetchJson(RAW_URL + '?t=' + Date.now());
    });
  }
  function load(force) {
    var box = byId('dlvLive'); if (!box) return;
    if (ST.busy) return;
    var now = Date.now();
    if (!force && ST.data && (now - ST.loadedAt) < 60000) return;
    ST.busy = true;
    var rf = byId('dlvRefresh');
    if (rf) { rf.disabled = true; rf.textContent = '⏳'; }
    if (!ST.data) {
      box.innerHTML = '<div class="dlv-loading">🌐 24시간 실측 원장을 불러오는 중… <span>GitHub Actions · donjul-radar-engine</span></div>';
    }
    fetchLedger().then(function (led) {
      if (!led || (led.schema == null && led.total_runs == null)) throw new Error('원장 형식이 아닙니다');
      ST.data = led; ST.loadedAt = Date.now();
      try { render(led); }
      catch (eR) { renderError('원장 화면을 그리지 못했습니다 · ' + ((eR && eR.message) || eR)); }
    }).catch(function (e) {
      if (!ST.data) renderError((e && e.message) ? ('응답 오류 · ' + e.message) : '');
    }).then(function () {
      ST.busy = false;
      if (rf) { rf.disabled = false; rf.textContent = '🔄'; }
    });
  }

  /* ── 보기 전환 (기본: 24시간 원장 / 보조: 로컬 빠른 테스트) ──────── */
  function setMode(mode) {
    var p = byId('ptPanel'); if (!p) return;
    ST.mode = (mode === 'local') ? 'local' : 'live';
    p.classList.toggle('dlv-mode-live', ST.mode === 'live');
    p.classList.toggle('dlv-mode-local', ST.mode === 'local');
    var tl = byId('dlvTabLive'), tc = byId('dlvTabLocal');
    if (tl) { tl.classList.toggle('on', ST.mode === 'live'); tl.setAttribute('aria-selected', ST.mode === 'live' ? 'true' : 'false'); }
    if (tc) { tc.classList.toggle('on', ST.mode === 'local'); tc.setAttribute('aria-selected', ST.mode === 'local' ? 'true' : 'false'); }
    if (ST.mode === 'live') load(false);
  }
  function bindSwitch() {
    var sw = byId('dlvSwitch'); if (!sw || sw.getAttribute('data-bound') === '1') return;
    sw.setAttribute('data-bound', '1');
    var tl = byId('dlvTabLive'), tc = byId('dlvTabLocal'), rf = byId('dlvRefresh');
    if (tl) tl.addEventListener('click', function () { setMode('live'); });
    if (tc) tc.addEventListener('click', function () { setMode('local'); });
    if (rf) rf.addEventListener('click', function () { load(true); });
    var box = byId('dlvLive');
    if (box) box.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-dlv-retry]') : null;
      if (t) load(true);
    });
  }
  function tick() {
    if (ST.mode !== 'live' || !ST.data) return;
    var box = byId('dlvLive');
    if (!box || !box.offsetParent) return;                 // 관리자 콘솔이 열려 있을 때만
    if (Date.now() - ST.loadedAt > 300000) load(true);     // 5분마다 조용히 갱신
  }
  function open() {
    bindSwitch();
    if (!ST.timer) ST.timer = setInterval(tick, 60000);
    if (ST.mode === 'live') load(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindSwitch);
  else bindSwitch();

  window.DJS_LIVE_LEDGER = {
    open: open,
    load: load,
    setMode: setMode,
    getData: function () { return ST.data; },
    version: '1.0.0'
  };
})();
