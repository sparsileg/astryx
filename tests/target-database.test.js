/**
 * target-database.test.js
 * The installed target database's position angles (Issue #468): OpenNGC's
 * PosAng as the last column, Pos_angle, read as target.pos_angle, a number
 * (Issue #467); Messier and Caldwell records carry their NGC twin's; null
 * when unknown. A galaxy with only a B magnitude in OpenNGC has it converted
 * to V (astryx-data fill_bmag.py); a V magnitude wins. van den Bergh's
 * reflection nebulae are a catalogue of their own, vdB, linked to their
 * NGC/IC twins.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/utils-csv.js']);
const CSVUtils = get(context, 'CSVUtils');

const dataDir = path.join(__dirname, '..', 'src', 'data');
const csv = fs.readFileSync(path.join(dataDir, fs.readdirSync(dataDir).find(f => f.endsWith('.csv'))), 'utf8');
const { targets, errors } = CSVUtils.parseTargetCSV(csv);
const byObject = new Map(targets.map(t => [t.object, t]));

test('Every row parses, with Pos_angle and Group the last columns (Issues #468, #477)', () => {
    assert.deepStrictEqual([...errors], []);
    assert.ok(csv.split('\n', 1)[0].trim().endsWith(',"Pos_angle","Group"'));
});

test('Known position angles, the Messier and Caldwell twins alike (Issue #468)', () => {
    for (const [objects, angle] of [[['NGC 224', 'M 31'], 35], [['NGC 3034', 'M 82'], 66],
        [['NGC 891', 'C 23'], 22]]) {
        for (const object of objects) assert.strictEqual(byObject.get(object).pos_angle, angle, object);
    }
});

test('An object with no position angle has it null (Issues #468, #467)', () => {
    for (const object of ['IC 447', 'IC 443']) assert.strictEqual(byObject.get(object).pos_angle, null, object);
});

test('A galaxy with only a B magnitude has it converted to V; a V magnitude wins', () => {
    assert.strictEqual(byObject.get('IC 1000').mag, '13.7');   // OpenNGC B 14.47, no V
    assert.strictEqual(byObject.get('NGC 3667A').mag, '13.0'); // SAC's V; OpenNGC B 14.80
});

test('Every position angle is whole degrees, 0 to 180 (Issue #468)', () => {
    const bad = [...targets].filter(t => t.pos_angle !== null && !(Number.isInteger(t.pos_angle) && t.pos_angle >= 0 && t.pos_angle <= 180));
    assert.deepStrictEqual(bad.map(t => `${t.object}: ${t.pos_angle}`), []);
});

test('vdB is a catalogue of its own, linked both ways to its NGC/IC twins', () => {
    assert.strictEqual(byObject.get('vdB 139').catalogue, 'vdB');
    assert.ok(byObject.get('vdB 139').other.split(', ').includes('NGC 7023'));
    assert.ok(byObject.get('NGC 7023').other.split(', ').includes('vdB 139'));
    assert.ok(![...targets].some(t => t.catalogue === 'Extra' && t.object.startsWith('vdB ')));
});

test('The Pleiades nebulae stay separate: vdB 20 is not IC 349 or vdB 22', () => {
    const others = byObject.get('vdB 20').other.split(', ');
    for (const name of ['IC 349', 'vdB 22', 'DG 20']) assert.ok(!others.includes(name), name);
    assert.strictEqual(byObject.get('vdB 20').mag, '');   // SAC's 11.6 was the star's
});

test("A vdB twin doesn't change an NGC/IC size: IC 2118 keeps 180' x 60'", () => {
    const ic2118 = byObject.get('IC 2118');
    assert.deepStrictEqual([Number(ic2118.size_max), Number(ic2118.size_min)], [180, 60]);
});

test("A twin keeps its own size: Sh 2-162 is Sharpless' 40', NGC 7635 OpenNGC's 15' x 8'", () => {
    const sh = byObject.get('Sh 2-162'), ngc = byObject.get('NGC 7635');
    assert.deepStrictEqual([Number(sh.size_max), Number(sh.size_min)], [40, 40]);
    assert.deepStrictEqual([Number(ngc.size_max), Number(ngc.size_min)], [15, 8]);
});

test('Caldwell still takes its twin\'s size: C 59 is NGC 3242\'s, not 21\'', () => {
    const c59 = byObject.get('C 59'), ngc = byObject.get('NGC 3242');
    assert.deepStrictEqual([c59.size_max, c59.size_min], [ngc.size_max, ngc.size_min]);
});
