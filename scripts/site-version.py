"""Puts a short hash of each script and stylesheet in the links to it, so browsers never mix an old file with a new page. Run before publishing the site."""
import re, glob, hashlib, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../site'))
def tag(m):
    return f'{m[1]}="{m[2]}?v={hashlib.sha256(open(m[2], "rb").read()).hexdigest()[:8]}"' if os.path.exists(m[2]) else m[0]
for f in glob.glob('*.html'):
    s = open(f).read(); t = re.sub(r'(href|src|srcset)="([\w/-]+\.(?:css|js|webp))(?:\?v=\w+)?"', tag, s)
    v = lambda n: hashlib.sha256(open(n, 'rb').read()).hexdigest()[:8]
    t = re.sub(r'srcset="[^"]+"', lambda m: re.sub(r'(img/[\w-]+\.webp)(?:\?v=\w+)?', lambda k: f'{k[1]}?v={v(k[1])}', m[0]), t)
    if t != s: open(f, 'w').write(t)
