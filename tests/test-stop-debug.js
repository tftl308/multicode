/* Тест стоп-кнопки, живых переменных во время draw (тур 13: отладка удалена)
   и ошибок несуществующих функций — в jsdom на собранном index.html. */
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM } = require(path.join(__dirname, '..', 'node_modules', 'jsdom'));

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
const w = dom.window;

let fails = 0;
const ok = (n, c) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n); if (!c) fails++; };
const step = (ms, fn) => new Promise(r => setTimeout(() => r(fn && fn()), ms));
const cout = () => w.document.getElementById('consoleOut').textContent;

(async () => {
  await step(1100);
  const IDE = w.IDE;

  /* ── 1. СТОП бесконечного цикла ── */
  IDE.editor.setText('s = 0\nwhile True:\n    s = s + 1\n');
  IDE.app.run();
  await step(400);
  ok('цикл: running', IDE.app.state.running === true);
  ok('цикл: Стоп доступен', w.document.getElementById('btnStop').disabled === false);
  IDE.app.stop();
  await step(150);
  ok('цикл: остановлен', IDE.app.rt.stopped === true && IDE.app.state.running === false);
  ok('цикл: сообщение об остановке', /остановлена/i.test(cout()));

  /* ── 2. СТОП анимации (кнопка больше не блокируется) ── */
  IDE.editor.setText('def draw():\n    drawCircle(100, 100, 20, "red")\n');
  IDE.app.run();
  await step(600);
  ok('анимация: цикл идёт', IDE.gfx.looping === true);
  ok('анимация: Стоп ДОСТУПЕН', w.document.getElementById('btnStop').disabled === false);
  ok('анимация: статус anim', /анимация|animation/.test(w.document.getElementById('runState').textContent));
  IDE.app.stop();
  await step(150);
  ok('анимация: остановлена', IDE.gfx.looping === false);
  ok('анимация: Стоп снова выключен', w.document.getElementById('btnStop').disabled === true);

  /* ── 3. РЕЖИМ ОТЛАДКИ УДАЛЁН: кнопки скрыты, вместо них — живые переменные ── */
  ok('дебаг: кнопок отладчика нет в DOM (код удалён полностью, тур 22)', !w.document.getElementById('btnDebug') &&
    !w.document.getElementById('btnStep') && !w.document.getElementById('btnCont'));

  /* ── 3b. ЖИВЫЕ ПЕРЕМЕННЫЕ: только панель, только при изменении (консоль чистая) ── */
  IDE.app.setLanguage('python');
  IDE.editor.setText('n = 0\ns = "start"\ndef setup():\n    size(100, 100)\ndef draw():\n    global n\n    n = n + 1\n');
  IDE.app.run();
  await step(900);
  const liveConsole = cout();
  ok('живые переменные: консоль БЕЗ вывода по кадрам (⟳ нет)', !/⟳/.test(liveConsole));
  ok('живые переменные: консоль без значений вида «n=… (было …)»', !/n=\d+ \(было/.test(liveConsole));
  var vrows = w.document.querySelectorAll('#varsTable tbody tr');
  var nRow = null;
  for (var vri = 0; vri < vrows.length; vri++) if (/^n$/.test(vrows[vri].children[0].textContent)) nRow = vrows[vri];
  ok('живые переменные: панель обновляется (n растёт)', nRow && parseInt(nRow.children[1].textContent, 10) > 0);
  var nBefore = nRow ? parseInt(nRow.children[1].textContent, 10) : 0;
  await step(500);
  var vrows2 = w.document.querySelectorAll('#varsTable tbody tr');
  var nRow2 = null;
  for (var vrj = 0; vrj < vrows2.length; vrj++) if (/^n$/.test(vrows2[vrj].children[0].textContent)) nRow2 = vrows2[vrj];
  ok('живые переменные: значение растёт во времени', nRow2 && parseInt(nRow2.children[1].textContent, 10) > nBefore);
  ok('живые переменные: Стоп доступен во время draw', w.document.getElementById('btnStop').disabled === false);
  IDE.app.stop();
  await step(200);
  ok('живые переменные: анимация остановлена', IDE.gfx.looping === false);
  IDE.app.setLanguage('javascript');

  /* ── 3c. ПОРЯДОК ЗАПУСКА: глобальные → setup → draw ── */
  IDE.app.setLanguage('python');
  IDE.editor.setText('seq = [\"G\"]\ndef setup():\n    seq.append(\"S\")\ndef draw():\n    if \"D\" not in seq:\n        seq.append(\"D\")\n        print(\"-\".join(seq))\n');
  IDE.app.run();
  await step(900);
  ok('порядок запуска: глобальные → setup → draw', /G-S-D/.test(cout()));
  IDE.app.stop();

  /* ── 3d. ПРАВАЯ КНОПКА МЫШИ: меню браузера подавлено ── */
  const cvs = w.document.getElementById('canvas');
  const cev = new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  cvs.dispatchEvent(cev);
  ok('правая кнопка: контекстное меню подавлено', cev.defaultPrevented === true);
  const mdown = new w.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 });
  cvs.dispatchEvent(mdown);
  ok('правая кнопка: mouseButton = RIGHT', w.IDE.gfx.mouse.button === 39);

  /* ── 3d2. ОТДЕЛЕНИЕ ОКНА: холст переносится, анимация только там ── */
  var popups = [];
  w.open = function () {
    var fake = { closed: false, focusCount: 0,
      document: { title: '', body: { style: {}, appendChild: function (n) { this.kids = this.kids || []; this.kids.push(n); } },
                  createElement: function (t) { return w.document.createElement(t); }, addEventListener: function () {} },
      focus: function () { this.focusCount++; }, addEventListener: function () {} };
    popups.push(fake);
    return fake;
  };
  const wrapEl = w.document.getElementById('canvasWrap');
  const cvsEl = w.document.getElementById('canvas');
  ok('отделение: холст переносится в окно', IDE.gfx.detach() === true &&
    w.document.getElementById('canvasPlaceholder') !== null && wrapEl.contains(cvsEl) === false);
  ok('отделение: повторный detach поднимает то же окно', IDE.gfx.detach() === true && popups.length === 1 && popups[0].focusCount === 1);
  popups[0].closed = true;
  await step(500);
  ok('отделение: закрыли окно — холст вернулся', w.document.getElementById('canvasPlaceholder') === null && wrapEl.contains(cvsEl) === true);

  /* ── 3d3. КОНСОЛЬ-REPL: API-функции доступны (sqrt и т.д.) ── */
  IDE.app.setLanguage('python');
  IDE.editor.setText('x = 2\n');
  IDE.app.run();
  await step(400);
  IDE.app.consoleEval('x * 3');
  IDE.app.consoleEval('sqrt(16)');
  await step(400);   // тур 27: REPL асинхронный (парсинг + исполнение)
  const consOut = cout();
  // тур 27: REPL печатает значение языковым print (без «=»), каждый вывод — своя строка-div
  ok('консоль: переменные программы (x*3=6)', /x \* 3[^]*6/.test(consOut) && !/не определена/.test(consOut));
  ok('консоль: API-функции (sqrt(16)=4)', /sqrt\(16\)[^]*4/.test(consOut));
  IDE.app.stop();

  /* ── 3d3b. РЕДАКТОР: гуттер/подсветка/выравнивание при любом шрифте (11–40px) ── */
  (function () {
    var E = IDE.editor;
    for (var szI = 0; szI < [20, 40].length; szI++) {
      var sz = [20, 40][szI];
      IDE.app.settings.fontSize = sz;
      IDE.app.applySettings(IDE.app.settings);
      var wantLh = Math.round(sz * 1.45) + 'px';
      var els = ['editor', 'highlight', 'gutter'];
      var allOk = true;
      for (var ei = 0; ei < els.length; ei++) {
        var st = w.document.getElementById(els[ei]).getAttribute('style') || '';
        if (st.indexOf('font-size: ' + sz + 'px') < 0 || st.indexOf('line-height: ' + wantLh) < 0) allOk = false;
      }
      ok('выравнивание @' + sz + 'px: шрифт и line-height (' + wantLh + ') на редакторе/подсветке/гуттере', allOk);
      E.setText('a = 1\nb = 2\nc = 3\n');
      E.ta.selectionStart = E.ta.selectionEnd = E.getText().indexOf('b');
      E.updateCurLine();
      var cur = w.document.querySelector('#lineLayer .cl.cur');
      // тур 28: top включает padding-top редактора (строки кода начинаются после отступа)
      var wantTop = (E._padTop || 6) + E._lh + 'px';
      ok('подсветка текущей строки @' + sz + 'px: top = ' + wantTop + ', height = ' + wantLh,
        cur && cur.style.top === wantTop && cur.style.height === wantLh);
    }
    IDE.app.settings.fontSize = 13;
    IDE.app.applySettings(IDE.app.settings);
  })();

  /* ── 3d3c. ENTER в Python: отступ внутри вложенной конструкции сохраняется ── */
  (function () {
    var E = IDE.editor;
    IDE.app.setLanguage('python');
    // курсор в конец строки внутри вложенного if, следующая строка «else:» —
    // раньше Enter ошибочно отнимал 2 пробела (\s* съедал \n)
    E.setText('if a:\n    if b:\n        x = 1\n    else:\n        y = 2\n');
    var pos = E.getText().indexOf('x = 1') + 5;
    E.ta.selectionStart = E.ta.selectionEnd = pos;
    E.onKey({ key: 'Enter', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: function () {} });
    ok('Enter внутри вложенного if: отступ сохранён (8 пробелов)', /x = 1\n {8}/.test(E.getText()) && !/x = 1\n {6}\n/.test(E.getText()));
    // Enter после «:» — автоуглубление
    E.setText('if a:\n    pass\n');
    pos = E.getText().indexOf(':') + 1;
    E.ta.selectionStart = E.ta.selectionEnd = pos;
    E.onKey({ key: 'Enter', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: function () {} });
    ok('Enter после «:» — автоуглубление (+2)', /if a:\n {2}/.test(E.getText()));
    ok('редактор: wrap=off — горизонтальный ползунок', E.ta.getAttribute('wrap') === 'off');
  })();

  /* ── 3d3d. DEBOUNCE подсветки: input не рендерит мгновенно, через ~100 мс — да ── */
  IDE.app.setLanguage('python');
  IDE.editor.setText('if x > 0:\n');
  var hlEl = w.document.getElementById('highlight');
  var hadKwBefore = /tk-kw/.test(hlEl.innerHTML);
  // имитируем быстрый набор: несколько input-событий подряд
  IDE.editor.setText('if x > 0:\n    print(x)\n');
  for (var di = 0; di < 3; di++) IDE.editor.ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  var soonAfter = /print/.test(hlEl.textContent) && /tk-kw/.test(hlEl.innerHTML);
  await step(400);   // debounce сработал
  var afterDebounce = /print/.test(hlEl.textContent) && /tk-kw/.test(hlEl.innerHTML);
  ok('debounce: после паузы подсветка обновилась', afterDebounce === true);

  /* ── 3d4. ЛИНТЕР: «//» в Python — целочисленное деление, не комментарий ── */
  IDE.editor.setText('x = 10 // 2\nprint(x)\n');
  IDE.app.liveCheck();
  ok('линтер: 10 // 2 без ложного предупреждения', !/show/.test(w.document.getElementById('errBanner').className));

  /* ── 3e. БАННЕР ОШИБОК: крестик скрывает до следующего запуска ── */
  IDE.editor.setText('x = = 1\ny = 2\n');
  IDE.app.liveCheck();
  const bannerEl = w.document.getElementById('errBanner');
  ok('баннер: показывается при ошибке', /show/.test(bannerEl.className));
  w.document.getElementById('errBannerClose').click();
  ok('баннер: скрыт крестиком', !/show/.test(bannerEl.className));
  IDE.app.liveCheck();
  ok('баннер: не возвращается после скрытия', !/show/.test(bannerEl.className));
  IDE.app.run();
  await step(250);
  IDE.app.liveCheck();
  ok('баннер: после запуска снова показывается', /show/.test(bannerEl.className));

  /* ── 3e2. setup/draw — авто-глобал (школьная модель); подсказка global для обычных функций ── */
  w.document.getElementById('consoleOut').innerHTML = '';
  IDE.editor.setText('def setup():\n    size(200, 200)\n    game = 5\n\ndef draw():\n    print(game)\n');
  IDE.app.run();
  await step(700);
  ok('авто-глобал: game из setup видна в draw (без global)', /5/.test(cout()) && !/не определена/.test(cout()));
  IDE.app.stop();
  w.document.getElementById('consoleOut').innerHTML = '';
  IDE.editor.setText('def helper():\n    score = 3\n\ndef draw():\n    helper()\n    print(score)\n');
  IDE.app.run();
  await step(600);
  ok('подсказка: ошибка «score не определена» (обычная функция)', /«score» не определена/.test(cout()));
  ok('подсказка: «добавьте global score»', /global score/.test(cout()));
  IDE.app.stop();

  /* ── 3f. ЖИВЫЕ ПЕРЕМЕННЫЕ: мутации списков видны, панель сразу после setup ── */
  w.document.getElementById('consoleOut').innerHTML = '';
  IDE.editor.setText('c = [0, 0, 0]\ns = 0\ndef setup():\n    size(100, 100)\ndef draw():\n    c[0] = c[0] + 1\n    s = c[0]\n');
  IDE.app.run();
  await step(300);
  var vrows3 = w.document.querySelectorAll('#varsTable tbody tr');
  var cRow = null;
  for (var ci2 = 0; ci2 < vrows3.length; ci2++) if (/^c$/.test(vrows3[ci2].children[0].textContent)) cRow = vrows3[ci2];
  ok('живые переменные: панель сразу после setup', cRow !== null);
  await step(900);
  var vrowsC = w.document.querySelectorAll('#varsTable tbody tr');
  var cRow2 = null;
  for (var cj2 = 0; cj2 < vrowsC.length; cj2++) if (/^c$/.test(vrowsC[cj2].children[0].textContent)) cRow2 = vrowsC[cj2];
  var cVal = cRow2 ? parseInt((/\[(\d+)/.exec(cRow2.children[1].textContent) || [0, '0'])[1], 10) : -1;
  ok('живые переменные: мутация списка видна в ПАНЕЛИ (c растёт)', cVal > 0);
  ok('живые переменные: при этом консоль чистая (⟳ нет)', !/⟳/.test(cout()));
  IDE.app.stop();

  /* ── 3g. СКЕТЧ ПОЛЬЗОВАТЕЛЯ (uploads/no.txt, эпидемия v2) ── */
  const noSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'uploads', 'no.txt'), 'utf8');
  w.document.getElementById('consoleOut').innerHTML = '';
  IDE.editor.setText(noSrc);
  IDE.app.run();
  await step(1600);
  ok('no.txt: анимация идёт', IDE.gfx.looping === true);
  ok('no.txt: ошибок выполнения нет', !/✗/.test(cout()));
  ok('no.txt: консоль БЕЗ спама переменных (⟳ нет)', !/⟳/.test(cout()) && !/[xc]=\[/.test(cout()));
  var nvrows = w.document.querySelectorAll('#varsTable tbody tr');
  var hasC2 = false, hasX2 = false, xVal1 = '';
  for (var ni = 0; ni < nvrows.length; ni++) {
    if (/^c$/.test(nvrows[ni].children[0].textContent)) hasC2 = true;
    if (/^x$/.test(nvrows[ni].children[0].textContent)) { hasX2 = true; xVal1 = nvrows[ni].children[1].textContent; }
  }
  ok('no.txt: панель показывает списки c и x', hasC2 && hasX2);
  await step(700);   // люди двигаются — значения x должны измениться в панели
  var nvrows2 = w.document.querySelectorAll('#varsTable tbody tr');
  var xVal2 = '';
  for (var nj = 0; nj < nvrows2.length; nj++) if (/^x$/.test(nvrows2[nj].children[0].textContent)) xVal2 = nvrows2[nj].children[1].textContent;
  ok('no.txt: панель обновилась при изменении x', xVal2 !== '' && xVal2 !== xVal1);
  IDE.app.stop();
  await step(150);

  /* ── 3h. МУЛЬТИЗАГРУЗКА ДОПОЛНИТЕЛЬНЫХ ФАЙЛОВ: несколько за раз ── */
  IDE.app.state.projectName = 'multitest';
  IDE.app.state.assets = [];
  var saveStub = IDE.store.saveProject; IDE.store.saveProject = function () {};
  var pane = IDE.ui.projectFilesPane();
  var finp = pane.querySelector('input[type=file]');
  ok('мультивыбор: атрибут multiple у загрузки файлов', finp && finp.multiple === true);
  var flist = [new w.File(['aa'], 'a.txt', { type: 'text/plain' }),
               new w.File(['bb'], 'b.txt', { type: 'text/plain' })];
  Object.defineProperty(finp, 'files', { value: flist });
  finp.dispatchEvent(new w.Event('change', { bubbles: true }));
  await step(400);
  ok('мультивыбор: оба файла загружены за раз (' + IDE.app.state.assets.length + ' шт.)', IDE.app.state.assets.length === 2);
  IDE.store.saveProject = saveStub;

  /* ── 3i. P0-АУДИТ: изоляция кода, ошибка setup(), JS-fallback по подтверждению ── */
  IDE.app.setLanguage('python');
  IDE.editor.setText('print(window)\n');
  IDE.app.run();
  await step(400);
  ok('изоляция: python не достигает window', /Переменная «window» не определена/.test(cout()));
  IDE.app.stop();
  w.document.getElementById('consoleOut').innerHTML = '';
  IDE.editor.setText('def setup():\n    size(200, 200)\n    nosuchfunc(1)\n\ndef draw():\n    pass\n');
  IDE.app.run();
  await step(400);
  ok('P0: ошибка внутри setup() сообщается', /Функция «nosuchfunc» не определена/.test(cout()));
  ok('P0: после ошибки setup программа остановлена', IDE.app.state.running === false && IDE.gfx.looping === false);
  IDE.app.stop();
  var prevConfirm = w.confirm;
  w.confirm = function () { return false; };
  IDE.app.setLanguage('javascript');
  w.document.getElementById('consoleOut').innerHTML = '';
  IDE.editor.setText('var f = x => x * 2;\nconsole.log(f(21));\n');
  IDE.app.run();
  await step(350);
  ok('P0: JS-fallback НЕ включается молча — ошибка разбора', !/нативн/i.test(cout()) && /✗/.test(cout()));
  w.confirm = function () { return true; };
  w.document.getElementById('consoleOut').innerHTML = '';
  IDE.editor.setText('var f = x => x * 2;\nprint(f(21));\nprint(typeof window);\n');
  IDE.app.run();
  await step(500);
  ok('P0: нативный запуск (подтверждён): API работает (f.apply)', /42/.test(cout()) && !/✗/.test(cout()));
  ok('P0: нативный запуск: window затенён', /undefined/.test(cout()));
  IDE.app.stop();
  w.confirm = prevConfirm || function () { return false; };

  /* ── 3j. ТУР 22: координаты мыши при pixelDensity>1 — логические ── */
  IDE.app.setLanguage('python');
  IDE.editor.setText('def setup():\n    size(400, 300)\n    pixelDensity(2)\n');
  IDE.app.run();
  await step(600);
  ok('мышь: gfx.W/H логические при pixelDensity(2)', IDE.gfx.W === 400 && IDE.gfx.H === 300);
  var cvEl = w.document.getElementById('canvas');
  cvEl.getBoundingClientRect = function () { return { left: 0, top: 0, width: 400, height: 300 }; };
  cvEl.dispatchEvent(new w.MouseEvent('mousemove', { clientX: 200, clientY: 150, bubbles: true }));
  ok('мышь: координаты логические (200,150), не физические', IDE.gfx.mouse.x === 200 && IDE.gfx.mouse.y === 150);
  IDE.app.stop();
  await step(150);

  /* ── 4. Несуществующая функция: дружелюбная ошибка ── */
  IDE.editor.setText('x = 5\nprint(foo(x))\n');
  IDE.app.run();
  await step(900);
  const t4 = cout();
  ok('ошибка: «Функция «foo» не определена»', /Функция «foo» не определена/.test(t4));
  ok('ошибка: без сырого JS-текста', !/foo is not defined/.test(t4));
  ok('ошибка: есть подсказка 💡', /💡/.test(t4));

  /* ── 5. Опечатка: подсказка похожей функции ── */
  IDE.editor.setText('drawCirkle(1, 2, 3, "red")\n');
  IDE.app.run();
  await step(900);
  ok('опечатка: подсказка «drawCircle»', /drawCircle/.test(cout()));
  // и линтер живой проверки предупреждает ещё до запуска
  IDE.editor.setText('print(ellips(1))\n');
  IDE.editor.onInput && IDE.editor.onInput();
  IDE.app.liveCheck();
  await step(100);
  const banner = w.document.getElementById('errBannerText');
  ok('линтер: предупреждение до запуска', banner && /ellips/.test(banner.textContent) && /не определена/.test(banner.textContent));

  /* ── 6. Несуществующий метод ── */
  IDE.editor.setText('x = [1, 2]\nx.banana(1)\n');
  IDE.app.run();
  await step(900);
  ok('метод: «Неизвестный метод .banana()»', /Неизвестный метод \.banana\(\)/.test(cout()));

  /* ── 7. ТУР 24: гонка при быстром повторном запуске ──
     A: delay(3000) → pr A висит на таймере. Через 300 мс — запуск B (анимация).
     В 3.4 с таймер A стреляет: rt A stopped → pr A отклоняется StopSignal'ом.
     СТАРЫЙ error-handler не должен глушить состояние НОВОГО запуска. */
  IDE.editor.setText('print("A start")\ndelay(3000)\nprint("A end")\n');
  IDE.app.run();
  await step(300);
  ok('гонка: A работает', IDE.app.state.running === true);
  IDE.editor.setText('def draw():\n    drawCircle(100, 100, 20, "red")\n');
  IDE.app.run();
  await step(400);
  const btnStop = w.document.getElementById('btnStop');
  ok('гонка: B анимируется', IDE.gfx.looping === true);
  ok('гонка: Стоп доступен у B', btnStop.disabled === false);
  await step(3000);   // таймер A выстрелил, StopSignal обработан
  ok('гонка: анимация B жива после отклонения A', IDE.gfx.looping === true);
  ok('гонка: Стоп ВСЁ ЕЩЁ доступен', btnStop.disabled === false);
  ok('гонка: нет посторонней «остановлена»', !/остановлена/i.test(cout().split('A start').pop()));
  IDE.app.stop();
  await step(150);
  ok('гонка: B останавливается штатно', IDE.gfx.looping === false && btnStop.disabled === true);

  console.log(fails ? `FAIL: ${fails}` : 'OK: стоп/отладка/ошибки (test-stop-debug)');
  dom.window.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH:', e); process.exit(2); });
