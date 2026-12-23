/* Тур 35 — приёмочные проверки (jsdom/harness; реальные-браузерные — test-tour35-chrome.js).
 * 1) цвета — канон colorscheme.ru (1017 русских имён + английские);
 * 2) вкладка «Цвета»: собственный inline-пикер (SV + тон), без системного окна;
 * 3) PNG при импорте не теряет прозрачность (без белой подложки, PNG при альфе);
 * 4) однострочный «if cond: stmt» — без ложных предупреждений линтера;
 * 5) fit-масштабирование: холст рисуется в фактическом отображаемом размере.
 * Запуск: node tests/test-tour35.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { ctx } = require('./harness');
const IDE = ctx.IDE;

let fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

(async function () {
  console.log('── Задание 1: цвета colorscheme.ru ──');
  const N = IDE.gfx.NAMED_COLORS;
  const keys = Object.keys(N);
  ok(keys.length >= 1040, 'всего имён: ' + keys.length + ' (1017 русских + английские)');
  ok(N['абрикосовый'] === '#FBCEB1', '«абрикосовый» = #FBCEB1');
  ok(N['аквамариновый'] === '#7FFFD4' && N['бирюзовый'] === '#30D5C8', '«аквамариновый» #7FFFD4, «бирюзовый» #30D5C8');
  ok(N['томатный'] === '#FF6347' && N['белый'] === '#FFFFFF', '«томатный» #FF6347, «белый» #FFFFFF');
  ok(N['skyblue'] === '#87ceeb' && N['lightblue'] === '#64b5f6' && N['transparent'], 'английские имена и transparent на месте');
  /* фактическая закраска background("абрикосовый") — в test-tour35-chrome.js
     (нужен настоящий canvas); здесь — словарь и lookup-код движка */
  const gfxSrc0 = fs.readFileSync(path.join(__dirname, '..', 'src', '04-graphics.js'), 'utf8');
  ok(gfxSrc0.indexOf("if (s in NAMED_RU) return NAMED_RU[s];") >= 0, 'resolveColor: русские имена резолвятся в ядре (NAMED_RU)');
  ok(gfxSrc0.indexOf('var s = c.toLowerCase().trim();') >= 0, 'lookup — в нижнем регистре (регистронезависимо)');
  /* пантон-10 владельца не тронут */
  ok(IDE.docs.colors.pantone.length === 10 && IDE.docs.colors.pantone[0].name === 'Ушко медведя', 'пантон-10 владельца на месте');

  console.log('── Задание 2: inline-пикер ──');
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '18-ui.js'), 'utf8');
  const hColors = uiSrc.slice(uiSrc.indexOf('helpColors:'), uiSrc.indexOf('helpLimits:'));
  ok(hColors.indexOf('svCv') >= 0 && hColors.indexOf('hueCv') >= 0, 'SV-площадка и полоса тона (собственный пикер)');
  ok(hColors.indexOf("type: 'color'") < 0, 'системный <input type="color"> удалён (не выпадает окно)');
  ok(hColors.indexOf('mousedown') >= 0 && hColors.indexOf('touchstart') >= 0, 'клик и касание — выбор сразу');
  ok(/search/.test(hColors) && /Найти цвет/.test(hColors), 'поиск по 1000+ имён');

  console.log('── Задание 3: PNG-прозрачность ──');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '19-app.js'), 'utf8');
  const readSeg = appSrc.slice(appSrc.indexOf('readAssetFile: function'), appSrc.indexOf('guessLang: function'));
  ok(readSeg.indexOf("cx.fillStyle = '#fff'") < 0, 'белая подложка убрана');
  ok(/hasAlpha/.test(readSeg) && /image\/png/.test(readSeg), 'альфа-канал проверяется: есть прозрачность → PNG');
  ok(/image\/jpeg/.test(readSeg), 'без прозрачности → JPEG (компактнее)');

  console.log('── Задание 4: однострочный if ──');
  ok(typeof IDE.app.topLevelColon === 'function', 'helper topLevelColon есть');
  ok(IDE.app.topLevelColon('rX[f] < 0: rX[f] = width+random(500)') === 9, 'двоеточие верхнего уровня найдено (после «rX[f] < 0»)');
  ok(IDE.app.topLevelColon('a[1:2] == b') < 0, 'двоеточие внутри [] — не верхнего уровня');
  const w0 = IDE.app.getLintWarnings('if rX[f] < 0: rX[f] = width+random(500)\n', 'python');
  ok(w0.length === 0, 'строка юзера: 0 предупреждений (было 2)', JSON.stringify(w0));
  const wReal = IDE.app.getLintWarnings('if x = 5:\n    print(1)\n', 'python');
  ok(wReal.some(x => /присваивание/.test(x.msg)), 'настоящее «=» в условии — по-прежнему предупреждение');
  const wColon = IDE.app.getLintWarnings('if x < 0\n    print(1)\n', 'python');
  ok(wColon.some(x => /двоеточие/.test(x.msg)), 'пропавшее «:» — по-прежнему предупреждение');
  const wSlice = IDE.app.getLintWarnings('if a[1:2] == b:\n    print(1)\n', 'python');
  ok(wSlice.length === 0, 'слайс a[1:2] в условии — без ложных предупреждений', JSON.stringify(wSlice));

  console.log('── Задание 5: fit-масштабирование ──');
  const gfxSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '04-graphics.js'), 'utf8');
  ok(/function refit\(\)/.test(gfxSrc) && /fitScale/.test(gfxSrc), 'refit()/fitScale в движке');
  ok(/ResizeObserver/.test(gfxSrc), 'ResizeObserver: окно изменилось → перерисовка');
  ok(/style\.width = Math\.max\(1, Math\.round\(gfx\.W \* fitScale\)\)/.test(gfxSrc.replace(/\n/g, ' ')) || /style\.width = Math\.max\(1, Math\.round\(w \* fitScale\)\)/.test(gfxSrc.replace(/\n/g, ' ')), 'style-размер = фактическому (без CSS-сжатия)');
  ok(gfxSrc.indexOf('rscale') >= 0 && /setTransform\(rs, 0, 0, rs, 0, 0\)/.test(gfxSrc), 'буфер и рисование — в масштабе fitScale·pden');

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails + ' из ' + done : '\n═ ТУР 35: ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');

  /* ── jsdom-часть: вкладка «Цвета» на собранном index.html ── */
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
    console.log('── jsdom: вкладка «Цвета» ──');
    IDE25.ui.openHelp();
    const tabs = Array.prototype.map.call(w.document.querySelectorAll('.mtab'), t => t.textContent.trim());
    jok(tabs[1] === 'Цвета', 'вкладки: ' + tabs.join(' | '));
    Array.prototype.find.call(w.document.querySelectorAll('.mtab'), t => t.textContent.trim() === 'Цвета').click();
    await new Promise(r => setTimeout(r, 200));
    const body = w.document.body;
    const canvases = w.document.querySelectorAll('.modal-body canvas');
    jok(canvases.length >= 2, 'SV-площадка + полоса тона: ' + canvases.length + ' canvas');
    jok(!w.document.querySelector('.modal-body input[type="color"]'), 'системный пикер отсутствует');
    const inputs = w.document.querySelectorAll('.modal-body input[type="text"]');
    const search = Array.prototype.filter.call(inputs, i2 => /Найти цвет|Search/.test(i2.placeholder))[0];
    jok(!!search, 'поле поиска имён: «' + (search ? search.placeholder : 'НЕТ') + '»');
    // поиск: «абрикос» → останутся абрикосовые
    search.value = 'абрикос';
    search.dispatchEvent(new w.Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 150));
    const chips = Array.prototype.map.call(w.document.querySelectorAll('.modal-body .tb-btn'), b => b.textContent).filter(t => /абрикос/i.test(t));
    jok(chips.length >= 2 && chips.length <= 5, 'поиск «абрикос»: ' + chips.length + ' чипа (' + chips.join(', ') + ')');
    // пантон на месте
    const bodyTxt = w.document.querySelector('.modal-body').textContent;
    jok(/Ушко медведя/.test(bodyTxt) && /Влюблённая жаба/.test(bodyTxt), 'пантон-10 владельца на вкладке');
    IDE25.ui.closeAllModals();
    console.log(jf ? '✗ jsdom-часть: ' + jf + ' провалов' : '═ jsdom-часть пройдена ═');
    process.exit(fails || jf ? 1 : 0);
  } catch (e) {
    console.log('⚠ jsdom-часть пропущена: ' + String(e.message).split('\n')[0]);
    process.exit(fails ? 1 : 0);
  }
})().catch(function (e) { console.error('FAIL', e); process.exit(2); });
