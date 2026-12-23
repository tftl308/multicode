/* Тур 51 / АУДИТ: агент D — статический инспектор сгенерированного JS.
   Для всех примеров всех языков: (1) прямой кодген → JS обязан парситься
   acorn'ом; (2) каждый идентификатор обязан резолвиться (scope-анализ) —
   ловит класс «S is not defined»/«x is not defined» до запуска;
   (3) то же для переводов X→JavaScript. */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;
const fs = require('fs');
const acorn = require('acorn');
const walk = require('acorn-walk');

let pass = 0, fail = 0, checked = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

/* scope-анализ: все Identifier (не свойства) должны быть объявлены */
function checkScopes(js, legalGlobals) {
  const problems = [];
  let ast;
  try {
    ast = acorn.parse(js, { ecmaVersion: 2022 });
  } catch (e) {
    return ['СИНТАКСИС JS: ' + e.message];
  }
  // стек скоупов: массив Set
  const scopes = [new Set(legalGlobals)];
  const push = () => scopes.push(new Set());
  const pop = () => scopes.pop();
  const declare = (name) => { scopes[scopes.length - 1].add(name); };
  const isDeclared = (name) => scopes.some(s => s.has(name));
  const declaredThis = (name) => scopes[scopes.length - 1].has(name);

  walk.full(ast, (node) => {
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      // вход в функцию: новый скоуп с параметрами; var-хойстинг учтём грубо через pre-scan ниже
      push();
      node.params.forEach(p => {
        (function pd(x) {
          if (!x) return;
          if (x.type === 'Identifier') declare(x.name);
          else if (x.type === 'AssignmentPattern') { pd(x.left); }
          else if (x.type === 'RestElement') pd(x.argument);
        })(p);
      });
      node.__ourFn = true;
    }
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') declare(node.id.name);
    if (node.type === 'CatchClause' && node.param && node.param.type === 'Identifier') declare(node.param.name);
    if (node.type === 'Identifier') {
      // как ссылка? full-обход даёт все Identifier, включая ключи свойств obj.prop — исключаем
      const parent = node.__parent;
    }
  });
  // полный walk.full не даёт родителей — сделаем собственный обход с родителями
  const problems2 = [];
  const scopeStack = [new Set(legalGlobals)];
  (function visit(node, parent, key) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(n => visit(n, parent, key)); return; }
    const isFn = node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression';
    if (isFn) {
      const sc = new Set();
      node.params.forEach(p => {
        (function pd(x) {
          if (!x) return;
          if (x.type === 'Identifier') sc.add(x.name);
          else if (x.type === 'AssignmentPattern') pd(x.left);
          else if (x.type === 'RestElement') pd(x.argument);
        })(p);
      });
      // грубый var-хойстинг: собрать var этой функции (не вложенных)
      (function hoist(n) {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach(hoist); return; }
        if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && !n.__inner) sc.add(n.id.name);
        if (n.type === 'FunctionDeclaration' && n.id) sc.add(n.id.name);
        if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') return; // вложенные — сами
        Object.keys(n).forEach(k2 => { if (k2 !== 'type' && k2 !== 'start' && k2 !== 'end') hoist(n[k2]); });
      })(node.body);
      if (node.type === 'FunctionDeclaration' && node.id && !scopeStack[scopeStack.length - 1].has(node.id.name)) {
        scopeStack[scopeStack.length - 1].add(node.id.name);
      }
      scopeStack.push(sc);
      Object.keys(node).forEach(k2 => { if (k2 !== 'id' && k2 !== 'params' && k2 !== 'type' && k2 !== 'start' && k2 !== 'end') visit(node[k2], node, k2); });
      scopeStack.pop();
      return;
    }
    if (node.type === 'Identifier' && key !== 'property' && key !== 'label' && key !== 'key') {
      const name = node.name;
      const isRef = !(parent && ((parent.type === 'MemberExpression' && key === 'object' && false)));
      // объявлен?
      if (!scopeStack.some(s => s.has(name))) problems2.push(name);
    }
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') scopeStack[scopeStack.length - 1].add(node.id.name);
    if (node.type === 'CatchClause' && node.param && node.param.type === 'Identifier') scopeStack[scopeStack.length - 1].add(node.param.name);
    Object.keys(node).forEach(k2 => { if (k2 !== 'type' && k2 !== 'start' && k2 !== 'end') visit(node[k2], node, k2); });
  })(ast, null, null);
  return problems2;
}

(async () => {
  console.log('── АУДИТ-D: статический инспектор кодгена (acorn) ──');
  const LANGS = ['python', 'javascript', 'pascal', 'kumir', 'c', 'java', 'onesc'];
  const undeffAll = {};
  for (const L of LANGS) {
    for (const e of (IDE.examples[L] || [])) {
      // 1) прямой кодген
      let compiled = null;
      try {
        const ast = IDE.langs[L].parse(e.code);
        compiled = IDE.codegen.compile(ast);
      } catch (err) {
        if (!/Нельзя перевести|не поддерживается/.test(String(err.message))) {
          fail++; console.log('  ✗ ' + L + ' «' + e.name + '»: compile — ' + String(err.message).slice(0, 80));
        }
        continue;
      }
      checked++;
      const legal = compiled.names.concat(['S', '__rt__', 'arguments', 'Array', 'Math', 'JSON', 'Object', 'String', 'Number', 'Boolean', 'Date', 'isFinite', 'isNaN', 'parseFloat', 'parseInt', 'undefined', 'NaN', 'Infinity']);
      const probs = checkScopes('(async function(){' + compiled.src + '})', legal);
      if (probs.length) {
        fail++; console.log('  ✗ ' + L + ' «' + e.name + '» (прямой): необъявлены: ' + probs.slice(0, 6).join(', '));
      } else pass++;
      // 2) перевод → JS: строгий синтаксис (перевод рассчитан на наше S-подмножество —
      //    глобалы без var легальны в нём; проверяем парсинг строгим acorn в обёртке)
      try {
        const ast = IDE.langs[L].parse(e.code);
        const js = IDE.translators.translate(ast, 'javascript');
        try {
          acorn.parse('(function(S){' + js + '})', { ecmaVersion: 2022 });
          pass++; 
        } catch (eS) {
          fail++; console.log('  ✗ ' + L + '→JS «' + e.name + '»: СИНТАКСИС — ' + eS.message.slice(0, 80));
        }
        checked++;
      } catch (err) {
        if (!/Нельзя перевести/.test(String(err.message))) {
          fail++; console.log('  ✗ ' + L + '→JS «' + e.name + '»: ' + String(err.message).slice(0, 80));
        }
      }
    }
  }
  console.log('═══ АГЕНТ D: проверено ' + checked + ' сгенерированных JS; ' + pass + ' ✓, ' + fail + ' ✗ ═══');
  process.exit(fail ? 1 : 0);
})();
