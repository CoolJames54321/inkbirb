#!/bin/bash
# Usage: scripts/release.sh "What changed" [--full]
# Builds app-<version>.asar and latest.json and pushes them to the updates branch. --full also builds the installer.
set -e; cd "$(dirname "$0")/.."; NOTES="$1"; V=$(node -p "require('./package.json').version"); OUT=dist/release
rm -rf dist; npx electron-builder --win dir --publish never >/dev/null
mkdir -p $OUT; cp dist/win-unpacked/resources/app.asar $OUT/app-$V.asar; rm -f dist/win-unpacked/resources/elevate.exe
SHELL_V=$(grep -oP 'const SHELL = \K\d+' main/boot.js) V=$V NOTES="$NOTES" OUT=$OUT node -e '
const fs=require("fs"),c=require("crypto"),{V,NOTES,OUT,SHELL_V}=process.env,f=`app-${V}.asar`,d=fs.readFileSync(`${OUT}/${f}`);
fs.writeFileSync(`${OUT}/latest.json`,JSON.stringify({version:V,file:f,size:d.length,sha256:c.createHash("sha256").update(d).digest("hex"),shell:+SHELL_V,notes:NOTES},null,1))'
# No history, so the repository stays small. The previous update file is kept because GitHub can serve an old latest.json for 5 minutes.
W=$(mktemp -d); git fetch -q origin +refs/heads/updates:refs/remotes/origin/updates; P=$(git ls-tree --name-only origin/updates | grep '^app-' | grep -v "^app-$V.asar$" | sort -V | tail -1); [ -z "$P" ] || git show "origin/updates:$P" > "$W/$P"; cp $OUT/app-$V.asar $OUT/latest.json $W; export GIT_INDEX_FILE=$W/.index
(cd $W; git --git-dir="$OLDPWD/.git" --work-tree=. add -f app-*.asar latest.json); C=$(git commit-tree "$(git write-tree)" -m "[CF-Pages-Skip] Inkbirb $V"); unset GIT_INDEX_FILE; git push -f origin $C:refs/heads/updates; rm -rf $W
if [ "$2" = "--full" ]; then N=$(ls -d ~/.cache/electron-builder/nsis-3.0.4.1/nsis-*/ | head -1); (cd build; NSISDIR=$N "$N/linux/makensis" -V2 installer.nsi); fi
ls -la dist $OUT
