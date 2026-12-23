/* тур 67 (Chrome): вкладка справки «Логические выражения» — реальная отрисовка.
   1) справка открывается, вкладка рендерит 4 примера + генератор (канвасы
      реально нарисованы: есть красные пиксели областей и чёрные линии поля);
   2) подписи и выражения примеров в DOM;
   3) «Перегенерировать» меняет картинку (подпись пикселей) и data-seed;
   4) toDataURL выдаёт полноценный PNG (кнопка «Скачать PNG»);
   5) ни одной pageerror.
   Запуск: node tests/_t67help.js [сборка]   (по умолчанию index.html) */
'use strict';
const puppeteer = require('puppeteer-core');
const path = require('path');
const BUILD = process.argv[2] || path.join(__dirname, '..', 'index.html');

let pass = 0, fail = 0;
function ok(c, n, extra) {
  console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra !== undefined ? ' → ' + extra : ''));
  if (c) pass++; else fail++;
}

(async () => {
  const b = await puppeteer.launch({ executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e && e.message).slice(0, 120)));
  await p.goto('file://' + path.resolve(BUILD), { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });

  const r = await p.evaluate(async () => {
    const out = {};
    IDE.ui.openHelp();
    const modal = document.querySelector('.modal');
    const tabs = Array.from(modal.querySelectorAll('.mtab'));
    out.tabNames = tabs.map(t => t.textContent);
    const tab = tabs.find(t => t.textContent === 'Логические выражения');
    tab.click();
    const cvs = Array.from(modal.querySelectorAll('canvas'));
    out.cvCount = cvs.length;
    out.titles = Array.from(modal.querySelectorAll('div')).map(d => d.textContent).join('\n');
    /* подпись пикселей: цветные (заливка+точки), тёмные линии, зелёные/пурпурные подписи */
    function stats(cv) {
      const ctx = cv.getContext('2d');
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let paint = 0, dark = 0, green = 0, magenta = 0, sig = 0;
      for (let i = 0; i < d.length; i += 16) {
        const R = d[i], G = d[i + 1], B = d[i + 2];
        if (R < 90 && G < 90 && B < 90) dark++;
        else if (Math.abs(R - G) > 12 || Math.abs(G - B) > 12) paint++;
        if (G > 80 && R < 70 && B < 70 && G > R + 40 && G > B + 40) green++;
        if (R > 80 && B > 80 && G < 70 && R > G + 40 && B > G + 40) magenta++;
        sig = (sig * 31 + R + G * 7 + B * 13) % 1000000007;
      }
      return { paint: paint, dark: dark, green: green, magenta: magenta, sig: sig, w: cv.width, h: cv.height };
    }
    out.examples = cvs.slice(0, 4).map(stats);
    const gen = cvs[4];
    out.genSize = { w: gen.width, h: gen.height };
    out.gen1 = stats(gen);
    out.seed1 = gen.getAttribute('data-seed');
    const bNew = Array.from(modal.querySelectorAll('button')).find(x => x.textContent === 'Перегенерировать');
    bNew.click();
    out.seed2 = gen.getAttribute('data-seed');
    out.gen2 = stats(gen);
    out.pngLen = gen.toDataURL('image/png').length;
    const bPng = Array.from(modal.querySelectorAll('button')).find(x => x.textContent === 'Скачать PNG');
    bPng.click();          /* не должно падать */
    out.noCrash = true;
    return out;
  });

  ok(errs.length === 0, 'pageerror нет', errs.join(' | '));
  ok(r.cvCount === 5, 'канвасов 5 (4 примера + генератор)', r.cvCount);
  const names = ['Кольцо', 'Сектор с дугой', 'Трапеция', 'Уголок'];
  names.forEach((n, i) => {
    ok(r.titles.indexOf(n) >= 0, 'подпись примера есть: ' + n);
    ok(r.examples[i] && r.examples[i].paint > 200 && r.examples[i].dark > 800,
       'пример «' + n + '» нарисован (цветная область + линии поля)',
       r.examples[i] && ('paint=' + r.examples[i].paint + ' dark=' + r.examples[i].dark));
  });
  ok(r.genSize.w === 1442 && r.genSize.h === 1622, 'генератор: картинка 1442×1622 (2×2)', JSON.stringify(r.genSize));
  ok(r.gen1 && r.gen1.paint > 20000 && r.gen1.dark > 3000, 'генератор: варианты закрашены', r.gen1 && ('paint=' + r.gen1.paint + ' dark=' + r.gen1.dark));
  ok(r.gen1 && r.gen1.green > 30 && r.gen1.magenta > 30, 'генератор: подписи зон и секторов нарисованы',
     r.gen1 && ('green=' + r.gen1.green + ' magenta=' + r.gen1.magenta));
  ok(r.seed1 !== r.seed2, 'перегенерация сменила зерно', r.seed1 + ' → ' + r.seed2);
  ok(r.gen1.sig !== r.gen2.sig, 'перегенерация сменила картинку (сигнатура пикселей)');
  ok(r.pngLen > 50000, 'PNG генерируется (toDataURL)', r.pngLen);
  ok(r.noCrash, 'кнопка «Скачать PNG» не падает');

  await b.close();
  console.log('═══ t67help: ' + pass + ' ✓, ' + fail + ' ✗ ═══');
  process.exit(fail ? 1 : 0);
})();
