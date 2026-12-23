/* Тур 28 (п.2, п.3): панель «Переменные».
 * п.2 — функции НЕ выводятся (только данные со значением);
 * п.3 — настройка «Показывать значения переменных» выключает панель
 * (тяжёлые проекты/слабые ПК) и тяжёлый дифф значений в кадре анимации.
 * Запуск: node tests/test-vars-panel.js */
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM } = require(path.join(__dirname, '..', 'node_modules', 'jsdom'));
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
const w = dom.window;
const step = (ms) => new Promise(r => setTimeout(r, ms));

let fails = 0;
const ok = (c, n, extra) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra ? ' → ' + extra : '')); if (!c) fails++; };

(async () => {
  await step(1100);
  const IDE = w.IDE;
  const rows = () => w.document.querySelectorAll('#varsTable tbody tr');
  const emptyText = () => w.document.getElementById('varsEmpty').textContent;

  // ── п.2: функции не выводятся ──
  IDE.app.applySettings(Object.assign({}, IDE.app.settings, { varsPanel: true }));
  IDE.ui.showVars({
    x: 2, setup: function () {}, draw: function () {}, helper: function () {},
    __service: 1, name: 'cat'
  }, false);
  ok(rows().length === 2, 'функции НЕ выводятся: только данные (x, name)', 'строк: ' + rows().length);
  ok(!/функция|function/.test(w.document.getElementById('varsTable').textContent),
    'в таблице нет строк «⟨функция⟩»');
  ok(!/__service/.test(w.document.getElementById('varsTable').textContent), 'служебные __имена скрыты');

  // ── п.3: настройка выключает панель ──
  IDE.app.applySettings(Object.assign({}, IDE.app.settings, { varsPanel: false }));
  IDE.ui.showVars({ y: 5, z: 7 }, false);
  ok(rows().length === 0, 'при выключенной настройке таблица пуста');
  ok(/отключён|turned off/i.test(emptyText()), 'подсказка «отключено в настройках (⚙)»', emptyText());

  // настройка присутствует в диалоге ⚙
  IDE.ui.openSettings();
  const setBody = w.document.querySelector('.modal .modal-body');
  ok(/Показывать значения переменных/.test(setBody.textContent), 'в ⚙ есть строка «Показывать значения переменных»');
  const chk = setBody.querySelector('input[type=checkbox]');
  ok(!!chk, 'чекбоксы настроек на месте');
  IDE.ui.closeAllModals();

  // ── живой прогон: анимация с выключенной панелью не ломает запуск и не заполняет таблицу ──
  IDE.editor.setText('x = 0\ndef setup():\n    size(200, 100)\ndef draw():\n    x = x + 1\n    circle(x % 90, 50, 20)\n');
  IDE.app.run();
  await step(1200);
  ok(rows().length === 0, 'во время анимации с выключенной панелью — таблица пуста');
  ok(/отключён/.test(emptyText()), 'панель показывает подсказку про ⚙');
  IDE.app.stop();

  // ── обратное включение: значения появляются, функции — нет ──
  IDE.app.applySettings(Object.assign({}, IDE.app.settings, { varsPanel: true }));
  IDE.app.run();
  await step(1200);
  ok(rows().length > 0, 'после включения настройки значения показываются', 'строк: ' + rows().length);
  const cells = Array.prototype.slice.call(w.document.querySelectorAll('#varsTable tbody tr td:first-child')).map(td => td.textContent);
  ok(cells.indexOf('x') >= 0, 'переменная x видна в панели', cells.join(','));
  ok(!/функция/.test(w.document.getElementById('varsTable').textContent), 'setup/draw в таблице нет (это функции)');
  IDE.app.stop();

  /* ══ тур 31, задание 12: статический анализ до запуска ══ */
  // после запуска S существует — статика не должна мешать живым значениям
  // (проверяем на свежей странице не нужно: этот dom уже запускал программу)

  // 1) извлечение имён: верхний уровень + вложенные блоки, без функций/классов
  {
    const ast = IDE.langs.python.parse(
      'x = 1\n' +
      'for i in range(3):\n' +
      '    s = i * 2\n' +
      'if x > 0:\n' +
      '    flag = True\n' +
      'def helper():\n' +
      '    local_var = 5\n' +
      'class Ball:\n' +
      '    pass\n');
    const names = IDE.app.staticVarNames(ast);
    ok(['x', 'i', 's', 'flag'].every(n => names.includes(n)), 'статика: верхний уровень + вложенные блоки', JSON.stringify(names));
    ok(!names.includes('local_var'), 'статика: локальные функции не извлекаются');
  }
  // 2) var-секция Pascal и «Перем» 1С
  {
    const pAst = IDE.langs.pascal.parse('program P;\nvar a: integer;\nbegin\n  a := 3;\n  writeln(a);\nend.');
    ok(IDE.app.staticVarNames(pAst).includes('a'), 'статика: var-секция Pascal');
    const oAst = IDE.langs.onesc.parse('Перем счётчик;\nПроцедура setup()\n    счётчик = 1\n    Сообщить(счётчик)\nКонецПроцедуры');
    ok(IDE.app.staticVarNames(oAst).includes('счётчик'), 'статика: «Перем» 1С (globaldecl)');
  }
  // 3) панель до запуска: имена + «(не инициализирована)»
  {
    // эмулируем «до запуска»: чистим S и таблицу
    IDE.app.S = null;
    IDE.ui.showVarsStatic(['alpha', 'beta']);
    const rowsS = w.document.querySelectorAll('#varsTable tbody tr');
    ok(rowsS.length === 2, 'статика: 2 строки в панели', 'строк: ' + rowsS.length);
    ok(/не инициализирована/.test(w.document.getElementById('varsTable').textContent), 'статика: пометка «(не инициализирована)»');
    // updateStaticVars: полный путь с парсером (дебаунс пропускаем — вызов вручную)
    IDE.editor.setText('q = 1\nw2 = 2\n');
    IDE.app.state.lang = 'python';
    IDE.app.updateStaticVars();
    const cellsS = Array.prototype.slice.call(w.document.querySelectorAll('#varsTable tbody tr td:first-child')).map(td => td.textContent);
    ok(cellsS.join(',') === 'q,w2', 'статика: updateStaticVars извлекает q, w2', cellsS.join(','));
    // выключенная панель — таблица не заполняется
    IDE.app.applySettings(Object.assign({}, IDE.app.settings, { varsPanel: false }));
    IDE.ui.showVarsStatic(['nope']);
    const offRows = w.document.querySelectorAll('#varsTable tbody tr');
    ok(offRows.length === 2, 'статика: при выключенной панели ничего не добавляется', 'строк: ' + offRows.length);
    IDE.app.applySettings(Object.assign({}, IDE.app.settings, { varsPanel: true }));
    // битый синтаксис — панель не ломается
    IDE.editor.setText('x = = =\n');
    IDE.app.updateStaticVars();
    ok(w.document.querySelectorAll('#varsTable tbody tr').length === 2, 'статика: битый синтаксис не трогает панель');
  }

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails : '\n═ ПАНЕЛЬ ПЕРЕМЕННЫХ (ТУР 28+31): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
