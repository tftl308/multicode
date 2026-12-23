'use strict';
const { runLang } = require('./harness');

async function main() {
  let fails = 0;
  async function check(name, code, expected) {
    try {
      const out = await runLang('pascal', code);
      const ok = out === expected;
      if (!ok) { fails++; console.log(`✗ ${name}\n  ожидалось: ${JSON.stringify(expected)}\n  получено:  ${JSON.stringify(out)}`); }
      else console.log(`✓ ${name}`);
    } catch (e) {
      fails++; console.log(`✗ ${name} — ИСКЛЮЧЕНИЕ: ${e.message} (строка ${e.line || '?'})`);
    }
  }

  await check('hello', `begin
  writeln('Привет, мир!');
end.`, 'Привет, мир!\n');

  await check('var + арифметика', `var
  x, y: integer;
  s: real;
begin
  x := 17;
  y := 5;
  write(x div y, ' ', x mod y, ' ');
  s := x / y;
  writeln(s:0:2);
end.`, '3 2 3.40\n');

  await check('for to/downto', `var i, s: integer;
begin
  s := 0;
  for i := 1 to 5 do
    s := s + i;
  write(s, ' ');
  for i := 3 downto 1 do
    write(i);
  writeln;
end.`, '15 321\n');

  await check('while + repeat', `var i: integer;
begin
  i := 0;
  while i < 3 do begin
    write(i);
    i := i + 1;
  end;
  repeat
    i := i - 1;
    write(i);
  until i <= 0;
  writeln;
end.`, '012210\n');

  await check('function + рекурсия', `function fact(n: integer): integer;
begin
  if n <= 1 then fact := 1
  else fact := n * fact(n - 1);
end;

begin
  writeln(fact(6));
end.`, '720\n');

  await check('procedure', `procedure hello(name: string);
begin
  writeln('Привет, ', name, '!');
end;
begin
  hello('Мир');
end.`, 'Привет, Мир!\n');

  await check('readln-число', `var a: integer;
begin
  readln(a);
  writeln(a * 2);
end.`, '14\n');

  await check('boolean и логика', `var a, b: boolean;
begin
  a := true;
  b := false;
  if a and (not b) then writeln(1) else writeln(0);
  if (2 > 1) or b then writeln(2);
end.`, '1\n2\n');

  await check('random/length/odd-мелочи', `var s: string;
begin
  s := 'Pascal';
  writeln(length(s));
end.`, '6\n');

  await check('регистронезависимость', `VAR
  X: Integer;
BEGIN
  x := 3;
  Writeln(X * X);
End.`, '9\n');


  // ===== Тур 9: массивы =====
  await check('массив array[1..3] of integer', `
var
  a: array[1..3] of integer;
  i, s: integer;
begin
  a[1] := 10; a[2] := 20; a[3] := 30;
  s := 0;
  for i := 1 to 3 do
    s := s + a[i];
  writeln(s);
end.
`, '60\n');

  await check('массив real и array[0..2]', `
var
  b: array[0..2] of real;
begin
  b[0] := 1.5;
  b[1] := 2.0;
  b[2] := b[0] + b[1];
  writeln(b[2]:0:1);
end.
`, '3.5\n');

  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nВсе тесты Pascal пройдены ✓');
  process.exit(fails ? 1 : 0);
}
main().catch(e => { console.error('FAIL', e); process.exit(2); });
