#!/usr/bin/env bash
# Renders the app's icons into public/ from the SVGs here. Run from packages/web after changing them:
#   nix shell nixpkgs#librsvg -c icons/render.sh
set -euo pipefail
for size in 192 512; do
  rsvg-convert -w "$size" -h "$size" icons/icon.svg -o "public/icon-$size.png"
  rsvg-convert -w "$size" -h "$size" icons/icon-maskable.svg -o "public/icon-maskable-$size.png"
done
