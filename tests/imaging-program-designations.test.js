/**
 * imaging-program-designations.test.js
 * Against the real catalogue: a Manual List program counts a target imaged
 * under another designation, an import makes one program target per
 * object (Issue #394), and every catalog the Catalog Pattern prefix list
 * offers matches its own designations, Sharpless included (Issue #395).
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

const completed = designations => designations.map((d, i) => ({ id: i, status: 'Completed', targetDesignations: [d] }));

test("A Manual List counts targets imaged under another designation: M 31 and NGC 224 once (Issues #394, #560)", () => {
    const projects = completed(['NGC 1976', 'C 9', 'M 31', 'M 45']);
    const program = { name: 'Mixed', targetDesignations: ['M 42', 'M 31', 'NGC 224', 'Sh 2-155', 'M 45'] };
    const progress = ImagingLogManager.programProgress(program, projects);
    assert.strictEqual(progress.imaged, 4);
    assert.strictEqual(progress.total, 4);
    const isImaged = ImagingLogManager.imagedTest(projects);
    assert.deepStrictEqual(program.targetDesignations.filter(d => !isImaged(d)), [], 'nothing yet to be imaged');
});

test('A program saved with one object under two designations counts it once (Issue #560)', () => {
    const program = { name: 'Supernova Remnants', targetDesignations: ['C 33', 'IC 443', 'M 1', 'NGC 1952', 'NGC 6992', 'Not in the catalogue'] };
    const targets = ImagingLogManager.manualTargets(program);
    assert.deepStrictEqual([...targets].map(t => t.designation), ['C 33', 'IC 443', 'M 1', 'Not in the catalogue']);
    for (const name of ['M 1', 'NGC 1952', 'Sh 2-244']) {
        const { imaged, total, percentage } = ImagingLogManager.programProgress(program, completed([name]));
        assert.deepStrictEqual([imaged, total, percentage], [1, 4, '25.0'], name);
    }
    assert.strictEqual(ImagingLogManager.programProgress(program, completed(['M 1', 'NGC 1952'])).imaged, 1, 'imaged under both');
});

test('A Manual List target is not imaged through a designation two objects share (Issue #394)', () => {
    // IC 703 and IC 704 both list NGC 3704, and neither lists the other
    const isImaged = ImagingLogManager.imagedTest(completed(['IC 703']));
    assert.strictEqual(isImaged('NGC 3704'), true, 'IC 703 lists NGC 3704');
    assert.strictEqual(isImaged('IC 704'), false);
});

test('An import of "M 31" and "NGC 224", or a line twice, makes one program target (Issue #394)', () => {
    const records = ['M 31', 'NGC 224', 'M 42', 'M 42', 'NGC 1976'].map(d => DataManager.getTarget(d) ?? assert.fail(`${d} not in catalogue`));
    assert.deepStrictEqual([...ImagingLogManager.onePerObject(records)], ['M 31', 'M 42']);
});

test('Every catalog the prefix list offers matches its own designations, and Sharpless is "Sh 2-" (Issue #395)', () => {
    const prefixes = ImagingLogManager.catalogPrefixes(DataManager.targetDatabase);
    for (const expected of ['M', 'NGC', 'IC', 'C', 'B', 'Sh 2-', 'Abell', 'Arp']) {
        assert.ok(prefixes.includes(expected), `${expected} offered`);
    }
    assert.ok(!prefixes.some(prefix => / NED$/.test(prefix)), 'no NGC/IC component stems');
    for (const prefix of prefixes) {
        const own = DataManager.targetDatabase.filter(t => t.object.match(/^(.*?)\d+[A-Za-z]*$/)?.[1].trim() === prefix);
        assert.ok(own.every(t => ImagingLogManager.catalogNumber(t.object, prefix) !== null), `${prefix} matches its own targets`);
    }
});

test('A Sharpless program counts Sh 2-155, and the Cave Nebula imaged as C 9 (Issue #395)', () => {
    const program = { name: 'Sharpless', catalogPrefix: 'Sh 2-', maxNumber: 313 };
    assert.strictEqual(ImagingLogManager.programProgress(program, completed(['Sh 2-155'])).imaged, 1);
    assert.strictEqual(ImagingLogManager.programProgress(program, completed(['C 9'])).imaged, 1);
});
