/**
 * target-meta.test.js
 * What the target database's targets-meta.json says about it (Issue #477):
 * its catalogue table lists every catalogue the CSV uses, with its
 * designation prefixes and display rank, and the filter shows the ranked
 * twin; its renames lead a name saved under an earlier database to the
 * target. DataManager keeps both with the stored targets, replacing ones
 * saved for another version.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');
const { catalogues } = require('./lib/catalogues');

const context = loadApp(['js/config.js', 'js/utils-csv.js', 'js/data-manager.js', 'js/todo-manager.js', 'js/target-filter.js']);
const { CSVUtils, DataManager, ToDoManager, TargetFilter } =
    get(context, '({ CSVUtils, DataManager, ToDoManager, TargetFilter })');

const dataDir = path.join(__dirname, '..', 'src', 'data');
const meta = JSON.parse(fs.readFileSync(path.join(dataDir, 'targets-meta.json'), 'utf8'));
const { targets } = CSVUtils.parseTargetCSV(fs.readFileSync(path.join(dataDir, meta.filename), 'utf8'));

test('The table lists every catalogue the targets use, with its count', () => {
    const counts = {};
    for (const t of targets) counts[t.catalogue] = (counts[t.catalogue] ?? 0) + 1;
    assert.deepStrictEqual(Object.fromEntries(catalogues.map(c => [c.name, c.count])), counts);
});

test('Prefixes name their catalogue; Pal and RCW are Extra; an unknown prefix none', () => {
    DataManager.setTargetMeta(meta);
    for (const [prefix, name] of [['M', 'Messier'], ['Sh', 'Sharpless'], ['C', 'Caldwell'], ['B', 'Barnard'],
        ['SNR', 'SNR'], ['MP', 'Minor Planet'], ['RCW', 'Extra'], ['Pal', 'Extra'], ['UGC', '']]) {
        assert.strictEqual(DataManager.catalogueForPrefix(prefix), name, prefix);
    }
});

test('The filter shows the ranked twin; an unranked catalogue loses to a ranked one', () => {
    DataManager.setTargetMeta(meta);
    const m1 = { object: 'M 1', catalogue: 'Messier', group: 'NGC 1952' };
    const ngc = { object: 'NGC 1952', catalogue: 'NGC', group: 'NGC 1952' };
    const snr = { object: 'SNR G184.6-05.8', catalogue: 'SNR', group: 'NGC 1952' };
    for (const order of [[snr, ngc, m1], [m1, snr, ngc], [ngc, m1, snr]]) {
        assert.deepStrictEqual([...TargetFilter.deduplicateTwins(order)].map(t => t.object), ['M 1']);
    }
});

test('Each group of twins is named after one of its members, and M 1, NGC 1952 and Sh 2-244 are one (Issue #477)', () => {
    assert.strictEqual(meta.format, 3);
    const byObject = new Map(targets.map(t => [t.object, t]));
    const bad = targets.filter(t => t.group !== null && byObject.get(t.group)?.group !== t.group);
    assert.deepStrictEqual([...bad.map(t => `${t.object}: ${t.group}`)], []);
    const crab = ['M 1', 'NGC 1952', 'Sh 2-244', 'SNR G184.6-05.8'].map(name => DataManager.twinKey(byObject.get(name)));
    assert.strictEqual(new Set(crab).size, 1, crab.join(', '));
    DataManager.setTargetMeta(meta);
    const shown = TargetFilter.deduplicateTwins(targets);
    assert.ok(shown.some(t => t.object === 'M 1') && !shown.some(t => t.object === 'NGC 1952'));
    assert.strictEqual(shown.length, new Set(targets.map(t => DataManager.twinKey(t))).size);
});

test('Only twins are shown once: names in Other alone keep both, as a pair does (Issue #477)', () => {
    DataManager.setTargetMeta(meta);
    const a = { object: 'NGC 1741A', catalogue: 'NGC', other: 'MCG - 1-13- 45', group: null };
    const b = { object: 'NGC 1741B', catalogue: 'NGC', other: 'MCG - 1-13- 45', group: null };
    assert.deepStrictEqual([...TargetFilter.deduplicateTwins([a, b])].map(t => t.object), ['NGC 1741A', 'NGC 1741B']);
});

test('Each rename leads from a former name to a target, and no former name is still one', () => {
    const objects = new Set(targets.map(t => t.object));
    assert.ok(Object.keys(meta.renames).length > 0);
    for (const [old, name] of Object.entries(meta.renames)) {
        assert.ok(objects.has(name), name);
        assert.ok(!objects.has(old), old);
    }
});

test('A name saved under an earlier database finds the renamed target', () => {
    DataManager.setTargetMeta(meta);
    DataManager.targetDatabase = [...targets];
    const snr = DataManager.getTarget('SNR G179.+02.6');
    assert.strictEqual(snr?.object, 'SNR G179.0+02.6');
    assert.strictEqual(DataManager.currentTargetName('SNR G179.+02.6'), 'SNR G179.0+02.6');
    assert.strictEqual(DataManager.currentTargetName('M 31'), 'M 31');
    assert.deepStrictEqual([...TargetFilter.getTargetDesignators(snr)].slice(0, 2), ['SNR G179.0+02.6', 'SNR G179.+02.6']);
});

test('A To Do entry under the former name lists the target, and removing the target removes it', async () => {
    DataManager.setTargetMeta(meta);
    DataManager.targetDatabase = [...targets];
    const deleted = [];
    context.DBManager = { delete: async (store, id) => { deleted.push(id); } };
    context.document = { dispatchEvent: () => {} };
    context.CustomEvent = class {};
    ToDoManager.toDoList = [{ targetId: 'SNR G179.+02.6' }];
    assert.deepStrictEqual([...ToDoManager.getToDoTargets()].map(t => t.object), ['SNR G179.0+02.6']);
    assert.strictEqual(ToDoManager.isInToDoList('SNR G179.0+02.6'), true);
    await ToDoManager.removeFromToDoList('SNR G179.0+02.6');
    assert.deepStrictEqual(deleted, ['SNR G179.+02.6']);
    assert.strictEqual(ToDoManager.toDoList.length, 0);
});

/** DataManager over a settings store, and the metas and notes files the sources serve */
function stub(settings, metas, notesFiles = {}) {
    const puts = [];
    context.DBManager = {
        get: async (store, id) => settings[id],
        put: async (store, record) => { settings[record.id] = record; puts.push(record); },
    };
    DataManager.targetSources = () => metas.map((meta, i) => ({ base: String(i), remote: i > 0 }));
    DataManager.fetchTargetMeta = async base => metas[Number(base)];
    DataManager._fetchWithTimeout = async url => ({ ok: url in notesFiles, json: async () => notesFiles[url] });
    return puts;
}
const SNR_ONLY = [{ name: 'SNR', prefixes: ['SNR'], rank: null, count: 1 }];
const RENAMES = { 'SNR G179.+02.6': 'SNR G179.0+02.6' };

test('A table saved with the stored version is used as it is', async () => {
    const saved = { version: '7', catalogues: SNR_ONLY, renames: RENAMES, diameters: {}, notes: {}, notesVersion: '7' };
    const puts = stub({ 'target-version': { value: '7' }, 'target-meta': { value: saved } }, []);
    await DataManager.loadTargetMeta();
    assert.strictEqual(DataManager.catalogueForPrefix('SNR'), 'SNR');
    assert.strictEqual(DataManager.catalogueForPrefix('M'), '');
    assert.strictEqual(DataManager.currentTargetName('SNR G179.+02.6'), 'SNR G179.0+02.6');
    assert.strictEqual(puts.length, 0);
});

test("A table for another version is replaced from the stored version's meta, and saved", async () => {
    const settings = { 'target-version': { value: '8' }, 'target-meta': { value: { version: '7', catalogues: SNR_ONLY, renames: {} } } };
    const puts = stub(settings, [{ version: 9, catalogues: SNR_ONLY }, { version: 8, catalogues, renames: RENAMES }]);
    await DataManager.loadTargetMeta();
    assert.strictEqual(DataManager.catalogueForPrefix('M'), 'Messier');
    assert.strictEqual(DataManager.currentTargetName('SNR G179.+02.6'), 'SNR G179.0+02.6');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(puts)), [{ id: 'target-meta', value: { version: '8', catalogues, renames: RENAMES, diameters: {}, notes: {}, notesVersion: '8' } }]);
});

test("A table saved without its version's notes is replaced by the stored version's, or kept when there is none (Issue #530)", async () => {
    // As 1.133.0 saved it from a database whose notes are in their own file
    const saved = { version: '7', catalogues: SNR_ONLY, renames: RENAMES, notes: {} };
    const stored = () => ({ 'target-version': { value: '7' }, 'target-meta': { value: saved } });
    const notes = { 'M 1': 'A note.' };
    let puts = stub(stored(), [{ version: 7, catalogues, renames: RENAMES, notesFilename: 'n7.json' }], { '0n7.json': notes });
    await DataManager.loadTargetMeta();
    assert.deepStrictEqual(JSON.parse(JSON.stringify(puts)), [{ id: 'target-meta', value: { version: '7', catalogues, renames: RENAMES, diameters: {}, notes, notesVersion: '7' } }]);
    puts = stub(stored(), [{ version: 9, catalogues }]);
    await DataManager.loadTargetMeta();
    assert.strictEqual(DataManager.catalogueForPrefix('M'), '', "the saved version's table");
    assert.strictEqual(puts.length, 0);
});

test("When a new database's notes can't be read, the stored ones stay and the next start reads them (Issue #530)", async () => {
    const old = { version: '7', catalogues: SNR_ONLY, renames: {}, notes: { 'M 1': 'Old.' }, notesVersion: '7' };
    const settings = { 'target-version': { value: '8' }, 'target-meta': { value: old } };
    const meta = { version: 8, catalogues, notesFilename: 'n8.json' };
    const kept = await (stub(settings, [meta]), DataManager.storedTargetMeta(meta, '0'));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(kept)), { version: '8', catalogues, renames: {}, diameters: {}, notes: old.notes, notesVersion: '7' });
    settings['target-meta'] = { value: kept };
    let puts = stub(settings, []);
    await DataManager.loadTargetMeta();
    assert.deepStrictEqual({ ...DataManager._astryxNotes }, old.notes, 'offline');
    assert.strictEqual(puts.length, 0);
    puts = stub(settings, [meta], { '0n8.json': { 'M 1': 'New.' } });
    await DataManager.loadTargetMeta();
    assert.deepStrictEqual({ ...DataManager._astryxNotes }, { 'M 1': 'New.' });
    assert.strictEqual(puts[0].value.notesVersion, '8');
});

test("Diameters come from the stored version's meta, also for a table saved before it had them (Issue #548)", async () => {
    const saved = { version: '7', catalogues: SNR_ONLY, renames: {}, notes: {}, notesVersion: '7' };
    const settings = { 'target-version': { value: '7' }, 'target-meta': { value: saved } };
    let puts = stub(settings, [{ version: 7, catalogues, diameters: { Mars: 6792.4 } }]);
    await DataManager.loadTargetMeta();
    assert.strictEqual(DataManager.diameterOf({ object: 'Mars' }), 6792.4);
    assert.strictEqual(DataManager.diameterOf({ object: 'M 31' }), null);
    assert.deepStrictEqual({ ...puts[0].value.diameters }, { Mars: 6792.4 });
    puts = stub(settings, []);
    await DataManager.loadTargetMeta();
    assert.strictEqual(DataManager.diameterOf({ object: 'Mars' }), 6792.4, 'as saved');
    assert.strictEqual(puts.length, 0);
});

test('Each diameter is a planet\'s or minor planet\'s, and only MP 137108 has none (Issue #548)', () => {
    const movers = [...targets].filter(t => ['Planet', 'Minor Planet'].includes(t.catalogue)).map(t => t.object);
    assert.deepStrictEqual(movers.filter(object => !(meta.diameters[object] > 0)), ['MP 137108']);
    assert.deepStrictEqual(Object.keys(meta.diameters).filter(object => !movers.includes(object)), []);
});

test("With no meta for the stored version, the bundled table is used but not saved", async () => {
    const puts = stub({ 'target-version': { value: '8' } }, [{ version: 9, catalogues }, { version: 10, catalogues: SNR_ONLY }]);
    await DataManager.loadTargetMeta();
    assert.strictEqual(DataManager.catalogueForPrefix('M'), 'Messier');
    assert.strictEqual(puts.length, 0);
});

test('A meta from before the catalogue table, with counts, is not used; renames default to none', async () => {
    const puts = stub({ 'target-version': { value: '8' } }, [{ version: 8, catalogues: { NGC: 1 } }, { version: 9, catalogues }]);
    await DataManager.loadTargetMeta();
    assert.strictEqual(DataManager.catalogueForPrefix('M'), 'Messier');
    assert.strictEqual(DataManager.currentTargetName('SNR G179.+02.6'), 'SNR G179.+02.6');
    assert.strictEqual(puts.length, 0);
});
