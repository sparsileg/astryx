/**
 * project-twins.test.js
 * Against the real catalogue: a project holds one name an object, whichever
 * it is, and its search finds it under the object's other names (Issue #498).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/astro-target.js', 'js/data-manager.js', 'js/imaging-log-manager.js', 'js/utils-csv.js']);
const { DataManager, ImagingLogManager, CSVUtils } = get(context, '({ DataManager, ImagingLogManager, CSVUtils })');

// The real catalogue, as the app loads it
const DATA_DIR = path.join(__dirname, '..', 'src', 'data');
const meta = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'targets-meta.json'), 'utf8'));
DataManager.targetDatabase = CSVUtils.parseTargetCSV(fs.readFileSync(path.join(DATA_DIR, meta.filename), 'utf8')).targets;

// Cross-realm arrays compared as plain data
const plain = value => JSON.parse(JSON.stringify(value));

test('Each name of the Tadpole finds whichever one a project holds, in either order (Issue #498)', () => {
    const names = ['IC 410', 'Sh 2-236', 'LBN 807'];
    for (const held of names) {
        for (const added of names) {
            assert.strictEqual(ImagingLogManager.sameObjectIn(added, [held]), held, `${added} with ${held} held`);
        }
    }
    assert.strictEqual(ImagingLogManager.sameObjectIn('NGC 1976', ['M 43', 'M 42']), 'M 42');
});

test('Different objects in one frame, and a name the catalogue lacks, are not the same object (Issue #498)', () => {
    assert.strictEqual(ImagingLogManager.sameObjectIn('M 43', ['M 42']), null, 'M 43 is its own object');
    assert.strictEqual(ImagingLogManager.sameObjectIn('Not A Target 1', ['M 42']), null);
    assert.strictEqual(ImagingLogManager.sameObjectIn('Not A Target 1', ['Not A Target 1']), 'Not A Target 1');
});

test('A project saved with two names of one object lists them, in its order (Issue #498)', () => {
    assert.deepStrictEqual(plain(ImagingLogManager.heldTwice(['LBN 807', 'M 42', 'IC 410', 'Sh 2-236', 'NGC 1976'])),
        [['LBN 807', 'IC 410', 'Sh 2-236'], ['M 42', 'NGC 1976']]);
    assert.deepStrictEqual(plain(ImagingLogManager.heldTwice(['M 42', 'M 43'])), []);
});

test('The project search finds a project by its name, its targets, and their other names (Issue #498)', () => {
    const project = { name: 'Tadpole in Ha', targetDesignations: ['LBN 807'] };
    for (const query of ['tadpole', 'lbn 807', 'ic 410', 'sh 2-236']) {
        assert.ok(ImagingLogManager.projectMatches(project, query), query);
    }
    assert.ok(!ImagingLogManager.projectMatches(project, 'm 42'));
    assert.ok(ImagingLogManager.projectMatches({ name: 'x', targetDesignations: ['Not A Target 1'] }, 'not a target'),
        'a name the catalogue lacks is matched as saved');
});

test('The project search ignores case and spaces, in names and designations alike (Issue #551)', () => {
    const finds = (project, ...queries) => queries.forEach(query =>
        assert.ok(ImagingLogManager.projectMatches(project, query), `${query} in ${JSON.stringify(project)}`));
    finds({ name: 'x', targetDesignations: ['M 100'] }, 'm100', 'M 100', 'm 100', 'ngc4321');
    finds({ name: 'x', targetDesignations: ['LBN 807'] }, 'ic410', 'sh2-236', 'lbn807');
    finds({ name: 'M 100 wide field', targetDesignations: [] }, 'm100', 'M 100', '100wide');
    finds({ name: 'M100', targetDesignations: [] }, 'm 100');
});

test('A pasted list adds each object once, whatever name a line gives it (Issue #553)', () => {
    const add = (lines, held = []) => plain(ImagingLogManager.targetsFromList(lines, held));
    assert.deepStrictEqual(add(['m100', 'NGC 4312', 'NGC4321']), { added: ['M 100', 'NGC 4312'], alreadyIn: 1, moving: 0, notFound: [] });
    assert.deepStrictEqual(add(['M 100 / NGC 4321', 'M 1 (Crab Nebula)', 'Crab Nebula (NGC 1952)']).added, ['M 100', 'M 1']);
    assert.strictEqual(add(['M 100'], ['NGC 4321']).alreadyIn, 1, 'held under another name');

    // UGC 7442 is only in NGC 4312's Other field: it adds NGC 4312, and not twice
    assert.ok(!DataManager.isTargetName('UGC 7442'));
    assert.deepStrictEqual(add(['UGC 7442', 'ngc 4312']), { added: ['NGC 4312'], alreadyIn: 1, moving: 0, notFound: [] });
    assert.strictEqual(add(['ugc7442'], ['NGC 4312']).alreadyIn, 1);

    assert.deepStrictEqual(add(['Ceres (MP 1)', 'XYZ 12', 'M 100']), { added: ['M 100'], alreadyIn: 0, moving: 1, notFound: ['XYZ 12'] });
});
