"""claude.ai Artifact 公開用の一式を作る。

使い方: python3 meishi/tools/build_artifact.py <出力先ディレクトリ>
  - meishi/index.html から <html>/<head>/<body> の外枠を外したページ（外枠は公開時に付与される）
  - 端末内OCRを外部通信なしで動かすための Tesseract.js 一式（vendor/tesseract/）
    * 公開先は .gz を配信できないため、辞書は base64 テキストで同梱し、
      worker.min.js の先頭に「*.traineddata.gz の要求を .b64.txt から読む」処理を足す
npm が使える環境で実行すること（npm pack で各パッケージを取得する）。
"""
import base64, os, re, shutil, subprocess, sys, tarfile, tempfile

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PKGS = {'tesseract.js@6.0.1': 'tjs', 'tesseract.js-core@6.0.0': 'core',
        '@tesseract.js-data/jpn@1.0.0': 'jpn', '@tesseract.js-data/eng@1.0.0': 'eng'}
SHIM = r'''/* 名刺CRM: 配信できない .gz の代わりに base64 テキスト版の辞書を読む */
(function(){var f=self.fetch.bind(self);self.fetch=function(u,o){var s=String(u&&u.url||u);if(/\.traineddata\.gz$/.test(s)){return f(s+'.b64.txt',o).then(function(r){if(!r.ok)return r;return r.text().then(function(t){var b=atob(t.trim()),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return new Response(a,{status:200});});});}return f(u,o);};})();
'''

def main(out):
    tmp = tempfile.mkdtemp()
    pk = {}
    for spec, key in PKGS.items():
        name = subprocess.check_output(['npm', 'pack', spec, '--silent'], cwd=tmp, text=True).strip().split('\n')[-1]
        d = os.path.join(tmp, key); os.makedirs(d)
        with tarfile.open(os.path.join(tmp, name)) as t: t.extractall(d, filter="data")
        pk[key] = os.path.join(d, 'package')
    v = os.path.join(out, 'vendor', 'tesseract')
    os.makedirs(os.path.join(v, 'core'), exist_ok=True); os.makedirs(os.path.join(v, 'lang'), exist_ok=True)
    s = open(os.path.join(SRC, 'index.html'), encoding='utf-8').read()
    head = s[s.index('<head>') + 6:s.index('</head>')]
    body = s[s.index('<body>') + 6:s.rindex('</body>')]
    lines = [l for l in head.strip().split('\n') if not re.match(r'\s*<meta (charset|name="viewport")', l) and 'manifest' not in l and 'apple-' not in l]
    head = '\n'.join(lines); title = re.search(r'<title>.*?</title>', head).group(0); head = head.replace(title, '', 1)
    open(os.path.join(out, 'index.html'), 'w', encoding='utf-8').write(title + '\n' + head.strip() + '\n' + body.strip() + '\n')
    shutil.copy(os.path.join(SRC, 'icon.svg'), os.path.join(out, 'icon.svg'))
    open(os.path.join(v, 'worker.min.js'), 'w', encoding='utf-8').write(SHIM + open(os.path.join(pk['tjs'], 'dist', 'worker.min.js'), encoding='utf-8').read())
    for f in ['tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js']:
        shutil.copy(os.path.join(pk['core'], f), os.path.join(v, 'core', f))
    for lang in ['jpn', 'eng']:
        raw = open(os.path.join(pk[lang], '4.0.0_best_int', f'{lang}.traineddata.gz'), 'rb').read()
        open(os.path.join(v, 'lang', f'{lang}.traineddata.gz.b64.txt'), 'w').write(base64.b64encode(raw).decode())
    shutil.rmtree(tmp)
    print('built:', out)

if __name__ == '__main__':
    main(os.path.abspath(sys.argv[1]))
