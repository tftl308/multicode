/* Тур 34 — приёмочные проверки (jsdom/harness; реальные-браузерные — test-tour34-chrome.js).
 * 1) загрузка файлов/папок: strict-режим не должен ронять конвейер (var merged);
 * 2) после запуска выводятся ВСЕ ошибки (несколько незакрытых скобок — все;
 *    неизвестные вызовы — до 10; нет ложных «size не определена»);
 * 3) баннер ошибок не переживает смену проекта/примера/файла;
 * 4) langSel: Пайтон, Джава, ДжаваСкрипт, Си++, Паскаль, Кумир, 1С;
 * 5) мобильная раскладка: нижняя панель не вылезает поверх холста (CSS-инварианты).
 * Запуск: node tests/test-tour34.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ctx } = require('./harness');
const IDE = ctx.IDE;

let fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

(async function () {
  console.log('── Задание 1: загрузка файлов (строгий режим) ──');
  /* аудит необъявленных присваиваний: в реальном браузере модули строгие,
     jsdom этого не ловил — ReferenceError валил загрузку (тур 34) */
  let auditOut = '';
  try {
    auditOut = execFileSync('node', [path.join(__dirname, '..', 'tools_strict_audit.js')], { encoding: 'utf8' });
  } catch (e) { auditOut = (e.stdout || '') + (e.stderr || ''); }
  ok(/необъявленных присваиваний нет/.test(auditOut), 'аудит строгого режима: 0 необъявленных присваиваний', auditOut.split('\n').slice(0, 3).join(' '));
  /* makeAPI доступен ДО первой компиляции (не бросает) */
  let apiOk = true;
  try { IDE.rt.makeAPI(); } catch (e) { apiOk = false; }
  ok(apiOk && IDE.rt.apiNames.indexOf('size') >= 0 && IDE.rt.apiNames.indexOf('fill') >= 0,
     'makeAPI(): ' + IDE.rt.apiNames.length + ' функций (size, fill — на месте)');
  /* mergeCodeFiles по-прежнему работает */
  const m = IDE.app.mergeCodeFiles(
    { name: 's.pde', lang: 'java', text: 'void setup() {\n  size(400, 300);\n}' },
    [{ name: 'Ball.pde', lang: 'java', text: 'class Ball {\n  float x;\n}' }]);
  ok(m.joined.length === 1 && /class Ball/.test(m.text), 'mergeCodeFiles: классы присоединяются');

  console.log('── Задание 2: все ошибки после запуска ──');
  const two = IDE.app.collectDiagnostics('def setup():\n    size(400, 300\n    fill("red"\n', 'python');
  ok(two.length >= 2, 'две незакрытые скобки → ошибок: ' + two.length + ' (было 1)');
  const three = IDE.app.collectDiagnostics('def setup():\n    size(400, 300\n    fill("red"\n    circle(10, 10, 5\n', 'python');
  ok(three.length >= 3, 'три незакрытые скобки → ошибок: ' + three.length);
  /* ложных «size не определена» больше нет (apiNames заполнены до линта) */
  IDE.app.state.lang = 'python';
  const w1 = IDE.app.getLintWarnings('def setup():\n    size(400, 300)\n    background("skyblue")\n', 'python');
  ok(w1.length === 0, 'корректный код → 0 предупреждений', JSON.stringify(w1));
  const w2 = IDE.app.getLintWarnings('def setup():\n    size(400, 300)\n    foobar1(1)\n    foobar2(2)\n    foobar3(3)\n    foobar4(4)\n    foobar5(5)\n', 'python');
  const fb = w2.filter(x => /foobar/.test(x.msg)).length;
  ok(fb === 5, 'неизвестные вызовы: все 5 в предупреждениях (лимит 10)', 'показано ' + fb);
  ok(!w2.some(x => /«size»/.test(x.msg)), 'нет ложного «size не определена»');

  console.log('── Задание 4: langSel ──');
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '18-ui.js'), 'utf8');
  ok(/order = \['python', 'java', 'javascript', 'c', 'pascal', 'kumir', 'onesc'\]/.test(uiSrc),
     'порядок языков: python, java, javascript, c, pascal, kumir, onesc');
  /* тур 36: названия — оригинальные label (Python, Java, JavaScript, C++, Pascal, КуМИР, 1С) */
  ok(uiSrc.indexOf("var RU = { python") < 0 && /L\.label \+ '<\/option>'/.test(uiSrc),
     'названия языков — оригинальные (без русской подмены)');

  console.log('── Задание 5: мобильная раскладка (CSS-инварианты) ──');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'style.css'), 'utf8');
  const mobile = css.slice(css.lastIndexOf('@media (max-width: 560px)'));
  ok(/#main \{[^}]*min-height: 0[^}]*overflow: hidden/.test(mobile), '#main: min-height 0 + overflow hidden (панели не вылезают)');
  ok(/#canvasPane \{[^}]*flex: 0 0 36vh/.test(mobile) && !/flex: 0 0 44vh/.test(mobile), 'холст 36vh (было 44vh — переполняло)');
  ok(/#editorPane \{[^}]*18vh/.test(mobile), 'редактор 18vh (было 38vh)');
  /* мобильный блок — ПОСЛЕ базовых правил #bottomPane, иначе не применится */
  const baseBottom = css.indexOf('#bottomPane {');
  ok(css.lastIndexOf('@media (max-width: 560px)') > baseBottom, 'мобильный блок в конце CSS (не перекрывается базовым #bottomPane)');

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails + ' из ' + done : '\n═ ТУР 34: ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');

  /* ── jsdom-часть: баннер, langSel в DOM, загрузка файла ── */
  try {
    const { JSDOM, VirtualConsole } = require('jsdom');
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const vc = new VirtualConsole();
    vc.on('jsdomError', function () {});
    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc });
    const w = dom.window;
    await new Promise(r => setTimeout(r, 450));
    const IDE25 = w.IDE;
    let jf = 0;
    function jok(c, n, x) { if (c) console.log('  ✓ ' + n); else { jf++; console.log('  ✗ FAIL ' + n + (x ? ' (' + x + ')' : '')); } }
    console.log('── jsdom: баннер и селектор на собранном index.html ──');

    // langSel: порядок и названия
    const opts = Array.prototype.map.call(w.document.querySelectorAll('#langSel option'), o => o.textContent);
    jok(opts.join() === 'Python,Java,JavaScript,C++,Pascal,КуМИР,1С', 'langSel: ' + opts.join(', '));   /* тур 36: оригинальные названия */

    // баннер: был при ошибке → исчез при смене проекта (loadState) и примера
    IDE25.app.setLanguage('python');
    IDE25.editor.setText('def setup():\n    size(400, 300\n');
    IDE25.app.saveCurrent();
    IDE25.app.liveCheck();
    await new Promise(r => setTimeout(r, 120));
    jok(!!w.document.querySelector('#errBanner.show'), 'баннер показан при ошибке');
    IDE25.app.loadState({ lang: 'python', code: 'print(1)\n' }, 'другой');
    await new Promise(r => setTimeout(r, 120));
    jok(!w.document.querySelector('#errBanner.show'), 'смена проекта: баннер очищен');

    // файл: ошибка старого кода не переживает загрузку файла
    IDE25.editor.setText('def setup():\n    size(400, 300\n');
    IDE25.app.liveCheck();
    await new Promise(r => setTimeout(r, 120));
    const f = new w.File(['print(9)\n'], 'fresh.py', { type: 'text/x-python' });
    IDE25.app.loadFiles([f]);
    await new Promise(r => setTimeout(r, 700));
    jok(IDE25.editor.getText() === 'print(9)\n', 'файл загрузился (var merged не роняет конвейер)');
    jok(!w.document.querySelector('#errBanner.show'), 'загрузка файла: баннер очищен');

    // запуск с двумя ошибками → обе в консоли
    IDE25.editor.setText('def setup():\n    size(400, 300\n    fill("red"\n');
    IDE25.app.saveCurrent();
    IDE25.ui.consoleClear();
    IDE25.app.run();
    await new Promise(r => setTimeout(r, 900));
    IDE25.app.stop(true);
    const cons = (w.document.querySelector('#consoleOut') || {}).textContent || '';
    jok((cons.match(/Ошибка синтаксиса/g) || []).length >= 2, 'консоль: обе синтаксические ошибки (' + (cons.match(/Ошибка синтаксиса/g) || []).length + ')');
    jok(!/«size» не определена/.test(cons), 'консоль: нет ложных предупреждений про size');

    console.log(jf ? '✗ jsdom-часть: ' + jf + ' провалов' : '═ jsdom-часть пройдена ═');
    process.exit(fails || jf ? 1 : 0);
  } catch (e) {
    console.log('⚠ jsdom-часть пропущена: ' + String(e.message).split('\n')[0]);
    process.exit(fails ? 1 : 0);
  }
})().catch(function (e) { console.error('FAIL', e); process.exit(2); });
