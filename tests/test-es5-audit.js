/* Аудит легаси-совместимости:
 * 1) каждый src/*.js и собранный index.html должны парситься как ECMAScript 5
 *    (acorn ecmaVersion:5 — ловит стрелки, let/const, spread, class, async...);
 * 2) скан использования ES6+/API, которых нет в старых браузерах (Proxy, Symbol,
 *    Map/Set, includes, assign, repeat, fill, trunc...) — вне строк и полифилов.
 * Запуск: node tests/test-es5-audit.js */
'use strict';
const fs = require('fs'), path = require('path');
const acorn = require('acorn');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');

// ── 1. Синтаксис ES5 ──
function checkEs5(name, code) {
  const bad = [];
  // вырезаем строки-литералы не будем: acorn сам отличит код в строках
  try {
    acorn.parse(code, { ecmaVersion: 5, allowReturnOutsideFunction: true });
  } catch (e) {
    const line = (e.loc && e.loc.line) || 0;
    const ctx = code.split('\n')[line - 1] || '';
    bad.push(`строка ${line}: ${e.message.replace(/\s*\((\d+:\d+)\)$/, '')} | ${ctx.trim().slice(0, 90)}`);
  }
  return bad;
}

// ── 2. Неполифилируемые ES6+ API (строки исключаем грубо — вырезаем литералы).
// Полифилируемые (assign/fill/find/includes/repeat/startsWith/trunc/…) добавлены
// в 00-boot.js и здесь НЕ считаются проблемой. Синтаксис (стрелки/let/spread/…)
// авторитетно ловит acorn ecmaVersion:5 выше.
const API = [
  /\bnew Map\(/, /\bnew Set\(/, /\bnew WeakMap\(/, /\bfetch\(/, /\bURLSearchParams\b/,
  /\bSymbol\.(?!asyncIterator)/, /\bArray\.from\(/, /\.padStart\(/, /\.entries\(\)/,
  /\bstructuredClone\b/, /\bqueueMicrotask\b/, /\bglobalThis\s*\./
];
// исключения по файлам: Proxy/Symbol.asyncIterator — осознанный ES6-фичеконтроль
// в 05-runtime с фолбэком для IE11; async/await — в генерируемом КОДЕ (строки) 06-codegen
const API_WHY_OK = {
  '05-runtime.js': [/\bProxy\b/],
  '06-codegen.js': [/\basync\s+function\b/, /await\s/]
};

function stripStrings(s) {
  // грубо: убираем содержимое '…' и "…" (экранирование учтено), оставляя код
  let out = '', i = 0, n = s.length;
  while (i < n) {
    const c = s[i];
    if (c === "'" || c === '"') {
      const q = c; i++;
      while (i < n) {
        if (s[i] === '\\') { i += 2; continue; }
        if (s[i] === q) { i++; break; }
        i++;
      }
      out += '""';
      continue;
    }
    if (c === '/' && s[i + 1] === '/') { while (i < n && s[i] !== '\n') i++; continue; }
    out += c; i++;
  }
  return out;
}

let fails = 0, files = 0;
const report = [];

for (const f of fs.readdirSync(SRC).filter(x => /^\d\d-.*\.js$/.test(x)).sort()) {
  files++;
  const code = fs.readFileSync(path.join(SRC, f), 'utf8');
  const es5 = checkEs5(f, code);
  if (es5.length) { fails++; report.push(`✗ ${f} — НЕ ES5:\n    ` + es5.join('\n    ')); }
  // API-скан (кроме 00-boot.js — там полифилы)
  if (f !== '00-boot.js') {
    const bare = stripStrings(code);
    const allowed = API_WHY_OK[f] || [];
    const hits = [];
    for (const re of API) {
      const m = bare.match(re);
      if (m && !allowed.some(a => a.test(m[0]))) hits.push(m[0].trim());
    }
    const uniq = hits.filter((x, i) => hits.indexOf(x) === i);
    if (uniq.length) { fails++; report.push(`✗ ${f} — ES6+ API без полифила: ${uniq.join(', ')}`); }
  }
}

// Собранный index.html: вырезаем <script> содержимое и проверяем
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const m = /<script>\n([\s\S]*)\n<\/script>/.exec(html);
if (m) {
  const combined = m[1];   // Blockly (ES2017+) удалён из сборки в туре 23 — весь скрипт ES5
  const es5 = checkEs5('index.html<script>', combined);
  if (es5.length) { fails++; report.push(`✗ index.html — НЕ ES5:\n    ` + es5.slice(0, 5).join('\n    ')); }
} else { fails++; report.push('✗ index.html — не найден <script> блок'); }

console.log(report.join('\n') || '— замечаний нет —');
console.log(`\nФайлов: ${files}, проблем: ${fails}`);
process.exit(fails ? 1 : 0);
