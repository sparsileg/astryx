#!/usr/bin/env bash
# Builds the Astryx User Guide from the Markdown chapters: the in-app HTML
# guide (src/help/astryx-guide.json, Issue #496), then the PDF.
# Needs pandoc (3.x); the PDF needs typst on the PATH too.
# Usage: ./build-guide.sh [output.pdf]   (default: build/astryx-guide.pdf)
#        ./build-guide.sh --html-only    (the in-app guide alone, no typst)
set -euo pipefail
cd "$(dirname "$0")"

# Chapters in reading order, one per line in chapters.txt
mapfile -t chapters < chapters.txt

version=$(grep -oP "APP_VERSION:\s*'\K[^']+" ../src/js/config.js)

# What the in-app guide is built from: the chapters in order, its filters,
# and which screenshots exist. tests/guide-json.test.js works out the same
# hash, so a guide not rebuilt after a chapter changes fails the tests
source_hash=$({ cat "${chapters[@]}" chapter-links.lua guide-json.lua; (cd ../src/help/images && LC_ALL=C ls -1 -- *.png); } \
    | sha256sum | cut -d' ' -f1)

# The chapters often start a list on the line after a paragraph, with no
# blank line between; --file-scope turns links between chapter files into
# links inside the guide
pandoc -f markdown+lists_without_preceding_blankline --file-scope --lua-filter chapter-links.lua \
    -t guide-json.lua -V source="$source_hash" -o ../src/help/astryx-guide.json "${chapters[@]}"
echo "Built src/help/astryx-guide.json"
[[ ${1:-} == --html-only ]] && exit 0

output=${1:-build/astryx-guide.pdf}
mkdir -p build "$(dirname "$output")"
pandoc -f markdown+lists_without_preceding_blankline --file-scope --lua-filter chapter-links.lua --lua-filter callouts.lua --lua-filter appendices.lua --template guide.typ -V version="$version" \
    -t typst -o build/astryx-guide.typ "${chapters[@]}"
# The root is the repository, so the PDF reads the screenshots from
# src/help/images, where the in-app guide does
typst compile --root .. --font-path fonts --ignore-system-fonts \
    build/astryx-guide.typ "$output"
echo "Built $output (version $version)"
