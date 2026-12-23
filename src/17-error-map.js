/* =====================================================================
   Тур 31: ERROR_MAP — единая классификация и формат сообщений об ошибках.
   Один модуль для всех 7 языков: типы (синтаксис/выполнение/предупреждение/
   стоп), единый формат «Тип (строка N[, колонка C]): сообщение», 💡-строка,
   классификация по тексту (деление на ноль, неизвестное имя, индекс…)
   и подсказки объявлений по языкам (парадигмы школьных языков).
   Группировка по типам в консоли сохраняется (см. 19-app.js). */
IDE.errors = (function () {
  var en = function () { return IDE.i18n.lang === 'en'; };

  /* ── Реестр типов сообщений (severity → цвет консоли) ── */
  var KINDS = {
    syntax:  { icon: '✗', sev: 'err',  i18n: 'errParse',    ru: 'Ошибка синтаксиса',    en: 'Syntax error' },
    runtime: { icon: '✗', sev: 'err',  i18n: 'errRuntime',  ru: 'Ошибка выполнения',    en: 'Runtime error' },
    error:   { icon: '✗', sev: 'err',  i18n: null,          ru: 'Ошибка',               en: 'Error' },
    warning: { icon: '⚠', sev: 'warn', i18n: null,          ru: 'Предупреждение',       en: 'Warning' },
    stop:    { icon: '■', sev: 'warn', i18n: 'programStopped', ru: 'Программа остановлена', en: 'Program stopped' }
  };

  function kindTitle(kind) {
    var k = KINDS[kind]; if (!k) return kind;
    return k.i18n && IDE.i18n.t ? IDE.i18n.t(k.i18n) : (en() ? k.en : k.ru);
  }

  /* ── Единый формат: «Тип (строка N[, колонка C]): сообщение» ──
     line == 0/null → позиция не показывается (тур 30: без «Строка 0») */
  function format(kind, line, col, msg) {
    var k = KINDS[kind] || KINDS.runtime;
    var loc = '';
    if (line) {
      loc = ' (' + (en() ? 'line ' : 'строка ') + line;
      if (kind === 'syntax' && col != null) loc += (en() ? ', col ' : ', колонка ') + col;
      loc += ')';
    }
    return k.icon + ' ' + kindTitle(kind) + loc + ': ' + msg;
  }

  /** 💡-строка подсказки (отдельной строкой консоли, как в туре 27+) */
  function hintLine(hint) { return '  💡 ' + hint; }

  /* ── Классификация по тексту сообщения (все 7 языков проходят
     через один и тот же рантайм, поэтому классы определяются регулярками;
     код класса используется для подсказок и статистики) ── */
  var CLASSES = [
    { code: 'divzero',       re: /Деление на ноль|Division by zero/i },
    { code: 'undef_name',    re: /не определена|is not defined/i },
    { code: 'undef_func',    re: /Функция «.+?» не определена|is not a function/i },
    { code: 'index_range',   re: /вне диапазона|out of range/i },
    { code: 'unclosed_str',  re: /Незакрытая строка|Unterminated string/i },
    { code: 'unclosed',      re: /Ожидалось [»)\]}]|expected/i },
    { code: 'type',          re: /тип|type/i },
    { code: 'stop',          re: /StopSignal|остановлена пользователем/i }
  ];
  function classify(msg) {
    msg = String(msg || '');
    for (var i = 0; i < CLASSES.length; i++) if (CLASSES[i].re.test(msg)) return CLASSES[i].code;
    return 'other';
  }

  /* ── Подсказки «как объявить переменную» по языкам (тур 27; тур 31 —
     единая таблица вместо разбросанных switch) ── */
  var DECL_HINTS = {
    pascal: function (v) { return 'Pascal требует объявлять переменные: добавьте «' + v + ': integer;» в секцию var.'; },
    kumir:  function (v) { return 'Объявите переменную в начале алгоритма: «цел ' + v + '» (или вещ/лит/лог).'; },
    c:      function (v) { return 'C требует объявления: добавьте «int ' + v + ';» (или double/string) до использования.'; },
    java:   function (v) { return 'Java требует объявления: добавьте «int ' + v + ';» (или double/String) до использования.'; },
    javascript: function (v) { return 'Объявите переменную: «var ' + v + '» / «let ' + v + '», либо проверьте написание.'; },
    onesc:  function (v) { return 'Объявите переменную на верхнем уровне модуля: «Перем ' + v + ';» — либо это локальная переменная другой процедуры.'; }
  };
  function declHint(varName, langId) {
    var f = DECL_HINTS[langId];
    return f ? f(varName) : null;
  }

  return { KINDS: KINDS, CLASSES: CLASSES, format: format, hintLine: hintLine,
           classify: classify, declHint: declHint, kindTitle: kindTitle };
})();
