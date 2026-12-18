/**
 * app-shell.test.js
 * Checks on the app shell that read the source and need no browser
 * (Issue #445 items 1-4): every theme defines every CSS variable the app
 * uses, no ID is duplicated in index.html, every tooltip key has a text and
 * every text is used, and every script loads in index.html's order.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const SRC = path.join(__dirname, '..', 'src');
const read = file => fs.readFileSync(path.join(SRC, file), 'utf8');
const list = (dir, ext) => fs.readdirSync(path.join(SRC, dir), { recursive: true })
    .filter(f => f.endsWith(ext)).map(f => path.join(dir, f));

const INDEX = read('index.html');
const THEMES = list('css/themes', '.css');
const STYLESHEETS = list('css', '.css').filter(f => !THEMES.includes(f));
const SCRIPTS = list('js', '.js');
const SCRIPT_ORDER = [...INDEX.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);

/** The custom properties a stylesheet defines */
const definedIn = text => new Set([...text.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));

/** Each CSS variable the app reads, and the first file that reads it */
function variablesUsed() {
    const used = new Map();
    const add = (name, file) => { if (!used.has(name)) used.set(name, file); };
    for (const file of [...STYLESHEETS, ...THEMES, 'index.html', ...SCRIPTS]) {
        const text = read(file);
        for (const m of text.matchAll(/var\((--[\w-]+)|getPropertyValue\(['"](--[\w-]+)/g)) add(m[1] ?? m[2], file);
        // A name built from a prefix: getPropertyValue(`--fov-${name}`), read('frame')
        for (const [, prefix] of text.matchAll(/getPropertyValue\(`(--[\w-]+-)\$\{/g)) {
            for (const [, name] of text.matchAll(/\bread\('([\w-]+)'\)/g)) add(prefix + name, file);
        }
    }
    return used;
}

test('Every CSS variable the app reads is defined in all five themes, a shared stylesheet, or at run time (Issue #445)', () => {
    assert.strictEqual(THEMES.length, 5);
    const themes = THEMES.map(file => ({ file, defined: definedIn(read(file)) }));
    const shared = new Set(STYLESHEETS.flatMap(file => [...definedIn(read(file))]));
    // Set by script, e.g. --sidebar-width as the sidebar is dragged
    const atRunTime = new Set(SCRIPTS.flatMap(file => [...read(file).matchAll(/setProperty\(['"](--[\w-]+)/g)].map(m => m[1])));
    const used = variablesUsed();
    assert.ok(used.has('--fov-frame') && used.has('--sidebar-width'));
    const missing = [...used]
        .filter(([name]) => !shared.has(name) && !atRunTime.has(name))
        // A name built from a prefix, var(`--jet-${level.id}`): a shared stylesheet defines the set
        .filter(([name]) => !(name.endsWith('-') && [...shared].some(defined => defined.startsWith(name))))
        .flatMap(([name, file]) => themes.filter(t => !t.defined.has(name)).map(t => `${name} (read in ${file}) not in ${t.file}`));
    assert.deepStrictEqual(missing, []);
});

test('No theme defines a variable another theme lacks (Issue #445)', () => {
    const themes = THEMES.map(file => ({ file, defined: definedIn(read(file)) }));
    const all = new Set(themes.flatMap(t => [...t.defined]));
    const lacking = themes.flatMap(t => [...all].filter(name => !t.defined.has(name)).map(name => `${t.file} lacks ${name}`));
    assert.deepStrictEqual(lacking, []);
});

test('No ID appears twice in index.html, inside one template, or in a template and the page around it (Issue #445)', () => {
    const ids = html => [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    const repeated = values => [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];
    const templates = [...INDEX.matchAll(/<template id="([^"]+)">([\s\S]*?)<\/template>/g)].map(([, name, body]) => ({ name, ids: ids(body) }));
    assert.ok(templates.length > 20, 'the views\' templates are found');
    const page = ids(INDEX.replace(/<template[\s\S]*?<\/template>/g, ''));

    assert.deepStrictEqual(repeated(page), [], 'the page outside the templates');
    for (const t of templates) {
        assert.deepStrictEqual(repeated(t.ids), [], t.name);
        assert.deepStrictEqual(t.ids.filter(id => page.includes(id)), [], `${t.name} and the page`);
    }
    // A view and the modals over it are cloned into the page together
    const inTwo = repeated(templates.flatMap(t => [...new Set(t.ids)]));
    assert.deepStrictEqual(inTwo, [], 'two templates');
});

/**
 * A browser global that accepts anything: every property, call and new
 * gives another; document.readyState is 'loading', so app.js waits for a
 * DOMContentLoaded that never comes, and window has no __TAURI__ (the web)
 */
const anything = () => new Proxy(function () {}, {
    get: (_, key) => (key === 'readyState' ? 'loading' : key === Symbol.toPrimitive ? () => '' : ['then', '__TAURI__'].includes(key) ? undefined : anything()),
    apply: () => anything(),
    construct: () => anything(),
    set: () => true,
});
const BROWSER = Object.fromEntries(['window', 'document', 'navigator', 'localStorage', 'location', 'MutationObserver', 'getComputedStyle', 'matchMedia', 'requestAnimationFrame']
    .map(name => [name, anything()]));

// The libraries in include/ are left out: they're built elsewhere
test('Every script loads in index.html\'s order with no reference to one loaded after it (Issue #445)', () => {
    const appScripts = SCRIPT_ORDER.filter(src => src.startsWith('js/'));
    assert.deepStrictEqual(SCRIPTS.filter(file => !SCRIPT_ORDER.includes(file)), [], 'every script is loaded');
    let context;
    assert.doesNotThrow(() => {
        context = loadApp(appScripts, [], { globals: { ...BROWSER, addEventListener: () => {}, setTimeout, clearTimeout } });
    });
    for (const name of ['APP_CONFIG', 'TOOLTIPS', 'UIManager', 'App']) {
        assert.notStrictEqual(get(context, `typeof ${name}`), 'undefined', name);
    }
    assert.ok(appScripts.length > 70);
});

test('Every tooltip key has a text, and every text is used (Issue #445)', () => {
    const context = loadApp(['js/tooltips.js'], [], { globals: BROWSER });
    const keys = Object.keys(get(context, 'TOOLTIPS'));
    const sources = [INDEX, ...SCRIPTS.filter(f => f !== path.join('js', 'tooltips.js')).map(read)];

    // Written as data-tooltip-key="…", as a tooltipKey: '…' field, or as a
    // buildCard(…, '…') tooltip argument
    const referenced = new Set(sources.flatMap(text => [
        ...text.matchAll(/data-tooltip-key="([\w-]+)"/g),
        ...text.matchAll(/tooltipKey\s*[:=]\s*['"]([\w-]+)['"]/g),
        ...text.matchAll(/buildCard\([^;]*?,\s*'([\w-]+)'\)/g),
    ].map(m => m[1])));
    assert.ok(referenced.size > 100, `${referenced.size} keys referenced`);
    assert.deepStrictEqual([...referenced].filter(key => !keys.includes(key)), [], 'keys with no text');

    const all = sources.join('\n');
    assert.deepStrictEqual(keys.filter(key => !new RegExp(`['"\`]${key}['"\`]`).test(all)), [], 'texts nothing uses');
});
