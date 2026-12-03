/**
 * dst-nights.test.js
 * Clock times on the nights the clocks change at the location: Daily
 * Visibility's hour labels (Issue #310), the To Do List's times
 * (Issue #335), a Custom start time (Issue #385) and the Sequence Planner
 * timeline's hour labels (Issue #431). Expected local times come from Intl in the location's zone,
 * not from the app's own conversion.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const context = loadApp([
    'js/config.js',
    'js/settings-manager.js',
    'js/utils-time.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/minor-planet-orbits.js',
    'js/daily-visibility-calculations.js',
    'js/todo-view.js',
    'js/seqplan-calculations.js',
    'js/seqplan-timeline.js',
]);
const { DailyVisibilityCalculations, ToDoView, SeqPlanCalculations, SettingsManager, TimeUtils, jdToDate } =
    get(context, '({ DailyVisibilityCalculations, ToDoView, SeqPlanCalculations, SettingsManager, TimeUtils, jdToDate })');

// The location's clock hour (0-23) at an instant, from Intl
const intlHour = (date, site) => Number(new Intl.DateTimeFormat('en-US', { timeZone: site.timeZone, hour: 'numeric', hourCycle: 'h23' }).format(date));
const intlTime = (date, site) => new Intl.DateTimeFormat('en-US', { timeZone: site.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);

// The Daily Visibility timeline for a night: 24 real hours from local noon
function timeline(dateStr, site) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const isDST = SettingsManager.isDSTOnDate(new Date(y, m - 1, d, 12), site);
    const startJD = TimeUtils.localWallClockToJD(y, m - 1, d, 12, site.timezone, isDST);
    return { startJD, endJD: startJD + 1 };
}

const labelTexts = (dateStr, site) => {
    const { startJD, endJD } = timeline(dateStr, site);
    // Spread: the array was made in the app's context
    return [...DailyVisibilityCalculations.hourLabels(startJD, endJD, site).map(l => l.text)];
};

test('Daily Visibility labels: a normal night is 12 to 12 (Issue #310)', () => {
    assert.deepStrictEqual(labelTexts('2026-10-17', SITES.home),
        ['12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24',
         '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
});

test('Daily Visibility labels: fall back repeats 1, spring forward skips 2 (Issue #310)', () => {
    assert.deepStrictEqual(labelTexts('2026-10-31', SITES.home).slice(12),
        ['24', '1', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
    assert.deepStrictEqual(labelTexts('2027-03-13', SITES.home).slice(12),
        ['24', '1', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13']);
});

test('Daily Visibility labels: each sits where its clock hour occurs, both hemispheres (Issue #310)', () => {
    // Change nights at home, and Chile's (April and September, at midnight)
    const nights = [['home', '2026-10-31'], ['home', '2027-03-13'], ['cerroTololo', '2026-04-04'], ['cerroTololo', '2026-09-05']];
    for (const [name, dateStr] of nights) {
        const site = SITES[name];
        const { startJD, endJD } = timeline(dateStr, site);
        for (const { fraction, text } of DailyVisibilityCalculations.hourLabels(startJD, endJD, site)) {
            const hour = intlHour(jdToDate(startJD + fraction * (endJD - startJD)), site);
            assert.strictEqual(text, String(hour === 0 ? 24 : hour), `${name} ${dateStr} at ${fraction.toFixed(3)}`);
        }
    }
});

// To Do's night for one target at a site, as calculateNight works it out
function toDoNight(dateStr, site, target, minAltitude = 30) {
    context.ToDoManager = { getToDoTargets: () => [target] };
    context.DataManager = { getLocation: () => site };
    SettingsManager.settings.selectedLocation = 'test';
    SettingsManager.settings.globalMinAltitude = minAltitude;
    ToDoView.selectedDate = dateStr;
    ToDoView.calculateNight();
    return ToDoView.riseTimeData;
}

test('To Do times after the clock change use the offset in force then (Issue #335)', () => {
    // Each rises above 30° at about 04:00, after the change, on the fall-back and spring-forward nights at home
    for (const [dateStr, ra] of [['2026-10-31', 11], ['2027-03-13', 19]]) {
        const data = toDoNight(dateStr, SITES.home, { object: 'Test', ra, dec: 20, type: 'G' });
        const [info] = [...data.observable, ...data.notObservable];
        const rise = jdToDate(info.riseJD);
        assert.ok(intlHour(rise, SITES.home) >= 3 && intlHour(rise, SITES.home) < 12, `${dateStr}: rise after the change`);
        assert.strictEqual(info.riseTime, intlTime(rise, SITES.home), `${dateStr} rise`);
        if (info.setTime !== 'N/A') assert.strictEqual(info.setTime, intlTime(jdToDate(info.setJD), SITES.home), `${dateStr} set`);
    }
});

test('A Custom start on a clock-change night starts when the clock reads it, both directions and hemispheres (Issue #385)', () => {
    const cases = [
        ['home', '2026-10-31', ['22:00', '01:30', '03:00', '04:00']],
        ['home', '2026-03-07', ['22:00', '01:30', '03:00', '04:00']],
        ['london', '2026-10-24', ['22:00', '01:30', '03:00']],
        ['london', '2026-03-28', ['22:00', '03:00', '04:00']],
        ['cerroTololo', '2026-04-04', ['22:00', '23:30', '01:00']],
        ['cerroTololo', '2026-09-05', ['22:00', '01:30']],
    ];
    for (const [name, date, times] of cases) {
        const site = SITES[name];
        const { duskJD, dawnJD } = SeqPlanCalculations.calculateSessionTiming(date, site);
        for (const time of times) {
            const startJD = SeqPlanCalculations.resolveCustomStartJD(time, duskJD, dawnJD, site);
            assert.ok(startJD !== null, `${name} ${date} ${time} refused`);
            assert.strictEqual(intlTime(jdToDate(startJD), site), time, `${name} ${date} ${time}`);
            assert.ok(startJD > duskJD && startJD < dawnJD, `${name} ${date} ${time} within the night`);
        }
    }
});

test('A Custom start in a fall-back night\'s repeated hour is its first reading, and one the clock skips is refused (Issue #385)', () => {
    const first = (name, date, time) => {
        const site = SITES[name];
        const { duskJD, dawnJD } = SeqPlanCalculations.calculateSessionTiming(date, site);
        const startJD = SeqPlanCalculations.resolveCustomStartJD(time, duskJD, dawnJD, site);
        return startJD === null ? null : jdToDate(startJD).toISOString().slice(0, 16);
    };
    // Still daylight time at the first 01:30, 23:30
    assert.strictEqual(first('home', '2026-10-31', '01:30'), '2026-11-01T05:30');
    assert.strictEqual(first('london', '2026-10-24', '01:30'), '2026-10-25T00:30');
    assert.strictEqual(first('cerroTololo', '2026-04-04', '23:30'), '2026-04-05T02:30');
    assert.strictEqual(first('home', '2026-03-07', '02:30'), null);
    assert.strictEqual(first('london', '2026-03-28', '01:30'), null);
    assert.strictEqual(first('cerroTololo', '2026-09-05', '00:30'), null);
});

test('To Do lists no target as observable on a night under the minimum dark hours, circumpolar or not (Issue #375)', () => {
    // Helsinki, mid-April: about an hour of astronomical darkness
    const polaris = { name: 'Polaris', object: 'Polaris', ra: 2.53, dec: 89.26 };
    const night = toDoNight('2026-04-20', SITES.helsinki, polaris);
    assert.ok(night.dawnJD - night.duskJD < 2 / 24, 'night too long for the check');
    assert.strictEqual(night.observable.length, 0);
    assert.strictEqual(night.notObservable[0].isCircumpolar, true);
    // A long night keeps it
    assert.strictEqual(toDoNight('2026-11-20', SITES.helsinki, polaris).observable.length, 1);
});

test('To Do and Daily Visibility give the same rise and set behind a horizon profile (Issue #375)', () => {
    const trees = [
        { azimuth: 0, elevation: 0 }, { azimuth: 44.9, elevation: 0 }, { azimuth: 45, elevation: 25 },
        { azimuth: 135, elevation: 25 }, { azimuth: 135.1, elevation: 0 }, { azimuth: 270, elevation: 0 },
    ];
    const home = { ...SITES.home, horizon: trees };
    const m42 = { name: 'M 42', object: 'M 42', ra: 5.588, dec: -5.39 };
    const toDo = toDoNight('2026-11-26', home, m42, 15);
    const { duskJD, dawnJD } = DailyVisibilityCalculations.calculateTwilightTimes('2026-11-26', home);
    const daily = DailyVisibilityCalculations.calculateSingleDay('2026-11-26', duskJD, dawnJD, m42.ra, m42.dec, home, 15, trees);
    const [card] = toDo.observable;
    assert.strictEqual(card.riseJD, daily.riseJD);
    assert.strictEqual(card.setJD, daily.setJD);
    // Later than on a flat horizon
    assert.ok(card.riseJD > toDoNight('2026-11-26', SITES.home, m42, 15).observable[0].riseJD);
});

test('Sequence Planner timeline: each hour label is the clock time where it sits, on change nights both ways (Issue #431)', () => {
    // A canvas that records the axis labels and where they are drawn
    const labels = [];
    const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillText: (text, x) => labels.push({ text, x }) };
    const SeqPlanTimeline = get(context, 'SeqPlanTimeline');
    Object.assign(SeqPlanTimeline, { canvas: { width: 1000 }, ctx });
    context.document = { documentElement: {} };
    context.getComputedStyle = () => ({ getPropertyValue: () => '' });
    const savedScaledPx = SettingsManager.scaledPx;
    SettingsManager.scaledPx = px => px;
    try {
        const nights = [['home', '2026-10-31', 1], ['home', '2027-03-13', 0], ['cerroTololo', '2026-04-04', 1], ['cerroTololo', '2026-09-05', 0]];
        for (const [name, dateStr, repeats] of nights) {
            const site = SITES[name];
            const { duskJD, dawnJD } = SeqPlanCalculations.calculateSessionTiming(dateStr, site);
            labels.length = 0;
            SeqPlanTimeline.drawTimeAxis(duskJD, dawnJD, site);
            const margin = SeqPlanTimeline.TIMELINE_MARGIN;
            for (const { text, x } of labels) {
                const jd = duskJD + (x - margin) / (1000 - 2 * margin) * (dawnJD - duskJD);
                const shown = intlTime(jdToDate(jd), site);
                assert.strictEqual(text, shown, `${name} ${dateStr}`);
                assert.ok(text.endsWith(':00'), `${name} ${dateStr}: ${text} on a whole hour`);
            }
            const texts = labels.map(l => l.text);
            assert.strictEqual(texts.length - new Set(texts).size, repeats, `${name} ${dateStr}: ${texts.join(' ')}`);
        }
    } finally {
        SettingsManager.scaledPx = savedScaledPx;
    }
});
