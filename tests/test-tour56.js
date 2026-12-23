/* Тур 56: полноценные вкладки файлов проекта.
   Верхняя строка редактора: program.<ext> + дополнительные файлы.
   Код-вкладки присоединяются к программе (по алфавиту, до главного файла,
   как табы Processing); текстовые вкладки — данные для loadStrings().
   Строки ошибок переводятся в (файл, строка) и открывают свою вкладку.
   Часть 1 — юнит (harness), часть 2 — интеграция в jsdom на собранном index.html. */
'use strict';

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

/* ══════ ЧАСТЬ 1: юнит (harness, без DOM) ══════ */
function unitTests() {
  const h = require('./harness');
  const IDE = h.ctx.IDE;
  const app = IDE.app;

  console.log('── Тур 56, часть 1: юнит ──');

  app.state.lang = 'python';
  app.state.code = 'b = Ball(5)\nprint(b.get())\n';
  app.state.tabs = [
    { name: 'zoo.py', kind: 'code', content: 'class Zoo:\n    pass\n' },
    { name: 'ball.py', kind: 'code', content: 'class Ball:\n    def get(self):\n        return 7\n' },
    { name: 'data.txt', kind: 'text', content: 'a\nb\n' },
    { name: 'Main.java', kind: 'code', content: 'class Main {}\n' },
  ];
  app.state.activeTab = null;

  const mp = app.mergedProgram();
  ok(mp.joined.join(',') === 'ball.py,zoo.py', 'слияние: код-вкладки по алфавиту', mp.joined.join(','));
  ok(mp.skipped.join(',') === 'Main.java', 'слияние: чужой язык — пропущен с именем', mp.skipped.join(','));
  ok(mp.text.indexOf('# ─── ball.py ───\nclass Ball:') === 0, 'слияние: вкладки ДО главного файла, с заголовком');
  ok(mp.text.indexOf('b = Ball(5)') > mp.text.indexOf('class Zoo'), 'слияние: главный файл в конце');
  // карта строк: 1=заголовок ball.py, 2-4=тело, 5=пустая, 6=заголовок zoo.py …
  ok(JSON.stringify(mp.map[2]) === '{"tab":"ball.py","line":2}', 'карта: строка 3 → ball.py:2', JSON.stringify(mp.map[2]));
  ok(mp.map[mp.map.length - 2].tab === null && mp.map[mp.map.length - 2].line === 2, 'карта: строка print → главный:2');
  ok(app.tabValidateName('ball.py', 'code', null) !== null, 'валидация: дубликат отклонён');
  ok(app.tabValidateName('a/b.py', 'code', null) !== null, 'валидация: слэш отклонён');
  ok(app.tabValidateName('program.py', 'code', null) !== null, 'валидация: program.py зарезервирован');
  ok(app.tabValidateName('utils.py', 'code', null) === null, 'валидация: нормальное имя проходит');
  ok(app.tabValidateName('ball.py', 'code', 'ball.py') === null, 'валидация: при переименовании сам себя не дубликат');

  // текстовые вкладки → ассеты; закрытые — ассет убирается
  app.syncTextTabs();
  ok(IDE.store.assets.get('data.txt') && IDE.store.assets.get('data.txt').data === 'a\nb\n',
    'syncTextTabs: текст-вкладка доступна как файл проекта');
  app.state.tabs = app.state.tabs.filter(function (t) { return t.name !== 'data.txt'; });
  app.syncTextTabs();
  ok(IDE.store.assets.get('data.txt') === null, 'syncTextTabs: закрытая вкладка убирает свой ассет');

  // normTabs: мусор отсеивается
  const nt = app.normTabs([{ name: 'a.py', content: 'x=1' }, { name: 'a.py', content: 'dup' }, null, { name: ' ', content: '' }, { name: 't.txt', kind: 'text' }, 42]);
  ok(nt.length === 2 && nt[0].name === 'a.py' && nt[0].content === 'x=1' && nt[1].kind === 'text',
    'normTabs: дубликаты/мусор отсеяны, kind по умолчанию code');

  // zipReadme с вкладками
  const rd = app.zipReadme('python', 'pyde', [{ name: 'img.png' }], [{ name: 'ball.py', kind: 'code' }, { name: 'data.txt', kind: 'text' }]);
  ok(rd.indexOf('- ball.py — вкладка кода') >= 0 && rd.indexOf('- data.txt — текстовая вкладка') >= 0,
    'zipReadme: вкладки перечислены с назначением');
}

/* ══════ ЧАСТЬ 2: интеграция (jsdom, собранный index.html) ══════ */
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
      console.log('── Тур 56, часть 2: интеграция (jsdom) ──');
      await sleep(600);
      const IDE = w.IDE, doc = w.document;

      // A. панель вкладок после загрузки
      ok(doc.querySelectorAll('#tabBar .tab').length === 1 && doc.querySelector('#tabBar .tab-plus'),
        'панель: главная вкладка + кнопка «+»');
      ok(doc.querySelector('#tabBar .main-tab').textContent === 'program.py', 'панель: ярлык program.py');

      // B. создание вкладок и запуск программы из нескольких файлов
      IDE.app.tabCreate('ball.py', 'code');
      ok(IDE.app.state.activeTab === 'ball.py' && IDE.editor.getText() === '', 'создание: вкладка открывается пустой');
      IDE.editor.setText('class Ball:\n    def __init__(self, x):\n        self.x = x\n    def get(self):\n        return self.x * 2\n');
      IDE.app.tabCreate('data.txt', 'text');
      ok(IDE.editor.plain === true, 'текст-вкладка: подсветка выключена (plain)');
      IDE.editor.setText('привет\nмир\n');
      IDE.app.tabSwitch(null);
      ok(IDE.editor.plain === false && IDE.editor.getText() === IDE.app.state.code, 'возврат на главную: подсветка включена, редактор показывает главный файл');
      IDE.editor.setText('b = Ball(21)\nprint(b.get())\nls = loadStrings("data.txt")\nprint(len(ls), ls[0])\n');
      IDE.app.run();
      await sleep(800);
      const out1 = lines();
      ok(out1.some(l => l.indexOf('42') >= 0), 'запуск: класс из вкладки работает (42)', out1.join('|'));
      ok(out1.some(l => l.indexOf('3 привет') >= 0 || l.indexOf('привет') >= 0), 'запуск: loadStrings читает текст-вкладку', out1.join('|'));
      ok(out1.some(l => l.indexOf('Присоединены код-вкладки: ball.py') >= 0), 'запуск: сообщение о присоединении вкладок');

      // C. хранение: вкладки в mc.current, восстановление после «перезагрузки»
      const saved = JSON.parse(w.sessionStorage.getItem('mc.current'));
      ok(saved.tabs && saved.tabs.map(t => t.name).join(',') === 'ball.py,data.txt', 'хранение: вкладки в mc.current');
      // D. переключение сохраняет содержимое
      IDE.app.tabSwitch('ball.py');
      ok(IDE.editor.getText().indexOf('class Ball:') === 0, 'переключение: содержимое вкладки в редакторе');
      IDE.app.tabSwitch('data.txt');
      ok(IDE.editor.getText() === 'привет\nмир\n', 'переключение: содержимое текст-вкладки в редакторе');

      // E. синтаксическая ошибка в вкладке: [ball.py] + вкладка открывается
      IDE.app.tabSwitch('ball.py');
      IDE.editor.setText('class Ball:\n    def get(self)\n        return 1\n');
      IDE.app.tabSwitch(null);
      IDE.app.run();
      await sleep(600);
      const out2 = lines();
      ok(out2.some(l => l.indexOf('[ball.py]') >= 0 && l.indexOf('def') >= 0), 'ошибка: префикс [ball.py] с подсказкой', out2.slice(-3).join('|'));
      ok(IDE.app.state.activeTab === 'ball.py', 'ошибка: вкладка с ошибкой открылась');

      // F. ошибка выполнения в вкладке: маппинг строки
      IDE.app.tabSwitch('ball.py');
      IDE.editor.setText('class Ball:\n    def bad(self):\n        return 1 / 0\n');
      IDE.app.tabSwitch(null);
      IDE.editor.setText('b = Ball(1)\nprint(b.bad())\n');
      IDE.app.run();
      await sleep(700);
      const out3 = lines();
      ok(out3.some(l => l.indexOf('[ball.py]') >= 0 && /Деление на ноль|0/i.test(l)), 'ошибка выполнения: [ball.py] + строка в вкладке', out3.slice(-3).join('|'));
      ok(IDE.app.state.activeTab === 'ball.py', 'ошибка выполнения: вкладка открылась');

      // G. переименование и закрытие
      IDE.app.tabRename('ball.py', 'orb.py');
      ok(IDE.app.state.tabs.some(t => t.name === 'orb.py') && !IDE.app.state.tabs.some(t => t.name === 'ball.py'),
        'переименование: имя обновилось');
      IDE.app.tabClose('orb.py');   // непустая — модалка
      ok(doc.querySelector('.modal') && doc.querySelector('.modal').textContent.indexOf('orb.py') >= 0,
        'закрытие непустой вкладки: подтверждение');
      doc.querySelector('.modal-foot button:last-child').click();   // «Закрыть»
      await sleep(200);
      ok(!IDE.app.state.tabs.some(t => t.name === 'orb.py') && IDE.app.state.activeTab === null,
        'закрытие: вкладка удалена, активна главная');

      // H. чужой язык: вкладка не присоединяется
      IDE.app.tabCreate('Main.java', 'code');
      IDE.editor.setText('class Main { }\n');
      IDE.app.tabSwitch(null);
      IDE.app.run();
      await sleep(600);
      const out4 = lines();
      ok(out4.some(l => l.indexOf('не присоединены (другой язык): Main.java') >= 0), 'чужой язык: предупреждение о неприсоединении', out4.slice(-2).join('|'));

      // I. перевод с вкладками: вся программа → главная, вкладки остаются
      IDE.app.state.tabs = [{ name: 'cls.py', kind: 'code', content: 'class P:\n    def v(self):\n        return 5\n' }];
      IDE.app.state.activeTab = null;
      IDE.editor.setPlainText(false);
      IDE.editor.setText('p = P()\nprint(p.v())\n');
      IDE.app.translateTo('java');
      await sleep(300);
      ok(IDE.app.state.lang === 'java' && IDE.app.state.activeTab === null, 'перевод: язык сменён, результат в главной вкладке');
      ok(/class P/.test(IDE.editor.getText()) && IDE.app.state.tabs.length === 1, 'перевод: класс из вкладки вошёл в перевод, вкладка на месте');
      IDE.app.run();
      await sleep(600);
      const out5 = lines();
      ok(out5.some(l => l.indexOf('5') >= 0), 'перевод: переведённая программа исполняется (5)', out5.slice(-2).join('|'));
      ok(out5.some(l => l.indexOf('не присоединены (другой язык): cls.py') >= 0), 'перевод: старая вкладка честно не присоединяется');

      w.close();
      resolve();
    })().catch(e => { console.error('FAIL dom', e); w.close(); resolve(); });
  });
}

unitTests();
domTests().then(() => {
  console.log('══ ТУР 56: ' + pass + ' проверок, провалов ' + fail + ' ══');
  process.exit(fail ? 1 : 0);
});
