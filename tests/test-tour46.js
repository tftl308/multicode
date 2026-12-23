/* Тур 46: программный z-буфер для заливок в P3D.
   Жалоба: «в Processing плоскости чередуются по z, а у меня чёрная всегда
   перед белой». Проверяем: заливки идут через swTri (z-тест), линии —
   отложенными путями поверх, кадр без ошибок. Пиксельная проверка
   чередования — test-tour46-chrome.js. */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const vc = new VirtualConsole();
['error', 'jsdomError'].forEach(k => vc.on(k, () => {}));
vc.on('log', () => {}); vc.on('warn', () => {});

const drawCalls = [];
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
  beforeParse: function (w) {
    w.HTMLCanvasElement.prototype.getContext = function () {
      var self2 = this;
      var n = function () {};
      var c = { canvas: self2, measureText: function () { return { width: 10 }; },
        getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        createImageData: function (wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        putImageData: function () { drawCalls.push('putImageData'); }, isPointInPath: function () { return false; },
        drawImage: function () { drawCalls.push('drawImage:' + (self2.id || 'tmp')); } };
      ['save','restore','translate','rotate','scale','transform','setTransform','beginPath','closePath','moveTo','lineTo','arc','arcTo','ellipse','rect','quadraticCurveTo','bezierCurveTo','fill','stroke','clip','fillRect','strokeRect','clearRect','fillText','strokeText','setLineDash'].forEach(function (m) { c[m] = n; });
      return c;
    };
    w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,AAAA'; };
  } });
const w = dom.window;

(async () => {
  await new Promise(function (resolve) {
    const t0 = Date.now();
    (function boot() {
      if (w.IDE && w.IDE.editor && w.IDE.editor.ta) return resolve();
      if (Date.now() - t0 > 20000) { console.log('ТАЙМАУТ загрузки'); process.exit(2); }
      setTimeout(boot, 150);
    })();
  });
  const IDE = w.IDE;
  console.log('── Тур 46: z-буфер заливок (jsdom) ──');

  IDE.app.setLanguage('java');
  IDE.editor.setText(
    'void setup() { size(300, 300, P3D); }\n' +
    'void draw() {\n' +
    '  background(126);\n' +
    '  translate(width/2, height/2);\n' +
    '  rotateX(0.9); rotateY(1.3);\n' +
    '  noStroke(); fill(255);\n' +
    '  rect(-100, -100, 200, 200);\n' +
    '  rotateX(0.35); rotateY(-0.5);\n' +
    '  fill(0);\n' +
    '  rect(-100, -100, 200, 200);\n' +
    '  stroke(255); noFill();\n' +
    '  beginShape(LINES);\n' +
    '  vertex(-120, 0, 0); vertex(120, 0, 0);\n' +
    '  endShape();\n' +
    '}\n');
  IDE.app.run();
  await new Promise(r => setTimeout(r, 1500));

  const con = w.document.getElementById('consoleOut').textContent;
  const bad = con.split('\n').filter(l => /[✗]|Ошибка|не определен/i.test(l));
  ok(bad.length === 0, 'P3D-скетч: ошибок нет', bad[0] || '');
  ok(typeof IDE.gfx.__swTris === 'number' && IDE.gfx.__swTris > 0, 'заливки растеризуются через swTri (' + IDE.gfx.__swTris + ' треугольников)', IDE.gfx.__swTris);

  // порядок слоёв в кадре: putImageData-композит (заливки) раньше drawImage:tmp...
  // в jsdom-заглушке putImageData ничего не рисует, поэтому проверяем сам факт композита
  ok(drawCalls.indexOf('putImageData') >= 0, 'композит z-буфера вызывается (putImageData)');
  ok(IDE.gfx.frameCount > 10, 'анимация идёт', IDE.gfx.frameCount);

  // 2D-режим не затронут: без P3D заливки идут как раньше (ctx.fill, без swTri)
  const trisBefore = IDE.gfx.__swTris;
  IDE.app.stop && IDE.app.stop();
  IDE.app.setLanguage('python');
  IDE.editor.setText('def setup():\n    size(200, 200)\ndef draw():\n    background(30)\n    fill(255)\n    rect(50, 50, 100, 100)\n');
  IDE.app.run();
  await new Promise(r => setTimeout(r, 1200));
  ok(IDE.gfx.__swTris === trisBefore, '2D-режим: z-буфер не используется (swTri не растёт)', IDE.gfx.__swTris + ' vs ' + trisBefore);

  // тур 47: после 3D-программы статичный (без draw) проект НЕ получает
  // последний кадр предыдущего 3D-скетча: z-буфер чистится в reset(),
  // композит (putImageData) не вызывается
  IDE.app.stop && IDE.app.stop();
  const putBefore = drawCalls.filter(c => c === 'putImageData').length;
  IDE.editor.setText('def setup():\n    size(200, 200)\n    background(30)\n');
  IDE.app.run();
  await new Promise(r => setTimeout(r, 1000));
  const putAfter = drawCalls.filter(c => c === 'putImageData').length;
  ok(putAfter === putBefore, 'тур 47: статичный проект после 3D — композит старого z-буфера не вызывается (' + putAfter + ' vs ' + putBefore + ')', putAfter - putBefore);

  console.log(fail === 0 ? '═ Тур 46: все проверки пройдены ═' : '✗ ПРОВАЛЕНО: ' + fail + ' из ' + (pass + fail));
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('CRASH ' + e.stack); process.exit(1); });
