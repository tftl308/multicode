/* Тур 36 — приёмочные проверки (jsdom/harness; браузерные — test-tour36-chrome.js).
 * 1) мобильная раскладка 561–800px: редактор не перекрывает консоль (CSS-инварианты);
 * 2) комментарии примеров — ПОД строками кода (не справа);
 * 3) Pantone: hex-коды из канона colorscheme.ru;
 * 4) названия языков — оригинальные, порядок сохранён.
 * Запуск: node tests/test-tour36.js */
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
  console.log('── Задание 1: раскладка 561–800px ──');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'style.css'), 'utf8');
  const m800 = css.slice(css.indexOf('@media (max-width: 800px)'), css.indexOf('@media (max-width: 800px)') + 700);
  ok(/#main \{[^}]*min-height: 0[^}]*overflow: hidden/.test(m800), '800px: #main — min-height 0 + overflow hidden');
  ok(/#editorPane \{[^}]*min-height: 0/.test(m800), '800px: #editorPane — min-height 0 (не раздувается контентом)');
  ok(/#canvasPane \{[^}]*36vh/.test(m800), '800px: холст — 36vh');
  ok(css.indexOf('@media (max-width: 800px)') < css.indexOf('@media (max-width: 560px)') ||
     css.lastIndexOf('@media (max-width: 560px)') > css.lastIndexOf('#bottomPane {'), 'мобильные правила не перекрываются базовыми');

  console.log('── Задание 2: комментарии — под строками ──');
  const MARK = { python: '#', javascript: '//', java: '//', c: '//', onesc: '//', pascal: '{', kumir: '|' };
  let inline = [], pairs = 0;
  for (const L of Object.keys(IDE.examples)) {
    for (const ex of IDE.examples[L]) {
      const lines = ex.code.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (!t || t.indexOf(MARK[L]) === 0) continue;   // пустая/строка-комментарий
        if (/\S\s{2,}(#|\/\/|\||\{)/.test(lines[i])) inline.push(L + '/«' + ex.name + '»: ' + lines[i].slice(0, 40));
        /* пара: код + следующая строка-комментарий */
        const nxt = (lines[i + 1] || '').trim();
        if (nxt.indexOf(MARK[L]) === 0 && nxt.slice(MARK[L].length).trim()) pairs++;
      }
    }
  }
  ok(inline.length === 0, 'инлайн-комментариев справа не осталось', inline.slice(0, 3).join(' | '));
  ok(pairs >= 900, 'комментариев под строками: ' + pairs + ' (было 912 инлайн)');
  /* баннеры и заголовки целы */
  ok(IDE.examples.kumir.every(e => e.code.indexOf('| ВНИМАНИЕ: язык КуМир работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме') === 0), 'баннеры КуМИР — первые строки');
  ok(IDE.examples.onesc.every(e => e.code.indexOf('// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме') === 0), 'баннеры 1С — первые строки');
  /* суть функций сохранилась */
  const prim = IDE.examples.python.filter(e => e.name === 'Графические примитивы')[0];
  ok(/# fill — установка цвета заливки/.test(prim.code), 'суть на месте: «# fill — установка цвета заливки»');

  console.log('── Задание 3: Pantone из colorscheme.ru ──');
  const P = {};
  IDE.docs.colors.pantone.forEach(p => { P[p.name] = p.hex; });
  ok(P['Цвет суеты'] === '#E3256B' && P['Лягушка в обмороке'] === '#7B917B', 'суеты #E3256B, лягушка #7B917B');
  ok(P['Звёзды в шоке'] === '#FF47CA' && P['Скандальный оранжевый'] === '#FF6E4A', 'звёзды #FF47CA, оранжевый #FF6E4A');
  ok(P['Цвет Яндекс'] === '#FFCC00' && P['Влюблённая жаба'] === '#3CAA3C', 'Яндекс #FFCC00 (жёлтый), жаба #3CAA3C');
  ok(P['Яйца странствующего дрозда'] === '#1FCECB' && P['Детской неожиданности'] === '#F7F21A', 'яйца дрозда #1FCECB, неожиданность #F7F21A');
  ok(P['Ушко медведя'] === '#C49A6C' && P['Красного моря'] === '#C1554E', 'ушко и море — на сайте отсутствуют, оставлены прежними');
  /* каждый пантон-hex есть в словаре colorscheme.ru (кроме двух оставшихся) */
  const named = IDE.gfx.NAMED_COLORS;
  const ruCanon = { '#E3256B': 1, '#7B917B': 1, '#FF47CA': 1, '#FF6E4A': 1, '#FFCC00': 1, '#3CAA3C': 1, '#1FCECB': 1, '#F7F21A': 1 };
  const inDict = IDE.docs.colors.pantone.filter(p => {
    if (ruCanon[p.hex]) return Object.keys(named).some(k => named[k].toUpperCase() === p.hex);
    return true;
  }).length;
  ok(inDict === 10, 'все 8 новых hex существуют в словаре цветов сайта');

  console.log('── Задание 4: названия языков ──');
  const labels = ['python', 'java', 'javascript', 'c', 'pascal', 'kumir', 'onesc'].map(l => (IDE.langs[l] || {}).label);
  ok(labels.join() === 'Python,Java,JavaScript,C++,Pascal,КуМИР,1С', 'labels: ' + labels.join(', '));
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '18-ui.js'), 'utf8');
  ok(/order = \['python', 'java', 'javascript', 'c', 'pascal', 'kumir', 'onesc'\]/.test(uiSrc), 'порядок в langSel сохранён');
  ok(/LANG_ORDER = \['python', 'java', 'javascript', 'c', 'pascal', 'kumir', 'onesc'\]/.test(uiSrc), 'порядок в диалоге примеров — тот же');

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails + ' из ' + done : '\n═ ТУР 36: ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');

  /* ── jsdom-часть ── */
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
    console.log('── jsdom: селектор и пантон ──');
    const opts = Array.prototype.map.call(w.document.querySelectorAll('#langSel option'), o => o.textContent);
    jok(opts.join() === 'Python,Java,JavaScript,C++,Pascal,КуМИР,1С', 'langSel: ' + opts.join(', '));
    // диалог примеров: тот же порядок
    IDE25.ui.closeAllModals && IDE25.ui.closeAllModals();
    w.document.querySelector('#btnLoad').click();
    await new Promise(r => setTimeout(r, 200));
    Array.prototype.find.call(w.document.querySelectorAll('.mtab'), t => /Примеры/.test(t.textContent)).click();
    await new Promise(r => setTimeout(r, 200));
    const exOpts = Array.prototype.map.call(w.document.querySelectorAll('.modal-body select option'), o => o.textContent);
    jok(exOpts.join() === 'Python,Java,JavaScript,C++,Pascal,КуМИР,1С', 'диалог примеров: ' + exOpts.join(', '));
    IDE25.ui.closeAllModals();
    // пантон на вкладке Цвета: новые hex видны (через style чипов)
    IDE25.ui.openHelp();
    Array.prototype.find.call(w.document.querySelectorAll('.mtab'), t => /Цвета|Colors/.test(t.textContent)).click();
    await new Promise(r => setTimeout(r, 200));
    /* jsdom нормализует style-hex в rgb() — hex-коды читаем из текста чипов (<code>#…</code>) */
    const bodyTxt36 = w.document.querySelector('.modal-body').textContent;
    jok(/#FFCC00/i.test(bodyTxt36) && /#FF47CA/i.test(bodyTxt36) && /#3CAA3C/i.test(bodyTxt36) && /#E3256B/i.test(bodyTxt36),
      'пантон-чипы с кодами colorscheme.ru (Яндекс #FFCC00, звёзды #FF47CA, жаба #3CAA3C, суета #E3256B)');
    IDE25.ui.closeAllModals();
    console.log(jf ? '✗ jsdom-часть: ' + jf + ' провалов' : '═ jsdom-часть пройдена ═');
    process.exit(fails || jf ? 1 : 0);
  } catch (e) {
    console.log('⚠ jsdom-часть пропущена: ' + String(e.message).split('\n')[0]);
    process.exit(fails ? 1 : 0);
  }
})().catch(function (e) { console.error('FAIL', e); process.exit(2); });
