/* Тур 44: пример Esfera (processing.org) — Pelo[] lista; (массив объектов),
   затенение поля локальной с точки объявления, beginShape(LINES)+vertex 3D. */
const fs = require('fs');
const path = require('path');
const { ctx, runLang } = require('./harness');
const { JSDOM, VirtualConsole } = require('jsdom');

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

(async () => {
  console.log('── Тур 44: java-парсер — массивы объектов и затенение ──');
  // 1) Pelo[] lista; на верхнем уровне — раньше «Пустые скобки []»
  try {
    ctx.IDE.langs.java.parse('class Pelo { float z = 1; }\nPelo[] lista;\nvoid setup() { size(200, 200); }\n');
    ok(true, 'Pelo[] lista; на верхнем уровне разбирается');
  } catch (e) { ok(false, 'Pelo[] lista; на верхнем уровне разбирается', e.message); }
  // 2) локальное Pelo[] x; внутри метода
  try {
    ctx.IDE.langs.java.parse('class Pelo { float z = 1; }\nvoid setup() { size(200, 200); Pelo[] x = new Pelo[3]; }\n');
    ok(true, 'Pelo[] x = new Pelo[3]; внутри метода разбирается');
  } catch (e) { ok(false, 'Pelo[] x = new Pelo[3]; внутри метода разбирается', e.message); }
  // 3) затенение поля локальной — С ТОЧКИ объявления (java-семантика)
  try {
    const out = await runLang('java', 'class T {\n  float z = 5;\n  void test() {\n    println(z);\n    float z = 9;\n    println(z);\n  }\n}\nvoid setup() { size(200, 200); T t = new T(); t.test(); }\n');
    ok(out.trim() === '5\n9', 'затенение: до объявления — поле, после — локальная', JSON.stringify(out));
  } catch (e) { ok(false, 'затенение: до объявления — поле, после — локальная', e.message.slice(0, 100)); }
  // 4) массив объектов: длина, запись, вызов метода элемента
  try {
    const out = await runLang('java', 'class Pelo { float v = 7; float get() { return v; } }\nvoid setup() {\n  size(200, 200);\n  Pelo[] arr = new Pelo[3];\n  for (int i = 0; i < arr.length; i++) arr[i] = new Pelo();\n  println(arr.length);\n  println(arr[2].get());\n}\n');
    ok(out.trim() === '3\n7', 'Pelo[] arr: length, arr[i] = new Pelo(), arr[i].get()', JSON.stringify(out));
  } catch (e) { ok(false, 'Pelo[] arr: length, arr[i] = new Pelo(), arr[i].get()', e.message.slice(0, 100)); }
  // 5) блок-скоуп: локальная из { } не затеняет поле после блока
  try {
    const out = await runLang('java', 'class T {\n  float z = 5;\n  void test() {\n    { float z = 9; println(z); }\n    println(z);\n  }\n}\nvoid setup() { size(200, 200); T t = new T(); t.test(); }\n');
    ok(out.trim() === '9\n5', 'блок-скоуп: после } поле снова видно', JSON.stringify(out));
  } catch (e) { ok(false, 'блок-скоуп: после } поле снова видно', e.message.slice(0, 100)); }

  // 6) полный пример Esfera через собранное приложение (jsdom)
  console.log('── Тур 44: Esfera — прогон приложения ──');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const vc = new VirtualConsole();
  ['error', 'jsdomError'].forEach(k => vc.on(k, () => {}));
  vc.on('log', () => {}); vc.on('warn', () => {});
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
    beforeParse: function (w) {
      w.HTMLCanvasElement.prototype.getContext = function () {
        var n = function () {};
        var c = { canvas: this, measureText: function () { return { width: 10 }; },
          getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
          createImageData: function (wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
          putImageData: function () {}, isPointInPath: function () { return false; } };
        ['save','restore','translate','rotate','scale','transform','setTransform','beginPath','closePath','moveTo','lineTo','arc','arcTo','ellipse','rect','quadraticCurveTo','bezierCurveTo','fill','stroke','clip','fillRect','strokeRect','clearRect','fillText','strokeText','setLineDash','drawImage','putImageData'].forEach(function (m) { c[m] = n; });
        return c;
      };
      w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,AAAA'; };
    } });
  const w = dom.window;
  await new Promise(function (resolve) {
    const t0 = Date.now();
    (function boot() {
      const IDE = w.IDE;
      if (!IDE || !IDE.editor || !IDE.editor.ta) {
        if (Date.now() - t0 > 20000) { ok(false, 'приложение загрузилось'); process.exit(2); }
        return setTimeout(boot, 150);
      }
      resolve();
    })();
  });
  const IDE = w.IDE;
  IDE.app.setLanguage('java');
  IDE.editor.setText(fs.readFileSync(path.join(__dirname, '_t44', 'esfera.pde'), 'utf8'));
  w.__lines3d = 0;
  (function () {
    const orig = IDE.gfx.line.bind(IDE.gfx);
    IDE.gfx.line = function () { w.__lines3d++; return orig.apply(this, arguments); };
  })();
  IDE.app.run();
  await new Promise(function (r) { setTimeout(r, 5000); });
  const con = w.document.getElementById('consoleOut').textContent;
  const bad = con.split('\n').filter(function (l) { return /[✗]|Ошибка|не определен/i.test(l); });
  ok(bad.length === 0, 'Esfera: ошибок в консоли нет', bad[0] || '');
  ok(IDE.gfx.frameCount >= 2, 'Esfera: draw-цикл идёт (кадров ≥ 2)', IDE.gfx.frameCount);
  ok(w.__lines3d > 1000, 'Esfera: волоски рисуются линиями (> 1000 line-вызовов)', w.__lines3d);

  console.log(fail === 0 ? '═ Тур 44: все проверки пройдены ═' : '✗ ПРОВАЛЕНО: ' + fail + ' из ' + (pass + fail));
  process.exit(fail === 0 ? 0 : 1);
})().catch(function (e) { console.error('CRASH ' + e.stack); process.exit(1); });
