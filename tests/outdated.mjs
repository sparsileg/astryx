// Compares every piece of software Astryx is built from with its latest
// stable release (Issue #519): the Rust crates and compiler, the libraries in
// src/include/, and what .github/workflows/release.yml pins. Anything out of
// date, or that couldn't be looked up, ends with exit code 1, which stops a
// release. Run it with `just outdated`; needs cargo, rustc and gh.
//
// A crate Astryx names itself must be at its latest release. The crates those
// bring in need only the newest version their parents allow, which is what
// `cargo update` gives.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const PLAYWRIGHT = path.join(homedir(), '.local/share/astryx-playwright/node_modules/playwright/package.json');
const read = file => readFileSync(path.join(ROOT, file), 'utf8');
const run = (command, args) =>
    execFileSync(command, args, { cwd: path.join(ROOT, 'src-tauri'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e9 });
const gh = (endpoint, query) => run('gh', ['api', endpoint, '--jq', query]).trim();

async function getJson(url) {
    // crates.io refuses a request with no User-Agent
    const response = await fetch(url, { headers: { 'User-Agent': 'outdated-check' } });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.json();
}
const latestCrate = async name => (await getJson(`https://crates.io/api/v1/crates/${name}`)).crate.max_stable_version;
const latestNpm = async name => (await getJson(`https://registry.npmjs.org/${name}/latest`)).version;
/** A GitHub repository's latest release as a bare version: action-v1.0.1 is 1.0.1 */
const latestRelease = repo => gh(`repos/${repo}/releases/latest`, '.tag_name').replace(/^\D*/, '');

const checks = [];      // { name, have, latest: () => version }
const check = (name, have, latest) => checks.push({ name, have, latest });
const match = (text, regex, what) => text.match(regex)?.[1] ?? (() => { throw new Error(`No version of ${what} found`); })();

// Rust: Astryx's own dependencies, for every platform
const metadata = JSON.parse(run('cargo', ['metadata', '--format-version', '1', '--locked']));
const astryx = metadata.packages.find(p => p.name === 'astryx');
const resolved = metadata.resolve.nodes.find(n => n.id === astryx.id).deps.map(d => metadata.packages.find(p => p.id === d.pkg));
for (const name of new Set(astryx.dependencies.map(d => d.name))) {
    check(`crate ${name}`, resolved.find(p => p.name === name).version, () => latestCrate(name));
}
check('Rust compiler', match(run('rustc', ['--version']), /^rustc (\S+)/, 'rustc'), async () => {
    const response = await fetch('https://static.rust-lang.org/dist/channel-rust-stable.toml');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return match(await response.text(), /\[pkg\.rustc\]\nversion = "(\S+)/, 'stable Rust');
});

// The libraries the app ships
check('pdfmake', match(read('src/include/pdfmake.min.js').slice(0, 300), /pdfmake v([\d.]+)/, 'pdfmake'), () => latestNpm('pdfmake'));
check('JSZip', match(read('src/include/jszip.min.js').slice(0, 300), /JSZip v([\d.]+)/, 'JSZip'), () => latestNpm('jszip'));

// The release workflow: each action's version, and that its commit is that version's
const workflow = read('.github/workflows/release.yml');
for (const [, repo, sha, version] of new Map([...workflow.matchAll(/uses: ([\w-]+\/[\w-]+)@(\w+) # (\S+)/g)].map(m => [m[1], m])).values()) {
    if (version === 'stable') {
        check(`action ${repo}`, sha, () => gh(`repos/${repo}/commits/stable`, '.sha'));
    } else {
        check(`action ${repo}`, version.replace(/^v/, ''), () => latestRelease(repo));
        check(`action ${repo}'s commit`, sha, () => gh(`repos/${repo}/commits/${version}`, '.sha'));
    }
}
check('pandoc (release workflow)', match(workflow, /PANDOC_VERSION: '(.+)'/, 'pandoc'), () => latestRelease('jgm/pandoc'));
check('typst (release workflow)', match(workflow, /TYPST_VERSION: '(.+)'/, 'typst'), () => latestRelease('typst/typst'));

// The development tools: serve is asked for by its major version alone
check('serve', match(read('justfile'), /npx serve@(\d+)/, 'serve'), async () => (await latestNpm('serve')).split('.')[0]);
if (existsSync(PLAYWRIGHT)) check('Playwright', JSON.parse(readFileSync(PLAYWRIGHT, 'utf8')).version, () => latestNpm('playwright'));

let failed = false;
const results = await Promise.all(checks.map(async ({ name, have, latest }) => {
    try { return { name, have, latest: await latest() }; } catch (error) { return { name, have, error }; }
}));
for (const { name, have, latest, error } of results) {
    if (!error && have === latest) continue;
    failed = true;
    console.log(error ? `COULDN'T CHECK  ${name} ${have}: ${error.message.trim()}` : `OUT OF DATE  ${name} ${have}, latest is ${latest}`);
}

// The crates those bring in: what `cargo update` would change, which it
// writes to stderr ("    Updating url v2.5.8 -> v2.5.9")
const update = spawnSync('cargo', ['update', '--dry-run', '--color', 'never'], { cwd: path.join(ROOT, 'src-tauri'), encoding: 'utf8' });
const changes = update.stderr.split('\n').filter(line => /^ +(Updating|Adding|Removing|Downgrading) \S+ v\d/.test(line));
if (update.status !== 0) {
    failed = true;
    console.log(`COULDN'T CHECK  Cargo.lock: ${update.stderr.trim()}`);
} else if (changes.length > 0) {
    failed = true;
    console.log(`OUT OF DATE  Cargo.lock; cargo update changes:\n${changes.join('\n')}`);
}

console.log(failed ? '\nUpdate and test before a release.' : `Everything is at its latest stable release (${checks.length} checked, and Cargo.lock).`);
process.exit(failed ? 1 : 0);
