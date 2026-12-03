/**
 * early-appearance.test.js
 * The saved theme and font size reach the page before first paint
 * (Issue #411): SettingsManager keeps a localStorage copy of both whenever
 * either changes, early-appearance.js applies it from <head>, and a missing
 * or unusable copy leaves index.html's Dark at the default size.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const SRC = path.join(__dirname, '..', 'src');
const DEFAULT_HREF = 'css/themes/dark.css';

/** A page as index.html's <head> has it, and a localStorage holding `stored` under the copy's key */
function startPage(stored, files = []) {
    const storage = new Map(stored === undefined ? [] : [['appearance', stored]]);
    const localStorage = {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, String(value)),
    };
    let href = DEFAULT_HREF;
    const themeLink = {
        getAttribute: () => href,
        get href() { return href; },
        set href(value) { href = value; },
        addEventListener: () => {},
    };
    const document = {
        getElementById: id => (id === 'theme-css' ? themeLink : null),
        documentElement: { style: {} },
        dispatchEvent: () => {},
    };
    const context = loadApp(['js/config.js', 'js/early-appearance.js', ...files], [], {
        globals: { document, localStorage, CustomEvent: class { constructor(type) { this.type = type; } } },
    });
    return { context, storage, themeHref: () => href, fontSize: () => document.documentElement.style.fontSize };
}

test('The early script applies the copy\'s theme and font size (Issue #411)', () => {
    const page = startPage(JSON.stringify({ theme: 'night', fontSizePx: 20 }));
    assert.strictEqual(page.themeHref(), 'css/themes/night.css');
    assert.strictEqual(page.fontSize(), '20px');
});

test('With no copy, the very first start, the page keeps Dark at the default size (Issue #411)', () => {
    const page = startPage(undefined);
    assert.strictEqual(page.themeHref(), DEFAULT_HREF);
    assert.strictEqual(page.fontSize(), undefined);
});

test('A bad copy, or a bad part of one, leaves that part as index.html has it (Issue #411)', () => {
    for (const stored of ['{not json', 'null', '7', '"night"', JSON.stringify({ theme: '../base', fontSizePx: '20' }),
        JSON.stringify({ theme: 'Night', fontSizePx: 99 }), JSON.stringify({ fontSizePx: 7.5 })]) {
        const page = startPage(stored);
        assert.strictEqual(page.themeHref(), DEFAULT_HREF, stored);
        assert.strictEqual(page.fontSize(), undefined, stored);
    }
    const sizeOnly = startPage(JSON.stringify({ theme: 'sepia', fontSizePx: 12 }));
    assert.strictEqual(sizeOnly.themeHref(), DEFAULT_HREF);
    assert.strictEqual(sizeOnly.fontSize(), '12px');
    const themeOnly = startPage(JSON.stringify({ theme: 'matrix', fontSizePx: 0 }));
    assert.strictEqual(themeOnly.themeHref(), 'css/themes/matrix.css');
    assert.strictEqual(themeOnly.fontSize(), undefined);
});

test('A theme or font size change writes the copy, and the next start paints with it (Issue #411)', async () => {
    const page = startPage(undefined, ['js/settings-manager.js']);
    const saved = [];
    page.context.DBManager = { put: async (store, record) => saved.push(record) };
    const SettingsManager = get(page.context, 'SettingsManager');
    const copy = () => JSON.parse(page.storage.get('appearance'));

    await SettingsManager.updateTheme('night');
    assert.deepStrictEqual(copy(), { theme: 'night', fontSizePx: 16 });
    await SettingsManager.updateFontSize(22);
    assert.deepStrictEqual(copy(), { theme: 'night', fontSizePx: 22 });
    assert.strictEqual(saved.length, 2, 'the settings are saved too: they stay the source of truth');

    const next = startPage(page.storage.get('appearance'));
    assert.strictEqual(next.themeHref(), 'css/themes/night.css');
    assert.strictEqual(next.fontSize(), '22px');
});

test('A failed settings save leaves the copy as the stored settings have it (Issue #411)', async () => {
    const page = startPage(JSON.stringify({ theme: 'dark', fontSizePx: 16 }), ['js/settings-manager.js']);
    page.context.DBManager = { put: async () => { throw new Error('write failed'); } };
    await assert.rejects(get(page.context, 'SettingsManager').updateTheme('night'));
    assert.deepStrictEqual(JSON.parse(page.storage.get('appearance')), { theme: 'dark', fontSizePx: 16 });
});

test('APP_CONFIG.THEMES is the Theme dropdown\'s list, and each has its stylesheet (Issue #411)', () => {
    const themes = get(startPage(undefined).context, 'APP_CONFIG.THEMES');
    const index = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
    const menu = index.match(/id="theme-dropdown-menu">([\s\S]*?)<\/div>\s*<\/div>/)[1];
    const listed = [...menu.matchAll(/data-value="([^"]+)"/g)].map(m => m[1]);
    assert.deepStrictEqual([...themes], listed);
    const files = fs.readdirSync(path.join(SRC, 'css', 'themes')).map(f => f.replace(/\.css$/, '')).sort();
    assert.deepStrictEqual([...themes].sort(), files);
});

test('The early script runs in <head>, after config.js and the theme\'s <link> (Issue #411)', () => {
    const index = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
    const head = index.slice(0, index.indexOf('</head>'));
    const link = head.indexOf('id="theme-css"');
    const config = head.indexOf('<script src="js/config.js">');
    const early = head.indexOf('<script src="js/early-appearance.js">');
    assert.ok(link >= 0 && link < config && config < early, 'theme link, then config.js, then early-appearance.js');
});
