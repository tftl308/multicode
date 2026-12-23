// тур 61: слои редактора (гуттер/подсветка/полоса текущей строки) не расползаются
// при масштабе страницы, смене шрифта и «причуде старого браузера» (textarea
// игнорирует line-height). Проверяется попиксельное совпадение позиций строк 1..200.
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
if (!fs.existsSync('/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell')) {
  console.log('SKIP: chrome-headless-shell не установлен (/tmp/pptr)'); process.exit(0);
}
(async () => {
  const b = await puppeteer.launch({ executablePath: '/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  const p = await b.newPage();
  p.on('dialog', d => d.accept());
  const BUILD = require('path').resolve(process.argv[2] || (__dirname + '/../index.html'));   /* тур 64: контрольный прогон на старой сборке */
  await p.goto('file://' + BUILD, { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.editor && IDE.editor.ta', { timeout: 20000 });

  // измерение позиций строки k во всех трёх слоях (в viewport-координатах)
  const probe = (k) => p.evaluate((k) => {
    const ed = IDE.editor;
    ed.curLine = k;
    ed.renderLineLayer(ed.ta.value.split('\n').length);
    const gutterEl = (ed.gutterIn || ed.gutter).children[k - 1];   /* тур 64: абсолютные .ln в #gutterIn */
    const bandEl = document.querySelector('#lineLayer .cl.cur');
    const codeEl = ed.hl.children[k - 1];
    const r = document.createRange();
    r.selectNodeContents(codeEl);
    const hlRect = r.getClientRects()[0];
    return {
      gutter: gutterEl ? gutterEl.getBoundingClientRect().top : null,
      band: bandEl ? bandEl.getBoundingClientRect().top : null,
      bandH: bandEl ? bandEl.getBoundingClientRect().height : 0,
      hl: hlRect ? hlRect.top : null,
      hlH: hlRect ? hlRect.height : 0,
      pitch: ed._pitch || 0,
      hlLH: ed.hl.style.lineHeight
    };
  }, k);

  let fails = 0, checks = 0;
  const ok = (c, name, extra) => { checks++; if (!c) { fails++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); } };

  const LINES = 200;
  const cdp = await p.createCDPSession();
  const setup = async (fsz, zoom) => {
    /* честная эмуляция зума страницы (Ctrl+«+/−»): CDP scale меняет ВСЁ
       согласованно (layout и scrollHeight), в отличие от CSS zoom */
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: 0, mobile: false, scale: zoom });
    await p.evaluate((fsz, LINES) => {
      IDE.editor.applySettings({ fontSize: fsz, tabSize: 4 });
      let txt = '';
      for (let i = 1; i <= LINES; i++) txt += 'line ' + i + (i < LINES ? '\n' : '');
      IDE.editor.setText(txt);
      IDE.editor.syncMetrics();                     // перемерка (как на resize при зуме)
    }, fsz, LINES);
    await new Promise(r => setTimeout(r, 120));
  };

  console.log('── зум × шрифт: совпадение гуттер/подсветка/полоса на строках 1..200 ──');
  for (const zoom of [1, 1.1, 1.25, 1.33, 0.8, 1.5]) {
    for (const fsz of [13, 17, 24]) {
      await setup(fsz, zoom);
      const snaps = {};
      for (const k of [1, 40, 80, 120, 160, 200]) {
        const m = await probe(k);
        snaps[k] = m;
        ok(m.hl !== null && m.gutter !== null && m.band !== null, 'слои существуют (z=' + zoom + ', fs=' + fsz + ', k=' + k + ')');
        if (m.hl === null || m.gutter === null || m.band === null) continue;
        /* гуттер и полоса — оба на line-box шаге: обязаны совпадать попиксельно */
        ok(Math.abs(m.gutter - m.band) <= 1.5, 'гуттер≡полоса z=' + zoom + ' fs=' + fsz + ' k=' + k, (m.gutter - m.band).toFixed(2));
        /* полоса центрирована на тексте строки (полулидинг учтён через центр) */
        const bc = m.band + m.bandH / 2, tc = m.hl + m.hlH / 2;
        ok(Math.abs(bc - tc) <= 1.5, 'полоса центрирована на тексте z=' + zoom + ' fs=' + fsz + ' k=' + k, (bc - tc).toFixed(2));
      }
      const m1 = snaps[1], m200 = snaps[200];
      ok(m1.pitch > 0, 'шаг измерен z=' + zoom + ' fs=' + fsz, m1.pitch.toFixed(3));
      /* РАВНОМЕРНОСТЬ шага на всём файле — ловит накапливающийся рассинхрон
         (жалоба: «40 строк ок, к 80 уехало, к 120 снова ровно») */
      ok(Math.abs((m200.hl - m1.hl) - 199 * m1.pitch) <= 2, 'шаг≡потоку подсветки z=' + zoom + ' fs=' + fsz,
        ((m200.hl - m1.hl) - 199 * m1.pitch).toFixed(2));
      ok(Math.abs((m200.band - m1.band) - 199 * m1.pitch) <= 2, 'шаг≡полосе z=' + zoom + ' fs=' + fsz,
        ((m200.band - m1.band) - 199 * m1.pitch).toFixed(2));
      ok(Math.abs((m200.gutter - m1.gutter) - 199 * m1.pitch) <= 2, 'шаг≡гуттеру z=' + zoom + ' fs=' + fsz,
        ((m200.gutter - m1.gutter) - 199 * m1.pitch).toFixed(2));
    }
  }

  console.log('── причуда старого браузера: textarea игнорирует line-height ──');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: 0, mobile: false, scale: 1 });
  await setup(17, 1);
  await p.evaluate(() => { IDE.editor.ta.style.lineHeight = 'normal'; IDE.editor.syncMetrics(); });
  await new Promise(r => setTimeout(r, 120));
  for (const k of [40, 80, 120, 200]) {
    const m = await probe(k);
    ok(Math.abs(m.gutter - m.band) <= 1.5, 'quirk: гуттер≡полоса k=' + k, m.gutter !== null && m.band !== null ? (m.gutter - m.band).toFixed(2) : 'нет слоёв');
    const bc = m.band + m.bandH / 2, tc = m.hl + m.hlH / 2;
    ok(Math.abs(bc - tc) <= 1.5, 'quirk: полоса центрирована на тексте k=' + k, m.hl !== null ? (bc - tc).toFixed(2) : 'нет слоёв');
  }
  const mq = await probe(1);
  ok(mq.pitch > 0 && mq.hlLH === mq.pitch + 'px', 'quirk: слои встали на фактический шаг', mq.pitch.toFixed(3) + ' / ' + mq.hlLH);

  console.log('── смена шрифта на лету (настройки) — немедленная перемерка ──');
  await p.evaluate(() => { IDE.editor.ta.style.lineHeight = ''; IDE.editor.applySettings({ fontSize: 13 }); });
  await setup(32, 1.25);
  const m32 = await probe(120);
  ok(Math.abs(m32.gutter - m32.band) <= 1.5 && Math.abs((m32.band + m32.bandH / 2) - (m32.hl + m32.hlH / 2)) <= 1.5, 'fs=32 z=1.25 k=120 синхронно',
    m32.hl !== null ? ((m32.band - m32.hl) || 0).toFixed(2) : '-');
  await p.evaluate(() => { IDE.editor.applySettings({ fontSize: 11 }); });
  await new Promise(r => setTimeout(r, 120));
  const m11 = await probe(199);
  ok(Math.abs(m11.gutter - m11.band) <= 1.5 && Math.abs((m11.band + m11.bandH / 2) - (m11.hl + m11.hlH / 2)) <= 1.5, 'fs=11 (после 32) k=199 синхронно',
    m11.hl !== null ? ((m11.band - m11.hl) || 0).toFixed(2) : '-');

  console.log('── иммунитет к константному завышению пробы (врождённая высота) ──');
  await setup(17, 1);
  const clean = (await probe(1)).pitch;
  await p.evaluate(() => {
    /* старые Firefox завышают scrollHeight одиночного textarea врождённой
       высотой контрола — имитируем на пробе продукта */
    IDE.editor._pitchTa.style.minHeight = '120px';
    IDE.editor.measurePitch();
  });
  const dirty = (await probe(1)).pitch;
  ok(Math.abs(clean - dirty) <= 0.02, 'шаг не изменился при min-height пробы (' + clean.toFixed(3) + ' → ' + dirty.toFixed(3) + ')');
  await p.evaluate(() => { IDE.editor._pitchTa.style.minHeight = ''; IDE.editor.measurePitch(); });

  console.log('── среда предпросмотра: sandbox-iframe без same-origin ──');
  {
    const b2 = await puppeteer.launch({ executablePath: '/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
    const p2 = await b2.newPage();
    p2.on('dialog', d => d.accept());
    await p2.goto('file://' + __dirname + '/_t61frame.html', { waitUntil: 'load' });
    await new Promise(r => setTimeout(r, 1500));
    const fr = p2.frames().find(f => f !== p2.mainFrame());
    ok(!!fr, 'iframe загружен');
    if (fr) {
      const r = await fr.evaluate(async () => {
        if (!(window.IDE && IDE.editor && IDE.editor.ta)) return { boot: false };
        let txt = '';
        for (let i = 1; i <= 120; i++) txt += 'строка ' + i + (i < 120 ? '\n' : '');
        IDE.editor.applySettings({ fontSize: 15, tabSize: 4 });
        IDE.editor.setText(txt);
        IDE.editor.curLine = 90;
        IDE.editor.renderLineLayer(120);
        const pitch = IDE.editor._pitch || 0;
        const band = document.querySelector('#lineLayer .cl.cur');
        const g90 = (IDE.editor.gutterIn || IDE.editor.gutter).children[89];
        const c1 = IDE.editor.hl.children[0], c120 = IDE.editor.hl.children[119];
        const r1 = document.createRange(); r1.selectNodeContents(c1);
        const r120 = document.createRange(); r120.selectNodeContents(c120);
        return {
          boot: true, pitch,
          bandTop: band ? band.getBoundingClientRect().top : null,
          g90Top: g90 ? g90.getBoundingClientRect().top : null,
          hl1: r1.getClientRects()[0] ? r1.getClientRects()[0].top : null,
          hl120: r120.getClientRects()[0] ? r120.getClientRects()[0].top : null
        };
      }).catch(e => ({ boot: false, err: String(e && e.message).slice(0, 80) }));
      ok(r.boot === true, 'IDE стартует в sandbox-iframe (localStorage → память)', r.err || '');
      if (r.boot) {
        ok(r.pitch > 0, 'шаг измерен в предпросмотре', r.pitch.toFixed(3));
        ok(Math.abs(r.g90Top - r.bandTop) <= 1.5, 'строка 90: гуттер≡полоса', (r.g90Top - r.bandTop).toFixed(2));
        const step119 = r.hl120 - r.hl1;
        ok(Math.abs(step119 - 119 * r.pitch) <= 2, 'равномерность 1..120 в предпросмотре', (step119 - 119 * r.pitch).toFixed(2));
      }
    }
    await b2.close();
  }

  /* ─── тур 64: АБСОЛЮТНЫЕ номера гуттера (top = padTop + (k−1)·шаг — та же
     арифметика, что у полосы .cl; раньше поток line-box'ов .ln давал
     зум-зависимое смещение 1–1.5px от текста — «номер не соответствует
     строке при изменении масштаба»). На v1.63 этих проверок нет вовсе:
     #gutterIn не существует → контрольный прогон валится. ─── */
  {
    const r64 = await p.evaluate(() => {
      const ed = IDE.editor;
      const g = ed.gutterIn;
      if (!g) return { noGutIn: true };
      const pitch = ed.lineHeight(), pt = ed._padTop || 0;
      const ta = ed.ta;
      ta.scrollTop = 333;
      ed.syncScroll();
      const ln100 = g.children[99];
      return {
        noGutIn: false,
        top100: ln100 ? parseFloat(ln100.style.top) : null,
        want100: pt + 99 * pitch,
        dataLine: ln100 ? ln100.getAttribute('data-line') : null,
        gutInTop: parseFloat(g.style.top || '0'),
        taScroll: ta.scrollTop,
        n: g.childElementCount
      };
    });
    ok(!r64.noGutIn, 'тур 64: #gutterIn существует (абсолютные номера)');
    if (!r64.noGutIn) {
      ok(Math.abs(r64.top100 - r64.want100) <= 0.05, 'тур 64: top номера 100 = padTop+99·шаг', (r64.top100 - r64.want100).toFixed(3));
      ok(Math.abs(r64.gutInTop + r64.taScroll) <= 0.01, 'тур 64: скролл двигает гуттер top’ом', (r64.gutInTop + r64.taScroll).toFixed(2));
      ok(r64.dataLine === '100' && r64.n === 200, 'тур 64: клик-цели и число номеров', r64.dataLine + '/' + r64.n);
      const r64b = await p.evaluate(() => {
        const ed = IDE.editor;
        ed.applySettings({ fontSize: 24, tabSize: 4 });   // смена шага → пересчёт top'ов
        ed.syncMetrics();
        const g = ed.gutterIn, pitch = ed.lineHeight(), pt = ed._padTop || 0;
        const t = g.children[149] ? parseFloat(g.children[149].style.top) : null;
        return { t, want: pt + 149 * pitch, pitch };   /* children[149] — строка 150 */
      });
      ok(Math.abs(r64b.t - r64b.want) <= 0.05, 'тур 64: смена шрифта → номера пересчитаны', (r64b.t - r64b.want).toFixed(3) + ' (шаг ' + r64b.pitch.toFixed(2) + ')');
    }
  }

  console.log(fails ? '✗ ПРОВАЛЕНО: ' + fails + ' из ' + checks : '═ ТУР 61-62: все ' + checks + ' проверок пройдены ═');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
