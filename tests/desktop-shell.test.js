/**
 * desktop-shell.test.js
 * The desktop shell and release checks that read the source (Issue #446):
 * the CSP allows every host the app fetches, the app's version agrees with
 * Cargo's, and the capability file grants each Tauri fs function the JS
 * calls and no scope outside the app's data folder.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const APP_CONFIG = get(loadApp(['js/config.js']), 'APP_CONFIG');

const INDEX = read('src/index.html');
const CSP = Object.fromEntries(INDEX.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]
    .split(';').map(d => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));

/** Every URL in a config value, however deeply nested */
const urlsIn = value => (typeof value === 'string' ? (/^https?:\/\//.test(value) ? [value] : [])
    : value && typeof value === 'object' ? Object.values(value).flatMap(urlsIn) : []);

test('connect-src allows every host the app fetches: the APIS, the DSS mirrors and the target data (Issue #446)', () => {
    const fetched = [...urlsIn(APP_CONFIG.APIS), APP_CONFIG.TARGET_REMOTE_DATA_URL];
    assert.ok(fetched.length >= 7, 'Open-Meteo, five mirrors, the target data');
    const missing = fetched.filter(url => !CSP['connect-src'].includes(new URL(url).origin));
    assert.deepStrictEqual(missing, []);
});

test('the CSP lets Tauri use its IPC protocol and allows no base or form target; the web headers forbid framing (Issue #358)', () => {
    assert.ok(CSP['connect-src'].includes('ipc:'), 'ipc: (Linux, macOS)');
    assert.ok(CSP['connect-src'].includes('http://ipc.localhost'), 'http://ipc.localhost (Windows)');
    assert.deepStrictEqual(CSP['base-uri'], ["'none'"]);
    assert.deepStrictEqual(CSP['form-action'], ["'none'"]);

    const all = read('src/_headers').split('\n/*\n')[1];
    assert.match(all, /Content-Security-Policy: frame-ancestors 'none'/);
    assert.match(all, /X-Content-Type-Options: nosniff/);
});

test('APP_CONFIG.APP_VERSION matches Cargo.toml\'s [package] version and Cargo.lock\'s astryx entry (Issue #446)', () => {
    const toml = read('src-tauri/Cargo.toml').match(/^\[package\][^[]*?^version\s*=\s*"([^"]+)"/m);
    const lock = read('src-tauri/Cargo.lock').match(/^name = "astryx"\nversion = "([^"]+)"/m);
    assert.ok(toml && lock, 'both versions are found');
    assert.deepStrictEqual([toml[1], lock[1]], [APP_CONFIG.APP_VERSION, APP_CONFIG.APP_VERSION]);
});

/** The functions of a Tauri plugin the JS calls, written either way */
function pluginCalls(plugin) {
    const calls = new Set();
    const dir = path.join(ROOT, 'src', 'js');
    for (const file of fs.readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.js'))) {
        const text = fs.readFileSync(path.join(dir, file), 'utf8');
        for (const [, fn] of text.matchAll(new RegExp(`__TAURI__\\.${plugin}\\.(\\w+)`, 'g'))) calls.add(fn);
        for (const [, names] of text.matchAll(new RegExp(`\\{([\\w\\s,]+)\\}\\s*=\\s*window\\.__TAURI__\\.${plugin}\\b`, 'g'))) {
            names.split(',').map(n => n.trim()).filter(Boolean).forEach(n => calls.add(n));
        }
    }
    return calls;
}

test('the capability file grants each fs function the JS calls, and no scope outside the app\'s data folder (Issue #446)', () => {
    const { permissions } = JSON.parse(read('src-tauri/capabilities/default.json'));
    const kebab = name => name.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);
    const fsCalls = [...pluginCalls('fs')];
    assert.ok(fsCalls.includes('readTextFile') && fsCalls.includes('readDir'), 'both ways of calling are found');
    assert.deepStrictEqual(fsCalls.filter(fn => !permissions.includes(`fs:allow-${kebab(fn)}`)), [], 'fs functions with no permission');

    // Every plugin the JS uses is granted something
    for (const plugin of ['dialog', 'opener']) {
        assert.ok(pluginCalls(plugin).size > 0 && permissions.some(p => p.startsWith(`${plugin}:`)), plugin);
    }
    // Closing the window after its backup (Issue #555)
    assert.ok(permissions.includes('core:window:allow-destroy'));
    // Scopes are only the app's data folder: no Downloads, home or object scopes (#359)
    const scopes = permissions.filter(p => typeof p !== 'string' || p.includes(':scope'));
    assert.deepStrictEqual(scopes, ['fs:scope-appdata-recursive']);
});
