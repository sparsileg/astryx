/**
 * consistency.test.js
 * Views that show the same quantity for the same night must agree. Daily
 * Visibility, the Sequence Planner, and Best Months each look up the night's
 * twilight their own way; these tests hold them to each other across every
 * site and every night of the year.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

// Best Months works from "today"
const context = loadApp([
    'js/config.js',
    'js/settings-manager.js',
    'js/best-months.js',
    'js/utils-time.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/minor-planet-orbits.js',
    'js/daily-visibility-calculations.js',
    'js/daily-visibility-view.js',
    'js/seqplan-calculations.js',
    'js/optimizer-calculations.js',
], [], { now: '2026-01-01T12:00:00Z' });
const { BestMonths, Daily, SeqPlan, Optimizer } = get(context, `({
    BestMonths, Daily: DailyVisibilityCalculations, SeqPlan: SeqPlanCalculations, Optimizer: OptimizerCalculations
})`);

const MINUTE = 1 / 1440;

/** Each site as a location record, with the flat horizon DataManager supplies by default. */
function location(site) {
    return { ...site, horizon: get(context, 'APP_CONFIG.NOTIONAL_HORIZON') };
}

const twilightCaches = new Map(Object.entries(SITES).map(([name, site]) => [name, BestMonths.buildTwilightCache(location(site))]));

/** Every night of the year at every site. */
function eachNight(callback) {
    for (const [name, site] of Object.entries(SITES)) {
        for (const [dayOffset, night] of twilightCaches.get(name)) {
            callback(name, site, dayOffset, night);
        }
    }
}

const isoDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Same JD to the twilight search's 1-minute precision, or both null. */
function assertSameTime(actual, expected, label) {
    if (actual === null || expected === null) {
        assert.strictEqual(actual, expected, label);
    } else {
        assert.ok(Math.abs(actual - expected) <= MINUTE, `${label}: ${actual} vs ${expected}`);
    }
}

test('Daily Visibility, Sequence Planner, and Best Months use the same dusk and dawn', () => {
    eachNight((name, site, dayOffset, night) => {
        const dateStr = isoDate(night.date);
        const daily = Daily.calculateTwilightTimes(dateStr, site);
        const seqPlan = SeqPlan.calculateSessionTiming(dateStr, site);
        if (night.duskJD !== null && night.dawnJD !== null) {
            assert.strictEqual(daily.darkness, 'astronomical', `${name} ${dateStr}`);
            assertSameTime(daily.duskJD, night.duskJD, `${name} ${dateStr} dusk`);
            assertSameTime(daily.dawnJD, night.dawnJD, `${name} ${dateStr} dawn`);
        } else {
            // Best Months scores the night 0; the others take its darkest window (Issues #376, #384)
            assert.ok([null, 'nautical', 'sunset'].includes(daily.darkness), `${name} ${dateStr}: ${daily.darkness}`);
        }
        assert.strictEqual(seqPlan?.darkness ?? null, daily.darkness, `${name} ${dateStr} session darkness`);
        assertSameTime(seqPlan?.duskJD ?? null, daily.duskJD, `${name} ${dateStr} session dusk`);
        assertSameTime(seqPlan?.dawnJD ?? null, daily.dawnJD, `${name} ${dateStr} session dawn`);
    });
});

test('Daily Visibility Blocked counts the darkness the horizon profile hides (Issue #377)', () => {
    // 25° trees from azimuth 45° to 135°, open elsewhere; Min Alt 15°
    const trees = [
        { azimuth: 0, elevation: 0 }, { azimuth: 44.9, elevation: 0 }, { azimuth: 45, elevation: 25 },
        { azimuth: 135, elevation: 25 }, { azimuth: 135.1, elevation: 0 }, { azimuth: 270, elevation: 0 },
    ];
    const home = { ...location(SITES.home), horizon: trees };
    const blocked = (ra, dec, dateStr) => {
        const { duskJD, dawnJD } = Daily.calculateTwilightTimes(dateStr, home);
        return Daily.calculateSingleDay(dateStr, duskJD, dawnJD, ra, dec, home, 15, trees).blockedMinutes;
    };
    const m42 = blocked(5.588, -5.39, '2026-11-26');
    assert.ok(Math.abs(m42 - 57) <= 2, `M 42 blocked ${m42} min`);
    // Polaris stays in the north, clear of the trees
    assert.strictEqual(blocked(2.53, 89.26, '2026-11-26'), 0);
});

/**
 * The stretch above minAltitude under way at dusk, or the next one, found
 * by scanning altitude a minute at a time: what the Target Details card's
 * rise and set should be (Issue #426)
 */
function scannedStretch(duskJD, ra, dec, site, minAltitude) {
    const getAltitude = get(context, 'getAltitude');
    const up = jd => getAltitude(jd, ra, dec, site.latitude, site.longitude) >= Math.max(minAltitude, 0);
    let rise = null;
    let set = null;
    if (up(duskJD)) {
        for (let jd = duskJD; jd > duskJD - 1; jd -= MINUTE) if (!up(jd - MINUTE)) { rise = jd; break; }
    } else {
        for (let jd = duskJD; jd < duskJD + 1; jd += MINUTE) if (up(jd)) { rise = jd; break; }
    }
    if (rise !== null || up(duskJD)) {
        const from = rise ?? duskJD;
        for (let jd = from; jd < from + 1; jd += MINUTE) if (!up(jd)) { set = jd; break; }
    }
    return { rise, set };
}

test('Daily Visibility rise and set match an altitude scan: before dusk, after dawn, circumpolar, never rising (Issue #426)', () => {
    const home = location(SITES.home);
    context.DataManager = { getLocation: name => (name === 'Home' ? home : null) };
    const dateStr = '2026-11-26';
    const minAltitude = 30;
    const night = target => Daily.assembleSkyglowData(target, dateStr, 'Home', minAltitude, false);
    const check = (target, expect) => {
        const data = night(target);
        const scan = scannedStretch(data.duskJD, target.ra, target.dec, SITES.home, minAltitude);
        assertSameTime(data.riseJD, scan.rise, `${target.object} rise`);
        assertSameTime(data.setJD, scan.set, `${target.object} set`);
        assert.strictEqual(data.neverRises, expect.neverRises ?? false, `${target.object} neverRises`);
        if (expect.riseBeforeDusk !== undefined) assert.strictEqual(data.riseJD < data.duskJD, expect.riseBeforeDusk, `${target.object} risen at dusk`);
        if (expect.setAfterDawn !== undefined) assert.strictEqual(data.setJD > data.dawnJD, expect.setAfterDawn, `${target.object} set after dawn`);
        return data;
    };

    // Up at dusk, its stretch began before it
    check({ object: 'M 31', ra: 0.712, dec: 41.27 }, { riseBeforeDusk: true, setAfterDawn: false });
    // Rises and sets within the night
    check({ object: 'M 42', ra: 5.588, dec: -5.39 }, { riseBeforeDusk: false, setAfterDawn: false });
    // Not up tonight: the next stretch is the next morning's, after dawn (Issue #279)
    const morning = check({ object: 'M 104', ra: 12.666, dec: -11.62 }, {});
    assert.ok(morning.riseJD > morning.dawnJD, 'M 104 rises after dawn');
    assert.ok(morning.timelineCrossings.rises.some(jd => Math.abs(jd - morning.riseJD) <= MINUTE),
        'the timeline shows the morning rise');
    // Circumpolar above Min Alt: no rise, no set, but it is up
    const polaris = check({ object: 'Polaris', ra: 2.53, dec: 89.26 }, {});
    assert.strictEqual(polaris.riseJD, null);
    assert.strictEqual(polaris.setJD, null);
    // Never reaches Min Alt from 39° N
    const tucanae = check({ object: 'NGC 104', ra: 0.402, dec: -72.08 }, { neverRises: true });
    assert.strictEqual(tucanae.riseJD, null);
});

test('Daily Visibility Blocked comes from the location\'s horizon profile only with Use Horizon on (Issue #426)', () => {
    const trees = [
        { azimuth: 0, elevation: 0 }, { azimuth: 44.9, elevation: 0 }, { azimuth: 45, elevation: 25 },
        { azimuth: 135, elevation: 25 }, { azimuth: 135.1, elevation: 0 }, { azimuth: 270, elevation: 0 },
    ];
    const home = { ...location(SITES.home), horizon: trees };
    context.DataManager = { getLocation: () => home };
    const m42 = { object: 'M 42', ra: 5.588, dec: -5.39 };
    const withHorizon = Daily.assembleSkyglowData(m42, '2026-11-26', 'Home', 15, true);
    const without = Daily.assembleSkyglowData(m42, '2026-11-26', 'Home', 15, false);
    assert.ok(Math.abs(withHorizon.blockedMinutes - 57) <= 2, `blocked ${withHorizon.blockedMinutes} min`);
    assert.strictEqual(without.blockedMinutes, 0);
    // Behind the trees the target isn't visible, so it rises later with the horizon on
    assert.ok(withHorizon.riseJD > without.riseJD);
});

test('An Optimizer card\'s peak is the highest the target gets in its window, and its Moon the Imaging Log\'s closest approach (Issues #428, #429 item 3)', () => {
    const A = get(context, '({ getAltitude, getMinMoonSeparation })');
    const targets = [[0.712, 41.27], [1.564, 30.66], [3.79, 24.12], [20.98, 44.33], [21.65, 57.5], [5.588, -5.39], [13.264, 42.03]];
    let compared = 0;
    for (const [site, dates] of [['home', ['2026-02-20', '2026-10-15', '2026-12-23']], ['cerroTololo', ['2026-03-01']], ['helsinki', ['2026-12-20']]]) {
        const loc = location(SITES[site]);
        for (const date of dates) {
            const timing = SeqPlan.calculateSessionTiming(date, loc);
            const session = { date, location: loc, minAltitude: 30, duskJD: timing.duskJD, sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD };
            const candidates = targets.map(([ra, dec], i) => ({ id: `t${i}`, name: `t${i}`, common: '', type: 'GALXY', ra, dec }));
            for (const c of Optimizer.scoreCandidates(candidates, session).scored) {
                const where = `${site} ${date} RA ${c.ra}`;
                // No minute in the window is higher than the peak, and one is within 0.01°
                let highest = -90;
                for (let jd = c.windowStartJD; jd < c.windowEndJD + MINUTE; jd += MINUTE) {
                    highest = Math.max(highest, A.getAltitude(Math.min(jd, c.windowEndJD), c.ra, c.dec, loc.latitude, loc.longitude));
                }
                assert.ok(c.peakAltitude >= highest - 1e-9 && c.peakAltitude - highest < 0.01, `${where}: peak ${c.peakAltitude} vs ${highest}`);
                // With one stretch, the window is the target's night above Min Altitude, as the Imaging Log takes it
                if (c.otherStretches.length === 0) {
                    const logged = A.getMinMoonSeparation(timing.duskJD, timing.dawnJD, c.ra, c.dec, loc.latitude, loc.longitude, 30);
                    assert.ok(Math.abs(c.moonSeparation - logged) < 0.01, `${where}: Moon ${c.moonSeparation} vs the Imaging Log's ${logged}`);
                    compared++;
                }
            }
        }
    }
    assert.ok(compared > 10, `${compared} compared`);
});

test('Daily Visibility\'s Rise and Set are the Optimizer card\'s Window, the longest stretch, and both list the others (Issue #380)', () => {
    const A = get(context, '({ findLongestNightVisibility })');
    // A 45° tree due south (azimuth 165–195°)
    const tree = [{ azimuth: 0, elevation: 0 }, { azimuth: 164.9, elevation: 0 }, { azimuth: 165, elevation: 45 },
        { azimuth: 195, elevation: 45 }, { azimuth: 195.1, elevation: 0 }];
    const cases = [
        // Up from dusk to 02:13, back 03:51–05:59: the first part is the longer
        { site: 'london', date: '2026-12-20', minAltitude: 30, horizon: null, ra: 21.027, dec: 68.17, name: 'NGC 7023', split: true },
        // Circumpolar dips at Helsinki
        { site: 'helsinki', date: '2026-12-20', minAltitude: 30, horizon: null, ra: 22.35, dec: 58.0, name: 'dec 58', split: true },
        { site: 'helsinki', date: '2026-12-20', minAltitude: 30, horizon: null, ra: 4.0, dec: 62.0, name: 'dec 62' },
        // The later part the longer: under way at dusk was the shorter (before #380, what Daily Visibility showed)
        { site: 'helsinki', date: '2026-12-20', minAltitude: 30, horizon: null, ra: 16.0, dec: 58.0, name: 'dec 58, RA 16', split: true, later: true },
        { site: 'london', date: '2026-12-20', minAltitude: 30, horizon: null, ra: 15.0, dec: 68.17, name: 'dec 68, RA 15', split: true, later: true },
        // Behind the tree mid-window
        { site: 'home', date: '2026-12-20', minAltitude: 15, horizon: tree, ra: 6.77, dec: -20.73, name: 'M 41', split: true },
        { site: 'home', date: '2026-12-20', minAltitude: 15, horizon: tree, ra: 7.69, dec: -14.81, name: 'M 46', split: true },
        { site: 'home', date: '2026-12-20', minAltitude: 15, horizon: null, ra: 6.77, dec: -20.73, name: 'M 41, no tree' },
        { site: 'home', date: '2026-12-20', minAltitude: 15, horizon: tree, ra: 7.0, dec: -15.0, name: 'RA 7 Dec -15', split: true, later: true },
    ];
    for (const { site, date, minAltitude, horizon, ra, dec, name, split, later } of cases) {
        const loc = { ...location(SITES[site]), horizon };
        const timing = SeqPlan.calculateSessionTiming(date, loc);
        const session = { date, location: loc, minAltitude, duskJD: timing.duskJD, sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD };
        const [card] = Optimizer.scoreCandidates([{ id: name, name, common: '', type: 'GALXY', ra, dec }], session).scored;
        assert.ok(card, `${name}: scored`);
        const day = Daily.calculateSingleDay(date, timing.duskJD, timing.dawnJD, ra, dec, loc, minAltitude, horizon);
        const start = Math.max(day.riseJD ?? timing.duskJD, timing.duskJD);
        const end = Math.min(day.setJD ?? timing.dawnJD, timing.dawnJD);
        assert.ok(Math.abs(start - card.windowStartJD) <= MINUTE && Math.abs(end - card.windowEndJD) <= MINUTE,
            `${name}: Daily Visibility ${start}–${end} vs the card's ${card.windowStartJD}–${card.windowEndJD}`);
        assert.deepStrictEqual([...day.otherStretches].map(st => ({ ...st })), [...card.otherStretches].map(st => ({ ...st })), `${name}: others`);
        assert.strictEqual(day.otherStretches.length > 0, !!split, `${name}: split`);
        if (later) assert.ok(day.riseJD > day.otherStretches[0].endJD, `${name}: the later stretch`);
        // The To-Do list takes the same stretch
        const todo = A.findLongestNightVisibility(timing.duskJD, timing.dawnJD, ra, dec, loc.latitude, loc.longitude, minAltitude, horizon);
        assert.deepStrictEqual([todo.riseJD, todo.setJD], [day.riseJD, day.setJD], `${name}: To-Do`);
    }
    // NGC 7023: the 8.3 h from dusk, not the 2.1 h before dawn
    const london = SeqPlan.calculateSessionTiming('2026-12-20', location(SITES.london));
    const iris = Daily.calculateSingleDay('2026-12-20', london.duskJD, london.dawnJD, 21.027, 68.17, location(SITES.london), 30, null);
    assert.ok(iris.riseJD < london.duskJD && (iris.setJD - london.duskJD) * 24 > 8, 'NGC 7023 up from dusk for 8 h');
    assert.strictEqual(iris.otherStretches.length, 1);
});

test('Daily Visibility\'s separation is the closest approach over the target\'s night, as the Imaging Log and Yearly find it (Issue #425)', () => {
    const DailyView = get(context, 'DailyVisibilityView');
    // The Pleiades, which the Moon passes within 2° on 23 February 2026
    const m45 = { object: 'M 45', ra: 3.79, dec: 24.1 };
    const separationAt = get(context, `jd => {
        const moon = getMoonPosition(jd);
        return getAngularSeparation(${m45.ra}, ${m45.dec}, moon.ra, moon.dec);
    }`);
    let shown;
    context.DVMoonDial = { update: (element, night) => { shown = night.separation; }, interferenceLevel: () => '' };
    context.document = { getElementById: () => ({}) };
    context.DataManager = { getLocation: () => location(SITES.home) };
    const closerBetween = [];
    for (let day = 1; day <= 28; day++) {
        const dateStr = isoDate(new Date(2026, 1, day));
        const data = Daily.assembleSkyglowData(m45, dateStr, 'Home', 15, false);
        DailyView.populateSeparationDetails(data);
        const start = Math.max(data.riseJD ?? data.duskJD, data.duskJD);
        const end = Math.min(data.setJD ?? data.dawnJD, data.dawnJD);
        const ends = Math.min(separationAt(start), separationAt(end));
        assert.ok(shown <= ends + 1e-9, `${dateStr}: ${shown} beyond the ends' ${ends}`);
        if (ends - shown > 0.2) closerBetween.push(dateStr);
    }
    // That night the Moon is closest between the target's rise and set
    assert.deepStrictEqual(closerBetween, ['2026-02-23']);
});

test('Daily Visibility\'s separation matches the Imaging Log\'s for the same target and night (Issues #425, #426)', () => {
    const DailyView = get(context, 'DailyVisibilityView');
    const imagingLogSeparation = get(context, `(duskJD, dawnJD, target, site, minAlt) =>
        getMinMoonSeparation(duskJD, dawnJD, target.ra, target.dec, site.latitude, site.longitude, minAlt) ??
        getMinMoonSeparation(duskJD, dawnJD, target.ra, target.dec, site.latitude, site.longitude, -90)`);
    context.document = { getElementById: () => ({}) };
    // Targets up for the whole night give the same window to both views
    const cases = [['home', 'M 31', 0.712, 41.27, '2026-11-15'], ['home', 'M 45', 3.79, 24.1, '2026-12-20'],
        ['london', 'M 31', 0.712, 41.27, '2026-12-10'], ['london', 'M 45', 3.79, 24.1, '2026-02-23']];
    for (const [site, object, ra, dec, dateStr] of cases) {
        context.DataManager = { getLocation: () => location(SITES[site]) };
        const target = { object, ra, dec };
        const data = Daily.assembleSkyglowData(target, dateStr, site, 15, false);
        assert.ok(data.riseJD === null || data.riseJD <= data.duskJD, `${site} ${object} ${dateStr} up from dusk`);
        const seen = [];
        context.DVMoonDial = { update: (element, night) => seen.push(night.separation), interferenceLevel: () => '' };
        DailyView.populateSeparationDetails(data);
        const log = imagingLogSeparation(data.duskJD, data.dawnJD, target, SITES[site], 15);
        assert.ok(Math.abs(seen[0] - log) < 0.3, `${site} ${object} ${dateStr}: Daily Visibility ${seen[0]} vs Imaging Log ${log}`);
    }
});

test('On a night without astronomical darkness every view takes the darkest window there is, and says which (Issues #376, #384, #426)', () => {
    const DARK_WINDOWS = get(context, 'DARK_WINDOWS');
    const m31 = { ra: 0.712, dec: 41.27 };
    for (const [site, darkness] of [['london', 'nautical'], ['helsinki', 'sunset'], ['home', 'astronomical']]) {
        context.DataManager = { getLocation: () => location(SITES[site]) };
        const data = Daily.assembleSkyglowData(m31, '2026-06-21', site, 30, false);
        assert.strictEqual(data.darkness, darkness, site);
        assert.ok(data.duskJD < data.dawnJD, site);
        const session = SeqPlan.calculateSessionTiming('2026-06-21', SITES[site]);
        assert.strictEqual(session.darkness, darkness, `${site} session`);
        assertSameTime(session.duskJD, data.duskJD, `${site} session dusk`);
        assertSameTime(session.dawnJD, data.dawnJD, `${site} session dawn`);
        assert.strictEqual(DARK_WINDOWS[darkness].note === null, darkness === 'astronomical', `${site} note`);
    }
    // Where the sun doesn't set there's no night to show or plan
    context.DataManager = { getLocation: () => location(SITES.tromso) };
    const tromso = Daily.assembleSkyglowData(m31, '2026-06-21', 'tromso', 30, false);
    assert.deepStrictEqual({ ...tromso }, { noNight: true, date: '2026-06-21', locationName: 'tromso', minAltitude: 30, useHorizon: false });
    assert.strictEqual(SeqPlan.calculateSessionTiming('2026-06-21', SITES.tromso), null);
});
