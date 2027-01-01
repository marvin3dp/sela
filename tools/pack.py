"""Create the offline demo and the Chrome extension ZIP. Python standard library only.

Desktop installers are built separately by Tauri (`cargo tauri build` / CI);
this script deliberately packages only the browser extension and its offline
preview so end users no longer need Node.js or the retired Node connector.
"""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / 'extension'
TOOLS = ROOT / 'tools'


def content(path):
    return path.read_text(encoding='utf-8')


def uri(path, mime):
    data = base64.b64encode(path.read_bytes()).decode('ascii')
    return f'data:{mime};base64,{data}'


def js(filename):
    body = content(EXT / filename)
    body = re.sub(r'^import [^\n]+;\n', '', body, flags=re.MULTILINE)
    return re.sub(r'^export ', '', body, flags=re.MULTILINE)


def pic_ref(pic):
    return f'media/{pic}' if pic in ('face', 'studio') else f'assets/{pic}'

def demo():
    template = content(EXT / 'panel.html')
    code = template.split('<body>')[1].split('<script')[0]
    prefix, _, suffix = code.partition('<main id="panel"')
    main, _, dialogs = suffix.partition('</main>')
    main = '<main id="panel"' + main + '''<div id="finished" hidden><img src="assets/sela.svg" alt=""><h2>Demo selesai</h2><p>Untuk menerjemahkan siaran sungguhan, ikuti panduan instalasi Sela.</p><button id="replay" class="primary">Putar ulang</button></div></main>'''
    layout = content(TOOLS / 'viewer.html').replace('<!--PANEL-->', main)
    layout = layout.replace('{{EXT_VERSION}}', json.loads(content(EXT / 'manifest.json'))['version'])
    styles = content(EXT / 'panel.css') + '\n' + content(TOOLS / 'viewer.css')
    styles = styles.replace('assets/dm-sans.woff2', uri(EXT / 'assets/dm-sans.woff2', 'font/woff2'))
    styles = styles.replace('assets/lora.ttf', uri(EXT / 'assets/lora.ttf', 'font/ttf'))
    styles = styles.replace('assets/noto-thai.woff2', uri(EXT / 'assets/noto-thai.woff2', 'font/woff2'))
    badge = uri(EXT / 'assets/sela.svg', 'image/svg+xml')
    body = (prefix + layout + dialogs).replace('assets/sela.svg', badge)
    js_inline = '\n'.join([js('i18n.js'), js('shared.js'), js('motion.js'), js('flags.js'), js('captions.js'), js('feed.js'), js('scroll.js'), js('demo.js'), content(TOOLS / 'viewer.js'), js('panel.js')])
    # The offline page has no Session, capture, connector, imports, remote fonts or API use.
    for pattern, replacement in [
        (r'const session = preview \? null : new Session\(\{ emit: receive \}\);', 'const session = null;'),
        (r"const preview = document\.body\.hasAttribute\('data-preview'\);", 'const preview = true;'),
    ]:
        js_inline, count = re.subn(pattern, replacement, js_inline)
        if count != 1:
            raise ValueError(f'Demo rewrite matched {count} times: {pattern}')
    for pic in ('face', 'studio', 'yuki', 'minji', 'theo'):
        ref = f'{pic_ref(pic)}.jpg'
        raw = uri(EXT / 'assets' / f'{pic}.jpg', 'image/jpeg')
        body = body.replace(ref, raw)
        js_inline = js_inline.replace(ref, raw)
    return f'''<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sela · Demo penerjemah LIVE</title>
<link rel="icon" href="{badge}">
<style>{styles}</style></head>
<body data-preview>{body}
<script>"use strict";(()=>{{{js_inline}}})();</script>
<!-- Bundled typefaces, standalone licenses:
{content(EXT / 'assets/DM-Sans-OFL.txt')}
{content(EXT / 'assets/Lora-OFL.txt')}
{content(EXT / 'assets/Noto-Thai-OFL.txt')}
--></body></html>'''


def inputs():
    fixed = ['README.md', 'LICENSE-MIT', 'LICENSE-APACHE', 'docs/installation.md', 'docs/extension.md', 'docs/quickstart.md', 'docs/troubleshooting.md', 'docs/faq.md', 'docs/CHANGELOG.md']
    patterns = [
        'extension/*.html', 'extension/*.css', 'extension/*.json', 'extension/*.js',
        'extension/_locales/*/messages.json',
        'extension/assets/*.png', 'extension/assets/*.jpg', 'extension/assets/*.woff2',
        'extension/assets/*.ttf', 'extension/assets/*.svg', 'extension/assets/*.txt',
    ]
    files = {ROOT / name for name in fixed}
    for pattern in patterns:
        files.update(ROOT.glob(pattern))
    # Sort by the POSIX relative name so zip entry order (and the SHA) is the
    # same on Windows and POSIX (Path ordering is platform-specific).
    for file in sorted(files, key=lambda f: f.relative_to(ROOT).as_posix()):
        if not file.is_file():
            raise ValueError(f'Missing required distribution file: {file}')
        rel = file.relative_to(ROOT)
        if file.is_symlink() or any(part.startswith('.') for part in rel.parts):
            raise ValueError(f'Unexpected file {file}')
        yield file, rel.as_posix()


TARGETS = ('chrome', 'edge')


def manifest_for(target):
    """Chrome ships its fixed public key; Edge Add-ons takes the same manifest
    without `key` (the store assigns the ID). Every other extension file is
    identical, and all Chromium browsers run the same chrome.* APIs."""
    if target == 'chrome':
        return (EXT / 'manifest.json').read_bytes()
    manifest = json.loads(content(EXT / 'manifest.json'))
    manifest.pop('key', None)
    return json.dumps(manifest, indent=2, ensure_ascii=False).encode('utf-8') + b'\n'


def pack(out, targets=TARGETS):
    out.mkdir(parents=True, exist_ok=True)
    version = json.loads(content(EXT / 'manifest.json'))['version']
    # Artifact names are lowercase and always carry the extension version —
    # there is no unversioned duplicate archive.
    page = out / 'sela-demo.html'
    # Path.write_text(newline=) needs Python 3.10+; macOS ships 3.9, so write bytes.
    page.write_bytes(demo().encode('utf-8'))
    print('Preview:', page)
    entries = list(inputs()) + [(page, page.name)]
    for target in targets:
        archive = out / f'sela-{target}-{version}.zip'
        with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as bundle:
            for file, rel in entries:
                data = (
                    manifest_for(target)
                    if rel == 'extension/manifest.json'
                    else file.read_bytes()
                )
                info = zipfile.ZipInfo('sela/' + rel, date_time=(2026, 12, 22, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                bundle.writestr(info, data, compresslevel=9)
        print('Package:', archive)
        print('SHA256:', hashlib.sha256(archive.read_bytes()).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=ROOT / 'out')
    parser.add_argument(
        '--targets',
        default=','.join(TARGETS),
        help='comma-separated Chromium build targets: ' + ', '.join(TARGETS),
    )
    args = parser.parse_args()
    chosen = [t.strip() for t in args.targets.split(',') if t.strip()]
    if not chosen or any(t not in TARGETS for t in chosen):
        parser.error('--targets must be a subset of: ' + ', '.join(TARGETS))
    pack(args.out, chosen)
