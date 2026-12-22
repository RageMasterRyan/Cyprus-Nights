#!/usr/bin/env bash
# Joins src/app_head.html + every src/js/NN_*.js (in number order) into public/index.html and syntax-checks the script.
# The JS files are one script split by theme: order matters, keep the number prefixes.
# The page's security policy (Content-Security-Policy in src/app_head.html) only lets this exact script run, so its SHA-256
# fingerprint is worked out here. Never edit public/index.html by hand: the fingerprint wouldn't match and the app wouldn't start.
set -e
cd "$(dirname "$0")"
python3 - <<'PY'
import base64, glob, hashlib, re, sys
a = open('src/app_head.html').read()
m = ''.join(open(f).read() for f in sorted(glob.glob('src/js/[0-9][0-9]_*.js')))
h = a + m + "\n</script>\n</body>\n</html>\n"
script = h[h.index('<script>')+8:h.rindex('</script>')]
assert '</script' not in script.lower() and h.count('__SCRIPT_SHA256__') == 1, 'the app script or its policy line is broken'
bad = re.findall(r"""[\s"'`]on(?:click|load|error|focus|blur|input|change|submit|key\w+|mouse\w+|touch\w+|pointer\w+|toggle)=["'][^"']*""", h)
if bad: sys.exit('Code written into the HTML (onclick="…" and similar) is blocked by the security policy; use addEventListener: ' + '; '.join(b.strip() for b in bad))
h = h.replace('__SCRIPT_SHA256__', 'sha256-' + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode())
open('public/index.html', 'w').write(h)
PY
python3 - <<'PY'
h = open('public/index.html').read()
open('/tmp/check.js', 'w').write(h[h.index('<script>')+8:h.rindex('</script>')])
PY
node --check /tmp/check.js && echo "SYNTAX OK"
