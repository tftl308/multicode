#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Сборка МультиКод IDE: src/template.html + style.css + все JS-модули.

Режимы (тур 31, задание 13):
  python3 build.py          → --prod (по умолчанию): единый автономный index.html
                              (offline, без сервера и зависимостей);
  python3 build.py --prod   → то же;
  python3 build.py --dev    → index.dev.html: тот же единый файл, но каждый
                              модуль — отдельный <script> со ВСТРОЕННОЙ картой
                              источников (data-URI source map, identity-маппинг
                              на src/NN-*.js). В DevTools каждый модуль виден
                              отдельным файлом с исходными именами и номерами
                              строк; sourcesContent вшит — карта самодостаточна.

Коды модулей в dev не экранируются и не меняются (identity) — номера строк
совпадают с src/-файлами один в один.
"""
import base64
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / 'src'

import re as _re


def css_fallbacks(css):
    """Легаси-фолбэки: перед ЛЮБОЙ декларацией с var(--) вставляем ту же декларацию
    с литеральными значениями из :root (тёмная тема — базовая). IE11 не понимает
    var() и возьмёт предыдущую строку; современные браузеры — var()-строку."""
    root = {}
    m = _re.search(r':root\s*\{([^}]*)\}', css)
    if m:
        for decl in m.group(1).split(';'):
            if ':' in decl:
                k, v = decl.split(':', 1)
                if k.strip().startswith('--'):
                    root[k.strip()] = v.strip()

    def var_sub(val):
        return _re.sub(r'var\(--[a-zA-Z0-9-]+\)', lambda vm: root.get(vm.group(0)[4:-1], ''), val)

    out = []
    for line in css.split('\n'):
        if 'var(--' in line and ':' in line and not line.strip().startswith('--'):
            # декларация (или несколько через ;) — строим фолбэк-строку
            fb = var_sub(line)
            if fb != line:
                out.append(fb)
        out.append(line)
    return '\n'.join(out)


def module_source_map(name, code):
    """Identity source map одного модуля (data-URI): строки бандла 1:1 → src/файл.
    v3: первый сегмент AAAA (0;0;0;0), далее AACA (+1 строка источника)."""
    n_lines = code.count('\n') + 1
    # строка 0 → строка 0 источника (AAAA), каждая следующая — +1 строка (AACA)
    mappings = 'AAAA' + ';AACA' * (n_lines - 1) if n_lines > 1 else 'AAAA'
    mp = {
        'version': 3,
        'file': name,
        'sources': ['src/' + name],
        'sourcesContent': [code],
        'names': [],
        'mappings': mappings.rstrip(';'),
    }
    payload = json.dumps(mp, ensure_ascii=False, separators=(',', ':'))
    return 'data:application/json;charset=utf-8;base64,' + \
        base64.b64encode(payload.encode('utf8')).decode('ascii')


def build_prod():
    template = (SRC / 'template.html').read_text(encoding='utf8')
    css = css_fallbacks((SRC / 'style.css').read_text(encoding='utf8'))
    js_files = sorted(SRC.glob('[0-9][0-9]-*.js'))
    js_parts = []
    total = 0
    for f in js_files:
        code = f.read_text(encoding='utf8')
        # избегаем случайного закрытия тега </script> внутри кода
        code = code.replace('</script>', '<\\/script>')
        js_parts.append(f'\n/* ═════════════════════════ {f.name} ═════════════════════════ */\n' + code)
        total += len(code)
        print(f'  + {f.name:<24} {len(code):>7} байт')
    js = '\n'.join(js_parts)
    html = template.replace('/*__CSS__*/', css).replace('/*__JS__*/', js).replace('/*__BLOCKLY__*/', '')
    out = ROOT / 'index.html'
    out.write_text(html, encoding='utf8')
    print(f'\nГотово: {out} ({out.stat().st_size/1024:.1f} КБ, JS {total/1024:.1f} КБ, модулей: {len(js_files)})')


def build_dev():
    template = (SRC / 'template.html').read_text(encoding='utf8')
    css = (SRC / 'style.css').read_text(encoding='utf8')   # без IE-фолбэков — чистый исходный CSS
    js_files = sorted(SRC.glob('[0-9][0-9]-*.js'))
    blocks = []
    total = 0
    for f in js_files:
        code = f.read_text(encoding='utf8')
        if '</script' in code:
            # identity-карта не переживёт экранирование — таких модулей нет, но проверим
            raise SystemExit(f'ОШИБКА: {f.name} содержит "</script" — экранируйте вручную')
        blocks.append(
            # код начинается СРАЗУ после <script> — строка 0 скрипта = строка 0
            # исходника (identity-маппинг 1:1, без сдвигов на баннеры)
            '<script>'
            + code.rstrip('\n') + '\n'
            '//# sourceMappingURL=' + module_source_map(f.name, code) + '\n'
            '</script>'
        )
        total += len(code)
        print(f'  + {f.name:<24} {len(code):>7} байт → отдельный <script> с картой')
    js = '</script>\n' + '\n'.join(blocks) + '\n<script>'   # шаблон: <script> /*__JS__*/ </script>
    banner = ('/* DEV-СБОРКА (build.py --dev): каждый модуль — отдельный <script> со встроенной\n'
              '   source map (identity, sourcesContent вшит). DevTools покажет src/NN-*.js\n'
              '   с исходными номерами строк. Для релиза: python3 build.py --prod → index.html */\n')
    html = template.replace('/*__CSS__*/', banner + css).replace('/*__JS__*/', js).replace('/*__BLOCKLY__*/', '')
    out = ROOT / 'index.dev.html'
    out.write_text(html, encoding='utf8')
    print(f'\nГотово: {out} ({out.stat().st_size/1024:.1f} КБ, JS {total/1024:.1f} КБ, '
          f'модулей: {len(js_files)}, карт: {len(js_files)})')


def main():
    mode = 'prod'
    args = [a for a in sys.argv[1:] if a.startswith('--')]
    if '--dev' in args:
        mode = 'dev'
    elif '--prod' in args:
        mode = 'prod'
    elif args:
        raise SystemExit(f'Неизвестный флаг: {args[0]}\nИспользование: python3 build.py [--dev|--prod]')
    unknown = [a for a in sys.argv[1:] if not a.startswith('--')]
    if unknown:
        raise SystemExit(f'Лишние аргументы: {unknown}\nИспользование: python3 build.py [--dev|--prod]')
    print(f'Режим: {mode}' + (' (по умолчанию — единый автономный index.html)' if mode == 'prod' and len(args) == 0 else ''))
    if mode == 'dev':
        build_dev()
    else:
        build_prod()


if __name__ == '__main__':
    main()
