#!/usr/bin/env bash
# Joins src/app_head.html + every src/js/NN_*.js (in number order) into public/index.html and syntax-checks the script.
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
def build(h, out):
    script = h[h.index('<script>')+8:h.rindex('</script>')]
    assert '</script' not in script.lower() and h.count('__SCRIPT_SHA256__') == 1, out + ': the script or its policy line is broken'
    bad = re.findall(r"""[\s"'`]on(?:click|load|error|focus|blur|input|change|submit|key\w+|mouse\w+|touch\w+|pointer\w+|toggle)=["'][^"']*""", h)
    if bad: sys.exit('Code written into the HTML (onclick="…" and similar) is blocked by the security policy; use addEventListener: ' + '; '.join(b.strip() for b in bad))
    open(out, 'w').write(h.replace('__SCRIPT_SHA256__', 'sha256-' + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()))
build(a + m + "\n</script>\n</body>\n</html>\n", 'public/index.html')
build(open('src/night.html').read(), 'public/night.html')
PY
python3 - <<'PY'
for n in ('index', 'night'):
    h = open('public/%s.html' % n).read()
    open('/tmp/check_%s.js' % n, 'w').write(h[h.index('<script>')+8:h.rindex('</script>')])
PY
node --check /tmp/check_index.js && node --check /tmp/check_night.js && echo "SYNTAX OK"
