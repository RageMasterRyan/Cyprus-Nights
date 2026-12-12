#!/usr/bin/env bash
# Joins src/app_head.html + every src/js/NN_*.js (in number order) into public/index.html and syntax-checks the script.
# The JS files are one script split by theme: order matters, keep the number prefixes.
set -e
cd "$(dirname "$0")"
python3 - <<'PY'
import glob
a = open('src/app_head.html').read()
m = ''.join(open(f).read() for f in sorted(glob.glob('src/js/[0-9][0-9]_*.js')))
open('public/index.html', 'w').write(a + m + "\n</script>\n</body>\n</html>\n")
PY
python3 - <<'PY'
h = open('public/index.html').read()
open('/tmp/check.js', 'w').write(h[h.index('<script>')+8:h.rindex('</script>')])
PY
node --check /tmp/check.js && echo "SYNTAX OK"
