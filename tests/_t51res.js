// тур 51, фикс-4: рез-параметры КуМИР — прямой vs перевод в JS
const h = require('./harness');
const IDE = h.ctx.IDE;
(async () => {
  const cases = [
    ['1. вызов оператором, один рез', 'алг\nнач\n  цел a, b\n  a := 3\n  б(a, b)\n  вывод a, " ", b, нс\nкон\nалг б(арг цел x, рез цел y)\nнач\n  y := x * x\nкон', '3 9'],
    ['2. два рез подряд', 'алг\nнач\n  цел q, w, e\n  q := 2\n  тр(q, w, e)\n  вывод w + e, нс\nкон\nалг тр(арг цел x, рез цел y, рез цел z)\nнач\n  y := x + 1\n  z := x + 2\nкон', '7'],
    ['3. знач + рез, присваивание', 'алг цел F(рез цел y)\nнач\n  y := 5\n  знач := y * 2\nкон\nалг\nнач\n  цел m, r\n  r := F(m)\n  вывод r, " ", m, нс\nкон', '10 5'],
    ['5. обычная функция (без рез)', 'алг\nнач\n  цел a\n  a := 7\n  вывод б(a), нс\nкон\nалг цел б(арг цел x)\nнач\n  знач := x + 1\nкон', '8'],
    ['6. рез вызов в цикле', 'алг\nнач\n  цел i, s, d\n  s := 0\n  нц для i от 1 до 3\n    д(i, d)\n    s := s + d\n  кц\n  вывод s, нс\nкон\nалг д(арг цел x, рез цел y)\nнач\n  y := x * 10\nкон', '60'],
    ['7. рез-переменная уже имела значение', 'алг\nнач\n  цел a, b\n  b := 100\n  a := 3\n  б(a, b)\n  вывод b, нс\nкон\nалг б(арг цел x, рез цел y)\nнач\n  y := x * x\nкон', '9'],
  ];
  let fails = 0;
  for (const [title, code, want] of cases) {
    const direct = await h.runLang('kumir', code);
    let via = null;
    try {
      const js = IDE.translators.translate(IDE.langs.kumir.parse(code), 'javascript');
      via = await h.runLang('javascript', js);
    } catch (e) { via = 'ERR: ' + e.message; }
    const ok = direct === via && direct.trim() === want;
    if (!ok) fails++;
    console.log((ok ? '✓' : '✗') + ' ' + title + ': ' + JSON.stringify(direct.trim()) +
      (direct === via ? ' = перевод' : ' ≠ ' + JSON.stringify(String(via).trim())));
  }
  // известные ограничения (документированы):
  // а) знач не присвоено: прямой печатает «None», перевод JS — «null»
  //    (реальный КуМИР дал бы ошибку «знач не присвоено»; рез-часть совпадает)
  // б) рез-вызов внутри ВЫРАЖЕНИЯ (вывод G(1,a,2,b)): прямой не копирует
  //    (с туром 51 — предупреждение линтера), перевод честно отказывается
  try {
    IDE.translators.translate(IDE.langs.kumir.parse('алг\nнач\n  цел a, b\n  вывод б(a, b) + 1, нс\nкон\nалг цел б(арг цел x, рез цел y)\nнач\n  y := 1\n  знач := x\nкон'), 'javascript');
    console.log('✗ выражение с рез: отказ НЕ выдан'); fails++;
  } catch (e) { console.log('✓ выражение с рез: честный отказ перевода'); }
  const wLint = IDE.app.lintResInExpr(IDE.langs.kumir.parse('алг цел G(арг цел x, рез цел y)\nнач\n  y := x\n  знач := y\nкон\nалг\nнач\n  цел a, b\n  вывод G(1, a, 2, b), нс\nкон'));
  console.log((wLint.length === 1 ? '✓' : '✗') + ' линт рез-в-выражении: предупреждений ' + wLint.length);
  if (wLint.length !== 1) fails++;
  console.log(fails ? '✗ ' + fails + ' fails' : '✓ рез-параметры: все кейсы');
})();
