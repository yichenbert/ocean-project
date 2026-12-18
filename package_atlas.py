"""Package a self-contained HTML and a separate Python edition, using stdlib only."""
import argparse
from base64 import b64encode
from gzip import compress
import hashlib
import json
from pathlib import Path
import re
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
CELLS = 1440 * 720
DOCS = ('server.py', 'update.py', 'package_atlas.py', 'README.md', '技术报告.md')


def forecast_files(web, metadata):
    """Include only the active cycle. Do not silently ship corrupt or stale grids."""
    frames = metadata.get('frames', [metadata])
    if not frames or metadata['file'] not in {f['file'] for f in frames}:
        raise ValueError('默认预报不在目录内')
    files = {}
    for frame in frames:
        for key, hash_key, stride in [('file', 'sha256', 6), ('salt', 'saltSha256', 2)]:
            if key == 'salt' and not frame.get(key):
                continue
            name = frame[key]
            if not re.fullmatch(r'[a-zA-Z0-9_.-]+\.bin', name) or (web / name).is_symlink():
                raise ValueError(f'无效的网格文件名 {name}')
            raw = (web / name).read_bytes()
            if len(raw) != CELLS * stride:
                raise ValueError(f'{name} 长度有误')
            if hash_key in frame and hashlib.sha256(raw).hexdigest() != frame[hash_key]:
                raise ValueError(f'{name} 校验失败')
            files[name] = stride
    return files


def packed_grid(raw, stride):
    # Group like bytes (U low, U high, V low, ...) before gzip. No precision loss.
    shuffled = b''.join(raw[offset::stride] for offset in range(stride))
    return compress(shuffled, compresslevel=6, mtime=0)


def base64(raw):
    return b64encode(raw).decode('ascii')


def module_urls(web):
    # Data URL modules have no relative base. Each local import becomes a bare
    # module specifier that resolves via the document's import map.
    imports = {}
    pattern = r"""(\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"])\./([\w.-]+\.js)\2"""
    for file in sorted(web.glob('*.js')):
        source = file.read_text(encoding='utf-8')

        def specifier(match):
            name = match[3]
            if not (web / name).is_file():
                raise FileNotFoundError(name)
            return match[1] + match[2] + 'atlas/' + name + match[2]

        code = re.sub(pattern, specifier, source)
        imports['atlas/' + file.name] = 'data:text/javascript;base64,' + base64(code.encode())
    return imports


def write_portable(target, metadata_bytes, files):
    def svg_resource(name):
        return 'data:image/svg+xml;base64,' + base64((WEB / name).read_bytes())

    html = (WEB / 'index.html').read_text(encoding='utf-8')
    html = html.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-portable>')
    html = re.sub(r'<link rel="(?:modulepreload|preload)"[^>]*>', '', html)
    html = html.replace('"logo.svg"', '"' + svg_resource('logo.svg') + '"')
    css = (WEB / 'style.css').read_text(encoding='utf-8')
    css = re.sub(r'url\((icons/[\w.-]+\.svg)\)', lambda m: 'url(' + svg_resource(m[1]) + ')', css)
    html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '</style>')
    imports = json.dumps({'imports': module_urls(WEB)}, separators=(',', ':'))
    html = html.replace('<script type="module" src="app.js"></script>',
                        '<script type="importmap">' + imports + '</script>')
    if 'src="app.js"' in html or 'rel="modulepreload"' in html:
        raise ValueError('HTML 入口已变更，需检查打包规则')

    with target.open('w', encoding='utf-8', newline='\n') as out:
        out.write(html.split('</body>')[0])

        def embed(name, raw, stride=0):
            args = f' data-stride="{stride}"' if stride else ''
            out.write(f'<script type="application/octet-stream" id="asset:{name}"{args}>')
            out.write(base64(raw))
            out.write('</script>\n')

        embed('meta.json', metadata_bytes)
        embed('land.png', (WEB / 'land.png').read_bytes())
        for icon in sorted((WEB / 'icons').glob('*.svg')):
            embed('icons/' + icon.name, icon.read_bytes())
        for name, stride in files.items():
            embed(name, packed_grid((WEB / name).read_bytes(), stride), stride)
        for license_file in ('three.LICENSE', 'icons/LICENSE'):
            text = (WEB / license_file).read_text(encoding='utf-8')
            out.write('<script type="text/plain" data-license="' + license_file + '">\n' + text + '</script>\n')
        out.write("""<script type="module">
import('atlas/app.js').catch(() => {
  document.getElementById('loading')?.remove()
  document.getElementById('failure').hidden = false
  document.getElementById('reason').textContent = '无法启动离线版。请用新版浏览器重新打开，或解压服务版运行。'
})
</script>
</body>
</html>
""")


def write_archive(target, metadata_bytes, files):
    sources = ['index.html', 'style.css', 'land.png', 'logo.svg', 'three.LICENSE', 'icons/LICENSE']
    sources.extend(p.name for p in sorted(WEB.glob('*.js')))
    sources.extend('icons/' + p.name for p in sorted((WEB / 'icons').glob('*.svg')))
    with ZipFile(target, 'w', ZIP_DEFLATED, compresslevel=6) as archive:
        for name in DOCS:
            archive.write(ROOT / name, name)
        for name in sources + list(files):
            archive.write(WEB / name, 'web/' + name)
        archive.writestr('web/meta.json', metadata_bytes)


def build(output):
    metadata_bytes = (WEB / 'meta.json').read_bytes()
    files = forecast_files(WEB, json.loads(metadata_bytes))
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        html = Path(tmp) / 'OceanAtlas.html'
        archive = Path(tmp) / 'OceanAtlas.zip'
        write_portable(html, metadata_bytes, files)
        write_archive(archive, metadata_bytes, files)
        for item in (html, archive):
            size = item.stat().st_size / (1024 ** 2)
            path = item.replace(output / item.name)
            print(f'{path}  {size:.1f} MiB')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='生成单文件离线版和本地服务版。')
    parser.add_argument('--output', type=Path, default=ROOT / 'dist')
    build(parser.parse_args().output)
