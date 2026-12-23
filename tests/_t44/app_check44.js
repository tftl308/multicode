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
  IDE.app.setLanguage('java');
  IDE.editor.setText(fs.readFileSync('tests/_t44/esfera.pde', 'utf8'));
  IDE.app.run();
  setTimeout(() => {
    const con = w.document.getElementById('consoleOut').textContent;
    const bad = con.split('\n').filter(l => /[✗⚠]|Ошибка|не определен/i.test(l)).slice(0, 4);
    console.log('══ esfera: кадров=' + IDE.gfx.frameCount + (bad.length ? ' | ' + bad.join(' ; ').slice(0, 220) : ' | ошибок нет'));
    process.exit(0);
  }, 4000);
})();
