/* =====================================================================
   AGENT 1: UI/UX Architect — панель инструментов, раскладка с
   изменяемыми размерами, консоль, модальные окна (настройки, справка,
   экспорт, перевод, проекты/примеры/файл/история), темы, горячие
   клавиши, тосты, справка (тур 30: без самотестирования), отладочный интерфейс.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;

  /* тур 60: счётчики троттлинга print-потока (защита от print в цикле) */
  var cwT0 = 0, cwN = 0, cwDrop = 0, cwTimer = 0;

  var ui = {
    /* ================= ИНИЦИАЛИЗАЦИЯ ================= */
    init: function () {
      var self = this, U = IDE.utils;
      this.body = document.body;
      // язык селектор
      var sel = U.qs('#langSel');
      /* тур 34: порядок языков — из ТЗ владельца; тур 36: названия —
         оригинальные (Python, Java, JavaScript, C++, Pascal, КуМИР, 1С) */
      var order = ['python', 'java', 'javascript', 'c', 'pascal', 'kumir', 'onesc'];
      sel.innerHTML = order.map(function (id) {
        var L = IDE.langs[id];
        return '<option value="' + id + '">' + L.label + '</option>';
      }).join('');
      sel.addEventListener('change', function () {
        var next = sel.value, prev = IDE.app.state.lang;
        if (next === prev) return;
        var hasCode = IDE.editor.getText().trim();
        if (!hasCode) { IDE.app.setLanguage(next); return; }
        // есть код: спросить про перевод (п.4 тура 9)
        var U2 = IDE.utils, body = U2.el('div');
        body.appendChild(U2.el('p', { text: IDE.i18n.t('askTrBody').replace('%1', IDE.langs[prev].label).replace('%2', IDE.langs[next].label) }));
        self.modal({
          title: '🔄 ' + IDE.i18n.t('askTrTitle'),
          body: body,
          footer: [
            { label: IDE.i18n.t('close'), close: true, onClick: function () { sel.value = IDE.app.state.lang; } },
            { label: IDE.i18n.t('askTrEmpty'), close: true, onClick: function () { IDE.app.setLanguage(next); IDE.editor.setText(''); IDE.app.state.code = ''; IDE.app.liveCheck(); } },
            { label: '🔄 ' + IDE.i18n.t('askTrYes'), primary: true, close: true, onClick: function () { IDE.app.translateTo(next); sel.value = IDE.app.state.lang; } }
          ]
        });
      });
      // кнопки
      var bind = function (id, fn) { U.qs(id).addEventListener('click', fn); };
      bind('#btnRun', function () { IDE.app.run(); });
      bind('#btnStop', function () { IDE.app.stop(); });
      bind('#btnClear', function () { IDE.app.clearAll(); });
      // баннер ошибок: крестик скрывает сообщения до следующего запуска
      var bClose = U.qs('#errBannerClose');
      if (bClose) bClose.addEventListener('click', function () {
        if (IDE.app) { IDE.app._bannerDismissed = true; IDE.app.setErrBanner(null); }
      });
      bind('#btnSave', function () { self.openSaveDialog(); });
      bind('#btnLoad', function () { self.openLoadDialog(); });
      bind('#btnTranslate', function () { self.openTranslateDialog(); });
      bind('#btnExport', function () { self.openExportDialog(); });
      bind('#btnSettings', function () { self.openSettings(); });
      bind('#btnHelp', function () { self.openHelp(); });
      bind('#btnTheme', function () { IDE.app.toggleTheme(); });
      bind('#btnPng', function () { IDE.app.exportPNG(); });
      bind('#btnDetach', function () {
        if (!IDE.gfx.detach()) {
          self.toast(IDE.i18n.lang === 'en' ? 'Pop-up blocked — canvas maximized instead' : 'Всплывающее окно заблокировано — разворачиваю холст', 'warn');
          self.toggleMaximize();
        }
      });
      bind('#btnMaximize', function () { self.toggleMaximize(); });
      bind('#btnConsoleClear', function () { self.consoleClear(); });
      bind('#btnBottomHide', function () { self.body.classList.toggle('console-hidden'); });
      // вкладки нижней панели
      U.qsa('.btab').forEach(function (tab) {
        tab.addEventListener('click', function () {
          U.qsa('.btab').forEach(function (t2) { t2.classList.remove('active'); });
          tab.classList.add('active');
          var which = tab.getAttribute('data-tab');
          U.qs('#consoleOut').style.display = which === 'console' ? 'block' : 'none';
          U.qs('#varsPanel').style.display = which === 'vars' ? 'block' : 'none';
        });
      });
      // сплиттеры
      this.initSplitters();
      // поиск
      U.qs('#findInput').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); IDE.editor.findNext(e.shiftKey ? -1 : 1, this.value); self.updateFindCount(); }
      });
      U.qs('#findNext').addEventListener('click', function () { IDE.editor.findNext(1, U.qs('#findInput').value); self.updateFindCount(); });
      U.qs('#findPrev').addEventListener('click', function () { IDE.editor.findNext(-1, U.qs('#findInput').value); self.updateFindCount(); });
      U.qs('#findClose').addEventListener('click', function () { self.closeFind(); });
      U.qs('#replaceOne').addEventListener('click', function () {
        IDE.editor.replaceOne(U.qs('#findInput').value, U.qs('#replaceInput').value);
        self.updateFindCount();
      });
      U.qs('#replaceAll').addEventListener('click', function () {
        IDE.editor.replaceAll(U.qs('#findInput').value, U.qs('#replaceInput').value);
        self.updateFindCount();
      });
      // консольный ввод
      var cin = U.qs('#consoleInput');
      cin.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        var val = cin.value;
        cin.value = '';
        if (self.awaiting) {
          self.consoleWrite((self.awaiting.prompt || '') + val, 'in', true);
          var cb = self.awaiting.resolve;
          self.awaiting = null;
          self.setAwaitingUI(false);
          cb(val);
        } else {
          IDE.app.consoleEval(val);
        }
      });
      // глобальные горячие клавиши
      g.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key === '\n')) {
          e.preventDefault(); IDE.app.run(); return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
          e.preventDefault(); IDE.app.saveCurrent(true); return;
        }
        if (e.key === 'F1') { e.preventDefault(); self.openHelp(); return; }
        /* тур 39: F3/Shift+F3 — ГЛОБАЛЬНО (работает и при фокусе в поле поиска,
           и после клика по кнопкам; раньше — только из редактора) */
        if (e.key === 'F3') {
          e.preventDefault();
          if (IDE.editor && IDE.editor.findNext) {
            var fIn = IDE.utils.qs('#findInput');
            IDE.editor.findNext(e.shiftKey ? -1 : 1, fIn && fIn.value ? fIn.value : undefined);
            if (self.updateFindCount) self.updateFindCount();
          }
          return;
        }
        if (e.key === 'Escape') {
          if (self.awaiting) return; // Esc не должен глотать ввод
          /* тур 39 (жалоба): Esc не останавливал АНИМАЦИЮ — после старта
             draw-скетча state.running уже false (кадры крутит rAF-цикл
             gfx._looping), и проверка «if (running)» не срабатывала.
             Приоритет: открытая модалка — закрыть её; иначе — стоп скетча. */
          var modalOpen = IDE.utils.qs('#modalRoot').children.length > 0;
          if (modalOpen) { self.closeAllModals(); return; }
          if (IDE.app.state.running || (IDE.gfx && IDE.gfx._looping)) { IDE.app.stop(); return; }
          self.closeAllModals();
        }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'F2')) { e.preventDefault(); IDE.app.stop(); }
      });
      // тема из настроек применяется в app.boot
      this.applyI18n();
    },

    /* ================= ПЕРЕВОД ИНТЕРФЕЙСА ================= */
    applyI18n: function () {
      var t = IDE.i18n.t.bind(IDE.i18n);
      IDE.utils.qsa('[data-i18n-aria]').forEach(function (el) {   // тур 31, задание 10: a11y-подписи
        var kA = el.getAttribute('data-i18n-aria');
        if (kA) el.setAttribute('aria-label', IDE.i18n.t(kA));
      });
      IDE.utils.qsa('[data-i18n]').forEach(function (el) {
        var k = el.getAttribute('data-i18n');
        var v = t(k);
        if (v !== k) el.textContent = v;
      });
    },

    /* ================= СПЛИТТЕРЫ ================= */
    initSplitters: function () {
      var U = IDE.utils, self = this;
      function drag(splitEl, apply) {
        splitEl.addEventListener('mousedown', function (e) {
          e.preventDefault();
          splitEl.classList.add('drag');
          document.body.style.userSelect = 'none';
          function move(ev) { apply(ev); }
          function up() {
            splitEl.classList.remove('drag');
            document.body.style.userSelect = '';
            g.removeEventListener('mousemove', move);
            g.removeEventListener('mouseup', up);
          }
          g.addEventListener('mousemove', move);
          g.addEventListener('mouseup', up);
        });
      }
      // вертикальный: редактор | холст
      drag(U.qs('#splitV'), function (ev) {
        var main = U.qs('#main').getBoundingClientRect();
        var frac = U.clamp((ev.clientX - main.left) / main.width, 0.15, 0.85);
        U.qs('#editorPane').style.flex = '0 0 ' + (frac * 100) + '%';
        U.qs('#canvasPane').style.flex = '1 1 ' + ((1 - frac) * 100) + '%';
      });
      // горизонтальный: главное | консоль
      drag(U.qs('#splitH'), function (ev) {
        var h = U.clamp(g.innerHeight - ev.clientY - 24, 34, g.innerHeight * 0.7);
        U.qs('#bottomPane').style.flexBasis = h + 'px';
      });
    },
    toggleMaximize: function () {
      var maxed = this.body.classList.toggle('canvas-max');
      IDE.utils.qs('#btnMaximize').textContent = maxed ? '⤢' : '⛶';
      IDE.utils.qs('#btnMaximize').title = maxed ? IDE.i18n.t('canvasRestore') : IDE.i18n.t('canvasMax');
    },

    /* ================= КОНСОЛЬ ================= */
    consoleWrite: function (text, cls, raw) {
      var out = IDE.utils.qs('#consoleOut');
      /* тур 60: защита от print-потока в цикле — иначе тысячи DOM-узлов в кадр
         вешают вкладку (скетч «заливка Вороного» печатал len() на каждую точку).
         Порог 200 строк/сек, лишнее схлопывается в сводку; ошибки/предупреждения/
         ввод не ограничиваются */
      if (cls === 'log' || cls === undefined) {
        var cwNow = Date.now();
        if (!cwT0 || cwNow - cwT0 >= 1000) { cwT0 = cwNow; cwN = 0; }
        if (cwN >= 200) {
          cwDrop++;
          if (!cwTimer) {
            cwTimer = setTimeout(function () {
              cwTimer = 0;
              var n = cwDrop; cwDrop = 0;
              if (n > 0) IDE.ui.consoleWrite('⋯ print: скрыто ' + n + ' выводов — очень частый print (цикл?)', 'log');
            }, 400);
          }
          return;
        }
        cwN++;
      }
      var div = document.createElement('div');
      div.className = 'c-line c-' + (cls || 'log');
      // подсветка ссылок на строки: «(строка N)» → клик
      var t = String(text);
      var html = IDE.utils.esc(t).replace(/\(строка (\d+)\)/g, function (m, n) {
        return '(<span class="lnref" data-line="' + n + '">строка ' + n + '</span>)';
      });
      div.innerHTML = html;
      out.appendChild(div);
      out.scrollTop = out.scrollHeight;
      if (out.childElementCount > 500) out.removeChild(out.firstChild);
    },
    consoleSep: function () {
      var out = IDE.utils.qs('#consoleOut');
      var div = document.createElement('div');
      div.className = 'c-line c-sep';
      div.textContent = '─'.repeat(60);
      out.appendChild(div);
      out.scrollTop = out.scrollHeight;
    },
    consoleClear: function () { IDE.utils.qs('#consoleOut').innerHTML = ''; cwN = 0; cwDrop = 0; cwT0 = 0; if (cwTimer) { clearTimeout(cwTimer); cwTimer = 0; } },
    consoleAwaitInput: function (prompt, resolve, reject) {
      var self = this;
      this.awaiting = { prompt: prompt, resolve: resolve, reject: reject };
      this.setAwaitingUI(true);
      var cin = IDE.utils.qs('#consoleInput');
      cin.focus();
      cin.placeholder = IDE.i18n.t('inputPrompt');
    },
    setAwaitingUI: function (on) {
      var p = IDE.utils.qs('#consolePrompt');
      p.className = on ? 'awaiting' : '';
      p.textContent = on ? '⌨' : '›';
      if (!on) IDE.utils.qs('#consoleInput').placeholder = IDE.i18n.lang === 'en'
        ? 'Type an expression to evaluate' : 'Выражение для вычисления (например, x * 2)';
    },
    cancelAwaiting: function () {
      if (this.awaiting) {
        var rej = this.awaiting.reject;
        this.awaiting = null;
        this.setAwaitingUI(false);
        if (rej) rej(new Error('cancel'));
      }
    },
    showVars: function (vars, focus) {
      var tb = IDE.utils.qs('#varsTable tbody');
      // тур 28 (п.2): функции НЕ выводим — только данные со значением
      // (раньше setup/draw/пользовательские def засоряли таблицу строками «⟨функция⟩»)
      var HIDDEN = {};   // служебные имена не показываются
      // тур 28 (п.3): панель можно выключить в ⚙ (тяжёлые проекты, слабые ПК)
      if (vars === null || (IDE.app.settings && IDE.app.settings.varsPanel === false)) {
        tb.innerHTML = '';
        var off = IDE.utils.qs('#varsEmpty');
        if (off) { off.style.display = 'block'; off.textContent = IDE.i18n.t('varsOff'); }
        if (focus) this.focusVarsTab();
        return;
      }
      var keys = Object.keys(vars).filter(function (k) {
        return k.slice(0, 2) !== '__' && !HIDDEN[k] && typeof vars[k] !== 'function';
      }).sort();
      var emptyEl = IDE.utils.qs('#varsEmpty');
      if (emptyEl) emptyEl.textContent = IDE.i18n.t('varsEmpty');
      tb.innerHTML = keys.map(function (k) {
        var v;
        if (typeof vars[k] === 'function') v = fnLabel;   // исходник функции НЕ выводим
        else {
          try { v = IDE.rt.fmt(vars[k], IDE.rt.current ? IDE.rt.current.profile : 'js'); }
          catch (e) { v = '…'; }
        }
        v = String(v);
        if (v.length > 160) v = v.slice(0, 157) + '…';
        return '<tr><td>' + IDE.utils.esc(k) + '</td><td>' + IDE.utils.esc(v) + '</td></tr>';
      }).join('');
      IDE.utils.qs('#varsEmpty').style.display = keys.length ? 'none' : 'block';
      if (focus) this.focusVarsTab();
    },
    /** тур 31, задание 12: статические объявления (до запуска) — «(не инициализирована)» */
    showVarsStatic: function (names) {
      if (IDE.app.settings && IDE.app.settings.varsPanel === false) return;
      if (!names || !names.length) return;      // объявлений нет — панель как была
      var tb = IDE.utils.qs('#varsTable tbody');
      if (!tb) return;
      var notInit = IDE.i18n.t('varsNotInit');
      tb.innerHTML = names.map(function (k) {
        return '<tr><td>' + IDE.utils.esc(k) + '</td><td class="var-static">' + IDE.utils.esc(notInit) + '</td></tr>';
      }).join('');
      var emptyEl = IDE.utils.qs('#varsEmpty');
      if (emptyEl) emptyEl.style.display = 'none';
    },
    /** Активировать вкладку «Переменные» нижней панели */
    focusVarsTab: function () {
      var U = IDE.utils;
      U.qsa('.btab').forEach(function (t2) {
        var on = t2.getAttribute('data-tab') === 'vars';
        t2.classList.toggle('active', on);
      });
      var co = U.qs('#consoleOut'), vp = U.qs('#varsPanel');
      if (co) co.style.display = 'none';
      if (vp) vp.style.display = 'block';
      if (this.body && this.body.classList.contains('console-hidden')) this.body.classList.remove('console-hidden');
    },
    setRunState: function (state, extra) {
      var el = IDE.utils.qs('#runState');
      var t = IDE.i18n.t;
      if (state === 'running') { el.className = 'run-state running'; el.textContent = '● ' + (t('run')) + (extra ? ' ' + extra : ''); }
      else if (state === 'anim') { el.className = 'run-state ok'; el.textContent = '▶ ' + (IDE.i18n.lang === 'en' ? 'animation' : 'анимация'); }
      else { el.className = 'run-state'; el.textContent = extra || ''; }
      IDE.utils.qs('#btnRun').disabled = state === 'running';
      // анимация (draw-цикл): Стоп обязан быть доступен — это единственный способ её прервать
      IDE.utils.qs('#btnStop').disabled = state !== 'running' && state !== 'anim';
    },
    updatePosStatus: function (line, col) {
      IDE.utils.qs('#stPos').textContent = (IDE.i18n.lang === 'en' ? 'Ln ' : 'Стр ') + line + (IDE.i18n.lang === 'en' ? ', Col ' : ', Кол ') + col;
    },
    onMouseMove: function (x, y) {
      IDE.utils.qs('#coordsLabel').textContent = 'x: ' + x + ', y: ' + y;
    },
    status: function (msg, cls) {
      var el = IDE.utils.qs('#stMsg');
      el.textContent = msg || '';
      el.className = cls || '';
    },
    toast: function (msg, kind) {
      var root = IDE.utils.qs('#toastRoot');
      var d = IDE.utils.el('div', { class: 'toast' + (kind ? ' ' + kind : ''), text: msg });
      root.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 3500);
    },

    onRuntimeError: function (e) { IDE.app.reportError(e); },

    /* ================= ПОИСК ================= */
    openFind: function (withReplace) {
      var bar = IDE.utils.qs('#findBar');
      bar.style.display = 'flex';
      var fi = IDE.utils.qs('#findInput');
      fi.focus();
      var ta = IDE.editor.ta;
      if (ta.selectionStart !== ta.selectionEnd) fi.value = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      fi.select();
      this.updateFindCount();
    },
    closeFind: function () {
      IDE.utils.qs('#findBar').style.display = 'none';
      IDE.editor.focus();
    },
    updateFindCount: function () {
      var q = IDE.utils.qs('#findInput').value;
      var n = IDE.editor.findCount(q);
      IDE.utils.qs('#findCount').textContent = q ? (n + ' ' + (IDE.i18n.lang === 'en' ? 'matches' : 'совп.')) : '';
    },

    /* ================= МОДАЛЬНЫЕ ОКНА ================= */
    /* ================= ВКЛАДКИ ФАЙЛОВ (тур 56) ================= */
    /** Панель вкладок: главная program.<ext> + дополнительные файлы + «+».
        Точка ● — файл изменён относительно последней точки «сохранено». */
    renderTabs: function () {
      var U = IDE.utils, app = IDE.app;
      var bar = U.qs('#tabBar');
      if (!bar || !app) return;
      bar.innerHTML = '';
      var en = IDE.i18n.lang === 'en';
      var L = IDE.langs[app.state.lang] || {};
      var ext = L.ext || 'txt';
      var snap = null;
      try { snap = app._snap ? JSON.parse(app._snap) : null; } catch (e) {}
      var snapTab = function (name) {
        if (!snap) return false;
        for (var i = 0; i < (snap.tabs || []).length; i++)
          if (snap.tabs[i].name === name) return snap.tabs[i].content;
        return false;
      };
      var mainName = app.state.mainName || ('program.' + ext);
      var mainEl = U.el('div', {
        class: 'tab main-tab' + (app.state.activeTab ? '' : ' active'),
        text: mainName, tabindex: '0', role: 'tab',
        title: en ? 'Main file — the program starts here; code tabs join before it'
                  : 'Главный файл — программа начинается здесь; код-вкладки присоединяются перед ним'
      });
      mainEl.setAttribute('aria-selected', app.state.activeTab ? 'false' : 'true');
      if (snap && snap.code !== app.state.code) mainEl.appendChild(U.el('span', { class: 'tab-dot', text: ' ●' }));
      var actMain = function () { app.tabSwitch(null); };
      mainEl.addEventListener('click', actMain);
      mainEl.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); actMain(); } });
      bar.appendChild(mainEl);
      (app.state.tabs || []).forEach(function (t) {
        var el = U.el('div', {
          class: 'tab' + (t.kind === 'text' ? ' tab-text' : '') + (app.state.activeTab === t.name ? ' active' : ''),
          tabindex: '0', role: 'tab',
          title: t.kind === 'text'
            ? (en ? 'Text file — data for loadStrings()' : 'Текстовый файл — данные для loadStrings()')
            : (en ? 'Code tab — joins the program before the main file' : 'Код-вкладка — присоединяется к программе перед главным файлом')
        });
        el.setAttribute('aria-selected', app.state.activeTab === t.name ? 'true' : 'false');
        el.appendChild(U.el('span', { text: t.name }));
        var sc = snapTab(t.name);
        if (snap && (sc === false || sc !== t.content)) el.appendChild(U.el('span', { class: 'tab-dot', text: ' ●' }));
        var x = U.el('span', { class: 'tab-x', text: '×', title: en ? 'Close file' : 'Закрыть файл' });
        x.setAttribute('role', 'button');
        x.addEventListener('click', function (e) { e.stopPropagation(); app.tabClose(t.name); });
        el.appendChild(x);
        var act = function () { app.tabSwitch(t.name); };
        el.addEventListener('click', act);
        el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
        el.addEventListener('dblclick', function () { IDE.ui.tabDialog(t.name); });
        bar.appendChild(el);
      });
      var plus = U.el('button', {
        class: 'tab-plus', text: '+',
        title: en ? 'New file… (code tab or text data)' : 'Новый файл… (код-вкладка или текстовые данные)'
      });
      plus.addEventListener('click', function () { IDE.ui.tabDialog(null); });
      bar.appendChild(plus);
    },
    /** Диалог «Новый файл» / «Переименовать» (тур 56) */
    tabDialog: function (renameName) {
      var U = IDE.utils, app = IDE.app, en = IDE.i18n.lang === 'en';
      var isRename = !!renameName;
      var tab = isRename ? app.activeTabObj(renameName) : null;
      if (isRename && !tab) return;
      var L = IDE.langs[app.state.lang] || {};
      var ext = L.ext || 'txt';
      var body = U.el('div');
      body.appendChild(U.el('p', {
        text: isRename
          ? (en ? 'New name for the file:' : 'Новое имя файла:')
          : (en ? 'Additional project file. Code tabs join the program (like Processing tabs); text files are data available via loadStrings("name").'
                : 'Дополнительный файл проекта. Код-вкладки присоединяются к программе (как табы Processing); текстовые файлы — данные, доступные через loadStrings("имя").'),
        style: { color: 'var(--text-dim)', fontSize: '12px', margin: '0 0 10px 0' }
      }));
      var input = U.el('input', { type: 'text', value: isRename ? tab.name : '' });
      input.setAttribute('style', 'width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg3);color:var(--text);font:13px Consolas,Menlo,monospace;');
      input.placeholder = isRename ? tab.name : (en ? 'file name, e.g. classes.' + ext + ' or data.txt' : 'имя файла, например classes.' + ext + ' или data.txt');
      body.appendChild(input);
      var kindWrap = null, rbCode = null, rbText = null;
      if (!isRename) {
        kindWrap = U.el('div', { style: 'display:flex;gap:18px;margin-top:12px;align-items:center;' });
        rbCode = U.el('input', { type: 'radio', name: 'mcTabKind', value: 'code' });
        rbCode.checked = true;
        var lbC = U.el('label', { style: 'display:flex;gap:6px;align-items:center;cursor:pointer;' });
        lbC.appendChild(rbCode);
        lbC.appendChild(U.el('span', { text: en ? 'Code (' + (L.label || '') + ')' : 'Код (' + (L.label || '') + ')' }));
        rbText = U.el('input', { type: 'radio', name: 'mcTabKind', value: 'text' });
        var lbT = U.el('label', { style: 'display:flex;gap:6px;align-items:center;cursor:pointer;' });
        lbT.appendChild(rbText);
        lbT.appendChild(U.el('span', { text: en ? 'Text (data for loadStrings)' : 'Текст (данные для loadStrings)' }));
        kindWrap.appendChild(lbC);
        kindWrap.appendChild(lbT);
        body.appendChild(kindWrap);
        body.appendChild(U.el('p', {
          text: en ? 'No extension → .' + ext + ' (code) or .txt (text) is added automatically.'
                  : 'Без расширения к имени добавится .' + ext + ' (код) или .txt (текст).',
          style: { color: 'var(--text-mute)', fontSize: '11.5px', margin: '8px 0 0 0' }
        }));
      }
      var errP = U.el('p', { style: 'color:var(--danger,#e35);font-size:12px;margin:8px 0 0 0;min-height:16px;' });
      body.appendChild(errP);
      var doIt = function () {
        var name = String(input.value || '').trim();
        var kind = 'code';
        if (!isRename && rbText && rbText.checked) kind = 'text';
        if (!isRename && name && name.indexOf('.') < 0) name += (kind === 'text' ? '.txt' : '.' + ext);
        var err = app.tabValidateName(name, kind, isRename ? renameName : null);
        if (err) { errP.textContent = err; return; }
        if (isRename) app.tabRename(renameName, name);
        else app.tabCreate(name, kind);
        IDE.ui.closeAllModals();
      };
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doIt(); } });
      IDE.ui.modal({
        title: (isRename ? '✏️ ' : '📄 ') + (en ? (isRename ? 'Rename file' : 'New file') : (isRename ? 'Переименовать файл' : 'Новый файл')),
        body: body,
        footer: [
          { label: en ? 'Cancel' : 'Отмена', close: true },
          { label: isRename ? (en ? 'Rename' : 'Переименовать') : (en ? 'Create' : 'Создать'), primary: true, close: false, onClick: doIt }
        ]
      });
      setTimeout(function () { try { input.focus(); input.select(); } catch (e) {} }, 30);
    },
    modal: function (opts) {
      var U = IDE.utils;
      var back = U.el('div', { class: 'modal-back' });
      var m = U.el('div', { class: 'modal' + (opts.wide ? ' modal-wide' : '') });
      var head = U.el('div', { class: 'modal-head' });
      head.appendChild(U.el('span', { text: opts.title || '' }));
      var x = U.el('button', { class: 'mini-btn', text: '✕', title: IDE.i18n.t('close') });
      x.setAttribute('aria-label', IDE.i18n.t('close'));   // тур 31, задание 10
      head.appendChild(U.el('span', { class: 'grow' }));
      head.appendChild(x);
      m.appendChild(head);
      var body = U.el('div', { class: 'modal-body' });
      if (typeof opts.body === 'string') body.innerHTML = opts.body;
      else if (opts.body) body.appendChild(opts.body);
      m.appendChild(body);
      if (opts.footer) {
        var foot = U.el('div', { class: 'modal-foot' });
        opts.footer.forEach(function (b) {
          var btn = U.el('button', { class: 'tb-btn' + (b.primary ? ' btn-primary' : '') + (b.danger ? ' btn-danger' : ''), text: b.label });
          btn.addEventListener('click', function () { b.onClick && b.onClick(); if (b.close !== false) back.remove(); });
          foot.appendChild(btn);
        });
        m.appendChild(foot);
      }
      back.appendChild(m);
      back.addEventListener('mousedown', function (e) { if (e.target === back) back.remove(); });
      x.addEventListener('click', function () { back.remove(); });
      U.qs('#modalRoot').appendChild(back);
      return back;
    },
    closeAllModals: function () { IDE.utils.qs('#modalRoot').innerHTML = ''; },

    /* ================= НАСТРОЙКИ ================= */
    openSettings: function () {
      var U = IDE.utils, self = this, s = IDE.app.settings;
      var body = U.el('div');
      function row(label, control) {
        var r = U.el('div', { class: 'set-row' });
        r.appendChild(U.el('label', { text: label }));
        r.appendChild(control);
        body.appendChild(r);
        return r;
      }
      var selTheme = U.el('select');
      selTheme.innerHTML = '<option value="dark">' + IDE.i18n.t('themeDark') + '</option><option value="light">' + IDE.i18n.t('themeLight') + '</option>';
      selTheme.value = s.theme;
      row(IDE.i18n.t('theme'), selTheme);
      var selLang = U.el('select');
      selLang.innerHTML = '<option value="ru">Русский</option><option value="en">English</option>';
      selLang.value = IDE.i18n.lang;
      row(IDE.i18n.t('uiLang'), selLang);
      var fs = U.el('input', { type: 'range', min: '11', max: '80', value: s.fontSize });   /* тур 39: максимум 80 */
      var fsLabel = U.el('span', { text: s.fontSize + 'px', style: { marginLeft: '8px', color: 'var(--text-dim)' } });
      fs.addEventListener('input', function () { fsLabel.textContent = fs.value + 'px'; });
      row(IDE.i18n.t('fontSize'), (function (w) { w.appendChild(fs); w.appendChild(fsLabel); return w; })(U.el('span')));
      var tab = U.el('select');
      tab.innerHTML = '<option>2</option><option>4</option><option>8</option>';
      tab.value = String(s.tabSize);
      row(IDE.i18n.t('tabSize'), tab);
      var inv = U.el('input', { type: 'checkbox' });
      inv.checked = !!s.invisibles;
      row(IDE.i18n.t('invisibles'), inv);
      var auto = U.el('input', { type: 'checkbox' });
      auto.checked = s.autosave !== false;
      row(IDE.i18n.t('autosave'), auto);
      var vp = U.el('input', { type: 'checkbox' });   // тур 28: значения переменных вкл/выкл
      vp.checked = s.varsPanel !== false;
      row(IDE.i18n.t('varsShow'), vp);
      this.modal({
        title: '⚙ ' + IDE.i18n.t('settingsTitle'),
        body: body,
        footer: [
          { label: IDE.i18n.t('close'), close: true },
          { label: 'OK', primary: true, close: false, onClick: function () {
            s.theme = selTheme.value; s.fontSize = +fs.value; s.tabSize = +tab.value;
            s.invisibles = inv.checked; s.autosave = auto.checked; s.varsPanel = vp.checked;
            IDE.app.applySettings(s);
            if (IDE.i18n.lang !== selLang.value) {
              IDE.i18n.setLang(selLang.value);
              self.applyI18n();
              self.setAwaitingUI(!!self.awaiting);
            }
            self.closeAllModals();
          } }
        ]
      });
    },

    /* ================= СПРАВКА ================= */
    openHelp: function () {
      var U = IDE.utils, self = this;
      var body = U.el('div');
      var tabs = U.el('div', { class: 'mtabs' });
      var pane = U.el('div');
      /* тур 30: вкладка «Самотестирование» убрана из справки;
         «О программе» — версия тура, авторство, ИИ-участие */
      /* тур 33 (задание 1): «Цвета» — отдельная вкладка справки;
         генератор открыт всегда (не сворачивается) */
      var TABS = ['apiRef', 'colorsTab', 'logicTab', 'limitations', 'shortcuts', 'aboutTab'];
      var cur = 'apiRef';
      function render() {
        pane.innerHTML = '';
        if (cur === 'apiRef') pane.appendChild(self.helpApi());
        else if (cur === 'colorsTab') pane.appendChild(self.helpColors());
        else if (cur === 'logicTab') pane.appendChild(self.helpLogic());
        else if (cur === 'limitations') pane.appendChild(self.helpLimits());
        else if (cur === 'shortcuts') pane.appendChild(self.helpShortcuts());
        else pane.appendChild(self.helpAbout());
      }
      TABS.forEach(function (tid) {
        var b = U.el('button', { class: 'mtab', text: IDE.i18n.t(tid) });
        if (tid === cur) b.className += ' active';
        b.addEventListener('click', function () {
          cur = tid;
          tabs.querySelectorAll('.mtab').forEach(function (x) { x.classList.remove('active'); });
          b.classList.add('active');
          render();
        });
        tabs.appendChild(b);
      });
      body.appendChild(tabs);
      body.appendChild(pane);
      render();
      this.modal({ title: '❓ ' + IDE.i18n.t('helpTitle'), body: body, wide: true,
        footer: [{ label: IDE.i18n.t('close'), close: true }] });
    },
    helpApi: function () {
      var U = IDE.utils, en = IDE.i18n.lang === 'en';
      var d = IDE.docs;
      /* тур 32 (задание 3): живые переменные и события — ВВЕРХУ,
         функции — по частоте использования в наших примерах (3D и утилиты — внизу) */
      var rows = (d.sortedApi ? d.sortedApi() : d.api).map(function (a) {
        return '<tr><td><code>' + a.name + a.sig + '</code></td><td>' + U.esc(en ? a.descEn : a.desc) + '</td></tr>';
      }).join('');
      var lv = d.liveVars.map(function (a) {
        return '<tr><td><code>' + U.esc(a.name) + '</code></td><td>' + U.esc(en ? a.descEn : a.desc) + '</td></tr>';
      }).join('');
      var ev = d.events.map(function (a) {
        return '<tr><td><code>' + U.esc(a.name) + '</code></td><td>' + U.esc(en ? a.descEn : a.desc) + '</td></tr>';
      }).join('');
      var div = U.el('div');
      div.innerHTML = '<p style="color:var(--text-dim)">' + U.esc(d.anim) + '</p>' +
        '<h4 style="margin:14px 0 6px;color:var(--accent)">Живые переменные</h4>' +
        '<table class="doc-table">' + lv + '</table>' +
        '<h4 style="margin:14px 0 6px;color:var(--accent)">События</h4>' +
        '<table class="doc-table">' + ev + '</table>';
      /* тур 33: «Цвета» переехали в отдельную вкладку справки (задание 1) */
      var h4f = U.el('h4', { text: en ? 'Functions (by usage in our examples)' : 'Функции (по частоте в наших примерах)' });
      h4f.style.cssText = 'margin:14px 0 6px;color:var(--accent)';
      div.appendChild(h4f);
      var tbl = U.el('table', { class: 'doc-table' });
      tbl.innerHTML = '<tr><th>' + (en ? 'Function' : 'Функция') + '</th><th>' + (en ? 'Description' : 'Описание') + '</th></tr>' + rows;
      div.appendChild(tbl);
      return div;
    },
    /** тур 33 (задание 1): вкладка «Цвета» — генератор любого цвета
        (открыт ВСЕГДА, выбор + копирование готового вызова),
        10 смешных «Pantone»-названий с hex-кодами и цвета по имени из ядра. */
    helpColors: function () {
      var U = IDE.utils, self = this, en = IDE.i18n.lang === 'en';
      var c = IDE.docs.colors || { pantone: [] };
      var wrap = U.el('div');
      function h4(t) {
        var h = U.el('h4', { text: t });
        h.style.cssText = 'margin:14px 0 6px;color:var(--accent)';
        wrap.appendChild(h);
      }
      /* ── конвертация цветов ── */
      function hexToRgb(h) {
        return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
      }
      function rgbToHex(r, g, b) {
        var f = function (v) { v = Math.max(0, Math.min(255, Math.round(v))); var h2 = v.toString(16); return h2.length < 2 ? '0' + h2 : h2; };
        return '#' + f(r) + f(g) + f(b);
      }
      function rgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b), h2 = 0, s2 = 0, l2 = (mx + mn) / 2;
        if (mx !== mn) {
          var dd = mx - mn;
          s2 = l2 > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
          if (mx === r) h2 = ((g - b) / dd + (g < b ? 6 : 0)) / 6;
          else if (mx === g) h2 = ((b - r) / dd + 2) / 6;
          else h2 = ((r - g) / dd + 4) / 6;
        }
        return [Math.round(h2 * 360), Math.round(s2 * 100), Math.round(l2 * 100)];
      }
      function rgbToHsv(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d2 = mx - mn;
        var h2 = 0;
        if (d2 !== 0) {
          if (mx === r) h2 = ((g - b) / d2 + (g < b ? 6 : 0)) / 6;
          else if (mx === g) h2 = ((b - r) / d2 + 2) / 6;
          else h2 = ((r - g) / d2 + 4) / 6;
        }
        return [Math.round(h2 * 360), Math.round((mx ? d2 / mx : 0) * 100), Math.round(mx * 100)];
      }
      function hsvToRgb(h2, s2, v2) {
        h2 = ((h2 % 360) + 360) % 360; s2 = Math.max(0, Math.min(100, s2)) / 100; v2 = Math.max(0, Math.min(100, v2)) / 100;
        var c = v2 * s2, x = c * (1 - Math.abs((h2 / 60) % 2 - 1)), m = v2 - c;
        var r = 0, g2 = 0, b2 = 0;
        if (h2 < 60) { r = c; g2 = x; }
        else if (h2 < 120) { r = x; g2 = c; }
        else if (h2 < 180) { g2 = c; b2 = x; }
        else if (h2 < 240) { g2 = x; b2 = c; }
        else if (h2 < 300) { r = x; b2 = c; }
        else { r = c; b2 = x; }
        return [Math.round((r + m) * 255), Math.round((g2 + m) * 255), Math.round((b2 + m) * 255)];
      }
      function copyBtn(getText) {
        var b = U.el('button', { class: 'tb-btn', text: '📋 ' + (en ? 'Copy' : 'Копировать') });
        b.style.cssText = 'padding:3px 10px;font-size:12px;cursor:pointer;margin:2px 4px 2px 0';
        b.addEventListener('click', function () {
          U.copyText(getText()).then(function (ok) {
            b.textContent = ok ? '✓ ' + (en ? 'Copied' : 'Скопировано') : '⚠ ' + (en ? 'Select and copy manually' : 'Выделите и скопируйте вручную');
            setTimeout(function () { b.textContent = '📋 ' + (en ? 'Copy' : 'Копировать'); }, 1400);
          });
        });
        return b;
      }
      /* ── тур 35 (задание 2): выбор цвета СРАЗУ на вкладке — собственный пикер
         (SV-площадка + полоса тона + HEX/R/G/B), без системного выпадающего окна ── */
      h4(en ? 'Color generator: pick any color' : (c.generatorTitle || 'Генератор цвета'));
      var SVW = 236, SVH = 148, HUEH = 16;
      var cur = { h: 32, s: 100, v: 53 };   /* #ff8800 */
      var svCv = U.el('canvas'); svCv.width = SVW; svCv.height = SVH;
      svCv.style.cssText = 'width:100%;max-width:320px;height:148px;border:1px solid var(--border);border-radius:8px;cursor:crosshair;touch-action:none;display:block';
      svCv.setAttribute('aria-label', en ? 'Saturation and brightness area' : 'Площадь насыщенности и яркости');
      var hueCv = U.el('canvas'); hueCv.width = SVW; hueCv.height = HUEH;
      hueCv.style.cssText = 'width:100%;max-width:320px;height:16px;border:1px solid var(--border);border-radius:6px;cursor:crosshair;touch-action:none;display:block;margin-top:8px';
      hueCv.setAttribute('aria-label', en ? 'Hue strip' : 'Полоса тона');
      var swatch = U.el('div');
      swatch.style.cssText = 'width:56px;height:56px;border-radius:8px;border:1px solid var(--border)';
      var hexIn = U.el('input', { type: 'text', value: '#ff8800' });
      hexIn.style.cssText = 'width:84px;padding:3px 6px;font:13px Consolas,monospace;background:var(--code-bg);color:var(--text);border:1px solid var(--border);border-radius:6px';
      hexIn.setAttribute('aria-label', 'HEX');
      function numIn(val, label) {
        var i = U.el('input', { type: 'number', value: val, min: '0', max: '255' });
        i.style.cssText = 'width:58px;padding:3px 4px;font:13px Consolas,monospace;background:var(--code-bg);color:var(--text);border:1px solid var(--border);border-radius:6px';
        i.setAttribute('aria-label', label);
        return i;
      }
      var rIn = numIn(255, 'R'), gIn = numIn(136, 'G'), bIn = numIn(0, 'B');
      var codes = U.el('div');
      codes.style.cssText = 'margin:10px 0 2px';
      function upd() {
        var rgb = hsvToRgb(cur.h, cur.s, cur.v);
        var hx = rgbToHex(rgb[0], rgb[1], rgb[2]);
        var hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]);
        swatch.style.background = hx;
        if (document.activeElement !== hexIn) hexIn.value = hx;
        if (document.activeElement !== rIn) rIn.value = rgb[0];
        if (document.activeElement !== gIn) gIn.value = rgb[1];
        if (document.activeElement !== bIn) bIn.value = rgb[2];
        drawSV(); drawHue(); drawCursor();
        codes.innerHTML = '';
        [['fill(' + rgb.join(', ') + ')', '— ' + (en ? 'fill with RGB numbers' : 'заливка тремя числами')],
         ['rgb(' + rgb.join(', ') + ')', '— ' + (en ? 'color as a value' : 'цвет-значение')],
         ['hsl(' + hsl.join(', ') + ')', '— HSL'],
         ['fill("' + hx + '")', '— ' + (en ? 'by hex code' : 'по hex-коду')]].forEach(function (pair) {
          var line = U.el('div');
          line.style.cssText = 'margin:3px 0';
          var code = U.el('code', { text: pair[0] });
          code.style.cssText = 'font-size:13px;cursor:pointer';
          code.title = en ? 'Click to copy' : 'Клик — копировать';
          var note = U.el('span', { text: '  ' + pair[1] });
          note.style.cssText = 'color:var(--text-dim);font-size:11.5px';
          line.appendChild(copyBtn(function () { return pair[0]; }));
          line.appendChild(code);
          line.appendChild(note);
          codes.appendChild(line);
        });
      }
      function drawSV() {
        var cx = svCv.getContext('2d');
        if (!cx) return;
        cx.fillStyle = 'hsl(' + cur.h + ', 100%, 50%)';
        cx.fillRect(0, 0, SVW, SVH);
        var gr1 = cx.createLinearGradient(0, 0, SVW, 0);
        gr1.addColorStop(0, 'rgba(255,255,255,1)'); gr1.addColorStop(1, 'rgba(255,255,255,0)');
        cx.fillStyle = gr1; cx.fillRect(0, 0, SVW, SVH);
        var gr2 = cx.createLinearGradient(0, 0, 0, SVH);
        gr2.addColorStop(0, 'rgba(0,0,0,0)'); gr2.addColorStop(1, 'rgba(0,0,0,1)');
        cx.fillStyle = gr2; cx.fillRect(0, 0, SVW, SVH);
      }
      function drawHue() {
        var cx = hueCv.getContext('2d');
        if (!cx) return;
        var gr = cx.createLinearGradient(0, 0, SVW, 0);
        for (var i = 0; i <= 6; i++) gr.addColorStop(i / 6, 'hsl(' + (i * 60) + ', 100%, 50%)');
        cx.fillStyle = gr; cx.fillRect(0, 0, SVW, HUEH);
        /* курсор тона */
        var x = Math.round(cur.h / 360 * (SVW - 1));
        cx.strokeStyle = '#fff'; cx.lineWidth = 3;
        cx.strokeRect(x - 2, 1.5, 4, HUEH - 3);
        cx.strokeStyle = '#000'; cx.lineWidth = 1;
        cx.strokeRect(x - 2, 1.5, 4, HUEH - 3);
      }
      function drawCursor() {
        var cx = svCv.getContext('2d');
        if (!cx) return;
        var x = Math.round(cur.s / 100 * (SVW - 1)), y = Math.round((1 - cur.v / 100) * (SVH - 1));
        cx.beginPath();
        cx.arc(x, y, 6, 0, Math.PI * 2);
        cx.strokeStyle = '#fff'; cx.lineWidth = 2.5; cx.stroke();
        cx.strokeStyle = 'rgba(0,0,0,.7)'; cx.lineWidth = 1; cx.stroke();
      }
      function bindPick(cv, onXY) {
        var drag = false;
        function at(e) {
          var r = cv.getBoundingClientRect();
          var px = (e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX) - r.left;
          var py = (e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY) - r.top;
          onXY(Math.max(0, Math.min(1, px / r.width)), Math.max(0, Math.min(1, py / r.height)));
        }
        cv.addEventListener('mousedown', function (e) { drag = true; at(e); e.preventDefault(); });
        cv.addEventListener('touchstart', function (e) { drag = true; at(e); e.preventDefault(); });
        g.addEventListener('mouseup', function () { drag = false; });
        g.addEventListener('touchend', function () { drag = false; });
        cv.addEventListener('mousemove', function (e) { if (drag) at(e); });
        cv.addEventListener('touchmove', function (e) { if (drag) { at(e); e.preventDefault(); } });
      }
      bindPick(svCv, function (fx, fy) {
        cur.s = Math.round(fx * 100);
        cur.v = Math.round((1 - fy) * 100);
        upd();
      });
      bindPick(hueCv, function (fx) {
        cur.h = Math.round(fx * 359);
        upd();
      });
      hexIn.addEventListener('input', function () {
        var v = hexIn.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(v)) { var r2 = hexToRgb(v.toLowerCase()); var hv = rgbToHsv(r2[0], r2[1], r2[2]); cur = { h: hv[0], s: hv[1], v: hv[2] }; upd(); }
      });
      function rgbInputs() {
        var r = Math.max(0, Math.min(255, parseInt(rIn.value, 10) || 0));
        var g2 = Math.max(0, Math.min(255, parseInt(gIn.value, 10) || 0));
        var b2 = Math.max(0, Math.min(255, parseInt(bIn.value, 10) || 0));
        var hv = rgbToHsv(r, g2, b2);
        cur = { h: hv[0], s: hv[1], v: hv[2] };
        upd();
      }
      [rIn, gIn, bIn].forEach(function (i2) { i2.addEventListener('input', rgbInputs); });
      function setFromHex(hx) {
        if (!/^#[0-9a-fA-F]{6}$/.test(hx)) return;
        var r2 = hexToRgb(hx), hv = rgbToHsv(r2[0], r2[1], r2[2]);
        cur = { h: hv[0], s: hv[1], v: hv[2] };
        upd();
      }
      var pickLay = U.el('div');
      pickLay.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start';
      var pickLeft = U.el('div');
      pickLeft.style.cssText = 'flex:0 0 320px;max-width:100%';
      pickLeft.appendChild(svCv);
      pickLeft.appendChild(hueCv);
      var pickRight = U.el('div');
      pickRight.style.cssText = 'display:flex;flex-direction:column;gap:8px';
      pickRight.appendChild(swatch);
      var inRow = U.el('div');
      inRow.style.cssText = 'display:flex;gap:5px;align-items:center;flex-wrap:wrap';
      inRow.appendChild(U.el('span', { text: 'HEX', style: { fontSize: '11px', color: 'var(--text-dim)' } }));
      inRow.appendChild(hexIn);
      inRow.appendChild(rIn); inRow.appendChild(gIn); inRow.appendChild(bIn);
      pickRight.appendChild(inRow);
      pickLay.appendChild(pickLeft);
      pickLay.appendChild(pickRight);
      wrap.appendChild(pickLay);
      wrap.appendChild(codes);
      var note = U.el('p', { text: c.intro || '' });
      note.style.cssText = 'color:var(--text-dim);font-size:12.5px;margin:8px 0';
      wrap.appendChild(note);
      /* ── «Pantone»: 10 смешных названий (клик — в генератор, 📋 — копировать) ── */
      h4(en ? 'Our «Pantone»: 10 funny names' : (c.pantoneTitle || ''));
      var pt = U.el('div');
      pt.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin:4px 0';
      (c.pantone || []).forEach(function (p2) {
        var chip = U.el('button', { class: 'tb-btn' });
        chip.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 8px;min-width:112px;cursor:pointer';
        var sw = U.el('div');
        sw.style.cssText = 'width:64px;height:26px;border-radius:6px;background:' + p2.hex + ';border:1px solid var(--border)';
        var nm = U.el('span', { text: p2.name });
        nm.style.cssText = 'font-size:11.5px';
        var hx = U.el('code', { text: p2.hex });
        hx.style.cssText = 'font-size:10.5px;color:var(--text-dim)';
        chip.appendChild(sw); chip.appendChild(nm); chip.appendChild(hx);
        chip.title = 'fill("' + p2.hex + '")';
        chip.addEventListener('click', function () { setFromHex(p2.hex); });
        pt.appendChild(chip);
      });
      wrap.appendChild(pt);
      var ptCopy = copyBtn(function () {
        return (c.pantone || []).map(function (p3) { return p3.name + ' = ' + p3.hex; }).join('\n');
      });
      ptCopy.textContent = '📋 ' + (en ? 'Copy all 10 with hex codes' : 'Копировать все 10 с hex-кодами');
      wrap.appendChild(ptCopy);
      /* ── цвета по имени — 1000+ русских (colorscheme.ru) и английские;
         поиск + клик — в генератор (тур 35) ── */
      h4(en ? 'Colors by name' : (c.namedTitle || ''));
      var named = (IDE.gfx && IDE.gfx.NAMED_COLORS) || {};
      var search = U.el('input', { type: 'text', placeholder: en ? 'Search a color…' : 'Найти цвет…' });
      search.style.cssText = 'width:100%;padding:5px 9px;font-size:13px;background:var(--code-bg);color:var(--text);border:1px solid var(--border);border-radius:6px;margin:2px 0 8px';
      search.setAttribute('aria-label', en ? 'Search color by name' : 'Поиск цвета по имени');
      var nv = U.el('div');
      nv.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:4px 0;max-height:300px;overflow:auto';
      function prettyName(k) { return k.charAt(0).toUpperCase() + k.slice(1); }
      function renderNames(filter) {
        nv.innerHTML = '';
        var f = (filter || '').trim().toLowerCase();
        var keys = Object.keys(named).filter(function (k) { return !f || k.indexOf(f) >= 0; });
        keys.slice(0, 400).forEach(function (n) {
          var chip = U.el('button', { class: 'tb-btn', text: prettyName(n) });
          chip.style.cssText = 'padding:3px 8px;font-size:11.5px;cursor:pointer;border-left:6px solid ' + named[n];
          chip.title = 'fill("' + n + '") → ' + named[n];
          chip.addEventListener('click', function () {
            if (/^#[0-9a-f]{6}/i.test(named[n])) setFromHex(named[n].slice(0, 7));
          });
          nv.appendChild(chip);
        });
        if (keys.length > 400) {
          var more = U.el('div', { text: (en ? '…and ' : '…и ещё ') + (keys.length - 400) + (en ? ' more — refine the search' : ' — уточните поиск') });
          more.style.cssText = 'color:var(--text-dim);font-size:11.5px;padding:4px';
          nv.appendChild(more);
        }
        if (!keys.length) {
          var none = U.el('div', { text: en ? 'Nothing found' : 'Ничего не найдено' });
          none.style.cssText = 'color:var(--text-mute);font-size:12px';
          nv.appendChild(none);
        }
      }
      search.addEventListener('input', function () { renderNames(search.value); });
      wrap.appendChild(search);
      wrap.appendChild(nv);
      var nn = U.el('p', { text: c.namedNote || '' });
      nn.style.cssText = 'color:var(--text-dim);font-size:12.5px;margin:6px 0';
      wrap.appendChild(nn);
      upd();   // начальное состояние генератора
      renderNames('');
      return wrap;
    },
    /* тур 67: вкладка «Логические выражения» — теория метода Монте-Карло,
       четыре примера описания областей и генератор вариантов задания
       (готовая картинка 2×2 + перегенерация + скачивание PNG; БЕЗ ответов:
       выражение ученик составляет сам). Данные — IDE.docs.mc (16-docs-examples.js). */
    helpLogic: function () {
      var U = IDE.utils, self = this, en = IDE.i18n.lang === 'en';
      var mc = IDE.docs.mc;
      var wrap = U.el('div');
      function h4(t) {
        var h = U.el('h4', { text: t });
        h.style.cssText = 'margin:14px 0 6px;color:var(--accent)';
        wrap.appendChild(h);
      }
      function p(t) {
        var e = U.el('p', { text: t });
        e.style.cssText = 'margin:6px 0;font-size:13.5px;line-height:1.5';
        wrap.appendChild(e);
        return e;
      }

      /* ── 1. Теория ── */
      h4(en ? 'Monte Carlo method: painting areas with a logical expression'
            : 'Метод Монте-Карло: закрашивание областей логическим выражением');
      p(en ? 'The field has two circles (r = 150 and R = 300) and two squares (300×300 and 600×600) with a common centre: they make 5 ring zones (1 — innermost, 5 — outermost). Two axes and two diagonals cut every zone into 8 sectors — 40 areas in total.'
           : 'Поле: две окружности (r = 150 и R = 300) и два квадрата (300×300 и 600×600) с общим центром — они образуют 5 кольцевых зон (1 — самая внутренняя, 5 — внешняя). Две оси и две диагонали режут каждую зону на 8 секторов — всего 40 областей.');
      p(en ? 'Every frame the program generates thousands of random points: x = random(-R, R), y = random(-R, R). For each point it computes a compound logical expression b; when b is true, the point is painted red. Thousands of points blend into solid red areas — this is how the expression "draws" everything it describes.'
           : 'Каждый кадр программа генерирует тысячи случайных точек: x = random(-R, R), y = random(-R, R). Для каждой точки вычисляется сложное логическое выражение b; если оно истинно — точка закрашивается красным. Тысячи точек сливаются в сплошные красные области: так выражение «рисует» всё, что описывает.');
      p(en ? 'Write every simple condition in brackets and join them with and / or / not:'
           : 'Каждое простое условие записывай в скобках и соединяй словами and / or / not:');
      var condRows = mc.CONDS.map(function (c) {
        return '<tr><td><code>' + U.esc(c[0]) + '</code></td><td>' + U.esc(en ? c[2] : c[1]) + '</td></tr>';
      }).join('');
      var condTbl = U.el('table', { class: 'doc-table' });
      condTbl.innerHTML = '<tr><th>' + (en ? 'Condition' : 'Условие') + '</th><th>' + (en ? 'Meaning' : 'Что означает') + '</th></tr>' + condRows;
      wrap.appendChild(condTbl);
      p(en ? 'In different languages the connectives are spelled differently: python/pascal — and, or, not; javascript/c/java — &&, ||, !; КуМир — и, или, не.'
           : 'В разных языках связки пишутся по-разному: python/pascal — and, or, not; javascript/c/java — &&, ||, !; КуМир — и, или, не.');

      /* ── 2. Примеры описания областей ── */
      h4(en ? 'Examples: describing four areas' : 'Примеры: описываем четыре области');
      p(en ? 'Each picture shows where random points land for the given expression (the shaded area is where it is true):'
           : 'На каждой картинке видно, куда попадают случайные точки при данном выражении (подсвеченная область — там, где оно истинно):');
      var grid = U.el('div');
      grid.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;margin:8px 0';
      mc.EXAMPLES.forEach(function (ex, i) {
        var card = U.el('div');
        card.style.cssText = 'flex:0 0 calc(50% - 6px);min-width:250px';
        var cv = U.el('canvas', { width: 700, height: 700 });
        cv.style.cssText = 'width:100%;height:auto;background:#fff;border:1px solid rgba(128,140,160,.45);border-radius:6px;display:block';
        self.mcDrawExample(cv, i);
        var cap = U.el('div', { text: (i + 1) + '. ' + (en ? ex.titleEn : ex.title) + ' — ' + (en ? ex.hintEn : ex.hint) });
        cap.style.cssText = 'font-weight:600;font-size:13px;margin:7px 0 3px;line-height:1.35';
        var code = U.el('code', { text: 'b = ' + ex.expr });
        code.style.cssText = 'display:block;font:11.5px/1.5 Consolas,Menlo,monospace;white-space:pre-wrap;word-break:break-word;background:rgba(128,140,160,.14);padding:6px 8px;border-radius:6px';
        card.appendChild(cv); card.appendChild(cap); card.appendChild(code);
        grid.appendChild(card);
      });
      wrap.appendChild(grid);

      /* ── 3. Генератор вариантов задания ── */
      h4(en ? 'Task generator: four variants' : 'Генератор заданий: четыре варианта');
      p(en ? 'Variants: 1 — easy (10 areas, there is a triple and a pair of neighbours), 2 — medium: pairs (12 areas), 3 — medium: random (10 areas), 4 — hard (20 areas). Describe the red areas with one expression. Zones are numbered 1–5 from the centre, sectors 1–8 from the right horizontal, counterclockwise. Download the picture and print it — or regenerate for a new set.'
           : 'Варианты: 1 — простое (10 областей, есть тройка и пара соседних), 2 — среднее: пары (12 областей), 3 — среднее: случайные (10 областей), 4 — сложное (20 областей). Опиши красные области одним выражением. Зоны пронумерованы 1–5 от центра, секторы 1–8 — от правой горизонтали против часовой стрелки. Картинку можно скачать и распечатать — или перегенерировать.');
      var cvG = U.el('canvas', { width: 1442, height: 1622 });
      cvG.style.cssText = 'width:100%;height:auto;background:#fff;border:1px solid rgba(128,140,160,.45);border-radius:8px;display:block';
      var bar = U.el('div');
      bar.style.cssText = 'display:flex;gap:8px;margin:10px 0 6px;flex-wrap:wrap';
      var bNew = U.el('button', { class: 'tb-btn', text: IDE.i18n.t('mcNew') });
      var bPng = U.el('button', { class: 'tb-btn', text: IDE.i18n.t('mcPng') });
      bNew.onclick = function () {
        var s = (Math.random() * 2147483647) | 0;
        if (!s) s = 1;
        self.mcDrawVariants(cvG, mc.generate(s), s);
      };
      bPng.onclick = function () {
        if (typeof cvG.toDataURL !== 'function') return;   /* jsdom без canvas */
        var a = document.createElement('a');
        a.download = 'Монте-Карло_варианты.png';
        a.href = cvG.toDataURL('image/png');
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
      };
      bar.appendChild(bNew); bar.appendChild(bPng);
      wrap.appendChild(bar);
      wrap.appendChild(cvG);
      var seed0 = (Math.random() * 2147483647) | 0;
      if (!seed0) seed0 = 2026;
      this.mcDrawVariants(cvG, mc.generate(seed0), seed0);
      p(en ? 'Ready-to-run programs for every language are in the Examples panel, category "math": "Compound logical expressions (Monte Carlo method)".'
           : 'Готовые программы для каждого языка — в панели «Примеры», категория «математика»: «Составные логические выражения (метод Монте-Карло)».');
      return wrap;
    },

    /* разметка поля в координатах 700×700 — вызывается ПОД трансформом
       (ctx уже спроецирован масштабом s); labels — подписи зон/секторов */
    mcFieldLines: function (ctx, s, labels) {
      var lw = 1.6 / s;
      ctx.strokeStyle = '#20242c';
      ctx.lineWidth = lw;
      ctx.strokeRect(50, 50, 600, 600);                                   /* большой квадрат   */
      ctx.beginPath(); ctx.arc(350, 350, 300, 0, Math.PI * 2); ctx.stroke();  /* большая окружность */
      ctx.strokeRect(200, 200, 300, 300);                                 /* малый квадрат     */
      ctx.beginPath(); ctx.arc(350, 350, 150, 0, Math.PI * 2); ctx.stroke();  /* малая окружность   */
      var L = [[350, 0, 350, 700], [0, 350, 700, 350], [0, 0, 700, 700], [700, 0, 0, 700]], i;
      for (i = 0; i < L.length; i++) {
        ctx.beginPath(); ctx.moveTo(L[i][0], L[i][1]); ctx.lineTo(L[i][2], L[i][3]); ctx.stroke();
      }
      if (!labels) return;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      function label(x, y, t, col) {
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.strokeText(t, x, y);
        ctx.fillStyle = col; ctx.fillText(t, x, y);
      }
      var a40 = 40 * Math.PI / 180, zr = [[75, '1'], [173, '2'], [248, '3'], [345, '4'], [420, '5']], k, a;
      for (k = 0; k < zr.length; k++)
        label(350 + zr[k][0] * Math.cos(a40), 350 - zr[k][0] * Math.sin(a40), zr[k][1], '#2a6b2a');
      for (k = 0; k < 8; k++) {
        a = (22.5 + 45 * k) * Math.PI / 180;
        label(350 + 333 * Math.cos(a), 350 - 333 * Math.sin(a), String(k + 1), '#7a2a6b');
      }
    },

    /* мини-картинка примера теории: лёгкая заливка области (куда попадает
       выражение) + случайные точки Монте-Карло (фиксированное зерно) */
    mcDrawExample: function (cv, i) {
      var mc = IDE.docs.mc, ex = mc.EXAMPLES[i];
      var ctx = cv.getContext && cv.getContext('2d');
      if (!ctx) return;                       /* jsdom: контекста нет — пропускаем */
      var S = cv.width, s = S / 700;
      ctx.clearRect(0, 0, S, S);
      ctx.fillStyle = '#ffffff';                 /* белый фон — PNG для печати */
      ctx.fillRect(0, 0, S, S);
      ctx.save();
      ctx.scale(s, s);
      ctx.fillStyle = 'rgba(235, 110, 100, 0.30)';
      var px, py, x, y;
      for (py = 0; py < 700; py += 4)
        for (px = 0; px < 700; px += 4) {
          x = px + 2 - 350; y = 350 - (py + 2);
          if (ex.pred(x, y)) ctx.fillRect(px, py, 4, 4);
        }
      var rng = mc.rng32(1000 + i * 77), t;
      ctx.fillStyle = 'rgba(216, 42, 26, 0.85)';
      for (t = 0; t < 4200; t++) {
        x = (rng() * 2 - 1) * 300; y = (rng() * 2 - 1) * 300;
        if (ex.pred(x, y)) ctx.fillRect(350 + x - 1, 350 - y - 1, 2, 2);
      }
      this.mcFieldLines(ctx, s, false);
      ctx.restore();
    },

    /* картинка-задание 2×2: заголовок варианта + поле с красными областями;
       data-seed — для автотеста (jsdom рисовать не умеет, а атрибут ставится) */
    mcDrawVariants: function (cv, vs, seed) {
      var mc = IDE.docs.mc;
      cv.setAttribute('data-seed', String(seed));
      var ctx = cv.getContext && cv.getContext('2d');
      if (!ctx) return;
      var CW = 700, CH = 790, M = 14, G = 14;
      cv.width = M * 2 + CW * 2 + G;
      cv.height = M * 2 + CH * 2 + G;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = '#ffffff';                 /* белый фон — PNG для печати */
      ctx.fillRect(0, 0, cv.width, cv.height);
      var en = IDE.i18n.lang === 'en';
      for (var i = 0; i < vs.length; i++) {
        var cx = M + (i % 2) * (CW + G), cy = M + Math.floor(i / 2) * (CH + G);
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.font = 'bold 27px system-ui, sans-serif';
        ctx.fillStyle = '#20242c';
        ctx.fillText((en ? 'Variant ' : 'Вариант ') + (i + 1) + ' · ' + (en ? vs[i].titleEn : vs[i].title), cx + CW / 2, cy + 34);
        ctx.font = '17px system-ui, sans-serif';
        ctx.fillStyle = '#5a6a80';
        ctx.fillText(en ? vs[i].subEn : vs[i].sub, cx + CW / 2, cy + 62);
        ctx.save();
        ctx.translate(cx, cy + 75);
        /* заливка выбранных областей: проверка точек сеткой 2×2 — сам метод */
        ctx.fillStyle = 'rgba(235, 110, 100, 0.55)';
        for (var py = 0; py < 700; py += 2)
          for (var px = 0; px < 700; px += 2) {
            var x = px + 1 - 350, y = 350 - (py + 1);
            if (vs[i].sel[mc.idxOf(mc.zoneOf(x, y), mc.sectorOf(x, y))]) ctx.fillRect(px, py, 2, 2);
          }
        this.mcFieldLines(ctx, 1, true);
        ctx.restore();
      }
    },

    helpLimits: function () {
      var U = IDE.utils;
      var div = U.el('div', { class: 'help-langs' });
      var html = '';
      ['python', 'javascript', 'pascal', 'c', 'kumir', 'java', 'onesc'].forEach(function (id) {
        var L = IDE.langs[id];
        html += '<h4>' + (L ? L.label : '?') + '</h4><ul class="help-lims">';
        var lims = L ? L.limitations : ['Ограничения для языка не заданы'];
        lims.forEach(function (l) { html += '<li>' + U.esc(l) + '</li>'; });
        html += '</ul>';
      });
      if (IDE.docs.storage) {
        html += '<h4>Хранение программ</h4><ul class="help-lims">';
        IDE.docs.storage.forEach(function (l) { html += '<li>' + U.esc(l) + '</li>'; });
        html += '</ul>';
      }
      div.innerHTML = html;
      return div;
    },
    helpShortcuts: function () {
      var U = IDE.utils;
      var rows = IDE.docs.shortcuts.map(function (s2) {
        return '<tr><td><code>' + U.esc(s2[0]) + '</code></td><td>' + U.esc(s2[1]) + '</td></tr>';
      }).join('');
      var div = U.el('div');
      div.innerHTML = '<table class="doc-table"><tr><th>Клавиши</th><th>Действие</th></tr>' + rows + '</table>';
      return div;
    },
    /* тур 30: «О программе» — версия тура разработки, авторство и участие ИИ */
    helpAbout: function () {
      var U = IDE.utils;
      var en = IDE.i18n.lang === 'en';
      var div = U.el('div');
      var P = 'color:var(--text-dim);line-height:1.6;margin:8px 0';
      var H = 'margin:16px 0 4px;color:var(--accent)';
      div.innerHTML =
        '<p style="' + P + '">' + U.esc(IDE.i18n.t('about')) + '</p>' +
        '<h4 style="' + H + '">' + (en ? 'Version' : 'Версия') + '</h4>' +
        '<p style="' + P + '">' + IDE.VERSION + ' — ' + (en ? 'development tour ' : 'тур разработки ') + IDE.TOUR +
          ' (' + (en ? 'tour-by-tour log: README.md' : 'журнал разработки по турам: README.md') + ')</p>' +
        '<h4 style="' + H + '">' + (en ? 'Author' : 'Автор') + '</h4>' +
        '<p style="' + P + '">' + U.esc('Емельянцев А.А. — Томский физико-технический лицей') + '<br>' +
          '<a href="mailto:tftl308@yandex.ru" style="color:var(--accent)">tftl308@yandex.ru</a></p>' +
        '<h4 style="' + H + '">' + (en ? 'Code generation' : 'Генерация кода') + '</h4>' +
        '<p style="' + P + '">' + (en
          ? 'The code of this IDE is generated by the AI agent <b>Arena.ai (Agent Mode)</b> from the author\u2019s task specifications, tours 1\u2013' + IDE.TOUR + '.'
          : 'Код среды сгенерирован ИИ-агентом <b>Arena.ai (Agent Mode)</b> по постановкам задач автора, туры 1\u2013' + IDE.TOUR + '.') + '</p>' +
        '<h4 style="' + H + '">' + (en ? 'Privacy' : 'Конфиденциальность') + '</h4>' +
        '<p style="' + P + '">' + (en
          ? 'Programs are stored only in this browser tab\u2019s sessionStorage — no server ever receives your code.'
          : 'Программы хранятся только в sessionStorage вкладки браузера — код не отправляется ни на какой сервер.') + '</p>';
      /* тур 68: скачать портативную версию одной кнопкой.
         На http(s): <a download> сохраняет ту же страницу как файл
         (same-origin — браузер скачивает, не переходит). На file() —
         пояснение: это уже и есть портативная версия. */
      var h4dl = U.el('h4', { text: en ? 'Portable version' : 'Портативная версия' });
      h4dl.style.cssText = H;
      var dlWrap = U.el('div');
      dlWrap.style.cssText = 'margin:6px 0';
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        var base = location.href.replace(/[^\/]*$/, '');
        var aDl = U.el('a', { text: '\u2B07 ' + (en ? 'Download the portable app (single file)' : 'Скачать портативную версию (один файл)') });
        aDl.href = location.href;
        aDl.setAttribute('download', 'МультиКод.html');
        aDl.style.cssText = 'display:inline-block;padding:8px 14px;border:1px solid var(--accent);border-radius:8px;color:var(--accent);text-decoration:none;font-weight:600;cursor:pointer';
        var aZip = U.el('a', { text: 'ZIP' });
        aZip.href = base + 'multicode-portable.zip';
        aZip.setAttribute('download', 'multicode-portable.zip');
        aZip.style.cssText = 'display:inline-block;margin-left:8px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;color:var(--text-dim);text-decoration:none;cursor:pointer';
        var dlNote = U.el('div', { text: en
          ? 'One HTML file (~1.3 MB): save it and it works offline on any computer — this very page is that file.'
          : 'Один HTML-файл (~1.3 МБ): сохраните его — работает офлайн на любом компьютере. Эта страница и есть тот самый файл.' });
        dlNote.style.cssText = 'color:var(--text-dim);font-size:12.5px;margin-top:5px;line-height:1.5';
        dlWrap.appendChild(aDl); dlWrap.appendChild(aZip); dlWrap.appendChild(dlNote);
      } else {
        var locNote = U.el('div', { text: en
          ? 'You are already running the portable version — this is a single HTML file on your disk: copy it to a USB stick or send it by email.'
          : 'Вы уже работаете в портативной версии — это один HTML-файл у вас на диске: можно скопировать на флешку или переслать.' });
        locNote.style.cssText = 'color:var(--text-dim);font-size:12.5px;line-height:1.5';
        dlWrap.appendChild(locNote);
      }
      var h4first = div.querySelectorAll('h4')[0];
      div.insertBefore(h4dl, h4first);
      div.insertBefore(dlWrap, h4dl);
      return div;
    },

    /* ================= ДИАЛОГ СОХРАНЕНИЯ ================= */
    openSaveDialog: function () {
      var U = IDE.utils;
      var body = U.el('div');
      var inp = U.el('input', { type: 'text', value: IDE.app.state.projectName || 'program', style: { width: '100%', padding: '8px', fontSize: '14px' } });
      body.appendChild(U.el('p', { text: IDE.i18n.t('projectName'), style: { color: 'var(--text-dim)', margin: '0 0 6px' } }));
      body.appendChild(inp);
      setTimeout(function () { inp.focus(); inp.select(); }, 50);
      this.modal({
        title: '💾 ' + IDE.i18n.t('saveAs'),
        body: body,
        footer: [
          { label: IDE.i18n.t('close'), close: true },
          { label: IDE.i18n.t('save'), primary: true, close: false, onClick: function () {
            var name = IDE.store.saveProject(inp.value.trim() || 'program', IDE.app.state);
            IDE.app.state.projectName = name;
            IDE.app.saveCurrent();
            IDE.app.markSaved();   // тур 31, задание 1: «Сохранить» очищает черновик
            // тур 25: «Сохранить» создаёт и ФАЙЛ с расширением языка —
            // помимо локальной копии в хранилище вкладки
            IDE.app.exportSource();
            IDE.ui.toast('💾 ' + name + ' — ' + IDE.i18n.t('stStored'), 'ok');
            IDE.ui.closeAllModals();
          } }
        ]
      });
    },

    /* ================= ДИАЛОГ ЗАГРУЗКИ (проекты/примеры/файл/история) ================= */
    openLoadDialog: function () {
      var U = IDE.utils, self = this;
      var body = U.el('div');
      var tabs = U.el('div', { class: 'mtabs' });
      var pane = U.el('div');
      var cur = 'examples';
      function markTab() {
        tabs.querySelectorAll('.mtab').forEach(function (x, i) { x.classList.toggle('active', x.getAttribute('data-t') === cur); });
      }
      [['projects', IDE.i18n.t('projects')], ['examples', IDE.i18n.t('examples')], ['file', IDE.i18n.t('file')], ['files', '📁 ' + IDE.i18n.t('filesTab')]].forEach(function (td) {
        var b = U.el('button', { class: 'mtab', text: td[1] });
        b.setAttribute('data-t', td[0]);
        b.addEventListener('click', function () { cur = td[0]; markTab(); render(); });
        tabs.appendChild(b);
      });
      function render() {
        pane.innerHTML = '';
        if (cur === 'projects') pane.appendChild(self.listProjects());
        else if (cur === 'examples') pane.appendChild(self.listExamples());
        else if (cur === 'file') pane.appendChild(self.filePane());
        else if (cur === 'files') pane.appendChild(self.projectFilesPane());
      }
      body.appendChild(tabs);
      body.appendChild(pane);
      markTab();
      render();
      this.modal({ title: '📂 ' + IDE.i18n.t('load'), body: body, wide: true,
        footer: [{ label: IDE.i18n.t('close'), close: true }] });
    },
    listProjects: function () {
      var U = IDE.utils, div = U.el('div');
      /* тур 33 (задание 6): честная пометка — где живут проекты */
      var warn = U.el('p', { text: IDE.i18n.lang === 'en'
        ? '⚠ Projects are stored LOCALLY in this browser tab only (sessionStorage): close the tab — and they are destroyed. Export a ZIP to keep your work.'
        : '⚠ Проекты хранятся ТОЛЬКО локально в этой вкладке браузера (sessionStorage): закрыли вкладку — они уничтожены. Чтобы сохранить работу надолго — экспортируйте ZIP.' });
      warn.style.cssText = 'color:var(--text-dim);font-size:12px;margin:0 0 10px;padding:8px 10px;border:1px dashed var(--border);border-radius:6px';
      div.appendChild(warn);
      var list = IDE.store.listProjects();
      if (!list.length) { div.innerHTML += '<p style="color:var(--text-mute)">' + IDE.i18n.t('projectsEmpty') + '</p>'; return div; }
      list.forEach(function (p) {
        var item = U.el('div', { class: 'list-item' });
        item.appendChild(U.el('div', {}, [
          U.el('div', { class: 'li-title', text: p.name }),
          U.el('div', { class: 'li-sub', text: (IDE.langs[p.lang] ? IDE.langs[p.lang].label : p.lang) + ' · ' + new Date(p.ts).toLocaleString() + (p.files ? ' · 📁 ' + p.files : '') })
        ]));
        var del = U.el('button', { class: 'li-del', text: '✕', title: IDE.i18n.t('delete') });
        del.addEventListener('click', function (e) {
          e.stopPropagation();
          if (confirm(IDE.i18n.t('confirmDel') + ' «' + p.name + '»?')) {
            IDE.store.deleteProject(p.name);
            item.remove();
          }
        });
        item.appendChild(del);
        item.addEventListener('click', function () {
          IDE.store.loadProject(p.name).then(function (data) {
            if (!data) return;
            IDE.app.loadState(data, p.name);
            IDE.ui.closeAllModals();
          });
        });
        div.appendChild(item);
      });
      return div;
    },
    listExamples: function () {
      var U = IDE.utils, div = U.el('div');
      /* тур 33 (задание 4): выпадающий список языков — примеры можно смотреть на любом из 7 */
      /* тур 36: названия языков — оригинальные (как в langSel), порядок — из ТЗ владельца */
      var LANG_ORDER = ['python', 'java', 'javascript', 'c', 'pascal', 'kumir', 'onesc'];
      var curLang = IDE.app.state.lang;
      var listDiv = U.el('div');
      function renderList() {
        listDiv.innerHTML = '';
        var exs = (IDE.examples[curLang] || []).slice();
        if (!exs.length) { listDiv.innerHTML = '<p style="color:var(--text-mute)">—</p>'; return; }
        var catName = function (c) { return (IDE.i18n.dicts[IDE.i18n.lang].exampleCat || {})[c] || c; };
        exs.forEach(function (ex) {
          var item = U.el('div', { class: 'list-item' });
          item.appendChild(U.el('div', {}, [
            U.el('div', { class: 'li-title', text: ex.name }),
            U.el('div', { class: 'li-sub', text: ex.code.split('\n').length + ' стр.' })
          ]));
          item.appendChild(U.el('span', { class: 'cat-badge', text: catName(ex.cat) }));
          item.addEventListener('click', function () {
            IDE.app.setLanguage(curLang);
            IDE.editor.setText(ex.code);
            IDE.app.state.projectName = null;
            IDE.app.saveCurrent();
            IDE.app.markSaved();   // тур 31: пример — точка «сохранено»
            /* тур 34: баннер ошибок старого кода не переживает открытие примера */
            IDE.app._bannerDismissed = false;
            IDE.app.setErrBanner(null);
            IDE.editor.markError(0);
            IDE.app.liveCheck();
            IDE.ui.closeAllModals();
            IDE.ui.toast('📂 ' + ex.name, 'ok');
          });
          listDiv.appendChild(item); // ← было пропущено: примеры не отображались
        });
      }
      var selWrap = U.el('div', { style: { margin: '0 0 10px' } });
      var sel = U.el('select', { style: { width: '100%' } });
      LANG_ORDER.forEach(function (id) {
        var o = U.el('option', { value: id });
        o.textContent = (IDE.langs[id] || {}).label || id;
        if (id === curLang) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener('change', function () { curLang = sel.value; renderList(); });
      selWrap.appendChild(U.el('div', { text: IDE.i18n.t('langPick'), style: { color: 'var(--text-dim)', fontSize: '12px', margin: '0 0 4px' } }));
      selWrap.appendChild(sel);
      div.appendChild(selWrap);
      div.appendChild(listDiv);
      renderList();
      return div;
    },
    filePane: function () {
      var U = IDE.utils, div = U.el('div');
      div.appendChild(U.el('p', { text: IDE.i18n.t('loadFileHint'), style: { color: 'var(--text-dim)' } }));
      var inp = U.el('input', { type: 'file', accept: '.py,.pyde,.js,.txt,.pas,.pp,.cpp,.c,.cc,.h,.java,.pde,.kum,.kumir,.bsl,.os', multiple: '' });
      inp.style.display = 'none';
      div.appendChild(inp);
      var btn = U.el('button', { class: 'tb-btn', text: '📄 ' + IDE.i18n.t('chooseFile') });
      btn.addEventListener('click', function () { inp.click(); });
      div.appendChild(btn);
      div.appendChild(U.el('span', { text: '  ' }));
      /* тур 32 (задание 1): выбор ПАПКИ скетча Processing — код, файлы классов
         (дополнительные .pde/.py), картинки из data/ и вложенных папок */
      var inpDir = U.el('input', { type: 'file', webkitdirectory: '', directory: '', multiple: '' });
      inpDir.style.display = 'none';
      div.appendChild(inpDir);
      var btnDir = U.el('button', { class: 'tb-btn', text: '📂 ' + (IDE.i18n.lang === 'en' ? 'Sketch folder…' : 'Папка скетча…') });
      btnDir.addEventListener('click', function () { inpDir.click(); });
      div.appendChild(btnDir);
      div.appendChild(U.el('p', { text: '.py · .pyde · .js · .pas · .cpp/.c · .java · .pde · .kum · .bsl — язык определится автоматически', style: { color: 'var(--text-mute)', fontSize: '11.5px' } }));
      div.appendChild(U.el('p', { text: '🧩 Дополнительные файлы с классами (.pde/.py из той же папки) открываются отдельными вкладками — класс доступен из draw(); 🖼 картинки/тексты из loadImage()/loadStrings() (включая вложенные папки) попадут в «Файлы проекта»', style: { color: 'var(--text-mute)', fontSize: '11.5px' } }));
      function onPick() {
        if (this.files && this.files.length) IDE.app.loadFiles(this.files);   // тур 28+32: код + классы + ассеты
      }
      inp.addEventListener('change', onPick);
      inpDir.addEventListener('change', onPick);
      return div;
    },
    /* ================= ФАЙЛЫ ПРОЕКТА (проект = папка) ================= */
    projectFilesPane: function () {
      var U = IDE.utils, self = this, div = U.el('div');
      var name = IDE.app.state.projectName;
      if (!name) {
        div.appendChild(U.el('p', { text: IDE.i18n.t('filesNoProject'), style: { color: 'var(--text-dim)' } }));
        var b1 = U.el('button', { class: 'tb-btn', text: '💾 ' + IDE.i18n.t('saveAs') });
        b1.addEventListener('click', function () { IDE.ui.closeAllModals(); IDE.ui.openSaveDialog(); });
        div.appendChild(b1);
        return div;
      }
      div.appendChild(U.el('p', { text: '📁 ' + name + ' — ' + IDE.i18n.t('filesHint'), style: { color: 'var(--text-dim)', margin: '0 0 8px' } }));
      var assets = IDE.app.state.assets || [];
      var listEl = U.el('div');
      function fmtSize(n) { return n > 1024 ? (n / 1024).toFixed(1) + ' КБ' : n + ' Б'; }
      function renderList() {
        listEl.innerHTML = '';
        if (!assets.length) {
          listEl.appendChild(U.el('p', { text: IDE.i18n.t('filesEmpty'), style: { color: 'var(--text-mute)' } }));
          return;
        }
        assets.forEach(function (a, i) {
          var item = U.el('div', { class: 'list-item' });
          var ico = a.type === 'image' ? '🖼' : '📄';
          var title = U.el('div', { class: 'li-title', text: ico + ' ' + a.name });
          var sub = U.el('div', { class: 'li-sub', text: (a.type === 'image' ? 'image' : 'text') + ' · ' + fmtSize(a.data.length) + ' · ' + (a.type === 'image' ? 'loadImage("' + a.name + '")' : 'loadStrings("' + a.name + '")') });
          item.appendChild(U.el('div', {}, [title, sub]));
          if (a.type === 'image') {
            // мини-превью
            try {
              var im = U.el('img');
              im.src = a.data; im.style.maxWidth = '52px'; im.style.maxHeight = '40px'; im.style.borderRadius = '4px';
              item.appendChild(im);
            } catch (e) {}
          }
          var del = U.el('button', { class: 'li-del', text: '✕', title: IDE.i18n.t('delete') });
          del.addEventListener('click', function (e) {
            e.stopPropagation();
            assets.splice(i, 1);
            persist();
            renderList();
          });
          item.appendChild(del);
          listEl.appendChild(item);
        });
      }
      // пересохранить проект вместе с файлами
      function persist() {
        IDE.app.state.assets = assets;
        IDE.store.saveProject(name, {
          lang: IDE.app.state.lang, code: IDE.editor.getText(),
          assets: assets
        });
        try { IDE.store.assets.setAssets(assets); } catch (e) {}
        IDE.ui.toast('📁 ' + name + ' — ' + IDE.i18n.t('filesSaved'), 'ok');
      }
      renderList();
      div.appendChild(listEl);

      var inp = U.el('input', { type: 'file', accept: 'image/*,.txt,.csv,.json,.md,.xml', multiple: '' });
      inp.style.display = 'none';
      div.appendChild(inp);
      var add = U.el('button', { class: 'tb-btn', text: '➕ ' + IDE.i18n.t('addFile') });
      add.addEventListener('click', function () { inp.click(); });
      div.appendChild(add);

      inp.addEventListener('change', function () {
        if (!inp.files || !inp.files.length) return;
        // мультивыбор: все выбранные файлы загружаются за раз
        Array.prototype.slice.call(inp.files).forEach(function (f) {
        // уникальное имя
        var nm = f.name, k = 2;
        while (assets.some(function (a) { return a.name === nm; })) nm = f.name.replace(/(\.[^.]+)?$/, function (e2) { return '(' + (k++) + ')' + e2; });
        var done = function (asset) {
          assets.push(asset);
          persist();
          renderList();
        };
        IDE.app.readAssetFile(f, function (asset) {   // тур 28: общая логика чтения (как при загрузке проекта)
          asset.name = nm;
          done(asset);
        });
        });
        inp.value = '';
      });
      return div;
    },

    listHistory: function () {
      var U = IDE.utils, div = U.el('div');
      var h = IDE.store.history().slice().reverse();
      if (!h.length) { div.innerHTML = '<p style="color:var(--text-mute)">' + IDE.i18n.t('historyEmpty') + '</p>'; return div; }
      h.slice(0, 15).forEach(function (snap, i) {
        var item = U.el('div', { class: 'list-item' });
        item.appendChild(U.el('div', {}, [
          U.el('div', { class: 'li-title', text: snap.stamp }),
          U.el('div', { class: 'li-sub', text: (IDE.langs[snap.lang] ? IDE.langs[snap.lang].label : snap.lang) + ' · ' + snap.code.split('\n').length + ' стр.' })
        ]));
        var btn = U.el('button', { class: 'tb-btn', text: IDE.i18n.t('restore') });
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          IDE.app.setLanguage(snap.lang);
          IDE.editor.setText(snap.code);
          IDE.ui.closeAllModals();
        });
        item.appendChild(btn);
        div.appendChild(item);
      });
      return div;
    },

    /* ================= ДИАЛОГ ПЕРЕВОДА ================= */
    openTranslateDialog: function () {
      var U = IDE.utils, self = this;
      var body = U.el('div');
      var from = IDE.app.state.lang;
      body.appendChild(U.el('p', {
        text: IDE.i18n.t('translateFrom') + ': ' + IDE.langs[from].label,
        style: { color: 'var(--text-dim)' }
      }));
      var sel = U.el('select');
      IDE.translators.targets.forEach(function (t) {
        if (t === from) return;
        sel.innerHTML += '<option value="' + t + '">' + IDE.langs[t].label + '</option>';
      });
      var row = U.el('div', { class: 'set-row' });
      row.appendChild(U.el('label', { text: IDE.i18n.t('translateTo') }));
      row.appendChild(sel);
      body.appendChild(row);
      // Предупреждение: ошибки исходника переносятся при переводе (практика WebProcessing)
      var src = IDE.editor.getText();
      var lang = IDE.langs[from];
      var parseErr = null;
      try { lang.parse(src); } catch (er) { parseErr = er; }
      if (parseErr || !src.trim()) {
        var en1 = IDE.i18n.lang === 'en';
        var box = U.el('div', {
          class: 'warn-box',
          style: { border: '1px solid var(--warn)', color: 'var(--warn)', background: 'rgba(210,153,34,.08)', padding: '8px 10px', borderRadius: '6px', fontSize: '12.5px', marginTop: '8px', whiteSpace: 'pre-wrap' },
          text: !src.trim()
            ? (en1 ? '⚠ The editor is empty — nothing to translate.' : '⚠ Редактор пуст — переводить нечего.')
            : (en1 ? '⚠ The source has a syntax error (line ' + (parseErr.line || '?') + '): ' + (parseErr.msg || '') + '\nIt will carry over to the translation. Fix it first for a correct result.'
                   : '⚠ В исходнике синтаксическая ошибка (строка ' + (parseErr.line || '?') + '): ' + (parseErr.msg || '') + '\nОна перенесётся в перевод. Для корректного результата исправьте её заранее.')
        });
        body.appendChild(box);
      } else {
        var lint = IDE.app.lintRules(src, from);
        if (lint.length) {
          var en2 = IDE.i18n.lang === 'en';
          body.appendChild(U.el('div', {
            class: 'warn-box',
            style: { border: '1px solid var(--warn)', color: 'var(--warn)', background: 'rgba(210,153,34,.08)', padding: '8px 10px', borderRadius: '6px', fontSize: '12.5px', marginTop: '8px', whiteSpace: 'pre-wrap' },
            text: (en2 ? '⚠ Warning (line ' + lint[0].line + '): ' : '⚠ Предупреждение (строка ' + lint[0].line + '): ') + lint[0].msg
          }));
        }
      }
      this.modal({
        title: '🔄 ' + IDE.i18n.t('translateTitle'),
        body: body,
        footer: [
          { label: IDE.i18n.t('close'), close: true },
          { label: IDE.i18n.t('translateBtn'), primary: true, close: false, onClick: function () {
            IDE.app.translateTo(sel.value);
            IDE.ui.closeAllModals();
          } }
        ]
      });
    },

    /* ================= ДИАЛОГ ЭКСПОРТА ================= */
    openExportDialog: function () {
      var U = IDE.utils, self = this;
      var body = U.el('div');
      function addBtn(icon, label, fn) {
        var b = U.el('button', { class: 'tb-btn', text: icon + ' ' + label, style: { display: 'block', width: '100%', textAlign: 'left', margin: '6px 0', padding: '10px' } });
        b.addEventListener('click', fn);
        body.appendChild(b);
        return b;
      }
      /* тур 32 (задание 2): в экспорте только три пункта —
         1) ZIP: весь код + файлы проекта + автономный HTML (время в имени),
         2) картинка PNG,
         3) файл проекта — исходник (python → .pyde, java → .pde: открывается
            и в МультиКод, и в Processing). */
      addBtn('🗜', IDE.i18n.t('expZip'), function () { IDE.app.exportZip(); });
      addBtn('🖼', IDE.i18n.t('expPng'), function () { IDE.app.exportPNG(); });
      addBtn('📄', IDE.i18n.t('expSrc'), function () { IDE.app.exportSource(); });
      this.modal({
        title: '⬇ ' + IDE.i18n.t('exportTitle'),
        body: body,
        footer: [{ label: IDE.i18n.t('close'), close: true }]
      });
    }
  };
  IDE.ui = ui;
})();
