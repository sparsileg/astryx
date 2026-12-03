/**
 * moon-dial.test.js
 * The Interference level under Daily Visibility's Moon dial, as the Guide
 * describes it (Issue #426): by separation for a full Moon, a fainter
 * Moon's separations counting as larger, and Negligible with the Moon down.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp([
    'js/config.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/dv-moon-dial.js',
]);
const DVMoonDial = get(context, 'DVMoonDial');

const level = (separation, illumination = 100, moonUp = true) =>
    DVMoonDial.interferenceLevel({ separation, illumination, moonUp });

test('A full Moon\'s interference follows the Guide\'s table (Issue #426)', () => {
    const table = [
        [0, 'Severe'], [19.9, 'Severe'],
        [20, 'Significant'], [39.9, 'Significant'],
        [40, 'Some'], [59.9, 'Some'],
        [60, 'Minimal'], [89.9, 'Minimal'],
        [90, 'Negligible'], [180, 'Negligible'],
    ];
    for (const [separation, expected] of table) {
        assert.strictEqual(level(separation), expected, `${separation}°`);
    }
});

test('A half Moon 30° away rates as a full Moon would at about 50°: Some (Issue #426)', () => {
    assert.strictEqual(level(30, 50), 'Some');
    assert.strictEqual(level(30), 'Significant', 'a full Moon at 30° is Significant');
    // A fainter Moon never interferes more than a brighter one at the same separation
    const rank = ['Negligible', 'Minimal', 'Some', 'Significant', 'Severe'];
    for (const separation of [10, 30, 50, 70]) {
        let previous = Infinity;
        for (const illumination of [100, 75, 50, 25, 10, 2]) {
            const r = rank.indexOf(level(separation, illumination));
            assert.ok(r <= previous, `${separation}° at ${illumination}%`);
            previous = r;
        }
    }
});

test('Interference is Negligible with the Moon down all night, or too faint for haze (Issue #426)', () => {
    assert.strictEqual(level(5, 100, false), 'Negligible');
    assert.strictEqual(level(5, 0), 'Negligible', 'new Moon');
    // Exactly when the dial draws no haze
    assert.strictEqual(get(context, 'getMoonHazeReach(0)'), 0);
});
