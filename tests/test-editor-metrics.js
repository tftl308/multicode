/* Тур 28 (п.4): метрики редактора — номера строк, подсветка строк, AC-popup
 * идеально совпадают с кодом на ВСЁХ кеглях 11–40px.
 * Проверяется: одинаковый целочисленный line-height на всех слоях (textarea,
 * подсветка, гуттер), отступ padding-top в координатах подсветки строк,
 * высота .cl === line-height, AC-popup под кареткой с учётом padding.
 * Запуск: node tests/test-editor-metrics.js */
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
  const ed = IDE.editor;
  const NL = String.fromCharCode(10);
  const TEXT = 'one' + NL + 'ci' + NL + 'three' + NL + 'four';

  // диапазоны, на которые жаловался владелец: 11–18 и 35–40, плюс середина
  const SIZES = [11, 12, 14, 16, 18, 20, 24, 28, 32, 35, 37, 40];
  for (const fsz of SIZES) {
    const tag = fsz + 'px';
    ed.applySettings({ fontSize: fsz, tabSize: 4 });
    const lh = Math.round(fsz * 1.45);

    ok(ed._lh === lh, tag + ': _lh = ' + lh + ' (целое, без дробных)');
    ok(ed.ta.style.lineHeight === lh + 'px' && ed.hl.style.lineHeight === lh + 'px' &&
       ed.gutter.style.lineHeight === lh + 'px', tag + ': один line-height на textarea/подсветке/гуттере');
    ok(ed.ta.style.fontSize === fsz + 'px' && ed.gutter.style.fontSize === fsz + 'px',
       tag + ': кегль кода и гуттера совпадает');
    ok(ed._padTop === 6, tag + ': padding-top редактора учтён (6px)', String(ed._padTop));
    ok(ed._charW > 0, tag + ': ширина символа измерена', String(Math.round(ed._charW * 100) / 100));

    // подсветка строк: курсор на 2-й, ошибка на 3-й — top обязан включать padding-top
    ed.setText(TEXT);
    ed.curLine = 2; ed.errLine = 3;
    ed.renderLineLayer(4);
    const cls = w.document.querySelectorAll('#lineLayer .cl');
    const tops = [];
    cls.forEach(c => tops.push(c.getAttribute('style')));
    const m1 = /top:(\d+)px;height:(\d+)px/.exec(tops[0] || '');
    const m2 = /top:(\d+)px;height:(\d+)px/.exec(tops[1] || '');
    const pt = ed._padTop;
    ok(m1 && +m1[1] === pt + lh && +m1[2] === lh,
      tag + ': текущая строка: top = padTop + lh = ' + (pt + lh), tops[0]);
    ok(m2 && +m2[1] === pt + 2 * lh && +m2[2] === lh,
      tag + ': строка ошибки: top = padTop + 2·lh = ' + (pt + 2 * lh), tops[1]);

    // гуттер: по номеру на строку
    ok(w.document.querySelectorAll('#gutter .ln').length === 4, tag + ': 4 номера строк в гуттере');

    // AC-popup: каретка после слова «ci» на строке 2 → top = padTop + 1·lh + lh + 4
    ed.ta.scrollTop = 0;
    ed.ta.selectionStart = ed.ta.selectionEnd = ('one' + NL + 'ci').length;
    ed.acShow(true);   // force: список строится по префиксу «ci» (circle, …)
    const acTop = parseFloat(ed.ac.style.top);
    ok(Math.abs(acTop - (pt + 1 * lh + lh + 4)) < 0.01, tag + ': AC-popup top = padTop + строка + lh', ed.ac.style.top);
    ed.acHide();
  }

  // восстановить дефолт
  ed.applySettings({ fontSize: 13, tabSize: 4 });
  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails : '\n═ МЕТРИКИ РЕДАКТОРА: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (11–40px) ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
