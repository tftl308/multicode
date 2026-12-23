const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const html = fs.readFileSync('index.html', 'utf8');
const vc = new VirtualConsole(); ['error','jsdomError'].forEach(k => vc.on(k, () => {})); vc.on('log', () => {}); vc.on('warn', () => {});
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
const t0 = Date.now();
(function boot() {
  const IDE = w.IDE;
  if (!IDE || !IDE.editor || !IDE.editor.ta) {
    if (Date.now() - t0 > 20000) { console.log('ТАЙМАУТ'); process.exit(2); }
    return setTimeout(boot, 150);
  }
  const fs2 = require('fs');
  const run = (name, src, cb) => {
    IDE.app.setLanguage('java');
    IDE.editor.setText(src);
    IDE.app.run();
    setTimeout(() => {
      const con = w.document.getElementById('consoleOut').textContent;
      const lines = con.split('\n').filter(l => /[✗⚠]|Ошибка|не определен/i.test(l)).slice(0, 3);
      console.log('══ ' + name + ': кадров=' + IDE.gfx.frameCount + (lines.length ? ' | ' + lines.join(' ; ').slice(0, 160) : ' | ошибок нет'));
      cb();
    }, 1000);
  };
  const next = (names) => {
    if (!names.length) { process.exit(0); return; }
    const nm = names[0];
    run(nm, fs2.readFileSync('tests/_t43/' + nm + '.pde', 'utf8'), () => next(names.slice(1)));
  };
  next(['rotatexy', 'mandelbrot', 'scrollbar', 'penrose']);
})();
