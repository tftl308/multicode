/* Тур 40 — задание 3: устойчивость отображения редактора (реальный Chrome).
 * Жалоба: «в последних турах опять появляются у детей ошибки в отображении
 * курсора, строк и строки подсветки. иногда после 150 строки пропадает
 * возможность скролла, текст зависает».
 *
 * Проверяем защитные механизмы, исключающие зависание ЛЮБОЙ ценой:
 *  1) троттлинг renderSoon: при вводе без паузы (автоповтор клавиши) подсветка
 *     не «замерзает» — раньше debounce сбрасывался каждым input-событием;
 *  2) самозаживление: если слой подсветки отстал/пуст — первый же скролл
 *     перерисовывает его (курсор, номера строк и строка подсветки сходятся);
 *  3) аварийный режим: при исключении в раскраске — ошибка в консоль и рендер
 *     без подсветки, текст не пропадает (раньше исключение глоталось молча
 *     и слой замирал навсегда);
 *  4) длинный файл (400 строк) + шрифт 80px: слои синхронны при скролле;
 *  5) overflow-anchor: none на слоях (страховка от scroll anchoring Chrome).
 * Запуск: node tests/test-tour40-chrome.js */
'use strict';
var path = require('path');
var fs = require('fs');

var CHROME = '/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell';
if (!fs.existsSync(CHROME))
  CHROME = '/tmp/pptr/chrome-headless-shell/linux-153.0.8010.52/chrome-headless-shell-linux64/chrome-headless-shell';
var puppeteer = require(path.join(__dirname, '..', 'node_modules', 'puppeteer-core'));

var fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

var main = async function () {
  var b = await puppeteer.launch({
    executablePath: CHROME,
    args: ['--no-sandbox', '--force-device-scale-factor=1']
  });
  var pg = await b.newPage();
  var pageErrors = [], consoleErrors = [];
  pg.on('pageerror', function (e) { pageErrors.push(String(e)); });
  pg.on('console', function (m) { if (m.type() === 'error') consoleErrors.push(m.text()); });
  await pg.setViewport({ width: 1280, height: 800 });
  await pg.goto('file://' + path.join(__dirname, '..', 'index.html'));
  await new Promise(function (r) { setTimeout(r, 1200); });

  var loadLong = function (n) {
    return pg.evaluate(function (n) {
      var t = '';
      for (var i = 1; i <= n; i++) t += 'x' + i + ' = ' + i + '  # строка ' + i + '\n';
      IDE.editor.setText(t);
      return t;
    }, n);
  };

  console.log('── 1. Троттлинг: ввод без паузы не замораживает подсветку ──');
  await loadLong(300);
  await pg.evaluate(function () { IDE.editor.gotoLine(300); });
  // 40 input-событий подряд с интервалом 25 мс (< debounce 120 мс) — эмуляция
  // зажатой клавиши: раньше подсветка ждала паузы, теперь рендерится по ходу
  var midBurst = await pg.evaluate(function () {
    var ta = IDE.editor.ta;
    return new Promise(function (resolve) {
      var k = 0, mid = null;
      var iv = setInterval(function () {
        ta.value += 'z' + k + ' = 1\n';
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        k++;
        if (k === 20) {
          // ПОСЕРЕДИНЕ серии: подсветка не должна отставать больше, чем на окно троттлинга
          var hlLines = IDE.editor.hl.querySelectorAll('code').length;
          var taLines = ta.value.split('\n').length;
          mid = { midHl: hlLines, midTa: taLines, gap: taLines + 1 - hlLines };
        }
        if (k >= 40) { clearInterval(iv); resolve(mid); }
      }, 25);
    });
  });
  await new Promise(function (r) { setTimeout(r, 500); });
  var afterBurst = await pg.evaluate(function () {
    var ed = IDE.editor;
    return {
      hl: ed.hl.querySelectorAll('code').length,
      ta: ed.ta.value.split('\n').length,
      gut: (ed.gutterIn || ed.gutter).childElementCount   /* тур 64 */
    };
  });
  ok(midBurst.gap <= 2, 'во время серии ввода подсветка жива (отставание ≤ 2 строк)', JSON.stringify(midBurst));
  ok(afterBurst.hl === afterBurst.ta + 1 && afterBurst.gut === afterBurst.ta,
    'после серии все слои сошлись', JSON.stringify(afterBurst));

  console.log('── 2. Самозаживление: «замёрзший» слой лечится скроллом ──');
  var healed = await pg.evaluate(function () {
    var ed = IDE.editor;
    ed.hl.innerHTML = '';                    // имитация потерянного рендера
    (ed.gutterIn || ed.gutter).innerHTML = '';   /* тур 64: wipe внутренних .ln */
    ed.ta.dispatchEvent(new Event('scroll')); // первое же движение скролла
    return {
      hl: ed.hl.querySelectorAll('code').length,
      gut: (ed.gutterIn || ed.gutter).childElementCount   /* тур 64 */,
      ta: ed.ta.value.split('\n').length
    };
  });
  ok(healed.hl === healed.ta + 1 && healed.gut === healed.ta,
    'скролл восстановил подсветку и гуттер', JSON.stringify(healed));

  console.log('── 3. Аварийный режим при ошибке раскраски ──');
  consoleErrors.length = 0;
  var fallback = await pg.evaluate(function () {
    var ed = IDE.editor;
    ed.__origTokenize = ed.tokenizeLine;                                   // сохранили
    ed.tokenizeLine = function () { throw new Error('тест-поломка'); };    // саботаж
    ed.setText('a = 1\nb = 2\nc = 3\n');
    return {
      hl: ed.hl.querySelectorAll('code').length,
      ta: ed.ta.value.split('\n').length,
      plain: ed.hl.querySelectorAll('.tk-kw,.tk-str,.tk-num').length,
      text: ed.hl.textContent.indexOf('b = 2') >= 0
    };
  });
  ok(fallback.hl === fallback.ta + 1, 'аварийный рендер: строк в норме', JSON.stringify(fallback));
  ok(fallback.plain === 0 && fallback.text, 'текст виден без раскраски (tk-классов нет)', JSON.stringify(fallback));
  ok(consoleErrors.length >= 1 && /ошибка подсветки/.test(consoleErrors[0] || ''),
    'ошибка выведена в консоль (правило проекта)', (consoleErrors[0] || '').slice(0, 80));
  // лечим саботаж — подсветка возвращается без перезагрузки
  var healed2 = await pg.evaluate(function () {
    var ed = IDE.editor;
    ed.tokenizeLine = ed.__origTokenize;   // восстановили
    ed.setText('if (x > 1)\n    print("ок")\n');
    return { kw: ed.hl.querySelectorAll('.tk-kw').length > 0, str: ed.hl.querySelectorAll('.tk-str').length > 0 };
  });
  ok(healed2.kw && healed2.str, 'после устранения ошибки раскраска вернулась', JSON.stringify(healed2));

  console.log('── 4. Длинный файл + крупный шрифт: слои синхронны ──');
  await loadLong(400);
  await pg.evaluate(function () { IDE.app.applySettings({ fontSize: 80 }); });
  await pg.evaluate(function () {
    IDE.editor.ta.scrollTop = 20000;
    IDE.editor.syncScroll();
  });
  await new Promise(function (r) { setTimeout(r, 300); });
  var big = await pg.evaluate(function () {
    var ed = IDE.editor;
    return {
      ta: ed.ta.value.split('\n').length,
      hl: ed.hl.querySelectorAll('code').length,
      gut: (ed.gutterIn || ed.gutter).childElementCount   /* тур 64 */,
      dScroll: Math.abs(ed.hl.scrollTop - ed.ta.scrollTop),
      dGut: Math.abs(parseFloat((ed.gutterIn || ed.gutter).style.top || '0') + ed.ta.scrollTop),   /* тур 64: гуттер двигается top'ом */
      cur: ed.curLine
    };
  });
  ok(big.hl === big.ta + 1 && big.gut === big.ta, '400 строк: подсветка и гуттер полные', JSON.stringify(big));
  ok(big.dScroll <= 1 && big.dGut <= 1, 'скролл слоёв синхронен при 80px', JSON.stringify(big));
  // ввод в конце длинного файла при 80px
  await pg.evaluate(function () { IDE.editor.gotoLine(400); });
  await pg.type('#editor', 'zzz = 1\n', { delay: 5 });
  await new Promise(function (r) { setTimeout(r, 300); });
  var tail = await pg.evaluate(function () {
    var ed = IDE.editor;
    return { hl: ed.hl.querySelectorAll('code').length, ta: ed.ta.value.split('\n').length };
  });
  ok(tail.hl === tail.ta + 1, 'ввод при 80px в конце 400 строк', JSON.stringify(tail));

  console.log('── 5. overflow-anchor отключён (страховка от scroll anchoring) ──');
  var anchors = await pg.evaluate(function () {
    var g = function (id) { return getComputedStyle(document.getElementById(id)).overflowAnchor; };
    return { hl: g('highlight'), ed: g('editor'), gut: g('gutter'), ll: g('lineLayer') };
  });
  ok(anchors.hl === 'none' && anchors.ed === 'none' && anchors.gut === 'none' && anchors.ll === 'none',
    'overflow-anchor: none на всех слоях', JSON.stringify(anchors));

  ok(pageErrors.length === 0, 'ошибок страницы нет', pageErrors.slice(0, 2).join(' | '));

  await b.close();
  console.log('═ ТУР 40 (редактор): ' + done + ' проверок, провалов ' + fails + ' ═');
  process.exit(fails ? 1 : 0);
};

main().catch(function (e) {
  console.error('ФАТАЛЬНО: ' + (e && e.stack || e));
  process.exit(1);
});
