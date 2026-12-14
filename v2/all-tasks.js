/* "All tasks" on the all-events screen (06/12/2026): every event's tasks in one table, built on the shared table engine (kai-grid.js).
   Opens on Noam's open tasks, most urgent first (late, then the current period). Each change saves into that event. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var PER = { early: '6+ months before', months3to6: '3–6 months before', months1to3: '1–3 months before', weeks2to4: '1–4 weeks before', lastweek: 'Last week' };
  var PK = Object.keys(PER);
  var OWN = { '': 'No owner', planner: 'Noam', couple: 'Couple' };
  var STA = { open: 'Open', progress: 'In progress', done: 'Done' };
  var COL = ['#2E6F8E', '#B5541C', '#2E7D4F', '#7A4FB0', '#A23B5C', '#5B6B2E', '#2F3E55', '#B07A12'];
  var S = { events: {}, tasks: [], tab: 'open', star: false, loaded: false, loading: false, grid: null };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function today() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); }
  function curPeriod(date) {   // the same rule as the event's Tasks
    if (!/^\d{4}-\d{2}-\d{2}/.test(date || '')) return 'early';
    var days = Math.ceil((Date.parse(date.slice(0, 10) + 'T12:00:00Z') - Date.parse(today() + 'T12:00:00Z')) / 86400000);
    return days > 180 ? 'early' : days > 90 ? 'months3to6' : days > 28 ? 'months1to3' : days > 7 ? 'weeks2to4' : 'lastweek';
  }
  function urg(t) {   // 0 late · 1 now · 2 later
    if (t.status === 'done') return 3;
    var e = S.events[t.slug], c = PK.indexOf(curPeriod(e && e.date)), p = PK.indexOf(t.period);
    return p < c ? 0 : p === c ? 1 : 2;
  }
  function dmy(d) { return /^\d{4}-\d{2}-\d{2}/.test(d || '') ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : (d || ''); }
  async function rpc(name, args) { await KAI.ready(); var r = await KAI.sb.rpc(name, args || {}); if (r.error) throw r.error; return r.data; }
  function byId(id) { for (var i = 0; i < S.tasks.length; i++) if (String(S.tasks[i].id) === String(id)) return S.tasks[i]; return null; }
  function counts() {   // per event: Noam's open tasks and how many of them are late – for the event list
    var o = {}; S.tasks.forEach(function (t) { if (t.status === 'done' || t.owner !== 'planner') return; var c = o[t.slug] = o[t.slug] || { open: 0, late: 0 }; c.open++; if (urg(t) === 0) c.late++; });
    return o;
  }
  function err(e) { var b = $('at-err'); if (b) b.textContent = e ? (String(e.message || '').indexOf('TASK_CONFLICT') >= 0 ? 'This task was changed somewhere else. The list was refreshed.' : 'Couldn’t save. Check the connection; the list was refreshed.') : ''; }

  function filtered() {
    var q = $('at-q').value.trim().toLowerCase(), ev = $('at-ev').value, ow = $('at-own').value, wh = $('at-when').value;
    return S.tasks.filter(function (t) {
      return (!q || (t.title + ' ' + (t.description || '') + ' ' + ((S.events[t.slug] || {}).couple || '')).toLowerCase().indexOf(q) >= 0) &&
        (!ev || t.slug === ev) && (!ow || t.owner === ow) && (!wh || (wh === 'late' ? urg(t) === 0 : urg(t) <= 1)) && (!S.star || t.starred);
    });
  }
  function inTab(t, k) { return k === 'all' || (k === 'open' ? t.status !== 'done' : t.status === k); }
  function render() {
    var base = filtered();
    document.querySelectorAll('#alltasks .at-tab').forEach(function (b) { b.classList.toggle('on', b.dataset.t === S.tab); b.querySelector('b').textContent = base.filter(function (t) { return inTab(t, b.dataset.t); }).length; });
    $('at-star').classList.toggle('on', S.star);
    var open = S.tasks.filter(function (t) { return t.status !== 'done'; });
    $('at-sum').textContent = open.length + ' open across ' + Object.keys(open.reduce(function (o, t) { o[t.slug] = 1; return o; }, {})).length + ' events · ' + open.filter(function (t) { return urg(t) === 0; }).length + ' late';
    var mine = S.tasks.filter(function (t) { return t.status !== 'done' && t.owner === 'planner'; }).length;
    $('vt-tk').textContent = S.loaded ? mine : '';
    var shown = base.filter(function (t) { return inTab(t, S.tab); }), host = $('at-list');
    host.replaceChildren();
    if (!shown.length) { host.appendChild(el('p', 'at-empty', S.loaded ? 'Nothing here. Nice.' : 'Loading tasks…')); return; }
    if (window.matchMedia('(min-width:760px)').matches && S.grid) { S.grid.draw(shown); return; }
    // phone: a short list (tick ✓ and ★ here; edit in the event)
    shown.slice().sort(order).forEach(function (t) {
      var e = S.events[t.slug] || {}, row = el('div', 'at-row' + (t.status === 'done' ? ' done' : ''));
      var cb = el('button', 'at-cb' + (t.status === 'done' ? ' on' : '')); cb.type = 'button'; cb.setAttribute('aria-label', 'Done: ' + t.title);
      cb.addEventListener('click', function () { S.grid.apply([{ id: t.id, ch: { status: t.status === 'done' ? 'open' : 'done' } }]); });
      var info = el('div', 'at-info'); info.appendChild(el('span', 'at-t', t.title));
      info.appendChild(el('span', 'at-m', (e.couple || t.slug) + ' · ' + (urg(t) === 0 ? 'Late · ' : '') + PER[t.period] + ' · ' + OWN[t.owner || '']));
      var st = el('button', 'at-st' + (t.starred ? ' on' : ''), t.starred ? '★' : '☆'); st.type = 'button'; st.setAttribute('aria-label', 'Important');
      st.addEventListener('click', function () { S.grid.apply([{ id: t.id, ch: { starred: !t.starred } }]); });
      row.append(cb, info, st); host.appendChild(row);
    });
  }
  function order(x, y) {
    var ex = S.events[x.slug] || {}, ey = S.events[y.slug] || {};
    return urg(x) - urg(y) || PK.indexOf(x.period) - PK.indexOf(y.period) || String(ex.date || '').localeCompare(String(ey.date || ''));
  }
  function makeGrid() {
    if (S.grid || !window.KaiTable) return;
    S.grid = KaiTable.create({
      host: $('at-list'), dirEl: $('alltasks'), tableId: 'atg', store: 'kai-alltasks',
      cols: [
        { k: 'done', t: '✓', w: 44, type: 'check', menuLabel: 'Done' },
        { k: 'event', t: 'Event', w: 230, type: 'view', fixed: true, text: function (t) { return (S.events[t.slug] || {}).couple || t.slug; },
          cell: function (t, td, box) { var e = S.events[t.slug] || {}, a = el('a', 'at-ev'); a.href = SITE() + t.slug + '/portal#tasks'; a.target = '_blank'; a.rel = 'noopener';
            var dot = el('i'); dot.style.background = e.color || '#2F3E55'; a.append(dot, document.createTextNode(e.couple || t.slug)); box.append(a, el('span', 'at-ed', dmy(e.date))); } },
        { k: 'title', t: 'Task', w: 300, type: 'text', required: true, maxLen: 200, requiredMsg: 'A task needs a name.', fixed: true },
        { k: 'description', t: 'Description', type: 'text', maxLen: 5000 },
        { k: 'period', t: 'When', w: 200, type: 'select', opts: function () { return PER; },
          cell: function (t, td, box) { var u = urg(t); box.textContent = (u === 0 ? 'Late · ' : '') + PER[t.period]; if (u === 0) td.classList.add('at-late'); else if (u === 1) td.classList.add('at-now'); } },
        { k: 'owner', t: 'Owner', w: 110, type: 'select', opts: function () { return OWN; } },
        { k: 'status', t: 'Status', w: 120, type: 'select', opts: function () { return STA; },
          cell: function (t, td, box) { box.appendChild(el('span', 'at-pill at-' + t.status, STA[t.status])); } },
        { k: 'starred', t: '★', w: 48, type: 'star', menuLabel: 'Important' }
      ],
      rows: function () { return S.tasks; },
      raw: function (t, k) { return k === 'done' ? t.status === 'done' : t[k]; },
      change: function (t, k, v) { var ch = {}; if (k === 'done') ch.status = v ? 'done' : (t.status === 'done' ? 'open' : t.status); else ch[k] = v; return ch; },
      save: function (t) { var body = Object.assign({}, t); delete body.slug; return rpc('kai_tasks', { p_slug: t.slug, p_action: 'save', p_task: body }).then(function (r) { if (r && r.task) t.version = r.task.version; }); },
      fail: function (e) { err(e); },
      done: function (failed) { paintEvents(); if (failed) load(true); },
      rowClass: function (t) { return t.status === 'done' ? 'at-done' : ''; },
      sortVal: function (t, k) { return k === 'period' ? PK.indexOf(t.period) : k === 'event' ? ((S.events[t.slug] || {}).couple || '') : undefined; },
      order: order,
      open: function (t) { window.open(SITE() + t.slug + '/portal#tasks', '_blank', 'noopener'); },
      active: function () { return !$('alltasks').hidden; },
      blocked: function () { return !!document.querySelector('.overlay:not([hidden])'); },
      redraw: render,
      menu: function (ids, t) {
        var n = ids.length, many = n > 1 ? ' (' + n + ')' : '';
        return [
          { t: 'Open this event’s tasks', run: function () { if (t) window.open(SITE() + t.slug + '/portal#tasks', '_blank', 'noopener'); } }, '-',
          { t: 'Mark as done' + many, run: function () { S.grid.apply(ids.map(function (x) { return { id: x, ch: { status: 'done' } }; })); } },
          { t: 'Reopen' + many, run: function () { S.grid.apply(ids.map(function (x) { return { id: x, ch: { status: 'open' } }; })); } },
          { t: 'Mark as important' + many, run: function () { var on = !ids.every(function (x) { var y = byId(x); return y && y.starred; }); S.grid.apply(ids.map(function (x) { return { id: x, ch: { starred: on } }; })); } }, '-',
          { t: 'Copy', run: function () { S.grid.copy(); } }
        ];
      }
    });
  }
  function SITE() { return location.origin + '/'; }
  function paintEvents() { window.KAT_COUNTS = counts(); document.dispatchEvent(new Event('kai-alltasks-counts')); render(); }
  async function load(quiet) {
    if (S.loading || (S.grid && S.grid.busy())) return;
    S.loading = true;
    try {
      var d = await rpc('kai_tasks_all');
      S.events = {}; (d.events || []).forEach(function (e, i) { e.color = COL[i % COL.length]; S.events[e.slug] = e; });
      S.tasks = d.tasks || []; S.loaded = true;
      var sel = $('at-ev'), keep = sel.value; sel.replaceChildren(el('option', '', 'Event: all')); sel.firstChild.value = '';
      (d.events || []).forEach(function (e) { var o = el('option', '', e.couple || e.slug); o.value = e.slug; sel.appendChild(o); }); sel.value = keep;
      if (!quiet) err(null);
      paintEvents();
    } catch (e) { if (!quiet) { var h = $('at-list'); h.replaceChildren(el('p', 'at-empty', 'Couldn’t load the tasks. Check your connection and try again.')); } }
    finally { S.loading = false; }
  }
  function show(v) {
    var tasks = v === 'tasks';
    $('alltasks').hidden = !tasks;
    document.querySelectorAll('[data-evview]').forEach(function (n) { n.classList.toggle('at-hide', tasks); });
    document.querySelectorAll('#vt button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === v); });
    try { localStorage.setItem('kai-dash-view', v); } catch (e) {}
    if (tasks) { if (!S.grid) makeGrid(); render(); load(S.loaded); } else if (S.grid) S.grid.closeMenu();
  }
  function init() {
    if (!$('alltasks')) return;
    document.querySelectorAll('#vt button').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.v); }); });
    document.querySelectorAll('#alltasks .at-tab').forEach(function (b) { b.addEventListener('click', function () { S.tab = b.dataset.t; render(); }); });
    ['at-q', 'at-ev', 'at-own', 'at-when'].forEach(function (id) { $(id).addEventListener('input', render); });
    $('at-star').addEventListener('click', function () { S.star = !S.star; render(); });
    $('at-cols').addEventListener('click', function (e) { e.stopPropagation(); if (S.grid) S.grid.columnsMenu($('at-cols')); });
    $('at-refresh').addEventListener('click', function () { load(false); });
    makeGrid();
    window.matchMedia('(min-width:760px)').addEventListener('change', function () { if (!$('alltasks').hidden) render(); });
    setInterval(function () { if (!$('alltasks').hidden && !document.hidden) load(true); }, 30000);
    var v = 'events'; try { v = localStorage.getItem('kai-dash-view') || 'events'; } catch (e) {}
    KAI.ready().then(function () { load(true); show(v === 'tasks' ? 'tasks' : 'events'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
