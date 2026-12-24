/**
 * planners.test.js
 * The Sequence Planner, Target Optimizer, Best Months, and Yearly
 * Observability, run on fixed nights. Each scenario checks rules the plan
 * must keep (allocations sum to 100%, events in order, the optimizer never
 * does worse than an equal split), then compares the whole output with a
 * snapshot, so any change to a plan shows up for review.
 *
 * DST is off throughout, so every snapshot is in standard time.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');
const { snapshots } = require('./lib/snapshot');

const matchSnapshot = snapshots(__filename);

// Best Months and Yearly Observability work from "today"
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
    'js/seqplan-calculations.js',
    'js/seqplan-optimizer.js',
    'js/optimizer-calculations.js',
], [], { now: '2026-01-01T12:00:00Z' });
const { SeqPlan, SeqPlanOptimizer, Optimizer, BestMonths, Yearly, SettingsManager, NOTIONAL_HORIZON, isVisibleAt, APP_CONFIG } = get(context, `({
    SeqPlan: SeqPlanCalculations, SeqPlanOptimizer, Optimizer: OptimizerCalculations,
    BestMonths, Yearly: YearlyObservabilityCalculations, SettingsManager,
    NOTIONAL_HORIZON: APP_CONFIG.NOTIONAL_HORIZON, isVisibleAt, APP_CONFIG
})`);

const TARGETS = {
    M31: { ra: 0.712, dec: 41.27, type: 'GALXY' },
    M33: { ra: 1.564, dec: 30.66, type: 'GALXY' },
    M42: { ra: 5.588, dec: -5.39, type: 'BRTNB' },
    M45: { ra: 3.79, dec: 24.12, type: 'OPNCL' },
    NGC7000: { ra: 20.98, dec: 44.33, type: 'BRTNB' },
    IC1396: { ra: 21.65, dec: 57.5, type: 'CL+NB' },
    M27: { ra: 19.993, dec: 22.72, type: 'PLNNB' },
    NGC2070: { ra: 5.643, dec: -69.1, type: 'BRTNB' },
    NGC3372: { ra: 10.75, dec: -59.87, type: 'BRTNB' },
    NGC104: { ra: 0.402, dec: -72.08, type: 'GLOCL' },
    NGC253: { ra: 0.793, dec: -25.29, type: 'GALXY' },
};

/** Messier objects for a marathon-sized plan, kept apart from TARGETS so the
 * Target Optimizer's candidates don't change. */
const MARATHON = {
    M74: { ra: 1.61, dec: 15.78 }, M77: { ra: 2.71, dec: -0.01 }, M33: { ra: 1.56, dec: 30.66 },
    M31: { ra: 0.71, dec: 41.27 }, M52: { ra: 23.41, dec: 61.59 }, M103: { ra: 1.56, dec: 60.66 },
    M76: { ra: 1.70, dec: 51.58 }, M34: { ra: 2.70, dec: 42.78 }, M45: { ra: 3.79, dec: 24.12 },
    M79: { ra: 5.41, dec: -24.52 }, M42: { ra: 5.59, dec: -5.39 }, M78: { ra: 5.78, dec: 0.05 },
    M1: { ra: 5.58, dec: 22.01 }, M35: { ra: 6.15, dec: 24.33 }, M37: { ra: 5.87, dec: 32.55 },
    M41: { ra: 6.78, dec: -20.76 }, M93: { ra: 7.74, dec: -23.85 }, M47: { ra: 7.61, dec: -14.48 },
    M46: { ra: 7.70, dec: -14.82 }, M50: { ra: 7.05, dec: -8.34 }, M48: { ra: 8.23, dec: -5.75 },
    M44: { ra: 8.67, dec: 19.62 }, M67: { ra: 8.86, dec: 11.81 }, M95: { ra: 10.73, dec: 11.70 },
    M65: { ra: 11.32, dec: 13.09 },
};

/** A horizon with trees to the east and a house to the north-west. */
const BLOCKED_HORIZON = [
    { azimuth: 0, elevation: 10 }, { azimuth: 60, elevation: 30 }, { azimuth: 120, elevation: 25 },
    { azimuth: 180, elevation: 5 }, { azimuth: 270, elevation: 8 }, { azimuth: 315, elevation: 40 },
];

// Standard time all year, as the snapshots were recorded: without its zone
// name a location gets no DST (DST Mode "Never" did this before Issue #368)
const location = (site, horizon = NOTIONAL_HORIZON) => ({ ...SITES[site], timeZone: undefined, horizon });

/** Pinned targets as SeqPlanView.loadPinnedTargets builds them. */
function planTargets(names, exposureTime = 300, catalog = TARGETS) {
    return names.map(name => ({
        targetId: name, name, ra: catalog[name].ra, dec: catalog[name].dec, common: '',
        exposureTime, allocatedPercent: 100 / names.length,
    }));
}

/** SeqPlanView.buildSessionConfig with the form's default values. */
function sessionConfig(date, loc, overrides = {}) {
    const framesPerDither = SettingsManager.getFramesPerDither();
    return {
        date, location: loc, minAltitude: 35, startTimeMode: 'dusk', customStartTime: '',
        autofocusEnabled: false, autofocusInterval: 60, autofocusDuration: 2, calibrationDuration: 5,
        meridianFlipPause: 4, meridianFlipDuration: 2, meridianFlipOffset: 0,
        interExposureTime: framesPerDither === 0
            ? SettingsManager.getLearnedSubGapS()
            : SettingsManager.getLearnedSubGapS() + SettingsManager.getLearnedDitherDurationS() / framesPerDither,
        ...overrides,
    };
}

/** The plan SeqPlanView shows, and the session it was planned for. */
function generatePlan(targets, session) {
    const plan = SeqPlan.buildPlan(targets, session);
    assert.ok(plan, `no night on ${session.date}`);
    return { session, ...plan };
}

function checkPlanRules(name, targets, { session, ordered, results, skipped, events }) {
    const total = results.reduce((sum, t) => sum + t.allocatedPercent, 0);
    assert.ok(Math.abs(total - 100) < 1e-9, `${name}: allocations sum to ${total}`);
    assert.strictEqual([...results, ...skipped].map(t => t.targetId).sort().join(), targets.map(t => t.targetId).sort().join(), `${name}: same targets`);

    assert.ok(session.duskJD <= session.sessionStartJD && session.sessionStartJD < session.sessionEndJD
        && session.sessionEndJD <= session.dawnJD, `${name}: session window inside the night`);
    let previousEnd = session.sessionStartJD;
    for (const t of results) {
        assert.ok(Math.abs(t.imagingStartJD - previousEnd) < 1e-9, `${name}: ${t.targetId} starts where the last ended`);
        assert.ok(t.exposureCount >= 0 && Number.isInteger(t.exposureCount), `${name}: ${t.targetId} exposure count`);
        if (t.meridianFlipJD) {
            assert.ok(t.meridianFlipJD >= t.imagingStartJD && t.meridianFlipJD <= t.imagingEndJD, `${name}: ${t.targetId} flip`);
        }
        previousEnd = t.imagingEndJD;
    }
    assert.ok(Math.abs(previousEnd - session.sessionEndJD) < 1e-9, `${name}: last target ends the session`);

    checkTimeline(name, results, session, events);
    checkVisible(name, targets, session, results, events);
    // The timeline's altitude curve draws from the plan's coordinates (Issue #430)
    for (const e of events.filter(e => e.type === 'imaging')) {
        const t = targets.find(t => t.targetId === e.targetId);
        assert.deepStrictEqual([e.ra, e.dec], [t.ra, t.dec], `${name}: ${e.targetId} imaging event coordinates`);
    }

    // The optimizer must do at least as well as the set-time order with an equal split
    const baseSession = SeqPlanOptimizer.withSessionWindow(ordered, session);
    const baseScore = SeqPlanOptimizer.scoreAllocations(ordered, ordered.map(t => t.allocatedPercent), baseSession);
    const planScore = SeqPlanOptimizer.scoreAllocations(results, results.map(t => t.allocatedPercent), session);
    assert.ok(SeqPlanOptimizer.comparePlans(planScore, baseScore) >= 0, `${name}: plan scores worse than an equal split`);
}

/**
 * Every event inside its target's turn, the night's last sub excepted; no
 * event backwards and none overlapping another; each target's sub count and
 * imaging minutes those of its imaging blocks (Issues #386, #431)
 */
function checkTimeline(name, results, session, events) {
    const slack = 1e-9;
    for (let i = 0; i < events.length; i++) {
        const e = events[i];
        const label = `${name}: ${e.type} ${i} of ${e.targetId}`;
        assert.ok(e.endJD > e.startJD, `${label} runs backwards or is empty`);
        if (i > 0) assert.ok(e.startJD >= events[i - 1].endJD - slack, `${label} overlaps the one before`);
        const turn = results.find(t => t.targetId === e.targetId);
        const lastSub = i === events.length - 1 && turn === results[results.length - 1] && e.type === 'imaging';
        assert.ok(e.startJD >= turn.imagingStartJD - slack && (lastSub || e.endJD <= turn.imagingEndJD + slack),
            `${label} outside its turn by ${Math.max(turn.imagingStartJD - e.startJD, e.endJD - turn.imagingEndJD) * 1440} min`);
    }
    for (const t of results) {
        const blocks = events.filter(e => e.targetId === t.targetId && e.type === 'imaging');
        const subJD = (t.exposureTime + session.interExposureTime) / 86400;
        const subs = blocks.reduce((sum, e) => sum + Math.floor((e.endJD - e.startJD) / subJD + 1e-6), 0);
        const minutes = blocks.reduce((sum, e) => sum + (e.endJD - e.startJD) * 1440, 0);
        assert.strictEqual(t.exposureCount, subs, `${name}: ${t.targetId} count against its blocks`);
        assert.ok(Math.abs(t.imagingMinutes - minutes) < 1e-6, `${name}: ${t.targetId} imaging ${t.imagingMinutes} vs blocks ${minutes} min`);
        if (t.exposureCount === 0) assert.strictEqual(blocks.length, 0, `${name}: ${t.targetId} holds nothing without a sub`);
    }
}

/**
 * No sub while its target can't be seen, and every such minute of a turn
 * warned about (audit finding S2). Checked with isVisibleAt each minute, not
 * the planner's own stretches; they're good to one search step.
 */
function checkVisible(name, targets, session, results, events) {
    const { latitude, longitude, horizon } = session.location;
    const step = APP_CONFIG.TARGET_SEARCH_STEP_SIZE;
    for (const turn of results) {
        const { ra, dec } = targets.find(t => t.targetId === turn.targetId);
        const visible = jd => isVisibleAt(jd, ra, dec, latitude, longitude, session.minAltitude, horizon);
        const within = (spans, jd, slack) => spans.some(s => jd > s.startJD - slack && jd < s.endJD + slack);
        const warned = [...turn.altitudeViolations, ...turn.horizonViolations];
        const blocks = events.filter(e => e.targetId === turn.targetId && e.type === 'imaging');
        for (let jd = turn.imagingStartJD; jd <= turn.imagingEndJD - step; jd += step) {
            const at = `${name}: ${turn.targetId} ${((jd - session.duskJD) * 24).toFixed(2)} h after dusk`;
            if (visible(jd)) {
                assert.ok(!within(warned, jd, -step), `${at} is visible but warned about`);
            } else {
                assert.ok(!within(blocks, jd, -step), `${at} is imaged but not visible`);
                assert.ok(within(warned, jd, step), `${at} is hidden without a warning`);
            }
        }
    }
}

/** A made-up session's stretches (findStretches): each target visible in the given [startJD, endJD]s */
function visibleDuring(ids, ...spans) {
    const visible = spans.map(([startJD, endJD]) => ({ startJD, endJD }));
    return new Map(ids.map(id => [id, { visible, aboveMinAlt: visible }]));
}

/** The parts of a plan worth comparing: dates and target records trimmed away. */
function planSummary({ session, results, events }) {
    return {
        dusk: session.duskJD, dawn: session.dawnJD, start: session.sessionStartJD, end: session.sessionEndJD,
        targets: results.map(t => ({
            id: t.targetId, percent: t.allocatedPercent, subs: t.exposureCount, overhead: t.targetOverhead,
            start: t.imagingStartJD, end: t.imagingEndJD, flip: t.meridianFlipJD, transit: t.transitJD,
            altitudeViolations: t.altitudeViolations, horizonViolations: t.horizonViolations,
        })),
        events: events.map(e => [e.type, e.targetId, e.startJD, e.endJD]),
    };
}

const PLANS = {
    'home, two galaxies': ['2026-10-15', location('home'), ['M31', 'M33']],
    'home, autumn trio': ['2026-10-15', location('home'), ['NGC7000', 'M31', 'M45']],
    'home, four targets, over the reorder limit': ['2026-11-10', location('home'), ['M27', 'NGC7000', 'M31', 'M42']],
    'home, blocked horizon': ['2026-10-15', location('home', BLOCKED_HORIZON), ['IC1396', 'M31', 'M45']],
    'home, custom start after midnight': ['2026-12-01', location('home'), ['M45', 'M42'],
        { startTimeMode: 'custom', customStartTime: '01:30' }],
    'home, autofocus and flip offset': ['2026-10-15', location('home'), ['NGC7000', 'M31'],
        { autofocusEnabled: true, meridianFlipOffset: 10 }],
    'cerro tololo, southern trio': ['2026-03-01', location('cerroTololo'), ['NGC104', 'NGC2070', 'NGC3372']],
    'tromso, winter': ['2026-12-21', location('tromso'), ['IC1396', 'M31', 'M45']],
    'seattle, short summer night': ['2026-06-21', location('seattle'), ['NGC7000', 'IC1396']],
};

for (const [name, [date, loc, names, overrides]] of Object.entries(PLANS)) {
    test(`Sequence Planner: ${name}`, () => {
        const targets = planTargets(names);
        const plan = generatePlan(targets, sessionConfig(date, loc, overrides));
        checkPlanRules(name, targets, plan);
        matchSnapshot(`seqplan ${name}`, planSummary(plan));
    });
}

test('Sequence Planner: the session waits for the first target to clear the horizon profile, not only Min Alt (Issue #388)', () => {
    // A 40° tree line from azimuth 45° to 135°: M 31 is above Min Alt but behind it at dusk
    const trees = [
        { azimuth: 0, elevation: 0 }, { azimuth: 44, elevation: 0 }, { azimuth: 45, elevation: 40 },
        { azimuth: 135, elevation: 40 }, { azimuth: 136, elevation: 0 }, { azimuth: 359, elevation: 0 },
    ];
    const loc = location('home', trees);
    const targets = planTargets(['M31', 'M33']);
    const { session, results } = generatePlan(targets, sessionConfig('2026-08-19', loc, { minAltitude: 20 }));
    const first = TARGETS[results[0].targetId];
    const visible = jd => isVisibleAt(jd, first.ra, first.dec, loc.latitude, loc.longitude, 20, loc.horizon);
    assert.ok(session.sessionStartJD > session.duskJD, 'start delayed past dusk');
    assert.ok(visible(session.sessionStartJD), 'first target clear at the start');
    assert.ok(!visible(session.sessionStartJD - 2 * APP_CONFIG.TARGET_SEARCH_STEP_SIZE), 'and not before');
});

test('Session Detail: each target\'s events run from its Start to its End, the last target\'s final sub excepted (Issue #389)', () => {
    for (const [date, site, names] of [['2026-10-15', 'home', ['NGC7000', 'M31', 'M45']], ['2026-10-15', 'home', ['NGC7000', 'M31']]]) {
        const { session, results } = generatePlan(planTargets(names), sessionConfig(date, location(site)));
        results.forEach((t, i) => {
            const events = SeqPlan.targetEvents(results, session, t.targetId);
            assert.ok(events.length > 0, `${t.targetId} has events`);
            assert.ok(Math.abs(events[0].startJD - t.imagingStartJD) < 1e-9, `${t.targetId} starts at its Start`);
            const end = Math.max(...events.map(e => e.endJD));
            if (i < results.length - 1) {
                assert.ok(Math.abs(end - t.imagingEndJD) < 1e-9, `${t.targetId} ends at its End, not ${(end - t.imagingEndJD) * 1440} min later`);
            } else {
                assert.ok(end >= t.imagingEndJD - 1e-9, `${t.targetId} final sub runs to or past the End`);
            }
        });
    }
});

// More than SEQ_PLAN_MAX_REORDER_TARGETS targets: targets that are too low
// are skipped, and no slot pays for a meridian flip it could avoid
const MARATHON_PLAN = ['2026-03-20', location('home'), Object.keys(MARATHON), { minAltitude: 20 }];

test('Sequence Planner: home, Messier marathon', () => {
    const [date, loc, names, overrides] = MARATHON_PLAN;
    const targets = planTargets(names, 60, MARATHON);
    const plan = generatePlan(targets, sessionConfig(date, loc, overrides));
    checkPlanRules('marathon', targets, plan);
    assert.ok(plan.skipped.length > 0 && plan.results.length > plan.skipped.length, 'marathon: some targets skipped, most planned');
    for (const t of plan.results) {
        assert.ok(t.exposureCount > 0, `marathon: ${t.targetId} gets subs`);
        assert.strictEqual(t.meridianFlipJD, null, `marathon: ${t.targetId} avoids its flip`);
    }
    matchSnapshot('seqplan home, Messier marathon', planSummary(plan));
});

test('Sequence Planner: the order targets were pinned in does not change the plan', () => {
    const cases = [
        [PLANS['home, autumn trio'], TARGETS, 300],
        [PLANS['seattle, short summer night'], TARGETS, 300],
        [MARATHON_PLAN, MARATHON, 60],
    ];
    for (const [[date, loc, names, overrides], catalog, exposureTime] of cases) {
        const forward = generatePlan(planTargets(names, exposureTime, catalog), sessionConfig(date, loc, overrides));
        const reversed = generatePlan(planTargets([...names].reverse(), exposureTime, catalog), sessionConfig(date, loc, overrides));
        assert.deepStrictEqual(planSummary(reversed), planSummary(forward), `${names.join(', ')}`);
    }
});

// ── Target Optimizer ──────────────────────────────────────────────────────────

const candidates = Object.entries(TARGETS).map(([name, t]) => ({ id: name, name, common: '', type: t.type, ra: t.ra, dec: t.dec }));

for (const [name, date, site] of [['home', '2026-10-15', 'home'], ['cerro tololo', '2026-03-01', 'cerroTololo']]) {
    test(`Target Optimizer: ${name}`, () => {
        const loc = location(site);
        const timing = SeqPlan.calculateSessionTiming(date, loc);
        const session = { date, location: loc, minAltitude: 35, duskJD: timing.duskJD, sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD };
        const { scored, eliminationCounts } = Optimizer.scoreCandidates(candidates, session);
        const combos = Optimizer.generateCombinations(scored);

        for (const c of scored) {
            assert.ok(c.windowStartJD >= session.sessionStartJD && c.windowEndJD <= session.sessionEndJD, `${c.id} window`);
            assert.ok(c.windowHours >= 1, `${c.id} window under an hour`);
            for (const score of Object.values(c.scores)) assert.ok(score >= 0 && score <= 100, `${c.id} score ${score}`);
        }
        for (const group of Object.values(combos)) {
            for (const combo of group) {
                const usable = Optimizer._computeUsableHours(combo.targets).reduce((sum, h) => sum + h, 0);
                const union = combo.targets.length === 1 ? combo.targets[0].windowHours : usable;
                assert.ok(usable <= union + 1e-9, 'usable hours never exceed the windows');
            }
        }

        matchSnapshot(`optimizer ${name}`, {
            scored: scored.map(c => ({ id: c.id, window: [c.windowStartJD, c.windowEndJD], peak: c.peakAltitude,
                transit: c.transitJD, moonSeparation: c.moonSeparation, also: c.otherStretches, scores: c.scores })),
            eliminated: eliminationCounts,
            combos: Object.fromEntries(Object.entries(combos).map(([size, group]) =>
                [size, group.map(c => [c.targets.map(t => t.id), c.comboScore])])),
        });
    });
}

test('Target Optimizer: with every card removed, Best Combinations has empty groups to draw (Issue #428)', () => {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(Optimizer.generateCombinations([]))), { singles: [], pairs: [], triplets: [] });
});

test('Target Optimizer: under a full Moon a near target scores next to nothing on Moon, a far one more; a faint crescent costs little (Issues #381, #528)', () => {
    const moonScores = (date, targets) => {
        const loc = location('home');
        const timing = SeqPlan.calculateSessionTiming(date, loc);
        const session = { date, location: loc, minAltitude: 30, duskJD: timing.duskJD, sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD };
        const list = Object.entries(targets).map(([id, t]) => ({ id, name: id, common: '', type: 'GALXY', ...t }));
        return Object.fromEntries(Optimizer.scoreCandidates(list, session).scored.map(c => [c.id, c.scores.moon]));
    };
    // 23 Dec 2026, full Moon: M 63 about 80° away, M 35 about 3°
    const full = moonScores('2026-12-23', { M63: { ra: 13.264, dec: 42.03 }, M35: { ra: 6.15, dec: 24.33 } });
    assert.ok(full.M63 >= 30 && full.M63 <= 60, `M 63 ${full.M63}`);
    assert.ok(full.M35 <= 15, `M 35 ${full.M35}`);
    // 20 Feb 2026, a 16% crescent 22° from M 33
    const crescent = moonScores('2026-02-20', { M33: { ra: 1.564, dec: 30.66 } });
    assert.ok(crescent.M33 >= 85, `M 33 ${crescent.M33}`);
});

test('Target Optimizer scores the longest stretch of a split window and lists the rest (Issue #380)', () => {
    const score = (site, horizon, minAltitude, target) => {
        const loc = location(site, horizon);
        const timing = SeqPlan.calculateSessionTiming('2026-12-20', loc);
        const session = { date: '2026-12-20', location: loc, minAltitude, duskJD: timing.duskJD,
            sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD };
        const { scored: [scored] } = Optimizer.scoreCandidates([{ id: 'x', name: 'x', common: '', type: 'GALXY', ...target }], session);
        return { scored, session };
    };
    // NGC 7023 from London: up from dusk to about 02:13, back 03:51 to dawn
    const iris = score('london', NOTIONAL_HORIZON, 30, { ra: 21.03, dec: 68.16 });
    assert.strictEqual(iris.scored.windowStartJD, iris.session.sessionStartJD);
    assert.ok(iris.scored.windowHours > 8, `window ${iris.scored.windowHours} h`);
    assert.strictEqual(iris.scored.otherStretches.length, 1);
    assert.ok(iris.scored.otherStretches[0].startJD > iris.scored.windowEndJD);
    // NGC 7261 from Helsinki: hours up, then a dip, then minutes before dawn; not "Window too short"
    const ngc7261 = score('helsinki', NOTIONAL_HORIZON, 30, { ra: 22.34, dec: 58.08 });
    assert.ok(ngc7261.scored, 'eliminated');
    assert.ok(ngc7261.scored.windowHours > 8, `window ${ngc7261.scored.windowHours} h`);
    // M 41 at home behind a 45° tree due south: the hidden time isn't window
    const tree = [
        { azimuth: 0, elevation: 0 }, { azimuth: 164.9, elevation: 0 }, { azimuth: 165, elevation: 45 },
        { azimuth: 195, elevation: 45 }, { azimuth: 195.1, elevation: 0 },
    ];
    const flat = score('home', NOTIONAL_HORIZON, 15, { ra: 6.767, dec: -20.75 }).scored;
    const m41 = score('home', tree, 15, { ra: 6.767, dec: -20.75 }).scored;
    assert.strictEqual(m41.otherStretches.length, 1);
    const shown = m41.windowHours + (m41.otherStretches[0].endJD - m41.otherStretches[0].startJD) * 24;
    assert.ok(flat.windowHours - shown > 1.5, `hidden ${(flat.windowHours - shown) * 60} min`);
});

test('Best Combinations: each slice goes to the member highest then; solo, pair and triplet scores compare (Issue #383)', () => {
    const hours = h => h / 24;
    const stepJD = APP_CONFIG.OPTIMIZER_COMBO_STEP_MINUTES / 1440;
    const steps = Math.round(hours(10) / stepJD);
    // A member with a window (hours from 0) and an altitude for each grid step
    const member = (start, end, altitude, composite = 50) => ({
        windowStartJD: hours(start), windowEndJD: hours(end), windowHours: end - start, scores: { composite },
        altitudeGrid: { startJD: 0, stepJD, altitudes: Array.from({ length: steps }, (_, k) => altitude((k + 0.5) * stepJD * 24)) },
    });
    const close = (actual, expected) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-9, `${actual} vs ${expected}`));
    const score = targets => Optimizer._comboScore(targets);

    // Apart: each its own window
    close(Optimizer._computeUsableHours([member(0, 4, () => 50), member(6, 8, () => 50)]), [4, 2]);
    // Overlapping: the shared hours go to whichever is higher, hour by hour
    close(Optimizer._computeUsableHours([member(0, 4, h => 65 - 5 * h), member(2, 6, h => 35 + 5 * h)]), [3, 3]);
    // Edges off the grid count exactly
    close(Optimizer._computeUsableHours([member(0.01, 3.99, () => 50)]), [3.98]);

    // Equal composites: a pair that hands over at 5 h beats one up at the same hours
    const setting = member(0, 10, h => 70 - 4 * h);
    const rising = member(0, 10, h => 30 + 4 * h);
    const early = member(0, 5, h => 70 - 4 * h);
    const late = member(5, 10, h => 30 + 4 * h);
    const twin = member(0, 10, h => 69 - 4 * h);
    assert.ok(score([early, late]) > score([setting, twin]), 'hand-over pair beats an overlapping one');
    // Two members up at the same hours score no more than the better alone
    assert.ok(score([setting, twin]) <= score([setting]) + 1e-9);
    // A solo, a pair and a triplet that each fill the night score the same
    const third = member(0, 10, () => 20);
    assert.ok(Math.abs(score([setting]) - score([setting, rising])) < 1e-9);
    assert.ok(Math.abs(score([setting]) - score([setting, rising, third])) < 1e-9);
    assert.ok(Math.abs(score([setting]) - 50 * 10) < 1e-9);
});

test('Best Combinations: a solo scores its composite times its window, at real sites (Issue #383)', () => {
    const loc = location('home');
    const timing = SeqPlan.calculateSessionTiming('2026-10-15', loc);
    const session = { date: '2026-10-15', location: loc, minAltitude: 35, duskJD: timing.duskJD, sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD };
    const { scored } = Optimizer.scoreCandidates(candidates, session);
    for (const c of scored) assert.ok(Math.abs(Optimizer._comboScore([c]) - c.scores.composite * c.windowHours) < 1e-6, c.id);
    // Every combination's hours are its members' windows' union at most
    const { pairs, triplets } = Optimizer.generateCombinations(scored);
    for (const combo of [...pairs, ...triplets]) {
        const used = Optimizer._computeUsableHours(combo.targets).reduce((sum, h) => sum + h, 0);
        assert.ok(used <= combo.targets.reduce((sum, t) => sum + t.windowHours, 0) + 1e-9);
    }
});

test('custom start time is the first time after dusk the local clock reads it', () => {
    const jd = (...utc) => Date.UTC(...utc) / 86400000 + 2440587.5;
    const cases = [
        ['home', '2026-10-15', '22:00', jd(2026, 9, 16, 3, 0)],
        ['home', '2026-10-15', '01:30', jd(2026, 9, 16, 6, 30)],
        ['home', '2026-10-15', '17:00', null],          // before dusk, and the next 17:00 is after dawn
        ['maunaKea', '2026-06-21', '23:00', jd(2026, 5, 22, 9, 0)],
        ['maunaKea', '2026-06-21', '03:00', jd(2026, 5, 22, 13, 0)],
        ['capeTown', '2026-06-21', '02:00', jd(2026, 5, 22, 0, 0)],
    ];
    for (const [site, date, time, expected] of cases) {
        const loc = location(site);
        const { duskJD, dawnJD } = SeqPlan.calculateSessionTiming(date, loc);
        const actual = SeqPlan.resolveCustomStartJD(time, duskJD, dawnJD, loc);
        const label = `${site} ${date} ${time}`;
        if (expected === null) {
            assert.strictEqual(actual, null, label);
        } else {
            assert.ok(Math.abs(actual - expected) < 1e-6, `${label}: ${actual} vs ${expected}`);
        }
    }
});


test('Target Optimizer: scoring in chunks gives what scoring at once gives, reports progress, and stops when cancelled (Issue #405)', async () => {
    const loc = location('home');
    const date = '2026-10-15';
    const timing = SeqPlan.calculateSessionTiming(date, loc);
    const session = { date, location: loc, minAltitude: 35, duskJD: timing.duskJD, sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD };
    const chunk = get(context, 'APP_CONFIG.OPTIMIZER_SCORE_CHUNK_SIZE');
    const many = Array.from({ length: Math.ceil(2.5 * chunk / candidates.length) }, (_, k) =>
        candidates.map(c => ({ ...c, id: `${c.id}-${k}` }))).flat();
    context.setTimeout = setTimeout;
    const progress = [];
    const chunked = await Optimizer.scoreCandidatesInChunks(many, session, (checked, total) => progress.push([checked, total]), () => false);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(chunked)), JSON.parse(JSON.stringify(Optimizer.scoreCandidates(many, session))));
    assert.deepStrictEqual(progress, [[chunk, many.length], [2 * chunk, many.length]]);
    let calls = 0;
    const cancelled = await Optimizer.scoreCandidatesInChunks(many, session, () => calls++, () => true);
    assert.strictEqual(cancelled, null);
    assert.strictEqual(calls, 1);
});
// ── Best Months and Yearly Observability ──────────────────────────────────────

test('Best Months are redone for an edit to latitude, longitude or time zone, not elevation, Bortle or horizon (Issue #372)', () => {
    const home = { ...SITES.home, bortle: 4, horizon: [] };
    for (const [field, value] of [['latitude', 38.5], ['longitude', 77.966], ['timeZone', 'America/Chicago']]) {
        assert.strictEqual(BestMonths.siteChanged(home, { ...home, [field]: value }), true, field);
    }
    for (const [field, value] of [['elevation', 500], ['bortle', 6], ['horizon', [{ azimuth: 0, elevation: 20 }]]]) {
        assert.strictEqual(BestMonths.siteChanged(home, { ...home, [field]: value }), false, field);
    }
});

test('Best Months: visibility window is the longest run of visible days, wrapping at New Year', () => {
    const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const cases = [
        [range(100, 200), [4, 7]],
        // Three runs: the one spanning New Year is longest (Nov 27 to Feb 10)
        [[...range(0, 40), ...range(100, 150), ...range(330, 364)], [11, 14]],
        // Spanning New Year but shorter than the summer run
        [[...range(0, 40), ...range(100, 200), ...range(360, 364)], [4, 7]],
        [range(0, 364), [1, 12]],
        [[], [null, null]],
    ];
    // A night is visible when its samples hold the target on the meridian
    // (4 hours of LST = RA: 25 samples 10 minutes apart), and not visible
    // when it has no darkness at all
    const target = TARGETS.M31;
    const meridian = { cosLST: Array(25).fill(Math.cos(target.ra * Math.PI / 12)), sinLST: Array(25).fill(Math.sin(target.ra * Math.PI / 12)), stepHours: 10 / 60 };
    const dark = { cosLST: [], sinLST: [], stepHours: 0 };
    const loc = location('home');
    for (const [visibleDays, [start, end]] of cases) {
        const visible = new Set(visibleDays);
        const cache = new Map(range(0, 364).map(day => [day, { samples: visible.has(day) ? meridian : dark }]));
        const window = BestMonths.calculateVisibilityWindow(target, loc, 30, 3, cache);
        assert.deepStrictEqual([window.visibilityStart, window.visibilityEnd], [start, end], `${visibleDays.length} days`);
    }
});

test('Best Months: best month, peak altitude, and visibility window', () => {
    const results = {};
    for (const site of ['home', 'capeTown', 'helsinki', 'maunaKea']) {
        const loc = location(site);
        const cache = BestMonths.buildTwilightCache(loc);
        for (const [name, target] of Object.entries(TARGETS)) {
            const best = BestMonths.calculateBestMonth(target, loc, cache);
            const window = BestMonths.calculateVisibilityWindow(target, loc, 30, 3, cache);
            if (best.bestMonth !== null) assert.ok(best.bestMonth >= 1 && best.bestMonth <= 12, `${site} ${name}`);
            if (window.visibilityStart !== null) {
                assert.ok(window.visibilityStart >= 1 && window.visibilityStart <= 12, `${site} ${name} start`);
                assert.ok(window.visibilityEnd >= window.visibilityStart && window.visibilityEnd <= 24, `${site} ${name} end`);
            }
            results[`${site} ${name}`] = { ...best, ...window };
        }
    }
    matchSnapshot('best months', results);
});

test('Year\'s Best: each month\'s best night, with the Best Month the best of them (Issue #482)', () => {
    for (const site of Object.keys(SITES)) {
        const loc = location(site);
        const cache = BestMonths.buildTwilightCache(loc);
        for (const [name, target] of Object.entries(TARGETS)) {
            const year = BestMonths.scoreYear(target, loc, cache);
            assert.strictEqual(year.bestMonth, BestMonths.calculateBestMonth(target, loc, cache).bestMonth, `${site} ${name}`);
            if (year.bestMonth === null) {
                assert.strictEqual(year.monthScores, null, `${site} ${name}`);
                assert.strictEqual(year.bestDay, null, `${site} ${name}`);
                continue;
            }
            assert.ok(year.bestDay >= 1 && year.bestDay <= 31, `${site} ${name}: day ${year.bestDay}`);
            assert.strictEqual(year.monthScores.length, 12);
            assert.ok(year.monthScores.every(score => score >= 0 && score <= 1), `${site} ${name}: ${year.monthScores}`);
            assert.strictEqual(year.monthScores[year.bestMonth - 1], Math.max(...year.monthScores), `${site} ${name}`);
        }
    }
});

test('Best Months: a month with no dark night is never the Best Month, nor scored (Issue #482)', () => {
    // Helsinki has no astronomical darkness in June; IC 1396 is circumpolar there
    const loc = location('helsinki');
    const year = BestMonths.scoreYear(TARGETS.IC1396, loc, BestMonths.buildTwilightCache(loc));
    assert.strictEqual(year.monthScores[5], 0);
    assert.notStrictEqual(year.bestMonth, 6);
});

test('Year\'s Best: months start one before the selected night\'s; windows wrap at New Year (Issue #482)', () => {
    const viewContext = loadApp(['js/config.js', 'js/todo-view.js'], [], { now: '2026-01-01T12:00:00Z' });
    const view = get(viewContext, 'ToDoView');
    view.selectedDate = '2026-12-07';
    assert.deepStrictEqual(Array.from(view.yearMonths()), [11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    view.selectedDate = '2026-01-15';
    assert.deepStrictEqual(Array.from(view.yearMonths()), [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    // October to March is stored as 10 to 15
    assert.strictEqual(view.isInWindow(1, 10, 15), true);
    assert.strictEqual(view.isInWindow(12, 10, 15), true);
    assert.strictEqual(view.isInWindow(4, 10, 15), false);
    assert.strictEqual(view.isInWindow(5, 4, 7), true);
    assert.strictEqual(view.isInWindow(5, null, null), false);
    // By best month in the months' order, then the best night's day, then the
    // better best night, then name; none last
    const entries = [
        { target: { object: 'B' }, bestMonth: 1, bestDay: 4, score: 0.5 },
        { target: { object: 'A' }, bestMonth: null, bestDay: null, score: 0 },
        { target: { object: 'C' }, bestMonth: 12, bestDay: 28, score: 0.4 },
        { target: { object: 'D' }, bestMonth: 1, bestDay: 19, score: 0.9 },
        { target: { object: 'E' }, bestMonth: 1, bestDay: 4, score: 0.8 },
    ];
    const order = view.sortByYearMonth(entries, [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]).map(e => e.target.object);
    assert.deepStrictEqual(order, ['C', 'E', 'B', 'D', 'A']);
});

test('Best Month and the Yearly score don\'t depend on the time zone or DST: one site, three zones (Issue #370)', () => {
    // Home's coordinates on New York's clock with DST, on Chicago's, and on UTC with no DST
    const zones = [
        { ...SITES.home },
        { ...SITES.home, timezone: -6, timeZone: 'America/Chicago' },
        { ...SITES.home, timezone: 0, timeZone: 'UTC' },
    ].map(site => ({ ...site, horizon: NOTIONAL_HORIZON }));
    const caches = zones.map(loc => BestMonths.buildTwilightCache(loc));
    for (const [name, target] of Object.entries(TARGETS)) {
        const months = zones.map((loc, i) => BestMonths.calculateBestMonth(target, loc, caches[i]).bestMonth);
        assert.deepStrictEqual(months, Array(zones.length).fill(months[0]), name);
    }
    const target = TARGETS.M31;
    const scores = zones.map(loc => Yearly.calculateYearlyAltitudeData({
        ra: target.ra, dec: target.dec, targetType: target.type, latitude: loc.latitude, longitude: loc.longitude,
        timezone: loc.timezone, timeZone: loc.timeZone, minAltitude: 30,
    }).data.map(d => d.observabilityScore));
    for (const other of scores.slice(1)) {
        other.forEach((score, day) => assert.ok(Math.abs(score - scores[0][day]) < 0.01, `day ${day}: ${score} vs ${scores[0][day]}`));
    }
});

test('Best Months samples every day of the year, 31 December included in a leap year (Issue #422)', () => {
    const daysIn = now => {
        const leapContext = loadApp(['js/config.js', 'js/settings-manager.js', 'js/best-months.js', 'js/utils-time.js',
            'js/astro-core.js', 'js/astro-moon.js', 'js/astro-sun.js', 'js/astro-target.js'], [], { now });
        const cache = get(leapContext, `BestMonths.buildTwilightCache(${JSON.stringify(location('home'))})`);
        const last = cache.get(cache.size - 1).date;
        return [cache.size, last.getMonth() + 1, last.getDate()];
    };
    assert.deepStrictEqual(daysIn('2026-06-01T12:00:00Z'), [365, 12, 31]);
    assert.deepStrictEqual(daysIn('2028-06-01T12:00:00Z'), [366, 12, 31]);
});

test('Yearly Observability covers a full year, 29 February included, with its month lines on each month\'s first night (Issue #425)', () => {
    const year = now => {
        const leapContext = loadApp(['js/config.js', 'js/settings-manager.js', 'js/best-months.js', 'js/utils-time.js',
            'js/astro-core.js', 'js/astro-moon.js', 'js/astro-sun.js', 'js/astro-target.js',
            'js/yearly-observability-calculations.js', 'js/yearly-observability-view.js'], [], { now });
        const loc = location('home');
        const { data } = get(leapContext, 'YearlyObservabilityCalculations').calculateYearlyAltitudeData({
            ra: 5.588, dec: -5.39, targetType: 'BRTNB',
            latitude: loc.latitude, longitude: loc.longitude, timezone: loc.timezone, minAltitude: 30,
        });
        const last = data.at(-1).date;
        const march = get(leapContext, 'YearlyObservabilityView').monthStarts(data).find(m => m.monthIndex === 2);
        return { nights: data.length, last: [last.getFullYear(), last.getMonth() + 1, last.getDate()], march: march.dayIndex };
    };
    // June 2026 to May 2027: no 29 February
    assert.deepStrictEqual(year('2026-06-15T12:00:00Z'), { nights: 365, last: [2027, 5, 31], march: 273 });
    // June 2027 to May 2028: 1 March is a night later
    assert.deepStrictEqual(year('2027-06-15T12:00:00Z'), { nights: 366, last: [2028, 5, 31], march: 274 });
});

test('Yearly Observability: a target that never rises reports its true peak, not a sentinel (Issue #378)', () => {
    const loc = location('home');
    const yearly = Yearly.calculateYearlyAltitudeData({
        ra: 0.877, dec: -72.8, targetType: 'GALXY',
        latitude: loc.latitude, longitude: loc.longitude, timezone: loc.timezone, minAltitude: 30,
    });
    assert.ok(yearly.maxAltitude < 0 && yearly.maxAltitude > -30, `peak ${yearly.maxAltitude}`);
    assert.ok(yearly.data.every(d => d.observabilityScore === 0), 'shaded nights below the horizon');
});

test('Yearly Observability shades no nights for a target with no Best Month (Issue #378)', () => {
    // A galaxy at Dec -25 peaks near 26° from home, under the galaxy altitude
    const loc = location('home');
    const target = { ra: 12, dec: -25, type: 'GALXY' };
    assert.strictEqual(BestMonths.calculateBestMonth(target, loc, BestMonths.buildTwilightCache(loc)).bestMonth, null);
    const yearly = Yearly.calculateYearlyAltitudeData({
        ra: target.ra, dec: target.dec, targetType: target.type,
        latitude: loc.latitude, longitude: loc.longitude, timezone: loc.timezone, minAltitude: 20,
    });
    assert.ok(yearly.maxAltitude > 20, `peak ${yearly.maxAltitude}`);
    assert.ok(yearly.data.every(d => d.observabilityScore === 0), 'shaded nights');
});

test('Best Months and Yearly Observability score a night the same way (Issue #378)', () => {
    const config = BestMonths.getTypeConfiguration('GALXY');
    assert.strictEqual(BestMonths.nightScore(0, 6, 6, config), config.transitWeight + config.darkHoursWeight);
    assert.strictEqual(BestMonths.nightScore(12, 0, 6, config), 0);
    assert.strictEqual(BestMonths.nightScore(18, 3, 0, config), config.transitWeight / 2);
});

test('Yearly Observability scores the Moon as the Target Optimizer does: a full Moon costs most close by, some far off, a new Moon nothing (Issues #522, #528)', () => {
    const loc = location('home', Array(360).fill(0));
    const config = BestMonths.getTypeConfiguration('GALXY');
    const contrast = get(context, 'APP_CONFIG.YEARLY_SCORE_CONTRAST');
    // The Moon factor of each night, from its score and its score without the Moon
    const factors = target => {
        const inputs = { ...target, targetType: 'GALXY', latitude: loc.latitude, longitude: loc.longitude, elevation: loc.elevation,
            timezone: loc.timezone, timeZone: loc.timeZone, minAltitude: config.altitude };
        const nights = Yearly.calculateYearlyAltitudeData(inputs).data;
        const moonlight = context.getMoonlight;
        context.getMoonlight = () => 0;
        try {
            const moonless = Yearly.calculateYearlyAltitudeData(inputs).data;
            return nights.map((n, i) => ({ ...n, factor: (n.observabilityScore / moonless[i].observabilityScore) ** (1 / contrast) }));
        } finally {
            context.getMoonlight = moonlight;
        }
    };
    const seen = { near: 1, far: 0 };
    for (const target of [{ ra: 13.264, dec: 42.03 }, { ra: 6.15, dec: 24.33 }]) {
        for (const night of factors(target)) {
            if (!(night.targetAltitude > config.altitude + 5)) continue;
            if (night.moonIllum < 0.02) assert.ok(night.factor > 0.98, `new Moon, night ${night.dayIndex}: ${night.factor}`);
            if (night.moonIllum > 0.98) {
                seen.near = Math.min(seen.near, night.factor);
                seen.far = Math.max(seen.far, night.factor);
            }
            const d = night.date;
            const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
            const timing = SeqPlan.calculateSessionTiming(date, loc);
            const { scored } = Optimizer.scoreCandidates([{ id: 'x', name: 'x', common: '', type: 'GALXY', ...target }],
                { date, location: loc, minAltitude: config.altitude, duskJD: timing.duskJD, sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD });
            if (scored.length === 0 || scored[0].otherStretches.length > 0) continue;
            assert.ok(Math.abs(scored[0].scores.moon / 100 - night.factor) < 0.03, `${date}: Optimizer ${scored[0].scores.moon}, Yearly ${night.factor}`);
        }
    }
    assert.ok(seen.near < 0.15, `a full Moon close by: ${seen.near}`);
    assert.ok(seen.far > seen.near + 0.15 && seen.far < 0.7, `a full Moon far off: ${seen.far}`);
});

test('Narrowband: Yearly Observability and the Target Optimizer give an emission nebula the same Moon score, and a galaxy its broadband one (Issue #527)', () => {
    const loc = location('home', Array(360).fill(0));
    const contrast = get(context, 'APP_CONFIG.YEARLY_SCORE_CONTRAST');
    const share = get(context, 'APP_CONFIG.MOON_NARROWBAND_SHARE');
    const target = { ra: 5.588, dec: -5.39 };
    const yearly = (type, moonFilter) => Yearly.calculateYearlyAltitudeData({ ...target, targetType: type, moonFilter,
        latitude: loc.latitude, longitude: loc.longitude, elevation: loc.elevation,
        timezone: loc.timezone, timeZone: loc.timeZone, minAltitude: BestMonths.getTypeConfiguration(type).altitude }).data;
    const optimizerMoon = (type, moonFilter, date) => {
        const timing = SeqPlan.calculateSessionTiming(date, loc);
        const { scored } = Optimizer.scoreCandidates([{ id: 'x', name: 'x', common: '', type, ...target }], { date, location: loc, moonFilter,
            minAltitude: BestMonths.getTypeConfiguration(type).altitude, duskJD: timing.duskJD, sessionStartJD: timing.duskJD, sessionEndJD: timing.dawnJD });
        return scored[0]?.scores.moon / 100;
    };
    const scores = nights => nights.map(n => n.observabilityScore);
    assert.deepStrictEqual(scores(yearly('GALXY', 'narrowband')), scores(yearly('GALXY', 'broadband')));

    const broadband = yearly('BRTNB', 'broadband');
    const narrowband = yearly('BRTNB', 'narrowband');
    let compared = 0;
    for (const [i, night] of broadband.entries()) {
        assert.ok(narrowband[i].observabilityScore >= night.observabilityScore, `night ${i}`);
        if (night.dayIndex % 5 !== 0) continue;
        const date = [night.date.getFullYear(), night.date.getMonth() + 1, night.date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
        const plain = optimizerMoon('BRTNB', 'broadband', date);
        // Bright moonlight, and not so much that broadband is cut off at 0
        if (!(plain > 0.05 && plain < 0.9) || !(night.observabilityScore > 0)) continue;
        const filtered = optimizerMoon('BRTNB', 'narrowband', date);
        assert.ok(Math.abs((1 - filtered) - share * (1 - plain)) < 0.011, `${date}: ${plain} to ${filtered}`);
        assert.strictEqual(optimizerMoon('GALXY', 'narrowband', date), optimizerMoon('GALXY', 'broadband', date), `${date}: a galaxy`);
        const gain = (narrowband[i].observabilityScore / night.observabilityScore) ** (1 / contrast);
        assert.ok(Math.abs(gain * plain - filtered) < 0.04, `${date}: Yearly ${gain * plain}, Optimizer ${filtered}`);
        compared++;
    }
    assert.ok(compared > 5, `${compared} compared`);
});

test('Yearly Observability: altitude and scores through the year', () => {
    const results = {};
    for (const [site, name] of [['home', 'M31'], ['cerroTololo', 'NGC3372'], ['helsinki', 'IC1396']]) {
        const loc = location(site);
        const target = TARGETS[name];
        const yearly = Yearly.calculateYearlyAltitudeData({
            ra: target.ra, dec: target.dec, targetType: target.type,
            latitude: loc.latitude, longitude: loc.longitude, elevation: loc.elevation, timezone: loc.timezone, minAltitude: 30,
        });
        assert.strictEqual(yearly.data.length, 365);
        for (const day of yearly.data) {
            assert.ok(day.observabilityScore >= 0 && day.observabilityScore <= 1, `${site} ${name} day ${day.dayIndex}`);
        }
        results[`${site} ${name}`] = {
            maxAltitude: yearly.maxAltitude,
            weekly: yearly.data.filter(d => d.dayIndex % 7 === 0)
                .map(d => [d.dayIndex, d.targetAltitude, d.observabilityScore, d.moonIllum]),
        };
    }
    matchSnapshot('yearly', results);
});

test('Sequence Planner: a flip just after the window starts is found; one inside the opening calibration isn\'t made (Issues #305, #386)', () => {
    const transitJD = 2461330.0;
    // Transit 2 min before the window, flip at +5 min: inside it
    assert.strictEqual(SeqPlan.checkMeridianFlip(transitJD, transitJD + 2 / 1440, transitJD + 0.1, 5), transitJD + 5 / 1440);
    // A flip before or after the window is never added
    assert.strictEqual(SeqPlan.checkMeridianFlip(transitJD, transitJD + 6 / 1440, transitJD + 0.1, 5), null);
    assert.strictEqual(SeqPlan.checkMeridianFlip(transitJD, transitJD - 0.1, transitJD, 5), null);

    const session = {
        sessionStartJD: transitJD + 2 / 1440, sessionEndJD: transitJD + 2 / 1440 + 2 / 24, dawnJD: transitJD + 1,
        stretches: visibleDuring([1], [transitJD - 1, transitJD + 1]),
        calibrationDuration: 2, autofocusEnabled: false, autofocusDuration: 0, autofocusInterval: 0,
        meridianFlipOffset: 5, meridianFlipPause: 3, meridianFlipDuration: 2, interExposureTime: 0,
    };
    const target = { targetId: 1, allocatedPercent: 100, exposureTime: 60, transitJD: null, nearestTransitJD: transitJD };
    const [planned] = SeqPlan.calculateExposureCounts([target], session);
    // The pause would start at the turn's start, inside the 2-min calibration:
    // the mount starts on the post-flip side, and only the calibration is overhead
    assert.strictEqual(planned.meridianFlipJD, null);
    assert.ok(Math.abs(planned.targetOverhead - 2) < 1e-6, `overhead ${planned.targetOverhead} min`);
    assert.ok(Math.abs(planned.imagingMinutes - 118) < 1e-6, `imaging ${planned.imagingMinutes} min`);
    assert.strictEqual(planned.exposureCount, 118);

    // 10 min later the calibration is over before the pause: the flip is made
    const later = { ...session, sessionStartJD: transitJD - 8 / 1440, sessionEndJD: transitJD - 8 / 1440 + 2 / 24 };
    const [flipped] = SeqPlan.calculateExposureCounts([target], later);
    assert.strictEqual(flipped.meridianFlipJD, transitJD + 5 / 1440);
    // The first calibration (2) and the flip's pause, flip and calibration (3 + 2 + 2)
    assert.ok(Math.abs(flipped.targetOverhead - 9) < 1e-6, `overhead ${flipped.targetOverhead} min`);
    assert.ok(Math.abs(flipped.imagingMinutes - 111) < 1e-6, `imaging ${flipped.imagingMinutes} min`);
});

/** The issue's settings: Min Alt 30°, autofocus every 60 min */
const AF_SESSION = { minAltitude: 30, autofocusEnabled: true };

test('Sequence Planner: a target whose turn can\'t hold its opening overhead and a sub isn\'t planned (Issue #386 example 1)', () => {
    // 2 Mar 2026: a 26-min session with M 31 and M 33 both setting
    const targets = planTargets(['M31', 'M33']);
    const plan = generatePlan(targets, sessionConfig('2026-03-02', location('home'), AF_SESSION));
    checkPlanRules('M 31 + M 33, 2 Mar', targets, plan);
    assert.deepStrictEqual([...plan.skipped.map(t => t.targetId)], ['M31']);
    assert.deepStrictEqual([...plan.results.map(t => t.targetId)], ['M33']);
    assert.ok(plan.results[0].exposureCount > 0);
});

test('Sequence Planner: a target that starts on the meridian doesn\'t flip (Issue #386 example 2)', () => {
    const targets = planTargets(['NGC7000', 'M81'], 300, { ...TARGETS, M81: { ra: 9.926, dec: 69.07 } });
    const plan = generatePlan(targets, sessionConfig('2026-04-16', location('home'), AF_SESSION));
    checkPlanRules('NGC 7000 + M 81, 16 Apr', targets, plan);
    const m81 = plan.results.find(t => t.targetId === 'M81');
    assert.ok(Math.abs(m81.imagingStartJD - m81.nearestTransitJD) < 2 / 1440, 'M 81 starts at its transit');
    assert.strictEqual(m81.meridianFlipJD, null);
    assert.ok(!plan.events.some(e => e.type === 'flip'), 'no flip drawn');
});

test('Sequence Planner: a flip in a turn\'s last minutes isn\'t made; imaging stops at the pause (Issue #386 example 3)', () => {
    const startJD = 2461330.0;
    const session = {
        sessionStartJD: startJD, sessionEndJD: startJD + 1 / 24, dawnJD: startJD + 1 / 24,
        stretches: visibleDuring(['X'], [startJD, startJD + 1 / 24]),
        calibrationDuration: 5, autofocusEnabled: true, autofocusDuration: 2, autofocusInterval: 60,
        meridianFlipOffset: 0, meridianFlipPause: 4, meridianFlipDuration: 2, interExposureTime: 0,
    };
    const target = { targetId: 'X', name: 'X', allocatedPercent: 100, exposureTime: 300, nearestTransitJD: startJD + 55 / 1440 };
    const results = SeqPlan.calculateExposureCounts([target], session);
    const events = SeqPlan.generateTimelineEvents(results, session);
    assert.strictEqual(results[0].meridianFlipJD, null);
    assert.strictEqual(results[0].stopsForFlip, true);
    assert.deepStrictEqual([...events.map(e => e.type)], ['calibration', 'autofocus', 'imaging']);
    assert.ok(Math.abs(events[2].endJD - (startJD + 51 / 1440)) < 1e-9, 'imaging ends at the pause');
    // 7 min of opening overhead, 44 min of imaging: 8 subs, the rest idle
    assert.strictEqual(results[0].exposureCount, 8);
    checkTimeline('flip at 55 min', results, session, events);
});

test('Sequence Planner: a periodic autofocus is run only if it ends before the flip pause (Issue #386 example 4)', () => {
    const targets = planTargets(['M33', 'M81'], 300, { ...TARGETS, M81: { ra: 9.926, dec: 69.07 } });
    const plan = generatePlan(targets, sessionConfig('2026-01-01', location('home'), AF_SESSION));
    checkPlanRules('M 33 + M 81, 1 Jan', targets, plan);
    for (const flip of plan.events.filter(e => e.type === 'flip')) {
        const before = plan.events.filter(e => e.targetId === flip.targetId && e.type === 'autofocus' && e.startJD < flip.startJD);
        assert.ok(before.every(e => e.endJD <= flip.startJD + 1e-9), `${flip.targetId}: autofocus runs into the pause`);
    }
});

test('Sequence Planner: every handover a slider can make keeps each event in its turn (Issues #386, #431)', () => {
    const catalog = { ...TARGETS, M81: { ra: 9.926, dec: 69.07 } };
    for (const [date, names] of [['2026-03-02', ['M31', 'M33']], ['2026-04-16', ['NGC7000', 'M81']], ['2026-01-01', ['M33', 'M81']], ['2026-10-15', ['NGC7000', 'M31']]]) {
        const session = sessionConfig(date, location('home'), AF_SESSION);
        const { results } = generatePlan(planTargets(names, 300, catalog), session);
        const pair = results.length === 2 ? results : planTargets(names, 300, catalog);
        for (let percent = 5; percent <= 95; percent += 5) {
            const moved = SeqPlan.planResults(pair.map((t, i) => ({ ...t, allocatedPercent: i === 0 ? percent : 100 - percent })), session);
            checkTimeline(`${names.join(' + ')} ${date} at ${percent}%`, moved, session, SeqPlan.generateTimelineEvents(moved, session));
        }
    }
});

test('Sequence Planner: a circumpolar target that dips under the pole is warned about and not imaged there, north and south (audit finding S2)', () => {
    // Above 20° at dusk and at dawn, below it for most of the night between
    const cases = [
        ['2027-01-31', location('home'), 'NGC7000'],
        ['2027-01-26', location('home'), 'IC1396'],
        ['2027-06-21', location('capeTown'), 'NGC2070'],
    ];
    for (const [date, loc, name] of cases) {
        const targets = planTargets([name]);
        const plan = generatePlan(targets, sessionConfig(date, loc, { minAltitude: 20 }));
        checkPlanRules(`${name} ${date}`, targets, plan);
        const [turn] = plan.results;
        assert.strictEqual(turn.altitudeViolations.length, 1, `${name}: one low stretch`);
        const [dip] = turn.altitudeViolations;
        assert.ok(dip.startJD > turn.imagingStartJD && dip.endJD < turn.imagingEndJD, `${name}: in the middle of its turn`);
        const visibleMinutes = (turn.imagingEndJD - turn.imagingStartJD - (dip.endJD - dip.startJD)) * 1440;
        assert.ok(turn.exposureCount * 5 <= visibleMinutes, `${name}: ${turn.exposureCount} subs in ${visibleMinutes} min`);
    }
});

test('Sequence Planner: a short gap in the visibility is waited out, a long one starts the target afresh (audit finding S2)', () => {
    const startJD = 2461330.0;
    const minute = m => startJD + m / 1440;
    const target = { targetId: 'X', name: 'X', allocatedPercent: 100, exposureTime: 300, nearestTransitJD: startJD - 0.4 };
    const layout = (gapStart, gapEnd, overrides = {}) => {
        const session = {
            sessionStartJD: startJD, sessionEndJD: minute(240), dawnJD: minute(240),
            calibrationDuration: 5, autofocusEnabled: false, autofocusDuration: 2, autofocusInterval: 60,
            meridianFlipOffset: 0, meridianFlipPause: 4, meridianFlipDuration: 2, interExposureTime: 0,
            stretches: visibleDuring(['X'], [startJD, minute(gapStart)], [minute(gapEnd), minute(240)]), ...overrides,
        };
        const results = SeqPlan.calculateExposureCounts([target], session);
        const events = SeqPlan.generateTimelineEvents(results, session);
        checkTimeline(`gap ${gapStart}-${gapEnd}`, results, session, events);
        return {
            subs: results[0].exposureCount,
            events: [...events.map(e => `${e.type} ${Math.round((e.startJD - startJD) * 1440)}-${Math.round((e.endJD - startJD) * 1440)}`)],
        };
    };
    // 47 min is 9 subs, 175 min is 35
    assert.deepStrictEqual(layout(52, 65), { subs: 44, events: ['calibration 0-5', 'imaging 5-52', 'imaging 65-240'] });
    // 90 min away: calibrated again. 93 min is 18 subs, and one that runs past dawn
    assert.deepStrictEqual(layout(52, 142), { subs: 28, events: ['calibration 0-5', 'imaging 5-52', 'calibration 142-147', 'imaging 147-242'] });
    // The autofocus due at 67 min falls in the gap, and runs as soon as it's over
    assert.deepStrictEqual(layout(62, 80, { autofocusEnabled: true }).events.slice(0, 5),
        ['calibration 0-5', 'autofocus 5-7', 'imaging 7-62', 'autofocus 80-82', 'imaging 82-142']);
});

test('Sequence Planner: shares adding up to more than 100% never plan past the session end (Issue #387)', () => {
    const session = {
        sessionStartJD: 2461330.0, sessionEndJD: 2461330.0 + 10 / 24, dawnJD: 2461330.0 + 10 / 24,
        stretches: visibleDuring(['M 31', 'M 45'], [2461330.0, 2461330.0 + 10 / 24]),
        calibrationDuration: 2, autofocusEnabled: false, autofocusDuration: 0, autofocusInterval: 0,
        meridianFlipOffset: 5, meridianFlipPause: 3, meridianFlipDuration: 2, interExposureTime: 0,
    };
    const target = (targetId, allocatedPercent) => ({ targetId, allocatedPercent, exposureTime: 300, nearestTransitJD: null });
    const planned = SeqPlan.calculateExposureCounts([target('M 31', 51), target('M 45', 69)], session);
    assert.strictEqual(planned[1].imagingEndJD, session.sessionEndJD);
    assert.ok(Math.abs(planned[1].allocatedMinutes - 0.49 * 600) < 1e-6, `${planned[1].allocatedMinutes} min`);
});

// Planets' Year (Issue #483): each planet's best night against where the
// app's own positions put its opposition or greatest elongation
const { getTargetPosition, getSunPosition } = get(context, '({ getTargetPosition, getSunPosition })');
const PLANETS_YEAR_START = new Date(2026, 10, 1); // Nov 2026 - Oct 2027

/** The angle between two { ra (hours), dec (degrees) }, in degrees */
const separation = (a, b) => {
    const rad = Math.PI / 180;
    const cos = Math.sin(a.dec * rad) * Math.sin(b.dec * rad) +
        Math.cos(a.dec * rad) * Math.cos(b.dec * rad) * Math.cos((a.ra - b.ra) * 15 * rad);
    return Math.acos(Math.min(1, cos)) / rad;
};

/** A planet's elongation from the Sun each day of the nights' months, at solar midnight */
function dailyElongations(track, nights) {
    const first = nights[0].midnightJD;
    const last = nights[nights.length - 1].midnightJD;
    const days = [];
    for (let jd = first; jd <= last; jd += 1) days.push({ jd, elongation: separation(track(jd), getSunPosition(jd)) });
    return days;
}

const dateJD = date => date.getTime() / 86400000 + 2440587.5;

for (const site of ['home', 'london', 'capeTown']) {
    const loc = location(site);
    const nights = BestMonths.buildWindowNights(loc, PLANETS_YEAR_START);

    test(`Planets' Year at ${site}: Mars outward are best within 15 days of opposition (Issue #483)`, () => {
        for (const name of ['Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']) {
            const target = { object: name, type: 'PLNET' };
            const track = getTargetPosition(target, loc).ra;
            const result = BestMonths.scoreMovingYear(target, loc, track, nights);
            const opposition = dailyElongations(track, nights).reduce((a, b) => (b.elongation > a.elongation ? b : a));
            assert.ok(opposition.elongation > 170, `${name}: an opposition in the window (${opposition.elongation.toFixed(0)}°)`);
            const daysOff = Math.abs(dateJD(result.bestDate) - opposition.jd);
            assert.ok(daysOff <= 15, `${name}: best ${result.bestDate.toDateString()}, ${daysOff.toFixed(0)} days from opposition`);
            assert.strictEqual(Math.max(...result.monthScores), 1);
        }
    });

    // Highest at dusk or dawn isn't always at greatest elongation: the
    // ecliptic's angle to the horizon changes over the weeks, and Venus's
    // elongation stays near its greatest for weeks, so it gets longer
    test(`Planets' Year at ${site}: Mercury and Venus are best near a greatest elongation (Issue #483)`, () => {
        for (const [name, tolerance] of [['Mercury', 20], ['Venus', 45]]) {
            const target = { object: name, type: 'PLNET' };
            const track = getTargetPosition(target, loc).ra;
            const result = BestMonths.scoreMovingYear(target, loc, track, nights);
            assert.strictEqual(result.inner, true);
            const days = dailyElongations(track, nights);
            const greatest = days.filter((d, i) => i > 0 && i < days.length - 1 &&
                d.elongation >= days[i - 1].elongation && d.elongation >= days[i + 1].elongation);
            assert.ok(greatest.length > 0, `${name}: a greatest elongation in the window`);
            const daysOff = Math.min(...greatest.map(d => Math.abs(dateJD(result.bestDate) - d.jd)));
            assert.ok(daysOff <= tolerance, `${name}: best ${result.bestDate.toDateString()}, ${daysOff.toFixed(0)} days from a greatest elongation`);
            assert.ok(result.altitude >= APP_CONFIG.PLANETS_YEAR_INNER.minAltitude);
        }
    });
}

test('Planets\' Year scores twelve months of real dates, the next year\'s too (Issue #483)', () => {
    const nights = BestMonths.buildWindowNights(location('home'), new Date(2026, 10, 20));
    assert.strictEqual(nights[0].date.getMonth(), 10);
    assert.strictEqual(nights[0].date.getDate(), 1);
    const last = nights[nights.length - 1].date;
    assert.deepStrictEqual([last.getFullYear(), last.getMonth()], [2027, 9]);
    const target = { object: 'Jupiter', type: 'PLNET' };
    const result = BestMonths.scoreMovingYear(target, location('home'), getTargetPosition(target, location('home')).ra, nights);
    assert.strictEqual(result.monthScores.length, 12);
    assert.strictEqual(result.bestDate.getFullYear(), 2027);
});
