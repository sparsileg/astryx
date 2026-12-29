# Astryx — Build & Release Reference

Living reference for building Astryx locally, producing installers for
Linux/Windows/macOS, and shipping releases (manually or via CI). Update
this doc whenever the build setup changes.

Grounded in `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`,
`src/js/config.js` and `.github/workflows/release.yml`. When a value here
and one of those files disagree, the file is right; fix this doc.

---

## 0. Project layout that matters for builds

```
astryx/                     <- repo root
    src/                     <- vanilla JS/HTML/CSS frontend — no bundler,
                                 no build step, served as-is
    src-tauri/                <- single crate (no [workspace] in Cargo.toml)
        Cargo.toml            <- [package] version (one of the two
                                   version numbers, see below)
        tauri.conf.json        <- no "version" field — falls back to
                                   Cargo.toml
        src/
        icons/
```

**Icon Generation:**  ```cargo tauri icon path/to/source.png```

**No Cargo workspace.** `Cargo.toml` has no `[workspace]` section — it's
a single crate. `cargo build`/`cargo tauri build` output lands at
**`astryx/src-tauri/target/release/astryx`**, not the repo root.

**No `package.json`, and none needed.** `tauri.conf.json`'s `build`
block has no `beforeBuildCommand` — there's no frontend build step to
run. `frontendDist` points straight at `../src` (i.e. the repo's `src/`
directory, served as static files). Its `beforeDevCommand`,
`npx serve src --listen 1420`, only starts a static server on `devUrl`
(`http://localhost:1420`) for `cargo tauri dev` (see §1); nothing is
compiled. Every command below uses `cargo tauri`
directly rather than an `npm run tauri` wrapper, because there is no
`npm` layer to wrap.

**One version number, two places.** The version
lives in both of these, and every bump edits both (Issue #414):

- `src-tauri/Cargo.toml`'s `[package] version` — the desktop app's
  version, which the installers and the release tag carry;
- `APP_CONFIG.APP_VERSION` in `src/js/config.js` — what About, the
  sidebar and backup file names show, on the web and the desktop.

`tauri.conf.json` has no `version` field, so it can't disagree with
either. Forgetting `config.js` ships an app whose About shows the old
version. `just test-js` catches it: it fails if `config.js`,
`Cargo.toml` and `Cargo.lock`'s `astryx` entry don't all carry the same
version (Issue #446), so run it after every bump. `Cargo.lock` follows
`Cargo.toml` on the next `cargo` build or check.

**MSRV:** `Cargo.toml` pins `rust-version = "1.94"`, the oldest Rust its
crates accept. `cargo update` never picks a crate that needs a newer one, so
raise it when `cargo update --verbose` holds a crate back for that.

**Product identity, for reference:**

| Field                            | Value                                                                   |
| -------------------------------- | ----------------------------------------------------------------------- |
| Package name (`Cargo.toml`)      | `astryx`                                                                |
| Product name (`tauri.conf.json`) | `Astryx`                                                                |
| Bundle identifier                | `tools.astryx.astryx` (permanent, see below)                            |
| Default binary name              | `astryx` (no `mainBinaryName` override, so it follows the package name) |

**The bundle identifier never changes.** It keys the OS's app identity
and the webview's data folder (localStorage, the DSS image cache, window
state); changing it orphans that data.

**Where the desktop app keeps its data:**

- **The database** (`astryx.db`) is in the system data folder + `Astryx`,
  not under the identifier: `~/.local/share/Astryx/astryx.db` on Linux
  (`dirs_next::data_dir()`, so `%APPDATA%\Astryx` on Windows and
  `~/Library/Application Support/Astryx` on macOS). A debug build
  (`just dev`) uses `Astryx-dev` instead, so a dev build's migration never
  touches the installed app's database (`lib.rs`, `DATA_FOLDER`).
- **The webview's data** (localStorage, DSS cache, window state) is under
  the bundle identifier, e.g. `~/.local/share/tools.astryx.astryx` on
  Linux, and is shared by the installed app and a dev build.

---

## 1. Local development builds (no bundling)

For day-to-day iteration you almost never need a bundled installer.

**Desktop dev mode** (`just dev`). `tauri.conf.json`'s
`beforeDevCommand` starts the static server on `devUrl` (port 1420) and
stops it when the app closes:

```bash
cargo tauri dev
```

**Web only** (`just serve`; static, no watch/rebuild needed):

```bash
npx serve src --listen 1420
```

**Rust-only correctness check** (fastest signal, no codegen/link, no
bundling):

```bash
cd src-tauri && cargo check
```

**Run the test suite** (`just test`: the JS astronomy and planner tests
under Node in four timezones, then the Rust tests; `just check` adds rustfmt
and clippy first):

```bash
node --test tests/*.test.js
cd src-tauri && cargo test --lib
```

**Check the software is up to date** (`just outdated`, Issue #519). Astryx
is released only with the latest stable release of everything it's built
from: its Rust crates and the compiler, `pdfmake` and `JSZip` in
`src/include/`, the actions and the pandoc and typst versions `release.yml`
pins, `serve`, and Playwright where it's installed. `just outdated` lists
whatever is behind, and what `cargo update` would change; it ends with exit
code 1 if anything is, or couldn't be looked up. The crates that Astryx's own
bring in need only the newest version those allow.

`just audit` lists known security advisories (`cargo install cargo-audit
--locked` once). With everything up to date, an advisory still listed has no
fix Astryx could take, so it's reported and doesn't stop a release.

To update: crates in `src-tauri/Cargo.toml`, then `cargo update`; `pdfmake`
and `JSZip` from their npm packages (`npm pack`); then `just check`, `just
ui-checks`, and a PDF and a backup and restore tried in the app.

**Full compiled binary, no installer:**

```bash
cargo tauri build --no-bundle
./src-tauri/target/release/astryx
```

This runs the real `tauri build` pipeline (Rust release compile) but
skips the platform-packaging step (`.deb`/`.exe`/`.dmg`/etc.), so you
get a runnable binary fast without producing installers you don't need
yet.

---

## 2. Platform-specific bundled builds

`tauri.conf.json`'s `bundle.targets` is an explicit list,
`["deb", "rpm", "appimage", "nsis", "app", "dmg"]`, so a plain
`cargo tauri build` produces, for the host platform:

- **Linux:** `.deb`, `.rpm`, `.AppImage`
- **Windows:** an NSIS `.exe`
- **macOS:** `.app` and `.dmg`

**Cross-compilation:** Tauri bundles are platform-native installers —
build Windows on a Windows machine (or `windows-latest` CI runner) and
macOS on a Mac or a native-arch CI runner. Stan has no local Mac for
Astryx, so macOS builds are CI-only in practice — see §4's reference
matrix, with its `macos-latest` (Apple Silicon) / `macos-15-intel`
(Intel) split. **Not yet enabled**: the live workflow
(§4) currently only builds Linux `.deb` and `.AppImage` and Windows NSIS `.exe` — see
the scope note there.

### No native C library dependency

`rusqlite` is configured with the `bundled` feature:

```toml
rusqlite = { version = "0.44", features = ["backup", "bundled"] }
```

That compiles SQLite from source as part of the Rust build on every
platform — no system SQLite package, no vcpkg, no dynamic-linking
DLL-staging steps anywhere in this doc. All it needs is a C compiler,
which every platform's standard Tauri toolchain already provides
(`build-essential` on Linux, MSVC on Windows, Xcode Command Line Tools
on macOS).

### Linux (primary dev platform)

Standard Tauri v2 system packages (Ubuntu/Debian; adjust for your
distro):

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev \
  patchelf xdg-utils build-essential
```

Note: some newer Debian/Ubuntu releases have renamed
`libappindicator3-dev` to `libayatana-appindicator3-dev` — if the
package isn't found, try that name instead.

```bash
cargo tauri build
```

Produces `.deb`, `.rpm`, and `.AppImage` under
`src-tauri/target/release/bundle/`.

### Windows

Needs: Visual Studio Build Tools (MSVC toolchain). Nothing beyond that
— no vcpkg, no `pkg-config` — since `rusqlite`'s `bundled` feature needs
only a C compiler, which MSVC already provides.

```powershell
cargo tauri build
```

Produces an NSIS `.exe` under `src-tauri/target/release/bundle/nsis/`.

### macOS

CI-only today (no local Mac). For reference, if that changes:

Needs: Xcode Command Line Tools. No other install step — same reasoning
as Linux/Windows above.

```bash
cargo tauri build
```

Produces a `.app` bundle and `.dmg` under
`src-tauri/target/release/bundle/`.

**Apple Silicon vs Intel:** by default this builds for the host
architecture only:

```bash
cargo tauri build --target aarch64-apple-darwin   # Apple Silicon
cargo tauri build --target x86_64-apple-darwin     # Intel — only works
                                                     # if actually run on
                                                     # Intel hardware/VM
```

There's no universal-binary flag built into `tauri build` — the two
targets always ship as separate `.dmg` files. This is why the CI matrix
in §4 uses two separate macOS runners.

Since the macOS package is not signed, Gatekeeper will reject it. To
strip the quarantine attribute after installing to `/Applications`:

```bash
xattr -cr /Applications/Astryx.app
```

---

## 3. Delivering releases on GitHub

In Claude Code, `/release` (`.claude/skills/release/SKILL.md`) does a whole
stable release: Guide and tutorials, version, complete test suite, commit and
push, issues, the build (§4), and the `.deb` in `~/Downloads`. The release
stays a draft. The sections below are the same steps by hand.

Releases are built on **git tags**, using `gh`.

### Tag/version conventions

- Stable: `v1.4.0` (tag) ↔ `1.4.0` (`Cargo.toml`)
- Beta: `v1.4.0-beta.1` ↔ `1.4.0-beta.1`
- Release candidate: `v1.4.0-rc.1` ↔ `1.4.0-rc.1`

Keep the tag and the version in agreement — bump `src-tauri/Cargo.toml`
and `APP_CONFIG.APP_VERSION` in `src/js/config.js` together (§0), commit,
*then* tag.

The app carries the User Guide as HTML, `src/help/astryx-guide.json` with
the screenshots in `src/help/images/` (issue #496): built from `guide/` by
`just guide-html` and committed, so it ships with each build and deploys
with the web app. A test fails when the chapters change and it wasn't
rebuilt.

The User Guide PDF isn't part of the app, and isn't committed anywhere
(issue #480). ? → User Guide (PDF) opens `APP_CONFIG.USER_GUIDE_URL`,
`astryx.tools/astryx_assets/astryx-guide.pdf`. astryx-home's Worker
(`worker.js`) answers that address with the `astryx-guide.pdf` attached to
this repo's standing **`user-guide`** release (a prerelease, so it never
becomes "Latest"), sent as a PDF to view rather than a download, cached
for 10 minutes. Every other astryx.tools path is a static file.

- **At each release** the workflow's `guide` job (§4) builds the Guide
  with pinned pandoc and typst and replaces the PDF on `user-guide`.
- **Between releases**, after a Guide-only change: `just guide-publish`
  builds it locally (`guide/build/astryx-guide.pdf`, git-ignored) and
  uploads it the same way.

The Guide follows `main`, not the last published desktop release: the web
app deploys on every push to `main`, and its users read the same Guide.
The Guide's source stays here, in `guide/`, because its chapters change in
the same commits as the features they describe.

### Creating a release manually

```bash
cd ~/github/astryx

# Bump the version first, in both places (§0)
#   edit src-tauri/Cargo.toml -> version = "1.4.0-beta.1"
#   edit src/js/config.js     -> APP_VERSION: '1.4.0-beta.1'
git add src-tauri/Cargo.toml src/js/config.js
git commit -m "Bump version to 1.4.0-beta.1"
git push

# Tag + release in one step (gh creates the tag if it doesn't exist)
gh release create v1.4.0-beta.1 \
  --title "v1.4.0-beta.1" \
  --generate-notes \
  --prerelease
```

`--prerelease` marks it as beta/RC rather than a stable "Latest
release" — do this for every beta and RC build. Drop the flag only for
an actual stable release (see §5).

**Attaching built installers** so testers can download and run
directly:

```bash
gh release create v1.4.0-beta.1 \
  --title "v1.4.0-beta.1" \
  --notes "Beta build for external testing" \
  --prerelease \
  src-tauri/target/release/bundle/deb/astryx_1.4.0-beta.1_amd64.deb \
  src-tauri/target/release/bundle/appimage/astryx_1.4.0-beta.1_amd64.AppImage
```

**Auto-generated notes** (summarizes merged PRs/commits since the last
tag):

```bash
gh release create v1.4.0-beta.1 --prerelease --generate-notes
```

**Draft first, publish later:**

```bash
gh release create v1.4.0-beta.1 --prerelease --draft --notes "..."
# later, once ready:
gh release edit v1.4.0-beta.1 --draft=false
```

**Web UI equivalent:** repo → **Releases** → **Draft a new release** →
pick/create the tag → title/notes → check **"Set as a pre-release"**
for beta/RC → drag installer files into the assets area → **Publish
release**.

---

## 4. Automating builds with GitHub Actions

The standard way to build + release a Tauri app is
[`tauri-apps/tauri-action`](https://github.com/tauri-apps/tauri-action)
— it runs `tauri build` on each platform in a matrix, creates the
GitHub release, and uploads all the platform installers automatically.

### Scope note (current, as implemented)

The live workflow at `.github/workflows/release.yml` **only builds
Linux `.deb` and Windows NSIS `.exe`** (plus Linux `.AppImage` since
v1.116.0), decided 2026-09-27 as a
deliberately narrow first cut — nothing has ever actually been built
via CI for Astryx, so start small and verified rather than shipping
four untested platforms at once. It scopes each platform to its bundle
targets explicitly via `tauri build --bundles <deb,appimage|nsis>`, rather than
building every target in `tauri.conf.json`'s `bundle.targets`. rpm and both macOS targets (matrix shown below
for reference) can be added back to the matrix once the two enabled
platforms are proven out over a few real releases.

**Checks before building (#360).** A first job, `check`, runs on
`ubuntu-22.04` and the build jobs `need` it, so a failure there means no
release. It fails unless `Cargo.toml`'s version equals
`APP_CONFIG.APP_VERSION` and, on a tag push, the tag is `v` plus that
version (a manual run has a branch for its ref, so only the two files are
compared), and unless everything Astryx is built from is at its latest
stable release (`just outdated`, §1, #519); it reports the security
advisories `cargo audit` lists. It then runs what `just check` runs, written
out because `just` isn't on the runner: the Node tests in the four time zones, `cargo fmt
--check`, clippy with `-D warnings`, and `cargo test --lib`. A second job,
`check-windows`, runs `cargo test --lib` on `windows-latest` at the same
time; the build jobs `need` both.

**The User Guide (#480).** A `guide` job, also after both checks, installs
pandoc and typst at pinned versions, verified by SHA-256 (the
`PANDOC_*`/`TYPST_*` values in the job), runs `guide/build-guide.sh` and
uploads the PDF to the `user-guide` release (§3). To move to a newer
pandoc or typst, change the version and its checksum together, and build
the Guide locally with the same versions first.

**Pinned actions.** `checkout`, `rust-toolchain`, `rust-cache` and
`tauri-action` are referenced by commit SHA with the tag in a comment, not
by a moving tag (`rust-toolchain` has no version tags, so its SHA is the
`stable` branch's head when pinned). To update one: find the new tag's
commit with `gh api repos/OWNER/REPO/tags`, change the SHA and the comment.

**Fixed-name copies** upload to the release `tauri-action` made, by its
`releaseId` output (the step looks up the tag name from it), so a manual
run works as well as a tag push. Each step copies this version's exact file
(`Astryx_<version>_amd64.deb`, `Astryx_<version>_amd64.AppImage`,
`Astryx_<version>_x64-setup.exe`, version
read from `Cargo.toml`), never the newest `find` match, and fails if it
isn't there.

### Full workflow file (reference — not what's currently enabled)

The block below is the complete 4-platform version this was derived
from, kept here as a reference for extending the matrix later. Triggers
on pushing a version tag, matching §3's convention:

```yaml
name: 'release'

on:
  workflow_dispatch:
  push:
    tags:
      - 'v*'

jobs:
  publish-tauri:
    permissions:
      contents: write
    strategy:
      fail-fast: false
      matrix:
        include:
          - platform: 'macos-latest'   # Apple Silicon
            args: '--target aarch64-apple-darwin'
          - platform: 'macos-15-intel'   # Intel — native Intel hardware,
                                          # not a cross-compile. GitHub
                                          # retired macos-13 (Dec 2025);
                                          # macos-15-intel is the current
                                          # Intel runner, planned for
                                          # retirement around Aug 2027.
            args: ''
          - platform: 'ubuntu-22.04'
            args: ''
          - platform: 'windows-latest'
            args: ''

    runs-on: ${{ matrix.platform }}

    steps:
      - uses: actions/checkout@v7

      - name: install Linux dependencies
        if: matrix.platform == 'ubuntu-22.04'
        run: |
          sudo apt-get update
          sudo apt-get install -y \
            libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev \
            patchelf xdg-utils
        # Standard Tauri v2 Linux deps only — rusqlite's "bundled"
        # feature needs nothing beyond the C compiler this image
        # already has.

      # No Windows vcpkg / pkg-config / DLL-staging steps, and no
      # setup-node / npm install step — there's no native library to
      # link beyond rusqlite's bundled, self-contained SQLite, and no
      # package.json or frontend build step to run (see §0).

      - name: install Rust stable
        uses: dtolnay/rust-toolchain@stable
        with:
          targets: ${{ matrix.platform == 'macos-latest' && 'aarch64-apple-darwin' || '' }}

      - name: Rust cache
        uses: swatinem/rust-cache@v2
        with:
          # Single crate at src-tauri/, not repo root — see §0.
          workspaces: 'src-tauri -> target'

      - uses: tauri-apps/tauri-action@v1
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        with:
          tagName: v__VERSION__
          releaseName: 'Astryx v__VERSION__'
          releaseBody: 'See the assets below to download and install this version.'
          releaseDraft: true
          prerelease: ${{ contains(github.ref_name, '-beta') || contains(github.ref_name, '-rc') }}
          args: ${{ matrix.args }}
```

Notes specific to this workflow:

- **No `package.json` needed for the build itself.** Modern
  `tauri-action` reads the app name/version from `Cargo.toml`/
  `tauri.conf.json` directly rather than requiring one. If a run ever
  fails with `No artifacts were found` and mentions expecting a
  `package.json` with `name`/`version` fields, that's the known symptom
  from older `tauri-action` versions expecting one — check the pinned
  action version first before adding a `package.json` as a workaround.
- **`__VERSION__` substitution** reads from `src-tauri/Cargo.toml`,
  since `tauri.conf.json` has no `version` field to conflict with it.
- **`prerelease` is computed from the tag name** — pushing
  `v1.4.0-beta.1` or `v1.4.0-rc.1` automatically marks the release as a
  pre-release; a plain `v1.4.0` doesn't.
- **`releaseDraft: true`** — creates a draft, not a published release
  (`gh release edit <tag> --draft=false` to publish).
- **Linux runner pinned to `ubuntu-22.04`**, not `ubuntu-latest`, to
  avoid surprises when GitHub rolls the default image forward.
- `github.ref_name` on a manual `workflow_dispatch` run falls back to
  the branch name, so the `prerelease` check silently never matches on
  manual runs — trigger real releases via tag push, and use
  `workflow_dispatch` only for build-testing. (The fixed-name upload no
  longer depends on the ref, #360.)

### Triggering it

```bash
# Bump the version in Cargo.toml and config.js (§0) and commit first, then:
git tag v1.4.0-beta.1
git push origin v1.4.0-beta.1
```

Or manually, if the tag already exists:

```bash
gh workflow run release.yml
```

### Iterating using the same tag

To delete and re-cut a release under the same tag after a workflow
error:

```bash
gh release list
# note the tag name

gh release delete v1.4.0-beta.1 --yes --cleanup-tag
git tag -d v1.4.0-beta.1

# verify
gh release list
```

If that doesn't work, go one level deeper by ID:

```bash
gh api repos/sparsileg/astryx/releases --jq '.[] | select(.tag_name=="v1.4.0-beta.1") | {id, name, tag_name, draft, prerelease}'
# there can be more than one release sharing a tag_name — delete every id

gh api -X DELETE repos/sparsileg/astryx/releases/<id_1>
gh api -X DELETE repos/sparsileg/astryx/releases/<id_2>

git push origin :refs/tags/v1.4.0-beta.1
git tag -d v1.4.0-beta.1

# verify BEFORE re-tagging — both must come back empty
gh release list
git ls-remote --tags origin | grep v1.4.0-beta.1

# re-tag from the current, correct commit and push for a fresh run
git tag v1.4.0-beta.1
git push origin v1.4.0-beta.1

# confirm the tag actually points where you think before waiting on the run
git rev-parse v1.4.0-beta.1
git rev-parse main
```

Confirm the hashes actually match before assuming a re-run will use
your latest fix — a tag can silently point at a stale commit if any
delete/recreate step ran out of order.

### First-time setup gotcha

The workflow's `GITHUB_TOKEN` only has **read** permissions by default
— you'll get `Resource not accessible by integration` otherwise. Fix
once, repo-wide: **Settings → Actions → General → Workflow permissions
→ Read and write permissions**. A `GITHUB_TOKEN` is issued fresh per
run using whatever this setting was *at the moment the run started* —
if a failure looks like this error despite the setting already being
correct, check whether that run started before you saved the setting.

### If you outgrow this later

- **Arm Linux builds**: GitHub's `ubuntu-22.04-arm`/`ubuntu-24.04-arm`
  public runners slot directly into the same matrix.
- **Code signing** (removes "unidentified developer"/SmartScreen
  warnings): Tauri has dedicated guides for
  [macOS](https://v2.tauri.app/distribute/sign/macos/) and
  [Windows](https://v2.tauri.app/distribute/sign/windows/) signing.

### Downloading a release

```bash
gh release download v1.4.0-beta.1
```

Or one file, by pattern:

```bash
gh release download v1.4.0-beta.1 --pattern "*.deb"
```

**Via a direct link:**

```bash
curl -LO https://github.com/sparsileg/astryx/releases/download/v1.4.0-beta.1/astryx_1.4.0-beta.1_amd64.deb
```

**Installing what you downloaded** (Linux `.deb` example):

```bash
sudo apt install ./astryx_1.4.0-beta.1_amd64.deb
```

---

## 5. Promoting a pre-release to a full release

### 5a. Beta/RC → stable

Cut a **new** release under a stable version number rather than
relabeling an existing beta build — the beta's binaries stay traceable
to a specific beta tag, and SemVer tools correctly keep treating
`1.4.0-beta.3` as a prerelease regardless of any flag flipped on
GitHub's side.

```bash
cd ~/github/astryx

# 1. Bump the version in both places (§0), dropping the prerelease suffix
#    edit src-tauri/Cargo.toml -> version = "1.4.0"
#    edit src/js/config.js     -> APP_VERSION: '1.4.0'
git add src-tauri/Cargo.toml src/js/config.js
git commit -m "Bump version to 1.4.0"
git push

# 2. Tag and push — no "-beta"/"-rc" in the tag this time
git tag v1.4.0
git push origin v1.4.0
```

The `release.yml` workflow handles the rest: `prerelease: ${{
contains(github.ref_name, '-beta') || contains(github.ref_name, '-rc')
}}` evaluates to `false` for a plain `v1.4.0` tag, so the release is
created as stable (still a draft, per `releaseDraft: true`).

**Publish it:**

```bash
gh release edit v1.4.0 --draft=false
```

Once published, non-draft, and non-prerelease, this automatically
becomes GitHub's "Latest release" (unless a more recent non-draft/
non-prerelease release already exists).

**Discouraged shortcut:** flipping an existing beta release to
non-prerelease directly, without cutting a new version, leaves the
`-beta.N` string baked into both the tag and the shipped binaries'
version metadata — confusing for anyone downloading it later:

```bash
gh release edit v1.4.0-beta.3 --prerelease=false --draft=false --latest
```

Not recommended as a normal workflow.

### 5b. Stable "Latest version" download URLs per OS

GitHub's stable URL pattern:

```
https://github.com/sparsileg/astryx/releases/latest/download/<exact-filename>
```

This resolves to the most recent published release that is **not** a
draft and **not** prerelease — betas/RCs are permanently excluded from
this URL, by design.

**The catch:** this needs an *exact* filename match, but Tauri's
bundlers bake the version into every artifact's filename, which changes
every release. To get a genuinely fixed per-OS URL, publish a second
copy of each artifact under a version-less filename.

The live workflow's version of these steps (Linux `.deb` and `.AppImage`,
Windows `.exe`) copies this version's exact file name and uploads by
`tauri-action`'s `releaseId` (§4); the `find` form below is the older
reference, which can pick a stale file and uploads to `github.ref_name`.
Add these as additional steps at the end of the `publish-tauri` job,
after the `tauri-apps/tauri-action` step:

```yaml
      - name: publish fixed-name "latest" asset (Linux)
        if: matrix.platform == 'ubuntu-22.04'
        run: |
          find src-tauri/target -path "*bundle/deb/*.deb" -exec cp {} astryx-linux-x86_64.deb \;
          find src-tauri/target -path "*bundle/rpm/*.rpm" -exec cp {} astryx-linux-x86_64.rpm \;
          find src-tauri/target -path "*bundle/appimage/*.AppImage" -exec cp {} astryx-linux-x86_64.AppImage \;
          gh release upload ${{ github.ref_name }} \
            astryx-linux-x86_64.deb astryx-linux-x86_64.rpm astryx-linux-x86_64.AppImage \
            --clobber
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}

      - name: publish fixed-name "latest" asset (Windows)
        if: matrix.platform == 'windows-latest'
        shell: pwsh
        run: |
          $exe = Get-ChildItem -Path src-tauri\target -Recurse -Filter *.exe |
            Where-Object { $_.FullName -like "*bundle*nsis*" } |
            Select-Object -First 1
          Copy-Item $exe.FullName astryx-windows-x86_64.exe
          gh release upload ${{ github.ref_name }} astryx-windows-x86_64.exe --clobber
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}

      - name: publish fixed-name "latest" asset (macOS)
        if: matrix.platform == 'macos-latest' || matrix.platform == 'macos-15-intel'
        run: |
          ARCH_NAME="${{ matrix.platform == 'macos-latest' && 'arm64' || 'x86_64' }}"
          find src-tauri/target -path "*bundle/dmg/*.dmg" -exec cp {} "astryx-macos-${ARCH_NAME}.dmg" \;
          gh release upload ${{ github.ref_name }} "astryx-macos-${ARCH_NAME}.dmg" --clobber
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

Notes on this addition:

- Uses `find`/`Get-ChildItem` with a pattern match rather than
  hardcoded version-specific filenames, since the exact filename
  changes every release and the aarch64/Intel macOS build paths differ.
- `--clobber` is required — without it, `gh release upload` refuses to
  overwrite an asset that already has that filename, which every
  release after the first would hit.
- `gh` is pre-installed on GitHub-hosted runners; `GH_TOKEN` (not
  `GITHUB_TOKEN` — that's the variable name `gh` itself looks for) is
  set the same way as `tauri-action`'s own auth.
- The Windows step picks the NSIS `.exe`, the only Windows installer
  Astryx builds.
- **The Windows NSIS output path/filename pattern here is inferred from
  Tauri's documented bundle layout, not directly confirmed against a
  successful Astryx Windows CI run as of this writing** — verify
  against the first real run and adjust the `Where-Object` filter if
  needed.
- This runs unconditionally on every tagged push, betas included —
  harmless, since a beta's fixed-name assets just sit inertly on a
  draft/prerelease release that `/releases/latest` will never resolve
  to anyway.

Once a real stable release is published, these become permanent,
never-changing per-OS download links:

```
https://github.com/sparsileg/astryx/releases/latest/download/astryx-linux-x86_64.deb
https://github.com/sparsileg/astryx/releases/latest/download/astryx-linux-x86_64.rpm
https://github.com/sparsileg/astryx/releases/latest/download/astryx-linux-x86_64.AppImage
https://github.com/sparsileg/astryx/releases/latest/download/astryx-windows-x86_64.exe
https://github.com/sparsileg/astryx/releases/latest/download/astryx-macos-arm64.dmg
https://github.com/sparsileg/astryx/releases/latest/download/astryx-macos-x86_64.dmg
```

Link to these from a website, README, or documentation, and they'll
always serve whatever the most recent stable release actually is — no
link updates needed on future releases.

---

## Quick reference

| Task                                  | Command                                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| Serve frontend                        | `npx serve src --listen 1420`                                                                 |
| Hot-reload dev (Tauri)                | `cargo tauri dev`                                                                             |
| Fast Rust check                       | `cd src-tauri && cargo check`                                                                 |
| Run tests                             | `just test` (or `just check` to add fmt + clippy)                                             |
| Software up to date                   | `just outdated`, then `just audit`                                                            |
| Complete suite, for a release         | `just test-all`                                                                               |
| Set the version                       | `just bump X.Y.Z`                                                                             |
| Whole stable release (Claude Code)    | `/release`, or `/release X.Y.Z`                                                               |
| Local build, no installer             | `cargo tauri build --no-bundle`                                                               |
| Full bundled build (current platform) | `cargo tauri build`                                                                           |
| macOS: specific arch (CI-only today)  | `cargo tauri build --target aarch64-apple-darwin`                                             |
| Cut a beta/RC release (manual)        | `gh release create vX.Y.Z-beta.N --prerelease --generate-notes`                               |
| Cut a beta/RC release (CI)            | `git tag vX.Y.Z-beta.N && git push origin vX.Y.Z-beta.N`                                      |
| Promote beta → stable                 | Bump Cargo.toml + config.js, drop suffix, tag `vX.Y.Z`, push, then `gh release edit vX.Y.Z --draft=false` |
| Publish a draft release               | `gh release edit vTAG --draft=false`                                                          |
