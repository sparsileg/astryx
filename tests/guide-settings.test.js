/**
 * guide-settings.test.js
 * The Utilities Guide Settings tool's sums (Issue #507): the calibration
 * step from the guide scale or the learned rig, lengthened for a
 * high-Dec target; a poor or gusty night; dither pixels and interval. The
 * pinned targets are placed where they are that night (Issue #514).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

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
    'js/seqplan-calculations.js',
    'js/guide-settings-calculations.js',
    'js/guide-settings-view.js',
]);
const { APP_CONFIG, GuideSettingsCalculations } = get(context, '({ APP_CONFIG, GuideSettingsCalculations })');

const G = APP_CONFIG.GUIDE_SETTINGS;
const level = id => APP_CONFIG.DV_JET_LEVELS.find(l => l.id === id);
const base = {
    imagingScale: 2.0,
    guideScale: 1.0,
    guideRate: 0.5,
    mount: G.MOUNTS[0],
    learnedCalibration: null,
    learnedRms: null,
    targets: [{ name: 'M 31', decDeg: 41, peakAltDeg: 80, subS: 300 }],
    forecast: null,
    timeText: () => '23:00',
};
const row = (input, setting) => GuideSettingsCalculations.settings({ ...base, ...input }).find(r => r.setting === setting);

test('calibration step from the guide scale and rate', () => {
    // 2 px × 1"/px ÷ (15"/s × 0.5) = 267 ms a step, rounded to 300
    assert.strictEqual(row({}, 'Calibration Step').value, '300 ms');
});

test('a learned calibration replaces the sum', () => {
    const r = row({ learnedCalibration: { kMs: 12 * 1400, nights: 4 } }, 'Calibration Step');
    assert.strictEqual(r.value, '1400 ms');
    assert.match(r.reason, /last 4 nights/);
});

test('a high-Dec target lengthens the step', () => {
    const r = row({ targets: [{ name: 'NGC 6543', decDeg: 87, peakAltDeg: 60, subS: 300 }] }, 'Calibration Step');
    // Dec capped at 80°: 12 steps at Dec 0 would be 69 there; 35 needs about twice the step
    assert.notStrictEqual(r.value, '300 ms');
    assert.match(r.reason, /NGC 6543/);
});

test('a strong Jet Stream makes a poor night', () => {
    const forecast = { maxWindMph: 2, maxWindJD: 0, jetLevel: level('jet'), jetFromJD: 0 };
    assert.strictEqual(row({ forecast }, 'Guide Exposure').value, `${G.MOUNTS[0].poorExposureS} s`);
    assert.strictEqual(row({ forecast }, 'RA / DEC Aggression').value, `${G.POOR_AGGRESSION_PCT}% / ${G.POOR_AGGRESSION_PCT}%`);
    assert.strictEqual(row({}, 'Guide Exposure').value, `${G.MOUNTS[0].exposureS} s`);
});

test('gusty wind shortens the max duration', () => {
    const forecast = { maxWindMph: 8, maxWindJD: 0, jetLevel: level('calm'), jetFromJD: 0 };
    assert.strictEqual(row({ forecast }, 'Max RA / DEC Duration').value, `${G.GUSTY_MAX_DURATION_MS} ms`);
});

test('dither pixels and interval', () => {
    assert.strictEqual(row({}, 'Dither pixels').value, '24 guide px (12 imaging px)');
    assert.strictEqual(row({}, 'Dither interval').value, 'Every sub');
    assert.strictEqual(row({ targets: [{ name: 'M 42', decDeg: -5, peakAltDeg: 40, subS: 30 }] }, 'Dither interval').value,
        `Every ${G.DITHER_SHORT_SUBS} subs`);
});

test('the night forecast keeps only dark hours', () => {
    const hours = [
        { jd: 1, windMph: 20, jetLevel: level('jet') },
        { jd: 2, windMph: 4, jetLevel: level('moderate') },
        { jd: 3, windMph: 6, jetLevel: level('calm') },
    ];
    const f = GuideSettingsCalculations.nightForecast(hours, 1.5, 3);
    assert.strictEqual(f.maxWindMph, 6);
    assert.strictEqual(f.jetLevel.id, 'moderate');
    assert.strictEqual(GuideSettingsCalculations.nightForecast(hours, 5, 6), null);
});

test('A pinned planet is taken where it is that night, a minor planet with no orbit is left out and named, and a fixed target is as pinned (Issue #514)', () => {
    const { GuideSettingsView, SeqPlan, A } = get(context, `({ GuideSettingsView, SeqPlan: SeqPlanCalculations,
        A: { getPeakAltitude, getPlanetPosition } })`);
    const JUPITER = { object: 'Jupiter', type: 'PLNET', ra: 0, dec: 0 };
    const CERES = { object: 'MP 1', common: 'Ceres', type: 'MPLAN', ra: 0, dec: 0 };
    const M42 = { object: 'M 42', type: 'BRTNB', ra: 5.588, dec: -5.39 };
    context.DataManager = { getTarget: name => [JUPITER, CERES, M42].find(t => t.object === name) };
    context.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const site = { ...SITES.home, horizon: APP_CONFIG.NOTIONAL_HORIZON };
    const timing = SeqPlan.calculateSessionTiming('2027-02-10', site);
    // A pin keeps the record's placeholder position
    const pins = [JUPITER, CERES, M42].map(t => ({ name: t.object, ra: t.ra, dec: t.dec }));
    const { targets, leftOut, bodies } = GuideSettingsView._placeTargets(pins, timing, site);

    assert.deepStrictEqual([...targets.map(t => t.name)], ['Jupiter', 'M 42']);
    assert.deepStrictEqual([...leftOut], ['MP 1 (No orbit yet)']);
    assert.deepStrictEqual([...bodies.map(t => t.object)], ['MP 1']);
    const [jupiter, m42] = targets;
    const exact = A.getPlanetPosition('Jupiter', (timing.duskJD + timing.dawnJD) / 2, site);
    assert.ok(Math.abs(jupiter.decDeg - exact.dec) < 0.01, `Dec ${jupiter.decDeg}, not ${exact.dec}`);
    // Near opposition it crosses the meridian in darkness, at 90° less the latitude plus its Dec
    assert.ok(Math.abs(jupiter.peakAltDeg - (90 - site.latitude + exact.dec)) < 0.1, `peaks at ${jupiter.peakAltDeg}`);
    assert.ok(jupiter.peakAltDeg > G.LOW_TARGET_ALT_DEG);
    assert.strictEqual(m42.decDeg, M42.dec);
    assert.strictEqual(m42.peakAltDeg,
        A.getPeakAltitude(timing.duskJD, timing.dawnJD, M42.ra, M42.dec, site.latitude, site.longitude).altitude);
});
