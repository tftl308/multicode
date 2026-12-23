/* Тур 51 / АУДИТ: агент B — распознавание ошибок по синтаксису языка.
   Для каждого языка: батарею НЕВАЛИДНЫХ программ → парсер обязан дать
   дружелюбную ошибку с правильной строкой (не молча, не падая). */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const CASES = [
  // [язык, код, ожидание-подстроки в сообщении (lower), ожидаемая строка (или 0 = любая)]
  ['python', 'def f():\nprint(1)', 'отступ|индент|ожида', 2],
  ['python', 'x = (1 + 2', 'закрыв|скобк|ожида', 0],
  ['python', 'if x > 1\n    print(1)', 'двоеточ|ожида', 1],
  ['python', 'print(1)\n  print(2)', 'отступ|индент|внезапн|ожида', 2],
  // тур 51: «;» перед end. факультативна и в реальном Pascal (разделитель,
  // не терминатор) — молчаливое принятие корректно; паттерн null = ждём успех
  ['pascal', 'var x: integer;\nbegin\n  x := 1\nend.', null, 4],
  ['pascal', 'begin\n  writeln(1);\n', 'end|ожида', 0],
  ['pascal', 'var x integer;\nbegin\nend.', 'ожида|:|двоеточ', 1],
  ['kumir', 'алг\nнач\n  цел x\n  x := 5\n  вывод x\n', 'кон|ожида', 0],
  ['kumir', 'алг\nнач\n  если x > 1\n    то вывод 1\nкон', 'все|ожида|закрыт', 0],
  ['kumir', 'алг\nнач\n  цел x\n  x = 5\nкон', ':=|ожида', 4],
  ['c', 'int main() {\n  int x = 1\n  return 0;\n}', ';|точк|ожида', 3],
  ['c', 'int main() {\n  int x = ;\n  return 0;\n}', 'выражен|ожида', 2],
  ['java', 'public class Main {\n  public static void main(String[] args) {\n    int x = 1\n  }\n}', ';|точк|ожида', 4],
  // тур 51: ASI в реальном JS прощает «var x = 1» без «;» — код валиден,
  // молчаливое принятие корректно
  ['javascript', 'function f() {\n  var x = 1\n}\nconsole.log(f());', null, 0],
  ['onesc', 'Если 1 > 0 Тогда\n  Сообщить("1");\n', 'конецесли|ожида', 0],
  ['onesc', 'Для i = 1 По 3 Цикл\n  Сообщить("x");\n', 'конеццикла|ожида', 0],
];

(async () => {
  console.log('── АУДИТ-B: распознавание синтаксических ошибок ──');
  for (const [L, code, wantRe, wantLine] of CASES) {
    let caught = false, msg = '', line = -1;
    try { IDE.langs[L].parse(code); }
    catch (e) {
      caught = true;
      msg = String(e.msg || e.message || '');
      line = e.line || 0;
    }
    const name = L + ': ' + JSON.stringify(code.split('\n')[wantLine ? Math.min(wantLine - 1, 9) : 0].slice(0, 36)) + (wantLine ? ' (стр. ' + wantLine + ')' : '');
    if (wantRe === null) {   /* тур 51: помечено легальным прощением языка */
      ok(!caught, name + ' — принято молча (легально для ' + L + ')', caught ? 'ошибка: ' + msg.slice(0, 40) : '');
      continue;
    }
    if (!caught) { ok(false, name + ' — ошибка НЕ поймана', 'парсер молча принял'); continue; }
    const re = new RegExp(wantRe, 'i');
    const lineOk = wantLine ? (line === wantLine) : true;
    // служебные крэши (не ParseError) — сразу провал
    if (/Cannot read|undefined is not|TypeError/.test(msg)) { ok(false, name + ' — КРЭШ', msg.slice(0, 70)); continue; }
    ok(re.test(msg) && lineOk, name + ' → «' + msg.slice(0, 48) + '» стр.' + line);
  }
  console.log('═══ АГЕНТ B: ' + pass + ' ✓, ' + fail + ' ✗ ═══');
  process.exit(fail ? 1 : 0);
})();
