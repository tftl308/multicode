/* Тур 45: P3D-камера Processing + сброс матрицы на кадр + корректный mMul.
   Жалоба: «в режиме P3D чёрные квадраты при rotate, esfera убегает в
   нижний правый угол». */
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

let setTransformCount = 0, translateCount = 0;
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
  beforeParse: function (w) {
    w.HTMLCanvasElement.prototype.getContext = function () {
      var self2 = this;
      var n = function () {};
      var c = { canvas: self2, measureText: function () { return { width: 10 }; },
        getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        createImageData: function (wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        putImageData: function () {}, isPointInPath: function () { return false; },
        setTransform: function () { setTransformCount++; },
        translate: function () { translateCount++; } };
      ['save','restore','rotate','scale','transform','beginPath','closePath','moveTo','lineTo','arc','arcTo','ellipse','rect','quadraticCurveTo','bezierCurveTo','fill','stroke','clip','fillRect','strokeRect','clearRect','fillText','strokeText','setLineDash','drawImage'].forEach(function (m) { c[m] = n; });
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
  console.log('── Тур 45: матрица кадра (2D) ──');
  ok(typeof IDE.gfx.resetMatrixState === 'function', 'resetMatrixState существует');

  // 2D-скетч с translate в draw(): матрица сбрасывается КАЖДЫЙ кадр.
  // Признак: setTransform вызывается каждый кадр (сброс), translate — один
  // на кадр (не накапливается в двигающейся картинке — см. Chrome-тест).
  IDE.app.setLanguage('python');
  IDE.editor.setText('def setup():\n    size(200, 200)\ndef draw():\n    background(30)\n    translate(100, 100)\n    ellipse(0, 0, 30, 30)\n');
  IDE.app.run();
  await new Promise(r => setTimeout(r, 2000));
  const f1 = IDE.gfx.frameCount, st1 = setTransformCount, tr1 = translateCount;
  await new Promise(r => setTimeout(r, 1000));
  const f2 = IDE.gfx.frameCount, st2 = setTransformCount, tr2 = translateCount;
  const dF = f2 - f1;
  ok(dF > 20, 'анимация идёт (' + dF + ' кадров)', dF);
  ok(st2 - st1 >= dF - 2, 'матрица сбрасывается каждый кадр: setTransform ' + (st2 - st1) + ' на ' + dF + ' кадров', st2 - st1);
  ok(tr2 - tr1 >= dF - 2 && tr2 - tr1 <= dF + 2, 'translate() ровно один на кадр (' + (tr2 - tr1) + ')', tr2 - tr1);
  IDE.app.stop && IDE.app.stop();

  console.log('── Тур 45: P3D-скетч (translate+rotate+rect+LINES) ──');
  const con0 = w.document.getElementById('consoleOut').textContent;
  IDE.app.setLanguage('java');
  IDE.editor.setText(
    'void setup() { size(300, 300, P3D); }\n' +
    'void draw() {\n' +
    '  background(0);\n' +
    '  translate(width/2, height/2);\n' +
    '  rotateX(0.5); rotateY(0.7);\n' +
    '  fill(255); noStroke();\n' +
    '  rect(-60, -60, 120, 120);\n' +
    '  stroke(200); noFill();\n' +
    '  beginShape(LINES);\n' +
    '  vertex(-80, 0, 0); vertex(80, 0, 0);\n' +
    '  endShape();\n' +
    '}\n');
  IDE.app.run();
  await new Promise(r => setTimeout(r, 1500));
  const con = w.document.getElementById('consoleOut').textContent;
  const bad = con.split('\n').filter(l => /[✗]|Ошибка|не определен/i.test(l));
  ok(bad.length === 0, 'P3D: translate+rotate+rect+LINES без ошибок', bad[0] || '');
  ok(IDE.gfx.frameCount > 10, 'P3D: кадры идут', IDE.gfx.frameCount);
  ok(IDE.gfx.is3D(), 'P3D-режим включён');

  console.log(fail === 0 ? '═ Тур 45: все проверки пройдены ═' : '✗ ПРОВАЛЕНО: ' + fail + ' из ' + (pass + fail));
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('CRASH ' + e.stack); process.exit(1); });
