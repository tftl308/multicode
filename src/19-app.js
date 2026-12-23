/* =====================================================================
   Приложение: конвейер запуска (workflow из ТЗ) и загрузка.
   Пользователь пишет код → парсер (AGENT 3) → отладка/ошибки (AGENT 4)
   → трансляция в JS → графический движок (AGENT 2) → UI (AGENT 1)
   → автосохранение (AGENT 5) → редактор (AGENT 6).
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;

  var DEFAULT_PY = ["# Два летающих шарика: отскакивают от стенок и друг от друга.", "# Запуск — Ctrl+Enter. Меняйте скорости и радиусы!", "", "class Ball:", "    \"\"\"Летающий шарик: позиция, скорость, радиус, цвет.\"\"\"", "", "    def __init__(self, x, y, dx, dy, r, color):", "        self.x = x", "        self.y = y", "        self.dx = dx", "        self.dy = dy", "        self.r = r", "        self.color = color", "", "    def step(self):", "        \"\"\"Сдвиг за кадр + отражение от стенок окна.\"\"\"", "        self.x = self.x + self.dx", "        self.y = self.y + self.dy", "        # левая и правая стенки", "        if self.x < self.r or self.x > width - self.r:", "            self.dx = -self.dx", "        # верхняя и нижняя стенки", "        if self.y < self.r or self.y > height - self.r:", "            self.dy = -self.dy", "", "    def show(self):", "        \"\"\"Нарисовать шарик с мягкой тенью.\"\"\"", "        fill(\"rgba(0,0,0,0.15)\")", "        ellipse(self.x + 3, self.y + 4, self.r * 2, self.r * 2)", "        fill(self.color)", "        ellipse(self.x, self.y, self.r * 2, self.r * 2)", "", "", "def bounce(a, b):", "    \"\"\"Отскок друг от друга: при столкновении меняем скорости местами.\"\"\"", "    if dist(a.x, a.y, b.x, b.y) < a.r + b.r:", "        # обмениваем скорости шариков (равные массы)", "        tmp = a.dx", "        a.dx = b.dx", "        b.dx = tmp", "        tmp = a.dy", "        a.dy = b.dy", "        b.dy = tmp", "        # разводим шарики в стороны, чтобы не слипались", "        a.x = a.x + a.dx", "        a.y = a.y + a.dy", "", "", "red = Ball(120, 100, 4.2, 3.1, 30, \"tomato\")", "blue = Ball(500, 360, -3.6, -4.4, 24, \"steelblue\")", "", "", "def setup():", "    \"\"\"Вызывается один раз при запуске.\"\"\"", "    size(640, 480)", "", "", "def draw():", "    \"\"\"Кадр анимации: движение, столкновения, отрисовка.\"\"\"", "    background(\"mintcream\")", "    red.step()", "    blue.step()", "    bounce(red, blue)", "    red.show()", "    blue.show()", "    fill(\"gray\")", "    textSize(16)", "    text(\"Два шарика • Ctrl+Enter — запуск\", 200, 30)"].join('\n');

  /* ── тур 30: помощники паник-восстановления и атрибуции скобок ── */
  /** открывает ли строка блок (тогда при восстановлении вырезаем и тело блока) */
  function opensBlockLine(langId, line) {
    var t = String(line || '').trim();
    if (!t) return false;
    var code = t.replace(/\s*(\/\/|#|\|).*$/, '').trim();   // без комментария
    if (langId === 'python')
      return /:$/.test(code) && /^(if|elif|else|for|while|def|class|try|except|finally|with)\b/.test(code);
    if (langId === 'kumir')
      return /^алг\b/.test(t) || /^нач\s*$/.test(t) || /^нц\b/.test(t) || /(то|иначе)\s*$/.test(t);
    if (langId === 'onesc')
      return /^(Процедура|Функция)\b/.test(t) || /Тогда\s*;?\s*$/.test(t) || /^Иначе\s*;?\s*$/.test(t);
    if (langId === 'pascal')
      return /^(begin|record)\s*;?\s*$/i.test(t) || /^(procedure|function)\b/i.test(t);
    // C-подобные
    return /\{\s*$/.test(t);
  }
  /** строка-комментарий (пропускается при поиске границы блока) */
  function isCommentLine(langId, line) {
    var t = String(line || '').trim();
    if (!t) return false;
    if (langId === 'python' || langId === 'kumir') return t.charAt(0) === '#' || t.charAt(0) === '|';
    if (langId === 'pascal') return t.charAt(0) === '/' || t.charAt(0) === '{' || t.charAt(0) === '(';
    return t.indexOf('//') === 0 || t.indexOf('/*') === 0 || t.indexOf('*') === 0;
  }
  /** последняя незакрытая скобка до позиции (line, col): {line, col} | null */
  function findUnmatchedOpener(src, line, col, langId) {
    var lines = String(src || '').split('\n');
    var stopLine = (line || 0) - 1;
    if (stopLine < 0) return null;
    var stack = [];
    for (var i = 0; i < lines.length && i <= stopLine; i++) {
      var s = lines[i];
      var limit = (i === stopLine) ? ((col && col > 0) ? col - 1 : s.length) : s.length;
      var j = 0;
      while (j < s.length && j < limit) {
        var ch = s.charAt(j);
        if (s.substr(j, 2) === '//' || ch === '#' || (langId === 'kumir' && ch === '|') ||
            (langId === 'pascal' && ch === '{')) break;   // комментарий — до конца строки
        if (ch === '"' || ch === "'" || ch === '`') {
          var q = ch; j++;
          while (j < s.length && j < limit) {
            if (s.charAt(j) === '\\') { j += 2; continue; }
            if (s.charAt(j) === q) break;
            j++;
          }
          j++; continue;
        }
        if ('([{'.indexOf(ch) >= 0) stack.push({ line: i + 1, col: j + 1 });
        else if (')]}'.indexOf(ch) >= 0) stack.pop();
        j++;
      }
    }
    return stack.length ? stack[stack.length - 1] : null;
  }

  var app = {
    /* тур 56: tabs — дополнительные файлы проекта [{name, kind:'code'|'text', content}];
       activeTab — имя активной вкладки (null = главный файл program.<ext>);
       mainName — отображаемое имя главного файла (после открытия файла с диска) */
    state: { lang: 'python', code: '', projectName: null, running: false, assets: [], tabs: [], activeTab: null, mainName: null },
    settings: { theme: 'dark', fontSize: 13, tabSize: 4, invisibles: false, autosave: true, uiLang: 'ru', varsPanel: true },
    rt: null, S: null, scopeSnap: {},

    boot: function () {
      var U = IDE.utils;
      // графический движок
      IDE.gfx.attach(U.qs('#canvas'));
      // редактор
      IDE.editor.init();
      /* тур 31, задание 12: статическая панель переменных — свой дебаунс 500 мс */
      var onEditCheck = U.debounce(function () {
        app.flushEditor();        /* тур 56: редактор может показывать вкладку */
        app.liveCheck();          // живая проверка при наборе (практика WebProcessing Studio)
        app.saveCurrent();
      }, 400);
      var onEditVars = U.debounce(function () { app.updateStaticVars(); }, 500);
      IDE.editor.onChangeCb = function () { onEditCheck(); onEditVars(); };
      // отладка удалена: клик по гуттеру больше не ставит точки останова
      IDE.editor.onFileDropCb = function (file) { app.loadFile(file); };
      try { IDE.store.wipeLegacy(); } catch (e) {}
      // интерфейс
      IDE.ui.init();
      // настройки
      var saved = IDE.store.loadSettings();
      if (saved) this.settings = Object.assign(this.settings, saved);
      IDE.i18n.setLang(this.settings.uiLang || 'ru');
      this.applySettings(this.settings);
      // состояние из share-ссылки / экспорта / localStorage
      var st = g.__MC_EXPORT__ || this.readHash() || IDE.store.loadCurrent();
      if (st) this.loadState(st, st.projectName || null);
      else {
        this.setLanguage('python');
        IDE.editor.setText(DEFAULT_PY);
      }
      /* тур 31, задание 2: точка «сохранено» для beforeunload-предупреждения */
      this.saveSnap();            /* тур 56: снимок кода + вкладок */
      /* тур 31, задание 1: несохранённый черновик после сбоя/закрытия вкладки */
      this.checkDraft();
      /* тур 31, задание 12: статические объявления переменных до запуска */
      this.updateStaticVars();
      // автосохранение каждые 30 секунд (AGENT 5)
      setInterval(function () {
        if (app.settings.autosave) {
          app.saveCurrent();
        }
      }, 30000);
      /* тур 31, задание 1: черновик в localStorage — раз в минуту и только
         если код изменился (TTL 10 минут проверяется при следующем открытии).
         тур 60: стартуем со СНИМКОМ boot — вкладка, в которой ничего не меняли,
         черновик НЕ пишет (раньше вторая простаивающая вкладка через минуту
         затирала черновик первой своим дефолтным кодом). Формат — как у _snap */
      this._lastDraftCode = this._snap;
      setInterval(function () {
        try {
          if (app.settings.autosave === false) return;
          /* тур 56: черновик — главный файл + вкладки целиком */
          app.flushEditor();
          var code = app.state.code;
          var snap = JSON.stringify({ code: code, tabs: app.state.tabs || [] });
          if ((!code || !code.trim()) && !(app.state.tabs || []).length) return;
          if (snap === app._lastDraftCode) return;
          app._lastDraftCode = snap;
          /* тур 60: черновик несёт проект целиком — имя/файлы/ассеты */
          IDE.store.saveDraft(code, app.state.lang, app.state.tabs, app.state.activeTab, {
            projectName: app.state.projectName, mainName: app.state.mainName, assets: app.state.assets
          });
        } catch (e) {}
      }, 60000);
      // автосохранение при закрытии/перезагрузке вкладки (аудит 3.5)
      g.addEventListener('beforeunload', function (e) {
        try { if (app.settings.autosave) app.saveCurrent(); } catch (e) {}
        /* тур 31, задание 2: предупреждение браузера — только при
           несохранённых изменениях (код !== последней сохранённой версии) */
        try {
          if (app.hasUnsavedChanges()) { e.preventDefault(); e.returnValue = ''; }
        } catch (e2) {}
      });
      IDE.ui.consoleWrite('МультиКод IDE v' + IDE.VERSION + ' (тур ' + IDE.TOUR + ') — ' + (IDE.i18n.lang === 'en' ? 'ready. Press F1 for help. Portable copy: Help \u2192 About.' : 'готов к работе. F1 — справка. Портативная копия: Справка \u2192 «О программе».'), 'info');
      IDE.ui.setRunState('idle', '');
      IDE.ui.status('OK', 'ok');
    },

    /* ================= СОСТОЯНИЕ ================= */
    loadState: function (st, name, opts) {
      this.state.projectName = name || null;
      this.state.assets = st.assets || [];
      try { IDE.store.assets.setAssets(this.state.assets); } catch (e) {}
      /* тур 56: вкладки + имя главного файла */
      this.state.tabs = this.normTabs(st.tabs);
      this.state.activeTab = this.activeTabObj(st.activeTab) ? st.activeTab : null;
      this.state.mainName = (typeof st.mainName === 'string' && st.mainName) ? st.mainName : null;
      this.setLanguage(st.lang in IDE.langs ? st.lang : 'python');
      var tA = this.activeTabObj();
      IDE.editor.setPlainText(!!(tA && tA.kind === 'text'));
      IDE.editor.setText(tA ? String(tA.content || '') : (st.code || ''));
      this._bannerDismissed = false;   // тур 34: смена проекта возвращает баннер ошибок
      this.setErrBanner(null);
      IDE.editor.markError(0);
      this.liveCheck();
      try { IDE.ui.renderTabs(); } catch (eT) {}
      /* тур 31: загруженное состояние (проект/файл/пример/boot) — «сохранено»;
         восстановление черновика передаёт markSaved:false — это несохранённая работа */
      if (!opts || opts.markSaved !== false) this.saveSnap();
    },
    /** тур 31, задание 2: код изменился относительно последней точки «сохранено» */
    hasUnsavedChanges: function () {
      try {
        this.flushEditor();
        return JSON.stringify({ code: this.state.code, tabs: this.state.tabs || [] }) !== this._snap;
      } catch (e) { return false; }
    },
    /** тур 56: снимок «сохранено» — код главного файла + все вкладки */
    saveSnap: function () {
      this.flushEditor();
      this._snap = JSON.stringify({ code: this.state.code, tabs: this.state.tabs || [] });
    },
    /** тур 31: явная точка «сохранено» — «Сохранить»/загрузка файла/примера/проекта.
        Черновик при этом очищается (задание 1: «при явном Сохранить — черновик очищается») */
    markSaved: function () {
      this.saveSnap();
      this._lastDraftCode = this._snap;
      try { IDE.store.killDraft(); } catch (e) {}
      try { IDE.ui.renderTabs(); } catch (eT) {}   /* тур 56: погасить точки-модификаторы */
    },

    /* ================= ВКЛАДКИ ФАЙЛОВ ПРОЕКТА (тур 56) =================
       Главная вкладка program.<ext> — точка входа (state.code). Дополнительные:
       kind 'code' — присоединяются к программе ПЕРЕД главным файлом
       (по алфавиту, как табы Processing); kind 'text' — текстовые данные,
       доступные программе через loadStrings("имя"). */
    /** Нормализация массива вкладок из состояния/хранилища */
    normTabs: function (tabs) {
      var out = [], seen = {};
      (Array.isArray(tabs) ? tabs : []).forEach(function (t) {
        if (!t || typeof t.name !== 'string') return;
        var n = t.name.trim().slice(0, 80);
        if (!n || seen[n.toLowerCase()]) return;
        seen[n.toLowerCase()] = 1;
        out.push({ name: n, kind: t.kind === 'text' ? 'text' : 'code', content: String(t.content == null ? '' : t.content) });
      });
      return out;
    },
    /** Объект вкладки по имени (null/undefined — активная) */
    activeTabObj: function (name) {
      var n = (name === undefined ? this.state.activeTab : name);
      if (!n) return null;
      var ts = this.state.tabs || [];
      for (var i = 0; i < ts.length; i++) if (ts[i].name === n) return ts[i];
      return null;
    },
    hasTabs: function () { return (this.state.tabs || []).length > 0; },
    /** Редактор → активная вкладка (или главный файл). Ошибки UI глотать нельзя,
        но сбой редактора (нет DOM в тестах) не должен ронять сохранение. */
    flushEditor: function () {
      try {
        var t = this.activeTabObj();
        if (t) t.content = IDE.editor.getText();
        else this.state.code = IDE.editor.getText();
      } catch (e) {}
    },
    /** Полный текст программы: главный файл + код-вкладки текущего языка.
       Текстовые вкладки НЕ входят — они данные. Карта map[] переводит
       строку объединённой программы в {tab, line} для сообщений об ошибках. */
    mergedProgram: function () {
      var self = this;
      this.flushEditor();
      var CMT = { python: '# ', javascript: '// ', java: '// ', c: '// ', pascal: '// ', kumir: '| ', onesc: '// ' };
      var cmt = CMT[this.state.lang] || '// ';
      var out = [], map = [], joined = [], skipped = [];
      var ts = (this.state.tabs || []).slice().sort(function (a, b) {
        return String(a.name) < String(b.name) ? -1 : (String(a.name) > String(b.name) ? 1 : 0);
      });
      ts.forEach(function (t) {
        if (!t || !t.name) return;
        if (t.kind === 'text') return;                       /* данные, не код */
        if (self.codeLangOf(t.name) !== self.state.lang) { skipped.push(t.name); return; }
        var content = String(t.content || '');
        out.push(cmt + '─── ' + t.name + ' ───');            map.push({ tab: t.name, line: 0 });
        var lines = content.split('\n');
        for (var i = 0; i < lines.length; i++) { out.push(lines[i]); map.push({ tab: t.name, line: i + 1 }); }
        out.push('');                                        map.push({ tab: t.name, line: 0 });
        joined.push(t.name);
      });
      var main = String(this.state.code == null ? '' : this.state.code);
      var ml = main.split('\n');
      for (var j = 0; j < ml.length; j++) { out.push(ml[j]); map.push({ tab: null, line: j + 1 }); }
      return { text: out.join('\n'), map: map, joined: joined, skipped: skipped };
    },
    /** Текст программы для запуска/перевода/живой проверки */
    programText: function () {
      return this.hasTabs() ? this.mergedProgram().text : IDE.editor.getText();
    },
    /** Строка объединённой программы → {tab, line} (карта последнего запуска) */
    mapRunLine: function (line) {
      var map = this._runMap;
      if (!map && this.hasTabs()) map = this.mergedProgram().map;
      if (!map || !line) return null;
      return map[line - 1] || null;
    },
    /** тур 56: текстовые вкладки → файлы проекта (loadStrings). Вкладка
       обновляет ассет с тем же именем (кроме загруженных с диска без fromTab). */
    syncTextTabs: function () {
      var tabs = {};
      (this.state.tabs || []).forEach(function (t) { if (t && t.kind === 'text') tabs[t.name] = t; });
      var assets = (this.state.assets || []).filter(function (a) {
        return !(a && a.fromTab && !tabs[a.name]);           /* закрытые вкладки убирают ассет */
      });
      Object.keys(tabs).forEach(function (n) {
        var ex = null;
        assets.forEach(function (a) { if (a && a.name === n) ex = a; });
        if (ex && !ex.fromTab) return;                       /* загруженный с диска не трогаем */
        if (ex) ex.data = String(tabs[n].content || '');
        else assets.push({ name: n, type: 'text', data: String(tabs[n].content || ''), fromTab: true });
      });
      this.state.assets = assets;
      try { IDE.store.assets.setAssets(assets); } catch (e) {}
    },
    /** Переключение вкладки (null = главная) */
    tabSwitch: function (name) {
      if (name !== null && !this.activeTabObj(name)) return;
      if ((name || null) === (this.state.activeTab || null)) return;
      this.flushEditor();
      this.state.activeTab = name;
      var t = this.activeTabObj();
      IDE.editor.setPlainText(!!(t && t.kind === 'text'));
      IDE.editor.setText(t ? String(t.content || '') : String(this.state.code || ''));
      try { IDE.editor.focus(); } catch (e) {}
      try { IDE.ui.renderTabs(); } catch (eT) {}
      this.liveCheck();
    },
    /** Создание вкладки (имя провалидировано) */
    tabCreate: function (name, kind) {
      this.state.tabs = this.state.tabs || [];
      this.state.tabs.push({ name: name, kind: kind === 'text' ? 'text' : 'code', content: '' });
      this.syncTextTabs();
      this.tabSwitch(name);
      this.saveCurrent();
    },
    /** Закрытие вкладки (с подтверждением при непустом содержимом) */
    tabClose: function (name) {
      var t = this.activeTabObj(name);
      if (!t) return;
      var self = this;
      var doClose = function () {
        self.state.tabs = (self.state.tabs || []).filter(function (x) { return x.name !== name; });
        if (t.kind === 'text') self.syncTextTabs();
        if ((self.state.activeTab || null) === name) {
          self.state.activeTab = null;
          IDE.editor.setPlainText(false);
          IDE.editor.setText(String(self.state.code || ''));
          try { IDE.editor.focus(); } catch (e) {}
        }
        try { IDE.ui.renderTabs(); } catch (eT) {}
        self.saveCurrent();
        self.liveCheck();
      };
      if (String(t.content || '').trim()) {
        var en = IDE.i18n.lang === 'en';
        IDE.ui.modal({
          title: '📄 ' + (en ? 'Close file?' : 'Закрыть файл?'),
          body: '<p>' + (en
            ? 'Close <b>' + IDE.utils.esc(t.name) + '</b>? Its content will be removed from the project (the file on disk, if any, is kept).'
            : 'Закрыть <b>' + IDE.utils.esc(t.name) + '</b>? Содержимое будет удалено из проекта (файл на диске, если есть, не трогается).') + '</p>',
          footer: [
            { label: en ? 'Cancel' : 'Отмена', close: true },
            { label: en ? 'Close file' : 'Закрыть', danger: true, onClick: doClose }
          ]
        });
      } else doClose();
    },
    /** Переименование вкладки */
    tabRename: function (oldName, newName) {
      var t = this.activeTabObj(oldName);
      if (!t || !newName || newName === oldName) return;
      var wasActive = (this.state.activeTab || null) === oldName;
      t.name = newName;
      if (t.kind === 'text') {
        /* ассот переименовывается вместе с вкладкой */
        (this.state.assets || []).forEach(function (a) {
          if (a && a.name === oldName && a.fromTab) a.name = newName;
        });
        try { IDE.store.assets.setAssets(this.state.assets); } catch (e) {}
      }
      if (wasActive) this.state.activeTab = newName;
      try { IDE.ui.renderTabs(); } catch (eT) {}
      this.saveCurrent();
    },
    /** Валидация имени файла: null = ок, иначе текст ошибки */
    tabValidateName: function (name, kind, ignoreOld) {
      var en = IDE.i18n.lang === 'en';
      var n = String(name || '').trim();
      if (!n) return en ? 'Enter a file name' : 'Введите имя файла';
      if (n.length > 80) return en ? 'Too long (max 80)' : 'Слишком длинное имя (макс. 80)';
      if (/[\\/:*?"<>|\u0000-\u001f]/.test(n)) return en ? 'Forbidden characters: \\ / : * ? " < > |' : 'Недопустимые символы: \\ / : * ? " < > |';
      if (/^program\.[a-z0-9]+$/i.test(n)) return en ? 'This name is reserved for the main file' : 'Это имя зарезервировано для главного файла';
      var ts = this.state.tabs || [];
      for (var i = 0; i < ts.length; i++) {
        if (ts[i].name !== ignoreOld && ts[i].name.toLowerCase() === n.toLowerCase())
          return (en ? 'A file with this name already exists: ' : 'Файл с таким именем уже есть: ') + ts[i].name;
      }
      return null;
    },
    /** тур 31, задание 1: предложить восстановление несохранённого черновика.
        Старше 10 минут — молча удалить (другой ученик за тем же компьютером
        после перемены/отдыха черновик не увидит и не восстановит). */
    checkDraft: function () {
      var d = IDE.store.getDraft();
      if (!d) return;
      var age = Date.now() - (d.ts || 0);
      if (age > 10 * 60 * 1000) { IDE.store.killDraft(); return; }
      var cur = '';
      try { this.flushEditor(); cur = this.state.code; } catch (e) {}
      var sameTabs = JSON.stringify(this.normTabs(d.tabs)) === JSON.stringify(this.state.tabs || []);
      if (d.code === cur && sameTabs && (d.lang || 'python') === this.state.lang) { IDE.store.killDraft(); return; }
      var tm = new Date(d.ts || Date.now());
      var hh = ('0' + tm.getHours()).slice(-2) + ':' + ('0' + tm.getMinutes()).slice(-2);
      var self = this;
      var en = IDE.i18n.lang === 'en';
      IDE.ui.modal({
        title: '🕒 ' + (en ? 'Unsaved code found' : 'Найден несохранённый код'),
        body: '<p>' + (en
          ? 'Unsaved code from <b>' + hh + '</b> (the tab was closed, another МультиКод tab is open, or the browser crashed).<br>Restore it?'
          : 'Несохранённый код от <b>' + hh + '</b> (вкладка была закрыта, открыт ещё один МультиКод или браузер завершился аварийно).<br>Восстановить?') + '</p>',
        footer: [
          { label: en ? 'Delete' : 'Удалить', close: true, onClick: function () { IDE.store.killDraft(); } },
          { label: en ? 'Restore' : 'Восстановить', primary: true, close: false, onClick: function () {
              IDE.store.killDraft();
              self._lastDraftCode = JSON.stringify({ code: d.code, tabs: self.normTabs(d.tabs) });
              /* тур 60: восстанавливаем ПРОЕКТ целиком — код + вкладки + имя
                 проекта/главного файла + ассеты (если черновик их несёт) */
              self.loadState({
                code: d.code, lang: d.lang,
                assets: (d.assets && d.assets.length) ? d.assets : self.state.assets,
                tabs: d.tabs, activeTab: d.activeTab,
                mainName: d.mainName || undefined
              }, d.projectName || self.state.projectName, { markSaved: false });
              IDE.ui.closeAllModals();
              IDE.ui.toast('🕒 ' + (en ? 'Draft restored' : 'Черновик восстановлен'), 'ok');
            } }
        ]
      });
    },
    setLanguage: function (langId) {
      this.state.lang = langId;
      IDE.utils.qs('#langSel').value = langId;
      IDE.editor.setLanguage(langId);
      IDE.utils.qs('#stLang').textContent = IDE.langs[langId].label;
      try { IDE.ui.renderTabs(); } catch (eT) {}   /* тур 56: ярлык главной вкладки */
      this.saveCurrent();
      this.liveCheck();
    },
    saveCurrent: function (silent) {
      this.flushEditor();          /* тур 56: редактор может показывать вкладку */
      var ok = IDE.store.saveCurrent(this.state);
      IDE.utils.qs('#stStore').textContent = ok ? '💾' : '💾✕';
      IDE.utils.qs('#stStore').title = ok ? IDE.i18n.t('stStored') : IDE.i18n.t('storageLimited');
      if (silent === true) this.toastSave();
    },
    toastSave: function () {
      IDE.ui.toast('💾 ' + (this.state.projectName || 'current') + ' — ' + IDE.i18n.t('stStored'), 'ok');
    },
    applySettings: function (s) {
      this.settings = s;
      document.documentElement.setAttribute('data-theme', s.theme || 'dark');
      /* тур 41: тема — классом на кнопке (внутри SVG-иконки луны/солнца);
         раньше textContent затирал иконку */
      var btT = IDE.utils.qs('#btnTheme');
      if (btT) { if (s.theme === 'light') btT.classList.add('theme-light'); else btT.classList.remove('theme-light'); }
      IDE.editor.applySettings(s);
      IDE.store.saveSettings(s);
    },
    toggleTheme: function () {
      this.applySettings(Object.assign({}, this.settings, { theme: this.settings.theme === 'dark' ? 'light' : 'dark' }));
    },
    loadFile: function (file, onDone, textOverride) {
      var self = this;
      /* тур 32 (задание 1): textOverride — программа уже собрана из нескольких
         файлов (главный + файлы классов); тогда чтение с диска не нужно */
      if (textOverride !== undefined) {
        var textO = String(textOverride).replace(/\r\n?/g, '\n');
        self._applyLoadedText(file, textO);
        if (onDone) onDone(textO);
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var text = String(reader.result || '').replace(/\r\n?/g, '\n'); // CRLF (Windows-файлы) → LF
        self._applyLoadedText(file, text);
        if (onDone) onDone(text);
      };
      reader.readAsText(file);
      if (onDone) onDone._fired = false;
    },
    /** тур 32: применение загруженного текста к редактору (общее для loadFile
        и объединённой загрузки нескольких файлов) */
    _applyLoadedText: function (file, text) {
      var extMap = { py: 'python', pyde: 'python', js: 'javascript', pas: 'pascal', pp: 'pascal', cpp: 'c', c: 'c', cc: 'c', h: 'c', java: 'java', pde: 'java', kum: 'kumir', kumir: 'kumir', bsl: 'onesc', os: 'onesc', txt: null };
      var ext = (file.name.split('.').pop() || '').toLowerCase();
      var lang = extMap[ext];
      if (!lang) lang = this.guessLang(text);
      this.setLanguage(lang || 'python');
      IDE.editor.setText(text);
      /* тур 39: имя проекта — БЕЗ расширения (при открытии name.pyde оно
         сохранялось целиком, а при сохранении добавлялось ещё раз —
         name.pyde.pyde); в шапке редактора показываем полное имя файла */
      this.state.projectName = file.name.replace(/\.[^.]+$/, '') || file.name;
      /* тур 56: загруженный файл — ГЛАВНАЯ вкладка (ярлык = имя файла),
         вкладки прежнего проекта сбрасываются (ассеты-вкладки тоже) */
      this.state.tabs = [];
      this.state.activeTab = null;
      this.state.mainName = file.name;
      IDE.editor.setPlainText(false);
      try { IDE.ui.renderTabs(); } catch (eT) {}
      this.markSaved();   // тур 31: файл с диска — точка «сохранено»
      /* тур 34: баннер ошибок и подсветка строки не переживают загрузку файла —
         сразу проверяем НОВЫЙ код (ошибки старого уже неактуальны) */
      this._bannerDismissed = false;
      this.setErrBanner(null);
      IDE.editor.markError(0);
      this.liveCheck();
      IDE.ui.closeAllModals();
      IDE.ui.toast('📂 ' + file.name, 'ok');
    },
    /* тур 28: чтение файла-ассета (картинка → data-URI с уменьшением больших,
       текст → строка). Общая логика для «Файлов проекта» и загрузки проекта. */
    readAssetFile: function (f, cb) {
      if (/^image\//.test(f.type || '')) {
        var rd = new FileReader();
        rd.onload = function () {
          var raw = String(rd.result);
          var finish = function (dataURL) { cb({ name: f.name, type: 'image', data: dataURL }); };
          if (raw.length < 200000) { finish(raw); return; }
          var im2 = new Image();   // большие картинки уменьшаем (максимум 1024px)
          im2.onload = function () {
            try {
              var sc = Math.min(1, 1024 / Math.max(im2.width, im2.height));
              var cv = document.createElement('canvas');
              cv.width = Math.max(1, Math.round(im2.width * sc)); cv.height = Math.max(1, Math.round(im2.height * sc));
              var cx = cv.getContext('2d');
              /* тур 35: прозрачность PNG сохраняется — БЕЗ белой подложки;
                 формат выбираем по альфа-каналу: есть прозрачные пиксели → PNG,
                 иначе JPEG (меньше весит) */
              cx.drawImage(im2, 0, 0, cv.width, cv.height);
              var hasAlpha = false;
              try {
                var d2 = cx.getImageData(0, 0, cv.width, cv.height).data;
                /* тур 38 (фикс по внешнему ревью): проверяем КАЖДЫЙ пиксель и порог 255 —
                   выборочная проверка (каждый 10-й, <250) пропускала слабую прозрачность */
                for (var pi = 3; pi < d2.length; pi += 4) {
                  if (d2[pi] < 255) { hasAlpha = true; break; }
                }
              } catch (eA2) { hasAlpha = true; }   // не смогли прочитать — сохраняем как PNG (надёжнее)
              finish(hasAlpha ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.85));
            } catch (e) { finish(raw); }
          };
          im2.onerror = function () { finish(raw); };
          im2.src = raw;
        };
        rd.readAsDataURL(f);
      } else {
        var rt = new FileReader();
        rt.onload = function () { cb({ name: f.name, type: 'text', data: String(rt.result) }); };
        rt.readAsText(f);
      }
    },
    /* тур 28: загрузка проекта с файлами. Первый выбранный файл — код программы,
       остальные сопоставляются СТРОГО по именам с ссылками loadImage()/loadStrings()
       в коде (в той же папке или по относительному пути от неё) и попадают в
       «Файлы проекта» под точным именем из кода. Не упомянутые в коде файлы
       не добавляются. */
    /* ── тур 32 (задание 1): загрузка внешнего файла Processing ──
       1) главный код-файл выбирается по правилу Processing: имя = имя папки;
       2) дополнительные код-файлы ТОГО ЖЕ языка с классами присоединяются к
          программе (как табы Processing) — класс доступен из draw();
       3) картинки/тексты из loadImage()/loadStrings() (та же папка и вложенные)
          попадают в «Файлы проекта». Хелперы чистые — тестируются напрямую. */
    codeLangOf: function (fileName) {
      var EXT_LANG = { py: 'python', pyde: 'python', js: 'javascript', pas: 'pascal', pp: 'pascal',
        cpp: 'c', c: 'c', cc: 'c', h: 'c', java: 'java', pde: 'java',
        kum: 'kumir', kumir: 'kumir', bsl: 'onesc', os: 'onesc' };
      return EXT_LANG[(String(fileName).split('.').pop() || '').toLowerCase()] || null;
    },
    /** главный файл среди код-файлов: Processing называет главный .pde как папку.
        тур 59: fallback стал контентным — раньше брался ПЕРВЫЙ попавшийся файл,
        и в папке без совпадения имён (BouncyBubbles/bubble.pyde + Ball.py)
        главным становился ФАЙЛ КЛАССОВ (алфавитно первый): классы «не открывались
        вкладками», картинки «не подгружались». Теперь: 1) имя = имя папки;
        2) файл БЕЗ классов верхнего уровня, с маркерами скетча (setup/draw/печать);
        3) первый не-класс; 4) первый. texts — параллельный массив содержимых. */
    pickMainCodeFile: function (codeFiles, texts) {
      if (!codeFiles || !codeFiles.length) return null;
      if (codeFiles.length < 2) return codeFiles[0];
      for (var i = 0; i < codeFiles.length; i++) {
        var rp = codeFiles[i].webkitRelativePath || '';
        if (!rp || rp.indexOf('/') < 0) continue;
        var folder = rp.split('/')[0].toLowerCase();
        for (var j = 0; j < codeFiles.length; j++) {
          var base = String(codeFiles[j].name || '').replace(/\.[^.]+$/, '').toLowerCase();
          if (base === folder) return codeFiles[j];
        }
      }
      if (texts && texts.length === codeFiles.length) {
        var isClassTxt = function (lang, t) {
          t = String(t || '');
          if (lang === 'python') return /(^|\n)\s*class\s+[A-Za-z_]\w*\s*[:(']/.test(t);
          if (lang === 'java') return /(^|\n)\s*(public\s+|abstract\s+|final\s+|static\s+)*class\s+[A-Za-z_]\w*/.test(t);
          if (lang === 'javascript') return /(^|\n)\s*(export\s+)?class\s+[A-Za-z_]\w*/.test(t);
          return false;
        };
        var SKETCH_MARK = /(^|\n)\s*(def\s+setup|void\s+setup|def\s+draw\b|void\s+draw\b|setup\s*\(\s*\)|draw\s*\(\s*\)|\bprintln\s*\(|\bprint\s*\(|\bprintf\s*\(|\bwrite(?:ln)?\s*\(|\bвывод\b|\b(?:Сообщить|сообщить)\s*\()/;
        var firstNonClass = null;
        for (var k = 0; k < codeFiles.length; k++) {
          if (texts[k] === null || texts[k] === undefined) continue;
          var langK = this.codeLangOf(codeFiles[k].name);
          if (isClassTxt(langK, texts[k])) continue;
          if (SKETCH_MARK.test(String(texts[k]))) return codeFiles[k];
          if (!firstNonClass) firstNonClass = codeFiles[k];
        }
        if (firstNonClass) return firstNonClass;
      }
      return codeFiles[0];
    },
    /** объединение главного файла с файлами классов того же языка (чистая).
        main: {name, lang, text}; others: [{name, lang, text}] → {text, joined, skipped} */
    /** тур 57: разбор выбранных файлов на файлы классов (чистая):
        класс-файлы ТОГО ЖЕ языка отделяются от пропускаемых — основа для
        вкладок (тур 57) и объединения mergeCodeFiles (тур 32, совместимость) */
    splitClassFiles: function (main, others) {
      var classFiles = [], skipped = [];
      var sorted = (others || []).slice().sort(function (a, b) {
        return String(a.name) < String(b.name) ? -1 : (String(a.name) > String(b.name) ? 1 : 0);
      });
      sorted.forEach(function (o) {
        if (!o || !o.name) return;
        var lang = o.lang || null;
        var t = String(o.text || '');
        var isClass = false;
        if (lang && lang === main.lang) {
          if (lang === 'python') isClass = /(^|\n)\s*class\s+[A-Za-z_]\w*\s*[:(']/.test(t);
          else if (lang === 'java') isClass = /(^|\n)\s*(public\s+|abstract\s+|final\s+|static\s+)*class\s+[A-Za-z_]\w*/.test(t);
          else if (lang === 'javascript') isClass = /(^|\n)\s*(export\s+)?class\s+[A-Za-z_]\w*/.test(t);
        }
        if (!isClass) { skipped.push(o.name); return; }
        classFiles.push({ name: o.name, content: t });
      });
      return { classFiles: classFiles, skipped: skipped };
    },
    mergeCodeFiles: function (main, others) {
      var CMT = { python: '# ', javascript: '// ', java: '// ', c: '// ', pascal: '// ', kumir: '| ', onesc: '// ' };
      var split = this.splitClassFiles(main, others);
      var out = String(main.text || '');
      /* классы — ДО главной программы: python требует определения до
         использования (java безразличен, но единый порядок проще) */
      split.classFiles.forEach(function (cf) {
        out = (CMT[main.lang] || '// ') + '─── ' + cf.name + ' — файл классов из папки проекта ───\n' + cf.content + '\n\n' + out;
      });
      return {
        text: out,
        joined: split.classFiles.map(function (c) { return c.name; }),
        skipped: split.skipped
      };
    },
    loadFiles: function (files) {
      var self = this;
      files = Array.prototype.slice.call(files || []);
      if (!files.length) return;
      var codeFiles = [], rest = [];
      /* тур 32: .txt и прочие текстовые — это ДАННЫЕ (loadStrings), если среди
         выбранных есть настоящий код-файл; кодом .txt становится только когда
         он один (старое поведение: язык угадывается по содержимому) */
      var hasRealCode = files.some(function (f) { return !!self.codeLangOf(f.name); });
      files.forEach(function (f) {
        var ext = (f.name.split('.').pop() || '').toLowerCase();
        if (self.codeLangOf(f.name) || (!hasRealCode && (ext === 'txt' || /^text\//.test(f.type || '')))) codeFiles.push(f);
        else rest.push(f);
      });
      if (!codeFiles.length) { codeFiles = [files[0]]; rest = files.slice(1); }
      self.state.assets = [];   // новый проект — файлы только те, что найдены в коде
      /* тур 59: читаем ВСЕ код-файлы ДО выбора главного — pickMainCodeFile
         анализирует и содержимое (файл классов не должен стать главным) */
      var texts = new Array(codeFiles.length), left = codeFiles.length;
      codeFiles.forEach(function (f, i) {
        var rd = new FileReader();
        rd.onload = function () {
          texts[i] = { name: f.name, lang: self.codeLangOf(f.name), text: String(rd.result || '').replace(/\r\n?/g, '\n') };
          if (--left === 0) go();
        };
        rd.onerror = function () { texts[i] = null; if (--left === 0) go(); };
        rd.readAsText(f);
      });
      function go() {
        {
          var rawTexts = texts.map(function (t) { return t ? t.text : null; });
          var main = self.pickMainCodeFile(codeFiles, rawTexts);
          var mainEntry = null, others2 = [];
          codeFiles.forEach(function (f, i) {
            if (!texts[i]) return;
            if (f === main) mainEntry = texts[i];
            else others2.push(texts[i]);
          });
          if (!mainEntry) return;   /* ни один файл не прочитался */
          var mainText2 = mainEntry.text;
          /* тур 57: файлы классов из папки — ОТДЕЛЬНЫЕ ВКЛАДКИ (раньше вклеивались
             в текст программы с комментарием-заголовком); mergeCodeFiles сохранён
             для совместимости. Дубликаты имён (вложенные папки) — в пропуск. */
          var split57 = self.splitClassFiles({ name: main.name, lang: self.codeLangOf(main.name), text: mainText2 }, others2);
          var classTabs = [], seenTab = {};
          split57.classFiles.forEach(function (cf) {
            if (seenTab[String(cf.name).toLowerCase()]) { split57.skipped.push(cf.name + ' (дубликат имени)'); return; }
            seenTab[String(cf.name).toLowerCase()] = 1;
            classTabs.push({ name: cf.name, kind: 'code', content: cf.content });
          });
          /* ссылки на файлы ищем и в файлах классов (loadImage внутри метода класса) */
          var refsText = mainText2;
          if (classTabs.length)
            refsText = classTabs.map(function (t) { return t.content; }).join('\n') + '\n' + mainText2;
          self.loadFile(main, function (text) {
        // ссылки на файлы в коде: loadImage("...") / loadStrings('...')
        var refs = [];
        var re = /load(?:Image|Strings)\s*\(\s*(['"])([^'"]+)\1/gi, m;
        while ((m = re.exec(refsText))) if (refs.indexOf(m[2]) < 0) refs.push(m[2]);
        if (!refs.length) {
          if (rest.length) IDE.ui.toast('📁 В коде нет loadImage()/loadStrings() — файлы не добавлены', 'warn');
          return;
        }
        var match = function (f, ref) {
          var rp = f.webkitRelativePath || '';
          if (f.name === ref) return true;
          if (rp && (rp === ref || rp.slice(-ref.length - 1) === '/' + ref)) return true;
          if (ref.indexOf('/') >= 0 && f.name === ref.slice(ref.lastIndexOf('/') + 1)) return true;
          return false;
        };
        var used = {}, added = [], missing = refs.slice();
        var pending = 0, doneAll = function () {
          if (added.length) {
            try { IDE.store.assets.setAssets(self.state.assets); } catch (e) {}
            IDE.ui.toast('🖼 Файлы проекта: ' + added.join(', '), 'ok');
          }
          if (missing.length)
            IDE.ui.consoleWrite('📁 Не найдены файлы (выберите их вместе с кодом или добавьте на вкладке «Файлы проекта»): ' + missing.join(', '), 'warn');
        };
        refs.forEach(function (ref) {
          var f = null;
          rest.forEach(function (cand) {
            if (!f && !used[cand.name + '|' + (cand.webkitRelativePath || '')] && match(cand, ref)) f = cand;
          });
          if (!f) return;
          used[f.name + '|' + (f.webkitRelativePath || '')] = 1;
          var rf = f;
          pending++;
          self.readAssetFile(rf, function (asset) {
            asset.name = ref;   // имя из кода — под ним найдёт loadImage()
            self.state.assets = (self.state.assets || []).filter(function (a) { return a.name !== ref; });
            self.state.assets.push(asset);
            added.push(ref);
            missing = missing.filter(function (x) { return x !== ref; });
            pending--;
            if (!pending) doneAll();
          });
        });
        if (!pending) doneAll();
          }, mainText2);
          /* тур 57: вкладки классов создаются ПОСЛЕ loadFile (он сбрасывает вкладки
             прежнего проекта); главная вкладка остаётся активной — как в Processing */
          if (classTabs.length) {
            self.state.tabs = classTabs;
            self.state.activeTab = null;
            try { IDE.ui.renderTabs(); } catch (eT) {}
            self.markSaved();          /* загруженная папка — точка «сохранено» (с вкладками) */
            self.saveCurrent();
            self.liveCheck();
            var en57 = IDE.i18n.lang === 'en';
            IDE.ui.toast('🧩 ' + (en57
              ? 'Class files opened as tabs: ' + classTabs.map(function (t) { return t.name; }).join(', ')
              : 'Файлы классов открыты вкладками: ' + classTabs.map(function (t) { return t.name; }).join(', ')), 'ok');
          }
          split57.skipped.forEach(function (n) {
            IDE.ui.consoleWrite('📁 ' + n + ' — не открыт (нет классов или другой язык)', 'warn');
          });
        }
      }
    },
    guessLang: function (text) {
      var t = text.slice(0, 3000);
      if (/^\s*алг|нач\s*$|вывод|нц|кц/m.test(t)) return 'kumir';
      if (/\bprogram\b|\bbegin\b|\bend\./i.test(t)) return 'pascal';
      if (/public\s+class|System\.out\.println|String\[\]\s+args/.test(t)) return 'java';
      /* тур 43 (жалоба «не запускаются даже простые примеры»): скетчи Processing —
         это java, но без public class/System.out. Сильные маркеры: void setup()/draw(),
         классы с extends. Проверяем ДО остальных: в чистом C/pascal/js таких нет.
         python-диалект тех же скетчей пишется def setup(): — в нём нет «void». */
      if (/\bvoid\s+(setup|draw|settings|mousePressed|mouseReleased|keyPressed|keyReleased|mouseDragged|mouseMoved)\s*\(/.test(t)) return 'java';
      if (/\bclass\s+\w+\s+extends\s+\w+/.test(t)) return 'java';
      if (/Сообщить|КонецЕсли|КонецЦикла|ВвестиЧисло|Новый Массив|ИначеЕсли/.test(t)) return 'onesc';
      if (/#include|printf\(|cout\s*<<|int\s+main/.test(t)) return 'c';
      if (/console\.log|function |let |const |var /.test(t)) return 'javascript';
      if (/def |print\(|import |range\(/.test(t)) return 'python';
      return null;
    },
    /** тур 43: вставили код другого языка (java-скетч при python) — предложить
        переключение. Один вопрос на пару языков, чтобы не дёргать повторно. */
    langHintOnPaste: function (inserted) {
      if (!inserted || inserted.length < 20) return;
      var guessed = this.guessLang(inserted);
      if (!guessed || guessed === this.state.lang) return;
      var pair = guessed + '>' + this.state.lang;
      if (this._langHintPair === pair) return;   // уже спрашивали — не навязываемся
      this._langHintPair = pair;
      var en = IDE.i18n.lang === 'en', self = this, U = IDE.utils;
      var body = U.el('div');
      body.appendChild(U.el('p', { text: (en
        ? 'The pasted code looks like ' + IDE.langs[guessed].label + ' (the editor is set to ' + IDE.langs[this.state.lang].label + '). The code will not run with the wrong language — switch?'
        : 'Вставленный код похож на язык «' + IDE.langs[guessed].label + '» (сейчас выбран «' + IDE.langs[this.state.lang].label + '»). С неверным языком программа не запустится — переключить?') }));
      IDE.ui.modal({
        title: '❓ ' + (en ? 'Wrong language?' : 'Другой язык?'),
        body: body,
        footer: [
          { label: en ? 'Keep current' : 'Оставить как есть', close: true },
          { label: (en ? 'Switch to ' : 'Переключить на ') + IDE.langs[guessed].label, primary: true, close: true,
            onClick: function () { self.setLanguage(guessed); } }
        ]
      });
    },
    clearAll: function () {
      IDE.gfx.reset();
      IDE.ui.consoleClear();
      IDE.ui.status('OK', 'ok');
    },

    /* ================= КОНВЕЙЕР ЗАПУСКА ================= */
    /** тур 41: компиляция с учётом режима: без async/await в движке —
        legacy-кодеген (синхронные функции, тот же API и семантика). */
    compileFor: function (ast) {
      return IDE.codegen.compile(ast, this.asyncSupported() ? undefined : { legacy: true });
    },

    /** Проверка поддержки async/await в движке (нужно для запуска программ).
     *  IE11 и очень старые браузеры: приложение грузится, редактор/справка/
     *  перевод работают, запуск программ недоступен — сообщаем честно. */
    asyncSupported: function () {
      if (this._asyncOK === undefined) {
        try { this._asyncOK = !!(new Function('return (async function(){});'))(); }
        catch (e) { this._asyncOK = false; }
      }
      return this._asyncOK;
    },

    run: function () {
      var self = this, U = IDE.utils;
      this.stop(true);
      /* тур 42 (задание 2): каждый запуск начинает с ЧИСТОЙ консоли —
         раньше ошибки прошлых запусков оставались висеть и после успешного
         запуска, когда их уже не было. Всё, что печатается после (сообщения
         режима, предупреждения линтера, вывод программы, новые ошибки),
         попадает в пустую консоль. */
      try { IDE.ui.consoleClear(); } catch (eC) {}
      // тур 24: токен запуска. Поздние завершения СТАРОГО запуска (StopSignal,
      // выстреливший по таймеру delay(); поздний кадр draw; отклонённый setup)
      // не должны глушить состояние НОВОГО: каждый run() инкрементирует токен,
      // а все async-обработчики сверяют захваченный токен с текущим.
      var runToken = this._runToken = this._runToken + 1;
      this._bannerDismissed = false;   // баннер ошибок снова показывается
      IDE.ui.consoleSep();
      /* тур 41 (задание 3, жалоба «на старых браузерах не работают пространства
         имён»): раньше при отсутствии async/await запуск ОТКАЗЫВАЛСЯ целиком —
         дети видели «программа не работает». Теперь — РЕЖИМ СОВМЕСТИМОСТИ:
         кодеген вырезает async/await (legacyify, тур 31), программа исполняется
         синхронно, input() — через window.prompt. Семантика (включая глобалы и
         global) — та же, что и в обычном режиме. */
      var legacyMode = !this.asyncSupported();
      if (legacyMode) {
        var en0 = IDE.i18n.lang === 'en';
        IDE.ui.consoleWrite(en0
          ? '⚙ Compatibility mode: this browser has no async/await — the program runs synchronously; input() uses the browser dialog.'
          : '⚙ Режим совместимости: в этом браузере нет async/await — программа исполняется синхронно, input() — через диалог браузера.', 'warn');
      }
      var langId = this.state.lang;
      /* тур 56: программа = главный файл + код-вкладки текущего языка
         (по алфавиту, до главного файла — как табы Processing);
         карта строк _runMap переводит ошибки в (файл, строка) */
      this.syncTextTabs();
      var mergedP = this.hasTabs() ? this.mergedProgram() : null;
      this._runMap = mergedP ? mergedP.map : null;
      var src = mergedP ? mergedP.text : IDE.editor.getText();
      var en56 = IDE.i18n.lang === 'en';
      if (mergedP && mergedP.skipped.length)
        IDE.ui.consoleWrite('📁 ' + (en56
          ? 'Tab(s) not joined (another language): ' + mergedP.skipped.join(', ')
          : 'Вкладка(и) не присоединены (другой язык): ' + mergedP.skipped.join(', ')), 'warn');
      if (mergedP && mergedP.joined.length)
        IDE.ui.consoleWrite('🧩 ' + (en56
          ? 'Joined code tabs: ' + mergedP.joined.join(', ')
          : 'Присоединены код-вкладки: ' + mergedP.joined.join(', ')), 'info');
      var lang = IDE.langs[langId];
      this.state.running = true;
      IDE.gfx.reset();
      IDE.gfx.clearCallbacks();
      IDE.editor.markError(0);
      var t0 = Date.now();
      IDE.ui.setRunState('running');
      IDE.ui.status('⚙ ' + (IDE.i18n.lang === 'en' ? 'parsing…' : 'разбор программы…'));

      // 1) AGENT 3: парсинг
      var ast = null, nativeMode = false;
      try {
        ast = lang.parse(src);
      } catch (e) {
        this.state.running = false;
        IDE.ui.setRunState('idle');
        if (langId === 'javascript') {
          // нативный fallback БЕЗМОЛВНО НЕ включается (P0-аудит: сырой JS получает
          // доступ к браузеру, а бесконечный цикл не останавливается) — только
          // по явному подтверждению пользователя, с предупреждением
          var enN = IDE.i18n.lang === 'en';
          var qN = enN
            ? 'The school JS parser could not parse this code (arrows, classes, switch, try/catch, async...?).\n\nRun it natively? WARNING: this mode is not an isolated sandbox. Run only trusted code. No debugger and NO STOP BUTTON (an infinite loop will freeze the tab).'
            : 'Школьный парсер JS не разобрал этот код (стрелки, классы, switch, try/catch, async…?).\n\nЗапустить нативно? ВНИМАНИЕ: этот режим не является изолированной песочницей. Запускайте только доверенный код. Без отладчика и БЕЗ КНОПКИ СТОП (бесконечный цикл может подвесить вкладку).';
          var goNative = false;
          try { goNative = g.confirm(qN); } catch (eC) {}
          if (!goNative) { this.reportParseError(e); return; }
          nativeMode = true;
          IDE.ui.consoleWrite(IDE.errors.format('warning', null, null, enN ? 'Native mode: school parser skipped this code — no debugger, no stop button' : 'Нативный режим: код не разобран школьным парсером — без отладчика и стоп-кнопки'), 'warn');
        } else {
          this.reportParseError(e);
          return;
        }
      }

      // тур 30: предупреждения линтера печатаются в консоль при запуске —
      // все сразу, по типу «Предупреждение» (синтаксических ошибок уже нет)
      if (!nativeMode) {
        try {
          var warnsR = this.getLintWarnings(src, langId, ast);
          warnsR.forEach(function (w2) {
            IDE.ui.consoleWrite(IDE.errors.format('warning', w2.line, null, w2.msg), 'warn', true);
          });
        } catch (eW) {}
      }

      var rt = IDE.rt.create(Object.assign({
        lang: langId,
        profile: lang.profile
      }, lang.runtimeFlags || {}));
      rt.hasLoop = false;
      this.rt = rt;
      this.scopeSnap = {};
      try { IDE.store.assets.setAssets(this.state.assets || []); } catch (eA) {}
      var S = IDE.rt.makeScope({
        // живые значения: читаются из gfx при каждом обращении
        // имена соответствуют Processing / p5.js (mouseX, mouseY, mousePressed, …)
        get mouseX() { return IDE.gfx.mouse.x; },
        get mouseY() { return IDE.gfx.mouse.y; },
        get mousePressed() { return IDE.gfx.mouse.down; },       // Processing: bool
        get mouseButton() { return IDE.gfx.mouse.button; },      // LEFT 37 / CENTER 3 / RIGHT 39
        get keyPressed() { return IDE.gfx.keys.down; },          // Processing: bool
        get key() { return IDE.gfx.keys.last; },                 // Processing: символ
        get keyCode() { return IDE.gfx.keys.code; },
        get frameCount() { return IDE.gfx.frameCount; },
        get frameRate() { return IDE.gfx.frameRate(); },
        get focused() { try { return document.hasFocus(); } catch (e) { return true; } },   /* тур 32: как в Processing — окно активно */
        get width() { return IDE.gfx.W; },
        get height() { return IDE.gfx.H; },
        get pixels() { return IDE.gfx.pixels(); },   /* тур 43: массив color, как в Processing */
        get displayWidth() { return (g.screen && g.screen.width) || 1280; },
        get displayHeight() { return (g.screen && g.screen.height) || 800; },
        PI: Math.PI, E: Math.E, TAU: Math.PI * 2,
        HALF_PI: Math.PI / 2, QUARTER_PI: Math.PI / 4, TWO_PI: Math.PI * 2,
        LEFT: 37, RIGHT: 39, CENTER: 3, UP: 38, DOWN: 40,
        RGB: 1, HSB: 3, CORNER: 0, CORNERS: 1, RADIUS: 2,
        TOP: 101, BOTTOM: 102, BASELINE: 0, OPEN: 1, CHORD: 2, PIE: 3,
        POINTS: 'POINTS', LINES: 'LINES', CLOSE: 'CLOSE',
        ENTER: 10, SPACE: 32, TAB: 9, ESC: 27, BACKSPACE: 8,
        ALT: 18, CONTROL: 17, SHIFT: 16,
        ARROW: 'ARROW', CROSS: 'CROSS', HAND: 'HAND', MOVE: 'MOVE', TEXT: 'TEXT', WAIT: 'WAIT',
        P2D: 'P2D', P3D: 'P3D'   /* тур 33: справка обещает size(w, h, P3D) — константа должна существовать */
      });
      this.S = S;
      var snap = function () {
        var out = {};
        Object.keys(S).forEach(function (k) { try { out[k] = S[k]; } catch (e) {} });
        self.scopeSnap = out;
        return out;
      };
      rt.varsSnapshot = snap;

      var finish = function () {
        if (runToken !== self._runToken) return;   // запуск уже неактуален
        self.state.running = false;
        var dt = Date.now() - t0;
        IDE.ui.setRunState('idle');
        IDE.utils.qs('#stTime').textContent = IDE.i18n.t('runTime') + ': ' + U.fmtTime(dt);
        // цикл анимации, если есть draw()
        // имена setup/draw — по языку (pascal: Setup/Draw; кумир: Установки/Рисование)
        var SKETCH = {
          python: ['setup', 'draw'], javascript: ['setup', 'draw'], java: ['setup', 'draw'], c: ['setup', 'draw'],
          pascal: ['Setup', 'Draw'], kumir: ['Установки', 'Рисование']
        };
        var names = SKETCH[langId] || SKETCH.python;
        // try обязателен: Proxy-скоуп бросает «не определена» на неизвестных именах
        var isFn = function (n) { try { return typeof S[n] === 'function'; } catch (e) { return false; } };
        var findFn = function (cands) {
          for (var ci = 0; ci < cands.length; ci++) if (isFn(cands[ci])) return cands[ci];
          // pascal/кумир-парсеры хранят имена в нижнем регистре — ищем без учёта регистра
          var keys = Object.keys(S);
          for (var kj = 0; kj < keys.length; kj++) {
            if (!isFn(keys[kj])) continue;
            for (var cj = 0; cj < cands.length; cj++) {
              if (String(keys[kj]).toLowerCase() === String(cands[cj]).toLowerCase()) return keys[kj];
            }
          }
          return null;
        };
        var setupName = findFn([names[0], 'setup', 'Setup', 'Установки']);
        var drawName = findFn([names[1], 'draw', 'Draw', 'Рисование']);
        // setup() выполняется ДО КОНЦА, и только потом события + цикл draw
        // (канон Processing: кадр не начинается, пока setup не завершился)
        var afterSetup = function () {
          // события Processing/p5: функции программы вызываются автоматически
          var evErr = function (e) { self.reportError(e); IDE.gfx.stopLoop(); IDE.ui.setRunState('idle'); };
          var ev = function (name) {
            return function () {
              // обработчик = кадр: рисуем в буфер, показываем целиком в конце
              IDE.gfx.beginFrame();
              var done = function () { IDE.gfx.endFrame(); };
              try {
                var r = S[name]();
                if (r && r.then) { r.then(done, function (e) { done(); evErr(e); }); return; }
              } catch (e) { done(); evErr(e); return; }
              done();
            };
          };
          try {
            // ВАЖНО: mousePressed/keyPressed — и переменные, и события (как в Processing):
            // обработчиком считается только собственная ФУНКЦИЯ пользователя
            if (isFn('mousePressed')) IDE.gfx.whenMouseDown(ev('mousePressed'));
            if (isFn('mouseReleased')) IDE.gfx.whenMouseUp(ev('mouseReleased'));
            if (isFn('mouseClicked')) IDE.gfx.whenClick(ev('mouseClicked'));
            if (isFn('mouseMoved') || isFn('mouseDragged')) {
              IDE.gfx.whenMouseMove(function () {
                if (IDE.gfx.mouse.down) { if (isFn('mouseDragged')) ev('mouseDragged')(); }
                else if (isFn('mouseMoved')) ev('mouseMoved')();
              });
            }
            if (isFn('keyPressed')) IDE.gfx.whenKeyDown(ev('keyPressed'));
            if (isFn('keyReleased')) IDE.gfx.whenKeyUp(ev('keyReleased'));
            if (isFn('keyTyped')) IDE.gfx.whenKeyTyped(ev('keyTyped'));
            if (isFn('mouseWheel')) IDE.gfx.whenWheel(function (delta) {
              // Processing-канон: mouseWheel(event), event.getCount() → -1/0/+1
              var evObj = { getCount: function () { return delta > 0 ? 1 : (delta < 0 ? -1 : 0); }, getAmount: function () { return delta; }, amount: delta };
              IDE.gfx.beginFrame();
              var doneW = function () { IDE.gfx.endFrame(); };
              try {
                var r = S['mouseWheel'](evObj);
                if (r && r.then) { r.then(doneW, function (e) { doneW(); evErr(e); }); return; }
              } catch (e) { doneW(); evErr(e); return; }
              doneW();
            });
          } catch (e) { evErr(e); }
          if (drawName) {
            rt.hasLoop = true;
            // ВАЖНО: возвращаем промис draw — gfx ждёт завершения кадра.
            // Живые переменные (тур 17): значения — ТОЛЬКО в панели «Переменные»,
            // панель обновляется ТОЛЬКО при изменении значений (консоль не спамится).
            var prevVars = null, prevStr = {}, lastPanel = 0, panelDirty = false;
            var valStr = function (v) {   // значение списка/объекта → строка (мутации тоже видны)
              if (v === null || typeof v !== 'object') return null;
              /* тур 49 (предложение 3): гигантские списки не сериализуем вовсе —
                 раньше 16000-элементный lista stringify'лся ЦЕЛИКОМ (сотни КБ на
                 кадр), чтобы потом отброситься по проверке >2048 */
              if (Array.isArray(v) && v.length > 512) return null;
              /* тур 63: ЦИКЛИЧЕСКИЕ ссылки ловим replacer'ом с WeakMap — скетч
                 «эпидемия» (шарики: self.others = весь список balls) заставлял
                 JSON.stringify бросать после долгого обхода — десятки мс КАЖДЫЙ
                 кадр, fps падал втрое. Теперь цикл/повтор вырезается дёшево */
              if (typeof WeakMap === 'function') {
                var seen = new WeakMap();
                try {
                  var s3 = JSON.stringify(v, function (key2, val2) {
                    if (val2 !== null && typeof val2 === 'object') {
                      if (seen.has(val2)) return undefined;
                      seen.set(val2, 1);
                      if (Array.isArray(val2) && val2.length > 512) return '…[' + val2.length + ']';
                    }
                    return val2;
                  });
                  return (s3 && s3.length <= 2048) ? s3 : null;
                } catch (e4) { return null; }
              }
              try { var s2 = JSON.stringify(v); return (s2 && s2.length <= 2048) ? s2 : null; } catch (e3) { return null; }
            };
            // панель переменных: показать сразу после setup (не ждать первого изменения)
            snap();
            // тур 28: «Показывать значения переменных» (⚙) — для тяжёлых проектов/слабых ПК
            if (self.settings.varsPanel === false) IDE.ui.showVars(null, true);
            else IDE.ui.showVars(self.scopeSnap, true);
            IDE.gfx.startLoop(function () {
              var r = S[drawName]();
              var report = function (err) {
                if (runToken !== self._runToken) return;   // кадр старого запуска: панель/статус/stopLoop — мимо
                try {
                  /* тур 28: без панели — без диффа на каждый кадр (тяжёлые проекты/слабые ПК);
                     ошибку кадра обрабатываем ВСЁ РАННО (ниже, после try) */
                  if (self.settings.varsPanel !== false) {
                  var cur = snap();
                  var now = Date.now();
                  if (prevVars) {
                    /* тур 49 (предложение 3): и ДИФФ, и сериализация — только в темпе
                       обновления панели (≤8/с): раньше дифф гонялся каждый кадр,
                       сериализуя все объекты (esfera — сотни КБ JSON в кадр впустую).
                       «Грязный» флаг по-прежнему гарантирует показ последнего значения */
                    if (now - lastPanel > 120) {
                      var curStr = {}, keys = Object.keys(cur);
                      for (var si = 0; si < keys.length; si++) {
                        var sk = keys[si];
                        if (cur[sk] !== null && typeof cur[sk] === 'object') { var ss = valStr(cur[sk]); if (ss !== null) curStr[sk] = ss; }
                      }
                      var anyChanged = false;
                      for (var ki = 0; ki < keys.length; ki++) {
                        var k = keys[ki];
                        if (k.slice(0, 2) === '__' || !(k in prevVars)) continue;
                        if (typeof cur[k] === 'function') continue;
                        if (prevVars[k] !== cur[k] || (curStr[k] !== undefined && curStr[k] !== prevStr[k])) { anyChanged = true; break; }
                      }
                      if (anyChanged) panelDirty = true;
                      if (panelDirty) { lastPanel = now; panelDirty = false; IDE.ui.showVars(cur, false); }
                      prevStr = curStr;
                    }
                  }
                  prevVars = cur;
                  }   // конец «если панель включена»
                } catch (e2) {}
                if (err) { self.reportError(err); IDE.gfx.stopLoop(); IDE.ui.setRunState('idle'); }
              };
              if (r && typeof r.then === 'function') return r.then(function () { report(); }, function (e) { report(e); });
              report();
              return r;
            }, rt);
            IDE.ui.setRunState('anim'); // анимация: Стоп доступен
            IDE.ui.status('▶ ' + (IDE.i18n.lang === 'en' ? 'animation running' : 'анимация') + ' — ' + IDE.i18n.t('programDone') + ' ' + U.fmtTime(dt), 'ok');
          } else {
            IDE.ui.status('✓ ' + IDE.i18n.t('programDone') + ' ' + U.fmtTime(dt), 'ok');
            snap();
            if (self.settings.varsPanel === false) IDE.ui.showVars(null, true);   // тур 28
            else IDE.ui.showVars(self.scopeSnap, true);   // показать и активировать вкладку «Переменные»
          }
        };
        var setupDone = function () {
          if (runToken !== self._runToken) return;
          IDE.gfx.endFrame(); afterSetup();
        };
        try {
          IDE.gfx.beginFrame();
          var setupP = setupName ? S[setupName]() : null;
        } catch (e) { IDE.gfx.endFrame(); self.reportError(e); return; }
        if (setupP && typeof setupP.then === 'function') setupP.then(setupDone, function (e) {
          if (runToken !== self._runToken) return;
          // ошибка внутри setup(): сообщить и остановить (раньше молча глоталась)
          IDE.gfx.endFrame();
          self.state.running = false;
          IDE.ui.setRunState('idle');
          IDE.gfx.stopLoop();
          self.reportError(e);
        });
        else setupDone();
      };

      // 2-3) кодогенерация + выполнение (с отладкой AGENT 4)
      var compiled = null;
      try {
        if (nativeMode) {
          compiled = this.compileFor({ body: [] }); // только для имён API
          var result = lang.runNative(src, rt, S, compiled);
          if (result && typeof result.then === 'function') {
            result.then(finish, function (e) {
              if (runToken !== self._runToken) return;
              self.state.running = false; IDE.ui.setRunState('idle'); self.reportError(e);
            });
          } else finish();
          return;
        }
        compiled = this.compileFor(ast);
        if (compiled.sync && !rt.noPromise) rt.noPromise = true;   /* тур 49: синхронная программа — синхронный стоп Esc */
        var fn = compiled.factory.apply(null, [S, rt].concat(compiled.values));
        var pr = fn();
        if (pr && typeof pr.then === 'function') {
          pr.then(finish, function (e) {
            if (runToken !== self._runToken) return;   // StopSignal старого запуска
            self.state.running = false;
            IDE.ui.setRunState('idle');
            self.reportError(e);
          });
        } else finish();
      } catch (e) {
        this.state.running = false;
        IDE.ui.setRunState('idle');
        this.reportError(e);
      }
    },
    _stepRequested: false,
    _runToken: 0,     // тур 24: токен запуска — см. run()
    stop: function (silent) {
      this._stepRequested = false;
      IDE.gfx.stopLoop();
      IDE.ui.cancelAwaiting();
      if (this.rt) this.rt.stop();
      if (this.state.running || !silent) {
        this.state.running = false;
        IDE.ui.setRunState('idle');
        if (!silent) {
          IDE.ui.consoleWrite('■ ' + IDE.i18n.t('programStopped') + ' (' + IDE.i18n.t('stoppedByUser') + ')', 'warn');
          IDE.ui.status('■ ' + IDE.i18n.t('programStopped'), '');
        }
      }
    },

    /* ================= ОШИБКИ (AGENT 4) ================= */
    reportParseError: function (e) {
      /* тур 56: ошибки разбираются по объединённой программе (не только по
         активной вкладке); строки переводятся в файлы ниже, в reportParseErrors */
      /* тур 30: единая точка — собираем ВСЕ ошибки (паник-восстановление),
         а не только первую; печать в консоль с группировкой по типам */
      this.reportParseErrors(this.collectDiagnostics(this.programText(), this.state.lang) || []);
      /* тур 43 (жалоба «не запускаются даже простые примеры»): синтаксис не
         разобрался — а код похож на ДРУГОЙ язык (java-скетч при python)?
         Первая же подсказка экономит пользователю разбор 19 ошибок. */
      try {
        var guessedL = this.guessLang(IDE.editor.getText());
        if (guessedL && guessedL !== this.state.lang) {
          var enL = IDE.i18n.lang === 'en', selfL = this;
          IDE.ui.consoleWrite(IDE.errors.format('warning', null, null, enL
            ? 'The code looks like ' + IDE.langs[guessedL].label + ' — the language is probably wrong. Switch the editor language and run again.'
            : 'Код похож на язык «' + IDE.langs[guessedL].label + '» — вероятно, выбран неверный язык. Переключите язык редактора и запустите снова.'), 'warn');
        }
      } catch (eG) {}
    },
    /** тур 30: печать всех синтаксических ошибок в консоль — по одной строке
        на ошибку, с числом в итоге (как компиляторы школьных сред).
        тур 31: показываем первые 10, в итоге — общее число найденных */
    reportParseErrors: function (list) {
      var en = IDE.i18n.lang === 'en';
      var total = (list || []).length;
      var self = this;
      /* тур 56: строка объединённой программы → (вкладка, строка);
         первая ошибка открывает свою вкладку — markError/gotoLine попадают
         в показанный редактором файл */
      var origList = (list || []).slice(0, 10);
      var locs = origList.map(function (er) { return self.mapRunLine(er.line); });
      list = origList.map(function (er, i) {
        var loc = locs[i];
        if (!loc) return er;
        return { line: loc.line || er.line, col: er.col, msg: (loc.tab ? '[' + loc.tab + '] ' : '') + er.msg, hint: er.hint };
      });
      if (locs.length && locs[0] && locs[0].tab && locs[0].tab !== (this.state.activeTab || null))
        this.tabSwitch(locs[0].tab);
      list.forEach(function (er) {
        IDE.ui.consoleWrite(IDE.errors.format('syntax', er.line, er.col, er.msg), 'err', true);
        if (er.hint) IDE.ui.consoleWrite(IDE.errors.hintLine(er.hint), 'warn', true);
      });
      var l0 = list.length ? (list[0].line || 0) : 0;
      IDE.editor.markError(l0);
      if (l0) IDE.editor.gotoLine(l0);
      if (total > 10)
        IDE.ui.consoleWrite('── ' + (en ? 'Found errors: ' : 'Найдено ошибок: ') + total +
          '. ' + (en ? 'Showing the first 10. Fix them and run again.' : 'Показаны первые 10. Исправьте их и запустите снова.'), 'warn', true);
      else
        IDE.ui.consoleWrite('── ' + (en ? 'Syntax errors: ' : 'Ошибок синтаксиса: ') + total +
          (en ? '. Fix them and run again.' : '. Исправьте и запустите снова.'), 'warn', true);
      IDE.ui.status('✗ ' + IDE.i18n.t('errParse') + (total > 1 ? ': ' + total : (l0 ? ': строка ' + l0 : '')), 'err');
    },

    /* ── тур 30: сбор ВСЕХ синтаксических ошибок ──
     * Парсеры бросают первое исключение. Идея — как в компиляторах: после ошибки
     * вырезаем ТОЛЬКО сломанный оператор (строку с ошибкой; для открывающей
     * блок строки — вместе с телом блока до дедента) и парсим остаток.
     * Префикс и суффикс программы сохраняются (структура begin/end, {…},
     * алг/нач/кон не рушится — иначе каскад мусорных ошибок). Карта строк
     * map[] хранит исходные номера. Каждый шаг обязан прогрессироваться
     * (строка ошибки строго ниже предыдущей), иначе стоп. Каскадные классы
     * (незакрытые скобки/строки) вырезанием не лечатся — на первой останавливаемся. */
    collectDiagnostics: function (src, langId) {
      var lang = IDE.langs[langId];
      if (src === undefined || src === null) src = IDE.editor.getText();
      var errors = [], seen = {}, self = this;
      if (!lang || !src || !src.trim()) return errors;
      var lines = src.split('\n');
      var map = [];                                  // map[i] = исходная строка lines[i]
      for (var m0 = 0; m0 < lines.length; m0++) map.push(m0 + 1);
      var lastOrig = 0, lastShown = 0, guard = 0;
      /* тур 31: собираем все ошибки без лимита показа (защита от каскадов —
         прогресс и дедуп ниже; guard ограничивает лишь число итераций вырезания) */
      while (guard++ < 80 && errors.length < 50) {
        var e = null;
        try { lang.parse(lines.join('\n')); break; } catch (ex) { e = ex; }
        var lineRest = (e && e.line) || 0;
        var orig = (lineRest && map[lineRest - 1]) || 0;
        var rec = self.attribParseError(e, src, orig);
        // прогресс обязателен: атрибутированная ошибка строго ниже предыдущей
        // (тур 34: строка СПЕТЫКАНИЯ может совпадать у разных корней — сравниваем rec.line)
        if (rec.line && rec.line <= lastShown) break;
        if (!/не закрыта|not closed/.test(rec.msg) && orig && orig <= lastOrig) break;
        var key = rec.line + '|' + rec.msg;
        if (seen[key]) break;
        seen[key] = 1;
        errors.push(rec);
        lastOrig = orig || lastOrig;
        lastShown = Math.max(lastShown, rec.line || 0);
        if (/Незакрыт/.test(rec.msg)) break;   // каскадный класс
        /* тур 31 (аудит №36): ошибка атрибутирована к ОТКРЫВАЮЩЕЙ скобке.
           тур 34: незакрытых скобок может быть НЕСКОЛЬКО (по одной на оператор) —
           вырезаем оператор открывателя (строку спотыкания оставляем: там уже
           следующий оператор, возможно, со своей ошибкой) и продолжаем сбор */
        if (/не закрыта|not closed/.test(rec.msg)) {
          var opL = Math.max(1, (rec.line || lineRest));
          var from = Math.min(opL, lineRest) - 1, to = Math.max(opL, lineRest) - 1;
          if (to <= from) to = from + 1;              // открыватель = спотыкание → режем её
          if (to > lines.length) to = lines.length;
          lines.splice(from, to - from);
          map.splice(from, to - from);
          if (!lines.length || !lines.join('\n').trim()) break;
          continue;
        }
        if (!lineRest || lineRest > lines.length) break;
        var cut = self.recoverCut(lines, lineRest, langId);
        if (cut === null || cut === undefined || cut <= lineRest - 1) break;
        lines.splice(lineRest - 1, cut - (lineRest - 1));   // вырезаем сломанный оператор
        map.splice(lineRest - 1, cut - (lineRest - 1));
        if (!lines.length || !lines.join('\n').trim()) break;
      }
      return errors;
    },
    /** атрибуция ошибки: «Ожидалось «)»/«]»/«}»» → строка ОТКРЫВАЮЩЕЙ скобки
        (ошибка указывала на строку ниже, где разбор споткнулся, — частая жалоба
        на неверную строку во всплывающей ошибке и предупреждении сверху) */
    attribParseError: function (e, src, origLine) {
      var line = (origLine !== undefined && origLine !== null) ? origLine : ((e && e.line) || 0);
      var col = (e && e.col) || 0;
      var msg = String((e && e.msg) || e || ''), hint = (e && e.hint) || '';
      if (/Ожидалось «[)\]}]»/.test(msg)) {
        var op = findUnmatchedOpener(src, line, col, this.state.lang);
        if (op) {
          msg += (IDE.i18n.lang === 'en' ? ' — the bracket opened here is not closed' : ' — скобка, открытая здесь, не закрыта');
          hint = hint ? (hint + ' ') : '';
          hint += (IDE.i18n.lang === 'en'
            ? 'Close the bracket opened in line ' + op.line + '.'
            : 'Закройте скобку, открытую в строке ' + op.line + '.');
          line = op.line; col = op.col;
        }
      }
      return { line: line, col: col, msg: msg, hint: hint };
    },
    /** до какого индекса вырезать (исключительно): сломанная строка + тело блока,
        если строка открывает блок; иначе — только сама строка */
    recoverCut: function (lines, errLine, langId) {
      var L = lines.length;
      var broken = lines[errLine - 1] || '';
      var ind = (broken.match(/^[ \t]*/) || [''])[0].length;
      // строка открывает блок → вырезаем и тело блока (до строки с отступом <= )
      if (opensBlockLine(langId, broken)) {
        for (var j = errLine; j < L; j++) {
          var lj = lines[j];
          if (!lj.trim() || isCommentLine(langId, lj)) continue;
          var ij = (lj.match(/^[ \t]*/) || [''])[0].length;
          if (ij > ind) continue;
          return j;
        }
        return L;
      }
      // прочее: вырезаем одну строку с ошибкой
      return errLine;
    },

    /* ── Живая проверка при наборе (заимствовано у WebProcessing Studio) ──
     * Парсит текущий код без запуска: синтаксическая ошибка → баннер + строка,
     * иначе — смысловые предупреждения линтера. Не мешает запуску. */
    setErrBanner: function (html, kind) {
      var b = IDE.utils.qs('#errBanner'), t = IDE.utils.qs('#errBannerText');
      if (!b || !t) return;
      if (!html) { b.className = ''; t.innerHTML = ''; return; }
      if (this._bannerDismissed) return;   // пользователь скрыл баннер — до следующего запуска
      b.className = 'show' + (kind === 'warn' ? ' warn' : '');
      t.innerHTML = html;
    },
    /* ── тур 31, задание 12: статический анализ переменных (до запуска) ──
       Извлечение объявлений из AST БЕЗ исполнения: присваивания, for-переменные,
       объявления (var-секции Pascal, «Перем» 1С → globaldecl). Внутрь функций и
       классов не заходим — их локальные переменные не глобальные; вложенные
       блоки if/while/for на верхнем уровне обходятся (там присваивания глобальны). */
    staticVarNames: function (ast) {
      var names = [], seen = {};
      function add(n) {
        if (!n || typeof n !== 'string') return;
        if (n.slice(0, 2) === '__' || seen[n]) return;
        seen[n] = 1; names.push(n);
      }
      function walkStmt(st) {
        if (!st || typeof st !== 'object') return;
        if (Array.isArray(st)) { st.forEach(walkStmt); return; }
        if (st.k === 'func' || st.k === 'class') return;
        if (st.k === 'var' || st.k === 'assign') add(st.name);
        if (st.k === 'forrange' || st.k === 'forin') add(st.name);
        if (st.k === 'globaldecl' && st.names) st.names.forEach(add);
        ['body', 'then', 'els', 'orelse'].forEach(function (k) {
          if (st[k] && typeof st[k] === 'object') {
            if (Array.isArray(st[k])) st[k].forEach(walkStmt);
            else walkStmt(st[k]);
          }
        });
      }
      walkStmt((ast && ast.body) || []);
      return names;
    },
    /** Панель «Переменные» до запуска: объявления с пометкой «(не инициализирована)».
        После запуска панели живут реальные значения (тур 17) — статика не мешает. */
    updateStaticVars: function () {
      if (this.settings.varsPanel === false) return;
      if (this.S) return;                       // программа уже запускалась — живые значения
      var src = '';
      try { src = IDE.editor.getText(); } catch (e) { return; }
      var lang = IDE.langs[this.state.lang];
      if (!lang || !src || !src.trim()) return;
      var ast;
      try { ast = lang.parse(src); } catch (e) { return; }   // битый синтаксис — панель не трогаем
      IDE.ui.showVarsStatic(this.staticVarNames(ast));
    },

    liveCheck: function () {
      var lang = IDE.langs[this.state.lang];
      if (!lang) { this.setErrBanner(null); return; }
      /* тур 56: проверяется ПРОГРАММА ЦЕЛИКОМ (главный файл + код-вкладки);
         строки ошибок отображаются с именем файла, markError — только
         для ошибок в АКТИВНОЙ вкладке (редактор показывает её) */
      var mp = this.hasTabs() ? this.mergedProgram() : null;
      var src = mp ? mp.text : IDE.editor.getText();
      if (!src.trim()) { IDE.editor.markError(0); this.setErrBanner(null); return; }
      var en = IDE.i18n.lang === 'en';
      var self = this;
      var locOf = function (line) { return mp ? (mp.map[line - 1] || null) : { tab: null, line: line }; };
      var inActive = function (loc) {
        if (!loc) return false;
        return (loc.tab || null) === (self.state.activeTab || null);
      };
      var fileTag = function (loc) {
        return (loc && loc.tab) ? (en ? ' [' + loc.tab + ', line ' + loc.line + '] ' : ' [' + loc.tab + ', строка ' + loc.line + '] ') : '';
      };
      var nActive = 0;
      try { nActive = IDE.editor.getText().split('\n').length; } catch (eA) {}
      // 1) синтаксис: тур 30 — собираем ВСЕ ошибки, показываем первую + счётчик
      var errs = this.collectDiagnostics(src, this.state.lang);
      var nLines = src.split(/\n/).length;
      var first = null;
      for (var i = 0; i < errs.length; i++) {
        var msgI = String(errs[i].msg || '');
        // толерантность к набору (canon: tree-sitter error recovery):
        // «незавершённые» ошибки на последней строке не показываем, пока печатают
        var midTyping = (errs[i].line >= nLines) &&
          /конец строки|конец файла|конец программы|Ожидался блок/.test(msgI);
        /* тур 56: незавершённая строка в АКТИВНОЙ вкладке тоже не мешает набору */
        var locI = locOf(errs[i].line);
        if (!midTyping && mp && inActive(locI) && locI.line >= nActive &&
          /конец строки|конец файла|конец программы|Ожидался блок/.test(msgI)) midTyping = true;
        if (!midTyping) { first = errs[i]; break; }
      }
      if (first) {
        var loc = locOf(first.line);
        if (inActive(loc)) IDE.editor.markError(loc ? loc.line : first.line);
        this.setErrBanner(
          fileTag(loc) +
          ((loc && loc.line) ? ((en ? 'Line ' + loc.line + ': <b>' : 'Строка ' + loc.line + ': <b>') + IDE.utils.esc(first.msg) + '</b>')
            : '<b>' + IDE.utils.esc(first.msg) + '</b>') +
          (first.hint ? '<br>💡 ' + IDE.utils.esc(first.hint) : '') +
          (errs.length > 1
            ? (en ? '<br>…and ' + (errs.length - 1) + ' more error(s)' : '<br>…и ещё ошибок: ' + (errs.length - 1))
            : ''), 'err');
        return;
      }
      if (!mp || !this.state.activeTab) IDE.editor.markError(0);
      // 2) смысловые предупреждения (первое показывается в баннере)
      var w = this.getLintWarnings(src, this.state.lang);
      if (w.length) {
        var locW = locOf(w[0].line);
        this.setErrBanner(
          fileTag(locW) +
          ((locW && locW.line) ? ((en ? 'Line ' + locW.line + ': ' : 'Строка ' + locW.line + ': ')) : '') +
          IDE.utils.esc(w[0].msg) +
          (w.length > 1 ? (en ? ' (+' + (w.length - 1) + ' more)' : ' (и ещё ' + (w.length - 1) + ')') : ''), 'warn');
      } else {
        this.setErrBanner(null);
      }
    },
    /** тур 30: все предупреждения линтера — единый конвейер для баннера и консоли */
    getLintWarnings: function (src, langId, ast) {
      var lang = IDE.langs[langId];
      if (!lang) return [];
      /* тур 34: apiNames заполняется при первой КОМПИЛЯЦИИ (makeAPI из кодгена),
         а линт идёт до неё — на свежей странице любая функция казалась
         «неопределённой» (size, background, fill…). Заполняем заранее. */
      if (!IDE.rt.apiNames.length) { try { IDE.rt.makeAPI(); } catch (eA) {} }
      var w = this.lintRules(src, langId);
      try { w = w.concat(this.lintUnknownCalls(ast || lang.parse(src))); } catch (e2) {}
      /* тур 41 (задание 1): while внутри draw() — дети забывают, что draw()
         сам по себе бесконечный цикл; вечный while внутри останавливает кадры */
      try { w = w.concat(this.lintWhileInDraw(ast || lang.parse(src))); } catch (e5) {}
      /* тур 51 (аудит, агент A): КуМИР — вызов функции с рез-параметром внутри
         ВЫРАЖЕНИЯ (вывод f(a, b), условие…) не копирует рез-значения: копирование
         работает только для вызова-оператора и присваивания */
      if (langId === 'kumir') { try { w = w.concat(this.lintResInExpr(ast || lang.parse(src))); } catch (e6) {} }
      try {
        var ast4 = ast || lang.parse(src);
        var hasSize = false, hasGfx = false;
        (function walk(st) {
          if (!st || typeof st !== 'object') return;
          if (Array.isArray(st)) { st.forEach(walk); return; }
          if (st.k === 'call') {
            var n = String(st.name || '').toLowerCase();
            if (n === 'size' || n === 'setcanvassize') hasSize = true;
            if (n === 'fullscreen') hasSize = true;   // тур 27: fullScreen() тоже задаёт размер холста
            if (/^(ellipse|rect|circle|line|point|triangle|quad|background|box|sphere|text)$/.test(n)) hasGfx = true;
          }
          for (var k4 in st) { if (st[k4] && typeof st[k4] === 'object') walk(st[k4]); }
        })(ast4.body || []);
        if (hasGfx && !hasSize && !w.length) {
          w.push({ line: 0, msg: IDE.i18n.lang === 'en'
            ? 'No size() call: the canvas stays 100×100 (Processing default) — add size(width, height) in setup().'
            : 'Нет вызова size(): холст останется 100×100 (как в Processing по умолчанию) — добавьте size(ширина, высота) в setup().' });
        }
      } catch (e4) {}
      return w;
    },
    /** тур 41 (задание 1): while/do..while внутри draw() — предупреждение.
     *  draw() и так вызывается бесконечно (~60 кадров/с): вечный while внутри
     *  него останавливает кадры и «замораживает» окно. Точки входа — те же
     *  имена, что в кодегене: draw / Рисование (без учёта регистра). */
    lintWhileInDraw: function (ast) {
      var en = IDE.i18n.lang === 'en';
      var found = [];
      var DRAW = { draw: 1, 'рисование': 1 };
      (function walk(st, inDraw) {
        if (!st || typeof st !== 'object') return;
        if (Array.isArray(st)) { for (var i = 0; i < st.length; i++) walk(st[i], inDraw); return; }
        var now = inDraw;
        if (st.k === 'func' && DRAW[String(st.name || '').toLowerCase()]) now = true;
        if (now && (st.k === 'while' || st.k === 'dowhile') && found.length < 3)
          found.push({ line: st.line || 0 });
        for (var k in st) { if (st[k] && typeof st[k] === 'object') walk(st[k], now); }
      })(ast && ast.body, false);
      return found.map(function (f) {
        return { line: f.line, msg: en
          ? 'while inside draw(): draw() is already an infinite loop (~60 frames/s). An endless while inside it stops the frames and freezes the window — check the condition with if and change a state variable each frame.'
          : 'while внутри draw(): draw() и так бесконечный цикл (~60 кадров/с). Вечный while внутри него останавливает кадры и «замораживает» окно — проверяйте условие через if и меняйте переменную-состояние каждый кадр.' };
      });
    },

    /** Вызовы несуществующих функций: проход AST, подсказка похожего имени API */
    lintUnknownCalls: function (ast) {
      var en = IDE.i18n.lang === 'en';
      var known = {};
      (IDE.rt.apiNames || []).forEach(function (n) { known[n.toLowerCase()] = true; });
      (IDE.rt.LIVE_NAMES || []).forEach(function (n) { known[n.toLowerCase()] = true; });
      // встроенные имена парсеров (не в apiNames)
      ['range', 'float', 'bool', 'sum', 'input', 'print', 'int', 'str', 'len'].forEach(function (n) { known[n] = true; });
      var assigned = {};
      var calls = [];
      function walkExpr(e) {
        if (!e || typeof e !== 'object') return;
        if (e.k === 'call') {
          calls.push(e);
          (e.args || []).forEach(walkExpr);
          return;
        }
        ['e', 'left', 'right', 'l', 'r', 'cond', 'a', 'b', 'then', 'els', 'obj', 'value', 'index', 'base'].forEach(function (k) { if (e[k]) walkExpr(e[k]); });
        (e.args || []).forEach(walkExpr);
        (e.items || []).forEach(walkExpr);
        (e.props || []).forEach(function (pr) { walkExpr(pr.val); });
      }
      function walkStmt(st) {
        if (!st || typeof st !== 'object') return;
        if (st.k === 'var' || st.k === 'assign') { if (st.name) assigned[String(st.name).toLowerCase()] = true; }
        if (st.k === 'forrange' || st.k === 'forin') { if (st.name) assigned[String(st.name).toLowerCase()] = true; }
        if (st.k === 'func' || st.k === 'class') { if (st.name) assigned[String(st.name).toLowerCase()] = true; }
        if (st.k === 'globaldecl' && st.names) st.names.forEach(function (n2) { assigned[String(n2).toLowerCase()] = true; });
        ['value', 'cond', 'index', 'init', 'step', 'ret'].forEach(function (k) { if (st[k]) walkExpr(st[k]); });
        (st.args || []).forEach(walkExpr);
        ['body', 'then', 'els', 'children', 'init'].forEach(function (k) {
          if (st[k] && typeof st[k] === 'object' && typeof st[k].length === 'number') st[k].forEach(walkStmt);
          else if (st[k] && st[k].body) st[k].body.forEach(walkStmt);
        });
        if (st.e) walkExpr(st.e);
        if (st.methods && st.methods.length) st.methods.forEach(function (m2) { walkStmt(m2); });
      }
      ((ast && ast.body) || []).forEach(walkStmt);
      var found = [];
      calls.forEach(function (e) {
        var nm = String(e.name || '');
        if (!nm || known[nm.toLowerCase()] || assigned[nm.toLowerCase()]) return;
        /* тур 31: __pyadd__/__pymul__/__pylist__ — ВНУТРЕННИЕ хелперы python-парсера
           (семантика + и * для списков/строк), не пользовательские функции */
        if (/^__/.test(nm)) return;
        for (var i = 0; i < found.length; i++) if (found[i].name === nm) return;
        var near = IDE.rt.suggestName(nm);
        found.push({
          name: nm, line: e.line || 0,
          msg: (en ? 'Function "' + nm + '" is not defined' : 'Функция «' + nm + '» не определена') +
            (near ? (en ? ' — did you mean "' + near + '"?' : ' — возможно, имелась в виду «' + near + '»?')
                  : (en ? ' — check the spelling (list in Help, F1).' : ' — проверьте написание (список — в Справке, F1).'))
        });
      });
      /* тур 34: показываем все неизвестные вызовы (было 3) — «все ошибки после запуска» */
      return found.slice(0, 10).map(function (f) { return { line: f.line, msg: f.msg }; });
    },

    /** тур 35: позиция «:» верхнего уровня (вне скобок/квадратных скобок) —
        для однострочных «if cond: stmt»; −1, если такого нет */
    topLevelColon: function (t) {
      var d = 0;
      for (var i = 0; i < t.length; i++) {
        var ch = t.charAt(i);
        if (ch === '(' || ch === '[' || ch === '{') d++;
        else if (ch === ')' || ch === ']' || ch === '}') d--;
        else if (ch === ':' && d <= 0) return i;
      }
      return -1;
    },
    /** тур 51 (аудит): КуМИР — рез-вызов внутри выражения не копирует рез-значения */
    lintResInExpr: function (ast) {
      var found = [];
      var resFn = {};   // имя → число рез-параметров
      (function scanF(x) {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) { x.forEach(scanF); return; }
        if (x.k === 'func' && x.params) {
          var nR = x.params.filter(function (pp) { return pp && typeof pp === 'object' && pp.res; }).length;
          if (nR) resFn[x.name] = nR;
        }
        Object.keys(x).forEach(function (key) { if (key !== 'line' && key !== 'col') scanF(x[key]); });
      })(ast && ast.body);
      if (!Object.keys(resFn).length) return found;
      function hasResCall(e) {
        if (!e || typeof e !== 'object') return false;
        if (Array.isArray(e)) return e.some(hasResCall);
        if (e.k === 'call' && resFn[e.name]) return true;
        return Object.keys(e).some(function (key) {
          return key !== 'line' && key !== 'col' && e[key] && typeof e[key] === 'object' && hasResCall(e[key]);
        });
      }
      (function scanS(x) {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) { x.forEach(scanS); return; }
        if (x.k === 'expr' && x.e && x.e.k === 'call' && resFn[x.e.name]) return;   // вызов-оператор: ок
        if ((x.k === 'var' || x.k === 'assign') && x.value && x.value.k === 'call' && resFn[x.value.name] && !x.index) return;   // присваивание: ок
        // в любом другом месте: обходим выражения на поиск рез-вызова
        Object.keys(x).forEach(function (key) {
          if (key === 'line' || key === 'col' || key === 'body' || key === 'then' || key === 'else' || key === 'elifs') return;
          var v = x[key];
          if (v && typeof v === 'object' && hasResCall(v)) {
            var fn = (x.k === 'print' ? 'вывод' : 'выражении');
            found.push({ line: x.line || 0, msg: IDE.i18n.lang === 'en'
              ? 'A call with рез-parameters inside ' + fn + ' does not copy рез-values back — use a standalone call or an assignment.'
              : 'Вызов с рез-параметрами внутри ' + fn + ' не копирует значения обратно — используйте отдельный вызов-оператор или присваивание.' });
          }
        });
        Object.keys(x).forEach(function (key) { if (key !== 'line' && key !== 'col') scanS(x[key]); });
      })(ast && ast.body);
      return found;
    },
    /** Типовые смысловые ошибки: [{line, msg}] (первое показывается в баннере) */
    lintRules: function (src, langId) {
      var found = [];
      var lines = src.split('\n');
      var en = IDE.i18n.lang === 'en';
      /* тур 31, задание 4: ${} в шаблонных строках JS не парсится (остаётся
         литералом) — предупреждение с подсказкой замены */
      if (langId === 'javascript') {
        var reT = /`[^`]*\$\{/g, mT;
        while ((mT = reT.exec(src)) && found.length < 3) {
          var lnT = src.slice(0, mT.index).split('\n').length;
          found.push({ line: lnT, msg: en
            ? 'Template strings with ${} are not supported — the text stays literal. Use concatenation ("str " + var) or Python f-strings.'
            : 'Шаблонные строки с ${} не поддерживаются — текст останется литеральным. Используйте конкатенацию ("строка " + x) или Python f-строки.' });
        }
      }
      /* тур 31 (аудит №30-32): содержимое строковых литералов НЕ участвует в
         линте — раньше «if s == "a=b"» ловило «= внутри строки», «:=» в строке
         давало ложное предупреждение, а «//» в URL ("http://…") обрезал строку
         как комментарий. Кавычки оставляем, содержимое → пробелы (длина и
         номера строк сохраняются). */
      var stripLits = function (t) {
        var out = '', i2 = 0;
        while (i2 < t.length) {
          var c2 = t.charAt(i2);
          if (c2 === '"' || c2 === "'" || c2 === '`') {
            out += c2; i2++;
            while (i2 < t.length && t.charAt(i2) !== c2) {
              if (t.charAt(i2) === '\\' && i2 + 1 < t.length) { out += '  '; i2 += 2; continue; }
              out += ' '; i2++;
            }
            if (i2 < t.length) { out += c2; i2++; }
            continue;
          }
          out += c2; i2++;
        }
        return out;
      };
      for (var i = 0; i < lines.length && found.length < 3; i++) {
        var t = lines[i];
        /* комментарии ищем в строке БЕЗ литералов (// внутри URL не комментарий) */
        var tl = stripLits(t);
        var hash = tl.indexOf('#'), slash = tl.indexOf('//');
        if (hash >= 0) { t = t.slice(0, hash); tl = tl.slice(0, hash); }
        // «//» — комментарий только в C-подобных и Pascal; в Python/КуМИР это оператор (10 // 2)
        if (slash >= 0 && langId !== 'python' && langId !== 'kumir') { t = t.slice(0, slash); tl = tl.slice(0, slash); }
        t = t.trim(); tl = tl.trim();
        if (!t) continue;
        t = tl;   /* дальше проверяем паттерны по строке без содержимого литералов */
        var n = i + 1;
        /* 1. «=» вместо «==» в условии. Тур 39 (жалоба): наличие «=» в СТРОКЕ
           с if — не доказательство: «if (a[i] > m) m = a[i];» — присваивание в
           ТЕЛЕ, не в условии. Предупреждение — только когда одиночный «=» стоит
           ВНУТРИ КРУГЛЫХ СКОБОК условия (C-подобные) либо МЕЖДУ if и «:» (python).
           Pascal/КуМИР/1С исключены: у них «=» — законное сравнение. */
        if (/^(if|while|elif)\b/.test(t) && langId !== 'pascal' && langId !== 'kumir' && langId !== 'onesc') {
          var cond = null;
          if (langId === 'python') {
            var ci2 = IDE.app.topLevelColon(t);
            if (ci2 >= 0) cond = t.slice(/^(if|elif|while)\s*/i.exec(t)[0].length, ci2);
          } else {
            var mmL = /^(?:if|while|elif)\s*\(/.exec(t);
            if (mmL) {
              var dep = 1, jj = mmL[0].length;
              while (jj < t.length && dep > 0) {
                if (t[jj] === '(') dep++;
                else if (t[jj] === ')') dep--;
                jj++;
              }
              if (dep === 0) cond = t.slice(mmL[0].length, jj - 1);   // строго внутри парных скобок
            }
          }
          if (cond && /[^=!<>+\-*/%&|^]=[^=]/.test(cond) && !/:=/.test(t))
            found.push({ line: n, msg: en
              ? 'Assignment «=» used in a condition — did you mean «==» (comparison)?'
              : 'В условии используется присваивание «=» — возможно, имелось в виду сравнение «==».' });
        }
        // 2. Python: пропущено двоеточие в конце заголовка
        /* тур 35: двоеточие может стоять в СЕРЕДИНЕ строки — однострочный блок
           «if x < 0: x = 0» корректен; ругаемся только если «:» нет вовсе */
        if (langId === 'python' && /^(if|elif|else|for|while|def|class)\b/.test(t) && IDE.app.topLevelColon(t) < 0 && !/#/.test(lines[i]))
          found.push({ line: n, msg: en
            ? 'Missing colon «:» at the end of the line — required in Python after if/def/for/while.'
            : 'Пропущено двоеточие «:» в конце строки — в Python после if/def/for/while оно обязательно.' });
        // 3. Python: print без скобок (python2-стиль)
        if (langId === 'python' && /^print\s+[^(\s=]/.test(t))
          found.push({ line: n, msg: en
            ? 'print without parentheses — use print(...).'
            : 'print без скобок — используйте print(...).' });
        // 4. JS/Java/C: «==» вместо «:=»—нет; зато частая ошибка «;» после if(...)
        if ((langId === 'javascript' || langId === 'java' || langId === 'c') && /^\)\s*;?\s*$/.test(t))
          found.push({ line: n, msg: en
            ? 'Stray «)» — an unbalanced parenthesis from a previous line.'
            : 'Лишняя «)» — незакрытая скобка с предыдущей строки.' });
        // 5. Pascal: := в условии if (часто путают с =)
        if (langId === 'pascal' && /^if\b/i.test(t) && /:=/.test(t))
          found.push({ line: n, msg: en
            ? '«:=» (assignment) inside if — use «=» to compare in Pascal.'
            : 'В условии if используется «:=» (присваивание) — для сравнения в Pascal нужен «=».' });
        // 6. КуМИР: незакрытая кавычка в выводе — быстро проверим баланс
        if (langId === 'kumir' && /^вывод/.test(t)) {
          var q = (t.match(/"/g) || []).length;
          if (q % 2) found.push({ line: n, msg: en
            ? 'Odd number of quotes in вывод — a string is not closed.'
            : 'Нечётное число кавычек в выводе — строка не закрыта.' });
        }
      }
      return found;
    },

    reportError: function (e) {
      var info = IDE.rt.friendly(e);
      /* тур 56: строка ошибки из объединённой программы → вкладка + строка */
      var loc56 = this.mapRunLine(info && info.line);
      if (loc56) {
        if (loc56.tab && loc56.tab !== (this.state.activeTab || null)) this.tabSwitch(loc56.tab);
        if (loc56.line) info.line = loc56.line;
        if (loc56.tab) info.message = '[' + loc56.tab + '] ' + info.message;
      }
      if (info.kind === 'stop') {
        IDE.ui.consoleWrite('■ ' + IDE.i18n.t('programStopped'), 'warn');
        return;
      }
      // 💡 частый случай: переменная присваивается внутри setup()/функции без global
      var mU = /^Переменная «(.+?)» не определена|^Variable "(.+?)" is not defined/.exec(info.message);
      if (mU && this.state.lang === 'python') {
        var vn = mU[1] || mU[2];
        // послочный разбор (без динамических RegExp): «x = …» ВНУТРИ def
        // (присваивание в теле цикла/if на верхнем уровне глобально — global не нужен)
        var lines = (this.programText() || '').split('\n');   /* тур 56: вся программа */
        var inFn = false, hasGlobal = false;
        var wordCh = /[A-Za-z0-9_\u0410-\u042f\u0401\u0430-\u044f\u0451]/;
        var defInd = [];   // отступы открытых def-блоков
        for (var li = 0; li < lines.length; li++) {
          var ln = lines[li];
          if (/^[ \t]*global\b/.test(ln) && ln.indexOf(vn) >= 0) { hasGlobal = true; continue; }
          var indM = /^[ \t]*/.exec(ln); var ind2 = indM ? indM[0].length : 0;
          while (defInd.length && ind2 <= defInd[defInd.length - 1]) defInd.pop();   // блок закрылся
          if (/^[ \t]*def\b/.test(ln)) { defInd.push(ind2); continue; }
          if (!defInd.length) continue;                                    // вне def — присваивание глобально
          if (!/^[ \t]+\S/.test(ln) || /^[ \t]*#/.test(ln)) continue;
          var eq = ln.indexOf('=');
          if (eq <= 0 || ln.charAt(eq + 1) === '=') continue;              // «==» — сравнение
          if ('=<>!'.indexOf(ln.charAt(eq - 1)) >= 0) continue;            // «<=», «!=» …
          var head = ln.slice(0, eq).trim().replace(/[\s\[\(].*$/, '');  // «x», «x[0]», «x +» → x
          if (head.indexOf(vn) === 0 && !wordCh.test(head.charAt(vn.length))) inFn = true;
        }
        if (inFn && !hasGlobal) {
          var hG = IDE.i18n.lang === 'en'
            ? 'It seems "' + vn + '" is assigned inside a function (e.g. setup) — add "global ' + vn + '" at the top of that function so draw() can see it'
            : 'Похоже, «' + vn + '» присваивается внутри функции (например, в setup) — добавьте строку global ' + vn + ' в начале этой функции, чтобы её было видно в draw()';
          info.hint = info.hint ? hG + ' ' + info.hint : hG;
        }
      }
      // тур 27: подсказки «переменная не определена» для остальных языков —
      // правила объявления (парадигмы школьных языков); тур 31: таблица в ERROR_MAP
      if (mU && this.state.lang !== 'python') {
        var vn2 = mU[1] || mU[2];
        var dH = IDE.errors.declHint(vn2, this.state.lang);
        if (dH) info.hint = info.hint ? dH + ' ' + info.hint : dH;
      }
      IDE.editor.markError(info.line);
      if (info.line) IDE.editor.gotoLine(info.line);
      IDE.ui.consoleWrite(IDE.errors.format('runtime', info.line, null, info.message), 'err', true);
      if (info.hint) IDE.ui.consoleWrite(IDE.errors.hintLine(info.hint), 'warn', true);
      IDE.ui.status('✗ ' + info.message, 'err');
    },

    /* ================= ОТЛАДКА ================= */
    /** Перевод текущего кода на целевой язык (диалог «Перевод») */
    /** Экспорт текущего кода файлом (.py/.js/.pas/.kum/.c/.java) — «сдать домашку» */
    /* тур 28: параметры экспорта исходника (чистая функция — тестируется напрямую).
       Python → .pyde, Java → .pde (форматы Processing-скетчей: наш диалект — Processing-подобный);
       остальным — родное расширение + комментарий-заголовок, что код для ядра МультиКод
       и на родном ядре языка (CPython, PascalABC, КуМИР, gcc, JVM, 1С) не запустится:
       графические функции (circle, background, …) даёт среда, а не язык. */
    /* тур 32 (задание 2): расширение файла проекта — python → .pyde, java → .pde
       (открывается и в МультиКод, и в Processing), остальным — родное */
    exportExt: function (lang) {
      var EXTS = { python: 'pyde', javascript: 'js', pascal: 'pas', kumir: 'kum', c: 'c', java: 'pde', onesc: 'bsl' };
      return EXTS[lang || this.state.lang] || 'txt';
    },
    /* тур 32 (задание 2): метка времени для имени файла — ГГГГ-ММ-ДД_ЧЧ-ММ */
    exportStamp: function (d) {
      var t = d || new Date();
      function p2(n) { return (n < 10 ? '0' : '') + n; }
      return t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()) +
        '_' + p2(t.getHours()) + '-' + p2(t.getMinutes());
    },
    sourceExportInfo: function () {
      var EXTS = { python: 'pyde', javascript: 'js', pascal: 'pas', kumir: 'kum', c: 'c', java: 'pde', onesc: 'bsl' };
      var NEEDS_NOTE = { javascript: 1, pascal: 1, kumir: 1, c: 1, onesc: 1 };
      var CMT = { python: '# ', javascript: '// ', pascal: '// ', kumir: '| ', c: '// ', java: '// ', onesc: '// ' };
      var lang = this.state.lang;
      var code = IDE.editor.getText();
      var base = String(this.state.projectName || 'sketch').replace(/[\\/:*?"<>|]+/g, '_');
      /* тур 39: расширение уже в имени (name.pyde открыли и сохраняем) —
         не дублируем: name.pyde, а не name.pyde.pyde. Известные кодовые
         расширения отрезаются (в т.ч. задвоенные старым багом) и добавляется
         расширение ТЕКУЩЕГО языка */
      var extSE = EXTS[lang] || 'txt';
      var guardSE = 0;
      while (/\.(py|pyde|js|pas|pp|cpp|c|cc|h|java|pde|kum|kumir|bsl|os|txt)$/i.test(base) && guardSE++ < 4)
        base = base.replace(/\.(py|pyde|js|pas|pp|cpp|c|cc|h|java|pde|kum|kumir|bsl|os|txt)$/i, '');
      var name = base + '.' + extSE;
      var text = code;
      if (NEEDS_NOTE[lang]) {
        var c1 = CMT[lang] || '// ';
        text = c1 + 'Код экспортирован из МультиКод IDE: графические функции (circle, background, size, …)\n' +
          c1 + 'предоставляет среда МультиКод — на родном ядре языка этот файл не запустится.\n' +
          c1 + 'Откройте его в МультиКод IDE (Открыть → ' + name + ').\n\n' + code;
      }
      return { name: name, text: text, note: !!NEEDS_NOTE[lang] };
    },
    exportSource: function () {
      var info = this.sourceExportInfo();
      if (IDE.utils.download(info.name, 'text/plain;charset=utf-8', info.text)) IDE.ui.toast('📄 ' + info.name, 'ok');
      else IDE.ui.toast(IDE.i18n.t('storageLimited'), 'warn');
    },

    translateTo: function (targetId) {
      var from = this.state.lang;
      if (!IDE.langs[targetId]) { IDE.ui.toast('Неизвестный язык: ' + targetId, 'err'); return; }
      /* тур 56: переводится ПРОГРАММА ЦЕЛИКОМ (главный файл + код-вкладки);
         результат кладётся в главную вкладку; код-вкладки старого языка
         остаются (не присоединяются — предупреждение при запуске) */
      var src = this.programText();
      var ast;
      try {
        ast = IDE.langs[from].parse(src);
      } catch (e) {
        this.reportParseError(e);
        IDE.ui.toast('✗ Сначала исправьте синтаксическую ошибку', 'err');
        return;
      }
      var out;
      try {
        out = IDE.translators.translate(ast, targetId);
      } catch (e) {
        IDE.ui.consoleWrite(IDE.errors.format('error', null, null, e.msg || e.message), 'err', true);
        IDE.ui.toast('✗ ' + (e.msg || e.message), 'err');
        return;
      }
      this.setLanguage(targetId);
      if (this.state.activeTab) this.tabSwitch(null);
      IDE.editor.setPlainText(false);
      IDE.editor.setText(out);
      this.state.code = out;
      this.liveCheck();
      this.saveCurrent();
      IDE.ui.toast('🔄 ' + IDE.langs[from].label + ' → ' + IDE.langs[targetId].label, 'ok');
      var oldTabs = (this.state.tabs || []).filter(function (t) { return t.kind !== 'text'; });
      if (oldTabs.length) {
        var enT = IDE.i18n.lang === 'en';
        IDE.ui.consoleWrite('📄 ' + (enT
          ? 'Code tabs remain in ' + IDE.langs[from].label + ' (not joined after translation): ' + oldTabs.map(function (t) { return t.name; }).join(', ')
          : 'Код-вкладки остались на ' + IDE.langs[from].label + ' (после перевода не присоединяются): ' + oldTabs.map(function (t) { return t.name; }).join(', ')), 'warn');
      }
    },

    /* ================= КОНСОЛЬ-РЕПЛ ================= */
    /** Тур 27: консоль-REPL — выражение вычисляется на языке программы
     *  в контексте её переменных (живой скоуп последнего запуска):
     *  height → текущая высота холста, frameCount → номер кадра, x*2 → значение.
     *  Ввод программы (input) перехватывается раньше — см. ui.init. */
    consoleEval: function (line) {
      if (!line.trim()) return;
      var self = this;
      IDE.ui.consoleWrite('› ' + line, 'in', true);
      var S = this.S;
      if (!S) {
        IDE.ui.consoleWrite('⚠ ' + (IDE.i18n.lang === 'en'
          ? 'Run the program first (Ctrl+Enter) — then variables are available here.'
          : 'Сначала запустите программу (Ctrl+Enter) — тогда переменные будут доступны здесь.'), 'warn', true);
        return;
      }
      var langId = this.state.lang;
      var lang = IDE.langs[langId] || {};
      // обёртка: выражение → print-оператор родного языка (парсится его парсером)
      var WRAP = {
        python: function (e) { return 'print(' + e + ')'; },
        javascript: function (e) { return 'console.log(' + e + ')'; },
        pascal: function (e) { return 'begin\n  writeln(' + e + ');\nend.'; },
        kumir: function (e) { return 'алг\nнач\n  вывод ' + e + ', нс\nкон'; },
        c: function (e) { return 'int main() {\n    cout << (' + e + ') << endl;\n    return 0;\n}'; },
        java: function (e) { return 'public class Main {\n    public static void main(String[] args) {\n        System.out.println(' + e + ');\n    }\n}'; },
        onesc: function (e) { return 'Сообщить(Строка(' + e + '));'; }
      };
      var wrap = WRAP[langId] || WRAP.javascript;
      var ast;
      try {
        ast = lang.parse(wrap(line));
      } catch (eP) {
        IDE.ui.consoleWrite(IDE.errors.format('error', null, null, eP.msg || eP.message), 'err', true);
        return;
      }
      try {
        var rtR = IDE.rt.create(Object.assign({ lang: langId, profile: lang.profile }, lang.runtimeFlags || {}));
        var compiled = self.compileFor(ast);
        if (compiled.sync) rtR.noPromise = true;   /* тур 49: синхронный конвейер */
        var fnR = compiled.factory.apply(null, [S, rtR].concat(compiled.values));
        var prR = fnR();
        if (prR && typeof prR.then === 'function') {
          prR.then(function () {}, function (eR) {
            IDE.ui.consoleWrite(IDE.errors.format('error', null, null, eR.msg || eR.message), 'err', true);
          });
        }
      } catch (eR) {
        IDE.ui.consoleWrite(IDE.errors.format('error', null, null, eR.msg || eR.message), 'err', true);
      }
    },

    /* ================= ЭКСПОРТ (AGENT 5) ================= */
    exportPNG: function () {
      var data = IDE.gfx.toPNG();
      if (!data) { IDE.ui.toast('Ошибка экспорта PNG', 'err'); return; }
      var name = (this.state.projectName || 'multicode') + '.png';
      if (!IDE.utils.download(name, 'image/png', dataURItoBlob(data))) {
        IDE.ui.toast(IDE.i18n.lang === 'en' ? 'Download blocked in this preview' : 'Скачивание заблокировано в предпросмотре', 'warn');
      }
    },
    /* тур 33 (ревью Б): единый источник автономного HTML — для exportStandalone и exportZip */
    standaloneHtml: function () {
      this.flushEditor();               /* тур 56: состояние + вкладки */
      var state = { lang: this.state.lang, code: this.state.code, projectName: this.state.projectName };
      if ((this.state.tabs || []).length) state.tabs = this.state.tabs;
      var json = JSON.stringify(state).replace(/<\//g, '<\\/');
      /* тур 38 (фикс по внешнему ревью): клон документа вместо outerHTML —
         (1) предыдущий снапшот __MC_EXPORT__ удаляется (раньше старый код
         запускался ПОСЛЕ нового при повторном экспорте из экспортированного
         файла); (2) транзиентный UI (консоль, подсветка, гуттер, модалки,
         тосты, автодополнение) вычищается — при загрузке он всё равно
         перестраивается; (3) метка data-mc-export — находим свой скрипт */
      var doc = document.documentElement.cloneNode(true);
      var scripts = doc.querySelectorAll('script');
      for (var si = 0; si < scripts.length; si++) {
        if (scripts[si].hasAttribute('data-mc-export') || /^\s*window\.__MC_EXPORT__\s*=/.test(scripts[si].textContent))
          scripts[si].parentNode.removeChild(scripts[si]);
      }
      ['#modalRoot', '#toastRoot', '#consoleOut', '#highlight', '#gutter', '#lineLayer', '#acPopup'].forEach(function (sel) {
        var node = doc.querySelector(sel); if (node) node.textContent = '';
      });
      var html = '<!DOCTYPE html>\n' + doc.outerHTML;
      // вставляем состояние перед первым скриптом
      return html.replace('<script>', '<script data-mc-export>window.__MC_EXPORT__=' + json + ';</' + 'script>\n<script>', 1);
    },
    exportStandalone: function () {
      var U = IDE.utils;
      var html = this.standaloneHtml();
      var ok = U.download((this.state.projectName || 'multicode') + '.html', 'text/html', html);
      if (!ok) this.showExportText(html); // fallback: показать textarea с HTML
      return html;
    },
    /** Тур 25: дополнительные файлы проекта (ассеты) → записи для ZIP.
     *  Картинки хранятся data-URI (base64) — в ZIP кладём бинарник. */
    assetFiles: function () {
      var out = [];
      (this.state.assets || []).forEach(function (a) {
        if (!a || !a.name) return;
        if (a.type === 'image' && typeof a.data === 'string' && a.data.indexOf(';base64,') >= 0) {
          try {
            var b64 = a.data.slice(a.data.indexOf(';base64,') + 8);
            /* тур 38 (фикс по внешнему ревью): бинарные данные — Uint8Array:
               строка из atob при UTF-8-кодировании текста в makeZip ломалась */
            var binS = (g.atob || atob)(b64), binB = new Uint8Array(binS.length);
            for (var bi = 0; bi < binS.length; bi++) binB[bi] = binS.charCodeAt(bi);
            out.push({ name: a.name, data: binB });
            return;
          } catch (e) {}
        }
        out.push({ name: a.name, data: String(a.data == null ? '' : a.data) });
      });
      return out;
    },
    /* тур 28: README ZIP-архива (чистая функция — тестируется напрямую) */
    zipReadme: function (lang, ext, extras, tabFiles) {
      var tabLines = (tabFiles || []).map(function (f) {
        return '- ' + f.name + (f.kind === 'text'
          ? ' — текстовая вкладка (данные, loadStrings)'
          : ' — вкладка кода (присоединяется к программе)');
      });
      return 'Проект создан в МультиКод IDE — обучающей среде программирования (7 языков, одна графика).\n' +
        'Версия: ' + IDE.VERSION + ' · Язык: ' + lang + '\nДата: ' + new Date().toLocaleString() +
        '\n\nФайлы:\n- program.' + ext + ' — исходный код' + (ext === 'pyde' || ext === 'pde'
          ? ' (открывается в МультиКод и в Processing)' : '') +
        (tabLines.length ? '\n' + tabLines.join('\n') : '') +
        '\n- export.html — автономная версия (открывается в любом браузере)\n' +
        ((extras || []).length ? extras.map(function (f) { return '- ' + f.name + ' — файл проекта'; }).join('\n') + '\n' : '') +
        '- README.txt — этот файл\n';
    },
    exportZip: function () {
      var U = IDE.utils;
      var lang = this.state.lang;
      var ext = this.exportExt(lang);   // тур 32: python → pyde, java → pde
      this.flushEditor();               /* тур 56: главный файл из состояния */
      var code = String(this.state.code == null ? '' : this.state.code);
      var extras = this.assetFiles();   // тур 25: файлы проекта — в архив
      /* тур 56: вкладки — отдельными файлами архива */
      var tabFiles = (this.state.tabs || []).filter(function (t) { return t && t.name; })
        .map(function (t) { return { name: t.name, data: String(t.content == null ? '' : t.content), kind: t.kind }; });
      var readme = this.zipReadme(lang, ext, extras, tabFiles);
      var html = this.standaloneHtml();   // тур 33: без дублирования с exportStandalone
      var zipData = U.makeZip([
        { name: 'program.' + ext, data: code },
        { name: 'README.txt', data: readme },
        { name: 'export.html', data: html }
      ].concat(tabFiles, extras));
      var blob = new Blob([zipData], { type: 'application/zip' });
      /* тур 32 (задание 2): время в имени архива — <проект>_ГГГГ-ММ-ДД_ЧЧ-ММ.zip */
      var zipName = (this.state.projectName || 'multicode') + '_' + this.exportStamp() + '.zip';
      if (!U.download(zipName, 'application/zip', blob)) {
        IDE.ui.toast(IDE.i18n.lang === 'en' ? 'Download blocked' : 'Скачивание заблокировано в предпросмотре', 'warn');
      }
    },
    shareLink: function () {
      this.flushEditor();               /* тур 56: состояние, а не редактор */
      var state = { lang: this.state.lang, code: this.state.code };
      if ((this.state.tabs || []).length) { state.tabs = this.state.tabs; state.activeTab = this.state.activeTab; }
      var url = '';
      try {
        url = location.href.split('#')[0] + '#c=' + IDE.utils.b64.encode(JSON.stringify(state));
      } catch (e) {
        url = '#c=' + IDE.utils.b64.encode(JSON.stringify(state));
      }
      return url;
    },
    readHash: function () {
      try {
        var m = /#c=([A-Za-z0-9_\-=]+)/.exec(location.hash || '');
        if (!m) return null;
        return JSON.parse(IDE.utils.b64.decode(m[1]));
      } catch (e) { return null; }
    },
    showExportText: function (text) {
      var U = IDE.utils;
      var body = U.el('div');
      body.appendChild(U.el('p', { text: 'Скачивание заблокировано окружением. Скопируйте текст ниже и сохраните как файл:', style: { color: 'var(--text-dim)' } }));
      var ta = U.el('textarea', { class: 'export-ta' });
      ta.value = text;
      ta.readOnly = true;
      body.appendChild(ta);
      IDE.ui.modal({ title: '⬇ ' + IDE.i18n.t('exportTitle'), body: body, wide: true,
        footer: [{ label: IDE.i18n.t('close'), close: true }] });
    },

    /* ================= САМОТЕСТ ================= */
    selftest: function (cb) {
      var U = IDE.utils;
      var cases = [
        ['python', 'x = 2\nfor i in range(3):\n    x = x + i\nprint(x)', '5\n'],
        ['python', 'def f(n):\n    if n <= 1:\n        return 1\n    return n * f(n - 1)\nprint(f(5))', '120\n'],
        ['javascript', 'let s = 0;\nfor (let i = 1; i <= 4; i++) s += i;\nconsole.log(s);', '10\n'],
        ['javascript', 'function g(a) { return a * 3; }\nconsole.log(g(7));', '21\n'],
        ['pascal', 'var i, s: integer;\nbegin\n  s := 0;\n  for i := 1 to 4 do s := s + i;\n  writeln(s);\nend.', '10\n'],
        ['pascal', 'function sq(n: integer): integer;\nbegin sq := n * n; end;\nbegin\n  writeln(sq(9));\nend.', '81\n'],
        ['kumir', 'алг\nнач\n  цел i, s\n  s := 0\n  нц для i от 1 до 4\n    s := s + i\n  кц\n  вывод s, нс\nкон', '10\n'],
        ['c', 'int main() {\n    int s = 0;\n    for (int i = 1; i <= 4; i++) s += i;\n    printf("%d\\n", s);\n    return 0;\n}', '10\n'],
        ['java', 'public class Main {\n    public static void main(String[] args) {\n        int s = 0;\n        for (int i = 1; i <= 4; i++) s += i;\n        System.out.println(s);\n    }\n}', '10\n']
      ];
      var table = U.el('table', { class: 'doc-table' });
      table.innerHTML = '<tr><th>Язык</th><th>Тест</th><th>Результат</th></tr>';
      var results = cases.map(function (c) { return { lang: c[0], code: c[1], ok: false, msg: '' }; });
      // кейсы выполняются СТРОГО последовательно: consoleWrite перехватывается глобально
      var qi = 0;
      var savedWrite = null;
      function runNext() {
        if (qi >= cases.length) { if (cb) cb(results, table); return; }
        var ci = qi++;
        var c = cases[ci];
        var tr = document.createElement('tr');
        tr.innerHTML = '<td>' + c[0] + '</td><td style="max-width:420px"><code style="font-size:10.5px;white-space:pre-wrap">' + U.esc(c[1].slice(0, 60).replace(/\n/g, ' ⏎ ')) + '</code></td><td>…</td>';
        table.appendChild(tr);
        var out = [];
        savedWrite = IDE.ui.consoleWrite;
        IDE.ui.consoleWrite = function (s) { out.push(s); };
        var finish = function (ok, msg) {
          IDE.ui.consoleWrite = savedWrite;
          results[ci].ok = ok; results[ci].msg = ok ? '' : (msg || 'no output');
          tr.children[2].textContent = ok ? '✓ OK' : ('✗ ' + results[ci].msg);
          tr.children[2].style.color = ok ? 'var(--run)' : 'var(--err)';
          tr.children[2].style.fontWeight = '700';
          setTimeout(runNext, 10);
        };
        var done = false;
        function once(fn) { return function (a, b) { if (done) return; done = true; fn(a, b); }; }
        try {
          var lang = IDE.langs[c[0]];
          var ast = lang.parse(c[1]);
          var compiled = IDE.app.compileFor(ast);
          var rt = IDE.rt.create(Object.assign({ lang: c[0], profile: lang.profile }, lang.runtimeFlags || {}));
          if (compiled.sync) rt.noPromise = true;   /* тур 49: синхронный конвейер */
          var S = IDE.rt.makeScope({});
          var fn = compiled.factory.apply(null, [S, rt].concat(compiled.values));
          var p = fn();
          if (p && p.then) p.then(once(function () {
            var got = out.join('');
            finish(got === c[2], got === c[2] ? '' : 'получено ' + JSON.stringify(got));
          }), once(function (e) { finish(false, (e.msg || e.message || String(e)) + (e.line ? ' (строка ' + e.line + ')' : '')); }));
          else once(function () { var got = out.join(''); finish(got === c[2], ''); })();
          // страховка от зависшего кейса (input/sleep)
          setTimeout(once(function () { finish(false, 'таймаут'); }), 5000);
        } catch (e) {
          setTimeout(once(function () { finish(false, (e.msg || e.message || String(e)) + (e.line ? ' (строка ' + e.line + ')' : '')); }), 0);
        }
      }
      runNext();
    }
  };

  function dataURItoBlob(dataURI) {
    var parts = dataURI.split(',');
    var mime = (/:(.*?);/.exec(parts[0]) || [null, 'image/png'])[1];
    var bin = atob(parts[1]);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  IDE.app = app;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { app.boot(); });
    else app.boot();
  }
})();
