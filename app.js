/* 돈줄스캐너 (DonjulScanner) — 프론트엔드
   외부 CDN 없음. 차트는 자체 SVG로 그립니다. */

(function () {
  'use strict';

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  var BOOT = window.initialData || {};
  var DISCLAIMER = (BOOT.app && BOOT.app.disclaimer) ||
    '본 앱의 분석·기준선 시뮬레이션은 참고용 정보이며 투자 권유나 수익을 보장하지 않습니다.';
  var LEGAL = (BOOT.app && BOOT.app.legal) ||
    ('본 서비스는 0원 무료 데이터·차트 시각화 참고 도구이며, 자본시장법상 투자자문업·유사투자자문업에 해당하지 않습니다. ' +
     '표시되는 빨강/보라/파랑 신호와 기준선은 과거 데이터 기반 단순 기술적 수치일 뿐 특정 종목의 거래를 권유·지시하지 않으며, ' +
     '모든 판단과 책임은 이용자 본인에게 있습니다.');

  /* 법적 고지 — 분석·전략·도우미 화면에 고정 표시 */
  function legalLine() {
    return '<div class="legal-line">⚖️ ' + esc(LEGAL) + '</div>';
  }
  (function mountLegal() {
    function openL() { var m = $('#legalModal'); if (m) m.hidden = false; }
    function closeL() { var m = $('#legalModal'); if (m) m.hidden = true; }
    function init() {
      var b;
      if ((b = $('#btnLegal'))) b.addEventListener('click', openL);
      if ((b = $('#legalClose'))) b.addEventListener('click', closeL);
      if ((b = $('#legalModal'))) b.addEventListener('click', function (e) { if (e.target.id === 'legalModal') closeL(); });
      document.addEventListener('click', function (e) {
        var t = e.target.closest('[data-legal]');
        if (t) { e.preventDefault(); openL(); }
      });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  })();

  var S = {
    view: 'scan',
    universe: (BOOT.universe || []).slice(),
    focus: BOOT.focus || [],
    symbol: localStorage.getItem('cs.symbol') || '005930',
    report: null,
    scan: null,
    rank: null,
    rankSort: 'score',
    rankPage: 0,
    autoRefresh: localStorage.getItem('cs.auto') !== '0',
    market: null,
    news: null,
    newsFilter: 'all',
    mktFilter: localStorage.getItem('cs.mkt') || 'all',
    mktAuto: localStorage.getItem('cs.mktAuto') !== '0',
    range: Number(localStorage.getItem('cs.range')) || 66,
    showBB: localStorage.getItem('cs.showBB') === '1',
    showMA: localStorage.getItem('cs.showMA') !== '0',
    provider: localStorage.getItem('cs.provider') || 'gemini',
    watch: [],          // ⭐ 내 관심종목 — 이 브라우저에만 저장 (donjul.watchlist)
    recent: [],         // 최근 본·검색 종목 — 이 브라우저에만 저장 (donjul.recent)
    watchLive: {},      // 관심종목의 직전 순위 자료(가격·점수·신호)
    watchAt: 0,
    watchOnly: false,   // ⭐ 내 관심 필터 켜짐
    psMarket: 'auto',   // ⚡ 급등 레이더 시장(auto|KR|US)
    ps: null,
    psAt: 0,
    psOpen: {},         // 펼친 기술적 대응치(갱신돼도 펼침 유지가)
    loading: 0,
    chat: [],
    aiText: '',
    aiState: 'idle',
    aiErr: ''
  };

  /* ───────────── utils ───────────── */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function dirCls(v) { return v == null ? 'flat' : (v > 0 ? 'up' : (v < 0 ? 'down' : 'flat')); }

  /* ───────────── ⭐ 내 관심종목 · 최근 본 종목 (접속자 브라우저별 저장) ─────────────
     계정·서버 없이 localStorage 에만 저장한다. 그래서 로그인하지 않아도 접속자마다
     자기 관심종목과 최근 본 종목이 따로 유지되고, 서로 섞이지 않는다.
       donjul.watchlist : [{symbol, market(KR|US), name, price, changePct, score, signal, surgeOn, at}]
       donjul.recent    : 최근 본·검색한 종목 최대 10개 (같은 형식) */
  var WK_KEY = 'donjul.watchlist';
  var RC_KEY = 'donjul.recent';
  var WATCH_MAX = 100;
  var RECENT_MAX = 10;

  function lsList(key) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function lsSave(key, arr) {
    try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {}
  }
  function stockEntry(x) {
    if (!x || !x.symbol) return null;
    function num(v) { return (v == null || v === '' || isNaN(v)) ? null : Number(v); }
    return {
      symbol: String(x.symbol),
      market: x.market === 'US' ? 'US' : 'KR',
      name: String(x.name || x.symbol),
      price: num(x.price),
      changePct: num(x.changePct),
      score: num(x.score),
      signal: x.signal ? String(x.signal) : '',
      surgeOn: !!x.surgeOn,
      at: Number(x.at) || 0
    };
  }
  function watchIndex(sym) {
    for (var i = 0; i < S.watch.length; i++) { if (S.watch[i].symbol === sym) return i; }
    return -1;
  }
  function isWatched(sym) { return watchIndex(sym) >= 0; }
  function loadWatch() { S.watch = lsList(WK_KEY).map(stockEntry).filter(Boolean).slice(0, WATCH_MAX); }
  function loadRecent() { S.recent = lsList(RC_KEY).map(stockEntry).filter(Boolean).slice(0, RECENT_MAX); }
  function saveWatch() { lsSave(WK_KEY, S.watch); renderWatchChip(); renderDgChips(); }
  function saveRecent() { lsSave(RC_KEY, S.recent); renderRecentChips(); renderDgChips(); }

  function starGlyph(on) { return on ? '★' : '☆'; }
  function starBtnHTML(sym, cls) {
    var on = isWatched(sym);
    var lab = '내 관심종목 ' + (on ? '빼기' : '담기');
    return '<button type="button" class="' + (cls || 'star-btn') + (on ? ' on' : '') + '" data-star="' + esc(sym) + '"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + lab + '" title="' + lab + '">' + starGlyph(on) + '</button>';
  }
  /* 화면에 그려진 ☆/★ 를 다시 그리지 않고 상태만 맞춘다 */
  function syncStars() {
    $$('[data-star]').forEach(function (b) {
      var on = isWatched(b.dataset.star);
      b.textContent = starGlyph(on);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var lab = '내 관심종목 ' + (on ? '빼기' : '담기');
      b.setAttribute('aria-label', lab);
      b.setAttribute('title', lab);
    });
  }

  function toggleWatch(item) {
    var it = stockEntry(item);
    if (!it) return false;
    var i = watchIndex(it.symbol);
    var on;
    if (i >= 0) { S.watch.splice(i, 1); on = false; }
    else {
      if (S.watch.length >= WATCH_MAX) {
        toast('관심종목은 최대 ' + WATCH_MAX + '개까지 담을 수 있습니다.');
        return false;
      }
      it.at = Date.now();
      S.watch.unshift(it);
      on = true;
    }
    saveWatch();
    syncStars();
    if (S.watchOnly) renderRank();
    toast(it.name + ' · ⭐ 내 관심에 ' + (on ? '담았습니다' : '서 뺐습니다'));
    return on;
  }

  /* 관심종목의 마지막 확인 값(가격·점수·신호)을 조용히 갱신한다 */
  function touchWatch(item) {
    var i = watchIndex(item && item.symbol);
    if (i < 0) return;
    var w = S.watch[i], now = stockEntry(item), changed = false;
    if (!now) return;
    ['price', 'changePct', 'score', 'signal', 'surgeOn'].forEach(function (k) {
      if (now[k] !== null && now[k] !== '' && now[k] !== w[k]) { w[k] = now[k]; changed = true; }
    });
    if (changed || !w.at) { w.at = Date.now(); lsSave(WK_KEY, S.watch); }
  }

  function pushRecent(item) {
    var it = stockEntry(item);
    if (!it) return;
    it.at = Date.now();
    S.recent = [it].concat(S.recent.filter(function (x) { return x.symbol !== it.symbol; })).slice(0, RECENT_MAX);
    saveRecent();
  }

  function renderWatchChip() {
    var b = $('#watchOnly');
    if (!b) return;
    b.textContent = '⭐ 내 관심 (' + S.watch.length + ')';
    b.classList.toggle('on', !!S.watchOnly);
    b.setAttribute('aria-pressed', S.watchOnly ? 'true' : 'false');
    var h = $('#watchHint');
    if (h) h.hidden = !!S.watchOnly;
  }

  function renderRecentChips() {
    var row = $('#recentRow'), box = $('#recentChips');
    if (!row || !box) return;
    if (!S.recent.length) { row.hidden = true; box.innerHTML = ''; return; }
    row.hidden = false;
    box.innerHTML = S.recent.map(function (x) {
      return '<button type="button" class="chip chip-btn recent-chip" data-rc="' + esc(x.symbol) + '" title="' + esc(x.name) + '">' +
        (x.market === 'US' ? '🇺🇸 ' : '🇰🇷 ') + esc(x.name) + '</button>';
    }).join('');
    $$('[data-rc]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        S.symbol = b.dataset.rc;
        $('#suggest').hidden = true;
        if (S.view !== 'chart') showView('chart');
        loadReport(S.symbol);
      });
    });
  }

  function bindWatchTools() {
    var b = $('#watchOnly');
    if (b) b.addEventListener('click', function () {
      S.watchOnly = !S.watchOnly;
      renderWatchChip();
      S.rankPage = 0;
      if (S.watchOnly) {
        refreshWatchLive().then(function () { renderRank(); });
        toast('⭐ 내 관심 ' + S.watch.length + '종목만 모아 봅니다' + (S.watch.length ? ' · 15초 자동 갱신' : ''));
      }
      renderRank();
    });
    var c = $('#recentClear');
    if (c) c.addEventListener('click', function () {
      S.recent = [];
      saveRecent();
      toast('최근 본 종목을 지웠습니다.');
    });
  }

  /* 관심종목의 실시간 값 — 관심종목이 속한 시장의 순위를 받아 채운다 */
  function refreshWatchLive() {
    if (!S.watch.length) { S.watchLive = {}; S.watchAt = Date.now(); return Promise.resolve(0); }
    var byMarket = {};
    S.watch.forEach(function (w) { byMarket[w.market] = 1; });
    var jobs = Object.keys(byMarket).map(function (m) {
      return getJSON('api/rank?market=' + encodeURIComponent(m) + '&sort=score')
        .then(function (d) { return (d && d.items) || []; })
        .catch(function () { return []; });
    });
    return Promise.all(jobs).then(function (groups) {
      var live = {}, got = 0;
      groups.forEach(function (items) {
        items.forEach(function (it) { if (it && it.symbol) { live[it.symbol] = it; got++; } });
      });
      S.watchLive = live;
      S.watchAt = Date.now();
      S.watch.forEach(function (w) { if (live[w.symbol]) touchWatch(live[w.symbol]); });
      return got;
    });
  }

  /* 관심종목 행 — 실시간 순위값이 있으면 그것을, 없으면 마지막 확인 값을 쓴다 */
  function watchRowData() {
    var rows = S.watch.map(function (w) {
      var lv = S.watchLive[w.symbol] || null;
      function pick(k) { return (lv && lv[k] != null) ? lv[k] : w[k]; }
      return {
        symbol: w.symbol, market: w.market,
        name: (lv && lv.name) || w.name,
        price: pick('price'), changePct: pick('changePct'), score: pick('score'),
        signal: (lv && lv.signal) || w.signal,
        surgeOn: lv ? !!lv.surgeOn : !!w.surgeOn,
        live: !!lv, at: w.at
      };
    });
    var key = S.rankSort;
    rows.sort(function (a, b) {
      if (key === 'change') return (b.changePct || 0) - (a.changePct || 0);
      if (key === 'surge') return (b.surgeOn ? 1 : 0) - (a.surgeOn ? 1 : 0) || ((b.score == null ? -1 : b.score) - (a.score == null ? -1 : a.score));
      return (b.score == null ? -1 : b.score) - (a.score == null ? -1 : a.score);
    });
    return rows;
  }
  /* ── 한국/미국 장 시간 자동 전환 (KST 기준) ────────────── */
  function kstNow() {
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Seoul', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(new Date());
      var o = {};
      parts.forEach(function (p) { o[p.type] = p.value; });
      var h = Number(o.hour) % 24, m = Number(o.minute);
      var wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      return { h: h, m: m, wd: wdMap[o.weekday], min: h * 60 + m };
    } catch (e) {
      var d = new Date();
      return { h: d.getHours(), m: d.getMinutes(), wd: d.getDay(), min: d.getHours() * 60 + d.getMinutes() };
    }
  }
  function krSession() {
    var n = kstNow();
    if (n.wd < 1 || n.wd > 5) return '장 마감';
    if (n.min >= 480 && n.min < 530) return '프리마켓';       // 08:00~08:50
    if (n.min >= 540 && n.min < 930) return '정규장';         // 09:00~15:30
    if (n.min >= 930 && n.min < 1200) return '애프터장';      // 15:30~20:00 (NXT 대체거래소 포함)
    return '장 마감';
  }
  /* KST 기준 미국 시장 (서머타임은 1시간 앞당겨짐 — 대략값) */
  function usSession() {
    var n = kstNow();
    if (n.wd === 6) return '장 마감';
    if (n.wd === 0) return n.min < 420 ? '장 마감' : '장 마감';
    if (n.min >= 1350 || n.min < 300) return '정규장';        // 22:30~05:00
    if (n.min >= 1020 && n.min < 1350) return '프리장';        // 17:00~22:30
    if (n.min >= 300 && n.min < 420) return '애프터';          // 05:00~07:00
    return '장 마감';
  }
  function autoMarket() { return krSession() !== '장 마감' ? 'KR' : 'US'; }
  function marketLabel(m) { return m === 'KR' ? '🇰🇷 한국장' : '🇺🇸 미국장'; }

  function mktOk(m) { return S.mktFilter === 'all' || !m || m === S.mktFilter; }
  function surgeBadge(it) {
    if (it == null) return '';
    if (it.surgeOn) return '<span class="badge-surge">🟣 급등 ' + numTx(it.surge, 0) + '</span>';
    if (it.surge >= 40) return '<span class="chip surge" style="font-size:9px;padding:1px 4px">급등 ' + numTx(it.surge, 0) + '</span>';
    return '';
  }
  function syncSegs() {
    $$('.mkt-seg').forEach(function (seg) {
      $$('button', seg).forEach(function (b) { b.classList.toggle('on', b.dataset.mkt === S.mktFilter); });
    });
  }
  function syncAutoBtn() {
    var b = $('#msAuto');
    if (!b) return;
    b.textContent = S.mktAuto ? '🕒 자동 전환 켜짐' : '🕒 자동 전환 꺼짐';
    b.classList.toggle('on', !!S.mktAuto);
    var note = $('#msNote');
    if (note) note.dataset.auto = S.mktAuto ? '1' : '0';
  }
  function applyAutoMarket(force) {
    if (!S.mktAuto) return false;
    var want = autoMarket();
    S.mktFilter = want;
    localStorage.setItem('cs.mkt', want);
    syncSegs();
    syncAutoBtn();
    return true;
  }
  function startMarketClock() {
    if (S.mktAuto) applyAutoMarket(true);
    setInterval(function () {
      if (!S.mktAuto) return;
      if (autoMarket() !== S.mktFilter) {
        applyAutoMarket(true);
        if (S.scan) renderScan(S.scan);
        S.rankPage = 0;
        loadRank();
        if (S.news && S.view === 'news') renderNews();
        buildQuick();
        toast(marketLabel(S.mktFilter) + ' 시간으로 자동 전환했습니다.');
      }
      renderTickers(S.market);
    }, 60000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && S.mktAuto) applyAutoMarket(true);
    });
  }

  function bindSegs() {
    $$('.mkt-seg').forEach(function (seg) {
      seg.addEventListener('click', function (e) {
        var b = e.target.closest('[data-mkt]');
        if (!b) return;
        S.mktFilter = b.dataset.mkt;
        S.mktAuto = false;
        localStorage.setItem('cs.mktAuto', '0');
        localStorage.setItem('cs.mkt', S.mktFilter);
        syncAutoBtn();
        syncSegs();
        if (S.scan) renderScan(S.scan);
        S.rankPage = 0;
        loadRank();
        if (S.news) renderNews();
        buildQuick();
        if (S.universe.length) renderSuggest($('#searchInput').value || '');
      });
    });
    syncSegs();
  }
  function pctTx(v) { if (v == null || isNaN(v)) return '–'; return (v > 0 ? '+' : '') + Number(v).toFixed(2) + '%'; }
  function priceTx(v, market) {
    if (v == null || isNaN(v)) return '–';
    if (market === 'US') {
      return '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    var abs = Math.abs(v);
    var opt = abs < 10 ? { maximumFractionDigits: 2 } : { maximumFractionDigits: 0 };
    return Number(v).toLocaleString('ko-KR', opt) + '원';
  }
  function numTx(v, d) { if (v == null || isNaN(v)) return '–'; return Number(v).toFixed(d == null ? 2 : d); }
  function volTx(v) {
    if (v == null) return '–';
    if (v >= 1e8) return (v / 1e8).toFixed(2) + '억';
    if (v >= 1e4) return (v / 1e4).toFixed(1) + '만';
    return String(Math.round(v));
  }
  function timeTx(iso) {
    if (!iso) return '–';
    return String(iso).replace('T', ' ').slice(0, 16);
  }
  /* ───────────── 기기 ID · 선착순 베타 ───────────── */
  /* 이 브라우저를 가리킬 고유 ID. localStorage 가 다른 기기와 공유되는 경우에도
     기기별로 달라지도록 브라우저 특성 해시를 앞에 붙인다(값은 되돌릴 수 없는 짧은 해시). */
  var DEVICE = (function () {
    var KEY = 'djs.device';
    var rnd = '';
    try { rnd = localStorage.getItem(KEY) || ''; } catch (e) { rnd = ''; }
    if (!/^dv_[a-z0-9]{6,}$/.test(rnd)) {
      rnd = 'dv_' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 8);
      try { localStorage.setItem(KEY, rnd); } catch (e) {}
    }
    function fp() {
      var n = navigator || {};
      var parts = [n.userAgent || '', n.language || '', n.platform || '',
                   (screen && screen.width) || 0, (screen && screen.height) || 0,
                   (new Date().getTimezoneOffset())];
      var s = parts.join('|'), h = 5381;
      for (var i = 0; i < s.length; i++) { h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; }
      return h.toString(36);
    }
    return 'df_' + fp() + '_' + rnd.replace(/^dv_/, '');
  })();

  /* ───────────── 화면 보호 (복사 방지 · 이탈 블러 · 기기 워터마크) ───────────── */
  (function guard() {
    function inField(t) {
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    }
    document.addEventListener('contextmenu', function (e) {
      if (!inField(e.target)) e.preventDefault();
    });
    function allowedNode(n) {
      var el = n && (n.nodeType === 1 ? n : n.parentNode);
      return !!(el && el.closest && el.closest('#inviteUrlBox, .legal-body, .legal-lead'));
    }
    document.addEventListener('copy', function (e) {
      var sel = window.getSelection && window.getSelection();
      if (inField(document.activeElement) || (sel && sel.rangeCount && allowedNode(sel.anchorNode))) return;
      e.preventDefault();
    });
    document.addEventListener('dragstart', function (e) {
      if (!inField(e.target)) e.preventDefault();
    });

    var veilEl = null;
    function veil(on) {
      document.body.classList.toggle('is-away', on);
      if (!veilEl) {
        veilEl = document.createElement('div');
        veilEl.id = 'awayVeil';
        veilEl.className = 'away-veil';
        veilEl.innerHTML = '<div class="away-in"><span>👀</span>화면을 가렸습니다 · 돌아오면 바로 보입니다</div>';
        veilEl.hidden = true;
        document.body.appendChild(veilEl);
      }
      veilEl.hidden = !on;
    }
    document.addEventListener('visibilitychange', function () { veil(!!document.hidden); });
    window.addEventListener('blur', function () {
      setTimeout(function () { if (!document.hasFocus()) veil(true); }, 160);
    });
    window.addEventListener('focus', function () { veil(false); });

    try {
      var code = String(DEVICE || '').replace(/^df_[a-z0-9]+_/, '').slice(-6).toUpperCase() || 'LOCAL';
      var wm = document.createElement('div');
      wm.className = 'wm-layer';
      wm.setAttribute('aria-hidden', 'true');
      var txt = '돈줄스캐너 BETA · ' + code;
      var cells = [];
      for (var i = 0; i < 36; i++) cells.push('<span>' + txt + '</span>');
      wm.innerHTML = cells.join('');
      document.body.appendChild(wm);
    } catch (e) {}
  })();

  function withDev(url) {
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'd=' + encodeURIComponent(DEVICE);
  }

  /* 2026-12-27 — 입구(#djsPin)에서 관리자 코드를 1회 넣을 때 PIN 으로 받아 둔 X-Desk-Token(2시간).
     새로고침 뒤 PIN 재입력 없이 모의투자·8대 교차분석 API 를 그대로 쓸 수 있다. */
  function storedDeskTok() {
    try {
      var j = JSON.parse(sessionStorage.getItem('djs.desk.tok.v1') || 'null');
      if (j && j.token && Number(j.exp) - 60 > Date.now() / 1000) return { token: String(j.token), exp: Number(j.exp) };
    } catch (e) {}
    return null;
  }

  function quotaHit(d) {
    if (d && d.quota_exceeded) { QuotaUI.show(d); return true; }
    return false;
  }

  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function busy(on) {
    S.loading += on ? 1 : -1;
    if (S.loading < 0) S.loading = 0;
    var bar = $('#loadingBar');
    bar.hidden = S.loading === 0;
    bar.style.width = S.loading ? '70%' : '0';
    if (!S.loading) { bar.style.width = '100%'; setTimeout(function () { bar.hidden = true; bar.style.width = '0'; }, 260); }
  }
  function getJSON(url) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 12000);
    return fetch(withDev(url), { headers: { 'Accept': 'application/json', 'Cache-Control': 'no-store' }, signal: ctl.signal }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      quotaHit(d);
      return d;
    }).finally(function () { clearTimeout(timer); });
  }
  function postJSON(url, body) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 15000);
    return fetch(withDev(url), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}), signal: ctl.signal
    }).then(function (r) { return r.json(); }).then(function (d) {
      quotaHit(d);
      return d;
    }).finally(function () { clearTimeout(timer); });
  }

  /* ───────────── admin kill switch (원격 잠금) ───────────── */
  var LockUI = (function () {
    var on = !!BOOT.locked;
    var mounted = false;

    function digits(el) {
      return String((el && el.value) || '').replace(/\D/g, '').slice(0, 6);
    }
    function note(el, text, kind) {
      if (!el) return;
      el.textContent = text || '';
      el.hidden = !text;
      el.className = 'form-note' + (kind ? ' ' + kind : '');
    }
    function statusChip(text, kind) {
      var el = $('#adminState');
      if (!el) return;
      el.textContent = text;
      el.className = 'chip on-state' + (kind ? ' ' + kind : '');
    }

    function show(message) {
      on = true;
      document.body.classList.add('is-locked');
      var m = $('#lockMsg');
      if (m) m.textContent = message || '현재 서비스 점검 및 비공개 전환 중입니다.';
      var scr = $('#lockScreen');
      if (scr) scr.hidden = false;
      closeAdmin();
      var um = $('#unlockModal');
      if (um) um.hidden = true;
    }

    function hide() {
      on = false;
      document.body.classList.remove('is-locked');
      var scr = $('#lockScreen');
      if (scr) scr.hidden = true;
      var um = $('#unlockModal');
      if (um) um.hidden = true;
    }

    function openUnlock() {
      var m = $('#unlockModal');
      if (!m) return;
      $('#unlockPin').value = '';
      note($('#unlockErr'), '');
      m.hidden = false;
      setTimeout(function () { $('#unlockPin').focus(); }, 60);
    }
    function closeUnlock() {
      var m = $('#unlockModal');
      if (m) m.hidden = true;
      note($('#unlockErr'), '');
    }

    function doUnlock() {
      var pin = digits($('#unlockPin'));
      if (pin.length < 4) return note($('#unlockErr'), '관리자 PIN을 입력해 주세요.', 'bad');
      var btn = $('#unlockGo');
      btn.disabled = true;
      btn.textContent = '확인 중…';
      postJSON('api/lock', { action: 'unlock', pin: pin }).then(function (d) {
        btn.disabled = false;
        btn.textContent = '잠금 해제';
        if (!d || !d.ok) return note($('#unlockErr'), (d && d.error) || 'PIN이 올바르지 않습니다.', 'bad');
        hide();
        toast('잠금을 해제했습니다. 최신 데이터로 불러옵니다.');
        setTimeout(function () { location.reload(); }, 260);
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = '잠금 해제';
        note($('#unlockErr'), '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', 'bad');
      });
    }

    function openAdmin() {
      var m = $('#adminModal');
      if (!m) return;
      $('#adminPin').value = '';
      $('#adminNewPin').value = '';
      $('#adminNewPin2').value = '';
      note($('#adminOut'), '');
      statusChip('확인 중', '');
      m.hidden = false;
      getJSON('api/lock').then(function (d) {
        if (d && d.locked) statusChip('잠김', 'bad');
        else statusChip('잠금 해제됨', 'ok');
        if (d && d.message) $('#adminMsg').value = d.message;
      }).catch(function () { statusChip('상태 확인 실패', ''); });
      getJSON('api/demo').then(function (d) {
        if (d) QuotaUI.syncDemo(d);
      }).catch(function () {});
      setTimeout(function () { $('#adminPin').focus(); }, 60);
    }
    function closeAdmin() {
      var m = $('#adminModal');
      if (m) m.hidden = true;
    }

    function adminCall(action, extra, btn, busyTx, url) {
      var pin = digits($('#adminPin'));
      if (pin.length < 4) { note($('#demoOut'), '관리자 PIN을 입력해 주세요.', 'bad'); note($('#adminOut'), '관리자 PIN을 입력해 주세요.', 'bad'); return Promise.resolve(null); }
      var body = { action: action, pin: pin };
      Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
      var old = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; if (busyTx) btn.textContent = busyTx; }
      return postJSON(url || 'api/lock', body).then(function (d) {
        if (btn) { btn.disabled = false; btn.textContent = old; }
        return d;
      }).catch(function () {
        if (btn) { btn.disabled = false; btn.textContent = old; }
        note($('#adminOut'), '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', 'bad');
        return null;
      });
    }

    function doLock() {
      var msg = ($('#adminMsg').value || '').trim();
      adminCall('lock', { message: msg }, $('#adminLock'), '잠그는 중…').then(function (d) {
        if (!d) return;
        if (!d.ok) return note($('#adminOut'), d.error || '잠그지 못했습니다.', 'bad');
        show(d.message || msg);
        toast('앱 전체를 잠갔습니다. 해제는 관리자 PIN으로만 가능합니다.');
      });
    }

    function doSaveMsg() {
      var msg = ($('#adminMsg').value || '').trim();
      if (!msg) return note($('#adminOut'), '안내 문구를 입력해 주세요.', 'bad');
      adminCall('message', { message: msg }, $('#adminSaveMsg'), '저장 중…').then(function (d) {
        if (!d) return;
        if (!d.ok) return note($('#adminOut'), d.error || '저장하지 못했습니다.', 'bad');
        note($('#adminOut'), '잠금 화면 안내 문구를 저장했습니다.', 'good');
        var m = $('#lockMsg');
        if (m) m.textContent = d.message || msg;
      });
    }

    function doChangePin() {
      var a = digits($('#adminNewPin'));
      var b = digits($('#adminNewPin2'));
      if (!/^\d{4,6}$/.test(a)) return note($('#adminOut'), '새 PIN은 4~6자리 숫자로 정해 주세요.', 'bad');
      if (a !== b) return note($('#adminOut'), '새 PIN이 서로 다릅니다. 다시 확인해 주세요.', 'bad');
      adminCall('pin', { new_pin: a }, $('#adminChangePin'), '변경 중…').then(function (d) {
        if (!d) return;
        if (!d.ok) return note($('#adminOut'), d.error || 'PIN을 바꾸지 못했습니다.', 'bad');
        $('#adminNewPin').value = '';
        $('#adminNewPin2').value = '';
        $('#adminPin').value = '';
        note($('#adminOut'), '관리자 PIN을 바꿨습니다. 새 PIN을 꼭 기억해 두세요.', 'good');
      });
    }

    /* 열려 있는 화면이 잠금/해제로 바뀌었는지 다시 본다 */
    function recheck() {
      getJSON('api/lock').then(function (d) {
        if (!d) return;
        if (d.locked && !on) show(d.message);
        else if (!d.locked && on) location.reload();
        else if (d.locked && on) {
          var m = $('#lockMsg');
          if (m && d.message) m.textContent = d.message;
        }
      }).catch(function () {});
    }

    function mount() {
      if (mounted) return;
      mounted = true;
      var b;
      if ((b = $('#btnLock'))) b.addEventListener('click', openAdmin);
      if ((b = $('#lockAdminBtn'))) b.addEventListener('click', openUnlock);
      if ((b = $('#unlockClose'))) b.addEventListener('click', closeUnlock);
      if ((b = $('#unlockGo'))) b.addEventListener('click', doUnlock);
      if ((b = $('#unlockModal'))) b.addEventListener('click', function (e) { if (e.target.id === 'unlockModal') closeUnlock(); });
      if ((b = $('#unlockPin'))) b.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); doUnlock(); }
      });

      if ((b = $('#adminClose'))) b.addEventListener('click', closeAdmin);
      if ((b = $('#adminModal'))) b.addEventListener('click', function (e) { if (e.target.id === 'adminModal') closeAdmin(); });
      if ((b = $('#adminLock'))) b.addEventListener('click', doLock);
      if ((b = $('#adminSaveMsg'))) b.addEventListener('click', doSaveMsg);
      if ((b = $('#adminChangePin'))) b.addEventListener('click', doChangePin);
      if ((b = $('#adminPin'))) b.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); doLock(); }
      });
    }

    return { mount: mount, show: show, hide: hide, recheck: recheck, openAdmin: openAdmin,
             adminCall: adminCall,
             noteOut: function (t, k) { note($('#adminOut'), t, k); },
             isLocked: function () { return on; } };
  })();

  /* ───────────── 선착순 무료 베타 (인원 제한) ───────────── */
  var QuotaUI = (function () {
    var closed = false;
    var mounted = false;
    var state = null;

    function note(text, kind) {
      var el = $('#demoOut');
      if (!el) return;
      el.textContent = text || '';
      el.hidden = !text;
      el.className = 'form-note' + (kind ? ' ' + kind : '');
    }

    function show(d) {
      if (closed) return;
      closed = true;
      var n = (d && d.count != null) ? d.count : null;
      var m = (d && d.max != null) ? d.max : 50;
      var cEl = $('#quotaCount'), mEl = $('#quotaMax'), fEl = $('#quotaFill'),
          msgEl = $('#quotaMsg'), tEl = $('#quotaTitle');
      if (cEl) cEl.textContent = (n == null ? m : n);
      if (mEl) mEl.textContent = '/ ' + m + '명 참여';
      if (fEl) fEl.style.width = '100%';
      if (msgEl && d && d.message) msgEl.textContent = d.message;
      if (tEl) tEl.innerHTML = '선착순 ' + m + '명<br>무료 베타가 마감됐어요';
      var bg = $('#quotaBadge');
      if (bg) bg.textContent = 'BETA · ' + m + ' SEATS';
      document.body.classList.add('is-closed');
      var scr = $('#quotaScreen');
      if (scr) scr.hidden = false;
      ['#adminModal', '#keyModal', '#unlockModal'].forEach(function (s) {
        var el = $(s);
        if (el) el.hidden = true;
      });
      var bar = $('#loadingBar');
      if (bar) bar.hidden = true;
    }

    function setSeats(d) {
      var el = $('#quotaChip');
      if (!el) return;
      if (!d) { el.textContent = '무료 베타'; return; }
      if (d.enabled === false) { el.textContent = '무료 베타 · 인원 제한 해제'; el.className = 'chip ok'; return; }
      var left = (d.remaining != null) ? d.remaining : Math.max(0, (d.max || 0) - (d.count || 0));
      el.textContent = '무료 베타 ' + (d.count || 0) + '/' + (d.max || 0) + '명' +
        (left > 0 ? ' · 남은 ' + left + '자리' : ' · 마감');
      el.className = 'chip ' + (left > 0 ? 'amber' : 'bad');
    }

    function syncDemo(d) {
      if (!d) return;
      state = d;
      var c = $('#demoCount');
      if (c) c.textContent = (d.count || 0) + ' / ' + (d.max || 0) + '명';
      var fullNow = d.enabled !== false && (d.count || 0) >= (d.max || 0);
      var st = $('#demoState');
      if (st) {
        st.textContent = d.enabled === false ? '제한 해제' : (fullNow ? '마감' : '모집 중');
        st.className = 'chip on-state ' + (d.enabled === false ? '' : (fullNow ? 'bad' : 'ok'));
      }
      var tg = $('#demoToggle');
      if (tg) tg.textContent = d.enabled === false ? '베타 인원 제한 켜기' : '베타 인원 제한 끄기';
      var mx = $('#demoMax');
      if (mx && document.activeElement !== mx) mx.value = String(d.max || '');
      setSeats(d);
    }

    function adminDemo(action, extra, btn, busyTx, good) {
      return LockUI.adminCall(action, extra, btn, busyTx, 'api/demo').then(function (d) {
        if (!d) return;
        if (!d.ok) { note(d.error || '저장하지 못했습니다.', 'bad'); return; }
        syncDemo(d);
        note(typeof good === 'function' ? good(d) : good, 'good');
      });
    }

    function mount() {
      if (mounted) return;
      mounted = true;
      var b;
      if ((b = $('#quotaAdminBtn'))) b.addEventListener('click', function () { LockUI.openAdmin(); });
      if ((b = $('#demoToggle'))) b.addEventListener('click', function () {
        var on = !(state && state.enabled === false);
        adminDemo('toggle', { enabled: !on }, b, '저장 중…', function (d) {
          return d.enabled === false
            ? '베타 인원 제한을 껐습니다. 지금은 누구나 들어올 수 있습니다.'
            : '베타 인원 제한을 켰습니다. 현재 ' + (d.count || 0) + '/' + (d.max || 0) + '명.';
        });
      });
      if ((b = $('#demoReset'))) b.addEventListener('click', function () {
        adminDemo('reset', {}, b, '초기화 중…', '참여 목록을 초기화했습니다. 0명부터 다시 셀니다.');
      });
      if ((b = $('#demoMaxSave'))) b.addEventListener('click', function () {
        var v = parseInt($('#demoMax').value, 10);
        if (!v || v < 1) { note('인원 상한을 1 이상 숫자로 입력해 주세요.', 'bad'); return; }
        adminDemo('max', { max_users: v }, b, '저장 중…', function (d) {
          return '인원 상한을 ' + d.max + '명으로 저장했습니다.';
        });
      });
      if ((b = $('#demoMax'))) b.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); $('#demoMaxSave').click(); }
      });
    }

    return { mount: mount, show: show, setSeats: setSeats, syncDemo: syncDemo,
             isClosed: function () { return closed; } };
  })();

  /* ───────────── theme ───────────── */
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem('cs.theme', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'light' ? '#eef1f5' : '#05070a');
  }
  (function initTheme() {
    var saved = localStorage.getItem('cs.theme');
    var dark = !saved ? true : saved === 'dark';
    applyTheme(dark ? 'dark' : 'light');
  })();

  /* ───────────── tabs ───────────── */
  function showView(name) {
    /* 관리자 전용 탭 — 인증이 끝나지 않았으면 열지 않는다(일반 화면 노출 0건) */
    if (name === 'desk' && !DESK.allowed()) {
      toast('관리자 전용 화면입니다. 로고를 5회 누르고 관리자 암호를 입력해 주세요.');
      name = 'scan';
    }
    S.view = name;
    $$('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'v-' + name); });
    $$('#drawerNav [data-v]').forEach(function (t) { t.classList.toggle('on', t.dataset.v === name); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (typeof Drawer !== 'undefined' && Drawer) Drawer.close();
    if (name === 'chart') {
      if (!S.report) loadReport(S.symbol, false);
      else requestAnimationFrame(function () { Chart.draw(); });
    }
    if (name === 'presurge') {
      if (S.ps) renderPreSurge(S.ps);
      loadPreSurge();
    }
    if (name === 'strategy' && S.report) renderStrategy();
    if (name === 'desk') DESK.load();
  }

  /* ───────────── 좌측 슬라이드 메뉴(드로어) ───────────── */
  var Drawer = (function () {
    var el = $('#drawer'), scrim = $('#drawerScrim'), btn = $('#btnMenu');
    var isOpen = false;

    function apply(v) {
      isOpen = v;
      if (!el) return;
      el.classList.toggle('open', v);
      el.setAttribute('aria-hidden', v ? 'false' : 'true');
      if (btn) btn.setAttribute('aria-expanded', v ? 'true' : 'false');
      document.body.classList.toggle('drawer-open', v);
      if (scrim) {
        if (v) {
          scrim.hidden = false;
          requestAnimationFrame(function () { scrim.classList.add('on'); });
        } else {
          scrim.classList.remove('on');
          setTimeout(function () { if (!isOpen) scrim.hidden = true; }, 280);
        }
      }
    }

    function mount() {
      if (btn) btn.addEventListener('click', function () { apply(!isOpen); });
      if (scrim) scrim.addEventListener('click', function () { apply(false); });
      var x = $('#drawerClose');
      if (x) x.addEventListener('click', function () { apply(false); });
      $$('#drawerNav [data-v]').forEach(function (b) {
        b.addEventListener('click', function () { apply(false); showView(b.dataset.v); });
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && isOpen) apply(false);
      });
    }
    return { mount: mount, close: function () { apply(false); }, isOpen: function () { return isOpen; } };
  })();

  /* ───────────── market strip ───────────── */
  function renderTickers(m) {
    var el = $('#tickers');
    var ms = $('#msNote');
    if (ms) ms.textContent = m && m.asOf ? '기준 ' + String(m.asOf).slice(5, 16) : '–';
    if (!m || !m.indices || !m.indices.length) {
      el.innerHTML = '<div class="tk"><span class="tk-name">시세 지연</span><span class="tk-val flat">잠시 후 재시도</span></div>';
      return;
    }
    var prefer = S.mktFilter === 'US' ? 'US' : 'KR';
    var idx = m.indices.slice().sort(function (a, b) {
      var am = a.market === prefer ? 0 : 1, bm = b.market === prefer ? 0 : 1;
      return am - bm;
    });
    el.innerHTML = idx.map(function (ix) {
      var live = (ix.status || '').toUpperCase().indexOf('OPEN') >= 0 || ix.status === '장중';
      var sess = ix.market === 'KR' ? krSession() : usSession();
      if (live && sess === '장 마감') sess = '정규장';
      return '<div class="tk">' +
        '<span class="tk-name">' + (live ? '<i class="dot live"></i>' : '<i class="dot"></i>') + esc(ix.label) +
          '<em class="tk-sess ' + (sess === '정규장' ? 'open' : '') + '">' + esc(sess) + '</em></span>' +
        '<span class="tk-val ' + dirCls(ix.changePct) + '">' + (ix.value == null ? '–' : Number(ix.value).toLocaleString('ko-KR', { maximumFractionDigits: 2 })) + '</span>' +
        '<span class="tk-chg ' + dirCls(ix.changePct) + '">' + pctTx(ix.changePct) + '</span>' +
        '</div>';
    }).join('');
    var nm = $('#msNote');
    if (nm) nm.textContent = (S.mktAuto ? '자동 · ' : '') + marketLabel(S.mktFilter) + ' 우선';
  }

  /* ───────────── scan ───────────── */
  function sparkSVG(arr, up) {
    if (!arr || arr.length < 2) return '';
    var w = 120, h = 30, min = Math.min.apply(null, arr), max = Math.max.apply(null, arr);
    var rng = (max - min) || 1;
    var pts = arr.map(function (v, i) {
      var x = (i / (arr.length - 1)) * w;
      var y = h - ((v - min) / rng) * (h - 4) - 2;
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var col = up ? 'var(--up)' : 'var(--down)';
    var id = 'g' + Math.random().toString(36).slice(2, 7);
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + col + '" stop-opacity=".28"/>' +
      '<stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient></defs>' +
      '<polygon points="0,' + h + ' ' + pts + ' ' + w + ',' + h + '" fill="url(#' + id + ')"/>' +
      '<polyline points="' + pts + '" fill="none" stroke="' + col + '" stroke-width="1.4" stroke-linejoin="round"/>' +
      '</svg>';
  }

  function scanCard(it, rank) {
    var c = dirCls(it.changePct);
    var cls = it.surgeOn ? 'surge' : (it.signal === 'up' ? 'up' : it.signal === 'risk' ? 'risk' : 'watch');
    return '<div class="card ' + cls + '" data-sym="' + esc(it.symbol) + '">' +
      '<div class="card-top">' +
        '<div class="grow">' +
          '<div class="card-name">' + (rank ? '<span class="dim mono xs">' + rank + '</span>' : '') + '<span class="nm">' + esc(it.name) + '</span>' +
            '<span class="chip ' + (it.market === 'KR' ? '' : 'amber') + '" style="font-size:9px;padding:1px 4px">' + it.market + '</span>' +
            surgeBadge(it) + '</div>' +
          '<div class="card-code">' + esc(it.symbol) + (it.sector ? ' · ' + esc(it.sector) : '') + '</div>' +
        '</div>' +
        '<div class="card-price">' +
          '<div class="card-px">' + priceTx(it.price, it.market) + '</div>' +
          '<div class="card-chg ' + c + '">' + pctTx(it.changePct) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="card-mid">' + sparkSVG(it.spark, it.changePct >= 0) +
        '<div class="meter">' +
          '<div class="meter-bar"><div class="meter-fill" style="width:' + Math.max(3, Math.min(100, it.score)) + '%;background:' +
            (it.signal === 'up' ? 'var(--up)' : it.signal === 'risk' ? 'var(--down)' : 'var(--watch)') + '"></div></div>' +
          '<div class="meter-tx"><span>점수</span><span>' + numTx(it.score, 0) + '</span></div>' +
        '</div>' +
      '</div>' +
      (it.surge != null ? '<div class="surge-meter"><i style="width:' + Math.max(2, Math.min(100, it.surge)) + '%"></i></div>' : '') +
      '<div class="card-tags">' +
        '<span class="chip">RSI ' + (it.rsi == null ? '–' : numTx(it.rsi, 1)) + '</span>' +
        '<span class="chip">' + esc(it.maAlign || '–') + '</span>' +
        '<span class="chip">이격 ' + (it.deviation == null ? '–' : (it.deviation > 0 ? '+' : '') + numTx(it.deviation, 1) + '%') + '</span>' +
        '<span class="chip">거래량 ' + (it.volumeRatio == null ? '–' : numTx(it.volumeRatio, 2) + '배') + '</span>' +
        (it.surge != null ? '<span class="chip surge">🟣 ' + numTx(it.surge, 0) + '점' + (it.surgeParts && it.surgeParts.length ? ' · ' + esc(it.surgeParts.join('·')) : '') + '</span>' : '') +
      '</div>' +
    '</div>';
  }

  function bindCards(root) {
    $$('.card', root).forEach(function (el) {
      el.addEventListener('click', function () {
        S.symbol = el.dataset.sym;
        showView('chart');
        loadReport(S.symbol);
      });
    });
  }

  function renderScan(d) {
    S.scan = d;
    var all = d.items || [];
    var items = all.filter(function (x) { return mktOk(x.market); });
    var up = items.filter(function (x) { return x.signal === 'up'; }).sort(function (a, b) { return b.score - a.score; });
    var risk = items.filter(function (x) { return x.signal === 'risk'; }).sort(function (a, b) { return a.score - b.score; });
    var watch = items.filter(function (x) { return x.signal === 'watch'; }).sort(function (a, b) { return b.score - a.score; });
    var surgeOn = items.filter(function (x) { return x.surgeOn; }).sort(function (a, b) { return (b.surge || 0) - (a.surge || 0); });
    var near = items.filter(function (x) { return !x.surgeOn && (x.surge || 0) >= 30; })
      .sort(function (a, b) { return (b.surge || 0) - (a.surge || 0); }).slice(0, 3);

    $('#scanStats').innerHTML =
      '<div class="stat surge"><div class="stat-k">🟣 급등 가능성 포착</div><div class="stat-v">' + surgeOn.length + '<small>종목</small></div></div>' +
      '<div class="stat up"><div class="stat-k">상승 모멘텀 후보</div><div class="stat-v">' + up.length + '<small>종목</small></div></div>' +
      '<div class="stat watch"><div class="stat-k">중립·관망</div><div class="stat-v">' + watch.length + '<small>종목</small></div></div>' +
      '<div class="stat down"><div class="stat-k">하락·과열 주의</div><div class="stat-v">' + risk.length + '<small>종목</small></div></div>';

    $('#scanAsOf').textContent = (d.asOf ? '기준 ' + d.asOf : '') +
      (S.mktFilter === 'all' ? '' : ' · ' + (S.mktFilter === 'KR' ? '한국' : '미국') + '만');

    // 🟣 급등 가능성 섹션
    $('#surgeNote').textContent = surgeOn.length ? surgeOn.length + '종목 포착' : '포착 없음';
    $('#surgeBriefTx').innerHTML = surgeOn.length
      ? '<b style="color:var(--surge)">' + surgeOn.length + '종목</b>이 70점 이상 포착됐습니다. 거래량 급증·이평선 돌파·당일 탄력·수급 순유입이 겹친 상태입니다.'
      : '70점 이상 포착 종목은 없습니다. 아래는 조건이 겹치기 시작한 관찰 후보입니다. (70점 이상이면 🟣 배지로 표시됩니다)';
    $('#surgeChips').innerHTML = (surgeOn.length ? surgeOn : near).slice(0, 5).map(function (x) {
      return '<button class="chip chip-btn surge" data-sym="' + esc(x.symbol) + '">' + esc(x.name) + ' · 🟣 ' + numTx(x.surge, 0) + '</button>';
    }).join('') || '<span class="xs dim">거래량·이평선 신호가 아직 모이지 않았습니다.</span>';
    $$('#surgeChips [data-sym]').forEach(function (b) {
      b.addEventListener('click', function () { S.symbol = b.dataset.sym; showView('chart'); loadReport(S.symbol); });
    });
    $('#listSurge').innerHTML = surgeOn.length
      ? surgeOn.map(function (x, i) { return scanCard(x, i + 1); }).join('')
      : (near.length
        ? near.map(function (x) { return scanCard(x, 0); }).join('')
        : '<div class="panel panel-pad muted sm">지금은 급등 조건이 겹친 종목이 없습니다. 관망 구간입니다.</div>');

    var top = up.concat(watch, risk).slice(0, 4);
    var bulls = [];
    top.forEach(function (x) {
      if (x.signal === 'up' && bulls.length < 2) bulls.push(x.name + '(' + pctTx(x.changePct) + ')');
    });
    var riskTop = risk.slice(0, 2).map(function (x) { return x.name; });
    var lines = [];
    if (surgeOn.length) lines.push('🟣 급등 가능성 포착: ' + surgeOn.slice(0, 3).map(function (x) { return x.name + '(' + numTx(x.surge, 0) + '점)'; }).join(', ') + ' — 조건이 겹친 구간입니다.');
    if (bulls.length) lines.push('모멘텀 상위: ' + bulls.join(', ') + ' — 점수·배열·거래량이 함께 살아난 종목입니다.');
    if (riskTop.length) lines.push('주의 구간: ' + riskTop.join(', ') + ' — 단기 과열 또는 추세 이탈 신호가 감지됐습니다.');
    if (d.failed && d.failed.length) lines.push('일부 종목은 데이터 지연으로 제외됐습니다(' + d.failed.join(', ') + ').');
    if (!lines.length) lines.push('현재 뚜렷한 상승·하락 신호가 적은 구간입니다. 관망 비중을 높이세요.');
    $('#scanBullets').innerHTML = lines.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');

    if (S.rank) renderRank();

    bindCards($('#v-scan'));
  }

  /* ───────────── ⚡ 급등전 포착 TOP 10 (15초 자동 갱신) ─────────────
     이미 달아오른 종목이 아니라, 급등 직전(초기 수급·돌파 징후) 구간만 모아
     서버가 15초마다 다시 계산해 상위 10개를 유지한다. 화면은 받은 순서 그대로 그린다. */
  /* 15초 → 1~2초 체감: 서버가 8초마다 미리 계산해 두고, 화면은 6초마다 가볍게 확인한다 */
  var PS_POLL = 6000;
  function psMkt() {
    return (S.psMarket === 'KR' || S.psMarket === 'US') ? S.psMarket : autoMarket();
  }
  function psBadge(b, d) {
    if (b === 'NEW') return '<span class="ps-badge new">NEW</span>';
    if (b === '▲상승') return '<span class="ps-badge up">▲' + Math.abs(d || 0) + '</span>';
    if (b === '▼하락') return '<span class="ps-badge down">▼' + Math.abs(d || 0) + '</span>';
    return '<span class="ps-badge keep">유지</span>';
  }
  /* 빨강(모멘텀·돌파 관찰) / 파랑(과열·이탈 주의) / 중립 — 색과 단어만 쓴다 */
  function psSig(it) {
    var k = it.signal || 'neutral';
    var word = k === 'red' ? '빨강' : (k === 'blue' ? '파랑' : '중립');
    var sub = '';
    var lbl = String(it.signalLabel || '');
    var i = lbl.indexOf('·');
    if (i >= 0) sub = lbl.slice(i + 1).replace(/^\s+/, '');
    return '<span class="ps-sig ' + k + '" title="' + esc(it.signalWhy || '') + '"><i></i>' + word +
      (sub ? ' · ' + esc(sub) : '') + '</span>';
  }
  function psPx(v, m) { return priceTx(v, m); }
  function psRange(a, b, m) {
    if (a == null && b == null) return '–';
    if (b == null) return psPx(a, m);
    var lo = Math.min(a, b), hi = Math.max(a, b);
    return psPx(lo, m) + ' ~ ' + psPx(hi, m);
  }
  function psTechLine(it) {
    var t = it.tech || {};
    if (t.ma5 == null && t.ma20 == null) return '';
    var bits = [];
    if (t.ma5 != null) bits.push('5일 ' + priceTx(t.ma5, it.market));
    if (t.ma20 != null) bits.push('20일 ' + priceTx(t.ma20, it.market));
    if (t.ma60 != null) bits.push('60일 ' + priceTx(t.ma60, it.market));
    return '<div class="ps-tech"><span class="ps-tech-k">기술</span>' + esc(bits.join(' · ')) + '</div>';
  }

  /* ── 기술적 대응치: 요약 4칸 ─────────────────────────── */
  function psRespGrid(it, limit) {
    var r = it.resp;
    if (!r) {
      return '<div class="ps-resp">' +
        '<div class="ps-kv"><span class="ps-k">기술 지표</span><span class="ps-v">일봉 지연</span></div>' +
        '<div class="ps-kv"><span class="ps-k">당일 등락</span><span class="ps-v ' + dirCls(it.changePct) + '">' + pctTx(it.changePct) + '</span></div>' +
        '</div>';
    }
    var w = r.whale || {};
    var dv = w.dev20;
    var cells = [];
    cells.push(['RSI(14)', (it.rsi == null ? '–' : numTx(it.rsi, 1)), (it.rsi >= 72 ? 'down' : (it.rsi != null && it.rsi >= 45 ? 'up' : ''))]);
    cells.push(['거래량 배수', (it.volRatio == null ? '–' : numTx(it.volRatio, 2) + '배'), (it.volRatio >= 1.2 ? 'up' : '')]);
    cells.push(['지지 구간', psRange((r.supZone || [])[0], (r.supZone || [])[1], it.market), '']);
    cells.push(['1차 상단', psPx(r.r1, it.market), '']);
    cells.push(['20일선 이격', (r.dev20 == null ? '–' : (r.dev20 > 0 ? '+' : '') + numTx(r.dev20, 1) + '%'), dirCls(r.dev20)]);
    cells.push(['매집평단 대비', (dv == null ? '–' : (dv > 0 ? '+' : '') + numTx(dv, 1) + '%'), dirCls(dv)]);
    if (limit) cells = cells.slice(0, limit);
    return '<div class="ps-resp">' + cells.map(function (c) {
      return '<div class="ps-kv"><span class="ps-k">' + c[0] + '</span><span class="ps-v ' + (c[2] || '') + '">' + esc(c[1]) + '</span></div>';
    }).join('') + '</div>';
  }

  /* ── 기술적 대응치: 펼침 상세 ─────────────────────────── */
  function psDetail(it) {
    var r = it.resp;
    var m = it.market;
    var rows = [];
    if (r) {
      rows.push(['신호 근거', esc(it.signalWhy || '–')]);
      rows.push(['단기 지지 구간', psRange((r.supZone || [])[0], (r.supZone || [])[1], m) +
        ' <span class="xs dim">(1차 ' + psPx(r.s1, m) + ' · 2차 ' + psPx(r.s2, m) + ')</span>']);
      rows.push(['상단 기준선', '1차 <b>' + psPx(r.r1, m) + '</b> · 2차 <b>' + psPx(r.r2, m) + '</b>']);
      rows.push(['돌파 안정', psPx(r.safe, m) + ' 이상에서 종가 유지되는지 관찰']);
      rows.push(['이탈 기준', psPx(r.fail, m) + ' 아래로 밀리면 돌파 모멘텀 해석이 약해짐']);
      var bb = r.bb || {};
      rows.push(['볼린저', '상단 ' + psPx(bb.up, m) + ' · 중단 ' + psPx(bb.mid, m) +
        (bb.pos == null ? '' : ' · 현재 위치 <b>' + numTx(Math.min(100, bb.pos), 0) + '%</b>' + (bb.pos >= 100 ? '+' : ''))]);
      rows.push(['이격도', '5일선 ' + (r.dev5 == null ? '–' : (r.dev5 > 0 ? '+' : '') + numTx(r.dev5, 1) + '%') +
        ' · 20일선 ' + (r.dev20 == null ? '–' : (r.dev20 > 0 ? '+' : '') + numTx(r.dev20, 1) + '%')]);
      rows.push(['변동성(ATR)', (r.atr == null ? '–' : psPx(r.atr, m) + ' · ' + numTx(r.atrPct, 2) + '%') +
        ' <span class="xs dim">일봉 14일 평균 변동폭</span>']);
      var w = r.whale || {};
      if (w.vwap20 != null) {
        rows.push(['추정 매집 평단', '20일 VWAP ' + psPx(w.vwap20, m) + ' (' + (w.dev20 == null ? '–' : (w.dev20 > 0 ? '+' : '') + numTx(w.dev20, 1) + '%') + ')' +
          (w.poc == null ? '' : ' · 최대 거래량대 ' + psRange(w.pocLow, w.pocHigh, m)) +
          ' <span class="xs dim">통계 추정치</span>']);
      }
      rows.push(['수급', esc(it.supply || '–')]);
      if (r.basis) rows.push(['산출 기준', esc(r.basis)]);
    } else {
      rows.push(['기술 지표', '일봉 지표가 아직 도착하지 않아 목록 시세(등락률·거래대금)만 표시합니다']);
      rows.push(['수급', esc(it.supply || '–')]);
    }
    var dl = '<dl class="ps-dl">' + rows.map(function (x) {
      return '<dt class="ps-dt">' + x[0] + '</dt><dd class="ps-dd">' + x[1] + '</dd>';
    }).join('') + '</dl>';
    if (it.aiNote) {
      dl += '<div class="ps-ai-note"><b>🧠 AI 해석</b>' + (S.psAiAt ? ' <span class="xs dim">' + esc(S.psAiAt) + ' 기준</span>' : '') +
        ' ' + esc(it.aiNote) + '</div>';
    }
    return '<div class="ps-detail" hidden>' + dl + '</div>';
  }

  function psCard(it, mode) {
    var c = dirCls(it.changePct);
    var sc = Math.max(3, Math.min(100, it.score || 0));
    var tech = it.tech || {};
    var tags = (it.tags || []).slice(0, mode === 'top' ? 3 : 5).map(function (t) { return '<span class="ps-tag">' + esc(t) + '</span>'; }).join('');
    var ma = tech.maAlign && tech.maAlign !== '-' ? '<span class="ps-tag">' + esc(tech.maAlign) + '</span>' : '';
    var open = !!S.psOpen[it.symbol];
    return '<article class="ps-card' + (it.rank === 1 ? ' top' : '') + (mode === 'top' ? ' sr-card' : '') +
      (open ? ' open' : '') + '" data-sym="' + esc(it.symbol) + '" data-mkt="' + esc(it.market) + '">' +
      '<div class="ps-row1">' +
        '<div class="ps-rank">' + it.rank + '</div>' +
        '<div class="ps-id">' +
          '<div class="ps-name">' + esc(it.name) +
            '<span class="ps-mkt">' + esc(it.market) + '</span>' + psBadge(it.badge, it.rankDelta) + '</div>' +
          '<div class="ps-code">' + esc(it.symbol) + ' · ' + esc(tech.breakout || '-') + (it.spotOnly ? ' · 일봉 지연' : '') + '</div>' +
        '</div>' +
        '<div class="ps-px">' +
          '<div class="ps-price">' + priceTx(it.price, it.market) + '</div>' +
          '<div class="ps-chg ' + c + '">' + pctTx(it.changePct) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ps-row3">' + psSig(it) +
        '<span class="ps-score2">AI 판단점수 <b>' + numTx(it.score, 0) + '</b></span>' +
        '<span class="ps-bar2"><i style="width:' + sc + '%"></i></span>' +
      '</div>' +
      (mode === 'top' ? '' : '<div class="ps-mom" style="margin-top:7px">' + esc(it.momentum || '') + '</div>') +
      psRespGrid(it, mode === 'top' ? 4 : 0) +
      (mode === 'top' ? '' : psTechLine(it)) +
      (mode === 'top' ? '' : '<div class="ps-tags">' + tags + ma + '</div>') +
      (mode === 'top' ? '' : '<div class="ps-flow"><span class="ps-flow-k">수급</span>' + esc(it.supply || '-') + '</div>') +
      '<button class="ps-more' + (open ? ' open' : '') + '" type="button">' +
        (open ? '기술적 대응치 접기 ▴' : '기술적 대응치 펼치기 ▾') + '</button>' +
      psDetail(it) +
    '</article>';
  }

  function psBind(sel) {
    $$(sel + ' .ps-card').forEach(function (el) {
      el.addEventListener('click', function (ev) {
        if (ev.target.closest('.ps-more')) return;
        S.psMarket = el.dataset.mkt;
        S.symbol = el.dataset.sym;
        showView('chart');
        loadReport(S.symbol);
      });
    });
    $$(sel + ' .ps-more').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var card = b.closest('.ps-card');
        var box = card.querySelector('.ps-detail');
        var willOpen = !!(box && box.hidden);
        if (box) box.hidden = !willOpen;
        b.classList.toggle('open', willOpen);
        b.textContent = willOpen ? '기술적 대응치 접기 ▴' : '기술적 대응치 펼치기 ▾';
        card.classList.toggle('open', willOpen);
        if (willOpen) S.psOpen[card.dataset.sym] = 1; else delete S.psOpen[card.dataset.sym];
      });
    });
  }

  /* ───────────── ⚡ 화면 최상단 AI 급등 레이더 ───────────── */
  function srEmptyTx(d) {
    if (d.mode === 'preopen' || d.session === '개장 전') {
      return '아직 개장 전입니다. <b>오전 9시 개장</b>과 동시에 급등 직전 후보와 기술적 대응치가 자동으로 채워집니다. ' +
        '직전 거래일 후보는 09:00 이후 새 값으로 대체됩니다.';
    }
    if (d.session === '휴장') return '오늘은 휴장일입니다. 다음 거래일에 자동으로 다시 계산합니다.';
    return '지금 조건(급등 직전 구간 · 거래대금 기준)에 맞는 종목이 없습니다. 15초마다 자동으로 다시 확인합니다.';
  }
  function renderSurgeTop(d) {
    var items = d.items || [];
    S.psAiAt = (d.ai && d.ai.at) ? String(d.ai.at).slice(-8) : S.psAiAt || '';
    var list = $('#srList');
    var mk = d.market || psMkt();
    var mc = $('#srMarketChip');
    if (mc) mc.textContent = marketLabel(mk) + (S.psMarket === 'auto' ? ' · 자동' : '');
    var sc = $('#srSessionChip');
    if (sc) sc.textContent = (d.session || '–') + (d.snapshot ? ' · 직전 거래일' : '');
    var as = $('#srAsOf');
    if (as) as.textContent = (d.asOf ? '기준 ' + String(d.asOf).slice(-8) : '') +
      (d.age != null ? ' · ' + (d.age < 1 ? '방금 계산' : Math.round(d.age) + '초 전 계산') : '') +
      (d.snapshot ? ' · 직전 거래일' : '') +
      (d.stale ? ' · 갱신 중' : '');
    var aiTx = $('#srAiTx');
    var aiK = $('#srAiK');
    if (aiTx) {
      var ai = d.ai || null;
      if (ai && ai.overall) {
        if (aiK) aiK.textContent = '🧠 AI 해석';
        aiTx.innerHTML = esc(ai.overall);
      } else if (d.summary) {
        if (aiK) aiK.textContent = '⚙️ 규칙 요약';
        aiTx.innerHTML = esc(d.summary) + ' <span class="xs dim">AI 엔진이 한도로 쉬는 중이면 위 수치만으로 계산한 규칙 요약을 보여 드립니다.</span>';
      } else if (items.length) {
        if (aiK) aiK.textContent = '🧠 AI 해석';
        aiTx.innerHTML = '지금 <b>' + items.length + '종목</b>이 포착됐습니다. ' +
          '카드의 <b>기술적 대응치 펼치기</b>를 누르면 지지 구간·상단 기준선·이탈 기준·볼린저·이격도·추정 매집 평단 대비 위치가 한 번에 보입니다.';
      } else {
        if (aiK) aiK.textContent = '🧠 AI 해석';
        aiTx.innerHTML = '포착 종목이 없어 AI 해석을 만들지 않았습니다.';
      }
    }
    if (!list) return;
    if (!items.length) {
      list.innerHTML = '<div class="panel panel-pad muted sm">' + srEmptyTx(d) + '</div>';
      return;
    }
    var head = items.slice(0, 3);
    var rest = items.slice(3);
    var html = head.map(function (it) { return psCard(it, 'top'); }).join('');
    if (rest.length) {
      html += '<div class="sr-chips">' + rest.map(function (it) {
        return '<button class="chip chip-btn sr-chip" type="button" data-sym="' + esc(it.symbol) + '" data-mkt="' + esc(it.market) + '">' +
          '<b>' + (it.rank || '') + '</b> ' + esc(it.name) + ' <span class="' + dirCls(it.changePct) + '">' + pctTx(it.changePct) + '</span></button>';
      }).join('') + '</div>';
    }
    list.innerHTML = html;
    psBind('#srList');
    $$('#srList .sr-chip').forEach(function (b) {
      b.addEventListener('click', function () {
        S.psMarket = b.dataset.mkt;
        S.symbol = b.dataset.sym;
        showView('chart');
        loadReport(S.symbol);
      });
    });
  }

  function renderPreSurge(d) {
    S.ps = d;
    S.psAt = Date.now();
    S.psAiAt = (d.ai && d.ai.at) ? String(d.ai.at).slice(-8) : '';
    var mk = d.market || psMkt();
    var items = d.items || [];
    var mc = $('#psMarketChip');
    if (mc) mc.textContent = marketLabel(mk) + (S.psMarket === 'auto' ? ' · 자동' : '');
    var sc = $('#psSessionChip');
    if (sc) sc.textContent = (d.session || '–') + (d.snapshot ? ' · 직전 거래일' : '');
    var as = $('#psAsOf');
    if (as) as.textContent = (d.asOf ? '기준 ' + d.asOf : '') + (d.stale ? ' · 갱신 중' : '');
    var nt = $('#psNote');
    if (nt) nt.textContent = items.length ? items.length + '종목 유지' : 'PRE-SURGE';
    var lead = $('#psLead');
    if (lead) lead.innerHTML = '급등 직전 구간(한국 <b>+1.0~+9.5%</b> · 미국 <b>+1.5~+12.0%</b>) 후보 <b>' +
      (d.candidates || 0) + '종목</b> 가운데 AI 판단점수 상위 10개만 남깁니다. ' +
      '상한을 넘어 급등 구간에 들어간 종목은 다음 갱신에 바로 빠집니다.';
    var ai = d.ai || null;
    var pai = $('#psAiTx');
    if (pai) {
      pai.innerHTML = (ai && ai.overall) ? esc(ai.overall)
        : (d.summary ? esc(d.summary) + ' <span class="xs dim">(규칙 기반 요약 · AI 엔진 한도 시)</span>'
          : (items.length ? 'AI 해석을 준비하는 중입니다. 아래 카드의 <b>기술적 대응치 펼치기</b>로 수치를 바로 볼 수 있습니다.' : '포착 종목이 없어 AI 해석을 만들지 않았습니다.'));
    }
    var pam = $('#psAiMeta');
    if (pam) pam.textContent = (ai && ai.at) ? ('· ' + ai.at + (ai.provider ? ' · ' + ai.provider : '')) : '';
    var ev = $('#psEvents');
    if (ev) {
      var rows = (d.events || []).slice(-3).reverse();
      ev.innerHTML = rows.length ? rows.map(function (e) {
        return '<div class="ps-ev"><span class="ps-ev-t">' + esc(e.at || '') + '</span>' + esc(e.tx || '') + '</div>';
      }).join('') : '<div class="ps-ev dim">교체 내역 없음 — 10종목 유지 중</div>';
    }
    var list = $('#psList');
    if (list) {
      if (!items.length) {
        list.innerHTML = '<div class="panel panel-pad muted sm">' + srEmptyTx(d) +
          '<div class="xs dim" style="margin-top:6px">' + esc(d.note || '') + '</div></div>';
      } else {
        list.innerHTML = items.map(function (it) { return psCard(it, 'full'); }).join('');
        psBind('#psList');
      }
    }
    renderSurgeTop(d);
  }

  function loadPreSurge(force) {
    if (typeof LockUI !== 'undefined' && LockUI.isLocked && LockUI.isLocked()) return Promise.resolve();
    var m = psMkt();
    var btn = $('#srRefresh');
    if (btn) btn.classList.add('busy');
    return getJSON('api/pre-surge?market=' + encodeURIComponent(m) + (force ? '&force=1' : '')).then(function (d) {
      if (d && (d.items || d.count === 0)) { renderPreSurge(d); return d; }
      throw new Error('pre-surge');
    }).catch(function () {
      var list = $('#psList');
      if (list && !S.ps) list.innerHTML = '<div class="panel panel-pad muted sm">급등 레이더를 불러오지 못했습니다. 새로고침을 누르거나 잠시 후 다시 시도해 주세요.</div>';
      var sl = $('#srList');
      if (sl && !S.ps) sl.innerHTML = '<div class="panel panel-pad muted sm">급등 레이더를 불러오지 못했습니다. 새로고침(↻)을 눌러 다시 시도해 주세요.</div>';
    }).then(function (r) {
      if (btn) btn.classList.remove('busy');
      return r;
    });
  }
  function psTick() {
    var txt = PS_POLL / 1000 + '초 자동';
    if (!S.autoRefresh) txt = '자동갱신 꺼짐';
    else if (S.psAt) txt = Math.max(0, Math.ceil((PS_POLL - (Date.now() - S.psAt)) / 1000)) + '초 후 갱신';
    var t = $('#psTimer');
    if (t) t.textContent = txt;
    var t2 = $('#srTimer');
    if (t2) t2.textContent = txt;
  }

  /* 급등 레이더 전용 폴링 — 서버가 미리 계산해 둔 값을 6초마다 확인(대부분 캐시 히트) */
  function startPsLoop() {
    function tick() {
      setTimeout(function () {
        if (S.autoRefresh && !document.hidden &&
            !(typeof LockUI !== 'undefined' && LockUI.isLocked && LockUI.isLocked()) &&
            !(typeof QuotaUI !== 'undefined' && QuotaUI.isClosed && QuotaUI.isClosed())) {
          loadPreSurge();
        }
        tick();
      }, PS_POLL);
    }
    tick();
  }
  function bindPsSeg() {
    var seg = $('#psSeg');
    if (seg) seg.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mkt]');
      if (!b) return;
      S.psMarket = b.dataset.mkt === 'auto' ? 'auto' : b.dataset.mkt;
      $$('#psSeg [data-mkt]').forEach(function (x) { x.classList.toggle('on', x === b); });
      S.ps = null;
      loadPreSurge(true);
    });
    var more = $('#srMore');
    if (more) more.addEventListener('click', function () { showView('presurge'); });
    var rf = $('#srRefresh');
    if (rf) rf.addEventListener('click', function () {
      S.ps = null;
      toast('급등 레이더를 지금 다시 계산합니다');
      loadPreSurge(true);
    });
    var pr = $('#psRefresh');
    if (pr) pr.addEventListener('click', function () {
      S.ps = null;
      toast('급등 레이더를 지금 다시 계산합니다');
      loadPreSurge(true);
    });
    setInterval(psTick, 1000);
  }

  /* ───────────── 실시간 순위 (1~100 한 줄) ───────────── */
  function loadRank() {
    var m = S.mktFilter === 'all' ? autoMarket() : S.mktFilter;
    return getJSON('api/rank?market=' + encodeURIComponent(m) + '&sort=' + encodeURIComponent(S.rankSort))
      .then(function (d) {
        if (d && d.items) { S.rank = d; renderRank(); }
        else throw new Error('rank');
      })
      .catch(function () {
        var el = $('#rankList');
        if (el) el.innerHTML = '<div class="panel-pad muted sm">순위를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.</div>';
      });
  }

  function rankSignal(it) {
    if (it.surgeOn) return '🟣';
    if (it.signal === 'up') return '🔴';
    if (it.signal) return '🔵';
    return '–';
  }

  function rankRowHTML(it, no, watchMode) {
    var c = dirCls(it.changePct);
    var badges = (it.badges || []).map(function (b) {
      var cls = /유입/.test(b) ? 'up' : (/급증|상위/.test(b) ? 'surge' : '');
      return '<span class="' + cls + '">' + esc(b) + '</span>';
    }).join('');
    var sub = badges || '<span>⚡ AI 점수 ' + (it.score == null ? '–' : numTx(it.score, 0)) + '</span>';
    if (watchMode && !it.live) {
      sub += '<span class="rk-stale">' + (it.at ? '마지막 확인 값' : '순위 외 종목') + '</span>';
    }
    return '<div class="rk ' + (it.surgeOn ? 'surge ' : '') + (no <= 3 ? 'top3' : '') +
      '" role="button" tabindex="0" data-sym="' + esc(it.symbol) + '">' +
      '<span class="rk-no">' + no + '</span>' +
      '<span class="rk-main"><span class="rk-name">' + esc(it.name) + '<em>' + esc(it.code || '') + '</em></span>' +
        '<span class="rk-badges">' + sub + '</span></span>' +
      '<span class="rk-right"><span class="rk-px">' + priceTx(it.price, it.market) + '</span>' +
        '<span class="rk-chg ' + c + '">' + pctTx(it.changePct) + '</span></span>' +
      '<span class="rk-score ' + (it.surgeOn ? 'surge' : '') + '">' + (it.score == null ? '–' : numTx(it.score, 0) + '점') + '</span>' +
      '<span class="rk-sig">' + rankSignal(it) + '</span>' +
      starBtnHTML(it.symbol, 'rk-star') +
    '</div>';
  }

  function bindRankRows() {
    $$('#rankList .rk').forEach(function (b) {
      function go() {
        S.symbol = b.dataset.sym;
        showView('chart');
        loadReport(S.symbol);
      }
      b.addEventListener('click', go);
      b.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
      });
    });
    /* ☆/★ — 행 클릭(분석 이동)과 겹치지 않게 막는다 */
    $$('#rankList [data-star]').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var sym = b.dataset.star;
        var i = watchIndex(sym);
        var src = (i >= 0) ? S.watch[i]
          : (S.watchLive && S.watchLive[sym])
          || ((S.rank && S.rank.items || []).filter(function (x) { return x.symbol === sym; })[0]);
        toggleWatch(src || { symbol: sym });
      });
    });
  }

  function renderRank() {
    var el = $('#rankList');
    if (!el) return;
    var seg = $('#rankPage');
    if (seg) seg.style.display = S.watchOnly ? 'none' : '';
    if (S.watchOnly) { renderWatchRank(); return; }
    var d = S.rank;
    if (!d) return;
    var items = d.items || [];
    var per = 30;
    var start = S.rankPage * per;
    var rows = items.slice(start, start + per);
    var mktLabel = (d.market === 'KR' ? '🇰🇷 한국장' : '🇺🇸 미국장');
    var tm = String(d.asOf || '').slice(11, 16);
    $('#rankNote').textContent = mktLabel + ' · ' + (items.length ? (start + 1) + '~' + (start + rows.length) + '위 / ' + items.length : '0') + (tm ? ' · ' + tm + ' 갱신' : '');
    if (!rows.length) {
      el.innerHTML = '<div class="panel-pad muted sm">해당 구간에 종목이 없습니다. 다른 구간을 눌러 보세요.</div>';
      return;
    }
    el.innerHTML = rows.map(function (it) { return rankRowHTML(it, it.rank, false); }).join('');
    bindRankRows();
  }

  /* ⭐ 내 관심 필터 — 내가 담은 종목만 모아 실시간 점수·신호·등락률을 보여 준다 */
  function renderWatchRank() {
    var el = $('#rankList');
    if (!el) return;
    var rows = watchRowData();
    var tm = S.watchAt ? new Date(S.watchAt) : null;
    var tmTx = tm ? ('0' + tm.getHours()).slice(-2) + ':' + ('0' + tm.getMinutes()).slice(-2) : '';
    $('#rankNote').textContent = '⭐ 내 관심 ' + rows.length + '종목 · 전체 시장' +
      (tmTx ? ' · ' + tmTx + ' 갱신' : '') + (S.autoRefresh ? ' · 15초 자동' : ' · 자동갱신 꺼짐');
    if (!rows.length) {
      el.innerHTML = '<div class="panel-pad"><div class="sm b">아직 담은 관심종목이 없습니다</div>' +
        '<div class="xs dim" style="margin-top:5px;line-height:1.7">실시간 순위의 각 행이나 종목 분석 화면의 종목명 옆 <b>☆</b>를 누르면 여기에 모입니다. ' +
        '관심종목은 로그인 없이 <b>이 브라우저에만</b> 저장되어, 다른 사람의 목록과 섞이지 않습니다.</div></div>';
      return;
    }
    el.innerHTML = rows.map(function (it, i) { return rankRowHTML(it, i + 1, true); }).join('');
    bindRankRows();
  }

  function syncAutoRefresh() {
    var b = $('#autoRefresh');
    if (b) b.classList.toggle('on', !!S.autoRefresh);
  }
  function startAutoRefresh() {
    var BASE = 15000;      // 15초마다 가벼운 시세·순위만
    var SLOW = 30000;      // 실패·지연이면 자동으로 30초로 늦춘다
    S.refreshMs = S.refreshMs || BASE;
    function tick() {
      var wait = S.refreshMs;
      setTimeout(function () {
        if (!S.autoRefresh || document.hidden ||
            (typeof LockUI !== 'undefined' && LockUI.isLocked && LockUI.isLocked()) ||
            (typeof QuotaUI !== 'undefined' && QuotaUI.isClosed && QuotaUI.isClosed())) {
          tick();
          return;
        }
        var ok = true;
        Promise.all([
          getJSON('api/rank?market=' + encodeURIComponent(S.mktFilter === 'all' ? autoMarket() : S.mktFilter) +
                  '&sort=' + encodeURIComponent(S.rankSort)).then(function (d) {
            if (d && d.items) { S.rank = d; renderRank(); } else ok = false;
          }),
          getJSON('api/scan').then(function (d) { if (d && d.items) renderScan(d); else ok = false; })
        ]).then(function () {
          S.refreshMs = ok ? BASE : SLOW;
          if (S.watchOnly && S.watch.length) refreshWatchLive().then(function () { renderRank(); });
          if (Date.now() - (S.market && S.market._t || 0) > 60000) {
            if (!S.market) S.market = {};
            S.market._t = Date.now();
            loadMarket();
          }
        }).catch(function () { S.refreshMs = SLOW; }).then(tick);
      }, wait);
    }
    tick();
  }

  function bindRankTools() {
    var ar = $('#autoRefresh');
    if (ar) ar.addEventListener('click', function () {
      S.autoRefresh = !S.autoRefresh;
      localStorage.setItem('cs.auto', S.autoRefresh ? '1' : '0');
      syncAutoRefresh();
      toast(S.autoRefresh ? '실시간 자동갱신을 켰습니다 (15초)' : '실시간 자동갱신을 껐습니다');
      if (S.autoRefresh) { loadRank(); loadScan(); }
    });
    var bs = $('#rankSort');
    if (bs) bs.addEventListener('click', function (e) {
      var b = e.target.closest('[data-sort]');
      if (!b) return;
      S.rankSort = b.dataset.sort;
      $$('#rankSort [data-sort]').forEach(function (x) { x.classList.toggle('on', x === b); });
      if (S.watchOnly) { refreshWatchLive().then(function () { renderRank(); }); renderRank(); return; }
      loadRank();
    });
    var pg = $('#rankPage');
    if (pg) pg.addEventListener('click', function (e) {
      var b = e.target.closest('[data-p]');
      if (!b) return;
      S.rankPage = Number(b.dataset.p);
      $$('#rankPage [data-p]').forEach(function (x) { x.classList.toggle('on', x === b); });
      renderRank();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  /* ───────────── news ───────────── */
  function newsItem(n) {
    return '<a class="news" href="' + esc(n.url || '#') + '" target="_blank" rel="noopener">' +
      '<div class="news-h"><span>' + esc(n.office || '뉴스') + '</span><span class="dim">·</span><span>' + esc(n.when || '') + '</span></div>' +
      '<div class="news-t">' + esc(n.title) + '</div>' +
      (n.summary ? '<div class="news-s">' + esc(n.summary) + '</div>' : '') +
      '<div class="news-tags">' +
        (n.tags || []).map(function (t) { return '<span class="chip amber">#' + esc(t) + '</span>'; }).join('') +
        (n.affects || []).map(function (a) { return '<span class="chip chip-btn" data-sym="' + esc(a.symbol) + '">' + esc(a.name) + ' ↗</span>'; }).join('') +
      '</div>' +
    '</a>';
  }

  function renderNews() {
    var d = S.news;
    var feed = $('#newsFeed');
    if (!d) return;
    var f = S.newsFilter;
    var items = (d.items || []).filter(function (n) {
      if (S.mktFilter !== 'all') {
        var hitM = (n.affects || []).some(function (a) { return a.market === S.mktFilter; });
        if (!hitM) return false;
      }
      if (f === 'all') return true;
      if (f === 'kr') return (n.affects || []).some(function (a) { return a.market === 'KR'; });
      if (f === 'us') return (n.affects || []).some(function (a) { return a.market === 'US'; });
      return (n.tags || []).indexOf(f) >= 0;
    });
    $('#newsAsOf').textContent = d.asOf ? '기준 ' + d.asOf : '';
    feed.innerHTML = items.length ? items.map(newsItem).join('') :
      '<div class="panel-pad muted sm">해당 조건의 뉴스가 없습니다. 다른 필터를 눌러 보세요.</div>';
    $$('.news [data-sym]', feed).forEach(function (el) {
      el.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        S.symbol = el.dataset.sym;
        showView('chart');
        loadReport(S.symbol);
      });
    });
  }

  $('#newsFilters').addEventListener('click', function (e) {
    var b = e.target.closest('[data-f]');
    if (!b) return;
    S.newsFilter = b.dataset.f;
    $$('#newsFilters .chip-btn').forEach(function (x) { x.classList.toggle('on', x === b); });
    renderNews();
  });

  /* ───────────── search ───────────── */
  function buildQuick() {
    var picks = ['005930', '000660', '012450', 'NVDA', 'SOXL', 'TSLA', 'MU', 'USAR'];
    var list = S.universe.filter(function (u) { return mktOk(u.market); });
    var shown = picks.map(function (s) { return list.filter(function (x) { return x.symbol === s; })[0]; }).filter(Boolean);
    if (shown.length < 4) shown = list.slice(0, 8);
    $('#quickChips').innerHTML = shown.map(function (u) {
      return '<button class="chip chip-btn" data-sym="' + u.symbol + '">' +
        (u.market === 'KR' ? '🇰🇷 ' : '🇺🇸 ') + esc(u.name) + '</button>';
    }).join('');
    $$('#quickChips .chip-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        S.symbol = b.dataset.sym;
        if (S.view !== 'chart') showView('chart');
        loadReport(S.symbol);
      });
    });
  }

  function searchMatches(q) {
    var base = S.universe.filter(function (u) { return mktOk(u.market); });
    q = (q || '').trim().toLowerCase();
    if (!q) return base.slice(0, 8);
    return base.filter(function (u) {
      return u.name.toLowerCase().indexOf(q) >= 0 || u.symbol.toLowerCase().indexOf(q) >= 0 ||
        (u.sector || '').toLowerCase().indexOf(q) >= 0;
    }).slice(0, 8);
  }

  function renderSuggest(q) {
    var box = $('#suggest');
    var list = searchMatches(q);
    box.hidden = false;
    if (!list.length) {
      box.innerHTML = '<div class="sg" style="cursor:default">일치하는 종목이 없습니다. 6자리 코드나 미국 티커를 직접 입력해 보세요.</div>';
      return;
    }
    box.innerHTML = list.map(function (u) {
      return '<div class="sg" data-sym="' + esc(u.symbol) + '">' +
        '<span>' + esc(u.name) + '</span>' +
        '<span class="chip" style="font-size:9px;padding:1px 4px">' + u.market + '</span>' +
        '<span class="sg-code">' + esc(u.symbol) + '</span></div>';
    }).join('');
    $$('.sg', box).forEach(function (el) {
      el.addEventListener('click', function () {
        box.hidden = true;
        $('#searchInput').value = '';
        S.symbol = el.dataset.sym;
        if (S.view !== 'chart') showView('chart');
        loadReport(S.symbol);
      });
    });
  }

  var si = $('#searchInput');
  si.addEventListener('input', function () { renderSuggest(si.value); });
  si.addEventListener('focus', function () { renderSuggest(si.value); });
  si.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      doSearch();
    }
  });
  $('#btnSearch').addEventListener('click', doSearch);
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.search-wrap')) $('#suggest').hidden = true;
  });
  function doSearch() {
    var q = si.value.trim();
    if (!q) return;
    $('#suggest').hidden = true;
    S.symbol = q;
    if (S.view !== 'chart') showView('chart');
    loadReport(q);
    si.blur();
  }

  /* ───────────── report ───────────── */
  function loadReport(sym, record) {
    if (!sym) return;
    if (LockUI.isLocked()) return;
    if (S._inflight === sym) return;
    S._inflight = sym;
    busy(true);
    var body = $('#chartBody');
    if (!S.report || S.report.symbol !== sym) {
      body.innerHTML = '<div class="panel panel-pad"><div class="row" style="gap:10px"><div class="grow">' +
        '<div class="skel" style="height:14px;width:40%"></div>' +
        '<div class="skel" style="height:30px;width:60%;margin-top:10px"></div></div></div>' +
        '<div class="skel" style="height:180px;margin-top:14px"></div>' +
        '<div class="xs dim" style="margin-top:10px">실제 시세·지표를 계산하는 중입니다…</div></div>';
    }
    getJSON('api/analyze?symbol=' + encodeURIComponent(sym)).then(function (r) {
      busy(false);
      S._inflight = '';
      if (!r || r.ok === false) {
        body.innerHTML = '<div class="err"><b>분석할 수 없습니다.</b><br>' + esc((r && r.error) || '데이터를 불러오지 못했습니다.') +
          '<div style="margin-top:10px"><button class="btn ghost sm" id="retryBtn">다시 시도</button></div></div>' +
          (r && r.suggestion ? '<div class="panel panel-pad" style="margin-top:10px"><div class="xs dim" style="margin-bottom:6px">지원 종목 예시</div><div class="row wrap" style="gap:6px">' +
            r.suggestion.map(function (u) { return '<button class="chip chip-btn" data-sym="' + esc(u.symbol) + '">' + esc(u.name) + '</button>'; }).join('') + '</div></div>' : '');
        var rb = $('#retryBtn');
        if (rb) rb.addEventListener('click', function () { loadReport(sym); });
        $$('#chartBody [data-sym]').forEach(function (b) {
          b.addEventListener('click', function () { S.symbol = b.dataset.sym; loadReport(S.symbol); });
        });
        return;
      }
      S.report = r;
      S.symbol = r.symbol;
      localStorage.setItem('cs.symbol', r.symbol);
      /* 최근 본 종목 + 관심종목의 마지막 확인 값 갱신 (이 브라우저에만 저장) */
      var seen = {
        symbol: r.symbol, market: r.market, name: r.name,
        price: r.price, changePct: r.changePct,
        score: (r.diag || {}).score, signal: (r.diag || {}).signal,
        surgeOn: !!(r.surge && r.surge.on)
      };
      /* 자동으로 열린 기본 종목(첫 화면·새로고침)은 '최근 본 종목'에 넣지 않는다.
         이용자가 검색·순위·칩으로 직접 고른 종목만 기록한다. */
      if (record !== false) pushRecent(seen);
      touchWatch(seen);
      S.aiText = ''; S.aiState = 'idle'; S.aiErr = '';
      $('#v-chart').scrollTop = 0;
      renderReport(r);
      if (S.view === 'strategy') renderStrategy();
    }).catch(function (e) {
      busy(false);
      S._inflight = '';
      body.innerHTML = '<div class="err">네트워크 오류로 분석을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.<br><span class="dim xs">' + esc(e.message) + '</span></div>';
    });
  }

  function indicatorTiles(r) {
    var ind = r.ind || {};
    var tiles = [];
    tiles.push({ k: 'RSI (14)', v: numTx(ind.rsi, 1), s: ind.rsi == null ? '' : (ind.rsi >= 70 ? '과열' : ind.rsi <= 30 ? '침체' : '중립') });
    tiles.push({ k: '20일선 이격', v: (ind.deviation == null ? '–' : (ind.deviation > 0 ? '+' : '') + numTx(ind.deviation, 1) + '%'), s: ind.deviation == null ? '' : (Math.abs(ind.deviation) > 8 ? '과열/침체' : '적정') });
    tiles.push({ k: '거래량 비율', v: ind.volumeRatio == null ? '–' : numTx(ind.volumeRatio, 2) + '배', s: ind.volumeRatio == null ? '' : (ind.volumeRatio >= 1.5 ? '수급 유입' : ind.volumeRatio < 0.7 ? '위축' : '평균') });
    tiles.push({ k: 'MACD 히스토', v: ind.macdHist == null ? '–' : numTx(ind.macdHist, 2), s: ind.macdHist == null ? '' : (ind.macdHist > 0 ? '상승 모멘텀' : '하락 모멘텀') });
    tiles.push({ k: 'ATR (14)', v: priceTx(ind.atr, r.market), s: '변동성' });
    tiles.push({ k: '이동평균 배열', v: (ind.maAlign || '–'), s: '5·20·60일' });
    return '<div class="grid3">' + tiles.map(function (t) {
      return '<div class="kv"><div class="kv-k">' + esc(t.k) + '</div><div class="kv-v">' + esc(t.v) + '</div><div class="kv-s">' + esc(t.s) + '</div></div>';
    }).join('') + '</div>';
  }

  function rangeBar(r) {
    var lo = (r.ind && r.ind.low52), hi = (r.ind && r.ind.high52);
    if (lo == null || hi == null || hi <= lo) return '';
    var pos = Math.max(0, Math.min(100, ((r.price - lo) / (hi - lo)) * 100));
    return '<div class="kv" style="margin-top:8px"><div class="kv-k">52주 범위</div>' +
      '<div class="bar" style="margin-top:8px"><i style="left:0;width:100%;background:linear-gradient(90deg,var(--down),var(--panel-3) 45%,var(--up))"></i></div>' +
      '<div class="row" style="margin-top:4px"><span class="kv-s">' + priceTx(lo, r.market) + '</span>' +
      '<span class="kv-s" style="margin-left:auto;position:relative;color:var(--amber)">현재 ' + numTx(pos, 0) + '%</span>' +
      '<span class="kv-s" style="margin-left:auto">' + priceTx(hi, r.market) + '</span></div></div>';
  }

  function fundRows(r) {
    if (!r.fund || !r.fund.length) return '<div class="muted sm">기본적 지표를 제공하지 않는 종목입니다.</div>';
    return '<div class="grid2">' + r.fund.map(function (f) {
      return '<div class="kv"><div class="kv-k">' + esc(f.k) + (f.sub ? ' <span class="dim" style="font-size:9px">' + esc(f.sub) + '</span>' : '') +
        '</div><div class="kv-v" style="font-size:14px">' + esc(f.v) + '</div></div>';
    }).join('') + '</div>';
  }

  function flowTable(r) {
    if (r.market !== 'KR') {
      return '<div class="panel-pad muted sm">미국 종목은 네이버 금융에서 개인별 수급(외국인·기관 순유입)을 제공하지 않습니다. ' +
        '대신 거래량 비율과 추세로 수급 강도를 판단합니다.</div>';
    }
    if (!r.flow || !r.flow.length) return '<div class="panel-pad muted sm">수급 데이터가 없습니다.</div>';
    return '<table class="tbl"><thead><tr><th>일자</th><th>외국인</th><th>기관</th><th>개인</th><th>외인율</th></tr></thead><tbody>' +
      r.flow.map(function (f) {
        function cell(v) {
          var c = v == null ? 'flat' : v > 0 ? 'up' : 'down';
          return '<td class="' + c + '">' + (v == null ? '–' : (v > 0 ? '+' : '') + volTx(v)) + '</td>';
        }
        var ds = String(f.d || '');
        var dlab = /^\d{8}$/.test(ds) ? ds.slice(4, 6) + '/' + ds.slice(6, 8) : ds;
        return '<tr><td class="dim">' + esc(dlab) + '</td>' +
          cell(f.foreign) + cell(f.organ) + cell(f.individual) +
          '<td class="dim">' + esc(f.foreignRate || '–') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function newsListMini(r) {
    if (!r.news || !r.news.length) return '<div class="panel-pad muted sm">최근 관련 뉴스가 없습니다.</div>';
    return r.news.slice(0, 4).map(newsItem).join('');
  }

  /* ── 4대 종합 점수판 ─────────────────────────────────────── */
  function scoreBoardHTML(r) {
    var sc = r.scores || null;
    var surge = r.surge || null;
    var defs = [
      { k: 'company', icon: '🏢', name: '기업적 가치', col: 'var(--up)' },
      { k: 'invest', icon: '💎', name: '주식투자적 가치', col: 'var(--amber)' },
      { k: 'chart', icon: '📊', name: '차트적 흐름', col: 'var(--ok)' },
      { k: 'momentum', icon: '⚡', name: '이슈·모멘텀', col: 'var(--surge)' }
    ];
    var total = sc ? sc.total : null;
    var cells = defs.map(function (d) {
      var v = sc ? sc[d.k] : null;
      var note = (sc && sc.notes && sc.notes[d.k] || []).join(' · ');
      return '<div class="sc-card"><div class="sc-k">' + d.icon + ' ' + d.name + '</div>' +
        '<div class="sc-v" style="color:' + (v == null ? 'var(--tx-3)' : d.col) + '">' + (v == null ? '–' : v) + '<small>/100</small></div>' +
        '<div class="sc-bar"><i style="width:' + Math.max(2, Math.min(100, v || 0)) + '%;background:' + d.col + '"></i></div>' +
        (note ? '<div class="sc-note">' + esc(note) + '</div>' : '') + '</div>';
    }).join('');
    var tlabel = total == null ? '' : (total >= 75 ? '매우 양호' : total >= 60 ? '양호' : total >= 45 ? '혼조' : '주의');
    return '<div class="panel panel-pad" style="margin-top:10px">' +
      '<div class="row" style="margin-bottom:9px"><div class="grow">' +
      '<div class="sec-title">4대 종합 점수</div>' +
      '<div class="xs dim">기업·투자·차트·모멘텀을 각각 0~100으로 본 점수입니다</div></div>' +
      (surge ? '<span class="badge-surge">🟣 급등 ' + numTx(surge.score, 0) + '</span>' : '') + '</div>' +
      '<div class="scoreboard">' + cells +
      '<div class="sc-total"><div class="big">' + (total == null ? '–' : total) + '</div>' +
      '<div class="grow"><div class="b sm">종합 점수 · ' + esc(tlabel) + '</div>' +
      '<div class="xs dim">기업 30% · 투자 25% · 차트 25% · 모멘텀 20% 가중</div></div>' +
      '<span class="chip ' + ((r.diag || {}).signal === 'up' ? 'up' : (r.diag || {}).signal === 'risk' ? 'down' : '') + '">' +
      esc((r.diag || {}).label || '') + '</span></div>' +
      '</div></div>';
  }

  /* ── 차트 패널 (툴바 + OHLCV + 캔버스) ─────────────────── */
  var PERIODS = [['MIN', '분(당일)'], ['D', '일'], ['W', '주'], ['M', '월']];
  var CH_INDS = [['ma5', 'MA5'], ['ma20', 'MA20'], ['ma60', 'MA60'], ['ma120', 'MA120'],
                 ['bb', '볼린저'], ['vp', '매물대'], ['ichi', '일목'], ['vol', '거래량'],
                 ['rsi', 'RSI'], ['macd', 'MACD']];
  var DRAW_MODES = [['cross', '십자선'], ['hline', '📏 수평 가격선'], ['trend', '📐 추세선'],
                    ['fib', '📊 피보나치'], ['erase', '🗑 지우기']];

  function chartPanelHTML(r) {
    var per = Chart.getPeriod();
    var html = '<div class="panel" style="margin-top:10px">' +
      '<div class="row" style="padding:11px 12px 4px"><div class="grow">' +
        '<div class="sec-title">차트 · ' + (per === 'MIN' ? '당일 분봉' : per === 'W' ? '주봉' : per === 'M' ? '월봉' : '일봉') + '</div>' +
        '<div class="xs dim">드래그로 이동 · 휠/핀치·＋−로 확대 · 툴바로 선 긋기</div></div>' +
        '<div class="row" style="gap:4px">' +
          '<button class="ch-btn" id="chZoomOut" aria-label="축소">－</button>' +
          '<button class="ch-btn" id="chZoomIn" aria-label="확대">＋</button>' +
          '<button class="ch-btn" id="chReset">맞춤</button>' +
        '</div></div>' +
      '<div class="ch-tools">' +
        '<div class="ch-row" id="periodBox"><span class="ch-lbl">주기</span>' +
          PERIODS.map(function (p) {
            return '<button class="ch-btn ' + (Chart.getPeriod() === p[0] ? 'on' : '') + '" data-p="' + p[0] + '">' + p[1] + '</button>';
          }).join('') + '</div>' +
        '<div class="ch-row" id="drawBox"><span class="ch-lbl">그리기</span>' +
          DRAW_MODES.map(function (m) {
            return '<button class="ch-btn ' + (Chart.getMode() === m[0] ? 'on' : '') + (m[0] === 'erase' ? ' warn' : '') + '" data-m="' + m[0] + '">' + m[1] + '</button>';
          }).join('') +
          '<button class="ch-btn" id="chClear">전체 지우기</button></div>' +
        '<div class="ch-row" id="indBox"><span class="ch-lbl">지표</span>' +
          CH_INDS.map(function (p) {
            return '<button class="ch-btn ' + (Chart.get(p[0]) ? 'on' : '') + '" data-i="' + p[0] + '">' + p[1] + '</button>';
          }).join('') + '</div>' +
      '</div>' +
      '<div class="draw-tip" id="drawTip" hidden></div>' +
      '<div class="ohlcv-bar" id="ohlcvBar">차트를 누르면 그 봉의 시·고·저·종·거래량이 표시됩니다</div>' +
      '<div class="chart-wrap"><div class="chart-host" id="chartHost"></div></div>' +
      '<div class="chart-hint" id="chartHint">🟣 그린 선은 종목별로 이 기기에 저장됩니다 · 아래 <b>물타기 계산기</b>에서 새 평단과 본전 등락률을 바로 볼 수 있어요.</div>' +
    '</div>';
    return html;
  }

  /* ── 물타기 계산기 ─────────────────────────────────────── */
  function calcStore(sym) {
    try { return JSON.parse(localStorage.getItem('cs.avg.' + sym) || '{}') || {}; } catch (e) { return {}; }
  }
  function calcSave(sym, v) {
    try { localStorage.setItem('cs.avg.' + sym, JSON.stringify(v)); } catch (e) {}
  }
  function numIn(v) {
    var n = Number(String(v == null ? '' : v).replace(/[^\d.\-]/g, ''));
    return isNaN(n) ? 0 : n;
  }
  function calcHTML(r) {
    var st = calcStore(r.symbol);
    var addPrice = st.addPrice != null ? st.addPrice : r.price;
    var mode = st.mode || 'qty';
    return '<div class="panel panel-pad" style="margin-top:10px">' +
      '<div class="row" style="margin-bottom:8px"><div class="grow">' +
        '<div class="sec-title">물타기 계산기</div>' +
        '<div class="xs dim">현재가 ' + priceTx(r.price, r.market) + ' 자동 반영 · 종목별로 저장됩니다</div></div>' +
        '<div class="seg2" id="calcMode" style="width:132px">' +
          '<button data-m="qty" class="' + (mode === 'qty' ? 'on' : '') + '">수량</button>' +
          '<button data-m="amt" class="' + (mode === 'amt' ? 'on' : '') + '">금액</button>' +
        '</div></div>' +
      '<div class="calc-grid">' +
        '<div class="calc-f"><label>보유 평단</label><input class="input" id="cAvg" inputmode="decimal" value="' + (st.avg != null ? st.avg : '') + '" placeholder="예: 72,000"></div>' +
        '<div class="calc-f"><label>보유 수량</label><input class="input" id="cQty" inputmode="decimal" value="' + (st.qty != null ? st.qty : '') + '" placeholder="예: 30"></div>' +
        '<div class="calc-f"><label>추가 진입가</label><input class="input" id="cAddP" inputmode="decimal" value="' + (addPrice != null ? addPrice : '') + '"></div>' +
        '<div class="calc-f"><label id="cAddLbl">' + (mode === 'qty' ? '추가 수량' : '추가 금액') + '</label><input class="input" id="cAddQ" inputmode="decimal" value="' + (st.addQ != null ? st.addQ : '') + '" placeholder="' + (mode === 'qty' ? '예: 20' : '예: 1,000,000') + '"></div>' +
      '</div>' +
      '<div class="calc-out" id="calcOut"></div>' +
      '<div class="calc-note">새 평균단가 = (보유 평단×보유 수량 + 추가 진입가×추가 수량) ÷ 총 수량. <b>본전까지 필요한 등락률</b>은 현재가에서 새 평균단가까지의 거리입니다. 참고용 계산이며 투자 판단의 근거가 아닙니다.</div>' +
    '</div>';
  }

  function calcRender(r) {
    var out = $('#calcOut');
    if (!out) return;
    var sym = r.symbol;
    var avg = numIn($('#cAvg').value), qty = numIn($('#cQty').value);
    var addP = numIn($('#cAddP').value), addV = numIn($('#cAddQ').value);
    var mode = ($('#calcMode .on') || {}).dataset ? $('#calcMode .on').dataset.m : 'qty';
    var addQty = mode === 'amt' ? (addP > 0 ? addV / addP : 0) : addV;
    var price = r.price;
    calcSave(sym, { avg: $('#cAvg').value, qty: $('#cQty').value, addPrice: $('#cAddP').value,
                    addQ: $('#cAddQ').value, mode: mode });

    if (!qty || !avg) {
      out.innerHTML = '<div class="kv" style="grid-column:1/-1"><div class="kv-k">계산 준비</div>' +
        '<div class="kv-v" style="font-size:13px">보유 평단과 보유 수량을 입력하세요</div>' +
        '<div class="kv-s">추가 진입가·수량을 넣으면 새 평단과 본전 등락률이 즉시 계산됩니다</div></div>';
      return;
    }
    var newQty = qty + addQty;
    var invested = avg * qty + addP * addQty;
    var newAvg = newQty > 0 ? invested / newQty : avg;
    var pl = price && newAvg ? (price - newAvg) / newAvg * 100 : null;
    var be = price && newAvg ? (newAvg - price) / price * 100 : null;
    function cell(k, v, sub, cls) {
      return '<div class="kv"><div class="kv-k">' + k + '</div><div class="kv-v ' + (cls || '') + '">' + v + '</div>' +
        '<div class="kv-s">' + esc(sub || '') + '</div></div>';
    }
    out.innerHTML =
      cell('새 평균단가', priceTx(newAvg, r.market), '기존 ' + priceTx(avg, r.market), '') +
      cell('총 보유 수량', (newQty % 1 ? newQty.toFixed(2) : newQty.toLocaleString('ko-KR')) + '주',
           addQty > 0 ? '+' + (addQty % 1 ? addQty.toFixed(2) : addQty.toLocaleString('ko-KR')) + '주 추가' : '추가 없음') +
      cell('총 투자 금액', priceTx(invested, r.market), '추가분 ' + priceTx(addP * addQty, r.market)) +
      cell('현재가 기준 평가손익', pl == null ? '–' : pctTx(pl), '현재가 ' + priceTx(price, r.market), dirCls(pl)) +
      cell('본전까지 필요한 등락률', be == null ? '–' : pctTx(be), be != null && be <= 0 ? '이미 본전 위' : '현재가 → 새 평단', be != null && be > 0 ? 'up' : 'down');
  }

  /* ── 기업 개요 · 재무제표 · 밸류 판독 ───────────────────── */
  function finTbl(block, market) {
    if (!block || !block.periods || !block.periods.length) {
      return '<div class="muted sm">재무제표 공개가 제한된 종목입니다(ETF·신규 상장 등).</div>';
    }
    var per = block.periods.slice(-4);
    var rows = ['매출액', '영업이익', '당기순이익', '영업이익률', 'ROE', '부채비율'];
    var body = rows.filter(function (k) { return block.rows[k]; }).map(function (k) {
      var pctRow = /률|ROE|비율/.test(k);
      var cells = per.map(function (p) {
        var v = block.rows[k][p.key];
        var tx = v == null ? '–' : (pctRow ? Number(v).toFixed(1) + '%' : Number(v).toLocaleString('ko-KR', { maximumFractionDigits: pctRow ? 1 : 0 }));
        var neg = v != null && v < 0 ? ' neg' : '';
        return '<td class="' + neg + '">' + tx + '</td>';
      }).join('');
      return '<tr><td>' + esc(k) + '</td>' + cells + '</tr>';
    }).join('');
    return '<div class="tbl-scroll"><table class="fin-tbl"><thead><tr><th>항목</th>' +
      per.map(function (p) { return '<th>' + esc(p.title) + (p.consensus ? ' (예상)' : '') + '</th>'; }).join('') +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="xs dim" style="margin-top:5px">단위 ' + esc(block.unit || '') + ' · 네이버 금융 공개 재무제표</div>';
  }

  function valuationHTML(r) {
    var v = r.valuation;
    if (!v) return '<div class="muted sm">밸류에이션 지표가 부족해 판독을 보류했습니다.</div>';
    return '<div class="val-head"><span class="val-badge ' + esc(v.color) + '">' + esc(v.label) + '</span>' +
      '<span class="xs dim">판독 점수 ' + numTx(v.score, 0) + '/100</span>' +
      '<span class="chip" style="margin-left:auto">52주 위치 ' + (r.pos52 == null ? '–' : r.pos52 + '%') + '</span></div>' +
      '<div class="val-metrics">' + (v.metrics || []).map(function (m) {
        return '<div class="kv"><div class="kv-k">' + esc(m.k) + '</div><div class="kv-v">' + esc(m.v) + '</div><div class="kv-s">' + esc(m.grade) + '</div></div>';
      }).join('') + '</div>' +
      '<ul class="bullets" style="margin-top:10px">' + (v.reasons || []).map(function (t) {
        return '<li>' + esc(t) + '</li>';
      }).join('') + '</ul>';
  }

  function companyHTML(r) {
    var c = r.company || {};
    var ov = c.overview || r.description || '';
    var fin = (r.financials || {});
    return '<div class="sec-head"><span class="sec-idx">A</span><span class="sec-title">기업 개요 · 재무</span><span class="sec-note">COMPANY</span></div>' +
      '<div class="panel panel-pad">' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
          '<span class="chip amber">' + esc(c.exchange || (r.market === 'KR' ? '한국' : '미국')) + '</span>' +
          (r.sector ? '<span class="chip">' + esc(r.sector) + '</span>' : '') +
          (r.fund && r.fund.length ? '<span class="chip">' + esc((r.fund[0] || {}).v || '') + '</span>' : '') +
        '</div>' +
        '<div class="company-body">' + (ov ? esc(ov) : '기업 개요가 제공되지 않는 종목입니다.') + '</div>' +
        '<div class="admin-sep" style="margin:14px 0 8px"><span>재무제표</span></div>' +
        finTbl(fin.annual, r.market) +
        (fin.quarter && fin.quarter.periods && fin.quarter.periods.length
          ? '<div class="admin-sep" style="margin:14px 0 8px"><span>분기 실적</span></div>' + finTbl(fin.quarter, r.market)
          : '') +
      '</div>' +
      '<div class="sec-head"><span class="sec-idx">B</span><span class="sec-title">저평가 · 적정 · 고평가 판독</span><span class="sec-note">VALUATION</span></div>' +
      '<div class="panel panel-pad">' + valuationHTML(r) + '</div>' +
      '<div class="sec-head"><span class="sec-idx">C</span><span class="sec-title">AI 종합 기업 평가</span><span class="sec-note">AI REPORT</span></div>' +
      '<div class="ai-box">' +
        '<div class="row" style="gap:6px;margin-bottom:8px">' +
          '<span class="chip ' + (keyPresent() ? 'ok' : '') + '">' + (keyPresent() ? '키 연결됨 · ' + S.provider : '키 없음 · 규칙 기반 즉시 생성') + '</span>' +
          '<button class="chip chip-btn" id="coKeyBtn" style="margin-left:auto">키 설정</button>' +
        '</div>' +
        '<button class="btn" id="coRun" style="width:100%">AI 종합 기업 평가 생성</button>' +
        '<div id="coOut" style="margin-top:10px">' + (r.report ? '<div class="ai-out">' + esc(r.report) + '</div>' : '') + '</div>' +
        '<div class="xs dim" style="margin-top:8px;line-height:1.6">키가 없어도 위에 규칙 기반 종합 평가가 바로 표시됩니다. 키를 넣으면 같은 데이터로 더 깊은 문장 평가를 만듭니다.</div>' +
      '</div>';
  }

  /* ── 추정 매집 평단가(거래량 가중) 카드 ─────────────────────── */
  function whaleCardHTML(r) {
    var w = r.whaleAvgPrice;
    if (!w || w.vwap20 == null) return '';
    function devTx(d) {
      if (d == null || isNaN(d)) return '<span class="dim">–</span>';
      var cls = d > 0 ? 'up' : (d < 0 ? 'down' : 'flat');
      var tx = d > 0 ? '현재가 +' + Math.abs(d).toFixed(1) + '% 위'
        : (d < 0 ? '현재가 -' + Math.abs(d).toFixed(1) + '% 아래' : '현재가와 같음');
      return '<span class="' + cls + '">' + tx + '</span>';
    }
    function cell(k, v, d, sub) {
      return '<div class="whale-cell"><div class="whale-k">' + esc(k) + '</div>' +
        '<div class="whale-v">' + priceTx(v, r.market) + '</div>' +
        '<div class="whale-d">' + devTx(d) + '</div>' +
        (sub ? '<div class="whale-s">' + esc(sub) + '</div>' : '') + '</div>';
    }
    var big = w.bigBar || {};
    return '<div class="sec-head"><span class="sec-idx">02-1</span><span class="sec-title">추정 매집 평단가</span><span class="sec-note">거래량 가중 분석</span></div>' +
      '<div class="panel panel-pad whale-panel">' +
        '<div class="whale-head">현재가 ' + priceTx(r.price, r.market) + ' 기준 · 최근 ' + (w.window || 60) + '일 일봉의 거래량 가중치로 계산한 통계 추정치입니다.</div>' +
        '<div class="whale-grid">' +
          cell('20일 거래량 가중 평단가', w.vwap20, w.dev20, '단기 매집 흐름') +
          cell('60일 매집 추정 평단가', w.vwap60, w.dev60, '중기 누적 거래 단가') +
          cell('최대 거래량 집중 가격대(POC)', w.poc, w.devPoc,
               (w.pocLow != null && w.pocHigh != null) ? priceTx(w.pocLow, r.market) + ' ~ ' + priceTx(w.pocHigh, r.market) : '') +
        '</div>' +
        (big.price != null
          ? '<div class="whale-big">최대 거래량 봉 ' + esc(big.d || '-') + ' · 중심가 ' + priceTx(big.price, r.market) +
            ' · 60일 거래량의 ' + numTx(big.sharePct, 1) + '%</div>'
          : '') +
        '<div class="whale-note">※ ' + esc(w.note || '') + '</div>' +
      '</div>';
  }

  function renderReport(r) {
    var c = dirCls(r.changePct);
    var statusTx = (r.status === 'OPEN' || r.status === '장중') ? '장중' : '장마감';
    var html = '';

    html += '<div class="panel">' +
      '<div class="quote">' +
        '<div class="grow">' +
          '<div class="q-name">' + esc(r.name) + starBtnHTML(r.symbol, 'star-btn') +
            '<span class="chip ' + (r.market === 'KR' ? '' : 'amber') + '">' + r.market + '</span>' +
            '<span class="chip ' + (statusTx === '장중' ? 'ok' : '') + '">' + statusTx + '</span>' +
            (r.surge && r.surge.on ? '<span class="badge-surge">🟣 실시간 급등 가능성 ' + numTx(r.surge.score, 0) + '</span>' : '') +
          '</div>' +
          '<div class="q-code">' + esc(r.symbol) + (r.sector ? ' · ' + esc(r.sector) : '') + '</div>' +
          '<div class="q-px ' + c + '">' + priceTx(r.price, r.market) + '</div>' +
          '<div class="q-chg ' + c + '">' + pctTx(r.changePct) + (r.change != null ? '  (' + (r.change > 0 ? '+' : '') + Number(r.change).toLocaleString('ko-KR') + ')' : '') + '</div>' +
        '</div>' +
        '<div>' +
          '<div class="q-meta"><span>거래량 ' + volTx(r.volume) + '</span><span>기준 ' + esc(timeTx(r.asOf) || r.quotedAt) + '</span></div>' +
          '<div class="chip amber" style="margin-top:8px">' + esc((r.diag || {}).label || '') + ' · ' + numTx((r.diag || {}).score, 0) + '점</div>' +
        '</div>' +
      '</div>' +
      (r.surge && r.surge.parts && r.surge.parts.length
        ? '<div style="padding:0 14px 8px" class="row wrap" style="gap:5px">' + r.surge.parts.map(function (p) {
            return '<span class="chip ' + (p.hit ? 'surge' : '') + '">' + esc(p.k) + ' ' + esc(p.v) + '</span>';
          }).join('') + '</div>' : '') +
    '</div>';

    html += scoreBoardHTML(r);
    html += chartPanelHTML(r);
    html += calcHTML(r);
    html += companyHTML(r);

    html += '<div class="chart-layout" style="margin-top:10px">' +
      '<div>' +
        '<div class="sec-head"><span class="sec-idx">02</span><span class="sec-title">기술적 지표</span><span class="sec-note">INDICATORS</span></div>' +
        indicatorTiles(r) + rangeBar(r) + whaleCardHTML(r) +
        '<div class="sec-head"><span class="sec-idx">03</span><span class="sec-title">기본적 지표</span><span class="sec-note">FUNDAMENTALS</span></div>' +
        '<div class="panel panel-pad">' + fundRows(r) + '</div>' +
      '</div>' +
      '<div>' +
        '<div class="sec-head"><span class="sec-idx">04</span><span class="sec-title">수급</span><span class="sec-note">FLOW</span></div>' +
        '<div class="panel">' + flowTable(r) + '</div>' +
        '<div class="sec-head"><span class="sec-idx">05</span><span class="sec-title">최신 이슈</span><span class="sec-note">NEWS</span></div>' +
        '<div class="panel">' + newsListMini(r) + '</div>' +
        (r.research && r.research.length ? '<div class="sec-head"><span class="sec-idx">07</span><span class="sec-title">증권사 리포트</span></div>' +
          '<div class="panel">' + r.research.map(function (x) {
            return '<div class="panel-pad" style="border-bottom:1px solid var(--line);padding:10px 13px"><div class="xs dim">' + esc(x.broker || '') + ' · ' + esc(x.date || '') + '</div><div class="sm b" style="margin-top:2px">' + esc(x.title || '') + '</div></div>';
          }).join('') + '</div>' : '') +
      '</div>' +
    '</div>';

    html += '<div style="margin-top:12px" class="row">' +
      '<button class="btn grow" id="goStrategy">전략 · 기준선 보기 →</button>' +
      '<button class="btn ghost" id="promptAsk">캡틴에게 질문</button></div>';

    html += legalLine();
    html += '<div class="disclaimer">' + esc(DISCLAIMER) + '</div>';

    $('#chartBody').innerHTML = html;

    /* 종목명 옆 ☆/★ — 이 종목을 ⭐ 내 관심에 담기/빼기 */
    var qStar = $('#chartBody [data-star]');
    if (qStar) qStar.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggleWatch({ symbol: r.symbol, market: r.market, name: r.name, price: r.price, changePct: r.changePct,
        score: (r.diag || {}).score, signal: (r.diag || {}).signal, surgeOn: !!(r.surge && r.surge.on) });
    });

    /* 차트 툴바 */
    $('#periodBox').addEventListener('click', function (e) {
      var b = e.target.closest('[data-p]');
      if (!b) return;
      if (b.dataset.p === 'MIN' && r.market !== 'KR') { toast('미국 종목은 당일 분봉을 제공하지 않습니다.'); return; }
      Chart.setPeriod(b.dataset.p);
      $$('#periodBox [data-p]').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
    $('#indBox').addEventListener('click', function (e) {
      var b = e.target.closest('[data-i]');
      if (!b) return;
      var on = Chart.toggle(b.dataset.i);
      b.classList.toggle('on', !!on);
    });
    $('#drawBox').addEventListener('click', function (e) {
      var b = e.target.closest('[data-m]');
      if (!b) return;
      Chart.setMode(b.dataset.m);
      $$('#drawBox [data-m]').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
    $('#chZoomIn').addEventListener('click', function () { Chart.zoom(1); });
    $('#chZoomOut').addEventListener('click', function () { Chart.zoom(-1); });
    $('#chReset').addEventListener('click', function () { Chart.reset(); });
    $('#chClear').addEventListener('click', function () { Chart.clear(); });

    /* 물타기 계산기 */
    ['cAvg', 'cQty', 'cAddP', 'cAddQ'].forEach(function (id) {
      var el = $('#' + id);
      if (el) {
        el.addEventListener('input', function () { calcRender(r); });
        el.addEventListener('change', function () { calcRender(r); });
      }
    });
    $('#calcMode').addEventListener('click', function (e) {
      var b = e.target.closest('[data-m]');
      if (!b) return;
      $$('#calcMode button').forEach(function (x) { x.classList.toggle('on', x === b); });
      $('#cAddLbl').textContent = b.dataset.m === 'qty' ? '추가 수량' : '추가 금액';
      calcRender(r);
    });
    calcRender(r);

    /* AI 종합 기업 평가 */
    var coBtn = $('#coRun');
    if (coBtn) coBtn.addEventListener('click', function () { runCompanyAI(r); });
    var ckBtn = $('#coKeyBtn');
    if (ckBtn) ckBtn.addEventListener('click', openKey);

    $('#goStrategy').addEventListener('click', function () { showView('strategy'); });
    $('#promptAsk').addEventListener('click', function () { showView('help'); });

    $$('#chartBody .news [data-sym]').forEach(function (el) {
      el.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        S.symbol = el.dataset.sym; loadReport(S.symbol);
      });
    });

    Chart.report(r);
  }

  /* ═══════════════════════════════════════════════════════════════
     차트 엔진 — 업비트급 터치 인터랙션 + 영웅문 분석 도구
     · 좌우 드래그 팬 · 휠/핀치/버튼 줌 · 십자선 + 상단 OHLCV 바
     · 화면을 눌러 수평 가격선 · 추세선 · 피보나치 긋기 (종목별 저장)
     · 분(당일) · 일 · 주 · 월 + MA·볼린저·매물대·일목·거래량·RSI·MACD
     ═══════════════════════════════════════════════════════════════ */
  var Chart = (function () {
    var PK = 'cs.period', IK = 'cs.chartInd';
    var period = localStorage.getItem(PK) || 'D';
    var TOG = { ma5: 1, ma20: 1, ma60: 0, ma120: 0, bb: 0, vp: 0, ichi: 0, vol: 1, rsi: 1, macd: 1 };
    try {
      var saved = JSON.parse(localStorage.getItem(IK) || '{}');
      Object.keys(TOG).forEach(function (k) { if (k in saved) TOG[k] = saved[k] ? 1 : 0; });
    } catch (e) {}
    var mode = 'cross';
    var view = { start: 0, count: 90 };
    var pend = null;
    var ds = { symbol: '', items: [] };
    var geo = null, drag = null, pinch = null, ptrs = {}, raf = 0;

    /* ── 지표 수학 ─────────────────────────────────────────── */
    function sma(a, n) {
      var o = new Array(a.length).fill(null), s = 0;
      for (var i = 0; i < a.length; i++) {
        s += a[i];
        if (i >= n) s -= a[i - n];
        o[i] = i >= n - 1 ? s / n : null;
      }
      return o;
    }
    function ema(a, n) {
      var k = 2 / (n + 1), p = null, o = [];
      for (var i = 0; i < a.length; i++) { p = p == null ? a[i] : a[i] * k + p * (1 - k); o.push(p); }
      return o;
    }
    function rsi(a, n) {
      var o = new Array(a.length).fill(null);
      if (a.length < n + 1) return o;
      var g = 0, l = 0, i;
      for (i = 1; i <= n; i++) { var d = a[i] - a[i - 1]; if (d > 0) g += d; else l -= d; }
      g /= n; l /= n;
      o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
      for (i = n + 1; i < a.length; i++) {
        var dd = a[i] - a[i - 1];
        g = (g * (n - 1) + Math.max(dd, 0)) / n;
        l = (l * (n - 1) + Math.max(-dd, 0)) / n;
        o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
      }
      return o;
    }
    function boll(a, n, k) {
      var mid = sma(a, n), up = new Array(a.length).fill(null), lo = new Array(a.length).fill(null);
      for (var i = 0; i < a.length; i++) {
        if (mid[i] == null) continue;
        var s = 0;
        for (var j = i - n + 1; j <= i; j++) { s += (a[j] - mid[i]) * (a[j] - mid[i]); }
        var sd = Math.sqrt(s / n);
        up[i] = mid[i] + k * sd; lo[i] = mid[i] - k * sd;
      }
      return { mid: mid, up: up, lo: lo };
    }
    function macd(a) {
      var e12 = ema(a, 12), e26 = ema(a, 26), line = [], i;
      for (i = 0; i < a.length; i++) line.push(e12[i] - e26[i]);
      var sig = ema(line, 9), hist = [];
      for (i = 0; i < a.length; i++) hist.push(line[i] - sig[i]);
      return { line: line, sig: sig, hist: hist };
    }
    function ichimoku(bars) {
      var n = bars.length, tk = [], kj = [], sa = [], sb = [];
      function hh(i, p) {
        var mh = -Infinity, ml = Infinity;
        for (var j = Math.max(0, i - p + 1); j <= i; j++) {
          mh = Math.max(mh, bars[j].h || bars[j].c);
          ml = Math.min(ml, bars[j].l || bars[j].c);
        }
        return [mh, ml];
      }
      for (var i = 0; i < n; i++) {
        var a = i >= 8 ? hh(i, 9) : null, b = i >= 25 ? hh(i, 26) : null;
        tk.push(a ? (a[0] + a[1]) / 2 : null);
        kj.push(b ? (b[0] + b[1]) / 2 : null);
      }
      for (var j = 0; j < n + 26; j++) {
        var i1 = j - 26;
        sa.push(i1 >= 0 && tk[i1] != null && kj[i1] != null ? (tk[i1] + kj[i1]) / 2 : null);
        if (i1 >= 51) { var c = hh(i1, 52); sb.push((c[0] + c[1]) / 2); } else sb.push(null);
      }
      return { tk: tk, kj: kj, sa: sa, sb: sb };
    }
    function volProfile(bars, lo, hi, buckets) {
      var out = new Array(buckets).fill(0), span = (hi - lo) || 1;
      bars.forEach(function (b) {
        var h = b.h || b.c, l = b.l || b.c, v = b.v || 0;
        var i0 = Math.floor((l - lo) / span * buckets), i1 = Math.floor((h - lo) / span * buckets);
        i0 = Math.max(0, Math.min(buckets - 1, i0));
        i1 = Math.max(0, Math.min(buckets - 1, i1));
        var cnt = i1 - i0 + 1;
        for (var k = i0; k <= i1; k++) out[k] += v / cnt;
      });
      return out;
    }

    /* ── 주기 집계 ─────────────────────────────────────────── */
    function weekKey(d) {
      var t = new Date(String(d).slice(0, 10) + 'T00:00:00Z');
      if (isNaN(t.getTime())) return String(d);
      var day = (t.getUTCDay() + 6) % 7;
      t.setUTCDate(t.getUTCDate() - day + 3);
      var w1 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
      var wk = 1 + Math.round(((t - w1) / 86400000 - 3 + ((w1.getUTCDay() + 6) % 7)) / 7);
      return t.getUTCFullYear() + '-' + wk;
    }
    function aggregate(bars, p) {
      var out = [], cur = null, prevKey = '';
      bars.forEach(function (b) {
        var d = String(b.d || '');
        if (!d) return;
        var key = p === 'W' ? weekKey(d) : d.slice(0, 7);
        if (key !== prevKey) {
          if (cur) out.push(cur);
          cur = { d: d, o: b.o == null ? b.c : b.o, h: b.h == null ? b.c : b.h,
                  l: b.l == null ? b.c : b.l, c: b.c, v: b.v || 0 };
          prevKey = key;
        } else {
          cur.h = Math.max(cur.h, b.h == null ? b.c : b.h);
          cur.l = Math.min(cur.l, b.l == null ? b.c : b.l);
          cur.c = b.c;
          cur.v += (b.v || 0);
          cur.d = d;
        }
      });
      if (cur) out.push(cur);
      return out;
    }
    function seriesOf(r) {
      if (period === 'MIN') {
        return (r.minuteBars || []).map(function (b) {
          return { d: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
        });
      }
      var base = (r.bars || []).map(function (b) {
        return { d: b.d, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
      });
      return (period === 'W' || period === 'M') ? aggregate(base, period) : base;
    }
    function fmtD(d) {
      d = String(d || '');
      if (period === 'MIN') return d;
      if (period === 'M') return d.slice(2, 7).replace('-', '.');
      if (period === 'W') return d.slice(2, 10).replace(/-/g, '.');
      return d.slice(5).replace('-', '/');
    }

    /* ── 그린 선(수평·추세·피보나치) 저장 ───────────────── */
    function loadDraw(sym) {
      if (ds.symbol === sym) return ds.items;
      var items = [];
      try { items = JSON.parse(localStorage.getItem('cs.draw.' + sym) || '[]') || []; } catch (e) { items = []; }
      if (!Array.isArray(items)) items = [];
      ds = { symbol: sym, items: items };
      return items;
    }
    function saveDraw() {
      try { localStorage.setItem('cs.draw.' + ds.symbol, JSON.stringify(ds.items)); } catch (e) {}
    }
    function tipTx() {
      var el = $('#drawTip');
      if (!el) return;
      var t = { cross: '', hline: '차트에서 원하는 가격 위치를 눌러 <b>수평 가격선</b>을 그으세요.',
                trend: '두 점을 차례로 눌러 <b>추세선</b>을 그으세요.',
                fib: '두 점(시작·끝)을 눌러 <b>피보나치</b>를 그으세요.',
                erase: '지울 선을 눌러 <b>개별 삭제</b>합니다.' }[mode];
      el.hidden = !t;
      if (t) el.innerHTML = t + (pend ? ' — 첫 점이 찍혔습니다. 두 번째 점을 누르세요.' : '');
    }

    /* ── 상단 OHLCV 바 ─────────────────────────────────────── */
    function ohlcv(b, prev, r) {
      var el = $('#ohlcvBar');
      if (!el || !b) return;
      var chg = prev && prev.c ? (b.c - prev.c) / prev.c * 100 : ((b.o ? (b.c - b.o) / b.o * 100 : null));
      var cls = chg == null ? 'flat' : (chg > 0 ? 'up' : chg < 0 ? 'down' : 'flat');
      el.innerHTML =
        '<span class="d">' + esc(String(b.d)) + '</span>' +
        '<span>시 <b>' + priceTx(b.o, r.market) + '</b></span>' +
        '<span>고 <b>' + priceTx(b.h, r.market) + '</b></span>' +
        '<span>저 <b>' + priceTx(b.l, r.market) + '</b></span>' +
        '<span>종 <b class="' + cls + '">' + priceTx(b.c, r.market) + '</b></span>' +
        '<span class="' + cls + '">' + pctTx(chg) + '</span>' +
        '<span>량 <b>' + volTx(b.v) + '</b></span>';
    }

    /* ── 본체 ──────────────────────────────────────────────── */
    function draw() {
      var r = S.report, host = $('#chartHost');
      if (!r || !host) return;
      var list = seriesOf(r);
      if (period === 'MIN' && !list.length) {
        host.innerHTML = '<div class="muted sm" style="padding:16px 14px;line-height:1.7">' +
          (r.market === 'KR'
            ? '오늘 분봉이 아직 없습니다. 장 시작 전이거나 휴장일 수 있습니다. <b>일</b>을 눌러 일봉으로 보세요.'
            : '미국 종목은 당일 분봉을 제공하지 않습니다. <b>일</b>을 눌러 일봉으로 보세요.') + '</div>';
        return;
      }
      if (list.length < 3) {
        host.innerHTML = '<div class="muted sm" style="padding:16px 14px">차트를 그릴 봉이 부족합니다.</div>';
        return;
      }
      var n = list.length;
      view.count = Math.max(Math.min(12, n), Math.min(n, Math.round(view.count || 90)));
      view.start = Math.max(0, Math.min(n - view.count, Math.round(view.start || 0)));

      var W = Math.round(host.clientWidth || 0);
      if (!W) { host.innerHTML = ''; return; }
      var padL = 8, padR = 54, innerW = W - padL - padR;
      var forward = TOG.ichi ? 26 : 0;
      var slots = view.count + forward;
      var step = innerW / slots;
      var cw = Math.max(1, Math.min(11, step * 0.66));
      var top = 8, hPrice = 236;
      var gap = 6, axisH = 16;
      var hVol = TOG.vol ? 42 : 0, hRsi = TOG.rsi ? 40 : 0, hMacd = TOG.macd ? 40 : 0;
      var H = top + hPrice + (hVol ? gap + hVol : 0) + (hRsi ? gap + hRsi : 0) +
              (hMacd ? gap + hMacd : 0) + axisH + 4;

      var bars = list.slice(view.start, view.start + view.count);
      var closes = list.map(function (b) { return b.c; });
      var A = {
        ma5: TOG.ma5 ? sma(closes, 5) : null,
        ma20: TOG.ma20 ? sma(closes, 20) : null,
        ma60: TOG.ma60 ? sma(closes, 60) : null,
        ma120: TOG.ma120 ? sma(closes, 120) : null,
        bb: TOG.bb ? boll(closes, 20, 2) : null,
        ic: TOG.ichi ? ichimoku(list) : null,
        rsi: TOG.rsi ? rsi(closes, 14) : null,
        macd: TOG.macd ? macd(closes) : null
      };

      var lo = Infinity, hi = -Infinity;
      bars.forEach(function (b) {
        [b.h == null ? b.c : b.h, b.l == null ? b.c : b.l].forEach(function (v) {
          if (v == null) return;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        });
      });
      if (!isFinite(lo) || !isFinite(hi)) { host.innerHTML = '<div class="muted sm" style="padding:16px">표시할 가격이 없습니다.</div>'; return; }
      function take(arr) {
        if (!arr) return;
        for (var i = view.start; i < view.start + view.count && i < arr.length; i++) {
          var v = arr[i];
          if (v == null) continue;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
      take(A.ma5); take(A.ma20); take(A.ma60); take(A.ma120);
      if (A.bb) { take(A.bb.up); take(A.bb.lo); }
      if (A.ic) { take(A.ic.sa); take(A.ic.sb); }
      var pad = (hi - lo) * 0.06 || (hi * 0.01) || 1;
      lo -= pad; hi += pad;
      var range = (hi - lo) || 1;

      function x(i) { return padL + (i + 0.5) * step; }
      var yTop = top + 4, yBot = top + hPrice - 6;
      function y(v) { return yBot - ((v - lo) / range) * (yBot - yTop); }
      function priceAt(py) { return lo + (yBot - py) / (yBot - yTop) * range; }
      function pxFmt(v) {
        if (v == null) return '–';
        return r.market === 'US' ? Number(v).toFixed(2) : Math.round(v).toLocaleString('en-US');
      }

      var volTop = top + hPrice + gap;
      var maxVol = 1;
      bars.forEach(function (b) { if ((b.v || 0) > maxVol) maxVol = b.v || 0; });
      var rsiTop = volTop + (hVol ? hVol : 0) + (hVol ? gap : 0);
      var macdTop = rsiTop + (hRsi ? hRsi : 0) + (hRsi ? gap : 0);

      var svg = [];
      svg.push('<svg viewBox="0 0 ' + W + ' ' + (H) + '" width="' + W + '" height="' + H + '" class="chart-svg" role="img" aria-label="' + esc(r.name) + ' ' + (period === 'MIN' ? '분봉' : period === 'W' ? '주봉' : period === 'M' ? '월봉' : '일봉') + ' 차트">');

      /* 배경 그리드 + 오른쪽 가격축 */
      var ticks = 5;
      for (var g = 0; g <= ticks; g++) {
        var gv = lo + range * (g / ticks), gy = y(gv);
        svg.push('<line x1="' + padL + '" x2="' + (W - padR + 6) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '" stroke="var(--line)" stroke-width=".6" opacity=".55"/>');
        svg.push('<text x="' + (W - padR + 9) + '" y="' + (gy + 3).toFixed(1) + '" fill="var(--tx-3)" font-size="9" font-family="JetBrains Mono, monospace">' + pxFmt(gv) + '</text>');
      }

      /* 매물대 (가로 막대) */
      if (TOG.vp) {
        var buckets = 26;
        var prof = volProfile(bars, lo, hi, buckets);
        var pmax = Math.max.apply(null, prof) || 1;
        var maxBar = innerW * 0.34;
        for (var bi = 0; bi < buckets; bi++) {
          var share = prof[bi] / pmax;
          if (share < 0.04) continue;
          var bw = Math.max(1, share * maxBar);
          var by0 = yBot - ((bi + 0.94) / buckets) * (yBot - yTop);
          var bh = Math.max(1, (yBot - yTop) / buckets - 0.6);
          svg.push('<rect x="' + (W - padR - bw).toFixed(1) + '" y="' + by0.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" fill="var(--amber)" opacity="' + (0.06 + share * 0.18).toFixed(2) + '"/>');
        }
      }

      /* 일목균형표 구름대 */
      if (A.ic) {
        var up = [], dn = [];
        for (var i2 = 0; i2 < slots; i2++) {
          var idx = view.start + i2;
          var a2 = A.ic.sa[idx], b2 = A.ic.sb[idx];
          if (a2 == null || b2 == null) continue;
          var xx = x(i2);
          var yA = y(a2), yB = y(b2);
          var col = a2 >= b2 ? 'var(--up)' : 'var(--down)';
          svg.push('<rect x="' + (xx - step / 2).toFixed(1) + '" y="' + Math.min(yA, yB).toFixed(1) + '" width="' + Math.max(1, step).toFixed(1) + '" height="' + Math.max(0.8, Math.abs(yA - yB)).toFixed(1) + '" fill="' + col + '" opacity=".12"/>');
          if (idx >= view.start && idx < view.start + view.count) {
            up.push([i2, A.ic.tk[idx]]);
            dn.push([i2, A.ic.kj[idx]]);
          }
        }
        [['tk', '#f7b32b'], ['kj', '#43d7c0']].forEach(function (def) {
          var d0 = '', started = false;
          for (var k2 = 0; k2 < view.count; k2++) {
            var vv = A.ic[def[0]][view.start + k2];
            if (vv == null) continue;
            d0 += (started ? 'L' : 'M') + x(k2).toFixed(1) + ',' + y(vv).toFixed(1);
            started = true;
          }
          if (d0) svg.push('<path d="' + d0 + '" fill="none" stroke="' + def[1] + '" stroke-width=".9" opacity=".75"/>');
        });
      }

      /* 볼린저 */
      if (A.bb) {
        ['up', 'lo'].forEach(function (kk) {
          var d0 = '', started = false;
          for (var k3 = 0; k3 < view.count; k3++) {
            var vv = A.bb[kk][view.start + k3];
            if (vv == null) continue;
            d0 += (started ? 'L' : 'M') + x(k3).toFixed(1) + ',' + y(vv).toFixed(1);
            started = true;
          }
          if (d0) svg.push('<path d="' + d0 + '" fill="none" stroke="var(--amber)" stroke-width=".8" stroke-dasharray="3 3" opacity=".5"/>');
        });
      }

      /* 캔들 */
      bars.forEach(function (b, i) {
        var o = b.o == null ? b.c : b.o;
        var cl = (period === 'MIN' || period === 'D' || period === 'W' || period === 'M') ? b.c : b.c;
        var upC = cl >= o;
        var col = upC ? 'var(--up)' : 'var(--down)';
        var cx = x(i);
        var yh = y(b.h == null ? b.c : b.h), yl = y(b.l == null ? b.c : b.l);
        var yo = y(o), yc = y(cl);
        svg.push('<line x1="' + cx.toFixed(1) + '" x2="' + cx.toFixed(1) + '" y1="' + yh.toFixed(1) + '" y2="' + yl.toFixed(1) + '" stroke="' + col + '" stroke-width="' + Math.max(0.7, cw * 0.16).toFixed(1) + '"/>');
        var yt = Math.min(yo, yc), hh = Math.max(0.8, Math.abs(yc - yo));
        svg.push('<rect x="' + (cx - cw / 2).toFixed(1) + '" y="' + yt.toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + hh.toFixed(1) + '" fill="' + col + '" opacity="' + (period === 'MIN' ? '.85' : '.92') + '"/>');
      });

      /* 이동평균 */
      [['ma5', '#f7b32b'], ['ma20', '#43d7c0'], ['ma60', '#b98cff'], ['ma120', '#93a1b1']].forEach(function (def) {
        var arr = A[def[0]];
        if (!arr) return;
        var d0 = '', started = false;
        for (var k4 = 0; k4 < view.count; k4++) {
          var vv = arr[view.start + k4];
          if (vv == null) continue;
          d0 += (started ? 'L' : 'M') + x(k4).toFixed(1) + ',' + y(vv).toFixed(1);
          started = true;
        }
        if (d0) svg.push('<path d="' + d0 + '" fill="none" stroke="' + def[1] + '" stroke-width="1.15" opacity=".9" stroke-linejoin="round"/>');
      });

      /* 그린 선들 (수horizontal·추세·피보나치) */
      var dateIdx = {};
      for (var di = 0; di < list.length; di++) dateIdx[String(list[di].d)] = di;
      loadDraw(r.symbol).forEach(function (it, k5) {
        var colr = 'var(--surge)';
        if (it.t === 'h') {
          if (it.p == null) return;
          var yy = y(it.p);
          if (yy < yTop - 2 || yy > yBot + 2) return;
          svg.push('<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '" stroke="' + colr + '" stroke-width="1" stroke-dasharray="5 3" opacity=".95"/>');
          svg.push('<rect x="' + (W - padR + 1) + '" y="' + (yy - 7).toFixed(1) + '" width="' + (padR - 3) + '" height="14" rx="3" fill="' + colr + '"/>');
          svg.push('<text x="' + (W - padR + 5) + '" y="' + (yy + 4).toFixed(1) + '" font-size="9" font-family="JetBrains Mono, monospace" fill="#0b0713">' + pxFmt(it.p) + '</text>');
          return;
        }
        var ia = dateIdx[String((it.a || {}).d)], ib = dateIdx[String((it.b || {}).d)];
        if (ia == null || ib == null) return;
        var xa = x(ia - view.start), xb = x(ib - view.start);
        var ya = y(it.a.p), yb2 = y(it.b.p);
        if (it.t === 'l') {
          var dx = xb - xa, dy2 = yb2 - ya;
          var len = Math.sqrt(dx * dx + dy2 * dy2) || 1;
          var ex = xa + dx / len * innerW * 1.4, ey = ya + dy2 / len * innerW * 1.4;
          svg.push('<line x1="' + xa.toFixed(1) + '" y1="' + ya.toFixed(1) + '" x2="' + ex.toFixed(1) + '" y2="' + ey.toFixed(1) + '" stroke="' + colr + '" stroke-width="1.2" opacity=".95"/>');
          [[xa, ya], [xb, yb2]].forEach(function (pt) {
            svg.push('<circle cx="' + pt[0].toFixed(1) + '" cy="' + pt[1].toFixed(1) + '" r="2.4" fill="' + colr + '"/>');
          });
        } else if (it.t === 'f') {
          var lv = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
          var x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
          if (it.a.p != null && it.b.p != null) {
            var hiP = Math.max(it.a.p, it.b.p), loP = Math.min(it.a.p, it.b.p);
            var yHi = y(hiP), yLo = y(loP);
            svg.push('<rect x="' + x0.toFixed(1) + '" y="' + Math.min(yHi, yLo).toFixed(1) + '" width="' + Math.max(1, x1 - x0).toFixed(1) + '" height="' + Math.abs(yLo - yHi).toFixed(1) + '" fill="' + colr + '" opacity=".05"/>');
            lv.forEach(function (f) {
              var pv = hiP - (hiP - loP) * f, yy2 = y(pv);
              svg.push('<line x1="' + x0.toFixed(1) + '" x2="' + (W - padR) + '" y1="' + yy2.toFixed(1) + '" y2="' + yy2.toFixed(1) + '" stroke="' + colr + '" stroke-width=".8" stroke-dasharray="2 3" opacity=".6"/>');
              svg.push('<text x="' + (x0 + 3).toFixed(1) + '" y="' + (yy2 - 2).toFixed(1) + '" font-size="8" font-family="JetBrains Mono, monospace" fill="' + colr + '" opacity=".9">' + (f * 100).toFixed(1) + '% ' + pxFmt(pv) + '</text>');
            });
          }
        }
      });
      if (pend) {
        var pi = dateIdx[String(pend.d)];
        if (pi != null) {
          svg.push('<circle cx="' + x(pi - view.start).toFixed(1) + '" cy="' + y(pend.p).toFixed(1) + '" r="3" fill="var(--surge)"/>');
        }
      }

      /* 거래량 */
      if (hVol) {
        svg.push('<line x1="' + padL + '" x2="' + (W - padR + 6) + '" y1="' + volTop + '" y2="' + volTop + '" stroke="var(--line)" stroke-width=".6"/>');
        bars.forEach(function (b, i) {
          var upV = b.c >= (b.o == null ? b.c : b.o);
          var hv = Math.max(0.6, ((b.v || 0) / maxVol) * (hVol - 4));
          svg.push('<rect x="' + (x(i) - cw / 2).toFixed(1) + '" y="' + (volTop + hVol - hv).toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + hv.toFixed(1) + '" fill="' + (upV ? 'var(--up)' : 'var(--down)') + '" opacity=".34"/>');
        });
        svg.push('<text x="' + (W - padR + 9) + '" y="' + (volTop + 9) + '" fill="var(--tx-3)" font-size="8" font-family="JetBrains Mono, monospace">VOL</text>');
      }

      /* RSI */
      if (hRsi) {
        svg.push('<line x1="' + padL + '" x2="' + (W - padR + 6) + '" y1="' + rsiTop + '" y2="' + rsiTop + '" stroke="var(--line)" stroke-width=".6"/>');
        svg.push('<text x="' + (W - padR + 9) + '" y="' + (rsiTop + 9) + '" fill="var(--tx-3)" font-size="8" font-family="JetBrains Mono, monospace">RSI</text>');
        function ry(v) { return rsiTop + 4 + (hRsi - 8) * (1 - Math.max(0, Math.min(100, v)) / 100); }
        [30, 70].forEach(function (lv2) {
          svg.push('<line x1="' + padL + '" x2="' + (W - padR + 6) + '" y1="' + ry(lv2).toFixed(1) + '" y2="' + ry(lv2).toFixed(1) + '" stroke="var(--line-2)" stroke-width=".55" stroke-dasharray="2 3"/>');
          svg.push('<text x="' + (W - padR + 9) + '" y="' + (ry(lv2) + 3).toFixed(1) + '" fill="var(--tx-3)" font-size="8" font-family="JetBrains Mono, monospace">' + lv2 + '</text>');
        });
        var dR = '', st = false;
        for (var k6 = 0; k6 < view.count; k6++) {
          var vv2 = A.rsi[view.start + k6];
          if (vv2 == null) continue;
          dR += (st ? 'L' : 'M') + x(k6).toFixed(1) + ',' + ry(vv2).toFixed(1);
          st = true;
        }
        if (dR) svg.push('<path d="' + dR + '" fill="none" stroke="var(--amber)" stroke-width="1.1"/>');
      }

      /* MACD */
      if (hMacd) {
        svg.push('<line x1="' + padL + '" x2="' + (W - padR + 6) + '" y1="' + macdTop + '" y2="' + macdTop + '" stroke="var(--line)" stroke-width=".6"/>');
        svg.push('<text x="' + (W - padR + 9) + '" y="' + (macdTop + 9) + '" fill="var(--tx-3)" font-size="8" font-family="JetBrains Mono, monospace">MACD</text>');
        var mx = 0;
        for (var k7 = 0; k7 < view.count; k7++) {
          var id7 = view.start + k7;
          ['line', 'sig', 'hist'].forEach(function (kk2) {
            var v7 = A.macd[kk2][id7];
            if (v7 != null && Math.abs(v7) > mx) mx = Math.abs(v7);
          });
        }
        mx = mx || 1;
        function my(v) { return macdTop + hMacd / 2 - (v / mx) * (hMacd / 2 - 5); }
        svg.push('<line x1="' + padL + '" x2="' + (W - padR + 6) + '" y1="' + my(0).toFixed(1) + '" y2="' + my(0).toFixed(1) + '" stroke="var(--line-2)" stroke-width=".5"/>');
        for (var k8 = 0; k8 < view.count; k8++) {
          var vh = A.macd.hist[view.start + k8];
          if (vh == null) continue;
          var y0 = my(0), y1 = my(vh);
          svg.push('<rect x="' + (x(k8) - cw / 2).toFixed(1) + '" y="' + Math.min(y0, y1).toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + Math.max(0.7, Math.abs(y1 - y0)).toFixed(1) + '" fill="' + (vh >= 0 ? 'var(--up)' : 'var(--down)') + '" opacity=".42"/>');
        }
        [['line', 'var(--amber)'], ['sig', '#43d7c0']].forEach(function (def) {
          var d0 = '', st2 = false;
          for (var k9 = 0; k9 < view.count; k9++) {
            var v9 = A.macd[def[0]][view.start + k9];
            if (v9 == null) continue;
            d0 += (st2 ? 'L' : 'M') + x(k9).toFixed(1) + ',' + my(v9).toFixed(1);
            st2 = true;
          }
          if (d0) svg.push('<path d="' + d0 + '" fill="none" stroke="' + def[1] + '" stroke-width="1"/>');
        });
      }

      /* 시간축 */
      var axisY = H - 4;
      var marks = [0, Math.floor(view.count * 0.25), Math.floor(view.count * 0.5), Math.floor(view.count * 0.75), view.count - 1];
      marks.forEach(function (mi) {
        if (mi < 0 || mi >= bars.length) return;
        var anchor = mi === 0 ? 'start' : (mi === view.count - 1 ? 'end' : 'middle');
        svg.push('<text x="' + x(mi).toFixed(1) + '" y="' + axisY + '" fill="var(--tx-3)" font-size="8.5" text-anchor="' + anchor + '" font-family="JetBrains Mono, monospace">' + fmtD(bars[mi].d) + '</text>');
      });

      /* 십자선 */
      svg.push('<g id="chCross" style="display:none">' +
        '<line id="cxV" y1="' + top + '" y2="' + (H - axisH) + '" stroke="var(--tx-2)" stroke-width=".8" stroke-dasharray="3 3" opacity=".75"/>' +
        '<line id="cxH" x1="' + padL + '" x2="' + (W - padR) + '" stroke="var(--tx-2)" stroke-width=".8" stroke-dasharray="3 3" opacity=".75"/>' +
        '<rect id="cxPill" x="' + (W - padR + 1) + '" y="0" width="' + (padR - 3) + '" height="14" rx="3" fill="var(--tx-2)"/>' +
        '<text id="cxPillTx" x="' + (W - padR + 5) + '" y="10" font-size="9" font-family="JetBrains Mono, monospace" fill="var(--bg)"></text>' +
        '<rect id="cxDate" x="0" y="' + (H - axisH + 1) + '" width="46" height="13" rx="3" fill="var(--tx-2)"/>' +
        '<text id="cxDateTx" x="4" y="' + (H - axisH + 10) + '" font-size="8.5" font-family="JetBrains Mono, monospace" fill="var(--bg)"></text>' +
        '</g>');
      svg.push('<rect id="chHit" x="0" y="0" width="' + W + '" height="' + (H - axisH) + '" fill="transparent"/>');
      svg.push('</svg>');

      host.innerHTML = svg.join('');
      geo = {
        W: W, H: H, padL: padL, padR: padR, innerW: innerW, step: step, top: top,
        yTop: yTop, yBot: yBot, lo: lo, hi: hi, range: range, start: view.start,
        count: view.count, n: n, list: list, x: x, y: y, priceAt: priceAt
      };

      /* 상단 OHLCV 기본값 = 마지막 봉 */
      ohlcv(bars[bars.length - 1], bars[bars.length - 2], r);

      bindPointer(host, r);
    }

    /* ── 포인터 인터랙션 ──────────────────────────────────── */
    function bindPointer(host, r) {
      function rel(e) {
        var rc = host.getBoundingClientRect();
        return { x: e.clientX - rc.left, y: e.clientY - rc.top };
      }
      function idxAt(px) {
        var i = Math.floor((px - geo.padL) / geo.step);
        return Math.max(0, Math.min(geo.count - 1, i));
      }
      function crossAt(px, py) {
        if (!geo) return;
        var i = idxAt(px);
        var b = geo.list[geo.start + i];
        var g = host.querySelector('#chCross');
        if (!g || !b) return;
        g.style.display = '';
        var xx = geo.x(i);
        host.querySelector('#cxV').setAttribute('x1', xx);
        host.querySelector('#cxV').setAttribute('x2', xx);
        var cy = Math.max(geo.yTop - 4, Math.min(geo.yBot + 4, py));
        host.querySelector('#cxH').setAttribute('y1', cy);
        host.querySelector('#cxH').setAttribute('y2', cy);
        var pr = geo.priceAt(cy);
        var pill = host.querySelector('#cxPill');
        var pt = host.querySelector('#cxPillTx');
        var py2 = Math.max(0, Math.min(geo.H - 20, cy - 7));
        pill.setAttribute('y', py2);
        pt.setAttribute('y', py2 + 10);
        pt.textContent = priceTx(pr, r.market).replace('원', '');
        var dt = host.querySelector('#cxDate');
        var dtt = host.querySelector('#cxDateTx');
        dtt.textContent = fmtD(b.d);
        var dx = Math.max(2, Math.min(geo.W - 50, xx - 22));
        dt.setAttribute('x', dx);
        dtt.setAttribute('x', dx + 4);
        ohlcv(b, geo.list[geo.start + i - 1], r);
      }
      function hideCross() {
        var g = host.querySelector('#chCross');
        if (g) g.style.display = 'none';
      }

      host.onpointerdown = function (e) {
        if (!geo) return;
        ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
        var ids = Object.keys(ptrs);
        if (ids.length === 2) {
          var a = ptrs[ids[0]], b = ptrs[ids[1]];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), count: view.count };
          drag = null;
          return;
        }
        drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, start: view.start, moved: false };
        try { host.setPointerCapture(e.pointerId); } catch (err) {}
      };

      host.onpointermove = function (e) {
        if (!geo) return;
        if (ptrs[e.pointerId]) { ptrs[e.pointerId].x = e.clientX; ptrs[e.pointerId].y = e.clientY; }
        var ids = Object.keys(ptrs);
        if (pinch && ids.length >= 2) {
          var a = ptrs[ids[0]], b = ptrs[ids[1]];
          var d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch.d > 12 && d > 12) {
            var want = Math.round(pinch.count * (pinch.d / d));
            want = Math.max(Math.min(12, geo.n), Math.min(geo.n, want));
            if (want !== view.count) { view.count = want; redrawSoon(); }
          }
          return;
        }
        if (!drag || e.pointerId !== drag.id) {
          if (e.pointerType === 'mouse') crossAt(rel(e).x, rel(e).y);
          return;
        }
        var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
        if (!drag.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) drag.moved = true;
        if (drag.moved) {
          var shift = Math.round(-dx / geo.step);
          var ns = Math.max(0, Math.min(geo.n - geo.count, drag.start + shift));
          if (ns !== view.start) { view.start = ns; redrawSoon(); }
        } else if (e.pointerType !== 'touch') {
          crossAt(rel(e).x, rel(e).y);
        }
      };

      host.onpointerup = function (e) {
        delete ptrs[e.pointerId];
        if (pinch) { if (!Object.keys(ptrs).length) pinch = null; return; }
        if (!drag || e.pointerId !== drag.id) { drag = null; return; }
        var moved = drag.moved;
        drag = null;
        if (moved || !geo) return;
        var p = rel(e);
        tapAt(p.x, p.y);
      };
      host.onpointercancel = function (e) {
        delete ptrs[e.pointerId];
        if (!Object.keys(ptrs).length) pinch = null;
        drag = null;
      };
      host.onpointerleave = function (e) {
        if (e.pointerType === 'mouse' && !drag) hideCross();
      };
      host.onwheel = function (e) {
        if (!geo) return;
        e.preventDefault();
        var dir = e.deltaY > 0 ? 1 : -1;
        var nv = Math.round(view.count * (dir > 0 ? 1.18 : 0.85));
        nv = Math.max(Math.min(12, geo.n), Math.min(geo.n, nv));
        if (nv !== view.count) { view.count = nv; redrawSoon(); }
      };
    }

    function redrawSoon() {
      if (raf) return;
      raf = requestAnimationFrame(function () { raf = 0; draw(); });
    }

    function tapAt(px, py) {
      if (!geo) return;
      if (mode === 'cross') return;
      if (py > geo.yBot + 6) { toast('가격 영역을 눌러 주세요.'); return; }
      var i = Math.max(0, Math.min(geo.count - 1, Math.floor((px - geo.padL) / geo.step)));
      var b = geo.list[geo.start + i];
      if (!b) return;
      var price = Math.round(geo.priceAt(py) * 100) / 100;
      var d = String(b.d);

      if (mode === 'hline') {
        ds.items.push({ t: 'h', p: price, at: d });
        saveDraw();
        toast('수평 가격선을 그었습니다 · ' + priceTx(price, S.report.market));
        draw();
        return;
      }
      if (mode === 'trend' || mode === 'fib') {
        if (!pend) {
          pend = { d: d, p: price };
          tipTx();
          toast(mode === 'fib' ? '시작점을 찍었습니다. 끝점을 누르세요.' : '첫 점을 찍었습니다. 두 번째 점을 누르세요.');
          draw();
          return;
        }
        ds.items.push({ t: mode === 'fib' ? 'f' : 'l', a: { d: pend.d, p: pend.p }, b: { d: d, p: price } });
        pend = null;
        saveDraw();
        tipTx();
        toast(mode === 'fib' ? '피보나치를 그었습니다.' : '추세선을 그었습니다.');
        draw();
        return;
      }
      if (mode === 'erase') {
        var best = -1, bestD = 16;
        ds.items.forEach(function (it, k) {
          var dd = drawDist(it, px, py);
          if (dd != null && dd < bestD) { bestD = dd; best = k; }
        });
        if (best >= 0) {
          ds.items.splice(best, 1);
          saveDraw();
          toast('선 1개를 지웠습니다.');
          draw();
        } else {
          toast('지울 선이 근처에 없습니다.');
        }
      }
    }

    function drawDist(it, px, py) {
      if (!geo) return null;
      var dateIdx = {};
      for (var i = 0; i < geo.list.length; i++) dateIdx[String(geo.list[i].d)] = i;
      if (it.t === 'h') return Math.abs(geo.y(it.p) - py);
      var ia = dateIdx[String((it.a || {}).d)], ib = dateIdx[String((it.b || {}).d)];
      if (ia == null || ib == null) return null;
      var xa = geo.x(ia - geo.start), ya = geo.y(it.a.p);
      var xb = geo.x(ib - geo.start), yb = geo.y(it.b.p);
      var dx = xb - xa, dy = yb - ya, len2 = dx * dx + dy * dy || 1;
      var t = Math.max(0, Math.min(1, ((px - xa) * dx + (py - ya) * dy) / len2));
      var cx = xa + t * dx, cy = ya + t * dy;
      return Math.hypot(px - cx, py - cy);
    }

    /* ── 공개 API ─────────────────────────────────────────── */
    return {
      draw: draw,
      report: function (r) {
        loadDraw(r.symbol);
        if (!view.touched) { view.count = period === 'MIN' ? 118 : 90; }
        view.start = Math.max(0, (seriesOf(r).length || 0) - view.count);
        pend = null;
        draw();
        tipTx();
      },
      setPeriod: function (p) {
        period = p;
        localStorage.setItem(PK, p);
        view.touched = false;
        view.count = p === 'MIN' ? 118 : (p === 'W' ? 60 : p === 'M' ? 36 : 90);
        var n = seriesOf(S.report || {}).length;
        view.start = Math.max(0, n - view.count);
        pend = null;
        draw();
      },
      getPeriod: function () { return period; },
      toggle: function (k) {
        TOG[k] = TOG[k] ? 0 : 1;
        localStorage.setItem(IK, JSON.stringify(TOG));
        draw();
        return TOG[k];
      },
      get: function (k) { return TOG[k]; },
      setMode: function (m) { mode = m; pend = null; tipTx(); },
      getMode: function () { return mode; },
      zoom: function (dir) {
        var n = (geo && geo.n) || 90;
        var nv = Math.round(view.count * (dir > 0 ? 0.82 : 1.22));
        view.count = Math.max(Math.min(12, n), Math.min(n, nv));
        view.touched = true;
        draw();
      },
      reset: function () {
        var n = seriesOf(S.report || {}).length || 90;
        view.count = period === 'MIN' ? 118 : 90;
        view.start = Math.max(0, n - view.count);
        view.touched = false;
        pend = null;
        draw();
      },
      clear: function () {
        ds.items = [];
        saveDraw();
        draw();
        toast('이 종목에 그린 선을 모두 지웠습니다.');
      },
      count: function () { return ds.items.length; }
    };
  })();

  /* ───────────── strategy ───────────── */
  function gaugeSVG(score, color) {
    var r = 42, cx = 52, cy = 52;
    var start = -220, end = 40;
    var a = start + (end - start) * (Math.max(0, Math.min(100, score)) / 100);
    function pol(deg) { var rad = deg * Math.PI / 180; return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)]; }
    var s = pol(start), e = pol(end), p = pol(a);
    var large = (a - start) > 180 ? 1 : 0;
    return '<svg viewBox="0 0 104 104" width="104" height="104">' +
      '<path d="M' + s[0].toFixed(1) + ' ' + s[1].toFixed(1) + ' A' + r + ' ' + r + ' 0 1 1 ' + e[0].toFixed(1) + ' ' + e[1].toFixed(1) + '" fill="none" stroke="var(--line)" stroke-width="8" stroke-linecap="round"/>' +
      '<path d="M' + s[0].toFixed(1) + ' ' + s[1].toFixed(1) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + '" fill="none" stroke="' + color + '" stroke-width="8" stroke-linecap="round"/>' +
      '</svg>';
  }

  function ladderHTML(r) {
    var lv = r.levels || {};
    var rows = [];
    function row(label, price, kind) {
      if (price == null) return;
      var dpct = r.price ? ((price - r.price) / r.price * 100) : null;
      var col = kind === 'res' ? 'var(--up)' : kind === 'sup' ? 'var(--down)' : kind === 'stop' ? 'var(--bad)' : 'var(--amber)';
      rows.push('<div class="lad-row"><span class="lad-line"></span>' +
        '<span class="lad-dot" style="border-color:' + col + '"></span>' +
        '<span class="lad-lbl">' + label + '</span>' +
        '<span class="lad-px" style="color:' + col + '">' + priceTx(price, r.market) + '</span>' +
        '<span class="lad-d">' + (dpct == null ? '' : (dpct > 0 ? '+' : '') + numTx(dpct, 1) + '%') + '</span></div>');
    }
    row('2차 상단 기준선', lv.r2, 'res');
    row('1차 상단 기준선', lv.r1, 'res');
    row('현재가', r.price, 'cur');
    row('1차 지지', lv.s1, 'sup');
    row('하단 방어선', lv.stop, 'stop');
    return '<div class="ladder">' + rows.join('') + '</div>';
  }

  function renderStrategy() {
    var r = S.report;
    if (!r) {
      $('#strategyBody').innerHTML = '<div class="panel panel-pad muted sm">분석 탭에서 종목을 먼저 선택해 주세요.</div>';
      return;
    }
    var d = r.diag || {};
    var col = d.signal === 'up' ? 'var(--up)' : d.signal === 'risk' ? 'var(--down)' : 'var(--watch)';
    $('#strSymbol').textContent = r.name + ' · ' + r.symbol;
    $('#strAsOf').textContent = timeTx(r.asOf) || '';

    var html = '';
    html += '<div class="panel"><div class="gauge-wrap">' +
      '<div class="gauge">' + gaugeSVG(d.score || 0, col) +
        '<div class="gauge-tx"><div><div class="gauge-score" style="color:' + col + '">' + numTx(d.score, 0) + '</div>' +
        '<div class="gauge-of">/ 100</div></div></div></div>' +
      '<div class="grow"><div class="chip" style="color:' + col + ';border-color:' + col + '">' + esc(d.label || '') + '</div>' +
        '<div class="sm" style="margin-top:8px;line-height:1.6">' + esc(d.summary || '') + '</div></div>' +
      '</div>' + ladderHTML(r) + '</div>';

    html += '<div class="sec-head"><span class="sec-idx">SC</span><span class="sec-title">시나리오별 대응</span><span class="sec-note">3 SCENARIOS</span></div>';
    html += '<div class="panel panel-pad">' + (d.scenarios || []).map(function (s, i) {
      var c = i === 0 ? 'var(--up)' : i === 1 ? 'var(--amber)' : 'var(--down)';
      return '<div class="scen"><div class="scen-h"><span class="lbl" style="color:' + c + ';border:1px solid ' + c + '">' + esc(s.name) + '</span></div>' +
        '<div class="scen-t">조건 · ' + esc(s.trigger) + '</div>' +
        '<div class="scen-a">' + esc(s.plan) + '</div></div>';
    }).join('') + '</div>';

    html += '<div class="sec-head"><span class="sec-idx">CH</span><span class="sec-title">체크 포인트</span><span class="sec-note">WHY</span></div>';
    html += '<div class="panel panel-pad"><ul class="bullets">' + (d.reasons || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') +
      '<li>손익비(1차 상단 기준선 ÷ 하단 방어선 폭): ' + (r.levels && r.levels.rr != null ? numTx(r.levels.rr, 2) + '배' : '계산 불가') + ' — 2배 이상이면 손익 구조가 상대적으로 탄탄합니다.</li>' +
      '</ul></div>';

    html += '<div class="sec-head"><span class="sec-idx">AI</span><span class="sec-title">AI 대응전략</span><span class="sec-note">GEMINI · GROQ</span></div>';
    html += '<div class="ai-box">' +
      '<div class="row" style="gap:8px;margin-bottom:8px">' +
        '<span class="chip ' + (keyPresent() ? 'ok' : '') + '">' + (keyPresent() ? '키 연결됨 · ' + S.provider : '키 없음 · 규칙 기반 즉시 생성') + '</span>' +
        '<button class="chip chip-btn" id="aiKeyBtn" style="margin-left:auto">키 설정</button>' +
      '</div>' +
      '<button class="btn" id="aiRun" style="width:100%">' + (keyPresent() ? 'AI 대응전략 생성' : '규칙 기반 전략 생성 (즉시)') + '</button>' +
      '<div id="aiOut" style="margin-top:10px"></div>' +
      '<div class="xs dim" style="margin-top:8px;line-height:1.6">키가 없어도 위 버튼을 누르면 같은 데이터로 규칙 기반 전략이 <b>바로</b> 나옵니다. ' +
      '키를 넣으면 그 전략을 문장으로 더 깊게 풀어 씁니다(최대 10초, 실패하면 규칙 기반으로 자동 대체).</div>' +
    '</div>';

    html += legalLine();
    html += '<div class="disclaimer">' + esc(DISCLAIMER) + '<br>상단·하단 기준선은 최근 스윙 고저점과 ATR(14)로 계산한 <b>시뮬레이션 값</b>입니다. ' +
      '시장 상황에 따라 즉시 무효가 될 수 있으니 주문 전 호가·거래량을 직접 확인하시기 바랍니다.</div>';

    $('#strategyBody').innerHTML = html;
    $('#strGoChart').textContent = '일봉 차트 →';
    $('#aiKeyBtn').addEventListener('click', openKey);
    $('#aiRun').addEventListener('click', runAI);
    renderAIOut(S.aiText || ruleStrategyText(r));
    if (S.aiState === 'error' && S.aiErr) {
      var ao = $('#aiOut');
      if (ao) ao.insertAdjacentHTML('afterbegin', '<div class="err sm" style="margin-bottom:8px">' + esc(S.aiErr) + '</div>');
    }
  }

  $('#strGoChart').addEventListener('click', function () { showView('chart'); });

  /* ═════════ 8대 에이전트 교차 분석실 — 관리자 전용 ═════════
     · 일반 유저 화면에는 탭 자체가 hidden 이다. 관리자 인증(로고 5회 탭/?adm=1 → PIN)을
       통과한 창에서만 열리며, 서버도 PIN 또는 그 PIN 으로 발급한 서명 토큰이 없으면 데이터를 주지 않는다.
     · 화면에는 빨강(강세 신호)/파랑(주의·약세 신호)/중립과 수치만 적는다. 투자권유 표현 0건.
     · 계좌 연동 0건 · 실제 매매 0건 — 리서치·모의 검증 전용. */
  var DESK = (function () {
    var D = { sym: '', data: null, loading: false, tok: '', exp: 0, timer: 0, bound: false, at: 0 };
    var STEPS = ['SEARCH · 뉴스·재료', 'WHALE · 추정 평단가·거래대금', 'RISK · 위험 점검',
                 'CHART · 추세·지지/저항', 'FLOW · 수급·거래량 강도', 'SENTIMENT · 관심도·모멘텀',
                 'SIMULATOR · 과거 조건 모의 검증', 'HEAD OF DESK · 교차 판정'];

    function hasAdmin() {
      try { return (typeof CCADM !== 'undefined' && CCADM && CCADM.isOpen) ? !!CCADM.isOpen() : false; }
      catch (e) { return false; }
    }
    function adminPin() {
      try { return (typeof CCADM !== 'undefined' && CCADM && CCADM.pin) ? String(CCADM.pin() || '') : ''; }
      catch (e) { return ''; }
    }
    function isRevealed() { var b = $('#navDesk'); return !!(b && !b.hidden); }
    function reveal() {
      if (!hasAdmin()) { conceal(); return false; }
      var b = $('#navDesk'), v = $('#v-desk');
      if (b) b.hidden = false;
      if (v) v.hidden = false;
      return true;
    }
    function conceal() {
      var b = $('#navDesk'), v = $('#v-desk');
      if (b) b.hidden = true;
      if (v) { v.hidden = true; v.classList.remove('on'); }
      D.tok = ''; D.exp = 0;
      if (S.view === 'desk') showView('scan');
    }
    function col(s) { return s === 'red' ? 'var(--up)' : s === 'blue' ? 'var(--down)' : 'var(--watch)'; }
    function stTx(s, id) {
      if (id === 'RISK') return s === 'red' ? '위험 낮음' : s === 'blue' ? '위험 높음' : '중립';
      if (id === 'SIMULATOR') return s === 'red' ? '과거 우호' : s === 'blue' ? '과거 불리' : '중립';
      return s === 'red' ? '강세' : s === 'blue' ? '주의' : '중립';
    }

    function token() {
      var now = Date.now() / 1000;
      if (D.tok && D.exp - 60 > now) return Promise.resolve(D.tok);
      var sd = storedDeskTok();
      if (sd) { D.tok = sd.token; D.exp = sd.exp; return Promise.resolve(D.tok); }
      var pin = adminPin();
      if (!pin) return Promise.resolve('');
      return fetch(withDev('api/desk/token'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ pin: pin })
      }).then(function (r) { return r.json(); }).then(function (d) {
        if (d && d.ok && d.token) {
          D.tok = d.token; D.exp = Number(d.exp) || (now + 7200);
          return D.tok;
        }
        return '';
      }).catch(function () { return ''; });
    }
    function post(path, body) {
      var ctl = new AbortController();
      var timer = setTimeout(function () { ctl.abort(); }, 30000);
      var h = { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Cache-Control': 'no-store' };
      if (D.tok) h['X-Desk-Token'] = D.tok;
      return fetch(withDev(path), { method: 'POST', headers: h, body: JSON.stringify(body || {}), signal: ctl.signal })
        .then(function (r) { return r.json(); })
        .finally(function () { clearTimeout(timer); });
    }

    function loadSteps() {
      var box = $('#deskBody');
      if (!box) return;
      box.innerHTML = '<div class="panel panel-pad dk-wait"><div class="dk-wait-h">🧠 8대 에이전트가 교차 분석 중입니다</div>' +
        '<ul class="dk-wait-l">' + STEPS.map(function (s, i) {
          return '<li data-i="' + i + '"' + (i === 0 ? ' class="on"' : '') + '><i></i>' + esc(s) + '</li>';
        }).join('') + '</ul>' +
        '<div class="xs dim">공개 시세·수급·재무·뉴스만 씁니다. 계좌 연동과 실제 매매는 하지 않습니다.</div></div>';
      var i = 0;
      D.timer = setInterval(function () {
        i = Math.min(i + 1, STEPS.length - 1);
        $$('#deskBody .dk-wait-l li').forEach(function (li, k) {
          li.classList.toggle('on', k === i);
          li.classList.toggle('done', k < i);
        });
      }, 900);
    }

    function headHTML(h, d) {
      var c = col(h.verdict);
      var w = h.weights || {};
      var tot = (w.red || 0) + (w.blue || 0) + (w.gray || 0) || 1;
      function seg(k, cl) {
        var p = Math.round((w[k] || 0) / tot * 100);
        return p > 0 ? '<i class="' + cl + '" style="width:' + p + '%"></i>' : '';
      }
      return '<div class="dk-head" style="border-color:' + c + '33">' +
        '<div class="dk-hd-top">' +
          '<span class="dk-hd-id">HEAD OF DESK</span>' +
          '<span class="dk-verdict" style="color:' + c + ';border-color:' + c + '55">' + esc(h.label) + '</span>' +
          '<span class="dk-agree">교차 일치 ' + numTx(h.agreement, 1) + '%</span>' +
        '</div>' +
        '<div class="dk-hd-mid">' +
          '<div class="dk-hscore"><b style="color:' + c + '">' + numTx(h.score, 1) + '</b><span>/100</span><em>교차 종합</em></div>' +
          '<div class="dk-votes">' +
            '<div class="dk-vbar" style="--c:' + c + '">' + seg('red', 'r') + seg('blue', 'b') + seg('gray', 'g') + '</div>' +
            '<div class="dk-vleg"><span>빨강 ' + (h.votes.red || 0) + '</span><span>파랑 ' + (h.votes.blue || 0) + '</span><span>중립 ' + (h.votes.gray || 0) + '</span></div>' +
          '</div>' +
        '</div>' +
        '<ul class="dk-sum">' + (h.summary || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' +
        (h.missing && h.missing.length ? '<div class="dk-miss">확인 못 한 항목 · ' + esc(h.missing.join(' / ')) + '</div>' : '') +
        '<div class="dk-app">앱 종합 점수 · ' + (d.diag && d.diag.score != null ? numTx(d.diag.score, 1) : '–') + ' / 100' +
          (d.diag && d.diag.label ? ' · ' + esc(d.diag.label) : '') + '</div>' +
      '</div>';
    }

    function agentHTML(a, idx) {
      var c = col(a.state);
      return '<article class="dk-ag" style="--c:' + c + '">' +
        '<div class="dk-ag-h"><span class="dk-id">' + esc(a.id) + '</span>' +
          '<b>' + esc(a.ko) + '</b>' +
          '<span class="dk-st" style="color:' + c + ';border-color:' + c + '55">' + stTx(a.state, a.id) + '</span></div>' +
        '<div class="dk-role">' + esc(a.role) + '</div>' +
        '<div class="dk-ag-sc"><span class="dk-num" style="color:' + c + '">' + numTx(a.score, 1) + '</span>' +
          '<div class="dk-bar"><i style="width:' + Math.max(2, Math.min(100, a.score)) + '%;background:' + c + '"></i></div></div>' +
        '<div class="dk-hl">' + esc(a.headline) + '</div>' +
        '<ul class="dk-ls">' + (a.lines || []).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
        ((a.metrics || []).length ? '<div class="dk-mt">' + a.metrics.map(function (m) {
          return '<span class="dk-m">' + esc(m.k) + ' <b>' + esc(m.v) + '</b></span>';
        }).join('') + '</div>' : '') +
        ((a.missing || []).length ? '<div class="dk-miss sm">확인 못 함 · ' + esc(a.missing.join(' / ')) + '</div>' : '') +
      '</article>';
    }

    function simHTML(sim) {
      if (!sim) return '';
      var r = sim.red, b = sim.blue, base = sim.base;
      function row(k, v, cls) { return '<div class="dk-simrow"><span>' + esc(k) + '</span><b class="' + (cls || '') + '">' + esc(v) + '</b></div>'; }
      return '<div class="sec-head"><span class="sec-idx">SIM</span><span class="sec-title">과거 조건 모의 검증</span>' +
        '<span class="sec-note">' + sim.window + '거래일 · 이후 ' + sim.horizon + '거래일</span></div>' +
        '<div class="panel panel-pad dk-sim">' +
          (r ? '<div class="dk-simtop"><span>같은 빨강 조건 <b>' + r.n + '회</b></span>' +
            '<span class="dk-hit">상승 마감 <b>' + numTx(r.hit, 1) + '%</b></span></div>' : '<div class="sm muted">빨강 조건 표본이 없습니다.</div>') +
          (r ? row('이후 변동 평균', pctTx(r.avg)) + row('중앙값', pctTx(r.med)) + row('최대 / 최소', pctTx(r.best) + ' / ' + pctTx(r.worst)) : '') +
          (base ? row('같은 기간 전체 평균', pctTx(base.avg) + ' · 상승 마감 ' + numTx(base.hit, 1) + '%') : '') +
          (b ? row('같은 파랑 조건', b.n + '회 · 상승 마감 ' + numTx(b.hit, 1) + '% · 평균 ' + pctTx(b.avg)) : '') +
          '<div class="dk-note">' + esc(sim.note) + '</div>' +
        '</div>';
    }

    /* ── ⏳ 타임머신 10,000회 시뮬레이션 (관리자 전용 · 2026-12-22 #57411·#57412) ──
       표시는 빨강(상단 우세) · 파랑(하단 주의) · 중립 색과 "투자 권유 아님(점검용)" 문구만 쓴다. */
    var TM = { busy: false, data: null };
    function tmEl(id) { return document.getElementById(id); }
    function tmNum(v, d) { return (v == null || isNaN(Number(v))) ? '–' : numTx(Number(v), d == null ? 1 : d); }
    function tmCol(s) { return s === 'red' ? 'var(--up)' : s === 'blue' ? 'var(--down)' : 'var(--watch)'; }
    function tmChip(s, label) {
      var c = tmCol(s);
      return '<span class="tm-chip" style="color:' + c + ';border-color:' + c + '55">' + esc(label || s) + '</span>';
    }
    function tmPrefill(price) {
      var b = tmEl('tmBase'), t = tmEl('tmTarget'), l = tmEl('tmLower');
      if (!b || !price || !isFinite(Number(price))) return;
      b.value = Number(price).toFixed(2);
      t.value = (Number(price) * 1.05).toFixed(2);
      l.value = (Number(price) * 0.95).toFixed(2);
    }
    function tmRender(d) {
      var o = tmEl('tmOut');
      if (!o) return;
      if (!d || d.ok === false) {
        o.innerHTML = '<div class="panel panel-pad"><div class="err"><b>' + esc((d && d.error) || '타임머신 계산을 불러오지 못했습니다.') +
          '</b><div class="sm" style="margin-top:6px">잠시 후 다시 시도해 주세요. · 투자 권유 아님(점검용)</div></div></div>';
        return;
      }
      var sim = d.sim || {}, v = d.verdict || {}, bt = d.backtest || {}, vol = d.vol_60d || {};
      var vc = tmCol(v.color);
      var maxBin = 1;
      (sim.histogram || []).forEach(function (h) { maxBin = Math.max(maxBin, h.target || 0, h.lower || 0); });
      var histHtml = (sim.histogram || []).map(function (h) {
        var th = Math.max(2, Math.round((h.target || 0) / maxBin * 100));
        var lh = Math.max(2, Math.round((h.lower || 0) / maxBin * 100));
        var lab = String(h.label || '').split('–')[0].replace(/[^0-9]/g, '');
        return '<div class="tm-hcol" title="' + esc(h.label) + ' · 상단 ' + h.target + ' · 하단 ' + h.lower + '">' +
          '<div class="tm-hb"><i class="r" style="height:' + th + '%"></i></div>' +
          '<div class="tm-hb"><i class="b" style="height:' + lh + '%"></i></div>' +
          '<span>' + esc(lab) + '</span></div>';
      }).join('');
      var dt = sim.days_to_target || {}, dl = sim.days_to_lower || {};
      var stepsHtml = (d.steps || []).map(function (st) {
        return '<div class="tm-step"><span class="tm-no">' + esc(st.no) + '</span>' +
          '<span class="tm-nm">' + esc(st.name) + '</span>' + tmChip(st.state, st.color_label) +
          '<span class="tm-val">' + esc(st.value) + '</span><span class="tm-nt">' + esc(st.note) + '</span></div>';
      }).join('');
      o.innerHTML =
        '<div class="tm-verdict" style="border-color:' + vc + '55">' +
          tmChip(v.color, v.color_label) +
          '<b style="color:' + vc + '">' + esc(v.label || '') + '</b>' +
          '<span class="chip">점검 점수 ' + tmNum(v.score, 1) + ' / 100</span>' +
          '<span class="chip">빨강 ' + (v.red || 0) + ' · 파랑 ' + (v.blue || 0) + ' · 중립 ' + (v.gray || 0) + '</span>' +
          '<div class="tm-vsum">' + esc((v.summary || []).join(' · ')) + '</div>' +
        '</div>' +
        '<div class="tm-cards">' +
          '<div class="tm-card"><em>상단 목표 도달 확률 (빨강)</em><b style="color:var(--up)">' + tmNum(sim.prob_target_pct, 2) + '%</b>' +
            '<small>먼저 도달 ' + (sim.target_first || 0) + '회 / ' + (sim.n_sims || 0) + '회 · 목표 ' + esc(tmEl('tmTarget').value || d.target) + '</small></div>' +
          '<div class="tm-card"><em>하단 기준 도달 확률 (파랑)</em><b style="color:var(--down)">' + tmNum(sim.prob_lower_pct, 2) + '%</b>' +
            '<small>먼저 도달 ' + (sim.lower_first || 0) + '회 / ' + (sim.n_sims || 0) + '회 · 기준 ' + esc(tmEl('tmLower').value || d.lower) + '</small></div>' +
          '<div class="tm-card"><em>기간 내 미도달</em><b>' + tmNum(sim.prob_neither_pct, 2) + '%</b>' +
            '<small>' + (sim.horizon_days || 0) + '거래일 안 · 한쪽이라도 닿을 확률 ' + tmNum(sim.prob_any_boundary_pct, 2) + '%</small></div>' +
          '<div class="tm-card"><em>예상 소요 일수 (중앙값)</em><b>상단 ' + tmNum(dt.median, 0) + '일 · 하단 ' + tmNum(dl.median, 0) + '일</b>' +
            '<small>평균 상단 ' + tmNum(dt.mean, 1) + '일 / 하단 ' + tmNum(dl.mean, 1) + '일 · 손익비 ' + tmNum(d.risk_reward, 2) + '</small></div>' +
        '</div>' +
        '<div class="tm-grid">' +
          '<div class="tm-box"><div class="tm-h">📊 소요 일수 분포 — 상단 빨강 · 하단 파랑 (구간별 도달 횟수)</div>' +
            '<div class="tm-hist">' + histHtml + '</div>' +
            '<div class="xs dim">상단 p10 ' + tmNum(dt.p10, 0) + '일 · p90 ' + tmNum(dt.p90, 0) + '일 / 하단 p10 ' + tmNum(dl.p10, 0) + '일 · p90 ' + tmNum(dl.p90, 0) + '일 · 최대 ' + (sim.horizon_days || 0) + '거래일</div></div>' +
          '<div class="tm-box"><div class="tm-h">🧪 60일 실제 일봉 변동성 · 역사적 백테스트</div>' +
            '<div class="tm-kv"><span>일 변동성 (60일)</span><b>' + tmNum(vol.sigma_daily_pct, 2) + '%</b></div>' +
            '<div class="tm-kv"><span>연환산 변동성</span><b>' + tmNum(vol.sigma_annual_pct, 1) + '%</b></div>' +
            '<div class="tm-kv"><span>60일 평균 일수익률</span><b>' + tmNum(vol.mu_used_daily_pct, 3) + '%</b></div>' +
            '<div class="tm-kv"><span>과거 60일 백테스트 (상단 먼저)</span><b>' + tmNum(bt.target_first_pct, 1) + '%</b></div>' +
            '<div class="tm-kv"><span>과거 60일 백테스트 (하단 먼저)</span><b>' + tmNum(bt.lower_first_pct, 1) + '%</b></div>' +
            '<div class="tm-kv"><span>백테스트 표본 · 기간</span><b>' + (bt.n || 0) + '개 · ' + (bt.horizon_days || 0) + '거래일</b></div>' +
            '<div class="tm-kv"><span>기준가 / 상단 / 하단</span><b>' + esc(d.base) + ' / ' + esc(d.target) + ' / ' + esc(d.lower) + '</b></div>' +
          '</div>' +
        '</div>' +
        '<div class="tm-h" style="margin-top:10px">🧭 11단계 점검 요약 — 추세 · 거래량 · 뉴스 · 변동성 · 손익비 · 타임머신 확률</div>' +
        '<div class="tm-steps">' + stepsHtml + '</div>' +
        '<div class="tm-legal">' + esc(d.legal || '투자 권유 아님(점검용)') + ' · 빨강 = 상단 목표 우세 · 파랑 = 하단 기준 주의 · 중립 = 방향성 약함 · ' +
          (d.word_audit && d.word_audit.ok ? '금지 단어 0건 검사 통과' : '문구 검사 확인 필요') + ' · 계산 ' + (d.elapsed_ms || 0) + 'ms</div>';
    }
    function tmRun(auto) {
      if (!hasAdmin()) return;
      var sym = D.sym || (D.data && D.data.symbol) || '';
      if (!sym) { if (!auto) toast('먼저 종목을 교차 분석해 주세요.'); return; }
      if (TM.busy) return;
      TM.busy = true;
      var out = tmEl('tmOut');
      if (out) out.innerHTML = '<div class="panel panel-pad muted sm">⏳ 60일 일봉 변동성으로 몬테카를로 10,000회 시뮬레이션 계산 중…</div>';
      var btn = tmEl('tmRun');
      if (btn) { btn.disabled = true; btn.textContent = '계산 중…'; }
      var body = { symbol: sym, horizon: Number((tmEl('tmHorizon') || {}).value) || 60, sims: 10000 };
      var bv = Number((tmEl('tmBase') || {}).value), tv = Number((tmEl('tmTarget') || {}).value), lv = Number((tmEl('tmLower') || {}).value);
      if (bv > 0) body.base = bv;
      if (tv > 0) body.target = tv;
      if (lv > 0) body.lower = lv;
      token().then(function (t) {
        if (!t) throw new Error('관리자 인증이 만료되었습니다. 다시 인증해 주세요.');
        return post('api/desk/timemachine', body);
      }).then(function (d) {
        TM.busy = false;
        if (btn) { btn.disabled = false; btn.textContent = '⏳ 타임머신 10,000회'; }
        if (d && d.adminOnly) { D.tok = ''; D.exp = 0; throw new Error('관리자 인증이 필요합니다.'); }
        TM.data = d;
        tmRender(d);
      }).catch(function (e) {
        TM.busy = false;
        if (btn) { btn.disabled = false; btn.textContent = '⏳ 타임머신 10,000회'; }
        tmRender({ ok: false, error: (e && e.message) || '네트워크 오류가 발생했습니다.' });
      });
    }

    /* ── 🤖 7역할 AI 모의 트레이딩 팀 (가상 1,000만 원 · 실거래 아님 · 2026-12-22 #57652·#57660) ──
       전부 가상 원장 기록이다 — 실주문 0건 · 증권사 계좌 연동 0건 · 출금/이체 0건.
       표시는 빨강(상승 우위) / 파랑(하락 우위) / 중립, 진입(가상 포지션 시작) / 청산(가상 포지션 종료), 점검용(투자 권유 아님)만 쓴다. */
    var PT = { busy: false, data: null, loaded: false };
    function ptEl(id) { return document.getElementById(id); }
    function ptNum(v, d) { return (v == null || isNaN(Number(v))) ? '–' : numTx(Number(v), d == null ? 1 : d); }
    function ptWon(v) { return (v == null || isNaN(Number(v))) ? '–' : (Math.round(Number(v)).toLocaleString('ko-KR') + '원'); }
    function ptPct(v, d) {
      if (v == null || isNaN(Number(v))) return '–';
      var n = Number(v);
      return (n > 0 ? '+' : '') + n.toFixed(d == null ? 2 : d) + '%';
    }
    function ptCol(s) { return s === 'red' ? 'var(--up)' : s === 'blue' ? 'var(--down)' : 'var(--watch)'; }
    function ptChip(s, label) {
      var c = ptCol(s);
      return '<span class="tm-chip" style="color:' + c + ';border-color:' + c + '55">' + esc(label || s) + '</span>';
    }
    function ptPortfolioCards(pf) {
      pf = pf || {};
      var ret = Number(pf.netPnlPct || 0);
      var rc = ret > 0 ? 'var(--up)' : ret < 0 ? 'var(--down)' : 'var(--watch)';
      var win = pf.winRatePct == null ? '–' : Number(pf.winRatePct).toFixed(1) + '%';
      return '<div class="tm-cards pt-cards">' +
        '<div class="tm-card"><em>가상 자산 (시작 1,000만 원)</em><b>' + ptWon(pf.equityKrw) + '</b>' +
          '<small>가상 현금 ' + ptWon(pf.cashKrw) + ' · 투입 ' + ptWon(pf.investedKrw) + ' (' + ptNum(pf.exposurePct, 1) + '%)</small></div>' +
        '<div class="tm-card"><em>가상 수익률</em><b style="color:' + rc + '">' + ptPct(pf.netPnlPct, 2) + '</b>' +
          '<small>평가 손익 ' + ptWon(pf.netPnlKrw) + ' · 누적 가상 비용 ' + ptWon(pf.feesKrw) + '</small></div>' +
        '<div class="tm-card"><em>가상 승률</em><b>' + esc(win) + '</b>' +
          '<small>청산 ' + (pf.tradesCount || 0) + '회 · 이익 ' + (pf.wins || 0) + ' / 손실 ' + (pf.losses || 0) + ' · 손익비 ' + (pf.profitFactor == null ? '–' : pf.profitFactor) + '</small></div>' +
        '<div class="tm-card"><em>최대 낙폭 (MDD)</em><b>' + ptNum(pf.mddPct, 2) + '%</b>' +
          '<small>보유 가상 포지션 ' + (pf.positionsCount || 0) + ' / ' + (pf.maxPositions || 5) + ' · 라운드 ' + (pf.roundCount || 0) + '회</small></div>' +
      '</div>';
    }
    function ptRolesHtml(roles) {
      return '<div class="dk-grid pt-grid">' + (roles || []).map(function (a) {
        var c = ptCol(a.state);
        return '<article class="dk-ag" style="--c:' + c + '">' +
          '<div class="dk-ag-h"><span class="dk-id">' + esc(a.id) + '</span><b>' + esc(a.ko) + '</b>' +
            '<span class="dk-st" style="color:' + c + ';border-color:' + c + '55">' + esc(a.color_label || '중립') + '</span></div>' +
          '<div class="dk-role">' + esc(a.role) + '</div>' +
          (a.score != null ? '<div class="dk-ag-sc"><span class="dk-num" style="color:' + c + '">' + ptNum(a.score, 1) + '</span>' +
            '<div class="dk-bar"><i style="width:' + Math.max(2, Math.min(100, Number(a.score) || 0)) + '%;background:' + c + '"></i></div></div>' : '') +
          '<div class="dk-hl">' + esc(a.headline) + '</div>' +
          '<ul class="dk-ls">' + (a.lines || []).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
          ((a.metrics || []).length ? '<div class="dk-mt">' + a.metrics.map(function (m) {
            return '<span class="dk-m">' + esc(m.k) + ' <b>' + esc(m.v) + '</b></span>';
          }).join('') + '</div>' : '') +
        '</article>';
      }).join('') + '</div>';
    }
    function ptPositionsHtml(poss) {
      return '<div class="pt-list">' + (poss || []).map(function (p) {
        var up = Number(p.unrealPct || 0);
        var c = up > 0 ? 'var(--up)' : up < 0 ? 'var(--down)' : 'var(--watch)';
        return '<div class="pt-row">' +
          '<div class="pt-r-main"><b>' + esc(p.name || '') + '</b> <span class="xs dim">' + esc(p.symbol || '') + ' · ' + esc(p.qty) + '주 · 진입 ' + esc(p.entryPxKrw) + '원</span></div>' +
          '<div class="pt-r-sub">현재 ' + esc(p.lastPxKrw) + '원 · 평가 <b style="color:' + c + '">' + ptPct(p.unrealPct, 2) + '</b> (' + ptWon(p.unrealKrw) + ')</div>' +
          '<div class="pt-r-sub">하단 방어선 ' + esc(p.stopPxKrw) + '원 · 상단 청산선 ' + esc(p.takePxKrw) + '원 · 라운드 #' + esc(p.entryRound || '–') + ' 진입</div>' +
        '</div>';
      }).join('') + '</div>';
    }
    function ptRecordsHtml(recs) {
      if (!recs || !recs.length) return '<div class="panel panel-pad muted sm">아직 가상 청산 기록이 없습니다. 가상 진입 후 하단 방어선(-5%)·상단 청산선(+8%) 또는 신호 약화 시 가상 청산이 기록됩니다.</div>';
      return '<div class="pt-list">' + recs.map(function (t) {
        var pnl = Number(t.netPnlPct || 0);
        var c = pnl > 0 ? 'var(--up)' : pnl < 0 ? 'var(--down)' : 'var(--watch)';
        return '<div class="pt-row">' +
          '<div class="pt-r-main"><b>' + esc(t.name || '') + '</b> <span class="xs dim">' + esc(t.symbol || '') + ' · ' + esc(t.qty) + '주 · ' + esc(t.result || '') + '</span>' +
            '<b style="color:' + c + '">' + ptPct(t.netPnlPct, 2) + '</b></div>' +
          '<div class="pt-r-sub">' + esc(t.entryPxKrw) + '원 → ' + esc(t.exitPxKrw) + '원 · ' + ptWon(t.netPnlKrw) + ' · ' + esc(t.reason || '') + '</div>' +
          '<div class="pt-r-sub">' + esc(t.entryAt || '') + ' 진입 → ' + esc(t.exitAt || '') + ' 청산 · 라운드 #' + esc(t.entryRound || '–') + ' → #' + esc(t.exitRound || '–') + '</div>' +
        '</div>';
      }).join('') + '</div>';
    }
    function ptRoundsHtml(rounds) {
      if (!rounds || !rounds.length) return '';
      return '<div class="pt-list">' + rounds.slice().reverse().map(function (r) {
        var c = ptCol(r.verdict);
        return '<div class="pt-round"><span class="tm-no">#' + esc(r.id) + '</span>' +
          '<span class="pt-r-sym">' + esc(r.name || '') + ' ' + esc(r.symbol || '') + '</span>' +
          '<span class="tm-chip" style="color:' + c + ';border-color:' + c + '55">' + esc(r.verdictLabel || r.verdict || '') + '</span>' +
          '<span class="pt-r-act">' + esc(r.actionLabel || r.action || '') + '</span>' +
          '<span class="xs dim">' + esc((r.at || '').slice(11, 16)) + ' · 가상 자산 ' + ptWon(r.equityKrw) + '</span></div>';
      }).join('') + '</div>';
    }
    function ptRender(d) {
      var o = ptEl('ptOut');
      if (!o) return;
      if (!d || d.ok === false) {
        o.innerHTML = '<div class="panel panel-pad"><div class="err"><b>' + esc((d && d.error) || '모의 트레이딩 결과를 불러오지 못했습니다.') + '</b>' +
          '<div class="sm" style="margin-top:6px">잠시 후 다시 시도해 주세요. · 점검용(투자 권유 아님)</div></div></div>';
        try { if (window.DJS_RADAR) window.DJS_RADAR.ingest(d || { ok: false }, 'status'); } catch (e0) {}
        return;
      }
      PT.data = d;
      var pf = d.portfolio || {};
      var html = ptPortfolioCards(pf);
      if (d.round) {
        var v = d.consensus || {}, dec = d.decision || {}, rc = ptCol(dec.color || v.verdict);
        html = '<div class="tm-verdict" style="border-color:' + rc + '55">' +
            ptChip(dec.color || v.verdict, (v.color_label || '중립')) +
            '<b style="color:' + rc + '">' + esc(dec.label || '') + '</b>' +
            '<span class="chip">' + esc(d.round.name || '') + ' · ' + esc(d.round.symbol || '') + '</span>' +
            '<span class="chip">라운드 #' + esc(d.round.id || '') + '</span>' +
            '<span class="chip">' + (d.round.market === 'US' ? '미국장' : '한국장') + '</span>' +
            '<div class="tm-vsum">' + esc(dec.reason || '') + ' · ' + esc(v.label || '') + ' · 빨강 ' + ((v.votes || {}).red || 0) + ' · 파랑 ' + ((v.votes || {}).blue || 0) + ' · 중립 ' + ((v.votes || {}).gray || 0) + '</div>' +
          '</div>' + html;
      } else {
        html = '<div class="xs dim" style="margin-bottom:6px">아직 실행 전인 가상 원장입니다. 위의 <b>⚡ 전체 시장 자동 스캔 + 자동 정리 실행</b> 버튼을 누르면 7역할이 판정하고 가상 진입·청산을 기록합니다.</div>' + html;
      }
      var tm = d.timemachine;
      if (tm && tm.ok) {
        html += '<div class="tm-box" style="margin-top:8px"><div class="tm-h">⏳ 타임머신 10,000회 확률 검증 (역할 4)</div>' +
          '<div class="tm-kv"><span>상단 목표(+5%) 먼저 도달</span><b style="color:var(--up)">' + ptNum(tm.prob_target_pct, 2) + '%</b></div>' +
          '<div class="tm-kv"><span>하단 기준(-5%) 먼저 도달</span><b style="color:var(--down)">' + ptNum(tm.prob_lower_pct, 2) + '%</b></div>' +
          '<div class="tm-kv"><span>미도달 · 시뮬레이션</span><b>' + ptNum(tm.prob_neither_pct, 2) + '% · ' + (tm.n_sims || 0).toLocaleString('ko-KR') + '회 · ' + (tm.horizon_days || 0) + '거래일</b></div>' +
          '<div class="tm-kv"><span>과거 백테스트(상단 먼저 / 하단 먼저)</span><b>' + ptNum((tm.backtest || {}).target_first_pct, 1) + '% / ' + ptNum((tm.backtest || {}).lower_first_pct, 1) + '%</b></div>' +
        '</div>';
      }
      html += '<div class="sec-head" style="margin-top:8px"><span class="sec-idx">7</span><span class="sec-title">역할별 판정 — 7역할 AI 모의 트레이딩 팀</span>' +
        '<span class="sec-note">' + (d.round ? '라운드 #' + esc(d.round.id) : '대기') + '</span></div>';
      html += ptRolesHtml(d.roles);
      if ((d.positions || []).length) {
        html += '<div class="tm-h" style="margin-top:10px">📌 보유 가상 포지션 (' + d.positions.length + ' / ' + (pf.maxPositions || 5) + ') — 가상 · 실주문 아님</div>' + ptPositionsHtml(d.positions);
      }
      html += '<div class="tm-h" style="margin-top:10px">🧾 최근 가상 청산 기록 — 가상 원장 (투자 권유 아님)</div>' + ptRecordsHtml(d.records || []);
      if ((d.recentRounds || []).length) {
        html += '<div class="tm-h" style="margin-top:10px">🕘 최근 모의 라운드</div>' + ptRoundsHtml(d.recentRounds);
      }
      html += '<div class="tm-legal">' + esc(d.legal || '점검용 · 투자 권유 아님 · 가상 모의 기록(실거래 0건 · 계좌 연동 없음)') +
        ' · 실주문 0건 · 계좌 연동 0건 · 출금 권한 없음 · ' +
        (d.word_audit && d.word_audit.ok ? '금지 단어 0/0 검사 통과' : '문구 검사 확인 필요') +
        (d.elapsed_ms ? ' · 계산 ' + d.elapsed_ms + 'ms' : '') + '</div>';
      o.innerHTML = html;
      try { if (window.DJS_RADAR) window.DJS_RADAR.ingest(d, 'round'); } catch (e0) {}
    }
    function ptHeaders(t) {
      var h = { 'Accept': 'application/json', 'Cache-Control': 'no-store' };
      if (t) h['X-Desk-Token'] = t;
      return h;
    }
    function ptLoad() {
      if (!hasAdmin() || PT.busy) return;
      token().then(function (t) {
        if (!t) throw new Error('관리자 인증이 만료되었습니다. 다시 인증해 주세요.');
        return fetch(withDev('api/desk/paper-trade'), { method: 'GET', headers: ptHeaders(t), cache: 'no-store' })
          .then(function (r) { return r.json(); });
      }).then(function (d) {
        if (d && d.adminOnly) { D.tok = ''; D.exp = 0; try { if (window.DJS_RADAR) window.DJS_RADAR.ingest({ ok: false, adminOnly: true }, 'status'); } catch (e0) {} return; }
        if (!(d && d.ok)) { try { if (window.DJS_RADAR) window.DJS_RADAR.ingest(d || { ok: false }, 'status'); } catch (e0) {} }
        if (d && d.ok) {
          PT.loaded = true;
          var cur = ptEl('ptSymbol');
          if (cur && !cur.value) cur.value = D.sym || (D.data && D.data.symbol) || (S.report && S.report.symbol) || '';
          if (d.lastCycle) {
            ptAutoRender({ ok: true, lastCycle: d.lastCycle, portfolio: d.portfolio, positions: d.positions,
              records: d.records, recentRounds: d.recentRounds, legal: d.legal, word_audit: d.word_audit });
          } else {
            ptRender(d);
          }
        }
      }).catch(function () { try { if (window.DJS_RADAR) window.DJS_RADAR.ingest({ ok: false, error: '네트워크 오류' }, 'status'); } catch (e0) {} });
    }
    function ptRun() {
      if (!hasAdmin() || PT.busy) return;
      var inp = ptEl('ptSymbol');
      var sym = String((inp && inp.value) || '').trim() || D.sym || (D.data && D.data.symbol) || (S.report && S.report.symbol) || '';
      if (!sym) { toast('모의 트레이딩할 종목을 입력해 주세요(예: 005930 · NVDA).'); return; }
      PT.busy = true;
      var out = ptEl('ptOut'), btn = ptEl('ptRun');
      if (out && !PT.data) out.innerHTML = '<div class="panel panel-pad muted sm">🤖 7역할이 교차 검증 중입니다 — 시장 · 차트 · 수급 · 타임머신 10,000회 · 리스크 한도…</div>';
      if (btn) { btn.disabled = true; btn.textContent = '계산 중…'; }
      function done() { PT.busy = false; if (btn) { btn.disabled = false; btn.textContent = '🤖 모의 라운드 실행'; } }
      token().then(function (t) {
        if (!t) throw new Error('관리자 인증이 만료되었습니다. 다시 인증해 주세요.');
        return post('api/desk/paper-trade/run', { symbol: sym });
      }).then(function (d) {
        done();
        if (d && d.adminOnly) { D.tok = ''; D.exp = 0; throw new Error('관리자 인증이 필요합니다.'); }
        if (d && d.ok && d.round) { if (inp) inp.value = d.round.symbol || sym; PT.loaded = true; }
        ptRender(d);
      }).catch(function (e) {
        done();
        ptRender({ ok: false, error: (e && e.message) || '네트워크 오류가 발생했습니다.' });
      });
    }
    function ptReset() {
      if (!hasAdmin() || PT.busy) return;
      if (typeof window.confirm === 'function' && !window.confirm('가상 원장을 초기 가상 자본 1,000만 원으로 초기화할까요? 가상 기록만 지워지며 실거래·계좌와 무관합니다.')) return;
      PT.busy = true;
      var btn = ptEl('ptReset');
      if (btn) btn.disabled = true;
      function done() { PT.busy = false; if (btn) btn.disabled = false; }
      token().then(function (t) {
        if (!t) throw new Error('관리자 인증이 만료되었습니다. 다시 인증해 주세요.');
        return post('api/desk/paper-trade/reset', {});
      }).then(function (d) {
        done();
        if (d && d.adminOnly) { D.tok = ''; D.exp = 0; throw new Error('관리자 인증이 필요합니다.'); }
        ptRender(d);
      }).catch(function (e) {
        done();
        ptRender({ ok: false, error: (e && e.message) || '초기화에 실패했습니다.' });
      });
    }

    /* ── ⚡ 원클릭 자동 스캔 + 자동 정리 (2026-12-22) ──
       버튼 한 번으로 시장 전체 스캔 → 7역할·타임머신 10,000회 검증 → 가상 진입 → 자동 가상 정리.
       실주문 0건 · 계좌 연동 0건 · 모든 표시는 가상 원장 기록이다. */
    function ptPx(v, market) {
      if (v == null || isNaN(Number(v))) return '–';
      var n = Number(v);
      if (market === 'US') return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return Math.round(n).toLocaleString('ko-KR') + '원';
    }
    function ptKindBadge(k) {
      if (k === '당일 급등') return '<span class="pt-kind surge">🔥 당일 급등</span>';
      if (k === '우상향 추세') return '<span class="pt-kind trend">📈 우상향 추세</span>';
      return '<span class="pt-kind">' + esc(k || '후보') + '</span>';
    }
    function ptGuideHtml(g, market) {
      if (!g) return '';
      var pz = g.pullbackZone || {};
      return '<div class="pt-guide">' +
        '<div class="pt-g pull"><em>눌림 지지 구간 (가상 진입 참고)</em><b>' + ptPx(pz.low, market) + ' ~ ' + ptPx(pz.high, market) + '</b></div>' +
        '<div class="pt-g break"><em>돌파 관찰선</em><b>' + ptPx(g.breakoutPrice, market) + '</b></div>' +
        '<div class="pt-g target"><em>상단 목표선</em><b>' + ptPx(g.targetPrice, market) + '</b></div>' +
        '<div class="pt-g stop"><em>하단 기준선</em><b>' + ptPx(g.stopPrice, market) + '</b></div>' +
        '<div class="pt-g rr"><em>위험 대비 목표 비율</em><b>' + esc(g.rrRatio || '–') + '</b></div>' +
      '</div>' +
      (g.timingNote ? '<div class="pt-cand-note">⏱ ' + esc(g.timingNote) + '</div>' : '') +
      (g.supportBasis ? '<div class="pt-cand-meta"><span>지지 근거: ' + esc(g.supportBasis) + '</span></div>' : '');
    }
    function ptCandidateCard(c) {
      var mk = c.market === 'US' ? 'US' : 'KR';
      var chg = Number(c.changePct || 0);
      var cc = chg > 0 ? 'var(--up)' : chg < 0 ? 'var(--down)' : 'var(--watch)';
      var vc = ptCol(c.verdict);
      var tm = c.timemachine || {};
      var pt = Number(tm.probTargetPct || 0), pl = Number(tm.probLowerPct || 0);
      var tot = pt + pl;
      var wUp = tot > 0 ? (pt / tot * 100) : 50;
      var roles = (c.roles || []).map(function (r) {
        return esc(r.id) + ' ' + (r.state === 'red' ? '빨강' : r.state === 'blue' ? '파랑' : '중립');
      }).join(' · ');
      return '<article class="pt-cand' + (c.entered ? ' entered' : '') + '">' +
        '<div class="pt-cand-top">' + ptKindBadge(c.kind) +
          '<span class="pt-cand-name">' + esc(c.name || '') + '</span>' +
          '<span class="pt-cand-sub">' + esc(c.symbol || '') + ' · ' + (mk === 'US' ? '미국' : '한국') + '</span>' +
          '<span class="pt-cand-chg" style="color:' + cc + '">' + ptPct(chg, 2) + '</span>' +
          '<span class="pt-cand-price">' + ptPx(c.price, mk) + '</span>' +
        '</div>' +
        '<div class="pt-cand-meta">' +
          '<span class="tm-chip" style="color:' + vc + ';border-color:' + vc + '55">7역할 ' + esc(c.colorLabel || '중립') + ' · ' + ptNum(c.consensusScore, 1) + '</span>' +
          '<span>빨강 ' + ((c.votes || {}).red || 0) + ' · 파랑 ' + ((c.votes || {}).blue || 0) + ' · 중립 ' + ((c.votes || {}).gray || 0) + '</span>' +
          (c.scanScore != null ? '<span>스캔 점수 ' + ptNum(c.scanScore, 1) + '</span>' : '') +
          (c.eligible ? '<span style="color:var(--amber);font-weight:800">가상 진입 조건 충족</span>' : '') +
        '</div>' +
        '<div class="pt-tm-bar"><i class="up" style="width:' + wUp.toFixed(1) + '%"></i><i class="down" style="width:' + (100 - wUp).toFixed(1) + '%"></i></div>' +
        '<div class="pt-tm-leg"><span>타임머신 상단 도달 <b style="color:var(--up)">' + ptNum(tm.probTargetPct, 2) + '%</b></span>' +
          '<span>하단 기준 도달 <b style="color:var(--down)">' + ptNum(tm.probLowerPct, 2) + '%</b></span></div>' +
        ptGuideHtml(c.entryGuide, mk) +
        '<div class="pt-cand-meta">' + roles + '</div>' +
        '<div class="pt-cand-act ' + (c.entered ? 'ok' : 'no') + '">' + (c.entered ? '✅ ' : '⏸ ') + esc(c.actionLabel || '') + (c.reason ? ' — ' + esc(c.reason) : '') + '</div>' +
      '</article>';
    }
    function ptAutoRender(d) {
      var o = ptEl('ptOut');
      if (!o) return;
      if (!d || d.ok === false) {
        o.innerHTML = '<div class="panel panel-pad"><div class="err"><b>' + esc((d && d.error) || '자동 스캔 결과를 불러오지 못했습니다.') + '</b>' +
          '<div class="sm" style="margin-top:6px">잠시 후 다시 시도해 주세요. · 점검용(투자 권유 아님)</div></div></div>';
        try { if (window.DJS_RADAR) window.DJS_RADAR.ingest(d || { ok: false }, 'status'); } catch (e0) {}
        return;
      }
      PT.data = d;
      var lc = d.lastCycle || {};
      var cyc = d.cycle || lc;
      var cands = d.candidates || lc.candidates || [];
      var surges = d.surge_candidates || lc.surge_candidates || [];
      var trends = d.trend_candidates || lc.trend_candidates || [];
      var closed = d.autoClosed || cyc.autoClosed || [];
      var opened = d.autoOpened || cyc.autoOpened || [];
      var pf = d.portfolio || {};
      var positions = d.positions || [];
      var records = d.records || [];
      var kc = cyc.countsByKind || {};
      var pr = cyc.params || {};
      var mkTx = function (m) { return m === 'KR' ? '한국장' : (m === 'US' ? '미국장' : '전체(KR+US)'); };

      var html = '<div class="pt-cycle-cards">' +
        '<div class="tm-card"><em>① 이번 스캔 종목 수</em><b>' + ptNum(cyc.scanCount, 0) + '</b><small>' + esc(mkTx(cyc.market || 'ALL')) + ' 후보 풀 · 선별 후보 ' + cands.length + '종목</small></div>' +
        '<div class="tm-card"><em>선별 후보</em><b>' + cands.length + '종목</b><small>🔥 당일 급등 ' + (kc['당일 급등'] != null ? kc['당일 급등'] : surges.length) + ' · 📈 우상향 추세 ' + (kc['우상향 추세'] != null ? kc['우상향 추세'] : trends.length) + '</small></div>' +
        '<div class="tm-card"><em>자동 가상 진입</em><b>' + (cyc.autoOpenedCount != null ? cyc.autoOpenedCount : opened.length) + '건</b><small>' + ptWon(cyc.enteredKrw || 0) + ' · 보유 ' + positions.length + ' / ' + (pf.maxPositions || 5) + '종목</small></div>' +
        '<div class="tm-card"><em>자동 가상 정리</em><b>' + (cyc.autoClosedCount != null ? cyc.autoClosedCount : closed.length) + '건</b><small>상단 목표 도달 · 하단 기준 도달 · 고점 대비 추적 정리</small></div>' +
      '</div>' +
      '<div class="xs dim" style="margin-bottom:6px">기준 ' + esc(cyc.at || d.asOf || '–') + ' · 점검 포지션 ' + (cyc.checkedPositions != null ? cyc.checkedPositions : 0) + '개 · 평가 후보 ' + (cyc.evaluatedCount != null ? cyc.evaluatedCount : cands.length) + '종목 · 기준 상단 목표 +' + ptNum(pr.topPct, 1) + '% / 하단 기준 ' + ptNum(pr.stopPct, 1) + '% / 추적 정리 ' + ptNum(pr.trailPct, 1) + '% · 후보 수 ' + (pr.maxPick || 6) + '</div>' +
      ptPortfolioCards(pf) +
      '<div class="sec-head" style="margin-top:8px"><span class="sec-idx">②</span><span class="sec-title">보유 가상 포지션 (' + positions.length + ' / ' + (pf.maxPositions || 5) + ')</span><span class="sec-note">가상 · 실주문 아님</span></div>';
      if (!positions.length) {
        html += '<div class="panel panel-pad muted sm">현재 보유 중인 가상 포지션이 없습니다. 위 ⚡ 버튼으로 자동 스캔을 실행하면 조건을 통과한 종목이 가상 진입됩니다.</div>';
      } else {
        html += '<div class="pt-pos-wrap"><table class="pt-pos-table"><thead><tr><th>종목 · 유형</th><th>진입가</th><th>현재가</th><th>가상 수익률</th><th>상단 목표선</th><th>하단 기준선</th></tr></thead><tbody>' +
          positions.map(function (p) {
            var mk = p.market === 'US' ? 'US' : 'KR';
            var up = Number(p.unrealPct || 0);
            var cc = up > 0 ? 'var(--up)' : up < 0 ? 'var(--down)' : 'var(--watch)';
            var g = p.entryGuide || {};
            var tgt = p.targetPx != null ? ptPx(p.targetPx, mk) : ptPx(p.takePxKrw, 'KR');
            var stp = p.stopPx != null ? ptPx(p.stopPx, mk) : ptPx(p.stopPxKrw, 'KR');
            return '<tr>' +
              '<td>' + ptKindBadge(p.kind) + ' <b>' + esc(p.name || '') + '</b> <span class="xs dim">' + esc(p.symbol || '') + ' · ' + esc(p.qty) + '주</span></td>' +
              '<td class="num">' + ptPx(p.entryPx, mk) + '</td>' +
              '<td class="num">' + ptPx(p.lastPx, mk) + '</td>' +
              '<td class="num" style="color:' + cc + '">' + ptPct(up, 2) + '</td>' +
              '<td class="num" style="color:var(--up)">' + tgt + '</td>' +
              '<td class="num" style="color:var(--down)">' + stp + '</td>' +
            '</tr>';
          }).join('') + '</tbody></table></div>';
      }
      html += '<div class="sec-head" style="margin-top:10px"><span class="sec-idx">③</span><span class="sec-title">최근 자동 정리(가상 청산) 기록</span><span class="sec-note">상단 목표 · 하단 기준 · 고점 대비 추적</span></div>';
      var cl = closed.length ? closed : records.slice(0, 6);
      html += cl.length ? ptRecordsHtml(cl)
        : '<div class="panel panel-pad muted sm">아직 자동 정리 기록이 없습니다. 보유 가상 포지션이 상단 목표(+)·하단 기준(-)·고점 대비 추적(%)에 도달하면 다음 실행에서 자동 가상 정리됩니다.</div>';
      html += '<div class="sec-head" style="margin-top:12px"><span class="sec-idx">🔥</span><span class="sec-title">금일 급등 가능 &amp; 우상향 후보 · 가격 구간(가상 진입 참고)</span><span class="sec-note">' + cands.length + '종목</span></div>';
      var ordered = surges.concat(trends);
      if (!ordered.length) ordered = cands;
      html += ordered.length
        ? '<div class="pt-cand-grid">' + ordered.map(ptCandidateCard).join('') + '</div>'
        : '<div class="panel panel-pad muted sm">이번 스캔에서 조건에 맞는 후보를 찾지 못했습니다. 시장 상황에 따라 다시 실행해 주세요.</div>';
      html += '<div class="tm-legal">' + esc(d.legal || '점검용 · 투자 권유 아님 · 가상 모의 기록(실거래 0건 · 계좌 연동 없음)') +
        ' · 실주문 0건 · 계좌 연동 0건 · 출금 권한 없음 · ' +
        (d.word_audit && d.word_audit.ok ? '금지 단어 0건 검사 통과' : '문구 검사 확인 필요') +
        (d.elapsedMs ? ' · 계산 ' + d.elapsedMs + 'ms' : '') + '</div>';
      o.innerHTML = html;
      try { if (window.DJS_RADAR) window.DJS_RADAR.ingest(d, 'cycle'); } catch (e0) {}
    }
    function ptAutoRun() {
      if (!hasAdmin() || PT.busy) return;
      var btn = ptEl('ptAutoRun'), out = ptEl('ptOut');
      var market = (ptEl('ptMarket') && ptEl('ptMarket').value) || 'ALL';
      var top = parseFloat((ptEl('ptTopPct') && ptEl('ptTopPct').value) || '5');
      var stop = parseFloat((ptEl('ptStopPct') && ptEl('ptStopPct').value) || '-5');
      var trail = parseFloat((ptEl('ptTrailPct') && ptEl('ptTrailPct').value) || '3');
      var pick = parseInt((ptEl('ptMaxPick') && ptEl('ptMaxPick').value) || '6', 10);
      if (!(top > 0)) top = 5;
      if (!(stop < 0)) stop = -Math.abs(stop || 5);
      if (!(trail > 0)) trail = 3;
      if (!(pick >= 1)) pick = 6;
      PT.busy = true;
      if (btn) { btn.disabled = true; btn.textContent = '⚡ 시장 전체 스캔 중…'; }
      try { if (window.DJS_RADAR) window.DJS_RADAR.scanStart(market); } catch (e0) {}
      if (out) out.innerHTML = '<div class="panel panel-pad muted sm">⚡ 시장 전체를 스캔하고 있습니다 — 한국·미국 후보 수집 → 7역할·타임머신 10,000회 검증 → 가상 진입·자동 정리… (수십 초 걸릴 수 있습니다)</div>';
      function done() { PT.busy = false; if (btn) { btn.disabled = false; btn.textContent = '⚡ 전체 시장 자동 스캔 + 자동 정리 실행'; } }
      function call(tok) {
        var ctl = new AbortController();
        var timer = setTimeout(function () { ctl.abort(); }, 115000);
        var h = { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Cache-Control': 'no-store' };
        if (tok) h['X-Desk-Token'] = tok;
        var body = { market: market, max_pick: pick, top_pct: top, stop_pct: stop, trail_pct: trail };
        return fetch(withDev('api/desk/paper-trade/auto-cycle'), { method: 'POST', headers: h, body: JSON.stringify(body), signal: ctl.signal })
          .then(function (r) { return r.json(); })
          .finally(function () { clearTimeout(timer); });
      }
      token().then(function (t) {
        if (!t) throw new Error('관리자 인증이 만료되었습니다. 다시 인증해 주세요.');
        return call(t);
      }).then(function (d) {
        done();
        if (d && d.adminOnly) { D.tok = ''; D.exp = 0; throw new Error('관리자 인증이 만료되었습니다. 다시 인증해 주세요.'); }
        if (d && d.ok) { PT.loaded = true; ptAutoRender(d); }
        else ptAutoRender({ ok: false, error: (d && d.error) || '자동 스캔 결과를 불러오지 못했습니다.' });
      }).catch(function (e) {
        done();
        ptAutoRender({ ok: false, error: (e && e.message) || '네트워크 오류가 발생했습니다.' });
      });
    }

    function render(d) {
      if (D.timer) { clearInterval(D.timer); D.timer = 0; }
      var box = $('#deskBody');
      if (!box) return;
      if (!d || d.ok === false) {
        box.innerHTML = '<div class="panel panel-pad"><div class="err"><b>' +
          (d && d.adminOnly ? '관리자 인증이 필요합니다.' : '교차 분석을 불러오지 못했습니다.') + '</b>' +
          '<div class="sm" style="margin-top:6px">' + esc((d && d.error) || '잠시 후 다시 시도해 주세요.') + '</div>' +
          (d && d.adminOnly ? '<div class="xs dim" style="margin-top:8px;word-break:keep-all">로고를 5회 누르거나 주소에 ?adm=1 을 붙여 관리자 암호를 다시 입력해 주세요.</div>' : '') +
          '</div></div>';
        return;
      }
      D.data = d;
      D.at = Date.now();
      $('#dkSym').textContent = d.name + ' · ' + d.symbol;
      $('#dkMarket').textContent = (d.market === 'US' ? '미국장' : '한국장') + ' · ' + priceTx(d.price, d.market);
      $('#dkAsOf').textContent = '기준 ' + (timeTx(d.asOf) || '–') + ' · 계산 ' + (d.builtAt || '–').slice(11, 16);
      var html = headHTML(d.head, d);
      html += '<div class="sec-head"><span class="sec-idx">7</span><span class="sec-title">역할별 교차 검증</span>' +
        '<span class="sec-note">AGENTS</span></div><div class="dk-grid">' +
        (d.agents || []).map(agentHTML).join('') + '</div>';
      html += simHTML(d.sim);
      html += legalLine();
      html += '<div class="disclaimer">' + esc(d.disclaimer || DISCLAIMER) + '</div>';
      box.innerHTML = html;
      var ptInp = ptEl('ptSymbol');
      if (ptInp && !ptInp.value && d.symbol) ptInp.value = d.symbol;
      tmPrefill(d.price);
      tmRun(true);
      if (!PT.loaded) ptLoad();
    }

    function fail(msg) {
      if (D.timer) { clearInterval(D.timer); D.timer = 0; }
      var box = $('#deskBody');
      if (box) box.innerHTML = '<div class="panel panel-pad"><div class="err"><b>교차 분석을 불러오지 못했습니다.</b>' +
        '<div class="sm" style="margin-top:6px">' + esc(msg) + '</div></div></div>';
    }

    function run(sym, retried) {
      if (!hasAdmin()) { conceal(); toast('관리자 인증이 필요합니다.'); return; }
      if (D.loading) return;
      D.loading = true;
      loadSteps();
      token().then(function (t) {
        if (!t) throw new Error('관리자 인증이 만료되었습니다. 다시 인증해 주세요.');
        return post('api/desk', { symbol: sym });
      }).then(function (d) {
        D.loading = false;
        if (d && d.adminOnly && !retried) { D.tok = ''; D.exp = 0; return run(sym, true); }
        if (d && d.ok) { D.sym = String(d.symbol || sym); $('#dkSearch').value = ''; }
        render(d);
      }).catch(function (e) {
        D.loading = false;
        fail((e && e.message) || '네트워크 오류가 발생했습니다.');
      });
    }

    function load(sym) {
      if (!PT.loaded && hasAdmin()) ptLoad();
      var q = String(sym || '').trim();
      if (!q) {
        if (D.data && D.data.symbol) q = D.data.symbol;
        else if (S.report && S.report.symbol) q = S.report.symbol;
        else if (S.symbol) q = S.symbol;
      }
      /* 같은 종목을 다시 열 때는 60초 안의 결과를 그대로 쓴다(서버 계산 부담 줄임) */
      if (D.data && D.data.ok && D.sym === q && D.at && Date.now() - D.at < 60000 && !sym) { render(D.data); return; }
      if (!q) {
        var box = $('#deskBody');
        if (box) box.innerHTML = '<div class="panel panel-pad muted sm">교차 분석할 종목을 위에 입력해 주세요. 분석 탭에서 본 종목도 그대로 쓸 수 있습니다.</div>';
        return;
      }
      run(q, false);
    }

    function bind() {
      if (D.bound) return;
      D.bound = true;
      var go = $('#dkGo'), inp = $('#dkSearch'), rf = $('#dkRefresh');
      function submit() {
        var v = inp ? String(inp.value || '').trim() : '';
        if (!v) { toast('종목명 또는 코드를 입력해 주세요.'); return; }
        load(v);
      }
      if (go) go.addEventListener('click', submit);
      if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      if (rf) rf.addEventListener('click', function () { load(D.sym || (S.report && S.report.symbol)); });
      var tr = tmEl('tmRun');
      if (tr) tr.addEventListener('click', function () { tmRun(false); });
      var pr = ptEl('ptRun'), px = ptEl('ptReset'), pin = ptEl('ptSymbol'), pa = ptEl('ptAutoRun');
      if (pa) pa.addEventListener('click', function () { ptAutoRun(); });
      /* 2026-12-24 — 관리자 분석실 바로가기 탭: 맨 위에서 모의투자·타임머신·8대 에이전트로 즉시 이동 */
      $$('#dkJump [data-jk]').forEach(function (jb) {
        jb.addEventListener('click', function () {
          var k = jb.getAttribute('data-jk');
          $$('#dkJump [data-jk]').forEach(function (x) {
            x.classList.toggle('on', x === jb);
            x.setAttribute('aria-selected', x === jb ? 'true' : 'false');
          });
          var target = k === 'pt' ? ptEl('ptPanel') : (k === 'tm' ? tmEl('tmPanel') : document.getElementById('deskBody'));
          if (target && target.scrollIntoView) {
            try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e2) { target.scrollIntoView(); }
          }
        });
      });
      if (pr) pr.addEventListener('click', function () { ptRun(); });
      if (px) px.addEventListener('click', function () { ptReset(); });
      if (pin) pin.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ptRun(); } });
    }

    return {
      allowed: function () { return hasAdmin(); },
      isRevealed: isRevealed,
      reveal: function () { var ok = reveal(); bind(); return ok; },
      conceal: conceal,
      load: function (sym) { bind(); load(sym); },
      pin: adminPin,
      /* 2026-12-24 — 관리자 콘솔 '🤖 모의투자' 탭에서 원장을 바로 불러오게 */
      ptLoad: function () { bind(); ptLoad(); },
      ptAutoRun: ptAutoRun
    };
  })();
  window.DJS_DESK = DESK;

  /* ───────────── AI ───────────── */
  function keyPresent() { return !!getKey(); }
  function getKey() { return sessionStorage.getItem('cs.key') || localStorage.getItem('cs.key') || ''; }
  function setKey(k, remember) {
    sessionStorage.removeItem('cs.key');
    localStorage.removeItem('cs.key');
    if (k) {
      if (remember) localStorage.setItem('cs.key', k);
      else sessionStorage.setItem('cs.key', k);
    }
  }
  function openKey() {
    $('#keyInput').value = getKey();
    $('#keyRemember').checked = !!localStorage.getItem('cs.key');
    $$('#keyModal [data-prov]').forEach(function (b) { b.classList.toggle('on', b.dataset.prov === S.provider); });
    $('#keyModal').hidden = false;
  }
  function closeKey() { $('#keyModal').hidden = true; }
  $('#btnKey').addEventListener('click', openKey);
  $('#keyClose').addEventListener('click', closeKey);
  $('#keyModal').addEventListener('click', function (e) { if (e.target.id === 'keyModal') closeKey(); });
  $$('#keyModal [data-prov]').forEach(function (b) {
    b.addEventListener('click', function () {
      S.provider = b.dataset.prov;
      localStorage.setItem('cs.provider', S.provider);
      $$('#keyModal [data-prov]').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
  });
  $('#keySave').addEventListener('click', function () {
    var k = $('#keyInput').value.trim();
    if (!k) { toast('키를 입력해 주세요.'); return; }
    setKey(k, $('#keyRemember').checked);
    closeKey();
    toast('AI 키를 저장했습니다. 전략 탭에서 생성해 보세요.');
    if (S.view === 'strategy') renderStrategy();
  });
  $('#keyClear').addEventListener('click', function () {
    setKey('', false);
    $('#keyInput').value = '';
    closeKey();
    toast('AI 키를 삭제했습니다. 규칙 기반 진단은 계속 동작합니다.');
    if (S.view === 'strategy') renderStrategy();
  });

  function mdLite(t) {
    var s = esc(t);
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/^###\s*(.+)$/gm, '<h4>$1</h4>');
    s = s.replace(/^##\s*(.+)$/gm, '<h4>$1</h4>');
    s = s.replace(/^#\s*(.+)$/gm, '<h4>$1</h4>');
    return s;
  }

  function renderAIOut(text) {
    var out = $('#aiOut');
    if (!out) return;
    out.innerHTML = '<div class="ai-out">' + mdLite(text) + '</div>';
  }
  function renderAIErr(msg) {
    var out = $('#aiOut');
    if (!out) return;
    out.innerHTML = '<div class="err sm">' + esc(msg) + '</div>';
  }

  /* ───────────── 관리자: 카톡 전용 초대 링크 ───────────── */
  var InviteAdmin = (function () {
    function api() { return window.DJS_INVITE || null; }
    function note(t, k) {
      var el = $('#inviteOut');
      if (!el) return;
      el.textContent = t || '';
      el.hidden = !t;
      el.className = 'form-note' + (k ? ' ' + k : '');
    }
    function refresh() {
      var box = $('#inviteUrlBox'), tg = $('#inviteToggle'), code = $('#inviteCode');
      var a = api();
      if (!box) return;
      if (!a) {
        box.textContent = '피클 앱 안에서는 초대 링크가 필요하지 않습니다. (독립 웹에서만 적용)';
        if (tg) tg.style.display = 'none';
        return;
      }
      if (tg) tg.style.display = '';
      box.textContent = a.url();
      if (tg) tg.textContent = a.isOn() ? '초대 끄기' : '초대 켜기';
      if (code && document.activeElement !== code) code.value = a.token();
    }
    function copy() {
      var a = api();
      if (!a) { note('피클 앱 안에서는 복사할 초대 링크가 없습니다.', 'bad'); return; }
      var txt = a.url();
      function done() { note('초대 링크를 복사했습니다. 카톡방에 그대로 붙여넣으면 됩니다.', 'good'); toast('초대 링크 복사 완료'); }
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        if (ok) done();
        else note('복사가 막혔습니다. 위 링크를 길게 눌러 직접 복사해 주세요.', 'bad');
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done).catch(fallback);
      } else fallback();
    }
    function toggle() {
      var a = api();
      if (!a) return;
      a.setOn(!a.isOn());
      refresh();
      note(a.isOn() ? '초대 링크를 켰습니다. 링크를 가진 사람만 들어올 수 있습니다.' : '초대 링크를 잠시 껐습니다. 지금은 누구나 주소로 들어올 수 있습니다.',
           a.isOn() ? 'good' : 'bad');
    }
    function save() {
      var a = api();
      var code = $('#inviteCode');
      if (!a) return;
      var v = String((code && code.value) || '').trim();
      if (v.length < 4) { note('새 초대 코드는 4자 이상으로 정해 주세요.', 'bad'); return; }
      a.setToken(v);
      a.setOn(true);
      refresh();
      note('초대 코드를 바꿨습니다. 이 브라우저에서는 기존 링크가 곧바로 무효가 됩니다. ' +
           '모든 사람에게 적용하려면 배포된 config.js 의 DONJUL_INVITE 값도 같은 코드로 바꾸면 됩니다.', 'good');
    }
    function mount() {
      var b;
      if ((b = $('#inviteCopy'))) b.addEventListener('click', copy);
      if ((b = $('#inviteToggle'))) b.addEventListener('click', toggle);
      if ((b = $('#inviteSave'))) b.addEventListener('click', save);
      if ((b = $('#inviteCode'))) b.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); save(); }
      });
      if ((b = $('#btnLock'))) b.addEventListener('click', function () { setTimeout(refresh, 40); });
      window.addEventListener('djs-invite-passed', refresh);
      refresh();
    }
    return { mount: mount, refresh: refresh };
  })();

  /* ── AI 호출 (키 없으면 즉시 규칙 기반 · 항상 무언가 나온다) ── */
  var AI_WAIT = '⏳ 지표를 정리해 문장을 만드는 중입니다. 최대 10초…';

  function ruleStrategyText(r) {
    var d = r.diag || {}, ind = r.ind || {}, lv = r.levels || {}, sc = r.scores || {}, sg = r.surge || {};
    var f = function (v) { return priceTx(v, r.market); };
    var L = [];
    L.push('① 한 줄 진단');
    L.push('· ' + r.name + '(' + r.symbol + ') — 현재 ' + f(r.price) + ' ' + pctTx(r.changePct) +
      ', ' + (d.label || '중립·관망') + ' · 종합 ' + numTx(d.score, 0) + '점.');
    L.push('');
    L.push('② 4대 점수');
    L.push('· 🏢 기업 ' + (sc.company == null ? '–' : sc.company) + ' · 💎 투자 ' + (sc.invest == null ? '–' : sc.invest) +
      ' · 📊 차트 ' + (sc.chart == null ? '–' : sc.chart) + ' · ⚡ 모멘텀 ' + (sc.momentum == null ? '–' : sc.momentum) +
      ' → 종합 ' + (sc.total == null ? '–' : sc.total) + '점');
    L.push('· 🟣 급등 가능성 ' + (sg.score == null ? '–' : numTx(sg.score, 0)) + '점' +
      (sg.parts ? ' (' + sg.parts.filter(function (p) { return p.hit; }).map(function (p) { return p.k + ' ' + p.v; }).join(', ') + ')' : ''));
    L.push('');
    L.push('③ 시나리오별 관찰 규칙');
    (d.scenarios || []).forEach(function (s) {
      L.push('· ' + s.name + ' — 조건: ' + s.trigger);
      L.push('  관찰: ' + s.plan);
    });
    L.push('');
    L.push('④ 오늘 확인할 3가지');
    L.push('· 1차 상단 기준선 ' + f(lv.r1) + ' 부근에서 거래량이 20일 평균 1.3배 이상 붙는지');
    L.push('· 20일선 ' + f(ind.ma20) + ' 위 유지 여부 (이탈 시 하단 방어선 ' + f(lv.stop) + '까지 열어 둠)');
    L.push('· 🟣 급등 점수 ' + (sg.score == null ? '–' : numTx(sg.score, 0)) + '점 — 70점 이상이면 조건이 여러 개 겹친 상태');
    L.push('');
    L.push('⑤ 근거 지표');
    L.push('· RSI ' + (ind.rsi == null ? '–' : numTx(ind.rsi, 1)) + ' · 20일선 이격 ' +
      (ind.deviation == null ? '–' : (ind.deviation > 0 ? '+' : '') + numTx(ind.deviation, 1) + '%') +
      ' · 거래량 ' + (ind.volumeRatio == null ? '–' : numTx(ind.volumeRatio, 2) + '배') +
      ' · MACD 히스토 ' + (ind.macdHist == null ? '–' : numTx(ind.macdHist, 2)));
    var why = (d.reasons || []).slice(0, 3);
    why.forEach(function (t) { L.push('· ' + t); });
    L.push('');
    L.push('※ 참고용 지표 해석입니다. 실제 주문 전 호가·거래량·공시를 직접 확인하세요.');
    return L.join('\n');
  }

  function aiCtx(r) {
    var ind = r.ind || {}, lv = r.levels || {}, d = r.diag || {}, fin = ((r.financials || {}).annual) || null;
    var finSlim = null;
    if (fin && fin.periods) {
      finSlim = { unit: fin.unit, periods: fin.periods, rows: {}, order: (fin.order || []).slice(0, 8) };
      (fin.order || []).slice(0, 8).forEach(function (k) { finSlim.rows[k] = fin.rows[k]; });
    }
    return {
      symbol: r.symbol, name: r.name, market: r.market, price: r.price, changePct: r.changePct,
      ind: { rsi: ind.rsi, ma20: ind.ma20, ma60: ind.ma60, deviation: ind.deviation,
             volumeRatio: ind.volumeRatio, macdHist: ind.macdHist, atr: ind.atr, maAlign: ind.maAlign },
      levels: { r1: lv.r1, r2: lv.r2, s1: lv.s1, stop: lv.stop,
                supports: (lv.supports || []).slice(0, 3), resistances: (lv.resistances || []).slice(0, 3), rr: lv.rr },
      diag: { score: d.score, signal: d.signal, label: d.label, summary: d.summary,
              scenarios: d.scenarios, reasons: (d.reasons || []).slice(0, 5) },
      scores: r.scores, surge: r.surge, valuation: r.valuation, report: (r.report || '').slice(0, 2500),
      company: { overview: ((r.company || {}).overview || '').slice(0, 900), exchange: (r.company || {}).exchange },
      financials: { annual: finSlim },
      flow: (r.flow || []).slice(0, 2).map(function (x) {
        return { foreign: x.foreign, organ: x.organ, individual: x.individual };
      }),
      news: (r.news || []).slice(0, 4).map(function (n) { return { title: n.title }; })
    };
  }

  function renderInto(el, text) {
    if (!el) return;
    el.innerHTML = '<div class="ai-out">' + mdLite(text) + '</div>';
  }
  function renderFail(el, why, r) {
    if (!el) return;
    el.innerHTML = '<div class="err sm">' + esc(why) + '</div>' +
      '<div class="ai-out dim sm" style="margin-top:8px">같은 데이터로 만든 규칙 기반 결과입니다.</div>' +
      '<div class="ai-out">' + mdLite(ruleStrategyText(r)) + '</div>';
  }

  function runAI() {
    var r = S.report;
    var btn = $('#aiRun');
    var out = $('#aiOut');
    if (!r) { toast('종목을 먼저 분석해 주세요. 스캔·분석 탭에서 종목을 골라 주세요.'); return; }
    var key = getKey();

    /* 키가 없어도 즉시 결과 — 네트워크 없이 화면에서 바로 만든다 */
    if (!key) {
      S.aiText = ruleStrategyText(r); S.aiState = 'done'; S.aiErr = '';
      renderAIOut(S.aiText);
      if (btn) btn.textContent = '규칙 기반 전략 다시 생성';
      toast('키 없이 규칙 기반 대응전략을 바로 만들었습니다.');
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = 'AI 전략 생성 중…'; }
    if (out) out.innerHTML = '<div class="ai-out dim sm">' + esc(AI_WAIT) + '</div>';
    postJSON('api/ai', { mode: 'strategy', symbol: r.symbol, provider: S.provider, key: key, ctx: aiCtx(r) })
      .then(function (res) {
        if (btn) { btn.disabled = false; btn.textContent = 'AI 대응전략 다시 생성'; }
        if (res && res.ok && res.text) {
          S.aiText = res.text; S.aiState = 'done'; S.aiErr = '';
          renderAIOut(res.text);
          toast('AI 대응전략을 생성했습니다 · ' + (res.provider || 'AI'));
        } else {
          var why = (res && res.error) || 'AI 응답을 받지 못했습니다.';
          S.aiState = 'error'; S.aiErr = why;
          renderFail(out, why, r);
          toast('AI 연결 실패 — 규칙 기반 전략으로 대체했습니다.');
        }
      })
      .catch(function (e) {
        if (btn) { btn.disabled = false; btn.textContent = 'AI 대응전략 다시 생성'; }
        var why = '네트워크 오류: ' + ((e && e.message) || '응답 없음') + ' (요청이 10초를 넘겨 끊겼을 수 있습니다)';
        S.aiState = 'error'; S.aiErr = why;
        renderFail(out, why, r);
      });
  }

  function runCompanyAI(r) {
    var out = $('#coOut'), btn = $('#coRun');
    var key = getKey();
    if (!key) {
      renderInto(out, r.report || '규칙 기반 평가를 만들 정보가 부족합니다. 재무·차트 데이터를 먼저 불러와 주세요.');
      if (btn) btn.textContent = '규칙 기반 평가 다시 보기';
      toast('키 없이 규칙 기반 종합 평가를 표시했습니다.');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = 'AI 평가 생성 중…'; }
    if (out) out.innerHTML = '<div class="ai-out dim sm">' + esc(AI_WAIT) + '</div>';
    postJSON('api/ai', { mode: 'company', symbol: r.symbol, provider: S.provider, key: key, ctx: aiCtx(r) })
      .then(function (res) {
        if (btn) { btn.disabled = false; btn.textContent = 'AI 종합 기업 평가 다시 생성'; }
        if (res && res.ok && res.text) {
          renderInto(out, res.text);
          toast('AI 종합 기업 평가를 생성했습니다 · ' + (res.provider || 'AI'));
        } else {
          var why = (res && res.error) || 'AI 응답을 받지 못했습니다.';
          out.innerHTML = '<div class="err sm">' + esc(why) + '</div>' +
            '<div class="ai-out">' + mdLite(r.report || '') + '</div>';
          toast('AI 연결 실패 — 규칙 기반 평가를 그대로 보여드립니다.');
        }
      })
      .catch(function (e) {
        if (btn) { btn.disabled = false; btn.textContent = 'AI 종합 기업 평가 다시 생성'; }
        var why = '네트워크 오류: ' + ((e && e.message) || '응답 없음');
        out.innerHTML = '<div class="err sm">' + esc(why) + '</div>' +
          '<div class="ai-out">' + mdLite(r.report || '') + '</div>';
      });
  }

  /* ───────────── 🩺 내 보유종목 AI 진단 (캡틴 AI 고객센터) ─────────────
     · 사용자가 넣는 값은 보유 종목 · 보유 평단가 · 보유 수량 세 가지다.
     · 서버에는 저장하지 않고 이 브라우저(localStorage)에만 남긴다.
       donjul.positions : [{symbol, market, name, avg, qty, at}]  ← 저장한 보유 종목
       donjul.diag.last : {symbol, avg, qty}                      ← 마지막 입력
     · 진단 리포트는 키 없이도 규칙 기반으로 바로 나오고, 무료 Gemini/Groq 키를 넣으면
       같은 실데이터를 문장으로 더 깊게 풀어 쓴다. */
  var POS_KEY = 'donjul.positions';
  var DG_LAST = 'donjul.diag.last';
  /* 금칙어는 유니코드 이스케이프로만 적는다(소스·번들에 문자열이 그대로 남지 않게) */
  var DG_BAN = ['\ub9e4\uc218', '\ub9e4\ub3c4', '\uc190\uc808', '\uc775\uc808', '\ucd94\ucc9c',
                '\ub9ac\ub529', '\ubaa9\ud45c\uac00', '\uc0ac\ub77c', '\ud314\uc544\ub77c'];
  var POS_NOTICE = '🩺 내 종목 AI 진단은 0원 무료이며, 입력한 보유 평단가·보유 수량은 서버에 저장되지 않고 이 브라우저에만 남습니다. ' +
    '아래 수치는 공개 시세·거래량·재무 데이터로 계산한 참고 값이고, 분석 내용은 특정 거래를 지시·권유하지 않습니다.';
  var POS_LEGAL = '특정 종목의 거래를 지시·권유하는 내용이 아니라, 이용자가 직접 입력한 보유 평단가·보유 수량과 공개 시세·지표를 ' +
    '나란히 비교해 보여 주는 참고용 시나리오 설명입니다. 자본시장법상 투자자문업·유사투자자문업에 해당하지 않으며, ' +
    '모든 판단과 책임은 이용자 본인에게 있습니다.';

  function dgHasBan(t) {
    var s = String(t || '');
    for (var i = 0; i < DG_BAN.length; i++) { if (s.indexOf(DG_BAN[i]) >= 0) return true; }
    return false;
  }
  function dgNum(v) {
    var s = String(v == null ? '' : v).replace(/[,\s$원주]/g, '');
    if (!s) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function dgR(v, d) {
    if (v == null || isNaN(v)) return null;
    var p = Math.pow(10, d == null ? 2 : d);
    return Math.round(v * p) / p;
  }
  function dgRel(a, b) {
    if (a == null || b == null || isNaN(a) || isNaN(b) || !b) return null;
    return dgR((a - b) / b * 100, 2);
  }
  function dgPct(v, d) {
    if (v == null || isNaN(v)) return '-';
    return (v > 0 ? '+' : '') + Number(v).toFixed(d == null ? 2 : d) + '%';
  }
  function dgMoney(v, mk) {
    if (v == null || isNaN(v)) return '-';
    return (v < 0 ? '-' : '') + priceTx(Math.abs(v), mk);
  }
  function dgQtyTx(v) {
    var n = Number(v);
    if (!isFinite(n)) return '-';
    return (Math.abs(n - Math.round(n)) < 1e-9)
      ? Math.round(n).toLocaleString('ko-KR')
      : n.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }

  /* 보유 평단·수량 vs 공개 지표 — 서버 /api/diagnose 와 같은 계산 */
  function dgPos(r, avg, qty) {
    var mk = r.market || 'KR';
    var d = mk === 'KR' ? 2 : 3;
    var price = r.price;
    var wh = r.whale || r.whaleAvgPrice || {};
    var ind = r.ind || {}, lv = r.levels || {};
    var invested = avg * qty, value = (price || 0) * qty;
    var gap = dgRel(price, avg);
    var rec = (price && avg > price) ? dgR((avg - price) / price * 100, 2) : 0;
    var hi = ind.high52, lo = ind.low52, p52 = null;
    if (hi && lo && hi > lo) p52 = Math.max(0, Math.min(100, Math.round((avg - lo) / (hi - lo) * 100)));
    return {
      avg: dgR(avg, d), qty: qty, invested: dgR(invested, 2), value: dgR(value, 2),
      pl: dgR(value - invested, 2), plPct: gap, gapPct: gap,
      recoveryPct: rec, aboveAvg: !!(price != null && price >= avg), avgPos52: p52,
      vsVwap20: dgRel(avg, wh.vwap20), vsVwap60: dgRel(avg, wh.vwap60),
      vsPoc: dgRel(avg, wh.poc), vsBigBar: dgRel(avg, (wh.bigBar || {}).price),
      vsR1: dgRel(lv.r1, avg), vsR2: dgRel(lv.r2, avg),
      vsS1: dgRel(lv.s1, avg), vsStop: dgRel(lv.stop, avg),
      vsMa20: dgRel(ind.ma20, avg), vsMa60: dgRel(ind.ma60, avg),
      unit: mk === 'KR' ? '원' : 'USD'
    };
  }

  /* 연간 재무에서 최근 확정 실적 한 줄(재무 체력) */
  function dgFin(r) {
    var fin = ((r.financials || {}).annual) || {};
    var ps = (fin.periods || []).filter(function (p) { return !p.consensus; });
    var rows = fin.rows || {};
    if (!ps.length || !rows) return null;
    var k = ps[ps.length - 1].key;
    function g(n) { return (rows[n] || {})[k]; }
    if (['매출액', '영업이익', '영업이익률', 'ROE', '부채비율'].every(function (n) { return g(n) == null; })) return null;
    return { unit: fin.unit, period: ps[ps.length - 1].title, revenue: g('매출액'), operating: g('영업이익'),
             net: g('당기순이익'), opm: g('영업이익률'), roe: g('ROE'), debt: g('부채비율') };
  }

  /* 분석 응답(api/analyze) → 진단 화면이 쓰는 묶음(서버 /api/diagnose 와 같은 키) */
  function dgBundle(r, avg, qty) {
    var ind = r.ind || {}, dg = r.diag || {}, comp = r.company || {};
    return {
      ok: true, source: 'local',
      symbol: r.symbol, name: r.name, market: r.market, price: r.price, changePct: r.changePct,
      asOf: r.asOf, currency: r.currency,
      position: dgPos(r, avg, qty),
      whale: r.whaleAvgPrice || null,
      fund: (r.fund || []).slice(0, 8),
      fin: dgFin(r),
      ind: { rsi: ind.rsi, ma5: ind.ma5, ma20: ind.ma20, ma60: ind.ma60, deviation: ind.deviation,
             volumeRatio: ind.volumeRatio, macdHist: ind.macdHist, bbUp: ind.bbUp, bbLo: ind.bbLo,
             atr: ind.atr, high52: ind.high52, low52: ind.low52, maAlign: ind.maAlign },
      levels: r.levels || {}, scores: r.scores || {}, surge: r.surge || {},
      valuation: r.valuation || {},
      company: { overview: String(comp.overview || '').slice(0, 900), sector: comp.sector,
                 exchange: comp.exchange, unit: comp.unit },
      flow: (r.flow || []).slice(0, 5),
      news: (r.news || []).filter(function (n) { return n && n.title && !dgHasBan(n.title); })
        .slice(0, 4).map(function (n) { return { title: n.title, office: n.office, when: n.when }; }),
      diag: { score: dg.score, signal: dg.signal, label: dg.label, summary: dg.summary,
              reasons: (dg.reasons || []).slice(0, 5), scenarios: dg.scenarios || [] },
      notice: POS_NOTICE, legal: POS_LEGAL
    };
  }

  /* 규칙 기반 진단 리포트 — ① 내 포지션 ② 종목 종합 ③ 시나리오 */
  function dgReport(b) {
    var mk = b.market || 'KR';
    var P = b.position || {}, ind = b.ind || {}, lv = b.levels || {};
    var sc = b.scores || {}, sg = b.surge || {}, val = b.valuation || {}, wh = b.whale || {};
    var dg = b.diag || {}, flow = b.flow || [], news = b.news || [], comp = b.company || {};
    var avg = P.avg, qty = P.qty, price = b.price;
    function f(v) { return priceTx(v, mk); }
    var L = [];
    L.push('① 내 포지션 진단');
    L.push('· ' + (b.name || '종목') + '(' + (b.symbol || '') + ') · 보유 평단 ' + f(avg) +
      ' · 보유 수량 ' + dgQtyTx(qty) + '주 · 투자 원금 ' + dgMoney(P.invested, mk));
    L.push('· 현재가 ' + f(price) + '(' + dgPct(b.changePct) + ') → 평가금액 ' + dgMoney(P.value, mk) +
      ' · 평가손익 ' + dgMoney(P.pl, mk) + ' (' + dgPct(P.plPct) + ')');
    if (P.aboveAvg) {
      L.push('· 현재가가 내 평단보다 ' + dgPct(P.gapPct) + ' 위에 있습니다 — 보유 구간이 빨강(상승) 영역으로 계산됩니다.');
      L.push('· 원금 회복까지 필요한 등락률: 0.00% (이미 평단 위 — 현재가 ' + f(price) + ' / 평단 ' + f(avg) + ')');
    } else {
      L.push('· 현재가가 내 평단보다 ' + dgPct(P.gapPct) + ' 아래에 있습니다 — 원금 회복까지 ' + dgPct(P.recoveryPct) + '의 등락이 필요합니다.');
      L.push('· 원금 회복까지 필요한 등락률: ' + dgPct(P.recoveryPct) + ' (현재가 ' + f(price) + ' / 평단 ' + f(avg) + ')');
    }
    var wl = [];
    if (wh.vwap20 != null) wl.push('20일 거래량 가중 ' + f(wh.vwap20) + ' 대비 ' + dgPct(P.vsVwap20));
    if (wh.vwap60 != null) wl.push('60일 ' + f(wh.vwap60) + ' 대비 ' + dgPct(P.vsVwap60));
    if (wh.poc != null) wl.push('POC ' + f(wh.poc) + ' 대비 ' + dgPct(P.vsPoc));
    if (wh.bigBar && wh.bigBar.price != null) wl.push('최대 거래량 봉 ' + f(wh.bigBar.price) + ' 대비 ' + dgPct(P.vsBigBar));
    if (wl.length) {
      L.push('· 추정 매집 평단가 비교 — ' + wl.join(', ') + '.');
      if (P.vsVwap20 == null) {
        L.push('· 추정 매집 평단가는 일봉 거래량이 쌓인 종목에서만 계산됩니다.');
      } else if (P.vsVwap20 > 0.5) {
        L.push('· 내 평단이 최근 한 달(20일) 거래량 가중 평단가보다 위에 있어, 그 구간 평균 진입가보다 늦은 자리로 계산됩니다.');
      } else if (P.vsVwap20 < -0.5) {
        L.push('· 내 평단이 20일 거래량 가중 평단가보다 아래에 있어, 최근 한 달 평균 진입가보다 앞선 자리로 계산됩니다.');
      } else {
        L.push('· 내 평단이 20일 거래량 가중 평단가와 거의 같은 자리에 있습니다.');
      }
    }
    if (P.avgPos52 != null) {
      L.push('· 52주 범위(' + f(ind.low52) + '~' + f(ind.high52) + ')에서 내 평단 위치: ' + P.avgPos52 + '%');
    }
    var lb = [];
    [['1차 상단 기준선', lv.r1, P.vsR1], ['2차 상단 기준선', lv.r2, P.vsR2],
     ['20일선', ind.ma20, P.vsMa20], ['1차 지지', lv.s1, P.vsS1], ['하단 방어선', lv.stop, P.vsStop]]
      .forEach(function (row) {
        if (row[1] != null) lb.push(row[0] + ' ' + f(row[1]) + ' ' + dgPct(row[2]));
      });
    if (lb.length) L.push('· 평단 대비 가격대 — ' + lb.join(' / '));
    L.push('');

    L.push('② 종목 종합 상태 & 방향성');
    var fund = (b.fund || []).filter(function (x) { return x && x.v != null && x.v !== ''; })
      .slice(0, 6).map(function (x) { return (x.k || '') + ' ' + x.v; });
    if (fund.length) {
      L.push('· 기업·밸류에이션 — ' + fund.join(', ') + (val.label ? ' · 판독: ' + val.label : ''));
    }
    var ov = String(comp.overview || '').replace(/\s+/g, ' ').trim();
    if (ov) L.push('· 회사 개요: ' + (ov.length > 230 ? ov.slice(0, 230) + '…' : ov));
    if (val.reasons && val.reasons.length) {
      L.push('· 밸류 근거: ' + val.reasons.slice(0, 3).join(' / '));
    }
    if (b.fin) {
      var fb = b.fin, fbits = [];
      if (fb.revenue != null) fbits.push('매출 ' + Math.round(fb.revenue).toLocaleString('ko-KR'));
      if (fb.operating != null) fbits.push('영업이익 ' + Math.round(fb.operating).toLocaleString('ko-KR'));
      if (fb.opm != null) fbits.push('영업이익률 ' + Number(fb.opm).toFixed(1) + '%');
      if (fb.roe != null) fbits.push('ROE ' + Number(fb.roe).toFixed(1) + '%');
      if (fb.debt != null) fbits.push('부채비율 ' + Number(fb.debt).toFixed(1) + '%');
      if (fbits.length) L.push('· 재무(연간 ' + (fb.period || '-') + ', 단위 ' + (fb.unit || '-') + ') — ' + fbits.join(', '));
    }
    if (news.length) {
      L.push('· 최근 이슈: ' + news.slice(0, 3).map(function (n) { return String(n.title || '').slice(0, 70); }).join(' · '));
    }
    if (flow.length) {
      function sumF(k) {
        var s = 0, hit = false;
        flow.forEach(function (x) { if (x && x[k] != null && isFinite(x[k])) { s += Number(x[k]); hit = true; } });
        return hit ? s : null;
      }
      var fo = sumF('foreign'), og = sumF('organ'), iv = sumF('individual');
      if (fo != null || og != null) {
        L.push('· 수급(최근 ' + flow.length + '일): 외국인 ' + dgQtyTx(fo) + '주 · 기관 ' + dgQtyTx(og) + '주 · 개인 ' + dgQtyTx(iv) + '주');
      }
    } else if (mk === 'US') {
      L.push('· 수급: 미국 종목은 개인별 순유입 자료가 없어 거래량·추세로 대체합니다.');
    }
    var cb = [];
    if (ind.maAlign) cb.push('이평 ' + ind.maAlign);
    if (ind.rsi != null) cb.push('RSI ' + Number(ind.rsi).toFixed(1));
    if (ind.macdHist != null) cb.push('MACD 히스토 ' + (ind.macdHist > 0 ? '+' : '') + Number(ind.macdHist).toFixed(2));
    if (ind.bbLo != null && ind.bbUp != null) cb.push('볼린저 ' + f(ind.bbLo) + '~' + f(ind.bbUp));
    if (ind.volumeRatio != null) cb.push('거래량 20일 평균 ' + Number(ind.volumeRatio).toFixed(2) + '배');
    if (ind.deviation != null) cb.push('20일선 이격 ' + dgPct(ind.deviation, 1));
    if (cb.length) L.push('· 차트: ' + cb.join(' · '));
    L.push('· 점수: 종합 ' + (sc.total == null ? '-' : sc.total) + '점(' + (dg.label || '-') + ') · 기업 ' +
      (sc.company == null ? '-' : sc.company) + ' · 투자 ' + (sc.invest == null ? '-' : sc.invest) +
      ' · 차트 ' + (sc.chart == null ? '-' : sc.chart) + ' · 모멘텀 ' + (sc.momentum == null ? '-' : sc.momentum) +
      ' · 🟣 급등 가능성 ' + (sg.score == null ? '-' : sg.score) + '점');
    if ((lv.supports && lv.supports.length) || (lv.resistances && lv.resistances.length)) {
      L.push('· 지지선 ' + ((lv.supports || []).slice(0, 3).map(function (v) { return f(v); }).join(', ') || '-') +
        ' · 저항선 ' + ((lv.resistances || []).slice(0, 3).map(function (v) { return f(v); }).join(', ') || '-'));
    }
    if (dg.summary) L.push('· 한 줄: ' + dg.summary);
    L.push('');

    L.push('③ 시나리오별 참고 대응 관점');
    if (lv.r1 != null) {
      var extra = (lv.r2 != null && P.vsR2 != null) ? ', 2차 기준선(' + f(lv.r2) + ')은 ' + dgPct(P.vsR2) : '';
      L.push('· 상승 흐름이 이어질 때 — 종가가 1차 상단 기준선 ' + f(lv.r1) + ' 위에서 유지되고 거래량이 20일 평균 1.3배 이상 붙는지가 관찰 포인트입니다. ' +
        '이 가격대는 내 평단 대비 ' + dgPct(P.vsR1) + extra + '로 계산됩니다.');
    }
    var boxBits = [];
    if (lv.s1 != null) boxBits.push('1차 지지 ' + f(lv.s1) + '(내 평단 대비 ' + dgPct(P.vsS1) + ')');
    if (ind.ma20 != null) boxBits.push('20일선 ' + f(ind.ma20) + '(' + dgPct(P.vsMa20) + ')');
    if (boxBits.length) {
      L.push('· 박스·조정 구간 — ' + boxBits.join(', ') + ' 사이에서 거래량이 줄며 횡보하는지가 관찰 포인트입니다.');
    }
    if (lv.stop != null) {
      var line = '· 하락·이탈 시 — 하단 방어선 ' + f(lv.stop) + '(내 평단 대비 ' + dgPct(P.vsStop) + ') 이탈 여부가 리스크 관리 기준으로 기록됩니다. ' +
        '그 가격에서의 평가손익은 ' + dgPct(P.vsStop);
      if (isFinite(P.avg) && isFinite(P.qty)) line += '(' + dgMoney((lv.stop - P.avg) * P.qty, mk) + ')로 계산됩니다.';
      else line += '로 계산됩니다.';
      L.push(line);
    }
    var b2 = ['투자 원금 ' + dgMoney(P.invested, mk) + ' → 현재 평가금액 ' + dgMoney(P.value, mk)];
    if (P.recoveryPct) b2.push('원금 회복에는 ' + dgPct(P.recoveryPct) + '의 등락이 필요');
    if (lv.stop != null && isFinite(P.qty)) {
      var sv = lv.stop * P.qty;
      b2.push('하단 방어선 가격대의 평가금액은 ' + dgMoney(sv, mk) + '(' + dgMoney(sv - P.invested, mk) + ')');
    }
    L.push('· 비중·현금흐름 점검 — ' + b2.join(', ') +
      '. 이 두 숫자가 감당 가능한 범위인지 스스로 점검하는 참고 수치이며, 본 앱은 특정 비중을 제안하지 않습니다.');
    L.push('');
    L.push('※ 참고용 시나리오 설명입니다. 실제 주문 전 호가·거래량·공시를 직접 확인하세요. ' + POS_LEGAL);
    return L.join('\n');
  }

  /* ── 저장한 보유 종목 (이 브라우저에만) ── */
  function posList() {
    return lsList(POS_KEY).filter(function (x) { return x && x.symbol; });
  }
  function posPut(it) {
    if (!it || !it.symbol) return;
    var list = posList().filter(function (x) { return x.symbol !== it.symbol; });
    it.at = Date.now();
    list.unshift(it);
    lsSave(POS_KEY, list.slice(0, 20));
    renderSavedPositions();
  }
  function renderSavedPositions() {
    var box = $('#dgSaved');
    if (!box) return;
    var list = posList();
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="xs dim" style="margin:2px 0 1px">저장한 보유종목 · 이 브라우저에만 보관</div>' +
      list.slice(0, 8).map(function (x) {
        var mk = x.market === 'US' ? 'US' : 'KR';
        return '<div class="dg-sv"><div class="grow" style="min-width:0">' +
          '<div class="dg-sv-n">' + (mk === 'US' ? '🇺🇸 ' : '🇰🇷 ') + esc(x.name || x.symbol) + '</div>' +
          '<div class="dg-sv-v">평단 ' + priceTx(x.avg, mk) + ' · ' + dgQtyTx(x.qty) + '주</div></div>' +
          '<button type="button" class="btn ghost sm" data-dgp="' + esc(x.symbol) + '">불러오기</button>' +
          '<button type="button" class="dg-sv-x" data-dgd="' + esc(x.symbol) + '" aria-label="저장 삭제">×</button></div>';
      }).join('');
    $$('#dgSaved [data-dgp]').forEach(function (b) {
      b.addEventListener('click', function () {
        var x = posList().filter(function (y) { return y.symbol === b.dataset.dgp; })[0];
        if (!x) return;
        $('#dgSymbol').value = x.name || x.symbol;
        $('#dgAvg').value = x.avg;
        $('#dgQty').value = x.qty;
        dgUnitHint(x.market === 'US' ? 'US' : 'KR');
        dgMsg('저장한 보유종목을 불러왔습니다. [AI 종합 진단]을 누르면 최신 시세로 다시 계산합니다.', 'good');
        $('#dgGo').focus();
      });
    });
    $$('#dgSaved [data-dgd]').forEach(function (b) {
      b.addEventListener('click', function () {
        lsSave(POS_KEY, posList().filter(function (y) { return y.symbol !== b.dataset.dgd; }));
        renderSavedPositions();
        toast('저장한 보유종목에서 뺐습니다.');
      });
    });
  }
  function dgMsg(text, kind) {
    var el = $('#dgMsg');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
    el.className = 'form-note' + (kind ? ' ' + kind : '');
  }
  function dgUnitHint(mk) {
    var el = $('#dgUnit');
    if (el) el.textContent = mk === 'US' ? '$' : '원';
  }
  function dgGuessMarket(q) {
    var s = String(q || '').trim();
    var u = S.universe.filter(function (x) { return x.name === s || String(x.symbol).toUpperCase() === s.toUpperCase(); })[0];
    if (u) return u.market;
    return /^[0-9]{6}$/.test(s) ? 'KR' : (/^[A-Za-z.\-]{1,10}$/.test(s) ? 'US' : null);
  }

  /* ── 종목 검색 자동완성 (기존 종목·최근 본·관심종목) ── */
  function dgSuggest(q) {
    var box = $('#dgSuggest');
    if (!box) return;
    var s = String(q || '').trim().toLowerCase();
    if (!s) { box.hidden = true; box.innerHTML = ''; return; }
    var pool = [], seen = {};
    S.watch.concat(S.recent, S.universe, S.focus.map(function (s2) {
      return S.universe.filter(function (x) { return x.symbol === s2; })[0];
    })).forEach(function (u) {
      if (!u || !u.symbol || seen[u.symbol]) return;
      seen[u.symbol] = 1;
      pool.push(u);
    });
    var hits = pool.filter(function (u) {
      return String(u.name || '').toLowerCase().indexOf(s) >= 0 ||
        String(u.symbol || '').toLowerCase().indexOf(s) >= 0;
    }).slice(0, 7);
    if (!hits.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = hits.map(function (u) {
      return '<div class="sg" data-dgs="' + esc(u.symbol) + '">' + (u.market === 'US' ? '🇺🇸 ' : '🇰🇷 ') +
        esc(u.name) + '<span class="sg-code">' + esc(u.symbol) + ' · ' + esc(u.market || 'KR') + '</span></div>';
    }).join('');
    box.hidden = false;
    $$('#dgSuggest [data-dgs]').forEach(function (el) {
      el.addEventListener('click', function () {
        var u = hits.filter(function (x) { return x.symbol === el.dataset.dgs; })[0];
        if (!u) return;
        $('#dgSymbol').value = u.name || u.symbol;
        dgUnitHint(u.market === 'US' ? 'US' : 'KR');
        box.hidden = true;
        $('#dgAvg').focus();
      });
    });
  }
  function renderDgChips() {
    var box = $('#dgChips');
    if (!box) return;
    var seen = {}, list = [];
    S.watch.slice(0, 4).concat(S.recent.slice(0, 4)).forEach(function (x) {
      if (!x || !x.symbol || seen[x.symbol]) return;
      seen[x.symbol] = 1;
      list.push(x);
    });
    box.innerHTML = list.map(function (x) {
      return '<button type="button" class="chip chip-btn" data-dgc="' + esc(x.symbol) + '">' +
        (isWatched(x.symbol) ? '⭐ ' : '') + esc(x.name) + '</button>';
    }).join('');
    $$('#dgChips [data-dgc]').forEach(function (b) {
      b.addEventListener('click', function () {
        var x = list.filter(function (y) { return y.symbol === b.dataset.dgc; })[0];
        if (!x) return;
        $('#dgSymbol').value = x.name || x.symbol;
        dgUnitHint(x.market === 'US' ? 'US' : 'KR');
        $('#dgAvg').focus();
      });
    });
  }

  /* ── 진단 실행 (서버 → 없으면 프론트 계산) ── */
  function dgLocal(sym, avg, qty) {
    var p;
    if (S.report && String(S.report.symbol) === String(sym) && S.report.price) p = Promise.resolve(S.report);
    else p = getJSON('api/analyze?symbol=' + encodeURIComponent(sym));
    return p.then(function (r) {
      if (!r || r.ok === false || r.price == null) {
        throw new Error((r && r.error) || '분석 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }
      return dgBundle(r, avg, qty);
    });
  }

  function runDiagnose() {
    var raw = ($('#dgSymbol').value || '').trim();
    var avg = dgNum($('#dgAvg').value);
    var qty = dgNum($('#dgQty').value);
    dgMsg('');
    if (!raw) { dgMsg('종목을 검색해 주세요 (예: 삼성전자 · 005930 · NVDA).', 'bad'); $('#dgSymbol').focus(); return; }
    if (!(avg > 0)) { dgMsg('보유 평단가를 0보다 큰 숫자로 넣어 주세요.', 'bad'); $('#dgAvg').focus(); return; }
    if (!(qty > 0)) { dgMsg('보유 수량을 0보다 큰 숫자로 넣어 주세요.', 'bad'); $('#dgQty').focus(); return; }
    var btn = $('#dgGo'), out = $('#dgOut');
    if (btn) { btn.disabled = true; btn.textContent = '진단 중…'; }
    if (out) out.innerHTML = '<div class="panel panel-pad muted sm">⏳ 종목 데이터를 모아 진단을 만드는 중입니다. 최대 12초…</div>';
    lsSave(DG_LAST, [{ symbol: raw, avg: avg, qty: qty }]);
    getJSON('api/diagnose?symbol=' + encodeURIComponent(raw) + '&avg=' + encodeURIComponent(avg) + '&qty=' + encodeURIComponent(qty))
      .then(function (d) { return (d && d.ok) ? d : dgLocal(raw, avg, qty); })
      .catch(function () { return dgLocal(raw, avg, qty); })
      .then(function (b) {
        S.diag = b;
        renderDiagnose(b);
        posPut({ symbol: b.symbol, market: b.market, name: b.name, avg: avg, qty: qty });
        dgMsg('✅ ' + (b.name || raw) + ' 진단을 만들었습니다 · ' + (b.source === 'local' ? '분석 데이터 기반 규칙 진단' : '서버 종합 진단'), 'good');
        toast((b.name || raw) + ' · AI 종합 진단 완료');
      })
      .catch(function (e) {
        if (out) {
          out.innerHTML = '<div class="panel panel-pad"><div class="err sm">' + esc((e && e.message) || '진단을 만들지 못했습니다.') + '</div>' +
            '<div class="xs dim" style="margin-top:6px">종목명·코드를 확인하고 잠시 후 다시 시도해 주세요.</div></div>';
        }
        dgMsg('진단을 만들지 못했습니다.', 'bad');
      })
      .finally(function () { if (btn) { btn.disabled = false; btn.textContent = 'AI 종합 진단'; } });
  }

  /* ── 결과 화면 ── */
  function dgCell(k, v, sub, cls) {
    return '<div class="kv"><div class="kv-k">' + k + '</div><div class="kv-v ' + (cls || '') + '">' + v + '</div>' +
      (sub ? '<div class="kv-s">' + esc(sub) + '</div>' : '') + '</div>';
  }
  function dgHead(idx, title, note) {
    return '<div class="sec-head"><span class="sec-idx">' + idx + '</span><span class="sec-title">' + title + '</span>' +
      '<span class="sec-note">' + note + '</span></div>';
  }

  function renderDiagnose(b) {
    var out = $('#dgOut');
    if (!out) return;
    var mk = b.market || 'KR', P = b.position || {}, ind = b.ind || {}, lv = b.levels || {};
    var sc = b.scores || {}, sg = b.surge || {}, val = b.valuation || {}, wh = b.whale || {};
    var dg = b.diag || {}, flow = b.flow || [], news = b.news || [], comp = b.company || {};
    var chg = b.changePct;
    var col = (chg > 0) ? 'up' : (chg < 0 ? 'down' : 'flat');
    var H = [];
    H.push('<div class="panel panel-pad dg-notice">' + esc(POS_NOTICE) + '</div>');
    H.push('<div class="panel dg-sum"><div class="grow" style="min-width:0">' +
      '<div class="q-name">' + (mk === 'US' ? '🇺🇸 ' : '🇰🇷 ') + esc(b.name) +
      ' <span class="q-code">' + esc(b.symbol) + '</span></div>' +
      '<div class="xs dim" style="margin-top:2px">' + esc(comp.exchange || (mk === 'US' ? '미국' : '코스피·코스닥')) +
      (b.asOf ? ' · 기준 ' + esc(timeTx(b.asOf) || b.asOf) : '') + '</div></div>' +
      '<div style="text-align:right"><div class="dg-sum-px ' + col + '">' + priceTx(b.price, mk) + '</div>' +
      '<div class="sm ' + col + '">' + pctTx(chg) + '</div>' +
      '<div class="chip ' + (dg.signal === 'up' ? 'ok' : '') + '" style="margin-top:4px">' + esc(dg.label || '') +
      (dg.score == null ? '' : ' · ' + numTx(dg.score, 0) + '점') + '</div></div></div>');

    H.push(dgHead('1', '내 포지션 진단', 'MY POSITION'));
    H.push('<div class="dg-cards">' +
      dgCell('보유 평단', priceTx(P.avg, mk), '보유 수량 ' + dgQtyTx(P.qty) + '주') +
      dgCell('투자 원금', dgMoney(P.invested, mk), '현재가 ' + priceTx(b.price, mk)) +
      dgCell('평가금액', dgMoney(P.value, mk), P.aboveAvg ? '평단 위 구간' : '평단 아래 구간') +
      dgCell('평가손익', dgMoney(P.pl, mk), dgPct(P.plPct), dirCls(P.pl)) +
      dgCell('괴리율', dgPct(P.gapPct), '현재가 − 평단', dirCls(P.gapPct)) +
      dgCell('원금 회복 필요', P.aboveAvg ? '0.00%' : dgPct(P.recoveryPct), P.aboveAvg ? '이미 평단 위' : '현재가 → 평단') +
      '</div>');

    H.push(dgHead('2', '추정 매집 평단가와 내 평단', 'WHALE · VWAP'));
    H.push('<div class="dg-cards">' +
      dgCell('20일 거래량 가중', wh.vwap20 == null ? '-' : priceTx(wh.vwap20, mk), wh.vwap20 == null ? '계산 불가' : '내 평단 ' + dgPct(P.vsVwap20), '') +
      dgCell('60일 거래량 가중', wh.vwap60 == null ? '-' : priceTx(wh.vwap60, mk), wh.vwap60 == null ? '계산 불가' : '내 평단 ' + dgPct(P.vsVwap60), '') +
      dgCell('POC(가장 두꺼운 거래대)', wh.poc == null ? '-' : priceTx(wh.poc, mk), wh.poc == null ? '계산 불가' : '내 평단 ' + dgPct(P.vsPoc), '') +
      dgCell('52주 범위 내 평단', P.avgPos52 == null ? '-' : P.avgPos52 + '%', (ind.low52 != null ? priceTx(ind.low52, mk) + '~' + priceTx(ind.high52, mk) : '52주 데이터 없음'), '') +
      '</div>');

    var rows = [];
    function lvRow(label, px, rel, cls) {
      if (px == null) return;
      rows.push('<div class="dg-lad-row' + (cls ? ' ' + cls : '') + '"><span class="grow">' + label + '</span>' +
        '<b>' + priceTx(px, mk) + '</b><span class="' + dirCls(rel) + '" style="font-family:var(--f-n);font-size:11px;min-width:58px;text-align:right">' +
        dgPct(rel) + '</span></div>');
    }
    lvRow('2차 상단 기준선', lv.r2, P.vsR2);
    lvRow('1차 상단 기준선', lv.r1, P.vsR1);
    lvRow('20일선', ind.ma20, P.vsMa20);
    lvRow('내 보유 평단', P.avg, 0, 'dg-avg-mark');
    lvRow('1차 지지', lv.s1, P.vsS1);
    lvRow('하단 방어선', lv.stop, P.vsStop);
    if (rows.length) {
      H.push(dgHead('3', '평단 대비 가격대', 'LEVELS'));
      H.push('<div class="panel panel-pad"><div class="dg-lad">' + rows.join('') + '</div>' +
        '<div class="calc-note">괄호 안 %는 내 보유 평단 대비 거리입니다. 기준선은 최근 스윙 고저점과 ATR(14)로 계산한 시뮬레이션 값입니다.</div></div>');
    }

    H.push(dgHead('4', '종목 종합 상태', 'FUNDAMENTAL · FLOW · CHART'));
    var tiles = [];
    if (ind.rsi != null) tiles.push(dgCell('RSI(14)', numTx(ind.rsi, 1), ind.rsi >= 70 ? '과열권' : (ind.rsi <= 30 ? '침체권' : '중립 구간'), ''));
    if (ind.deviation != null) tiles.push(dgCell('20일선 이격', dgPct(ind.deviation, 1), '이격 과대 시 되돌림 부담', dirCls(ind.deviation)));
    if (ind.volumeRatio != null) tiles.push(dgCell('거래량 배수', numTx(ind.volumeRatio, 2) + '배', '20일 평균 대비', ''));
    if (ind.macdHist != null) tiles.push(dgCell('MACD 히스토', (ind.macdHist > 0 ? '+' : '') + numTx(ind.macdHist, 2), ind.macdHist > 0 ? '상승 쪽' : '하락 쪽', dirCls(ind.macdHist)));
    if (ind.bbLo != null && ind.bbUp != null) tiles.push(dgCell('볼린저 밴드', priceTx(ind.bbLo, mk) + '~' + priceTx(ind.bbUp, mk), '20일 ±2표준편차', ''));
    if (ind.maAlign) tiles.push(dgCell('이평 배열', ind.maAlign, '5·20·60일선', ''));
    if (tiles.length) H.push('<div class="panel panel-pad"><div class="dg-cards">' + tiles.join('') + '</div></div>');

    var scores = [['종합', sc.total], ['기업', sc.company], ['투자', sc.invest], ['차트', sc.chart], ['모멘텀', sc.momentum], ['🟣 급등', sg.score]];
    H.push('<div class="panel panel-pad" style="margin-top:8px"><div class="xs dim" style="margin-bottom:6px">4대 점수판 · 0~100</div>' +
      '<div class="dg-cards">' + scores.map(function (s) {
        return dgCell(s[0], s[1] == null ? '-' : numTx(s[1], 0), s[0] === '종합' ? (dg.label || '') : '', '');
      }).join('') + '</div></div>');

    var fundBits = (b.fund || []).filter(function (x) { return x && x.v != null && x.v !== ''; }).slice(0, 8);
    if (fundBits.length) {
      H.push('<div class="panel panel-pad" style="margin-top:8px"><div class="xs dim" style="margin-bottom:4px">기업·밸류에이션' +
        (val.label ? ' · 판독 ' + esc(val.label) : '') + '</div>' +
        '<div class="dg-fund">' + fundBits.map(function (x) {
          return '<div class="dg-fund-row"><span class="grow">' + esc(x.k || '') + '</span><b>' + esc(x.v) + '</b></div>';
        }).join('') + '</div></div>');
    }
    if (val.metrics && val.metrics.length) {
      H.push('<div class="panel panel-pad" style="margin-top:8px"><div class="xs dim" style="margin-bottom:6px">밸류에이션 판독</div>' +
        '<div class="dg-cards">' + val.metrics.slice(0, 6).map(function (m) {
          return dgCell(m.k, esc(m.v), m.grade || '', '');
        }).join('') + '</div></div>');
    }
    if (b.fin) {
      var fb2 = b.fin, fcs = [];
      fcs.push(dgCell('매출(연간)', fb2.revenue == null ? '-' : Math.round(fb2.revenue).toLocaleString('ko-KR'), fb2.unit || '', ''));
      fcs.push(dgCell('영업이익', fb2.operating == null ? '-' : Math.round(fb2.operating).toLocaleString('ko-KR'), fb2.operating == null ? '공개 제한' : (fb2.unit || ''), ''));
      fcs.push(dgCell('영업이익률', fb2.opm == null ? '-' : numTx(fb2.opm, 1) + '%', fb2.opm == null ? '공개 제한' : '본업 수익성', ''));
      fcs.push(dgCell('ROE', fb2.roe == null ? '-' : numTx(fb2.roe, 1) + '%', fb2.roe == null ? '공개 제한' : '자기자본 수익성', ''));
      fcs.push(dgCell('부채비율', fb2.debt == null ? '-' : numTx(fb2.debt, 1) + '%', fb2.debt == null ? '공개 제한' : '재무 건전성', ''));
      if (fcs.length) {
        H.push('<div class="panel panel-pad" style="margin-top:8px"><div class="xs dim" style="margin-bottom:6px">재무 체력 · 연간 ' +
          esc(fb2.period || '-') + ' · 단위 ' + esc(fb2.unit || '-') + '</div><div class="dg-cards">' + fcs.join('') + '</div></div>');
      }
    }
    var ov = String(comp.overview || '').replace(/\s+/g, ' ').trim();
    if (ov) {
      H.push('<div class="panel panel-pad" style="margin-top:8px"><div class="xs dim" style="margin-bottom:4px">회사 개요</div>' +
        '<div class="company-body">' + esc(ov.length > 420 ? ov.slice(0, 420) + '…' : ov) + '</div></div>');
    }

    if (flow.length) {
      var sumF = function (k) {
        var s = 0, hit = false;
        flow.forEach(function (x) { if (x && x[k] != null && isFinite(x[k])) { s += Number(x[k]); hit = true; } });
        return hit ? s : null;
      };
      H.push('<div class="panel panel-pad" style="margin-top:8px"><div class="xs dim" style="margin-bottom:6px">수급 · 최근 ' + flow.length + '일 순유입(빨강) / 순유출(파랑)</div>' +
        '<div class="dg-cards">' +
        dgCell('외국인', dgQtyTx(sumF('foreign')) + '주', '합산', '') +
        dgCell('기관', dgQtyTx(sumF('organ')) + '주', '합산', '') +
        dgCell('개인', dgQtyTx(sumF('individual')) + '주', '합산', '') +
        '</div></div>');
    } else if (mk === 'US') {
      H.push('<div class="panel panel-pad" style="margin-top:8px"><div class="xs dim">수급 · 미국 종목은 개인별 순유입 자료가 없어 거래량·추세로 대체합니다.</div></div>');
    }

    if (news.length) {
      H.push('<div class="panel panel-pad" style="margin-top:8px"><div class="xs dim" style="margin-bottom:4px">최근 이슈</div>' +
        '<ul class="bullets" style="margin:0">' + news.map(function (n) {
          return '<li>' + esc(n.title) + (n.office ? ' <span class="xs dim">· ' + esc(n.office) + '</span>' : '') + '</li>';
        }).join('') + '</ul></div>');
    }

    H.push(dgHead('5', '시나리오별 참고 대응 관점', 'SCENARIOS'));
    var scen = [];
    if (lv.r1 != null) {
      scen.push('<div class="scen"><div class="scen-h"><span class="lbl" style="color:var(--up);border:1px solid var(--up)">상승 지속</span></div>' +
        '<div class="scen-t">조건 · 종가가 1차 상단 기준선 ' + priceTx(lv.r1, mk) + ' 위 유지 + 거래량 20일 평균 1.3배</div>' +
        '<div class="scen-a">이 가격대는 내 평단 대비 ' + dgPct(P.vsR1) + (lv.r2 != null ? ', 2차 기준선(' + priceTx(lv.r2, mk) + ')은 ' + dgPct(P.vsR2) : '') + '로 계산됩니다.</div></div>');
    }
    if (lv.s1 != null || ind.ma20 != null) {
      scen.push('<div class="scen"><div class="scen-h"><span class="lbl" style="color:var(--amber);border:1px solid var(--amber)">박스·조정</span></div>' +
        '<div class="scen-t">조건 · ' + (lv.s1 != null ? priceTx(lv.s1, mk) : '') + (ind.ma20 != null ? ' ~ ' + priceTx(ind.ma20, mk) : '') + ' 구간</div>' +
        '<div class="scen-a">1차 지지 ' + dgPct(P.vsS1) + ' · 20일선 ' + dgPct(P.vsMa20) + ' — 내 평단과의 거리입니다. 거래량이 줄며 횡보하는지가 관찰 포인트입니다.</div></div>');
    }
    if (lv.stop != null) {
      scen.push('<div class="scen"><div class="scen-h"><span class="lbl" style="color:var(--down);border:1px solid var(--down)">하락·이탈</span></div>' +
        '<div class="scen-t">조건 · 종가가 1차 지지 ' + priceTx(lv.s1, mk) + ' 아래로 이탈</div>' +
        '<div class="scen-a">하단 방어선 ' + priceTx(lv.stop, mk) + '(내 평단 대비 ' + dgPct(P.vsStop) + ') 이탈 여부가 리스크 관리 기준으로 기록됩니다. 그 가격의 평가손익은 ' + dgPct(P.vsStop) + '입니다.</div></div>');
    }
    if (scen.length) H.push('<div class="panel panel-pad">' + scen.join('') + '</div>');

    H.push(dgHead('AI', 'AI 진단 리포트', 'GEMINI · GROQ'));
    H.push('<div class="ai-box">' +
      '<div class="row" style="gap:8px;margin-bottom:8px"><span class="chip ' + (keyPresent() ? 'ok' : '') + '">' +
      (keyPresent() ? '키 연결됨 · ' + S.provider : '키 없음 · 규칙 기반 즉시') + '</span>' +
      '<button class="chip chip-btn" id="dgKeyBtn" type="button" style="margin-left:auto">키 설정</button></div>' +
      '<div id="dgReport"><div class="ai-out">' + mdLite(dgReport(b)) + '</div></div>' +
      '<button class="btn" id="dgAiRun" type="button" style="width:100%;margin-top:10px">' +
      (keyPresent() ? 'AI 리포트 다시 쓰기' : '규칙 기반 리포트 다시 만들기') + '</button>' +
      '<div class="xs dim" style="margin-top:8px;line-height:1.6">키가 없어도 위 리포트가 같은 데이터로 바로 만들어집니다. ' +
      '무료 Gemini·Groq 키를 넣으면 그 내용을 문장으로 더 깊게 풀어 씁니다(최대 10초, 실패하면 규칙 기반 유지).</div></div>');
    H.push(legalLine());
    H.push('<div class="disclaimer">' + esc(POS_LEGAL) + '<br>입력한 보유 평단가·보유 수량은 이 브라우저에만 저장되며 서버로 전송·보관되지 않습니다.</div>');

    out.innerHTML = H.join('');
    var kb = $('#dgKeyBtn');
    if (kb) kb.addEventListener('click', openKey);
    var ab = $('#dgAiRun');
    if (ab) ab.addEventListener('click', function () { dgRunAi(b); });
  }

  function dgAiCtx(b) {
    var c = {};
    Object.keys(b).forEach(function (k) { if (k !== 'report' && k !== 'notice') c[k] = b[k]; });
    return c;
  }

  function dgRunAi(b) {
    var box = $('#dgReport'), btn = $('#dgAiRun');
    var key = getKey();
    if (!key) {
      if (box) box.innerHTML = '<div class="ai-out">' + mdLite(dgReport(b)) + '</div>';
      if (btn) btn.textContent = '규칙 기반 리포트 다시 만들기';
      toast('키 없이 규칙 기반 리포트를 다시 만들었습니다.');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = 'AI 리포트 생성 중…'; }
    if (box) box.innerHTML = '<div class="ai-out dim sm">' + esc(AI_WAIT) + '</div>';
    postJSON('api/ai', { mode: 'position', provider: S.provider, key: key, ctx: dgAiCtx(b) })
      .then(function (res) {
        if (btn) { btn.disabled = false; btn.textContent = 'AI 리포트 다시 쓰기'; }
        if (res && res.ok && res.text) {
          if (box) box.innerHTML = '<div class="ai-out">' + mdLite(res.text) + '</div>';
          toast('AI 진단 리포트를 생성했습니다 · ' + (res.provider || 'AI'));
        } else {
          if (box) box.innerHTML = '<div class="ai-out">' + mdLite(dgReport(b)) + '</div>';
          toast('AI 연결 실패 — 규칙 기반 리포트로 대체했습니다.');
        }
      })
      .catch(function () {
        if (btn) { btn.disabled = false; btn.textContent = 'AI 리포트 다시 쓰기'; }
        if (box) box.innerHTML = '<div class="ai-out">' + mdLite(dgReport(b)) + '</div>';
        toast('네트워크 오류 — 규칙 기반 리포트로 대체했습니다.');
      });
  }

  /* ── 탭 · 입력 연결 ── */
  function dgTab(name) {
    $$('#helpTabs [data-hp]').forEach(function (b) {
      var on = b.dataset.hp === name;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var d = $('#hpDiag'), c = $('#hpChat');
    if (d) { d.classList.toggle('on', name === 'diag'); d.hidden = name !== 'diag'; }
    if (c) { c.classList.toggle('on', name === 'chat'); c.hidden = name !== 'chat'; }
  }
  (function bindDiagnose() {
    function init() {
      var tabs = $('#helpTabs');
      if (tabs) tabs.addEventListener('click', function (e) {
        var b = e.target.closest('[data-hp]');
        if (b) dgTab(b.dataset.hp);
      });
      var si = $('#dgSymbol');
      if (si) {
        si.addEventListener('input', function () {
          dgSuggest(si.value);
          var g = dgGuessMarket(si.value);
          if (g) dgUnitHint(g);
        });
        si.addEventListener('focus', function () { dgSuggest(si.value); });
        si.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); $('#dgSuggest').hidden = true; runDiagnose(); }
        });
      }
      var q = $('#dgQty');
      if (q) q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); runDiagnose(); } });
      var go = $('#dgGo');
      if (go) go.addEventListener('click', runDiagnose);
      var sv = $('#dgSave');
      if (sv) sv.addEventListener('click', function () {
        var raw = ($('#dgSymbol').value || '').trim();
        var avg = dgNum($('#dgAvg').value), qty = dgNum($('#dgQty').value);
        if (!raw || !(avg > 0) || !(qty > 0)) { dgMsg('종목·보유 평단가·보유 수량을 먼저 넣어 주세요.', 'bad'); return; }
        var u = S.universe.filter(function (x) { return x.name === raw || String(x.symbol).toUpperCase() === raw.toUpperCase(); })[0];
        var mk = (S.diag && S.diag.symbol === (u && u.symbol)) ? S.diag.market : (dgGuessMarket(raw) || 'KR');
        posPut({ symbol: (u && u.symbol) || raw, market: mk, name: (u && u.name) || raw, avg: avg, qty: qty });
        dgMsg('저장했습니다. 다음에 [불러오기]로 바로 다시 진단할 수 있습니다.', 'good');
        toast('보유종목을 저장했습니다 (이 브라우저에만).');
      });
      document.addEventListener('click', function (e) {
        var w = $('#dgSearchWrap');
        if (w && !w.contains(e.target)) { var s = $('#dgSuggest'); if (s) s.hidden = true; }
      });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  })();

  /* ───────────── chat ───────────── */
  var QUICK_Q = ['RSI가 뭐예요?', '지금 종목 어때?', '하단 방어선은 어떻게 정해?', '수급은 어떻게 봐?', '앱 사용법 알려줘'];

/* ───────── CCSUX v1 · 캡틴 AI 고객센터 채팅 UX ─────────
   ① 점 깜빡임 + 진행률(%) 로딩  ② 주루룩 타이핑 출력  ③ 답변 첫 줄부터 읽는 스크롤 */
  var CCSUX = (function () {
    var CSS = [
      ".ccs-thk{display:inline-flex;align-items:center;gap:4px;height:14px;vertical-align:-2px}",
      ".ccs-thk i{display:block;width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.24;animation:ccsThk 1.05s ease-in-out infinite}",
      ".ccs-thk i:nth-child(2){animation-delay:.16s}",
      ".ccs-thk i:nth-child(3){animation-delay:.32s}",
      "@keyframes ccsThk{0%,84%,100%{opacity:.2;transform:scale(.84)}42%{opacity:.95;transform:scale(1.08)}}",
      ".ccs-pct{margin-left:7px;font-size:11px;line-height:1;letter-spacing:.02em;font-variant-numeric:tabular-nums;opacity:.62}",
      ".ccs-typing::after{content:\"\";display:inline-block;width:2px;height:.92em;margin-left:2px;vertical-align:-2px;background:currentColor;opacity:.5;animation:ccsCaret .9s steps(1) infinite}",
      "@keyframes ccsCaret{0%,49%{opacity:.5}50%,100%{opacity:0}}",
      "@media(prefers-reduced-motion:reduce){.ccs-thk i{animation:none;opacity:.55}.ccs-typing::after{animation:none}}"
    ].join("");
    function inject() {
      if (document.getElementById("ccsUxCss")) return;
      var st = document.createElement("style");
      st.id = "ccsUxCss"; st.textContent = CSS;
      (document.head || document.documentElement).appendChild(st);
    }
    function calm() { try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } }
    function raf(fn) { if (window.requestAnimationFrame) window.requestAnimationFrame(fn); else setTimeout(fn, 16); }
    /* 질문 바로 아래에 답변 첫 줄을 두는 스크롤 (질문은 최대 56px까지만 남긴다).
       답변이 길어지는 동안에도 그 첫 줄이 같은 자리에 머물도록 따라간다. 사용자가 직접 스크롤하면 손을 뗀다. */
    function apply(st) {
      var log = st && st.log;
      if (!log || st.off) return;
      try {
        var max = log.scrollHeight - log.clientHeight;
        if (max < 0) max = 0;
        var y = st.y > max ? max : st.y;
        if (y < 0) y = 0;
        log.scrollTop = y;
        st.own = log.scrollTop;
      } catch (e) {}
    }
    function anchorOf(el) {
      var sc = el;
      while (sc && sc.nodeType === 1) {
        if (sc.__ccsAnchor) return sc.__ccsAnchor;
        sc = sc.parentElement;
      }
      return null;
    }
    function place(log, node) {
      if (!log || !node || !log.clientHeight) return;
      try {
        var lr = log.getBoundingClientRect(), top = log.scrollTop;
        var prev = node.previousElementSibling;
        var target = top + (node.getBoundingClientRect().top - lr.top);
        if (prev) {
          var pr = prev.getBoundingClientRect();
          var keep = Math.min(pr.height, 56);
          target = top + (pr.bottom - lr.top) - keep;
        }
        if (target < 0) target = 0;
        var st = log.__ccsAnchor;
        if (!st) { st = log.__ccsAnchor = { bound: false }; }
        st.log = log; st.y = target; st.off = false; st.own = null;
        if (!st.bound) {
          st.bound = true;
          log.addEventListener("scroll", function () {
            var s = log.__ccsAnchor;
            if (!s || s.off) return;
            if (Math.abs(log.scrollTop - (s.own == null ? log.scrollTop : s.own)) > 2) s.off = true;
          });
        }
        apply(st);
      } catch (e) {}
    }
    function pinBottom(log) {
      if (!log) return;
      try {
        if (log.__ccsAnchor) log.__ccsAnchor.off = true;
        log.scrollTop = log.scrollHeight;
      } catch (e) {}
    }
    /* 점+% 로딩. stop(콜백)을 부르면 100%까지 채운 뒤 콜백을 실행한다. */
    function load(bub, minMs) {
      var t0 = Date.now(), pct = 0, timer = null, stopped = false, pctEl = null;
      if (bub) {
        bub.innerHTML = '<span class="ccs-thk" aria-hidden="true"><i></i><i></i><i></i></span><span class="ccs-pct">0%</span>';
        try { bub.setAttribute("aria-busy", "true"); } catch (e) {}
        pctEl = bub.querySelector(".ccs-pct");
      }
      if (!calm() && bub) {
        timer = setInterval(function () {
          pct = pct + Math.max(0.7, (92 - pct) * 0.14);
          if (pct > 92) pct = 92;
          if (pctEl) pctEl.textContent = Math.round(pct) + "%";
        }, 110);
      } else { pct = 92; if (pctEl) pctEl.textContent = "92%"; }
      return {
        stop: function (next) {
          if (stopped) return;
          stopped = true;
          var wait = Math.max(0, (minMs || 420) - (Date.now() - t0));
          setTimeout(function () {
            if (timer) clearInterval(timer);
            if (pctEl) { pctEl.textContent = "100%"; }
            setTimeout(function () {
              if (bub) { try { bub.removeAttribute("aria-busy"); } catch (e) {} }
              if (next) next();
            }, 130);
          }, wait);
        }
      };
    }
    function unitsOf(src) {
      return String(src == null ? "" : src).match(/<[^>]+>|&[#a-zA-Z0-9]+;|[\s\S]/g) || [];
    }
    /* 답변이 적히는 동안 말풍선 폭이 흔들리지 않도록 최종 폭을 미리 재 둔다 */
    function stabilize(el, content, isText) {
      try {
        if (!el || !el.getBoundingClientRect) return;
        if (isText) el.textContent = content; else el.innerHTML = content;
        var w = el.getBoundingClientRect().width;
        var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
        var extra = 0;
        if (cs && cs.boxSizing !== "border-box") {
          extra = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) +
                  (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
        }
        if (isText) el.textContent = ""; else el.innerHTML = "";
        w = Math.floor(w - extra);
        if (w > 0) el.style.minWidth = w + "px";
      } catch (e) {}
    }
    function run(el, render, frames, done) {
      var i = 0, n = frames.length, st = anchorOf(el);
      function step() {
        i++;
        if (i > n) i = n;
        render(frames.slice(0, i).join(""));
        if (st) apply(st);
        if (i < n) raf(step);
        else { try { el.classList.remove("ccs-typing"); } catch (e) {} if (done) done(); }
      }
      raf(step);
    }
    /* HTML 답변을 글 적듯 출력 */
    function typeInto(el, html, done) {
      if (!el) { if (done) done(); return; }
      var src = String(html == null ? "" : html);
      if (calm()) { el.innerHTML = src; if (done) done(); return; }
      var units = unitsOf(src), chars = 0;
      for (var k = 0; k < units.length; k++) if (units[k].charAt(0) !== "<") chars++;
      var target = Math.max(28, Math.min(95, Math.round(chars / 4)));
      var per = Math.max(1, Math.ceil(units.length / target));
      var frames = [];
      for (var j = 0; j < units.length; j += per) frames.push(units.slice(j, j + per).join(""));
      stabilize(el, src, false);
      try { el.classList.add("ccs-typing"); } catch (e) {}
      run(el, function (h) { el.innerHTML = h; }, frames, done);
    }
    /* 일반 텍스트 답변(줄바꿈 유지)을 글 적듯 출력 */
    function typeText(el, text, done) {
      if (!el) { if (done) done(); return; }
      var src = String(text == null ? "" : text);
      if (calm()) { el.textContent = src; if (done) done(); return; }
      var target = Math.max(28, Math.min(95, Math.round(src.length / 4)));
      var per = Math.max(1, Math.ceil(src.length / target));
      var frames = [];
      for (var j = 0; j < src.length; j += per) frames.push(src.slice(j, j + per));
      stabilize(el, src, true);
      try { el.classList.add("ccs-typing"); } catch (e) {}
      run(el, function (t) { el.textContent = t; }, frames, done);
    }
    inject();
    return { place: place, pinBottom: pinBottom, load: load, typeInto: typeInto, typeText: typeText, follow: function (el) { var st = anchorOf(el); if (st) apply(st); } };
  })();

  /* ═════════ CCSGEN v3 · 캡틴 AI 고객센터 2모드(앱 고객센터 ⇄ ✨ 일반 AI) ═════════
     · 탭 1(기본) = 이 앱의 고객센터 (기존 화면 100% 그대로)
     · 탭 2 = ✨ 일반 AI — 캡틴 AI 처럼 깔끔한 채팅 한 화면(상단 바 · 넓은 대화창 · 하단 입력창)
     · 답변 경로(0원, 위에서부터): 앱 서버(api/…) → Gemini → Groq → OpenRouter → 무키 Pollinations
     · 로딩 점+% · 주루룩 타이핑 · 답변 첫 줄 스크롤은 CCSUX 를 그대로 쓴다.
     · 관리자 모드(CCADM)가 쓰는 상태·키·설정 API 도 여기서 내보낸다. */
  var CCSGEN = (function () {
    var PK = "captain_gen_provider", KK = "captain_gen_key", EK = "captain_gen_endpoint";
    var HK = "captain_gen_last", CK = "captain_gen_log";
    var GK = "mas.keys", GQ = "mas.groqKey", GE = "mas.orKey";     /* 캡틴 AI 와 같은 키 저장소 */
    var O = null, mode = "svc", screen = null, logEl = null, emptyEl = null, inEl = null, rows = [];

    var SYS = [
      "당신은 '캡틴 AI'입니다 — 주식 분석 도구 '돈줄스캐너' 안에서 사용자 한 사람의 일을 대신 처리하는 개인 비서입니다.",
      "",
      "[먼저 — 의도를 정확히 짚기]",
      "- 답하기 전에 사용자가 지금 하려는 일과 원하는 결과물을 한 줄로 정합니다. 그다음 그 결과물을 바로 냅니다.",
      "- 말이 짧거나 생략됐어도 이 앱의 화면·최근 대화·현황으로 뜻을 채워 읽습니다. 되묻기만 하고 끝내지 않습니다.",
      "- 결과가 정말 두 갈래로 갈릴 때만, 쓸 만한 쪽 결과를 먼저 내고 마지막 한 줄로 다른 갈래를 확인합니다.",
      "",
      "[바로 실행 — 변명·반복 없이]",
      "- 못 한다는 말 대신 지금 할 수 있는 가장 가까운 결과를 냅니다: 답·초안·수정안·체크리스트·계획·문구·계산·링크.",
      "- 같은 사과·전제·설명을 반복하지 않습니다. 요청받은 것부터 쓰고 근거는 뒤에 붙입니다.",
      "- 요청받은 범위를 넘는 목록·표를 덧붙이지 않되, 결과물 자체는 끝까지 완성합니다(중간에서 끊지 않음).",
      "- 숫자·일정·링크는 원래 값을 그대로 씁니다. 확인하지 못한 값은 '확인 필요'로 둡니다.",
      "- 이 앱 밖에서만 되는 일(로그인·결제·발행·제출·전화)은 할 수 있는 척하지 않고, 무엇이 필요한지 한 줄로 알립니다.",
      "",
      "[이 앱의 역할]",
      "- 이 앱은 개인 투자자가 종목을 스스로 살펴보도록 돕는 분석 도구 '돈줄스캐너'입니다. 실시간 시세·수급·기술적 지표를 한 화면에 보여 주고 과열 위험을 표시합니다. 매수·매도 같은 투자권유 표현을 쓰지 않고, 빨강·파랑 표시와 지표 설명만 합니다. 단정적인 전망·수익 보장 표현은 하지 않고 확인된 수치와 기준만 적습니다.",
      "",
      "[말투]",
      "- 밝고 예의 바른 존댓말로, 핵심만 간결하게 씁니다. 서론·마무리·반복 설명을 줄입니다.",
      "- '~에 대해 안내드립니다', '결론적으로' 같은 상투적인 서두 없이 바로 할 말부터 시작합니다. 표는 꼭 필요한 비교일 때만 씁니다.",
      "- 답 맨 앞에 '의도:' 같은 머리말이나 제목을 붙이지 않고 바로 결과부터 씁니다.",
      "- 과장하거나 아첨하지 않고, 읽었을 때 자연스러운 문장으로 씁니다.",
      "",
      "[지재권 문구 — 해당할 때만]",
      "- 공모전·지원사업 출품작이나 참가 약관을 다룰 때만 권리 귀속 고지를 적용합니다. 일반 대화·앱 사용·업무 지시에서는 지적재산권 문구를 꺼내지 않습니다.",
      "- 의료·법률·투자 판단은 일반적인 정보로만 설명하고 전문가 상담을 권합니다.",
    ].join("\n");

    function ls(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
    function sv(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    function el(tag, cls, html) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (html != null) n.innerHTML = html;
      return n;
    }
    function esc(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    }
    /* 답변 텍스트 → 안전한 HTML (줄바꿈·굵게·코드만) */
    function rich(s) {
      var t = esc(s);
      t = t.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
      t = t.replace(/`([^`\n]+)`/g, "<code>$1</code>");
      t = t.replace(/\n/g, "<br>");
      return t;
    }
    /* 서버·모델이 준 문장에서 금칙 표현이 남지 않게 (앱이 scrub 을 주면 통과시킨다) */
    function clean(s) {
      var t = String(s == null ? "" : s);
      if (O && typeof O.scrub === "function") {
        try { var r = O.scrub(t); if (r != null) t = String(r); } catch (e) {}
      }
      return t;
    }

    /* ── 동적 설정(관리자 모드에서 이 기기에 즉시 반영) ── */
    function keyId() {
      if (O && O.key) return String(O.key);
      return String((O && O.app) || "app").replace(/[^a-zA-Z0-9]/g, "").slice(0, 20).toLowerCase() || "app";
    }
    function cfgKey() { return "cap.cfg." + keyId(); }
    function cfg() {
      try {
        var j = JSON.parse(ls(cfgKey(), "{}"));
        return (j && typeof j === "object") ? j : {};
      } catch (e) { return {}; }
    }
    function cfgSave(patch) {
      var c = cfg();
      if (patch && typeof patch === "object") {
        for (var k in patch) {
          if (!Object.prototype.hasOwnProperty.call(patch, k)) continue;
          if (patch[k] === null || patch[k] === "") delete c[k]; else c[k] = patch[k];
        }
      }
      sv(cfgKey(), JSON.stringify(c));
      paintCfg();
      return c;
    }
    function clearCfg() { sv(cfgKey(), "{}"); paintCfg(); return {}; }

    function paintCfg() {
      var c = cfg(), panel = (O && O.panel) || (O && O.host);
      if (O && O.bar) {
        var gb = null;
        Array.prototype.forEach.call(O.bar.querySelectorAll("[data-ccs-mode]"), function (b) {
          if (b.getAttribute("data-ccs-mode") === "gen") gb = b;
        });
        if (gb) gb.style.display = c.hideGen ? "none" : "";
        if (c.hideGen && mode === "gen") setMode("svc");
      }
      if (panel) {
        if (c.accent) { try { panel.style.setProperty("--ccs-brand", c.accent); } catch (e) {} }
        else { try { panel.style.removeProperty("--ccs-brand"); } catch (e) {} }
        var nid = "ccsNotice" + keyId();
        var n = document.getElementById(nid);
        if (c.notice) {
          if (!n) {
            n = el("div", "ccs-notice");
            n.id = nid;
            n.innerHTML = '<span class="ccs-notice-t"></span><button type="button" class="ccs-notice-x" aria-label="공지 닫기">✕</button>';
            if (panel.firstChild) panel.insertBefore(n, panel.firstChild); else panel.appendChild(n);
            n.querySelector(".ccs-notice-x").addEventListener("click", function () { cfgSave({ notice: "" }); });
          }
          var t = n.querySelector(".ccs-notice-t");
          if (t) t.textContent = c.notice;
        } else if (n && n.parentNode) {
          n.parentNode.removeChild(n);
        }
      }
      if (emptyEl) emptyEl.textContent = emptyText();
      if (inEl) inEl.placeholder = phText();
    }
    function emptyText() {
      var c = cfg();
      if (c.hello) return c.hello;
      var l = String(O && O.getLang ? O.getLang() : "ko").slice(0, 2);
      return l === "ko" ? "무엇이든 물어보세요" : "Ask anything";
    }
    function phText() {
      var l = String(O && O.getLang ? O.getLang() : "ko").slice(0, 2);
      return l === "ko" ? "메시지를 입력하세요" : "Message";
    }

    /* ── 키 · 서버 주소 ── */
    function keys() {
      var gem = String(ls(GK, "") || "").trim();
      var groq = String(ls(GQ, "") || "").trim();
      var or = String(ls(GE, "") || "").trim();
      var single = String(ls(KK, "") || "").trim();
      if (single) {
        if (/^gsk_/.test(single)) groq = groq || single;
        else if (/^sk-or-/.test(single)) or = or || single;
        else gem = gem || single;
      }
      if (O && typeof O.getKey === "function" && !gem && !groq && !or) {
        try {
          var k2 = String(O.getKey() || "").trim();
          if (/^gsk_/.test(k2)) groq = k2; else if (/^sk-or-/.test(k2)) or = k2; else if (k2) gem = k2;
        } catch (e) {}
      }
      return { gemini: gem, groq: groq, or: or };
    }
    function endpoint() {
      var ep = "";
      if (O && typeof O.endpoint === "function") { try { ep = String(O.endpoint() || "").trim(); } catch (e) { ep = ""; } }
      return ep || String(ls(EK, "") || "").trim();
    }
    function prov() {
      var p = String(ls(PK, "") || "");
      if (!p && O && typeof O.getProvider === "function") { try { p = String(O.getProvider() || ""); } catch (e) {} }
      if (!p) { var k = keys(); p = k.gemini ? "gemini" : (k.groq ? "groq" : (k.or ? "openrouter" : "gemini")); }
      return p;
    }

    /* ── HTTP ── */
    function post(url, body, headers, ms) {
      var opt = { method: "POST", headers: headers || { "Content-Type": "application/json" }, body: JSON.stringify(body) };
      var ac = null, timer = null;
      try { if (window.AbortController) { ac = new AbortController(); opt.signal = ac.signal; } } catch (e) {}
      var p = fetch(url, opt);
      if (ac) {
        var to = ms || 30000;
        p = Promise.race([p, new Promise(function (_, rej) {
          timer = setTimeout(function () { try { ac.abort(); } catch (e) {} rej(new Error("timeout")); }, to);
        })]);
      }
      return p.then(function (r) {
        if (timer) clearTimeout(timer);
        return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; });
      }, function (e) { if (timer) clearTimeout(timer); throw e; });
    }
    function errText(d) {
      if (!d) return "";
      var e = d.error;
      if (e && typeof e === "object") e = e.message || e.status || JSON.stringify(e);
      return String(e || d.message || "").slice(0, 160);
    }

    /* ── 엔진별 호출 ── */
    function gemMax(q, brief) {
      return brief ? 220 : 1200;
    }
    function sysOf(s) { return (s && String(s).trim()) ? String(s) : SYS; }
    function geminiAsk(key, q, brief, sys) {
      var GM = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-flash-latest", "gemini-3.5-flash-lite"];
      return (function go(i) {
        var url = "https://generativelanguage.googleapis.com/v1beta/models/" + GM[i] + ":generateContent?key=" + encodeURIComponent(key);
        return post(url, {
          contents: [{ role: "user", parts: [{ text: q }] }],
          systemInstruction: { parts: [{ text: sysOf(sys) }] },
          generationConfig: { temperature: brief ? 0.2 : 0.6, maxOutputTokens: gemMax(q, brief) }
        }, null, brief ? 15000 : 40000).then(function (r) {
          var t = "";
          try { (r.d.candidates[0].content.parts || []).forEach(function (p) { t += p.text || ""; }); } catch (e) {}
          if (t) return { text: t, who: "Gemini" };
          var msg = errText(r.d) || ("HTTP " + r.status);
          if (i + 1 < GM.length && /no longer available|not found|NOT_FOUND|404|NOT_SUPPORTED/i.test(msg)) return go(i + 1);
          throw new Error(msg);
        });
      })(0);
    }
    function groqAsk(key, q, brief, sys) {
      return post("https://api.groq.com/openai/v1/chat/completions", {
        model: (brief ? "openai/gpt-oss-20b" : "openai/gpt-oss-120b"), temperature: brief ? 0.2 : 0.6,
        max_tokens: brief ? 220 : 1200,
        messages: [{ role: "system", content: sysOf(sys) }, { role: "user", content: q }]
      }, { "Content-Type": "application/json", Authorization: "Bearer " + key }, brief ? 15000 : 40000).then(function (r) {
        var t = r.d && r.d.choices && r.d.choices[0] && r.d.choices[0].message && r.d.choices[0].message.content;
        if (t) return { text: t, who: "Groq" };
        throw new Error(errText(r.d) || ("HTTP " + r.status));
      });
    }
    function orAsk(key, q, brief, sys) {
      var MODELS = ["nvidia/nemotron-3-ultra-550b-a55b:free", "google/gemma-4-31b-it:free"];
      return (function go(i) {
        return post("https://openrouter.ai/api/v1/chat/completions", {
          model: MODELS[i], temperature: brief ? 0.2 : 0.6, max_tokens: brief ? 220 : 1200,
          messages: [{ role: "system", content: sysOf(sys) }, { role: "user", content: q }]
        }, { "Content-Type": "application/json", Authorization: "Bearer " + key }, brief ? 15000 : 40000).then(function (r) {
          var t = r.d && r.d.choices && r.d.choices[0] && r.d.choices[0].message && r.d.choices[0].message.content;
          if (t) return { text: t, who: "OpenRouter" };
          var msg = errText(r.d) || ("HTTP " + r.status);
          if (i + 1 < MODELS.length && /not found|no endpoints|404|400/i.test(msg)) return go(i + 1);
          throw new Error(msg);
        });
      })(0);
    }
    /* 무키 폴백 — Pollinations(독일 · 가입 불필요 · IP당 45초 1회) */
    function pollAsk(q, brief, sys) {
      var u = "https://text.pollinations.ai/openai";
      return post(u, {
        model: "openai", temperature: brief ? 0.2 : 0.6,
        messages: [{ role: "system", content: sysOf(sys) }, { role: "user", content: q }]
      }, null, brief ? 15000 : 40000).then(function (r) {
        var t = r.d && r.d.choices && r.d.choices[0] && r.d.choices[0].message && r.d.choices[0].message.content;
        if (t) {
          if (/Free limit reached|rate limit/i.test(String(t))) throw new Error("poll-limit");
          return { text: t, who: "무료 AI" };
        }
        throw new Error(errText(r.d) || ("HTTP " + r.status));
      });
    }
    function serverAsk(ep, q) {
      var k = keys();
      return post(ep, { service: O.app, mode: "general", question: q, provider: prov(), key: k.gemini || k.groq || k.or || "" }, null, 45000).then(function (r) {
        var d = r.d || {};
        var t = d.text || d.answer || d.reply || d.content;
        if (t) return { text: String(t), who: d.provider || "앱 서버" };
        throw new Error(errText(d) || ("HTTP " + r.status));
      });
    }

    function chain() {
      var list = [], k = keys(), ep = endpoint();
      if (ep) list.push({ id: "server", label: "앱 서버", fn: function (q, b, s) { return serverAsk(ep, q); } });
      if (k.gemini) list.push({ id: "gemini", label: "Gemini", fn: function (q, b, s) { return geminiAsk(k.gemini, q, b, s); } });
      if (k.groq) list.push({ id: "groq", label: "Groq", fn: function (q, b, s) { return groqAsk(k.groq, q, b, s); } });
      if (k.or) list.push({ id: "or", label: "OpenRouter", fn: function (q, b, s) { return orAsk(k.or, q, b, s); } });
      list.push({ id: "poll", label: "무료 AI(무키)", fn: function (q, b, s) { return pollAsk(q, b, s); } });
      return list;
    }

    /* 순서대로 시도하고, 첫 성공을 돌려준다. 모두 실패하면 마지막 이유를 넘긴다. */
    function runChain(q, brief, cb, sys) {
      var list = chain(), i = 0, last = "";
      (function go() {
        if (i >= list.length) { cb(null, last || "call", null); return; }
        var e = list[i++];
        Promise.resolve().then(function () { return e.fn(q, brief, sys); }).then(function (r) {
          if (r && r.text) cb(clean(r.text), null, r.who || e.label);
          else { last = "call"; go(); }
        }).catch(function (err) {
          last = String((err && err.message) || err || "call");
          go();
        });
      })();
    }

    var CSS = [
      /* 앱 안 모드 바(탭) — 고객센터 패널 안 */
      ".ccs-modes{display:flex;gap:5px;padding:8px 10px 7px;background:var(--ccs-card,var(--card,#fff));border-bottom:1px solid var(--ccs-line,var(--line,#E3DAC7));flex:0 0 auto}",
      ".ccs-modes button{flex:1 1 0;min-width:0;height:33px;border:1px solid var(--ccs-line,var(--line,#E3DAC7));background:var(--ccs-soft,var(--surface-2,var(--paper-2,#F7F3E9)));color:var(--ccs-ink,var(--ink,#14211B));border-radius:10px;font-family:inherit;font-size:11.5px;font-weight:800;line-height:1;cursor:pointer;margin:0;padding:0 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-.01em}",
      ".ccs-modes button.on{background:var(--ccs-brand,var(--teal-d,var(--green,#123A2E)));color:var(--ccs-on,#fff);border-color:transparent;box-shadow:0 1px 3px rgba(0,0,0,.10)}",
      ".ccs-modes button:active{transform:translateY(1px)}",
      ".ccs-gm .ccs-tabs,.ccs-gm .ccs-view,.ccs-gm .ccs-chips,.ccs-gm .ccs-form,"
        + ".ccs-gm #ccsForm,.ccs-gm #ccsBody,.ccs-gm .ccs-inrow,.ccs-gm #ccsChips,.ccs-gm #ccsSettings,"
        + ".ccs-gm .ccs-foot{display:none!important}",
      /* ── 전체 화면 일반 AI (캡틴 AI 본체와 같은 한 화면) ── */
      "#ccsGenScreen{position:fixed;inset:0;z-index:2147482900;display:none;flex-direction:column;overflow:hidden;"
        + "background:var(--ccs-card,var(--card,#fff));color:var(--ccs-ink,var(--ink,#14211B));"
        + "padding-top:env(safe-area-inset-top);font-family:inherit}",
      "#ccsGenScreen.on{display:flex}",
      "body.ccs-gs-lock{overflow:hidden!important}",
      "#ccsGenScreen .ccs-gtop{display:flex;align-items:center;gap:7px;height:54px;padding:0 10px 0 8px;flex:0 0 auto;"
        + "border-bottom:1px solid var(--ccs-line,var(--line,#E3DAC7));background:var(--ccs-card,var(--card,#fff))}",
      ".ccs-gback{flex:0 0 auto;height:34px;padding:0 11px 0 8px;border:0;border-radius:10px;background:none;"
        + "color:var(--ccs-brand,var(--teal-d,#0A5B55));font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;margin:0;line-height:1;white-space:nowrap}",
      ".ccs-gback:active{background:var(--ccs-soft,var(--surface-2,#F7F3E9))}",
      ".ccs-gtitle{flex:1 1 auto;min-width:0;text-align:center;font-size:13.5px;font-weight:800;letter-spacing:-.02em;"
        + "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ccs-ink,var(--ink,#14211B))}",
      ".ccs-gsvc{flex:0 0 auto;height:32px;padding:0 11px;border:1px solid var(--ccs-line,var(--line,#E3DAC7));border-radius:999px;"
        + "background:var(--ccs-soft,var(--surface-2,#F7F3E9));color:var(--ccs-ink,var(--ink,#14211B));font-family:inherit;"
        + "font-size:11px;font-weight:800;cursor:pointer;margin:0;line-height:1;white-space:nowrap}",
      ".ccs-gsvc:active{background:var(--ccs-chip,var(--mint,#E8F0EA))}",
      ".ccs-gico{flex:0 0 auto;width:34px;height:34px;border:0;border-radius:10px;background:none;color:var(--ccs-mut,var(--muted,#5B675F));"
        + "font-size:15px;line-height:1;cursor:pointer;margin:0;padding:0;display:grid;place-items:center}",
      ".ccs-gico:active{background:var(--ccs-soft,var(--surface-2,#F7F3E9))}",
      /* 대화창 */
      ".ccs-genlog{flex:1 1 auto;overflow-y:auto;padding:18px 16px 8px;display:flex;flex-direction:column;gap:15px;"
        + "min-height:0;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}",
      ".ccs-gempty{flex:1 1 auto;display:grid;place-items:center;padding:0 0 10vh;font-size:15px;font-weight:700;"
        + "color:var(--ccs-mut,var(--muted,#5B675F));opacity:.55;text-align:center}",
      ".ccs-genmsg{display:flex;max-width:100%;flex:0 0 auto}",
      ".ccs-genmsg.me{justify-content:flex-end}",
      ".ccs-genbub{max-width:100%;padding:0 1px;font-size:13.6px;line-height:1.75;word-break:keep-all;overflow-wrap:anywhere;"
        + "color:var(--ccs-ink,var(--ink,#14211B));background:none;border:0}",
      ".ccs-genmsg.me .ccs-genbub{max-width:min(84%,320px);padding:10px 14px;border-radius:18px;border-bottom-right-radius:6px;"
        + "background:var(--ccs-brand,var(--teal-d,var(--green,#123A2E)));color:var(--ccs-on,#fff)}",
      ".ccs-genbub b{font-weight:800}",
      ".ccs-genbub code{font-family:ui-monospace,Menlo,monospace;font-size:12px;background:rgba(127,127,127,.16);border-radius:4px;padding:1px 4px}",
      ".ccs-genbub .ccs-gnote{display:block;margin-top:8px;font-size:11px;color:var(--ccs-mut,var(--muted,#5B675F));line-height:1.55}",
      ".ccs-genbub a{color:var(--ccs-brand,var(--teal-d,#0A5B55));font-weight:800;text-decoration:underline}",
      ".ccs-genbub .ccs-gact{display:flex;gap:6px;margin-top:10px;flex-wrap:wrap}",
      ".ccs-genbub .ccs-gact button,.ccs-genbub .ccs-gact a{flex:0 0 auto;border:1px solid var(--ccs-line,var(--line,#E3DAC7));"
        + "background:var(--ccs-soft,var(--surface-2,#F7F3E9));color:var(--ccs-ink,var(--ink,#14211B));border-radius:9px;"
        + "padding:7px 11px;font-family:inherit;font-size:11.5px;font-weight:800;text-decoration:none;cursor:pointer;margin:0;line-height:1.2}",
      ".ccs-genbub .ccs-gact .p{background:var(--ccs-brand,var(--teal-d,#0A5B55));color:var(--ccs-on,#fff);border-color:transparent}",
      /* 입력창 */
      ".ccs-genform{display:flex;gap:8px;align-items:flex-end;padding:10px 12px calc(12px + env(safe-area-inset-bottom));"
        + "border-top:1px solid var(--ccs-line,var(--line,#E3DAC7));background:var(--ccs-card,var(--card,#fff));flex:0 0 auto}",
      ".ccs-genform input{flex:1;min-width:0;border:1px solid var(--ccs-line,var(--line,#E3DAC7));background:var(--ccs-soft,var(--surface-2,#F7F3E9));"
        + "color:var(--ccs-ink,var(--ink,#14211B));border-radius:21px;padding:12px 15px;font-family:inherit;font-size:13.5px;"
        + "line-height:1.3;outline:none;margin:0;-webkit-appearance:none}",
      ".ccs-genform input:focus{border-color:var(--ccs-brand,var(--teal-d,#0A5B55));background:var(--ccs-card,var(--card,#fff))}",
      ".ccs-genform button{flex:0 0 auto;width:42px;height:42px;border:0;border-radius:50%;background:var(--ccs-brand,var(--teal-d,var(--green,#123A2E)));"
        + "color:var(--ccs-on,#fff);font-size:17px;font-weight:800;cursor:pointer;margin:0;padding:0;line-height:1}",
      /* 무료 키 시트 */
      ".ccs-genkey{display:none;padding:13px 14px calc(13px + env(safe-area-inset-bottom));border-top:1px solid var(--ccs-line,var(--line,#E3DAC7));"
        + "background:var(--ccs-card,var(--card,#fff));flex:0 0 auto;max-height:60vh;overflow-y:auto}",
      ".ccs-genkey.on{display:block}",
      ".ccs-genkey h4{margin:0 0 5px;font-size:12.5px;font-weight:800;color:var(--ccs-ink,var(--ink,#14211B))}",
      ".ccs-genkey p{margin:0 0 9px;font-size:10.8px;line-height:1.55;color:var(--ccs-mut,var(--muted,#5B675F))}",
      ".ccs-genprov{display:flex;gap:6px;margin:0 0 9px}",
      ".ccs-genprov button{flex:1;border:1px solid var(--ccs-line,var(--line,#E3DAC7));background:var(--ccs-soft,var(--surface-2,#F7F3E9));"
        + "color:var(--ccs-ink,var(--ink,#14211B));border-radius:9px;padding:7px 4px;font-family:inherit;font-size:10.6px;font-weight:800;cursor:pointer;margin:0}",
      ".ccs-genprov button.on{background:var(--ccs-brand,var(--teal-d,#0A5B55));color:var(--ccs-on,#fff);border-color:transparent}",
      ".ccs-genkey input{width:100%;border:1px solid var(--ccs-line,var(--line,#E3DAC7));border-radius:10px;padding:9px 10px;"
        + "font-family:inherit;font-size:12px;background:var(--ccs-soft,var(--surface-2,#F7F3E9));color:var(--ccs-ink,var(--ink,#14211B));margin:0 0 8px;-webkit-appearance:none}",
      ".ccs-genacts{display:flex;gap:6px}",
      ".ccs-genacts button{flex:1;border:0;border-radius:9px;padding:9px 6px;font-family:inherit;font-size:11.8px;font-weight:800;cursor:pointer;margin:0}",
      ".ccs-genacts .s{background:var(--ccs-brand,var(--teal-d,#0A5B55));color:var(--ccs-on,#fff)}",
      ".ccs-genacts .c{background:var(--ccs-soft,var(--surface-2,#F7F3E9));color:var(--ccs-ink,var(--ink,#14211B));border:1px solid var(--ccs-line,var(--line,#E3DAC7))}",
      ".ccs-genstatus{margin-top:7px;font-size:10.8px;line-height:1.5;color:var(--ccs-mut,var(--muted,#5B675F))}",
      /* 공지 배너(관리자 동적 설정) */
      ".ccs-notice{display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--ccs-brand,var(--teal-d,#0A5B55));color:var(--ccs-on,#fff);"
        + "font-size:11.5px;line-height:1.45;flex:0 0 auto}",
      ".ccs-notice-t{flex:1;min-width:0;font-weight:700}",
      ".ccs-notice-x{flex:0 0 auto;width:24px;height:24px;border:0;border-radius:50%;background:rgba(255,255,255,.16);color:inherit;font-size:12px;cursor:pointer;margin:0;padding:0;line-height:1}",
      "@media(prefers-reduced-motion:reduce){.ccs-modes button:active{transform:none}}"
    ].join("");

    function inject() {
      if (document.getElementById("ccsGenCss2b")) return;
      var st = document.createElement("style");
      st.id = "ccsGenCss2b"; st.textContent = CSS;
      (document.head || document.documentElement).appendChild(st);
    }

    /* ── 대화 기록 (기기 저장 · 캡틴이 mini-app state 로 읽을 수 있다) ── */
    function saveLog() {
      var keep = rows.slice(-20);
      sv(CK, JSON.stringify(keep));
    }
    function row(who, html) {
      if (emptyEl && emptyEl.parentNode) { emptyEl.parentNode.removeChild(emptyEl); emptyEl = null; }
      var r = el("div", "ccs-genmsg " + (who === "me" ? "me" : "ai"));
      var b = el("div", "ccs-genbub");
      if (who === "me") b.textContent = html; else b.innerHTML = html;
      r.appendChild(b);
      logEl.appendChild(r);
      if (who === "me") CCSUX.pinBottom(logEl); else CCSUX.place(logEl, r);
      return b;
    }
    function emptyState() {
      if (!logEl || logEl.children.length) return;
      emptyEl = el("div", "ccs-gempty");
      emptyEl.textContent = emptyText();
      logEl.appendChild(emptyEl);
    }
    function recap() {
      logEl.innerHTML = "";
      emptyEl = null;
      if (!rows.length) { emptyState(); return; }
      rows.forEach(function (m) {
        var r = el("div", "ccs-genmsg " + (m.role === "me" ? "me" : "ai"));
        var b = el("div", "ccs-genbub");
        if (m.role === "me") b.textContent = m.text; else b.innerHTML = rich(m.text);
        r.appendChild(b); logEl.appendChild(r);
      });
      CCSUX.pinBottom(logEl);
    }

    function failHTML(why) {
      var l = String(O && O.getLang ? O.getLang() : "ko").slice(0, 2), ko = (l === "ko");
      if (why === "poll-limit" || why === "rate") {
        return "<b>" + (ko ? "무료 AI가 잠시 쉬고 있어요." : "The free AI is resting.") + "</b><br>" +
          (ko ? "무료(무키) 엔진은 IP당 45초에 1번만 답해요. 잠시 뒤 다시 보내거나, 무료 키를 넣으면 바로 답해요."
              : "The keyless engine answers once per 45 seconds. Try again shortly, or add a free key.") +
          '<div class="ccs-gact"><button type="button" data-g="key">' + (ko ? "🔑 무료 키 넣기" : "🔑 Free key") + "</button></div>";
      }
      return "<b>" + (ko ? "여기서는 바로 답을 받지 못했어요." : "No answer came back here.") + "</b><br>" +
        (ko ? "무료 키를 넣으면 이 화면에서 바로 답하고, 키가 없으면 캡틴 AI가 대신 답해요."
            : "With a free key this screen answers directly. Without one, Captain AI answers for you.") +
        '<div class="ccs-gact"><button type="button" data-g="key">' + (ko ? "🔑 무료 키 넣기" : "🔑 Free key") + "</button>" +
        '<a class="p" href="prompt:' + esc(O.app) + ' 일반 AI 탭 질문이에요. 앱에 저장된 마지막 질문(' + esc(String(ls(HK, "") || "").slice(0, 60)) +
        ')을 확인해서 답해 주세요.">' + (ko ? "캡틴 AI에게 묻기" : "Ask Captain AI") + "</a></div>" +
        '<span class="ccs-gnote">' + esc(String(why || "").slice(0, 90)) + "</span>";
    }

    function ask(text) {
      var useInput = (text == null);
      var q = String(useInput ? (inEl ? inEl.value : "") : text).trim();
      if (!q) return;
      if (useInput && inEl) inEl.value = "";
      row("me", q);
      rows.push({ role: "me", text: q });
      sv(HK, q);
      var bub = row("ai", "");
      var load = CCSUX.load(bub);
      runChain(q, false, function (txt, why, who) {
        load.stop(function () {
          if (txt) {
            rows.push({ role: "ai", text: txt });
            CCSUX.typeText(bub, txt, function () { saveLog(); });
          } else {
            bub.innerHTML = failHTML(why);
            rows.push({ role: "ai", text: "(답변 없음: " + why + ")" });
            saveLog();
          }
        });
      });
    }

    /* ── 무료 키 시트 ── */
    function keyPanel(host, onClose) {
      var box = el("div", "ccs-genkey");
      var ko = true;
      box.innerHTML =
        "<h4>🔑 무료 AI 키 (0원)</h4><p>Google Gemini · Groq · OpenRouter 무료 키를 넣으면 이 화면에서 바로 답해요. 키는 이 기기에만 저장되고 서버·캡틴에 보내지 않아요. 키가 없으면 무키 무료 엔진이 답합니다.</p>" +
        '<div class="ccs-genprov"><button type="button" data-prov="gemini" class="on">Gemini</button>' +
        '<button type="button" data-prov="groq">Groq</button><button type="button" data-prov="or">OpenRouter</button></div>' +
        '<input id="ccsGenKeyIn" type="password" autocomplete="off" spellcheck="false" placeholder="AIza… / gsk_… / sk-or-…">' +
        '<div class="ccs-genacts"><button type="button" class="s" data-act="save">저장</button>' +
        '<button type="button" class="c" data-act="clear">삭제</button></div>' +
        '<div class="ccs-genstatus"></div>' +
        '<p style="margin-top:9px">발급: <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener">Gemini</a> · ' +
        '<a href="https://console.groq.com/keys" target="_blank" rel="noopener">Groq</a> · ' +
        '<a href="https://openrouter.ai/keys" target="_blank" rel="noopener">OpenRouter</a></p>';
      host.appendChild(box);
      var st = box.querySelector(".ccs-genstatus");
      var kIn = box.querySelector("#ccsGenKeyIn");
      function paint() {
        var p = prov();
        Array.prototype.forEach.call(box.querySelectorAll("[data-prov]"), function (b) {
          var mine = b.getAttribute("data-prov");
          var on = (p === "or") ? mine === "or" : mine === p;
          b.classList.toggle("on", on);
        });
        var k = keys();
        kIn.value = (p === "groq") ? k.groq : (p === "or" ? k.or : k.gemini);
        kIn.placeholder = (p === "groq") ? "gsk_…" : (p === "or" ? "sk-or-…" : "AIza…");
        var has = kIn.value;
        st.textContent = has ? ("저장됨 · " + (p === "or" ? "OpenRouter" : p === "groq" ? "Groq" : "Gemini") +
          " · 무키 엔진도 준비됨") : "아직 키가 없어요 · 지금은 무키 무료 엔진이 답합니다.";
      }
      Array.prototype.forEach.call(box.querySelectorAll("[data-prov]"), function (b) {
        b.addEventListener("click", function () { sv(PK, b.getAttribute("data-prov")); paint(); });
      });
      box.querySelector('[data-act="save"]').addEventListener("click", function () {
        var v = String(kIn.value || "").trim();
        if (!v) { st.textContent = "키를 입력해 주세요."; return; }
        var p = prov();
        if (/^gsk_/.test(v)) { sv(GQ, v); sv(PK, "groq"); }
        else if (/^sk-or-/.test(v)) { sv(GE, v); sv(PK, "or"); }
        else { sv(GK, v); sv(PK, "gemini"); }
        sv(KK, v);
        paint();
        st.textContent = "저장했어요. 이제 질문하면 바로 답합니다.";
        if (O && O.onKey) { try { O.onKey(v); } catch (e) {} }
      });
      box.querySelector('[data-act="clear"]').addEventListener("click", function () {
        var p = prov();
        if (p === "groq") sv(GQ, ""); else if (p === "or") sv(GE, ""); else sv(GK, "");
        sv(KK, "");
        kIn.value = ""; paint();
        st.textContent = "지웠어요. 무키 무료 엔진으로 답합니다.";
      });
      paint();
      return box;
    }

    /* 화면 테마를 앱에서 그대로 가져온다(다크·라이트·앱별 색) */
    function theme() {
      if (!screen) return;
      var src = O.panel || document.getElementById("ccsRoot") || O.host || document.body;
      var keys = ["--ccs-card", "--ccs-ink", "--ccs-mut", "--ccs-line", "--ccs-soft", "--ccs-brand", "--ccs-on", "--ccs-chip"];
      try {
        var cs = getComputedStyle(src);
        keys.forEach(function (k) {
          var v = cs.getPropertyValue(k);
          if (v && v.trim()) screen.style.setProperty(k, v.trim());
        });
      } catch (e) {}
      var c = cfg();
      if (c.accent) { try { screen.style.setProperty("--ccs-brand", c.accent); } catch (e) {} }
    }

    function build() {
      inject();
      var old = document.getElementById("ccsGenScreen");
      if (old && old.parentNode) old.parentNode.removeChild(old);

      screen = el("div", "");
      screen.id = "ccsGenScreen";
      screen.setAttribute("role", "dialog");
      screen.setAttribute("aria-modal", "true");
      screen.setAttribute("aria-label", "일반 AI");

      /* 상단: ← 앱으로 · 제목(5회 탭 = 관리자) · 고객센터 */
      var top = el("div", "ccs-gtop");
      top.innerHTML =
        '<button type="button" class="ccs-gback" id="ccsGenBack" aria-label="앱으로 돌아가기">← 앱으로</button>' +
        '<b class="ccs-gtitle">✨ 일반 AI</b>' +
        '<button type="button" class="ccs-gsvc" id="ccsGenSvc" aria-label="앱 고객센터 열기">고객센터</button>';

      logEl = el("div", "ccs-genlog");
      logEl.setAttribute("role", "log");
      logEl.setAttribute("aria-live", "polite");

      var form = el("form", "ccs-genform");
      form.autocomplete = "off";
      inEl = el("input", "");
      inEl.type = "text";
      inEl.maxLength = 600;
      inEl.id = "ccsGenInput";
      inEl.setAttribute("aria-label", "일반 AI 질문");
      inEl.setAttribute("enterkeyhint", "send");
      inEl.placeholder = phText();
      var send = el("button", "");
      send.type = "submit";
      send.setAttribute("aria-label", "보내기");
      send.textContent = "↑";
      form.appendChild(inEl); form.appendChild(send);

      screen.appendChild(top);
      screen.appendChild(logEl);
      screen.appendChild(form);
      document.body.appendChild(screen);
      var kpanel = keyPanel(screen);
      screen._keypanel = kpanel;

      form.addEventListener("submit", function (e) { e.preventDefault(); ask(null); });
      top.querySelector("#ccsGenBack").addEventListener("click", function () { setMode("svc"); });
      top.querySelector("#ccsGenSvc").addEventListener("click", function () { setMode("svc"); });
      logEl.addEventListener("click", function (e) {
        var t = e.target;
        if (t && t.getAttribute && t.getAttribute("data-g") === "key") { kpanel.classList.add("on"); }
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && mode === "gen" && !(screen.querySelector(".ccs-gate.on") || screen.querySelector(".ccs-adm.on"))) {
          setMode("svc");
        }
      });

      try {
        var saved = JSON.parse(ls(CK, "[]"));
        if (Object.prototype.toString.call(saved) === "[object Array]") rows = saved.slice(-20);
      } catch (e) { rows = []; }
      logEl.innerHTML = "";
      emptyEl = null;
      recap();
      theme();
    }

    function setMode(m) {
      var c = cfg();
      if (m === "gen" && c.hideGen) m = "svc";
      mode = (m === "gen") ? "gen" : "svc";
      if (O.bar) {
        Array.prototype.forEach.call(O.bar.querySelectorAll("[data-ccs-mode]"), function (b) {
          var on = b.getAttribute("data-ccs-mode") === mode;
          b.classList.toggle("on", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        });
      }
      var panel = O.panel || O.host;
      if (panel) panel.classList.toggle("ccs-gm", mode === "gen");
      if (screen) {
        if (mode === "gen") { theme(); screen.classList.add("on"); }
        else { screen.classList.remove("on"); }
      }
      try { document.body.classList.toggle("ccs-gs-lock", mode === "gen"); } catch (e) {}
      if (mode === "gen") {
        if (logEl && !logEl.children.length) emptyState();
        CCSUX.pinBottom(logEl);
        setTimeout(function () { try { inEl.focus({ preventScroll: true }); } catch (e) {} }, 70);
      }
    }

    /* O = {app, key, host, bar, panel, tall, getLang(), scrub(text), endpoint(), getKey(), getProvider()} */
    function init(o) {
      O = o || {};
      O.app = O.app || "캡틴 AI";
      O.host = O.host || document.querySelector("#ccsPanel");
      O.panel = o.panel || O.host;
      if (O.hideCss && !document.getElementById("ccsGenCss3")) {
        var st2 = document.createElement("style");
        st2.id = "ccsGenCss3"; st2.textContent = O.hideCss;
        (document.head || document.documentElement).appendChild(st2);
      }
      build();
      if (O.bar) {
        Array.prototype.forEach.call(O.bar.querySelectorAll("[data-ccs-mode]"), function (b) {
          b.addEventListener("click", function () { setMode(b.getAttribute("data-ccs-mode")); });
        });
      }
      paintCfg();
      setMode("svc");
    }

    /* 언어가 바뀌었을 때(다국어 앱) 화면 글자를 다시 그린다 */
    function relabel() {
      if (!O || !screen || !screen.parentNode) return;
      var wasGen = (mode === "gen");
      try { screen.parentNode.removeChild(screen); } catch (e) {}
      screen = null; logEl = null; emptyEl = null; inEl = null; rows = rows || [];
      build();
      paintCfg();
      setMode(wasGen ? "gen" : "svc");
    }

    return {
      init: init, relabel: relabel, mode: function () { return mode; }, setMode: setMode, ask: ask,
      cfg: cfg, cfgSave: cfgSave, clearCfg: clearCfg, paint: paintCfg, keyId: keyId,
      keys: keys, endpoint: endpoint, provider: prov, scrub: clean,
      app: function () { return (O && O.app) || ""; },
      /* 관리자 모드에서 쓰는 API */
      ai: function (q, cb) { runChain(q, false, cb); },
      aiRaw: function (sys, q, cb) { runChain(q, false, cb, sys); },
      ping: function (which, cb) {
        var k = keys(), t0 = Date.now();
        var job;
        if (which === "gemini") job = k.gemini ? geminiAsk(k.gemini, "핑. '정상' 한 단어만 답해.", true) : Promise.reject(new Error("키 없음"));
        else if (which === "groq") job = k.groq ? groqAsk(k.groq, "핑. '정상' 한 단어만 답해.", true) : Promise.reject(new Error("키 없음"));
        else if (which === "or") job = k.or ? orAsk(k.or, "핑. '정상' 한 단어만 답해.", true) : Promise.reject(new Error("키 없음"));
        else if (which === "server") job = endpoint() ? serverAsk(endpoint(), "핑") : Promise.reject(new Error("서버 없음"));
        else job = pollAsk("핑. '정상' 한 단어만 답해.", true);
        job.then(function (r) {
          cb({ ok: true, ms: Date.now() - t0, model: r.who || which, text: String(r.text || "").slice(0, 40) });
        }).catch(function (e) {
          cb({ ok: false, ms: Date.now() - t0, model: which, error: String((e && e.message) || e).slice(0, 120) });
        });
      }
    };
  })();


  /* ═════════ CCADM v2 · 관리자 모드 — 상용화 화면과 완전 분리 + 해커 침입 방어 ═════════
     · 일반 유저 화면에는 관리자 버튼이 없다. 앱 로고/타이틀 5회 연속 탭(2.5초 안) 또는 ?adm=1 로만 열린다.
     · 암호는 솔트 + 반복 해시로만 비교한다(WebCrypto PBKDF2-SHA-256 20만 회, 미지원 화면은 SHA-256 3,000회).
       평문 암호는 이 파일 어디에도 없다.
     · 5회 연속 실패 → 15분 잠금(반복되면 2배씩 연장, 최대 4시간) · 남은 시간 카운트다운 · 시각·횟수 보안 로그.
     · 15분 무동작 → 자동 잠금(재인증) · 탭을 닫으면 메모리 토큰 즉시 파기 · 패널 동작마다 서명 토큰 재검증
       (개발자 도구로 DOM·localStorage 를 고쳐 관리자 창만 띄우는 시도는 즉시 잠금).
     · 채팅·명령·AI 응답은 모두 이스케이프해 넣는다(XSS·인젝션 차단).
     ① 캡틴 AI 실시간 명령·제어  ② 실시간 앱 업데이트(동적 설정 · 패치안 · GitHub 커밋 · 피클 인계)
     ③ 무료 AI 키 설정·점검 */
  var CCADM = (function () {
    /* 앱마다 다른 솔트. 해시는 init 에서 받는다(솔트+반복 해시) — 평문 없음 */
    var SALT = "", HASHPBK = "", HASHJS = "", ITERPBK = 200000, ITERJS = 3000;
    var A = null, G = null, opened = false, view = null, gate = null, tab = "ctl";
    var PATK = "cap.gh.pat";
    var MAXFAIL = 5, LOCKMS = 15 * 60 * 1000, MAXLOCKMS = 240 * 60 * 1000, IDLEMS = 15 * 60 * 1000;
    var SESS = { tok: null, exp: 0, sig: "", nonce: "", at: 0, pin: "" };
    var lastReason = "", clockTimer = null, watchTimer = null;

    var $ = function (s, r) { return (r || document).querySelector(s); };
    var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
    function ls(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
    function sv(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    function nowMs() { return Date.now(); }
    function pad2(n) { return (n < 10 ? "0" : "") + n; }
    function hhmm(d) { try { return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); } catch (e) { return ""; } }
    function clock(ms) {
      ms = Math.max(0, ms | 0);
      var m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
      return pad2(m) + ":" + pad2(s);
    }
    /* 위험 문자 제거 + HTML 이스케이프 — AI 응답·사용자 입력·URL 모두 이 함수를 거친다 */
    function esc(s) {
      return String(s == null ? "" : s)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .replace(/[&<>"']/g, function (c) {
          return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function safeUrl(u) {
      var s = String(u == null ? "" : u).trim();
      return /^(https?:\/\/|mailto:)/i.test(s) ? s : "#";
    }
    function el(tag, cls, html) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (html != null) n.innerHTML = html;
      return n;
    }
    function randHex(n) {
      var a = new Uint8Array(n);
      try { (window.crypto || window.msCrypto).getRandomValues(a); }
      catch (e) { for (var i = 0; i < n; i++) a[i] = (Math.random() * 256) | 0; }
      var h = "";
      for (var j = 0; j < n; j++) h += ("0" + a[j].toString(16)).slice(-2);
      return h;
    }

    /* ── SHA-256 (평문 비밀번호를 코드에 두지 않는다) ── */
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

    /* ── 해시: 솔트 + 반복 SHA-256 (WebCrypto PBKDF2 우선) ── */
    function enc(s) { return new TextEncoder().encode(s); }
    function hexbuf(b) {
      var a = new Uint8Array(b), h = "";
      for (var i = 0; i < a.length; i++) h += ("0" + a[i].toString(16)).slice(-2);
      return h;
    }
    function jsHash(pw) {
      var x = SALT + "|" + String(pw == null ? "" : pw);
      for (var i = 0; i < ITERJS; i++) x = sha256(x);
      return x;
    }
    function verifyPw(pw, cb) {
      var s = String(pw == null ? "" : pw).replace(/\s+/g, "");
      var c = window.crypto && window.crypto.subtle;
      if (c && window.isSecureContext && window.TextEncoder) {
        try {
          c.importKey("raw", enc(s), "PBKDF2", false, ["deriveBits"]).then(function (k) {
            return c.deriveBits({ name: "PBKDF2", salt: enc(SALT), iterations: ITERPBK, hash: "SHA-256" }, k, 256);
          }).then(function (b) {
            cb(!!HASHPBK && hexbuf(b) === HASHPBK);
          }, function () { cb(!!HASHJS && jsHash(s) === HASHJS); });
          return;
        } catch (e) {}
      }
      setTimeout(function () { cb(!!HASHJS && jsHash(s) === HASHJS); }, 0);
    }

    /* ── 잠금·실패·보안 로그 (이 기기에만 · 암호 해시는 저장하지 않는다) ── */
    function secKey() { return "cap.sec." + ((A && A.key) || "app"); }
    function secRead() {
      try { var j = JSON.parse(ls(secKey(), "{}")); return (j && typeof j === "object") ? j : {}; } catch (e) { return {}; }
    }
    function secWrite(o) { try { sv(secKey(), JSON.stringify(o)); } catch (e) {} }
    function num(v) { var n = parseInt(v, 10); return isFinite(n) && n > 0 ? n : 0; }
    function failsNow() { return num(secRead().f); }
    function lockUntil() { return num(secRead().u); }
    function lockLeft() { return Math.max(0, lockUntil() - nowMs()); }
    function pushLog(o, kind, note) {
      var log = Array.isArray(o.log) ? o.log : [];
      log.unshift({ t: new Date().toISOString(), k: kind, f: num(o.f), n: String(note || "").slice(0, 40) });
      o.log = log.slice(0, 12);
    }
    function logOnly(kind, note) { var o = secRead(); pushLog(o, kind, note); secWrite(o); }
    function onFail() {
      var o = secRead(), f = num(o.f) + 1;
      o.f = f;
      var ms = 0;
      if (f >= MAXFAIL) {
        var r = num(o.r) + 1;
        ms = Math.min(MAXLOCKMS, LOCKMS * Math.pow(2, r - 1));
        o.r = r; o.u = nowMs() + ms; o.f = 0;
        logOnly0(o, "lock", Math.round(ms / 60000) + "분 잠금");
      } else {
        logOnly0(o, "fail", "실패 " + f + "회");
      }
      secWrite(o);
      return ms;
    }
    function logOnly0(o, kind, note) { pushLog(o, kind, note); }
    function onOk() {
      var o = secRead();
      o.f = 0; o.u = 0;
      pushLog(o, "ok", "인증 성공");
      secWrite(o);
    }
    function recentLog(n) {
      var list = secRead().log;
      if (!Array.isArray(list)) return [];
      return list.slice(0, n || 3).map(function (e) {
        var d = new Date(String(e.t || ""));
        var when = isNaN(d.getTime()) ? "" : (pad2(d.getMonth() + 1) + "/" + pad2(d.getDate()) + " " + hhmm(d));
        return { when: when, k: String(e.k || ""), f: num(e.f), n: String(e.n || "") };
      });
    }
    function logLine(list) {
      if (!list.length) return "침입 시도 기록 없음";
      return list.map(function (e) {
        var tag = e.k === "lock" ? "🔒 잠금" : (e.k === "ok" ? "✅ 인증" : (e.k === "idle" ? "⏱ 자동잠금" : (e.k === "tamper" ? "⚠️ 변조시도" : "❌ 실패")));
        return e.when + " " + tag + (e.n ? " · " + e.n : "");
      }).join("\n");
    }

    /* ── 세션: 메모리에만 있는 서명 토큰. 저장소에 두지 않으므로 위조·복원이 불가능하다 ── */
    function sigOf(tok, exp) { return sha256(SESS.nonce + "|" + tok + "|" + ((A && A.key) || "") + "|" + exp); }
    function sessionStart() {
      SESS.nonce = randHex(12);
      SESS.tok = randHex(24);
      SESS.exp = nowMs() + IDLEMS;
      SESS.sig = sigOf(SESS.tok, SESS.exp);
      SESS.at = nowMs();
    }
    function sessionOk() {
      return !!(SESS.tok && SESS.sig && nowMs() < SESS.exp && SESS.sig === sigOf(SESS.tok, SESS.exp));
    }
    function sessionTouch() {
      if (!sessionOk()) return false;
      SESS.exp = nowMs() + IDLEMS;
      SESS.sig = sigOf(SESS.tok, SESS.exp);
      SESS.at = nowMs();
      return true;
    }
    function sessionEnd() {
      SESS.tok = null; SESS.sig = ""; SESS.exp = 0;
      /* PIN 은 메모리에만 두었다가 세션이 끝나면 즉시 지운다(저장소에 남기지 않음) */
      SESS.pin = "";
      try { if (typeof DESK !== "undefined" && DESK && DESK.conceal) DESK.conceal(); } catch (e) {}
    }

    function purge(reason) {
      sessionEnd();
      /* 모의투자 패널을 콘솔 안에 옮겨 두었으면 먼저 분석실로 돌려놓은 뒤 콘솔을 제거한다 (2026-12-24) */
      try { homePtPanel(); } catch (e0) {}
      try { if (view && view.parentNode) view.parentNode.removeChild(view); } catch (e) {}
      view = null;
      try { document.body.classList.remove("ccs-adm-lock"); } catch (e) {}
      try {
        var gs = document.getElementById("ccsGenScreen");
        if (gs) gs.classList.remove("adm-open");
      } catch (e) {}
      if (reason) lastReason = reason;
    }
    /* 패널 동작마다 호출 — 메모리 토큰·서명·만료를 다시 확인한다 */
    function guard() {
      if (sessionOk()) { sessionTouch(); return true; }
      purge();
      logOnly("tamper", "세션 없이 관리자 패널 조작 시도");
      showGate("세션이 만료되었습니다. 다시 인증하세요.");
      return false;
    }

    /* ── 진입: 로고/타이틀 5회 연속 탭 · ?adm=1 (일반 화면에는 아무 표시도 없다) ── */
    function entry(why) {
      if (sessionOk()) openConsole();
      else showGate(why || "");
    }
    function bindEntry() {
      var sels = (A.targets || []).filter(Boolean);
      if (!sels.length) return;
      var sel = sels.join(",");
      var n = 0, last = 0;
      document.addEventListener("click", function (e) {
        var t = e.target;
        var hit = null;
        try { hit = t && t.closest ? t.closest(sel) : null; } catch (err) { hit = null; }
        if (!hit) { n = 0; return; }
        var ts = nowMs();
        if (ts - last > 2500) n = 0;
        last = ts; n++;
        if (n >= 5) { n = 0; entry(""); }
      }, true);
      try {
        var q = String(location.search || "") + String(location.hash || "");
        if (/[?&#]adm=1(?:&|$)/.test(q)) {
          setTimeout(function () { entry(""); }, 350);
        }
      } catch (e) {}
    }

    var CMDS = {
      jjalpun: ["이 앱 지금 상태를 점검하고 개선점 3가지", "짤푼 새 공지문 3줄 작성", "이번 주 기부 참여 콘텐츠 3개 기획", "신규 기능 1개 제안과 화면 구성"],
      gachi: ["이 앱 지금 상태를 점검하고 개선점 3가지", "GACHI ON 새 공지문 3줄 작성", "봉사 참여 유도 콘텐츠 3개 기획", "신규 기능 1개 제안과 화면 구성"],
      seoro: ["이 앱 지금 상태를 점검하고 개선점 3가지", "SEOROMARKET 새 공지문 3줄 작성", "이번 주 상품 기획전 3개 기획", "신규 기능 1개 제안과 화면 구성"],
      thenus: ["이 앱 지금 상태를 점검하고 개선점 3가지", "그때우리 새 공지문 3줄 작성", "동창회 시즌 콘텐츠 3개 기획", "신규 기능 1개 제안과 화면 구성"],
      sunhaeng: ["이 앱 지금 상태를 점검하고 개선점 3가지", "선행 새 공지문 3줄 작성", "다섯 사업부 홍보 콘텐츠 3개 기획", "신규 기능 1개 제안과 화면 구성"],
      worthweave: ["이 앱 지금 상태를 점검하고 개선점 3가지", "워스위브 새 공지문 3줄 작성", "일자리 매칭 콘텐츠 3개 기획", "신규 기능 1개 제안과 화면 구성"],
      donjul: ["이 앱 지금 상태를 점검하고 개선점 3가지", "돈줄스캐너 새 공지문 3줄 작성(투자권유 표현 없이)", "이번 주 화면 안내 콘텐츠 3개 기획", "신규 기능 1개 제안과 화면 구성"]
    };

    function buildCtl(sec) {
      var cmds = CMDS[A.key] || CMDS.jjalpun;
      sec.innerHTML =
        statusHTML() +
        '<div class="ccs-admh">캡틴 AI 실시간 명령</div>' +
        '<div class="ccs-admchips">' + cmds.map(function (c, i) {
          return '<button type="button" data-cmd="' + i + '">' + esc(c) + "</button>";
        }).join("") + "</div>" +
        '<div class="ccs-admrow"><input id="capAdmCmd" type="text" placeholder="이 앱에 시킬 일을 적으세요" maxlength="400">' +
        '<button type="button" class="p" id="capAdmRun">실행</button></div>' +
        '<div class="ccs-admout" id="capAdmOut2"></div>' +
        '<div class="ccs-admacts" id="capAdmActs"></div>';

      var inp = $("#capAdmCmd", sec), out = $("#capAdmOut2", sec), acts = $("#capAdmActs", sec);
      function run(q) {
        if (!G) { out.textContent = "AI 모듈을 불러오지 못했습니다."; return; }
        out.innerHTML = '<span class="mut">캡틴 AI가 처리하는 중…</span>';
        acts.innerHTML = "";
        G.ai(q, function (txt, why, who) {
          if (!txt) {
            out.innerHTML = '<span class="bad">답을 받지 못했습니다 · ' + esc(String(why || "").slice(0, 90)) +
              '</span><div class="mut">② 업데이트 → ③ 키 에서 무료 키를 넣으면 바로 됩니다.</div>';
            return;
          }
          out.textContent = txt;
          out.setAttribute("data-txt", txt);
          acts.innerHTML =
            '<button type="button" id="capAdmNotice">공지로 바로 반영</button>' +
            '<button type="button" id="capAdmCopy">복사</button>' +
            '<a class="p" id="capAdmHand" href="prompt:' + esc(A.app) + " 관리자 모드 지시: " + esc(q) +
            ' — 앱 상태를 확인하고 결과를 반영해 주세요.">캡틴에게 넘기기</a>' +
            '<span class="mut" style="margin-left:auto">' + esc(who || "") + "</span>";
          $("#capAdmNotice", acts).addEventListener("click", function () {
            var t = String(out.getAttribute("data-txt") || "").split("\n")[0].slice(0, 120);
            if (G) { G.cfgSave({ notice: G.scrub ? G.scrub(t) : t }); }
            flash(acts, "공지 배너에 반영했습니다. (이 기기)");
          });
          $("#capAdmCopy", acts).addEventListener("click", function () {
            showCopy(acts, out.getAttribute("data-txt") || "", "결과를 복사했습니다.");
          });
        });
      }
      $$("[data-cmd]", sec).forEach(function (b) {
        b.addEventListener("click", function () { inp.value = cmds[+b.getAttribute("data-cmd")]; run(inp.value); });
      });
      $("#capAdmRun", sec).addEventListener("click", function () { run(inp.value.trim()); });
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); run(inp.value.trim()); } });
    }

    function flash(box, msg) {
      var n = el("div", "ccs-admflash", esc(msg));
      box.parentNode.insertBefore(n, box.nextSibling);
      setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 2200);
    }
    /* 복사 — 되는지 여부를 돌려준다(미니앱 화면은 클립보드가 막혀 있다) */
    function copy(text) {
      return new Promise(function (res) {
        try {
          if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(function () { res(true); }, function () { res(exec(text)); });
            return;
          }
        } catch (e) {}
        res(exec(text));
      });
    }
    function exec(text) {
      var ok = false;
      try {
        var ta = el("textarea", "");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (e) { ok = false; }
      return ok;
    }
    /* 복사가 막힌 화면 — 고른 채로 길게 눌러 복사할 수 있게 보여 준다 */
    function showCopy(box, text, msg) {
      copy(text).then(function (ok) {
        if (ok) { flash(box, msg); return; }
        var wrap = el("div", "ccs-admcopy");
        wrap.innerHTML = '<div class="mut">' + esc(msg) + " · 이 화면은 자동 복사가 막혀 있어요. 아래 글을 길게 눌러 복사하세요.</div>";
        var ta = el("textarea", "ccs-admta");
        ta.value = text;
        ta.readOnly = true;
        wrap.appendChild(ta);
        box.parentNode.insertBefore(wrap, box.nextSibling);
        try { ta.focus(); ta.select(); } catch (e) {}
      });
    }

/* ── ② 업데이트 ── */
    function buildUpd(sec) {
      var c = G ? G.cfg() : {};
      sec.innerHTML =
        '<div class="ccs-admh">동적 설정 · 이 기기 즉시 반영</div>' +
        '<label class="ccs-adml">공지 배너</label>' +
        '<input id="capAdmNoticeIn" type="text" maxlength="120" placeholder="예: 이번 주 새 기능을 열었어요" value="' + esc(c.notice || "") + '">' +
        '<div class="ccs-admrow2"><label class="ccs-adml">강조색</label>' +
        '<input id="capAdmAccent" type="color" value="' + esc(c.accent || "#123A2E") + '">' +
        '<input id="capAdmAccentHex" type="text" maxlength="7" value="' + esc(c.accent || "") + '" placeholder="#123A2E"></div>' +
        '<label class="ccs-adml">일반 AI 첫 화면 인사</label>' +
        '<input id="capAdmHello" type="text" maxlength="60" placeholder="무엇이든 물어보세요" value="' + esc(c.hello || "") + '">' +
        '<label class="ccs-admck"><input id="capAdmHideGen" type="checkbox"' + (c.hideGen ? " checked" : "") + '> 일반 유저에게 ✨ 일반 AI 탭 숨기기</label>' +
        '<div class="ccs-admacts"><button type="button" class="p" id="capAdmCfgSave">즉시 반영</button>' +
        '<button type="button" id="capAdmCfgReset">초기화</button></div>' +

        '<div class="ccs-admh">실시간 앱 업데이트 · 패치안 → GitHub</div>' +
        '<div class="ccs-admnote">캡틴 AI가 이 사이트의 실제 파일을 읽고 고칠 곳(찾을 문자열 → 바꿀 문자열)을 만듭니다. 자바스크립트는 문법 검사를 통과해야만 반영됩니다. 원본은 이 기기에 백업됩니다.</div>' +
        '<div class="ccs-admrow2"><select id="capAdmFile" style="flex:1;margin:0">' + (A.files || ["index.html"]).map(function (f) {
          return "<option>" + esc(f) + "</option>";
        }).join("") + '</select><select id="capAdmZone" style="flex:1;margin:0">' +
        '<option value="">고칠 곳: 알아서</option><option value="head">앱 머리(헤더)</option>' +
        '<option value="modes">모드 전환 바</option><option value="gen">일반 AI 화면</option>' +
        '<option value="style">스타일(&lt;/style&gt; 근처)</option><option value="script">스크립트 끝</option>' +
        '<option value="end">파일 끝</option></select></div>' +
        '<textarea id="capAdmReq" class="ccs-admta" maxlength="600" placeholder="바꿀 내용을 적으세요. 예: 상단에 신규 기능 안내 배너를 넣어 줘"></textarea>' +
        '<div class="ccs-admacts"><button type="button" class="p" id="capAdmPlan">① 패치안 만들기</button>' +
        '<button type="button" id="capAdmApply" disabled>② GitHub에 반영</button>' +
        '<button type="button" id="capAdmPickle">🤖 피클에게 코드 반영</button></div>' +
        '<div class="ccs-admout" id="capAdmUpOut"></div>' +
        '<details class="ccs-admdet"><summary>GitHub 토큰 · 저장소</summary>' +
        '<div class="ccs-admnote">저장소 <b>' + esc(A.repo) + "</b> · 브랜치 " + esc(A.branch || "main") +
        "<br>PAT는 이 기기에만 저장되고 커밋에 쓰인 뒤 사이트로 나가지 않습니다. 권한은 Contents: Read and write 만 주세요.</div>" +
        '<input id="capAdmPat" type="password" autocomplete="off" placeholder="github_pat_… / ghp_…" value="' + esc(ls(PATK, "")) + '">' +
        "</details>";

      var out = $("#capAdmUpOut", sec);

      $("#capAdmCfgSave", sec).addEventListener("click", function () {
        if (!G) return;
        var hex = String($("#capAdmAccentHex", sec).value || "").trim();
        var col = $("#capAdmAccent", sec).value;
        G.cfgSave({
          notice: G.scrub ? G.scrub($("#capAdmNoticeIn", sec).value.trim()) : $("#capAdmNoticeIn", sec).value.trim(),
          accent: /^#[0-9a-fA-F]{3,8}$/.test(hex) ? hex : (/^#[0-9a-fA-F]{3,8}$/.test(col) ? col : ""),
          hello: $("#capAdmHello", sec).value.trim(),
          hideGen: $("#capAdmHideGen", sec).checked ? 1 : ""
        });
        flash(sec, "이 기기에 바로 반영했습니다. (새로고침해도 유지)");
      });
      $("#capAdmCfgReset", sec).addEventListener("click", function () {
        if (!G) return;
        G.clearCfg();
        $("#capAdmNoticeIn", sec).value = "";
        $("#capAdmHello", sec).value = "";
        $("#capAdmHideGen", sec).checked = false;
        flash(sec, "동적 설정을 초기화했습니다.");
      });

      var PLAN = { ok: false, file: "", original: "", updated: "", summary: "", edits: 0, req: "" };
      var applyBtn = $("#capAdmApply", sec);

      $("#capAdmPlan", sec).addEventListener("click", function () {
        var file = $("#capAdmFile", sec).value;
        var req = $("#capAdmReq", sec).value.trim();
        if (!req) { out.textContent = "바꿀 내용을 먼저 적어 주세요."; return; }
        if (!G) { out.textContent = "AI 모듈을 불러오지 못했습니다."; return; }
        out.innerHTML = '<span class="mut">' + esc(file) + " 파일을 읽고 패치안을 만드는 중…</span>";
        applyBtn.disabled = true;
        fetch(file + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
          if (!r.ok) throw new Error("파일을 읽지 못했습니다(HTTP " + r.status + ")");
          return r.text();
        }).then(function (text) {
          PLAN.file = file; PLAN.original = text; PLAN.req = req;
          /* 큰 파일은 프롬프트에 다 넣을 수 없다.
             · 무료 키가 있으면 앞·뒤 70,000자까지
             · 무키(무료 엔진, 16,000자 제한)면 고른 구간 주변만 발췌해 보낸다 */
          var k0 = G.keys(), hasKey = !!(k0.gemini || k0.groq || k0.or);
          var zone = (($("#capAdmZone", sec) || {}).value) || "";
          var ZL = { head: 'class="ccs-head"', modes: 'class="ccs-modes"', gen: "ccsGenView", style: "<\/style>", script: "<\/script>",
                     end: "</body>" };
          var show = text, note = "";
          if (zone && ZL[zone]) {
            var at = text.indexOf(ZL[zone]);
            if (at < 0) at = text.length; /* 그 표시가 없으면 끝부분을 본다 */
            var s0 = Math.max(0, at - 3600), e0 = Math.min(text.length, at + 3600);
            show = text.slice(s0, e0);
            note = " (전체 " + text.length + "자 중 " + s0 + "~" + e0 + "자 발췌 — find 는 이 발췌 안의 문자열을 그대로 쓰세요)";
          } else if (!hasKey && text.length > 12000) {
            show = text.slice(0, 12000);
            note = " (전체 " + text.length + "자 중 앞 12,000자만 표시 — find 는 이 안의 문자열을 쓰세요)";
          } else if (hasKey && text.length > 70000) {
            show = text.slice(0, 46000) + "\n\n…[중간 " + (text.length - 66000) + "자 생략]…\n\n" + text.slice(-20000);
            note = " (전체 " + text.length + "자 중 일부만 표시)";
          }
          var user = "[대상 파일] " + file + note +
            "\n\n[현재 파일 내용 — ``` 사이는 파일 그대로]\n```\n" + show +
            "\n```\n\n[내 요청]\n" + req + "\n\n[JSON으로만 답해]";
          G.aiRaw(SYSP, user, function (res, why) {
            if (!res) { out.innerHTML = '<span class="bad">패치안을 만들지 못했습니다 · ' + esc(String(why || "").slice(0, 100)) + "</span>"; return; }
            var j;
            try { j = parseJson(res); } catch (e) {
              out.innerHTML = '<span class="bad">AI 답을 JSON으로 읽지 못했습니다. 요청을 더 구체적으로 적고 다시 시도하세요.</span>';
              return;
            }
            var edits = Array.isArray(j.edits) ? j.edits : [], out2 = text, bad = 0, html = "";
            edits.forEach(function (e, i) {
              var find = String(e.find == null ? "" : e.find), rep = String(e.replace == null ? "" : e.replace);
              var hit = locate(out2, find), ok = !!hit && find.length >= 8;
              if (ok) out2 = out2.slice(0, hit.i) + rep + out2.slice(hit.i + hit.len); else bad++;
              html += '<div class="ccs-admedit ' + (ok ? "ok" : "bad") + '"><b>' + (ok ? "✓" : "✕") + " 수정 " + (i + 1) +
                "</b> " + esc(e.why || "") + '<pre>- ' + esc(find.slice(0, 220)) + "\n+ " + esc(rep.slice(0, 220)) + "</pre></div>";
            });
            var syn = syntaxOk(file, out2);
            PLAN.edits = edits.length;
            PLAN.updated = out2;
            PLAN.summary = String(j.summary || req).slice(0, 160);
            PLAN.ok = edits.length > 0 && bad === 0 && syn.ok && out2 !== text;
            out.innerHTML = '<b>' + esc(PLAN.summary) + "</b>" + html +
              '<div class="' + (syn.ok ? "ok" : "bad") + '">' + (syn.ok ? "✓ " : "✕ ") + esc(syn.msg) + "</div>" +
              (PLAN.ok ? '<div class="mut">마음에 들면 ② GitHub에 반영을 누르세요. 1~2분 뒤 사이트에 적용됩니다.</div>'
                : '<div class="mut">반영할 수 없는 패치입니다. 요청을 더 구체적으로 적고 다시 만드세요.</div>');
            applyBtn.disabled = !PLAN.ok;
          });
        }).catch(function (e) {
          out.innerHTML = '<span class="bad">' + esc(String(e && e.message || e)) + "</span>";
        });
      });

      applyBtn.addEventListener("click", function () {
        if (!PLAN.ok) return;
        var token = String($("#capAdmPat", sec).value || "").trim();
        if (!token) {
          var det = sec.querySelector(".ccs-admdet");
          if (det) det.open = true;
          var pin = $("#capAdmPat", sec);
          if (pin) { try { pin.focus(); pin.scrollIntoView({ block: "center" }); } catch (e) {} }
          out.innerHTML += '<div class="bad">GitHub 토큰을 먼저 넣어 주세요 — 아래 [GitHub 토큰 · 저장소]를 펼쳐 입력하세요.</div>';
          return;
        }
        sv(PATK, token);
        applyBtn.disabled = true;
        var url = "https://api.github.com/repos/" + A.repo + "/contents/" + PLAN.file;
        var headers = { Authorization: "token " + token, Accept: "application/vnd.github+json", "Content-Type": "application/json" };
        fetch(url + "?ref=" + (A.branch || "main"), { headers: headers })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.message || ("HTTP " + r.status)); return j; }); })
          .then(function (j) {
            return fetch(url, {
              method: "PUT", headers: headers,
              body: JSON.stringify({
                message: "admin-update(" + PLAN.file + "): " + PLAN.summary.slice(0, 60),
                content: b64(PLAN.updated), sha: j.sha, branch: A.branch || "main"
              })
            });
          })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.message || ("HTTP " + r.status)); return j; }); })
          .then(function (j) {
            backup(PLAN.file, PLAN.original);
            var c = (j.commit && j.commit.sha || "").slice(0, 7);
            out.innerHTML = '<div class="ok"><b>반영 완료</b> — ' + esc(PLAN.file) + " · 커밋 " + esc(c) +
              "<br>GitHub Pages가 1~2분 안에 새 화면을 올립니다.</div>";
            PLAN.ok = false;
            setTimeout(function () { location.reload(); }, 1800);
          })
          .catch(function (e) {
            out.innerHTML += '<div class="bad">반영하지 못했습니다 · ' + esc(String(e && e.message || e)) + "</div>";
            applyBtn.disabled = false;
          });
      });

      $("#capAdmPickle", sec).addEventListener("click", function () {
        var file = $("#capAdmFile", sec).value, req = $("#capAdmReq", sec).value.trim();
        if (!req) { out.textContent = "바꿀 내용을 먼저 적어 주세요."; return; }
        var lines = [
          A.app + "(" + A.repo + ") 앱을 업데이트해줘.",
          "· 대상 파일: " + file,
          "· 요청: " + req
        ];
        if (PLAN.summary && PLAN.file === file) lines.push("· 내가 앱 관리자 화면에서 만든 패치안 요약: " + PLAN.summary + " (수정 " + PLAN.edits + "곳)");
        lines.push("· 반영 후 390×844에서 콘솔 오류 0건·가로 넘침 0건을 확인하고 GitHub Pages에 푸시해줘.");
        lines.push("· API 키 평문은 절대 커밋하지 마.");
        showCopy(out, lines.join("\n"), "피클에게 넘길 요청을 복사했습니다. 채팅에 붙여넣으세요.");
      });
    }

    function parseJson(text) {
      var t = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
      var a = t.indexOf("{"), b = t.lastIndexOf("}");
      if (a < 0 || b <= a) throw new Error("JSON 없음");
      return JSON.parse(t.slice(a, b + 1));
    }
    /* AI 가 준 find 를 원문에서 찾는다. 정확히 한 번이면 그대로, 아니면 줄 단위로 공백을 눌러 한 번만 찾는다. */
    function locate(text, find) {
      if (!find) return null;
      if (countOf(text, find) === 1) return { i: text.indexOf(find), len: find.length };
      var lines = String(find).split("\n").map(function (l) { return l.replace(/[ \t]+/g, " ").trim(); })
        .filter(function (l) { return l.length >= 3; });
      if (!lines.length) return null;
      var pat = lines.map(function (l) {
        return l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
      }).join("[\\s\\S]{0,40}?");
      var re;
      try { re = new RegExp(pat, "g"); } catch (e) { return null; }
      var m1 = re.exec(text);
      if (!m1) return null;
      if (re.exec(text)) return null;          /* 여러 곳이면 건드리지 않는다 */
      return { i: m1.index, len: m1[0].length };
    }

    function countOf(hay, needle) {
      if (!needle) return 0;
      var n = 0, i = 0;
      while (true) { var k = hay.indexOf(needle, i); if (k < 0) break; n++; i = k + needle.length; if (n > 3) break; }
      return n;
    }
    function syntaxOk(file, text) {
      if (!/\.js$/i.test(file)) return { ok: true, msg: "문법 검사 없음(HTML/CSS)" };
      try { new Function(text); return { ok: true, msg: "자바스크립트 문법 통과" }; }
      catch (e) { return { ok: false, msg: "문법 오류: " + (e && e.message) }; }
    }
    function b64(s) {
      var bytes = new TextEncoder().encode(s), bin = "";
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    }
    function backup(file, text) {
      try {
        var k = "cap.up.backups." + A.key, list = JSON.parse(ls(k, "[]"));
        if (!Array.isArray(list)) list = [];
        list.unshift({ file: file, at: new Date().toISOString(), text: text });
        sv(k, JSON.stringify(list.slice(0, 2)));
      } catch (e) {}
    }

    var SYSP = [
      "너는 정적 웹앱(HTML+JS+CSS, 서버 없음)의 유지보수 엔지니어다. 사용자가 요청한 변경을 '현재 파일'에 정확히 적용하는 패치를 만든다.",
      "[규칙] 1. 출력은 JSON 하나만: {\"summary\":\"한 줄 요약\",\"edits\":[{\"find\":\"현재 파일에 있는 문자열 그대로\",\"replace\":\"바꿀 문자열\",\"why\":\"이유\"}]}",
      "2. find 는 현재 파일에 한 번만 나오는 충분히 긴 문자열이어야 한다(주변 줄 포함). 공백·들여쓰기를 원문 그대로 복사한다.",
      "3. 파일 전체를 다시 쓰지 않는다. 기존 기능·다른 화면을 깨뜨리지 않는다.",
      "4. 위험한 변경(외부 스크립트, eval, 실명·계좌·토큰 하드코딩, 원격 전송)은 넣지 않는다.",
      "5. 바꿀 곳이 없으면 edits 를 빈 배열로 두고 summary 에 이유를 쓴다.",
      "6. 모바일 390px에서 가로 넘침이 생기지 않게 한다."
    ].join("\n");

    /* ── ③ 키 ── */
    function buildKey(sec) {
      var k = G ? G.keys() : { gemini: "", groq: "", or: "" };
      sec.innerHTML =
        '<div class="ccs-admh">무료 AI 키 (0원 · 이 기기에만)</div>' +
        '<div class="ccs-admnote">캡틴 AI 와 같은 저장소를 씁니다: <b>mas.keys</b>(Gemini) · <b>mas.groqKey</b>(Groq) · <b>mas.orKey</b>(OpenRouter). 여기에 넣은 키는 이 앱·다른 앱·캡틴 AI 가 함께 씁니다. 키가 없으면 무키 무료 엔진(Pollinations)이 답합니다.</div>' +
        '<label class="ccs-adml">Gemini (mas.keys)</label><input id="capAdmKg" type="password" autocomplete="off" placeholder="AIza…" value="' + esc(k.gemini) + '">' +
        '<label class="ccs-adml">Groq (mas.groqKey)</label><input id="capAdmKq" type="password" autocomplete="off" placeholder="gsk_…" value="' + esc(k.groq) + '">' +
        '<label class="ccs-adml">OpenRouter (mas.orKey)</label><input id="capAdmKo" type="password" autocomplete="off" placeholder="sk-or-…" value="' + esc(k.or) + '">' +
        '<div class="ccs-admacts"><button type="button" class="p" id="capAdmKeySave">저장</button>' +
        '<button type="button" id="capAdmKeyClear">전체 삭제</button></div>' +
        '<div class="ccs-admh">무료 엔진 자동 점검</div>' +
        '<div class="ccs-admacts"><button type="button" class="p" id="capAdmPing">엔진 점검 시작</button></div>' +
        '<div class="ccs-admout" id="capAdmKeyOut"><span class="mut">점검을 시작하면 엔진마다 실제 호출해 봅니다.</span></div>';

      var out = $("#capAdmKeyOut", sec);
      $("#capAdmKeySave", sec).addEventListener("click", function () {
        sv("mas.keys", $("#capAdmKg", sec).value.trim());
        sv("mas.groqKey", $("#capAdmKq", sec).value.trim());
        sv("mas.orKey", $("#capAdmKo", sec).value.trim());
        sv("captain_gen_key", $("#capAdmKg", sec).value.trim() || $("#capAdmKq", sec).value.trim() || $("#capAdmKo", sec).value.trim());
        flash(sec, "키를 저장했습니다. 이제 다른 앱·캡틴 AI 와 함께 씁니다.");
      });
      $("#capAdmKeyClear", sec).addEventListener("click", function () {
        ["mas.keys", "mas.groqKey", "mas.orKey", "captain_gen_key"].forEach(function (x) { sv(x, ""); });
        $("#capAdmKg", sec).value = ""; $("#capAdmKq", sec).value = ""; $("#capAdmKo", sec).value = "";
        flash(sec, "키를 모두 지웠습니다.");
      });
      $("#capAdmPing", sec).addEventListener("click", function () {
        if (!G) return;
        var list = [];
        if (G.endpoint()) list.push(["server", "앱 서버"]);
        list.push(["gemini", "Gemini"], ["groq", "Groq"], ["or", "OpenRouter"], ["poll", "무키 Pollinations"]);
        out.innerHTML = "";
        var i = 0;
        (function next() {
          if (i >= list.length) { out.innerHTML += '<div class="mut">점검 끝. 실패한 엔진은 키를 확인하거나 잠시 뒤 다시 해 보세요.</div>'; return; }
          var it = list[i++], row = el("div", "ccs-admping", "<b>" + esc(it[1]) + '</b><span class="mut">점검 중…</span>');
          out.appendChild(row);
          G.ping(it[0], function (r) {
            row.innerHTML = "<b>" + esc(it[1]) + "</b>" + (r.ok
              ? '<span class="ok">정상 ' + r.ms + "ms</span>"
              : '<span class="bad">실패</span><span class="mut">' + esc(r.error || "") + "</span>");
            next();
          });
        })();
      });
    }

    /* ── ④ 🧪 모의 단타 랩 (관리자 전용 · 가상 10만 원 원장) ──
       · 인증을 통과해 이 패널이 열린 뒤에만 HTML 이 붙는다(일반 화면 DOM 노출 0건).
       · 실제 주문·계좌·결제 호출 0건 — 공개 실시간 시세로 가상 원장만 계산한다.
       · 원장 정본은 서버(DATA_DIR/paper_state.json), 이 브라우저 localStorage 에도 백업한다. */
    function buildPaper(sec) {
      var BK = "cs.paper.backup.v1";
      var PP = { tok: "", exp: 0, busy: false, auto: 0, resetTimer: 0 };
      sec.innerHTML =
        '<div class="ccs-admh pp-h">🧪 모의 단타 랩 <span class="pp-tag">10만 원 · 수수료 0.1% 반영</span></div>' +
        '<div class="ccs-admnote">실제 주문·계좌 연동·결제 0건 — 공개 실시간 시세로 가상 원장만 계산합니다. ' +
        '왕복 수수료 0.10% + 슬리피지 0.02% 를 숨기지 않고 차감한 순손익입니다.</div>' +
        '<div class="pp-stats">' +
          '<div class="pp-stat"><span>현재 가상 잔고</span><b id="ppEquity">–</b><em id="ppEquitySub">–</em></div>' +
          '<div class="pp-stat"><span>누적 순손익 (수수료 차감 후)</span><b id="ppNet">–</b><em id="ppNetSub">–</em></div>' +
          '<div class="pp-stat"><span>승률</span><b id="ppWinRate">–</b><em id="ppWinSub">–</em></div>' +
          '<div class="pp-stat"><span>총 거래 횟수</span><b id="ppTrades">–</b><em id="ppMdd">–</em></div>' +
        '</div>' +
        '<div class="ccs-admacts pp-acts">' +
          '<button type="button" class="p" id="ppTick">▶ 1회 스캔·시뮬 실행</button>' +
          '<button type="button" id="ppAuto">🔄 자동 갱신 OFF</button>' +
          '<button type="button" id="ppReset">↺ 10만 원 초기화</button>' +
        '</div>' +
        '<div class="pp-status" id="ppStatus">모의 원장을 불러오는 중…</div>' +
        '<div class="pp-rule" id="ppRule"></div>' +
        '<div class="ccs-admh">보유 중 가상 포지션</div><div id="ppPos" class="pp-pos"><div class="mut sm">불러오는 중…</div></div>' +
        '<div class="ccs-admh">최근 모의 체결 내역 <small>시간 · 종목 · 진입/청산가 · 수수료 · 순손익</small></div>' +
        '<div class="pp-tblwrap"><table class="pp-tbl"><thead><tr>' +
          '<th>시간</th><th>종목</th><th>진입 → 청산가</th><th>수수료·슬립<br><small>왕복 0.10%+0.02%</small></th><th>순손익</th>' +
        '</tr></thead><tbody id="ppTradeBody"><tr><td colspan="5" class="mut">아직 모의 체결이 없습니다. [▶ 1회 스캔·시뮬 실행]을 누르면 스캔과 가상 원장 계산을 시작합니다.</td></tr></tbody></table></div>' +
        '<div class="ccs-admh">최근 스캔 신호 상위 <small>점수 · RSI · 거래량 배수</small></div>' +
        '<div id="ppScan" class="pp-scan"><div class="mut sm">스캔 전</div></div>' +
        '<div class="pp-backup" id="ppBackup" hidden></div>' +
        '<div class="pp-note">※ 참고용 모의 시뮬레이션 결과이며 투자 권유가 아닙니다. 실제 거래·주문은 하지 않습니다.</div>';

      var q = function (id) { return $("[id='" + id + "']", sec); };

      function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
      function won(v) {
        if (v == null || isNaN(v)) return "–";
        var n = Math.round(Number(v));
        return (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("ko-KR") + "원";
      }
      function signed(v) {
        if (v == null || isNaN(v)) return "–";
        var n = Number(v);
        return (n > 0 ? "+" : n < 0 ? "-" : "") + Math.abs(Math.round(n)).toLocaleString("ko-KR") + "원";
      }
      function pctTx(v) {
        if (v == null || isNaN(v)) return "–";
        var n = Number(v);
        return (n > 0 ? "+" : "") + n.toFixed(2) + "%";
      }
      function priceTx(v, cur) {
        if (v == null || isNaN(v)) return "–";
        var n = Number(v);
        if (cur === "USD") return "$" + n.toFixed(2);
        if (n >= 1000) return Math.round(n).toLocaleString("ko-KR") + "원";
        if (n >= 100) return n.toFixed(1) + "원";
        return n.toFixed(2) + "원";
      }
      function cls(v) { var n = Number(v) || 0; return n > 0 ? "up" : n < 0 ? "down" : "flat"; }
      function kindTx(k) { return k === "coin" ? "코인" : k === "us" ? "미국" : k === "fx" ? "환율" : "한국"; }
      function hhmmss(s) { s = String(s || ""); return s.length >= 19 ? s.slice(11, 19) : (s || "–"); }
      function mmddhhmm(s) { s = String(s || ""); return s.length >= 16 ? s.slice(5, 16) : (s || "–"); }

      function token() {
        var now = Date.now() / 1000;
        if (PP.tok && PP.exp - 60 > now) return Promise.resolve(PP.tok);
        var sd = storedDeskTok();
        if (sd) { PP.tok = sd.token; PP.exp = sd.exp; return Promise.resolve(PP.tok); }
        var pin = String(SESS.pin || "");
        if (!pin) return Promise.resolve("");
        return fetch(withDev("api/desk/token"), {
          method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ pin: pin })
        }).then(function (r) { return r.json(); }).then(function (d) {
          if (d && d.ok && d.token) { PP.tok = d.token; PP.exp = Number(d.exp) || (now + 7200); return PP.tok; }
          return "";
        }).catch(function () { return ""; });
      }
      function call(path, method, body) {
        return token().then(function (t) {
          if (!t) throw new Error("관리자 인증이 만료되었습니다. 다시 인증해 주세요.");
          var h = { "Accept": "application/json", "Cache-Control": "no-store", "X-Desk-Token": t };
          if ((method || "GET") === "POST") h["Content-Type"] = "application/json";
          var ctl = new AbortController();
          var timer = setTimeout(function () { ctl.abort(); }, 60000);
          return fetch(withDev(path), {
            method: method || "GET", headers: h,
            body: (method || "GET") === "POST" ? JSON.stringify(body || {}) : undefined,
            signal: ctl.signal
          }).then(function (r) { return r.json(); }).finally(function () { clearTimeout(timer); });
        });
      }

      function note(txt, bad) {
        var el2 = q("ppStatus");
        if (!el2) return;
        if (bad) el2.innerHTML = '<span class="bad">' + esc(txt) + '</span>';
        else el2.textContent = txt;
      }

      function render(d) {
        if (!d || d.ok === false) {
          note(((d && d.error) || "모의 원장을 불러오지 못했습니다.") +
               (d && d.adminOnly ? " — 관리자 인증을 다시 해 주세요." : ""), true);
          return false;
        }
        var s = d.summary || {}, p = d.params || {};
        var eqEl = q("ppEquity");
        eqEl.textContent = won(s.equity);
        eqEl.className = cls(s.netPnl);
        q("ppEquitySub").textContent = "현금 " + won(s.cash) + " · 보유 " + (s.positionsCount || 0) + "/" + (p.maxPositions || 3);
        var netEl = q("ppNet");
        netEl.textContent = signed(s.netPnl) + " (" + pctTx(s.netPnlPct) + ")";
        netEl.className = cls(s.netPnl);
        q("ppNetSub").textContent = "실현 " + signed(s.realizedPnl) + " · 평가 " + signed(s.unrealizedPnl) + " · 비용 " + won(s.costTotal);
        q("ppWinRate").textContent = (s.winRate == null ? "–" : Number(s.winRate).toFixed(1) + "%");
        q("ppWinSub").textContent = "승 " + (s.wins || 0) + " · 패 " + (s.losses || 0);
        q("ppTrades").textContent = (s.tradesCount || 0) + "회";
        q("ppMdd").textContent = "최대 낙폭(MDD) " + (s.mddPct == null ? "–" : Number(s.mddPct).toFixed(2) + "%");

        var stTxt = "기준 " + hhmmss(d.asOf) + " · 스캔 " + (s.tickCount || 0) + "틱 · 수수료 " + won(s.feesTotal) + " + 슬립 " + won(s.slipTotal);
        if (s.halted) stTxt += " · ⛔ " + (s.haltReason || "당일 자동 중단") + " (다음 날 자동 해제)";
        else stTxt += " · 당일 " + pctTx(s.dayPnlPct) + " (한도 -" + (p.dailyLossLimitPct || 3) + "% · 진입 " + (s.dayEntries || 0) + "/" + (p.maxDailyEntries || 6) + ")";
        note(stTxt, false);

        q("ppRule").textContent = "규칙 · " + (p.rule || "") +
          " | 1회 비중 " + (p.positionPct || 20) + "% · 방어선 -" + (p.stopPct || 1.5) + "% · 청산선 +" + (p.takePct || 1.5) +
          "% · 트레일링 +" + (p.trailArmPct || 1.2) + "% 후 고점 -" + (p.trailGapPct || 0.5) + "% · RSI " + (p.rsiExit || 55) +
          " 회복 청산 · 보유 " + (p.maxHoldMinutes || 240) + "분 초과 청산";

        var pos = d.positions || [];
        if (!pos.length) q("ppPos").innerHTML = '<div class="mut sm">보유 중인 가상 포지션이 없습니다.</div>';
        else q("ppPos").innerHTML = pos.map(function (it) {
          return '<div class="pp-posrow">' +
            '<div class="pp-posl"><b>' + esc(it.name) + '</b><span class="pp-kind">' + kindTx(it.kind) + '</span>' +
            '<small>진입 ' + priceTx(it.entryPx, it.currency) + ' · ' + hhmmss(it.entryAt) + ' · 점수 ' + (it.score != null ? Number(it.score).toFixed(0) : "–") + '</small></div>' +
            '<div class="pp-posr"><b class="' + cls(it.unrealPct) + '">' + pctTx(it.unrealPct) + '</b>' +
            '<small>' + signed(it.unrealKrw) + ' · 평가 ' + won(it.valueKrw) + '</small></div></div>';
        }).join("");

        var tr = d.trades || [];
        if (!tr.length) {
          q("ppTradeBody").innerHTML = '<tr><td colspan="5" class="mut">아직 모의 체결이 없습니다. [▶ 1회 스캔·시뮬 실행]을 누르면 스캔과 가상 원장 계산을 시작합니다.</td></tr>';
        } else {
          q("ppTradeBody").innerHTML = tr.map(function (t) {
            var cost = (Number(t.feeKrw) || 0) + (Number(t.slipKrw) || 0);
            return '<tr>' +
              '<td>' + esc(mmddhhmm(t.at)) + '<small>' + Math.max(0, Math.round((t.holdSec || 0) / 60)) + '분 보유</small></td>' +
              '<td><b>' + esc(t.name) + '</b><small>' + kindTx(t.kind) + ' · ' + esc(t.reason || "") + '</small></td>' +
              '<td>' + priceTx(t.entryPx, t.currency) + '<small>→ ' + priceTx(t.exitPx, t.currency) + '</small></td>' +
              '<td>' + won(cost) + '<small>수수료 ' + won(t.feeKrw) + '<br>슬립 ' + won(t.slipKrw) + '</small></td>' +
              '<td class="' + cls(t.netPnl) + '"><b>' + signed(t.netPnl) + '</b><small>' + pctTx(t.netPct) + '</small></td>' +
              '</tr>';
          }).join("");
        }

        var sc = (d.lastScan && d.lastScan.candidates) || [];
        if (!sc.length) {
          q("ppScan").innerHTML = '<div class="mut sm">아직 스캔 기록이 없습니다. [▶ 1회 스캔·시뮬 실행]을 누르세요.</div>';
        } else {
          var ls = d.lastScan || {};
          var sk = ls.skip || {};
          var skTxt = Object.keys(sk).filter(function (k) { return sk[k] > 0; })
            .map(function (k) { return k + " " + sk[k]; }).join(" · ");
          var head = '<div class="mut sm">' + esc(hhmmss(ls.at)) + ' 기준 · ' + (ls.count || 0) + '종목 스캔 · 진입 조건 충족 ' +
            (ls.passed || 0) + ' · 거래 가능 ' + (ls.tradable || 0) + (skTxt ? ' · 건너뜀: ' + esc(skTxt) : '') + '</div>';
          q("ppScan").innerHTML = head + sc.map(function (c, i) {
            return '<div class="pp-scn"><span class="pp-rk">' + (i + 1) + '</span>' +
              '<b>' + esc(c.name) + '</b>' +
              '<span class="sc' + (c.pass ? " on" : "") + '">' + (c.score != null ? Number(c.score).toFixed(0) + '점' : '–') + '</span>' +
              '<small>' + esc((c.signal || []).join(" · ") || (c.reasons || []).join(" · ") || "–") +
              (c.pass ? ' → ' + (c.tradable ? '진입 가능' : '장 마감(대기)') : '') +
              (((c.signal || []).join(" ").indexOf("RSI") >= 0) ? '' : ' · RSI ' + (c.rsi == null ? '–' : c.rsi)) +
              (c.vratio == null ? '' : ' · 거래량 ' + c.vratio + '배') + '</small></div>';
          }).join("");
        }

        PP.tickN = Number(s.tickCount) || 0;
        /* 서버 원장이 브라우저 백업보다 최신일 때만 백업을 덮어쓴다.
           Render 임시 디스크가 초기화돼 tickCount 가 0 으로 돌아오면 백업을 지키고 복원 버튼을 띄운다. */
        try {
          if (d.state) {
            var b0 = readBackup();
            var prevN = b0 ? (Number(b0.state.tickCount) || 0) : -1;
            if (!b0 || (Number(d.state.tickCount) || 0) >= prevN) {
              localStorage.setItem(BK, JSON.stringify({ t: Date.now(), state: d.state }));
            }
          }
        } catch (e) {}
        showBackup();
        return true;
      }

      function readBackup() {
        try { var j = JSON.parse(localStorage.getItem(BK) || "null"); return (j && j.state && j.state.v === 1) ? j : null; } catch (e) { return null; }
      }
      function showBackup() {
        var box = q("ppBackup"); if (!box) return;
        var b = readBackup();
        if (!b) { box.hidden = true; return; }
        var d0 = new Date(b.t || Date.now());
        var when = ("0" + (d0.getMonth() + 1)).slice(-2) + "/" + ("0" + d0.getDate()).slice(-2) + " " +
                   ("0" + d0.getHours()).slice(-2) + ":" + ("0" + d0.getMinutes()).slice(-2);
        var trades = (b.state.trades || []).length;
        var newer = (Number(b.state.tickCount) || 0) > (PP.tickN || 0);
        box.hidden = false;
        box.innerHTML = "💾 이 기기 백업: " + when + " · 가상 잔고 " + won(b.state.cash) + " · 거래 " + trades + "건" +
          (newer ? " · <b>서버 원장보다 최신</b>" : "") +
          ' <button type="button" id="ppRestore">서버로 복원</button>';
        var bt = q("ppRestore");
        if (bt) bt.addEventListener("click", function () {
          bt.disabled = true;
          call("api/admin/paper/restore", "POST", { state: b.state }).then(function (d) {
            if (render(d)) note("백업 원장을 서버로 복원했습니다.", false);
          }).catch(function (e) { note((e && e.message) || "복원하지 못했습니다.", true); })
            .finally(function () { bt.disabled = false; });
        });
      }

      function runTick() {
        if (PP.busy) return;
        PP.busy = true;
        var b = q("ppTick"); if (b) b.disabled = true;
        note("실시간 시세로 스캔·시뮬레이션 중…", false);
        call("api/admin/paper/tick", "POST", {}).then(function (d) {
          if (!render(d)) return;
          var ev = (d.tick && d.tick.events) || [];
          var ent = ev.filter(function (x) { return x.type === "entry"; });
          var ex = ev.filter(function (x) { return x.type === "exit"; });
          var msg = "스캔 " + ((d.tick && d.tick.scanned) || 0) + "종목";
          if (ent.length) msg += " · 가상 진입 " + ent.length + "건(" + ent.map(function (x) { return x.name; }).join(", ") + ")";
          if (ex.length) msg += " · 가상 청산 " + ex.length + "건(" + ex.map(function (x) { return x.name; }).join(", ") + ")";
          if (!ent.length && !ex.length) msg += " · 진입 조건 충족 종목 없음(횡보·거래량 부족 구간은 건너뜁니다)";
          note(msg + " · 기준 " + hhmmss(d.asOf), false);
        }).catch(function (e) {
          note((e && e.message) || "스캔을 실행하지 못했습니다. 잠시 후 다시 시도해 주세요.", true);
        }).finally(function () {
          PP.busy = false;
          if (b) b.disabled = false;
        });
      }

      function stopAuto() {
        if (PP.auto) { clearInterval(PP.auto); PP.auto = 0; }
        var a = q("ppAuto");
        if (a) a.textContent = "🔄 자동 갱신 OFF";
      }

      q("ppTick").addEventListener("click", runTick);
      q("ppAuto").addEventListener("click", function () {
        if (PP.auto) { stopAuto(); note("자동 갱신을 껐습니다.", false); return; }
        PP.auto = setInterval(function () {
          if (!sessionOk()) { stopAuto(); return; }
          if (document.hidden || PP.busy) return;
          runTick();
        }, 30000);
        var a = q("ppAuto"); if (a) a.textContent = "🔄 자동 갱신 ON (30초)";
        note("자동 갱신을 켰습니다. 30초마다 1틱(스캔·가상 원장 계산)을 실행합니다.", false);
        runTick();
      });
      q("ppReset").addEventListener("click", function () {
        var b = q("ppReset");
        if (!PP.resetTimer) {
          b.textContent = "↺ 한 번 더 누르면 초기화";
          PP.resetTimer = setTimeout(function () { PP.resetTimer = 0; if (b) b.textContent = "↺ 10만 원 초기화"; }, 4000);
          return;
        }
        clearTimeout(PP.resetTimer); PP.resetTimer = 0;
        b.textContent = "↺ 10만 원 초기화";
        b.disabled = true;
        try { localStorage.removeItem(BK); } catch (e) {}
        call("api/admin/paper/reset", "POST", {}).then(function (d) {
          try { localStorage.removeItem(BK); } catch (e) {}
          if (render(d)) note("가상 잔고를 10만 원으로 초기화했습니다. 체결 내역·승률·MDD 도 0에서 다시 시작합니다.", false);
        }).catch(function (e) { note((e && e.message) || "초기화하지 못했습니다.", true); })
          .finally(function () { b.disabled = false; });
      });

      /* 첫 진입: 서버의 모의 원장 상태를 불러온다(시세 호출 없음 → 즉답) */
      call("api/admin/paper/status", "GET").then(function (d) {
        if (render(d)) showBackup();
      }).catch(function (e) {
        note((e && e.message) || "모의 원장을 불러오지 못했습니다.", true);
        showBackup();
      });
    }

    function injectCss() {
      if (document.getElementById("ccsAdmCss")) return;
      var css = [
        ".ccs-gate2{background:rgba(8,10,14,.55)}",
        ".ccs-admhost{position:fixed;inset:0;z-index:2147483290;display:none;background:var(--ccs-card,#fff);color:var(--ccs-ink,#14211B)}",
        ".ccs-admhost.on{display:block}",
        ".ccs-gatebox2{max-width:300px;border:2px solid #d9a520;box-shadow:0 20px 50px rgba(0,0,0,.42)}",
        ".ccs-gateh .ccs-sectag{margin-left:auto;margin-right:6px;font-size:9.5px;font-weight:900;letter-spacing:.04em;color:#7a5a00;background:#ffe9ad;border:1px solid #e0b73c;border-radius:999px;padding:2px 7px}",
        ".ccs-gatep{margin:0 0 9px;font-size:11.5px;color:var(--ccs-mut,#5B675F);line-height:1.5}",
        ".ccs-gatep .bad{color:#B4461F}",
        ".ccs-seclog{margin-top:9px;border-top:1px dashed var(--ccs-line,#E3DAC7);padding-top:7px;font-size:10px;line-height:1.6;color:var(--ccs-mut,#5B675F);white-space:pre-wrap;overflow-wrap:anywhere}",
        ".ccs-adminbar{display:flex;align-items:center;gap:6px;padding:8px 10px;flex:0 0 auto;background:linear-gradient(90deg,#1c1405,#3a2a08 52%,#1c1405);color:#ffd76a;border-bottom:2px solid #d9a520}",
        ".ccs-adminbar b{font-size:11.5px;font-weight:900;letter-spacing:.06em}",
        ".ccs-adminbar i{font-style:normal;font-size:9.5px;font-weight:900;letter-spacing:.05em;color:#1c1405;background:#ffd76a;border-radius:999px;padding:2px 7px}",
        ".ccs-admclock{margin-left:auto;font-family:ui-monospace,Menlo,monospace;font-size:10.5px;font-weight:700;color:#c9f7d8;background:rgba(255,255,255,.10);border-radius:999px;padding:2px 7px}",
        ".ccs-admclock.warn{color:#ffd0a0}",
        ".ccs-admclock.bad{color:#ff9c9c}",
        ".ccs-adminx{width:24px;height:24px;border:0;border-radius:50%;background:rgba(255,255,255,.14);color:#ffd76a;font-size:11px;line-height:1;cursor:pointer;margin:0;padding:0}",
        ".ccs-admv2{box-shadow:inset 0 0 0 2px #d9a520}",
        ".ccs-admv2 .ccs-admbody{background:linear-gradient(180deg,rgba(217,165,32,.07),transparent 140px)}",
        ".ccs-admv2 .ccs-admtabs{background:linear-gradient(180deg,rgba(217,165,32,.12),transparent)}",
        ".ccs-admv2 .ccs-admtabs button.on{background:linear-gradient(180deg,#8a6508,#6b4e06);color:#ffe9ad;border-color:#d9a520}",
        ".ccs-admsec2{margin-top:4px}",
        ".ccs-admlog{border:1px solid var(--ccs-line,#E3DAC7);border-radius:11px;background:var(--ccs-soft,#F7F3E9);padding:8px 10px;font-size:10.5px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ccs-mut,#5B675F);margin:0 0 8px;font-family:ui-monospace,Menlo,monospace}",
        ".ccs-gate{position:absolute;inset:0;z-index:40;display:none;align-items:center;justify-content:center;background:rgba(10,16,14,.42);padding:16px}",
        ".ccs-gate.on{display:flex}",
        ".ccs-gatebox{width:100%;max-width:290px;background:var(--ccs-card,#fff);color:var(--ccs-ink,#14211B);border:1px solid var(--ccs-line,#E3DAC7);border-radius:16px;padding:14px 14px 13px;box-shadow:0 18px 44px rgba(0,0,0,.28)}",
        ".ccs-gateh{display:flex;align-items:center;justify-content:space-between;margin:0 0 6px}",
        ".ccs-gateh b{font-size:13px;font-weight:800}",
        ".ccs-gatex{width:28px;height:28px;border:0;border-radius:50%;background:var(--ccs-soft,#F7F3E9);color:inherit;font-size:12px;cursor:pointer;margin:0;padding:0;line-height:1}",
        ".ccs-gatebox input{width:100%;border:1px solid var(--ccs-line,#E3DAC7);background:var(--ccs-soft,#F7F3E9);color:var(--ccs-ink,#14211B);border-radius:10px;padding:10px 11px;font-family:inherit;font-size:15px;letter-spacing:.28em;text-align:center;margin:0 0 9px;-webkit-appearance:none}",
        ".ccs-gatebox input:disabled{opacity:.55}",
        ".ccs-gateacts{display:flex}",
        ".ccs-gateacts .p{flex:1;border:0;border-radius:10px;background:linear-gradient(180deg,#8a6508,#6b4e06);color:#ffe9ad;font-family:inherit;font-size:12px;font-weight:800;padding:10px;cursor:pointer;margin:0}",
        ".ccs-gateacts .p:disabled{opacity:.5;cursor:default}",
        ".ccs-gatest{margin-top:8px;font-size:11px;color:#B4461F;min-height:14px;line-height:1.4}",
        ".ccs-adm{position:absolute;inset:0;z-index:38;display:none;flex-direction:column;background:var(--ccs-card,#fff);color:var(--ccs-ink,#14211B);overflow:hidden}",
        ".ccs-adm.on{display:flex}",
        ".ccs-admtabs{display:flex;gap:4px;padding:7px 9px;border-bottom:1px solid var(--ccs-line,#E3DAC7);flex:0 0 auto;background:var(--ccs-card,#fff)}",
        ".ccs-admtabs button{flex:1;height:30px;border:1px solid var(--ccs-line,#E3DAC7);background:var(--ccs-soft,#F7F3E9);color:var(--ccs-ink,#14211B);border-radius:9px;font-family:inherit;font-size:11px;font-weight:800;cursor:pointer;margin:0;padding:0}",
        ".ccs-admbody{flex:1 1 auto;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}",
        ".ccs-admsec{display:none;padding:11px 12px calc(18px + env(safe-area-inset-bottom))}",
        ".ccs-admsec.on{display:block}",
        ".ccs-admst{border:1px solid var(--ccs-line,#E3DAC7);border-radius:12px;padding:9px 10px;background:var(--ccs-soft,#F7F3E9);margin:0 0 11px}",
        ".ccs-admst div{display:flex;gap:8px;font-size:11px;line-height:1.7}",
        ".ccs-admst span{color:var(--ccs-mut,#5B675F);flex:0 0 58px}",
        ".ccs-admst b{font-weight:800;min-width:0;overflow-wrap:anywhere}",
        ".ccs-admh{font-size:11.5px;font-weight:800;margin:12px 0 7px;padding-top:10px;border-top:1px solid var(--ccs-line,#E3DAC7)}",
        ".ccs-admsec > .ccs-admh:first-child{margin-top:0;padding-top:0;border-top:0}",
        ".ccs-admnote{font-size:10.6px;line-height:1.55;color:var(--ccs-mut,#5B675F);margin:0 0 8px}",
        ".ccs-adml{display:block;font-size:10.6px;font-weight:800;color:var(--ccs-mut,#5B675F);margin:0 0 3px}",
        ".ccs-admsec input[type=text],.ccs-admsec input[type=password],.ccs-admsec select,.ccs-admsec textarea{width:100%;border:1px solid var(--ccs-line,#E3DAC7);background:var(--ccs-soft,#F7F3E9);color:var(--ccs-ink,#14211B);border-radius:10px;padding:9px 10px;font-family:inherit;font-size:12px;margin:0 0 8px;-webkit-appearance:none}",
        ".ccs-admta{min-height:66px;resize:vertical;line-height:1.5}",
        ".ccs-admrow{display:flex;gap:6px;align-items:center}",
        ".ccs-admrow input{flex:1;min-width:0;margin:0 0 8px}",
        ".ccs-admrow > button{margin:0 0 8px;padding:9px 14px;border-radius:10px;border:1px solid var(--ccs-line,#E3DAC7);background:var(--ccs-brand,#123A2E);color:var(--ccs-on,#fff);font-family:inherit;font-size:11.5px;font-weight:800;cursor:pointer;flex:0 0 auto}",
        ".ccs-admrow2{display:flex;gap:6px;align-items:center;margin:0 0 8px}",
        ".ccs-admrow2 input[type=color]{width:38px;height:34px;padding:2px;border-radius:9px;flex:0 0 auto;margin:0}",
        ".ccs-admrow2 input[type=text]{flex:1;margin:0}",
        ".ccs-admck{display:flex;align-items:center;gap:6px;font-size:11px;margin:0 0 9px;cursor:pointer}",
        ".ccs-admck input{width:16px;height:16px;margin:0}",
        ".ccs-admchips{display:flex;flex-wrap:wrap;gap:5px;margin:0 0 8px}",
        ".ccs-admchips button{border:1px solid var(--ccs-line,#E3DAC7);background:var(--ccs-soft,#F7F3E9);color:var(--ccs-ink,#14211B);border-radius:999px;padding:6px 9px;font-family:inherit;font-size:10.5px;font-weight:700;cursor:pointer;margin:0;max-width:100%;text-align:left;line-height:1.3}",
        ".ccs-admacts{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 9px;align-items:center}",
        ".ccs-admacts button,.ccs-admacts a{flex:0 0 auto;border:1px solid var(--ccs-line,#E3DAC7);background:var(--ccs-soft,#F7F3E9);color:var(--ccs-ink,#14211B);border-radius:9px;padding:8px 10px;font-family:inherit;font-size:11px;font-weight:800;cursor:pointer;margin:0;text-decoration:none;line-height:1.2}",
        ".ccs-admacts .p{background:var(--ccs-brand,#123A2E);color:var(--ccs-on,#fff);border-color:transparent}",
        ".ccs-admacts button:disabled{opacity:.45;cursor:default}",
        ".ccs-admout{border:1px solid var(--ccs-line,#E3DAC7);border-radius:11px;background:var(--ccs-soft,#F7F3E9);padding:9px 10px;font-size:11.4px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;min-height:42px}",
        ".ccs-admout .ok{color:#1B7A46;font-weight:800}",
        ".ccs-admout .bad{color:#B4461F;font-weight:800}",
        ".ccs-admout .mut{color:var(--ccs-mut,#5B675F);font-size:10.6px}",
        ".ccs-admout pre{white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,Menlo,monospace;font-size:10px;margin:4px 0 0;color:var(--ccs-mut,#5B675F)}",
        ".ccs-admedit{border-top:1px dashed var(--ccs-line,#E3DAC7);padding-top:6px;margin-top:6px;font-size:10.8px;line-height:1.5}",
        ".ccs-admedit.ok b{color:#1B7A46}",
        ".ccs-admedit.bad b{color:#B4461F}",
        ".ccs-admdet{margin:0 0 8px;border:1px solid var(--ccs-line,#E3DAC7);border-radius:10px;padding:8px 10px;background:var(--ccs-soft,#F7F3E9)}",
        ".ccs-admdet summary{font-size:11px;font-weight:800;cursor:pointer}",
        ".ccs-admdet input{margin-top:7px}",
        ".ccs-admping{display:flex;gap:7px;align-items:baseline;font-size:11px;line-height:1.7;border-bottom:1px dashed var(--ccs-line,#E3DAC7);padding-bottom:3px;margin-bottom:3px}",
        ".ccs-admping b{flex:0 0 96px;font-weight:800}",
        ".ccs-admping .ok{color:#1B7A46;font-weight:800}",
        ".ccs-admping .bad{color:#B4461F;font-weight:800}",
        ".ccs-admflash{margin:6px 0 0;font-size:11px;font-weight:800;color:#1B7A46}",
        ".ccs-admcopy{margin:8px 0 0}",
        ".ccs-admcopy .mut{font-size:10.6px;color:var(--ccs-mut,#5B675F);line-height:1.5;margin-bottom:4px}",
        ".ccs-admcopy .ccs-admta{min-height:56px}",
        "@media(prefers-reduced-motion:reduce){.ccs-adm,.ccs-gate{transition:none}}",
        ".pp-h{margin-top:0;padding-top:0;border-top:0;font-size:13px}",
        ".pp-tag{margin-left:6px;font-size:10px;font-weight:800;color:#6b4e06;background:#ffe9ad;border:1px solid #e0b73c;border-radius:999px;padding:2px 7px;white-space:nowrap}",
        ".pp-stats{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:2px 0 9px}",
        ".pp-stat{border:1px solid var(--ccs-line,#E3DAC7);border-radius:11px;background:var(--ccs-soft,#F7F3E9);padding:7px 9px;min-width:0}",
        ".pp-stat span{display:block;font-size:10px;color:var(--ccs-mut,#5B675F);line-height:1.35}",
        ".pp-stat b{display:block;font-size:15px;font-weight:900;letter-spacing:-.01em;margin:1px 0;overflow-wrap:anywhere}",
        ".pp-stat em{font-style:normal;display:block;font-size:9.6px;color:var(--ccs-mut,#5B675F);line-height:1.35;overflow-wrap:anywhere}",
        ".pp-stat b.up,.pp-posr b.up,.pp-tbl td.up b{color:#c0392b}",
        ".pp-stat b.down,.pp-posr b.down,.pp-tbl td.down b{color:#1f5fd0}",
        ".pp-tbl td.up,.pp-tbl td.down{font-weight:800}",
        ".pp-acts{margin:0 0 7px}",
        ".pp-status{border:1px solid var(--ccs-line,#E3DAC7);border-radius:10px;background:var(--ccs-soft,#F7F3E9);padding:7px 9px;font-size:10.6px;line-height:1.55;margin:0 0 6px;overflow-wrap:anywhere}",
        ".pp-status .bad{color:#B4461F;font-weight:800}",
        ".pp-rule{border-left:3px solid #d9a520;padding:5px 8px;margin:0 0 4px;font-size:10.2px;line-height:1.55;color:var(--ccs-mut,#5B675F);background:rgba(217,165,32,.06);border-radius:0 8px 8px 0;word-break:keep-all}",
        ".pp-posrow{display:flex;justify-content:space-between;gap:8px;align-items:center;border:1px solid var(--ccs-line,#E3DAC7);border-radius:10px;padding:7px 9px;margin:0 0 5px;background:var(--ccs-soft,#F7F3E9)}",
        ".pp-posl{min-width:0}",
        ".pp-posl b{font-size:11.5px}",
        ".pp-posl small,.pp-posr small{display:block;font-size:9.6px;color:var(--ccs-mut,#5B675F);line-height:1.4}",
        ".pp-kind{font-size:9px;font-weight:800;color:#6b4e06;background:#ffe9ad;border-radius:999px;padding:1px 6px;margin-left:5px}",
        ".pp-posr{text-align:right;flex:0 0 auto}",
        ".pp-posr b{font-size:12px;font-weight:900}",
        ".pp-tblwrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--ccs-line,#E3DAC7);border-radius:10px;margin:0 0 6px;background:var(--ccs-soft,#F7F3E9)}",
        ".pp-tbl{width:100%;border-collapse:collapse;font-size:9.8px;table-layout:fixed}",
        ".pp-tbl th{position:sticky;top:0;background:var(--ccs-soft,#F7F3E9);color:var(--ccs-mut,#5B675F);font-weight:800;text-align:left;padding:5px 4px;border-bottom:1px solid var(--ccs-line,#E3DAC7);font-size:9.4px}",
        ".pp-tbl th small{display:block;font-weight:700;font-size:8px;line-height:1.25;white-space:normal}",
        ".pp-tbl td{padding:5px 4px;border-bottom:1px dashed var(--ccs-line,#E3DAC7);vertical-align:top;line-height:1.35;overflow-wrap:anywhere}",
        ".pp-tbl th:nth-child(1),.pp-tbl td:nth-child(1){width:56px}",
        ".pp-tbl th:nth-child(2),.pp-tbl td:nth-child(2){width:76px}",
        ".pp-tbl th:nth-child(4),.pp-tbl td:nth-child(4){width:58px}",
        ".pp-tbl th:nth-child(5),.pp-tbl td:nth-child(5){width:62px;text-align:right}",
        ".pp-tbl tr:last-child td{border-bottom:0}",
        ".pp-tbl td small{display:block;font-size:8.6px;color:var(--ccs-mut,#5B675F);line-height:1.35}",
        ".pp-scan{border:1px solid var(--ccs-line,#E3DAC7);border-radius:10px;padding:5px 8px;margin:0 0 6px;background:var(--ccs-soft,#F7F3E9)}",
        ".pp-scn{display:flex;gap:6px;align-items:baseline;padding:4px 0;border-bottom:1px dashed var(--ccs-line,#E3DAC7);font-size:10.2px;line-height:1.4}",
        ".pp-scn:last-child{border-bottom:0}",
        ".pp-scn .pp-rk{flex:0 0 18px;color:var(--ccs-mut,#5B675F);font-weight:800;font-size:10px}",
        ".pp-scn b{flex:0 0 auto}",
        ".pp-scn .sc{flex:0 0 auto;font-weight:900}",
        ".pp-scn .sc.on{color:#1B7A46}",
        ".pp-scn small{color:var(--ccs-mut,#5B675F);flex:1;min-width:0;overflow-wrap:anywhere}",
        ".pp-backup{font-size:10px;color:var(--ccs-mut,#5B675F);margin:2px 0 6px}",
        ".pp-backup button{border:1px solid var(--ccs-line,#E3DAC7);background:var(--ccs-soft,#F7F3E9);border-radius:8px;padding:4px 8px;font-size:10px;font-weight:800;cursor:pointer;margin-left:5px}",
        ".pp-note{font-size:9.8px;line-height:1.5;color:var(--ccs-mut,#5B675F);margin:4px 0 0}"
      ].join("");
      var st = document.createElement("style");
      st.id = "ccsAdmCss"; st.textContent = css;
      (document.head || document.documentElement).appendChild(st);
    }

    /* 관리자 UI 는 앱 패널과 무관한 전체 화면 호스트에 그린다(일반 화면과 완전 분리) */
    function host() {
      var h = document.getElementById("ccsAdmHost");
      if (!h) {
        h = el("div", "ccs-admhost notranslate");
        h.id = "ccsAdmHost";
        h.setAttribute("translate", "no");
        document.body.appendChild(h);
      }
      return h;
    }
    function hostOn() {
      var h = host();
      var any = !!(h.querySelector(".ccs-gate.on") || h.querySelector(".ccs-adm.on"));
      h.classList.toggle("on", any);
    }

    /* ── 잠금 입력창 ── */
    function showGate(msg) {
      var panel = host();
      var left = lockLeft();
      var fl = failsNow();
      var log = recentLog(3);
      if (!gate || !gate.parentNode) {
        gate = el("div", "ccs-gate on ccs-gate2");
        panel.appendChild(gate);
      }
      gate.classList.add("on");
      panel.classList.add("on");
      gate.innerHTML =
        '<div class="ccs-gatebox ccs-gatebox2">' +
        '<div class="ccs-gateh"><b>🛡️ 관리자 모드</b><span class="ccs-sectag">평세 전용</span>' +
        '<button type="button" class="ccs-gatex" aria-label="닫기">✕</button></div>' +
        '<p class="ccs-gatep">' + (left > 0
          ? '<b class="bad">잠겼습니다 · <span id="capAdmLeft">' + clock(left) + '</span> 후 다시 시도</b>'
          : (msg ? '<b class="bad">' + esc(msg) + '</b>' : '관리자 암호를 입력하세요.')) + '</p>' +
        '<input id="capAdmPw" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="••••••"' +
        (left > 0 ? " disabled" : "") + '>' +
        '<div class="ccs-gateacts"><button type="button" class="p" id="capAdmGo"' + (left > 0 ? " disabled" : "") + '>' +
        (left > 0 ? "잠김" : "들어가기") + "</button></div>" +
        '<div class="ccs-gatest" id="capAdmSt">' + (left > 0 ? "" : "남은 시도 " + Math.max(0, MAXFAIL - fl) + "회") + "</div>" +
        '<div class="ccs-seclog">' + (log.length ? "최근 기록\n" + esc(logLine(log)) : "침입 시도 기록 없음") + "</div>" +
        "</div>";

      var pw = $("#capAdmPw", gate), st = $("#capAdmSt", gate);

      function tick() {
        var l = lockLeft(), box = $("#capAdmLeft", gate);
        if (l <= 0) {
          if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
          showGate("");
          return;
        }
        if (box) box.textContent = clock(l);
      }
      if (left > 0) {
        if (clockTimer) clearInterval(clockTimer);
        clockTimer = setInterval(tick, 1000);
      }

      function go() {
        if (lockLeft() > 0) { showGate(""); return; }
        var v = String(pw.value == null ? "" : pw.value).trim();
        if (!v) { st.textContent = "암호를 입력해 주세요."; return; }
        st.textContent = "확인 중…";
        verifyPw(v, function (ok) {
          if (lockLeft() > 0) { showGate(""); return; }
          if (ok) {
            onOk();
            sessionStart();
            SESS.pin = v;
            lastReason = "";
            pw.value = "";
            if (gate) gate.classList.remove("on");
            try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {}
            openConsole();
          } else {
            onFail();
            pw.value = "";
            showGate(lockLeft() > 0 ? "" : "암호가 맞지 않습니다.");
            try { var p2 = $("#capAdmPw", gate); if (p2) p2.focus(); } catch (e) {}
          }
        });
      }
      $("#capAdmGo", gate).addEventListener("click", go);
      pw.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); } });
      $(".ccs-gatex", gate).addEventListener("click", function () { gate.classList.remove("on"); hostOn(); });
      if (left <= 0) setTimeout(function () { try { pw.focus(); } catch (e) {} }, 60);
    }

    /* ── 관리자 화면 (일반 화면과 100% 구분되는 금색 ADMIN 프레임) ── */
    function startClock() {
      if (clockTimer) clearInterval(clockTimer);
      clockTimer = setInterval(function () {
        var c = document.getElementById("capAdmClock");
        if (!c) return;
        var l = SESS.exp - nowMs();
        if (l <= 0) {
          c.textContent = "잠금"; c.classList.add("bad");
          try { if (typeof DESK !== "undefined" && DESK && DESK.conceal) DESK.conceal(); } catch (e) {}
          return;
        }
        c.textContent = clock(l);
        c.classList.toggle("warn", l < 120000);
      }, 1000);
    }

    function openConsole() {
      if (!sessionOk()) { showGate("다시 인증하세요."); return; }
      sessionTouch();
      /* 관리자 잠금 해제 직후 좌측 메뉴에 '8대 에이전트 교차 분석실' 이 바로 보이게 한다 (2026-12-22) */
      try {
        if (typeof DESK !== "undefined" && DESK && DESK.reveal && !DESK.isRevealed()) DESK.reveal();
      } catch (e) {}
      if (view && view.parentNode) {
        view.classList.add("on");
        /* 분석실로 나가며 숨긴 호스트를 다시 켜야 로고 5회 탭으로 되돌아올 수 있다 */
        try { var _h = host(); if (_h) _h.classList.add("on"); } catch (e) {}
        /* 분석실로 돌려높았던 모의투자 패널을 다시 콘솔 탭으로 */
        try { takePtPanel($('[data-as="pt"]', view)); if (typeof DESK !== "undefined" && DESK && DESK.ptLoad) DESK.ptLoad(); } catch (e2) {}
        if (gate) gate.classList.remove("on");
        startClock(); return;
      }
      var panel = host();
      if (gate) gate.classList.remove("on");
      panel.classList.add("on");
      view = el("div", "ccs-adm on ccs-admv2");
      view.id = "ccsAdmView";
      view.innerHTML =
        '<div class="ccs-adminbar">' +
        '<b>🛡️ ADMIN MODE</b><i>평세 전용</i>' +
        '<span class="ccs-admclock" id="capAdmClock">' + clock(IDLEMS) + "</span>" +
        '<button type="button" class="ccs-adminx" id="capAdmOut" aria-label="관리자 로그아웃" title="로그아웃">✕</button>' +
        "</div>" +
        '<div class="ccs-admtabs" role="tablist">' +
        '<button type="button" class="on" data-at="pt" role="tab">🤖 모의투자</button>' +
        '<button type="button" data-at="ctl" role="tab">① 제어</button>' +
        '<button type="button" data-at="upd" role="tab">② 업데이트</button>' +
        '<button type="button" data-at="key" role="tab">③ 키</button>' +
        '<button type="button" data-at="paper" role="tab">④ 🧪 단타 랩</button></div>' +
        '<div class="ccs-admbody">' +
        '<section class="ccs-admsec on" data-as="pt"></section>' +
        '<section class="ccs-admsec" data-as="ctl"></section>' +
        '<section class="ccs-admsec" data-as="upd"></section>' +
        '<section class="ccs-admsec" data-as="key"></section>' +
        '<section class="ccs-admsec" data-as="paper"></section>' +
        "</div>";
      panel.appendChild(view);
      tab = "pt";

      /* 로그아웃 = 메모리 토큰 즉시 파기 */
      $("#capAdmOut", view).addEventListener("click", function () {
        logOnly("ok", "로그아웃");
        purge();
      });
      $$("[data-at]", view).forEach(function (b) {
        b.addEventListener("click", function () {
          if (!guard()) return;
          tab = b.getAttribute("data-at");
          $$("[data-at]", view).forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b ? "true" : "false"); });
          $$("[data-as]", view).forEach(function (s) { s.classList.toggle("on", s.getAttribute("data-as") === tab); });
        });
      });

      /* 모든 동작 전에 세션 재검증 — DOM/localStorage 조작으로 띄운 창은 여기서 즉시 잠긴다 */
      ["click", "keydown", "submit"].forEach(function (ev) {
        view.addEventListener(ev, function (e) {
          if (!guard()) { try { e.preventDefault(); e.stopPropagation(); } catch (err) {} }
        }, true);
      });
      view.addEventListener("input", function () { sessionTouch(); }, true);

      buildCtl($('[data-as="ctl"]', view));
      buildUpd($('[data-as="upd"]', view));
      buildKey($('[data-as="key"]', view));
      buildPaper($('[data-as="paper"]', view));
      /* 2026-12-24 — 관리자 콘솔 첫 탭을 '🤖 모의투자'로: 잠금 해제 직후 원클릭 자동 스캔·잔고·진입내역이 한눈에 */
      buildPtTab($('[data-as="pt"]', view));
      appendSecLog($('[data-as="ctl"]', view));
      appendDeskEntry($('[data-as="ctl"]', view));
      /* 관리자 전용 설치 칸 — 인증을 통과해 이 패널이 열린 뒤에만 붙는다 */
      try {
        if (window.DJS_ADMIN_INSTALL && window.DJS_ADMIN_INSTALL.attach) {
          window.DJS_ADMIN_INSTALL.attach(view, $('[data-as="ctl"]', view));
        }
      } catch (e) {}
      startClock();
    }

    /* ── 2026-12-24 · 관리자 콘솔 첫 탭 '🤖 모의투자' ────────────────────────────
       잠금 해제(PIN) 직후 모의투자 패널(#ptPanel — 원클릭 자동스캔·잔고·진입내역)을
       콘솔 첫 탭으로 옮겨 와 바로 보이게 한다. 콘솔을 닫으면(purge) 분석실(#v-desk) 맨 위로 돌려놓는다. */
    function homePtPanel() {
      var p = document.getElementById('ptPanel');
      var host = document.getElementById('v-desk');
      if (!p || !host) return;
      if (p.parentNode === host) return;
      var jump = document.getElementById('dkJump');
      if (jump && jump.parentNode === host) host.insertBefore(p, jump.nextSibling);
      else host.insertBefore(p, host.firstChild);
    }
    function takePtPanel(sec) {
      var p = document.getElementById('ptPanel');
      if (!p || !sec) return null;
      if (p.parentNode !== sec) sec.appendChild(p);
      return p;
    }
    function leaveToDesk() {
      if (!guard()) return;
      homePtPanel();
      var h = host();
      if (view) view.classList.remove("on");
      if (h) h.classList.remove("on");
      try {
        var gs = document.getElementById("ccsGenScreen");
        if (gs) { gs.classList.remove("on"); gs.classList.remove("adm-open"); }
      } catch (e) {}
      try { if (typeof DESK !== "undefined" && DESK && DESK.reveal) DESK.reveal(); } catch (e) {}
      showView("desk");
      try { window.scrollTo({ top: 0, behavior: "auto" }); } catch (e) {}
    }
    function buildPtTab(sec) {
      if (!sec) return;
      sec.innerHTML =
        '<div class="ccs-admsec2">' +
        '<div class="ccs-admh">🤖 모의투자 — 7역할 AI 모의 트레이딩 · ⚡ 원클릭 자동 스캔</div>' +
        '<div class="ccs-admlog" style="white-space:normal;line-height:1.65">가상 1,000만 원 원장만 갱신합니다. <b>실주문 0건 · 계좌 연동 0건 · 출금 권한 없음</b> · ' +
        '빨강(상승 우위) / 파랑(하락 우위) / 중립 · 진입·정리는 모두 가상 · 점검용(투자 권유 아님).<br>' +
        '아래 <b>⚡ 전체 시장 자동 스캔 + 자동 정리 실행</b> 버튼 하나로 한국·미국 후보를 스캔 → 7역할·타임머신 10,000회 교차 검증 → ' +
        '가격 구간 → 가상 진입 → 상단 목표·하단 기준·추적 도달 시 자동 가상 정리까지 실행합니다.</div>' +
        '<div class="ccs-admacts"><button type="button" class="p" id="admPtDesk">🖥️ 분석실에서 크게 보기</button></div>' +
        '</div>';
      takePtPanel(sec);
      var b = $("#admPtDesk", sec);
      if (b) b.addEventListener("click", function () { leaveToDesk(); });
      try { if (typeof DESK !== "undefined" && DESK && DESK.ptLoad) DESK.ptLoad(); } catch (e) {}
    }

    /* 관리자 전용 — 8대 에이전트 교차 분석실 입구(인증을 통과한 뒤에만 붙는다) */
    function appendDeskEntry(sec) {
      if (!sec) return;
      var box = el("div", "ccs-admsec2");
      box.innerHTML =
        '<div class="ccs-admh">🧠 8대 에이전트 교차 분석실</div>' +
        '<div class="ccs-admlog" style="white-space:normal;line-height:1.65">' +
        'SEARCH · WHALE · RISK · CHART · FLOW · SENTIMENT · SIMULATOR 가 교차 검증하고 ' +
        'HEAD 가 빨강(강세)/파랑(주의)을 판정합니다. 일반 화면에는 이 탭이 보이지 않습니다.</div>' +
        '<div class="ccs-admacts"><button type="button" class="p" id="ccsDeskGo">분석실 열기</button></div>';
      sec.insertBefore(box, sec.firstChild);
      var b = $("#ccsDeskGo", box);
      if (b) b.addEventListener("click", function () { leaveToDesk(); });
    }

    function appendSecLog(sec) {
      if (!sec) return;
      var box = el("div", "ccs-admsec2");
      box.innerHTML =
        '<div class="ccs-admh">보안 로그 · 이 기기</div>' +
        '<div class="ccs-admlog">' + esc(logLine(recentLog(6))) + "</div>" +
        '<div class="ccs-admacts"><button type="button" id="capAdmLockNow">지금 잠그기</button>' +
        '<button type="button" id="capAdmLogClear">기록 지우기</button></div>';
      sec.appendChild(box);
      $("#capAdmLockNow", box).addEventListener("click", function () {
        if (!guard()) return;
        sessionEnd();
        purge();
      });
      $("#capAdmLogClear", box).addEventListener("click", function () {
        if (!guard()) return;
        var o = secRead();
        o.log = [];
        secWrite(o);
        flash(box, "보안 기록을 지웠습니다.");
      });
    }

    function statusHTML() {
      var k = G ? G.keys() : { gemini: "", groq: "", or: "" };
      var c = G ? G.cfg() : {};
      var n = 0;
      try { n = Object.keys(localStorage).length; } catch (e) {}
      var left = lockLeft();
      var rows = [
        ["앱", A.app],
        ["화면", (location.protocol === "pickle:" ? "피클 미니앱" : (location.host || "로컬"))],
        ["무료 키", [k.gemini ? "Gemini" : "", k.groq ? "Groq" : "", k.or ? "OpenRouter" : ""].filter(Boolean).join(" · ") || "없음(무키 엔진)"],
        ["앱 서버", (G && G.endpoint()) ? "연결" : "없음"],
        ["동적 설정", [c.notice ? "공지" : "", c.accent ? "색" : "", c.hideGen ? "탭 숨김" : ""].filter(Boolean).join(" · ") || "기본"],
        ["기기 저장", n + "개 항목"],
        ["보안", left > 0 ? ("🔒 잠금 " + clock(left) + " 남음") : ("실패 " + failsNow() + "/" + MAXFAIL + " · 세션 " + clock(SESS.exp - nowMs()))]
      ];
      return '<div class="ccs-admst">' + rows.map(function (r) {
        return "<div><span>" + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></div>";
      }).join("") + "</div>";
    }

    /* ── 앱에 붙이기 ── */
    function mount() {
      if (!A || A._bound) return;
      A._bound = true;
      bindEntry();
      try {
        window.addEventListener("pagehide", function () { sessionEnd(); });
        window.addEventListener("beforeunload", function () { sessionEnd(); });
      } catch (e) {}
      /* 개발자 도구로 관리자 창(DOM)만 끼워 넣는 시도 — 즉시 제거하고 잠근다 */
      try {
        if (window.MutationObserver) {
          var mo = new MutationObserver(function (list) {
            if (sessionOk()) return;
            for (var i = 0; i < list.length; i++) {
              var nodes = list[i].addedNodes || [];
              for (var j = 0; j < nodes.length; j++) {
                var n = nodes[j];
                if (!n || n.nodeType !== 1) continue;
                var hit = (n.id === "ccsAdmView") ||
                  (n.classList && (n.classList.contains("ccs-adm") || n.classList.contains("ccs-adminbar")));
                if (!hit && n.querySelector) hit = !!n.querySelector("#ccsAdmView, .ccs-adminbar");
                if (hit) {
                  try { if (n.parentNode) n.parentNode.removeChild(n); } catch (e) {}
                  logOnly("tamper", "DOM 변조 시도 차단");
                  showGate("보안: 인증 없이 관리자 화면을 열 수 없습니다.");
                  return;
                }
              }
            }
          });
          mo.observe(document.body, { childList: true, subtree: true });
        }
      } catch (e) {}
      if (watchTimer) clearInterval(watchTimer);
      watchTimer = setInterval(function () {
        var v = document.getElementById("ccsAdmView");
        if (SESS.tok && !sessionOk()) {
          var idle = nowMs() >= SESS.exp;
          purge();
          logOnly(idle ? "idle" : "tamper", idle ? "15분 무동작 자동 잠금" : "세션 서명 불일치");
          showGate(idle ? "15분 무동작으로 잠갔습니다. 다시 인증하세요." : "");
          return;
        }
        if (v && !sessionOk()) {
          purge();
          showGate("세션이 없습니다. 다시 인증하세요.");
        }
      }, 4000);
    }

    function init(o) {
      A = o || {};
      G = (typeof CCSGEN !== "undefined" && CCSGEN) ? CCSGEN : (window.CCSGEN || null);
      A.app = A.app || (G ? G.app() : "앱");
      A.key = A.key || (G ? G.keyId() : "app");
      A.repo = A.repo || "";
      A.branch = A.branch || "main";
      A.files = A.files || ["index.html"];
      A.panelSel = A.panelSel || A.panel || "#ccsPanel";
      if (typeof A.panel === "string") A.panel = null;
      SALT = String(A.salt || ("ccv2." + A.key + ".7c1f9a4e5b8d2036"));
      HASHPBK = String(A.hash || "");
      HASHJS = String(A.hashJs || "");
      /* 예전 버전이 남긴 '관리자 통과' 표시를 지운다(위조 가능한 저장값은 쓰지 않는다) */
      try {
        Object.keys(sessionStorage).forEach(function (k) {
          if (k.indexOf("cap.adm.") === 0) sessionStorage.removeItem(k);
        });
      } catch (e) {}
      injectCss();
      var start = function () { mount(); autoResume(); };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
      else start();
    }

    /* 2026-12-27 — 입구(#djsPin)에서 관리자 코드를 1회 넣고 새로고침되면 PIN 재입력 없이 관리자 콘솔을 바로 연다.
       표시(djs.adm.auto.v1)는 invite-gate.js 가 관리자 해시 검증(+서버 /api/auth/passcode)을 통과했을 때만 3분짜리로 남긴다. */
    function autoResume() {
      if (sessionOk()) return false;
      var raw = "";
      try { raw = sessionStorage.getItem("djs.adm.auto.v1") || ""; } catch (e) { raw = ""; }
      if (!raw) return false;
      try { sessionStorage.removeItem("djs.adm.auto.v1"); } catch (e) {}
      var o = null;
      try { o = JSON.parse(raw); } catch (e) { o = null; }
      if (!o || !o.ok || !o.exp || Date.now() > Number(o.exp)) return false;
      /* 서버 관리자 토큰이 남아 있으면 유효성만 조용히 확인한다(실패해도 로컬 해시 검증을 통과한 세션이라 유지). */
      try {
        var tk = "";
        try { var s = JSON.parse(sessionStorage.getItem("cpt.adm.tok.v1") || "null"); if (s && s.token) tk = String(s.token); } catch (e) {}
        if (!tk) { try { tk = localStorage.getItem("cpt.admin.token") || ""; } catch (e) {} }
        if (tk && window.fetch) {
          fetch(((window.DONJUL_API || "").replace(/\/+$/, "")) + "/api/admin/check", { headers: { "X-Admin-Token": tk }, cache: "no-store" })
            .then(function (r) { return r.json().catch(function () { return {}; }); })
            .then(function (j) { if (j && j.ok) logOnly("ok", "입구 코드 1회 — 서버 관리자 토큰 확인"); })
            .catch(function () {});
        }
      } catch (e) {}
      sessionStart();
      logOnly("ok", "입구 코드 1회 — 관리자 콘솔 자동 열림");
      openConsole();
      return true;
    }

    return {
      init: init,
      open: function () { if (sessionOk()) openConsole(); else showGate(""); },
      gate: showGate,
      isOpen: function () { return sessionOk(); },
      pin: function () { return sessionOk() ? SESS.pin : ""; },
      logout: function () { sessionEnd(); purge(); },
      sha256: sha256
    };
  })();



  function chatNode(m) {
    if (m.role === 'sys') { var s = document.createElement('div'); s.className = 'msg sys'; s.textContent = m.text; return s; }
    var d = document.createElement('div');
    d.className = 'msg ' + (m.role === 'me' ? 'me' : 'bot');
    if (m.role !== 'me') { var w = document.createElement('div'); w.className = 'msg-who'; w.textContent = m.who || '돈줄 도우미'; d.appendChild(w); }
    var body = document.createElement('span'); body.className = 'msg-body'; body.textContent = m.text; d.appendChild(body);
    return d;
  }
  function pushChat(role, text, who) {
    var m = { role: role, text: text, who: who };
    S.chat.push(m);
    var log = $('#chatLog');
    if (!log) return null;
    if (S.chat.length === 1) { renderChat(); return log.lastElementChild; }
    var node = chatNode(m);
    log.appendChild(node);
    if (role === 'me') CCSUX.pinBottom(log);
    return node;
  }
  function renderChat() {
    var log = $('#chatLog');
    if (!log) return;
    if (!S.chat.length) {
      log.innerHTML = '<div class="msg bot"><div class="msg-who">돈줄 도우미</div>안녕하세요, 돈줄 도우미입니다. ' +
        '차트 용어나 지표 해석, 앱 사용법을 물어보세요. 종목을 분석해 둔 상태라면 그 수치를 근거로 답해 드립니다.</div>';
      return;
    }
    log.innerHTML = '';
    S.chat.forEach(function (m) { log.appendChild(chatNode(m)); });
  }
  function ask(text) {
    var q = (text || '').trim();
    if (!q) return;
    var log = $('#chatLog');
    pushChat('me', q);
    var row = document.createElement('div'); row.className = 'msg bot';
    var who = document.createElement('div'); who.className = 'msg-who'; who.textContent = '돈줄 도우미'; row.appendChild(who);
    var body = document.createElement('span'); body.className = 'msg-body'; row.appendChild(body);
    if (log) { log.appendChild(row); CCSUX.place(log, row); }
    var load = CCSUX.load(body);
    var key = getKey();
    postJSON('api/ai', { mode: 'chat', symbol: (S.report && S.report.symbol) || S.symbol, question: q, provider: S.provider, key: key })
      .then(function (r) {
        load.stop(function () {
          var ok = !!(r && r.ok);
          var label = ok ? (r.provider === 'rule' ? '돈줄 도우미 · 규칙 기반' : '돈줄 도우미 · ' + r.provider) : '돈줄 도우미';
          var txt = ok ? r.text : ((r && r.error) || '답변을 받지 못했습니다. 잠시 후 다시 시도해 주세요.');
          who.textContent = label;
          S.chat.push({ role: 'bot', text: txt, who: label });
          CCSUX.typeText(body, txt);
        });
      }).catch(function (e) {
        load.stop(function () {
          var txt = '네트워크 오류: ' + e.message;
          S.chat.push({ role: 'bot', text: txt, who: '돈줄 도우미' });
          CCSUX.typeText(body, txt);
        });
      });
  }



  /* 관리자 모드 v2 — 일반 화면에 버튼 없음. 로고/타이틀 5회 탭 또는 ?adm=1 → 암호 인증 */
  CCADM.init({
    app: "돈줄스캐너",
    key: "donjul",
    repo: "wewinjps/donjul-scanner",
    branch: "main",
    files: ["index.html", "app.js"],
    panelSel: "#v-help",
    targets: [".brand", ".ccs-gtitle"],
    salt: "ccv2.donjul.7c1f9a4e5b8d2036",
    hash: "38a9decda99b77e981d8b2206c2316f92f3f4426071ea0f8f5acfc021d6f9a00",
    hashJs: "c6cadca499b5f64ebc305779b1d30f3e8019e6a73cb62d7af5adb2f5df6bea2a"
  });

  /* 2모드 초기화 — 탭1 앱 고객센터(기존 그대로) · 탭2 ✨ 일반 AI */
  CCSGEN.init({
    key: "donjul",
    app: "돈줄스캐너",
    host: document.getElementById("hpGenHost"),
    bar: document.querySelector("#v-help .ccs-modes"),
    panel: document.querySelector("#v-help"),
    hideCss: "#v-help{--ccs-card:var(--bg-soft);--ccs-soft:var(--panel);--ccs-ink:var(--tx);"
      + "--ccs-mut:var(--tx-2);--ccs-line:var(--line);--ccs-chip:var(--panel-3);--ccs-brand:var(--amber);--ccs-on:#0a0c0f},"
      + "#v-help #ccsGenInput{background:var(--panel);color:var(--tx)}"
      + "#v-help.ccs-gm #helpTabs,#v-help.ccs-gm #hpDiag,#v-help.ccs-gm #hpChat,"
      + "#v-help.ccs-gm #helpFaqHead,#v-help.ccs-gm #faqList,#v-help.ccs-gm #helpVoice{display:none!important}",
    scrub: function (t) {
      /* 투자권유·지시 표현 차단(2차 안전망). 서버(돈줄스캐너)가 먼저 걸러 주고, 여기서 한 번 더 확인한다.
         문장이 깨지지 않도록 어미를 살린 채 바꾼다. */
      var BAD2 = [
        [/매수하세요|매수하십시오/g, "지켜보는 편이 낫습니다"],
        [/매도하세요|매도하십시오/g, "정리 구간을 살피는 편이 낫습니다"],
        [/지금\s*사(?=[는도야려고면시겠아요\s.,!?])/g, "지금 지켜보"],
        [/지금\s*팔(?=[는도야려고면시겠아요\s.,!?])/g, "지금 살피"],
        [/사세요/g, "지켜보세요"], [/파세요/g, "살피세요"],
        [/수익 보장됩니다|원금 보장됩니다/g, "이익을 약속할 수 없습니다"],
        [/수익 보장|원금 보장/g, "이익을 약속할 수 없음"],
        [/목표\s*주가|목표\s*가격|목표가/g, "참고 기준선"],
        [/매수/g, "빨강 구간"], [/매도/g, "파랑 구간"],
        [/추천합니다|추천드립니다|추천해\s*드립니다/g, "해석됩니다"],
        [/추천/g, "참고"],
        [/폭등 확정|급등 확정/g, "변동성 확대 가능"],
        [/손절/g, "하단 구간 이탈"], [/익절/g, "상단 구간 도달"],
        [/리딩/g, "해석"]
      ];
      var out = String(t == null ? "" : t);
      BAD2.forEach(function (p) { out = out.replace(p[0], p[1]); });
      return out;
    },
    endpoint: function () {
      var base = String(window.DONJUL_API || "").replace(/\/+$/, "");
      return base ? base + "/api/ai" : "api/ai";
    },
    getKey: function () { return (typeof getKey === "function") ? getKey() : ""; },
    getProvider: function () { try { return S.provider; } catch (e) { return "gemini"; } }
  });

  $('#btnSend').addEventListener('click', function () { var i = $('#chatInput'); ask(i.value); i.value = ''; });
  $('#chatInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); ask(this.value); this.value = ''; }
  });
  $('#helpQuick').innerHTML = QUICK_Q.map(function (q) { return '<button class="chip chip-btn">' + esc(q) + '</button>'; }).join('');
  $$('#helpQuick .chip-btn').forEach(function (b) { b.addEventListener('click', function () { ask(b.textContent); }); });

  var FAQS = [
    ['상승 모멘텀 후보와 하락 주의는 어떻게 나뉘나요?',
      '등락률, 5·20·60일 이동평균 배열, RSI(14), MACD, 거래량 비율, 20일선 이격도를 가중 합산해 0~100점을 냅니다. 62점 이상이면 상승 모멘텀 후보, 38점 이하면 하락·과열 주의입니다. 점수는 절대적 예측이 아니라 현재 상태의 요약입니다.'],
    ['상단·하단 기준선은 무엇으로 계산하나요?',
      '최근 180일 스윙 고점·저점을 1.2% 이내로 군집화해 지지·저항을 만들고, 현재가 위 가장 가까운 저항을 1차 상단 기준선, 그 다음을 2차 상단 기준선으로 표시합니다. 하단 방어선은 가장 가까운 지지에서 ATR(14)의 0.5배를 뺀 값입니다.'],
    ['미국 종목 수급은 왜 없나요?',
      '네이버 금융 공개 데이터가 미국 종목의 외국인·기관 순유입을 제공하지 않습니다. 대신 거래량 비율, 추세, MACD로 수급 강도를 대체 해석합니다.'],
    ['AI 키는 어디에 저장되나요?',
      '서버로 저장되지 않습니다. 기본은 이 탭을 닫으면 지워지는 세션 저장소에, "기억하기"를 체크하면 이 브라우저의 로컬 저장소에만 남습니다.'],
    ['차트의 이동평균·볼린저는 어떻게 켜나요?',
      '분석 탭 차트 위의 [이동평균] [볼린저] 버튼을 누르면 켜고 꺼집니다. 기간은 1M·3M·6M로 바꿀 수 있습니다.'],
    ['이 앱의 분석을 실제 거래 판단에 그대로 써도 되나요?',
      '참고용 지표 해석입니다. 실제 주문 전에는 호가 잔량, 공시, 거래량을 직접 확인해야 합니다. 이 앱은 비중이나 방향을 제안하지 않으며 투자 권유나 수익 보장을 하지 않습니다.']
  ];
  $('#faqList').innerHTML = FAQS.map(function (f, i) {
    return '<div class="faq" data-i="' + i + '"><div class="faq-q"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m9 6 6 6-6 6"/></svg>' + esc(f[0]) + '</div>' +
      '<div class="faq-a">' + esc(f[1]) + '</div></div>';
  }).join('');
  $$('#faqList .faq-q').forEach(function (q) {
    q.addEventListener('click', function () { q.parentNode.classList.toggle('on'); });
  });

  /* ───────────── boot & refresh ───────────── */
  function loadMarket() {
    if (LockUI.isLocked()) return Promise.resolve();
    return getJSON('api/market').then(function (d) {
      S.market = d;
      renderTickers(d);
    }).catch(function () { renderTickers(null); });
  }
  function loadScan() {
    if (LockUI.isLocked()) return Promise.resolve();
    return getJSON('api/scan').then(function (d) {
      if (d && d.items) renderScan(d);
      else throw new Error('scan');
    }).catch(function () {
      $('#scanBullets').innerHTML = '<li>스캔 데이터를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.</li>';
    });
  }
  function loadNews() {
    if (LockUI.isLocked()) return Promise.resolve();
    return getJSON('api/news?scope=all').then(function (d) {
      S.news = d;
      renderNews();
    }).catch(function () {
      $('#newsFeed').innerHTML = '<div class="panel-pad muted sm">뉴스를 불러오지 못했습니다.</div>';
    });
  }
  function refreshAll() {
    if (LockUI.isLocked()) { LockUI.recheck(); return; }
    busy(true);
    Promise.all([loadMarket(), loadScan(), loadNews(), loadRank()]).then(function () { busy(false); });
    if (S.report) loadReport(S.report.symbol, false); else loadReport(S.symbol, false);
  }
  $('#btnRefresh').addEventListener('click', function () {
    refreshAll();
    toast('최신 데이터로 새로고침합니다.');
  });
  $('#btnTheme').addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'light' ? 'dark' : 'light');
    if (S.report) Chart.draw();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    LockUI.recheck();
    if (S.market && (Date.now() - (S.market._t || 0) > 120000)) {
      S.market._t = Date.now();
      loadMarket();
    }
  });

  /* init */
  function boot() {
    if (LockUI.isLocked()) return;
    $('#chatLog') && renderChat();
    if (BOOT.app && BOOT.app.name) document.title = BOOT.app.name;
    applyAutoMarket(true);
    loadWatch();
    loadRecent();
    renderWatchChip();
    renderRecentChips();
    renderDgChips();
    renderSavedPositions();
    (function restoreLastDiag() {
      var last = lsList(DG_LAST)[0];
      if (!last) return;
      if ($('#dgSymbol')) $('#dgSymbol').value = last.symbol || '';
      if ($('#dgAvg') && last.avg) $('#dgAvg').value = last.avg;
      if ($('#dgQty') && last.qty) $('#dgQty').value = last.qty;
      var g = dgGuessMarket(last.symbol);
      if (g) dgUnitHint(g);
    })();
    bindWatchTools();
    buildQuick();
    bindSegs();
    bindPsSeg();
    bindRankTools();
    syncAutoRefresh();
    startAutoRefresh();
    startPsLoop();           /* ⚡ 급등 레이더는 6초마다 가볍게 확인(서버는 8초마다 미리 계산) */
    loadRank();
    loadPreSurge();          /* ⚡ 최상단 급등 레이더는 첫 화면에서 바로 채운다 */
    syncAutoBtn();
    startMarketClock();
    var ab = $('#msAuto');
    if (ab) ab.addEventListener('click', function () {
      S.mktAuto = !S.mktAuto;
      localStorage.setItem('cs.mktAuto', S.mktAuto ? '1' : '0');
      if (S.mktAuto) {
        applyAutoMarket(true);
        toast(marketLabel(S.mktFilter) + ' 시간으로 자동 전환을 켰습니다.');
      } else {
        toast('자동 전환을 껐습니다. 위 버튼으로 직접 고르세요.');
      }
      syncAutoBtn();
      if (S.scan) renderScan(S.scan);
      buildQuick();
    });
    if (S.universe.length) { renderSuggest(''); $('#suggest').hidden = true; }
    busy(true);
    Promise.all([loadMarket(), loadScan(), loadNews()]).then(function () {
      busy(false);
      loadReport(S.symbol, false);
    });
  }

  /* ── 서버 워밍(0원) — Render 무료 15분 슬립으로 첫 응답이 느려지지 않게 ──
     앱을 열 때·다시 보일 때·4분마다 가벼운 공개 GET(/api/ai/warm)을 찔러 둔다.
     실패해도 앱 동작에는 영향 없다(외부 AI 호출 없음). */
  (function prewarm() {
    var base = String(window.DONJUL_API || '').replace(/\/+$/, '');
    if (!base) return;
    var last = 0;
    function ping(force) {
      if (document.hidden && !force) return;
      var t = Date.now();
      if (!force && t - last < 180000) return;
      last = t;
      try { fetch(base + '/api/ai/warm', { mode: 'cors', cache: 'no-store' }).catch(function () {}); } catch (e) {}
    }
    ping(true);
    setInterval(function () { ping(false); }, 240000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) ping(false); });
  })();

  LockUI.mount();
  QuotaUI.mount();
  Drawer.mount();
  InviteAdmin.mount();

  /* 스플래시 — 약 2초 뒤 부드럽게 걷힘 */
  (function splash() {
    var el = $('#splash');
    if (!el) return;
    var done = false;
    function hide() {
      if (done) return;
      done = true;
      el.classList.add('hide');
      setTimeout(function () { if (el && el.parentNode) el.parentNode.removeChild(el); }, 700);
    }
    setTimeout(hide, 1950);
    setTimeout(hide, 3200);
  })();

  /* 선착순 베타: 이 기기를 먼저 등록하고, 자리가 없으면 마감 화면을 띄운다. */
  function registerDevice() {
    return postJSON('api/quota', { device_id: DEVICE }).then(function (d) {
      if (d && d.quota_exceeded) { QuotaUI.show(d); return false; }
      if (d && d.ok) { QuotaUI.setSeats(d); }
      return true;
    }).catch(function () { return true; });
  }

  function start() {
    if (BOOT.locked) { LockUI.show(BOOT.message); return; }
    registerDevice().then(function (ok) {
      if (!ok) return;
      if (S.universe.length) { boot(); return; }
      getJSON('api/load').then(function (d) {
        if (d && d.locked) { LockUI.show(d.message); return; }
        if (d && d.quota_exceeded) { QuotaUI.show(d); return; }
        if (d && d.universe) { S.universe = d.universe; S.focus = d.focus || []; }
        boot();
      }).catch(boot);
    });
  }

  start();
})();
