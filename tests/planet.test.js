/**
 * planet.test.js
 * The major planets and the bright dwarf planets as targets (Issue #464):
 * planet positions against JPL Horizons, Pluto and Eris from their Minor
 * Planet Center orbits, the database rows as astryx-data builds them, the
 * Optimizer leaving them out, and Object Detail for a planet.
 *
 * The reference positions are JPL Horizons astrometric RA/Dec (ICRF, degrees),
 * from https://ssd.jpl.nasa.gov/api/horizons.api fetched 2026-12-03:
 * COMMAND 199, 299, 499, 599, 699, 799, 899 (the planets' centres), 999
 * (Pluto) and '136199;' (Eris); QUANTITIES='1,20', EXTRA_PREC=YES, TLIST of
 * JD (UT) 2461200.5, 2461377.5 and 2461479.75; CENTER='500@399' (geocentric)
 * and, for Venus, Mars and Jupiter, CENTER='coord@399' with
 * SITE_COORD='-77.966,38.991,0.233' (tests/lib/sites.js home, topocentric).
 *
 * fixtures/horizons/jupiter-saturn-1980-2060.json holds Horizons' geocentric
 * Jupiter and Saturn every 73 days from 1980 to 2060; its "source" says how
 * it was fetched.
 *
 * fixtures/mpc/get-orb-pluto.json and get-orb-eris.json are the MPC's get-orb
 * answers for 134340 and 136199, fetched 2026-12-03 as minor-planet.test.js
 * describes (epoch MJD 61200.0 TT).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const NOW = '2026-12-03T00:00:00Z';
const context = loadApp([
    'js/config.js',
    'js/settings-manager.js',
    'js/ui-manager.js',
    'js/utils-time.js',
    'js/utils-csv.js',
    'js/utils-html.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/minor-planet-orbits.js',
    'js/optimizer-calculations.js',
], [], {
    now: NOW,
    // The elements below only hold text; ui-checks 530 covers the notes
    globals: { TargetNotesView: { render() {} } },
});
const { CSVUtils, MinorPlanetOrbits, OptimizerCalculations, UIManager, getMinorPlanetPosition, getPlanetPosition,
    getPlanetTrack, getAngularSpeed, getAngularDiameter, hasFixedPosition, isMajorPlanet } = get(context, `({ CSVUtils, MinorPlanetOrbits, OptimizerCalculations,
    UIManager, getMinorPlanetPosition, getPlanetPosition, getPlanetTrack, getAngularSpeed,
    getAngularDiameter, hasFixedPosition, isMajorPlanet })`);

const JDS = [2461200.5, 2461377.5, 2461479.75];

// [RA, Dec] in degrees at JDS
const HORIZONS_GEOCENTRIC = {
    Mercury: [[102.134994628, 24.850574928], [232.579959967, -17.640244110], [328.960301206, -13.236747380]],
    Venus: [[116.735036765, 23.218995362], [207.372696193, -9.447473337], [318.782967689, -16.047575893]],
    Mars: [[42.994266849, 15.897679876], [155.135634730, 12.868616323], [146.137895177, 17.713583138]],
    Jupiter: [[117.282808501, 21.495307987], [148.994750156, 13.450008768], [140.675346567, 16.483609187]],
    Saturn: [[12.402960240, 2.832982408], [8.004696348, 0.648947491], [14.097154047, 3.592513317]],
    Uranus: [[60.105474404, 20.434745159], [60.980908940, 20.609928412], [59.750872929, 20.404552252]],
    Neptune: [[4.048811962, 0.284968771], [1.712491584, -0.780833620], [3.600234553, 0.090503467]],
    Pluto: [[308.323898369, -23.082040861], [306.595125097, -23.569617068], [309.695322942, -22.976642501]],
    Eris: [[27.347828329, 0.135302090], [26.614830664, -0.196343880], [26.701745117, 0.075252539]],
};
const HORIZONS_TOPOCENTRIC_HOME = {
    Venus: [[116.733516149, 23.218111949], [207.370253021, -9.450298641], [318.784159234, -16.048512030]],
    Mars: [[42.993634888, 15.896825870], [155.136166614, 12.866988648], [146.136222788, 17.712214302]],
    Jupiter: [[117.282510940, 21.495126088], [148.994912834, 13.449631924], [140.675044650, 16.483370078]],
};

/** Angular distance in arcseconds between a position (RA hours) and [RA, Dec] degrees */
function offsetArcsec(position, [ra, dec]) {
    const raDiff = ((position.ra * 15 - ra + 540) % 360) - 180;
    return Math.hypot(raDiff * Math.cos(dec * Math.PI / 180), position.dec - dec) * 3600;
}

// Rows as astryx-data's build writes them (planets.csv, minor_planets.csv)
const ROWS = CSVUtils.parseTargetCSV([
    '"Object","Catalogue","Type","RA","Dec","Const","Mag","Subr","Size_max","Size_min","Common","Other"',
    '"M 31","Messier","GALXY","0.7123","41.2689","AND","3.4","13.5","178","63","Andromeda Galaxy","NGC 224"',
    '"Mars","Planet","PLNET","0","0","","-2.9","","0.4","0.4","",""',
    '"MP 134340","Minor Planet","MPLAN","0","0","","14.4","","0.1","0.1","Pluto",""',
    '"Saturn","Planet","PLNET","0","0","","-0.5","","0.8","0.8","",""',
].join('\n')).targets;
const [M31, MARS, PLUTO, SATURN] = ROWS;

test('Each planet\'s geocentric position is within its quoted error of JPL Horizons on three dates (Issue #464)', () => {
    for (const name of ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']) {
        JDS.forEach((jd, i) => {
            const position = getPlanetPosition(name, jd);
            const offset = offsetArcsec(position, HORIZONS_GEOCENTRIC[name][i]);
            assert.ok(offset < position.errorArcmin * 60, `${name} at JD ${jd}: ${offset.toFixed(1)}" off`);
        });
    }
    // The inner planets and the ice giants are well inside an arcminute
    for (const name of ['Mercury', 'Venus', 'Uranus']) {
        JDS.forEach((jd, i) => assert.ok(offsetArcsec(getPlanetPosition(name, jd), HORIZONS_GEOCENTRIC[name][i]) < 15, name));
    }
});

test('Jupiter and Saturn, from VSOP87, are within 15" of JPL Horizons every 73 days from 1980 to 2060 (Issue #464)', () => {
    const horizons = require('./fixtures/horizons/jupiter-saturn-1980-2060.json');
    for (const name of ['Jupiter', 'Saturn']) {
        const rows = horizons[name.toLowerCase()];
        assert.strictEqual(rows.length, 401);
        const worst = Math.max(...rows.map(([jd, ra, dec]) => offsetArcsec(getPlanetPosition(name, jd), [ra, dec])));
        assert.ok(worst < 15, `${name}: worst ${worst.toFixed(1)}"`);
    }
});

test('A planet\'s topocentric shift matches JPL Horizons\' (Issue #464)', () => {
    for (const name of Object.keys(HORIZONS_TOPOCENTRIC_HOME)) {
        JDS.forEach((jd, i) => {
            const geo = getPlanetPosition(name, jd);
            const topo = getPlanetPosition(name, jd, SITES.home);
            const [geoRa, geoDec] = HORIZONS_GEOCENTRIC[name][i];
            const [topoRa, topoDec] = HORIZONS_TOPOCENTRIC_HOME[name][i];
            const shift = [(topo.ra - geo.ra) * 15 * 3600, (topo.dec - geo.dec) * 3600];
            const expected = [(topoRa - geoRa) * 3600, (topoDec - geoDec) * 3600];
            assert.ok(Math.abs(shift[0] - expected[0]) < 0.5 && Math.abs(shift[1] - expected[1]) < 0.5,
                `${name} at JD ${jd}: shift ${shift.map(v => v.toFixed(2))}, Horizons ${expected.map(v => v.toFixed(2))}`);
        });
    }
});

test('Pluto and Eris from their MPC orbits are within 2" of JPL Horizons (Issue #464)', () => {
    for (const [name, response] of [['Pluto', require('./fixtures/mpc/get-orb-pluto.json')],
        ['Eris', require('./fixtures/mpc/get-orb-eris.json')]]) {
        const orbit = MinorPlanetOrbits.parse(response);
        assert.strictEqual(orbit.name, name);
        JDS.forEach((jd, i) => {
            const offset = offsetArcsec(getMinorPlanetPosition(orbit, jd), HORIZONS_GEOCENTRIC[name][i]);
            assert.ok(offset < 2, `${name} at JD ${jd}: ${offset.toFixed(1)}" off`);
        });
    }
    assert.strictEqual(MinorPlanetOrbits.designation(PLUTO), '134340');
});

test('Planet and dwarf planet rows have no fixed position; only planets are major planets (Issue #464)', () => {
    assert.deepStrictEqual(Array.from(ROWS, hasFixedPosition), [true, false, false, false]);
    assert.deepStrictEqual(Array.from(ROWS, isMajorPlanet), [false, true, false, true]);
    assert.strictEqual(get(context, 'OBJECT_TYPES').PLNET, 'Planet');
});

test('The Optimizer leaves planets and dwarf planets out of its candidates (Issue #464)', () => {
    context.OptimizerView = { filterTargetsPool: ROWS };
    assert.deepStrictEqual([...OptimizerCalculations.assembleCandidatePool('filter').map(c => c.id)], ['M 31']);
    context.ToDoManager = { getToDoTargets: () => [SATURN, M31, PLUTO] };
    assert.deepStrictEqual([...OptimizerCalculations.assembleCandidatePool('todo').map(c => c.id)], ['M 31']);
    assert.strictEqual(OptimizerCalculations.countNoFixedPosition('todo'), 2);
});

// Horizons' geocentric rates (dRA*cosD and dDec, "/hour) and Ang-diam (") for
// the diameters in the target database: QUANTITIES='1,3,20,13', fetched 2026-12-27
test('A planet\'s angular size and speed match JPL Horizons (Issue #548)', () => {
    const { diameters } = require('../src/data/targets-meta.json');
    for (const [name, jd, rates, size] of [
        ['Mars', 2461406.5, [17.79185, -1.71656], 10.24850],        // 2027-01-01
        ['Mars', 2461416.5, [1.182273, 5.203134], 11.17061],        // 2027-01-11, near its stationary point
        ['Jupiter', 2461377.5, [4.777484, -1.09032], 39.41034],     // 2026-12-03
    ]) {
        const track = getPlanetTrack(name, null);
        const speed = getAngularSpeed(track, jd);
        assert.ok(Math.abs(speed - Math.hypot(...rates)) < 0.1, `${name} at JD ${jd}: ${speed}" an hour`);
        const diameter = getAngularDiameter(diameters[name], track(jd).distance);
        assert.ok(Math.abs(diameter - size) < 0.01, `${name} at JD ${jd}: ${diameter}"`);
    }
});

test('A tiny angular size and a speed near zero are never shown as 0 (Issue #548)', () => {
    assert.deepStrictEqual([0.004, 0.0963, 0.73, 15.04].map(v => UIManager.angularSizeText(v)),
        ['under 0.01″', '0.10″', '0.73″', '15.0″']);
    assert.deepStrictEqual([0.04, 0.52, 9.7, 38.4].map(v => UIManager.angularSpeedText(v)),
        ['under 0.1″ an hour', '0.5″ an hour', '9.7″ an hour', '38″ an hour']);
});

test('Object Detail shows a planet\'s position, altitude/azimuth and accuracy note, with no fetch (Issue #464)', () => {
    context.DataManager = { getLocation: () => SITES.home, getTargets: () => [], diameterOf: () => null };
    get(context, 'SettingsManager').settings.selectedLocation = 'Home';
    const elements = {};
    const root = { querySelector: selector => (elements[selector] ??= { textContent: '', innerHTML: '', hidden: true }) };
    UIManager.populateObjectDetail(MARS, root);

    // Horizons' topocentric Mars at 2026-12-03 00:00 UT, J2000; the
    // elements put it within an arcminute
    const TimeUtils = get(context, 'TimeUtils');
    assert.strictEqual(elements['#detail-ra'].textContent.slice(0, 6), TimeUtils.formatRAHMS(155.136166614 / 15).slice(0, 6));
    assert.strictEqual(elements['#detail-dec'].textContent.slice(0, 6), TimeUtils.formatDecDMS(12.866988648).slice(0, 6));
    assert.strictEqual(elements['#detail-position-time'].textContent, '19:00 Dec 2, 2026, from Home');
    assert.match(elements['#detail-altaz'].textContent, /^-?\d+\.\d° \/ \d+\.\d°$/);
    for (const row of ['position-time', 'altaz']) assert.strictEqual(elements[`#detail-${row}-row`].hidden, false);
    assert.strictEqual(elements['#detail-orbit-row'], undefined, 'no orbit row');
    assert.strictEqual(elements['#detail-position-note'].textContent,
        'Worked out from published planetary theory (JPL\'s approximate elements; VSOP87 for Jupiter and Saturn), good to about 1′.');
    assert.strictEqual(elements['#detail-position-note'].hidden, false);
    assert.match(elements['#detail-type'].innerHTML, />Planet</);
    assert.match(elements['#target-detail-observability'].innerHTML, /position changes nightly.*the Optimizer/);
    assert.doesNotMatch(elements['#target-detail-observability'].innerHTML, /Best Month:/);

    UIManager.populateObjectDetail(SATURN, root);
    assert.match(elements['#detail-position-note'].textContent, /good to about 1′\.$/, 'Saturn too, now from VSOP87');
});
