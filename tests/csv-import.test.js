/**
 * csv-import.test.js
 * Target CSV import: RA and Dec must be decimal numbers, not text that
 * starts with one, and a doubled quote in a quoted field is a literal
 * quote (Issue #369).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/utils-csv.js']);
const CSVUtils = get(context, 'CSVUtils');

const HEADER = 'Object,Type,RA,DEC,Const';
const parse = rows => CSVUtils.parseTargetCSV([HEADER, ...rows].join('\n'));

test('Decimal RA and Dec are imported as numbers (Issue #369)', () => {
    const { targets, errors } = parse(['M 42,BRTNB,5.588,-5.39,Ori', 'M 31,GALXY, 0.712 ,41.27,And']);
    assert.deepStrictEqual([...errors], []);
    assert.deepStrictEqual([...targets].map(t => [t.ra, t.dec]), [[5.588, -5.39], [0.712, 41.27]]);
});

test('Sexagesimal RA or Dec is rejected with its line number, not truncated (Issue #369)', () => {
    const { targets, errors } = parse([
        'M 42,BRTNB,05:35:17,-5.39,Ori',
        'M 42,BRTNB,5h35m17s,-5.39,Ori',
        'M 42,BRTNB,5 35 17,-5.39,Ori',
        'M 42,BRTNB,5.588,-05:23:28,Ori',
        'M 42,BRTNB,5.588,-5d23m,Ori',
    ]);
    assert.strictEqual(targets.length, 0);
    assert.deepStrictEqual([...errors].map(e => e.split(':')[0]), ['Line 2', 'Line 3', 'Line 4', 'Line 5', 'Line 6']);
    assert.ok(errors.slice(0, 3).every(e => e.includes('Invalid RA value')), errors.join('\n'));
    assert.ok(errors.slice(3).every(e => e.includes('Invalid DEC value')), errors.join('\n'));
});

test('A doubled quote in a quoted field is one literal quote, and "" is an empty field (Issue #369)', () => {
    assert.deepStrictEqual([...CSVUtils.parseCSVLine('"Crab ""Nebula""","","x"')], ['Crab "Nebula"', '', 'x']);
    const { targets, errors } = parse(['"M 1","SNREM","5.575","22.01","Tau"']);
    assert.deepStrictEqual([...errors], []);
    assert.strictEqual(targets[0].object, 'M 1');
});

test('Pos_angle is read as a number, null when empty or absent, and must be a number (Issue #467)', () => {
    const withAngle = CSVUtils.parseTargetCSV([`${HEADER},Pos_angle`, 'M 31,GALXY,0.712,41.27,And,35',
        'M 42,BRTNB,5.588,-5.39,Ori,', 'M 1,SNREM,5.575,22.01,Tau,north'].join('\n'));
    assert.deepStrictEqual([...withAngle.targets].map(t => t.pos_angle), [35, null]);
    assert.ok(withAngle.errors[0].startsWith('Line 4: Invalid Pos_angle'), withAngle.errors.join('\n'));
    assert.strictEqual(parse(['M 42,BRTNB,5.588,-5.39,Ori']).targets[0].pos_angle, null);
});

test('Group is read as a name, null when empty or absent (Issue #477)', () => {
    const withGroup = CSVUtils.parseTargetCSV([`${HEADER},Group`, 'M 1,SNREM,5.575,22.01,Tau,NGC 1952',
        'M 42,BRTNB,5.588,-5.39,Ori,'].join('\n'));
    assert.deepStrictEqual([...withGroup.errors], []);
    assert.deepStrictEqual([...withGroup.targets].map(t => t.group), ['NGC 1952', null]);
    assert.strictEqual(parse(['M 42,BRTNB,5.588,-5.39,Ori']).targets[0].group, null);
});
