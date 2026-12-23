# Astryx task runner. `just` lists recipes.

default:
    @just --list

# Run every automated test
test: test-js test-rust

# Astronomy and planner tests under Node, once per timezone: the app must
# give the same answers wherever the computer running it is. The four zones
# run at once (Issue #275); each zone's output is printed in turn.
test-js:
    #!/usr/bin/env bash
    zones=(America/New_York UTC Australia/Sydney Asia/Kolkata)
    out=$(mktemp -d)
    trap 'rm -rf "$out"' EXIT
    for i in "${!zones[@]}"; do
        TZ=${zones[$i]} node --test --test-reporter=dot tests/*.test.js > "$out/$i" 2>&1 &
        pids[$i]=$!
    done
    failed=0
    for i in "${!zones[@]}"; do
        wait "${pids[$i]}" || failed=1
        echo "TZ=${zones[$i]}"
        cat "$out/$i"
    done
    exit $failed

# Re-record tests/snapshots/ after a deliberate change to a calculation
update-snapshots:
    UPDATE_SNAPSHOTS=1 node --test tests/*.test.js

# Rust tests: migrations, every command's database code, backup restore
test-rust:
    cd src-tauri && cargo test --lib

# Formatting, lints, and tests
check: fmt-check clippy test

# Compare the software Astryx is built from with its latest stable releases;
# the release workflow runs it first and stops if anything is out of date (Issue #519)
outdated:
    node tests/outdated.mjs

# Known security advisories in the Rust crates (needs: cargo install cargo-audit --locked)
audit:
    cd src-tauri && cargo audit

# Format all Rust code
fmt:
    cd src-tauri && cargo fmt

# Fail if Rust code is not formatted
fmt-check:
    cd src-tauri && cargo fmt --check

# Lint; warnings are errors
clippy:
    cd src-tauri && cargo clippy --all-targets -- -D warnings

# Serve the web build on port 1420 (also the Tauri devUrl)
serve:
    npx serve@14 src --listen 1420

# Run the desktop app in dev mode (starts the web server itself)
dev:
    cargo tauri dev

# Release exe only, no installers (src-tauri/target/release/)
build-exe:
    cargo tauri build --no-bundle

# Build the User Guide: the app's src/help/astryx-guide.json and the PDF,
# guide/build/astryx-guide.pdf (needs pandoc and typst)
guide:
    guide/build-guide.sh

# Build only the app's copy of the User Guide, src/help/astryx-guide.json (needs pandoc)
guide-html:
    guide/build-guide.sh --html-only

# Build the User Guide and replace the one astryx.tools serves (the user-guide
# release); the release workflow does this at each release (Issue #480)
guide-publish: guide
    gh release upload user-guide guide/build/astryx-guide.pdf --clobber

# Print the Target Database appendix's figures from the shipped database (Issue #417);
# paste them into guide/chapters/appendix-target-database.md after each database update
guide-stats:
    python3 guide/target-stats.py

# Headless-browser smoke test (Playwright is installed outside the repo)
ui-test:
    PLAYWRIGHT_DIR=$HOME/.local/share/astryx-playwright node tests/ui/smoke.mjs

# Behavior checks in headless Chromium, each in a fresh profile (optionally one issue's: just ui-checks 326)
ui-checks issue="":
    PLAYWRIGHT_DIR=$HOME/.local/share/astryx-playwright node tests/ui/checks.mjs {{issue}}

# Step through every tutorial in headless Chromium (optionally one: just ui-tutorials sidebar)
ui-tutorials id="":
    PLAYWRIGHT_DIR=$HOME/.local/share/astryx-playwright node tests/ui/tutorials.mjs {{id}}

# Capture the Guide's screenshots into src/help/images (optionally some: just ui-guide-shots todo-list-chart)
ui-guide-shots *ids:
    PLAYWRIGHT_DIR=$HOME/.local/share/astryx-playwright node tests/ui/guide-shots.mjs {{ids}}
