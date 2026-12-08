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
      ?full=1  → 선착순 마감 화면(기본 330명)을 미리 보는 스위치
      관리자 PIN 은 window.DONJUL_ADMIN_PIN(기본 "100458") 과 같습니다.

   ※ 실명·연락처는 어디에도 넣지 않습니다.
*/
(function () {
  'use strict';

  var API = (typeof window.DONJUL_API === 'string' ? window.DONJUL_API : '').replace(/\/+$/, '');
  var ADMIN_PIN = String(window.DONJUL_ADMIN_PIN || '100458');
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
    return {
      symbol: sym, name: q.name, market: q.market, sector: q.sector,
      price: round(q.price, 2), changePct: round(ch, 2), rsi: round(r, 1),
      maAlign: maAlign(q.price, m5, m20, m60), deviation: round(dev, 2),
      volumeRatio: round(vr, 2), macdHist: round(mh, 4), score: round(score, 1),
      signal: sig,
      label: sig === 'up' ? '상승 모멘텀 후보' : (sig === 'risk' ? '하락·과열 주의' : '중립·관망'),
      spark: bars.slice(-30).map(function (b) { return b.c; }),
      high52: Math.max.apply(null, bars.map(function (b) { return b.h; }))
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
    return {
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
        { k: 'PER', c: 'per', v: '예시 18.4배', sub: null },
        { k: 'PBR', c: 'pbr', v: '예시 2.1배', sub: null },
        { k: '배당수익률', c: 'dividendYieldRatio', v: '예시 1.2%', sub: null }
      ],
      description: '미리보기 모드의 예시 종목입니다. 실제 백엔드를 연결하면 네이버 금융 공개 데이터의 기업 개요·밸류에이션·수급이 표시됩니다.',
      consensus: null, research: [],
      flow: u.market === 'KR' ? [
        { d: '예시 1일 전', foreign: 142000, organ: 38000, individual: -178000, foreignRate: '52.4%' },
        { d: '예시 2일 전', foreign: 96000, organ: -21000, individual: -74000, foreignRate: '52.3%' }
      ] : null,
      minutes: null,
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
          '1차 상단 기준선 ' + f(r1) + ' / 하단 방어선 ' + f(stop) + ' 기준으로 대응 구간을 잡을 수 있습니다.',
        reasons: [
          '5·20·60일선 배열: ' + it.maAlign,
          'RSI ' + it.rsi + ' — ' + (it.rsi >= 70 ? '과열권, 상승 과열 부담' : (it.rsi <= 30 ? '침체권, 반등 확인 필요' : '중립 구간, 추세 지속 여지')),
          '20일선 이격 ' + (it.deviation > 0 ? '+' : '') + it.deviation + '% — ' + (Math.abs(it.deviation) > 8 ? '단기 과열/침체' : '적정 범위'),
          '거래량 20일 평균의 ' + it.volumeRatio + '배 — ' + (it.volumeRatio >= 1.5 ? '수급 유입' : (it.volumeRatio < 0.7 ? '거래 위축' : '평균 수준')),
          '최근 수급: 외국인 +14.2만주 / 기관 +3.8만주 (예시)'
        ],
        scenarios: [
          { name: '상승', trigger: '종가가 ' + f(r1) + ' 이상 + 거래량 20일 평균 1.3배', plan: '1차 상단 기준선 ' + f(r1) + ', 2차 상단 기준선 ' + f(round(r1 + (r1 - price) * 0.618, 2)) + '. 1차 기준선 도달 시 일부 비중 축소, 나머지는 5일선 이탈까지 관찰.' },
          { name: '중립', trigger: f(s1) + ' ~ ' + f(r1) + ' 박스', plan: '20일선(' + f(last(s.ma20)) + ') 부근 분할 접근, 박스 상단에서 비중 축소.' },
          { name: '하락', trigger: '종가가 ' + f(s1) + ' 이탈', plan: '하단 방어선 ' + f(stop) + '. 이탈 시 비중 축소 후 다음 지지 확인.' }
        ]
      },
      sources: ['미리보기 예시 데이터', '실제 백엔드 연결 시 네이버 금융 공개 데이터']
    };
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
    if (!q || q.v !== 2) {
      // v2 = 330명 기준. 예전(100명)에 저장된 값은 한 번 새로 맞춘다.
      q = { v: 2, enabled: true, max: 330, count: 198,
            message: '선착순 330명 무료 베타 체험이 마감되었습니다.' };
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

  function pinOk(pin) { return String(pin || '').trim() === ADMIN_PIN; }

  function demoAdmin(body) {
    if (!pinOk(body.pin)) {
      return { ok: false, error: '관리자 PIN이 올바르지 않습니다.' };
    }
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
        app: { name: '돈줄스캐너', sub: '돈줄을 먼저 읽는 주식분석기', version: '1.1',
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
                      message: sq.message || '선착순 330명 무료 베타 체험이 마감되었습니다.' });
      }
      var out = quotaOut(sq);
      out.allowed = true;
      return json(out);
    }
    if (path === 'demo') {
      if ((init && init.method || 'GET').toUpperCase() === 'GET') return json(quotaOut(quotaState()));
      return json(demoAdmin(body));
    }
    if (path === 'lock') {
      if ((init && init.method || 'GET').toUpperCase() !== 'GET') {
        if (!pinOk(body.pin)) return json({ ok: false, locked: !!st('locked', false), error: '관리자 PIN이 올바르지 않습니다.' });
        var a = String(body.action || '').toLowerCase();
        if (a === 'lock') setSt('locked', true);
        else if (a === 'unlock') setSt('locked', false);
        return json({ ok: true, locked: !!st('locked', false),
                      message: body.message || '현재 서비스 점검 및 비공개 전환 중입니다.' });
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
    if (path === 'news') {
      return json({ asOf: asOf, scope: arg('scope') || 'all', items: newsFeed() });
    }
    if (path === 'analyze') {
      return json(analyze(arg('symbol') || '005930'));
    }
    if (path === 'ai') {
      var rp = body.symbol ? analyze(body.symbol) : null;
      if (!rp || !rp.ok) {
        return json({ ok: true, provider: '미리보기', text: '미리보기 모드입니다. 분석 탭에서 예시 종목(삼성전자·NVDA·SOXL 등)을 먼저 선택해 주세요.' });
      }
      var d = rp.diag, lv = rp.levels, ind = rp.ind;
      var txt = '【미리보기 예시 답변】\n\n' +
        '① 한 줄 진단 — ' + rp.name + ' — 현재 ' + d.label + '(점수 ' + d.score + '점)입니다. ' +
        'RSI ' + ind.rsi + ', 20일선 이격 ' + ind.deviation + '%, 거래량 ' + ind.volumeRatio + '배.\n\n' +
        '② 시나리오\n' + d.scenarios.map(function (x) {
          return '· ' + x.name + ': ' + x.trigger + ' → ' + x.plan;
        }).join('\n') + '\n\n' +
        '③ 오늘 확인할 것\n· 1차 상단 기준선 ' + fmtPx(lv.r1, rp.market) + ' 부근 거래량\n· 20일선 이탈 여부\n· 외국인·기관 순유입 지속 여부\n\n' +
        '실제 AI(Gemini·Groq) 전략과 실시간 수치는 백엔드를 연결하면 켜집니다.';
      return json({ ok: true, provider: '미리보기', text: txt });
    }
    return json({ ok: false, error: '미리보기 모드에 없는 경로: ' + path });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showPreviewNote);
  } else {
    showPreviewNote();
  }
})();
