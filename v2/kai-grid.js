/* KAI shared table engine (06/12/2026).
   One table that works like the guest list: click a cell to select it (Shift / drag for a range, the row number for whole rows),
   double-click, Enter or just type to edit, arrows / Tab / Enter to move, Delete to clear, Ctrl+C / Ctrl+V, Ctrl+Z / Ctrl+Y,
   a menu on right-click, click a heading to sort, drag a heading's edge to resize, a "Columns" menu to show or hide.
   Each change is applied at once and saved in the background, one save after another per row.
   A screen only describes its columns and how a row saves: KaiGrid.create({ ... }) – see the options below. */
(function () {
  'use strict';
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function create(o) {
    // o.host: where the table goes · o.dirEl: element whose dir / lang the table follows · o.tableId · o.store: prefix for remembered widths / hidden columns
    // o.cols: [{ k, t: heading, w: px (none = takes the rest), type: 'text'|'select'|'check'|'star'|'view', opts(): {value: label},
    //            maxLen, required, cell(row, td, box): custom drawing, menuLabel, fixed: true = cannot be hidden }]
    // o.rows(): every row (for lookups and the default order) · o.id(row) · o.raw(row, k) · o.change(row, k, value) → {field: value}
    // o.save(row) → Promise (the screen updates versions itself) · o.done(failed) after the last save · o.fail(err)
    // o.rowClass(row) · o.menu(ids, row) → items ('-' or {t, run, cls}) · o.open(row) on double-click of a row number
    // o.active() → keys and copy / paste only while true · o.blocked() → true while a dialog or side panel has the focus
    // o.sortVal(row, k) → value to sort on (optional) · o.order(a, b) → the order when no heading is chosen · o.redraw() → the screen draws again
    var G = { sort: null, a: null, b: null, edit: null, undo: [], redo: [], rows: [], cols: [], menu: null, pend: 0, queues: {}, failed: false };
    var host = o.host, P = o.store || 'kai-grid';
    function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(P + '-' + k) || 'null'); localStorage.setItem(P + '-' + k, JSON.stringify(v)); } catch (e) { return null; } }
    G.widths = store('widths') || {}; G.hidden = store('hidden') || [];
    var id = o.id || function (r) { return r.id; };
    var raw = o.raw || function (r, k) { return r[k]; };
    var change = o.change || function (r, k, v) { var c = {}; c[k] = v; return c; };
    function col(k) { for (var i = 0; i < o.cols.length; i++) if (o.cols[i].k === k) return o.cols[i]; return null; }
    function byId(x) { var R = o.rows(); for (var i = 0; i < R.length; i++) if (String(id(R[i])) === String(x)) return R[i]; return null; }
    function rtl() { return (o.dirEl || host).closest('[dir]') ? (o.dirEl || host).closest('[dir]').dir === 'rtl' : false; }
    function table() { return host.querySelector('table.kg'); }
    function text(r, k) {
      var c = col(k), v = raw(r, k);
      if (c.type === 'check' || c.type === 'star') return v ? 'TRUE' : 'FALSE';
      if (c.type === 'select') return (c.opts()[v] || '');
      if (c.text) return c.text(r);
      return String(v == null ? '' : v);
    }
    function parse(k, t) {   // pasted or typed text → the stored value (undefined = not valid here)
      var c = col(k), x = String(t == null ? '' : t).trim();
      if (c.type === 'view') return undefined;
      if (c.type === 'check' || c.type === 'star') return /^(true|1|yes|✓|★|v|x|כן)$/i.test(x);
      if (c.type === 'select') { var O = c.opts(), hit; Object.keys(O).forEach(function (key) { var lab = String(O[key]); if (x === key || x === lab || x.toLowerCase() === lab.toLowerCase()) hit = key; }); return hit; }
      if (c.required) return x ? x.slice(0, c.maxLen || 5000) : undefined;
      return String(t == null ? '' : t).slice(0, c.maxLen || 5000);
    }
    function queue(key, fn) {
      G.pend++;
      G.queues[key] = (G.queues[key] || Promise.resolve()).then(fn)
        .catch(function (err) { G.failed = true; if (o.fail) o.fail(err); })
        .then(function () { G.pend--; if (!G.pend) { var f = G.failed; G.failed = false; if (o.done) o.done(f); } });
    }
    function save(x) { queue(x, function () { var r = byId(x); if (r) return o.save(r); }); }
    // items: [{ id, ch: {field: value} }]. Kept for Ctrl+Z unless quiet.
    function apply(items, quiet) {
      var step = [];
      items.forEach(function (it) {
        var r = byId(it.id); if (!r) return;
        var before = {}, changed = false;
        Object.keys(it.ch).forEach(function (f) { before[f] = r[f]; if (r[f] !== it.ch[f]) changed = true; });
        if (!changed) return;
        step.push({ id: it.id, before: before, after: Object.assign({}, it.ch) });
        Object.assign(r, it.ch); save(it.id);
      });
      if (step.length && !quiet) { G.undo.push(step); if (G.undo.length > 50) G.undo.shift(); G.redo = []; }
      if (step.length) o.redraw();
      return step;
    }
    function undo(redo) {
      var step = (redo ? G.redo : G.undo).pop(); if (!step) return;
      apply(step.filter(function (x) { return byId(x.id); }).map(function (x) { return { id: x.id, ch: redo ? x.after : x.before }; }), true);
      (redo ? G.undo : G.redo).push(step);
    }
    function idx(p) { return p ? { r: G.rows.indexOf(String(p.id)), c: G.cols.indexOf(p.k) } : { r: -1, c: -1 }; }
    function rect() {
      if (!G.a || !G.b) return null; var A = idx(G.a), B = idx(G.b);
      if (A.r < 0 || B.r < 0 || A.c < 0 || B.c < 0) return null;
      return { r0: Math.min(A.r, B.r), r1: Math.max(A.r, B.r), c0: Math.min(A.c, B.c), c1: Math.max(A.c, B.c) };
    }
    function tdOf(x, k) { var t = table(); return t && t.querySelector('tr[data-id="' + CSS.escape(String(x)) + '"] td[data-k="' + k + '"]'); }
    function paint() {
      var t = table(); if (!t) return;
      t.querySelectorAll('.sel,.act,.selh').forEach(function (n) { n.classList.remove('sel', 'act', 'selh'); });
      var R = rect(); if (!R) return;
      for (var r = R.r0; r <= R.r1; r++) {
        var tr = t.querySelector('tr[data-id="' + CSS.escape(G.rows[r]) + '"]'); if (!tr) continue;
        if (R.c0 === 0 && R.c1 === G.cols.length - 1) tr.querySelector('td.chk').classList.add('selh');
        for (var c = R.c0; c <= R.c1; c++) { var td = tr.querySelector('td[data-k="' + G.cols[c] + '"]'); if (td) td.classList.add(R.r0 === R.r1 && R.c0 === R.c1 ? 'act' : 'sel'); }
      }
      var f = tdOf(G.b.id, G.b.k); if (f) f.classList.add('act');
      for (var c2 = R.c0; c2 <= R.c1; c2++) { var th = t.querySelector('th[data-k="' + G.cols[c2] + '"]'); if (th) th.classList.add('selh'); }
    }
    function show() {   // keep the selected cell on screen
      var td = G.b && tdOf(G.b.id, G.b.k); if (!td) return;
      var r = td.getBoundingClientRect(), top = 90;
      if (r.top < top) window.scrollBy(0, r.top - top); else if (r.bottom > window.innerHeight - 10) window.scrollBy(0, r.bottom - window.innerHeight + 10);
    }
    function go(r, c, extend) {
      r = Math.max(0, Math.min(G.rows.length - 1, r)); c = Math.max(0, Math.min(G.cols.length - 1, c));
      var p = { id: G.rows[r], k: G.cols[c] }; G.b = p; if (!extend) G.a = p; paint(); show();
    }
    function cells() { var R = rect(), out = []; if (!R) return out; for (var r = R.r0; r <= R.r1; r++) for (var c = R.c0; c <= R.c1; c++) out.push({ id: G.rows[r], k: G.cols[c] }); return out; }
    function selIds() { var R = rect(), out = []; if (!R) return out; for (var r = R.r0; r <= R.r1; r++) out.push(G.rows[r]); return out; }
    function editable(k) { var c = col(k); return c && (c.type === 'text' || c.type === 'select'); }
    function toggle(x, k) { var r = byId(x); if (r) apply([{ id: x, ch: change(r, k, !raw(r, k)) }]); }
    function startEdit(x, k, typed) {
      var r = byId(x), c = col(k), td = tdOf(x, k); if (!r || !td || !editable(k)) return;
      G.a = G.b = { id: String(x), k: k }; paint();
      var e;
      if (c.type === 'select') {
        e = el('select', 'cell'); var O = c.opts();
        Object.keys(O).forEach(function (key) { var op = el('option', '', O[key]); op.value = key; e.appendChild(op); });
        e.value = r[k] == null ? '' : r[k];
      } else { e = el('input', 'cell'); e.type = 'text'; e.maxLength = c.maxLen || 5000; e.value = typed != null ? typed : (r[k] || ''); }
      var box = td.querySelector('.c'); box.replaceChildren(e); G.edit = { id: x, k: k, el: e };
      e.focus(); if (typed == null && c.type === 'text') { try { e.setSelectionRange(e.value.length, e.value.length); } catch (z) {} }
      var over = false;
      function finish(keep, dr, dc) {
        if (over) return; over = true; G.edit = null;
        var v = e.value;
        if (keep && c.required && !String(v).trim()) { keep = false; if (o.fail) o.fail({ message: c.requiredMsg || '' }); }
        if (keep && String(v) !== String(r[k] == null ? '' : r[k])) apply([{ id: x, ch: change(r, k, c.type === 'text' ? (c.required ? String(v).trim() : v) : v) }]);
        else o.redraw();
        if (dr || dc) { var I = idx({ id: x, k: k }); go(I.r + (dr || 0), I.c + (dc || 0)); }
      }
      e.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); finish(true, ev.shiftKey ? -1 : 1, 0); }
        else if (ev.key === 'Tab') { ev.preventDefault(); finish(true, 0, ev.shiftKey ? -1 : 1); }
        else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); }
        ev.stopPropagation();
      });
      e.addEventListener('blur', function () { finish(true); });
      if (c.type === 'select') e.addEventListener('change', function () { finish(true); });
    }
    function copyText() {
      var R = rect(); if (!R) return '';
      var lines = [];
      for (var r = R.r0; r <= R.r1; r++) { var row = byId(G.rows[r]), out = []; for (var c = R.c0; c <= R.c1; c++) out.push(String(text(row, G.cols[c])).replace(/[\t\n]/g, ' ')); lines.push(out.join('\t')); }
      return lines.join('\n');
    }
    function paste(t) {
      var R = rect(); if (!R || G.edit) return;
      var rows = String(t).replace(/\r/g, '').replace(/\n$/, '').split('\n').map(function (l) { return l.split('\t'); });
      var one = rows.length === 1 && rows[0].length === 1, items = [];
      var r1 = one ? R.r1 : R.r0 + rows.length - 1;
      for (var r = R.r0; r <= Math.min(r1, G.rows.length - 1); r++) {
        var row = byId(G.rows[r]), ch = {};
        var c1 = one ? R.c1 : R.c0 + rows[r - R.r0].length - 1;
        for (var c = R.c0; c <= Math.min(c1, G.cols.length - 1); c++) {
          var k = G.cols[c], v = parse(k, one ? rows[0][0] : rows[r - R.r0][c - R.c0]);
          if (v !== undefined) Object.assign(ch, change(Object.assign({}, row, ch), k, v));
        }
        if (Object.keys(ch).length) items.push({ id: G.rows[r], ch: ch });
      }
      apply(items);
    }
    function clear() {   // Delete: empties the cells that may be empty (text that is not required, drop-downs with an empty choice)
      var items = []; cells().forEach(function (x) { var c = col(x.k);
        if ((c.type === 'text' && !c.required) || (c.type === 'select' && Object.prototype.hasOwnProperty.call(c.opts(), ''))) { var ch = {}; ch[x.k] = ''; items.push({ id: x.id, ch: ch }); } });
      apply(items);
    }
    function menu(x, y, items) {
      closeMenu();
      var m = el('div', 'exmenu kg-menu'); m.setAttribute('role', 'menu'); m.dir = rtl() ? 'rtl' : 'ltr';
      items.forEach(function (it) {
        if (it === '-') { m.appendChild(el('div', 'mm-sep')); return; }
        var b = el('button', it.cls || '', it.t); b.type = 'button'; b.setAttribute('role', 'menuitem');
        b.addEventListener('click', function () { closeMenu(); it.run(); }); m.appendChild(b);
      });
      document.body.appendChild(m);
      m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px';
      m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
      G.menu = m;
    }
    function closeMenu() { if (G.menu) { G.menu.remove(); G.menu = null; } }
    function columnsMenu(btn) {
      var r = btn.getBoundingClientRect();
      menu(rtl() ? r.left : r.right - 190, r.bottom + 4, o.cols.filter(function (c) { return !c.fixed; }).map(function (c) {
        var off = G.hidden.indexOf(c.k) >= 0;
        return { t: (off ? '☐ ' : '☑ ') + (c.menuLabel || c.t), run: function () {
          G.hidden = off ? G.hidden.filter(function (k) { return k !== c.k; }) : G.hidden.concat(c.k); store('hidden', G.hidden); o.redraw(); columnsMenu(btn);
        } };
      }));
    }
    function sorted(shown) {
      var s = G.sort, pos = {}; o.rows().forEach(function (r, i) { pos[id(r)] = i; });
      return shown.slice().sort(function (x, y) {
        var d = 0;
        if (s) {
          var a = o.sortVal ? o.sortVal(x, s.k) : raw(x, s.k), b = o.sortVal ? o.sortVal(y, s.k) : raw(y, s.k);
          if (typeof a === 'number' && typeof b === 'number') d = a - b;
          else if (typeof a === 'boolean' || typeof b === 'boolean') d = (a ? 1 : 0) - (b ? 1 : 0);
          else d = String(o.sortVal ? a : text(x, s.k)).localeCompare(String(o.sortVal ? b : text(y, s.k)), (o.dirEl || host).closest('[lang]') ? (o.dirEl || host).closest('[lang]').lang : undefined, { numeric: true });
          d *= s.dir;
        }
        return d || (o.order ? o.order(x, y) : 0) || (pos[id(x)] - pos[id(y)]);
      });
    }
    function draw(shown) {
      var cols = o.cols.filter(function (c) { return c.fixed || G.hidden.indexOf(c.k) < 0; });
      shown = sorted(shown);
      G.rows = shown.map(function (r) { return String(id(r)); }); G.cols = cols.map(function (c) { return c.k; });
      var wrap = el('div', 'kg-wrap'), t = el('table', 'kg'); if (o.tableId) t.id = o.tableId;
      var cg = el('colgroup'); cg.appendChild(el('col')).style.width = '52px';
      cols.forEach(function (c) { var cc = el('col'); if (G.widths[c.k] || c.w) cc.style.width = (G.widths[c.k] || c.w) + 'px'; cc.dataset.k = c.k; cg.appendChild(cc); });
      t.appendChild(cg);
      var thead = el('thead'), hr = el('tr'), corner = el('th', 'chk corner'); corner.appendChild(el('span', 'rn', '#')); hr.appendChild(corner);
      cols.forEach(function (c) {
        var th = el('th'); th.dataset.k = c.k;
        var b = el('button', '', c.t + (G.sort && G.sort.k === c.k ? (G.sort.dir > 0 ? ' ↑' : ' ↓') : '')); b.type = 'button';
        b.addEventListener('click', function () { G.sort = G.sort && G.sort.k === c.k ? (G.sort.dir > 0 ? { k: c.k, dir: -1 } : null) : { k: c.k, dir: 1 }; o.redraw(); });
        th.appendChild(b);
        if (c.type !== 'check' && c.type !== 'star') { var rz = el('span', 'rz'); rz.addEventListener('mousedown', function (e) { resize(e, c, th); }); th.appendChild(rz); }
        hr.appendChild(th);
      });
      thead.appendChild(hr); t.appendChild(thead);
      var tbody = el('tbody');
      shown.forEach(function (r, i) {
        var tr = el('tr', o.rowClass ? o.rowClass(r) : ''); tr.dataset.id = id(r);
        var num = el('td', 'chk'); num.appendChild(el('span', 'rn', String(i + 1))); tr.appendChild(num);
        cols.forEach(function (c) {
          var td = el('td', c.type === 'check' || c.type === 'star' ? 'al-c' : ''); td.dataset.k = c.k;
          var box = el('div', 'c'), v = raw(r, c.k);
          if (c.cell) c.cell(r, td, box);
          else if (c.type === 'check') { var cb = el('span', 'kg-box' + (v ? ' on' : '')); cb.setAttribute('role', 'checkbox'); cb.setAttribute('aria-checked', String(!!v)); box.appendChild(cb); }
          else if (c.type === 'star') { box.appendChild(el('span', 'kg-star' + (v ? ' on' : ''), v ? '★' : '☆')); }
          else box.textContent = text(r, c.k);
          td.appendChild(box); tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      t.appendChild(tbody); wrap.appendChild(t); host.appendChild(wrap);
      paint();
    }
    function resize(e, c, th) {
      e.preventDefault(); e.stopPropagation();
      var cc = table().querySelector('col[data-k="' + c.k + '"]'), x0 = e.clientX, w0 = th.getBoundingClientRect().width, R = rtl();
      th.querySelector('.rz').classList.add('on');
      function move(ev) { var w = Math.max(60, Math.round(w0 + (R ? x0 - ev.clientX : ev.clientX - x0))); cc.style.width = w + 'px'; G.widths[c.k] = w; }
      function up() { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); store('widths', G.widths); var z = th.querySelector('.rz'); if (z) z.classList.remove('on'); }
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    }
    function on() {
      if (!o.active() || !table() || G.edit || !G.b) return false;
      var ae = document.activeElement; if (ae && ae.closest && ae.closest('input,textarea,select,[contenteditable]')) return false;
      if (o.blocked && o.blocked()) return false;
      return !String(window.getSelection ? window.getSelection() : '');
    }
    // ---- wiring (once) ----
    host.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || !table()) return;
      var td = e.target.closest('table.kg tbody td'); if (!td || !host.contains(td)) return;
      var x = td.parentNode.dataset.id;
      if (G.edit && G.edit.el.contains(e.target)) return;
      if (td.classList.contains('chk')) {   // the row number: whole rows
        e.preventDefault(); var last = G.cols.length - 1;
        if (e.shiftKey && G.a) G.b = { id: x, k: G.cols[last] }; else { G.a = { id: x, k: G.cols[0] }; G.b = { id: x, k: G.cols[last] }; }
        paint(); return;
      }
      var k = td.dataset.k; if (!k) return;
      if (e.target.closest('.kg-box,.kg-star') && !e.shiftKey) { e.preventDefault(); G.a = G.b = { id: x, k: k }; paint(); toggle(x, k); return; }
      if (e.target.closest('a')) return;   // a link inside a cell keeps working
      e.preventDefault(); if (document.activeElement && document.activeElement !== document.body && !host.contains(document.activeElement)) document.activeElement.blur();
      if (e.shiftKey && G.a) G.b = { id: x, k: k }; else G.a = G.b = { id: x, k: k };
      paint();
      function over(ev) { var t2 = ev.target.closest && ev.target.closest('table.kg tbody td[data-k]'); if (t2 && host.contains(t2)) { G.b = { id: t2.parentNode.dataset.id, k: t2.dataset.k }; paint(); } }
      function up() { document.removeEventListener('mouseover', over); document.removeEventListener('mouseup', up); }
      document.addEventListener('mouseover', over); document.addEventListener('mouseup', up);
    });
    host.addEventListener('dblclick', function (e) {
      var td = e.target.closest('table.kg tbody td'); if (!td) return;
      var x = td.parentNode.dataset.id;
      if (td.classList.contains('chk')) { var r = byId(x); if (r && o.open) o.open(r); return; }
      if (editable(td.dataset.k)) startEdit(x, td.dataset.k);
    });
    host.addEventListener('contextmenu', function (e) {
      var td = e.target.closest('table.kg tbody td'); if (!td || !o.menu) return;
      e.preventDefault();
      var x = td.parentNode.dataset.id, k = td.dataset.k || G.cols[0];
      if (selIds().indexOf(x) < 0) { G.a = G.b = { id: x, k: k }; paint(); }
      menu(e.clientX, e.clientY, o.menu(selIds(), byId(x)));
    });
    document.addEventListener('mousedown', function (e) { if (G.menu && !G.menu.contains(e.target)) closeMenu(); }, true);
    window.addEventListener('scroll', closeMenu, { passive: true });
    document.addEventListener('keydown', function (e) {
      if (!o.active() || !table() || G.edit || !G.b) return;
      if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable],dialog')) return;
      if (o.blocked && o.blocked()) return;
      var I = idx(G.b), A = idx(G.a), mod = e.ctrlKey || e.metaKey, R = rtl(), key = e.key;
      if (I.r < 0 || I.c < 0) return;
      if (key === 'Escape') { if (G.menu) closeMenu(); else { G.a = G.b = null; paint(); } e.preventDefault(); return; }
      if (mod && (key === 'z' || key === 'Z')) { e.preventDefault(); undo(e.shiftKey); return; }
      if (mod && (key === 'y' || key === 'Y')) { e.preventDefault(); undo(true); return; }
      if (mod && (key === 'a' || key === 'A')) { e.preventDefault(); G.a = { id: G.rows[0], k: G.cols[0] }; G.b = { id: G.rows[G.rows.length - 1], k: G.cols[G.cols.length - 1] }; paint(); return; }
      if (mod) return;   // Ctrl+C / Ctrl+V go through the copy / paste events
      var dirs = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, R ? 1 : -1], ArrowRight: [0, R ? -1 : 1] };
      if (dirs[key]) { e.preventDefault(); go(I.r + dirs[key][0], I.c + dirs[key][1], e.shiftKey); return; }
      if (key === 'Tab') { e.preventDefault(); go(I.r, I.c + (e.shiftKey ? -1 : 1)); return; }
      if (key === 'Enter' || key === 'F2') { e.preventDefault(); if (editable(G.b.k) && A.r === I.r && A.c === I.c) startEdit(G.b.id, G.b.k); else go(I.r + (e.shiftKey ? -1 : 1), I.c); return; }
      var c = col(G.b.k);
      if (key === ' ' && (c.type === 'check' || c.type === 'star')) { e.preventDefault(); var r0 = byId(G.b.id), v = !raw(r0, G.b.k);
        apply(cells().filter(function (x) { return x.k === G.b.k; }).map(function (x) { return { id: x.id, ch: change(byId(x.id), x.k, v) }; })); return; }
      if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); clear(); return; }
      if (key.length === 1 && c.type === 'text') { e.preventDefault(); startEdit(G.b.id, G.b.k, key); return; }
      if (key.length === 1 && c.type === 'select') { e.preventDefault(); startEdit(G.b.id, G.b.k); }
    });
    document.addEventListener('copy', function (e) { if (!on()) return; e.preventDefault(); e.clipboardData.setData('text/plain', copyText()); });
    document.addEventListener('paste', function (e) { if (!on()) return; e.preventDefault(); paste(e.clipboardData.getData('text/plain')); });

    return {
      draw: draw, apply: apply, queue: queue, selIds: selIds, closeMenu: closeMenu, columnsMenu: columnsMenu,
      busy: function () { return G.pend > 0 || !!G.edit; },
      unselect: function () { G.a = G.b = null; paint(); },
      copy: function () { var t = copyText(); try { navigator.clipboard.writeText(t); } catch (e) {} }
    };
  }
  window.KaiGrid = { create: create };
})();
