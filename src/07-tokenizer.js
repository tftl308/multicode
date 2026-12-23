/* =====================================================================
   AGENT 3 (фреймворк): Токенизатор + базовый парсер выражений.
   Используется парсерами всех языков (Python, Pascal, КуМИР, C, Java, JS).
   Возможности: строковые литералы с разными правилами экранирования,
   комментарии (строчные/блочные), регистронезависимые языки, отступы
   (Python: INDENT/DEDENT), номера строк/колонок для отладчика (AGENT 4).
   Комментарии исходника сохраняются и прикрепляются к следующему
   оператору — так они переживают трансляцию между языками.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;

  /** Ошибка разбора: пробрасывается парсерами, ловится в UI (AGENT 4) */
  function err(line, col, msg, hint) {
    var e = new Error(msg);
    e.parse = true; e.line = line; e.col = col; e.msg = msg; e.hint = hint || '';
    throw e;
  }

  var DEFAULT_OPS = ['===','!==','//=','**=','==','!=','<=','>=','&&','||','**','//','++','--','+=','-=','*=','/=','%=','<<','>>','<>','&','|','^','~','<','>','=','+','-','*','/','%','!',':',';',',','.','(',')','[',']','{','}','?','@','$'];

  /**
   * Tokenizer(src, cfg)
   *  cfg.foldCase      — приводить имена к нижнему регистру (Pascal, КуМИР)
   *  cfg.indentAware   — значимые отступы (Python): INDENT/DEDENT/NL
   *  cfg.skipNl        — просто генерировать NL (для Pascal/КуМир разделители)
   *  cfg.lineComments  — ['#', '//']
   *  cfg.blockComments — пары [["{" ,"}"], ["(*","*)"], строчный/блочный]
   *  cfg.strings       — {quote: 'c'|'pas'|'raw'} + cfg.tripleQuotes
   *  cfg.wordOps       — {and: '&&', div: '//', ...} имена-операторы
   */
  function Tokenizer(src, cfg) {
    this.cfg = cfg = cfg || {};
    this.src = String(src).replace(/\r\n?/g, '\n');
    this.ops = (cfg.ops || DEFAULT_OPS).slice().sort(function (a, b) { return b.length - a.length; });
    this.tokens = [];
    this.pendingComments = [];
    this._run();
  }
  Tokenizer.prototype = {
    _run: function () {
      var src = this.src, cfg = this.cfg, n = src.length;
      var i = 0, line = 1, lineStart = 0;
      var self = this;
      var indents = [0];
      var depth = 0; // вложенность скобок — подавляет NL/отступы
      function col() { return i - lineStart + 1; }
      function push(type, v, extra) {
        var t = { type: type, v: v, line: line, col: col() };
        if (extra) for (var k in extra) t[k] = extra[k];
        self.tokens.push(t);
      }
      var atLineStart = true;
      while (i < n) {
        var ch = src[i];
        // ---- отступы (Python): ДО пропуска пробелов ----
        if (cfg.indentAware && atLineStart && depth === 0) {
          atLineStart = false;
          var w = 0, j = i;
          while (j < n && (src[j] === ' ' || src[j] === '\t')) { w += src[j] === '\t' ? 4 : 1; j++; }
          var firstCh = src[j];
          var isBlank = j >= n || firstCh === '\n' ||
            (cfg.lineComments && cfg.lineComments.some(function (cm) { return src.startsWith(cm, j); }));
          if (isBlank) { i = j; continue; } // пустая строка/комментарий — без отступов
          var top = indents[indents.length - 1];
          if (w > top) { indents.push(w); push('indent', '+'); }
          else if (w < top) {
            while (indents.length > 1 && w < indents[indents.length - 1]) {
              indents.pop(); push('dedent', '-');
            }
            if (w !== indents[indents.length - 1]) err(line, col(), 'Несогласованный отступ (unindent не совпадает с уровнем)', 'Используйте одинаковое число пробелов в каждом блоке.');
          }
          continue; // сами пробелы обработает следующая итерация (atLineStart уже false)
        }
        // ---- перевод строки ----
        if (ch === '\n') {
          if ((cfg.indentAware || cfg.nlSignificant) && depth === 0) push('nl', '\n');
          i++; line++; lineStart = i; atLineStart = true;
          continue;
        }
        if (ch === ' ' || ch === '\t') { i++; atLineStart = false; continue; }
        // ---- комментарии ----
        var matched = false, lc = cfg.lineComments || [], bc = cfg.blockComments || [];
        for (var c = 0; c < lc.length; c++) {
          if (src.startsWith(lc[c], i)) {
            var end = src.indexOf('\n', i);
            if (end < 0) end = n;
            this.pendingComments.push({ text: src.slice(i + lc[c].length, end).trim(), line: line, ownLine: this.tokens.length === 0 || this.tokens[this.tokens.length - 1].type === 'nl' });
            i = end; matched = true; break;
          }
        }
        if (matched) continue;
        for (var b = 0; b < bc.length; b++) {
          if (src.startsWith(bc[b][0], i)) {
            var close = src.indexOf(bc[b][1], i + bc[b][0].length);
            /* тур 31 (аудит №15): незакрытый блочный комментарий раньше молча съедал
               остаток файла (диагностики не было вовсе) — теперь честная ошибка */
            if (close < 0) err(line, col(), 'Незакрытый блочный комментарий',
              'Добавьте закрывающий ' + bc[b][1] + ' к комментарию ' + bc[b][0] + '.');
            close += bc[b][1].length;
            var ctext = src.slice(i + bc[b][0].length, close - bc[b][1].length);
            var cLines = ctext.split('\n');
            this.pendingComments.push({ text: ctext.replace(/\n/g, ' ').trim(), line: line, block: true, ownLine: this.tokens.length === 0 || this.tokens[this.tokens.length - 1].type === 'nl' });
            line += cLines.length - 1;
            i = close;
            if (line > src.split('\n').length) line = src.split('\n').length;
            lineStart = src.lastIndexOf('\n', i) + 1;
            matched = true; break;
          }
        }
        if (matched) continue;
        // ---- числа (в т.ч. начинающиеся с точки: .5) ----
        var mNum;
        // «.» перед цифрой — число ТОЛЬКО в позиции начала выражения:
        // после числа/имени/«)»/«]» точка — оператор доступа или диапазона (Pascal: 1..3)
        var lt = self.tokens[self.tokens.length - 1];
        var ltIsVal = lt && (lt.type === 'num' || lt.type === 'name' ||
          (lt.type === 'op' && (lt.v === ')' || lt.v === ']')));
        if ((ch >= '0' && ch <= '9') ||
            (ch === '.' && src[i + 1] >= '0' && src[i + 1] <= '9' && !ltIsVal)) {
          if ((ch === '0') && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
            mNum = /^0[xX][0-9a-fA-F]+/.exec(src.slice(i));
            /* тур 31 (аудит №16): «0x;» без цифр — раньше TypeError из глубины
               токенизатора, теперь ошибка с позицией и подсказкой */
            if (!mNum) err(line, col(), 'Некорректное число: после 0x нет шестнадцатеричных цифр',
              'Пример: 0x1F. Либо уберите x — 0.');
            push('num', parseInt(mNum[0], 16)); i += mNum[0].length; continue;
          }
          mNum = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
          if (!mNum) err(line, col(), 'Некорректное число');
          /* тур 31 (аудит №35): «1e»/«2e+» — показатель степени без цифры:
             раньше молча давали «1» + имя «e» (непонятная ошибка ниже по коду) */
          if (!/[eE][+-]?\d+$/.test(mNum[0]) && /^[eE][+-]?$/.test(src.slice(i + mNum[0].length)))
            err(line, col(), 'Некорректное число: после ' + mNum[0] + 'e нет цифры степени',
              'Пример: 1e3, 2.5e-4.');
          var numText = mNum[0];
          var isFloat = /[.eE]/.test(numText);
          i += numText.length;
          while (i < n && /[fFlLuU]/.test(src[i])) { numText = numText.replace(/[fFlLuU]$/, ''); i++; } // 2.5f в C
          push('num', parseFloat(numText), { float: isFloat }); continue;
        }
        // ---- строки ----
        if (cfg.strings && cfg.strings[ch] !== undefined) {
          var quote = ch, rule = cfg.strings[ch];
          // тройные кавычки (Python)
          if (cfg.tripleQuotes && src.startsWith(quote + quote + quote, i)) {
            var close3 = src.indexOf(quote + quote + quote, i + 3);
            if (close3 < 0) err(line, col(), 'Незакрытая тройная кавычка');
            var txt = src.slice(i + 3, close3);
            var nl3 = txt.split('\n').length - 1;
            push('str', txt); line += nl3;
            i = close3 + 3;
            lineStart = src.lastIndexOf('\n', i) + 1;
            continue;
          }
          i++;
          var out = '';
          while (i < n && src[i] !== quote) {
            if (src[i] === '\n') { if (cfg.indentAware || rule === 'c') err(line, col(), 'Незакрытая строка (перевод строки внутри кавычек)'); }
            if (rule === 'c' && src[i] === '\\') {
              var nx = src[i + 1];
              var map = { n: '\n', t: '\t', '\\': '\\', '"': '"', "'": "'", '0': '\0', r: '\r' };
              if (nx in map) { out += map[nx]; i += 2; continue; }
              out += nx; i += 2; continue;
            }
            if (rule === 'pas' && src[i] === quote && src[i + 1] === quote) { out += quote; i += 2; continue; }
            /* тур 31: ${} в шаблонных строках НЕ парсится (учебное подмножество) —
               остаётся литеральным текстом; линтер предупреждает при запуске/наборе
               (задание 4 тура 31: не пытаться парсить, предупреждать) */
            out += src[i]; i++;
          }
          if (i >= n) err(line, col(), 'Незакрытая строка — не хватает кавычки ' + quote);
          i++; // закрывающая кавычка
          push('str', out, { quote: quote });
          continue;
        }
        // f-строки (Python): f"текст {x}"
        if (cfg.fstrings && (ch === 'f' || ch === 'F') && cfg.strings[src[i + 1]] !== undefined) {
          var q2 = src[i + 1];
          i += 2;
          var fsOut = '', fsParts = [];
          while (i < n && src[i] !== q2) {
            if (src[i] === '{') {
              if (src[i + 1] === '{') { fsOut += '{'; i += 2; continue; }
              var closeB = src.indexOf('}', i);
              if (closeB < 0) err(line, col(), 'Незакрытая { в f-строке');
              // спецификатор формата: {x:.2f} — «:» на верхнем уровне скобок
              var inner = src.slice(i + 1, closeB), spec = null;
              for (var sp = 0, dpth = 0; sp < inner.length; sp++) {
                var cc = inner[sp];
                if (cc === '(' || cc === '[' || cc === '{') dpth++;
                else if (cc === ')' || cc === ']' || cc === '}') dpth--;
                else if (cc === ':' && dpth === 0) { spec = inner.slice(sp + 1); inner = inner.slice(0, sp); break; }
              }
              fsParts.push({ lit: fsOut, expr: inner, spec: spec });
              fsOut = '';
              i = closeB + 1;
              continue;
            }
            if (src[i] === '}' && src[i + 1] === '}') { fsOut += '}'; i += 2; continue; }
            fsOut += src[i]; i++;
          }
          if (i >= n) err(line, col(), 'Незакрытая f-строка');
          i++;
          push('fstr', { parts: fsParts, tail: fsOut }, { quote: q2 });
          continue;
        }
        // ---- имена (в т.ч. кириллица) ----
        var mIdent = /^[A-Za-z_\u0400-\u04FF$][A-Za-z0-9_\u0400-\u04FF$]*/.exec(src.slice(i));
        if (mIdent) {
          var raw = mIdent[0];
          var val = cfg.foldCase ? raw.toLowerCase() : raw;
          push('name', val, { raw: raw });
          i += raw.length;
          continue;
        }
        // ---- операторы ----
        var found = null;
        for (var o = 0; o < this.ops.length; o++) {
          if (src.startsWith(this.ops[o], i)) { found = this.ops[o]; break; }
        }
        if (found) {
          if (found === '(' || found === '[' || found === '{') depth++;
          if (found === ')' || found === ']' || found === '}') depth = Math.max(0, depth - 1);
          push('op', found);
          i += found.length;
          continue;
        }
        err(line, col(), 'Неожиданный символ «' + ch + '»', 'Удалите или исправьте этот символ.');
      }
      if (cfg.indentAware) {
        // завершающие переводы строк + DEDENT
        if (this.tokens.length && this.tokens[this.tokens.length - 1].type !== 'nl') push('nl', '\n');
        while (indents.length > 1) { indents.pop(); push('dedent', '-'); }
      }
      push('eof', '');
    },
    /* ---- поток токенов ---- */
    _skip: function (t) {
      // пропуск NL (кроме python-режима, где их обрабатывает парсер)
      var keepNl = this.cfg.indentAware || this.cfg.nlSignificant;
      while (t && (t.type === 'nl' && !keepNl)) t = this._nextReal();
      return t;
    },
    _nextReal: function () {
      var t = this.tokens.shift();
      return t;
    },
    peek: function (k) {
      k = k || 0;
      var idx = 0, list = this.tokens, keepNl = this.cfg.indentAware || this.cfg.nlSignificant;
      while (idx < list.length) {
        var t = list[idx];
        if (t.type === 'nl' && !keepNl) { idx++; continue; }
        if (k === 0) return t;
        k--; idx++;
      }
      return list[list.length - 1];
    },
    next: function () {
      var keepNl = this.cfg.indentAware || this.cfg.nlSignificant;
      var t = this.tokens.shift();
      while (t && t.type === 'nl' && !keepNl) t = this.tokens.shift();
      return t;
    },
    at: function (type, v) {
      var t = this.peek();
      return t.type === type && (v === undefined || t.v === v);
    },
    atOp: function (v) { return this.at('op', v); },
    atName: function (v) {
      var t = this.peek();
      return t.type === 'name' && (v === undefined || t.v === v);
    },
    expect: function (type, v, what) {
      var t = this.peek();
      if (t.type !== type || (v !== undefined && t.v !== v)) {
        var gotDesc = t.type === 'eof' ? 'конец файла' : (t.type === 'nl' ? 'конец строки' : '«' + (t.raw || t.v) + '»');
        var wantDesc = what || ('«' + (v !== undefined ? v : type) + '»');
        err(t.line, t.col, 'Ожидалось ' + wantDesc + ', найдено ' + gotDesc,
          'Проверьте структуру конструкции и не забудьте закрывающие символы.');
      }
      return this.next();
    },
    /** Пропустить NL (для python внутри скобок уже подавлены; для блоков) */
    skipNl: function () { while (this.peek().type === 'nl') this.tokens.shift(); }
  };

  /* =====================================================================
     Базовый парсер выражений (прецедентный восхождение).
     cfg: ops {токен: [prec, каноническийОп, правоассоц?]},
          unary [список унарных операторов],
          callOnNames — разрешены вызовы f(...)
     ===================================================================== */
  var COMPARE = { '<': 1, '>': 1, '<=': 1, '>=': 1, '==': 1, '!=': 1, 'in': 1, 'notin': 1 };

  function ExprParser(tk, cfg) { this.tk = tk; this.cfg = cfg; }
  ExprParser.prototype = {
    /** Таблица приоритетов: слово-оператор или символ */
    opInfo: function (tok) {
      var c = this.cfg.ops;
      if (tok.type === 'op' && c[tok.v]) return c[tok.v];
      if (tok.type === 'name' && c[tok.v] && !(this.cfg.notWordOp && this.cfg.notWordOp[tok.v])) {
        // слово-оператор (and, div, и…) — но не после оператора и не перед «(» как вызов
        return c[tok.v];
      }
      return null;
    },
    parseExpr: function (minPrec) {
      minPrec = minPrec || 1;
      var left = this.parseUnary();
      var self = this;
      while (true) {
        var tok = this.tk.peek();
        // python: is / is not
        if (this.cfg.isOp && tok.type === 'name' && tok.v === 'is') {
          this.tk.next();
          var neg = false;
          if (this.tk.atName('not')) { this.tk.next(); neg = true; }
          var rhs = this.parsePostfix(this.parsePrimary());
          left = { k: 'bin', op: neg ? '!=' : '==', l: left, r: rhs };
          continue;
        }
        // python: A not in B (двухсловный оператор)
        if (this.cfg.ops && this.cfg.ops.notin && tok.type === 'name' && tok.v === 'not' &&
            this.tk.peek(1) && this.tk.peek(1).type === 'name' && this.tk.peek(1).v === 'in') {
          this.tk.next(); this.tk.next();
          var rhsNI = this.parseExpr(5);
          left = { k: 'bin', op: 'notin', l: left, r: rhsNI };
          continue;
        }
        var info = this.opInfo(tok);
        if (!info || info[0] < minPrec) break;
        this.tk.next();
        var right = this.parseExpr(info[0] + (info[2] ? 0 : 1));
        var canon = info[1];
        if (COMPARE[canon] && left.k === 'bin' && (COMPARE[left.op] || (left.op === '&&' && left._chOps))) {
          // цепочка сравнений: a < b <= c < d → (a<b) && (b<=c) && (c<d)
          var chT, chO;
          if (COMPARE[left.op]) { chT = [left.l, left.r]; chO = [left.op]; }
          else { chT = left._chTerms.slice(); chO = left._chOps.slice(); }
          chT.push(right); chO.push(canon);
          var acc = null;
          for (var ci = 0; ci < chO.length; ci++) {
            var cmp = { k: 'bin', op: chO[ci], l: chT[ci], r: chT[ci + 1] };
            acc = acc ? { k: 'bin', op: '&&', l: acc, r: cmp } : cmp;
          }
          acc._chTerms = chT; acc._chOps = chO;   // метка цепочки (для следующих звеньев)
          left = acc;
        } else {
          left = { k: 'bin', op: canon, l: left, r: right };
        }
      }
      // python: A if C else B
      if (this.cfg.pyCond && (minPrec || 1) <= 1 && this.tk.peek().type === 'name' && this.tk.peek().v === 'if') {
        this.tk.next();
        var c2 = this.parseExpr(1);
        this.tk.expect('name', 'else', 'else (в конструкции «A if C else B»)');
        var b2 = this.parseExpr(1);
        return { k: 'ternary', c: c2, a: left, b: b2 };
      }
      // тур 22: пост-обработка выражения через КОНФИГ (тернарник ?: и т.п.)
      if (this.cfg.exprPost) { var r2 = this.cfg.exprPost.call(this, left, minPrec); if (r2 !== undefined) return r2; }
      return left;
    },
    parseUnary: function () {
      // тур 22: префиксные ++/-- и прочие унарные расширения через КОНФИГ
      if (this.cfg.unaryHook) { var r1 = this.cfg.unaryHook.call(this); if (r1 !== undefined) return r1; }
      var t = this.tk.peek();
      var un = this.cfg.unary;
      if (t.type === 'op' && un[t.v]) {
        this.tk.next();
        var e = this.parseExpr(this.unaryPrec || 4);
        return { k: 'un', op: (t.v === '!' ? '!' : t.v), e: e, line: t.line };
      }
      if (t.type === 'name' && un[t.v]) { // not, не — низкий приоритет (Python: not a > b)
        this.tk.next();
        return { k: 'un', op: '!', e: this.parseExpr(this.wordUnaryPrec || 3), line: t.line };
      }
      return this.parsePostfix(this.parsePrimary());
    },
    parsePostfix: function (e) {
      var tk = this.tk;
      while (true) {
        if (tk.atOp('(')) {
          tk.next();
          var args = this.parseArgs();
          this.expectOp(')');
          // вызов — не return, а продолжение постфиксов: f()[i], f().поле, obj.м()[j]…
          if (e && e.k === 'mget') { e = { k: 'method', obj: e.obj, name: e.name, args: args, line: e.line }; continue; }
          if (e && e.k === 'var') { e = { k: 'call', name: e.name, args: args, line: e.line }; continue; }
          err(tk.peek().line, tk.peek().col, 'Такой вызов не поддерживается');
        } else if (tk.atOp('[')) {
          tk.next();
          if (tk.atOp(']')) err(tk.peek().line, tk.peek().col, 'Пустые скобки []'); 
          var idx = null;
          if (!tk.atOp(':')) idx = this.parseExpr(1);
          if (tk.atOp(':')) { // срез a[1:3], a[1:], a[:2], a[::2], a[::-1] — все части опциональны
            tk.next();
            var to = null, stp = null;
            if (!tk.atOp(':') && !tk.atOp(']')) to = this.parseExpr(1);
            if (tk.atOp(':')) {
              tk.next();
              if (!tk.atOp(']')) stp = this.parseExpr(1);
            }
            this.expectOp(']');
            e = { k: 'call', name: '__slice', args: [e,
              idx || { k: 'null' }, to || { k: 'null' }, stp || { k: 'null' }], line: tk.peek().line };
            continue;
          }
          this.expectOp(']');
          e = { k: 'index', obj: e, i: idx };
        } else if ((tk.atOp('++') || tk.atOp('--')) && (e.k === 'var' || e.k === 'index')) {
          // постфиксный инкремент/декремент (js/c/java): i++ → un-узел,
          // языковые парсеры превращают его в update/assign
          var pio = tk.next().v;
          e = { k: 'un', op: pio, e: e, line: e.line };
        } else if (tk.atOp('.')) {
          var d = tk.peek(1);
          if (d && d.type === 'name') {
            tk.next();
            var nm = tk.next();
            e = { k: 'mget', obj: e, name: nm.v, line: nm.line };
            continue;
          }
          break;
        } else break;
      }
      return e;
    },
    parsePrimary: function () {
      // лимит вложенности (аудит №18): защита стека парсера.
      // У выражений ~4 кадра стека на уровень скобок — лимит ниже (400), чем у блоков
      this._nest = (this._nest || 0) + 1;
      if (this._nest > 400) err(this.tk.peek().line, this.tk.peek().col,
        'Слишком глубокая вложенность скобок',
        'Больше 400 вложенных скобок — навервана незакрытая «(». Проверьте баланс скобок.');
      try {

      // тур 22: расширения языка через КОНФИГ (без патчей прототипа)
      if (this.cfg.primaryHook) { var r0 = this.cfg.primaryHook.call(this); if (r0 !== undefined) return r0; }

      var t = this.tk.peek();
      if (t.type === 'num') { this.tk.next(); return { k: 'num', v: t.v, float: !!t.float, line: t.line }; }
      if (t.type === 'str') { this.tk.next(); return { k: 'str', v: t.v, line: t.line }; }
      if (t.type === 'name') {
        if (this.cfg.consts && this.cfg.consts[t.v] !== undefined) {
          this.tk.next();
          var cv = this.cfg.consts[t.v];
          if (cv && cv.__node) return cv.node;
          return cv;
        }
        this.tk.next();
        return { k: 'var', name: t.v, line: t.line };
      }
      if (t.type === 'op' && t.v === '(') {
        this.tk.next();
        var e = this.parseExpr(1);
        // кортеж python: (x, y) → [x, y] (учебная семантика списков)
        if (this.cfg.tuples && this.tk.atOp(',')) {
          var items = [e];
          while (this.tk.atOp(',')) {
            this.tk.next();
            if (this.tk.atOp(')')) break; // хвостая запятая (1,)
            items.push(this.parseExpr(1));
          }
          this.expectOp(')');
          return { k: 'list', items: items, line: t.line };
        }
        this.expectOp(')');
        return e;
      }
      if (this.cfg.dicts && t.type === 'op' && t.v === '{') {
        // словарь python: {ключ: значение, …} → __dict__([k1, v1, …])
        this.tk.next();
        var flat = [];
        while (!this.tk.atOp('}')) {
          var dk = this.parseExpr(1);
          this.expectOp(':');
          var dv = this.parseExpr(1);
          flat.push(dk); flat.push(dv);
          if (this.tk.atOp(',')) { this.tk.next(); continue; }
          break;
        }
        this.expectOp('}');
        return { k: 'call', name: '__dict__', args: [{ k: 'list', items: flat }], line: t.line };
}
      if (t.type === 'op' && t.v === '[') {
        this.tk.next();
        var items = [];
        while (!this.tk.atOp(']')) {
          items.push(this.parseExpr(1));
          if (this.tk.atOp(',')) this.tk.next(); else break;
        }
        this.expectOp(']');
        return { k: 'list', items: items, line: t.line };
      }
      err(t.line, t.col, 'Ожидалось выражение, найдено «' + (t.raw || t.v) + '»',
        'Проверьте правильность записи выражения.');
      } finally { this._nest--; }

    },
    /** Аргументы вызова: парсит до закрывающей «)» (сама скобка не потребляется) */
    parseArgs: function () {
      var args = [];
      while (!this.tk.atOp(')')) {
        args.push(this.parseExpr(1));
        if (this.tk.atOp(',')) this.tk.next(); else break;
      }
      return args;
    },
    parseArgList: function () {
      this.expectOp('(');
      var args = this.parseArgs();
      this.expectOp(')');
      return args;
    },
    expectOp: function (v) { return this.tk.expect('op', v); },
    /** Прикрепить накопленные комментарии исходника к оператору */
    attachComments: function (st) {
      var pc = this.tk.pendingComments;
      if (pc && pc.length) {
        var own = pc.filter(function (c) { return c.ownLine; });
        if (own.length) st.comment = own.map(function (c) { return c.text; }).join(' | ');
      }
      this.takeComments();
      return st;
    },
    takeComments: function () {
      var pc = this.tk.pendingComments || [];
      this.tk.pendingComments = [];
      return pc;
    }
  };

  /* Общие расширения выражений — подключаются языками ЧЕРЕЗ КОНФИГ (тур 22),
     порядок загрузки модулей больше не влияет на поведение парсеров */
  IDE.tk = { Tokenizer: Tokenizer, ExprParser: ExprParser, err: err, COMPARE: COMPARE,
    exprHooks: {
      /* тернарник cond ? a : b (C/JS/Java-подобные): exprPost */
      ternary: function (left, minPrec) {
        if (!this.cfg.ternary || (minPrec || 1) > 1 || !this.tk.atOp('?')) return undefined;
        this.tk.next();
        var a = this.parseExpr(1);
        this.tk.expect('op', ':', ':');
        var b = this.parseExpr(minPrec || 1);
        return { k: 'ternary', c: left, a: a, b: b };
      },
      /* префиксные ++x / --x: unaryHook */
      prefixIncDec: function () {
        var t = this.tk.peek();
        if (t.type !== 'op' || (t.v !== '++' && t.v !== '--')) return undefined;
        this.tk.next();
        var e = this.parsePostfix(this.parsePrimary());
        return { k: 'un', op: t.v, e: e, line: t.line };
      }
    } };
})();
