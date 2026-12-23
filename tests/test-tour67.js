/* Тур 67: справка — вкладка «Логические выражения» (метод Монте-Карло).
   1) IDE.docs.mc: детерминированная генерация; правила вариантов —
      простое: 10 областей + тройка и пара соседних; пары: 12 = 6 пар
      (соседние/симметричные); случайное: 10; сложное: 20.
   2) Примеры теории: предикат ⇔ заявленным клеткам поля (вне границ разметки).
   3) i18n-ключи вкладки есть в ru и en.
   4) UI: справка открывается, вкладка есть, рендерит 5 канвасов и 2 кнопки;
      «Перегенерировать» меняет зерно (data-seed).
   Запуск: node tests/test-tour67.js [сборка]   (по умолчанию index.html;
   контроль тура 62: на ПРЕДЫДУЩЕЙ сборке тест обязан упасть). */
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM } = require(path.join(__dirname, '..', 'node_modules', 'jsdom'));
const BUILD = process.argv[2] || path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(BUILD, 'utf8');
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
const w = dom.window;
const step = (ms) => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function ok(c, n, extra) {
  console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra !== undefined ? ' → ' + extra : ''));
  if (c) pass++; else fail++;
}

(async () => {
  await step(1200);
  const IDE = w.IDE;
  ok(!!IDE, 'сборка загрузилась, IDE есть (тур ' + (IDE && IDE.TOUR) + ')');
  if (!IDE) { console.log('═══ tour67: ' + pass + ' ✓, ' + fail + ' ✗ ═══'); process.exit(1); }

  /* ── 1. данные и правила вариантов ── */
  const mc = IDE.docs && IDE.docs.mc;
  ok(!!mc, 'IDE.docs.mc существует (тур 67)');
  if (mc) {
    const a = mc.generate(2026), b = mc.generate(2026);
    ok(JSON.stringify(a) === JSON.stringify(b), 'генерация детерминирована (одно зерно — один набор)');

    const easy = a[0];
    ok(easy.count === 10, 'простое: ровно 10 областей', easy.count);
    let run3 = false, run2 = false, z, k, i;
    for (z = 0; z < 5 && !(run3 && run2); z++) {          /* тройки/пары по секторам (циклично) */
      for (k = 0; k < 8; k++) {
        let n3 = 0, n2 = 0;
        for (i = 0; i < 5; i++) { if (easy.sel[mc.idxOf(z, k + i)]) { n3++; n2 = Math.max(n2, n3); } else n3 = 0; }
        if (n2 >= 3) run3 = true;
        if (n2 >= 2) run2 = true;
      }
    }
    for (k = 0; k < 8 && !(run3 && run2); k++) {          /* по зонам (сверху вниз) */
      for (z = 0; z < 5; z++) {
        let n3 = 0;
        for (i = 0; i < 3; i++) if (easy.sel[mc.idxOf(z + i, k)]) n3++;
        if (n3 === 3) run3 = true;
        if (n3 >= 2) run2 = true;
      }
    }
    ok(run3, 'простое: есть группа из 3 соседних областей');
    ok(run2, 'простое: есть группа из 2 соседних областей');

    const pairs = a[1];
    ok(pairs.count === 12 && pairs.pairs.length === 6, 'пары: 12 областей = 6 пар', pairs.count + '/' + (pairs.pairs && pairs.pairs.length));
    const badPair = (pairs.pairs || []).some(function (p) {
      const za = Math.floor(p[0] / 8), ka = p[0] % 8, zb = Math.floor(p[1] / 8), kb = p[1] % 8;
      if (za !== zb) return !(p[2] === 'adj' && zb === za + 1 && kb === ka);
      if (p[2] === 'adj') return (kb - ka + 8) % 8 !== 1;
      if (p[2] === 'mx') return kb !== 7 - ka;
      if (p[2] === 'my') return kb !== (11 - ka) % 8;
      if (p[2] === 'c') return kb !== (ka + 4) % 8;
      return true;
    });
    ok(!badPair, 'пары: каждая пара — соседняя либо симметричная (оси/центр)');

    ok(a[2].count === 10, 'среднее-случайное: 10 областей', a[2].count);
    ok(a[3].count === 20, 'сложное: 20 областей', a[3].count);

    /* ── 2. примеры теории: предикат ⇔ клеткам ── */
    let mism = 0, probes = 0;
    mc.EXAMPLES.forEach(function (ex) {
      for (let y = -343; y <= 343; y += 7)
        for (let x = -343; x <= 343; x += 7) {
          if (mc.boundaryDist(x, y) < 8) continue;
          probes++;
          if (ex.pred(x, y) !== ex.check(mc.zoneOf(x, y), mc.sectorOf(x, y))) mism++;
        }
    });
    ok(mism === 0, 'примеры: выражение ⇔ заявленной области (' + probes + ' проб, вне границ)', mism);
    ok(mc.EXAMPLES.length === 4, 'примеров теории — четыре', mc.EXAMPLES.length);
  }

  /* ── 3. i18n ── */
  const wasEn = IDE.i18n.lang === 'en';
  if (wasEn) IDE.i18n.setLang('ru');
  const ru = IDE.i18n.t('logicTab'), ruNew = IDE.i18n.t('mcNew'), ruPng = IDE.i18n.t('mcPng');
  IDE.i18n.setLang('en');
  const en = IDE.i18n.t('logicTab');
  if (!wasEn) IDE.i18n.setLang('ru');
  ok(!!ru && !!en && !!ruNew && !!ruPng, 'i18n: logicTab/mcNew/mcPng есть в ru и en', ru + ' / ' + en);

  /* ── 4. UI вкладки ── */
  IDE.ui.openHelp();
  const modal = w.document.querySelector('.modal');
  ok(!!modal, 'справка открылась (модалка есть)');
  const tabs = modal ? Array.prototype.slice.call(modal.querySelectorAll('.mtab')) : [];
  const tab = tabs.filter(function (t2) { return t2.textContent === ru; })[0];
  ok(!!tab, 'вкладка «Логические выражения» есть в справке', tabs.map(function (t2) { return t2.textContent; }).join('|'));
  if (tab) {
    tab.click();
    const cvs = modal.querySelectorAll('canvas');
    ok(cvs.length === 5, 'во вкладке 5 канвасов (4 примера + генератор)', cvs.length);
    const btns = Array.prototype.slice.call(modal.querySelectorAll('button'));
    const bNew = btns.filter(function (b2) { return b2.textContent === ruNew; })[0];
    const bPng = btns.filter(function (b2) { return b2.textContent === ruPng; })[0];
    ok(!!bNew && !!bPng, 'кнопки «Перегенерировать» и «Скачать PNG» есть');
    const gen = cvs[cvs.length - 1];
    const s1 = gen.getAttribute('data-seed');
    if (bNew) {
      bNew.click();
      const s2 = gen.getAttribute('data-seed');
      ok(s1 !== null && s2 !== null && s1 !== s2, 'перегенерация меняет набор (data-seed)', s1 + ' → ' + s2);
    }
  }

  /* ── 5. тур 68: «О программе» — строка скачивания портативной версии ── */
  const aboutTab = tabs.filter(function (t2) { return t2.textContent === 'О программе'; })[0];
  ok(!!aboutTab, 'вкладка «О программе» есть');
  if (aboutTab) {
    aboutTab.click();
    const txt = modal.textContent;
    ok(txt.indexOf('Портативная версия') >= 0, '«О программе»: раздел «Портативная версия» (тур 68)');
    /* jsdom: about:blank — не http(s) → ветка-пояснение «уже портативная версия» */
    ok(/портативн|portable/i.test(txt), '«О программе»: строка о портативности/скачивании есть');
    const dl = modal.querySelector('a[download]');
    ok(!dl, 'в офлайн-контексте кнопки скачивания нет (пояснение вместо неё)');
  }
  const zipP = path.join(__dirname, '..', 'multicode-portable.zip');
  ok(fs.existsSync(zipP) && fs.readFileSync(zipP).slice(0, 2).toString() === 'PK',
     'ZIP портативной версии лежит рядом со сборкой (для сайта)', fs.existsSync(zipP) ? fs.statSync(zipP).size + ' байт' : 'нет файла');

  console.log('═══ tour67: ' + pass + ' ✓, ' + fail + ' ✗ ═══');
  process.exit(fail ? 1 : 0);
})();
