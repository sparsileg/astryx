/**
 * conventions.test.js
 * A ratchet on CLAUDE.md's coding rules (Issue #454): static inline styles,
 * style literals set from JS, colour literals outside the theme files and
 * config.js, `|| <number>` defaults, setTimeout/setInterval with a literal
 * delay, and console.log. Each file's count of each pattern may not go above
 * tests/conventions-baseline.json.
 *
 * - A cleanup lowers the baseline in the same commit:
 *   `UPDATE_CONVENTIONS=1 node --test tests/conventions.test.js` writes the
 *   counts, and refuses to write a count above the one on record.
 * - A deliberate exception ends its line with `// conventions: allow (why)`
 *   instead of raising the baseline; whole-file exceptions are listed, with
 *   reasons, in tests/lib/conventions.js.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { scan, PATTERNS } = require('./lib/conventions');

const BASELINE_FILE = path.join(__dirname, 'conventions-baseline.json');

function counts() {
    const result = {};
    for (const [file, byPattern] of Object.entries(scan())) {
        for (const [name, lines] of Object.entries(byPattern)) {
            (result[file] ??= {})[name] = lines.length;
        }
    }
    return result;
}

test('No file has more breaks of a coding rule than the baseline (Issue #454)', () => {
    const current = counts();
    const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));

    if (process.env.UPDATE_CONVENTIONS) {
        const next = {};
        for (const [file, byPattern] of Object.entries(current)) {
            for (const [name, n] of Object.entries(byPattern)) {
                const was = baseline[file]?.[name];
                assert.ok(was === undefined || n <= was, `${file} ${name}: ${n} is above the baseline ${was}; fix it`);
                (next[file] ??= {})[name] = n;
            }
        }
        fs.writeFileSync(BASELINE_FILE, JSON.stringify(next, null, 2) + '\n');
        return;
    }

    const over = [];
    for (const [file, byPattern] of Object.entries(current)) {
        for (const [name, n] of Object.entries(byPattern)) {
            const allowed = baseline[file]?.[name] ?? 0;
            if (n > allowed) over.push(`${file}: ${name} ${n} (baseline ${allowed})`);
        }
    }
    assert.deepStrictEqual(over, [],
        'More breaks than the baseline. Fix them (CLAUDE.md coding rules), or end a deliberate line with ' +
        '`// conventions: allow (why)`.');
});

test('The baseline lists only files and patterns that exist, and nothing the code no longer breaks (Issue #454)', () => {
    const current = counts();
    const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));
    const stale = [];
    for (const [file, byPattern] of Object.entries(baseline)) {
        for (const [name, n] of Object.entries(byPattern)) {
            assert.ok(name in PATTERNS, `${file}: unknown pattern ${name}`);
            const now = current[file]?.[name] ?? 0;
            if (now < n) stale.push(`${file}: ${name} is ${now}, baseline ${n}`);
        }
    }
    assert.deepStrictEqual(stale, [],
        'The baseline is higher than the count: lower it with UPDATE_CONVENTIONS=1 so the cleanup stays.');
});

test('The patterns catch what they are for (Issue #454)', () => {
    const hit = (name, text) => (text.match(PATTERNS[name].regex) ?? []).length;
    assert.strictEqual(hit('staticStyleAttr', '<div style="color: red">'), 1);
    assert.strictEqual(hit('staticStyleAttr', '<div style="width: ${w}%">'), 0);
    assert.strictEqual(hit('styleLiteral', "el.style.display = 'none';"), 1);
    assert.strictEqual(hit('styleLiteral', 'el.style.width = `${w}px`;'), 0);
    assert.strictEqual(hit('cssText', "el.style.cssText = 'a:b';"), 1);
    assert.strictEqual(hit('colourLiteral', "color: '#fff'"), 1);
    assert.strictEqual(hit('colourLiteral', "background: rgb(1,2,3)"), 1);
    assert.strictEqual(hit('orNumber', 'x = a || 0;'), 1);
    assert.strictEqual(hit('orNumber', 'x = a ?? 0;'), 0);
    assert.strictEqual(hit('literalDelay', 'setTimeout(() => go(), 200);'), 1);
    assert.strictEqual(hit('literalDelay', 'setTimeout(go, 0);'), 0);
    assert.strictEqual(hit('literalDelay', 'setTimeout(go, APP_CONFIG.X);'), 0);
    assert.strictEqual(hit('consoleLog', "console.log('x')"), 1);
    assert.strictEqual(hit('consoleLog', "console.warn('x')"), 0);
});
