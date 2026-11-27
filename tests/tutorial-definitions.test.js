/**
 * tutorial-definitions.test.js
 * The tutorial definitions checked without a browser (Issue #450): each
 * step's fields, the nextTutorial chain, every selector a step targets
 * appearing in the app's source, and the Guide's target database figures
 * matching targets-meta.json.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const tutorialFiles = fs.readdirSync(path.join(SRC, 'js', 'tutorials')).map(f => `js/tutorials/${f}`);
const context = loadApp(['js/config.js', ...tutorialFiles, 'js/tutorial-registry.js', 'js/tutorial-manager.js']);
const tutorials = JSON.parse(get(context, 'JSON.stringify(TUTORIAL_REGISTRY.tutorials)'));

test('Every step has its fields, a known type and waitFor, and an id unique in its tutorial; a click step has a target (Issue #450)', () => {
    assert.strictEqual(Object.keys(tutorials).length, tutorialFiles.length, 'every tutorial file is registered');
    const problems = [];
    for (const [id, tutorial] of Object.entries(tutorials)) {
        if (tutorial.id !== id) problems.push(`${id}: registered as ${id}, id ${tutorial.id}`);
        for (const field of ['title', 'version']) if (!tutorial[field]) problems.push(`${id}: no ${field}`);
        const seen = new Set();
        tutorial.steps.forEach((step, i) => {
            const where = `${id} step ${i + 1} (${step.id})`;
            for (const field of ['id', 'type', 'title', 'body', 'waitFor']) if (!step[field]) problems.push(`${where}: no ${field}`);
            if (!['modal', 'callout'].includes(step.type)) problems.push(`${where}: type ${step.type}`);
            if (!['next', 'click'].includes(step.waitFor)) problems.push(`${where}: waitFor ${step.waitFor}`);
            if (step.waitFor === 'click' && !step.target) problems.push(`${where}: a click with no target`);
            if (seen.has(step.id)) problems.push(`${where}: id repeated`);
            seen.add(step.id);
        });
    }
    assert.deepStrictEqual(problems, []);
});

test('The nextTutorial chain from Getting Started visits every tutorial once and ends at Log Analysis (Issue #450)', () => {
    const chain = [];
    for (let id = 'getting-started'; id; id = tutorials[id].nextTutorial) {
        assert.ok(tutorials[id], `${id} is registered`);
        assert.ok(!chain.includes(id), `${id} visited twice`);
        chain.push(id);
    }
    assert.deepStrictEqual([...chain].sort(), Object.keys(tutorials).sort(), 'every tutorial is on the chain');
    assert.strictEqual(chain.at(-1), 'log-analysis');
});

test('The Tutorials menu lists every tutorial in the nextTutorial chain\'s order (Issue #448)', () => {
    const ordered = get(context, 'TutorialManager.tutorialsInOrder().map(t => t.id)');
    const chain = [];
    for (let id = 'getting-started'; id; id = tutorials[id].nextTutorial) chain.push(id);
    assert.deepStrictEqual([...ordered], chain);
    assert.strictEqual(ordered.length, Object.keys(tutorials).length);
});

test('Every #id, .class and [attribute] a step targets appears in index.html or the app\'s scripts (Issue #450)', () => {
    // A text search: it can't tell whether the element shows; the browser run does that
    const jsDir = path.join(SRC, 'js');
    const source = [fs.readFileSync(path.join(SRC, 'index.html'), 'utf8'),
        ...fs.readdirSync(jsDir, { recursive: true })
            .filter(f => f.endsWith('.js') && !f.startsWith('tutorials'))
            .map(f => fs.readFileSync(path.join(jsDir, f), 'utf8'))].join('\n');
    const targets = Object.values(tutorials).flatMap(t => t.steps.map(s => s.target).filter(Boolean));
    assert.ok(targets.length > 100, `${targets.length} targets`);

    const missing = new Set();
    for (const target of targets) {
        for (const [, name] of target.matchAll(/#([\w-]+)/g)) {
            // A numbered ID built in a template: optimizer-card-${index}
            const built = name.match(/^(.*-)\d+$/);
            if (!source.includes(`"${name}"`) && !source.includes(`'${name}'`)
                && !(built && source.includes(`"${built[1]}\${`))) missing.add(`#${name}`);
        }
        for (const [, name] of target.replace(/\[[^\]]*\]/g, '').matchAll(/\.([\w-]+)/g)) {
            if (!new RegExp(`[\\s"'\`.]${name}[\\s"'\`]`).test(source)) missing.add(`.${name}`);
        }
        for (const [, attr, value] of target.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
            const written = value === undefined ? attr : `${attr}="${value}"`;
            if (!source.includes(written) && !(value !== undefined && source.includes(value) && source.includes(attr))) missing.add(`[${written}]`);
        }
    }
    assert.deepStrictEqual([...missing], []);
});

test('The Guide\'s target database figures match targets-meta.json (Issue #450)', () => {
    const meta = JSON.parse(fs.readFileSync(path.join(SRC, 'data', 'targets-meta.json'), 'utf8'));
    const chapters = path.join(ROOT, 'guide', 'chapters');
    const appendix = fs.readFileSync(path.join(chapters, 'appendix-target-database.md'), 'utf8');
    const generated = new Date(meta.generated.replace(' UTC', 'Z').replace(' ', 'T'))
        .toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
    const statement = `target database t${meta.version},\ngenerated on ${generated}, which holds ${meta.count.toLocaleString('en-US')} targets.`;
    assert.ok(appendix.includes(statement), `the appendix says "${statement}"`);

    // "over 14,000" elsewhere in the Guide rounds the count down to the thousand
    const over = `over ${(Math.floor(meta.count / 1000) * 1000).toLocaleString('en-US')}`;
    const stale = fs.readdirSync(chapters).flatMap(file => [...fs.readFileSync(path.join(chapters, file), 'utf8')
        .matchAll(/over (\d{1,3},\d{3})/g)].filter(m => m[0] !== over).map(m => `${file}: ${m[0]}`));
    assert.deepStrictEqual(stale, []);
});
