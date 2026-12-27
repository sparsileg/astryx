/**
 * moving-targets.test.js
 * Planets and minor planets in the views (Issue #462 step 2): the shared
 * position at a time (getTargetPosition), and Daily Visibility, Yearly
 * Observability, the Viewfinder, the Sequence Planner, Object Detail and
 * the Imaging Log placing Mars and Ceres where
 * getPlanetPosition and getMinorPlanetPosition put them at the times each
 * samples. Fixed targets keep their results: the snapshot and consistency
 * tests hold those.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const NOW = '2026-12-03T02:00:00Z';     // 21:00 at home, in darkness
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
    'js/yearly-observability-calculations.js',
    'js/daily-visibility-calculations.js',
    'js/fov-calculations.js',
    'js/fov-annotation.js',
    'js/fov-controller.js',
    'js/seqplan-calculations.js',
    'js/seqplan-optimizer.js',
    'js/seqplan-view.js',
    'js/utils-html.js',
    'js/ui-manager.js',
    'js/imaging-log-view.js',
], [], { now: NOW });
const { MinorPlanetOrbits, Daily, Yearly, FOVView, SeqPlan, SeqPlanView, UIManager, ImagingLogView, A } = get(context, `({
    MinorPlanetOrbits, Daily: DailyVisibilityCalculations, Yearly: YearlyObservabilityCalculations, FOVView,
    SeqPlan: SeqPlanCalculations, SeqPlanView, UIManager, ImagingLogView,
    A: { getTargetPosition, getPlanetPosition, getMinorPlanetPosition, getAltitude, getPeakAltitude, positionAt, dateToJD,
         findDarkestWindow, findTargetTransit, getMinMoonSeparation }
})`);

const HOME = { ...SITES.home, horizon: get(context, 'APP_CONFIG.NOTIONAL_HORIZON') };
const MARS = { object: 'Mars', catalogue: 'Planet', type: 'PLNET', ra: 0, dec: 0 };
const CERES = { object: 'MP 1', common: 'Ceres', catalogue: 'Minor Planet', type: 'MPLAN', ra: 0, dec: 0 };
const M42 = { object: 'M 42', type: 'BRTNB', ra: 5.588, dec: -5.39 };
const CERES_ORBIT = MinorPlanetOrbits.parse(require('./fixtures/mpc/get-orb-ceres.json'));

// Ceres' orbit saved, as the desktop app saves it
const storage = new Map([[get(context, 'APP_CONFIG.MINOR_PLANET_ORBIT_KEY_PREFIX') + '1',
    JSON.stringify({ orbit: CERES_ORBIT, fetchedAt: Date.parse(NOW) })]]);
Object.assign(context, {
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: () => {} },
    window: {},
    App: { currentView: null },
    VisibilityTargets: { currentTarget: null },
    DataManager: { getLocation: () => HOME, diameterOf: target => ({ Mars: 6792.4 })[target.object] ?? null },
});
const toasts = [];
UIManager.showToast = (message, type) => toasts.push([message, type]);
get(context, 'SettingsManager').settings.selectedLocation = 'Home';

/** Each target's position at a time, worked out in full */
const exactly = {
    Mars: jd => A.getPlanetPosition('Mars', jd, HOME),
    'MP 1': jd => A.getMinorPlanetPosition(CERES_ORBIT, jd, HOME),
};

const arcsecApart = (a, b) => {
    let dRa = (a.ra - b.ra) * 15;
    dRa -= 360 * Math.round(dRa / 360);
    return Math.hypot(dRa * Math.cos(b.dec * Math.PI / 180), a.dec - b.dec) * 3600;
};
// A track's interpolation adds well under an arcsecond (astro-minor-planet.js)
const TRACK_TOLERANCE_ARCSEC = 1;
const ALTITUDE_TOLERANCE_DEG = 0.01;
// Rise and set are scanned minute by minute: at most a quarter degree of
// altitude at the home site
const MINUTE_OF_ALTITUDE_DEG = 0.25;

test('getTargetPosition: a fixed target is itself, a planet and a minor planet a track, none without an orbit (Issue #462)', () => {
    const fixed = A.getTargetPosition(M42, HOME);
    assert.deepStrictEqual({ ...fixed }, { ra: 5.588, dec: -5.39 });
    for (const target of [MARS, CERES]) {
        const position = A.getTargetPosition(target, HOME, target === CERES ? CERES_ORBIT : null);
        assert.strictEqual(typeof position.ra, 'function');
        assert.strictEqual(position.dec, null);
        for (let jd = 2461377.5; jd < 2461407.5; jd += 0.37) {
            assert.ok(arcsecApart(position.ra(jd), exactly[target.object](jd)) < TRACK_TOLERANCE_ARCSEC, `${target.object} ${jd}`);
            assert.deepStrictEqual({ ...A.positionAt(position.ra, position.dec, jd) }, { ...position.ra(jd) });
        }
    }
    assert.strictEqual(A.getTargetPosition(CERES, HOME), null);
    assert.strictEqual(MinorPlanetOrbits.positionOf({ ...CERES, object: 'MP 99' }, HOME), null);
});

test('Daily Visibility rises, sets and peaks a planet and a minor planet where they are at those times (Issue #462 step 2)', () => {
    for (const [target, dateStr] of [[MARS, '2027-02-10'], [CERES, '2026-12-02']]) {
        const data = Daily.assembleSkyglowData(target, dateStr, 'Home', 20, false);
        assert.strictEqual(typeof data.ra, 'function');
        assert.ok(data.riseJD !== null && data.setJD !== null, `${target.object} rises and sets`);
        // At 20° to the scan's minute, the track's altitude the full position's
        for (const jd of [data.riseJD, data.setJD]) {
            const { ra, dec } = exactly[target.object](jd);
            const altitude = A.getAltitude(jd, ra, dec, HOME.latitude, HOME.longitude);
            assert.ok(Math.abs(altitude - 20) < MINUTE_OF_ALTITUDE_DEG, `${target.object} at 20° at ${jd}: ${altitude}`);
            assert.ok(Math.abs(A.getAltitude(jd, data.ra, data.dec, HOME.latitude, HOME.longitude) - altitude) < ALTITUDE_TOLERANCE_DEG);
        }
        const peak = A.getPeakAltitude(data.duskJD, data.dawnJD, data.ra, data.dec, HOME.latitude, HOME.longitude);
        const { ra, dec } = exactly[target.object](peak.jd);
        assert.ok(Math.abs(A.getAltitude(peak.jd, ra, dec, HOME.latitude, HOME.longitude) - peak.altitude) < ALTITUDE_TOLERANCE_DEG);
    }
    // No orbit: says so instead
    const none = Daily.assembleSkyglowData({ ...CERES, object: 'MP 99' }, '2026-12-02', 'Home', 20, false);
    assert.strictEqual(none.noPosition, true);
});

test('Yearly Observability\'s nightly peak follows a planet and a minor planet; a fixed target\'s is as before (Issue #462 step 2)', () => {
    const inputs = position => ({ ...HOME, ra: position.ra, dec: position.dec, targetType: 'MPLAN', minAltitude: 30 });
    for (const target of [MARS, CERES]) {
        const { data } = Yearly.calculateYearlyAltitudeData(inputs(MinorPlanetOrbits.positionOf(target, HOME)));
        // Each night's peak as the full position at every time gives it
        for (const night of [data[0], data[100], data[250]]) {
            const isDST = get(context, 'SettingsManager').isDSTOnDate(night.date, HOME);
            const duskJD = get(context, 'findAstronomicalDusk')(night.date, HOME.latitude, HOME.longitude, HOME.timezone, isDST);
            const dawnJD = get(context, 'findNextAstronomicalDawn')(night.date, HOME.latitude, HOME.longitude, HOME.timezone, isDST);
            const peak = A.getPeakAltitude(duskJD, dawnJD, exactly[target.object], null, HOME.latitude, HOME.longitude);
            assert.ok(Math.abs(night.targetAltitude - peak.altitude) < ALTITUDE_TOLERANCE_DEG, `${target.object} night ${night.dayIndex}`);
        }
        const peaks = data.map(night => night.targetAltitude);
        assert.ok(new Set(peaks.map(p => p.toFixed(1))).size > 10, `${target.object}'s peak changes over the year`);
    }
    const fixed = Yearly.calculateYearlyAltitudeData(inputs(MinorPlanetOrbits.positionOf(M42, HOME))).data;
    const raw = Yearly.calculateYearlyAltitudeData({ ...HOME, ra: 5.588, dec: -5.39, targetType: 'MPLAN', minAltitude: 30 }).data;
    assert.deepStrictEqual(fixed.map(n => n.targetAltitude), raw.map(n => n.targetAltitude));
});

test('The Viewfinder places a planet and a minor planet where they are now, with the night\'s track times, dusk, hourly and dawn (Issue #462 step 2, #465)', () => {
    const nowJD = A.dateToJD(new (get(context, 'Date'))());
    for (const target of [MARS, CERES]) {
        const placed = FOVView.placeTarget(target);
        assert.strictEqual(placed.moving, true);
        assert.strictEqual(FOVView.sky.jd, nowJD, 'at the time now, in darkness');
        assert.ok(arcsecApart(placed, exactly[target.object](nowJD)) < TRACK_TOLERANCE_ARCSEC);
        const marks = FOVView.sky.marks;
        assert.ok(marks.length >= 10, `${marks.length} track times`);
        assert.ok(marks[0].jd < nowJD && nowJD < marks.at(-1).jd, 'dusk to dawn');
        assert.match(marks[1].label, /^\d\d:00$/);
        assert.ok(FOVView.sky.motionArcmin > 0, 'the night\'s motion');
    }
    // A fixed target is itself; the time is still there for the planets in its frame
    assert.strictEqual(FOVView.placeTarget(M42), M42);
    assert.strictEqual(FOVView.sky.jd, nowJD);
    assert.strictEqual(FOVView.sky.motionArcmin, undefined);
    assert.strictEqual(FOVView.placeTarget({ ...CERES, object: 'MP 99' }), null);
});

test('The Sequence Planner plans a planet and a minor planet where they are at each time, and leaves out one with no orbit (Issue #462 step 2)', () => {
    const session = {
        date: '2026-12-02', location: HOME, minAltitude: 20, startTimeMode: 'dusk', customStartTime: '',
        autofocusEnabled: false, autofocusInterval: 60, autofocusDuration: 2, calibrationDuration: 5,
        meridianFlipPause: 4, meridianFlipDuration: 2, meridianFlipOffset: 0, interExposureTime: 2,
    };
    const planning = (target, body) => ({ targetId: target.object, name: target.object, ra: target.ra, dec: target.dec,
        body, common: '', exposureTime: 300, allocatedPercent: 25 });
    SeqPlanView.currentTargets = [planning(MARS, MARS), planning(CERES, CERES), planning(M42, null),
        planning({ ...CERES, object: 'MP 99' }, { ...CERES, object: 'MP 99' })];
    toasts.length = 0;
    const placed = SeqPlanView._placeTargets(session);
    assert.strictEqual(toasts.length, 1);
    assert.match(toasts[0][0], /^Left out of the plan, no position: MP 99 \((Fetching the orbit…|No orbit: .+)\)$/);
    assert.deepStrictEqual([...placed.map(t => typeof t.ra)], ['function', 'function', 'number']);
    assert.deepStrictEqual({ ra: placed[2].ra, dec: placed[2].dec }, { ra: M42.ra, dec: M42.dec });

    const plan = SeqPlan.buildPlan(placed, session);
    for (const result of plan.results.filter(t => t.body)) {
        const exact = exactly[result.name];
        // Up for the whole of its turn, by the full position
        for (let jd = result.imagingStartJD; jd <= result.imagingEndJD; jd += 5 / 1440) {
            const { ra, dec } = exact(jd);
            assert.ok(A.getAltitude(jd, ra, dec, HOME.latitude, HOME.longitude) > session.minAltitude - MINUTE_OF_ALTITUDE_DEG,
                `${result.name} up at ${jd}`);
        }
        const transitJD = A.findTargetTransit(session.sessionStartJD, session.sessionEndJD, exact, HOME.longitude);
        assert.ok(transitJD === null ? result.transitJD === null : Math.abs(result.transitJD - transitJD) < 1 / 1440,
            `${result.name} transits when the full position does`);
    }
    assert.deepStrictEqual([...plan.results.map(t => t.name)].sort(), ['M 42', 'MP 1', 'Mars']);
});

test('Reset & Optimize keeps a minor planet whose orbit is still being fetched, listed as not in the plan, and it\'s planned when the orbit arrives (Issue #518)', async () => {
    const M81 = { object: 'M 81', type: 'GALXY', ra: 9.926, dec: 69.07 };
    const orbitKey = get(context, 'APP_CONFIG.MINOR_PLANET_ORBIT_KEY_PREFIX') + '1';
    const savedOrbit = storage.get(orbitKey);
    const elements = new Map();
    const element = id => elements.get(id) ?? elements.set(id, { innerHTML: '', textContent: '', classList: { add: () => {}, remove: () => {} },
        addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] }).get(id);
    const originals = ['buildSessionConfig', 'debouncedGenerate', 'renderTargetAllocation', 'validateInputs', 'saveSettings', '_pinnedKey']
        .map(name => [name, SeqPlanView[name]]);
    const request = MinorPlanetOrbits._request;
    let arrive;
    try {
        storage.delete(orbitKey);
        MinorPlanetOrbits._failedAt.clear();
        MinorPlanetOrbits._request = () => new Promise(resolve => { arrive = () => resolve(require('./fixtures/mpc/get-orb-ceres.json')); });
        context.document = { getElementById: element };
        context.requestAnimationFrame = fn => fn();
        context.SeqPlanTimeline = { render: () => {}, clear: () => {} };
        context.SeqPlanAsteroids = { planChanged: () => {} };
        const planning = (target, body) => ({ targetId: target.object, name: target.object, ra: target.ra, dec: target.dec,
            body, common: '', exposureTime: 300, allocatedPercent: 33 });
        let regenerated = 0;
        Object.assign(SeqPlanView, {
            currentTargets: [planning(M42, null), planning(M81, null), planning(CERES, CERES)],
            buildSessionConfig: () => ({
                date: '2026-12-02', location: HOME, locationName: 'Home', minAltitude: 20, startTimeMode: 'dusk', customStartTime: '',
                autofocusEnabled: false, autofocusInterval: 60, autofocusDuration: 2, calibrationDuration: 5,
                meridianFlipPause: 4, meridianFlipDuration: 2, meridianFlipOffset: 0, interExposureTime: 2,
            }),
            debouncedGenerate: () => { regenerated++; },
            renderTargetAllocation: () => {}, validateInputs: () => true, saveSettings: async () => {}, _pinnedKey: () => '',
        });
        context.App.currentView = SeqPlanView;
        const planned = () => [...SeqPlanView.calculatedResults.map(t => t.name)].sort();
        const results = () => element('seq-plan-results').innerHTML.replace(/\s+/g, ' ');

        await SeqPlanView.generatePlan();
        assert.deepStrictEqual(planned(), ['M 42', 'M 81']);
        assert.match(results(), /⚠ MP 1<\/span> • Not in the plan • Fetching the orbit…/);
        await SeqPlanView.resetAndOptimize();
        assert.deepStrictEqual([...SeqPlanView.currentTargets.map(t => t.name)].sort(), ['M 42', 'M 81', 'MP 1']);
        assert.match(results(), /Not in the plan/);

        arrive();
        for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve));
        assert.ok(regenerated > 0, 'the plan is made again');
        await SeqPlanView.generatePlan();
        assert.deepStrictEqual(planned(), ['M 42', 'M 81', 'MP 1']);
        assert.doesNotMatch(results(), /Not in the plan/);

        // Nothing else pinned: said under "No plan"
        storage.delete(orbitKey);
        MinorPlanetOrbits._request = async () => { throw new Error('no answer'); };
        SeqPlanView.currentTargets = [planning(CERES, CERES)];
        await SeqPlanView.generatePlan();
        assert.match(element('seq-plan-target-list').innerHTML, /No plan<\/p>[^]*⚠ MP 1[^]*Not in the plan/);
        for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve));
    } finally {
        storage.set(orbitKey, savedOrbit);
        MinorPlanetOrbits._request = request;
        MinorPlanetOrbits._failedAt.clear();
        MinorPlanetOrbits._notes.clear();
        Object.assign(SeqPlanView, Object.fromEntries(originals));
        context.App.currentView = null;
        delete context.document;
    }
});

test('Object Detail gives a planet\'s and a minor planet\'s peak tonight where they are; none without an orbit (Issue #462 step 2)', () => {
    const night = new (get(context, 'Date'))(2026, 11, 2, 12, 0, 0);
    const { duskJD, dawnJD } = A.findDarkestWindow(night, HOME.latitude, HOME.longitude, HOME.timezone, false);
    for (const target of [MARS, CERES]) {
        const html = UIManager.tonightObservabilityHTML(target, HOME);
        const peak = A.getPeakAltitude(duskJD, dawnJD, exactly[target.object], null, HOME.latitude, HOME.longitude);
        assert.match(html, new RegExp(`Tonight's Peak:[^]*${Math.round(peak.altitude)}° at \\d\\d:\\d\\d`), target.object);
        assert.match(html, /Above \d+°:[^]*\d+\.\dh in darkness/);
        // At the peak too: the size only where the diameter is known (Issue #548)
        const { distance } = exactly[target.object](peak.jd);
        const size = `${(6792.4 / (distance * 149597870.7) * 206264.8).toFixed(1)}″`;
        assert.strictEqual(html.includes('Angular Size:'), target === MARS);
        if (target === MARS) assert.ok(html.includes(size), size);
        const speed = arcsecApart(exactly[target.object](peak.jd + 1 / 48), exactly[target.object](peak.jd - 1 / 48));
        const shown = Number(html.match(/Speed:[^]*?([\d.]+)″ an hour/)[1]);
        assert.ok(Math.abs(shown - speed) < 0.6, `${target.object}: ${shown}, ${speed}`);
    }
    assert.match(UIManager.tonightObservabilityHTML({ ...CERES, object: 'MP 99' }, HOME), /Fetching the orbit…|No orbit/);
});

test('The Imaging Log\'s Angle from Moon follows a planet and a minor planet; a fixed target\'s is as before (Issue #462 step 2)', async () => {
    const fields = {};
    context.document = { getElementById: id => (fields[id] ??= { value: '', textContent: '' }) };
    context.DateInput = { value: () => '2026-12-02' };
    ImagingLogView._getSessionDropdownValue = () => 'Home';
    context.document.getElementById('session-project-id').value = '1';
    // The session's night, as calculateMoonData takes it
    const noon = new (get(context, 'Date'))(2026, 11, 2, 12, 0, 0);
    const duskJD = get(context, 'findAstronomicalDusk')(noon, HOME.latitude, HOME.longitude, HOME.timezone, false);
    const dawnJD = get(context, 'findNextAstronomicalDawn')(noon, HOME.latitude, HOME.longitude, HOME.timezone, false);
    const minAltitude = get(context, 'SettingsManager').getGlobalMinAltitude();
    const angle = (ra, dec) => Math.round(A.getMinMoonSeparation(duskJD, dawnJD, ra, dec, HOME.latitude, HOME.longitude, minAltitude)
        ?? A.getMinMoonSeparation(duskJD, dawnJD, ra, dec, HOME.latitude, HOME.longitude, -90));
    for (const [target, expected] of [[MARS, angle(exactly.Mars, null)], [CERES, angle(exactly['MP 1'], null)], [M42, angle(M42.ra, M42.dec)]]) {
        context.ImagingLogManager = { getProject: async () => ({ targetDesignations: [target.object] }) };
        context.DataManager.getTarget = () => target;
        const field = context.document.getElementById('session-angle-from-moon');
        field.value = '';
        await ImagingLogView.calculateMoonData();
        assert.strictEqual(field.value, expected, target.object);
    }
});
