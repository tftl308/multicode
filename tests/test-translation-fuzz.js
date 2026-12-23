/* Тур 31, задание 8: фаззинг переводов.
 * Генератор 100 случайных программ (циклы/условия/массивы/арифметика) — каждая
 * материализуется на ВСЕХ 7 языках (переводом с python-эталона), затем каждый
 * оригинал переводится во все 6 остальных языков: исполнение оригинала и
 * перевода, сравнение вывода. Итого 100 × 7 × 6 = 4200 переводческих проб.
 *
 * ГПСЧ заземлён (mulberry32-like LCG) — прогоны воспроизводимы; сид можно
 * передать аргументом: node tests/test-translation-fuzz.js 424242.
 *
 * Ограничения генератора (осознанные, см. СЕМАНТИЧЕСКИЕ_РАСХОЖДЕНИЯ.md):
 *  - операнды «//» и «%» всегда положительны (отрицательные операнды —
 *    документированное семантическое расхождение языков, не баг перевода);
 *  - только целые числа (вещественный вывод зависит от форматирования);
 *  - for..in по списку не генерируется (КуМИР/1С — честный отказ по каталогу);
 *  - без функций/классов (задача: циклы/условия/массивы).
 * Цель: ≥ 95% успешных переводов (переведено + исполнено + вывод совпал). */
'use strict';
const { ctx, runLang } = require('./harness');
const IDE = ctx.IDE;
IDE.rt.makeAPI();

let fails = 0;
const ok = (c, n, extra) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra ? ' → ' + extra : '')); if (!c) fails++; };

/* ── ГПСЧ (LCG, детерминированный) ── */
let seed = parseInt(process.argv[2], 10) || 20260918;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function ri(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
function pick(arr) { return arr[ri(0, arr.length - 1)]; }
function chance(p) { return rnd() < p; }

/* ── Генератор программ: python-текст + трекинг знака переменных ──
 * pos-трекинг: var → true (значение гарантированно ≥ 0) | false (может быть < 0).
 * «//» и «%» эмитятся ТОЛЬКО с положительными операндами. */
function genProgram() {
  const lines = [];
  const intVars = {};    // name → pos
  const arrVars = [];    // имена массивов (элементы всегда ≥ 0)
  let nCounter = 0;
  const fresh = (pfx) => { return pfx + (++nCounter); };

  function lit() { return String(ri(1, 19)); }
  function atom() {
    const choices = ['lit'];
    if (Object.keys(intVars).length) choices.push('var');
    if (arrVars.length) choices.push('arr');
    const c = pick(choices);
    if (c === 'var') { const v = pick(Object.keys(intVars)); return { t: v, pos: intVars[v] }; }
    if (c === 'arr') { const a = pick(arrVars); return { t: a + '[' + ri(0, 2) + ']', pos: true }; }
    return { t: lit(), pos: true };
  }
  function expr(depth) {
    if (depth <= 0 || chance(0.3)) return atom();
    const op = pick(['+', '*', '-', '+', '*']);
    const l = expr(depth - 1), r = expr(depth - 1);
    if (op === '-') return { t: '(' + l.t + ' - ' + r.t + ')', pos: false };
    return { t: '(' + l.t + ' ' + op + ' ' + r.t + ')', pos: l.pos && r.pos };
  }
  /* выражение с гарантированно положительными операндами (для // и %) */
  function posExpr(depth) {
    let e = expr(depth);
    let guard = 0;
    while ((!e.pos) && guard++ < 8) e = expr(depth);
    if (!e.pos) e = { t: '(' + e.t + ' + 100)', pos: false }; // не должно случиться — но безопасно
    return e;
  }
  function divmodExpr() {
    const l = posExpr(1);
    /* правый операнд ≥ 1: литерал 1..19 или (expr + 1) — иначе «Деление на ноль»
       (позиционность гарантирует лишь ≥ 0) */
    const r = chance(0.5) ? String(ri(1, 19)) : '(' + posExpr(0).t + ' + 1)';
    const op = chance(0.5) ? '//' : '%';
    return { t: '(' + l.t + ' ' + op + ' ' + r + ')', pos: true };
  }
  function cond() {
    const c = pick(['lt', 'gt', 'eq', 'le', 'ge', 'and', 'or']);
    if (c === 'and' || c === 'or') {
      return condSimple() + (c === 'and' ? ' and ' : ' or ') + condSimple();
    }
    return condSimple();
  }
  function condSimple() {
    const l = expr(1), r = expr(1);
    const op = pick(['<', '>', '==', '<=', '>=', '!=']);
    return l.t + ' ' + op + ' ' + r.t;
  }
  function printStmt() {
    if (chance(0.15)) return 'print("текст ' + ri(1, 9) + '")';
    return 'print(' + expr(2).t + ')';
  }
  /* оператор: allowNew — можно СОЗДАВАТЬ переменную (только верхний уровень!);
     во вложенных блоках (if/for/while) присваиваем лишь существующим —
     иначе переменная окажется определённой условно (в python это работает,
     в переводе — хрупко). */
  function simpleStmt(ind, allowNew, noAssign) {
    const kinds = ['assign', 'assign', 'print', 'divmod'];
    if (arrVars.length) kinds.push('arrwrite');
    const kind = pick(kinds);
    /* noAssign — переменные, которым нельзя присваивать (счётчик while в своём теле) */
    const existing = Object.keys(intVars).filter(v => !noAssign || !noAssign[v]);
    if (kind === 'assign' && allowNew && !(existing.length && chance(0.4))) {
      const v = fresh('v');
      const e = expr(2);            // вычислить выражение ДО регистрации переменной (без самомодификации)
      intVars[v] = e.pos;
      lines.push(ind + v + ' = ' + e.t);
    } else if (kind === 'assign' && existing.length) {
      const v = pick(existing);
      const e = expr(2);
      intVars[v] = intVars[v] && e.pos;
      lines.push(ind + v + ' = ' + e.t);
    } else if (kind === 'arrwrite' && arrVars.length) {
      lines.push(ind + pick(arrVars) + '[' + ri(0, 2) + '] = ' + posExpr(1).t);
    } else if (kind === 'divmod' && (allowNew || existing.length)) {
      const dm = divmodExpr();
      if (allowNew) {
        const v = fresh('v');
        intVars[v] = true;
        lines.push(ind + v + ' = ' + dm.t);
      } else {
        const v = pick(existing);
        intVars[v] = true;
        lines.push(ind + v + ' = ' + dm.t);
      }
    } else {
      lines.push(ind + printStmt());
    }
  }
  function block(ind, n, allowNew, noAssign) { for (let k = 0; k < n; k++) simpleStmt(ind, allowNew, noAssign); }

  const nStmts = ri(4, 7);
  for (let s = 0; s < nStmts; s++) {
    const kind = pick(['simple', 'simple', 'arr', 'if', 'for', 'while']);
    if (kind === 'arr') {
      const a = fresh('a');
      arrVars.push(a);
      lines.push(a + ' = [' + ri(1, 9) + ', ' + ri(1, 9) + ', ' + ri(1, 9) + ']');
    } else if (kind === 'if') {
      const hasEl = chance(0.7), hasElif = chance(0.4);
      const before = Object.assign({}, intVars);   // pos-трекинг: консервативно
      const assignedIn = [];
      const restore = function () { for (const k of Object.keys(intVars)) intVars[k] = before[k]; };
      lines.push('if ' + cond() + ':');
      block('    ', ri(1, 2), false);
      assignedIn.push(Object.assign({}, intVars));
      restore();
      if (hasElif) {
        lines.push('elif ' + cond() + ':');
        block('    ', 1, false);
        assignedIn.push(Object.assign({}, intVars));
        restore();
      }
      if (hasEl) {
        lines.push('else:');
        block('    ', 1, false);
        assignedIn.push(Object.assign({}, intVars));
      }
      /* после if: переменная положительна надёжно, только если была положительной
         до И ни в одной ветви не стала неположительной (ветвь могла не выполниться) */
      for (const v of Object.keys(intVars)) {
        intVars[v] = (before[v] === true) && assignedIn.every(b => b[v] !== false);
      }
    } else if (kind === 'for') {
      const i = fresh('i');
      const saved = Object.assign({}, intVars);
      intVars[i] = true;                          // переменная цикла — только ВНУТРИ тела
      const step = chance(0.3) ? ', ' + pick(['2', '3']) : '';
      const a = ri(1, 5), b = a + ri(2, 9);
      lines.push('for ' + i + ' in range(' + a + ', ' + b + step + '):');
      const beforeBody = Object.assign({}, intVars);
      block('    ', ri(1, 3), false);
      /* тело могло не выполниться: pos = до-цикла && в-теле */
      for (const v of Object.keys(intVars)) {
        if (beforeBody[v] === undefined) { delete intVars[v]; continue; }
        intVars[v] = beforeBody[v] === true && intVars[v] === true;
      }
      delete intVars[i];                          // вне цикла переменная недоступна (область видимости!)
      for (const k of Object.keys(intVars)) if (saved[k] === undefined && k !== i) delete intVars[k];
    } else if (kind === 'while') {
      const c = fresh('c');
      intVars[c] = true;
      const stop = ri(3, 8), step = ri(1, 3);
      lines.push(c + ' = ' + ri(0, 2));
      lines.push('while ' + c + ' < ' + stop + ':');
      const beforeBody = Object.assign({}, intVars);
      if (chance(0.3)) {
        lines.push('    if ' + c + ' == ' + ri(1, stop - 1) + ':');
        lines.push('        ' + c + ' = ' + c + ' + ' + step);
        lines.push('        continue');
      }
      if (chance(0.25)) {
        lines.push('    if ' + condSimple() + ':');
        lines.push('        break');
      }
      block('    ', ri(0, 2), false, { [c]: 1 });   // счётчик в теле не пере присваивается
      lines.push('    ' + c + ' = ' + c + ' + ' + step);
      for (const v of Object.keys(intVars)) {
        if (beforeBody[v] === undefined) { delete intVars[v]; continue; }
        intVars[v] = beforeBody[v] === true && intVars[v] === true;
      }
    } else {
      simpleStmt('', true);
    }
  }
  lines.push(printStmt());
  return lines.join('\n');
}

/* ── Прогон ── */
const LANGS = ['python', 'javascript', 'pascal', 'kumir', 'c', 'java', 'onesc'];
const N = 100;

(async () => {
  let total = 0, passed = 0, refused = 0;
  const byDir = {};         // 'python→pascal' → [pass, total]
  const refusals = {};      // текст отказа → количество (каталог ограничений)
  const mismatches = [];
  let genFails = 0; const matErr = {};

  for (let p = 0; p < N; p++) {
    const py = genProgram();
    let ast;
    try { ast = IDE.langs.python.parse(py); } catch (e) { genFails++; mismatches.push({ stage: 'генератор→python', err: (e.msg || e.message).slice(0, 60), py }); continue; }

    /* оригинал на каждом из 7 языков */
    const originals = {};
    for (const L of LANGS) {
      try { originals[L] = (L === 'python') ? py : IDE.translators.translate(ast, L); }
      catch (e) { originals[L] = null; matErr[L] = (e.msg || e.message).slice(0, 70); }
    }

    for (const L of LANGS) {
      const dirs = LANGS.filter(X => X !== L);
      if (!originals[L]) {
        for (const X of dirs) {
          total++; dstat(L, X)[1]++;
          if (/^Нельзя перевести/.test(matErr[L] || '')) {   /* честный отказ по каталогу */
            refused++; refusals[L + ': ' + matErr[L]] = (refusals[L + ': ' + matErr[L]] || 0) + 1;
          } else mismatches.push({ dir: L + '→* (материализация)', err: matErr[L] || 'неизвестно', py: py.slice(0, 100) });
        }
        continue;
      }
      let outL;
      try { outL = (await runLang(L, originals[L])).trim(); }
      catch (e) {
        const emsg = (e.msg || e.message).slice(0, 60);
        for (const X of dirs) { total++; dstat(L, X)[1]++; mismatches.push({ dir: L + '→* (исполнение оригинала)', err: emsg, py: py.slice(0, 100) }); }
        continue;
      }
      for (const X of dirs) {
        total++;
        dstat(L, X)[1]++;
        try {
          const tr = IDE.translators.translate(IDE.langs[L].parse(originals[L]), X);
          const outX = (await runLang(X, tr)).trim();
          if (outX === outL) { passed++; dstat(L, X)[0]++; }
          else mismatches.push({ dir: L + '→' + X, outL: outL.slice(0, 50), outX: outX.slice(0, 50), py: py.slice(0, 100) });
        } catch (e) {
          const msg = (e.msg || e.message).slice(0, 70);
          if (/^Нельзя перевести/.test(msg)) {
            /* честный отказ по каталогу ограничений (append→C/Java/Pascal,
               continue→КуМИР, \n-строки→КуМИР/1С, …) — не ошибка перевода */
            refused++;
            refusals[msg] = (refusals[msg] || 0) + 1;
          } else mismatches.push({ dir: L + '→' + X, err: msg, py: py.slice(0, 100) });
        }
      }
    }
  }

  function dstat(L, X) {
    const k = L + '→' + X;
    if (!byDir[k]) byDir[k] = [0, 0];
    return byDir[k];
  }

  /* ── отчёт ── */
  console.log('═ ФАЗЗИНГ ПЕРЕВОДОВ (тур 31): ' + N + ' программ × 7 языков × 6 направлений');
  console.log('  сид ГПСЧ: ' + (parseInt(process.argv[2], 10) || 20260918) + (genFails ? ' | генератор упал: ' + genFails : ''));
  const attemptable = total - refused;   // отказы по каталогу — не ошибки перевода
  const rate = attemptable ? passed / attemptable : 1;
  const dirs = Object.keys(byDir).sort();
  for (const d of dirs) {
    const [p2, t2] = byDir[d];
    if (p2 < t2) console.log('  ✗ ' + d + ': ' + p2 + '/' + t2);
  }
  const rkeys = Object.keys(refusals).sort((a, b) => refusals[b] - refusals[a]);
  if (rkeys.length) {
    console.log('  ── честные отказы по каталогу (' + refused + ', в зачёт не идут) ──');
    rkeys.forEach(m => console.log('   • ' + refusals[m] + '× ' + m.slice(0, 66)));
  }
  console.log('  ИТОГО: совпало ' + passed + ' из переводимых ' + attemptable + ' = ' + (rate * 100).toFixed(2) + '%' +
    (refused ? ' (+ ' + refused + ' честных отказов)' : ''));
  if (mismatches.length) {
    console.log('  ── расхождения (первые 8) ──');
    mismatches.slice(0, 8).forEach(m => {
      console.log('   • ' + (m.dir || m.stage) + (m.err ? ' ERR: ' + m.err : '') +
        (m.outL !== undefined ? ' | ориг: ' + JSON.stringify(m.outL) + ' перев: ' + JSON.stringify(m.outX) : ''));
      if (m.py) console.log('     py: ' + m.py.replace(/\n/g, ' ⏎ ').slice(0, 110));
    });
  }
  ok(rate >= 0.95, 'фаззинг: ≥95% успешных переводов (без учёта честных отказов)',
    (rate * 100).toFixed(2) + '% (' + passed + '/' + attemptable + ')' + (refused ? ', отказов: ' + refused : ''));
  ok(genFails === 0, 'генератор: все программы валидны', 'упало: ' + genFails);
  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails : '\n═ ФАЗЗИНГ ПЕРЕВОДОВ (ТУР 31): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH:', e && (e.msg || e.message)); process.exit(2); });
