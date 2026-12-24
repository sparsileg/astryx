/**
 * minor-planet.test.js
 * Minor planet positions from Minor Planet Center orbits (Issue #462): the
 * Kepler solver, positions against JPL Horizons, the get-orb parser, the
 * one-week orbit cache, and Object Detail.
 *
 * fixtures/mpc/ holds get-orb responses, fetched 2026-12-03 with
 *   curl -X GET -H 'Content-Type: application/json' -d '{"desig":"Ceres"}' \
 *        https://data.minorplanetcenter.net/api/get-orb
 * (Ceres, Vesta, Apophis, and a designation the MPC doesn't know). The
 * elements' epoch is MJD 61200.0 TT (2026-06-09).
 *
 * The reference positions are JPL Horizons astrometric RA/Dec (ICRF, degrees),
 * from https://ssd.jpl.nasa.gov/api/horizons.api fetched 2026-12-03:
 * QUANTITIES='1,20', EXTRA_PREC=YES, TLIST of JD (UT) 2461200.5, 2461377.5 and
 * 2461479.75; CENTER='500@399' (geocentric) and CENTER='coord@399' with
 * SITE_COORD='-77.966,38.991,0.233' (tests/lib/sites.js home, topocentric).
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
    'js/utils-html.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/minor-planet-orbits.js',
], [], {
    now: NOW,
    // The elements below only hold text; ui-checks 530 covers the notes
    globals: { TargetNotesView: { render() {} } },
});
const { MinorPlanetOrbits, UIManager, getMinorPlanetPosition, solveKepler } = get(context,
    '({ MinorPlanetOrbits, UIManager, getMinorPlanetPosition, solveKepler })');

const RESPONSES = {
    Ceres: require('./fixtures/mpc/get-orb-ceres.json'),
    Vesta: require('./fixtures/mpc/get-orb-vesta.json'),
    Apophis: require('./fixtures/mpc/get-orb-apophis.json'),
    unknown: require('./fixtures/mpc/get-orb-unknown.json'),
};
const ORBITS = {
    Ceres: MinorPlanetOrbits.parse(RESPONSES.Ceres),
    Vesta: MinorPlanetOrbits.parse(RESPONSES.Vesta),
    Apophis: MinorPlanetOrbits.parse(RESPONSES.Apophis),
};

// [JD (UT), RA (deg), Dec (deg)]
const HORIZONS_GEOCENTRIC = {
    Ceres: [[2461200.5, 62.714696437, 18.177319649], [2461377.5, 115.896804590, 26.198020481], [2461479.75, 102.915613290, 31.800460841]],
    Vesta: [[2461200.5, 11.708067569, -1.367001050], [2461377.5, 14.968819187, -3.611649498], [2461479.75, 38.812970435, 10.682078404]],
    Apophis: [[2461200.5, 115.716005953, 19.544610054], [2461377.5, 292.284954634, -20.587020542], [2461479.75, 53.750502764, 15.864269289]],
};
const HORIZONS_TOPOCENTRIC_HOME = {
    Ceres: [[2461200.5, 62.714218022, 18.176859800], [2461377.5, 115.897791005, 26.197020999], [2461479.75, 102.914562482, 31.799911371]],
    Vesta: [[2461200.5, 11.707903833, -1.367588154], [2461377.5, 14.969196849, -3.612533431], [2461479.75, 38.812623229, 10.681507822]],
};
// Two-body drift grows with time from the epoch (astro-minor-planet.js's
// header): measured 5" at the epoch, 15" at +177 d, 36" at +279 d
const EPOCH_TOLERANCE_ARCSEC = 10;
const LATER_TOLERANCE_ARCSEC = 60;
// The site's parallax (a few arcseconds for these) is exact, the topocentric
// shift from the geocentric position matching Horizons'
const PARALLAX_TOLERANCE_ARCSEC = 0.1;

const arcsecApart = (raHours, dec, raDeg, refDec) => {
    let dRa = raHours * 15 - raDeg;
    dRa -= 360 * Math.round(dRa / 360);
    return Math.hypot(dRa * Math.cos(refDec * Math.PI / 180), dec - refDec) * 3600;
};

test('solveKepler solves M = E - e sin E, up to e = 0.999 and in any turn (Issue #462)', () => {
    for (const e of [0, 0.1, 0.5, 0.9, 0.97, 0.99, 0.999]) {
        for (let M = -7; M <= 13; M += 0.37) {
            const E = solveKepler(M, e);
            assert.ok(Math.abs(E - e * Math.sin(E) - M) < 1e-10, `e ${e}, M ${M}`);
        }
    }
    assert.strictEqual(solveKepler(0, 0.999), 0);
    assert.ok(Math.abs(solveKepler(Math.PI, 0.999) - Math.PI) < 1e-12);
});

test('Geocentric positions match JPL Horizons, closest at the elements\' epoch (Issue #462)', () => {
    for (const [name, rows] of Object.entries(HORIZONS_GEOCENTRIC)) {
        for (const [jd, ra, dec] of rows) {
            const p = getMinorPlanetPosition(ORBITS[name], jd);
            const tolerance = jd === ORBITS[name].epochJD ? EPOCH_TOLERANCE_ARCSEC : LATER_TOLERANCE_ARCSEC;
            const apart = arcsecApart(p.ra, p.dec, ra, dec);
            assert.ok(apart < tolerance, `${name} at JD ${jd}: ${apart.toFixed(1)}" from Horizons`);
            assert.strictEqual(p.approximate, false, `${name} is far from the Earth`);
        }
    }
});

test('Topocentric positions match JPL Horizons, the site\'s parallax to a tenth of an arcsecond (Issue #462)', () => {
    for (const [name, rows] of Object.entries(HORIZONS_TOPOCENTRIC_HOME)) {
        rows.forEach(([jd, ra, dec], k) => {
            const [, geoRa, geoDec] = HORIZONS_GEOCENTRIC[name][k];
            const geo = getMinorPlanetPosition(ORBITS[name], jd);
            const topo = getMinorPlanetPosition(ORBITS[name], jd, SITES.home);
            assert.ok(arcsecApart(topo.ra, topo.dec, ra, dec) < LATER_TOLERANCE_ARCSEC, `${name} at JD ${jd}`);
            const shiftError = arcsecApart(
                topo.ra - geo.ra + geoRa / 15, topo.dec - geo.dec + geoDec, ra, dec);
            assert.ok(shiftError < PARALLAX_TOLERANCE_ARCSEC, `${name} at JD ${jd}: parallax off by ${shiftError.toFixed(2)}"`);
        });
    }
});

test('A position closer than MINOR_PLANET_CLOSE_APPROACH_AU is flagged approximate (Issue #462)', () => {
    // Apophis' 2029-04-13 approach, from its 2026 two-body orbit: well inside 0.05 AU
    const p = getMinorPlanetPosition(ORBITS.Apophis, 2462239.5);
    assert.ok(p.distance < 0.05, `${p.distance} AU`);
    assert.strictEqual(p.approximate, true);
});

test('The get-orb parser reads the KEP elements and epoch from the MPC\'s response (Issue #462)', () => {
    assert.deepStrictEqual({ ...ORBITS.Vesta }, {
        name: 'Vesta', orbitType: 'Main Belt',
        a: 2.3613659643281726, e: 0.090203743704577, i: 7.1439253238126, node: 103.7013474281086,
        argperi: 151.4685616920339, meanAnomaly: 81.1901886828024, epochJD: 2461200.5,
    });
    // Apophis' KEP also carries a Yarkovsky term, which is left out
    assert.strictEqual(ORBITS.Apophis.orbitType, 'Aten');
    assert.strictEqual(ORBITS.Apophis.meanAnomaly, 175.3304059291599);
    assert.strictEqual(MinorPlanetOrbits.parse(RESPONSES.unknown), null, 'no mpc_orb');
    assert.strictEqual(MinorPlanetOrbits.parse(null), null);
    const hyperbolic = structuredClone(RESPONSES.Vesta);
    hyperbolic[0].mpc_orb[0].KEP.coefficient_values[1] = 1.2;
    assert.strictEqual(MinorPlanetOrbits.parse(hyperbolic), null, 'elliptic orbits only');
    assert.strictEqual(MinorPlanetOrbits.designation({ object: 'MP 99942', common: 'Apophis' }), '99942');
});

// The orbit cache, against a fake localStorage and desktop fetch
const storage = new Map();
const requests = [];
let answer = null;
Object.assign(context, {
    localStorage: {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: key => storage.delete(key),
    },
    window: {
        __TAURI__: {
            core: {
                invoke: async (command, args) => {
                    requests.push([command, args]);
                    if (answer instanceof Error) throw answer;
                    return JSON.stringify(answer);
                },
            },
        },
    },
});
const NOW_MS = Date.parse(NOW);
const CACHE_MS = get(context, 'APP_CONFIG.MINOR_PLANET_ORBIT_CACHE_MS');
const VESTA = { object: 'MP 4', common: 'Vesta', type: 'MPLAN' };
const KEY = get(context, 'APP_CONFIG.MINOR_PLANET_ORBIT_KEY_PREFIX') + '4';
const reset = (saved = null) => {
    storage.clear();
    requests.length = 0;
    if (saved) storage.set(KEY, JSON.stringify(saved));
};

test('An orbit saved less than a week ago is used without asking the MPC (Issue #462)', async () => {
    reset({ orbit: ORBITS.Vesta, fetchedAt: NOW_MS - CACHE_MS + 60000 });
    const result = await MinorPlanetOrbits.get(VESTA);
    assert.strictEqual(requests.length, 0);
    assert.strictEqual(result.orbit.name, 'Vesta');
    assert.strictEqual(result.note, null);
});

test('An orbit a week old is fetched again and saved (Issue #462)', async () => {
    reset({ orbit: { ...ORBITS.Vesta, a: 1 }, fetchedAt: NOW_MS - CACHE_MS });
    answer = RESPONSES.Vesta;
    const result = await MinorPlanetOrbits.get(VESTA);
    assert.strictEqual(JSON.stringify(requests), '[["fetch_mpc_orbit",{"designation":"4"}]]');
    assert.strictEqual(result.orbit.a, ORBITS.Vesta.a);
    assert.strictEqual(result.fetchedAt, NOW_MS);
    assert.strictEqual(result.note, null);
    assert.strictEqual(JSON.parse(storage.get(KEY)).fetchedAt, NOW_MS);
});

test('Offline, a stale saved orbit is used with a note; with none saved there is no orbit (Issue #462)', async () => {
    const saved = { orbit: ORBITS.Vesta, fetchedAt: Date.parse('2026-11-23T00:00:00Z') }; // stale: 10 days old
    reset(saved);
    answer = new Error('dns error');
    const stale = await MinorPlanetOrbits.get(VESTA);
    assert.strictEqual(stale.orbit.name, 'Vesta');
    assert.strictEqual(stale.fetchedAt, saved.fetchedAt);
    assert.strictEqual(stale.note,
        'The Minor Planet Center couldn\'t be reached (dns error): using the orbit saved 2026-11-23 00:00 UTC');

    reset();
    const none = await MinorPlanetOrbits.get(VESTA);
    assert.strictEqual(none.orbit, null);
    assert.match(none.note, /couldn't be reached \(dns error\), and none is saved$/);

    reset();
    answer = RESPONSES.unknown;
    assert.strictEqual((await MinorPlanetOrbits.get(VESTA)).note,
        'The Minor Planet Center has no orbit for 4, and none is saved');
});

test('Object Detail shows a minor planet\'s position, altitude/azimuth, orbit epoch and accuracy note (Issue #462)', async () => {
    reset({ orbit: ORBITS.Vesta, fetchedAt: NOW_MS - 60000 });
    context.DataManager = { getLocation: () => SITES.home, getTargets: () => [] };
    get(context, 'SettingsManager').settings.selectedLocation = 'Home';
    const elements = {};
    const root = { querySelector: selector => (elements[selector] ??= { textContent: '', innerHTML: '', hidden: true }) };
    UIManager.populateObjectDetail(VESTA, root);
    assert.strictEqual(elements['#detail-ra'].textContent, 'Fetching the orbit…');
    await UIManager.showMinorPlanetPosition(VESTA, root, UIManager._minorPlanetPositionRequest);

    // Horizons' topocentric Vesta at 2026-12-03 00:00 UT is 14.9692°, -3.6125°
    // (J2000), shown in JNow as the catalogue's positions are
    const jnow = get(context, 'precessFromJ2000')(14.969196849 / 15, -3.612533431);
    assert.strictEqual(elements['#detail-ra'].textContent.slice(0, 7), get(context, 'TimeUtils').formatRAHMS(jnow.ra).slice(0, 7));
    assert.strictEqual(elements['#detail-dec'].textContent.slice(0, 6), get(context, 'TimeUtils').formatDecDMS(jnow.dec).slice(0, 6));
    assert.strictEqual(elements['#detail-position-time'].textContent, '19:00 Dec 2, 2026, from Home');
    assert.match(elements['#detail-altaz'].textContent, /^\d+\.\d° \/ \d+\.\d°$/);
    assert.strictEqual(elements['#detail-orbit'].textContent,
        'Minor Planet Center, epoch 2026-06-09, fetched 2026-12-02 23:59 UTC');
    for (const row of ['position-time', 'altaz', 'orbit']) assert.strictEqual(elements[`#detail-${row}-row`].hidden, false);
    assert.match(elements['#detail-position-note'].textContent, /^A two-body position from the orbit/);
    assert.doesNotMatch(elements['#target-detail-observability'].innerHTML, /Best Month:/);
});

test('Object Detail says why a minor planet has no position when there is no orbit (Issue #462)', async () => {
    reset();
    answer = new Error('dns error');
    const elements = {};
    const root = { querySelector: selector => (elements[selector] ??= { textContent: '', innerHTML: '', hidden: true }) };
    UIManager.populateObjectDetail(VESTA, root);
    await UIManager.showMinorPlanetPosition(VESTA, root, UIManager._minorPlanetPositionRequest);
    assert.strictEqual(elements['#detail-ra'].textContent, 'Changes nightly');
    assert.strictEqual(elements['#detail-orbit-row'], undefined, 'the orbit row stays hidden');
    assert.match(elements['#detail-position-note'].textContent, /couldn't be reached \(dns error\), and none is saved$/);
});
