/**
 * guide-settings.test.js
 * The Utilities Guide Settings tool's sums (Issue #507): the calibration
 * step from the guide scale or the learned rig, lengthened for a
 * high-Dec target; a poor or gusty night; dither pixels and interval.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp([
    'js/config.js',
    'js/astro-core.js',
    'js/guide-settings-calculations.js',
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
