// тур 59: сравнение ПОВЕДЕНИЯ одноимённых примеров во всех языках.
// Каждый пример запускается с записью графических операций (детерминированные
// random/millis), сигнатуры сравниваются между языками.
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

const DRAW = { background: 1, fill: 1, stroke: 1, circle: 1, ellipse: 1, rect: 1, square: 1, line: 1, point: 1, triangle: 1, quad: 1, text: 1, sphere: 1, box: 1, translate: 1, rotateX: 1, rotateY: 1, rotateZ: 1, image: 1, beginShape: 1, vertex: 1, endShape: 1 };

async function sigOf(langId, code) {
  const rec = [];
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let printed = [];
  const oldWrite = IDE.ui.consoleWrite;
  IDE.ui.consoleWrite = function (t) { printed.push(String(t)); };
  try {
    const ast = IDE.langs[langId].parse(code);
    const compiled = IDE.codegen.compile(ast);
    const vals = compiled.values.map(function (v, i) {
      const n = compiled.names[i];
      if (typeof v === 'function' && DRAW[n]) return function () {
        const a = Array.prototype.slice.call(arguments);
        if (rec.length < 600) rec.push(n + ':' + a.map(function (x) { return typeof x === 'number' ? (Math.round(x * 10) / 10) : (x && x.__cls__ ? 'obj' : String(x).slice(0, 12)); }).join(','));
        return v.apply(this, arguments);
      };
      if (n === 'random') return function (a, b) { const r = rnd(); return (a === undefined) ? r : (b === undefined) ? r * a : a + r * (b - a); };
      if (n === 'randColor') return function () { return 'hsl(' + Math.floor(rnd() * 360) + ',70%,55%)'; };
      if (n === 'rand') return function (a, b) { const r = rnd(); return (a === undefined) ? r : (b === undefined) ? r * a : a + r * (b - a); };
      if (n === 'randInt') return function (a, b) { return Math.floor(a + rnd() * (b - a + 1)); };
      if (n === 'randItem') return function (arr) { return arr[Math.floor(rnd() * arr.length)]; };
      if (n === 'millis' || n === 'time') return function () { return 1000; };
      return v;
    });
    const rt = IDE.rt.create({ lang: langId, profile: langId });
    const S = IDE.rt.makeScope({
      mouseX: 0, mouseY: 0, mousePressed: false, mouseIsPressed: false, mouseButton: 0,
      keyPressed: false, key: '', keyCode: 0, frameCount: 0, frameRate: 60, focused: true,
      /* тур 59: width/height — ЖИВЫЕ геттеры (как в 19-app.js), иначе size() не обновляет
         их и примеры вроде Монте-Карло сравниваются по пустым наборам точек */
      get width() { return IDE.gfx.W; }, get height() { return IDE.gfx.H; },
      PI: Math.PI, E: Math.E, TAU: Math.PI * 2, HALF_PI: Math.PI / 2, QUARTER_PI: Math.PI / 4, TWO_PI: Math.PI * 2,
      LEFT: 37, RIGHT: 39, CENTER: 3, UP: 38, DOWN: 40,
      RGB: 1, HSB: 3, CORNER: 0, CORNERS: 1, RADIUS: 2,
      TOP: 101, BOTTOM: 102, BASELINE: 0, OPEN: 1, CHORD: 2, PIE: 3,
      POINTS: 'POINTS', LINES: 'LINES', CLOSE: 'CLOSE',
      ENTER: 10, SPACE: 32, TAB: 9, ESC: 27, BACKSPACE: 8,
      P2D: 'P2D', P3D: 'P3D'
    });
    const f = compiled.factory(S, rt, ...vals);
    await f();
    // имена setup/draw — по языку (как в app.run)
    const SKETCH = { python: ['setup', 'draw'], javascript: ['setup', 'draw'], java: ['setup', 'draw'], c: ['setup', 'draw'], pascal: ['Setup', 'Draw'], kumir: ['Установки', 'Рисование'], onesc: ['setup', 'draw'] };
    const names = SKETCH[langId] || SKETCH.python;
    const isFn = function (n) { try { return typeof S[n] === 'function'; } catch (e) { return false; } };
    const findFn = function (cands) {
      for (const c of cands) if (isFn(c)) return c;
      let keys = []; try { keys = Object.keys(S); } catch (e) {}
      for (const k of keys) { if (!isFn(k)) continue; for (const c of cands) if (String(k).toLowerCase() === String(c).toLowerCase()) return k; }
      return null;
    };
    const setupN = findFn([names[0], 'setup', 'Setup', 'Установки']);
    const drawN = findFn([names[1], 'draw', 'Draw', 'Рисование']);
    if (setupN) await S[setupN]();
    for (let i = 0; i < 3 && drawN; i++) await S[drawN]();
  } catch (e) {
    return { err: e.message };
  } finally {
    IDE.ui.consoleWrite = oldWrite;
  }
  return { ops: rec, printed: printed.map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 12) };
}

(async () => {
  const ex = IDE.examples;
  const byName = {};
  for (const L of Object.keys(ex)) for (const e of ex[L]) (byName[e.name] = byName[e.name] || {})[L] = e.code;
  let bad = 0;
  for (const name of Object.keys(byName)) {
    const langs = Object.keys(byName[name]);
    const sigs = {};
    for (const L of langs) sigs[L] = await sigOf(L, byName[name][L]);
    const errs = langs.filter(L => sigs[L].err);
    if (errs.length) { console.log('✗ «' + name + '»: ОШИБКИ: ' + errs.map(L => L + ': ' + sigs[L].err.slice(0, 60)).join(' | ')); bad++; continue; }
    // эталон — python (или первый)
    const refL = langs.indexOf('python') >= 0 ? 'python' : langs[0];
    const ref = JSON.stringify(sigs[refL]);
    const diff = langs.filter(L => JSON.stringify(sigs[L]) !== ref);
    if (langs.length < 7 || diff.length) {
      bad++;
      console.log('△ «' + name + '» (' + langs.length + '/7)' + (diff.length ? ' — ОТЛИЧАЮТСЯ: ' + diff.join(', ') : ' — не во всех языках'));
      if (diff.length) {
        for (const L of diff) {
          const a = sigs[refL].ops, b = sigs[L].ops;
          let i = 0; while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
          console.log('    ' + L + ': первое расхождение на оп. ' + i + ':');
          console.log('      эталон(' + refL + '): ' + (a.slice(Math.max(0, i - 1), i + 3).join(' / ') || '—'));
          console.log('      ' + L + ': ' + (b.slice(Math.max(0, i - 1), i + 3).join(' / ') || '—'));
          const pd = sigs[refL].printed.join('|') !== sigs[L].printed.join('|');
          if (pd) {
            console.log('      вывод(' + refL + '): ' + sigs[refL].printed.join(' | ').slice(0, 140));
            console.log('      вывод(' + L + '): ' + sigs[L].printed.join(' | ').slice(0, 140));
          }
        }
      }
    } else {
      console.log('✓ «' + name + '» — 7/7, поведение идентично');
    }
  }
  console.log(bad ? '✗ проблемных: ' + bad : '✓ ВСЕ примеры идентичны');
  process.exit(bad ? 1 : 0);
})();
