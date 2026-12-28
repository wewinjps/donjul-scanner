/* 🛰️ 돈줄스캐너 — 원형 다중 AI 레이더 관제 UI (2026-12-27 · 관리자 전용 모의투자 화면)
   ══════════════════════════════════════════════════════════════════════════════
   가상 1,000만 원 모의투자 관제 전용 — 실돈 자동매매 0건 · 출금 권한 0건 · 계좌 연동 0건.
   · 중앙 허브 + 7역할 노드(MACRO·CHART·FLOW·TIMEMACHINE·RISK·EXECUTOR·AUDITOR
     — donjul-api paper_trading.py ROLES 와 같은 이름)
   · 스캔 → 통과(파랑) / 차단(빨강) / 관찰(회색) → 합의 흐름 (순수 SVG/CSS · 외부 라이브러리 0)
   · 우측 하단 tail -f 로그(일시정지·필터) · 좌측 하단 가상 포지션 요약/곡선
   · 데이터: GET api/desk/paper-trade (관리자 토큰) · GET api/os/control-tower (공개 · 신선도/모드)
   · API 가 응답하지 않거나 장외 시간이면 정직하게 SNAPSHOT / 장외 시뮬 로 표시한다.
   · 투자권유 표현 0건 — 상태는 빨강·파랑·회색 표시와 수치만 쓴다.
*/
(function () {
  'use strict';

  var RADIUS = 42;                         // 노드 배치 반경(% of stage width) — 넓은 화면 기준
  var NODES = [
    { id: 'MACRO', ko: '거시', full: '시장·거시 스캐너' },
    { id: 'CHART', ko: '추세', full: '차트·추세 분석가' },
    { id: 'FLOW', ko: '수급·변동성', full: '수급·변동성 체크' },
    { id: 'TIMEMACHINE', ko: '교차검증', full: '10,000회 타임머신 확률 검증기' },
    { id: 'RISK', ko: '리스크', full: '리스크·하단 한도 감시자' },
    { id: 'EXECUTOR', ko: '가상 집행', full: '모의 포지션 집행기' },
    { id: 'AUDITOR', ko: '성과 감사', full: '성과·승률 복기 감사관' }
  ];
  var VLABEL = { scan: '스캔', pass: '통과', block: '차단', hold: '관찰', idle: '대기' };
  var STATES = ['idle', 'scan', 'pass', 'block', 'hold'];
  var FRESH = ['LIVE', 'SNAPSHOT', 'STALE', 'UNKNOWN'];

  var R = {
    built: false, data: null, os: null, nodes: {}, focus: null,
    timers: [], paused: false, filter: 'all', pending: [],
    fresh: '', mode: 'shadow', scanned: false, started: 0
  };

  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { var n = Number(v); return (v == null || isNaN(n)) ? null : n; }
  function won(v) {
    var n = num(v);
    return n == null ? '–' : Math.round(n).toLocaleString('ko-KR') + '원';
  }
  function capKo(v) {
    var n = Math.round(Number(v) || 0);
    if (n <= 0) return '0원';
    if (n % 10000 !== 0) return n.toLocaleString('ko-KR') + '원';
    var eok = Math.floor(n / 100000000), man = Math.round((n % 100000000) / 10000);
    if (eok > 0 && man === 0) return eok.toLocaleString('ko-KR') + '억 원';
    if (eok > 0) return eok.toLocaleString('ko-KR') + '억 ' + man.toLocaleString('ko-KR') + '만 원';
    return man.toLocaleString('ko-KR') + '만 원';
  }
  function pct(v, d) {
    var n = num(v);
    if (n == null) return '–';
    return (n > 0 ? '+' : '') + n.toFixed(d == null ? 2 : d) + '%';
  }
  function signColor(v) {
    var n = num(v);
    return (n != null && n > 0) ? 'var(--up)' : (n != null && n < 0) ? 'var(--down)' : 'var(--watch)';
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function hhmmss() {
    var t = new Date();
    return pad2(t.getHours()) + ':' + pad2(t.getMinutes()) + ':' + pad2(t.getSeconds());
  }
  function kstNow() {                        // UTC getters 가 KST 벽시계가 되는 Date
    var d = new Date();
    return new Date(d.getTime() + d.getTimezoneOffset() * 60000 + 9 * 3600000);
  }
  function marketSession() {
    var k = kstNow(), day = k.getUTCDay(), m = k.getUTCHours() * 60 + k.getUTCMinutes();
    if (day >= 1 && day <= 5) {
      if (m >= 540 && m < 930) return { open: true, label: '🇰🇷 한국장 시간' };
      if (m >= 1350 || m < 300) return { open: true, label: '🇺🇸 미국장 시간' };
    }
    return { open: false, label: '장외 시뮬' };
  }

  /* ── 스테이지(원형 레이더) 골격 ─────────────────────────────────────────── */
  function buildStage() {
    var stage = byId('rdrStage');
    if (!stage || stage.getAttribute('data-built') === '1') return;
    stage.setAttribute('data-built', '1');
    var svg = '<svg class="rdr-svg" viewBox="0 0 400 400" aria-hidden="true">' +
      '<defs><linearGradient id="rdrSweepG" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0%" stop-color="#f7b32b" stop-opacity=".42"/>' +
        '<stop offset="100%" stop-color="#f7b32b" stop-opacity="0"/>' +
      '</linearGradient></defs>' +
      '<circle class="rdr-ring" cx="200" cy="200" r="190"/>' +
      '<circle class="rdr-ring" cx="200" cy="200" r="142"/>' +
      '<circle class="rdr-ring" cx="200" cy="200" r="94"/>' +
      '<circle class="rdr-ring rdr-ring-core" cx="200" cy="200" r="54"/>' +
      '<line class="rdr-axis" x1="200" y1="10" x2="200" y2="390"/>' +
      '<line class="rdr-axis" x1="10" y1="200" x2="390" y2="200"/>' +
      '<g class="rdr-sweep"><path d="M200 200 L200 10 A190 190 0 0 1 364.5 105 Z" fill="url(#rdrSweepG)"/></g>' +
      '<g id="rdrLinks"></g>' +
    '</svg>' +
    '<div class="rdr-nodes" id="rdrNodes"></div>' +
    '<div class="rdr-core" id="rdrCore">' +
      '<span class="rdr-core-k">가상 자산</span>' +
      '<b class="rdr-core-v" id="rdrEquity">–</b>' +
      '<span class="rdr-core-p" id="rdrPnl">–</span>' +
      '<span class="rdr-core-vote" id="rdrVote">합의 · 대기</span>' +
    '</div>';
    stage.innerHTML = svg;
    var nodeHtml = '', lineHtml = '';
    NODES.forEach(function (n) {
      nodeHtml += '<button type="button" class="rdr-node st-idle" data-node="' + n.id + '" ' +
        'title="' + esc(n.full) + '" aria-label="' + esc(n.id + ' ' + n.full) + '">' +
        '<span class="rdr-node-dot" aria-hidden="true"></span>' +
        '<span class="rdr-node-k"><b>' + esc(n.id) + '</b><i>' + esc(n.ko) + '</i></span>' +
        '<span class="rdr-node-v">대기</span></button>';
      lineHtml += '<line class="rdr-link st-idle" data-link="' + n.id + '"/>';
    });
    var ne = byId('rdrNodes'), le = byId('rdrLinks');
    if (ne) ne.innerHTML = nodeHtml;
    if (le) le.innerHTML = lineHtml;
    layout();
    if (ne) {
      ne.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('[data-node]') : null;
        if (!b) return;
        var id = b.getAttribute('data-node');
        var st = R.nodes[id] || { state: 'idle', note: '', headline: '' };
        addLog(st.state === 'idle' ? 'hold' : st.state, id, VLABEL[st.state] || '대기',
               (st.headline || st.note || NODES.filter(function (x) { return x.id === id; })[0].full));
      });
    }
  }

  /* 노드·연결선 좌표 배치 — 모바일 좁은 화면에서는 반경을 줄여 칩이 레이더 밖으로 넘치지 않게 */
  function layout() {
    var stage = byId('rdrStage');
    if (!stage) return;
    var w = stage.clientWidth || 500;
    var R = w < 360 ? 34 : (w < 430 ? 36 : RADIUS);
    NODES.forEach(function (n, i) {
      var ang = (-90 + i * 360 / NODES.length) * Math.PI / 180;
      var c = Math.cos(ang), s = Math.sin(ang);
      var node = stage.querySelector('#rdrNodes [data-node="' + n.id + '"]');
      if (node) {
        node.style.left = (50 + R * c).toFixed(2) + '%';
        node.style.top = (50 + R * s).toFixed(2) + '%';
      }
      var line = stage.querySelector('#rdrLinks [data-link="' + n.id + '"]');
      if (line) {
        line.setAttribute('x1', (200 + 58 * c).toFixed(1));
        line.setAttribute('y1', (200 + 58 * s).toFixed(1));
        line.setAttribute('x2', (200 + R * 4 * c).toFixed(1));
        line.setAttribute('y2', (200 + R * 4 * s).toFixed(1));
      }
    });
  }

  function setNodeState(id, state, label, note, headline) {
    if (STATES.indexOf(state) < 0) state = 'hold';
    var node = document.querySelector('#rdrNodes [data-node="' + id + '"]');
    var line = document.querySelector('#rdrLinks [data-link="' + id + '"]');
    if (node) {
      STATES.forEach(function (s) { node.classList.remove('st-' + s); });
      node.classList.add('st-' + state);
      var v = node.querySelector('.rdr-node-v');
      if (v) v.textContent = label || VLABEL[state] || '';
    }
    if (line) {
      STATES.forEach(function (s) { line.classList.remove('st-' + s); });
      line.classList.add('st-' + state);
    }
    var prev = R.nodes[id] || {};
    R.nodes[id] = { state: state, label: label || VLABEL[state], note: note || '',
                    headline: headline || prev.headline || '' };
  }

  /* ── tail -f 로그 ───────────────────────────────────────────────────────── */
  function appendLogLine(line) {
    var list = byId('rdrLogList');
    if (!list) return;
    var row = document.createElement('div');
    row.className = 'rdr-log k-' + line.kind + (R.filter !== 'all' && R.filter !== line.kind ? ' off' : '');
    row.setAttribute('data-k', line.kind);
    row.innerHTML = '<span class="ts">' + esc(line.ts) + '</span>' +
      '<span class="nd">' + esc(line.node) + '</span>' +
      '<span class="st s-' + esc(line.kind) + '">' + esc(line.label) + '</span>' +
      '<span class="tx">' + esc(line.text) + '</span>';
    list.appendChild(row);
    while (list.children.length > 160) list.removeChild(list.firstChild);
    if (!R.paused) list.scrollTop = list.scrollHeight;
  }

  function addLog(kind, node, label, text) {
    var line = { kind: kind, node: node, label: label || VLABEL[kind] || '', text: text || '', ts: hhmmss() };
    if (R.paused) { R.pending.push(line); if (R.pending.length > 80) R.pending.shift(); return; }
    appendLogLine(line);
  }

  function flushPending() {
    var list = byId('rdrLogList');
    if (!list) return;
    var buf = R.pending.slice(); R.pending = [];
    buf.forEach(appendLogLine);
    list.scrollTop = list.scrollHeight;
  }

  function setFilter(k) {
    R.filter = k || 'all';
    var list = byId('rdrLogList');
    if (list) {
      Array.prototype.forEach.call(list.children, function (row) {
        var rk = row.getAttribute('data-k');
        row.classList.toggle('off', R.filter !== 'all' && rk !== R.filter);
      });
      list.scrollTop = list.scrollHeight;
    }
    document.querySelectorAll('#rdrTerm [data-rdrf]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-rdrf') === R.filter);
    });
  }

  function togglePause() {
    R.paused = !R.paused;
    var b = byId('rdrPause');
    if (b) {
      b.textContent = R.paused ? '▶ 이어보기' : '⏸ 일시정지';
      b.setAttribute('aria-pressed', R.paused ? 'true' : 'false');
      b.classList.toggle('on', R.paused);
    }
    if (!R.paused) flushPending();
  }

  /* ── 배지(허브 헤더) ────────────────────────────────────────────────────── */
  function setFresh(f, why) {
    f = String(f || '').toUpperCase();
    if (FRESH.indexOf(f) < 0) f = 'UNKNOWN';
    R.fresh = f;
    var el = byId('rdrFresh');
    if (!el) return;
    el.textContent = '신선도 ' + f;
    el.className = 'rdr-badge fresh fr-' + f.toLowerCase();
    el.setAttribute('title', why || ('persistence fresh: ' + f));
  }

  function setShadow(mode) {
    R.mode = String(mode || 'shadow').toLowerCase();
    var el = byId('rdrShadow');
    if (!el) return;
    el.textContent = R.mode === 'shadow' ? 'SHADOW' : R.mode.toUpperCase();
    el.className = 'rdr-badge shadow' + (R.mode === 'shadow' ? '' : ' warn');
    el.setAttribute('title', R.mode === 'shadow'
      ? 'OS_GOVERNOR_MODE=shadow — 측정·권고 전용(자동 차단·자동 중단 0건)'
      : 'OS Governor mode: ' + R.mode);
  }

  function setSession() {
    var el = byId('rdrSess');
    if (!el) return;
    var s = marketSession();
    el.textContent = s.label;
    el.className = 'rdr-badge sess ' + (s.open ? 'open' : 'closed');
    el.setAttribute('title', '한국장 월~금 09:00~15:30 KST · 미국장 월~금 22:30~05:00 KST 기준(근사) — 장외에는 가상 원장 스냅샷으로 표시');
  }

  function setSafeBadge(guards) {
    var el = byId('rdrSafe');
    if (!el) return;
    var g = guards || {};
    var ok = (g.realOrders === 0 || g.realOrders == null) && !g.brokerLinked && !g.withdrawAllowed;
    el.textContent = ok ? '실돈 0원 · 출금 권한 0건' : '실주문 0건 · 계좌 연동 없음';
    el.className = 'rdr-badge safe' + (ok ? '' : ' warn');
  }

  function setCaption(text) {
    var el = byId('rdrCap');
    if (el) el.innerHTML = text || '';
  }

  /* ── 데이터 → 7역할 판정 ─────────────────────────────────────────────────── */
  function pickCandidate(d) {
    var lc = (d && d.lastCycle) || {};
    var cands = (d && d.candidates) || lc.candidates || [];
    if (!cands.length) return null;
    var entered = null, best = null;
    cands.forEach(function (c) {
      if (!c) return;
      if (!entered && c.entered) entered = c;
      if (!best || (Number(c.consensusScore) || 0) > (Number(best.consensusScore) || 0)) best = c;
    });
    return entered || best;
  }

  function deriveNodes(d) {
    var pf = (d && d.portfolio) || {};
    var cand = pickCandidate(d);
    R.focus = cand;
    var rmap = {};
    if (cand && cand.roles) cand.roles.forEach(function (r) { if (r && r.id) rmap[r.id] = r; });
    var wa = d.word_audit || d.wordAudit || null;
    var out = [];
    NODES.forEach(function (n) {
      var verdict = 'hold', note = '', score = null, headline = '';
      var r = rmap[n.id];
      if (!cand) {
        verdict = 'hold'; note = '스캔 대기 — 아직 실행 전';
      } else if (r) {
        score = num(r.score);
        headline = r.headline || '';
        verdict = r.state === 'red' ? 'pass' : r.state === 'blue' ? 'block' : 'hold';
        note = (r.colorLabel || (r.state === 'red' ? '빨강' : r.state === 'blue' ? '파랑' : '중립')) +
               (score != null ? ' · ' + score.toFixed(1) : '');
      } else if (n.id === 'RISK') {
        var pc = Number(pf.positionsCount || 0), mp = Number(pf.maxPositions || 5);
        if (pf.haltedEntries) { verdict = 'block'; note = '일일 손실 한도 도달 — 가상 진입 중단'; }
        else if (cand.overheated) { verdict = 'block'; note = '과열 구간 — 가상 진입 보류'; }
        else if (pc >= mp) { verdict = 'block'; note = '최대 가상 포지션 ' + pc + '/' + mp + ' 도달'; }
        else if (cand.eligible || cand.entered) { verdict = 'pass'; note = '리스크 한도 통과'; }
        else { verdict = 'hold'; note = '리스크 한도 내 — 관찰'; }
      } else if (n.id === 'EXECUTOR') {
        if (cand.entered) { verdict = 'pass'; note = cand.actionLabel || '가상 진입 실행'; }
        else if (cand.action === 'blocked') { verdict = 'block'; note = cand.reason || cand.actionLabel || '가상 진입 차단'; }
        else { verdict = 'hold'; note = cand.actionLabel || '가상 진입 보류'; }
      } else if (n.id === 'AUDITOR') {
        if (wa && wa.ok) { verdict = 'pass'; note = '금지 단어 0건 · 원장 감사 통과'; }
        else { verdict = 'hold'; note = '문구 감사 대기'; }
      }
      out.push({ id: n.id, full: n.full, verdict: verdict, note: note, score: score, headline: headline });
    });
    return out;
  }

  function clearTimers() {
    R.timers.forEach(function (t) { clearTimeout(t); });
    R.timers = [];
  }

  function shortText(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  function playScan(nodes, d) {
    clearTimers();
    var t = 0;
    var vote = byId('rdrVote');
    if (vote) { vote.textContent = '합의 · 스캔 중'; vote.className = 'rdr-core-vote'; }
    nodes.forEach(function (n, i) {
      t += 170;
      R.timers.push(setTimeout(function () {
        setNodeState(n.id, 'scan', '스캔', '', n.headline);
        addLog('scan', n.id, '스캔', n.full);
      }, t));
      t += 400;
      R.timers.push(setTimeout(function () {
        setNodeState(n.id, n.verdict, VLABEL[n.verdict], n.note, n.headline);
        addLog(n.verdict, n.id, VLABEL[n.verdict], shortText(n.note, 72));
      }, t));
    });
    R.timers.push(setTimeout(function () { finishScan(nodes, d); }, t + 320));
  }

  function finishScan(nodes, d) {
    var pass = 0, hold = 0, block = 0;
    nodes.forEach(function (n) { if (n.verdict === 'pass') pass++; else if (n.verdict === 'block') block++; else hold++; });
    var cand = R.focus;
    var vote = byId('rdrVote');
    if (vote) {
      if (!cand) {
        vote.textContent = '합의 · 스캔 대기';
        vote.className = 'rdr-core-vote';
      } else {
        var v = cand.verdict === 'red' ? '빨강 우세' : cand.verdict === 'blue' ? '파랑 우세' : '중립';
        vote.textContent = '합의 · ' + v;
        vote.className = 'rdr-core-vote ' + (cand.verdict === 'red' ? 'v-red' : cand.verdict === 'blue' ? 'v-blue' : 'v-gray');
      }
    }
    if (cand) {
      addLog(cand.verdict === 'red' ? 'pass' : (cand.verdict === 'blue' ? 'block' : 'hold'), '7역할',
             '합의', '통과 ' + pass + ' · 차단 ' + block + ' · 관찰 ' + hold + ' — ' + shortText(cand.verdictLabel || '', 60));
    } else {
      addLog('hold', '7역할', '관찰', '통과 ' + pass + ' · 차단 ' + block + ' · 관찰 ' + hold + ' — 아직 스캔 기록 없음');
    }
    if (d && d.lastCycle && d.lastCycle.at) {
      R.started = 1;
    }
  }

  /* ── 가상 포지션 요약 · 곡선 ─────────────────────────────────────────────── */
  function sparkline(points, capital) {
    var svg = byId('rdrSpark');
    if (!svg) return;
    var W = 320, H = 76, padL = 4, padR = 4, padT = 8, padB = 12;
    var pts = (points || []).filter(function (v) { return num(v) != null; }).map(Number);
    if (pts.length === 0) pts = [capital, capital];
    if (pts.length === 1) pts = [capital, pts[0]];
    var min = Math.min.apply(null, pts.concat([capital]));
    var max = Math.max.apply(null, pts.concat([capital]));
    var span = (max - min) || Math.max(1, Math.abs(capital) * 0.001);
    if (max === min) { max += 1; min -= 1; }
    function x(i) { return padL + (W - padL - padR) * (pts.length <= 1 ? 0.5 : i / (pts.length - 1)); }
    function y(v) { return padT + (H - padT - padB) * (1 - (v - min) / (max - min)); }
    var last = pts[pts.length - 1];
    var lineColor = last >= capital ? 'var(--up)' : 'var(--down)';
    var d = pts.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(' ');
    var area = d + ' L' + x(pts.length - 1).toFixed(1) + ' ' + (H - padB) + ' L' + x(0).toFixed(1) + ' ' + (H - padB) + ' Z';
    var base = y(capital).toFixed(1);
    var dots = '';
    pts.forEach(function (v, i) {
      if (pts.length <= 12) dots += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="2" fill="' + lineColor + '"/>';
    });
    svg.innerHTML =
      '<line x1="0" y1="' + base + '" x2="' + W + '" y2="' + base + '" stroke="var(--line-2)" stroke-width="1" stroke-dasharray="3 4"/>' +
      '<path d="' + area + '" fill="' + lineColor + '" opacity="0.08"/>' +
      '<path d="' + d + '" fill="none" stroke="' + lineColor + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      dots +
      '<circle cx="' + x(pts.length - 1).toFixed(1) + '" cy="' + y(last).toFixed(1) + '" r="3.2" fill="' + lineColor + '"/>';
  }

  function seriesEquity(d) {
    var rounds = (d && d.recentRounds) || [];
    var out = [];
    rounds.slice().reverse().forEach(function (r) { var v = num(r && r.equityKrw); if (v != null) out.push(v); });
    var cur = num((d && d.portfolio || {}).equityKrw);
    if (cur != null && (out.length === 0 || out[out.length - 1] !== cur)) out.push(cur);
    return out;
  }

  function renderPos(d) {
    var pf = (d && d.portfolio) || {};
    var eq = byId('rdrKEquity'), cash = byId('rdrKCash'), pnl = byId('rdrKPnl'), win = byId('rdrKWin');
    if (eq) eq.textContent = won(pf.equityKrw);
    if (cash) {
      cash.textContent = won(pf.cashKrw);
      cash.setAttribute('title', '투입 ' + won(pf.investedKrw) + ' (' + (num(pf.exposurePct) == null ? '–' : num(pf.exposurePct).toFixed(1)) + '%)');
    }
    if (pnl) {
      pnl.textContent = pct(pf.netPnlPct, 2) + ' (' + won(pf.netPnlKrw) + ')';
      pnl.style.color = signColor(pf.netPnlPct);
    }
    if (win) {
      var w = num(pf.winRatePct), md = num(pf.mddPct);
      win.textContent = (w == null ? '–' : w.toFixed(1) + '%') + ' · MDD ' + (md == null ? '–' : md.toFixed(2) + '%');
    }
    var cap = num(pf.equityKrw) != null && num(pf.capitalKrw) != null ? num(pf.capitalKrw) : 10000000;
    if (byId('rdrCapTitle')) byId('rdrCapTitle').textContent = '가상 ' + capKo(cap) + ' 모의투자 · 7역할 교차 스캔 · 관제 전용';
    if (byId('rdrPosSub')) byId('rdrPosSub').textContent = '가상 ' + capKo(cap) + ' · 실주문 0건 · 점검용';
    sparkline(seriesEquity(d), cap);

    var eqCore = byId('rdrEquity'), pnlCore = byId('rdrPnl');
    if (eqCore) eqCore.textContent = won(pf.equityKrw);
    if (pnlCore) {
      pnlCore.textContent = pct(pf.netPnlPct, 2);
      pnlCore.style.color = signColor(pf.netPnlPct);
    }

    var hold = byId('rdrHoldList');
    if (!hold) return;
    var poss = (d && d.positions) || [];
    if (!poss.length) {
      hold.innerHTML = '<div class="rdr-hold-empty">보유 가상 포지션 0건 — 가상 원장 ' + won(cap) + ' 대기 중</div>';
      return;
    }
    hold.innerHTML = poss.slice(0, 5).map(function (p) {
      var up = num(p.unrealPct);
      var c = signColor(up);
      return '<div class="rdr-hold-row">' +
        '<div class="rdr-hold-top"><b>' + esc(p.name || p.symbol || '') + '</b>' +
          '<span class="rdr-hold-sym">' + esc(p.symbol || '') + ' · ' + esc(p.qty) + '주</span>' +
          '<b class="rdr-hold-pct" style="color:' + c + '">' + pct(up, 2) + '</b></div>' +
        '<div class="rdr-hold-sub">진입 ' + won(p.entryPxKrw) + ' → 현재 ' + won(p.lastPxKrw) +
          ' · 평가 ' + won(p.unrealKrw) + '</div>' +
      '</div>';
    }).join('');
  }

  /* ── 메인 진입(모의투자 API 결과) ────────────────────────────────────────── */
  function ingest(d, kind) {
    buildStage();
    layout();
    if (!d || d.ok === false) {
      // 정직 표기 — API 미응답/인증 대기면 SNAPSHOT 으로 내리고, 가짜 상태를 만들지 않는다.
      if (R.fresh === 'LIVE' || !R.fresh) setFresh('SNAPSHOT', 'paper-trade API 미응답 — 스냅샷 표시');
      var why = (d && d.adminOnly) ? '관리자 인증 대기' : ((d && d.error) || 'API 응답 없음');
      addLog('hold', 'SYS', '관찰', why + ' — 신선도 SNAPSHOT 표시');
      NODES.forEach(function (n) {
        if (!R.nodes[n.id] || R.nodes[n.id].state === 'idle') setNodeState(n.id, 'hold', '관찰', '스냅샷 대기');
      });
      var vote = byId('rdrVote');
      if (vote) { vote.textContent = '합의 · 대기'; vote.className = 'rdr-core-vote'; }
      setCaption('API 응답 없음 — 마지막 스냅샷 기준 · 장외 시뮬 · 점검용(투자 권유 아님)');
      return;
    }
    R.data = d;
    R.scanned = true;
    if (d.guards) setSafeBadge(d.guards);
    renderPos(d);
    var nodes = deriveNodes(d);
    var cand = R.focus;
    var lc = d.lastCycle || {};
    var cycAt = lc.at || (d.cycle && d.cycle.at) || d.asOf || '–';
    var bits = [];
    if (cand) {
      var isFlowR = (cand.source === 'dynamic_kr' || cand.source === 'dynamic_us');
      bits.push('관측 ' + (isFlowR ? '<b>🔥 수급TOP</b> ' : '') + '<b>' + esc(cand.name || cand.symbol || '') + '</b> ' + esc(cand.symbol || '') +
        ' · 합의 <b>' + esc(cand.verdictLabel || '') + '</b>');
      if (isFlowR) bits.push('수급 편입 <b>' + esc(cand.flowTag || '') + (cand.flowRank ? ' #' + esc(cand.flowRank) : '') + '</b>');
      if (cand.volRatio != null) bits.push('거래량 배수 <b>' + Number(cand.volRatio).toFixed(2) + 'x</b>');
      var eg = cand.entryGuide || {};
      var pz = eg.pullbackZone || {};
      if (pz.low != null && pz.high != null) bits.push('눌림 지지 ' + esc(fmtPx(pz.low, cand.market)) + '~' + esc(fmtPx(pz.high, cand.market)));
      if (eg.targetPrice != null) bits.push('상단 목표선 ' + esc(fmtPx(eg.targetPrice, cand.market)));
      if (eg.stopPrice != null) bits.push('하단 기준선 ' + esc(fmtPx(eg.stopPrice, cand.market)));
      var tm = cand.timemachine || {};
      if (tm.probTargetPct != null) bits.push('타임머신 상단 도달 ' + esc(pct(tm.probTargetPct, 2)) + ' / 하단 기준 ' + esc(pct(tm.probLowerPct, 2)));
    } else {
      bits.push('아직 스캔 기록 없음 — <b>⚡ 전체 시장 자동 스캔 + 자동 정리 실행</b>을 누르면 7역할 판정이 기록됩니다');
    }
    var dsR = d.dynamic || null;
    var dynTx = dsR ? (' (' + '고정 ' + esc(dsR.base_count || 100) + ' + 동적 수급 KR ' + esc(dsR.dynamic_kr || 0) + ' · US ' + esc(dsR.dynamic_us || 0) + ')') : '';
    bits.push('스캔 ' + esc(lc.scanCount != null ? lc.scanCount : (d.scanTotal != null ? d.scanTotal : '–')) + '종목' + dynTx + ' · 후보 ' + esc(((d.candidates || lc.candidates || []).length)) + '종목 · 라운드 #' + esc((d.portfolio || {}).roundCount != null ? d.portfolio.roundCount : '–'));
    bits.push('모드 <b>' + esc((d.strategyMode === 'balanced') ? '균형' : '⚡ 단타 수급 우선') + '</b>');
    bits.push('기준 ' + esc(cycAt));
    setCaption(bits.join(' · '));
    renderDyn(d);
    playScan(nodes, d);
    var s = marketSession();
    if (!s.open) addLog('hold', 'SYS', '관찰', '장외 시간 — 가상 원장 스냅샷 기준(' + cycAt + ') · 실주문 0건');
  }

  /* ── 동적 수급 배지·칩 (스냅샷 dynamic_summary 기준 · 정직 표기) ── */
  function renderDyn(d) {
    var badge = byId('rdrDynBadge'), chips = byId('rdrDynChips');
    var ds = (d && d.dynamic) || null;
    var total = (d && d.scanTotal) || 0;
    if (badge) {
      if (!ds) badge.innerHTML = total ? ('📊 <b>스캔 ' + esc(total) + '종목</b> · 준실시간(30분 Actions 기준)') : '';
      else {
        var ss = ds.sources_status || {};
        var fb = ((ss.kr || 'fallback') !== 'ok' || (ss.us || 'fallback') !== 'ok') ? (' · ⚠ 폴백 KR ' + esc(ss.kr || 'fallback') + ' / US ' + esc(ss.us || 'fallback')) : '';
        badge.innerHTML = '📊 <b>스캔 ' + esc(total || (ds.base_count || 100) + (ds.dynamic_kr || 0) + (ds.dynamic_us || 0)) + '종목</b> (고정 ' + esc(ds.base_count || 100) + ' + 동적 수급 KR ' + esc(ds.dynamic_kr || 0) + ' · US ' + esc(ds.dynamic_us || 0) + ') · <b>준실시간(30분 Actions 기준)</b>' + fb +
          '<br>무료 공개 시세 기반 준실시간 · 초단위 실체결은 PC 전용 KIS OpenAPI 필요 · 투자 권유 아님 · 점검용 모의 매매';
      }
    }
    if (chips) {
      var list = (ds && ds.dynamic_symbols) || [];
      if (!list.length) chips.innerHTML = '';
      else chips.innerHTML = '<span class="rdr-chip" style="cursor:default;border-color:var(--amber);color:var(--amber-2)">오늘 동적 편입 ' + list.length + '종목</span>' +
        list.map(function (x) {
          return '<span class="rdr-chip" style="cursor:default">' + (x.market === 'US' ? '🇺🇸' : '🇰🇷') + ' ' + esc(x.name || x.symbol) + ' <i>' + esc(x.flow_tag || '') + (x.flow_rank ? ' #' + esc(x.flow_rank) : '') + '</i></span>';
        }).join('');
    }
  }

  function fmtPx(v, market) {
    var n = num(v);
    if (n == null) return '–';
    if (market === 'US') return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return Math.round(n).toLocaleString('ko-KR') + '원';
  }

  function scanStart(market) {
    setCaption('⚡ 시장 전체 스캔 중 — 7역할·타임머신 10,000회 교차 검증 → 가상 진입·자동 정리…');
    addLog('scan', 'SYS', '스캔', '시장 전체 자동 스캔 시작 (' + (market || 'ALL') + ') — 가상 원장만 갱신');
    NODES.forEach(function (n) {
      setNodeState(n.id, 'scan', '스캔', '자동 스캔 진행');
    });
    var vote = byId('rdrVote');
    if (vote) { vote.textContent = '합의 · 스캔 중'; vote.className = 'rdr-core-vote'; }
  }

  function replay() {
    buildStage();
    layout();
    if (!R.data) {
      addLog('hold', 'SYS', '관찰', '재스캔할 스캔 기록이 아직 없습니다');
      return;
    }
    addLog('scan', 'SYS', '스캔', '레이더 재스캔 실행 — 마지막 스캔 결과 재생');
    playScan(deriveNodes(R.data), R.data);
  }

  /* ── OS 관제(공개) — 신선도 / 모드 ───────────────────────────────────────── */
  function fetchOs() {
    /* 2026-12-28 — 독립 24시간 엔진 모드: 기존 OS 관제 API 호출 0회(완전 분리). 독립 원장의 신선도를 그대로 표시. */
    if (typeof window !== 'undefined' && window.DJS_STANDALONE && window.DJR_CORE) {
      var l = null;
      try { l = JSON.parse(localStorage.getItem(window.DJR_CORE.KEYS.LEDGER) || 'null'); } catch (e) {}
      setFresh((l && l.data_freshness) || 'SNAPSHOT', '독립 엔진 · 기존 서버 호출 0회');
      setShadow('shadow');
      return;
    }
    var p;
    try {
      p = fetch('api/os/control-tower?rdr=' + Date.now(), { headers: { 'Accept': 'application/json', 'Cache-Control': 'no-store' } });
    } catch (e) { p = null; }
    if (!p || !p.then) { setFresh('UNKNOWN', 'OS 관제 조회 불가'); return; }
    p.then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        R.os = d;
        var per = (d && d.persistence) || {};
        setFresh(per.freshness || 'UNKNOWN', 'OS_EVENTS ' + (per.backend || '–') + ' · 이벤트 ' + (per.events_total != null ? per.events_total : '–') + '건');
        setShadow(d && d.mode ? d.mode : 'shadow');
        addLog('hold', 'OS', '관찰', '관제 신선도 ' + (per.freshness || 'UNKNOWN') + ' · ' + (per.backend || '–') +
          ' · 이벤트 ' + (per.events_total != null ? per.events_total : '–') + '건 · 모드 ' + String((d && d.mode) || 'shadow').toUpperCase());
      })
      .catch(function () {
        if (R.fresh !== 'LIVE') setFresh(R.data ? 'SNAPSHOT' : 'UNKNOWN', 'OS 관제 API 응답 없음');
        addLog('hold', 'OS', '관찰', '관제 API 응답 없음 — 신선도 ' + (R.data ? 'SNAPSHOT' : 'UNKNOWN'));
      });
  }

  /* ── 초기화·바인딩 ───────────────────────────────────────────────────────── */
  function bind() {
    var rescan = byId('rdrRescan');
    if (rescan && !rescan.getAttribute('data-b')) {
      rescan.setAttribute('data-b', '1');
      rescan.addEventListener('click', replay);
    }
    var pause = byId('rdrPause');
    if (pause && !pause.getAttribute('data-b')) {
      pause.setAttribute('data-b', '1');
      pause.addEventListener('click', togglePause);
    }
    document.querySelectorAll('#rdrTerm [data-rdrf]').forEach(function (b) {
      if (b.getAttribute('data-b')) return;
      b.setAttribute('data-b', '1');
      b.addEventListener('click', function () { setFilter(b.getAttribute('data-rdrf')); });
    });
  }

  function init() {
    if (!byId('ptRadar')) return;
    buildStage();
    bind();
    if (!R.built) {
      R.built = true;
      try {
        window.addEventListener('resize', function () {
          clearTimeout(R._rt); R._rt = setTimeout(layout, 120);
        });
      } catch (e) {}
      setSafeBadge({ realOrders: 0, brokerLinked: false, withdrawAllowed: false });
      setSession();
      setShadow('shadow');
      setFresh('UNKNOWN', '신선도 확인 전');
      NODES.forEach(function (n) { setNodeState(n.id, 'idle', '대기', ''); });
      addLog('hold', 'SYS', '관찰', '원형 다중 AI 레이더 관제 연결 — 가상 원장 모의투자 · 실돈 0원 · 출금 권한 0건');
      fetchOs();
      setInterval(setSession, 60000);
    }
  }

  window.DJS_RADAR = {
    init: init,
    ingest: function (d, kind) { try { ingest(d, kind); } catch (e) {} },
    scanStart: function (market) { try { scanStart(market); } catch (e) {} },
    refreshOs: function () { try { fetchOs(); } catch (e) {} },
    log: function (kind, node, label, text) { try { addLog(kind, node, label, text); } catch (e) {} }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
