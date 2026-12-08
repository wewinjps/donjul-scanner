/* 돈줄스캐너 (DonjulScanner) — 프론트엔드
   외부 CDN 없음. 차트는 자체 SVG로 그립니다. */

(function () {
  'use strict';

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  var BOOT = window.initialData || {};
  var DISCLAIMER = (BOOT.app && BOOT.app.disclaimer) ||
    '본 앱의 분석·기준선 시뮬레이션은 참고용 정보이며 투자 권유나 수익을 보장하지 않습니다.';

  var S = {
    view: 'scan',
    universe: (BOOT.universe || []).slice(),
    focus: BOOT.focus || [],
    symbol: localStorage.getItem('cs.symbol') || '005930',
    report: null,
    scan: null,
    market: null,
    news: null,
    newsFilter: 'all',
    range: Number(localStorage.getItem('cs.range')) || 66,
    showBB: localStorage.getItem('cs.showBB') === '1',
    showMA: localStorage.getItem('cs.showMA') !== '0',
    provider: localStorage.getItem('cs.provider') || 'gemini',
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

  function withDev(url) {
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'd=' + encodeURIComponent(DEVICE);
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
      var m = (d && d.max != null) ? d.max : 330;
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
    S.view = name;
    $$('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'v-' + name); });
    $$('.tab').forEach(function (t) { t.classList.toggle('on', t.dataset.v === name); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'chart') {
      if (!S.report) loadReport(S.symbol);
      else requestAnimationFrame(function () { drawMinutes(); drawChart(); });
    }
    if (name === 'strategy' && S.report) renderStrategy();
  }
  $$('.tab').forEach(function (t) { t.addEventListener('click', function () { showView(t.dataset.v); }); });

  /* ───────────── market strip ───────────── */
  function renderTickers(m) {
    var el = $('#tickers');
    if (!m || !m.indices || !m.indices.length) {
      el.innerHTML = '<div class="tk"><span class="tk-name">시세 지연</span><span class="tk-val flat">잠시 후 재시도</span></div>';
      return;
    }
    el.innerHTML = m.indices.map(function (ix) {
      var live = (ix.status || '').toUpperCase().indexOf('OPEN') >= 0 || ix.status === '장중';
      return '<div class="tk">' +
        '<span class="tk-name">' + (live ? '<i class="dot live"></i>' : '<i class="dot"></i>') + esc(ix.label) + '</span>' +
        '<span class="tk-val ' + dirCls(ix.changePct) + '">' + (ix.value == null ? '–' : Number(ix.value).toLocaleString('ko-KR', { maximumFractionDigits: 2 })) + '</span>' +
        '<span class="tk-chg ' + dirCls(ix.changePct) + '">' + pctTx(ix.changePct) + '</span>' +
        '</div>';
    }).join('');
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
    return '<div class="card ' + (it.signal === 'up' ? 'up' : it.signal === 'risk' ? 'risk' : 'watch') + '" data-sym="' + esc(it.symbol) + '">' +
      '<div class="card-top">' +
        '<div class="grow">' +
          '<div class="card-name">' + (rank ? '<span class="dim mono xs">' + rank + '</span>' : '') + '<span class="nm">' + esc(it.name) + '</span>' +
            '<span class="chip ' + (it.market === 'KR' ? '' : 'amber') + '" style="font-size:9px;padding:1px 4px">' + it.market + '</span></div>' +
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
      '<div class="card-tags">' +
        '<span class="chip">RSI ' + (it.rsi == null ? '–' : numTx(it.rsi, 1)) + '</span>' +
        '<span class="chip">' + esc(it.maAlign || '–') + '</span>' +
        '<span class="chip">이격 ' + (it.deviation == null ? '–' : (it.deviation > 0 ? '+' : '') + numTx(it.deviation, 1) + '%') + '</span>' +
        '<span class="chip">거래량 ' + (it.volumeRatio == null ? '–' : numTx(it.volumeRatio, 2) + '배') + '</span>' +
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
    var items = d.items || [];
    var up = items.filter(function (x) { return x.signal === 'up'; }).sort(function (a, b) { return b.score - a.score; });
    var risk = items.filter(function (x) { return x.signal === 'risk'; }).sort(function (a, b) { return a.score - b.score; });
    var watch = items.filter(function (x) { return x.signal === 'watch'; }).sort(function (a, b) { return b.score - a.score; });

    $('#scanStats').innerHTML =
      '<div class="stat up"><div class="stat-k">상승 모멘텀 후보</div><div class="stat-v">' + up.length + '<small>종목</small></div></div>' +
      '<div class="stat watch"><div class="stat-k">중립·관망</div><div class="stat-v">' + watch.length + '<small>종목</small></div></div>' +
      '<div class="stat down"><div class="stat-k">하락·과열 주의</div><div class="stat-v">' + risk.length + '<small>종목</small></div></div>';

    $('#scanAsOf').textContent = d.asOf ? '기준 ' + d.asOf : '';
    var top = up.concat(watch, risk).slice(0, 4);
    var bulls = [];
    top.forEach(function (x) {
      if (x.signal === 'up' && bulls.length < 2) bulls.push(x.name + '(' + pctTx(x.changePct) + ')');
    });
    var riskTop = risk.slice(0, 2).map(function (x) { return x.name; });
    var lines = [];
    if (bulls.length) lines.push('모멘텀 상위: ' + bulls.join(', ') + ' — 점수·배열·거래량이 함께 살아난 종목입니다.');
    if (riskTop.length) lines.push('주의 구간: ' + riskTop.join(', ') + ' — 단기 과열 또는 추세 이탈 신호가 감지됐습니다.');
    if (d.failed && d.failed.length) lines.push('일부 종목은 데이터 지연으로 제외됐습니다(' + d.failed.join(', ') + ').');
    if (!lines.length) lines.push('현재 뚜렷한 상승·하락 신호가 적은 구간입니다. 관망 비중을 높이세요.');
    $('#scanBullets').innerHTML = lines.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');

    $('#listUp').innerHTML = up.length ? up.map(function (x, i) { return scanCard(x, i + 1); }).join('') :
      '<div class="panel panel-pad muted sm">현재 기준을 넘는 상승 모멘텀 후보가 없습니다.</div>';
    $('#listRisk').innerHTML = risk.length ? risk.map(function (x) { return scanCard(x, 0); }).join('') :
      '<div class="panel panel-pad muted sm">하락·과열 주의 종목이 없습니다.</div>';
    $('#listWatch').innerHTML = watch.length ? watch.map(function (x) { return scanCard(x, 0); }).join('') :
      '<div class="panel panel-pad muted sm">중립 구간 종목이 없습니다.</div>';

    bindCards($('#v-scan'));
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
    $('#quickChips').innerHTML = picks.map(function (s) {
      var u = S.universe.filter(function (x) { return x.symbol === s; })[0];
      return '<button class="chip chip-btn" data-sym="' + s + '">' + esc(u ? u.name : s) + '</button>';
    }).join('');
    $$('#quickChips .chip-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        S.symbol = b.dataset.sym;
        loadReport(S.symbol);
      });
    });
  }

  function searchMatches(q) {
    q = (q || '').trim().toLowerCase();
    if (!q) return S.universe.slice(0, 8);
    return S.universe.filter(function (u) {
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
    loadReport(q);
    si.blur();
  }

  /* ───────────── report ───────────── */
  function loadReport(sym) {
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
        return '<tr><td class="dim">' + esc(String(f.d).slice(4, 6) + '/' + String(f.d).slice(6, 8)) + '</td>' +
          cell(f.foreign) + cell(f.organ) + cell(f.individual) +
          '<td class="dim">' + esc(f.foreignRate || '–') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function newsListMini(r) {
    if (!r.news || !r.news.length) return '<div class="panel-pad muted sm">최근 관련 뉴스가 없습니다.</div>';
    return r.news.slice(0, 4).map(newsItem).join('');
  }

  function renderReport(r) {
    var c = dirCls(r.changePct);
    var statusTx = (r.status === 'OPEN' || r.status === '장중') ? '장중' : '장마감';
    var html = '';

    html += '<div class="panel">' +
      '<div class="quote">' +
        '<div class="grow">' +
          '<div class="q-name">' + esc(r.name) +
            '<span class="chip ' + (r.market === 'KR' ? '' : 'amber') + '">' + r.market + '</span>' +
            '<span class="chip ' + (statusTx === '장중' ? 'ok' : '') + '">' + statusTx + '</span>' +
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
      (r.minutes && r.minutes.length > 1 ? '<div class="minute-box"><div class="minute-h"><span>당일 분봉</span><span class="dim">' +
        esc(r.minutes[0].t) + ' ~ ' + esc(r.minutes[r.minutes.length - 1].t) + ' · ' + r.minutes.length + '개</span></div>' +
        '<div id="minuteHost"></div></div>' : '') +
      '<div class="chart-tools" style="padding:0 14px 6px">' +
        '<div class="range" id="rangeBox">' +
          [['1M', 22], ['3M', 66], ['6M', 132]].map(function (x) {
            return '<button data-n="' + x[1] + '" class="' + (S.range === x[1] ? 'on' : '') + '">' + x[0] + '</button>';
          }).join('') +
        '</div>' +
        '<button class="chip chip-btn ' + (S.showMA ? 'on' : '') + '" id="tglMA">이동평균</button>' +
        '<button class="chip chip-btn ' + (S.showBB ? 'on' : '') + '" id="tglBB">볼린저</button>' +
      '</div>' +
      '<div class="chart-box"><div id="chartHost"></div></div>' +
      '<div class="legend" id="chartLegend"></div>' +
      '<div class="hover-readout" id="hoverReadout">차트를 누르거나 마우스를 올리면 그 날의 값이 표시됩니다.</div>' +
    '</div>';

    html += '<div class="chart-layout" style="margin-top:10px">' +
      '<div>' +
        '<div class="sec-head"><span class="sec-idx">02</span><span class="sec-title">기술적 지표</span><span class="sec-note">INDICATORS</span></div>' +
        indicatorTiles(r) + rangeBar(r) +
        '<div class="sec-head"><span class="sec-idx">03</span><span class="sec-title">기본적 지표</span><span class="sec-note">FUNDAMENTALS</span></div>' +
        '<div class="panel panel-pad">' + fundRows(r) + '</div>' +
      '</div>' +
      '<div>' +
        '<div class="sec-head"><span class="sec-idx">04</span><span class="sec-title">수급</span><span class="sec-note">FLOW</span></div>' +
        '<div class="panel">' + flowTable(r) + '</div>' +
        '<div class="sec-head"><span class="sec-idx">05</span><span class="sec-title">최신 이슈</span><span class="sec-note">NEWS</span></div>' +
        '<div class="panel">' + newsListMini(r) + '</div>' +
        (r.description ? '<div class="sec-head"><span class="sec-idx">06</span><span class="sec-title">기업 개요</span></div>' +
          '<div class="panel panel-pad sm muted" style="line-height:1.7">' + esc(r.description) + '</div>' : '') +
        (r.research && r.research.length ? '<div class="sec-head"><span class="sec-idx">07</span><span class="sec-title">증권사 리포트</span></div>' +
          '<div class="panel">' + r.research.map(function (x) {
            return '<div class="panel-pad" style="border-bottom:1px solid var(--line);padding:10px 13px"><div class="xs dim">' + esc(x.broker || '') + ' · ' + esc(x.date || '') + '</div><div class="sm b" style="margin-top:2px">' + esc(x.title || '') + '</div></div>';
          }).join('') + '</div>' : '') +
      '</div>' +
    '</div>';

    html += '<div style="margin-top:12px" class="row">' +
      '<button class="btn grow" id="goStrategy">전략 · 기준선 보기 →</button>' +
      '<button class="btn ghost" id="promptAsk">캡틴에게 질문</button></div>';

    html += '<div class="disclaimer">' + esc(DISCLAIMER) + '</div>';

    $('#chartBody').innerHTML = html;

    $('#rangeBox').addEventListener('click', function (e) {
      var b = e.target.closest('[data-n]');
      if (!b) return;
      S.range = Number(b.dataset.n);
      localStorage.setItem('cs.range', S.range);
      $$('#rangeBox button').forEach(function (x) { x.classList.toggle('on', x === b); });
      drawChart();
    });
    $('#tglMA').addEventListener('click', function () {
      S.showMA = !S.showMA;
      localStorage.setItem('cs.showMA', S.showMA ? '1' : '0');
      this.classList.toggle('on', S.showMA);
      drawChart();
    });
    $('#tglBB').addEventListener('click', function () {
      S.showBB = !S.showBB;
      localStorage.setItem('cs.showBB', S.showBB ? '1' : '0');
      this.classList.toggle('on', S.showBB);
      drawChart();
    });
    $('#goStrategy').addEventListener('click', function () { showView('strategy'); });
    $('#promptAsk').addEventListener('click', function () { showView('help'); });

    $$('#chartBody .news [data-sym]').forEach(function (el) {
      el.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        S.symbol = el.dataset.sym; loadReport(S.symbol);
      });
    });

    drawMinutes();
    drawChart();
  }

  function drawMinutes() {
    var r = S.report, host = $('#minuteHost');
    if (!r || !host || !r.minutes || r.minutes.length < 2) return;
    var W = Math.round(host.clientWidth || 0);
    if (!W) return;
    var H = 54, pts = r.minutes;
    var ps = pts.map(function (x) { return x.p; });
    var lo = Math.min.apply(null, ps), hi = Math.max.apply(null, ps);
    var rng = (hi - lo) || 1;
    var up = ps[ps.length - 1] >= ps[0];
    var col = up ? 'var(--up)' : 'var(--down)';
    var d = '', area = '';
    ps.forEach(function (v, i) {
      var x = (i / (ps.length - 1)) * W;
      var y = H - 4 - ((v - lo) / rng) * (H - 10);
      d += (i ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1);
      area += (i ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1);
    });
    area += 'L' + W + ',' + H + ' L0,' + H + ' Z';
    host.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" style="display:block">' +
      '<path d="' + area + '" fill="' + col + '" opacity=".1"/>' +
      '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="1.3"/>' +
      '<text x="3" y="9" font-size="8.5" font-family="JetBrains Mono, monospace" fill="var(--tx-3)" stroke="var(--panel-2)" stroke-width="3" paint-order="stroke">' + priceTx(hi, r.market) + '</text>' +
      '<text x="3" y="' + (H - 2) + '" font-size="8.5" font-family="JetBrains Mono, monospace" fill="var(--tx-3)" stroke="var(--panel-2)" stroke-width="3" paint-order="stroke">' + priceTx(lo, r.market) + '</text>' +
      '</svg>';
  }

  /* ───────────── chart ───────────── */
  function drawChart() {
    var r = S.report;
    var host = $('#chartHost');
    if (!r || !host) return;
    var bars = (r.bars || []).slice(-S.range);
    if (bars.length < 3) {
      host.innerHTML = '<div class="panel-pad muted sm">차트를 그릴 일봉 데이터가 부족합니다.</div>';
      return;
    }
    var ser = r.series || {};
    var offset = (r.bars || []).length - bars.length;

    var isUS = r.market === 'US';
    var W = Math.round(host.clientWidth || 0);
    if (!W) { host.innerHTML = ''; return; }
    var padL = 6, padR = 54;
    var hPrice = 210, hVol = 46, hRsi = 44, hMacd = 44, gap = 8;
    var H = hPrice + gap + hVol + gap + hRsi + gap + hMacd + 10;
    var innerW = W - padL - padR;

    var closes = bars.map(function (b) { return b.c; });
    var highs = bars.map(function (b) { return b.h || b.c; });
    var lows = bars.map(function (b) { return b.l || b.c; });
    var seriesSlice = function (key) { return (ser[key] || []).slice(offset); };

    var ma5 = seriesSlice('ma5'), ma20 = seriesSlice('ma20'), ma60 = seriesSlice('ma60'), ma120 = seriesSlice('ma120');
    var bbU = seriesSlice('bbUp'), bbL = seriesSlice('bbLo');

    var lo = Math.min.apply(null, lows);
    var hi = Math.max.apply(null, highs);
    [ma5, ma20, ma60, ma120].forEach(function (arr) {
      if (!S.showMA) return;
      arr.forEach(function (v) { if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
    });
    if (S.showBB) {
      [bbU, bbL].forEach(function (arr) {
        arr.forEach(function (v) { if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
      });
    }
    var padY = (hi - lo) * 0.06 || 1;
    lo -= padY; hi += padY;
    var step = innerW / bars.length;
    var cw = Math.max(1.2, Math.min(10, step * 0.62));

    function x(i) { return padL + i * step + step / 2; }
    function y(v) { return 6 + (hPrice - 12) * (1 - (v - lo) / (hi - lo)); }

    var maxVol = Math.max.apply(null, bars.map(function (b) { return b.v || 0; })) || 1;
    var volTop = hPrice + gap;
    function vy(v) { return volTop + hVol - (v / maxVol) * (hVol - 4); }

    var rsiTop = volTop + hVol + gap;
    var macdTop = rsiTop + hRsi + gap;

    var svg = [];
    svg.push('<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(r.name) + ' 일봉 차트">');

    // grid + price labels
    var gridN = 4;
    for (var g = 0; g <= gridN; g++) {
      var gv = lo + (hi - lo) * (g / gridN);
      var gy = y(gv);
      svg.push('<line x1="' + padL + '" x2="' + (W - padR + 4) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '" stroke="var(--line)" stroke-width=".6" opacity=".7"/>');
      svg.push('<text x="' + (W - padR + 8) + '" y="' + (gy + 3).toFixed(1) + '" fill="var(--tx-3)" font-size="9" font-family="JetBrains Mono, monospace">' +
        (isUS ? gv.toFixed(2) : Math.round(gv).toLocaleString('en-US')) + '</text>');
    }

    // bollinger
    if (S.showBB) {
      function path(arr) {
        var d = '', started = false;
        arr.forEach(function (v, i) {
          if (v == null) return;
          d += (started ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
          started = true;
        });
        return d;
      }
      svg.push('<path d="' + path(bbU) + '" fill="none" stroke="var(--amber)" stroke-width=".8" stroke-dasharray="3 3" opacity=".55"/>');
      svg.push('<path d="' + path(bbL) + '" fill="none" stroke="var(--amber)" stroke-width=".8" stroke-dasharray="3 3" opacity=".55"/>');
    }

    // candles
    bars.forEach(function (b, i) {
      var up = b.c >= (b.o == null ? b.c : b.o);
      var col = up ? 'var(--up)' : 'var(--down)';
      var cx = x(i);
      var yh = y(b.h || b.c), yl = y(b.l || b.c);
      var yo = y(b.o == null ? b.c : b.o), yc = y(b.c);
      svg.push('<line x1="' + cx.toFixed(1) + '" x2="' + cx.toFixed(1) + '" y1="' + yh.toFixed(1) + '" y2="' + yl.toFixed(1) + '" stroke="' + col + '" stroke-width="' + Math.max(0.8, cw * 0.16).toFixed(1) + '"/>');
      var top = Math.min(yo, yc), hgt = Math.max(1, Math.abs(yc - yo));
      svg.push('<rect x="' + (cx - cw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + hgt.toFixed(1) + '" fill="' + col + '" opacity=".92"/>');
    });

    // moving averages
    if (S.showMA) {
      [['ma5', ma5, '#f7b32b'], ['ma20', ma20, '#43d7c0'], ['ma60', ma60, '#b98cff'], ['ma120', ma120, '#93a1b1']].forEach(function (def) {
        var d = '', started = false;
        def[1].forEach(function (v, i) {
          if (v == null) return;
          d += (started ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
          started = true;
        });
        if (d) svg.push('<path d="' + d + '" fill="none" stroke="' + def[2] + '" stroke-width="1.2" opacity=".9" stroke-linejoin="round"/>');
      });
    }

    // volume
    svg.push('<line x1="' + padL + '" x2="' + (W - padR + 4) + '" y1="' + volTop + '" y2="' + volTop + '" stroke="var(--line)" stroke-width=".6"/>');
    bars.forEach(function (b, i) {
      var up = b.c >= (b.o == null ? b.c : b.o);
      var v = b.v || 0;
      var h = Math.max(0.6, (v / maxVol) * (hVol - 4));
      svg.push('<rect x="' + (x(i) - cw / 2).toFixed(1) + '" y="' + (volTop + hVol - h).toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + (up ? 'var(--up)' : 'var(--down)') + '" opacity=".38"/>');
    });
    svg.push('<text x="' + (W - padR + 8) + '" y="' + (volTop + 10) + '" fill="var(--tx-3)" font-size="8.5" font-family="JetBrains Mono, monospace">VOL</text>');

    // RSI
    var rsi = seriesSlice('rsi');
    svg.push('<line x1="' + padL + '" x2="' + (W - padR + 4) + '" y1="' + rsiTop + '" y2="' + rsiTop + '" stroke="var(--line)" stroke-width=".6"/>');
    svg.push('<text x="' + (W - padR + 8) + '" y="' + (rsiTop + 10) + '" fill="var(--tx-3)" font-size="8.5" font-family="JetBrains Mono, monospace">RSI</text>');
    function ry(v) { return rsiTop + 4 + (hRsi - 8) * (1 - v / 100); }
    [30, 70].forEach(function (lv) {
      svg.push('<line x1="' + padL + '" x2="' + (W - padR + 4) + '" y1="' + ry(lv).toFixed(1) + '" y2="' + ry(lv).toFixed(1) + '" stroke="var(--line-2)" stroke-width=".6" stroke-dasharray="2 3"/>');
    });
    (function () {
      var d = '', started = false;
      rsi.forEach(function (v, i) {
        if (v == null) return;
        d += (started ? 'L' : 'M') + x(i).toFixed(1) + ',' + ry(v).toFixed(1);
        started = true;
      });
      if (d) svg.push('<path d="' + d + '" fill="none" stroke="var(--amber)" stroke-width="1.2"/>');
    })();

    // MACD
    var macd = seriesSlice('macd'), sig = seriesSlice('macdSig'), hist = seriesSlice('macdHist');
    svg.push('<line x1="' + padL + '" x2="' + (W - padR + 4) + '" y1="' + macdTop + '" y2="' + macdTop + '" stroke="var(--line)" stroke-width=".6"/>');
    svg.push('<text x="' + (W - padR + 8) + '" y="' + (macdTop + 10) + '" fill="var(--tx-3)" font-size="8.5" font-family="JetBrains Mono, monospace">MACD</text>');
    var mv = [];
    macd.forEach(function (v) { if (v != null) mv.push(v); });
    sig.forEach(function (v) { if (v != null) mv.push(v); });
    hist.forEach(function (v) { if (v != null) mv.push(v); });
    var mMax = Math.max.apply(null, mv.map(Math.abs)) || 1;
    function my(v) { return macdTop + hMacd / 2 - (v / mMax) * (hMacd / 2 - 5); }
    svg.push('<line x1="' + padL + '" x2="' + (W - padR + 4) + '" y1="' + my(0).toFixed(1) + '" y2="' + my(0).toFixed(1) + '" stroke="var(--line-2)" stroke-width=".5"/>');
    hist.forEach(function (v, i) {
      if (v == null) return;
      var y0 = my(0), y1 = my(v);
      svg.push('<rect x="' + (x(i) - cw / 2).toFixed(1) + '" y="' + Math.min(y0, y1).toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + Math.max(0.7, Math.abs(y1 - y0)).toFixed(1) + '" fill="' + (v >= 0 ? 'var(--up)' : 'var(--down)') + '" opacity=".45"/>');
    });
    [['macd', macd, 'var(--amber)'], ['sig', sig, '#43d7c0']].forEach(function (def) {
      var d = '', started = false;
      def[1].forEach(function (v, i) {
        if (v == null) return;
        d += (started ? 'L' : 'M') + x(i).toFixed(1) + ',' + my(v).toFixed(1);
        started = true;
      });
      if (d) svg.push('<path d="' + d + '" fill="none" stroke="' + def[2] + '" stroke-width="1.1"/>');
    });

    // crosshair
    svg.push('<g id="xhair" style="display:none"><line id="xhLine" y1="0" y2="' + (macdTop + hMacd) + '" stroke="var(--amber)" stroke-width=".8" stroke-dasharray="3 3" opacity=".8"/>' +
      '<circle id="xhDot" r="3" fill="var(--amber)"/></g>');
    svg.push('<rect id="hit" x="' + padL + '" y="0" width="' + innerW + '" height="' + (macdTop + hMacd) + '" fill="transparent"/>');
    svg.push('</svg>');

    host.innerHTML = svg.join('');

    var legend = $('#chartLegend');
    legend.innerHTML = (S.showMA ? [
      ['#f7b32b', 'MA5'], ['#43d7c0', 'MA20'], ['#b98cff', 'MA60'], ['#93a1b1', 'MA120']
    ].map(function (x) { return '<span><i style="background:' + x[0] + '"></i>' + x[1] + '</span>'; }).join('') : '') +
      (S.showBB ? '<span><i style="background:var(--amber);opacity:.6"></i>볼린저(20,2)</span>' : '') +
      '<span style="margin-left:auto">' + bars.length + '봉 · 일봉</span>';

    var xhGroup = host.querySelector('#xhair');
    var xhLine = host.querySelector('#xhLine');
    var xhDot = host.querySelector('#xhDot');
    var hit = host.querySelector('#hit');
    var readout = $('#hoverReadout');

    function showAt(clientX) {
      var rect = host.getBoundingClientRect();
      var px = clientX - rect.left;
      var i = Math.round((px - padL - step / 2) / step);
      i = Math.max(0, Math.min(bars.length - 1, i));
      var b = bars[i];
      var cx = x(i);
      xhGroup.style.display = '';
      xhLine.setAttribute('x1', cx); xhLine.setAttribute('x2', cx);
      xhDot.setAttribute('cx', cx); xhDot.setAttribute('cy', y(b.c));
      var chg = b.o ? ((b.c - b.o) / b.o * 100) : null;
      readout.innerHTML = '<span class="b" style="color:var(--tx)">' + esc(b.d) + '</span> ' +
        '시 ' + priceTx(b.o, r.market) + ' 고 ' + priceTx(b.h, r.market) + ' 저 ' + priceTx(b.l, r.market) +
        ' <span class="' + dirCls(chg) + '">종 ' + priceTx(b.c, r.market) + ' (' + pctTx(chg) + ')</span>' +
        ' · 거래량 ' + volTx(b.v) +
        (rsi[i] != null ? ' · RSI ' + numTx(rsi[i], 1) : '');
    }
    hit.addEventListener('pointermove', function (e) { showAt(e.clientX); });
    hit.addEventListener('pointerdown', function (e) { showAt(e.clientX); });
    hit.addEventListener('pointerleave', function () {
      xhGroup.style.display = 'none';
      readout.textContent = '차트를 누르거나 마우스를 올리면 그 날의 값이 표시됩니다.';
    });
  }

  var _rz;
  window.addEventListener('resize', function () {
    clearTimeout(_rz);
    _rz = setTimeout(function () { if (S.view === 'chart' && S.report) { drawMinutes(); drawChart(); } }, 160);
  });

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
        '<span class="chip ' + (keyPresent() ? 'ok' : '') + '">' + (keyPresent() ? '키 연결됨 · ' + S.provider : '키 없음 · 규칙 기반 모드') + '</span>' +
        '<button class="chip chip-btn" id="aiKeyBtn" style="margin-left:auto">키 설정</button>' +
      '</div>' +
      '<button class="btn" id="aiRun" style="width:100%">' + (keyPresent() ? 'AI 대응전략 생성' : '키 넣고 AI 전략 생성') + '</button>' +
      '<div id="aiOut" style="margin-top:10px"></div>' +
      '<div class="xs dim" style="margin-top:8px;line-height:1.6">AI는 위에 표시된 실제 지표·수급·이슈만 근거로 시나리오를 작성합니다. ' +
      '생성에는 5~10초가 걸릴 수 있고, 실패해도 규칙 기반 진단은 그대로 유효합니다.</div>' +
    '</div>';

    html += '<div class="disclaimer">' + esc(DISCLAIMER) + '<br>상단·하단 기준선은 최근 스윙 고저점과 ATR(14)로 계산한 <b>시뮬레이션 값</b>입니다. ' +
      '시장 상황에 따라 즉시 무효가 될 수 있으니 주문 전 호가·거래량을 반드시 확인하세요.</div>';

    $('#strategyBody').innerHTML = html;
    $('#strGoChart').textContent = '일봉 차트 →';
    $('#aiKeyBtn').addEventListener('click', openKey);
    $('#aiRun').addEventListener('click', runAI);
    if (S.aiText) renderAIOut(S.aiText);
    if (S.aiState === 'error') renderAIErr(S.aiErr);
  }

  $('#strGoChart').addEventListener('click', function () { showView('chart'); });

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

  function runAI() {
    if (!S.report) { toast('종목을 먼저 분석해 주세요.'); return; }
    var key = getKey();
    if (!key) { openKey(); return; }
    var btn = $('#aiRun');
    btn.disabled = true;
    btn.textContent = '전략 생성 중…';
    var out = $('#aiOut');
    if (out) out.innerHTML = '<div class="ai-out dim sm">지표를 정리해 AI에 전달하고 있습니다. 최대 10초 소요…</div>';
    postJSON('api/ai', { mode: 'strategy', symbol: S.report.symbol, provider: S.provider, key: key })
      .then(function (r) {
        btn.disabled = false;
        btn.textContent = 'AI 대응전략 다시 생성';
        if (r && r.ok) {
          S.aiText = r.text; S.aiState = 'done'; S.aiErr = '';
          renderAIOut(r.text);
          toast('AI 전략을 생성했습니다 (' + (r.elapsed || '-') + '초)');
        } else {
          S.aiState = 'error'; S.aiErr = (r && r.error) || 'AI 응답을 받지 못했습니다.';
          renderAIErr(S.aiErr);
        }
      })
      .catch(function (e) {
        btn.disabled = false;
        btn.textContent = 'AI 대응전략 생성';
        S.aiState = 'error'; S.aiErr = '네트워크 오류: ' + e.message;
        renderAIErr(S.aiErr);
      });
  }

  /* ───────────── chat ───────────── */
  var QUICK_Q = ['RSI가 뭐예요?', '지금 종목 어때?', '하단 방어선은 어떻게 정해?', '수급은 어떻게 봐?', '앱 사용법 알려줘'];

  function pushChat(role, text, who) {
    S.chat.push({ role: role, text: text, who: who });
    renderChat();
  }
  function renderChat() {
    var log = $('#chatLog');
    if (!S.chat.length) {
      log.innerHTML = '<div class="msg bot"><div class="msg-who">돈줄 도우미</div>안녕하세요, 돈줄 도우미입니다. ' +
        '차트 용어나 지표 해석, 앱 사용법을 물어보세요. 종목을 분석해 둔 상태라면 그 수치를 근거로 답해 드립니다.</div>';
      return;
    }
    log.innerHTML = S.chat.map(function (m) {
      if (m.role === 'sys') return '<div class="msg sys">' + esc(m.text) + '</div>';
      return '<div class="msg ' + (m.role === 'me' ? 'me' : 'bot') + '">' +
        (m.role === 'me' ? '' : '<div class="msg-who">' + esc(m.who || '돈줄 도우미') + '</div>') + esc(m.text) + '</div>';
    }).join('');
    log.lastElementChild && log.lastElementChild.scrollIntoView({ block: 'nearest' });
  }
  function ask(text) {
    var q = (text || '').trim();
    if (!q) return;
    pushChat('me', q);
    pushChat('sys', '답변 작성 중…');
    var key = getKey();
    postJSON('api/ai', {
      mode: 'chat', symbol: (S.report && S.report.symbol) || S.symbol,
      question: q, provider: S.provider, key: key
    }).then(function (r) {
      S.chat.pop();
      if (r && r.ok) {
        pushChat('bot', r.text, r.provider === 'rule' ? '돈줄 도우미 · 규칙 기반' : '돈줄 도우미 · ' + r.provider);
      } else {
        pushChat('bot', (r && r.error) || '답변을 받지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }
    }).catch(function (e) {
      S.chat.pop();
      pushChat('bot', '네트워크 오류: ' + e.message);
    });
  }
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
      '서버로 저장되지 않습니다. 기본은 이 탭을 닫으면 사라지는 세션 저장소에, "기억하기"를 체크하면 이 브라우저의 로컬 저장소에만 남습니다.'],
    ['차트의 이동평균·볼린저는 어떻게 켜나요?',
      '분석 탭 차트 위의 [이동평균] [볼린저] 버튼을 누르면 켜고 꺼집니다. 기간은 1M·3M·6M로 바꿀 수 있습니다.'],
    ['이 앱의 분석을 실제 거래 판단에 그대로 써도 되나요?',
      '참고용 지표 해석입니다. 실제 주문 전에는 호가 잔량, 공시, 거래량을 직접 확인하고, 감수할 수 있는 범위 안에서 비중을 정하세요. 앱은 투자 권유나 수익 보장을 하지 않습니다.']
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
    Promise.all([loadMarket(), loadScan(), loadNews()]).then(function () { busy(false); });
    if (S.report) loadReport(S.report.symbol); else loadReport(S.symbol);
  }
  $('#btnRefresh').addEventListener('click', function () {
    refreshAll();
    toast('최신 데이터로 새로고침합니다.');
  });
  $('#btnTheme').addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'light' ? 'dark' : 'light');
    if (S.report) drawChart();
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
    buildQuick();
    if (S.universe.length) { renderSuggest(''); $('#suggest').hidden = true; }
    busy(true);
    Promise.all([loadMarket(), loadScan(), loadNews()]).then(function () {
      busy(false);
      loadReport(S.symbol);
    });
  }

  LockUI.mount();
  QuotaUI.mount();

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
