/* Тур 57: загрузка папки проекта — файлы классов открываются ВКЛАДКАМИ
   (раньше вклеивались в текст программы с комментарием-заголовком).
   Главный файл (имя = имя папки, как Processing) — главная вкладка;
   класс-файлы того же языка — код-вкладки; пропущенные (чужой язык,
   не-класс, дубликат) — предупреждение в консоли. Ссылки
   loadImage/loadStrings ищутся и в файлах классов.
   Часть 1 — юнит (harness), часть 2 — jsdom на собранном index.html. */
'use strict';

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

function unitTests() {
  const h = require('./harness');
  const IDE = h.ctx.IDE;
  const app = IDE.app;
  console.log('── Тур 57, часть 1: юнит ──');

  const main = { name: 'sketch.pyde', lang: 'python', text: 'b = Ball(2)\nprint(b.v())\n' };
  const others = [
    { name: 'zoo.py', lang: 'python', text: 'class Zoo:\n    pass\n' },
    { name: 'ball.py', lang: 'python', text: 'class Ball:\n    def v(self):\n        return 21\n' },
    { name: 'notes.txt', lang: null, text: 'данные' },
    { name: 'Main.java', lang: 'java', text: 'class Main {}\n' },
    { name: 'helper.py', lang: 'python', text: 'def f():\n    return 1\n' }   // не-класс
  ];
  const sp = app.splitClassFiles(main, others);
  ok(sp.classFiles.length === 2 && sp.classFiles[0].name === 'ball.py' && sp.classFiles[1].name === 'zoo.py',
    'splitClassFiles: только класс-файлы того же языка, по алфавиту', JSON.stringify(sp.classFiles.map(c => c.name)));
  ok(sp.classFiles[0].content.indexOf('class Ball') === 0, 'splitClassFiles: содержимое без изменений');
  /* сортировка — JS-порядок строк: заглавные буквы раньше строчных ('M' < 'h') */
  ok(sp.skipped.join(',') === 'Main.java,helper.py,notes.txt', 'splitClassFiles: чужой язык/не-класс пропущены', sp.skipped.join(','));

  // mergeCodeFiles (совместимость, тур 32) — то же поведение, что до тура 57
  const m = app.mergeCodeFiles(main, others);
  ok(m.joined.join(',') === 'ball.py,zoo.py' &&
    m.text.indexOf('class Ball') < m.text.indexOf('b = Ball(2)') &&
    m.text.indexOf('class Zoo') < m.text.indexOf('b = Ball(2)') &&
    m.text.indexOf('# ─── ball.py — файл классов') > 0,
    'mergeCodeFiles (совместимость): классы до главного файла, с заголовками');
}

function domTests() {
  return new Promise((resolve) => {
    const fs = require('fs');
    const JSDOM = require('jsdom').JSDOM;
    const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
    const vc = new (require('jsdom').VirtualConsole)();
    vc.on('jsdomError', function () {});
    vc.on('log', function () {});
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
      beforeParse: function (w) { patchCanvas(w); }
    });
    const w = dom.window;
    function patchCanvas(w) {
      w.HTMLCanvasElement.prototype.getContext = function () {
        const noop = function () {};
        return { canvas: this, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', globalAlpha: 1,
          save: noop, restore: noop, translate: noop, rotate: noop, scale: noop, beginPath: noop, closePath: noop,
          moveTo: noop, lineTo: noop, arc: noop, rect: noop, fill: noop, stroke: noop, fillRect: noop,
          strokeRect: noop, clearRect: noop, fillText: noop, measureText: function () { return { width: 10 }; },
          setLineDash: noop, getLineDash: function () { return []; },
          createLinearGradient: function () { return { addColorStop: noop }; }, drawImage: noop,
          getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
          putImageData: noop, setTransform: noop, quadraticCurveTo: noop, bezierCurveTo: noop, ellipse: noop };
      };
      w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,' + 'A'.repeat(64); };
    }
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const lines = () => w.document.querySelector('#consoleOut').textContent.split('\n').map(l => l.trim()).filter(Boolean);

    (async () => {
      console.log('── Тур 57, часть 2: jsdom, загрузка папки ──');
      await sleep(600);
      const IDE = w.IDE, doc = w.document;
      const F = w.File;

      // «папка» bouncy/: bouncy.pyde (главный, имя = папка), ball.py (класс), util.py (не-класс), Extra.java (чужой)
      const mainCode = 'b = Ball(21)\nprint(b.v())\n';
      const ballCode = 'class Ball:\n    def __init__(self, v):\n        self.vv = v\n    def v(self):\n        return self.vv * 2\n';
      const mk = (parts, name, rel) => {
        const f = new F(parts, name, { type: 'text/plain' });
        try { Object.defineProperty(f, 'webkitRelativePath', { value: rel }); } catch (e) {}
        return f;
      };
      IDE.app.loadFiles([
        mk([mainCode], 'bouncy.pyde', 'bouncy/bouncy.pyde'),
        mk([ballCode], 'ball.py', 'bouncy/ball.py'),
        mk(['def f():\n    return 1\n'], 'util.py', 'bouncy/util.py'),
        mk(['class Extra { }\n'], 'Extra.java', 'bouncy/Extra.java'),
        mk(['level1\nlevel2\n'], 'levels.txt', 'bouncy/levels.txt')
      ]);
      await sleep(900);

      ok(IDE.app.state.projectName === 'bouncy', 'главный файл = имя папки (Processing)');
      ok(IDE.editor.getText() === mainCode, 'редактор: ЧИСТЫЙ главный файл (без вклеенных классов)');
      ok(IDE.app.state.mainName === 'bouncy.pyde', 'ярлык главной вкладки = имя файла');
      const tabs = (IDE.app.state.tabs || []).map(t => t.name);
      ok(tabs.join(',') === 'ball.py', 'файл классов открыт ВКЛАДКОЙ (не вклеен)', tabs.join(','));
      ok(IDE.app.state.activeTab === null, 'активна главная вкладка (как в Processing)');
      ok(doc.querySelectorAll('#tabBar .tab').length === 2, 'панель: главная + 1 вкладка');
      const tabBtn = Array.from(doc.querySelectorAll('#tabBar .tab')).find(t => t.textContent.indexOf('ball.py') >= 0);
      ok(!!tabBtn, 'вкладка ball.py видна в панели');

      /* предупреждения загрузки — ДО запуска (тур 42: каждый запуск чистит консоль) */
      const loadOut = lines();
      ok(loadOut.some(l => l.indexOf('util.py — не открыт (нет классов или другой язык)') >= 0), 'пропуск: util.py — не-класс, предупреждение', loadOut.slice(-3).join('|'));
      ok(loadOut.some(l => l.indexOf('Extra.java — не открыт') >= 0), 'пропуск: Extra.java — чужой язык');

      // запуск: класс из вкладки работает
      IDE.app.run();
      await sleep(800);
      const out1 = lines();
      ok(out1.some(l => l.indexOf('42') >= 0), 'запуск: класс из вкладки работает (42)', out1.slice(-3).join('|'));
      ok(out1.some(l => l.indexOf('Присоединены код-вкладки: ball.py') >= 0), 'консоль: вкладка присоединена при запуске');

      // клик по вкладке — редактирование файла классов
      tabBtn.click();
      await sleep(200);
      ok(IDE.app.state.activeTab === 'ball.py' && IDE.editor.getText() === ballCode, 'клик по вкладке: файл классов в редакторе');

      // «перезагрузка» — вкладки восстановились (sessionStorage)
      const saved = JSON.parse(w.sessionStorage.getItem('mc.current'));
      ok(saved.tabs && saved.tabs.map(t => t.name).join(',') === 'ball.py', 'хранение: вкладка в mc.current');

      // java-папка: .pde классы
      IDE.app.loadFiles([
        mk(['Orb o;\nvoid setup() {\n    size(200, 200);\n    o = new Orb();\n}\nvoid draw() {\n    background(0);\n    o.show();\n}\n'], 'orbit.pde', 'orbit/orbit.pde'),
        mk(['class Orb {\n    void show() {\n        circle(100, 100, 30);\n    }\n}\n'], 'orb.pde', 'orbit/orb.pde')
      ]);
      await sleep(900);
      const jtabs = (IDE.app.state.tabs || []).map(t => t.name);
      ok(IDE.app.state.lang === 'java' && jtabs.join(',') === 'orb.pde', 'java-папка: класс .pde — вкладка', jtabs.join(','));
      ok(IDE.editor.getText().indexOf('Orb o;') === 0, 'java-папка: главный .pde в редакторе');
      IDE.app.run();
      await sleep(800);
      const out2 = lines();
      ok(out2.some(l => l.indexOf('Присоединены код-вкладки: orb.pde') >= 0), 'java: вкладка присоединена при запуске');

      // ссылка на данные ВНУТРИ файла классов: loadStrings в методе класса
      IDE.app.loadFiles([
        mk(['w = World()\nprint(w.first())\n'], 'w.pyde', 'w/w.pyde'),
        mk(['class World:\n    def first(self):\n        ls = loadStrings("levels.txt")\n        return ls[0]\n'], 'world.py', 'w/world.py'),
        mk(['alpha\nbeta\n'], 'levels.txt', 'w/levels.txt')
      ]);
      await sleep(900);
      const wtabs = (IDE.app.state.tabs || []).map(t => t.name);
      ok(wtabs.join(',') === 'world.py', 'папка с данными: класс — вкладка', wtabs.join(','));
      ok((IDE.app.state.assets || []).some(a => a.name === 'levels.txt'), 'loadStrings ВНУТРИ класса: файл найден и добавлен');
      IDE.app.run();
      await sleep(800);
      const out3 = lines();
      ok(out3.some(l => l.indexOf('alpha') >= 0), 'запуск: данные из loadStrings в методе класса (alpha)', out3.slice(-3).join('|'));

      w.close();
      resolve();
    })().catch(e => { console.error('FAIL dom', e); w.close(); resolve(); });
  });
}

unitTests();
domTests().then(() => {
  console.log('══ ТУР 57: ' + pass + ' проверок, провалов ' + fail + ' ══');
  process.exit(fail ? 1 : 0);
});
