#!/usr/bin/env bash
# Joins src/app_head.html + src/early.js + every src/js/NN_*.js (in number order) into public/index.html and syntax-checks the script.
# The JS files are one script split by theme: order matters, keep the number prefixes.
# The page's security policy (Content-Security-Policy in src/app_head.html) only lets this exact script run, so its SHA-256
# fingerprint is worked out here. Never edit public/index.html by hand: the fingerprint wouldn't match and the app wouldn't start.
# The same goes for src/night.html (the page behind a "share my night" link), which becomes public/night.html.
set -e
cd "$(dirname "$0")"
python3 - <<'PY'
import base64, glob, hashlib, re, sys
a = open('src/app_head.html').read()
m = ''.join(open(f).read() for f in sorted(glob.glob('src/js/[0-9][0-9]_*.js')))
sha = lambda t: 'sha256-' + base64.b64encode(hashlib.sha256(t.encode()).digest()).decode()
def build(h, out):
    script = h[h.rindex('<script>\n')+8:h.rindex('</script>')]
    assert '</script' not in script.lower() and h.count('__SCRIPT_SHA256__') == 1, out + ': the script or its policy line is broken'
    bad = re.findall(r"""[\s"'`]on(?:click|load|error|focus|blur|input|change|submit|key\w+|mouse\w+|touch\w+|pointer\w+|toggle)=["'][^"']*""", h)
    if bad: sys.exit('Code written into the HTML (onclick="…" and similar) is blocked by the security policy; use addEventListener: ' + '; '.join(b.strip() for b in bad))
    open(out, 'w').write(h.replace('__SCRIPT_SHA256__', sha(script)))
# src/early.js: the small script that runs first, at the top of the page, with its own fingerprint
early = open('src/early.js').read()
assert '</script' not in early.lower() and a.count('__EARLY__') == a.count('__EARLY_SHA256__') == 1, 'src/early.js or its place in src/app_head.html is broken'
a = a.replace('__EARLY_SHA256__', sha(early)).replace('__EARLY__', '<script>' + early + '</script>')
build(a + m + "\n</script>\n</body>\n</html>\n", 'public/index.html')
build(open('src/night.html').read(), 'public/night.html')
PY
python3 - <<'PY'
for n in ('index', 'night'):
    h = open('public/%s.html' % n).read()
    open('/tmp/check_%s.js' % n, 'w').write((open('src/early.js').read() if n == 'index' else '') + h[h.rindex('<script>\n')+8:h.rindex('</script>')])
PY
node --check /tmp/check_index.js && node --check /tmp/check_night.js && echo "SYNTAX OK"
