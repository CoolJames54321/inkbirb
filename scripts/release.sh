#!/bin/bash
# Builds dist/release: app-<version>.asar and latest.json. Pass --full to also build the installer and portable app.
set -e; cd "$(dirname "$0")/.."; NOTES="$1"; V=$(node -p "require('./package.json').version"); OUT=dist/release
rm -rf dist; if [ "$2" = "--full" ]; then npx electron-builder --win portable --publish never; else npx electron-builder --win dir --publish never; fi
mkdir -p $OUT; cp dist/win-unpacked/resources/app.asar $OUT/app-$V.asar
if [ "$2" = "--full" ]; then rm -f dist/win-unpacked/resources/elevate.exe; N=$(ls -d ~/.cache/electron-builder/nsis-3.0.4.1/nsis-*/ | head -1); (cd build; NSISDIR=$N "$N/linux/makensis" -V2 installer.nsi); cp "dist/Inkreel Setup.exe" $OUT/Inkreel.Setup.exe; cp "dist/Inkreel Portable.exe" $OUT/Inkreel.Portable.exe; fi
SHELL_V=$(grep -oP 'const SHELL = \K\d+' main/boot.js) V=$V NOTES="$NOTES" OUT=$OUT node -e '
const fs=require("fs"),c=require("crypto"),{V,NOTES,OUT,SHELL_V}=process.env,f=`app-${V}.asar`,d=fs.readFileSync(`${OUT}/${f}`);
fs.writeFileSync(`${OUT}/latest.json`,JSON.stringify({version:V,file:`https://github.com/CoolJames54321/inkreel/releases/download/v${V}/${f}`,size:d.length,sha256:c.createHash("sha256").update(d).digest("hex"),shell:+SHELL_V,notes:NOTES},null,1))'
ls -la $OUT
