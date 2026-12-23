/* =====================================================================
   Утилиты: DOM-хелперы, форматирование, base64, CRC32/ZIP (без сжатия),
   скачивание файлов с мягкими fallback-ами (AGENTS 1,5).
   Всё безопасно для sandbox-окружения: любой доступ к localStorage/clipboard/
   window.open обёрнут в try/catch с деградацией.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;

  function el(tag, attrs, children) {
    var d = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') d.className = attrs[k];
      else if (k === 'text') d.textContent = attrs[k];   // innerHTML-ветка удалена (аудит №20): вызовов не было, XSS-поверхность
      else if (k.slice(0, 2) === 'on') d.addEventListener(k.slice(2), attrs[k]);
      else if (k === 'style' && typeof attrs[k] === 'object') Object.assign(d.style, attrs[k]);
      else d.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c != null) d.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return d;
  }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  /** Экранирование строки для вставки в JS-литерал (генерация кода) */
  function jsStr(s) {
    return '"' + String(s)
      .replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      .replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"';
  }
  function debounce(fn, ms) {
    var t = null;
    return function () {
      var self = this, args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* ---------- UTF-8 base64 (для share-ссылок) ---------- */
  var B64 = {
    encode: function (str) {
      var bytes = [], i, c;
      for (i = 0; i < str.length; i++) {
        c = str.charCodeAt(i);
        if (c < 128) bytes.push(c);
        else if (c < 2048) { bytes.push(192 | (c >> 6), 128 | (c & 63)); }
        else { bytes.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); }
      }
      var b = '';
      for (i = 0; i < bytes.length; i++) b += String.fromCharCode(bytes[i]);
      return btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    decode: function (s64) {
      var s = s64.replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      var b = atob(s), bytes = [], i;
      for (i = 0; i < b.length; i++) bytes.push(b.charCodeAt(i));
      var out = '', c, c2, c3;
      i = 0;
      while (i < bytes.length) {
        c = bytes[i++];
        if (c < 128) out += String.fromCharCode(c);
        else if (c > 191 && c < 224) { c2 = bytes[i++]; out += String.fromCharCode(((c & 31) << 6) | (c2 & 63)); }
        else { c2 = bytes[i++]; c3 = bytes[i++]; out += String.fromCharCode(((c & 15) << 12) | ((c2 & 63) << 6) | (c3 & 63)); }
      }
      return out;
    }
  };

  /* ---------- CRC32 и минимальный ZIP (store, без сжатия) ---------- */
  var CRC_TABLE = (function () {
    var t = [], c, n, k;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF, i;
    for (i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  /** files: [{name, data:String|Uint8Array}] → Uint8Array zip */
  function makeZip(files) {
    function u8(data) {
      /* тур 38 (фикс по внешнему ревью): текстовые файлы — UTF-8: кириллица в
         program.pyde / README / .txt раньше ломалась (charCode & 0xFF обрезал
         коды >255). Бинарные ассеты должны передаваться как Uint8Array
         (assetFiles теперь так и делает). */
      if (typeof data === 'string') return utf8(data);
      return data;
    }
    // TextEncoder может отсутствовать (IE11 и старые браузеры) — ручной UTF-8 fallback (аудит 3.1)
    var enc = null;
    try { if (typeof TextEncoder !== 'undefined') enc = new TextEncoder(); } catch (eTE) {}
    function utf8(s) {
      if (enc) return enc.encode(s);
      var s2 = unescape(encodeURIComponent(s));
      var a = new Uint8Array(s2.length);
      for (var i = 0; i < s2.length; i++) a[i] = s2.charCodeAt(i) & 0xFF;
      return a;
    }
    var parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var data = u8(f.data), nameB = utf8(f.name), crc = crc32(data);
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);           // version needed
      lh.setUint16(6, 0x0800, true);       // UTF-8 names
      lh.setUint16(8, 0, true);            // store
      lh.setUint16(10, 0, true); lh.setUint16(12, 0x2821, true); // time/date (фикс.)
      lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true);
      lh.setUint32(22, data.length, true);
      lh.setUint16(26, nameB.length, true);
      lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), nameB, data);
      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, 0, true); ch.setUint16(14, 0x2821, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, nameB.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), nameB);
      offset += 30 + nameB.length + data.length;
    });
    var centralSize = central.reduce(function (s, p) { return s + p.length; }, 0);
    var eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(8, files.length, true);
    eocd.setUint16(10, files.length, true);
    eocd.setUint32(12, centralSize, true);
    eocd.setUint32(16, offset, true);
    var total = offset + centralSize + 22;
    var out = new Uint8Array(total), pos = 0;
    parts.concat(central, [new Uint8Array(eocd.buffer)]).forEach(function (p) {
      out.set(p, pos); pos += p.length;
    });
    return out;
  }

  /* ---------- Скачивание файла (с fallback-ами для sandbox) ---------- */
  function download(name, mime, data) {
    try {
      var blob = (data instanceof Blob) ? data : new Blob([data], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = el('a', { href: url, download: name });
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
      return true;
    } catch (e) { return false; }
  }
  /** Копирование в буфер: пробует navigator.clipboard, затем execCommand, затем textarea */
  function copyText(text) {
    return new Promise(function (resolve) {
      var fallback = function () {
        try {
          var ta = el('textarea', { style: { position: 'fixed', opacity: '0' } });
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          var ok = document.execCommand('copy');
          document.body.removeChild(ta);
          resolve(ok);
        } catch (e) { resolve(false); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, fallback);
      } else fallback();
    });
  }
  function fmtTime(ms) {
    if (ms < 1000) return ms + ' мс';
    return (ms / 1000).toFixed(2) + ' с';
  }
  function nowStamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  IDE.utils = {
    el: el, qs: qs, qsa: qsa, esc: esc, jsStr: jsStr,
    debounce: debounce, clamp: clamp,
    b64: B64, crc32: crc32, makeZip: makeZip,
    download: download, copyText: copyText,
    fmtTime: fmtTime, nowStamp: nowStamp
  };
})();
