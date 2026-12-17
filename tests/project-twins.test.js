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

const context = loadApp(['js/config.js', 'js/data-manager.js', 'js/imaging-log-manager.js', 'js/utils-csv.js']);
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
