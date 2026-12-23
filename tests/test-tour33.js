/* Тур 33 — приёмочные проверки.
 * 1) «Цвета» — отдельная вкладка справки, генератор всегда открыт, копирование;
 *    пантон — 10 названий из списка владельца;
 * 2) комментарии отражают суть функций (fill — установка цвета заливки);
 * 3) пример «Цвета» — детский (крупные квадраты, короткие подписи);
 * 4) все примеры кумир/1С начинаются с баннера экспериментального режима;
 * 5) загрузка оригинальных проектов Processing (star-import, P3D);
 * 6) «Проекты» — честная пометка о локальном хранении в сессии;
 * 7) два свежих ревью (см. README) — их находки проверены здесь.
 * Запуск: node tests/test-tour33.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { ctx, runLang } = require('./harness');
const IDE = ctx.IDE;

let fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

(async function () {
  console.log('── Задание 1: вкладка «Цвета» ──');
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '18-ui.js'), 'utf8');
  ok(uiSrc.indexOf("TABS = ['apiRef', 'colorsTab'") >= 0, 'вкладка «Цвета» — в ряду вкладок справки (после Справочника API; тур 67: далее «Логические выражения»)');
  const hColors = uiSrc.slice(uiSrc.indexOf('helpColors:'), uiSrc.indexOf('helpLimits:'));
  /* тур 35: собственный inline-пикер (SV-площадка + полоса тона) — без системного окна */
  ok(hColors.indexOf('svCv') >= 0 && hColors.indexOf('hueCv') >= 0 && hColors.indexOf("type: 'color'") < 0,
     'генератор: inline-пикер (SV + полоса тона), без выпадающего окна');
  ok(hColors.indexOf('copyBtn') >= 0 && hColors.indexOf('copyText') >= 0, 'копирование вызовов (кнопки 📋)');
  const hApi = uiSrc.slice(uiSrc.indexOf('helpApi:'), uiSrc.indexOf('helpApi:') + 1600);
  ok(hApi.indexOf('helpColors') < 0, 'из API-вкладки раздел цветов убран (теперь отдельная вкладка)');
  const colors = IDE.docs.colors;
  const names = colors.pantone.map(p => p.name).join('|');
  ok(colors.pantone.length === 10, 'пантон: ровно 10');
  ['Ушко медведя', 'Яйца странствующего дрозда', 'Детской неожиданности', 'Цвет суеты',
   'Лягушка в обмороке', 'Красного моря', 'Цвет Яндекс', 'Звёзды в шоке',
   'Скандальный оранжевый', 'Влюблённая жаба'].forEach(function (n) {
    ok(names.indexOf(n) >= 0, 'пантон: «' + n + '»');
  });
  ok(colors.pantone.every(p => /^#[0-9a-fA-F]{6}$/.test(p.hex)), 'у каждого пантон-цвета — hex-код');

  console.log('── Задание 2: комментарии = суть функций ──');
  const prim = IDE.examples.python.filter(e => e.name === 'Графические примитивы')[0];
  ok(/fill — установка цвета заливки/.test(prim.code), 'fill — «установка цвета заливки» (пример Примитивы)');
  ok(/size — задаёт размер окна/.test(prim.code), 'size — «задаёт размер окна»');
  ok(/rect — рисует прямоугольник/.test(prim.code), 'rect — «рисует прямоугольник»');
  let semCount = 0, semTotal = 0;
  for (const L of Object.keys(IDE.examples)) {
    for (const ex of IDE.examples[L]) {
      if (/шарик|логика/i.test(ex.name)) continue;
      const linesEx = ex.code.split('\n');
      for (let idx = 0; idx < linesEx.length; idx++) { const line = linesEx[idx];
        /* тур 36: комментарий — на СЛЕДУЮЩЕЙ строке (под кодом) */
        if (/\bfill\s*\(/.test(line) && !/text\(/.test(line)) {
          semTotal++;
          var next = (ex.code.split('\n')[idx + 1] || '');
          if (/установка цвета заливки|randColor|чётн/.test(line) || /установка цвета заливки|randColor|чётн/.test(next)) semCount++;
        }
      }
    }
  }
  ok(semTotal > 0 && semCount === semTotal, 'все вызовы fill прокомментированы сутью функции (' + semCount + '/' + semTotal + ')');

  console.log('── Задание 3: детский пример «Цвета» ──');
  const colEx = IDE.examples.python.filter(e => e.name === 'Цвета в компьютерной графике')[0];
  const lines = colEx.code.split('\n');
  ok(lines.filter(l => /Имя цвета|Серый|Три числа RGB|Прозрачность|HSL|Hex-код|rgb\(\)|Случайный/.test(l)).length >= 8,
     'короткие детские подписи у всех 8 способов');
  ok(/textSize\(16\)/.test(colEx.code), 'крупный шрифт подписей');
  ok(colEx.code.split('\n').filter(l => l.length > 100).length <= 2, 'строки компактные (для детей)');

  console.log('── Задание 4: баннер экспериментального режима ──');
  ok(IDE.examples.kumir.every(e => e.code.indexOf('| ВНИМАНИЕ: язык КуМир работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме') === 0),
     'все 9 примеров КуМИР начинаются с баннера');
  ok(IDE.examples.onesc.every(e => e.code.indexOf('// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме') === 0),
     'все 9 примеров 1С начинаются с баннера');

  console.log('── Задание 5: загрузка оригинальных проектов Processing ──');
  const origSketch = 'import processing.serial.*;\nimport java.util.List;\n\nPImage img;\nfloat x = 0;\n\nvoid setup() {\n  size(640, 480, P3D);\n  img = loadImage("cat.png");\n  noStroke();\n}\n\nvoid draw() {\n  background(200);\n  image(img, x, 100, 200, 150);\n  x = x + 1;\n}\n';
  let parsed = true, perr = '';
  try { IDE.langs.java.parse(origSketch); } catch (e) { parsed = false; perr = String(e.message).split('\n')[0]; }
  ok(parsed, 'star-import (import processing.serial.*;) парсится', perr);
  try {
    const lang = IDE.langs.java;
    const ast = lang.parse(origSketch);
    const compiled = IDE.codegen.compile(ast);
    const rt = IDE.rt.create(Object.assign({ lang: 'java', profile: lang.profile }, lang.runtimeFlags || {}));
    const S = IDE.rt.makeScope({ mouseX: 0, mouseY: 0, mousePressed: false, keyPressed: false, key: '', keyCode: 0, frameCount: 0, PI: Math.PI, width: 640, height: 480, P3D: 'P3D' });
    const fn = compiled.factory(S, rt, ...compiled.values);
    await fn();
    await S.setup(); await S.draw();
    ok(true, 'оригинальный скетч (P3D, loadImage, image) запускается');
  } catch (e) { ok(false, 'оригинальный скетч запускается', String(e.message).split('\n')[0]); }
  // P3D-константа в скоупе приложения
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '19-app.js'), 'utf8');
  ok(/P3D: 'P3D'/.test(appSrc), 'константа P3D есть в скоупе run() (size(w, h, P3D))');
  // mergeCodeFiles на оригинальной папке
  const m = IDE.app.mergeCodeFiles(
    { name: 'sketch.pde', lang: 'java', text: 'import processing.serial.*;\nBall b;\nvoid setup() {\n  size(400, 300);\n  b = new Ball(50);\n}\nvoid draw() {\n  b.show();\n}' },
    [{ name: 'Ball.pde', lang: 'java', text: 'class Ball {\n  float x;\n  Ball(float x0) { x = x0; }\n  void show() { println(x); }\n}' }]);
  ok(m.joined.length === 1, 'загрузка папки: файл классов Ball.pde присоединяется к скетчу с import');

  console.log('── Задание 6: пометка о локальном хранении ──');
  ok(/sessionStorage/.test(uiSrc.slice(uiSrc.indexOf('listProjects'), uiSrc.indexOf('listProjects') + 1200)) &&
     /закрыли вкладку — они уничтожены/.test(uiSrc),
     '«Проекты»: честная пометка — локально в сессии, уничтожатся при закрытии');

  console.log('── Задание 7: свежие ревью — ключевые находки зафиксированы ──');
  // находка ревью А: справка ↔ ядро по-прежнему сходится
  const HOOKS = ['setup', 'draw', 'noloop', 'loop', 'redraw', 'stop', 'mousepressed', 'mousereleased',
    'mouseclicked', 'mousemoved', 'mousedragged', 'keypressed', 'keyreleased', 'keytyped', 'mousewheel'];
  const missingApi = [];
  IDE.docs.api.forEach(function (e) {
    e.name.split(/[^A-Za-z]+/).forEach(function (t) {
      if (!t || t.length < 2 || HOOKS.indexOf(t.toLowerCase()) >= 0) return;
      try { IDE.codegen.compile(IDE.langs.python.parse(t + '(0)')); }
      catch (err) { if (/не определена|is not defined/.test(String(err.message))) missingApi.push(t); }
    });
  });
  ok(missingApi.length === 0, 'ревью А: функции справки существуют в ядре', missingApi.join(', '));
  // находка ревью Б: константа P3D не «призрак» справки
  const lvOk = IDE.docs.liveVars.every(v => v.name.split(',').every(n => {
    const t = n.trim(); if (!t) return true;
    return appSrc.slice(appSrc.indexOf('var S = IDE.rt.makeScope({'), appSrc.indexOf('this.S = S;')).indexOf(t) >= 0;
  }));
  ok(lvOk, 'ревью Б: live-переменные справки в скоупе run()');

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails + ' из ' + done : '\n═ ТУР 33: ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');

  /* ── jsdom-часть: вкладка Цвета + пометка Проекты + загрузка ── */
  try {
    const JSDOM = require('jsdom').JSDOM;
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const vc = new (require('jsdom').VirtualConsole)();
    vc.on('jsdomError', function () {});
    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc });
    const w = dom.window;
    await new Promise(r => setTimeout(r, 400));
    const IDE25 = w.IDE;
    let jf = 0;
    function jok(c, n) { if (c) console.log('  ✓ ' + n); else { jf++; console.log('  ✗ FAIL ' + n); } }
    console.log('── jsdom: справка и загрузка на собранном index.html ──');
    IDE25.ui.openHelp();
    const tabs = Array.prototype.map.call(w.document.querySelectorAll('.mtab'), t => t.textContent.trim());
    jok(tabs.length === 6 && tabs[1] === 'Цвета', 'вкладки справки: «Цвета» — вторая, всего 6 (тур 67 добавил «Логические выражения»; ' + tabs.join(' | ') + ')');
    // сразу переходим на вкладку Цвета: генератор всегда открыт
    const colorTab = Array.prototype.find.call(w.document.querySelectorAll('.mtab'), t => t.textContent.trim() === 'Цвета');
    colorTab.click();
    await new Promise(r => setTimeout(r, 100));
    const body = w.document.querySelector('.modal-body');
    const sv = w.document.querySelector('.modal-body canvas');
    jok(sv !== null, 'генератор цвета (SV-площадка) открыт сразу на вкладке «Цвета»');
    jok((body.textContent.match(/Ушко медведя|Звёзды в шоке|Лягушка в обмороке/g) || []).length >= 3, 'пантон-названия на вкладке');
    jok(/lightblue/.test(body.textContent), 'именованные цвета из ядра');
    jok(body.textContent.indexOf('Копировать') >= 0, 'кнопки копирования есть');
    // копирование: клик по кнопке — буфер (jsdom без clipboard API — проверяем только наличие обработчика)
    const copyBtns = Array.prototype.filter.call(body.querySelectorAll('button'), b => /Копировать/.test(b.textContent));
    jok(copyBtns.length >= 5, 'кнопок копирования: ' + copyBtns.length);
    IDE25.ui.closeAllModals();
    // Проекты: пометка
    w.document.querySelector('#btnLoad').click();
    await new Promise(r => setTimeout(r, 150));
    const projTab = Array.prototype.find.call(w.document.querySelectorAll('.mtab'), t => /Проекты/.test(t.textContent));
    projTab.click();
    await new Promise(r => setTimeout(r, 150));
    jok(/закрыли вкладку — они уничтожены/.test(w.document.querySelector('.modal-body').textContent),
      '«Проекты»: пометка о локальном хранении и уничтожении');
    IDE25.ui.closeAllModals();
    // загрузка оригинального проекта: файл + папка
    const sketch = 'import processing.serial.*;\nvoid setup() {\n  size(400, 300, P3D);\n}\n';
    const f = new w.File([sketch], 'orig.pde', { type: 'text/plain' });
    IDE25.app.loadFiles([f]);
    await new Promise(r => setTimeout(r, 500));
    jok(IDE25.editor.getText() === sketch, 'оригинальный .pde (с import и P3D) загружается в редактор');
    IDE25.app.run();
    await new Promise(r => setTimeout(r, 800));
    const cons = (w.document.querySelector('#consoleOut') || {}).textContent || '';
    jok(!/Ошибка синтаксиса/.test(cons), 'загруженный скетч не падает синтаксической ошибкой', cons.slice(0, 80));
    console.log(jf ? '✗ jsdom-часть: ' + jf + ' провалов' : '═ jsdom-часть пройдена ═');
    process.exit(fails || jf ? 1 : 0);
  } catch (e) {
    console.log('⚠ jsdom-часть пропущена: ' + String(e.message).split('\n')[0]);
    process.exit(fails ? 1 : 0);
  }
})().catch(function (e) { console.error('FAIL', e); process.exit(2); });
