/**
 * imaging-programs.test.js
 * Pattern-based Imaging Programs (a catalogue prefix and a maximum number):
 * which designations count, and progress (Issue #306). Saving the dialog
 * again updates the program it made (Issue #516).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/utils-html.js', 'js/imaging-log-manager.js', 'js/imaging-log-view.js']);
const { ImagingLogManager, ImagingLogView } = get(context, '({ ImagingLogManager, ImagingLogView })');

// Targets whose Other field gives a second designation
const TARGETS = { 'M 51': { object: 'M 51', other: 'NGC 5194, Whirlpool' } };
context.DataManager = { getTarget: name => TARGETS[name] };

const NGC_110 = { id: 1, catalogPrefix: 'NGC', maxNumber: 110 };

function progress(program, designations) {
    return ImagingLogManager.programProgress(program, designations.map((d, i) => ({ id: i, status: 'Completed', targetDesignations: [d] })));
}

test('A number above the program maximum does not match (Issue #306)', () => {
    assert.strictEqual(ImagingLogManager.patternNumber('NGC 7000', 'NGC', 110), null);
    assert.strictEqual(ImagingLogManager.patternNumber('NGC 110', 'NGC', 110), 110);
    assert.strictEqual(ImagingLogManager.patternNumber('NGC 0', 'NGC', 110), null);
    assert.strictEqual(ImagingLogManager.patternNumber('IC 10', 'NGC', 110), null);
});

test('Spacing and suffix variants are one catalogue number (Issue #306)', () => {
    for (const d of ['NGC 52', 'NGC52', 'ngc 52', 'NGC 52A']) {
        assert.strictEqual(ImagingLogManager.patternNumber(d, 'NGC', 110), 52, d);
    }
});

test('Progress counts each number once and never passes the program size (Issue #306)', () => {
    const p = progress(NGC_110, ['NGC 52', 'NGC52', 'NGC 52A', 'NGC 7000', 'NGC 1']);
    assert.strictEqual(p.imaged, 2);
    assert.strictEqual(p.total, 110);

    const small = { id: 2, catalogPrefix: 'NGC', maxNumber: 2 };
    const full = progress(small, ['NGC 1', 'NGC 2', 'NGC 2A', 'NGC 3', 'NGC 5194']);
    assert.strictEqual(full.imaged, 2);
    assert.strictEqual(full.percentage, '100.0');
});

test('A designation from the Other field counts, once with its primary (Issue #306)', () => {
    const m = { id: 3, catalogPrefix: 'NGC', maxNumber: 7840 };
    const matches = ImagingLogManager.patternMatches(m, [{ targetDesignations: ['M 51'] }, { targetDesignations: ['NGC 5194A'] }]);
    assert.deepStrictEqual([...matches.keys()], [5194]);
    assert.deepStrictEqual([...matches.get(5194)], ['NGC 5194', 'NGC 5194A']);
});

test('Saving a Manual List again updates the program the first Save made, and a double click saves once (Issue #516)', async () => {
    const programs = new Map();
    const values = { 'program-name': 'Winter', 'program-targets': 'M 51\nM 999' };
    Object.assign(context, {
        document: { getElementById: id => (id in values ? { value: values[id] } : id === 'program-type-pattern' ? { checked: false } : null) },
        UIManager: { showToast: () => {}, markDataChanged: () => {}, closeModal: () => {} },
        DBManager: {
            put: async (store, record) => {
                await new Promise(resolve => setImmediate(resolve));
                const id = record.id ?? programs.size + 1;
                programs.set(id, { ...record, id });
                return id;
            },
            get: async (store, id) => structuredClone(programs.get(id)),
        },
        console,
    });
    ImagingLogManager.matchProgramTargets = async text => ({
        matched: text.split('\n').filter(line => line !== 'M 999').map(line => ({ target: { object: line } })), failed: [] });
    ImagingLogManager.onePerObject = targets => targets.map(t => t.object);
    ImagingLogView.renderProgramsList = async () => {};

    let save;
    ImagingLogView.openModal = (template, title, onAction) => { save = () => onAction('import', null); };
    context.setTimeout = () => {};
    ImagingLogView.showImportProgramModal();
    await Promise.all([save(), save()]);
    assert.strictEqual(programs.size, 1);
    // The failed line put right, and Save again
    values['program-targets'] = 'M 51\nM 52';
    await save();
    assert.strictEqual(programs.size, 1);
    assert.deepStrictEqual([...programs.get(1).targetDesignations], ['M 51', 'M 52']);

    // A dialog opened afresh makes another
    ImagingLogView.showImportProgramModal();
    await save();
    assert.strictEqual(programs.size, 2);
});
