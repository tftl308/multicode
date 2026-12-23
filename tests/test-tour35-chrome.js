/* Тур 35 — приёмка в реальном Chrome: цвета colorscheme.ru, inline-пикер,
 * PNG-прозрачность, однострочный if в линте, fit-масштабирование текста. */
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const CANDIDATES = ['/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell', '/tmp/pptr/chrome-headless-shell/linux-153.0.8010.52/chrome-headless-shell-linux64/chrome-headless-shell'];
const CHROME = CANDIDATES.find(c => { try { return fs.existsSync(c); } catch (e) { return false; } });
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
if (!CHROME) { console.log('⚠ chrome-headless-shell недоступен — пропуск'); process.exit(0); }
let fails = 0;
const ok = (c, n) => { console.log((c ? '  ✓ ' : '  ✗ FAIL ') + n); if (!c) fails++; };

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1366, height: 850 } });
  let page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e).slice(0, 120)));
  await page.goto(URL, { waitUntil: 'load' });
  const step = ms => new Promise(r => setTimeout(r, ms));
  await step(1100);

  console.log('── 1. Цвета colorscheme.ru ──');
  let st = await page.evaluate(() => {
    const n = IDE.gfx.NAMED_COLORS;
    return {
      total: Object.keys(n).length,
      abrikos: n['абрикосовый'], vinograd: n['бирюзовый'], skyblue: n['skyblue'], lightblue: n['lightblue'], tomatny: n['томатный'],
      resolve: IDE.gfx.resolveColor ? IDE.gfx.resolveColor('абрикосовый') : null
    };
  });
  ok(st.total >= 1040, 'именованных цветов: ' + st.total + ' (русские + английские)');
  ok(st.abrikos === '#FBCEB1', '«абрикосовый» = #FBCEB1 (как на colorscheme.ru)');
  ok(st.vinograd === '#30D5C8', '«бирюзовый» = #30D5C8');
  ok(st.skyblue && st.lightblue, 'английские имена на месте: skyblue=' + st.skyblue + ', lightblue=' + st.lightblue);
  ok(st.tomatny !== undefined, '«томатный» есть в русском списке colorscheme.ru: ' + st.tomatny);
  st = await page.evaluate(() => {
    // fill("абрикосовый") в программе
    IDE.app.setLanguage('python');
    IDE.editor.setText('def setup():\n    size(200, 100)\n    background("абрикосовый")\n');
    IDE.app.saveCurrent();
    IDE.app.run();
    return new Promise(r => setTimeout(() => {
      const c = document.querySelector('#canvas');
      const cx = c.getContext('2d');
      const d = cx.getImageData(Math.round(c.width / 2), Math.round(c.height / 2), 1, 1).data;
      IDE.app.stop(true);
      r({ r: d[0], g: d[1], b: d[2] });
    }, 800));
  });
  ok(Math.abs(st.r - 251) <= 3 && Math.abs(st.g - 206) <= 3 && Math.abs(st.b - 177) <= 3,
     'background("абрикосовый") закрашивает холст #FBCEB1: rgb(' + [st.r, st.g, st.b].join(',') + ')');

  console.log('── 2. Выбор цвета сразу (без модального окна) ──');
  await page.evaluate(() => { IDE.ui.openHelp(); });
  await step(300);
  await page.evaluate(() => {
    const tab = Array.prototype.find.call(document.querySelectorAll('.mtab'), t => /Цвета|Colors/.test(t.textContent));
    tab.click();
  });
  await step(300);
  st = await page.evaluate(() => {
    const sv = document.querySelector('.modal-body canvas');
    const hex = document.querySelector('.modal-body input[type="text"]');
    return { hasSV: !!sv, svKind: sv ? sv.tagName + ' ' + sv.width + 'x' + sv.height : '', hasOldPicker: !!document.querySelector('.modal-body input[type="color"]'), hexValue: hex ? hex.value : null };
  });
  ok(st.hasSV && !st.hasOldPicker, 'SV-площадка на вкладке, системный пикер удалён (' + st.svKind + ')');
  // клик по SV-площадке — цвет меняется сразу
  st = await page.evaluate(() => {
    const sv = document.querySelector('.modal-body canvas');
    const r = sv.getBoundingClientRect();
    const e1 = new MouseEvent('mousedown', { clientX: r.left + r.width * 0.1, clientY: r.top + r.height * 0.1, bubbles: true });
    sv.dispatchEvent(e1);
    return new Promise(res => setTimeout(() => {
      const hex = document.querySelector('.modal-body input[type="text"]');
      res({ hex: hex ? hex.value : null, hasFill: /fill\(\d+, \d+, \d+\)/.test(document.querySelector('.modal-body').textContent) });
    }, 200));
  });
  ok(/^#[0-9a-f]{6}$/.test(st.hex || '') && st.hasFill, 'клик по площадке сразу меняет цвет: ' + st.hex + ', формы fill(...) обновлены');
  await page.evaluate(() => IDE.ui.closeAllModals());

  console.log('── 3. PNG-прозрачность при импорте ──');
  // PNG с прозрачностью (красный круг на прозрачном фоне) > порога 200КБ не нужен — проверяем логику напрямую
  st = await page.evaluate(async () => {
    // маленький PNG с альфой пройдёт как raw data-URI; большие уменьшаются — проверяем большой путь
    const cv = document.createElement('canvas');
    cv.width = 1200; cv.height = 900;   // > 1024 → масштабирование
    const cx = cv.getContext('2d');
    cx.clearRect(0, 0, 1200, 900);
    cx.fillStyle = 'rgba(255,0,0,0.5)';
    cx.fillRect(100, 100, 1000, 700);   // полупрозрачный
    const dataURL = cv.toDataURL('image/png');
    const f = new File([await (await fetch(dataURL)).blob()], 'big_alpha.png', { type: 'image/png' });
    return await new Promise(res => {
      IDE.app.readAssetFile(f, function (asset) {
        res({ type: asset.data.slice(0, 22), len: asset.data.length });
      });
    });
  });
  ok(/^data:image\/png/.test(st.type), 'большой PNG с прозрачностью → остаётся PNG (' + st.type + ')');
  st = await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 1200; cv.height = 900;
    const cx = cv.getContext('2d');
    // шумовой непрозрачный рисунок — PNG не сжмётся, вес > 200КБ → путь уменьшения
    const id = cx.createImageData(1200, 900);
    for (let i = 0; i < id.data.length; i += 4) {
      id.data[i] = (Math.random() * 256) | 0; id.data[i + 1] = (Math.random() * 256) | 0;
      id.data[i + 2] = (Math.random() * 256) | 0; id.data[i + 3] = 255;
    }
    cx.putImageData(id, 0, 0);
    const dataURL = cv.toDataURL('image/png');
    if (dataURL.length < 200000) return { type: 'слишком лёгкий: ' + dataURL.length };
    const f = new File([await (await fetch(dataURL)).blob()], 'big_opaque.png', { type: 'image/png' });
    return await new Promise(res => {
      IDE.app.readAssetFile(f, function (asset) { res({ type: asset.data.slice(0, 23) }); });
    });
  });
  ok(/^data:image\/jpeg/.test(st.type), 'непрозрачный PNG → JPEG (вес меньше): ' + st.type);

  console.log('── 4. Однострочный if без ложных предупреждений ──');
  st = await page.evaluate(() => {
    const w = IDE.app.getLintWarnings('if rX[f] < 0: rX[f] = width+random(500)\n', 'python');
    const real = IDE.app.getLintWarnings('if x = 5:\n    print(1)\n', 'python');
    const noColon = IDE.app.getLintWarnings('if x < 0\n    print(1)\n', 'python');
    return { w: w.length, wMsgs: w.map(x => x.msg.slice(0, 40)), real: real.length, noColon: noColon.length };
  });
  ok(st.w === 0, '«if rX[f] < 0: rX[f] = …» — 0 предупреждений (было 2)' + (st.w ? ': ' + st.wMsgs.join(' | ') : ''));
  ok(st.real >= 1, 'настоящее «if x = 5:» — предупреждение остаётся');
  ok(st.noColon >= 1, '«if x < 0» без двоеточия — предупреждение остаётся');

  console.log('── 5. Текст масштабируется при сжатии окна ──');
  await page.evaluate(() => {
    IDE.app.setLanguage('python');
    IDE.editor.setText('def setup():\n    size(900, 500)\n    background("skyblue")\n    textSize(40)\n    fill("black")\n    text("Привет", 50, 200)\n');
    IDE.app.saveCurrent();
    IDE.app.run();
  });
  await step(1000);
  st = await page.evaluate(() => {
    const c = document.querySelector('#canvas');
    const r = c.getBoundingClientRect();
    return { W: IDE.gfx.W, H: IDE.gfx.H, attrW: c.width, attrH: c.height, cssW: r.width, cssH: r.height, styleW: c.style.width };
  });
  const fit = st.cssW / st.W;
  ok(st.cssW < st.W + 1 && st.cssH < st.H + 1, 'холст 900×500 показан в ' + Math.round(st.cssW) + '×' + Math.round(st.cssH) + ' (fit ' + fit.toFixed(2) + ')');
  /* тур 60: растр — ЛОГИЧЕСКИЙ W×H (pixels[] обязан быть точным: идиома
     Processing «pixels[i] == color(...)»); показ — CSS-масштабом (fit) */
  ok(st.attrW === st.W, 'растр канваса = логическому размеру (' + st.attrW + ' = ' + st.W + ', показ CSS ' + fit.toFixed(2) + ')');
  ok(/px$/.test(st.styleW), 'style.width задан: ' + st.styleW);
  // сжали окно → перерисовка в новом разрешении (text чёткий)
  await page.setViewport({ width: 700, height: 500 });
  await step(700);
  st = await page.evaluate(() => {
    const c = document.querySelector('#canvas');
    const r = c.getBoundingClientRect();
    // перерисуем draw-кадр: текст нарисуется в новом разрешении
    IDE.gfx.refitPublic ? null : null;
    return { cssW: r.width, attrW: c.width, fit: r.width / IDE.gfx.W };
  });
  ok(st.attrW === 900, 'после сжатия окна растр остаётся логическим (' + st.attrW + '), CSS = ' + Math.round(st.cssW) + ' (тур 60: pixels[] точный)');
  // перерисовка кадра draw → текст в новом растре
  st = await page.evaluate(() => {
    IDE.editor.setText('def setup():\n    size(900, 500)\n\ndef draw():\n    background("skyblue")\n    textSize(40)\n    text("Привет", 50, 200)\n');
    IDE.app.saveCurrent();
    IDE.app.run();
    return new Promise(r => setTimeout(() => {
      const c = document.querySelector('#canvas');
      const rect = c.getBoundingClientRect();
      // высота строки текста на канвасе: рендер в attrW, показ в cssW → 1:1
      r({ attrW: c.width, cssW: rect.width, ratio: rect.width / c.width });
    }, 900));
  });
  /* тур 60: растр — логический W×H; показ — CSS-масштаб (fit). Текст
     рендерится в полном логическом размере и масштабируется браузером —
     pixels[] обязан быть точным (идиома Processing «pixels[i]==color(...)») */
  ok(st.attrW === 900 && st.ratio < 1, 'анимация: растр ' + st.attrW + ' (логический), показан в ' + Math.round(st.cssW) + ' (CSS ' + st.ratio.toFixed(2) + ')');

  ok(errs.length === 0, 'ошибок страницы: ' + (errs.length ? errs[0] : '0'));
  console.log(fails ? '✗ провалов: ' + fails : '═ ТУР 35 (реальный Chrome): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
