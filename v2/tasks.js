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
    list.classList.toggle('ktg-on', isDesk() && !!gMake());
    if (isDesk() && gMake()) { grid.draw(shown); return; }   // computer: the table (like the guest list)
    var head=element('div','kt-colhead');head.append(element('span'),element('span','',L('משימה')),element('span','',L('מתי')),element('span','',L('אחראי')),element('span','',L('סטטוס')),element('span'));list.appendChild(head);
    shown.forEach(function(t){list.appendChild(taskRow(t));});
  }

  // ---------- Computer: the tasks as a table that works like the guest list (03/12/2026) ----------
  // The table itself is the shared engine (kai-grid.js, 06/12/2026); here only what is special to tasks.
  var isDesk = function () { return !(window.matchMedia && window.matchMedia('(max-width:759px)').matches); };
  var grid = null;
  function gById(id) { for (var i = 0; i < tasks.length; i++) if (String(tasks[i].id) === String(id)) return tasks[i]; return null; }
  function gOpts(o) { return function () { var r = {}; Object.keys(o).forEach(function (k) { r[k] = L(o[k]); }); return r; }; }
  function gMake() {
    if (grid || !window.KaiTable) return grid;
    var cur = function () { return currentPeriod(); };
    grid = KaiTable.create({
      host: list, dirEl: root, tableId: 'ktg', store: 'kai-tasks',
      words: root.dir === 'rtl' ? { sortAZ: 'מיון א → ת', sortZA: 'מיון ת → א', filter: 'סינון…', search: 'חיפוש…', selectAll: 'בחירת הכול', clear: 'ניקוי', apply: 'החלה', cancel: 'ביטול',
        freeze: 'הקפאה עד העמודה הזו', unfreeze: 'ביטול הקפאה', hide: 'הסתרת העמודה', all: 'הכול', newView: '+ תצוגה חדשה', viewName: 'שם התצוגה', save: 'שמירה',
        deleteView: 'מחיקת התצוגה', updateView: 'שמירת השינויים בתצוגה', empty: '(ריק)', only: 'רק זה' } : undefined,
      cols: [
        { k: 'done', t: '✓', w: 44, type: 'check', menuLabel: L('הושלם') },
        { k: 'title', t: L('משימה'), w: 300, type: 'text', required: true, maxLen: 200, requiredMsg: L('יש למלא שם משימה.'), fixed: true },
        { k: 'description', t: L('תיאור'), type: 'text', maxLen: 5000 },
        { k: 'period', t: L('מתי'), w: 220, type: 'select', opts: gOpts(periods),
          cell: function (t, td, box) { box.textContent = L(periods[t.period] || ''); if (t.period === cur()) td.classList.add('kt-now'); } },
        { k: 'owner', t: L('אחראי'), w: 120, type: 'select', opts: gOpts(ownerNames) },
        { k: 'status', t: L('סטטוס'), w: 120, type: 'select', opts: gOpts(statusNames),
          cell: function (t, td, box) { box.appendChild(element('span', 'kt-col-status kt-st-' + t.status, L(statusNames[t.status] || ''))); } },
        { k: 'starred', t: '★', w: 48, type: 'star', menuLabel: L('חשובות') }
      ],
      rows: function () { return tasks; },
      raw: function (t, k) { return k === 'done' ? t.status === 'done' : t[k]; },
      change: function (t, k, v) { var ch = {}; if (k === 'done') ch.status = v ? 'done' : (t.status === 'done' ? 'open' : t.status); else ch[k] = v; return ch; },
      save: function (t) { return api('save', Object.assign({}, t)).then(function (res) { if (res && res.task) t.version = res.task.version; }); },
      fail: function (err) { error.textContent = err && err.message ? message(err) : ''; },
      done: function (failed) { document.dispatchEvent(new Event('kai-tasks-changed')); if (failed) reload(true); },
      rowClass: function (t) { return t.status === 'done' ? 'kt-done' : ''; },
      sortVal: function (t, k) { return k === 'period' ? Object.keys(periods).indexOf(t.period) : undefined; },
      order: function (x, y) { var o = Object.keys(periods); return o.indexOf(x.period) - o.indexOf(y.period); },
      open: function (t) { openEditor(t); },
      active: function () { return active && isDesk() && !writing; },
      blocked: function () { return (!editor.hidden && editor.contains(document.activeElement)) || leaveDialog.open || (deleteDialog && deleteDialog.open); },
      redraw: function () { render(); },
      menu: function (ids, t) {
        var n = ids.length;
        return [
          { t: L('פתיחת המשימה'), run: function () { if (t) openEditor(t); } },
          { t: L('+ הוספת משימה'), run: function () { openEditor(); } }, '-',
          { t: n > 1 ? L('סימון כהושלמו') + ' (' + n + ')' : L('סימון כהושלמה'), run: function () { grid.apply(ids.map(function (x) { return { id: x, ch: { status: 'done' } }; })); } },
          { t: L('פתיחה מחדש'), run: function () { grid.apply(ids.map(function (x) { return { id: x, ch: { status: 'open' } }; })); } },
          { t: L('סימון כחשובה'), run: function () { var on = !ids.every(function (x) { var y = gById(x); return y && y.starred; }); grid.apply(ids.map(function (x) { return { id: x, ch: { starred: on } }; })); } }, '-',
          { t: L('העתקה'), run: function () { grid.copy(); } }, '-',
          { t: n > 1 ? L('מחיקת משימות') + ' (' + n + ')' : L('מחיקת משימה'), cls: 'kg-del', run: function () { gDelete(ids); } }
        ];
      }
    });
    if (window.matchMedia) { var mq = window.matchMedia('(max-width:759px)'); if (mq.addEventListener) mq.addEventListener('change', function () { if (active) render(); }); }
    return grid;
  }
  async function gDelete(ids) {
    if (!ids.length) return;
    var first = gById(ids[0]); if (!first) return;
    if (!(await askDelete(ids.length === 1 ? first.title : ids.length + ' ' + L('משימות')))) return;
    ids.forEach(function (id) {
      var t = gById(id); if (!t) return; var snap = Object.assign({}, t);
      tasks = tasks.filter(function (x) { return x.id !== t.id; });
      grid.queue(id, function () { return api('delete', snap); });
    });
    grid.unselect(); render();
  }
  async function reload(silent) {
    if (loading || writing || (grid && grid.busy())) return;   // never under a change that is still saving or being typed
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
    var colsBtn = button('עמודות', 'btn kt-cols', function (e) { e.stopPropagation(); if (gMake()) grid.columnsMenu(colsBtn); });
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
        if (!active && grid) grid.closeMenu();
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
    try {
      // the shared table engine (computer) – loaded once, before the first draw
      if (!window.KaiTable) await new Promise(function (res) { var g = document.createElement('link'); g.rel = 'stylesheet'; g.href = '/v2/kai-grid.css'; document.head.appendChild(g);
        var sc = document.createElement('script'); sc.src = '/v2/kai-grid.js'; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
      var result = await api('list'); setData(result); mount();
    }
    catch (err) { console.warn('Tasks pilot unavailable', err.message); }
  }
  var observer = new MutationObserver(start);
  observer.observe(document.getElementById('app'), { attributes: true, attributeFilter: ['hidden'] });
  start();
})();
