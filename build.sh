#!/usr/bin/env bash
# Concatenates src/app_head.html + src/module.js into public/index.html and syntax-checks the script.
set -e
cd "$(dirname "$0")"
python3 - <<'PY'
a = open('src/app_head.html').read(); m = open('src/module.js').read()
open('public/index.html', 'w').write(a + m + "\n</script>\n</body>\n</html>\n")
PY
python3 - <<'PY'
h = open('public/index.html').read()
open('/tmp/check.js', 'w').write(h[h.index('<script>')+8:h.rindex('</script>')])
PY
node --check /tmp/check.js && echo "SYNTAX OK"
