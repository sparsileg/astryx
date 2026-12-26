/**
 * target-notes.test.js
 * Imaging notes (Issue #530): Astryx's come with the target database and the
 * user's own are stored; either is found from every twin of its target, and
 * from a name the target had in an earlier target database.
 */

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/utils-csv.js', 'js/utils-html.js', 'js/data-manager.js',
    'js/target-filter.js', 'js/target-notes-view.js']);
const { CSVUtils, DataManager, TargetFilter, TargetNotesView } =
    get(context, '({ CSVUtils, DataManager, TargetFilter, TargetNotesView })');

const NGC = { object: 'NGC 1952', catalogue: 'NGC', group: 'NGC 1952' };
const M1 = { object: 'M 1', catalogue: 'Messier', group: 'NGC 1952' };
const M42 = { object: 'M 42', catalogue: 'Messier', group: null };
const M31 = { object: 'M 31', catalogue: 'Messier', group: null };
const plain = value => JSON.parse(JSON.stringify(value));
let stored;

beforeEach(async () => {
    stored = new Map();
    context.DBManager = {
        getAll: async () => [...stored.values()],
        put: async (store, note) => { stored.set(note.designation, plain(note)); },
        delete: async (store, designation) => { stored.delete(designation); }
    };
    DataManager.targetDatabase = [NGC, M1, M42, M31];
    DataManager.setTargetMeta({ catalogues: [], renames: { 'Old 42': 'M 42' }, notes: { 'NGC 1952': 'Crab.' } });
    await DataManager.loadTargetNotes();
});

test("Astryx's note is found from each twin, and says which it was written for", () => {
    assert.deepStrictEqual(plain(DataManager.getAstryxNote(M1)), { designation: 'NGC 1952', text: 'Crab.' });
    assert.strictEqual(DataManager.getAstryxNote(M42), null);
});

test("The user's note is saved trimmed, replaced from its twin, and deleted when emptied", async () => {
    await DataManager.saveMyNote('M 1', '  line one\n\nline two\n');
    assert.strictEqual(stored.get('M 1').text, 'line one\n\nline two');
    assert.ok(!Number.isNaN(Date.parse(stored.get('M 1').changed)));
    const [note] = DataManager.getMyNotes(NGC);
    await DataManager.saveMyNote(note.designation, 'changed');
    assert.deepStrictEqual(plain(DataManager.getMyNotes(M1).map(n => n.text)), ['changed']);
    await DataManager.saveMyNote('M 1', ' \n ');
    assert.strictEqual(stored.size, 0);
    assert.strictEqual(DataManager.getMyNotes(M1).length, 0);
});

test('A failed save leaves the note in use as it was (Issue #349)', async () => {
    await DataManager.saveMyNote('M 42', 'first');
    context.DBManager.put = async () => { throw new Error('disk full'); };
    await assert.rejects(DataManager.saveMyNote('M 42', 'second'));
    assert.strictEqual(DataManager.getMyNotes(M42)[0].text, 'first');
});

test('Notes under an old name, a departed target and two twins', async () => {
    for (const designation of ['Old 42', 'Gone 1', 'M 1', 'NGC 1952']) stored.set(designation, { designation, text: designation });
    await DataManager.loadTargetNotes();
    assert.strictEqual(DataManager.getMyNotes(M42)[0].designation, 'Old 42');
    assert.strictEqual(DataManager.getMyNotes(M1).length, 2);
    assert.ok(DataManager.targetNotes.some(n => n.designation === 'Gone 1'), 'kept, so a backup has it');
});

test('The Notes filter', async () => {
    await DataManager.saveMyNote('M 42', 'mine');
    const limits = value => {
        TargetFilter.filters.notes.value = value;
        return plain(TargetFilter.matchLimits([M1, M42, M31]).map(t => t.object));
    };
    assert.deepStrictEqual(limits(null), ['M 1', 'M 42', 'M 31']);
    assert.deepStrictEqual(limits('any-note'), ['M 1', 'M 42']);
    assert.deepStrictEqual(limits('astryx'), ['M 1']);
    assert.deepStrictEqual(limits('mine'), ['M 42']);
    TargetFilter.filters.notes.value = null;
});

test('Text the notes contain, in the notes the Notes filter picks (Issue #534)', async () => {
    await DataManager.saveMyNote('M 42', 'A dual-band filter\nCRAB pots');
    const limits = (text, value = null) => {
        TargetFilter.filters.notes.value = value;
        TargetFilter.filters.notesText.value = text;
        return plain(TargetFilter.matchLimits([M1, M42, M31]).map(t => t.object));
    };
    assert.deepStrictEqual(limits(' crab '), ['M 1', 'M 42']);
    assert.deepStrictEqual(limits('crab', 'any-note'), ['M 1', 'M 42']);
    assert.deepStrictEqual(limits('crab', 'astryx'), ['M 1']);
    assert.deepStrictEqual(limits('crab', 'mine'), ['M 42']);
    assert.deepStrictEqual(limits('DUAL-BAND'), ['M 42']);
    assert.deepStrictEqual(limits('mosaic'), []);
    assert.deepStrictEqual(limits('  '), ['M 1', 'M 42', 'M 31'], 'only spaces is no text');
    TargetFilter.filters.notes.value = null;
    TargetFilter.filters.notesText.value = '';
});

test('A cluster with a nebula is also shown with its kind of nebula (Issue #533)', () => {
    const targets = ['BRTNB', 'REFNB', 'OPNCL', 'CL+EN', 'CL+RN'].map(type => ({ object: type, catalogue: 'NGC', type }));
    TargetFilter.filters.catalog.values = new Set(['NGC']);
    const shown = (...ticked) => {
        TargetFilter.filters.type.values = new Set(ticked);
        return plain(TargetFilter.matchChoices(targets).map(t => t.type));
    };
    assert.deepStrictEqual(shown('BRTNB'), ['BRTNB', 'CL+EN']);
    assert.deepStrictEqual(shown('REFNB'), ['REFNB', 'CL+RN']);
    assert.deepStrictEqual(shown('OPNCL'), ['OPNCL']);
    assert.deepStrictEqual(shown('CL+EN'), ['CL+EN']);
    TargetFilter.filters.catalog.values = new Set();
    TargetFilter.filters.type.values = new Set();
});

test('A note is shown as text, its "- " lines as a list', () => {
    assert.strictEqual(TargetNotesView.astryxNoteHtml('One <b>\n- two\n- three\nfour'),
        '<p>One &lt;b&gt;</p><ul><li>two</li><li>three</li></ul><p>four</p>');
    assert.strictEqual(TargetNotesView.astryxNoteHtml('- end'), '<ul><li>end</li></ul>');
});

test('Every type in the bundled target database has a name', () => {
    const OBJECT_TYPES = get(context, 'OBJECT_TYPES');
    const dataDir = path.join(__dirname, '..', 'src', 'data');
    const meta = JSON.parse(fs.readFileSync(path.join(dataDir, 'targets-meta.json'), 'utf8'));
    const { targets } = CSVUtils.parseTargetCSV(fs.readFileSync(path.join(dataDir, meta.filename), 'utf8'));
    const types = [...new Set(targets.map(t => t.type))];
    assert.deepStrictEqual(types.filter(type => !OBJECT_TYPES[type] && type !== 'Stars'), []);
    assert.ok(types.includes('CL+EN') && types.includes('CL+RN'));
});

test('Every note in the bundled target database is on a target in it, one to an object', () => {
    const dataDir = path.join(__dirname, '..', 'src', 'data');
    const meta = JSON.parse(fs.readFileSync(path.join(dataDir, 'targets-meta.json'), 'utf8'));
    const { targets } = CSVUtils.parseTargetCSV(fs.readFileSync(path.join(dataDir, meta.filename), 'utf8'));
    const byName = new Map(targets.map(t => [t.object, t]));
    const names = Object.keys(JSON.parse(fs.readFileSync(path.join(dataDir, meta.notesFilename), 'utf8')));
    assert.ok(names.length > 0);
    assert.deepStrictEqual(names.filter(name => !byName.has(name)), []);
    assert.strictEqual(new Set(names.map(name => DataManager.twinKey(byName.get(name)))).size, names.length);
});
