/* Аудит строгого режима: необъявленные присваивания (strict-mode hazards).
 * Все модули в сборке строгие → присваивание необъявленной переменной
 * бросает ReferenceError В РЕАЛЬНОМ БРАУЗЕРЕ (jsdom этого не ловил!).
 * Метод: AST (acorn); области = функции; var/let/const/function/class/params
 * объявлены; присваивание/инкремент Identifier-LHS вне области — опасность. */
'use strict';
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const GLOBALS = new Set(('window,document,IDE,location,navigator,setTimeout,setInterval,clearTimeout,clearInterval,' +
  'requestAnimationFrame,FileReader,Blob,Image,URL,atob,btoa,console,JSON,Math,Object,Array,String,Number,Boolean,' +
  'Date,RegExp,Error,TypeError,RangeError,SyntaxError,ReferenceError,EvalError,Promise,parseFloat,parseInt,isNaN,' +
  'encodeURIComponent,decodeURIComponent,alert,localStorage,sessionStorage,history,performance,addEventListener,' +
  'removeEventListener,dispatchEvent,Event,File,FormData,XMLHttpRequest,DOMParser,XMLSerializer,self,top,parent,' +
  'frames,arguments,this,undefined,NaN,Infinity,globalThis,Uint8Array,Uint16Array,Int16Array,DataView,ArrayBuffer,' +
  'TextEncoder,TextDecoder,escape,unescape,eval,Reflect,Proxy,Symbol,Map,Set,WeakMap,WeakSet,Function,' +
  'devicePixelRatio,innerWidth,innerHeight,outerWidth,outerHeight,screen,scrollX,scrollY,open,close,focus,blur,' +
  'print,stop,crypto,fetch,structuredClone,queueMicrotask,reportError,CanvasRenderingContext2D,Path2D,' +
  'WebSocket,Worker,BroadcastChannel,OffscreenCanvas,DOMRect,AudioContext').split(','));

let hazards = 0;

function auditFile(file) {
  const src = fs.readFileSync(path.join(__dirname, 'src', file), 'utf8');
  let ast;
  try { ast = acorn.parse(src, { ecmaVersion: 2022, locations: true, allowReturnOutsideFunction: true }); }
  catch (e) { console.log('⚠ ' + file + ': не распарсился — ' + e.message); return; }

  const scopes = [new Set(GLOBALS)];   // var — функциональная область: блоки НЕ создают скоуп
  const found = [];

  function declare(pat) {
    if (!pat) return;
    switch (pat.type) {
      case 'Identifier': scopes[scopes.length - 1].add(pat.name); break;
      case 'ObjectPattern': pat.properties.forEach(p => declare(p.value || p.argument)); break;
      case 'ArrayPattern': pat.elements.forEach(declare); break;
      case 'AssignmentPattern': declare(pat.left); break;
      case 'RestElement': declare(pat.argument); break;
    }
  }
  const declared = n => scopes.some(s => s.has(n));

  function checkAssignTarget(t, op) {
    if (!t) return;
    if (t.type === 'Identifier') {
      if (!declared(t.name)) found.push(t.loc.start.line + ': ' + t.name + ' ' + op);
    } else if (t.type === 'ArrayPattern') t.elements.forEach(e => checkAssignTarget(e, op));
    else if (t.type === 'ObjectPattern') t.properties.forEach(p => checkAssignTarget(p.value, op));
  }

  /* var-хостинг: собрать var/FunctionDeclaration всей функции (не заходя в вложенные функции) */
  function hoistVars(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(hoistVars); return; }
    if (typeof n.type !== 'string') return;
    if (n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration' || n.type === 'ArrowFunctionExpression') return;
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier') scopes[scopes.length - 1].add(n.id.name);
    if (n.type === 'FunctionDeclaration' && n.id) scopes[scopes.length - 1].add(n.id.name);
    Object.keys(n).forEach(k => {
      if (k === 'type' || k === 'loc' || k === 'range' || k === 'start' || k === 'end') return;
      hoistVars(n[k]);
    });
  }

  function walk(n) {
    if (!n || typeof n.type !== 'string') return;
    let pushed = false;
    switch (n.type) {
      case 'VariableDeclarator': declare(n.id); break;
      case 'ClassDeclaration': case 'ClassExpression': if (n.id) declare(n.id); break;
      case 'FunctionDeclaration': if (n.id) declare(n.id); /* ↓ как FunctionExpression */ // eslint-disable-line no-fallthrough
      case 'FunctionExpression': case 'ArrowFunctionExpression':
        scopes.push(new Set());
        pushed = true;
        n.params.forEach(declare);
        hoistVars(n.body || n.body);   // var/function поднимаются на уровень функции
        break;
      case 'CatchClause':
        scopes.push(new Set());
        pushed = true;
        declare(n.param);
        break;
      case 'AssignmentExpression': checkAssignTarget(n.left, n.operator); break;
      case 'UpdateExpression': checkAssignTarget(n.argument, n.operator); break;
      case 'ForInStatement': case 'ForOfStatement': checkAssignTarget(n.left.type === 'VariableDeclaration' ? null : n.left, 'for-in/of'); break;
    }
    Object.keys(n).forEach(k => {
      if (k === 'type' || k === 'loc' || k === 'range' || k === 'start' || k === 'end' || k === 'source') return;
      const c = n[k];
      if (Array.isArray(c)) c.forEach(walk);
      else if (c && typeof c.type === 'string') walk(c);
    });
    if (pushed) scopes.pop();
  }
  walk(ast);
  if (found.length) {
    hazards += found.length;
    console.log('⚠ ' + file + ':');
    found.forEach(f => console.log('   строка ' + f));
  }
}

fs.readdirSync(path.join(__dirname, 'src')).filter(f => f.endsWith('.js')).sort().forEach(auditFile);
console.log(hazards === 0 ? '✓ необъявленных присваиваний нет' : '═══ ИТОГО опасных присваиваний: ' + hazards + ' ═══');
process.exit(hazards === 0 ? 0 : 1);
