/* =====================================================================
   AGENT 6: Code Editor & Syntax Highlighter.
   Собственный лёгкий редактор: textarea + слой подсветки (pre) + гуттер
   с точками останова + слой подсветки строк (текущая/ошибка/пауза).
   Авто-отступы, Tab/Shift-Tab, поиск и замена (Ctrl+F/H), автодополнение
   (Ctrl+Space и автоматическое), невидимые символы, drag&drop файлов,
   поддержка кириллицы, aria-атрибуты (screen readers).
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var U = null; // IDE.utils, выставляется в init

  var editor = {
    ta: null, hl: null, gutter: null, lineLayer: null, ac: null,
    langId: 'javascript', plain: false,
    errLine: 0, curLine: 1,
    acIndex: 0, acItems: [], acActive: false,
    onChangeCb: null, onRunCb: null, onFileDropCb: null,
    findState: { q: '', pos: -1, matches: 0 },

    init: function () {
      U = IDE.utils;
      var self = this;
      this.ta = U.qs('#editor');
      this.hl = U.qs('#highlight');
      this.gutter = U.qs('#gutter');
      /* тур 64: контейнер абсолютных номеров — двигаем top'ом при скролле
         (как #lineLayer), вместо scrollTop-синхронизации отдельного скроллера */
      this.gutterIn = U.qs('#gutterIn');
      if (!this.gutterIn) {
        this.gutterIn = document.createElement('div');
        this.gutterIn.id = 'gutterIn';
        this.gutter.appendChild(this.gutterIn);
      }
      this.lineLayer = U.qs('#lineLayer');
      /* тур 66: СВОЙ слой каретки и выделения. Нативная каретка textarea
         позиционируется движком по его раскладке — при зумах/шрифтах она
         расходилась с зеркалом текста («курсор в одном месте, печатает в
         другом»). Теперь всё видимое (текст-зеркало, каретка, выделение,
         полоса строки, номера) рисуется ОДНОЙ арифметикой:
         top = padTop + (строка−1)·шаг, left = padLeft + столбец·ширина.
         Нативные каретка и выделение скрыты (CSS). */
      this.caretLayer = U.qs('#caretLayer');
      if (!this.caretLayer) {
        this.caretLayer = document.createElement('div');
        this.caretLayer.id = 'caretLayer';
        this.selBox = document.createElement('div');
        this.selBox.id = 'selBands';
        this.caretEl = document.createElement('div');
        this.caretEl.id = 'mcCaret';
        this.caretLayer.appendChild(this.selBox);
        this.caretLayer.appendChild(this.caretEl);
        (this.lineLayer.parentNode || this.ta.parentNode).appendChild(this.caretLayer);
      }
      this.ac = U.qs('#acPopup');
      /* тур 56: #edFileName удалён из DOM — имя файла рисует IDE.ui.renderTabs */

      // ввод
      this.ta.addEventListener('input', function () {
        // большие файлы: подсветка с debounce 100 мс (аудит №16);
        // текущая строка/скролл — мгновенно
        self.renderSoon();
        self.updateCurLine();
        if (self.onChangeCb) self.onChangeCb();
        self.acMaybeShow();
      });
      this.ta.addEventListener('scroll', function () { self.syncScroll(); });
      this.ta.addEventListener('keydown', function (e) { return self.onKey(e); });
      this.ta.addEventListener('keyup', function () { self.updateCurLine(); });
      this.ta.addEventListener('click', function () { self.acHide(); self.updateCurLine(); });   // тур 26: клик закрывает автодополнение
      this.ta.addEventListener('blur', function () { self.acHide(); if (self.caretEl) self.caretEl.style.display = 'none'; });
      this.ta.addEventListener('focus', function () { if (self.caretEl) self.caretEl.style.display = ''; });
      /* тур 66: выделение мышью/shift-стрелками — каретка и полосы сразу */
      this.ta.addEventListener('select', function () { self.updateCurLine(); });
      try {
        document.addEventListener('selectionchange', function () {
          if (document.activeElement === self.ta) { try { self.updateCurLine(); } catch (eC) {} }
        });
      } catch (eS) {}
      // тур 43: вставка кода другого языка (java-скетч при python) — подсказка
      this.ta.addEventListener('paste', function (e) {
        var txt = (e.clipboardData || (window.clipboardData && { getData: function () { return window.clipboardData.getData('Text'); } }));
        try { txt = txt && txt.getData('text'); } catch (eP) { txt = ''; }
        if (txt) setTimeout(function () { try { IDE.app.langHintOnPaste(String(txt)); } catch (eA) {} }, 0);
      });
      // drag&drop файлов
      ['dragover', 'drop'].forEach(function (ev) {
        self.ta.addEventListener(ev, function (e) {
          e.preventDefault();
          if (ev === 'drop' && e.dataTransfer && e.dataTransfer.files.length && self.onFileDropCb) {
            self.onFileDropCb(e.dataTransfer.files[0]);
          }
        });
      });
      /* тур 61: масштабирование страницы (Ctrl+«+/−») и догрузка веб-шрифтов
         меняют ФАКТИЧЕСКИЙ шаг строк textarea — перемеряем метрики (на resize
         реагируют и Firefox, и Яндекс-браузер; прямого события зума нет) */
      g.addEventListener('resize', function () {
        clearTimeout(self._rzT);
        self._rzT = setTimeout(function () { try { self.syncMetrics(); } catch (e) {} }, 150);
      });
      try {
        if (document.fonts && document.fonts.ready && document.fonts.ready.then)
          document.fonts.ready.then(function () { try { self.syncMetrics(); } catch (e) {} });
      } catch (eF) {}
      this.render();
    },

    /* ---------- текст и язык ---------- */
    setText: function (text) {
      this.ta.value = text;
      this.ta.scrollTop = 0; this.ta.scrollLeft = 0;
      this.errLine = 0;
      this.render();
    },
    getText: function () { return this.ta.value.replace(/\r\n?/g, '\n'); },
    setLanguage: function (langId) {
      this.langId = langId;
      /* тур 56: имя файла теперь рисует панель вкладок (IDE.ui.renderTabs) */
      this.render();
    },
    /** тур 56: текстовая вкладка — подсветка/автодополнение выключены */
    setPlainText: function (on) {
      this.plain = !!on;
      this.render();
    },
    focus: function () { this.ta.focus(); },
    isFocused: function () { return document.activeElement === this.ta; },
    insert: function (text) {
      var ta = this.ta;
      var s = ta.selectionStart, e = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
      ta.selectionStart = ta.selectionEnd = s + text.length;
      this.render();
      if (this.onChangeCb) this.onChangeCb();
    },
    gotoLine: function (line, sel) {
      var lines = this.ta.value.split('\n');
      line = Math.max(1, Math.min(lines.length, line));
      var pos = 0;
      for (var i = 0; i < line - 1; i++) pos += lines[i].length + 1;
      this.ta.focus();
      if (sel) {
        this.ta.selectionStart = pos;
        this.ta.selectionEnd = pos + (lines[line - 1] || '').length;
      } else {
        this.ta.selectionStart = this.ta.selectionEnd = pos;
      }
      var lh = this.lineHeight();
      this.ta.scrollTop = Math.max(0, (line - 3) * lh);
      this.syncScroll();        /* тур 66: слои (каретка/гуттер/полоса) — сразу */
      this.updateCurLine();
    },

    /* ---------- настройки внешнего вида ---------- */
    applySettings: function (s) {
      var fs = (s && s.fontSize) || 13;
      var tab = (s && s.tabSize) || 4;
      var lh = Math.round(fs * 1.45);   // ЦЕЛОЕ число пикселей — на всех слоях одинаково,
                                        // дробные высоты (18.85px) накапливают расхождение
      [this.ta, this.hl, this.gutter].forEach(function (el) {
        el.style.fontSize = fs + 'px';   // гуттер тоже — иначе номера строк не совпадают с кодом
        el.style.lineHeight = lh + 'px';
        el.style.tabSize = tab;
        el.style.MozTabSize = tab;
      });
      this.invisibles = s && s.invisibles;
      this.tabSize = tab;
      /* тур 28: метрики — единый источник истины. Раньше каждый вызов читал
         getComputedStyle (риск дробных/чужих значений), а подсветка строк и
         AC-popup вообще не учитывали padding-top редактора (6px) — на 11–18px
         это до трети строки расхождения, и charWidth прикидывался как fs*0.6. */
      this._fs = fs;
      this._lh = lh;
      this.syncMetrics();
      this.render();
      this.renderCaretSel();   /* тур 66: каретка/выделение — на новых метриках */
    },
    /** тур 28: снять фактическую геометрию (padding, ширина символа) — один
        источник истины для слоёв подсветки, гуттера и AC-popup */
    syncMetrics: function () {
      var cs = { paddingTop: '', paddingLeft: '' };
      try { cs = getComputedStyle(this.ta); } catch (e) {}
      this._padTop = parseFloat(cs.paddingTop) || 6;    // CSS: 6px 10px (fallback — те же числа)
      this._padLeft = parseFloat(cs.paddingLeft) || 10;
      // точная ширина символа моноширинного шрифта (для позиции AC-popup):
      // измеряем, а не прикидываем 0.6em — на 35–40px прикидка уезжает на десятки px
      var w = 0;
      try {
        var m = this._measure;
        if (!m) {
          m = document.createElement('span');
          m.id = 'charMeasure';
          m.style.cssText = 'position:absolute;top:-100px;left:0;visibility:hidden;white-space:pre;';
          this.ta.parentNode.appendChild(m);
          this._measure = m;
        }
        /* тур 61: font-shorthand из КОМПОНЕНТОВ — старые Firefox возвращают ''
           для getComputedStyle().font, и проба мерила бы дефолтным шрифтом */
        var cs2 = getComputedStyle(this.ta);
        m.style.font = (cs2.fontStyle || 'normal') + ' ' + (cs2.fontVariant || 'normal') + ' ' +
          (cs2.fontWeight || 'normal') + ' ' + (cs2.fontSize || '13px') + '/' +
          (cs2.lineHeight || 'normal') + ' ' + (cs2.fontFamily || 'monospace');
        m.textContent = '00000000000000000000';   // 20 нулей
        w = m.offsetWidth / 20;
      } catch (e) {}
      this._charW = (w && isFinite(w) && w > 1) ? w : (this._fs || 13) * 0.6;
      /* тур 61: фактический шаг строк textarea — измеряем и подстраиваем слои */
      this.measurePitch();
    },
    /** тур 61: фактический шаг строк TEXTAREA — измеряем, а не предполагаем.
        Жалоба: в старых Firefox/Яндекс-браузере при смене шрифта и масштабе
        страницы курсор и подсветка строк расползаются — «первые 40 строк
        нормально, к 80 накопился рассинхрон, к 120 снова ровно» (периодическая
        ошибка дробной части шага). Причина: слои подсветки стояли на ЦЕЛОМ
        lh из JS, а реальный шаг textarea в тех браузерах — дробный (масштаб
        110/125/133% даёт 19px → 20.9/23.75/25.27) или вообще «normal» (старые
        движки игнорируют line-height на textarea). Решение: зеркальная
        textarea-проба с теми же типографскими свойствами; scrollHeight при 1
        и при 201 строках — разность/200 и есть фактический шаг (точность
        ~0.005px даже при целочисленном scrollHeight). Проба — ТОЖЕ textarea:
        причуды движка действуют на неё так же, как на редактор. Слои
        подсветки/гуттера получают этот шаг (дробный line-height в CSS
        допустим); сама textarea не трогается. */
    measurePitch: function () {
      try {
        var m = this._pitchTa;
        if (!m) {
          m = document.createElement('textarea');
          try { m.wrap = 'off'; } catch (eW) {}
          m.setAttribute('aria-hidden', 'true');
          m.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;' +
            'height:0;width:100px;overflow:hidden;margin:0;border:0;';
          (this.ta.parentNode || document.body).appendChild(m);
          this._pitchTa = m;
        }
        var cs = getComputedStyle(this.ta);
        var st = m.style;
        st.fontFamily = cs.fontFamily || '';
        st.fontSize = cs.fontSize || '';
        st.fontStyle = cs.fontStyle || '';
        st.fontWeight = cs.fontWeight || '';
        st.fontVariant = cs.fontVariant || '';
        st.lineHeight = cs.lineHeight || '';           /* 'normal' — тоже реальность */
        st.letterSpacing = cs.letterSpacing || 'normal';
        st.wordSpacing = cs.wordSpacing || 'normal';
        st.whiteSpace = cs.whiteSpace || 'pre';
        try { st.tabSize = cs.tabSize || '4'; } catch (eT) {}
        st.paddingTop = cs.paddingTop || '0';
        st.paddingBottom = cs.paddingBottom || '0';
        st.paddingLeft = cs.paddingLeft || '0';
        st.paddingRight = cs.paddingRight || '0';
        /* тур 62: ДВЕ ДАЛЕКИЕ базовые линии (41 и 141 строка) — константные
           добавки (врождённая высота textarea: rows=2/min-height движка,
           padding) СОКРАЩАЮТСЯ в разности. Одна строка как база занижала шаг:
           в старых Firefox и в предпросмотрах scrollHeight одиночного контрола
           завышен — слои уползали от каретки уже к 20–30 строке. Третья точка
           (241) — контроль линейности: расхождение > 0.25px значит, что среда
           ведёт себя нелинейно, и тогда честнее целочисленный фолбэк _lh. */
        var mk = function (n) {
          var t = 'x';
          for (var i = 1; i < n; i++) t += '\nx';
          m.value = t;
          return m.scrollHeight;
        };
        var a41 = mk(41), b141 = mk(141), c241 = mk(241);
        var p1 = (b141 - a41) / 100, p2 = (c241 - b141) / 100;
        if (isFinite(p1) && p1 >= 6 && p1 <= 400 && Math.abs(p1 - p2) <= 0.25) {
          var pitch = (p1 + p2) / 2;
          this._pitch = pitch;
          /* слои — под фактический шаг textarea (дробные px допустимы) */
          this.hl.style.lineHeight = pitch + 'px';
          this.gutter.style.lineHeight = pitch + 'px';
          /* тур 66: и САМА textarea — клик → каретка маппится движком по его
             раскладке; явный шаг держит её согласованной с зеркалом */
          this.ta.style.lineHeight = pitch + 'px';
          this.renderLineLayer(this.ta.value.split('\n').length);
          /* тур 64: абсолютные номера гуттера зависят от шага — перестроить */
          this._gutterPitch = null;
          this.renderGutter(this.ta.value.split('\n').length);
          /* тур 62: самопроверка на РЕАЛЬНОМ редакторе (если текст уже есть):
             scrollHeight обязан предсказываться пробой (та же константа) */
          try {
            var nR = this.ta.value.split('\n').length;
            if (nR >= 60) {
              var expect = a41 + (nR - 41) * pitch;
              if (Math.abs(this.ta.scrollHeight - expect) > 2 && typeof console !== 'undefined' && console.warn)
                console.warn('МультиКод: шаг строк редактора (' + pitch.toFixed(2) + 'px) расходится с фактической высотой — оставлен, следите за подсветкой');
            }
          } catch (eW) {}
          return pitch;
        }
      } catch (e) {}
      return 0;
    },
    lineHeight: function () {
      /* тур 61: измеренный ФАКТИЧЕСКИЙ шаг строк textarea — точнее любого
         предположения (зум страницы, причуды старых движков) */
      if (this._pitch) return this._pitch;
      if (this._lh) return this._lh;   // то же целое, что applySettings записал в style всех слоёв
      // fallback (до первого applySettings):
      var lh = parseFloat(getComputedStyle(this.ta).lineHeight);
      if (lh && isFinite(lh) && lh >= 8) return Math.round(lh);
      var fs = parseFloat(getComputedStyle(this.ta).fontSize) || 13;
      return Math.round(fs * 1.45);
    },

    /* ---------- подсветка синтаксиса ---------- */
    hlRules: function () {
      /* тур 56: текстовые вкладки (данные) — без подсветки синтаксиса */
      var L = this.plain ? {} : (IDE.langs[this.langId] || IDE.langs.javascript);
      var cfg = L.hl || {};
      var kws = (cfg.keywords || []).map(U.esc);
      var bis = (L.builtins || []).map(U.esc);
      var escRe = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
      var comments = (cfg.lineComments || []).map(escRe);
      /* тур 41 (задание 2): блочные комментарии (C-шные, фигурные и круглые
         скобки-звёздочка) и тройные кавычки python — из конфига языка;
         раньше hl.blockComments игнорировался и многострочные комментарии
         разваливались в подсветке */
      var blocks = (cfg.blockComments || []).slice();   /* сырые маркеры — startsWith, не регэксп */
      return {
        kws: kws, bis: bis, comments: comments, strings: cfg.strings || {},
        blocks: blocks, triples: cfg.triples || []
      };
    },
    tokenizeLine: function (line, rules, state) {
      /* state: { inBlock: конец-маркер незакрытого блока, inBlockStr } — тур 41:
         незакрытый блочный комментарий (звёздочка-слэш, фигурные скобки,
         круглая-звёздочка) ИЛИ тройная кавычка python переносятся
         на следующие строки */
      var out = [];
      var i = 0, n = line.length;
      var strQuotes = Object.keys(rules.strings);
      while (i < n) {
        var ch = line[i];
        // 1) продолжение с прошлой строки (конец маркера ищем от начала)
        if (state.inBlock) {
          var marker = state.inBlock, isStr = !!state.inBlockStr;
          var eB = line.indexOf(marker, i);
          if (eB < 0) { out.push([isStr ? 'str' : 'com', line.slice(i)]); i = n; }
          else {
            out.push([isStr ? 'str' : 'com', line.slice(i, eB + marker.length)]);
            i = eB + marker.length; state.inBlock = null; state.inBlockStr = false;
          }
          continue;
        }
        // 2) однострочный комментарий
        var matched = false;
        for (var c = 0; c < rules.comments.length; c++) {
          if (line.startsWith(rules.comments[c], i)) {
            out.push(['com', line.slice(i)]); i = n; matched = true; break;
          }
        }
        if (matched) continue;
        // 3) блочные комментарии (/* */, { }, (* *)) — тур 41 (задание 2):
        //    раньше многострочные комментарии разваливались в подсветке
        var hitBlock = false;
        for (var b = 0; b < rules.blocks.length && !hitBlock; b++) {
          if (!line.startsWith(rules.blocks[b][0], i)) continue;
          hitBlock = true;
          var bend = line.indexOf(rules.blocks[b][1], i + rules.blocks[b][0].length);
          if (bend < 0) {
            out.push(['com', line.slice(i)]);
            state.inBlock = rules.blocks[b][1]; state.inBlockStr = false; i = n;
          } else {
            out.push(['com', line.slice(i, bend + rules.blocks[b][1].length)]);
            i = bend + rules.blocks[b][1].length;
          }
        }
        if (hitBlock) continue;
        // 4) тройные кавычки python ("""...""" и '''...''') — тур 41:
        //    docstring/многострочная строка, переносится между строками
        var hitTriple = false;
        for (var q3 = 0; q3 < rules.triples.length && !hitTriple; q3++) {
          if (!line.startsWith(rules.triples[q3], i)) continue;
          hitTriple = true;
          var tEnd = line.indexOf(rules.triples[q3], i + 3);
          if (tEnd < 0) {
            out.push(['str', line.slice(i)]);
            state.inBlock = rules.triples[q3]; state.inBlockStr = true; i = n;
          } else {
            out.push(['str', line.slice(i, tEnd + 3)]);
            i = tEnd + 3;
          }
        }
        if (hitTriple) continue;
        // 5) строки
        if (strQuotes.indexOf(ch) >= 0) {
          var j = i + 1;
          while (j < n && line[j] !== ch) {
            if (line[j] === '\\' && rules.strings[ch] === 'c') j++;
            j++;
          }
          out.push(['str', line.slice(i, Math.min(j + 1, n))]);
          i = j + 1;
          continue;
        }
        // 6) числа
        if (ch >= '0' && ch <= '9') {
          var m = /^\d[\d.]*/.exec(line.slice(i));
          out.push(['num', m[0]]); i += m[0].length; continue;
        }
        // 7) идентификаторы (вкл. кириллицу)
        var mi = /^[A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*/.exec(line.slice(i));
        if (mi) {
          var word = mi[0], lw = word.toLowerCase();
          var cls = rules.kws.indexOf(word) >= 0 || rules.kws.indexOf(lw) >= 0 ? 'kw'
            : (rules.bis.indexOf(word) >= 0 || rules.bis.indexOf(lw) >= 0 ? 'bi' : null);
          // подсветка вызова функции: имя(
          if (!cls && /^\s*\(/.test(line.slice(i + word.length))) cls = 'fn';
          out.push([cls, word]);
          i += word.length;
          continue;
        }
        // 8) операторы
        if ('+-*/=<>!%&|^~?:;,.()[]{}'.indexOf(ch) >= 0) {
          out.push(['op', ch]); i++; continue;
        }
        out.push([null, ch]); i++;
      }
      return out;
    },
    /** Подсветка с debounce: быстрый набор на большом файле не лагает */
    renderSoon: function () {
      /* тур 40 (задание 3, жалоба «после ~150 строк текст зависает»): раньше
         это был debounce — КАЖДЫЙ ввод сбрасывал таймер, и при быстрой печати
         или зажатой клавише (автоповтор ~30 событий/с) подсветка не обновлялась
         до паузы: каретка уходила вперёд, текст «замирал». Теперь троттлинг:
         первый ввод рендерит сразу, дальше — не чаще раза в 120 мс, хвостовой
         рендер гарантирован и не сбрасывается. */
      var self = this;
      if (this._renderT) return;                     // хвостовой уже запланирован
      var wait = 120 - (Date.now() - (this._lastRenderAt || 0));
      if (wait <= 0) { this.render(); return; }      // давно не рендерили — сразу
      this._renderT = setTimeout(function () {
        self._renderT = null;
        self.render();
      }, wait);
    },
    render: function () {
      if (this._renderT) { clearTimeout(this._renderT); this._renderT = null; }   // прямой render отменяет отложенный
      this._lastRenderAt = Date.now();
      var lines = (this.ta.value + '\n').split('\n');
      var htmlLines;
      try {
        htmlLines = this.renderLines(lines);
      } catch (e) {
        /* тур 40 (задание 3): раньше исключение подсветки ГЛОТАЛОСЬ молча —
           слой замирал навсегда («текст зависает», курсор и номера строк
           расходятся с кодом). Теперь: ошибка — в консоль (правило проекта) и
           АВАРИЙНЫЙ рендер без раскраски — текст, гуттер и строка подсветки
           продолжают работать при любом содержимом. */
        (typeof console !== 'undefined' ? console : { error: function () {} }).error(
          'МультиКод: ошибка подсветки, включён аварийный режим без раскраски — ' +
          (e && e.message ? e.message : e));
        htmlLines = [];
        for (var li = 0; li < lines.length; li++)
          htmlLines.push('<code>' + (U.esc(lines[li]) || ' ') + '</code>');
      }
      this.hl.innerHTML = htmlLines.join('\n');
      this.renderGutter(lines.length - 1);
      this.renderLineLayer(lines.length - 1);
      this.syncScroll();
    },
    /** тур 40: раскраска строк (выделено из render — для аварийного режима) */
    renderLines: function (lines) {
      var rules = this.hlRules();
      var state = { inBlock: null };
      var htmlLines = [];
      for (var li = 0; li < lines.length; li++) {
        var toks = this.tokenizeLine(lines[li] || '', rules, state);
        var html = '';
        for (var t = 0; t < toks.length; t++) {
          var cls = toks[t][0], raw = toks[t][1];
          var escaped = U.esc(raw);
          /* тур 38 (фикс по внешнему ревью): невидимые символы заменяем ТОЛЬКО
             в тексте токена — раньше replace по всей HTML-строке ломал разметку
             (пробел внутри '<span class="tk-kw">' превращался в <span>) */
          if (this.invisibles) escaped = escaped.replace(/[ \t]/g, function (ch) {
            return '<span class="ws-visual">' + (ch === '\t' ? '→' : '·') + '</span>';
          });
          if (cls === null) html += escaped;
          else html += '<span class="tk-' + cls + '">' + escaped + '</span>';
        }
        htmlLines.push('<code>' + (html || ' ') + '</code>');
      }
      return htmlLines;
    },
    renderGutter: function (count) {
      /* тур 38 (фикс по внешнему ревью): перерисовка только при изменении числа
         строк — innerHTML на каждый ввод тормозил большие файлы.
         тур 64: .ln — АБСОЛЮТНЫЕ (top = padTop + (k−1)·шаг): тот же расчёт,
         что у полосы .cl → номер обязан стоять ровно на своей строке при
         любом масштабе/шрифте (раньше поток line-box'ов гуттера давал
         зум-зависимое смещение 1–1.5px от текста). Перерисовка и при смене
         шага (зум/шрифт) — _gutterPitch. */
      var lh = this.lineHeight();
      if (this._gutterCount === count && this._gutterPitch === lh &&
          this.gutterIn.childElementCount === count) {
        this.gutterIn.style.top = (-this.ta.scrollTop) + 'px';
        return;
      }
      this._gutterCount = count;
      this._gutterPitch = lh;
      var pt = this._padTop || 0;
      var html = '';
      for (var i = 1; i <= count; i++) {
        html += '<span class="ln" data-line="' + i + '" style="top:' + (pt + (i - 1) * lh) + 'px">' + i + '</span>';
      }
      this.gutterIn.innerHTML = html;
      this.gutterIn.style.top = (-this.ta.scrollTop) + 'px';
    },
    renderLineLayer: function (count) {
      var lh = this.lineHeight();    /* тур 61: может быть ДРОБНЫМ (фактический шаг textarea при зуме) */
      var pt = this._padTop || 0;   // тур 28: строки кода начинаются после padding-top редактора
      var html = '';
      var mk = function (line, cls) {
        if (line) html += '<div class="cl ' + cls + '" style="top:' + (pt + (line - 1) * lh) + 'px;height:' + lh + 'px"></div>';
      };
      mk(this.curLine, 'cur');
      mk(this.errLine, 'err');
      this.lineLayer.innerHTML = html;
    },
    syncScroll: function () {
      /* тур 40 (задание 3): самозаживление — сверяем ФАКТИЧЕСКИЙ DOM подсветки
         с текстом (childElementCount — живое свойство, без поиска по дереву).
         Если слой отстал (потерянный рендер) или его затёрли — первое же
         движение скролла перерисовывает: «зависший» текст восстанавливается
         сам, без перезагрузки страницы. */
      if (this.hl.childElementCount !== this.ta.value.split('\n').length + 1)
        this.render();
      this.hl.scrollTop = this.ta.scrollTop;
      this.hl.scrollLeft = this.ta.scrollLeft;
      if (this.gutterIn) this.gutterIn.style.top = (-this.ta.scrollTop) + 'px';   /* тур 64 */
      this.lineLayer.style.top = (-this.ta.scrollTop) + 'px';
      if (this.caretLayer) {   /* тур 66: каретка/выделение едут со скроллом */
        this.caretLayer.style.top = (-this.ta.scrollTop) + 'px';
        this.renderCaretSel();
      }
    },
    updateCurLine: function () {
      var pos = this.ta.selectionStart;
      var before = this.ta.value.slice(0, pos);
      this.curLine = before.split('\n').length;
      this.renderLineLayer(this.ta.value.split('\n').length);
      this.renderCaretSel();   /* тур 66 */
      this.updateStatus();
    },
    /* тур 66: визуальный столбец (в px) с учётом табов — таб прыгает к
       следующему кратному tabSize, как и в тексте */
    caretColumnPx: function (lineText, col) {
      var ts = this.tabSize || 4, vis = 0;
      for (var i = 0; i < col && i < lineText.length; i++)
        vis = lineText.charAt(i) === '\t' ? (Math.floor(vis / ts) + 1) * ts : vis + 1;
      if (col > lineText.length) vis += col - lineText.length;
      return vis * (this._charW || 7);
    },
    /** тур 66: своя каретка + выделение — единая арифметика со строками
        зеркала, полосой и номерами. Выделение строится только по ВИДИМЫМ
        строкам (Ctrl+A на огромном файле не строит тысячи полос). */
    renderCaretSel: function () {
      if (!this.caretEl) return;
      var ta = this.ta, v = ta.value;
      var s = ta.selectionStart, e = ta.selectionEnd;
      if (s > e) { var t = s; s = e; e = t; }
      var lh = this.lineHeight(), pt = this._padTop || 0, pl = this._padLeft || 0;
      var sLine = v.slice(0, s).split('\n').length;
      var sCol = s - (v.lastIndexOf('\n', s - 1) + 1);
      var lines = v.split('\n');
      var lineText = lines[sLine - 1] || '';
      /* каретка: left/top в координатах контента (слой сдвигается при скролле) */
      this.caretEl.style.left = (pl + this.caretColumnPx(lineText, sCol) - ta.scrollLeft) + 'px';
      this.caretEl.style.top = (pt + (sLine - 1) * lh) + 'px';
      this.caretEl.style.height = Math.max(8, lh) + 'px';
      /* выделение */
      var html = '';
      if (e > s) {
        var eLine = v.slice(0, e).split('\n').length;
        var first = Math.max(1, Math.floor(ta.scrollTop / lh));
        var last = first + Math.ceil(ta.clientHeight / lh) + 2;
        for (var k = sLine; k <= eLine && k <= last; k++) {
          if (k < first) continue;
          var top = pt + (k - 1) * lh;
          var lt = lines[k - 1] || '';
          var kStart = (k === sLine) ? s - (v.lastIndexOf('\n', s - 1) + 1) : 0;
          var kEnd = (k === eLine) ? e - (v.lastIndexOf('\n', e - 1) + 1) : lt.length + 1;
          var x1 = pl + this.caretColumnPx(lt, kStart) - ta.scrollLeft;
          if (k === sLine && k === eLine) {
            var w = this.caretColumnPx(lt, kEnd) - this.caretColumnPx(lt, kStart);
            if (w >= 1) html += '<div class="sband" style="top:' + top + 'px;left:' + x1 + 'px;width:' + w + 'px;height:' + lh + 'px"></div>';
          } else if (k === sLine) {
            html += '<div class="sband" style="top:' + top + 'px;left:' + x1 + 'px;right:' + pl + 'px;height:' + lh + 'px"></div>';
          } else if (k === eLine) {
            var w2 = this.caretColumnPx(lt, kEnd);
            if (w2 >= 1) html += '<div class="sband" style="top:' + top + 'px;left:' + (pl - ta.scrollLeft) + 'px;width:' + w2 + 'px;height:' + lh + 'px"></div>';
          } else {
            html += '<div class="sband" style="top:' + top + 'px;left:' + (pl - ta.scrollLeft) + 'px;right:' + pl + 'px;height:' + lh + 'px"></div>';
          }
        }
      }
      this.selBox.innerHTML = html;
    },
    updateStatus: function () {
      if (IDE.ui && IDE.ui.updatePosStatus) {
        var pos = this.ta.selectionStart;
        var before = this.ta.value.slice(0, pos);
        var line = before.split('\n').length;
        var col = pos - (before.lastIndexOf('\n') + 1) + 1;
        IDE.ui.updatePosStatus(line, col);
      }
    },

    /* ---------- метки строк ---------- */
    markError: function (line) { this.errLine = line || 0; this.renderLineLayer(this.ta.value.split('\n').length); },

    /* ---------- тур 41 (задание 2): комментарии строками ---------- */
    /** Ctrl+/: закомментировать выделенные строки (или текущую), повторно —
     *  раскомментировать. Токен комментария — из языка (python #, C-подобные //,
     *  КуМИР |); вставляется перед первым непустым символом, отступ сохраняется. */
    toggleComment: function () {
      if (this.plain) return;   /* тур 56: текстовые вкладки — без комментирования */
      var ta = this.ta;
      var lang = IDE.langs[this.langId] || IDE.langs.javascript;
      var token = (lang.hl && lang.hl.lineComments && lang.hl.lineComments[0]) || '//';
      var s = ta.selectionStart, en = ta.selectionEnd;
      var ls = ta.value.lastIndexOf('\n', s - 1) + 1;
      var le = ta.value.indexOf('\n', en); if (le < 0) le = ta.value.length;
      var lines = ta.value.slice(ls, le).split('\n');
      var nonEmpty = 0, commented = 0;
      lines.forEach(function (l) {
        if (!l.trim()) return;
        nonEmpty++;
        if (l.replace(/^[ \t]+/, '').indexOf(token) === 0) commented++;
      });
      var uncomment = nonEmpty > 0 && commented === nonEmpty;
      var escTok = token.replace(/[.*+?^[\]{}()|\\$]/g, '\\$&');
      var out = lines.map(function (l) {
        if (!l.trim()) return l;
        if (uncomment) return l.replace(new RegExp('(^|[ \t]+)' + escTok + ' ?'), function (m, sp) { return sp; });
        return l.replace(/^([ \t]*)/, function (m) { return m + token + ' '; });
      });
      var block = out.join('\n');
      ta.value = ta.value.slice(0, ls) + block + ta.value.slice(le);
      ta.selectionStart = ls;
      ta.selectionEnd = ls + block.length;
      this.render();
      this.updateCurLine();
      if (this.onChangeCb) this.onChangeCb();
    },

    /* ---------- клавиатура ---------- */
    onKey: function (e) {
      var ta = this.ta, self = this;
      var s = ta.selectionStart, en = ta.selectionEnd;
      var lineStart = ta.value.lastIndexOf('\n', s - 1) + 1;
      var lineText = ta.value.slice(lineStart, s);

      // автодополнение активно (тур 26: переработано)
      if (this.acActive) {
        // тур 27: первый ↓ — «войти в меню» (выделить текущий пункт, без перескока
        // на второй); повторные ↓/↑ двигают выбор. Enter после входа — выбрать.
        if (e.key === 'ArrowDown') { e.preventDefault(); this.acMove(this.acTouched ? 1 : 0); return false; }
        if (e.key === 'ArrowUp') { e.preventDefault(); this.acMove(this.acTouched ? -1 : 0); return false; }
        if (e.key === 'Escape') { e.preventDefault(); this.acHide(); return false; }
        // каретка уходит от слова — popup больше не актуален
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End' ||
            e.key === 'PageUp' || e.key === 'PageDown') this.acHide();
        // Tab — всегда принять; Enter — ТОЛЬКО если пользователь явно выбирал пункт
        // (стрелки ↑↓ или Ctrl+Space). Иначе Enter = перевод строки: раньше
        // протухший popup подменял Enter вставкой «rect()»/«rectMode …» —
        // жалоба тура 26
        if (e.key === 'Tab') { e.preventDefault(); this.acAccept(); return false; }
        if (e.key === 'Enter' && this.acTouched) { e.preventDefault(); this.acAccept(); return false; }
        if (e.key === 'Enter') this.acHide();   // закрыть и дать сработать переводу строки
      }

      // автозакрытие скобок/кавычек, skip-over, удаление пары (до Tab/Enter)
      if (!e.ctrlKey && !e.metaKey && !e.altKey && this.autoCloseKey(e)) return false;

      if (e.key === 'Tab') {
        e.preventDefault();
        if (s !== en || e.shiftKey) {
          // сдвиг выделенных строк
          var ls = ta.value.lastIndexOf('\n', s - 1) + 1;
          var le = ta.value.indexOf('\n', en); if (le < 0) le = ta.value.length;
          var block = ta.value.slice(ls, le);
          var shifted;
          var ts1 = this.tabSize || 4;   // тур 25: единица отступа — из настроек
          if (e.shiftKey) shifted = block.replace(new RegExp('^ {1,' + ts1 + '}', 'gm'), '');
          else shifted = block.replace(/^/gm, new Array(ts1 + 1).join(' '));
          ta.value = ta.value.slice(0, ls) + shifted + ta.value.slice(le);
          ta.selectionStart = ls; ta.selectionEnd = ls + shifted.length;
        } else {
          this.insert(new Array((this.tabSize || 4) + 1).join(' '));
        }
        this.render();
        if (this.onChangeCb) this.onChangeCb();
        return false;
      }
      /* тур 41 (задание 2): Ctrl+/ — закомментировать/раскомментировать
         выделенные строки (или текущую). e.code — физическая клавиша:
         работает и в русской раскладке; запасные варианты — по e.key */
      if ((e.ctrlKey || e.metaKey) && !e.altKey &&
          (e.code === 'Slash' || ['/', '?', '.', '№'].indexOf(e.key) >= 0)) {
        e.preventDefault();
        this.toggleComment();
        return false;
      }
      if (e.key === 'Enter') {
        // авто-отступ: копируем отступ, добавляем после :/begin/{ и т.п.
        e.preventDefault();
        var indent = (lineText.match(/^ */) || [''])[0];
        var ts2 = this.tabSize || 4;   // тур 25: шаг отступа — из настроек (по умолчанию 4)
        var extra = /(:|begin|нач|алг|\{|\(|\[)\s*$/.test(lineText.trim()) &&
          !/(else|иначе|elif)\s*:?\s*$/.test(lineText) ? new Array(ts2 + 1).join(' ') : '';
        // «курсор перед закрывающим словом» — только на ТЕКУЩЕЙ строке:
        // \s* в регэкспе съедает и \n, и Enter перед следующей строкой «else:»
        // ошибочно отнимал 2 пробела (особенно больно в Python)
        var restLn = (ta.value.slice(s, s + 16) || '').split('\n')[0];
        var closesBlock = /^\s*(end|кон|кц|все|elif|else|иначе|except|\})/.test(restLn);
        if (closesBlock && indent.length >= ts2) indent = indent.slice(ts2);
        this.insertTextAt('\n' + indent + extra, s, en);
        return false;
      }
      var tsB = this.tabSize || 4;
      if (e.key === 'Backspace' && s === en && new RegExp(' {' + tsB + '}$').test(lineText) && lineText.trim() === '') {
        e.preventDefault();
        this.insertTextAt(ta.value.slice(lineStart, s - tsB), lineStart, s);
        return false;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ' ') {
        e.preventDefault();
        this.acShow(true);
        return false;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F' || e.key === 'h')) {
        e.preventDefault();
        IDE.ui.openFind(e.key.toLowerCase() === 'h');
        return false;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        e.stopPropagation();   /* тур 39: иначе срабатывал и глобальный хендлер — двойной шаг */
        /* тур 39 (жалоба на клавиши): метод у РЕДАКТОРА — раньше вызывался
           несуществующий IDE.ui.findNext → TypeError; и строка поиска — из
           поля, иначе findNext работал только после Enter */
        var fInE = IDE.utils.qs('#findInput');
        this.findNext(e.shiftKey ? -1 : 1, fInE && fInE.value ? fInE.value : undefined);
        if (IDE.ui && IDE.ui.updateFindCount) IDE.ui.updateFindCount();
        return false;
      }
      if (e.key === 'Escape' && IDE.ui) { IDE.ui.closeFind(); }
      return true;
    },
    insertTextAt: function (text, s, e) {
      var ta = this.ta;
      ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
      ta.selectionStart = ta.selectionEnd = s + text.length;
      this.render();
      if (this.onChangeCb) this.onChangeCb();
    },
    /** Вставка с позицией каретки внутри (для пар скобок) */
    insertPairAt: function (text, caretBack, s, e) {
      var ta = this.ta;
      ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
      ta.selectionStart = ta.selectionEnd = s + caretBack;
      this.render();
      if (this.onChangeCb) this.onChangeCb();
    },

    /* ---------- автозакрытие скобок/кавычек + skip-over (фишка WebProcessing) ---------- */
    PAIRS: { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" },
    autoCloseKey: function (e) {
      var ta = this.ta, s = ta.selectionStart, en = ta.selectionEnd, ch = e.key;
      // 1) skip-over: ввод закрывающей, когда она уже стоит справа → перескок
      if (s === en && ta.value.charAt(en) === ch && (ch === ')' || ch === ']' || ch === '}' ||
          ch === '"' || ch === "'")) {
        // не сработает для открывающей кавычки — обрабатываем только эти
        e.preventDefault();
        ta.selectionStart = ta.selectionEnd = en + 1;
        this.render();
        return true;
      }
      // 2) автозакрытие: ( [ { " ' → пара; кавычка с выделением → обернуть
      if (this.PAIRS.hasOwnProperty(ch)) {
        // кавычка рядом с буквой не закрываем (апострофы в тексте/комментариях)
        if ((ch === '"' || ch === "'") && s === en &&
            /[\wа-яА-ЯёЁ]/.test(ta.value.charAt(s - 1) || '') &&
            !/[\wа-яА-ЯёЁ]/.test(ta.value.charAt(s) || '')) return false;
        e.preventDefault();
        if (s !== en && (ch === '"' || ch === "'")) {
          // обернуть выделение кавычками
          var inner = ta.value.slice(s, en);
          this.insertTextAt(ch + inner + ch, s, en);
          ta.selectionStart = s + 1; ta.selectionEnd = en + 1;
        } else {
          this.insertPairAt(ch + this.PAIRS[ch], 1, s, en);
        }
        return true;
      }
      // 3) Backspace между пустой парой () [] {} "" '' → удалить обе
      if (e.key === 'Backspace' && s === en && s > 0) {
        var a = ta.value.charAt(s - 1), b = ta.value.charAt(s);
        if (this.PAIRS[a] === b) {
          e.preventDefault();
          this.insertTextAt('', s - 1, s + 1);
          return true;
        }
      }
      return false;
    },

    /* ---------- автодополнение ---------- */
    acCandidates: function (prefix) {
      if (this.plain) return [];   /* тур 56: текстовые вкладки — без подсказок */
      var L = IDE.langs[this.langId] || {};
      var docs = (IDE.docs && IDE.docs.api) || [];
      var seen = {};
      var out = [];
      docs.forEach(function (d) {
        // группированные имена справки («noLoop / loop / redraw») — каждый
        // вариант отдельным пунктом: иначе вставка была «rectMode / ellipseMode /
        // imageMode()» целиком со слэшами (жалоба тура 26)
        var names = String(d.name).split(' / ');
        names.forEach(function (nm) {
          if (nm.toLowerCase().indexOf(prefix.toLowerCase()) === 0 && !seen[nm]) {
            seen[nm] = 1;
            out.push({ name: nm, sig: d.sig, desc: IDE.i18n.lang === 'en' ? d.descEn : d.desc, fn: true });
          }
        });
      });
      (L.builtins || []).concat(L.keywords || []).forEach(function (b) {
        if (b.toLowerCase().indexOf(prefix.toLowerCase()) === 0 && !seen[b]) {
          seen[b] = 1;
          out.push({ name: b, sig: '', desc: '', kw: true });
        }
      });
      return out.slice(0, 12);
    },
    acMaybeShow: function () {
      if (this.acActive) { this.acShow(); return; }
      var ta = this.ta;
      var s = ta.selectionStart;
      var before = ta.value.slice(Math.max(0, s - 40), s);
      var m = /[A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*$/.exec(before);
      if (m && m[0].length >= 2) this.acShow();
    },
    acShow: function (force) {
      var ta = this.ta;
      var s = ta.selectionStart;
      var before = ta.value.slice(Math.max(0, s - 60), s);
      var m = /[A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*$/.exec(before);
      var prefix = m ? m[0] : '';
      if (!force && (!prefix || prefix.length < 1)) { this.acHide(); return; }
      var items = this.acCandidates(prefix || '');
      if (!items.length) { this.acHide(); return; }
      this.acItems = items;
      this.acIndex = 0;
      this.acActive = true;
      this.acTouched = !!force;   // Ctrl+Space — явный вызов: Enter выбирает первый пункт
      this.acPrefix = prefix;
      var html = items.map(function (it, i) {
        return '<div class="ac-item' + (i === 0 ? ' sel' : '') + '" data-i="' + i + '">' +
          (it.fn ? '<b>' + it.name + '</b>' + U.esc(it.sig || '()') : U.esc(it.name)) +
          (it.desc ? '<small>' + U.esc(it.desc) + '</small>' : '') + '</div>';
      }).join('');
      this.ac.innerHTML = html;
      this.ac.style.display = 'block';
      // позиция каретки (тур 28: padding редактора + ИЗМЕРЕННАЯ ширина символа —
      // раньше 0.6em-прикидка уводила popup на десятки px при крупном шрифте)
      var lh = this.lineHeight();
      var line = ta.value.slice(0, s).split('\n').length;
      var col = s - (ta.value.lastIndexOf('\n', s - 1) + 1);
      if (!this._lh) this.syncMetrics();
      var cw = this._charW || (this._fs || 13) * 0.6;
      this.ac.style.top = ((this._padTop || 0) + (line - 1) * lh - ta.scrollTop + lh + 4) + 'px';
      this.ac.style.left = Math.min((this._padLeft || 0) + col * cw - ta.scrollLeft, Math.max(0, ta.clientWidth - 240)) + 'px';
      var self = this;
      this.ac.querySelectorAll('.ac-item').forEach(function (el) {
        el.onclick = function () { self.acIndex = +el.getAttribute('data-i'); self.acAccept(); };
      });
    },
    acHide: function () { this.acActive = false; this.acTouched = false; this.ac.style.display = 'none'; },
    acMove: function (d) {
      this.acTouched = true;   // пользователь явно ходит по списку — Enter выберет пункт
      this.acIndex = (this.acIndex + d + this.acItems.length) % this.acItems.length;
      var els = this.ac.querySelectorAll('.ac-item');
      els.forEach(function (el, i) { el.className = 'ac-item' + (i === this.acIndex ? ' sel' : ''); }, this);
      var selEl = els[this.acIndex];
      if (selEl) { try { selEl.scrollIntoViewIfNeeded ? selEl.scrollIntoViewIfNeeded(false) : selEl.scrollIntoView({ block: 'nearest' }); } catch (eSM) {} }
    },
    acAccept: function () {
      var it = this.acItems[this.acIndex];
      if (!it) return this.acHide();
      var ta = this.ta;
      var s = ta.selectionStart;
      // защита от протухшего popup: слово у каретки должно по-прежнему
      // совпадать с префиксом, по которому строился список
      var beforeA = ta.value.slice(Math.max(0, s - 60), s);
      var mA = /[A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*$/.exec(beforeA);
      if ((mA ? mA[0] : '') !== (this.acPrefix || '')) { this.acHide(); return; }
      var start = s - (this.acPrefix || '').length;
      var ins = it.name + (it.fn ? '()' : '');
      ta.value = ta.value.slice(0, start) + ins + ta.value.slice(s);
      ta.selectionStart = ta.selectionStart = start + (it.fn ? it.name.length + 1 : ins.length);
      ta.selectionEnd = ta.selectionStart;
      this.acHide();
      this.render();
      if (this.onChangeCb) this.onChangeCb();
      ta.focus();
    },

    /* ---------- поиск и замена ---------- */
    findCount: function (q) {
      if (!q) return 0;
      var re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      var m = this.ta.value.match(re);
      return m ? m.length : 0;
    },
    findNext: function (dir, q) {
      if (q !== undefined) this.findState.q = q;
      var q2 = this.findState.q;
      if (!q2) return;
      var ta = this.ta;
      var from = dir > 0 ? ta.selectionEnd : ta.selectionStart - q2.length;
      var idx = -1;
      if (dir > 0) idx = ta.value.indexOf(q2, from);
      else idx = ta.value.lastIndexOf(q2, Math.max(0, from - 1));
      if (idx < 0) idx = dir > 0 ? ta.value.indexOf(q2) : ta.value.lastIndexOf(q2); // wrap
      if (idx >= 0) {
        ta.focus();
        var line = ta.value.slice(0, idx).split('\n').length;
        this.gotoLine(line);   // скролл к строке (ставит каретку в её начало)
        /* тур 39: выделение — ПОСЛЕ gotoLine: он ставил selectionStart=End
           в начало строки и стирал выделение — F3 визуально «не работал» */
        ta.setSelectionRange(idx, idx + q2.length);
      }
      return idx;
    },
    replaceOne: function (q, r) {
      var ta = this.ta;
      if (ta.value.slice(ta.selectionStart, ta.selectionEnd) === q) {
        this.insertTextAt(r, ta.selectionStart, ta.selectionEnd);
        return this.findNext(1, q);
      }
      var idx = this.findNext(1, q);
      if (idx >= 0) {
        this.insertTextAt(r, idx, idx + q.length);
        this.findNext(1, q);
      }
    },
    replaceAll: function (q, r) {
      if (!q) return;
      var ta = this.ta;
      var re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      ta.value = ta.value.replace(re, r);
      this.render();
      if (this.onChangeCb) this.onChangeCb();
    }
  };
  IDE.editor = editor;
})();
