const { ctx } = require('./harness');
const fs = require('fs');
const code = (() => {
  const src = fs.readFileSync(require('path').join(__dirname, '..', 'src', '19-app.js'), 'utf8');
  const m = src.match(/var DEFAULT_PY = (\[[\s\S]*?\])\.join/);
  return eval(m[1]).join('\n');
})();
(async () => {
  // глушим рисование
  const G = ctx.IDE.gfx;
  G.W = 640; G.H = 480;
  for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(G))) {
    if (typeof G[k] === 'function' && !['constructor'].includes(k)) G[k] = function(){};
  }
  for (const k of Object.keys(G)) if (typeof G[k] === 'function') G[k] = function(){};
  const lang = ctx.IDE.langs.python;
  const compiled = ctx.IDE.codegen.compile(lang.parse(code));
  const rt = ctx.IDE.rt.create({ lang: 'python', profile: 'python' });
  const S = ctx.IDE.rt.makeScope({ get width(){return 640;}, get height(){return 480;}, PI: Math.PI });
  const fn = compiled.factory(S, rt, ...compiled.values);
  await fn();
  if (!('setup' in S) || !('draw' in S)) { console.error('FAIL: нет setup/draw после топ-левела:', Object.keys(S).join(',')); process.exit(1); }
  await S.setup();
  const trace = [];
  let flips = 0, lastSign = Math.sign(S.red.dx), minMax = { minX: 1e9, maxX: -1e9 };
  for (let i = 0; i < 240; i++) {
    await S.draw();
    minMax.minX = Math.min(minMax.minX, S.red.x); minMax.maxX = Math.max(minMax.maxX, S.red.x);
    if (i % 40 === 0) trace.push(`кадр${i}: red(${S.red.x.toFixed(0)},${S.red.y.toFixed(0)},v${S.red.dx.toFixed(1)};${S.red.dy.toFixed(1)}) blue(${S.blue.x.toFixed(0)},${S.blue.y.toFixed(0)},v${S.blue.dx.toFixed(1)};${S.blue.dy.toFixed(1)})`);
    if (Math.sign(S.red.dx) !== lastSign) flips++;
    lastSign = Math.sign(S.red.dx);
    if (S.red.x < -60 || S.red.x > 700 || S.red.y < -60 || S.red.y > 540) { console.error('FAIL: вылет за пределы, кадр', i); process.exit(1); }
  }
  console.log(trace.join('\n'));
  console.log(`инверсий dx: ${flips} | red.x ∈ [${minMax.minX.toFixed(0)}, ${minMax.maxX.toFixed(0)}] | конечн. red v=(${S.red.dx.toFixed(2)},${S.red.dy.toFixed(2)}) blue v=(${S.blue.dx.toFixed(2)},${S.blue.dy.toFixed(2)})`);
  const moved = minMax.maxX - minMax.minX > 50;
  if (!(moved && flips >= 1)) { console.error('FAIL: шарики не движутся/не отскакивают'); process.exit(1); }
  console.log('OK: шарики движутся и отскакивают (test-default-balls)');
})().catch(e => console.log('ERR:', e.msg || e.message, 'строка', e.line));
