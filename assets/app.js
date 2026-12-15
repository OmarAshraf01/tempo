/* Tempo - a small, local-only task app. All data stays on the device. */
(function () {
  'use strict';

  var KEY = 'tempo.v1';
  var APP_VERSION = '1.8';

  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var MONTHS_L = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  var DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  var WD = { sunday:0,sun:0,monday:1,mon:1,tuesday:2,tue:2,tues:2,wednesday:3,wed:3,thursday:4,thu:4,thur:4,thurs:4,friday:5,fri:5,saturday:6,sat:6 };

  var PALETTE = ['#00897b','#1e88e5','#8e24aa','#fb8c00','#d81b60','#43a047','#3949ab','#00acc1'];
  var PRI = { 1:{color:'#e53935',label:'P1'}, 2:{color:'#fb8c00',label:'P2'}, 3:{color:'#1e88e5',label:'P3'}, 4:{color:'#90a4ae',label:'P4'} };

  var state = null, sheet = null, draft = null, menuOpen = false, confirmCb = null;

  /* ---------------- storage ---------------- */

  function uid() { return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // Every attribute the tap handler understands. One list: the walker below and nothing else.
  var HANDLED = ['data-act', 'data-toggle', 'data-edit', 'data-step', 'data-step-del', 'data-step-tick',
    'data-project', 'data-view', 'data-due', 'data-time', 'data-pri', 'data-proj', 'data-color',
    'data-theme-opt', 'data-set', 'data-repeat', 'data-day', 'data-cal', 'data-calnav',
    'data-label', 'data-label-view'];

  function handlerFor(node) {
    var el = node;
    while (el && el.nodeType === 1) {
      for (var i = 0; i < HANDLED.length; i++) {
        if (el.hasAttribute(HANDLED[i])) return el;
      }
      if (el.id === 'app' || el === document.body) return null;
      el = el.parentElement;
    }
    return null;
  }

  function seed() {
    var t = todayISO();
    var work = { id:'p_work', name:'Work', color:'#1e88e5' };
    var home = { id:'p_home', name:'Personal', color:'#00897b' };
    var study = { id:'p_study', name:'Study', color:'#8e24aa' };
    return {
      version: 2,
      projects: [work, home, study],
      tasks: [
        { id: uid(), title:'Morning routine', notes:'', due:t, time:'07:00', priority:2, projectId:home.id, done:false, createdAt:Date.now(), completedAt:null, sample:true, labels:['routine'],
          subtasks:[ {id:uid(),title:'Stretch',done:false}, {id:uid(),title:'Make coffee',done:false}, {id:uid(),title:'Plan the day',done:false} ] },
        { id: uid(), title:'Reply to the two open emails', notes:'', due:t, time:null, priority:1, projectId:work.id, done:false, createdAt:Date.now(), completedAt:null, sample:true, subtasks:[] },
        { id: uid(), title:'Read 10 pages', notes:'', due:addDays(t,1), time:'21:00', priority:3, projectId:study.id, done:false, createdAt:Date.now(), completedAt:null, sample:true, subtasks:[] }
      ],
      tipDismissed: false,
      theme: 'system'
    };
  }

  function normalise(t) {
    if (!t.subtasks) t.subtasks = [];
    if (!t.labels || !t.labels.length) t.labels = [];
    else t.labels = t.labels.filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 6);
    if (t.time === undefined) t.time = null;
    if (t.notes === undefined) t.notes = '';
    if (t.repeat === undefined) t.repeat = null;
    return t;
  }

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    if (!raw) { state = seed(); save(); return; }
    try {
      var s = JSON.parse(raw);
      if (!s || !s.tasks || !s.projects) throw new Error('bad');
      state = s;
      state.tasks.forEach(normalise);
      if (typeof state.tipDismissed !== 'boolean') state.tipDismissed = false;
      if (state.theme !== 'light' && state.theme !== 'dark' && state.theme !== 'system') state.theme = 'system';
    } catch (e) {
      // Never throw away a store we could not read: keep the raw copy, then start fresh.
      try { localStorage.setItem(KEY + '.corrupt.' + Date.now(), raw); } catch (e2) {}
      state = seed(); save();
      setTimeout(function () { toast('Saved data could not be read. Tempo started fresh and kept a copy of the old file.'); }, 500);
    }
  }

  var saveWarned = false;
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      saveWarned = false;
    } catch (e) {
      if (!saveWarned) {
        saveWarned = true;
        setTimeout(function () { toast('Storage is full. This change may not be saved.'); }, 300);
      }
    }
    pushNative();
  }

  var nativeTimer = null;
  function pushNative() {
    if (!window.TempoHost || !window.TempoHost.sync) return;
    if (nativeTimer) clearTimeout(nativeTimer);
    nativeTimer = setTimeout(pushNativeNow, 250);
  }

  function pushNativeNow() {
    nativeTimer = null;
    if (!window.TempoHost || !window.TempoHost.sync) return;
    try {
      var tasks = state.tasks.map(function (t) {
        return {
          id: t.id, title: t.title, due: t.due || null, time: t.time || null,
          done: !!t.done, priority: t.priority, projectId: t.projectId || null,
          repeat: t.repeat || null
        };
      });
      var projects = state.projects.map(function (p) { return { id: p.id, name: p.name, color: p.color }; });
      window.TempoHost.sync(JSON.stringify({ tasks: tasks, projects: projects, updated: Date.now() }));
    } catch (e) {}
  }

  function askNotify() {
    try { if (window.TempoHost && window.TempoHost.ensureNotifications) window.TempoHost.ensureNotifications(); } catch (e) {}
  }

  function hostStatus() {
    try {
      if (window.TempoHost && window.TempoHost.status) return JSON.parse(window.TempoHost.status());
    } catch (e) {}
    return null;
  }

  /* ---------------- dates ---------------- */

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayISO() { return isoOf(new Date()); }
  function parseISO(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = parseISO(s); d.setDate(d.getDate() + n); return isoOf(d); }
  function diffDays(from, to) { return Math.round((parseISO(to) - parseISO(from)) / 86400000); }
  function shortDate(s) { var d = parseISO(s); return d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function longDate(s) { var d = parseISO(s); return DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()]; }

  function dueLabel(s) {
    var n = diffDays(todayISO(), s);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    if (n > 1 && n < 7) return DAYS[parseISO(s).getDay()];
    return shortDate(s);
  }

  function dateHeadLabel(s) {
    var n = diffDays(todayISO(), s);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    return DAYS[parseISO(s).getDay()];
  }

  function fmtTime(hhmm) {
    if (!hhmm) return '';
    var p = hhmm.split(':'), h = +p[0], m = +p[1];
    var ap = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + pad(m) + ' ' + ap;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }

  /* ---------------- theme ---------------- */

  function systemDark() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); }
    catch (e) { return false; }
  }

  function effectiveTheme() {
    if (state && (state.theme === 'light' || state.theme === 'dark')) return state.theme;
    return systemDark() ? 'dark' : 'light';
  }

  function applyTheme() {
    var t = effectiveTheme();
    document.documentElement.setAttribute('data-theme', t);
    if (window.TempoHost && window.TempoHost.setTheme) {
      try { window.TempoHost.setTheme(t === 'dark'); } catch (e) {}
    }
  }

  function setTheme(mode) {
    state.theme = mode;
    save();
    applyTheme();
    if (window.TempoHost && window.TempoHost.setThemePref) {
      try { window.TempoHost.setThemePref(mode); } catch (e) {}
    }
  }

  /* ---------------- data helpers ---------------- */

  function projectOf(id) {
    for (var i = 0; i < state.projects.length; i++) if (state.projects[i].id === id) return state.projects[i];
    return null;
  }
  function projectColor(id) { var p = projectOf(id); return p ? p.color : '#90a4ae'; }
  function projectName(id) { var p = projectOf(id); return p ? p.name : 'Inbox'; }
  function activeTasks() { return state.tasks.filter(function (t) { return !t.done; }); }

  function labelColor(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 9973;
    return PALETTE[h % PALETTE.length];
  }

  function allLabels() {
    var map = {}, out = [];
    state.tasks.forEach(function (t) {
      if (t.done) return;
      (t.labels || []).forEach(function (l) {
        if (!map[l]) { map[l] = 0; out.push(l); }
        map[l]++;
      });
    });
    return out.sort().map(function (l) { return { name: l, count: map[l] }; });
  }
  function findTask(id) { for (var i = 0; i < state.tasks.length; i++) if (state.tasks[i].id === id) return state.tasks[i]; return null; }

  function sortTasks(list) {
    var byPriority = (state.sortMode || 'priority') === 'priority';
    return list.slice().sort(function (a, b) {
      if (byPriority && a.priority !== b.priority) return a.priority - b.priority;
      if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
      if (a.due && !b.due) return -1;
      if (!a.due && b.due) return 1;
      if (!byPriority) {
        var at = a.time || '99:99', bt = b.time || '99:99';
        if (at !== bt) return at < bt ? -1 : 1;
        if (a.priority !== b.priority) return a.priority - b.priority;
      }
      return a.createdAt - b.createdAt;
    });
  }

  function byDue(list) { return sortTasks(list.filter(function (t) { return !!t.due; })); }

  function timelineOrder(list) {
    return list.slice().sort(function (a, b) {
      var at = a.time || '99:99', bt = b.time || '99:99';
      if (at !== bt) return at < bt ? -1 : 1;
      return a.createdAt - b.createdAt;
    });
  }

  function tasksForDate(d) { return timelineOrder(activeTasks().filter(function (t) { return t.due === d; })); }
  function overdueTasks() { var t = todayISO(); return byDue(activeTasks().filter(function (x) { return x.due && x.due < t; })); }

  function doneOn(d) {
    return state.tasks.filter(function (t) {
      return t.done && t.completedAt && isoOf(new Date(t.completedAt)) === d;
    });
  }

  function nextDue(due, repeat) {
    if (!due || !repeat) return null;
    if (repeat === 'daily') return addDays(due, 1);
    if (repeat === 'weekly') return addDays(due, 7);
    if (repeat === 'monthly') {
      var d = parseISO(due);
      var m = d.getMonth() + 1, y = d.getFullYear() + Math.floor(m / 12);
      m = m % 12;
      var last = new Date(y, m + 1, 0).getDate();
      return y + '-' + pad(m + 1) + '-' + pad(Math.min(d.getDate(), last));
    }
    return null;
  }

  function repeatLabel(r) {
    if (r === 'daily') return 'Daily';
    if (r === 'weekly') return 'Weekly';
    if (r === 'monthly') return 'Monthly';
    return '';
  }

  function stepCount(t) {
    var n = 0;
    (t.subtasks || []).forEach(function (s) { if (s.done) n++; });
    return { done: n, total: (t.subtasks || []).length };
  }

  /* ---------------- quick add parsing ---------------- */

  function parseQuick(text) {
    var out = { title: '', due: null, time: null, priority: 3, projectId: null, notes: [], labels: [] };
    var s = ' ' + text + ' ';

    function take(re, fn) {
      var m = s.match(re);
      if (!m) return false;
      var prev = s;
      s = s.replace(m[0], ' ');
      if (fn(m) === false) { s = prev; return false; }
      return true;
    }

    // project
    take(/#([A-Za-z][\w-]*)/, function (m) {
      var name = m[1].toLowerCase();
      for (var i = 0; i < state.projects.length; i++) {
        if (state.projects[i].name.toLowerCase() === name) { out.projectId = state.projects[i].id; return; }
      }
      s += ' #' + m[1];
    });

    // labels
    var labRe = /(?:^|\s)@([A-Za-z][\w-]*)/;
    while (labRe.test(s)) {
      var lm = s.match(labRe);
      out.labels.push(lm[1].toLowerCase());
      s = s.replace(lm[0], ' ');
    }

    // priority
    take(/(?:^|\s)(p[1-4])(?=\s|$)/i, function (m) { out.priority = +m[1].charAt(1); });
    if (out.priority === 3) {
      take(/(?:^|\s)(!{1,3})(?=\s|$)/, function (m) { out.priority = m[1].length >= 2 ? 1 : 2; });
    }

    // time
    var gotTime = take(/(?:^|\s)(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=\s|$)/i, function (m) {
      var h = +m[1], mi = m[2] ? +m[2] : 0;
      if (h < 1 || h > 12 || mi > 59) return;
      if (/pm/i.test(m[3]) && h < 12) h += 12;
      if (/am/i.test(m[3]) && h === 12) h = 0;
      out.time = pad(h) + ':' + pad(mi);
    });
    if (!gotTime) {
      gotTime = take(/(?:^|\s)at\s+(\d{1,2}):(\d{2})(?=\s|$)/i, function (m) {
        var h = +m[1], mi = +m[2];
        if (h < 24 && mi < 60) out.time = pad(h) + ':' + pad(mi);
      });
    }
    if (!gotTime) {
      gotTime = take(/(?:^|\s)(\d{1,2}):(\d{2})(?=\s|$)/, function (m) {
        var h = +m[1], mi = +m[2];
        if (h < 24 && mi < 60) out.time = pad(h) + ':' + pad(mi);
      });
    }
    if (!gotTime) gotTime = take(/(?:^|\s)(?:at\s+)?noon(?=\s|$)/i, function () { out.time = '12:00'; });
    if (!gotTime) gotTime = take(/(?:^|\s)(?:at\s+)?midnight(?=\s|$)/i, function () { out.time = '00:00'; });

    var today = todayISO();

    // repeat: "every day", "every monday", "every week", "every month"
    var repeatWeekday = null;
    take(/(?:^|\s)every\s+(day|week|month|sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat)(?=\s|$)/i, function (m) {
      var w = m[1].toLowerCase();
      if (w === 'day') out.repeat = 'daily';
      else if (w === 'week') out.repeat = 'weekly';
      else if (w === 'month') out.repeat = 'monthly';
      else { out.repeat = 'weekly'; repeatWeekday = WD[w]; }
    });

    // relative days
    if (!out.due) take(/(?:^|\s)(today|tonight)(?=\s|$)/i, function (m) {
      out.due = today;
      if (/tonight/i.test(m[1]) && !out.time) out.time = '20:00';
    });
    if (!out.due) take(/(?:^|\s)(tomorrow|tmrw|tmr)(?=\s|$)/i, function () { out.due = addDays(today, 1); });
    if (!out.due) take(/(?:^|\s)next\s+week(?=\s|$)/i, function () { out.due = addDays(today, 7); });
    if (!out.due) take(/(?:^|\s)in\s+(\d{1,2})\s+days?(?=\s|$)/i, function (m) { out.due = addDays(today, +m[1]); });

    // weekdays
    if (!out.due) {
      var names = Object.keys(WD).join('|');
      take(new RegExp('(?:^|\\s)(next\\s+)?(' + names + ')(?=\\s|$)', 'i'), function (m) {
        var target = WD[m[2].toLowerCase()];
        var now = parseISO(today).getDay();
        var delta = (target - now + 7) % 7;
        if (m[1]) delta = delta === 0 ? 7 : delta;
        out.due = addDays(today, delta);
      });
    }

    // explicit dates
    if (!out.due) take(/(?:^|\s)(\d{4})-(\d{2})-(\d{2})(?=\s|$)/, function (m) { out.due = m[1] + '-' + m[2] + '-' + m[3]; });
    if (!out.due) {
      take(/(?:^|\s)(?:on\s+)?(\d{1,2})\s+([a-z]{3,9})(?=\s|$)/i, function (m) {
        var idx = MONTHS_L.findIndex(function (x) { return x.indexOf(m[2].toLowerCase()) === 0; });
        if (idx < 0) return false;
        var month = idx;
        if (+m[1] < 1 || +m[1] > 31) return false;
        var year = parseISO(today).getFullYear();
        var cand = year + '-' + pad(month + 1) + '-' + pad(+m[1]);
        if (cand < today) cand = (year + 1) + '-' + pad(month + 1) + '-' + pad(+m[1]);
        out.due = cand;
      });
    }
    if (!out.due) {
      take(/(?:^|\s)(?:on\s+)?([a-z]{3,9})\s+(\d{1,2})(?=\s|$)/i, function (m) {
        var idx = MONTHS_L.findIndex(function (x) { return x.indexOf(m[1].toLowerCase()) === 0; });
        if (idx < 0) return false;
        if (+m[2] < 1 || +m[2] > 31) return false;
        var year = parseISO(today).getFullYear();
        var cand = year + '-' + pad(idx + 1) + '-' + pad(+m[2]);
        if (cand < today) cand = (year + 1) + '-' + pad(idx + 1) + '-' + pad(+m[2]);
        out.due = cand;
      });
    }
    if (!out.due) {
      take(/(?:^|\s)(\d{1,2})\/(\d{1,2})(?=\s|$)/, function (m) {
        var a = +m[1], b = +m[2], mo = a, da = b;
        if (mo > 12 && da <= 12) { mo = b; da = a; }
        if (mo < 1 || mo > 12 || da < 1 || da > 31) return false;
        var year = parseISO(today).getFullYear();
        var cand = year + '-' + pad(mo) + '-' + pad(da);
        if (cand < today) cand = (year + 1) + '-' + pad(mo) + '-' + pad(da);
        out.due = cand;
      });
    }

    if (!out.due && repeatWeekday != null) {
      var nowDow = parseISO(today).getDay();
      out.due = addDays(today, (repeatWeekday - nowDow + 7) % 7);
    }
    if (!out.due && out.repeat) out.due = today;

    var title = s.replace(/\s+/g, ' ').trim().replace(/^[-–,.\s]+|[-–,.\s]+$/g, '');
    if (title) title = title.charAt(0).toUpperCase() + title.slice(1);
    out.title = title;
    return out;
  }

  function addFromQuick(text) {
    var p = parseQuick(text);
    if (!p.title) { toast('Type what you need to do'); return; }
    var view = currentView();
    var due = p.due;
    if (!due) {
      if (view === 'today') due = todayISO();
      else if (view === 'upcoming') due = state.upcomingFocus || null;
      else due = null;
    }
    var projectId = p.projectId;
    if (!projectId && view.indexOf('project:') === 0) {
      var pid = view.slice(8);
      projectId = pid === 'inbox' ? null : pid;
    }
    state.tasks.push({
      id: uid(), title: p.title, notes: '', due: due, time: p.time, priority: p.priority,
      projectId: projectId, done: false, createdAt: Date.now(), completedAt: null, subtasks: [],
      repeat: p.repeat || null, labels: p.labels || []
    });
    save();
    render();
    var when = due ? dueLabel(due) + (p.time ? ' ' + fmtTime(p.time) : '') : 'no date';
    toast('Added · ' + when);
  }

  /* ---------------- render pieces ---------------- */

  var ICO = {
    calendar: '<rect x="3" y="5" width="18" height="16" rx="4"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    alarm: '<circle cx="12" cy="13.5" r="7"/><path d="M12 10.5v3.4l2.2 1.4M4.8 4.4 3 6.2M19.2 4.4 21 6.2"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.4l2.6 2.6L16 9.4"/>',
    leaf: '<path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14H5z"/><path d="M5 19c2-4.2 5-7.2 9-9"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>',
    chev: '<path d="M6 9.5l6 6 6-6"/>'
  };

  function ico(name, color, size, sw) {
    return '<svg viewBox="0 0 24 24" width="' + (size || 17) + '" height="' + (size || 17) + '" fill="none" stroke="' +
      (color || 'currentColor') + '" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round">' + ICO[name] + '</svg>';
  }

  function checkSvg(size) {
    return '<svg viewBox="0 0 24 24" width="' + (size || 13) + '" height="' + (size || 13) + '" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>';
  }

  function stepsHTML(t) {
    if (!t.subtasks || !t.subtasks.length) return '';
    var MAX_INLINE = 3;
    var out = '<div class="steps">';
    t.subtasks.slice(0, MAX_INLINE).forEach(function (s, i) {
      out += '<div class="step' + (s.done ? ' done' : '') + '" data-step="' + t.id + ':' + i + '">' +
        '<span class="sc">' + (s.done ? checkSvg(10) : '') + '</span>' +
        '<span class="st">' + esc(s.title) + '</span></div>';
    });
    if (t.subtasks.length > MAX_INLINE) {
      out += '<div class="step-more">+' + (t.subtasks.length - MAX_INLINE) + ' more steps</div>';
    }
    return out + '</div>';
  }

  function rowHTML(t, hideDue) {
    var pc = t.done ? '#b9c9c6' : PRI[t.priority].color;
    var meta = [];
    if (t.time) meta.push('<span class="mt time">' + fmtTime(t.time) + '</span>');
    if (t.due && t.due !== todayISO() && !hideDue) {
      var over = !t.done && t.due < todayISO();
      var dl = over ? shortDate(t.due) : dueLabel(t.due);
      meta.push('<span class="mt' + (over ? ' over' : '') + '">' + esc(dl) + '</span>');
    }
    if (t.projectId) meta.push('<span class="mt"><i class="dot" style="background:' + projectColor(t.projectId) + '"></i>' + esc(projectName(t.projectId)) + '</span>');
    if (t.repeat) meta.push('<span class="mt">↻ ' + repeatLabel(t.repeat) + '</span>');
    (t.labels || []).slice(0, 2).forEach(function (l) {
      meta.push('<span class="mt lbl" style="color:' + labelColor(l) + '">#' + esc(l) + '</span>');
    });
    if ((t.labels || []).length > 2) meta.push('<span class="mt">+' + (t.labels.length - 2) + '</span>');
    var sc = stepCount(t);
    if (sc.total) meta.push('<span class="mt">' + sc.done + '/' + sc.total + ' steps</span>');

    return '<div class="tl-row' + (t.done ? ' done' : '') + '" data-edit="' + t.id + '">' +
      '<button class="tl-check' + (t.done ? ' on' : '') + '" data-toggle="' + t.id + '" style="--pc:' + pc + '" aria-label="Complete">' + checkSvg(13) + '</button>' +
      '<div class="tl-body">' +
        '<div class="tl-title">' + esc(t.title) + '</div>' +
        (meta.length ? '<div class="tl-meta">' + meta.join('<span class="sep">·</span>') + '<span class="flag" style="background:' + PRI[t.priority].color + '">' + PRI[t.priority].label + '</span></div>' : '') +
        (t.notes ? '<div class="tl-notes">' + esc(t.notes) + '</div>' : '') +
        stepsHTML(t) +
      '</div>' +
    '</div>';
  }

  function timelineHTML(list, hideDue) {
    var single = list.length < 2 ? ' single' : '';
    return '<div class="timeline' + single + '">' +
      list.map(function (t) { return rowHTML(t, hideDue); }).join('') + '</div>';
  }

  function cardHTML(opts) {
    return '<section class="card">' +
      '<div class="card-head">' +
        '<div class="tile" style="background:' + opts.tint + '">' + opts.icon + '</div>' +
        '<div class="card-title">' + opts.title + '</div>' +
        (opts.count != null ? '<div class="card-count">' + opts.count + '</div>' : '') +
      '</div>' + opts.body +
    '</section>';
  }

  function emptyHTML(title, sub, cta) {
    return '<div class="empty"><div class="empty-emoji">' + ico('leaf', '#9ecfc8', 30, 1.7) + '</div>' +
      '<div class="empty-t">' + title + '</div><div class="empty-s">' + sub + '</div>' +
      (cta ? '<button class="ghost-btn" data-act="new-task">+ Add a task</button>' : '') + '</div>';
  }

  function quickAddHTML() {
    return '<div class="quick">' +
      '<input id="quick-input" placeholder="Add a task…" autocomplete="off" enterkeyhint="done">' +
      '<button class="quick-more" data-act="new-task" aria-label="More options">' + ico('chev', 'currentColor', 18, 2.4) + '</button>' +
      '<button class="quick-btn" data-act="quick-add" aria-label="Add">' + ico('plus', '#fff', 18, 2.8) + '</button>' +
    '</div>';
  }

  function heroHTML() {
    var t = todayISO();
    var done = doneOn(t).length;
    var total = activeTasks().filter(function (x) { return x.due && x.due <= t; }).length + done;
    var pct = total ? Math.round((done / total) * 100) : 0;
    var d = parseISO(t);
    return '<section class="hero">' +
      '<div class="hero-row1">' +
        '<div class="hero-left"><div class="hero-kicker">' + DAYS[d.getDay()].toUpperCase() + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()].toUpperCase() + '</div>' +
        '<div class="hero-num">' + done + '<span> / ' + total + ' done</span></div></div>' +
        '<div class="hero-pct">' + pct + '<small>%</small></div>' +
      '</div>' +
      '<div class="hero-bar"><i style="width:' + pct + '%"></i></div>' +
    '</section>';
  }

  function tipHTML() {
    if (state.tipDismissed) return '';
    return '<div class="tip"><div><div class="tip-t">Welcome to Tempo</div>' +
      '<div class="tip-s">Type a task like “Dentist Friday at 4pm” and it schedules itself. Tap a task to open it.</div></div>' +
      '<button class="tip-x" data-act="dismiss-tip">✕</button></div>';
  }

  function weekStartISO() {
    var d = new Date();
    var dow = (d.getDay() + 6) % 7; // Monday = 0
    d.setDate(d.getDate() - dow);
    return isoOf(d);
  }

  function setRow(act, title, sub, value, chev) {
    return '<div class="set-row" data-act="' + act + '">' +
      '<div class="lab"><b>' + title + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>' +
      (value ? '<div class="val">' + value + '</div>' : '') +
      (chev ? '<div class="chev">\u203a</div>' : '') + '</div>';
  }

  function settingsHTML() {
    var st = hostStatus();
    var t = todayISO();
    var over = overdueTasks().length;
    var todays = activeTasks().filter(function (x) { return x.due === t; }).length;
    var themeName = state.theme === 'light' ? 'Light' : state.theme === 'dark' ? 'Dark' : 'System';
    var sortName = (state.sortMode || 'priority') === 'priority' ? 'Priority' : 'Time';
    var diag = '';
    try { if (window.TempoHost && window.TempoHost.diagnostics) diag = String(window.TempoHost.diagnostics()).split('\n').slice(0, 2).join(' \u00b7 '); } catch (e) {}

    var h = '<div class="set-group"><div class="set-group-t">Appearance</div>' +
      setRow('appearance', 'Theme', 'System, light or dark', themeName, true) + '</div>';

    h += '<div class="set-group"><div class="set-group-t">Reminders</div>' +
      setRow('reminders', 'Reminders', 'Notifications, exact alarms, background', (st ? (st.notif ? 'On' : 'Off') : 'App only'), true) + '</div>';

    h += '<div class="set-group"><div class="set-group-t">Lists</div>' +
      setRow('toggle-sort', 'Sort tasks by', 'How lists and projects are ordered', sortName, true) + '</div>';

    h += '<div class="set-group"><div class="set-group-t">Quick actions</div>';
    if (over) h += setRow('push-overdue', 'Move ' + over + ' overdue to today', '');
    if (todays) h += setRow('push-tomorrow', 'Move today\u2019s ' + todays + ' to tomorrow', '');
    h += setRow('clear-completed', 'Clear completed tasks', '');
    if (state.tasks.some(function (x) { return x.sample; })) h += setRow('remove-samples', 'Remove the example tasks', '');
    h += '</div>';

    h += '<div class="set-group"><div class="set-group-t">Backup</div>' +
      setRow('export-data', 'Export to Downloads', 'A single JSON file with every task and list') +
      setRow('import-data', 'Import from a file', 'Replaces what is in the app now') + '</div>';

    h += '<div class="set-group"><div class="set-group-t">About</div>' +
      setRow('about', 'Tempo ' + APP_VERSION, 'Everything stays on this phone') +
      (diag ? '<div class="set-row"><div class="lab"><b>Engine</b><span>' + esc(diag) + '</span></div></div>' : '') +
      '</div>';
    return h;
  }

  function exportData() {
    var json = JSON.stringify(state, null, 2);
    try {
      if (window.TempoHost && window.TempoHost.exportData) {
        var where = window.TempoHost.exportData(json);
        toast(where ? ('Saved to ' + where) : 'Could not write the file');
        return;
      }
    } catch (e) {}
    try {
      var blob = new Blob([json], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'tempo-backup.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('Downloaded tempo-backup.json');
    } catch (e2) { toast('Export failed'); }
  }

  function importData() {
    try {
      if (window.TempoHost && window.TempoHost.importData) { window.TempoHost.importData(); return; }
    } catch (e) {}
    toast('Import works in the installed app');
  }

  window.addEventListener('error', function (e) {
    try { toast('Something went wrong: ' + (e.message || 'unknown')); } catch (x) {}
  });

  window.tempoImport = function (json) {
    try {
      var s2 = JSON.parse(json);
      if (!s2 || !s2.tasks || !s2.projects) { toast('That file is not a Tempo backup'); return; }
      state = s2;
      state.tasks.forEach(normalise);
      if (typeof state.tipDismissed !== 'boolean') state.tipDismissed = false;
      if (state.theme !== 'light' && state.theme !== 'dark' && state.theme !== 'system') state.theme = 'system';
      save(); render(); openSettings();
      toast('Imported ' + state.tasks.length + ' tasks');
    } catch (e) { toast('That file could not be read'); }
  };

  function openSettings() {
    closeSheet(); // a sheet and its scrim must never sit over the settings screen
    document.getElementById('settings-body').innerHTML = settingsHTML();
    document.getElementById('settings').classList.add('on');
  }

  function closeSettings() {
    document.getElementById('settings').classList.remove('on');
  }

  function viewToday() {
    var t = todayISO();
    var over = overdueTasks();
    var today = tasksForDate(t);
    var done = doneOn(t);
    var html = '<div class="stack">' + quickAddHTML() + heroHTML() + tipHTML();

    if (over.length) {
      html += cardHTML({ tint:'var(--tint-red)', icon:ico('alarm', 'var(--ico-red)', 17), title:'Overdue', count:over.length, body:timelineHTML(over) });
    }
    html += cardHTML({
      tint:'var(--tint-teal)', icon:ico('calendar', 'var(--ico-teal)', 17), title:'Today', count:today.length,
      body: today.length ? timelineHTML(today) : emptyHTML('Nothing left today', 'Type a task above, or enjoy the clear day.', false)
    });
    if (done.length) {
      html += cardHTML({ tint:'var(--tint-green)', icon:ico('check', 'var(--ico-green)', 17), title:'Completed today', count:done.length, body:timelineHTML(done) });
    }
    return html + '</div>';
  }

  function chevron() {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#b6c9c6" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  }

  /* ---------------- month strip ---------------- */

  function capMonth(i) { var m = MONTHS_L[i]; return m.charAt(0).toUpperCase() + m.slice(1); }

  function weekStartOf(iso) {
    var d = parseISO(iso);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return isoOf(d);
  }

  function hasTasksOn(iso) {
    return state.tasks.some(function (t) { return !t.done && t.due === iso; });
  }

  function monthStripHTML() {
    var t = todayISO();
    var base = state.upcomingWeek || weekStartOf(t);
    var focus = state.upcomingFocus || t;
    var d0 = parseISO(base), d6 = parseISO(addDays(base, 6));
    var label = capMonth(d0.getMonth()) + ' ' + d0.getFullYear();
    if (d6.getMonth() !== d0.getMonth()) label += ' \u2013 ' + capMonth(d6.getMonth());

    var cells = '';
    for (var i = 0; i < 7; i++) {
      var iso = addDays(base, i);
      var d = parseISO(iso);
      var cls = 'ms-day';
      if (iso === t) cls += ' today';
      if (iso === focus) cls += ' on';
      cells += '<button class="' + cls + '" data-day="' + iso + '">' +
        '<span class="ms-w">' + DAYS[d.getDay()].charAt(0) + '</span>' +
        '<span class="ms-n">' + d.getDate() + '</span>' +
        '<i class="ms-dot' + (hasTasksOn(iso) ? ' on' : '') + '"></i>' +
      '</button>';
    }

    return '<section class="strip">' +
      '<div class="strip-head">' +
        '<div class="strip-label">' + label + '</div>' +
        '<div class="strip-ctl">' +
          '<button class="strip-btn" data-act="strip-prev" aria-label="Previous week">' +
            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button>' +
          '<button class="strip-btn" data-act="strip-next" aria-label="Next week">' +
            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>' +
        '</div>' +
      '</div>' +
      '<div class="strip-days">' + cells + '</div>' +
    '</section>';
  }

  /* ---------------- upcoming ---------------- */

  function dayAddHTML(iso) {
    return '<button class="day-add" data-act="add-on" data-day="' + iso + '">' +
      '<span class="day-add-ico">' + ico('plus', 'currentColor', 14, 2.6) + '</span>Add a task</button>';
  }

  function viewUpcoming() {
    var t = todayISO();
    var focus = state.upcomingFocus || null;
    var sections = [];
    for (var i = 0; i <= 45; i++) {
      var d = addDays(t, i);
      var list = tasksForDate(d);
      if (list.length || d === focus) sections.push({ date: d, list: list });
    }
    if (focus && focus > t && !sections.some(function (g) { return g.date === focus; })) {
      sections.push({ date: focus, list: tasksForDate(focus) });
      sections.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    }
    var later = byDue(activeTasks().filter(function (x) { return x.due && diffDays(t, x.due) > 45; }));
    var undated = activeTasks().filter(function (x) { return !x.due; }).length;

    var html = '<div class="stack">' + monthStripHTML() + quickAddHTML();
    if (!sections.length && !later.length) {
      html += '<section class="card">' + emptyHTML('Nothing scheduled', 'Tasks with a date land here.', true) + '</section>';
    }
    sections.forEach(function (g) {
      html += '<section class="daygroup" id="day-' + g.date + '">' +
        '<div class="date-head"><span class="d1">' + dateHeadLabel(g.date) + '</span>' +
        '<span class="d2">' + shortDate(g.date) + '</span></div>' +
        '<div class="card">' +
          (g.list.length ? timelineHTML(g.list, true) : '<div class="day-none">Nothing planned</div>') +
          dayAddHTML(g.date) +
        '</div></section>';
    });
    if (later.length) {
      html += '<div class="date-head" id="day-later"><span class="d1">Later</span><span class="d2">' + later.length + '</span></div>' +
        '<section class="card">' + timelineHTML(later, true) + '</section>';
    }
    if (undated) {
      html += '<button class="undated-link" data-view="unplanned">' +
        '<span>' + undated + ' task' + (undated === 1 ? '' : 's') + ' with no date</span>' +
        '<span class="undated-go">Unplanned ' + chevron() + '</span></button>';
    }
    return html + '</div>';
  }

  /* ---------------- unplanned ---------------- */

  function viewUnplanned() {
    var list = sortTasks(activeTasks().filter(function (x) { return !x.due; }));
    if (!list.length) {
      return '<div class="stack"><section class="card">' +
        emptyHTML('Everything has a date', 'Tasks with no date collect here until you plan them.', false) +
        '</section></div>';
    }
    var groups = [], seen = {};
    list.forEach(function (x) {
      var k = x.projectId || 'inbox';
      if (!seen[k]) { seen[k] = { key: k, list: [] }; groups.push(seen[k]); }
      seen[k].list.push(x);
    });
    groups.sort(function (a, b) {
      if (a.key === 'inbox') return -1;
      if (b.key === 'inbox') return 1;
      return 0;
    });

    var html = '<div class="stack"><div class="hint">No date yet. Open one and give it a day, and it moves to Upcoming.</div>';
    groups.forEach(function (g) {
      var name = g.key === 'inbox' ? 'Inbox' : projectName(g.key);
      var color = g.key === 'inbox' ? '#90a4ae' : projectColor(g.key);
      html += '<div class="date-head"><span class="d1"><i class="dot" style="background:' + color + ';margin-right:7px"></i>' + esc(name) + '</span>' +
        '<span class="d2">' + g.list.length + '</span></div>' +
        '<section class="card">' + timelineHTML(g.list) + '</section>';
    });
    return html + '</div>';
  }

  /* ---------------- browse ---------------- */

  function browRow(opts) {
    return '<div class="proj" ' + opts.attr + '>' +
      '<div class="proj-ico" style="background:' + opts.color + '">' + opts.icon + '</div>' +
      '<div class="proj-main"><div class="proj-name">' + opts.name + '</div>' +
        (opts.sub ? '<div class="proj-sub">' + opts.sub + '</div>' : '') + '</div>' +
      '<div class="proj-right">' + (opts.value ? '<span class="proj-val">' + opts.value + '</span>' : '') + chevron() + '</div>' +
    '</div>';
  }

  function viewBrowse() {
    var t = todayISO();
    var inbox = activeTasks().filter(function (x) { return !x.projectId; });
    var unplanned = activeTasks().filter(function (x) { return !x.due; }).length;
    var doneCount = state.tasks.filter(function (x) { return x.done; }).length;
    var dueToday = activeTasks().filter(function (x) { return x.due && x.due <= t; }).length;

    var h = '<div class="stack">';

    h += '<section class="card">' +
      browRow({ attr:'data-project="inbox"', color:'#90a4ae', icon:ico('leaf', '#fff', 17, 2), name:'Inbox',
        sub: inbox.length + ' task' + (inbox.length === 1 ? '' : 's'), value:'' }) +
      browRow({ attr:'data-view="unplanned"', color:'#fb8c00', icon:ico('clock', '#fff', 17, 2), name:'Unplanned',
        sub:'No date yet', value: unplanned ? String(unplanned) : '' }) +
      browRow({ attr:'data-view="done"', color:'#43a047', icon:ico('check', '#fff', 17, 2), name:'Done',
        sub:'Finished tasks', value: doneCount ? String(doneCount) : '' }) +
    '</section>';

    h += '<div class="date-head"><span class="d1">Lists</span><span class="d2">' + state.projects.length + '</span></div>';
    h += '<section class="card">';
    state.projects.forEach(function (p) {
      var mine = activeTasks().filter(function (x) { return x.projectId === p.id; });
      var dt = mine.filter(function (x) { return x.due && x.due <= t; }).length;
      var doneIn = state.tasks.filter(function (x) { return x.projectId === p.id && x.done; }).length;
      var total = mine.length + doneIn;
      var pct = total ? Math.round((doneIn / total) * 100) : 0;
      h += '<div class="proj" data-project="' + p.id + '">' +
        '<div class="proj-ico" style="background:' + p.color + '">' + esc(p.name.charAt(0).toUpperCase()) + '</div>' +
        '<div class="proj-main"><div class="proj-name">' + esc(p.name) + '</div>' +
          '<div class="proj-sub">' + mine.length + ' open' + (dt ? ' \u00b7 ' + dt + ' due' : '') + '</div></div>' +
        '<div class="proj-right"><span class="mini-bar"><i style="width:' + pct + '%;background:' + p.color + '"></i></span>' + chevron() + '</div></div>';
    });
    h += '<div class="proj" data-act="new-project">' +
      '<div class="proj-ico add">' + ico('plus', 'currentColor', 18, 2.6) + '</div>' +
      '<div class="proj-main"><div class="proj-name">New list</div></div></div>';
    h += '</section>';

    var labs = allLabels();
    if (labs.length) {
      h += '<div class="date-head"><span class="d1">Labels</span><span class="d2">' + labs.length + '</span></div>';
      h += '<section class="card">';
      labs.forEach(function (l) {
        var c = labelColor(l.name);
        h += '<div class="proj" data-label-view="' + esc(l.name) + '">' +
          '<div class="proj-ico" style="background:' + c + '1f;color:' + c + ';font-size:15px;font-weight:800">#</div>' +
          '<div class="proj-main"><div class="proj-name">' + esc(l.name) + '</div>' +
            '<div class="proj-sub">' + l.count + ' open</div></div>' +
          '<div class="proj-right">' + chevron() + '</div></div>';
      });
      h += '</section>';
    }

    h += '<div class="date-head"><span class="d1">App</span></div>';
    h += '<section class="card">' +
      browRow({ attr:'data-act="open-stats"', color:'#8e24aa', icon:ico('check', '#fff', 17, 2), name:'Stats',
        sub:'What you finished', value:'' }) +
      browRow({ attr:'data-act="open-settings"', color:'#1e88e5', icon:ico('leaf', '#fff', 17, 2), name:'Settings',
        sub:'Theme, reminders, sort, backup', value:'' }) +
    '</section>';

    if (dueToday) {
      h += '<div class="hint">' + dueToday + ' task' + (dueToday === 1 ? '' : 's') + ' due today or overdue. They are on the Today tab.</div>';
    }
    return h + '</div>';
  }

  /* ---------------- label ---------------- */

  function viewLabel(name) {
    var list = sortTasks(activeTasks().filter(function (x) { return (x.labels || []).indexOf(name) >= 0; }));
    var doneList = state.tasks.filter(function (x) { return x.done && (x.labels || []).indexOf(name) >= 0; })
      .sort(function (a, b) { return (b.completedAt || 0) - (a.completedAt || 0); });
    var c = labelColor(name);
    var html = '<div class="stack">';
    html += '<section class="proj-banner">' +
      '<div class="pb-num">' + list.length + '<span> open</span></div>' +
      '<div class="pb-sub"><i class="dot" style="background:' + c + '"></i>#' + esc(name) + ' · ' + doneList.length + ' done</div></section>';
    html += '<section class="card">' +
      (list.length ? timelineHTML(list) : emptyHTML('Nothing open with this label', 'Add #' + esc(name) + ' to a task and it shows up here.', false)) +
      '</section>';
    if (doneList.length) {
      html += '<div class="date-head"><span class="d1">Completed</span><span class="d2">' + doneList.length + '</span></div>' +
        '<section class="card">' + timelineHTML(doneList.slice(0, 20)) + '</section>';
    }
    return html + '</div>';
  }

  /* ---------------- stats ---------------- */

  function dayKey(ts) { return isoOf(new Date(ts)); }

  function streakDays() {
    var n = 0, d = todayISO();
    if (!doneOn(d).length) d = addDays(d, -1);
    while (doneOn(d).length) { n++; d = addDays(d, -1); }
    return n;
  }

  function viewStats() {
    var t = todayISO();
    var all = state.tasks.filter(function (x) { return x.done && x.completedAt; });
    var counts = {};
    all.forEach(function (x) { var k = dayKey(x.completedAt); counts[k] = (counts[k] || 0) + 1; });

    var days = [], max = 1;
    for (var i = 13; i >= 0; i--) {
      var d = addDays(t, -i);
      var n = counts[d] || 0;
      if (n > max) max = n;
      days.push({ date: d, n: n, dow: parseISO(d).getDay() });
    }
    var last14 = days.reduce(function (a, b) { return a + b.n; }, 0);
    var week = 0;
    var wk = weekStartISO();
    all.forEach(function (x) { if (dayKey(x.completedAt) >= wk) week++; });

    var bars = days.map(function (d) {
      var h = Math.round((d.n / max) * 62);
      var isToday = d.date === t;
      return '<div class="bar-col">' +
        '<div class="bar-val">' + (d.n ? d.n : '') + '</div>' +
        '<div class="bar' + (isToday ? ' now' : '') + '" style="height:' + (d.n ? Math.max(h, 4) : 3) + 'px"></div>' +
        '<div class="bar-dow">' + DAYS[d.dow].charAt(0) + '</div>' +
      '</div>';
    }).join('');

    var perList = state.projects.map(function (p) {
      var open = activeTasks().filter(function (x) { return x.projectId === p.id; }).length;
      var done = state.tasks.filter(function (x) { return x.projectId === p.id && x.done; }).length;
      return { name: p.name, color: p.color, open: open, done: done, total: open + done };
    }).concat([{ name: 'Inbox', color: '#90a4ae',
      open: activeTasks().filter(function (x) { return !x.projectId; }).length,
      done: state.tasks.filter(function (x) { return !x.projectId && x.done; }).length }]);
    perList.forEach(function (p) { p.total = p.open + p.done; });

    var html = '<div class="stack">' +
      '<section class="stats">' +
        '<div class="stat"><b>' + doneOn(t).length + '</b><span>today</span></div>' +
        '<div class="stat"><b>' + week + '</b><span>this week</span></div>' +
        '<div class="stat"><b>' + streakDays() + '</b><span>day streak</span></div>' +
        '<div class="stat"><b>' + all.length + '</b><span>all time</span></div>' +
      '</section>';

    html += '<div class="date-head"><span class="d1">Last 14 days</span><span class="d2">' + last14 + ' done</span></div>' +
      '<section class="card"><div class="chart">' + bars + '</div></section>';

    html += '<div class="date-head"><span class="d1">By list</span></div><section class="card">';
    perList.forEach(function (p) {
      var pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      html += '<div class="stat-row">' +
        '<div class="stat-lab"><i class="dot" style="background:' + p.color + '"></i>' + esc(p.name) + '</div>' +
        '<div class="stat-bar"><i style="width:' + pct + '%;background:' + p.color + '"></i></div>' +
        '<div class="stat-num">' + p.done + '/' + p.total + '</div>' +
      '</div>';
    });
    html += '</section>';

    if (!all.length) {
      html += '<div class="hint">Nothing finished yet. Tap the circle next to a task and this page starts filling in.</div>';
    }
    return html + '</div>';
  }

  /* ---------------- search ---------------- */

  var searchQ = '';

  function searchBodyHTML() {
    var q = (searchQ || '').trim();
    var list = searchResults(q);
    if (!list.length) {
      return '<div class="empty" style="padding:34px 18px">' +
        '<div class="empty-emoji">' + ico('leaf', '#9ecfc8', 30, 1.7) + '</div>' +
        '<div class="empty-t">' + (q ? 'No match' : 'Nothing here yet') + '</div>' +
        '<div class="empty-s">' + (q ? 'No task matches \u201c' + esc(q) + '\u201d' : 'Type a word to search every task and note.') + '</div></div>';
    }
    return (q ? '' : '<div class="search-cap">Recent and open tasks</div>') +
      '<section class="card"><div class="timeline single">' + list.map(function (t) { return rowHTML(t); }).join('') + '</div></section>';
  }

  function viewSearch() {
    return '<div class="stack">' +
      '<div class="quick searchbar">' +
        '<span class="search-ico">' + ico('search', 'currentColor', 18, 2.1) + '</span>' +
        '<input id="search-input" placeholder="Search tasks and notes" autocomplete="off" enterkeyhint="search" value="' + esc(searchQ) + '">' +
        '<button class="quick-btn" data-act="search-clear" aria-label="Clear">' +
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '</div>' +
      '<div id="searchBody">' + searchBodyHTML() + '</div>' +
    '</div>';
  }

  function viewProject(id) {
    var isInbox = id === 'inbox';
    var p = isInbox ? null : projectOf(id);
    var list = sortTasks(activeTasks().filter(function (x) { return isInbox ? !x.projectId : x.projectId === id; }));
    var doneList = state.tasks.filter(function (x) { return x.done && (isInbox ? !x.projectId : x.projectId === id); })
      .sort(function (a, b) { return (b.completedAt || 0) - (a.completedAt || 0); });
    var color = p ? p.color : '#90a4ae';
    var totalAll = list.length + doneList.length;
    var pct = totalAll ? Math.round((doneList.length / totalAll) * 100) : 0;

    var html = '<div class="stack">';
    html += '<section class="proj-banner">' +
      '<div class="pb-num">' + list.length + '<span> open</span></div>' +
      '<div class="pb-sub"><i class="dot" style="background:' + color + '"></i>' + doneList.length + ' done · ' + pct + '% complete</div>' +
      '<div class="pb-bar"><i style="width:' + pct + '%;background:' + color + '"></i></div></section>';
    html += '<section class="card">' + (list.length ? timelineHTML(list) : emptyHTML('Nothing open here', 'Add a task to this list.', true)) + '</section>';
    if (doneList.length) {
      html += '<div class="date-head"><span class="d1">Completed</span><span class="d2">' + doneList.length + '</span></div>' +
        '<section class="card">' + timelineHTML(doneList.slice(0, 20)) + '</section>';
    }
    return html + '</div>';
  }

  function viewDone() {
    var done = state.tasks.filter(function (x) { return x.done; })
      .sort(function (a, b) { return (b.completedAt || 0) - (a.completedAt || 0); });
    if (!done.length) {
      return '<div class="stack"><section class="card">' + emptyHTML('Nothing finished yet', 'Tap the circle next to a task and it lands here.', false) + '</section></div>';
    }
    var groups = {};
    done.forEach(function (t) {
      var k = isoOf(t.completedAt ? new Date(t.completedAt) : new Date());
      (groups[k] = groups[k] || []).push(t);
    });
    var wk = weekStartISO();
    var weekCount = state.tasks.filter(function (x) { return x.done && x.completedAt && isoOf(new Date(x.completedAt)) >= wk; }).length;
    var todayCount = doneOn(todayISO()).length;
    var html = '<div class="stack">' +
      '<section class="stats"><div class="stat"><b>' + weekCount + '</b><span>this week</span></div>' +
      '<div class="stat"><b>' + todayCount + '</b><span>today</span></div>' +
      '<div class="stat"><b>' + done.length + '</b><span>all time</span></div></section>';
    Object.keys(groups).sort().reverse().forEach(function (k) {
      html += '<div class="date-head"><span class="d1">' + dateHeadLabel(k) + '</span><span class="d2">' + shortDate(k) + '</span></div>' +
        '<section class="card">' + timelineHTML(groups[k], true) + '</section>';
    });
    return html + '</div>';
  }

  /* ---------------- sheet ---------------- */

  function openSheetTask(id, defaults) {
    var t = id ? findTask(id) : null;
    draft = t
      ? { id:t.id, title:t.title, notes:t.notes || '', due:t.due || '', time:t.time || '', priority:t.priority,
          projectId:t.projectId || '', repeat:t.repeat || null, pickOpen:false, calMonth:null,
          labels:(t.labels || []).slice(),
          subtasks:(t.subtasks || []).map(function (s) { return { id:s.id, title:s.title, done:s.done }; }) }
      : { id:null, title:(defaults && defaults.title) || '', notes:(defaults && defaults.notes) || '',
          due:(defaults && defaults.due) || '', time:(defaults && defaults.time) || '',
          priority:(defaults && defaults.priority) || 3, projectId:(defaults && defaults.projectId) || '',
          repeat:(defaults && defaults.repeat) || null, subtasks:[], pickOpen:false, calMonth:null,
          labels:(defaults && defaults.labels) ? defaults.labels.slice() : [] };
    sheet = { mode:'task' };
    renderSheet(); showSheet();
    setTimeout(function () { var el = document.getElementById('f-title'); if (el) el.focus(); }, 260);
  }

  function openSheetProject(id) {
    var p = id ? projectOf(id) : null;
    draft = p ? { id:p.id, name:p.name, color:p.color } : { id:null, name:'', color:PALETTE[state.projects.length % PALETTE.length] };
    sheet = { mode:'project' };
    renderSheet(); showSheet();
    setTimeout(function () { var el = document.getElementById('f-pname'); if (el) el.focus(); }, 260);
  }

  function openSheetAbout() { sheet = { mode:'about' }; renderSheet(); showSheet(); }
  function openSheetTheme() { sheet = { mode:'theme' }; renderSheet(); showSheet(); }
  function openSheetSettings() { sheet = { mode:'settings' }; renderSheet(); showSheet(); }

  function quickDueSet() {
    var t = todayISO();
    return [['Today', t], ['Tomorrow', addDays(t, 1)], ['Next week', addDays(t, 7)]];
  }

  function calISO(y, m, d) { return isoOf(new Date(y, m, d)); }

  function calHTML() {
    var t = todayISO();
    var mk = draft.calMonth || (draft.due ? draft.due.slice(0, 7) : t.slice(0, 7));
    var y = +mk.slice(0, 4), m = +mk.slice(5, 7) - 1;
    var startDow = (new Date(y, m, 1).getDay() + 6) % 7;
    var daysIn = new Date(y, m + 1, 0).getDate();
    var prevDays = new Date(y, m, 0).getDate();
    var cells = '', i, iso;

    for (i = 0; i < startDow; i++) {
      var pd = prevDays - startDow + 1 + i;
      cells += '<button class="cal-d out" data-cal="' + calISO(y, m - 1, pd) + '">' + pd + '</button>';
    }
    for (i = 1; i <= daysIn; i++) {
      iso = calISO(y, m, i);
      cells += '<button class="cal-d' + (draft.due === iso ? ' on' : '') + (iso === t ? ' today' : '') + '" data-cal="' + iso + '">' + i + '</button>';
    }
    var used = startDow + daysIn;
    var tail = (7 - (used % 7)) % 7;
    for (i = 1; i <= tail; i++) cells += '<button class="cal-d out" data-cal="' + calISO(y, m + 1, i) + '">' + i + '</button>';

    var wk = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(function (x) { return '<span>' + x + '</span>'; }).join('');

    return '<div class="cal">' +
      '<div class="cal-head">' +
        '<button class="cal-nav" data-calnav="-1" aria-label="Previous month">' +
          '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button>' +
        '<div class="cal-title">' + capMonth(m) + ' ' + y + '</div>' +
        '<button class="cal-nav" data-calnav="1" aria-label="Next month">' +
          '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>' +
      '</div>' +
      '<div class="cal-wk">' + wk + '</div>' +
      '<div class="cal-grid">' + cells + '</div>' +
    '</div>';
  }

  function dueFieldHTML() {
    var quick = quickDueSet();
    var out = '<div class="chips">';
    quick.forEach(function (p) {
      out += '<button class="chip' + (draft.due === p[1] && !draft.pickOpen ? ' on' : '') + '" data-due="' + p[1] + '">' + p[0] + '</button>';
    });
    var custom = draft.due && !quick.some(function (p) { return p[1] === draft.due; });
    out += '<button class="chip' + ((draft.pickOpen || custom) ? ' on' : '') + '" data-act="cal-toggle">' +
      (custom && !draft.pickOpen ? esc(shortDate(draft.due)) : 'Pick a date') + '</button>';
    out += '<button class="chip' + (!draft.due ? ' on' : '') + '" data-due="">No date</button>';
    out += '</div>';
    if (draft.pickOpen) out += calHTML();
    return out;
  }

  function refreshDueField() {
    var el = document.getElementById('dueField');
    if (el) el.innerHTML = dueFieldHTML();
  }

  function shiftCal(n) {
    var mk = draft.calMonth || (draft.due ? draft.due.slice(0, 7) : todayISO().slice(0, 7));
    var y = +mk.slice(0, 4), m = +mk.slice(5, 7) - 1 + n;
    var d = new Date(y, m, 1);
    draft.calMonth = d.getFullYear() + '-' + pad(d.getMonth() + 1);
    refreshDueField();
  }

  function timeChips() {
    var out = '<button class="chip' + (!draft.time ? ' on' : '') + '" data-time="">No time</button>';
    [['9:00 AM', '09:00'], ['1:00 PM', '13:00'], ['6:00 PM', '18:00'], ['9:00 PM', '21:00']].forEach(function (p) {
      out += '<button class="chip' + (draft.time === p[1] ? ' on' : '') + '" data-time="' + p[1] + '">' + p[0] + '</button>';
    });
    out += '<input class="date-input" type="time" id="f-time" value="' + (draft.time || '') + '">';
    return out;
  }

  function repeatChips() {
    var out = '<button class="chip' + (!draft.repeat ? ' on' : '') + '" data-repeat="">Never</button>';
    [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']].forEach(function (p) {
      out += '<button class="chip' + (draft.repeat === p[0] ? ' on' : '') + '" data-repeat="' + p[0] + '">' + p[1] + '</button>';
    });
    return out;
  }

  function priChips() {
    var out = '';
    [1, 2, 3, 4].forEach(function (p) {
      var on = draft.priority === p;
      out += '<button class="chip pri' + (on ? ' on' : '') + '" data-pri="' + p + '" style="' +
        (on ? 'background:' + PRI[p].color + ';' : 'color:' + PRI[p].color + ';border-color:' + PRI[p].color + '33;') + '">' + PRI[p].label + '</button>';
    });
    return out;
  }

  function projChips() {
    var out = '<button class="chip' + (!draft.projectId ? ' on' : '') + '" data-proj="">Inbox</button>';
    state.projects.forEach(function (p) {
      var on = draft.projectId === p.id;
      out += '<button class="chip' + (on ? ' on' : '') + '" data-proj="' + p.id + '" style="' +
        (on ? 'background:' + p.color + '1a;border-color:' + p.color + ';color:' + p.color + ';' : '') + '">' +
        '<i class="dot" style="background:' + p.color + ';margin-right:6px"></i>' + esc(p.name) + '</button>';
    });
    return out;
  }

  function labelFieldHTML() {
    var names = allLabels().map(function (l) { return l.name; });
    draft.labels.forEach(function (l) { if (names.indexOf(l) < 0) names.push(l); });
    var out = '<div class="chips">';
    if (!names.length) out += '<span class="step-empty" style="margin:0">No labels yet. Type one below.</span>';
    names.slice(0, 14).forEach(function (n) {
      var on = draft.labels.indexOf(n) >= 0;
      var c = labelColor(n);
      out += '<button class="chip' + (on ? ' on' : '') + '" data-label="' + esc(n) + '" style="' +
        (on ? 'background:' + c + '1f;border-color:' + c + ';color:' + c + ';' : 'color:' + c + ';border-color:' + c + '33;') +
        '">#' + esc(n) + '</button>';
    });
    out += '</div>' +
      '<div class="step-add" style="margin-top:9px"><input id="f-label" placeholder="New label" autocomplete="off">' +
      '<button data-act="add-label">Add</button></div>';
    return out;
  }

  function refreshLabelField() {
    var el = document.getElementById('labelField');
    if (el) el.innerHTML = labelFieldHTML();
  }

  function stepRows() {
    if (!draft.subtasks.length) return '<div class="step-empty">No steps yet</div>';
    var show = draft.showAllSteps ? draft.subtasks.length : Math.min(draft.subtasks.length, 8);
    var out = draft.subtasks.slice(0, show).map(function (s, i) {
      return '<div class="step-row">' +
        '<button class="step-tick' + (s.done ? ' on' : '') + '" data-step-tick="' + i + '" aria-label="Toggle step">' + (s.done ? checkSvg(10) : '') + '</button>' +
        '<input data-step-edit="' + i + '" value="' + esc(s.title) + '" placeholder="Step">' +
        '<button class="step-del" data-step-del="' + i + '" aria-label="Remove step">✕</button>' +
      '</div>';
    }).join('');
    if (draft.subtasks.length > show) {
      out += '<button class="step-showall" data-act="show-all-steps">Show all ' + draft.subtasks.length + ' steps</button>';
    }
    return out;
  }

  function searchResults(q) {
    var needle = q.trim().toLowerCase();
    if (!needle) return state.tasks.filter(function (t) { return !t.done; }).slice(0, 8);
    return state.tasks.filter(function (t) {
      return (t.title || '').toLowerCase().indexOf(needle) >= 0 || (t.notes || '').toLowerCase().indexOf(needle) >= 0;
    }).slice(0, 40);
  }

  function renderSheet() {
    var el = document.getElementById('sheet');
    if (!sheet) { el.innerHTML = ''; return; }
    if (sheet.mode === 'task') {
      el.innerHTML = '<div class="grab"></div>' +
        '<h2 class="sheet-title">' + (draft.id ? 'Edit task' : 'New task') + '</h2>' +
        '<div class="field"><input id="f-title" placeholder="What needs doing?" value="' + esc(draft.title) + '" autocomplete="off"></div>' +
        '<div class="field"><textarea id="f-notes" placeholder="Notes">' + esc(draft.notes) + '</textarea></div>' +
        '<div class="field"><label>Due</label><div id="dueField">' + dueFieldHTML() + '</div></div>' +
        '<div class="field"><label>Time</label><div class="chips" id="timeChips">' + timeChips() + '</div></div>' +
        '<div class="field"><label>Repeat</label><div class="chips" id="repeatChips">' + repeatChips() + '</div></div>' +
        '<div class="field"><label>Priority</label><div class="chips" id="priChips">' + priChips() + '</div></div>' +
        '<div class="field"><label>List</label><div class="chips" id="projChips">' + projChips() + '</div></div>' +
        '<div class="field"><label>Labels</label><div id="labelField">' + labelFieldHTML() + '</div></div>' +
        '<div class="field"><label>Steps</label><div id="stepRows">' + stepRows() + '</div>' +
          '<div class="step-add"><input id="f-step" placeholder="Add a step" autocomplete="off">' +
          '<button data-act="add-step">Add</button></div></div>' +
        '<div class="sheet-actions">' +
          (draft.id ? '<button class="btn btn-ghost" data-act="delete-task">Delete</button>' : '<button class="btn btn-soft" data-act="close-sheet">Cancel</button>') +
          '<button class="btn btn-primary" data-act="save-task">Save</button>' +
        '</div>';
    } else if (sheet.mode === 'project') {
      var sw = PALETTE.map(function (c) {
        return '<button class="chip" data-color="' + c + '" style="width:34px;height:34px;padding:0;border-radius:50%;background:' + c +
          ';border:3px solid ' + (draft.color === c ? '#0e2a27' : 'transparent') + '"></button>';
      }).join('');
      el.innerHTML = '<div class="grab"></div>' +
        '<h2 class="sheet-title">' + (draft.id ? 'Edit list' : 'New list') + '</h2>' +
        '<div class="field"><input id="f-pname" placeholder="List name" value="' + esc(draft.name) + '" autocomplete="off" style="width:100%;border:1.5px solid #e3efec;background:#f8fcfb;border-radius:14px;padding:13px 14px;font-size:16px;font-weight:600;outline:none"></div>' +
        '<div class="field"><label>Colour</label><div class="chips">' + sw + '</div></div>' +
        '<div class="sheet-actions">' +
          (draft.id ? '<button class="btn btn-ghost" data-act="delete-project">Delete</button>' : '<button class="btn btn-soft" data-act="close-sheet">Cancel</button>') +
          '<button class="btn btn-primary" data-act="save-project">Save</button>' +
        '</div>';
    } else if (sheet.mode === 'settings') {
      var st = hostStatus();
      var row = function (label, on, act, hint) {
        var val = st ? (on ? 'On' : 'Off') : 'In the app';
        return '<div class="set-row" data-set="' + act + '">' +
          '<div><div class="set-t">' + label + '</div>' + (hint ? '<div class="set-s">' + hint + '</div>' : '') + '</div>' +
          '<div class="set-v' + (st && on ? ' on' : '') + '">' + val + '</div></div>';
      };
      el.innerHTML = '<div class="grab"></div><h2 class="sheet-title">Reminders</h2>' +
        row('Notifications', st && st.notif, 'notif', 'A notification when a task with a time comes due') +
        row('Exact alarms', st && st.exact, 'exact', 'Without this, reminders can arrive minutes late') +
        row('Run in background', st && st.battery, 'battery', 'Huawei and other phones kill background apps unless you allow this') +
        '<div class="set-note">Reminders fire at the task\'s date and time. Tasks with a date but no time remind you at 9:00 AM.</div>' +
        '<div class="sheet-actions">' +
          '<button class="btn btn-soft" data-act="test-reminder">Send a test</button>' +
          '<button class="btn btn-primary" data-act="close-sheet">Done</button>' +
        '</div>';
    } else if (sheet.mode === 'theme') {
      var cur = state.theme || 'system';
      el.innerHTML = '<div class="grab"></div><h2 class="sheet-title">Appearance</h2>' +
        '<div class="theme-row">' +
          '<button class="theme-opt' + (cur === 'system' ? ' on' : '') + '" data-theme-opt="system"><div class="sw system"></div>System</button>' +
          '<button class="theme-opt' + (cur === 'light' ? ' on' : '') + '" data-theme-opt="light"><div class="sw light"></div>Light</button>' +
          '<button class="theme-opt' + (cur === 'dark' ? ' on' : '') + '" data-theme-opt="dark"><div class="sw dark"></div>Dark</button>' +
        '</div>' +
        '<div class="about-row"><span>Following</span><span>' + (cur === 'system' ? (systemDark() ? 'System · dark now' : 'System · light now') : 'Your choice') + '</span></div>' +
        '<div class="sheet-actions"><button class="btn btn-soft" data-act="close-sheet">Done</button></div>';
    } else if (sheet.mode === 'about') {
      var open = activeTasks().length, done = state.tasks.filter(function (t) { return t.done; }).length;
      el.innerHTML = '<div class="grab"></div><h2 class="sheet-title">About Tempo</h2>' +
        '<div class="about-row"><span>Version</span><span>' + APP_VERSION + '</span></div>' +
        '<div class="about-row"><span>Tasks</span><span>' + open + ' open · ' + done + ' done</span></div>' +
        '<div class="about-row"><span>Lists</span><span>' + state.projects.length + '</span></div>' +
        '<div class="about-row"><span>Storage</span><span>On this device only</span></div>' +
        '<div class="about-row"><span>Network</span><span>None</span></div>' +
        (window.TempoHost && window.TempoHost.diagnostics ? '<div class="about-row"><span>Engine</span><span>' + esc(String(window.TempoHost.diagnostics()).split('\n').slice(0,2).join(' · ')) + '</span></div>' : '') +
        '<div class="sheet-actions"><button class="btn btn-soft" data-act="close-sheet">Close</button></div>';
    }
  }

  function showSheet() {
    document.getElementById('scrim').classList.add('on');
    document.getElementById('sheet-wrap').classList.add('on');
  }

  function closeSheet() {
    sheet = null;
    document.getElementById('scrim').classList.remove('on');
    document.getElementById('sheet-wrap').classList.remove('on');
    var el = document.getElementById('f-title'); if (el) el.blur();
  }

  /* ---------------- confirm / toast ---------------- */

  function askConfirm(title, sub, okLabel, cb) {
    confirmCb = cb;
    document.getElementById('cf-title').textContent = title;
    document.getElementById('cf-sub').textContent = sub || '';
    document.getElementById('cf-yes').textContent = okLabel || 'Delete';
    document.getElementById('confirm').classList.add('on');
  }

  function closeConfirm() { confirmCb = null; document.getElementById('confirm').classList.remove('on'); }

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 2000);
  }

  /* ---------------- render ---------------- */

  function currentView() { if (!state.view) state.view = 'today'; return state.view; }

  function render() {
    var v = currentView();
    var title = 'Today', sub = longDate(todayISO()), back = false, tab = v;

    if (v === 'upcoming') { title = 'Upcoming'; sub = 'The next six weeks'; }
    else if (v === 'browse') { title = 'Browse'; sub = state.projects.length + ' list' + (state.projects.length === 1 ? '' : 's'); }
    else if (v === 'search') { title = 'Search'; sub = 'Every task and note'; }
    else if (v === 'unplanned') {
      title = 'Unplanned';
      sub = activeTasks().filter(function (t) { return !t.due; }).length + ' with no date';
      back = true; tab = 'browse';
    }
    else if (v === 'stats') {
      title = 'Stats';
      sub = state.tasks.filter(function (t) { return t.done; }).length + ' finished so far';
      back = true; tab = 'browse';
    }
    else if (v.indexOf('label:') === 0) {
      title = '#' + v.slice(6);
      sub = activeTasks().filter(function (t) { return (t.labels || []).indexOf(v.slice(6)) >= 0; }).length + ' open';
      back = true; tab = 'browse';
    }
    else if (v === 'done') {
      title = 'Done';
      sub = state.tasks.filter(function (t) { return t.done; }).length + ' completed';
      back = true; tab = 'browse';
    }
    else if (v.indexOf('project:') === 0) {
      var id = v.slice(8);
      var p = id === 'inbox' ? null : projectOf(id);
      title = p ? p.name : 'Inbox';
      sub = activeTasks().filter(function (t) { return id === 'inbox' ? !t.projectId : t.projectId === id; }).length + ' open';
      back = true; tab = 'browse';
    }

    document.getElementById('screen-title').textContent = title;
    document.getElementById('screen-sub').textContent = sub;
    document.getElementById('backBtn').classList.toggle('hidden', !back);

    var body;
    if (v === 'today') body = viewToday();
    else if (v === 'upcoming') body = viewUpcoming();
    else if (v === 'browse') body = viewBrowse();
    else if (v === 'search') body = viewSearch();
    else if (v === 'unplanned') body = viewUnplanned();
    else if (v === 'stats') body = viewStats();
    else if (v === 'done') body = viewDone();
    else if (v.indexOf('label:') === 0) body = viewLabel(v.slice(6));
    else body = viewProject(v.slice(8));

    document.getElementById('view').innerHTML = body;

    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('on', tabs[i].getAttribute('data-view') === tab);
  }

  function setView(v) {
    state.view = v;
    if (v === 'upcoming') { state.upcomingWeek = weekStartOf(todayISO()); state.upcomingFocus = null; }
    closeSettings();
    render();
    window.scrollTo(0, 0);
  }

  /* ---------------- task actions ---------------- */

  function toggleTask(id) {
    var t = findTask(id);
    if (!t) return;
    t.done = !t.done;
    t.completedAt = t.done ? Date.now() : null;
    var spawned = null;
    if (t.done && t.repeat && t.due) {
      var nd = nextDue(t.due, t.repeat);
      if (nd) {
        spawned = {
          id: uid(), title: t.title, notes: t.notes, due: nd, time: t.time, priority: t.priority,
          projectId: t.projectId, done: false, createdAt: Date.now(), completedAt: null,
          repeat: t.repeat, labels: (t.labels || []).slice(),
          subtasks: (t.subtasks || []).map(function (x) { return { id: uid(), title: x.title, done: false }; })
        };
        state.tasks.push(spawned);
      }
    }
    save(); render();
    if (spawned) toast('Done · next one ' + dueLabel(spawned.due).toLowerCase());
    else if (t.done) toast('Done · tap again to undo');
  }

  function toggleStep(taskId, idx) {
    var t = findTask(taskId);
    if (!t || !t.subtasks[idx]) return;
    t.subtasks[idx].done = !t.subtasks[idx].done;
    save(); render();
  }

  function readSheetFields() {
    var titleEl = document.getElementById('f-title');
    if (!titleEl) return false;
    var title = titleEl.value.trim();
    if (!title) { titleEl.focus(); toast('Give the task a name'); return false; }
    draft.title = title;
    var notesEl = document.getElementById('f-notes');
    draft.notes = notesEl ? notesEl.value.trim() : '';
    return true;
  }

  function saveTaskFromSheet() {
    if (!readSheetFields()) return;
    if (draft.id) {
      var t = findTask(draft.id);
      if (t) {
        t.title = draft.title; t.notes = draft.notes; t.due = draft.due || null; t.time = draft.time || null;
        t.priority = draft.priority; t.projectId = draft.projectId || null; t.subtasks = draft.subtasks;
        t.repeat = draft.repeat || null; t.labels = draft.labels.slice();
        delete t.sample;
      }
      toast('Task updated');
      if (t && t.time) askNotify();
    } else {
      state.tasks.push({
        id: uid(), title: draft.title, notes: draft.notes, due: draft.due || null, time: draft.time || null,
        priority: draft.priority, projectId: draft.projectId || null, done: false, createdAt: Date.now(),
        completedAt: null, subtasks: draft.subtasks, repeat: draft.repeat || null, labels: draft.labels.slice()
      });
      toast('Task added');
      if (draft.time) askNotify();
    }
    save(); closeSheet(); render();
  }

  function deleteTaskFromSheet() {
    if (!draft || !draft.id) return;
    var id = draft.id;
    askConfirm('Delete this task?', 'It will be removed for good.', 'Delete', function () {
      state.tasks = state.tasks.filter(function (t) { return t.id !== id; });
      save(); closeSheet(); render(); toast('Task deleted');
    });
  }

  function saveProjectFromSheet() {
    var el = document.getElementById('f-pname');
    if (!el) return;
    var name = el.value.trim();
    if (!name) { el.focus(); toast('Give the list a name'); return; }
    if (draft.id) {
      var p = projectOf(draft.id);
      if (p) { p.name = name; p.color = draft.color; }
      toast('List updated');
    } else {
      state.projects.push({ id: uid(), name: name, color: draft.color });
      toast('List created');
    }
    save(); closeSheet(); render();
  }

  function deleteProjectFromSheet() {
    if (!draft || !draft.id) return;
    var id = draft.id;
    var count = state.tasks.filter(function (t) { return t.projectId === id; }).length;
    askConfirm('Delete this list?', count ? 'Its ' + count + ' task' + (count === 1 ? '' : 's') + ' move to Inbox.' : 'The list is empty.', 'Delete', function () {
      state.tasks.forEach(function (t) { if (t.projectId === id) t.projectId = null; });
      state.projects = state.projects.filter(function (p) { return p.id !== id; });
      save(); closeSheet();
      if (currentView() === 'project:' + id) state.view = 'projects';
      render(); toast('List deleted');
    });
  }

  /* ---------------- menu ---------------- */

  function closeMenu() { closeSettings(); }

  function toggleMenu() { openSettings(); }

  function focusDay(iso) {
    state.upcomingWeek = weekStartOf(iso);
    state.upcomingFocus = iso;
    render();
    var el = document.getElementById('day-' + iso);
    if (el) {
      var top = el.getBoundingClientRect().top + (window.pageYOffset || 0) - 104;
      window.scrollTo({ top: top < 0 ? 0 : top, behavior: 'smooth' });
    }
  }

  /* ---------------- events ---------------- */

  document.addEventListener('click', function (e) {
    var el = handlerFor(e.target);
    if (!el) return;


    var v;
    if ((v = el.getAttribute('data-view'))) { setView(v); return; }
    if ((v = el.getAttribute('data-toggle'))) { toggleTask(v); return; }
    if ((v = el.getAttribute('data-step'))) { var a = v.split(':'); toggleStep(a[0], +a[1]); return; }
    if ((v = el.getAttribute('data-step-tick'))) { var st = draft.subtasks[+v]; if (st) { st.done = !st.done; renderSheet(); } return; }
    if ((v = el.getAttribute('data-step-del'))) { draft.subtasks.splice(+v, 1); renderSheet(); return; }
    if ((v = el.getAttribute('data-edit'))) { openSheetTask(v); return; }
    if ((v = el.getAttribute('data-day')) && !el.hasAttribute('data-act')) { focusDay(v); return; }
    if ((v = el.getAttribute('data-cal'))) { draft.due = v; draft.pickOpen = false; refreshDueField(); return; }
    if ((v = el.getAttribute('data-calnav'))) { shiftCal(+v); return; }
    if ((v = el.getAttribute('data-project'))) { setView('project:' + v); return; }
    if ((v = el.getAttribute('data-label-view'))) { setView('label:' + v); return; }
    if ((v = el.getAttribute('data-label'))) {
      var ln = v;
      var at = draft.labels.indexOf(ln);
      if (at >= 0) draft.labels.splice(at, 1); else if (draft.labels.length < 6) draft.labels.push(ln);
      refreshLabelField();
      return;
    }
    if ((v = el.getAttribute('data-color'))) { draft.color = v; renderSheet(); return; }
    if ((v = el.getAttribute('data-theme-opt'))) { setTheme(v); renderSheet(); return; }
    if ((v = el.getAttribute('data-set'))) {
      try {
        if (v === 'notif' && window.TempoHost) window.TempoHost.ensureNotifications();
        else if (v === 'exact' && window.TempoHost) window.TempoHost.requestExactAlarms();
        else if (v === 'battery' && window.TempoHost) window.TempoHost.requestBatteryExemption();
        else toast('Only works in the installed app');
      } catch (e) {}
      setTimeout(function () { if (sheet && sheet.mode === 'settings') renderSheet(); }, 900);
      return;
    }
    if (el.hasAttribute('data-due')) { draft.due = el.getAttribute('data-due'); draft.pickOpen = false; refreshDueField(); return; }
    if (el.hasAttribute('data-time')) { draft.time = el.getAttribute('data-time'); document.getElementById('timeChips').innerHTML = timeChips(); return; }
    if (el.hasAttribute('data-repeat')) { draft.repeat = el.getAttribute('data-repeat') || null; document.getElementById('repeatChips').innerHTML = repeatChips(); return; }
    if (el.hasAttribute('data-pri')) { draft.priority = +el.getAttribute('data-pri'); document.getElementById('priChips').innerHTML = priChips(); return; }
    if (el.hasAttribute('data-proj')) { draft.projectId = el.getAttribute('data-proj'); document.getElementById('projChips').innerHTML = projChips(); return; }

    var act = el.getAttribute('data-act');
    if (act === 'quick-add') {
      var qi = document.getElementById('quick-input');
      if (qi && qi.value.trim()) { addFromQuick(qi.value); qi.value = ''; }
      else if (qi) qi.focus();
    } else if (act === 'new-task') {
      var d = {};
      var qi2 = document.getElementById('quick-input');
      if (qi2 && qi2.value.trim()) {
        var pq = parseQuick(qi2.value);
        d.title = pq.title; d.due = pq.due || ''; d.time = pq.time || '';
        d.priority = pq.priority; d.repeat = pq.repeat || null; d.projectId = pq.projectId || '';
      }
      if (!d.due) {
        if (currentView() === 'today') d.due = todayISO();
        else if (currentView() === 'upcoming') d.due = state.upcomingFocus || '';
      }
      if (currentView().indexOf('project:') === 0 && !d.projectId) {
        var pid = currentView().slice(8);
        d.projectId = pid === 'inbox' ? '' : pid;
      }
      openSheetTask(null, d);
    } else if (act === 'export-data') { exportData();
    } else if (act === 'import-data') { importData();
    } else if (act === 'search') { openSheetSearch();
    } else if (act === 'push-overdue') {
      var t0 = todayISO();
      state.tasks.forEach(function (x) { if (!x.done && x.due && x.due < t0) x.due = t0; });
      save(); render(); openSettings(); toast('Overdue moved to today');
    } else if (act === 'push-tomorrow') {
      var t1 = todayISO(), tm = addDays(t1, 1), n = 0;
      state.tasks.forEach(function (x) { if (!x.done && x.due === t1) { x.due = tm; n++; } });
      save(); render(); openSettings(); toast(n + ' moved to tomorrow');
    } else if (act === 'toggle-sort') {
      state.sortMode = (state.sortMode || 'priority') === 'priority' ? 'time' : 'priority';
      save(); render(); openSettings(); toast('Sorted by ' + (state.sortMode === 'priority' ? 'priority' : 'time'));
    } else if (act === 'show-all-steps') { draft.showAllSteps = true; renderSheet();
    } else if (act === 'add-step') {
      var si = document.getElementById('f-step');
      if (si && si.value.trim()) {
        draft.subtasks.push({ id: uid(), title: si.value.trim(), done: false });
        renderSheet();
        var again = document.getElementById('f-step');
        if (again) again.focus();
      }
    } else if (act === 'strip-prev' || act === 'strip-next') {
      var base = state.upcomingWeek || weekStartOf(todayISO());
      state.upcomingWeek = addDays(base, act === 'strip-next' ? 7 : -7);
      state.upcomingFocus = null;
      render(); window.scrollTo(0, 0);
    } else if (act === 'strip-today') {
      state.upcomingWeek = weekStartOf(todayISO());
      state.upcomingFocus = todayISO();
      render(); window.scrollTo(0, 0);
    } else if (act === 'add-on') {
      openSheetTask(null, { due: el.getAttribute('data-day') });
    } else if (act === 'cal-toggle') {
      draft.pickOpen = !draft.pickOpen;
      draft.calMonth = draft.due ? draft.due.slice(0, 7) : todayISO().slice(0, 7);
      refreshDueField();
    } else if (act === 'open-settings') { openSettings();
    } else if (act === 'open-stats') { setView('stats');
    } else if (act === 'add-label') {
      var li = document.getElementById('f-label');
      var val = li ? li.value.trim().replace(/^#+/, '').toLowerCase().replace(/\s+/g, '-') : '';
      if (val && draft.labels.indexOf(val) < 0 && draft.labels.length < 6) {
        draft.labels.push(val);
        refreshLabelField();
        var again = document.getElementById('f-label');
        if (again) { again.value = ''; again.focus(); }
      } else if (val && draft.labels.length >= 6) { toast('Six labels is the limit'); }
      else if (li) li.focus();
    } else if (act === 'search-clear') {
      searchQ = '';
      var si0 = document.getElementById('search-input');
      if (si0) { si0.value = ''; si0.focus(); }
      var sb0 = document.getElementById('searchBody');
      if (sb0) sb0.innerHTML = searchBodyHTML();
    } else if (act === 'save-task') saveTaskFromSheet();
    else if (act === 'delete-task') deleteTaskFromSheet();
    else if (act === 'close-sheet') closeSheet();
    else if (act === 'new-project') openSheetProject(null);
    else if (act === 'save-project') saveProjectFromSheet();
    else if (act === 'delete-project') deleteProjectFromSheet();
    else if (act === 'dismiss-tip') { state.tipDismissed = true; save(); render(); }
    else if (act === 'clear-completed') {
      closeMenu();
      askConfirm('Clear completed?', 'Every finished task is removed from Done.', 'Clear', function () {
        state.tasks = state.tasks.filter(function (t) { return !t.done; });
        save(); render(); toast('Completed tasks cleared');
      });
    } else if (act === 'remove-samples') {
      closeMenu();
      state.tasks = state.tasks.filter(function (t) { return !t.sample; });
      save(); render(); toast('Example tasks removed');
    } else if (act === 'about') { openSheetAbout(); }
    else if (act === 'appearance') { openSheetTheme(); }
    else if (act === 'reminders') { openSheetSettings(); }
    else if (act === 'test-reminder') {
      try { if (window.TempoHost && window.TempoHost.testReminder) { window.TempoHost.testReminder(); toast('Test reminder sent'); } else { toast('Only works in the installed app'); } } catch (e) {}
    }
  });

  document.addEventListener('input', function (e) {
    var id = e.target.id;
    if (id === 'search-input') {
      searchQ = e.target.value;
      var sb = document.getElementById('searchBody');
      if (sb) sb.innerHTML = searchBodyHTML();
      return;
    }
    if (id === 'f-time') { draft.time = e.target.value; document.getElementById('timeChips').innerHTML = timeChips(); }
    var se = e.target.getAttribute && e.target.getAttribute('data-step-edit');
    if (se != null && draft.subtasks[+se]) draft.subtasks[+se].title = e.target.value;
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'search-input') { e.preventDefault(); e.target.blur(); return; }
    if (e.target.id === 'quick-input') { e.preventDefault(); addFromQuick(e.target.value); e.target.value = ''; e.target.blur(); }
    else if (e.target.id === 'f-title') { e.preventDefault(); saveTaskFromSheet(); }
    else if (e.target.id === 'f-label') { e.preventDefault(); var lb = document.querySelector('[data-act="add-label"]'); if (lb) lb.click(); }
    else if (e.target.id === 'f-step') { e.preventDefault(); var b = document.querySelector('[data-act="add-step"]'); if (b) b.click(); }
  });

  document.getElementById('confirm').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-cf]') : null;
    if (!b) return;
    if (b.getAttribute('data-cf') === 'yes') { var cb = confirmCb; closeConfirm(); if (cb) cb(); }
    else closeConfirm();
  });

  document.getElementById('scrim').addEventListener('click', closeSheet);
  document.getElementById('settingsBack').addEventListener('click', function () { closeSettings(); });
  document.getElementById('backBtn').addEventListener('click', function () {
    var v = currentView();
    if (v.indexOf('project:') === 0 || v.indexOf('label:') === 0 || v === 'unplanned' || v === 'done' || v === 'stats') setView('browse');
    else setView('today');
  });

  window.tempoHandleBack = function () {
    if (confirmCb) { closeConfirm(); return true; }
    if (menuOpen) { closeMenu(); return true; }
    if (sheet) { closeSheet(); return true; }
    var v = currentView();
    if (v.indexOf('project:') === 0 || v.indexOf('label:') === 0 || v === 'unplanned' || v === 'done' || v === 'stats') { setView('browse'); return true; }
    if (v !== 'today') { setView('today'); return true; }
    return false;
  };

  window.TempoTest = {
    parseQuick: parseQuick, fmtTime: fmtTime, nextDue: nextDue, addDays: addDays, diffDays: diffDays,
    dueLabel: dueLabel, weekStartOf: weekStartOf, shortDate: shortDate, isoOf: isoOf, todayISO: todayISO,
    parseISO: parseISO, tasksForDate: tasksForDate, sortTasks: sortTasks, overdueTasks: overdueTasks,
    activeTasks: activeTasks, state: function () { return state; }, save: save, render: render
  };

  /* ---------------- boot ---------------- */

  load();
  state.view = 'today';
  applyTheme();
  try {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var onChange = function () { if ((state.theme || 'system') === 'system') { applyTheme(); render(); } };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  } catch (e) {}
  window.tempoApplySystemTheme = function () { applyTheme(); render(); };
  pushNative();
  window.tempoResume = function () {
    try {
      var raw = window.TempoHost && window.TempoHost.takePending ? window.TempoHost.takePending() : null;
      var ops = raw ? (JSON.parse(raw) || []) : [];
      var changed = false;
      ops.forEach(function (op) {
        if (String(op).indexOf('complete:') === 0) {
          var t = findTask(String(op).slice(9));
          if (t && !t.done) { t.done = true; t.completedAt = Date.now(); changed = true; }
        }
      });
      if (changed) { save(); render(); }
    } catch (e) {}
    if (sheet && sheet.mode === 'settings') renderSheet();
  };
  window.tempoOpenTask = function (id) {
    if (findTask(id)) { closeMenu(); openSheetTask(id); }
  };
  window.tempoPermissionsChanged = function () {
    if (sheet && sheet.mode === 'settings') renderSheet();
  };
  render();
})();
