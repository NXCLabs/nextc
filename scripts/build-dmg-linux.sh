#!/usr/bin/env bash
# Builds macOS .dmg installers on Linux (no macOS needed): ISO9660 volume via genisoimage, wrapped into a compressed
# UDIF .dmg by libdmg-hfsplus' `dmg` tool. Expects release/mac and release/mac-arm64 (from `electron-builder --mac --dir`),
# already ad-hoc signed with rcodesign. On a Mac, use `npm run dist:mac` instead for a standard DMG.
# Needs: genisoimage, and the `dmg` binary (set DMG_TOOL, default /tmp/tools/libdmg-hfsplus-master/dmg/dmg)
set -euo pipefail
VERSION=$(node -p "require('./package.json').version")
DMG_TOOL=${DMG_TOOL:-/tmp/tools/libdmg-hfsplus-master/dmg/dmg}
for pair in "x64:mac" "arm64:mac-arm64"; do
  arch=${pair%%:*}; dir=${pair##*:}
  [ -d "release/$dir/NextC.app" ] || { echo "skip $arch"; continue; }
  stage=/tmp/dmgstage-$arch; rm -rf "$stage"; mkdir -p "$stage"
  cp -a "release/$dir/NextC.app" "$stage/"
  ln -s /Applications "$stage/Applications"
  genisoimage -no-cache-inodes -D -l -probe -V "NextC $VERSION" -no-pad -r -dir-mode 0755 -apple -o "/tmp/nextc-$arch.iso" "$stage" 2>&1 | tail -2
  "$DMG_TOOL" dmg "/tmp/nextc-$arch.iso" "release/NextC-$VERSION-$arch.dmg"
  rm -rf "$stage" "/tmp/nextc-$arch.iso"
  echo "built release/NextC-$VERSION-$arch.dmg"
done
