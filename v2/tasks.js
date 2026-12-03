/* Tasks pilot. This file runs only on Demo and uses its own API and DOM. */
(function () {
  'use strict';
  var host = window.KaiTaskHost;
  if (!host || !host.slug) return;   // the portal loads this only for the Demo and for events with Tasks switched on (the server checks too)

  var weddingDate = null, myOwner = 'couple', view = 'all', opened = {};
  var periods = { early: '6 חודשים ומעלה לפני החתונה', months3to6: '3–6 חודשים לפני החתונה', months1to3: 'חודש עד 3 חודשים לפני החתונה', weeks2to4: 'שבוע עד חודש לפני החתונה', lastweek: 'בשבוע האחרון' };
  var progressText, progressBar, viewButtons;
  var revision = 0;
  var tasks = [], active = false, loading = false, writing = false, draft = null;
  var statusNames = { open: 'פתוח', progress: 'בטיפול', done: 'הושלם' };
  var ownerNames = { '': 'ללא אחראי', planner: 'נועם', couple: 'הזוג' };
  var stTab = 'active', tabButtons = [], periodFilter, starOnly = false, starButton;   // 03/12/2026: status tabs (Open first), When / Who filters, ★ only
  var root, list, error, search, ownerFilter, statusFilter, editor, lastFocus, leaveDialog, pendingExit, saveEditor;
  var deleteDialog, askDelete = function () { return Promise.resolve(window.confirm('Delete this task?')); };
  function L(t) { return window.kl ? kl(t, 'tasks') : t; }
  var motionTimer;

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(text, className, click) {
    var node = element('button', className, className === 'kt-title' ? text : (window.kl ? kl(text,'tasks') : text));
    node.type = 'button'; if (click) node.addEventListener('click', click);
    return node;
  }
  function select(options, label) {
    var node = element('select'); node.setAttribute('aria-label', label);
    Object.keys(options).forEach(function (key) {
      var option = element('option', '', window.kl ? kl(options[key],'tasks') : options[key]); option.value = key; node.appendChild(option);
    });
    return node;
  }
  async function api(action, task) {
    await KAI.ready();
    var result = await KAI.sb.rpc('kai_tasks', { p_slug: host.slug, p_action: action, p_task: task || {} });
    if (result.error) throw result.error;
    return result.data;
  }
  function message(err) {
    if (String(err.message).indexOf('TASK_CONFLICT') >= 0) return (window.kl ? kl("המשימה עודכנה ממכשיר אחר. הטיוטה שלך נשמרה כאן. סגור את העריכה ופתח שוב כדי לראות את העדכון.","tasks") : "המשימה עודכנה ממכשיר אחר. הטיוטה שלך נשמרה כאן. סגור את העריכה ופתח שוב כדי לראות את העדכון.");
    return (window.kl ? kl("לא ניתן להשלים את הפעולה. בדוק את החיבור ונסה שוב. הפרטים שמילאת נשמרו כאן.","tasks") : "לא ניתן להשלים את הפעולה. בדוק את החיבור ונסה שוב. הפרטים שמילאת נשמרו כאן.");
  }
  function currentPeriod() {
    if (!weddingDate || !/^\d{4}-\d{2}-\d{2}$/.test(weddingDate)) return 'early';
    var today = new Date().toLocaleDateString('en-CA', {timeZone:'Asia/Jerusalem'});
    var days = Math.ceil((Date.parse(weddingDate.slice(0,10)+'T12:00:00Z')-Date.parse(today+'T12:00:00Z'))/86400000);
    return days > 180 ? 'early' : days > 90 ? 'months3to6' : days > 28 ? 'months1to3' : days > 7 ? 'weeks2to4' : 'lastweek';
  }
  function setData(result) {
    tasks = result.tasks; weddingDate = result.wedding_date || weddingDate; myOwner = result.my_owner || myOwner;
    document.dispatchEvent(new Event('kai-tasks-changed'));   // the Demo app's home screen re-counts
  }
  function taskRow(task) {
    var row = element('div', 'kt-row' + (task.status === 'done' ? ' kt-done' : ''));
    var check = element('input'); check.type = 'checkbox'; check.checked = task.status === 'done'; check.disabled = writing;
    check.setAttribute('aria-label', (check.checked ? 'פתיחה מחדש של ' : 'סימון כהושלמה: ') + task.title);
    check.addEventListener('change', function () { saveStatus(task, check.checked ? 'done' : 'open'); });
    var title = button(task.title, 'kt-title', function () { openEditor(task); }); title.disabled = writing;
    var details = element('div','kt-info'); details.append(title,element('span','kt-meta',(window.kl ? kl(ownerNames[task.owner],'tasks') : ownerNames[task.owner]) + ' · ' + L(periods[task.period] || '') + (task.status === 'progress' ? ' · ' + (window.kl ? kl('בטיפול','tasks') : 'בטיפול') : '')));
    var star = button(task.starred ? '★' : '☆', 'kt-star' + (task.starred ? ' kt-starred' : ''), function () { mutate(task,{starred:!task.starred}); });
    star.setAttribute('aria-label','סימון כחשובה: '+task.title); star.setAttribute('aria-pressed',String(!!task.starred)); star.disabled=writing;
    // computer only (tasks.css): when, who is responsible and the status, in columns (the description opens with the task, on the side)
    var whenCol = element('span','kt-col-when' + (task.period === currentPeriod() ? ' kt-now' : ''), L(periods[task.period] || ''));
    var ownerCol = element('span','kt-col-owner',window.kl ? kl(ownerNames[task.owner] || ownerNames[''],'tasks') : (ownerNames[task.owner] || ownerNames['']));
    var statusCol = element('span','kt-col-status kt-st-' + task.status,window.kl ? kl(statusNames[task.status] || '','tasks') : (statusNames[task.status] || ''));
    row.append(check,details,whenCol,ownerCol,statusCol,star); return row;
  }
  function render() {
    list.replaceChildren();
    var done = tasks.filter(function(t){return t.status==='done';}).length;
    progressText.textContent=window.KaiLocale && KaiLocale.enabled && KaiLocale.lang('tasks')==='en' ? done+' of '+tasks.length+' completed' : done+' מתוך '+tasks.length+' הושלמו'; progressBar.value=done; progressBar.max=tasks.length || 1;
    var query=search.value.trim().toLocaleLowerCase(), order=Object.keys(periods), who=ownerFilter.value;
    // 03/12/2026: one list sorted by time (the period is in each row – no boxes to open); tabs by status, "Open" first
    var base=tasks.filter(function(t){return (!query || (t.title+' '+t.description).toLocaleLowerCase().includes(query)) &&
      (!who || (who==='mine' ? t.owner===myOwner : t.owner===who)) && (!periodFilter.value || t.period===periodFilter.value) && (!starOnly || t.starred);});
    var inTab=function(t,k){return k==='all' || (k==='active' ? t.status!=='done' : t.status===k);};
    tabButtons.forEach(function(b){var on=b.dataset.st===stTab;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));
      b.querySelector('b').textContent=base.filter(function(t){return inTab(t,b.dataset.st);}).length;});
    starButton.classList.toggle('on',starOnly); starButton.setAttribute('aria-pressed',String(starOnly));
    var shown=base.map(function(t,i){return {t:t,i:i};}).filter(function(x){return inTab(x.t,stTab);})
      .sort(function(x,y){return (order.indexOf(x.t.period)-order.indexOf(y.t.period)) || (x.i-y.i);}).map(function(x){return x.t;});
    if(!shown.length){list.classList.remove('ktg-on');list.appendChild(element('p','kt-empty',tasks.length?(window.kl ? kl("אין משימות שמתאימות לסינון.","tasks") : "אין משימות שמתאימות לסינון."):(window.kl ? kl("עדיין אין משימות. אפשר להוסיף את המשימה הראשונה.","tasks") : "עדיין אין משימות. אפשר להוסיף את המשימה הראשונה.")));return;}
    list.classList.toggle('ktg-on', isDesk());
    if (isDesk()) { gRender(shown); return; }   // computer: the table (like the guest list)
    var head=element('div','kt-colhead');head.append(element('span'),element('span','',L('משימה')),element('span','',L('מתי')),element('span','',L('אחראי')),element('span','',L('סטטוס')),element('span'));list.appendChild(head);
    shown.forEach(function(t){list.appendChild(taskRow(t));});
  }

  // ---------- Computer: the tasks as a table that works like the guest list (03/12/2026) ----------
  // Click a cell to select it (Shift / drag for a range, the row number for whole rows), double-click, Enter or just type to edit,
  // arrows / Tab / Enter to move, Delete to clear, Ctrl+C / Ctrl+V, Ctrl+Z / Ctrl+Y, a menu on right-click, click a heading to sort,
  // drag a heading's edge to resize, "Columns" to show or hide. Each change saves on its own, right away.
  var isDesk = function () { return !(window.matchMedia && window.matchMedia('(max-width:759px)').matches); };
  var G = { sort: null, a: null, b: null, edit: null, undo: [], redo: [], rows: [], cols: [], menu: null, pend: 0, queues: {}, again: false, drag: false };
  var COLS = [
    { k: 'done', t: '✓', w: 44, type: 'check' },
    { k: 'title', t: 'משימה', w: 300, type: 'text' },
    { k: 'description', t: 'תיאור', type: 'text', long: true },
    { k: 'period', t: 'מתי', w: 220, type: 'select', opts: function () { return periods; } },
    { k: 'owner', t: 'אחראי', w: 120, type: 'select', opts: function () { return ownerNames; } },
    { k: 'status', t: 'סטטוס', w: 120, type: 'select', opts: function () { return statusNames; } },
    { k: 'starred', t: '★', w: 48, type: 'star' }
  ];
  function gStore(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem('kai-tasks-' + k) || 'null'); localStorage.setItem('kai-tasks-' + k, JSON.stringify(v)); } catch (e) { return null; } }
  G.widths = gStore('widths') || {}; G.hidden = gStore('hidden') || [];
  function gCol(k) { return COLS.filter(function (c) { return c.k === k; })[0]; }
  function gById(id) { for (var i = 0; i < tasks.length; i++) if (tasks[i].id === id) return tasks[i]; return null; }
  function gRtl() { return root.dir === 'rtl'; }
  function gRaw(t, k) { return k === 'done' ? t.status === 'done' : t[k]; }
  function gText(t, k) {
    var c = gCol(k), v = gRaw(t, k);
    if (c.type === 'check' || c.type === 'star') return v ? 'TRUE' : 'FALSE';
    if (c.type === 'select') return L(c.opts()[v] || '');
    return String(v == null ? '' : v);
  }
  function gParse(k, text) {   // pasted or typed text → the stored value (undefined = not valid here)
    var c = gCol(k), x = String(text == null ? '' : text).trim();
    if (c.type === 'check' || c.type === 'star') return /^(true|1|yes|✓|★|v|x|כן)$/i.test(x);
    if (c.type === 'select') {
      var o = c.opts(), hit; Object.keys(o).forEach(function (key) { var lab = o[key]; if (x === key || x === lab || x === L(lab) || x.toLowerCase() === String(L(lab)).toLowerCase()) hit = key; });
      return hit;
    }
    if (k === 'title') return x ? x.slice(0, 200) : undefined;
    return String(text == null ? '' : text).slice(0, 5000);
  }
  function gChange(t, k, v) { var ch = {}; if (k === 'done') { ch.status = v ? 'done' : (t.status === 'done' ? 'open' : t.status); } else ch[k] = v; return ch; }
  function gSave(id) {
    G.pend++;
    G.queues[id] = (G.queues[id] || Promise.resolve()).then(function () {
      var t = gById(id); if (!t) return;
      return api('save', Object.assign({}, t)).then(function (res) { if (res && res.task) { t.version = res.task.version; } });
    }).catch(function (err) { error.textContent = message(err); G.again = true; })
      .then(function () { G.pend--; if (!G.pend) { document.dispatchEvent(new Event('kai-tasks-changed')); if (G.again) { G.again = false; reload(true); } } });
  }
  // items: [{ id, ch: {field: value} }]. Kept for Ctrl+Z unless quiet.
  function gApply(items, quiet) {
    var step = [];
    items.forEach(function (it) {
      var t = gById(it.id); if (!t) return;
      var before = {}, changed = false;
      Object.keys(it.ch).forEach(function (f) { before[f] = t[f]; if (t[f] !== it.ch[f]) changed = true; });
      if (!changed) return;
      step.push({ id: t.id, before: before, after: Object.assign({}, it.ch) });
      Object.assign(t, it.ch); gSave(t.id);
    });
    if (step.length && !quiet) { G.undo.push(step); if (G.undo.length > 50) G.undo.shift(); G.redo = []; }
    if (step.length) render();
    return step;
  }
  function gUndo(redo) {
    var step = (redo ? G.redo : G.undo).pop(); if (!step) return;
    var back = step.filter(function (x) { return gById(x.id); }).map(function (x) { return { id: x.id, ch: redo ? x.after : x.before }; });
    gApply(back, true); (redo ? G.undo : G.redo).push(step);
  }
  function gIdx(p) { return p ? { r: G.rows.indexOf(p.id), c: G.cols.indexOf(p.k) } : { r: -1, c: -1 }; }
  function gRect() {
    if (!G.a || !G.b) return null; var A = gIdx(G.a), B = gIdx(G.b);
    if (A.r < 0 || B.r < 0 || A.c < 0 || B.c < 0) return null;
    return { r0: Math.min(A.r, B.r), r1: Math.max(A.r, B.r), c0: Math.min(A.c, B.c), c1: Math.max(A.c, B.c) };
  }
  function gTd(id, k) { return list.querySelector('tr[data-id="' + id + '"] td[data-k="' + k + '"]'); }
  function gPaint() {
    var tb = list.querySelector('#ktg'); if (!tb) return;
    tb.querySelectorAll('.sel,.act,.selh').forEach(function (n) { n.classList.remove('sel', 'act', 'selh'); });
    var R = gRect(); if (!R) return;
    for (var r = R.r0; r <= R.r1; r++) {
      var tr = tb.querySelector('tr[data-id="' + G.rows[r] + '"]'); if (!tr) continue;
      if (R.c0 === 0 && R.c1 === G.cols.length - 1) tr.querySelector('td.chk').classList.add('selh');
      for (var c = R.c0; c <= R.c1; c++) { var td = tr.querySelector('td[data-k="' + G.cols[c] + '"]'); if (td) td.classList.add(R.r0 === R.r1 && R.c0 === R.c1 ? 'act' : 'sel'); }
    }
    var f = gTd(G.b.id, G.b.k); if (f) f.classList.add('act');
    for (var c2 = R.c0; c2 <= R.c1; c2++) { var th = tb.querySelector('th[data-k="' + G.cols[c2] + '"]'); if (th) th.classList.add('selh'); }
  }
  function gShow() {   // keep the selected cell on screen
    var td = G.b && gTd(G.b.id, G.b.k); if (!td) return;
    var r = td.getBoundingClientRect(), top = 90;
    if (r.top < top) window.scrollBy(0, r.top - top); else if (r.bottom > window.innerHeight - 10) window.scrollBy(0, r.bottom - window.innerHeight + 10);
  }
  function gGo(r, c, extend) {
    r = Math.max(0, Math.min(G.rows.length - 1, r)); c = Math.max(0, Math.min(G.cols.length - 1, c));
    var p = { id: G.rows[r], k: G.cols[c] }; G.b = p; if (!extend) G.a = p; gPaint(); gShow();
  }
  function gCells() {
    var R = gRect(), out = []; if (!R) return out;
    for (var r = R.r0; r <= R.r1; r++) for (var c = R.c0; c <= R.c1; c++) out.push({ id: G.rows[r], k: G.cols[c] });
    return out;
  }
  function gSelIds() { var R = gRect(), out = []; if (!R) return out; for (var r = R.r0; r <= R.r1; r++) out.push(G.rows[r]); return out; }
  function gEditable(k) { var c = gCol(k); return c.type === 'text' || c.type === 'select'; }
  function gToggle(id, k) { var t = gById(id); if (!t) return; gApply([{ id: id, ch: gChange(t, k, !gRaw(t, k)) }]); }
  function gStartEdit(id, k, text) {
    if (writing) return;
    var t = gById(id), c = gCol(k), td = gTd(id, k); if (!t || !td || !gEditable(k)) return;
    G.a = G.b = { id: id, k: k }; gPaint();
    var el;
    if (c.type === 'select') {
      el = element('select', 'cell'); var o = c.opts();
      Object.keys(o).forEach(function (key) { var op = element('option', '', L(o[key])); op.value = key; el.appendChild(op); });
      el.value = t[k] == null ? '' : t[k];
    } else { el = element('input', 'cell'); el.type = 'text'; el.maxLength = k === 'title' ? 200 : 5000; el.value = text != null ? text : (t[k] || ''); }
    var box = td.querySelector('.c'); box.replaceChildren(el); G.edit = { id: id, k: k, el: el };
    el.focus(); if (el.select && text == null && c.type === 'text') { try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    var done = false;
    function finish(save, dr, dc) {
      if (done) return; done = true; G.edit = null;
      var v = c.type === 'select' ? el.value : el.value;
      if (save) { if (k === 'title' && !String(v).trim()) { error.textContent = L('יש למלא שם משימה.'); save = false; } }
      if (save && String(v) !== String(t[k] == null ? '' : t[k])) gApply([{ id: id, ch: gChange(t, k, k === 'title' ? String(v).trim() : v) }]);
      else render();
      if (dr || dc) { var I = gIdx({ id: id, k: k }); gGo(I.r + (dr || 0), I.c + (dc || 0)); }
    }
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); finish(true, e.shiftKey ? -1 : 1, 0); }
      else if (e.key === 'Tab') { e.preventDefault(); finish(true, 0, e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      e.stopPropagation();
    });
    el.addEventListener('blur', function () { finish(true); });
    if (c.type === 'select') el.addEventListener('change', function () { finish(true); });
  }
  function gCopyText() {
    var R = gRect(); if (!R) return '';
    var lines = [];
    for (var r = R.r0; r <= R.r1; r++) { var t = gById(G.rows[r]), row = []; for (var c = R.c0; c <= R.c1; c++) row.push(String(gText(t, G.cols[c])).replace(/[\t\n]/g, ' ')); lines.push(row.join('\t')); }
    return lines.join('\n');
  }
  function gPaste(text) {
    var R = gRect(); if (!R || G.edit) return;
    var rows = String(text).replace(/\r/g, '').replace(/\n$/, '').split('\n').map(function (l) { return l.split('\t'); });
    var one = rows.length === 1 && rows[0].length === 1, items = [];
    var r1 = one ? R.r1 : R.r0 + rows.length - 1;
    for (var r = R.r0; r <= Math.min(r1, G.rows.length - 1); r++) {
      var t = gById(G.rows[r]), ch = {};
      var c1 = one ? R.c1 : R.c0 + rows[r - R.r0].length - 1;
      for (var c = R.c0; c <= Math.min(c1, G.cols.length - 1); c++) {
        var k = G.cols[c], v = gParse(k, one ? rows[0][0] : rows[r - R.r0][c - R.c0]);
        if (v !== undefined) Object.assign(ch, gChange(Object.assign({}, t, ch), k, v));
      }
      if (Object.keys(ch).length) items.push({ id: t.id, ch: ch });
    }
    gApply(items);
  }
  function gClear() {
    var items = []; gCells().forEach(function (x) { if (x.k === 'description') items.push({ id: x.id, ch: { description: '' } }); else if (x.k === 'owner') items.push({ id: x.id, ch: { owner: '' } }); });
    gApply(items);
  }
  async function gDelete(ids) {
    if (!ids.length) return;
    var first = gById(ids[0]); if (!first) return;
    if (!(await askDelete(ids.length === 1 ? first.title : ids.length + ' ' + L('משימות')))) return;
    ids.forEach(function (id) {
      var t = gById(id); if (!t) return; var snap = Object.assign({}, t);
      tasks = tasks.filter(function (x) { return x.id !== id; });
      G.pend++;
      G.queues[id] = (G.queues[id] || Promise.resolve()).then(function () { return api('delete', snap); })
        .catch(function (err) { error.textContent = message(err); G.again = true; })
        .then(function () { G.pend--; if (!G.pend) { document.dispatchEvent(new Event('kai-tasks-changed')); if (G.again) { G.again = false; reload(true); } } });
    });
    G.a = G.b = null; render();
  }
  function gMenu(x, y, items) {
    gMenuClose();
    var m = element('div', 'exmenu ktg-menu'); m.setAttribute('role', 'menu'); m.dir = root.dir;
    items.forEach(function (it) {
      if (it === '-') { m.appendChild(element('div', 'mm-sep')); return; }
      var b = element('button', it.cls || '', it.t); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.addEventListener('click', function () { gMenuClose(); it.run(); }); m.appendChild(b);
    });
    document.body.appendChild(m);
    m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
    G.menu = m;
  }
  function gMenuClose() { if (G.menu) { G.menu.remove(); G.menu = null; } }
  function gColumnsMenu(btn) {
    var r = btn.getBoundingClientRect();
    gMenu(gRtl() ? r.left : r.right - 190, r.bottom + 4, COLS.filter(function (c) { return c.k !== 'title'; }).map(function (c) {
      var off = G.hidden.indexOf(c.k) >= 0;
      return { t: (off ? '☐ ' : '☑ ') + L(c.k === 'done' ? 'הושלם' : c.k === 'starred' ? 'חשובות' : c.t), run: function () {
        G.hidden = off ? G.hidden.filter(function (k) { return k !== c.k; }) : G.hidden.concat(c.k); gStore('hidden', G.hidden); render(); gColumnsMenu(btn);
      } };
    }));
  }
  function gSorted(shown) {
    var order = Object.keys(periods), s = G.sort;
    var idx = {}; tasks.forEach(function (t, i) { idx[t.id] = i; });
    return shown.slice().sort(function (x, y) {
      var d = 0;
      if (s) {
        var a = gRaw(x, s.k), b = gRaw(y, s.k);
        if (s.k === 'period') d = order.indexOf(a) - order.indexOf(b);
        else if (typeof a === 'boolean' || typeof b === 'boolean') d = (a ? 1 : 0) - (b ? 1 : 0);
        else d = String(gText(x, s.k)).localeCompare(String(gText(y, s.k)), root.lang);
        d *= s.dir;
      }
      return d || (order.indexOf(x.period) - order.indexOf(y.period)) || (idx[x.id] - idx[y.id]);
    });
  }
  function gRender(shown) {
    var cur = currentPeriod(), cols = COLS.filter(function (c) { return G.hidden.indexOf(c.k) < 0 || c.k === 'title'; });
    shown = gSorted(shown);
    G.rows = shown.map(function (t) { return t.id; }); G.cols = cols.map(function (c) { return c.k; });
    var wrap = element('div', 'ktg-wrap'), table = element('table'); table.id = 'ktg';
    var cg = element('colgroup'); cg.appendChild(element('col')).style.width = '52px';
    cols.forEach(function (c) { var col = element('col'); if (c.long && !G.widths[c.k]) { /* takes the rest */ } else col.style.width = (G.widths[c.k] || c.w) + 'px'; col.dataset.k = c.k; cg.appendChild(col); });
    table.appendChild(cg);
    var thead = element('thead'), hr = element('tr'), corner = element('th', 'chk corner'); corner.appendChild(element('span', 'rn', '#')); hr.appendChild(corner);
    cols.forEach(function (c) {
      var th = element('th'); th.dataset.k = c.k;
      var b = element('button', '', L(c.t) + (G.sort && G.sort.k === c.k ? (G.sort.dir > 0 ? ' ↑' : ' ↓') : '')); b.type = 'button';
      b.addEventListener('click', function () { G.sort = G.sort && G.sort.k === c.k ? (G.sort.dir > 0 ? { k: c.k, dir: -1 } : null) : { k: c.k, dir: 1 }; render(); });
      th.appendChild(b);
      if (c.type === 'text' || c.type === 'select') { var rz = element('span', 'rz'); rz.addEventListener('mousedown', function (e) { gResize(e, c, th); }); th.appendChild(rz); }
      hr.appendChild(th);
    });
    thead.appendChild(hr); table.appendChild(thead);
    var tbody = element('tbody');
    shown.forEach(function (t, i) {
      var tr = element('tr', t.status === 'done' ? 'kt-done' : ''); tr.dataset.id = t.id;
      var num = element('td', 'chk'); num.appendChild(element('span', 'rn', String(i + 1))); tr.appendChild(num);
      cols.forEach(function (c) {
        var td = element('td', c.type === 'check' || c.type === 'star' ? 'al-c' : ''); td.dataset.k = c.k;
        var box = element('div', 'c');
        if (c.type === 'check') { var cb = element('span', 'ktg-box' + (t.status === 'done' ? ' on' : '')); cb.setAttribute('role', 'checkbox'); cb.setAttribute('aria-checked', String(t.status === 'done')); cb.setAttribute('aria-label', t.title); box.appendChild(cb); }
        else if (c.type === 'star') { var st = element('span', 'ktg-star' + (t.starred ? ' on' : ''), t.starred ? '★' : '☆'); st.setAttribute('aria-label', L('משימה חשובה')); box.appendChild(st); }
        else if (c.k === 'status') box.appendChild(element('span', 'kt-col-status kt-st-' + t.status, L(statusNames[t.status] || '')));
        else if (c.k === 'period') { box.textContent = L(periods[t.period] || ''); if (t.period === cur) td.classList.add('kt-now'); }
        else if (c.k === 'owner') box.textContent = t.owner ? L(ownerNames[t.owner] || '') : '';
        else box.textContent = t[c.k] || '';
        td.appendChild(box); tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody); wrap.appendChild(table); list.appendChild(wrap);
    gPaint();
  }
  function gResize(e, c, th) {
    e.preventDefault(); e.stopPropagation();
    var col = list.querySelector('#ktg col[data-k="' + c.k + '"]'), x0 = e.clientX, w0 = th.getBoundingClientRect().width, rtl = gRtl();
    th.querySelector('.rz').classList.add('on');
    function move(ev) { var w = Math.max(60, Math.round(w0 + (rtl ? x0 - ev.clientX : ev.clientX - x0))); col.style.width = w + 'px'; G.widths[c.k] = w; }
    function up() { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); gStore('widths', G.widths); var z = th.querySelector('.rz'); if (z) z.classList.remove('on'); }
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }
  function gWire() {
    list.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || !list.querySelector('#ktg')) return;
      var td = e.target.closest('#ktg tbody td'); if (!td) return;
      var tr = td.parentNode, id = tr.dataset.id;
      if (G.edit && G.edit.el.contains(e.target)) return;
      if (td.classList.contains('chk')) {   // the row number: whole rows
        e.preventDefault(); var last = G.cols.length - 1;
        if (e.shiftKey && G.a) G.b = { id: id, k: G.cols[last] }; else { G.a = { id: id, k: G.cols[0] }; G.b = { id: id, k: G.cols[last] }; }
        gPaint(); return;
      }
      var k = td.dataset.k; if (!k) return;
      if (e.target.closest('.ktg-box,.ktg-star') && !e.shiftKey) { e.preventDefault(); G.a = G.b = { id: id, k: k }; gPaint(); if (!writing) gToggle(id, k); return; }
      e.preventDefault(); if (document.activeElement && document.activeElement !== document.body && !list.contains(document.activeElement)) document.activeElement.blur();
      if (e.shiftKey && G.a) G.b = { id: id, k: k }; else G.a = G.b = { id: id, k: k };
      gPaint(); G.drag = true;
      function over(ev) { var t2 = ev.target.closest && ev.target.closest('#ktg tbody td[data-k]'); if (t2) { G.b = { id: t2.parentNode.dataset.id, k: t2.dataset.k }; gPaint(); } }
      function up() { G.drag = false; document.removeEventListener('mouseover', over); document.removeEventListener('mouseup', up); }
      document.addEventListener('mouseover', over); document.addEventListener('mouseup', up);
    });
    list.addEventListener('dblclick', function (e) {
      var td = e.target.closest('#ktg tbody td'); if (!td) return;
      var id = td.parentNode.dataset.id;
      if (td.classList.contains('chk')) { var t = gById(id); if (t) openEditor(t); return; }
      if (gEditable(td.dataset.k)) gStartEdit(id, td.dataset.k);
    });
    list.addEventListener('contextmenu', function (e) {
      var td = e.target.closest('#ktg tbody td'); if (!td) return;
      e.preventDefault();
      var id = td.parentNode.dataset.id, k = td.dataset.k || G.cols[0];
      if (gSelIds().indexOf(id) < 0) { G.a = G.b = { id: id, k: k }; gPaint(); }
      var ids = gSelIds(), n = ids.length, t = gById(id);
      var items = [
        { t: L('פתיחת המשימה'), run: function () { if (t) openEditor(t); } },
        { t: L('+ הוספת משימה'), run: function () { openEditor(); } }, '-',
        { t: n > 1 ? L('סימון כהושלמו') + ' (' + n + ')' : L('סימון כהושלמה'), run: function () { gApply(ids.map(function (x) { return { id: x, ch: { status: 'done' } }; })); } },
        { t: L('פתיחה מחדש'), run: function () { gApply(ids.map(function (x) { return { id: x, ch: { status: 'open' } }; })); } },
        { t: L('סימון כחשובה'), run: function () { var on = !ids.every(function (x) { var y = gById(x); return y && y.starred; }); gApply(ids.map(function (x) { return { id: x, ch: { starred: on } }; })); } }, '-',
        { t: L('העתקה'), run: function () { gCopyToClipboard(); } }, '-',
        { t: n > 1 ? L('מחיקת משימות') + ' (' + n + ')' : L('מחיקת משימה'), cls: 'ktg-del', run: function () { gDelete(ids); } }
      ];
      gMenu(e.clientX, e.clientY, items);
    });
    document.addEventListener('mousedown', function (e) { if (G.menu && !G.menu.contains(e.target)) gMenuClose(); }, true);
    window.addEventListener('scroll', gMenuClose, { passive: true });
    document.addEventListener('keydown', function (e) {
      if (!active || !isDesk() || !list.querySelector('#ktg') || G.edit || !G.b) return;
      if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable],dialog')) return;
      if (!editor.hidden && editor.contains(document.activeElement)) return;
      if (leaveDialog.open || (deleteDialog && deleteDialog.open)) return;
      var I = gIdx(G.b), A = gIdx(G.a), mod = e.ctrlKey || e.metaKey, rtl = gRtl();
      if (I.r < 0 || I.c < 0) return;
      var key = e.key;
      if (key === 'Escape') { if (G.menu) gMenuClose(); else { G.a = G.b = null; gPaint(); } e.preventDefault(); return; }
      if (mod && (key === 'z' || key === 'Z')) { e.preventDefault(); gUndo(e.shiftKey); return; }
      if (mod && (key === 'y' || key === 'Y')) { e.preventDefault(); gUndo(true); return; }
      if (mod && (key === 'a' || key === 'A')) { e.preventDefault(); G.a = { id: G.rows[0], k: G.cols[0] }; G.b = { id: G.rows[G.rows.length - 1], k: G.cols[G.cols.length - 1] }; gPaint(); return; }
      if (mod) return;   // Ctrl+C / Ctrl+V go through the copy / paste events
      var dirs = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, rtl ? 1 : -1], ArrowRight: [0, rtl ? -1 : 1] };
      if (dirs[key]) { e.preventDefault(); gGo(I.r + dirs[key][0], I.c + dirs[key][1], e.shiftKey); return; }
      if (key === 'Tab') { e.preventDefault(); gGo(I.r, I.c + (e.shiftKey ? -1 : 1)); return; }
      if (key === 'Enter' || key === 'F2') { e.preventDefault(); if (gEditable(G.b.k) && A.r === I.r && A.c === I.c) gStartEdit(G.b.id, G.b.k); else gGo(I.r + (e.shiftKey ? -1 : 1), I.c); return; }
      if (key === ' ' && (G.b.k === 'done' || G.b.k === 'starred')) { e.preventDefault(); var on = gCells().filter(function (x) { return x.k === G.b.k; }), t0 = gById(G.b.id), v = !gRaw(t0, G.b.k);
        gApply(on.map(function (x) { var t = gById(x.id); return { id: x.id, ch: gChange(t, x.k, v) }; })); return; }
      if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); gClear(); return; }
      if (key.length === 1 && gCol(G.b.k).type === 'text') { e.preventDefault(); gStartEdit(G.b.id, G.b.k, key); return; }
      if (key.length === 1 && gCol(G.b.k).type === 'select') { e.preventDefault(); gStartEdit(G.b.id, G.b.k); }
    });
    document.addEventListener('copy', function (e) { if (!gOn()) return; e.preventDefault(); e.clipboardData.setData('text/plain', gCopyText()); });
    document.addEventListener('paste', function (e) { if (!gOn()) return; e.preventDefault(); gPaste(e.clipboardData.getData('text/plain')); });
    if (window.matchMedia) { var mq = window.matchMedia('(max-width:759px)'); var re = function () { if (active) render(); }; if (mq.addEventListener) mq.addEventListener('change', re); }
  }
  function gOn() {
    if (!active || !isDesk() || !list || !list.querySelector('#ktg') || G.edit || !G.b) return false;
    var ae = document.activeElement; if (ae && ae.closest && ae.closest('input,textarea,select,[contenteditable]')) return false;
    if (!editor.hidden && editor.contains(ae)) return false;
    var sel = window.getSelection && String(window.getSelection()); return !sel;
  }
  function gCopyToClipboard() { var txt = gCopyText(); try { navigator.clipboard.writeText(txt); } catch (e) {} }
  async function reload(silent) {
    if (loading || writing || G.pend || G.edit) return;   // never under a change that is still saving or being typed
    loading = true; var requestedRevision = revision;
    try {
      var result = await api('list'); if (requestedRevision !== revision) return; setData(result); render();
      if (!silent) error.textContent = '';
    } catch (err) { error.textContent = (window.kl ? kl("לא ניתן לרענן את המשימות. נסה שוב באמצעות כפתור הרענון.","tasks") : "לא ניתן לרענן את המשימות. נסה שוב באמצעות כפתור הרענון."); }
    finally { loading = false; if (requestedRevision !== revision && !writing) reload(true); }
  }
  function lock(on) {
    writing = on; if (on) revision++;
    root.querySelectorAll('button,input,select,textarea').forEach(function (node) { node.disabled = on; });
  }
  async function mutate(task, changes) {
    lock(true); error.textContent = '';
    try { await api('save', Object.assign({}, task, changes)); }
    catch (err) { error.textContent = message(err); }
    finally { lock(false); await reload(true); }
  }
  function saveStatus(task,status) { return mutate(task,{status:status}); }
  function hideEditor(after) {
    function finish() {
      clearTimeout(motionTimer); editor.style.transform = ''; editor.style.transition = '';
      editor.hidden = true; draft = null;
      if (lastFocus && lastFocus.isConnected) lastFocus.focus();
      if (after) after();
    }
    if (window.matchMedia && window.matchMedia('(max-width:759px)').matches && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      editor.getBoundingClientRect(); editor.style.transition = 'transform 200ms cubic-bezier(.2,.7,.3,1)';
      editor.style.transform = 'translateY(100%)'; motionTimer = setTimeout(finish, 210);
    } else finish();
  }
  function guardExit(action) {
    if (writing) return;
    if (!draft || !dirty()) { action(); return; }
    pendingExit = action; leaveDialog.showModal(); leaveDialog.querySelector('.kt-stay').focus();
  }
  function closeEditor() { guardExit(function () { hideEditor(); }); }
  function fields() {
    return {
      id: draft.id, version: draft.version,
      title: editor.querySelector('[name=title]').value.trim(),
      description: editor.querySelector('[name=description]').value,
      owner: editor.querySelector('[name=owner]').value,
      due: draft.due || null,
      period: editor.querySelector('[name=period]').value,
      starred: editor.querySelector('[name=starred]').getAttribute('aria-pressed') === 'true',
      status: editor.querySelector('[name=status]').value
    };
  }
  function dirty() {
    if (!draft) return false;
    var current = fields();
    return ['title', 'description', 'owner', 'period', 'starred', 'status'].some(function (key) { return current[key] !== draft[key]; });
  }
  function field(label, node, name) {
    var wrapper = element('label', 'kt-field', window.kl ? kl(label,'tasks') : label); node.name = name;
    wrapper.appendChild(node); return wrapper;
  }
  function openEditor(task) {
    if (writing) return;
    if (draft && dirty()) { guardExit(function () { draft = null; openEditor(task); }); return; }
    clearTimeout(motionTimer); editor.style.transform = ''; editor.style.transition = '';
    lastFocus = document.activeElement;
    draft = task ? Object.assign({}, task) : { id: crypto.randomUUID(), version: 0, title: '', description: '', owner: '', due: null, period: currentPeriod(), starred: false, status: 'open' };
    editor.replaceChildren(); editor.hidden = false;
    // computer: if the editor runs below the screen, scroll so its Save button is in view
    if (!(window.matchMedia && window.matchMedia('(max-width:759px)').matches)) setTimeout(function () {
      var r = editor.getBoundingClientRect(); if (r.bottom > window.innerHeight - 8) window.scrollBy({ top: Math.min(r.top - 14, r.bottom - window.innerHeight + 14), behavior: 'smooth' });
    }, 0);
    var heading = element('div', 'kt-editor-head');
    var remove = task ? button('', 'kt-delete', async function () {
      if (!(await askDelete(draft.title))) return;
      await submit('delete');
    }) : element('span', 'kt-header-space');
    if (task) {
      remove.setAttribute('aria-label', (window.kl ? kl("מחיקת משימה","tasks") : "מחיקת משימה"));
      remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>';
    } else remove.setAttribute('aria-hidden', 'true');
    heading.append(remove, element('h2', '', window.kl ? kl('עריכת משימה','tasks') : (window.kl ? kl("עריכת משימה","tasks") : "עריכת משימה")), button('×', 'kt-close', closeEditor));
    heading.lastChild.setAttribute('aria-label', (window.kl ? kl("סגירת עריכת משימה","tasks") : "סגירת עריכת משימה")); editor.appendChild(heading);
    var form = element('form', 'kt-form');
    var title = element('input'); title.required = true; title.maxLength = 200; title.value = draft.title;
    var owner = select(ownerNames, 'אחראי'); owner.value = draft.owner;
    var period = select(periods, 'תקופה'); period.value=draft.period;
    var starred = button('', 'kt-important', function () {
      setImportant(starred.getAttribute('aria-pressed') !== 'true');
      starred.dispatchEvent(new Event('input', { bubbles: true }));
    });
    starred.name = 'starred';
    function setImportant(on) {
      starred.setAttribute('aria-pressed', String(on));
      starred.textContent = (on ? '★ ' : '☆ ') + (window.kl ? kl('משימה חשובה','tasks') : 'משימה חשובה');
    }
    setImportant(!!draft.starred);
    var status = select(statusNames, 'סטטוס'); status.value = draft.status;
    var description = element('textarea'); description.rows = 4; description.maxLength = 5000; description.value = draft.description;
    var body = element('div', 'kt-editor-body'), details = element('div', 'kt-details');
    var content = element('div', 'kt-details-content');
    content.append(field('שם המשימה', title, 'title'), field('אחראי', owner, 'owner'), field('תקופה', period, 'period'),
      field('סטטוס', status, 'status'), starred, field('תיאור', description, 'description'));
    details.appendChild(content); body.appendChild(details); form.appendChild(body);
    var footer = element('div', 'kt-editor-footer');
    var state = element('div', 'kt-draft-state'); state.setAttribute('role', 'status');
    var errBox = element('p', 'kt-error'); errBox.setAttribute('role', 'alert'); footer.append(state, errBox);
    var actions = element('div', 'kt-editor-actions');
    var save = button('Save and exit', 'btn primary'); save.type = 'submit'; actions.appendChild(save);
    saveEditor = function () { form.requestSubmit(); };
    footer.appendChild(actions); form.appendChild(footer); editor.appendChild(form);
    form.addEventListener('input', function () { state.textContent = dirty() ? 'Unsaved changes' : ''; });
    form.addEventListener('change', function () { state.textContent = dirty() ? 'Unsaved changes' : ''; });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (!title.value.trim()) { title.setCustomValidity((window.kl ? kl("יש למלא שם משימה.","tasks") : "יש למלא שם משימה.")); title.reportValidity(); return; }
      title.setCustomValidity(''); await submit('save');
    });
    title.addEventListener('input', function () { title.setCustomValidity(''); });
    async function submit(action) {
      var payload = fields();
      if (action === 'save' && task && !dirty()) { var next = pendingExit; pendingExit = null; if (next) { draft = null; next(); } else hideEditor(); return; }
      lock(true); errBox.textContent = ''; save.textContent = (window.kl ? kl("Saving…","tasks") : "Saving…");
      try {
        await api(action, payload);
        var next = pendingExit; pendingExit = null; error.textContent = ''; if (next) { draft = null; next(); } else hideEditor();
      } catch (err) { errBox.textContent = message(err); }
      finally { lock(false); save.textContent = (window.kl ? kl("Save and exit","tasks") : "Save and exit"); await reload(true); }
    }
    heading.lastChild.focus();
  }
  function mount() {
    var style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/v2/tasks.css'; document.head.appendChild(style);
    var nav = button('', '', function () { host.showSection('tasks'); }); nav.id = 's-tasks'; nav.title = 'משימות';
    nav.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="m7 9 2 2 4-4M7 16h10"/></svg><span>משימות</span>';
    document.getElementById('sect').insertBefore(nav, document.getElementById('sect-ev'));
    root = element('section', 'kt-root'); root.id = 'kai-tasks'; root.lang = window.KaiLocale && KaiLocale.enabled ? KaiLocale.lang('tasks') : 'he'; root.dir = root.lang === 'he' ? 'rtl' : 'ltr'; root.hidden = true;
    if (window.KaiLocale && KaiLocale.enabled) nav.querySelector('span').textContent = kl('Tasks','tasks');   // the menu button speaks the module's language
    root.setAttribute('aria-label', (window.kl ? kl("משימות","tasks") : "משימות"));
    var header = element('div', 'kt-header');
    var progress=element('div','kt-progress-summary'); progressText=element('span');progressBar=element('progress');progressBar.setAttribute('aria-label',(window.kl ? kl("התקדמות המשימות","tasks") : "התקדמות המשימות"));progress.append(progressText,progressBar);
    // tabs by status: Open (everything not done yet) · In progress · Done · All – each with its count
    var tabs=element('div','kt-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label',L('סינון לפי סטטוס'));
    [['active','פתוחות'],['progress','בטיפול'],['done','הושלמו'],['all','הכול']].forEach(function(v){var b=button(v[1],'kt-tab',function(){stTab=v[0];render();});b.dataset.st=v[0];b.appendChild(element('b'));tabButtons.push(b);tabs.appendChild(b);});
    header.append(element('h1', '', window.kl ? kl('משימות','tasks') : (window.kl ? kl("משימות","tasks") : "משימות")), tabs, progress, button('+ הוספת משימה', 'btn primary kt-add-top', function () { openEditor(); }));
    viewButtons=[];
    var toolbar = element('div', 'kt-toolbar');
    search = element('input'); search.type = 'search'; search.placeholder = window.kl ? kl('חיפוש משימה','tasks') : 'חיפוש משימה'; search.setAttribute('aria-label', (window.kl ? kl("חיפוש משימה","tasks") : "חיפוש משימה"));
    ownerFilter = select({ '': 'אחראי: הכול', planner: 'נועם', couple: 'הזוג', mine: 'שלי' }, 'סינון לפי אחראי');
    var pOpts = { '': 'תקופה: הכול' }; Object.keys(periods).forEach(function (k) { pOpts[k] = periods[k]; });
    periodFilter = select(pOpts, 'סינון לפי תקופה');
    starButton = button('★ חשובות', 'btn kt-staronly', function () { starOnly = !starOnly; render(); });
    var colsBtn = button('עמודות', 'btn kt-cols', function (e) { e.stopPropagation(); gColumnsMenu(colsBtn); });
    toolbar.append(search, periodFilter, ownerFilter, starButton, colsBtn, button('רענון', 'btn', function () { reload(); }));
    search.addEventListener('input', render); ownerFilter.addEventListener('change', render); periodFilter.addEventListener('change', render);
    error = element('p', 'kt-error'); error.setAttribute('role', 'alert');
    var layout = element('div', 'kt-layout'); var table = element('div', 'kt-table');
    list = element('div', 'kt-list'); table.appendChild(list);
    table.appendChild(button('+ הוספת משימה', 'kt-addrow', function () { openEditor(); }));   // computer: add a task from the end of the list
    editor = element('aside', 'kt-editor'); editor.hidden = true; editor.setAttribute('aria-label', (window.kl ? kl("עריכת משימה","tasks") : "עריכת משימה"));
    layout.append(table, editor); root.append(header, toolbar, error, layout); document.querySelector('main.wrap').appendChild(root);
    leaveDialog = element('dialog', 'kt-leave');
    leaveDialog.setAttribute('aria-label', (window.kl ? kl("Unsaved changes","tasks") : "Unsaved changes"));
    leaveDialog.append(element('h2', '', (window.kl ? kl("Unsaved changes","tasks") : "Unsaved changes")), element('p', '', (window.kl ? kl("Save your task changes before leaving?","tasks") : "Save your task changes before leaving?")),
      button('Save and exit', 'btn primary', function () { leaveDialog.close(); saveEditor(); }),
      button('Continue editing', 'btn kt-stay', function () { pendingExit = null; leaveDialog.close(); }),
      button('Exit without saving', 'btn', function () { var next = pendingExit; pendingExit = null; leaveDialog.close(); draft = null; if (next) next(); }));
    leaveDialog.addEventListener('cancel', function () { pendingExit = null; });
    root.appendChild(leaveDialog);
    // "Delete this task?" in the same style as "Unsaved changes" (instead of the browser's own box)
    deleteDialog = element('dialog', 'kt-leave kt-del');
    deleteDialog.setAttribute('aria-label', L('Delete this task?'));
    var delText = element('p', '');
    deleteDialog.append(element('h2', '', L('Delete this task?')), delText,
      button(L('Delete task'), 'btn kt-del-yes', function () { deleteDialog.close('yes'); }),
      button(L('Cancel'), 'btn kt-stay', function () { deleteDialog.close('no'); }));
    askDelete = function (title) {
      delText.textContent = '“' + (title || '') + '” ' + L('will be deleted for you and the couple. This can’t be undone.');
      return new Promise(function (done) {
        deleteDialog.returnValue = '';
        deleteDialog.addEventListener('close', function once() { deleteDialog.removeEventListener('close', once); done(deleteDialog.returnValue === 'yes'); });
        deleteDialog.showModal(); deleteDialog.querySelector('.kt-stay').focus();
      });
    };
    root.appendChild(deleteDialog);
    var pull = null, pullClickUntil = 0;
    editor.addEventListener('click', function (e) { if (Date.now() < pullClickUntil) { e.preventDefault(); e.stopImmediatePropagation(); pullClickUntil = 0; } }, true);
    editor.addEventListener('touchstart', function (e) {
      var body = editor.querySelector('.kt-editor-body');
      if (writing || !body || body.scrollTop > 0 || e.touches.length !== 1 || e.target.closest('input,textarea,select,button,label')) return;
      clearTimeout(motionTimer); editor.style.transition = ''; pull = { x:e.touches[0].clientX, y:e.touches[0].clientY, dy:0 };
    }, {passive:true});
    editor.addEventListener('touchmove', function (e) {
      if (!pull) return;
      var body = editor.querySelector('.kt-editor-body'), dy = e.touches.length === 1 ? e.touches[0].clientY-pull.y : -1;
      if (dy <= 0 || body.scrollTop > 0 || Math.abs(e.touches[0].clientX-pull.x)>dy) { pull=null; editor.style.transform=''; return; }
      pull.dy=dy; if (e.cancelable) e.preventDefault(); editor.style.transform='translateY('+Math.min(dy*.65,180)+'px)';
    }, {passive:false});
    function release(cancel) {
      if (!pull) return; var dismiss=!cancel && pull.dy>=100; if (pull.dy > 10) pullClickUntil = Date.now()+400; pull=null;
      if (dismiss && !dirty()) { closeEditor(); return; }
      editor.style.transition='transform 200ms ease-out'; editor.style.transform='translateY(0)';
      motionTimer=setTimeout(function(){editor.style.transition='';editor.style.transform='';},210);
      if (dismiss) closeEditor();
    }
    editor.addEventListener('touchend',function(){release(false);},{passive:true});
    editor.addEventListener('touchcancel',function(){release(true);},{passive:true});

    window.KaiTasks = {
      setSection: function (name) {
        active = name === 'tasks'; root.hidden = !active; nav.classList.toggle('on', active);
        if (active) { history.replaceState(null, '', '#tasks'); reload(); }
        else if (draft) { editor.hidden = true; draft = null; }
        if (!active) gMenuClose();
      },
      counts: function () { return { done: tasks.filter(function (t) { return t.status === 'done'; }).length, total: tasks.length,
        next: tasks.filter(function (t) { return t.status !== 'done' && (t.starred || t.important); }).map(function (t) { return t.title; }) }; },
      reload: function () { return reload(); },
      canLeave: function (after) {
        if (writing) return false;
        if (!draft || !dirty()) return true;
        if (after) { guardExit(function () { hideEditor(after); }); return false; }
        return window.confirm('לצאת מהמשימות בלי לשמור את השינויים?');
      }
    };
    document.getElementById('sect').hidden = false;
    gWire();
    render();
    if (location.hash === '#tasks') host.showSection('tasks');
    setInterval(function () { if (active && !document.hidden) reload(true); }, 15000);
    window.addEventListener('focus', function () { if (active) reload(true); });
    window.addEventListener('beforeunload', function (event) {
      if (writing || dirty()) { event.preventDefault(); event.returnValue = ''; }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && active && !editor.hidden && !writing && !leaveDialog.open) { event.preventDefault(); closeEditor(); }
    });
  }
  async function start() {
    if (!host.isReady()) return;
    observer.disconnect();
    try { var result = await api('list'); setData(result); mount(); }
    catch (err) { console.warn('Tasks pilot unavailable', err.message); }
  }
  var observer = new MutationObserver(start);
  observer.observe(document.getElementById('app'), { attributes: true, attributeFilter: ['hidden'] });
  start();
})();
