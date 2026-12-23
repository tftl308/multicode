'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const CODE = fs.readFileSync(require('path').join(__dirname, '_t60voronoi.py'), 'utf8');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'] });
  const p = await b.newPage();
  p.on('dialog', d => d.accept());
  await p.goto('file://' + __dirname + '/../index.html', { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  const r = await p.evaluate(async (code) => {
    const G = IDE.gfx;
    const origLP = G.loadPixels.bind(G);
    let lpTotal = 0, lpFull = 0;
    G.loadPixels = function () { lpTotal++; const t0 = performance.now(); const rr = origLP(); if (performance.now() - t0 > 4) lpFull++; return rr; };
    IDE.app.setLanguage('python');
    IDE.editor.setText(code);
    await IDE.app.run();
    let has = false;
    for (let w = 0; w < 100; w++) { try { has = typeof IDE.app.S.c1 !== 'undefined'; } catch (e) {} if (has) break; await new Promise(r => setTimeout(r, 30)); }
    const f0 = G.frameCount;
    await new Promise(r => setTimeout(r, 8000));
    let n1 = 0;
    try { n1 = IDE.app.S.c1.length; } catch (e) {}
    IDE.gfx.loadPixels();
    const px = IDE.gfx.pixels();
    let colored = 0; const colors = {};
    for (let i = 0; i < px.length; i++) if (px[i] !== 'rgb(255,255,255)') { colored++; colors[px[i]] = 1; }
    return { frames: G.frameCount - f0, lpFull, n1, colored, colorKinds: Object.keys(colors).length,
             consoleLines: document.querySelectorAll('#consoleOut .c-line').length,
             lastConsole: Array.from(document.querySelectorAll('#consoleOut .c-line')).slice(-1).map(x => x.textContent.slice(0, 50)) };
  }, CODE).catch(e => ({ err: String(e && e.message).slice(0, 150) }));
  console.log(JSON.stringify(r));
  await b.close();
})();
