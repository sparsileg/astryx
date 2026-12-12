/**
 * performance.test.js
 * Faster code paths give the same answers as the code they replaced: target
 * search (Issue #314), the Imaging Log's sessions read once per render
 * (Issue #334), Best Months progress reported at its repaints (Issue #318)
 * and runs that wait for each other (Issue #371),
 * the night's closest moon approach and peak altitude (Issue #317), and
 * altitude with azimuth in one call and a night's visibility in one pass
 * (Issue #315), and the sub gap of a night of thousands of short subs
 * (Issue #409), and a whole night of 6,000 subs parsed and fused (Issue #437).
 * A designation search also lists its twins (Issue #478).
 * What needs a real page is in tests/ui/checks.mjs.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const context = loadApp(['js/config.js', 'js/data-manager.js', 'js/imaging-log-manager.js', 'js/utils-csv.js']);
const { APP_CONFIG, DataManager, ImagingLogManager, CSVUtils } =
    get(context, '({ APP_CONFIG, DataManager, ImagingLogManager, CSVUtils })');

// The real catalogue, as the app loads it
const DATA_DIR = path.join(__dirname, '..', 'src', 'data');
const meta = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'targets-meta.json'), 'utf8'));
DataManager.targetDatabase = CSVUtils.parseTargetCSV(fs.readFileSync(path.join(DATA_DIR, meta.filename), 'utf8')).targets;

// searchTargets before Issue #314
function searchTargetsBefore(targets, query) {
    const lowerQuery = query.toLowerCase().trim();
    const match = lowerQuery.match(/^([A-Za-z]+)(\d+)$/);
    const spacedQuery = match ? `${match[1]} ${match[2]}` : null;
    return targets.filter(target => {
        const objectLower = target.object.toLowerCase();
        const commonLower = target.common ? target.common.toLowerCase() : '';
        const otherLower = target.other ? target.other.toLowerCase() : '';
        const isCatalogueQuery = !!match || /^[a-z]+\s+\d+$/i.test(lowerQuery);
        const matchesOriginal = objectLower.includes(lowerQuery) || commonLower.includes(lowerQuery) ||
              (!isCatalogueQuery && otherLower.includes(lowerQuery));
        const matchesSpaced = spacedQuery && (objectLower.includes(spacedQuery) || commonLower.includes(spacedQuery) ||
              (!isCatalogueQuery && otherLower.includes(spacedQuery)));
        return matchesOriginal || matchesSpaced;
    }).filter((target, index, arr) => arr.findIndex(t => t.object === target.object) === index);
}

// The issue's queries, the Target Search tutorial's, and some edge cases;
// designations list their twins as well since Issue #478
const QUERIES = ['n', 'ng', 'ngc', 'm', 'orion', 'nebula', '  Orion  ', 'zzz'];
const DESIGNATIONS = ['ic 1', 'M31', 'm 31', 'ngc 70', 'sh2', 'M42', 'NGC7000'];

// The targets before Issue #478 and every twin of theirs, in catalogue order
function withTwins(found) {
    const groups = new Set(found.filter(t => t.group).map(t => t.group));
    return DataManager.targetDatabase.filter(t => found.includes(t) || groups.has(t.group));
}

test('Target search finds the same targets in the same order (Issue #314)', () => {
    assert.strictEqual(DataManager.targetDatabase.length, meta.count, 'whole catalogue loaded');
    for (const query of QUERIES) {
        const expected = searchTargetsBefore(DataManager.targetDatabase, query).map(t => t.object);
        assert.deepStrictEqual(DataManager.searchTargets(query).map(t => t.object), expected, query);
    }
    for (const query of DESIGNATIONS) {
        const expected = withTwins(searchTargetsBefore(DataManager.targetDatabase, query)).map(t => t.object);
        assert.deepStrictEqual(DataManager.searchTargets(query).map(t => t.object), expected, query);
    }
});

test('A designation lists its twins, whichever of their names it is (Issue #478)', () => {
    const jellyfish = ['IC 443', 'LBN 844', 'SNR G189.1+03.0', 'Sh 2-248'];
    for (const query of ['Sh 2-248', 'sh2-248']) {
        assert.deepStrictEqual([...DataManager.searchTargets(query).map(t => t.object)].sort(), jellyfish, query);
    }
    // IC 443 also finds IC 4430 to IC 4439, and their twins
    for (const query of ['IC 443', 'ic443']) {
        const found = DataManager.searchTargets(query).map(t => t.object);
        assert.ok(jellyfish.every(n => found.includes(n)), query);
    }
});

test('Target search stops at its limit, keeping catalogue order (Issue #314)', () => {
    const limit = APP_CONFIG.PROJECT_TARGET_SEARCH_LIMIT;
    for (const query of ['ng', 'orion', 'zzz']) {
        const all = DataManager.searchTargets(query).map(t => t.object);
        assert.deepStrictEqual(DataManager.searchTargets(query, limit).map(t => t.object), all.slice(0, limit), query);
    }
});

test('Sessions grouped once give each project its own sessions and integration (Issue #334)', () => {
    const sessions = [
        { id: 1, projectId: 1, filter: 'L', subLength: 300, usedExposures: 10 },
        { id: 2, projectId: 2, filter: 'Ha', subLength: 600, usedExposures: 5 },
        { id: 3, projectId: 1, filter: 'L', subLength: 120, usedExposures: 0 },
        { id: 4, projectId: 1, filter: 'OIII', subLength: 2.5, usedExposures: '' },
        { id: 5, projectId: 1, filter: 'Ha', subLength: 180, usedExposures: 20 },
    ];
    const byProject = ImagingLogManager.groupSessionsByProject(sessions);
    for (const projectId of [1, 2]) {
        const own = sessions.filter(s => s.projectId === projectId).map(s => s.id);
        assert.deepStrictEqual([...byProject.get(projectId)].map(s => s.id), own, `project ${projectId}`);
    }
    assert.strictEqual(byProject.get(3), undefined, 'a project with no sessions');
    assert.deepStrictEqual({ ...ImagingLogManager.integrationTimeByFilter(byProject.get(1)) }, { L: 3000, OIII: 0, Ha: 3600 });
});

// Best Months over a small catalogue, every calculation stubbed: only the
// progress it reports is under test
const bestMonthsContext = loadApp(['js/config.js', 'js/best-months.js', 'js/astro-target.js']);
const { BestMonths } = get(bestMonthsContext, '({ BestMonths })');
const BEST_MONTHS_TARGETS = 250;
Object.assign(bestMonthsContext, {
    DataManager: {
        getLocation: () => ({}),
        getLocations: () => ({ Home: {}, 'Dark Site': {}, Away: {} }),
        getTargets: () => Array.from({ length: BEST_MONTHS_TARGETS }, (_, i) => ({ object: `T ${i + 1}` })),
        bulkUpdateTargets: async () => {},
        loadTargets: async () => {},
    },
    SettingsManager: new Proxy({}, { get: () => async () => {} }),
    setTimeout,
});
Object.assign(BestMonths, {
    buildTwilightCache: () => ({}),
    calculateBestMonth: () => ({ bestMonth: null }),
    calculateVisibilityWindow: () => ({ visibilityStart: null }),
});

test('Best Months reports progress every so many targets and at the end (Issue #318)', async () => {
    const reported = [];
    await BestMonths.calculateBestMonths('Home', 30, 2, (processed, total, name) => reported.push([processed, total, name]));
    const every = APP_CONFIG.BEST_MONTHS_PROGRESS_EVERY;
    const counts = Array.from({ length: Math.ceil(BEST_MONTHS_TARGETS / every) }, (_, i) => Math.min((i + 1) * every, BEST_MONTHS_TARGETS));
    const expected = counts.map(n => [n, BEST_MONTHS_TARGETS, `T ${n}`]);
    assert.deepStrictEqual(reported, expected);
});

test('All Locations\' time remaining falls steadily to zero (Issue #318)', async () => {
    const MS_PER_TARGET = 4;
    const estimates = [];
    await BestMonths.calculateBestMonthsForAllLocations(30, 2, progress => {
        if (progress.phase !== 'target') return;
        // Every target takes as long, so the estimate is exact
        estimates.push(BestMonths.remainingSeconds(progress.runProcessed * MS_PER_TARGET, progress.runProcessed, progress.runTotal));
    });
    const every = APP_CONFIG.BEST_MONTHS_PROGRESS_EVERY;
    const runTotal = 3 * BEST_MONTHS_TARGETS;
    assert.strictEqual(estimates.length, 3 * Math.ceil(BEST_MONTHS_TARGETS / every));
    assert.strictEqual(estimates[0], Math.round((runTotal - every) * MS_PER_TARGET / 1000), 'first estimate');
    estimates.slice(1).forEach((e, i) => assert.ok(e <= estimates[i], `estimate rose: ${estimates}`));
    assert.strictEqual(estimates.at(-1), 0);
});

// Best Months over a stored catalogue that each run reads and writes back
function bestMonthsStore() {
    const context = loadApp(['js/config.js', 'js/best-months.js', 'js/astro-target.js']);
    const { BestMonths: runs } = get(context, '({ BestMonths })');
    const store = { targets: Array.from({ length: 300 }, (_, i) => ({ object: `T ${i + 1}` })) };
    Object.assign(context, {
        DataManager: {
            getLocation: () => ({}),
            getLocations: () => ({ A: {}, B: {} }),
            getTargets: () => store.targets,
            bulkUpdateTargets: async updated => { store.targets = updated; },
            loadTargets: async () => {},
        },
        SettingsManager: new Proxy({}, { get: () => async () => {} }),
        setTimeout,
    });
    Object.assign(runs, {
        buildTwilightCache: () => ({}),
        calculateBestMonth: () => ({ bestMonth: 6, peakAltitude: 50 }),
        calculateVisibilityWindow: () => ({ visibilityStart: 5, visibilityEnd: 7 }),
    });
    return { runs, store };
}
const locationsWithResults = store => ['A', 'B'].filter(name => store.targets.every(t => t.bestMonth?.[name] === 6));

test('Two overlapping Best Months runs leave both locations\' results on every target (Issue #371)', async () => {
    const { runs, store } = bestMonthsStore();
    const [a, b] = await Promise.all([runs.calculateBestMonths('A', 30, 2), runs.calculateBestMonths('B', 30, 2)]);
    assert.strictEqual(a.cancelled, false);
    assert.strictEqual(b.cancelled, false);
    assert.deepStrictEqual(locationsWithResults(store), ['A', 'B']);
    assert.strictEqual(runs.isCalculating, false);
});

test('Cancel stops the run in progress and the one waiting, not a later one (Issue #371)', async () => {
    const { runs, store } = bestMonthsStore();
    const a = runs.calculateBestMonths('A', 30, 2, () => runs.cancelCalculation());
    const b = runs.calculateBestMonths('B', 30, 2);
    assert.strictEqual(runs.isCalculating, true);
    assert.strictEqual((await a).cancelled, true);
    assert.strictEqual((await b).cancelled, true);
    assert.deepStrictEqual(locationsWithResults(store), [], 'cancelled runs change nothing (Issue #307)');
    assert.strictEqual((await runs.calculateBestMonths('B', 30, 2)).cancelled, false);
    assert.deepStrictEqual(locationsWithResults(store), ['B']);
});

test('All Locations cancelled during the second location counts only the first as processed (Issue #422)', async () => {
    const { runs, store } = bestMonthsStore();
    const result = await runs.calculateBestMonthsForAllLocations(30, 2, progress => {
        if (progress.currentLocation === 'B' && progress.phase === 'target') runs.cancelCalculation();
    });
    assert.strictEqual(result.cancelled, true);
    assert.strictEqual(result.locationsProcessed, 1);
    assert.deepStrictEqual(Object.keys(result.locationResults), ['A']);
    assert.deepStrictEqual(locationsWithResults(store), ['A']);
});

test('Best Months reports each location calculated, not a cancelled one, without touching the page (Issue #422)', async () => {
    // No document in the context: a run that reached for the page would throw
    const { runs } = bestMonthsStore();
    const calculated = [];
    runs.onLocationCalculated = name => calculated.push(name);
    await runs.calculateBestMonthsForAllLocations(30, 2);
    await runs.calculateBestMonths('B', 30, 2, () => runs.cancelCalculation());
    assert.deepStrictEqual(calculated, ['A', 'B']);
});

test('A failed Best Months run doesn\'t stop the next (Issue #371)', async () => {
    const { runs, store } = bestMonthsStore();
    const failing = runs.calculateBestMonths('A', 30, 2, () => { throw new Error('boom'); });
    const next = runs.calculateBestMonths('B', 30, 2);
    await assert.rejects(failing, /boom/);
    assert.strictEqual((await next).cancelled, false);
    assert.deepStrictEqual(locationsWithResults(store), ['B']);
    assert.strictEqual(runs.isCalculating, false);
});

const astro = get(loadApp(['js/config.js', 'js/astro-core.js', 'js/astro-moon.js', 'js/astro-sun.js', 'js/astro-target.js']), `({
    APP_CONFIG, getLST, hoursToRadians, degreesToRadians, radiansToDegrees,
    getAltitude, getAzimuth, getAltAz, isAboveHorizon, isVisibleAt,
    getMoonPosition, getAngularSeparation, getMinMoonSeparation, getPeakAltitude,
    findTargetTransit, findAstronomicalDusk, findNextAstronomicalDawn,
    findTargetRise, findTargetSet, scanVisibility
})`);

// getMinMoonSeparation before Issue #317: every 1-minute sample
function minMoonSeparationBefore(startJD, endJD, ra, dec, latitude, longitude, minAltitude) {
    const stepSize = astro.APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    const steps = Math.ceil((endJD - startJD) / stepSize);
    let min = null;
    for (let i = 0; i <= steps; i++) {
        const jd = Math.min(startJD + i * stepSize, endJD);
        if (astro.getAltitude(jd, ra, dec, latitude, longitude) < minAltitude) continue;
        const moon = astro.getMoonPosition(jd);
        const separation = astro.getAngularSeparation(ra, dec, moon.ra, moon.dec);
        if (min === null || separation < min) min = separation;
    }
    return min;
}

const MAX_ALTITUDE_PER_MINUTE = 15 / 60;

// The peak scan before Issue #317: every minute from dusk
function peakAltitudeBefore(startJD, endJD, ra, dec, latitude, longitude) {
    let max = -999;
    for (let jd = startJD; jd <= endJD; jd += 1 / 1440) max = Math.max(max, astro.getAltitude(jd, ra, dec, latitude, longitude));
    return max;
}

// A night every four months at every site, for targets across the sky
function* nights() {
    for (const [name, site] of Object.entries(SITES)) {
        for (const month of [0, 4, 8]) {
            const date = new Date(2026, month, 10);
            const dusk = astro.findAstronomicalDusk(date, site.latitude, site.longitude, site.timezone, false);
            const dawn = astro.findNextAstronomicalDawn(date, site.latitude, site.longitude, site.timezone, false);
            if (dusk === null || dawn === null) continue;
            for (const ra of [0, 8, 16]) {
                for (const dec of [-75, -30, 15, 45, 80]) yield { name, site, month, dusk, dawn, ra, dec };
            }
        }
    }
}

test('The closest moon approach matches every-minute sampling within 0.01° (Issue #317)', () => {
    let compared = 0;
    for (const { name, site, month, dusk, dawn, ra, dec } of nights()) {
        const { latitude, longitude } = site;
        // A threshold the target only just clears is a stretch shorter than the coarse step
        const peak = astro.getPeakAltitude(dusk, dawn, ra, dec, latitude, longitude).altitude;
        for (const minAltitude of [30, -90, peak - 0.02]) {
            const expected = minMoonSeparationBefore(dusk, dawn, ra, dec, latitude, longitude, minAltitude);
            const actual = astro.getMinMoonSeparation(dusk, dawn, ra, dec, latitude, longitude, minAltitude);
            const where = `${name} month ${month + 1}, RA ${ra} Dec ${dec}, above ${minAltitude.toFixed(2)}°`;
            if (expected === null) {
                assert.strictEqual(actual, null, where);
            } else {
                assert.ok(Math.abs(actual - expected) <= 0.01, `${where}: ${actual} vs ${expected}`);
                compared++;
            }
        }
    }
    assert.ok(compared > 0);
});

test('Peak altitude is the culmination altitude when transit is in the window, else the higher end (Issue #317)', () => {
    for (const { name, site, month, dusk, dawn, ra, dec } of nights()) {
        const { latitude, longitude } = site;
        const where = `${name} month ${month + 1}, RA ${ra} Dec ${dec}`;
        const peak = astro.getPeakAltitude(dusk, dawn, ra, dec, latitude, longitude);
        const scanned = peakAltitudeBefore(dusk, dawn, ra, dec, latitude, longitude);
        // Never below the scan, which can only miss the top
        assert.ok(peak.altitude >= scanned - 1e-9, `${where}: ${peak.altitude} below ${scanned}`);
        assert.ok(peak.jd >= dusk && peak.jd <= dawn, where);
        assert.ok(Math.abs(astro.getAltitude(peak.jd, ra, dec, latitude, longitude) - peak.altitude) < 0.001, `${where}: altitude at its time`);
        if (astro.findTargetTransit(dusk, dawn, ra, longitude) !== null) {
            assert.strictEqual(peak.altitude, 90 - Math.abs(latitude - dec), where);
            // Near the zenith altitude changes fast even at transit: at most 15° an hour
            assert.ok(peak.altitude - scanned <= MAX_ALTITUDE_PER_MINUTE, `${where}: ${peak.altitude} vs ${scanned}`);
        } else {
            const ends = Math.max(...[dusk, dawn].map(jd => astro.getAltitude(jd, ra, dec, latitude, longitude)));
            assert.strictEqual(peak.altitude, ends, where);
        }
    }
});

// getAzimuth before Issue #315
function azimuthBefore(jd, raHours, decDeg, latitude, longitude) {
    const hourAngle = ((astro.getLST(jd, longitude) - raHours + 12) % 24 + 24) % 24 - 12;
    const h = astro.hoursToRadians(hourAngle);
    const d = astro.degreesToRadians(decDeg);
    const phi = astro.degreesToRadians(latitude);
    const sinAlt = Math.sin(d) * Math.sin(phi) + Math.cos(d) * Math.cos(phi) * Math.cos(h);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    const cosAz = (Math.sin(d) - Math.sin(alt) * Math.sin(phi)) / (Math.cos(alt) * Math.cos(phi));
    let azimuth = Math.acos(Math.max(-1, Math.min(1, cosAz)));
    if (Math.sin(h) > 0) azimuth = 2 * Math.PI - azimuth;
    return astro.radiansToDegrees(azimuth) % 360;
}

// Every half hour of a day, at every site, for targets across the sky, the pole and zenith included
function* instants() {
    const startJD = 2461330.5;
    for (const [name, site] of Object.entries(SITES)) {
        for (const ra of [0, 5.5, 11, 17.25]) {
            for (const dec of [-90, -60, -20, 0, 30, 60, 90, site.latitude]) {
                for (let i = 0; i < 48; i++) yield { name, site, jd: startJD + i / 48, ra, dec };
            }
        }
    }
}

test('Altitude and azimuth together are the same numbers as each on its own (Issue #315)', () => {
    for (const { name, site, jd, ra, dec } of instants()) {
        const { altitude, azimuth } = astro.getAltAz(jd, ra, dec, site.latitude, site.longitude);
        const where = `${name} JD ${jd} RA ${ra} Dec ${dec}`;
        assert.strictEqual(altitude, astro.getAltitude(jd, ra, dec, site.latitude, site.longitude), where);
        assert.strictEqual(azimuth, azimuthBefore(jd, ra, dec, site.latitude, site.longitude), where);
    }
});

test('Visible at an instant is what altitude, azimuth and the horizon check give (Issue #315)', () => {
    const profile = [{ azimuth: 0, elevation: 10 }, { azimuth: 90, elevation: 35 }, { azimuth: 200, elevation: 5 }, { azimuth: 300, elevation: 25 }];
    for (const { name, site, jd, ra, dec } of instants()) {
        const altitude = astro.getAltitude(jd, ra, dec, site.latitude, site.longitude);
        const azimuth = azimuthBefore(jd, ra, dec, site.latitude, site.longitude);
        for (const horizon of [null, [], profile]) {
            // Below 0° too: without a profile the horizon is flat at 0°
            for (const minAltitude of [-10, 0, 20, 40]) {
                assert.strictEqual(astro.isVisibleAt(jd, ra, dec, site.latitude, site.longitude, minAltitude, horizon),
                    astro.isAboveHorizon(altitude, azimuth, minAltitude, horizon),
                    `${name} JD ${jd} RA ${ra} Dec ${dec}, min ${minAltitude}°, ${horizon ? horizon.length : 'no'} horizon points`);
            }
        }
    }
});

// isTargetVisibleDuringWindow before Issue #315: the first sample the
// target is visible at, or null. Its last sample could fall after endJD.
function firstVisibleBefore(startJD, endJD, ra, dec, latitude, longitude, minAltitude, horizon) {
    const stepSize = astro.APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    const steps = Math.ceil((endJD - startJD) / stepSize);
    for (let i = 0; i <= steps; i++) {
        const jd = startJD + i * stepSize;
        if (astro.isAboveHorizon(astro.getAltitude(jd, ra, dec, latitude, longitude),
            azimuthBefore(jd, ra, dec, latitude, longitude), minAltitude, horizon)) return jd;
    }
    return null;
}

test('One pass over a night gives every visible stretch, agreeing with the rise and set searches (Issues #315, #380)', () => {
    // A horizon that hides the east, so some targets dip behind it and come back
    const profile = [{ azimuth: 0, elevation: 5 }, { azimuth: 80, elevation: 45 }, { azimuth: 120, elevation: 45 }, { azimuth: 160, elevation: 5 }];
    let dips = 0;
    for (const { name, site, month, dusk, dawn, ra, dec } of nights()) {
        const { latitude, longitude } = site;
        for (const horizon of [null, profile]) {
            for (const minAltitude of [0, 30]) {
                const where = `${name} month ${month + 1}, RA ${ra} Dec ${dec}, min ${minAltitude}°, ${horizon ? 'a' : 'no'} horizon`;
                const stretches = astro.scanVisibility(dusk, dawn, ra, dec, latitude, longitude, minAltitude, horizon);
                const upAtStart = astro.isVisibleAt(dusk, ra, dec, latitude, longitude, minAltitude, horizon);
                const upAtEnd = astro.isVisibleAt(dawn, ra, dec, latitude, longitude, minAltitude, horizon);
                // In order, apart, each with a start before its end
                stretches.forEach((s, i) => {
                    assert.ok(s.startJD <= s.endJD, `${where}: stretch ${i}`);
                    if (i > 0) assert.ok(s.startJD > stretches[i - 1].endJD, `${where}: stretch ${i} overlaps`);
                });
                // The first rise is the first stretch not under way at dusk
                const rises = stretches.map(s => s.startJD).filter((jd, i) => !(i === 0 && upAtStart && jd === dusk));
                assert.strictEqual(rises[0] ?? null, astro.findTargetRise(dusk, dawn, ra, dec, latitude, longitude, minAltitude, horizon), `${where}: rise`);
                // The set is the last stretch's end, unless it's up at dawn
                const lastSet = stretches.length > 0 && !upAtEnd ? stretches[stretches.length - 1].endJD : null;
                const set = astro.findTargetSet(dusk, dawn, ra, dec, latitude, longitude, minAltitude, horizon);
                if (lastSet !== set) {
                    // findTargetSet's last sample falls short of dawn by under a step
                    assert.ok(lastSet !== null && dawn - lastSet < astro.APP_CONFIG.TARGET_SEARCH_STEP_SIZE, `${where}: set ${lastSet} vs ${set}`);
                }
                if (upAtStart && upAtEnd && stretches.length > 1) dips++;
                // The old search agrees, except when only its sample after dawn saw the target
                const firstBefore = firstVisibleBefore(dusk, dawn, ra, dec, latitude, longitude, minAltitude, horizon);
                if ((stretches.length > 0) !== (firstBefore !== null)) {
                    assert.ok(stretches.length === 0 && firstBefore > dawn, `${where}: visible vs ${firstBefore}`);
                }
            }
        }
    }
    assert.ok(dips > 0, 'no night had a dip');
});

// scanVisibility before Issue #405: every search step from the start
function scanVisibilityBefore(startJD, endJD, ra, dec, latitude, longitude, minAltitude, horizon) {
    const stepSize = astro.APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    const stretches = [];
    let stretchStartJD = null;
    for (let jd = startJD; jd <= endJD; jd += stepSize) {
        const visibleNow = astro.isVisibleAt(jd, ra, dec, latitude, longitude, minAltitude, horizon);
        if (visibleNow && stretchStartJD === null) {
            stretchStartJD = jd;
        } else if (!visibleNow && stretchStartJD !== null) {
            stretches.push({ startJD: stretchStartJD, endJD: jd });
            stretchStartJD = null;
        }
    }
    if (stretchStartJD !== null) stretches.push({ startJD: stretchStartJD, endJD });
    return stretches;
}

// A 45° wall with a 4°-wide gap due south, and the east hidden
const NOTCH = [
    { azimuth: 0, elevation: 45 }, { azimuth: 177.9, elevation: 45 }, { azimuth: 178, elevation: 0 },
    { azimuth: 182, elevation: 0 }, { azimuth: 182.1, elevation: 45 },
];

test('The visibility scan gives exactly the stretches a check every minute gives, at every test site and behind a narrow notch (Issues #405, #429 item 8)', () => {
    let compared = 0;
    let throughNotch = 0;
    for (const { name, site, month, dusk, dawn, ra, dec } of nights()) {
        const { latitude, longitude } = site;
        for (const [horizon, minAltitude] of [[null, 30], [NOTCH, 0], [NOTCH, 30]]) {
            const where = `${name} month ${month + 1}, RA ${ra} Dec ${dec}, min ${minAltitude}°, ${horizon ? 'notch' : 'no horizon'}`;
            const actual = astro.scanVisibility(dusk, dawn, ra, dec, latitude, longitude, minAltitude, horizon);
            const expected = scanVisibilityBefore(dusk, dawn, ra, dec, latitude, longitude, minAltitude, horizon);
            assert.deepStrictEqual([...actual].map(s => ({ ...s })), expected, where);
            compared++;
            if (horizon && actual.some(s => s.endJD - s.startJD < 1 / 24)) throughNotch++;
        }
    }
    assert.ok(compared > 100);
    assert.ok(throughNotch > 0, 'no target passed through the notch');
});

test('The visibility scan is several times faster than a check every minute (Issue #405)', () => {
    const site = SITES.home;
    const dusk = astro.findAstronomicalDusk(new Date(2026, 11, 20), site.latitude, site.longitude, site.timezone, false);
    const dawn = astro.findNextAstronomicalDawn(new Date(2026, 11, 20), site.latitude, site.longitude, site.timezone, false);
    const targets = [];
    for (let ra = 0; ra < 24; ra += 1) for (let dec = -80; dec <= 85; dec += 15) targets.push([ra, dec]);
    const time = scan => {
        const t0 = performance.now();
        for (const [ra, dec] of targets) scan(dusk, dawn, ra, dec, site.latitude, site.longitude, 30, null);
        return performance.now() - t0;
    };
    time(astro.scanVisibility);
    const before = time(scanVisibilityBefore);
    const after = time(astro.scanVisibility);
    assert.ok(after * 3 < before, `${after.toFixed(0)} ms vs ${before.toFixed(0)} ms every minute`);
});

// --- Sub gap (Issue #409) ---
const logContext = loadApp(['js/asiair-log-parser.js', 'js/config.js', 'js/settings-manager.js', 'js/utils-time.js']);
const AsiairLogParser = get(logContext, 'AsiairLogParser');

// measureSubGap before Issue #409: every gap checked against every event
function measureSubGapBefore(runs, includeSub = () => true) {
    const cleanGaps = [];
    const ditheredOverheads = [];
    for (const run of runs.filter(r => r.kind === 'light')) {
        const dithers = run.events.filter(e => e.type === 'dither' && e.start && e.end);
        const otherEventTimes = run.events.filter(e => e.type !== 'dither')
            .map(e => e.start ?? e.at ?? e.startedAt).filter(Boolean);
        for (const block of run.blocks) {
            for (let i = 0; i < block.subs.length - 1; i++) {
                const a = block.subs[i], b = block.subs[i + 1];
                if (!a.startedAt || !a.exposureS || !b.startedAt) continue;
                if (a.exposureS !== b.exposureS) continue;
                if (!includeSub(a) || !includeSub(b)) continue;
                if (otherEventTimes.some(t => t >= a.startedAt && t < b.startedAt)) continue;
                if (run.retargetTimes.some(t => t > a.startedAt && t <= b.startedAt)) continue;
                const windowStart = new Date(a.startedAt.getTime() + a.exposureS * 1000);
                const windowEnd = b.startedAt;
                const gapS = (windowEnd.getTime() - windowStart.getTime()) / 1000;
                if (gapS < 0 || gapS >= APP_CONFIG.ASIAIR_SUB_GAP_MAX_S) continue;
                const dithersHere = dithers.filter(d => d.start >= windowStart && d.start < windowEnd);
                if (dithersHere.length === 0) {
                    cleanGaps.push(gapS);
                } else if (dithersHere.every(d => d.outcome === 'done')) {
                    ditheredOverheads.push(gapS - dithersHere.reduce((sum, d) => sum + d.durationS, 0));
                }
            }
        }
    }
    const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
    const median = (values) => {
        const sorted = [...values].sort((x, y) => x - y);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    };
    const withoutPauses = (values) => values.filter(v => v <= median(values) + APP_CONFIG.ASIAIR_SUB_GAP_OUTLIER_S);
    if (cleanGaps.length > 0) {
        const kept = withoutPauses(cleanGaps);
        return { meanS: mean(kept), n: kept.length, ditherEverySub: false };
    }
    if (ditheredOverheads.length > 0) {
        const kept = withoutPauses(ditheredOverheads);
        return { meanS: Math.max(0, mean(kept)), n: kept.length, ditherEverySub: true };
    }
    return null;
}

// An Autorun log of `runs` runs of `subs` subs each, with dithers every third
// sub (some timing out), autofocus runs, re-targets and plan changes as the
// seeded random numbers fall
function autorunLog(runs, subs, { exposureS, dither, af, retarget, planChange }, seed) {
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const stamp = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ').replace(/-/g, '/');
    const lines = [];
    let t = Date.UTC(2026, 1, 3, 20, 0, 0);
    for (let r = 0; r < runs; r++) {
        let exposure = exposureS;
        lines.push(`${stamp(t)} [Autorun|Begin] M ${r + 1} Start`,
            `${stamp(t)} Mount slews to target position: RA:5h18m12s DEC:+34°22'57"`,
            `${stamp(t)} Shooting ${subs} light frames, exposure ${exposure}.0s Bin1`);
        t += 60000;
        for (let i = 1; i <= subs; i++) {
            if (random() < planChange) {
                exposure = [2, 10, 30][Math.floor(random() * 3)];
                lines.push(`${stamp(t)} Shooting ${subs} light frames, exposure ${exposure}.0s Bin1`);
            }
            lines.push(`${stamp(t)} Exposure ${exposure}.0s image ${i}#`);
            const end = t + exposure * 1000;
            t = end + Math.floor(random() * 3 + 1) * 1000;
            if (i % 3 === 0 && random() < dither) {
                const settleS = Math.floor(random() * 20 + 3);
                lines.push(`${stamp(end)} [Guide] Dither`, `${stamp(end)} [Guide] Dither Settle`,
                    `${stamp(end + settleS * 1000)} [Guide] Settle ${random() < 0.1 ? 'Timeout' : 'Done'}`);
                t += settleS * 1000;
            }
            if (random() < af) {
                lines.push(`${stamp(end + 500)} [AutoFocus|Begin] Run AF`, `${stamp(end + 20000)} [AutoFocus|End] Auto focus succeeded`);
                t += 25000;
            }
            if (random() < retarget) lines.push(`${stamp(t)} Target RA:6h33m8s DEC:+4°57'0"`);
        }
        lines.push(`${stamp(t + 1000)} [Autorun|End] Finish Autorun`);
        t += 120000;
    }
    return lines.join('\n');
}

test('Sub gap gives the same result as checking every gap against every event (Issue #409)', () => {
    for (let seed = 1; seed <= 40; seed++) {
        const runs = AsiairLogParser.parse(autorunLog(1 + seed % 3, 60 + seed * 3, {
            exposureS: [2, 30, 300][seed % 3], dither: (seed % 5) / 4, af: 0.03, retarget: 0.03, planChange: seed % 2 ? 0.02 : 0,
        }, seed)).runs;
        for (const includeSub of [() => true, sub => sub.imageNo % 7 !== 0]) {
            assert.deepStrictEqual({ ...AsiairLogParser.measureSubGap(runs, includeSub) }, { ...measureSubGapBefore(runs, includeSub) }, `seed ${seed}`);
        }
    }
});

test('Sub gap of 6,000 two-second subs takes a fraction of a second (Issue #409)', () => {
    const MAX_MS = 200;  // about 2 s before Issue #409
    const runs = AsiairLogParser.parse(autorunLog(1, 6000, { exposureS: 2, dither: 1, af: 0, retarget: 0, planChange: 0 }, 1)).runs;
    const started = Date.now();
    const subGap = AsiairLogParser.measureSubGap(runs);
    assert.ok(Date.now() - started < MAX_MS, `${Date.now() - started} ms`);
    assert.strictEqual(subGap.n > 3000, true);
});

// --- A whole large log (Issue #437) ---
const fusionContext = loadApp(['js/asiair-log-parser.js', 'js/phd2-log-parser.js', 'js/config.js', 'js/settings-manager.js', 'js/utils-time.js',
    'js/astro-core.js', 'js/astro-target.js', 'js/session-invariants.js', 'js/session-fusion.js',
    'js/session-detectors.js', 'js/session-recommendations.js']);

test('A night of 6,000 two-second subs parses and fuses within seconds (Issue #437)', () => {
    const MAX_MS = 3000;  // about 0.6 s when written
    const text = autorunLog(1, 6000, { exposureS: 2, dither: 0.2, af: 0.01, retarget: 0.01, planChange: 0 }, 7);
    const started = Date.now();
    const parsed = get(fusionContext, 'AsiairLogParser').parse(text);
    const fused = get(fusionContext, 'SessionFusion').fuseNight(parsed);
    const elapsed = Date.now() - started;
    assert.ok(elapsed < MAX_MS, `${elapsed} ms`);
    assert.strictEqual(fused.metrics.totalSubs, 6000);
});
