/* =====================================================================
   AGENT 3: Java — парсер → общее AST (учебное подмножество).
   public class Name { static поля/методы; main } — обёртка игнорируется.
   System.out.println/print/printf, Scanner (nextInt/nextDouble/nextLine),
   Math.*, int/double/boolean/String/char, int[] a = new int[N], a.length,
   строковые методы length/charAt/substring/equals, конкатенация +.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var T = IDE.tk, err = T.err;

  var KEYWORDS = ['abstract', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class',
    'const', 'continue', 'default', 'do', 'double', 'else', 'extends', 'final', 'finally',
    'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface',
    'long', 'main', 'native', 'new', 'null', 'package', 'private', 'protected', 'public',
    'del', 'return', 'short', 'static', 'super', 'switch', 'synchronized', 'this', 'throw',
    'throws', 'transient', 'try', 'void', 'volatile', 'while', 'true', 'false', 'String',
    'System', 'out', 'in', 'Math', 'Integer', 'Double', 'Scanner', 'println'];
  var KEYWORD_SET = {};
  KEYWORDS.forEach(function (k) { KEYWORD_SET[k] = 1; });

  var TYPES = { int: 1, long: 1, short: 1, float: 1, double: 1, boolean: 1, char: 1, String: 1, byte: 1, var: 1, Scanner: 1, Random: 1 };

  function JParser(src) {

    /* тур 33: и star-import (import processing.serial.*;) — оригинальные скетчи Processing */
    this.tk = new T.Tokenizer(src.replace(/import\s+[\w.]+(?:\.\*)?;/g, '').replace(/package\s+[\w.]+;/g, ''), {
      lineComments: ['//'],
      blockComments: [['/*', '*/']],
      strings: { '"': 'c', "'": 'c' },
      ops: ['->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '*', '/', '%', '+', '-', '<', '>', '=', '!', '&', '|', '^', '~', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}']
    });
    this.stringVars = {};
      /* тур 27: пред-скан имён пользовательских классов («class X») —
         для локальных объявлений вида «Ball b = new Ball(10);» внутри методов */
      this.classNames = {};
      this.classParents = {};   /* тур 43: «class X extends Y» — для наследуемых имён методов */
      for (var ci = 0; ci < this.tk.tokens.length - 1; ci++) {
        var ct = this.tk.tokens[ci];
        if (ct.type === 'name' && ct.v === 'class' && this.tk.tokens[ci + 1].type === 'name')
          this.classNames[this.tk.tokens[ci + 1].v] = 1;
        if (ct.type === 'name' && ct.v === 'extends' && this.tk.tokens[ci + 1] && this.tk.tokens[ci + 1].type === 'name') {
          var ci2 = ci - 1;
          while (ci2 >= 0 && !(this.tk.tokens[ci2].type === 'name' && this.tk.tokens[ci2].v === 'class')) ci2--;
          if (ci2 >= 0 && this.tk.tokens[ci2 + 1].type === 'name')
            this.classParents[this.tk.tokens[ci2 + 1].v] = this.tk.tokens[ci + 1].v;
        }
      }

    this.exprCfg = {
      unary: { '-': 1, '+': 1, '!': 1, '~': 1 },
      ternary: true, allowNew: true,
      exprPost: T.exprHooks.ternary, unaryHook: T.exprHooks.prefixIncDec,
      /* тур 29: касты C/Java «(int)x», «(double)выражение» — раньше работали только
         с дополнительными скобками «(int)(x)» (это парсилось как вызов int(…)).
         Канонический вид школьника: (int)Math.pow(2, 10), (double)a / b */
      primaryHook: function () {
        var tk = this.tk;
        if (tk.atOp('(') && tk.peek(1) && tk.peek(1).type === 'name' &&
            /^(int|long|short|byte|float|double)$/.test(tk.peek(1).v) &&
            tk.peek(2) && tk.peek(2).type === 'op' && tk.peek(2).v === ')') {
          var tn = tk.peek(1).v;
          tk.next(); tk.next(); tk.next();
          var operand = this.parseExpr(11);
          return { k: 'call', name: (tn === 'int' || tn === 'long' || tn === 'short' || tn === 'byte') ? 'int' : 'num', args: [operand], __cast: 1 };
        }
        return undefined;
      },   // тур 22: хуки вместо глобального патча C
      consts: { 'true': { k: 'bool', v: true }, 'false': { k: 'bool', v: false }, 'null': { k: 'null' } },
      ops: {
        '||': [1, '||'], '&&': [2, '&&'], '|': [3, '|'], '^': [4, '^'], '&': [5, '&'],
        '==': [6, '=='], '!=': [6, '!='],
        '<': [7, '<'], '>': [7, '>'], '<=': [7, '<='], '>=': [7, '>='],
        '<<': [8, '<<'], '>>': [8, '>>'],
        '+': [9, '+'], '-': [9, '-'],
        '*': [10, '*'], '/': [10, '/'], '%': [10, '%']
      }
    };
    this.ep = new T.ExprParser(this.tk, this.exprCfg);
    this.ep.unaryPrec = 11;
  }
  JParser.prototype = {
    parseProgram: function () {
      var tk = this.tk, globals = [], funcs = [], mainBody = null;
      this.skip();
      // модификаторы класса
      var modCount = 0;
      while (tk.atName('public') || tk.atName('final') || tk.atName('abstract')) { tk.next(); modCount++; }
      var inClass = false;
      if (tk.atName('class') && modCount === 0 && !this.lookaheadHasMain()) {
        /* тур 54: ВСЕ голые «class … { … }» без main — пользовательские классы.
           Раньше пользовательским был только ПЕРВЫЙ: второй класс пожирался
           обёрткой Processing (методы утекали на верхний уровень как функции,
           self становился S["self"]) — множественные классы и наследование
           молча ломались */
        while (tk.atName('class')) {
          var uc = this.parseUserClass();
          if (uc.cls || uc.func) funcs.push(uc.stmt);
          this.skip();
        }
        inClass = false;
      }
      if (tk.atName('class')) {
        inClass = true;
        tk.next();
        if (tk.atName()) tk.next(); // имя класса
        if (tk.atName('extends')) { tk.next(); tk.next(); }
        if (tk.atName('implements')) { tk.next(); tk.next(); }
        this.skip();
        this.ep.expectOp('{');
        this.skip();
      }
      // Чистый скетч (как в Processing): без класса — поля, методы и операторы
      var topStmts = [];
      var STMT_KW = { 'if': 1, 'while': 1, 'for': 1, 'do': 1, 'return': 1, 'break': 1, 'continue': 1,
        'print': 1, 'println': 1, 'del': 1 };   /* тур 58: del a[i] — оператор (не поле типа del) */
      while ((inClass ? !tk.atOp('}') : !tk.at('eof')) && !tk.at('eof')) {
        var tSt = tk.peek();
        var isTypeTok = /^(int|float|double|boolean|char|void|long|short|byte|String|class|new|final|public|private|protected|static)$/.test(tSt.v);
        if (tSt.type === 'name' && !isTypeTok && (STMT_KW[tSt.v] ||
            (tk.tokens[1] && tk.tokens[1].v === '(') ||
            (tk.tokens[1] && tk.tokens[1].v === '[' && !(tk.tokens[2] && tk.tokens[2].v === ']')) ||   /* тур 37: a[0]=1; (но Тип[] x; — объявление, тур 44) */
            (tk.tokens[1] && tk.tokens[1].v === '=') ||   /* тур 37: i = 1; на верхнем уровне (скетч) */
            (tk.tokens[1] && tk.tokens[1].v === '.' && tSt.v !== 'new') ||
            tSt.v === 'System' || tSt.v === 'Math')) {
          /* тур 29: System.out.println(...) и Math.* на верхнем уровне ООП-режима —
             это операторы-выражения (раньше падали в parseMember «Ожидалось имя») */
          topStmts = topStmts.concat(this.parseStmt());
          this.skip();
          continue;
        }
        var unit = this.parseMember();
        if (unit.main) mainBody = unit.stmts;
        else if (unit.func) funcs.push(unit.stmt);
        else if (unit.cls) funcs.push(unit.stmt);   // вложенный static class — тоже в funcs (не в globals: там undefined)
        else if (unit.top) topStmts = topStmts.concat(unit.stmts);   /* тур 37: var — ПО МЕСТУ (порядок исходника) */
        else globals = globals.concat(unit.stmts);
        this.skip();
      }
      if (mainBody === null && funcs.length === 0 && globals.length === 0 && topStmts.length === 0) {
        var t = tk.peek();
        err(t.line, t.col, 'Не найден метод main', 'Пример: public static void main(String[] args) { ... }');
      }
      var classes = funcs.filter(function (f) { return f.k === 'class'; });
      var plainFuncs = funcs.filter(function (f) { return f.k !== 'class'; });
      var _this = this;
      /* тур 43 (пример penrose): поля РОДИТЕЛЯ в методах потомка — тоже
         this.поле. При разборе метода потомка поля родителя ещё не известны
         (класс-родитель может идти позже в исходнике), поэтому переписываем
         поля ПОВОРОТНО после разбора всех классов: полный набор = свои +
         унаследованные по цепочке extends. Повтор безопасен: уже переписанные
         self.поля не меняются, локальные имена (params/var) не затрагиваются. */
      var clsByName = {};
      classes.forEach(function (c) { clsByName[c.name] = c; });
      classes.forEach(function (c) {
        var full = {};
        (function collectFields(c2, guard) {
          if (!c2 || guard > 16) return;
          collectFields(clsByName[c2.extends], guard + 1);
          var f = c2.fields || {};
          for (var k3 in f) full[k3] = 1;
        })(c, 0);
        (c.methods || []).forEach(function (m) {
          m.body = _this.rewriteFields(m.body, full, m.params);
        });
      });
      /* тур 43 (пример scrollbar): вызов метода своего класса БЕЗ «this.» —
         java-семантика this.метод(). Раньше оставался свободным вызовом →
         «Функция «overEvent» не определена». Учитываются и унаследованные
         методы (extends): имя родителя известно из прескана classParents. */
      classes.forEach(function (c) {
        var names = {};
        (function addAll(clsName, guard) {
          if (!clsName || guard > 16) return;
          for (var q = 0; q < classes.length; q++) {
            if (classes[q].name === clsName) {
              (classes[q].methods || []).forEach(function (m) { names[m.name] = 1; });
              break;
            }
          }
          addAll(_this.classParents[clsName], guard + 1);   // унаследованные
        })(c.name, 0);
        (c.methods || []).forEach(function (m) {
          (function rwB(b) {
            (b || []).forEach(function (st) {
              if (!st || typeof st !== 'object') return;
              ['body', 'then', 'else'].forEach(function (kk) { if (Array.isArray(st[kk])) rwB(st[kk]); });
              if (st.elifs) st.elifs.forEach(function (e2) { rwB(e2.body); });
              if (st.k === 'seq') { rwB(st.list); return; }
              function rwE(x) {
                if (!x || typeof x !== 'object') return;
                if (x.k === 'call' && names[x.name])
                  x.k = 'method', x.obj = { k: 'var', name: 'self' };
                ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i', 'value', 'cond'].forEach(function (kk) { if (x[kk]) rwE(x[kk]); });
                if (x.items) x.items.forEach(rwE);
                if (x.args) x.args.forEach(rwE);
              }
              ['cond', 'value', 'e', 'init', 'update'].forEach(function (kk) { if (st[kk]) rwE(st[kk]); });
              if (st.args) st.args.forEach(rwE);
            });
          })(m.body);
        });
      });
      return { body: classes.concat(globals, plainFuncs, topStmts, mainBody || []) };
    },
    skip: function () { while (this.tk.atOp(';') || this.tk.at('nl')) this.tk.next(); },
    /** собрать this.имя из тела метода (встречаются до объявления полей) */
    collectThisFields: function (stmts, into) {
      (function walkS(ss) {
        (ss || []).forEach(function (st) {
          if (!st) return;
          ['body', 'then', 'else'].forEach(function (b) { if (Array.isArray(st[b])) walkS(st[b]); });
          if (st.elifs) st.elifs.forEach(function (e2) { walkS(e2.body); });
          ['cond', 'value', 'e', 'init', 'update'].forEach(function (kk) { if (st[kk]) walkE(st[kk]); });
          if (st.args) st.args.forEach(walkE);
        });
      })(stmts);
      function walkE(x) {
        if (!x || typeof x !== 'object') return;
        if (x.k === 'mget' && x.obj && x.obj.k === 'var' && x.obj.name === 'this') into[x.name] = 1;
        ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i'].forEach(function (kk) { if (x[kk]) walkE(x[kk]); });
        if (x.items) x.items.forEach(walkE);
        if (x.args) x.args.forEach(walkE);
      }
    },
    /** java-семантика: поле без «this.» внутри метода → self.поле,
        если имя не является параметром/локальной метода */
    rewriteFields: function (stmts, fieldNames, extraLocals) {
      /* тур 44 (пример Esfera): локальная переменная затеняет поле С ТОЧКИ
         объявления (java-семантика), а не во всём методе. Раньше `float z`
         в середине метода делала `z` локальной и в строках ВЫШЕ объявления —
         там `sin(z)` обязан читать ПОЛЕ. Блоки { } / тела if/for — со своим
         скоупом: после блока затенение снимается. */
      var locals = {};
      (extraLocals || []).forEach(function (n) { locals[n] = 1; });
      var selfVar = { k: 'var', name: 'self' };
      function rwExpr(x) {
        if (!x || typeof x !== 'object') return x;
        if (x.k === 'var' && fieldNames[x.name] && !locals[x.name])
          return { k: 'mget', obj: selfVar, name: x.name };
        ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i'].forEach(function (kk) { if (x[kk]) x[kk] = rwExpr(x[kk]); });
        if (x.items) x.items = x.items.map(rwExpr);
        if (x.args) x.args = x.args.map(rwExpr);
        return x;
      }
      /* тело блока: свой скоуп — затенения внутри не живут дольше блока */
      function rwBody(list) {
        var saved = {};
        for (var k in locals) saved[k] = 1;
        var out = (list || []).map(rwStmt);
        locals = saved;
        return out;
      }
      function rwStmt(st) {
        if (!st) return st;
        switch (st.k) {
          case 'assign':
            st.value = rwExpr(st.value);
            if (st.index) st.index = rwExpr(st.index);
            // присваивание полю без this. и без индекса
            if (!st.index && fieldNames[st.name] && !locals[st.name]) {
              return { k: 'propassign', obj: selfVar, prop: st.name, op: st.op, value: st.value, line: st.line };
            }
            return st;
          case 'propassign': st.value = rwExpr(st.value); st.obj = rwExpr(st.obj); return st;
          case 'super': st.args = (st.args || []).map(rwExpr); return st;   /* тур 64 */
          /* объявление локальной: инициализатор — ДО затенения, имя — от сюда и ниже */
          case 'var': if (st.value) st.value = rwExpr(st.value); locals[st.name] = 1; return st;
          case 'expr': st.e = rwExpr(st.e); return st;
          case 'if': st.cond = rwExpr(st.cond); st.then = rwBody(st.then);
            (st.elifs || []).forEach(function (e2) { e2.cond = rwExpr(e2.cond); e2.body = rwBody(e2.body); });
            if (st.else) st.else = rwBody(st.else); return st;
          case 'while': st.cond = rwExpr(st.cond); st.body = rwBody(st.body); return st;
          case 'dowhile': st.cond = rwExpr(st.cond); st.body = rwBody(st.body); return st;
          case 'for': {
            var savedF = {};
            for (var kF in locals) savedF[kF] = 1;
            st.cond = rwExpr(st.cond); st.init = rwStmt(st.init); st.update = rwStmt(st.update);
            st.body = rwBody(st.body);
            locals = savedF;   // переменная цикла не видна после for
            return st;
          }
          case 'forrange': {
            var savedR = {};
            for (var kR in locals) savedR[kR] = 1;
            st.from = rwExpr(st.from); st.to = rwExpr(st.to); if (st.step) st.step = rwExpr(st.step);
            locals[st.name] = 1;
            st.body = rwBody(st.body);
            locals = savedR;
            return st;
          }
          case 'return': if (st.value) st.value = rwExpr(st.value); return st;
          case 'print': case 'printf': st.args = st.args.map(rwExpr); return st;
          case 'seq': st.list = rwBody(st.list); return st;
        }
        ['body', 'then', 'else'].forEach(function (b) { if (Array.isArray(st[b])) st[b] = rwBody(st[b]); });
        return st;
      }
      return (stmts || []).map(rwStmt);
    },
    /** есть ли у класса (начинающегося с текущего токена) метод main — значит это обёртка скетча */
    lookaheadHasMain: function () {
      var toks = this.tk.tokens, depth = 0, started = false;
      for (var i = 0; i < toks.length; i++) {
        var t = toks[i];
        if (t.type === 'eof') break;
        if (t.type === 'op' && t.v === '{') { depth++; started = true; }
        else if (t.type === 'op' && t.v === '}') { depth--; if (started && depth === 0) break; }
        else if (started && depth >= 1 && t.type === 'name' && t.v === 'main') {
          var nt = toks[i + 1];
          if (nt && nt.type === 'op' && nt.v === '(') return true;
        }
      }
      return false;
    },
    /** пользовательский класс: class Ball { поля; Конструктор(…){…}; методы } →
        python-подобный class-узел (self добавляется первым параметром методов) */
    parseUserClass: function () {
      var tk = this.tk, ep = this.ep;
      tk.next(); // class
      var nameT = tk.expect('name', undefined, 'имя класса');
      var parentName = null;   /* тур 43: наследование — раньше игнорировалось */
      if (tk.atName('extends')) { tk.next(); parentName = tk.expect('name', undefined, 'имя родителя').v; }
      if (tk.atName('implements')) { tk.next(); while (tk.atName() || tk.atOp(',')) tk.next(); }
      this.skip();
      ep.expectOp('{');
      this.skip();
      var methods = [], fieldInits = [];
      var selfVar = { k: 'var', name: 'self' };
      var fieldNames = {};   // имена полей — для неявного this.
      var clsAttrs = [];   /* тур 52: static-поля — читаются через ИмяКласса.поле */
      while (!tk.atOp('}') && !tk.at('eof')) {
        var wasStatic = false;
        while (tk.atName('public') || tk.atName('private') || tk.atName('protected') ||
               tk.atName('static') || tk.atName('final') || tk.atName('synchronized')) {
          if (tk.atName('static')) wasStatic = true;
          tk.next();
        }
        if (tk.atOp('}')) break;
        // конструктор: ИмяКласса(параметры) {…}
        if (tk.atName() && tk.peek().v === nameT.v && tk.peek(1) && tk.peek(1).type === 'op' && tk.peek(1).v === '(') {
          tk.next();
          var cparams = this.parseParams();
          this.skip();
          var cbody = tk.atOp(';') ? [] : this.parseBraced();
          /* тур 54: явный super() в конструкторе — родительский конструктор
             вызывается неявно (тур 43, без аргументов); вызов вычищаем из тела.
             Раньше «super();» падал «Функция «super» не определена» */
          /* тур 64: super(БЕЗ аргументов) — вычищаем (неявный вызов родителя и так
             есть, тур 43); super(С аргументами) — сохраняем МАРКЕРОМ {k:'super'}:
             кодоген звонит __init__ предка с аргументами через класс-приёмник
             (тур 63). Раньше «super(x, y)» отказывал «не поддерживается» —
             наследование с параметризованными конструкторами было невозможно */
          cbody = cbody.map(function (st2) {
            if (st2 && st2.k === 'expr' && st2.e && st2.e.k === 'call' && st2.e.name === 'super') {
              if ((st2.e.args || []).length)
                return { k: 'super', args: st2.e.args, cls: parentName, line: st2.line };   /* тур 64: cls — для перевода в python */
              return null;
            }
            return st2;
          }).filter(function (st2) { return st2; });
          // поля, упомянутые как this.x в конструкторе, тоже считаем полями
          this.collectThisFields(cbody, fieldNames);
          methods.push({ name: '__init__', params: ['self'].concat(cparams),
            body: fieldInits.concat(this.rewriteFields(cbody, fieldNames, cparams)), line: nameT.line });
          fieldInits = [];
          this.skip();
          continue;
        }
        var t0 = tk.peek();
        if (!tk.atName()) err(t0.line, t0.col, 'Ожидалось поле или метод класса');
        this.parseType();
        var fT = tk.expect('name', undefined, 'имя поля или метода');
        if (tk.atOp('(')) {
          var mparams = this.parseParams();
          this.skip();
          var mbody = tk.atOp(';') ? [] : this.parseBraced();
          this.collectThisFields(mbody, fieldNames);
          methods.push({ name: fT.v, params: ['self'].concat(mparams), body: this.rewriteFields(mbody, fieldNames, mparams), line: fT.line });
        } else {
          // поле: тип имя [= выражение] [, имя2 = …]*;
          while (true) {
            var fin = null;
            if (tk.atOp('=')) {
              tk.next();
              fin = this.m(ep.parseExpr(1));
            }
            fieldNames[fT.v] = 1;
            /* тур 52: форма как у python-attrs ({k:'assign', …}) — GenPython
               эмитит их переменными класса, кодген кладёт на конструктор */
            if (wasStatic) clsAttrs.push({ k: 'assign', name: fT.v, op: '=', value: fin || { k: 'num', v: 0 }, line: fT.line });
            fieldInits.push({ k: 'propassign', obj: selfVar, prop: fT.v, op: '=',
              value: fin || { k: 'num', v: 0 }, line: fT.line });
            if (tk.atOp(',')) { tk.next(); this.skip(); fT = tk.expect('name', undefined, 'имя поля'); continue; }
            break;
          }
          if (tk.atOp(';')) tk.next();
        }
        this.skip();
      }
      ep.expectOp('}');
      // имена объявленных полей — тоже в fieldNames (для методов после последнего объявления)
      fieldInits.forEach(function (fi) { fieldNames[fi.prop] = 1; });
      /* тур 43: поля, объявленные ПОСЛЕ явного конструктора, — в НАЧАЛО его тела
         (раньше создавался ВТОРОЙ __init__, перезаписывавший явный в rt.classes) */
      if (fieldInits.length) {
        var ctor0 = null;
        for (var mi = 0; mi < methods.length; mi++) if (methods[mi].name === '__init__') { ctor0 = methods[mi]; break; }
        if (ctor0) ctor0.body = fieldInits.concat(ctor0.body);
        else methods.push({ name: '__init__', params: ['self'], body: fieldInits, line: nameT.line });
      }
      return { cls: true, stmt: { k: 'class', name: nameT.v, extends: parentName, methods: methods, attrs: clsAttrs, fields: (function () { var f2 = {}; for (var k2 in fieldNames) f2[k2] = 1; return f2; })(), line: nameT.line } };
    },
    /** член класса: static тип имя(...) {…} | static тип имя = …; */
    parseMember: function () {
      var tk = this.tk;
      while (tk.atName('public') || tk.atName('private') || tk.atName('protected') ||
             tk.atName('static') || tk.atName('final') || tk.atName('synchronized')) tk.next();
      if (tk.atName('interface') || tk.atName('enum'))
        err(tk.peek().line, 0, 'Вложенные ' + tk.peek().v + ' не поддерживаются', '');
      if (tk.atName('class')) return this.parseUserClass();  // {cls:true}
      var t0 = tk.peek();
      if (!tk.atName()) err(t0.line, t0.col, 'Ожидалось объявление поля или метода');
      var type = this.parseType();
      /* тур 37: префиксный массив int[] a = new int[N]; на верхнем уровне
         (Processing-стиль перевода из Python) */
      var preArr = false;
      if (tk.atOp('[')) { tk.next(); this.ep.expectOp(']'); preArr = true; }
      var nameT = tk.expect('name', undefined, 'имя');
      if (preArr) {
        var outA = [];
        this.parseVarRestArr(nameT.v, outA, nameT);
        this.skip();
        return { top: true, stmts: outA };
      }
      if (tk.atOp('(')) {
        var params = this.parseParams();
        this.skip();
        var body = tk.atOp(';') ? [] : this.parseBraced();
        if (nameT.v === 'main') return { main: true, stmts: body };
        return { func: true, stmt: { k: 'func', name: nameT.v, params: params, body: body, line: nameT.line } };
      }
      if (tk.atOp('[')) { // int a[] = new int[N]; — постфиксная форма (имя уже прочитано)
        tk.next();
        if (!tk.atOp(']')) this.ep.parseExpr(1);   /* int a[3]; — размер пропускаем */
        this.ep.expectOp(']');
        var out1 = [];
        this.parseVarRestArr(nameT.v, out1, nameT);
        this.skip();
        return { top: true, stmts: out1 };
      }
      var out = [];
      this.parseVarRest(type, nameT.v, out, nameT);
      this.skip();
      return { top: true, stmts: out };
    },
    parseType: function () {
      var tk = this.tk;
      var t = tk.next().v;
      if (tk.atOp('[') && tk.peek(1) && tk.peek(1).type === 'op' && tk.peek(1).v === ']') {
        tk.next(); tk.next(); // int[] a — массив
      }
      if (tk.atOp('<')) { // генерики List<Integer> — упрощённо пропускаем
        var depth = 0;
        do {
          if (tk.atOp('<')) depth++;
          else if (tk.atOp('>')) depth--;
          tk.next();
        } while (depth > 0 && !tk.at('eof'));
      }
      if (t === 'Scanner') return 'scanner';
      return TYPES[t] ? t : 'double';
    },
    parseParams: function () {
      var tk = this.tk, params = [];
      this.ep.expectOp('(');
      while (!tk.atOp(')')) {
        while (tk.atName('final')) tk.next();
        var ptype = this.parseType();
        if (ptype === 'String' || ptype === 'char') this.stringVars['@param'] = 1;
        while (tk.atOp('[')) { tk.next(); this.ep.expectOp(']'); }
        var pname = tk.atName() ? tk.next().v : null;
        if (pname) {
          params.push(pname);
          if (ptype === 'String' || ptype === 'char') this.stringVars[pname] = 1;
        }
        if (tk.atOp(',')) { tk.next(); continue; }
        break;
      }
      this.ep.expectOp(')');
      return params;
    },
    parseVarRestArr: function (name, out, nameT) {
      var tk = this.tk;
      var init = null;
      if (tk.atOp('=')) {
        tk.next();
        if (tk.atOp('{')) {
          tk.next();
          var items = [];
          while (!tk.atOp('}')) {
            items.push(this.ep.parseExpr(1));
            if (tk.atOp(',')) tk.next(); else break;
          }
          this.ep.expectOp('}');
          init = { k: 'list', items: items };
        } else init = this.m(this.ep.parseExpr(1));
      }
      var st = { k: 'var', name: name, value: init, line: nameT.line };
      this.ep.attachComments(st);
      out.push(st);
    },
    parseVarRest: function (type, name, out, nameT) {
      var tk = this.tk, ep = this.ep;
      if (tk.atOp('[')) { // int a[] = new int[N];
        tk.next();
        if (!tk.atOp(']')) ep.parseExpr(1);
        this.ep.expectOp(']');
        var init0 = null;
        if (tk.atOp('=')) {
          tk.next();
          init0 = this.parseNewArray();
        }
        var sa = { k: 'var', name: name, value: init0, line: nameT.line };
        this.ep.attachComments(sa);
        out.push(sa);
        return;
      }
      var init = null;
      if (tk.atOp('=')) {
        tk.next();
        if (tk.atOp('{')) {
          tk.next();
          var items = [];
          while (!tk.atOp('}')) {
            items.push(this.ep.parseExpr(1));
            if (tk.atOp(',')) tk.next(); else break;
          }
          this.ep.expectOp('}');
          init = { k: 'list', items: items };
        } else init = this.parseInitializer();
      }
      if (type === 'String' || type === 'char') this.stringVars[name] = 1;
      var st = { k: 'var', name: name, value: init, line: nameT.line };
      this.ep.attachComments(st);
      out.push(st);
      if (tk.atOp(',')) {
        tk.next();
        var nt = tk.expect('name', undefined, 'имя переменной');
        this.parseVarRest(type, nt.v, out, nt);
      }
    },
    /** new int[N] | new Scanner(System.in) | new int[]{…} | new Random() */
    parseInitializer: function () { return this.m(this.ep.parseExpr(1)); },
    parseNewArray: function () {
      var tk = this.tk, ep = this.ep;
      if (tk.atName('new')) {
        tk.next();
        if (tk.atName()) tk.next(); // тип
        if (tk.atOp('[')) {
          tk.next();
          var size = this.m(ep.parseExpr(1));
          this.ep.expectOp(']');
          if (tk.atOp('[')) { tk.next(); this.ep.expectOp(']'); }
          return { k: 'call', name: '__newarr', args: [size] };
        }
        if (tk.atOp('{')) {
          tk.next();
          var items = [];
          while (!tk.atOp('}')) {
            items.push(ep.parseExpr(1));
            if (tk.atOp(',')) tk.next(); else break;
          }
          this.ep.expectOp('}');
          return { k: 'list', items: items };
        }
      }
      return this.m(this.ep.parseExpr(1));
    },
    parseBraced: function () {
      var tk = this.tk;
      this.ep.expectOp('{');
      var out = [];
      this.skip();
      while (!tk.atOp('}') && !tk.at('eof')) {
        out = out.concat(this.parseStmt());
        this.skip();
      }
      this.ep.expectOp('}');
      return out;
    },
    parseStmt: function () {
      // лимит вложенности (аудит №18): защита стека парсера
      this._nest = (this._nest || 0) + 1;
      if (this._nest > 1000) err(this.tk.peek().line, this.tk.peek().col,
        'Слишком глубокая вложенность',
        'Больше 1000 вложенных блоков/скобок — наверняка незакрытый блок или лишние отступы. Разбейте код на функции.');
      try {


      var tk = this.tk, ep = this.ep;
      var t = tk.peek();
      if (tk.atOp('{')) return [{ k: 'seq', list: this.parseBraced(), line: t.line }];
      if (tk.atOp(';')) { tk.next(); return []; }
      if (t.type === 'name') {
        switch (t.v) {
          case 'if': return [this.parseIf()];
          case 'while': return [this.parseWhile()];
          case 'do': return [this.parseDoWhile()];
          case 'for': return [this.parseFor()];
          case 'return': {
            tk.next();
            var val = null;
            if (!tk.atOp(';')) val = this.m(ep.parseExpr(1));
            this.ep.expectOp(';');
            return [{ k: 'return', value: val, line: t.line }];
          }
          case 'break': case 'continue': tk.next(); this.ep.expectOp(';'); return [{ k: t.v, line: t.line }];
          case 'del': {
            /* тур 58: del a[i] — удаление элемента (диалект; в java-массивах нет удаления) */
            if (tk.peek(1) && tk.peek(1).type === 'name') {
              tk.next();
              var dTJ = ep.parseExpr(1);
              this.ep.expectOp(';');
              if (!dTJ || dTJ.k !== 'index')
                err(t.line, t.col, 'После del ожидается элемент списка',
                  'del удаляет элемент по индексу: del a[i].');
              return [{ k: 'del', target: dTJ, line: t.line }];
            }
          }
          case 'switch': case 'try': case 'catch': case 'synchronized':
            err(t.line, t.col, 'Конструкция ' + t.v + ' не поддерживается в учебном подмножестве', 'Используйте if/else.');
        }
        // объявление переменной
        if (TYPES[t.v] || t.v === 'String') {
          // String — может быть и переменной с именем String? нет.
          var type = this.parseType();
          /* тур 37: префиксная форма массива int[] a = new int[N]; внутри метода
             (постфиксная int a[] уже была; верхний уровень int[] тоже был) */
          if (tk.atOp('[')) { tk.next(); this.ep.expectOp(']'); }
          var nameT = tk.expect('name', undefined, 'имя переменной');
          var out = [];
          this.parseVarRest(type, nameT.v, out, nameT);
          this.ep.expectOp(';');
          return out;
        }
        // объявление локальной переменной типа пользовательского класса:
        // «Ball b = new Ball(10);» — имя, за которым имя (канон java-учебника)
        /* тур 44 (пример Esfera): «Pelo[] lista;» — массив объектов класса */
        if (t.type === 'name' && KEYWORD_SET[t.v] === undefined && this.classNames[t.v] &&
            tk.peek(1) && tk.peek(1).v === '[' && tk.peek(2) && tk.peek(2).v === ']') {
          tk.next(); tk.next(); tk.next();   // Тип [ ]
          var arrT = tk.expect('name', undefined, 'имя переменной');
          var outArr = [];
          this.parseVarRest('double', arrT.v, outArr, arrT);
          this.ep.expectOp(';');
          return outArr;
        }
        if (t.type === 'name' && KEYWORD_SET[t.v] === undefined && tk.peek(1) && tk.peek(1).type === 'name' &&
            this.classNames[t.v]) {
          tk.next();   // тип (имя класса) — значением владеет new
          var cnameT = tk.expect('name', undefined, 'имя переменной');
          var out2 = [];
          this.parseVarRest('double', cnameT.v, out2, cnameT);
          this.ep.expectOp(';');
          return out2;
        }
      }
      var e = this.parseAssignExpr();
      this.ep.expectOp(';');
      if (e.k === 'update') return [this.updateToAssign(e)];
      if (e.k === 'assign' || e.k === 'propassign') return [e];
      return [{ k: 'expr', e: e, line: t.line }];
      } finally { this._nest--; }

    },
    parseAssignExpr: function () {
      var ep = this.ep, tk = this.tk;
      var e = this.m(ep.parseExpr(1));
      // ++/-- как выражение-оператор
      if (e.k === 'un' && (e.op === '++' || e.op === '--') && (e.e.k === 'var' || e.e.k === 'index')) {
        return { k: 'update', name: e.e.k === 'var' ? e.e.name : e.e.obj.name, index: e.e.k === 'index' ? e.e.i : null, dir: e.op === '++' ? 1 : -1, line: e.line };
      }
      var AUG = { '=': '=', '+=': '+=', '-=': '-=', '*=': '*=', '/=': '/=', '%=': '%=' };
      var t = tk.peek();
      if (t.type === 'op' && AUG[t.v]) {
        tk.next();
        var val = this.parseAssignExpr();
        if (e.k === 'var') return { k: 'assign', name: e.name, op: AUG[t.v], value: val, line: t.line };
        if (e.k === 'index' && e.obj && e.obj.k === 'var')
          return { k: 'assign', name: e.obj.name, index: e.i, op: AUG[t.v], value: val, line: t.line };
        // this.x = … / obj.prop = … (пользовательские классы)
        if (e.k === 'mget' && e.obj)
          return { k: 'propassign', obj: e.obj, prop: e.name, op: AUG[t.v], value: val, line: t.line };
        err(t.line, t.col, 'Некорректная левая часть присваивания');
      }
      return e;
    },
    updateToAssign: function (e) {
      return { k: 'assign', name: e.name, index: e.index, op: e.dir > 0 ? '+=' : '-=', value: { k: 'num', v: 1 }, line: e.line };
    },
    parseIf: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      this.ep.expectOp('(');
      var cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(')');
      this.skip();
      var then = this.parseStmt();
      var st = { k: 'if', cond: cond, then: then, elifs: [], else: null, line: t.line };
      this.skip();
      if (tk.atName('else')) {
        tk.next(); this.skip();
        st.else = this.parseStmt();
      }
      return st;
    },
    parseWhile: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      this.ep.expectOp('(');
      var cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(')');
      this.skip();
      return { k: 'while', cond: cond, body: this.parseStmt(), line: t.line };
    },
    parseDoWhile: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      this.skip();
      var body = this.parseStmt();
      tk.expect('name', 'while', 'while');
      this.ep.expectOp('(');
      var cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(')');
      this.ep.expectOp(';');
      return { k: 'dowhile', body: body, cond: cond, until: false, line: t.line };
    },
    parseFor: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      this.ep.expectOp('(');
      var init;
      if (tk.atOp(';')) { tk.next(); init = null; }
      else {
        var maybeType = tk.atName() && (TYPES[tk.peek().v] || tk.peek().v === 'String') &&
          tk.peek(1) && tk.peek(1).type === 'name';
        if (maybeType) {
          var type = this.parseType();
          var nt = tk.expect('name', undefined, 'переменная цикла');
          var tmp = [];
          this.parseVarRest(type, nt.v, tmp, nt);
          init = tmp[0];
          this.ep.expectOp(';');
        } else if (tk.atName() && tk.peek(1) && tk.peek(1).type === 'op' && tk.peek(1).v === ':') {
          // for (тип x : список) — не поддерживаем напрямую, ошибка дружелюбная
          err(t.line, t.col, 'for-each не поддерживается', 'Используйте классический for (int i = 0; i < n; i++).');
        } else {
          var e = this.parseAssignExpr();
          init = (e.k === 'update') ? this.updateToAssign(e) : e;
          this.ep.expectOp(';');
        }
      }
      var cond = null;
      if (!tk.atOp(';')) cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(';');
      var upd = null;
      if (!tk.atOp(')')) {
        var ue = this.parseAssignExpr();
        upd = (ue.k === 'update') ? this.updateToAssign(ue) : ue;
      }
      this.ep.expectOp(')');
      this.skip();
      return {
        k: 'for',
        init: init || { k: 'expr', e: { k: 'num', v: 0 } },
        cond: cond || { k: 'bool', v: true },
        update: upd || { k: 'expr', e: { k: 'num', v: 0 } },
        body: this.parseStmt(), line: t.line
      };
    },
    /** Java-специфика: System.out.println, Math.*, Scanner, String-методы */
    m: function (x) {
      var self = this;
      function walk(x) {
        if (!x || typeof x !== 'object') return x;
        // System.out.println(...) — приходит как method{obj: mget(out←System), name: println}
        if (x.k === 'method' && x.obj && x.obj.k === 'mget' && x.obj.name === 'out' && x.obj.obj && x.obj.obj.k === 'var' && x.obj.obj.name === 'System') {
          var args = (x.args || []).map(walk);
          if (x.name === 'printf' && args.length && args[0].k === 'str') {
            return { k: '__printf', fmt: args[0].v, args: args.slice(1) };
          }
          return { k: '__printcall', args: args, nl: x.name === 'println' };
        }
        if (x.k === 'method') {
          var ob = x.obj, args2 = (x.args || []).map(walk);
          // in.nextInt() и т.п. (Scanner)
          if (ob && (ob.k === 'var' || (ob.k === 'call' && ob.name === '__scanner'))) {
            var vn = ob.k === 'var' ? ob.name : '@new';
            if (SCANNER_METHODS[x.name] && self.scannerVars[vn]) {
              var kind = SCANNER_METHODS[x.name];
              if (kind === 'num') return { k: 'inputexpr', prompt: '' };
              return { k: 'call', name: 'num', args: [{ k: 'inputexpr', prompt: '' }] };
            }
          }
          // Math.sqrt(x) — method{obj: mget? no: obj=var math? 'Math.sqrt' парсится как mget(Math).sqrt(args)
          if (ob && ob.k === 'mget' && ob.obj && ob.obj.k === 'var' && ob.obj.name === 'Math') {
            if (MATH[x.name]) return { k: 'call', name: MATH[x.name], args: args2 };
          }
          if (ob && ob.k === 'var' && ob.name === 'Math') {
            if (MATH[x.name]) return { k: 'call', name: MATH[x.name], args: args2 };
          }
          // String методы
          switch (x.name) {
            case 'length': if (!args2.length) return { k: 'call', name: 'len', args: [walk(ob)] }; break;
            case 'charAt': return { k: 'index', obj: walk(ob), i: args2[0] };
            case 'substring': return { k: 'call', name: '__slice', args: [walk(ob)].concat(args2) };
            case 'equals': return { k: 'bin', op: '==', l: walk(ob), r: args2[0] };
            case 'equalsIgnoreCase': return { k: 'call', name: '__eqic', args: [walk(ob), args2[0]] };
            case 'indexOf': return { k: 'method', obj: walk(ob), name: 'find', args: args2 };
            case 'toUpperCase': return { k: 'method', obj: walk(ob), name: 'upper', args: [] };
            case 'toLowerCase': return { k: 'method', obj: walk(ob), name: 'lower', args: [] };
            case 'contains': return { k: 'call', name: '__in__', args: [args2[0], walk(ob)] };
          }
          // Integer.parseInt / Double.parseDouble
          if (ob && ob.k === 'mget' && ob.obj && ob.obj.k === 'var' && (ob.obj.name === 'Integer' || ob.obj.name === 'Double')) {
            if (x.name === 'parseInt' || x.name === 'parseDouble' || x.name === 'valueOf') return { k: 'call', name: 'num', args: args2 };
          }
          if (ob && ob.k === 'mget' && ob.obj && ob.obj.k === 'var' && ob.obj.name === 'String' && x.name === 'valueOf') {
            return { k: 'call', name: 'str', args: args2 };
          }
          return { k: 'method', obj: walk(ob), name: x.name, args: args2 };
        }
        if (x.k === 'mget') {
          var o = x.obj;
          if (o && o.k === 'mget' && o.obj && o.obj.k === 'var' && o.obj.name === 'System' && o.name === 'out' && x.name === 'println') return { k: '__printcall', args: [], nl: true };
          if (o && o.k === 'mget' && o.obj && o.obj.k === 'var' && o.obj.name === 'System' && o.name === 'in') return { k: 'var', name: 'System.in' };
          if (o && o.k === 'var' && o.name === 'Math') {
            if (x.name === 'PI') return { k: 'num', v: Math.PI };
            if (x.name === 'E') return { k: 'num', v: Math.E };
          }
          if (o && o.k === 'var' && o.name === 'Integer' && x.name === 'MAX_VALUE') return { k: 'num', v: 2147483647 };
          if (o && o.k === 'var' && o.name === 'Double' && x.name === 'MAX_VALUE') return { k: 'num', v: 1.7976931348623157e308 };
        }
        if (x.k === 'var' && x.name === 'this') return { k: 'var', name: 'self' };
        // системные new Scanner(System.in)/Random() — аргументы не вычисляются
        if (x.k === 'new' && (x.typeName === 'Scanner' || x.typeName === 'Random' ||
            x.typeName === 'StringBuilder' || x.typeName === 'ArrayList'))
          return { k: 'new', typeName: x.typeName, args: [], line: x.line };
        if (x.k === 'call') {
          var a = x.args.map(walk);
          switch (x.name) {
            case 'new': return x;
          }
          return { k: 'call', name: x.name, args: a };
        }
        // целочисленное деление литералов (как в C)
        if (x.k === 'bin' && x.op === '/' && isIntLit(x.l) && isIntLit(x.r)) {
          return { k: 'bin', op: '//', l: x.l, r: x.r };
        }
        ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i'].forEach(function (kk) { if (x[kk]) x[kk] = walk(x[kk]); });
        if (x.items) x.items = x.items.map(walk);
        if (x.args) x.args = x.args.map(walk);
        return x;
      }
      return walk(x);
    }
  };
  var SCANNER_METHODS = { nextInt: 'num', nextDouble: 'num', nextFloat: 'num', nextLong: 'num', next: 'num', nextLine: 'str' };
  var MATH = { sqrt: 'sqrt', abs: 'abs', pow: 'pow', sin: 'sin', cos: 'cos', tan: 'tan',
    floor: 'floor', ceil: 'ceil', round: 'round', max: 'max', min: 'min', random: 'rand',
    log: 'log', exp: 'exp', atan2: 'atan2', hypot: 'dist' };

  /* new — унарный «оператор»: new Scanner(...) / new int[10] */
  var origPrimaryJ = T.ExprParser.prototype.parsePrimary;
  T.ExprParser.prototype.parsePrimary = function () {
    var t = this.tk.peek();
    if (t.type === 'name' && (t.v === 'new') && this.cfg.allowNew) {
      this.tk.next();
      var typeName = this.tk.next();
      if (this.tk.atOp('(')) {
        this.tk.next(); // потребить «(»
        var args = this.parseArgs();
        this.expectOp(')');
        return { k: 'new', typeName: typeName.v, args: args, line: t.line };
      }
      if (this.tk.atOp('[')) {
        this.tk.next();
        var size = this.parseExpr(1);
        this.expectOp(']');
        return { k: 'call', name: '__newarr', args: [size], line: t.line };
      }
      return { k: 'new', typeName: typeName.v, args: [], line: t.line };
    }
    return origPrimaryJ.apply(this, arguments);
  };

  function isIntLit(e) {
    if (e.k === 'num' && !e.float && isFinite(e.v) && e.v === Math.floor(e.v)) return true;
    if (e.k === 'bin' && (e.op === '+' || e.op === '-' || e.op === '*')) return isIntLit(e.l) && isIntLit(e.r);
    if (e.k === 'un' && e.op === '-') return isIntLit(e.e);
    return false;
  }

  IDE.langs.java = {
    id: 'java', label: 'Java', ext: 'java', profile: 'java',
    keywords: KEYWORDS,
    builtins: ['System', 'out', 'println', 'print', 'Math', 'String', 'Integer', 'Double',
      'Scanner', 'nextInt', 'nextLine', 'length', 'charAt', 'drawCircle', 'drawRect', 'drawLine', 'setBackground', 'drawText', 'clearCanvas', 'sleep'],
    hl: { lineComments: ['//'], blockComments: [['/*', '*/']], strings: { '"': 'c', "'": 'c' }, keywords: KEYWORDS },
    parse: function (src) {
      var __gs = function (a) { a.globalsStyle = 'locals'; return a; };   // тур 27: локалы методов локальны (каноническая парадигма)

      var p = new JParser(src);
      p.scannerVars = {};
      var ast = p.parseProgram();
      // применяем m() ко всем выражениям
      function map2(st) {
        if (!st) return st;
        function m2(x) { return p.m(x); }
        switch (st.k) {
          case 'var':
            if (st.value && st.value.k === 'new' && (st.value.typeName === 'Scanner' || st.value.typeName === 'Random'))
              p.scannerVars[st.name] = 1;                      // ДО m2: m2 превратит new в null
            if (st.value) st.value = m2(st.value);
            break;
          case 'assign': st.value = m2(st.value); if (st.index) st.index = m2(st.index); break;
          case 'expr': st.e = m2(st.e); break;
          case 'if': st.cond = m2(st.cond); st.then = st.then.map(map2);
            st.elifs.forEach(function (e2) { e2.cond = m2(e2.cond); e2.body = e2.body.map(map2); });
            if (st.else) st.else = st.else.map(map2); break;
          case 'while': st.cond = m2(st.cond); st.body = st.body.map(map2); break;
          case 'dowhile': st.cond = m2(st.cond); st.body = st.body.map(map2); break;
          case 'for': st.cond = m2(st.cond); st.init = map2(st.init); st.update = map2(st.update); st.body = st.body.map(map2); break;
          case 'forrange': st.from = m2(st.from); st.to = m2(st.to); if (st.step) st.step = m2(st.step); st.body = st.body.map(map2); break;
          case 'func': st.body = st.body.map(map2); break;
          case 'class': st.methods.forEach(function (mth) { mth.body = mth.body.map(map2); }); break;
          case 'propassign': st.value = m2(st.value); st.obj = m2(st.obj); break;
          case 'return': if (st.value) st.value = m2(st.value); break;
          case 'print': st.args = st.args.map(m2); break;
          case 'printf': st.args = st.args.map(m2); break;
          case 'seq': st.list = st.list.map(map2); break;
        }
        return st;
      }
      ast.body = ast.body.map(map2);
      // __printcall/__printf → нормальные операторы
      ast.body = flattenPrints(ast.body);
      return __gs(ast);
    },
    runtimeFlags: { strictIndex: true, throwDivZero: true }   /* тур 31 (аудит №12): границы массивов проверяются */,
    limitations: ['Скетч пишется без обёртки class — как в Processing (поля, методы и вызовы println() на верхнем уровне); main не нужен',
      'Каркас: void setup() {…} / void draw() {…}',
      'System.out.println/print/printf, Scanner (nextInt/nextDouble/nextLine), Math.*, строки: length/charAt/substring/equals/toUpperCase',
      'Массивы: int[] a = new int[N]; a.length; классы — поля, конструкторы, this, методы, наследование extends (тур 43: методы и поля родителя, неявный super())',
      'Без switch/try-catch/интерфейсов/for-each',
      'Целочисленное деление только для литералов (7/2=3), в общем случае — как в double']
  };
  /** __printcall внутри expr-операторов разворачивается в оператор print;
   * тур 37: bare print()/println() скетча — тоже (print без переноса, как в Processing) */
  function flattenPrints(stmts) {
    var out = [];
    stmts.forEach(function (st) {
      if (st && st.k === 'expr' && st.e && st.e.k === 'call' &&
          (st.e.name === 'print' || st.e.name === 'println')) {
        out.push({ k: 'print', args: st.e.args, opts: { sep: ' ', nl: st.e.name === 'println' }, line: st.line });
        return;
      }
      if (st && st.k === 'expr' && st.e && st.e.k === '__printcall') {
        out.push({ k: 'print', args: st.e.args, opts: { sep: ' ', nl: st.e.nl }, line: st.line });
        return;
      }
      if (st && st.k === 'expr' && st.e && st.e.k === '__printf') {
        out.push({ k: 'printf', fmt: st.e.fmt, args: st.e.args, line: st.line });
        return;
      }
      ['then', 'else'].forEach(function (key) { if (st[key]) st[key] = flattenPrints(st[key]); });
      if (st.elifs) st.elifs.forEach(function (e2) { e2.body = flattenPrints(e2.body); });
      if (st.body) st.body = flattenPrints(st.body);
      if (st.list) st.list = flattenPrints(st.list);
      out.push(st);
    });
    return out;
  }
})();
