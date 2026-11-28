/**
 * theme-colors.test.js
 * Views that compute a colour per data point mix between two theme
 * colours (Issue #404), and every theme defines the same variables
 * (CLAUDE.md: "Per-theme variables go in every theme file").
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/utils-color.js']);
const ColorUtils = get(context, 'ColorUtils');

test('ColorUtils.parse reads the forms the theme files use', () => {
    assert.deepStrictEqual({ ...ColorUtils.parse('#fff') }, { r: 255, g: 255, b: 255, a: 1 });
    assert.deepStrictEqual({ ...ColorUtils.parse('#4d1111') }, { r: 77, g: 17, b: 17, a: 1 });
    assert.deepStrictEqual({ ...ColorUtils.parse('#00000080') }, { r: 0, g: 0, b: 0, a: 128 / 255 });
    assert.deepStrictEqual({ ...ColorUtils.parse('rgb(200, 112, 0)') }, { r: 200, g: 112, b: 0, a: 1 });
    assert.deepStrictEqual({ ...ColorUtils.parse('rgba(255, 255, 0, 0.5)') }, { r: 255, g: 255, b: 0, a: 0.5 });
    assert.strictEqual(ColorUtils.parse('red'), null);
});

test('Mixing black to white gives the grey the views computed before themes (Issue #404)', () => {
    for (let i = 0; i <= 100; i++) {
        const score = i / 100;
        const grey = Math.round(255 * (1 - score));
        assert.strictEqual(ColorUtils.mix('#000000', '#ffffff', 1 - score), `rgb(${grey},${grey},${grey})`, `score ${score}`);
    }
    assert.strictEqual(ColorUtils.mix('#000000', '#ffffff', 2), 'rgb(255,255,255)', 'clamped');
    assert.strictEqual(ColorUtils.mix('rgba(0,0,0,0)', 'rgba(0,0,0,1)', 0.5), 'rgba(0,0,0,0.5)');
});

test('Every theme file defines the same variables', () => {
    const dir = path.join(__dirname, '..', 'src', 'css', 'themes');
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.css'));
    const vars = Object.fromEntries(files.map(f => [f,
        new Set([...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]))]));
    const all = new Set(files.flatMap(f => [...vars[f]]));
    for (const f of files) {
        const missing = [...all].filter(v => !vars[f].has(v));
        assert.deepStrictEqual(missing, [], `${f} is missing ${missing.join(', ')}`);
    }
});
