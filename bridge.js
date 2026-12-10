/* 돈줄스캐너 (DonjulScanner) — 정적 웹(PWA)용 API 브리지
   ──────────────────────────────────────────────────────────────
   GitHub Pages 같은 정적 호스팅에는 서버가 없습니다. 이 파일은 페이지의
   fetch("api/...") 를 두 가지 방식으로 받아냅니다.

   1) 실제 백엔드 연결 (권장)
      index.html 앞쪽에서  window.DONJUL_API = "https://<내-백엔드-주소>";  를 지정하면
      모든 api/... 요청을  <내-백엔드>/api/...  로 보냅니다. 백엔드는 products/stock-analyzer/app.py
      를 그대로 올리면 됩니다(BACKEND.md 참고). Flask 쪽에서 CORS 허용이 필요합니다.

   2) 미리보기 모드 (기본값)
      DONJUL_API 가 없으면 내장 예시 데이터로 화면 전체를 동작시킵니다.
      실제 시세가 아니며, 화면 위에 '미리보기 모드' 띠가 항상 떠 있습니다.
      ?full=1  → 선착순 마감 화면(기본 50명)을 미리 보는 스위치
      관리자 PIN 은 invite-gate.js 의 해시 검증(window.DJS_PIN_CHECK)을 그대로 씁니다(평문 없음).

   ※ 실명·연락처는 어디에도 넣지 않습니다.
*/
(function () {
  'use strict';

  var API = (typeof window.DONJUL_API === 'string' ? window.DONJUL_API : '').replace(/\/+$/, '');
  /* 관리자 PIN — 평문 대신 invite-gate.js 의 솔트+반복 해시 검증을 쓴다 */
  function pinCheck(pin, cb) {
    if (typeof window.DJS_PIN_CHECK === 'function') return window.DJS_PIN_CHECK(String(pin || '').trim(), cb);
    cb(false);
  }
  var PREVIEW = !API;
  var FULL_PREVIEW = /(?:^|[?&#])full=1/.test(location.search + location.hash);
  var LS = 'djs.preview.';

  /* ── 미리보기 띠 ─────────────────────────────────────────── */
  function showPreviewNote() {
    if (!PREVIEW) return;
    var el = document.getElementById('previewNote');
    if (!el) {
      el = document.createElement('div');
      el.id = 'previewNote';
      el.className = 'preview-note';
      document.body.appendChild(el);
    }
    el.innerHTML = '<b>미리보기 모드</b> · 실제 시세가 아닌 <b>예시 데이터</b>입니다. ' +
      '실시간 시세·수급·뉴스는 백엔드 연결 시 켜집니다.';
    if (FULL_PREVIEW) { el.hidden = true; return; }
    el.hidden = false;
    document.body.classList.add('djs-has-note');
    var src = document.getElementById('scanSource');
    if (src) src.textContent = '예시 스캔';
  }

  /* ── 백엔드 연결 모드 ────────────────────────────────────── */
  if (!PREVIEW) {
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = (typeof input === 'string') ? input : (input && input.url) || '';
      if (/^api\//.test(url)) {
        input = API + '/' + url;
      }
      return origFetch(input, init);
    };
    window.addEventListener('DOMContentLoaded', showPreviewNote);
    return;
  }

  /* ══════════════════════════════════════════════════════════
     미리보기 모드 — 내장 예시 데이터
     ══════════════════════════════════════════════════════════ */

  var UNIVERSE = [
    { symbol: '005930', name: '삼성전자', market: 'KR', sector: '반도체', base: 74200, drift: 0.0009 },
    { symbol: '000660', name: 'SK하이닉스', market: 'KR', sector: '반도체', base: 198500, drift: 0.0016 },
    { symbol: '012450', name: '한화에어로스페이스', market: 'KR', sector: '방산', base: 412000, drift: 0.0012 },
    { symbol: '034020', name: '두산에너빌리티', market: 'KR', sector: '원전·발전', base: 24850, drift: 0.0011 },
    { symbol: '373220', name: 'LG에너지솔루션', market: 'KR', sector: '2차전지', base: 372000, drift: -0.0008 },
    { symbol: '035420', name: 'NAVER', market: 'KR', sector: '플랫폼', base: 196000, drift: 0.0004 },
    { symbol: '086520', name: '에코프로', market: 'KR', sector: '2차전지', base: 68400, drift: -0.0014 },
    { symbol: 'NVDA', name: '엔비디아', market: 'US', sector: '반도체', base: 183.4, drift: 0.0019 },
    { symbol: 'TSLA', name: '테슬라', market: 'US', sector: '전기차', base: 421.7, drift: -0.0007 },
    { symbol: 'AMD', name: 'AMD', market: 'US', sector: '반도체', base: 214.3, drift: 0.0008 },
    { symbol: 'MU', name: '마이크론', market: 'US', sector: '반도체', base: 268.9, drift: 0.0015 },
    { symbol: 'SOXL', name: 'SOXL 3X', market: 'US', sector: '레버리지 ETF', base: 41.8, drift: 0.0024 },
    { symbol: 'SOXS', name: 'SOXS 3X 인버스', market: 'US', sector: '인버스 ETF', base: 6.42, drift: -0.0026 },
    { symbol: 'USAR', name: 'USA 레어 어스', market: 'US', sector: '희토류', base: 18.7, drift: 0.0021 }
  ];
  var FOCUS = ['005930', '000660', '012450', '034020', '373220', '035420', '086520',
               'NVDA', 'TSLA', 'AMD', 'MU', 'SOXL', 'SOXS', 'USAR'];

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function seedOf(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function round(v, d) {
    if (v == null || isNaN(v)) return null;
    var p = Math.pow(10, d == null ? 2 : d);
    return Math.round(v * p) / p;
  }

  function dates(n) {
    var out = [], d = new Date();
    while (out.length < n) {
      var w = d.getDay();
      if (w !== 0 && w !== 6) out.push(d.toISOString().slice(0, 10));
      d = new Date(d.getTime() - 86400000);
    }
    return out.reverse();
  }

  /* 종목별 결정론적 일봉 생성 (같은 종목이면 항상 같은 모양) */
  var BARS = {};
  function barsOf(sym) {
    if (BARS[sym]) return BARS[sym];
    var u = UNIVERSE.filter(function (x) { return x.symbol === sym; })[0];
    if (!u) return [];
    var rnd = mulberry32(seedOf(sym));
    var ds = dates(180);
    var price = u.base * (0.82 + rnd() * 0.12);
    var vol0 = u.market === 'KR' ? 9e6 : 2.4e7;
    var bars = [];
    for (var i = 0; i < ds.length; i++) {
      var shock = (rnd() - 0.5) * 0.032;
      var trend = u.drift * (1 + Math.sin(i / 21) * 0.7);
      var c = price * (1 + trend + shock);
      var o = price * (1 + (rnd() - 0.5) * 0.008);
      var h = Math.max(o, c) * (1 + rnd() * 0.008);
      var l = Math.min(o, c) * (1 - rnd() * 0.008);
      var v = Math.round(vol0 * (0.65 + rnd() * 0.9));
      bars.push({ d: ds[i], o: round(o, 2), h: round(h, 2), l: round(l, 2), c: round(c, 2), v: v });
      price = c;
    }
    BARS[sym] = bars;
    return bars;
  }

  function sma(arr, n) {
    var out = [], s = 0;
    for (var i = 0; i < arr.length; i++) {
      s += arr[i];
      if (i >= n) s -= arr[i - n];
      out.push(i >= n - 1 ? s / n : null);
    }
    return out;
  }
  function ema(arr, n) {
    var k = 2 / (n + 1), prev = null, out = [];
    for (var i = 0; i < arr.length; i++) {
      prev = prev == null ? arr[i] : arr[i] * k + prev * (1 - k);
      out.push(prev);
    }
    return out;
  }
  function rsi(arr, n) {
    var out = new Array(arr.length).fill(null), g = [], l = [];
    for (var i = 1; i < arr.length; i++) {
      var d = arr[i] - arr[i - 1];
      g.push(Math.max(d, 0)); l.push(Math.max(-d, 0));
    }
    if (g.length < n) return out;
    var ag = g.slice(0, n).reduce(function (a, b) { return a + b; }, 0) / n;
    var al = l.slice(0, n).reduce(function (a, b) { return a + b; }, 0) / n;
    for (var j = n; j < arr.length; j++) {
      if (j > n) {
        ag = (ag * (n - 1) + g[j - 1]) / n;
        al = (al * (n - 1) + l[j - 1]) / n;
      }
      out[j] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    }
    return out;
  }
  function last(arr) {
    for (var i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i];
    return null;
  }
  function seriesOf(sym) {
    var bars = barsOf(sym), c = bars.map(function (b) { return b.c; });
    var e12 = ema(c, 12), e26 = ema(c, 26);
    var macd = e12.map(function (v, i) { return v - e26[i]; });
    var sig = ema(macd, 9);
    var mid = sma(c, 20), up = [], lo = [];
    for (var i = 0; i < c.length; i++) {
      if (mid[i] == null) { up.push(null); lo.push(null); continue; }
      var win = c.slice(i - 19, i + 1), m = mid[i];
      var sd = Math.sqrt(win.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / 20);
      up.push(m + 2 * sd); lo.push(m - 2 * sd);
    }
    return {
      bars: bars,
      ma5: sma(c, 5), ma20: mid, ma60: sma(c, 60), ma120: sma(c, 120),
      rsi: rsi(c, 14), bbUp: up, bbLo: lo,
      macd: macd, macdSig: sig,
      macdHist: macd.map(function (v, i) { return v - sig[i]; })
    };
  }
  function maAlign(price, m5, m20, m60) {
    if (!price || !m5 || !m20 || !m60) return '데이터 부족';
    if (price > m5 && m5 > m20 && m20 > m60) return '완전 정배열';
    if (price < m5 && m5 < m20 && m20 < m60) return '완전 역배열';
    if (m5 > m20 && m20 > m60) return '정배열(가격 눌림)';
    if (m5 < m20 && m20 < m60) return '역배열(반등 시도)';
    return '혼조';
  }

  /* ══════════════════════════════════════════════════════════
     2단계 — 예시 데이터용 계산기 (급등 신호 · 밸류 판독 · 4대 점수 · 재무)
     ══════════════════════════════════════════════════════════ */
  function clamp(v, lo, hi) { return Math.max(lo == null ? 0 : lo, Math.min(hi == null ? 100 : hi, v)); }

  function surgeOf(price, ch, vr, ma5, ma20, ma60, crossUp, flow, hi20, hi52, chg3) {
    var pts = 0, hits = 0, parts = [];
    function part(k, v, p, hit) { parts.push({ k: k, v: v, pts: Math.round(p * 10) / 10, hit: !!hit }); }
    var p = 0;
    if (vr != null) { if (vr >= 3) p = 30; else if (vr >= 2) p = 26; else if (vr >= 1.5) p = 22; else if (vr >= 1.2) p = 9; }
    pts += p; var h1 = p >= 22; hits += h1 ? 1 : 0;
    part('거래량 급증', vr != null ? vr.toFixed(2) + '배' : '-', p, h1);
    p = 0;
    if (price && ma5 && ma20) { if (crossUp) p = 26; else if (price > ma5 && ma5 > ma20) p = 22; else if (ma5 > ma20) p = 14; }
    if (p && ma60 && ma20 > ma60) p = Math.min(26, p + 4);
    pts += p; var h2 = p >= 14; hits += h2 ? 1 : 0;
    part('5/20일선 돌파', crossUp ? '돌파' : (price && ma5 && ma20 && price > ma5 && ma5 > ma20 ? '정배열' : (ma5 && ma20 && ma5 > ma20 ? '단기 우위' : '-')), p, h2);
    p = 0;
    if (ch != null) { if (ch >= 5) p = 24; else if (ch >= 3) p = 18; else if (ch >= 2) p = 12; else if (ch >= 1) p = 6; else if (ch < -2) p = -8; }
    if (chg3 != null && chg3 >= 8) p += 6;
    pts += p; var h3 = p >= 12; hits += h3 ? 1 : 0;
    part('당일 탄력', ch != null ? (ch > 0 ? '+' : '') + ch.toFixed(2) + '%' : '-', p, h3);
    p = 0; var flowKnown = !!(flow && flow.length);
    if (flow && flow.length) {
      var f0 = flow[0];
      if (f0.foreign != null && f0.organ != null) {
        if (f0.foreign > 0 && f0.organ > 0) p = 16; else if (f0.foreign > 0 || f0.organ > 0) p = 8; else if (f0.foreign < 0 && f0.organ < 0) p = -6;
      }
    }
    pts += p; var h4 = p >= 8; hits += h4 ? 1 : 0;
    part('수급 순유입', p >= 16 ? '외국인·기관 동반' : (p === 8 ? '한쪽 유입' : (p < 0 ? '순유출' : (flowKnown ? '-' : '제공 안 됨'))), p, h4);
    p = 0;
    if (price && hi20 && price >= hi20 * 0.999) p = 10;
    pts += p; hits += p ? 1 : 0;
    part('20일 신고가', p ? '돌파' : '-', p, p > 0);
    var base = 30 + 26 + 24 + 10 + (flowKnown ? 16 : 0);
    var score = Math.round(clamp(pts / base * 100, 0, 100) * 10) / 10;
    return { score: score, on: score >= 70 && hits >= 2, hits: hits, label: '실시간 급등 가능성', parts: parts };
  }

  function valOf(per, pbr, roe, opm, debt, pos52, div) {
    var s = 50, reasons = [], metrics = [];
    function add(k, v, g) { metrics.push({ k: k, v: v, grade: g }); }
    if (per != null) {
      if (per <= 0) { s -= 14; add('PER', per.toFixed(1) + '배', '적자'); }
      else if (per < 8) { s += 18; reasons.push('PER ' + per.toFixed(1) + '배 — 이익 대비 가격 부담이 낮은 구간입니다.'); add('PER', per.toFixed(1) + '배', '낮음'); }
      else if (per < 13) { s += 12; reasons.push('PER ' + per.toFixed(1) + '배 — 이익 대비 무난한 가격대입니다.'); add('PER', per.toFixed(1) + '배', '낮음'); }
      else if (per < 22) { s += 3; add('PER', per.toFixed(1) + '배', '보통'); }
      else if (per < 35) { s -= 7; reasons.push('PER ' + per.toFixed(1) + '배 — 성장 기대가 가격에 상당히 반영된 구간입니다.'); add('PER', per.toFixed(1) + '배', '높음'); }
      else { s -= 15; reasons.push('PER ' + per.toFixed(1) + '배 — 이익 대비 가격 부담이 큰 구간입니다.'); add('PER', per.toFixed(1) + '배', '매우 높음'); }
    }
    if (pbr != null) {
      if (pbr < 0.9) { s += 14; reasons.push('PBR ' + pbr.toFixed(2) + '배 — 장부가치 아래에서 거래되는 구간입니다.'); add('PBR', pbr.toFixed(2) + '배', '낮음'); }
      else if (pbr < 1.6) { s += 8; add('PBR', pbr.toFixed(2) + '배', '낮음'); }
      else if (pbr < 3) { s += 1; add('PBR', pbr.toFixed(2) + '배', '보통'); }
      else if (pbr < 6) { s -= 7; add('PBR', pbr.toFixed(2) + '배', '높음'); }
      else { s -= 12; reasons.push('PBR ' + pbr.toFixed(2) + '배 — 자산 대비 가격이 높은 구간입니다.'); add('PBR', pbr.toFixed(2) + '배', '매우 높음'); }
    }
    if (roe != null) {
      if (roe >= 15) { s += 12; reasons.push('ROE ' + roe.toFixed(1) + '% — 자기자본으로 이익을 내는 힘이 강합니다.'); add('ROE', roe.toFixed(1) + '%', '우수'); }
      else if (roe >= 9) { s += 7; add('ROE', roe.toFixed(1) + '%', '양호'); }
      else if (roe >= 4) { s += 2; add('ROE', roe.toFixed(1) + '%', '보통'); }
      else { s -= 6; reasons.push('ROE ' + roe.toFixed(1) + '% — 자본 대비 수익성이 낮은 구간입니다.'); add('ROE', roe.toFixed(1) + '%', '낮음'); }
    }
    if (opm != null) {
      if (opm >= 20) { s += 9; add('영업이익률', opm.toFixed(1) + '%', '우수'); }
      else if (opm >= 10) { s += 5; add('영업이익률', opm.toFixed(1) + '%', '양호'); }
      else if (opm >= 3) { s += 1; add('영업이익률', opm.toFixed(1) + '%', '보통'); }
      else { s -= 8; reasons.push('영업이익률 ' + opm.toFixed(1) + '% — 본업 수익성이 얇은 구간입니다.'); add('영업이익률', opm.toFixed(1) + '%', '낮음'); }
    }
    if (debt != null) {
      if (debt <= 100) { s += 7; add('부채비율', Math.round(debt) + '%', '안정'); }
      else if (debt <= 200) { s += 2; add('부채비율', Math.round(debt) + '%', '보통'); }
      else if (debt <= 350) { s -= 5; add('부채비율', Math.round(debt) + '%', '높음'); }
      else { s -= 11; reasons.push('부채비율 ' + Math.round(debt) + '% — 재무 부담이 큰 구간입니다.'); add('부채비율', Math.round(debt) + '%', '매우 높음'); }
    }
    if (pos52 != null) {
      if (pos52 <= 25) { s += 6; reasons.push('52주 범위의 아래쪽 ' + pos52 + '% — 최근 1년 가격대 중 낮은 자리입니다.'); add('52주 위치', pos52 + '%', '낮음'); }
      else if (pos52 >= 90) { s -= 6; reasons.push('52주 범위의 위쪽 ' + pos52 + '% — 최근 1년 최고가 부근입니다.'); add('52주 위치', pos52 + '%', '높음'); }
      else add('52주 위치', pos52 + '%', '보통');
    }
    if (div != null && div > 0) { add('배당수익률', div.toFixed(2) + '%', '있음'); s += div >= 2 ? 3 : 1; }
    if (!metrics.length) return null;
    s = clamp(s, 0, 100);
    var verdict = s >= 68 ? 'undervalued' : (s >= 42 ? 'fair' : 'expensive');
    var label = verdict === 'undervalued' ? '저평가 구간' : (verdict === 'fair' ? '적정 구간' : '고평가·부담 구간');
    var color = verdict === 'undervalued' ? 'up' : (verdict === 'fair' ? 'watch' : 'down');
    if (!reasons.length) reasons.push('밸류에이션 지표가 대체로 중립 범위에 있습니다.');
    return { verdict: verdict, label: label, color: color, score: Math.round(s * 10) / 10, metrics: metrics, reasons: reasons.slice(0, 5) };
  }

  /* 예시 재무 (종목별로 항상 같은 값) */
  function finOf(sym) {
    var u = UNIVERSE.filter(function (x) { return x.symbol === sym; })[0];
    if (!u) return { annual: null, quarter: null, per: null, pbr: null, roe: null, opm: null, debt: null, div: null };
    var isKR = u.market === 'KR';
    var rnd = mulberry32(seedOf(sym) ^ 0x5bf03635);
    var base = isKR ? (12000 + rnd() * 320000) : (4000 + rnd() * 90000);
    var g1 = 0.02 + rnd() * 0.16, g2 = g1 + (rnd() - 0.35) * 0.12;
    var opm = 3 + rnd() * 20, roe = 2 + rnd() * 20, debt = 40 + rnd() * 220;
    var yr = new Date().getFullYear();
    var periods = [];
    for (var i = 2; i >= 0; i--) periods.push({ key: 'Y' + i, title: (yr - i) + '.12.', consensus: false });
    periods.push({ key: 'YC', title: (yr + 1) + '.12.', consensus: true });
    var rev = [base / (1 + g1) / (1 + g2), base / (1 + g1), base, base * (1 + g1)];
    var rows = { '매출액': {}, '영업이익': {}, '당기순이익': {}, '영업이익률': {}, 'ROE': {}, '부채비율': {} };
    periods.forEach(function (p, i) {
      var m = opm * (0.8 + (i / 4) * 0.5);
      var r = Math.round(rev[i]);
      rows['매출액'][p.key] = r;
      rows['영업이익'][p.key] = Math.round(r * m / 100);
      rows['당기순이익'][p.key] = Math.round(r * m / 100 * (0.68 + rnd() * 0.12));
      rows['영업이익률'][p.key] = Math.round(m * 10) / 10;
      rows['ROE'][p.key] = Math.round(roe * (0.85 + i * 0.06) * 10) / 10;
      rows['부채비율'][p.key] = Math.round(debt);
    });
    var annual = { unit: isKR ? '억원' : 'USD(백만)', periods: periods, rows: rows,
                   order: ['매출액', '영업이익', '당기순이익', '영업이익률', 'ROE', '부채비율'] };
    var qPeriods = [], qr = { '매출액': {}, '영업이익': {}, '당기순이익': {}, '영업이익률': {}, 'ROE': {}, '부채비율': {} };
    for (var q = 3; q >= 0; q--) {
      var d = new Date(); d.setMonth(d.getMonth() - q * 3);
      var key = 'Q' + q;
      qPeriods.push({ key: key, title: d.getFullYear() + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.', consensus: false });
      var m2 = opm * (0.85 + rnd() * 0.4);
      qr['매출액'][key] = Math.round(rev[3] / 4 * (0.9 + rnd() * 0.25));
      qr['영업이익'][key] = Math.round(rev[3] / 4 * m2 / 100);
      qr['당기순이익'][key] = Math.round(rev[3] / 4 * m2 / 100 * 0.8);
      qr['영업이익률'][key] = Math.round(m2 * 10) / 10;
      qr['ROE'][key] = Math.round(roe * 10) / 10;
      qr['부채비율'][key] = Math.round(debt);
    }
    return {
      annual: annual,
      quarter: { unit: annual.unit, periods: qPeriods, rows: qr, order: annual.order },
      per: 7 + rnd() * 28, pbr: 0.8 + rnd() * 4.6,
      roe: roe, opm: opm, debt: debt, div: rnd() > 0.35 ? rnd() * 3.2 : null
    };
  }

  var SECTOR_DESC = {
    '반도체': '반도체와 관련 부품을 설계·제조·판매하는 기업입니다. 메모리·시스템 반도체 수요와 설비투자, 고객사 재고 수준이 실적을 좌우합니다.',
    '방산': '방산·항공 장비를 생산·납품하는 기업입니다. 수주 잔고와 정부 예산, 수출 계약 진행 상황이 실적의 핵심 변수입니다.',
    '조선': '선박과 해양 구조물을 수주해 건조하는 기업입니다. 선가(배 값) 추이와 수주 잔고, 후판 가격이 수익성을 결정합니다.',
    '원전·발전': '발전 설비와 원전 기자재를 공급하는 기업입니다. 국가 전력 정책과 해외 원전 수주가 주요 변수입니다.',
    '2차전지': '배터리와 소재를 생산하는 기업입니다. 전기차 수요와 광물 가격, 고객사 가동률이 실적에 직결됩니다.',
    '바이오': '의약품·바이오 의약품을 연구·생산하는 기업입니다. 임상 진행과 허가, 기술 이전 계약이 가치를 크게 바꿉니다.',
    '자동차': '완성차와 부품을 생산하는 기업입니다. 판매 대수와 환율, 전동화 전환 속도가 실적을 좌우합니다.',
    '플랫폼': '인터넷 플랫폼 서비스를 운영하는 기업입니다. 이용자 수와 광고·커머스 매출, 규제 환경이 주요 변수입니다.',
    '해운': '선박으로 화물을 운송하는 기업입니다. 운임 지수와 유가, 선복량이 실적을 결정합니다.',
    '에너지': '정유·에너지 사업을 운영하는 기업입니다. 유가와 정제 마진, 화학 제품 스프레드가 수익성을 좌우합니다.',
    '철강': '철강 제품을 생산하는 기업입니다. 원료 가격과 판매 단가, 건설·자동차 수요가 실적 변수입니다.',
    '전기차': '전기차를 생산·판매하는 기업입니다. 인도 대수와 가격 정책, 배터리 원가가 수익성을 결정합니다.',
    '레버리지 ETF': '기초지수의 일일 수익률을 배수로 추종하는 상장지수펀드입니다. 횡보 구간에서는 시간이 지날수록 원금이 잠식될 수 있습니다.',
    '인버스 ETF': '기초지수의 일일 수익률을 반대로 추종하는 상장지수펀드입니다. 변동성이 큰 구간에서 손실이 빠르게 커질 수 있습니다.',
    '빅테크': '대형 기술 플랫폼 기업입니다. 클라우드·광고·구독 매출과 인공지능 투자 속도가 실적의 핵심입니다.',
    '소프트웨어': '소프트웨어와 데이터 분석 서비스를 제공하는 기업입니다. 계약 잔고와 고객 확장 속도가 실적을 좌우합니다.',
    '희토류': '희토류 등 전략 광물을 개발·생산하는 기업입니다. 광산 개발 진행과 공급망 정책이 주가에 크게 작용합니다.'
  };

  function companyOf(sym) {
    var u = UNIVERSE.filter(function (x) { return x.symbol === sym; })[0];
    if (!u) return { overview: '', sector: '', exchange: '', unit: '', market: 'KR' };
    var f = finOf(sym);
    var base = SECTOR_DESC[u.sector] || '해당 업종에서 사업을 운영하는 기업입니다.';
    return {
      overview: '【예시 기업 개요】 ' + u.name + '은(는) ' + base +
        ' 미리보기 모드의 설명이며, 실제 백엔드를 연결하면 네이버 금융의 실제 기업 개요·재무제표가 표시됩니다.',
      sector: u.sector, exchange: u.market === 'KR' ? '코스피·코스닥' : '미국',
      unit: f.annual ? f.annual.unit : '', market: u.market
    };
  }

  function scoresOf(fin, val, it, surge, flow, pos52) {
    var c = 50, notesC = [];
    if (fin && fin.annual) {
      var rev = fin.annual.rows['매출액'], opm = fin.annual.rows['영업이익률'], roe = fin.annual.rows['ROE'];
      var ps = fin.annual.periods.filter(function (p) { return !p.consensus; });
      if (ps.length >= 2) {
        var a = rev[ps[ps.length - 2].key], b = rev[ps[ps.length - 1].key];
        if (a) { var g = (b - a) / Math.abs(a) * 100; c += Math.max(-18, Math.min(18, g * 1.1)); notesC.push('매출 ' + (g > 0 ? '+' : '') + g.toFixed(1) + '%'); }
      }
      var lastP = ps.length ? ps[ps.length - 1].key : null;
      if (lastP && opm[lastP] != null) { c += Math.max(-10, Math.min(12, (opm[lastP] - 5) * 0.9)); notesC.push('영업이익률 ' + opm[lastP].toFixed(1) + '%'); }
      if (lastP && roe[lastP] != null) { c += Math.max(-12, Math.min(14, (roe[lastP] - 8) * 1.1)); notesC.push('ROE ' + roe[lastP].toFixed(1) + '%'); }
    } else c = null;

    var v = 50;
    if (val) v = 28 + (val.score - 50) * 0.62;
    if (pos52 != null) v += (25 - pos52) * 0.10;
    if (flow && flow.length) {
      var fo = flow[0].foreign || 0, og = flow[0].organ || 0;
      if (fo > 0 && og > 0) v += 8; else if (fo > 0 || og > 0) v += 4; else if (fo < 0 && og < 0) v -= 6;
    }
    var t = 50;
    var ma = it.maAlign || '';
    if (ma === '완전 정배열') t += 18; else if (ma === '정배열(가격 눌림)') t += 12;
    else if (ma === '완전 역배열') t -= 18; else if (ma === '역배열(반등 시도)') t -= 8;
    if (it.rsi != null) { if (it.rsi >= 45 && it.rsi <= 65) t += 12; else if (it.rsi > 65 && it.rsi <= 72) t += 5; else if (it.rsi > 78) t -= 10; else if (it.rsi < 30) t -= 6; }
    if (it.macdHist != null) t += it.macdHist > 0 ? 10 : -10;
    if (it.volumeRatio != null) { if (it.volumeRatio >= 1.5 && it.changePct > 0) t += 6; else if (it.volumeRatio >= 2 && it.changePct < 0) t -= 6; }
    if (it.deviation != null && it.deviation > 12) t -= 6;

    var m = 40;
    if (it.changePct != null) m += Math.max(-14, Math.min(18, it.changePct * 2.2));
    if (surge) m += (surge.score - 40) * 0.55;
    m += 6;

    var sc = { company: c == null ? null : Math.round(clamp(c, 0, 100)), invest: Math.round(clamp(v, 0, 100)),
               chart: Math.round(clamp(t, 0, 100)), momentum: Math.round(clamp(m, 0, 100)) };
    sc.total = Math.round(clamp(sc.company == null
      ? (sc.invest + sc.chart + sc.momentum) / 3
      : sc.company * 0.3 + sc.invest * 0.25 + sc.chart * 0.25 + sc.momentum * 0.2, 0, 100));
    sc.notes = {
      company: notesC.slice(0, 3),
      invest: (val ? ['밸류 판독 ' + val.label] : []).concat(pos52 != null ? ['52주 위치 ' + pos52 + '%'] : []),
      chart: [ma, it.rsi != null ? 'RSI ' + it.rsi.toFixed(1) : '', it.macdHist != null ? 'MACD ' + (it.macdHist > 0 ? '+' : '-') : '',
              it.volumeRatio != null ? '거래량 ' + it.volumeRatio.toFixed(2) + '배' : ''].filter(Boolean),
      momentum: [(it.changePct != null ? '당일 ' + (it.changePct > 0 ? '+' : '') + it.changePct.toFixed(2) + '%' : ''),
                 surge ? '급등 점수 ' + Math.round(surge.score) : ''].filter(Boolean)
    };
    return sc;
  }

  function minuteBarsOf(sym) {
    var bars = barsOf(sym);
    if (!bars.length) return [];
    var last = bars[bars.length - 1];
    var rnd = mulberry32(seedOf(sym) + 77);
    var out = [], p = last.o || last.c, t = 540; /* 09:00 */
    for (var i = 0; i < 78; i++) {
      var o = p;
      p = p * (1 + (rnd() - 0.5) * 0.004);
      var h = Math.max(o, p) * (1 + rnd() * 0.0015);
      var l = Math.min(o, p) * (1 - rnd() * 0.0015);
      var hh = Math.floor(t / 60), mm = t % 60;
      out.push({ t: ('0' + hh).slice(-2) + ':' + ('0' + mm).slice(-2),
                 o: round(o, 2), h: round(h, 2), l: round(l, 2), c: round(p, 2),
                 v: Math.round(40000 + rnd() * 260000) });
      t += 4; /* 4분 간격으로 09:00~14:0x */
    }
    return out;
  }

  function quoteOf(sym) {
    var bars = barsOf(sym), b = bars[bars.length - 1], p = bars[bars.length - 2];
    var u = UNIVERSE.filter(function (x) { return x.symbol === sym; })[0];
    var chg = ((b.c - p.c) / p.c) * 100;
    return {
      symbol: sym, name: u.name, market: u.market, sector: u.sector,
      price: b.c, change: round(b.c - p.c, 2), changePct: round(chg, 2),
      volume: b.v, open: b.o, high: b.h, low: b.l,
      status: 'CLOSE', asOf: b.d + 'T15:30:00',
      currency: u.market === 'KR' ? 'KRW' : 'USD'
    };
  }

  function scanItem(sym) {
    var s = seriesOf(sym), q = quoteOf(sym);
    var m5 = last(s.ma5), m20 = last(s.ma20), m60 = last(s.ma60);
    var r = last(s.rsi), mh = last(s.macdHist);
    var dev = m20 ? (q.price - m20) / m20 * 100 : null;
    var bars = s.bars, vr = null;
    if (bars.length > 21) {
      var prev = bars.slice(-21, -1).map(function (b) { return b.v; });
      var avg = prev.reduce(function (a, b) { return a + b; }, 0) / prev.length;
      vr = avg ? bars[bars.length - 1].v / avg : null;
    }
    var score = 50, ch = q.changePct;
    if (ch != null) score += Math.max(-12, Math.min(12, ch * 1.1));
    if (m5 && m20 && q.price) {
      score += q.price > m5 ? 5 : -5;
      score += m5 > m20 ? 6 : -6;
    }
    if (m20 && m60) score += m20 > m60 ? 6 : -6;
    if (r != null) {
      if (r >= 45 && r <= 65) score += 7;
      else if (r > 65 && r <= 72) score += 2;
      else if (r > 75) score -= 8;
      else if (r < 30) score -= 3;
    }
    if (mh != null) score += mh > 0 ? 7 : -7;
    if (vr != null && ch != null) {
      if (vr > 1.5 && ch > 0) score += 8;
      else if (vr > 2 && ch < 0) score -= 8;
    }
    if (dev != null) {
      if (dev > 10) score -= 5;
      else if (dev < -10) score += 2;
    }
    score = Math.max(0, Math.min(100, score));
    var sig = score >= 62 ? 'up' : (score <= 38 ? 'risk' : 'watch');
    var hi52v = Math.max.apply(null, bars.map(function (b) { return b.h; }));
    var hi20 = bars.length >= 21 ? Math.max.apply(null, bars.slice(-21, -1).map(function (b) { return b.h || b.c; })) : null;
    var chg3 = null;
    if (bars.length >= 4 && bars[bars.length - 4].c) {
      chg3 = (bars[bars.length - 1].c - bars[bars.length - 4].c) / bars[bars.length - 4].c * 100;
    }
    var sg = surgeOf(q.price, ch, vr, m5, m20, m60, false, null, hi20, hi52v, chg3);
    return {
      symbol: sym, name: q.name, market: q.market, sector: q.sector,
      price: round(q.price, 2), changePct: round(ch, 2), rsi: round(r, 1),
      maAlign: maAlign(q.price, m5, m20, m60), deviation: round(dev, 2),
      volumeRatio: round(vr, 2), macdHist: round(mh, 4), score: round(score, 1),
      signal: sig,
      label: sig === 'up' ? '상승 모멘텀 후보' : (sig === 'risk' ? '하락·과열 주의' : '중립·관망'),
      spark: bars.slice(-30).map(function (b) { return b.c; }),
      surge: sg.score, surgeOn: sg.on,
      surgeParts: sg.parts.filter(function (p) { return p.hit; }).map(function (p) { return p.k; }).slice(0, 3),
      high52: hi52v
    };
  }

  var SAMPLE_NEWS = [
    { title: '반도체 수출 3개월 연속 증가… HBM 라인 증설 속도', office: '연합인포맥스', summary: '메모리 고정거래가 상승과 함께 설비투자 확대가 이어지고 있다.', tags: ['반도체', '실적'], affects: ['005930', '000660', 'MU'] },
    { title: '미 연준 위원 "물가 둔화 확인되면 인하 여지"', office: '로이터', summary: '금리 인하 기대가 되살아나며 성장주 중심으로 빨강 흐름이 이어졌다.', tags: ['금리·연준'], affects: ['NVDA', 'TSLA', 'SOXL'] },
    { title: '방산 수주 잔고 사상 최대… 유럽 추가 계약 논의', office: '한국경제', summary: '유럽향 방공·장갑차 계약 협상이 진행 중이라는 관측이 나왔다.', tags: ['방산·조선'], affects: ['012450'] },
    { title: '원전 기자재 발주 재개, 두산에너빌리티 수혜 기대', office: '매일경제', summary: '체코·영국 원전 프로젝트의 기자재 발주가 재개됐다.', tags: ['원전·전력'], affects: ['034020'] },
    { title: '2차전지 업황 바닥 논쟁… 재고 조정은 2분기까지', office: '서울경제', summary: '전기차 수요 둔화로 셀 업체의 가동률 회복이 늦어지고 있다.', tags: ['2차전지'], affects: ['373220', '086520'] },
    { title: '희토류 공급망 재편… 비중국 생산 확대 움직임', office: '블룸버그', summary: '미국·호주 광산의 생산 확대 계획이 잇따라 발표됐다.', tags: ['중국·관세'], affects: ['USAR'] },
    { title: '외국인 순유입 사흘째… 반도체·플랫폼 집중', office: '연합뉴스', summary: '외국인과 기관이 동반 순유입을 이어가며 지수 하단을 지지했다.', tags: ['수급'], affects: ['005930', '035420'] },
    { title: '엔비디아 데이터센터 매출 전망 상향', office: 'CNBC', summary: 'AI 서버 수요가 예상보다 강하다는 분석이 나왔다.', tags: ['AI', '반도체'], affects: ['NVDA', 'AMD', 'SOXL'] }
  ];

  function newsFeed() {
    var now = new Date();
    return SAMPLE_NEWS.map(function (n, i) {
      var t = new Date(now.getTime() - i * 37 * 60000);
      var p = function (v) { return (v < 10 ? '0' : '') + v; };
      return {
        title: n.title, summary: n.summary,
        when: t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate()) + ' ' + p(t.getHours()) + ':' + p(t.getMinutes()),
        office: n.office, url: '#', tags: n.tags,
        affects: n.affects.map(function (s) {
          var u = UNIVERSE.filter(function (x) { return x.symbol === s; })[0];
          return { symbol: s, name: u ? u.name : s, market: u ? u.market : 'KR' };
        })
      };
    });
  }

  function fmtPx(v, market) {
    if (v == null) return '-';
    return market === 'US' ? '$' + Number(v).toFixed(2)
      : Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 0 }) + '원';
  }

  function analyze(sym) {
    var u = UNIVERSE.filter(function (x) { return x.symbol === sym; })[0];
    if (!u) return { ok: false, error: '미리보기 모드에서는 예시 14종목만 분석합니다. (삼성전자, NVDA, SOXL 등)' };
    var s = seriesOf(sym), q = quoteOf(sym), it = scanItem(sym);
    var price = q.price;
    var high = Math.max.apply(null, s.bars.slice(-90).map(function (b) { return b.h; }));
    var low = Math.min.apply(null, s.bars.slice(-90).map(function (b) { return b.l; }));
    var atr = price * 0.021;
    var sup = [round(low + (price - low) * 0.28, 2), round(low + (price - low) * 0.55, 2), round(low, 2)]
      .filter(function (x) { return x < price; }).sort(function (a, b) { return b - a; });
    var res = [round(price + (high - price) * 0.45, 2), high].filter(function (x) { return x > price; })
      .sort(function (a, b) { return a - b; });
    var r1 = res[0] || round(price + atr * 2, 2);
    var s1 = sup[0] || round(price - atr * 1.5, 2);
    var stop = round(s1 - atr * 0.5, 2);
    var f = function (v) {
      if (v == null) return '-';
      return u.market === 'US' ? '$' + Number(v).toFixed(2) : Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 0 }) + '원';
    };
    var col = it.signal === 'up' ? 'var(--up)' : (it.signal === 'risk' ? 'var(--down)' : 'var(--watch)');
    var fl = u.market === 'KR' ? [
      { d: '예시 1일 전', foreign: 142000, organ: 38000, individual: -178000, foreignRate: '52.4%' },
      { d: '예시 2일 전', foreign: 96000, organ: -21000, individual: -74000, foreignRate: '52.3%' }
    ] : null;
    var hiAll = Math.max.apply(null, s.bars.map(function (b) { return b.h; }));
    var loAll = Math.min.apply(null, s.bars.map(function (b) { return b.l; }));
    var pos52 = hiAll > loAll ? Math.round((price - loAll) / (hiAll - loAll) * 100) : null;
    var hi20b = Math.max.apply(null, s.bars.slice(-21, -1).map(function (b) { return b.h || b.c; }));
    var chg3b = s.bars.length >= 4 && s.bars[s.bars.length - 4].c
      ? (s.bars[s.bars.length - 1].c - s.bars[s.bars.length - 4].c) / s.bars[s.bars.length - 4].c * 100 : null;
    var fnd = finOf(sym);
    var sg2 = surgeOf(price, q.changePct, it.volumeRatio, last(s.ma5), last(s.ma20), last(s.ma60), false, fl, hi20b, hiAll, chg3b);
    var valr = valOf(fnd.per, fnd.pbr, fnd.roe, fnd.opm, fnd.debt, pos52, fnd.div);
    var scov = scoresOf(fnd, valr, it, sg2, fl, pos52);
    var comp = companyOf(sym);
    var rep = {
      ok: true, symbol: sym, name: u.name, market: u.market, sector: u.sector,
      currency: q.currency, price: round(price, 2), change: q.change, changePct: q.changePct,
      volume: q.volume, status: 'CLOSE', asOf: q.asOf, quotedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
      bars: s.bars.slice(-180),
      series: {
        ma5: s.ma5, ma20: s.ma20, ma60: s.ma60, ma120: s.ma120,
        bbUp: s.bbUp, bbLo: s.bbLo, rsi: s.rsi,
        macd: s.macd, macdSig: s.macdSig, macdHist: s.macdHist
      },
      ind: {
        rsi: it.rsi, ma5: round(last(s.ma5), 2), ma20: round(last(s.ma20), 2),
        ma60: round(last(s.ma60), 2), ma120: round(last(s.ma120), 2),
        deviation: it.deviation, volumeRatio: it.volumeRatio, atr: round(atr, 2),
        macdHist: it.macdHist, bbUp: round(last(s.bbUp), 2), bbLo: round(last(s.bbLo), 2),
        high52: it.high52, low52: round(Math.min.apply(null, s.bars.map(function (b) { return b.l; })), 2),
        maAlign: it.maAlign
      },
      fund: [
        { k: '업종', c: 'industryGroupKor', v: u.sector, sub: null },
        { k: '시가총액', c: 'marketValue', v: u.market === 'KR' ? '예시 4,420,000억' : '예시 4.5T', sub: 'USD' },
        { k: 'PER', c: 'per', v: (fnd.per ? fnd.per.toFixed(1) : '-') + '배', sub: '예시' },
        { k: 'PBR', c: 'pbr', v: (fnd.pbr ? fnd.pbr.toFixed(2) : '-') + '배', sub: '예시' },
        { k: '배당수익률', c: 'dividendYieldRatio', v: (fnd.div ? fnd.div.toFixed(2) : '0.00') + '%', sub: '예시' }
      ],
      description: '미리보기 모드의 예시 종목입니다. 실제 백엔드를 연결하면 네이버 금융 공개 데이터의 기업 개요·밸류에이션·수급이 표시됩니다.',
      consensus: null, research: [],
      flow: fl,
      minutes: null,
      minuteBars: minuteBarsOf(sym),
      company: comp,
      financials: { annual: fnd.annual, quarter: fnd.quarter },
      valuation: valr,
      scores: scov,
      surge: sg2,
      pos52: pos52,
      news: newsFeed().filter(function (n) {
        return n.affects.some(function (a) { return a.symbol === sym; });
      }).slice(0, 4),
      levels: {
        supports: sup, resistances: res, r1: r1, r2: round(r1 + (r1 - price) * 0.618, 2),
        s1: s1, stop: stop,
        rr: round((r1 - price) / Math.max(0.01, price - stop), 2)
      },
      diag: {
        score: it.score, signal: it.signal, label: it.label,
        summary: u.name + ' ' + (q.changePct > 0 ? '+' : '') + q.changePct + '% — 종합 점수 ' + it.score + '점(' + it.label + '). ' +
          'RSI ' + it.rsi + ', 20일선 이격 ' + (it.deviation > 0 ? '+' : '') + it.deviation + '%, 거래량 ' + it.volumeRatio + '배. ' +
          '1차 상단 기준선 ' + f(r1) + ' / 하단 방어선 ' + f(stop) + '가 수치로 표시되어 있습니다.',
        reasons: [
          '5·20·60일선 배열: ' + it.maAlign,
          'RSI ' + it.rsi + ' — ' + (it.rsi >= 70 ? '과열권, 상승 과열 부담' : (it.rsi <= 30 ? '침체권, 반등 확인 필요' : '중립 구간, 추세 지속 여지')),
          '20일선 이격 ' + (it.deviation > 0 ? '+' : '') + it.deviation + '% — ' + (Math.abs(it.deviation) > 8 ? '단기 과열/침체' : '적정 범위'),
          '거래량 20일 평균의 ' + it.volumeRatio + '배 — ' + (it.volumeRatio >= 1.5 ? '수급 유입' : (it.volumeRatio < 0.7 ? '거래 위축' : '평균 수준')),
          '최근 수급: 외국인 +14.2만주 / 기관 +3.8만주 (예시)'
        ],
        scenarios: [
          { name: '상승', trigger: '종가가 ' + f(r1) + ' 이상 + 거래량 20일 평균 1.3배', plan: '기술적 수치상 1차 상단 기준선 ' + f(r1) + ', 2차 상단 기준선 ' + f(round(r1 + (r1 - price) * 0.618, 2)) + ' 부근이 다음 관찰 구간입니다.' },
          { name: '중립', trigger: f(s1) + ' ~ ' + f(r1) + ' 박스', plan: '20일선(' + f(last(s.ma20)) + ') 부근이 과거 지지·저항이 겹친 자리로 관찰됩니다.' },
          { name: '하락', trigger: '종가가 ' + f(s1) + ' 이탈', plan: '하단 방어선 ' + f(stop) + '가 다음 관찰 구간이며, 20일선 회복 시점이 재확인 지점입니다.' }
        ]
      },
      sources: ['미리보기 예시 데이터', '실제 백엔드 연결 시 네이버 금융 공개 데이터']
    };
    rep.whaleAvgPrice = whaleEst(s.bars, price, u.market);
    rep.report = ruleCompany(rep);
    return rep;
  }

  /* ── 미리보기: 거래량 가중 추정 매집 평단가 ─────────────── */
  function whaleEst(bars, price, market) {
    var rows = bars.filter(function (b) { return b.c && b.v > 0; });
    if (rows.length < 5 || !price) return null;
    function tp(b) { return ((b.h || b.c) + (b.l || b.c) + b.c) / 3; }
    function vw(n) {
      var sub = rows.slice(-n), vv = 0, pv = 0;
      sub.forEach(function (b) { vv += b.v; pv += tp(b) * b.v; });
      return vv ? pv / vv : null;
    }
    var sub = rows.slice(-60);
    var lo = Math.min.apply(null, sub.map(function (b) { return b.l || b.c; }));
    var hi = Math.max.apply(null, sub.map(function (b) { return b.h || b.c; }));
    var bins = 24, step = (hi - lo) / bins || 1, prof = [];
    for (var i = 0; i < bins; i++) prof.push(0);
    sub.forEach(function (b) {
      var bl = b.l || b.c, bh = b.h || b.c, v = b.v;
      if (bh <= bl) { prof[Math.min(bins - 1, Math.max(0, Math.floor((tp(b) - lo) / step)))] += v; return; }
      var i0 = Math.min(bins - 1, Math.max(0, Math.floor((bl - lo) / step)));
      var i1 = Math.min(bins - 1, Math.max(0, Math.floor((bh - lo) / step)));
      for (var k = i0; k <= i1; k++) prof[k] += v / (i1 - i0 + 1);
    });
    var pi = 0;
    for (var j = 1; j < bins; j++) if (prof[j] > prof[pi]) pi = j;
    var pocLo = lo + step * pi, pocHi = pocLo + step, poc = (pocLo + pocHi) / 2;
    var big = sub.slice().sort(function (a, b) { return b.v - a.v; })[0];
    var tot = sub.reduce(function (a, b) { return a + b.v; }, 0) || 1;
    var v20 = vw(20), v60 = vw(60);
    var d = market === 'US' ? 3 : 2;
    return {
      vwap20: round(v20, d), vwap60: round(v60, d),
      poc: round(poc, d), pocLow: round(pocLo, d), pocHigh: round(pocHi, d),
      bigBar: { d: big.d, price: round(tp(big), d), volume: big.v, sharePct: round(big.v / tot * 100, 1) },
      price: round(price, d),
      dev20: round((price - v20) / v20 * 100, 2), dev60: round((price - v60) / v60 * 100, 2),
      devPoc: round((price - poc) / poc * 100, 2),
      window: sub.length, unit: market === 'US' ? 'USD' : '원',
      note: '공개 시세·거래량 기반의 통계적 VWAP·매집봉 추정치이며 실제 특정 주체의 계좌 평단가는 아닙니다.'
    };
  }

  /* ── 미리보기: 급등전 포착 TOP 10 (예시) ─────────────────── */
  function preSurgePreview(mk) {
    var names = mk === 'US' ? RK_US.slice(0, 12) : RK_KR.slice(0, 12);
    var band = mk === 'US' ? [1.5, 12.0] : [1.0, 9.5];
    var items = names.map(function (nm, i) {
      var rnd = mulberry32(seedOf(nm) ^ 0x51ab37);
      var chg = round(band[0] + rnd() * (band[1] - band[0]) * 0.72, 2);
      var base = mk === 'US' ? 40 + rnd() * 260 : 4000 + rnd() * 180000;
      var vr = round(1.1 + rnd() * 4.2, 2);
      var score = round(58 + rnd() * 34 - i * 1.6, 1);
      var rsi = round(46 + rnd() * 22, 1);
      return {
        rank: i + 1, symbol: 'EX' + (1000 + i), name: nm, market: mk,
        price: round(base, 2), changePct: chg, score: score,
        badge: i < 3 ? 'NEW' : '유지', rankDelta: 0,
        momentum: '거래량이 20일 평균의 ' + vr + '배, 20일 고가 돌파 신호가 함께 포착됐습니다. RSI ' + rsi + '(중립).',
        supply: '거래량 ' + vr + '배 · 거래대금 ' + (mk === 'US' ? '$' + round(8 + rnd() * 90, 1) + 'M' : round(40 + rnd() * 700, 0) + '억원'),
        tech: { maAlign: i % 2 ? '정배열' : '단기 정배열', rsi: rsi, breakout: '20일 고가 돌파', bb: '응축(스퀴즈)', support: '-' },
        tags: ['거래량 ' + vr + '배', '20일 고가 돌파', 'RSI ' + Math.round(rsi)], volRatio: vr, rsi: rsi, spark: []
      };
    });
    items.sort(function (a, b) { return b.score - a.score; });
    items.forEach(function (x, i) { x.rank = i + 1; });
    return {
      ok: true, asOf: new Date().toISOString().slice(0, 19).replace('T', ' '), market: mk,
      band: { min: band[0], max: band[1] }, session: '장 마감', count: items.length,
      items: items, events: [{ at: '예시', tx: '미리보기 예시 데이터입니다 — 실제 후보는 백엔드 연결 시 표시됩니다' }],
      swap: '미리보기 예시 데이터', candidates: 57, techCount: 12, ttl: 15,
      note: '미리보기 모드의 예시 목록입니다. 실제 시세·수급 후보는 백엔드 연결 시 표시됩니다.'
    };
  }

  /* ── 규칙 기반 텍스트(키 없이 즉시) ─────────────────────── */
  function fpx2(v, market) {
    if (v == null) return '-';
    return market === 'US' ? '$' + Number(v).toFixed(2) : Math.round(v).toLocaleString('ko-KR') + '원';
  }
  function ruleStrategy(rp) {
    var d = rp.diag || {}, ind = rp.ind || {}, lv = rp.levels || {}, sc = rp.scores || {}, sg = rp.surge || {};
    var f = function (v) { return fpx2(v, rp.market); };
    var L = [];
    L.push('① 한 줄 진단');
    L.push('· ' + rp.name + '(' + rp.symbol + ') — 현재 ' + f(rp.price) + ' ' +
      (rp.changePct != null ? (rp.changePct > 0 ? '+' : '') + rp.changePct + '%' : '등락 확인 불가') +
      ', ' + (d.label || '중립·관망') + ' · 종합 ' + (d.score == null ? '-' : d.score) + '점.');
    L.push('');
    L.push('② 4대 점수');
    L.push('· 🏢 기업 ' + (sc.company == null ? '-' : sc.company) + ' · 💎 투자 ' + (sc.invest == null ? '-' : sc.invest) +
      ' · 📊 차트 ' + (sc.chart == null ? '-' : sc.chart) + ' · ⚡ 모멘텀 ' + (sc.momentum == null ? '-' : sc.momentum) +
      ' → 종합 ' + (sc.total == null ? '-' : sc.total) + '점');
    L.push('· 🟣 급등 가능성 ' + (sg.score == null ? '-' : sg.score) + '점' +
      (sg.parts ? ' (' + sg.parts.filter(function (p) { return p.hit; }).map(function (p) { return p.k + ' ' + p.v; }).join(', ') + ')' : ''));
    L.push('');
    L.push('③ 시나리오별 관찰 규칙');
    (d.scenarios || []).forEach(function (s) {
      L.push('· ' + s.name + ' — 조건: ' + s.trigger);
      L.push('  대응: ' + s.plan);
    });
    L.push('');
    L.push('④ 오늘 확인할 3가지');
    L.push('· 1차 상단 기준선 ' + f(lv.r1) + ' 부근에서 거래량이 20일 평균 1.3배 이상 붙는지');
    L.push('· 20일선 ' + f(ind.ma20) + ' 위 유지 여부 (이탈 시 하단 방어선 ' + f(lv.stop) + '까지 열어 둠)');
    L.push('· 🟣 급등 점수 ' + (sg.score == null ? '-' : sg.score) + '점 — 70점 이상이면 조건이 여러 개 겹친 상태');
    L.push('');
    L.push('⑤ 근거 지표');
    L.push('· RSI ' + (ind.rsi == null ? '-' : ind.rsi) + ' · 20일선 이격 ' +
      (ind.deviation == null ? '-' : (ind.deviation > 0 ? '+' : '') + ind.deviation + '%') +
      ' · 거래량 ' + (ind.volumeRatio == null ? '-' : ind.volumeRatio + '배') +
      ' · MACD 히스토 ' + (ind.macdHist == null ? '-' : ind.macdHist));
    (d.reasons || []).slice(0, 3).forEach(function (t) { L.push('· ' + t); });
    L.push('');
    L.push('※ 참고용 지표 해석입니다. 실제 주문 전 호가·거래량·공시를 직접 확인하세요.');
    return L.join('\n');
  }

  function ruleCompany(rp) {
    var c = rp.company || {}, val = rp.valuation || {}, sc = rp.scores || {}, sg = rp.surge || {};
    var fin = (rp.financials || {}).annual || null;
    var L = ['【' + rp.name + ' 종합 기업 평가】'];
    L.push('');
    L.push('[회사 소개] ' + (c.overview || rp.description || '공개된 기업 개요가 충분하지 않습니다.'));
    if (fin && fin.periods) {
      var ps = fin.periods.filter(function (p) { return !p.consensus; });
      var lastP = ps.length ? ps[ps.length - 1].key : null;
      var bits = [];
      if (ps.length >= 2) {
        var a = fin.rows['매출액'][ps[ps.length - 2].key], b = fin.rows['매출액'][lastP];
        if (a) bits.push('매출 ' + Math.round(a).toLocaleString('ko-KR') + ' → ' + Math.round(b).toLocaleString('ko-KR') +
          ' (' + ((b - a) / Math.abs(a) * 100 > 0 ? '+' : '') + ((b - a) / Math.abs(a) * 100).toFixed(1) + '%)');
      }
      ['영업이익', '당기순이익'].forEach(function (k) {
        if (lastP && fin.rows[k][lastP] != null) bits.push(k + ' ' + Math.round(fin.rows[k][lastP]).toLocaleString('ko-KR'));
      });
      ['영업이익률', 'ROE', '부채비율'].forEach(function (k) {
        if (lastP && fin.rows[k] && fin.rows[k][lastP] != null) bits.push(k + ' ' + fin.rows[k][lastP] + '%');
      });
      L.push('');
      L.push('[실적 체력] ' + (bits.join(', ') || '재무제표 공개가 제한된 종목입니다'));
    }
    if (val && val.label) {
      L.push('');
      L.push('[가치 평가] ' + val.label + ' (판독 점수 ' + val.score + '/100)');
      (val.reasons || []).slice(0, 3).forEach(function (t) { L.push('· ' + t); });
    }
    var fb = [];
    if (rp.flow && rp.flow.length) fb.push('최근 외국인 ' + rp.flow[0].foreign + ' / 기관 ' + rp.flow[0].organ);
    else if (rp.market === 'US') fb.push('미국 종목은 개인별 수급 대신 거래량·추세로 대체합니다');
    if (rp.ind && rp.ind.maAlign) fb.push('이평 배열 ' + rp.ind.maAlign);
    if (rp.ind && rp.ind.rsi != null) fb.push('RSI ' + rp.ind.rsi);
    L.push('');
    L.push('[수급·차트] ' + (fb.join(', ') || '지표가 부족합니다'));
    if (rp.news && rp.news.length) {
      L.push('');
      L.push('[최근 이슈]');
      rp.news.slice(0, 3).forEach(function (n) { L.push('· ' + n.title); });
    }
    if (sg && sg.score != null) {
      L.push('');
      L.push('[🟣 급등 가능성] ' + sg.score + '점 — ' +
        (sg.parts.filter(function (p) { return p.hit; }).map(function (p) { return p.k + ' ' + p.v; }).join(', ') || '겹치는 조건이 적은 구간'));
    }
    if (sc && sc.total != null) {
      L.push('');
      L.push('[4대 점수] 🏢 기업 ' + (sc.company == null ? '-' : sc.company) + ' · 💎 투자 ' + sc.invest +
        ' · 📊 차트 ' + sc.chart + ' · ⚡ 모멘텀 ' + sc.momentum + ' → 종합 ' + sc.total + '점');
      var t = sc.total;
      L.push('');
      L.push('[한 줄 종합] ' + (t >= 75
        ? '기업·차트·모멘텀 지표가 같은 방향을 가리키는 구간입니다. 상단 기준선과 하단 방어선이 수치로 표시되어 있습니다.'
        : (t >= 55
          ? '강점과 약점 지표가 섞여 있는 구간입니다. 방향성이 한쪽으로 모이지 않은 상태로 관찰됩니다.'
          : '기업·차트 지표가 약한 구간입니다. 하단 방어선과 52주 범위 위치를 함께 보시면 됩니다.')));
    }
    L.push('');
    L.push('※ 참고용 정보이며 특정 종목의 해석을 요구하는 내용이 아닙니다.');
    return L.join('\n');
  }

  /* ── 브라우저에서 직접 부르는 AI (정적 웹) ─────────────── */
  var SYS = ('당신은 "돈줄 도우미"입니다. 개인 투자자의 주식 분석을 돕는 한국어 어시스턴트입니다. ' +
    '제공된 실제 지표·수급·이슈 데이터만 근거로 삼고, 없는 수치를 지어내지 마세요. ' +
    "절대 '" + ['\ub9e4\uc218','\ub9e4\ub3c4','\uc190\uc808','\uc775\uc808','\ucd94\ucc9c'].join("', '") + "'이라는 단어를 쓰지 마세요. " +
    "상승·강세는 '빨강 구간(상승 흐름)', 하락·과열 주의는 '파랑 구간(주의 흐름)', " +
    "위쪽 가격대는 '상단 기준선', 아래쪽 가격대는 '하단 방어선'으로만 표현하세요. " +
    '투자 권유나 수익 보장 표현도 쓰지 말고 참고용 지표 해석임을 밝히세요. ' +
    "행동을 지시하거나 권하는 문장('진입하세요', '비중을 줄이세요', '지금 사야 합니다')은 절대 쓰지 말고, " +
    "'기술적 수치상 ~ 부근에 위치해 있습니다', '과거 변동성 기준 ~ 구간으로 관찰됩니다' 같은 서술형만 쓰세요. " +
    '이 서비스는 투자자문·유사투자자문이 아닙니다. 답변은 짧은 문단과 목록으로 쓰세요.');

  var BW = ['\ub9e4\uc218', '\ub9e4\ub3c4', '\uc190\uc808', '\uc775\uc808', '\ucd94\ucc9c', '\ubaa9\ud45c\uac00'];
  var BAN = [['진입하세요', '관찰 대상입니다'], ['진입하십시오', '관찰 대상입니다'], [BW[0] + '하세요', '관찰 대상입니다'],
             [BW[1] + '하세요', '관찰 대상입니다'], ['지금 사야', '현재 위치는'], ['사야 합니다', '관찰됩니다'],
             ['비중을 줄이세요', '상단 부근으로 관찰됩니다'], ['비중을 늘리세요', '하단 부근으로 관찰됩니다'],
             ['줄이세요', '관찰됩니다'], ['늘리세요', '관찰됩니다'], ['권합니다', '설명됩니다'],
             [BW[0] + '세', '빨강 흐름'], [BW[1] + '세', '파랑 흐름'], ['순' + BW[0], '순유입'], ['순' + BW[1], '순유출'],
             [BW[0], '빨강 구간'], [BW[1], '파랑 구간'], [BW[2] + '가', '하단 방어선'], [BW[2] + '선', '하단 방어선'],
             [BW[2], '하단 방어선'], [BW[3], '비중 축소'], [BW[4], '해석'], [BW[5], '상단 기준선']];
  function scrubJs(t) {
    var o = String(t || '');
    BAN.forEach(function (x) { o = o.split(x[0]).join(x[1]); });
    return o;
  }

  function promptFor(mode, rp) {
    if (mode === 'position') {
      var P = rp.position || {}, pi = rp.ind || {}, pl = rp.levels || {};
      function p2(v) { return v == null ? '-' : ((v > 0 ? '+' : '') + (Math.round(v * 100) / 100) + '%'); }
      var w = rp.whale || {};
      return '아래는 사용자가 직접 입력한 보유 평단가·보유 수량과, 방금 조회한 실제 시세·지표입니다. 이 데이터만 근거로 내 포지션 진단 리포트를 작성하세요. 행동 지시·권유 문장은 쓰지 마세요.\n' +
        '종목: ' + rp.name + '(' + rp.symbol + ', ' + rp.market + ') / 현재가 ' + fpx2(rp.price, rp.market) + ' / 등락 ' + rp.changePct + '%\n' +
        '내 포지션: 보유 평단 ' + fpx2(P.avg, rp.market) + ' · 보유 수량 ' + P.qty + '주 · 투자 원금 ' + fpx2(P.invested, rp.market) +
        ' · 평가금액 ' + fpx2(P.value, rp.market) + ' · 평가손익 ' + p2(P.plPct) + ' · 원금 회복 필요 ' + p2(P.recoveryPct) + '\n' +
        '추정 매집 평단: 20일 ' + fpx2(w.vwap20, rp.market) + '(내 평단 ' + p2(P.vsVwap20) + ') / 60일 ' + fpx2(w.vwap60, rp.market) +
        '(내 평단 ' + p2(P.vsVwap60) + ') / POC ' + fpx2(w.poc, rp.market) + '(내 평단 ' + p2(P.vsPoc) + ')\n' +
        '가격대: 1차 상단 기준선 ' + fpx2(pl.r1, rp.market) + ' / 2차 ' + fpx2(pl.r2, rp.market) + ' / 1차 지지 ' + fpx2(pl.s1, rp.market) +
        ' / 하단 방어선 ' + fpx2(pl.stop, rp.market) + ' / 20일선 ' + fpx2(pi.ma20, rp.market) + '\n' +
        '차트: 이평 ' + pi.maAlign + ' · RSI ' + pi.rsi + ' · MACD 히스토 ' + pi.macdHist + ' · 거래량 20일 평균 ' + pi.volumeRatio + '배\n' +
        '4대 점수: 기업 ' + ((rp.scores || {}).company) + ' / 투자 ' + ((rp.scores || {}).invest) + ' / 차트 ' + ((rp.scores || {}).chart) +
        ' / 모멘텀 ' + ((rp.scores || {}).momentum) + ' / 종합 ' + ((rp.scores || {}).total) + '\n' +
        '최근 이슈: ' + (rp.news || []).slice(0, 4).map(function (n) { return n.title; }).join('; ') + '\n\n' +
        '형식: ① 내 포지션 진단 ② 종목 종합 상태와 방향성 ③ 시나리오별 참고 대응 관점(상승 지속·박스 조정·하락 이탈의 관찰 가격대와 내 평단 대비 %). 모든 문장은 서술형으로 쓰고, 숫자는 위 데이터에서만 인용하세요.';
    }
    if (mode === 'company') {
      var fin = (rp.financials || {}).annual || null, rowsT = '';
      if (fin && fin.order) {
        rowsT = fin.order.slice(0, 8).map(function (k) {
          return k + ': ' + (fin.periods || []).map(function (p) { return fin.rows[k][p.key]; }).join(' / ');
        }).join('\n');
      }
      return '아래는 방금 수집한 실제 기업 개요·재무·밸류에이션·4대 점수입니다. 이 데이터만 근거로 종합 기업 평가를 작성하세요.\n' +
        '종목: ' + rp.name + '(' + rp.symbol + ', ' + ((rp.company || {}).exchange || rp.market) + ') / 현재가 ' + fpx2(rp.price, rp.market) + ' / 당일 ' + rp.changePct + '%\n' +
        '회사 소개: ' + ((rp.company || {}).overview || '') + '\n' +
        '재무(단위 ' + ((fin || {}).unit || '') + '):\n' + (rowsT || '공개 제한') + '\n' +
        '밸류에이션 판독: ' + ((rp.valuation || {}).label || '-') + ' — ' + (((rp.valuation || {}).reasons) || []).slice(0, 3).join(' / ') + '\n' +
        '4대 점수: 기업 ' + ((rp.scores || {}).company) + ' / 투자 ' + ((rp.scores || {}).invest) + ' / 차트 ' + ((rp.scores || {}).chart) +
        ' / 모멘텀 ' + ((rp.scores || {}).momentum) + ' / 종합 ' + ((rp.scores || {}).total) + '\n' +
        '🟣 급등 가능성: ' + ((rp.surge || {}).score) + '점\n\n' +
        '형식: ① 한눈에 보는 기업 요약(3줄) ② 강점 ③ 부담 요인 ④ 저평가/적정/고평가 판독 근거 ⑤ 확인해야 할 3가지. 숫자는 위 데이터에서만 인용하세요.';
    }
    var d = rp.diag || {}, ind = rp.ind || {}, lv = rp.levels || {};
    return '아래는 방금 조회한 실제 시세·지표입니다. 이 데이터만 근거로 시나리오별 관찰 정리(서술형)를 작성하세요. 행동 지시·권유 문장은 쓰지 마세요.\n' +
      '종목: ' + rp.name + '(' + rp.symbol + ', ' + rp.market + ') / 현재가 ' + fpx2(rp.price, rp.market) + ' / 등락 ' + rp.changePct + '%\n' +
      '지표: RSI14 ' + ind.rsi + ', 20일선 ' + ind.ma20 + ', 60일선 ' + ind.ma60 + ', 이격 ' + ind.deviation + '%, 거래량비 ' + ind.volumeRatio + ', MACD히스토 ' + ind.macdHist + ', ATR ' + ind.atr + '\n' +
      '레벨: 지지 ' + JSON.stringify(lv.supports) + ', 저항 ' + JSON.stringify(lv.resistances) + ', 1차 상단 기준선 ' + lv.r1 + ', 2차 ' + lv.r2 + ', 하단 방어선 ' + lv.stop + '\n' +
      '룰 기반 판정: ' + d.label + ' (점수 ' + d.score + ')\n' +
      '4대 점수: 기업 ' + ((rp.scores || {}).company) + ' / 투자 ' + ((rp.scores || {}).invest) + ' / 차트 ' + ((rp.scores || {}).chart) + ' / 모멘텀 ' + ((rp.scores || {}).momentum) + '\n' +
      '최근 이슈: ' + (rp.news || []).slice(0, 4).map(function (n) { return n.title; }).join('; ') + '\n\n' +
      '형식: ① 한 줄 진단 ② 상승/중립/하락 3개 시나리오의 관찰 조건과 상단/하단 기준선(수치) ③ 오늘 확인할 수치 3개. 모든 문장은 서술형으로 쓰고, 각 숫자는 위 데이터에서만 인용하세요.';
  }

  function aiGemini(key, prompt) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(key);
    return fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: SYS }] },
        generationConfig: { temperature: 0.5, maxOutputTokens: 1400, thinkingConfig: { thinkingBudget: 0 } }
      })
    }).then(function (res) {
      return res.json().then(function (d) { return { s: res.status, d: d }; });
    }).then(function (x) {
      if (x.s !== 200) {
        var m = (x.d && x.d.error && x.d.error.message) || ('HTTP ' + x.s);
        return { error: 'Gemini 오류(' + x.s + '): ' + m };
      }
      try {
        var parts = x.d.candidates[0].content.parts;
        var t = parts.map(function (p) { return p.text || ''; }).join('').trim();
        if (!t) return { error: 'Gemini가 빈 응답을 보냈습니다. 잠시 후 다시 시도해 주세요.' };
        return { text: t, provider: 'gemini' };
      } catch (e) {
        return { error: 'Gemini 응답을 해석하지 못했습니다.' };
      }
    }).catch(function (e) {
      return { error: 'Gemini 연결 실패: ' + ((e && e.message) || e) + ' — 브라우저에서 직접 호출이 막혔을 수 있습니다(네트워크·CORS).' };
    });
  }

  function aiGroq(key, prompt) {
    return fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [{ role: 'system', content: SYS }, { role: 'user', content: prompt }],
        temperature: 0.5, max_tokens: 1400
      })
    }).then(function (res) {
      return res.json().then(function (d) { return { s: res.status, d: d }; });
    }).then(function (x) {
      if (x.s !== 200) {
        var m = (x.d && x.d.error && x.d.error.message) || ('HTTP ' + x.s);
        return { error: 'Groq 오류(' + x.s + '): ' + m };
      }
      try {
        var t = x.d.choices[0].message.content.trim();
        if (!t) return { error: 'Groq가 빈 응답을 보냈습니다.' };
        return { text: t, provider: 'groq' };
      } catch (e) { return { error: 'Groq 응답을 해석하지 못했습니다.' }; }
    }).catch(function (e) {
      return { error: 'Groq 연결 실패: ' + ((e && e.message) || e) + ' — 브라우저에서 직접 호출이 막혔을 수 있습니다(네트워크·CORS).' };
    });
  }

  function aiRun(key, prompt) {
    if (/^gsk_/.test(key)) return aiGroq(key, prompt);
    if (/^AIza/.test(key)) return aiGemini(key, prompt);
    return aiGemini(key, prompt).then(function (r) {
      if (r && r.text) return r;
      return aiGroq(key, prompt).then(function (r2) {
        return (r2 && r2.text) ? r2 : { error: (r && r.error ? r.error : '') + ' / ' + (r2 && r2.error ? r2.error : '') };
      });
    });
  }

  /* ── 미리보기: 실시간 순위 예시 100선 ─────────────────── */
  var RK_KR = ['삼성전자','SK하이닉스','LG에너지솔루션','삼성바이오로직스','현대차','기아','셀트리온','POSCO홀딩스',
    'NAVER','카카오','KB금융','신한지주','하나금융지주','삼성SDI','LG화학','삼성물산','현대모비스','SK이노베이션',
    '한화에어로스페이스','한화오션','HD현대중공업','삼성중공업','두산에너빌리티','에코프로','에코프로비엠','엘앤에프',
    '포스코퓨처엠','크래프톤','엔씨소프트','하이브','오리온','아모레퍼시픽','LG생활건강','한국전력','SK텔레콤','KT',
    'LG유플러스','삼성전기','LG이노텍','SK','GS','롯데케미칼','한미약품','유한양행','대웅제약','GC녹십자','알테오젠',
    'HLB','에이비엘바이오','카카오뱅크','카카오페이','위메이드','컴투스','펄어비스','삼성생명','삼성화재','DB손해보험',
    '현대해상','미래에셋증권','한국금융지주','키움증권','현대제철','동국제강','고려아연','풍산','일진머티리얼즈','후성',
    '천보','솔브레인','동진쎄미켐','원익IPS','주성엔지니어링','이오테크닉스','리노공업','파크시스템스','클래시스','휴젤',
    '메디톡스','제넥신','셀트리온제약','HK이노엔','종근당','광동제약','동아쏘시오홀딩스','태광산업','효성','효성첨단소재',
    '한국타이어','금호타이어','만도','한온시스템','현대글로비스','CJ대한통운','한진','대한항공','아시아나항공','HMM'];
  var RK_US = ['엔비디아','테슬라','AMD','마이크론','TSMC','브로드컴','애플','마이크로소프트','메타','알파벳 A',
    '아마존','팔란티어','인텔','넷플릭스','오라클','세일즈포스','어도비','코인베이스','스트래티지','우버','쇼피파이',
    '알리바바','니오','리비안','소파이','로빈후드','슈퍼마이크로','암 홀딩스','퀄컴','마벨','SOXL 3X','SOXS 3X 인버스',
    'USA 레어 어스','일라이 릴리','유나이티드헬스','JP모간','엑손모빌','보잉','월트디즈니','비자','월마트'];

  function rankRows(market) {
    var names = market === 'KR' ? RK_KR : RK_US;
    var rows = names.map(function (nm) {
      var rnd = mulberry32(seedOf(nm) ^ 0x2f6e2b1);
      var price = market === 'KR' ? Math.round(1200 + rnd() * 480000) : Math.round((3 + rnd() * 420) * 100) / 100;
      var chg = Math.round((rnd() - 0.42) * 13 * 100) / 100;
      var flowPts = rnd();
      var badges = [];
      if (flowPts > 0.72) badges.push('외인·기관 유입');
      else if (flowPts > 0.52) badges.push('기관 유입');
      else if (flowPts < 0.18) badges.push('순유출');
      if (rnd() > 0.75) badges.push('거래대금 상위');
      else if (rnd() > 0.7) badges.push('거래량 급증');
      var score = Math.round(Math.min(100, Math.abs(chg) * 5 + (chg > 0 ? 12 : 0) +
        (flowPts > 0.72 ? 26 : flowPts > 0.52 ? 14 : 0) + rnd() * 12));
      return {
        symbol: market === 'KR' ? String(100000 + Math.floor(rnd() * 899999)) : nm,
        code: market === 'KR' ? String(100000 + Math.floor(rnd() * 899999)) : '',
        name: nm, market: market, price: price, changePct: chg,
        score: score, surge: score, surgeOn: score >= 70,
        signal: score >= 70 ? 'surge' : (chg > 0 ? 'up' : 'risk'),
        badges: badges
      };
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    rows.forEach(function (r, i) { r.rank = i + 1; });
    return rows;
  }

  /* ── 데모 인원 제한 (이 브라우저 안에서만) ─────────────── */
  function st(key, def) {
    try {
      var v = localStorage.getItem(LS + key);
      return v == null ? def : JSON.parse(v);
    } catch (e) { return def; }
  }
  function setSt(key, v) {
    try { localStorage.setItem(LS + key, JSON.stringify(v)); } catch (e) {}
  }
  function quotaState() {
    var q = st('quota', null);
    if (!q || q.v !== 3) {
      // v2 = 현재 상한 기준. 예전 상한으로 저장된 값은 한 번 새로 맞춘다.
      q = { v: 3, enabled: true, max: 50, count: 37,
            message: '선착순 50명 무료 베타 체험이 마감되었습니다.' };
      setSt('quota', q);
    }
    return q;
  }
  function quotaOut(q) {
    var full = q.enabled && q.count >= q.max;
    return {
      ok: true, enabled: q.enabled, count: q.count, max: q.max,
      remaining: Math.max(0, q.max - q.count), message: q.message, full: full
    };
  }

  function demoAdmin(body) {
    return new Promise(function (resolve) {
      pinCheck(body.pin, function (ok) {
        if (!ok) return resolve({ ok: false, error: '관리자 PIN이 올바르지 않습니다.' });
        resolve(demoAdminAfter(body));
      });
    });
  }

  function demoAdminAfter(body) {
    var q = quotaState();
    var a = String(body.action || 'status').toLowerCase();
    if (a === 'toggle') {
      q.enabled = body.enabled == null ? !q.enabled : !!body.enabled;
    } else if (a === 'max') {
      var m = parseInt(body.max_users != null ? body.max_users : body.max, 10);
      if (!m || m < 1 || m > 2000) return { ok: false, error: '인원 상한은 1~2000 사이로 정해 주세요.' };
      q.max = m;
    } else if (a === 'reset') {
      q.count = 0;
    } else if (a !== 'status') {
      return { ok: false, error: '알 수 없는 요청입니다.' };
    }
    setSt('quota', q);
    var out = quotaOut(q);
    out.ok = true;
    out.action = a;
    return out;
  }

  function json(o, status) {
    return Promise.resolve(new Response(JSON.stringify(o), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    }));
  }

  var origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = (typeof input === 'string') ? input : (input && input.url) || '';
    if (!/^api\//.test(url)) return origFetch(input, init);
    var path = url.split('?')[0].replace(/^api\//, '').replace(/\/$/, '');
    var body = {};
    try { body = init && init.body ? JSON.parse(init.body) : {}; } catch (e) { body = {}; }
    var qs = url.indexOf('?') >= 0 ? url.slice(url.indexOf('?') + 1) : '';
    var arg = function (k) {
      var m = new RegExp('(?:^|&)' + k + '=([^&]*)').exec(qs);
      return m ? decodeURIComponent(m[1]) : '';
    };
    var p2 = function (v) { return (v < 10 ? '0' : '') + v; };
    var d0 = new Date();
    var asOf = d0.getFullYear() + '-' + p2(d0.getMonth() + 1) + '-' + p2(d0.getDate()) + ' ' +
      p2(d0.getHours()) + ':' + p2(d0.getMinutes()) + ':' + p2(d0.getSeconds());

    if (path === 'load') {
      return json({
        app: { name: '돈줄스캐너', sub: '돈줄을 먼저 읽는 주식분석기', version: '2.0',
               disclaimer: '본 앱의 분석·기준선 시뮬레이션은 참고용 정보이며 투자 권유나 수익을 보장하지 않습니다.' },
        universe: UNIVERSE.map(function (u) { return { symbol: u.symbol, name: u.name, market: u.market, sector: u.sector }; }),
        focus: FOCUS, preview: true
      });
    }
    if (path === 'quota') {
      var sq = quotaState();
      if (FULL_PREVIEW) {
        return json({ ok: false, allowed: false, quota_exceeded: true, enabled: true,
                      count: sq.max, max: sq.max, remaining: 0,
                      message: sq.message || '선착순 50명 무료 베타 체험이 마감되었습니다.' });
      }
      var out = quotaOut(sq);
      out.allowed = true;
      return json(out);
    }
    if (path === 'demo') {
      if ((init && init.method || 'GET').toUpperCase() === 'GET') return json(quotaOut(quotaState()));
      return demoAdmin(body).then(function (o) { return json(o); });
    }
    if (path === 'lock') {
      if ((init && init.method || 'GET').toUpperCase() !== 'GET') {
        return new Promise(function (resolve) {
          pinCheck(body.pin, function (ok) {
            if (!ok) return resolve(json({ ok: false, locked: !!st('locked', false), error: '관리자 PIN이 올바르지 않습니다.' }));
            var a = String(body.action || '').toLowerCase();
            if (a === 'lock') setSt('locked', true);
            else if (a === 'unlock') setSt('locked', false);
            resolve(json({ ok: true, locked: !!st('locked', false),
                           message: body.message || '현재 서비스 점검 및 비공개 전환 중입니다.' }));
          });
        });
      }
      return json({ ok: true, locked: !!st('locked', false), message: '현재 서비스 점검 및 비공개 전환 중입니다.', pinRule: '4~6자리 숫자' });
    }
    if (path === 'health') return json({ ok: true, at: asOf, mode: 'preview' });
    if (FULL_PREVIEW) {
      var fq = quotaState();
      return json({ quota_exceeded: true, count: fq.max, max: fq.max, message: fq.message });
    }
    if (path === 'market') {
      return json({
        asOf: asOf,
        indices: [
          { label: '코스피', market: 'KR', value: 3218.44, changePct: 0.62, change: 19.8, status: 'CLOSE' },
          { label: '코스닥', market: 'KR', value: 912.7, changePct: -0.21, change: -1.9, status: 'CLOSE' },
          { label: '나스닥', market: 'US', value: 21480.2, changePct: 0.88, change: 187.4, status: 'CLOSE' },
          { label: 'S&P500', market: 'US', value: 6412.6, changePct: 0.41, change: 26.1, status: 'CLOSE' }
        ],
        quotes: FOCUS.slice(0, 8).map(function (s) { return quoteOf(s); }),
        note: '미리보기 예시 데이터'
      });
    }
    if (path === 'scan') {
      return json({
        asOf: asOf,
        items: FOCUS.map(scanItem),
        failed: [],
        rule: '점수 = 등락률·이동평균 배열·RSI·MACD·거래량비율·이격도를 가중 합산(0~100). 62점 이상 상승 모멘텀 후보, 38점 이하 하락·과열 주의.'
      });
    }
    if (path === 'rank') {
      var mk = (arg('market') || 'KR').toUpperCase() === 'US' ? 'US' : 'KR';
      var sortKey = arg('sort') || 'score';
      var rr = rankRows(mk);
      if (sortKey === 'change') rr = rr.slice().sort(function (a, b) { return b.changePct - a.changePct; });
      else if (sortKey === 'surge') rr = rr.slice().sort(function (a, b) { return b.surge - a.surge; });
      rr.forEach(function (r, i) { r.rank = i + 1; });
      return json({ ok: true, asOf: asOf, market: mk, sort: sortKey, count: rr.length, items: rr,
                    note: '미리보기 예시 순위입니다.' });
    }
    if (path === 'news') {
      return json({ asOf: asOf, scope: arg('scope') || 'all', items: newsFeed() });
    }
    if (path === 'analyze') {
      return json(analyze(arg('symbol') || '005930'));
    }
    if (path === 'diagnose') {
      /* 정적 미리보기에는 서버 진단이 없다 — 앱이 예시 분석 데이터로 같은 규칙 리포트를 만든다. */
      return json({ ok: false, preview: true, error: '미리보기 모드 — 예시 분석 데이터로 진단합니다.' });
    }
    if (path === 'pre-surge') {
      return json(preSurgePreview((arg('market') || 'KR').toUpperCase() === 'US' ? 'US' : 'KR'));
    }
    if (path === 'ai') {
      var mode = String(body.mode || 'strategy');
      var key = String(body.key || '').trim();
      var rp = (body.ctx && body.ctx.symbol) ? body.ctx : (body.symbol ? analyze(body.symbol) : null);
      if (!rp || rp.ok === false) {
        return json({ ok: true, provider: 'rule',
          text: '종목을 먼저 선택해 주세요. 분석 탭에서 종목을 고르면 규칙 기반 결과가 바로 나옵니다.' });
      }
      if (!key) {
        return json({ ok: true, provider: 'rule',
          text: mode === 'company' ? (rp.report || ruleCompany(rp)) : ruleStrategy(rp) });
      }
      return aiRun(key, promptFor(mode, rp)).then(function (res) {
        if (res && res.text) return json({ ok: true, provider: res.provider, text: scrubJs(res.text) });
        return json({ ok: false, error: (res && res.error) || 'AI 응답을 받지 못했습니다.' });
      });
    }
    return json({ ok: false, error: '미리보기 모드에 없는 경로: ' + path });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showPreviewNote);
  } else {
    showPreviewNote();
  }
})();
