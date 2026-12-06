/**
 * close-passes.test.js
 * Close passes (Issue #473): the test cases in the issue, each found over
 * a few nights around its date against the whole target database, with
 * the saved orbits of Ceres, Vesta, Icarus and Makemake (MPC fixtures).
 * The cases were found stepping the Viewfinder, visible or not, so they
 * are searched with Visible only off; the ones visible from the home site
 * are searched with it on too. Then the search's own rules: a pass over
 * several nights is one row, and a stopped search gives nothing.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const NOW = '2026-12-05T12:00:00Z';
const context = loadApp([
    'js/config.js',
    'js/settings-manager.js',
    'js/utils-time.js',
    'js/utils-csv.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/minor-planet-orbits.js',
    'js/daily-visibility-calculations.js',
    'js/close-pass-calculations.js',
], [], { now: NOW, globals: { setTimeout } });
const { MinorPlanetOrbits, ClosePasses, CSVUtils, hasFixedPosition } = get(context,
    '({ MinorPlanetOrbits, ClosePasses: ClosePassCalculations, CSVUtils, hasFixedPosition })');

// The four orbits saved, as the desktop app saves them
const storage = new Map();
for (const [name, designation] of [['ceres', 1], ['vesta', 4], ['icarus', 1566], ['makemake', 136472]]) {
    const orbit = MinorPlanetOrbits.parse(require(`./fixtures/mpc/get-orb-${name}.json`));
    storage.set(get(context, 'APP_CONFIG.MINOR_PLANET_ORBIT_KEY_PREFIX') + designation,
        JSON.stringify({ orbit, fetchedAt: Date.parse(NOW) }));
}
Object.assign(context, {
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: () => {}, removeItem: () => {} },
    window: {},
});

const HOME = { ...SITES.home, horizon: get(context, 'APP_CONFIG.NOTIONAL_HORIZON') };
const MIN_ALTITUDE = 20;
const SEPARATION_DEG = 0.5;

const dataDir = path.join(__dirname, '..', 'src', 'data');
const csv = fs.readFileSync(path.join(dataDir, fs.readdirSync(dataDir).find(f => f.endsWith('.csv'))), 'utf8');
const TARGETS = CSVUtils.parseTargetCSV(csv).targets;
const FIXED = TARGETS.filter(t => hasFixedPosition(t));
// The planets and the minor planets with a saved orbit
const MOVERS = TARGETS.filter(t => !hasFixedPosition(t))
    .map(target => ({ target, position: MinorPlanetOrbits.positionOf(target, HOME) }))
    .filter(m => m.position)
    .map(({ target, position }) => ({ target, track: position.ra }));

/** The passes over the nights either side of a date */
function search(date, visibleOnly, separationDeg = SEPARATION_DEG) {
    return ClosePasses.find({
        movers: MOVERS, fixed: FIXED, location: HOME, date: ClosePasses.addNights(date, -2), nights: 5,
        separationDeg, visibleOnly, minAltitude: MIN_ALTITUDE
    });
}

const names = target => [target.object, target.common];

/** The pass of a mover and another object, by either's designation or name */
function passOf(passes, mover, other) {
    return passes.find(p => (names(p.a).includes(mover) && names(p.b).includes(other))
        || (names(p.b).includes(mover) && names(p.a).includes(other)));
}

// [date, mover, the objects it passes, visible from home]
const CASES = [
    ['2027-01-17', 'Vesta', ['NGC 533', 'NGC 521'], true],
    ['2027-04-12', 'Mars', ['NGC 2943'], true],
    ['2027-05-05', 'Mars', ['NGC 3075'], true],
    ['2027-09-16', 'Jupiter', ['NGC 3427'], false],
    ['2027-10-09', 'Ceres', ['IC 3136', 'NGC 4241'], false],
    ['2027-10-21', 'Ceres', ['NGC 4586', 'NGC 4576'], false],
    ['2028-12-25', 'Ceres', ['Icarus'], false],
    ['2033-10-06', 'Makemake', ['NGC 5293'], false],
];

for (const [date, mover, others, visible] of CASES) {
    for (const visibleOnly of visible ? [false, true] : [false]) {
        test(`${date}: ${mover} passes ${others.join(', ')}${visibleOnly ? ', visible' : ''} (Issue #473)`, async () => {
            const passes = await search(date, visibleOnly);
            for (const other of others) {
                const pass = passOf(passes, mover, other);
                assert.ok(pass, `${mover} – ${other} is missing`);
                assert.ok(pass.separationDeg < SEPARATION_DEG);
                const days = Math.abs(Date.parse(pass.date) - Date.parse(date)) / 86400000;
                assert.ok(days <= 1, `${mover} – ${other} on ${pass.date}`);
                if (visibleOnly) assert.ok(pass.altitude >= MIN_ALTITUDE, `${mover} at ${pass.altitude}°`);
            }
        });
    }
}

test('Ceres and Icarus come within 12′ on 2028-12-25 (Issue #473)', async () => {
    const pass = passOf(await search('2028-12-25', false), 'Ceres', 'Icarus');
    assert.ok(pass.separationDeg * 60 < 12, `${pass.separationDeg * 60}′`);
});

test('Makemake 2033-10-06 is far from its orbit\'s epoch, and the pass says so (Issue #473)', async () => {
    const pass = passOf(await search('2033-10-06', false), 'Makemake', 'NGC 5293');
    assert.ok(pass.notes.some(note => note.includes('orbit\'s epoch')), pass.notes.join(' '));
});

test('Vesta 2027-01-18 is 7 months from its orbit\'s epoch, and the note names the next one (Issue #473)', async () => {
    const pass = passOf(await search('2027-01-17', false), 'Vesta', 'IC 109');
    assert.deepStrictEqual([...pass.notes], ['Position approximate: 7 months from the orbit\'s epoch; ' +
        `epoch scheduled to be updated ${get(context, 'TimeUtils.formatDisplayDate("2026-12-26")')}.`]);
});

test('A pass over several nights is one row, with its first and last nights (Issue #473)', async () => {
    const passes = await search('2027-04-12', false);
    const rows = passes.filter(p => names(p.a).includes('Mars') && names(p.b).includes('NGC 2943'));
    assert.strictEqual(rows.length, 1);
    const [row] = rows;
    assert.ok(row.firstDate <= row.date && row.date <= row.lastDate);
    assert.ok(row.nights >= 1);
});

test('A smaller separation finds fewer passes, each inside it (Issue #473)', async () => {
    const wide = await search('2027-01-17', false);
    const narrow = await search('2027-01-17', false, 5 / 60);
    assert.ok(narrow.length < wide.length);
    assert.ok(narrow.every(p => p.separationDeg < 5 / 60));
    assert.ok(passOf(narrow, 'Vesta', 'IC 109'), 'Vesta – IC 109, under 1′, is missing');
});

test('A stopped search gives nothing (Issue #473)', async () => {
    const passes = await ClosePasses.find({
        movers: MOVERS, fixed: FIXED, location: HOME, date: '2027-01-15', nights: 5,
        separationDeg: SEPARATION_DEG, visibleOnly: false, minAltitude: MIN_ALTITUDE, signal: { aborted: true }
    });
    assert.strictEqual(passes, null);
});
