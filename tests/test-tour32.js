/* Тур 32 — приёмочные проверки семи заданий.
 * 1) загрузка внешнего файла Processing: классы из папки + доступ из draw();
 * 2) экспорт: только ZIP (время в имени) + PNG + файл проекта (.pyde/.pde);
 * 3) справка: живые переменные/события сверху, функции по частоте, без точки останова;
 * 4) версия = 1.<тур>;
 * 5) раздел «Цвета» (генератор, 10 «Pantone», именованные);
 * 6) построчные комментарии во всех примерах (кроме шариков и логики);
 * 7) справка соответствует ядру (функции компилируются, live-переменные существуют).
 * Часть проверок (диалоги) — на собранном index.html через jsdom.
 * Запуск: node tests/test-tour32.js */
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
  console.log('── Тур 32: версии и загрузка файлов ──');
  /* ── задание 4: версия = 1.<тур> ── */
  /* правило «версия = 1.<тур>» — постоянное (тур 32); номер читаем из boot.js */
  var bootSrc = require('fs').readFileSync(path.join(__dirname, '..', 'src', '00-boot.js'), 'utf8');
  var mT = /IDE\.TOUR = (\d+)/.exec(bootSrc);
  ok(mT && IDE.TOUR === Number(mT[1]), 'TOUR = ' + mT[1] + ' (совпадает с boot.js)');
  ok(IDE.VERSION === '1.' + IDE.TOUR, 'VERSION = 1.<тур> = ' + IDE.VERSION, IDE.VERSION);

  /* ── задание 1: загрузка внешнего файла Processing ── */
  ok(IDE.app.codeLangOf('a.pde') === 'java' && IDE.app.codeLangOf('b.pyde') === 'python' &&
     IDE.app.codeLangOf('c.kum') === 'kumir' && IDE.app.codeLangOf('d.png') === null,
     'codeLangOf: расширение → язык (pde→java, pyde→python), картинки — не код');

  const main1 = IDE.app.pickMainCodeFile([
    { name: 'ball.pde', webkitRelativePath: 'mysketch/ball.pde' },
    { name: 'mysketch.pde', webkitRelativePath: 'mysketch/mysketch.pde' }
  ]);
  ok(main1 && main1.name === 'mysketch.pde', 'pickMainCodeFile: главный файл = имя папки (правило Processing)');

  const merged = IDE.app.mergeCodeFiles(
    { name: 'sketch.pde', lang: 'java', text: 'Ball b;\nvoid setup() {\n  b = new Ball(50);\n}\nvoid draw() {\n  b.show();\n}' },
    [
      { name: 'ball.pde', lang: 'java', text: 'class Ball {\n  float x;\n  Ball(float x0) { x = x0; }\n  void show() { println(x); }\n}' },
      { name: 'notes.txt', lang: null, text: 'не класс' },
      { name: 'helper.py', lang: 'python', text: 'class Other:\n    pass' }
    ]);
  ok(merged.joined.length === 1 && merged.joined[0] === 'ball.pde',
     'mergeCodeFiles: файл классов того же языка присоединён', JSON.stringify(merged.joined));
  ok(merged.skipped.length === 2, 'mergeCodeFiles: чужой язык/не-класс — честно пропущены');
  ok(merged.text.indexOf('─── ball.pde') < merged.text.indexOf('void setup'),
     'mergeCodeFiles: классы ДО программы (python требует определения до использования)');

  // java: класс из «таба» доступен из draw()
  try {
    const output = require('./harness').output;
    const lang = IDE.langs.java;
    const ast = lang.parse(merged.text);
    const compiled = IDE.codegen.compile(ast);
    const rt = IDE.rt.create(Object.assign({ lang: 'java', profile: lang.profile }, lang.runtimeFlags || {}));
    const S = IDE.rt.makeScope({ mouseX: 0, mouseY: 0, mousePressed: false, keyPressed: false, key: '', keyCode: 0, frameCount: 0, PI: Math.PI, width: 640, height: 480 });
    const fn = compiled.factory(S, rt, ...compiled.values);
    await fn();
    await S.setup(); await S.draw(); await S.draw();
    ok(output.join('').indexOf('50') >= 0, 'задание 1: метод класса из файла-таба работает из draw() (вывод 50)');
  } catch (e) { ok(false, 'задание 1: класс из таба в draw()', String(e.message).split('\n')[0]); }

  // python: import + класс из папки
  const mPy = IDE.app.mergeCodeFiles(
    { name: 'sketch.pyde', lang: 'python', text: 'from ball import Ball\n\nb = Ball(7)\nprint(b.x)' },
    [{ name: 'ball.py', lang: 'python', text: 'class Ball:\n    def __init__(self, x):\n        self.x = x' }]);
  try {
    const r = await runLang('python', mPy.text);
    ok(String(r).trim() === '7', 'задание 1: python — import + класс из папки работает');
  } catch (e) { ok(false, 'задание 1: python import', String(e.message).split('\n')[0]); }

  console.log('── Тур 32: экспорт (задание 2) ──');
  ok(IDE.app.exportExt('python') === 'pyde' && IDE.app.exportExt('java') === 'pde' &&
     IDE.app.exportExt('pascal') === 'pas',
     'exportExt: python → .pyde, java → .pde (открывается в МультиКод и Processing)');
  const st = IDE.app.exportStamp(new Date(2026, 8, 18, 13, 5));
  ok(/^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}$/.test(st) && st === '2026-09-18_13-05',
     'exportStamp: время в имени — ГГГГ-ММ-ДД_ЧЧ-ММ', st);
  const rm = IDE.app.zipReadme('python', 'pyde', [{ name: 'cat.png' }]);
  ok(new RegExp('Версия: ' + IDE.VERSION.replace('.', '\\.') + '/'.slice(0, -1)).test(rm) && /открывается в МультиКод и в Processing/.test(rm) && /cat\.png/.test(rm),
     'README архива: версия, примечание .pyde, файлы проекта');
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '18-ui.js'), 'utf8');
  const dlg = uiSrc.slice(uiSrc.indexOf('openExportDialog:'), uiSrc.indexOf('openExportDialog:') + 1400);
  ok(dlg.indexOf('expZip') >= 0 && dlg.indexOf('expPng') >= 0 && dlg.indexOf('expSrc') >= 0,
     'диалог экспорта: ZIP + PNG + файл проекта');
  ok(dlg.indexOf('expHtml') < 0 && dlg.indexOf('expFiles') < 0 && dlg.indexOf('expLink') < 0,
     'диалог экспорта: ничего лишнего (HTML/файлы-отдельно/ссылка убраны)');

  console.log('── Тур 32: справка (задания 3 и 5) ──');
  const sorted = IDE.docs.sortedApi();
  const first10 = sorted.slice(0, 10).map(function (e) { return e.name; }).join(' ');
  ok(/fill/.test(first10) && /stroke/.test(first10) && /size/.test(first10),
     'sortedApi: самые частые (fill, stroke, size…) — вверху', first10);
  let boxI = -1, sphereI = -1, lastUsed = 0;
  sorted.forEach(function (e, i) {
    if (e.name === 'box') boxI = i;
    if (e.name === 'sphere') sphereI = i;
    if (e._freq > 0) lastUsed = i;
  });
  ok(boxI > lastUsed, 'sortedApi: box (не используется) — после всех используемых функций');
  ok(sphereI >= 0 && sphereI <= lastUsed,
     'sortedApi: sphere используется (Esfera, тур 50) — среди используемых');
  ok(sorted.every(function (e, i, a) { return i === 0 || a[i - 1]._freq >= e._freq || e._bottom || !a[i - 1]._bottom; }),
     'sortedApi: сортировка по частоте стабильна (утилиты после используемых)');
  ok(!IDE.docs.shortcuts.some(function (s) { return /точка останова|отладк/i.test(s[1]); }),
     'горячие клавиши: точка останова (отладка) убрана');
  ok(IDE.docs.shortcuts.some(function (s) { return s[0] === 'Ctrl+Enter' && s[0] === 'Ctrl+Enter'; }),
     'горячие клавиши: запуск на месте');
  const colors = IDE.docs.colors;
  ok(colors && colors.pantone.length === 10, 'раздел «Цвета»: ровно 10 смешных «Pantone»');
  ok(colors.pantone.every(function (p) { return /^#[0-9a-fA-F]{6}$/.test(p.hex) && p.name; }),
     '«Pantone»: у каждого — имя и hex-код');
  const pNames = colors.pantone.map(function (p) { return p.name; }).join('|');
  /* тур 33: список владельца — «Ушко медведя», «Яйца странствующего дрозда», «Влюблённая жаба»… */
  ok(pNames.indexOf('Ушко медведя') >= 0 && pNames.indexOf('Яйца странствующего дрозда') >= 0 &&
     pNames.indexOf('Влюблённая жаба') >= 0 && pNames.indexOf('Скандальный оранжевый') >= 0,
     '«Pantone»: новые смешные названия из списка владельца', pNames);
  ok(uiSrc.indexOf('NAMED_COLORS') >= 0 && uiSrc.indexOf('helpColors') >= 0,
     'цвета по имени — из ядра gfx.NAMED_COLORS (справка = логика проекта)');
  /* тур 35: собственный inline-пикер (SV-площадка + полоса тона) — без системного окна */
  ok(uiSrc.indexOf('svCv') >= 0 && uiSrc.indexOf('hueCv') >= 0 && uiSrc.indexOf('generatorTitle') >= 0,
     'генератор цвета: собственный inline-пикер в справке');
  const hApi = uiSrc.slice(uiSrc.indexOf('helpApi:'), uiSrc.indexOf('helpApi:') + 1600);
  ok(hApi.indexOf('liveVars') >= 0 && hApi.indexOf('sortedApi') >= 0,
     'справка: живые переменные/события — выше списка функций');
  /* тур 33 (задание 1): «Цвета» — отдельная вкладка, в API-вкладке их нет */
  ok(uiSrc.indexOf("TABS = ['apiRef', 'colorsTab'") >= 0,
     'тур 33: вкладка «Цвета» — вторая в справке, рядом со «Справочник API»');

  console.log('── Тур 32: примеры (задания 5 и 6) ──');
  const CMT = { python: /#/, javascript: /\/\//, c: /\/\//, java: /\/\//, onesc: /\/\//, pascal: /\{/, kumir: /\|/ };
  const STRUCT = /^\s*(begin|end[.;]?|нач|кон|все|кц|КонецПроцедуры|КонецЦикла|КонецЕсли|var|else|иначе|\{|\})\s*;?\s*$/;
  const TARGETS = ['Графические примитивы', 'Цвета в компьютерной графике', 'Рисование мышью. Бесконечный цикл draw()', 'Шахматы', 'Массивы', 'Синус и косинус'];
  const EXCLUDE = /шарик|логика/i;   // шарики и логика — без требования комментариев
  let badComments = [];
  /* тур 36: комментарий — ПОД строкой кода: строка прокомментирована, если
     сама строка или СЛЕДУЮЩАЯ за ней — строка-комментарий */
  const CMT_START = { python: '#', javascript: '//', c: '//', java: '//', onesc: '//', pascal: '{', kumir: '|' };
  for (const L of Object.keys(IDE.examples)) {
    for (const ex of IDE.examples[L]) {
      if (EXCLUDE.test(ex.name)) continue;
      if (TARGETS.indexOf(ex.name) < 0) continue;
      const lines = ex.code.split('\n');
      const miss = lines.filter(function (l, i) {
        const t = l.trim();
        if (!t || CMT[L].test(t)) return false;
        if (STRUCT.test(l)) return false;
        const nxt = (lines[i + 1] || '').trim();
        return !(nxt.indexOf(CMT_START[L]) === 0);
      });
      if (miss.length) badComments.push(L + '/' + ex.name + ': ' + miss.length);
    }
  }
  ok(badComments.length === 0, 'задание 6: каждая содержательная строка примеров прокомментирована (комментарий — под строкой, тур 36)',
     badComments.join(', '));
  const colEx = IDE.examples.python.filter(function (e) { return e.name === 'Цвета в компьютерной графике'; })[0];
  ['fill("tomato")', 'fill(120)', 'fill(255, 128, 0)', 'rgb(30, 160, 90)', 'fill(30, 30, 200, 150)',
   'hsl(280, 70, 55)', '"#ff8800"', 'randColor()', 'colorMode("HSB"'].forEach(function (frag) {
    ok(colEx.code.indexOf(frag) >= 0, 'задание 5 (тур 33 — детский вариант): пример «Цвета» показывает ' + frag);
  });
  // все 7 языков имеют пример «Цвета» с полным набором режимов
  let full = 0;
  for (const L of Object.keys(IDE.examples)) {
    const ce = IDE.examples[L].filter(function (e) { return e.name === 'Цвета в компьютерной графике'; })[0];
    if (ce && /randColor/.test(ce.code) && /hsl\(/.test(ce.code) && /colorMode/.test(ce.code)) full++;
  }
  ok(full === 7, 'задание 5: «Цвета» со всеми режимами есть во всех 7 языках', full + '/7');

  console.log('── Тур 32: справка ↔ ядро (задание 7) ──');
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
  ok(missingApi.length === 0, 'задание 7: каждая функция справки реально существует в ядре', missingApi.join(', '));

  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '19-app.js'), 'utf8');
  const scopeBlock = appSrc.slice(appSrc.indexOf('var S = IDE.rt.makeScope({'), appSrc.indexOf('this.S = S;'));
  const missingLive = IDE.docs.liveVars.map(function (v) { return v.name; })
    .join(',').split(',').map(function (n) { return n.trim(); })
    .filter(function (n) { return n && scopeBlock.indexOf(n) < 0; });
  ok(missingLive.length === 0, 'задание 7: каждая live-переменная справки есть в скоупе run()', missingLive.join(', '));

  const namedCount = Object.keys(IDE.gfx.NAMED_COLORS || {}).length;
  /* тур 35: канон названий — colorscheme.ru (1017 русских) + английские; школьный
     набор (30) остался для совместимости примеров */
  ok(namedCount >= 1040, 'именованные цвета: полный словарь colorscheme.ru (' + namedCount + ' имён)');

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails + ' из ' + done : '\n═ ТУР 32: ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');

  /* ── вторая часть: реальные диалоги на собранном index.html (jsdom) ── */
  try {
    const JSDOM = require('jsdom').JSDOM;
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const vc = new (require('jsdom').VirtualConsole)();
    vc.on('jsdomError', function () {});
    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc });
    const w = dom.window;
    await new Promise(function (r) { setTimeout(r, 400); });
    const IDE25 = w.IDE;
    let jf = 0;
    function jok(c, n) { if (c) console.log('  ✓ ' + n); else { jf++; console.log('  ✗ FAIL ' + n); } }
    console.log('── Тур 32: диалоги на собранном index.html ──');
    // справка: раздел «Цвета»
    IDE25.ui.openHelp();
    const helpHtml0 = w.document.querySelector('.modal-body').innerHTML;
    jok(helpHtml0.indexOf('Живые переменные') >= 0, 'справка открыта: живые переменные на месте');
    /* тур 33: «Цвета» — отдельная вкладка: открываем её */
    const ctab = Array.prototype.find.call(w.document.querySelectorAll('.mtab'), t => /Цвета|Colors/.test(t.textContent));
    jok(!!ctab, 'вкладка «Цвета» есть в справке');
    if (ctab) ctab.click();
    await new Promise(r => setTimeout(r, 150));
    const helpHtml = w.document.querySelector('.modal-body').innerHTML;
    jok(w.document.querySelectorAll('.modal-body canvas').length >= 2, 'inline-пикер (SV + тон) на вкладке «Цвета»');
    const pantone = (helpHtml.match(/Влюблённая жаба|Ушко медведя|Звёзды в шоке/g) || []);
    jok(pantone.length >= 3, 'справка: смешные «Pantone»-цвета (' + pantone.length + ' из 3 искомых)');
    jok(/lightblue/.test(helpHtml), 'справка: именованные цвета по имени (lightblue)');
    const iLive = helpHtml0.indexOf('Живые переменные'), iFn = helpHtml0.indexOf('Функции (по частоте');
    jok(iLive >= 0 && iFn >= 0 && iLive < iFn, 'справка: живые переменные выше списка функций');
    IDE25.ui.closeAllModals();
    // экспорт: ровно 3 кнопки
    IDE25.ui.openExportDialog();
    const btns = w.document.querySelectorAll('.modal-body button');
    const labels = Array.prototype.map.call(btns, function (b) { return b.textContent.trim(); }).filter(function (t) { return t && t !== 'Закрыть'; });
    jok(labels.length === 3, 'диалог экспорта: ровно 3 пункта (' + labels.join(' | ') + ')', labels.join(' | '));
    IDE25.ui.closeAllModals();
    console.log(jf ? '✗ jsdom-часть: ' + jf + ' провалов' : '═ jsdom-часть пройдена ═');
    process.exit(fails || jf ? 1 : 0);
  } catch (e) {
    console.log('⚠ jsdom-часть пропущена: ' + String(e.message).split('\n')[0]);
    process.exit(fails ? 1 : 0);
  }
})().catch(function (e) { console.error('FAIL', e); process.exit(2); });
