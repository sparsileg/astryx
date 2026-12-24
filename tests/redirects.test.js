/**
 * redirects.test.js
 * The web app's redirects (src/_redirects, Issue #529). Cloudflare applies
 * one even where a file exists at that address, so a rule that matches a
 * file of the app takes the file away from everyone on the web.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');

/** The rules' source paths as patterns: * is anything, :name one path part */
function patterns(text) {
    return text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#')).map(line => {
        const source = line.split(/\s+/)[0];
        const pattern = source.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:[A-Za-z]\w*/g, '[^/]+');
        return { source, regex: new RegExp(`^${pattern}$`) };
    });
}

/** The addresses the app's files are served at; a folder's index.html is also the folder */
const addresses = fs.readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => '/' + path.relative(SRC, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .flatMap(file => file.endsWith('/index.html') ? [file, file.slice(0, -'index.html'.length)] : [file]);

const caught = text => patterns(text).flatMap(({ source, regex }) =>
    addresses.filter(address => regex.test(address)).map(address => `${source} catches ${address}`));

test('No redirect catches a file of the app', () => {
    assert.ok(addresses.includes('/help/astryx-guide.json'));
    assert.deepStrictEqual(caught(fs.readFileSync(path.join(SRC, '_redirects'), 'utf8')), []);
});

test('The check finds the rule that hid the Guide', () => {
    assert.ok(caught('/help/* https://astryx.tools/x.pdf 301').includes('/help/* catches /help/astryx-guide.json'));
});
