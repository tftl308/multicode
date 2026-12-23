/* тур 66: СВОЯ каретка и выделение (жалоба: «курсор стоит в одном месте,
   а печатает в другом; совпадает с номерами строк, но не с текстом»).
   Нативная каретка textarea скрыта; каретка/выделение/полосы/номера рисуются
   единой арифметикой по строкам зеркала. Запуск: node tests/_t66caret.js [сборка] */
'use strict';
const puppeteer = require('puppeteer-core');
const path = require('path');
const BUILD = process.argv[2] || path.join(__dirname, '..', 'index.html');

let fails = 0, checks = 0;
const ok = (c, name, extra) => { checks++; if (!c) { fails++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); } };

(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.PPTR || '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 900 });
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String(e && e.message).slice(0, 120)));
  p.on('dialog', d => d.accept());
  await p.goto('file://' + path.resolve(BUILD), { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.editor && IDE.editor.ta', { timeout: 20000 });

  const setup = (fs) => p.evaluate((fs) => {
    const ed = IDE.editor;
    ed.applySettings({ fontSize: fs, tabSize: 4 });
    const t = [];
    for (let i = 1; i <= 120; i++) t.push('line ' + i + ' sample text');
    ed.setText(t.join('\n'));
    return true;
  }, fs);

  const cdp = await p.createCDPSession();
  for (const zoom of [1, 1.25, 1.33]) {
    for (const fs of [13, 24]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: 0, mobile: false, scale: zoom });
      await setup(fs);
      const r = await p.evaluate(() => {
        const ed = IDE.editor;
        const caret = document.getElementById('mcCaret');
        if (!caret) return { noCaret: true };   /* тур 66: на старых сборках своей каретки нет */
        const ls = ed.ta.value.split('\n');
        let off = 0; for (let i = 0; i < 59; i++) off += ls[i].length + 1;
        ed.ta.focus();
        ed.ta.setSelectionRange(off + 5, off + 5);
        ed.ta.scrollTop = 0;
        ed.syncScroll(); ed.updateCurLine();
        const cr = caret.getBoundingClientRect();
        const hr = ed.hl.children[59].getBoundingClientRect();
        const gr = (ed.gutterIn || ed.gutter).children[59].getBoundingClientRect();
        const edLeft = ed.ta.getBoundingClientRect().left;
        return {
          caretHidden: getComputedStyle(ed.ta).caretColor,
          dCenter: (cr.top + cr.height / 2) - (hr.top + hr.height / 2),
          dGut: cr.top - gr.top,
          dLeft: cr.left - (edLeft + ed._padLeft + 5 * ed._charW),
          height: cr.height
        };
      });
      if (r.noCaret) { ok(false, 'z=' + zoom + ' fs=' + fs + ': своя каретка #mcCaret существует (тур 66)'); continue; }
      ok(r.caretHidden === 'rgba(0, 0, 0, 0)', 'z=' + zoom + ' fs=' + fs + ': нативная каретка скрыта', r.caretHidden);
      ok(Math.abs(r.dCenter) <= 1, 'z=' + zoom + ' fs=' + fs + ': каретка центрирована на тексте строки 60', r.dCenter.toFixed(2));
      ok(Math.abs(r.dGut) <= 1, 'z=' + zoom + ' fs=' + fs + ': каретка ≡ номеру строки 60', r.dGut.toFixed(2));
      ok(Math.abs(r.dLeft) <= 1, 'z=' + zoom + ' fs=' + fs + ': колонка каретки = padLeft + 5·charW', r.dLeft.toFixed(2));
    }
  }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: 0, mobile: false, scale: 1 });

  /* выделение: 3 полосы, верх первой — на строке 2 */
  await setup(13);
  const sel = await p.evaluate(() => {
    const ed = IDE.editor, ls = ed.ta.value.split('\n');
    let s = ls[0].length + 1 + 2;
    let e = s + ls[1].length + 1 + ls[2].length + 1 + 4;
    ed.ta.focus();
    ed.ta.setSelectionRange(s, e);
    ed.ta.scrollTop = 0;
    ed.syncScroll(); ed.updateCurLine();
    const bands = document.querySelectorAll('#selBands .sband');
    return {
      n: bands.length,
      d1: bands[0] ? bands[0].getBoundingClientRect().top - ed.hl.children[1].getBoundingClientRect().top : null,
      nativeSel: getComputedStyle(ed.ta).color
    };
  });
  ok(sel.n === 3, 'выделение строк 2..4 → 3 полосы', sel.n);
  ok(sel.d1 !== null && Math.abs(sel.d1) <= 3, 'полоса выделения на строке текста', sel.d1 !== null ? sel.d1.toFixed(2) : 'нет полос');

  /* клик по видимой строке → каретка туда */
  const pos = await p.evaluate(() => ({
    y: IDE.editor.hl.children[4].getBoundingClientRect().top + 5,
    x: IDE.editor.ta.getBoundingClientRect().left + 60
  }));
  await p.mouse.click(pos.x, pos.y);
  await new Promise(r => setTimeout(r, 150));
  const clickLine = await p.evaluate(() => IDE.editor.ta.value.slice(0, IDE.editor.ta.selectionStart).split('\n').length);
  ok(clickLine === 5, 'клик по видимой строке 5 → каретка на строке 5', clickLine);

  /* ввод: каретка на строке 60, текст появляется в зеркале там же */
  await p.evaluate(() => {
    const ed = IDE.editor, ls = ed.ta.value.split('\n');
    let off = 0; for (let i = 0; i < 59; i++) off += ls[i].length + 1;
    ed.ta.focus(); ed.ta.setSelectionRange(off + 5, off + 5);
    ed.ta.scrollTop = Math.max(0, (60 - 3) * ed.lineHeight());
    ed.syncScroll(); ed.updateCurLine();
  });
  await p.keyboard.type('XY');
  await new Promise(r => setTimeout(r, 350));
  const t2 = await p.evaluate(() => {
    const ed = IDE.editor;
    const cr = document.getElementById('mcCaret').getBoundingClientRect();
    const hr = ed.hl.children[59].getBoundingClientRect();
    return { mirror: (ed.hl.children[59].textContent || '').indexOf('XY') >= 0,
             dCenter: (cr.top + cr.height / 2) - (hr.top + hr.height / 2),
             line: ed.ta.value.slice(0, ed.ta.selectionStart).split('\n').length };
  });
  ok(t2.mirror, 'ввод XY: текст появился в зеркале на строке 60');
  ok(t2.line === 60, 'ввод XY: каретка осталась на строке 60', t2.line);
  ok(Math.abs(t2.dCenter) <= 1.5, 'после ввода каретка центрирована на тексте', t2.dCenter.toFixed(2));

  /* blur скрывает каретку */
  await p.evaluate(() => IDE.editor.ta.blur());
  const hidden = await p.evaluate(() => document.getElementById('mcCaret').style.display);
  ok(hidden === 'none', 'blur: каретка скрыта', hidden);

  ok(pageErrs.length === 0, 'нет ошибок страницы (' + pageErrs.length + (pageErrs.length ? ': ' + pageErrs[0] : '') + ')');
  await b.close();
  console.log('═ ТУР 66: ' + (fails ? 'ЕСТЬ ОШИБКИ' : 'все ' + checks + ' проверок пройдены') + ' ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FATAL ' + e.message); process.exit(2); });
