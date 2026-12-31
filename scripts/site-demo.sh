#!/bin/bash
# Builds site/pose.js, the character on the home page that can be posed, from the app's own rig code.
set -e; cd "$(dirname "$0")/.."; ES=${ESBUILD:-npx --yes esbuild}; S=$(mktemp -d); mkdir -p $S/renderer/js $S/site-src; cp renderer/js/{bones,skin,solve,util}.js $S/renderer/js; cp site-src/pose.js $S/site-src; sed "s#../renderer/js/util.js#./util.js#" site-src/raster.js > $S/renderer/js/raster.js
$ES $S/site-src/pose.js --bundle --minify --format=iife --target=es2020 --outfile=site/pose.js; rm -r $S
