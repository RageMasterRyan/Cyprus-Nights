#!/usr/bin/env bash
# Publishes the signed Android app as a GitHub Release and points "Get the app" at it (public/app/latest.json).
# Run from the repo root after `cd mobile/android && ./gradlew assembleRelease`, BEFORE pushing, so the download
# exists by the time the website says it does. The APK is not kept in the repo any more (it was 10 MB per version).
# Usage: tools/release_apk.sh            (reads the version from the built APK)
set -euo pipefail
REPO=RageMasterRyan/Cyprus-Nights
APK=mobile/android/app/build/outputs/apk/release/app-release.apk
BT=$(ls -d ~/android-sdk/build-tools/* | tail -1)
info=$("$BT/aapt" dump badging "$APK" | grep -m1 "^package:" || true)  # grep -m1, not head: head makes aapt fail under pipefail
code=$(sed -E "s/.*versionCode='([0-9]+)'.*/\1/" <<<"$info"); name=$(sed -E "s/.*versionName='([^']+)'.*/\1/" <<<"$info")
tag="app-$(tr ' ' '-' <<<"$name")"
"$BT/apksigner" verify "$APK"   # refuses to publish an unsigned or broken file
id=$(gh api "repos/$REPO/releases/tags/$tag" -q .id 2>/dev/null || true)
[[ "$id" =~ ^[0-9]+$ ]] || id=""   # a missing release answers with an error message, not a number
if [ -z "$id" ]; then
  id=$(gh api "repos/$REPO/releases" -f tag_name="$tag" -f target_commitish=main -f name="Cyprus Nights app $name" \
       -f body="Android app version $name (build $code). Install from https://cyprusnights.com (Menu, Get the app)." -q .id)
fi
gh api "repos/$REPO/releases/$id/assets" -q '.[]|select(.name=="cyprus-nights.apk")|.id' | while read a; do gh api -X DELETE "repos/$REPO/releases/assets/$a"; done
curl -sf -X POST -H "Authorization: Bearer $(gh auth token)" -H "Content-Type: application/vnd.android.package-archive" \
  --data-binary @"$APK" "https://uploads.github.com/repos/$REPO/releases/$id/assets?name=cyprus-nights.apk" >/dev/null
url="https://github.com/$REPO/releases/download/$tag/cyprus-nights.apk"
curl -sfIL "$url" >/dev/null && echo "download works: $url"
mb=$(python3 -c "import os;print(round(os.path.getsize('$APK')/1e6,1))")
printf '{"versionCode":%s,"versionName":"%s","url":"%s","size":"%s MB"}\n' "$code" "$name" "$url" "$mb" > public/app/latest.json
cat public/app/latest.json
